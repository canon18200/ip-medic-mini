/* ============================================================================
   IP-MEDIC v2 · views/principles.js — 原理库与标红追溯（Lead）
   验收第二件事：每一条标红都能追到原理 ID
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const MODULES = [
    { id: 'all', name: '全部' },
    { id: 'sixdim', name: '六维检测' },
    { id: 'dc', name: '拆解器' },
    { id: 'idx', name: '白痴指数' },
    { id: 'cv', name: 'IPC 画布' },
    { id: 'fb', name: '四体门禁' },
    { id: 'wf', name: '六周流程' },
    { id: 'fl', name: '失败报告' },
    { id: 'ev', name: '证据柜' },
    { id: 'ai', name: 'AI 网关' },
    { id: 'mt', name: '材料库' },
    { id: 'st', name: '空间' },
    { id: 'cb', name: '协作' },
    { id: 'pr', name: '合规' }
  ];

  function alertsSection(state) {
    const six = IPM.engine.sixdim.analyzeAll(state);
    const all = six.reds.concat(six.ambers);
    if (!all.length) return ui.hint('通过', '当前六维无标红与黄码。', 'ok');
    return `<div class="stack">${all.map((x) => `
      <div class="rule-card" style="padding-left:0;padding-right:0">
        <div class="rt">
          <span class="t"><a href="#/dim/${x.dim}" style="color:inherit">${U.esc(x.dimName)}</a> · ${U.esc(x.title)}</span>
          <span class="code ${x.severity === 'red' ? '' : 'amber'}">${x.severity === 'red' ? '标红' : '黄码'} · ${U.esc(x.principle)}</span>
        </div>
        ${ui.trace(x)}
      </div>`).join('')}</div>`;
  }

  function principleCard(p) {
    return `<div class="pr-card">
      <div class="between">
        <span class="mono tiny" style="color:var(--blue);letter-spacing:.06em">${U.esc(p.id)}</span>
        <span class="tiny dim">${U.esc(p.layer)}</span>
      </div>
      <div class="pr-t">${U.esc(p.title)}</div>
      <div class="pr-d">${U.esc(p.text)}</div>
      <div class="pr-c"><b>反例</b>${U.esc(p.counter)}</div>
      <div class="pill-row" style="margin-top:4px">${(p.modules || []).map((m) => `<span class="tag">${U.esc(m)}</span>`).join('')}</div>
    </div>`;
  }

  function view(state) {
    const filter = (state.ui.filter && state.ui.filter.principles) || 'all';
    const list = IPM.data.PRINCIPLES.filter((p) => filter === 'all' || (p.modules || []).includes(filter));
    const six = IPM.engine.sixdim.analyzeAll(state);
    const ledger = state.ledger || [];

    return `<div class="view">
      ${ui.head({
      eyebrow: '判据与原理 · RULE LIBRARY',
      title: '每一条标红<br><em>都能追到原理</em>',
      sub: '原理库维护判据、适用条件与反例。标红项必须展示：触发规则 → 原理 ID → 证据缺口 → 整改动作 → 复核记录。',
      tags: [ui.chip(`原理 <b>${IPM.data.PRINCIPLES.length}</b> 条`), ui.chip(`标红 <b>${six.reds.length}</b>`, six.reds.length ? 'red' : 'green'), ui.chip(`黄码 <b>${six.ambers.length}</b>`, six.ambers.length ? 'amber' : 'green')]
    })}

      ${ui.card({ title: '当前标红 / 黄码 · 五段追溯', hint: `${six.reds.length + six.ambers.length} 条`, body: alertsSection(state) })}

      ${ui.card({
      title: '原理库',
      hint: 'P-ID · 判据 · 反例',
      body: `<div class="pill-row" style="margin-bottom:10px">
          ${MODULES.map((m) => `<span class="chip ${filter === m.id ? 'ink' : ''}" data-act="filter" data-id="${m.id}">${m.name}</span>`).join('')}
        </div>
        <div class="tiny dim">当前筛选：${U.esc((MODULES.find((m) => m.id === filter) || {}).name || '全部')} · ${list.length} 条</div>
        <div class="stack mt2">${list.map(principleCard).join('')}</div>`
    })}

      ${ui.card({
      title: '判定与退回',
      hint: '流程引擎强管控',
      body: `<div class="legend">
          <div class="item"><div class="k">PASS / 通过</div><div class="t"><b>零标红 · 零黄码</b><br>六维证据齐全，可进入 IPC 画布绑定。</div></div>
          <div class="item amber"><div class="k">WATCH / 观察</div><div class="t"><b>存在黄码或采信未完成</b><br>可推进但需下一轮补齐，结论标注「观察」。</div></div>
          <div class="item red"><div class="k">RETURN / 退回</div><div class="t"><b>存在标红</b><br>引擎记录触发条件、整改任务、责任人、再次提交时间，不得人工跳过。</div></div>
        </div>
        <div class="mt3">${ui.hint('执行证据', `审计链已记录 <b>${ledger.filter((e) => /reject|return|block/.test(e.action)).length}</b> 次越权/跳步拦截、<b>${ledger.filter((e) => e.action === 'evidence.create').length}</b> 次证据入柜、<b>${ledger.filter((e) => e.action === 'evidence.void').length}</b> 次作废追加。`, 'ok')}</div>`
    })}

      ${ui.card({
      title: 'AI 调用审计',
      hint: (state.aiLog || []).length + ' 条',
      body: (state.aiLog || []).length ? `<div class="stack tight">${(state.aiLog || []).slice(-8).reverse().map((l) => `
          <div class="li">
            <div class="grow"><div class="li-t">${U.esc(l.prompt)}</div><div class="li-s">${U.esc(l.ts)} · ${U.esc(l.dim)}</div></div>
            ${ui.badge(l.blocked ? '拦截' : '通过', l.blocked ? 'red' : 'green')}
          </div>`).join('')}</div>` : ui.empty('暂无 AI 调用记录')
    })}
    </div>`;
  }

  IPM.registerView({
    id: 'principles', title: '原理库 · 判据', short: '判据', icon: '理', group: 'more', moreGroup: '判据与留痕',
    render: (state) => view(state),
    actions: {
      filter(el, ctx) {
        ctx.state.ui.filter = ctx.state.ui.filter || {};
        ctx.state.ui.filter.principles = ctx.data('id');
        IPM.store.save();
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
