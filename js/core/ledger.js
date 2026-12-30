/* ============================================================================
   IP-MEDIC v2 · core/ledger.js — 只追加账本（证据链 + 审计链）
   两条链都是哈希链：hash = SHA256(prev | seq | ts | kind | id | canon(content))
   证据一旦入柜，其「入柜内容」不可变；状态变更（核验 / 作废）以追加记录方式留痕。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, H = IPM.hash;

  function lastEvHash(state) {
    const ev = state.evidence || [];
    if (!ev.length) return 'GENESIS';
    const sealed = ev.filter((e) => e.sealed).sort((a, b) => a.sealed.seq - b.sealed.seq);
    return sealed.length ? sealed[sealed.length - 1].sealed.hash : 'GENESIS';
  }
  function lastAudit(state) {
    const l = state.ledger || [];
    return l.length ? l[l.length - 1].hash : 'GENESIS';
  }

  /* ---------------------------------------------------------- 审计链（通用） */
  function audit(state, opts) {
    state.ledger = state.ledger || [];
    const seq = state.ledger.length;
    const ts = opts.ts || U.ts();
    const action = opts.action || 'unknown';
    const target = opts.target || '';
    const detail = opts.detail || {};
    const prevHash = lastAudit(state);
    const entry = {
      seq, ts, actor: opts.actor || (state.meta && state.meta.owner) || 'SYSTEM',
      action, target, detail, prevHash, hash: H.chainHash(prevHash, seq, ts, action, target, detail)
    };
    state.ledger.push(entry);
    return entry;
  }

  function verifyAudit(state) {
    const l = state.ledger || [];
    let prev = 'GENESIS';
    for (let i = 0; i < l.length; i++) {
      const e = l[i];
      const h = H.chainHash(prev, e.seq, e.ts, e.action, e.target, e.detail);
      if (h !== e.hash) return { ok: false, count: l.length, brokenAt: e.seq, expected: h, actual: e.hash };
      prev = e.hash;
    }
    return { ok: true, count: l.length, head: prev };
  }

  /* ------------------------------------------------------------ 证据链（只追加） */
  function addEvidence(state, opts) {
    opts = opts || {};
    state.evidence = state.evidence || [];
    const id = opts.id || U.uid('EV');
    const ts = opts.ts || U.ts();
    const module = opts.module || 'sixdim';
    const seq = state.evidence.length;
    const prevHash = lastEvHash(state);
    /* 2026-12-30：负责人（owner）在入柜时与证据内容一起封存，之后不可修改；
       兼容旧调用里用 opts.content 传 name/note/type/from 的写法（此前会被忽略） */
    const extra = (opts.content && typeof opts.content === 'object') ? opts.content : {};
    const fallbackOwner = String((state.meta && state.meta.owner) || (state.profile && state.profile.name) || '').trim() || '本人';
    const owner = String(opts.owner || extra.owner || fallbackOwner).trim() || fallbackOwner;
    const content = Object.assign({}, extra, {
      id, module,
      dim: opts.dim || extra.dim || '', req: opts.req || extra.req || '',
      name: opts.name || extra.name || '', kind: opts.kind || extra.kind || '行为数据',
      collector: opts.collector || extra.collector || '',
      owner,
      assets: (opts.assets || extra.assets || []).slice(),
      ai: opts.ai || extra.ai || null,
      note: opts.note || extra.note || ''
    });
    const hash = H.chainHash(prevHash, seq, ts, 'EVIDENCE', id, content);
    const rec = Object.assign({}, content, {
      status: opts.status || '待核',
      ts,
      sealed: { seq, prevHash, hash, ts, content },
      log: [{ ts, actor: (state.meta && state.meta.owner) || '', action: 'create', from: '', to: opts.status || '待核', ledgerSeq: null }]
    });
    state.evidence.push(rec);
    const entry = audit(state, {
      action: 'evidence.create', target: id, ts,
      detail: { seq, name: rec.name, kind: rec.kind, dim: rec.dim, exec: hash }
    });
    rec.log[0].ledgerSeq = entry.seq;
    return rec;
  }

  function setEvidenceStatus(state, id, status, opts) {
    opts = opts || {};
    const ev = (state.evidence || []).find((e) => e.id === id);
    if (!ev) return null;
    /* 2026-12-30：审核结论（已核 / 已驳回）只能由管理员写入；驳回必须给出理由 */
    if ((status === '已核' || status === '已驳回') && opts.role !== '管理员') return null;
    const note = String(opts.note || '').trim();
    if (status === '已驳回' && !note) return null;
    const ts = opts.ts || U.ts();
    const from = ev.status;
    ev.status = status;
    ev.log = ev.log || [];
    const actor = opts.actor || (state.meta && state.meta.owner) || '';
    const entry = audit(state, {
      action: status === '已核' ? 'evidence.verify' : status === '已驳回' ? 'evidence.reject' : status === '作废' ? 'evidence.void' : 'evidence.update',
      target: id, ts,
      detail: { from, to: status, note, by: actor, role: opts.role || '' }
    });
    ev.log.push({ ts, actor, action: 'status', from, to: status, ledgerSeq: entry.seq, note });
    if (status === '作废') ev.voidedAt = ts;
    if (status === '已核' || status === '已驳回') {
      ev.review = { by: actor, role: opts.role || '', at: ts, decision: status === '已核' ? 'approved' : 'rejected', note };
      ev.reviewedAt = ts;
    }
    return ev;
  }

  function verifyEvidence(state) {
    const list = (state.evidence || []).slice().sort((a, b) => (a.sealed ? a.sealed.seq : 0) - (b.sealed ? b.sealed.seq : 0));
    let prev = 'GENESIS';
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.sealed) return { ok: false, count: list.length, brokenAt: i, reason: 'missing-seal' };
      const h = H.chainHash(prev, e.sealed.seq, e.sealed.ts, 'EVIDENCE', e.id, e.sealed.content);
      if (h !== e.sealed.hash) return { ok: false, count: list.length, brokenAt: e.sealed.seq, expected: h, actual: e.sealed.hash };
      prev = e.sealed.hash;
    }
    return { ok: true, count: list.length, head: prev };
  }

  function evidenceById(state, id) {
    return (state.evidence || []).find((e) => e.id === id) || null;
  }
  function verified(state) {
    return (state.evidence || []).filter((e) => e.status === '已核');
  }
  function countAction(state, action) {
    return (state.ledger || []).filter((e) => e.action === action).length;
  }

  IPM.ledger = { audit, verifyAudit, addEvidence, setEvidenceStatus, verifyEvidence, evidenceById, verified, countAction, lastEvHash };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
