/* ============================================================================
   IP-MEDIC v3 · views/collection.js — IP 社区 + 他人账号主页
   #/collection                  分类列表（运动 / 兴趣 / 技能 / 娱乐 / 生活 / 知识 / 职场 / 穿搭 / 萌宠），按点赞 / 粉丝排名
   #/public/<accountId>          某个 IP 账号的主页（只读）：与「我的 IP 主页」同一套骨架（IPM.profilePage）
   #/pubwork/<accountId>.<序号>  该账号的代表作详情（同一套小红书内容页排版）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const C = () => IPM.data.collection;

  /* ------------------------------------------------------------ 2026-12-26 关注 / 点赞
     状态存 state.social：following = ['u04']，likedWorks = ['u04.0']。
     粉丝数 / 点赞数 = 原演示基数 + 我的关注 / 我对作品的点赞（数据显示在每个人的 IP 页）。 */
  function soc(state) {
    state = state || IPM.store.state;
    state.social = state.social || {};
    const s = state.social;
    if (!Array.isArray(s.following)) s.following = [];
    if (!Array.isArray(s.likedWorks)) s.likedWorks = [];
    return s;
  }
  const isFollowing = (state, id) => soc(state).following.indexOf(id) >= 0;
  const workKey = (a, i) => a.id + '.' + i;
  const isLiked = (state, key) => soc(state).likedWorks.indexOf(key) >= 0;
  function fansOf(state, a) { return (Number(a.fans) || 0) + (isFollowing(state, a.id) ? 1 : 0); }
  function likedWorksOf(state, a) { return a.works.filter((_, i) => isLiked(state, workKey(a, i))).length; }
  function likesOf(state, a) { return (Number(a.likes) || 0) + likedWorksOf(state, a); }
  /* 每件作品的点赞基数：把账号总点赞按 46% / 32% / 22% 分到 3 件作品上（演示数据） */
  function workBaseLikes(a, i) {
    const w = [0.46, 0.32, 0.22];
    return Math.round((Number(a.likes) || 0) * (w[i] != null ? w[i] : 0.1));
  }
  function workLikes(state, a, i) { return workBaseLikes(a, i) + (isLiked(state, workKey(a, i)) ? 1 : 0); }

  function currentSort(state) {
    return (state.ui && state.ui.colSort) === 'fans' ? 'fans' : 'likes';
  }

  /* 热门 IP 卡片（2026-12-17 参考图）：大封面 + 名字 + 「分类 · 1.2 万 关注」 */
  function hotCard(a, i) {
    const cat = C().catOf(a.cat);
    return `<a class="col-hot" href="#/public/${U.esc(a.id)}">
      <span class="cmp-cover cv${(i % 4) + 1}">
        <span class="cmp-cover-ava">${U.esc((a.name || 'I').slice(0, 1))}</span>
        <span class="cmp-cover-ic" aria-hidden="true">${U.esc(cat ? cat.icon : '')}</span>
      </span>
      <span class="cmp-hot-bd">
        <b>${U.esc(a.name)}</b>
        <i>${U.esc(cat ? cat.name : '')} · ${C().fmt(fansOf(IPM.store.state, a))} 关注</i>
      </span>
    </a>`;
  }


  /* 分类卡片：两列，点击进入该分类列表页 */
  function catCard(c, n) {
    return `<a class="col-catcard" href="#/collection/${U.esc(c.id)}">
      <span class="col-catcard-ic">${U.esc(c.icon)}</span>
      <span class="col-catcard-tx">
        <b>${U.esc(c.name)}</b>
        <i>${U.esc(c.desc)}</i>
        <em>${n} 个账号 · 查看 →</em>
      </span>
    </a>`;
  }

  function sortBar(state) {
    const s = currentSort(state);
    return `<div class="col-sorts">
      <span class="tiny dim">排序</span>
      <button class="col-sort${s === 'likes' ? ' on' : ''}" data-act="col-sort" data-by="likes">按点赞</button>
      <button class="col-sort${s === 'fans' ? ' on' : ''}" data-act="col-sort" data-by="fans">按粉丝</button>
    </div>`;
  }

  function row(state, a, i) {
    const cat = C().catOf(a.cat);
    const s = currentSort(state);
    const main = s === 'fans' ? fansOf(state, a) : likesOf(state, a);
    const rank = i + 1;
    return `<a class="col-row" href="#/public/${U.esc(a.id)}">
      <span class="col-rank${rank <= 3 ? ' top' : ''}">${rank <= 3 ? ['🥇', '🥈', '🥉'][rank - 1] : rank}</span>
      <span class="col-avatar">${U.esc((a.name || 'I').slice(0, 1))}</span>
      <span class="col-main">
        <b>${U.esc(a.name)}</b>
        <i>${U.esc(a.tagline)}</i>
        <em><span class="col-badge">${U.esc(cat ? cat.name : '')}</span>${U.esc(a.handle)} · ${U.esc(a.city)}</em>
      </span>
      <span class="col-stats">
        <span class="col-stat"><b>${C().fmt(main)}</b><i>${s === 'fans' ? '粉丝' : '点赞'}</i></span>
        <span class="col-stat dim"><b>${C().fmt(s === 'fans' ? likesOf(state, a) : fansOf(state, a))}</b><i>${s === 'fans' ? '点赞' : '粉丝'}</i></span>
        <span class="col-go">进主页 →</span>
      </span>
    </a>`;
  }

  /* 社区首页：2026-12-17 按要求去掉顶部「IP 社区」标题与分类 tab —— 页面最顶部就是「热门 IP」板块
     →「热门 IP / 查看全部」4 张 →「同方向的人」→ 全部分类 */
  function collectionView(state) {
    const hot = C().ranking('all', 'likes').slice(0, 4);
    const counts = C().counts();
    /* 同方向的人：固定取「兴趣」方向（非遗） */
    const sdCat = C().catOf('interest') || C().CATS[0];
    const sdTag = String(sdCat.desc || '').split('、')[0] || sdCat.name;
    const sdList = C().ranking(sdCat.id, 'likes').slice(0, 3);

    return `<div class="view col-view cmp">
      <section class="cmp-hot">
        <div class="cmp-hd"><h2>热门 IP</h2><a class="cmp-more" href="#/collection/all">查看全部</a></div>
        <div class="col-hotgrid">${hot.map((a, i) => hotCard(a, i)).join('')}</div>
      </section>

      <section class="cmp-same">
        <div class="cmp-hd"><h2>同方向的人</h2><span class="cmp-same-tag">${U.esc(sdCat.name)} · ${U.esc(sdTag)}</span></div>
        <div class="col-list cmp-people">${sdList.map((a, i) => row(state, a, i)).join('')}</div>
      </section>

      <section class="col-sec">
        <h3 class="col-sec-hd"><span class="hd-ic" aria-hidden="true">🗂️</span>全部分类</h3>
        <div class="col-catgrid">
          ${C().CATS.map((c) => catCard(c, counts[c.id] || 0)).join('')}
        </div>
      </section>

      ${ui.hint('怎么用', '先找到和你同一分类、但排名靠前的账号：看他发什么、怎么举证、怎么承接；再回「拆解」页把自己的账号拆一遍。')}
    </div>`;
  }

  /* 2026-12-17「查看全部」：全部 IP 的排序列表页（#/collection/all） */
  function allListView(state) {
    const s = currentSort(state);
    const list = C().ranking('all', s);
    return `<div class="view col-view">
      <div class="col-cattop">
        <a class="btn ghost" href="#/collection">← 返回 IP 社区</a>
        ${sortBar(state)}
      </div>
      <h3 class="col-sec-hd"><span class="hd-ic" aria-hidden="true">🌐</span>全部 IP · ${list.length}</h3>
      <div class="col-list">${list.map((a, i) => row(state, a, i)).join('')}</div>
    </div>`;
  }

  /* 分类列表页：顶部排序（按点赞 / 按粉丝），下面是该分类的 IP 列表 */
  function catListView(state, cat) {
    const s = currentSort(state);
    const list = C().ranking(cat.id, s);
    return `<div class="view col-view">
      <div class="col-cattop">
        <a class="btn ghost" href="#/collection">← 返回 IP 社区</a>
        ${sortBar(state)}
      </div>
      <h3 class="col-sec-hd"><span class="hd-ic" aria-hidden="true">${U.esc(cat.icon)}</span>${U.esc(cat.name)}</h3>
      <div class="col-list">${list.map((a, i) => row(state, a, i)).join('')}</div>
    </div>`;
  }

  /* 账号主页：与「我的 IP 主页」共用 IPM.profilePage 骨架（顶部左右排版 → 雷达 → 档案 → 作品），
     所有账号的排版样式完全一致 */
  function accountProfile(a) {
    return { name: a.name, handle: a.handle, q1: a.tagline };
  }
  function accountMeta(a, cat) {
    return [
      ['link', '分类 ' + (cat ? cat.name : '未分类')],
      ['id', '账号 ' + a.handle],
      ['place', a.city || '—'],
      ['chat', '粉丝 ' + C().fmt(a.fans)],
      ['star', '点赞 ' + C().fmt(a.likes)],
      ['box', '代表作 ' + a.works.length + ' 件']
    ];
  }
  function accountRadarItems(a) {
    const dims = C().DIMS_NAME;
    const tri = a.dims3 || {};
    return Object.keys(dims).map((k) => {
      const t = tri[k] || { validity: a.dims[k] || 0, quantity: a.dims[k] || 0, quality: a.dims[k] || 0 };
      return {
        label: String(dims[k]).replace('IP 形象', 'IP形象'),
        value: a.dims[k] || 0,
        validity: t.validity, quantity: t.quantity, quality: t.quality
      };
    });
  }
  function accountWorkCard(PP, a, cat, i) {
    const w = a.works[i];
    const st = IPM.store.state;
    const liked = isLiked(st, workKey(a, i));
    const card = PP.card({
      href: '#/pubwork/' + a.id + '.' + i,
      /* 与「我的 IP 主页」一致：前 3 件作品右上角显示红色「代表作」标签 */
      cover: PP.coverHtml({ seq: i + 1, text: w, title: w, featured: i < 3 }),
      title: w,
      brief: a.tagline,
      meta: `<span class="xg-when">${U.esc(a.city || '')}</span> · ${U.esc(cat ? cat.name : '')} · 演示数据`
    });
    /* 2026-12-26：卡片右下角加「点赞」按钮（按钮是 .xg-cell 的兄弟节点，不在 <a> 里，点它不会跳走） */
    return `<div class="xg-cell">${card}
      <button type="button" class="xg-like${liked ? ' on' : ''}" data-act="pub-like" data-i="${i}" aria-pressed="${liked ? 'true' : 'false'}" aria-label="点赞《${U.attr(w)}》" title="点赞这件作品">♥ <b>${U.esc(String(workLikes(st, a, i)))}</b></button>
    </div>`;
  }

  /* 2026-12-17：所有成员的个人主页（公开）与林小满「个人 IP 页」同一套新设计
     Appbar（头像 + 名字 / 分享 / 二维码）→ 浅橙 Hero（你好 + 一句话 + 分类标签 + 三项数据）
     → 深色六维雷达 → 档案（你是谁 / 做什么 + 查看完整档案 + 去拆解）→ 作品 2 列卡 */
  function publicView(state, id) {
    const a = C().byId(id);
    const PP = IPM.profilePage;
    if (!a) {
      return `<div class="view"><div class="card"><div class="card-bd">
        <div class="h2">没有找到这个 IP 账号</div>
        <div class="btn-row mt3">${ui.btn({ label: '← 返回 IP 社区', act: 'go', data: 'data-view="collection"', cls: 'primary' })}</div>
      </div></div></div>`;
    }
    if (!PP) {
      return `<div class="view"><div class="card"><div class="card-bd">
        <div class="h2">主页组件未加载</div>
        <div class="btn-row mt3">${ui.btn({ label: '← 返回 IP 社区', act: 'go', data: 'data-view="collection"', cls: 'primary' })}</div>
      </div></div></div>`;
    }
    const cat = C().catOf(a.cat);
    const items = accountRadarItems(a);
    const avg = Math.round(items.reduce((s, x) => s + x.value, 0) / items.length);
    const acct = accountProfile(a);
    const followed = isFollowing(state, a.id);
    const stat = (n, lb) => `<div class="hm-stat"><b>${U.esc(String(n))}</b><span>${U.esc(lb)}</span></div>`;
    const chips = [
      cat ? `<span class="hm-chip brand">${U.esc(cat.name)}</span>` : '',
      `<span class="hm-chip">@${U.esc(a.handle || '')}</span>`,
      a.city ? `<span class="hm-chip">${U.esc(a.city)}</span>` : ''
    ].join('');
    const rchips = [['粉丝', C().fmt(fansOf(state, a))], ['点赞', C().fmt(likesOf(state, a))], ['作品', a.works.length]]
      .map(([k, v]) => `<span class="hm-rchip">${U.esc(k)} ${U.esc(String(v))}</span>`).join('');

    return `<div class="view ipg-wrap pub-view">
      <div class="pub-top">
        <a class="btn ghost" href="#/collection">← 返回 IP 社区</a>
        <span class="tiny dim">公开主页 · 可关注 / 点赞</span>
      </div>

      <div class="ipg ipg-home">
        <header class="hm-appbar">
          <div class="hm-who">
            ${PP.avatar(acct)}
            <b class="hm-name">${U.esc(a.name || '')}</b>
          </div>
          <div class="hm-bar-r">
            <button type="button" class="hm-iconbtn" data-act="pub-copy" aria-label="分享主页" title="分享 / 复制主页链接">${PP.ico('share', 18)}</button>
            <button type="button" class="hm-iconbtn" data-act="pub-qr" aria-label="显示 IP 主页二维码" title="二维码">${PP.ico('qr', 18)}</button>
          </div>
        </header>

        <section class="hm-hero" aria-label="个人 IP 首页">
          <div class="hm-hero-copy">
            <div class="hm-hero-titlerow">
              <h1 class="hm-hi" data-hi-len="${[...String(a.name || '')].length + 3}">你好，${U.esc(a.name || '')}</h1>
              <button type="button" class="hm-follow hm-follow-top${followed ? ' on' : ''}" data-act="pub-follow" data-id="${U.esc(a.id)}" aria-pressed="${followed ? 'true' : 'false'}" title="${followed ? '已关注 · 点击取消关注' : '关注 TA · 粉丝数 +1'}">${followed ? '✓ 已关注' : '＋ 关注'}</button>
            </div>
            <p class="hm-slogan">${U.esc(a.tagline || '')}</p>
          </div>
          <div class="hm-meta">${chips}</div>
          <div class="hm-stats">${stat(fansOf(state, a), '粉丝')}${stat(likesOf(state, a), '点赞')}${stat(a.works.length, '作品')}</div>
        </section>

        <main class="ipg-main hm-main">
          <section class="hm-radar" id="pubRadar" aria-label="六维雷达 · 作品融合分">
            <div class="hm-radar-top">
              <div class="hm-radar-score">
                <b class="hm-radar-num">${U.esc(String(avg))}<small>%</small></b>
                <span class="hm-radar-cap">六维融合分</span>
              </div>
              <div class="hm-radar-chips">${rchips}</div>
            </div>
            <div class="dim-radar-flex">
              <div class="hm-radar-svg">${ui.radar(items, 300, { label: '六维雷达：橙线有效性、浅蓝线数量、青绿线质量' })}</div>
              ${ui.radarRules()}
            </div>
          </section>

          <section class="hm-archive" id="pubArchive" aria-label="档案">
            <div class="hm-arch-row"><div class="hm-arch-k">你是谁</div><div class="hm-arch-v">${U.esc(a.tagline || '—')}</div></div>
            <div class="hm-arch-row"><div class="hm-arch-k">做什么</div><div class="hm-arch-v">${U.esc(cat ? cat.desc : '—')}</div></div>
            <button type="button" class="hm-arch-btn" data-act="prof-arch-more">查看完整档案</button>
            <div class="hm-tools">
              <button type="button" class="hm-tool" data-act="go" data-view="decompose-review">${PP.ico('pen', 15)}去拆解这个账号</button>
              <a class="hm-tool" href="#/collection">${PP.ico('share', 15)}返回 IP 社区</a>
            </div>
          </section>

          <div class="hm-works-hd"><h2>作品</h2><span class="hm-works-n">${a.works.length} 件</span></div>
          ${a.works.length ? PP.cardsGrid(a.works.map((_, i) => accountWorkCard(PP, a, cat, i))) : ui.empty('这个账号还没有公开作品', '')}

          <div class="ipg-foot">公开主页 · 只读 · 演示账号</div>
        </main>
      </div>
    </div>`;
  }

  /* 公开作品详情：与「我的作品详情」同一套小红书内容页排版 */
  function pubWorkView(state, param) {
    const PP = IPM.profilePage;
    const raw = String(param || '');
    const dot = raw.lastIndexOf('.');
    const id = dot > 0 ? raw.slice(0, dot) : raw;
    const idx = dot > 0 ? Number(raw.slice(dot + 1)) : NaN;
    const a = C().byId(id);
    if (!PP) return `<div class="view"><div class="card"><div class="card-bd"><div class="h2">主页组件未加载</div></div></div></div>`;
    if (!a || !(idx >= 0) || !a.works[idx]) {
      return PP.notFound('没有找到这件作品', '#/collection', '← 返回 IP 社区');
    }
    const cat = C().catOf(a.cat);
    const w = a.works[idx];
    const others = a.works.map((_, k) => k).filter((k) => k !== idx).slice(0, 6)
      .map((k) => accountWorkCard(PP, a, cat, k));
    return PP.detailHtml({
      backHref: '#/public/' + a.id,
      backLabel: '← 返回主页',
      note: '作品详情 · 公开主页（只读）',
      figures: `<div class="xhs-figure xhs-figure-text"><span class="xg-text">${U.esc(w)}</span></div>`,
      author: { name: a.name, handle: a.handle },
      status: cat ? cat.name : '',
      title: w,
      body: a.tagline,
      tags: [cat ? cat.name : '', a.city, '代表作'],
      meta: [['账号', a.handle], ['粉丝', C().fmt(a.fans)], ['点赞', C().fmt(a.likes)]],
      othersTitle: '更多作品',
      others
    });
  }

  IPM.registerView({
    id: 'collection',
    title: 'IP 社区',
    short: 'IP 社区',
    icon: '集',
    render: (state, param) => {
      const p = String(param || '');
      if (p === 'all') return allListView(state);
      const c = C().catOf(p);
      return c ? catListView(state, c) : collectionView(state);
    },
    /* 分类标签只排一行：鼠标按住左右拖动看更多（触摸设备走原生横滑）。
       ⚠ 指针捕获必须等「真的开始拖动」之后再做：在 pointerdown 里就 setPointerCapture，
       会把随后 click 的目标从按钮改成容器（.col-tags），按钮上的 data-act="col-cat"
       就再也收不到点击 —— 表现为点分类标签不切换列表。 */
    mount(el) {
      const bar = el && el.querySelector ? el.querySelector('.col-tags') : null;
      if (!bar || bar.getAttribute('data-drag') === '1') return;
      bar.setAttribute('data-drag', '1');
      let down = false, dragging = false, startX = 0, startL = 0, pid = null, suppressUntil = 0;
      bar.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') return;   /* 触摸走原生横滑 */
        down = true; dragging = false;
        startX = e.clientX; startL = bar.scrollLeft; pid = e.pointerId;
      });
      bar.addEventListener('pointermove', (e) => {
        if (!down) return;
        const dx = e.clientX - startX;
        if (!dragging) {
          if (Math.abs(dx) <= 4) return;         /* 还没超过阈值：当作点击，不捕获指针 */
          dragging = true;
          bar.classList.add('is-dragging');
          try { bar.setPointerCapture(pid); } catch (err) { /* 忽略 */ }
        }
        bar.scrollLeft = startL - dx;
        if (e.cancelable) e.preventDefault();
      });
      const end = () => {
        if (!down) return;
        down = false;
        if (!dragging) return;                   /* 只是点了一下：什么都不用做，click 正常落到按钮上 */
        dragging = false;
        bar.classList.remove('is-dragging');
        /* 拖动结束那一下的 click 不切换分类（click 紧跟 pointerup，用时间窗判断） */
        suppressUntil = Date.now() + 320;
        try { bar.releasePointerCapture(pid); } catch (err) { /* 忽略 */ }
      };
      bar.addEventListener('pointerup', end);
      bar.addEventListener('pointercancel', end);
      bar.addEventListener('lostpointercapture', end);
      bar.addEventListener('click', (e) => {
        if (!suppressUntil || Date.now() >= suppressUntil) { suppressUntil = 0; return; }
        suppressUntil = 0;
        e.preventDefault(); e.stopPropagation();
      }, true);
    },
    actions: {
      'col-sort'(el, ctx) {
        ctx.state.ui = ctx.state.ui || {};
        ctx.state.ui.colSort = el.getAttribute('data-by') === 'fans' ? 'fans' : 'likes';
        IPM.store.save();
      }
    }
  });

  IPM.registerView({
    id: 'public',
    title: 'IP 主页（公开）',
    short: '公开主页',
    icon: '人',
    render: (state, id) => publicView(state, id || ''),
    actions: {
      'prof-arch-more'(el, ctx) {
        const PP = IPM.profilePage;
        const a = C().byId(ctx.param);
        if (!a) return { render: false };
        const cat = C().catOf(a.cat);
        const acct = { name: a.name, role: cat ? cat.name : '', college: '', major: '', q1: a.tagline, q2: '', q3: '', q4: '', q5: '' };
        const comp = IPM.data.profile.completeness(acct);
        PP.openArchiveModal({
          profile: acct,
          groups: PP.archiveGroups(acct),
          pct: comp.pct,
          stats: [
            ['users', a.fans, '粉丝'],
            ['heart', a.likes, '点赞'],
            ['grid', a.works.length, '作品']
          ],
          editable: false
        });
        return { render: false };
      },
      'pub-follow'(el, ctx) {
        const a = C().byId(ctx.param);
        if (!a) return { render: false };
        const s = soc(ctx.state);
        const at = s.following.indexOf(a.id);
        if (at >= 0) s.following.splice(at, 1); else s.following.push(a.id);
        IPM.store.save();
        ctx.toast(at >= 0 ? '已取消关注' : '已关注 ' + a.name + '（粉丝数 +1）', at >= 0 ? 'warn' : 'ok');
      },
      'pub-like'(el, ctx) {
        const a = C().byId(ctx.param);
        const i = Number(el.getAttribute('data-i'));
        if (!a || !(i >= 0) || !a.works[i]) return { render: false };
        const s = soc(ctx.state);
        const key = workKey(a, i);
        const at = s.likedWorks.indexOf(key);
        if (at >= 0) s.likedWorks.splice(at, 1); else s.likedWorks.push(key);
        IPM.store.save();
        ctx.toast(at >= 0 ? '已取消点赞' : '已点赞《' + a.works[i] + '》（点赞数 +1）', at >= 0 ? 'warn' : 'ok');
      },
      'pub-copy'(el, ctx) {
        const a = C().byId(ctx.param);
        if (!a) return { render: false };
        return IPM.profilePage.copyShare(ctx, [a.name, a.tagline, a.handle].filter(Boolean).join(' · '), '#/public/' + a.id);
      },
      'pub-qr'(el, ctx) {
        const a = C().byId(ctx.param);
        if (!a) return { render: false };
        IPM.profilePage.openQr({ name: a.name, handle: a.handle }, IPM.profilePage.shareUrl('#/public/' + a.id));
        return { render: false };
      }
    }
  });

  IPM.registerView({
    id: 'pubwork',
    title: '作品详情（公开）',
    short: '作品',
    icon: '作',
    render: (state, param) => pubWorkView(state, param || ''),
    mount(el) { if (IPM.profilePage) IPM.profilePage.hydrateMedia(el); },
    actions: {}
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
