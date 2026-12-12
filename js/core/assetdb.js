/* ============================================================================
   IP-MEDIC v2 · core/assetdb.js — 二进制资产存储（IndexedDB，不可用时降级内存）
   由「材料组」维护。契约：
     available                    → boolean（当前是否真的走 IndexedDB）
     put(blob, {name,mime,key,onProgress}) → Promise<{key,size,sha256,digestMode,mode}>
     get(key) / getMeta(key)      → Promise<Blob|null> / Promise<meta|null>
     del(key)                     → Promise<boolean>
     usage()                      → Promise<{bytes,count,mode}>
     clear()                      → Promise<{cleared:number}>
     putText(text) / getText(key) → Promise<…>
     stats() / probe()            → Promise<{mode,degraded,reason,available,bytes,count}>
   设计要点：
   - 二进制只进 IndexedDB（localStorage 只存元数据，体积小、不会爆配额）。
   - 内容摘要：优先 crypto.subtle（file:// 在 Edge/Chrome 属安全上下文可用）；
     不可用时降级为 IPM.hash.sha256 前 64KB，并用 digestMode='prefix64k' 明确标注。
   - 大文件（>50MB）分片读取，onProgress(ratio, phase) 回报 read / digest / write。
   - IndexedDB 不可用（Node 测试、隐私模式、被禁用）→ 内存 Map，degraded=true，
     UI 必须提示「刷新后丢失」，绝不假装写入成功。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const DB = 'ipmedic.assets';
  const STORE = 'blobs';
  const DB_VER = 1;
  const CHUNK = 4 * 1024 * 1024;      // 分片读取 4MB
  const BIG = 50 * 1024 * 1024;       // 大文件阈值 50MB
  const PREFIX_BYTES = 64 * 1024;     // 降级摘要取前 64KB
  const TB = (typeof IPM.store !== 'undefined' && IPM.store && Number(IPM.store.TB)) || 1099511627776; // 1 TB = 1024^4 字节（与 IPM.store.TB 同口径）

  /* 市场参考价区间（元 / GB / 月，2026 国内公有云对象存储公开目录价的区间口径）
     ※ 仅用于「量级示意」，不是报价、不含外网下行流量与请求费、不含商务折扣。 */
  const PRICE = {
    standard: [0.10, 0.12],
    infrequent: [0.03, 0.05],
    archive: [0.01, 0.02]
  };
  const TIER_LABEL = { standard: '标准存储', infrequent: '低频访问', archive: '归档存储' };

  let dbp = null;
  let mode = typeof indexedDB !== 'undefined' ? 'idb' : 'memory';
  let degradeReason = typeof indexedDB !== 'undefined' ? '' : 'IndexedDB 不可用（当前环境 / 隐私模式）';
  let warned = false;
  const mem = new Map();          // key -> {key, blob, meta}
  const counters = { puts: 0, gets: 0, dels: 0 };

  function markMemory(reason) {
    const wasIdb = mode === 'idb';
    mode = 'memory';
    if (!degradeReason) degradeReason = String(reason || 'IndexedDB 写入失败');
    if (wasIdb && !warned) {
      warned = true;
      try { console.warn('[assetdb] IndexedDB 不可用，已降级到内存存储（刷新后丢失）：' + degradeReason); } catch (e) { /* noop */ }
    }
  }

  const hex = (u8) => {
    let s = '';
    for (let i = 0; i < u8.length; i++) s += u8[i].toString(16).padStart(2, '0');
    return s;
  };

  /* ------------------------------------------------------------ IndexedDB */
  function open() {
    if (dbp) return dbp;
    const p = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB 不可用')); return; }
      let req;
      try { req = indexedDB.open(DB, DB_VER); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
      req.onblocked = () => reject(new Error('IndexedDB 被其它页面占用（请关闭其它标签页）'));
    });
    dbp = p.catch((e) => { markMemory(e && e.message); throw e; });
    return dbp;
  }

  function txGet(db, key) {
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(STORE, 'readonly'); } catch (e) { reject(e); return; }
      const r = tx.objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => reject(r.error || new Error('读取失败'));
    });
  }
  function txPut(db, key, rec) {
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(STORE, 'readwrite'); } catch (e) { reject(e); return; }
      tx.objectStore(STORE).put(rec, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('写入失败'));
      tx.onabort = () => reject(tx.error || new Error('写入被中止'));
    });
  }
  function txDel(db, key) {
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(STORE, 'readwrite'); } catch (e) { reject(e); return; }
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('删除失败'));
    });
  }
  function txClear(db) {
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(STORE, 'readwrite'); } catch (e) { reject(e); return; }
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('清空失败'));
    });
  }
  function txAll(db) {
    return new Promise((resolve, reject) => {
      const out = [];
      let tx;
      try { tx = db.transaction(STORE, 'readonly'); } catch (e) { reject(e); return; }
      const cr = tx.objectStore(STORE).openCursor();
      cr.onsuccess = () => {
        const c = cr.result;
        if (c) { out.push(c.value); c.continue(); } else resolve(out);
      };
      cr.onerror = () => reject(cr.error || new Error('遍历失败'));
    });
  }

  /* ---------------------------------------------------------------- 摘要 */
  async function readAll(blob, onProgress) {
    const size = blob.size || 0;
    if (size <= CHUNK) {
      const buf = await blob.arrayBuffer();
      if (onProgress) onProgress(1, 'read');
      return new Uint8Array(buf);
    }
    const parts = [];
    let read = 0;
    for (let off = 0; off < size; off += CHUNK) {
      const slice = blob.slice(off, Math.min(off + CHUNK, size));
      parts.push(new Uint8Array(await slice.arrayBuffer()));
      read += slice.size;
      if (onProgress) onProgress(read / size, 'read');
    }
    const out = new Uint8Array(read);
    let pos = 0;
    for (let i = 0; i < parts.length; i++) { out.set(parts[i], pos); pos += parts[i].length; }
    return out;
  }

  async function digest(bytes) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    try {
      if (typeof crypto !== 'undefined' && crypto && crypto.subtle && crypto.subtle.digest) {
        const buf = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
        const h = await crypto.subtle.digest('SHA-256', buf);
        return { sha256: hex(new Uint8Array(h)), digestMode: 'sha256' };
      }
    } catch (e) { /* 非安全上下文 / 算法不可用 → 降级 */ }
    const head = view.length > PREFIX_BYTES ? view.subarray(0, PREFIX_BYTES) : view;
    return {
      sha256: IPM.hash.sha256(head),
      digestMode: head.length < view.length ? 'prefix64k' : 'js-full'
    };
  }

  /* ---------------------------------------------------------------- 读写 */
  async function find(key) {
    if (mode === 'idb') {
      try {
        const db = await open();
        const rec = await txGet(db, key);
        if (rec) return rec;
      } catch (e) { /* 已降级到内存 */ }
    }
    return mem.get(key) || null;
  }

  async function put(blob, meta) {
    meta = meta || {};
    if (!blob || typeof blob.arrayBuffer !== 'function') throw new Error('put() 需要一个 Blob / File');
    const key = meta.key || IPM.util.uid('BLB');
    const size = Number(blob.size) || 0;
    const big = size > BIG;
    const label = meta.name || (blob.name || '') || key;
    if (big && meta.onProgress) meta.onProgress(0, 'read');
    const bytes = await readAll(blob, (r, phase) => {
      if (big && meta.onProgress) meta.onProgress(r * 0.4, phase || 'read');
    });
    if (big && meta.onProgress) meta.onProgress(0.4, 'digest');
    const d = await digest(bytes);
    if (big && meta.onProgress) meta.onProgress(0.7, 'write');
    const rec = {
      key,
      blob,
      meta: {
        key,
        name: meta.name || blob.name || '',
        mime: meta.mime || blob.type || '',
        size,
        sha256: d.sha256,
        digestMode: d.digestMode,
        ts: IPM.util.ts()
      }
    };
    let stored = 'idb';
    if (mode === 'idb') {
      try {
        const db = await open();
        await txPut(db, key, rec);
      } catch (e) {
        markMemory(e && e.message);
        mem.set(key, rec);
        stored = 'memory';
      }
    } else {
      mem.set(key, rec);
      stored = 'memory';
    }
    if (big && meta.onProgress) meta.onProgress(1, 'done');
    counters.puts++;
    return { key, size, sha256: d.sha256, digestMode: d.digestMode, mode: stored, name: label };
  }

  async function get(key) {
    counters.gets++;
    const rec = await find(key);
    return rec ? (rec.blob || null) : null;
  }

  async function getMeta(key) {
    const rec = await find(key);
    return rec ? (rec.meta || null) : null;
  }

  async function del(key) {
    counters.dels++;
    let removed = false;
    if (mem.delete(key)) removed = true;
    if (mode === 'idb') {
      try {
        const db = await open();
        const had = await txGet(db, key);
        if (had) { await txDel(db, key); removed = true; }
      } catch (e) { /* ignore */ }
    }
    return removed;
  }

  async function usage() {
    let bytes = 0, count = 0;
    if (mode === 'idb') {
      try {
        const db = await open();
        const rows = await txAll(db);
        rows.forEach((r) => {
          if (r && r.meta) { bytes += Number(r.meta.size) || 0; count++; }
        });
      } catch (e) { /* fallthrough */ }
    }
    mem.forEach((r) => {
      if (r && r.meta) { bytes += Number(r.meta.size) || 0; count++; }
    });
    return { bytes, count, mode };
  }

  async function clear() {
    const before = await usage();
    mem.clear();
    let cleared = before.count;
    if (mode === 'idb') {
      try {
        const db = await open();
        await txClear(db);
      } catch (e) { /* ignore */ }
    }
    return { cleared, bytes: before.bytes };
  }

  async function putText(text, meta) {
    const m = Object.assign({ name: 'text.txt', mime: 'text/plain;charset=utf-8' }, meta || {});
    let blob;
    if (typeof Blob !== 'undefined') blob = new Blob([String(text == null ? '' : text)], { type: m.mime });
    else {
      // 极端环境（无 Blob）：把字符串包成最小可用对象，仅内存模式可用
      const buf = new TextEncoder().encode(String(text == null ? '' : text));
      blob = { size: buf.length, type: m.mime, arrayBuffer: async () => buf.buffer };
    }
    return put(blob, m);
  }

  async function getText(key) {
    const b = await get(key);
    if (!b) return '';
    if (typeof b.text === 'function') return b.text();
    return '';
  }

  async function stats() {
    const u = await usage();
    return {
      mode, degraded: mode === 'memory', reason: degradeReason,
      available: mode === 'idb', bytes: u.bytes, count: u.count,
      counters: Object.assign({}, counters)
    };
  }

  /* ============================================================ 存储模型
     纯函数：给「材料库 / 1TB 空间」共用。不碰 DOM、不写状态。 */
  const gbOf = (bytes) => (Number(bytes) || 0) / 1073741824;

  function quotaOf(state) {
    const q = state && state.storage && state.storage.quotaBytes;
    const n = Number(q);
    return Number.isFinite(n) && n > 0 ? n : TB;
  }

  function isAiAsset(a) {
    if (!a) return false;
    if (a.origin === 'ai') return true;
    if (a.ai && (a.ai.model || a.ai.prompt)) return true;
    return /AI/i.test(String(a.source || '')) || (a.tags || []).some((t) => /AI/i.test(String(t)));
  }

  function tierOf(a) {
    if (!a) return 'standard';
    if (a.verify === '作废' || a.refOnly) return 'archive';
    const sz = Number(a.size) || 0;
    if ((a.type === 'video' || a.type === 'model') && sz > 20 * 1024 * 1024) return 'infrequent';
    if (a.type === 'album' && sz > 100 * 1024 * 1024) return 'archive';
    return 'standard';
  }

  function usedOf(assets, storage) {
    const list = Array.isArray(assets) ? assets : [];
    const objects = storage && Array.isArray(storage.objects) ? storage.objects : [];
    const out = {
      bytes: 0, count: 0,
      byType: {}, bySource: { '本人原创': 0, '合作': 0, 'AI': 0 }, byTier: { standard: 0, infrequent: 0, archive: 0 },
      voidedBytes: 0, refBytes: 0, aiBytes: 0,
      dedup: { assets: list.length, objects: objects.length, strayObjects: 0, strayBytes: 0 }
    };
    /* 已登记的层（storage.objects[].tier）优先；没有登记时按体积/状态规则推断 */
    const storedTier = {};
    objects.forEach((o) => { if (o && o.assetId && o.tier) storedTier[o.assetId] = o.tier; });
    const seen = {};
    list.forEach((a) => {
      if (!a) return;
      const sz = Number(a.size) || 0;
      out.bytes += sz; out.count++;
      seen[a.id] = true;
      const t = a.type || 'other';
      out.byType[t] = (out.byType[t] || 0) + sz;
      const tier = storedTier[a.id] || tierOf(a);
      out.byTier[tier] = (out.byTier[tier] || 0) + sz;
      const src = isAiAsset(a) ? 'AI' : (/合作/.test(String(a.source || '')) ? '合作' : '本人原创');
      out.bySource[src] = (out.bySource[src] || 0) + sz;
      if (a.verify === '作废') out.voidedBytes += sz;
      if (a.refOnly) out.refBytes += sz;
      if (isAiAsset(a)) out.aiBytes += sz;
    });
    /* storage.objects 只作「可选补充」：按 assetId 去重，资产表里已有的不重复计 */
    objects.forEach((o) => {
      if (!o || seen[o.assetId]) return;
      const b = Number(o.bytes) || 0;
      out.bytes += b; out.count++;
      out.dedup.strayObjects++; out.dedup.strayBytes += b;
      out.byType.other = (out.byType.other || 0) + b;
      out.byTier[o.tier || 'standard'] = (out.byTier[o.tier || 'standard'] || 0) + b;
    });
    return out;
  }

  function costOf(gbByTier) {
    const detail = [];
    let min = 0, max = 0;
    ['standard', 'infrequent', 'archive'].forEach((t) => {
      const g = Number(gbByTier && gbByTier[t]) || 0;
      const p = PRICE[t] || [0, 0];
      const lo = g * p[0], hi = g * p[1];
      min += lo; max += hi;
      detail.push({ tier: t, label: TIER_LABEL[t], gb: g, min: lo, max: hi, unit: p });
    });
    return { min, max, detail };
  }

  const api = {
    DB, STORE, TB, PRICE, TIER_LABEL, BIG, PREFIX_BYTES,
    get available() { return mode === 'idb'; },
    get degraded() { return mode === 'memory'; },
    get reason() { return degradeReason; },
    get mode() { return mode; },
    put, get, getMeta, del, usage, clear, putText, getText, stats,
    probe: stats,
    find,
    model: { gbOf, quotaOf, usedOf, tierOf, isAiAsset, costOf, PRICE, TIER_LABEL, TB }
  };
  IPM.assetdb = api;
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
