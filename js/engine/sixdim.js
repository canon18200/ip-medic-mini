/* ============================================================================
   IP-MEDIC v2 · engine/sixdim.js — 六维采信与判定（纯逻辑，无 DOM，可在 Node 加载）
   口径与 APP-Demo 一致：证据充实度 ＝ 已核证据满足的证据要求数 ÷ 该维要求数
   读数 ＝ 自评 0.6 + 他评 0.4（他评须采集人 ≠ 被评人且已完成）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;
  const D = () => IPM.data.DIMS;

  const dimById = (id) => D().find((d) => d.id === id) || null;
  const dims = () => D();

  function dimState(state, dimId) {
    state.sixdim = state.sixdim || {};
    if (!state.sixdim[dimId]) {
      const d = dimById(dimId);
      const st = { self: {}, other: { verifier: '', scores: {} }, behavior: {}, sliders: {}, invests: {}, ai: {} };
      (d ? d.sliders : []).forEach((s) => { st.sliders[s.id] = s.value; });
      (d ? d.behavior : []).forEach((b) => { st.behavior[b.id] = b.value; });
      if (d && d.invests) d.invests.forEach((i) => { st.invests[i.id] = i.counted; });
      state.sixdim[dimId] = st;
    }
    return state.sixdim[dimId];
  }

  function requiredItems(state, dim) {
    const st = dimState(state, dim.id);
    if (dim.id !== 'ability') return dim.required;
    const base = dim.required.filter((r) => r.id === 'ab-form' || r.id === 'ab-review');
    const high = dim.sliders.filter((s) => st.sliders[s.id] >= 4);
    const list = [base[0]];
    high.forEach((s) => list.push({
      id: 'ab-' + s.id,
      label: `${s.label}证据（高值 ${U.num(st.sliders[s.id])}）`,
      kind: '行为数据', critical: true,
      fix: `补 1 份「${s.label}」对应证据`
    }));
    if (base[1]) list.push(base[1]);
    return list;
  }

  function selfScore(state, dim) {
    const st = dimState(state, dim.id);
    let n = 0, sum = 0;
    dim.selfItems.forEach((it) => { const v = st.self[it.id]; if (v) { n++; sum += v; } });
    return { avg: n ? sum / n : 0, done: n, total: dim.selfItems.length };
  }

  function otherScore(state, dim) {
    const st = dimState(state, dim.id);
    const o = st.other || { verifier: '', scores: {} };
    let n = 0, sum = 0;
    dim.otherItems.forEach((it) => { const v = o.scores && o.scores[it.id]; if (v) { n++; sum += v; } });
    const verifier = String(o.verifier || '').trim();
    const owner = (state.meta && state.meta.owner) || '';
    const valid = verifier.length > 0 && verifier !== owner;
    return { avg: n ? sum / n : 0, done: n, total: dim.otherItems.length, verifier, valid };
  }

  function evidenceOf(state, dimId) {
    return (state.evidence || []).filter((e) => e.dim === dimId);
  }

  function ctxFor(state, dim) {
    const st = dimState(state, dim.id);
    const self = selfScore(state, dim), other = otherScore(state, dim);
    const read = (other.valid && other.done) ? (self.avg * 0.6 + other.avg * 0.4) : self.avg;
    const all = evidenceOf(state, dim.id);
    const verified = all.filter((e) => e.status === '已核');
    const has = (reqId) => verified.some((e) => e.req === reqId);
    const highSliders = dim.id === 'ability' ? dim.sliders.filter((s) => st.sliders[s.id] >= 4) : [];
    const highLabels = highSliders.map((s) => s.label);
    const highEvidenced = highSliders.filter((s) => has('ab-' + s.id)).length;
    const sorted = dim.sliders.slice().sort((a, b) => st.sliders[b.id] - st.sliders[a.id]);
    const top = sorted[0];
    return {
      dim, st, self, other, read,
      sliders: st.sliders, behavior: st.behavior, invests: st.invests,
      medCounted: !!(st.invests && st.invests.med),
      has, verified, evidenceAll: all,
      selfDone: self.done, selfTotal: self.total,
      highLabels, highEvidenced,
      topCodeKey: top ? top.id : '', topCodeVal: top ? st.sliders[top.id] : 0,
      claimedTag: state.personaTag || '', projectTag: '影像创作',
      personaOptions: dim.personaOptions || []
    };
  }

  function analyzeDim(state, dim) {
    const c = ctxFor(state, dim);
    const reqs = requiredItems(state, dim).map((r) => Object.assign({}, r, {
      ok: c.has(r.id), evidence: c.verified.filter((e) => e.req === r.id)
    }));
    const satisfied = reqs.filter((r) => r.ok).length;
    const completeness = reqs.length ? Math.round((satisfied / reqs.length) * 100) : 0;
    const alerts = [];
    dim.rules.forEach((r) => {
      let hit = false;
      try { hit = !!r.test(c); } catch (e) { hit = false; }
      if (!hit) return;
      alerts.push({
        dim: dim.id, dimName: dim.name, severity: r.code, principle: r.principle, title: r.title,
        gap: typeof r.gap === 'function' ? r.gap(c) : r.gap,
        fix: typeof r.fix === 'function' ? r.fix(c) : r.fix
      });
    });
    const reds = alerts.filter((a) => a.severity === 'red');
    const ambers = alerts.filter((a) => a.severity === 'amber');
    const status = reds.length ? 'red' : (ambers.length || c.self.done < c.self.total) ? 'amber' : 'green';
    return { dim, c, reqs, satisfied, completeness, alerts, reds, ambers, status, read: c.read, self: c.self, other: c.other };
  }

  function analyzeAll(state) {
    const list = dims().map((d) => analyzeDim(state, d));
    const reds = list.reduce((a, x) => a.concat(x.reds), []);
    const ambers = list.reduce((a, x) => a.concat(x.ambers), []);
    const totalReq = U.sum(list, (x) => x.reqs.length);
    const satReq = U.sum(list, (x) => x.satisfied);
    const completeness = totalReq ? Math.round((satReq / totalReq) * 100) : 0;
    const evidenceCount = U.sum(list, (x) => x.c.verified.length);
    const incomplete = list.filter((x) => x.self.done < x.self.total);
    const status = reds.length ? '退回' : (ambers.length || incomplete.length ? '观察' : '通过');
    const potential = (() => {
      const p = list.find((x) => x.dim.id === 'potential');
      return p ? p.read : 0;
    })();
    return { dims: list, reds, ambers, completeness, evidenceCount, incomplete, status, totalReq, satReq, potential };
  }

  function dimStatus(state, id) {
    const d = dimById(id);
    return d ? analyzeDim(state, d).status : 'amber';
  }

  IPM.engine = IPM.engine || {};
  IPM.engine.sixdim = { dimById, dims, dimState, requiredItems, selfScore, otherScore, ctxFor, analyzeDim, analyzeAll, dimStatus, evidenceOf };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
