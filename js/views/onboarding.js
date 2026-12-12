/* ============================================================================
   IP-MEDIC v3 · views/onboarding.js — 注册（首次进入）两步
   第 1 步：证据输入（五问 + 他证 + 一句话 + 三项自检，全部必填）
   第 2 步：IP 六维雷达测量表（六模块全部必填）
   两步都通过 DeepSeek 的「有没有方向 / 有没有证据」检查，才能进入 APP
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  function ob(state) {
    state.onboarding = state.onboarding || { done: false, step: 1 };
    const o = state.onboarding;
    o.done = !!o.done;
    o.step = o.step || 1;
    o.evidence = o.evidence || {};
    o.checks = o.checks || { restate: false, proof: false, give: false };
    return o;
  }

  const EV_FIELDS = [
    ['done', '① 过去 12 个月真做完的事', '一件一行：给谁做、做了什么、结果如何', '例：给掐丝珐琅工坊做了 12 套纹样再设计，主理人当场选了 4 套打样', 3],
    ['fast', '② 我做起来比别人快 / 好的事', '别人要多久、我要多久；或别人做不到我能做到', '例：纹样再设计别人 3 天 1 套，我 1 天 3 套', 2],
    ['asked', '③ 有人主动找我要过什么', '谁来找我、要我做什么', '例：工坊主理人找我做打样；同学找我改毕设视觉', 2],
    ['proof', '④ 能拿出什么证据', '照片 / 设计稿 / 成片 / 聊天记录 / 付款截图', '例：12 套设计稿 + 4 套打样实物 + 3 条成片', 2],
    ['times', '⑤ 被找过几次', '同一类事被主动找的总次数（估个大概也行）', '例：7', 1],
    ['testimony', '⑥ 他证（问过 3 个人的原话）', '把 3 个人说你最擅长什么，写在一起', '例：主理人说「他改纹样快」；同学说「审美稳」；老师说「能落地」', 3],
    ['sentence', '⑦ 压成一句话（≤25 字）', '我帮【谁】解决【什么问题】，用【什么方式】，已有【什么证据】', '例：帮非遗小店主解决不会讲故事，用AI实拍已出12条', 2]
  ];

  function evMissing(e) {
    const miss = [];
    EV_FIELDS.forEach(([k, label]) => { if (!String((e && e[k]) || '').trim()) miss.push(label); });
    return miss;
  }

  function evText(e) {
    return EV_FIELDS.map(([k, label]) => label + '：' + String((e && e[k]) || '')).join('\n');
  }

  function stepBar(step) {
    return `<div class="onb-bar">
      <div class="onb-step ${step >= 1 ? 'on' : ''}"><i>1</i><span>证据输入</span></div>
      <div class="onb-line ${step >= 2 ? 'on' : ''}"></div>
      <div class="onb-step ${step >= 2 ? 'on' : ''}"><i>2</i><span>IP 六维雷达测量表</span></div>
      <div class="onb-line ${step >= 3 ? 'on' : ''}"></div>
      <div class="onb-step ${step >= 3 ? 'on' : ''}"><i>3</i><span>进入 APP</span></div>
    </div>`;
  }

  function step1(state, o) {
    const e = o.evidence;
    const miss = evMissing(e);
    return `<div class="view onb">
      ${stepBar(1)}
      <section class="onb-card">
        <div class="onb-hd">
          <div><b>第 1 步 · 证据输入</b><div class="tiny dim">把自己做完的事写进来；七个空 + 三项自检，一个都不能少。</div></div>
          <span class="onb-count">${7 - Math.min(7, miss.length)}/7 已填</span>
        </div>
        <div class="card-bd">
          ${EV_FIELDS.map(([k, label, hint, ph, rows]) => `<div class="field">
            <span class="label">${label}<small>${hint}</small></span>
            ${k === 'times'
        ? `<input class="input" data-act="onb-ev" data-k="${k}" value="${U.esc(e[k] || '')}" placeholder="${U.esc(ph)}" inputmode="numeric">`
        : `<textarea class="textarea" data-act="onb-ev" data-k="${k}" rows="${rows}">${U.esc(e[k] || '')}</textarea>`}
          </div>`).join('')}

          <div class="onb-sec">
            <div class="onb-sec-t">三项自检（三条都勾上，这句话才成立）</div>
            <div class="ev-one-checks">
              ${[['restate', '能复述', '不看稿，能一句话讲清你帮谁解决什么'], ['proof', '能举证', '当场能打开作品 / 记录 / 付款截图'], ['give', '有人愿意给', '有人愿意为这个付钱 / 给资源']]
        .map(([k, t, h]) => `<button class="ev-one-chk ${o.checks[k] ? 'on' : ''}" data-act="onb-check" data-k="${k}">
                  <span class="ev-chk-box">${o.checks[k] ? '✓' : ''}</span><b>${t}</b><i>${h}</i>
                </button>`).join('')}
            </div>
          </div>

          <div id="onbAiOut">${o.ai && o.ai.step1 ? aiHtml(o.ai.step1) : ''}</div>
          <div class="onb-foot">
            <span class="tiny dim">${miss.length ? '还差：' + miss.join('、') : '已填齐，可提交检查'}</span>
            <span class="grow"></span>
            ${ui.btn({ label: 'AI 检查并进入下一步', act: 'onb-next', cls: 'primary' })}
          </div>
        </div>
      </section>
    </div>`;
  }

  function aiHtml(r) {
    if (!r) return '';
    return `<div class="sdf-ai ${r.ok ? 'ok' : 'bad'}">
      <b>${r.ok ? '✓ 通过 AI 检查（有方向、有证据）' : '✗ 还需要补：' + (r.reasons && r.reasons[0] || '方向或证据不足')}</b>
      <ul>${(r.reasons || []).map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul>
      ${r.advice ? `<div class="tiny dim">建议：${U.esc(r.advice)}</div>` : ''}
      <div class="tiny dim">判定来源：${U.esc(r.source || 'AI')}</div>
    </div>`;
  }

  function step2(state, o) {
    return `<div class="view onb">
      ${stepBar(2)}
      ${IPM.sixdimForm.renderForm(state, { gated: true })}
      <div id="onbAiOut2" class="onb-ai2">${o.ai && o.ai.step2 ? aiHtml(o.ai.step2) : ''}</div>
      <section class="card onb-card">
        <div class="card-bd">
          <div class="onb-foot">
            ${ui.btn({ label: '← 返回上一步', act: 'onb-back', cls: 'ghost' })}
            <span class="grow"></span>
            ${ui.btn({ label: 'AI 检查并完成注册', act: 'onb-finish', cls: 'primary' })}
          </div>
          <div class="tiny dim mt2">两步都通过后才会进入 APP；没通过的会回到原始阶段重填。</div>
        </div>
      </section>
    </div>`;
  }

  function bindAvatarUpload() {
    const input = document.getElementById('sdfFile');
    if (!input) return;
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
      if (input) input.value = '';
    });
  }

  function finish(state, o) {
    /* 把注册数据并进 profile，后续页面直接可用 */
    const e = o.evidence;
    const p = (state.profile = state.profile || IPM.data.profile.seed());
    p.one = Object.assign({}, p.one, {
      done: e.done, fast: e.fast, asked: e.asked, proof: e.proof, times: e.times
    });
    p.testimonyText = e.testimony;
    p.sentence = String(e.sentence || '').slice(0, 25);
    p.selfCheck = { restate: !!o.checks.restate, proof: !!o.checks.proof, give: !!o.checks.give };
    o.done = true;
    o.required = false;
    o.step = 3;
    o.finishedAt = U.ts();
    IPM.store.save();
  }

  /* 供 IP 主页弹窗 / 体检页共用：证据输入 + 六维测量表 是否填齐、AI 是否通过 */
  IPM.onboardingStatus = function (state) {
    const o = state.onboarding || {};
    const e = o.evidence || {};
    const evMiss = [];
    EV_FIELDS.forEach(([k, label]) => { if (!String(e[k] || '').trim()) evMiss.push(label); });
    const checks = o.checks || {};
    const checkMiss = [];
    if (!checks.restate) checkMiss.push('自检：能复述');
    if (!checks.proof) checkMiss.push('自检：能举证');
    if (!checks.give) checkMiss.push('自检：有人愿意给');

    const f = state.sixdimForm || {};
    const sixMiss = [];
    if (!f.avatarName) sixMiss.push('IP 形象（首页截图）');
    if (!String(f.interests || '').trim()) sixMiss.push('兴趣');
    if (!String(f.skills || '').trim()) sixMiss.push('技能');
    if (IPM.sixdimForm && IPM.sixdimForm.MBTI.some((m) => !(f.mbti || {})[m.id])) sixMiss.push('人格 ' + IPM.sixdimForm.MBTI.length + ' 题');
    if (!String(f.resources || '').trim()) sixMiss.push('资源');
    if (!String(f.career || '').trim()) sixMiss.push('职业目标');
    if (!String(f.goal || '').trim()) sixMiss.push('人生目标');

    const ai = (o.ai || {});
    const aiIssues = [];
    [['step1', '证据输入'], ['step2', '六维测量表']].forEach(([k, label]) => {
      const r = ai[k];
      if (r && !r.ok) (r.reasons || ['方向或证据不足']).forEach((x) => aiIssues.push(label + '：' + x));
    });
    const sixAi = f.ai;
    if (sixAi && !sixAi.ok) (sixAi.reasons || ['方向或证据不足']).forEach((x) => aiIssues.push('六维测量表：' + x));

    const evDone = !evMiss.length && !checkMiss.length;
    const sixDone = !sixMiss.length;
    const profileDone = !!(o && o.profileDone);
    const profileMiss = profileDone ? [] : ['填写并保存「我的个人 IP 档案」'];
    return {
      evMiss, checkMiss, sixMiss, aiIssues, profileMiss, profileDone,
      evDone, sixDone,
      complete: evDone && sixDone && !aiIssues.length,
      ai: sixAi || ai.step2 || ai.step1 || null,
      type: f.mbtiType || (IPM.sixdimForm ? IPM.sixdimForm.mbtiType(f) : '')
    };
  };

  IPM.registerView({
    id: 'onboarding',
    title: '注册',
    short: '注册',
    icon: '注',
    render(state) {
      const o = ob(state);
      if (o.done) return `<div class="view onb"><div class="onb-card"><div class="card-bd">
        <div class="onb-hd"><div><b>注册已完成</b><div class="tiny dim">可以进入 APP 了；想改资料可以重新走一遍。</div></div></div>
        <div class="btn-row mt3">
          ${ui.btn({ label: '进入个人 IP 页', act: 'go', data: 'data-view="profile"', cls: 'primary' })}
          ${ui.btn({ label: '重新走一遍注册（证据 + 六维）', act: 'onb-restart', cls: 'ghost' })}
        </div>
      </div></div></div>`;
      return o.step >= 2 ? step2(state, o) : step1(state, o);
    },
    mount(el, state) {
      bindAvatarUpload();
      const o = ob(state);
      document.body.classList.add('onb-mode');
      return () => document.body.classList.remove('onb-mode');
    },
    inputs: {
      'onb-ev'(el, ctx) {
        const o = ob(ctx.state);
        o.evidence[ctx.data('k')] = el.value;
        IPM.store.save();
        return { render: false };
      },
      'sdf-interest'(el, ctx) { IPM.sixdimForm.data(ctx.state).interests = el.value; IPM.store.save(); return { render: false }; },
      'sdf-skill'(el, ctx) { IPM.sixdimForm.data(ctx.state).skills = el.value; IPM.store.save(); return { render: false }; },
      'sdf-resource'(el, ctx) { IPM.sixdimForm.data(ctx.state).resources = el.value; IPM.store.save(); return { render: false }; },
      'sdf-career'(el, ctx) { IPM.sixdimForm.data(ctx.state).career = el.value; IPM.store.save(); return { render: false }; },
      'sdf-goal'(el, ctx) { IPM.sixdimForm.data(ctx.state).goal = el.value; IPM.store.save(); return { render: false }; }
    },
    actions: {
      'onb-check'(el, ctx) {
        const o = ob(ctx.state);
        const k = el.getAttribute('data-k');
        o.checks[k] = !o.checks[k];
        IPM.store.save();
      },
      'onb-restart'(el, ctx) {
        const o = ob(ctx.state);
        o.done = false; o.required = true; o.step = 1;
        IPM.store.save();
      },
      'onb-back'(el, ctx) {
        ob(ctx.state).step = 1;
        IPM.store.save();
      },
      'onb-next'(el, ctx) {
        const st = ctx.state;
        const o = ob(st);
        const miss = evMissing(o.evidence);
        if (miss.length) { ctx.toast('还没填完：' + miss[0], 'warn'); return { render: false }; }
        if (!(o.checks.restate && o.checks.proof && o.checks.give)) { ctx.toast('三项自检要全部勾上', 'warn'); return { render: false }; }
        if (String(o.evidence.sentence || '').length > 25) { ctx.toast('第 ⑦ 句要压到 25 字以内', 'warn'); return { render: false }; }
        const out = document.getElementById('onbAiOut');
        if (out) out.innerHTML = '<span class="tiny dim">正在让 DeepSeek 判断：有没有方向、有没有证据…</span>';
        Promise.resolve(IPM.ai.judge({ kind: 'evidence', text: evText(o.evidence) })).then((r) => {
          IPM.store.patch((s) => { s.onboarding.ai = s.onboarding.ai || {}; s.onboarding.ai.step1 = r; });
          if (r.ok) { IPM.store.patch((s) => { s.onboarding.step = 2; }); IPM.store.save(); ctx.toast('第 1 步通过，进入六维测量', 'ok'); }
          else {
            const box = document.getElementById('onbAiOut');
            if (box) box.innerHTML = aiHtml(r);
            ctx.toast('未通过：' + ((r.reasons && r.reasons[0]) || '方向或证据不足'), 'err');
          }
        }).catch(() => ctx.toast('AI 检查暂时不可用，稍后重试', 'err'));
        return { render: false };
      },
      'onb-finish'(el, ctx) {
        const st = ctx.state;
        const o = ob(st);
        const f = IPM.sixdimForm.data(st);
        const miss = [];
        if (!f.avatarName) miss.push('IP 形象截图');
        if (!String(f.interests || '').trim()) miss.push('兴趣');
        if (!String(f.skills || '').trim()) miss.push('技能');
        if (IPM.sixdimForm.MBTI.some((m) => !f.mbti[m.id])) miss.push('人格 ' + IPM.sixdimForm.MBTI.length + ' 题');
        if (!String(f.resources || '').trim()) miss.push('资源');
        if (!String(f.career || '').trim()) miss.push('职业目标');
        if (!String(f.goal || '').trim()) miss.push('人生目标');
        if (miss.length) { ctx.toast('六维还差：' + miss[0], 'warn'); return { render: false }; }
        const out = document.getElementById('onbAiOut2');
        if (out) out.innerHTML = '<span class="tiny dim">正在让 DeepSeek 判断：方向、证据与一致性…</span>';
        const evProof = String((o.evidence && o.evidence.proof) || '').trim();
        const evDone = String((o.evidence && o.evidence.done) || '').trim();
        const text = '第 1 步已提交的证据：' + (evProof || '（未填）') + '\n已做完的事：' + (evDone || '（未填）') + '\n已上传社交账号首页截图：' + (f.avatarName || '未上传') + '\n兴趣：' + f.interests + '\n技能：' + f.skills + '\n资源：' + f.resources + '\n职业目标：' + f.career + '\n人生目标：' + f.goal;
        Promise.resolve(IPM.ai.judge({ kind: 'sixdim', text })).then((r) => {
          IPM.store.patch((s) => { s.onboarding.ai = s.onboarding.ai || {}; s.onboarding.ai.step2 = r; });
          if (!r.ok) {
            const box = document.getElementById('onbAiOut2');
            if (box) box.innerHTML = aiHtml(r);
            ctx.toast('未通过：' + ((r.reasons && r.reasons[0]) || '方向或证据不足'), 'err');
            return;
          }
          finish(st, o);
          ctx.toast('注册完成，欢迎进入 IP-MEDIC', 'ok');
          ctx.go('profile', '');
        }).catch(() => ctx.toast('AI 检查暂时不可用，稍后重试', 'err'));
        return { render: false };
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
