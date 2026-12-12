#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · 一键打开界面（给桌面快捷方式用）
  打开前端：pythonw tools/open_ui.py --target front
  打开后台：pythonw tools/open_ui.py --target admin
逻辑：先探 8000 端口；没起后端就自动拉起 server.py（无窗口），等就绪后用默认浏览器打开。
"""
import argparse
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ROOT = os.path.dirname(APP)
PORT = 8000
CREATE_NO_WINDOW = 0x08000000 if os.name == 'nt' else 0


def health(port, timeout=1.5):
    try:
        with urllib.request.urlopen('http://127.0.0.1:%d/api/health' % port, timeout=timeout) as r:
            return r.status == 200
    except Exception:
        return False


def port_open(port):
    import socket
    try:
        s = socket.create_connection(('127.0.0.1', port), timeout=1)
        s.close()
        return True
    except Exception:
        return False


def ensure_server(port):
    if health(port):
        return True
    if port_open(port):
        # 端口被别的程序占用，等一会儿再说
        for _ in range(10):
            if health(port):
                return True
            time.sleep(0.5)
        return False
    subprocess.Popen([sys.executable, os.path.join(APP, 'server.py'), '--port', str(port)],
                     cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW)
    for _ in range(40):
        if health(port):
            return True
        time.sleep(0.5)
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--target', choices=['front', 'admin'], default='front')
    ap.add_argument('--port', type=int, default=PORT)
    ap.add_argument('--no-open', action='store_true', help='只确保服务在跑，不打开浏览器（自检用）')
    args = ap.parse_args()
    ok = ensure_server(args.port)
    url = ('http://127.0.0.1:%d/go' % args.port) if args.target == 'front' else ('http://127.0.0.1:%d/admin' % args.port)
    print(('服务就绪：' if ok else '服务未就绪（仍尝试打开）：') + url)
    if not args.no_open:
        webbrowser.open(url)
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
