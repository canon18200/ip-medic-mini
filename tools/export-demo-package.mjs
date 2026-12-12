/* ============================================================================
   IP-MEDIC v2 · tools/export-demo-package.mjs
   用示例数据生成一份「复算包」，供第三方/答辩现场直接复算（不需要点界面）。
   用法： node IP-MEDIC/tools/export-demo-package.mjs [输出路径]
   默认输出： IP-MEDIC/.tmp/demo-package.json
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const outPath = process.argv[2] || path.join(APP, '.tmp', 'demo-package.json');

/* 最小 DOM 桩：只为让应用脚本在 Node 里加载 */
class E {
  constructor() { this._h = ''; this.style = {}; this.dataset = {}; this.scrollTop = 0; this.attrs = {}; this.classList = { add() { }, remove() { }, toggle() { }, contains() { return false; } }; }
  set innerHTML(v) { this._h = String(v || ''); } get innerHTML() { return this._h; }
  appendChild(c) { return c; } remove() { } addEventListener() { }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  querySelector() { return null; } querySelectorAll() { return []; } closest() { return null; } focus() { }
}
const els = new Map();
globalThis.document = {
  readyState: 'complete', body: new E(), createElement: () => new E(),
  getElementById: (id) => { if (!els.has(id)) els.set(id, new E()); return els.get(id); },
  querySelector: () => null, querySelectorAll: () => [], addEventListener: () => { }, title: ''
};
globalThis.window = globalThis;
globalThis.location = { hash: '#/overview' };
globalThis.localStorage = { getItem: () => null, setItem: () => { }, removeItem: () => { } };
if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => { };

const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
[...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].split('?')[0]).forEach((rel) => {
  vm.runInThisContext(fs.readFileSync(path.join(APP, rel), 'utf8'), { filename: rel });
});

const IPM = globalThis.IPM;
const state = IPM.store.init('demo');
const pkg = typeof IPM.exports?.indexPackage === 'function'
  ? IPM.exports.indexPackage(state)
  : (() => {
    const c = (state.indexCalc.cases || [])[0];
    return {
      formulaId: 'IDX-1.0', generatedAt: new Date().toISOString(),
      case: { id: c.id, name: c.input.name, input: c.input, result: c.result, frozen: c.frozen },
      ledgerVerify: IPM.ledger.verifyAudit(state), evidenceVerify: IPM.ledger.verifyEvidence(state)
    };
  })();

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(pkg, null, 2), 'utf8');
const v = pkg.case && pkg.case.result && pkg.case.result.values || {};
console.log(`已导出复算包：${outPath}`);
console.log(`  A=${v.A}  B=${v.B}  M=${v.M}  II=${v.II}  判定带=${pkg.case && pkg.case.result && pkg.case.result.band && pkg.case.result.band.label}`);
console.log(`  两条链：证据 ${pkg.evidenceVerify?.ok ? '完整' : '断裂'} / 审计 ${pkg.ledgerVerify?.ok ? '完整' : '断裂'}`);
console.log('复算： node IP-MEDIC/tools/recompute.mjs "' + outPath + '"');
