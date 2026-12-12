// 用 Chrome DevTools Protocol 批量截图（前端 + 管理后台全页）
// 用法: node capture_shots.mjs <chromePath> <baseUrl> <adminPass> <outDir>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [chromePath, baseUrl, adminPass, outDir] = process.argv.slice(2);
if (!chromePath || !baseUrl || !adminPass || !outDir) {
  console.error('usage: node capture_shots.mjs <chrome> <base> <adminPass> <outDir>');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(chromePath, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--user-data-dir=' + path.join(process.env.TEMP || '/tmp', 'ipm-shot-profile-' + Date.now()),
  '--remote-debugging-port=' + PORT, 'about:blank'
], { stdio: 'ignore' });

async function waitChrome() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      if (r.ok) return (await r.json()).webSocketDebuggerUrl;
    } catch (e) { /* retry */ }
    await sleep(300);
  }
  throw new Error('chrome not ready');
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        (this.events.get(msg.method) || []).forEach((fn) => fn(msg.params));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) { const a = this.events.get(method) || []; a.push(fn); this.events.set(method, a); }
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  return new CDP(ws);
}

async function main() {
  const browserWs = await waitChrome();
  const browser = await connect(browserWs);
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
  const target = list.find((t) => t.id === targetId);
  const page = await connect(target.webSocketDebuggerUrl);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 430, height: 932, deviceScaleFactor: 2, mobile: true
  });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });

  async function shot(name, url, opts = {}) {
    await page.send('Page.navigate', { url });
    await sleep(opts.wait || 1800);
    /* EXPAND：把内部滚动容器展开，才能截到整页 */
    try {
      await page.send('Runtime.evaluate', { expression: `(() => {
        document.documentElement.style.overflow = 'visible';
        document.body.style.overflow = 'visible';
        document.querySelectorAll('.app,.stage,#stage,.admin-main,main').forEach((el) => {
          if (!el) return;
          el.style.overflow = 'visible';
          el.style.height = 'auto';
          el.style.maxHeight = 'none';
          el.style.flex = 'none';
          el.style.display = 'block';
        });
        const d = document.getElementById('dock'); if (d) d.style.display = 'none';
        return document.body.scrollHeight;
      })()` });
    } catch (e) { /* noop */ }
    await sleep(500);
    if (opts.after) { try { await opts.after(); } catch (e) { console.error('after', name, e.message); } await sleep(800); }
    let clip;
    try {
      const m = await page.send('Page.getLayoutMetrics');
      const cs = m.cssContentSize || m.contentSize;
      if (cs && cs.height > 100) clip = { x: 0, y: 0, width: Math.ceil(cs.width), height: Math.ceil(cs.height), scale: 1 };
    } catch (e) { /* noop */ }
    const { data } = await page.send('Page.captureScreenshot', Object.assign({ format: 'png', captureBeyondViewport: true }, clip ? { clip } : {}));
    const file = path.join(outDir, name + '.png');
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log('OK', name, (fs.statSync(file).size / 1024).toFixed(0) + 'KB');
  }

  const q = '?login=skip&ob=done';
  const pageUrl = '/index.html' + q;
  const front = [
    ['01-IP主页-概览', pageUrl + '#/profile'],
    ['02-IP主页-作品', pageUrl + '#/profile/works'],
    ['03-IP主页-档案', pageUrl + '#/profile/archive'],
    ['04-IP总览-体检', pageUrl + '#/dims'],
    ['05-维度详情-兴趣模块', pageUrl + '#/dim/interest'],
    ['06-IP总览-拆解', pageUrl + '#/decompose-review'],
    ['07-IP总览-规划', pageUrl + '#/plan/visual'],
    ['08-证据库-六维测量表', pageUrl + '#/sixdim-form'],
    ['09-证据库-证据输入', pageUrl + '#/evidence-input'],
    ['10-证据库-证据柜', pageUrl + '#/evidence'],
    ['11-档案填写', pageUrl + '#/profile-edit'],
    ['12-材料库', pageUrl + '#/materials'],
    ['13-空间', pageUrl + '#/storage'],
    ['14-注册-第1步', '/index.html?login=skip&ob=step1#/onboarding'],
    ['15-注册-第2步', '/index.html?login=skip&ob=step2#/onboarding']
  ];
  for (const [name, p] of front) await shot(name, baseUrl + p, { wait: 2200 });

  /* 管理后台：登录拿 cookie 注入 */
  const body = new URLSearchParams({ pass: adminPass });
  const login = await fetch(baseUrl + '/admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(), redirect: 'manual'
  });
  const setCookies = login.headers.getSetCookie ? login.headers.getSetCookie() : [login.headers.get('set-cookie')].filter(Boolean);
  let token = '';
  for (const c of setCookies) { const m = /ipm_admin=([^;]+)/.exec(c || ''); if (m) token = m[1]; }
  if (!token) throw new Error('admin login failed, status=' + login.status);
  const host = new URL(baseUrl).hostname;
  await page.send('Network.setCookie', { name: 'ipm_admin', value: token, domain: host, path: '/' });
  console.log('admin cookie ok');

  /* 管理后台用桌面宽度 */
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  const admin = [
    ['16-管理后台-登录页', '/admin', { clear: true }],
    ['17-管理后台-总览', '/admin?view=overview'],
    ['18-管理后台-学生', '/admin?view=users'],
    ['19-管理后台-上传文件', '/admin?view=uploads'],
    ['20-管理后台-登录审计', '/admin?view=logins'],
    ['21-管理后台-设置', '/admin?view=settings']
  ];
  for (const [name, p, opt] of admin) {
    if (opt && opt.clear) {
      await page.send('Network.clearBrowserCookies');
      await shot(name, baseUrl + p, { wait: 1200 });
      await page.send('Network.setCookie', { name: 'ipm_admin', value: token, domain: host, path: '/' });
    } else {
      await shot(name, baseUrl + p, { wait: 1400 });
    }
  }

  browser.send('Target.closeTarget', { targetId }).catch(() => {});
  try { chrome.kill(); } catch (e) { /* noop */ }
  console.log('DONE');
}

main().catch(async (e) => {
  console.error('FAIL', e.message);
  try { chrome.kill(); } catch (err) { /* noop */ }
  process.exit(1);
});
