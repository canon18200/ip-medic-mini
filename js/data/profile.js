/* ============================================================================
   IP-MEDIC v2 · data/profile.js — 个人 IP 档案（数据模型 + 演示数据 + 计算）
   来源：
     1) 附件一《个人 IP 最小档案模板》：基本信息 / 五问 / 一件代表作 / 二维码核验 / 授权声明
     2) 《个人 IP 定位工作坊引导卡》：三条件（有证据·被需要·可交付）、素材三栏（快·被要·有证）、
        他证 3 句、25 字一句话公式、三项自检、三个台阶（1.0 / 2.0 / 3.0）
   约定：纯数据 + 纯函数，无 DOM，可在 Node 中加载。
   ========================================================================== */
(function (IPM) {
  'use strict';

  /* ---------------------------------------------------------------- 采集结构
     每个字段带：key、label、hint（怎么填）、req（是否必填）、w（完整度权重）、src（出处） */
  const SECTIONS = [
    {
      id: 'base', title: '基本信息', src: '附件一', fields: [
        { key: 'name', label: '姓名', hint: '真名或常用名', req: true, w: 4 },
        { key: 'role', label: '身份', hint: '教师 / 学生 / 团队', req: true, w: 3, options: ['学生', '教师', '团队'] },
        { key: 'college', label: '学院 / 部门', hint: '例：创意设计学院', req: true, w: 3 },
        { key: 'major', label: '专业方向', hint: '例：数字媒体技术', req: false, w: 2 },
        { key: 'email', label: '电子邮箱', hint: '备用联系方式之一', req: true, w: 3 },
        { key: 'wechat', label: '微信 / 手机', hint: '二维码之外的备用联系', req: false, w: 2 },
        { key: 'ipId', label: '档案编号', hint: '由学院联络人生成（IP-年-序号）', req: false, w: 1 }
      ]
    },
    {
      id: 'five', title: '五问（必填，不留空）', src: '附件一', fields: [
        { key: 'q1', label: '① 你是谁', hint: '一句话自我定位，≤25 字；身份＋价值', req: true, w: 6, max: 25 },
        { key: 'q2', label: '② 做什么', hint: '3 个关键词，写领域不写口号', req: true, w: 5 },
        { key: 'q3', label: '③ 怎么做', hint: '3 条方法与工具，写出你的独特之处', req: true, w: 5 },
        { key: 'q4', label: '④ 能提供什么', hint: '3 项可交付，各标类型（可付费 / 可合作 / 可咨询）', req: true, w: 5 },
        { key: 'q5', label: '⑤ 如何持续联系', hint: '二维码 + 一个备用联系方式', req: true, w: 3 }
      ]
    },
    {
      id: 'work', title: '一件代表作（必须有）', src: '附件一', fields: [
        { key: 'workName', label: '作品名称', hint: '能看得到实物、文件或链接', req: true, w: 4 },
        { key: 'workType', label: '作品类型', hint: '实物 / 设计稿 / 代码·系统 / 内容作品', req: true, w: 2, options: ['实物', '设计稿', '代码 / 系统', '内容作品'] },
        { key: 'workTime', label: '完成时间', hint: '例：2026-05', req: true, w: 1 },
        { key: 'workHow', label: '可查看方式', hint: '现场实物 / 链接', req: true, w: 3 },
        { key: 'workNote', label: '一句话说明', hint: '它解决了谁的什么问题', req: true, w: 3 }
      ]
    },
    {
      id: 'material', title: '素材三栏（引导卡②③）', src: '引导卡', fields: [
        { key: 'materials', label: '过去 12 个月真做完的事', hint: '5–10 件；只写做完的，不写参与过的', req: true, w: 8 },
        { key: 'testimony', label: '他证 3 句', hint: '提前问 3 个人“我最擅长做什么”', req: true, w: 4 },
        { key: 'common', label: '三人共同提到的词', hint: '通常就是你的“1”', req: false, w: 2 }
      ]
    },
    {
      id: 'one', title: '压成一句话（引导卡⑤⑥）', src: '引导卡', fields: [
        { key: 'sentence', label: '我的“1”', hint: '我帮【谁】解决【什么问题】，用【什么方式】，已有【什么证据】；限 25 字', req: true, w: 8, max: 25 },
        { key: 'stair', label: '当前台阶', hint: '1.0 会做 / 2.0 能解决一类问题 / 3.0 领域里那个人；第一年只要求 1.0', req: true, w: 3, options: ['1.0', '2.0', '3.0'] }
      ]
    },
    {
      id: 'legal', title: '授权与核验', src: '附件一', fields: [
        { key: 'authSigned', label: '三方授权书已签署', hint: '档案归本人所有；学校在授权范围内使用；可随时修改撤回', req: true, w: 4 },
        { key: 'qrReady', label: '二维码已生成且实测可扫', hint: '扫码后可见作品与联系方式', req: true, w: 3 }
      ]
    }
  ];

  /* ---------------------------------------------------------------- 本地示例
     一个「学生 + 学生团队项目」的最小档案，字段全部按模板填满 */
  function seed() {
    return {
      ipId: 'IP-2026-0117',
      name: '林小满',
      handle: 'xiaoman',
      role: '学生',
      college: '创意设计学院',
      major: '数字媒体技术 · 2024 级',
      email: 'xiaoman@example.edu.cn',
      wechat: 'xiaoman_ip',
      location: '绵阳 · 四川',
      joined: '2026-03',

      /* 社交账号（IP 主页左侧、档案完整度上方） */
      social: [
        { id: 'xhs', name: '小红书', handle: '小满的纹样铺', fans: '1.2 万', tone: 'red', mark: '红' },
        { id: 'douyin', name: '抖音', handle: '小满 · 非遗日常', fans: '3.4 万', tone: 'ink', mark: '抖' },
        { id: 'bili', name: 'B 站', handle: '小满的纹样课', fans: '8600', tone: 'blue', mark: 'B' },
        { id: 'mp', name: '微信小程序', handle: '纹样定制 · 小满', fans: '—', tone: 'green', mark: '微' }
      ],

      /* 五问（附件一） */
      q1: '做非遗数字化的视觉设计师，专攻纹样再设计',
      q2: '非遗数字化 / IP 形象设计 / 文创打样',
      q3: '先用 AI 生成纹样变体，再手工校色，最后小批量打样验证',
      q4: '①纹样定制设计（可付费）②文创打样（可合作）③设计咨询（可咨询）',
      q5: '邮箱 xiaoman@example.edu.cn；微信二维码见主页右侧',

      /* 代表作（附件一） */
      workName: '《绵州光影志》城市记忆数字影像',
      workType: '内容作品',
      workTime: '2026-05',
      workHow: '链接 + 现场实物',
      workNote: '给本地 6 家小店各做 1 条 60 秒短视频，帮它们第一次有了自己的线上门面',

      /* 一句话（引导卡⑤） */
      one: {
        done: '给掐丝珐琅工坊做了 12 套纹样再设计；给绵州非遗馆拍了 3 条短片；给学院做了 1 套展板视觉',
        fast: '纹样再设计：别人 3 天出 1 套，我 1 天能出 3 套，还能顺手给出配色和工艺建议',
        asked: '工坊主理人找我做打样、同学找我改毕设视觉、老师找我拍课程短片',
        proof: '12 套设计稿 + 4 套打样实物 + 3 条成片（都已入证据柜）',
        times: '7'
      },
      sentence: '帮非遗小店主解决不会讲故事，用AI实拍已出12条',
      stair: '1.0',

      /* 素材三栏（引导卡②③）：只写做完的；三栏全勾才是候选 */
      materials: [
        { what: '给掐丝珐琅工坊做 12 套纹样再设计', fast: true, asked: true, proof: true, times: 4 },
        { what: '拍完 6 条小店 60 秒短视频', fast: true, asked: true, proof: true, times: 3 },
        { what: '做完 1 本 32 页《纹样手册》小样', fast: true, asked: false, proof: true, times: 1 },
        { what: '校庆主视觉 1 套（含 3 个延展）', fast: false, asked: true, proof: true, times: 2 },
        { what: '替学院做过 1 次招新 H5', fast: true, asked: false, proof: true, times: 0 },
        { what: '办过 1 场 20 人的纹样工作坊', fast: false, asked: true, proof: true, times: 2 }
      ],

      /* 他证（引导卡④） */
      testimony: [
        { who: '工坊主理人', text: '她能把老纹样讲出新意思，改稿也快' },
        { who: '同班同学', text: '排版和配色这块，我们第一个想到她' },
        { who: '课程老师', text: '纹样再设计这条线，她是做得最完整的' }
      ],
      common: '纹样再设计',

      /* 授权与核验（附件一） */
      authSigned: true,
      authDate: '2026-03-12',
      qrReady: true,
      qrVerified: true,

      /* 近一年产出（热力图用；由证据/材料/兑付折算） */
      lastYear: 329,
      months: [12, 18, 9, 24, 31, 21, 8, 14, 27, 33, 19, 26],
      streak: 6,

      /* 成就徽章（附件一核验项 + 引导卡自检项） */
      achievements: [
        { id: 'five', label: '五问齐', desc: '五问全部填完，没有留空', tone: 'blue' },
        { id: 'work', label: '代表作已核', desc: '作品可查看 + 现场实测扫码可通', tone: 'green' },
        { id: 'auth', label: '授权已签', desc: '三方授权书已签署，可随时撤回', tone: 'purple' },
        { id: 'three', label: '三栏全勾', desc: '至少 1 件事：比别人快 + 被要过 + 有证据', tone: 'amber' },
        { id: 'loop', label: '复盘闭环', desc: '留下 1 份四段式失败报告', tone: 'red' }
      ],

      /* 组织/归属 */
      orgs: [
        { name: '绵城篮球社', en: '篮', tone: 'red' },
        { name: 'Infinity 工作室', en: '∞', tone: 'blue' },
        { name: '创设学院学生会', en: '学', tone: 'green' },
        { name: '创意设计学院', en: 'CD', tone: 'blue' },
        { name: '2024 级数媒 2 班', en: '24', tone: 'green' },
        { name: '非遗数字化小组', en: 'FH', tone: 'purple' },
        { name: 'IP 训练营 · 一期', en: 'IP', tone: 'amber' }
      ],

      /* 最近动态（GitHub Activity 样式） */
      activity: [
        { when: '2 小时前', what: '往证据柜追加了 2 条证据', to: 'evidence', tag: '证据' },
        { when: '昨天', what: '更新了代表作《绵州光影志》', to: 'materials', tag: '作品' },
        { when: '前天', what: '完成六周流程 W3 三日回访', to: 'workflow', tag: '流程' },
        { when: '3 天前', what: '算了一次白痴指数 II = 2.25', to: 'index-calc', tag: '指数' },
        { when: '5 天前', what: '在画布 L2 身份层回指 P-P6-01', to: 'canvas', tag: '画布' }
      ]
    };
  }

  /* ---------------------------------------------------------------- 计算 */

  /** 完整度：按字段权重加权；返回 { pct, done, total, missing:[{key,label,hint}] } */
  function completeness(p) {
    let done = 0, total = 0;
    const missing = [];
    SECTIONS.forEach((sec) => sec.fields.forEach((f) => {
      total += f.w;
      const v = p ? p[f.key] : null;
      const filled = Array.isArray(v) ? v.length > 0 : (v === true ? true : (v != null && String(v).trim() !== ''));
      if (filled) done += f.w;
      else if (f.req) missing.push({ key: f.key, label: f.label, hint: f.hint, section: sec.title });
    }));
    return { pct: total ? Math.round((done / total) * 100) : 0, done, total, missing };
  }

  /** 素材三栏统计：三栏全勾 = 候选“1”；返回 { rows, allThree, fastOnly, askedOnly, proofOnly } */
  function materialStats(p) {
    const rows = (p && p.materials) || [];
    const allThree = rows.filter((r) => r.fast && r.asked && r.proof);
    return {
      total: rows.length,
      allThree: allThree.length,
      askedTimes: rows.reduce((a, r) => a + (Number(r.times) || 0), 0),
      rows,
      candidates: allThree
    };
  }

  /** 我的「1」五问：填了几项（0–5） */
  function oneStats(p) {
    const o = (p && p.one) || {};
    const keys = ['done', 'fast', 'asked', 'proof', 'times'];
    const filled = keys.filter((k) => String(o[k] || '').trim()).length;
    return { filled, total: keys.length, one: o };
  }

  /** 三项自检（引导卡）：可复述 / 能举证 / 有人愿意给东西 */
  function selfChecks(p) {
    const st = materialStats(p);
    return [
      { k: '别人能复述', ok: !!(p && p.sentence) && String(p.sentence).length <= 25, hint: '念给旁边人听，10 分钟后他还能说出来吗' },
      { k: '能马上举证', ok: !!((p && p.one && String(p.one.proof || '').trim()) || ((p && p.workName) && (p && p.workHow))), hint: '说这句话时，手边有一个能立刻打开的东西' },
      { k: '有人愿意给', ok: (Number(p && p.one && p.one.times) || 0) > 0 || st.askedTimes > 0, hint: '钱、机会、时间，任意一样都算' }
    ];
  }

  /** 热力图：把 12 个月折算成 53 周 × 7 天的等级 0–4 */
  function heatmap(p) {
    const months = (p && p.months) || [];
    const base = months.length ? months : [0];
    const weeks = 53;
    const out = [];
    let seedN = 7;
    for (let w = 0; w < weeks; w++) {
      const m = base[w % base.length] || 0;
      const col = [];
      for (let d = 0; d < 7; d++) {
        seedN = (seedN * 1103515245 + 12345) & 0x7fffffff;
        const r = (seedN % 100) / 100;
        const heat = m * (0.35 + r * 0.9);
        const level = heat < 1.2 ? 0 : heat < 3 ? 1 : heat < 6 ? 2 : heat < 10 ? 3 : 4;
        col.push(level);
      }
      out.push(col);
    }
    return out;
  }

  /** 台阶说明 */
  const STAIRS = {
    '1.0': '会做某件事，有 1 件成品',
    '2.0': '能解决某类问题（3 次交付、2 个外部客户）',
    '3.0': '在这个领域里，我是做这件事的那个人'
  };

  /** 采集结构扁平化（给编辑器与导出用） */
  function flatFields() {
    const out = [];
    SECTIONS.forEach((s) => s.fields.forEach((f) => out.push({ ...f, section: s.title, src: s.src })));
    return out;
  }

  IPM.data = IPM.data || {};
  IPM.data.profile = {
    SECTIONS, seed, completeness, materialStats, oneStats, selfChecks, heatmap, STAIRS, flatFields
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
