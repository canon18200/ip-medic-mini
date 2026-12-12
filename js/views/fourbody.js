/* ============================================================================
   IP-MEDIC v2 · views/fourbody.js — 四体裂变（个人体 → 内容体 → 产品体 → 组织体）
   要点：
     · 路径可视化（移动端纵向），当前所在体高亮，历史迁移记录
     · 三道门禁逐项展示：实际值 / 要求 / 是否通过 / 原理 ID，数据来自 IPM.engine.metrics.gates
     · 未通过时「进入下一体」按钮 aria-disabled；「申请放行」必然被拒绝并写 gate.reject
     · 通过时写 state.fourbody.history + ledger audit；存在标红即冻结推进（P-FB-03）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const M = IPM.engine.metrics;

  const GATE_OF_STAGE = { content: 'GATE-CONTENT', product: 'GATE-PRODUCT', org: 'GATE-ORG' };
  const FIX = {
    'no-red': '先处理六维标红维度（见「六维体检」），复核清零后再申请推进',
    completeness: '补采缺失证据并完成核验，把证据充实度提到 60% 以上',
    potential: '在潜力维度补做 1 次真实尝试（项目 / 团队 / 创作），并绑定已核证据',
    'idx-frozen': '在「白痴指数」页完成计算 → 冻结 → 导出复算包（P-ID-05）',
    revisit: '交付后 72 小时内完成 ≥3 份结构化回访并录入 hub.revisit',
    ii: '复核指数口径（样本 ≥3、医美不计入），必要时重算并重新冻结',
    repurchase: '把一次性客户经营成复购（≥2 单），并补录全部订单到 hub.orders',
    failure: '在「失败报告」页完成 ≥2 份四段式闭环报告',
    'ii-band': '复核指数是否落在 1.5–4.5；异常区间需补充大样本成交与复购证据'
  };

  function body(state) {
    const fb = state.fourbody || (state.fourbody = { stage: 'personal', history: [] });
    fb.history = fb.history || [];
    return fb;
  }
  function stageIndex(id) {
    const i = M.STAGES.findIndex((s) => s.id === id);
    return i < 0 ? 0 : i;
  }

  /* ------------------------------------------------------------ 路径可视化 */
  function pathHtml(state) {
    const fb = body(state);
    const curIdx = stageIndex(fb.stage);
    const nodes = [];
    M.STAGES.forEach((s, i) => {
      const rel = i < curIdx ? 'done' : i === curIdx ? 'now' : 'lock';
      const last = fb.history.filter((h) => h && h.to === s.id).slice(-1)[0];
      nodes.push(`<div class="fb-node ${rel}">
        <div class="fb-node-hd"><span class="fb-idx">${i + 1}</span><span class="fb-en">${U.esc(s.en)}</span></div>
        <div class="fb-nm">${U.esc(s.name)}${i === curIdx ? ' <span class="fb-here">当前</span>' : ''}</div>
        <div class="fb-role">${U.esc(s.role)}</div>
        ${last ? `<div class="fb-note">进入于 ${U.esc(last.ts)}${last.gate ? ' · ' + U.esc(last.gate) : ''}</div>` : (rel === 'lock' ? '<div class="fb-note">未解锁</div>' : '')}
      </div>`);
      if (i < M.STAGES.length - 1) nodes.push('<div class="fb-arrow" aria-hidden="true">→</div>');
    });
    return `<div class="fb-path">${nodes.join('')}</div>`;
  }

  /* ---------------------------------------------------------------- 门禁卡 */
  function gateRows(result) {
    return '<div class="fb-items">' + result.items.map((it) => `
      <div class="fb-item ${it.ok ? 'ok' : 'bad'}">
        <span class="fb-dot-res" aria-hidden="true"></span>
        <div class="fb-item-main">
          <div class="fb-item-label">${U.esc(it.label)}</div>
          <div class="fb-item-num"><b>实际 ${U.esc(it.actual)}</b><span>要求 ${U.esc(it.need)}</span><code>${U.esc(it.principle)}</code></div>
        </div>
        <span class="fb-item-res">${it.ok ? ui.badge('通过', 'green') : ui.badge('未通过', 'red')}</span>
      </div>`).join('') + '</div>';
  }

  function traceFor(result) {
    return result.blockers.map((it) => ui.trace({
      severity: 'red',
      title: '门禁未通过 · ' + it.label,
      principle: it.principle,
      gap: '实际值 ' + it.actual + '，要求 ' + it.need + '（口径 ' + result.formulaId + '）',
      fix: FIX[it.id] || '补齐该项证据后重新申请'
    }, { review: '复核记录：见审计链 gate.reject（target=' + result.gateId + '）' })).join('');
  }

  function currentGateCard(state, facts, curGate, next) {
    if (!next) {
      return ui.card({
        tone: 'green', title: '组织体 · 最后一环',
        body: ui.hint('终点', '四体裂变已到组织体。继续用「六周流程」与「失败报告」维护组织化交付。', 'ok')
      });
    }
    const blockedByRed = facts.reds > 0;
    const canPass = curGate.ok && !blockedByRed;
    const reasons = [];
    if (!curGate.ok) {
      curGate.blockers.forEach((b) => reasons.push(b.label + '：实际 ' + b.actual + '，要求 ' + b.need + '（' + b.principle + '）'));
    }
    if (blockedByRed) reasons.push('六维存在 ' + facts.reds + ' 条标红 → 标红即冻结推进（P-FB-03）');
    return ui.card({
      tone: canPass ? 'green' : 'red',
      title: '当前门禁 · ' + U.esc(curGate.title),
      hint: curGate.formulaId + ' · ' + curGate.passed + '/' + curGate.total,
      body: `${ui.kv([
        { k: '判定公式', v: U.esc(curGate.formulaId) },
        { k: '本关通过', v: curGate.passed + ' / ' + curGate.total },
        { k: '六维标红', v: facts.reds + ' 条' },
        { k: '进入目标', v: U.esc(next.name) + '（' + U.esc(next.role) + '）' }
      ])}
      ${gateRows(curGate)}
      ${blockedByRed ? `<div class="warn-strip mt3"><span class="b">P-FB-03</span><span>标红即冻结推进：当前存在 ${facts.reds} 条标红，四体推进整体冻结，直至退回整改闭环。</span></div>` : ''}
      ${curGate.blockers.length ? `<div class="fb-traces mt3">${traceFor(curGate)}</div>` : ''}
      ${reasons.length ? `<div class="fb-reasons">${reasons.map((r) => ui.hint('阻断', U.esc(r), 'err')).join('')}</div>` : ui.hint('可推进', '本关门禁全部通过且无标红，可进入「' + U.esc(next.name) + '」。', 'ok')}
      <div class="fb-actions">
        ${canPass
        ? ui.btn({ label: '进入下一体 · ' + U.esc(next.name), act: 'fb-advance', cls: 'primary', block: true })
        : ui.btn({ label: '进入下一体 · ' + U.esc(next.name) + '（未达门槛，已禁用）', act: 'fb-advance', disabled: true, block: true })}
        ${ui.btn({ label: '申请放行（必然被拒绝并留痕）', act: 'fb-request', cls: 'danger', block: true })}
      </div>`,
      foot: '规则：P-FB-01 未过门禁不得进入下一体；P-FB-02 门禁只认证据不认自评；P-FB-03 存在标红即冻结推进。'
    });
  }

  function allGates(state, facts, currentGateId) {
    return M.gates(state).map(({ def, result }) => {
      const isCur = def.id === currentGateId;
      return `<div class="fb-gate ${isCur ? 'cur' : ''}">
        <div class="fb-gate-hd">
          <div class="fb-gate-t">${U.esc(result.title)} ${isCur ? ui.badge('当前关卡', 'blue') : ''}</div>
          <div class="fb-gate-n">${result.passed}/${result.total} ${result.ok ? ui.badge('可过', 'green') : ui.badge('受阻', 'red')}</div>
        </div>
        ${gateRows(result)}
        <div class="fb-gate-ft">原理 ${U.esc(result.principle)} · ${U.esc(result.formulaId)}</div>
      </div>`;
    }).join('');
  }

  function historyCard(state) {
    const fb = body(state);
    const items = fb.history.slice().reverse();
    const nameOf = (id) => {
      const s = M.STAGES.find((x) => x.id === id);
      return s ? s.name : (id || '—');
    };
    return ui.card({
      title: '历史迁移记录',
      hint: 'FOURBODY.HISTORY',
      body: items.length ? `<div class="timeline">${items.map((h) => `
        <div class="fb-hist ${h.ok ? 'ok' : 'bad'}">
          <span class="fb-hist-ts">${U.esc(h.ts || '')}</span>
          <div class="fb-hist-main">
            <div class="fb-hist-t">${U.esc(nameOf(h.from))} → ${U.esc(nameOf(h.to))} ${h.ok ? ui.badge('已推进', 'green') : ui.badge('被拒绝', 'red')}</div>
            <div class="fb-hist-s">${U.esc(h.gate || '')}${h.reason ? ' · ' + U.esc(h.reason) : ''}${h.action ? ' · ' + U.esc(h.action) : ''}</div>
          </div>
        </div>`).join('')}</div>` : ui.empty('暂无迁移记录', '四体推进被拒绝时也会在此留痕（含原因）'),
      foot: '推进/申请放行都会写审计：通过写 <code>fourbody.advance</code>，拒绝写 <code>gate.reject</code>。'
    });
  }

  /* ---------------------------------------------------------------- 渲染 */
  function render(state) {
    const fb = body(state);
    const facts = M.gateFacts(state);
    const curIdx = stageIndex(fb.stage);
    const curStage = M.STAGES[curIdx];
    const next = M.STAGES[curIdx + 1] || null;
    const curGate = next ? M.gate(GATE_OF_STAGE[next.id], facts) : null;
    const rejectCount = IPM.ledger.countAction(state, 'gate.reject');
    const advanceCount = IPM.ledger.countAction(state, 'fourbody.advance');

    return `<div class="view fb-view">
      ${ui.head({
      eyebrow: '四体裂变 · GATE-1.0',
      title: '四体裂变 <em>Gate</em>',
      sub: '个人体 → 内容体 → 产品体 → 组织体：每跨一体都要过一道门；门禁只认已核证据与可复算指标（P-FB-02）。',
      tags: [
        ui.chip('当前 <b>' + U.esc(curStage.name) + '</b>', 'blue'),
        ui.chip('下一关 <b>' + U.esc(next ? next.name : '已到终点') + '</b>', next && curGate && curGate.ok ? 'green' : 'amber'),
        ui.chip('标红 <b>' + facts.reds + '</b>', facts.reds ? 'red' : 'green'),
        ui.chip('拒绝记录 <b>' + rejectCount + '</b>', rejectCount ? 'red' : '')
      ]
    })}
      ${ui.card({ title: '裂变路径', hint: '4 BODIES', flush: true, body: `<div class="fb-path-wrap">${pathHtml(state)}</div>` })}
      ${currentGateCard(state, facts, curGate, next)}
      ${ui.card({ title: '三道门禁全览', hint: 'GATE-CONTENT / GATE-PRODUCT / GATE-ORG', body: allGates(state, facts, curGate ? curGate.gateId : '') })}
      ${historyCard(state)}
      ${ui.card({
      body: `<div class="fb-kpis">
          <div class="fb-k"><b>${advanceCount}</b><span>fourbody.advance</span></div>
          <div class="fb-k"><b>${rejectCount}</b><span>gate.reject</span></div>
          <div class="fb-k"><b>${facts.completeness}%</b><span>证据充实度（P-FB-02）</span></div>
          <div class="fb-k"><b>${U.num(facts.potential)}</b><span>目标均值（P-P6-01）</span></div>
        </div>
        ${ui.hint('不可绕过', '「进入下一体」在未达门槛时是 aria-disabled（点不动）；「申请放行」点下去必然失败，并写入 <code>gate.reject</code> 审计链——这就是四体推进不能靠自评跳过的证据。', 'warn')}`
    })}
    </div>`;
  }

  /* ---------------------------------------------------------------- 动作 */
  function snapshot(state) {
    const fb = body(state);
    const curIdx = stageIndex(fb.stage);
    const next = M.STAGES[curIdx + 1] || null;
    const facts = M.gateFacts(state);
    const curGate = next ? M.gate(GATE_OF_STAGE[next.id], facts) : null;
    return { fb, curIdx, curStage: M.STAGES[curIdx], next, facts, gate: curGate, gateId: curGate ? curGate.gateId : '' };
  }

  IPM.registerView({
    id: 'fourbody',
    title: '四体裂变',
    short: '孵化',
    icon: '孵',
    group: 'dock',
    dock: 4,
    render,
    actions: {
      'fb-advance'(el, ctx) {
        const st = ctx.state;
        const s = snapshot(st);
        if (!s.next) { ctx.toast('组织体是最后一环，没有下一体', 'err'); return; }
        const reasons = [];
        if (!s.gate.ok) s.gate.blockers.forEach((b) => reasons.push(b.label + '：实际 ' + b.actual + '，要求 ' + b.need + '（' + b.principle + '）'));
        if (s.facts.reds > 0) reasons.push('存在 ' + s.facts.reds + ' 条标红 → 标红即冻结推进（P-FB-03）');
        if (reasons.length) {
          const res = ctx.patch((state2) => {
            const f2 = M.gateFacts(state2);
            const g2 = M.gate(GATE_OF_STAGE[s.next.id], f2);
            const rs = [];
            if (!g2.ok) g2.blockers.forEach((b) => rs.push(b.label + '：实际 ' + b.actual + '，要求 ' + b.need + '（' + b.principle + '）'));
            if (f2.reds > 0) rs.push('存在 ' + f2.reds + ' 条标红 → 标红即冻结推进（P-FB-03）');
            if (!rs.length) rs.push('门禁判定失败（未知原因）');
            const entry = IPM.ledger.audit(state2, {
              action: 'gate.reject', target: g2.gateId,
              detail: { kind: 'fourbody.advance', formulaId: 'GATE-1.0', from: s.curStage.id, to: s.next.id, gate: g2.gateId, reasons: rs.slice(0, 8), blockers: g2.blockers.map((b) => b.id), reds: f2.reds, decision: 'rejected' }
            });
            const fb2 = body(state2);
            fb2.history.push({ ts: U.ts(), action: 'advance', from: s.curStage.id, to: s.next.id, gate: g2.gateId, ok: false, reason: rs[0] });
            return { ok: false, reasons: rs, seq: entry.seq };
          });
          ctx.toast('进入下一体被拒绝（已写 gate.reject #' + res.seq + '）：' + res.reasons[0], 'err');
          return;
        }
        const res = ctx.patch((state2) => {
          const f2 = M.gateFacts(state2);
          const g2 = M.gate(GATE_OF_STAGE[s.next.id], f2);
          if (!g2.ok || f2.reds > 0) return { ok: false, reasons: ['门禁在提交瞬间失效（P-FB-03）'] };
          const fb2 = body(state2);
          fb2.stage = s.next.id;
          fb2.history.push({ ts: U.ts(), action: 'enter', from: s.curStage.id, to: s.next.id, gate: g2.gateId, ok: true, reason: '' });
          const entry = IPM.ledger.audit(state2, {
            action: 'fourbody.advance', target: g2.gateId,
            detail: { formulaId: 'GATE-1.0', from: s.curStage.id, to: s.next.id, gate: g2.gateId, passed: g2.passed, total: g2.total }
          });
          return { ok: true, seq: entry.seq, to: s.next.id };
        });
        if (res.ok) ctx.toast('已进入「' + (M.STAGES[stageIndex(res.to)] || {}).name + '」：门禁 ' + s.gateId + ' 通过，已写 fourbody.advance #' + res.seq, 'ok');
        else ctx.toast(res.reasons[0], 'err');
      },
      'fb-request'(el, ctx) {
        const s = snapshot(ctx.state);
        if (!s.next) { ctx.toast('组织体是最后一环，无放行可申请', 'err'); return; }
        const res = ctx.patch((state2) => {
          const f2 = M.gateFacts(state2);
          const g2 = M.gate(GATE_OF_STAGE[s.next.id], f2);
          const rs = [];
          if (!g2.ok) g2.blockers.forEach((b) => rs.push(b.label + '：实际 ' + b.actual + '，要求 ' + b.need + '（' + b.principle + '）'));
          if (f2.reds > 0) rs.push('存在 ' + f2.reds + ' 条标红 → 标红即冻结推进（P-FB-03）');
          if (!rs.length) rs.push('申请放行本身不被允许：门禁必须靠达标通过，不设人工放行（P-FB-01）');
          const entry = IPM.ledger.audit(state2, {
            action: 'gate.reject', target: g2.gateId,
            detail: { kind: 'fourbody.release', formulaId: 'GATE-1.0', from: s.curStage.id, to: s.next.id, gate: g2.gateId, reasons: rs.slice(0, 8), blockers: g2.blockers.map((b) => b.id), reds: f2.reds, decision: 'rejected' }
          });
          const fb2 = body(state2);
          fb2.history.push({ ts: U.ts(), action: 'release-request', from: s.curStage.id, to: s.next.id, gate: g2.gateId, ok: false, reason: rs[0] });
          return { ok: false, reasons: rs, seq: entry.seq };
        });
        ctx.toast('放行申请被拒绝（已写 gate.reject #' + res.seq + '）：' + res.reasons[0], 'err');
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
