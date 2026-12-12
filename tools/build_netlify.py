#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · 打包「Netlify Drop 可直接拖拽」的静态前端
用法：python IP-MEDIC/tools/build_netlify.py
产物：交付/Netlify-前端/（文件夹，直接拖到 https://app.netlify.com/drop）
      交付/IP-MEDIC-前端-netlify-drop.zip（同内容压缩包）
说明：Netlify 只能跑静态站点。此包是前端（学生端 + IP 主页 + 五指数等全部页面），
      不含 server.py / SQLite / 上传接口 / 管理后台；在 Netlify 上会自动进入「本机模式」
      （数据存浏览器 localStorage，上传只存本机），扫码可用但不能入服务器库。
"""
import os
import re
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ROOT = os.path.dirname(APP)
OUT = os.path.join(ROOT, '交付', 'Netlify-前端')
ZIP = os.path.join(ROOT, '交付', 'IP-MEDIC-前端-netlify-drop.zip')

# 只打包静态站点需要的
COPY_DIRS = ['js', 'css', 'assets']
COPY_FILES = ['index.html', 'icon.svg', 'manifest.webmanifest']

REDIRECTS = """# IP-MEDIC · Netlify redirects
# /go 短链：扫码入口，统一落到前端首页
/go            /index.html        200
/go/           /index.html        200
# 注意：不要加 /* -> /index.html 的兜底，否则 /api/health 也会返回 200，
# 前端会误以为有后端。保持 /api/* 返回 404，前端自动进入本机模式。
"""

NETLIFY_TOML = """# IP-MEDIC · Netlify 配置（纯静态前端）
[build]
  publish = "."

[[redirects]]
  from = "/go"
  to = "/index.html"
  status = 200

[[redirects]]
  from = "/go/"
  to = "/index.html"
  status = 200

[[headers]]
  for = "/*"
  [headers.values]
    Cache-Control = "no-store"
"""

README = """IP-MEDIC 前端 · Netlify Drop 拖拽包
=====================================

怎么部署（30 秒）：
1. 打开 https://app.netlify.com/drop
2. 把本文件夹（或同目录的 IP-MEDIC-前端-netlify-drop.zip）直接拖进页面
3. 等 10 秒左右，Netlify 给一个 https://xxxx.netlify.app 地址
4. 扫码入口：https://xxxx.netlify.app/go

注意（重要）：
- Netlify 只能跑静态站点，本包**没有**后端（server.py / SQLite / 上传接口 / 管理后台）。
- 在这个地址上：页面能正常打开、能做六维/指数/画布/主页，但数据只存在浏览器本机，
  上传不会进服务器库，也没有 /admin 管理后台。
- 要「扫码上传进服务器 + 管理后台」，需要把 server.py 部署到支持 Python 的平台
  （Render / Fly.io / Zeabur / 自己的服务器），或者用固定域名隧道。详见
  IP-MEDIC/docs/部署-上线方案.md。

如果只是让学生扫码看页面/试用：这个包就够了。
"""


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT, exist_ok=True)
    for d in COPY_DIRS:
        src = os.path.join(APP, d)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(OUT, d))
    for f in COPY_FILES:
        src = os.path.join(APP, f)
        if os.path.isfile(src):
            shutil.copy2(src, os.path.join(OUT, f))
    # 清理源码里的开发文件
    for junk in ('js/_*', 'css/_*'):
        pass
    with open(os.path.join(OUT, '_redirects'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(REDIRECTS)
    with open(os.path.join(OUT, 'netlify.toml'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(NETLIFY_TOML)
    with open(os.path.join(OUT, 'README-部署说明.txt'), 'w', encoding='utf-8-sig') as f:
        f.write(README)

    # 校验：index.html 里所有本地资源都在包里
    html = open(os.path.join(OUT, 'index.html'), encoding='utf-8').read()
    refs = set(re.findall(r'(?:src|href)="([^"#?]+)(?:\?[^"]*)?"', html))
    missing = []
    for r in sorted(refs):
        if r.startswith(('http', '//', 'data:', 'mailto:')):
            continue
        p = os.path.join(OUT, r.lstrip('/').replace('/', os.sep))
        if not os.path.exists(p):
            missing.append(r)
    if missing:
        print('缺资源：', missing)
        return 1

    if os.path.exists(ZIP):
        os.remove(ZIP)
    with zipfile.ZipFile(ZIP, 'w', zipfile.ZIP_DEFLATED) as z:
        for base, _, files in os.walk(OUT):
            for fn in files:
                full = os.path.join(base, fn)
                rel = os.path.relpath(full, OUT)
                z.write(full, rel)
    size = sum(os.path.getsize(os.path.join(b, f)) for b, _, fs in os.walk(OUT) for f in fs)
    print('打包完成：', OUT)
    print('压缩包  ：', ZIP, '（%.0f KB）' % (os.path.getsize(ZIP) / 1024))
    print('文件数  ：', sum(len(fs) for _, _, fs in os.walk(OUT)), '· 原始 %.0f KB' % (size / 1024))
    print('资源校验：index.html 引用的本地资源全部存在（%d 个）' % len(refs))
    return 0


if __name__ == '__main__':
    sys.exit(main())
