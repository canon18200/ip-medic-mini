/* ============================================================================
   IP-MEDIC v2 · views/storage.js — 1TB 空间（配额 / 分层 / 计费口径 / 小程序访问）
   口径：
   - P-ST-01 1 TB 是「配额上限」，不是承诺；实际占用按对象存储分层计量；
     超 80% 触发归档提醒，超限只读。
   - 1 TB = 1099511627776 字节（1024^4），全站统一取 IPM.store.TB / IPM.assetdb.TB。
   - 费用只给「元/GB/月」的市场参考区间（2026 国内公有云对象存储公开目录价），
     不是报价、不含外网下行流量与请求费。
   - 清空只删本地二进制（IndexedDB），不删元数据与证据链（P-EV-01）。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;
  const ui = IPM.ui;

  const TB = (typeof IPM.store !== 'undefined' && IPM.store && Number(IPM.store.TB)) || IPM.assetdb.TB || 1099511627776;
  const M = () => IPM.assetdb.model;

  const TYPE_LABEL = { work: '作品', album: '相册', award: '奖状', video: '视频', model: '模型', text: '文本', image: '图片', other: '未分类' };
  const TYPE_ORDER = ['video', 'album', 'work', 'model', 'award', 'text', 'image', 'other'];
  const SOURCE_ORDER = ['本人原创', '合作', 'AI'];

  let SIM = null;            // 阈值情景模拟：null | 0.8 | 0.95 | 1.1
  let DB = { mode: 'idb', degraded: false, reason: '', bytes: 0, count: 0 };

  const ownerOf = (state) => (state && state.meta && state.meta.owner) || '本人';
  const gb = (bytes) => (Number(bytes) || 0) / 1073741824;
  const money = (n) => {
    const v = Number(n) || 0;
    if (v >= 100) return '¥' + v.toFixed(0);
    if (v >= 1) return '¥' + v.toFixed(2);
    if (v > 0) return '¥' + v.toFixed(3);
    return '¥0';
  };
  const moneyRange = (lo, hi) => (Math.abs(lo - hi) < 0.005 ? money(lo) : money(lo) + ' – ' + money(hi));

  function usageOf(state) {
    const model = M();
    const quota = model.quotaOf(state);
    const u = model.usedOf(state.assets || [], state.storage);
    const pct = quota > 0 ? u.bytes / quota : 0;
    return { quota, u, pct, remain: Math.max(0, quota - u.bytes) };
  }

  function tierBytes(state) {
    /* 分层字节：优先用 storage.objects 里登记的 tier，未登记时按体积/状态规则推断；
       storage.objects 按 assetId 去重，不会与 state.assets 重复计数。 */
    const u = M().usedOf(state.assets || [], state.storage);
    return { standard: u.byTier.standard || 0, infrequent: u.byTier.infrequent || 0, archive: u.byTier.archive || 0 };
  }

  function storedTierOf(state, a) {
    const objs = (state.storage && state.storage.objects) || [];
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i];
      if (o && o.assetId === a.id && o.tier) return o.tier;
    }
    return M().tierOf(a);
  }

  /* 小程序码占位：由固定种子确定性生成 25×25 模块图，纯内联 SVG，不联网 */
  function qrSvg(seed) {
    const n = 25, quiet = 2;
    const h = IPM.hash.sha256(String(seed || 'IP-MEDIC-MP'));
    const finder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    let body = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (finder(r, c)) continue;
        const v = parseInt(h[(r * n + c) % 64], 16);
        if ((v + r + c) % 3 === 0) body += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
      }
    }
    const one = (x, y) => `<rect x="${x + quiet}" y="${y + quiet}" width="7" height="7" fill="none" stroke="currentColor" stroke-width="1"/>`
      + `<rect x="${x + quiet + 2}" y="${y + quiet + 2}" width="3" height="3" fill="currentColor"/>`;
    const box = n + quiet * 2;
    return `<svg class="st-qr-svg" viewBox="0 0 ${box} ${box}" role="img" aria-label="小程序码占位（未接入）">
      ${body}${one(0, 0)}${one(box - quiet * 2 - 7, 0)}${one(0, box - quiet * 2 - 7)}
    </svg>`;
  }

  /* ------------------------------------------------------------ 分块：配额 */
  function quotaCard(state) {
    const { quota, u, pct, remain } = usageOf(state);
    const tone = pct >= 1 ? 'red' : pct >= 0.8 ? 'amber' : 'green';
    const pctText = U.num(pct * 100, 3) + '%';
    const due = pct >= 1
      ? ui.hint('超限 · 只读', `已用 ${U.bytes(u.bytes)} > 配额 ${U.bytes(quota)}：按 P-ST-01 进入<b>只读</b>，新的上传会被拒绝；请归档低频/作废材料后再写入。`, 'err')
      : pct >= 0.8
        ? ui.hint('≥ 80% · 归档提醒', `已用 ${pctText}（${U.bytes(u.bytes)} / ${U.bytes(quota)}）。按 P-ST-01 触发归档提醒：把 4K 原始素材、作废材料、参考材料移入低频 / 归档层。`, 'warn')
        : ui.hint('正常', `已用 ${pctText}。配额是上限不是承诺（P-ST-01）：计费看实际占用，不看配额。`, 'ok');

    const sim = SIM == null ? '' : simStrip();

    return ui.card({
      title: '配额仪表',
      hint: '1 TB / 人',
      tone: tone === 'red' ? 'red' : tone === 'amber' ? 'amber' : 'green',
      body: `
        <div class="st-quota">
          <div class="st-quota-donut">
            ${ui.donut({ value: Math.min(1, pct), display: U.num(pct * 100, 2) + '%', caption: '使用率', tone: tone === 'green' ? 'blue' : tone, size: 132 })}
          </div>
          <div class="st-quota-stats">
            ${ui.kpi({ label: '总配额', value: '1024', unit: 'GB', sub: '1 TB = ' + TB.toLocaleString('zh-CN') + ' 字节' })}
            ${ui.kpi({ label: '已用（元数据登记）', value: U.bytes(u.bytes), sub: u.count + ' 个对象' })}
            ${ui.kpi({ label: '剩余', value: U.bytes(remain), tone: tone === 'red' ? 'red' : '' })}
          </div>
        </div>
        ${ui.meter({ label: '配额占用', value: Math.min(100, pct * 100), max: 100, tone: tone === 'green' ? 'blue' : tone, display: pctText })}
        <div class="mt2">${due}</div>
        <div class="st-sim">
          <span class="tiny dim">阈值情景（只演示判定，不写任何数据）：</span>
          ${[null, 0.8, 1.1].map((v) => `<button type="button" class="st-f${(SIM === v) ? ' on' : ''}" data-act="st-sim" data-v="${v == null ? 'actual' : v}">${v == null ? '当前' : (v === 0.8 ? '80% 提醒' : '110% 超限只读')}</button>`).join('')}
        </div>
        ${sim}
      `
    });
  }

  function simStrip() {
    const p = SIM;
    const pct = Math.round(p * 100);
    if (p >= 1) return ui.hint('情景模拟 · 超限', `模拟占用 ${pct}% → 界面进入<b>只读</b>：上传被拒绝并留审计（P-ST-01）。<b>这只是阈值演示</b>，真实占用看上面的仪表。`, 'err');
    if (p >= 0.8) return ui.hint('情景模拟 · 提醒', `模拟占用 ${pct}% → 触发归档提醒：建议把低频 / 作废 / 参考材料移入归档层，并给出费用估算。<b>这不是真实占用</b>。`, 'warn');
    return '';
  }

  /* ------------------------------------------------------- 分块：配额 vs 实际 */
  function usageCard(state) {
    const { quota, u, pct, remain } = usageOf(state);
    const gbQuota = gb(quota);
    return ui.card({
      title: '配额 vs 实际占用',
      hint: '计费口径',
      body: `
        ${ui.bars([
        { label: '配额 1 TB', value: gbQuota, max: gbQuota, display: U.num(gbQuota, 0) + ' GB' },
        { label: '实际占用', value: gb(u.bytes), max: gbQuota, display: U.num(gb(u.bytes), gb(u.bytes) < 1 ? 3 : 1) + ' GB', hi: pct >= 0.8 },
        { label: '差额（未用）', value: gb(remain), max: gbQuota, display: U.num(gb(remain), 0) + ' GB' }
      ])}
        ${ui.kv([
        { k: '1 TB 口径', v: `<code class="mono tiny">${TB.toLocaleString('zh-CN')}</code> 字节 = 1024 GB（不是 1000 GB）` },
        { k: '计费口径', v: '按<b>实际占用</b>分存储层计量；配额本身不收费，也不会因为「声称 1TB」而收费' },
        { k: '作废材料', v: `作废不删原件：仍占用 ${U.bytes(u.voidedBytes)}（可归档，不可删除元数据，P-EV-01）` },
        { k: '参考材料', v: `${U.bytes(u.refBytes)}（不计入证据充实度，建议归档层）` },
        { k: '去重口径', v: `资产表 ${u.dedup.assets} 条为准；<code class="mono">storage.objects</code> ${u.dedup.objects} 条按 assetId 去重后仅作补充（${u.dedup.strayObjects} 条不在资产表内）` },
        { k: '本地真实写入', v: '<span id="stDbInfo">读取中…</span>' }
      ])}
        ${ui.hint('为什么分开算', '元数据在 localStorage（KB 级），二进制在 IndexedDB（MB~GB 级）。只有真正落盘的二进制才产生存储成本；本页两个数字都给你，避免「配额」与「实际占用」混为一谈。')}
      `
    });
  }

  /* --------------------------------------------------------- 分块：分类占比 */
  function categoryCard(state) {
    const model = M();
    const u = model.usedOf(state.assets || [], state.storage);
    const total = Math.max(1, u.bytes);
    const items = TYPE_ORDER.filter((t) => (u.byType[t] || 0) > 0).map((t) => ({
      label: TYPE_LABEL[t] || t,
      value: gb(u.byType[t]),
      max: gb(total),
      display: U.bytes(u.byType[t]) + ' · ' + U.num((u.byType[t] / total) * 100, 1) + '%'
    }));
    const sources = SOURCE_ORDER.map((s) => ({
      label: s === 'AI' ? 'AI 参与（须打标）' : s,
      value: gb(u.bySource[s] || 0),
      max: gb(total),
      display: U.bytes(u.bySource[s] || 0) + ' · ' + U.num(((u.bySource[s] || 0) / total) * 100, 1) + '%'
    }));
    return ui.card({
      title: '分类占比',
      hint: '资产元数据',
      body: `
        ${items.length ? ui.bars(items) : ui.empty('还没有材料', '去材料库上传作品 / 相册 / 奖状 / 视频 / 模型')}
        <div class="hr"></div>
        <div class="tiny dim">按来源（P-MT-01 口径：AI 参与必须打标）</div>
        ${ui.bars(sources)}
        <div class="tiny dim mt2">AI 参与材料合计 ${U.bytes(u.aiBytes)}（${U.num((u.aiBytes / total) * 100, 1)}%）；作废保留 ${U.bytes(u.voidedBytes)}；参考材料 ${U.bytes(u.refBytes)}。</div>
        <div class="tiny dim mt1">计量口径：以 <code class="mono">state.assets</code> 为准；<code class="mono">state.storage.objects</code> 按 <b>assetId 去重</b>后仅作补充（${u.dedup.objects} 条登记，其中 ${u.dedup.strayObjects} 条不在资产表内、计 ${U.bytes(u.dedup.strayBytes)}）。</div>
      `
    });
  }

  /* ------------------------------------------------------- 分块：分层与建议 */
  function tierCard(state) {
    const model = M();
    const tiers = tierBytes(state);
    const total = Math.max(1, tiers.standard + tiers.infrequent + tiers.archive);
    const rows = ['standard', 'infrequent', 'archive'].map((t) => {
      const bytes = tiers[t];
      const p = model.PRICE[t] || [0, 0];
      return `<div class="st-tier">
        <div class="st-tier-hd">
          <b>${U.esc(model.TIER_LABEL[t])}</b>
          <span class="tiny dim">${U.esc(t)}</span>
          <span class="st-tier-gb mono">${U.bytes(bytes)} · ${U.num((bytes / total) * 100, 1)}%</span>
        </div>
        <div class="bar thin"><i style="width:${Math.min(100, (bytes / total) * 100)}%;background:${t === 'standard' ? 'var(--blue)' : t === 'infrequent' ? 'var(--amber)' : 'var(--green)'}"></i></div>
        <div class="tiny dim">参考单价 ¥${p[0].toFixed(2)}–${p[1].toFixed(2)} /GB/月 · ${{ standard: '最近 30 天访问过；随时取回', infrequent: '偶尔访问；取回有少量流量/请求费', archive: '长期不读；取回需解冻（分钟级）' }[t]}</div>
      </div>`;
    }).join('');

    const sugg = (state.assets || [])
      .filter(Boolean)
      .map((a) => ({ a, tier: storedTierOf(state, a), reason: suggestOf(a, storedTierOf(state, a)) }))
      .filter((x) => x.reason)
      .sort((x, y) => (Number(y.a.size) || 0) - (Number(x.a.size) || 0))
      .slice(0, 6);

    return ui.card({
      title: '存储分层与建议',
      hint: 'STANDARD / IA / ARCHIVE',
      body: `
        <div class="st-tiers">${rows}</div>
        <div class="hr"></div>
        <div class="tiny dim">归档建议（按体积排序，最多 6 条）</div>
        ${sugg.length ? sugg.map((x) => `<div class="st-sugg">
          <span class="grow clamp1">${U.esc(x.a.name || x.a.id)}</span>
          <span class="tiny mono">${U.bytes(x.a.size || 0)}</span>
          <span class="tiny dim">${U.esc(x.reason)}</span>
        </div>`).join('') : '<div class="tiny dim">暂无需要调整层的材料：当前都在标准层且体积不大。</div>'}
        ${ui.hint('分层不是删除', '改层只影响「多久能取回 / 单价」，原件与哈希不变；证据柜里引用的材料即使归档也可复核。')}
      `
    });
  }

  function suggestOf(a, cur) {
    if (!a) return '';
    const want = M().tierOf(a);
    const from = cur || want;
    if (want === from) return '';
    const label = M().TIER_LABEL;
    const extra = a.verify === '作废' ? '（已作废，元数据保留）' : a.refOnly ? '（参考材料）' : '';
    return (label[from] || from) + ' → ' + (label[want] || want) + extra;
  }

  /* --------------------------------------------------------- 分块：计费口径 */
  function costCard(state) {
    const model = M();
    const tiers = tierBytes(state);
    const cur = model.costOf({ standard: gb(tiers.standard), infrequent: gb(tiers.infrequent), archive: gb(tiers.archive) });
    const allStd = model.costOf({ standard: 1024, infrequent: 0, archive: 0 });
    const mixed = model.costOf({ standard: 1024 * 0.3, infrequent: 1024 * 0.3, archive: 1024 * 0.4 });
    const priceRows = ['standard', 'infrequent', 'archive'].map((t) => {
      const p = model.PRICE[t];
      return `<div class="st-price-row">
        <span class="grow">${U.esc(model.TIER_LABEL[t])}</span>
        <span class="mono">¥${p[0].toFixed(2)}–${p[1].toFixed(2)}</span>
        <span class="tiny dim">元/GB/月</span>
      </div>`;
    }).join('');

    return ui.card({
      title: '计费口径（与成本 PPT 对齐）',
      hint: '市场参考价 · 区间',
      body: `
        <div class="st-price">${priceRows}</div>
        ${ui.kv([
        { k: '当前占用 / 月', v: `${moneyRange(cur.min, cur.max)} <span class="tiny dim">（标准 ${U.num(gb(tiers.standard), 2)}GB · 低频 ${U.num(gb(tiers.infrequent), 2)}GB · 归档 ${U.num(gb(tiers.archive), 2)}GB）</span>` },
        { k: '1TB 全标准层 / 月', v: moneyRange(allStd.min, allStd.max) },
        { k: '1TB 分层（30/30/40）/ 月', v: moneyRange(mixed.min, mixed.max) },
        { k: '年化（分层，×12）', v: moneyRange(mixed.min * 12, mixed.max * 12) },
        { k: '另计项', v: '外网下行流量（约 ¥0.5–0.8/GB）、请求费（万次级 ¥0.01 量级）、CDN、取回费 —— 不计入上表' }
      ])}
        ${ui.hint('口径声明（必读）', '以上为 <b>2026 年国内公有云对象存储公开目录价的区间</b>，仅用于量级估算，<b>不是报价</b>：不含商务折扣、不含下行流量与请求费、不含小程序/备案等合规成本。真实预算以合同与账单为准；成本模型脚本见交付目录（PPT 组）。', 'warn')}
        <div class="tiny dim mt2">「配额 vs 实际占用」的差异来自这里：1 TB 是<b>额度上限</b>，计费只按真正落盘的分层字节数；把 4K 素材全堆标准层，账单会比分层高 2–3 倍（P-ST-01 的反例）。</div>
      `
    });
  }

  /* ------------------------------------------------------- 分块：小程序说明 */
  const MP_PAGES = [
    { fn: '首页 / 总览', path: 'pages/index/index', api: 'GET /api/state/summary', note: '只读：结论、六维读数、当前周' },
    { fn: '体检（六维）', path: 'pages/checkup/index', api: 'GET /api/sixdim', note: '只读展示六维与标红；填报仍在 Web 端' },
    { fn: '证据柜', path: 'pages/evidence/index', api: 'GET /api/evidence', note: '只读：EV-ID / 状态 / hash 前缀；写入走服务端追加接口' },
    { fn: '创作工坊', path: 'pages/studio/index', api: 'POST /api/studio/queue', note: '提交生成任务（服务端执行 + 内容审核），客户端不直连模型' },
    { fn: '协作', path: 'pages/collab/index', api: 'GET/POST /api/collab', note: '任务广场与申请；交付物用 wx.uploadFile' },
    { fn: '1TB 空间', path: 'pages/storage/index', api: 'GET /api/storage/usage', note: '查看用量与分层建议；上传需 HTTPS 域名 + 备案' }
  ];
  const MP_CAPS = [
    { k: '上传通道', t: '必须是已备案的 HTTPS 域名，并在小程序后台「服务器域名 → uploadFile 合法域名」登记；不能直连本地 file:// 或 IP。' },
    { k: '域名与备案', t: 'request / uploadFile / downloadFile 三类域名都要配；备案主体须与小程序主体一致，跨境访问另需合规评估。' },
    { k: '小程序不跑重计算', t: '白痴指数、六维判定、门禁与哈希链校验全部在服务端 / 构建期完成；小程序只「只读复算结果」并展示服务端返回的校验值，避免客户端算出另一套数字。' },
    { k: '登录', t: 'wx.login 取 code → 服务端 code2Session（appsecret 只存服务端）→ 换自建 session（短时 token）；前端不落地明文凭据。' },
    { k: '证据写入', t: '只允许追加：小程序端提交「申请」，由服务端校验后写哈希链；客户端没有改链能力（P-EV-01）。' },
    { k: '文件选择与预览', t: 'wx.chooseMedia / wx.chooseMessageFile 选文件；图片视频用 wx.previewMedia，PDF/文档用 wx.downloadFile + wx.openDocument。' },
    { k: '包体与分包', t: '主包与单个分包有体积上限（平台规则会变），1TB 素材不进包：一律走 CDN 临时签名链接 + 按需下载。' },
    { k: '合规与审核', t: '隐私协议 + 用户授权（相册/麦克风/位置按需）；上传内容需接内容安全审核；未成年人相关材料须脱敏。' }
  ];

  function mpCard() {
    return ui.card({
      title: '微信小程序访问（后期交付说明）',
      hint: 'READ-ONLY FIRST',
      tone: 'blue',
      body: `
        <div class="st-mp">
          <div class="st-mp-qr">
            ${qrSvg('IP-MEDIC-MP')}
            <div class="tiny dim center">小程序码占位 · 未接入</div>
          </div>
          <div class="st-mp-intro">
            <p class="lede">后期通过微信小程序访问：<strong>读为主、写走服务端追加</strong>。同一份状态由服务端持有，小程序只做展示与轻交互。</p>
            ${ui.kv([
        { k: '形态', v: 'Web 主体 + 小程序阅读端（扫码进入，不重复打包整个系统）' },
        { k: '数据源', v: '服务端 API（与 Web 共用同一份状态与哈希链），小程序本身不存证据' },
        { k: '当前状态', v: `${ui.badge('未接入 · 占位', 'amber')} 本文是接入说明与路径映射，代码尚未接入` }
      ])}
          </div>
        </div>
        <div class="tiny dim mt3">页面路径映射（Web 视图 → 小程序 pages）</div>
        <div class="st-map">
          ${MP_PAGES.map((p) => `<div class="st-map-row">
            <div class="st-map-fn">${U.esc(p.fn)}</div>
            <div class="st-map-path"><code class="mono tiny">${U.esc(p.path)}</code></div>
            <div class="st-map-api"><code class="mono tiny">${U.esc(p.api)}</code></div>
            <div class="st-map-note tiny dim">${U.esc(p.note)}</div>
          </div>`).join('')}
        </div>
        <div class="tiny dim mt3">能力边界（评审会问的七件事）</div>
        <div class="st-caps">
          ${MP_CAPS.map((c) => `<div class="st-cap"><b>${U.esc(c.k)}</b><span>${U.esc(c.t)}</span></div>`).join('')}
        </div>
      `
    });
  }

  /* ----------------------------------------------------------- 分块：数据操作 */
  function opsCard(state) {
    const { u, pct } = usageOf(state);
    return ui.card({
      title: '数据操作',
      hint: '导出 / 归档 / 清理',
      body: `
        ${ui.kv([
        { k: '资产元数据', v: (state.assets || []).length + ' 条（localStorage，随 JSON 导出）' },
        { k: '本地二进制', v: `<span id="stDbInfo2">${DB.count || 0} 个对象 / ${U.bytes(DB.bytes || 0)}</span>（IndexedDB，不随 JSON 导出）` },
        { k: '证据链', v: (state.evidence || []).length + ' 条 + 审计 ' + (state.ledger || []).length + ' 条（导出包含，不可删除）' }
      ])}
        <div class="btn-row mt3">
          ${ui.btn({ label: '导出全量 JSON', act: 'st-export', cls: 'primary' })}
          ${ui.btn({ label: '归档建议', act: 'st-archive', cls: 'ghost' })}
          ${ui.btn({ label: '刷新存储状态', act: 'st-db-refresh', cls: 'ghost' })}
        </div>
        <div class="btn-row mt2">
          ${ui.btn({ label: '清空本地二进制（保留证据）', act: 'st-clear', cls: 'danger' })}
        </div>
        ${ui.hint('清空不会删证据（P-EV-01）', `只清 IndexedDB 里的二进制原件（当前 ${U.bytes(DB.bytes || 0)}）与 <code>storage.objects</code> 登记；证据、审计链、材料元数据、SHA-256 全部保留，随时可重新上传原件。`, 'warn')}
      `
    });
  }

  IPM.registerView({
    id: 'storage',
    title: '1TB 空间',
    short: '空间',
    icon: '空',
    group: 'more',
    moreGroup: '材料与空间',

    render(state) {
      const { quota, u, pct, remain } = usageOf(state);
      const model = M();
      const dbWarn = DB.degraded || (IPM.assetdb && !IPM.assetdb.available)
        ? ui.hint('本地二进制不可用', `IndexedDB 不可用（${U.esc(DB.reason || '当前环境')}）：本次会话的上传只存在内存，<b>刷新后丢失</b>；本页的「实际占用」以元数据登记为准。`, 'warn')
        : '';

      return `<div class="view st-view">
        ${ui.head({
        eyebrow: '材料组 · 1TB 空间',
        title: '1TB 空间 <em>配额 · 分层 · 计费口径</em>',
        sub: '每人 1 TB 是配额上限，不是承诺；真正计费的是按层落盘的实际占用。',
        tags: [
          ui.chip('配额 <b>1 TB</b>', ''),
          ui.chip('已用 <b>' + U.bytes(u.bytes) + '</b>', ''),
          ui.chip('使用率 <b>' + U.num(pct * 100, 2) + '%</b>', pct >= 1 ? 'red' : pct >= 0.8 ? 'amber' : 'green'),
          ui.chip('对象 <b>' + u.count + '</b>', '')
        ].join('')
      })}
        ${dbWarn}
        ${quotaCard(state)}
        ${usageCard(state)}
        <div class="st-grid2">
          ${categoryCard(state)}
          ${tierCard(state)}
        </div>
        ${costCard(state)}
        ${mpCard()}
        ${opsCard(state)}

        ${ui.hint('口径（P-ST-01）', '每人 1 TB 为配额上限；实际占用按对象存储分层计量；超 80% 触发归档提醒，超限只读。清空只清本地二进制，不删证据与元数据（P-EV-01）。')}
      </div>`;
    },

    mount(el, state) {
      refreshDb();
    },

    actions: {
      'st-sim'(el, ctx) {
        const v = ctx.data('v');
        SIM = v === 'actual' ? null : Number(v) || null;
      },
      'st-db-refresh'(el, ctx) {
        refreshDb(true);
        ui.toast('已刷新存储状态');
        return { render: false };
      },
      'st-export'(el, ctx) {
        const st = ctx.state;
        let verify = { evidence: { ok: false, count: 0 }, audit: { ok: false, count: 0 } };
        try { verify = { evidence: IPM.ledger.verifyEvidence(st), audit: IPM.ledger.verifyAudit(st) }; } catch (e) { }
        const pkg = {
          app: 'IP-MEDIC v2', kind: 'full-export', exportedAt: U.iso(),
          meta: st.meta,
          verify,
          storage: { quotaBytes: M().quotaOf(st), quotaLabel: '1 TB', usedBytes: M().usedOf(st.assets || [], st.storage).bytes, TB },
          assets: (st.assets || []).map((a) => ({
            id: a.id, type: a.type, name: a.name, mime: a.mime, size: a.size,
            origin: a.origin, source: a.source, verify: a.verify, refOnly: !!a.refOnly,
            sha256: a.sha256, digestMode: a.digestMode, blobKey: a.blobKey || '',
            evidenceId: a.evidenceId || '', ai: a.ai || null, tags: a.tags || [],
            issuer: a.issuer || '', issuedAt: a.issuedAt || '', serial: a.serial || '',
            count: a.count || 0, ts: a.ts || '', log: a.log || []
          })),
          evidence: st.evidence || [],
          ledger: st.ledger || [],
          note: '二进制原件不随 JSON 导出；如需原件请在材料库逐件「预览 / 下载」。证据与审计链不可删除（P-EV-01）。'
        };
        ui.download('ipmedic-full-' + String(U.day()).replace(/-/g, '') + '.json', JSON.stringify(pkg, null, 2));
        ui.toast('全量 JSON 已导出（含资产元数据 + 证据链 + 审计链）', 'ok');
        return { render: false };
      },
      'st-archive'(el, ctx) {
        const st = ctx.state;
        const model = M();
        const list = (st.assets || []).filter(Boolean)
          .map((a) => ({ a, cur: storedTierOf(st, a), reason: suggestOf(a, storedTierOf(st, a)) }))
          .filter((x) => x.reason)
          .sort((x, y) => (Number(y.a.size) || 0) - (Number(x.a.size) || 0));
        ui.sheet({
          title: '归档建议',
          body: list.length
            ? `<p class="lede">按体积排序；改层不影响证据与哈希，只影响取回速度与单价。</p>
               ${list.map((x) => `<div class="st-sugg">
                 <span class="grow clamp1">${U.esc(x.a.name || x.a.id)}</span>
                 <span class="tiny mono">${U.bytes(x.a.size || 0)}</span>
                 <span class="tiny dim">${U.esc(x.reason)}</span>
               </div>`).join('')}
               ${ui.hint('具体做法', '把大体积原始素材移入低频 / 归档层；材料库里保留元数据、SHA-256 与证据引用，复核时按需取回。')}
               ${ui.hint('只改 tier，不动证据', '「应用建议」只写 <code>storage.objects[].tier</code> 并留 <code>storage.archive</code> 审计；不删除任何二进制、不修改证据链（P-EV-01）。')}`
            : ui.empty('暂无归档建议', '当前材料的层分布已经合适'),
          foot: list.length
            ? `${ui.btn({ label: '关闭', act: '__close-sheet', cls: 'ghost' })}
               ${ui.btn({ label: '应用建议（只改 tier）', act: 'st-archive-apply', cls: 'primary' })}`
            : ui.btn({ label: '关闭', act: '__close-sheet', cls: 'ghost' })
        });
        return { render: false };
      },
      'st-archive-apply'(el, ctx) {
        let moved = 0, bytes = 0;
        ctx.patch((s) => {
          const model = M();
          s.storage = s.storage || { quotaBytes: TB, objects: [], archivedBytes: 0 };
          s.storage.objects = s.storage.objects || [];
          const byId = {};
          s.storage.objects.forEach((o) => { if (o && o.assetId) byId[o.assetId] = o; });
          const moves = [];
          (s.assets || []).forEach((a) => {
            if (!a) return;
            const want = model.tierOf(a);
            let rec = byId[a.id];
            if (!rec) {
              rec = { assetId: a.id, bytes: Number(a.size) || 0, tier: want };
              byId[a.id] = rec;
              s.storage.objects.push(rec);
            }
            rec.bytes = Number(a.size) || 0;
            if (rec.tier !== want) {
              moves.push({ id: a.id, from: rec.tier || 'standard', to: want });
              rec.tier = want;
              moved++;
              bytes += Number(a.size) || 0;
            }
          });
          let archived = 0;
          /* 顺手按 assetId 去重（创作组 aigc.commit / 演示数据都可能重复登记同一资产） */
          s.storage.objects = Object.keys(byId).map((k) => byId[k]);
          s.storage.objects.forEach((o) => { if (o && o.tier === 'archive') archived += Number(o.bytes) || 0; });
          s.storage.archivedBytes = archived;
          IPM.ledger.audit(s, {
            action: 'storage.archive',
            target: 'storage.objects',
            detail: {
              moved, bytes, moves: moves.slice(0, 20),
              keepEvidence: true, evidenceCount: (s.evidence || []).length, by: ownerOf(s)
            }
          });
        }, { reason: 'storage.archive' });
        ctx.closeSheet();
        ui.toast(moved ? `已归档 ${moved} 件（只改 tier，证据保留）` : '已是最优分层，无需改动', 'ok');
        return { render: false };
      },
      'st-clear'(el, ctx) {
        const st = ctx.state;
        const u = M().usedOf(st.assets || [], st.storage);
        ctx.confirm({
          title: '清空本地二进制',
          text: `将删除 IndexedDB 中的二进制原件（当前 ${U.bytes(DB.bytes || 0)}）。证据、审计链、材料元数据与 SHA-256 全部保留，可重新上传原件。此操作不可撤销。`,
          hint: '证据不可删除（P-EV-01）：本操作只清本地缓存，不删证据。',
          okText: '确认清空二进制',
          danger: true
        }).then((ok) => {
          if (!ok) return;
          Promise.resolve(IPM.assetdb.clear()).then((r) => {
            ctx.patch((s) => {
              if (s.storage) {
                s.storage.objects = [];
                s.storage.archivedBytes = 0;
              }
              IPM.ledger.audit(s, {
                action: 'storage.clear-binary',
                target: 'indexeddb',
                detail: { cleared: r.cleared, bytes: r.bytes, keepEvidence: true, by: ownerOf(s) }
              });
            });
            refreshDb(true);
            ui.toast(`已清空 ${r.cleared} 个二进制对象（证据保留）`, 'ok');
          }).catch((e) => ui.toast('清空失败：' + (e && e.message || e), 'err'));
        });
        return { render: false };
      }
    }
  });

  /* -------------------------------------------------------------- DOM 刷新 */
  function dbHtml() {
    if (DB.degraded) {
      return `<b>内存降级</b> · ${U.esc(DB.reason || 'IndexedDB 不可用')}（刷新后丢失）`;
    }
    return `IndexedDB · ${DB.count || 0} 个对象 / ${U.bytes(DB.bytes || 0)}`;
  }
  function refreshDb(rerender) {
    if (typeof IPM.assetdb === 'undefined') return;
    Promise.resolve(IPM.assetdb.stats()).then((s) => {
      DB = s;
      paintDb();
      if (rerender && typeof IPM.app !== 'undefined' && IPM.app.render) { /* 只在需要时整页刷新 */ IPM.app.render(); }
    }).catch(() => { });
  }
  function paintDb() {
    if (typeof document === 'undefined') return;
    const a = document.getElementById('stDbInfo');
    if (a) a.innerHTML = dbHtml();
    const b = document.getElementById('stDbInfo2');
    if (b) b.innerHTML = dbHtml();
  }
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
