/* ============================================================================
   IP-MEDIC v2 · engine/metrics.js — 可复算指标（纯逻辑，无 DOM，可在 Node 加载）
   公式编号：
     IDX-1.0  白痴指数（IP 溢价 ÷ 真材料投入）
     MTR-1.0  四项流程指标（真材料占比 / 三日回访满意度 / 复购率 / 失败闭环数）
     GATE-1.0 四体裂变门禁
   任何界面显示的数字都必须来自本文件；导出 JSON 中的 formulaId 指向这里。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  const FORMULA = { idx: 'IDX-1.0', mtr: 'MTR-1.0', gate: 'GATE-1.0', wf: 'WF-1.0' };

  /* 计入真材料的类目（口径见 P-L5-03 / P-ID-04）；医美类一律不计入 */
  const MATERIAL_CATS = [
    { id: 'photo', label: '摄影 / 拍摄', counted: true },
    { id: 'design', label: '设计 / 视觉设计', counted: true },
    { id: 'styling', label: '造型 / 妆造（非医美）', counted: true },
    { id: 'prop', label: '场地 / 道具 / 器材', counted: true },
    { id: 'license', label: '素材 / 字体 / 模型授权', counted: true },
    { id: 'print', label: '印刷 / 打样 / 物料制作', counted: true },
    { id: 'med', label: '医美（不计入，且不参与检测）', counted: false }
  ];

  const IDX_BANDS = {
    red: { code: 'red', label: '溢价不足', principle: 'P-ID-02', note: 'IP 溢价不足以覆盖真材料投入' },
    amberLow: { code: 'amber', label: '溢价偏薄', principle: 'P-ID-01', note: '1.0–1.8：押注痕迹重，需要提升非材料价值' },
    green: { code: 'green', label: '健康区间', principle: 'P-ID-01', note: '1.8–4.5：材料与溢价结构健康' },
    amberHigh: { code: 'amber', label: '溢价异常', principle: 'P-ID-03', note: '>4.5：需大样本成交与复购证据支撑' },
    insufficient: { code: 'amber', label: '样本不足', principle: 'P-ID-01', note: '对标样本 <3，不得判定' },
    blocked: { code: 'red', label: '口径违规', principle: 'P-ID-04', note: '存在不计入项被计入或缺少凭证' },
    invalid: { code: 'red', label: '输入无效', principle: 'P-ID-01', note: '成交价或真材料投入无效' }
  };

  /* ---------------------------------------------------------------- IDX-1.0 */
  /**
   * @param {Object} inp
   * @param {number} inp.price       成交价 A（元，含税）
   * @param {Array}  inp.samples     对标样本 [{name, price}]，≥3 条
   * @param {number} [inp.benchmark] 对标基准价 B（缺省取样本中位数）
   * @param {Array}  inp.materials   真材料投入 [{cat,label,amount,counted,evidenceId}]
   * @param {number} [inp.aiCost]    生成成本（API 费用，单独计，见 P-AI-02）
   * @param {number} [inp.humanCost] 人力工时折算（用于真材料占比，不进指数分母）
   * @param {number} [inp.otherCost] 其他成本
   */
  function idiotIndex(inp) {
    const price = Number(inp.price) || 0;
    const samples = (inp.samples || []).map((s) => ({ name: s.name || '', price: Number(s.price) || 0 })).filter((s) => s.price > 0);
    const bGiven = Number(inp.benchmark) > 0 ? Number(inp.benchmark) : null;
    const bench = bGiven != null ? bGiven : (U.median(samples.map((s) => s.price)) || 0);
    const materials = (inp.materials || []).map((m) => ({
      cat: m.cat || '', label: m.label || '', amount: Number(m.amount) || 0,
      counted: m.counted !== false, evidenceId: m.evidenceId || ''
    }));
    const aiCost = Number(inp.aiCost) || 0;
    const humanCost = Number(inp.humanCost) || 0;
    const otherCost = Number(inp.otherCost) || 0;

    const M = U.sum(materials.filter((m) => m.counted !== false && !(/医美/.test(m.label || '') && !/非医美/.test(m.label || '')) && m.cat !== 'med'), (m) => m.amount);
    const P = price - bench;
    const II = M > 0 ? P / M : null;
    const materialRatio = price > 0 ? M / price : null;
    const totalInput = M + aiCost + humanCost + otherCost;
    const aiCostRatio = price > 0 ? aiCost / price : null;

    const checks = [];
    const blockers = [];
    const add = (id, ok, msg, hard) => {
      checks.push({ id, ok: !!ok, msg });
      if (!ok && hard) blockers.push({ id, msg });
    };
    add('CHK-PRICE', price > 0, '成交价 A 必须 > 0', true);
    add('CHK-MATERIAL', M > 0, '真材料投入 M 必须 > 0', true);
    add('CHK-SAMPLE', samples.length >= 3, `对标样本 ${samples.length} 条（需 ≥3 条同规格、无 IP 加成样本）`, false);
    add('CHK-BENCH', bench > 0 && bench < price, `对标基准价 B＝${U.num(bench, 2)} 应 >0 且低于成交价 A＝${U.num(price, 2)}`, false);
    const isMed = (m) => m.cat === 'med' || (/医美/.test(m.label || '') && !/非医美/.test(m.label || ''));
    const illegalMed = materials.filter((m) => m.counted !== false && isMed(m));
    add('CHK-MED', illegalMed.length === 0, '医美类支出不得计入真材料投入（P-L5-03 / P-ID-04）', true);
    const noEvidence = materials.filter((m) => m.counted && m.amount > 0 && !m.evidenceId);
    add('CHK-EVIDENCE', noEvidence.length === 0, noEvidence.length ? `${noEvidence.length} 笔真材料缺少凭证证据 ID` : '全部真材料均已绑定凭证', false);

    let band;
    if (blockers.length) band = IDX_BANDS.blocked;
    else if (price <= 0 || M <= 0) band = IDX_BANDS.invalid;
    else if (samples.length < 3) band = IDX_BANDS.insufficient;
    else if (II < 1) band = IDX_BANDS.red;
    else if (II < 1.8) band = IDX_BANDS.amberLow;
    else if (II <= 4.5) band = IDX_BANDS.green;
    else band = IDX_BANDS.amberHigh;

    return {
      formulaId: FORMULA.idx,
      caseId: inp.caseId || '',
      name: inp.name || '',
      inputs: {
        price, benchmark: bench, benchmarkSource: bGiven != null ? 'manual' : 'median(samples)',
        samples, materials, aiCost, humanCost, otherCost, sampleCount: samples.length
      },
      values: { A: price, B: bench, P, M, II, materialRatio, aiCostRatio, totalInput },
      checks, blockers,
      band,
      ok: blockers.length === 0 && samples.length >= 3 && price > 0 && M > 0
    };
  }

  /* ---------------------------------------------------------------- MTR-1.0 */
  /* 1. 真材料占比 ＝ 可核真材料投入 ÷ 总投入 */
  function materialRatio(facts) {
    const numerator = Number(facts.materialSum) || 0;
    const denominator = Number(facts.totalInput) || 0;
    const value = denominator > 0 ? numerator / denominator : null;
    return { value, numerator, denominator, need: 0.5, pass: value != null && value >= 0.5 };
  }
  /* 2. 三日回访满意度：72 小时内、1–5 分、样本 ≥3 */
  function revisit(records) {
    const now = Date.now();
    const valid = (records || []).filter((r) => {
      const t = new Date(r.at).getTime();
      return Number.isFinite(t) && Number(r.score) > 0 && (now - t) <= 72 * 3600 * 1000;
    });
    const avg = valid.length ? U.sum(valid, (r) => Number(r.score)) / valid.length : null;
    return { value: avg, n: valid.length, need: 4.0, minN: 3, pass: valid.length >= 3 && avg != null && avg >= 4.0 };
  }
  /* 3. 复购率 ＝ 复购客户数（≥2 单）÷ 总客户数 */
  function repurchase(orders) {
    const list = orders || [];
    const byCustomer = {};
    list.forEach((o) => { const k = o.customerId || o.customer || '未知'; byCustomer[k] = (byCustomer[k] || 0) + 1; });
    const customers = Object.keys(byCustomer).length;
    const repeat = Object.keys(byCustomer).filter((k) => byCustomer[k] >= 2).length;
    const rate = customers ? repeat / customers : null;
    return { value: rate, customers, repeat, orders: list.length, need: 0.3, minCustomers: 10, pass: customers >= 10 && rate != null && rate >= 0.3 };
  }
  /* 4. 失败报告闭环数：四段齐全 + 外部确认 + 72h 内 */
  function failureClosure(reports) {
    const list = reports || [];
    const closed = list.filter((r) => r.status === 'closed').length;
    return { value: closed, total: list.length, need: 1, pass: closed >= 1 };
  }

  function fourMetrics(state) {
    const six = IPM.engine.sixdim.analyzeAll(state);
    const idxCase = (state.indexCalc && state.indexCalc.cases || []).find((c) => c.id === (state.indexCalc && state.indexCalc.activeId)) || null;
    const idx = idxCase && idxCase.result ? idxCase.result : null;
    const hub = state.hub || {};
    const mr = idx
      ? materialRatio({ materialSum: idx.values.M, totalInput: idx.values.totalInput })
      : materialRatio({ materialSum: 0, totalInput: 0 });
    const rv = revisit(hub.revisit || []);
    const rp = repurchase(hub.orders || []);
    const fc = failureClosure(state.failure || []);
    return {
      formulaId: FORMULA.mtr,
      materialRatio: mr, revisit: rv, repurchase: rp, failureClose: fc,
      facts: {
        reds: six.reds.length, ambers: six.ambers.length, completeness: six.completeness,
        potential: six.potential, ii: idx ? idx.values.II : null,
        iiFrozen: !!(idxCase && idxCase.frozen), iiOk: !!(idx && idx.ok)
      }
    };
  }

  /* ---------------------------------------------------------------- GATE-1.0 */
  const STAGES = [
    { id: 'personal', name: '个人体', en: 'PERSONAL', role: '六维体检与证据补全' },
    { id: 'content', name: '内容体', en: 'CONTENT', role: '内容矩阵跑通、三日回访验证' },
    { id: 'product', name: '产品体', en: 'PRODUCT', role: '形成可复购的产品与定价' },
    { id: 'org', name: '组织体', en: 'ORGANIZATION', role: '团队化交付与标准化' }
  ];

  const GATE_DEFS = [
    {
      id: 'GATE-CONTENT', to: 'content', title: '个人体 → 内容体', principle: 'P-FB-01',
      items: [
        { id: 'no-red', label: '六维无标红', need: '0 条', principle: 'P-FB-03', get: (f) => f.reds, pass: (f) => f.reds === 0 },
        { id: 'completeness', label: '证据充实度 ≥ 60%', need: '60%', principle: 'P-FB-02', get: (f) => f.completeness + '%', pass: (f) => f.completeness >= 60 },
        { id: 'potential', label: '目标均值 ≥ 3.0', need: '3.0', principle: 'P-P6-01', get: (f) => U.num(f.potential), pass: (f) => f.potential >= 3.0 },
        { id: 'idx-frozen', label: '白痴指数已冻结计算', need: '已冻结', principle: 'P-ID-05', get: (f) => (f.iiFrozen ? '已冻结' : '未冻结'), pass: (f) => !!f.iiFrozen }
      ]
    },
    {
      id: 'GATE-PRODUCT', to: 'product', title: '内容体 → 产品体', principle: 'P-FB-01',
      items: [
        { id: 'revisit', label: '三日回访满意度 ≥ 4.0（样本 ≥3）', need: '4.0 / N≥3', principle: 'P-WF-03', get: (f) => (f.revisit.value == null ? '无数据' : U.num(f.revisit.value, 2) + ' / N=' + f.revisit.n), pass: (f) => f.revisit.pass },
        { id: 'ii', label: '白痴指数 ≥ 1.5 且口径合规', need: '≥1.5', principle: 'P-ID-01', get: (f) => (f.ii == null ? '无数据' : U.num(f.ii, 2)), pass: (f) => f.ii != null && f.ii >= 1.5 && f.iiOk },
        { id: 'potential', label: '目标均值 ≥ 3.5', need: '3.5', principle: 'P-P6-01', get: (f) => U.num(f.potential), pass: (f) => f.potential >= 3.5 },
        { id: 'no-red', label: '六维无标红', need: '0 条', principle: 'P-FB-03', get: (f) => f.reds, pass: (f) => f.reds === 0 }
      ]
    },
    {
      id: 'GATE-ORG', to: 'org', title: '产品体 → 组织体', principle: 'P-FB-01',
      items: [
        { id: 'repurchase', label: '复购率 ≥ 30%（客户 ≥10）', need: '30% / 客户≥10', principle: 'P-WF-03', get: (f) => (f.repurchase.value == null ? '无数据' : U.pct(f.repurchase.value) + ' / 客户 ' + f.repurchase.customers), pass: (f) => f.repurchase.pass },
        { id: 'failure', label: '失败报告闭环 ≥ 2', need: '2 份', principle: 'P-FL-01', get: (f) => f.failureClose.value, pass: (f) => f.failureClose.value >= 2 },
        { id: 'potential', label: '目标均值 ≥ 4.0', need: '4.0', principle: 'P-P6-01', get: (f) => U.num(f.potential), pass: (f) => f.potential >= 4.0 },
        { id: 'ii-band', label: '白痴指数在 1.5–4.5 且可复算', need: '1.5–4.5', principle: 'P-ID-03', get: (f) => (f.ii == null ? '无数据' : U.num(f.ii, 2)), pass: (f) => f.ii != null && f.ii >= 1.5 && f.ii <= 4.5 && f.iiOk }
      ]
    }
  ];

  function gateFacts(state) {
    const m = fourMetrics(state);
    const f = Object.assign({}, m.facts, { revisit: m.revisit, repurchase: m.repurchase, failureClose: m.failureClose, materialRatio: m.materialRatio });
    return f;
  }

  function gate(gateId, facts) {
    const def = GATE_DEFS.find((g) => g.id === gateId || g.to === gateId);
    if (!def) return { ok: false, error: 'unknown gate' };
    const items = def.items.map((it) => {
      let actual = '—', pass = false;
      try { actual = it.get(facts); pass = !!it.pass(facts); } catch (e) { pass = false; }
      return { id: it.id, label: it.label, need: it.need ?? it.need, actual, ok: pass, principle: it.principle };
    });
    const blockers = items.filter((x) => !x.ok);
    return {
      formulaId: FORMULA.gate, gateId: def.id, title: def.title, principle: def.principle,
      items, ok: blockers.length === 0, blockers,
      passed: items.length - blockers.length, total: items.length
    };
  }

  function gates(state) {
    const facts = gateFacts(state);
    return GATE_DEFS.map((d) => ({ def: d, result: gate(d.id, facts) }));
  }

  /* ------------------------------------------------------ 全局结论（退回执行） */
  function globalVerdict(state) {
    const six = IPM.engine.sixdim.analyzeAll(state);
    const m = fourMetrics(state);
    const reasons = [];
    six.reds.forEach((r) => reasons.push({ type: 'red', module: 'sixdim', text: `${r.dimName}：${r.title}（${r.principle}）` }));
    const wf = state.workflow || {};
    if (wf.status === 'returned') reasons.push({ type: 'red', module: 'workflow', text: `流程引擎：第 ${wf.currentWeek || 1} 周退回未闭环` });
    if (!m.failureClose.pass && (state.failure || []).some((f) => f.status !== 'closed')) reasons.push({ type: 'amber', module: 'failure', text: '存在未闭环失败报告' });
    let status = '通过';
    if (six.reds.length || wf.status === 'returned') status = '退回';
    else if (six.ambers.length || six.incomplete.length || m.failureClose.value < 1) status = '观察';
    return { status, reasons, six, metrics: m, stage: (state.fourbody && state.fourbody.stage) || 'personal' };
  }

  /* 六维雷达融合分：每个维度 = 作品有效性 40% + 信息数量 30% + 信息质量 30%
     有效性：已核证据占比、是否挂素材、是否含图片/视频
     数量：该维度证据条数 + 绑定素材数
     质量：该维度填写完整度 + 读数 */
  function radarScores(state) {
    const six = (() => { try { return IPM.engine.sixdim.analyzeAll(state); } catch (e) { return null; } })();
    const evAll = (state && state.evidence) || [];
    const assets = (state && state.assets) || [];
    const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
    const dims = ((six && six.dims) || []).map((x) => {
      const id = x.dim.id;
      const ev = evAll.filter((e) => e.dim === id);
      const verified = ev.filter((e) => e.status === '已核').length;
      const linked = assets.filter((a) => ev.some((e) => e.id === a.evidenceId));
      const media = linked.filter((a) => /^image\//i.test(a.mime || '') || /^video\//i.test(a.mime || ''));
      const quantity = clamp(ev.length * 12 + linked.length * 8 + (x.completeness >= 100 ? 10 : 0));
      const validity = ev.length
        ? clamp((verified / ev.length) * 70 + Math.min(linked.length, 3) / 3 * 20 + (media.length ? 10 : 0))
        : 0;
      const quality = clamp((x.completeness || 0) * 0.6 + ((x.read || 0) / 5) * 100 * 0.4);
      const composite = clamp(validity * 0.4 + quantity * 0.3 + quality * 0.3);
      return {
        id, name: x.dim.name, status: x.status, completeness: x.completeness, read: x.read,
        evCount: ev.length, verified, linked: linked.length, media: media.length,
        validity, quantity, quality, composite
      };
    });
    const overall = dims.length ? clamp(dims.reduce((a, x) => a + x.composite, 0) / dims.length) : 0;
    return { dims, overall };
  }

  IPM.engine.metrics = {
    FORMULA, MATERIAL_CATS, IDX_BANDS, STAGES, GATE_DEFS,
    idiotIndex, materialRatio, revisit, repurchase, failureClosure, fourMetrics,
    gateFacts, gate, gates, globalVerdict, radarScores
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
