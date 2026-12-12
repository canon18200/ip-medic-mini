/* ============================================================================
   IP-MEDIC v3 · views/plan.js — 规划（按方向生成 IP 打造规划）
   入口：#/plan/<dimId>（从「你适合做哪一类 IP」的「去规划」进入）
   生成：DeepSeek（/api/ai/plan → 直连 → 离线模板兜底）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const DIRS = {
    visual: { name: '视觉形象型 IP', desc: '头像 / 封面 / 作品统一语言，先让人「一眼记住」' },
    interest: { name: '兴趣内容型 IP', desc: '把兴趣做成系列内容（非遗 / 手作 / 影像 / 校园）' },
    ability: { name: '技能交付型 IP', desc: '把一项硬技能做成可付费的作品或服务' },
    persona: { name: '人格陪伴型 IP', desc: '用稳定的表达风格做长期陪伴式内容' },
    capital: { name: '资源链接型 IP', desc: '做校内外资源、项目与人的连接者' },
    potential: { name: '成长叙事型 IP', desc: '记录从 0 到 1 的成长路径，先立过程再立标签' }
  };
  const DIM_NAME = { visual: 'IP 形象', interest: '兴趣', ability: '技能', persona: '人格', capital: '资源', potential: '目标' };

  function planState(state) {
    state.plan = state.plan || {};
    return state.plan;
  }
  function matchOf(state, dimId) {
    const six = IPM.engine.sixdim.analyzeAll(state);
    const d = (six.dims || []).find((x) => x.dim.id === dimId);
    const avg = (six.dims || []).reduce((a, x) => a + (x.read || 0), 0) / ((six.dims || []).length || 1);
    const own = d ? (d.read || 0) / 5 * 100 : 0;
    return Math.max(0, Math.min(100, Math.round(own * 0.75 + (avg / 5 * 100) * 0.25)));
  }
  function localPlan(dirId) {
    const dir = DIRS[dirId] || DIRS.visual;
    return {
      title: dir.name + ' · 未来几个月 / 几年打造路线',
      summary: '先用 4 个月把「定位—素材—内容—证据—小交付」跑通一轮，再用 3 年把它变成可持续的作品与收入结构。',
      months: [
        { period: '第 1 个月', goal: '定方向与一句话', tasks: ['把「帮谁、解决什么、怎么证明」压成一句话（≤25 字）', '统一头像 / 昵称 / 简介 / 封面四件套', '建素材文件夹，把已有作品放进去'] },
        { period: '第 2 个月', goal: '补证据', tasks: ['选 1 件代表作补高清图 + 过程稿', '把 2 条最能说明能力的证据入柜', '找 1 位真实客户 / 同学写 1 句他证'] },
        { period: '第 3 个月', goal: '做内容骨架 + 第一次小交付', tasks: ['列 10 个选题并做 1 条图文或 30 秒视频', '找 1 个小需求按报价交付一次并留下记录', '把交付写成 1 条案例'] },
        { period: '第 4 个月', goal: '复盘与固化节奏', tasks: ['统计播放 / 咨询 / 成交数据', '删掉最差的一个选题方向', '确定每周固定 2 条内容的节奏'] }
      ],
      years: [
        { period: '第 1 年', goal: '跑通一条能收钱的内容线', milestones: ['累计 30 条内容、5 次真实交付', '形成 1 套报价与交付 SOP', '在 1 个本地圈子里被记住'] },
        { period: '第 2 年', goal: '从接单到有稳定客源', milestones: ['固定 3 个长期客户 / 合作方', '作品集升级为可对外提案的版本', '带 1 个学弟学妹一起交付'] },
        { period: '第 3 年', goal: '形成个人品牌与团队雏形', milestones: ['有一条可复用的内容产品线', '与机构 / 学校建立长期合作', '整理出自己的方法论并对外分享'] }
      ],
      evidence: ['1 句定位（≤25 字）', '3 件代表作 / 案例', '1 次真实小交付的付款或聊天记录', '1 条他证（采集人 ≠ 本人）', '近 30 天内容数据截图'],
      risks: ['只学不做：每月必须留下 1 条证据', '方向太多：4 个月内只做一个方向', '急着定价：先有 1 次交付再谈价格'],
      firstStep: '今天先把「帮谁、解决什么、拿什么证明」写成一句话，发到证据输入里。',
      source: '本地模板（离线兜底）'
    };
  }

  function renderPlan(state) {
    const p = planState(state);
    const dirId = p.dir || 'visual';
    const dir = DIRS[dirId] || DIRS.visual;
    const six = IPM.engine.sixdim.analyzeAll(state);
    const d = (six.dims || []).find((x) => x.dim.id === dirId);
    const match = matchOf(state, dirId);
    const data = p.data;

    return `<div class="view plan-view">
      ${ui.head({
      eyebrow: 'IP 体检 · 规划',
      title: `${U.esc(dir.name)} <em>· IP 打造规划</em>`,
      sub: '根据你刚才选择的方向，生成一份能落到每周的打造规划；只给动作与证据，不代写人设。'
    })}

      <section class="card plan-dir">
        <div class="card-bd between">
          <div>
            <div class="tiny dim">已选方向</div>
            <b class="plan-dir-name">${U.esc(dir.name)}</b>
            <div class="tiny dim mt1">${U.esc(dir.desc)}</div>
          </div>
          <div class="plan-dir-score">
            <b>${match}</b><span>匹配指数</span>
            <div class="dims-dir-bar"><em style="width:${match}%"></em></div>
            <div class="tiny dim">${U.esc(DIM_NAME[dirId] || '')} ${U.num(d ? d.read : 0)} / 5</div>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-bd">
          <div class="field">
            <span class="label">你在这个方向想做的具体事情<small>写清你想做什么、给谁做、大概怎么做；系统会结合你的六维信息判断可行性</small></span>
            <textarea class="textarea" data-act="plan-context" rows="3"
              placeholder="例：想做非遗纹样的短视频账号，每周拍 1 条小店改造；想接本地文旅的宣传片；想做一个纹样素材库">${U.esc(p.context || '')}</textarea>
          </div>
          <div class="btn-row mt2">
            ${ui.btn({ label: data ? '重新生成规划（AI）' : '生成规划（AI）', act: 'plan-gen', cls: 'primary' })}
            ${data ? ui.btn({ label: '清空', act: 'plan-clear', cls: 'ghost' }) : ''}
            ${ui.btn({ label: '换一个方向', act: 'go', data: 'data-view="dims"', cls: 'ghost' })}
          </div>
          <div id="planOut" class="plan-loading"></div>
          ${data ? '' : ui.hint('会调用 DeepSeek 生成', '按你的六维数据、方向与补充说明生成；断网时用本地模板兜底，内容一样可执行。')}
        </div>
      </section>

      ${data ? renderData(data) : ''}
    </div>`;
  }

  function renderData(data) {
    const months = data.months || [];
    const years = data.years || [];
    return `<section class="card plan-out">
      <div class="card-hd"><h3>${U.esc(data.title || 'IP 打造规划')}</h3>
        <span class="hint">${U.esc(data.source || 'AI')}</span></div>
      <div class="card-bd">
        <div class="plan-summary">${U.esc(data.summary || '')}</div>

        <div class="plan-horizon">未来几个月</div>
        <div class="plan-weeks">
          ${months.map((m) => `<div class="plan-week">
            <div class="plan-week-hd"><b>${U.esc(m.period)}</b><span>${U.esc(m.goal || '')}</span></div>
            <ul class="plan-tasks">${(m.tasks || []).map((t) => `<li>${U.esc(t)}</li>`).join('')}</ul>
          </div>`).join('')}
        </div>

        <div class="plan-horizon mt3">未来几年</div>
        <div class="plan-years">
          ${years.map((y) => `<div class="plan-year">
            <div class="plan-week-hd"><b>${U.esc(y.period)}</b><span>${U.esc(y.goal || '')}</span></div>
            <ul class="plan-tasks">${(y.milestones || []).map((t) => `<li>${U.esc(t)}</li>`).join('')}</ul>
          </div>`).join('')}
        </div>

        <div class="plan-cols">
          <div>
            <div class="plan-sec-t">证据清单（每条都要能打开）</div>
            <ul class="plan-ev">${(data.evidence || []).map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul>
          </div>
          <div>
            <div class="plan-sec-t">风险与对策</div>
            <ul class="plan-risk">${(data.risks || []).map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul>
          </div>
        </div>
        ${data.firstStep ? `<div class="plan-first"><b>今天就能做的第一步</b><div>${U.esc(data.firstStep)}</div></div>` : ''}
      </div>
    </section>`;
  }

  IPM.registerView({
    id: 'plan',
    title: '规划',
    short: '规划',
    icon: '规',
    render(state, param) {
      const p = planState(state);
      if (param && DIRS[param]) p.dir = param;
      return renderPlan(state);
    },
    inputs: {
      'plan-context'(el, ctx) { planState(ctx.state).context = el.value; IPM.store.save(); return { render: false }; }
    },
    actions: {
      'plan-gen'(el, ctx) {
        const p = planState(ctx.state);
        const dirId = p.dir || 'visual';
        const out = document.getElementById('planOut');
        if (out) out.innerHTML = '<span class="tiny dim">正在让 DeepSeek 生成规划（约 5–20 秒）…</span>';
        const six = IPM.engine.sixdim.analyzeAll(ctx.state);
        const d = (six.dims || []).find((x) => x.dim.id === dirId);
        Promise.resolve(IPM.ai.plan({
          dirId, dirName: (DIRS[dirId] || {}).name, dirDesc: (DIRS[dirId] || {}).desc,
          match: matchOf(ctx.state, dirId), dimName: DIM_NAME[dirId] || '',
          dimRead: d ? d.read : 0, context: p.context || ''
        })).then((data) => {
          IPM.store.patch((s) => {
            s.plan = s.plan || {};
            s.plan.dir = dirId;
            s.plan.data = data;
            s.plan.at = U.ts();
          });
          IPM.store.save();
          ctx.toast('规划已生成', 'ok');
          ctx.render();
        }).catch(() => {
          const fallback = localPlan(dirId);
          IPM.store.patch((s) => { s.plan = s.plan || {}; s.plan.dir = dirId; s.plan.data = fallback; s.plan.at = U.ts(); });
          IPM.store.save();
          ctx.toast('AI 暂不可用，已用本地模板生成', 'warn');
          ctx.render();
        });
        return { render: false };
      },
      'plan-clear'(el, ctx) {
        IPM.store.patch((s) => { if (s.plan) s.plan.data = null; });
        IPM.store.save();
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
