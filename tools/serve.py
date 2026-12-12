#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · 静态服务器（替代 python -m http.server，专治「手机只显示顶部」这类问题）

为什么要它：
  1. Windows 上 python 的 mimetypes 会读注册表，`.js` 有时被识别成 `text/plain`，
     浏览器（尤其加了 nosniff 的环境）会拒绝执行脚本 → 页面只剩静态 HTML；
  2. `http.server` 不带缓存控制，微信/手机浏览器会缓存旧的 JS，改完不生效；
  3. 中文文件名与 Range 请求的边界处理。

用法：
  python tools/serve.py                 # 默认 8000，服务 IP-MEDIC 目录
  python tools/serve.py --port 8080
  python tools/serve.py --dir ..        # 指定根目录
"""
import argparse
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

# 显式 MIME：不查注册表，避免 .js → text/plain
ENTRY_VERSION = '20261211b'   # 改这里即可让所有入口强制拿新 HTML（二维码不用变）

MIME = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, **MIME}

    def do_GET(self):
        # 短链入口：/ 与 /go 一律 302 到带版本号的 index.html，绕过微信/浏览器对 HTML 的缓存
        path_only = self.path.split('?')[0]
        if path_only in ('/', '/go', '/go/', '/index', ''):
            self.send_response(302)
            self.send_header('Location', '/index.html?v=' + ENTRY_VERSION)
            self.send_header('Cache-Control', 'no-store, must-revalidate')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        super().do_GET()

    def do_HEAD(self):
        path_only = self.path.split('?')[0]
        if path_only in ('/', '/go', '/go/', '/index', ''):
            self.send_response(302)
            self.send_header('Location', '/index.html?v=' + ENTRY_VERSION)
            self.send_header('Cache-Control', 'no-store, must-revalidate')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        super().do_HEAD()

    def end_headers(self):
        # 页面与脚本都不缓存：改了立刻生效（配合 index.html 里的 ?v= 双保险）
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('CDN-Cache-Control', 'no-store')
        self.send_header('Surrogate-Control', 'no-store')
        super().end_headers()

    def guess_type(self, path):
        ext = os.path.splitext(str(path))[1].lower()
        if ext in MIME:
            return MIME[ext]
        return super().guess_type(path)

    def log_message(self, fmt, *args):  # 精简日志
        sys.stderr.write('%s - %s\n' % (self.address_string(), fmt % args))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--bind', default='0.0.0.0')
    ap.add_argument('--dir', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    args = ap.parse_args()
    root = os.path.abspath(args.dir)
    os.chdir(root)
    Handler.directory = root
    srv = ThreadingHTTPServer((args.bind, args.port), lambda *a, **kw: Handler(*a, directory=root, **kw))
    print('IP-MEDIC static server')
    print('  root : %s' % root)
    print('  bind : http://%s:%d/' % (args.bind, args.port))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print('\nbye')
    return 0


if __name__ == '__main__':
    sys.exit(main())
