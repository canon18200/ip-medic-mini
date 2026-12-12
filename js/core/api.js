/* ============================================================================
   IP-MEDIC v3 · core/api.js — 后端模式（扫码登录 / 服务器上传 / 档案同步）
   设计：
   - 纯静态打开（file:// 或静态服务器）时自动降级为「本机模式」，行为与之前完全一致；
   - 检测到 /api/health 即进入「云端模式」：
       ① 未登录 → 弹登录卡（姓名 + 学号 + 学院），登录后 cookie 会话 30 天；
       ② 所有 assetdb.put（材料/证据/工坊上传）都会额外 POST /api/upload 存到本地 SQLite 的服务器端；
       ③ store.save 会节流同步 profile 到服务器（换设备/管理员可见）。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const state = { online: false, user: null, checked: false, pending: 0, lastSyncAt: '', lastError: '' };
  const listeners = [];
  const emit = () => listeners.forEach((fn) => { try { fn(state); } catch (e) { /* noop */ } });

  function jfetch(url, opts) {
    const o = Object.assign({ credentials: 'same-origin', headers: {} }, opts || {});
    if (o.body && typeof o.body === 'string' && !o.headers['Content-Type']) {
      o.headers['Content-Type'] = 'application/json';
    }
    return fetch(url, o).then((r) => r.json().then((j) => ({ status: r.status, body: j }))
      .catch(() => ({ status: r.status, body: {} })));
  }

  /* ---------------------------------------------------------- 登录 / 会话 */
  function loginSheet(err) {
    if (document.querySelector('[data-ipm-login]')) return;
    const body = `<div class="stack tight" data-ipm-login>
      <div class="hint-box"><span class="k">为什么登录</span><span>扫码打开的是共享网页；登录后你上传的材料会存到老师的本地数据库，换手机也不会丢。</span></div>
      ${err ? `<div class="hint-box err"><span class="k">提示</span><span>${U.esc(err)}</span></div>` : ''}
      <div class="field"><span class="label">姓名</span><input class="input" id="lgName" placeholder="例：林小满"></div>
      <div class="field"><span class="label">学号 / 工号</span><input class="input" id="lgCode" placeholder="例：2024010117（2–32 位字母数字）"></div>
      <div class="field"><span class="label">学院 / 部门</span><input class="input" id="lgCollege" placeholder="例：创意设计学院"></div>
      <div class="field"><span class="label">专业方向（可选）</span><input class="input" id="lgMajor" placeholder="例：数字媒体技术"></div>
      <button class="btn primary block" id="lgGo">登录并开始上传</button>
      <button class="btn ghost block" id="lgSkip" style="margin-top:6px">先不登录，随便看看</button>
      <span class="help">同一个学号再登录会回到你自己那份档案；管理员只能看数据，不能替你改。</span>
    </div>`;
    const wrap = ui.sheet({ title: '登录 · IP-MEDIC', body });
    const go = () => {
      const name = (document.getElementById('lgName') || {}).value || '';
      const code = (document.getElementById('lgCode') || {}).value || '';
      const college = (document.getElementById('lgCollege') || {}).value || '';
      const major = (document.getElementById('lgMajor') || {}).value || '';
      doLogin({ name: name.trim(), code: code.trim(), college: college.trim(), major: major.trim() })
        .then((ok) => { if (!ok) loginSheet(state.lastError); });
    };
    const btn = document.getElementById('lgGo');
    if (btn) btn.addEventListener('click', go);
    const skip = document.getElementById('lgSkip');
    if (skip) skip.addEventListener('click', () => {
      try { sessionStorage.setItem('ipm.skipLogin', '1'); } catch (e) { /* noop */ }
      ui.closeSheet();
      ui.toast('未登录：可以浏览，上传只会存在这台设备上；要入服务器请点顶部「未登录」', 'warn');
      statusChip();
    });
    ['lgName', 'lgCode', 'lgCollege', 'lgMajor'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
    return wrap;
  }

  function doLogin(form) {
    return jfetch('/api/login', { method: 'POST', body: JSON.stringify(form) }).then((r) => {
      if (r.status === 200 && r.body && r.body.ok) {
        state.user = r.body.user;
        state.lastError = '';
        ui.closeSheet();
        ui.toast('已登录：' + state.user.name + '（数据会存到服务器）', 'ok');
        pushProfile();
        return true;
      }
      state.lastError = (r.body && r.body.error) || '登录失败';
      return false;
    }).catch((e) => { state.lastError = '网络错误：' + e.message; return false; });
  }

  function check() {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null;
    return fetch('/api/health', { credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined })
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => {
        if (timer) clearTimeout(timer);
        if (!h || !h.ok) { state.checked = true; emit(); return; }
        state.online = true;
        return jfetch('/api/me').then((m) => {
          state.checked = true;
          if (m.status === 200 && m.body && m.body.ok) {
            state.user = m.body.user;
            ui.toast('已连接本地服务器 · ' + state.user.name, 'ok');
            loadProfileFromServer();
          } else {
            let skip = '';
            try { skip = sessionStorage.getItem('ipm.skipLogin') || ''; } catch (e) { /* noop */ }
      try {
        if (typeof location !== 'undefined' && /[?&]login=skip/.test(location.search || '')) skip = '1';
      } catch (e) { /* noop */ }
            if (!skip) loginSheet();
            statusChip();
          }
          emit();
        });
      })
      .catch(() => { if (timer) clearTimeout(timer); state.checked = true; emit(); });
  }

  /* ---------------------------------------------------------- 档案同步 */
  let syncTimer = null;
  function pushProfile() {
    if (!state.online || !state.user) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const st = IPM.store.state || {};
      const payload = { profile: st.profile || {}, sixdim: st.sixdim || {}, meta: st.meta || {} };
      jfetch('/api/profile', { method: 'PUT', body: JSON.stringify(payload) })
        .then((r) => { if (r.status === 200) { state.lastSyncAt = U.ts(); emit(); } })
        .catch((e) => { state.lastError = '档案同步失败：' + e.message; });
    }, 900);
  }

  function loadProfileFromServer() {
    jfetch('/api/profile').then((r) => {
      if (r.status !== 200 || !r.body || !r.body.ok || !r.body.profile) return;
      const saved = r.body.profile;
      if (saved && saved.profile && IPM.store.state) {
        IPM.store.state.profile = Object.assign({}, IPM.store.state.profile || {}, saved.profile);
        if (saved.sixdim && Object.keys(saved.sixdim).length) IPM.store.state.sixdim = saved.sixdim;
        IPM.store.save();
        try { IPM.app.render(); } catch (e) { /* noop */ }
        ui.toast('已载入服务器上的档案', 'ok');
      }
    }).catch(() => { });
  }

  /* ---------------------------------------------------------- 上传桥 */
  function upload(file, meta) {
    if (!state.online || !state.user) return Promise.resolve(null);
    const fd = new FormData();
    const m = meta || {};
    fd.append('kind', m.kind || 'material');
    if (m.note) fd.append('note', m.note);
    if (m.evidenceId) fd.append('evidence_id', m.evidenceId);
    fd.append('file', file, file.name || 'file');
    state.pending++;
    emit();
    return jfetch('/api/upload', { method: 'POST', body: fd })
      .then((r) => {
        state.pending--;
        if (r.status === 200 && r.body && r.body.ok) {
          emit();
          return r.body.files || [];
        }
        state.lastError = (r.body && r.body.error) || '上传失败';
        emit();
        return null;
      })
      .catch((e) => { state.pending--; state.lastError = e.message; emit(); return null; });
  }

  /* 把既有上传链路接到服务器：所有 assetdb.put 自动双写 */
  function hook() {
    if (typeof IPM.assetdb === 'undefined' || !IPM.assetdb.put) return;
    if (IPM.assetdb.__apiHooked) return;
    const orig = IPM.assetdb.put.bind(IPM.assetdb);
    IPM.assetdb.put = function (file, opts) {
      const p = orig(file, opts);
      p.then((rec) => {
        if (!rec) return;
        upload(file, { kind: 'material', note: (opts && opts.name) || '' }).then((files) => {
          if (files && files.length) {
            try {
              const st = IPM.store.state;
              const a = (st.assets || []).find((x) => x.key === rec.key || x.sha256 === rec.sha256);
              if (a) { a.serverId = files[0].id; a.serverUrl = files[0].url; }
            } catch (e) { /* noop */ }
          }
        });
      }).catch(() => { });
      return p;
    };
    IPM.assetdb.__apiHooked = true;
  }

  /* 保存时同步档案 */
  function hookStore() {
    if (!IPM.store || IPM.store.__apiHooked) return;
    const origSave = IPM.store.save;
    IPM.store.save = function () {
      const r = origSave.apply(IPM.store, arguments);
      pushProfile();
      return r;
    };
    IPM.store.__apiHooked = true;
  }

  function statusChip() {
    if (!state.online) return null;
    const el = document.getElementById('abRight');
    if (!el || el.querySelector('[data-ipm-cloud]')) return;
    const span = document.createElement('span');
    span.className = 'ab-chip blue';
    span.setAttribute('data-ipm-cloud', '1');
    span.title = state.user ? ('已登录：' + state.user.name + ' · 上传会存到服务器') : '未登录';
    span.textContent = state.user ? ('云端 · ' + state.user.name) : '未登录 · 点此登录';
    span.style.cursor = 'pointer';
    span.addEventListener('click', () => { if (!state.user) loginSheet(); });
    el.insertBefore(span, el.firstChild);
  }

  function init() {
    hook();
    hookStore();
    check().then(() => { statusChip(); });
    /* 只补一次（不要 setInterval：会让 Node 测试进程无法退出） */
    setTimeout(() => { if (state.online) statusChip(); }, 1500);
  }

  /* ---------------------------------------------------- DeepSeek 判定接口
     浏览器先走本机后端代理 /api/ai/judge（同源、不暴露 key）；
     静态托管（Netlify）没有后端时直连 DeepSeek；都失败时退化为本地规则判定。 */
  /* 学校 OpenAI 兼容网关（2026-12-04 切换）；可在页面注入 window.__IPM_AI__ 覆盖 */
  const AI_DEFAULT = {
    base: 'https://mcai.mycc.edu.cn/v1',
    key: 'sk_NO7c8Rg1Vqz7B-8s114Bos2FBUIWJPXZbsfOWwRVkAuvp3Ud',
    model: 'deepseek-v4.1-flash',
    fallbackModel: 'deepseek-v4-flash-0731'
  };
  const AI_CFG = Object.assign({}, AI_DEFAULT,
    (typeof window !== 'undefined' && window.__IPM_AI__) || {});
  const DEEPSEEK = {
    key: AI_CFG.key,
    model: AI_CFG.model,
    fallbackModel: AI_CFG.fallbackModel,
    url: String(AI_CFG.base || '').replace(/\/$/, '') + '/chat/completions'
  };
  const AI_SYS = '你是严格的个人 IP 教练。只判断两件事：1) 有没有方向：明确的对象、领域、目标或服务对象；2) 有没有证据：可核验的事实、作品、数据、交易、截图或可打开的材料。只输出 JSON 对象：{"direction":true/false,"evidence":true/false,"ok":true/false,"reasons":["用中文指出缺什么，最多3条"],"advice":"一句可执行的补法"}。若没有方向或没有证据，ok 必须为 false。不要评价人，不要编造。';
  function aiNormalize(obj, source) {
    const o = obj || {};
    const reasons = Array.isArray(o.reasons) ? o.reasons.map(String).slice(0, 3) : [];
    const direction = !!o.direction;
    const evidence = !!o.evidence;
    const ok = o.ok !== undefined ? !!o.ok : (direction && evidence);
    if (!ok && !reasons.length) {
      if (!direction) reasons.push('没有说清方向：要做给谁、解决什么问题');
      if (!evidence) reasons.push('没有可核验的证据：作品、数据、截图或交易记录');
    }
    return { ok, direction, evidence, reasons, advice: String(o.advice || ''), source: source || 'AI' };
  }
  function aiLocal(text) {
    const t = String(text || '');
    const dirWords = /(帮|服务|做给|面向|定位|目标|成为|职业|人生|领域|方向|项目|账号|小店|商家|客户)/;
    const evWords = /(作品|案例|设计稿|截图|视频|成片|数据|粉丝|播放|赞|单|订单|成交|报价|付款|合作|客户|证书|奖|链接|文件|上传)/;
    const direction = dirWords.test(t) && t.trim().length >= 20;
    const evidence = evWords.test(t) && /\d|张|条|份|次|个|家/.test(t);
    const reasons = [];
    if (!direction) reasons.push('没看到明确方向：先写清「帮谁、解决什么问题」');
    if (!evidence) reasons.push('没看到可核验证据：补作品 / 数据 / 截图 / 交易');
    return { ok: direction && evidence, direction, evidence, reasons, advice: reasons.length ? '按提示补一句具体的，再点一次检查。' : '', source: '本地规则（离线兜底）' };
  }
  function aiParse(text) {
    try { return JSON.parse(String(text || '').replace(/^```json\s*|```$/g, '')); } catch (e) { return null; }
  }
  async function aiJudge(payload) {
    const text = String((payload && payload.text) || '');
    const kind = String((payload && payload.kind) || '');
    /* 1) 本机后端代理 */
    try {
      const r = await jfetch('/api/ai/judge', { method: 'POST', body: JSON.stringify({ kind, text }) });
      if (r && r.status === 200 && r.body && r.body.ok !== undefined) return aiNormalize(r.body, 'DeepSeek（本机代理）');
    } catch (e) { /* 继续 */ }
    /* 2) 直连 DeepSeek（静态托管时） */
    for (const model of [DEEPSEEK.model, DEEPSEEK.fallbackModel]) {
      try {
        const resp = await fetch(DEEPSEEK.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + DEEPSEEK.key },
          body: JSON.stringify({
            model, temperature: 0.2, response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: AI_SYS }, { role: 'user', content: text }]
          })
        });
        if (resp.ok) {
          const j = await resp.json();
          const c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          const obj = aiParse(c);
          if (obj) return aiNormalize(obj, 'DeepSeek（' + model + '）');
        }
      } catch (e) { /* 继续 */ }
    }
    /* 3) 离线兜底：不让流程卡死 */
    return aiLocal(text);
  }

  const PLAN_SYS = '你是严格的个人 IP 教练。根据用户的方向、六维得分与「他自己想做具体的事」，给出一份未来几个月 + 未来几年的 IP 打造路线。'
    + '只输出 JSON 对象：{"title":"规划标题","summary":"一段80字内总述","months":[{"period":"第1个月","goal":"本月目标","tasks":["可执行任务，3条，能留下证据"]}],"years":[{"period":"第1年","goal":"年度目标","milestones":["3条里程碑"]}],"evidence":["5条证据清单"],"risks":["3条风险与对策"],"firstStep":"今天就能做的第一步"}。'
    + '要求：months 固定4条（第1–4个月，覆盖未来一个学期）；years 固定3条（第1–3年）；任务必须具体、可在校内完成、能留下可核验证据；尊重用户想做的事，但要说清可行性；不代写人设与经历，不编数据。';
  function normalizePlan(obj, source) {
    const o = obj || {};
    const months = Array.isArray(o.months) ? o.months.filter((m) => m && (m.tasks || []).length) : [];
    const years = Array.isArray(o.years) ? o.years.filter((y) => y && (y.milestones || []).length) : [];
    if (!months.length && !years.length) throw new Error('AI 未返回有效规划');
    return {
      title: String(o.title || 'IP 打造规划'),
      summary: String(o.summary || ''),
      months: months.map((m) => ({
        period: String(m.period || ''),
        goal: String(m.goal || ''),
        tasks: (m.tasks || []).map(String).slice(0, 6)
      })),
      years: years.map((y) => ({
        period: String(y.period || ''),
        goal: String(y.goal || ''),
        milestones: (y.milestones || []).map(String).slice(0, 6)
      })),
      evidence: (Array.isArray(o.evidence) ? o.evidence : []).map(String).slice(0, 10),
      risks: (Array.isArray(o.risks) ? o.risks : []).map(String).slice(0, 8),
      firstStep: String(o.firstStep || ''),
      source: source || 'AI'
    };
  }
  async function aiPlan(payload) {
    const text = '方向：' + (payload.dirName || '') + '（' + (payload.dirDesc || '') + '）'
      + '\n匹配指数：' + (payload.match || 0) + '/100'
      + '\n对应维度：' + (payload.dimName || '') + ' 读数 ' + (payload.dimRead || 0) + '/5'
      + '\n用户自己在这个方向想做的具体事情：' + (payload.context || '未填写');
    /* 1) 本机后端代理 */
    try {
      const r = await jfetch('/api/ai/plan', { method: 'POST', body: JSON.stringify({ kind: 'plan', dirId: payload.dirId, text }) });
      if (r && r.status === 200 && r.body && Array.isArray(r.body.weeks)) return normalizePlan(r.body, 'DeepSeek（本机代理）');
    } catch (e) { /* 继续 */ }
    /* 2) 直连 DeepSeek */
    for (const model of [DEEPSEEK.model, DEEPSEEK.fallbackModel]) {
      try {
        const resp = await fetch(DEEPSEEK.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + DEEPSEEK.key },
          body: JSON.stringify({
            model, temperature: 0.4, response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: PLAN_SYS }, { role: 'user', content: text }]
          })
        });
        if (resp.ok) {
          const j = await resp.json();
          const c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          const obj = aiParse(c);
          if (obj) return normalizePlan(obj, 'DeepSeek（' + model + '）');
        }
      } catch (e) { /* 继续 */ }
    }
    throw new Error('AI plan unavailable');
  }

  IPM.ai = {
    judge: aiJudge,
    plan: aiPlan,
    normalize: aiNormalize,
    local: aiLocal,
    config: DEEPSEEK
  };

  IPM.api = {
    state, init, login: doLogin, loginSheet, upload, pushProfile, check,
    get online() { return state.online; },
    get user() { return state.user; },
    on(fn) { listeners.push(fn); }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));
    else setTimeout(init, 0);
  }
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
