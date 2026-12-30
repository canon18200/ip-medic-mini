/* ============================================================================
   IP-MEDIC v2 · core/registry.js — 视图注册表、路由、事件分发、渲染循环
   视图约定（registerView）：
     id      唯一 ID（= 路由 #/id）
     title   顶栏标题
     group   'dock' → 底部主标签 / 'more' → 抽屉分组；'hidden' 不进导航
     dock    底部顺序（group=dock 时）
     icon    单字图标
     render(state, param) -> HTML 字符串
     mount(el, state, param)  可选，DOM 插入后调用
     actions {name: (el, ctx)} 点击[data-act]
     inputs  {name: (el, ctx)} input 事件
     changes {name: (el, ctx)} change 事件
     badge(state) 可选，返回角标数字字符串
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  const BUILD = (typeof document !== 'undefined' && document.querySelector)
    ? ((document.querySelector('meta[name="ipm-build"]') || {}).content || '') : '';
  const views = {};
  const order = [];
  const ALIAS = { home: 'profile', me: 'profile', mine: 'profile', material: 'materials', store: 'storage', team: 'collab', gate: 'fourbody', week: 'workflow', fail: 'failure', overview: 'dims' };

  function resolveId(id) {
    if (views[id]) return id;
    const a = ALIAS[id];
    if (a && views[a]) return a;
    /* 兜底：宁可落到第一个已注册视图，也不要返回一个不存在的 id（否则整页空白） */
    if (views.dims) return 'dims';
    return order[0] || 'dims';
  }

  function registerView(def) {
    if (!def || !def.id) throw new Error('registerView 缺少 id');
    if (views[def.id]) console.warn('[view] 重复注册：', def.id);
    views[def.id] = def;
    if (!order.includes(def.id)) order.push(def.id);
    return def;
  }

  function parseHash() {
    const raw = (typeof location !== 'undefined' && location.hash ? location.hash : '#/profile').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean).map((p) => {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });
    const id = resolveId(parts[0] || 'overview');
    return { id, param: parts[1] || '', raw: parts };
  }

  let lastRenderedHash = '';

  function go(id, param) {
    const target = resolveId(id);
    /* 点到当前页（同一标签）时：回到顶部，给出可见反馈，而不是「点了没反应」 */
    if (target === app.current.id && !param) {
      const st = document.getElementById('stage');
      if (st) st.scrollTop = 0;
      render();
      try { IPM.ui.toast('已在「' + ((views[target] || {}).title || target) + '」，已回到顶部'); } catch (e) { /* noop */ }
      return;
    }
    const hash = '#/' + target + (param ? '/' + encodeURIComponent(param) : '');
    if (typeof location !== 'undefined') {
      if (location.hash !== hash) location.hash = hash;
    }
    /* 主动渲染一次：不依赖 hashchange 事件（file:// 与自动化环境更稳），
       浏览器随后触发的 hashchange 会因 lastRenderedHash 相同而被跳过 */
    render();
  }

  const app = {
    views, order,
    current: { id: 'overview', param: '' },
    /* 'login' = 本次打开已由登录页挡住，登录成功后由 IPM.login.enter() 清空 */
    gate: null,
    view() { return views[app.current.id] || null; },
    state() { return IPM.store.state; },
    go,
    render,
    renderChrome,
    refreshLive
  };

  function ctxOf(el) {
    return {
      state: IPM.store.state,
      el,
      view: app.current.id,
      param: app.current.param,
      go,
      render,
      patch: IPM.store.patch,
      toast: IPM.ui.toast,
      sheet: IPM.ui.sheet,
      closeSheet: IPM.ui.closeSheet,
      confirm: IPM.ui.confirm,
      audit: IPM.ledger.audit,
      data: (k) => (el ? el.getAttribute('data-' + k) : null)
    };
  }

  /* ------------------------------------------------------------ 外壳渲染
     3 个底部标签页（IP 主页 / IP 总览 / 证据库）× 标签页内板块 × 板块内二级视图
     全部信息架构来自 IPM.nav（core/navigation.js） */
  let drawerTab = null;

  function tabBadge(tabId, st) {
    try {
      if (tabId === 'ip') {
        const six = IPM.engine.sixdim.analyzeAll(st);
        return six.reds.length ? String(six.reds.length) : '';
      }
      if (tabId === 'db') {
        const p = (st.evidence || []).filter((e) => e.status === '待核').length;
        return p ? String(p) : '';
      }
      if (tabId === 'create') {
        const ret = st.workflow && st.workflow.status === 'returned';
        return ret ? '!' : '';
      }
    } catch (e) { /* 计算失败不阻断导航 */ }
    return '';
  }

  function tabLink(t, on) {
    const b = tabBadge(t.id, IPM.store.state);
    const icon = (IPM.ui.ICONS && IPM.ui.ICONS[t.icon]) || '';
    const target = IPM.nav.defaultView(t.id);
    return `<a href="#/${target}" data-act="go" data-view="${U.attr(target)}" class="${on ? 'on' : ''}"
      title="${U.attr(t.name)}" aria-current="${on ? 'page' : 'false'}">
      <span class="di">${icon}</span><span>${U.esc(t.name)}</span>
      ${b ? `<span class="db">${U.esc(b)}</span>` : ''}
    </a>`;
  }

  function renderChrome() {
    const st = IPM.store.state;
    const cur = app.current.id;
    const nav = IPM.nav;
    const { tab, section } = nav.locate(cur);
    const v = views[cur] || { title: 'IP-MEDIC' };

    let verdict = { status: '观察' };
    try { verdict = IPM.engine.metrics.globalVerdict(st); } catch (e) { /* 保底 */ }
    const tone = IPM.ui.statusTone(verdict.status);

    /* 顶栏：品牌固定，标题显示 标签页 › 板块 */
    const brandEl = document.getElementById('abBrand');
    if (brandEl) { brandEl.textContent = 'IP · MEDIC'; if (BUILD) brandEl.title = '构建 ' + BUILD; }
    const pageEl = document.getElementById('abPage');
    if (pageEl) {
      const parts = nav.crumb(cur, v.title);
      pageEl.innerHTML = parts.map((x, i) => (i ? '<span class="sep">·</span>' : '') + U.esc(x)).join('');
    }
    const rightEl = document.getElementById('abRight');
    if (rightEl) {
      rightEl.innerHTML = `<button class="ab-menu" data-act="drawer" aria-label="全部板块">⋯</button>`;
    }

    /* 底部 Dock：4 个标签页 */
    const dock = document.getElementById('dock');
    if (dock) {
      dock.classList.remove('is-hidden');
      dock.setAttribute('aria-hidden', 'false');
      dock.innerHTML = nav.TABS.map((t) => tabLink(t, t.id === tab.id)).join('');
    }

    /* 一级板块栏：IP 主页 / 账号主页 / 公开作品详情 / IP 社区 不显示顶部黑色板块标签（2026-12-12） */
    const HIDE_SUBNAV = { profile: 1, public: 1, pubwork: 1, collection: 1 };
    const sub = document.getElementById('subnav');
    if (sub) {
      if (HIDE_SUBNAV[cur]) {
        sub.style.display = 'none';
        sub.innerHTML = '';
      } else {
        sub.style.display = '';
        sub.innerHTML = tab.sections.map((s) => {
          const on = s.id === section.id;
          const sv = nav.sectionDefaultView(s);
          return `<a class="s-chip${on ? ' on' : ''}" href="#/${sv}" data-act="go" data-view="${U.attr(sv)}">${U.esc(s.label)}</a>`;
        }).join('');
      }
    }

    /* 二级：同一板块内的多个视图 */
    const sub2 = document.getElementById('subnav2');
    if (sub2) {
      sub2.innerHTML = (section.views.length > 1)
        ? section.views.map((vid) => {
          const lbl = nav.VIEW_LABEL[vid] || (views[vid] && views[vid].title) || vid;
          return `<a class="u-chip${vid === cur ? ' on' : ''}" href="#/${vid}" data-act="go" data-view="${U.attr(vid)}">${U.esc(lbl)}</a>`;
        }).join('')
        : '';
    }

    /* 抽屉：全部板块 sitemap（按标签页分组） */
    const drawer = document.getElementById('drawer');
    if (drawer) {
      const dt = drawerTab || tab.id;
      const dtab = nav.TABS.find((t) => t.id === dt) || tab;
      const rows = [];
      dtab.sections.forEach((s) => {
        if (s.views.length > 1) {
          s.views.forEach((vid) => rows.push({ vid, label: (s.label + ' · ' + (nav.VIEW_LABEL[vid] || vid)) }));
        } else {
          rows.push({ vid: s.views[0], label: s.label });
        }
      });
      drawer.innerHTML = `<div class="dbd" data-act="close-drawer"></div>
        <div class="dpanel">
          <div class="dhead">
            <div class="dm">IP</div>
            <div>
              <div class="dt">IP · MEDIC</div>
              <div class="ds">个人 IP 矩阵体检与孵化系统</div>
            </div>
          </div>
          <div class="hint-box">
            <span class="k">口径</span><span>AI 只做表达重构与诊断，不代写人设与经历（P-AI-01）；证据只追加不可删（P-EV-01）。</span>
          </div>
          <div class="dsec">标签页</div>
          <div class="dtabs">
            ${nav.TABS.map((t) => `<button data-act="drawer-tab" data-id="${t.id}" class="${t.id === dtab.id ? 'on' : ''}">${U.esc(t.icon)} ${U.esc(t.name)}</button>`).join('')}
          </div>
          <div class="dsec">${U.esc(dtab.name)} · 板块</div>
          ${rows.map((r) => `<a class="dnav ${r.vid === cur ? 'on' : ''}" href="#/${r.vid}">
            <span class="dn">${U.esc((views[r.vid] && views[r.vid].icon) || '·')}</span><span>${U.esc(r.label)}</span>
          </a>`).join('')}
          <div class="dfoot">
            ${nav.TABS.length} 个入口 · ${nav.allSections().length} 个板块 · ${Object.keys(views).length} 个页面<br>
            本地演示版 · 数据存于本机（localStorage + IndexedDB）
          </div>
        </div>`;
    }
  }

  function render() {
    /* 切换页面时清掉主页弹窗遮罩，避免带走 */
    try { document.querySelectorAll('.ipg-modal-mask').forEach((el) => el.remove()); } catch (e) { /* noop */ }
    let r = parseHash();
    /* 2026-12-17：登录门 —— 本次打开 App 后先显示登录页；IPM.login.enter() 后 app.gate 清空
       登录门下只允许 login（登录页）与 register（注册页）两个入口 */
    if (app.gate === 'login' && r.id !== 'login' && r.id !== 'register') r = { id: 'login', param: '', raw: ['login'] };
    const stGate = IPM.store.state;
    /* 截图 / 演示参数：?ob=done 跳过注册门禁；?ob=step2 直接看注册第二步 */
    try {
      const q = (typeof location !== 'undefined' && location.search) || '';
      if (q.indexOf('ob=') >= 0 && stGate && stGate.onboarding) {
        if (q.indexOf('ob=done') >= 0) { stGate.onboarding.done = true; stGate.onboarding.required = false; }
        if (q.indexOf('ob=step2') >= 0) { stGate.onboarding.done = false; stGate.onboarding.required = true; stGate.onboarding.step = 2; }
        if (q.indexOf('ob=step1') >= 0) { stGate.onboarding.done = false; stGate.onboarding.required = true; stGate.onboarding.step = 1; }
      }
    } catch (e) { /* noop */ }
    if (views.onboarding && stGate && stGate.onboarding && stGate.onboarding.required === true && stGate.onboarding.done === false && r.id !== 'onboarding') {
      r = { id: 'onboarding', param: '', raw: ['onboarding'] };
      if (typeof location !== 'undefined' && location.hash !== '#/onboarding') location.hash = '#/onboarding';
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('onb-mode', r.id === 'onboarding');
      document.body.classList.toggle('login-mode', r.id === 'login' || r.id === 'register');
      /* 2026-12-17 证据库三页：改用页内页头（‹ 返回 + 标题 + 右侧动作）＋ 三 tab
         2026-12-30：管理员审核台（evidence-review）也用页内页头，隐藏全局板块条 */
      document.body.classList.toggle('evp-mode', r.id === 'sixdim-form' || r.id === 'evidence-input' || r.id === 'evidence' || r.id === 'evidence-review');
      /* 2026-12-17：IP 体检页（dims）也改用页内页头 + 三 tab */
      document.body.classList.toggle('dim-mode', r.id === 'dims');
      /* 2026-12-17：IP 社区页（collection）按最新参考图（隐藏 ⋯ 浮动钮） */
      document.body.classList.toggle('col-mode', r.id === 'collection');
      /* 2026-12-17：编辑档案页（profile-edit）顶部不再有标题文字 / 完整度卡，直接从基本信息开始 */
      document.body.classList.toggle('pedit-mode', r.id === 'profile-edit');
      /* 2026-12-26：六层底账（logic）隐藏右下角 ⋯ 浮动钮，避免压住表单 */
      document.body.classList.toggle('lg-mode', r.id === 'logic');
    }
    const prev = app.current;
    app.current = { id: r.id, param: r.param };
    const st = IPM.store.state;
    st.ui = st.ui || {};
    st.ui.view = r.id; st.ui.param = r.param;

    try { renderChrome(); } catch (chromeErr) {
      console.error('[renderChrome]', chromeErr);
      try {
        const pageEl = document.getElementById('abPage');
        if (pageEl) pageEl.textContent = '加载异常（已降级）';
      } catch (e) { /* noop */ }
    }
    const stage = document.getElementById('stage');
    const v = views[r.id];
    if (!stage) return;
    if (!v) {
      /* 路由到未注册视图：给一个可点的兜底页，而不是空白 */
      const first = order[0];
      stage.innerHTML = '<div class="view"><div class="card"><div class="card-bd">' +
        '<div class="h2">页面「' + U.esc(String(r.id)) + '」未加载</div>' +
        '<div class="hint-box mt3"><span class="k">提示</span><span>该视图的脚本可能未成功加载。' +
        (first ? '可以先去 <a href="#/' + U.esc(first) + '">首页</a>，或刷新页面重试。' : '请刷新页面重试。') +
        '</span></div></div></div></div>';
      document.title = 'IP-MEDIC';
      return;
    }
    const keepScroll = prev.id === r.id && prev.param === r.param;
    const y = keepScroll ? stage.scrollTop : 0;
    let html = '';
    try {
      html = v.render(st, r.param) || '';
    } catch (err) {
      console.error('[render:' + r.id + ']', err);
      html = `<div class="view"><div class="card"><div class="card-bd">
        <div class="hint-box err"><span class="k">渲染失败</span><span>${U.esc(String(err && err.message || err))}</span></div>
        <div class="code mt3">${U.esc(String(err && err.stack || '').slice(0, 900))}</div>
      </div></div></div>`;
    }
    stage.innerHTML = html;
    stage.scrollTop = y;
    if (typeof v.mount === 'function') {
      try { v.mount(stage, st, r.param); } catch (e) { console.error('[mount:' + r.id + ']', e); }
    }
    document.title = (v.title || 'IP-MEDIC') + ' · IP-MEDIC';
    lastRenderedHash = (typeof location !== 'undefined' && location.hash) || '#/profile';
  }

  function refreshLive() {
    const st = IPM.store.state;
    const v = views[app.current.id] || {};
    U.$$('[data-live]').forEach((el) => {
      const key = el.getAttribute('data-live');
      /* 1) 六维滑块：data-live="dimId.sliderId" */
      const parts = key.split('.');
      if (parts.length === 2) {
        const ds = st.sixdim && st.sixdim[parts[0]];
        if (ds && ds.sliders && parts[1] in ds.sliders) {
          el.innerHTML = U.num(ds.sliders[parts[1]]) + '<small>/5</small>';
          return;
        }
      }
      /* 2) 视图自定义实时显示：registerView 里声明 live: {key: (el, state) => ...} */
      if (v.live && typeof v.live[key] === 'function') {
        try { v.live[key](el, st); } catch (e) { /* 忽略单个渲染错误 */ }
      }
    });
  }

  /* ------------------------------------------------------------- 事件分发 */
  function dispatch(kind, e) {
    const el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    const act = el.getAttribute('data-act');
    if (!act) return;

    /* 核心动作 */
    if (act === 'drawer') { const d = document.getElementById('drawer'); if (d) d.classList.add('on'); return; }
    if (act === 'close-drawer') { const d = document.getElementById('drawer'); if (d) d.classList.remove('on'); return; }
    if (act === 'drawer-tab') {
      drawerTab = el.getAttribute('data-id') || null;
      renderChrome();
      return;
    }
    if (act === 'go') {
      const d = document.getElementById('drawer');
      if (d) d.classList.remove('on');
      go(el.getAttribute('data-view') || 'overview', el.getAttribute('data-param') || '');
      return;
    }
    if (act === 'close-sheet' || act === '__close-sheet') { IPM.ui.closeSheet(); return; }
    if (act === 'toast') { IPM.ui.toast(el.getAttribute('data-msg') || ''); return; }

    const v = views[app.current.id];
    const map = v && (kind === 'click' ? v.actions : kind === 'input' ? v.inputs : v.changes);
    const fn = map && map[act];
    if (typeof fn !== 'function') {
      /* 抽屉里的链接点击后关闭抽屉 */
      const d = document.getElementById('drawer');
      if (d) d.classList.remove('on');
      return;
    }
    let res = null;
    try { res = fn(el, ctxOf(el)); }
    catch (err) {
      console.error('[action:' + act + ']', err);
      IPM.ui.toast('操作失败：' + (err && err.message || err), 'err');
      return;
    }
    if (res && res.render === false) return;
    if (kind === 'input' && res && res.live) { refreshLive(); return; }
    if (kind === 'input' && !(res && res.render)) return;
    render();
  }

  let bound = false;
  function bind() {
    if (typeof document === 'undefined') return;
    if (bound) return;          /* 自愈重启动时不要重复绑定，否则一次点击会触发两次 */
    bound = true;
    document.addEventListener('click', (e) => dispatch('click', e));
    document.addEventListener('input', (e) => dispatch('input', e));
    document.addEventListener('change', (e) => dispatch('change', e));
    window.addEventListener('popstate', () => {
      if ((location.hash || '#/profile') !== lastRenderedHash) render();
    });
    window.addEventListener('hashchange', () => {
      /* 抽屉里的链接跳转后自动收起抽屉 */
      const d = document.getElementById('drawer');
      if (d) d.classList.remove('on');
      /* go() 已主动渲染过时不再重复渲染 */
      if ((location.hash || '#/profile') !== lastRenderedHash) {
        render();
        const stage = document.getElementById('stage');
        if (stage) stage.scrollTop = 0;
      }
    });
    /* 订阅状态变化：视图内改动统一走 patch → 这里重渲染 */
    IPM.store.subscribe((state, meta) => { if (!meta.silent) render(); });
  }

  function start(mode) {
    IPM.store.init(mode);
    bind();
    /* 每次打开 App 先过登录页（会话内 enter() 后放行；?login=skip 可跳过）*/
    app.gate = (IPM.login && IPM.login.shouldGate && IPM.login.shouldGate()) ? 'login' : null;
    render();
  }

  IPM.registerView = registerView;
  IPM.go = go;
  IPM.views = views;
  IPM.resolveView = resolveId;
  IPM.app = app;
  IPM.app.start = start;
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
