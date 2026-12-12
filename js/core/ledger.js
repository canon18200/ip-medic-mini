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
    state.evidence = state.evidence || [];
    const id = opts.id || U.uid('EV');
    const ts = opts.ts || U.ts();
    const module = opts.module || 'sixdim';
    const seq = state.evidence.length;
    const prevHash = lastEvHash(state);
    const content = {
      id, module,
      dim: opts.dim || '', req: opts.req || '',
      name: opts.name || '', kind: opts.kind || '行为数据',
      collector: opts.collector || '',
      assets: (opts.assets || []).slice(),
      ai: opts.ai || null,
      note: opts.note || ''
    };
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
    const ev = (state.evidence || []).find((e) => e.id === id);
    if (!ev) return null;
    const ts = (opts && opts.ts) || U.ts();
    const from = ev.status;
    ev.status = status;
    ev.log = ev.log || [];
    const entry = audit(state, {
      action: status === '已核' ? 'evidence.verify' : status === '作废' ? 'evidence.void' : 'evidence.update',
      target: id, ts,
      detail: { from, to: status, note: (opts && opts.note) || '', by: (opts && opts.actor) || (state.meta && state.meta.owner) }
    });
    ev.log.push({ ts, actor: (opts && opts.actor) || (state.meta && state.meta.owner) || '', action: 'status', from, to: status, ledgerSeq: entry.seq });
    if (status === '作废') ev.voidedAt = ts;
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
