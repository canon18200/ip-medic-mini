/* ============================================================================
   IP-MEDIC v2 · views/evidence.js — 证据柜（哈希链可视化 / 校验 / 管理员审核 / 作废）
   红线：
   - P-EV-01 证据不可删除：只能追加「作废 / 更正」记录；sealed 内容一旦入柜不再变动，
     作废只改 status 并写 log + 审计链，哈希链依旧可验。
   - 他评证据采集人 ≠ 被评人，否则不得核验为已核。
   - 2026-12-30：审核由管理员执行（审核台仅管理员可进）；学生端不再有「核验为已核」；
     通过 / 驳回只改状态并留痕，sealed 内容与哈希不动；驳回必须填写理由并永久保留；
     负责人（owner）入柜时与证据内容一起封存。
   本页的「哈希链自证」= 校验按钮（实时算）+ 结果落审计 + 内存副本篡改演示（可复现）。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;
  const ui = IPM.ui;

  const MODULE_LABEL = {
    sixdim: '六维体检', materials: '材料库', index: '白痴指数', canvas: 'IPC 画布',
    failure: '失败报告', workflow: '六周流程', collab: '协作交付', studio: 'AIGC 工坊'
  };
  const TONE = { '已核': 'green', '待核': 'amber', '已驳回': 'red', '作废': 'red' };
  const STATUS_OPTS = ['all', '已核', '待核', '已驳回', '作废'];
  const STATUS_LABEL = { all: '全部状态', '已核': '已核', '待核': '待核', '已驳回': '已驳回（保留原始记录）', '作废': '作废（保留原始记录）' };

  /* 2026-12-30 管理员审核（本地演示）：管理员口令 + 审核台；学生端只可提交与追加更正 */
  const REVIEW_CODE = 'admin123';
  const REVIEW_KEY = 'ipm.evidence.admin';
  let ADMIN_ON = false;
  try { ADMIN_ON = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(REVIEW_KEY) === '1'; } catch (e) { ADMIN_ON = false; }
  const isAdminOn = () => !!ADMIN_ON;
  function setAdminOn(v) {
    ADMIN_ON = !!v;
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (ADMIN_ON) sessionStorage.setItem(REVIEW_KEY, '1'); else sessionStorage.removeItem(REVIEW_KEY);
      }
    } catch (e) { /* 隐私模式等不能写 sessionStorage 时仅保留内存态 */ }
  }

  const EVF = { dim: 'all', status: 'all', q: '' };
  let LAST = null;    // 最近一次手动校验（含落审计的 ledgerSeq）
  let TAMPER = null;  // 最近一次演示篡改结果

  const dims = () => { try { return IPM.engine.sixdim.dims(); } catch (e) { return []; } };
  const dimName = (id) => {
    const d = (() => { try { return IPM.engine.sixdim.dimById(id); } catch (e) { return null; } })();
    return d ? d.name : (id || '未指定维度');
  };
  const dimShort = (id) => {
    const d = (() => { try { return IPM.engine.sixdim.dimById(id); } catch (e) { return null; } })();
    return d ? d.no + ' ' + d.name : (id || '—');
  };
  const ownerOf = (state) => (state && state.meta && state.meta.owner) || '本人';
  /* 负责人：新记录在 sealed.content.owner；旧记录没有该字段时回退到采集人（不修改历史封存内容） */
  const ownerOfRec = (rec) => String((rec && ((rec.sealed && rec.sealed.content && rec.sealed.content.owner) || rec.owner)) || '').trim();
  const ownerLabel = (rec) => ownerOfRec(rec) || '未登记';
  const namedOfRec = (rec) => (rec && (rec.name || (rec.sealed && rec.sealed.content && rec.sealed.content.name))) || '';
  const noteOfRec = (rec) => String((rec && (rec.note || (rec.sealed && rec.sealed.content && rec.sealed.content.note))) || '').trim();
  const reviewTone = (status) => (status === '已核' ? 'green' : status === '已驳回' ? 'red' : status === '作废' ? '' : 'amber');
  function lastReviewLog(rec) {
    const logs = ((rec && rec.log) || []).filter((l) => l.action === 'status' && (l.to === '已核' || l.to === '已驳回'));
    return logs.length ? logs[logs.length - 1] : null;
  }
  function reviewInfo(rec) {
    const r = (rec && rec.review) || null;
    if (r && r.at) return { by: r.by || '管理员', at: r.at, note: r.note || '', decision: r.decision || '' };
    const l = lastReviewLog(rec);
    if (l) return { by: l.actor || '管理员', at: l.ts || '', note: l.note || '', decision: l.to === '已核' ? 'approved' : 'rejected' };
    return null;
  }

  function evList(state) {
    return (state.evidence || []).slice().sort((a, b) => ((a.sealed && a.sealed.seq) || 0) - ((b.sealed && b.sealed.seq) || 0));
  }
  function chainNow(state) {
    let ev = { ok: false, count: 0, brokenAt: -1, error: '' };
    let au = { ok: false, count: 0, brokenAt: -1, error: '' };
    try { ev = IPM.ledger.verifyEvidence(state); } catch (e) { ev.error = String(e && e.message || e); }
    try { au = IPM.ledger.verifyAudit(state); } catch (e) { au.error = String(e && e.message || e); }
    return { ev, au };
  }

  function refsOf(state, id) {
    const out = { assets: [], idx: [], canvas: [], dec: [], fl: [], collab: [] };
    if (!id) return out;
    (state.assets || []).forEach((a) => { if (a && a.evidenceId === id) out.assets.push(a); });
    ((state.indexCalc || {}).cases || []).forEach((c) => {
      if ((((c.input || {}).materials) || []).some((m) => m && m.evidenceId === id)) out.idx.push(c);
    });
    const cells = ((state.canvas || {}).cells) || {};
    Object.keys(cells).forEach((k) => {
      const cell = cells[k];
      if (cell && (cell.evidenceIds || []).indexOf(id) >= 0) out.canvas.push(k);
    });
    ((state.decompose || {}).cases || []).forEach((c) => { if (((c.evidenceIds) || []).indexOf(id) >= 0) out.dec.push(c); });
    (state.failure || []).forEach((f) => { if (((f.evidenceIds) || []).indexOf(id) >= 0) out.fl.push(f); });
    ((state.collab || {}).tasks || []).forEach((t) => {
      if (((t.evidenceIds) || []).indexOf(id) >= 0) out.collab.push(t);
    });
    return out;
  }

  function refChips(state, id) {
    const r = refsOf(state, id);
    const chips = [];
    r.assets.forEach((a) => chips.push(chipBtn('资产 ' + (a.name || a.id), 'material')));
    r.idx.forEach((c) => chips.push(chipBtn('指数 ' + c.id, 'decompose-review')));
    
    r.dec.forEach((c) => chips.push(chipBtn('拆解 ' + c.id, 'decompose')));
    r.fl.forEach((f) => chips.push(chipBtn('失败报告 ' + f.id, 'failure')));
    r.collab.forEach((t) => chips.push(chipBtn('协作 ' + t.id, 'collab')));
    return chips;
  }
  const chipBtn = (label, view) => `<button type="button" class="chip ev-ref" data-act="go" data-view="${U.esc(view)}">${U.esc(label)}</button>`;

  function logHtml(state, rec) {
    const ledger = state.ledger || [];
    const rows = (rec.log || []).slice().map((l) => {
      const le = l.ledgerSeq != null ? ledger[l.ledgerSeq] : null;
      const action = l.action === 'create' ? '入柜'
        : l.action === 'status' ? (l.to === '已核' ? '审核通过' : l.to === '已驳回' ? '驳回' : l.to === '作废' ? '作废' : '状态变更')
          : l.action === 'correct' ? '更正' : (l.action || '记录');
      return `<div class="ev-log-row">
        <span class="ev-log-ts mono">${U.esc(l.ts || '')}</span>
        <span class="ev-log-act">${U.esc(action)}</span>
        <span class="ev-log-by dim">${U.esc(l.actor || '—')}</span>
        <span class="ev-log-seq mono tiny">${le ? 'ledger #' + le.seq + ' · ' + U.esc(IPM.hash.short(le.hash, 8)) : (l.ledgerSeq != null ? 'ledger #' + l.ledgerSeq : '—')}</span>
        ${l.note ? `<span class="ev-log-note tiny dim">${U.esc(l.note)}</span>` : ''}
      </div>`;
    }).join('');
    return `<div class="ev-logs">
      <div class="ev-logs-hd">操作流水（入柜 / 审核 / 驳回 / 更正 / 作废，全部落审计链）</div>
      ${rows || '<div class="tiny dim">无可显示流水</div>'}
    </div>`;
  }

  /* 证据链与审核操作：放在作品详情页（#/work/<证据ID>）右侧，
     证据柜页只负责「按小红书卡片陈列」，与 IP 主页作品板块完全同一套卡片 */
  function evidenceOps(state, rec) {
    const seq = (rec.sealed && rec.sealed.seq) != null ? rec.sealed.seq : '?';
    const hash = (rec.sealed && rec.sealed.hash) || '';
    const prev = (rec.sealed && rec.sealed.prevHash) || '';
    const voided = rec.status === '作废';
    const owner = ownerOf(state);
    const collector = String(rec.collector || '').trim();
    const isOther = rec.kind === '他评';
    const collectorOk = !isOther || (collector && collector !== owner);
    const refs = refChips(state, rec.id);
    const aiTag = rec.ai ? ui.tag(rec.ai.model ? 'AI · ' + rec.ai.model : 'AI 参与', 'amber') : '';
    return `<section class="ev-ops">
      <div class="ev-ops-hd">证据链与审核</div>
      <div class="ev-chainrow">
        <span class="ev-chain-k">sealed.hash</span><code class="ev-hash">${U.esc(hash || '—')}</code>
        <span class="ev-chain-k">prevHash</span><code class="ev-hash">${U.esc(prev || '—')}</code>
        <span class="ev-chain-k">seq / ts</span><span class="mono tiny">#${U.esc(String(seq))} · ${U.esc(rec.ts || '')}</span>
        <span class="ev-chain-k">负责人</span><span class="tiny ev-owner-val">${U.esc(ownerLabel(rec))}</span>
        <span class="ev-chain-k">采集人</span><span class="tiny">${U.esc(collector || owner)}${isOther ? ' ' + ui.tag(collectorOk ? '他评·采集人≠被评人' : '他评·采集人缺失/等同被评人', collectorOk ? 'green' : 'red') : ''}</span>
        <span class="ev-chain-k">审核</span><span class="tiny ev-review-val">${ui.badge(rec.status || '待核', reviewTone(rec.status))}${(reviewInfo(rec) || {}).by ? ` <span class="dim">${U.esc(reviewInfo(rec).by)} · ${U.esc(reviewInfo(rec).at)}</span>` : ''}</span>
        <span class="ev-chain-k">要求</span><span class="tiny">${U.esc(rec.req || '未挂要求')} ${rec.kind ? ui.tag(rec.kind, '') : ''} ${aiTag}</span>
      </div>
      ${refs.length ? `<div class="ev-refs"><span class="ev-chain-k">被引用</span><div class="ev-ref-list">${refs.join('')}</div></div>` : '<div class="ev-refs"><span class="ev-chain-k">被引用</span><span class="tiny dim">暂无引用（未挂到资产 / 指数 / 画布 / 协作）</span></div>'}
      ${logHtml(state, rec)}
      <div class="btn-row ev-actions">
        ${ui.btn({ label: '追加更正记录', act: 'ev-correct', cls: 'ghost', data: `data-id="${U.esc(rec.id)}"` })}
        ${ui.btn({ label: '作废（保留原记录）', act: 'ev-void', cls: 'danger', data: `data-id="${U.esc(rec.id)}"`, disabled: voided })}
      </div>
      ${closedHint(rec, collectorOk, owner, isOther)}
    </section>`;
  }
  IPM.evidenceOps = evidenceOps;

  function closedHint(rec, collectorOk, owner, isOther) {
    if (rec.status === '已驳回') {
      const rv = reviewInfo(rec) || {};
      return ui.hint('已驳回 · 留痕', `管理员${rv.at ? '（' + U.esc(rv.at) + '）' : ''}驳回：${U.esc(rv.note || '理由见操作流水')}。证据原文与 sealed 内容保留、不可修改；驳回已写入操作流水与审计链。`, 'err');
    }
    if (rec.status === '作废') {
      return ui.hint('已作废', '原始记录与 sealed 内容完整保留，显示为删除线仅为视觉标记；哈希链仍可校验通过（P-EV-01）。', 'err');
    }
    if ((rec.status || '待核') === '待核') {
      return ui.hint('待管理员审核', '审核由管理员在「证据柜 → 管理员审核台」完成；审核通过后才计入六维充实度。入柜内容已封存、不可修改；可追加更正记录。', 'warn');
    }
    if (isOther && !collectorOk) {
      return ui.hint('审核受阻', `他评证据的采集人必须 ≠ 被评人（当前被评人：${U.esc(owner)}）。请补充真实采集人后再提交管理员审核。`, 'warn');
    }
    return '';
  }

  function filterChips(state) {
    /* 2026-12-17 参考图：维度行只写「全部 / IP 形象 / 兴趣 / …」，不带编号与计数 */
    const list = [chip('ev-fdim', 'all', '全部', EVF.dim === 'all', null)];
    dims().forEach((d) => list.push(chip('ev-fdim', d.id, d.name, EVF.dim === d.id, null)));
    return list.join('');
  }
  function chip(act, v, label, on, n) {
    return `<button type="button" class="ev-f${on ? ' on' : ''}" data-act="${act}" data-v="${U.esc(v)}">${U.esc(label)}${n != null ? ` <b>${n}</b>` : ''}</button>`;
  }

  function filtered(state) {
    return evList(state).filter((rec) => {
      if (EVF.dim !== 'all' && rec.dim !== EVF.dim) return false;
      if (EVF.status !== 'all' && (rec.status || '待核') !== EVF.status) return false;
      if (EVF.q) {
        const q = EVF.q.toLowerCase();
        const hay = [rec.id, namedOfRec(rec), rec.req, rec.collector, ownerOfRec(rec), rec.kind, rec.dim].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function chainCard(state) {
    const now = chainNow(state);
    const ev = now.ev, au = now.au;
    const evOk = !!ev.ok, auOk = !!au.ok;
    const ok = evOk && auOk;
    const pct = (n) => U.esc(String(n == null ? '—' : n));
    const rows = [
      {
        k: '证据链',
        v: evOk
          ? `${ui.badge('完整', 'green')} ${pct(ev.count)} 条 · head <code class="mono tiny">${U.esc(IPM.hash.short(ev.head, 12))}</code>`
          : `${ui.badge('断裂', 'red')} ${pct(ev.count)} 条 · 断裂于 seq=<b>${pct(ev.brokenAt)}</b>${ev.error ? ' · ' + U.esc(ev.error) : ''}`
      },
      {
        k: '审计链',
        v: auOk
          ? `${ui.badge('完整', 'green')} ${pct(au.count)} 条 · head <code class="mono tiny">${U.esc(IPM.hash.short(au.head, 12))}</code>`
          : `${ui.badge('断裂', 'red')} ${pct(au.count)} 条 · 断裂于 seq=<b>${pct(au.brokenAt)}</b>${au.error ? ' · ' + U.esc(au.error) : ''}`
      },
      { k: '口径', v: 'hash = SHA-256(prevHash | seq | ts | EVIDENCE | id | canon(sealed.content))，第三方可用同一算法逐条复算' },
      { k: '最近手动校验', v: LAST ? `${U.esc(LAST.ts)} · ${LAST.ev.ok && LAST.au.ok ? '两条链完整' : '发现断裂'} · 已落审计 ledger #${LAST.ledgerSeq}` : '<span class="dim">尚未手动校验（右侧「校验哈希链」）</span>' }
    ];
    return ui.card({
      title: '哈希链完整性（自证）',
      hint: ok ? 'CHAIN · OK' : 'CHAIN · BROKEN',
      tone: ok ? 'green' : 'red',
      body: `
        ${ui.kv(rows)}
        ${LAST ? ui.hint('手动校验结果', `证据链 ${LAST.ev.ok ? '✓ 完整' : '✗ 断裂于 seq=' + LAST.ev.brokenAt}（${LAST.ev.count} 条${LAST.ev.ok ? '，head=' + U.esc(IPM.hash.short(LAST.ev.head, 12)) : ''}）；审计链 ${LAST.au.ok ? '✓ 完整' : '✗ 断裂于 seq=' + LAST.au.brokenAt}（${LAST.au.count} 条${LAST.au.ok ? '，head=' + U.esc(IPM.hash.short(LAST.au.head, 12)) : ''}）。校验动作本身也落审计链（ledger #${LAST.ledgerSeq}）。`, LAST.ev.ok && LAST.au.ok ? 'ok' : 'err') : ''}
        ${TAMPER ? tamperHtml(TAMPER) : ''}
        <div class="btn-row mt3">
          ${ui.btn({ label: '校验哈希链', act: 'ev-verify-chain', cls: 'primary' })}
          ${ui.btn({ label: '演示篡改检测', act: 'ev-tamper', cls: 'blue' })}
          ${ui.btn({ label: '导出证据包 JSON', act: 'ev-export', cls: 'ghost' })}
        </div>
        ${ui.hint('为什么可信', '每条证据的内容（名称 / 维度 / 要求 / 采集人 / 关联资产 / AI 标注）在入柜时被规范化后哈希，并串上一条的 hash。改任何一个字，后续所有 hash 都对不上；作废只改状态、不改 sealed 内容，所以作废后链仍然通过校验。')}
      `
    });
  }

  function tamperHtml(t) {
    const caught = !t.ok;
    return `<div class="ev-tamper ${caught ? 'ok' : 'bad'}">
      <div class="ev-tamper-hd">${caught ? '✓ 篡改被检出' : '✗ 篡改未被检出'} <span class="tiny dim">${U.esc(t.ts)} · 内存副本实验，原链未被修改</span></div>
      <div class="tiny">
        实验：把第 <b>#${U.esc(String(t.seq))}</b> 条的 <code>sealed.content.${U.esc(t.field)}</code>
        从「${U.esc(t.from)}」改成「${U.esc(t.to)}」→ 重新校验：
        ${caught
        ? `证据链在 <b>seq=${U.esc(String(t.brokenAt))}</b> 处断裂（期望 <code>${U.esc(IPM.hash.short(t.expected || '', 12))}</code>，实际 <code>${U.esc(IPM.hash.short(t.actual || '', 12))}</code>），说明入柜内容不可改。`
        : '仍然通过 —— 说明校验实现有问题，必须修复。'}
      </div>
      ${t.ledgerSeq != null ? `<div class="tiny dim">本次演示已落审计：ledger #${t.ledgerSeq}（action=chain.tamper-demo）</div>` : ''}
    </div>`;
  }

  function ruleCard() {
    const p = (id) => { try { return IPM.data.principleById(id) || {}; } catch (e) { return {}; } };
    const p1 = p('P-EV-01');
    const rules = [
      { t: '证据不可删除，只能追加作废 / 更正记录', code: 'P-EV-01', d: p1.text || '证据不可删除，只能追加「作废 / 更正」记录；哈希链 + 时间戳 + 操作者签名，形成证据引用关系。' },
      { t: '他评证据采集人 ≠ 被评人', code: '他评规则', d: '「他评」类证据的采集人必须是外部（导师 / 同伴 / 客户），且不能等于被评人本人；否则不得核验为已核。' },
      { t: '作废不是删除', code: '留痕', d: '作废后原始记录仍留在柜中（显示删除线），sealed.hash 与 prevHash 不变，链继续可验；删档只能发生在「二进制原件」层，且需在空间页确认。' }
    ];
    return ui.card({
      title: '证据柜规则（红线）',
      hint: 'APPEND-ONLY',
      body: rules.map((r) => `<div class="rule-card">
        <div class="rt"><div class="t">${U.esc(r.t)}</div><div class="code">${U.esc(r.code)}</div></div>
        <div class="tiny dim">${U.esc(r.d)}</div>
      </div>`).join('')
    });
  }

  /* ============================================================
     我的「1」· 填写页（按《个人 IP 定位工作坊引导卡》背面结构）
     ① 过去 12 个月真做完的事 × 三栏（更快 / 被要 / 有证）+ 被要次数
     ② 他证 3 句 + 三人共同提到的词
     ③ 压成一句话（≤25 字，公式见提示）
     ④ 三项自检：能复述 / 能举证 / 有人愿意给
     ============================================================ */
  /* 2026-12-17：我的「1」· 填写页 的「8 / 8」进度（五问 5 + 他证 1 + 一句话 1 + 三项自检 1 = 8 项） */
  function oneProgress(p) {
    p = p || {};
    let n = 0;
    try { n = IPM.data.profile.oneStats(p).filled; } catch (e) { n = 0; }
    const ty = String(p.testimonyText || '').trim()
      || (p.testimony || []).map((x) => (x && x.text) || '').filter(Boolean).join('；').trim();
    if (ty) n += 1;
    if (String(p.sentence || '').trim()) n += 1;
    try { if (IPM.data.profile.selfChecks(p).every((c) => c.ok)) n += 1; } catch (e) { /* noop */ }
    return { done: Math.min(8, n), total: 8 };
  }

  function oneBoard(state) {
    const P = IPM.data.profile;
    const p = state.profile || P.seed();
    const st = P.oneStats(p);
    const prog = oneProgress(p);
    const checks = P.selfChecks(p);
    const sentence = String(p.sentence || '');
    const ty = p.testimony || [];
    const o = p.one || {};
    const TY_WHO = ['第 1 个人（工坊主 / 老板）', '第 2 个人（同学 / 同事）', '第 3 个人（老师 / 客户）'];

    const field = (k, no, label, hint, ph, rows) => `<div class="ev-one-fld">
        <div class="ev-one-fld-hd">
          <span class="ev-one-h">${no} ${label}</span>
          <button class="btn ghost ev-mic" data-act="ev1-voice" data-k="${k}" title="点一下，直接说">🎙 语音</button>
        </div>
        ${k === 'times'
        ? `<input class="input" id="ev1-${k}" data-act="ev1-one" data-k="${k}" value="${U.esc(o[k] || '')}" placeholder="${U.esc(ph)}" inputmode="numeric">`
        : `<textarea class="textarea" id="ev1-${k}" data-act="ev1-one" data-k="${k}" rows="${rows || 2}" placeholder="${U.esc(ph)}">${U.esc(o[k] || '')}</textarea>`}
        <span class="help">${U.esc(hint)}</span>
      </div>`;

    return `<section class="card ev-one" id="evOne">
      <div class="card-hd">
        <h3>我的「1」· 填写页</h3>
        <span class="hint">${prog.done} / ${prog.total}</span>
      </div>
      <div class="card-bd">
        <div class="ev-one-lead">
          只写「做完的事」，不写想法、不写计划；五个空都能填出来，你的「1」就立住了。
          <b>已填 ${st.filled}/5</b>
        </div>

        ${field('done', '①', '过去 12 个月真做完的事（5–10 件）',
      '一件一行，写清给谁做、做了什么、结果如何；想不起来就慢慢列',
      '例：给掐丝珐琅工坊做了 12 套纹样再设计；给绵州非遗馆拍了 3 条短片', 4)}
        ${field('fast', '②', '我做起来什么事情比别人快 / 好',
      '写法：别人要多久、我要多久；或别人做不到、我能做到',
      '例：纹样再设计别人 3 天出 1 套，我 1 天能出 3 套')}
        ${field('asked', '③', '有人主动找我要过什么',
      '写「谁来找我、要我做什么」——没被找过的，先别算',
      '例：工坊主理人找我做打样；同学找我改毕设视觉')}
        ${field('proof', '④', '能拿出什么证据',
      '照片、设计稿、成片、聊天记录、付款截图都算；证据要能当场打开',
      '例：12 套设计稿 + 4 套打样实物 + 3 条成片（已入证据柜）')}
        ${field('times', '⑤', '被找过几次',
      '同一类事被人主动找的总次数（估个数也行）', '例：7')}

        <div class="ev-one-sec">
          <div class="ev-one-h">⑥ 他证（提前问 3 个人：你觉得我最擅长做什么？）</div>
          <div class="ev-voice-wrap">
            <textarea class="textarea" id="ev1-testimony" data-act="ev1-testimony" rows="3"
              placeholder="把 3 个人的原话写在这里：工坊主理人说……；同学说……；老师说……">${U.esc(p.testimonyText || (ty && ty.map((x) => x && x.text).filter(Boolean).join('；')) || '')}</textarea>
            <button class="ev-mic-btn" data-act="ev1-voice" data-k="testimony" title="语音输入">🎙</button>
          </div>
        </div>

        <div class="ev-one-sec">
          <div class="ev-one-h">⑦ 压成一句话（≤25 字）</div>
          <div class="ev-one-formula">我帮【谁】解决【什么问题】，用【什么方式】，已有【什么证据】</div>
          <div class="ev-voice-wrap">
            <textarea class="textarea" id="ev1-sentence" data-act="ev1-sentence" rows="2"
              placeholder="例：帮非遗小店主解决不会讲故事，用AI实拍已出12条">${U.esc(sentence)}</textarea>
            <button class="ev-mic-btn" data-act="ev1-voice" data-k="sentence" title="语音输入">🎙</button>
          </div>
          <div class="ev-one-count ${sentence.length > 25 ? 'over' : ''}">${sentence.length} / 25 字</div>
        </div>

        <div class="ev-one-sec">
          <div class="ev-one-h">⑧ 三项自检（三条全勾，这句话才成立）</div>
          <div class="ev-one-checks">
            ${checks.map((c, i) => {
      const key = ['restate', 'proof', 'give'][i];
      const manual = (p.selfCheck || {})[key];
      const on = !!manual;
      return `<button class="ev-one-chk${on ? ' on' : ''}" data-act="ev1-check" data-k="${key}" title="点击勾选 / 取消">
                <span class="ev-chk-box">${on ? '✓' : ''}</span>
                <b>${U.esc(c.k)}</b><i>${U.esc(c.hint)}</i>
              </button>`;
    }).join('')}
          </div>
        </div>

        <div class="between mt3">
          <span class="help">边填边存；整页填完点下方「提交」，会把全部信息记入证据柜。</span>
        </div>
      </div>
    </section>`;
  }

  function setPath(obj, path, val) {
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = val;
  }
  const ensureProf = (ctx) => {
    ctx.state.profile = ctx.state.profile || IPM.data.profile.seed();
    return ctx.state.profile;
  };

  /* 证据柜：每条证据都用 IP 主页作品板块的同一张小红书卡片（图片 / 标题 / 简介 / 上传时间），
     点开进作品详情页做核验 / 更正 / 作废 */
  function shownHtml(state, shown) {
    if (!shown.length) return ui.empty('没有符合条件的证据', '调整维度 / 状态 / 关键词筛选');
    const PP = IPM.profilePage;
    if (!PP) return ui.empty('作品卡片组件未加载', '请刷新页面重试');
    return PP.cardsGrid(shown.map((rec) => PP.workCard(PP.feedItem(state, rec), undefined, state, { owner: ownerOfRec(rec) })));
  }

  /* ============================================================ 管理员审核（2026-12-30）
     审核只能由管理员在审核台执行；通过 / 驳回只改状态并写流水 + 审计链，
     sealed 内容、负责人与哈希都不动；驳回必须填写理由并永久保留。 */
  function reviewEntry(state) {
    const all = state.evidence || [];
    const pending = all.filter((e) => (e.status || '待核') === '待核').length;
    const admin = isAdminOn();
    return `<section class="ev-reviewbar${admin ? ' on' : ''}" aria-label="证据审核入口">
      <div class="ev-reviewbar-ic" aria-hidden="true">审</div>
      <div class="ev-reviewbar-tx">
        <b>证据审核 · 管理员</b>
        <span>审核由管理员操作 · 入柜内容不可修改 · 驳回理由永久留痕</span>
      </div>
      <div class="ev-reviewbar-act">
        ${admin
    ? `<button type="button" class="btn ghost sm" data-act="ev-admin-lock">退出管理员</button>
             <button type="button" class="btn primary sm" data-act="go" data-view="evidence-review">审核台 · 待审 ${pending}</button>`
    : `<button type="button" class="btn sm evr-openbtn" data-act="ev-admin-open">管理员审核入口${pending ? ' · 待审 ' + pending : ''}</button>`}
      </div>
    </section>`;
  }

  function reviewLockedView() {
    return `<div class="view evr-view evr-locked">
      <header class="evr-head">
        <a class="btn ghost sm" href="#/evidence">← 返回证据柜</a>
        <span class="evr-role">管理员</span>
      </header>
      <section class="evr-hero">
        <div class="evr-lockic" aria-hidden="true">审</div>
        <h1>证据审核台</h1>
        <p>审核由管理员执行：通过 / 驳回。入柜内容已封存、不可修改；驳回必须填写理由，审核人与理由写入证据流水与审计链，永久留痕。</p>
        <label class="field mt3"><span class="label">管理员口令</span>
          <input class="input" id="evAdminCode" type="password" autocomplete="off" placeholder="请输入管理员口令">
        </label>
        <button type="button" class="btn primary block mt3" data-act="ev-admin-unlock">进入审核台</button>
        <p class="help mt2">本地演示版管理员口令：${REVIEW_CODE}（学生端不显示审核操作）</p>
      </section>
    </div>`;
  }

  function reviewCard(state, rec) {
    const seq = (rec.sealed && rec.sealed.seq) != null ? rec.sealed.seq : '?';
    const hash = (rec.sealed && rec.sealed.hash) || '';
    const owner = ownerOf(state);
    const collector = String(rec.collector || '').trim();
    const isOther = rec.kind === '他评';
    const collectorOk = !isOther || (collector && collector !== owner);
    const submitter = (rec.log && rec.log[0] && rec.log[0].actor) || '—';
    const note = noteOfRec(rec);
    return `<article class="evr-item" data-ev-id="${U.attr(rec.id)}">
      <div class="evr-item-h">
        <b>${U.esc(namedOfRec(rec) || '未命名证据')}</b>
        ${ui.badge('待审核', 'amber')}
      </div>
      <div class="evr-idline">${U.esc(rec.id)} · #${U.esc(String(seq))} · ${U.esc(rec.ts || '')}</div>
      <div class="evr-meta">
        <div><i>负责人</i><b data-owner>${U.esc(ownerLabel(rec))}</b></div>
        <div><i>提交人</i><b>${U.esc(submitter)}</b></div>
        <div><i>方向 / 类型</i><b>${U.esc(dimName(rec.dim))} · ${U.esc(rec.kind || '—')}</b></div>
        <div><i>采集人</i><b>${U.esc(rec.collector || '—')}</b></div>
      </div>
      ${note ? `<div class="evr-note">${U.esc(note)}</div>` : ''}
      <div class="evr-hash">sealed.hash · ${U.esc(IPM.hash.short(hash, 24))}…</div>
      ${(isOther && !collectorOk) ? '<div class="evr-warn">他评证据的采集人必须 ≠ 被评人，当前记录不满足「通过」条件；可驳回并写明理由。</div>' : ''}
      <div class="evr-actions">
        ${ui.btn({ label: '通过', act: 'ev-review-pass', cls: 'ok', data: `data-id="${U.esc(rec.id)}"` })}
        ${ui.btn({ label: '驳回…', act: 'ev-review-reject', cls: 'danger', data: `data-id="${U.esc(rec.id)}"` })}
      </div>
    </article>`;
  }

  function reviewDoneCard(state, rec) {
    const rv = reviewInfo(rec) || {};
    const logs = (rec.log || []).filter((l) => l.action === 'status');
    const last = logs.length ? logs[logs.length - 1] : {};
    const hasReview = !!(rv.by || last.actor);
    /* 预置示例历史已核记录未走审核台：如实标注「示例数据（预置）」，不冒充管理员审核 */
    const actor = rv.by || last.actor || (rec.status === '已核' ? '示例数据（预置）' : '—');
    const at = rv.at || last.ts || rec.voidedAt || (hasReview ? '—' : (rec.ts || '—'));
    const note = rv.note || last.note || '';
    const rejected = rec.status === '已驳回';
    return `<article class="evr-item done${rejected ? ' rej' : ''}" data-ev-id="${U.attr(rec.id)}">
      <div class="evr-item-h">
        <b>${U.esc(namedOfRec(rec) || '未命名证据')}</b>
        ${ui.badge(rec.status || '—', reviewTone(rec.status))}
      </div>
      <div class="evr-idline">${U.esc(rec.id)} · 负责人 ${U.esc(ownerLabel(rec))}</div>
      <div class="evr-meta">
        <div><i>审核 / 操作人</i><b>${U.esc(actor)}</b></div>
        <div><i>时间</i><b>${U.esc(at)}</b></div>
      </div>
      ${note ? `<div class="evr-reason${rejected ? ' bad' : ''}"><span>${rejected ? '驳回理由' : '审核意见'}</span><b>${U.esc(note)}</b></div>` : ''}
      <div class="evr-actions"><a class="btn ghost sm" href="#/work/${U.attr(rec.id)}">查看证据详情 →</a></div>
    </article>`;
  }

  function reviewView(state) {
    if (!isAdminOn()) return reviewLockedView();
    const all = (state.evidence || []).slice();
    const bySeqDesc = (a, b) => ((b.sealed && b.sealed.seq) || 0) - ((a.sealed && a.sealed.seq) || 0);
    const pending = all.filter((e) => (e.status || '待核') === '待核').sort(bySeqDesc);
    const done = all.filter((e) => e.status !== '待核').sort((a, b) => String(b.reviewedAt || b.voidedAt || b.ts || '').localeCompare(String(a.reviewedAt || a.voidedAt || a.ts || '')));
    const approved = done.filter((e) => e.status === '已核').length;
    const rejected = done.filter((e) => e.status === '已驳回').length;
    return `<div class="view evr-view">
      <header class="evr-head">
        <a class="btn ghost sm" href="#/evidence">← 返回证据柜</a>
        <span class="evr-role">管理员</span>
      </header>
      <section class="evr-hero">
        <h1>证据审核台</h1>
        <p>审核由管理员执行：通过 / 驳回。入柜内容已封存、不可修改；驳回必须填写理由，审核人与理由写入证据流水与审计链，永久留痕。</p>
        <div class="evr-stats">
          <div><b>${pending.length}</b><span>待审核</span></div>
          <div><b>${approved}</b><span>已通过</span></div>
          <div><b>${rejected}</b><span>已驳回</span></div>
        </div>
        <button type="button" class="btn ghost sm evr-lock" data-act="ev-admin-lock">退出管理员</button>
      </section>
      <section class="evr-sec">
        <div class="evr-sech"><h2>待审核</h2><span>${pending.length} 条 · 通过后才计入六维充实度</span></div>
        ${pending.length ? pending.map((rec) => reviewCard(state, rec)).join('') : '<div class="evr-empty">没有待审核的证据</div>'}
      </section>
      <section class="evr-sec">
        <div class="evr-sech"><h2>已审核记录</h2><span>含驳回理由 · 永久留痕</span></div>
        ${done.length ? done.map((rec) => reviewDoneCard(state, rec)).join('') : '<div class="evr-empty">还没有审核记录</div>'}
      </section>
    </div>`;
  }

  function approveEvidence(state, id) {
    if (!isAdminOn()) return { ok: false, error: '仅管理员可审核' };
    const rec = IPM.ledger.evidenceById(state, id);
    if (!rec) return { ok: false, error: '证据不存在' };
    if ((rec.status || '待核') !== '待核') return { ok: false, error: '该证据已审核：' + rec.status };
    const owner = ownerOf(state);
    const collector = String(rec.collector || '').trim();
    if (rec.kind === '他评' && (!collector || collector === owner)) {
      return { ok: false, error: '他评证据采集人须 ≠ 被评人（' + owner + '）' };
    }
    const out = IPM.ledger.setEvidenceStatus(state, id, '已核', { note: '管理员审核通过', actor: '管理员', role: '管理员' });
    return out ? { ok: true, rec: out } : { ok: false, error: '审核未写入' };
  }

  function rejectEvidence(state, id, reason) {
    if (!isAdminOn()) return { ok: false, error: '仅管理员可审核' };
    const note = String(reason || '').trim();
    if (!note) return { ok: false, error: '驳回必须填写理由（会留痕）' };
    const rec = IPM.ledger.evidenceById(state, id);
    if (!rec) return { ok: false, error: '证据不存在' };
    if ((rec.status || '待核') !== '待核') return { ok: false, error: '该证据已审核：' + rec.status };
    const out = IPM.ledger.setEvidenceStatus(state, id, '已驳回', { note, actor: '管理员', role: '管理员' });
    return out ? { ok: true, rec: out } : { ok: false, error: '驳回未写入' };
  }

  IPM.evidenceReview = {
    code: REVIEW_CODE,
    isAdmin: isAdminOn,
    unlock(code) {
      if (String(code || '').trim() !== REVIEW_CODE) return false;
      setAdminOn(true);
      return true;
    },
    lock() { setAdminOn(false); },
    approve: approveEvidence,
    reject: rejectEvidence,
    ownerOf: ownerOfRec
  };

  /* 代表作设置：最多 3 个；设置后卡片右上角显示红色「代表作」徽标（IP 主页与证据柜共用同一张卡） */
  function featuredBlock(state) {
    const PP = IPM.profilePage;
    const max = (PP && PP.FEATURED_MAX) || 3;
    const cur = PP ? PP.featuredIds(state) : [];
    const isDefault = PP && PP.featuredIsDefault ? PP.featuredIsDefault(state) : false;
    const all = evList(state);
    const rows = cur.map((id) => {
      const rec = all.find((r) => r.id === id);
      if (!rec) return '';
      const seq = (rec.sealed && rec.sealed.seq) != null ? rec.sealed.seq : '?';
      return `<div class="feat-row on">
        <span class="feat-star" aria-hidden="true">★</span>
        <span class="feat-row-tx"><b>${U.esc(rec.name || '未命名作品')}</b>
          <i>#${U.esc(String(seq))} · ${U.esc(dimName(rec.dim))} · ${U.esc(rec.status || '待核')}</i></span>
        <button type="button" class="feat-cancel" data-act="feat-toggle" data-id="${U.esc(rec.id)}">取消</button>
      </div>`;
    }).join('');
    return `<section class="card ev-feat" id="evFeat">
      <div class="card-hd">
        <h3>代表作设置</h3>
        <span class="hint">${cur.length} / ${max}</span>
      </div>
      <div class="card-bd ev-feat-bd">
        ${rows || '<div class="tiny dim">还没有代表作：点下面的「设为代表作」，从证据里选。</div>'}
        <button type="button" class="feat-pick" data-act="feat-pick">
          <span class="feat-plus" aria-hidden="true">＋</span>
          <span class="feat-pick-tx"><b>设为代表作</b><i>从证据里选，最多 3 个</i></span>
          <span class="feat-more" aria-hidden="true">···</span>
        </button>
        ${isDefault ? '<div class="tiny dim feat-default">现在是默认：取作品区的前 3 件。点「设为代表作」可自己选。</div>' : ''}
      </div>
    </section>`;
  }

  function composerBlock() {
    /* 2026-12-17 参考图：快速录入（标题 + 右「入柜即待核」）+ 引导行 + 橙色虚线上传框 + 通栏橙「提交入柜」
       2026-12-30：新增「负责人」必填输入；入柜后与内容一起封存，不可修改 */
    const st = (IPM.store && IPM.store.state) || {};
    return `<section class="ev-input ev-compose" id="evInput">
  <div class="ev-input-hd">
    <b>快速录入</b>
    <span class="ev-input-hint">入柜即待核</span>
  </div>
  <div class="ev-input-lead"><img class="ev-lead-av" src="assets/avatar-linxiaoman.svg" alt=""><span>写一句 / 粘一段 / 拖入文件，都会进证据柜</span></div>
  <textarea class="textarea ev-input-ta" id="evText" data-act="ev-compose-input"
    rows="3" placeholder="例：10 月给掐丝珐琅工坊做了 12 套纹样再设计"></textarea>
  <label class="ev-owner" for="evOwner">
    <span class="ev-owner-l">负责人</span>
    <input class="input" id="evOwner" type="text" value="${U.esc(ownerOf(st))}" maxlength="40"
      placeholder="谁对这条证据负责（学生 / 指导教师）" autocomplete="off">
  </label>
  <button type="button" class="ev-drop" id="evDrop" data-act="ev-pick-file">上传 / 拖入文件</button>
  <button type="button" class="ev-compose-btn" data-act="ev-compose-save">提交入柜</button>
  <input type="file" id="evFile" multiple hidden
    accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.zip,.mp4,.mov">
</section>`;
  }

  function materialsBlock(state) {
    const all = (state.assets || []).slice();
    all.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const rows = all.slice(0, 6).map((a) => `<div class="ev-mat-row">
      <span class="ev-mat-name">${U.esc(a.name || a.key || '未命名')}</span>
      <span class="tiny dim">${a.kind === 'image' ? '图片' : '文件'}</span>
      <span class="mono tiny dim">${U.bytes(a.size || 0)}</span>
      <span class="tiny dim">${U.esc(a.createdAt || '')}</span>
    </div>`).join('');
    return ui.card({
      title: '材料库',
      hint: all.length + ' 件',
      body: rows
        ? `<div class="ev-mats">${rows}</div>
           <div class="btn-row mt2">${ui.btn({ label: '打开完整材料库 →', act: 'go', data: 'data-view="materials"', cls: 'ghost' })}</div>`
        : `${ui.empty('材料库还没有内容', '去「证据输入」上传材料，或到材料库页添加')}
           <div class="btn-row mt2">${ui.btn({ label: '打开完整材料库 →', act: 'go', data: 'data-view="materials"', cls: 'ghost' })}</div>`
    });
  }

  function quotaBlock(state) {
    const st = state.storage || {};
    const quota = Number(st.quotaBytes) || 0;
    const files = (state.assets || []).reduce((a, x) => a + (Number(x.size) || 0), 0);
    const used = files + (Number(st.archivedBytes) || 0);
    const pct = quota ? Math.min(100, (used / quota) * 100) : 0;
    const tone = pct > 80 ? 'red' : pct > 60 ? 'amber' : 'green';
    return ui.card({
      title: '配额仪表',
      hint: '本机存储',
      body: `${ui.meter({ label: '素材空间', value: used, max: quota || used || 1, display: U.bytes(used) + ' / ' + U.bytes(quota), tone })}
        <div class="grid3 mt2">
          ${ui.stat({ label: '已用', value: U.bytes(used) })}
          ${ui.stat({ label: '配额', value: U.bytes(quota) })}
          ${ui.stat({ label: '剩余', value: U.bytes(Math.max(0, quota - used)) })}
        </div>
        <div class="tiny dim mt2">文件本体存在浏览器 IndexedDB 与本机 data/uploads；配额可在「空间」页设置。</div>`
    });
  }

  function mountIngest(el) {
      const view = el.querySelector('.ev-view') || el;
      /* 证据输入页：把历史已填内容同步到 onboarding，避免填完仍被首页提示 */
      try {
        if (document.getElementById('evText')) {
          const st = IPM.store.state;
          const p = st.profile || {};
          const one = p.one || {};
          st.onboarding = st.onboarding || {};
          st.onboarding.evidence = st.onboarding.evidence || {};
          st.onboarding.checks = st.onboarding.checks || {};
          ['done', 'fast', 'asked', 'proof', 'times'].forEach((k) => {
            if (!st.onboarding.evidence[k] && one[k]) st.onboarding.evidence[k] = one[k];
          });
          if (!st.onboarding.evidence.testimony && p.testimonyText) st.onboarding.evidence.testimony = p.testimonyText;
          if (!st.onboarding.evidence.sentence && p.sentence) st.onboarding.evidence.sentence = p.sentence;
          ['restate', 'proof', 'give'].forEach((k) => {
            if (st.onboarding.checks[k] === undefined && p.selfCheck && p.selfCheck[k] !== undefined) {
              st.onboarding.checks[k] = !!p.selfCheck[k];
            }
          });
          IPM.store.save();
        }
      } catch (e) { /* 同步失败不影响页面 */ }
      const input = document.getElementById('evFile');
      const drop = document.getElementById('evDrop');
      const box = document.getElementById('evInput');

      async function ingest(files) {
        const list = Array.from(files || []).filter(Boolean);
        if (!list.length) return;
        const ownerEl = document.getElementById('evOwner');
        const owner = ownerEl ? String(ownerEl.value || '').trim() : ownerOf(IPM.store.state || {});
        if (!owner) { IPM.ui.toast('请先填写负责人（入柜后与证据一起封存，不可修改）', 'err'); return; }
        IPM.ui.toast('正在入柜：' + list.length + ' 个文件…');
        for (const f of list) {
          try {
            const rec = await IPM.assetdb.put(f, { name: f.name, mime: f.type });
            const isImg = /^image\//.test(f.type || '');
            IPM.store.patch((s) => {
              const entry = IPM.ledger.addEvidence(s, {
                module: 'materials',
                owner,
                name: f.name,
                kind: isImg ? '图片材料' : '文件材料',
                note: (isImg ? '图片材料' : '文件材料') + ' · ' + U.bytes(f.size),
                assets: [rec.key],
                content: { type: isImg ? '图片' : '文件', name: f.name, note: (isImg ? '图片材料' : '文件材料') + ' · ' + U.bytes(f.size), from: '拖入/上传' }
              });
              s.assets = s.assets || [];
              s.assets.push({
                key: rec.key, name: f.name, size: rec.size, mime: f.type || rec.mime,
                sha256: rec.sha256, digestMode: rec.digestMode, evidenceId: entry.id, kind: isImg ? 'image' : 'file'
              });
            });
          } catch (e) { IPM.ui.toast('入柜失败：' + (e && e.message || e), 'err'); }
        }
        IPM.ui.toast('已入柜 ' + list.length + ' 个文件（待核）', 'ok');
      }

      if (input) input.addEventListener('change', () => { ingest(input.files); input.value = ''; });
      if (box) {
        ['dragenter', 'dragover'].forEach((ev) => box.addEventListener(ev, (e) => {
          e.preventDefault(); box.classList.add('over');
        }));
        ['dragleave', 'drop'].forEach((ev) => box.addEventListener(ev, (e) => {
          e.preventDefault(); box.classList.remove('over');
        }));
        box.addEventListener('drop', (e) => {
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) ingest(e.dataTransfer.files);
        });
      }
  }

  IPM.registerView({
    id: 'evidence',
    title: '证据柜',
    short: '证据',
    icon: '证',
    group: 'dock',
    dock: 3,
    badge(state) {
      const n = (state.evidence || []).filter((e) => e.status === '待核').length;
      return n ? String(n) : '';
    },

    render(state) {
      const list = evList(state);
      const shown = filtered(state);
      const stats = { '已核': 0, '待核': 0, '已驳回': 0, '作废': 0 };
      list.forEach((e) => { stats[e.status] = (stats[e.status] || 0) + 1; });
      const now = chainNow(state);
      const head = now.ev && now.ev.ok ? IPM.hash.short(now.ev.head || '', 10) : '';

      const searchBtn = `<button type="button" class="evp-searchbtn" data-act="evp-search" aria-label="搜索证据" title="搜索">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      </button>`;

      /* 证据柜页（2026-12-17 参考图）：页头 + 审核入口 + 筛选卡 + 「证据 N 条 / 已核 · 待核 · 已驳回」+ 双列作品卡 + 代表作设置 */
      return `<div class="view evp ev-view">
        ${IPM.evpTop('证据柜', searchBtn)}
        ${reviewEntry(state)}
        <section class="evp-filtercard">
          <div class="pill-row ev-filters evp-dims">${filterChips(state)}</div>
          <div class="pill-row ev-filters evp-stats">
            ${STATUS_OPTS.map((s) => chip('ev-fstatus', s, s === 'all' ? '全部' : s, EVF.status === s, s === 'all' ? list.length : (stats[s] || 0))).join('')}
          </div>
          <div class="ev-search">
            ${ui.input({ act: 'ev-q', value: EVF.q, placeholder: '搜索 EV-ID / 名称 / 要求 / 采集人 / 负责人', data: 'id="evQ" autocomplete="off"' })}
            <button type="button" class="evp-reset" data-act="ev-freset">重置</button>
          </div>
        </section>
        <div class="evp-listhead"><h2>证据 <b>${list.length}</b> 条</h2><span>已核 ${stats['已核'] || 0} · 待核 ${stats['待核'] || 0} · 已驳回 ${stats['已驳回'] || 0}</span></div>
        ${shownHtml(state, shown)}
        ${featuredBlock(state)}
      </div>`;
    },
    mount(el) {
      mountIngest(el);
      if (IPM.profilePage) IPM.profilePage.hydrateMedia(el);
    },
    inputs: {
      'ev-compose-input'(el, ctx) { return { render: false }; },
      'ev1-one'(el, ctx) {
        if (el.classList) el.classList.remove('is-invalid');
        const p = ensureProf(ctx);
        p.one = p.one || {};
        p.one[ctx.data('k')] = el.value;
        /* 同步到注册/门禁用的 onboarding.evidence，填完首页就不再提示 */
        ctx.state.onboarding = ctx.state.onboarding || {};
        ctx.state.onboarding.evidence = ctx.state.onboarding.evidence || {};
        ctx.state.onboarding.evidence[ctx.data('k')] = el.value;
        IPM.store.save();
        return { render: false };
      },
      'ev1-set'(el, ctx) {
        const p = ensureProf(ctx);
        const i = Number(ctx.data('i')), k = ctx.data('k');
        if (!p.materials || !p.materials[i]) return { render: false };
        p.materials[i][k] = (k === 'times') ? Number(el.value) || 0 : el.value;
        IPM.store.save();
        return { render: false };
      },
      'ev1-ty'(el, ctx) {
        const p = ensureProf(ctx);
        const i = Number(ctx.data('i')), k = ctx.data('k');
        p.testimony = p.testimony || [{}, {}, {}];
        p.testimony[i] = p.testimony[i] || {};
        p.testimony[i][k] = el.value;
        IPM.store.save();
        return { render: false };
      },
      'ev1-common'(el, ctx) { ensureProf(ctx).common = el.value; IPM.store.save(); return { render: false }; },
      'ev1-testimony'(el, ctx) {
        if (el.classList) el.classList.remove('is-invalid');
        ensureProf(ctx).testimonyText = el.value;
        ctx.state.onboarding = ctx.state.onboarding || {};
        ctx.state.onboarding.evidence = ctx.state.onboarding.evidence || {};
        ctx.state.onboarding.evidence.testimony = el.value;
        IPM.store.save();
        return { render: false };
      },
      'ev1-sentence'(el, ctx) {
        if (el.classList) el.classList.remove('is-invalid');
        ensureProf(ctx).sentence = el.value;
        ctx.state.onboarding = ctx.state.onboarding || {};
        ctx.state.onboarding.evidence = ctx.state.onboarding.evidence || {};
        ctx.state.onboarding.evidence.sentence = el.value;
        IPM.store.save();
        return { render: false };
      }
    },
    actions: {
      'ev-voice'(el, ctx) {
        const SR = (typeof window !== 'undefined') && (window.SpeechRecognition || window.webkitSpeechRecognition);
        const ta = document.getElementById('evText');
        if (!SR) {
          ctx.toast('当前浏览器不支持语音识别，可先用键盘输入（Chrome / Edge 可用）', 'warn');
          if (ta) ta.focus();
          return { render: false };
        }
        try {
          const rec = new SR();
          rec.lang = 'zh-CN'; rec.interimResults = true; rec.continuous = false;
          const base = ta ? ta.value : '';
          el.textContent = '⏹ 正在听…';
          rec.onresult = (e) => {
            let txt = '';
            for (let i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
            if (ta) ta.value = (base ? base + ' ' : '') + txt;
          };
          rec.onerror = () => { el.textContent = '🎙 语音输入'; ctx.toast('语音识别失败，可改用键盘输入', 'err'); };
          rec.onend = () => { el.textContent = '🎙 语音输入'; };
          rec.start();
        } catch (e) { el.textContent = '🎙 语音输入'; ctx.toast('语音启动失败：' + e.message, 'err'); }
        return { render: false };
      },
      'ev-pick-file'(el, ctx) {
        const input = document.getElementById('evFile');
        if (input) input.click();
        return { render: false };
      },
      'ev1-voice'(el, ctx) {
        const SR = (typeof window !== 'undefined') && (window.SpeechRecognition || window.webkitSpeechRecognition);
        const k = ctx.data('k');
        const ta = document.getElementById('ev1-' + k);
        if (!SR) { ctx.toast('当前浏览器不支持语音识别，先用键盘输入（Chrome / Edge 可用）', 'warn'); if (ta) ta.focus(); return { render: false }; }
        try {
          const rec = new SR();
          rec.lang = 'zh-CN'; rec.interimResults = true; rec.continuous = false;
          const base = ta ? ta.value : '';
          const old = el.textContent;
          el.textContent = '⏹ 正在听…';
          rec.onresult = (e) => {
            let txt = '';
            for (let i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
            if (ta) ta.value = (base ? base + ' ' : '') + txt;
            ctx.state.profile = ctx.state.profile || (IPM.data.profile.seed());
            ctx.state.onboarding = ctx.state.onboarding || {};
            ctx.state.onboarding.evidence = ctx.state.onboarding.evidence || {};
            if (k === 'testimony') {
              ctx.state.profile.testimonyText = ta ? ta.value : txt;
              ctx.state.onboarding.evidence.testimony = ta ? ta.value : txt;
            } else if (k === 'sentence') {
              ctx.state.profile.sentence = ta ? ta.value : txt;
              ctx.state.onboarding.evidence.sentence = ta ? ta.value : txt;
            } else {
              ctx.state.profile.one = ctx.state.profile.one || {};
              ctx.state.profile.one[k] = ta ? ta.value : txt;
              ctx.state.onboarding.evidence[k] = ta ? ta.value : txt;
            }
            IPM.store.save();
          };
          rec.onerror = () => { el.textContent = old; ctx.toast('语音识别失败，可改用键盘输入', 'err'); };
          rec.onend = () => { el.textContent = old; };
          rec.start();
        } catch (e) { ctx.toast('语音启动失败：' + e.message, 'err'); }
        return { render: false };
      },
      'ev1-check'(el, ctx) {
        const p = ensureProf(ctx);
        const k = ctx.data('k');
        p.selfCheck = p.selfCheck || {};
        /* 以「用户是否勾选」为准；不拿自动判断当初始态，避免第一次点击反而取消 */
        const cur = p.selfCheck[k] === true;
        p.selfCheck[k] = !cur;
        if (el.classList) el.classList.remove('is-invalid');
        ctx.state.onboarding = ctx.state.onboarding || {};
        ctx.state.onboarding.checks = ctx.state.onboarding.checks || {};
        ctx.state.onboarding.checks[k] = !cur;
        IPM.store.save();
      },
      'ev1-toggle'(el, ctx) {
        const p = ensureProf(ctx);
        const i = Number(ctx.data('i')), k = ctx.data('k');
        if (!p.materials || !p.materials[i]) return;
        p.materials[i][k] = !p.materials[i][k];
        IPM.store.save();
      },
      'ev1-add'(el, ctx) {
        const p = ensureProf(ctx);
        p.materials = p.materials || [];
        p.materials.push({ what: '', fast: false, asked: false, proof: false, times: 0 });
        IPM.store.save();
      },
      'ev1-del'(el, ctx) {
        const p = ensureProf(ctx);
        const i = Number(ctx.data('i'));
        if (p.materials && p.materials[i]) { p.materials.splice(i, 1); IPM.store.save(); }
      },
      'ev-submit-all'(el, ctx) {
        const st = ctx.state;
        const ta = document.getElementById('evText');
        const text = ta ? String(ta.value || '').trim() : '';
        const p = st.profile || (IPM.data.profile && IPM.data.profile.seed()) || {};
        const one = p.one || {};
        const checks = p.selfCheck || {};
        const REQ = [
          ['done', '① 过去 12 个月真做完的事', one.done],
          ['fast', '② 我做什么比别人快 / 好', one.fast],
          ['asked', '③ 有人主动找我要过什么', one.asked],
          ['proof', '④ 能拿出什么证据', one.proof],
          ['times', '⑤ 被找过几次', one.times],
          ['testimony', '⑥ 他证（3 人原话）', p.testimonyText],
          ['sentence', '⑦ 压成一句话', p.sentence]
        ];
        const miss = REQ.filter((x) => !String(x[2] || '').trim()).map((x) => x[1]);
        if (!checks.restate) miss.push('自检：能复述');
        if (!checks.proof) miss.push('自检：能举证');
        if (!checks.give) miss.push('自检：有人愿意给');
        if (miss.length) {
          document.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
          REQ.forEach(([k, label, val]) => {
            if (String(val || '').trim()) return;
            const box = document.getElementById('ev1-' + k);
            if (box) box.classList.add('is-invalid');
          });
          [['restate', checks.restate], ['proof', checks.proof], ['give', checks.give]].forEach(([k, ok]) => {
            if (!ok) {
              const btn = document.querySelector('[data-act="ev1-check"][data-k="' + k + '"]');
              if (btn) btn.classList.add('is-invalid');
            }
          });
          ctx.sheet({
            title: '还差 ' + miss.length + ' 项，先补完再提交',
            body: `<div class="tiny dim mb2">红框标出的位置还没填：</div>
              <ul class="dv-list bad">${miss.map((x) => '<li>' + U.esc(x) + '</li>').join('')}</ul>
              <div class="btn-row mt3"><button class="btn primary" data-act="close-sheet">知道了，继续填</button></div>`
          });
          return { render: false };
        }
        let n = 0;
        if (text) {
          IPM.ledger.addEvidence(st, {
            module: 'evidence', name: text.slice(0, 28), kind: '作品材料', dim: 'visual',
            note: text, content: { type: '文字', name: text.slice(0, 28), note: text }
          });
          n += 1;
        }
        const rows = [
          ['过去 12 个月真做完的事', one.done],
          ['做起来比别人快 / 好的事', one.fast],
          ['有人主动找我要过什么', one.asked],
          ['能拿出什么证据', one.proof],
          ['被找过几次', one.times],
          ['他证（3 人原话）', p.testimonyText],
          ['压成一句话', p.sentence]
        ].filter((x) => String(x[1] || '').trim());
        if (rows.length) {
          const note = rows.map((x) => x[0] + '：' + x[1]).join('\n');
          IPM.ledger.addEvidence(st, {
            module: 'profile', name: '我的「1」· 五问 / 他证 / 一句话', kind: '档案',
            note, content: { type: '档案', name: '我的「1」', note }
          });
          n += 1;
        }
        if (!n) { ctx.toast('还没有可提交的内容：先写代表作或填写我的「1」', 'warn'); return { render: false }; }
        IPM.store.save();
        ctx.toast('已提交 ' + n + ' 条到证据柜（待核）', 'ok');
        ctx.go('evidence', '');
        return { render: false };
      },
      'ev-compose-save'(el, ctx) {
        const ta = document.getElementById('evText');
        const text = ta ? ta.value.trim() : '';
        if (!text) { ctx.toast('先写一句或说一句，再记入证据柜', 'warn'); return { render: false }; }
        const ownerEl = document.getElementById('evOwner');
        const owner = ownerEl ? String(ownerEl.value || '').trim() : '';
        if (!owner) { ctx.toast('请填写负责人（入柜后与证据一起封存，不可修改）', 'err'); return { render: false }; }
        IPM.store.patch((s) => {
          IPM.ledger.addEvidence(s, {
            module: 'materials',
            owner,
            name: text.slice(0, 40),
            kind: '文字陈述',
            note: text,
            content: { type: '文字陈述', name: text.slice(0, 40), note: text, from: '快速录入' }
          });
        });
        if (ta) ta.value = '';
        ctx.toast('已记入证据柜（待管理员审核）', 'ok');
      },
      'ev-verify-chain'(el, ctx) {
        const st = ctx.state;
        const r = chainNow(st);
        const entry = IPM.ledger.audit(st, {
          action: 'chain.verify',
          target: 'evidence+ledger',
          detail: {
            evidenceOk: !!r.ev.ok, evidenceCount: r.ev.count, evidenceHead: r.ev.head || '',
            auditOk: !!r.au.ok, auditCount: r.au.count, auditHead: r.au.head || ''
          }
        });
        LAST = { ts: U.ts(), ev: r.ev, au: r.au, ledgerSeq: entry.seq };
        IPM.store.save();
        const ok = r.ev.ok && r.au.ok;
        ui.toast(ok ? '两条哈希链完整（校验已落审计 #' + entry.seq + '）' : '发现断裂：证据链 seq=' + r.ev.brokenAt + ' / 审计链 seq=' + r.au.brokenAt, ok ? 'ok' : 'err');
      },
      'ev-tamper'(el, ctx) {
        const st = ctx.state;
        const list = evList(st);
        if (!list.length) { ui.toast('没有证据可演示', 'err'); return { render: false }; }
        /* 只改内存副本，绝不碰真实状态 */
        const clone = U.clone(st);
        const target = evList(clone)[0];
        const field = 'name';
        const from = String((target.sealed && target.sealed.content && target.sealed.content.name) || target.name || '');
        if (!target.sealed || !target.sealed.content) { ui.toast('该证据缺少 sealed 内容，无法演示', 'err'); return { render: false }; }
        target.sealed.content[field] = '【演示篡改】' + from;
        const r = IPM.ledger.verifyEvidence(clone);
        const entry = IPM.ledger.audit(st, {
          action: 'chain.tamper-demo',
          target: target.id,
          detail: { detected: !r.ok, brokenAt: r.brokenAt, field: 'sealed.content.' + field, seq: target.sealed.seq }
        });
        TAMPER = {
          ts: U.ts(), id: target.id, seq: target.sealed.seq, field,
          from, to: target.sealed.content[field],
          ok: !!r.ok, brokenAt: r.brokenAt, expected: r.expected, actual: r.actual,
          ledgerSeq: entry.seq
        };
        IPM.store.save();
        ui.toast(r.ok ? '篡改未被检出（异常，需修复）' : '篡改被检出：链断裂于 seq=' + r.brokenAt, r.ok ? 'err' : 'ok');
      },
      'ev-void'(el, ctx) {
        const id = ctx.data('id');
        const st = ctx.state;
        const rec = IPM.ledger.evidenceById(st, id);
        if (!rec) return { render: false };
        if (rec.status === '作废') { ui.toast('已是作废状态（原记录保留在柜中）'); return { render: false }; }
        ctx.confirm({
          title: '作废证据',
          text: '作废后：证据保留在柜中并显示删除线，sealed 内容与哈希不变，链仍可校验；只追加一条「作废」审计记录。证据不可删除（P-EV-01）。',
          hint: '如需「恢复」，只能追加更正记录后重新核验。',
          okText: '确认作废',
          danger: true
        }).then((ok) => {
          if (!ok) return;
          ctx.patch((s) => {
            IPM.ledger.setEvidenceStatus(s, id, '作废', { note: '证据柜人工作废', actor: ownerOf(s) });
          }, { reason: 'evidence.void' });
          ui.toast('已作废（原记录保留，链仍完整）', 'ok');
        });
        return { render: false };
      },
      'ev-correct'(el, ctx) {
        const id = ctx.data('id');
        const rec = IPM.ledger.evidenceById(ctx.state, id);
        if (!rec) return { render: false };
        ui.sheet({
          title: '追加更正记录 · ' + id,
          body: `<p class="lede">更正只追加一条审计记录与一条流水，<b>不改动 sealed 内容</b>（P-EV-01）。</p>
            <div class="code mt2">${U.esc(rec.name || '')}<br>${U.esc(rec.sealed && rec.sealed.hash || '')}</div>
            <label class="field mt3"><span class="label">更正说明</span>
              <textarea class="textarea" data-note rows="3" placeholder="例：采集人姓名登记有误，应为「李老师（成长导师）」"></textarea>
            </label>`,
          foot: `${ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })}
                 ${ui.btn({ label: '追加更正', act: 'ev-correct-save', cls: 'primary', data: `data-id="${U.esc(id)}"` })}`
        });
        return { render: false };
      },
      'ev-correct-save'(el, ctx) {
        const id = ctx.data('id');
        const sheet = el.closest ? el.closest('.sheet') : null;
        const ta = sheet && sheet.querySelector ? sheet.querySelector('[data-note]') : null;
        const note = ta ? String(ta.value || '').trim() : '';
        if (!note) { ui.toast('请填写更正说明', 'err'); return { render: false }; }
        ctx.patch((s) => {
          const rec = IPM.ledger.evidenceById(s, id);
          if (!rec) return;
          const entry = IPM.ledger.audit(s, { action: 'evidence.correct', target: id, detail: { note, by: ownerOf(s) } });
          rec.log = rec.log || [];
          rec.log.push({ ts: U.ts(), actor: ownerOf(s), action: 'correct', from: rec.status, to: rec.status, ledgerSeq: entry.seq, note });
        }, { reason: 'evidence.correct' });
        ctx.closeSheet();
        ui.toast('已追加更正记录（sealed 未变动）', 'ok');
        return { render: false };
      },
      'ev-export'(el, ctx) {
        const st = ctx.state;
        const now = chainNow(st);
        const pkg = {
          app: 'IP-MEDIC v2', kind: 'evidence-package', exportedAt: U.iso(),
          meta: st.meta,
          verify: { evidence: now.ev, audit: now.au },
          rules: [
            'P-EV-01 证据不可删除，只能追加「作废 / 更正」记录',
            '他评证据采集人 ≠ 被评人',
            'hash = SHA-256(prevHash|seq|ts|EVIDENCE|id|canon(sealed.content))'
          ],
          evidence: (st.evidence || []).map((e) => ({
            id: e.id, dim: e.dim, req: e.req, name: e.name, kind: e.kind,
            collector: e.collector, status: e.status, ts: e.ts,
            assets: e.assets || [], ai: e.ai || null,
            sealed: e.sealed, log: e.log || []
          })),
          ledger: st.ledger || [],
          assets: (st.assets || []).map((a) => ({
            id: a.id, name: a.name, type: a.type, size: a.size, sha256: a.sha256,
            digestMode: a.digestMode, evidenceId: a.evidenceId || '', verify: a.verify, source: a.source,
            origin: a.origin, refOnly: !!a.refOnly
          }))
        };
        ui.download('ipmedic-evidence-' + String(U.day()).replace(/-/g, '') + '.json', JSON.stringify(pkg, null, 2));
        ui.toast('证据包已导出（含哈希链、审计链与校验结果）', 'ok');
        return { render: false };
      },
      'feat-toggle'(el, ctx) {
        const id = ctx.data('id');
        const st = ctx.state;
        const PP = IPM.profilePage;
        const max = (PP && PP.FEATURED_MAX) || 3;
        if (!id) return { render: false };
        const list = Array.isArray(st.featured) ? st.featured.slice() : (PP && PP.featuredIds ? PP.featuredIds(st).slice() : []);
        const at = list.indexOf(id);
        if (at >= 0) {
          list.splice(at, 1);
          st.featured = list;
          IPM.store.save();
          ui.toast('已取消代表作（' + list.length + ' / ' + max + '）', 'ok');
          return;
        }
        if (list.length >= max) { ui.toast('最多只能设置 ' + max + ' 个代表作，请先取消一个', 'warn'); return { render: false }; }
        list.push(id);
        st.featured = list;
        IPM.store.save();
        ui.toast('已设为代表作（' + list.length + ' / ' + max + '）', 'ok');
        try { if (ctx && typeof ctx.closeSheet === 'function') ctx.closeSheet(); } catch (e) { /* noop */ }
      },
      'feat-pick'(el, ctx) {
        /* 2026-12-17：「＋ 设为代表作」打开选择弹层，列出全部证据（点一行 = feat-toggle） */
        const st = ctx.state;
        const PP = IPM.profilePage;
        const cur = PP ? PP.featuredIds(st) : [];
        const rows = evList(st).map((rec) => {
          const on = cur.indexOf(rec.id) >= 0;
          const seq = (rec.sealed && rec.sealed.seq) != null ? rec.sealed.seq : '?';
          return `<button type="button" class="feat-opt${on ? ' on' : ''}" data-act="feat-toggle" data-id="${U.esc(rec.id)}">
            <span class="feat-opt-star" aria-hidden="true">${on ? '★' : '☆'}</span>
            <span class="feat-opt-tx"><b>${U.esc(rec.name || '未命名作品')}</b><i>#${U.esc(String(seq))} · ${U.esc(dimName(rec.dim))} · ${U.esc(rec.status || '待核')}</i></span>
            <span class="feat-opt-act">${on ? '取消' : '设为'}</span>
          </button>`;
        }).join('');
        ui.sheet({
          title: '设为代表作（最多 ' + ((PP && PP.FEATURED_MAX) || 3) + ' 个）',
          body: `<div class="stack tight">${rows || ui.empty('证据柜还没有作品', '先在上方录入或上传，再回来设置代表作')}</div>`
        });
        return { render: false };
      },
      'evp-search'() {
        try {
          const i = document.getElementById('evQ');
          if (i) { if (i.scrollIntoView) i.scrollIntoView({ block: 'center' }); i.focus(); }
        } catch (e) { /* noop */ }
        return { render: false };
      },
      'evp-back'(el, ctx) {
        try { if (typeof history !== 'undefined' && history.length > 1) { history.back(); return { render: false }; } } catch (e) { /* noop */ }
        ctx.go('profile');
        return { render: false };
      },
      'ev-fdim'(el, ctx) { EVF.dim = ctx.data('v') || 'all'; },
      'ev-fstatus'(el, ctx) { EVF.status = ctx.data('v') || 'all'; },
      'ev-freset'(el, ctx) { EVF.dim = 'all'; EVF.status = 'all'; EVF.q = ''; }
    },

    changes: {
      'ev-q'(el, ctx) { EVF.q = String(el.value || '').trim(); }
    }
  });
  const EV = IPM.views.evidence;

  /* 2026-12-30 管理员审核动作（仅审核台 / 管理员入口使用） */
  Object.assign(EV.actions, {
    'ev-admin-open'(el, ctx) {
      if (isAdminOn()) { ctx.go('evidence-review', ''); return { render: false }; }
      ui.sheet({
        title: '管理员审核入口',
        body: `<p class="lede">审核由管理员操作：<b>通过</b> / <b>驳回</b>。学生端只可提交证据与追加更正记录，不再有「核验为已核」。</p>
          <div class="evr-sheetbox mt2">
            <div><span>入柜内容</span><b>已封存，不可修改</b></div>
            <div><span>驳回</span><b>必须填写理由，永久留痕</b></div>
          </div>
          <label class="field mt3"><span class="label">管理员口令</span>
            <input class="input" id="evAdminCode" type="password" autocomplete="off" placeholder="请输入管理员口令">
          </label>
          <p class="help mt2">本地演示版管理员口令：${REVIEW_CODE}</p>`,
        foot: `${ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })}
               ${ui.btn({ label: '进入审核台', act: 'ev-admin-unlock', cls: 'primary' })}`
      });
      return { render: false };
    },
    'ev-admin-unlock'(el, ctx) {
      const input = document.getElementById('evAdminCode');
      const code = input ? String(input.value || '') : '';
      if (!IPM.evidenceReview.unlock(code)) { ui.toast('管理员口令不正确', 'err'); return { render: false }; }
      ctx.closeSheet();
      ctx.go('evidence-review', '');
      ui.toast('已进入管理员审核台', 'ok');
      return { render: false };
    },
    'ev-admin-lock'(el, ctx) {
      IPM.evidenceReview.lock();
      ui.toast('已退出管理员（学生端不显示审核操作）', 'ok');
      ctx.go('evidence', '');
      return { render: false };
    },
    'ev-review-pass'(el, ctx) {
      const r = IPM.evidenceReview.approve(ctx.state, ctx.data('id'));
      if (!r.ok) { ui.toast(r.error || '审核失败', 'err'); return { render: false }; }
      ui.toast('已通过 · 审核人：管理员（写入审计链）', 'ok');
      /* 成功不返回 render:false：让审核台重渲染，待审列表 / 计数 / 已审核记录即时更新 */
    },
    'ev-review-reject'(el, ctx) {
      const id = ctx.data('id');
      if (!isAdminOn()) { ui.toast('仅管理员可审核', 'err'); return { render: false }; }
      const rec = IPM.ledger.evidenceById(ctx.state, id);
      if (!rec) return { render: false };
      if ((rec.status || '待核') !== '待核') { ui.toast('该证据已审核：' + rec.status, 'warn'); return { render: false }; }
      ui.sheet({
        title: '驳回证据 · ' + id,
        body: `<p class="lede">驳回不会删除证据，也不会改动 sealed 内容（入柜不可改）。驳回理由会写入证据流水与审计链，学生可见，永久留痕。</p>
          <div class="evr-sheetbox mt2">
            <div><span>证据</span><b>${U.esc(namedOfRec(rec) || '未命名证据')}</b></div>
            <div><span>负责人</span><b>${U.esc(ownerLabel(rec))}</b></div>
          </div>
          <label class="field mt3"><span class="label">驳回理由 <b>必填</b></span>
            <textarea class="textarea" id="evRejectNote" rows="3" placeholder="例：缺少可核验的原始记录；采集人与被评人相同"></textarea>
          </label>`,
        foot: `${ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })}
               ${ui.btn({ label: '确认驳回', act: 'ev-review-reject-save', cls: 'danger', data: `data-id="${U.esc(id)}"` })}`
      });
      return { render: false };
    },
    'ev-review-reject-save'(el, ctx) {
      const id = ctx.data('id');
      const ta = document.getElementById('evRejectNote');
      const note = ta ? String(ta.value || '').trim() : '';
      if (!note) { ui.toast('驳回必须填写理由（会留痕）', 'err'); return { render: false }; }
      const r = IPM.evidenceReview.reject(ctx.state, id, note);
      if (!r.ok) { ui.toast(r.error || '驳回失败', 'err'); return { render: false }; }
      ctx.closeSheet();
      ui.toast('已驳回并留痕 · 证据原文保留（证据详情可查看）', 'ok');
      /* 成功不返回 render:false：审核台重渲染，待审移入已审核记录并显示驳回理由 */
    }
  });

  /* 审核 / 更正 / 作废入口已迁到作品详情页：把处理函数挂到 #/work 视图上 */
  if (IPM.views && IPM.views.work) {
    const OPS = ['ev-void', 'ev-correct', 'ev-correct-save'];
    const w = IPM.views.work;
    w.actions = w.actions || {};
    OPS.forEach((k) => { if (typeof EV.actions[k] === 'function') w.actions[k] = EV.actions[k]; });
  }

  IPM.registerView({
    id: 'evidence-input',
    title: '证据输入',
    short: '录入',
    icon: '录',
    render(state) {
      const prog = oneProgress(state.profile || {});
      return `<div class="view evp ev-view">
        ${IPM.evpTop('证据输入', `<span class="evp-count">${prog.done} / ${prog.total}</span>`)}
        ${composerBlock()}
        ${featuredBlock(state)}
        ${oneBoard(state)}
        <div class="evp-sticky"><button class="btn primary ev-submit-btn evp-mainbtn" data-act="ev-submit-all">提交</button></div>
        <div class="evp-footnote">提交后记入证据柜（待核，只追加）</div>
      </div>`;
    },
    mount: mountIngest,
    inputs: EV.inputs,
    changes: EV.changes,
    actions: EV.actions
  });

  /* 2026-12-30 管理员审核台：不在导航内（group: hidden），只能从证据柜的「管理员审核入口」进入 */
  IPM.registerView({
    id: 'evidence-review',
    title: '证据审核台',
    short: '审核',
    icon: '审',
    group: 'hidden',
    render(state) { return reviewView(state); },
    actions: EV.actions
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
