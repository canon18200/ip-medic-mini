/* ============================================================================
   IP-MEDIC v3 · views/logic.js — 六层底账（2026-12-26）
   先补底层逻辑，再往上修：
     1 底层逻辑层 → 2 思维架构层 → 3 核心概念层 → 4 颗粒解构层 → 5 组织结构层 → 6 驱动层
   诊断从下往上：遇到第一处空缺就停，只解锁这一层，其余层置灰。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const LAYERS = [
    { id: 'foundation', n: 1, name: '底层逻辑层', sub: '最小事实单位清单 · 硬边界与惯例 · 单位对比' },
    { id: 'thinking', n: 2, name: '思维架构层', sub: '因果链卡 · 证伪条件 · 功能追溯' },
    { id: 'concept', n: 3, name: '核心概念层', sub: '核心理念 · 不做什么 · 核心词重定义' },
    { id: 'decompose', n: 4, name: '颗粒解构层', sub: '核心价值 · 核心功能 · 边界来源' },
    { id: 'organization', n: 5, name: '组织结构层', sub: '责任人 · 确认点 · 交接单' },
    { id: 'driver', n: 6, name: '驱动层', sub: '空 / 假 / 满 三态判定 · 反例测试 · 回头补层登记' }
  ];
  const LAYER_BY = {};
  LAYERS.forEach((l) => { LAYER_BY[l.id] = l; });

  const FIELD_LABEL = {
    foundation: { units: '最小事实单位清单', boundaries: '硬边界与惯例', oldUnits: '业务现有的单位', newUnits: '改革后的单位' },
    thinking: { oldDo: '旧链 · 做了什么', oldGet: '旧链 · 得到什么', newDo: '新链 · 做了什么', newGet: '新链 · 得到什么', overturned: '推翻了哪条惯例', falsify: '证伪条件', features: '功能追溯' },
    concept: { idea: '核心理念', noDo: '不做什么清单', words: '核心词重定义' },
    decompose: { functions: '核心功能表', values: '核心价值表', edges: '边界来源' },
    organization: { tasks: '责任人 / 确认点', handoffs: '交接单' },
    driver: {}
  };

  const ST_LABEL = { empty: '空', false: '假', full: '满' };
  const SRC = { nature: '自然规律', human: '人的规律', system: '制度边界' };
  const srcName = (s) => SRC[s] || '';

  /* ------------------------------------------------------------ 数据模型 */
  function blankLayers() {
    return {
      foundation: { units: '', boundaries: [{ text: '', source: '' }], oldUnits: '', newUnits: '', unknown: {} },
      thinking: { oldDo: '', oldGet: '', newDo: '', newGet: '', overturned: '', falsify: '', features: [], unknown: {} },
      concept: { idea: '', noDo: '', words: [], unknown: {} },
      decompose: { functions: '', values: [], edges: [], unknown: {} },
      organization: { tasks: [], handoffs: [], unknown: {} },
      driver: { unknown: {} }
    };
  }

  function ensure(state) {
    state.logic = state.logic || {};
    const g = state.logic;
    if (!g.layers) g.layers = blankLayers();
    if (!g.pass) g.pass = {};
    if (!Array.isArray(g.backfills)) g.backfills = [];
    if (g.backfill === undefined) g.backfill = null;
    if (!g.diag) g.diag = { started: false };
    if (g.counterexample === undefined) g.counterexample = null;
    return g;
  }

  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const tx = (v) => String(v == null ? '' : v).trim();
  const someRow = (arr, keys) => (arr || []).some((r) => r && keys.some((k) => tx(r[k])));

  /* 本层是否完全没动过（空 = 没做） */
  function isBlank(id, d) {
    if (!d) return true;
    if (id === 'foundation') {
      return !tx(d.units) && !lines(d.oldUnits).length && !lines(d.newUnits).length
        && !someRow(d.boundaries, ['text', 'source']) && !Object.values(d.unknown || {}).some(Boolean);
    }
    if (id === 'thinking') {
      return !tx(d.oldDo) && !tx(d.oldGet) && !tx(d.newDo) && !tx(d.newGet) && !tx(d.overturned) && !tx(d.falsify)
        && !someRow(d.features, ['name', 'unit', 'stage']) && !Object.values(d.unknown || {}).some(Boolean);
    }
    if (id === 'concept') {
      return !tx(d.idea) && !tx(d.noDo) && !someRow(d.words, ['word', 'oldDef', 'newDef', 'diff'])
        && !Object.values(d.unknown || {}).some(Boolean);
    }
    if (id === 'decompose') {
      return !tx(d.functions) && !someRow(d.values, ['name', 'funcs']) && !someRow(d.edges, ['name', 'refs'])
        && !Object.values(d.unknown || {}).some(Boolean);
    }
    if (id === 'organization') {
      return !someRow(d.tasks, ['name', 'owner', 'checkpoint']) && !someRow(d.handoffs, ['to', 'missing', 'next', 'confirm'])
        && !Object.values(d.unknown || {}).some(Boolean);
    }
    return true;
  }

  /* 逐层校验：return { missing:[], errors:[] }，missing 可被「不知道」豁免 */
  function judge(id, g) {
    const d = g.layers[id] || {};
    const unk = d.unknown || {};
    const missing = [], errors = [];
    const need = (key, label, ok) => { if (!ok && !unk[key]) missing.push(label); };

    if (id === 'foundation') {
      const u = lines(d.units);
      need('units', '最小事实单位清单', u.length > 0);
      need('boundaries', '硬边界与惯例', someRow(d.boundaries, ['text']));
      need('oldUnits', '业务现有的单位', lines(d.oldUnits).length > 0);
      need('newUnits', '改革后的单位', lines(d.newUnits).length > 0);
      (d.boundaries || []).forEach((r) => {
        if (tx(r.source) && !SRC[r.source]) errors.push('来源只可选：自然规律 / 人的规律 / 制度边界');
      });
    } else if (id === 'thinking') {
      need('oldDo', '旧链 · 做了什么', tx(d.oldDo));
      need('oldGet', '旧链 · 得到什么', tx(d.oldGet));
      need('newDo', '新链 · 做了什么', tx(d.newDo));
      need('newGet', '新链 · 得到什么', tx(d.newGet));
      need('overturned', '推翻了哪条惯例', tx(d.overturned));
      need('falsify', '证伪条件', tx(d.falsify));
      need('features', '功能追溯', someRow(d.features, ['name']));
      (d.features || []).forEach((r) => {
        if (tx(r.name) && (!tx(r.unit) || !tx(r.stage))) errors.push('堆功能：「' + tx(r.name) + '」追溯不上（缺最小单位 / 哪一环）—— 不得开发');
      });
    } else if (id === 'concept') {
      need('idea', '核心理念', tx(d.idea));
      need('noDo', '不做什么清单', lines(d.noDo).length > 0);
      need('words', '核心词重定义', someRow(d.words, ['word']));
      (d.words || []).forEach((r) => {
        if (tx(r.word) && (!tx(r.oldDef) || !tx(r.newDef) || !tx(r.diff))) errors.push('核心词「' + tx(r.word) + '」还缺：旧词 / 新定义 / 两者区别（所有字段必填）');
      });
    } else if (id === 'decompose') {
      need('functions', '核心功能表', lines(d.functions).length > 0);
      need('values', '核心价值表', someRow(d.values, ['name']));
      need('edges', '边界来源', someRow(d.edges, ['name']));
      (d.values || []).forEach((r) => {
        if (tx(r.name) && !tx(r.funcs)) errors.push('核心价值「' + tx(r.name) + '」没有写由哪几项功能实现');
      });
      (d.edges || []).forEach((r) => {
        if (tx(r.name) && !tx(r.refs)) errors.push('习惯边界：「' + tx(r.name) + '」引用不了下层最小单位 —— 不得作分级依据');
      });
    } else if (id === 'organization') {
      need('tasks', '责任人 / 确认点', someRow(d.tasks, ['name']));
      need('handoffs', '交接单', someRow(d.handoffs, ['to', 'missing', 'next']));
      (d.tasks || []).forEach((r) => {
        if (tx(r.name) && (!tx(r.owner) || !tx(r.checkpoint))) errors.push('任务「' + tx(r.name) + '」缺责任人 / 确认点（每项任务：一位责任人 + 一个确认点）');
      });
      (d.handoffs || []).forEach((r) => {
        if ((tx(r.to) || tx(r.missing) || tx(r.next)) && !tx(r.confirm)) errors.push('未闭环：交接单「' + (tx(r.to) || '未写') + '」无人确认');
      });
    }
    return { missing, errors };
  }

  function statusOf(id, g) {
    if (g.pass[id]) return 'full';
    if (isBlank(id, g.layers[id] || {})) return 'empty';
    return 'false';
  }
  function gateId(g) {
    for (const l of LAYERS) if (!g.pass[l.id]) return l.id;
    return null;
  }
  function unknownList(g) {
    const out = [];
    LAYERS.forEach((l) => {
      const unk = (g.layers[l.id] || {}).unknown || {};
      Object.keys(unk).forEach((k) => { if (unk[k]) out.push({ layer: l.id, layerName: l.name, key: k, label: (FIELD_LABEL[l.id] || {})[k] || k }); });
    });
    return out;
  }

  /* ------------------------------------------------------------ 小部件 */
  const DIS = (a) => (a ? '' : ' disabled');
  const unkBtn = (a, layer, key, unk) => `<button type="button" class="lg-unk${unk[key] ? ' on' : ''}" data-act="lg-unknown" data-layer="${layer}" data-key="${key}" aria-pressed="${unk[key] ? 'true' : 'false'}" ${a ? '' : 'disabled'}>不知道</button>`;
  const addBtn = (a, layer, table, label) => `<button type="button" class="btn ghost lg-add" data-act="lg-add-row" data-layer="${layer}" data-table="${table}" ${a ? '' : 'disabled'}>＋ ${label}</button>`;
  const delBtn = (a, layer, table, i) => `<button type="button" class="lg-del" data-act="lg-del-row" data-layer="${layer}" data-table="${table}" data-i="${i}" aria-label="删除这一行" ${a ? '' : 'disabled'}>✕</button>`;

  function stBadge(st) { return `<span class="lg-st lg-st-${st}" title="${st === 'empty' ? '空 = 没做' : st === 'false' ? '假 = 填了但错' : '满 = 通过'}">${ST_LABEL[st]}</span>`; }

  /* ------------------------------------------------------------ 表单：底层逻辑层 */
  function foundationForm(g, a) {
    const d = g.layers.foundation, unk = d.unknown || {};
    const br = d.boundaries || [];
    const rows = br.length ? br : [{ text: '', source: '' }];
    const hard = br.filter((r) => tx(r.text) && tx(r.source));
    const conv = br.filter((r) => tx(r.text) && !tx(r.source));
    const unitN = lines(d.units).length;
    return `
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">最小事实单位清单 <i class="lg-req">*</i></span>${unkBtn(a, 'foundation', 'units', unk)}</div>
        <textarea class="textarea lg-ta" data-act="lg-set" data-k="layers.foundation.units" rows="3" placeholder="每行一个最小事实单位，例：一条可复核的交付物 / 一次被找的记录"${DIS(a)}>${U.esc(d.units || '')}</textarea>
        <span class="lg-hint">强制填写。写不出来就点「不知道」：允许留空，但会点明并进入待办清单。${unitN ? ' · 已填 ' + unitN + ' 个' : ''}</span>
      </div>

      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">硬边界与惯例 <i class="lg-req">*</i></span>${unkBtn(a, 'foundation', 'boundaries', unk)}</div>
        <span class="lg-hint">每一条都要选「由什么决定」：自然规律 / 人的规律 / 制度边界；选不出来的自动归入「惯例」。</span>
        ${rows.map((r, i) => `<div class="lg-row lg-brow">
          <input class="input" data-act="lg-set" data-k="layers.foundation.boundaries.${i}.text" value="${U.attr(r.text || '')}" placeholder="边界 / 惯例 内容…"${DIS(a)}>
          <select class="select" data-act="lg-set" data-k="layers.foundation.boundaries.${i}.source"${DIS(a)}>
            <option value=""${!r.source ? ' selected' : ''}>选不出 → 归入惯例</option>
            ${Object.keys(SRC).map((k) => `<option value="${k}"${r.source === k ? ' selected' : ''}>${SRC[k]}</option>`).join('')}
          </select>
          ${delBtn(a, 'foundation', 'boundaries', i)}
        </div>`).join('')}
        ${addBtn(a, 'foundation', 'boundaries', '加一条边界 / 惯例')}
        <div class="lg-bcols">
          <div class="lg-bcol"><b>硬边界（${hard.length}）</b>${hard.length ? '<ul>' + hard.map((r) => `<li>${U.esc(r.text)} <em>由${srcName(r.source)}决定</em></li>`).join('') + '</ul>' : '<span class="lg-dim">还没有：选了「由什么决定」的才进硬边界</span>'}</div>
          <div class="lg-bcol"><b>惯例（${conv.length}）</b>${conv.length ? '<ul>' + conv.map((r) => `<li>${U.esc(r.text)}</li>`).join('') + '</ul>' : '<span class="lg-dim">选不出来源的自动归到这里</span>'}</div>
        </div>
      </div>

      <div class="lg-fld lg-two">
        <div>
          <div class="lg-fld-hd"><span class="lg-lbl">业务现有的单位 <i class="lg-req">*</i></span>${unkBtn(a, 'foundation', 'oldUnits', unk)}</div>
          <textarea class="textarea lg-ta" data-act="lg-set" data-k="layers.foundation.oldUnits" rows="3" placeholder="每行一个：业务现在用的单位…"${DIS(a)}>${U.esc(d.oldUnits || '')}</textarea>
        </div>
        <div>
          <div class="lg-fld-hd"><span class="lg-lbl">改革后的单位 <i class="lg-req">*</i></span>${unkBtn(a, 'foundation', 'newUnits', unk)}</div>
          <textarea class="textarea lg-ta" data-act="lg-set" data-k="layers.foundation.newUnits" rows="3" placeholder="每行一个：改革后要用的单位…"${DIS(a)}>${U.esc(d.newUnits || '')}</textarea>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------ 表单：思维架构层 */
  const STAGES = ['旧链 · 做了什么', '旧链 · 得到什么', '新链 · 做了什么', '新链 · 得到什么'];

  function thinkingForm(g, a) {
    const d = g.layers.thinking, unk = d.unknown || {};
    const units = lines(g.layers.foundation.units);
    const fs = d.features || [];
    const chain = (k, label, ph) => `<div class="lg-fld"><div class="lg-fld-hd"><span class="lg-lbl">${label} <i class="lg-req">*</i></span>${unkBtn(a, 'thinking', k, unk)}</div><input class="input" data-act="lg-set" data-k="layers.thinking.${k}" value="${U.attr(d[k] || '')}" placeholder="${ph}"${DIS(a)}></div>`;
    return `
      <div class="lg-fld"><div class="lg-lbl">因果链卡 <i class="lg-req">*</i></div>
        <div class="lg-two">
          ${chain('oldDo', '旧链 · 做了什么', '例：发作品、做交付…')}
          ${chain('oldGet', '旧链 · 得到什么', '例：播放、点赞…')}
          ${chain('newDo', '新链 · 做了什么', '例：把一次交付拆成可复用的最小单位…')}
          ${chain('newGet', '新链 · 得到什么', '例：可复用的 IP 资产…')}
        </div>
      </div>
      <div class="lg-two">
        <div class="lg-fld"><div class="lg-fld-hd"><span class="lg-lbl">推翻了哪条惯例 <i class="lg-req">*</i></span>${unkBtn(a, 'thinking', 'overturned', unk)}</div><input class="input" data-act="lg-set" data-k="layers.thinking.overturned" value="${U.attr(d.overturned || '')}" placeholder="引用第 1 层「惯例」里的一条"${DIS(a)}></div>
        <div class="lg-fld"><div class="lg-fld-hd"><span class="lg-lbl">证伪条件（立项时就填） <i class="lg-req">*</i></span>${unkBtn(a, 'thinking', 'falsify', unk)}</div><input class="input" data-act="lg-set" data-k="layers.thinking.falsify" value="${U.attr(d.falsify || '')}" placeholder="出现什么现象就证明这套逻辑是错的"${DIS(a)}></div>
      </div>
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">功能追溯栏 <i class="lg-req">*</i></span>${unkBtn(a, 'thinking', 'features', unk)}</div>
        <span class="lg-hint">每个功能必须写明：对应哪个最小事实单位 + 哪一环。追溯不上 → 标「堆功能」→ 不得开发。</span>
        ${fs.map((r, i) => `<div class="lg-row lg-frow">
          <input class="input" data-act="lg-set" data-k="layers.thinking.features.${i}.name" value="${U.attr(r.name || '')}" placeholder="功能名"${DIS(a)}>
          <select class="select" data-act="lg-set" data-k="layers.thinking.features.${i}.unit"${DIS(a)}>
            <option value=""${!r.unit ? ' selected' : ''}>— 说不出最小单位 —</option>
            ${units.map((u) => `<option value="${U.attr(u)}"${r.unit === u ? ' selected' : ''}>${U.esc(u)}</option>`).join('')}
            ${r.unit && units.indexOf(r.unit) < 0 ? `<option value="${U.attr(r.unit)}" selected>${U.esc(r.unit)}</option>` : ''}
          </select>
          <select class="select" data-act="lg-set" data-k="layers.thinking.features.${i}.stage"${DIS(a)}>
            <option value=""${!r.stage ? ' selected' : ''}>— 哪一环 —</option>
            ${STAGES.map((s) => `<option value="${s}"${r.stage === s ? ' selected' : ''}>${s}</option>`).join('')}
          </select>
          <span class="lg-pile${tx(r.name) && (!tx(r.unit) || !tx(r.stage)) ? ' on' : ''}">堆功能 · 不得开发</span>
          ${delBtn(a, 'thinking', 'features', i)}
        </div>`).join('')}
        ${addBtn(a, 'thinking', 'features', '加一个功能')}
      </div>`;
  }

  /* ------------------------------------------------------------ 表单：核心概念层 */
  function conceptForm(g, a) {
    const d = g.layers.concept, unk = d.unknown || {};
    return `
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">一句核心理念 <i class="lg-req">*</i></span>${unkBtn(a, 'concept', 'idea', unk)}</div>
        <input class="input" data-act="lg-set" data-k="layers.concept.idea" value="${U.attr(d.idea || '')}" placeholder="一句话说清楚：我们做的是什么"${DIS(a)}>
      </div>
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">「不做什么」清单 <i class="lg-req">*</i></span>${unkBtn(a, 'concept', 'noDo', unk)}</div>
        <textarea class="textarea lg-ta" data-act="lg-set" data-k="layers.concept.noDo" rows="3" placeholder="每行一条：我们明确不做的事…"${DIS(a)}>${U.esc(d.noDo || '')}</textarea>
      </div>
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">核心词重定义栏 <i class="lg-req">*</i></span>${unkBtn(a, 'concept', 'words', unk)}</div>
        <span class="lg-hint">旧词是什么 · 新定义是什么 · 两者区别在哪 —— 所有字段必填，否则不能进入下一层。</span>
        ${(d.words || []).map((r, i) => `<div class="lg-word">
          <div class="lg-row lg-wordtop">
            <input class="input" data-act="lg-set" data-k="layers.concept.words.${i}.word" value="${U.attr(r.word || '')}" placeholder="核心词 / 旧词"${DIS(a)}>
            ${delBtn(a, 'concept', 'words', i)}
          </div>
          <div class="lg-row lg-word3">
            <input class="input" data-act="lg-set" data-k="layers.concept.words.${i}.oldDef" value="${U.attr(r.oldDef || '')}" placeholder="旧词是什么（旧定义）"${DIS(a)}>
            <input class="input" data-act="lg-set" data-k="layers.concept.words.${i}.newDef" value="${U.attr(r.newDef || '')}" placeholder="新定义是什么"${DIS(a)}>
            <input class="input" data-act="lg-set" data-k="layers.concept.words.${i}.diff" value="${U.attr(r.diff || '')}" placeholder="两者区别在哪"${DIS(a)}>
          </div>
        </div>`).join('')}
        ${addBtn(a, 'concept', 'words', '加一个核心词')}
      </div>`;
  }

  /* ------------------------------------------------------------ 表单：颗粒解构层 */
  function decomposeForm(g, a) {
    const d = g.layers.decompose, unk = d.unknown || {};
    return `
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">核心功能表 <i class="lg-req">*</i></span>${unkBtn(a, 'decompose', 'functions', unk)}</div>
        <textarea class="textarea lg-ta" data-act="lg-set" data-k="layers.decompose.functions" rows="3" placeholder="每行一项核心功能…"${DIS(a)}>${U.esc(d.functions || '')}</textarea>
      </div>
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">核心价值表（价值几项 · 每项由哪几项功能实现） <i class="lg-req">*</i></span>${unkBtn(a, 'decompose', 'values', unk)}</div>
        ${(d.values || []).map((r, i) => `<div class="lg-row lg-vrow">
          <input class="input" data-act="lg-set" data-k="layers.decompose.values.${i}.name" value="${U.attr(r.name || '')}" placeholder="核心价值（如：更快拿到作品）"${DIS(a)}>
          <input class="input" data-act="lg-set" data-k="layers.decompose.values.${i}.funcs" value="${U.attr(r.funcs || '')}" placeholder="由哪几项功能实现（逗号分隔）"${DIS(a)}>
          ${delBtn(a, 'decompose', 'values', i)}
        </div>`).join('')}
        ${addBtn(a, 'decompose', 'values', '加一项核心价值')}
      </div>
      <div class="lg-fld">
        <div class="lg-fld-hd"><span class="lg-lbl">边界来源栏 <i class="lg-req">*</i></span>${unkBtn(a, 'decompose', 'edges', unk)}</div>
        <span class="lg-hint">每级边界必须引用下层哪些最小事实单位组成；引用不了 → 标「习惯边界」→ 不得作分级依据。</span>
        ${(d.edges || []).map((r, i) => `<div class="lg-row lg-erow">
          <input class="input" data-act="lg-set" data-k="layers.decompose.edges.${i}.name" value="${U.attr(r.name || '')}" placeholder="这一级边界 / 层级名"${DIS(a)}>
          <input class="input" data-act="lg-set" data-k="layers.decompose.edges.${i}.refs" value="${U.attr(r.refs || '')}" placeholder="引用哪些最小事实单位（逗号分隔）"${DIS(a)}>
          <span class="lg-pile${tx(r.name) && !tx(r.refs) ? ' on' : ''}">习惯边界 · 不得作分级依据</span>
          ${delBtn(a, 'decompose', 'edges', i)}
        </div>`).join('')}
        ${addBtn(a, 'decompose', 'edges', '加一级边界')}
      </div>`;
  }

  /* ------------------------------------------------------------ 表单：组织结构层 */
  function organizationForm(g, a) {
    const d = g.layers.organization;
    return `
      <div class="lg-fld">
        <div class="lg-lbl">责任人字段 <i class="lg-req">*</i><span class="lg-hint"> 每项任务：一位责任人 + 一个确认点</span></div>
        ${(d.tasks || []).map((r, i) => `<div class="lg-row lg-trow">
          <input class="input" data-act="lg-set" data-k="layers.organization.tasks.${i}.name" value="${U.attr(r.name || '')}" placeholder="任务"${DIS(a)}>
          <input class="input" data-act="lg-set" data-k="layers.organization.tasks.${i}.owner" value="${U.attr(r.owner || '')}" placeholder="责任人（一位）"${DIS(a)}>
          <input class="input" data-act="lg-set" data-k="layers.organization.tasks.${i}.checkpoint" value="${U.attr(r.checkpoint || '')}" placeholder="确认点（一个）"${DIS(a)}>
          ${delBtn(a, 'organization', 'tasks', i)}
        </div>`).join('')}
        ${addBtn(a, 'organization', 'tasks', '加一项任务')}
      </div>
      <div class="lg-fld">
        <div class="lg-lbl">交接单 <i class="lg-req">*</i><span class="lg-hint"> 写明：到哪层 · 缺哪项 · 下一位接什么；无人确认 → 「未闭环」</span></div>
        ${(d.handoffs || []).map((r, i) => `<div class="lg-row lg-hrow">
          <select class="select" data-act="lg-set" data-k="layers.organization.handoffs.${i}.to"${DIS(a)}>
            <option value="">— 到哪层 —</option>
            ${LAYERS.map((l) => `<option value="${U.attr(l.name)}"${r.to === l.name ? ' selected' : ''}>${U.esc(l.name)}</option>`).join('')}
          </select>
          <input class="input" data-act="lg-set" data-k="layers.organization.handoffs.${i}.missing" value="${U.attr(r.missing || '')}" placeholder="缺哪项"${DIS(a)}>
          <input class="input" data-act="lg-set" data-k="layers.organization.handoffs.${i}.next" value="${U.attr(r.next || '')}" placeholder="下一位接什么"${DIS(a)}>
          <input class="input" data-act="lg-set" data-k="layers.organization.handoffs.${i}.confirm" value="${U.attr(r.confirm || '')}" placeholder="确认人（空 = 未闭环）"${DIS(a)}>
          <span class="lg-pile${(tx(r.to) || tx(r.missing) || tx(r.next)) && !tx(r.confirm) ? ' on' : ''}">未闭环</span>
          ${delBtn(a, 'organization', 'handoffs', i)}
        </div>`).join('')}
        ${addBtn(a, 'organization', 'handoffs', '加一张交接单')}
      </div>`;
  }

  /* ------------------------------------------------------------ 驱动层 */
  function driverForm(g, a) {
    return `<div class="lg-driver">
      <div class="lg-tri">
        <b>三态判定</b>（取代原来的完成 / 未完成二分）：
        <span class="lg-st lg-st-empty">空</span> 没做 ·
        <span class="lg-st lg-st-false">假</span> 填了但错 ·
        <span class="lg-st lg-st-full">满</span> 通过
      </div>
      <div class="lg-tritbl">${LAYERS.map((l) => `<div class="lg-tritem"><span>${l.n}. ${U.esc(l.name)}</span>${stBadge(statusOf(l.id, g))}</div>`).join('')}</div>
      <div class="lg-counter">
        <b>反例测试用例</b>
        <p>造一条「字段全填、但说不出最小单位」的数据 → 系统必须判「假」并退回。</p>
        <button type="button" class="btn primary lg-ctrbtn" data-act="lg-counterexample"${DIS(a)}>运行反例测试</button>
        ${g.counterexample ? `<div class="lg-verdict ${g.counterexample.verdict === '假' ? 'bad' : 'ok'}">判定：${U.esc(g.counterexample.verdict)} → ${U.esc(g.counterexample.returned ? '退回' : '通过')}
          <small>${U.esc(g.counterexample.reason || '')} · ${U.esc(g.counterexample.at || '')}</small></div>` : ''}
      </div>
    </div>`;
  }

  function backfillHistory(g) {
    if (!g.backfills.length) return '';
    return `<section class="lg-bfhist"><h3>回头补层登记（${g.backfills.length}）</h3>
      ${g.backfills.slice().reverse().map((r) => `<div class="lg-bfrec"><b>第 ${(LAYER_BY[r.layer] || {}).n || '?'} 层 · ${U.esc((LAYER_BY[r.layer] || {}).name || r.layer)}</b>
        <span>补了：${U.esc(r.item)}</span><span>重跑了：${(r.rerun || []).map((id) => U.esc((LAYER_BY[id] || {}).name || id)).join('、')}</span><i>${U.esc(r.at || '')}</i></div>`).join('')}
    </section>`;
  }

  /* ------------------------------------------------------------ 主渲染 */
  function render(state) {
    const g = ensure(state);
    const gate = gateId(g);
    const bf = g.backfill;
    const unk = unknownList(g);

    const diag = !g.diag.started
      ? `<span class="lg-diagmsg">点「开始诊断」：系统从第 1 层底层逻辑层往上查，遇到第一处空缺 / 未通过的层就停。</span>`
      : (gate
        ? `<span class="lg-diagmsg bad">诊断停在：第 ${LAYER_BY[gate].n} 层 · ${U.esc(LAYER_BY[gate].name)}（${ST_LABEL[statusOf(gate, g)]}）。只解锁这一层的修复入口，其余层置灰。</span>`
        : `<span class="lg-diagmsg ok">六层已齐：全部通过（满），可以往上走了。</span>`);

    const strip = `<div class="lg-strip">${LAYERS.map((l) => {
      const st = statusOf(l.id, g);
      return `<div class="lg-step ${l.id === gate && !bf ? 'on' : ''} lg-step-${st}"><span class="lg-stepn">${l.n}</span><b>${U.esc(l.name)}</b>${stBadge(st)}</div>`;
    }).join('')}</div>`;

    const bfPanel = bf ? `<section class="lg-bfpanel">
      <b>回头补层中：第 ${LAYER_BY[bf.layer].n} 层 · ${U.esc(LAYER_BY[bf.layer].name)}</b>
      <p class="lg-hint">允许从上层回到下层补，但必须登记：补了哪一层哪一条 + 重跑了哪几层。不登记，不许继续。</p>
      <div class="lg-fld"><div class="lg-lbl">补了哪一条 <i class="lg-req">*</i></div>
        <input class="input" data-act="lg-set" data-k="backfill.item" value="${U.attr(bf.item || '')}" placeholder="写清补的是哪一层哪一条，如：底层逻辑层 · 最小事实单位清单 第 2 条"></div>
      <div class="lg-fld"><div class="lg-lbl">重跑了哪几层 <i class="lg-req">*</i></div>
        <div class="lg-rerun">${LAYERS.map((l) => `<label class="lg-ck"><input type="checkbox" data-act="lg-check" data-k="backfill.rerun.${l.id}" ${bf.rerun && bf.rerun[l.id] ? 'checked' : ''}> ${U.esc(l.name)}</label>`).join('')}</div></div>
      <div class="btn-row"><button type="button" class="btn primary" data-act="lg-backfill-submit">登记并重跑</button><button type="button" class="btn ghost" data-act="lg-backfill-cancel">取消</button></div>
    </section>` : '';

    const todo = `<section class="lg-todo"><h3>待办清单（${unk.length}）</h3>
      ${unk.length ? `<div class="lg-todolist">${unk.map((u) => `<span class="lg-todoit">${U.esc(u.layerName)} · ${U.esc(u.label)} <em>不知道</em></span>`).join('')}</div>`
        : '<span class="lg-dim">还没有「不知道」标记。留空的项必须点「不知道」，会进入这份待办清单。</span>'}</section>`;

    const cards = LAYERS.map((l) => {
      const passed = !!g.pass[l.id];
      const active = bf ? bf.layer === l.id : l.id === gate;
      const st = statusOf(l.id, g);
      let body;
      if (active) {
        body = l.id === 'foundation' ? foundationForm(g, true)
          : l.id === 'thinking' ? thinkingForm(g, true)
            : l.id === 'concept' ? conceptForm(g, true)
              : l.id === 'decompose' ? decomposeForm(g, true)
                : l.id === 'organization' ? organizationForm(g, true)
                  : driverForm(g, true);
        body += l.id === 'driver'
          ? '<div class="lg-submitrow"><span class="lg-hint">驱动层：运行通过反例测试后自动「满」。</span></div>'
          : `<div class="lg-submitrow"><span class="lg-hint">填完本层再提交；留空项请点「不知道」进入待办清单。</span><button type="button" class="btn primary lg-submit" data-act="lg-submit" data-layer="${l.id}">判定本层（空 / 假 / 满）</button></div>`;
      } else if (passed) {
        body = `<div class="lg-done">本层已通过（满）。如需修改，请点右上「回头补层」。</div>`
          + (l.id === 'driver' && g.counterexample
            ? `<div class="lg-verdict ${g.counterexample.verdict === '假' ? 'bad' : 'ok'}">反例测试判定：${U.esc(g.counterexample.verdict)} → ${U.esc(g.counterexample.returned ? '退回' : '通过')}<small>${U.esc(g.counterexample.reason || '')} · ${U.esc(g.counterexample.at || '')}</small></div>`
            : '');
      } else {
        body = `<div class="lg-locked">🔒 未解锁：先通过第 ${(LAYER_BY[gate] || {}).n || ''} 层「${U.esc((LAYER_BY[gate] || {}).name || '')}」。其余层置灰。</div>`;
      }
      return `<section class="lg-layer ${active ? 'active' : 'lock'} ${passed ? 'passed' : ''}" id="lg-${l.id}" aria-label="${U.esc(l.name)}">
        <div class="lg-layer-hd">
          <span class="lg-layer-no">${l.n}</span>
          <div class="lg-layer-tt"><b>${U.esc(l.name)}</b><span>${U.esc(l.sub)}</span></div>
          ${stBadge(st)}
          ${passed && !bf ? `<button type="button" class="lg-bfbtn" data-act="lg-backfill-start" data-layer="${l.id}">回头补层</button>` : ''}
        </div>
        <div class="lg-layer-bd">${body}</div>
      </section>`;
    }).join('');

    return `<div class="view logic-view lg-view">
      <header class="lg-head">
        <h1>六层底账</h1>
        <p class="lg-tagline">先补底层逻辑，再往上修。六层：底层逻辑 → 思维架构 → 核心概念 → 颗粒解构 → 组织结构 → 驱动。</p>
        <button type="button" class="btn primary lg-diagbtn" data-act="lg-diag">${g.diag.started ? '重新诊断' : '开始诊断'}</button>
      </header>
      <section class="lg-diag">${diag}${strip}</section>
      ${bfPanel}
      ${todo}
      <div class="lg-layers">${cards}</div>
      ${backfillHistory(g)}
      ${ui.hint('实施规则', '诊断从下往上：遇到第一处空缺就停，只解锁这一层的修复入口，其余层置灰。空 = 没做；假 = 填了但错；满 = 通过。', 'warn')}
    </div>`;
  }

  /* ------------------------------------------------------------ 工具 */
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
  const ROW_DEF = {
    boundaries: () => ({ text: '', source: '' }), features: () => ({ name: '', unit: '', stage: '' }),
    words: () => ({ word: '', oldDef: '', newDef: '', diff: '' }), values: () => ({ name: '', funcs: '' }),
    edges: () => ({ name: '', refs: '' }), tasks: () => ({ name: '', owner: '', checkpoint: '' }),
    handoffs: () => ({ to: '', missing: '', next: '', confirm: '' })
  };

  /* 反例：字段全填、但说不出最小单位 → 必须判「假」并退回 */
  function counterexample() {
    const fake = blankLayers();
    fake.foundation.units = '';
    fake.foundation.boundaries = [{ text: '行业都是这么做的', source: 'nature' }];
    fake.foundation.oldUnits = '粉丝数'; fake.foundation.newUnits = '最小事实单位';
    const g = { layers: fake, pass: {}, backfills: [], backfill: null, diag: { started: false }, counterexample: null };
    const st = statusOf('foundation', g);
    return { state: st, verdict: st === 'false' ? '假' : (st === 'full' ? '满' : '空'), returned: st === 'false' };
  }

  IPM.logic = { LAYERS, ensure, judge, statusOf, gateId, unknownList, lines, blankLayers, counterexample };

  IPM.registerView({
    id: 'logic', title: '六层底账', short: '六层', icon: '层',
    render: (state) => render(state),
    inputs: {
      'lg-set'(el, ctx) {
        const g = ensure(ctx.state);
        const k = el.getAttribute('data-k') || '';
        if (!k) return { render: false };
        setPath(g, k, el.value);
        /* 填了内容就把「不知道」标记撤掉 */
        const m = /^layers\.([a-z]+)\.([a-zA-Z]+)$/.exec(k);
        if (m && String(el.value || '').trim() && g.layers[m[1]] && g.layers[m[1]].unknown) delete g.layers[m[1]].unknown[m[2]];
        IPM.store.save();
        return { render: false };
      }
    },
    changes: {
      'lg-set'(el, ctx) {
        const g = ensure(ctx.state);
        const k = el.getAttribute('data-k') || '';
        if (!k) return;
        setPath(g, k, el.value);
        IPM.store.save();
      },
      'lg-check'(el, ctx) {
        const g = ensure(ctx.state);
        setPath(g, el.getAttribute('data-k') || '', !!el.checked);
        IPM.store.save();
      }
    },
    actions: {
      'lg-diag'(el, ctx) {
        const g = ensure(ctx.state);
        g.diag.started = true;
        IPM.store.save();
        const gate = gateId(g);
        ctx.toast(gate ? '诊断停在：第 ' + LAYER_BY[gate].n + ' 层 · ' + LAYER_BY[gate].name + ' — 只解锁这一层' : '六层已齐：全部通过', gate ? 'warn' : 'ok');
      },
      'lg-unknown'(el, ctx) {
        const g = ensure(ctx.state);
        const layer = el.getAttribute('data-layer'), key = el.getAttribute('data-key');
        const u = g.layers[layer].unknown = g.layers[layer].unknown || {};
        u[key] = !u[key];
        IPM.store.save();
      },
      'lg-add-row'(el, ctx) {
        const g = ensure(ctx.state);
        const layer = el.getAttribute('data-layer'), table = el.getAttribute('data-table');
        const arr = g.layers[layer] && g.layers[layer][table];
        if (!arr || !ROW_DEF[table]) return { render: false };
        arr.push(ROW_DEF[table]());
        IPM.store.save();
      },
      'lg-del-row'(el, ctx) {
        const g = ensure(ctx.state);
        const layer = el.getAttribute('data-layer'), table = el.getAttribute('data-table');
        const i = Number(el.getAttribute('data-i'));
        const arr = g.layers[layer] && g.layers[layer][table];
        if (!arr || !(i >= 0) || i >= arr.length) return { render: false };
        arr.splice(i, 1);
        IPM.store.save();
      },
      'lg-submit'(el, ctx) {
        const g = ensure(ctx.state);
        const id = el.getAttribute('data-layer');
        if (gateId(g) !== id) { ctx.toast('先通过关卡上的那一层，其余层置灰。', 'warn'); return { render: false }; }
        const j = judge(id, g);
        if (j.missing.length || j.errors.length) {
          ui.sheet({
            title: '本层还不能通过 · 判「假」',
            body: `<div class="lg-hint">空着的必填项：要么填写，要么点「不知道」进待办清单。（不能空着提交）</div>
              ${j.missing.length ? `<ul class="lg-errs">${j.missing.map((x) => '<li>空着：' + U.esc(x) + '</li>').join('')}</ul>` : ''}
              ${j.errors.length ? `<ul class="lg-errs">${j.errors.map((x) => '<li>' + U.esc(x) + '</li>').join('')}</ul>` : ''}`
          });
          return { render: false };
        }
        g.pass[id] = true;
        IPM.store.save();
        ctx.toast('第 ' + LAYER_BY[id].n + ' 层「' + LAYER_BY[id].name + '」判定：满 · 通过', 'ok');
      },
      'lg-backfill-start'(el, ctx) {
        const g = ensure(ctx.state);
        const id = el.getAttribute('data-layer');
        if (!g.pass[id] || g.backfill) return { render: false };
        const rerun = {};
        LAYERS.forEach((l) => { if (l.n >= LAYER_BY[id].n) rerun[l.id] = true; });
        g.backfill = { layer: id, item: '', rerun };
        IPM.store.save();
        ctx.toast('回头补层：改完后必须登记「补了哪一条 + 重跑了哪几层」，否则不能继续', 'warn');
      },
      'lg-backfill-submit'(el, ctx) {
        const g = ensure(ctx.state);
        if (!g.backfill) return { render: false };
        if (!tx(g.backfill.item)) { ctx.toast('请写清：补了哪一层哪一条', 'warn'); return { render: false }; }
        const rerun = Object.keys(g.backfill.rerun || {}).filter((k) => g.backfill.rerun[k]);
        if (!rerun.length) { ctx.toast('请选择重跑了哪几层', 'warn'); return { render: false }; }
        g.backfills.push({ layer: g.backfill.layer, item: g.backfill.item, rerun, at: U.ts() });
        rerun.forEach((k) => { delete g.pass[k]; });
        g.backfill = null;
        IPM.store.save();
        ctx.toast('已登记回头补层，并重跑了 ' + rerun.length + ' 层', 'ok');
      },
      'lg-backfill-cancel'(el, ctx) {
        const g = ensure(ctx.state);
        g.backfill = null;
        IPM.store.save();
        ctx.toast('已取消回头补层登记', 'warn');
      },
      'lg-counterexample'(el, ctx) {
        const g = ensure(ctx.state);
        if (gateId(g) !== 'driver') { ctx.toast('先通过前五层，驱动层才解锁', 'warn'); return { render: false }; }
        const r = counterexample();
        g.counterexample = {
          at: U.ts(), verdict: r.verdict, returned: r.returned,
          reason: '字段全填、但说不出最小事实单位 → 判「假」并退回'
        };
        if (r.returned) g.pass.driver = true;
        IPM.store.save();
        ctx.toast(r.returned ? '反例测试：判「假」→ 退回（符合要求）' : '反例测试未通过', r.returned ? 'ok' : 'warn');
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
