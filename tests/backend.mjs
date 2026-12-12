/* ============================================================================
   IP-MEDIC v3 · tests/backend.mjs — 后端验收（真起一个 Python 服务，跑完即删数据）
   覆盖：健康检查 → 未登录 401 → 学生登录 → 上传文件 → 文件归属校验 →
         档案 PUT/GET → 管理员登录 → 后台统计/导出 → 删除文件
   用法：node "IP-MEDIC/tests/backend.mjs"
   ========================================================================== */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const PORT = 18231;
const BASE = 'http://127.0.0.1:' + PORT;
const C = { reset: '\x1b[0m', red: '\x1b[31m', green: '\x1b[32m', bold: '\x1b[1m' };
let fails = 0;
const ok = (m) => console.log(`${C.green}  ✓${C.reset} ${m}`);
const bad = (m, e) => { fails++; console.log(`${C.red}  ✗ ${m}${C.reset}${e ? '\n    ' + String(e.message || e).slice(0, 300) : ''}`); };

/* 找 python：环境变量 PYTHON → PATH → DSH 自带 */
function findPython() {
  const cands = [
    process.env.PYTHON,
    'python', 'python3',
    path.join(process.env.USERPROFILE || '', '.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe'),
  ].filter(Boolean);
  return cands[0];
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipm-backend-'));
const py = findPython();
const proc = spawn(py, [path.join(APP, 'server.py'), '--port', String(PORT), '--data-dir', dataDir, '--admin-pass', 'test-pass'], {
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let serverLog = '';
proc.stdout.on('data', (d) => (serverLog += d));
proc.stderr.on('data', (d) => (serverLog += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return await r.json();
    } catch (e) { /* retry */ }
    await sleep(250);
  }
  throw new Error('后端未就绪：\n' + serverLog.slice(-800));
}

function jar() {
  let cookie = '';
  return {
    async call(p, opts = {}) {
      const o = { ...opts, headers: { ...(opts.headers || {}) } };
      if (cookie) o.headers.cookie = cookie;
      if (o.body && typeof o.body === 'string' && !o.headers['content-type']) o.headers['content-type'] = 'application/json';
      const r = await fetch(BASE + p, o);
      const sc = r.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      const ct = r.headers.get('content-type') || '';
      const body = ct.includes('json') ? await r.json() : await r.text();
      return { status: r.status, body, headers: r.headers };
    },
  };
}

try {
  console.log(`${C.bold}1. 启动后端（SQLite 临时目录）${C.reset}`);
  const h = await waitHealth();
  (h.ok && h.service === 'ip-medic') ? ok(`健康检查：${h.service} v${h.version}`) : bad('健康检查异常');
  fs.existsSync(path.join(dataDir, 'ipmedic.db')) ? ok('SQLite 数据库已创建：data/ipmedic.db') : bad('数据库文件未创建');

  console.log(`\n${C.bold}2. 学生端：登录 → 上传 → 档案${C.reset}`);
  const stu = jar();
  const me0 = await stu.call('/api/me');
  (me0.status === 401) ? ok('未登录访问 /api/me 返回 401') : bad('未登录竟然能访问 /api/me：' + me0.status);
  const lg = await stu.call('/api/login', { method: 'POST', body: JSON.stringify({ name: '测试同学', code: 'T2026001', college: '创意设计学院', major: '数媒' }) });
  (lg.status === 200 && lg.body.ok) ? ok(`学生登录成功：${lg.body.user.name} / ${lg.body.user.code}`) : bad('学生登录失败');
  const me1 = await stu.call('/api/me');
  (me1.status === 200 && me1.body.user.code === 'T2026001') ? ok('会话 cookie 生效（/api/me 200）') : bad('会话未生效');

  const fd = new FormData();
  fd.append('kind', 'material');
  fd.append('note', '验收测试材料');
  fd.append('file', new Blob(['# hello ipm\n后端上传验收'], { type: 'text/markdown' }), '验收-材料.md');
  const up = await stu.call('/api/upload', { method: 'POST', body: fd });
  (up.status === 200 && up.body.ok && up.body.files.length === 1) ? ok(`上传成功：${up.body.files[0].name}（${up.body.files[0].size} B，sha256 ${String(up.body.files[0].sha256).slice(0, 8)}…）`) : bad('上传失败', new Error(JSON.stringify(up.body)));
  const fileId = up.body.files && up.body.files[0] && up.body.files[0].id;
  const f = await stu.call('/files/' + fileId);
  (f.status === 200 && String(f.body).includes('后端上传验收')) ? ok('文件可下载且内容正确（归属校验通过）') : bad('文件下载异常：' + f.status);

  const pj = { profile: { name: '测试同学', sentence: '帮小店解决不会讲故事' }, sixdim: {}, meta: { ipId: 'IP-T' } };
  const put = await stu.call('/api/profile', { method: 'PUT', body: JSON.stringify(pj) });
  (put.status === 200) ? ok('档案写入成功（PUT /api/profile）') : bad('档案写入失败：' + put.status);
  const get = await stu.call('/api/profile');
  (get.status === 200 && get.body.profile && get.body.profile.profile.name === '测试同学') ? ok('档案读回正确（服务端持久化）') : bad('档案读回失败');

  console.log(`\n${C.bold}3. 未授权访问与管理员后台${C.reset}`);
  const anon = jar();
  const badFile = await anon.call('/files/' + fileId);
  (badFile.status === 403 || badFile.status === 401) ? ok('未登录读取别人的文件被拒（403/401）') : bad('文件越权：' + badFile.status);
  const adminHtml0 = await anon.call('/admin');
  (adminHtml0.status === 200 && String(adminHtml0.body).includes('管理员登录')) ? ok('未登录访问 /admin 只看到登录页') : bad('/admin 未做鉴权');
  const badLogin = await anon.call('/admin/login', { method: 'POST', body: 'pass=wrong', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  (badLogin.status === 401) ? ok('错误管理员密码被拒') : bad('管理员密码校验失效：' + badLogin.status);
  const admin = jar();
  const goodLogin = await admin.call('/admin/login', { method: 'POST', body: 'pass=test-pass', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  (goodLogin.status === 302) ? ok('管理员登录成功（302 → /admin，会话 cookie 已下发）') : bad('管理员登录失败：' + goodLogin.status);
  const dash = await admin.call('/admin');
  const hasStats = String(dash.body).includes('总用户') && String(dash.body).includes('最近上传') && String(dash.body).includes('近 14 天');
  hasStats ? ok('后台总览：KPI + 14 天趋势 + 最近上传/登录') : bad('后台总览缺内容');
  const views = ["users", "uploads", "logins", "settings"];
  const labels = { users: "学生", uploads: "上传文件", logins: "登录审计", settings: "设置" };
  for (const v of views) {
    const r = await admin.call('/admin?view=' + v);
    const html = String(r.body);
    (r.status === 200 && html.includes(labels[v]) && html.length > 2000)
      ? ok(`后台子页 ${v} 渲染正常（${html.length} 字符）`)
      : bad(`后台子页 ${v} 异常：${r.status}`);
  }
  const setPage = await admin.call('/admin?view=settings');
  String(setPage.body).includes('修改管理员密码') ? ok('设置页含改密码表单') : bad('设置页缺改密码');
  const wrongOld = await admin.call('/admin/settings', { method: 'POST', body: 'old=wrong&new=abcdef&new2=abcdef', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  (wrongOld.status === 302 && String(wrongOld.headers.get('location')).includes('err=')) ? ok('改密码：原密码错误被拒') : bad('改密码校验失效');
  const goodPass = await admin.call('/admin/settings', { method: 'POST', body: 'old=test-pass&new=test-pass2&new2=test-pass2', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  (goodPass.status === 302 && String(goodPass.headers.get('location')).includes('msg=')) ? ok('改密码：新密码写入成功') : bad('改密码失败');
  const exportJson = await admin.call('/admin/export.json');
  (exportJson.status === 200 && exportJson.body && exportJson.body.users && exportJson.body.uploads) ? ok(`导出 JSON：${exportJson.body.users.length} 用户 / ${exportJson.body.uploads.length} 文件`) : bad('导出失败');

  console.log(`\n${C.bold}4. 删除与静态站点${C.reset}`);
  const del = await admin.call('/api/admin/uploads/' + fileId, { method: 'DELETE' });
  (del.status === 200) ? ok('管理员删除文件成功') : bad('删除失败：' + del.status);
  const dash2 = await admin.call('/admin');
  (!String(dash2.body).includes('验收-材料.md')) ? ok('删除后后台列表不再出现该文件') : bad('删除后仍能看到文件');
  const site = await fetch(BASE + '/go', { redirect: 'manual' });
  (site.status === 302 && String(site.headers.get('location')).includes('index.html')) ? ok('/go 短链 302 到带版本号的 index.html') : bad('/go 短链异常：' + site.status);
  const html = await (await fetch(BASE + '/index.html')).text();
  (html.includes('js/core/api.js') && html.includes('js/views/profile.js')) ? ok('静态站点包含前端与 api 桥') : bad('index.html 缺 api.js');
} catch (e) {
  bad('后端验收异常', e);
} finally {
  try { proc.kill(); } catch (e) { }
  await sleep(300);
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { }
}

console.log('\n' + (fails ? `${C.red}结果：FAIL ${fails} 项${C.reset}` : `${C.green}结果：PASS${C.reset} 全部通过`));
process.exit(fails ? 1 : 0);
