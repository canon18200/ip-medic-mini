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

  /* 2026-12-17：基本信息 · 上传头像（存 profile.avatar 的 dataURL；个人 IP 页头像优先显示它） */
  function avatarUploadBlock(p) {
    const has = !!(p && p.avatar);
    return `<div class="pe-ava">
      <span class="pe-ava-prev">${has ? `<img src="${U.attr(p.avatar)}" alt="头像预览">` : `<span>${U.esc(((p && p.name) || '我').slice(0, 1))}</span>`}</span>
      <span class="pe-ava-tx"><b>头像</b><i>${has ? '已上传，个人 IP 页会显示这张头像' : '上传后显示在个人 IP 页'}</i></span>
      <button type="button" class="btn ghost pe-ava-btn" data-act="prof-avatar-pick">${has ? '更换头像' : '上传头像'}</button>
      <input type="file" id="peAvatarFile" accept="image/*" hidden>
      ${has ? '<button type="button" class="pe-ava-clr" data-act="prof-avatar-clear">移除</button>' : ''}
    </div>`;
  }

  /* 读成 dataURL；尽量用 canvas 缩到 320px 以内（省 localStorage），失败就用原 dataURL */
  function readAvatar(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('没有选择文件'));
      if (!/^image\//i.test(file.type || '')) return reject(new Error('请选择图片文件（JPG / PNG / WebP）'));
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ''));
      fr.onerror = () => reject(new Error('读取图片失败'));
      fr.readAsDataURL(file);
    }).then((dataUrl) => new Promise((resolve) => {
      try {
        if (typeof Image === 'undefined' || typeof document === 'undefined' || !document.createElement) return resolve(dataUrl);
        const img = new Image();
        img.onload = () => {
          try {
            const max = 320;
            const k = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round((img.width || 1) * k));
            const h = Math.max(1, Math.round((img.height || 1) * k));
            const cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            const cx = cv.getContext && cv.getContext('2d');
            if (!cx) return resolve(dataUrl);
            cx.drawImage(img, 0, 0, w, h);
            const out = cv.toDataURL('image/jpeg', 0.86);
            resolve(out && out.length < dataUrl.length ? out : dataUrl);
          } catch (e) { resolve(dataUrl); }
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
      } catch (e) { resolve(dataUrl); }
    }));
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

    const sections = secs.map((sec) => {
      let body = sec.fields.map((f) => fieldRow(f, p)).join('');
      if (sec.id === 'base') body = avatarUploadBlock(p) + body;
      if (sec.id === 'work') body += workUploadBlock(state);
      return ui.card({ title: sec.title, hint: sec.src, body });
    }).join('');

    /* 2026-12-17：按要求删除顶部说明文字 / 完整度卡，页面直接从「基本信息」开始 */
    return `<div class="view">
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
      if (input) input.addEventListener('change', async () => {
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

      /* 2026-12-17：基本信息 · 上传头像 → profile.avatar（dataURL），个人 IP 页立即生效 */
      const av = document.getElementById('peAvatarFile');
      if (av) av.addEventListener('change', async () => {
        const file = (av.files || [])[0];
        if (!file) return;
        try {
          const url = await readAvatar(file);
          IPM.store.patch((st) => {
            st.profile = st.profile || P().seed();
            st.profile.avatar = url;
          });
          IPM.ui.toast('头像已上传，会显示在个人 IP 页', 'ok');
          IPM.app.render();
        } catch (e) { IPM.ui.toast('上传失败：' + (e && e.message || e), 'err'); }
        av.value = '';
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
      'prof-avatar-pick'(el, ctx) {
        const input = document.getElementById('peAvatarFile');
        if (input) input.click();
      },
      'prof-avatar-clear'(el, ctx) {
        const p = ctx.state.profile = ctx.state.profile || P().seed();
        p.avatar = '';
        IPM.store.save();
        ctx.toast('已恢复默认头像', 'ok');
      },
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
