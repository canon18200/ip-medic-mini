/* ============================================================================
   IP-MEDIC v3 · core/qr.js — 零依赖二维码编码（字节模式 · 纠错等级 M · 版本 1–10）
   用途：IP 主页右上角「二维码」弹窗，把主页地址生成可扫的二维码（SVG）。
   不依赖第三方库 / 网络；Node 中可直接加载（tests 用 decode() 做自校验）。
   口径与 tools/make_qr.py 一致（v1–v6 逐位相同），并扩展到 v7–v10（多块 + 版本信息）。
   ========================================================================== */
(function (IPM) {
  'use strict';

  /* 版本表（纠错 M）：size / 对齐图案中心 / 数据块 [块数, 每块数据码字] / 每块纠错码字 */
  const VER = {
    1: { size: 21, align: [], groups: [[1, 16]], ecc: 10 },
    2: { size: 25, align: [6, 18], groups: [[1, 28]], ecc: 16 },
    3: { size: 29, align: [6, 22], groups: [[1, 44]], ecc: 26 },
    4: { size: 33, align: [6, 26], groups: [[2, 32]], ecc: 18 },
    5: { size: 37, align: [6, 30], groups: [[2, 43]], ecc: 24 },
    6: { size: 41, align: [6, 34], groups: [[4, 27]], ecc: 16 },
    7: { size: 45, align: [6, 22, 38], groups: [[4, 31]], ecc: 18 },
    8: { size: 49, align: [6, 24, 42], groups: [[2, 38], [2, 39]], ecc: 22 },
    9: { size: 53, align: [6, 26, 46], groups: [[3, 36], [2, 37]], ecc: 22 },
    10: { size: 57, align: [6, 28, 50], groups: [[4, 43], [1, 44]], ecc: 26 }
  };
  const MAX_VER = 10;
  const ECL_BITS = 0;                 /* M */
  const FORMAT_MASK = 0x5412;
  const FORMAT_POLY = 0x537;
  const VERSION_POLY = 0x1F25;

  /* ---------------------------------------------------------------- GF(256) / RS */
  const EXP = new Array(512);
  const LOG = new Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

  function rsGenerator(n) {
    let g = [1];
    for (let i = 0; i < n; i++) {
      const ng = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gfMul(g[j], EXP[i]); }
      g = ng;
    }
    return g;
  }
  function rsRemainder(data, nsym) {
    const g = rsGenerator(nsym);
    const res = data.concat(new Array(nsym).fill(0));
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef) for (let j = 1; j < g.length; j++) res[i + j] ^= gfMul(g[j], coef);
    }
    return res.slice(data.length);
  }
  function rsSyndromes(codewords, nsym) {
    const out = [];
    for (let i = 0; i < nsym; i++) {
      let s = 0;
      for (const c of codewords) s = gfMul(s, EXP[i]) ^ c;
      out.push(s);
    }
    return out;
  }

  /* ---------------------------------------------------------------- 格式 / 版本信息 */
  function formatBits(eclBits, mask) {
    const data = ((eclBits & 3) << 3) | (mask & 7);
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= FORMAT_POLY << (i - 10);
    return ((data << 10) | (rem & 0x3FF)) ^ FORMAT_MASK;
  }
  function versionBits(ver) {
    let rem = ver << 12;
    for (let i = 17; i >= 12; i--) if ((rem >>> i) & 1) rem ^= VERSION_POLY << (i - 12);
    return (ver << 12) | (rem & 0xFFF);
  }

  /* ---------------------------------------------------------------- 字节 / 选版 */
  function utf8Bytes(text) {
    const s = String(text == null ? '' : text);
    if (typeof TextEncoder === 'function') return Array.from(new TextEncoder().encode(s));
    const out = [];
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        const c2 = s.charCodeAt(++i);
        const cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
      } else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return out;
  }
  function utf8Text(bytes) {
    if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(Uint8Array.from(bytes));
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }

  const countBits = (ver) => (ver < 10 ? 8 : 16);
  function blockLayout(ver) {
    const lens = [];
    VER[ver].groups.forEach(([n, len]) => { for (let i = 0; i < n; i++) lens.push(len); });
    return lens;
  }
  const totalData = (ver) => blockLayout(ver).reduce((a, b) => a + b, 0);

  function chooseVersion(nbytes) {
    for (let v = 1; v <= MAX_VER; v++) {
      if (totalData(v) * 8 >= 4 + countBits(v) + nbytes * 8) return v;
    }
    throw new Error('内容过长：' + nbytes + ' 字节超出 v' + MAX_VER + '-M 容量（约 213 字节）');
  }

  function encodeCodewords(bytes, ver) {
    const lens = blockLayout(ver);
    const total = lens.reduce((a, b) => a + b, 0);
    const capBits = total * 8;
    const bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, countBits(ver));
    bytes.forEach((b) => push(b, 8));
    push(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }
    const pads = [0xEC, 0x11];
    for (let k = 0; data.length < total; k++) data.push(pads[k % 2]);

    /* 切块 → 每块算纠错 → 交织 */
    const blocks = [];
    let off = 0;
    lens.forEach((len) => { blocks.push(data.slice(off, off + len)); off += len; });
    const eccs = blocks.map((b) => rsRemainder(b, VER[ver].ecc));
    const inter = [];
    const maxLen = Math.max.apply(null, lens);
    for (let i = 0; i < maxLen; i++) blocks.forEach((b) => { if (i < b.length) inter.push(b[i]); });
    for (let i = 0; i < VER[ver].ecc; i++) eccs.forEach((e) => inter.push(e[i]));
    return { data, inter, blocks, eccs };
  }

  /* ---------------------------------------------------------------- 矩阵 */
  function fmtPositions(size) {
    const fmt1 = [];
    for (let i = 0; i < 6; i++) fmt1.push([8, i]);
    fmt1.push([8, 7], [8, 8], [7, 8]);
    for (let i = 9; i < 15; i++) fmt1.push([14 - i, 8]);
    const fmt2 = [];
    for (let i = 0; i < 8; i++) fmt2.push([size - 1 - i, 8]);
    for (let i = 8; i < 15; i++) fmt2.push([8, size - 15 + i]);
    return [fmt1, fmt2];
  }
  function versionPositions(size) {
    const a = [], b = [];
    for (let i = 0; i < 18; i++) {
      const p = size - 11 + (i % 3), q = Math.floor(i / 3);
      a.push([p, q]);   /* 右上 */
      b.push([q, p]);   /* 左下 */
    }
    return [a, b];
  }
  function alignmentCenters(ver) {
    const al = VER[ver].align;
    const out = [];
    for (let i = 0; i < al.length; i++) {
      for (let j = 0; j < al.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
        out.push([al[j], al[i]]);
      }
    }
    return out;
  }
  function buildFunctionMap(ver) {
    const size = VER[ver].size;
    const fn = [];
    for (let y = 0; y < size; y++) fn.push(new Array(size).fill(false));
    [[0, 0], [size - 7, 0], [0, size - 7]].forEach(([fx, fy]) => {
      for (let dy = -1; dy <= 7; dy++) {
        for (let dx = -1; dx <= 7; dx++) {
          const x = fx + dx, y = fy + dy;
          if (x >= 0 && x < size && y >= 0 && y < size) fn[y][x] = true;
        }
      }
    });
    for (let i = 8; i < size - 8; i++) { fn[6][i] = true; fn[i][6] = true; }
    alignmentCenters(ver).forEach(([cx, cy]) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) fn[cy + dy][cx + dx] = true;
    });
    const [f1, f2] = fmtPositions(size);
    f1.concat(f2).forEach(([x, y]) => { fn[y][x] = true; });
    if (ver >= 7) {
      const [v1, v2] = versionPositions(size);
      v1.concat(v2).forEach(([x, y]) => { fn[y][x] = true; });
    }
    fn[size - 8][8] = true;
    return fn;
  }
  function drawFunctionPatterns(m, ver) {
    const size = VER[ver].size;
    [[0, 0], [size - 7, 0], [0, size - 7]].forEach(([fx, fy]) => {
      for (let dy = -1; dy <= 7; dy++) {
        for (let dx = -1; dx <= 7; dx++) {
          const x = fx + dx, y = fy + dy;
          if (x < 0 || x >= size || y < 0 || y >= size) continue;
          const inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
          const dark = inside && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
          m[y][x] = !!dark;
        }
      }
    });
    for (let i = 8; i < size - 8; i++) { m[6][i] = (i % 2 === 0); m[i][6] = (i % 2 === 0); }
    alignmentCenters(ver).forEach(([cx, cy]) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) m[cy + dy][cx + dx] = (Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    });
  }
  function maskFn(k, x, y) {
    switch (k) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    }
  }
  function penalty(m, size) {
    let pen = 0;
    for (let axis = 0; axis < 2; axis++) {
      for (let a = 0; a < size; a++) {
        let run = 1, prev = null;
        for (let b = 0; b < size; b++) {
          const v = axis === 0 ? m[a][b] : m[b][a];
          if (v === prev) run++;
          else { if (run >= 5) pen += 3 + (run - 5); run = 1; prev = v; }
        }
        if (run >= 5) pen += 3 + (run - 5);
      }
    }
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const v = m[y][x];
        if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) pen += 3;
      }
    }
    return pen;
  }
  function zigzag(size, fn, visit) {
    let right = size - 1;
    while (right >= 1) {
      if (right === 6) right = 5;
      const upward = ((right + 1) & 2) === 0;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const y = upward ? (size - 1 - vert) : vert;
          if (!fn[y][x]) visit(x, y);
        }
      }
      right -= 2;
    }
  }

  /* ---------------------------------------------------------------- 编码 */
  function encode(text) {
    const bytes = utf8Bytes(text);
    const ver = chooseVersion(bytes.length);
    const size = VER[ver].size;
    const fn = buildFunctionMap(ver);
    const m = [];
    for (let y = 0; y < size; y++) m.push(new Array(size).fill(null));
    drawFunctionPatterns(m, ver);

    const { inter } = encodeCodewords(bytes, ver);
    const bits = [];
    inter.forEach((cw) => { for (let i = 7; i >= 0; i--) bits.push((cw >>> i) & 1); });
    let idx = 0;
    zigzag(size, fn, (x, y) => {
      m[y][x] = idx < bits.length ? !!bits[idx++] : false;
    });
    if (idx !== bits.length) throw new Error('二维码数据位与容量不一致：' + idx + ' / ' + bits.length);

    /* 选掩码：罚分最小者胜 */
    let best = 0, bestPen = null;
    for (let k = 0; k < 8; k++) {
      const cand = m.map((row) => row.slice());
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && maskFn(k, x, y)) cand[y][x] = !cand[y][x];
      const p = penalty(cand, size);
      if (bestPen === null || p < bestPen) { best = k; bestPen = p; }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && maskFn(best, x, y)) m[y][x] = !m[y][x];

    const fb = formatBits(ECL_BITS, best);
    const [f1, f2] = fmtPositions(size);
    f1.forEach(([x, y], i) => { m[y][x] = !!((fb >>> i) & 1); });
    f2.forEach(([x, y], i) => { m[y][x] = !!((fb >>> i) & 1); });
    if (ver >= 7) {
      const vb = versionBits(ver);
      const [v1, v2] = versionPositions(size);
      v1.forEach(([x, y], i) => { m[y][x] = !!((vb >>> i) & 1); });
      v2.forEach(([x, y], i) => { m[y][x] = !!((vb >>> i) & 1); });
    }
    m[size - 8][8] = true;
    return { version: ver, size, mask: best, modules: m };
  }

  /* ---------------------------------------------------------------- 解码（自校验用） */
  function decode(modules) {
    const size = modules.length;
    const ver = Object.keys(VER).map(Number).find((v) => VER[v].size === size);
    if (!ver) throw new Error('不支持的尺寸 ' + size);
    const fn = buildFunctionMap(ver);

    const [f1, f2] = fmtPositions(size);
    let b1 = 0, b2 = 0;
    f1.forEach(([x, y], i) => { if (modules[y][x]) b1 |= (1 << i); });
    f2.forEach(([x, y], i) => { if (modules[y][x]) b2 |= (1 << i); });
    if (b1 !== b2) throw new Error('两份格式信息不一致');
    const eclBits = ((b1 ^ FORMAT_MASK) >>> 13) & 3;
    const mask = ((b1 ^ FORMAT_MASK) >>> 10) & 7;
    let rem = b1 ^ FORMAT_MASK;
    for (let i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= FORMAT_POLY << (i - 10);
    if (rem & 0x3FF) throw new Error('格式信息 BCH 校验失败');
    if (eclBits !== ECL_BITS) throw new Error('纠错等级不是 M');

    if (ver >= 7) {
      const [v1, v2] = versionPositions(size);
      let c1 = 0, c2 = 0;
      v1.forEach(([x, y], i) => { if (modules[y][x]) c1 |= (1 << i); });
      v2.forEach(([x, y], i) => { if (modules[y][x]) c2 |= (1 << i); });
      if (c1 !== c2 || c1 !== versionBits(ver)) throw new Error('版本信息校验失败');
    }

    const bits = [];
    zigzag(size, fn, (x, y) => {
      const v = modules[y][x];
      if (v === null || v === undefined) throw new Error('数据模块缺失 (' + x + ',' + y + ')');
      bits.push((v ? 1 : 0) ^ (maskFn(mask, x, y) ? 1 : 0));
    });
    const inter = [];
    for (let i = 0; i + 7 < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      inter.push(v);
    }
    const lens = blockLayout(ver);
    const blocks = lens.map(() => []);
    let k = 0;
    const maxLen = Math.max.apply(null, lens);
    for (let i = 0; i < maxLen; i++) {
      lens.forEach((len, bi) => { if (i < len) blocks[bi].push(inter[k++]); });
    }
    const eccs = lens.map(() => []);
    for (let i = 0; i < VER[ver].ecc; i++) lens.forEach((_, bi) => eccs[bi].push(inter[k++]));
    blocks.forEach((b, bi) => {
      const syn = rsSyndromes(b.concat(eccs[bi]), VER[ver].ecc);
      if (syn.some((s) => s !== 0)) throw new Error('第 ' + (bi + 1) + ' 块 RS 校验子不为零');
    });
    const data = [].concat.apply([], blocks);
    const dbits = [];
    data.forEach((cw) => { for (let i = 7; i >= 0; i--) dbits.push((cw >>> i) & 1); });
    const take = (off, n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | dbits[off + i]; return v; };
    const mode = take(0, 4);
    if (mode !== 0b0100) throw new Error('不是字节模式');
    const n = take(4, countBits(ver));
    const out = [];
    for (let i = 0; i < n; i++) out.push(take(4 + countBits(ver) + i * 8, 8));
    return utf8Text(out);
  }

  /* ---------------------------------------------------------------- SVG */
  function svg(text, opts) {
    opts = opts || {};
    const q = encode(text);
    const margin = opts.margin == null ? 4 : opts.margin;
    const px = opts.pixel || 6;
    const dim = q.size + margin * 2;
    let path = '';
    for (let y = 0; y < q.size; y++) {
      for (let x = 0; x < q.size; x++) {
        if (q.modules[y][x]) path += 'M' + (x + margin) + ',' + (y + margin) + 'h1v1h-1z';
      }
    }
    const label = opts.label || ('二维码：' + String(text).slice(0, 60));
    return '<svg xmlns="http://www.w3.org/2000/svg" class="ipm-qr" viewBox="0 0 ' + dim + ' ' + dim + '" width="' + (dim * px) + '" height="' + (dim * px) + '"' +
      ' shape-rendering="crispEdges" role="img" aria-label="' + String(label).replace(/[&<>"]/g, '') + '">' +
      '<rect width="' + dim + '" height="' + dim + '" fill="' + (opts.light || '#ffffff') + '"/>' +
      '<path d="' + path + '" fill="' + (opts.dark || '#000000') + '"/></svg>';
  }

  IPM.qr = { VER, MAX_VER, encode, decode, svg, formatBits, versionBits, utf8Bytes };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
