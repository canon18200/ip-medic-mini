/* ============================================================================
   IP-MEDIC v2 · views/indices.js — 五个指数（性价比 / 潜力 / 成长 / 市场 / 风险）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const TONE = { value: 'blue', potential: 'green', growth: 'purple', market: 'amber', risk: 'red' };

  function spark(points, tone) {
    if (!points || !points.length) return '';
    const w = 132, h = 34, max = Math.max.apply(null, points) || 1;
    const step = w / (points.length - 1);
    const d = points.map((v, i) => (i ? 'L' : 'M') + (i * step).toFixed(1) + ' ' + (h - (v / max) * (h - 4) - 2).toFixed(1)).join(' ');
    return `<svg class="idx-spark t-${tone}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
      <path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  function card(item) {
    const tone = TONE[item.id] || 'blue';
    return `<section class="card idx-card t-${tone}">
      <div class="idx-hd">
        <div>
          <div class="idx-name">${U.esc(item.name)}</div>
          <div class="idx-en mono">${U.esc(item.en)}</div>
        </div>
        <span class="idx-level t-${tone}">${U.esc(item.level)}</span>
      </div>
      <div class="idx-score"><b>${item.score}</b><span>/100</span></div>
      ${item.trend ? spark(item.trend, tone) : ''}
      <ul class="idx-basis">
        ${item.basis.map((b) => `<li>${U.esc(b)}</li>`).join('')}
      </ul>
      <div class="idx-hint">${U.esc(item.hint)}</div>
      <div class="idx-foot">
        ${ui.btn({ label: '看依据与整改', act: 'idx-detail', data: `data-id="${item.id}"`, cls: 'ghost block' })}
      </div>
    </section>`;
  }

  function onePage(state, item, list) {
    const tone = TONE[item.id] || 'blue';
    return `<div class="view idx-one">
      <a class="btn ghost" href="#/indices">← 全部指数</a>
      <section class="card idx-card t-${tone} mt3">
        <div class="idx-hd">
          <div><div class="idx-name">${U.esc(item.name)}</div><div class="idx-en mono">${U.esc(item.en)}</div></div>
          <span class="idx-level t-${tone}">${U.esc(item.level)}</span>
        </div>
        <div class="idx-score"><b>${item.score}</b><span>/100</span></div>
        ${item.trend ? spark(item.trend, tone) : ''}
        <ul class="idx-basis">${item.basis.map((b) => `<li>${U.esc(b)}</li>`).join('')}</ul>
        <div class="idx-hint">${U.esc(item.hint)}</div>
        <div class="idx-foot">
          ${ui.btn({ label: '看完整依据', act: 'idx-detail', data: 'data-id="' + item.id + '"', cls: 'ghost block' })}
        </div>
      </section>
      <div class="grid2 idx-mini" style="margin-top:12px">
        ${list.map((x) => `<a class="idx-mini-a" href="#/indices/${x.id}"><span>${U.esc(x.name)}</span><b>${x.score}</b></a>`).join('')}
      </div>
    </div>`;
  }

  IPM.registerView({
    id: 'indices', title: '指数', short: '五指数', icon: '指',
    render(state, param) {
      const list = IPM.engine.indices.compute(state);
      const one = param ? list.find((x) => x.id === param) : null;
      if (one) return onePage(state, one, list);
      const avg = Math.round(list.reduce((a, x) => a + x.score, 0) / list.length);
      return `<div class="view">
        ${ui.head({
        eyebrow: 'IP 体检 · 指数',
        title: '五个指数看一个 IP：<em>值不值、能不能长、会不会翻车</em>',
        sub: '全部由六维、证据、素材、画布与授权状态直接推算（口径写在每张卡里，可逐条核对）；不做黑箱评分。'
      })}

        <div class="idx-summary">
          <div class="idx-sum-card">
            <div class="tiny dim">综合</div>
            <b>${avg}</b><span>/100</span>
          </div>
          <div class="idx-sum-txt">
            性价比与风险决定「现在能不能接活」，潜力与市场决定「值不值得投」，成长决定「投了会不会回本」。
            任何一项掉到「弱/低」区间，先看对应整改建议，再谈推进。
          </div>
        </div>

        <div class="grid2 idx-grid">${list.map(card).join('')}</div>

        ${ui.card({
        title: '口径与版本',
        hint: 'IDX-2.0（演示口径）',
        body: `<div class="stack tight">
            <div class="kv"><span class="k">性价比</span><span class="v">真材料投入 ÷ 成交价 × 100（II ≤ 3 加 8 分）</span></div>
            <div class="kv"><span class="k">潜力指数</span><span class="v">目标 40% + 兴趣 30% + 资源 30%，按 0–5 分换算</span></div>
            <div class="kv"><span class="k">成长指数</span><span class="v">已核证据 ×5 + 六维均值 ×45 + 三栏全勾 ×4</span></div>
            <div class="kv"><span class="k">市场指数</span><span class="v">被找次数 ×6 + 已核证据 ×4 + 画布格 ×1.5 + 授权 5</span></div>
            <div class="kv"><span class="k">风险指数</span><span class="v">标红 ×14 + 黄码 ×5 + 待核 ×3 + 作废 ×6 + 未授权 10</span></div>
            <div class="hr"></div>
            <div class="tiny dim">白色数字只说明现状，不替代判断；改分数请去「体检」，补证据请去「证据柜」。</div>
          </div>`
      })}
      </div>`;
    },
    actions: {
      'idx-detail'(el, ctx) {
        const id = ctx.data('id');
        const list = IPM.engine.indices.compute(ctx.state);
        const item = list.find((x) => x.id === id);
        if (!item) return;
        IPM.ui.sheet({
          title: item.name + ' · ' + item.score + '/100',
          body: `<div class="stack tight">
            <div class="kv"><span class="k">等级</span><span class="v">${U.esc(item.level)}</span></div>
            ${item.basis.map((b, i) => `<div class="kv"><span class="k">依据 ${i + 1}</span><span class="v">${U.esc(b)}</span></div>`).join('')}
            <div class="hint-box"><span class="k">怎么改</span><span>${U.esc(item.hint)}</span></div>
          </div>`
        });
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
