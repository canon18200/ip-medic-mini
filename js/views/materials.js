/* ============================================================================
   IP-MEDIC v2 · views/materials.js — 材料库（上传 / 来源与真实性 / 核验 / 作废）
   口径：
   - P-MT-01 材料真实性：上传须登记来源与时间，区分「本人原创 / 合作 / AI 辅助」，
                AI 生成物强制打标（模型 + 提示词摘要）。
   - P-MT-02 奖状类可核验：颁发机构 + 时间 + 编号/链接缺一不可；缺项只作「参考材料」，
                不计入证据充实度，也不能「同时登记为证据」。
   - P-EV-01 证据不可删除：材料作废只追加状态与审计记录，文件与元数据一律保留。
   - P-ST-01 1TB 是配额不是承诺：写入前检查配额，超限拒绝（只读）。
   存储：二进制 → IPM.assetdb（IndexedDB；不可用时内存降级，UI 明确提示刷新后丢失）；
        元数据 → state.assets（localStorage 持久化）。
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util;
  const ui = IPM.ui;

  const TB = (typeof IPM.store !== 'undefined' && IPM.store && Number(IPM.store.TB)) || IPM.assetdb.TB || 1099511627776;
  const BIG = 50 * 1024 * 1024;

  const TYPES = [
    { id: 'work', label: '作品', tone: 'blue', accept: 'image/*,video/*,application/pdf', hint: '图片 / 视频 / PDF' },
    { id: 'album', label: '相册', tone: 'blue', accept: 'image/*', hint: '多选图片，合并为 1 个相册' },
    { id: 'award', label: '奖状', tone: 'amber', accept: 'image/*,application/pdf', hint: '图片 / PDF（须填机构、时间、编号或链接）' },
    { id: 'video', label: '视频', tone: 'ink', accept: 'video/*', hint: 'mp4 / mov / webm' },
    { id: 'model', label: '模型', tone: 'green', accept: '.glb,.gltf,.obj,.fbx,.stl,.ply,.usdz,model/*', hint: 'glb / gltf / obj / fbx / stl' },
    { id: 'text', label: '文本', tone: 'ink', accept: '.txt,.md,.pdf,.doc,.docx,.json,text/*', hint: 'txt / md / pdf / docx' }
  ];
  const TYPE_LABEL = { work: '作品', album: '相册', award: '奖状', video: '视频', model: '模型', text: '文本', image: '图片' };
  const TYPE_TONE = { work: 'blue', album: 'blue', award: 'amber', video: 'ink', model: 'green', text: 'ink', image: 'blue' };
  const SOURCES = ['本人原创', '合作', 'AI 辅助', 'AI 生成'];
  const AI_TOOLS = [
    { value: 'text', label: '文生文' },
    { value: 'image', label: '文生图' },
    { value: 'video', label: '文生视频' },
    { value: 'model', label: '文生模型' }
  ];
  const VERIFY_TONE = { '已核': 'green', '待核': 'amber', '作废': 'red', '参考': 'blue' };
  const VERIFY_OPTS = ['all', '已核', '待核', '参考', '作废'];
  const VERIFY_LABEL = { all: '全部状态', '已核': '已核', '待核': '待核', '参考': '参考材料', '作废': '作废' };

  const typeOf = (id) => TYPES.find((t) => t.id === id) || TYPES[0];
  const ownerOf = (state) => (state && state.meta && state.meta.owner) || '本人';

  /* --------------------------------------------------------------- 视图内状态 */
  const F = { type: 'all', verify: 'all', q: '' };
  const DRAFT = {
    type: 'work', name: '', source: '本人原创',
    dim: 'visual', req: '', collector: '', owner: '', evidence: true,
    issuer: '', issuedAt: '', serial: '',
    aiTool: 'image', aiModel: '', aiPrompt: '', aiLevel: '辅助'
  };
  let BUSY = null;
  let DB = {
    mode: typeof IPM.assetdb !== 'undefined' && IPM.assetdb.available ? 'idb' : 'memory',
    degraded: !(typeof IPM.assetdb !== 'undefined' && IPM.assetdb.available),
    reason: (IPM.assetdb && IPM.assetdb.reason) || '', bytes: 0, count: 0
  };
  let EPOCH = 0;
  const GRID_URLS = [];
  const SHEET_URLS = [];
  const DROP_BOUND = new WeakSet();

  /* ------------------------------------------------------------------ 小工具 */
  const isAiSource = (src) => /^AI/.test(String(src || ''));
  function aiLabelOf(a) {
    if (!a) return '';
    if (!IPM.assetdb.model.isAiAsset(a)) return '';
    return String(a.source || '').indexOf('生成') >= 0 || (a.ai && a.ai.level === '生成') ? 'AI 生成' : 'AI 辅助';
  }
  const awardReady = (d) => !!(String(d.issuer || '').trim() && String(d.issuedAt || '').trim() && String(d.serial || '').trim());
  const toneOf = (a) => VERIFY_TONE[a && a.verify] || 'amber';

  function dims() {
    try { return IPM.engine.sixdim.dims(); } catch (e) { return []; }
  }
  function dimName(id) {
    const d = (() => { try { return IPM.engine.sixdim.dimById(id); } catch (e) { return null; } })();
    return d ? d.name : (id || '未指定');
  }
  function reqList(state) {
    const d = (() => { try { return IPM.engine.sixdim.dimById(DRAFT.dim); } catch (e) { return null; } })();
    if (!d) return [];
    try { return IPM.engine.sixdim.requiredItems(state, d); } catch (e) { return []; }
  }
  function defaultReq(state) {
    const d = (() => { try { return IPM.engine.sixdim.dimById(DRAFT.dim); } catch (e) { return null; } })();
    if (!d) return '';
    try {
      const a = IPM.engine.sixdim.analyzeDim(state, d);
      const f = a.reqs.find((r) => !r.ok) || a.reqs[0];
      return f ? f.id : '';
    } catch (e) { return ''; }
  }
  function reqLabel(state, id) {
    const r = reqList(state).find((x) => x.id === id);
    return r ? r.label : (id || '未指定要求');
  }

  /* --------------------------------------------------------------- 存储状态条 */
  function dbHtml() {
    const mem = DB.degraded || (typeof IPM.assetdb !== 'undefined' && !IPM.assetdb.available);
    if (mem) {
      return ui.hint('存储降级',
        `IndexedDB 不可用（${U.esc(DB.reason || '当前环境不支持')}）：本次上传的二进制只存在<b>内存</b>里，<b>刷新页面后会丢失</b>。<br>
         元数据与证据链仍写入 localStorage，不受影响。请用 Edge / Chrome 直接打开本页，或在 HTTPS 环境使用。`, 'warn');
    }
    return ui.hint('存储状态',
      `IndexedDB 可用 · 已写入 <b>${DB.count || 0}</b> 个二进制对象（${U.bytes(DB.bytes || 0)}）。
       二进制与元数据分开计量：localStorage 只存元数据，不会因上传大文件爆掉。`, 'ok');
  }

  function refreshDb() {
    if (typeof IPM.assetdb === 'undefined') return;
    Promise.resolve(IPM.assetdb.stats()).then((s) => { DB = s; paintDb(); }).catch(() => { });
  }
  function paintDb() {
    if (typeof document === 'undefined') return;
    const box = document.getElementById('mtDbState');
    if (box) box.innerHTML = dbHtml();
  }
  function paintProgress(phase, name) {
    if (typeof document === 'undefined') return;
    const box = document.getElementById('mtProgress');
    if (!box) return;
    const pct = Math.round(((BUSY && BUSY.pct) || 0) * 100);
    const i = box.querySelector('.bar > i'); if (i) i.style.width = pct + '%';
    const p = box.querySelector('.mt-pct'); if (p) p.textContent = pct + '%';
    const t = box.querySelector('.mt-phase');
    if (t) {
      const label = { read: '分片读取', digest: '计算 SHA-256', write: '写入存储', done: '完成' }[phase] || phase;
      t.textContent = label + ' · ' + (name || '');
    }
  }

  /* ------------------------------------------------------------------ 缩略图 */
  function thumbOf(a) {
    if (a && a.thumb) return a.thumb;
    return IPM.store.thumb(TYPE_LABEL[a && a.type] || '材料', TYPE_TONE[a && a.type] || 'ink');
  }

  function tile(a) {
    const voided = a.verify === '作废';
    const ai = aiLabelOf(a);
    const isImg = a.blobKey && /^image\//.test(a.mime || '');
    const img = isImg
      ? `<img alt="" data-blobkey="${U.esc(a.blobKey)}" src="${U.esc(thumbOf(a))}">`
      : `<img alt="" src="${U.esc(thumbOf(a))}">`;
    const sub = [];
    sub.push(TYPE_LABEL[a.type] || a.type || '材料');
    if (a.type === 'album' && a.count) sub.push(a.count + ' 张');
    if (a.type === 'video') sub.push('时长 --:--');
    sub.push(U.bytes(a.size || 0));
    return `<button type="button" class="thumb mt-tile${voided ? ' is-void' : ''}" data-act="mt-open" data-id="${U.esc(a.id)}" aria-label="${U.esc(a.name || '材料')}">
      ${img}
      <span class="mt-state ${toneOf(a)}">${U.esc(a.verify || '待核')}</span>
      ${ai ? `<span class="mt-ai">${U.esc(ai)}</span>` : ''}
      ${voided ? '<span class="mt-voidline">作废</span>' : ''}
      <span class="cap"><b class="clamp1">${U.esc(a.name || '未命名')}</b><i class="clamp1">${U.esc(sub.join(' · '))}</i></span>
    </button>`;
  }

  /* ------------------------------------------------------------------ 筛选 */
  function filtered(state) {
    const list = (state.assets || []).slice();
    return list.filter((a) => {
      if (!a) return false;
      if (F.type === 'ai') {
        if (!IPM.assetdb.model.isAiAsset(a)) return false;
      } else if (F.type !== 'all' && a.type !== F.type && !(F.type === 'work' && a.type === 'image')) {
        return false;
      }
      if (F.verify !== 'all' && (a.verify || '待核') !== F.verify) return false;
      if (F.q) {
        const q = F.q.toLowerCase();
        const hay = [a.name, a.source, a.issuer, a.mime, a.sha256, a.evidenceId, (a.tags || []).join(' ')]
          .join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function chip(act, v, label, on, n) {
    return `<button type="button" class="mt-f${on ? ' on' : ''}" data-act="${act}" data-v="${U.esc(v)}">${U.esc(label)}${n != null ? ` <b>${n}</b>` : ''}</button>`;
  }

  /* ------------------------------------------------------------------ 上传表单 */
  function formHtml(state) {
    const d = DRAFT;
    const t = typeOf(d.type);
    const aiOn = isAiSource(d.source);
    const award = d.type === 'award';
    const awardOk = awardReady(d);
    const blockEvidence = award && !awardOk;
    /* 注意：不要在这里改 DRAFT.evidence —— 用户补齐奖状三项后应当自动恢复「登记为证据」 */
    const evOn = !!d.evidence && !blockEvidence;
    const reqs = reqList(state);
    if (!d.req && reqs.length) d.req = defaultReq(state);

    const typeField = ui.field({
      label: '材料类型', required: true,
      input: ui.select({
        act: 'mt-type', value: d.type,
        options: TYPES.map((x) => ({ value: x.id, label: x.label }))
      })
    });
    const nameField = ui.field({
      label: '材料名称（留空则用文件名）',
      input: ui.input({ act: 'mt-name', value: d.name, placeholder: '例：《绵州光影志》60s 预告片' })
    });
    const sourceField = ui.field({
      label: '来源（P-MT-01）', required: true,
      input: ui.select({ act: 'mt-source', value: d.source, options: SOURCES }),
      help: aiOn
        ? 'AI 参与的材料必须注明模型与提示词摘要，并强制打标。'
        : '本人原创 / 合作 / AI 辅助 三选一；合作需在名称或备注中写明合作方。'
    });

    const aiFields = aiOn ? `
      <div class="mt-fields mt-fields-ai">
        ${ui.field({
      label: 'AI 参与程度', required: true,
      input: ui.select({
        act: 'mt-ailevel', value: d.aiLevel,
        options: [{ value: '辅助', label: '辅助（构思 / 润色 / 素材局部）' }, { value: '生成', label: '生成（主体由 AI 生成）' }]
      })
    })}
        ${ui.field({
      label: '生成模型', required: true,
      input: ui.input({ act: 'mt-aimodel', value: d.aiModel, placeholder: '例：seedream-4.0 / deepseek-v3.2 / 可灵 2.5' })
    })}
        ${ui.field({
      label: '工具类型',
      input: ui.select({ act: 'mt-aitool', value: d.aiTool, options: AI_TOOLS })
    })}
        ${ui.field({
      label: '提示词摘要（≤120 字，强制打标）', required: true,
      input: ui.textarea({ act: 'mt-aiprompt', value: d.aiPrompt, rows: 2, placeholder: '把这段真实经历改写得更克制…' })
    })}
      </div>
      ${ui.hint('P-MT-01', 'AI 参与的材料会打上「AI 辅助 / AI 生成」标签并随证据入柜；不得把 AI 生成物当作真实获奖或原创作品（红线）。', 'warn')}` : '';

    const awardFields = award ? `
      <div class="mt-fields mt-fields-award">
        ${ui.field({
      label: '颁发机构', required: true,
      input: ui.input({ act: 'mt-issuer', value: d.issuer, placeholder: '例：绵州大学创新创业学院' })
    })}
        ${ui.field({
      label: '颁发时间', required: true,
      input: ui.input({ act: 'mt-issued', type: 'date', value: d.issuedAt })
    })}
        ${ui.field({
      label: '编号 / 可核验链接', required: true,
      input: ui.input({ act: 'mt-serial', value: d.serial, placeholder: '证书编号或公示链接' })
    })}
      </div>
      ${awardOk
        ? ui.hint('P-MT-02', '三项齐全 → 可核验奖状，可登记为证据（待核）。', 'ok')
        : ui.hint('P-MT-02 · 缺项', '颁发机构 / 时间 / 编号（或链接）缺项 → 本次只能存为<b>参考材料</b>：不计入证据充实度，也不能「同时登记为证据」。', 'warn')}` : '';

    const evToggle = `<label class="mt-check">
      <input type="checkbox" data-act="mt-evidence" ${evOn ? 'checked' : ''} ${blockEvidence ? 'disabled' : ''}>
      <span>同时登记为证据（状态「待核」，写入证据链）</span>
    </label>`;

    const evFields = evOn ? `
      <div class="mt-fields mt-fields-ev">
        ${ui.field({
      label: '对应维度', required: true,
      input: ui.select({
        act: 'mt-dim', value: d.dim,
        options: dims().map((x) => ({ value: x.id, label: x.no ? x.no + ' · ' + x.name : x.name }))
      })
    })}
        ${ui.field({
      label: '对应证据要求', required: true,
      input: ui.select({
        act: 'mt-req', value: d.req,
        options: reqs.map((r) => ({
          value: r.id,
          label: r.label + (r.critical ? '（关键）' : '')
        }))
      }),
      help: '只有挂到具体证据要求上，才能计入该维「证据充实度」。'
    })}
        ${ui.field({
      label: '采集人（默认本人；他评须 ≠ 被评人）',
      input: ui.input({ act: 'mt-collector', value: d.collector, placeholder: '留空 = ' + ownerOf(state) })
    })}
        ${ui.field({
      label: '负责人',
      input: ui.input({ act: 'mt-owner', value: d.owner, placeholder: '留空 = ' + ownerOf(state) })
    })}
      </div>` : '';

    const busy = BUSY ? `
      <div class="mt-progress" id="mtProgress">
        <div class="between">
          <span class="tiny">正在写入 ${Math.min(BUSY.done + 1, BUSY.total)}/${BUSY.total} · <span class="mt-phase">准备中</span></span>
          <span class="mono mt-pct">0%</span>
        </div>
        <div class="bar"><i style="width:0%"></i></div>
      </div>` : '';

    return `<div class="mt-form">
      <div class="mt-fields">
        ${typeField}
        ${nameField}
        ${sourceField}
      </div>
      ${aiFields}
      ${awardFields}
      <div class="mt-fields mt-fields-ev">
        ${evToggle}
        ${evFields}
      </div>
      ${busy}
      ${uploaderHtml(t)}
      <div class="btn-row">
        ${ui.btn({ label: BUSY ? '上传中…' : '清空表单', act: 'mt-reset', cls: 'ghost', disabled: !!BUSY })}
        ${ui.btn({ label: '去 1TB 空间看占用', act: 'mt-goto-storage', cls: 'ghost' })}
      </div>
      ${ui.hint('口径', `点击上方虚线框选文件（也可直接拖入）；单个文件 > 50MB（${U.bytes(BIG)}）会显示分片读取 / 摘要 / 写入进度；内容摘要用 SHA-256，文件名与大小取原始文件。`)}
    </div>`;
  }

  function uploaderHtml(t) {
    return `<label class="uploader mt-drop" data-drop="1" aria-label="选择或拖拽文件">
      <input class="sr" type="file" multiple accept="${U.esc(t.accept)}" data-act="mt-files">
      <b>点击选择文件 · 或把文件拖到这里</b>
      <span class="tiny">当前类型：${U.esc(t.label)} · 支持多选 · ${U.esc(t.hint)}</span>
      <span class="tiny">二进制写入 IndexedDB；元数据与证据写入本地状态</span>
    </label>`;
  }

  /* ------------------------------------------------------------------ 详情面板 */
  function revokeSheetUrls() {
    SHEET_URLS.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { } });
    SHEET_URLS.length = 0;
  }

  function detailBody(state, a) {
    const ai = aiLabelOf(a);
    const ev = a.evidenceId ? IPM.ledger.evidenceById(state, a.evidenceId) : null;
    const refs = [];
    ((state.indexCalc || {}).cases || []).forEach((c) => {
      if ((((c.input || {}).materials) || []).some((m) => m && m.evidenceId === a.evidenceId)) refs.push('指数 ' + c.id);
    });
    ((state.decompose || {}).cases || []).forEach((c) => {
      if (((c.evidenceIds) || []).indexOf(a.evidenceId) >= 0) refs.push('拆解 ' + c.id);
    });
    Object.keys(((state.canvas || {}).cells) || {}).forEach((k) => {
      const cell = state.canvas.cells[k];
      if (cell && (cell.evidenceIds || []).indexOf(a.evidenceId) >= 0) refs.push('画布 ' + k);
    });
    (state.failure || []).forEach((f) => {
      if (((f.evidenceIds) || []).indexOf(a.evidenceId) >= 0) refs.push('失败报告 ' + f.id);
    });

    const kv = [
      { k: '资产 ID', v: `<code class="mono tiny">${U.esc(a.id)}</code>` },
      { k: '类型 / 来源', v: `${U.esc(TYPE_LABEL[a.type] || a.type)} · ${U.esc(a.source || '—')}${ai ? ' ' + ui.tag(ai, 'amber') : ''}` },
      { k: '核验状态', v: ui.badge(a.verify || '待核', toneOf(a)) },
      { k: '大小', v: `${U.bytes(a.size || 0)} <span class="tiny dim">(${U.int(a.size || 0)} B)</span>` },
      { k: '登记时间', v: U.esc(a.ts || '—') },
      { k: 'MIME', v: `<code class="mono tiny">${U.esc(a.mime || '—')}</code>` },
      { k: 'SHA-256', v: `<code class="mono tiny mt-break">${U.esc(a.sha256 || '—')}${a.digestMode === 'prefix64k' ? ' <b>(前 64KB 降级摘要)</b>' : a.digestMode === 'js-full' ? ' <b>(JS 全量)</b>' : ''}</code>` },
      { k: '存储键', v: `<code class="mono tiny mt-break">${U.esc(a.blobKey || '—（演示数据，无二进制）')}</code>` }
    ];
    if (a.type === 'award') {
      kv.push({ k: '颁发机构', v: U.esc(a.issuer || '—') });
      kv.push({ k: '颁发时间', v: U.esc(a.issuedAt || '—') });
      kv.push({ k: '编号 / 链接', v: U.esc(a.serial || '—') });
    }
    if (a.type === 'album') kv.push({ k: '张数', v: `${U.int(a.count || (a.parts || []).length || 0)} 张` });
    if (a.ai) {
      kv.push({ k: 'AI 模型', v: U.esc(a.ai.model || '—') });
      kv.push({ k: 'AI 工具', v: U.esc(a.ai.tool || '—') });
      kv.push({ k: '提示词摘要', v: U.esc(a.ai.prompt || '—') });
    }
    kv.push({ k: '关联证据', v: ev ? `<span class="ev-id ${ev.status === '已核' ? 'ok' : ev.status === '作废' ? 'void' : 'pend'}">${U.esc(ev.id)}</span> ${ui.badge(ev.status, VERIFY_TONE[ev.status] || 'amber')}` : '<span class="dim">未登记为证据</span>' });
    if (refs.length) kv.push({ k: '被引用', v: refs.map((r) => ui.chip(r, 'blue')).join(' ') });

    const logs = (a.log || []).slice().reverse().map((l) => `
      <div class="mt-log-row">
        <span class="mono tiny">${U.esc(l.ts || '')}</span>
        <span>${U.esc(l.action || '')}</span>
        <span class="dim tiny">${U.esc(l.by || l.actor || '')}${l.note ? ' · ' + U.esc(l.note) : ''}</span>
      </div>`).join('');

    const mediaFallback = a.blobKey && /^image\//.test(a.mime || '')
      ? `<img alt="" data-mt-media="${U.esc(a.blobKey)}" src="${U.esc(thumbOf(a))}">`
      : a.blobKey && /^video\//.test(a.mime || '')
        ? `<video data-mt-media="${U.esc(a.blobKey)}" controls preload="metadata"></video>`
        : `<img alt="" src="${U.esc(thumbOf(a))}">`;

    return `
      <div class="mt-detail-media">${mediaFallback}</div>
      ${a.refOnly ? ui.hint('参考材料', '奖状缺「颁发机构 / 时间 / 编号（链接）」→ 仅作参考材料，<b>不计入证据充实度</b>（P-MT-02）。', 'warn') : ''}
      ${ai ? ui.hint('AI 标注（P-MT-01）', `该材料为 <b>${U.esc(ai)}</b>：模型 ${U.esc(a.ai && a.ai.model || '—')}，提示词摘要已记录；不得作为真实获奖 / 原创作品主张。`, 'warn') : ''}
      ${ui.kv(kv)}
      <div class="mt-log">
        <div class="mt-log-hd">操作流水（只追加）</div>
        ${logs || '<div class="tiny dim">暂无记录</div>'}
      </div>
      <div class="mt-detail-actions">
        ${ui.btn({ label: '核验为已核', act: 'mt-verify', cls: 'ok', data: `data-id="${U.esc(a.id)}"`, disabled: a.verify === '已核' || a.verify === '作废' })}
        ${ui.btn({ label: '追加更正记录', act: 'mt-correct', cls: 'ghost', data: `data-id="${U.esc(a.id)}"` })}
        ${ui.btn({ label: '作废（保留文件与元数据）', act: 'mt-void', cls: 'danger', data: `data-id="${U.esc(a.id)}"`, disabled: a.verify === '作废' })}
      </div>
      <div class="btn-row mt2">
        ${ui.btn({ label: '预览 / 下载原件', act: 'mt-download', cls: 'ghost', data: `data-id="${U.esc(a.id)}"`, disabled: !a.blobKey })}
        ${ui.btn({ label: '去证据柜看关联', act: 'mt-goto-evidence', cls: 'ghost', data: `data-id="${U.esc(a.id)}"` })}
      </div>
      ${ui.hint('P-EV-01', '材料作废不删除文件与元数据：只追加「作废」状态与审计记录，原件与哈希保留，可被后续复核引用。', 'err')}`;
  }

  function openDetail(state, id) {
    const a = (state.assets || []).find((x) => x.id === id);
    if (!a) { ui.toast('未找到该材料'); return; }
    revokeSheetUrls();
    ui.sheet({
      title: a.name || '材料详情',
      body: detailBody(state, a),
      foot: ui.btn({ label: '关闭', act: '__close-sheet', cls: 'ghost' }),
      onMount(wrap) {
        if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return;
        const media = wrap.querySelector('[data-mt-media]');
        if (!media) return;
        const key = media.getAttribute('data-mt-media');
        IPM.assetdb.get(key).then((blob) => {
          if (!blob) return;
          try {
            const url = URL.createObjectURL(blob);
            SHEET_URLS.push(url);
            if (media.tagName === 'VIDEO') media.src = url; else media.src = url;
          } catch (e) { /* ignore */ }
        }).catch(() => { });
      }
    });
  }

  /* ------------------------------------------------------------------ 上传流程 */
  function bigNote(files) {
    const total = files.reduce((a, f) => a + (Number(f.size) || 0), 0);
    return { total, big: total > BIG || files.some((f) => (Number(f.size) || 0) > BIG) };
  }

  function buildAsset(state, rec, file, d, extra) {
    const typeId = d.type;
    const aiOn = isAiSource(d.source);
    const ai = aiOn ? {
      tool: d.aiTool,
      model: String(d.aiModel || '').trim(),
      prompt: String(d.aiPrompt || '').trim(),
      level: d.aiLevel || '辅助'
    } : null;
    const ts = U.ts();
    const t = typeOf(typeId);
    const a = {
      id: U.uid('AS'),
      ts,
      type: typeId,
      name: (extra && extra.name) || String(d.name || '').trim() || file.name || '未命名材料',
      mime: rec.mime || file.type || '',
      size: Number(rec.size) || Number(file.size) || 0,
      origin: aiOn ? 'ai' : 'upload',
      thumb: IPM.store.thumb(t.label, t.tone),
      tags: [t.label, d.source],
      verify: '待核',
      source: d.source,
      ai,
      blobKey: rec.key,
      sha256: rec.sha256,
      digestMode: rec.digestMode,
      log: [{
        ts, actor: ownerOf(state), action: 'upload',
        note: '写入 ' + (rec.mode === 'memory' ? '内存（刷新后丢失）' : 'IndexedDB') + ' · 摘要 ' + rec.digestMode
      }]
    };
    if (typeId === 'album') {
      a.count = extra && extra.count;
      a.parts = extra && extra.parts;
      a.tags.push('相册');
    }
    if (typeId === 'award') {
      a.issuer = String(d.issuer || '').trim();
      a.issuedAt = String(d.issuedAt || '').trim();
      a.serial = String(d.serial || '').trim();
      if (!awardReady(d)) {
        a.refOnly = true;
        a.verify = '参考';
        a.tags.push('参考材料');
        a.log.push({ ts, actor: ownerOf(state), action: 'ref-only', note: '奖状缺颁发机构/时间/编号 → 参考材料（P-MT-02）' });
      }
    }
    if (ai) a.tags.push(ai.level === '生成' ? 'AI 生成' : 'AI 辅助');
    return a;
  }

  async function handleFiles(files, rerender) {
    const list = Array.prototype.slice.call(files || []).filter(Boolean);
    if (!list.length) return;
    if (BUSY) { ui.toast('已有上传在进行，请稍候'); return; }
    if (typeof IPM.assetdb === 'undefined') { ui.toast('存储模块未加载', 'err'); return; }

    const state = IPM.store.state;
    const d = Object.assign({}, DRAFT);
    const aiOn = isAiSource(d.source);
    if (aiOn && (!String(d.aiModel || '').trim() || !String(d.aiPrompt || '').trim())) {
      ui.toast('AI 参与的材料必须填「生成模型 + 提示词摘要」（P-MT-01）', 'err');
      return;
    }
    if (d.type === 'award' && !awardReady(d)) {
      d.evidence = false;
      ui.toast('奖状缺项 → 只存为参考材料，不登记证据（P-MT-02）');
    }
    /* 证据要求兜底：即使没有先渲染表单（极端情况 / 脚本调用），也挂到该维第一个未满足的要求上 */
    if (d.evidence && !d.req) {
      d.req = defaultReq(state) || '';
      if (!d.dim) d.dim = 'visual';
    }
    const model = IPM.assetdb.model;
    const quota = model.quotaOf(state);
    const used = model.usedOf(state.assets || [], state.storage);
    const note = bigNote(list);
    if (used.bytes + note.total > quota) {
      ui.toast('超出 1TB 配额（P-ST-01）：只读，请先归档或清理', 'err');
      return;
    }

    const totalIn = note.total;
    BUSY = { total: list.length, done: 0, pct: 0, big: note.big, name: list[0].name || '' };
    if (typeof rerender === 'function') rerender();
    paintProgress('read', list[0].name || '');

    const built = [];
    const results = [];
    try {
      if (d.type === 'album') {
        const parts = [];
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          BUSY.name = f.name;
          const rec = await IPM.assetdb.put(f, {
            name: f.name, mime: f.type,
            onProgress: (r, phase) => {
              BUSY.pct = Math.min(0.999, (i + r) / (list.length + 1));
              paintProgress(phase, f.name);
            }
          });
          results.push(rec);
          parts.push({ key: rec.key, name: f.name, size: rec.size, mime: f.type || rec.mime, sha256: rec.sha256 });
          BUSY.done = i + 1; BUSY.pct = BUSY.done / (list.length + 1);
          paintProgress('write', f.name);
        }
        const albumName = String(d.name || '').trim() || ((list[0] && list[0].name) ? (list[0].name.replace(/\.[^.]+$/, '') + ' 等 ' + parts.length + ' 张') : '未命名相册');
        const rec0 = results[0] || { key: '', size: 0, sha256: '', digestMode: '' };
        const a = buildAsset(state, rec0, list[0], d, { name: albumName, count: parts.length, parts });
        a.size = parts.reduce((x, p) => x + (Number(p.size) || 0), 0);
        a.sha256 = IPM.hash.sha256(parts.map((p) => p.sha256).join('|'));
        a.digestMode = 'album-manifest';
        a.parts = parts;
        built.push(a);
      } else {
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          BUSY.name = f.name;
          const rec = await IPM.assetdb.put(f, {
            name: f.name, mime: f.type,
            onProgress: (r, phase) => {
              BUSY.pct = Math.min(0.999, (i + r) / list.length);
              paintProgress(phase, f.name);
            }
          });
          results.push(rec);
          built.push(buildAsset(state, rec, f, d, null));
          BUSY.done = i + 1; BUSY.pct = BUSY.done / list.length;
          paintProgress('write', f.name);
        }
      }
    } catch (e) {
      BUSY = null;
      ui.toast('上传失败：' + (e && e.message || e), 'err');
      if (typeof rerender === 'function') rerender();
      return;
    }

    BUSY = null;
    const ids = built.map((a) => a.id);
    const storedMode = results.some((r) => r && r.mode === 'memory') || (results.length === 0 && DB.degraded) ? 'memory' : 'indexeddb';
    IPM.store.patch((s) => {
      s.assets = s.assets || [];
      s.storage = s.storage || { quotaBytes: TB, objects: [], archivedBytes: 0 };
      s.storage.objects = s.storage.objects || [];
      if (!s.storage.quotaBytes) s.storage.quotaBytes = TB;
      const owner = ownerOf(s);
      const mm = IPM.assetdb.model;
      let evCount = 0;
      built.forEach((a) => {
        s.assets.push(a);
        s.storage.objects.push({ assetId: a.id, bytes: a.size, tier: mm.tierOf(a) });
        if (!a.refOnly && d.evidence) {
          const ev = IPM.ledger.addEvidence(s, {
            dim: d.dim,
            req: d.req,
            module: 'materials',
            name: a.name,
            kind: a.type === 'award' ? '凭证' : '行为数据',
            collector: String(d.collector || '').trim() || owner,
            owner: String(d.owner || '').trim() || owner,
            status: '待核',
            assets: [a.id],
            ai: a.ai ? { tool: a.ai.tool, model: a.ai.model, prompt: a.ai.prompt } : null,
            note: ''
          });
          a.evidenceId = ev.id;
          evCount++;
          a.log.push({ ts: ev.ts, actor: owner, action: 'evidence', note: '登记为证据 ' + ev.id + '（待核）' });
        }
      });
      IPM.ledger.audit(s, {
        action: 'asset.upload',
        target: ids.join(','),
        detail: {
          count: built.length, bytes: totalIn, type: d.type, source: d.source,
          ai: aiOn, evidence: evCount, storage: storedMode
        }
      });
      built.filter((a) => a.refOnly).forEach((a) => {
        IPM.ledger.audit(s, { action: 'asset.ref-only', target: a.id, detail: { reason: 'P-MT-02 缺颁发机构/时间/编号' } });
      });
    });
    refreshDb();
    ui.toast(built.length + ' 件材料已入库' + (evCountSafe(built) ? '，并登记 ' + evCountSafe(built) + ' 条待核证据' : ''));
  }
  const evCountSafe = (list) => list.filter((a) => a.evidenceId).length;

  /* ------------------------------------------------------------------ 视图 */
  IPM.registerView({
    id: 'materials',
    title: '材料库',
    short: '材料',
    icon: '材',
    group: 'more',
    moreGroup: '材料与空间',
    badge(state) {
      const n = (state.evidence || []).filter((e) => e.status === '待核').length;
      return n ? String(n) : '';
    },

    render(state) {
      const all = state.assets || [];
      const list = filtered(state);
      const counts = { all: all.length, work: 0, album: 0, award: 0, video: 0, model: 0, text: 0, ai: 0 };
      all.forEach((a) => {
        if (counts[a.type] != null) counts[a.type]++;
        else if (a.type === 'image') counts.work++;
        if (IPM.assetdb.model.isAiAsset(a)) counts.ai++;
      });
      const verifyCount = (v) => all.filter((a) => (a.verify || '待核') === v).length;
      const refs = all.filter((a) => a.refOnly);
      const bytesAll = all.reduce((x, a) => x + (Number(a.size) || 0), 0);
      const used = IPM.assetdb.model.usedOf(all, state.storage);

      const filterChips = [
        chip('mt-ftype', 'all', '全部', F.type === 'all', counts.all),
        chip('mt-ftype', 'work', '作品', F.type === 'work', counts.work),
        chip('mt-ftype', 'album', '相册', F.type === 'album', counts.album),
        chip('mt-ftype', 'award', '奖状', F.type === 'award', counts.award),
        chip('mt-ftype', 'video', '视频', F.type === 'video', counts.video),
        chip('mt-ftype', 'model', '模型', F.type === 'model', counts.model),
        chip('mt-ftype', 'text', '文本', F.type === 'text', counts.text),
        chip('mt-ftype', 'ai', 'AI 生成', F.type === 'ai', counts.ai)
      ].join('');
      const verifyChips = VERIFY_OPTS.map((v) => chip('mt-fverify', v, VERIFY_LABEL[v], F.verify === v, v === 'all' ? all.length : verifyCount(v))).join('');

      const grid = list.length
        ? `<div class="thumbs mt-thumbs">${list.map(tile).join('')}</div>`
        : ui.empty(F.type === 'all' && !F.q ? '还没有材料' : '没有符合条件的材料', '上传作品 / 相册 / 奖状 / 视频 / 模型，或调整筛选条件');

      return `<div class="view mt-view">
        ${ui.head({
        eyebrow: '材料组 · 材料库',
        title: '材料库 <em>上传与核验</em>',
        sub: '作品、相册、奖状、视频、模型统一入库；来源与真实性先登记，再决定能不能进证据柜。',
        tags: [
          ui.chip('已入库 <b>' + all.length + '</b>', ''),
          ui.chip('待核 <b>' + verifyCount('待核') + '</b>', 'amber'),
          ui.chip('参考材料 <b>' + refs.length + '</b>', 'blue'),
          ui.chip('占用 <b>' + U.bytes(bytesAll) + '</b>', '')
        ].join('')
      })}
        <div id="mtDbState">${dbHtml()}</div>
        ${ui.card({
        title: '上传材料',
        hint: 'INDEXEDDB + SHA-256',
        body: formHtml(state)
      })}

        ${ui.card({
        title: '材料库',
        hint: list.length + ' / ' + all.length + ' 件',
        body: `
          <div class="mt-filter-bar">
            <div class="pill-row mt-filters">${filterChips}</div>
            <div class="pill-row mt-filters">${verifyChips}</div>
            <div class="mt-search">
              ${ui.input({ act: 'mt-q', value: F.q, placeholder: '搜索名称 / 来源 / SHA-256 / 证据 ID' })}
              ${ui.btn({ label: '重置', act: 'mt-freset', cls: 'ghost' })}
            </div>
          </div>
          <div class="mt-summary tiny dim">
            当前 ${list.length} 件 · 合计 ${U.bytes(list.reduce((x, a) => x + (Number(a.size) || 0), 0))} ·
            真实占用 ${U.bytes(used.bytes)} / 配额 ${U.bytes(IPM.assetdb.model.quotaOf(state))}（${U.num((used.bytes / IPM.assetdb.model.quotaOf(state)) * 100, 3)}%）
            ${used.voidedBytes ? ' · 其中作废保留 ' + U.bytes(used.voidedBytes) : ''}
          </div>
          ${grid}
        `
      })}

        ${refs.length ? ui.card({
        title: '参考材料（不计入证据充实度）',
        tone: 'amber',
        hint: 'P-MT-02',
        body: refs.map((a) => `<div class="mt-ref-row">
            <span class="ev-id pend">${U.esc(a.id)}</span>
            <span class="grow clamp1">${U.esc(a.name)}</span>
            <span class="tiny dim">缺：${[!a.issuer ? '颁发机构' : '', !a.issuedAt ? '时间' : '', !a.serial ? '编号/链接' : ''].filter(Boolean).join('、') || '—'}</span>
          </div>`).join('')
      }) : ''}

        ${ui.hint('口径（P-MT-01 / P-MT-02 / P-EV-01）',
        `来源三选一（本人原创 / 合作 / AI 辅助）+ AI 参与必须打标；奖状缺机构、时间、编号只作参考材料；材料作废只追加记录，<b>文件与元数据一律保留</b>。`)}
      </div>`;
  },

  mount(el, state) {
    bindDrop(el);
    loadGridThumbs(el);
    refreshDb();
  },

  actions: {
    'mt-goto-storage'(el, ctx) { ctx.go('storage'); return { render: false }; },
    'mt-open'(el, ctx) { openDetail(ctx.state, ctx.data('id')); return { render: false }; },
    'mt-ftype'(el, ctx) { F.type = ctx.data('v') || 'all'; },
    'mt-fverify'(el, ctx) { F.verify = ctx.data('v') || 'all'; },
    'mt-freset'(el, ctx) { F.type = 'all'; F.verify = 'all'; F.q = ''; },
    'mt-reset'(el, ctx) {
      Object.keys(DRAFT).forEach((k) => { if (k !== 'type') DRAFT[k] = ''; });
      DRAFT.evidence = true; DRAFT.source = '本人原创'; DRAFT.aiTool = 'image'; DRAFT.aiLevel = '辅助';
      ui.toast('表单已清空');
    },
    'mt-verify'(el, ctx) {
      const id = ctx.data('id');
      const a = (ctx.state.assets || []).find((x) => x.id === id);
      if (!a) return { render: false };
      if (a.verify === '作废') { ui.toast('作废材料不能再核验（只追加，P-EV-01）', 'err'); return { render: false }; }
      if (a.verify === '已核') { ui.toast('已是已核状态'); return { render: false }; }
      if (a.refOnly) { ui.toast('参考材料不计入证据，不能核验为已核（P-MT-02）', 'err'); return { render: false }; }
      ctx.patch((s) => {
        const t = (s.assets || []).find((x) => x.id === id);
        if (!t) return;
        const from = t.verify;
        t.verify = '已核';
        t.log = t.log || [];
        const entry = IPM.ledger.audit(s, {
          action: 'asset.verify', target: id,
          detail: { from, to: '已核', by: ownerOf(s) }
        });
        t.log.push({ ts: U.ts(), actor: ownerOf(s), action: 'verify', from, to: '已核', ledgerSeq: entry.seq });
      });
      ctx.closeSheet();
      ui.toast('材料已核验（写入审计链）', 'ok');
      return { render: false };
    },
    'mt-correct'(el, ctx) {
      const id = ctx.data('id');
      const a = (ctx.state.assets || []).find((x) => x.id === id);
      if (!a) return { render: false };
      ui.sheet({
        title: '追加更正记录',
        body: `<p class="lede">更正只追加一条记录，<b>不改动原件与元数据</b>（P-EV-01）。</p>
          <label class="field"><span class="label">更正说明</span>
            <textarea class="textarea" data-note rows="3" placeholder="例：颁发机构名称登记有误，应为…（附证据）"></textarea>
          </label>`,
        foot: `${ui.btn({ label: '取消', act: '__close-sheet', cls: 'ghost' })}
               ${ui.btn({ label: '追加更正', act: 'mt-correct-save', cls: 'primary', data: `data-id="${U.esc(id)}"` })}`
      });
      return { render: false };
    },
    'mt-correct-save'(el, ctx) {
      const id = ctx.data('id');
      const sheet = el.closest ? el.closest('.sheet') : null;
      const ta = sheet && sheet.querySelector ? sheet.querySelector('[data-note]') : null;
      const note = ta ? String(ta.value || '').trim() : '';
      if (!note) { ui.toast('请填写更正说明', 'err'); return { render: false }; }
      ctx.patch((s) => {
        const t = (s.assets || []).find((x) => x.id === id);
        if (!t) return;
        const entry = IPM.ledger.audit(s, { action: 'asset.correct', target: id, detail: { note, by: ownerOf(s) } });
        t.log = t.log || [];
        t.log.push({ ts: U.ts(), actor: ownerOf(s), action: 'correct', note, ledgerSeq: entry.seq });
      });
      ctx.closeSheet();
      ui.toast('已追加更正记录', 'ok');
      return { render: false };
    },
    'mt-void'(el, ctx) {
      const id = ctx.data('id');
      const a = (ctx.state.assets || []).find((x) => x.id === id);
      if (!a) return { render: false };
      ctx.confirm({
        title: '作废材料',
        text: '作废后：材料不再计入有效材料，但文件、元数据、SHA-256 与关联证据全部保留；操作会写入审计链，不可撤销（P-EV-01）。',
        hint: '不会删除任何文件或元数据。',
        okText: '确认作废',
        danger: true
      }).then((ok) => {
        if (!ok) return;
        ctx.patch((s) => {
          const t = (s.assets || []).find((x) => x.id === id);
          if (!t) return;
          const from = t.verify;
          t.verify = '作废';
          t.voidedAt = U.ts();
          const entry = IPM.ledger.audit(s, { action: 'asset.void', target: id, detail: { from, to: '作废', by: ownerOf(s), evidenceId: t.evidenceId || '' } });
          t.log = t.log || [];
          t.log.push({ ts: t.voidedAt, actor: ownerOf(s), action: 'void', from, to: '作废', ledgerSeq: entry.seq });
          if (t.evidenceId) {
            const ev = IPM.ledger.evidenceById(s, t.evidenceId);
            if (ev) {
              ev.log = ev.log || [];
              ev.log.push({ ts: t.voidedAt, actor: ownerOf(s), action: 'note', from: ev.status, to: ev.status, ledgerSeq: entry.seq, note: '关联材料 ' + id + ' 已作废（证据仍保留，请追加更正或作废）' });
            }
          }
        });
        ctx.closeSheet();
        ui.toast('已作废（文件与元数据保留）', 'ok');
      });
      return { render: false };
    },
    'mt-download'(el, ctx) {
      const id = ctx.data('id');
      const a = (ctx.state.assets || []).find((x) => x.id === id);
      if (!a || !a.blobKey) { ui.toast('演示数据没有二进制原件'); return { render: false }; }
      if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return { render: false };
      IPM.assetdb.get(a.blobKey).then((blob) => {
        if (!blob) { ui.toast('原件不在本地存储中（可能已刷新，见降级提示）', 'err'); return; }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = a.name || 'asset';
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        ui.toast('已导出原件', 'ok');
      }).catch((e) => ui.toast('导出失败：' + (e && e.message || e), 'err'));
      return { render: false };
    },
    'mt-goto-evidence'(el, ctx) {
      const id = ctx.data('id');
      const a = (ctx.state.assets || []).find((x) => x.id === id);
      ctx.closeSheet();
      ctx.go('evidence');
      if (a && a.evidenceId) ui.toast('证据柜中查找 ' + a.evidenceId);
      return { render: false };
    }
  },

  changes: {
    'mt-files'(el, ctx) {
      const files = el && el.files ? Array.prototype.slice.call(el.files) : [];
      try { el.value = ''; } catch (e) { }
      if (files.length) handleFiles(files, ctx.render);
      // 让 BUSY 状态立刻可见
      return undefined;
    },
    'mt-type'(el, ctx) { DRAFT.type = el.value; DRAFT.req = ''; },
    'mt-source'(el, ctx) { DRAFT.source = el.value; },
    'mt-ailevel'(el, ctx) { DRAFT.aiLevel = el.value; },
    'mt-aitool'(el, ctx) { DRAFT.aiTool = el.value; },
    'mt-dim'(el, ctx) { DRAFT.dim = el.value; DRAFT.req = ''; },
    'mt-req'(el, ctx) { DRAFT.req = el.value; },
    'mt-evidence'(el, ctx) { DRAFT.evidence = !!el.checked; },
    'mt-q'(el, ctx) { F.q = String(el.value || '').trim(); },
    'mt-name'(el, ctx) { DRAFT.name = el.value; return { render: false }; },
    'mt-issuer'(el, ctx) { DRAFT.issuer = el.value; return { render: false }; },
    'mt-issued'(el, ctx) { DRAFT.issuedAt = el.value; return { render: false }; },
    'mt-serial'(el, ctx) { DRAFT.serial = el.value; return { render: false }; },
    'mt-aimodel'(el, ctx) { DRAFT.aiModel = el.value; return { render: false }; },
    'mt-aiprompt'(el, ctx) { DRAFT.aiPrompt = el.value; return { render: false }; },
    'mt-collector'(el, ctx) { DRAFT.collector = el.value; return { render: false }; },
    'mt-owner'(el, ctx) { DRAFT.owner = el.value; return { render: false }; }
  }
  });

  /* ------------------------------------------------------------ 挂载期一次性绑定 */
  function bindDrop(el) {
    if (typeof document === 'undefined') return;
    const zones = el && el.querySelectorAll ? Array.prototype.slice.call(el.querySelectorAll('[data-drop]')) : [];
    zones.forEach((zone) => {
      if (DROP_BOUND.has(zone)) return;
      DROP_BOUND.add(zone);
      const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
      zone.addEventListener('dragenter', (e) => { stop(e); zone.classList.add('is-drag'); });
      zone.addEventListener('dragover', (e) => { stop(e); zone.classList.add('is-drag'); });
      zone.addEventListener('dragleave', (e) => { stop(e); zone.classList.remove('is-drag'); });
      zone.addEventListener('drop', (e) => {
        stop(e);
        zone.classList.remove('is-drag');
        const dt = e.dataTransfer;
        const files = dt && dt.files ? Array.prototype.slice.call(dt.files) : [];
        if (files.length) handleFiles(files, () => { try { IPM.app.render(); } catch (err) { } });
      });
    });
  }

  function loadGridThumbs(el) {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return;
    GRID_URLS.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { } });
    GRID_URLS.length = 0;
    const epoch = ++EPOCH;
    const imgs = el && el.querySelectorAll ? Array.prototype.slice.call(el.querySelectorAll('img[data-blobkey]')) : [];
    imgs.forEach((img) => {
      const key = img.getAttribute('data-blobkey');
      if (!key) return;
      IPM.assetdb.get(key).then((blob) => {
        if (!blob || epoch !== EPOCH) return;
        try {
          const url = URL.createObjectURL(blob);
          GRID_URLS.push(url);
          img.src = url;
        } catch (e) { /* 保留占位图 */ }
      }).catch(() => { });
    });
  }
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
