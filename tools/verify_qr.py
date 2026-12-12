#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""二维码图片回读校验：把 PNG 重新采样成矩阵，走一遍解码器（自动识别版本）。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_qr as Q  # noqa: E402
from PIL import Image  # noqa: E402

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

SCALE = 12
BORDER = 4


def read_png_matrix(path, ver):
    img = Image.open(path).convert('L')
    size = Q.VER[ver]['size']
    side = (size + BORDER * 2) * SCALE
    if img.width < side or img.height < side:
        return None
    ox = (img.width - side) // 2
    m = [[None] * size for _ in range(size)]
    for y in range(size):
        for x in range(size):
            px = ox + (x + BORDER) * SCALE + SCALE // 2
            py = (y + BORDER) * SCALE + SCALE // 2
            m[y][x] = img.getpixel((px, py)) < 128
    return m


def main():
    png = sys.argv[1] if len(sys.argv) > 1 else '分享/访问二维码.png'
    expect = sys.argv[2] if len(sys.argv) > 2 else None
    print('图片回读：%s' % png)
    last = None
    for ver in sorted(Q.VER):
        m = read_png_matrix(png, ver)
        if not m:
            continue
        try:
            text, rep = Q.decode_matrix(m)
        except Exception as e:
            last = e
            continue
        print('  版本：v%d-M %d×%d · 掩码 %d · %d 个码字 / %d 块'
              % (rep['ver'], rep['size'], rep['size'], rep['mask'], rep['codewords'], rep['blocks']))
        print('  解出文本：%s' % text)
        if expect and text != expect:
            print('  [X] 与预期不一致：%s' % expect)
            return 1
        print('  [OK] 图片回读一致（BCH + RS 校验子 + 反掩码 + 反交织 + 反向 Zigzag 全部通过）')
        return 0
    print('  [X] 回读失败：%s' % (last if last else '找不到匹配的版本尺寸'))
    return 1


if __name__ == '__main__':
    sys.exit(main())
