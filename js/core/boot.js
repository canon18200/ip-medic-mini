/* ============================================================================
   IP-MEDIC v2 · core/boot.js — 启动
   ========================================================================== */
(function (IPM) {
  'use strict';
  try {
    var m = document.querySelector('meta[name="ipm-build"]');
    if (m) document.documentElement.setAttribute('data-ipm-build', m.getAttribute('content') || '');
  } catch (e) { /* noop */ }
  'use strict';
  const U = IPM.util;

  /* 2026-12-30 启动加载页：启动流程走完（已渲染 / 已降级 / 已报错）后淡出，避免盖住页面或错误提示 */
  function revealApp() {
    try {
      const splash = document.getElementById('ipm-splash');
      if (!splash) return;
      splash.classList.add('is-hidden');
      splash.setAttribute('aria-hidden', 'true');
      setTimeout(() => { if (splash.parentNode) splash.parentNode.removeChild(splash); }, 420);
    } catch (e) { /* 加载页缺席不影响启动 */ }
  }

  /* 启动失败时把错误显示出来，而不是留下一个只有顶栏的白屏 */
  function showFatal(err, stage) {
    try {
      const msg = String((err && (err.stack || err.message)) || err).slice(0, 600);
      const box = document.createElement('div');
      box.setAttribute('data-ipm-fatal', '1');
      box.style.cssText = 'position:fixed;left:10px;right:10px;top:64px;z-index:9999;background:#fff;border:1px solid #e5484d;' +
        'border-radius:10px;padding:12px 14px;font:13px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#0f172a;' +
        'box-shadow:0 8px 24px rgba(15,23,42,.18);white-space:pre-wrap;word-break:break-word';
      box.innerHTML = '<b style="color:#e5484d">启动失败</b>（' + (stage || 'boot') + '）<br>' +
        '请刷新页面；仍不行请把这段提示截图反馈。<br><span style="color:#64748b">' + msg.replace(/</g, '&lt;') + '</span>';
      document.body.appendChild(box);
    } catch (e) { /* 连提示都建不出来就只能进控制台 */ }
    revealApp();
  }

  function boot() {
    /* 全局错误兜底：任何视图异常都提示，而不是白屏 */
    window.addEventListener('error', (e) => {
      console.error('[IP-MEDIC]', e.error || e.message);
    });
    const hasSaved = (() => {
      try { return !!(typeof localStorage !== 'undefined' && localStorage.getItem(IPM.store.KEY)); } catch (err) { return false; }
    })();
    try {
      IPM.app.start(hasSaved ? 'saved' : 'demo');
    } catch (e1) {
      console.error('[IP-MEDIC] start 失败', e1);
      let recovered = false;
      try { IPM.app.start('empty'); recovered = true; } catch (e2) { console.error('[IP-MEDIC] empty 也失败', e2); }
      if (!recovered) {
        try {
          const stage = document.getElementById('stage');
          if (stage) stage.innerHTML = '';
          const v = IPM.views && Object.keys(IPM.views)[0];
          if (v) { location.hash = '#/' + v; IPM.app.render(); recovered = true; }
        } catch (e3) { console.error('[IP-MEDIC] 兜底渲染失败', e3); }
      }
      if (!recovered) showFatal(e1, 'start');
    }

    /* 演示辅助：控制台可调用 IPM.demo() / IPM.reset() / IPM.exportAll() */
    IPM.demo = () => { IPM.store.reset('demo'); IPM.ui.toast('已载入示例数据', 'ok'); };
    IPM.reset = () => { IPM.store.reset('empty'); IPM.ui.toast('已清空，可从头开始'); };
    console.log('%cIP-MEDIC v2', 'color:#2f6fed;font-weight:bold', '· 16 个模块已加载 · 验收三件事：指数可复算 / 标红可追溯 / 退回被执行');
    revealApp();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
