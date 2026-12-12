/* ============================================================================
   IP-MEDIC v2 · engine/collab.js — 征集任务 / 组队协作逻辑（纯函数）
   ※ 由「创作与协作组」维护。不碰 DOM、不读 store，可在 Node 中直接断言。
   契约：
     IPM.engine.collab.ROLE_LIBRARY      可选角色库
     IPM.engine.collab.teamVerdict(task)  → {ok,gaps[],need,joined,remain,note}  队伍是否配齐
     IPM.engine.collab.roleOptions(task)  → [{role,need,joined,remain}]         还能申请的角色
     IPM.engine.collab.applyCheck(task, applicant) → {ok,reasons[]}              申请校验
     IPM.engine.collab.contribution(task, team) → [{name,role,weight,share}]     贡献分配（可审计）
     IPM.engine.collab.deliverableState(task, team) → {done,total,ratio,items[]} 交付物状态
     IPM.engine.collab.daysLeft(task, now)  → 剩余天数（负数=已逾期）
     IPM.engine.collab.postCheck(draft) → {ok,reasons[]}                         发布表单校验
     IPM.engine.collab.makeTask(draft, owner) → task                             由草稿生成任务
     IPM.engine.collab.acceptApplication(task, appId) → {ok,applicant,role,teamReady}
     IPM.engine.collab.buildTeam(task, owner) → team                             角色配齐后组建队伍
     IPM.engine.collab.parseLines(text) → string[]                              多行 / 顿号分隔
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;

  /* 角色库：发布征集任务时从这里选，保证角色口径统一 */
  const ROLE_LIBRARY = ['策划', '文案', '摄影', '录音', '剪辑', '平面设计', '三维/建模', '运营', '出镜', '技术开发', '翻译/校对'];

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  /* 多行 / 顿号 / 逗号 → 数组（交付物、要求共用） */
  function parseLines(text) {
    return String(text == null ? '' : text)
      .split(/[\n\r、,，;；]+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }

  /* ------------------------------------------------------------ 组队缺口 */
  function teamVerdict(task) {
    const roles = (task && task.roles) || [];
    const gaps = roles
      .filter((r) => num(r.joined) < num(r.need))
      .map((r) => ({ role: r.role, need: num(r.need), joined: num(r.joined), remain: num(r.need) - num(r.joined) }));
    const need = U.sum(roles, (r) => num(r.need));
    const joined = U.sum(roles, (r) => num(r.joined));
    const note = !roles.length
      ? '任务未声明角色需求，无法组队'
      : gaps.length
        ? `还缺 ${gaps.map((g) => g.role + '×' + g.remain).join('、')}`
        : '角色已配齐，可开工';
    return { ok: roles.length > 0 && gaps.length === 0, gaps, need, joined, remain: Math.max(0, need - joined), note };
  }

  /* 还能申请的角色（need 未满） */
  function roleOptions(task) {
    return ((task && task.roles) || [])
      .filter((r) => num(r.joined) < num(r.need))
      .map((r) => ({ role: r.role, need: num(r.need), joined: num(r.joined), remain: num(r.need) - num(r.joined) }));
  }

  /* ------------------------------------------------------------ 申请校验 */
  function applyCheck(task, applicant) {
    const reasons = [];
    const a = applicant || {};
    if (!task) reasons.push('任务不存在');
    else {
      if (task.status === 'closed') reasons.push('任务已关闭，不再接受申请');
      const deadline = daysLeft(task);
      if (deadline != null && deadline < 0) reasons.push('已过截止日期（' + (task.deadline || '') + '）');
    }
    if (!a.name) reasons.push('缺少申请人');
    if (task && (task.applicants || []).some((x) => x && x.name === a.name)) reasons.push('你已申请过该任务');
    if (!a.role) reasons.push('请选择要承担的角色');
    else if (task && !((task.roles || []).some((r) => r.role === a.role))) reasons.push('该角色不在本次征集需求内');
    else if (roleOptions(task).every((r) => r.role !== a.role)) reasons.push('「' + a.role + '」名额已满');
    return { ok: reasons.length === 0, reasons };
  }

  /* ------------------------------------------------------------ 贡献分配
     权重口径（可审计）：角色名额 need 越稀缺、承担者越少，权重越高；
     发起人（owner）固定权重 1。share = weight / Σweight，保留 4 位小数。
     用途：署名顺序 / 分成比例的「建议值」，最终以证据柜记录为准（P-CB-02）。 */
  function contribution(task, team) {
    const members = (team && team.members) || [];
    if (!members.length) return [];
    const roles = (task && task.roles) || [];
    const memberRoles = (team && team.memberRoles) || {};
    const owner = (team && team.owner) || (task && task.owner) || '';
    const rows = members.map((name, i) => {
      const isOwner = name === owner;
      let role = memberRoles[name];
      if (!role) {
        if (isOwner) role = '发起人';
        else {
          const picked = (task && task.applicants || []).filter((a) => a && a.name === name && a.role)[0];
          role = (picked && picked.role) || (roles.length ? roles[i % roles.length].role : '协作');
        }
      }
      const slot = roles.filter((r) => r.role === role)[0];
      const weight = isOwner ? 1 : (slot ? Math.max(1, num(slot.need)) : 1);
      return { name, role, weight, isOwner, share: 0 };
    });
    const total = U.sum(rows, (r) => r.weight) || 1;
    rows.forEach((r) => { r.share = +(r.weight / total).toFixed(4); });
    return rows;
  }

  /* ------------------------------------------------------------ 交付物状态 */
  function deliverableState(task, team) {
    const list = (task && task.deliverables) || [];
    const delivered = (task && task.delivered) || (team && team.delivered) || [];
    const checked = (task && task.checked) || (team && team.checked) || [];
    const items = list.map((d) => ({
      name: typeof d === 'string' ? d : (d && d.name) || '',
      ok: delivered.indexOf(typeof d === 'string' ? d : (d && d.name)) >= 0,
      checked: checked.indexOf(typeof d === 'string' ? d : (d && d.name)) >= 0
    }));
    const done = items.filter((x) => x.ok).length;
    return { done, total: items.length, ratio: items.length ? done / items.length : 0, items };
  }

  /* ------------------------------------------------------------ 截止日期 */
  function daysLeft(task, now) {
    const dl = task && task.deadline;
    if (!dl) return null;
    const d = new Date(String(dl).replace(/-/g, '/') + ' 23:59');
    if (isNaN(d.getTime())) return null;
    const t = now ? new Date(now) : new Date();
    return Math.ceil((d.getTime() - t.getTime()) / 86400000);
  }

  /* 任务状态判定：以任务自身声明的 status 为准（open/matching/closed），
     仅当截止日已过时自动视为 closed —— 不覆盖发起人手动设置的状态。 */
  const STATUSES = ['open', 'matching', 'closed'];
  function statusOf(task, now) {
    if (!task) return 'open';
    if (task.status === 'closed') return 'closed';
    const left = daysLeft(task, now);
    if (left != null && left < 0) return 'closed';
    return STATUSES.indexOf(task.status) >= 0 ? task.status : 'open';
  }

  const STATUS_TEXT = { open: '征集中', matching: '匹配中', closed: '已结束' };

  /* ------------------------------------------------------------ 发布表单校验 */
  function postCheck(draft) {
    const d = draft || {};
    const reasons = [];
    if (String(d.title || '').trim().length < 4) reasons.push('标题至少 4 个字');
    if (String(d.goal || '').trim().length < 6) reasons.push('请写清目标（至少 6 个字）');
    const roles = (d.roles || []).filter((r) => r && r.role);
    if (!roles.length) reasons.push('至少添加 1 个角色需求');
    roles.forEach((r) => {
      if (!ROLE_LIBRARY.includes(r.role)) reasons.push('角色「' + r.role + '」不在角色库内');
      if (!(num(r.need) >= 1)) reasons.push('角色「' + r.role + '」需要人数至少 1');
    });
    if (!parseLines(d.deliverables).length) reasons.push('至少写 1 项交付物（否则无法入柜验收，P-CB-01）');
    if (!String(d.reward || '').trim()) reasons.push('请填写报酬（可写「署名 + 分成 8%」）');
    if (!String(d.deadline || '').trim()) reasons.push('请选择截止日期');
    return { ok: reasons.length === 0, reasons, roles };
  }

  /* 草稿 → 任务对象（视图只做一次赋值，不自己拼结构） */
  function makeTask(draft, owner, opts) {
    const d = draft || {};
    const id = (opts && opts.id) || U.uid('TK');
    return {
      id, title: String(d.title || '').trim(),
      owner: owner || '我', ownerId: (opts && opts.ownerId) || 'U-SELF',
      goal: String(d.goal || '').trim(),
      roles: (d.roles || []).filter((r) => r && r.role).map((r) => ({ role: r.role, need: Math.max(1, Math.round(num(r.need) || 1)), joined: 0 })),
      reward: String(d.reward || '').trim(),
      deadline: String(d.deadline || '').trim(),
      status: 'open',
      requirements: parseLines(d.requirements),
      deliverables: parseLines(d.deliverables),
      principles: ['P-CB-01', 'P-CB-02'],
      applicants: [], delivered: [], checked: [], accepted: [],
      createdAt: (opts && opts.ts) || U.ts()
    };
  }

  /* ------------------------------------------------------------ 接受申请
     只改任务本身：角色 joined+1、申请人标 accepted、记入 accepted 名单。
     是否建队由视图按 teamVerdict(task).ok 决定（配齐才建队，避免「凑不齐也开团」）。 */
  function acceptApplication(task, appId) {
    const reasons = [];
    if (!task) return { ok: false, reasons: ['任务不存在'], teamReady: false };
    const applicant = (task.applicants || []).filter((a) => a && (a.id === appId))[0];
    if (!applicant) return { ok: false, reasons: ['找不到该申请'], teamReady: false };
    if (applicant.accepted) return { ok: false, reasons: ['该申请已接受'], teamReady: false };
    const role = (task.roles || []).filter((r) => r.role === applicant.role)[0];
    if (!role) return { ok: false, reasons: ['该角色不在本次征集需求内'], teamReady: false };
    if (num(role.joined) >= num(role.need)) return { ok: false, reasons: ['「' + role.role + '」名额已满'], teamReady: false };
    if (task.status === 'closed') return { ok: false, reasons: ['任务已关闭'], teamReady: false };

    role.joined = num(role.joined) + 1;
    role.members = (role.members || []).concat(applicant.name);
    applicant.accepted = true;
    applicant.acceptedAt = (applicant.acceptedAt || U.ts());
    task.accepted = (task.accepted || []).concat(applicant.name);
    if (task.status === 'open') task.status = 'matching'; /* 有人进队即进入匹配中 */
    const verdict = teamVerdict(task);
    return { ok: true, reasons, applicant, role, teamReady: verdict.ok, verdict };
  }

  /* 角色配齐 → 组建队伍 */
  function buildTeam(task, owner, opts) {
    const accepted = (task && task.accepted) || [];
    const memberRoles = {};
    memberRoles[owner || (task && task.owner) || '发起人'] = '发起人';
    ((task && task.roles) || []).forEach((r) => {
      (r.members || []).forEach((m) => { memberRoles[m] = r.role; });
    });
    const members = U.uniq([owner || (task && task.owner) || '发起人'].concat(accepted));
    return {
      id: (opts && opts.id) || U.uid('TM'),
      taskId: task ? task.id : '',
      name: ((task && task.title) || '协作任务').replace(/^征集[:：]?/, '').slice(0, 18) + ' · 小组',
      members, memberRoles,
      owner: owner || (task && task.owner) || '发起人',
      createdAt: (opts && opts.ts) || U.ts(),
      status: 'working',
      chat: [],
      delivered: [],
      checked: []
    };
  }

  IPM.engine = IPM.engine || {};
  IPM.engine.collab = {
    ROLE_LIBRARY, STATUS_TEXT,
    parseLines, teamVerdict, roleOptions, applyCheck, contribution,
    deliverableState, daysLeft, statusOf, postCheck, makeTask, acceptApplication, buildTeam
  };
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
