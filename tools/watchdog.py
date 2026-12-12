#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · 公网隧道守护 v2（stdlib）
优先级：Cloudflare Quick Tunnel（HTTPS，域名会变）→ 失败则自动切 bore.pub（HTTP，端口会变）
每 60 秒体检：本地后端 / 当前公网 /api/health；
  - 不通 → 重启当前 provider；仍不通 → 换 provider；
  - 换成功 → 重出二维码 + 更新 分享/当前地址.txt + 写 分享/_watchdog.log

用法： python IP-MEDIC/tools/watchdog.py [--once] [--force] [--provider bore]
状态： 分享/_tunnel_state.json  {"provider":"bore","pid":123,"url":"http://bore.pub:54021"}
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import socket
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ROOT = os.path.dirname(APP)
SHARE = os.path.join(ROOT, '分享')
CF = os.path.join(APP, 'tools', 'bin', 'cloudflared.exe')
BORE = os.path.join(APP, 'tools', 'bin', 'bore.exe')
LOG_CF = os.path.join(SHARE, '_tunnel_cloudflare.log')
LOG_BORE = os.path.join(SHARE, '_tunnel_bore.log')
WD_LOG = os.path.join(SHARE, '_watchdog.log')
STATE = os.path.join(SHARE, '_tunnel_state.json')
ADDR = os.path.join(SHARE, '当前地址.txt')
QR = os.path.join(APP, 'tools', 'make_qr.py')
CREATE_NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
DETACHED = 0x00000008 if os.name == 'nt' else 0


def log(msg):
    line = '[%s] %s' % (time.strftime('%Y-%m-%d %H:%M:%S'), msg)
    print(line, flush=True)
    try:
        with open(WD_LOG, 'a', encoding='utf-8') as f:
            f.write(line + '\n')
    except Exception:
        pass


def tcp_ok(host, port=443, timeout=4):
    try:
        s = socket.create_connection((host, port), timeout=timeout)
        s.close()
        return True
    except Exception:
        return False


def write_no_public():
    ip = lan_ip()
    body = ('IP-MEDIC 当前可用地址（%s 自动更新）\n\n'
            '本机：   http://127.0.0.1:8000/go\n'
            '局域网： http://%s:8000/go   ← 现在请用这个\n'
            '公网：   暂时不可用（本机所在网络连不上 Cloudflare，且备用通道也不稳定）\n\n'
            '管理后台：http://%s:8000/admin（密码见 IP-MEDIC/data/admin_hint.txt）\n\n'
            '二维码：分享/局域网访问二维码.png（同 Wi-Fi 扫码即可）\n'
            '说明：守护脚本每 60 秒重试，公网恢复后会自动换新域名并重出二维码。\n'
            % (time.strftime('%Y-%m-%d %H:%M'), ip, ip))
    try:
        with open(ADDR, 'w', encoding='utf-8') as f:
            f.write(body)
    except Exception:
        pass
    # 公网不可用时，公网二维码改指向局域网地址，保证扫码能用
    try:
        subprocess.run([sys.executable, QR, 'http://%s:8000/go' % ip, '--out-dir', SHARE, '--name', '公网访问二维码'],
                       capture_output=True, timeout=120)
    except Exception:
        pass
    write_state(provider='none', retry_at=time.time() + 600)


def health(url, timeout=12):
    if not url:
        return 0
    try:
        req = urllib.request.Request(url.rstrip('/') + '/api/health', headers={'User-Agent': 'ipm-watchdog'})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def alive(pid):
    if not pid:
        return False
    try:
        out = subprocess.run(['tasklist', '/FI', 'PID eq %d' % int(pid)], capture_output=True).stdout.decode('gbk', 'ignore')
        return str(pid) in out
    except Exception:
        return False


def read_state():
    try:
        with open(STATE, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def write_state(**kw):
    st = read_state()
    st.update(kw)
    st['updated'] = time.strftime('%Y-%m-%d %H:%M:%S')
    try:
        with open(STATE, 'w', encoding='utf-8') as f:
            json.dump(st, f, ensure_ascii=False, indent=2)
    except Exception:
        pass
    return st


def url_from_log(path, kind):
    try:
        txt = open(path, encoding='utf-8', errors='replace').read()
    except Exception:
        return ''
    if kind == 'bore':
        m = re.findall(r'listening at bore\.pub:(\d+)', txt)
        return 'http://bore.pub:' + m[-1] if m else ''
    found = re.findall(r'https://([a-z0-9\-]+)\.trycloudflare\.com', txt)
    bad = {'api', 'www', 'developers', 'blog', 'cloudflare'}
    urls = ['https://' + h + '.trycloudflare.com' for h in found if h not in bad and len(h) >= 8 and '-' in h]
    return urls[-1] if urls else ''


def kill_provider(st):
    provider, pid = st.get('provider'), st.get('pid')
    if pid and alive(pid):
        subprocess.run(['taskkill', '/PID', str(pid), '/F'], capture_output=True)
        log('已停止旧 %s 隧道 pid=%s' % (provider, pid))
    exe = 'bore.exe' if provider == 'bore' else 'cloudflared.exe'
    try:
        out = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq ' + exe], capture_output=True).stdout.decode('gbk', 'ignore')
        for line in out.splitlines():
            parts = line.split()
            if len(parts) > 1 and parts[1].isdigit():
                subprocess.run(['taskkill', '/PID', parts[1], '/F'], capture_output=True)
    except Exception:
        pass


def start_bore(port=8000):
    open(LOG_BORE, 'w', encoding='utf-8').close()
    p = subprocess.Popen([BORE, 'local', str(port), '--to', 'bore.pub'],
                         stdin=subprocess.DEVNULL, stdout=open(LOG_BORE, 'a', encoding='utf-8'),
                         stderr=subprocess.STDOUT, creationflags=DETACHED)
    log('已启动 bore pid=%d' % p.pid)
    url = ''
    for _ in range(40):
        time.sleep(1)
        url = url_from_log(LOG_BORE, 'bore')
        if url:
            break
    return p.pid, url


def start_cloudflare(port=8000):
    open(LOG_CF, 'w', encoding='utf-8').close()
    p = subprocess.Popen([CF, 'tunnel', '--url', 'http://127.0.0.1:%d' % port, '--no-autoupdate'],
                         stdin=subprocess.DEVNULL, stdout=open(LOG_CF, 'a', encoding='utf-8'),
                         stderr=subprocess.STDOUT, creationflags=CREATE_NO_WINDOW)
    log('已启动 cloudflared pid=%d' % p.pid)
    url = ''
    for _ in range(50):
        time.sleep(1)
        url = url_from_log(LOG_CF, 'cloudflare')
        if url:
            break
    return p.pid, url


def lan_ip():
    try:
        out = subprocess.run(['ipconfig'], capture_output=True).stdout.decode('gbk', 'ignore')
        best = ''
        for line in out.splitlines():
            if 'IPv4' in line:
                m = re.search(r'(\d{1,3}(?:\.\d{1,3}){3})', line)
                if m and not m.group(1).startswith(('127.', '169.254.')):
                    ip = m.group(1)
                    if ip.startswith(('192.168.', '10.')):
                        return ip
                    best = best or ip
        return best or '127.0.0.1'
    except Exception:
        return '127.0.0.1'


def write_addr(url, provider):
    ip = lan_ip()
    note = ('公网（Cloudflare HTTPS，域名会变）' if provider == 'cloudflare'
            else '公网（bore HTTP 备用通道，端口会变）')
    body = ('IP-MEDIC 当前可用地址（%s 自动更新）\n\n'
            '本机：   http://127.0.0.1:8000/go\n'
            '局域网： http://%s:8000/go\n'
            '%s： %s/go\n\n'
            '管理后台：http://%s:8000/admin（密码见 IP-MEDIC/data/admin_hint.txt）\n\n'
            '二维码：分享/公网访问二维码.png · 分享/局域网访问二维码.png\n'
            '说明：由 IP-MEDIC/tools/watchdog.py 自动维护（换通道会自动重出二维码）。\n'
            % (time.strftime('%Y-%m-%d %H:%M'), ip, note, url.rstrip('/'), ip))
    try:
        with open(ADDR, 'w', encoding='utf-8') as f:
            f.write(body)
    except Exception:
        pass


def regen_qr(url):
    target = url.rstrip('/') + '/go'
    try:
        r = subprocess.run([sys.executable, QR, target, '--out-dir', SHARE, '--name', '公网访问二维码'],
                           capture_output=True, timeout=120)
        out = r.stdout.decode('utf-8', 'ignore')
        log('二维码 %s → %s' % ('成功' if r.returncode == 0 else '失败', target))
        if r.returncode != 0:
            log(out[-300:])
        return r.returncode == 0
    except Exception as e:
        log('二维码异常：%s' % e)
        return False


def switch_to(provider, port=8000):
    # 先杀旧隧道，再起新的（否则会把刚起的进程也杀掉）
    st = read_state()
    kill_provider(st)
    if provider == 'bore':
        pid, url = start_bore(port)
    else:
        pid, url = start_cloudflare(port)
    if not url:
        log('%s 未能拿到地址' % provider)
        return False
    for _ in range(20):
        if health(url) == 200:
            break
        time.sleep(2)
    write_state(provider=provider, pid=pid, url=url)
    write_addr(url, provider)
    regen_qr(url)
    log('已切换通道 %s → %s（health=%s）' % (provider, url, health(url)))
    return True


def ensure_local(port):
    if health('http://127.0.0.1:%d' % port, 5) != 200:
        log('本地后端不通，重启 server.py')
        subprocess.Popen([sys.executable, os.path.join(APP, 'server.py'), '--port', str(port)],
                         cwd=ROOT, stdin=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW)
        time.sleep(4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--interval', type=int, default=60)
    ap.add_argument('--once', action='store_true')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--provider', default='', help='cloudflare|bore（指定初始通道）')
    args = ap.parse_args()
    os.makedirs(SHARE, exist_ok=True)
    st = read_state()
    if args.provider:
        st = write_state(provider=args.provider)
    if not st.get('provider'):
        st = write_state(provider='cloudflare')
    log('守护 v2 启动：provider=%s，每 %ds 体检（端口 %d）' % (st.get('provider'), args.interval, args.port))
    fails = 0
    while True:
        ensure_local(args.port)
        st = read_state()
        provider = st.get('provider') or 'cloudflare'
        url = st.get('url') or url_from_log(LOG_BORE if provider == 'bore' else LOG_CF, provider)
        if provider == 'none':
            if time.time() < float(st.get('retry_at') or 0):
                if args.once:
                    return 0
                time.sleep(args.interval)
                continue
            # 到点重试
            provider = 'cloudflare'
            write_state(provider='cloudflare')
            st = read_state()
            url = ''
        ok = health(url)
        proc_ok = alive(st.get('pid')) if st.get('pid') else True
        if ok == 200 and proc_ok:
            if fails:
                log('公网恢复：%s' % url)
            fails = 0
        else:
            fails += 1
            log('公网异常（%s，连续 %d 次）：%s' % (ok, fails, url or '无地址'))
            if fails >= (1 if (args.once or args.force) else 2):
                fails = 0
                prefer = provider
                alt = 'bore' if provider == 'cloudflare' else 'cloudflare'
                if not switch_to(prefer, args.port):
                    if not switch_to(alt, args.port):
                        log('两条通道都失败（本机网络连不上 Cloudflare），切换为局域网模式')
                        write_state(provider='none')
                        write_no_public()
        # 每 10 轮探一次 Cloudflare 是否恢复；恢复就切回 HTTPS 并重出二维码
        loop = globals().get('_loop', 0) + 1
        globals()['_loop'] = loop
        if provider != 'cloudflare' and loop % 10 == 0 and tcp_ok('api.trycloudflare.com', 443):
            log('检测到 Cloudflare 恢复，切回 HTTPS 通道')
            switch_to('cloudflare', args.port)
        if args.once:
            return 0
        time.sleep(args.interval)


if __name__ == '__main__':
    sys.exit(main())
