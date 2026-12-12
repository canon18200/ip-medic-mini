/* ============================================================================
   IP-MEDIC v3 · data/collection.js — IP 社区（运动 / 兴趣 / 技能 / 娱乐 / 生活 / 知识 / 职场 / 穿搭 / 萌宠）
   演示数据：用于「IP 社区」列表与个人公开主页；排名按点赞 / 粉丝动态排序。
   ========================================================================== */
(function (IPM) {
  'use strict';

  const CATS = [
    { id: 'sport', name: '运动', icon: '🏀', desc: '球场、跑步、健身与户外' },
    { id: 'interest', name: '兴趣', icon: '🎨', desc: '非遗、手作、摄影、二次元' },
    { id: 'skill', name: '技能', icon: '🛠', desc: '设计、剪辑、代码、AI 工具' },
    { id: 'ent', name: '娱乐', icon: '🎮', desc: '游戏、音乐、影视、直播' },
    { id: 'life', name: '生活', icon: '🍜', desc: '校园、美食、旅行、日常' },
    { id: 'know', name: '知识', icon: '📚', desc: '科普、学习笔记、考研与语言' },
    { id: 'career', name: '职场', icon: '💼', desc: '实习、求职、效率与副业' },
    { id: 'fashion', name: '穿搭', icon: '👗', desc: '穿搭、美妆、发型与好物' },
    { id: 'pet', name: '萌宠', icon: '🐾', desc: '猫狗、异宠与养宠日常' }
  ];

  const DIMS = ['visual', 'interest', 'ability', 'persona', 'capital', 'potential'];
  const DIMS_NAME = { visual: 'IP 形象', interest: '兴趣', ability: '技能', persona: '人格', capital: '资源', potential: '目标' };

  const RAW = [
    { id: 'u01', name: '绵城篮球社·阿哲', handle: 'azhe_hoops', cat: 'sport', fans: 12400, likes: 58600,
      tagline: '校队后卫，专拍「野球场高光 + 训练干货」', city: '绵阳', works: ['野球场 50 大好球', '后卫过人 7 个细节', '一周训练计划'],
      dims: [88, 72, 80, 76, 70, 74] },
    { id: 'u02', name: '夜跑小满', handle: 'xiaoman_run', cat: 'sport', fans: 8600, likes: 31200,
      tagline: '从 800 米跑不动到半马，记录普通人的跑步', city: '绵阳', works: ['第一次半马 vlog', '夜跑路线地图', '跑鞋实测 5 双'],
      dims: [74, 66, 70, 82, 64, 80] },
    { id: 'u03', name: '羽毛球阿柯', handle: 'ake_badminton', cat: 'sport', fans: 5200, likes: 18900,
      tagline: '校羽毛球社教练，发球与步伐教学', city: '绵阳', works: ['发球 3 种旋转', '业余步伐纠正', '双打站位图解'],
      dims: [70, 60, 84, 66, 58, 62] },
    { id: 'u04', name: '小满的纹样铺', handle: 'wenyan_xiaoman', cat: 'interest', fans: 12000, likes: 48700,
      tagline: '非遗纹样再设计，给老手艺做新表达', city: '绵阳', works: ['掐丝珐琅 12 套纹样', '纹样再设计过程稿', '非遗馆 3 条短片'],
      dims: [92, 90, 82, 68, 72, 78] },
    { id: 'u05', name: '胶片里的绵州', handle: 'film_mianzhou', cat: 'interest', fans: 7300, likes: 26400,
      tagline: '城市扫街摄影，用胶片记录小城', city: '绵阳', works: ['绵州老街 30 张', '胶片冲洗教程', '夜市光影集'],
      dims: [88, 84, 66, 74, 60, 64] },
    { id: 'u06', name: '手作阿棠', handle: 'atang_craft', cat: 'interest', fans: 4100, likes: 12300,
      tagline: '黏土与羊毛毡，做能捏出来的情绪', city: '成都', works: ['黏土小怪兽系列', '羊毛毡入门 3 步', '毕业设计手作装置'],
      dims: [78, 76, 62, 70, 50, 66] },
    { id: 'u07', name: '次元绘手', handle: 'ciyuan_draw', cat: 'interest', fans: 15600, likes: 64200,
      tagline: '二次元角色设计，接约稿与设定集', city: '重庆', works: ['原创角色设定集', '约稿过程录屏', '同人插画 20 张'],
      dims: [86, 88, 88, 58, 66, 60] },
    { id: 'u08', name: '剪辑师老周', handle: 'laozhou_cut', cat: 'skill', fans: 9800, likes: 37800,
      tagline: '30 秒讲清一个剪辑技巧，接商单', city: '绵阳', works: ['卡点剪辑 5 种', '调色预设分享', '宣传片 3 条'],
      dims: [76, 62, 90, 60, 74, 72] },
    { id: 'u09', name: 'AI 工作流小林', handle: 'lin_ai_flow', cat: 'skill', fans: 18200, likes: 71500,
      tagline: '把 AI 工具串成能交付的工作流', city: '杭州', works: ['出图工作流 v3', '自动写文案 SOP', 'AI 视频 1 分钟上手'],
      dims: [80, 70, 92, 56, 78, 82] },
    { id: 'u10', name: '前端阿泽', handle: 'aze_frontend', cat: 'skill', fans: 6400, likes: 20100,
      tagline: '独立开发小工具，做能用的作品', city: '绵阳', works: ['校园课表 App', '数据可视化大屏', '开源组件库'],
      dims: [66, 54, 86, 62, 70, 76] },
    { id: 'u11', name: '游戏策划师小K', handle: 'littlek_game', cat: 'ent', fans: 21000, likes: 83600,
      tagline: '拆解游戏设计，目标成为游戏策划师', city: '成都', works: ['关卡设计拆解 10 期', '独立游戏 demo', '玩法原型 3 个'],
      dims: [72, 90, 78, 64, 66, 86] },
    { id: 'u12', name: '民谣阿树', handle: 'ashu_folk', cat: 'ent', fans: 11300, likes: 45900,
      tagline: '校园民谣原创，琴行驻唱', city: '绵阳', works: ['原创单曲 3 首', '操场弹唱现场', '写歌过程 vlog'],
      dims: [80, 86, 74, 78, 62, 70] },
    { id: 'u13', name: '影迷小满', handle: 'movie_xiaoman', cat: 'ent', fans: 3900, likes: 11200,
      tagline: '每周一部冷门佳片，做观影笔记', city: '绵阳', works: ['冷门片单 12 期', '拉片笔记', '短片影评'],
      dims: [64, 82, 60, 72, 48, 58] },
    { id: 'u14', name: '校园食光', handle: 'campus_food', cat: 'life', fans: 14700, likes: 62300,
      tagline: '食堂与校门口小店的真实测评', city: '绵阳', works: ['食堂 20 家测评', '10 元吃饱系列', '小店老板访谈'],
      dims: [84, 78, 72, 74, 68, 66] },
    { id: 'u15', name: '川北旅行日记', handle: 'chuanbei_trip', cat: 'life', fans: 9200, likes: 34800,
      tagline: '周末两天，把川北小城逛明白', city: '绵阳', works: ['两日游路线 8 条', '民宿实测', '赶集记录'],
      dims: [82, 74, 70, 68, 72, 74] },
    { id: 'u16', name: '宿舍改造师', handle: 'dorm_makeover', cat: 'life', fans: 6800, likes: 24700,
      tagline: '300 元改造 6 平米宿舍，可抄作业', city: '绵阳', works: ['300 元改造清单', '收纳 10 招', '毕业清仓攻略'],
      dims: [78, 66, 74, 62, 60, 64] },
    { id: 'u17', name: '早八生存指南', handle: 'zaoba_life', cat: 'life', fans: 5400, likes: 17600,
      tagline: '记录普通大学生的早八日常', city: '绵阳', works: ['早八 5 分钟早餐', '教室占座观察', '一周课表实拍'],
      dims: [70, 60, 62, 76, 52, 54] },
    { id: 'u18', name: '校园主持人小鹿', handle: 'xiaolu_host', cat: 'life', fans: 7600, likes: 28900,
      tagline: '校园活动主持与表达训练', city: '绵阳', works: ['主持 10 场集锦', '普通话练习法', '临场救场 5 例'],
      dims: [74, 70, 78, 80, 66, 70] },
    { id: 'u19', name: '考研笔记阿宁', handle: 'ning_study', cat: 'know', fans: 13200, likes: 52100,
      tagline: '把专业课笔记做成思维导图，带学弟学妹少走弯路', city: '绵阳', works: ['高数思维导图 12 章', '英语真题拆解', '上岸经验 3 条'],
      dims: [72, 84, 80, 70, 62, 86] },
    { id: 'u20', name: '科普小栗', handle: 'li_science', cat: 'know', fans: 22400, likes: 91500,
      tagline: '用 1 分钟讲清一个科学冷知识', city: '成都', works: ['冷知识 30 期', '实验翻车合集', '一分钟物理'],
      dims: [80, 78, 74, 72, 66, 68] },
    { id: 'u21', name: '实习日记阿远', handle: 'ayuan_intern', cat: 'career', fans: 6800, likes: 24300,
      tagline: '记录大三实习的 8 周：做了什么、被谁要过', city: '绵阳', works: ['实习第 1 周复盘', '简历改了 7 版', '面试被问 20 题'],
      dims: [70, 72, 78, 80, 74, 82] },
    { id: 'u22', name: '效率工具控', handle: 'tool_kong', cat: 'career', fans: 15600, likes: 61200,
      tagline: '只讲能省时间的工具与模板', city: '杭州', works: ['表格模板 10 套', '时间块方法', '周报复盘模板'],
      dims: [66, 64, 88, 70, 72, 76] },
    { id: 'u23', name: '穿搭日记小禾', handle: 'hehe_look', cat: 'fashion', fans: 19800, likes: 82400,
      tagline: '一周 5 套通勤穿搭，150 元的预算', city: '成都', works: ['一周穿搭 5 套', '显高比例法则', '平价好物清单'],
      dims: [90, 80, 72, 76, 68, 70] },
    { id: 'u24', name: '素颜改造室', handle: 'makeup_lab', cat: 'fashion', fans: 8300, likes: 31500,
      tagline: '学生党平价彩妆，只讲手法', city: '绵阳', works: ['底妆不卡粉 5 步', '眼妆 3 种画法', '卸妆避坑'],
      dims: [84, 76, 70, 72, 60, 66] },
    { id: 'u25', name: '橘猫观察日记', handle: 'orange_cat', cat: 'pet', fans: 27500, likes: 112000,
      tagline: '一只橘猫的日常与养猫避坑', city: '绵阳', works: ['橘猫 30 天成长', '猫粮测评 8 款', '新手养猫清单'],
      dims: [82, 86, 68, 78, 64, 66] },
    { id: 'u26', name: '柯基屁股研究所', handle: 'corgi_lab', cat: 'pet', fans: 14200, likes: 58700,
      tagline: '两只柯基的搞笑日常与训练记录', city: '重庆', works: ['坐下握手训练', '拆家现场合集', '狗狗零食测评'],
      dims: [78, 82, 64, 74, 58, 62] }
  ];

  const ACCOUNTS = RAW.map((a, i) => {
    const dims = {};
    DIMS.forEach((d, j) => { dims[d] = a.dims[j]; });
    return Object.assign({}, a, { rankSeed: i, dims, dims3: dims3(a) });
  });

  /* 公开主页雷达的三条线（蓝=有效性 / 绿=数量 / 红=质量），与其余页面的雷达同一口径。
     演示数据只有「每维一个分数 + 粉丝 / 点赞 / 作品数」，这里按固定公式拆成三项：
       有效性 ← 互动率（点赞 ÷ 粉丝）+ 该维分数
       数量   ← 作品数 + 粉丝量级 + 该维分数
       质量   ← 该维分数 + 点赞量级
     接入真实账号数据后，用真实的有效性 / 数量 / 质量替换即可。 */
  function dims3(a) {
    const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
    const engagement = clamp((a.likes / Math.max(a.fans, 1)) / 6 * 100);
    const volume = clamp((a.works || []).length * 10 + (a.fans / (a.fans + 8000)) * 60);
    const depth = clamp(a.likes / 80000 * 100);
    const out = {};
    DIMS.forEach((d, j) => {
      const s = a.dims[j] || 0;
      out[d] = {
        validity: clamp(s * 0.55 + engagement * 0.45),
        quantity: clamp(s * 0.45 + volume * 0.55),
        quality: clamp(s * 0.7 + depth * 0.3)
      };
    });
    return out;
  }

  function list(cat) {
    return ACCOUNTS.filter((a) => !cat || cat === 'all' || a.cat === cat);
  }
  function byId(id) { return ACCOUNTS.find((a) => a.id === id) || null; }
  function catOf(id) { return CATS.find((c) => c.id === id) || null; }
  function counts() {
    const out = {};
    CATS.forEach((c) => { out[c.id] = ACCOUNTS.filter((a) => a.cat === c.id).length; });
    return out;
  }
  function ranking(cat, sortBy) {
    const key = sortBy === 'fans' ? 'fans' : 'likes';
    return list(cat).slice().sort((a, b) => (b[key] - a[key]) || (b.likes - a.likes));
  }
  function fmt(n) {
    if (n >= 10000) return (n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\\.0$/, '') + ' 万';
    return String(n);
  }

  IPM.data = IPM.data || {};
  IPM.data.collection = { CATS, ACCOUNTS, DIMS_NAME, list, byId, catOf, counts, ranking, fmt };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
