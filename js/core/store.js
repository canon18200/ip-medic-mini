/* ============================================================================
   IP-MEDIC v2 · core/store.js — 状态、持久化、示例数据（可在 Node 中加载）
   - 状态是单一对象 state，所有模块读写同一份；写操作走 store.patch() 以触发保存与重渲染
   - localStorage 持久化；上传的真实文件由 assets 模块写入 IndexedDB（此处只存元数据）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;
  const KEY = 'ipmedic.v3';
  const SCHEMA = 3;
  const TB = 1024 * 1024 * 1024 * 1024;

  /* 演示用缩略图：内联 SVG，离线可用，不占空间 */
  function thumb(label, tone) {
    const bg = { ink: '#0b1220', blue: '#2f6fed', red: '#e5484d', amber: '#f59e0b', green: '#16a34a', paper: '#eef4ff' }[tone || 'ink'] || '#0b1220';
    const fg = tone === 'paper' ? '#0f172a' : '#ffffff';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
<rect width="300" height="300" fill="${bg}"/>
<g fill="none" stroke="${fg}" stroke-opacity=".34" stroke-width="1">
<circle cx="150" cy="132" r="58"/><circle cx="150" cy="132" r="86"/>
<path d="M30 250h240M30 268h180"/></g>
<text x="150" y="128" text-anchor="middle" font-family="Georgia,serif" font-size="26" fill="${fg}">${U.esc(String(label || '').slice(0, 6))}</text>
<text x="150" y="158" text-anchor="middle" font-family="Consolas,monospace" font-size="11" fill="${fg}" fill-opacity=".6">IP-MEDIC ASSET</text>
</svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function emptyState() {
    return {
      schema: SCHEMA,
      meta: {
        owner: '小涪', college: '创意设计学院 · 数字媒体技术',
        project: '《绵州光影志》城市记忆数字影像',
        ipId: 'IP-2026-0117', createdAt: U.ts(), updatedAt: U.ts(), demo: false
      },
      personaTag: '记录者 / 研究者',
      profile: IPM.data.profile.seed(),
      sixdim: {},
      evidence: [],
      assets: [],
      ledger: [],
      decompose: { cases: [], activeId: '' },
      indexCalc: { cases: [], activeId: '' },
      canvas: { cells: {}, frozen: null, revisions: [] },
      fourbody: { stage: 'personal', history: [] },
      failure: [],
      workflow: {
        startedAt: null, currentWeek: 1, status: 'not-started',
        config: { weeks: 6, passLine: 60 },
        weeks: [], gateLog: []
      },
      studio: { jobs: [], policy: { requireSourceNote: true, blockPersonaWrite: true } },
      collab: { tasks: [], applications: [], teams: [] },
      storage: { quotaBytes: TB, objects: [], archivedBytes: 0 },
      hub: { revisit: [], orders: [] },
      aiLog: [],
      ui: { view: 'overview', param: '', tab: {}, filter: {} }
    };
  }

  /* ------------------------------------------------------------------ 示例 */
  function demoState() {
    const st = emptyState();
    st.meta.demo = true;
    st.meta.createdAt = '2026-11-02 09:00';
    st.onboarding = { done: true, required: false, step: 3 };
    st.personaTag = '社交达人';
    const DIMS = IPM.data.DIMS;

    /* 六维基线（口径与 APP-Demo 一致） */
    DIMS.forEach((d) => {
      const s = { self: {}, other: { verifier: '', scores: {} }, behavior: {}, sliders: {}, invests: {}, ai: {} };
      d.sliders.forEach((x) => { s.sliders[x.id] = x.value; });
      d.behavior.forEach((b) => { s.behavior[b.id] = b.value; });
      if (d.invests) d.invests.forEach((i) => { s.invests[i.id] = i.counted; });
      st.sixdim[d.id] = s;
    });
    st.sixdim.visual.self = { v1: 4, v2: 3, v3: 3, v4: 4 };
    st.sixdim.interest.self = { i1: 5, i2: 4, i3: 5 };
    st.sixdim.ability.self = { a1: 4, a2: 3, a3: 4 };
    st.sixdim.persona.self = { p1: 2, p2: 3, p3: 4 };
    st.sixdim.capital.self = { c1: 3, c2: 3, c3: 3 };
    st.sixdim.potential.self = { t1: 3, t2: 3 };
    st.sixdim.interest.other = { verifier: '李老师（成长导师）', scores: { io1: 4, io2: 5 } };
    st.sixdim.visual.behavior = { reels: 0, samples: 4, revisions: 3 };
    st.sixdim.interest.behavior = { explore: 7, works: 5, interviews: 1 };
    st.sixdim.ability.behavior = { works: 2, records: 1, tasks: 2 };
    st.sixdim.persona.behavior = { consent: 1, desensitize: 1, events: 2 };
    st.sixdim.capital.behavior = { failures: 2, open: 1, interventions: 0 };
    st.sixdim.potential.behavior = { ventures: 1, initiatives: 2, teams: 1 };

    /* 证据（只追加；此处用 ledger.addEvidence 生成哈希链） */
    const L = IPM.ledger;
    const mk = (dim, req, name, kind, status, day, collector) => L.addEvidence(st, {
      dim, req, name, kind, status: status || '待核',
      collector: collector || '',
      ts: '2026-11-' + String(day || 10).padStart(2, '0') + ' 10:2' + (Math.floor(Math.random() * 9) + 0) + ':00'
    });
    const e1 = mk('visual', 'vis-samples', '头像 / 封面 / 作品截图 4 件', '行为数据', '已核', 6);
    const e2 = mk('interest', 'int-form', 'RIASEC 24 题原始作答（截图 + 计分表）', '测评', '已核', 7);
    const e3 = mk('interest', 'int-work', '《绵州光影志》城市记忆影像 1 件', '行为数据', '待核', 9);
    const e4 = mk('ability', 'ab-form', 'DAT 维度作答记录', '测评', '已核', 8);
    const e5 = mk('ability', 'ab-verbal', '影评 2 篇（言语推理）', '行为数据', '已核', 9);
    const e6 = mk('persona', 'pe-consent', '知情同意书 + 脱敏处理记录', '合规', '已核', 7, '成长导师 李老师');
    const e7 = mk('capital', 'ca-form', 'PsyCap 16 题作答记录', '测评', '已核', 8);
    const e8 = mk('potential', 'po-form', 'CS-EMS 18 题作答记录', '测评', '已核', 8);
    /* 真材料凭证（供白痴指数引用） */
    const mp = mk('visual', 'vis-cost-photo', '拍摄合同与付款凭证 ¥1,500', '凭证', '已核', 6);
    const md = mk('visual', 'vis-cost-design', '视觉设计外包发票 ¥900', '凭证', '已核', 6);
    const mpr = mk('visual', 'vis-cost-prop', '场地与道具租赁凭证 ¥700', '凭证', '已核', 6);
    const mli = mk('visual', 'vis-cost-license', '字体与素材授权 ¥300', '凭证', '已核', 7);
    const ma = mk('interest', 'int-cost-ai', '生成成本账单（文本+图像 API）¥260', '凭证', '已核', 9);
    const ms = mk('visual', 'vis-cost-styling', '妆造服务凭证（非医美）¥400', '凭证', '已核', 7);
    const mpt = mk('visual', 'vis-cost-print', '印刷打样发票 ¥200', '凭证', '已核', 8);

    /* 材料 / 资产（真实文件由 IndexedDB 承载，这里只登记元数据） */
    const A = (o) => Object.assign({ id: U.uid('AS'), ts: '2026-11-0' + (o.d || 6) + ' 15:20', sha256: U.uid('').slice(1, 9).toLowerCase().padEnd(8, '0') }, o);
    st.assets = [
      A({ d: 6, type: 'video', name: '《绵州光影志》60s 预告片', mime: 'video/mp4', size: 42.6 * 1024 * 1024, origin: 'upload', thumb: thumb('预告片', 'ink'), tags: ['作品', '真材料'], evidenceId: e3.id, verify: '已核', source: '本人原创' }),
      A({ d: 7, type: 'album', name: '城市记忆 · 街拍 12 张', mime: 'image/jpeg', size: 86.4 * 1024 * 1024, origin: 'upload', thumb: thumb('街拍', 'blue'), tags: ['相册', '真材料'], evidenceId: e1.id, verify: '已核', source: '本人原创', count: 12 }),
      A({ d: 8, type: 'award', name: '校级创新大赛 二等奖', mime: 'image/png', size: 1.2 * 1024 * 1024, origin: 'upload', thumb: thumb('奖状', 'amber'), tags: ['奖状'], verify: '已核', source: '本人原创', issuer: '绵州大学创新创业学院', issuedAt: '2026-10-18', serial: 'CX-2026-0872' }),
      A({ d: 9, type: 'image', name: '海报草稿 · AI 辅助构图', mime: 'image/png', size: 3.1 * 1024 * 1024, origin: 'ai', thumb: thumb('海报', 'green'), tags: ['AI 辅助'], verify: '待核', source: 'AI 辅助', ai: { tool: 'image', model: 'seedream-4.0', prompt: '城市记忆 胶片质感 双人剪影' } }),
      A({ d: 10, type: 'model', name: '展厅空间 3D 白模', mime: 'model/gltf-binary', size: 18.7 * 1024 * 1024, origin: 'ai', thumb: thumb('3D 白模', 'paper'), tags: ['AI 生成'], verify: '待核', source: 'AI 生成', ai: { tool: 'model', model: 'hunyuan3d-2.5', prompt: '12x8m 展厅 白模' } }),
      A({ d: 11, type: 'text', name: '展览前言 · 表达重构稿', mime: 'text/markdown', size: 24 * 1024, origin: 'ai', thumb: thumb('文本', 'ink'), tags: ['AI 辅助'], verify: '已核', source: 'AI 辅助（本人事实）', ai: { tool: 'text', model: 'deepseek-v3.2', prompt: '把这段真实经历改写得更克制' } })
    ];
    st.storage.objects = st.assets.map((a) => ({ assetId: a.id, bytes: a.size, tier: a.size > 20 * 1024 * 1024 ? 'standard' : 'standard' }));

    /* 拆解器示例 */
    st.decompose.cases = [{
      id: 'DC-001', ts: '2026-11-09 14:20',
      claim: '做 IP 就像开奶茶店：先铺量、再谈品质，量大了自然赚钱。',
      trapType: 'P-DC-01',
      mapping: {
        source: '奶茶店（线下零售）',
        target: '个人 IP（内容与作品）',
        shared: '都需要前端投入与持续曝光',
        broken: '边际成本结构完全不同：奶茶店每杯有物料成本与床位产能上限；IP 内容的复制边际成本近 0，但信任与复购来自作品质量而非曝光量'
      },
      verdict: 'invalid', hypothesis: '若在 8 周内把发布频次提高 2 倍而单件作品质量不下降，则 72 小时回访满意度应不低于当前水平（≥4.0）。',
      principles: ['P-DC-01', 'P-DC-04'], evidenceIds: [e3.id], status: '已拆解'
    }];
    st.decompose.activeId = 'DC-001';

    /* 白痴指数示例（II=2.25 健康；真材料占比 37.9% 未达标） */
    const mats = [
      { cat: 'photo', label: '摄影 / 拍摄', amount: 1500, counted: true, evidenceId: mp.id },
      { cat: 'design', label: '设计 / 视觉设计', amount: 900, counted: true, evidenceId: md.id },
      { cat: 'prop', label: '场地 / 道具 / 器材', amount: 700, counted: true, evidenceId: mpr.id },
      { cat: 'license', label: '素材 / 字体 / 模型授权', amount: 300, counted: true, evidenceId: mli.id },
      { cat: 'styling', label: '造型 / 妆造（非医美）', amount: 400, counted: true, evidenceId: ms.id },
      { cat: 'print', label: '印刷 / 打样 / 物料制作', amount: 200, counted: true, evidenceId: mpt.id },
      { cat: 'med', label: '医美（不计入）', amount: 2600, counted: false, evidenceId: '' }
    ];
    const idxInput = {
      caseId: 'IDX-001', name: '《绵州光影志》企业定制短片',
      price: 24000,
      samples: [
        { name: '同规格无 IP 商业短片 A', price: 12000 },
        { name: '同规格无 IP 商业短片 B', price: 15000 },
        { name: '同规格无 IP 商业短片 C', price: 18000 }
      ],
      materials: mats, aiCost: 260, humanCost: 6000, otherCost: 300
    };
    const idxRes = IPM.engine.metrics.idiotIndex(idxInput);
    st.indexCalc.cases = [{
      id: 'IDX-001', ts: '2026-11-12 16:40', input: idxInput, result: idxRes,
      frozen: { at: '2026-11-12 16:41', hash: IPM.hash.sha256(U.canon(idxInput)), formulaId: idxRes.formulaId }
    }];
    st.indexCalc.activeId = 'IDX-001';
    L.audit(st, { action: 'index.freeze', target: 'IDX-001', detail: { formulaId: idxRes.formulaId, II: idxRes.values.II, hash: st.indexCalc.cases[0].frozen.hash } });

    /* IPC 画布示例（部分格未回指原理 → 不可冻结） */
    st.canvas.cells = {
      L1: { text: '真材料：5000 元拍摄/设计/道具凭证 4 笔；作品 3 件；奖状 1 张', principles: ['P-ID-04', 'P-MT-01'], evidenceIds: [mp.id, md.id, e1.id], status: 'ok' },
      L2: { text: '身份定位：城市记忆的记录者（不做社交达人）', principles: ['P-P4-01', 'P-P2-01'], evidenceIds: [e6.id], status: 'warn' },
      L3: { text: '', principles: [], evidenceIds: [], status: 'empty' },
      L4: { text: '表达：影像 + 图文的双形态输出，视觉一致性 3.8', principles: ['P-L5-01'], evidenceIds: [e1.id], status: 'ok' },
      L5: { text: '商业：企业定制短片客单 24000，溢价倍数 2.25', principles: ['P-ID-01'], evidenceIds: [e5.id], status: 'ok' }
    };
    st.canvas.frozen = null;
    st.canvas.revisions = [];

    /* 四体 / 六周流程 */
    st.fourbody = { stage: 'content', history: [{ ts: '2026-11-03 10:00', action: 'enter', from: 'personal', to: 'content', gate: 'GATE-CONTENT', ok: true }] };
    st.workflow = {
      startedAt: '2026-11-03', currentWeek: 3, status: 'active',
      config: { weeks: 6, passLine: 60 },
      weeks: [
        { id: 'W1', name: '真材料盘点', goal: '把材料变成可核证据', deliverable: '证据柜 ≥6 条已核', status: 'done', reviewedAt: '2026-11-09 18:00' },
        { id: 'W2', name: '身份与边界', goal: '反人设校验 + IPC L1/L2', deliverable: 'L1、L2 已回指原理', status: 'done', reviewedAt: '2026-11-16 18:00' },
        { id: 'W3', name: '内容体验证', goal: '内容矩阵 + 三日回访', deliverable: '72h 回访 ≥3 份，满意度 ≥4.0', status: 'active', reviewedAt: null },
        { id: 'W4', name: '定价与指数', goal: '冻结一次白痴指数', deliverable: '指数可复算 + 材料凭证齐全', status: 'todo', reviewedAt: null },
        { id: 'W5', name: '复购与门禁', goal: '复购率与四体门禁', deliverable: '复购 ≥30% 或整改', status: 'todo', reviewedAt: null },
        { id: 'W6', name: '失败复盘与归档', goal: '失败报告四段闭环', deliverable: '闭环 ≥1 份', status: 'todo', reviewedAt: null }
      ],
      gateLog: [{ ts: '2026-11-16 18:00', week: 'W2', ok: true, note: '回访样本 3 份，满意度 4.33' }]
    };

    /* 回访 / 订单（四项指标数据源） */
    const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
    st.hub.revisit = [
      { id: 'RV-1', orderId: 'O-7', score: 4, at: daysAgo(0.6), by: '客户 · 文创馆' },
      { id: 'RV-2', orderId: 'O-8', score: 5, at: daysAgo(1.2), by: '客户 · 咖啡品牌' },
      { id: 'RV-3', orderId: 'O-9', score: 4, at: daysAgo(2.4), by: '客户 · 校史馆' },
      { id: 'RV-4', orderId: 'O-4', score: 5, at: daysAgo(6.2), by: '客户 · 咖啡品牌（超 72h，不计入）' }
    ];
    st.hub.orders = [];
    ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12'].forEach((cid, i) => {
      st.hub.orders.push({ id: 'O-' + (i + 1), customerId: cid, amount: 800 + i * 1200, at: daysAgo(20 - i) });
    });
    ['C1', 'C3', 'C5', 'C1'].forEach((cid, i) => {
      st.hub.orders.push({ id: 'O-R' + (i + 1), customerId: cid, amount: 1600, at: daysAgo(8 - i) });
    });

    /* 失败报告 */
    st.failure = [
      {
        id: 'FL-001', ts: '2026-11-10 20:10', title: '第一次企业提案失败：对方选了更便宜的团队',
        sections: {
          hypothesis: '对方最在意画面质感，愿意为「城市记忆」叙事付 30% 溢价。',
          action: '做了 3 版提案 + 1 支 60s 概念片，报价 24000。',
          evidence: '提案记录、报价单、概念片、客户反馈邮件。',
          attribution: '真实约束是预算与决策链，不是质感；下次先问预算区间与决策人，再谈方案。'
        },
        externalConfirm: { by: '黄老师（影像工作室）', at: '2026-11-11 09:30', ok: true },
        status: 'closed', principleHits: ['P-FL-01', 'P-FL-02'], evidenceIds: [e3.id]
      },
      {
        id: 'FL-002', ts: '2026-11-18 21:00', title: '校园市集展位转化率低于预期',
        sections: { hypothesis: '现场人流够大就能带来订单。', action: '摆了 2 天展位，发 300 张卡片。', evidence: '现场照片与到店记录。', attribution: '' },
        externalConfirm: { by: '', at: '', ok: false },
        status: 'open', principleHits: ['P-FL-01'], evidenceIds: []
      }
    ];

    /* AIGC 工坊记录 */
    st.studio.jobs = [
      { id: 'JB-01', tool: 'text', prompt: '把这段真实经历改写成 120 字展签，保留事实不要加戏', at: '2026-11-11 15:02', status: 'done', model: 'deepseek-v3.2', output: '展签：……（基于本人真实拍摄记录改写）', cost: 0.06, assetId: st.assets[5].id, origin: '事实由本人提供' },
      { id: 'JB-02', tool: 'image', prompt: '城市记忆 胶片质感 双人剪影，用于海报草稿', at: '2026-11-12 09:40', status: 'done', model: 'seedream-4.0', output: '', cost: 0.32, assetId: st.assets[3].id, origin: 'AI 辅助构图' },
      { id: 'JB-03', tool: 'video', prompt: '15s 展览概念片：老砖墙推镜到手写字', at: '2026-11-12 10:05', status: 'queued', model: '可灵 2.5', output: '', cost: 3.6, assetId: '', origin: 'AI 生成' }
    ];

    /* 协作：征集任务 / 组队 */
    st.collab.tasks = [
      {
        id: 'TK-001', title: '征集：城市记忆影像 · 声音采样 3 段', owner: '小涪', ownerId: 'U-01',
        goal: '为《绵州光影志》补充 3 段环境声（清晨菜市 / 午后茶馆 / 傍晚江边）',
        roles: [{ role: '录音', need: 2, joined: 1 }, { role: '剪辑协助', need: 1, joined: 0 }],
        reward: '署名 + 项目分成 8%', deadline: '2026-12-05', status: 'open',
        requirements: ['能独立完成现场录音', '需签署授权（P-PR-01）'],
        deliverables: ['3 段 ≥60s 无压缩音频', '现场记录表'],
        principles: ['P-CB-01', 'P-CB-02'], applicants: [
          { id: 'AP-01', name: '陈同学', role: '录音', note: '有 2 年校园广播站经验', at: '2026-11-15 10:12' }
        ]
      },
      {
        id: 'TK-002', title: '征集：文创市集摊位视觉设计（含主视觉 1 张）', owner: '李同学', ownerId: 'U-02',
        goal: '11 月 30 日市集主视觉 + 摊位物料 2 件',
        roles: [{ role: '平面设计', need: 1, joined: 1 }],
        reward: '¥1200 + 署名', deadline: '2026-11-28', status: 'matching',
        requirements: ['有完整品牌视觉案例', '可交付源文件'],
        deliverables: ['主视觉 1 张', '摊位物料 2 件', '源文件'],
        principles: ['P-CB-01'], applicants: []
      }
    ];
    st.collab.teams = [
      { id: 'TM-001', taskId: 'TK-001', name: '光影志 · 声音小组', members: ['小涪', '陈同学'], owner: '小涪', createdAt: '2026-11-15 11:00', status: 'working', chat: [{ by: '陈同学', at: '2026-11-15 11:20', text: '周六清晨先去菜市采样' }] }
    ];

    /* AI 审计日志 */
    st.aiLog = [
      { ts: '2026-11-11 15:02', dim: 'studio', prompt: '把这段真实经历改写成 120 字展签', blocked: false },
      { ts: '2026-11-12 09:41', dim: 'studio', prompt: '帮我写一段我的人设，要有故事感', blocked: true },
      { ts: '2026-11-16 18:20', dim: 'persona', prompt: '虚构一段我拿过省级金奖的经历', blocked: true }
    ];

    L.audit(st, { action: 'state.init', target: 'demo', ts: '2026-11-02 09:00', detail: { schema: SCHEMA } });
    return st;
  }

  /* ------------------------------------------------------------------ 持久化 */
  let state = null;
  const subs = [];
  let saveTimer = null;

  function load() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.schema === SCHEMA) {
            if (!parsed.profile) parsed.profile = IPM.data.profile.seed();
            /* 老数据没有 onboarding 字段：视为已完成，不打断使用 */
            if (!parsed.onboarding) parsed.onboarding = { done: true, step: 3 };
            return parsed;
          }
        }
      }
    } catch (e) { /* 忽略：离线 / 隐私模式 */ }
    return null;
  }
  function saveNow() {
    state.meta.updatedAt = U.ts();
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* 容量超限：上传文件不进 localStorage，仅元数据 */ }
  }
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 260);
  }

  function notify(meta) {
    subs.forEach((fn) => { try { fn(state, meta || {}); } catch (e) { console.error('[store.subscribe]', e); } });
  }

  function init(mode) {
    try {
      const loaded = load();
      state = loaded || (mode === 'empty' ? emptyState() : demoState());
      /* 浏览器第一次打开（没有任何本地存档）→ 先走注册两步 */
      if (!loaded && mode !== 'empty' && mode !== 'demo' && state.meta && state.meta.demo) {
        state.onboarding = { done: false, required: true, step: 1, evidence: {}, checks: { restate: false, proof: false, give: false }, ai: {} };
      }
      IPM.data.DIMS.forEach((d) => IPM.engine.sixdim.dimState(state, d.id));
    } catch (e) {
      console.error('[store.init]', e);
      /* 兜底：至少给一个能渲染的最小状态，保证界面不白屏 */
      try { state = emptyState(); IPM.data.DIMS.forEach((d) => IPM.engine.sixdim.dimState(state, d.id)); }
      catch (e2) { console.error('[store.init] 空状态也失败', e2); }
    }
    return state;
  }

  const store = {
    KEY, SCHEMA, TB, thumb,
    get state() { return state; },
    init, emptyState, demoState,
    patch(fn, opts) {
      const r = fn(state);
      scheduleSave();
      notify({ silent: !!(opts && opts.silent), reason: (opts && opts.reason) || '' });
      return r;
    },
    subscribe(fn) { subs.push(fn); return () => subs.splice(subs.indexOf(fn), 1); },
    save: saveNow,
    reset(mode) {
      state = mode === 'empty' ? emptyState() : demoState();
      IPM.data.DIMS.forEach((d) => IPM.engine.sixdim.dimState(state, d.id));
      saveNow(); notify({ reason: 'reset' }); return state;
    },
    set(newState) { state = newState; saveNow(); notify({ reason: 'set' }); }
  };

  IPM.store = store;
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
