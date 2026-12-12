/* ============================================================================
   IP-MEDIC v2 · views/decompose.js — 错误类比陷阱拆解器
   ----------------------------------------------------------------------------
   流程：输入主张 → 选陷阱类型 → 填「源域 / 目标域 / 共享属性 / 断裂属性」
        → 系统判定「类比有效 / 无效」（规则化、可复核，不是 LLM 打分）
        → 输出一条「可前验验证的假设」→ 绑定原理 ID + 已核证据
        → 写入 state.decompose.cases + ledger.audit
   判定规则（界面同样列出，任何人可复算）：
     R1 两域与共享属性必须写明（P-DC-01）
     R2 共享属性必须是「结构 / 因果」而不是「名称 / 场景 / 情绪」（P-DC-01）
     R3 断裂属性不得落在结论所依赖的核心机制上（P-DC-01）
     R4 假设必须可前验验证：含可观测指标 + 能失败的对照条件（P-DC-03）
     R5 针对样本 / 因果类陷阱，假设必须出现样本、分母或对照（P-DC-02 / P-DC-05 / P-DC-06）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  /* ------------------------------------------------------------ 陷阱库（9 类）
     每条：名称 / 一句话定义 / 识别问句 / 反例 / 对应原理 ID（全部来自原理库） */
  const TRAPS = [
    {
      id: 'T01', name: '幸存者偏差 / 以个体推群体', principle: 'P-DC-02',
      def: '用个别成功者反推方法有效，忽略分母与失败样本。',
      ask: '这个结论的分母是多少？同期用同样方法却失败的人去哪了？',
      counter: '「某博主三个月涨粉百万，所以照他的选题做就行」。',
      fix: '补齐同口径样本量与失败案例，先给出分母再谈方法。'
    },
    {
      id: 'T02', name: '把结果当方法（后验归因）', principle: 'P-DC-03',
      def: '成功之后总结的方法可能只是噪音；把伴随现象当成充分条件。',
      ask: '这个方法在成功之前就能写出来吗？有没有可失败的前验预测？',
      counter: '「他每天发三条所以火了」，忽略同期每天发三条却没火的人。',
      fix: '把它改写成一条可前验验证、能被证伪的假设与对照。'
    },
    {
      id: 'T03', name: '跨域类比（表面相似）', principle: 'P-DC-01',
      def: '因为名称、场景或情绪相似，就假定两域的因果结构相同。',
      ask: '共享的是结构，还是只是名字听起来像？断裂属性在哪一环？',
      counter: '「做 IP 就像开奶茶店：先铺量再谈品质」。',
      fix: '逐项标注共享属性与断裂属性，只保留结构支撑的部分。'
    },
    {
      id: 'T04', name: '规模等效（小样本线性放大）', principle: 'P-DC-04',
      def: '小样本成立的关系被线性放大到大规模，不写失效条件。',
      ask: '这个关系在 10 倍 / 100 倍规模下还成立吗？阈值在哪？',
      counter: '校内 20 人复购率 40%，推断全市 20 万人也有 40%。',
      fix: '写明规模区间、阈值与失效条件，再做外推。'
    },
    {
      id: 'T05', name: '时间压缩（把长期复利当短期路径）', principle: 'P-DC-04',
      def: '把 N 年积累形成的结果，压缩成可短期复制的流程。',
      ask: '这个结果用了多久？短期复刻需要哪些前置条件？',
      counter: '「他做了 6 年才有这个口碑，我照他的内容结构做 3 个月也该起来」。',
      fix: '把结论改写为带时限的假设，并给出分阶段验证点。'
    },
    {
      id: 'T06', name: '资源等同（忽略禀赋差异）', principle: 'P-DC-01',
      def: '默认双方预算、人力、渠道、授权条件相同，只比方法。',
      ask: '两边可支配的资源与约束真的等价吗？哪一项差距最大？',
      counter: '「大厂用这套流程做到 10 万+，我一个人照做也行」。',
      fix: '把资源差异写成断裂属性，给出资源受限版的替代策略。'
    },
    {
      id: 'T07', name: '相关当因果', principle: 'P-DC-05',
      def: '两件事同时出现就推断因果，不给机制解释或对照。',
      ask: '这是机制、还是只是同向变化？有没有对照组？',
      counter: '「换了封面之后涨粉了，所以封面决定了涨粉」。',
      fix: '补机制解释或对照实验（同期其他变量保持不变）。'
    },
    {
      id: 'T08', name: '权威背书混淆（个案替代样本）', principle: 'P-DC-06',
      def: '用某个大 V / 前辈的说法或单一个案替代同口径样本。',
      ask: '权威的样本条件与你相同吗？他的分母与失败案例是什么？',
      counter: '「某大 V 说这么干能火」——他的账号基数与你的完全不同。',
      fix: '把权威说法降级为待验证线索，用自己同口径样本去验证。'
    },
    {
      id: 'T09', name: '不可证伪（只给感受）', principle: 'P-DC-03',
      def: '结论只描述感受与态度，不给出可观测指标与失败条件。',
      ask: '什么情况下你会承认这次类比错了？指标与阈值是什么？',
      counter: '「真诚的内容一定会被看见」——任何结果都能解释得通。',
      fix: '补可观测指标、阈值与「观测不到即不成立」的条件。'
    }
  ];
  const TRAP_BY_ID = {};
  TRAPS.forEach((t) => { TRAP_BY_ID[t.id] = t; });
  const trapByPrinciple = (pid) => TRAPS.find((t) => t.principle === pid) || null;

  /* ------------------------------------------------------------ 视图内存态 */
  const blankForm = () => ({
    claim: '', trapId: 'T01', source: '', target: '',
    shared: '', sharedKind: 'structural',
    broken: '', brokenImpact: 'edge',
    hypothesis: '', window: '8 周', evidenceIds: []
  });
  let F = blankForm();
  let lastJudge = null;      /* 最近一次提交的判定结果（用于结果卡） */
  let expanded = {};         /* caseId → 是否展开 */

  function template(f) {
    const s = String(f.source || '').trim() || '源域';
    const t = String(f.target || '').trim() || '目标域';
    const sh = String(f.shared || '').trim() || '共享机制';
    const br = String(f.broken || '').trim() || '断裂属性';
    const w = f.window || '8 周';
    return `若在 ${w} 内把「${s}」中成立的「${sh}」机制原样迁到「${t}」，则在同规格样本 ≥3、设对照组的前提下，`
      + `目标指标提升应不低于 20%（阈值），且对照组无同幅变化；若观测不到该变化，则类比不成立（断裂属性：${br}）。`;
  }

  /* 可前验验证：必须含「可观测指标」+「能失败的条件」 */
  const RE_METRIC = /(\d|≥|≤|%|不低于|不超过|至少|以内|提升|下降|翻)/;
  const RE_FAIL = /(否则|若不|若观测|如果|对照|不成立|失效)/;
  const RE_SAMPLE = /(样本|分母|对照|失败案例)/;

  function judge(f) {
    const issues = [];
    const add = (principle, title, gap, fix) => issues.push({ principle, title, gap, fix });
    const has = (s) => String(s || '').trim().length > 0;
    const trap = TRAP_BY_ID[f.trapId] || TRAPS[0];

    if (!has(f.claim)) add('P-DC-01', '主张为空', '没有可被拆解的主张', '把待验证的类比式主张原样写进来');
    if (!has(f.source) || !has(f.target)) add('P-DC-01', '源域 / 目标域未标定', '类比两端缺失，无法定位共享与断裂属性', '分别写清「被借用的领域」与「要应用的领域」');
    if (!has(f.shared)) add('P-DC-01', '共享属性未填写', '未说明类比成立所依赖的共享结构', '写出两域共享的因果结构或成本结构，而不是名称/场景相似');
    if (!has(f.broken)) add('P-DC-01', '断裂属性未填写', '未标注类比在哪一环失效', '写出不共享的关键属性（成本结构 / 复购机制 / 资源禀赋）');
    if (f.sharedKind === 'surface') add('P-DC-01', '共享属性只是表面相似', '共享的是名称 / 场景 / 情绪，而不是因果结构', '回到结构层：找出两域真正共享的机制，找不到就判定类比无效');
    if (f.brokenImpact === 'core') add('P-DC-01', '断裂属性落在核心机制上', '类比断裂点正是结论所依赖的那一环', '放弃该类比，或换一个不依赖该机制的解释框架');

    const hyp = String(f.hypothesis || '').trim();
    if (hyp.length < 16 || !RE_METRIC.test(hyp) || !RE_FAIL.test(hyp)) {
      add('P-DC-03', '假设不可前验验证',
        '假设缺少可观测指标或失败条件（无法被证伪）',
        '补上指标 + 阈值 + 「观测不到即不成立」的条件，或点「生成可验证假设」');
    }
    if (['P-DC-02', 'P-DC-05', 'P-DC-06'].indexOf(trap.principle) >= 0 && !RE_SAMPLE.test(hyp)) {
      add(trap.principle, `「${trap.name}」专项：假设未给出样本 / 分母 / 对照`,
        '该陷阱的本质是个案与因果误判，假设必须用样本或对照把结论钉死',
        '在假设中加入同规格样本数量、分母或对照组条件');
    }
    return { valid: issues.length === 0, issues, trap };
  }

  function nextId(state) {
    const cases = ((state.decompose || {}).cases) || [];
    let n = cases.length + 1, id = 'DC-' + String(n).padStart(3, '0');
    while (cases.some((c) => c.id === id)) { n++; id = 'DC-' + String(n).padStart(3, '0'); }
    return id;
  }

  function evidenceChips(state, ids) {
    if (!ids || !ids.length) return '<span class="chip red">未绑定证据</span>';
    return ids.map((id) => {
      const e = IPM.ledger.evidenceById(state, id);
      if (!e) return `<span class="ev-id pend">${U.esc(id)} 未找到</span>`;
      return `<span class="dc-evline"><span class="ev-id ${e.status === '已核' ? 'ok' : 'pend'}">${U.esc(e.id)}</span><span class="tiny dim">${U.esc(e.name)}</span></span>`;
    }).join('');
  }

  /* ---------------------------------------------------------------- 渲染 */
  /* 陷阱库（供拆解页与 IP 主页复用；readonly=true 时只展示、不可点） */
  function trapLibrary(state, opts) {
    opts = opts || {};
    const readonly = !!opts.readonly;
    const trap = TRAP_BY_ID[F.trapId] || TRAPS[0];
    const trapGrid = TRAPS.map((t) => (readonly
      ? `<div class="dc-trap${t.id === F.trapId ? ' on' : ''}"><span class="tn">${U.esc(t.name)}</span><span class="tp mono">${U.esc(t.principle)}</span></div>`
      : `<button class="dc-trap${t.id === F.trapId ? ' on' : ''}" data-act="dc-trap" data-id="${t.id}"><span class="tn">${U.esc(t.name)}</span><span class="tp mono">${U.esc(t.principle)}</span></button>`)).join('');
    const trapDetail = `<div class="dc-trapdetail">
        <div class="td-h"><b>${U.esc(trap.name)}</b><span class="chip blue">${U.esc(trap.principle)}</span></div>
        <div class="td-row"><span class="td-k">一句话定义</span><span class="td-v">${U.esc(trap.def)}</span></div>
        <div class="td-row"><span class="td-k">识别问句</span><span class="td-v dc-q">${U.esc(trap.ask)}</span></div>
        <div class="td-row"><span class="td-k">反例</span><span class="td-v">${U.esc(trap.counter)}</span></div>
        <div class="td-row"><span class="td-k">整改动作</span><span class="td-v">${U.esc(trap.fix)}</span></div>
      </div>`;
    return ui.card({
      title: '陷阱库',
      hint: `${TRAPS.length} 类` + (readonly ? ' · 只读' : ' · 选一类再填四段映射'),
      tone: 'blue',
      body: `<div class="dc-traps">${trapGrid}</div>
        ${trapDetail}
        ${readonly ? '' : `<div class="dc-librow">${ui.btn({ label: '查看完整陷阱库', act: 'dc-lib', cls: 'ghost', block: true })}</div>`}`
    });
  }

  function render(state) {
    const dec = state.decompose || { cases: [], activeId: '' };
    const cases = dec.cases || [];
    const trap = TRAP_BY_ID[F.trapId] || TRAPS[0];
    const j = judge(F);

    const head = ui.head({
      eyebrow: '检测 · 错误类比拆解',
      title: '错误类比<em>拆解器</em>',
      sub: '把一个「听起来很有道理」的类比拆成四段映射（源域 / 目标域 / 共享属性 / 断裂属性），'
        + '由规则判定它是否成立，并输出一条可前验验证的假设。判定不依赖 LLM 打分，规则写在页面上，任何人可复核。',
      tags: [
        ui.chip(`陷阱库 ${TRAPS.length} 类`, 'blue'),
        ui.chip(`已拆解 ${cases.length} 例`, cases.length ? 'green' : ''),
        ui.chip(lastJudge ? (lastJudge.valid ? '上次判定：有效' : '上次判定：无效') : '等待提交', lastJudge ? (lastJudge.valid ? 'green' : 'red') : '')
      ].join('')
    });

    const libCard = trapLibrary(state, {});

    /* --- 表单 --- */
    const form = `<div class="dc-form">
      ${ui.field({
        label: '主张（待拆解的那句话）', required: true,
        input: ui.textarea({ act: 'dc-claim', rows: 3, value: F.claim, placeholder: '例：做 IP 就像开奶茶店：先铺量、再谈品质，量大了自然赚钱。' })
      })}
      <div class="dc-four">
        ${ui.field({
          label: '源域（被借用的领域）', required: true,
          input: ui.input({ act: 'dc-source', value: F.source, placeholder: '例：线下奶茶零售' })
        })}
        ${ui.field({
          label: '目标域（要应用的领域）', required: true,
          input: ui.input({ act: 'dc-target', value: F.target, placeholder: '例：个人 IP / 内容与作品' })
        })}
      </div>
      ${ui.field({
        label: '共享属性（两域共有的结构）', required: true,
        input: ui.textarea({ act: 'dc-shared', rows: 2, value: F.shared, placeholder: '例：都需要前端投入与持续曝光' }),
        help: '写结构 / 因果，不要写名称或场景相似'
      })}
      ${ui.field({
        label: '共享属性的类型（判定 R2）',
        input: ui.select({
          act: 'dc-sharedkind', value: F.sharedKind,
          options: [
            { value: 'structural', label: '结构 / 因果（可以支撑类比）' },
            { value: 'surface', label: '名称 / 场景 / 情绪（不足以支撑）' }
          ]
        })
      })}
      ${ui.field({
        label: '断裂属性（类比在哪一环失效）', required: true,
        input: ui.textarea({ act: 'dc-broken', rows: 2, value: F.broken, placeholder: '例：奶茶每杯有物料成本与产能上限；内容的复制边际成本近 0，复购来自信任而非曝光' })
      })}
      ${ui.field({
        label: '断裂属性的影响（判定 R3）',
        input: ui.select({
          act: 'dc-impact', value: F.brokenImpact,
          options: [
            { value: 'edge', label: '仅影响边缘细节（类比骨架仍成立）' },
            { value: 'core', label: '正落在结论依赖的核心机制上（类比失效）' }
          ]
        })
      })}
      ${ui.field({
        label: '可前验验证的假设（判定 R4 / R5）',
        input: ui.textarea({ act: 'dc-hyp', rows: 3, value: F.hypothesis, placeholder: '留空时点「生成可验证假设」，或自己写：含指标 + 阈值 + 失败条件' }),
        help: '必须能在发生之前写出来，并且在观测不到时承认类比不成立'
      })}
      <div class="dc-hyprow">
        ${ui.btn({ label: '生成可验证假设（按窗口 ' + U.esc(F.window) + '）', act: 'dc-gen-hyp', cls: 'ghost', block: true })}
      </div>
      ${ui.field({
        label: '验证窗口',
        input: ui.select({
          act: 'dc-window', value: F.window,
          options: ['2 周', '4 周', '8 周', '12 周', '一个学期']
        })
      })}
      <div class="dc-evbox">
        <div class="dc-brow"><span class="dc-bk">绑定已核证据（≥1）</span>
          ${ui.btn({ label: '选择证据', act: 'dc-pick-e', cls: 'ghost' })}</div>
        <div class="dc-evs">${evidenceChips(state, F.evidenceIds)}</div>
      </div>
      ${j.valid ? '' : `<div class="dc-pre">
        ${j.issues.map((i) => ui.trace({ severity: 'red', principle: i.principle, title: i.title, gap: i.gap, fix: i.fix },
        { review: '待复核 · 提交后写入案例与审计' })).join('')}
      </div>`}
      <div class="dc-submit">${ui.btn({ label: '提交拆解（系统判定 + 写库 + 审计）', act: 'dc-submit', cls: 'primary', block: true })}</div>
    </div>`;

    const formCard = ui.card({
      title: '拆解表单',
      hint: '判定规则 R1–R5',
      body: form,
      foot: `<span class="tiny dim">判定规则：R1 两域与共享属性完整 · R2 共享为结构而非表面 · R3 断裂不在核心机制 · `
        + `R4 假设可证伪 · R5 样本/因果类陷阱须给样本或对照。</span>`
    });

    /* --- 判定结果 --- */
    const judgeRows = lastJudge ? lastJudge.issues.map((i) => ui.trace({
      severity: 'red', principle: i.principle, title: i.title, gap: i.gap, fix: i.fix
    }, { review: '待复核 · 修正后可重新提交' })).join('') : '';

    const resultCard = lastJudge
      ? ui.card({
        title: '判定结果',
        hint: lastJudge.written ? ('已写入 ' + lastJudge.caseId) : '未写入（缺项）',
        tone: lastJudge.valid ? 'green' : 'red',
        body: `<div class="dc-verdict ${lastJudge.valid ? 'ok' : 'bad'}">
            <div class="dv-h">
              <span class="dv-t">${lastJudge.valid ? '类比有效（骨架成立）' : '类比无效（不成立）'}</span>
              <span class="chip ${lastJudge.valid ? 'green' : 'red'}">${U.esc(lastJudge.trap.principle)}</span>
            </div>
            <div class="dv-s">${lastJudge.valid
          ? '共享属性为结构层、断裂属性不触及核心机制、假设可前验验证。'
          : '存在 ' + lastJudge.issues.length + ' 条不成立理由（下方五段链）。'}</div>
            ${lastJudge.written
          ? `<div class="dv-k">已生成可前验验证的假设：</div>
               <div class="dc-hypout">${U.esc(lastJudge.hypothesis)}</div>
               <div class="dv-k">绑定原理 / 证据：</div>
               <div class="dc-chips">${lastJudge.principles.map((p) => `<span class="chip blue"><code class="mono">${U.esc(p)}</code> ${U.esc((IPM.data.principleById(p) || {}).title || '')}</span>`).join('')}
                 ${lastJudge.evidenceIds.map((id) => `<span class="ev-id ok">${U.esc(id)}</span>`).join('')}</div>`
          : `<div class="dc-gap">${ui.hint('未写入案例', U.esc(lastJudge.reason || ''), 'err')}</div>`}
          </div>
          ${judgeRows}`,
        foot: lastJudge.written ? `<span class="tiny dim">案例 ${U.esc(lastJudge.caseId)} 已进入下方列表；审计动作 decompose.case。</span>` : ''
      })
      : '';

    /* --- 案例列表 --- */
    const caseCards = cases.slice().reverse().map((c) => {
      const on = !!expanded[c.id];
      const tr = TRAP_BY_ID[c.trapId] || trapByPrinciple(c.trapType);
      const bad = c.verdict !== 'valid';
      return `<div class="dc-case${on ? ' on' : ''}">
        <button class="dc-chead" data-act="dc-open" data-id="${U.esc(c.id)}">
          <span class="ch-id mono">${U.esc(c.id)}</span>
          <span class="ch-claim">${U.esc(c.claim || '（无主张）')}</span>
          <span class="chip ${bad ? 'red' : 'green'}">${bad ? '无效' : '有效'}</span>
          <span class="ch-tog">${on ? '−' : '+'}</span>
        </button>
        <div class="dc-cmeta">
          <span class="chip blue">${U.esc((tr && tr.name) || (IPM.data.principleById(c.trapType) || {}).title || c.trapType || '未分类')}</span>
          <span class="chip">${U.esc(c.trapType || '')}</span>
          <span class="tiny dim">${U.esc(c.ts || '')} · ${U.esc(c.status || '')}</span>
        </div>
        ${on ? `<div class="dc-cbody">
            <div class="dc-map">
              <div class="mrow"><span class="mk">源域</span><span class="mv">${U.esc((c.mapping || {}).source || '—')}</span></div>
              <div class="mrow"><span class="mk">目标域</span><span class="mv">${U.esc((c.mapping || {}).target || '—')}</span></div>
              <div class="mrow"><span class="mk">共享属性</span><span class="mv">${U.esc((c.mapping || {}).shared || '—')}</span></div>
              <div class="mrow"><span class="mk">断裂属性</span><span class="mv">${U.esc((c.mapping || {}).broken || '—')}</span></div>
            </div>
            <div class="dc-k">判定依据</div>
            <div class="dc-basis">${(c.verdictBasis && c.verdictBasis.length)
          ? c.verdictBasis.map((b) => `<div class="bs-row"><span class="bs-i">›</span>${U.esc(b)}</div>`).join('')
          : `<div class="bs-row"><span class="bs-i">›</span>${bad
            ? '断裂属性与结论所依赖的机制冲突，类比仅在表面相似层面成立（P-DC-01）'
            : '共享属性为结构层、断裂属性不触及核心机制，类比骨架成立'}</div>`}</div>
            <div class="dc-k">可前验验证的假设</div>
            <div class="dc-hypout">${U.esc(c.hypothesis || '—')}</div>
            <div class="dc-k">原理绑定</div>
            <div class="dc-chips">${(c.principles || []).map((p) => `<span class="chip blue"><code class="mono">${U.esc(p)}</code> ${U.esc((IPM.data.principleById(p) || {}).title || '')}</span>`).join('') || '<span class="chip red">无</span>'}</div>
            <div class="dc-k">证据引用</div>
            <div class="dc-evs">${evidenceChips(state, c.evidenceIds || [])}</div>
          </div>` : ''}
      </div>`;
    }).join('');

    const listCard = ui.card({
      title: '已拆解案例',
      hint: `${cases.length} 例`,
      tight: true,
      body: cases.length ? `<div class="dc-cases">${caseCards}</div>` : ui.empty('还没有拆解案例', '选一类陷阱，填完四段映射后提交'),
      foot: '<span class="tiny dim">点击案例标题展开四段映射与判定依据；案例只追加，不覆盖历史。</span>'
    });

    /* --- 规则卡 --- */
    const ruleCard = ui.card({
      title: '判定规则（可复核，不依赖模型打分）',
      body: `<div class="dc-rules">
        ${[['R1', '两域与共享属性必须写明（P-DC-01）'],
        ['R2', '共享属性须为结构 / 因果，而非名称 / 场景 / 情绪（P-DC-01）'],
        ['R3', '断裂属性不得落在结论所依赖的核心机制上（P-DC-01）'],
        ['R4', '假设须含可观测指标 + 失败条件，可被证伪（P-DC-03）'],
        ['R5', '样本 / 因果类陷阱（P-DC-02 / 05 / 06）须在假设中给出样本、分母或对照']]
        .map((r) => `<div class="dc-rule"><span class="rr mono">${r[0]}</span><span>${U.esc(r[1])}</span></div>`).join('')}
      </div>
      ${ui.hint('为什么这么判', '类比是否成立取决于「因果结构是否一致」「断裂属性是否触及结论依赖的机制」「结论能否被证伪」，'
        + '这三件事都可以在发生之前写清楚，所以判定可以规则化、可复核。', 'ok')}`
    });

    return `<div class="view dc-view">
      ${head}
      ${libCard}
      ${formCard}
      ${resultCard}
      ${listCard}
      ${ruleCard}
    </div>`;
  }

  /* ------------------------------------------------------ 证据选择器 */
  function pickerEvidence(state) {
    const list = (state.evidence || []).filter((e) => e.status === '已核');
    const body = `<div class="dc-picker">
      ${list.length ? list.map((e) => {
      const on = F.evidenceIds.indexOf(e.id) >= 0;
      return `<button class="cv-pick${on ? ' on' : ''}" data-act="dc-toggle-e" data-eid="${U.esc(e.id)}">
          <span class="cp-h"><span class="ev-id ok">${U.esc(e.id)}</span>${on ? '<i class="on">✓</i>' : ''}</span>
          <span class="cp-t">${U.esc(e.name)}</span>
          <span class="cp-s dim">${U.esc(e.dim || '')} · ${U.esc(e.kind || '')} · ${U.esc(e.ts || '')}</span>
        </button>`;
    }).join('') : ui.empty('暂无已核证据', '先到证据柜完成核验（status=已核）')}
    </div>
    ${ui.hint('约束', '只列 status=已核 的证据；作废 / 待核不计入（P-EV-01）。', 'warn')}`;
    IPM.ui.sheet({
      title: '为拆解案例绑定证据',
      body,
      foot: ui.btn({ label: '完成', act: '__close-sheet', cls: 'primary', block: true })
    });
  }

  function pickerLibrary() {
    const body = `<div class="dc-liblist">
      ${TRAPS.map((t) => `<div class="dc-libitem">
        <div class="li-h"><b>${U.esc(t.name)}</b><span class="chip blue">${U.esc(t.principle)}</span></div>
        <div class="li-d">${U.esc(t.def)}</div>
        <div class="li-q"><span class="dim">识别问句：</span>${U.esc(t.ask)}</div>
        <div class="li-c"><span class="dim">反例：</span>${U.esc(t.counter)}</div>
        <div class="li-f"><span class="dim">整改：</span>${U.esc(t.fix)}</div>
      </div>`).join('')}
    </div>`;
    IPM.ui.sheet({
      title: `陷阱库 · ${TRAPS.length} 类`,
      body,
      foot: ui.btn({ label: '关闭', act: '__close-sheet', cls: 'primary', block: true })
    });
  }

  /* ---------------------------------------------------------------- 注册 */
  IPM.registerView({
    trapLibrary,
    trapName: (id) => ((TRAP_BY_ID[id] || {}).name || ''),
    id: 'decompose',
    title: '错误类比拆解器',
    short: '拆解',
    icon: '拆',
    group: 'more',
    moreGroup: '检测与画布',
    badge: (s) => {
      const list = ((s.decompose || {}).cases) || [];
      const bad = list.filter((c) => c.verdict !== 'valid').length;
      return bad ? String(bad) : (list.length ? '' : '');
    },

    render,

    actions: {
      'dc-trap'(el) {
        const id = el.getAttribute('data-id');
        if (TRAP_BY_ID[id]) F.trapId = id;
      },
      'dc-lib'() { pickerLibrary(); return { render: false }; },
      'dc-gen-hyp'() {
        F.hypothesis = template(F);
        IPM.ui.toast('已生成可验证假设，可自行改写', 'ok');
      },
      'dc-pick-e'(el, ctx) { pickerEvidence(IPM.store.state); return { render: false }; },
      'dc-toggle-e'(el, ctx) {
        const eid = el.getAttribute('data-eid');
        const ev = IPM.ledger.evidenceById(IPM.store.state, eid);
        if (!ev) { IPM.ui.toast('证据不存在', 'err'); return { render: false }; }
        if (ev.status !== '已核') { IPM.ui.toast('只能绑定「已核」证据', 'err'); return { render: false }; }
        const i = F.evidenceIds.indexOf(eid);
        if (i >= 0) F.evidenceIds.splice(i, 1); else F.evidenceIds.push(eid);
        pickerEvidence(IPM.store.state);
        return { render: false };
      },
      'dc-open'(el, ctx) {
        const id = el.getAttribute('data-id');
        expanded[id] = !expanded[id];
      },

      'dc-submit'(el, ctx) {
        const st = IPM.store.state;
        /* 未填假设 → 系统自动生成一条（要求「提交后输出可前验验证的假设」） */
        if (!String(F.hypothesis || '').trim()) F.hypothesis = template(F);
        const j = judge(F);
        const evIds = F.evidenceIds.filter((id) => {
          const e = IPM.ledger.evidenceById(st, id);
          return e && e.status === '已核';
        });
        const missing = [];
        if (!String(F.claim || '').trim()) missing.push('主张');
        if (!String(F.source || '').trim() || !String(F.target || '').trim()) missing.push('源域/目标域');
        if (!String(F.shared || '').trim()) missing.push('共享属性');
        if (!String(F.broken || '').trim()) missing.push('断裂属性');
        if (!evIds.length) missing.push('1 条已核证据');

        if (missing.length) {
          lastJudge = {
            valid: false, issues: j.issues, trap: j.trap, written: false,
            caseId: '', hypothesis: F.hypothesis, principles: [], evidenceIds: evIds,
            reason: '缺少：' + missing.join('、') + '。未写入案例（缺项不得入库）。'
          };
          IPM.ui.toast('未写入：缺少 ' + missing.join('、'), 'err');
          return; /* 重渲染显示原因 */
        }

        const id = nextId(st);
        const principles = U.uniq([j.trap.principle].concat(j.issues.map((i) => i.principle)))
          .filter((p) => !!IPM.data.principleById(p));
        const basis = j.valid
          ? ['共享属性为结构 / 因果层，可支撑类比骨架',
            '断裂属性仅影响边缘细节，未触及结论依赖的核心机制',
            '假设含可观测指标与失败条件，可在发生前写入']
          : j.issues.map((i) => `${i.title}（${i.principle}）`);

        ctx.patch((s) => {
          s.decompose = s.decompose || { cases: [], activeId: '' };
          s.decompose.cases = s.decompose.cases || [];
          s.decompose.cases.push({
            id, ts: U.ts(),
            claim: F.claim.trim(),
            trapType: j.trap.principle,
            trapId: j.trap.id,
            trapName: j.trap.name,
            mapping: {
              source: F.source.trim(), target: F.target.trim(),
              shared: F.shared.trim(), broken: F.broken.trim()
            },
            sharedKind: F.sharedKind,
            brokenImpact: F.brokenImpact,
            window: F.window,
            verdict: j.valid ? 'valid' : 'invalid',
            verdictBasis: basis,
            hypothesis: F.hypothesis.trim(),
            principles,
            evidenceIds: evIds.slice(),
            status: '已拆解'
          });
          s.decompose.activeId = id;
          IPM.ledger.audit(s, {
            action: 'decompose.case', target: id,
            detail: {
              trapType: j.trap.principle, trapId: j.trap.id,
              verdict: j.valid ? 'valid' : 'invalid',
              issues: j.issues.map((i) => i.principle),
              evidenceIds: evIds.slice()
            }
          });
        });

        lastJudge = {
          valid: j.valid, issues: j.issues, trap: j.trap, written: true,
          caseId: id, hypothesis: F.hypothesis.trim(), principles, evidenceIds: evIds.slice()
        };
        /* 提交成功 → 清空映射字段，保留陷阱类型与窗口 */
        F = blankForm();
        F.trapId = j.trap.id;
        IPM.ui.toast(`已写入案例 ${id}（判定：${j.valid ? '类比有效' : '类比无效'}）`, 'ok');
        return { render: false };
      }
    },

    inputs: {
      'dc-claim'(el) { F.claim = el.value; return { render: false }; },
      'dc-source'(el) { F.source = el.value; return { render: false }; },
      'dc-target'(el) { F.target = el.value; return { render: false }; },
      'dc-shared'(el) { F.shared = el.value; return { render: false }; },
      'dc-broken'(el) { F.broken = el.value; return { render: false }; },
      'dc-hyp'(el) { F.hypothesis = el.value; return { render: false }; }
    },

    changes: {
      'dc-claim'(el) { F.claim = el.value; },
      'dc-source'(el) { F.source = el.value; },
      'dc-target'(el) { F.target = el.value; },
      'dc-shared'(el) { F.shared = el.value; },
      'dc-broken'(el) { F.broken = el.value; },
      'dc-hyp'(el) { F.hypothesis = el.value; },
      'dc-sharedkind'(el) { F.sharedKind = el.value; },
      'dc-impact'(el) { F.brokenImpact = el.value; },
      'dc-window'(el) { F.window = el.value; }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
