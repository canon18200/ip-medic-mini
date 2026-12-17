/* ============================================================================
   IP-MEDIC v3 · views/register.js — 注册新账号
   2026-12-17：与登录页 v2 同一套设计语言（Hero 插画 → 大标题 → 带标签浅橙输入框 →
              橙色胶囊主按钮 → 文字链 → 底部协议勾选）
   字段（沿用 1217 原型注册屏）：学号 / 手机号 / 短信验证码（获取验证码）/ 设置密码 / 确认密码
   ========================================================================== */
(function (IPM) {
  'use strict';

  /* 内存态：同意协议 / 验证码已发送（只切 DOM，不重渲染，避免清空已填字段） */
  let consent = false;
  let sent = false;

  const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.6l4.8 4.8L19.5 6.6" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function getRoot(el) { return el && el.closest ? el.closest('.login-view') : null; }

  function readVal(root, sel) {
    try { const n = root && root.querySelector ? root.querySelector(sel) : null; return n ? String(n.value || '') : ''; }
    catch (e) { return ''; }
  }

  function setError(el, msg) {
    try {
      const root = getRoot(el);
      const node = (root && root.querySelector ? root.querySelector('.lg-err') : null) || document.getElementById('rgErr');
      if (node) node.textContent = msg || '';
    } catch (e) { /* noop */ }
  }

  function focusField(root, sel) {
    try { const n = root && root.querySelector ? root.querySelector(sel) : null; if (n && n.focus) n.focus(); } catch (e) { /* noop */ }
  }

  /* 注册提交：本地演示门（不落库），校验通过后放行进入 App */
  function submit(el) {
    const root = getRoot(el);
    const sid = root ? readVal(root, '#regSid').trim() : '';
    const phone = root ? readVal(root, '#regPhone').trim() : '';
    const code = root ? readVal(root, '#regCode').trim() : '';
    const pwd = root ? readVal(root, '#regPwd') : '';
    const pwd2 = root ? readVal(root, '#regPwd2') : '';

    if (!sid) { setError(el, '请输入学号'); focusField(root, '#regSid'); return; }
    if (!phone) { setError(el, '请输入手机号'); focusField(root, '#regPhone'); return; }
    if (!/^1[3-9]\d{9}$/.test(phone)) { setError(el, '请输入正确的 11 位手机号'); focusField(root, '#regPhone'); return; }
    if (!code) { setError(el, '请输入短信验证码'); focusField(root, '#regCode'); return; }
    if (!/^\d{6}$/.test(code)) { setError(el, '验证码为 6 位数字'); focusField(root, '#regCode'); return; }
    if (!pwd) { setError(el, '请设置密码'); focusField(root, '#regPwd'); return; }
    if (pwd.length < 6) { setError(el, '密码至少 6 位'); focusField(root, '#regPwd'); return; }
    if (pwd !== pwd2) { setError(el, '两次输入的密码不一致'); focusField(root, '#regPwd2'); return; }
    if (!consent) { setError(el, '请先阅读并勾选同意《用户协议》与《隐私政策》'); return; }

    setError(el, '');
    IPM.login.enter('profile');   /* 注册成功 → 登录门放行 → 落到个人 IP 页（离开 #/register） */
    try { IPM.ui.toast('注册成功，已为你登录', 'ok'); } catch (e) { /* noop */ }
  }

  function render() {
    return `<div class="login-view register-view">
      <div class="lg-hero">
        <img class="lg-hero-img" src="assets/login-hero.png" width="591" height="450" alt="IP · MEDIC · 个人 IP 矩阵体检与孵化系统">
      </div>
      <div class="lg-body">
        <h1 class="lg-h1">注册新账号</h1>
        <p class="lg-lead">用学号与手机号注册，登录后可继续填写六维档案</p>
        <div class="lg-form" role="form" aria-label="注册">
          <div class="lg-field">
            <label class="lg-label" for="regSid">学号</label>
            <input class="lg-input" id="regSid" name="studentId" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="请输入学号">
          </div>
          <div class="lg-field">
            <label class="lg-label" for="regPhone">手机号</label>
            <input class="lg-input" id="regPhone" name="phone" type="tel" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="请输入手机号">
          </div>
          <div class="lg-field">
            <label class="lg-label" for="regCode">短信验证码</label>
            <div class="lg-code-row">
              <input class="lg-input" id="regCode" name="code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="请输入 6 位验证码">
              <button type="button" class="lg-send${sent ? ' sent' : ''}" data-act="register-code">${sent ? '已发送' : '获取验证码'}</button>
            </div>
          </div>
          <div class="lg-field">
            <label class="lg-label" for="regPwd">设置密码</label>
            <input class="lg-input" id="regPwd" name="newPassword" type="password" autocomplete="new-password" placeholder="设置密码（至少 6 位）">
          </div>
          <div class="lg-field">
            <label class="lg-label" for="regPwd2">确认密码</label>
            <input class="lg-input" id="regPwd2" name="confirmPassword" type="password" autocomplete="new-password" placeholder="再次输入密码">
          </div>
          <p class="lg-err" id="rgErr" role="alert"></p>
          <button type="button" class="lg-submit" data-act="register-submit">注册并登录</button>
        </div>
        <div class="lg-links">
          <button type="button" class="lg-link" data-act="register-login">已有账号，去登录</button>
          <button type="button" class="lg-link" data-act="register-guest">先不登录，随便看看</button>
        </div>
        <p class="lg-demo">演示环境：注册信息不落库，任意填写即可体验</p>
        <div class="lg-foot">
          <button type="button" class="lg-consent${consent ? ' on' : ''}" data-act="register-consent" role="checkbox" aria-checked="${consent ? 'true' : 'false'}">
            <span class="lg-ck">${CHECK}</span>
            <span class="lg-ck-tx">我已阅读并同意《用户协议》与《隐私政策》</span>
          </button>
        </div>
      </div>
    </div>`;
  }

  IPM.registerView({
    id: 'register', title: '注册新账号', short: '注册', icon: '注', group: 'hidden',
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
      'register-submit'(el) { submit(el); return { render: false }; },
      'register-consent'(el) {
        consent = !consent;
        try {
          if (el.classList) el.classList.toggle('on', consent);
          el.setAttribute('aria-checked', consent ? 'true' : 'false');
        } catch (e) { /* noop */ }
        if (consent) setError(el, '');
        return { render: false };
      },
      'register-code'(el, ctx) {
        const root = getRoot(el);
        const phone = root ? readVal(root, '#regPhone').trim() : '';
        if (!/^1[3-9]\d{9}$/.test(phone)) {
          setError(el, '请先输入正确的 11 位手机号');
          focusField(root, '#regPhone');
          return { render: false };
        }
        sent = true;
        try { el.textContent = '已发送'; if (el.classList) el.classList.add('sent'); } catch (e) { /* noop */ }
        setError(el, '');
        ctx.toast('验证码已发送（演示环境：输入任意 6 位数字即可）', 'ok');
        return { render: false };
      },
      'register-login'(el, ctx) { ctx.go('login'); return { render: false }; },
      'register-guest'(el, ctx) {
        IPM.login.enter();
        try { ctx.toast('已进入游客模式 · 数据仅保存在本机'); } catch (e) { /* noop */ }
        return { render: false };
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
