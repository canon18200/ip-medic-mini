/* ============================================================================
   IP-MEDIC v2 · views/canvas.js — IPC 五层画布（材料 / 身份 / 能力 / 表达 / 商业）
   ----------------------------------------------------------------------------
   硬规则（P-CV-03）：六维中存在标红（status==='red'）的维度，其对应层**不得写入**；
   写入尝试被拦截，并给出五段追溯链（触发规则 → 原理 ID → 证据缺口 → 整改动作 → 复核记录）。
   冻结（P-CV-01 / P-CV-02）：仅当五层全部 ok（有文本 + ≥1 原理 + ≥1 已核证据）才可冻结；
   冻结写 cells 哈希 + ledger.audit({action:'canvas.freeze'}) + canvas.revisions；
   冻结后的修改必须「新建修订版本」，旧版本永久留痕。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  /* 层 → 六维映射（界面里必须写清，见 mappingCard） */
  const LAYERS = [
    {
      id: 'L1', no: '01', name: '材料层', en: 'MATERIAL',
      q: '我有什么可核的真材料？',
      dims: ['interest'],
      why: '兴趣（兴趣入口）决定该积累哪类真材料：作品 / 凭证 / 奖状。'
    },
    {
      id: 'L2', no: '02', name: '身份层', en: 'IDENTITY',
      q: '我是谁、边界在哪？',
      dims: ['persona'],
      why: '人格划定 IP 边界；反人设冲突即拦截（P-P4-01）。'
    },
    {
      id: 'L3', no: '03', name: '能力层', en: 'CAPABILITY',
      q: '我能稳定交付什么？',
      dims: ['ability'],
      why: '能力剖面决定可交付范围；高值维度缺证即标红（P-P3-01）。'
    },
    {
      id: 'L4', no: '04', name: '表达层', en: 'EXPRESSION',
      q: '我怎么被看见、被信任？',
      dims: ['visual'],
      why: '形象主张必须绑定场景录像与视觉样本（P-L5-01）。'
    },
    {
      id: 'L5', no: '05', name: '商业层', en: 'BUSINESS',
      q: '谁为什么付钱，能否持续？',
      dims: ['capital', 'potential'],
      why: '资源决定经营持续性（可干预水位）；目标是产品体 / 组织体的准入门槛（P-P6-01）。'
    }
  ];
  const LAYER_BY_ID = {};
  LAYERS.forEach((l) => { LAYER_BY_ID[l.id] = l; });
  const LAYER_NAME = (id) => (LAYER_BY_ID[id] ? LAYER_BY_ID[id].name : id);

  /* 视图内存态（不写 state） */
  let lastBlock = null;   /* {layer, at, kind} 最近一次被拦截的写入 */

  const emptyCell = () => ({ text: '', principles: [], evidenceIds: [], status: 'empty' });
  function cellOf(state, id) {
    const cells = (state.canvas && state.canvas.cells) || {};
    return cells[id] || emptyCell();
  }
  function dimAnalysis(state) {
    const six = IPM.engine.sixdim.analyzeAll(state);
    const byDim = {};
    six.dims.forEach((x) => { byDim[x.dim.id] = x; });
    return { six, byDim };
  }
  function gateOf(state, layer, byDim) {
    const parts = layer.dims.map((id) => byDim[id]).filter(Boolean);
    const reds = [], ambers = [];
    parts.forEach((p) => { (p.reds || []).forEach((r) => reds.push(r)); (p.ambers || []).forEach((a) => ambers.push(a)); });
    return { parts, reds, ambers, blocked: reds.length > 0 };
  }
  function bindOf(state, cell) {
    const text = String((cell && cell.text) || '').trim();
    const ps = (cell && cell.principles) || [];
    const ids = (cell && cell.evidenceIds) || [];
    const evs = ids.map((id) => IPM.ledger.evidenceById(state, id)).filter(Boolean);
    const ver = evs.filter((e) => e.status === '已核');
    const hasAny = !!text || ps.length > 0 || ids.length > 0;
    let status = 'empty';
    if (hasAny) status = (text && ps.length >= 1 && ver.length >= 1 && ver.length === ids.length) ? 'ok' : 'warn';
    return { status, text, ps, ids, evs, ver, missing: evs.length !== ids.length };
  }
  function cellsHash(state) {
    const cells = (state.canvas && state.canvas.cells) || {};
    const norm = {};
    LAYERS.forEach((l) => {
      const c = cells[l.id] || emptyCell();
      norm[l.id] = {
        text: String(c.text || ''),
        principles: (c.principles || []).slice().sort(),
        evidenceIds: (c.evidenceIds || []).slice().sort()
      };
    });
    return IPM.hash.sha256(U.canon(norm));
  }
  function freezeCheck(state, byDim) {
    const blocked = [], missing = [], ok = [];
    LAYERS.forEach((l) => {
      const g = gateOf(state, l, byDim);
      const b = bindOf(state, cellOf(state, l.id));
      if (g.blocked) { blocked.push(l.id); return; }
      if (b.status !== 'ok') { missing.push({ layer: l.id, status: b.status, text: b.text, ps: b.ps, ver: b.ver }); return; }
      ok.push(l.id);
    });
    return {
      ok: blocked.length === 0 && missing.length === 0,
      blocked, missing, ready: ok,
      frozen: !!(state.canvas && state.canvas.frozen)
    };
  }
  /* 写入闸门：返回拦截原因（null = 可写） */
  function writeGate(state, layerId, byDim, kind) {
    const layer = LAYER_BY_ID[layerId];
    if (!layer) return 'unknown-layer';
    if (state.canvas && state.canvas.frozen) return 'frozen';
    const g = gateOf(state, layer, byDim);
    if (g.blocked) return 'blocked';
    return null;
  }

  /* ---------------------------------------------------------------- 渲染 */
  function render(state, param) {
    const { byDim } = dimAnalysis(state);
    const canvas = state.canvas || { cells: {}, frozen: null, revisions: [] };
    const frozen = canvas.frozen;
    const check = freezeCheck(state, byDim);

    const head = ui.head({
      eyebrow: '检测 · IPC 五层画布',
      title: 'IPC 五层<em>画布</em>',
      sub: '画布回答五个问题：材料层（有什么可核的）→ 身份层（我是谁）→ 能力层（能交付什么）→ 表达层（怎么被看见）→ 商业层（谁付钱、能否持续）。'
        + '每格必须回指 <b>≥1 条原理</b> + <b>≥1 条已核证据</b>（P-CV-01）。',
      tags: [
        ui.chip(`五层就绪 ${check.ready.length}/5`, check.ready.length === 5 ? 'green' : 'amber'),
        check.blocked.length ? ui.chip(`${check.blocked.length} 层被标红锁定`, 'red') : ui.chip('无标红锁定', 'green'),
        frozen ? ui.chip(`已冻结 · v${frozen.rev || 1}`, 'amber') : ui.chip('未冻结', '')
      ].join('')
    });

    /* --- 冻结状态条 --- */
    const frozenStrip = frozen
      ? `<div class="cv-frozen">
          <div class="cf-main">
            <span class="cf-t">画布已冻结 · 修订 v${frozen.rev || 1}</span>
            <span class="cf-s">${U.esc(frozen.at || '')} · hash <code class="mono">${U.esc((frozen.hash || '').slice(0, 16))}…</code></span>
            <span class="cf-s dim">冻结后修改必须新建修订版本，旧版本写入 revisions 永久留痕（P-CV-02）。</span>
          </div>
          ${ui.btn({ label: '新建修订版本（解锁编辑）', act: 'cv-revise', cls: 'amber', block: true })}
        </div>`
      : '';

    /* --- 五层 --- */
    const layerCards = LAYERS.map((layer) => {
      const g = gateOf(state, layer, byDim);
      const cell = cellOf(state, layer.id);
      const b = bindOf(state, cell);
      const tone = g.blocked ? 'red' : b.status === 'ok' ? 'green' : b.status === 'warn' ? 'amber' : '';
      const gateChips = g.parts.map((p) => ui.chip(
        `${p.dim.name} · ${p.status === 'red' ? '标红' : p.status === 'amber' ? '黄码' : '通过'}`,
        p.status === 'red' ? 'red' : p.status === 'amber' ? 'amber' : 'green'
      )).join('');
      const bindChip = ui.chip(
        b.status === 'ok' ? '绑定完整' : b.status === 'warn' ? '绑定不完整' : '空',
        b.status === 'ok' ? 'green' : b.status === 'warn' ? 'amber' : ''
      );

      const readOnly = g.blocked || !!frozen;
      const textBlock = readOnly
        ? `<div class="cv-text-ro">${b.text ? U.esc(b.text) : '<span class="dim">（未填写）</span>'}</div>`
        : ui.textarea({
          act: 'cv-text', rows: 3, value: cell.text || '',
          data: `data-layer="${layer.id}"`,
          placeholder: `写清这一层要回答的问题：${layer.q}`
        });

      const pChips = b.ps.length
        ? b.ps.map((pid) => {
          const p = IPM.data.principleById(pid);
          return `<span class="chip blue cv-chip" title="${U.esc(p ? p.text : '')}"><code class="mono">${U.esc(pid)}</code> ${U.esc(p ? p.title : '未知原理')}</span>`;
        }).join('')
        : '<span class="chip red">无原理绑定</span>';

      const eChips = b.ids.length
        ? b.ids.map((id) => {
          const e = IPM.ledger.evidenceById(state, id);
          if (!e) return `<span class="ev-id pend">${U.esc(id)} 未找到</span>`;
          return `<div class="cv-evline"><span class="ev-id ${e.status === '已核' ? 'ok' : 'pend'}">${U.esc(e.id)}</span><span class="tiny dim">${U.esc(e.name)}</span></div>`;
        }).join('')
        : '<span class="chip red">无证据绑定</span>';

      const blockTrace = g.blocked
        ? `<div class="warn-strip cv-strip"><span class="b">拦截</span><span>该层对应的 ${g.parts.map((p) => p.dim.name).join(' / ')} 存在标红，按 P-CV-03 不得写入；先整改复核。</span></div>
           ${g.reds.map((r) => ui.trace({
          severity: 'red', principle: r.principle,
          title: r.title, gap: r.gap, fix: r.fix
        }, { review: '待复核 · 整改后由采集人 ≠ 被评人复核' })).join('')}`
        : (g.ambers.length
          ? `<div class="cv-amber">${g.ambers.map((a) => `<div class="cv-am-row"><code class="mono">${U.esc(a.principle)}</code> ${U.esc(a.title)} <span class="dim">· ${U.esc(a.gap)}</span></div>`).join('')}</div>`
          : '');

      const actions = readOnly
        ? (g.blocked
          ? ui.btnRow([ui.btn({
            label: '尝试写入（演示拦截 + 留痕）', act: 'cv-attempt', cls: 'danger',
            data: `data-layer="${layer.id}"`
          })])
          : (frozen ? ui.hint('已冻结', '「新建修订版本」后才能继续编辑。', 'ok') : ''))
        : ui.btnRow([
          ui.btn({ label: '选原理', act: 'cv-pick-p', cls: 'ghost', data: `data-layer="${layer.id}"` }),
          ui.btn({ label: '选可用证据', act: 'cv-pick-e', cls: 'ghost', data: `data-layer="${layer.id}"` })
        ]);

      return ui.card({
        title: `${layer.id} · ${layer.name}`,
        hint: `${layer.en} · ${layer.q}`,
        tone,
        cls: 'cv-layer',
        body: `<div class="cv-gate">${gateChips}${bindChip}</div>
          ${blockTrace}
          <div class="cv-fieldrow">${textBlock}</div>
          <div class="cv-bind">
            <div class="cv-brow"><span class="cv-bk">原理（≥1）</span></div>
            <div class="cv-chips">${pChips}</div>
            <div class="cv-brow"><span class="cv-bk">已核证据（≥1，只列 status=已核）</span></div>
            <div class="cv-chips cv-evs">${eChips}</div>
          </div>
          ${actions}
          <div class="cv-why tiny dim">${U.esc(layer.why)}</div>`
      });
    }).join('');

    /* --- 冻结卡 --- */
    const readyMeter = ui.meter({
      label: '五层就绪度（文本 + ≥1 原理 + ≥1 已核证据）',
      value: check.ready.length, max: 5,
      tone: check.ok ? 'green' : (check.blocked.length ? 'red' : 'amber'),
      display: check.ready.length + ' / 5'
    });
    const freezeBody = `${readyMeter}
      <div class="cv-freeze-list">
        ${LAYERS.map((l) => {
      const g = gateOf(state, l, byDim);
      const b = bindOf(state, cellOf(state, l.id));
      const good = !g.blocked && b.status === 'ok';
      return `<div class="cv-frow ${good ? 'ok' : 'bad'}">
            <span class="ic">${good ? '✓' : '✗'}</span>
            <span class="lb">${l.id} ${l.name}</span>
            <span class="st">${g.blocked ? '标红锁定' : b.status === 'ok' ? '就绪' : b.status === 'warn' ? '绑定不完整' : '空'}</span>
          </div>`;
    }).join('')}
      </div>
      ${check.ok
        ? ui.hint('可冻结', '五层全部就绪：冻结写入 cells 哈希 + 审计 + revisions。', 'ok')
        : `<div class="cv-reject">
            <div class="cr-h"><span class="b">冻结受阻</span><span>${check.blocked.length ? `${check.blocked.length} 层被标红锁定` : ''}${check.blocked.length && check.missing.length ? '；' : ''}${check.missing.length ? `${check.missing.length} 层未就绪` : ''}</span></div>
            ${check.blocked.map((id) => `<div class="cr-row"><code class="mono">${id}</code> ${LAYER_NAME(id)}：对应维度标红 → ${U.esc((gateOf(state, LAYER_BY_ID[id], byDim).reds[0] || {}).principle || 'P-CV-03')}</div>`).join('')}
            ${check.missing.map((m) => `<div class="cr-row"><code class="mono">${m.layer}</code> ${LAYER_NAME(m.layer)}：${!m.ps.length ? '缺原理绑定' : !m.ver.length ? '缺已核证据' : !m.text ? '缺文本' : '证据含未核 / 作废项'}</div>`).join('')}
            ${ui.trace({
        severity: 'red', principle: 'P-CV-03',
        title: '标红维度不得写入对应层，画布不得冻结',
        gap: check.blocked.length ? `受锁定层：${check.blocked.join(' / ')}` : `未就绪层：${check.missing.map((m) => m.layer).join(' / ')}`,
        fix: '先到六维页完成对应维度的证据补全与复核，标红清零后再冻结画布',
        review: '待复核 · 拒绝记录写入 ledger（canvas.reject）'
      })}
          </div>`}
      <div class="cv-freeze-act">${ui.btn({
        label: frozen ? '已冻结（v' + (frozen.rev || 1) + '）' : check.ok ? '冻结画布（写哈希 + 审计）' : '冻结已失效',
        act: 'cv-freeze', cls: 'primary', block: true, disabled: !check.ok || !!frozen
      })}</div>`;

    const freezeCard = ui.card({
      title: '冻结画布',
      hint: check.ok ? 'READY' : 'BLOCKED',
      tone: check.ok ? 'green' : 'red',
      body: freezeBody
    });

    /* --- 映射说明（必须写清，六维 → 五层） --- */
    const mappingCard = ui.card({
      title: '六维 → 五层映射（硬规则生效范围）',
      tone: 'blue',
      body: `<div class="cv-map">
        ${LAYERS.map((l) => `<div class="cv-maprow">
          <span class="ml mono">${l.id}</span>
          <span class="mn">${l.name}</span>
          <span class="md">← ${l.dims.map((d) => {
        const x = byDim[d];
        const nm = x ? x.dim.name : d;
        const st = x ? x.status : 'amber';
        return `<span class="chip ${st === 'red' ? 'red' : st === 'amber' ? 'amber' : 'green'}">${U.esc(nm)}</span>`;
      }).join(' ')}</span>
        </div>`).join('')}
      </div>
      ${ui.hint('映射依据', 'L5 商业层由两维共同把关：<b>资源</b>（韧性水位决定经营可持续性，可干预）与 <b>目标</b>（产品体 / 组织体准入门槛，P-P6-01）。'
        + '其余四层与维度一一对应。任一维度标红 → 对应层写入被拦截（P-CV-03）。', 'warn')}`
    });

    /* --- 修订历史 --- */
    const revs = (canvas.revisions || []).slice().reverse();
    const revCard = ui.card({
      title: '修订版本',
      hint: `${revs.length} 版`,
      tight: true,
      body: revs.length
        ? `<div class="cv-revs">${revs.map((r) => `<div class="cv-rev">
            <span class="rv mono">v${r.rev}</span>
            <span class="rt">${U.esc(r.at || '')}</span>
            <span class="rhash mono">${U.esc((r.hash || '').slice(0, 12))}…</span>
            <span class="rn dim">${Object.keys(r.cells || {}).length} 层</span>
          </div>`).join('')}</div>`
        : ui.empty('还没有冻结版本', '五层全部就绪后冻结一次，即产生 v1'),
      foot: '<span class="tiny dim">冻结即写入哈希链；旧版本不可覆盖（P-CV-02 / P-EV-01）。</span>'
    });

    /* --- 最近一次拦截提示 --- */
    const blockNote = lastBlock
      ? ui.hint('上一次写入被拦截',
        `<b>${lastBlock.layer} ${LAYER_NAME(lastBlock.layer)}</b> 对应维度标红（P-CV-03），写入未落库；整改链见该层卡片。`, 'err')
      : '';

    return `<div class="view cv-view">
      ${head}
      ${frozenStrip}
      ${blockNote}
      ${layerCards}
      ${freezeCard}
      ${mappingCard}
      ${revCard}
    </div>`;
  }

  /* ------------------------------------------------------ 选择器（sheet） */
  function pickerPrinciple(state, layerId) {
    const cell = cellOf(state, layerId);
    const list = IPM.data.PRINCIPLES.filter((p) => (p.modules || []).indexOf('cv') >= 0);
    const body = `<div class="cv-picker">
      ${list.map((p) => {
      const on = (cell.principles || []).indexOf(p.id) >= 0;
      return `<button class="cv-pick${on ? ' on' : ''}" data-act="cv-toggle-p" data-layer="${layerId}" data-pid="${U.esc(p.id)}">
          <span class="cp-h"><code class="mono">${U.esc(p.id)}</code><b>${U.esc(p.title)}</b>${on ? '<i class="on">✓</i>' : ''}</span>
          <span class="cp-t">${U.esc(p.text)}</span>
        </button>`;
    }).join('')}
    </div>
    ${ui.hint('约束', '每格 ≥1 条原理（P-CV-01）；原理必须来自原理库，不允许自造 ID。', 'warn')}`;
    IPM.ui.sheet({
      title: `选原理 · ${layerId} ${LAYER_NAME(layerId)}`,
      body,
      foot: ui.btn({ label: '完成', act: '__close-sheet', cls: 'primary', block: true })
    });
  }

  function pickerEvidence(state, layerId) {
    const cell = cellOf(state, layerId);
    const list = (state.evidence || []).filter((e) => e.status === '已核');
    const body = `<div class="cv-picker">
      ${list.length ? list.map((e) => {
      const on = (cell.evidenceIds || []).indexOf(e.id) >= 0;
      return `<button class="cv-pick${on ? ' on' : ''}" data-act="cv-toggle-e" data-layer="${layerId}" data-eid="${U.esc(e.id)}">
          <span class="cp-h"><span class="ev-id ok">${U.esc(e.id)}</span>${on ? '<i class="on">✓</i>' : ''}</span>
          <span class="cp-t">${U.esc(e.name)}</span>
          <span class="cp-s dim">${U.esc(e.dim || '')} · ${U.esc(e.kind || '')} · ${U.esc(e.ts || '')}</span>
        </button>`;
    }).join('') : ui.empty('暂无已核证据', '先到证据柜完成核验（status=已核）才能绑定')}
    </div>
    ${ui.hint('约束', '只列 status=已核 的证据；作废 / 待核证据不计入（P-EV-01）。', 'warn')}`;
    IPM.ui.sheet({
      title: `选证据 · ${layerId} ${LAYER_NAME(layerId)}`,
      body,
      foot: ui.btn({ label: '完成', act: '__close-sheet', cls: 'primary', block: true })
    });
  }

  /* ---------------------------------------------------------------- 注册 */
  IPM.registerView({
    id: 'canvas',
    title: 'IPC 五层画布',
    short: '画布',
    icon: '布',
    group: 'more',
    moreGroup: '检测与画布',
    badge: (s) => {
      const { byDim } = dimAnalysis(s);
      const c = freezeCheck(s, byDim);
      if (s.canvas && s.canvas.frozen) return '锁';
      return c.blocked.length ? String(c.blocked.length) : (c.ok ? '可冻' : '');
    },

    render,

    actions: {
      /* 原理选择器 */
      'cv-pick-p'(el, ctx) {
        const layerId = el.getAttribute('data-layer');
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        const why = writeGate(st, layerId, byDim, 'principle');
        if (why) {
          lastBlock = { layer: layerId, at: U.ts(), kind: 'principle' };
          IPM.ui.toast(why === 'frozen' ? `${layerId} 已冻结：请先新建修订版本` : `${layerId} 被标红维度锁定，不能绑定原理`, 'err');
          return;
        }
        pickerPrinciple(st, layerId);
        return { render: false };
      },
      'cv-toggle-p'(el, ctx) {
        const layerId = el.getAttribute('data-layer');
        const pid = el.getAttribute('data-pid');
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        if (writeGate(st, layerId, byDim, 'principle')) {
          lastBlock = { layer: layerId, at: U.ts(), kind: 'principle' };
          IPM.ui.toast('该层被标红维度锁定，不能写入原理', 'err');
          return;
        }
        if (!IPM.data.principleById(pid)) { IPM.ui.toast('原理 ID 不存在', 'err'); return; }
        lastBlock = null;
        ctx.patch((s) => {
          s.canvas = s.canvas || { cells: {}, frozen: null, revisions: [] };
          s.canvas.cells = s.canvas.cells || {};
          const c = s.canvas.cells[layerId] || (s.canvas.cells[layerId] = emptyCell());
          c.principles = c.principles || [];
          const i = c.principles.indexOf(pid);
          if (i >= 0) c.principles.splice(i, 1); else c.principles.push(pid);
          IPM.ledger.audit(s, {
            action: 'canvas.cell', target: layerId,
            detail: { field: 'principle', pid, on: c.principles.indexOf(pid) >= 0 }
          });
        });
        pickerPrinciple(IPM.store.state, layerId);
        return { render: false };
      },

      /* 证据选择器 */
      'cv-pick-e'(el, ctx) {
        const layerId = el.getAttribute('data-layer');
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        const why = writeGate(st, layerId, byDim, 'evidence');
        if (why) {
          lastBlock = { layer: layerId, at: U.ts(), kind: 'evidence' };
          IPM.ui.toast(why === 'frozen' ? `${layerId} 已冻结：请先新建修订版本` : `${layerId} 被标红维度锁定，不能绑定证据`, 'err');
          return;
        }
        pickerEvidence(st, layerId);
        return { render: false };
      },
      'cv-toggle-e'(el, ctx) {
        const layerId = el.getAttribute('data-layer');
        const eid = el.getAttribute('data-eid');
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        if (writeGate(st, layerId, byDim, 'evidence')) {
          lastBlock = { layer: layerId, at: U.ts(), kind: 'evidence' };
          IPM.ui.toast('该层被标红维度锁定，不能写入证据', 'err');
          return;
        }
        const ev = IPM.ledger.evidenceById(st, eid);
        if (!ev) { IPM.ui.toast('证据不存在', 'err'); return; }
        if (ev.status !== '已核') { IPM.ui.toast('只能绑定「已核」证据', 'err'); return; }
        lastBlock = null;
        ctx.patch((s) => {
          s.canvas = s.canvas || { cells: {}, frozen: null, revisions: [] };
          s.canvas.cells = s.canvas.cells || {};
          const c = s.canvas.cells[layerId] || (s.canvas.cells[layerId] = emptyCell());
          c.evidenceIds = c.evidenceIds || [];
          const i = c.evidenceIds.indexOf(eid);
          if (i >= 0) c.evidenceIds.splice(i, 1); else c.evidenceIds.push(eid);
          IPM.ledger.audit(s, {
            action: 'canvas.cell', target: layerId,
            detail: { field: 'evidence', eid, on: c.evidenceIds.indexOf(eid) >= 0 }
          });
        });
        pickerEvidence(IPM.store.state, layerId);
        return { render: false };
      },

      /* 冻结：仅五层全 ok；否则拒绝并留痕 */
      'cv-freeze'(el, ctx) {
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        const check = freezeCheck(st, byDim);
        if (st.canvas && st.canvas.frozen) { IPM.ui.toast('画布已冻结（P-CV-02）', 'err'); return; }
        if (!check.ok) {
          ctx.patch((s) => {
            IPM.ledger.audit(s, {
              action: 'canvas.reject', target: 'canvas',
              detail: {
                reason: '五层未全部就绪 / 存在标红锁定层',
                blocked: check.blocked, missing: check.missing.map((m) => m.layer)
              }
            });
          });
          IPM.ui.toast('拒绝冻结：' + [...check.blocked, ...check.missing.map((m) => m.layer)].join(' / '), 'err');
          return { render: false };
        }
        const hash = cellsHash(st);
        ctx.patch((s) => {
          s.canvas = s.canvas || { cells: {}, frozen: null, revisions: [] };
          s.canvas.revisions = s.canvas.revisions || [];
          const rev = s.canvas.revisions.length + 1;
          const at = U.ts();
          s.canvas.frozen = { at, hash, rev };
          s.canvas.revisions.push({ rev, at, hash, cells: U.clone(s.canvas.cells || {}) });
          IPM.ledger.audit(s, {
            action: 'canvas.freeze', target: 'canvas',
            detail: { rev, hash, layers: LAYERS.map((l) => l.id) }
          });
        });
        IPM.ui.toast('画布已冻结（v' + ((st.canvas.revisions || []).length) + '）', 'ok');
        return { render: false };
      },

      /* 冻结后修改：必须新建修订版本（P-CV-02） */
      'cv-revise'(el, ctx) {
        const st = IPM.store.state;
        if (!st.canvas || !st.canvas.frozen) { IPM.ui.toast('当前没有冻结版本', 'err'); return; }
        const f = st.canvas.frozen;
        ctx.patch((s) => {
          IPM.ledger.audit(s, {
            action: 'canvas.revise', target: 'canvas',
            detail: { fromRev: f.rev || 1, fromHash: f.hash, principle: 'P-CV-02' }
          });
          s.canvas.frozen = null;
        });
        IPM.ui.toast('已解锁：当前为草稿，修改后重新冻结会生成新版本', 'ok');
        return { render: false };
      },

      /* 标红层：演示「尝试写入 → 拦截 + 留痕 + 给整改链」 */
      'cv-attempt'(el, ctx) {
        const layerId = el.getAttribute('data-layer');
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        const layer = LAYER_BY_ID[layerId];
        const g = layer ? gateOf(st, layer, byDim) : { reds: [], parts: [] };
        lastBlock = { layer: layerId, at: U.ts(), kind: 'attempt' };
        ctx.patch((s) => {
          IPM.ledger.audit(s, {
            action: 'canvas.reject', target: layerId,
            detail: {
              reason: '标红维度对应层拒绝写入（P-CV-03）',
              principles: g.reds.map((r) => r.principle),
              redDims: g.parts.filter((p) => p.status === 'red').map((p) => p.dim.id)
            }
          });
        });
        IPM.ui.toast(`${layerId} 写入被拦截：对应维度标红（P-CV-03），整改链见该层卡片`, 'err');
        return { render: false };
      }
    },

    /* 文本写入（change：失焦即落库；被拦截时不写入并给追溯链） */
    changes: {
      'cv-text'(el, ctx) {
        const layerId = el.getAttribute('data-layer');
        const st = IPM.store.state;
        const { byDim } = dimAnalysis(st);
        const why = writeGate(st, layerId, byDim, 'text');
        if (why) {
          lastBlock = { layer: layerId, at: U.ts(), kind: 'text' };
          IPM.ui.toast(
            why === 'frozen'
              ? `${layerId} 已冻结：请先「新建修订版本」（P-CV-02）`
              : `${layerId} ${LAYER_NAME(layerId)}：对应维度标红，按 P-CV-03 不得写入`,
            'err'
          );
          return; /* 默认重渲染 → 显示拦截链 */
        }
        lastBlock = null;
        const val = el.value;
        ctx.patch((s) => {
          s.canvas = s.canvas || { cells: {}, frozen: null, revisions: [] };
          s.canvas.cells = s.canvas.cells || {};
          const c = s.canvas.cells[layerId] || (s.canvas.cells[layerId] = emptyCell());
          const from = String(c.text || '');
          c.text = val;
          IPM.ledger.audit(s, {
            action: 'canvas.cell', target: layerId,
            detail: { field: 'text', from: from.slice(0, 40), to: String(val).slice(0, 40) }
          });
        });
        return { render: false };
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
