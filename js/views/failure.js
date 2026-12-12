/* ============================================================================
   IP-MEDIC v2 · views/failure.js — 四段式失败报告（FL-1.0）
   要点：
     · 四段式：假设 / 行动 / 证据 / 归因修正，每段必填，缺段不闭环（P-FL-01）
     · 72 小时内外部确认才可闭环（P-FL-02）；超过 72h 显示「不可闭环」并说明原因
     · 闭环状态与闭环数实时展示；闭环数来自 IPM.engine.metrics.fourMetrics（计入四项指标）
     · 未闭环报告显示缺口清单 + 整改动作 + 原理 ID 追溯（ui.trace）
     · 新增 / 编辑报告、外部确认登记、关联证据（仅 state.evidence 已核项）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const W = IPM.engine.workflow;
  const M = IPM.engine.metrics;
  const draft = { editId: '' };

  const SECTION_INPUT_ID = { hypothesis: 'flHypothesis', action: 'flAction', evidence: 'flEvidence', attribution: 'flAttribution' };

  function reports(state) {
    state.failure = Array.isArray(state.failure) ? state.failure : (state.failure = []);
    return state.failure;
  }
  function verifiedEvidence(state) {
    return IPM.ledger.verified(state);
  }
  function evidenceName(state, id) {
    const e = IPM.ledger.evidenceById(state, id);
    return e ? e.name : id;
  }

  /* --------------------------------------------------------------- 四段式 */
  function sectionsHtml(report) {
    return '<div class="fl-sections">' + W.FOUR_SECTIONS.map((s) => {
      const txt = report.sections && report.sections[s.key];
      const filled = !!(txt && String(txt).trim());
      return `<div class="fl-sec ${filled ? 'ok' : 'miss'}">
        <span class="fl-sec-k">${U.esc(s.label)}</span>
        <div class="fl-sec-v">${filled ? U.esc(txt) : '<span class="fl-miss">缺失（P-FL-01：缺一段不闭环）</span>'}</div>
      </div>`;
    }).join('') + '</div>';
  }

  function confirmHtml(report, cwin) {
    const ext = report.externalConfirm || {};
    const tone = cwin.within ? 'ok' : cwin.state === 'expired' ? 'err' : 'warn';
    return `<div class="fl-confirm ${cwin.within ? 'ok' : 'bad'}">
      <div class="fl-cf-row"><span class="fl-cf-k">外部确认</span>
        <span class="fl-cf-v">${ext.by ? U.esc(ext.by) + ' · ' + U.esc(ext.at || '') : '未登记'}</span>
        ${cwin.within ? ui.badge('72h 内确认', 'green') : ui.badge(cwin.label, cwin.state === 'expired' ? 'red' : 'amber')}
      </div>
      <div class="fl-cf-row"><span class="fl-cf-k">确认窗口</span>
        <span class="fl-cf-v">事件 ${U.esc(report.ts || '—')} → 截止 ${U.esc(cwin.deadlineText)}（P-FL-02：事件后 72 小时内）</span>
      </div>
      ${cwin.state === 'expired' && !cwin.within ? `<div class="fl-cf-note">已超 72 小时且无有效外部确认 → 本报告<b>不可闭环</b>，不计入闭环数；请登记新的失败事件重新复盘。</div>` : ''}
      ${cwin.state === 'late' ? `<div class="fl-cf-note">确认登记时间晚于 72h 窗口 → 不可闭环（P-FL-02）。</div>` : ''}
    </div>`;
  }

  function gapHtml(report, gate) {
    if (report.status === 'closed') {
      return ui.hint('已闭环', '四段齐全 + 72h 内外部确认，报告已计入四项指标（失败闭环数）。', 'ok');
    }
    const traces = [];
    if (gate.missing.length) {
      traces.push(ui.trace({
        severity: 'red',
        title: '四段式不完整：缺 ' + gate.missing.join('、'),
        principle: 'P-FL-01',
        gap: '缺少段落：' + gate.missing.join('、'),
        fix: '补齐「假设 → 行动 → 证据 → 归因修正」四段（每段都要写事实，不写感受）'
      }, { review: '复核记录：闭环判定失败时写 failure.block 审计' }));
    }
    if (!gate.confirm.within) {
      traces.push(ui.trace({
        severity: gate.confirm.state === 'expired' ? 'red' : 'amber',
        title: '外部确认未在 72h 窗口内：' + gate.confirm.label,
        principle: 'P-FL-02',
        gap: '事件 ' + (report.ts || '—') + '，截止 ' + gate.confirm.deadlineText + '；当前' + (gate.confirm.confirmed ? '确认时间 ' + gate.confirm.confirmAt : '无确认记录'),
        fix: '联系导师 / 同伴 / 客户等外部方在事件后 72h 内确认归因，并在下方登记'
      }, { review: '复核记录：确认超时不可闭环，报告仍保留为参考复盘' }));
    }
    return traces.length ? '<div class="fl-traces">' + traces.join('') + '</div>' : ui.hint('缺口已补齐', '四段与外部确认都满足，可执行闭环归档。', 'ok');
  }

  function evidenceHtml(state, report) {
    const all = verifiedEvidence(state);
    const linked = report.evidenceIds || [];
    return `<div class="fl-ev" data-report-id="${U.esc(report.id)}">
      <div class="fl-ev-hd">关联证据 <span class="tiny dim">仅可关联「已核」证据（P-FB-02 / P-EV-01）</span></div>
      <div class="fl-ev-list">${all.map((e) => {
      const on = linked.indexOf(e.id) >= 0;
      return `<button class="fl-ev-btn ${on ? 'on' : ''}" data-act="fl-evidence" data-id="${U.esc(e.id)}" aria-pressed="${on ? 'true' : 'false'}">${on ? '✓ ' : '+ '}${U.esc(e.name)}</button>`;
    }).join('')}</div>
      ${linked.length ? `<div class="fl-ev-linked">已关联：${linked.map((id) => '<span class="ev-id ok">' + U.esc(id) + '</span> ' + U.esc(evidenceName(state, id))).join(' ｜ ')}</div>` : '<div class="fl-ev-linked">尚未关联证据</div>'}
    </div>`;
  }

  function reportCard(state, r) {
    const gate = W.failureGate(r);
    const closed = r.status === 'closed';
    return ui.card({
      tone: closed ? 'green' : gate.confirm.state === 'expired' ? 'red' : 'amber',
      title: U.esc(r.title || '未命名失败报告'),
      hint: 'FL-1.0 · ' + U.esc(r.id || ''),
      body: `<div class="fl-meta">
          <span>${U.esc(r.ts || '—')}</span>
          ${closed ? ui.badge('已闭环', 'green') : ui.badge('未闭环', 'red')}
          ${gate.ok && !closed ? ui.badge('条件已满足，待归档', 'amber') : ''}
          <span class="fl-pr">${(r.principleHits && r.principleHits.length ? r.principleHits : ['P-FL-01']).map((p) => '<code>' + U.esc(p) + '</code>').join(' ')}</span>
        </div>
        ${sectionsHtml(r)}
        ${gapHtml(r, gate)}
        ${confirmHtml(r, gate.confirm)}
        ${evidenceHtml(state, r)}
        <div class="fl-actions">
          ${ui.btn({ label: '编辑报告', act: 'fl-edit', data: `data-id="${U.esc(r.id)}"`, cls: 'ghost' })}
          ${ui.btn({ label: closed ? '修改外部确认' : '登记外部确认', act: 'fl-confirm-open', data: `data-id="${U.esc(r.id)}"`, cls: 'ghost' })}
          ${closed
        ? ui.btn({ label: '已闭环归档', act: 'fl-close', data: `data-id="${U.esc(r.id)}"`, disabled: true })
        : (gate.ok
          ? ui.btn({ label: '闭环归档（计入四项指标）', act: 'fl-close', data: `data-id="${U.esc(r.id)}"`, cls: 'primary' })
          : ui.btn({ label: '尝试闭环（条件未满足，会被拒绝）', act: 'fl-close', data: `data-id="${U.esc(r.id)}"`, cls: 'danger' }))}
        </div>`,
      foot: 'P-FL-01 四段式才算闭环；P-FL-02 事件后 72 小时内须完成外部确认。'
    });
  }

  /* --------------------------------------------------------------- 表单 */
  function sectionFields(report) {
    const sec = (report && report.sections) || {};
    return W.FOUR_SECTIONS.map((s) => `<label class="field">
      <span class="label">${U.esc(s.label)} <b>必填</b></span>
      <textarea class="textarea" id="${SECTION_INPUT_ID[s.key]}" rows="2" placeholder="${U.esc(s.label + '：写事实，不写感受')}">${U.esc(sec[s.key] || '')}</textarea>
    </label>`).join('');
  }

  function openCreate(ctx) {
    draft.editId = '';
    ctx.sheet({
      title: '新增失败报告（四段式必填）',
      body: `<label class="field"><span class="label">报告标题 <b>必填</b></span>
          <input class="input" id="flTitle" placeholder="例如：第一次企业提案失败：对方选了更便宜的团队">
        </label>
        <div class="fl-form">${sectionFields(null)}</div>
        ${ui.hint('口径', '四段缺任一段不闭环、不计入闭环数（P-FL-01）；登记后须在事件后 72h 内取得外部确认（P-FL-02）。', 'warn')}`,
      foot: `${ui.btn({ label: '取消', act: 'close-sheet', cls: 'ghost' })}${ui.btn({ label: '保存为未闭环报告', act: 'fl-create', cls: 'primary' })}`
    });
  }

  function openEdit(ctx, id) {
    const r = W.reportById(ctx.state, id);
    if (!r) { ctx.toast('报告不存在', 'err'); return; }
    draft.editId = id;
    ctx.sheet({
      title: '编辑失败报告 · ' + id,
      body: `<label class="field"><span class="label">报告标题 <b>必填</b></span>
          <input class="input" id="flTitle" value="${U.esc(r.title || '')}">
        </label>
        <div class="fl-form">${sectionFields(r)}</div>
        ${ui.hint('注意', '修订后报告回到「未闭环」，须重新做闭环归档（审计会记录 reopened）。', 'warn')}`,
      foot: `${ui.btn({ label: '取消', act: 'close-sheet', cls: 'ghost' })}${ui.btn({ label: '保存修订', act: 'fl-update', cls: 'primary' })}`
    });
  }

  function openConfirm(ctx, id) {
    const r = W.reportById(ctx.state, id);
    if (!r) { ctx.toast('报告不存在', 'err'); return; }
    const ext = r.externalConfirm || {};
    draft.editId = id;
    const cwin = W.confirmWindow(r);
    ctx.sheet({
      title: '登记外部确认 · ' + id,
      body: `<label class="field"><span class="label">确认人（外部：导师 / 同伴 / 客户） <b>必填</b></span>
          <input class="input" id="flConfirmBy" value="${U.esc(ext.by || '')}" placeholder="例如：黄老师（影像工作室）">
        </label>
        <label class="field"><span class="label">确认时间 <b>必填</b></span>
          <input class="input" id="flConfirmAt" value="${U.esc(ext.at || U.ts())}" placeholder="YYYY-MM-DD HH:mm">
        </label>
        <label class="field"><span class="label">确认结论</span>
          <select class="select" id="flConfirmOk">
            <option value="1"${ext.ok ? ' selected' : ''}>确认成立（外部认可归因）</option>
            <option value="0"${ext.ok ? '' : ' selected'}>不成立 / 暂不确认</option>
          </select>
        </label>
        ${ui.hint('窗口', '事件时间 ' + U.esc(r.ts || '—') + '，P-FL-02 要求外部确认在事件后 72 小时内（截止 ' + U.esc(cwin.deadlineText) + '）。', cwin.expired ? 'err' : 'warn')}`,
      foot: `${ui.btn({ label: '取消', act: 'close-sheet', cls: 'ghost' })}${ui.btn({ label: '登记确认', act: 'fl-confirm-save', cls: 'primary' })}`
    });
  }

  function readSheet() {
    const g = (id) => {
      try {
        const el = document.getElementById(id);
        return el ? String(el.value == null ? '' : el.value) : '';
      } catch (e) { return ''; }
    };
    const sections = {};
    W.FOUR_SECTIONS.forEach((s) => { sections[s.key] = g(SECTION_INPUT_ID[s.key]).trim(); });
    return { title: g('flTitle').trim(), sections };
  }

  /* ---------------------------------------------------------------- 渲染 */
  function render(state) {
    const m = M.fourMetrics(state);
    const fc = m.failureClose;
    const list = reports(state);
    const closed = list.filter((r) => r.status === 'closed').length;
    const gates = list.map((r) => ({ r, gate: W.failureGate(r) }));
    const expired = gates.filter((x) => x.gate.confirm.state === 'expired' && x.r.status !== 'closed').length;

    return `<div class="view fl-view">
      ${ui.head({
      eyebrow: '失败报告 · ' + W.FL_FORMULA,
      title: '失败复盘 <em>Four Sections</em>',
      sub: '假设 / 行动 / 证据 / 归因修正：四段缺一段不闭环（P-FL-01）；事件后 72 小时内外部确认才可闭环（P-FL-02）。',
      tags: [
        ui.chip('闭环 <b>' + fc.value + ' / ' + fc.total + '</b>', fc.pass ? 'green' : 'red'),
        ui.chip('要求 <b>≥' + fc.need + ' 份</b>', fc.pass ? 'green' : 'amber'),
        ui.chip('超 72h 不可闭环 <b>' + expired + '</b>', expired ? 'red' : 'green'),
        ui.chip('口径 <b>MTR-1.0 · ' + W.FL_FORMULA + '</b>')
      ]
    })}
      ${ui.card({
      body: `<div class="grid3">
          ${ui.kpi({ label: 'CLOSED', value: fc.value, unit: '/ ' + fc.total, tone: fc.pass ? 'green' : 'red', sub: '计入四项指标（失败闭环数）' })}
          ${ui.kpi({ label: 'REQUIRED', value: '≥' + fc.need, sub: '六周流程 W6 门槛' })}
          ${ui.kpi({ label: 'OPEN', value: gates.filter((x) => x.r.status !== 'closed').length, tone: 'amber', sub: '未闭环报告（缺口见下）' })}
        </div>
        <div class="fl-top-actions">${ui.btn({ label: '＋ 新增失败报告', act: 'fl-new', cls: 'primary', block: true })}</div>`
    })}
      ${list.length ? gates.slice().sort((a, b) => (a.r.status === 'closed' ? 1 : 0) - (b.r.status === 'closed' ? 1 : 0)).map((x) => reportCard(state, x.r)).join('')
        : ui.card({ body: ui.empty('还没有失败报告', '失败不可怕，不可复盘才可怕：新增一份四段式报告开始') })}
      ${ui.card({
      body: `${ui.hint('闭环判定', '闭环 = 四段齐全（P-FL-01）+ 事件后 72h 内外部确认（P-FL-02）；闭环数由 <code>MTR-1.0</code> 统计并计入六周流程 W6 与四体 GATE-ORG。', 'ok')}
        <div class="fl-sub">未闭环报告不会被删除：只追加「缺口 → 整改动作 → 复核」记录，审计链可回溯。</div>`
    })}
    </div>`;
  }

  /* ---------------------------------------------------------------- 动作 */
  function rejectCreate(ctx, missing, id) {
    const res = ctx.patch((s) => {
      const entry = IPM.ledger.audit(s, {
        action: 'failure.block', target: id || 'FL/new',
        detail: { formulaId: W.FL_FORMULA, kind: 'four-sections', missing: missing.slice(), decision: 'rejected', rule: 'P-FL-01' }
      });
      return { seq: entry.seq };
    });
    ctx.toast('保存被拒：四段式缺 ' + missing.join('、') + '（P-FL-01，已写 failure.block #' + res.seq + '）', 'err');
  }

  IPM.registerView({
    id: 'failure',
    title: '失败报告',
    short: '复盘',
    icon: '复',
    group: 'more',
    moreGroup: '孵化与流程',
    render,
    actions: {
      'fl-new'(el, ctx) { openCreate(ctx); },
      'fl-edit'(el, ctx) { openEdit(ctx, el.getAttribute('data-id')); },
      'fl-confirm-open'(el, ctx) { openConfirm(ctx, el.getAttribute('data-id')); },
      'fl-create'(el, ctx) {
        const form = readSheet();
        const missing = W.FOUR_SECTIONS.filter((s) => !form.sections[s.key]).map((s) => s.label);
        if (!form.title) missing.unshift('报告标题');
        if (missing.length) { rejectCreate(ctx, missing, 'FL/new'); return; }
        const id = U.uid('FL');
        ctx.patch((s) => {
          reports(s).push({
            id, ts: U.ts(), title: form.title, sections: form.sections,
            externalConfirm: { by: '', at: '', ok: false },
            status: 'open', principleHits: ['P-FL-01'], evidenceIds: []
          });
          IPM.ledger.audit(s, {
            action: 'failure.create', target: id,
            detail: { formulaId: W.FL_FORMULA, title: form.title, sections: W.FOUR_SECTIONS.map((x) => x.key), ts: U.ts() }
          });
        });
        ctx.closeSheet();
        ctx.toast('已新增失败报告 ' + id + '（未闭环）：请在 72h 内登记外部确认', 'ok');
      },
      'fl-update'(el, ctx) {
        const id = draft.editId;
        const form = readSheet();
        const missing = W.FOUR_SECTIONS.filter((s) => !form.sections[s.key]).map((s) => s.label);
        if (!form.title) missing.unshift('报告标题');
        if (missing.length) { rejectCreate(ctx, missing, id); return; }
        const r = W.reportById(ctx.state, id);
        if (!r) { ctx.toast('报告不存在', 'err'); return; }
        const wasClosed = r.status === 'closed';
        ctx.patch((s) => {
          const rep = W.reportById(s, id);
          if (!rep) return null;
          rep.title = form.title;
          rep.sections = form.sections;
          rep.status = 'open';
          IPM.ledger.audit(s, {
            action: 'failure.update', target: id,
            detail: { formulaId: W.FL_FORMULA, reopened: wasClosed, sections: W.FOUR_SECTIONS.map((x) => (form.sections[x.key] ? x.key : x.key + ':missing')) }
          });
          return null;
        });
        ctx.closeSheet();
        ctx.toast('已保存修订' + (wasClosed ? '：闭环回退为未闭环，须重新登记外部确认' : ''), 'ok');
      },
      'fl-confirm-save'(el, ctx) {
        const id = draft.editId;
        const r = W.reportById(ctx.state, id);
        if (!r) { ctx.toast('报告不存在', 'err'); return; }
        let by = '', at = '', ok = false;
        try {
          const byEl = document.getElementById('flConfirmBy');
          const atEl = document.getElementById('flConfirmAt');
          const okEl = document.getElementById('flConfirmOk');
          by = byEl ? String(byEl.value || '').trim() : '';
          at = atEl ? String(atEl.value || '').trim() : '';
          ok = okEl ? String(okEl.value) === '1' : false;
        } catch (e) { /* 忽略 */ }
        if (!by || !at) { ctx.toast('登记被拒：确认人与确认时间必填（P-FL-02）', 'err'); return; }
        const res = ctx.patch((s) => {
          const rep = W.reportById(s, id);
          if (!rep) return { ok: false };
          rep.externalConfirm = { by, at, ok };
          if (ok) rep.principleHits = U.uniq((rep.principleHits || []).concat(['P-FL-02']));
          const cwin = W.confirmWindow(rep);
          const entry = IPM.ledger.audit(s, {
            action: 'failure.confirm', target: id,
            detail: { formulaId: W.FL_FORMULA, by, at, ok, confirmed: cwin.confirmed, within: cwin.within, state: cwin.state, deadline: cwin.deadlineText }
          });
          return { ok: true, seq: entry.seq, within: cwin.within, state: cwin.state, label: cwin.label };
        });
        ctx.closeSheet();
        if (res.ok) {
          ctx.toast(res.within
            ? '外部确认已登记（72h 内，可闭环）· 审计 failure.confirm #' + res.seq
            : '外部确认已登记，但' + res.label + ' → 仍不可闭环（P-FL-02）', res.within ? 'ok' : 'err');
        } else ctx.toast('登记失败', 'err');
      },
      'fl-close'(el, ctx) {
        const id = el.getAttribute('data-id');
        const r = W.reportById(ctx.state, id);
        if (!r) { ctx.toast('报告不存在', 'err'); return; }
        const gate = W.failureGate(r);
        if (!gate.ok) {
          const res = ctx.patch((s) => {
            const rep = W.reportById(s, id);
            const g = W.failureGate(rep);
            const entry = IPM.ledger.audit(s, {
              action: 'failure.block', target: id,
              detail: { formulaId: W.FL_FORMULA, rule: g.missing.length ? 'P-FL-01' : 'P-FL-02', reasons: g.reasons.slice(0, 6), missing: g.missing, confirm: g.confirm.state, decision: 'rejected' }
            });
            return { seq: entry.seq };
          });
          ctx.toast('闭环被拒（已写 failure.block #' + res.seq + '）：' + (gate.reasons[0] || ''), 'err');
          return;
        }
        const res = ctx.patch((s) => {
          const rep = W.reportById(s, id);
          rep.status = 'closed';
          rep.principleHits = U.uniq((rep.principleHits || []).concat(['P-FL-01', 'P-FL-02']));
          const entry = IPM.ledger.audit(s, {
            action: 'failure.close', target: id,
            detail: {
              formulaId: W.FL_FORMULA, sections: W.FOUR_SECTIONS.map((x) => x.key),
              confirmBy: (rep.externalConfirm || {}).by, confirmAt: (rep.externalConfirm || {}).at,
              within: gate.confirm.within, closedAt: U.ts()
            }
          });
          return { seq: entry.seq, closed: reports(s).filter((x) => x.status === 'closed').length };
        });
        ctx.toast('已闭环归档（failure.close #' + res.seq + '）：当前闭环 ' + res.closed + ' 份，已计入四项指标', 'ok');
      },
      'fl-evidence'(el, ctx) {
        const id = el.getAttribute('data-id');
        let reportId = '';
        try {
          const card = el.closest ? el.closest('[data-report-id]') : null;
          if (card) reportId = card.getAttribute('data-report-id');
        } catch (e) { /* 忽略 */ }
        if (!reportId || !id) { ctx.toast('无法定位报告或证据', 'err'); return; }
        const res = ctx.patch((s) => {
          const rep = W.reportById(s, reportId);
          if (!rep) return { ok: false };
          rep.evidenceIds = Array.isArray(rep.evidenceIds) ? rep.evidenceIds : [];
          const i = rep.evidenceIds.indexOf(id);
          const add = i < 0;
          if (add) rep.evidenceIds.push(id); else rep.evidenceIds.splice(i, 1);
          const entry = IPM.ledger.audit(s, {
            action: 'failure.evidence', target: reportId,
            detail: { formulaId: W.FL_FORMULA, evidenceId: id, add, count: rep.evidenceIds.length }
          });
          return { ok: true, add, seq: entry.seq, count: rep.evidenceIds.length };
        });
        if (res.ok) ctx.toast((res.add ? '已关联证据 ' : '已取消关联 ') + id + '（failure.evidence #' + res.seq + '）', 'ok');
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
