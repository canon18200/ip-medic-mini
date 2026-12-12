/* ============================================================================
   IP-MEDIC v2 · views/profile-edit.js — 档案采集表（附件一 + 引导卡）
   一张表填完：基本信息 / 五问 / 一件代表作（可上传图片）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;
  const P = () => IPM.data.profile;

  function setPath(obj, path, val) {
    const parts = String(path).split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = val;
  }

  const BOOL_KEYS = ['authSigned', 'qrReady'];

  function fieldRow(f, p) {
    const v = p[f.key];
    const label = `<span class="label">${U.esc(f.label)}${f.req ? '<b class="req">*</b>' : ''}<small>${U.esc(f.hint || '')}</small></span>`;
    if (BOOL_KEYS.includes(f.key)) {
      return `<div class="field pe-field"><span class="label">${U.esc(f.label)}<small>${U.esc(f.hint || '')}</small></span>
        <button class="pe-check${v ? ' on' : ''}" data-act="prof-toggle" data-k="${U.esc(f.key)}">${v ? '✓ 已确认' : '未确认'}</button></div>`;
    }
    if (f.options) {
      return `<div class="field pe-field">${label}${ui.select({ act: 'prof-set', data: `data-k="${U.esc(f.key)}"`, value: v || f.options[0], options: f.options })}</div>`;
    }
    if (f.max) {
      const len = String(v || '').length;
      return `<div class="field pe-field">${label}
        <div class="pe-count ${len > f.max ? 'over' : ''}">${len} / ${f.max} 字</div>
        ${ui.textarea({ act: 'prof-set', data: `data-k="${U.esc(f.key)}"`, value: v, rows: 2, placeholder: f.hint })}</div>`;
    }
    const long = ['q2', 'q3', 'q4', 'q5', 'workNote', 'common'].includes(f.key);
    return `<div class="field pe-field">${label}${long
      ? ui.textarea({ act: 'prof-set', data: `data-k="${U.esc(f.key)}"`, value: v, rows: 2, placeholder: f.hint })
      : ui.input({ act: 'prof-set', data: `data-k="${U.esc(f.key)}"`, value: v, placeholder: f.hint })}</div>`;
  }

  /* 只保留：基本信息 / 五问 / 一件代表作；其余板块已按需求删除 */
  const VISIBLE = ['base', 'five', 'work'];
  const isFilled = (v) => (Array.isArray(v) ? v.length > 0 : (v === true ? true : (v != null && String(v).trim() !== '')));

  function completenessVisible(p, secs) {
    let done = 0, total = 0;
    const missing = [];
    secs.forEach((sec) => sec.fields.forEach((f) => {
      total += f.w || 1;
      if (isFilled(p ? p[f.key] : null)) done += f.w || 1;
      else if (f.req) missing.push({ key: f.key, label: f.label });
    }));
    return { pct: total ? Math.round((done / total) * 100) : 0, done, total, missing };
  }

  function workUploadBlock(state) {
    const n = (state.assets || []).filter((a) => a && a.kind === 'work').length;
    return `<div class="pe-work-up mt3">
      <button class="btn ghost" data-act="prof-work-pick">📎 上传代表作图片</button>
      <input type="file" id="peWorkFile" accept="image/*" hidden>
      <span class="tiny dim">${n ? '已上传 ' + n + ' 张（已入证据柜·待核）' : '上传作品截图 / 现场照片（JPG / PNG）'}</span>
    </div>`;
  }

  function render(state) {
    const p = state.profile || P().seed();
    const secs = P().SECTIONS.filter((sec) => VISIBLE.includes(sec.id));
    const comp = completenessVisible(p, secs);
    const stakes = P().STAIRS;

    const sections = secs.map((sec) => {
      let body = sec.fields.map((f) => fieldRow(f, p)).join('');
      if (sec.id === 'work') body += workUploadBlock(state);
      return ui.card({ title: sec.title, hint: sec.src, body });
    }).join('');

    return `<div class="view">
      ${ui.head({
      eyebrow: '档案 · PROFILE',
      title: '填写我的个人 IP 档案',
      sub: '按《个人 IP 最小档案模板》（附件一）与《定位工作坊引导卡》采集：一人一页，约 15 分钟，不必美化。',
      right: `<a class="btn ghost" href="#/profile">← 回到主页</a>`
    })}

      <div class="card">
        <div class="card-bd">
          <div class="between">
            <div><b>完整度 ${comp.pct}%</b> <span class="tiny dim">必填未完成 ${comp.missing.length} 项</span></div>
            <span class="tiny dim">当前台阶：${U.esc(p.stair || '1.0')} —— ${U.esc(stakes[p.stair || '1.0'] || '')}</span>
          </div>
          <div class="bar mt2"><i style="width:${comp.pct}%"></i></div>
          ${comp.missing.length ? `<div class="pe-missing">待补：${comp.missing.slice(0, 8).map((m) => `<span class="tag">${U.esc(m.label)}</span>`).join(' ')}</div>` : `<div class="pe-missing ok">必填项已齐，可以去主页看效果了。</div>`}
        </div>
      </div>

      ${sections}

      ${ui.hint('红线', '档案内容归你本人所有，可随时修改或撤回；学校只在授权范围内使用。AI 只做表达重构，不代写经历。', 'warn')}
      <div class="btn-row">
        ${ui.btn({ label: '保存（已自动写入本机）', act: 'prof-save', cls: 'primary' })}
        ${ui.btn({ label: '导出档案 JSON', act: 'prof-export-edit', cls: 'ghost' })}
        ${ui.btn({ label: '回到个人 IP 页 →', act: 'go', data: 'data-view="profile"', cls: 'ghost' })}
      </div>
    </div>`;
  }

  IPM.registerView({
    id: 'profile-edit', title: '档案采集', short: '编辑档案', icon: '档',
    render: (state) => render(state),
    mount(el, state) {
      const input = document.getElementById('peWorkFile');
      if (!input) return;
      input.addEventListener('change', async () => {
        const file = (input.files || [])[0];
        if (!file) return;
        try {
          const rec = await IPM.assetdb.put(file, { name: file.name, mime: file.type });
          IPM.store.patch((st) => {
            const entry = IPM.ledger.addEvidence(st, {
              module: 'materials', name: '代表作图片：' + file.name, kind: '作品材料',
              dim: 'visual', note: '档案 · 一件代表作 上传', assets: [rec.key]
            });
            st.assets = st.assets || [];
            st.assets.push({
              key: rec.key, name: file.name, size: rec.size, mime: file.type || rec.mime,
              sha256: rec.sha256, evidenceId: entry.id, kind: 'work'
            });
          });
          IPM.ui.toast('代表作图片已上传，并记入证据柜（待核）', 'ok');
          IPM.app.render();
        } catch (e) { IPM.ui.toast('上传失败：' + (e && e.message || e), 'err'); }
        input.value = '';
      });
    },
    inputs: {
      'prof-set'(el, ctx) {
        const k = ctx.data('k');
        if (!k) return;
        ctx.state.profile = ctx.state.profile || P().seed();
        const val = el.type === 'number' ? Number(el.value) || 0 : el.value;
        setPath(ctx.state.profile, k, val);
        IPM.store.save();
        return { render: false };
      }
    },
    changes: { 'prof-set'() { return { render: true }; } },
    actions: {
      'prof-work-pick'(el, ctx) {
        const input = document.getElementById('peWorkFile');
        if (input) input.click();
      },
      'prof-toggle'(el, ctx) {
        const k = ctx.data('k');
        if (!k) return;
        const p = ctx.state.profile = ctx.state.profile || P().seed();
        const cur = k.split('.').reduce((o, part) => (o == null ? o : o[part]), p);
        setPath(p, k, !cur);
        IPM.store.save();
      },
      'prof-add-material'(el, ctx) {
        const p = ctx.state.profile = ctx.state.profile || P().seed();
        p.materials = p.materials || [];
        p.materials.push({ what: '', fast: false, asked: false, proof: false, times: 0 });
        IPM.store.save();
      },
      'prof-del-material'(el, ctx) {
        const i = Number(ctx.data('i'));
        const p = ctx.state.profile = ctx.state.profile || P().seed();
        if (p.materials && p.materials[i]) { p.materials.splice(i, 1); IPM.store.save(); }
      },
      'prof-save'(el, ctx) {
        ctx.state.onboarding = ctx.state.onboarding || {};
        ctx.state.onboarding.profileDone = true;
        IPM.store.save();
        ctx.toast('已保存到本机（localStorage）', 'ok');
      },
      'prof-export-edit'(el, ctx) {
        const p = ctx.state.profile || {};
        IPM.ui.download('IP-档案-' + (p.name || 'me') + '-' + U.day() + '.json',
          JSON.stringify({ system: 'IP-MEDIC · 档案采集（附件一）', generatedAt: U.ts(), profile: p, completeness: P().completeness(p) }, null, 2));
        ctx.toast('已导出档案 JSON', 'ok');
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
