/* ============================================================================
   IP-MEDIC v2 · data/dims.js — 六维检测定义（迁移自 APP-Demo/data.js，口径不变）
   量表 / 行为数据 / 证据要求 / 标红规则（规则通过 principle 字段回指原理库）
   原理库见 data/principles.js；本文件不定义原理。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const API = IPM.data = IPM.data || {};

/* ------------------------------------------------------ 公共：他评采集人规则 */
const COL = { owner: '小涪' };

/* ------------------------------------------------------------------ 六维定义 */
API.DIMS = [
  /* ================================================================ 01 IP 形象 */
  {
    id: 'visual', no: '01', name: 'IP 形象', en: 'IMAGE · IMS',
    short: '形象呈现与一致性', layer: 'IP 形象 · 感知入口',
    role: 'IP 表达层（L5）的感知入口与场景适配诊断。形象主张必须绑定证据，否则标红。',
    tool: '印象管理量表 IMS · 个人视觉识别 VI 框架 · 非语言呈现评估',
    caveat: '不做美丑评分、不做颜值排名；摄影、设计等可验证投入计入真材料投入，医美不计入且不参与检测。',
    panel: 'visual',
    sliders: [
      { id: 'consistency', label: '视觉一致性', hint: '头像 / 封面 / PPT / 作品的色彩与构图是否同一套语言', value: 3.8 },
      { id: 'roadshow', label: '路演场景适配', hint: '语速、体态、站位是否支撑表达', value: 2.6 },
      { id: 'camera', label: '上镜场景适配', hint: '镜头前的眼神、构图与节奏', value: 3.2 }
    ],
    invests: [
      { id: 'photo', label: '摄影 / 拍摄', counted: true },
      { id: 'design', label: '设计 / 视觉设计', counted: true },
      { id: 'styling', label: '造型 / 妆造（非医美）', counted: true },
      { id: 'med', label: '医美', counted: false }
    ],
    selfItems: [
      { id: 'v1', text: '我的头像、封面、PPT 与作品使用同一套色彩与构图语言' },
      { id: 'v2', text: '我知道自己在路演、上镜、面谈三种场景下分别该怎么呈现' },
      { id: 'v3', text: '我能在 90 秒内讲清「我是谁、做什么、给谁」，不看稿' },
      { id: 'v4', text: '我的视觉样本与文字主张之间没有明显冲突' }
    ],
    otherItems: [
      { id: 'vo1', text: '他 / 她在路演场景中的语速、体态与站位支撑表达' },
      { id: 'vo2', text: '他 / 她的头像、封面与作品看起来属于同一个人' },
      { id: 'vo3', text: '他 / 她的形象表达与所声称的定位一致' }
    ],
    behavior: [
      { id: 'reels', label: '场景录像（路演 / 上镜）', unit: '段', target: 1, value: 0 },
      { id: 'samples', label: '视觉样本（头像 / 封面 / 作品）', unit: '件', target: 3, value: 4 },
      { id: 'revisions', label: '视觉版本迭代', unit: '次', target: 2, value: 3 }
    ],
    required: [
      { id: 'vis-samples', label: '视觉样本 ≥3 件入库', kind: '行为数据', critical: false, fix: '补齐 3 件视觉样本并登记入柜' },
      { id: 'vis-reel', label: '场景录像 ≥1 段（路演或上镜）', kind: '行为数据', critical: true, fix: '补录 1 段 3 分钟内路演录像，绑定 L5 表达层' },
      { id: 'vis-other', label: '场景适配他评（采集人 ≠ 被评人）', kind: '他评', critical: false, fix: '邀请导师 / 同伴完成场景适配他评' }
    ],
    rules: [
      { principle: 'P-L5-01', code: 'red', title: '形象主张未绑定场景录像',
        gap: () => '场景录像证据未入库（要求 ≥1 段，且需「已核」）',
        fix: '补录 1 段 3 分钟内路演或上镜录像，登记入柜并完成核验后重新诊断',
        test: (c) => !c.has('vis-reel') },
      { principle: 'P-L5-01', code: 'amber', title: '行为数据未记录录像段数',
        gap: (c) => `场景录像记录 ${c.behavior.reels} 段`,
        fix: '在行为数据中如实记录已拍摄的路演 / 上镜录像段数',
        test: (c) => c.behavior.reels < 1 },
      { principle: 'P-L5-02', code: 'amber', title: '路演场景适配低于下限',
        gap: (c) => `路演适配 ${c.sliders.roadshow.toFixed(1)} / 5（下限 3.0）`,
        fix: '做 2 次 5 分钟路演彩排并录像，校准语速与站位',
        test: (c) => c.sliders.roadshow < 3 },
      { principle: 'P-L5-01', code: 'amber', title: '视觉一致性不足',
        gap: (c) => `视觉一致性 ${c.sliders.consistency.toFixed(1)} / 5（建议 ≥3.5）`,
        fix: '统一主色与版式：建立一页视觉规范卡，覆盖头像 / 封面 / 作品',
        test: (c) => c.sliders.consistency < 3.5 },
      { principle: 'P-L5-03', code: 'red', title: '医美投入计入真材料投入（口径错误）',
        gap: () => '医美类支出被计入「真材料投入」',
        fix: '将医美支出移出真材料投入；真材料仅计摄影、设计、造型等可验证投入',
        test: (c) => c.medCounted }
    ],
    mapping: [
      { k: '场景', v: '路演 / 上镜 / 面谈' },
      { k: '计入真材料', v: '摄影 · 设计 · 造型' },
      { k: '不计入且不检测', v: '医美' }
    ]
  },

  /* ================================================================ 02 兴趣 */
  {
    id: 'interest', no: '02', name: '兴趣', en: 'INTEREST · RIASEC',
    short: '兴趣入口 · 可勾标签', layer: '兴趣入口 · 映射孵化库',
    role: '个性化发展方向与孵化方向的入口信号。若兴趣与当前证据严重偏离，需在画布中解释。',
    tool: '霍兰德职业兴趣模型 RIASEC',
    caveat: '兴趣不是能力，也不是承诺；只作为方向入口，必须与成果证据交叉验证。',
    panel: 'riasec',
    sliders: [
      { id: 'R', label: '现实型 R', hint: '动手、工具、实物制作', value: 2.0 },
      { id: 'I', label: '研究型 I', hint: '分析、检索、推理', value: 3.5 },
      { id: 'A', label: '艺术型 A', hint: '创作、审美、叙事', value: 4.6 },
      { id: 'S', label: '社会型 S', hint: '助人、教育、协作', value: 3.2 },
      { id: 'E', label: '企业型 E', hint: '影响、组织、谈判', value: 2.4 },
      { id: 'C', label: '常规型 C', hint: '流程、数据、规范', value: 3.0 }
    ],
    /* 兴趣标签：可直接勾选已有标签，也可自己输入 */
    tags: ['视觉叙事', '内容创作', '数据分析', '技术开发', '社群运营',
           '产品设计', '商业变现', '教育研究', '手作工艺', '影像拍摄'],
    library: {
      A: { name: '视觉叙事 / 数字影像', studio: '创意中心 · 影像工作室', tutor: '黄老师（城市记忆影像）' },
      I: { name: '数据与算法研究', studio: 'AI 应用实验室', tutor: '库老师（AIGC 工作流）' },
      S: { name: '教育与社群运营', studio: '终身教育学院 · 训练营', tutor: '李老师（项目制教学）' },
      E: { name: '商业与项目运营', studio: '未来商业 · 集市运营组', tutor: '许老师（矩阵公司）' },
      R: { name: '工程与制作', studio: '创意工厂 · 打样车间', tutor: '翁老师（工程化设计）' },
      C: { name: '数据与流程治理', studio: 'PDM 数智底座', tutor: '刘老师（算力底座）' }
    },
    selfItems: [
      { id: 'i1', text: '做这件事时我容易忘记时间' },
      { id: 'i2', text: '我会主动搜集与它相关的一手材料' },
      { id: 'i3', text: '我愿意为它持续投入 3 个月以上' }
    ],
    otherItems: [
      { id: 'io1', text: '同伴认为我投入最多、最像我的方向是这一项' },
      { id: 'io2', text: '导师观察到我的兴趣明显指向这一项' }
    ],
    behavior: [
      { id: 'explore', label: '探索记录（走访 / 访谈 / 检索）', unit: '篇', target: 6, value: 7 },
      { id: 'works', label: '相关作品 / 成果', unit: '件', target: 8, value: 5 },
      { id: 'interviews', label: '导师 / 从业者访谈', unit: '次', target: 2, value: 1 }
    ],
    required: [
      { id: 'int-form', label: 'RIASEC 测评原始作答留存', kind: '测评', critical: true, fix: '补齐 24 题原始作答并归档' },
      { id: 'int-work', label: '主导码对应 ≥1 项成果证据', kind: '行为数据', critical: true, fix: '为主导码方向补 1 件作品并登记' },
      { id: 'int-other', label: '兴趣交叉验证他评', kind: '他评', critical: false, fix: '邀请导师 / 同伴做一次兴趣交叉验证' }
    ],
    rules: [
      { principle: 'P-P2-02', code: 'red', title: 'RIASEC 测评未完成 / 无原始作答',
        gap: (c) => `自评完成 ${c.selfDone}/${c.selfTotal} 题`,
        fix: '完成 24 题原始作答并入库，不允许只填结论码',
        test: (c) => c.selfDone < c.selfTotal },
      { principle: 'P-P2-01', code: 'amber', title: '主导兴趣码缺乏成果证据（兴趣与证据偏离）',
        gap: (c) => `主导码 ${c.topCodeKey}（${c.topCodeVal.toFixed(1)}）方向成果 ${c.behavior.works} 件`,
        fix: '在画布中解释偏离原因，或补 1 件主导码方向成果',
        test: (c) => c.behavior.works < 2 },
      { principle: 'P-P2-01', code: 'amber', title: '兴趣与当前项目方向不一致',
        gap: (c) => `主导码 ${c.topCodeKey}，当前项目偏 ${c.projectTag}`,
        fix: '在 IPC 画布 L2 身份层写明取舍逻辑，并导师复核',
        test: (c) => c.topCodeKey === 'A' && c.projectTag === '商业运营' }
    ],
    mapping: [
      { k: '输出', v: '六维兴趣雷达图' },
      { k: '流向', v: '孵化库 · 导师库' },
      { k: '偏离', v: '必须在画布中解释' }
    ]
  },

  /* ================================================================ 03 技能 */
  {
    id: 'ability', no: '03', name: '技能', en: 'ABILITY · DAT',
    short: '优势与缺口', layer: '能力剖面 · 识别相对优势',
    role: '生成能力剖面图，识别相对优势与证据缺口；高值维度自动提示「缺证」。',
    tool: '差别能力倾向测验 DAT / 一般能力倾向成套测验 GATB 维度框架',
    caveat: '能力不等于成绩单；每一个高值维度都必须有第三方可查的证据对应。',
    panel: 'dat',
    sliders: [
      { id: 'verbal', label: '言语推理', hint: '文章 / 演讲 / 表达', value: 4.2 },
      { id: 'numeric', label: '数理能力', hint: '数据 / 计算 / 财务', value: 2.6 },
      { id: 'spatial', label: '空间能力', hint: '构图 / 建模 / 场景', value: 3.9 },
      { id: 'reasoning', label: '逻辑推理', hint: '论证 / 归因 / 拆解', value: 3.4 },
      { id: 'perceptual', label: '知觉速度', hint: '校对 / 校验 / 细节', value: 3.1 }
    ],
    evidenceMap: {
      verbal: { need: '文章或演讲记录', req: 'ab-verbal' },
      numeric: { need: '数据表或财务测算', req: 'ab-numeric' },
      spatial: { need: '建模 / 场景 / 构图作品', req: 'ab-spatial' },
      reasoning: { need: '拆解报告或论证稿', req: 'ab-reasoning' },
      perceptual: { need: '校对 / 校验记录', req: 'ab-perceptual' }
    },
    selfItems: [
      { id: 'a1', text: '我能把一件复杂的事讲清楚并写成结构化的文字' },
      { id: 'a2', text: '我能独立完成一个需要多步骤推演的任务' },
      { id: 'a3', text: '我的作品能看出明显的方法与训练痕迹' }
    ],
    otherItems: [
      { id: 'ao1', text: '他 / 她的表达与文字能力在同类学生中靠前' },
      { id: 'ao2', text: '他 / 她能独立推进复杂任务并交付' }
    ],
    behavior: [
      { id: 'works', label: '对应作品 / 产出', unit: '件', target: 3, value: 2 },
      { id: 'records', label: '演讲 / 代码 / 文章记录', unit: '份', target: 2, value: 1 },
      { id: 'tasks', label: '真实项目任务', unit: '个', target: 2, value: 2 }
    ],
    required: [
      { id: 'ab-form', label: '能力测评作答记录', kind: '测评', critical: true, fix: '完成 DAT 维度作答并归档' },
      { id: 'ab-high', label: '高值维度对应证据（缺证即标红）', kind: '行为数据', critical: true, fix: '按高值维度补齐对应证据' },
      { id: 'ab-review', label: '作品 / 他评评审记录', kind: '他评', critical: false, fix: '邀请导师对代表作做一次评审' }
    ],
    rules: [
      { principle: 'P-P3-01', code: 'red', title: '高能力值缺少对应证据',
        gap: (c) => `高值维度：${c.highLabels.join('、') || '无'}；对应证据 ${c.highEvidenced}/${c.highLabels.length}`,
        fix: '为每个 ≥4.0 的高值维度补 1 份可查证据，再写入画布',
        test: (c) => c.highLabels.length > c.highEvidenced },
      { principle: 'P-P3-01', code: 'amber', title: '能力剖面缺他评交叉验证',
        gap: () => '他评评审尚未采集',
        fix: '邀请导师 / 同伴对 1 件代表作做评审',
        test: (c) => !c.has('ab-review') }
    ],
    mapping: [
      { k: '输出', v: '能力剖面图' },
      { k: '提示', v: '高值缺证即标红' },
      { k: '用途', v: '画布 L2 / L3 与岗位匹配' }
    ]
  },

  /* ================================================================ 04 人格 */
  {
    id: 'persona', no: '04', name: '人格', en: 'PERSONALITY · BIG FIVE',
    short: '人格边界 · 可 AI 对话', layer: '人格边界 · 解释行为模式',
    role: '划定个体底层人格；反人设拦截：画像与人设冲突时直接拦截，防止长期内耗。',
    tool: '大五人格量表 NEO-PI-R / BFI-2',
    caveat: '仅作发展性测评，不做临床诊断；需严格知情同意与脱敏处理。',
    panel: 'bigfive',
    sliders: [
      { id: 'extra', label: '外向性', hint: '社交能量 · 主动表达', value: 2.2 },
      { id: 'agree', label: '宜人性', hint: '协作 · 共情 · 妥协', value: 3.6 },
      { id: 'consc', label: '尽责性', hint: '计划 · 交付 · 稳定', value: 3.9 },
      { id: 'neuro', label: '情绪稳定性', hint: '压力下的波动', value: 3.0 },
      { id: 'open', label: '开放性', hint: '新异 · 审美 · 探索', value: 4.4 }
    ],
    personaOptions: ['社交达人', '记录者 / 研究者', '内容创作者', '项目组织者', '销售型表达者'],
    /* 可由智能 AI 以对话形式采集人格信息；离线时用本地权重规则兜底 */
    aiQuestions: [
      { id: 'q1', q: '到陌生场合，你通常会…',
        opts: [{ label: '先观察，再开口', bump: { open: 0.3, consc: 0.2 } },
               { label: '主动打招呼、先认识人', bump: { extra: 0.7 } },
               { label: '跟着熟人走，少说话', bump: { agree: 0.4, extra: -0.3 } }] },
      { id: 'q2', q: '接一个交付任务，你更像…',
        opts: [{ label: '提前拆解、按节点做完', bump: { consc: 0.6 } },
               { label: '卡点冲刺，爆发式完成', bump: { extra: 0.2, neuro: -0.2 } },
               { label: '边做边改，靠迭代定型', bump: { open: 0.5 } }] },
      { id: 'q3', q: '压力大的时候，你更常…',
        opts: [{ label: '复盘找原因，再调整', bump: { consc: 0.4, neuro: 0.3 } },
               { label: '找人聊，靠关系缓一缓', bump: { agree: 0.5 } },
               { label: '先放一放，等状态回来', bump: { neuro: -0.4 } }] }
    ],
    selfItems: [
      { id: 'p1', text: '在陌生场合里，我通常先观察再开口' },
      { id: 'p2', text: '我更愿意用作品而不是寒暄来建立关系' },
      { id: 'p3', text: '连续社交两小时后我需要独处恢复' }
    ],
    otherItems: [
      { id: 'po1', text: '他 / 她在团队中更像稳定输出的角色，而非气氛担当' },
      { id: 'po2', text: '他 / 她的协作风格偏深度而非广度' }
    ],
    behavior: [
      { id: 'consent', label: '知情同意签署', unit: '', target: 1, value: 1, bool: true },
      { id: 'desensitize', label: '数据脱敏处理', unit: '', target: 1, value: 1, bool: true },
      { id: 'events', label: '协作行为事件记录', unit: '件', target: 3, value: 2 }
    ],
    required: [
      { id: 'pe-form', label: '大五量表作答记录', kind: '测评', critical: true, fix: '完成 20 题作答并归档' },
      { id: 'pe-consent', label: '知情同意 + 脱敏记录', kind: '合规', critical: true, fix: '补签知情同意并做脱敏处理' },
      { id: 'pe-event', label: '协作行为证据', kind: '行为数据', critical: false, fix: '补齐 3 条团队协作事件记录' }
    ],
    rules: [
      { principle: 'P-P4-01', code: 'red', title: '反人设拦截：画像与人设冲突',
        gap: (c) => `外向性 ${c.sliders.extra.toFixed(1)} / 5，画布人设「${c.claimedTag}」`,
        fix: '将人设改为「记录者 / 深度创作者」等低外向型人设，或提供 3 条可核验的社交场景证据',
        test: (c) => c.claimedTag === '社交达人' && c.sliders.extra <= 2.5 },
      { principle: 'P-P4-02', code: 'red', title: '心理红线：知情同意缺失',
        gap: () => '未签署知情同意',
        fix: '签署知情同意书后再采集心理特质数据',
        test: (c) => !c.behavior.consent },
      { principle: 'P-P4-02', code: 'amber', title: '脱敏处理未完成',
        gap: () => '原始数据未做脱敏',
        fix: '对姓名 / 学号 / 联系方式做脱敏后再入库',
        test: (c) => !c.behavior.desensitize }
    ],
    mapping: [
      { k: '输出', v: '人格摘要' },
      { k: '拦截', v: '画像 ↔ 人设冲突即拦截' },
      { k: '红线', v: '不做临床诊断' }
    ]
  },

  /* ================================================================ 05 资源 */
  {
    id: 'capital', no: '05', name: '资源', en: 'PSYCAP · STATE',
    short: '可干预资源', layer: '预测与干预',
    role: '监测可塑的「心理肌肉」水位；遭遇失败时按韧性得分自动推送资源补给包。',
    tool: '心理资本问卷 PsyCap：自我效能 / 希望 / 乐观 / 韧性',
    caveat: 'State-like，可干预、可回升；水位只用于预测干预，不用于贴标签。',
    panel: 'psycap',
    sliders: [
      { id: 'efficacy', label: '自我效能', value: 3.6 },
      { id: 'hope', label: '希望', value: 3.2 },
      { id: 'optimism', label: '乐观', value: 2.8 },
      { id: 'resilience', label: '韧性', value: 2.4 }
    ],
    supplies: [
      { id: 's1', name: '失败复盘模板（四段式）', desc: '假设 → 行动 → 证据 → 归因修正', code: 'R-C1' },
      { id: 's2', name: '72 小时回访计划', desc: '失败后 72 小时内完成 1 次外部确认', code: 'R-C2' },
      { id: 's3', name: '同伴陪跑（2 人）', desc: '一名同侪 + 一名导师，只做追问不做安慰', code: 'R-C3' },
      { id: 's4', name: '小步重启任务', desc: '48 小时内交付 1 个可验证的最小动作', code: 'R-C4' }
    ],
    selfItems: [
      { id: 'c1', text: '遇到卡点时，我通常能想出至少两条继续推进的路径' },
      { id: 'c2', text: '失败后我能较快恢复并说清「错在哪一层」' },
      { id: 'c3', text: '我相信把时间投在这件事上会有回报' }
    ],
    otherItems: [
      { id: 'co1', text: '他 / 她在受挫后仍能保持稳定输出' },
      { id: 'co2', text: '他 / 她的复盘能落到具体动作，而不是情绪' }
    ],
    behavior: [
      { id: 'failures', label: '失败事件', unit: '次', target: 0, value: 2 },
      { id: 'open', label: '其中未闭环', unit: '次', target: 0, value: 1 },
      { id: 'interventions', label: '资源补给包使用', unit: '次', target: 1, value: 0 }
    ],
    required: [
      { id: 'ca-form', label: 'PsyCap 量表作答记录', kind: '测评', critical: true, fix: '完成 16 题作答并归档' },
      { id: 'ca-fail', label: '失败事件与闭环记录', kind: '行为数据', critical: true, fix: '用四段式失败报告闭环 1 次' },
      { id: 'ca-supply', label: '资源补给包使用记录', kind: '干预', critical: false, fix: '使用并记录 1 次补给包' }
    ],
    rules: [
      { principle: 'P-P5-01', code: 'amber', title: '韧性水位低且存在未闭环失败',
        gap: (c) => `韧性 ${c.sliders.resilience.toFixed(1)} / 5，未闭环失败 ${c.behavior.open} 次`,
        fix: '启用资源补给包：四段式复盘 + 72 小时回访 + 小步重启',
        test: (c) => c.sliders.resilience < 3 && c.behavior.open > 0 },
      { principle: 'P-P5-01', code: 'amber', title: '补给包未使用',
        gap: () => '资源补给包使用 0 次',
        fix: '选择 1 个补给包并留下使用记录',
        test: (c) => c.behavior.interventions < 1 }
    ],
    mapping: [
      { k: '输出', v: '心理资本水位' },
      { k: '触发', v: '失败 × 韧性低 → 补给包' },
      { k: '口径', v: '可干预 · 不贴标签' }
    ]
  },

  /* ================================================================ 06 目标 */
  {
    id: 'potential', no: '06', name: '目标', en: 'POTENTIAL · CS-EMS',
    short: '进阶准入', layer: '产品体 / 组织体准入门槛',
    role: '评估不确定性反应、风险承担与主动性，作为四体裂变中跨越到产品体、组织体的准入门槛。',
    tool: '大学生创业心态量表 CS-EMS / 创业心态剖面 EMP',
    caveat: '潜力不是承诺；门槛判定只看「达标 + 有证据」，不看自我评价高低。',
    panel: 'csems',
    sliders: [
      { id: 'uncertainty', label: '不确定性反应', hint: '信息不全时的决策', value: 3.2 },
      { id: 'risk', label: '风险承担', hint: '可控试错的意愿', value: 2.8 },
      { id: 'initiative', label: '主动性', hint: '无人推动时的推进', value: 3.4 }
    ],
    gates: [
      { id: 'content', name: '内容体', need: 3.0, note: '三日回访满意度达标' },
      { id: 'product', name: '产品体', need: 3.5, note: '复购率达标 + 潜力门槛' },
      { id: 'org', name: '组织体', need: 4.0, note: '组织协同 + 潜力门槛' }
    ],
    selfItems: [
      { id: 't1', text: '信息不足时我也能先做一个可回滚的决定' },
      { id: 't2', text: '我愿意为验证一个假设投入小额可控成本' },
      { id: 't3', text: '没有人催我时，我也会主动推进下一步' }
    ],
    otherItems: [
      { id: 'to1', text: '他 / 她在不确定情境下仍能推进并交付' },
      { id: 'to2', text: '他 / 她愿意承担可控风险并复盘' }
    ],
    behavior: [
      { id: 'ventures', label: '风险承担事例', unit: '件', target: 2, value: 1 },
      { id: 'initiatives', label: '主动性事例', unit: '件', target: 2, value: 2 },
      { id: 'teams', label: '跨专业协作', unit: '次', target: 2, value: 1 }
    ],
    required: [
      { id: 'po-form', label: 'CS-EMS 量表作答记录', kind: '测评', critical: true, fix: '完成 18 题作答并归档' },
      { id: 'po-venture', label: '风险承担事例', kind: '行为数据', critical: false, fix: '补录 1 件真实风险承担事例' },
      { id: 'po-initiative', label: '主动性行为证据', kind: '行为数据', critical: false, fix: '补录 1 件主动性行为证据' }
    ],
    rules: [
      { principle: 'P-P6-01', code: 'amber', title: '潜力未达产品体 / 组织体门槛',
        gap: (c) => `目标均值 ${c.read.toFixed(1)} / 5（产品体门槛 3.5）`,
        fix: '先过内容体门禁；用 2 次可控试错把目标均值补到 3.5',
        test: (c) => c.read < 3.5 },
      { principle: 'P-P6-01', code: 'red', title: '门槛申请缺少证据支撑',
        gap: (c) => `风险承担事例 ${c.behavior.ventures} 件（要求 ≥2 件）`,
        fix: '补齐风险承担事例，再提交产品体门禁评审',
        test: (c) => c.behavior.ventures < 2 }
    ],
    mapping: [
      { k: '四体', v: '个人体 → 内容体 → 产品体 → 组织体' },
      { k: '门槛', v: '内容 3.0 / 产品 3.5 / 组织 4.0' },
      { k: '规则', v: '未过门禁不得进入下一体' }
    ]
  }
];

/* ------------------------------------------------------- 项目与判定口径（常量） */
API.CRITERIA = {
  statusOrder: ['通过', '观察', '退回'],
  completeness: [
    { min: 100, label: '证据完备' },
    { min: 60, label: '证据偏薄' },
    { min: 1, label: '证据不足' },
    { min: 0, label: '无证据' }
  ],
  acceptance: [
    { id: 'A1', title: '指数可被第三方复算', desc: '证据充实度与读数按同一口径计算，可导出复核' },
    { id: 'A2', title: '标红项可追溯到原理', desc: '每条标红绑定原理 ID → 证据缺口 → 整改动作 → 复核记录' },
    { id: 'A3', title: '退回条件真正被执行', desc: '标红未清零即退回，整改任务写入留痕，不得人工跳过' }
  ]
};

})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
