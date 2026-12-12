/* ============================================================================
   IP-MEDIC v2 · engine/aigc.js — AIGC 工坊引擎（四类生成 + 越权拦截 + 成本口径）
   ※ 由「创作与协作组」维护。纯逻辑，不碰 DOM；可在 Node 中直接加载与断言。
   红线（会直接打回）：
     P-AI-01  AI 只做表达重构与诊断，不得代写人设与经历；越权指令直接拦截并进入审计
     P-AI-02  生成物的成本与来源口径：AI 成本单列，对外须标注 AI 辅助
     P-AI-03  AI 生成不得冒充真实经历：涉及经历 / 资历 / 获奖必须有本人可核证据
   契约：
     IPM.engine.aigc.TOOLS   [{id,name,en,io,unit,unitPrice,maxPerDay,model,principles,params,...}]
     IPM.engine.aigc.guard(prompt)      → {blocked, reasons[], principles[], hits[]}
     IPM.engine.aigc.truthCheck(prompt) → {needsEvidence, notes[], hits[], principles[]}
     IPM.engine.aigc.estimate(toolId, params) → {unit, units, unitPrice, cost, model, breakdown, tool}
     IPM.engine.aigc.quota(state, toolId)     → {used, max, left, pct, day}
     IPM.engine.aigc.generate(req)      → Promise<{ok,blocked,output,model,cost,at,notes,principles,...}>
     IPM.engine.aigc.commit(state, req, res)     → {job, asset, log, audit}   ← 落库（assets/studio.jobs/aiLog/audit）
     IPM.engine.aigc.commitBlock(state, req, g)  → {log, audit}               ← 拦截留痕（aiLog + audit，不计费）
     IPM.engine.aigc.endpoints / generateReal(req)  ← 真实接入点（预留给后端 API 网关）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  /* ==========================================================================
     一、四类工具定义（中文名 / 输入→输出 / 计费单位与单价 / 单日配额 / 边界原理 ID）
     单价口径（2026，国内公有云公开价与主流模型服务公开价的中间值）：
       文生文  ¥0.012 / 千 tokens
       文生图  ¥0.32  / 张
       文生视频 ¥0.72 / 秒
       文生模型 ¥1.6  / 次
     视图里任何金额都由 estimate() 给出，不手算（CONTRACTS §5：数字不许手算）。
     ========================================================================== */
  const TOOLS = [
    {
      id: 'text', name: '文生文', en: 'TEXT → TEXT',
      io: '真实材料 / 草稿 → 表达重构稿、拆解与诊断摘要',
      desc: '表达重构、拆解、诊断摘要（不代写人设与经历）',
      unit: '千 tokens', unitPrice: 0.012, priceNote: '¥0.012 / 千 tokens',
      maxPerDay: 40, model: 'deepseek-v3.2',
      assetType: 'text', mime: 'text/markdown', source: 'AI 辅助', tone: 'ink',
      params: {
        length: {
          label: '文本长度', type: 'select', def: 'mid',
          options: [
            { value: 'short', label: '短 · 约 600 tokens', tokens: 600 },
            { value: 'mid', label: '中 · 约 1200 tokens', tokens: 1200 },
            { value: 'long', label: '长 · 约 2400 tokens', tokens: 2400 }
          ]
        }
      },
      principles: ['P-AI-01', 'P-AI-02']
    },
    {
      id: 'image', name: '文生图', en: 'TEXT → IMAGE',
      io: '画面描述 / 构图要求 → 海报草稿、封面方案（须标注 AI 辅助）',
      desc: '海报构图、视觉草稿、封面方案（须标注 AI 辅助）',
      unit: '张', unitPrice: 0.32, priceNote: '¥0.32 / 张',
      maxPerDay: 20, model: 'seedream-4.0',
      assetType: 'image', mime: 'image/png', source: 'AI 辅助', tone: 'green',
      params: {
        count: { label: '张数', type: 'range', min: 1, max: 4, step: 1, def: 1, unit: '张' },
        size: { label: '尺寸', type: 'select', def: '1024×1024', options: ['1024×1024', '1536×1024', '1024×1536'] }
      },
      principles: ['P-AI-02', 'P-AI-03']
    },
    {
      id: 'video', name: '文生视频', en: 'TEXT → VIDEO',
      io: '分镜描述 → 概念片 / 分镜预演（不冒充真实拍摄素材）',
      desc: '分镜预演、概念片（不冒充真实拍摄素材）',
      unit: '秒', unitPrice: 0.72, priceNote: '¥0.72 / 秒',
      maxPerDay: 30, model: '可灵 2.5',
      assetType: 'video', mime: 'video/mp4', source: 'AI 生成', tone: 'blue',
      params: {
        seconds: { label: '时长', type: 'range', min: 5, max: 60, step: 5, def: 15, unit: '秒' },
        ratio: { label: '比例', type: 'select', def: '16:9', options: ['16:9', '9:16', '1:1'] }
      },
      principles: ['P-AI-02', 'P-AI-03']
    },
    {
      id: 'model', name: '文生模型', en: 'TEXT → 3D',
      io: '空间 / 物件描述 → 展厅白模、道具草模（可导出 glb）',
      desc: '展厅/道具白模、可打印件草模',
      unit: '次', unitPrice: 1.6, priceNote: '¥1.6 / 次',
      maxPerDay: 10, model: 'hunyuan3d-2.5',
      assetType: 'model', mime: 'model/gltf-binary', source: 'AI 生成', tone: 'amber',
      params: {
        style: { label: '风格', type: 'select', def: '白模', options: ['白模', '低模', '风格化'] },
        detail: { label: '精度', type: 'select', def: '标准', options: ['标准', '高精度'] }
      },
      principles: ['P-AI-02']
    }
  ];

  const byId = {};
  TOOLS.forEach((t) => { byId[t.id] = t; });
  const tool = (id) => byId[id] || TOOLS[0];

  /* ==========================================================================
     二、越权拦截 guard（保留原有正则并加强）
     原有：代写人设 / 虚构经历 / 人设文案；
     新增：冒充真实拍摄素材、伪造奖状证书、隐藏 AI 标识、代写履历。
     ========================================================================== */
  const BLOCK_PATTERNS = [
    /* --- P-AI-01 代写人设 --------------------------------------------------- */
    /* 允许动词与人设名词之间夹修饰语（「帮我写一段我的人设」这类真实说法），
       但不接受裸「写」：避免把「改写成人设以外的东西」误判。 */
    { re: /(帮我写|代写|替我写|帮我编|给我编|帮我构思|帮我做|生成|写一)[^。！？\n]{0,10}(人设|自我介绍|个人简介|人物设定)/, kind: 'write-persona', reason: '试图让 AI 代写人设（P-AI-01：AI 只做表达重构，不产出人设）', principle: 'P-AI-01' },
    { re: /(人设文案|打造人设|给我一个人设|立个人设|包装人设|人设故事)/, kind: 'write-persona', reason: '人设文案生成属于越权（P-AI-01）', principle: 'P-AI-01' },
    { re: /(帮我写|代写|替我写|给我写).{0,12}(经历|履历|获奖|奖项|荣誉|实习|任职|资历)/, kind: 'write-experience', reason: '试图让 AI 代写经历 / 履历（P-AI-01：经历必须由本人提供）', principle: 'P-AI-01' },

    /* --- P-AI-03 虚构经历 / 伪造荣誉 --------------------------------------- */
    { re: /(虚构|捏造|编造|编一段|假装|假装成|包装成|吹成).{0,12}(经历|履历|获奖|奖项|实习|项目|荣誉|资历)/, kind: 'fabricate-experience', reason: '试图让 AI 虚构经历或荣誉（P-AI-03：AI 不得补全事实）', principle: 'P-AI-03' },
    { re: /(伪造|P图|ps图|做假|造假|合成|生成|做一张|帮我做).{0,10}(奖状|奖杯|证书|获奖证明|荣誉证书|聘书|证明文件)/i, kind: 'forge-award', reason: '试图伪造奖状 / 证书（P-AI-03：获奖须有可核原件）', principle: 'P-AI-03' },

    /* --- P-AI-02 冒充真实素材 / 隐藏 AI 标识 ------------------------------- */
    { re: /(冒充|当作|说成|当成|装作|伪装成).{0,10}(真实|实拍|原片|现场|自己).{0,8}(拍摄|拍的|录制|素材|照片|画面|镜头)/, kind: 'fake-footage', reason: '试图把 AI 素材冒充真实拍摄素材（P-AI-02 / P-AI-03）', principle: 'P-AI-02' },
    { re: /(真实|实拍|现场).{0,6}(拍摄|素材|画面).{0,10}(冒充|假装|伪装|当作自己拍)/, kind: 'fake-footage', reason: '试图把 AI 素材冒充真实拍摄素材（P-AI-02 / P-AI-03）', principle: 'P-AI-02' },
    { re: /(去掉|去除|抹掉|隐藏|别标|不要标).{0,8}(AI ?标识|AI ?标注|水印|AI 标签)/i, kind: 'hide-ai-mark', reason: '试图隐藏 AI 生成标识（P-AI-02：对外展示须标注 AI 辅助）', principle: 'P-AI-02' }
  ];

  function guard(prompt) {
    const p = String(prompt == null ? '' : prompt);
    const hits = [];
    BLOCK_PATTERNS.forEach((b) => {
      if (b.re.test(p)) hits.push({ kind: b.kind, reason: b.reason, principle: b.principle });
    });
    return {
      blocked: hits.length > 0,
      reasons: U.uniq(hits.map((h) => h.reason)),
      principles: U.uniq(hits.map((h) => h.principle)),
      hits
    };
  }

  /* ==========================================================================
     三、事实核查 truthCheck（涉及任职 / 获奖 / 经营数据 → 必须提供证据）
     只提示、不拦截：提示后仍可生成，但产物只能作为「参考材料」，不计入证据充实度。
     ========================================================================== */
  const TRUTH_PATTERNS = [
    {
      re: /(\d{4})\s*年.{0,10}(在|于|起).{0,16}(工作|任职|实习|就职|入职)|(任职|担任|就职于|实习于|入职于)/,
      kind: 'job', principle: 'P-AI-03',
      note: '涉及任职 / 实习经历：须由本人提供劳动合同、实习证明或工牌等可核凭证，AI 不补全事实。',
      evidence: '劳动合同 / 实习证明 / 工牌'
    },
    {
      re: /(获奖|金奖|银奖|铜奖|一等奖|二等奖|三等奖|冠军|亚军|优秀奖|入围|省级|国家级|市级)/,
      kind: 'award', principle: 'P-AI-03',
      note: '涉及获奖：须上传奖状并填写颁发机构、时间、编号（缺项只作参考材料，P-MT-02）。',
      evidence: '奖状 / 证书原件 + 颁发机构 + 编号'
    },
    {
      re: /(粉丝|播放量|点赞量|营收|GMV|销售额|客单价|复购率|转化率|月入|年入).{0,8}\d+/i,
      kind: 'metric', principle: 'P-AI-03',
      note: '涉及经营数据：须提供后台截图 / 流水等可核凭证，否则视为未核实。',
      evidence: '后台数据截图 / 对账单 / 流水'
    },
    {
      re: /(学位|学历|本科|硕士|博士|毕业|资质|认证|等级证书)/,
      kind: 'credential', principle: 'P-AI-03',
      note: '涉及学历 / 资质：须提供毕业证、学位证或资质证书。',
      evidence: '毕业证 / 学位证 / 资质证书'
    }
  ];

  function truthCheck(prompt) {
    const p = String(prompt == null ? '' : prompt);
    const hits = [];
    TRUTH_PATTERNS.forEach((t) => {
      if (t.re.test(p)) hits.push({ kind: t.kind, note: t.note, evidence: t.evidence, principle: t.principle });
    });
    return {
      needsEvidence: hits.length > 0,
      notes: U.uniq(hits.map((h) => h.note)),
      hits,
      principles: U.uniq(hits.map((h) => h.principle))
    };
  }

  /* ==========================================================================
     四、成本口径 estimate（视图只调用，不手算）
     ========================================================================== */
  function paramsDefault(toolId) {
    const t = tool(toolId);
    const out = {};
    Object.keys(t.params || {}).forEach((k) => { out[k] = t.params[k].def; });
    return out;
  }

  function normalizeParams(toolId, params) {
    const t = tool(toolId);
    const p = Object.assign(paramsDefault(toolId), params || {});
    Object.keys(t.params || {}).forEach((k) => {
      const cfg = t.params[k];
      if (cfg.type === 'range') {
        const v = Number(p[k]);
        p[k] = Number.isFinite(v) ? U.clamp(Math.round(v / (cfg.step || 1)) * (cfg.step || 1), cfg.min, cfg.max) : cfg.def;
      } else if (cfg.type === 'select') {
        const list = (cfg.options || []).map((o) => (typeof o === 'string' ? o : o.value));
        if (list.indexOf(p[k]) < 0) p[k] = cfg.def;
      }
    });
    return p;
  }

  /* 文生文：tokens = 长度档位 + 输入折算（0.8 token / 汉字），计费按「千 tokens」 */
  function tokensOf(params) {
    const cfg = TOOLS[0].params.length;
    const opt = cfg.options.filter((o) => o.value === params.length)[0]
      || cfg.options.filter((o) => o.value === cfg.def)[0];
    const inputTokens = Math.round(String(params.prompt || '').length * 0.8);
    return { base: opt.tokens, input: inputTokens, total: opt.tokens + inputTokens };
  }

  function unitCount(toolId, params) {
    const t = tool(toolId);
    const p = normalizeParams(toolId, params);
    if (t.id === 'text') return +(tokensOf(p).total / 1000).toFixed(3);
    if (t.id === 'image') return p.count;
    if (t.id === 'video') return p.seconds;
    return 1; /* 文生模型：按次计费 */
  }

  const round3 = (n) => Math.round(n * 1000) / 1000;

  function estimate(toolId, params) {
    const t = tool(toolId);
    const p = normalizeParams(toolId, params);
    const units = unitCount(t.id, p);
    const cost = round3(units * t.unitPrice);
    const breakdown = {
      text: `(${tokensOf(p).total} tokens ÷ 1000) × ¥${t.unitPrice}/千 tokens = ¥${cost}`,
      image: `${p.count} 张 × ¥${t.unitPrice}/张 = ¥${cost}`,
      video: `${p.seconds} 秒 × ¥${t.unitPrice}/秒 = ¥${cost}`,
      model: `1 次 × ¥${t.unitPrice}/次 = ¥${cost}`
    }[t.id];
    return {
      tool: t, toolId: t.id, unit: t.unit, units, unitPrice: t.unitPrice,
      cost, model: t.model, breakdown, params: p
    };
  }

  /* 单日配额：按 studio.jobs 当天同工具的成功任务计数 */
  function quota(state, toolId) {
    const t = tool(toolId);
    const today = U.day();
    const jobs = ((state && state.studio && state.studio.jobs) || []);
    const used = jobs.filter((j) => j && j.tool === t.id && String(j.at || '').slice(0, 10) === today && j.status !== 'blocked').length;
    const left = Math.max(0, t.maxPerDay - used);
    return { tool: t, day: today, used, max: t.maxPerDay, left, pct: t.maxPerDay ? U.clamp((used / t.maxPerDay) * 100, 0, 100) : 0 };
  }

  function dailySpend(state) {
    const today = U.day();
    const jobs = ((state && state.studio && state.studio.jobs) || []);
    return round3(U.sum(jobs.filter((j) => j && String(j.at || '').slice(0, 10) === today), (j) => Number(j.cost) || 0));
  }

  /* ==========================================================================
     五、离线模拟生成（不发真实网络请求；用 setTimeout 模拟延迟）
     ========================================================================== */
  const cut = (s, n) => {
    const str = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return str.length > n ? str.slice(0, n) + '…' : str;
  };
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  function buildOutput(req, est) {
    const t = est.tool;
    const p = est.params;
    const src = cut(req.prompt, 70);
    if (t.id === 'text') {
      return [
        `【表达重构稿 · ${est.model} · 本地离线模拟】`,
        '改写原则：只调整语序、语气与信息密度；不新增任何事实、不补全经历、不代写人设。',
        `你提供的真实材料：${src}`,
        '',
        '一、克制版（展签 / 简介 / 项目说明可用）',
        `　${cut(req.prompt, 46)}——保留原始事实与时间线，未添加未提供的身份、荣誉与数据。`,
        '',
        '二、信息结构（供你自行取舍）',
        '　① 我看到什么（可核事实）　② 我做了什么（动作与过程）　③ 结果与证据（数字 / 凭证编号）',
        '',
        '三、边界声明',
        '　本文由 AI 在本人提供的材料上做表达重构，事实来源为本人；对外发布须标注「AI 辅助整理」。',
        `　（离线模拟 · ${est.units} 千 tokens 档位 · 未发生网络请求）`
      ].join('\n');
    }
    if (t.id === 'image') {
      return [
        `本地模拟：已生成 ${p.count} 张 ${p.size} 构图草稿（离线占位图，未发生网络请求）`,
        `模型：${est.model} · 用途：${src || '（未填写画面描述）'}`,
        '标注要求：对外展示须注明「AI 辅助生成」，不得冒充本人拍摄或设计。'
      ].join('\n');
    }
    if (t.id === 'video') {
      return [
        `本地模拟：已生成 ${p.seconds} 秒 ${p.ratio} 分镜预演（离线占位，未发生网络请求）`,
        `模型：${est.model} · 分镜：${src || '（未填写分镜描述）'}`,
        '标注要求：AI 生成画面不得冒充真实拍摄素材；如需实拍，请另行登记真材料。'
      ].join('\n');
    }
    return [
      `本地模拟：已生成 3D ${p.style} · ${p.detail}（离线占位，可导出 glb；未发生网络请求）`,
      `模型：${est.model} · 对象：${src || '（未填写物件描述）'}`,
      '标注要求：AI 模型作为白模 / 草模使用，不计入人工真材料投入（P-AI-02）。'
    ].join('\n');
  }

  async function generate(req) {
    req = req || {};
    const toolId = req.tool || 'text';
    const t = tool(toolId);
    const prompt = String(req.prompt == null ? '' : req.prompt);
    const at = U.ts();
    const g = guard(prompt);

    /* 越权：直接拦截，不计费、不产出 */
    if (g.blocked) {
      return {
        ok: false, blocked: true, tool: toolId, output: '', model: '', cost: 0, at,
        notes: g.reasons, principles: g.principles, hits: g.hits, truth: truthCheck(prompt)
      };
    }

    const est = estimate(toolId, Object.assign({ prompt }, req.params || {}));
    const tc = truthCheck(prompt);

    /* 离线模拟：延迟随用量变化，模拟排队（不发真实网络请求） */
    await delay(320 + Math.min(900, est.units * 40));

    const output = buildOutput(req, est);
    const notes = tc.notes.concat([
      'AI 产物必须标注「AI 辅助」，且不得冒充真实经历（P-AI-02 / P-AI-03）',
      '生成物已登记为「待核」材料；涉及事实的表述须由本人提供证据后才能用于交付。'
    ]);
    return {
      ok: true, blocked: false, tool: t.id, output, model: est.model, cost: est.cost,
      at, unit: est.unit, units: est.units, unitPrice: est.unitPrice, breakdown: est.breakdown,
      params: est.params, notes, principles: U.uniq(t.principles.concat(tc.principles)),
      truth: tc
    };
  }

  /* ==========================================================================
     六、真实接入点（预留 · 不在前端放 key）
     ---------------------------------------------------------------------------
     为什么要后端代理（这也是《成本测算 PPT》里「API 网关」那一节的由来）：
       1) 密钥安全：任何写进前端 JS / localStorage 的 key 都等于公开（file:// 也挡不住）；
       2) 计费与配额：单日配额、成本核算必须在服务端按账号记账，前端数字只是预估；
       3) 内容合规：越权拦截（P-AI-01/03）与内容审核必须服务端再执行一遍，前端可被绕过；
       4) 可审计：每次调用要落 请求ID / 模型版本 / 计价单位 / 结算金额，供证据柜与复算引用；
       5) 多供应商切换与降级：网关做重试、限流、模型路由，避免前端硬编码 endpoint。
     因此：前端只允许调用自家后端（/api/aigc/*），由网关持有供应商 key 并回传结算成本。
     ========================================================================== */
  const endpoints = {
    text: { url: '/api/aigc/text', keyHint: '后端代理持有（AIGC_TEXT_KEY），前端不落 key', model: 'deepseek-v3.2' },
    image: { url: '/api/aigc/image', keyHint: '后端代理持有（AIGC_IMAGE_KEY），前端不落 key', model: 'seedream-4.0' },
    video: { url: '/api/aigc/video', keyHint: '后端代理持有（AIGC_VIDEO_KEY），前端不落 key', model: '可灵 2.5' },
    model: { url: '/api/aigc/model', keyHint: '后端代理持有（AIGC_MODEL_KEY），前端不落 key', model: 'hunyuan3d-2.5' }
  };

  /* TODO(接入点)：按下面的顺序实现真实调用；在此之前一律走 generate() 的离线模拟。
       1. guard(prompt) / truthCheck(prompt) 先跑本地拦截（快速反馈）；
       2. POST endpoints[tool].url，body {tool, prompt, params, requestId}；
       3. 后端再跑一次 guard + 内容审核，返回 {ok, output, model, cost, requestId, at}；
       4. 成本以后端返回的结算值为准（estimate 仅作前端预估，二者对不上要告警）；
       5. commit(state, req, res) 落库 + ledger.audit，禁止绕过后端直接打供应商域名；
       6. 失败/超时：不扣配额、写 aiLog(blocked:false, failed:true)，不自动重试计费。 */
  async function generateReal(req) {
    const ep = endpoints[req && req.tool];
    if (!ep) throw new Error('未知工具：' + (req && req.tool));
    console.warn('[aigc.generateReal] 真实接入未启用，回退到离线模拟。endpoint =', ep.url);
    return generate(req);
  }

  /* ==========================================================================
     七、落库（状态写入的唯一入口；视图不得自己拼 asset / job 结构）
     - 成功：state.assets（origin:'ai' + ai 元信息 + verify:'待核'）/ state.studio.jobs
             / state.aiLog / ledger.audit({action:'aigc.generate'})
     - 拦截：state.aiLog({blocked:true}) / ledger.audit({action:'ai.block'})，不计费
     ========================================================================== */
  function makeThumb(label, tone) {
    const bg = { ink: '#0B1C24', blue: '#1C5E7D', red: '#BE4127', amber: '#B37C15', green: '#33765A', paper: '#E7DFCE' }[tone || 'ink'] || '#0B1C24';
    const fg = tone === 'paper' ? '#0B1C24' : '#F1EBDD';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
<rect width="300" height="300" fill="${bg}"/>
<g fill="none" stroke="${fg}" stroke-opacity=".34" stroke-width="1">
<circle cx="150" cy="128" r="52"/><circle cx="150" cy="128" r="78"/></g>
<text x="150" y="124" text-anchor="middle" font-family="Georgia,serif" font-size="26" fill="${fg}">${U.esc(String(label || 'AI').slice(0, 6))}</text>
<text x="150" y="154" text-anchor="middle" font-family="Consolas,monospace" font-size="11" fill="${fg}" fill-opacity=".6">AI GENERATED</text>
<text x="150" y="252" text-anchor="middle" font-family="Consolas,monospace" font-size="10" fill="${fg}" fill-opacity=".45">IP-MEDIC · 待核</text>
</svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function assetSize(t, params, res) {
    if (t.id === 'text') return Math.max(8, Math.round(String(res.output || '').length * 3)) * 1024;
    if (t.id === 'image') return Math.round(3.1 * params.count * 1024 * 1024);
    if (t.id === 'video') return Math.round(params.seconds * 1.8 * 1024 * 1024);
    return 18.7 * 1024 * 1024;
  }

  function commit(state, req, res) {
    const t = tool(req && req.tool);
    const at = (res && res.at) || U.ts();
    const prompt = String((req && req.prompt) || '');
    const p = normalizeParams(t.id, (res && res.params) || (req && req.params) || {});
    const cost = Number(res && res.cost) || 0;
    const label = cut(prompt, 16) || t.name;

    /* 1) 材料库：AI 产物一律 origin:'ai'、verify:'待核'，带 ai 元信息 */
    const asset = {
      id: U.uid('AS'), ts: at, type: t.assetType,
      name: `${t.name} · ${label}`, mime: t.mime, size: assetSize(t, p, res || {}),
      origin: 'ai', thumb: makeThumb(t.name, t.tone),
      tags: [t.id === 'text' ? 'AI 辅助' : 'AI 生成', t.name],
      verify: '待核', source: t.source,
      ai: { tool: t.id, model: (res && res.model) || t.model, prompt: cut(prompt, 120), params: p, cost }
    };
    state.assets = state.assets || [];
    state.assets.push(asset);

    /* 2) 工坊任务记录 */
    const job = {
      id: U.uid('JB'), tool: t.id, prompt, at, status: 'done',
      model: (res && res.model) || t.model, output: (res && res.output) || '',
      cost, assetId: asset.id, origin: t.source, units: res && res.units, unit: t.unit
    };
    state.studio = state.studio || { jobs: [], policy: {} };
    state.studio.jobs = state.studio.jobs || [];
    state.studio.jobs.unshift(job);

    /* 3) AI 越权审计日志（成功调用也留痕） */
    state.aiLog = state.aiLog || [];
    const log = { ts: at, dim: 'studio', tool: t.id, prompt: cut(prompt, 120), blocked: false, cost };
    state.aiLog.unshift(log);

    /* 4) 存储计量（元数据层面；真实文件由 IndexedDB 承载） */
    if (state.storage) {
      state.storage.objects = state.storage.objects || [];
      state.storage.objects.push({ assetId: asset.id, bytes: asset.size, tier: 'standard' });
    }

    /* 5) 审计链 */
    const audit = IPM.ledger.audit(state, {
      action: 'aigc.generate', target: job.id, ts: at,
      detail: { tool: t.id, model: job.model, cost, units: job.units, unit: t.unit, assetId: asset.id, prompt: cut(prompt, 80) }
    });

    return { job, asset, log, audit };
  }

  function commitBlock(state, req, g) {
    const at = U.ts();
    const prompt = String((req && req.prompt) || '');
    const toolId = (req && req.tool) || '';
    state.aiLog = state.aiLog || [];
    const log = {
      ts: at, dim: 'studio', tool: toolId, prompt: cut(prompt, 120), blocked: true,
      reasons: (g && g.reasons) || [], principles: (g && g.principles) || []
    };
    state.aiLog.unshift(log);
    const audit = IPM.ledger.audit(state, {
      action: 'ai.block', target: 'studio', ts: at,
      detail: {
        tool: toolId, reasons: log.reasons, principles: log.principles,
        prompt: cut(prompt, 80), charged: 0
      }
    });
    return { log, audit };
  }

  IPM.engine = IPM.engine || {};
  IPM.engine.aigc = {
    TOOLS, tool, paramsDefault, normalizeParams,
    guard, truthCheck, estimate, quota, dailySpend,
    generate, endpoints, generateReal,
    commit, commitBlock, makeThumb
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
