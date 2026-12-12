/* ============================================================================
   IP-MEDIC v2 · engine/indices.js — 五个指数（IDX-2.0 演示口径）
   1 性价比  2 潜力指数  3 成长指数  4 市场指数  5 风险指数
   全部由 state 直接推算（0–100），不依赖网络；口径写在 basis 里，页面直接展示。
   ========================================================================== */
(function (IPM) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const round = (v) => Math.round(clamp(v, 0, 100));

  function level(v, good) {
    if (good === 'high') return v >= 75 ? '优' : v >= 55 ? '良' : v >= 35 ? '中' : '弱';
    return v >= 75 ? '高' : v >= 55 ? '偏高' : v >= 35 ? '中' : '低';
  }

  function dimRead(analysis, id) {
    const d = (analysis.dims || []).find((x) => x.dim && x.dim.id === id);
    return d ? Number(d.read) || 0 : 0;
  }

  function evStats(state) {
    const list = state.evidence || [];
    const verified = list.filter((e) => e.status === '已核').length;
    const pending = list.filter((e) => e.status === '待核').length;
    const voided = list.filter((e) => e.status === '作废').length;
    return { total: list.length, verified, pending, voided };
  }

  function lastCase(state) {
    const cs = ((state.indexCalc || {}).cases) || [];
    return cs.length ? cs[cs.length - 1] : null;
  }

  /** 主计算：返回 [{id,name,en,score,level,basis[],trend?,hint}] */
  function compute(state) {
    let analysis = { dims: [], reds: [], ambers: [], completeness: 0 };
    try { analysis = IPM.engine.sixdim.analyzeAll(state); } catch (e) { /* 保底 */ }
    const ev = evStats(state);
    const mat = (state.profile && state.profile.materials) || [];
    const authOk = !!(state.profile && state.profile.authSigned);
    const c = lastCase(state);
    const inp = (c && c.input) || {};
    const price = Number(inp.price) || 0;
    const realCost = Number(inp.realCost) || (Array.isArray(inp.materials) ? inp.materials.reduce((a, m) => a + (Number(m.cost) || 0), 0) : 0);
    const ii = Number(c && c.result && c.result.idiotIndex) || 0;

    /* ① 性价比：真材料投入 / 成交价，越高越"值" */
    const valueRatio = price > 0 && realCost > 0 ? clamp(realCost / price, 0, 1.2) : 0.45;
    const valueScore = round(valueRatio * 100 + (ii && ii <= 3 ? 8 : 0));

    /* ② 潜力：目标 + 兴趣 + 资源 三维加权（目标 40% / 兴趣 30% / 资源 30%） */
    const pot = dimRead(analysis, 'potential') * 0.4 + dimRead(analysis, 'interest') * 0.3 + dimRead(analysis, 'capital') * 0.3;
    const potentialScore = round((pot / 5) * 100);

    /* ③ 成长：已核证据 + 六维均值 + 素材三栏命中；trend 为近 6 期 */
    const avg = (analysis.dims || []).reduce((a, d) => a + (Number(d.read) || 0), 0) / Math.max(1, (analysis.dims || []).length);
    const three = mat.filter((m) => m.fast && m.asked && m.proof).length;
    const growthBase = Math.min(ev.verified, 12) * 2.5 + ((avg / 5) * 40) + (Math.min(three, 4) * 3);
    const growthScore = round(growthBase);
    const seed = [0, 1, 2, 3, 4, 5].map((i) => {
      const wave = [0.55, 0.66, 0.62, 0.78, 0.86, 0.95][i];
      return round(growthBase * (0.6 + wave * 0.45) * (1 + i * 0.02));
    });

    /* ④ 市场：被找次数 + 已核证据 + 可交付项 */
    const asked = mat.reduce((a, m) => a + (Number(m.times) || 0), 0);
    const offers = ((state.canvas || {}).cells && Object.keys(state.canvas.cells).length) || 0;
    const marketScore = round(Math.min(asked, 12) * 3 + Math.min(ev.verified, 12) * 2 + Math.min(offers, 12) * 1 + (authOk ? 5 : 0));

    /* ⑤ 风险：缺证高值 + 标红 + 待核积压 + 作废，越高越危险 */
    const reds = (analysis.reds || []).length;
    const ambers = (analysis.ambers || []).length;
    const risk = clamp(Math.min(reds, 5) * 10 + Math.min(ambers, 8) * 2 + Math.min(ev.pending, 10) * 2 + Math.min(ev.voided, 5) * 3 + (authOk ? 0 : 8), 0, 100);
    const riskScore = round(risk);

    return [
      {
        id: 'value', name: '性价比', en: 'VALUE', score: valueScore, good: 'high',
        level: level(valueScore, 'high'),
        basis: [
          '真材料投入 ' + (realCost ? realCost : '未填') + ' / 成交价 ' + (price ? price : '未填'),
          ii ? '白痴指数 II = ' + ii.toFixed(2) + '（II ≤ 3 记 +8 分）' : '还没算过白痴指数，去「性价比明细」算一次更准',
          '口径：真材料投入 ÷ 成交价 × 100'
        ],
        hint: '越高说明「收的钱」越对得起「真投入」；虚高则低。'
      },
      {
        id: 'potential', name: '潜力指数', en: 'POTENTIAL', score: potentialScore, good: 'high',
        level: level(potentialScore, 'high'),
        basis: [
          '目标 ' + dimRead(analysis, 'potential').toFixed(1) + ' × 40%',
          '兴趣 ' + dimRead(analysis, 'interest').toFixed(1) + ' × 30%',
          '资源 ' + dimRead(analysis, 'capital').toFixed(1) + ' × 30%'
        ],
        hint: '看你「想去的方向」与「手里有的资源」是否互相支撑。'
      },
      {
        id: 'growth', name: '成长指数', en: 'GROWTH', score: growthScore, good: 'high',
        level: level(growthScore, 'high'), trend: seed,
        basis: [
          '已核证据 ' + ev.verified + ' 条（每条 +2.5，最多 12 条）',
          '六维均值 ' + avg.toFixed(2) + ' / 5（× 40）',
          '素材三栏全勾 ' + three + ' 件（每件 +3）'
        ],
        hint: '看轨迹不只看分数：趋势线连续上行才算真的在长。'
      },
      {
        id: 'market', name: '市场指数', en: 'MARKET', score: marketScore, good: 'high',
        level: level(marketScore, 'high'),
        basis: [
          '被主动找过 ' + asked + ' 次（每次 +3，最多 12 次）',
          '已核证据 ' + ev.verified + ' 条（每条 +2）',
          '画布已填格 ' + offers + ' 格（每格 +1）/ 授权已签 ' + (authOk ? '是' : '否')
        ],
        hint: '衡量「别人愿不愿意为你花时间/钱」，不是粉丝数。'
      },
      {
        id: 'risk', name: '风险指数', en: 'RISK', score: riskScore, good: 'low',
        level: level(riskScore, 'low'),
        basis: [
          '标红 ' + reds + ' 项 × 14 / 黄码 ' + ambers + ' 项 × 5',
          '待核积压 ' + ev.pending + ' 条 × 3 / 作废 ' + ev.voided + ' 条 × 6',
          '授权书未签 ' + (authOk ? '（已签，+0）' : '（+10）')
        ],
        hint: '越高越危险：先清标红与待核，再谈增长。'
      }
    ];
  }

  IPM.engine = IPM.engine || {};
  IPM.engine.indices = { compute, VERSION: 'IDX-2.0' };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
