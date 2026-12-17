/* ============================================================================
   IP-MEDIC v2 · tests/contract.mjs — 界面契约检查（比 smoke 更细）
   校验渲染出来的 HTML 是否「真的能点」：
     1. 每个 data-act 都能在该视图的 actions/inputs/changes 里找到处理函数（或核心动作）
     2. 每个 #/xxx 链接都能解析到已注册视图
     3. 每个出现的原理 ID（P-XX-00）都在原理库里
     4. 每个 [data-live] 都能对应到真实滑块
     5. 不残留 data-stub（占位页）
   用法： node "IP-MEDIC/tests/contract.mjs"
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
const bad = (m) => { fails++; console.log(`${C.red}  ✗ ${m}${C.reset}`); };
const group = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

/* DOM 桩（同 smoke） */
class FakeEl {
  constructor(t) { this.tagName = String(t || 'div').toUpperCase(); this.children = []; this._html = ''; this.style = {}; this.dataset = {}; this.attrs = {}; this.scrollTop = 0; this.classList = { add() { }, remove() { }, toggle() { }, contains() { return false; } }; }
  set innerHTML(v) { this._html = String(v == null ? '' : v); }
  get innerHTML() { return this._html; }
  appendChild(c) { this.children.push(c); return c; }
  remove() { } addEventListener() { } removeEventListener() { }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  querySelector() { return null; } querySelectorAll() { return []; } closest() { return null; } focus() { }
}
const els = new Map();
globalThis.document = {
  readyState: 'complete', body: new FakeEl('body'), createElement: (t) => new FakeEl(t),
  getElementById: (id) => { if (!els.has(id)) els.set(id, new FakeEl('div')); return els.get(id); },
  querySelector: () => null, querySelectorAll: () => [], addEventListener: () => { }, title: ''
};
const ls = new Map();
globalThis.window = globalThis;
globalThis.location = { hash: '#/overview' };
globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => { };

const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
[...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].split('?')[0]).forEach((rel) => {
  try { vm.runInThisContext(fs.readFileSync(path.join(APP, rel), 'utf8'), { filename: rel }); }
  catch (e) { bad('加载失败 ' + rel + '：' + e.message); }
});
const IPM = globalThis.IPM;
/* 测试环境跳过注册门禁；注册流程在 smoke 里单独验证 */
IPM.store.patch((s) => { s.onboarding = { done: true, step: 3 }; });
/* 2026-12-17 登录门：契约遍历全部视图，先通过登录页 */
if (IPM.login && IPM.login.enter) IPM.login.enter();
const state = IPM.store.init('demo');

const CORE_ACTS = new Set(['drawer', 'close-drawer', 'go', 'close-sheet', '__close-sheet', 'toast', '__confirm-ok', '__confirm-cancel']);
const ALT_PARAM = { dim: 'visual' };

group('1. 视图契约');
const paramOf = (id) => ALT_PARAM[id] || '';
const all = Object.keys(IPM.views);
let totalActs = 0, totalLinks = 0;

for (const id of all) {
  const v = IPM.views[id];
  let out = '';
  try { out = v.render(state, paramOf(id)) || ''; }
  catch (e) { bad(`${id} 渲染抛错：${e.message}`); continue; }

  if (out.includes('data-stub="')) { bad(`${id} 仍是占位页（data-stub）`); continue; }

  /* 1a. data-act 必须有处理函数 */
  const acts = [...out.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]);
  const handlers = Object.assign({}, v.actions || {}, v.inputs || {}, v.changes || {});
  const dead = [...new Set(acts)].filter((a) => !CORE_ACTS.has(a) && a !== '' && typeof handlers[a] !== 'function');
  totalActs += acts.length;
  if (dead.length) bad(`${id} 存在无处理器的按钮：${dead.join(', ')}`);

  /* 1b. 内部链接必须可解析（允许注册表别名，如 #/index → index-calc） */
  const links = [...out.matchAll(/href="#\/([^"]*)"/g)].map((m) => m[1].split('/')[0]);
  totalLinks += links.length;
  const badLinks = [...new Set(links)].filter((l) => {
    if (!l) return false;
    if (IPM.resolveView) return IPM.resolveView(l) === 'overview' && l !== 'overview';
    return !IPM.views[l];
  });
  if (badLinks.length) bad(`${id} 存在指向不存在视图的链接：${badLinks.join(', ')}`);

  /* 1c. 原理 ID 必须存在 */
  const prIds = [...new Set([...out.matchAll(/P-[A-Z0-9]{2}-\d{2}/g)].map((m) => m[0]))];
  const missing = prIds.filter((p) => !IPM.data.PRINCIPLES.some((x) => x.id === p));
  if (missing.length) bad(`${id} 引用了不存在的原理：${missing.join(', ')}`);

  /* 1d. data-live 必须是六维滑块，或视图声明了 live 处理函数 */
  const lives = [...new Set([...out.matchAll(/data-live="([^"]+)"/g)].map((m) => m[1]))];
  const badLive = lives.filter((lv) => {
    if (v.live && typeof v.live[lv] === 'function') return false;
    const [dim, key] = lv.split('.');
    const ds = state.sixdim && state.sixdim[dim];
    return !(ds && ds.sliders && key in ds.sliders);
  });
  if (badLive.length) bad(`${id} 存在悬空的 data-live：${badLive.join(', ')}（需在 registerView 里声明 live 处理函数）`);

  if (!dead.length && !badLinks.length && !missing.length && !badLive.length) ok(`${id} 契约通过（${acts.length} 个动作 / ${links.length} 个链接）`);
}

group('2. 汇总');
console.log(`  视图 ${all.length} 个 · 渲染出 ${totalActs} 个可点动作 · ${totalLinks} 个内部链接 · 原理库 ${IPM.data.PRINCIPLES.length} 条`);
console.log(`\n${C.bold}结果：${fails ? C.red + 'FAIL' : C.green + 'PASS'}${C.reset}  ${fails} 个契约问题`);
process.exit(fails ? 1 : 0);
