/* ============================================================================
   IP-MEDIC v2 · views/audit.js — 审计日志（哈希链只追加账本）（Lead）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  const GROUPS = [
    { id: 'all', name: '全部' },
    { id: 'evidence', name: '证据' },
    { id: 'index', name: '指数' },
    { id: 'canvas', name: '画布' },
    { id: 'gate', name: '门禁' },
    { id: 'workflow', name: '流程' },
    { id: 'ai', name: 'AI' },
    { id: 'collab', name: '协作' },
    { id: 'state', name: '状态' }
  ];

  const ACTION_LABEL = {
    'state.init': '初始化', 'state.reset': '清空数据',
    /* 证据 */
    'evidence.create': '证据入柜', 'evidence.verify': '证据核验', 'evidence.void': '证据作废', 'evidence.correct': '证据更正',
    /* 材料 */
    'asset.upload': '材料上传', 'asset.verify': '材料核验', 'asset.void': '材料作废', 'asset.correct': '材料更正',
    'material.upload': '材料上传',
    /* 指数 */
    'index.calc': '指数试算', 'index.freeze': '指数冻结', 'index.reject': '指数打回', 'index.revise': '指数修订', 'index.export': '指数导出',
    /* 画布 */
    'canvas.cell': '画布填格', 'canvas.freeze': '画布冻结', 'canvas.revise': '画布修订', 'canvas.reject': '画布阻断',
    /* 拆解器 */
    'decompose.case': '类比拆解',
    /* 门禁 / 四体 / 流程 */
    'gate.reject': '门禁拒绝', 'gate.pass': '门禁通过',
    'fourbody.advance': '四体推进',
    'workflow.start': '流程启动', 'workflow.review': '流程复核', 'workflow.advance': '流程推进',
    'workflow.return': '流程退回', 'workflow.return.close': '退回关闭', 'workflow.return.reject': '退回驳回',
    'workflow.overdue': '超期自动退回',
    /* 失败报告 */
    'failure.create': '失败报告', 'failure.update': '失败报告更新', 'failure.confirm': '外部确认',
    'failure.close': '失败闭环', 'failure.block': '闭环被拒', 'failure.evidence': '报告关联证据',
    /* 写作 */
    'writing.draft': '保存草稿', 'writing.ref': '更新引用', 'writing.final': '文稿定稿', 'writing.reject': '定稿被拒',
    /* AI */
    'ai.block': 'AI 拦截', 'ai.diagnose': 'AI 诊断', 'aigc.generate': 'AIGC 生成',
    /* 协作 */
    'collab.task.create': '发布征集', 'collab.apply': '申请加入', 'collab.applicant.accept': '接受申请',
    'collab.team.build': '组建团队', 'collab.team.done': '协作完成', 'collab.chat': '队伍沟通',
    'collab.task.close': '关闭征集', 'collab.deliver': '交付入柜',
    /* 其他 */
    'persona.set': '人设变更', 'chain.verify': '链校验', 'storage.archive': '空间归档'
  };
  const actionLabel = (a) => ACTION_LABEL[a] || String(a || '').replace(/[._]/g, ' · ');

  function chainCard(state, ctx) {
    const ev = IPM.ledger.verifyEvidence(state);
    const au = IPM.ledger.verifyAudit(state);
    const row = (label, r) => `<div class="between" style="padding:7px 0;border-bottom:1px solid var(--paper-line-2)">
      <div class="grow"><div class="li-t">${label}</div>
        <div class="hash">${r.ok ? 'head ' + U.esc(String(r.head || '').slice(0, 24)) + '…' : '断裂于 seq=' + U.esc(r.brokenAt)}</div></div>
      <div class="row">${ui.badge(r.ok ? '完整' : '断裂', r.ok ? 'green' : 'red')}<span class="mono tiny dim">${r.count} 条</span></div>
    </div>`;
    return `<div class="stack tight">
      ${row('证据链 EVIDENCE CHAIN', ev)}
      ${row('审计链 AUDIT CHAIN', au)}
      ${ui.hint('规则', '证据入柜即固定：hash = SHA256(prev | seq | ts | EVIDENCE | id | canon(内容))。核验 / 作废只追加记录，不改原记录。任何改写都会让链校验失败（P-EV-01）。')}
      <div class="btn-row">
        ${ui.btn({ label: '重新校验两条链', act: 'verify', cls: 'sm' })}
        ${ui.btn({ label: '演示篡改检测', act: 'tamper', cls: 'sm danger' })}
        ${ui.btn({ label: '导出账本 JSON', act: 'export', cls: 'sm' })}
      </div>
      ${state._tamperResult ? `<div class="hint-box ${state._tamperResult.ok ? 'ok' : 'err'}"><span class="k">篡改测试</span><span>${U.esc(state._tamperResult.msg)}</span></div>` : ''}
    </div>`;
  }

  function view(state) {
    const filter = (state.ui.filter && state.ui.filter.audit) || 'all';
    const ledger = (state.ledger || []).slice().reverse();
    const list = ledger.filter((e) => filter === 'all' || String(e.action).startsWith(filter) || (filter === 'gate' && /gate/.test(e.action)) || (filter === 'workflow' && /workflow/.test(e.action)));
    const rejects = (state.ledger || []).filter((e) => /reject|return|block/.test(e.action));

    return `<div class="view">
      ${ui.head({
      eyebrow: '留痕 · AUDIT LEDGER',
      title: '每一次改动<br><em>都写在链上</em>',
      sub: '两条哈希链：证据链记录「证据本身」，审计链记录「谁在什么时候做了什么」。只追加、不可改、可导出复核。',
      tags: [ui.chip(`账本 <b>${(state.ledger || []).length}</b> 条`), ui.chip(`拦截 <b>${rejects.length}</b>`, rejects.length ? 'red' : 'green'), ui.chip(`证据 <b>${(state.evidence || []).length}</b>`, 'blue')]
    })}

      ${ui.card({ title: '链完整性', hint: 'verify', body: chainCard(state) })}

      ${ui.card({
      title: '拒绝与退回记录',
      hint: '退回条件被执行',
      body: rejects.length ? `<div class="stack tight">${rejects.slice(-8).reverse().map((e) => `
          <div class="li">
            <div class="grow">
              <div class="li-t">${U.esc(ACTION_LABEL[e.action] || e.action)} · ${U.esc(e.target || '')}</div>
              <div class="li-s">${U.esc(e.ts)} · ${U.esc(e.actor || '')}</div>
              <div class="hash">${U.esc(U.canon(e.detail || {}).slice(0, 160))}</div>
            </div>
            ${ui.badge('已拦截', 'red')}
          </div>`).join('')}</div>` : ui.hint('暂无', '当前没有被拒绝的推进请求。试着在四体或六周页面点「强制推进」，会在这里留下一条拒绝记录。', 'warn')
    })}

      ${ui.card({
      title: '账本流水',
      hint: `${list.length} / ${(state.ledger || []).length}`,
      body: `<div class="pill-row" style="margin-bottom:10px">
          ${GROUPS.map((g) => `<span class="chip ${filter === g.id ? 'ink' : ''}" data-act="filter" data-id="${g.id}">${g.name}</span>`).join('')}
        </div>
        <div class="stack tight">${list.slice(0, 60).map((e) => `
          <div class="li">
            <span class="no">${e.seq}</span>
            <div class="grow">
              <div class="li-t">${U.esc(ACTION_LABEL[e.action] || e.action)}${e.target ? ' · ' + U.esc(String(e.target).slice(0, 22)) : ''}</div>
              <div class="li-s">${U.esc(e.ts)} · ${U.esc(e.actor || '')}</div>
              <div class="hash">hash ${U.esc((e.hash || '').slice(0, 16))}… ← prev ${U.esc((e.prevHash || '').slice(0, 10))}…</div>
            </div>
          </div>`).join('')}</div>
        ${list.length > 60 ? `<div class="tiny dim mt2">仅显示最近 60 条；导出 JSON 可看全部。</div>` : ''}`
    })}
    </div>`;
  }

  IPM.registerView({
    id: 'audit', title: '审计日志', short: '审计', icon: '审', group: 'more', moreGroup: '判据与留痕',
    render: (state) => view(state),
    actions: {
      filter(el, ctx) {
        ctx.state.ui.filter = ctx.state.ui.filter || {};
        ctx.state.ui.filter.audit = ctx.data('id');
        IPM.store.save();
      },
      verify(el, ctx) {
        const ev = IPM.ledger.verifyEvidence(ctx.state);
        const au = IPM.ledger.verifyAudit(ctx.state);
        ctx.toast(`证据链${ev.ok ? '完整' : '断裂'}（${ev.count}）· 审计链${au.ok ? '完整' : '断裂'}（${au.count}）`, ev.ok && au.ok ? 'ok' : 'err');
      },
      tamper(el, ctx) {
        const clone = JSON.parse(JSON.stringify(ctx.state));
        if (clone.evidence && clone.evidence[0]) {
          clone.evidence[0].sealed.content.name = '【篡改演示】被改写过的证据名称';
          const r = IPM.ledger.verifyEvidence(clone);
          ctx.state._tamperResult = {
            ok: false,
            msg: r.ok ? '❌ 篡改未被检出（异常）' : `✅ 篡改已检出：证据链在 seq=${r.brokenAt} 断裂，期望哈希与实测哈希不一致。这条演示说明「改一个字段就会被发现」。`
          };
        }
        ctx.toast('篡改检测已执行（未改动真实数据）', 'ok');
      },
      export(el, ctx) {
        const pkg = {
          system: 'IP-MEDIC · 审计账本', generatedAt: U.ts(),
          meta: ctx.state.meta,
          chains: { evidence: IPM.ledger.verifyEvidence(ctx.state), audit: IPM.ledger.verifyAudit(ctx.state) },
          ledger: ctx.state.ledger,
          evidence: (ctx.state.evidence || []).map((e) => ({ id: e.id, dim: e.dim, req: e.req, name: e.name, status: e.status, ts: e.ts, sealed: e.sealed, log: e.log }))
        };
        ui.download(`IP-MEDIC-审计账本-${ctx.state.meta.owner}-${U.day()}.json`, JSON.stringify(pkg, null, 2));
        ctx.toast('账本已导出：可交第三方校验哈希链', 'ok');
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
