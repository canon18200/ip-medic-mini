/* ============================================================================
   IP-MEDIC v2 · core/util.js — 基础工具（无 DOM 依赖，可在 Node 中加载）
   ========================================================================== */
(function (IPM) {
  'use strict';

  const $ = (sel, root) => (root || (typeof document !== 'undefined' ? document : null) || { querySelector: () => null }).querySelector(sel);
  const $$ = (sel, root) => Array.from(((root || (typeof document !== 'undefined' ? document : null) || { querySelectorAll: () => [] }).querySelectorAll(sel)) || []);

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const attr = esc;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d == null ? 1 : d) : '—');
  const int = (v) => String(Math.round(Number(v) || 0));
  const pct = (v, d) => (Number.isFinite(Number(v)) ? (Number(v) * 100).toFixed(d == null ? 0 : d) + '%' : '—');
  const yuan = (v, d) => {
    const n = Number(v) || 0;
    return '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
  };
  const bytes = (n) => {
    const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let v = Number(n) || 0, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2)) + ' ' + u[i];
  };

  const pad = (n) => String(n).padStart(2, '0');
  const ts = (d) => {
    const t = d || new Date();
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  };
  const day = (d) => ts(d).slice(0, 10);
  const iso = (d) => (d || new Date()).toISOString();
  const fromNow = (days) => new Date(Date.now() + days * 86400000);

  let uidSeq = 0;
  const uid = (prefix) => {
    uidSeq = (uidSeq + 1) % 1296;
    return (prefix || 'ID') + '-' + Date.now().toString(36).toUpperCase().slice(-4) + uidSeq.toString(36).toUpperCase().padStart(2, '0') + Math.random().toString(36).slice(2, 4).toUpperCase();
  };

  /* 规范化 JSON：字典序键，供哈希使用 */
  function canon(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  const clone = (v) => (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  const sum = (arr, fn) => arr.reduce((a, x) => a + (fn ? fn(x) : x), 0);
  const median = (arr) => {
    const a = arr.map(Number).filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  const uniq = (arr) => Array.from(new Set(arr));


  /* 每个维度最关键的一条用户输入（雷达图例 / 方向卡共用） */
  function dimBrief(state, id) {
    const f = (state && state.sixdimForm) || {};
    const prof = (state && state.profile) || {};
    const cut = (x, n) => {
      const t = String(x || '').replace(/\s+/g, ' ').trim();
      return t.length > n ? t.slice(0, n) + '…' : t;
    };
    const tokens = (x) => String(x || '').split(/[、,，\s\/]+/).filter(Boolean);
    if (id === 'visual') return f.avatarName ? '已传首页截图' : (prof.sentence ? cut(prof.sentence, 12) : '未上传');
    if (id === 'interest') { const t = tokens(f.interests); return t.length ? t.slice(0, 2).join('、') : '未填写'; }
    if (id === 'ability') { const t = tokens(f.skills); return t.length ? t.slice(0, 2).join('、') : '未填写'; }
    if (id === 'persona') {
      if (f.mbtiType) return f.mbtiType;
      if (IPM.sixdimForm) { try { const t = IPM.sixdimForm.mbtiType(f); if (t && t.length === 4) return t; } catch (e) { /* noop */ } }
      return '未测';
    }
    if (id === 'capital') return f.resources ? cut(f.resources, 12) : '未填写';
    if (id === 'potential') return f.career ? cut(f.career, 12) : (f.goal ? cut(f.goal, 12) : '未填写');
    return '';
  }

  IPM.util = {
    $, $$, esc, attr, clamp, num, int, pct, yuan, bytes, ts, day, iso, fromNow, uid,
    canon, clone, sum, median, uniq, pad, dimBrief
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
