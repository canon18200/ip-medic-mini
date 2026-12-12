/* ============================================================================
   IP-MEDIC v2 · views/workflow.js — 六周流程（WF-1.0）
   要点：
     · 六周时间线：已完成 / 进行中 / 已退回（受阻）/ 未开始；当前周截止日期与倒计时
     · 本周门槛检查清单：每项显示「实际值 / 要求 / 原理 ID」，数据全部来自 engine
     · 「提交复核」：通过 → 进下一周；未过门槛的通过请求必然失败并写 gate.reject
     · 「申请跳过」：点下去必然失败并留痕（gate.reject），这是「退回条件真正被执行」的现场证据
     · 退回整改面板：五要素表单；缺任一项不得关闭退回（P-WF-02），由 engine 判定
     · 页脚：流程不可绕过的证据（ledger 中 gate.reject / workflow.return 的条数与最近记录）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const W = IPM.engine.workflow;

  /* 视图本地草稿（不写 state：只用于表单未提交时的输入缓存） */
  const draft = { note: '', ret: {}, skip: '' };

  const pad2 = (n) => String(n).padStart(2, '0');
  function localDT(ms) {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* 倒计时文案（数字来自 engine 的 dueTs / hoursLeft，不在视图重算日期口径） */
  function dueText(meta) {
    if (!meta || meta.dueTs == null) return '未启动';
    if (meta.overdue) return '已逾期（' + meta.due + '）';
    if (meta.hoursLeft == null) return '—';
    const h = meta.hoursLeft;
    if (h >= 48) return '剩 ' + Math.floor(h / 24) + ' 天 ' + (h % 24) + ' 小时';
    return '剩 ' + h + ' 小时';
  }

  function statusBadge(st) {
    if (st === 'done') return ui.badge('已完成', 'green');
    if (st === 'active') return ui.badge('进行中', 'ink');
    if (st === 'returned') return ui.badge('已退回', 'red');
    return ui.badge('未开始');
  }

  /* --------------------------------------------------------------- 时间线 */
  function timeline(metas) {
    return '<ol class="wf-tl">' + metas.map((w) => {
      const cls = w.status === 'done' ? 'done' : w.status === 'active' ? 'now' : w.status === 'returned' ? 'blocked' : 'todo';
      return `<li class="wf-week ${cls}">
        <span class="wf-no">${U.esc(w.id)}</span>
        <div class="wf-main">
          <div class="wf-name">${U.esc(w.name)} ${statusBadge(w.status)}${w.overdue ? ' ' + ui.badge('窗口过期', 'amber') : ''}</div>
          <div class="wf-goal">${U.esc(w.goal)}</div>
          <div class="wf-sub">交付物：${U.esc(w.deliverable)}</div>
          <div class="wf-sub">复核窗口：${w.from || '—'} → ${w.due || '—'}${w.reviewedAt ? ' · 已复核 ' + U.esc(w.reviewedAt) : ''}</div>
        </div>
        <div class="wf-side">${w.isCurrent ? '<span class="wf-now">当前</span>' : ''}</div>
      </li>`;
    }).join('') + '</ol>';
  }

  /* ----------------------------------------------------------- 门槛清单 */
  function checkList(cp) {
    if (!cp.items.length) return ui.hint('门槛', '本周没有指标型门槛，仅复核交付物。', 'ok');
    return '<div class="wf-checks">' + cp.items.map((it) => `
      <div class="wf-check ${it.ok ? 'ok' : 'bad'}">
        <span class="wf-ck-dot" aria-hidden="true"></span>
        <div class="wf-ck-main">
          <div class="wf-ck-label">${U.esc(it.label)}</div>
          <div class="wf-ck-num"><b>实际 ${U.esc(it.actual)}</b><span>要求 ${U.esc(it.need)}</span><code>${U.esc(it.principle)}</code></div>
          ${it.ok ? '' : `<div class="wf-ck-gap">证据缺口：${U.esc(it.gap)}</div>`}
        </div>
        <span class="wf-ck-res">${it.ok ? ui.badge('达标', 'green') : ui.badge('未达标', 'red')}</span>
      </div>`).join('') + '</div>';
  }

  /* -------------------------------------------------------- 退回整改面板 */
  function retPayload(rec) {
    const merged = {};
    W.RETURN_FIELDS.forEach((f) => { merged[f.key] = (draft.ret[f.key] != null ? draft.ret[f.key] : (rec && rec[f.key]) || ''); });
    return merged;
  }

  function retChecklistHtml(payload) {
    const missing = W.missingReturnFields(payload);
    const rows = W.RETURN_FIELDS.map((f) => {
      const filled = !!(payload[f.key] && String(payload[f.key]).trim());
      const bad = missing.indexOf(f.label) >= 0 || missing.some((m) => m.indexOf(f.label) === 0);
      return `<span class="wf-ret-tag ${filled && !bad ? 'ok' : 'bad'}">${filled && !bad ? '✓' : '✗'} ${U.esc(f.label)}</span>`;
    }).join('');
    return rows + (missing.length
      ? `<div class="wf-ret-warn">还差 ${missing.length} 项：${U.esc(missing.join('、'))}（P-WF-02：缺任一项不得关闭退回）</div>`
      : '<div class="wf-ret-ok">五要素齐全，可以关闭退回并重新提交复核</div>');
  }

  function returnPanel(state, rec) {
    if (!rec) return '';
    const payload = retPayload(rec);
    const missing = W.missingReturnFields(payload);
    const fields = [
      { key: 'triggerMetric', label: '触发指标', type: 'text', hint: '哪一项指标/复核结论触发了退回' },
      { key: 'evidenceGap', label: '证据缺口', type: 'textarea', hint: '缺哪条证据、缺到什么程度' },
      { key: 'fixAction', label: '整改动作', type: 'textarea', hint: '具体做什么、做到什么标准' },
      { key: 'owner', label: '责任人', type: 'text', hint: '必须具名（不能写「团队」）' },
      { key: 'resubmitAt', label: '再提交时间', type: 'datetime-local', hint: '必须晚于当前时间' }
    ];
    return ui.card({
      tone: 'red', title: '退回整改 · 五要素',
      hint: rec.id + ' · ' + rec.at + (rec.auto ? ' · 系统自动退回' : ''),
      body: `<div class="wf-ret" data-wf-ret>
        ${fields.map((f) => ui.field({
        label: U.esc(f.label), required: true, help: U.esc(f.hint), helpKind: 'warn',
        input: f.type === 'textarea'
          ? ui.textarea({ act: 'wf-ret', data: `data-field="${f.key}"`, rows: 2, value: payload[f.key], placeholder: f.hint })
          : ui.input({ act: 'wf-ret', data: `data-field="${f.key}"`, type: f.type, value: payload[f.key], placeholder: f.type === 'datetime-local' ? '' : f.hint, min: f.type === 'datetime-local' ? localDT(Date.now() + 3600000) : null })
      })).join('')}
        <div class="wf-ret-check" data-wf-retcheck>${retChecklistHtml(payload)}</div>
        ${ui.btnRow([
        ui.btn({ label: '关闭退回并重新提交复核', act: 'wf-ret-submit', cls: 'primary', block: true }),
        ui.btn({ label: '仅保存草稿（不关闭）', act: 'wf-ret-save', cls: 'ghost' })
      ])}
        <div class="wf-sub">关闭退回会写入 <code>workflow.return.close</code> 审计；缺项提交会被拒绝并写 <code>workflow.return.reject</code>。</div>
      </div>`,
      foot: `规则：P-WF-02 退回必须留下「触发指标 / 证据缺口 / 整改动作 / 责任人 / 再提交时间」；缺任一项不得关闭退回。`
    });
  }

  /* --------------------------------------------------- 不可绕过的证据 */
  const EVID_ACTIONS = ['gate.reject', 'workflow.return', 'workflow.return.reject', 'workflow.return.close', 'workflow.overdue', 'workflow.advance', 'workflow.review'];
  function detailText(d) {
    if (!d) return '';
    if (d.kind === 'skip') return '申请跳过被拒：' + (d.reason || '');
    if (d.kind === 'force') return '强制推进被拒：' + (d.reason || '');
    if (d.kind === 'advance') return '推进被拒：' + ((d.reasons || [])[0] || '');
    if (d.kind === 'review.pass') return '复核通过被拒：' + ((d.reasons || [])[0] || '');
    if (d.missing && d.missing.length) return '退回缺项：' + d.missing.join('、');
    if (d.owner) return '责任人 ' + d.owner + ' · 再提交 ' + (d.resubmitAt || '—');
    return '';
  }
  function evidenceCard(state) {
    const ledger = state.ledger || [];
    const reject = IPM.ledger.countAction(state, 'gate.reject');
    const returns = IPM.ledger.countAction(state, 'workflow.return');
    const closes = IPM.ledger.countAction(state, 'workflow.return.close');
    const recent = ledger.filter((e) => EVID_ACTIONS.indexOf(e.action) >= 0).slice(-6).reverse();
    const verify = IPM.ledger.verifyAudit(state);
    return ui.card({
      title: '流程不可绕过的证据',
      hint: 'LEDGER · SHA-256 CHAIN',
      body: `<div class="wf-ev">
        <div class="wf-ev-kpis">
          <div class="wf-ev-k"><b>${reject}</b><span>gate.reject 拒绝记录</span></div>
          <div class="wf-ev-k"><b>${returns}</b><span>workflow.return 退回</span></div>
          <div class="wf-ev-k"><b>${closes}</b><span>退回关闭</span></div>
          <div class="wf-ev-k"><b>${verify.ok ? '✓' : '✗'}</b><span>审计链 ${verify.count} 条${verify.ok ? '' : '（断裂 seq=' + verify.brokenAt + '）'}</span></div>
        </div>
        <div class="wf-ev-list">${recent.length ? recent.map((e) => `
          <div class="wf-ev-item">
            <span class="wf-ev-seq">#${e.seq}</span>
            <div class="wf-ev-main"><div class="wf-ev-act">${U.esc(e.action)} <code>${U.esc(e.target)}</code></div>
              <div class="wf-ev-sub">${U.esc(detailText(e.detail)) || '—'}</div></div>
            <span class="wf-ev-ts">${U.esc(e.ts)}</span>
          </div>`).join('') : ui.empty('还没有拒绝/退回记录', '本周通过门槛后推进，或点「申请跳过」现场生成一条')}
        </div>
        <div class="wf-sub">最近一条：${recent.length ? U.esc(recent[0].ts) + ' · ' + U.esc(recent[0].action) : '—'}｜口径 ${U.esc(W.FORMULA)}｜链头 ${U.esc(IPM.hash.short(verify.head || ''))}</div>
      </div>`,
      foot: '红线：不满足条件时推进按钮必须失效，并写入 ledger 的 gate.reject / workflow.return；不允许「强制通过」。'
    });
  }

  /* --------------------------------------------------------------- 渲染 */
  function render(state) {
    const wf = state.workflow || {};
    const m = IPM.engine.metrics.fourMetrics(state);
    const cp = W.checkpoint(state, m);
    const metas = W.weekMeta(state);
    const cur = cp.week;
    const rec = W.openReturn(state);
    const notStarted = (wf.status || 'not-started') === 'not-started';
    const done = wf.status === 'done';

    const head = ui.head({
      eyebrow: '孵化与流程 · ' + W.FORMULA,
      title: '六周流程 <em>Engine</em>',
      sub: '每周一道门：复核窗口到期未复核会自动退回；未过门槛的「通过」与「跳过」都会被 engine 拒绝并写入哈希链。',
      tags: [
        ui.chip('当前 <b>' + U.esc(done ? '已完成' : '第 ' + cur.index + ' 周 · ' + cur.name) + '</b>'),
        ui.chip('状态 <b>' + U.esc(cp.statusLabel) + '</b>', cp.status === 'returned' ? 'red' : cp.status === 'active' ? 'blue' : ''),
        ui.chip('门槛 <b>' + cp.passed + ' / ' + cp.total + '</b>', cp.ok ? 'green' : 'amber'),
        ui.chip('截止 <b>' + U.esc(cur.due || '—') + '</b>', cur.overdue ? 'red' : '')
      ]
    });

    const kpis = ui.card({
      body: `<div class="grid3">
        ${ui.kpi({ label: 'CURRENT WEEK', value: done ? '6/6' : cur.index + '/6', sub: cur.name })}
        ${ui.kpi({ label: 'REVIEW WINDOW', value: dueText(cur), tone: cur.overdue ? 'red' : 'blue', sub: '截止 ' + (cur.due || '—') })}
        ${ui.kpi({ label: 'THRESHOLD', value: cp.passed + '/' + cp.total, tone: cp.ok ? 'green' : 'red', sub: cp.ok ? '全部达标，可提交复核' : '未达标 ' + cp.blockers.length + ' 项' })}
      </div>`
    });

    const startCard = notStarted ? ui.card({
      tone: 'blue', title: '启动六周流程', body: `<p class="lede">开始后第 1 周（真材料盘点）的复核窗口立即计时，窗口到期未复核将按 P-WF-01 自动退回。</p>`,
      foot: ui.btn({ label: '启动流程（第 1 周计时开始）', act: 'wf-start', cls: 'primary', block: true })
    }) : '';

    const curCard = ui.card({
      tone: cp.ok ? 'green' : (cp.returned ? 'red' : 'amber'),
      title: '第 ' + cur.index + ' 周 · ' + U.esc(cur.name) + ' · 门槛检查清单',
      hint: 'WF-1.0 · MTR-1.0',
      body: `${checkList(cp)}
        ${cp.reasons.length ? `<div class="wf-reasons">${cp.reasons.map((r) => ui.hint('阻断', U.esc(r), 'err')).join('')}</div>` : ui.hint('可提交', '本周门槛全部达标，可以提交复核进入下一周。', 'ok')}
        <label class="field mt3"><span class="label">复核结论（写入 gateLog 与审计链）</span>
          ${ui.textarea({ act: 'wf-note', rows: 2, value: draft.note, placeholder: '例如：真材料凭证 6 笔已核，回访 3 份均分 4.33；W3 通过。' })}
        </label>
        <div class="wf-actions">
          ${ui.btn({ label: '提交复核 · 通过', act: 'wf-review-pass', cls: 'primary', block: true })}
          ${ui.btn({ label: '复核不通过 · 退回整改', act: 'wf-review-fail', cls: 'danger', block: true })}
          ${ui.btn({ label: '申请跳过本周（会被拒绝并留痕）', act: 'wf-skip', cls: 'ghost', block: true })}
        </div>
        <div class="wf-sub">未过门槛时点「通过」：engine 会拒绝、状态不变，并写入 <code>gate.reject</code>；点「申请跳过」同样 100% 失败并留痕。</div>
      `,
      foot: done ? '六周流程已完成（状态 done）。' : '复核通过 → 当前周置 done，进入下一周；复核不通过 → 生成退回记录（P-WF-02）。'
    });

    const doneCard = done ? ui.card({
      tone: 'green', title: '六周流程已完成', body: ui.hint('归档', '六周全部通过。流程仍保留全部 gateLog 与审计链，可在页脚查看。', 'ok')
    }) : '';

    return `<div class="view wf-view">
      ${head}
      ${startCard}
      ${kpis}
      ${ui.card({ title: '六周时间线', hint: '6 WEEKS · REVIEW WINDOWS', flush: true, body: timeline(metas) })}
      ${doneCard}
      ${notStarted ? '' : curCard}
      ${rec ? returnPanel(state, rec) : ''}
      ${evidenceCard(state)}
      <div class="wf-foot-note">${ui.hint('口径', '本周门槛指标全部来自 <code>IPM.engine.metrics.fourMetrics()</code>；流程判定来自 <code>IPM.engine.workflow</code>（' + U.esc(W.FORMULA) + '）。视图不重算任何数字。', 'ok')}</div>
    </div>`;
  }

  /* --------------------------------------------------------------- 动作 */
  function readNote(scope) {
    if (draft.note) return draft.note;
    try {
      const ta = scope && scope.closest ? scope.closest('.view') : null;
      const el = ta && ta.querySelector ? ta.querySelector('[data-act="wf-note"]') : null;
      return el && el.value ? el.value : '';
    } catch (e) { return ''; }
  }

  function readRet(scope) {
    const merged = {};
    W.RETURN_FIELDS.forEach((f) => { merged[f.key] = draft.ret[f.key] != null ? draft.ret[f.key] : ''; });
    try {
      const view = scope && scope.closest ? scope.closest('.view') : null;
      if (view && view.querySelectorAll) {
        view.querySelectorAll('[data-field]').forEach((el) => { if (el.value != null) merged[el.getAttribute('data-field')] = el.value; });
      }
    } catch (e) { /* 忽略：Node 下无 DOM */ }
    return merged;
  }

  function syncRetChecklist(scope, payload) {
    try {
      const view = scope && scope.closest ? scope.closest('.view') : null;
      const box = view && view.querySelector ? view.querySelector('[data-wf-retcheck]') : null;
      if (box) box.innerHTML = retChecklistHtml(payload);
    } catch (e) { /* 忽略 */ }
  }

  function mount(el, state) {
    /* P-WF-01：进入页面即扫描复核窗口；dryRun 先判定，避免无意义重渲染 */
    let pre = null;
    try { pre = W.overdueScan(state, { dryRun: true }); } catch (e) { pre = null; }
    if (pre && pre.overdue) {
      IPM.store.patch((s) => {
        const r = W.overdueScan(s);
        if (r.overdue) {
          ui.toast('复核窗口到期：第 ' + r.week + ' 周已按 P-WF-01 自动退回，请补齐五要素', 'err');
        }
        return r;
      });
    }
  }

  IPM.registerView({
    id: 'workflow',
    title: '六周流程',
    short: '流程',
    icon: '流',
    group: 'more',
    moreGroup: '孵化与流程',
    render,
    mount,
    actions: {
      'wf-start'(el, ctx) {
        const res = ctx.patch((s) => W.start(s));
        if (res.ok) ctx.toast('流程已启动：第 1 周「真材料盘点」计时开始（' + res.week.due + ' 截止）', 'ok');
        else ctx.toast(res.reasons[0] || '启动失败', 'err');
      },
      'wf-note'(el) {
        draft.note = el && el.value != null ? el.value : '';
        return { render: false };
      },
      'wf-skip'(el, ctx) {
        const reason = readNote(el) || '用户点击「申请跳过」';
        const res = ctx.patch((s) => W.requestSkip(s, reason));
        ctx.toast(res.reasons[0], 'err');
      },
      'wf-review-pass'(el, ctx) {
        const note = readNote(el);
        draft.note = '';
        const res = ctx.patch((s) => W.review(s, { week: (s.workflow || {}).currentWeek, ok: true, note }));
        if (res.ok && res.to === 'done') ctx.toast('复核通过：第 ' + res.from + ' 周已完成，六周流程全部完成（已写 workflow.advance）', 'ok');
        else if (res.ok) ctx.toast('复核通过：第 ' + res.from + ' 周已完成，进入 ' + res.to + '（已写 workflow.advance）', 'ok');
        else if (res.returned) ctx.toast(res.reasons[0], 'err');
        else ctx.toast('复核通过被拒（未过门槛，已写 gate.reject #' + (res.ledgerSeq == null ? '?' : res.ledgerSeq) + '）：' + res.reasons[0], 'err');
      },
      'wf-review-fail'(el, ctx) {
        const note = readNote(el) || '复核人判定本周不可通过';
        draft.note = '';
        const res = ctx.patch((s) => W.review(s, { week: (s.workflow || {}).currentWeek, ok: false, note }));
        if (res.ok) ctx.toast('复核已记录', 'ok');
        else {
          const tip = res.missing && res.missing.length ? '；退回记录尚缺 ' + res.missing.join('、') + '（P-WF-02 不得关闭）' : '';
          ctx.toast('已退回第 ' + res.record.week + ' 周（' + res.record.id + '）' + tip, 'err');
        }
      },
      'wf-ret'(el) {
        const field = el && el.getAttribute ? el.getAttribute('data-field') : '';
        if (field) draft.ret[field] = el.value != null ? el.value : '';
        syncRetChecklist(el, readRet(el));
        return { render: false };
      },
      'wf-ret-save'(el, ctx) {
        const payload = readRet(el);
        W.RETURN_FIELDS.forEach((f) => { draft.ret[f.key] = payload[f.key]; });
        ctx.toast('草稿已暂存（未关闭退回，不会写入审计）', 'ok');
        return { render: false };
      },
      'wf-ret-submit'(el, ctx) {
        const payload = readRet(el);
        const res = ctx.patch((s) => W.closeReturn(s, payload));
        if (res.ok) {
          draft.ret = {};
          ctx.toast('退回已关闭：五要素齐全，状态回到进行中（已写 workflow.return.close #' + res.ledgerSeq + '）'
            + (res.windowExtendedTo ? '；复核窗口已顺延至 ' + res.windowExtendedTo : ''), 'ok');
        } else {
          ctx.toast(res.reasons[0], 'err');
        }
      }
    },
    changes: {
      /* datetime-local / 浏览器自动填充走 change 事件，同样缓存草稿并刷新五要素清单 */
      'wf-ret'(el) {
        const field = el && el.getAttribute ? el.getAttribute('data-field') : '';
        if (field) draft.ret[field] = el.value != null ? el.value : '';
        syncRetChecklist(el, readRet(el));
        return { render: false };
      },
      'wf-note'(el) {
        draft.note = el && el.value != null ? el.value : '';
        return { render: false };
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
