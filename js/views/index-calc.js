/* ============================================================================
   IP-MEDIC v2 · views/index-calc.js — 白痴指数 IDX-1.0（验收考点）
   ----------------------------------------------------------------------------
   口径（冻结版）：A＝成交价，B＝≥3 个同规格、无 IP 加成样本的中位数，
                   M＝真材料投入（医美不计入），P＝A−B，II＝P÷M。
   本视图**不实现任何公式**：所有数字来自 IPM.engine.metrics.idiotIndex(input)，
   视图只做「取值 → 排版 → 追溯」。
   验收挂钩：
     · 指数可复算 → 导出复算包（IPM.exports.indexPackage(state) 同时暴露给 tests/smoke.mjs）
     · 标红可追溯 → 检查项未通过 / 黄码判定带逐条 ui.trace() 五段链
     · 退回被执行 → 硬性口径违规（如医美计入）时冻结按钮失效并写审计 index.reject
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const eng = () => IPM.engine.metrics;
  const N = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

  /* ------------------------------------------------ 检查项 → 五段追溯链 */
  const CHK_META = {
    'CHK-PRICE': {
      principle: 'P-ID-01', title: '成交价 A 缺失或无效',
      gap: '成交价 A 必须 > 0，且需合同 / 收款凭证入柜',
      fix: '填入真实成交价（含税），并把合同或收款记录登记到证据柜后重算'
    },
    'CHK-MATERIAL': {
      principle: 'P-ID-01', title: '真材料投入 M 为 0',
      gap: '真材料投入 M 必须 > 0，否则 II 无分母',
      fix: '按类目填写可核真材料金额（摄影 / 设计 / 造型 / 场地道具 / 授权 / 印刷）'
    },
    'CHK-SAMPLE': {
      principle: 'P-ID-01', title: '对标样本不足 3 条',
      gap: 'B 须由 ≥3 个同规格、无 IP 加成样本取中位数，样本不足不得判定',
      fix: '补齐 3 条以上同规格无 IP 加成样本（名称 + 成交价），并写入证据柜'
    },
    'CHK-BENCH': {
      principle: 'P-ID-01', title: '对标基准价 B 不合理',
      gap: 'B 应 > 0 且严格低于成交价 A，否则溢价为负或口径失真',
      fix: '核对样本规格是否与本案同规格；剔除带 IP 加成的样本后重算中位数'
    },
    'CHK-MED': {
      principle: 'P-ID-04', title: '医美类支出被计入真材料投入',
      gap: '医美 / 纯装修性支出不计入真材料投入，且不参与形象检测（P-L5-03）',
      fix: '把医美类目改为「不计入」并单独留档；真材料只计摄影、设计、造型等可验证投入'
    },
    'CHK-EVIDENCE': {
      principle: 'P-ID-04', title: '真材料缺少凭证证据 ID',
      gap: '每一笔真材料投入都必须绑定一张凭证（发票 / 合同 / 支付记录）',
      fix: '到证据柜补齐凭证，并为每笔金额绑定 evidenceId 后重算'
    }
  };

  /* 判定带 → 追溯链（黄码同样必须可追溯） */
  const BAND_META = {
    '溢价不足': {
      principle: 'P-ID-02', severity: 'red',
      title: '溢价不足（II < 1）',
      gap: 'IP 溢价 P 不足以覆盖真材料投入 M，「作品是材料堆出来的」',
      fix: '退回内容体：先补非材料价值（作品质量 / 叙事 / 复购证据），再重算 II'
    },
    '溢价偏薄': {
      principle: 'P-ID-01', severity: 'amber',
      title: '溢价偏薄（1 ≤ II < 1.8）',
      gap: '溢价结构偏薄，押注（材料堆量）痕迹重，非材料价值占比不足',
      fix: '把一次性材料支出转为可复用资产（模板 / 版权 / 授权），提高非材料价值占比'
    },
    '溢价异常': {
      principle: 'P-ID-03', severity: 'amber',
      title: '溢价异常（II > 4.5）',
      gap: '可能是对标基准过低或成交价失真（含熟人订单 / 单笔偶发）',
      fix: '补齐大样本成交记录与复购证据，复核样本规格与成交真实性后再判定'
    },
    '样本不足': {
      principle: 'P-ID-01', severity: 'amber',
      title: '对标样本不足，不得判定',
      gap: '样本 <3 条，中位数不具代表性',
      fix: '补齐 ≥3 条同规格、无 IP 加成样本并写入证据柜'
    },
    '口径违规': {
      principle: 'P-ID-04', severity: 'red',
      title: '口径违规：存在不计入项被计入或缺少凭证',
      gap: '医美等不计入项被计入真材料投入，或真材料缺少凭证',
      fix: '按 CHK-MED / CHK-EVIDENCE 的整改动作修正后重算'
    },
    '输入无效': {
      principle: 'P-ID-01', severity: 'red',
      title: '输入无效：A 或 M ≤ 0',
      gap: '成交价与真材料投入必须为正数',
      fix: '填写真实成交价与逐笔真材料金额'
    }
  };

  const bandTone = (code) => (code === 'green' ? 'green' : code === 'amber' ? 'amber' : 'red');

  /* ------------------------------------------------------------ 工作稿缓存
     契约里 indexCalc 只有 {cases, activeId}，所以「尚未保存的工作稿」只放在
     视图模块内存中（不写 state），保证第三方复算看到的 state 结构不被污染。 */
  let D = null, DKEY = '';

  function activeCase(state) {
    const ic = (state && state.indexCalc) || {};
    const list = ic.cases || [];
    return list.find((c) => c.id === ic.activeId) || list[0] || null;
  }

  function blankDraft() {
    return {
      caseId: '', name: '', price: '',
      samples: [{ name: '', price: '' }, { name: '', price: '' }, { name: '', price: '' }],
      benchmark: '', mats: {}, overrideMed: false,
      aiCost: '', humanCost: '', otherCost: ''
    };
  }

  function draftFromInput(inp) {
    const d = blankDraft();
    if (!inp) return d;
    d.caseId = inp.caseId || '';
    d.name = inp.name || '';
    d.price = inp.price != null ? String(inp.price) : '';
    if ((inp.samples || []).length) {
      d.samples = inp.samples.map((s) => ({ name: s.name || '', price: s.price != null ? String(s.price) : '' }));
    }
    d.benchmark = inp.benchmark != null && inp.benchmark !== '' ? String(inp.benchmark) : '';
    (inp.materials || []).forEach((m) => {
      d.mats[m.cat] = { amount: m.amount != null ? String(m.amount) : '', evidenceId: m.evidenceId || '' };
      if (m.cat === 'med' && m.counted) d.overrideMed = true;
    });
    d.aiCost = inp.aiCost != null ? String(inp.aiCost) : '';
    d.humanCost = inp.humanCost != null ? String(inp.humanCost) : '';
    d.otherCost = inp.otherCost != null ? String(inp.otherCost) : '';
    return d;
  }

  function ensureDraft(state) {
    const c = activeCase(state);
    const key = c ? c.id + '|' + (c.frozen ? c.frozen.hash : 'live') : '|new';
    if (key !== DKEY) { DKEY = key; D = c ? draftFromInput(c.input) : blankDraft(); }
    return D;
  }

  /* 工作稿 → idiotIndex 的 input（键序/键名与契约一致，canon 哈希才可复算） */
  function draftInput(d) {
    const samples = (d.samples || []).map((s) => ({ name: String(s.name || ''), price: N(s.price) }));
    const materials = eng().MATERIAL_CATS.map((cat) => {
      const cell = (d.mats && d.mats[cat.id]) || {};
      const counted = cat.counted ? true : (cat.id === 'med' ? !!d.overrideMed : false);
      return {
        cat: cat.id, label: cat.label, amount: N(cell.amount),
        counted, evidenceId: cell.evidenceId || ''
      };
    });
    const inp = {
      caseId: d.caseId || '', name: d.name || '',
      price: N(d.price), samples, materials,
      aiCost: N(d.aiCost), humanCost: N(d.humanCost), otherCost: N(d.otherCost)
    };
    if (N(d.benchmark) > 0) inp.benchmark = N(d.benchmark);
    return inp;
  }

  /* 当前案例的输入与工作稿是否一致（冻结前必须一致） */
  function draftDirty(c, d) {
    if (!c) return false;
    return U.canon(c.input) !== U.canon(draftInput(d));
  }

  function money(v) {
    const n = N(v);
    return (n < 0 ? '−' : '') + U.yuan(Math.abs(n));
  }
  function signed(v) {
    const n = N(v);
    return (n >= 0 ? '+' : '−') + U.yuan(Math.abs(n));
  }

  /* ------------------------------------------------------- 导出复算包 */
  IPM.exports = IPM.exports || {};
  IPM.exports.indexPackage = function (state) {
    const c = activeCase(state);
    const au = IPM.ledger.verifyAudit(state);
    const ev = IPM.ledger.verifyEvidence(state);
    const principles = [];
    const push = (id) => {
      if (id && IPM.data.principleById(id) && principles.indexOf(id) < 0) principles.push(id);
    };
    ['P-ID-01', 'P-ID-02', 'P-ID-03', 'P-ID-04', 'P-ID-05'].forEach(push);
    if (c && c.result) {
      push(c.result.band && c.result.band.principle);
      (c.result.checks || []).forEach((x) => { if (!x.ok) push((CHK_META[x.id] || {}).principle); });
    }
    return {
      formulaId: (c && c.result && c.result.formulaId) || eng().FORMULA.idx,
      generatedAt: new Date().toISOString(),
      case: c ? {
        id: c.id,
        name: (c.input && c.input.name) || c.name || '',
        input: c.input,
        result: c.result,
        frozen: c.frozen || null
      } : null,
      ledgerVerify: { ok: !!au.ok, count: au.count, head: au.ok ? au.head : '' },
      evidenceVerify: { ok: !!ev.ok, count: ev.count, head: ev.ok ? ev.head : '' },
      principles
    };
  };

  /* ------------------------------------------------------------------ 渲染 */
  function render(state, param) {
    const d = ensureDraft(state);
    const c = activeCase(state);
    const inp = draftInput(d);
    const trial = eng().idiotIndex(inp);
    const res = (c && c.result) ? c.result : trial;
    const frozen = !!(c && c.frozen);
    const dirty = draftDirty(c, d);
    const band = res.band || {};

    const hashOk = (c && c.frozen)
      ? IPM.hash.sha256(U.canon(c.input)) === c.frozen.hash
      : null;

    /* --- 头部 --- */
    const head = ui.head({
      eyebrow: '检测 · 白痴指数',
      title: '白痴指数 <em>IDX-1.0</em>',
      sub: 'II ＝（成交价 A − 对标基准价 B）÷ 真材料投入 M；B 取 ≥3 个同规格、无 IP 加成样本的中位数，医美不计入。'
        + '页面所有数字来自 <code class="mono">IPM.engine.metrics.idiotIndex()</code>，视图不手算。',
      tags: [
        ui.chip('公式 IDX-1.0', 'blue'),
        ui.chip(frozen ? '已冻结' : (c ? '未冻结' : '未建案例'), frozen ? 'amber' : 'green'),
        ui.chip(hashOk === true ? '哈希校验通过' : hashOk === false ? '哈希不一致' : '待冻结', hashOk === true ? 'green' : hashOk === false ? 'red' : '')
      ].join('')
    });

    /* --- 判定卡 --- */
    const traceList = [];
    const bm = BAND_META[band.label];
    if (bm && band.code !== 'green') {
      traceList.push(ui.trace({
        severity: bm.severity, principle: bm.principle, title: bm.title, gap: bm.gap, fix: bm.fix
      }, { review: '待复核 · 复算包已导出，可交第三方独立复算' }));
    }

    const kpis = `<div class="idx-kpis">
      ${ui.kpi({ label: '白痴指数 II', value: res.values.II == null ? '—' : U.num(res.values.II, 2), sub: 'P ÷ M', tone: bandTone(band.code) })}
      ${ui.kpi({ label: 'IP 溢价 P', value: signed(res.values.P), sub: 'A − B' })}
      ${ui.kpi({ label: '真材料投入 M', value: money(res.values.M), sub: '医美不计入' })}
      ${ui.kpi({ label: '材料占比', value: res.values.materialRatio == null ? '—' : U.pct(res.values.materialRatio, 1), sub: 'M ÷ A', tone: res.values.materialRatio >= 0.5 ? 'green' : '' })}
    </div>`;

    const bandStrip = `<div class="idx-band ${bandTone(band.code)}">
      <div class="ib-main">
        <span class="ib-lab">${U.esc(band.label || '—')}</span>
        <span class="ib-note">${U.esc(band.note || '')}</span>
      </div>
      <span class="chip ${bandTone(band.code)}">${U.esc(band.principle || 'P-ID-01')}</span>
    </div>`;

    const subFormula = (res.values.M > 0)
      ? `(${money(res.values.A)} − ${money(res.values.B)}) ÷ ${money(res.values.M)} = ${U.num(res.values.II, 4)}`
      : '分母 M = 0，无法计算';

    /* 材料占比 = M ÷ A（指标口径 MTR-1.0 目标 ≥50%），数值全部来自 result.values */
    const mrMeter = ui.meter({
      label: '材料占比 M ÷ A（MTR-1.0 目标 ≥ 50%）',
      value: (res.values.materialRatio == null ? 0 : res.values.materialRatio) * 100,
      max: 100,
      tone: res.values.materialRatio >= 0.5 ? 'green' : 'amber',
      display: res.values.materialRatio == null ? '—' : U.pct(res.values.materialRatio, 1)
    });

    const kvRows = [
      { k: '成交价 A', v: money(res.values.A) },
      { k: '对标基准价 B', v: money(res.values.B) + ` <span class="tiny dim">(${res.inputs.benchmarkSource === 'manual' ? '手工填写' : '样本中位数'})</span>` },
      { k: '对标样本数', v: `${res.inputs.sampleCount} 条` + (res.inputs.sampleCount < 3 ? ' <span class="chip red">不足 3</span>' : '') },
      { k: '生成成本（AI）', v: money(res.inputs.aiCost) + ' <span class="tiny dim">单独计，不冒充真材料（P-AI-02）</span>' },
      { k: '人力工时折算', v: money(res.inputs.humanCost) + ' <span class="tiny dim">不进指数分母</span>' },
      { k: '其他成本', v: money(res.inputs.otherCost) },
      { k: '总投入（M+其他）', v: money(res.values.totalInput) },
      { k: '公式代入', v: `<code class="mono idx-sub">${U.esc(subFormula)}</code>` }
    ];

    const caseActions = [];
    if (c) {
      if (frozen) {
        caseActions.push(ui.btn({ label: '新建案例改算（复制输入）', act: 'idx-copy', cls: 'primary', block: true }));
      } else {
        caseActions.push(ui.btn({
          label: dirty ? '先保存工作稿，再冻结' : '冻结计算（写入哈希 + 审计）',
          act: 'idx-freeze', cls: 'primary', block: true,
          disabled: dirty || !res.ok
        }));
      }
      caseActions.push(ui.btn({ label: '导出复算包 JSON', act: 'idx-export', cls: 'blue', block: true }));
      caseActions.push(ui.btn({ label: '复制为新案例', act: 'idx-copy', cls: 'ghost', block: true }));
    }

    const freezeState = !c
      ? ui.hint('未建案例', '先在下方向导里填写并「保存并计算」，再冻结。', 'warn')
      : frozen
        ? ui.hint('已冻结 · 只读（P-ID-05）',
          `冻结于 ${U.esc(c.frozen.at)}，hash <code class="mono">${U.esc((c.frozen.hash || '').slice(0, 16))}…</code>；`
          + '修改必须「新建案例」重新计算，旧案例永久留痕。', 'ok')
        : (dirty
          ? ui.hint('工作稿已修改', '正在看的判定是已保存案例；修改后的试算见下方输入区。冻结前请先保存。', 'warn')
          : (res.ok ? ui.hint('可冻结', '口径检查通过，冻结后写入哈希链并留痕。', 'ok')
            : ui.hint('冻结已失效', '存在硬性口径缺口（见下方检查项），修正后再冻结；不允许强制通过。', 'err')));

    const verdictCard = ui.card({
      title: c ? `${U.esc(c.id)} · ${U.esc((c.input && c.input.name) || '未命名案例')}` : '试算（尚未保存为案例）',
      hint: c ? (c.ts || '') : 'IDX-1.0',
      tone: bandTone(band.code),
      body: `${kpis}
        ${bandStrip}
        ${mrMeter}
        ${ui.kv(kvRows)}
        ${traceList.join('')}
        ${freezeState}
        ${caseActions.length ? `<div class="idx-actions">${caseActions.join('')}</div>` : ''}`
    });

    /* --- 检查项 --- */
    const hardIds = (res.blockers || []).map((b) => b.id);
    const chkRows = (res.checks || []).map((chk) => {
      const meta = CHK_META[chk.id] || { principle: 'P-ID-01', title: chk.id, gap: chk.msg, fix: '核对输入与口径' };
      const hard = hardIds.indexOf(chk.id) >= 0;
      const tone = chk.ok ? 'green' : (hard ? 'red' : 'amber');
      return `<div class="idx-chk ${tone}">
          <span class="ic">${chk.ok ? '✓' : '✗'}</span>
          <div class="cb">
            <div class="cid"><code class="mono">${U.esc(chk.id)}</code>
              <span class="badge ${tone}">${chk.ok ? '通过' : (hard ? '硬性未通过' : '未通过')}</span></div>
            <div class="cmsg">${U.esc(chk.msg)}</div>
          </div>
          <span class="chip ${chk.ok ? 'green' : tone}">${U.esc(meta.principle)}</span>
        </div>
        ${chk.ok ? '' : ui.trace({
          severity: hard ? 'red' : 'amber', principle: meta.principle,
          title: meta.title, gap: meta.gap, fix: meta.fix
        }, { review: '待复核 · 修正后重算并重新冻结' })}`;
    }).join('');

    const checksCard = ui.card({
      title: '口径检查项（六项，逐条可追溯）',
      hint: 'CHK-PRICE / MATERIAL / SAMPLE / BENCH / MED / EVIDENCE',
      body: `<div class="idx-checks">${chkRows}</div>`,
      foot: `<span class="tiny dim">硬性检查未通过 → 冻结按钮失效并留痕（不允许强制通过）。软性缺口 → 可保存但判定带降级。</span>`
    });

    /* --- 输入区（冻结后只读） --- */
    let inputCard;
    if (frozen) {
      const rows = [
        { k: '成交价 A', v: money(c.input.price) },
        { k: '样本数', v: `${(c.input.samples || []).length} 条` }
      ];
      (c.input.samples || []).forEach((s, i) => rows.push({ k: `样本 ${i + 1}`, v: `${U.esc(s.name || '未命名')} · ${money(s.price)}` }));
      (c.input.materials || []).forEach((m) => {
        rows.push({
          k: m.label || m.cat,
          v: `${money(m.amount)}${m.counted ? '' : ' <span class="chip amber">不计入</span>'}`
            + (m.evidenceId ? ` <span class="ev-id ok">${U.esc(m.evidenceId)}</span>` : ' <span class="ev-id pend">无凭证</span>')
        });
      });
      rows.push({ k: '生成成本 / 人力 / 其他', v: `${money(c.input.aiCost)} / ${money(c.input.humanCost)} / ${money(c.input.otherCost)}` });
      inputCard = ui.card({
        title: '输入（冻结后只读）',
        tone: 'amber',
        body: `<div class="idx-readonly">${ui.kv(rows)}</div>
          ${ui.hint('只读', '冻结案例的输入、输出与哈希一并锁定；改算只能新建案例，旧案例永久留痕（P-ID-05 / P-EV-01）。', 'ok')}`
      });
    } else {
      const evOptions = (state.evidence || [])
        .filter((e) => e.status !== '作废')
        .map((e) => ({ value: e.id, label: `${e.id} · ${e.name}${e.status === '已核' ? '' : '（' + e.status + '）'}` }));

      const sampleRows = (d.samples || []).map((s, i) => `<div class="idx-srow">
          <input class="input" data-act="idx-sample-name" data-i="${i}" value="${U.esc(s.name)}" placeholder="样本名称（同规格 · 无 IP 加成）" aria-label="样本 ${i + 1} 名称">
          <input class="input" type="number" min="0" step="1" data-act="idx-sample-price" data-i="${i}" value="${U.esc(s.price)}" placeholder="成交价" aria-label="样本 ${i + 1} 成交价">
          ${ui.btn({ label: '✕', act: 'idx-sample-del', cls: 'icon', data: `data-i="${i}"` })}
        </div>`).join('');

      const matRows = eng().MATERIAL_CATS.map((cat) => {
        const cell = (d.mats && d.mats[cat.id]) || {};
        const medTag = cat.id === 'med'
          ? `<span class="chip ${d.overrideMed ? 'red' : 'amber'}">${d.overrideMed ? '已计入（口径违规）' : '不计入'}</span>`
          : '<span class="chip green">计入</span>';
        return `<div class="idx-matrow">
            <div class="idx-mathead">
              <span class="ml">${U.esc(cat.label)}</span>${medTag}
            </div>
            <div class="idx-matfields">
              <input class="input" type="number" min="0" step="1" data-act="idx-mat-amount" data-cat="${cat.id}"
                value="${U.esc(cell.amount || '')}" placeholder="金额 ¥" aria-label="${U.esc(cat.label)} 金额">
              <select class="select" data-act="idx-mat-ev" data-cat="${cat.id}" aria-label="${U.esc(cat.label)} 凭证">
                <option value=""${cell.evidenceId ? '' : ' selected'}>（未绑定凭证）</option>
                ${evOptions.map((o) => `<option value="${U.esc(o.value)}"${o.value === cell.evidenceId ? ' selected' : ''}>${U.esc(o.label)}</option>`).join('')}
              </select>
            </div>
            ${cat.id === 'med' ? `<button class="btn sm idx-med-tog" data-act="idx-toggle-med">${d.overrideMed ? '恢复「不计入」口径' : '演示：把医美计入真材料（会被拦截）'}</button>` : ''}
          </div>`;
      }).join('');

      const trialLine = `<div class="idx-trial">
          <span class="tl-k">试算（未冻结，来自 engine）</span>
          <span class="tl-v">II <b>${trial.values.II == null ? '—' : U.num(trial.values.II, 2)}</b></span>
          <span class="chip ${bandTone(trial.band.code)}">${U.esc(trial.band.label)}</span>
          <span class="tl-v">M ${money(trial.values.M)}</span>
        </div>`;

      inputCard = ui.card({
        title: '输入 · 工作稿 → idiotIndex(input)',
        hint: 'IDX-1.0',
        body: `<div class="idx-form">
            ${ui.field({ label: '案例名称', input: ui.input({ act: 'idx-name', value: d.name, placeholder: '例：《城市记忆》企业定制短片' }) })}
            ${ui.field({
              label: '成交价 A（元，含税）', required: true,
              input: ui.input({ act: 'idx-price', type: 'number', min: 0, step: '1', value: d.price, placeholder: '24000' }),
              help: '必须是真实成交价（不是报价），须有合同或收款凭证'
            })}
            <div class="idx-block">
              <div class="idx-blockhd"><span>对标样本（同规格、无 IP 加成，需 ≥3 条）</span><span class="tiny dim">B 取中位数</span></div>
              ${sampleRows}
              <div>${ui.btn({ label: '＋ 添加样本', act: 'idx-sample-add', cls: 'ghost', block: true })}</div>
            </div>
            ${ui.field({
              label: '对标基准价 B（可选，留空 = 样本中位数）',
              input: ui.input({ act: 'idx-bench', type: 'number', min: 0, step: '1', value: d.benchmark, placeholder: '留空自动取中位数' })
            })}
            <div class="idx-block">
              <div class="idx-blockhd"><span>真材料投入（逐笔金额 + 凭证证据 ID）</span><span class="tiny dim">医美不计入</span></div>
              ${matRows}
            </div>
            ${ui.field({ label: '生成成本（AI，单独计 · P-AI-02）', input: ui.input({ act: 'idx-ai', type: 'number', min: 0, step: '1', value: d.aiCost, placeholder: '260' }) })}
            ${ui.field({ label: '人力工时折算（元，不进指数分母）', input: ui.input({ act: 'idx-human', type: 'number', min: 0, step: '1', value: d.humanCost, placeholder: '6000' }) })}
            ${ui.field({ label: '其他成本（元）', input: ui.input({ act: 'idx-other', type: 'number', min: 0, step: '1', value: d.otherCost, placeholder: '300' }) })}
          </div>
          ${trialLine}
          <div class="idx-actions">
            ${ui.btn({ label: '保存并计算（新建案例）', act: 'idx-save', cls: 'primary', block: true })}
          </div>`,
        foot: `<span class="tiny dim">保存后案例进入「未冻结」状态；口径检查全过才可冻结。冻结 = 写入 ${U.esc(eng().FORMULA.idx)} + 输入哈希 + 审计链。</span>`
      });
    }

    /* --- 案例列表 --- */
    const list = ((state.indexCalc || {}).cases) || [];
    const listCard = ui.card({
      title: '案例列表',
      hint: `${list.length} 个`,
      tight: true,
      body: list.length
        ? `<div class="idx-caselist">${list.map((x) => {
          const b = (x.result && x.result.band) || {};
          const on = c && x.id === c.id;
          return `<button class="idx-case${on ? ' on' : ''}" data-act="idx-open-case" data-id="${U.esc(x.id)}">
              <span class="ic-id mono">${U.esc(x.id)}</span>
              <span class="ic-name">${U.esc((x.input && x.input.name) || '未命名')}</span>
              <span class="ic-num">II ${x.result && x.result.values.II != null ? U.num(x.result.values.II, 2) : '—'}</span>
              <span class="chip ${bandTone(b.code)}">${U.esc(b.label || '—')}</span>
              <span class="ic-lock">${x.frozen ? '🔒' : '·'}</span>
            </button>`;
        }).join('')}</div>`
        : ui.empty('还没有案例', '填写上方工作稿并「保存并计算」'),
      foot: `<span class="tiny dim">点击切换；已冻结案例只读，修改请复制为新案例。</span>`
    });

    /* --- 原理说明 --- */
    const ruleCard = ui.card({
      title: '口径与判定带（IDX-1.0）',
      tone: 'blue',
      body: `<div class="idx-bands">
          ${[['II < 1', '红 · 溢价不足', 'P-ID-02', 'red'], ['1 – 1.8', '琥珀 · 溢价偏薄', 'P-ID-01', 'amber'],
        ['1.8 – 4.5', '绿 · 健康区间', 'P-ID-01', 'green'], ['> 4.5', '琥珀 · 溢价异常', 'P-ID-03', 'amber'],
        ['样本 < 3', '不得判定', 'P-ID-01', 'amber']].map((r) => `<div class="idx-bandrow">
              <span class="br">${r[0]}</span><span class="bl ${r[3]}">${r[1]}</span><span class="chip">${r[2]}</span>
            </div>`).join('')}
        </div>
        ${ui.hint('口径红线', '医美、纯装修性支出不计入真材料投入（P-L5-03 / P-ID-04）；每笔真材料必须有凭证；'
        + '计算必须冻结并导出复算包，第三方用 <code class="mono">tools/recompute.mjs</code> 独立复算（P-ID-05）。', 'warn')}`
    });

    return `<div class="view idx-view">
      ${head}
      ${verdictCard}
      ${checksCard}
      ${inputCard}
      ${listCard}
      ${ruleCard}
    </div>`;
  }

  /* ------------------------------------------------------------ 动作 */
  function d() { return ensureDraft(IPM.store.state); }

  IPM.registerView({
    id: 'index-calc',
    title: '白痴指数',
    short: '指数',
    icon: '指',
    group: 'more',
    moreGroup: '检测与画布',
    badge: (s) => {
      const c = activeCase(s);
      if (!c) return '';
      if (c.frozen) return '锁';
      return c.result && c.result.ok ? '可冻' : '!';
    },

    render,
    mount() { /* 无一次性初始化 */ },

    actions: {
      /* 添加 / 删除样本 */
      'idx-sample-add'(el, ctx) {
        const dd = d(); dd.samples = dd.samples || [];
        dd.samples.push({ name: '', price: '' });
        return { render: false };
      },
      'idx-sample-del'(el) {
        const i = Number(el.getAttribute('data-i'));
        const dd = d();
        if (!dd.samples || dd.samples.length <= 1) { IPM.ui.toast('至少保留 1 条样本', 'err'); return { render: false }; }
        dd.samples.splice(i, 1);
      },

      /* 演示：把医美计入真材料 → 必须被引擎拦截（CHK-MED）并留痕 */
      'idx-toggle-med'(el, ctx) {
        const dd = d();
        dd.overrideMed = !dd.overrideMed;
        if (dd.overrideMed) {
          ctx.patch((s) => {
            IPM.ledger.audit(s, {
              action: 'index.reject', target: 'CHK-MED',
              detail: { reason: '尝试把医美类支出计入真材料投入', principle: 'P-ID-04', formulaId: eng().FORMULA.idx }
            });
          });
          IPM.ui.toast('医美已计入 → 触发口径违规（CHK-MED），冻结失效', 'err');
          return { render: false };
        }
        return { render: false };
      },

      /* 保存工作稿为新案例（改算必须新建案例，体现 P-ID-05） */
      'idx-save'(el, ctx) {
        const dd = d();
        const input = draftInput(dd);
        if (!(input.price > 0)) { IPM.ui.toast('请先填写成交价 A', 'err'); return { render: false }; }
        const cases = (IPM.store.state.indexCalc && IPM.store.state.indexCalc.cases) || [];
        let no = cases.length + 1, id = 'IDX-' + String(no).padStart(3, '0');
        while (cases.some((x) => x.id === id)) { no++; id = 'IDX-' + String(no).padStart(3, '0'); }
        input.caseId = id;
        const result = eng().idiotIndex(input);
        ctx.patch((s) => {
          s.indexCalc = s.indexCalc || { cases: [], activeId: '' };
          s.indexCalc.cases = s.indexCalc.cases || [];
          s.indexCalc.cases.push({ id, ts: U.ts(), input, result, frozen: null });
          s.indexCalc.activeId = id;
          IPM.ledger.audit(s, {
            action: 'index.calc', target: id,
            detail: {
              formulaId: result.formulaId, II: result.values.II, A: result.values.A,
              B: result.values.B, M: result.values.M, samples: result.inputs.sampleCount,
              band: result.band.code, ok: result.ok
            }
          });
        });
        IPM.ui.toast(`已保存案例 ${id}（未冻结）`, 'ok');
        return { render: false };
      },

      /* 冻结计算：写入 case.frozen + 审计；硬性口径缺口则拒绝并留痕 */
      'idx-freeze'(el, ctx) {
        const st = IPM.store.state;
        const c = activeCase(st);
        if (!c) { IPM.ui.toast('请先保存案例', 'err'); return { render: false }; }
        if (c.frozen) { IPM.ui.toast('该案例已冻结（P-ID-05），改算请新建案例', 'err'); return { render: false }; }
        const dd = ensureDraft(st);
        if (draftDirty(c, dd)) {
          IPM.ui.toast('工作稿与已保存案例不一致：请先「保存并计算」', 'err');
          return { render: false };
        }
        const res = eng().idiotIndex(c.input);
        if (!res.ok) {
          const ids = (res.blockers || []).map((b) => b.id);
          ctx.patch((s) => {
            IPM.ledger.audit(s, {
              action: 'index.reject', target: c.id,
              detail: { reason: '硬性口径检查未通过，拒绝冻结', blockers: ids, band: res.band.code }
            });
          });
          IPM.ui.toast('拒绝冻结：' + (ids.join(' / ') || '口径未通过'), 'err');
          return { render: false };
        }
        const hash = IPM.hash.sha256(U.canon(c.input));
        ctx.patch((s) => {
          const cc = (s.indexCalc.cases || []).find((x) => x.id === c.id);
          if (!cc) return;
          cc.result = res;
          cc.frozen = { at: U.ts(), hash, formulaId: res.formulaId };
          IPM.ledger.audit(s, {
            action: 'index.freeze', target: cc.id,
            detail: {
              formulaId: res.formulaId, II: res.values.II, A: res.values.A, B: res.values.B,
              M: res.values.M, hash, band: res.band.code, samples: res.inputs.sampleCount
            }
          });
        });
        IPM.ui.toast('已冻结：哈希与审计已写入', 'ok');
        return { render: false };
      },

      /* 复制为新案例（冻结后唯一改算入口） */
      'idx-copy'(el, ctx) {
        const st = IPM.store.state;
        const c = activeCase(st);
        const dd = ensureDraft(st);
        const base = c ? U.clone(c.input) : draftInput(dd);
        const cases = (st.indexCalc && st.indexCalc.cases) || [];
        let no = cases.length + 1, id = 'IDX-' + String(no).padStart(3, '0');
        while (cases.some((x) => x.id === id)) { no++; id = 'IDX-' + String(no).padStart(3, '0'); }
        base.caseId = id;
        const result = eng().idiotIndex(base);
        ctx.patch((s) => {
          s.indexCalc = s.indexCalc || { cases: [], activeId: '' };
          s.indexCalc.cases = s.indexCalc.cases || [];
          s.indexCalc.cases.push({ id, ts: U.ts(), input: base, result, frozen: null });
          s.indexCalc.activeId = id;
          IPM.ledger.audit(s, {
            action: 'index.revise', target: id,
            detail: { from: c ? c.id : '', reason: '冻结后改算必须新建案例（P-ID-05）', formulaId: result.formulaId }
          });
        });
        IPM.ui.toast(`已新建案例 ${id}（输入已复制，可改算）`, 'ok');
        return { render: false };
      },

      /* 导出复算包（可交 tools/recompute.mjs 独立复算） */
      'idx-export'(el, ctx) {
        const st = IPM.store.state;
        const c = activeCase(st);
        if (!c) { IPM.ui.toast('没有可导出的案例', 'err'); return { render: false }; }
        const pkg = IPM.exports.indexPackage(st);
        const name = `${pkg.formulaId}-${c.id}-recompute.json`;
        IPM.ui.download(name, JSON.stringify(pkg, null, 2), 'application/json');
        ctx.patch((s) => {
          IPM.ledger.audit(s, {
            action: 'index.export', target: c.id,
            detail: { file: name, formulaId: pkg.formulaId, frozen: !!c.frozen }
          });
        });
        IPM.ui.toast('已导出 ' + name, 'ok');
        return { render: false };
      },

      /* 切换案例 */
      'idx-open-case'(el, ctx) {
        const id = el.getAttribute('data-id');
        ctx.patch((s) => { s.indexCalc = s.indexCalc || { cases: [], activeId: '' }; s.indexCalc.activeId = id; });
        return { render: false };
      }
    },

    inputs: {
      'idx-name'(el) { d().name = el.value; return { render: false }; },
      'idx-price'(el) { d().price = el.value; return { render: false }; },
      'idx-sample-name'(el) {
        const i = Number(el.getAttribute('data-i')); const dd = d();
        dd.samples[i] = dd.samples[i] || { name: '', price: '' };
        dd.samples[i].name = el.value;
        return { render: false };
      }
    },

    changes: {
      'idx-name'(el) { d().name = el.value; },
      'idx-price'(el) { d().price = el.value; },
      'idx-bench'(el) { d().benchmark = el.value; },
      'idx-ai'(el) { d().aiCost = el.value; },
      'idx-human'(el) { d().humanCost = el.value; },
      'idx-other'(el) { d().otherCost = el.value; },
      'idx-sample-name'(el) {
        const i = Number(el.getAttribute('data-i')); const dd = d();
        dd.samples[i] = dd.samples[i] || { name: '', price: '' };
        dd.samples[i].name = el.value;
      },
      'idx-sample-price'(el) {
        const i = Number(el.getAttribute('data-i')); const dd = d();
        dd.samples[i] = dd.samples[i] || { name: '', price: '' };
        dd.samples[i].price = el.value;
      },
      'idx-mat-amount'(el) {
        const cat = el.getAttribute('data-cat'); const dd = d();
        dd.mats = dd.mats || {};
        dd.mats[cat] = dd.mats[cat] || { amount: '', evidenceId: '' };
        dd.mats[cat].amount = el.value;
      },
      'idx-mat-ev'(el) {
        const cat = el.getAttribute('data-cat'); const dd = d();
        dd.mats = dd.mats || {};
        dd.mats[cat] = dd.mats[cat] || { amount: '', evidenceId: '' };
        dd.mats[cat].evidenceId = el.value;
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
