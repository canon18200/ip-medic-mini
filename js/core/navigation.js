/* ============================================================================
   IP-MEDIC v3 · core/navigation.js — 信息架构（3 个底部标签页 × 板块）
   标签页：IP 主页 / 证据库 / IP 总览（底部标签栏 3 个入口，固定在页面最下方）
   每个标签页由若干「板块」组成；一个板块可以包含多个视图（进入后用二级 chips 切换）。
   这是唯一的导航配置源：Dock / 板块栏 / 抽屉 sitemap 都读它。
   ========================================================================== */
(function (IPM) {
  'use strict';

  const TABS = [
    {
      id: 'me', name: '个人 IP 页', short: '主页', icon: 'me',
      desc: '我的档案、我的主页',
      sections: [
        { id: 'profile', label: '个人 IP 页', views: ['profile'], alias: ['home', 'mine', 'work'] }
      ]
    },
    {
      id: 'db', name: '证据库', short: '证据库', icon: 'db',
      desc: '证据输入、证据柜：一切结论的来源都在这里（材料库与配额仪表在证据柜页内）',
      sections: [
        { id: 'sixdim-form', label: '六维测量表', views: ['sixdim-form'] },
        { id: 'evidence-input', label: '证据输入', views: ['evidence-input'] },
        { id: 'evidence', label: '证据柜', views: ['evidence'] }
      ]
    },
    {
      id: 'ip', name: 'IP 体检', short: '体检', icon: 'ip',
      desc: '体检、拆解：把「我是谁」测成可核对的六维；拆解会生成含五指数的报告',
      sections: [
        { id: 'dims', label: '体检', views: ['dims'], alias: ['dim'] },
        { id: 'decompose', label: '拆解', views: ['decompose-review'] },
        { id: 'plan', label: '规划', views: ['plan'] },
        { id: 'logic', label: '六层', views: ['logic'] },
      ]
    },
    {
      id: 'col', name: 'IP 社区', short: '社区', icon: 'col',
      desc: '运动 / 兴趣 / 技能 / 娱乐 / 生活 / 知识 / 职场 / 穿搭 / 萌宠：看看同方向的人做到哪一步',
      sections: [
        /* 只有列表一个视图：进入后不显示「IP 集合 / 公开主页」二级标签；
           账号主页（public）与作品详情（pubwork）仍归属本标签，但不出现在标签栏里 */
        { id: 'collection', label: 'IP 社区', views: ['collection'], alias: ['public', 'pubwork'] }
      ]
    }
  ];

  /* 多视图板块里，每个视图的二级标签文案 */
  const VIEW_LABEL = {
    profile: '个人 IP 页',
    'decompose-review': '已有 IP', plan: '规划', collection: 'IP 社区', public: '公开主页',
    'evidence-input': '证据输入', 'sixdim-form': '六维测量表',
    studio: 'AIGC 工坊', collab: '征集组队',
    fourbody: '四体门禁', workflow: '六周流程', failure: '失败报告'
  };

  function allSections() {
    const out = [];
    TABS.forEach((t) => t.sections.forEach((s) => out.push({ tab: t, section: s })));
    return out;
  }

  function locate(viewId) {
    for (const t of TABS) {
      for (const s of t.sections) {
        if (s.views.includes(viewId)) return { tab: t, section: s };
        if (s.alias && s.alias.includes(viewId)) return { tab: t, section: s };
      }
    }
    return { tab: TABS[0], section: TABS[0].sections[0] };
  }

  const tabOf = (viewId) => locate(viewId).tab;
  const sectionOf = (viewId) => locate(viewId).section;
  const defaultView = (tabId) => {
    const t = TABS.find((x) => x.id === tabId) || TABS[0];
    return t.sections[0].views[0];
  };
  const sectionDefaultView = (section) => section.views[0];

  function allViews() {
    const out = [];
    TABS.forEach((t) => t.sections.forEach((s) => s.views.forEach((v) => out.push(v))));
    return out;
  }

  /* 视图 → 面包屑（顶栏标题）：[标签页] 或 [标签页, 板块/二级视图] */
  function crumb(viewId) {
    if (viewId === 'profile-edit') return ['个人 IP 页', '填写档案'];
    const { tab, section } = locate(viewId);
    const parts = [tab.name];
    const label = (section.views.length > 1 && VIEW_LABEL[viewId]) ? VIEW_LABEL[viewId] : section.label;
    /* 板块名与标签页名相同（或已包含在标签页名里）时不再重复显示 */
    if (label && label !== tab.name && tab.name.indexOf(label) < 0) parts.push(label);
    return parts;
  }

  IPM.nav = {
    TABS, VIEW_LABEL, locate, tabOf, sectionOf, defaultView, sectionDefaultView,
    allSections, allViews, crumb
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
