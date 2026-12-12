/* ============================================================================
   IP-MEDIC v2 · engine/workflow.js — 六周流程状态机 + 四段式失败报告判定
   规格编号 WF-1.0 / FL-1.0（纯逻辑，无 DOM，可在 Node 中加载）
   硬规则（不可绕过）：
     · 每周有复核窗口；窗口到期未提交复核 → 自动退回（P-WF-01）
     · 退回必须留下五要素：触发指标 / 证据缺口 / 整改动作 / 责任人 / 再提交时间；
       缺任一项不得关闭退回（P-WF-02）
     · 任何「跳过 / 强制推进」请求只产生一条 gate.reject 审计记录，状态不变（P-FB-01）
     · 失败报告四段式缺一段不闭环（P-FL-01）；外部确认须在事件后 72h 内（P-FL-02）
   调用约定：
     · 读函数（weekMeta / checkpoint / openReturn / failureGate …）不修改 state
     · 写函数（start / review / advance / requestSkip / forceAdvance / markReturned /
       closeReturn / overdueScan）在传入 state 上就地修改，并写入 IPM.ledger 审计链；
       调用方必须包在 IPM.store.patch() 里，保证持久化与重渲染。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  const FORMULA = 'WF-1.0';
  const FL_FORMULA = 'FL-1.0';
  const WEEK_DAYS = 7;
  const HOUR = 3600000;
  const DAY_MS = 86400000;
  const VERIFY_WINDOW_HOURS = 72;

  /* ---------------------------------------------------------------- 六周配置 */
  /* metrics  → 来自 IPM.engine.metrics.fourMetrics(state) 的四项指标
     checks   → 来自交付物 / 指标的附加硬校验（同样由本引擎计算，不在视图手算）
     reviewWindowDays → 复核窗口（自然日） */
  const WEEKS = [
    {
      id: 'W1', name: '真材料盘点', goal: '把作品、相册、奖状变成可核证据',
      deliverable: '证据柜 ≥6 条已核（真材料凭证齐全）',
      metrics: ['materialRatio'], checks: ['evidenceCount'], reviewWindowDays: 7, principle: 'P-WF-03'
    },
    {
      id: 'W2', name: '身份与边界', goal: '反人设校验 + IPC L1/L2 回指原理',
      deliverable: 'L1、L2 均绑定原理与已核证据',
      metrics: [], checks: ['canvasL12'], reviewWindowDays: 7, principle: 'P-CV-01'
    },
    {
      id: 'W3', name: '内容体验证', goal: '内容矩阵 + 三日回访',
      deliverable: '72h 回访 ≥3 份且满意度 ≥4.0；内容由真材料支撑',
      metrics: ['revisit', 'materialRatio'], checks: [], reviewWindowDays: 7, principle: 'P-WF-03'
    },
    {
      id: 'W4', name: '定价与指数', goal: '冻结一次白痴指数',
      deliverable: '指数可复算 + 材料凭证齐全',
      metrics: ['materialRatio'], checks: ['indexFrozen'], reviewWindowDays: 7, principle: 'P-ID-05'
    },
    {
      id: 'W5', name: '复购与门禁', goal: '复购率与四体门禁',
      deliverable: '复购率 ≥30% 且客户 ≥10',
      metrics: ['repurchase'], checks: [], reviewWindowDays: 7, principle: 'P-WF-03'
    },
    {
      id: 'W6', name: '失败复盘与归档', goal: '失败报告四段闭环',
      deliverable: '闭环 ≥1 份（四段齐全 + 72h 内外部确认）',
      metrics: ['failureClose'], checks: [], reviewWindowDays: 7, principle: 'P-FL-01'
    }
  ];

  /* 退回五要素（顺序即表单顺序） */
  const RETURN_FIELDS = [
    { key: 'triggerMetric', label: '触发指标' },
    { key: 'evidenceGap', label: '证据缺口' },
    { key: 'fixAction', label: '整改动作' },
    { key: 'owner', label: '责任人' },
    { key: 'resubmitAt', label: '再提交时间' }
  ];

  /* 失败报告四段式（P-FL-01） */
  const FOUR_SECTIONS = [
    { key: 'hypothesis', label: '假设' },
    { key: 'action', label: '行动' },
    { key: 'evidence', label: '证据' },
    { key: 'attribution', label: '归因修正' }
  ];

  const STATUS_LABEL = { 'not-started': '未开始', active: '进行中', returned: '已退回', done: '已完成' };

  /* ------------------------------------------------------------------ 小工具 */
  const wfOf = (state) => (state && state.workflow) || {};
  const weekOfNum = (n) => WEEKS[((Number(n) || 1) - 1)] || WEEKS[0];
  const parseTs = (v) => {
    if (!v) return null;
    const t = new Date(v).getTime();
    return Number.isFinite(t) ? t : null;
  };
  const str = (v) => String(v == null ? '' : v).trim();
  const clip = (v, n) => { const s = str(v); return s.length > (n || 400) ? s.slice(0, n || 400) + '…' : s; };
  const num = (v, d) => (v == null || !Number.isFinite(Number(v)) ? null : Number(Number(v).toFixed(d == null ? 4 : d)));
  const statusLabel = (s) => STATUS_LABEL[s] || s || '未知';

  function metricSnapshot(m) {
    m = m || {};
    const mr = m.materialRatio || {}, rv = m.revisit || {}, rp = m.repurchase || {}, fc = m.failureClose || {};
    return {
      formulaId: 'MTR-1.0',
      materialRatio: num(mr.value), materialRatioPass: !!mr.pass,
      revisit: num(rv.value), revisitN: rv.n == null ? null : Number(rv.n), revisitPass: !!rv.pass,
      repurchase: num(rp.value), repurchaseCustomers: rp.customers == null ? null : Number(rp.customers), repurchasePass: !!rp.pass,
      failureClose: fc.value == null ? null : Number(fc.value), failureClosePass: !!fc.pass
    };
  }

  function ensure(state) {
    const wf = state.workflow || (state.workflow = {});
    wf.config = Object.assign({ weeks: WEEKS.length, passLine: 60 }, wf.config || {});
    wf.currentWeek = Math.min(Math.max(Number(wf.currentWeek) || 1, 1), WEEKS.length);
    wf.status = wf.status || 'not-started';
    wf.weeks = Array.isArray(wf.weeks) ? wf.weeks : [];
    wf.gateLog = Array.isArray(wf.gateLog) ? wf.gateLog : [];
    wf.returns = Array.isArray(wf.returns) ? wf.returns : [];
    WEEKS.forEach((w, i) => {
      let rec = wf.weeks.find((x) => x && x.id === w.id);
      if (!rec) {
        rec = { id: w.id, name: w.name, goal: w.goal, deliverable: w.deliverable, status: 'todo', reviewedAt: null };
        wf.weeks.push(rec);
      }
      if (!rec.status) rec.status = i + 1 === wf.currentWeek ? 'active' : 'todo';
      rec.name = rec.name || w.name;
    });
    return wf;
  }

  function weekRecord(wf, id) {
    return (wf.weeks || []).find((x) => x && x.id === id) || null;
  }

  /* ------------------------------------------------------------ 周元信息（读） */
  function weekMeta(state) {
    const wf = wfOf(state);
    const start = wf.startedAt ? parseTs(wf.startedAt) : null;
    const now = Date.now();
    const cur = Number(wf.currentWeek) || 1;
    const status = wf.status || 'not-started';
    return WEEKS.map((w, i) => {
      const rec = weekRecord(wf, w.id) || {};
      /* 复核窗口：默认 startedAt + (i+1)×7 天；退回整改关闭后会写入 rec.dueAt 重置窗口 */
      const baseFrom = start == null ? null : start + i * WEEK_DAYS * DAY_MS;
      const baseDue = start == null ? null : start + (i + 1) * WEEK_DAYS * DAY_MS;
      const override = rec.dueAt ? parseTs(rec.dueAt) : null;
      const dueTs = override != null ? override : baseDue;
      const from = override != null ? override - (w.reviewWindowDays || WEEK_DAYS) * DAY_MS : baseFrom;
      let st;
      if (status === 'not-started' || start == null) st = rec.status === 'done' ? 'done' : 'todo';
      else if (status === 'done') st = 'done';
      else if (rec.status) st = rec.status;
      else st = i + 1 < cur ? 'done' : i + 1 === cur ? 'active' : 'todo';
      const openReturn = (wf.returns || []).some((r) => r && r.week === w.id && r.status !== 'closed');
      if (openReturn && st !== 'done') st = 'returned';
      const overdue = st === 'active' && dueTs != null && now > dueTs;
      const msLeft = dueTs == null ? null : dueTs - now;
      return Object.assign({}, w, {
        index: i + 1,
        status: st,
        statusLabel: st === 'done' ? '已完成' : st === 'active' ? '进行中' : st === 'returned' ? '已退回' : '未开始',
        from: from == null ? '' : U.day(new Date(from)),
        due: dueTs == null ? '' : U.day(new Date(dueTs)),
        dueTs,
        windowDays: w.reviewWindowDays || WEEK_DAYS,
        reviewWindow: {
          days: w.reviewWindowDays || WEEK_DAYS,
          from: from == null ? '' : U.day(new Date(from)),
          to: dueTs == null ? '' : U.day(new Date(dueTs))
        },
        reviewedAt: rec.reviewedAt || null,
        windowExtendedAt: rec.dueAt || null,
        isCurrent: i + 1 === cur && (status === 'active' || status === 'returned'),
        msLeft,
        daysLeft: msLeft == null ? null : Math.ceil(msLeft / DAY_MS),
        hoursLeft: msLeft == null ? null : Math.ceil(msLeft / HOUR),
        overdue
      });
    });
  }

  /* -------------------------------------------------------- 门槛项构造（四项指标） */
  const METRIC_ITEMS = {
    materialRatio: (m) => {
      const x = (m && m.materialRatio) || {};
      return {
        id: 'materialRatio', kind: 'metric', label: '真材料占比 ≥50%', need: '≥50%',
        actual: x.value == null ? '无数据' : U.pct(x.value, 1),
        ok: !!x.pass, principle: 'P-WF-03',
        gap: '可核真材料 ¥' + U.int(x.numerator || 0) + ' ÷ 总投入 ¥' + U.int(x.denominator || 0) + '（MTR-1.0）',
        fix: '补齐可核凭证、压低非材料支出，把真材料占比提到 50% 以上'
      };
    },
    revisit: (m) => {
      const x = (m && m.revisit) || {};
      return {
        id: 'revisit', kind: 'metric', label: '三日回访满意度 ≥4.0（样本 N≥3）', need: '4.0 / N≥3',
        actual: x.value == null ? '无数据（N=' + (x.n || 0) + '）' : U.num(x.value, 2) + ' / N=' + (x.n || 0),
        ok: !!x.pass, principle: 'P-WF-03',
        gap: '72 小时内的有效回访 ' + (x.n || 0) + ' 份，须 ≥3 份且均分 ≥4.0（MTR-1.0）',
        fix: '在交付后 72 小时内完成至少 3 份结构化回访并录入 hub.revisit'
      };
    },
    repurchase: (m) => {
      const x = (m && m.repurchase) || {};
      return {
        id: 'repurchase', kind: 'metric', label: '复购率 ≥30%（客户 ≥10）', need: '≥30% / 客户≥10',
        actual: x.value == null ? '无数据' : U.pct(x.value, 1) + ' / 客户 ' + (x.customers || 0),
        ok: !!x.pass, principle: 'P-WF-03',
        gap: '复购客户 ' + (x.repeat || 0) + ' ÷ 总客户 ' + (x.customers || 0) + '，复购率 ' + (x.value == null ? '—' : U.pct(x.value, 1)),
        fix: '把一次性客户沉淀为复购（≥2 单），并补录全部订单到 hub.orders'
      };
    },
    failureClose: (m) => {
      const x = (m && m.failureClose) || {};
      return {
        id: 'failureClose', kind: 'metric', label: '失败闭环 ≥1 份', need: '≥1 份',
        actual: (x.value == null ? 0 : x.value) + ' / ' + (x.total == null ? '—' : x.total) + ' 份',
        ok: !!x.pass, principle: 'P-FL-01',
        gap: '闭环 ' + (x.value == null ? 0 : x.value) + ' 份，要求 ≥' + (x.need == null ? 1 : x.need) + ' 份（四段齐全 + 72h 内外部确认）',
        fix: '在「失败报告」页补齐四段式并登记 72h 内的外部确认'
      };
    }
  };

  /* 交付物 / 附加硬校验（全部由引擎从 state 计算，视图不得自算） */
  function deliverableCheck(id, state, m) {
    if (id === 'evidenceCount') {
      const n = (IPM.ledger && IPM.ledger.verified) ? IPM.ledger.verified(state).length : 0;
      return {
        id: id, kind: 'deliverable', label: '已核证据 ≥6 条', need: '≥6 条',
        actual: n + ' 条', ok: n >= 6, principle: 'P-FB-02',
        gap: '已核证据 ' + n + ' 条' + (n < 6 ? '，还差 ' + (6 - n) + ' 条' : ''),
        fix: '把「待核」证据完成核验，或补采真材料凭证入柜'
      };
    }
    if (id === 'canvasL12') {
      const cells = (state.canvas && state.canvas.cells) || {};
      const verifiedIds = new Set(((IPM.ledger && IPM.ledger.verified) ? IPM.ledger.verified(state) : []).map((e) => e.id));
      const one = (k) => {
        const c = cells[k] || {};
        const hasP = (c.principles || []).length > 0;
        const hasE = (c.evidenceIds || []).some((x) => verifiedIds.has(x));
        return { ok: hasP && hasE, hasP, hasE };
      };
      const L1 = one('L1');
      const L2 = one('L2');
      const ok = L1.ok && L2.ok;
      return {
        id: id, kind: 'deliverable', label: 'IPC L1 / L2 绑定原理与已核证据', need: '各 ≥1 原理 + ≥1 已核证据',
        actual: 'L1 ' + (L1.ok ? '✓' : '缺项') + ' · L2 ' + (L2.ok ? '✓' : '缺项'),
        ok: ok, principle: 'P-CV-01',
        gap: ok ? '' : 'L1' + (L1.ok ? '' : '（原理' + (L1.hasP ? '✓' : '✗') + '/证据' + (L1.hasE ? '✓' : '✗') + '）') + '；L2' + (L2.ok ? '' : '（原理' + (L2.hasP ? '✓' : '✗') + '/证据' + (L2.hasE ? '✓' : '✗') + '）'),
        fix: '在「IPC 画布」页给 L1、L2 各绑定 ≥1 条原理与 ≥1 条已核证据'
      };
    }
    if (id === 'indexFrozen') {
      const facts = (m && m.facts) || {};
      const frozenCase = ((state.indexCalc && state.indexCalc.cases) || []).find((c) => c && c.frozen);
      const ok = !!facts.iiFrozen && !!facts.iiOk;
      return {
        id: id, kind: 'deliverable', label: '白痴指数已冻结且可复算', need: '已冻结 + 口径合规',
        actual: frozenCase ? '已冻结 · ' + (frozenCase.id || '') + ' · II ' + U.num(facts.ii, 2) : '未冻结',
        ok: ok, principle: 'P-ID-05',
        gap: ok ? '' : (facts.iiFrozen ? '指数已冻结但口径不合规（存在阻断项）' : '尚无冻结的指数计算'),
        fix: '在「白痴指数」页完成计算 → 冻结 → 导出复算包'
      };
    }
    return { id: id, kind: 'deliverable', label: id, need: '—', actual: '—', ok: false, principle: 'P-WF-03', gap: '未知校验项', fix: '联系流程负责人补充校验定义' };
  }

  /* ------------------------------------------------------------ 检查点（读） */
  function checkpoint(state, metrics) {
    const wf = wfOf(state);
    const m = metrics || (IPM.engine.metrics ? IPM.engine.metrics.fourMetrics(state) : null) || {};
    const meta = weekMeta(state);
    const cur = meta[(Number(wf.currentWeek) || 1) - 1] || meta[0];
    const cfg = WEEKS[cur.index - 1] || WEEKS[0];
    const items = [];
    (cfg.metrics || []).forEach((id) => {
      const build = METRIC_ITEMS[id];
      if (build) items.push(Object.assign({ target: 'WF/' + cur.id }, build(m)));
    });
    (cfg.checks || []).forEach((id) => items.push(Object.assign({ target: 'WF/' + cur.id }, deliverableCheck(id, state, m))));
    const blockers = items.filter((x) => !x.ok);
    const openRet = openReturn(state);
    const reasons = [];
    if (openRet) reasons.push('当前周处于退回整改（P-WF-02），须补齐五要素并关闭退回');
    if (cur.overdue) reasons.push('复核窗口已到期（P-WF-01），须立即复核或由系统自动退回');
    if (wf.status === 'not-started') reasons.push('六周流程尚未启动');
    if (wf.status === 'done') reasons.push('六周流程已完成');
    blockers.forEach((b) => reasons.push('未过门槛：' + b.label + '（实际 ' + b.actual + '，要求 ' + b.need + '，' + b.principle + '）'));
    const ok = wf.status === 'active' && !openRet && !cur.overdue && blockers.length === 0;
    return {
      formulaId: FORMULA,
      status: wf.status || 'not-started',
      statusLabel: statusLabel(wf.status || 'not-started'),
      week: cur,
      passLine: (wf.config && wf.config.passLine) || 60,
      items, blockers, reasons,
      passed: items.length - blockers.length, total: items.length,
      ok,
      overdue: cur.overdue,
      returned: wf.status === 'returned' || !!openRet,
      openReturn: openRet
    };
  }

  /* ------------------------------------------------------- 退回记录（读写） */
  function missingReturnFields(payload) {
    const missing = [];
    RETURN_FIELDS.forEach((f) => { if (!str(payload && payload[f.key])) missing.push(f.label); });
    const t = parseTs(payload && payload.resubmitAt);
    if (payload && str(payload.resubmitAt)) {
      if (t == null) missing.push('再提交时间（格式无法识别）');
      else if (t <= Date.now()) missing.push('再提交时间（须晚于当前时间）');
    }
    return missing;
  }

  function openReturn(state) {
    const wf = wfOf(state);
    const cur = weekOfNum(wf.currentWeek);
    const list = (wf.returns || []).filter((r) => r && r.status !== 'closed' && (!cur || r.week === cur.id));
    return list.length ? list[list.length - 1] : null;
  }
  function returnHistory(state) {
    return ((wfOf(state).returns) || []).slice().reverse();
  }

  /**
   * 记录一次退回（不要求五要素齐全：缺项会写进 record.missing，且不得关闭）
   * @returns {{ok:boolean, record:Object, missing:string[], ledgerSeq:number}}
   */
  function markReturned(state, payload) {
    const wf = ensure(state);
    payload = payload || {};
    const cur = weekOfNum(wf.currentWeek);
    const weekId = payload.week || cur.id;
    const idx = WEEKS.findIndex((w) => w.id === weekId);
    if (idx >= 0) wf.currentWeek = idx + 1;
    let rec = (wf.returns || []).find((r) => r && r.week === weekId && r.status !== 'closed');
    if (!rec) {
      rec = {
        id: U.uid('RT'), week: weekId, at: U.ts(), status: 'open', auto: !!payload.auto,
        triggerMetric: '', evidenceGap: '', fixAction: '', owner: '', resubmitAt: '',
        missing: [], closedAt: null, ledgerSeq: null
      };
      wf.returns = wf.returns || [];
      wf.returns.push(rec);
    }
    RETURN_FIELDS.forEach((f) => {
      if (str(payload[f.key])) rec[f.key] = clip(payload[f.key], f.key === 'resubmitAt' ? 40 : 600);
    });
    /* 责任人必须人工确认，不自动从 meta.owner 回填（P-WF-02 五要素之一） */
    rec.status = 'open';
    rec.missing = missingReturnFields(rec);
    wf.status = 'returned';
    const wk = weekRecord(wf, weekId);
    if (wk) wk.status = 'returned';
    const entry = IPM.ledger.audit(state, {
      action: 'workflow.return',
      target: 'WF/' + weekId,
      detail: {
        returnId: rec.id, formulaId: FORMULA, rule: 'P-WF-02', auto: !!rec.auto,
        triggerMetric: clip(rec.triggerMetric, 200), evidenceGap: clip(rec.evidenceGap, 200),
        fixAction: clip(rec.fixAction, 200), owner: rec.owner, resubmitAt: rec.resubmitAt,
        missing: rec.missing.slice()
      }
    });
    rec.ledgerSeq = entry.seq;
    wf.gateLog.push({ ts: U.ts(), week: weekId, ok: false, action: 'return', note: clip(rec.triggerMetric || payload.note || '复核未通过', 160) });
    return { ok: rec.missing.length === 0, record: rec, missing: rec.missing.slice(), ledgerSeq: entry.seq };
  }

  /**
   * 关闭退回（重新提交复核的入口）：五要素缺任一项 → 拒绝关闭并留审计（P-WF-02）
   */
  function closeReturn(state, payload) {
    const wf = ensure(state);
    payload = payload || {};
    const rec = payload.id
      ? (wf.returns || []).find((r) => r && r.id === payload.id)
      : openReturn(state);
    if (!rec) return { ok: false, missing: RETURN_FIELDS.map((f) => f.label), reasons: ['没有待关闭的退回记录'], record: null };
    RETURN_FIELDS.forEach((f) => { if (str(payload[f.key])) rec[f.key] = clip(payload[f.key], f.key === 'resubmitAt' ? 40 : 600); });
    rec.missing = missingReturnFields(rec);
    if (rec.missing.length) {
      const entry = IPM.ledger.audit(state, {
        action: 'workflow.return.reject', target: 'WF/' + rec.week,
        detail: { returnId: rec.id, formulaId: FORMULA, rule: 'P-WF-02', missing: rec.missing.slice(), decision: 'rejected' }
      });
      return {
        ok: false, record: rec, missing: rec.missing.slice(), ledgerSeq: entry.seq,
        reasons: ['退回不能关闭：缺少 ' + rec.missing.join('、') + '（P-WF-02）']
      };
    }
    rec.status = 'closed';
    rec.closedAt = U.ts();
    rec.missing = [];
    wf.status = 'active';
    const wk = weekRecord(wf, rec.week);
    if (wk) wk.status = 'active';
    /* 整改关闭后重新计时：若原复核窗口已过期，则给当前周一个新的复核窗口，
       避免「刚关闭退回就被逾期扫描再次自动退回」的死循环（P-WF-01 / P-WF-02）。 */
    let windowExtendedTo = null;
    const mw = weekMeta(state).find((x) => x.id === rec.week);
    if (wk && mw && mw.dueTs != null && mw.dueTs <= Date.now()) {
      const nextDue = Date.now() + (mw.windowDays || WEEK_DAYS) * DAY_MS;
      wk.dueAt = U.iso(new Date(nextDue));
      windowExtendedTo = U.day(new Date(nextDue));
    }
    const entry = IPM.ledger.audit(state, {
      action: 'workflow.return.close', target: 'WF/' + rec.week,
      detail: {
        returnId: rec.id, formulaId: FORMULA, rule: 'P-WF-02',
        triggerMetric: clip(rec.triggerMetric, 200), evidenceGap: clip(rec.evidenceGap, 200),
        fixAction: clip(rec.fixAction, 200), owner: rec.owner, resubmitAt: rec.resubmitAt,
        windowExtendedTo: windowExtendedTo || 'unchanged'
      }
    });
    wf.gateLog.push({ ts: U.ts(), week: rec.week, ok: true, action: 'return.close', note: '整改完成，重新提交复核' + (windowExtendedTo ? '（复核窗口顺延至 ' + windowExtendedTo + '）' : '') });
    return { ok: true, record: rec, missing: [], ledgerSeq: entry.seq, windowExtendedTo, reasons: [] };
  }

  /* ------------------------------------------------------------- 启动（写） */
  function start(state, opts) {
    const wf = ensure(state);
    opts = opts || {};
    if (wf.status === 'active' || wf.status === 'returned') {
      return { ok: false, reasons: ['流程已在「' + statusLabel(wf.status) + '」，不能重复启动（P-WF-01）'] };
    }
    wf.startedAt = opts.startedAt || U.day();
    wf.currentWeek = 1;
    wf.status = 'active';
    wf.returns = [];
    wf.weeks = WEEKS.map((w, i) => ({
      id: w.id, name: w.name, goal: w.goal, deliverable: w.deliverable,
      status: i === 0 ? 'active' : 'todo', reviewedAt: null
    }));
    const entry = IPM.ledger.audit(state, {
      action: 'workflow.start', target: 'WF/W1',
      detail: { formulaId: FORMULA, startedAt: wf.startedAt, weeks: WEEKS.length, passLine: wf.config.passLine }
    });
    return { ok: true, week: weekMeta(state)[0], ledgerSeq: entry.seq };
  }

  /* --------------------------------------------------------- 推进（写，门禁） */
  function advance(state, metrics, opts) {
    const wf = ensure(state);
    opts = opts || {};
    const m = metrics || (IPM.engine.metrics ? IPM.engine.metrics.fourMetrics(state) : {});
    const cp = checkpoint(state, m);
    const reasons = [];
    if (wf.status !== 'active') reasons.push('流程状态为「' + statusLabel(wf.status) + '」，当前不可推进（P-WF-01）');
    if (cp.openReturn) reasons.push('当前周处于退回整改（P-WF-02），须先关闭退回');
    if (cp.overdue) reasons.push('复核窗口已到期（P-WF-01），须先完成复核');
    cp.blockers.forEach((b) => reasons.push('未过门槛：' + b.label + '（实际 ' + b.actual + '，要求 ' + b.need + '，' + b.principle + '）'));
    if (reasons.length) {
      const entry = IPM.ledger.audit(state, {
        action: 'gate.reject', target: 'WF/' + cp.week.id,
        detail: {
          kind: 'advance', week: cp.week.id, formulaId: FORMULA, decision: 'rejected',
          reasons: reasons.slice(0, 8), blockers: cp.blockers.map((b) => b.id)
        }
      });
      wf.gateLog.push({ ts: U.ts(), week: cp.week.id, ok: false, action: 'advance', note: clip(reasons[0], 160) });
      return { ok: false, reasons, cp, ledgerSeq: entry.seq };
    }
    const fromId = cp.week.id;
    const rec = weekRecord(wf, fromId);
    if (rec) { rec.status = 'done'; rec.reviewedAt = U.ts(); }
    const nextIdx = cp.week.index; /* 0-based 的下一周 */
    let toId = 'done';
    if (nextIdx < WEEKS.length) {
      toId = WEEKS[nextIdx].id;
      wf.currentWeek = nextIdx + 1;
      const nextRec = weekRecord(wf, toId);
      if (nextRec) nextRec.status = 'active';
    } else {
      wf.currentWeek = WEEKS.length;
      wf.status = 'done';
    }
    const entry = IPM.ledger.audit(state, {
      action: 'workflow.advance', target: 'WF/' + fromId,
      detail: {
        formulaId: FORMULA, from: fromId, to: wf.status === 'done' ? 'done' : toId,
        note: clip(opts.note, 300), metrics: metricSnapshot(m)
      }
    });
    wf.gateLog.push({ ts: U.ts(), week: fromId, ok: true, action: 'advance', note: clip(opts.note || '复核通过，进入下一周', 160) });
    return { ok: true, from: fromId, to: wf.status === 'done' ? 'done' : toId, status: wf.status, metrics: metricSnapshot(m), ledgerSeq: entry.seq };
  }

  /**
   * 复核提交：ok=true 时才允许「通过 → 进下一周」；任何未过门槛的通过请求都会被 gate.reject。
   * ok=false → 生成退回记录（五要素可后续补齐，但缺项不得关闭，P-WF-02）。
   */
  function review(state, opts) {
    const wf = wfOf(state);
    opts = opts || {};
    const m = opts.metrics || (IPM.engine.metrics ? IPM.engine.metrics.fourMetrics(state) : {});
    const curNum = Number(wf.currentWeek) || 1;
    const weekNum = Number(opts.week) || curNum;
    if (weekNum !== curNum) return { ok: false, reasons: ['只能复核当前周（第 ' + curNum + ' 周），不能越周复核（P-WF-01）'], week: weekOfNum(curNum) };
    if (wf.status !== 'active') return { ok: false, reasons: ['流程状态为「' + statusLabel(wf.status) + '」，当前不可复核'], week: weekOfNum(curNum) };
    if (!wf.startedAt) return { ok: false, reasons: ['六周流程尚未启动'], week: weekOfNum(curNum) };
    const cp = checkpoint(state, m);
    const note = clip(opts.note, 500);
    if (opts.ok !== false) {
      if (cp.blockers.length) {
        const reasons = cp.blockers.map((b) => b.label + '（实际 ' + b.actual + '，要求 ' + b.need + '，' + b.principle + '）');
        const entry = IPM.ledger.audit(state, {
          action: 'gate.reject', target: 'WF/' + cp.week.id,
          detail: { kind: 'review.pass', week: cp.week.id, formulaId: FORMULA, decision: 'rejected', note, reasons: reasons.slice(0, 8), blockers: cp.blockers.map((b) => b.id) }
        });
        wf.gateLog.push({ ts: U.ts(), week: cp.week.id, ok: false, action: 'review', note: clip('复核通过被拒：' + reasons[0], 160) });
        return { ok: false, reasons, cp, blocked: true, ledgerSeq: entry.seq };
      }
      const res = advance(state, m, { note });
      const entry = IPM.ledger.audit(state, {
        action: 'workflow.review', target: 'WF/' + weekOfNum(curNum).id,
        detail: { formulaId: FORMULA, week: weekOfNum(curNum).id, ok: true, note, advanced: !!res.ok }
      });
      return Object.assign({}, res, { ok: res.ok, review: entry.seq, week: weekOfNum(curNum) });
    }
    const rec = markReturned(state, Object.assign({
      week: weekOfNum(curNum).id,
      triggerMetric: cp.blockers.length
        ? cp.blockers.map((b) => b.label + '（实际 ' + b.actual + '）').join('；')
        : '复核人判定本周不可通过',
      evidenceGap: cp.blockers.length
        ? '对应门槛项证据不足：' + cp.blockers.map((b) => b.principle).join('、')
        : ''
    }, opts.payload || {}));
    const entry = IPM.ledger.audit(state, {
      action: 'workflow.review', target: 'WF/' + weekOfNum(curNum).id,
      detail: { formulaId: FORMULA, week: weekOfNum(curNum).id, ok: false, note, returnId: rec.record.id, missing: rec.missing.slice() }
    });
    return {
      ok: false, returned: true, record: rec.record, missing: rec.missing.slice(),
      review: entry.seq,
      reasons: ['复核不通过：第 ' + weekNum + ' 周「' + weekOfNum(weekNum).name + '」已退回，须按 P-WF-02 补齐五要素并整改']
        .concat(rec.missing.length ? ['退回记录尚缺：' + rec.missing.join('、')] : [])
    };
  }

  /* ------------------------------------------- 跳过 / 强制推进：永远失败（写） */
  function rejectRequest(state, kind, reason, rule) {
    const wf = ensure(state);
    const wk = weekOfNum(wf.currentWeek);
    const text = clip(reason, 200) || '未填写理由';
    const entry = IPM.ledger.audit(state, {
      action: 'gate.reject', target: 'WF/' + wk.id,
      detail: {
        kind, week: wk.id, formulaId: FORMULA, rule: rule || 'P-FB-01',
        decision: 'rejected', reason: text, status: wf.status
      }
    });
    wf.gateLog.push({ ts: U.ts(), week: wk.id, ok: false, action: kind, note: text });
    const label = kind === 'skip' ? '跳过' : '强制推进';
    return {
      ok: false, audited: true, auditSeq: entry.seq,
      reasons: [label + '不被允许：六周流程没有旁路，必须过第 ' + wk.id + ' 周门槛（P-WF-01 / P-FB-01）；已写入 gate.reject 审计 #' + entry.seq]
    };
  }
  const requestSkip = (state, reason) => rejectRequest(state, 'skip', reason, 'P-WF-01');
  const forceAdvance = (state, reason) => rejectRequest(state, 'force', reason, 'P-FB-01');

  /* --------------------------------------------------------- 逾期扫描（写/试算） */
  /**
   * 复核窗口到期未复核 → 自动 returned（P-WF-01）
   * @param {Object} state
   * @param {{dryRun?:boolean, nowTs?:number}} [opts] dryRun 时只返回判定，不修改状态
   */
  function overdueScan(state, opts) {
    opts = opts || {};
    const wf = wfOf(state);
    const meta = weekMeta(state);
    const cur = meta[(Number(wf.currentWeek) || 1) - 1];
    const out = { formulaId: FORMULA, scanned: false, overdue: false, auto: false, week: cur ? cur.id : '', due: cur ? cur.due : '', returned: [], missing: [], reasons: [] };
    if (!cur || cur.dueTs == null) return out;
    out.scanned = true;
    if (wf.status !== 'active') return out;
    const now = Number.isFinite(opts.nowTs) ? opts.nowTs : Date.now();
    if (now <= cur.dueTs) return out;
    out.overdue = true;
    out.reasons = ['第 ' + cur.index + ' 周「' + cur.name + '」复核窗口已到期（截止 ' + cur.due + '），按 P-WF-01 自动退回'];
    if (!opts.dryRun) {
      const rec = markReturned(state, {
        week: cur.id, auto: true,
        triggerMetric: '复核窗口到期（截止 ' + cur.due + '）未提交复核',
        evidenceGap: '第 ' + cur.index + ' 周交付物未按时提交复核，指标无法判定',
        fixAction: '补齐第 ' + cur.index + ' 周交付物与门槛证据后重新提交复核',
        owner: '', resubmitAt: ''
      });
      const entry = IPM.ledger.audit(state, {
        action: 'workflow.overdue', target: 'WF/' + cur.id,
        detail: { formulaId: FORMULA, rule: 'P-WF-01', week: cur.id, due: cur.due, auto: true, returnId: rec.record.id, missing: rec.missing.slice() }
      });
      out.auto = true;
      out.returned = [rec.record];
      out.missing = rec.missing.slice();
      out.ledgerSeq = entry.seq;
    }
    return out;
  }

  /* ============================ 四段式失败报告（FL-1.0，纯判定） ============================ */
  const sectionText = (report, key) => str(report && report.sections && report.sections[key]);

  function fourSectionMissing(report) {
    return FOUR_SECTIONS.filter((s) => !sectionText(report, s.key)).map((s) => s.label);
  }

  /** 外部确认窗口判定：事件后 72h 内由外部确认（P-FL-02） */
  function confirmWindow(report) {
    report = report || {};
    const eventTs = parseTs(report.ts);
    const ext = report.externalConfirm || {};
    const confirmTs = parseTs(ext.at);
    const deadline = eventTs == null ? null : eventTs + VERIFY_WINDOW_HOURS * HOUR;
    const confirmed = !!(ext.ok && str(ext.by) && confirmTs != null);
    const withinWindow = !!(confirmed && deadline != null && confirmTs >= eventTs && confirmTs <= deadline);
    const late = !!(confirmed && deadline != null && confirmTs > deadline);
    const expired = deadline != null && Date.now() > deadline;
    const hoursLeft = deadline == null ? null : (deadline - Date.now()) / HOUR;
    let state = 'unconfirmed';
    if (confirmed) state = withinWindow ? 'within' : late ? 'late' : 'invalid';
    else if (expired) state = 'expired';
    const label = {
      unconfirmed: '待外部确认',
      within: '72h 内已确认',
      late: '确认超时（>72h）',
      invalid: '确认时间无效',
      expired: '已超 72h，不可闭环'
    }[state];
    return {
      formulaId: FL_FORMULA, principle: 'P-FL-02',
      eventTs, deadline, confirmTs, confirmed, within: withinWindow, late,
      expired, hoursLeft: hoursLeft == null ? null : Number(hoursLeft.toFixed(1)),
      deadlineText: deadline == null ? '—' : U.ts(new Date(deadline)),
      confirmAt: ext.at || '', confirmBy: ext.by || '',
      state, label, need: '事件后 72 小时内'
    };
  }

  /** 闭环判定：四段齐全 + 72h 内外部确认（P-FL-01 / P-FL-02） */
  function failureGate(report) {
    report = report || {};
    const missing = fourSectionMissing(report);
    const confirm = confirmWindow(report);
    const reasons = [];
    if (missing.length) reasons.push('四段式缺失：' + missing.join('、') + '（P-FL-01）');
    if (!confirm.confirmed) reasons.push(confirm.expired ? '已超过事件后 72 小时且无外部确认，不可闭环（P-FL-02）' : '尚未登记外部确认（P-FL-02）');
    else if (!confirm.within) reasons.push('外部确认不在事件后 72 小时窗口内，不可闭环（P-FL-02）');
    return {
      formulaId: FL_FORMULA, principle: 'P-FL-01',
      missing, confirm, reasons: reasons.length ? reasons : [],
      ok: missing.length === 0 && confirm.within
    };
  }

  function reportById(state, id) {
    return ((state && state.failure) || []).find((r) => r && r.id === id) || null;
  }

  /* ------------------------------------------------------------------- 导出 */
  IPM.engine = IPM.engine || {};
  IPM.engine.workflow = {
    FORMULA, FORMULA_ID: FORMULA, FL_FORMULA, WEEK_DAYS, VERIFY_WINDOW_HOURS,
    WEEKS, RETURN_FIELDS, FOUR_SECTIONS, STATUS_LABEL,
    weekMeta, checkpoint, review, advance, start,
    requestSkip, forceAdvance,
    markReturned, closeReturn, missingReturnFields, openReturn, returnHistory,
    overdueScan, metricSnapshot, statusLabel,
    fourSectionMissing, confirmWindow, failureGate, reportById
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
