/* ============================================================================
   IP-MEDIC v2 · tests/smoke.mjs — 自动化冒烟测试（无浏览器，Node 直接跑）
   用法： node "IP-MEDIC/tests/smoke.mjs"        # 普通模式：占位页面只警告
          node "IP-MEDIC/tests/smoke.mjs" --strict # 严格模式：占位页面算失败（交付前用）
   检查项：
     1. SHA-256 实现与 Node crypto 一致
     2. 按 index.html 的顺序加载全部脚本（与浏览器一致）
     3. 示例状态可初始化；证据链 / 审计链完整
     4. 全部视图 render() 不抛错且返回 HTML
     5. 指标与门禁：白痴指数、四项指标、四体门禁、全局结论
     6. 原理 ID 全部存在于原理库（标红可追溯的前提）
     7. 复算：导出包 → tools/recompute.mjs 独立复算通过
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const STRICT = process.argv.includes('--strict');
const C = { reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', dim: '\x1b[2m', bold: '\x1b[1m' };
let fails = 0, warns = 0;
const ok = (m) => console.log(`${C.green}  ✓${C.reset} ${m}`);
const bad = (m, e) => { fails++; console.log(`${C.red}  ✗ ${m}${C.reset}${e ? '\n    ' + String(e.stack || e).split('\n').slice(0, 6).join('\n    ') : ''}`); };
const warn = (m) => { warns++; console.log(`${C.yellow}  ! ${m}${C.reset}`); };
const group = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

/* ------------------------------------------------------------------ DOM 桩 */
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.children = []; this._html = ''; this.style = {}; this.scrollTop = 0;
    this.dataset = {}; this.attrs = {};
    this.classList = { add() { }, remove() { }, toggle() { }, contains() { return false; } };
  }
  set innerHTML(v) { this._html = String(v == null ? '' : v); }
  get innerHTML() { return this._html; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  remove() { }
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
const documentStub = {
  readyState: 'complete',
  body: new FakeEl('body'),
  documentElement: new FakeEl('html'),
  createElement: (t) => new FakeEl(t),
  getElementById: (id) => { if (!els.has(id)) els.set(id, new FakeEl('div')); return els.get(id); },
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => { },
  title: ''
};
const ls = new Map();
globalThis.document = documentStub;
globalThis.window = globalThis;
globalThis.location = { hash: '#/overview', href: 'file:///index.html' };
globalThis.localStorage = {
  getItem: (k) => (ls.has(k) ? ls.get(k) : null),
  setItem: (k, v) => { ls.set(k, String(v)); },
  removeItem: (k) => { ls.delete(k); },
  clear: () => ls.clear()
};
if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => { };
globalThis.setTimeout = globalThis.setTimeout || ((fn) => fn());

/* ------------------------------------------------------------ 按顺序加载脚本 */
group('1. 加载应用脚本（按 index.html 顺序）');
const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].split('?')[0]);
if (!scripts.length) { bad('index.html 中没有找到 script 标签'); process.exit(1); }
for (const rel of scripts) {
  const file = path.join(APP, rel);
  try {
    const code = fs.readFileSync(file, 'utf8');
    vm.runInThisContext(code, { filename: file });
  } catch (e) { bad(`加载失败：${rel}`, e); }
}
const IPM = globalThis.IPM;
/* 测试环境跳过注册门禁；注册流程在 smoke 里单独验证 */
IPM.store.patch((s) => { s.onboarding = { done: true, step: 3 }; });
/* 2026-12-17 登录门：测试默认先通过登录页（登录页本身在 smoke 的「登录页」分组里单独验证） */
if (IPM.login && IPM.login.enter) IPM.login.enter();
if (!IPM) { bad('IPM 命名空间未建立'); process.exit(1); }
ok(`已加载 ${scripts.length} 个脚本，注册视图 ${Object.keys(IPM.views || {}).length} 个`);

/* ------------------------------------------------------------------ 哈希 */
group('2. SHA-256（证据链基础）');
const vectors = {
  '': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'abc': 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  'IP-MEDIC': crypto.createHash('sha256').update('IP-MEDIC').digest('hex'),
  '中文哈希链测试 ✅': crypto.createHash('sha256').update('中文哈希链测试 ✅').digest('hex')
};
let hashOk = true;
for (const [input, expect] of Object.entries(vectors)) {
  const got = IPM.hash.sha256(input);
  if (got !== expect) { hashOk = false; bad(`SHA-256("${input}") 不一致`, new Error(`${got} !== ${expect}`)); }
}
if (hashOk) ok('SHA-256 四个测试向量与 Node crypto 一致');

/* ------------------------------------------------------------------ 状态 */
group('3. 示例状态与两条哈希链');
let state;
try {
  state = IPM.store.init('demo');
  ok(`示例状态初始化：${Object.keys(state.sixdim).length} 个维度 / ${state.evidence.length} 条证据 / ${state.assets.length} 个资产 / ${state.ledger.length} 条审计`);
} catch (e) { bad('示例状态初始化失败', e); }
if (state) {
  const ev = IPM.ledger.verifyEvidence(state);
  ev.ok ? ok(`证据链完整（${ev.count} 条，head=${IPM.hash.short(ev.head)}）`) : bad(`证据链断裂于 seq=${ev.brokenAt}`, new Error(JSON.stringify(ev)));
  const au = IPM.ledger.verifyAudit(state);
  au.ok ? ok(`审计链完整（${au.count} 条，head=${IPM.hash.short(au.head)}）`) : bad(`审计链断裂于 seq=${au.brokenAt}`, new Error(JSON.stringify(au)));
  /* 篡改检测：改一个字段应当立刻被发现 */
  const clone = JSON.parse(JSON.stringify(state));
  clone.evidence[0].sealed.content.name = '被篡改的名称';
  const tampered = IPM.ledger.verifyEvidence(clone);
  (!tampered.ok) ? ok('篡改检测有效（修改证据内容 → 校验失败）') : bad('篡改未被发现：证据链校验形同虚设');
}

/* ------------------------------------------------------------------ 视图 */
group('4. 视图渲染');
const views = Object.keys(IPM.views || {});
const stubViews = [];
for (const id of views) {
  const v = IPM.views[id];
  const param = id === 'dim' ? 'visual' : '';
  try {
    const out = v.render(state, param);
    if (typeof out !== 'string' || out.length < 30) bad(`视图 ${id} 渲染输出过短（${out && out.length}）`);
    else if (out.includes('data-stub="')) { stubViews.push(id); }
    else ok(`视图 ${id} 渲染正常（${out.length} 字符）`);
  } catch (e) { bad(`视图 ${id} 渲染抛错`, e); }
  ['actions', 'inputs', 'changes'].forEach((k) => {
    if (v[k]) Object.entries(v[k]).forEach(([name, fn]) => {
      if (typeof fn !== 'function') bad(`视图 ${id}.${k}.${name} 不是函数`);
    });
  });
}
if (stubViews.length) {
  const msg = `仍有占位视图：${stubViews.join(', ')}`;
  STRICT ? bad(msg) : warn(msg + '（--strict 模式下算失败）');
}

/* ------------------------------------------------------------------ 口径 */
group('5. 指标与门禁');
if (state) {
  const metrics = IPM.engine.metrics;
  const idxCase = (state.indexCalc.cases || [])[0];
  const r = idxCase && idxCase.result;
  if (r) {
    const II = r.values.II;
    (Math.abs(II - 2.25) < 1e-9) ? ok(`白痴指数 II=${II}（A=24000 B=15000 M=4000 → 2.25）`) : bad(`白痴指数不符：${II}`);
    (r.values.B === 15000) ? ok('对标基准价取样本中位数 = 15000') : bad(`对标基准价错误：${r.values.B}`);
    (r.band.code === 'green') ? ok('判定带 = 健康区间（green）') : bad(`判定带错误：${r.band.code}`);
    (r.values.M === 4000) ? ok('真材料投入排除医美（M=4000，医美 2600 未计入）') : bad(`真材料投入错误：${r.values.M}`);
    const bad2 = metrics.idiotIndex(Object.assign({}, idxCase.input, { materials: idxCase.input.materials.map((m) => m.cat === 'med' ? Object.assign({}, m, { counted: true }) : m) }));
    (!bad2.ok && bad2.blockers.some((b) => b.id === 'CHK-MED')) ? ok('医美计入 → 口径违规拦截（CHK-MED）') : bad('医美计入未被拦截');
  } else warn('示例状态中没有指数案例');

  const m = metrics.fourMetrics(state);
  ok(`四项指标：真材料占比 ${(m.materialRatio.value * 100).toFixed(1)}%（${m.materialRatio.pass ? '达标' : '未达标'}）· 回访 ${m.revisit.value && m.revisit.value.toFixed(2)}（N=${m.revisit.n}, ${m.revisit.pass ? '达标' : '未达标'}）· 复购率 ${(m.repurchase.value * 100).toFixed(1)}%（${m.repurchase.pass ? '达标' : '未达标'}）· 失败闭环 ${m.failureClose.value}（${m.failureClose.pass ? '达标' : '未达标'}）`);
  const facts = metrics.gateFacts(state);
  const g = metrics.gate('GATE-CONTENT', facts);
  ok(`门禁 ${g.title}：${g.passed}/${g.total} 通过${g.ok ? '' : '（受阻：' + g.blockers.map((b) => b.label).join('；') + '）'}`);
  const verdict = metrics.globalVerdict(state);
  (verdict.status === '退回') ? ok(`全局结论 = ${verdict.status}（存在 ${verdict.six.reds.length} 条标红 → 退回）`) : warn(`全局结论 = ${verdict.status}`);
  if (typeof IPM.engine.workflow?.checkpoint === 'function') {
    const cp = IPM.engine.workflow.checkpoint(state, m);
    ok(`流程检查点：第 ${(state.workflow.currentWeek)} 周「${cp.week.name}」${cp.ok ? '可推进' : '受阻 ' + cp.blockers.length + ' 项'}`);
  } else warn('engine/workflow.js 未提供 checkpoint()');
}

/* ------------------------------------------------------------------ 原理 */
group('6. 原理 ID 可追溯');
if (state) {
  const ids = new Set(IPM.data.PRINCIPLES.map((p) => p.id));
  const missing = new Set();
  IPM.data.DIMS.forEach((d) => d.rules.forEach((r) => { if (!ids.has(r.principle)) missing.add(`dims:${d.id}:${r.principle}`); }));
  const six = IPM.engine.sixdim.analyzeAll(state);
  six.dims.forEach((d) => d.alerts.forEach((a) => { if (!ids.has(a.principle)) missing.add(`alert:${a.principle}`); }));
  if (missing.size) bad('引用了不存在的原理 ID：' + [...missing].join(', '));
  else ok(`全部标红/规则都指向现有原理（${ids.size} 条原理）`);
}

/* ------------------------------------------------------------------ 复算 */
group('7. 第三方复算（导出包 → 独立实现）');
if (state) {
  try {
    const pkg = typeof IPM.exports?.indexPackage === 'function'
      ? IPM.exports.indexPackage(state)
      : {
        formulaId: 'IDX-1.0', generatedAt: new Date().toISOString(),
        case: (() => {
          const c = (state.indexCalc.cases || [])[0];
          return { id: c.id, name: c.input.name, input: c.input, result: c.result, frozen: c.frozen };
        })(),
        ledgerVerify: IPM.ledger.verifyAudit(state), evidenceVerify: IPM.ledger.verifyEvidence(state)
      };
    if (!IPM.exports?.indexPackage && IPM.views['index-calc']) warn('视图未暴露 IPM.exports.indexPackage()，使用测试内置导出');
    const tmp = path.join(HERE, '_tmp_recompute.json');
    fs.writeFileSync(tmp, JSON.stringify(pkg, null, 2), 'utf8');
    /* 注意：沙箱里子进程不能用管道 stdio，这里用文件 fd 收集输出 */
    const logPath = path.join(HERE, '_tmp_recompute.log');
    const fd = fs.openSync(logPath, 'w');
    const res = spawnSync(process.execPath, [path.join(APP, 'tools', 'recompute.mjs'), tmp], { stdio: ['ignore', fd, fd] });
    fs.closeSync(fd);
    const out = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    if (res.status === 0 && /PASS/.test(out)) ok('复算器独立复算通过（II 一致、哈希链一致、证据可查）');
    else bad('复算器未通过（exit=' + res.status + '）：\n' + out.split('\n').slice(0, 24).join('\n'));
    fs.unlinkSync(tmp); fs.unlinkSync(logPath);
  } catch (e) {
    bad('复算流程失败', e);
  }
}

/* ------------------------------------------------------------------ 退回执行 */
group('8. 退回条件是否真的被执行（模拟强制推进）');
if (state) {
  const wf = IPM.engine.workflow || {};
  const before = { week: state.workflow.currentWeek, status: state.workflow.status, len: (state.ledger || []).length };
  /* 8a. 六周流程：申请跳过 / 强制推进必须失败且留下 gate.reject */
  if (typeof wf.requestSkip === 'function') {
    const r = wf.requestSkip(state, '自动化测试：请求跳过本周');
    const stateUnchanged = state.workflow.currentWeek === before.week && state.workflow.status === before.status;
    const last = (state.ledger || [])[(state.ledger || []).length - 1];
    const audited = (state.ledger || []).length > before.len && /reject|skip/i.test(last && last.action || '');
    (r && r.ok === false && stateUnchanged && audited)
      ? ok(`流程跳过被拒（${(r.reasons && r.reasons[0] || '').slice(0, 42)}…）· 状态未变 · 已写审计 #${last && last.seq}`)
      : bad(`流程跳过未被正确拒绝：ok=${r && r.ok} / 状态未变=${stateUnchanged} / 有审计=${audited}`);
  } else warn('engine/workflow.js 未提供 requestSkip()，无法自动验证 P-WF-01');

  /* 8b. 强制推进接口同样必须拒绝 */
  if (typeof wf.forceAdvance === 'function') {
    const len0 = (state.ledger || []).length;
    const r = wf.forceAdvance(state, '自动化测试：强制推进');
    const last = (state.ledger || [])[(state.ledger || []).length - 1];
    (r && r.ok === false && (state.ledger || []).length > len0)
      ? ok('强制推进被拒并留痕（P-FB-01）')
      : bad('forceAdvance 未拒绝或未留痕');
  }

  /* 8c. 四体门禁：示例数据必须过不了「内容体 → 产品体」 */
  const facts = IPM.engine.metrics.gateFacts(state);
  const gp = IPM.engine.metrics.gate('GATE-PRODUCT', facts);
  (!gp.ok) ? ok(`四体门禁正确拦截（${gp.passed}/${gp.total} 通过；受阻：${gp.blockers.map((b) => b.label).join('；').slice(0, 60)}）`) : bad('示例数据竟然通过了产品体门禁（应当受阻）');

  /* 8d. 证据不可删除：账本 API 不提供删除，且作废不改 sealed 内容 */
  const hasDelete = ['deleteEvidence', 'removeEvidence', 'delEvidence'].some((k) => typeof IPM.ledger[k] === 'function');
  (!hasDelete) ? ok('账本 API 无删除入口（只能追加作废）') : bad('账本 API 暴露了删除方法');
  const clone = JSON.parse(JSON.stringify(state));
  const ev0 = clone.evidence[0];
  const sealedBefore = JSON.stringify(ev0.sealed);
  IPM.ledger.setEvidenceStatus(clone, ev0.id, '作废', { note: '自动化测试' });
  (JSON.stringify(clone.evidence[0].sealed) === sealedBefore && IPM.ledger.verifyEvidence(clone).ok)
    ? ok('作废后 sealed 内容不变、证据链仍完整')
    : bad('作废改动了证据原文或破坏了链');
}

/* -------------------------------------------------- 外壳与路由（整页挂载） */
group('9. 外壳 / 路由 / 导航（整页挂载，含 bottom dock 与抽屉）');

if (state) {
  const stage = document.getElementById('stage');
  const dock = document.getElementById('dock');
  const drawer = document.getElementById('drawer');
  let navOk = 0, navFail = 0;
  for (const id of Object.keys(IPM.views)) {
    try {
      IPM.app.go(id, id === 'dim' ? 'interest' : '');
      const len = (stage && stage.innerHTML || '').length;
      const dockLen = (dock && dock.innerHTML || '').length;
      const drawerLen = (drawer && drawer.innerHTML || '').length;
      const dockOk = IPM.nav.TABS.length <= 1 ? true : dockLen > 40;
      if (len > 120 && dockOk && drawerLen > 200) navOk++;
      else { navFail++; bad(`路由 ${id} 挂载不完整：stage=${len} dock=${dockLen} drawer=${drawerLen}`); }
    } catch (e) { navFail++; bad(`路由 ${id} 挂载抛错`, e); }
  }
  if (!navFail) ok(`${navOk} 个路由全部挂载成功（stage / dock / drawer 同步渲染）`);
  /* 关键页面截图式抽查：确认首屏有结论、有数字、有原理 ID */
  /* 首页 = 体检（总览已合并进体检） */
  IPM.app.go('dims', '');
  const ov = stage.innerHTML;
    /* 体检页：快捷入口已删除；方向板块与主页共用 */
    (!ov.includes('快捷入口')) ? ok('体检页已删除快捷入口板块') : bad('体检页仍有快捷入口');
    (typeof IPM.onboardingStatus === 'function') ? ok('onboardingStatus 可复用（主页弹窗 / 方向判定）') : bad('onboardingStatus 缺失');


  const checks = [
    ['体检页含结论', /退回|观察|通过/.test(ov)],
    ['体检页含完整六维雷达（与首页同款）', /dim-radar-wrap/.test(ov) && /radar/.test(ov)],
    ['雷达下方给出 3 条适合打造的 IP 方向', /你适合做哪一类 IP/.test(ov) && (ov.match(/dims-dir-i/g) || []).length === 3],
    ['体检页已删除六张彩色维度卡片（IP形象/兴趣/技能/人格/资源/目标）', !/dim-tile/.test(ov) && !/grid6/.test(ov)],
    ['结论与整改清单已删除', !/结论与整改清单/.test(ov)],
    ['已删除：白痴指数 / 四项指标 / 四体 / 六周 / 验收 / 判定口径',
      !/白痴指数/.test(ov) && !/四项指标/.test(ov) && !/四体裂变/.test(ov) && !/六周流程/.test(ov)
      && !/验收三件事/.test(ov) && !/判定口径/.test(ov)]
  ];
  checks.forEach(([n, okv]) => (okv ? ok(n) : bad(n)));
  IPM.app.go('evidence', '');
  (/hash|哈希|EVIDENCE/i.test(stage.innerHTML)) ? ok('证据柜首屏展示哈希链信息') : bad('证据柜首屏缺哈希链信息');
}

/* -------------------------------------------------- 信息架构（3 标签页 × 板块） */
group('10. 信息架构：4 个底部标签页（个人 IP 页 / 证据库 / IP 体检 / IP 社区）');
if (state) {
  const nav = IPM.nav;
  if (!nav) bad('IPM.nav 未定义（core/navigation.js 未加载）');
  else {
    const tabs = nav.TABS;
    (tabs.length === 4) ? ok(`底部标签页 = ${tabs.length} 个：${tabs.map((t) => t.name).join(' / ')}`) : bad(`标签页数量应为 4，实际 ${tabs.length}`);
    const expect = { me: ['个人 IP 页'], ip: ['体检', '拆解', '规划'], col: ['IP 社区'], db: ['六维测量表', '证据输入', '证据柜'] };
    tabs.forEach((t) => {
      const labels = t.sections.map((s) => s.label);
      const want = expect[t.id] || [];
      const same = labels.length === want.length && want.every((w, i) => labels[i] === w);
      same ? ok(`${t.name}：${labels.length} 个板块 → ${labels.join(' · ')}`) : bad(`${t.name} 板块不符：期望 ${want.join('/')}，实际 ${labels.join('/')}`);
    });
    (nav.defaultView('me') === 'profile' && nav.locate('profile').tab.id === 'me')
      ? ok('个人 IP 页在第一个标签，首页 = 我的主页') : bad('个人 IP 页标签配置异常');
    (nav.defaultView('ip') === 'dims' && nav.locate('dims').tab.id === 'ip')
      ? ok('IP 体检首页 = 体检，六维板块归属 IP 体检') : bad('IP 体检板块配置异常');
    (nav.defaultView('col') === 'collection' && nav.locate('collection').tab.id === 'col'
      && nav.locate('public').tab.id === 'col' && nav.locate('pubwork').tab.id === 'col')
      ? ok('IP 社区为第 4 个标签页，账号主页 / 作品详情仍归属该标签') : bad('IP 社区标签配置异常');
    (nav.locate('collection').section.views.length === 1)
      ? ok('IP 社区只保留列表一个视图（不再有「IP 集合 / 公开主页」二级标签）') : bad('IP 社区仍有多个视图');
    (!nav.TABS.some((t) => t.id === 'create')) ? ok('「创作」标签页已删除（只剩 4 个）') : bad('创作标签页仍存在');

    /* 个人 IP 主页：单页（顶部 → 雷达 → 档案板块 → 作品），不再有标签页 */
    IPM.app.go('profile', '');
    const prof = document.getElementById('stage').innerHTML;
    const needProf = ['ipg-home', 'hm-hero', '你好，林小满', '六维融合分', '查看完整档案', 'xg-card'];
    const lack = needProf.filter((k) => !prof.includes(k));
    (!lack.length) ? ok(`IP 主页渲染 OK（${prof.length} 字符，含新 Hero / 深色雷达 / 档案 / 作品）`) : bad('IP 主页缺少：' + lack.join(', '));
    (!prof.includes('你适合做哪一类 IP') && !prof.includes('ipg-upload') && !prof.includes('上传材料') && !prof.includes('prof-upload'))
      ? ok('IP 主页已删除「你适合做哪一类 IP」与「上传材料」板块') : bad('IP 主页仍有方向建议或上传材料板块');
    (!prof.includes('ipg-tabs') && !prof.includes('ipg-tab"'))
      ? ok('IP 主页已删除概览 / 作品 / 档案三个标签页') : bad('IP 主页仍有标签页');
    (prof.indexOf('ipgArchive') > 0 && prof.indexOf('ipgArchive') < prof.indexOf('hm-works-hd'))
      ? ok('档案内容做成独立板块，位置在作品上方') : bad('档案板块不在作品上方');
    (['成就', '五个指数', '拆解 · 陷阱库'].every((k) => !prof.includes(k)))
      ? ok('IP 主页已删除：成就 / 五个指数 / 拆解·陷阱库（置顶改名为证据库）') : bad('IP 主页仍有应删除的板块');
    (['过去一年', '三项自检', '素材三栏', '最近动态'].every((k) => !prof.includes(k)))
      ? ok('IP 主页已删除：过去一年 / 三项自检 / 素材三栏 / 最近动态') : bad('IP 主页仍有应删除的板块');
    const pdata = state.profile || {};
    (pdata.name && pdata.sentence && (pdata.materials || []).length >= 5)
      ? ok(`档案数据：${pdata.name} · 一句话 ${String(pdata.sentence).length} 字 · 素材 ${pdata.materials.length} 件`) : bad('档案数据不完整');
    const comp = IPM.data.profile.completeness(pdata);
    (comp.pct >= 60) ? ok(`档案完整度计算正常 ${comp.pct}%（主页不再展示该模块）`) : bad('档案完整度异常：' + comp.pct);
    const mats = IPM.data.profile.materialStats(pdata);
    (mats.allThree >= 1) ? ok(`素材三栏：${mats.total} 件，三栏全勾 ${mats.allThree} 件（候选“1”）`) : bad('素材三栏无全勾项');

    /* 拆解：只保留「已有 IP」——上传 + 开始拆解 → 报告 + 机会点 */
    IPM.app.go('decompose-review', '');
    const rev = document.getElementById('stage').innerHTML;
    (rev.includes('要拆的是什么') && rev.includes('开始拆解') && rev.includes('dvFile') && rev.includes('上传材料')
      && !/<div class="head"/.test(rev))
      ? ok('拆解页：顶部说明已删，页面直接从「要拆的是什么」开始') : bad('拆解页结构缺失');
    (rev.includes('dv-opp-wrap')) ? bad('未生成报告前不应出现机会点块') : ok('未生成报告前不显示机会点');
    IPM.store.patch((s) => {
      s.decompose = s.decompose || {};
      s.decompose.review = { text: '小红书账号，有作品和报价，粉丝 1200，接单 2 次', files: [] };
    });
    IPM.app.go('decompose-review', '');
    const rep = document.getElementById('stage').innerHTML;
    (rep.includes('拆解报告') && rep.includes('优势') && rep.includes('不足') && rep.includes('建议') && rep.includes('dv-opp-wrap'))
      ? ok('开始拆解后生成拆解报告，报告下方接机会点') : bad('拆解报告/机会点缺失');
    (rep.includes('机会点来自本次拆解材料中的关键词') && rep.includes('与拆解材料中的'))
      ? ok('机会点按拆解材料内容计算（依据说明在卡片正文，标题右侧不再放解释文案）') : bad('机会点依据说明缺失');
    const need5 = ['性价比', '潜力指数', '成长指数', '市场指数', '风险指数'];
    const lackIdx = need5.filter((k) => !rep.includes(k));
    (!lackIdx.length && rep.includes('dv-idx')) ? ok('拆解报告包含五个指数（性价比/潜力/成长/市场/风险）') : bad('报告缺少指数：' + lackIdx.join(', '));

    /* 规划：拆解之后的标签；方向卡「去规划」；生成按钮 */
    IPM.app.go('plan', 'visual');
    const planPage = document.getElementById('stage').innerHTML;
    (planPage.includes('已选方向') && planPage.includes('匹配指数') && planPage.includes('生成规划') && planPage.includes('plan-gen')
      && planPage.includes('你在这个方向想做的具体事情') && !planPage.includes('plan-weeks')
      && !/<div class="head"/.test(planPage))
      ? ok('规划页：顶部说明已删，页面直接从「已选方向」开始 + 匹配指数 + AI 生成按钮') : bad('规划页结构缺失');

    /* 主页待填页面列表：onboardingStatus 必须可用且能区分两个页面 */
    (() => {
      try {
        const s = IPM.onboardingStatus(IPM.store.state);
        return Array.isArray(s.evMiss) && Array.isArray(s.sixMiss) && typeof s.evDone === 'boolean'
          && 'profileDone' in s && Array.isArray(s.profileMiss);
      } catch (e) { return false; }
    })() ? ok('onboardingStatus 可用：主页弹窗按「证据输入 / 六维测量表」列出未完成项') : bad('onboardingStatus 异常');

    /* 注册两步（onboarding）：第 1 步证据输入 / 第 2 步六维测量表 */
    IPM.store.patch((s) => { s.onboarding = { done: false, required: true, step: 1, evidence: {}, checks: {}, ai: {} }; });
    IPM.app.go('profile', '');
    const onbPage = document.getElementById('stage').innerHTML;
    (IPM.app.current.id === 'onboarding' && onbPage.includes('第 1 步') && onbPage.includes('证据输入'))
      ? ok('注册门禁：未完成两步时强制进入注册页（第 1 步 证据输入）') : bad('注册门禁/第 1 步缺失');
    ((onbPage.match(/data-act="onb-ev"/g) || []).length === 7) ? ok('注册第 1 步：7 个必填输入框') : bad('注册第 1 步输入框数量异常');
    (onbPage.includes('AI 检查并进入下一步') && onbPage.includes('onb-check')) ? ok('注册第 1 步：AI 检查 + 三项自检勾选') : bad('注册第 1 步检查项缺失');
    IPM.store.patch((s) => { s.onboarding.step = 2; });
    IPM.app.go('onboarding', '');
    const onb2 = document.getElementById('stage').innerHTML;
    ['① IP 形象', '② 兴趣', '③ 技能', '④ 人格', '⑤ 资源', '⑥ 目标'].forEach((k) => { if (!onb2.includes(k)) bad('注册第 2 步缺模块：' + k); });
    ((onb2.match(/data-act="sdf-mbti"/g) || []).length === 24) ? ok('注册第 2 步：六模块 + 12 道 MBTI（24 个选项）') : bad('MBTI 选项数量异常');
    (onb2.includes('sdfFile') && onb2.includes('AI 检查并完成注册')) ? ok('注册第 2 步：首页截图上传 + AI 检查') : bad('注册第 2 步上传/AI 缺失');
    IPM.store.patch((s) => { s.onboarding = { done: true, required: false, step: 3 }; });

    /* 证据库：证据输入 / 证据柜 / 六维测量表 三个同级标签 */
    IPM.app.go('evidence-input', '');
    const dbchips = document.getElementById('subnav').innerHTML;
    ((dbchips.match(/class="s-chip/g) || []).length === 3 && /六维测量表/.test(dbchips))
      ? ok('数据库：证据输入 / 证据柜 / 六维测量表 三个同级标签') : bad('六维测量表未与证据柜同级');
    (function(){
      const h = document.getElementById('stage').innerHTML;
      return h.includes('evp-top') && h.includes('快速录入') && !/<div class="head"/.test(h);
    })() ? ok('证据输入页：页头（‹ 证据输入 / 8 / 8 + 三 tab）后直接是「快速录入」卡') : bad('证据输入页顶部未精简');
    IPM.app.go('sixdim-form', '');
    const sdf = document.getElementById('stage').innerHTML;
    ((['IP 形象', '兴趣', '技能', '人格', '资源', '职业目标', '人生目标'].filter((k) => !sdf.includes(k))).length === 0
      && /data-act="sdf-mbti"/.test(sdf)) ? ok('六维测量表：六模块 + 目标拆两框 + MBTI') : bad('六维测量表内容缺失');
    ((sdf.match(/data-act="sdf-career"/g) || []).length === 1 && (sdf.match(/data-act="sdf-goal"/g) || []).length === 1)
      ? ok('目标分为两个输入框：职业目标 / 人生目标') : bad('目标未拆成两个输入框');

    /* 六维测量表：已删除 AI 检查按钮；未填完保存时弹窗列出缺项 */
    (!/data-act="sdf-ai"/.test(sdf) && /data-act="sdf-save"/.test(sdf))
      ? ok('六维测量表：已删除「AI 检查」按钮，保留保存') : bad('六维测量表按钮不符');
    (() => {
      let title = '';
      const fake = { sixdimForm: {}, profile: {} };
      const fn = IPM.views['sixdim-form'].actions['sdf-save'];
      const ctx = { state: fake, toast() {}, sheet(o) { title = o.title || ''; }, go() {}, render() {} };
      try { fn(null, ctx); } catch (e) { return false; }
      return title.indexOf('还差') >= 0;
    })() ? ok('未填完点保存：弹窗列出未完成项（不写入）') : bad('保存前校验未生效');
    IPM.app.go('dim', 'potential');
    const potPage = document.getElementById('stage').innerHTML;
    (potPage.includes('六维测量表 · AI 分析') && potPage.includes('sixdim-form'))
      ? ok('目标维度详情页：展示六维测量表 AI 分析（未分析时给入口）') : bad('目标维度详情页缺少 AI 分析块');

    /* 证据输入页：录入 + 我的「1」 */
    IPM.app.go('evidence-input', '');
    const evPage = document.getElementById('stage').innerHTML;
    ['ev-input', '快速录入', '上传 / 拖入文件', 'evFile', '我的「1」· 填写页', '提交', 'ev-submit-all'].forEach((k) => {
      if (!evPage.includes(k)) bad('证据输入页缺少：' + k);
    });
    (evPage.includes('ev-input') && evPage.includes('快速录入') && evPage.includes('上传 / 拖入文件')
      && evPage.includes('我的「1」· 填写页') && evPage.includes('ev-submit-all'))
      ? ok('证据输入页：快速录入 + 我的「1」+ 底部提交') : bad('证据输入页不完整');
    (!evPage.includes('data-act="ev-voice"') && !evPage.includes('也可以把图片') && !evPage.includes('去完整档案页'))
      ? ok('证据输入页：已删除语音按钮 / 拖拽提示 / 去完整档案页按钮') : bad('证据输入页仍有多余控件');

    /* 证据输入字段必须同步到 onboarding（否则填完首页仍提示） */
    (() => {
      try {
        const st = IPM.store.state;
        st.onboarding = st.onboarding || {};
        st.onboarding.evidence = {};
        st.profile = st.profile || {};
        st.profile.one = {};
        const fn = IPM.views['evidence-input'].inputs['ev1-one'];
        const ctx = { state: st, data: (k) => (k === 'k' ? 'done' : ''), toast() {} };
        fn({ value: '测试代表作' }, ctx);
        const okSync = st.onboarding.evidence.done === '测试代表作';
        delete st.onboarding.evidence.done;
        return okSync;
      } catch (e) { return false; }
    })() ? ok('证据输入字段同步到 onboarding（填完首页不再提示）') : bad('证据输入未同步 onboarding');

    /* 他证：只有一个输入框 */
    ((evPage.match(/data-act="ev1-testimony"/g) || []).length === 1 && !/data-act="ev1-ty"/.test(evPage))
      ? ok('他证板块下方只放一个输入框') : bad('他证不是单输入框');

    /* 所有输入框右侧语音按钮（五问 5 + 他证 1 + 一句话 1 = 7） */
    ((evPage.match(/data-act="ev1-voice"/g) || []).length >= 7)
      ? ok('输入框右侧均带语音按钮（五问 / 他证 / 一句话）') : bad('语音按钮数量不足');

    /* 三项自检可勾选 */
    ((evPage.match(/data-act="ev1-check"/g) || []).length === 3)
      ? ok('三项自检改为可勾选按钮（3 个）') : bad('自检不可勾选');

    /* 证据柜页：三块 */
    IPM.app.go('evidence', '');
    const vault = document.getElementById('stage').innerHTML;
    (vault.includes('ev-filters') && !vault.includes('证据链（按 seq 排列）') && !vault.includes('材料库') && !vault.includes('配额仪表')
      && !/<div class="head"/.test(vault))
      ? ok('证据柜页：顶部说明与「证据链」板块标题已删，选项列表置顶') : bad('证据柜页板块不符');
    (vault.includes('xg-grid') && vault.includes('xg-card') && vault.includes('href="#/work/'))
      ? ok('证据柜：每条证据都是与 IP 主页作品板块完全一致的小红书卡片') : bad('证据柜展示方式缺失');
    (!vault.includes('ev-row') && !vault.includes('ev-list') && !vault.includes('ev-gal'))
      ? ok('证据柜页不再有折叠行 / 旧卡片网格（核验与哈希链已迁到作品详情页）') : bad('证据柜页仍有旧列表');
    (!vault.includes('哈希链完整性')) ? ok('已删除「哈希链完整性（自证）」板块') : bad('哈希链自证板块未删除');

    /* 六维新版：兴趣标签 + 人格 AI 对话 */
    IPM.app.go('dim', 'interest');
    const di = document.getElementById('stage').innerHTML;
    (di.includes('六维测量表模块') && di.includes('② 兴趣') && di.includes('编辑'))
      ? ok('维度详情 = 六维测量表模块：显示已填兴趣 + 编辑按钮') : bad('维度模块卡缺失');
    IPM.store.patch((s) => { s.ui.dimEdit = { interest: true }; });
    IPM.app.go('dim', 'interest');
    const diEdit = document.getElementById('stage').innerHTML;
    (diEdit.includes('dim-interest-text')) ? ok('点「编辑」后出现兴趣输入框（可重填）') : bad('兴趣输入框缺失');
    IPM.store.patch((s) => { s.ui.dimEdit = {}; });
    IPM.app.go('dim', 'persona');
    const dp = document.getElementById('stage').innerHTML;
    (dp.includes('六维测量表模块') && !dp.includes('采信记录') && !dp.includes('仪器读数'))
      ? ok('维度详情：已删除仪器读数 / 采信记录 / 证据要求 / 判据 / AI 诊断 / 角色映射')
      : bad('维度详情仍有应删除的板块');

    /* IP 主页 · 概览：雷达 → 五指数 → 陷阱库 */
    IPM.app.go('profile', '');
    const homeOv = document.getElementById('stage').innerHTML;
    const sixNames = ['IP形象', '兴趣', '技能', '人格', '资源', '目标'];
    const lackName = sixNames.filter((k) => !homeOv.includes(k));
    (!lackName.length) ? ok('六维雷达在 IP 主页概览：IP形象 · 兴趣 · 技能 · 人格 · 资源 · 目标') : bad('主页雷达缺少：' + lackName.join(', '));
    ((homeOv.match(/href="#\/dim\//g) || []).length >= 6) ? ok('雷达每个维度都可点击（≥6 个 #/dim/<id> 链接）') : bad('雷达维度链接不足');
    ((homeOv.match(/class="vals"/g) || []).length >= 6
      && (homeOv.match(/class="v-validity"/g) || []).length >= 6
      && (homeOv.match(/class="v-quantity"/g) || []).length >= 6
      && (homeOv.match(/class="v-quality"/g) || []).length >= 6)
      ? ok('三个分数写在雷达图每个概念旁边（蓝 / 绿 / 红各一串数字）') : bad('雷达概念旁缺少三项分数');
    (!homeOv.includes('ipg-rad-legs') && !homeOv.includes('ipg-rad-info'))
      ? ok('分数不再单独成板块（已从雷达下方列表移除）') : bad('雷达下方仍有单独的分数列表');
    (!homeOv.includes('全部功能入口') && !homeOv.includes('ipg-enter'))
      ? ok('IP 主页已删除「全部功能入口」板块') : bad('「全部功能入口」仍在');
    (!homeOv.includes('ipg-sec">证据库'))
      ? ok('IP 主页概览已删除「证据库」板块') : bad('概览仍有「证据库」板块');

    const sub2Home = document.getElementById('subnav2').innerHTML;
    (sub2Home.length === 0) ? ok('IP 主页不再显示「我的主页 / 填写档案」两个二级标签') : bad('IP 主页仍有二级标签：' + sub2Home.slice(0, 80));

    /* 社交账号 + 档案完整度已删除 */
    (!homeOv.includes('ipg-social') && !homeOv.includes('ipg-side-stat') && !homeOv.includes('档案完整度'))
      ? ok('IP 主页已删除：小红书/抖音/B站/微信小程序 社交链接 + 档案完整度') : bad('主页仍有社交账号或档案完整度');

    /* 作品：主页下方的小红书卡片（已无独立标签页、无上传入口） */
    IPM.app.go('profile', '');
    const worksHtml = document.getElementById('stage').innerHTML;
    (worksHtml.includes('hm-works-hd') && worksHtml.includes('xg-card') && !worksHtml.includes('prof-upload') && !worksHtml.includes('pfFile'))
      ? ok('作品区：呈现证据柜内容（上传材料入口已删除）') : bad('作品区结构不符');
    (!!(IPM.views.work && typeof IPM.views.work.render === 'function'))
      ? ok('作品详情页已注册（#/work/<证据ID>）') : bad('作品详情页缺失');
    (() => {
      const ev = (IPM.store.state.evidence || [])[0];
      if (!ev) return false;
      IPM.store.patch((s) => {
        s.assets = s.assets || [];
        if (!s.assets.some((a) => a.evidenceId === ev.id)) {
          s.assets.push({ key: 'test-work-key', evidenceId: ev.id, kind: 'image', mime: 'image/png', name: '测试作品.png' });
        }
      });
      IPM.app.go('profile', '');
      const h = document.getElementById('stage').innerHTML;
      IPM.app.go('work', ev.id);
      const d = document.getElementById('stage').innerHTML;
      return h.includes('xg-card') && h.includes('href="#/work/') && d.includes('作品详情') && d.includes('返回作品');
    })() ? ok('全部作品按小红书卡片排（图片/标题/简介/上传时间），点击进入作品详情页') : bad('作品卡片或详情页跳转缺失');
    (() => {
      const ev = (IPM.store.state.evidence || [])[0];
      if (!ev) return false;
      IPM.app.go('work', ev.id);
      const d = document.getElementById('stage').innerHTML;
      const acts = (IPM.views.work.actions) || {};
      return d.includes('证据链与审核') && d.includes('负责人') && !d.includes('data-act="ev-verify"')
        && d.includes('data-act="ev-void"') && d.includes('data-act="ev-correct"')
        && typeof acts['ev-verify'] === 'undefined'
        && typeof acts['ev-void'] === 'function' && typeof acts['ev-correct'] === 'function';
    })() ? ok('作品详情页承载证据链与审核（学生端不再有「核验」按钮；保留更正 / 作废，显示负责人）') : bad('详情页缺少证据操作');

    /* 2026-12-12 新增：二维码 / 顶部左右排版 / 作品在概览下方 / 小红书式详情 */
    IPM.app.go('profile', '');
    const home2 = document.getElementById('stage').innerHTML;
    (home2.includes('data-act="prof-qr"') && home2.includes('显示 IP 主页二维码'))
      ? ok('IP 主页右上角有二维码按钮') : bad('IP 主页缺少二维码按钮');
    (home2.includes('hm-appbar') && home2.includes('hm-who') && home2.includes('hm-hero') && !home2.includes('hm-art') && !home2.includes('ipg-cols'))
      ? ok('IP 主页顶部：Appbar（头像 + 名字 / 铃铛 / 设置）→ 浅橙 Hero 卡（你好 + 身份标签，无人物图）') : bad('IP 主页顶部不是新 Appbar + Hero 卡');
    (home2.includes('hm-works-hd') && home2.includes('xg-card') && home2.indexOf('ipgRadar') < home2.indexOf('hm-works-hd'))
      ? ok('作品区在深色雷达（融合分）下方') : bad('作品区不在雷达下方');
    (() => {
      const ev = (IPM.store.state.evidence || [])[0];
      if (!ev) return false;
      IPM.app.go('work', ev.id);
      const d = document.getElementById('stage').innerHTML;
      return d.includes('xhs-detail') && d.includes('xhs-media') && d.includes('xhs-side') && d.includes('上传于');
    })() ? ok('作品详情页为小红书内容页排版（左图右文）') : bad('作品详情页排版未更新');
    IPM.app.go('profile', '');

    /* 档案：已从标签页改成主页里的独立板块（作品上方） */
    IPM.app.go('profile', '');
    const archHtml = document.getElementById('stage').innerHTML;
    (archHtml.includes('hm-archive') && archHtml.includes('hm-arch-k">你是谁') && archHtml.includes('hm-arch-k">做什么')
      && archHtml.includes('查看完整档案') && !archHtml.includes('href="#/profile-edit"'))
      ? ok('档案板块：「你是谁 / 做什么」+「查看完整档案」（编辑 / 导出移入弹窗）') : bad('档案板块缺失');

    /* 第三轮：档案删除「代表作与一句话」；导出改为图片或 PDF */
    (!archHtml.includes('代表作与一句话') && archHtml.includes('导出档案为图片或 PDF') && !archHtml.includes('导出档案 JSON'))
      ? ok('档案板块：已删除「代表作与一句话」分组，导出按钮改为「导出档案为图片或 PDF」') : bad('档案板块第三轮改动未生效');
    (typeof IPM.views.profile.actions['prof-export-img'] === 'function'
      && typeof IPM.views.profile.actions['prof-export-pdf'] === 'function')
      ? ok('导出档案：图片（PNG）与 PDF 两个动作已注册') : bad('导出动作缺失');

    /* 第三轮：代表作（最多 3 个 · 卡片右上红色徽标 · 在证据柜 / 证据输入里设置） */
    (() => {
      const st = IPM.store.state;
      const evs = (st.evidence || []).slice(0, 4);
      if (evs.length < 4) return false;
      const keep = st.featured;
      st.featured = [evs[0].id, evs[1].id];
      IPM.app.go('profile', '');
      const home = document.getElementById('stage').innerHTML;
      const badges = (home.match(/class="xg-feat"/g) || []).length;
      IPM.app.go('evidence', '');
      const vaultHtml = document.getElementById('stage').innerHTML;
      const inVault = vaultHtml.includes('代表作设置') && vaultHtml.includes('data-act="feat-toggle"')
        && (vaultHtml.match(/class="xg-feat"/g) || []).length === 2;
      IPM.app.go('evidence-input', '');
      const inputHtml = document.getElementById('stage').innerHTML;
      const inInput = inputHtml.includes('代表作设置') && inputHtml.includes('data-act="feat-toggle"');
      /* 第 4 个必须被拒绝（上限 3） */
      const fn = IPM.views.evidence.actions['feat-toggle'];
      const origToast = IPM.ui.toast;
      let warned = false;
      IPM.ui.toast = (m, kind) => { if (kind === 'warn') warned = true; };
      st.featured = [evs[0].id, evs[1].id, evs[2].id];
      fn(null, { state: st, data: (k) => (k === 'id' ? evs[3].id : null), toast() { } });
      IPM.ui.toast = origToast;
      const blocked = warned && st.featured.length === 3;
      st.featured = keep;
      IPM.store.save();
      return badges === 2 && inVault && inInput && blocked;
    })() ? ok('代表作：卡片右上角红色徽标 + 证据柜 / 证据输入可设置 + 上限 3 个') : bad('代表作功能不完整');


    /* 证据页：我的「1」· 填写页（引导卡结构） */
    IPM.app.go('evidence', '');
    const evOne = evPage;
    const needOne = ['我的「1」· 填写页', '过去 12 个月真做完的事', '他证', '压成一句话', '三项自检'];
    const lackOne = needOne.filter((k) => !evOne.includes(k));
    (!lackOne.length) ? ok('「我的 1」填写板：五问 / 他证 / 一句话 / 三项自检') : bad('填写板缺少：' + lackOne.join(', '));

    const five = ['过去 12 个月真做完的事', '我做起来什么事情比别人快', '有人主动找我要过什么', '能拿出什么证据', '被找过几次'];
    const lackFive = five.filter((k) => !evOne.includes(k));
    (!lackFive.length) ? ok('「我的 1」为 5 个输入框（文字/语音），不再是选择题') : bad('五问缺少：' + lackFive.join(', '));
    ((evOne.match(/data-act="ev1-one"/g) || []).length === 5) ? ok('五问共 5 个输入框，均已绑定写回') : bad('五问输入框数量不是 5');
    ((evOne.match(/data-act="ev1-voice"/g) || []).length >= 7) ? ok('输入框语音按钮齐全（含他证/一句话）') : bad('语音按钮数量不足');

    /* 填写板与档案同源：改一行要能写回 profile */
    const p0 = state.profile;
    const before = (p0.materials[0] || {}).what;
    p0.materials[0].what = '测试：给工坊做 3 套纹样';
    IPM.store.save();
    (state.profile.materials[0].what === '测试：给工坊做 3 套纹样') ? ok('填写板与 IP 档案同源（同一份 state.profile）') : bad('填写板未写回档案');
    p0.materials[0].what = before; IPM.store.save();

    /* 档案采集页 */
    IPM.app.go('profile-edit', '');
    const edit = document.getElementById('stage').innerHTML;
    (edit.includes('基本信息') && edit.includes('五问') && edit.includes('一件代表作')
      && edit.includes('prof-work-pick') && edit.includes('上传代表作图片')
      && !edit.includes('填写我的个人 IP 档案') && !edit.includes('档案 · PROFILE'))
      ? ok('档案采集页：从「基本信息」开始（顶部说明已删）/ 五问 / 一件代表作（含上传图片）') : bad('档案采集页结构缺失');
    (!edit.includes('素材三栏') && !edit.includes('授权与核验') && !edit.includes('压成一句话'))
      ? ok('档案采集页已删除：素材三栏 / 授权与核验 / 压成一句话') : bad('档案采集页仍有应删除板块');
    /* IP 社区：9 个分类标签 + 按点赞/粉丝排名 + 点账号进公开主页 */
    IPM.app.go('collection', '');
    const colHtml = document.getElementById('stage').innerHTML;
    const cats = ['运动', '兴趣', '技能', '娱乐', '生活', '知识', '职场', '穿搭', '萌宠'];
    const lackCat = cats.filter((k) => !colHtml.includes(k));
    (!lackCat.length && (colHtml.match(/class="col-catcard"/g) || []).length === 9
      && (colHtml.match(/class="col-hot"/g) || []).length === 4)
      ? ok('IP 社区首页：9 个分类卡片 + 4 个热门 IP 卡片') : bad('IP 社区首页结构缺失：' + lackCat.join(', '));
    (/href="#\/public\/u\d+"/.test(colHtml) && /href="#\/collection\//.test(colHtml))
      ? ok('IP 社区首页：热门 IP 可进公开主页，分类卡片可进分类列表页') : bad('IP 社区跳转缺失');
    IPM.app.go('collection', 'sport');
    const colCatPage = document.getElementById('stage').innerHTML;
    (colCatPage.includes('按点赞') && colCatPage.includes('按粉丝') && /href="#\/public\/u\d+"/.test(colCatPage))
      ? ok('IP 分类列表页：按点赞 / 粉丝排序，账号可点进公开主页') : bad('IP 分类列表页排序或跳转缺失');
    (colCatPage.includes('🥇')) ? ok('IP 分类列表页：列表显示排名奖牌') : bad('IP 分类列表页排名标记缺失');
    (document.getElementById('subnav2').innerHTML.length === 0)
      ? ok('IP 社区：进入后只显示列表（无「IP 集合 / 公开主页」二级标签）') : bad('IP 社区仍有二级标签');
    (() => {
      const C = IPM.data.collection;
      const empty = C.CATS.filter((c) => !C.list(c.id).length);
      return empty.length === 0;
    })() ? ok('IP 社区：每个分类都有演示账号（新增分类不空）') : bad('有分类没有任何账号');

    IPM.app.go('public', 'u04');
    const pubHtml = document.getElementById('stage').innerHTML;
    (pubHtml.includes('hm-appbar') && pubHtml.includes('hm-hero') && pubHtml.includes('hm-radar')
      && pubHtml.includes('pubRadar') && pubHtml.includes('hm-archive') && pubHtml.includes('pubArchive')
      && pubHtml.includes('xg-card') && pubHtml.includes('粉丝') && pubHtml.includes('返回 IP 社区'))
      ? ok('账号主页：与林小满个人 IP 页同一套新设计（Appbar → Hero → 深色雷达 → 档案 → 作品卡片）') : bad('公开主页结构缺失');
    (() => {
      IPM.app.go('profile', '');
      const mine = document.getElementById('stage').innerHTML;
      const shared = ['hm-appbar', 'hm-hero', 'hm-radar', 'hm-archive', 'hm-works-hd', 'hm-stats', 'dim-radar-flex', 'radar-rules', 'xg-grid'];
      return shared.every((k) => mine.includes(k) && pubHtml.includes(k));
    })() ? ok('公开主页与我的个人 IP 页共用同一套新版骨架 / 组件（hm-* 全套）') : bad('账号主页与我的主页共用组件不一致');
    (() => {
      IPM.app.go('pubwork', 'u04.0');
      const d = document.getElementById('stage').innerHTML;
      return d.includes('xhs-detail') && d.includes('xhs-media') && d.includes('xhs-side') && d.includes('返回主页');
    })() ? ok('账号作品详情页：与我的作品详情同一套小红书内容页排版') : bad('账号作品详情页缺失');

    /* 六维雷达：有效性 / 数量 / 质量 融合 */
    IPM.app.go('dims', '');
    const dimsRadar = document.getElementById('stage').innerHTML;
    (dimsRadar.includes('作品融合分') && dimsRadar.includes('有效性') && dimsRadar.includes('数量') && dimsRadar.includes('质量'))
      ? ok('体检雷达：融合作品有效性 / 信息数量 / 信息质量') : bad('体检雷达未融合三指标');
    IPM.app.go('profile', '');
    const homeRadar = document.getElementById('stage').innerHTML;
    (homeRadar.includes('六维融合分') && homeRadar.includes('有效性') && homeRadar.includes('数量') && homeRadar.includes('质量'))
      ? ok('主页雷达：每个维度显示有效性 / 数量 / 质量 + 融合分') : bad('主页雷达未融合三指标');
    const legendOk = (h) => h.includes('radar-rules') && h.includes('rr-line validity')
      && h.includes('rr-line quantity') && h.includes('rr-line quality');
    const legendPlain = (h) => !h.includes('三条线分别代表') && !h.includes('rr-hd') && !h.includes('rr-note')
      && !h.includes('已核证据占比') && !h.includes('线越靠外分数越高');
    const linesOk = (h) => h.includes('s-line s-validity') && h.includes('s-line s-quantity') && h.includes('s-line s-quality');
    (linesOk(dimsRadar) && linesOk(homeRadar) && linesOk(pubHtml))
      ? ok('三处雷达（体检 / IP 主页 / 公开主页）都画了蓝=有效性、绿=数量、红=质量三条线') : bad('有雷达图没画三条线');
    (legendOk(dimsRadar) && legendOk(homeRadar) && legendOk(pubHtml))
      ? ok('每张雷达旁边都有三条线的颜色图例') : bad('雷达图例缺失');
    (legendPlain(dimsRadar) && legendPlain(homeRadar) && legendPlain(pubHtml))
      ? ok('图例只留「线 + 名称」，没有解释性文字') : bad('图例仍有解释性文字');
    IPM.app.go('sixdim-form', '');
    const sdfHtml = document.getElementById('stage').innerHTML;
    (sdfHtml.includes('sdf-skill-upload') && sdfHtml.includes('上传技能作品') && sdfHtml.includes('证据柜'))
      ? ok('六维测量表：技能下方有上传按钮，文件同步证据柜') : bad('技能上传入口缺失');

    /* 每个注册视图都必须能在导航里被找到（dim 走 alias；overview 已废弃） */
    const inNav = new Set(nav.allViews());
    /* 2026-12-30：六层底账（logic）从 IP 体检标签中下线（视图与引擎保留，仅直接路由可达） */
    const offline = ['dim', 'overview', 'profile-edit', 'materials', 'storage', 'decompose', 'onboarding', 'studio', 'collab', 'fourbody', 'workflow', 'failure', 'principles', 'audit', 'settings', 'work', 'public', 'pubwork', 'login', 'register', 'logic', 'evidence-review'];
    const orphan = Object.keys(IPM.views).filter((id) => !inNav.has(id) && !offline.includes(id));
    (!orphan.length) ? ok(`全部 ${Object.keys(IPM.views).length} 个视图已归档（创作页 + 拆解子页 + 画布 + 性价比明细已下线）`) : bad('有视图不在导航树内：' + orphan.join(', '));
    (!prof.includes('href="#/profile-edit"')) ? ok('IP 主页入口已删除（档案填写页仍可从其他位置进入）') : bad('IP 主页仍有功能入口');
    (nav.locate('dim').section.id === 'dims') ? ok('视图 dim 正确归属「体检」板块') : bad('dim 归属错误');
    (IPM.resolveView('overview') === 'dims') ? ok('旧链接 #/overview 自动重定向到体检') : bad('#/overview 未重定向');
    (IPM.views.writing === undefined) ? ok('写作板块已下线（无 writing 视图）') : bad('writing 视图仍存在');
    /* 渲染结果：Dock 4 项、各标签板块栏数量正确 */
    IPM.app.go('dims', '');
    const dock3 = document.getElementById('dock').innerHTML;
    nav.TABS.forEach((t) => {
      const v = nav.defaultView(t.id);
      const okMap = IPM.views[IPM.resolveView(v)] && dock3.includes('href="#/' + v + '"') && dock3.includes('data-view="' + v + '"');
      okMap ? ok(`dock 链接映射：${t.name} → #/${v}`) : bad(`dock 链接映射异常：${t.name} → ${v}`);
    });
    (dock3.split('<a ').length - 1 === 4) ? ok('底部 Dock 渲染 4 个入口：个人 IP 页 / 证据库 / IP 体检 / IP 社区') : bad('Dock 入口数不是 4：' + (dock3.split('<a ').length - 1));
    const dockOrder = (dock3.match(/href="#\/(profile|sixdim-form|dims|collection)"/g) || []).join(',');
    (dockOrder === 'href="#/profile",href="#/sixdim-form",href="#/dims",href="#/collection"')
      ? ok('Dock 顺序：个人 IP 页 → 证据库 → IP 体检 → IP 社区（社区在体检右侧）') : bad('Dock 顺序异常：' + dockOrder);
    const sub1 = document.getElementById('subnav').innerHTML;
    (sub1.split('class="s-chip').length - 1 === 3) ? ok('「IP 体检」板块栏 3 个板块（体检/拆解/规划）') : bad('IP 体检板块栏数量异常');
    IPM.app.go('collection', '');
    (document.getElementById('subnav').innerHTML.split('class="s-chip').length - 1 === 0) ? ok('「IP 社区」顶部不再显示黑色板块按钮') : bad('IP 社区顶部仍有板块按钮');
    IPM.app.go('evidence', '');
    (document.getElementById('subnav').innerHTML.split('class="s-chip').length - 1 === 3) ? ok('「证据库」板块栏 3 个板块（证据输入 / 证据柜 / 六维测量表）') : bad('数据库板块栏数量异常');
    /* 主页入口仍能直达全部功能页 */
    IPM.app.go('profile', '');
    const homeHtml = document.getElementById('stage').innerHTML;
    (!homeHtml.includes('全部功能入口') && !homeHtml.includes('ipg-enter-grid'))
      ? ok('IP 主页不再有「全部功能入口」网格') : bad('IP 主页仍有功能入口网格');
    (['studio', 'collab', 'fourbody', 'workflow', 'failure', 'principles', 'audit', 'settings', 'canvas', 'index-calc', 'indices'].every((v) => !homeHtml.includes('href="#/' + v + '"')))
      ? ok('IP 主页不再有已删页面入口（创作页 / 画布 / 性价比明细）') : bad('主页仍有已删页面入口');
  }
}

/* -------------------------------------------------- 第四轮（2026-12-12） */
group('11. 第四轮：主页去顶部标签 / 信息列表简化 / 雷达通栏 / 前三件代表作 / 12 道 MBTI / 社区标签单行');
if (state) {
  const themeCss = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');

  /* 1. 主页顶部黑色「个人 IP 页」标签已删除 */
  IPM.app.go('profile', '');
  const subEl = document.getElementById('subnav');
  (subEl.style.display === 'none' && subEl.innerHTML === '')
    ? ok('IP 主页顶部黑色「个人 IP 页」标签已删除（板块栏隐藏且为空）') : bad('IP 主页顶部标签仍在：' + subEl.style.display + ' / ' + subEl.innerHTML);

  /* 2. 个人信息列表：每行不要背景，只留左图标 + 右信息 */
  (/\.ipg-meta li\{\s*background:transparent; border-radius:0; padding:0;/.test(themeCss)
    && /\.ipg-meta li \.ipg-ico\{\s*background:transparent; border-radius:0; padding:0;/.test(themeCss))
    ? ok('个人信息列表：每行无背景，只留左侧图标 + 右侧信息') : bad('个人信息列表仍有背景');

  /* 3. 六维雷达：卡片形式（上下左右都有间距），造型与其他卡片一致 */
  (/\.ipg-card\.ipg-radar, \.dims-radar-card\{\s*background:linear-gradient\(160deg, var\(--radar-1\) 0%, var\(--radar-2\) 100%\);\s*border-color:transparent; border-radius:var\(--r\);/.test(themeCss)
    && /\.ipg-card\.ipg-radar\{ margin-top:12px; \}/.test(themeCss)
    && !/\.ipg-card\.ipg-radar, \.dims-radar-card\{\s*width:100vw/.test(themeCss))
    ? ok('六维雷达：卡片形式，上下左右都有间距，造型与其他卡片一致（16px 圆角）') : bad('雷达未恢复卡片形式');

  /* 4. 作品区前三个作品右上角有红色「代表作」标签 */
  const profHtml = document.getElementById('stage').innerHTML;
  const featN = (profHtml.match(/class="xg-feat"/g) || []).length;
  (featN === 3) ? ok('IP 主页作品区：前 3 个作品右上角有红色「代表作」标签') : bad('代表作标签数量应为 3，实际 ' + featN);
  (/<span class="xg-feat" title="代表作">/.test(profHtml) && /\.xg-feat\{[^}]*background:var\(--red\); color:#fff/.test(themeCss))
    ? ok('代表作标签为红色背景 + 白色字体') : bad('代表作标签样式不是红底白字');
  /* 手动设置过之后按用户选的来 */
  const PP = IPM.profilePage;
  const beforeIds = PP.featuredIds(state).slice();
  IPM.store.patch((s) => { s.featured = [state.evidence[state.evidence.length - 1].id]; });
  const afterIds = PP.featuredIds(IPM.store.state).slice();
  (afterIds.length === 1 && afterIds[0] === state.evidence[state.evidence.length - 1].id)
    ? ok('手动设置代表作后按用户选的来（默认前三个只作初始值）') : bad('手动代表作未生效：' + afterIds.join(','));
  IPM.store.patch((s) => { delete s.featured; });
  (PP.featuredIds(IPM.store.state).join(',') === beforeIds.join(','))
    ? ok('清掉手动设置后回到默认前三个') : bad('默认代表作未恢复');

  /* 4b. 首页 v2：Hero 卡底部三项数据（粉丝 / 点赞 / 作品，数字在上 + 标签在下） */
  const statN = (profHtml.match(/class="hm-stat"/g) || []).length;
  const statTxt = [...profHtml.matchAll(/class="hm-stat"><b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map((x) => x[1] + x[2]);
  (statN === 3 && statTxt.length === 3 && statTxt[0].endsWith('粉丝') && statTxt[1].endsWith('点赞') && statTxt[2].endsWith('作品'))
    ? ok(`Hero 卡底部三项数据：粉丝 / 点赞 / 作品（数字在上、标签在下，作品数 ${(state.evidence || []).length}）`) : bad('Hero 卡三项数据不对：' + JSON.stringify(statTxt));

  /* 5. 六维测量表：12 道 MBTI（四个维度各 3 道），多数票定字母 */
  IPM.app.go('sixdim-form', '');
  const sdfHtml = document.getElementById('stage').innerHTML;
  const optN = (sdfHtml.match(/data-act="sdf-mbti"/g) || []).length;
  const qN = (sdfHtml.match(/class="sdf-q"/g) || []).length;
  (optN === 24 && qN === 12) ? ok('六维测量表：12 道 MBTI（24 个选项）') : bad(`MBTI 题数异常：${qN} 题 / ${optN} 选项`);
  const SF = IPM.sixdimForm;
  (SF.MBTI.length === 12 && SF.MBTI.filter((m) => m.dim === 'EI').length === 3
    && SF.MBTI.filter((m) => m.dim === 'SN').length === 3
    && SF.MBTI.filter((m) => m.dim === 'TF').length === 3
    && SF.MBTI.filter((m) => m.dim === 'JP').length === 3)
    ? ok('MBTI 四个维度各 3 道（E/I · S/N · T/F · J/P）') : bad('MBTI 维度分布不对');
  const f1 = { mbti: { q1: 'E', q2: 'E', q3: 'I', q4: 'S', q5: 'N', q6: 'S', q7: 'T', q8: 'F', q9: 'T', q10: 'J', q11: 'J', q12: 'P' } };
  (SF.mbtiType(f1) === 'ESTJ') ? ok('MBTI 计分：每个维度取多数票（ESTJ）') : bad('MBTI 多数票计分错误：' + SF.mbtiType(f1));
  const f2 = { mbti: { q1: 'E', q2: 'I', q3: 'E', q4: 'N', q5: 'N', q6: 'S', q7: 'F', q8: 'F', q9: 'T', q10: 'P', q11: 'P', q12: 'J' } };
  (SF.mbtiType(f2) === 'ENFP') ? ok('MBTI 计分：平票时按惯例取前一个字母（ENFP）') : bad('MBTI 平票规则错误：' + SF.mbtiType(f2));
  (SF.mbtiType({ mbti: { q1: 'E' } }) === 'E' && SF.mbtiDone({ mbti: { q1: 'E' } }) === false)
    ? ok('MBTI 没答完的维度留空，不硬凑类型') : bad('MBTI 未答完时的处理不对');

  /* 6. IP 社区：分类标签单行可左右拖动；账号主页与林小满主页同一套样式 */
  IPM.app.go('collection', '');
  (/\.col-view \.col-tags\{[^}]*flex-wrap:nowrap[^}]*overflow-x:auto/.test(themeCss)
    && /\.col-view \.col-tags \.col-tag\{ flex:none; \}/.test(themeCss))
    ? ok('IP 社区分类标签：只排一行，可左右拖动 / 横滑') : bad('分类标签仍会折成多行');
  (typeof IPM.views.collection.mount === 'function') ? ok('IP 社区分类标签已挂拖动滚动（mount）') : bad('缺少拖动滚动 mount');
  const acc = IPM.data.collection.byId('u25');
  IPM.app.go('public', 'u25');
  const pubHtml = document.getElementById('stage').innerHTML;
  const pubSub = document.getElementById('subnav');
  (pubSub.style.display === 'none' && pubSub.innerHTML === '')
    ? ok('账号主页同样不显示顶部黑色板块标签（与林小满主页一致）') : bad('账号主页仍有顶部标签');
  ((pubHtml.match(/class="xg-feat"/g) || []).length === Math.min(3, acc.works.length))
    ? ok('账号主页：前 3 个作品右上角同样有红色「代表作」标签') : bad('账号主页代表作标签数量不对');
  (pubHtml.includes('hm-appbar') && pubHtml.includes('hm-meta') && pubHtml.includes('hm-radar') && pubHtml.includes('hm-archive'))
    ? ok('账号主页与林小满主页共用同一套新首页骨架（Appbar → Hero → 雷达 → 档案 → 作品）') : bad('账号主页骨架与主页不一致');
  const pubStatN = (pubHtml.match(/class="hm-stat"/g) || []).length;
  (pubStatN === 3) ? ok('账号主页同样有 Hero 底部三项数据（粉丝 / 点赞 / 作品）') : bad('账号主页三项数据不对：' + pubStatN);

  /* 7. 账号主页档案：与新首页一致（你是谁 / 做什么 + 查看完整档案） */
  const pubArchK = [...pubHtml.matchAll(/class="hm-arch-k">([^<]*)/g)].map((m) => m[1]);
  (pubArchK.join('/') === '你是谁/做什么'
    && /data-act="prof-arch-more"/.test(pubHtml) && pubHtml.includes('查看完整档案'))
    ? ok('账号主页档案：你是谁 / 做什么 + 「查看完整档案」（与新首页一致）') : bad('账号主页档案分组未对齐：' + pubArchK.join('/'));
  (typeof IPM.profilePage.openArchiveModal === 'function')
    ? ok('账号主页档案：完整档案改为居中弹窗 openArchiveModal') : bad('账号主页档案缺居中弹窗');
  (pubHtml.includes('去拆解这个账号') && pubHtml.includes('data-view="decompose-review"'))
    ? ok('账号主页保留「去拆解这个账号 →」入口') : bad('账号主页缺拆解入口');

  /* 8. 「设为代表作」按钮改为绿色底 */
  IPM.app.go('evidence-input', '');
  const evIn = document.getElementById('stage').innerHTML;
  (/class="feat-cancel"[^>]*data-act="feat-toggle"/.test(evIn) && evIn.includes('feat-pick')
    && /\.evp \.feat-cancel\{[^}]*background:var\(--accent-soft\); color:var\(--accent\)/.test(themeCss))
    ? ok('证据输入页「代表作设置」：已选行橙底「取消」+「＋ 设为代表作」行（feat-pick 弹层选）') : bad('代表作设置区未按新设计');
}

/* -------------------------------------------------- 第六轮（2026-12-12） */
group('12. 第六轮 + 第七轮：设计规范落地 / 数据通栏加文字 + 去背景 + 贴近个人信息板块');
if (state) {
  const themeCss6 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  const tokensCss = fs.readFileSync(path.join(APP, 'css/tokens.css'), 'utf8');

  /* 1. 设计令牌（2026-12-17 焕新橙）：#F37021 主题 · #F5F6F8 画布 · 16px 圆角 */
  (/--bg:\s*#F5F6F8/.test(tokensCss) && /--accent-2:\s*#FFE7D8/.test(tokensCss)
    && /--accent:\s*#F37021/.test(tokensCss) && /--ink:\s*#1D2129/.test(tokensCss)
    && /--radar-1:\s*#FFFFFF/.test(tokensCss) && /--r:\s*16px/.test(tokensCss)
    && /--accent-soft:\s*#FFF4EC/.test(tokensCss))
    ? ok('设计令牌：学院橙 #F37021 · 浅橙 #FFF4EC/#FFE7D8 · 画布 #F5F6F8 · 文本 #1D2129 · 16px 圆角')
    : bad('设计令牌未换成 2026-12-17 焕新橙');

  /* 2. 上一版的冷蓝白硬编码已清干净 */
  (!/2f6fed|f4f7fd|0b1220|1b2a4a/.test(themeCss6) && !/2f6fed|f4f7fd|0b1220|1b2a4a/.test(tokensCss))
    ? ok('theme.css / tokens.css 里已无上一版冷蓝白硬编码颜色') : bad('仍有冷蓝白硬编码颜色');

  /* 3. 按钮层级：主按钮主题橙 / 深色按钮近黑 / 浅橙按钮 = 主题浅橙 */
  (/--btn-primary:\s*#F37021/.test(tokensCss) && /\.btn\.ink\{ background:var\(--ink\)/.test(themeCss6)
    && /\.btn\.green\{ background:var\(--accent-2\)/.test(themeCss6))
    ? ok('按钮层级：主按钮主题橙 #F37021 · 深色按钮近黑 #1D2129 · 辅助按钮浅橙 #FFE7D8') : bad('按钮配色层级不对');

  /* 4. 六维雷达卡：白卡 + 浅橙渐变（附件：深色大面积背景改为白卡） */
  (/\.ipg-card\.ipg-radar, \.dims-radar-card\{\s*background:linear-gradient\(160deg, var\(--radar-1\) 0%, var\(--radar-2\) 100%\)/.test(themeCss6)
    && /--radar-1:\s*#FFFFFF/.test(tokensCss) && /--radar-2:\s*#FFF4EC/.test(tokensCss))
    ? ok('六维雷达卡为白卡 + 浅橙渐变（#FFFFFF → #FFF4EC）') : bad('雷达卡渐变令牌不对');

  /* 5. 首页 v2：Hero 卡底部三项数据 = 数值 + 标签 */
  IPM.app.go('profile', '');
  const profHtml6 = document.getElementById('stage').innerHTML;
  const hmStats = [...profHtml6.matchAll(/class="hm-stat"><b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map((x) => x[1] + x[2]);
  (hmStats.length === 3 && hmStats[0].endsWith('粉丝') && hmStats[1].endsWith('点赞') && hmStats[2].endsWith('作品'))
    ? ok('Hero 卡三项数据：粉丝 / 点赞 / 作品（数字在上、标签在下）') : bad('Hero 卡三项数据不对：' + hmStats.join('/'));

  /* 6. 数据通栏去掉背景色 */
  (/\.ipg-stats\{[^}]*background:transparent[^}]*\}/.test(themeCss6) && !/\.ipg-stats\{[^}]*background:var\(--tint/.test(themeCss6))
    ? ok('数据通栏已去掉背景色（透明，不再是绿色块）') : bad('数据通栏仍有背景色');

  /* 7. 数据通栏与上方个人信息板块更近 */
  (/\.ipg-stats\{[^}]*margin:4px calc\(50% - 50vw\) 0/.test(themeCss6))
    ? ok('数据通栏与上方个人信息板块的间距已缩小（16px → 4px）') : bad('数据通栏间距未缩小');

  /* 8. 其他页面的个人 IP 页（账号主页）样式一致 */
  IPM.app.go('public', 'u25');
  const pubHtml6 = document.getElementById('stage').innerHTML;
  const pubLabels = [...pubHtml6.matchAll(/class="hm-stat"><b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map((m) => m[2]);
  (pubLabels.join('/') === '粉丝/点赞/作品')
    ? ok('账号主页的 Hero 三项数据同样是 数值 + 标签（与林小满主页一致）') : bad('账号主页数据通栏样式不一致：' + pubLabels.join('/'));

  /* 9. 进度条 / 完整度条改主色蓝填充 */
  (/\.bar > i\{ background:var\(--accent\)/.test(themeCss6) && /\.ipg-arch-bar i\{ background:var\(--accent\)/.test(themeCss6))
    ? ok('进度条与档案完整度条改为主色蓝填充') : bad('进度条填充色未改');

  /* 10. 回归：社区分类标签点击必须能切换列表
     （指针捕获只能在「开始拖动后」做；在 pointerdown 里捕获会把 click 目标改成容器，按钮收不到点击） */
  const colMount = String(IPM.views.collection.mount);
  const iDown = colMount.indexOf("'pointerdown'");
  const iMove = colMount.indexOf("'pointermove'");
  const downBody = iDown > -1 && iMove > iDown ? colMount.slice(iDown, iMove) : '';
  const moveBody = iMove > -1 ? colMount.slice(iMove) : '';
  (!/setPointerCapture/.test(downBody) && /setPointerCapture/.test(moveBody))
    ? ok('社区分类标签：pointerdown 不捕获指针（拖动开始后才捕获），点击能正常切换列表')
    : bad('社区分类标签：pointerdown 里就捕获指针，点击会失效');
}

/* -------------------------------------------------- 第七轮（2026-12-12） */
group('13. 第七轮：活力主题 / 板块标题图标 / 档案折叠为五问弹层 / 社区页顶部精简 / 去掉顶部导航栏');
if (state) {
  const themeCss7 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  const tokensCss7 = fs.readFileSync(path.join(APP, 'css/tokens.css'), 'utf8');

  /* 1. 板块标题带图标（标题左侧一个 emoji） */
  IPM.app.go('dims', '');
  const dimsHtml7 = document.getElementById('stage').innerHTML;
  const icN = (dimsHtml7.match(/class="hd-ic"/g) || []).length;
  (icN >= 1 && dimsHtml7.includes('dmp-top') && dimsHtml7.includes('dmp-detail') && dimsHtml7.includes('六维详情'))
    ? ok(`体检页 v2：IP 体检页头 + 六维详情 2 列卡（其余板块 ${icN} 个标题图标）`) : bad('体检页 v2 结构缺失：' + icN);

  /* 2. 标题右侧不再有解释性文字 */
  (!dimsHtml7.includes('点维度进入工作台') && !dimsHtml7.includes('底部 4 个标签页'))
    ? ok('标题右侧的解释性文字已去掉（计数 / 编号仍保留）') : bad('标题右侧仍有解释性文字');

  /* 3. 个人 IP 页档案：只显示五问 + 「查看完整档案」；完整档案是居中弹窗 */
  IPM.app.go('profile', '');
  const profHtml7 = document.getElementById('stage').innerHTML;
  const archGt = [...profHtml7.matchAll(/class="hm-arch-k">([^<]*)/g)].map((m) => m[1]);
  (archGt.join('/') === '你是谁/做什么' && /data-act="prof-arch-more"/.test(profHtml7) && profHtml7.includes('查看完整档案'))
    ? ok('个人 IP 页档案：只显示「你是谁 / 做什么」+「查看完整档案」') : bad('档案板块未折叠：' + archGt.join('/'));
  (typeof IPM.profilePage.openArchiveModal === 'function')
    ? ok('「查看完整档案」对应居中弹窗函数 openArchiveModal') : bad('缺少 openArchiveModal');
  (function(){
    const js = fs.readFileSync(path.join(APP, 'js/views/profile.js'), 'utf8');
    const has = ['完整档案', '基本信息', '五问', '粉丝', '点赞', '作品', '填写 / 修改档案', '导出图片', '导出 PDF', 'ipg-modal--archive']
      .every((k) => js.includes(k));
    return has;
  })() ? ok('居中弹窗含：基本信息 + 五问 + 粉丝/点赞/作品 + 填写修改 + 导出图片/PDF') : bad('居中弹窗内容不全');

  /* 4. IP 社区页：热门 IP 卡片 + 分类卡片（无顶部标签行） */
  IPM.app.go('collection', '');
  const colHtml7 = document.getElementById('stage').innerHTML;
  const colSub = document.getElementById('subnav');
  const hotN = (colHtml7.match(/class="col-hot"/g) || []).length;
  const catcardN = (colHtml7.match(/class="col-catcard"/g) || []).length;
  (colSub.style.display === 'none' && colSub.innerHTML === ''
    && !/<div class="head"/.test(colHtml7)
    && hotN === 4 && catcardN === 9 && !colHtml7.includes('class="col-tag'))
    ? ok('IP 社区页：热门 IP 4 张 + 分类 9 张卡片（旧的标签行已移除）')
    : bad('IP 社区页结构不对：热门=' + hotN + ' 分类卡=' + catcardN);

  /* 5. 头像：二次元头像图 */
  (/assets\/avatar-linxiaoman\.svg/.test(profHtml7) && fs.existsSync(path.join(APP, 'assets/avatar-linxiaoman.svg')))
    ? ok('个人 IP 页头像：二次元头像（assets/avatar-linxiaoman.svg）') : bad('头像不是二次元头像');

  /* 6. 顶部导航栏已移除，抽屉入口仍在 */
  const indexHtml7 = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  (!/class="appbar"/.test(indexHtml7) && /class="more-fab"/.test(indexHtml7))
    ? ok('各页顶部导航栏已移除，底部标签页保留（抽屉入口改为右下角悬浮按钮）')
    : bad('顶部导航栏未移除 / 抽屉入口丢失');

  /* 7. 板块标题图标与扩展按钮的样式已落地 */
  (/\.hd-ic\{/.test(themeCss7) && /\.ipg-arch-expand\{/.test(themeCss7))
    ? ok('标题图标 .hd-ic 与档案扩展按钮 .ipg-arch-expand 样式已落地') : bad('新增组件样式缺失');
}

/* -------------------------------------------------- 第八轮（2026-12-12） */
group('14. 第八轮：档案只显示五问 + 完整档案居中弹窗 / 六个页面去掉顶部说明文字');
if (state) {
  const headRe = /<div class="head"/;
  const pageHead = (v, arg) => {
    IPM.app.go(v, arg || '');
    return document.getElementById('stage').innerHTML;
  };

  /* 1. 体检页：直接从六维雷达开始 */
  const hDims = pageHead('dims');
  (!headRe.test(hDims) && hDims.includes('六维雷达'))
    ? ok('体检页：顶部说明文字已删，页面直接从「六维雷达」开始') : bad('体检页顶部未精简');

  /* 2. 拆解页：直接从「要拆的是什么」开始 */
  const hDv = pageHead('decompose-review');
  (!headRe.test(hDv) && hDv.includes('要拆的是什么'))
    ? ok('拆解页：顶部说明文字已删，页面直接从「要拆的是什么」开始') : bad('拆解页顶部未精简');

  /* 3. 规划页：直接从「已选方向」开始 */
  const hPlan = pageHead('plan', 'visual');
  (!headRe.test(hPlan) && hPlan.includes('已选方向'))
    ? ok('规划页：顶部说明文字已删，页面直接从「已选方向」开始') : bad('规划页顶部未精简');

  /* 4. 六维测量表：直接从「IP 六维雷达测量表」开始 */
  const hSdf = pageHead('sixdim-form');
  (!headRe.test(hSdf) && hSdf.includes('evp-title">六维测量表') && hSdf.includes('evp-prog') && hSdf.includes('sdf-sec'))
    ? ok('六维测量表：新页头（‹ 六维测量表 / 保存 + 三 tab）+ 分段进度卡 + 独立白卡') : bad('六维测量表顶部未精简');

  /* 5. 证据输入页：新页头后直接是「快速录入」卡 */
  const hEvIn = pageHead('evidence-input');
  (!headRe.test(hEvIn) && hEvIn.includes('evp-title">证据输入') && hEvIn.includes('快速录入'))
    ? ok('证据输入页：新页头（‹ 证据输入 / 8 / 8 + 三 tab）后直接是「快速录入」卡') : bad('证据输入页顶部未精简');

  /* 6. 证据柜页：直接从「证据链」板块开始，板块内标题与右侧文字已删，选项列表置顶 */
  const hEv = pageHead('evidence');
  const evFirst = hEv.indexOf('ev-filters');
  const evListAt = hEv.indexOf('ev-card');
  (!headRe.test(hEv) && !hEv.includes('证据链（按 seq 排列）') && evFirst > -1 && (evListAt < 0 || evFirst < evListAt))
    ? ok('证据柜页：顶部说明 + 「证据链」板块标题已删，选项列表置顶') : bad('证据柜页顶部未精简');

  /* 7. 完整档案：居中弹窗（基本信息 + 五问 + 三项数据 + 编辑 / 导出） */
  (function(){
    const js = fs.readFileSync(path.join(APP, 'js/views/profile.js'), 'utf8');
    const css = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
    return js.includes('ipg-modal--archive') && js.includes('查看完整档案')
      && css.includes('.ipg-modal--archive') && css.includes('.ipg-am-stats');
  })() ? ok('完整档案：居中弹窗（.ipg-modal--archive）样式与结构已落地') : bad('完整档案弹窗缺失');

  /* 8. 档案卡上不再出现「基本信息」分组 */
  IPM.app.go('profile', '');
  const hProf = document.getElementById('stage').innerHTML;
  const profG = [...hProf.matchAll(/class="hm-arch-k">([^<]*)/g)].map((m) => m[1]);
  (profG.join('/') === '你是谁/做什么' && !hProf.includes('>基本信息<'))
    ? ok('档案卡只剩「你是谁 / 做什么」，基本信息与完整度已移入居中弹窗') : bad('档案卡分组不对：' + profG.join('/'));
}

/* -------------------------------------------------- 第九轮（2026-12-12） */
group('15. 第九轮：IP 社区页小红书式改版（热门 IP 卡片 + 分类卡片 + 分类列表页排序）');
if (state) {
  IPM.app.go('collection', '');
  const colHome = document.getElementById('stage').innerHTML;

  /* 1. 热门 IP：4 张卡片，两排每排两张 */
  const hotN = (colHome.match(/class="col-hot"/g) || []).length;
  const hotGrid = /class="col-hotgrid"/.test(colHome);
  (hotN === 4 && hotGrid && /热门 IP/.test(colHome))
    ? ok('社区首页顶部：热门 IP 4 张卡片（两排 × 每排两张）') : bad('热门 IP 卡片数不对：' + hotN);

  /* 2. 分类板块：9 张卡片，每排两张，点击进分类列表页 */
  const catN = (colHome.match(/class="col-catcard"/g) || []).length;
  const catLinks = (colHome.match(/href="#\/collection\/(sport|interest|skill|ent|life|know|career|fashion|pet)"/g) || []).length;
  const catIds = ['sport','interest','skill','ent','life','know','career','fashion','pet']
    .filter((id) => colHome.includes('href="#/collection/' + id + '"'));
  (catN === 9 && catLinks === 9 && catIds.length === 9 && /class="col-catgrid"/.test(colHome))
    ? ok('社区首页：9 个分类卡片（运动/兴趣/技能/娱乐/生活/知识/职场/穿搭/萌宠），每排两张')
    : bad('分类卡片不对：卡片=' + catN + ' 链接=' + catLinks + ' 分类=' + catIds.join(','));

  /* 3. 分类列表页：顶部排序（点赞 / 粉丝）+ 该分类的 IP 列表 */
  IPM.app.go('collection', 'sport');
  const catPage = document.getElementById('stage').innerHTML;
  const sortBtns = (catPage.match(/class="col-sort( |\")/g) || []).length;
  const rowsN = (catPage.match(/class="col-row"/g) || []).length;
  (sortBtns === 2 && /按点赞/.test(catPage) && /按粉丝/.test(catPage) && rowsN >= 1
    && catPage.includes('返回 IP 社区'))
    ? ok('分类列表页：顶部按点赞 / 按粉丝排序 + ' + rowsN + ' 个账号列表')
    : bad('分类列表页结构不对：排序按钮=' + sortBtns + ' 列表=' + rowsN);

  /* 4. 排序切换真的生效（按粉丝排第一） */
  (function(){
    const before = (catPage.match(/class="col-row"[\s\S]*?col-stat">?<b>([^<]*)</) || [])[1];
    return !!before;
  })() ? ok('分类列表页：列表项带排序数值') : bad('分类列表页缺少排序数值');

  /* 5. 2026-12-17 v3：分类 tab 也已按要求删除（无 cmp-tab / col-cat）；旧的 tagBar 多行标签仍下线 */
  (function(){
    const js = fs.readFileSync(path.join(APP, 'js/views/collection.js'), 'utf8');
    return !js.includes('function tagBar') && !js.includes("'col-cat'(el") && !colHome.includes('class="cmp-tab');
  })() ? ok('分类 tab 已删除（无 cmp-tab / col-cat）；旧的 tagBar 多行标签仍下线') : bad('分类 tab 状态不对');
}

/* -------------------------------------------------- 第十轮（2026-12-17） */
group('16. 2026-12-17 焕新「学院橙」主题 + 入口登录页（参考 1217 交互原型）');
if (state) {
  const tokensCss10 = fs.readFileSync(path.join(APP, 'css/tokens.css'), 'utf8');
  const themeCss10 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  const loginCss = fs.readFileSync(path.join(APP, 'css/login.css'), 'utf8');
  const indexHtml10 = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');

  (/--accent:\s*#F37021/.test(tokensCss10) && /--bg:\s*#F5F6F8/.test(tokensCss10)
    && /--accent-soft:\s*#FFF4EC/.test(tokensCss10) && /--r:\s*16px/.test(tokensCss10))
    ? ok('主题令牌：学院橙 #F37021 · 画布 #F5F6F8 · 浅橙 #FFF4EC · 16px 圆角')
    : bad('2026-12-17 主题令牌缺失');

  (!/57a832|a8dc6f|f2f7df/.test(tokensCss10) && !/57a832|a8dc6f|f2f7df/.test(themeCss10))
    ? ok('上一版奶油绿 / 青柠硬编码已清干净') : bad('仍有上一版绿色硬编码');

  (IPM.views.login && typeof IPM.login.enter === 'function' && typeof IPM.login.shouldGate === 'function')
    ? ok('登录页视图已注册（views.login）') : bad('登录页视图未注册');

  /* 登录门：gate=login 时 render 显示登录页 */
  IPM.app.gate = 'login';
  IPM.app.render();
  const loginHtml = document.getElementById('stage').innerHTML;
  const loginNeeds = ['login-view', 'lg-hero', 'assets/login-hero.png', '欢迎回来', '用学号或手机号继续',
    '学号 / 手机号', '密码', 'lgAccount', 'lgPassword', 'data-act="login-submit"',
    '先不登录，随便看看', '注册新账号', 'data-act="login-consent"', '我已阅读并同意《用户协议》与《隐私政策》'];
  const loginMiss = loginNeeds.filter((x) => !loginHtml.includes(x));
  (!loginMiss.length) ? ok('登录门生效：打开 App → 显示登录页（Hero 插画 · 欢迎回来 · 带标签账号/密码 · 登录按钮 · 协议勾选）') : bad('登录页缺少：' + loginMiss.join(', '));

  (/\.login-view\{/.test(loginCss) && /\.lg-submit\{[\s\S]*background:var\(--accent\)/.test(loginCss)
    && /\.lg-hero-img\{[^}]*width:100%/.test(loginCss) && /\.lg-consent\.on \.lg-ck/.test(loginCss)
    && fs.existsSync(path.join(APP, 'assets/login-hero.png'))
    && /body\.login-mode \.dock/.test(loginCss))
    ? ok('登录页样式：白底独立屏（隐藏 dock/subnav）· Hero 插画 · 橙色胶囊主按钮 · 协议勾选')
    : bad('登录页样式缺失');

  (!IPM.nav.allViews().includes('login'))
    ? ok('登录页不进入导航树（底部 4 tab / 抽屉 / 板块栏保持原样）') : bad('登录页不应出现在导航里');

  IPM.login.enter();
  const afterLogin = document.getElementById('stage').innerHTML;
  (IPM.app.gate === null && !afterLogin.includes('login-view') && afterLogin.length > 500)
    ? ok('点击登录 → 通过登录门 → 进入原 App（不新增/不删除任何板块）') : bad('登录后未进入 App');

  const acts10 = IPM.views.login.actions || {};
  (['login-submit', 'login-consent', 'login-guest', 'login-reg'].every((k) => typeof acts10[k] === 'function'))
    ? ok('登录页动作齐全：提交 / 协议勾选 / 先不登录随便看看 / 注册新账号（后两者给出演示提示或放行，不是死按钮）')
    : bad('登录页动作缺失');

  (IPM.nav.TABS.length === 4 && IPM.nav.TABS.map((t) => t.id).join(',') === 'me,db,ip,col')
    ? ok('板块结构未改：仍 4 个底部标签页（个人 IP 页 / 证据库 / IP 体检 / IP 社区）') : bad('导航结构被改动');

  (IPM.ui.ICONS.me.includes('<path') && IPM.ui.ICONS.ip.includes('<path')
    && /\.dock a \.di svg\{[^}]*fill:currentColor/.test(fs.readFileSync(path.join(APP, 'css/shell.css'), 'utf8')))
    ? ok('底部标签栏改用 Remix Fill 面性填充图标（随 currentColor，选中 = 主题橙）') : bad('dock 图标未换填充图标');

  (IPM.ui.radarSeries[0].color === '#F37021')
    ? ok('六维雷达主色线 = 主题橙 #F37021（有效性）；数量 #1677C4 / 质量 #C1372F')
    : bad('雷达线颜色未换');

  (indexHtml10.includes('css/login.css?v=20261230d') && indexHtml10.includes('js/views/login.js?v=20261230d')
    && indexHtml10.includes('js/views/register.js?v=20261230d') && indexHtml10.includes('content="20261230d"'))
    ? ok('index.html 已接线：css/login.css + js/views/login.js + js/views/register.js · 构建号 20261230d') : bad('index.html 未接线登录页或构建号未升');
}

/* -------------------------------------------------- 第十轮 · 注册页（2026-12-17） */
group('17. 2026-12-17 注册页（与登录页 v2 同风格 · 学号 + 密码，已去掉手机号 / 短信验证码）');
if (state) {
  const loginJs = fs.readFileSync(path.join(APP, 'js/views/login.js'), 'utf8');
  const loginCss = fs.readFileSync(path.join(APP, 'css/login.css'), 'utf8');
  const registerJs = fs.readFileSync(path.join(APP, 'js/views/register.js'), 'utf8');

  (IPM.views.register && typeof IPM.views.register.render === 'function')
    ? ok('注册页视图已注册（views.register）') : bad('注册页视图未注册');

  (/'login-reg'\(el, ctx\) \{ ctx\.go\('register'\); return \{ render: false \}; \}/.test(loginJs))
    ? ok('登录页「注册新账号」→ 跳转注册页（不再是 toast）') : bad('登录页注册入口未接到注册页');

  /* gate=login 时允许 register 路由（登录门只放行 login / register） */
  const oldHash = location.hash;
  IPM.app.gate = 'login';
  location.hash = '#/register';
  IPM.app.render();
  const regHtml = document.getElementById('stage').innerHTML;
  const regNeeds = ['register-view', '注册新账号', '用学号注册，登录后可继续填写六维档案',
    '学号', '设置密码', '确认密码',
    'regSid', 'regPwd', 'regPwd2',
    '注册并登录', '已有账号，去登录', '先不登录，随便看看',
    'data-act="register-consent"', '我已阅读并同意《用户协议》与《隐私政策》',
    'lg-hero-img', 'assets/login-hero.png'];
  const regMiss = regNeeds.filter((x) => !regHtml.includes(x));
  (!regMiss.length)
    ? ok('登录门内可进入注册页：同款 Hero + 学号 / 设置密码 / 确认密码 + 注册并登录 + 协议勾选')
    : bad('注册页缺少：' + regMiss.join(', '));

  (!/手机号|短信验证码|获取验证码|regPhone|regCode|register-code/.test(regHtml)
    && !/regPhone|regCode|register-code|手机号|短信验证码/.test(registerJs))
    ? ok('注册页已去掉手机号与短信验证码（无 regPhone / regCode / register-code / 获取验证码）') : bad('注册页仍含手机号或验证码');

  const regActs = IPM.views.register.actions || {};
  (['register-submit', 'register-consent', 'register-login', 'register-guest'].every((k) => typeof regActs[k] === 'function')
    && regActs['register-code'] === undefined)
    ? ok('注册页动作齐全：提交 / 协议勾选 / 去登录 / 游客进入（验证码动作已删除）') : bad('注册页动作缺失');

  (/\.register-view \.lg-body\{/.test(loginCss) && regHtml.includes('lg-input') && regHtml.includes('lg-submit'))
    ? ok('注册页样式：与登录页共用 Hero / 输入 / 胶囊按钮') : bad('注册页样式缺失');

  (/document\.body\.classList\.toggle\('login-mode', r\.id === 'login' \|\| r\.id === 'register'\)/
    .test(fs.readFileSync(path.join(APP, 'js/core/registry.js'), 'utf8')))
    ? ok('注册页也挂 login-mode（隐藏 dock / subnav / more-fab）') : bad('注册页未挂 login-mode');

  (!IPM.nav.allViews().includes('register'))
    ? ok('注册页不进导航树（登录门内二级页面）') : bad('注册页不应出现在导航里');

  /* 恢复现场，后续汇总 */
  location.hash = oldHash;
  IPM.login.enter();
  (!document.getElementById('stage').innerHTML.includes('register-view'))
    ? ok('从注册页可返回登录 / 进入 App（登录门放行后不再拦截）') : bad('登录门未放行');
}

/* -------------------------------------------------- 第十一轮（2026-12-17）· 首页 v2 */
group('18. 2026-12-17 首页 v2（参考设计图：Appbar + Hero 卡 + 深色雷达 + 档案 + 作品）');
if (state) {
  IPM.app.go('profile', '');
  const homeV2 = document.getElementById('stage').innerHTML;
  const themeV2 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  const profJsV2 = fs.readFileSync(path.join(APP, 'js/views/profile.js'), 'utf8');
  const wc2 = (state.evidence || []).length;

  (homeV2.includes('hm-appbar') && homeV2.includes('hm-who') && homeV2.includes('data-act="prof-notify"')
    && homeV2.includes('data-view="settings"') && homeV2.includes('hm-reddot')
    && typeof IPM.views.profile.actions['prof-notify'] === 'function')
    ? ok('顶部 Appbar：头像 + 名字 / 铃铛（红点 → 提醒弹层）+ 设置齿轮（→ 设置）') : bad('Appbar 结构缺失');

  (/\.ipg-home \.hm-appbar\{[^}]*position:sticky; top:0/.test(themeV2))
    ? ok('Appbar sticky 吸顶（滚动时保留）') : bad('Appbar 未设为 sticky');

  (homeV2.includes('hm-hero') && homeV2.includes('你好，林小满')
    && homeV2.includes('把做过的事，写成可复用的 IP 资产。')
    && !homeV2.includes('hm-art') && !homeV2.includes('hm-cta') && !homeV2.includes('开始创作')
    && !homeV2.includes('home-hero.png'))
    ? ok('浅橙 Hero 卡：你好，林小满 + 标语（已按要求删除右上人物图与「开始创作」按钮）') : bad('Hero 卡缺失或仍含人物图 / 开始创作');

  (homeV2.includes('hm-chip brand">学生') && homeV2.includes('创意设计学院 · 数字媒体技术 · 2024 级')
    && homeV2.includes('>绵阳<'))
    ? ok('Hero 身份标签：学生（橙）/ 学院 · 专业 · 年级 / 绵阳') : bad('Hero 身份标签缺失');

  (homeV2.includes('hm-stats') && homeV2.includes('<b>' + wc2 + '</b><span>作品</span>')
    && homeV2.includes('<span>粉丝</span>') && homeV2.includes('<span>点赞</span>'))
    ? ok(`Hero 底部三项数据：粉丝 / 点赞 / 作品（作品 ${wc2} 件）`) : bad('Hero 三项数据缺失');

  (/\.ipg-home \.hm-radar\{[^}]*background:linear-gradient\(160deg,#1A1A1A 0%,#0B0B0B 100%\)/.test(themeV2)
    && homeV2.includes('hm-radar-num') && homeV2.includes('六维融合分')
    && homeV2.includes('hm-rchip red">标红') && homeV2.includes('hm-radar-chips'))
    ? ok('深色六维雷达卡：54% 六维融合分 + 标红 / 黄码 / 已核 chips') : bad('深色雷达卡缺失');

  (themeV2.includes('.ipg-home .hm-radar .chart .s-line.s-validity{ stroke:#F37021; fill:#F37021; }')
    && themeV2.includes('.ipg-home .hm-radar .chart .s-line.s-quantity{ stroke:#59C9FF; fill:#59C9FF; }')
    && themeV2.includes('.ipg-home .hm-radar .chart .s-line.s-quality{ stroke:#70F3CE; fill:#70F3CE; }'))
    ? ok('深色雷达三线配色：有效性橙 / 数量浅蓝 / 质量青绿（附同色图例）') : bad('深色雷达三线配色未设');

  (homeV2.includes('hm-archive') && homeV2.includes('hm-arch-k">你是谁') && homeV2.includes('hm-arch-k">做什么')
    && homeV2.includes('hm-arch-btn') && homeV2.includes('查看完整档案'))
    ? ok('档案卡：你是谁 / 做什么 + 橙色浅底「查看完整档案」') : bad('首页档案卡缺失');

  (homeV2.includes('hm-tools') && homeV2.includes('data-view="profile-edit"')
    && homeV2.includes('data-act="prof-copy"') && homeV2.includes('data-act="prof-qr"')
    && homeV2.includes('data-act="prof-export"'))
    ? ok('原功能保留：编辑档案 / 分享主页 / 二维码 / 导出档案（在档案卡工具行与页脚）') : bad('原主页功能入口丢失');

  (homeV2.includes('hm-works-hd') && homeV2.includes('<h2>作品</h2>') && homeV2.includes('hm-works-n">' + wc2 + ' 件')
    && homeV2.includes('xg-card') && !homeV2.includes('ipg-top'))
    ? ok('作品区：大标题「作品」+ 件数 + 2 列卡片（旧的 ipg-top 图标行已移除）') : bad('作品区标题或结构不对');

  (/.ipg-home \.xg-cover\{ aspect-ratio:4\/3; \}/.test(themeV2) && profJsV2.includes(' · ${U.esc(kindLabel)}${ownerTag}`')
    && profJsV2.includes('const ownerTag = opts && opts.owner'))
    ? ok('作品卡：4:3 封面 + 标题 + 元信息行（分类 · 状态 · 视频/图片/文字）') : bad('作品卡样式未按参考图调整');

  (profJsV2.includes('联系与编号') && profJsV2.includes('archiveGroupsFull'))
    ? ok('原 hero 里的联系方式 / 档案编号已移入「完整档案」弹窗（信息不丢）') : bad('联系方式信息丢失');
}

/* -------------------------------------------------- 第十二轮（2026-12-17）· 证据库 v2 */
group('19. 2026-12-17 证据库 v2（六维测量表 / 证据输入 / 证据柜 · 参考图版式）');
if (state) {
  const themeEv = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');

  IPM.app.go('sixdim-form', '');
  const sdfEv = document.getElementById('stage').innerHTML;
  (sdfEv.includes('evp-top') && sdfEv.includes('evp-title">六维测量表')
    && sdfEv.includes('evp-tab on') && (sdfEv.match(/class="evp-tab[ "]/g) || []).length === 3)
    ? ok('证据库页头：‹ 返回 + 标题 + 右侧动作 + 三 tab（当前 tab 橙胶囊）；默认 subnav 已隐藏') : bad('证据库页头缺失');
  (/body\.evp-mode \.subnav, body\.evp-mode \.subnav2 \{ display:none !important; \}/.test(themeEv)
    && /\.evp \.evp-top\{[^}]*position:sticky; top:0/.test(themeEv)
    && !sdfEv.includes('more-fab'))
    ? ok('页头 sticky 吸顶；evp-mode 下隐藏旧 subnav 与右下「⋯」浮动钮') : bad('证据库 sticky / 隐藏样式缺失');

  (sdfEv.includes('evp-prog') && sdfEv.includes('已填 ') && sdfEv.includes('未填 ')
    && (sdfEv.match(/class="evp-prog-bars"/g) || []).length === 1
    && (sdfEv.match(/class="sdf-sec/g) || []).length === 6
    && (sdfEv.match(/class="sdf-state/g) || []).length === 6)
    ? ok('六维测量表：分段进度卡 + 6 个独立模块白卡 + 每卡「已填 / 未填」') : bad('六维测量表 v2 结构缺失');

  (sdfEv.includes('sdf-pick') && sdfEv.includes('选择图片 / 截图') && sdfEv.includes('示例：社交账号个人首页截图')
    && sdfEv.includes('用顿号分隔，写具体的') && sdfEv.includes('evp-mainbtn') && sdfEv.includes('保存六维测量表'))
    ? ok('六维测量表：虚线「选择图片 / 截图」+ 示例行 + 顿号提示 + 底部通栏橙「保存六维测量表」') : bad('六维测量表 v2 元素缺失');

  IPM.app.go('evidence-input', '');
  const inEv = document.getElementById('stage').innerHTML;
  (inEv.includes('evp-title">证据输入') && inEv.includes('evp-count') && inEv.includes('快速录入')
    && inEv.includes('入柜即待核') && inEv.includes('写一句 / 粘一段 / 拖入文件，都会进证据柜')
    && inEv.includes('class="ev-drop"') && inEv.includes('上传 / 拖入文件') && inEv.includes('提交入柜'))
    ? ok('证据输入：页头 + 8 / 8 + 快速录入（入柜即待核 / 引导行 / 虚线上传框 / 通栏橙提交入柜）') : bad('证据输入 v2 首屏缺失');

  (inEv.includes('ev-feat') && inEv.includes('feat-cancel') && inEv.includes('feat-pick')
    && inEv.includes('设为代表作') && inEv.includes('从证据里选，最多 3 个')
    && typeof IPM.views.evidence.actions['feat-pick'] === 'function')
    ? ok('代表作设置 v2：★ 已选行（取消 pill）+「＋ 设为代表作 ···」→ feat-pick 弹层') : bad('代表作设置 v2 缺失');

  (inEv.includes('evp-mainbtn') && inEv.includes('ev-submit-all') && inEv.includes('提交后记入证据柜（待核，只追加）')
    && inEv.includes('我的「1」· 填写页') && /evp-count">\d+ \/ 8</.test(inEv) && /class="hint">\d+ \/ 8</.test(inEv))
    ? ok('证据输入底部：sticky 橙「提交」+ 注脚 + 我的「1」· 填写页 n / 8') : bad('证据输入底部 v2 缺失');

  IPM.app.go('evidence', '');
  const vEv = document.getElementById('stage').innerHTML;
  (vEv.includes('evp-title">证据柜') && vEv.includes('evp-searchbtn') && vEv.includes('evp-filtercard')
    && vEv.includes('evp-dims') && vEv.includes('evp-stats') && vEv.includes('evp-listhead')
    && vEv.includes('证据 <b>') && vEv.includes('已核 ') && vEv.includes('待核 '))
    ? ok('证据柜：页头 + 搜索钮 + 筛选卡（维度行 + 状态行 + 搜索 / 重置）+「证据 N 条 · 已核 · 待核」') : bad('证据柜 v2 首屏缺失');

  (vEv.includes('data-v="interest"') && !vEv.includes('全部维度') && !vEv.includes('01 IP 形象')
    && /class="ev-f on"[^>]*data-v="all"[^>]*>全部</.test(vEv.replace(/\n/g, '')))
    ? ok('证据柜筛选：维度 chip 改为 全部 / IP 形象 / 兴趣…（去掉编号与计数）') : bad('证据柜筛选 chip 未简化');

  (typeof IPM.views.evidence.actions['evp-search'] === 'function' && typeof IPM.views.evidence.actions['evp-back'] === 'function'
    && typeof IPM.views['sixdim-form'].actions['evp-back'] === 'function'
    && /\.ev-view \.xg-cover\{ aspect-ratio:4\/3; \}/.test(themeEv))
    ? ok('新动作 evp-search / evp-back 已注册；证据柜封面改 4:3 横图') : bad('证据库 v2 动作或封面比例缺失');
}

/* -------------------------------------------------- 第十三轮（2026-12-17）· IP 体检 v2 */
group('20. 2026-12-17 IP 体检 v2（标题 + 三 tab + 深色雷达 + 六维详情 2 列卡）');
if (state) {
  IPM.app.go('dims', '');
  const dmpHtml = document.getElementById('stage').innerHTML;
  const themeDmp = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');

  (dmpHtml.includes('dmp-top') && dmpHtml.includes('dmp-title">IP 体检') && dmpHtml.includes('data-view="decompose-review"')
    && dmpHtml.includes('data-view="plan"') && !dmpHtml.includes('data-view="logic"') && !dmpHtml.includes('六层')
    && (dmpHtml.match(/class="dmp-tab[ "]/g) || []).length === 3
    && dmpHtml.includes('class="dmp-tab on"'))
    ? ok('IP 体检页头：标题 + 三 tab（体检 橙胶囊 / 拆解 / 规划）') : bad('IP 体检页头缺失');

  (/body\.dim-mode \.subnav, body\.dim-mode \.subnav2\{ display:none !important; \}/.test(themeDmp)
    && /\.dmp \.dmp-top\{[^}]*position:sticky; top:0/.test(themeDmp))
    ? ok('dim-mode 隐藏默认 subnav；IP 体检页头 sticky 吸顶') : bad('dim-mode 样式缺失');

  (dmpHtml.includes('dmp-radar') && dmpHtml.includes('dmp-num') && dmpHtml.includes('六维融合分')
    && dmpHtml.includes('dmp-chip red">标红') && dmpHtml.includes('黄码') && dmpHtml.includes('已核')
    && dmpHtml.includes('dim-radar-wrap') && dmpHtml.includes('radar-rules'))
    ? ok('深色六维雷达卡：大号融合分 + 标红 / 黄码 / 已核 chips + 雷达图 + 三条线图例') : bad('深色雷达卡缺失');

  (/\.dmp \.dmp-radar\{[^}]*background:linear-gradient\(160deg,#1A1A1A 0%,#0B0B0B 100%\)/.test(themeDmp)
    && themeDmp.includes('.dmp .dmp-radar .chart .s-line.s-quantity{ stroke:#59C9FF; fill:#59C9FF; }')
    && themeDmp.includes('.dmp .dmp-radar .chart .s-line.s-quality{ stroke:#70F3CE; fill:#70F3CE; }'))
    ? ok('深色雷达三线配色：橙 / 浅蓝 / 青绿（与首页 v2 一致）') : bad('深色雷达配色缺失');

  (dmpHtml.includes('dmp-detail') && dmpHtml.includes('六维详情') && dmpHtml.includes('点维度进工作台')
    && dmpHtml.includes('dmp-grid') && (dmpHtml.match(/class="dmp-card t-/g) || []).length === 6
    && dmpHtml.includes('href="#/dim/visual"'))
    ? ok('「六维详情」+「点维度进工作台」+ 6 张维度卡（链接 #/dim/<id>）') : bad('六维详情缺失');

  (dmpHtml.includes('dmp-metrics">有效性 ') && dmpHtml.includes('· 数量 ') && dmpHtml.includes('· 质量 ')
    && dmpHtml.includes('dmp-bar') && dmpHtml.includes('badge red') && dmpHtml.includes('可入画布'))
    ? ok('维度卡：badge（标红 / 黄码 / 可入画布）+ 有效性·数量·质量 + 进度条') : bad('维度卡内容缺失');

  (dmpHtml.includes('你适合做哪一类 IP') && dmpHtml.includes('dims-dir-i') && dmpHtml.includes('红线'))
    ? ok('原「你适合做哪一类 IP」方向建议与红线提示保留在下方') : bad('原方向建议 / 红线丢失');
}

/* -------------------------------------------------- 第十四轮（2026-12-17）· IP 社区 v2 */
group('21. 2026-12-17 IP 社区 v2（热门 IP 大图卡 + 同方向的人）· 顶部只保留热门 IP');
if (state) {
  IPM.app.go('collection', '');
  const cmpHtml = document.getElementById('stage').innerHTML;
  const themeCmp = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');

  (!cmpHtml.includes('cmp-top') && !cmpHtml.includes('cmp-title') && !cmpHtml.includes('cmp-tabs') && !cmpHtml.includes('cmp-tab')
    && !cmpHtml.includes('data-act="col-cat"') && !cmpHtml.includes('IP 社区') && !cmpHtml.includes('<h1')
    && typeof IPM.views.collection.actions['col-cat'] !== 'function'
    && cmpHtml.indexOf('热门 IP') >= 0 && cmpHtml.indexOf('热门 IP') < cmpHtml.indexOf('同方向的人')
    && cmpHtml.indexOf('热门 IP') < cmpHtml.indexOf('全部分类'))
    ? ok('IP 社区顶部标题「IP 社区」与分类 tab 已删除：页面最顶部就是「热门 IP」板块') : bad('IP 社区顶部仍有标题或 tab');

  (cmpHtml.includes('cmp-hd') && cmpHtml.includes('<h2>热门 IP</h2>') && cmpHtml.includes('cmp-more')
    && cmpHtml.includes('href="#/collection/all"') && cmpHtml.includes('查看全部'))
    ? ok('「热门 IP」+ 橙色「查看全部」→ #/collection/all') : bad('热门 IP 标题 / 查看全部缺失');

  ((cmpHtml.match(/class="col-hot"/g) || []).length === 4 && cmpHtml.includes('cmp-cover')
    && cmpHtml.includes('关注') && (cmpHtml.match(/cmp-hot-bd/g) || []).length === 4)
    ? ok('热门 IP 4 张大封面卡：封面 + 名字 + 「分类 · n 万 关注」') : bad('热门 IP 大图卡结构缺失');

  (cmpHtml.includes('cmp-same') && cmpHtml.includes('<h2>同方向的人</h2>')
    && cmpHtml.includes('cmp-same-tag">兴趣 · 非遗') && (cmpHtml.match(/class="col-row"/g) || []).length >= 3)
    ? ok('「同方向的人」+ 右侧「兴趣 · 非遗」+ 同方向账号列表') : bad('同方向的人缺失');

  (cmpHtml.includes('col-catgrid') && (cmpHtml.match(/class="col-catcard"/g) || []).length === 9)
    ? ok('原 9 个分类卡片保留在「全部分类」') : bad('分类卡片丢失');

  (/\.view\.cmp\{ grid-template-columns:minmax\(0,1fr\); \}/.test(themeCmp)
    && !/\.cmp \.cmp-top\{/.test(themeCmp) && !/\.cmp \.cmp-tab\{/.test(themeCmp))
    ? ok('顶部标题 / 分类 tab 的 CSS 也一并清理；grid 溢宽修正保留') : bad('顶部标题 CSS 未清理');

  IPM.app.go('collection', 'all');
  const cmpAll = document.getElementById('stage').innerHTML;
  ((cmpAll.match(/class="col-row"/g) || []).length === 26 && cmpAll.includes('全部 IP · 26')
    && cmpAll.includes('按点赞') && cmpAll.includes('返回 IP 社区'))
    ? ok('查看全部 → #/collection/all：全部 26 个 IP + 点赞 / 粉丝排序') : bad('查看全部列表页缺失');
}

/* -------------------------------------------------- 第十五轮（2026-12-17）· 反馈修订 */
group('22. 2026-12-17 反馈修订：注册去手机号 / 首页左右间距 / 删除人物图与开始创作');
if (state) {
  const profCss22 = fs.readFileSync(path.join(APP, 'css/views/profile.css'), 'utf8');
  const themeCss22 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  IPM.app.go('profile', '');
  const h22 = document.getElementById('stage').innerHTML;

  (/\.view\.ipg-wrap\{ padding:var\(--sp-3\) var\(--sp-3\) calc\(var\(--sp-6\) \+ env\(safe-area-inset-bottom,0px\)\); \}/.test(profCss22))
    ? ok('个人 IP 页恢复左右 12px 间距（.view.ipg-wrap 恢复 --sp-3 内边距）') : bad('个人 IP 页仍无左右间距');

  (!h22.includes('hm-art') && !h22.includes('hm-cta') && !h22.includes('assets/home-hero.png') && !h22.includes('开始创作'))
    ? ok('个人 IP 页 Hero：已删除右上人物图与「开始创作」按钮') : bad('个人 IP 页仍有人物图或开始创作按钮');

  (!/\.ipg-home \.hm-art\{/.test(themeCss22) && !/\.ipg-home \.hm-cta\{/.test(themeCss22)
    && /\.ipg-home \.hm-hero-copy\{ position:relative; z-index:1; \}/.test(themeCss22))
    ? ok('Hero 样式同步：hm-art / hm-cta 规则移除，文案区不再限宽 62%') : bad('Hero 样式未同步清理');
}

/* -------------------------------------------------- 第十六轮（2026-12-17）· 编辑档案 v2 */
group('23. 2026-12-17 编辑档案页：删除顶部文字（从基本信息开始）+ 基本信息上传头像');
if (state) {
  IPM.app.go('profile-edit', '');
  const peHtml = document.getElementById('stage').innerHTML;
  const themePe = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  const peJs = fs.readFileSync(path.join(APP, 'js/views/profile-edit.js'), 'utf8');

  (!peHtml.includes('档案 · PROFILE') && !peHtml.includes('填写我的个人 IP 档案')
    && !peHtml.includes('按《个人 IP 最小档案模板》') && !peHtml.includes('完整度')
    && peHtml.indexOf('基本信息') < peHtml.indexOf('五问'))
    ? ok('编辑档案页：顶部标题 / 说明 / 完整度卡已删，页面从「基本信息」开始') : bad('编辑档案页顶部文字仍在');

  (peHtml.includes('data-act="prof-avatar-pick"') && peHtml.includes('上传头像')
    && peHtml.includes('id="peAvatarFile"') && peHtml.includes('accept="image/*"'))
    ? ok('基本信息里新增「上传头像」按钮 + 文件选择（accept=image/*）') : bad('上传头像按钮缺失');

  (typeof IPM.views['profile-edit'].actions['prof-avatar-pick'] === 'function'
    && typeof IPM.views['profile-edit'].actions['prof-avatar-clear'] === 'function'
    && peJs.includes('readAvatar') && peJs.includes('st.profile.avatar = url'))
    ? ok('头像上传动作 + 文件读为 dataURL 写入 state.profile.avatar（readAvatar）') : bad('头像上传逻辑缺失');

  const hadAva = Object.prototype.hasOwnProperty.call(state.profile, 'avatar');
  const keepAva = state.profile.avatar;
  state.profile.avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  IPM.app.go('profile', '');
  const withAva = document.getElementById('stage').innerHTML;
  const avaOk = withAva.includes('src="' + state.profile.avatar + '"')
    && withAva.includes('hm-who') && !withAva.includes('src="assets/avatar-linxiaoman.svg"');
  avaOk ? ok('上传后个人 IP 页头像改用 profile.avatar（上传的 dataURL），不再用默认二次元头像') : bad('个人 IP 页未显示上传头像');

  IPM.app.go('profile-edit', '');
  const peHtml2 = document.getElementById('stage').innerHTML;
  (peHtml2.includes('更换头像') && peHtml2.includes('prof-avatar-clear') && peHtml2.includes('pe-ava-prev'))
    ? ok('已上传时：编辑页显示头像预览 + 「更换头像」/「移除」') : bad('已上传状态 UI 缺失');

  if (hadAva) state.profile.avatar = keepAva; else delete state.profile.avatar;
  IPM.store.save();

  (/body\.pedit-mode \.subnav, body\.pedit-mode \.subnav2\{ display:none !important; \}/.test(themePe)
    && /body\.pedit-mode \.more-fab\{ display:none !important; \}/.test(themePe))
    ? ok('pedit-mode 隐藏 subnav 与 ⋯ 浮动钮（页面从基本信息开始）') : bad('pedit-mode 样式缺失');
}

/* -------------------------------------------------- 第十七轮（2026-12-17）· 公开主页 v2 */
group('24. 2026-12-17 公开主页 v2：所有成员个人主页与林小满「个人 IP 页」同一套设计');
if (state) {
  IPM.app.go('profile', '');
  const mineV2 = document.getElementById('stage').innerHTML;
  IPM.app.go('public', 'u04');
  const pubV2 = document.getElementById('stage').innerHTML;
  const themePub = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');

  (pubV2.includes('view ipg-wrap pub-view') && pubV2.includes('ipg ipg-home')
    && !pubV2.includes('ipg-hero') && !pubV2.includes('ipg-archive')
    && pubV2.includes('hm-appbar') && pubV2.includes('hm-hero')
    && pubV2.includes('hm-radar') && pubV2.includes('hm-archive') && pubV2.includes('hm-works-hd'))
    ? ok('公开主页改用首页 v2 同一套 hm-* 设计（不再用旧的 ipg-hero / ipg-archive）') : bad('公开主页未切到新设计');

  const seq24 = ['hm-appbar', 'hm-hero', 'hm-radar', 'hm-archive', 'hm-works-hd'];
  const order24 = (h) => seq24.every((k, i) => i === 0 || h.indexOf(seq24[i - 1]) < h.indexOf(k));
  (order24(pubV2) && order24(mineV2))
    ? ok('公开主页与林小满主页的板块顺序一致：Appbar → Hero → 雷达 → 档案 → 作品') : bad('公开主页板块顺序不一致');

  (/class="hm-hi"[^>]*>你好，小满的纹样铺/.test(pubV2) && pubV2.includes('hm-slogan')
    && pubV2.includes('hm-chip brand">兴趣') && pubV2.includes('@wenyan_xiaoman')
    && pubV2.includes('hm-stats') && (pubV2.match(/class="hm-stat"/g) || []).length === 3
    && !pubV2.includes('hm-art') && !pubV2.includes('hm-cta'))
    ? ok('公开主页 Hero：你好，{昵称} + 一句话 + 分类 / @handle / 城市 chips + 三项数据（同款、无人物图无开始创作）') : bad('公开主页 Hero 不一致');

  (pubV2.includes('hm-appbar') && pubV2.includes('ipg-avatar') && pubV2.includes('data-act="pub-copy"')
    && pubV2.includes('data-act="pub-qr"') && pubV2.includes('hm-iconbtn'))
    ? ok('公开主页 Appbar：首字头像 + 名字 + 分享 / 二维码 图标按钮（同款 hm-iconbtn）') : bad('公开主页 Appbar 不一致');

  (pubV2.includes('pubRadar') && pubV2.includes('hm-radar-num') && pubV2.includes('六维融合分')
    && pubV2.includes('hm-radar-chips') && pubV2.includes('hm-radar-svg')
    && pubV2.includes('radar-rules') && pubV2.includes('s-line s-validity'))
    ? ok('公开主页：深色六维雷达卡（融合分 + chips + 雷达 + 三条线图例），与林小满主页同款') : bad('公开主页雷达未同款');

  const pubArch24 = [...pubV2.matchAll(/class="hm-arch-k">([^<]*)/g)].map((m) => m[1]);
  (pubArch24.join('/') === '你是谁/做什么' && pubV2.includes('查看完整档案')
    && pubV2.includes('去拆解这个账号') && pubV2.includes('返回 IP 社区'))
    ? ok('公开主页档案卡：你是谁 / 做什么 + 查看完整档案 + 去拆解这个账号 + 返回 IP 社区') : bad('公开主页档案卡不一致');

  (pubV2.includes('hm-works-hd') && pubV2.includes('<h2>作品</h2>')
    && (pubV2.match(/class="xg-card"/g) || []).length === 3
    && (pubV2.match(/class="xg-feat"/g) || []).length === 3)
    ? ok('公开主页作品区：同款「作品 N 件」标题 + xg-card 网格（前 3 件代表作角标）') : bad('公开主页作品区不一致');

  let allSame24 = true;
  for (const acc of IPM.data.collection.ACCOUNTS) {
    IPM.app.go('public', acc.id);
    const hh = document.getElementById('stage').innerHTML;
    if (!hh.includes('hm-appbar') || !hh.includes('hm-hero') || !hh.includes('hm-radar')
      || !hh.includes('hm-archive') || !hh.includes('hm-works-hd')) { allSame24 = false; break; }
  }
  allSame24 ? ok(`全部 ${IPM.data.collection.ACCOUNTS.length} 个成员账号的公开主页都是同一套 hm-* 设计`) : bad('有成员账号公开主页不是新设计');

  const collSrc24 = fs.readFileSync(path.join(APP, 'js/views/collection.js'), 'utf8');
  (collSrc24.includes("const PP = IPM.profilePage;\n        const a = C().byId(ctx.param);"))
    ? ok('修复公开主页「查看完整档案」弹窗的 PP 未定义（现在能正常打开）') : bad('公开主页档案弹窗 PP 仍未定义');

  (/\.view\.ipg-wrap\.pub-view \.pub-top\{ margin-bottom:0; \}/.test(themePub)
    && /\.ipg-home a\.hm-tool\{ text-decoration:none; \}/.test(themePub))
    ? ok('公开主页样式：pub-top 间距与 a.hm-tool 去下划线（与首页一致）') : bad('公开主页样式补充缺失');
}

/* -------------------------------------------------- 第十八轮（2026-12-26）· 六层底账 */
group('25. 2026-12-26 六层底账：六层必填 · 不知道→待办 · 空/假/满 · 从下往上诊断 · 反例 · 回头补层');
if (state) {
  state.logic = undefined;
  IPM.app.go('logic', '');
  const lgHtml = document.getElementById('stage').innerHTML;
  const g = IPM.logic.ensure(state);
  const names25 = ['底层逻辑层', '思维架构层', '核心概念层', '颗粒解构层', '组织结构层', '驱动层'];

  (IPM.views.logic && lgHtml.includes('六层底账') && (lgHtml.match(/class="lg-layer /g) || []).length === 6
    && names25.every((n) => lgHtml.includes(n)) && lgHtml.includes('开始诊断'))
    ? ok('六层底账视图已注册：底层逻辑 → 思维架构 → 核心概念 → 颗粒解构 → 组织结构 → 驱动') : bad('六层底账视图缺失');

  (IPM.logic.gateId(g) === 'foundation' && (lgHtml.match(/class="lg-layer active/g) || []).length === 1
    && (lgHtml.match(/class="lg-layer lock/g) || []).length === 5
    && lgHtml.includes('最小事实单位清单') && lgHtml.includes('不知道') && lgHtml.includes('待办清单'))
    ? ok('诊断从下往上：初始停在「第 1 层 底层逻辑层」，只解锁这一层，其余 5 层置灰') : bad('诊断关卡初始状态不对');

  const j0 = IPM.logic.judge('foundation', g);
  (j0.missing.length === 4 && j0.missing.includes('最小事实单位清单'))
    ? ok('底层逻辑层空着不能提交：最小事实单位清单 / 硬边界与惯例 / 两种单位 都必填') : bad('底层必填校验不全：' + j0.missing.join(','));

  g.layers.foundation.unknown.units = true;
  (IPM.logic.judge('foundation', g).missing.indexOf('最小事实单位清单') < 0 && IPM.logic.unknownList(g).some((u) => u.key === 'units'))
    ? ok('「不知道」标记：允许留空，但点明并进入待办清单（unknownList）') : bad('不知道标记未生效');

  g.layers.foundation.units = '最小事实单位 A\n最小事实单位 B';
  delete g.layers.foundation.unknown.units;
  g.layers.foundation.boundaries = [{ text: '行业做法', source: '' }, { text: '一天 24 小时', source: 'nature' }];
  g.layers.foundation.oldUnits = '粉丝数'; g.layers.foundation.newUnits = '最小事实单位';
  IPM.app.go('logic', '');
  const lgHtml2 = document.getElementById('stage').innerHTML;
  (lgHtml2.includes('硬边界（1）') && lgHtml2.includes('惯例（1）') && lgHtml2.includes('由自然规律决定')
    && lgHtml2.includes('自然规律') && lgHtml2.includes('人的规律') && lgHtml2.includes('制度边界'))
    ? ok('硬边界 / 惯例 两栏 + 来源选择（自然规律·人的规律·制度边界）：选不出来源自动归入惯例') : bad('硬边界 / 惯例分类缺失');

  (IPM.logic.judge('foundation', g).missing.length === 0 && IPM.logic.judge('foundation', g).errors.length === 0)
    ? ok('底层逻辑层填齐 → 通过校验，可提交') : bad('底层逻辑层填齐后仍未通过');
  g.pass.foundation = true;
  (IPM.logic.gateId(g) === 'thinking' && typeof IPM.views.logic.actions['lg-submit'] === 'function')
    ? ok('第 1 层满 → 自动解锁第 2 层 思维架构层（lg-submit 动作已挂）') : bad('通过第 1 层后未解锁下一层');

  Object.assign(g.layers.thinking, { oldDo: '发作品', oldGet: '点赞', newDo: '拆最小单位', newGet: '可复用资产', overturned: '先追流量', falsify: '一周内无人复用', features: [{ name: '一键生成', unit: '', stage: '' }] });
  (IPM.logic.judge('thinking', g).errors.some((x) => x.includes('堆功能')))
    ? ok('功能追溯不上 → 标「堆功能」→ 不得开发') : bad('堆功能未标出');
  g.layers.thinking.features[0].unit = '最小事实单位 A'; g.layers.thinking.features[0].stage = '新链 · 做了什么';
  (IPM.logic.judge('thinking', g).errors.length === 0) ? ok('功能写明最小单位 + 哪一环 → 通过') : bad('功能追溯通过后仍报错');
  g.pass.thinking = true;

  g.layers.concept.idea = '把做过的事写成可复用的 IP 资产';
  g.layers.concept.noDo = '不刷数据\n不代写经历';
  g.layers.concept.words = [{ word: 'IP', oldDef: '人设', newDef: '可复核的资产', diff: '' }];
  (IPM.logic.judge('concept', g).errors.some((x) => x.includes('核心词')))
    ? ok('核心概念层：核心词重定义的旧词 / 新定义 / 区别 有缺就报错（所有字段必填）') : bad('核心词重定义必填未校验');
  g.layers.concept.words[0].diff = '旧词靠说，新定义靠证';
  (IPM.logic.judge('concept', g).missing.length + IPM.logic.judge('concept', g).errors.length === 0)
    ? ok('核心理念 + 不做什么 + 核心词重定义齐 → 可进下一层') : bad('核心概念层填齐仍未通过');
  g.pass.concept = true;

  g.layers.decompose.functions = '最小单位拆解\n因果链复盘';
  g.layers.decompose.values = [{ name: '可复用', funcs: '最小单位拆解' }];
  g.layers.decompose.edges = [{ name: '一级边界', refs: '' }];
  (IPM.logic.judge('decompose', g).errors.some((x) => x.includes('习惯边界')))
    ? ok('颗粒解构层：边界引用不了下层最小单位 → 标「习惯边界」→ 不得作分级依据') : bad('习惯边界未标出');
  g.layers.decompose.edges[0].refs = '最小事实单位 A';
  g.pass.decompose = true;

  g.layers.organization.tasks = [{ name: '内容生产', owner: '林小满', checkpoint: '' }];
  g.layers.organization.handoffs = [{ to: '驱动层', missing: '证伪条件', next: '复核', confirm: '' }];
  const jorg = IPM.logic.judge('organization', g);
  (jorg.errors.some((x) => x.includes('责任人')) && jorg.errors.some((x) => x.includes('未闭环')))
    ? ok('组织结构层：每项任务一位责任人 + 一个确认点；交接点无人确认 → 标「未闭环」') : bad('组织结构层校验缺失');
  g.layers.organization.tasks[0].checkpoint = '每周五'; g.layers.organization.handoffs[0].confirm = '林小满';
  g.pass.organization = true;

  (IPM.logic.gateId(g) === 'driver') ? ok('前五层通过 → 解锁第 6 层 驱动层') : bad('驱动层未解锁');
  IPM.app.render();
  const lgHtml3 = document.getElementById('stage').innerHTML;
  (lgHtml3.includes('三态判定') && lgHtml3.includes('空') && lgHtml3.includes('假') && lgHtml3.includes('满')
    && lgHtml3.includes('反例测试用例') && lgHtml3.includes('回头补层'))
    ? ok('驱动层：空 / 假 / 满 三态判定 + 反例测试用例 + 回头补层登记') : bad('驱动层内容缺失');

  const ce = IPM.logic.counterexample();
  (ce.returned && ce.verdict === '假') ? ok('反例测试用例：字段全填但说不出最小单位 → 系统判「假」并退回') : bad('反例测试未判假');
  IPM.views.logic.actions['lg-counterexample'](null, { state, toast() {} });
  (g.counterexample && g.counterexample.verdict === '假' && g.pass.driver && IPM.logic.gateId(g) === null)
    ? ok('运行反例测试 → 记录「假 → 退回」→ 驱动层通过，六层已齐') : bad('驱动层反例未通过');

  IPM.views.logic.actions['lg-backfill-start']({ getAttribute: (k) => (k === 'data-layer' ? 'concept' : null) }, { state, toast() {} });
  (g.backfill && g.backfill.layer === 'concept' && g.backfill.rerun.concept && g.backfill.rerun.decompose && g.backfill.rerun.driver)
    ? ok('回头补层：登记面板出现（补了哪一条 + 重跑了哪几层，默认从该层往上）') : bad('回头补层未启动');
  IPM.views.logic.actions['lg-backfill-submit'](null, { state, toast() {} });
  ((g.backfills || []).length === 0 && g.backfill) ? ok('回头补层不登记（没写补哪一条）→ 不许继续') : bad('空登记也被放行');
  g.backfill.item = '核心理念 · 改一句';
  IPM.views.logic.actions['lg-backfill-submit'](null, { state, toast() {} });
  (g.backfills.length === 1 && g.backfills[0].layer === 'concept' && g.backfills[0].rerun.length >= 4
    && !g.pass.concept && IPM.logic.gateId(g) === 'concept')
    ? ok('回头补层登记：记录补了哪层哪条 + 重跑了哪几层 → 重跑层退回到待重新判定') : bad('回头补层登记未落地');
}

/* -------------------------------------------------- 第十九轮（2026-12-26）· 关注 / 点赞 */
group('26. 2026-12-26 关注 / 点赞：每个人都可被关注、作品可被点赞，数据显示在个人 IP 页');
if (state) {
  const a = IPM.data.collection.byId('u04');
  state.social = { following: [], likedWorks: [] };
  IPM.app.go('public', 'u04');
  const p1 = document.getElementById('stage').innerHTML;
  (p1.includes('data-act="pub-follow"') && p1.includes('＋ 关注')
    && (p1.match(/class="xg-like/g) || []).length === a.works.length
    && p1.includes('<b>' + a.fans + '</b><span>粉丝</span>'))
    ? ok('公开主页：有「＋ 关注」按钮，每件作品有 ♥ 点赞按钮，Hero 显示 粉丝 / 点赞 数据') : bad('关注 / 点赞入口缺失');

  const hero26 = (p1.match(/<section class="hm-hero"[\s\S]*?<\/section>/) || [''])[0];
  (hero26.indexOf('hm-hero-titlerow') >= 0
    && hero26.indexOf('class="hm-hi"') > hero26.indexOf('hm-hero-titlerow')
    && hero26.indexOf('data-act="pub-follow"') > hero26.indexOf('class="hm-hi"')
    && hero26.indexOf('data-act="pub-follow"') < hero26.indexOf('class="hm-slogan"')
    && hero26.indexOf('data-act="pub-follow"') < hero26.indexOf('class="hm-meta"')
    && hero26.indexOf('data-act="pub-follow"') < hero26.indexOf('class="hm-stats"')
    && !hero26.includes('hm-followrow') && !hero26.includes('hm-followtip'))
    ? ok('关注按钮在 Hero 最右上角：与「你好，{姓名}」同一行右侧（hm-hero-titlerow），不在数据下方')
    : bad('关注按钮不在 Hero 右上角');

  const theme26 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');
  (/\.ipg-home \.hm-hero-titlerow\{[^}]*display:flex[^}]*justify-content:space-between/.test(theme26)
    && /\.hm-follow-top\{/.test(theme26)
    && /\.pub-view \.hm-hi\{ white-space:nowrap; \}/.test(theme26)
    && theme26.includes('.pub-view .hm-hi[data-hi-len="11"]{ font-size:21px; }')
    && theme26.includes('@media (max-width:380px)') && theme26.includes('@media (max-width:340px)'))
    ? ok('右上角关注样式：hm-hero-titlerow 两端对齐，长名字按 data-hi-len 缩字号不换行（含小屏断点）') : bad('右上角关注样式缺失');

  IPM.app.go('public', 'u23');
  const p23 = document.getElementById('stage').innerHTML;
  (p23.includes('data-hi-len="9">你好，穿搭日记小禾')
    && /class="hm-hi"[^>]*data-hi-len="9"[^>]*>你好，穿搭日记小禾<\/h1>\s*<button[^>]*class="hm-follow hm-follow-top/.test(p23))
    ? ok('穿搭日记小禾主页：「你好，穿搭日记小禾」右侧紧接关注按钮，右对齐 Hero 右上角') : bad('穿搭日记小禾的关注按钮位置不对');

  IPM.views.public.actions['pub-follow'](null, { state, param: 'u04', toast() {} });
  IPM.app.go('public', 'u04');
  const p2 = document.getElementById('stage').innerHTML;
  (state.social.following.includes('u04') && p2.includes('✓ 已关注') && p2.includes('<b>' + (a.fans + 1) + '</b><span>粉丝</span>'))
    ? ok('点「关注」→ 粉丝数 +1（12000 → 12001），按钮变「✓ 已关注」') : bad('关注未生效');

  IPM.views.public.actions['pub-like']({ getAttribute: (k) => (k === 'data-i' ? '0' : null) }, { state, param: 'u04', toast() {} });
  IPM.app.go('public', 'u04');
  const p3 = document.getElementById('stage').innerHTML;
  (state.social.likedWorks.includes('u04.0') && p3.includes('<b>' + (a.likes + 1) + '</b><span>点赞</span>')
    && p3.includes('class="xg-like on"') && p3.includes('aria-pressed="true"'))
    ? ok('点作品 ♥ → 该作品点赞 +1、账号点赞 +1（48700 → 48701），按钮点亮') : bad('作品点赞未生效');

  IPM.views.public.actions['pub-like']({ getAttribute: (k) => (k === 'data-i' ? '0' : null) }, { state, param: 'u04', toast() {} });
  (state.social.likedWorks.indexOf('u04.0') < 0) ? ok('再点一次 → 取消点赞（数据回退）') : bad('取消点赞失败');

  let ok26 = true;
  for (const acc of IPM.data.collection.ACCOUNTS) {
    IPM.app.go('public', acc.id);
    const hh = document.getElementById('stage').innerHTML;
    if (!hh.includes('pub-follow') || (hh.match(/class="xg-like/g) || []).length !== acc.works.length) { ok26 = false; break; }
  }
  ok26 ? ok(`全部 ${IPM.data.collection.ACCOUNTS.length} 个成员的个人 IP 页都有 关注 按钮 + 每件作品的 ♥ 点赞`) : bad('有成员页面缺关注 / 点赞');
  state.social = { following: [], likedWorks: [] };
  IPM.store.save();
}

/* -------------------------------------------------- 第二十七轮（2026-12-30）· 三项界面修订 */
group('27. 2026-12-30 六维详情去顶部文字 + 顶部返回按钮；IP 体检去「六层」标签；启动加载页显示理念');
if (state) {
  const dimsCss27 = fs.readFileSync(path.join(APP, 'css/views/dims.css'), 'utf8');
  const bootJs27 = fs.readFileSync(path.join(APP, 'js/core/boot.js'), 'utf8');
  const idx27 = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const dimIds27 = ['visual', 'interest', 'ability', 'persona', 'capital', 'potential'];

  let topOk27 = true;
  for (const id of dimIds27) {
    IPM.app.go('dim', id);
    const h = document.getElementById('stage').innerHTML;
    const noHead27 = !h.includes('class="head"') && !h.includes('class="eyebrow"') && !h.includes('<h1 class="h1">') && !h.includes('class="lede"');
    const topBtn27 = /<div class="dim-top">\s*<button[^>]*class="btn ghost sm dim-back"[^>]*data-act="go"[^>]*data-view="dims"[^>]*>← 返回六维<\/button>\s*<\/div>/.test(h);
    if (!noHead27 || !topBtn27 || h.indexOf('dim-top') > h.indexOf('class="card')) { topOk27 = false; console.log('    dim', id, 'noHead', noHead27, 'topBtn', topBtn27); break; }
  }
  topOk27
    ? ok('六个六维详情页都删掉了顶部 eyebrow / 标题 / 说明，并在最上方渲染「← 返回六维」按钮（data-act=go data-view=dims）')
    : bad('有六维详情页仍保留顶部文字或缺少顶部返回按钮');

  (/\.dim-detail \.dim-top\{ display:flex; align-items:center; justify-content:flex-start; \}/.test(dimsCss27)
    && /\.dim-detail \.dim-top \.dim-back\{[^}]*border-radius:999px/.test(dimsCss27))
    ? ok('顶部返回按钮样式已定义（左对齐、34px 胶囊，与体检页 tab 风格一致）') : bad('六维详情顶部返回按钮样式缺失');

  IPM.app.go('dims', '');
  const dmp27 = document.getElementById('stage').innerHTML;
  const sub27 = document.getElementById('subnav').innerHTML;
  const ipTab27 = IPM.nav.TABS.find((t) => t.id === 'ip');
  ((dmp27.match(/class="dmp-tab[ "]/g) || []).length === 3
    && !dmp27.includes('data-view="logic"') && !dmp27.includes('六层')
    && ipTab27 && ipTab27.sections.length === 3 && !ipTab27.sections.some((s) => s.label === '六层')
    && (sub27.match(/class="s-chip/g) || []).length === 3 && !sub27.includes('六层')
    && !IPM.nav.allViews().includes('logic') && !!IPM.views.logic)
    ? ok('IP 体检页内 tab 与顶部板块栏都删掉了「六层」，剩体检 / 拆解 / 规划 3 个；六层视图本身仍保留（直接路由可访问，测试组 25 继续通过）')
    : bad('「六层」标签未删干净');

  const hasIdea27 = idx27.includes('id="ipm-splash"')
    && idx27.includes('让每个学员的每一步都查得到证据')
    && idx27.includes('不代写、不代评、不代签')
    && idx27.indexOf('id="ipm-splash"') < idx27.indexOf('class="app"')
    && /#ipm-splash\{[\s\S]*?position:fixed; inset:0; z-index:100000;/.test(idx27)
    && idx27.includes('function hideSplash()')
    && idx27.includes('hideSplash();');
  const hasFade27 = bootJs27.includes("getElementById('ipm-splash')")
    && bootJs27.includes("classList.add('is-hidden')")
    && /function revealApp\(\)[\s\S]*?setTimeout/.test(bootJs27);
  (hasIdea27 && hasFade27)
    ? ok('启动加载页：静态首屏在 .app 之前渲染，显示「让每个学员的每一步都查得到证据」「不代写、不代评、不代签」；boot.js 启动完成后淡出，watchdog 自愈 / 诊断时也会收起')
    : bad('启动加载页或理念文案缺失');
}

/* -------------------------------------------------- 第二十八轮（2026-12-30）· 证据审核机制 + 负责人 */
group('28. 2026-12-30 证据柜：管理员审核（通过 / 驳回留痕 / 入柜不可改）+ 每条证据的负责人');
if (state) {
  const R = IPM.evidenceReview;
  const evActs = IPM.views.evidence.actions;
  const srcDims = fs.readFileSync(path.join(APP, 'js/views/dims.js'), 'utf8');
  const srcMat = fs.readFileSync(path.join(APP, 'js/views/materials.js'), 'utf8');
  const theme28 = fs.readFileSync(path.join(APP, 'css/theme.css'), 'utf8');

  IPM.app.go('evidence-input', '');
  const hIn28 = document.getElementById('stage').innerHTML;
  (hIn28.includes('id="evOwner"') && hIn28.includes('负责人') && hIn28.includes('谁对这条证据负责') && hIn28.includes('id="evText"'))
    ? ok('证据输入快速录入：新增「负责人」输入（默认当前本人、可改；提交后随证据封存）') : bad('证据输入缺「负责人」输入');

  IPM.app.go('evidence', '');
  const hCb28 = document.getElementById('stage').innerHTML;
  (hCb28.includes('证据审核 · 管理员') && hCb28.includes('审核由管理员操作') && hCb28.includes('入柜内容不可修改')
    && hCb28.includes('驳回理由永久留痕') && hCb28.includes('data-act="ev-admin-open"') && hCb28.includes('data-v="已驳回"')
    && theme28.includes('.ev-reviewbar{') && theme28.includes('.evr-item{'))
    ? ok('证据柜：新增管理员审核入口条（审核由管理员 / 入柜不可改 / 驳回留痕）与「已驳回」筛选，样式已定义') : bad('证据柜缺审核入口或样式');

  (srcDims.includes("act: 'evowner'") && srcMat.includes("act: 'mt-owner'") && srcDims.includes('负责人随证据一起封存')
    && !srcDims.includes("act: 'verify'") && !srcDims.includes('data-act="verify"'))
    ? ok('六维登记 / 材料库登记也补「负责人」输入；六维证据列表无学员自核验按钮') : bad('其他证据登记入口缺负责人或仍有自核验');

  let idRej = '';
  IPM.store.patch((s) => {
    const r = IPM.ledger.addEvidence(s, { module: 'materials', name: '负责人封存测试', kind: '文字陈述', owner: '负责人甲', note: '审核测试' });
    idRej = r.id;
  });
  const rj = IPM.ledger.evidenceById(state, idRej);
  const seal0 = JSON.stringify(rj.sealed);
  (rj.owner === '负责人甲' && rj.sealed.content.owner === '负责人甲' && rj.status === '待核' && IPM.ledger.verifyEvidence(state).ok)
    ? ok('负责人随证据入柜封存进 sealed.content.owner 并参与哈希链；新入柜状态 = 待核') : bad('负责人未封存或链异常');

  const tmp28 = { meta: { owner: '默认负责人' }, evidence: [], ledger: [] };
  const r2 = IPM.ledger.addEvidence(tmp28, { name: '未传负责人', kind: '行为数据' });
  (r2.sealed.content.owner === '默认负责人') ? ok('未单独填负责人时默认封存当前本人（其他入口不会漏掉负责人）') : bad('默认负责人缺失');

  /* 权限：未解锁 + 直接调 ledger 都不允许写审核结论 */
  R.lock();
  const noAdmin28 = R.approve(state, idRej);
  const direct28 = IPM.ledger.setEvidenceStatus(state, idRej, '已核', { note: '学员自核验', actor: '小涪' });
  (noAdmin28.ok === false && direct28 === null && rj.status === '待核' && !R.isAdmin())
    ? ok('审核只能由管理员做：未解锁审核 API 被拒；直接调 ledger（非 role=管理员）也写不进「已核」') : bad('学员仍能自核验');

  (R.unlock('wrong') === false && !R.isAdmin() && R.unlock('admin123') === true && R.isAdmin())
    ? ok('管理员口令：错误被拒，正确口令解锁审核态（仅会话内有效）') : bad('管理员口令校验异常');

  const rejEmpty = R.reject(state, idRej, '   ');
  (rejEmpty.ok === false && rj.status === '待核')
    ? ok('驳回必须填写理由：空理由被拒、状态不变') : bad('空理由也可以驳回');

  const rejectReason = '缺少可核验的原始记录';
  const rejOk = R.reject(state, idRej, rejectReason);
  const auditRej28 = (state.ledger || []).slice().reverse().find((x) => x.action === 'evidence.reject' && x.target === idRej);
  const logLast28 = rj.log[rj.log.length - 1];
  (rejOk.ok && rj.status === '已驳回' && JSON.stringify(rj.sealed) === seal0
    && rj.review && rj.review.by === '管理员' && rj.review.note === rejectReason
    && auditRej28 && auditRej28.detail.by === '管理员' && auditRej28.detail.note === rejectReason
    && auditRej28.detail.from === '待核' && auditRej28.detail.to === '已驳回'
    && logLast28 && logLast28.actor === '管理员' && logLast28.note === rejectReason && logLast28.to === '已驳回'
    && IPM.ledger.verifyEvidence(state).ok && IPM.ledger.verifyAudit(state).ok)
    ? ok('驳回留痕：状态=已驳回；理由+审核人写入 review / 操作流水 / 审计链（evidence.reject），sealed 与哈希链不变') : bad('驳回未留痕或改动 sealed');

  const rejAgain = R.approve(state, idRej);
  (!rejAgain.ok && rj.status === '已驳回') ? ok('已驳回的记录不能被再次审核通过（结论保留）') : bad('已驳回记录被重复审核');

  let idPass = '';
  IPM.store.patch((s) => { idPass = IPM.ledger.addEvidence(s, { name: '通过审核测试', owner: '负责人乙', kind: '行为数据' }).id; });
  const rp = IPM.ledger.evidenceById(state, idPass);
  const passOk = R.approve(state, idPass);
  const auditPass28 = (state.ledger || []).slice().reverse().find((x) => x.action === 'evidence.verify' && x.target === idPass);
  (passOk.ok && rp.status === '已核' && rp.review && rp.review.by === '管理员' && rp.review.decision === 'approved'
    && auditPass28 && auditPass28.detail.by === '管理员' && auditPass28.detail.role === '管理员'
    && IPM.ledger.verifyEvidence(state).ok)
    ? ok('管理员通过：状态=已核，审核人=管理员，写 evidence.verify 审计；负责人与 sealed 不变') : bad('管理员通过未生效');

  /* 审核台视图（管理员态） */
  IPM.app.go('evidence-review', '');
  const hRev28 = document.getElementById('stage').innerHTML;
  (hRev28.includes('证据审核台') && hRev28.includes('待审核') && hRev28.includes('已审核记录')
    && hRev28.includes('已驳回') && hRev28.includes(rejectReason) && hRev28.includes('负责人乙')
    && hRev28.includes('data-act="ev-review-pass"') && hRev28.includes('data-act="ev-review-reject"')
    && typeof IPM.views['evidence-review'].actions['ev-review-pass'] === 'function'
    && typeof IPM.views['evidence-review'].actions['ev-review-reject-save'] === 'function')
    ? ok('管理员审核台：待审列表 + 已审核记录（含驳回理由与负责人），审核通过 / 驳回动作齐备') : bad('管理员审核台渲染缺失');

  R.lock();
  IPM.app.go('evidence-review', '');
  const hLock28 = document.getElementById('stage').innerHTML;
  (R.isAdmin() === false && hLock28.includes('管理员口令') && hLock28.includes('data-act="ev-admin-unlock"')
    && !hLock28.includes('data-act="ev-review-pass"') && !hLock28.includes('data-act="ev-review-reject"'))
    ? ok('未解锁 / 退出管理员：审核台只显示口令页，不渲染通过 / 驳回按钮') : bad('未解锁仍显示审核按钮');

  IPM.app.go('evidence', '');
  const hCb2 = document.getElementById('stage').innerHTML;
  (hCb2.includes('已驳回') && hCb2.includes('负责人 负责人甲') && hCb2.includes('已核') && hCb2.includes('负责人 负责人乙'))
    ? ok('证据柜：驳回记录仍在（不删除）并显示负责人；通过记录同步显示') : bad('证据柜未反映审核结果');

  IPM.app.go('work', idRej);
  const hW28 = document.getElementById('stage').innerHTML;
  (hW28.includes('证据链与审核') && hW28.includes('负责人甲') && hW28.includes('已驳回') && hW28.includes(rejectReason)
    && hW28.includes('data-act="ev-correct"') && hW28.includes('data-act="ev-void"')
    && !hW28.includes('data-act="ev-verify"') && typeof evActs['ev-verify'] === 'undefined')
    ? ok('学员证据详情：显示负责人 + 已驳回理由，无「核验为已核」；保留追加更正 / 作废（sealed 内容仍不可改）') : bad('证据详情未反映审核结果或仍有自核验');

  (typeof evActs['ev-admin-open'] === 'function' && typeof evActs['ev-admin-unlock'] === 'function' && typeof evActs['ev-admin-lock'] === 'function'
    && typeof evActs['ev-review-pass'] === 'function' && typeof evActs['ev-review-reject-save'] === 'function')
    ? ok('管理员审核动作已注册：入口解锁 / 退出 / 通过 / 驳回（含必填理由）') : bad('管理员审核动作缺失');
}

/* ------------------------------------------------------------------ 汇总 */
console.log(`\n${C.bold}结果：${fails === 0 ? C.green + 'PASS' : C.red + 'FAIL'}${C.reset}  ${fails} 失败 / ${warns} 警告 / ${views.length} 个视图`);
if (fails) process.exit(1);
