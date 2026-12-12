/* ============================================================================
   IP-MEDIC v2 · views/collab.js — 征集任务与组队协作
   闭环：发布征集 → 任务广场 → 申请 → 接受并组队 → 交付物勾选 → 提交并入证据柜
   红线：协作交付必须入柜（P-CB-01）；争议以证据柜记录为准（P-CB-02）。
   约定：角色缺口 / 申请校验 / 贡献占比 / 交付物状态全部来自 IPM.engine.collab，
         视图不手算（CONTRACTS §5）；所有状态变更写 ledger.audit。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const ui = IPM.ui;
  const U = IPM.util;

  const E = () => IPM.engine.collab;
  const V = 3;
  const STATUS_TONE = { open: 'blue', matching: 'amber', closed: 'ink' };

  /* ---------------------------------------------------------------- 草稿区 */
  function draftDefaults() {
    return {
      title: '', goal: '',
      roles: [{ role: '摄影', need: 1 }],
      reward: '', deadline: U.day(U.fromNow(14)),
      deliverables: '', requirements: '', err: []
    };
  }
  function defaults() {
    return { __v: V, tab: 'square', draft: draftDefaults(), apply: null, chat: {} };
  }
  function readS(state) {
    const t = state && state.ui && state.ui.tab && state.ui.tab.collab;
    return t && t.__v === V ? t : defaults();
  }
  function s(state) {
    state.ui = state.ui || {};
    state.ui.tab = state.ui.tab || {};
    let t = state.ui.tab.collab;
    if (!t || t.__v !== V) { t = defaults(); state.ui.tab.collab = t; }
    if (!t.draft) t.draft = draftDefaults();
    if (!t.chat) t.chat = {};
    return t;
  }
  const cut = (str, n) => { const x = String(str == null ? '' : str).replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n) + '…' : x; };

  const meOf = (state) => (state.meta && state.meta.owner) || '我';
  const findTask = (state, id) => ((state.collab && state.collab.tasks) || []).filter((x) => x && x.id === id)[0] || null;
  const findTeam = (state, id) => ((state.collab && state.collab.teams) || []).filter((x) => x && x.id === id)[0] || null;
  const teamOf = (state, taskId) => ((state.collab && state.collab.teams) || []).filter((x) => x && x.taskId === taskId)[0] || null;

  /* ------------------------------------------------------------ 顶部统计 */
  function kpis(state) {
    const tasks = (state.collab && state.collab.tasks) || [];
    const teams = (state.collab && state.collab.teams) || [];
    const mine = tasks.filter((x) => x.owner === meOf(state));
    const pending = mine.reduce((a, x) => a + ((x.applicants || []).filter((p) => !p.accepted).length), 0);
    const matching = tasks.filter((x) => E().statusOf(x) === 'matching').length;
    return `<div class="cb-kpis">
      ${ui.stat({ label: '任务', value: tasks.length })}
      ${ui.stat({ label: '匹配中', value: matching, tone: matching ? 'amber' : '' })}
      ${ui.stat({ label: '队伍', value: teams.length, tone: teams.length ? 'green' : '' })}
      ${ui.stat({ label: '待处理申请', value: pending, tone: pending ? 'red' : '' })}
    </div>`;
  }

  /* --------------------------------------------------------- 任务卡片 */
  function roleChips(task) {
    return ((task && task.roles) || []).map((r) => {
      const gap = (Number(r.joined) || 0) < (Number(r.need) || 0);
      const remain = (Number(r.need) || 0) - (Number(r.joined) || 0);
      return `<span class="cb-role${gap ? ' need' : ' full'}">${U.esc(r.role)}
        <b>${Number(r.joined) || 0}/${Number(r.need) || 0}</b>${gap ? `<i>缺 ${remain}</i>` : '<i>齐</i>'}</span>`;
    }).join('');
  }

  function listBlock(title, items) {
    if (!items || !items.length) return '';
    return `<div class="cb-listcol"><div class="cb-h">${U.esc(title)}</div>
      <ul class="cb-ul">${items.map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul></div>`;
  }

  /* 8 个任务色：未指定时按 id 稳定分配（新建任务自动着色），可点击手动切换 */
  function taskColor(task) {
    if (task && task.color) return U.clamp(Number(task.color) || 1, 1, 8);
    const id = String((task && task.id) || '');
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
    return (h % 8) + 1;
  }

  function taskCard(state, task) {
    const st = E().statusOf(task);
    const verdict = E().teamVerdict(task);
    const dl = E().daysLeft(task);
    const team = teamOf(state, task.id);
    const mine = task.owner === meOf(state);
    const applicants = task.applicants || [];
    const pending = applicants.filter((a) => !a.accepted);
    const ds = E().deliverableState(task, team);

    const applyBtn = (!mine && st !== 'closed' && E().roleOptions(task).length)
      ? ui.btn({ label: '申请加入', act: 'cb-apply', data: `data-task="${U.esc(task.id)}"`, cls: 'blue' })
      : '';
    const closeBtn = (mine && st !== 'closed')
      ? ui.btn({ label: '关闭征集', act: 'cb-close-task', data: `data-task="${U.esc(task.id)}"`, cls: 'ghost' })
      : '';
    const buildBtn = (mine && verdict.ok && !team)
      ? ui.btn({ label: '组建队伍', act: 'cb-build', data: `data-task="${U.esc(task.id)}"`, cls: 'primary' })
      : '';
    const teamBtn = team
      ? ui.btn({ label: '查看队伍 →', act: 'cb-tab', data: 'data-id="teams"', cls: 'ok' })
      : '';

    return `<article class="cb-task${st === 'closed' ? ' closed' : ''}" id="cb-${U.esc(task.id)}" style="--task-c:var(--t${taskColor(task)})">
      <div class="cb-task-hd">
        <h4 class="cb-task-t"><span class="cb-task-c" data-act="cb-color" data-task="${U.esc(task.id)}" title="任务色 · 点击切换（预设 8 色）"></span>${U.esc(task.title)}</h4>
        <span class="cb-task-st t-${STATUS_TONE[st]}">${U.esc(E().STATUS_TEXT[st] || st)}</span>
      </div>
      <div class="cb-task-meta">
        <span class="cb-meta">${mine ? '我发起的' : '发起 · ' + U.esc(task.owner || '')}</span>
        <span class="cb-meta">报酬 · ${U.esc(task.reward || '面议')}</span>
        <span class="cb-meta${dl != null && dl < 0 ? ' bad' : dl != null && dl <= 3 ? ' warn' : ''}">
          截止 ${U.esc(task.deadline || '—')}${dl == null ? '' : (dl < 0 ? ' · 已逾期' : ' · 剩 ' + dl + ' 天')}</span>
      </div>
      ${task.goal ? `<p class="cb-goal">${U.esc(task.goal)}</p>` : ''}
      <div class="cb-roles">${roleChips(task)}
        <span class="cb-gap${verdict.ok ? ' ok' : ''}">${U.esc(verdict.note)}</span>
      </div>
      <div class="cb-cols">
        ${listBlock('交付物（须入柜）', task.deliverables)}
        ${listBlock('要求', task.requirements)}
      </div>
      ${ds.total ? `<div class="cb-prog">${ui.meter({ label: '交付进度', value: ds.done, max: ds.total, display: ds.done + ' / ' + ds.total, tone: ds.done === ds.total ? 'green' : 'amber' })}</div>` : ''}
      <div class="cb-prins">${(task.principles || []).map((p) => `<span class="cb-prin" title="${U.esc((IPM.data.principleById(p) || {}).text || '')}">${U.esc(p)}</span>`).join('')}</div>

      ${mine && pending.length ? `<div class="cb-apps">
        <div class="cb-h">待处理申请（${pending.length}）</div>
        ${pending.map((a) => `<div class="cb-app">
          <div class="cb-app-b"><b>${U.esc(a.name)}</b><span class="cb-app-role">${U.esc(a.role)}</span>
            <div class="tiny dim">${U.esc(cut(a.note, 60))} · ${U.esc(a.at || '')}</div></div>
          ${ui.btn({ label: '接受', act: 'cb-accept', data: `data-task="${U.esc(task.id)}" data-app="${U.esc(a.id)}"`, cls: 'ok' })}
        </div>`).join('')}
      </div>` : ''}

      ${applicants.length ? `<div class="cb-apps-mini tiny dim">已有 ${applicants.length} 人申请${task.accepted && task.accepted.length ? ' · 已接受：' + task.accepted.map(U.esc).join('、') : ''}</div>` : ''}

      ${(applyBtn || closeBtn || buildBtn || teamBtn)
        ? `<div class="cb-task-act">${applyBtn}${buildBtn}${teamBtn}${closeBtn}</div>` : ''}
    </article>`;
  }

  function squareTab(state) {
    const tasks = (state.collab && state.collab.tasks) || [];
    if (!tasks.length) return ui.card({ body: ui.empty('还没有征集任务', '到「发布征集」发一条，或等待别人发布') });
    return ui.card({
      title: '任务广场', hint: tasks.length + ' 条', cls: 'cb-square', flush: true,
      body: `<div class="cb-tasks">${tasks.map((x) => taskCard(state, x)).join('')}</div>`
    });
  }

  /* --------------------------------------------------------- 发布征集表单 */
  function postTab(state) {
    const t = readS(state);
    const d = t.draft || draftDefaults();
    const roles = d.roles || [];
    return ui.card({
      title: '发布征集任务', hint: '角色需求可增删', cls: 'cb-post',
      body: `
        ${ui.field({
          label: '标题 <b>必填</b>',
          input: ui.input({ act: 'cb-f', data: 'data-key="title"', value: d.title, placeholder: '征集：城市记忆影像 · 声音采样 3 段' })
        })}
        ${ui.field({
          label: '目标 <b>必填</b>',
          input: ui.textarea({ act: 'cb-f', data: 'data-key="goal"', rows: 3, value: d.goal, placeholder: '要解决什么问题、交付什么' })
        })}
        <div class="cb-roleform">
          <div class="cb-h">角色需求 <b>可增删人数</b></div>
          ${roles.map((r, i) => `<div class="cb-role-row">
            ${ui.select({ act: 'cb-role', data: `data-i="${i}"`, value: r.role, options: E().ROLE_LIBRARY })}
            ${ui.input({ act: 'cb-need', data: `data-i="${i}"`, type: 'number', min: 1, max: 9, value: r.need })}
            <button class="cb-role-del" data-act="cb-role-del" data-i="${i}" aria-label="删除角色 ${U.esc(r.role)}">✕</button>
          </div>`).join('')}
          ${ui.btnRow([ui.btn({ label: '+ 添加角色', act: 'cb-role-add', cls: 'ghost' })])}
        </div>
        <div class="cb-grid2">
          ${ui.field({ label: '报酬', input: ui.input({ act: 'cb-f', data: 'data-key="reward"', value: d.reward, placeholder: '¥1200 + 署名 / 分成 8%' }) })}
          ${ui.field({ label: '截止日期', input: ui.input({ act: 'cb-f', data: 'data-key="deadline"', type: 'date', value: d.deadline }) })}
        </div>
        ${ui.field({
          label: '交付物 <b>必填</b>（每行一条）',
          input: ui.textarea({ act: 'cb-f', data: 'data-key="deliverables"', rows: 3, value: d.deliverables, placeholder: '3 段 ≥60s 无压缩音频\n现场记录表' }),
          help: '交付物会作为验收清单；提交时逐条写入证据柜（P-CB-01）。'
        })}
        ${ui.field({
          label: '要求（每行一条）',
          input: ui.textarea({ act: 'cb-f', data: 'data-key="requirements"', rows: 3, value: d.requirements, placeholder: '能独立完成现场录音\n需签署授权（P-PR-01）' })
        })}
        ${(d.err && d.err.length) ? ui.hint('请先补齐', d.err.map(U.esc).join('；'), 'err') : ''}
        ${ui.hint('口径', '发布写入审计链（collab.task.create）；协作争议以证据柜中的任务单、交付记录与验收意见为准（P-CB-02）。')}
        ${ui.btnRow([
          ui.btn({ label: '发布到任务广场', act: 'cb-post', cls: 'primary', block: true }),
          ui.btn({ label: '重置', act: 'cb-reset-draft', cls: 'ghost' })
        ])}`
    });
  }

  /* ----------------------------------------------------------- 队伍面板 */
  function teamCard(state, team) {
    const task = findTask(state, team.taskId);
    const contrib = E().contribution(task, team);
    const ds = E().deliverableState(task, team);
    const draftChat = (readS(state).chat || {})[team.id] || '';
    const done = team.status === 'done';
    return ui.card({
      title: team.name, hint: team.id + ' · ' + (done ? '已交付' : '进行中'),
      cls: 'cb-team', tone: done ? 'green' : '',
      body: `
        <div class="cb-team-task">
          <span class="tiny dim">任务</span>
          <button class="cb-link" data-act="cb-tab" data-id="square">${U.esc(task ? task.title : team.taskId)}</button>
          <span class="cb-meta">${task ? U.esc(E().STATUS_TEXT[E().statusOf(task)]) : ''}</span>
        </div>

        <div class="cb-h">成员与分工</div>
        <div class="cb-members">${team.members.map((m) => {
          const role = (team.memberRoles || {})[m] || '协作';
          return `<span class="cb-member${m === team.owner ? ' owner' : ''}"><b>${U.esc(m)}</b><i>${U.esc(role)}</i></span>`;
        }).join('')}</div>
        ${contrib.length ? `<div class="cb-contrib">${ui.bars(contrib.map((c) => ({
          label: c.name + '（' + c.role + '）', value: c.share, max: 1, display: U.pct(c.share, 0)
        })), { max: 1 })}
          <div class="tiny dim">贡献占比为建议值（按角色名额权重计算，engine.collab.contribution）；署名与分成最终以证据柜记录为准（P-CB-02）。</div></div>` : ''}

        <div class="cb-h">交付物提交（入证据柜）</div>
        ${ds.total ? `<div class="cb-dls">${ds.items.map((it) => `<button class="cb-dl${it.checked ? ' on' : ''}${it.ok ? ' ok' : ''}"
          data-act="cb-dl-check" data-team="${U.esc(team.id)}" data-dl="${U.esc(it.name)}" aria-pressed="${it.checked}"
          ${it.ok ? 'disabled aria-disabled="true"' : ''}>
          <span class="cb-dl-box">${it.ok ? '✓' : (it.checked ? '▣' : '▢')}</span>
          <span class="cb-dl-n">${U.esc(it.name)}</span>
          ${it.ok ? ui.badge('已入柜', 'green') : ''}
        </button>`).join('')}</div>
        ${ui.meter({ label: '交付进度', value: ds.done, max: ds.total, display: ds.done + ' / ' + ds.total, tone: ds.done === ds.total ? 'green' : '' })}
        ${ui.btnRow([
          ui.btn({ label: '提交已勾选 · 写入证据柜', act: 'cb-deliver', data: `data-team="${U.esc(team.id)}"`, cls: 'primary', block: true, disabled: done || ds.done === ds.total }),
          ui.btn({ label: '去证据柜 →', act: 'go', data: 'data-view="evidence"', cls: 'ghost' })
        ])}`
          : ui.empty('该任务没有声明交付物', '回去补充交付物后才能入柜验收（P-CB-01）')}

        <div class="cb-h">沟通记录</div>
        <div class="cb-chat">${(team.chat || []).length ? (team.chat).map((c) => `<div class="cb-chatit">
          <span class="cb-chat-by">${U.esc(c.by || '')}</span>
          <span class="cb-chat-t">${U.esc(c.at || '')}</span>
          <span class="cb-chat-x">${U.esc(c.text || '')}</span>
        </div>`).join('') : '<div class="tiny dim">还没有沟通记录。过程留痕有助于事后核对（P-CB-02）。</div>'}</div>
        <div class="cb-chat-row">
          ${ui.input({ act: 'cb-chat', data: `data-team="${U.esc(team.id)}"`, value: draftChat, placeholder: '写一条进度 / 分工说明' })}
          ${ui.btn({ label: '发送', act: 'cb-chat-send', data: `data-team="${U.esc(team.id)}"`, cls: 'blue' })}
        </div>

        ${ui.hint('争议口径 P-CB-02', '署名 / 分成有争议时，以证据柜里的任务单、交付记录与验收意见为准；口头与聊天记录仅作辅助。', 'warn')}`
    });
  }

  function teamsTab(state) {
    const teams = (state.collab && state.collab.teams) || [];
    if (!teams.length) {
      return ui.card({
        body: ui.empty('还没有队伍', '在任务广场接受申请、角色配齐后即可组建队伍')
          + ui.hint('口径 P-CB-01', '协作交付必须入柜：交付物、验收意见、贡献分工都要写入证据柜。')
      });
    }
    return ui.card({
      title: '我的队伍', hint: teams.length + ' 支', flush: true, cls: 'cb-teams',
      body: `<div class="cb-teamlist">${teams.map((x) => teamCard(state, x)).join('')}</div>`
    });
  }

  /* =============================================================== 视图 */
  IPM.registerView({
    id: 'collab', title: '征集与组队', short: '协作', icon: '协',
    group: 'more', moreGroup: '协作',
    badge(state) {
      const mine = ((state.collab && state.collab.tasks) || []).filter((x) => x.owner === meOf(state));
      const n = mine.reduce((a, x) => a + ((x.applicants || []).filter((p) => !p.accepted).length), 0);
      return n ? String(n) : '';
    },
    render(state) {
      const t = readS(state);
      const tab = t.tab || 'square';
      const seg = [
        { id: 'square', label: '任务广场' },
        { id: 'post', label: '发布征集' },
        { id: 'teams', label: '队伍与交付' }
      ];
      return `<div class="view cb-view">
        ${ui.head({
          eyebrow: '创作组 · 协作',
          title: '征集与组队',
          sub: '把「一个人做不完」的活拆成角色需求，配齐再开工；交付物一律写入证据柜。',
          tags: ui.chip('P-CB-01 交付入柜', 'ink') + ui.chip('P-CB-02 争议以证据为准', 'amber')
        })}
        ${kpis(state)}
        <div class="cb-seg" role="tablist">
          ${seg.map((x) => `<button class="cb-segbtn${tab === x.id ? ' on' : ''}" data-act="cb-tab" data-id="${x.id}"
            role="tab" aria-selected="${tab === x.id}">${U.esc(x.label)}</button>`).join('')}
        </div>
        ${tab === 'post' ? postTab(state) : tab === 'teams' ? teamsTab(state) : squareTab(state)}
        ${ui.card({
          tone: 'red', cls: 'cb-redline',
          body: ui.hint('红线 · 协作', '协作交付必须入柜（P-CB-01）：交付物、验收意见、贡献分工写入证据柜才作数；争议以证据柜记录为准（P-CB-02），不接受「只在群里传过」。', 'err')
        })}
      </div>`;
    },

    actions: {
      'cb-color'(el, ctx) {
        const id = ctx.data('task');
        let next = 1;
        ctx.patch((s) => {
          const t = (s.collab.tasks || []).find((x) => x.id === id);
          if (!t) return;
          t.color = (taskColor(t) % 8) + 1;
          next = t.color;
        });
        ctx.toast('任务色已切换为预设第 ' + next + ' 色（可再次点击切换）');
      },
      'cb-tab'(el, ctx) {
        const id = ctx.data('id');
        if (['square', 'post', 'teams'].indexOf(id) < 0) return;
        ctx.patch((st) => { s(st).tab = id; });
      },

      /* 发布表单：增删角色 */
      'cb-role-add'(el, ctx) {
        ctx.patch((st) => {
          const d = s(st).draft;
          const used = (d.roles || []).map((r) => r.role);
          const pick = E().ROLE_LIBRARY.filter((r) => used.indexOf(r) < 0)[0] || E().ROLE_LIBRARY[0];
          d.roles.push({ role: pick, need: 1 });
        });
      },
      'cb-role-del'(el, ctx) {
        const i = Number(ctx.data('i'));
        ctx.patch((st) => {
          const d = s(st).draft;
          if (d.roles.length <= 1) { d.err = ['至少保留 1 个角色需求']; return; }
          d.roles.splice(i, 1);
          d.err = [];
        });
      },
      'cb-post'(el, ctx) {
        const state = ctx.state;
        const d = s(state).draft;
        const chk = E().postCheck(d);
        if (!chk.ok) {
          IPM.store.patch((st) => { s(st).draft.err = chk.reasons; });
          ctx.toast('请先补齐：' + chk.reasons[0], 'err');
          return;
        }
        const owner = meOf(state);
        let taskId = '';
        IPM.store.patch((st) => {
          const x = s(st);
          const task = E().makeTask(chk.roles ? Object.assign({}, d, { roles: chk.roles }) : d, owner);
          taskId = task.id;
          st.collab = st.collab || { tasks: [], teams: [] };
          st.collab.tasks = st.collab.tasks || [];
          st.collab.tasks.push(task);
          IPM.ledger.audit(st, {
            action: 'collab.task.create', target: task.id,
            detail: { title: task.title, roles: task.roles, reward: task.reward, deadline: task.deadline, deliverables: task.deliverables }
          });
          x.draft = draftDefaults();
          x.tab = 'square';
        });
        ctx.toast('已发布征集：' + taskId, 'ok');
      },
      'cb-reset-draft'(el, ctx) {
        ctx.patch((st) => { s(st).draft = draftDefaults(); });
      },

      /* 申请加入（弹层） */
      'cb-apply'(el, ctx) {
        const task = findTask(ctx.state, ctx.data('task'));
        if (!task) return;
        openApplySheet(ctx, task);
      },
      'cb-apply-submit'(el, ctx) {
        const state = ctx.state;
        const box = s(state);
        const a = box.apply || {};
        const task = findTask(state, a.taskId);
        if (!task) { ui.closeSheet(); ctx.toast('任务已不存在', 'err'); return; }
        const applicant = { name: meOf(state), role: a.role || '', note: a.note || '' };
        const chk = E().applyCheck(task, applicant);
        if (!chk.ok) { ctx.toast('无法申请：' + chk.reasons[0], 'err'); return; }
        IPM.store.patch((st) => {
          const tk = findTask(st, a.taskId);
          if (!tk) return;
          tk.applicants = tk.applicants || [];
          const rec = { id: U.uid('AP'), name: applicant.name, role: applicant.role, note: applicant.note, at: U.ts() };
          tk.applicants.push(rec);
          tk.status = E().statusOf(tk);
          IPM.ledger.audit(st, {
            action: 'collab.apply', target: tk.id,
            detail: { applicant: rec.name, role: rec.role, note: cut(rec.note, 60) }
          });
          s(st).apply = null;
        });
        ui.closeSheet();
        ctx.toast('已提交申请，等待发起人接受', 'ok');
      },

      /* 接受申请 → 名额 +1；配齐即组队 */
      'cb-accept'(el, ctx) {
        const taskId = ctx.data('task');
        const appId = ctx.data('app');
        let msg = '';
        IPM.store.patch((st) => {
          const task = findTask(st, taskId);
          if (!task) { msg = '任务不存在'; return; }
          const r = E().acceptApplication(task, appId);
          if (!r.ok) { msg = r.reasons[0] || '无法接受'; return; }
          IPM.ledger.audit(st, {
            action: 'collab.applicant.accept', target: task.id,
            detail: { applicant: r.applicant.name, role: r.role.role, joined: r.role.joined, need: r.role.need }
          });
          if (r.teamReady) {
            const exists = (st.collab.teams || []).some((x) => x && x.taskId === task.id);
            if (!exists) {
              const team = E().buildTeam(task, meOf(st));
              st.collab.teams = st.collab.teams || [];
              st.collab.teams.push(team);
              IPM.ledger.audit(st, {
                action: 'collab.team.build', target: team.id,
                detail: { taskId: task.id, members: team.members, memberRoles: team.memberRoles }
              });
              msg = '已接受 ' + r.applicant.name + '，角色配齐，已组建「' + team.name + '」';
            } else { msg = '已接受 ' + r.applicant.name; }
          } else {
            msg = '已接受 ' + r.applicant.name + '；' + E().teamVerdict(task).note;
          }
        });
        if (msg) ctx.toast(msg, msg.indexOf('已接受') === 0 ? 'ok' : 'err');
      },

      /* 角色已齐但还没队伍：手动建队 */
      'cb-build'(el, ctx) {
        const taskId = ctx.data('task');
        let msg = '';
        IPM.store.patch((st) => {
          const task = findTask(st, taskId);
          if (!task) { msg = '任务不存在'; return; }
          const v = E().teamVerdict(task);
          if (!v.ok) { msg = '角色未配齐：' + v.note; return; }
          if ((st.collab.teams || []).some((x) => x && x.taskId === task.id)) { msg = '该任务已有队伍'; return; }
          const team = E().buildTeam(task, meOf(st));
          st.collab.teams = st.collab.teams || [];
          st.collab.teams.push(team);
          IPM.ledger.audit(st, {
            action: 'collab.team.build', target: team.id,
            detail: { taskId: task.id, members: team.members, memberRoles: team.memberRoles }
          });
          msg = '已组建「' + team.name + '」';
        });
        ctx.toast(msg, msg.indexOf('已组建') === 0 ? 'ok' : 'err');
      },

      'cb-close-task'(el, ctx) {
        const taskId = ctx.data('task');
        ctx.patch((st) => {
          const task = findTask(st, taskId);
          if (!task) return;
          task.status = 'closed';
          IPM.ledger.audit(st, { action: 'collab.task.close', target: task.id, detail: { title: task.title } });
        });
      },

      /* 交付物勾选 */
      'cb-dl-check'(el, ctx) {
        const teamId = ctx.data('team');
        const name = ctx.data('dl');
        IPM.store.patch((st) => {
          const team = findTeam(st, teamId);
          if (!team) return;
          const task = findTask(st, team.taskId);
          const list = (team.checked = team.checked || []);
          const i = list.indexOf(name);
          if (i >= 0) list.splice(i, 1); else list.push(name);
          if (task) task.checked = list.slice();
        });
      },

      /* 提交交付物 → 写入证据柜（P-CB-01） */
      'cb-deliver'(el, ctx) {
        const teamId = ctx.data('team');
        let msg = '';
        let failed = '';
        IPM.store.patch((st) => {
          const team = findTeam(st, teamId);
          if (!team) { failed = '队伍不存在'; return; }
          const task = findTask(st, team.taskId);
          const ds = E().deliverableState(task, team);
          const picks = ds.items.filter((i2) => i2.checked && !i2.ok).map((i2) => i2.name);
          if (!picks.length) { failed = '请先勾选要提交的交付物'; return; }
          const owner = meOf(st);
          picks.forEach((name) => {
            const ev = IPM.ledger.addEvidence(st, {
              dim: '', req: '', name: '协作交付 · ' + ((task && task.title) || team.name) + ' · ' + name,
              kind: '协作交付', collector: owner, status: '待核', module: 'collab',
              note: '任务 ' + ((task && task.id) || team.taskId) + ' / 队伍 ' + team.id + ' / 提交人 ' + owner
            });
            if (task) { task.delivered = (task.delivered || []).concat(name); task.checked = (task.checked || []).filter((x) => x !== name); }
            team.delivered = (team.delivered || []).concat(name);
            team.checked = (team.checked || []).filter((x) => x !== name);
            IPM.ledger.audit(st, {
              action: 'collab.deliver', target: team.id,
              detail: { taskId: team.taskId, deliverable: name, evidenceId: ev.id, collector: owner }
            });
          });
          const after = E().deliverableState(task, team);
          if (after.total > 0 && after.done === after.total) {
            team.status = 'done';
            if (task) task.status = 'closed';
            IPM.ledger.audit(st, {
              action: 'collab.team.done', target: team.id,
              detail: { taskId: team.taskId, deliverables: after.total, evidence: after.done }
            });
            msg = '全部交付物已入柜（证据待核），任务结束';
          } else {
            msg = '已提交 ' + picks.length + ' 项并写入证据柜（待核）';
          }
        });
        ctx.toast(failed || msg, failed ? 'err' : 'ok');
      },

      /* 沟通记录 */
      'cb-chat-send'(el, ctx) {
        const teamId = ctx.data('team');
        const text = String((s(ctx.state).chat || {})[teamId] || '').trim();
        if (!text) { ctx.toast('先写点什么再发送', 'err'); return; }
        IPM.store.patch((st) => {
          const team = findTeam(st, teamId);
          if (!team) return;
          team.chat = team.chat || [];
          team.chat.push({ by: meOf(st), at: U.ts(), text: cut(text, 200) });
          IPM.ledger.audit(st, { action: 'collab.chat', target: team.id, detail: { by: meOf(st), text: cut(text, 60) } });
          s(st).chat[teamId] = '';
        });
      }
    },

    inputs: {
      /* 发布表单字段（不整页重渲染，避免输入丢焦点） */
      'cb-f'(el, ctx) {
        const key = ctx.data('key');
        const v = el.value;
        IPM.store.patch((st) => { s(st).draft[key] = v; }, { silent: true });
        return { render: false };
      },
      'cb-need'(el, ctx) {
        const i = Number(ctx.data('i'));
        const v = Math.max(1, Math.min(9, Number(el.value) || 1));
        IPM.store.patch((st) => { s(st).draft.roles[i].need = v; }, { silent: true });
        return { render: false };
      },
      'cb-chat'(el, ctx) {
        const teamId = ctx.data('team');
        const v = el.value;
        IPM.store.patch((st) => { s(st).chat[teamId] = v; }, { silent: true });
        return { render: false };
      },
      /* 申请弹层字段（sheet 不受整页重渲染影响，静默存草稿） */
      'cb-ap'(el, ctx) {
        const key = ctx.data('key');
        const v = el.value;
        IPM.store.patch((st) => {
          const box = s(st);
          box.apply = box.apply || {};
          box.apply[key] = v;
        }, { silent: true });
        return { render: false };
      }
    },

    changes: {
      'cb-role'(el, ctx) {
        const i = Number(ctx.data('i'));
        const v = el.value;
        ctx.patch((st) => { s(st).draft.roles[i].role = v; });
        return { render: true };
      },
      'cb-need'(el, ctx) {
        const i = Number(ctx.data('i'));
        const v = Math.max(1, Math.min(9, Number(el.value) || 1));
        ctx.patch((st) => { s(st).draft.roles[i].need = v; });
        return { render: true };
      },
      'cb-f'(el, ctx) {
        const key = ctx.data('key');
        const v = el.value;
        ctx.patch((st) => { s(st).draft[key] = v; });
        return { render: true };
      }
    }
  });

  /* --------------------------------------------------------- 申请弹层 */
  function openApplySheet(ctx, task) {
    const box = s(ctx.state);
    const roles = E().roleOptions(task);
    box.apply = { taskId: task.id, role: roles.length ? roles[0].role : '', note: '' };
    ui.sheet({
      title: '申请加入 · ' + task.title,
      body: `
        ${ui.hint('任务', U.esc(task.goal || task.title) + (task.reward ? '　报酬：' + U.esc(task.reward) : ''))}
        ${ui.field({
          label: '要承担的角色 <b>必填</b>',
          input: ui.select({
            act: 'cb-ap', data: 'data-key="role"', value: box.apply.role,
            options: roles.map((r) => ({ value: r.role, label: r.role + '（缺 ' + r.remain + ' 人）' }))
          })
        })}
        ${ui.field({
          label: '自述 <b>必填</b>',
          input: ui.textarea({ act: 'cb-ap', data: 'data-key="note"', rows: 3, placeholder: '可交付的能力 / 相关作品 / 可投入时间' })
        })}
        ${ui.hint('口径', '申请与接受都会写入审计链；交付物提交时逐条入证据柜，署名与分成以证据柜为准（P-CB-01 / P-CB-02）。')}`,
      foot: ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })
        + ui.btn({ label: '提交申请', act: 'cb-apply-submit', cls: 'primary' })
    });
  }
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
