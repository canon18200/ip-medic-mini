/* ============================================================================
   IP-MEDIC v3 · views/login.js — 登录页（2026-12-17 · 参考 1217 交互原型「01 登录页」）
   附件版式：品牌行（橙色圆角 logo + 名称/副标题）→ 吉祥物插画 → 「欢迎回来」标题 →
            带图标的账号/密码输入框 → 橙色主按钮「登录」→ 辅助链接 → 演示提示 → 页脚。
   说明：这是「本地演示版」的门面，不接真实账号体系——任意账号 + 非空密码即可进入；
        每次打开（或刷新）App 都会先经过这里；?login=skip 可跳过（截图 / 自测用）。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  /* Remix Icon · Fill（与附件设计系统同一套面性图标：24 栅格） */
  const P = {
    pen: 'M21 1.99669C6 1.99669 4 15.9967 3 21.9967C3.66667 21.9967 4.33275 21.9967 4.99824 21.9967C5.66421 18.6636 7.33146 16.8303 10 16.4967C14 15.9967 17 12.4967 18 9.49669L16.5 8.49669C16.8333 8.16336 17.1667 7.83002 17.5 7.49669C18.5 6.49669 19.5042 4.99669 21 1.99669Z',
    user: 'M20 22H4V20C4 17.2386 6.23858 15 9 15H15C17.7614 15 20 17.2386 20 20V22ZM12 13C8.68629 13 6 10.3137 6 7C6 3.68629 8.68629 1 12 1C15.3137 1 18 3.68629 18 7C18 10.3137 15.3137 13 12 13Z',
    lock: 'M18 8H20C20.5523 8 21 8.44772 21 9V21C21 21.5523 20.5523 22 20 22H4C3.44772 22 3 21.5523 3 21V9C3 8.44772 3.44772 8 4 8H6V7C6 3.68629 8.68629 1 12 1C15.3137 1 18 3.68629 18 7V8ZM11 15.7324V18H13V15.7324C13.5978 15.3866 14 14.7403 14 14C14 12.8954 13.1046 12 12 12C10.8954 12 10 12.8954 10 14C10 14.7403 10.4022 15.3866 11 15.7324ZM16 8V7C16 4.79086 14.2091 3 12 3C9.79086 3 8 4.79086 8 7V8H16Z',
    eyeOff: 'M4.52047 5.93457L1.39366 2.80777L2.80788 1.39355L22.6069 21.1925L21.1927 22.6068L17.8827 19.2968C16.1814 20.3755 14.1638 21.0002 12.0003 21.0002C6.60812 21.0002 2.12215 17.1204 1.18164 12.0002C1.61832 9.62282 2.81932 7.5129 4.52047 5.93457ZM14.7577 16.1718L13.2937 14.7078C12.902 14.8952 12.4634 15.0002 12.0003 15.0002C10.3434 15.0002 9.00026 13.657 9.00026 12.0002C9.00026 11.537 9.10522 11.0984 9.29263 10.7067L7.82866 9.24277C7.30514 10.0332 7.00026 10.9811 7.00026 12.0002C7.00026 14.7616 9.23884 17.0002 12.0003 17.0002C13.0193 17.0002 13.9672 16.6953 14.7577 16.1718ZM7.97446 3.76015C9.22127 3.26959 10.5793 3.00016 12.0003 3.00016C17.3924 3.00016 21.8784 6.87992 22.8189 12.0002C22.5067 13.6998 21.8038 15.2628 20.8068 16.5925L16.947 12.7327C16.9821 12.4936 17.0003 12.249 17.0003 12.0002C17.0003 9.23873 14.7617 7.00016 12.0003 7.00016C11.7514 7.00016 11.5068 7.01833 11.2677 7.05343L7.97446 3.76015Z',
    login: 'M9.99945 11H2.04883C2.55055 5.94668 6.8141 2 11.9995 2C17.5223 2 21.9995 6.47715 21.9995 12C21.9995 17.5228 17.5223 22 11.9995 22C6.8141 22 2.55055 18.0533 2.04883 13H9.99945V16L14.9995 12L9.99945 8V11Z'
  };

  const ico = (name, cls) => `<svg class="${cls || 'lg-ico'}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[name]}"/></svg>`;

  /* 吉祥物（取自附件同一段 SVG）：橙色圆帽 + 蓝铅笔 */
  const MASCOT = `<svg class="lg-art" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="62" r="52" fill="#FFE7D8"></circle>
    <ellipse cx="60" cy="106" rx="30" ry="5" fill="#F3C7A6"></ellipse>
    <rect x="30" y="40" width="60" height="58" rx="24" fill="#F37021"></rect>
    <path d="M30 56c0-14 13-22 30-22s30 8 30 22z" fill="#1D2129"></path>
    <circle cx="47" cy="68" r="8" fill="#fff"></circle><circle cx="73" cy="68" r="8" fill="#fff"></circle>
    <circle cx="48.5" cy="69" r="3.6" fill="#1D2129"></circle><circle cx="74.5" cy="69" r="3.6" fill="#1D2129"></circle>
    <path d="M52 84q8 7 16 0" stroke="#fff" stroke-width="3.6" fill="none" stroke-linecap="round"></path>
    <g transform="translate(88 22) rotate(20)">
      <rect x="0" y="0" width="10" height="30" rx="5" fill="#59C9FF"></rect>
      <path d="M0 30h10l-5 9z" fill="#1D2129"></path>
    </g>
  </svg>`;

  /* 是否需要在本次打开时挡住 App（内存态：刷新/重新打开都会再出现登录页） */
  function shouldGate() {
    try {
      if (typeof location !== 'undefined' && /[?&]login=skip/.test(location.search || '')) return false;
    } catch (e) { /* noop */ }
    return true;
  }

  function readVal(root, sel) {
    try { const n = root && root.querySelector ? root.querySelector(sel) : null; return n ? String(n.value || '') : ''; }
    catch (e) { return ''; }
  }

  function setError(el, msg) {
    try {
      const root = el && el.closest ? el.closest('.login-view') : null;
      const node = (root && root.querySelector ? root.querySelector('.lg-err') : null) || document.getElementById('lgErr');
      if (node) node.textContent = msg || '';
    } catch (e) { /* noop */ }
  }

  /* 登录提交：本地演示门，任意非空账号 + 非空密码即可 */
  function submit(el) {
    const root = (el && el.closest ? el.closest('.login-view') : null);
    const acc = root ? readVal(root, '#lgAccount') : '';
    const pwd = root ? readVal(root, '#lgPassword') : '';
    if (!acc.trim()) { setError(el, '请输入学号 / 邮箱 / 手机号'); focusField(root, '#lgAccount'); return; }
    if (!pwd) { setError(el, '请输入密码'); focusField(root, '#lgPassword'); return; }
    setError(el, '');
    IPM.login.enter();
  }

  function focusField(root, sel) {
    try { const n = root && root.querySelector ? root.querySelector(sel) : null; if (n && n.focus) n.focus(); } catch (e) { /* noop */ }
  }

  function render() {
    return `<div class="login-view">
      <div class="lg-brand">
        <span class="lg-logo">${ico('pen', 'lg-logo-ic')}</span>
        <div class="lg-brand-tx"><b>IP-MEDIC</b><span>个人 IP 矩阵体检与孵化系统</span></div>
      </div>
      ${MASCOT}
      <h1 class="lg-h1">欢迎回来</h1>
      <p class="lg-lead">登录后继续你的 IP 创作与档案管理</p>
      <div class="lg-form" role="form" aria-label="登录">
        <label class="lg-field">
          ${ico('user')}
          <input id="lgAccount" name="account" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="学号 / 邮箱 / 手机号" aria-label="账号">
        </label>
        <label class="lg-field">
          ${ico('lock')}
          <input id="lgPassword" name="password" type="password" autocomplete="current-password" placeholder="请输入密码" aria-label="密码">
          <button type="button" class="lg-eye" data-act="login-eye" aria-label="显示密码" title="显示 / 隐藏密码">${ico('eyeOff', 'lg-eye-ic')}</button>
        </label>
        <p class="lg-err" id="lgErr" role="alert"></p>
        <button type="button" class="btn primary lg-submit" data-act="login-submit">${ico('login', 'lg-login-ic')}<span>登录</span></button>
      </div>
      <div class="lg-aux">
        <button type="button" class="lg-link" data-act="login-code">验证码登录</button>
        <button type="button" class="lg-link lg-link-strong" data-act="login-reg">注册账号</button>
      </div>
      <p class="lg-demo">演示环境：输入任意账号 + 密码即可进入 →</p>
      <footer class="lg-foot">
        <b>IP-MEDIC · 个人 IP 矩阵体检与孵化系统</b><br>
        把做过的事，写成可复用的 IP 资产<br>
        登录即代表同意《用户协议》《隐私政策》
      </footer>
    </div>`;
  }

  /* 进入 App（登录门放行） */
  function enter() {
    try { IPM.app.gate = null; } catch (e) { /* noop */ }
    try { IPM.app.render(); } catch (e) { /* noop */ }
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
      'login-eye'(el) {
        try {
          const root = el.closest ? el.closest('.login-view') : null;
          const pwd = root && root.querySelector ? root.querySelector('#lgPassword') : null;
          if (pwd) {
            const show = pwd.type === 'password';
            pwd.type = show ? 'text' : 'password';
            el.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
            if (el.classList) el.classList.toggle('on', show);
          }
          return { render: false };
        } catch (e) { return { render: false }; }
      },
      'login-code'(el, ctx) { ctx.toast('演示环境未接入短信验证码，请直接输入任意账号 + 密码登录', 'ok'); return { render: false }; },
      'login-reg'(el, ctx) { ctx.toast('演示环境未接入账号注册，请直接输入任意账号 + 密码登录', 'ok'); return { render: false }; }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
