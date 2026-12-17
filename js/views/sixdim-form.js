/* ============================================================================
   IP-MEDIC v3 · views/sixdim-form.js — IP 六维雷达测量表
   六个模块：IP 形象（上传社交账号首页） / 兴趣 / 技能 / 人格（12 道 MBTI） /
   资源（设备 / 企业 / 人脉） / 目标（职业 + 人生）
   注册页与「证据库 · 证据输入 · 六维测量表」共用本页（同一套数据）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  /* 12 道 MBTI：四个维度各 3 道，每题二选一，按多数票定字母。
     维度口径（MBTI 四组对立偏好）：E/I 能量来源 · S/N 信息获取 · T/F 决策依据 · J/P 生活态度。
     题目为本项目按该四维度框架自行编写的常规情境题，不照搬任何受版权保护的量表原题；
     正式 MBTI 量表为 93 题，本表只作方向性参考。 */
  const MBTI = [
    /* E / I 能量来源 */
    { id: 'q1', dim: 'EI', q: '忙了一整周，周末你最想怎么回血？', a: '约朋友出门，热闹一下（E）', b: '一个人待着，安静做点自己的事（I）', aKey: 'E', bKey: 'I' },
    { id: 'q2', dim: 'EI', q: '到了一个全是陌生人的场合，你通常会？', a: '主动找话题，先认识几个人（E）', b: '先在旁边听，等熟人来找我（I）', aKey: 'E', bKey: 'I' },
    { id: 'q3', dim: 'EI', q: '卡在一个难题上时，你更愿意？', a: '找人说一说，边聊边理清（E）', b: '自己先想清楚，再拿出来讲（I）', aKey: 'E', bKey: 'I' },
    /* S / N 信息获取 */
    { id: 'q4', dim: 'SN', q: '别人跟你讲一件事，你更想先听到？', a: '具体发生了什么、有哪些细节（S）', b: '这件事意味着什么、后面可能怎么变（N）', aKey: 'S', bKey: 'N' },
    { id: 'q5', dim: 'SN', q: '学一个新工具时，你更习惯？', a: '照着步骤先做一遍，边做边记（S）', b: '先搞懂它整体怎么运作，再动手（N）', aKey: 'S', bKey: 'N' },
    { id: 'q6', dim: 'SN', q: '看书或刷内容，你更容易被哪种吸引？', a: '真实案例、实操方法、能立刻用的（S）', b: '新观点、比喻、还没人做过的东西（N）', aKey: 'S', bKey: 'N' },
    /* T / F 决策依据 */
    { id: 'q7', dim: 'TF', q: '朋友来找你吐槽，你的第一反应更接近？', a: '帮他把问题拆开，看看下一步怎么办（T）', b: '先让他把话说完，让他知道有人懂他（F）', aKey: 'T', bKey: 'F' },
    { id: 'q8', dim: 'TF', q: '团队里出现分歧，你更看重？', a: '哪一方更有依据、结果更好（T）', b: '大家能不能接受、关系别弄僵（F）', aKey: 'T', bKey: 'F' },
    { id: 'q9', dim: 'TF', q: '评价一件事做得好不好，你更先看？', a: '有没有达到标准、逻辑是否站得住（T）', b: '做的人有没有尽力、过程是否被尊重（F）', aKey: 'T', bKey: 'F' },
    /* J / P 生活态度 */
    { id: 'q10', dim: 'JP', q: '有一周后才交的活，你通常会？', a: '早早做完，留出余量（J）', b: '临近截止才进入状态（P）', aKey: 'J', bKey: 'P' },
    { id: 'q11', dim: 'JP', q: '出门旅行，你更舒服的是？', a: '行程基本排好，心里有数（J）', b: '到了再说，随时可以改（P）', aKey: 'J', bKey: 'P' },
    { id: 'q12', dim: 'JP', q: '计划突然被打乱，你更可能？', a: '有点烦躁，想赶紧把节奏拉回来（J）', b: '没什么所谓，顺势调整就行（P）', aKey: 'J', bKey: 'P' }
  ];
  /* 四个维度的字母顺序；平票时按量表惯例取前一个（E / S / T / J） */
  const MBTI_PAIRS = [['E', 'I'], ['S', 'N'], ['T', 'F'], ['J', 'P']];

  function data(state) {
    state.sixdimForm = state.sixdimForm || {};
    const f = state.sixdimForm;
    f.interests = f.interests || '';
    f.skills = f.skills || '';
    f.resources = f.resources || '';
    f.goal = f.goal || '';
    f.career = f.career || '';
    f.mbti = f.mbti || {};
    return f;
  }

  function mbtiDone(f) {
    return MBTI.every((m) => (f.mbti || {})[m.id]);
  }

  /* 每个维度 3 道题，多数票定字母；没答完的维度留空 */
  function mbtiType(f) {
    const ans = (f && f.mbti) || {};
    const tally = {};
    MBTI.forEach((m) => {
      const k = ans[m.id];
      if (k) tally[k] = (tally[k] || 0) + 1;
    });
    return MBTI_PAIRS.map(([a, b]) => {
      const na = tally[a] || 0, nb = tally[b] || 0;
      if (!na && !nb) return '';
      return na >= nb ? a : b;
    }).join('');
  }

  /* 2026-12-17 证据库三页共用页头：‹ 返回 + 标题 + 右侧动作 + 三 tab
     （放在页内并 sticky，顺序与参考图一致：标题栏在上，三 tab 在下） */
  const EVP_TABS = [['sixdim-form', '六维测量表'], ['evidence-input', '证据输入'], ['evidence', '证据柜']];
  function evpTop(title, rightHtml) {
    const cur = (IPM.app && IPM.app.current && IPM.app.current.id) || '';
    return `<header class="evp-top">
      <div class="evp-bar">
        <button type="button" class="evp-back" data-act="evp-back" aria-label="返回上一页" title="返回">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 5 8 12l6.5 7"/></svg>
        </button>
        <h1 class="evp-title">${U.esc(title)}</h1>
        <div class="evp-right">${rightHtml || ''}</div>
      </div>
      <nav class="evp-tabs" aria-label="证据库页面切换">
        ${EVP_TABS.map(([id, label]) => `<a class="evp-tab${id === cur ? ' on' : ''}" href="#/${id}" data-act="go" data-view="${id}">${label}</a>`).join('')}
      </nav>
    </header>`;
  }
  IPM.evpTop = evpTop;

  function renderForm(state, opts) {
    opts = opts || {};
    const f = data(state);
    const type = mbtiType(f);
    const missing = [];
    if (!f.avatarName) missing.push('IP 形象（社交账号首页截图）');
    if (!f.interests.trim()) missing.push('兴趣');
    if (!f.skills.trim()) missing.push('技能');
    if (MBTI.some((m) => !f.mbti[m.id])) missing.push('人格 ' + MBTI.length + ' 题');
    if (!f.resources.trim()) missing.push('资源');
    if (!f.career.trim()) missing.push('职业目标');
    if (!f.goal.trim()) missing.push('人生目标');

    const done = {
      avatar: !!f.avatarName,
      interest: !!f.interests.trim(),
      skill: !!f.skills.trim(),
      mbti: MBTI.every((m) => f.mbti[m.id]),
      resource: !!f.resources.trim(),
      goal: !!(f.career.trim() && f.goal.trim())
    };
    const filledN = Object.values(done).filter(Boolean).length;
    const st = (k) => `<span class="sdf-state${done[k] ? ' on' : ''}">${done[k] ? '已填' : '未填'}</span>`;

    const sections = `
        <!-- ① IP 形象 -->
        <section class="sdf-sec ${done.avatar ? 'ok' : ''}" id="sdfAvatar">
          <div class="sdf-h"><b>① IP 形象</b>${st('avatar')}</div>
          <div class="sdf-up">
            <label class="dv-pick sdf-pick" for="sdfFile">选择图片 / 截图</label>
            <input type="file" id="sdfFile" accept="image/*" hidden>
          </div>
          <div class="sdf-ex"><span class="sdf-ex-ic" aria-hidden="true">🖼</span><span>${f.avatarName ? '已上传：' + U.esc(f.avatarName) : '示例：社交账号个人首页截图'}</span></div>
        </section>

        <!-- ② 兴趣 -->
        <section class="sdf-sec ${done.interest ? 'ok' : ''}">
          <div class="sdf-h"><b>② 兴趣</b>${st('interest')}</div>
          ${ui.textarea({ act: 'sdf-interest', rows: 2, value: f.interests, placeholder: '例：非遗纹样、城市扫街摄影、篮球' })}
          <div class="sdf-hint">用顿号分隔，写具体的</div>
        </section>

        <!-- ③ 技能 -->
        <section class="sdf-sec ${done.skill ? 'ok' : ''}">
          <div class="sdf-h"><b>③ 技能</b>${st('skill')}</div>
          ${ui.textarea({ act: 'sdf-skill', rows: 2, value: f.skills, placeholder: '例：纹样再设计、短视频拍摄剪辑、AI 出图工作流' })}
          <div class="sdf-up">
            <button class="btn ghost" data-act="sdf-skill-upload">📎 上传技能作品 / 文件</button>
            <input type="file" id="sdfSkillFile" hidden multiple
              accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.txt,.md,.zip,.mp4,.mov">
            <span class="tiny dim">${(() => { const n = (state.evidence || []).filter((e) => e.module === 'sixdim' && e.dim === 'ability' && e.kind === '作品材料').length; return n ? ('已上传 ' + n + ' 份，已同步到证据柜（待核）') : '上传作品/文件，同步存入证据柜（待核）'; })()}</span>
          </div>
        </section>

        <!-- ④ 人格 -->
        <section class="sdf-sec ${done.mbti ? 'ok' : ''}">
          <div class="sdf-h"><b>④ 人格（${MBTI.length} 道 MBTI）</b>${st('mbti')}</div>
          <div class="tiny dim sdf-tip">四个维度各 3 道，凭第一反应选；每个维度选得多的那个字母算数 · <a href="https://zhuanlan.zhihu.com/p/1911961592146396791" target="_blank" rel="noopener">参考阅读</a></div>
          <div class="sdf-mbti">
            ${MBTI.map((m) => `<div class="sdf-q" data-q="${m.id}">
              <div class="sdf-q-t">${U.esc(m.q)}</div>
              <div class="sdf-opts">
                <button class="sdf-opt ${f.mbti[m.id] === m.aKey ? 'on' : ''}" data-act="sdf-mbti" data-q="${m.id}" data-k="${m.aKey}">A · ${U.esc(m.a)}</button>
                <button class="sdf-opt ${f.mbti[m.id] === m.bKey ? 'on' : ''}" data-act="sdf-mbti" data-q="${m.id}" data-k="${m.bKey}">B · ${U.esc(m.b)}</button>
              </div>
            </div>`).join('')}
          </div>
          ${mbtiDone(f) && type.length === 4 ? `<div class="sdf-type">你的类型：<b>${U.esc(type)}</b></div>` : ''}
        </section>

        <!-- ⑤ 资源 -->
        <section class="sdf-sec ${done.resource ? 'ok' : ''}">
          <div class="sdf-h"><b>⑤ 资源</b>${st('resource')}</div>
          <div class="tiny dim sdf-tip">你拥有的设备、企业 / 机构关系、人脉（写具体的，不写「很多」）</div>
          ${ui.textarea({ act: 'sdf-resource', rows: 2, value: f.resources, placeholder: '例：相机 1 台、剪映会员；能联系 2 家非遗工坊、1 个学院学生会；导师可介绍文旅局' })}
        </section>

        <!-- ⑥ 目标（拆成两个输入框） -->
        <section class="sdf-sec ${done.goal ? 'ok' : ''}">
          <div class="sdf-h"><b>⑥ 目标</b>${st('goal')}</div>
          <div class="field"><span class="label">职业目标<small>毕业后 1–3 年想靠什么站稳</small></span>
            ${ui.textarea({ act: 'sdf-career', rows: 2, value: f.career, placeholder: '例：毕业前成为本地非遗商家的御用内容供应商，月接 3 单' })}
          </div>
          <div class="field mt2"><span class="label">人生目标<small>更长期想成为什么样的人 / 留下什么</small></span>
            ${ui.textarea({ act: 'sdf-goal', rows: 2, value: f.goal, placeholder: '例：让绵州的老手艺被更多年轻人看见，并带出 10 个学徒' })}
          </div>
        </section>`;

    if (opts.page) {
      /* 证据库 · 六维测量表（2026-12-17 参考图版式） */
      return `<div class="view evp evp-sdf">
        ${evpTop('六维测量表', '<button type="button" class="evp-act" data-act="sdf-save">保存</button>')}
        <section class="evp-prog" aria-label="六维测量表填写进度">
          <div class="evp-prog-top"><b>已填 ${filledN} / 6</b><span>未填 ${6 - filledN} 项</span></div>
          <div class="evp-prog-bars">${[1, 2, 3, 4, 5, 6].map((i) => `<i class="${i <= filledN ? 'on' : ''}"></i>`).join('')}</div>
        </section>
        <div class="sdf-lead">六个模块都填完，才会生成你的六维雷达；没填的模块不猜、不默认。</div>
        <div class="sdf-cards">${sections}</div>
        <div class="evp-sticky"><button type="button" class="evp-mainbtn" data-act="sdf-save">保存六维测量表</button></div>
        <div class="evp-footnote">${missing.length ? '还差：' + U.esc(missing.join('、')) : '六个模块已填完'}</div>
      </div>`;
    }

    return `<section class="card sdf">
      <div class="card-hd">
        <h3>${ui.titleIc('IP 六维雷达测量表')}IP 六维雷达测量表</h3>
        <span class="hint">6 个模块 · 已填 ${6 - missing.length}/6</span>
      </div>
      <div class="card-bd">
        <div class="sdf-lead">六个模块都填完，才会生成你的六维雷达；没填的模块不猜、不默认。</div>
        ${sections}
        <div class="sdf-foot">
          <span class="sdf-miss">${missing.length ? '还差：' + missing.join('、') : '六个模块已填完'}</span>
          <span class="grow"></span>
          ${ui.btn({ label: '保存六维测量表', act: 'sdf-save', cls: 'ink' })}
        </div>
        ${opts.gated ? '' : ui.hint('和注册页是同一份数据', '这里填的与注册时一致；改完保存即可，六维雷达会按新数据重算。')}
      </div>
    </section>`;
  }

  IPM.sixdimForm = { MBTI, MBTI_PAIRS, data, mbtiType, mbtiDone, renderForm };

  IPM.registerView({
    id: 'sixdim-form',
    title: 'IP 六维雷达测量表',
    short: '六维测量',
    icon: '测',
    render(state) {
      /* page: true → 证据库版式（页头 + 分段进度 + 独立卡片 + 底部橙色保存）；onboarding 仍用旧版内嵌表 */
      return renderForm(state, { page: true });
    },
    mount(el) {
      const input = document.getElementById('sdfFile');
      if (input) {
        input.addEventListener('change', async () => {
          const file = (input.files || [])[0];
          if (!file) return;
          try {
            const rec = await IPM.assetdb.put(file, { name: file.name, mime: file.type });
            IPM.store.patch((s) => {
              s.sixdimForm = s.sixdimForm || {};
              s.sixdimForm.avatarKey = rec.key;
              s.sixdimForm.avatarName = file.name;
              s.sixdimForm.avatarSha = rec.sha256;
            });
            IPM.ui.toast('首页截图已上传', 'ok');
          } catch (e) { IPM.ui.toast('上传失败：' + (e && e.message || e), 'err'); }
          input.value = '';
        });
      }
      const skill = document.getElementById('sdfSkillFile');
      if (!skill) return;
      skill.addEventListener('change', async () => {
        const files = Array.from(skill.files || []);
        if (!files.length) return;
        let ok = 0;
        for (const f of files) {
          try {
            const rec = await IPM.assetdb.put(f, { name: f.name, mime: f.type });
            const isImg = /^image\//.test(f.type || '');
            const isVid = /^video\//.test(f.type || '');
            IPM.store.patch((s) => {
              const entry = IPM.ledger.addEvidence(s, {
                module: 'sixdim', dim: 'ability', name: '技能材料：' + f.name,
                kind: '作品材料', note: '六维测量表 · 技能 上传' + (isVid ? ' · 视频' : isImg ? ' · 图片' : ''),
                assets: [rec.key]
              });
              s.assets = s.assets || [];
              s.assets.push({
                key: rec.key, name: f.name, size: rec.size, mime: f.type || rec.mime,
                sha256: rec.sha256, evidenceId: entry.id,
                kind: isImg ? 'image' : (isVid ? 'video' : 'file')
              });
            });
            ok += 1;
          } catch (e) { IPM.ui.toast('上传失败：' + (e && e.message || e), 'err'); }
        }
        if (ok) {
          IPM.ui.toast('已上传 ' + ok + ' 个技能文件，并同步到证据柜（待核）', 'ok');
          IPM.app.render();
        }
        skill.value = '';
      });
    },
    inputs: {
      'sdf-interest'(el, ctx) {
        el.classList.remove('is-invalid');
 IPM.sixdimForm.data(ctx.state).interests = el.value; IPM.store.save(); return { render: false }; },
      'sdf-skill'(el, ctx) {
        el.classList.remove('is-invalid');
 IPM.sixdimForm.data(ctx.state).skills = el.value; IPM.store.save(); return { render: false }; },
      'sdf-resource'(el, ctx) {
        el.classList.remove('is-invalid');
 IPM.sixdimForm.data(ctx.state).resources = el.value; IPM.store.save(); return { render: false }; },
      'sdf-career'(el, ctx) {
        el.classList.remove('is-invalid');
 IPM.sixdimForm.data(ctx.state).career = el.value; IPM.store.save(); return { render: false }; },
      'sdf-goal'(el, ctx) {
        el.classList.remove('is-invalid');
 IPM.sixdimForm.data(ctx.state).goal = el.value; IPM.store.save(); return { render: false }; }
    },
    actions: {
      'evp-back'(el, ctx) {
        try { if (typeof history !== 'undefined' && history.length > 1) { history.back(); return { render: false }; } } catch (e) { /* noop */ }
        ctx.go('profile');
        return { render: false };
      },
      'sdf-skill-upload'() {
        const input = document.getElementById('sdfSkillFile');
        if (input) input.click();
      },
      'sdf-mbti'(el, ctx) {
        const f = IPM.sixdimForm.data(ctx.state);
        f.mbti[el.getAttribute('data-q')] = el.getAttribute('data-k');
        const q = el.closest && el.closest('.sdf-q');
        if (q) q.classList.remove('is-invalid');
        IPM.store.save();
      },
      'sdf-save'(el, ctx) {
        const f = IPM.sixdimForm.data(ctx.state);
        const MBTI = IPM.sixdimForm.MBTI;
        const miss = [];
        const lack = [];
        if (!f.avatarName) { miss.push('① IP 形象：还没上传社交账号首页截图'); lack.push('#sdfAvatar'); }
        if (!String(f.interests || '').trim()) { miss.push('② 兴趣：还没填写'); lack.push('[data-act="sdf-interest"]'); }
        if (!String(f.skills || '').trim()) { miss.push('③ 技能：还没填写'); lack.push('[data-act="sdf-skill"]'); }
        MBTI.forEach((m, i) => {
          if (!(f.mbti || {})[m.id]) {
            miss.push('④ 人格：第 ' + (i + 1) + ' 题还没选');
            lack.push('.sdf-q[data-q="' + m.id + '"]');
          }
        });
        if (!String(f.resources || '').trim()) { miss.push('⑤ 资源：还没填写'); lack.push('[data-act="sdf-resource"]'); }
        if (!String(f.career || '').trim()) { miss.push('⑥ 目标：职业目标还没填写'); lack.push('[data-act="sdf-career"]'); }
        if (!String(f.goal || '').trim()) { miss.push('⑥ 目标：人生目标还没填写'); lack.push('[data-act="sdf-goal"]'); }
        if (miss.length) {
          document.querySelectorAll('.is-invalid').forEach((el) => el.classList.remove('is-invalid'));
          lack.forEach((sel) => {
            document.querySelectorAll(sel).forEach((el) => {
              el.classList.add('is-invalid');
              if (el.classList.contains('sdf-q')) el.classList.add('is-invalid');
            });
          });
          ctx.sheet({
            title: '还差 ' + miss.length + ' 项，先补完再保存',
            body: `<div class="tiny dim mb2">六维测量表要求六个模块全部填写；下面这些还没完成：</div>
              <ul class="dv-list bad">${miss.map((x) => '<li>' + U.esc(x) + '</li>').join('')}</ul>
              <div class="btn-row mt3">
                <button class="btn primary" data-act="close-sheet">知道了，继续填</button>
              </div>`
          });
          return { render: false };
        }
        const type = IPM.sixdimForm.mbtiType(f);
        ctx.state.sixdimForm.mbtiType = type;
        ctx.state.sixdimForm.savedAt = U.ts();
        IPM.store.save();
        const one = (ctx.state.profile && ctx.state.profile.one) || {};
        const text = '已提交的证据：' + String(one.proof || '').trim()
          + '\n已上传社交账号首页截图：' + (f.avatarName || '未上传')
          + '\n兴趣：' + f.interests + '\n技能：' + f.skills
          + '\n职业目标：' + f.career + '\n人生目标：' + f.goal
          + '\n资源：' + f.resources;
        ctx.toast('已保存，正在让 AI 分析（结果会写到「目标」维度详情页）…');
        Promise.resolve(IPM.ai.judge({ kind: 'sixdim', text })).then((r) => {
          IPM.store.patch((s) => {
            s.sixdimForm = s.sixdimForm || {};
            s.sixdimForm.ai = r;
            s.sixdimForm.aiAt = U.ts();
          });
          IPM.store.save();
          ctx.toast(r.ok ? 'AI 分析完成：已写入目标维度详情页' : '已保存；AI 认为还需补充，详见目标维度详情页', r.ok ? 'ok' : 'warn');
          ctx.go('dim', 'potential');
        }).catch(() => {
          ctx.toast('已保存；AI 暂时不可用，稍后可再点保存重试', 'warn');
          ctx.go('dim', 'potential');
        });
      },
      'sdf-ai'(el, ctx) {
        const f = IPM.sixdimForm.data(ctx.state);
        const out = document.getElementById('sdfAiOut');
        const one = (state.profile && state.profile.one) || {};
        const text = ['已提交的证据：' + String(one.proof || '').trim(), '已上传社交账号首页截图：' + (f.avatarName || '未上传'), '兴趣：' + f.interests, '技能：' + f.skills, '资源：' + f.resources, '职业目标：' + f.career, '人生目标：' + f.goal].join('\n');
        if (out) out.innerHTML = '<span class="tiny dim">正在让 DeepSeek 检查…</span>';
        Promise.resolve(IPM.ai.judge({ kind: 'sixdim', text })).then((r) => {
          const html = `<div class="sdf-ai ${r.ok ? 'ok' : 'bad'}">
            <b>${r.ok ? '✓ 方向与证据都说得通' : '✗ 还不能通过'}</b>
            <ul>${(r.reasons || []).map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul>
            ${r.advice ? `<div class="tiny dim">建议：${U.esc(r.advice)}</div>` : ''}
            <div class="tiny dim">判定来源：${U.esc(r.source || 'AI')}</div>
          </div>`;
          if (out) out.innerHTML = html;
          IPM.store.patch((s) => { s.sixdimForm = s.sixdimForm || {}; s.sixdimForm.ai = r; });
          ctx.toast(r.ok ? '检查通过' : '按提示补一补再检查', r.ok ? 'ok' : 'warn');
        }).catch(() => {
          if (out) out.innerHTML = '<div class="sdf-ai bad"><b>检查失败</b><div class="tiny dim">网络不可用时可先保存，稍后再检查。</div></div>';
        });
        return { render: false };
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
