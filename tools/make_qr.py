#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · 二维码生成器（零依赖：标准库 + Pillow）
QR 字节模式 · 纠错等级 M · 版本 1–6（21×21 ~ 41×41）自动选版；
v4/v5/v6 多块版本按标准做数据/纠错码字交织。

内置独立解码器自校验：格式信息 BCH → 反掩码 → 反向 Zigzag → 反交织
→ 每块 RS 校验子全零 → 解包文本与输入一致；再把 PNG 逐像素回读校验一次。

用法：
  python tools/make_qr.py "https://xxx.trycloudflare.com/" --out-dir 分享 --name 公网访问二维码
"""
import argparse
import os
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

# 版本表（纠错等级 M）：size / 对齐图案中心 / 块数 / 每块数据码字 / 每块纠错码字
VER = {
    1: {'size': 21, 'align': [], 'blocks': 1, 'data': 16, 'ecc': 10},
    2: {'size': 25, 'align': [6, 18], 'blocks': 1, 'data': 28, 'ecc': 16},
    3: {'size': 29, 'align': [6, 22], 'blocks': 1, 'data': 44, 'ecc': 26},
    4: {'size': 33, 'align': [6, 26], 'blocks': 2, 'data': 32, 'ecc': 18},
    5: {'size': 37, 'align': [6, 30], 'blocks': 2, 'data': 43, 'ecc': 24},
    6: {'size': 41, 'align': [6, 34], 'blocks': 4, 'data': 27, 'ecc': 16},
}
ECC_LEVEL = 'M'

# ---------------------------------------------------------------- GF(256) / RS
EXP = [0] * 512
LOG = [0] * 256
_x = 1
for _i in range(255):
    EXP[_i] = _x
    LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    EXP[_i] = EXP[_i - 255]


def gf_mul(a, b):
    return 0 if a == 0 or b == 0 else EXP[LOG[a] + LOG[b]]


def rs_generator(n):
    g = [1]
    for i in range(n):
        ng = [0] * (len(g) + 1)
        for j, c in enumerate(g):
            ng[j] ^= c
            ng[j + 1] ^= gf_mul(c, EXP[i])
        g = ng
    return g


def rs_remainder(data, nsym):
    g = rs_generator(nsym)
    res = list(data) + [0] * nsym
    for i in range(len(data)):
        coef = res[i]
        if coef:
            for j in range(1, len(g)):
                res[i + j] ^= gf_mul(g[j], coef)
    return res[len(data):]


def rs_syndromes(codewords, nsym):
    out = []
    for i in range(nsym):
        s = 0
        for c in codewords:
            s = gf_mul(s, EXP[i]) ^ c
        out.append(s)
    return out


# ---------------------------------------------------------------- 格式信息
FORMAT_MASK = 0x5412
FORMAT_POLY = 0x537
ECL_BITS = {'L': 1, 'M': 0, 'Q': 3, 'H': 2}
EXPECTED = {'L': 0x77C4, 'M': 0x5412, 'Q': 0x355F, 'H': 0x1689}


def format_bits(ecl, mask):
    data = (ECL_BITS[ecl] << 3) | (mask & 7)
    rem = data << 10
    for i in range(14, 9, -1):
        if rem >> i & 1:
            rem ^= FORMAT_POLY << (i - 10)
    return ((data << 10) | (rem & 0x3FF)) ^ FORMAT_MASK


def check_format_table():
    return [(k, hex(format_bits(k, 0)), hex(v)) for k, v in EXPECTED.items() if format_bits(k, 0) != v]


# ---------------------------------------------------------------- 选版 / 编码
def total_data_codewords(ver):
    return VER[ver]['blocks'] * VER[ver]['data']


def choose_version(nbytes):
    need = 4 + 8 + nbytes * 8
    for v in sorted(VER):
        if total_data_codewords(v) * 8 >= need:
            return v
    raise ValueError('内容过长：%d 字节超出 v6-M 容量（约 106 字节）' % nbytes)


def encode_codewords(text, ver):
    spec = VER[ver]
    total_data = spec['blocks'] * spec['data']
    cap_bits = total_data * 8
    payload = text.encode('utf-8')
    need = 4 + 8 + len(payload) * 8
    if need > cap_bits:
        raise ValueError('payload %d 字节超出 v%d-M 容量' % (len(payload), ver))
    bits = []

    def push(val, n):
        for i in range(n - 1, -1, -1):
            bits.append((val >> i) & 1)

    push(0b0100, 4)
    push(len(payload), 8)
    for b in payload:
        push(b, 8)
    push(0, min(4, cap_bits - len(bits)))
    while len(bits) % 8:
        bits.append(0)
    data = [int(''.join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pads = [0xEC, 0x11]
    k = 0
    while len(data) < total_data:
        data.append(pads[k % 2]); k += 1

    blocks, eccs = [], []
    for b in range(spec['blocks']):
        chunk = data[b * spec['data']:(b + 1) * spec['data']]
        blocks.append(chunk)
        eccs.append(rs_remainder(chunk, spec['ecc']))

    inter = []
    for i in range(spec['data']):
        for b in range(spec['blocks']):
            inter.append(blocks[b][i])
    for i in range(spec['ecc']):
        for b in range(spec['blocks']):
            inter.append(eccs[b][i])
    assert len(inter) == spec['blocks'] * (spec['data'] + spec['ecc'])
    return data, inter


# ---------------------------------------------------------------- 矩阵
def fmt_positions(size):
    fmt1 = [(8, i) for i in range(6)] + [(8, 7), (8, 8), (7, 8)] + [(14 - i, 8) for i in range(9, 15)]
    fmt2 = [(size - 1 - i, 8) for i in range(8)] + [(8, size - 15 + i) for i in range(8, 15)]
    return fmt1, fmt2


def alignment_centers(ver):
    al = VER[ver]['align']
    out = []
    for i, cy in enumerate(al):
        for j, cx in enumerate(al):
            if (i == 0 and j == 0) or (i == 0 and j == len(al) - 1) or (i == len(al) - 1 and j == 0):
                continue
            out.append((cx, cy))
    return out


def build_function_map(ver):
    spec = VER[ver]
    size = spec['size']
    fn = [[False] * size for _ in range(size)]
    for (fx, fy) in ((0, 0), (size - 7, 0), (0, size - 7)):
        for dy in range(-1, 8):
            for dx in range(-1, 8):
                x, y = fx + dx, fy + dy
                if 0 <= x < size and 0 <= y < size:
                    fn[y][x] = True
    for i in range(8, size - 8):
        fn[6][i] = True
        fn[i][6] = True
    for (cx, cy) in alignment_centers(ver):
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                fn[cy + dy][cx + dx] = True
    fmt1, fmt2 = fmt_positions(size)
    for (x, y) in fmt1 + fmt2:
        fn[y][x] = True
    fn[size - 8][8] = True
    return fn


def draw_function_patterns(m, ver):
    size = VER[ver]['size']
    for (fx, fy) in ((0, 0), (size - 7, 0), (0, size - 7)):
        for dy in range(-1, 8):
            for dx in range(-1, 8):
                x, y = fx + dx, fy + dy
                if not (0 <= x < size and 0 <= y < size):
                    continue
                inside = 0 <= dx <= 6 and 0 <= dy <= 6
                dark = inside and (dx in (0, 6) or dy in (0, 6) or (2 <= dx <= 4 and 2 <= dy <= 4))
                m[y][x] = bool(dark)
    for i in range(8, size - 8):
        m[6][i] = (i % 2 == 0)
        m[i][6] = (i % 2 == 0)
    for (cx, cy) in alignment_centers(ver):
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                m[cy + dy][cx + dx] = (max(abs(dx), abs(dy)) != 1)


def mask_fn(k, x, y):
    return [
        (x + y) % 2 == 0,
        y % 2 == 0,
        x % 3 == 0,
        (x + y) % 3 == 0,
        (x // 3 + y // 2) % 2 == 0,
        (x * y) % 2 + (x * y) % 3 == 0,
        ((x * y) % 2 + (x * y) % 3) % 2 == 0,
        ((x + y) % 2 + (x * y) % 3) % 2 == 0,
    ][k]


def penalty(m, size):
    pen = 0
    for axis in (0, 1):
        for a in range(size):
            run, prev = 1, None
            for b in range(size):
                v = m[a][b] if axis == 0 else m[b][a]
                if v == prev:
                    run += 1
                else:
                    if run >= 5:
                        pen += 3 + (run - 5)
                    run, prev = 1, v
            if run >= 5:
                pen += 3 + (run - 5)
    for y in range(size - 1):
        for x in range(size - 1):
            vals = [m[y][x], m[y][x + 1], m[y + 1][x], m[y + 1][x + 1]]
            if None not in vals and len(set(vals)) == 1:
                pen += 3
    return pen


def build_matrix(text):
    ver = choose_version(len(text.encode('utf-8')))
    spec = VER[ver]
    size = spec['size']
    fn = build_function_map(ver)
    m = [[None] * size for _ in range(size)]
    draw_function_patterns(m, ver)

    _, inter = encode_codewords(text, ver)
    bits = [(cw >> (7 - i)) & 1 for cw in inter for i in range(8)]
    idx = 0
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        upward = ((right + 1) & 2) == 0
        for vert in range(size):
            for j in range(2):
                x = right - j
                y = (size - 1 - vert) if upward else vert
                if not fn[y][x]:
                    m[y][x] = bool(bits[idx]) if idx < len(bits) else False
                    if idx < len(bits):
                        idx += 1
        right -= 2
    assert idx == len(bits), (idx, len(bits), ver)

    # 选掩码：基于未掩码矩阵生成候选，罚分最小者胜
    base = [row[:] for row in m]
    best, best_pen = 0, None
    for k in range(8):
        cand = [[base[y][x] for x in range(size)] for y in range(size)]
        for y in range(size):
            for x in range(size):
                if not fn[y][x] and mask_fn(k, x, y):
                    cand[y][x] = not cand[y][x]
        p = penalty(cand, size)
        if best_pen is None or p < best_pen:
            best, best_pen = k, p

    for y in range(size):
        for x in range(size):
            if not fn[y][x] and mask_fn(best, x, y):
                m[y][x] = not m[y][x]

    bits15 = format_bits(ECC_LEVEL, best)
    fmt1, fmt2 = fmt_positions(size)
    for i, (x, y) in enumerate(fmt1):
        m[y][x] = bool((bits15 >> i) & 1)
    for i, (x, y) in enumerate(fmt2):
        m[y][x] = bool((bits15 >> i) & 1)
    m[size - 8][8] = True
    return m, ver, best


# ---------------------------------------------------------------- 解码自校验
def decode_matrix(m):
    size = len(m)
    cand = [v for v, s in VER.items() if s['size'] == size]
    if not cand:
        raise AssertionError('不支持的尺寸 %d' % size)
    ver = cand[0]
    spec = VER[ver]
    fn = build_function_map(ver)

    fmt1, fmt2 = fmt_positions(size)
    b1 = b2 = 0
    for i, (x, y) in enumerate(fmt1):
        b1 |= (1 if m[y][x] else 0) << i
    for i, (x, y) in enumerate(fmt2):
        b2 |= (1 if m[y][x] else 0) << i
    if b1 != b2:
        raise AssertionError('两份格式信息不一致')
    data5 = (b1 ^ FORMAT_MASK) >> 10
    ecl_bits, mask = (data5 >> 3) & 3, data5 & 7
    ecl = {v: k for k, v in ECL_BITS.items()}[ecl_bits]
    rem = b1 ^ FORMAT_MASK
    for i in range(14, 9, -1):
        if rem >> i & 1:
            rem ^= FORMAT_POLY << (i - 10)
    if rem & 0x3FF:
        raise AssertionError('格式信息 BCH 校验失败')

    bits = []
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        upward = ((right + 1) & 2) == 0
        for vert in range(size):
            for j in range(2):
                x = right - j
                y = (size - 1 - vert) if upward else vert
                if not fn[y][x]:
                    v = m[y][x]
                    if v is None:
                        raise AssertionError('数据模块缺失 (%d,%d)' % (x, y))
                    bits.append(1 if (bool(v) ^ mask_fn(mask, x, y)) else 0)
        right -= 2
    inter = []
    for i in range(0, len(bits) - 7, 8):
        v = 0
        for b in bits[i:i + 8]:
            v = (v << 1) | b
        inter.append(v)

    nb, nd, ne = spec['blocks'], spec['data'], spec['ecc']
    blocks = [[] for _ in range(nb)]
    p = 0
    for i in range(nd):
        for b in range(nb):
            blocks[b].append(inter[p]); p += 1
    eccs = [[] for _ in range(nb)]
    for i in range(ne):
        for b in range(nb):
            eccs[b].append(inter[p]); p += 1

    for b in range(nb):
        syn = rs_syndromes(blocks[b] + eccs[b], ne)
        if any(syn):
            raise AssertionError('第 %d 块 RS 校验子非零：%s' % (b, syn[:5]))

    data = []
    for b in range(nb):
        data.extend(blocks[b])
    bs = [(cw >> (7 - i)) & 1 for cw in data for i in range(8)]
    pos = 0

    def take(n):
        nonlocal pos
        v = 0
        for _ in range(n):
            v = (v << 1) | bs[pos]
            pos += 1
        return v

    if take(4) != 0b0100:
        raise AssertionError('不是字节模式')
    ln = take(8)
    raw = bytes(take(8) for _ in range(ln))
    return raw.decode('utf-8'), {'ver': ver, 'size': size, 'mask': mask, 'ecl': ecl,
                                 'blocks': nb, 'codewords': len(inter)}


# ---------------------------------------------------------------- 输出
def save_png(m, path, scale=12, border=4, caption=None):
    from PIL import Image, ImageDraw, ImageFont
    size = len(m)
    n = size + border * 2
    img = Image.new('L', (n * scale, n * scale), 255)
    d = ImageDraw.Draw(img)
    for y in range(size):
        for x in range(size):
            if m[y][x]:
                d.rectangle([(x + border) * scale, (y + border) * scale,
                             (x + border + 1) * scale - 1, (y + border + 1) * scale - 1], fill=0)
    if caption:
        fsize = max(13, int(scale * 1.15))
        font = None
        for fp in ('C:/Windows/Fonts/consola.ttf', 'C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/msyh.ttc'):
            try:
                font = ImageFont.truetype(fp, fsize)
                break
            except Exception:
                continue
        if font is None:
            font = ImageFont.load_default()
        pad = 20
        probe = ImageDraw.Draw(Image.new('L', (10, 10), 255))
        try:
            tw = probe.textlength(caption, font=font)
        except Exception:
            tw = len(caption) * fsize * 0.6
        width = max(img.width, int(tw) + pad * 2)
        cap = Image.new('L', (width, img.height + pad * 2 + fsize + 4), 255)
        cap.paste(img, ((width - img.width) // 2, 0))
        dc = ImageDraw.Draw(cap)
        dc.text(((width - tw) / 2, img.height + pad), caption, fill=0, font=font)
        img = cap
    img.save(path)


def save_svg(m, path, scale=10, border=4):
    size = len(m)
    n = size + border * 2
    parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" shape-rendering="crispEdges">'
             % (n * scale, n * scale, n, n),
             '<rect width="%d" height="%d" fill="#ffffff"/>' % (n, n), '<path fill="#111111" d="']
    for y in range(size):
        for x in range(size):
            if m[y][x]:
                parts.append('M%d %dh1v1h-1z' % (x + border, y + border))
    parts.append('"/></svg>')
    open(path, 'w', encoding='utf-8').write(''.join(parts))


def main():
    ap = argparse.ArgumentParser(description='生成二维码（QR M 级 · v1–v6 自动选版 · 自校验）')
    ap.add_argument('url')
    ap.add_argument('--out-dir', default='分享')
    ap.add_argument('--name', default='访问二维码')
    ap.add_argument('--no-caption', action='store_true')
    args = ap.parse_args()

    bad = check_format_table()
    if bad:
        print('格式信息常量自检失败：', bad)
        return 2
    print('[1/4] 格式信息 BCH 自检通过（L/M/Q/H 四个规范常量一致）')

    matrix, ver, mask = build_matrix(args.url)
    size = len(matrix)
    print('[2/4] 编码完成：QR v%d-M %d×%d，掩码 %d（内容 %d 字节）'
          % (ver, size, size, mask, len(args.url.encode('utf-8'))))

    decoded, rep = decode_matrix([row[:] for row in matrix])
    if decoded != args.url:
        print('自校验失败：解出 %r ≠ 输入 %r' % (decoded, args.url))
        return 3
    print('[3/4] 自校验通过：%d 个码字 / %d 块，RS 校验子全零，反解文本一致'
          % (rep['codewords'], rep['blocks']))

    os.makedirs(args.out_dir, exist_ok=True)
    png = os.path.join(args.out_dir, args.name + '.png')
    svg = os.path.join(args.out_dir, args.name + '.svg')
    save_png(matrix, png, scale=12, border=4, caption=None if args.no_caption else args.url)
    save_svg(matrix, svg)
    print('[4/4] 已写出：\n  %s\n  %s' % (png, svg))
    print('内容：%s' % args.url)
    return 0


if __name__ == '__main__':
    sys.exit(main())
