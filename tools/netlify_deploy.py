#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · Netlify 部署（标准库，直接调 Netlify API）
用法：
  python IP-MEDIC/tools/netlify_deploy.py --token <NETLIFY_TOKEN> [--dir 交付/Netlify-前端] [--name ip-medic-xxxx]
说明：
  1) 校验 token（GET /api/v1/accounts）
  2) 创建站点（POST /api/v1/sites）
  3) 上传 zip 部署（POST /api/v1/sites/<id>/deploys，application/zip）
     失败则退回「文件摘要 + 逐文件上传」流程
  4) 轮询 deploy 状态直到 ready，输出站点地址
"""
import argparse
import hashlib
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.request
import zipfile

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

API = 'https://api.netlify.com/api/v1'
CTX = ssl.create_default_context()


def req(path, token, method='GET', data=None, ctype=None, timeout=60):
    url = API + path
    headers = {'Authorization': 'Bearer ' + token, 'User-Agent': 'ip-medic-deploy/1.0'}
    if ctype:
        headers['Content-Type'] = ctype
    body = None
    if data is not None:
        body = data if isinstance(data, bytes) else json.dumps(data).encode('utf-8')
        if not ctype:
            headers['Content-Type'] = 'application/json'
    r = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(r, timeout=timeout, context=CTX) as resp:
            raw = resp.read()
            try:
                return resp.status, json.loads(raw.decode('utf-8'))
            except Exception:
                return resp.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            j = json.loads(raw.decode('utf-8'))
        except Exception:
            j = {'error': raw[:400].decode('utf-8', 'ignore')}
        return e.code, j


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--token', default=os.environ.get('NETLIFY_AUTH_TOKEN') or '')
    ap.add_argument('--dir', default=os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), '交付', 'Netlify-前端'))
    ap.add_argument('--zip', default='')
    ap.add_argument('--name', default='')
    ap.add_argument('--site', default='', help='已有站点 id，直接部署')
    ap.add_argument('--dry', action='store_true')
    args = ap.parse_args()
    tok = (args.token or '').strip()
    if not tok:
        print('缺少 token：--token 或环境变量 NETLIFY_AUTH_TOKEN')
        return 2

    st, me = req('/accounts', tok)
    if st != 200:
        print('token 校验失败（%s）：%s' % (st, me))
        return 3
    accounts = me if isinstance(me, list) else []
    slug = ''
    for a in accounts:
        slug = a.get('slug') or slug
    print('token 有效 · 账号数 %d · 默认 team: %s' % (len(accounts), slug or '(personal)'))

    zip_path = args.zip
    if not zip_path:
        zip_path = os.path.join(os.path.dirname(args.dir), 'IP-MEDIC-前端-netlify-drop.zip')
    if not os.path.isfile(zip_path):
        print('找不到 zip：', zip_path)
        return 4

    site_id = args.site
    site_url = ''
    if not site_id:
        name = args.name or ('ip-medic-' + hashlib.sha1(str(time.time()).encode()).hexdigest()[:6])
        payload = {'name': name}
        if slug:
            payload['account_slug'] = slug
        if args.dry:
            print('（dry）将创建站点：', payload)
            return 0
        st, site = req('/sites', tok, 'POST', payload)
        if st not in (200, 201):
            print('创建站点失败（%s）：%s' % (st, site))
            return 5
        site_id = site.get('id')
        site_url = site.get('ssl_url') or site.get('url') or ('https://%s.netlify.app' % name)
        print('站点已创建：%s（id=%s）' % (site_url, site_id))
    else:
        st, site = req('/sites/' + site_id, tok)
        if st == 200:
            site_url = site.get('ssl_url') or site.get('url') or ''
            print('使用已有站点：%s' % site_url)

    # ---- zip 直接部署 ----
    with open(zip_path, 'rb') as f:
        blob = f.read()
    print('上传 zip：%s（%.0f KB）…' % (os.path.basename(zip_path), len(blob) / 1024))
    st, dep = req('/sites/%s/deploys' % site_id, tok, 'POST', blob, 'application/zip', timeout=180)
    if st not in (200, 201):
        print('zip 部署失败（%s）：%s' % (st, dep))
        print('改用「文件摘要 + 逐文件上传」…')
        if not deploy_manual(tok, site_id, args.dir):
            return 6
    else:
        dep_id = dep.get('id')
        print('部署已提交：%s' % dep_id)
        dep = wait_deploy(tok, site_id, dep_id)

    st, site = req('/sites/' + site_id, tok)
    url = (site.get('ssl_url') or site.get('url')) if st == 200 else site_url
    print('部署完成  站点：%s' % url)
    print('扫码入口：%s/go' % url.rstrip('/'))
    print('管理后台：无（Netlify 不含 Python 后端）')
    with open(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), '分享', '_netlify_site.json'), 'w', encoding='utf-8') as f:
        json.dump({'site_id': site_id, 'url': url, 'deployed_at': time.strftime('%Y-%m-%d %H:%M:%S')}, f, ensure_ascii=False, indent=2)
    return 0


def wait_deploy(tok, site_id, dep_id, timeout=240):
    t0 = time.time()
    while time.time() - t0 < timeout:
        st, dep = req('/deploys/' + dep_id, tok)
        state = (dep or {}).get('state') if isinstance(dep, dict) else ''
        print('  状态：%s' % state)
        if state == 'ready':
            return dep
        if state in ('error', 'rejected'):
            print('部署失败：', dep)
            return dep
        time.sleep(4)
    print('等待超时，可在 Netlify 后台查看')
    return {}


def deploy_manual(tok, site_id, root):
    """摘要 + 逐文件上传（zip 端点不可用时的兜底）"""
    files = {}
    digest = {}
    for base, _, fns in os.walk(root):
        for fn in fns:
            full = os.path.join(base, fn)
            rel = os.path.relpath(full, root).replace(os.sep, '/')
            with open(full, 'rb') as f:
                data = f.read()
            sha = hashlib.sha1(data).hexdigest()
            files[rel] = data
            digest[rel] = sha
    st, dep = req('/sites/%s/deploys' % site_id, tok, 'POST', {'files': digest})
    if st not in (200, 201):
        print('创建部署失败（%s）：%s' % (st, dep))
        return False
    dep_id = dep.get('id')
    need = [p for p in files if p not in (dep.get('required') or [])]
    print('需要上传 %d 个文件（共 %d）' % (len(need), len(files)))
    for p in need:
        st2, r2 = req('/deploys/%s/files/%s' % (dep_id, urllib.request.quote(p)), tok, 'PUT', files[p], 'application/octet-stream')
        if st2 not in (200, 201):
            print('  文件上传失败：%s（%s）' % (p, st2))
            return False
    wait_deploy(tok, site_id, dep_id)
    return True


if __name__ == '__main__':
    sys.exit(main())
