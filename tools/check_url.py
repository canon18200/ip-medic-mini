#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""探测 URL 是否可访问（走 Python 的 TLS 栈，避免 PowerShell 5.1 默认 TLS 老版本失败）。

用法： python tools/check_url.py https://xxx.trycloudflare.com/ [路径...]
退出码：0 全部 200；1 有失败
"""
import ssl
import sys
import time
import urllib.request

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass


def fetch(url, timeout=25):
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (IP-MEDIC health check)'})
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
        return r.status, r.read(400)


def main():
    if len(sys.argv) < 2:
        print('用法：python tools/check_url.py <URL> [相对路径 ...]')
        return 2
    base = sys.argv[1].rstrip('/')
    paths = sys.argv[2:] or ['/index.html', '/css/tokens.css', '/js/core/store.js']
    ok = True
    for p in paths:
        url = base + p if p.startswith('/') else base + '/' + p
        got = False
        for attempt in range(4):
            try:
                status, head = fetch(url)
                print('OK   %s  %s  %d bytes' % (status, url, len(head)))
                got = True
                break
            except Exception as e:
                if attempt == 3:
                    print('FAIL %s  %s: %s' % (url, type(e).__name__, str(e)[:140]))
                else:
                    time.sleep(2.5)
        ok = ok and got
    if ok:
        print('URL_OK ' + base)
        print('（若本机 DNS 尚未刷新，第一次可能失败，稍等几秒重试即可）')
        return 0
    print('URL_FAIL ' + base)
    return 1


if __name__ == '__main__':
    sys.exit(main())
