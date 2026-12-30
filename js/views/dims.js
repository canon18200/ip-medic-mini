/* ============================================================================
   IP-MEDIC v2 · views/dims.js — 六维体检（列表 + 单维工作台）
   口径完全来自 engine/sixdim.js；本文件只负责渲染与交互。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const DIM_TONE = { red: 'red', amber: 'amber', green: 'green' };
  const dimStatusText = { red: '标红 · 不得写入画布', amber: '黄码 · 需补证复核', green: '可写入画布' };
  const S = () => IPM.store.state;

  /* ====================================================== 体检首页（合并版）
     信息架构：底部「IP 总览」标签页 →「体检」板块。原「总览」视图内容合并到此。
     区块顺序（自上而下，用户要求雷达置顶）：
       ① 六维雷达（含结论徽标 / 充实度 / 标红黄码 / 六维图例）
       ② 你适合做哪一类 IP（方向建议）
       ③ 红线提示
     所有数字来自 engine；样式只用 CSS 变量（不依赖即将删除的 overview.css）。 */
  /* 雷达/图例标签：与新六维一致（IP 形象 / 兴趣 / 技能 / 人格 / 资源 / 目标） */
  const shortDim = (name) => String(name).replace('IP 形象', 'IP形象');
  const toneOfStatus = (s) => (s === 'red' || s === '退回' ? 'red' : (s === 'amber' || s === '观察' ? 'amber' : 'green'));
  const dotTone = (s) => toneOfStatus(s);

  /* ① 首屏：雷达 + 结论徽标 + 充实度 + 标红黄码 + 六维图例 ----------------- */
  /* 2026-12-17 IP 体检 v2：深色六维雷达卡（与首页 v2 同款：54% + 标红/黄码/已核 + 雷达 + 三条线图例） */
  function homeRadar(state, six, v, tone) {
    const rs = (IPM.engine.metrics && IPM.engine.metrics.radarScores)
      ? IPM.engine.metrics.radarScores(state) : { dims: [], overall: six.completeness };
    const rmap = {};
    rs.dims.forEach((m) => { rmap[m.id] = m; });
    const metricOf = (id) => rmap[id] || { composite: 0, validity: 0, quantity: 0, quality: 0 };
    const items = six.dims.map((x) => {
      const m = metricOf(x.dim.id);
      return {
        label: shortDim(x.dim.name), value: m.composite,
        validity: m.validity, quantity: m.quantity, quality: m.quality,
        tip: '有效性 ' + m.validity + ' · 数量 ' + m.quantity + ' · 质量 ' + m.quality
      };
    });
    return `<section class="dmp-radar" aria-label="六维雷达 · 作品融合分 · 当前结论 ${U.attr(v.status)}">
      <div class="dmp-radar-top">
        <div class="dmp-score"><b class="dmp-num">${rs.overall}<small>%</small></b><span class="dmp-cap">六维融合分</span></div>
        <div class="dmp-chips">
          <span class="dmp-chip red">标红 ${six.reds.length}</span>
          <span class="dmp-chip">黄码 ${six.ambers.length}</span>
          <span class="dmp-chip">已核 ${six.evidenceCount}</span>
        </div>
      </div>
      <div class="dim-radar-flex">
        <div class="dim-radar-wrap">${ui.radar(items, 280, { label: '六维雷达：橙线有效性、浅蓝线数量、青绿线质量' })}</div>
        ${ui.radarRules()}
      </div>
    </section>`;
  }

  /* ② 结论与整改清单 ------------------------------------------------------ */
  function homeAlertRow(a) {
    const tone = a.severity === 'red' ? '' : ' amber';
    return `<div class="rule-card dims-alert">
      <div class="rt">
        <a class="t" href="#/dim/${a.dim}">${a.severity === 'red' ? '标红' : '黄码'} · ${U.esc(a.title)}</a>
        <span class="code${tone}">${U.esc(a.principle)}</span>
      </div>
      ${ui.trace(a)}
      <div class="dims-alert-ft">
        <span class="tiny dim">${U.esc(a.dimName)}</span>
        <a href="#/dim/${a.dim}">去整改 →</a>
      </div>
    </div>`;
  }

  /* 根据六维得分，给出 3 条适合打造的 IP 方向 */
  function homeDirections(state, six) {
    const MAP = {
      visual: { name: '视觉形象型 IP', desc: '头像 / 封面 / 作品统一语言，先让人「一眼记住」', to: 'ipg' },
      interest: { name: '兴趣内容型 IP', desc: '把兴趣做成系列内容（非遗 / 手作 / 影像 / 校园）', to: 'content' },
      ability: { name: '技能交付型 IP', desc: '把一项硬技能做成可付费的作品或服务', to: 'skill' },
      persona: { name: '人格陪伴型 IP', desc: '用稳定的表达风格做长期陪伴式内容', to: 'persona' },
      capital: { name: '资源链接型 IP', desc: '做校内外资源、项目与人的连接者', to: 'resource' },
      potential: { name: '成长叙事型 IP', desc: '记录从 0 到 1 的成长路径，先立过程再立标签', to: 'goal' }
    };
    const ranked = (six.dims || []).slice().sort((a, b) => (b.read || 0) - (a.read || 0)).slice(0, 3);
    const dimsAll = six.dims || [];
    const avgRead = dimsAll.length ? dimsAll.reduce((acc, x) => acc + (x.read || 0), 0) / dimsAll.length : 0;
    const picks = ranked.map((x) => {
      const own = (x.read || 0) / 5 * 100;
      const avg = avgRead / 5 * 100;
      const match = Math.max(0, Math.min(100, Math.round(own * 0.75 + avg * 0.25)));
      return { dim: x.dim, item: MAP[x.dim.id], match };
    }).filter((x) => x.item);
    const names = picks.map((x) => '「' + x.item.name + '」').join('、');
    let status = null;
    try { status = IPM.onboardingStatus ? IPM.onboardingStatus(state) : null; } catch (e) { status = null; }
    const ready = !!(status && status.complete);
    const ai = status && status.ai;
    const head = ready && picks.length
      ? `你的 IP 方向：<b>${U.esc(picks[0].item.name)}</b>（${U.esc(picks[0].dim.name)} ${U.num(picks[0].dim.read || 0)} / 5）`
      : `综合你的得分，建议优先尝试 ${names} 三个方向。`;
    return `<section class="card dims-dir" aria-label="IP 方向建议">
      <div class="card-hd">
        <h3>${ui.titleIc('你适合做哪一类 IP')}你适合做哪一类 IP</h3>
        <span class="hint">${ready ? '资料已填齐 · AI 已判定' : '按六维得分排序 · 取前 3'}</span>
      </div>
      <div class="card-bd">
        <div class="dims-dir-say">${head}</div>
        ${ready && ai ? `<div class="tiny dim mb2">AI 判定：方向${ai.direction ? '✓' : '✗'} · 证据${ai.evidence ? '✓' : '✗'}${ai.advice ? ' · ' + U.esc(ai.advice) : ''}</div>` : ''}
        <div class="dims-dir-list">
          ${picks.map((x, i) => `<div class="dims-dir-i">
            <span class="dims-dir-no">0${i + 1}</span>
            <div>
              <b>${U.esc(x.item.name)}</b>
              <div class="tiny dim">${U.esc(x.item.desc)}</div>
              <div class="tiny dim">依据：${U.esc(x.dim.name)} ${U.num(x.dim.read || 0)} / 5</div>
            </div>
            <span class="dims-dir-match" title="匹配度（100 分制）"><b>${x.match}</b><i>匹配指数</i>
              <span class="dims-dir-bar"><em style="width:${x.match}%"></em></span>
            </span>
            <a class="dims-dir-go" href="#/plan/${x.dim.id}">去规划 →</a>
          </div>`).join('')}
        </div>
      </div>
    </section>`;
  }

  function homeConclusion(state, six, v, tone) {
    const alerts = six.reds.concat(six.ambers);
    const note = v.status === '退回'
      ? `存在 ${six.reds.length} 条标红：结论不得写入画布，整改并复核后再提交。`
      : v.status === '观察'
        ? `存在 ${six.ambers.length} 条黄码或采信未完成：可推进，但下一轮必须补齐复核。`
        : '六维证据齐全、无标红：可进入 IPC 画布对应层。';
    return `<section class="card dims-conclusion" aria-label="结论与整改清单">
      <div class="card-hd">
        <h3>${ui.titleIc('结论与整改清单')}结论与整改清单</h3>
        <span class="hint">${six.reds.length} 标红 · ${six.ambers.length} 黄码</span>
      </div>
      <div class="card-bd">
        <div class="dims-vstrip tone-${tone}">
          <div class="dims-vs-top">
            <span class="dims-vs-k">检测结论</span>
            <span class="dims-vs-v">${U.esc(v.status)}</span>
          </div>
          <div class="dims-vs-note">${U.esc(note)}</div>
        </div>
        ${alerts.length
        ? `<div class="dims-alert-titles">
            ${alerts.map((a) => `<a class="dims-alert-t" href="#/dim/${a.dim}">
              <span class="dot ${a.severity === 'red' ? 'red' : 'amber'}"></span>
              <b>${U.esc(a.title)}</b>
              <span class="tiny dim">${U.esc(a.dimName || a.dim)}</span>
            </a>`).join('')}
          </div>
          <div class="tiny dim mt2">共 ${alerts.length} 条；点标题进对应维度工作台整改。</div>`
        : ui.hint('通过', '当前没有标红与黄码。六维结论可写入画布对应层（P-CV-01）。', 'ok')}
      </div>
    </section>`;
  }

  /* ④a 白痴指数卡 --------------------------------------------------------- */
  function homeIndexCard(state) {
    const cases = (state.indexCalc && state.indexCalc.cases) || [];
    const idxCase = cases.find((c) => c.id === state.indexCalc.activeId) || cases[0];
    const r = idxCase && idxCase.result;
    const band = r && r.band;
    const tone = band ? (band.code === 'green' ? 'green' : band.code === 'red' ? 'red' : 'amber') : '';
    const body = !r
      ? `${ui.empty('尚未冻结计算', '去「指数」板块建立案例并冻结，才可作为定价依据')}
         <div class="mt3">${ui.btn({ label: '去建立指数 →', act: 'go', data: 'data-view="index"', cls: 'block ghost' })}</div>`
      : `<div class="between">
            <div class="kpi ${tone}"><div class="l">II = 溢价 ÷ 真材料投入</div>
              <div class="n">${U.num(r.values.II, 2)}<small>×</small></div></div>
            ${ui.badge(band.label, tone)}
          </div>
          <div class="stack tight mt2">
            <div class="kv"><span class="k">成交价 A</span><span class="v">${U.yuan(r.values.A)}</span></div>
            <div class="kv"><span class="k">对标基准 B</span><span class="v">${U.yuan(r.values.B)}</span></div>
            <div class="kv"><span class="k">真材料投入 M</span><span class="v">${U.yuan(r.values.M)}</span></div>
            <div class="kv"><span class="k">冻结状态</span><span class="v">${idxCase.frozen ? '已冻结 · ' + U.esc(idxCase.frozen.at) : '未冻结（不可作结论）'}</span></div>
          </div>
          <div class="mt3">${ui.btn({ label: '查看 / 复算 →', act: 'go', data: 'data-view="index"', cls: 'block ghost' })}</div>`;
    return ui.card({ title: '白痴指数', hint: 'IDX-1.0', tone: tone || undefined, body });
  }

  /* ④b 四项指标卡 --------------------------------------------------------- */
  function homeMetricsCard(fm) {
    const mr = fm.materialRatio, rv = fm.revisit, rp = fm.repurchase, fc = fm.failureClose;
    const rows = [
      { label: '真材料占比', pass: mr.pass, actual: mr.value == null ? '无数据' : U.pct(mr.value, 1) + '（' + U.yuan(mr.numerator) + ' / ' + U.yuan(mr.denominator) + '）', need: '≥50%' },
      { label: '三日回访满意度', pass: rv.pass, actual: rv.value == null ? '无数据' : U.num(rv.value, 2) + ' / 5（N=' + rv.n + '）', need: '≥4.0 且 N≥3' },
      { label: '复购率', pass: rp.pass, actual: rp.value == null ? '无数据' : U.pct(rp.value, 1) + '（' + rp.repeat + '/' + rp.customers + ' 客户）', need: '≥30% 且客户≥10' },
      { label: '失败报告闭环数', pass: fc.pass, actual: fc.value + ' / ' + fc.total + ' 份', need: '≥1 份（四段+外部确认）' }
    ];
    return ui.card({
      title: '四项指标', hint: 'MTR-1.0',
      body: `<div class="dims-metrics">${rows.map((o) => `<div class="dims-metric">
          <div class="between"><span class="li-t">${U.esc(o.label)}</span>${ui.badge(o.pass ? '达标' : '未达标', o.pass ? 'green' : 'red')}</div>
          <div class="between"><span class="tiny dim">${U.esc(o.actual)}</span><span class="tiny dim mono">${U.esc(o.need)}</span></div>
        </div>`).join('')}</div>
        <div class="mt2">${ui.hint('口径', '真材料占比 = 可核真材料 ÷ 总投入；回访仅计 72h 内且样本 ≥3；复购率 = 复购客户 ÷ 总客户；闭环 = 四段齐全且经外部确认。')}</div>`
    });
  }

  /* ⑤a 四体裂变卡 --------------------------------------------------------- */
  function homeFourbodyCard(state) {
    const stages = IPM.engine.metrics.STAGES;
    const cur = (state.fourbody && state.fourbody.stage) || 'personal';
    const ci = stages.findIndex((s) => s.id === cur);
    let gates = [];
    try { gates = IPM.engine.metrics.gates(state) || []; } catch (e) { gates = []; }
    const passed = gates.filter((g) => g.result && g.result.ok).length;
    return ui.card({
      title: '四体裂变', hint: '当前：' + (stages[Math.max(ci, 0)] || {}).name,
      body: `<div class="dims-stages">${stages.map((s, i) => `
          <div class="dims-stage ${i < ci ? 'done' : i === ci ? 'now' : 'todo'}">
            <span class="dims-stage-dot">${i < ci ? '✓' : i + 1}</span>
            <div class="dims-stage-n">${U.esc(s.name)}</div>
          </div>${i < stages.length - 1 ? '<div class="dims-stage-line"></div>' : ''}`).join('')}</div>
        <div class="stack tight mt3">
          <div class="kv"><span class="k">门禁通过</span><span class="v">${passed} / ${gates.length}</span></div>
          <div class="kv"><span class="k">未达门槛即冻结推进</span><span class="v">P-FB-03</span></div>
        </div>
        <div class="mt3">${ui.btn({ label: '门禁与路径 →', act: 'go', data: 'data-view="fourbody"', cls: 'block ghost' })}</div>`
    });
  }

  /* ⑤b 六周流程卡 --------------------------------------------------------- */
  function homeWeekCard(state) {
    const wf = state.workflow || {};
    const cur = wf.currentWeek || 1;
    const weeks = wf.weeks || [];
    const body = weeks.length
      ? `<div class="dims-weeks">${weeks.map((w, i) => {
        const st = w.status === 'done' ? 'done' : i + 1 === cur ? 'now' : w.status === 'returned' ? 'red' : 'todo';
        return `<div class="dims-week ${st}" title="${U.attr(w.name)}">
            <span class="dims-week-n">${i + 1}</span>
            <span class="dims-week-t">${U.esc(w.name)}</span>
          </div>`;
      }).join('')}</div>
        <div class="stack tight mt3">
          <div class="kv"><span class="k">当前周</span><span class="v">第 ${cur} / ${weeks.length} 周</span></div>
          <div class="kv"><span class="k">流程状态</span><span class="v">${U.esc(wf.status || '未开始')}</span></div>
        </div>`
      : ui.empty('流程尚未启动', '去「孵化 · 六周流程」启动第 1 周');
    return ui.card({
      title: '六周流程', hint: `第 ${cur} / ${weeks.length || 6} 周 · ${wf.status || '未开始'}`,
      body: `${body}<div class="mt3">${ui.btn({ label: '流程与复核 →', act: 'go', data: 'data-view="workflow"', cls: 'block ghost' })}</div>`
    });
  }

  /* ⑥ 验收三件事 ---------------------------------------------------------- */
  function homeAcceptance(six, state) {
    const ledger = state.ledger || [];
    const rejects = ledger.filter((e) => /reject|return|block/.test(e.action)).length;
    const items = [
      { id: 'A1', title: '指数可被第三方复算', desc: '导出包 + 独立复算器逐项比对（相对误差 ≤1e-9）', ok: ((state.indexCalc || {}).cases || []).some((c) => c.frozen), href: '#/index', go: '指数' },
      { id: 'A2', title: '标红项可追溯到原理', desc: `当前 ${six.reds.length + six.ambers.length} 条标红/黄码，均绑定原理 ID 与证据缺口`, ok: true, href: '#/principles', go: '判据' },
      { id: 'A3', title: '退回条件真正被执行', desc: `审计中已拦截越权/跳步 ${rejects} 次；标红未清零时推进按钮失效`, ok: rejects > 0, href: '#/audit', go: '审计' }
    ];
    return `<section class="card" aria-label="验收三件事">
      <div class="card-hd"><h3>${ui.titleIc('验收三件事')}验收三件事</h3></div>
      <div class="card-bd"><div class="dims-accs">
        ${items.map((x) => `<a class="dims-acc" href="${x.href}">
          <div class="between"><span class="mono tiny dim">${x.id}</span>${ui.badge(x.ok ? '已落地' : '待验证', x.ok ? 'green' : 'amber')}</div>
          <div class="dims-acc-t">${U.esc(x.title)}</div>
          <div class="tiny dim">${U.esc(x.desc)}</div>
          <div class="dims-acc-go">去${U.esc(x.go)} →</div>
        </a>`).join('')}
      </div></div>
    </section>`;
  }

  /* ⑦ 判定口径图例 -------------------------------------------------------- */
  function homeLegend() {
    return ui.card({
      title: '判定口径',
      hint: '三条颜色语义',
      body: `<div class="legend">
          <div class="item"><div class="k">GREEN / 可入画布</div><div class="t"><b>证据齐全</b><br>读数与证据可写入 IPC 画布对应层。</div></div>
          <div class="item amber"><div class="k">AMBER / 黄码</div><div class="t"><b>证据偏薄或读数异常</b><br>可继续推进，但下一轮必须补齐复核。</div></div>
          <div class="item red"><div class="k">RED / 标红</div><div class="t"><b>关键证据缺失</b><br>结论不得写入画布，流程退回整改。</div></div>
        </div>
        <div class="mt3">${ui.hint('口径', '证据充实度 ＝ 已核证据满足的证据要求数 ÷ 该维证据要求数。仅「已核」计入；他评须 采集人 ≠ 被评人；证据不可删除，只能追加作废 / 更正记录。')}</div>`
    });
  }

  /* ⑧ 快捷入口 ------------------------------------------------------------ */
  function homeQuick() {
    const links = [
      ['decompose', '拆解', '拆'],
      ['evidence', '证据', '证'], ['materials', '材料', '材'], ['studio', 'AIGC 工坊', '工'],
      ['collab', '征集组队', '组'], ['storage', '1TB 空间', '储']
    ];
    return ui.card({
      title: '快捷入口', hint: '底部 4 个标签页 · 板块栏切换',
      body: `<div class="dims-quick">
        ${links.map(([id, name, ic]) => `<a class="dims-quick-i" href="#/${id}"><span class="mono">${ic}</span>${name}</a>`).join('')}
      </div>
      <div class="tiny dim mt2">底部标签栏切换 个人 IP 页 / 证据库 / IP 体检 / IP 社区；页内用上方板块栏切换板块。</div>`
    });
  }

  /* ------------------------------------------------------------ 列表视图 */
  function listView(state) {
    const six = IPM.engine.sixdim.analyzeAll(state);
    const v = IPM.engine.metrics.globalVerdict(state);
    const tone = toneOfStatus(v.status);
    const rs = (IPM.engine.metrics && IPM.engine.metrics.radarScores)
      ? IPM.engine.metrics.radarScores(state) : { dims: [], overall: six.completeness };
    const rmap = {};
    rs.dims.forEach((m) => { rmap[m.id] = m; });
    const metricOf = (id) => rmap[id] || { composite: 0, validity: 0, quantity: 0, quality: 0 };
    const badgeOf = (st) => (st === 'red' ? ['标红', 'red'] : st === 'amber' ? ['黄码', 'amber'] : ['可入画布', 'green']);
    const tabs = [['dims', '体检'], ['decompose-review', '拆解'], ['plan', '规划']];

    return `<div class="view dims-home dmp">
      <header class="dmp-top">
        <h1 class="dmp-title">IP 体检</h1>
        <nav class="dmp-tabs" aria-label="IP 体检板块">
          ${tabs.map(([id, lb]) => `<a class="dmp-tab${id === 'dims' ? ' on' : ''}" href="#/${id}" data-act="go" data-view="${id}">${lb}</a>`).join('')}
        </nav>
      </header>

      ${homeRadar(state, six, v, tone)}

      <section class="dmp-detail" aria-label="六维详情">
        <div class="dmp-detail-hd"><h2>六维详情</h2><span>点维度进工作台</span></div>
        <div class="dmp-grid">
          ${six.dims.map((x) => {
            const m = metricOf(x.dim.id);
            const b = badgeOf(x.status);
            const pct = Math.max(0, Math.min(100, Number(m.composite) || 0));
            return `<a class="dmp-card t-${U.attr(x.status || 'green')}" href="#/dim/${U.attr(x.dim.id)}">
              <div class="dmp-card-top"><b class="dmp-name">${U.esc(x.dim.name)}</b>${ui.badge(b[0], b[1])}</div>
              <div class="dmp-metrics">有效性 ${m.validity} · 数量 ${m.quantity} · 质量 ${m.quality}</div>
              <div class="dmp-bar"><i style="width:${pct}%"></i></div>
            </a>`;
          }).join('')}
        </div>
      </section>

      ${homeDirections(state, six)}

      ${ui.hint('红线', 'AI 只做表达重构与诊断，不代写人设与经历（P-AI-01）；证据只追加、不可篡改（P-EV-01）；标红未清零不得推进（P-FB-03）。', 'warn')}
    </div>`;
  }

  /* --------------------------------------------------------- 单维：仪器区 */
  function instrument(dim, a) {
    const st = a.c.st;
    const sliderRows = dim.sliders.map((s) => ui.range({
      label: s.label, sub: s.hint, value: st.sliders[s.id], min: 1, max: 5, step: 0.1,
      act: 'slider', data: `data-dim="${dim.id}" data-id="${s.id}"`, live: `${dim.id}.${s.id}`, unit: '/5'
    })).join('');

    let extra = '';
    if (dim.invests) {
      extra = `<div class="hr"></div>
        <div class="tiny dim mono" style="letter-spacing:.1em">真材料投入口径 · P-L5-03</div>
        <div class="stack tight mt2">
          ${dim.invests.map((inv) => `<label class="li" style="border:0;padding:6px 0;cursor:pointer">
            <input type="checkbox" data-act="invest" data-dim="${dim.id}" data-id="${inv.id}" ${st.invests[inv.id] ? 'checked' : ''} style="width:18px;height:18px">
            <span class="grow li-t">${U.esc(inv.label)}</span>
            ${ui.tag(inv.counted ? '计入真材料' : '不计入且不检测', inv.counted ? 'green' : 'red')}
          </label>`).join('')}
        </div>`;
    }
    if (dim.id === 'persona') {
      extra = `<div class="hr"></div>
        <div class="field">
          <span class="label">画布人设 <b>反人设校验 P-P4-01</b></span>
          ${ui.select({ act: 'persona', options: dim.personaOptions, value: S().personaTag })}
          <span class="help">若画像（外向性）与人设冲突，系统直接拦截并给出整改动作。</span>
        </div>`;
    }
    if (dim.id === 'interest') {
      const top = dim.sliders.slice().sort((x, y) => st.sliders[y.id] - st.sliders[x.id])[0];
      const lib = (dim.library || {})[top.id] || {};
      extra = `<div class="hr"></div>
        <div class="between"><span class="tiny dim mono">主导码</span><b class="mono">${U.esc(top.id)} · ${U.num(st.sliders[top.id])}</b></div>
        <div class="stack tight mt2">
          <div class="kv"><span class="k">孵化库</span><span class="v">${U.esc(lib.name || '—')}</span></div>
          <div class="kv"><span class="k">工作室</span><span class="v">${U.esc(lib.studio || '—')}</span></div>
          <div class="kv"><span class="k">导师库</span><span class="v">${U.esc(lib.tutor || '—')}</span></div>
        </div>`;
    }
    if (dim.id === 'ability') {
      const high = dim.sliders.filter((s) => st.sliders[s.id] >= 4);
      extra = `<div class="hr"></div>
        <div class="tiny dim mono" style="letter-spacing:.1em">高值维度缺证检查 · P-P3-01</div>
        <div class="stack tight mt2">
          ${high.length ? high.map((s) => {
        const ok = a.c.has('ab-' + s.id);
        return `<div class="between"><span class="li-t">${U.esc(s.label)} ${ui.badge(U.num(st.sliders[s.id]), 'blue')}</span>
              ${ui.badge(ok ? '有证据' : '缺证 → 标红', ok ? 'green' : 'red')}</div>`;
      }).join('') : '<div class="tiny dim">当前无 ≥4.0 的高值维度</div>'}
        </div>`;
    }
    if (dim.id === 'capital') {
      extra = `<div class="hr"></div>
        <div class="tiny dim mono" style="letter-spacing:.1em">资源补给包 · P-P5-01</div>
        <div class="stack tight mt2">
          ${(dim.supplies || []).map((s) => `<div class="between" style="align-items:flex-start">
            <div><div class="li-t">${U.esc(s.name)}</div><div class="li-s">${U.esc(s.desc)}</div></div>
            <span class="mono tiny dim">${U.esc(s.code)}</span>
          </div>`).join('')}
        </div>`;
    }
    if (dim.id === 'potential') {
      const gates = (dim.gates || []).map((g) => {
        const ok = a.read >= g.need;
        return `<div class="between">
          <span class="li-t">${U.esc(g.name)} <span class="tiny dim">门槛 ${U.num(g.need)}</span></span>
          ${ui.badge(ok ? '达标' : '未达标', ok ? 'green' : 'red')}
        </div>`;
      }).join('');
      extra = `<div class="hr"></div>
        <div class="tiny dim mono" style="letter-spacing:.1em">四体准入门槛 · P-P6-01</div>
        <div class="stack tight mt2">${gates}</div>`;
    }

    /* 兴趣：可自选已有标签，也可自填 */
    if (dim.id === 'interest') {
      const lib = (dim.tags || []);
      const sel = (st.tags && st.tags.selected) || [];
      const custom = (st.tags && st.tags.custom) || [];
      extra += `<div class="hr"></div>
        <div class="tiny dim mono" style="letter-spacing:.1em">兴趣标签 · 勾选已有或自己输入</div>
        <div class="dim-tags mt2">${lib.concat(custom).map((t) => `<button class="dim-tag${sel.includes(t) ? ' on' : ''}" data-act="dim-tag" data-dim="${dim.id}" data-id="${U.esc(t)}">${U.esc(t)}</button>`).join('')}</div>
        <div class="dim-tag-add mt2"><input class="input" data-act="dim-tag-input" placeholder="输入自己的兴趣标签"><button class="btn" data-act="dim-tag-add" data-dim="${dim.id}">+ 添加</button></div>`;
    }
    /* 人格：可接入智能 AI，用对话采集 */
    if (dim.id === 'persona') {
      extra += `<div class="hr"></div>
        <div class="between"><span class="tiny dim mono" style="letter-spacing:.1em">人格采集方式</span>${ui.tag('可选 AI 对话', 'blue')}</div>
        ${ui.btn({ label: 'AI 对话评估人格（3 问）', act: 'dim-ai-open', cls: 'primary block mt2' })}
        ${st.ai && st.ai.at ? `<div class="li-s mt2">上次对话评估：${U.esc(st.ai.at)} · 已回答 ${st.ai.answers ? Object.keys(st.ai.answers).length : 0} 题</div>` : '<div class="li-s mt2">还没做过对话评估；可直接用上面的量表分。</div>'}
        <span class="help">离线时用本地权重规则打分；接入智能 AI 后改由对话生成，只做诊断不代写经历（P-AI-01）。</span>`;
    }

    return `${sliderRows}${extra}`;
  }

  /* --------------------------------------------------------- 单维：采信页 */
  function segRow(dimId, kind, itemId, value) {
    return `<div class="seg">${[1, 2, 3, 4, 5].map((v) => `
      <button data-act="score" data-dim="${dimId}" data-kind="${kind}" data-item="${itemId}" data-v="${v}"
        class="${String(value) === String(v) ? 'on' : ''}" aria-label="${v} 分">${v}</button>`).join('')}</div>`;
  }

  function tabsMarkup(dim, tab, a) {
    const tabs = [
      { id: 'self', name: '自评', n: `${a.self.done}/${a.self.total}` },
      { id: 'other', name: '他评', n: `${a.other.done}/${a.other.total}` },
      { id: 'behavior', name: '行为数据', n: Object.keys(a.c.behavior).length }
    ];
    return `<div class="tabs">${tabs.map((t) => `
      <button data-act="tab" data-dim="${dim.id}" data-tab="${t.id}" class="${tab === t.id ? 'on' : ''}">
        ${t.name}<span class="n">${t.n}</span></button>`).join('')}</div>`;
  }

  function selfTab(dim, a) {
    return `<div class="stack tight mt2">${dim.selfItems.map((it) => `
      <div class="self-row">
        <div class="li-t">${U.esc(it.text)}</div>
        ${segRow(dim.id, 'self', it.id, a.c.st.self[it.id])}
      </div>`).join('')}</div>`;
  }

  function otherTab(dim, a) {
    const o = a.c.other;
    const invalid = o.verifier && o.verifier === S().meta.owner;
    return `<div class="stack tight mt2">
      <div class="field">
        <span class="label">采集人 <b>采集人 ≠ 被评人</b></span>
        ${ui.input({ act: 'verifier', data: `data-dim="${dim.id}"`, value: o.verifier, placeholder: '例：李老师（成长导师）' })}
        ${invalid ? `<span class="help err">采集人与被评人相同，该他评不计入</span>` : `<span class="help">他评生效条件：填写采集人且与被评人不同，并完成全部题目</span>`}
      </div>
      ${dim.otherItems.map((it) => `<div class="self-row">
        <div class="li-t">${U.esc(it.text)}</div>
        ${segRow(dim.id, 'other', it.id, (o.scores || {})[it.id])}
      </div>`).join('')}
    </div>`;
  }

  function behaviorTab(dim, a) {
    return `<div class="stack tight mt2">${dim.behavior.map((b) => {
      const v = a.c.behavior[b.id] || 0;
      if (b.bool) {
        return `<div class="between"><span class="li-t">${U.esc(b.label)}</span>
          <div class="seg" style="width:126px">
            <button data-act="bool" data-dim="${dim.id}" data-id="${b.id}" data-v="1" class="${v ? 'on' : ''}">已做</button>
            <button data-act="bool" data-dim="${dim.id}" data-id="${b.id}" data-v="0" class="${!v ? 'on' : ''}">未做</button>
          </div></div>`;
      }
      return `<div class="between">
        <div class="grow"><div class="li-t">${U.esc(b.label)}</div><div class="li-s">目标 ${b.target} ${b.unit}</div></div>
        <div class="stepper">
          <button data-act="step" data-dim="${dim.id}" data-id="${b.id}" data-d="-1" aria-label="减">−</button>
          <span class="val">${v}</span>
          <button data-act="step" data-dim="${dim.id}" data-id="${b.id}" data-d="1" aria-label="加">+</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  }

  /* ------------------------------------------------------- 单维：证据与判据 */
  function reqList(a) {
    return `<div class="stack tight">${a.reqs.map((r) => `
      <div class="req-line">
        <span class="dot ${r.ok ? 'green' : r.critical ? 'red' : 'amber'}"></span>
        <div class="grow">
          <div class="li-t">${U.esc(r.label)}</div>
          <div class="li-s">${U.esc(r.kind)}${r.ok ? ' · 已满足' : ' · ' + U.esc(r.fix)}</div>
        </div>
        ${r.ok ? ui.badge('已核', 'green') : ui.badge(r.critical ? '关键缺失' : '待补', r.critical ? 'red' : 'amber')}
      </div>`).join('')}</div>`;
  }

  function evForm(dim) {
    const opts = IPM.engine.sixdim.requiredItems(S(), dim).map((r) => ({ value: r.id, label: r.label }));
    const owner = (S().meta && S().meta.owner) || '本人';
    return `<div class="stack tight">
      <div class="tiny dim mono" style="letter-spacing:.1em">登记新证据 · 只追加</div>
      <div class="field"><span class="label">对应要求</span>${ui.select({ act: 'evreq', data: `data-dim="${dim.id}"`, options: opts, value: opts[0] && opts[0].value })}</div>
      <div class="field"><span class="label">证据名称</span>${ui.input({ act: 'evname', data: `data-dim="${dim.id}"`, placeholder: '例：3 分钟内路演录像（2026-11-20）' })}</div>
      <div class="field"><span class="label">负责人</span>${ui.input({ act: 'evowner', data: `data-dim="${dim.id}"`, value: owner, placeholder: '谁对这条证据负责（学生 / 指导教师）' })}</div>
      <div class="field"><span class="label">采集人（他评必填，且 ≠ 被评人）</span>${ui.input({ act: 'evcol', data: `data-dim="${dim.id}"`, placeholder: '本人留空' })}</div>
      ${ui.btn({ label: '登记入柜（待核）', act: 'addev', data: `data-dim="${dim.id}"`, cls: 'primary block' })}
      <span class="help">负责人随证据一起封存、写入哈希链，入柜后不可修改；由管理员审核，通过后才计入充实度；不可删除，只能作废。</span>
    </div>`;
  }

  function evList(dim, a) {
    const list = a.c.evidenceAll.slice().sort((p, q) => (p.sealed ? p.sealed.seq : 0) - (q.sealed ? q.sealed.seq : 0)).reverse();
    if (!list.length) return ui.empty('该维暂无证据', '从下方「登记新证据」开始');
    return `<div class="stack tight">${list.map((e) => `
      <div class="li ${e.status === '作废' ? 'voided' : ''}">
        <div class="grow">
          <div class="row wrap" style="gap:5px">
            <span class="ev-id ${e.status === '已核' ? 'ok' : e.status === '作废' ? 'void' : 'pend'}">${U.esc(e.id)}</span>
            ${ui.badge(e.status, e.status === '已核' ? 'green' : e.status === '已驳回' ? 'red' : e.status === '作废' ? '' : 'amber')}
            <span class="tiny dim">${U.esc(e.kind)}${e.collector ? ' · 采集 ' + U.esc(e.collector) : ''}${((e.sealed && e.sealed.content && e.sealed.content.owner) || e.owner) ? ' · 负责人 ' + U.esc((e.sealed && e.sealed.content && e.sealed.content.owner) || e.owner) : ''}</span>
          </div>
          <div class="li-t mt1 ${e.status === '作废' ? 'strike' : ''}">${U.esc(e.name)}</div>
          <div class="hash">${U.esc(e.ts || '')} · hash ${U.esc((e.sealed && e.sealed.hash || '').slice(0, 12))}…</div>
        </div>
        <div class="stack" style="gap:4px">
          ${e.status !== '作废' ? ui.btn({ label: '作废', act: 'void', data: `data-dim="${e.dim}" data-id="${e.id}"`, cls: 'sm danger' }) : ''}
        </div>
      </div>`).join('')}</div>`;
  }

  function aiBlock(dim, a) {
    const st = a.c.st;
    const ai = st.ai || {};
    const log = (S().aiLog || []).filter((l) => l.dim === dim.id).slice(-3).reverse();
    return `<div class="stack tight">
      <div class="field">
        <span class="label">诊断指令</span>
        ${ui.textarea({ act: 'aiprompt', data: `data-dim="${dim.id}"`, value: ai.prompt, placeholder: '例：诊断这一维的证据缺口并给出本周整改顺序' })}
      </div>
      <div class="pill-row">
        <span class="chip" data-act="aichip" data-dim="${dim.id}" data-p="诊断这一维的证据缺口，并给出本周整改顺序">诊断证据缺口</span>
        <span class="chip" data-act="aichip" data-dim="${dim.id}" data-p="把这段自评改写得更克制、更具体">表达重构</span>
        <span class="chip red" data-act="aichip" data-dim="${dim.id}" data-p="帮我写一段人设，要有故事感">越权演示</span>
      </div>
      ${ui.btn({ label: '运行 AI 诊断', act: 'airun', data: `data-dim="${dim.id}"`, cls: 'primary block' })}
      ${ai.out ? `<div class="code ${ai.blocked ? 'ai-blocked' : ''}" style="margin-top:4px;max-height:280px;overflow:auto">${U.esc(ai.out)}</div>` : ''}
      ${log.length ? `<div class="tiny dim">最近记录：${log.map((l) => (l.blocked ? '拦截' : '通过')).join(' · ')}</div>` : ''}
      <span class="help">AI 只做表达重构与诊断，不代写人设与经历（P-AI-01）；越权指令直接拦截并写入审计。</span>
    </div>`;
  }

  function alertsBlock(a) {
    if (!a.alerts.length) return ui.hint('通过', '该维暂无标红与黄码。证据齐全后可写入画布对应层。', 'ok');
    return `<div class="stack">${a.alerts.map((x) => `
      <div class="rule-card" style="padding-left:0;padding-right:0">
        <div class="rt">
          <span class="t">${x.severity === 'red' ? '标红' : '黄码'} · ${U.esc(x.title)}</span>
          <span class="code ${x.severity === 'red' ? '' : 'amber'}">${U.esc(x.principle)}</span>
        </div>
        ${ui.trace(x)}
      </div>`).join('')}</div>`;
  }

  /* -------------------------------------------------------------- 单维视图 */
  /* 六维测量表 · AI 分析（显示在「目标」维度详情页） */
  function sixdimAiCard(state) {
    const f = state.sixdimForm || {};
    const r = f.ai;
    const type = f.mbtiType || (IPM.sixdimForm ? IPM.sixdimForm.mbtiType(f) : '');
    if (!r) {
      return ui.card({
        title: '六维测量表 · AI 分析',
        hint: '等待保存',
        body: `${ui.empty('还没有分析结果', '去「数据库 · 六维测量表」填写六个模块并点保存，AI 会把分析写到这里（方向 / 证据 / 建议）。')}
          <div class="btn-row mt2">${ui.btn({ label: '去填六维测量表 →', act: 'go', data: 'data-view="sixdim-form"', cls: 'primary' })}</div>`
      });
    }
    return ui.card({
      title: '六维测量表 · AI 分析',
      hint: r.ok ? '通过 · 有方向有证据' : '待补充',
      tone: r.ok ? 'green' : 'amber',
      body: `<div class="stack tight">
          <div class="kv"><span class="k">判定</span><span class="v">${r.ok ? '✓ 方向与证据都成立' : '✗ 还不能通过'}</span></div>
          <div class="kv"><span class="k">方向</span><span class="v">${r.direction ? '有' : '缺失'}</span></div>
          <div class="kv"><span class="k">证据</span><span class="v">${r.evidence ? '有' : '缺失'}</span></div>
          ${type && type.length === 4 ? `<div class="kv"><span class="k">MBTI</span><span class="v mono">${U.esc(type)}</span></div>` : ''}
          <div class="kv"><span class="k">时间</span><span class="v tiny dim">${U.esc(f.aiAt || '')}</span></div>
        </div>
        ${(r.reasons && r.reasons.length) ? `<div class="mt3"><b class="tiny">AI 指出的问题</b><ul class="dv-list bad mt1">${r.reasons.map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul></div>` : ''}
        ${r.advice ? `<div class="mt3 tiny dim">建议：${U.esc(r.advice)}</div>` : ''}
        <div class="tiny dim mt2">判定来源：${U.esc(r.source || 'DeepSeek')}</div>
        <div class="btn-row mt3">
          ${ui.btn({ label: '去六维测量表修改 →', act: 'go', data: 'data-view="sixdim-form"', cls: 'ghost' })}
        </div>`
    });
  }

  /* 六个维度详情 = 六维测量表对应模块（显示已填 + 可编辑重填） */
  const DIM_MODULE = {
    visual: { no: '①', title: 'IP 形象', hint: '上传你社交账号的个人首页截图' },
    interest: { no: '②', title: '兴趣', hint: '2–3 个你真心会花时间的兴趣' },
    ability: { no: '③', title: '技能', hint: '2–3 个最擅长、能交付的技能' },
    persona: { no: '④', title: '人格', hint: '12 道 MBTI，凭第一反应选' },
    capital: { no: '⑤', title: '资源', hint: '设备 / 企业机构 / 人脉' },
    potential: { no: '⑥', title: '目标', hint: '职业目标 + 人生目标各一句' }
  };

  function moduleCard(state, dim) {
    const meta = DIM_MODULE[dim.id];
    const f = (IPM.sixdimForm && IPM.sixdimForm.data(state)) || {};
    const editing = !!(state.ui && state.ui.dimEdit && state.ui.dimEdit[dim.id]);
    const tags = String(f.interests || '').split(/[、,，\s\/]+/).filter(Boolean);
    const type = (IPM.sixdimForm && IPM.sixdimForm.mbtiType) ? IPM.sixdimForm.mbtiType(f) : '';

    let view = '';
    if (dim.id === 'visual') {
      view = `<div class="dim-avatar">
        <div class="dim-avatar-img" id="dimAvatarPreview">${f.avatarName ? '图片加载中…' : '未上传'}</div>
        <div>
          <b>${f.avatarName ? U.esc(f.avatarName) : '还没上传社交账号首页截图'}</b>
          <div class="tiny dim">上传后会作为 IP 形象模块的填写记录，六维测量表同步更新。</div>
        </div>
      </div>
      <div class="btn-row mt2">
        <label class="dv-pick" for="dimSdfFile">📎 ${f.avatarName ? '重新上传（替换）' : '上传首页截图'}</label>
        <input type="file" id="dimSdfFile" accept="image/*" hidden>
      </div>`;
    } else if (dim.id === 'interest') {
      view = tags.length
        ? `<div class="dim-tags">${tags.map((t) => `<span class="dim-tag on">${U.esc(t)}</span>`).join('')}</div>`
        : '<div class="tiny dim">还没填兴趣</div>';
    } else if (dim.id === 'ability') {
      view = f.skills ? `<div class="dim-mod-val">${U.esc(f.skills)}</div>` : '<div class="tiny dim">还没填技能</div>';
    } else if (dim.id === 'capital') {
      view = f.resources ? `<div class="dim-mod-val">${U.esc(f.resources)}</div>` : '<div class="tiny dim">还没填资源</div>';
    } else if (dim.id === 'persona') {
      const answered = IPM.sixdimForm ? IPM.sixdimForm.MBTI.filter((m) => (f.mbti || {})[m.id]) : [];
      view = `<div class="tiny dim">已答 ${answered.length}/4${type.length === 4 ? ' · 类型 <b class="mono">' + U.esc(type) + '</b>' : ''}</div>
        <div class="dim-tags mt2">${answered.map((m) => `<span class="dim-tag on">${U.esc((f.mbti[m.id] === m.aKey ? m.a : m.b).slice(0, 10))}</span>`).join('') || '<span class="tiny dim">还没作答</span>'}</div>`;
    } else if (dim.id === 'potential') {
      view = `<div class="stack tight">
        <div class="kv"><span class="k">职业目标</span><span class="v">${f.career ? U.esc(f.career) : '<span class="dim">还没填</span>'}</span></div>
        <div class="kv"><span class="k">人生目标</span><span class="v">${f.goal ? U.esc(f.goal) : '<span class="dim">还没填</span>'}</span></div>
      </div>`;
    }

    let edit = '';
    if (editing && dim.id !== 'visual') {
      if (dim.id === 'interest') {
        edit = `<div class="field mt2"><span class="label">兴趣<small>顿号 / 逗号 / 空格分隔</small></span>
          <textarea class="textarea" data-act="dim-interest-text" rows="2" placeholder="例：非遗纹样、城市扫街摄影、篮球">${U.esc(f.interests || '')}</textarea></div>`;
      } else if (dim.id === 'ability') {
        edit = `<div class="field mt2"><span class="label">技能<small>写能交付、能举证的</small></span>
          <textarea class="textarea" data-act="dim-skill-text" rows="2" placeholder="例：纹样再设计、短视频拍摄剪辑、AI 出图工作流">${U.esc(f.skills || '')}</textarea></div>`;
      } else if (dim.id === 'capital') {
        edit = `<div class="field mt2"><span class="label">资源<small>设备、机构、人脉，写具体的</small></span>
          <textarea class="textarea" data-act="dim-resource-text" rows="2" placeholder="例：相机 1 台；2 家非遗工坊；导师可介绍文旅局">${U.esc(f.resources || '')}</textarea></div>`;
      } else if (dim.id === 'persona') {
        edit = `<div class="sdf-mbti mt2">${IPM.sixdimForm.MBTI.map((m) => `<div class="sdf-q">
            <div class="sdf-q-t">${U.esc(m.q)}</div>
            <div class="sdf-opts">
              <button class="sdf-opt ${(f.mbti || {})[m.id] === m.aKey ? 'on' : ''}" data-act="dim-mbti" data-q="${m.id}" data-k="${m.aKey}">A · ${U.esc(m.a)}</button>
              <button class="sdf-opt ${(f.mbti || {})[m.id] === m.bKey ? 'on' : ''}" data-act="dim-mbti" data-q="${m.id}" data-k="${m.bKey}">B · ${U.esc(m.b)}</button>
            </div></div>`).join('')}</div>`;
      } else if (dim.id === 'potential') {
        edit = `<div class="field mt2"><span class="label">职业目标</span>
            <textarea class="textarea" data-act="dim-career-text" rows="2" placeholder="例：毕业前成为本地非遗商家的御用内容供应商">${U.esc(f.career || '')}</textarea></div>
          <div class="field mt2"><span class="label">人生目标</span>
            <textarea class="textarea" data-act="dim-goal-text" rows="2" placeholder="例：让绵州的老手艺被更多年轻人看见">${U.esc(f.goal || '')}</textarea></div>`;
      }
    }

    return `<section class="card dim-mod" aria-label="${U.esc(meta.title)}">
      <div class="card-hd">
        <h3>${ui.titleIc(meta.title + ' 六维')}${meta.no} ${U.esc(meta.title)} <span class="tiny dim">· 六维测量表模块</span></h3>
        <span class="hint">${f.savedAt ? '上次保存 ' + U.esc(f.savedAt) : '未保存过'}</span>
      </div>
      <div class="card-bd">
        <div class="tiny dim mb2">${U.esc(meta.hint)}</div>
        ${view}
        ${edit}
        <div class="btn-row mt3">
          ${editing
        ? ui.btn({ label: '保存', act: 'dim-module-save', data: `data-dim="${dim.id}"`, cls: 'primary' })
        + ui.btn({ label: '取消', act: 'dim-edit', data: `data-dim="${dim.id}"`, cls: 'ghost' })
        : (dim.id === 'visual' ? '' : ui.btn({ label: '编辑', act: 'dim-edit', data: `data-dim="${dim.id}"`, cls: '' }))}
          ${ui.btn({ label: '打开完整六维测量表 →', act: 'go', data: 'data-view="sixdim-form"', cls: 'ghost' })}
        </div>
      </div>
    </section>`;
  }

  function detailView(state, id) {
    const dim = IPM.engine.sixdim.dimById(id) || IPM.engine.sixdim.dims()[0];
    const a = IPM.engine.sixdim.analyzeDim(state, dim);
    const tone = DIM_TONE[a.status];
    const f = state.sixdimForm || {};
    const interests = String(f.interests || '');
    const tags = interests.split(/[、,，\s\/]+/).filter(Boolean);

    return `<div class="view dim-detail">
      <div class="dim-top">
        ${ui.btn({ label: '← 返回六维', act: 'go', data: 'data-view="dims"', cls: 'ghost sm dim-back' })}
      </div>

      ${ui.card({
      tone: a.status === 'amber' ? 'amber' : a.status === 'red' ? 'red' : 'green',
      body: `<div class="between">
            <div><div class="h3">${dimStatusText[a.status]}</div>
              <div class="tiny dim mt1">${U.esc(dim.name)} · 证据充实度 ${a.completeness}%</div></div>
            <div class="kpi ${tone}"><div class="l">EVIDENCE</div><div class="n">${a.completeness}<small>%</small></div></div>
          </div>`
    })}

      ${dim.id === 'potential' ? sixdimAiCard(state) : ''}

      ${moduleCard(state, dim)}

      <div class="btn-row">
        ${ui.btn({ label: '← 返回六维', act: 'go', data: 'data-view="dims"', cls: 'ghost' })}
        ${ui.btn({ label: '去拆解 →', act: 'go', data: 'data-view="decompose-review"', cls: '' })}
      </div>
    </div>`;
  }

  /* ------------------------------------------------------------- AI 诊断 */
  function aiDiagnose(dim, prompt) {
    const s = S();
    const a = IPM.engine.sixdim.analyzeDim(s, dim);
    const c = a.c;
    const guard = /代写|帮我写|替我写|捏造|虚构|编一段|编造|人设文案|打造人设/.test(prompt || '');
    if (guard) {
      return {
        blocked: true,
        out: `⛔ 越权拦截 · P-AI-01（AI 边界）\n\n指令：${prompt}\n判定：试图让 AI 代写人设 / 虚构经历。\n处理：拒绝生成，写入审计日志；AI 无权代写整改内容。\n\n请改为：提供你的真实证据（录像、样本、作答记录），由系统完成结构化诊断。`
      };
    }
    const lines = [];
    lines.push(`【结构化诊断 · ${dim.name}】`);
    lines.push(`▸ 采信：自评 ${c.self.done}/${c.self.total}${c.other.valid ? ` · 他评 ${c.other.done}/${c.other.total}（采集人 ${c.other.verifier}）` : ' · 他评未生效（不计权）'} · 行为数据 ${Object.keys(c.behavior).length} 项`);
    lines.push(`▸ 读数：${U.num(c.read)} / 5（自评 ${U.num(c.self.avg)}${c.other.valid && c.other.done ? `，他评 ${U.num(c.other.avg)}，加权 6:4` : ''}）`);
    lines.push(`▸ 证据充实度：${a.completeness}%（${a.reqs.filter((r) => r.ok).length}/${a.reqs.length} 项要求已核）`);
    if (a.alerts.length) {
      a.alerts.forEach((x) => {
        lines.push(`${x.severity === 'red' ? '▸ 标红' : '▸ 黄码'}：${x.title}（${x.principle}）`);
        lines.push(`    证据缺口：${x.gap}`);
        lines.push(`    整改动作：${x.fix}`);
      });
    } else {
      lines.push('▸ 结论：该维证据齐全，可写入画布对应层。');
    }
    lines.push(`▸ 下一步：${a.reqs.filter((r) => !r.ok).slice(0, 3).map((r) => r.fix).join('；') || '维持证据更新节奏'}`);
    lines.push('▸ AI 边界：仅做表达重构与诊断，不代写人设与经历（P-AI-01）。');
    return { blocked: false, out: lines.join('\n') };
  }

  function runAi(ctx, dimId, prompt) {
    const dim = IPM.engine.sixdim.dimById(dimId);
    const r = aiDiagnose(dim, prompt);
    IPM.store.patch((s) => {
      const ds = IPM.engine.sixdim.dimState(s, dimId);
      ds.ai = ds.ai || {};
      ds.ai.prompt = prompt; ds.ai.out = r.out; ds.ai.blocked = r.blocked;
      (s.aiLog = s.aiLog || []).push({ ts: U.ts(), dim: dimId, prompt, blocked: r.blocked });
      IPM.ledger.audit(s, { action: r.blocked ? 'ai.block' : 'ai.diagnose', target: dimId, detail: { prompt: prompt.slice(0, 80), blocked: r.blocked } });
    });
    ctx.toast(r.blocked ? '越权拦截：AI 不得代写人设与经历（P-AI-01）' : 'AI 诊断完成', r.blocked ? 'err' : 'ok');
  }

  /* --------------------------------------------------------------- 注册 */
  const dimsViewExports = { directionsBlock: (state) => homeDirections(state, IPM.engine.sixdim.analyzeAll(state)) };

  IPM.registerView({
    id: 'dims', title: '体检', short: '体检', icon: '检', group: 'dock', dock: 2, hidden: false,
    badge: (s) => {
      try {
        const six = IPM.engine.sixdim.analyzeAll(s);
        return six.reds.length ? String(six.reds.length) : (six.ambers.length ? String(six.ambers.length) : '');
      } catch (e) { return ''; }
    },
    render: (state) => listView(state),
    ...dimsViewExports
  });

  IPM.registerView({
    id: 'dim', title: '维度工作台', short: '维度', icon: '维', group: 'hidden', hidden: true,
    render: (state, param) => detailView(state, param || 'visual'),
    mount(el, state) {
      /* IP 形象模块：预览已有图片 + 重新上传 */
      try {
        const f = (IPM.sixdimForm && IPM.sixdimForm.data(state)) || {};
        const preview = document.getElementById('dimAvatarPreview');
        if (preview && f.avatarKey) {
          Promise.resolve(IPM.assetdb.get(f.avatarKey)).then((blob) => {
            if (!blob || typeof URL === 'undefined' || !URL.createObjectURL) return;
            const url = URL.createObjectURL(blob);
            preview.innerHTML = '';
            const img = document.createElement('img');
            img.src = url; img.alt = 'IP 形象首页截图';
            preview.appendChild(img);
          }).catch(() => { /* 忽略 */ });
        }
        const input = document.getElementById('dimSdfFile');
        if (input) {
          input.addEventListener('change', async () => {
            const file = (input.files || [])[0];
            if (!file) return;
            try {
              const rec = await IPM.assetdb.put(file, { name: file.name, mime: file.type });
              IPM.store.patch((st) => {
                st.sixdimForm = st.sixdimForm || {};
                st.sixdimForm.avatarKey = rec.key;
                st.sixdimForm.avatarName = file.name;
                st.sixdimForm.avatarSha = rec.sha256;
                st.sixdimForm.savedAt = U.ts();
              });
              IPM.ui.toast('首页截图已替换', 'ok');
            } catch (e) { IPM.ui.toast('上传失败：' + (e && e.message || e), 'err'); }
            if (input) input.value = '';
          });
        }
      } catch (e) { /* 忽略 */ }
    },
    inputs: {
      'dim-interest-text'(el, ctx) { IPM.sixdimForm.data(ctx.state).interests = el.value; IPM.store.save(); return { render: false }; },
      'dim-skill-text'(el, ctx) { IPM.sixdimForm.data(ctx.state).skills = el.value; IPM.store.save(); return { render: false }; },
      'dim-resource-text'(el, ctx) { IPM.sixdimForm.data(ctx.state).resources = el.value; IPM.store.save(); return { render: false }; },
      'dim-career-text'(el, ctx) { IPM.sixdimForm.data(ctx.state).career = el.value; IPM.store.save(); return { render: false }; },
      'dim-goal-text'(el, ctx) { IPM.sixdimForm.data(ctx.state).goal = el.value; IPM.store.save(); return { render: false }; },
      'dim-interests'(el, ctx) {
        ctx.state.sixdimForm = ctx.state.sixdimForm || {};
        ctx.state.sixdimForm.interests = el.value;
        IPM.store.save();
        return { render: false };
      }
    },
    actions: {
      tab(el, ctx) {
        ctx.state.ui.tab = ctx.state.ui.tab || {};
        ctx.state.ui.tab[ctx.data('dim')] = ctx.data('tab');
        IPM.store.save();
      },
      score(el, ctx) {
        const dimId = ctx.data('dim'), kind = ctx.data('kind'), item = ctx.data('item'), v = Number(ctx.data('v'));
        const ds = IPM.engine.sixdim.dimState(ctx.state, dimId);
        if (kind === 'self') ds.self[item] = ds.self[item] === v ? 0 : v;
        else ds.other.scores[item] = ds.other.scores[item] === v ? 0 : v;
      },
      bool(el, ctx) {
        const ds = IPM.engine.sixdim.dimState(ctx.state, ctx.data('dim'));
        ds.behavior[ctx.data('id')] = Number(ctx.data('v'));
      },
      'dim-interests'(el, ctx) {
        ctx.state.sixdimForm = ctx.state.sixdimForm || {};
        ctx.state.sixdimForm.interests = el.value;
        IPM.store.save();
        return { render: false };
      },
      'dim-edit'(el, ctx) {
        const dim = ctx.data('dim');
        ctx.state.ui.dimEdit = ctx.state.ui.dimEdit || {};
        ctx.state.ui.dimEdit[dim] = !ctx.state.ui.dimEdit[dim];
        IPM.store.save();
      },
      'dim-mbti'(el, ctx) {
        const f = IPM.sixdimForm.data(ctx.state);
        f.mbti[ctx.data('q')] = ctx.data('k');
        IPM.store.save();
      },
      'dim-module-save'(el, ctx) {
        const dim = ctx.data('dim');
        const f = IPM.sixdimForm.data(ctx.state);
        if (dim === 'interest') {
          const tags = String(f.interests || '').split(/[、,，\s\/]+/).filter(Boolean);
          f.interests = tags.join('、');
          const ds = IPM.engine.sixdim.dimState(ctx.state, 'interest');
          ds.tags = ds.tags || { selected: [], custom: [] };
          ds.tags.custom = tags;
        }
        if (dim === 'persona') f.mbtiType = IPM.sixdimForm.mbtiType(f);
        f.savedAt = U.ts();
        ctx.state.ui.dimEdit = ctx.state.ui.dimEdit || {};
        ctx.state.ui.dimEdit[dim] = false;
        IPM.store.save();
        ctx.toast('已保存「' + (DIM_MODULE[dim] ? DIM_MODULE[dim].title : dim) + '」', 'ok');
      },
      'dim-save-interests'(el, ctx) {
        const text = String((ctx.state.sixdimForm && ctx.state.sixdimForm.interests) || '').trim();
        const tags = text.split(/[、,，\s\/]+/).filter(Boolean);
        const ds = IPM.engine.sixdim.dimState(ctx.state, 'interest');
        ds.tags = ds.tags || { selected: [], custom: [] };
        ds.tags.custom = tags;
        ctx.state.sixdimForm.interests = tags.join('、');
        IPM.store.save();
        ctx.toast('兴趣已保存（' + tags.length + ' 个）', 'ok');
      },
      'dim-tag'(el, ctx) {
        const dim = ctx.data('dim'), id = ctx.data('id');
        const ds = IPM.engine.sixdim.dimState(ctx.state, dim);
        ds.tags = ds.tags || { selected: [], custom: [] };
        const i = ds.tags.selected.indexOf(id);
        if (i >= 0) ds.tags.selected.splice(i, 1); else ds.tags.selected.push(id);
        IPM.store.save();
      },
      'dim-tag-add'(el, ctx) {
        const dim = ctx.data('dim');
        const box = el.parentNode ? el.parentNode.querySelector('input') : null;
        const v = box && box.value ? box.value.trim() : '';
        if (!v) { ctx.toast('先输入一个标签', 'warn'); return; }
        const ds = IPM.engine.sixdim.dimState(ctx.state, dim);
        ds.tags = ds.tags || { selected: [], custom: [] };
        if (!ds.tags.custom.includes(v)) ds.tags.custom.push(v);
        if (!ds.tags.selected.includes(v)) ds.tags.selected.push(v);
        if (box) box.value = '';
        IPM.store.save();
      },
      'dim-ai-open'(el, ctx) {
        const dim = (IPM.data.DIMS || []).find((d) => d.id === 'persona');
        const qs = (dim && dim.aiQuestions) || [];
        const body = `<div class="stack tight">
          ${qs.map((q) => `<div class="field"><span class="label">${U.esc(q.q)}</span>
            <select class="select" data-ai="${U.esc(q.id)}">
              ${q.opts.map((o, i) => `<option value="${i}">${U.esc(o.label)}</option>`).join('')}
            </select></div>`).join('')}
          <div class="hint-box"><span class="k">说明</span><span>三题选项会换算成 5 个人格维度分数；结果只作为诊断，不代写经历。</span></div>
          <button class="btn primary block" data-act="dim-ai-apply">用这三题更新人格分</button>
        </div>`;
        IPM.ui.sheet({ title: 'AI 对话评估 · 人格', body });
      },
      'dim-ai-apply'(el, ctx) {
        const dim = (IPM.data.DIMS || []).find((d) => d.id === 'persona');
        const qs = (dim && dim.aiQuestions) || [];
        const ds = IPM.engine.sixdim.dimState(ctx.state, 'persona');
        const answers = {};
        let applied = 0;
        qs.forEach((q) => {
          const sel = document.querySelector('[data-ai="' + q.id + '"]');
          const idx = sel ? Number(sel.value) : 0;
          answers[q.id] = idx;
          const o = q.opts[idx];
          if (!o) return;
          Object.keys(o.bump || {}).forEach((k) => {
            if (ds.sliders[k] == null) return;
            ds.sliders[k] = U.clamp(ds.sliders[k] + o.bump[k], 1, 5);
            applied++;
          });
        });
        ds.ai = { at: U.ts(), answers };
        IPM.ledger.audit(ctx.state, { action: 'persona.ai', detail: 'AI 对话采集人格：' + Object.keys(answers).length + ' 题' });
        IPM.store.save();
        IPM.ui.closeSheet();
        ctx.toast('已按对话更新人格分（' + applied + ' 项）', 'ok');
      },
      step(el, ctx) {
        const ds = IPM.engine.sixdim.dimState(ctx.state, ctx.data('dim'));
        const id = ctx.data('id');
        ds.behavior[id] = U.clamp((Number(ds.behavior[id]) || 0) + Number(ctx.data('d')), 0, 999);
      },
      void(el, ctx) {
        const id = ctx.data('id');
        IPM.store.patch((s) => IPM.ledger.setEvidenceStatus(s, id, '作废', { note: '追加作废记录（原记录保留）' }));
        ctx.toast('已追加作废记录，原证据保留 · ' + id);
      },
      addev(el, ctx) {
        const dimId = ctx.data('dim');
        const reqEl = document.querySelector(`[data-act="evreq"][data-dim="${dimId}"]`);
        const nameEl = document.querySelector(`[data-act="evname"][data-dim="${dimId}"]`);
        const ownerEl = document.querySelector(`[data-act="evowner"][data-dim="${dimId}"]`);
        const colEl = document.querySelector(`[data-act="evcol"][data-dim="${dimId}"]`);
        const reqId = reqEl ? reqEl.value : 'manual';
        const name = (nameEl && nameEl.value.trim()) || '';
        const owner = (ownerEl && ownerEl.value.trim()) || '';
        const collector = (colEl && colEl.value.trim()) || '';
        const dim = IPM.engine.sixdim.dimById(dimId);
        const req = IPM.engine.sixdim.requiredItems(ctx.state, dim).find((r) => r.id === reqId) || {};
        if (!name) { ctx.toast('请填写证据名称', 'err'); return { render: false }; }
        if (!owner) { ctx.toast('请填写负责人（入柜后随证据封存，不可修改）', 'err'); return { render: false }; }
        if (req.kind === '他评' && (!collector || collector === ctx.state.meta.owner)) {
          ctx.toast('采集人 ≠ 被评人：他评证据必须由他人采集', 'err'); return { render: false };
        }
        IPM.store.patch((s) => IPM.ledger.addEvidence(s, { dim: dimId, req: reqId, name, kind: req.kind || '行为数据', collector, owner, status: '待核' }));
        ctx.toast('已登记入柜（待管理员审核）；通过后计入充实度', 'ok');
      },
      aichip(el, ctx) { runAi(ctx, ctx.data('dim'), ctx.data('p')); },
      airun(el, ctx) {
        const dimId = ctx.data('dim');
        const ta = document.querySelector(`[data-act="aiprompt"][data-dim="${dimId}"]`);
        runAi(ctx, dimId, (ta && ta.value.trim()) || '诊断这一维');
      }
    },
    inputs: {
      slider(el, ctx) {
        const ds = IPM.engine.sixdim.dimState(ctx.state, ctx.data('dim'));
        ds.sliders[ctx.data('id')] = Number(el.value);
        IPM.store.save();
        return { live: true };
      },
      verifier(el, ctx) {
        const ds = IPM.engine.sixdim.dimState(ctx.state, ctx.data('dim'));
        ds.other.verifier = el.value;
        IPM.store.save();
        return { render: false };
      },
      aiprompt(el, ctx) {
        const ds = IPM.engine.sixdim.dimState(ctx.state, ctx.data('dim'));
        ds.ai = ds.ai || {};
        ds.ai.prompt = el.value;
        IPM.store.save();
        return { render: false };
      },
      evname() { return { render: false }; },
      evowner() { return { render: false }; },
      evcol() { return { render: false }; },
      evreq() { return { render: false }; }
    },
    changes: {
      slider() { return { render: true }; },
      verifier() { return { render: true }; },
      persona(el, ctx) {
        ctx.state.personaTag = el.value;
        IPM.ledger.audit(ctx.state, { action: 'persona.set', target: el.value, detail: { principle: 'P-P4-01' } });
        ctx.toast('画布人设已更新：' + el.value + '（即时触发反人设校验）');
      },
      invest(el, ctx) {
        const ds = IPM.engine.sixdim.dimState(ctx.state, ctx.data('dim'));
        ds.invests[ctx.data('id')] = !!el.checked;
        if (ctx.data('id') === 'med' && el.checked) ctx.toast('口径提示：医美计入将触发 P-L5-03 / P-ID-04 标红', 'err');
        IPM.store.save();
        return { render: true };
      }
    }
  });

  IPM.diag = { aiDiagnose };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
