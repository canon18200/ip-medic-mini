/* ============================================================================
   IP-MEDIC v2 · tools/recompute.mjs — 第三方独立复算器（验收第一件事）
   独立实现：不复用 App 任何代码，只读导出包里的原始输入，按 IDX-1.0 口径重算，
   与申报值逐项比对（相对误差 ≤ 1e-9），并校验冻结哈希、证据要求与哈希链结论。

   用法：
     node tools/recompute.mjs <导出包.json>
     node tools/recompute.mjs <导出包.json> --json   # 机器可读输出
   退出码：0 = PASS（可复算）；1 = FAIL（不可复算）
   ========================================================================== */
import fs from 'node:fs';
import crypto from 'node:crypto';

const TOL = 1e-9;
const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--'));
const asJson = argv.includes('--json');
if (!file) {
  console.error('用法：node tools/recompute.mjs <导出包.json> [--json]');
  process.exit(2);
}

/* ---------------------------------------------------------------- 独立工具 */
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
function canonJson(v) {          // 与 App 端规范化 JSON 等价的独立实现
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonJson).join(',') + ']';
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonJson(v[k])).join(',') + '}';
}
const sum = (arr, f) => arr.reduce((a, x) => a + (f ? f(x) : x), 0);
function median(arr) {
  const a = arr.map(Number).filter(Number.isFinite).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const close = (a, b) => {
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return false;
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= TOL * scale;
};
const fmt = (v, d = 6) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d).replace(/\.?0+$/, '') : String(v));

/* ---------------------------------------------------------------- 读包 */
let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.error('无法读取导出包：', e.message);
  process.exit(1);
}
const c = pkg.case || pkg;
const input = c.input || {};
const declared = (c.result && c.result.values) || {};

const rows = [];
const fail = [];
const warn = [];
const add = (name, ok, expected, actual, note) => {
  rows.push({ name, ok, expected, actual, note: note || '' });
  if (!ok) fail.push({ name, expected, actual, note: note || '' });
};

/* ---------------------------------------------------------------- 口径检查 */
add('公式版本 formulaId', (pkg.formulaId || (c.result && c.result.formulaId)) === 'IDX-1.0',
  'IDX-1.0', pkg.formulaId || (c.result && c.result.formulaId) || '(缺失)', '只认 IDX-1.0 口径');

const A = Number(input.price);
const samples = Array.isArray(input.samples) ? input.samples : [];
const materials = Array.isArray(input.materials) ? input.materials : [];
const aiCost = Number(input.aiCost) || 0;
const humanCost = Number(input.humanCost) || 0;
const otherCost = Number(input.otherCost) || 0;

/* B：手动基准价优先，否则取样本中位数 */
const samplePrices = samples.map((s) => Number(s.price)).filter((x) => Number.isFinite(x) && x > 0);
const B = Number(input.benchmark) > 0 ? Number(input.benchmark) : median(samplePrices);
const BSource = Number(input.benchmark) > 0 ? 'manual' : 'median(samples)';

/* M：只累加 counted !== false 的类目；医美一律不计入（注意「非医美」不算医美） */
const isMed = (m) => m.cat === 'med' || (/医美/.test(String(m.label || '')) && !/非医美/.test(String(m.label || '')));
const counted = materials.filter((m) => m.counted !== false && !isMed(m));
const illegal = materials.filter((m) => m.counted !== false && isMed(m));
const M = sum(counted, (m) => Number(m.amount) || 0);
const P = A - B;
const II = M > 0 ? P / M : null;
const materialRatio = A > 0 ? M / A : null;
const totalInput = M + aiCost + humanCost + otherCost;
const aiCostRatio = A > 0 ? aiCost / A : null;

add('成交价 A', close(A, declared.A), declared.A, A, '输入原值');
add('对标基准价 B', close(B, declared.B), declared.B, B, `来源 ${BSource}，样本 ${samplePrices.length} 条`);
add('样本条数 ≥3', samplePrices.length >= 3, '≥3', samplePrices.length, '不足 3 条不得判定');
add('真材料投入 M', close(M, declared.M), declared.M, M, `计入 ${counted.length} 类，剔除 ${materials.length - counted.length} 类`);
add('医美未计入', illegal.length === 0, '0 笔医美计入', illegal.length + ' 笔', 'P-L5-03 / P-ID-04');
add('IP 溢价 P = A − B', close(P, declared.P), declared.P, P, '');
add('白痴指数 II = P ÷ M', close(II, declared.II), declared.II, II, '核心口径');
add('材料占比 M ÷ A', close(materialRatio, declared.materialRatio), declared.materialRatio, materialRatio, '');
add('总投入 M+AIC+人力+其他', close(totalInput, declared.totalInput), declared.totalInput, totalInput, '');
add('生成成本占比 AIC ÷ A', close(aiCostRatio, declared.aiCostRatio), declared.aiCostRatio, aiCostRatio, '');

/* 判定带：按 II 复算 */
const band = II == null ? 'invalid'
  : II < 1 ? 'red' : II < 1.8 ? 'amberLow' : II <= 4.5 ? 'green' : 'amberHigh';
const declaredBand = (c.result && c.result.band && c.result.band.code) || '绿';
const bandMap = { red: 'red', amberLow: 'amber', green: 'green', amberHigh: 'amber', insufficient: 'amber', blocked: 'red', invalid: 'red' };
const declaredCode = bandMap[declaredBand] || declaredBand;
add('判定带', !declaredCode || declaredCode === bandMap[band] || declaredBand === band, declaredCode, bandMap[band], `按 II=${fmt(II, 4)} 复算`);

/* 材料凭证：counted 且金额>0 必须有 evidenceId */
const missingProof = counted.filter((m) => Number(m.amount) > 0 && !m.evidenceId);
add('真材料均有凭证', missingProof.length === 0, '0 笔缺凭证', missingProof.length + ' 笔', 'P-ID-04');

/* 冻结哈希：sha256(canon(input)) 必须等于冻结记录 */
if (c.frozen && c.frozen.hash) {
  const h = sha256(canonJson(input));
  add('冻结哈希一致', h === c.frozen.hash, c.frozen.hash.slice(0, 16) + '…', h.slice(0, 16) + '…', '冻结后改输入即失效');
  if (c.frozen.formulaId && c.frozen.formulaId !== 'IDX-1.0') warn.push('冻结记录的 formulaId 与 IDX-1.0 不一致');
} else {
  warn.push('导出包未附冻结记录（建议在「冻结计算」后导出，否则无法证明口径未被事后修改）');
}

/* 哈希链结论（若导出包附带校验结果） */
if (pkg.ledgerVerify) add('审计链完整', pkg.ledgerVerify.ok === true, true, pkg.ledgerVerify.ok, `共 ${pkg.ledgerVerify.count} 条`);
if (pkg.evidenceVerify) add('证据链完整', pkg.evidenceVerify.ok === true, true, pkg.evidenceVerify.ok, `共 ${pkg.evidenceVerify.count} 条`);

/* ---------------------------------------------------------------- 输出 */
const pass = fail.length === 0;
if (asJson) {
  console.log(JSON.stringify({ pass, file, formulaId: pkg.formulaId || 'IDX-1.0', recomputed: { A, B, P, M, II, materialRatio, totalInput, band }, rows, fail, warn }, null, 2));
} else {
  console.log('');
  console.log('IP-MEDIC · 第三方独立复算报告');
  console.log('─'.repeat(76));
  console.log(`导出包：${file}`);
  console.log(`公式版本：${pkg.formulaId || (c.result && c.result.formulaId) || '(缺失)'}    复算时间：${new Date().toISOString()}`);
  console.log('─'.repeat(76));
  const pad = (s, n) => (String(s) + ' '.repeat(n)).slice(0, n);
  console.log(pad('检查项', 30) + pad('申报值', 14) + pad('复算值', 14) + '结果');
  rows.forEach((r) => {
    console.log(pad(r.name, 30) + pad(fmt(r.expected, 4), 14) + pad(fmt(r.actual, 4), 14) + (r.ok ? '✓' : '✗') + (r.note ? '  ' + r.note : ''));
  });
  console.log('─'.repeat(76));
  console.log(`复算结论：A=${fmt(A, 2)}  B=${fmt(B, 2)}  P=${fmt(P, 2)}  M=${fmt(M, 2)}  →  II = ${fmt(II, 6)}（${band}）`);
  if (warn.length) { console.log('提示：'); warn.forEach((w) => console.log('  · ' + w)); }
  if (!pass) {
    console.log(`\nFAIL · ${fail.length} 项不一致：`);
    fail.forEach((f) => console.log(`  ✗ ${f.name}：申报 ${fmt(f.expected, 6)} / 复算 ${fmt(f.actual, 6)}`));
    console.log('\n结论：该指数不可被第三方复算，不得作为结论使用（P-ID-05）。');
  } else {
    console.log(`\nPASS · 全部 ${rows.length} 项一致（相对误差 ≤ ${TOL}）`);
    console.log('结论：该指数可被第三方按同一口径复算，可作为结论使用（P-ID-05）。');
  }
  console.log('');
}
process.exit(pass ? 0 : 1);
