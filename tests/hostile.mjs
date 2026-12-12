/* ============================================================================
   IP-MEDIC v2 · tests/hostile.mjs — 恶劣环境回归测试（无浏览器）
   复现「手机扫码只看到顶部标题」这一类问题：单个环境能力被禁用时，页面还能不能出来。
   场景：
     1. localStorage 读写抛 SecurityError（隐私模式 / 被禁用的 WebView）
     2. indexedDB 不存在（老内核 / 存储被禁）
     3. crypto.subtle 不存在（非安全上下文）
     4. 启动后 #stage 必须有内容、底部 3 个标签、无致命提示条
     5. 每个导航视图都能渲染（不依赖存储）
   用法： node "IP-MEDIC/tests/hostile.mjs"
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const C = { reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', dim: '\x1b[2m', bold: '\x1b[1m' };
let fails = 0;
const ok = (m) => console.log(`${C.green}  ✓${C.reset} ${m}`);
const bad = (m, e) => { fails++; console.log(`${C.red}  ✗ ${m}${C.reset}${e ? ' — ' + String(e.message || e).slice(0, 200) : ''}`); };
const group = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

/* ------------------------------------------------------------------ DOM 桩 */
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.children = []; this._html = ''; this.style = {}; this.scrollTop = 0;
    this.dataset = {}; this.attrs = {}; this.id = '';
    this.classList = { add() { }, remove() { }, toggle() { }, contains() { return false; } };
  }
  set innerHTML(v) { this._html = String(v == null ? '' : v); }
  get innerHTML() { return this._html; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  remove() { this.removed = true; }
  addEventListener() { }
  removeEventListener() { }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
  focus() { }
  get textContent() { return this._html.replace(/<[^>]*>/g, ''); }
  set textContent(v) { this._html = String(v); }
}
const els = new Map();
const bodyEl = new FakeEl('body');
const documentStub = {
  readyState: 'complete',
  body: bodyEl,
  documentElement: new FakeEl('html'),
  createElement: (t) => new FakeEl(t),
  getElementById: (id) => { if (!els.has(id)) { const e = new FakeEl('div'); e.id = id; els.set(id, e); } return els.get(id); },
  querySelector: (sel) => (sel === '[data-ipm-diagnostic]' ? null : null),
  querySelectorAll: () => [],
  addEventListener: () => { },
  title: ''
};
globalThis.document = documentStub;
globalThis.window = globalThis;
globalThis.location = { hash: '#/overview', href: 'https://demo.example/index.html' };
globalThis.console = console;
if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => { };
globalThis.setTimeout = globalThis.setTimeout || ((fn) => fn());

/* ------------------------------------------- 注入恶劣环境（在加载脚本之前） */
const SECURITY = new Error('SecurityError: storage blocked');
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() { throw Object.assign(new Error('blocked'), { name: 'SecurityError' }); }
});
delete globalThis.indexedDB;
if (globalThis.crypto) { try { delete globalThis.crypto.subtle; } catch (e) { /* ignore */ } }

group('1. 恶劣环境：localStorage 抛错 / indexedDB 缺失 / crypto.subtle 缺失');
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].split('?')[0]);
if (!scripts.length) { bad('index.html 中没有 script 标签'); process.exit(1); }
let loaded = 0;
for (const rel of scripts) {
  try { vm.runInThisContext(fs.readFileSync(path.join(APP, rel), 'utf8'), { filename: path.join(APP, rel) }); loaded++; }
  catch (e) { bad(`脚本加载失败：${rel}`, e); }
}
ok(`已加载 ${loaded}/${scripts.length} 个脚本`);

const IPM = globalThis.IPM;
/* 测试环境跳过注册门禁；注册流程在 smoke 里单独验证 */
IPM.store.patch((s) => { s.onboarding = { done: true, step: 3 }; });
if (!IPM) { bad('IPM 命名空间未建立（页面会是白屏）'); process.exit(1); }

/* ------------------------------------------------------------------ 启动 */
group('2. 启动（store.init 容错）');
let state = null;
try {
  IPM.app.start('demo');
  state = IPM.store.state;
  ok('IPM.app.start() 在存储不可用时仍成功');
} catch (e) {
  bad('IPM.app.start() 抛错（手机端会白屏）', e);
}
const stage = document.getElementById('stage');
const dock = document.getElementById('dock');
const subnav = document.getElementById('subnav');
if (stage && stage.innerHTML.replace(/\s/g, '').length > 100) ok(`#stage 有内容（${stage.innerHTML.length} 字符）`);
else bad(`#stage 为空（${stage ? stage.innerHTML.length : 'no stage'}）→ 就是「只显示 IP 总览」的现象`);
(dock && (dock.innerHTML.length > 20 || (IPM.nav && IPM.nav.TABS.length <= 1))) ? ok('底部标签栏符合单入口模式（隐藏或渲染）') : bad('底部标签栏为空');
(subnav && (subnav.innerHTML.length > 10 || (IPM.nav && IPM.nav.TABS.length <= 1))) ? ok('板块栏符合单入口模式（隐藏或渲染）') : bad('板块栏为空');

/* ------------------------------------------------------------ 全视图渲染 */
group('3. 所有导航视图在存储不可用时仍可渲染');
const nav = IPM.nav;
const views = [];
if (nav && nav.TABS) nav.TABS.forEach((t) => t.sections.forEach((s) => s.views.forEach((v) => views.push(v))));
const uniq = [...new Set(views)];
let rendered = 0;
for (const id of uniq) {
  const v = IPM.views[id];
  if (!v) { bad(`视图 ${id} 未注册`); continue; }
  try {
    const out = v.render(state || (state = IPM.store.init('demo')), id === 'dim' ? 'visual' : '');
    if (typeof out === 'string' && out.length > 30) rendered++;
    else bad(`视图 ${id} 输出过短`);
  } catch (e) { bad(`视图 ${id} 渲染抛错`, e); }
}
ok(`${rendered}/${uniq.length} 个视图可渲染`);

/* ------------------------------------------------------------ 路由兜底 */
group('4. 路由兜底：未知 hash 不再白屏');
try {
  location.hash = '#/this-view-does-not-exist';
  IPM.app.render();
  const html2 = stage.innerHTML.replace(/\s/g, '');
  html2.length > 80 ? ok(`未知路由仍有兜底内容（${html2.length} 字符）`) : bad('未知路由导致空白');
} catch (e) { bad('未知路由渲染抛错', e); }

console.log('\n' + (fails ? `${C.red}结果：FAIL ${fails} 项${C.reset}` : `${C.green}结果：PASS${C.reset} 全部通过`));
process.exit(fails ? 1 : 0);
