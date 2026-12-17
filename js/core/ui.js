/* ============================================================================
   IP-MEDIC v2 · core/ui.js — 组件渲染助手（返回 HTML 字符串）+ 浮层/toast
   约定：所有按钮/输入使用 data-act="动作名"；动作在视图里注册 actions/inputs/changes
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;
  const esc = U.esc;

  const TONE = { red: 'red', amber: 'amber', green: 'green', blue: 'blue', ink: 'ink' };
  const statusTone = (s) => (s === 'red' || s === '退回' || s === '标红' ? 'red'
    : s === 'amber' || s === '观察' || s === '黄码' ? 'amber'
      : s === 'green' || s === '通过' ? 'green' : '');

  /* ---------------------------------------------------------------- 排版块
     板块标题：左侧带一个图标（emoji，全站同一套）；右侧只放数据（计数 / 编号），
     不放解释性文字（解释性文案一律不留，详见 metaOf）。 */

  /* 标题图标：按关键词取一个 emoji */
  const TITLE_ICON = [
    [/证据输入/, '✍️'], [/证据柜/, '🗄️'], [/证据链|哈希链|链完整/, '🔗'],
    [/代表作/, '⭐'], [/证据/, '📦'],
    [/材料库/, '📦'], [/材料/, '📦'], [/上传/, '📤'],
    [/空间|存储|配额/, '💾'], [/计费|成本/, '💰'],
    [/雷达/, '📊'], [/测量表/, '📋'], [/六维|维度/, '🧭'], [/体检/, '🩺'],
    [/档案/, '🗂️'], [/五问/, '❓'], [/基本信息/, '👤'],
    [/作品/, '🎨'], [/社区/, '🌐'], [/创作|工坊|AIGC/, '🎬'],
    [/拆解/, '🔍'], [/陷阱/, '🚧'], [/规划/, '🗓️'],
    [/指数/, '📈'], [/案例/, '🧮'], [/画布/, '🎛️'],
    [/流程/, '🧭'], [/四体|裂变|门禁/, '🧬'], [/失败/, '⚠️'],
    [/原理|判据/, '📖'], [/审计|账本|追溯|流水/, '🧾'], [/设置/, '⚙️'],
    [/协作|组队|队伍|征集/, '🤝'], [/任务/, '📋'], [/生成/, '✨'], [/工具/, '🧰'],
    [/历史|记录/, '🕘'], [/快捷入口/, '⚡'], [/判定|口径|规则/, '📏'],
    [/时间线/, '🕒'], [/版本/, '🏷️'], [/填写|表单/, '📝'], [/参考/, '📚'],
    [/作废/, '🗑️'], [/更正/, '✏️'], [/兴趣/, '✨'], [/技能/, '🛠️'],
    [/人格/, '🧠'], [/资源/, '🧩'], [/目标/, '🎯'], [/形象/, '🖼️'],
    [/行为/, '🏃'], [/数据/, '🗃️'], [/移动端|小程序/, '📱'], [/模块/, '🧱'],
    [/关于/, 'ℹ️'], [/组织/, '🏢'], [/标签/, '🏷️'], [/安全/, '🔐']
  ];
  function titleIcon(title) {
    const s = String(title == null ? '' : title).replace(/<[^>]*>/g, ' ');
    for (let i = 0; i < TITLE_ICON.length; i++) {
      if (TITLE_ICON[i][0].test(s)) return TITLE_ICON[i][1];
    }
    return '✨';
  }
  const titleIc = (t) => `<span class="hd-ic" aria-hidden="true">${titleIcon(t)}</span>`;

  /* 标题右侧：只保留数据（计数 / 编号 / 短状态），解释性文字一律不留 */
  const HINT_DROP = ['角色需求可增删', '三条颜色语义', '底部 4 个标签页 · 板块栏切换', '单价 / 单日配额见卡片', '通过 · 有方向有证据'];
  const HINT_PROSE = /按|见|取|排序|说明|点击|可以|不要|建议|请|切换|填写|可增删|用于|用来|便于/;
  function metaOf(o) {
    o = o || {};
    if (o.meta != null && o.meta !== '') return o.meta;
    const h = o.hint == null ? '' : String(o.hint).trim();
    if (!h) return '';
    if (HINT_DROP.indexOf(h) >= 0) return '';
    if (/[，。；、！？]/.test(h)) return '';
    if (HINT_PROSE.test(h)) return '';
    if (/\d/.test(h)) return h;
    if (/^[A-Za-z0-9 ·.\-_/]+$/.test(h)) return h;
    if (h.length <= 6) return h;
    return '';
  }

  function head(o) {
    o = o || {};
    return `<div class="head">
      ${o.eyebrow ? `<div class="eyebrow"><i></i>${esc(o.eyebrow)}</div>` : ''}
      <div class="head-row">
        <div class="grow">
          ${o.title ? `<h1 class="h1">${titleIc(o.title)}${o.title}</h1>` : ''}
          ${o.sub ? `<p class="lede mt1">${o.sub}</p>` : ''}
        </div>
        ${o.right ? `<div class="right">${o.right}</div>` : ''}
      </div>
      ${o.tags ? `<div class="tags">${o.tags}</div>` : ''}
    </div>`;
  }

  function card(o) {
    o = o || {};
    const tone = o.tone ? ' tone-' + o.tone : '';
    const meta = metaOf(o);
    return `<section class="card${o.ink ? ' ink' : ''}${tone}${o.cls ? ' ' + o.cls : ''}"${o.id ? ` id="${esc(o.id)}"` : ''}>
      ${o.title || meta ? `<div class="card-hd"><h3>${o.title ? titleIc(o.title) + o.title : ''}</h3>${meta ? `<span class="hint">${meta}</span>` : ''}</div>` : ''}
      ${o.body != null ? `<div class="card-bd${o.flush ? ' flush' : ''}${o.tight ? ' tight' : ''}">${o.body}</div>` : ''}
      ${o.foot ? `<div class="card-ft">${o.foot}</div>` : ''}
    </section>`;
  }

  const chip = (text, tone) => `<span class="chip${tone ? ' ' + tone : ''}">${text}</span>`;
  const badge = (text, tone) => `<span class="badge${tone ? ' ' + tone : ''}">${esc(text)}</span>`;
  const tag = (text, tone) => `<span class="tag${tone ? ' ' + tone : ''}">${esc(text)}</span>`;
  const dot = (tone) => `<span class="dot${tone ? ' ' + tone : ''}"></span>`;

  function kpi(o) {
    return `<div class="kpi${o.tone ? ' ' + o.tone : ''}">
      <div class="l">${esc(o.label || '')}</div>
      <div class="n">${o.value}${o.unit ? `<small>${esc(o.unit)}</small>` : ''}</div>
      ${o.sub ? `<div class="tiny dim">${esc(o.sub)}</div>` : ''}
    </div>`;
  }
  function stat(o) {
    return `<div class="stat"><div class="sl2">${esc(o.label || '')}</div><div class="sn2" style="${o.tone ? 'color:var(--' + o.tone + ')' : ''}">${o.value}</div></div>`;
  }

  function meter(o) {
    const pctv = o.max ? U.clamp((Number(o.value) / o.max) * 100, 0, 100) : U.clamp(Number(o.value), 0, 100);
    return `<div class="meter">
      <div class="meter-top"><span>${esc(o.label || '')}</span><b>${o.display != null ? o.display : o.value + (o.max ? ' / ' + o.max : '')}</b></div>
      <div class="bar ${o.tone || ''}${o.thin ? ' thin' : ''}"><i style="width:${pctv}%"></i></div>
    </div>`;
  }

  function bars(items, opts) {
    opts = opts || {};
    return (items || []).map((it) => {
      const max = it.max || opts.max || 5;
      const p = U.clamp((Number(it.value) / max) * 100, 0, 100);
      return `<div class="bar-line">
        <span class="lb" title="${esc(it.label)}">${esc(it.label)}</span>
        <span class="track"><i class="${it.hi ? 'hi' : ''}" style="width:${p}%"></i>${it.mark ? `<u style="left:${U.clamp((it.mark / max) * 100, 0, 100)}%"></u>` : ''}</span>
        <span class="v">${it.display != null ? it.display : U.num(it.value)}</span>
      </div>`;
    }).join('');
  }

  /* 六维雷达三条线（全站统一 · 2026-12-17 焕新橙）：橙=有效性 / 蓝=数量 / 红=质量 */
  const RADAR_SERIES = [
    { key: 'validity', label: '有效性', color: '#F37021' },
    { key: 'quantity', label: '数量', color: '#1677C4' },
    { key: 'quality', label: '质量', color: '#C1372F' }
  ];

  function radar(items, size, opts) {
    opts = opts || {};
    size = size || 250;
    /* 三条线模式：每个维度都带 validity / quantity / quality 三个 0–100 的值 */
    const tri = items.length > 0 && items.every((it) => it && it.validity != null && it.quantity != null && it.quality != null);
    const cx = size / 2, cy = size / 2, R = size * (tri ? 0.27 : 0.31);
    const n = Math.max(items.length, 3);
    const pt = (i, r) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    const ring = (f) => items.map((_, i) => pt(i, R * f).map((v) => v.toFixed(1)).join(',')).join(' ');
    const rings = [0.25, 0.5, 0.75, 1].map((f, i) => `<polygon class="ring${i === 3 ? '' : ' dash'}" points="${ring(f)}"/>`).join('');
    const axes = items.map((_, i) => { const [x, y] = pt(i, R); return `<line class="axis" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join('');
    const labels = items.map((it, i) => {
      const [lx, ly] = pt(i, R + (tri ? 21 : 18));
      const anchor = Math.abs(lx - cx) < 6 ? 'middle' : (lx > cx ? 'start' : 'end');
      const g = `<text class="lbl" x="${lx.toFixed(1)}" y="${(ly + 2).toFixed(1)}" text-anchor="${anchor}">${esc(it.label)}</text>`
        + (tri
          /* 三个分数直接写在概念旁边：蓝=有效性 / 绿=数量 / 红=质量，只显示数字 */
          ? `<text class="vals" x="${lx.toFixed(1)}" y="${(ly + 14).toFixed(1)}" text-anchor="${anchor}">${RADAR_SERIES.map((s, k) => {
            const v = Math.round(Number(it[s.key]) || 0);
            return `<tspan class="v-${s.key}" fill="${s.color}"${k ? ' dx="5"' : ''}>${v}</tspan>`;
          }).join('')}</text>`
          : `<text class="val" x="${lx.toFixed(1)}" y="${(ly + 13).toFixed(1)}" text-anchor="${anchor}">${it.display != null ? esc(it.display) : Math.round(it.value)}</text>`);
      return it.link ? `<a class="radar-link" href="${esc(it.link)}" aria-label="${esc(it.label)}">${g}</a>` : g;
    }).join('');

    if (tri) {
      const lines = RADAR_SERIES.map((s) => {
        const pts = items.map((it, i) => pt(i, (U.clamp(Number(it[s.key]) || 0, 0, 100) / 100) * R));
        return { s, pts, poly: pts.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ') };
      });
      const polys = lines.map((l) => `<polygon class="s-line s-${l.s.key}" points="${l.poly}" stroke="${l.s.color}" fill="${l.s.color}"/>`).join('');
      const dots = items.map((it, i) => {
        const inner = lines.map((l) => {
          const [x, y] = l.pts[i];
          const v = Math.round(Number(it[l.s.key]) || 0);
          return `<circle class="pt s-${l.s.key}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${l.s.color}"><title>${esc(it.label + ' · ' + l.s.label + ' ' + v)}</title></circle>`;
        }).join('');
        return it.link ? `<a class="radar-link" href="${esc(it.link)}" aria-label="${esc(it.label)}">${inner}</a>` : inner;
      }).join('');
      return `<svg class="chart radar" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(opts.label || '雷达图')}">${rings}${axes}${polys}${dots}${labels}</svg>`;
    }

    const area = items.map((it, i) => pt(i, (U.clamp(it.value, 0, 100) / 100) * R).map((v) => v.toFixed(1)).join(',')).join(' ');
    const marker = (it, x, y) => {
      const col = it.tone === 'red' ? '#e5484d' : it.tone === 'amber' ? '#f59e0b' : it.tone === 'green' ? '#16a34a' : '#2b64a5';
      const r = Number(it.radius) || 3.4;
      const tip = it.tip ? `<title>${esc(it.tip)}</title>` : '';
      const star = (points, outer, inner) => Array.from({ length: points * 2 }, (_, k) => {
        const a = -Math.PI / 2 + (k * Math.PI) / points;
        const rr = k % 2 ? inner : outer;
        return (x + Math.cos(a) * rr).toFixed(1) + ',' + (y + Math.sin(a) * rr).toFixed(1);
      }).join(' ');
      if (it.marker === 'square') {
        const h = r * 0.92;
        return `<rect class="pt" x="${(x - h).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${(h * 2).toFixed(1)}" height="${(h * 2).toFixed(1)}" rx="1" fill="${col}">${tip}</rect>`;
      }
      if (it.marker === 'triangle') {
        const p2 = `${x.toFixed(1)},${(y - r * 1.15).toFixed(1)} ${(x + r * 1.1).toFixed(1)},${(y + r * 0.85).toFixed(1)} ${(x - r * 1.1).toFixed(1)},${(y + r * 0.85).toFixed(1)}`;
        return `<polygon class="pt" points="${p2}" fill="${col}">${tip}</polygon>`;
      }
      if (it.marker === 'star5' || it.marker === 'star6') {
        const pts = star(it.marker === 'star6' ? 6 : 5, r * 1.35, r * 0.62);
        return `<polygon class="pt" points="${pts}" fill="${col}">${tip}</polygon>`;
      }
      return `<circle class="pt" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}">${tip}</circle>`;
    };
    const dots = items.map((it, i) => {
      const [x, y] = pt(i, (U.clamp(it.value, 0, 100) / 100) * R);
      const c = marker(it, x, y);
      return it.link ? `<a class="radar-link" href="${esc(it.link)}" aria-label="${esc(it.label)}">${c}</a>` : c;
    }).join('');
    return `<svg class="chart radar" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(opts.label || '雷达图')}">${rings}${axes}<polygon class="area" points="${area}"/>${dots}${labels}</svg>`;
  }


  /* 雷达图例：只留「线 + 名称」，不写任何解释性文字（全站同一套） */
  function radarRules() {
    const row = (s) => `<div class="rr-row"><span class="rr-line ${s.key}"></span><b class="rr-lb">${esc(s.label)}</b></div>`;
    return `<aside class="radar-rules" aria-label="雷达图图例">${RADAR_SERIES.map(row).join('')}</aside>`;
  }

  function donut(o) {
    const size = o.size || 120, r = size * 0.36, c = size / 2;
    const p = U.clamp(Number(o.value) || 0, 0, 1);
    const circ = 2 * Math.PI * r;
    const col = o.tone === 'red' ? '#e5484d' : o.tone === 'amber' ? '#f59e0b' : o.tone === 'green' ? '#16a34a' : '#2b64a5';
    return `<svg class="chart" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(o.label || '')}">
      <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="rgba(15,23,42,.08)" stroke-width="7"/>
      <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round"
        stroke-dasharray="${(circ * p).toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 ${c} ${c})"/>
      <text x="${c}" y="${c + 3}" text-anchor="middle" style="font-family:var(--serif);font-size:${size * 0.19}px;fill:var(--text)">${o.display != null ? esc(o.display) : Math.round(p * 100) + '%'}</text>
      ${o.caption ? `<text x="${c}" y="${c + 16}" text-anchor="middle" style="font-size:8px;fill:var(--muted-2);letter-spacing:.08em">${esc(o.caption)}</text>` : ''}
    </svg>`;
  }

  const kv = (rows) => `<div>${(rows || []).map((r) => `<div class="kv"><span class="k">${esc(r.k)}</span><span class="v">${r.v}</span></div>`).join('')}</div>`;

  const empty = (text, hint) => `<div class="empty"><b>${esc(text || '暂无数据')}</b>${hint ? esc(hint) : ''}</div>`;
  const hint = (label, text, kind) => `<div class="hint-box${kind ? ' ' + kind : ''}"><span class="k">${esc(label)}</span><span>${text}</span></div>`;

  function field(o) {
    return `<label class="field">
      ${o.label ? `<span class="label">${o.label}${o.required ? ' <b>必填</b>' : ''}</span>` : ''}
      ${o.input || ''}
      ${o.help ? `<span class="help${o.helpKind ? ' ' + o.helpKind : ''}">${o.help}</span>` : ''}
    </label>`;
  }
  function input(o) {
    const attrs = Object.entries(o.attrs || {}).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
    return `<input class="input" data-act="${esc(o.act || '')}" ${o.data || ''} type="${esc(o.type || 'text')}"
      value="${esc(o.value == null ? '' : o.value)}" placeholder="${esc(o.placeholder || '')}"
      ${o.min != null ? `min="${esc(o.min)}"` : ''} ${o.max != null ? `max="${esc(o.max)}"` : ''} ${o.step != null ? `step="${esc(o.step)}"` : ''} ${attrs}>`;
  }
  function textarea(o) {
    return `<textarea class="textarea" data-act="${esc(o.act || '')}" ${o.data || ''} rows="${o.rows || 4}"
      placeholder="${esc(o.placeholder || '')}">${esc(o.value == null ? '' : o.value)}</textarea>`;
  }
  function select(o) {
    return `<select class="select" data-act="${esc(o.act || '')}" ${o.data || ''}>
      ${(o.options || []).map((x) => {
      const v = typeof x === 'string' ? x : x.value;
      const t = typeof x === 'string' ? x : x.label;
      return `<option value="${esc(v)}"${String(v) === String(o.value) ? ' selected' : ''}>${esc(t)}</option>`;
    }).join('')}
    </select>`;
  }
  function range(o) {
    const attrs = Object.entries(o.data ? {} : {}).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
    return `<div class="range-row">
      <div class="rl">
        <span class="nm">${esc(o.label || '')}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>
        <span class="vv" ${o.live ? `data-live="${esc(o.live)}"` : ''}>${o.display != null ? o.display : U.num(o.value)}${o.unit ? `<small>${esc(o.unit)}</small>` : ''}</span>
      </div>
      <input class="range" type="range" data-act="${esc(o.act || 'slider')}" ${o.data || ''}
        min="${o.min == null ? 1 : o.min}" max="${o.max == null ? 5 : o.max}" step="${o.step == null ? 0.1 : o.step}"
        value="${esc(o.value == null ? 0 : o.value)}" ${attrs} aria-label="${esc(o.label || '')}">
    </div>`;
  }
  function btn(o) {
    return `<button class="btn${o.cls ? ' ' + o.cls : ''}${o.block ? ' block' : ''}${o.disabled ? ' is-disabled' : ''}"
      data-act="${esc(o.act || '')}" ${o.data || ''}${o.disabled ? ' aria-disabled="true"' : ''}>${o.label}</button>`;
  }
  const btnRow = (btns) => `<div class="btn-row">${btns.join('')}</div>`;

  /* 标红追溯链：触发规则 → 原理 ID → 证据缺口 → 整改动作 → 复核记录 */
  function trace(alert, opts) {
    opts = opts || {};
    const p = IPM.data.principleById(alert.principle) || {};
    const tone = alert.severity === 'red' ? '' : ' amber';
    return `<div class="trace${tone}">
      <div class="lk"><span class="kk">触发规则</span><span class="vv">${esc(alert.title)}</span></div>
      <div class="lk"><span class="kk">原理 ID</span><span class="vv"><code>${esc(alert.principle)}</code> ${esc(p.title || '')}${p.layer ? ` · ${esc(p.layer)}` : ''}</span></div>
      <div class="lk"><span class="kk">证据缺口</span><span class="vv">${esc(alert.gap)}</span></div>
      <div class="lk"><span class="kk">整改动作</span><span class="vv">${esc(alert.fix)}</span></div>
      <div class="lk"><span class="kk">复核记录</span><span class="vv">${esc(opts.review || '待复核 · 采集人 ≠ 被评人')}</span></div>
    </div>`;
  }

  function steps(items) {
    return `<div class="steps">${(items || []).map((s) => `
      <div class="step ${s.state || ''}">
        <span class="sn">${esc(s.no)}</span>
        <div>
          <div class="st">${esc(s.title)}${s.badge ? ' ' + s.badge : ''}</div>
          ${s.desc ? `<div class="sd">${s.desc}</div>` : ''}
        </div>
      </div>`).join('')}</div>`;
  }

  /* --------------------------------------------------------------- 浮层 */
  function toast(msg, kind) {
    if (typeof document === 'undefined') return;
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast on' + (kind ? ' ' + kind : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 2600);
  }

  let sheetOpen = null;
  function sheet(o) {
    if (typeof document === 'undefined') return null;
    closeSheet(true);
    o = o || {};
    const root = document.getElementById('sheetRoot');
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="backdrop on" data-act="__close-sheet"></div>
      <div class="sheet on" role="dialog" aria-modal="true" aria-label="${esc(o.title || '面板')}">
        <div class="sheet-grip"></div>
        <div class="sheet-hd">
          <h3>${titleIc(o.title || '')}${esc(o.title || '')}</h3>
          <button class="btn icon" data-act="__close-sheet" aria-label="关闭">✕</button>
        </div>
        <div class="sheet-bd">${o.body || ''}</div>
        ${o.foot ? `<div class="sheet-ft">${o.foot}</div>` : ''}
      </div>`;
    root.appendChild(wrap);
    sheetOpen = wrap;
    if (typeof o.onMount === 'function') o.onMount(wrap);
    return wrap;
  }
  function closeSheet(silent) {
    if (typeof document === 'undefined' || !sheetOpen) return;
    const el = sheetOpen;
    sheetOpen = null;
    if (silent) { el.remove(); return; }
    el.querySelectorAll('.sheet,.backdrop').forEach((n) => n.classList.remove('on'));
    setTimeout(() => el.remove(), 220);
  }
  function confirm(o) {
    return new Promise((resolve) => {
      sheet({
        title: o.title || '请确认',
        body: `<p class="lede">${esc(o.text || '')}</p>${o.hint ? hint('提示', o.hint, 'warn') : ''}`,
        foot: `${btn({ label: o.cancelText || '取消', act: '__confirm-cancel', cls: 'ghost' })}
               ${btn({ label: o.okText || '确认', act: '__confirm-ok', cls: o.danger ? 'danger' : 'primary' })}`,
        onMount(wrap) {
          wrap.addEventListener('click', (e) => {
            const a = e.target.closest('[data-act]');
            if (!a) return;
            const act = a.getAttribute('data-act');
            if (act === '__confirm-ok') { closeSheet(); resolve(true); }
            if (act === '__confirm-cancel' || act === '__close-sheet') { closeSheet(); resolve(false); }
          });
        }
      });
    });
  }

  function download(filename, text, mime) {
    if (typeof document === 'undefined') return null;
    const blob = new Blob([text], { type: (mime || 'application/json') + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return filename;
  }

  const ICO = {
    overview: '总', dims: '检', evidence: '证', fourbody: '孵', studio: '创',
    decompose: '拆', index: '指', canvas: '布', workflow: '周', failure: '败',
    materials: '材', storage: '储', collab: '协', principles: '理', audit: '审', settings: '设'
  };

  /* 底部标签栏图标（2026-12-17：改 Remix Icon · Fill 面性填充，与附件设计系统同系列；颜色由 currentColor 继承） */
  const ICONS = {
    ip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 3C19.5376 3 22 5.5 22 9C22 16 14.5 20 12 21.5C10.0224 20.3135 4.91625 17.5626 2.8685 13L7.56619 13L8.5 11.4437L11.5 16.4437L13.5662 13H17V11H12.4338L11.5 12.5563L8.5 7.55635L6.43381 11L2.21024 10.9999C2.07418 10.3626 2 9.69615 2 9C2 5.5 4.5 3 7.5 3C9.35997 3 11 4 12 5C13 4 14.64 3 16.5 3Z"/></svg>',
    db: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13H21V21.0025C21 21.5534 20.5551 22 20.0066 22H3.9934C3.44476 22 3 21.5537 3 21.0025V13ZM3 2.99754C3 2.44662 3.44495 2 3.9934 2H20.0066C20.5552 2 21 2.44631 21 2.99754V11H3V2.99754ZM9 5V7H15V5H9ZM9 16V18H15V16H9Z"/></svg>',
    me: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3.9934C2 3.44476 2.45531 3 2.9918 3H21.0082C21.556 3 22 3.44495 22 3.9934V20.0066C22 20.5552 21.5447 21 21.0082 21H2.9918C2.44405 21 2 20.5551 2 20.0066V3.9934ZM6 15V17H18V15H6ZM6 7V13H12V7H6ZM14 7V9H18V7H14ZM14 11V13H18V11H14ZM8 9H10V11H8V9Z"/></svg>',
    col: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.29117 20.8242L2 22L3.17581 16.7088C2.42544 15.3056 2 13.7025 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22C10.2975 22 8.6944 21.5746 7.29117 20.8242Z"/></svg>',
  create: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.1 5.1 5.1 2.1-5.1 2.1L12 17.6l-2.1-5.1L4.8 10.4l5.1-2.1z"/><path d="M18.4 16.2l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9z"/></svg>'
  };

  IPM.ui = {
    esc, TONE, statusTone, head, card, panel: card, chip, badge, tag, dot, kpi, stat,
    meter, bars, radar, radarRules, radarSeries: RADAR_SERIES, donut, kv, empty, hint, field, input, textarea, select, range, btn, btnRow,
    trace, steps, toast, sheet, closeSheet, confirm, download, ICO, ICONS, titleIcon, titleIc, metaOf
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
