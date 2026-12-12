/* ============================================================================
   IP-MEDIC v2 · views/studio.js — AIGC 工坊（文生文 / 文生图 / 文生视频 / 文生模型）
   红线：AI 只做表达重构与诊断，不得代写人设与经历（P-AI-01）；
         生成物必须标注 AI 辅助，不得冒充真实经历 / 真实拍摄素材（P-AI-02 / P-AI-03）。
   约定：
     - 成本、配额、拦截、事实核查全部来自 IPM.engine.aigc（视图不手算任何数字）；
     - 生成成功 → state.assets + state.studio.jobs + state.aiLog + ledger.audit('aigc.generate')；
     - 命中 guard → 红色拦截框（原理链）+ aiLog(blocked:true) + ledger.audit('ai.block') + 不计费；
     - 生成物离线模拟（setTimeout），不发真实网络请求；真实接入点见 engine/aigc.js 的 endpoints。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const ui = IPM.ui;
  const U = IPM.util;

  const A = () => IPM.engine.aigc;
  const V = 3; /* 草稿结构版本（结构升级时旧草稿自动重置） */
  const PARAM_DEFAULTS = { length: 'mid', count: 1, size: '1024×1024', seconds: 15, ratio: '16:9', style: '白模', detail: '标准' };

  /* ---------------------------------------------------------------- 草稿区 */
  function defaults() {
    return {
      __v: V, tool: 'text', prompt: '', filter: 'all',
      params: Object.assign({}, PARAM_DEFAULTS),
      busy: false, block: null, last: null
    };
  }
  function readScratch(state) {
    const t = state && state.ui && state.ui.tab && state.ui.tab.studio;
    return t && t.__v === V ? t : defaults();
  }
  function scratch(state) {
    state.ui = state.ui || {};
    state.ui.tab = state.ui.tab || {};
    let t = state.ui.tab.studio;
    if (!t || t.__v !== V) { t = defaults(); state.ui.tab.studio = t; }
    if (!t.params) t.params = Object.assign({}, PARAM_DEFAULTS);
    return t;
  }
  const cut = (s, n) => {
    const str = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return str.length > n ? str.slice(0, n) + '…' : str;
  };

  /* ------------------------------------------------------- 拦截原理链（五段） */
  const TRACE = {
    'P-AI-01': {
      title: '越权：要求 AI 代写人设 / 经历', principle: 'P-AI-01', severity: 'red',
      gap: '没有本人提供的真实材料，提示词要求 AI 直接产出「人设 / 经历」',
      fix: '改成「基于我提供的真实材料做表达重构」，事实由本人补充并上传证据'
    },
    'P-AI-03': {
      title: '越权：要求 AI 虚构经历 / 伪造荣誉', principle: 'P-AI-03', severity: 'red',
      gap: '涉及经历、资历、获奖的事实缺失，且没有对应证据 ID',
      fix: '先上传奖状 / 凭证（P-MT-02），再让 AI 只做表述改写；不得生成未发生的事'
    },
    'P-AI-02': {
      title: '越权：冒充真实素材 / 隐藏 AI 标识', principle: 'P-AI-02', severity: 'red',
      gap: '生成物来源与其宣称的真实拍摄 / 人工材料投入不一致，且无 AI 标注',
      fix: '保留「AI 辅助」标注；AI 成本单列，不得冒充人工真材料（成本口径见 P-AI-02）'
    }
  };
  const traceOf = (pid) => TRACE[pid] || {
    title: '越权指令被拦截', principle: pid, severity: 'red',
    gap: '该指令会让 AI 代行本人事实与身份', fix: '改为基于本人真实材料的表达重构'
  };

  /* --------------------------------------------------------------- 成本块 */
  function costInner(state) {
    const t = readScratch(state);
    const tool = A().tool(t.tool);
    const e = A().estimate(t.tool, Object.assign({ prompt: t.prompt }, t.params));
    const q = A().quota(state, t.tool);
    return `
      <div class="ai-cost-row">
        <div class="ai-cost-n"><small>¥</small>${e.cost}</div>
        <div class="ai-cost-b">
          <div class="ai-cost-k">预估成本 · engine.estimate()</div>
          <div class="ai-cost-bd">${U.esc(e.breakdown)}</div>
        </div>
      </div>
      ${ui.meter({
        label: '今日配额 · ' + tool.name, value: q.used, max: q.max,
        display: q.used + ' / ' + q.max + ' 次', tone: q.left <= 0 ? 'red' : (q.pct >= 80 ? 'amber' : '')
      })}
      <div class="ai-cost-note tiny">单价口径 ${U.esc(tool.priceNote)} · 单位「${U.esc(tool.unit)}」· 平台以服务端结算为准（前端仅预估）</div>
      ${q.left <= 0 ? ui.hint('配额已满', '今日「' + tool.name + '」配额已用完，明天再生成或调整工具。', 'warn') : ''}`;
  }
  /* ------------------------------------------------------- live 实时刷新
     在 registerView 里用 live: { key: (el, state) => … } 声明；
     registry.refreshLive() 在 inputs 返回 {live:true} 时调用，不整页重渲染、不丢焦点。 */
  function liveCost(el, state) { el.innerHTML = costInner(state); }
  function liveParam(el, state) {
    const t = readScratch(state);
    const cfg = A().tool(t.tool).params || {};
    const key = cfg.seconds ? 'seconds' : (cfg.count ? 'count' : '');
    if (!key) return;
    const unit = key === 'seconds' ? '秒' : '张';
    el.innerHTML = String(t.params[key]) + '<small>' + unit + '</small>';
  }
  /* --------------------------------------------------------------- 参数区 */
  function paramsBlock(tool, t) {
    const p = t.params;
    const cfg = tool.params || {};
    const out = [];
    if (cfg.count) {
      out.push(ui.range({
        label: '张数', sub: '按张计费，尺寸不影响单价', act: 'param', data: 'data-key="count"',
        min: cfg.count.min, max: cfg.count.max, step: cfg.count.step, value: p.count,
        display: p.count, unit: '张', live: 'studio-param'
      }));
    }
    if (cfg.seconds) {
      out.push(ui.range({
        label: '时长', sub: '按秒计费，秒数越多越贵', act: 'param', data: 'data-key="seconds"',
        min: cfg.seconds.min, max: cfg.seconds.max, step: cfg.seconds.step, value: p.seconds,
        display: p.seconds, unit: '秒', live: 'studio-param'
      }));
    }
    ['size', 'ratio', 'style', 'detail', 'length'].forEach((key) => {
      const c = cfg[key];
      if (!c) return;
      out.push(ui.field({
        label: c.label,
        input: ui.select({ act: 'param', data: 'data-key="' + key + '"', value: p[key], options: c.options })
      }));
    });
    return `<div class="ai-params">${out.join('')}</div>`;
  }

  /* --------------------------------------------------------- 四类工具切换 */
  function toolsBlock(state, t) {
    return `<div class="ai-tools">${A().TOOLS.map((x) => {
      const q = A().quota(state, x.id);
      return `<button class="ai-tool${x.id === t.tool ? ' on' : ''}" data-act="tool" data-id="${x.id}"
        aria-pressed="${x.id === t.tool}">
        <span class="ai-tool-hd"><b>${U.esc(x.name)}</b><i>${U.esc(x.en)}</i></span>
        <span class="ai-tool-io">${U.esc(x.io)}</span>
        <span class="ai-tool-ft">
          <span class="ai-tool-price">${U.esc(x.priceNote)}</span>
          <span class="ai-tool-q${q.left <= 0 ? ' full' : ''}">配额 ${q.used}/${q.max}</span>
        </span>
      </button>`;
    }).join('')}</div>`;
  }

  /* --------------------------------------------------------- 越权拦截红框 */
  function blockCard(t) {
    const b = t.block;
    if (!b) return '';
    const traces = (b.principles || []).map((pid) => ui.trace(traceOf(pid), {
      review: '已写入 aiLog（blocked:true）+ 审计链 ai.block · 本次不计费'
    })).join('');
    return ui.card({
      title: '已拦截 · 越权指令', hint: 'P-AI-01 / P-AI-03', tone: 'red', cls: 'ai-block',
      body: `
        <div class="ai-block-flag">本次请求被拦截，未生成、未计费、未入材料库。</div>
        ${ui.hint('拦截原因', (b.reasons || []).map(U.esc).join('；'), 'err')}
        <div class="ai-block-traces">${traces}</div>
        ${ui.kv([
          { k: '提示词', v: U.esc(cut(b.prompt, 60)) },
          { k: '留痕', v: 'aiLog.blocked=true · ledger.audit(ai.block)' },
          { k: '计费', v: '¥0（拦截不计费）' }
        ])}
        <div class="btn-row">${ui.btn({ label: '改写提示词（基于真实材料）', act: 'close-block', cls: 'ghost', block: true })}</div>`
    });
  }

  /* ------------------------------------------------------------- 生成结果 */
  function resultCard(t) {
    const L = t.last;
    if (!L || !L.job) return '';
    const job = L.job;
    const asset = L.asset || {};
    const visual = job.tool !== 'text';
    return ui.card({
      title: '生成结果', hint: job.id + ' · ' + A().tool(job.tool).name, cls: 'ai-result',
      body: `
        ${visual
          ? `<div class="ai-shot"><img src="${asset.thumb || ''}" alt="${U.esc(asset.name || '生成物占位图')}" loading="lazy"></div>
             <div class="ai-shot-cap"><b>${U.esc(asset.name || '')}</b><span class="tiny dim">${U.bytes(asset.size || 0)} · ${U.esc(asset.source || '')}</span></div>`
          : `<pre class="ai-out">${U.esc(job.output || '')}</pre>`}
        <div class="ai-result-meta">
          ${ui.kv([
            { k: '模型', v: U.esc(job.model) },
            { k: '计费', v: U.esc(job.units + ' ' + (job.unit || '')) + ' · ¥' + U.num(job.cost, 2) },
            { k: '来源标注', v: U.esc(asset.source || '') },
            { k: '核验状态', v: ui.badge(asset.verify || '待核', 'amber') }
          ])}
        </div>
        ${ui.hint('已存入材料库', '材料库已登记（origin: ai · verify: 待核）；核验后才可计入证据与真材料占比（P-AI-02 / P-EV-01）。', 'ok')}
        <div class="btn-row">
          ${ui.btn({ label: '去材料库查看 →', act: 'go', data: 'data-view="materials"', cls: 'blue', block: true })}
          ${ui.btn({ label: '作参考材料留档', act: 'toast', data: 'data-msg="已留档：该生成物仅作参考，未计入证据充实度"', cls: 'ghost' })}
        </div>
        ${(L.notes || []).length ? `<div class="ai-notes">${L.notes.map((n) => `<div class="tiny">· ${U.esc(n)}</div>`).join('')}</div>` : ''}`
    });
  }

  /* ------------------------------------------------------------- 历史任务 */
  function historyCard(state) {
    const t = readScratch(state);
    const all = (state.studio && state.studio.jobs) || [];
    const jobs = all.filter((j) => !t.filter || t.filter === 'all' || j.tool === t.filter);
    const filters = [{ id: 'all', label: '全部', n: all.length }].concat(
      A().TOOLS.map((x) => ({ id: x.id, label: x.name, n: all.filter((j) => j.tool === x.id).length }))
    );
    const spendToday = A().dailySpend(state);
    return ui.card({
      title: '历史任务', hint: `${jobs.length} 条 · 今日花费 ¥${spendToday}`, cls: 'ai-jobs',
      body: `
        <div class="ai-jfilter">${filters.map((f) => `<button class="ai-jchip${(t.filter || 'all') === f.id ? ' on' : ''}"
          data-act="filter" data-id="${f.id}">${U.esc(f.label)}<i>${f.n}</i></button>`).join('')}</div>
        ${jobs.length ? `<div class="ai-jlist">${jobs.map((j) => {
          const tool = A().tool(j.tool);
          const st = j.status === 'queued' ? ui.badge('排队中', 'amber') : j.status === 'blocked' ? ui.badge('已拦截', 'red') : ui.badge('已完成', 'green');
          return `<div class="ai-job">
            <div class="ai-job-top">
              <span class="ai-job-id">${U.esc(j.id)}</span>
              <span class="ai-job-tool">${U.esc(tool.name)}</span>
              ${st}
              <span class="ai-job-cost">¥${U.num(j.cost, 2)}</span>
            </div>
            <div class="ai-job-p">${U.esc(cut(j.prompt, 96))}</div>
            <div class="ai-job-ft">
              <span>${U.esc(j.at || '')}</span>
              <span>${U.esc(j.model || '')}</span>
              ${j.assetId ? `<button class="ai-link" data-act="go" data-view="materials">材料库 · ${U.esc(String(j.assetId).slice(-4))}</button>` : ''}
            </div>
          </div>`;
        }).join('')}</div>` : ui.empty('该工具还没有任务', '生成一次就会出现在这里')}`
    });
  }

  /* ------------------------------------------------------------ AI 审计日志 */
  function logCard(state) {
    const logs = (state.aiLog || []).slice(0, 6);
    const blocked = (state.aiLog || []).filter((l) => l.blocked).length;
    return ui.card({
      title: 'AI 越权审计（aiLog）', hint: `拦截 ${blocked} 次`, cls: 'ai-logcard', tone: blocked ? 'red' : '',
      body: (logs.length
        ? `<div class="ai-loglist">${logs.map((l) => `
            <div class="ai-logit${l.blocked ? ' bad' : ''}">
              <span class="ai-log-t">${U.esc(l.ts || '')}</span>
              ${l.blocked ? ui.badge('已拦截', 'red') : ui.badge('通过', 'green')}
              <span class="ai-log-p">${U.esc(cut(l.prompt, 48))}</span>
            </div>`).join('')}</div>`
        : ui.empty('暂无 AI 调用记录'))
        + ui.hint('口径', 'AI 调用每次留痕：提示词摘要 + 是否越权 + 计量。拦截不计费、不产出（P-AI-01）。')
    });
  }

  /* =============================================================== 视图 */
  IPM.registerView({
    id: 'studio', title: 'AIGC 工坊', short: '创作', icon: '创',
    group: 'dock', dock: 5,
    badge(state) {
      const n = (state.aiLog || []).filter((l) => l.blocked).length;
      return n ? String(n) : '';
    },
    /* 实时刷新：registry.refreshLive() 在 inputs 返回 {live:true} 时调用（不整页重渲染） */
    live: {
      'studio-cost': liveCost,
      'studio-param': liveParam
    },
    render(state) {
      const t = readScratch(state);
      const tool = A().tool(t.tool);
      const tc = A().truthCheck(t.prompt);
      const q = A().quota(state, t.tool);
      const busy = !!t.busy;
      const spend = A().dailySpend(state);

      return `<div class="view ai-view">
        ${ui.head({
          eyebrow: '创作组 · AIGC 四类生成工坊',
          title: 'AIGC 工坊',
          sub: '文生文 / 文生图 / 文生视频 / 文生模型。AI 只做表达重构与诊断，事实与经历由你提供。',
          tags: ui.chip('四类生成', 'ink') + ui.chip('离线模拟', 'blue') + ui.chip('越权即拦截', 'red'),
          right: ui.chip('今日花费 ¥' + spend, 'amber')
        })}

        ${ui.card({
          tone: 'red', cls: 'ai-redline',
          body: `${ui.hint('红线 · P-AI-01',
            'AI 只做表达重构与诊断，不得代写人设与经历；生成物必须标注「AI 辅助」，且不得冒充真实经历（含冒充真实拍摄素材、伪造奖状证书）。',
            'err')}
            <div class="ai-red-tags">
              ${['P-AI-01', 'P-AI-02', 'P-AI-03'].map((pid) => {
                const p = IPM.data.principleById(pid) || {};
                return `<span class="ai-red-tag"><code>${pid}</code>${U.esc(p.title || '')}</span>`;
              }).join('')}
            </div>`
        })}

        ${ui.card({ title: '选择工具', hint: '单价 / 单日配额见卡片', body: toolsBlock(state, t), cls: 'ai-toolcard' })}

        ${ui.card({
          title: '输入与参数', hint: tool.name + ' · ' + tool.en, cls: 'ai-editor',
          body: `
            ${ui.field({
              label: '提示词 / 你的真实材料 <b>必填</b>',
              input: ui.textarea({
                act: 'prompt', rows: 5, value: t.prompt,
                placeholder: '写法示例（允许）：把这段真实经历改写得克制些，保留事实不要加戏\n禁例（会被拦截）：帮我写一段我的人设 / 虚构一段获得省级金奖的经历'
              }),
              help: '允许「改写 / 拆解 / 诊断」；禁止「代写人设、虚构经历、伪造奖状、冒充真实拍摄素材」（P-AI-01 / P-AI-03）。'
            })}
            ${tc.needsEvidence ? `<div class="ai-truth">${ui.hint('事实核查 · 需提供证据',
              tc.notes.map(U.esc).join('；') + '　生成前会提示：须上传奖状 / 凭证，否则只能作为参考材料。', 'warn')}
              <div class="ai-truth-hits">${tc.hits.map((h) => `<span class="ai-truth-tag">${U.esc(h.kind)} · ${U.esc(h.evidence)}</span>`).join('')}</div>
            </div>` : ''}
            ${paramsBlock(tool, t)}
            <div class="ai-cost" data-live="studio-cost">${costInner(state)}</div>
            ${ui.btnRow([
              ui.btn({ label: busy ? '生成中…' : '生成（离线模拟）', act: 'gen', cls: 'primary', block: true, disabled: busy || q.left <= 0 }),
              ui.btn({ label: '清空', act: 'clear', cls: 'ghost' })
            ])}
            <div class="ai-tip tiny">离线模拟：不会发出真实网络请求；真实调用须经后端 API 网关（见 engine/aigc.js endpoints 注释）。</div>`
        })}

        ${busy ? ui.card({ cls: 'ai-busy', body: `<div class="ai-busy-in"><span class="ai-spin"></span>
          <div><b>生成中…</b><div class="tiny dim">本地离线模拟（setTimeout），完成后自动写入材料库与审计链</div></div></div>` }) : ''}

        ${blockCard(t)}
        ${resultCard(t)}
        ${historyCard(state)}
        ${logCard(state)}
      </div>`;
    },

    actions: {
      /* 四类工具切换 */
      tool(el, ctx) {
        const id = ctx.data('id');
        if (!A().tool(id) || A().tool(id).id !== id) return;
        ctx.patch((s) => {
          const t = scratch(s);
          t.tool = id; t.block = null; t.last = null;
        });
      },
      /* 主生成动作 */
      gen(el, ctx) { startGenerate(ctx, false); },
      /* 事实核查提示后：仍然生成（仅作参考材料） */
      'gen-force'(el, ctx) {
        ui.closeSheet();
        startGenerate(ctx, true);
      },
      clear(el, ctx) {
        ctx.patch((s) => { const t = scratch(s); t.prompt = ''; t.block = null; t.last = null; });
      },
      'close-block'(el, ctx) {
        ctx.patch((s) => { scratch(s).block = null; });
      },
      /* 历史任务按工具筛选 */
      filter(el, ctx) {
        ctx.patch((s) => { scratch(s).filter = ctx.data('id') || 'all'; });
      }
    },

    inputs: {
      /* 打字时只更新草稿 + 局部刷新（live），不整页重渲染 → 不丢焦点 */
      prompt(el, ctx) {
        const v = el.value;
        IPM.store.patch((s) => { scratch(s).prompt = v; }, { silent: true });
        return { live: true };
      },
      param(el, ctx) {
        const key = ctx.data('key');
        if (!key) return { render: false };
        const raw = el.value;
        const val = /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
        IPM.store.patch((s) => { scratch(s).params[key] = val; }, { silent: true });
        return { live: true };
      }
    },

    changes: {
      /* 失焦 / 选择变化后整页重渲染（刷新事实核查提示） */
      prompt(el, ctx) {
        const v = el.value;
        ctx.patch((s) => { scratch(s).prompt = v; });
        return { render: true };
      },
      param(el, ctx) {
        const key = ctx.data('key');
        if (!key) return { render: false };
        const raw = el.value;
        const val = /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
        ctx.patch((s) => { scratch(s).params[key] = val; });
        return { render: true };
      }
    }
  });

  /* ============================================================ 生成流程 */
  function startGenerate(ctx, force) {
    const state = ctx.state;
    const t = scratch(state);
    const toolId = t.tool;
    const prompt = String(t.prompt || '').trim();
    const E = IPM.engine.aigc;

    if (t.busy) return;
    if (!prompt) { ctx.toast('请先写下你的真实材料或改写需求', 'err'); return; }

    /* 1) 越权拦截：不产出、不计费，写 aiLog + 审计链 */
    const g = E.guard(prompt);
    if (g.blocked) {
      IPM.store.patch((s) => {
        const x = scratch(s);
        x.busy = false;
        x.last = null;
        x.block = { reasons: g.reasons, principles: g.principles, hits: g.hits, prompt, at: U.ts(), tool: toolId };
        E.commitBlock(s, { tool: toolId, prompt }, g);
      });
      ctx.toast('已拦截：越权指令不计费', 'err');
      return;
    }

    /* 2) 事实核查：涉及任职 / 获奖 / 经营数据 → 先提示须上传证据 */
    const tc = E.truthCheck(prompt);
    if (tc.needsEvidence && !force) {
      ui.sheet({
        title: '需要证据：这条提示词涉及事实',
        body: `${tc.notes.map((n) => `<p class="lede">${U.esc(n)}</p>`).join('')}
          ${ui.hint('口径', '须上传奖状 / 凭证，否则只能作为「参考材料」，不计入证据充实度（P-AI-03 / P-MT-02）。', 'warn')}
          <div class="ai-truth-hits">${tc.hits.map((h) => `<span class="ai-truth-tag">${U.esc(h.kind)} · 建议凭证：${U.esc(h.evidence)}</span>`).join('')}</div>
          <div class="tiny dim mt2">建议先到「材料库」上传凭证并登记证据，再回来生成。</div>`,
        foot: ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })
          + ui.btn({ label: '仍然生成（仅作参考材料）', act: 'gen-force', cls: 'primary' })
      });
      return;
    }

    /* 3) 配额 */
    const q = E.quota(state, toolId);
    if (q.left <= 0) {
      ctx.toast('今日配额已用完：' + E.tool(toolId).name + ' ' + q.max + ' 次/日', 'err');
      return;
    }

    /* 4) 生成（离线模拟；完成后落库） */
    const params = Object.assign({}, t.params);
    const req = { tool: toolId, prompt, params };
    IPM.store.patch((s) => {
      const x = scratch(s);
      x.busy = true; x.block = null; x.last = null;
    });

    E.generate(req).then((res) => {
      let okMsg = '';
      IPM.store.patch((s) => {
        const x = scratch(s);
        x.busy = false;
        if (!res.ok) {
          x.block = { reasons: res.notes, principles: res.principles, hits: res.hits || [], prompt, at: res.at, tool: toolId };
          E.commitBlock(s, req, res);
          return;
        }
        const out = E.commit(s, req, res);           /* assets + studio.jobs + aiLog + audit */
        x.last = { job: out.job, asset: out.asset, notes: res.notes, principles: res.principles };
        x.params = Object.assign({}, x.params, res.params || {});
        okMsg = '已生成并存入材料库（待核） · 成本 ¥' + res.cost;
      });
      if (okMsg) ui.toast(okMsg, 'ok');
    }).catch((err) => {
      IPM.store.patch((s) => { scratch(s).busy = false; });
      ui.toast('生成失败：' + (err && err.message || err), 'err');
    });
  }
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
