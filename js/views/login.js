/* ============================================================================
   IP-MEDIC v3 · views/login.js — 登录页
   2026-12-17 v2：按最新设计参考图改版
     顶部 Hero 插画（IP · MEDIC · 暖橙渐变）→ 欢迎回来 → 学号/手机号、密码（带标签）
     → 橙色胶囊「登录」→「先不登录，随便看看」/「注册新账号」→ 底部勾选同意协议
   说明：本地演示门，不接真实账号体系——任意非空账号 + 非空密码 + 勾选同意即可进入；
        每次打开（或刷新）App 都会先经过这里；?login=skip 可跳过（截图 / 自测用）。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  /* 同意协议（内存态；勾选时只切 DOM，不重渲染，避免清空已输入的账号密码） */
  let consent = false;

  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.6l4.8 4.8L19.5 6.6" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* 是否需要在本次打开时挡住 App（内存态：刷新/重新打开都会再出现登录页） */
  function shouldGate() {
    try {
      if (typeof location !== 'undefined' && /[?&]login=skip/.test(location.search || '')) return false;
    } catch (e) { /* noop */ }
    return true;
  }

  function getRoot(el) { return el && el.closest ? el.closest('.login-view') : null; }

  function readVal(root, sel) {
    try { const n = root && root.querySelector ? root.querySelector(sel) : null; return n ? String(n.value || '') : ''; }
    catch (e) { return ''; }
  }

  function errNode(el) {
    try {
      const root = getRoot(el);
      return (root && root.querySelector ? root.querySelector('.lg-err') : null) || document.getElementById('lgErr');
    } catch (e) { return null; }
  }

  function setError(el, msg) {
    try { const node = errNode(el); if (node) node.textContent = msg || ''; } catch (e) { /* noop */ }
  }

  function focusField(root, sel) {
    try { const n = root && root.querySelector ? root.querySelector(sel) : null; if (n && n.focus) n.focus(); } catch (e) { /* noop */ }
  }

  /* 登录提交：本地演示门，任意非空账号 + 非空密码 + 勾选同意即可 */
  function submit(el) {
    const root = getRoot(el);
    const acc = root ? readVal(root, '#lgAccount').trim() : '';
    const pwd = root ? readVal(root, '#lgPassword') : '';
    if (!acc) { setError(el, '请输入学号 / 手机号'); focusField(root, '#lgAccount'); return; }
    if (!pwd) { setError(el, '请输入密码'); focusField(root, '#lgPassword'); return; }
    if (!consent) { setError(el, '请先阅读并勾选同意《用户协议》与《隐私政策》'); return; }
    setError(el, '');
    IPM.login.enter();
  }

  function render() {
    return `<div class="login-view">
      <div class="lg-hero">
        <img class="lg-hero-img" src="assets/login-hero.png" width="591" height="450" alt="IP · MEDIC · 个人 IP 矩阵体检与孵化系统">
      </div>
      <div class="lg-body">
        <h1 class="lg-h1">欢迎回来</h1>
        <p class="lg-lead">用学号或手机号继续</p>
        <div class="lg-form" role="form" aria-label="登录">
          <div class="lg-field">
            <label class="lg-label" for="lgAccount">学号 / 手机号</label>
            <input class="lg-input" id="lgAccount" name="account" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="请输入学号或手机号">
          </div>
          <div class="lg-field">
            <label class="lg-label" for="lgPassword">密码</label>
            <input class="lg-input" id="lgPassword" name="password" type="password" autocomplete="current-password" placeholder="请输入密码">
          </div>
          <p class="lg-err" id="lgErr" role="alert"></p>
          <button type="button" class="lg-submit" data-act="login-submit">登录</button>
        </div>
        <div class="lg-links">
          <button type="button" class="lg-link" data-act="login-guest">先不登录，随便看看</button>
          <button type="button" class="lg-link" data-act="login-reg">注册新账号</button>
        </div>
        <p class="lg-demo">演示环境：任意账号 + 密码即可登录</p>
        <div class="lg-foot">
          <button type="button" class="lg-consent${consent ? ' on' : ''}" data-act="login-consent" role="checkbox" aria-checked="${consent ? 'true' : 'false'}">
            <span class="lg-ck">${CHECK}</span>
            <span class="lg-ck-tx">我已阅读并同意《用户协议》与《隐私政策》</span>
          </button>
        </div>
      </div>
    </div>`;
  }

  /* 进入 App（登录门放行）；next 指定落地视图（注册成功后用 'profile' 离开 #/register） */
  function enter(next) {
    try { IPM.app.gate = null; } catch (e) { /* noop */ }
    try { if (next) IPM.app.go(next); else IPM.app.render(); } catch (e) { /* noop */ }
  }

  function logout() {
    try { IPM.app.gate = 'login'; } catch (e) { /* noop */ }
    try { if (typeof location !== 'undefined') location.hash = '#/login'; } catch (e) { /* noop */ }
    try { IPM.app.render(); } catch (e) { /* noop */ }
  }

  IPM.login = { shouldGate, enter, logout };

  IPM.registerView({
    id: 'login', title: '登录', short: '登录', icon: '登', group: 'hidden',
    render: () => render(),
    mount(el) {
      try {
        const inputs = el.querySelectorAll ? el.querySelectorAll('.lg-field input') : [];
        Array.prototype.forEach.call(inputs, (inp) => {
          inp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              const btn = el.querySelector('.lg-submit');
              if (btn) btn.click();
            }
          });
          inp.addEventListener('input', () => {
            const e = el.querySelector('.lg-err'); if (e) e.textContent = '';
          });
        });
      } catch (e) { /* noop */ }
    },
    actions: {
      'login-submit'(el) { submit(el); return { render: false }; },
      'login-consent'(el) {
        consent = !consent;
        try {
          if (el.classList) el.classList.toggle('on', consent);
          el.setAttribute('aria-checked', consent ? 'true' : 'false');
        } catch (e) { /* noop */ }
        if (consent) setError(el, '');
        return { render: false };
      },
      'login-guest'(el, ctx) {
        IPM.login.enter();
        try { ctx.toast('已进入游客模式 · 数据仅保存在本机'); } catch (e) { /* noop */ }
        return { render: false };
      },
      'login-reg'(el, ctx) { ctx.go('register'); return { render: false }; }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
