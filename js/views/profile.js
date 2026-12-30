/* ============================================================================
   IP-MEDIC v3 · views/profile.js — 个人 IP 主页（单页 · 无标签页）
   自上而下：顶部信息（左头像+名称 / 右身份·学院·地址·邮箱·微信）→ 六维雷达
            → 档案板块 → 作品（小红书卡片，来自证据柜）→ 作品详情页
   本文件同时导出 IPM.profilePage：一套可复用的主页骨架，
   「IP 集合」里每个账号的主页（js/views/collection.js）与证据柜卡片（js/views/evidence.js）
   都用它渲染，保证全站排版完全一致。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const P = () => IPM.data.profile;

  const ICON = {
    book: '<path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h5A1.5 1.5 0 0 1 10 3.5v9A1.5 1.5 0 0 0 8.5 11h-5A1.5 1.5 0 0 0 2 12.5V3.5Z"/><path d="M10 3.5A1.5 1.5 0 0 1 11.5 2h3A1.5 1.5 0 0 1 16 3.5v9a1.5 1.5 0 0 0-1.5-1.5h-3A1.5 1.5 0 0 0 10 12.5v-9Z"/>',
    box: '<path d="M8 1.5 15 5v6l-7 3.5L1 11V5l7-3.5Z"/><path d="M1 5l7 3.5L15 5M8 8.5V15"/>',
    chat: '<path d="M2 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-3.5 2.5V11H4a2 2 0 0 1-2-2V4Z"/>',
    place: '<path d="M8 15s5-4.2 5-8A5 5 0 0 0 3 7c0 3.8 5 8 5 8Z"/><circle cx="8" cy="7" r="1.8"/>',
    mail: '<rect x="1.5" y="3" width="13" height="10" rx="1.6"/><path d="M2 4.5 8 9l6-4.5"/>',
    link: '<path d="M6.5 9.5 9.5 6.5"/><path d="M7 4.5 8.6 3a3 3 0 0 1 4.4 4.4L11.5 9"/><path d="M9 11.5 7.4 13a3 3 0 0 1-4.4-4.4L4.5 7"/>',
    star: '<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6 4.2 13.6l.7-4.3-3.1-3 4.3-.6L8 1.8Z"/>',
    pin: '<path d="M9 1.5 14.5 7l-2 2-1-1-3 3 .5 2.5-1.5 1.5-2.5-2.5L2 15.5l1-3-2.5-2.5L2 8.5 4.5 9l3-3-1-1 2-2Z"/>',
    id: '<rect x="1.5" y="3" width="13" height="10" rx="2"/><circle cx="5.5" cy="8" r="1.6"/><path d="M3.2 12c.4-1.4 1.3-2 2.3-2s1.9.6 2.3 2"/>',
    check: '<path d="M3 8.5 6.2 12 13 4.5"/>',
    pen: '<path d="M9.6 2.6l3.8 3.8L5.2 14.6H1.4v-3.8L9.6 2.6z"/><path d="M8.4 3.8l3.8 3.8"/>',
    share: '<path d="M8 1.8v8.4"/><path d="M4.8 5 8 1.8 11.2 5"/><path d="M2.6 9.2v3.4A1.4 1.4 0 0 0 4 14h8a1.4 1.4 0 0 0 1.4-1.4V9.2"/>',
    qr: '<rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="9" y="1.5" width="5.5" height="5.5" rx="1"/><rect x="1.5" y="9" width="5.5" height="5.5" rx="1"/><path d="M9.5 9.5h2v2h-2zM12.5 12.5h2v2h-2zM12.5 9.5h2M9.5 12.5v2"/>',
    upload: '<path d="M8 11V2.5"/><path d="M4.5 6 8 2.5 11.5 6"/><path d="M1.5 10.5v2A1.5 1.5 0 0 0 3 14h10a1.5 1.5 0 0 0 1.5-1.5v-2"/>',
    users: '<circle cx="6.2" cy="5.6" r="2.4"/><path d="M1.8 13.6c.5-2.7 2.1-4 4.4-4s3.9 1.3 4.4 4"/><path d="M10.8 3.6a2.3 2.3 0 0 1 0 4.4"/><path d="M12.3 9.9c1.2.5 1.9 1.6 2.1 3.3"/>',
    heart: '<path d="M8 13.9S2.1 10.4 2.1 6.5A3.1 3.1 0 0 1 8 4.7a3.1 3.1 0 0 1 5.9 1.8c0 3.9-5.9 7.4-5.9 7.4Z"/>',
    grid: '<rect x="2" y="2" width="5" height="5" rx="1.2"/><rect x="9" y="2" width="5" height="5" rx="1.2"/><rect x="2" y="9" width="5" height="5" rx="1.2"/><rect x="9" y="9" width="5" height="5" rx="1.2"/>'
  };
  const ico = (n, size) => `<svg class="ipg-ico" width="${size || 16}" height="${size || 16}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;
  const toneClass = (t) => 't-' + (t || 'blue');

  /* 2026-12-17 首页 v2：24 栅格图标（铃铛 / 设置齿轮 / 加号），与原型首页 Appbar 同款 */
  const ICON24 = {
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    plus: '<path d="M12 4a1 1 0 0 1 1 1v6h6a1 1 0 1 1 0 2h-6v6a1 1 0 1 1-2 0v-6H5a1 1 0 1 1 0-2h6V5a1 1 0 0 1 1-1z"/>'
  };
  const ico24 = (n, size) => `<svg class="hm-svg" width="${size || 22}" height="${size || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON24[n] || ''}</svg>`;

  /* ------------------------------------------------------------ 小部件 */
  /* 头像：个人 IP 页用二次元头像图；上传过自己的头像（profile.avatar 的 dataURL）时优先显示它；
     社区里的其他账号仍是首字母圆形 */
  const AVATAR_IMG = 'assets/avatar-linxiaoman.svg';
  function avatar(p, photo) {
    const up = p && p.avatar ? String(p.avatar) : '';
    const src = up || (photo ? AVATAR_IMG : '');
    const inner = `<span>${U.esc(((p && p.name) || 'IP').slice(0, 1))}</span>`
      + (src ? `<img src="${U.attr(src)}" alt="${U.attr((p && p.name) || 'IP')} 的头像" />` : '');
    return `<div class="ipg-avatar ${toneClass('blue')}">${inner}
      <svg class="ipg-avatar-ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="57"/></svg>
    </div>`;
  }

  function badge(b) {
    return `<button class="ipg-badge ${toneClass(b.tone)}" data-act="prof-badge" data-id="${U.esc(b.id)}" title="${U.esc(b.desc)}">
      <span class="ipg-badge-dot">${ico('check', 13)}</span><span>${U.esc(b.label)}</span>
    </button>`;
  }

  /* 社交账号：头像 + 平台标 + 用户名 + 粉丝数 */
  function socialBlock(p) {
    const list = (p.social || []);
    if (!list.length) return '';
    return `<div class="ipg-social">
      ${list.map((s) => `<div class="ipg-soc ${toneClass(s.tone)}" title="${U.esc(s.name)} · ${U.esc(s.handle)}">
        <span class="ipg-soc-av">${U.esc((s.handle || s.name || '?').slice(0, 1))}</span>
        <span class="ipg-soc-main">
          <span class="ipg-soc-top"><i class="ipg-soc-mark">${U.esc(s.mark || s.name.slice(0, 1))}</i>${U.esc(s.name)}</span>
          <span class="ipg-soc-name">${U.esc(s.handle)}</span>
          <span class="ipg-soc-fans">粉丝 ${U.esc(s.fans)}</span>
        </span>
      </div>`).join('')}
    </div>`;
  }

  /* ============================================================================
     共享骨架：IP 主页 / IP 集合账号主页 / 证据柜卡片 / 作品详情页共用
     ========================================================================== */

  /* 顶部：左 = 头像 + 名称 + 简介；右 = 身份 / 学院 / 地址 / 邮箱 / 微信等 */
  function heroHtml(p, meta, photo) {
    return `<header class="ipg-hero">
      <div class="ipg-hero-id">
        ${avatar(p, photo)}
        <div class="ipg-hero-tx">
          <h1 class="ipg-name">${U.esc(p.name || '')}</h1>
          <div class="ipg-handle">${U.esc(p.handle || '')}</div>
          <p class="ipg-bio">${U.esc(p.q1 || '')}</p>
        </div>
      </div>
      <ul class="ipg-meta ipg-hero-meta">
        ${(meta || []).map(([ic, tx]) => `<li>${ico(ic, 15)}<span>${U.esc(tx)}</span></li>`).join('')}
      </ul>
    </header>`;
  }

  /* 顶部数据通栏：粉丝 / 点赞 / 作品数，每项 = 图标 + 文字 + 数据（文字紧跟图标，让用户知道图标含义）
     stats = [[图标名, 数值, 名称], ...] */
  function statsHtml(stats) {
    const items = (stats || []).filter((s) => s && s[0] != null);
    if (!items.length) return '';
    return `<div class="ipg-stats">${items.map(([ic, n, lb]) => `<span class="ipg-stat"${lb ? ` title="${U.attr(lb)}" aria-label="${U.attr(lb + ' ' + n)}"` : ''}>${ico(ic, 20)}${lb ? `<i class="ipg-stat-lb">${U.esc(lb)}</i>` : ''}<b>${U.esc(String(n))}</b></span>`).join('')}</div>`;
  }

  /* 六维雷达卡：三条线（蓝=有效性 / 绿=数量 / 红=质量）+ 图例（线 + 名称）
     三个分数由 ui.radar 直接写在每个概念旁边，这里不再单独列数值 */
  function radarCard(o) {
    o = o || {};
    const chips = (o.chips || []).map(([k, v]) => `<span class="ipg-radar-chip">${U.esc(k)} <b>${U.esc(String(v))}</b></span>`).join('');
    const meta = ui.metaOf(o);
    return `<section class="ipg-card ipg-radar t-${o.tone || 'blue'}"${o.id ? ` id="${U.esc(o.id)}"` : ''}>
      <div class="ipg-card-hd"><span class="ipg-hd-t">${ui.titleIc(o.title || '六维雷达 · 作品融合分')}${U.esc(o.title || '六维雷达 · 作品融合分')}</span>
        ${meta ? `<span class="ipg-muted">${U.esc(meta)}</span>` : ''}</div>
      <div class="ipg-radar-top">
        ${ui.badge(o.status || '观察', o.tone || 'blue')}
        <b class="ipg-radar-num">${o.overall}<small>%</small></b>
        <span class="ipg-radar-lb">六维融合分</span>
        ${chips}
      </div>
      <div class="dim-radar-flex">
        <div class="ipg-radar-svg">${ui.radar(o.items || [], o.size || 300, { label: o.aria || '六维雷达：蓝线有效性、绿线数量、红线质量' })}</div>
        ${ui.radarRules()}
      </div>
    </section>`;
  }

  /* 档案板块：主页只显示「基本信息」；下面一个「扩展」按钮，点开是「五问」完整信息 */
  function archGroupHtml(g) {
    return `<div class="ipg-arch-g">
        <div class="ipg-arch-gt">${U.esc(g.title)}</div>
        <div class="ipg-kvs">
          ${(g.rows || []).map(([k, v]) => `<div class="ipg-kv"><span>${U.esc(k)}</span><b>${U.esc(v || '—')}</b></div>`).join('')}
        </div>
      </div>`;
  }
  function archiveCard(o) {
    o = o || {};
    const all = o.groups || [];
    const five = all.filter((g) => g.title !== '基本信息');
    return `<section class="ipg-card ipg-archive"${o.id ? ` id="${U.esc(o.id)}"` : ''}>
      <div class="ipg-card-hd"><span class="ipg-hd-t">${ui.titleIc(o.title || '档案')}${U.esc(o.title || '档案')}</span></div>
      <div class="ipg-arch-groups">${five.map(archGroupHtml).join('')}</div>
      <button class="ipg-arch-expand" data-act="prof-arch-more">查看完整档案</button>
      ${o.actions ? `<div class="btn-row ipg-arch-actions">${o.actions}</div>` : ''}
    </section>`;
  }

  /* 「查看完整档案」：居中弹窗 —— 基本信息 + 五问 + 粉丝 / 点赞 / 作品数，可编辑、可导出 */
  function openArchiveModal(o) {
    o = o || {};
    if (typeof document === 'undefined' || !document.createElement || !document.body) return null;
    const old = document.querySelector ? document.querySelector('.ipg-archive-mask') : null;
    if (old) old.remove();
    const p = o.profile || {};
    const groups = o.groups || [];
    const stats = o.stats || [];
    const pct = o.pct == null ? null : U.clamp(Number(o.pct) || 0, 0, 100);
    const mask = document.createElement('div');
    mask.className = 'ipg-modal-mask ipg-archive-mask';
    mask.innerHTML = `<div class="ipg-modal ipg-modal--archive" role="dialog" aria-modal="true" aria-label="完整档案">
      <div class="ipg-modal-hd">
        <div><b>完整档案 · ${U.esc(p.name || '我的 IP')}</b>
          <div class="tiny dim">${U.esc(p.handle || '')}${p.ipId ? ' · 档案编号 ' + U.esc(p.ipId) : ''}</div></div>
        <button class="ipg-modal-x" data-close title="关闭" aria-label="关闭">✕</button>
      </div>
      <div class="ipg-modal-bd">
        <div class="ipg-am-stats">
          ${stats.map((s) => `<div class="ipg-am-stat">${ico(s[0], 16)}<b>${U.esc(String(s[1]))}</b><span>${U.esc(s[2] || '')}</span></div>`).join('')}
        </div>
        ${pct != null ? `<div class="ipg-arch-prog"><div class="ipg-arch-bar"><i style="width:${pct}%"></i></div><b>${pct}%</b></div>` : ''}
        <div class="ipg-am-groups">${groups.map(archGroupHtml).join('')}</div>
      </div>
      <div class="ipg-modal-ft">
        ${o.editable ? `<button class="ipg-btn primary" data-act="go" data-view="profile-edit">填写 / 修改档案</button>` : ''}
        ${o.editable ? `<button class="ipg-btn" data-act="prof-export-img">导出图片</button>
        <button class="ipg-btn" data-act="prof-export-pdf">导出 PDF</button>` : ''}
        <button class="ipg-btn ghost" data-close>关闭</button>
      </div>
    </div>`;
    document.body.appendChild(mask);
    mask.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t === mask || (t.closest && t.closest('[data-close]'))) { mask.remove(); return; }
      if (t.closest && t.closest('[data-act="go"]')) mask.remove();
    });
    return mask;
  }

  /* 小红书卡片网格 */
  function cardsGrid(cards) {
    return `<div class="xg-grid">${(cards || []).join('')}</div>`;
  }

  /* 卡片封面：有图 / 视频用媒体，没有就用「文字封面」（保证每张卡都有图）
     o.featured = true 时在封面右上角加红色「代表作」徽标 */
  function coverHtml(o) {
    o = o || {};
    const seq = o.seq == null ? '' : `#${U.esc(String(o.seq))}`;
    const feat = o.featured ? featBadge() : '';
    if (o.media) {
      const isVid = !!o.isVid;
      return `<span class="xg-cover" data-ak="${U.esc(o.media.key)}" data-srv="${U.attr(o.media.serverUrl || '')}"
          data-kind="${isVid ? 'video' : 'image'}" data-title="${U.attr(o.title || '')}">
          <span class="xg-seq mono">${seq}</span>
          ${feat}
          <span class="xg-kind">${isVid ? '▶ 视频' : '图片'}</span>
        </span>`;
    }
    return `<span class="xg-cover xg-cover-text">
          <span class="xg-text">${U.esc(o.text || '文字作品')}</span>
          <span class="xg-seq mono">${seq}</span>
          ${feat}
          <span class="xg-kind">文字</span>
        </span>`;
  }

  /* 一张小红书式卡片：封面 + 标题 + 简介 + 底部一行（时间 / 分类 / 状态） */
  function card(o) {
    o = o || {};
    return `<a class="xg-card" href="${U.attr(o.href || '#/profile')}">
      ${o.cover || ''}
      <span class="xg-bd">
        <b>${U.esc(o.title || '未命名作品')}</b>
        <i>${U.esc(String(o.brief || '').slice(0, 60))}</i>
        <em>${o.meta || ''}</em>
      </span>
    </a>`;
  }

  /* 作品区：标题 + 卡片网格 */
  function worksSection(o) {
    o = o || {};
    const cards = o.cards || [];
    const meta = ui.metaOf(o);
    return `<div class="ipg-sec"><span class="ipg-hd-t">${ui.titleIc(o.title || '作品 · 来自证据柜')}${U.esc(o.title || '作品 · 来自证据柜')}</span>${meta ? `<span class="ipg-sec-hint">${U.esc(meta)}</span>` : ''}</div>
      ${cards.length ? cardsGrid(cards) : (o.empty || ui.empty('还没有作品', ''))}`;
  }

  /* 作品详情页（小红书内容页排版：左图右文；手机上图上文下） */
  function detailHtml(o) {
    o = o || {};
    const author = o.author || {};
    const tags = (o.tags || []).filter(Boolean);
    const meta = (o.meta || []).filter((r) => r && r[0]);
    return `<div class="view xhs-view">
      <div class="pub-top">
        <a class="btn ghost" href="${U.attr(o.backHref || '#/profile')}">${U.esc(o.backLabel || '← 返回')}</a>
        <span class="tiny dim">${U.esc(o.note || '')}</span>
      </div>
      <article class="xhs-detail">
        <div class="xhs-media">${o.figures || ''}</div>
        <div class="xhs-side">
          <div class="xhs-author">
            <span class="xhs-av">${U.esc((author.name || 'IP').slice(0, 1))}</span>
            <span class="xhs-author-tx"><b>${U.esc(author.name || '')}</b><i>${U.esc(author.handle || '')}</i></span>
            ${o.status ? `<span class="ipg-tag">${U.esc(o.status)}</span>` : ''}
          </div>
          <h1 class="xhs-title">${U.esc(o.title || '')}</h1>
          <div class="xhs-body">${U.esc(o.body || '')}</div>
          ${tags.length ? `<div class="xhs-tags">${tags.map((t) => `<span>#${U.esc(t)}</span>`).join('')}</div>` : ''}
          ${o.time ? `<div class="xhs-time">${U.esc(o.time)}</div>` : ''}
          ${meta.length ? `<div class="xhs-meta tiny dim">${meta.map(([k, v]) => `<span>${U.esc(k)}：<code class="mono">${U.esc(String(v == null ? '—' : v))}</code></span>`).join('')}</div>` : ''}
          ${o.actions ? `<div class="btn-row mt3">${o.actions}</div>` : ''}
          ${o.extra || ''}
        </div>
      </article>
      ${o.others && o.others.length ? `<div class="ipg-sec">${U.esc(o.othersTitle || '更多作品')}</div>${cardsGrid(o.others)}` : ''}
    </div>`;
  }

  /* ------------------------------------------------------------ 作品（证据柜） */
  const WORK_DIMS = { visual: 'IP 形象', interest: '兴趣', ability: '技能', persona: '人格', capital: '资源', potential: '目标' };

  function recMedia(state, rec) {
    return (state.assets || []).filter((a) => a && a.evidenceId === rec.id
      && (a.kind === 'image' || /^video\//i.test(a.mime || '')));
  }
  function feedItem(state, rec) {
    const media = recMedia(state, rec);
    return { rec, media, isVid: media.length ? /^video\//i.test(media[0].mime || '') : false };
  }
  function workFeed(state) {
    const ev = (state.evidence || []).slice();
    ev.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
    return ev.map((rec) => feedItem(state, rec));
  }
  function hydrateMedia(root) {
    if (!root) return;
    root.querySelectorAll('[data-ak]').forEach(async (el) => {
      try {
        let url = '';
        const blob = await IPM.assetdb.get(el.getAttribute('data-ak'));
        if (blob) url = URL.createObjectURL(blob);
        else url = el.getAttribute('data-srv') || '';   /* 本机没有原件时退回服务器地址 */
        if (!url) return;
        if (el.getAttribute('data-kind') === 'video') {
          const v = document.createElement('video');
          v.src = url; v.muted = true; v.playsInline = true; v.controls = true;
          el.appendChild(v);
        } else {
          const img = new Image();
          img.src = url; img.alt = el.getAttribute('data-title') || '';
          el.appendChild(img);
        }
      } catch (e) { /* 文件读不到时保留占位 */ }
    });
  }

  /* 文字作品没有图片：用简介开头生成一张「文字封面」 */
  function coverText(rec) {
    const t = String(rec.note || rec.name || '').replace(/\s+/g, ' ').trim();
    return t.slice(0, 30) || '文字作品';
  }

  /* 证据柜里的一条作品 → 小红书卡片（IP 主页与证据柜页共用同一张卡）
     state 可省略：省略时读 IPM.store.state；代表作卡片右上角显示红色徽标 */
  function workCard(item, href, state, opts) {
    const rec = item.rec;
    const seq = (rec.sealed && rec.sealed.seq) != null ? rec.sealed.seq : '?';
    const brief = String(rec.note || '').replace(/\s+/g, ' ').trim() || '证据柜里的作品';
    /* 2026-12-17 首页参考图：作品卡的元信息行 = 分类 · 状态 · 类型（视频 / 图片 / 文字） */
    const kindLabel = item.media.length ? (item.isVid ? '视频' : '图片') : '文字';
    /* 2026-12-30：证据柜传 owner，卡片元信息行追加「负责人」；主页 / 公开页不传，保持原样 */
    const ownerTag = opts && opts.owner ? ' · 负责人 ' + U.esc(opts.owner) : '';
    return card({
      href: href || ('#/work/' + rec.id),
      cover: coverHtml({
        media: item.media[0], isVid: item.isVid, seq, text: coverText(rec), title: rec.name,
        featured: isFeatured(state, rec.id)
      }),
      title: rec.name || '未命名作品',
      brief,
      meta: `${U.esc(WORK_DIMS[rec.dim] || rec.dim || '—')} · ${U.esc(rec.status || '待核')} · ${U.esc(kindLabel)}${ownerTag}`
    });
  }

  /* ------------------------------------------------------------ 自己的主页 */
  function radarItems(state, six) {
    const rs = (IPM.engine.metrics && IPM.engine.metrics.radarScores)
      ? IPM.engine.metrics.radarScores(state) : { dims: [], overall: six.completeness };
    const rmap = {};
    rs.dims.forEach((m) => { rmap[m.id] = m; });
    const metricOf = (id) => rmap[id] || { composite: 0, validity: 0, quantity: 0, quality: 0 };
    const items = six.dims.map((x) => {
      const m = metricOf(x.dim.id);
      return {
        label: (x.dim.name || '').replace('IP 形象', 'IP形象'),
        value: m.composite,
        validity: m.validity,
        quantity: m.quantity,
        quality: m.quality,
        tip: '有效性 ' + m.validity + ' · 数量 ' + m.quantity + ' · 质量 ' + m.quality,
        link: '#/dim/' + x.dim.id
      };
    });
    return { items, overall: rs.overall };
  }

  function archiveGroups(p) {
    return [
      { title: '基本信息', rows: [['姓名', p.name], ['身份', p.role], ['学院 / 专业', [p.college, p.major].filter(Boolean).join(' · ')]] },
      { title: '五问', rows: [['你是谁', p.q1], ['做什么', p.q2], ['怎么做', p.q3], ['能提供什么', p.q4], ['如何联系', p.q5]] }
    ];
  }

  /* 2026-12-17 首页 v2：hero 不再逐行列 meta，联系方式 / 档案编号移入「完整档案」弹窗 */
  function archiveGroupsFull(p) {
    return archiveGroups(p).concat([{
      title: '联系与编号',
      rows: [['所在地', p.location], ['邮箱', p.email], ['微信', p.wechat], ['档案编号', p.ipId]]
    }]);
  }

  /* ------------------------------------------------------------ 代表作（最多 3 个）
     存在 state.featured（证据 ID 数组），不改动证据记录本身，避免触碰 sealed 内容与哈希链。
     state.featured 还没被设置过（不是数组）时，默认把作品区的前 3 件当成代表作；
     一旦在证据柜 / 证据输入里手动设置过，就完全按用户选的来（哪怕是空数组）。 */
  const FEATURED_MAX = 3;
  function featuredIsDefault(state) {
    const st = state || (IPM.store && IPM.store.state) || {};
    return !Array.isArray(st.featured);
  }
  function defaultFeaturedIds(state) {
    const st = state || (IPM.store && IPM.store.state) || {};
    const ev = (st.evidence || []).slice();
    /* 与作品区同一排序（按时间倒序），保证「前三个」就是页面上看到的前三张卡 */
    ev.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
    return ev.map((e) => e && e.id).filter(Boolean).slice(0, FEATURED_MAX);
  }
  function featuredIds(state) {
    const st = state || (IPM.store && IPM.store.state) || {};
    if (!Array.isArray(st.featured)) return defaultFeaturedIds(st);
    const list = st.featured;
    const alive = (st.evidence || []).map((e) => e && e.id);
    return list.filter((id, i) => list.indexOf(id) === i && alive.indexOf(id) >= 0).slice(0, FEATURED_MAX);
  }
  function isFeatured(state, id) { return featuredIds(state).indexOf(id) >= 0; }
  const FEAT_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6L8 1.6z"/></svg>';
  const featBadge = () => `<span class="xg-feat" title="代表作">${FEAT_ICON}代表作</span>`;

  /* ============================================================================
     2026-12-17 首页 v2（按最新设计参考图）
     顶部 Appbar（头像 + 姓名 / 铃铛 / 设置）→ 浅橙 Hero 卡（问候 · 吉祥物 · 开始创作 · 身份标签 · 三项数据）
     → 深色六维雷达卡 →「你是谁 / 做什么 + 查看完整档案」→ 作品 2 列卡片
     ========================================================================== */
  function render(state) {
    const p = state.profile || P().seed();
    let six = { dims: [], reds: [], ambers: [], completeness: 0, evidenceCount: 0, totalReq: 0, satReq: 0, status: '观察' };
    try { six = IPM.engine.sixdim.analyzeAll(state); } catch (e) { /* 保底 */ }
    const radar = radarItems(state, six);
    const worksCount = (state.evidence || []).length;

    const edu = [p.college, p.major].filter(Boolean).join(' · ');
    const city = String(p.location || '').split('·')[0].trim();
    const chips = [
      p.role ? `<span class="hm-chip brand">${U.esc(p.role)}</span>` : '',
      edu ? `<span class="hm-chip">${U.esc(edu)}</span>` : '',
      city ? `<span class="hm-chip">${U.esc(city)}</span>` : ''
    ].join('');

    const stat = (n, lb) => `<div class="hm-stat"><b>${U.esc(String(n))}</b><span>${U.esc(lb)}</span></div>`;
    const rchips = [['标红', six.reds.length], ['黄码', six.ambers.length], ['已核', six.evidenceCount]]
      .map(([k, v]) => `<span class="hm-rchip${k === '标红' ? ' red' : ''}">${U.esc(k)} ${U.esc(String(v))}</span>`).join('');

    return `<div class="view ipg-wrap">
      <div class="ipg ipg-home">
        <header class="hm-appbar">
          <div class="hm-who">
            ${avatar(p, true)}
            <b class="hm-name">${U.esc(p.name || '')}</b>
          </div>
          <div class="hm-bar-r">
            <button type="button" class="hm-iconbtn" data-act="prof-notify" aria-label="提醒" title="提醒">${ico24('bell')}<i class="hm-reddot"></i></button>
            <button type="button" class="hm-iconbtn" data-act="go" data-view="settings" aria-label="设置" title="设置">${ico24('gear')}</button>
          </div>
        </header>

        <section class="hm-hero" aria-label="个人 IP 首页">
          <div class="hm-hero-copy">
            <h1 class="hm-hi">你好，${U.esc(p.name || '')}</h1>
            <p class="hm-slogan">把做过的事，写成可复用的 IP 资产。</p>
          </div>
          <div class="hm-meta">${chips}</div>
          <div class="hm-stats">${stat(Number(p.fans) || 0, '粉丝')}${stat(Number(p.likes) || 0, '点赞')}${stat(worksCount, '作品')}</div>
        </section>

        <main class="ipg-main hm-main">
          <section class="hm-radar" id="ipgRadar" aria-label="六维雷达与融合分">
            <div class="hm-radar-top">
              <div class="hm-radar-score">
                <b class="hm-radar-num">${U.esc(String(radar.overall))}<small>%</small></b>
                <span class="hm-radar-cap">六维融合分</span>
              </div>
              <div class="hm-radar-chips">${rchips}</div>
            </div>
            <div class="dim-radar-flex">
              <div class="hm-radar-svg">${ui.radar(radar.items, 300, { label: '六维雷达：橙线有效性、浅蓝线数量、青绿线质量' })}</div>
              ${ui.radarRules()}
            </div>
          </section>

          <section class="hm-archive" id="ipgArchive" aria-label="档案">
            <div class="hm-arch-row"><div class="hm-arch-k">你是谁</div><div class="hm-arch-v">${U.esc(p.q1 || '—')}</div></div>
            <div class="hm-arch-row"><div class="hm-arch-k">做什么</div><div class="hm-arch-v">${U.esc(p.q2 || '—')}</div></div>
            <button type="button" class="hm-arch-btn" data-act="prof-arch-more">查看完整档案</button>
            <div class="hm-tools">
              <button type="button" class="hm-tool" data-act="go" data-view="profile-edit">${ico('pen', 15)}编辑档案</button>
              <button type="button" class="hm-tool" data-act="prof-copy" data-hash="#/profile" title="分享 / 复制主页链接">${ico('share', 15)}分享主页</button>
              <button type="button" class="hm-tool" data-act="prof-qr" data-hash="#/profile" title="显示 IP 主页二维码">${ico('qr', 15)}二维码</button>
            </div>
          </section>

          <div class="hm-works-hd"><h2>作品</h2><span class="hm-works-n">${worksCount} 件</span></div>
          ${worksCount ? cardsGrid(workFeed(state).map((it) => workCard(it, undefined, state))) : ui.empty('证据柜还是空的', '去「证据输入」录入代表作')}

          <div class="ipg-foot">
            证据 ${worksCount} 条 · 材料 ${(state.assets || []).length} 件 · 台词 ${U.esc(p.testimony ? p.testimony.length : 0)} 句 ·
            <button class="ipg-link" data-act="prof-export">导出档案为图片或 PDF</button>
          </div>
        </main>
      </div>
    </div>`;
  }

  function notFound(title, backHref, backLabel) {
    return `<div class="view"><section class="card"><div class="card-bd">
      <div class="h2">${U.esc(title)}</div>
      <div class="btn-row mt3"><a class="btn primary" href="${U.attr(backHref || '#/profile')}">${U.esc(backLabel || '← 返回')}</a></div>
    </div></section></div>`;
  }

  /* 作品详情页：左图右文 + 证据链与核验操作（由 evidence.js 提供） */
  function workDetail(state, id) {
    const rec = (state.evidence || []).find((x) => x.id === id);
    if (!rec) return notFound('没有找到这件作品', '#/profile', '← 返回作品');
    const p = state.profile || P().seed();
    const item = feedItem(state, rec);
    const seq = (rec.sealed && rec.sealed.seq) != null ? rec.sealed.seq : '?';
    const hash = (rec.sealed && rec.sealed.hash) || '';
    const figures = item.media.length
      ? item.media.map((m) => {
        const isVid = /^video\//i.test(m.mime || '');
        return `<div class="xhs-figure" data-ak="${U.esc(m.key)}" data-srv="${U.attr(m.serverUrl || '')}"
          data-kind="${isVid ? 'video' : 'image'}" data-title="${U.attr(m.name || '')}">
          ${isVid ? '<span class="xg-kind">▶ 视频</span>' : ''}
        </div>`;
      }).join('')
      : `<div class="xhs-figure xhs-figure-text"><span class="xg-text">${U.esc(coverText(rec))}</span></div>`;
    const others = workFeed(state).filter((x) => x.rec.id !== rec.id).slice(0, 6).map((it) => workCard(it, undefined, state));
    const ops = (typeof IPM.evidenceOps === 'function') ? IPM.evidenceOps(state, rec) : '';
    return detailHtml({
      backHref: '#/profile',
      backLabel: '← 返回作品',
      note: '作品详情 · 来自证据柜',
      figures,
      author: { name: p.name, handle: p.handle },
      status: rec.status || '待核',
      title: rec.name || '未命名作品',
      body: rec.note || '（这条作品还没有写简介）',
      tags: [WORK_DIMS[rec.dim] || rec.dim || '未分类', rec.kind || '作品', String(seq)],
      time: '上传于 ' + (rec.ts || '—'),
      meta: [['证据 ID', rec.id], ['哈希', IPM.hash.short(hash, 18) || '—']],
      actions: '<a class="btn" href="#/evidence">查看证据柜 →</a>',
      extra: ops,
      othersTitle: '更多作品',
      others
    });
  }

  /* ------------------------------------------------------------ 二维码弹窗 */
  function qrSvgFor(url) {
    try { return IPM.qr.svg(url, { pixel: 6, margin: 3, label: 'IP 主页二维码 ' + url }); }
    catch (e) { return ''; }
  }
  function isLocalUrl(url) {
    return /^file:/i.test(url)
      || /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i.test(url)
      || /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url);
  }
  function openQrModal(p, url) {
    if (typeof document === 'undefined' || !document.createElement || !document.body) return;
    const old = document.querySelector ? document.querySelector('.ipg-qr-mask') : null;
    if (old) old.remove();
    const mask = document.createElement('div');
    mask.className = 'ipg-modal-mask ipg-qr-mask';
    mask.innerHTML = `<div class="ipg-modal ipg-modal--qr" role="dialog" aria-modal="true" aria-label="IP 主页二维码">
      <div class="ipg-modal-hd">
        <div><b>IP 主页二维码</b><div class="tiny dim">别人扫码就能打开这个 IP 主页</div></div>
        <button class="ipg-modal-x" data-close title="关闭" aria-label="关闭">✕</button>
      </div>
      <div class="ipg-modal-bd">
        <div class="ipg-qr-box" id="pfQrBox">${qrSvgFor(url) || '<div class="ipg-qr-err">这个链接太长，生成不了二维码；请复制下面的链接分享。</div>'}</div>
        <div class="ipg-qr-who"><b>${U.esc(p.name || '我的 IP 主页')}</b><span>${U.esc(p.handle || '')}</span></div>
        <label class="ipg-qr-field"><span>扫码访问的地址</span>
          <input id="pfQrUrl" class="ipg-up-note" value="${U.attr(url)}" spellcheck="false" autocomplete="off"></label>
        <div class="ipg-qr-warn" id="pfQrWarn"${isLocalUrl(url) ? '' : ' hidden'}>当前是本机 / 内网地址，别人扫不到；把它换成公网地址（部署或隧道地址）即可。</div>
      </div>
      <div class="ipg-modal-ft">
        <button class="ipg-btn" data-close>关闭</button>
        <button class="ipg-btn primary" data-qr-copy>复制链接</button>
      </div>
    </div>`;
    document.body.appendChild(mask);
    const box = mask.querySelector('#pfQrBox');
    const input = mask.querySelector('#pfQrUrl');
    const warn = mask.querySelector('#pfQrWarn');
    mask.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t === mask || (t.closest && t.closest('[data-close]'))) { mask.remove(); return; }
      if (t.closest && t.closest('[data-qr-copy]')) {
        const text = input ? String(input.value || '').trim() : url;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
              .then(() => ui.toast('已复制主页链接', 'ok'), () => ui.toast('复制失败：浏览器不允许剪贴板', 'err'));
          } else { throw new Error('no clipboard'); }
        } catch (e) { ui.toast('复制失败：' + e.message, 'err'); }
      }
    });
    if (input) {
      input.addEventListener('input', () => {
        const v = String(input.value || '').trim();
        if (box) box.innerHTML = (v && qrSvgFor(v)) || '<div class="ipg-qr-err">请输入要生成二维码的地址。</div>';
        if (warn) warn.hidden = !isLocalUrl(v);
      });
    }
  }

  /* ------------------------------------------------------------ 分享 */
  function shareUrl(hash) {
    const base = (typeof location !== 'undefined' && location.href) ? String(location.href).split('#')[0] : '';
    return base + (hash || '#/profile');
  }
  function copyShare(ctx, text, hash) {
    const url = shareUrl(hash);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text + '  ' + url)
          .then(() => ctx.toast('已复制主页信息（可粘贴到微信/邮件）', 'ok'),
            () => ctx.toast('复制失败：浏览器不允许剪贴板', 'err'));
      } else { throw new Error('no clipboard'); }
    } catch (e) { ctx.toast('复制失败：' + e.message, 'err'); }
    return { render: false };
  }

  /* ------------------------------------------------------------ 导出档案（图片 / PDF）
     零依赖：先用 canvas 画一张档案图，再导出 PNG，或把同一张图包进一份单页 PDF。 */
  function archiveModel(state) {
    const p = state.profile || P().seed();
    const feat = featuredIds(state)
      .map((id) => (state.evidence || []).find((e) => e && e.id === id))
      .filter(Boolean);
    return {
      p, comp: P().completeness(p), groups: archiveGroups(p), feat,
      evidenceCount: (state.evidence || []).length
    };
  }

  function wrapLines(g, text, maxW) {
    const out = [];
    String(text == null ? '' : text).split('\n').forEach((seg) => {
      let line = '';
      for (const ch of seg) {
        const t = line + ch;
        if (line && g.measureText(t).width > maxW) { out.push(line); line = ch; } else { line = t; }
      }
      out.push(line);
    });
    return out.length ? out : [''];
  }

  function drawArchive(state) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const cv = document.createElement('canvas');
    if (!cv || typeof cv.getContext !== 'function') return null;
    const W = 1240, H = 2800, PAD = 72, CW = W - PAD * 2, maxW = CW - 40;
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    if (!g) return null;
    const SANS = "-apple-system,'PingFang SC','Microsoft YaHei','Segoe UI',sans-serif";
    const font = (px, w) => { g.font = (w || 400) + ' ' + px + 'px ' + SANS; };
    const text = (str, x, y, color) => { g.fillStyle = color || '#0f172a'; g.fillText(String(str == null ? '' : str), x, y); };

    g.fillStyle = '#f4f7fd'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff';
    g.beginPath();
    if (typeof g.roundRect === 'function') g.roundRect(PAD / 2, PAD / 2, W - PAD, H - PAD, 40);
    else g.rect(PAD / 2, PAD / 2, W - PAD, H - PAD);
    g.fill();

    const m = archiveModel(state);
    const p = m.p;
    const x = PAD;
    let y = PAD + 40;

    font(20, 600); text('IP · MEDIC · 个人 IP 档案', x, y, '#64748b'); y += 58;
    font(56, 700); text(p.name || '未署名', x, y, '#0f172a'); y += 40;
    font(24, 400); text([p.handle, p.role].filter(Boolean).join(' · '), x, y, '#64748b'); y += 52;

    font(22, 600); text('档案完整度', x, y, '#334155');
    const pctText = m.comp.pct + '%';
    text(pctText, x + maxW - g.measureText(pctText).width, y, '#1d4fd0');
    y += 18;
    g.fillStyle = '#e6edf7'; g.fillRect(x, y, maxW, 12);
    g.fillStyle = '#2f6fed'; g.fillRect(x, y, maxW * Math.max(0, Math.min(100, m.comp.pct)) / 100, 12);
    y += 60;

    m.groups.forEach((grp) => {
      font(24, 700); text(grp.title, x, y, '#1d4fd0'); y += 38;
      (grp.rows || []).forEach(([k, v]) => {
        font(22, 500); text(k, x, y, '#64748b');
        const lines = wrapLines(g, v || '—', maxW - 220);
        lines.forEach((ln, i) => { text(ln, x + 220, y + i * 34, '#0f172a'); });
        y += Math.max(34, lines.length * 34) + 10;
      });
      y += 24;
    });

    font(24, 700); text('代表作（' + m.feat.length + ' / 3）', x, y, '#1d4fd0'); y += 38;
    if (!m.feat.length) { font(22, 400); text('暂未设置', x, y, '#64748b'); y += 40; }
    m.feat.forEach((rec, i) => {
      font(22, 500);
      const lines = wrapLines(g, (i + 1) + '. ' + (rec.name || '未命名作品'), maxW);
      lines.forEach((ln, k) => { text(ln, x, y + k * 34, '#0f172a'); });
      y += lines.length * 34 + 8;
    });

    y += 34;
    font(20, 400); text('证据 ' + m.evidenceCount + ' 条 · 生成于 ' + U.ts(), x, y, '#94a3b8');

    const usedH = Math.min(H, y + PAD);
    const out = document.createElement('canvas');
    if (!out || typeof out.getContext !== 'function') return null;
    out.width = W; out.height = usedH;
    const og = out.getContext('2d');
    if (!og) return null;
    og.drawImage(cv, 0, 0, W, usedH, 0, 0, W, usedH);
    return out;
  }

  function downloadBytes(filename, data, mime) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const blob = new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return filename;
  }

  /* 单页 PDF：把一张 JPEG 整页铺满（DeviceRGB + DCTDecode），零依赖 */
  function pdfFromJpeg(jpeg, imgW, imgH) {
    if (typeof TextEncoder === 'undefined') return null;
    const enc = new TextEncoder();
    const pageW = 595.28;
    const pageH = +(pageW * imgH / imgW).toFixed(2);
    const chunks = []; const offsets = []; let len = 0;
    const pushStr = (s) => { const u = enc.encode(s); chunks.push(u); len += u.length; };
    const pushBytes = (u) => { chunks.push(u); len += u.length; };
    const obj = (n, body) => { offsets[n] = len; pushStr(n + ' 0 obj\n' + body + '\nendobj\n'); };

    pushStr('%PDF-1.4\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW.toFixed(2) + ' ' + pageH.toFixed(2) + ']'
      + ' /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = len;
    pushStr('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH
      + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
    pushBytes(jpeg);
    pushStr('\nendstream\nendobj\n');
    const content = enc.encode('q\n' + pageW.toFixed(2) + ' 0 0 ' + pageH.toFixed(2) + ' 0 0 cm\n/Im0 Do\nQ\n');
    offsets[5] = len;
    pushStr('5 0 obj\n<< /Length ' + content.length + ' >>\nstream\n');
    pushBytes(content);
    pushStr('endstream\nendobj\n');

    const xrefAt = len;
    pushStr('xref\n0 6\n0000000000 65535 f \n');
    for (let i = 1; i <= 5; i++) pushStr(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    pushStr('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n');

    const out = new Uint8Array(len);
    let pos = 0;
    chunks.forEach((c) => { out.set(c, pos); pos += c.length; });
    return out;
  }

  /* ------------------------------------------------------------ 动作 */
  const ACTIONS = {
    'prof-copy'(el, ctx) {
      const p = ctx.state.profile || {};
      const text = [p.name, p.q1, p.sentence, p.email].filter(Boolean).join(' · ');
      return copyShare(ctx, text, ctx.data('hash') || '#/profile');
    },
    'prof-qr'(el, ctx) {
      const p = ctx.state.profile || {};
      openQrModal(p, shareUrl(ctx.data('hash') || '#/profile'));
      return { render: false };
    },
    'prof-notify'(el, ctx) {
      /* 铃铛：提醒 = 还有哪些页面没填完（与进入时的「还有 N 个页面没填完」弹层同源） */
      let body = '<p class="lede">暂时没有新提醒。</p>';
      try {
        const stt = IPM.onboardingStatus ? IPM.onboardingStatus(ctx.state) : null;
        if (stt) {
          const todo = [];
          if (stt.evMiss.length + stt.checkMiss.length > 0) todo.push({ v: 'evidence-input', t: '证据输入', d: '五问 / 他证 / 一句话 / 三项自检' });
          if (stt.sixMiss.length > 0) todo.push({ v: 'sixdim-form', t: '六维测量表', d: 'IP 形象 / 兴趣 / 技能 / 人格 / 资源 / 目标' });
          if (!stt.profileDone) todo.push({ v: 'profile-edit', t: '填写个人 IP 档案', d: '基本信息 / 一句话 / 素材三栏 / 授权核验' });
          if (todo.length) {
            body = `<p class="lede">还有 ${todo.length} 个页面没填完：</p>
              <div class="stack tight mt2">${todo.map((x) => `<button type="button" class="btn block" data-act="go" data-view="${x.v}">${U.esc(x.t)} · ${U.esc(x.d)}</button>`).join('')}</div>`;
          }
        }
      } catch (e) { /* noop */ }
      ui.sheet({ title: '提醒', body });
      return { render: false };
    },
    'prof-arch-more'(el, ctx) {
      const p = ctx.state.profile || P().seed();
      const comp = IPM.data.profile.completeness(p);
      openArchiveModal({
        profile: p,
        groups: archiveGroupsFull(p),
        pct: comp.pct,
        stats: [
          ['users', Number(p.fans) || 0, '粉丝'],
          ['heart', Number(p.likes) || 0, '点赞'],
          ['grid', (ctx.state.evidence || []).length, '作品']
        ],
        editable: true
      });
      return { render: false };
    },
    'prof-badge'(el, ctx) {
      const id = ctx.data('id');
      const b = ((ctx.state.profile || {}).achievements || []).find((x) => x.id === id);
      if (!b) return;
      ui.sheet({ title: '成就 · ' + b.label, body: `<p class="mb2">${U.esc(b.desc)}</p><div class="hint-box"><span class="k">口径</span><span>成就来自附件一的核验项与引导卡的三项自检，不靠自评。</span></div>` });
    },
    'prof-export'(el, ctx) {
      ui.sheet({
        title: '导出档案',
        body: `<p class="lede">把当前档案导出成一张图片或一份 PDF，方便直接发给别人。</p>
          <div class="btn-row mt3">
            ${ui.btn({ label: '导出为图片（PNG）', act: 'prof-export-img', cls: 'primary' })}
            ${ui.btn({ label: '导出为 PDF', act: 'prof-export-pdf' })}
          </div>
          <div class="hint-box mt3"><span class="k">内容</span><span>基本信息、五问、档案完整度与代表作；不含证据原件与哈希链。</span></div>`,
        foot: ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })
      });
      return { render: false };
    },
    'prof-export-img'(el, ctx) {
      const cv = drawArchive(ctx.state);
      if (!cv || typeof cv.toBlob !== 'function') { ctx.toast('当前环境不支持导出图片', 'err'); return { render: false }; }
      const name = 'IP-档案-' + ((ctx.state.profile || {}).name || 'me') + '-' + U.day() + '.png';
      cv.toBlob((blob) => {
        if (!blob) { ctx.toast('生成图片失败', 'err'); return; }
        downloadBytes(name, blob, 'image/png');
        ctx.toast('已导出档案图片', 'ok');
        ctx.closeSheet();
      }, 'image/png');
      return { render: false };
    },
    'prof-export-pdf'(el, ctx) {
      const cv = drawArchive(ctx.state);
      if (!cv || typeof cv.toDataURL !== 'function') { ctx.toast('当前环境不支持导出 PDF', 'err'); return { render: false }; }
      let url = '';
      try { url = cv.toDataURL('image/jpeg', 0.92); } catch (e) { url = ''; }
      const b64 = String(url).split(',')[1] || '';
      if (!b64) { ctx.toast('生成 PDF 失败', 'err'); return { render: false }; }
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const pdf = pdfFromJpeg(bytes, cv.width, cv.height);
      if (!pdf) { ctx.toast('生成 PDF 失败', 'err'); return { render: false }; }
      downloadBytes('IP-档案-' + ((ctx.state.profile || {}).name || 'me') + '-' + U.day() + '.pdf', pdf, 'application/pdf');
      ctx.toast('已导出档案 PDF', 'ok');
      ctx.closeSheet();
      return { render: false };
    }
  };

  IPM.registerView({
    id: 'profile', title: 'IP 主页', short: '主页', icon: '我',
    render: (state) => render(state),
    mount(el) {
      try {
        const st = IPM.store.state;
        const stt = IPM.onboardingStatus ? IPM.onboardingStatus(st) : null;
        if (stt) {
          const evCount = stt.evMiss.length + stt.checkMiss.length
            + stt.aiIssues.filter((x) => /^证据输入/.test(x)).length;
          const sixCount = stt.sixMiss.length
            + stt.aiIssues.filter((x) => /^六维/.test(x)).length;
          const profileCount = (stt.profileDone ? 0 : 1);
          const items = [];
          if (evCount > 0) items.push({
            view: 'evidence-input', label: '证据输入',
            desc: '五问 / 他证 / 一句话 / 三项自检', count: evCount
          });
          if (sixCount > 0) items.push({
            view: 'sixdim-form', label: '六维测量表',
            desc: 'IP 形象 / 兴趣 / 技能 / 人格 / 资源 / 目标', count: sixCount
          });
          if (profileCount > 0) items.push({
            view: 'profile-edit', label: '填写个人 IP 档案',
            desc: '基本信息 / 一句话 / 素材三栏 / 授权核验', count: 1
          });

          const old = document.querySelector ? document.querySelector('.ipg-modal-mask') : null;
          if (old) old.remove();

          const overviewOnly = !/^#\/profile\/.+/.test(String((typeof location !== 'undefined' && location.hash) || ''));
          if (items.length && overviewOnly) {
            const mask = document.createElement('div');
            mask.className = 'ipg-modal-mask';
            mask.innerHTML = `<div class="ipg-modal ipg-modal--list" role="dialog" aria-modal="true" aria-label="待填写的页面">
              <div class="ipg-modal-hd">
                <div><b>还有 ${items.length} 个页面没填完</b>
                  <div class="tiny dim">填完并保存后，这一项会自动消失；三个都完成就不再弹出。</div></div>
                <button class="ipg-modal-x" data-close title="关闭">✕</button>
              </div>
              <div class="ipg-modal-bd">
                <div class="ipg-modal-pages">
                  ${items.map((it) => `<button class="ipg-modal-page" data-act="go" data-view="${U.esc(it.view)}">
                    <span class="ipg-modal-page-ic">${it.view === 'sixdim-form' ? '测' : (it.view === 'profile-edit' ? '档' : '录')}</span>
                    <span class="ipg-modal-page-tx"><b>${U.esc(it.label)}</b><i>${U.esc(it.desc)}</i>
                      <em>还差 ${it.count} 项 · 去填写 →</em></span>
                  </button>`).join('')}
                </div>
              </div>
              <div class="ipg-modal-ft">
                <button class="ipg-btn ghost" data-close>稍后再说</button>
              </div>
            </div>`;
            document.body.appendChild(mask);
            mask.addEventListener('click', (ev) => {
              if (ev.target === mask) { mask.remove(); return; }
              if (ev.target.closest && ev.target.closest('[data-close]')) { mask.remove(); return; }
              if (ev.target.closest && ev.target.closest('[data-act="go"]')) setTimeout(() => mask.remove(), 0);
            });
          }
        }
      } catch (e) { /* 弹窗失败不影响主页渲染 */ }
      hydrateMedia(el);
    },
    actions: ACTIONS
  });

  IPM.registerView({
    id: 'work',
    title: '作品详情',
    short: '作品',
    icon: '作',
    render: (state, id) => workDetail(state, id || ''),
    mount(el) { hydrateMedia(el); },
    actions: {}
  });

  /* 供 IP 集合账号主页 / 证据柜卡片复用（同一套排版） */
  IPM.profilePage = {
    ico, avatar, heroHtml, statsHtml, radarCard, archiveCard, archiveGroups, openArchiveModal, cardsGrid, coverHtml, card, worksSection, detailHtml,
    workCard, workFeed, feedItem, recMedia, hydrateMedia, WORK_DIMS,
    featuredIds, isFeatured, featBadge, FEATURED_MAX, featuredIsDefault, defaultFeaturedIds,
    shareUrl, copyShare, openQr: openQrModal, actions: ACTIONS, notFound
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
