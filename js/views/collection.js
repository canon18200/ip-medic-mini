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

  function currentCat(state) {
    /* 2026-12-17 IP 社区 v2：分类 tab 选中项（默认「全部」） */
    const c = (state.ui && state.ui.colCat) || 'all';
    return (c === 'all' || C().catOf(c)) ? c : 'all';
  }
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
        <i>${U.esc(cat ? cat.name : '')} · ${C().fmt(a.fans)} 关注</i>
      </span>
    </a>`;
  }

  /* 2026-12-17：横向分类 tab（全部 + 9 个分类），点击过滤「热门 IP」 */
  function catTabs(state) {
    const sel = currentCat(state);
    const one = (id, name) => `<button type="button" class="cmp-tab${sel === id ? ' on' : ''}" data-act="col-cat" data-cat="${U.esc(id)}">${U.esc(name)}</button>`;
    return `<nav class="cmp-tabs" aria-label="IP 社区分类">${one('all', '全部')}${C().CATS.map((c) => one(c.id, c.name)).join('')}</nav>`;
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
    const main = s === 'fans' ? a.fans : a.likes;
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
        <span class="col-stat dim"><b>${C().fmt(s === 'fans' ? a.likes : a.fans)}</b><i>${s === 'fans' ? '点赞' : '粉丝'}</i></span>
        <span class="col-go">进主页 →</span>
      </span>
    </a>`;
  }

  /* 社区首页（2026-12-17 参考图）：标题 + 分类 tab →「热门 IP / 查看全部」4 张 →「同方向的人」→ 全部分类 */
  function collectionView(state) {
    const sel = currentCat(state);
    const hot = C().ranking(sel, 'likes').slice(0, 4);
    const counts = C().counts();
    /* 同方向的人：全部时取「兴趣」方向（非遗）；选了分类就跟这个分类 */
    const sdCat = C().catOf(sel === 'all' ? 'interest' : sel) || C().CATS[0];
    const sdTag = String(sdCat.desc || '').split('、')[0] || sdCat.name;
    const sdList = C().ranking(sdCat.id, 'likes').slice(0, 3);

    return `<div class="view col-view cmp">
      <header class="cmp-top">
        <h1 class="cmp-title">IP 社区</h1>
        ${catTabs(state)}
      </header>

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
    return PP.card({
      href: '#/pubwork/' + a.id + '.' + i,
      /* 与「我的 IP 主页」一致：前 3 件作品右上角显示红色「代表作」标签 */
      cover: PP.coverHtml({ seq: i + 1, text: w, title: w, featured: i < 3 }),
      title: w,
      brief: a.tagline,
      meta: `<span class="xg-when">${U.esc(a.city || '')}</span> · ${U.esc(cat ? cat.name : '')} · 演示数据`
    });
  }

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

    return `<div class="view pub-view">
      <div class="pub-top">
        <a class="btn ghost" href="#/collection">← 返回 IP 社区</a>
        <span class="tiny dim">公开主页 · 只读</span>
      </div>

      <div class="ipg-wrap">
        <div class="ipg">
          <div class="ipg-top">
            <button class="ipg-icon-btn" data-act="pub-copy" title="分享 / 复制主页链接" aria-label="分享主页">${PP.ico('share', 16)}</button>
            <button class="ipg-icon-btn" data-act="pub-qr" title="二维码" aria-label="显示 IP 主页二维码">${PP.ico('qr', 16)}</button>
          </div>
          ${PP.heroHtml(accountProfile(a), accountMeta(a, cat))}
          ${PP.statsHtml([
            ['users', a.fans, '粉丝'],
            ['heart', a.likes, '点赞'],
            ['grid', a.works.length, '作品']
          ])}

          <main class="ipg-main">
            ${PP.radarCard({
              id: 'pubRadar',
              items,
              overall: avg,
              status: cat ? cat.name : 'IP 账号',
              tone: 'blue',
              chips: [['粉丝', C().fmt(a.fans)], ['点赞', C().fmt(a.likes)], ['代表作', a.works.length]]
            })}
            ${(() => {
              /* 档案与林小满个人 IP 页完全一致：同样的「基本信息 / 五问」两组、同样的行名、
                 同样的完整度条与提示格式；演示账号没有的项显示「—」，不编造内容 */
              const acct = {
                name: a.name, role: cat ? cat.name : '', college: '', major: '',
                q1: a.tagline, q2: '', q3: '', q4: '', q5: ''
              };
              const comp = IPM.data.profile.completeness(acct);
              return PP.archiveCard({
                id: 'pubArchive',
                title: '档案',
                groups: PP.archiveGroups(acct),
                actions: `<button class="ipg-btn primary" data-act="go" data-view="decompose-review">去拆解这个账号 →</button>
                  <a class="ipg-btn" href="#/collection">← 返回 IP 社区</a>`
              });
            })()}
            ${PP.worksSection({
              title: '作品 · 代表作',
              hint: a.works.length + ' 件',
              cards: a.works.map((_, i) => accountWorkCard(PP, a, cat, i)),
              empty: ui.empty('这个账号还没有公开作品', '')
            })}
          </main>
        </div>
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
      /* 2026-12-17：分类 tab 过滤（全部 + 9 个分类），过滤「热门 IP」与「同方向的人」 */
      'col-cat'(el, ctx) {
        ctx.state.ui = ctx.state.ui || {};
        const v = el.getAttribute('data-cat') || 'all';
        ctx.state.ui.colCat = v === 'all' || C().catOf(v) ? v : 'all';
        IPM.store.save();
      },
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
