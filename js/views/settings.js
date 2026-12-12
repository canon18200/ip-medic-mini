/* ============================================================================
   IP-MEDIC v2 · views/settings.js — 设置与数据（Lead）
   ========================================================================== */
(function (IPM) {
  'use strict';
  const U = IPM.util, ui = IPM.ui;

  function view(state) {
    const tb = state.storage && state.storage.quotaBytes ? state.storage.quotaBytes : IPM.store.TB;
    const used = (state.assets || []).reduce((a, x) => a + (Number(x.size) || 0), 0);
    return `<div class="view">
      ${ui.head({
      eyebrow: '设置 · SETTINGS',
      title: '系统设置与数据',
      sub: '本地演示版：数据存于本机（localStorage 存状态、IndexedDB 存文件），不上传任何服务器。'
    })}

      ${ui.card({
      title: '个人档案',
      hint: '用于报告与导出署名',
      body: `<div class="stack tight">
          <div class="field"><span class="label">姓名</span>${ui.input({ act: 'meta', data: 'data-k="owner"', value: state.meta.owner })}</div>
          <div class="field"><span class="label">院系 / 身份</span>${ui.input({ act: 'meta', data: 'data-k="college"', value: state.meta.college })}</div>
          <div class="field"><span class="label">项目 / IP 名</span>${ui.input({ act: 'meta', data: 'data-k="project"', value: state.meta.project })}</div>
          <div class="kv"><span class="k">IP 编号</span><span class="v">${U.esc(state.meta.ipId || '—')}</span></div>
          <div class="kv"><span class="k">创建 / 更新</span><span class="v">${U.esc(state.meta.createdAt || '')} → ${U.esc(state.meta.updatedAt || '')}</span></div>
        </div>`
    })}

      ${ui.card({
      title: '数据操作',
      hint: '本地存储',
      body: `<div class="stack tight">
          ${ui.btn({ label: '导出全量数据 JSON（含证据链与账本）', act: 'exportAll', cls: 'primary block' })}
          <div class="grid2">
            ${ui.btn({ label: '载入示例数据', act: 'demo', cls: '' })}
            ${ui.btn({ label: '清空重来', act: 'reset', cls: 'danger' })}
          </div>
          ${ui.btn({ label: '仅清空本机文件（IndexedDB，保留证据元数据）', act: 'clearBlobs', cls: 'ghost block' })}
          <div class="kv"><span class="k">空间配额</span><span class="v">${U.bytes(tb)}</span></div>
          <div class="kv"><span class="k">已登记材料</span><span class="v">${U.bytes(used)} / ${(state.assets || []).length} 个</span></div>
          <span class="help">清空/重置会写入审计记录；证据本身不可删除，只能追加作废（P-EV-01）。</span>
        </div>`
    })}

      ${ui.card({
      title: '移动端与小程序',
      hint: 'PWA / 微信',
      body: `${ui.hint('已支持', '本页为移动优先的 App 形态：底部 4 个标签页（个人 IP 页 / 证据库 / IP 体检 / IP 社区），页内上方是板块栏；手机浏览器打开后「添加到主屏幕」即为全屏 PWA（manifest + safe-area + 44px 触控区）。')}
        <div class="stack tight mt3">
          <div class="kv"><span class="k">小程序访问</span><span class="v">见「1TB 空间」页的接入说明</span></div>
          <div class="kv"><span class="k">上传能力</span><span class="v">需 HTTPS 域名 + 备案（小程序端）</span></div>
          <div class="kv"><span class="k">重计算</span><span class="v">小程序端只读复算结果，重计算在服务端</span></div>
        </div>
        ${ui.btn({ label: '查看小程序接入说明 →', act: 'go', data: 'data-view="storage"', cls: 'block ghost mt2' })}`
    })}

      ${ui.card({
      title: '模块清单',
      hint: '3 标签页 · 板块导航',
      body: `<div class="stack">
          ${IPM.nav.TABS.map((t) => `<div>
            <div class="between" style="padding:4px 0">
              <span class="mono tiny" style="letter-spacing:.14em;color:var(--muted-2)">${U.esc(t.name)} · ${t.sections.length} 个板块</span>
              <a class="tiny" href="#/${IPM.nav.defaultView(t.id)}">进入 →</a>
            </div>
            <div class="st-modules">
              ${t.sections.map((s) => `<a href="#/${IPM.nav.sectionDefaultView(s)}">${U.esc(s.label)}${s.views.length > 1 ? `（${s.views.length}）` : ''}</a>`).join('')}
            </div>
          </div>`).join('')}
        </div>`
    })}

      ${ui.card({
      title: '关于',
      hint: 'v2.0',
      body: `<div class="stack tight">
          <div class="li-t">IP-MEDIC · 个人 IP 矩阵体检与孵化系统</div>
          <div class="li-s">把 IP 打造从凭感觉变成可计算、可留痕、可判定。六大核心功能 + AIGC 工坊 + 材料上传 + 征集组队 + 1TB 空间 + 移动优先。</div>
          <div class="hr"></div>
          <div class="tiny dim mono" style="letter-spacing:.1em">验收三件事</div>
          <div class="stack tight">
            <div class="kv"><span class="k">A1 指数可被第三方复算</span><span class="v">tools/recompute.mjs</span></div>
            <div class="kv"><span class="k">A2 标红可追溯到原理</span><span class="v">${IPM.data.PRINCIPLES.length} 条原理库</span></div>
            <div class="kv"><span class="k">A3 退回条件真正被执行</span><span class="v">账本 ${(state.ledger || []).length} 条</span></div>
          </div>
          ${ui.hint('红线', 'AI 只做表达重构与诊断，不得代写人设与经历；证据只追加不可篡改；标红未清零不得推进。', 'warn')}
        </div>`
    })}
    </div>`;
  }

  IPM.registerView({
    id: 'settings', title: '设置', short: '设置', icon: '设', group: 'more', moreGroup: '设置',
    render: (state) => view(state),
    inputs: {
      meta(el, ctx) {
        const k = ctx.data('k');
        ctx.state.meta[k] = el.value;
        IPM.store.save();
        return { render: false };
      }
    },
    changes: { meta() { return { render: true }; } },
    actions: {
      exportAll(el, ctx) {
        const s = ctx.state;
        const pkg = {
          system: 'IP-MEDIC v2 · 全量数据', generatedAt: U.ts(),
          meta: s.meta,
          checks: {
            evidenceChain: IPM.ledger.verifyEvidence(s),
            auditChain: IPM.ledger.verifyAudit(s),
            verdict: IPM.engine.metrics.globalVerdict(s).status
          },
          sixdim: s.sixdim, evidence: s.evidence, assets: s.assets, ledger: s.ledger,
          decompose: s.decompose, indexCalc: s.indexCalc, canvas: s.canvas, fourbody: s.fourbody,
          failure: s.failure, workflow: s.workflow, studio: s.studio, collab: s.collab,
          storage: s.storage, hub: s.hub, aiLog: s.aiLog
        };
        ui.download(`IP-MEDIC-全量数据-${s.meta.owner}-${U.day()}.json`, JSON.stringify(pkg, null, 2));
        ctx.toast('已导出全量数据（可直接用于复算与备份）', 'ok');
      },
      demo(el, ctx) {
        ctx.confirm({ title: '载入示例数据？', text: '当前编辑会被覆盖（示例数据用于演示与复算验证）。', okText: '载入示例' })
          .then((ok) => { if (ok) { IPM.store.reset('demo'); ctx.toast('已载入示例数据', 'ok'); } });
      },
      reset(el, ctx) {
        ctx.confirm({ title: '清空全部数据？', text: '将清空采信、证据、画布、流程等全部内容，并在账本留下一条「清空」记录。证据不可恢复。', okText: '确认清空', danger: true })
          .then((ok) => { if (ok) { IPM.store.reset('empty'); ctx.toast('已清空，可重新开始'); } });
      },
      clearBlobs(el, ctx) {
        ctx.confirm({ title: '清空本机文件？', text: '只删除 IndexedDB 里的二进制文件，证据元数据与哈希链保留。', okText: '清空文件' })
          .then(async (ok) => {
            if (!ok) return;
            try { await IPM.assetdb.clear(); ctx.toast('本机文件已清空（证据元数据保留）', 'ok'); }
            catch (e) { ctx.toast('清空失败：' + e.message, 'err'); }
          });
      }
    }
  });
})(typeof globalThis !== 'undefined' ? (globalThis.IPM = globalThis.IPM || {}) : (this.IPM = this.IPM || {}));
