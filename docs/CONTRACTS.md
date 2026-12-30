# IP-MEDIC v2 · 开发契约（团队成员必读）

> 一份文档解决 90% 的协作问题。开工前通读；有疑问先问 Lead（send_message target="lead"），不要擅自改核心文件。

## 0. 目录与所有权

```
IP-MEDIC/
  index.html                  ← Lead 所有（脚本/样式顺序固定，不要改）
  css/tokens.css base.css components.css shell.css   ← Lead 所有（不要改）
  css/views/<组>.css          ← 各组自己维护（只写自己那一个文件）
  js/core/                    ← Lead 所有（util/hash/ledger/store/ui/registry/boot）
  js/data/principles.js dims.js                     ← Lead 所有（原理库、六维定义）
  js/engine/sixdim.js metrics.js                    ← Lead 所有（口径与公式，只读调用）
  js/engine/workflow.js                             ← 流程组维护（WF-1.0）
  js/engine/aigc.js collab.js                       ← 创作与协作组维护
  js/views/<view>.js          ← 各组自己维护（一个视图一个文件）
  tools/recompute.mjs         ← Lead 所有（第三方复算 CLI）
  tests/smoke.mjs             ← Lead 所有（自动化冒烟测试，随时可跑）
```

**写作用域**：只改「你自己负责的视图 .js + 一个组级 css + 引擎里属于你的文件」。禁止改别人的文件和 Lead 的核心文件；确实需要核心改动（例如要一个新的 ui 组件），发消息给 Lead。

## 1. 怎么跑

- 浏览器直接打开 `IP-MEDIC/index.html`（`file://` 也能跑，无构建、无依赖）。
- 命令行自检（每次提交前必须跑）：
  ```
  node "IP-MEDIC/tests/smoke.mjs"
  ```
  它会：校验 SHA-256 实现 → 载入示例状态 → 校验两条哈希链 → 渲染全部 17 个视图 → 跑指标与门禁 → 输出 PASS/FAIL 与失败堆栈。
- 移动优先：主要按 390×844 设计；≥900px 自动切桌面（左侧竖导航）。

## 2. 状态（state）形状

`IPM.store.state` 是唯一数据源。**只能这样写**：

```js
IPM.store.patch((s) => { s.hub.revisit.push({...}); });   // 自动持久化 + 重渲染
```

- 读：`const s = IPM.store.state;`（不要长期持有对象引用做缓存判断）
- 订阅：`IPM.store.subscribe((s, meta) => {...})`（一般不需要，registry 已统一重渲染）
- 重置：`IPM.store.reset('demo')` / `reset('empty')`
- 演示：控制台 `IPM.demo()` / `IPM.reset()`

字段：

| 字段 | 说明 |
|---|---|
| `meta` | `{owner, college, project, ipId, createdAt, updatedAt, demo}` |
| `sixdim` | `{视觉/兴趣/能力/人格/资源/潜力}` → `{self{}, other{verifier,scores}, behavior{}, sliders{}, invests{}}`（用 `IPM.engine.sixdim.dimState(s,id)` 拿，别自己造） |
| `evidence[]` | 证据（只追加）：`{id, dim, req, name, kind, collector, status:'已核'|'待核'|'作废', ts, assets[], ai, sealed{seq,prevHash,hash,ts,content}, log[]}`。**新增/改状态必须走 `IPM.ledger.addEvidence` / `setEvidenceStatus`** |
| `assets[]` | 材料/生成物元数据：`{id, type:'work'|'album'|'award'|'image'|'video'|'model'|'text', name, mime, size, origin:'upload'|'ai', thumb, tags[], verify, source, ai:{tool,model,prompt}, evidenceId}` |
| `ledger[]` | 审计链：`{seq, ts, actor, action, target, detail, prevHash, hash}`（只追加，`IPM.ledger.audit`） |
| `decompose` | `{cases:[{id,ts,claim,trapType,mapping{source,target,shared,broken},verdict,hypothesis,principles[],evidenceIds[],status}], activeId}` |
| `indexCalc` | `{cases:[{id,ts,input,result,frozen:{at,hash,formulaId}}], activeId}`；`result` 必须是 `IPM.engine.metrics.idiotIndex(input)` 的返回值 |
| `canvas` | `{cells:{L1..L5:{text,principles[],evidenceIds[],status}}, frozen:{at,hash}|null, revisions[]}` |
| `fourbody` | `{stage:'personal'|'content'|'product'|'org', history:[{ts,action,from,to,gate,ok,reason}]}` |
| `failure[]` | `{id,ts,title,sections{hypothesis,action,evidence,attribution}, externalConfirm{by,at,ok}, status:'open'|'closed', principleHits[], evidenceIds[]}` |
| `workflow` | `{startedAt, currentWeek, status:'not-started'|'active'|'returned'|'done', config{weeks:6,passLine}, weeks:[{id,name,goal,deliverable,status,reviewedAt}], gateLog[]}` |
| `studio` | `{jobs:[{id,tool:'text'|'image'|'video'|'model',prompt,at,status,model,output,cost,assetId,origin}], policy}` |
| `collab` | `{tasks:[{id,title,owner,ownerId,goal,roles[{role,need,joined}],reward,deadline,status,requirements[],deliverables[],principles[],applicants[]}], teams:[{id,taskId,name,members[],owner,createdAt,status,chat[]}]}` |
| `storage` | `{quotaBytes, objects:[{assetId,bytes,tier}], archivedBytes}` |
| `hub` | `{revisit:[{id,orderId,score:1-5,at,by}], orders:[{id,customerId,amount,at}]}` ← 四项指标的数据源 |
| `aiLog[]` | `{ts, dim, prompt, blocked}` ← AI 越权审计 |
| `featured[]` | 代表作：证据 ID 数组，**上限 3**（`IPM.profilePage.FEATURED_MAX`）。只存 ID，**不写进证据记录**，因此不改动 sealed 内容与哈希链。**还没设置过（不是数组）时默认取作品区前 3 件**；一旦手动设置过就完全按数组来（空数组也认）。用 `IPM.profilePage.isFeatured(state, id)` / `featuredIds(state)` / `featuredIsDefault(state)` 判断 |
| `ui` | `{view, param, tab{}, filter{}}` |

演示数据里已有一套完整示例（六维 + 8 条证据 + 1 个指数案例 + 画布 + 四体 + 六周 + 复购/回访 + 2 份失败报告 + 3 条 AIGC 记录 + 2 个征集任务 + 1 个团队）。**不要清空它们**，你的视图要能直接渲染这套数据。

## 3. 视图注册（核心契约）

> **导航（2026-12-12 改名）**：底部 4 个标签页 —— **个人 IP 页**（`#/profile`）/ **证据库**（`#/sixdim-form`）/ **IP 体检**（`#/dims`）/ **IP 社区**（`#/collection`），页内是板块栏。
> IP 社区板块只有 `collection` 一个视图（账号主页 `public` / 作品详情 `pubwork` 作为 alias 挂在它下面，**不再有「IP 集合 / 公开主页」二级标签**）。
> 信息架构集中在 `js/core/navigation.js`（`IPM.nav`：TABS → sections → views），Dock、板块栏、二级切换、桌面侧栏、抽屉 sitemap 都由它生成。
> 视图里的 `group / dock / moreGroup` 字段**已不再决定导航位置**；新增视图必须同时在 `navigation.js` 里登记（否则不会出现在任何导航里，只能靠 hash 直达）。
> 样式：`css/tokens.css`（暖米绿浅色令牌）+ `css/theme.css`（**最后加载**，组件级覆盖）。设计规范见 `docs/设计规范.md`；改样式只动这两个文件，不要改排版与功能。

```js
IPM.registerView({
  id: 'index-calc',            // 路由 #/index-calc
  title: '白痴指数',            // 顶栏标题
  short: '指数',                // 底部/侧栏短标签
  icon: '指',
  group: 'more',                // 'dock' 进底部 5 个主标签；'more' 进抽屉；'hidden' 不进导航
  dock: 3,                      // group='dock' 时的顺序 1..5
  moreGroup: '检测与画布',       // group='more' 时的抽屉分组名
  badge: (s) => '2',            // 可选：角标
  render(state, param) { return '<div class="view">…</div>'; },
  mount(el, state, param) { /* 可选：DOM 就绪后（画布/输入框聚焦等） */ },
  actions: {                    // 点击 [data-act="name"]
    'save'(el, ctx) { ctx.patch((s) => { … }); return { render: false }; }
  },
  inputs: { 'range'(el, ctx) { …; return { live: true }; } },   // input 事件
  changes: { 'select'(el, ctx) { … } }                          // change 事件
})
```

`ctx` = `{state, el, view, param, go, render, patch, toast, sheet, closeSheet, confirm, audit, data(k)}`

约定：
- 动作返回 `{render:false}` 表示不重渲染（例如只改了输入框缓存）；普通动作默认会重渲染整个视图。
- 输入框在 `inputs` 里处理并返回 `{live:true}` 时只刷新 `[data-live]` 数值，不重渲染（防止拖动滑块丢焦点）。
- 事件全部是文档级委托，**不要在视图里 `addEventListener`**（`mount` 里做一次性初始化可以，但要防重复绑定）。
- 所有按钮/输入加 `data-act`，需要携带数据用 `data-*`，用 `ctx.data('id')` 读取。

## 4. UI 组件库（`IPM.ui`，只返回 HTML 字符串）

| 方法 | 说明 |
|---|---|
| `ui.head({eyebrow,title,sub,tags,right})` | 页面头（title 可含 HTML，如 `<em>` 高亮） |
| `ui.card({title,hint,body,foot,tone,ink,tight,flush,cls,id})` | 卡片；`tone: 'red'|'amber'|'green'|'blue'` 左侧色条 |
| `ui.kpi({label,value,unit,sub,tone})` / `ui.stat({label,value,tone})` | 大数字 |
| `ui.meter({label,value,max,tone,display,thin})` | 进度条 |
| `ui.bars(items,{max})` | 条形图列表 `items:[{label,value,max,display,hi,mark}]` |
| `ui.radar(items,size,{label})` | 雷达图；每项带 `validity` / `quantity` / `quality`（0–100）时画三条线：蓝=有效性、绿=数量、红=质量，并把三个分数（只显示数字，蓝/绿/红）写在每个概念旁边；只带 `value` 时退回单线。`ui.radarRules()` 是图例，只输出三项「色条 + 名称」，不含解释性文字，**三项横排**（`.radar-rules` 是 flex + `justify-content:center`，`.rr-row` 是 `inline-flex`），桌面与手机都同一行 |
| `ui.donut({value:0-1,label,display,caption,tone,size})` | 环形 |
| `ui.kv([{k,v}])` | 键值行（v 可为 HTML） |
| `ui.chip(text,tone)` `ui.badge(text,tone)` `ui.tag(text,tone)` `ui.dot(tone)` | 小标签 |
| `ui.empty(text,hint)` `ui.hint(label,text,kind)`（kind: `warn|err|ok`） | 空态/提示 |
| `ui.field({label,input,help,helpKind,required})` `ui.input()` `ui.textarea()` `ui.select()` `ui.range()` | 表单 |
| `ui.btn({label,act,data,cls,block,disabled})` `ui.btnRow([...])` | 按钮（`cls`: `primary|blue|ghost|danger|ok|sm|icon`） |
| `ui.trace(alert,{review})` | **标红追溯链**（触发规则→原理 ID→证据缺口→整改动作→复核记录） |
| `ui.steps([{no,title,desc,state:'done'|'now'|'lock',badge}])` | 步骤/阶段 |
| `ui.toast(msg,kind)` `ui.sheet({title,body,foot,onMount})` `ui.closeSheet()` `ui.confirm({title,text,okText,danger})` `ui.download(name,text,mime)` | 交互 |

**禁止**自己发明视觉风格：颜色只用 CSS 变量（`var(--ink/--paper/--blue/--red/--amber/--green/--muted)`），间距用 `--sp-*`，字号沿用 base.css 的类（`.h1/.h2/.h3/.lede/.mono/.small/.tiny`）。新样式写进你组内的 css 文件，且只作用于你自己的类前缀（例：`.idx-*`、`.wf-*`）。

## 5. 账本与引擎（只读取用）

```js
IPM.ledger.addEvidence(state, {dim,req,name,kind,collector,status,ts,assets,ai,module})  // → 记录（含 sealed 哈希）
IPM.ledger.setEvidenceStatus(state, id, '已核'|'作废', {note})                            // 状态只能这样改
IPM.ledger.audit(state, {action,target,detail})                                          // 追加审计
IPM.ledger.verifyAudit(state) / verifyEvidence(state)                                    // {ok,count,brokenAt}
IPM.ledger.verified(state) / evidenceById(state,id) / countAction(state,action)

IPM.engine.sixdim.analyzeAll(state)   // {dims[], reds[], ambers[], completeness, evidenceCount, status, potential, ...}
IPM.engine.sixdim.analyzeDim(state, dim)  // {c, reqs[], completeness, alerts[], reds, ambers, status, read}
IPM.engine.sixdim.ctxFor(state, dim)
IPM.engine.metrics.idiotIndex(input)  // 白痴指数（口径见下）
IPM.engine.metrics.fourMetrics(state) // {materialRatio, revisit, repurchase, failureClose, facts}
IPM.engine.metrics.gate(gateId, facts) / gates(state) / gateFacts(state)
IPM.engine.metrics.globalVerdict(state) // {status:'退回'|'观察'|'通过', reasons[]}
IPM.engine.workflow.weekMeta(state) / checkpoint(state, metrics)
```

**公式不许在视图里重新实现**：任何数字都从上面这个 engine 拿，否则第三方复算会对不上。

### 共享主页骨架（2026-12-12 起）

IP 主页、IP 社区里的账号主页、证据柜卡片、两类作品详情页都由 `js/views/profile.js` 导出的 `IPM.profilePage` 渲染，**不要再各写一套排版**：

```js
IPM.profilePage.heroHtml(p, meta)        // 顶部：左头像+名称+简介；右 meta = [[图标名, 文本], ...]
IPM.profilePage.statsHtml(stats)         // 顶部数据通栏：[[图标名, 数值, 名称], ...]，每项 = 图标 + 文字 + 数值（无背景色）
IPM.profilePage.radarCard({items, overall, status, tone, hint, chips, id, size})
IPM.profilePage.archiveCard({title, hint, pct, groups:[{title, rows:[[k,v]]}], actions, id})  // groups 现为 基本信息 / 五问 两组
IPM.profilePage.archiveGroups(p)         // 档案两组 + 8 个行名；账号主页也用它（缺的项显示「—」）
IPM.profilePage.worksSection({title, hint, cards, empty}) / cardsGrid(cards)
IPM.profilePage.card({href, cover, title, brief, meta}) / coverHtml({media, isVid, seq, text, title, featured})
IPM.profilePage.workCard(feedItem, href, state)  // 证据柜一条证据 → 小红书卡片；传 state 才会渲染代表作红色徽标 .xg-feat
IPM.profilePage.detailHtml({...})         // 小红书内容页：左图右文，窄屏图上文下
IPM.profilePage.hydrateMedia(el)          // 把 [data-ak] 换成真实图片 / 视频
IPM.profilePage.shareUrl(hash) / copyShare(ctx, text, hash) / openQr(p, url)
IPM.profilePage.featuredIds(state) / isFeatured(state, id) / featBadge() / FEATURED_MAX  // 代表作（上限 3；未设置过时默认取作品区前 3 件）
IPM.profilePage.featuredIsDefault(state) / defaultFeaturedIds(state)
IPM.evidenceOps(state, rec)               // 作品详情页里的「证据链与核验」块（ev-verify / ev-correct / ev-void）
```

导出档案：`prof-export`（弹出 sheet）→ `prof-export-img`（PNG）/ `prof-export-pdf`（单页 PDF）。零依赖实现（canvas 绘制 + 自写 PDF 封装），不用 `window.print()`、不联网。
代表作设置：`js/views/evidence.js` 的 `featuredBlock(state)`（证据柜 + 证据输入两页）+ 动作 `feat-toggle`，超 3 个时 toast 提示。
雷达卡片：`.ipg-card.ipg-radar` 与 `.dims-radar-card` 都是卡片形式（`border-radius:var(--r-m)`，上下左右都留间距），底色为深藏青渐变（`--radar-1` → `--radar-2`）。`.ipg-stats` 是唯一的通栏元素（`width:100vw; margin:4px calc(50% - 50vw) 0; background:transparent`），所以 `.ipg` 必须 `overflow:visible`、`.stage` 必须 `overflow-x:hidden`，否则通栏会被裁切或出横向滚动条。
样式规范：全部设计令牌在 `css/tokens.css`，组件覆盖在 `css/theme.css`（最后加载），规范文档 `docs/设计规范.md`。改样式只改这两处；**语义绿（徽标 / 标签 / 按钮 / 提示）用 `--green` / `--green-ink`，不要挂在 `--accent` 上**（主色是蓝）。深色按钮用 `.btn.ink`（写入 / 保存类落库动作），主按钮用 `.btn.primary`（蓝）。
社区分类标签的拖动挂载在 `collection` 视图的 `mount`：**不要在 `pointerdown` 里 `setPointerCapture`**——指针被容器捕获后，`click` 的目标会从按钮变成容器，按钮上的 `data-act` 就收不到点击（点标签不切换列表）。只有拖动超过 4px 阈值后才捕获指针，并用时间窗吞掉拖动结束那一下的 click。
IP 主页 / 账号主页 / 公开作品详情不渲染一级板块栏（`registry.js` 的 `HIDE_SUBNAV`）。
MBTI：`IPM.sixdimForm.MBTI`（12 题，四个维度各 3 道）、`MBTI_PAIRS`、`mbtiType(f)`（多数票）、`mbtiDone(f)`。

视图：`#/profile`（我的主页，单页无标签页）、`#/work/<证据ID>`、`#/public/<账号ID>`、`#/pubwork/<账号ID>.<序号>`。

### 白痴指数口径（IDX-1.0，验收考点）
- `A`＝成交价，`B`＝对标基准价（≥3 个同规格、无 IP 加成样本的中位数），`M`＝真材料投入（各类目金额之和，**医美不计入**），`P`＝A−B，`II`＝P÷M。
- 判定带：II<1 红（溢价不足，P-ID-02）；1–1.8 琥珀（偏薄）；1.8–4.5 绿（健康）；>4.5 琥珀（异常，需大样本，P-ID-03）；样本<3 不得判定；医美计入 → 口径违规。
- 每次计算必须「冻结」：`{at, hash: IPM.hash.sha256(IPM.util.canon(input)), formulaId: result.formulaId}` 写入 case，并 `ledger.audit({action:'index.freeze', ...})`。
- 页面必须有「导出复算包」按钮：下载 JSON（含 formulaId、input、values、checks、冻结哈希），可交给 `node IP-MEDIC/tools/recompute.mjs <文件>` 独立复算。

## 6. 验收三件事（每个模块都要对得上）

1. **指数可被第三方复算**：导出包 + `tools/recompute.mjs` 能跑通并 PASS。
2. **标红项可追溯到原理**：每条标红/黄码必须显示 `ui.trace()` 五段链，原理 ID 必须存在于 `IPM.data.PRINCIPLES`。
3. **退回条件真正被执行**：不满足条件时推进按钮必须失效，并写入 `ledger` 的 `gate.reject` / `workflow.return` 记录；不允许「强制通过」。

## 7. 各组负责范围（详见各自任务卡）

| 组 | 视图 | 引擎/工具 | CSS |
|---|---|---|---|
| Lead | dims(体检，含原总览内容 + dim 详情) / principles / audit / settings / **navigation**(信息架构) | core/*, sixdim.js, metrics.js, tools/recompute.mjs, tests/*.mjs | dims.css, misc.css |
| 检测组 | decompose（拆解器）/ index-calc（白痴指数）/ canvas（IPC 五层画布） | — | views/core-metrics.css |
| 流程组 | fourbody（四体裂变）/ workflow（六周引擎）/ failure（失败报告） | engine/workflow.js（可扩展） | views/process.css |
| 材料组 | evidence（证据柜）/ materials（材料库·上传）/ storage（1TB 空间） | core/assetdb.js（IndexedDB） | views/assets.css |
| 创作组 | studio（文生文/图/视频/模型）/ collab（征集任务与组队） | engine/aigc.js、engine/collab.js | views/growth.css |

> 导航归属（2026-12-12 改名）：dims(体检)/decompose/index-calc/canvas → 「IP 体检」；evidence/materials/storage/sixdim-form → 「证据库」；studio+collab / fourbody+workflow+failure / principles / audit / settings → 「创作」（已归档，不在底部标签栏）；profile → 「个人 IP 页」；collection + public/pubwork → 「IP 社区」。原「总览」已合并进体检（overview 视图已删除，路由 #/overview 重定向到 dims）；写作板块已下线。

新增引擎文件后告诉我，我把它加进 index.html（**不要自己改 index.html**）。

## 8. 红线（会直接打回）

- ❌ AI 代写人设 / 虚构经历：`studio` 的提示词必须先过越权检测（复用 6 维页的规则：`/代写|帮我写|捏造|虚构|编一段|人设文案/`），命中即拦截 + 写 `aiLog`，并显示原理 `P-AI-01`。
- ❌ 证据可删除：只能追加「作废」记录。
- ❌ 标红可跳过：标红未清零时，画布冻结、四体推进、流程周推进都必须被阻止并留痕。
- ❌ 数字手算：所有指标必须来自 engine。
- ❌ 桌面端能用、手机端溢出：所有页面在 390px 宽下不得横向滚动（表格要能换行或卡片化）。

## 9. 第七轮 UI 契约（2026-12-12 · 活力奶油绿 + 近黑）

> 约束：**只改样式，不改功能 / 板块 / 排版结构**。以下条目是硬约束，回归测试 `tests/smoke.mjs` 第 13 组逐条校验。

### 9.1 色彩契约

| 契约 | 取值 | 校验方式 |
|---|---|---|
| 画布 | `--bg #f2f7df` | tokens 断言 |
| 大卡片 | `--card #ffffff`，圆角 `--r 24px` | tokens 断言 |
| 品牌活力绿 / 明亮青柠 | `--accent #57a832`（只做图形与填充）/ `--accent-2 #a8dc6f`（只做填充） | tokens 断言 |
| 正文级绿 | `--accent-text #2f7a10` / `--accent-ink #2b7010`（浅绿底） | tokens 断言 |
| 近黑深色块 | `--ink #141414` | tokens 断言 |
| 鲜艳点缀 | 橙 `#f59e6b` · 粉 `#f7c9d6` · 蓝 `#4a90d9` · 黄 `#f6d365` | tokens 断言 |
| 雷达卡 | 近黑渐变 `#1f1f1f → #0c0c0c` | tokens + theme 断言 |
| 按钮层级 | 主按钮近黑 / `.btn.ink` 近黑 / `.btn.green` **青柠底 + 近黑字** | theme 断言 |
| 旧冷蓝白硬编码 | `2f6fed / f4f7fd / 0b1220 / 1b2a4a / f1f6ff / e6edf7 / 64748b` 必须为 0 | theme + tokens 断言 |
| 对比度 | 正文 ≥ 4.5:1，大字 ≥ 3:1；鲜艳色只做填充，文字走 `-text / -ink` 色阶；琥珀底必须深色字 | 25 视图浏览器审计 |

**青柠 `#a8dc6f` 只可作底色，不可作文字色**；需要绿色文字时用 `--accent #57a832`。

### 9.2 结构契约

| 契约 | 说明 |
|---|---|
| 顶部导航栏 | `index.html` 内不得再出现 `class="appbar"`；必须存在 `class="more-fab"` 抽屉入口 |
| 板块标题 | 必须带图标（`ui.titleIcon()`），右侧不得出现解释性文字（`ui.metaOf()` 过滤，只留计数 / 编号 / 短状态） |
| 档案板块 | 个人 IP 页与账号主页**默认只渲染「基本信息」组**，并提供 `data-act="prof-arch-more"` 扩展按钮；五问全文只出现在 `IPM.profilePage.openArchiveSheet()` 弹层里 |
| IP 社区页顶部 | 只允许一排纯文字分类标签（9 个，无图标、无数量）；页面顶部不得出现板块标题块与描述行；社区页加入 `HIDE_SUBNAV` |
| 头像 | 个人 IP 页使用 `assets/avatar-linxiaoman.svg`，失败降级为字母圆形 |

### 9.3 不变的口径（沿用前六轮，仍然生效）

1. 雷达：蓝线 = 有效性、绿线 = 数量、红线 = 质量；分数写阿拉伯数字贴概念名；图例只留「线 + 名称」。
2. 演示主页三项数值只能由 `dims3()` 从既有演示数据拆出。
3. 主页不得出现 `href="#/profile-edit"`，跳转用 `data-act="go" data-view="..."`。
4. 代表作存 `state.featured`（证据 ID 数组，上限 3），不改证据记录。
5. 前端零第三方依赖、零联网。

### 9.4 第八轮 UI 契约（档案折叠 + 页面去顶）

| 契约 | 说明 |
|---|---|
| 档案板块 | 个人 IP 页与账号主页的档案卡**只渲染「五问」组**，并提供 `data-act="prof-arch-more"` 的「查看完整档案」按钮；**不得**在卡片上渲染「基本信息」组与完整度条 |
| 完整档案弹窗 | `IPM.profilePage.openArchiveModal()` 必须生成**页面居中**弹窗（`.ipg-archive-mask` + `.ipg-modal--archive`），内容含：基本信息、五问、粉丝数、点赞数、作品数、完整度、填写/修改档案入口、导出图片、导出 PDF |
| 页面顶部 | `#/dims`、`#/decompose-review`、`#/plan/<方向>`、`#/sixdim-form`、`#/evidence-input`、`#/evidence` 六个视图**不得**渲染 `ui.head()`（即页面里不得出现 `<div class="head">`），页面从第一个板块开始 |
| 证据链板块 | 证据柜的「证据链」板块**不渲染标题与右侧文字**，筛选选项列表（`.ev-filters`）必须排在板块最前面 |

### 9.5 第九轮 UI 契约（IP 社区小红书式改版）

| 契约 | 说明 |
|---|---|
| 社区首页 | `#/collection` 必须渲染：热门 IP **4** 张（两列两排）+ 分类 **9** 张（两列）；不得再出现横向文字标签行（`.col-tags` / `.col-tag`） |
| 分类卡片 | 每张分类卡片必须带 `href="#/collection/<分类ID>"`，分类 ID 取自 `IPM.data.collection.CATS`（sport / interest / skill / ent / life / know / career / fashion / pet） |
| 分类列表页 | `#/collection/<分类ID>` 必须渲染排序（按点赞 / 按粉丝，`data-act="col-sort"`）与该分类账号列表；无法识别的分类 ID 回落到社区首页 |
| 排序口径 | 排序字段只允许 `likes` 与 `fans`，沿用 `IPM.data.collection.ranking(cat, sortBy)`，不新增口径 |

### 9.6 已知功能损失（需在交付说明中告知）

- 移除顶部导航栏后，云端登录 chip 的挂载点 `#abRight` 不再存在，`api.js` 的 `statusChip()` 已做 null 保护，不会报错，但该入口当前不可达。


### 9.7 第十轮 UI 契约（2026-12-17 焕新学院橙 + 登录页）

| 契约 | 说明 |
|---|---|
| 设计令牌 | `--accent #F37021` · `--bg #F5F6F8` · `--r 16px` · `--radar-1 #FFFFFF` / `--radar-2 #FFF4EC`（tokens 断言） |
| 登录门 | `IPM.app.gate === 'login'` 时 `IPM.app.render()` 必须在 `#stage` 渲染 `.login-view`（含 #lgAccount / #lgPassword / data-act="login-submit"）；`IPM.login.enter()` 后 gate=null 且进入原 App |
| 登录页不进导航 | `IPM.nav.allViews()` 不含 `login`；4 个底部 tab 仍为 me/db/ip/col |
| 登录页动作 | `login-submit` / `login-consent` / `login-guest` / `login-reg` 均有处理函数（契约测试自动覆盖） |
| 登录页样式 | `css/login.css` 存在并被 index.html 以 `?v=20261217b` 引用；`body.login-mode` 下隐藏 dock/subnav |
| 雷达 | 白卡 + 橙线：#F37021（有效性）/ #1677C4（数量）/ #C1372F（质量） |
| 成功判据 | `?login=skip` 可跳过登录门（截图/自动化）；刷新后再次出现登录页（内存态 gate） |


### 9.8 登录页 v2（2026-12-17 最新参考图改版）

| 契约 | 说明 |
|---|---|
| 顶部 Hero | `.lg-hero-img` 指向 `assets/login-hero.png`（591×450），全宽显示 |
| 表单结构 | 标签「学号 / 手机号」+ #lgAccount；标签「密码」+ #lgPassword；`.lg-submit` 登录；`.lg-links` 两个文字链 |
| 协议 | `.lg-consent[role=checkbox]`；未勾选时登录被拦截并提示（行内 `.lg-err`）|
| 动作 | `login-submit` / `login-consent` / `login-guest` / `login-reg` |
| 构建号 | `20261217b` |


### 9.9 注册页契约（2026-12-17 · 与登录页 v2 同风格）

| 契约 | 说明 |
|---|---|
| 入口 | 登录页 `data-act="login-reg"` 调 `ctx.go('register')`；`app.gate === 'login'` 时 `#/register` 不被踢回登录页（只放行 login / register） |
| 版式 | `.register-view` 含同款 `.lg-hero`；标题「注册新账号」；5 个字段 #regSid / #regPhone / #regCode / #regPwd / #regPwd2；`data-act="register-submit"`「注册并登录」；`.lg-send`「获取验证码」；协议 `[data-act="register-consent"]` |
| 动作 | `register-submit` / `register-consent` / `register-code` / `register-login` / `register-guest` |
| 校验 | 学号 / 手机号（11 位）/ 验证码（6 位）/ 密码 ≥ 6 / 两次一致 / 勾选协议 |
| 落地 | 注册成功 → `IPM.login.enter('profile')` → 个人 IP 页；「已有账号，去登录」→ 登录页 |
| 构建号 | 20261217c |


### 9.10 首页 v2 契约（2026-12-17 · 个人 IP 页）

| 契约 | 说明 |
|---|---|
| 结构 | `.ipg-home` → `.hm-appbar`（sticky）→ `.hm-hero` → `.hm-radar#ipgRadar` → `.hm-archive#ipgArchive` → `.hm-works-hd` → `.xg-grid` |
| 新动作 | `prof-notify`（提醒弹层）；开始创作 `data-act="go" data-view="evidence-input"`；设置 `data-view="settings"` |
| 保留入口 | prof-arch-more / prof-copy / prof-qr / prof-export / go profile-edit |
| 颜色 | 深色雷达 #1A1A1A→#0B0B0B，三条线 #F37021 / #59C9FF / #70F3CE |
| 数据 | Hero 三项 = fans / likes / evidence 数；档案卡 = q1 / q2 |
| 构建号 | 20261217d |


### 9.11 证据库 v2 契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 范围 | `body.evp-mode`（sixdim-form / evidence-input / evidence）；`subnav` 隐藏，页内 `.evp-top` sticky 页头 + `.evp-tab` 三 tab |
| 六维测量表 | `.evp-prog`（已填 n/6 + 6 段 bar）→ 6 张 `.sdf-sec`（`.sdf-state` 已填/未填）→ `.evp-sticky .evp-mainbtn[data-act=sdf-save]` |
| 证据输入 | evpTop（`.evp-count` n/8）→ `#evInput` 快速录入（`#evDrop` 上传 / 拖入文件，`ev-compose-save` 提交入柜）→ `#evFeat` 代表作（feat-cancel / feat-pick）→ `#evOne` → `.evp-sticky` ev-submit-all |
| 证据柜 | evpTop + `.evp-searchbtn`（evp-search）→ `.evp-filtercard`（evp-dims / evp-stats / ev-search）→ `.evp-listhead` → `.xg-grid` → `#evFeat` |
| 新动作 | evp-back（回上一页，兜底 profile）· evp-search（聚焦 #evQ）· feat-pick（弹层选代表作，复用 feat-toggle） |
| 样式 | `.evp` 块在 theme.css 末段；`body.evp-mode .more-fab{display:none}`；`.ev-view .xg-cover{aspect-ratio:4/3}` |
| 构建号 | 20261217e |


### 9.12 IP 体检 v2 契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 范围 | `dims` 视图；body 加 `dim-mode`（隐藏 .subnav / .more-fab） |
| 页头 | `.dmp-top`（sticky）：`.dmp-title` 「IP 体检」+ `.dmp-tabs` 三 tab（`data-view` dims / decompose-review / plan，active `.on`） |
| 雷达 | `.dmp-radar` 深色卡：.dmp-num / .dmp-cap / .dmp-chips (.dmp-chip.red) / `.dim-radar-flex` + `.dim-radar-wrap` + radar-rules；aria-label 含「作品融合分 · 当前结论 <status>」 |
| 详情 | `.dmp-detail` → `.dmp-detail-hd` 六维详情 / 点维度进工作台 → `.dmp-grid` → 6 × `a.dmp-card.t-<status>`（href #/dim/<id>，badge + .dmp-metrics + .dmp-bar i） |
| 保留 | #/dims 下方 homeDirections（你适合做哪一类 IP）与红线提示 |
| 样式 | `.dmp` 块在 theme.css 末段；桌面 `.view.dmp` max-width 660 居中、dmp-grid 3 列 |
| 构建号 | 20261217f |


### 9.13 IP 社区 v2 契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 范围 | collection 主页（`.view.col-view.cmp`）；body 加 `col-mode`（隐藏 .more-fab） |
| 页头 | `.cmp-top` sticky：`.cmp-title` IP 社区 + `.cmp-tabs` 10 个 `button.cmp-tab[data-act=col-cat][data-cat]` |
| 热门 IP | `.cmp-hot .cmp-hd h2` + `a.cmp-more[href="#/collection/all"]` + `.col-hotgrid` 4 × `a.col-hot`（.cmp-cover + .cmp-hot-bd） |
| 同方向的人 | `.cmp-same .cmp-hd h2` + `.cmp-same-tag`（兴趣 · 非遗）；`.cmp-people` 3 × `.col-row` |
| 全部分类 | `.col-catgrid` 9 × `.col-catcard` 保留 |
| 查看全部 | `#/collection/all` → allListView：.col-cattop + col-sort + .col-list 26 × .col-row |
| 新动作 | `col-cat`（data-cat：all 或分类 id）→ state.ui.colCat |
| 样式 | `.cmp` 块在 theme.css 末段；`.view.cmp{grid-template-columns:minmax(0,1fr)}` |
| 构建号 | 20261217g |


### 9.14 反馈修订契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 注册字段 | 学号 #regSid / 设置密码 #regPwd / 确认密码 #regPwd2；无 regPhone / regCode / register-code / 获取验证码 |
| 注册校验 | 学号必填 → 密码必填 → ≥6 位 → 两次一致 → 同意协议 |
| 个人 IP 间距 | `.view.ipg-wrap{padding:var(--sp-3) var(--sp-3) calc(var(--sp-6)+env(safe-area-inset-bottom,0px))}` |
| Hero | 无 `.hm-art`（人物图）/ `.hm-cta`（开始创作）；`.hm-hero-copy` 不限宽；hm-chip padding 0 8px |
| 构建号 | 20261217h |


### 9.15 编辑档案页契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 去顶部 | profile-edit 无 ui.head / 完整度卡；body.pedit-mode 隐藏 .subnav/.more-fab；页面从「基本信息」开始 |
| 头像块 | 基本信息卡顶部 `.pe-ava`：`.pe-ava-prev` 预览 + `[data-act=prof-avatar-pick]`「上传头像/更换头像」+ `#peAvatarFile[accept=image/*]` + 已上传时 `[data-act=prof-avatar-clear]` |
| 数据 | `state.profile.avatar` = dataURL；`avatar(p,photo)` 优先用它（首页 appbar）；无则首页默认 avatar-linxiaoman.svg |
| 新动作 | prof-avatar-pick（触发文件选择）· prof-avatar-clear（清空恢复默认） |
| 构建号 | 20261217i |


### 9.16 IP 社区顶部反馈契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 顶部 | collection 主页无 `<h1>` / `.cmp-top` / `.cmp-tab` / `data-act="col-cat"`；第一块是 `.cmp-hot`「热门 IP」 |
| 数据 | 热门 IP 固定全部账号（ranking all 前 4）；同方向的人固定 interest（兴趣 · 非遗） |
| 保留 | 「查看全部」→ #/collection/all · 9 张全部分类卡片 · 同方向的人账号列表 |
| 删除 | catTabs / currentCat / col-cat action / .cmp-top 等 CSS |
| 构建号 | 20261217j |


### 9.17 公开主页 v2 契约（2026-12-17）

| 契约 | 说明 |
|---|---|
| 结构 | publicView：`.view.ipg-wrap.pub-view` → `.pub-top` → `.ipg.ipg-home` → hm-appbar → hm-hero → hm-radar#pubRadar → hm-archive#pubArchive → hm-works-hd → xg-grid；无旧 ipg-hero/ipg-archive |
| 数据 | Hero = 你好,{昵称} + a.tagline + 分类(brand)/@handle/城市 chips + 粉丝·点赞·作品（fmt）；雷达 avg = mean(dims) |
| 动作 | pub-copy / pub-qr（appbar hm-iconbtn）· prof-arch-more（修 PP 未定义）· go decompose-review · 返回 IP 社区链接 |
| 测试 | smoke 第 24 组：遍历 26 个账号全部同款 |
| 构建号 | 20261217k |


### 9.18 六层底账契约（2026-12-26）

| 契约 | 说明 |
|---|---|
| 路由 | view `logic`；nav ip 第 4 个 section「六层」；dims 顶部 tab 4 个（含 data-view="logic"） |
| 数据 | state.logic = { layers:{foundation,thinking,concept,decompose,organization,driver}, pass:{}, backfills:[], backfill, diag:{started}, counterexample } |
| 校验 | IPM.logic.judge(layer,g) → {missing,errors}；statusOf → empty/false/full；gateId → 首个未通过层 |
| 关键判据 | 不知道→unknownList 待办；boundaries.source→硬边界/惯例；堆功能/习惯边界/未闭环 → errors；counterexample() → 假+退回 |
| 关卡 | lg-layer.active 只一个；其余 lg-layer.lock；lg-submit 校验当前 gate；backfill 必须先登记再重跑 |
| 构建号 | 20261226a |

### 9.19 关注 / 点赞契约（2026-12-26）

| 契约 | 说明 |
|---|---|
| 状态 | state.social = { following:[], likedWorks:[] } |
| 动作 | public view: pub-follow（ctx.param 账号）· pub-like（el data-i；ctx.param 账号） |
| UI | publicView Hero: .hm-follow + .hm-followtip；accountWorkCard: .xg-cell 包裹 + button.xg-like[data-act=pub-like][data-i] |
| 数值 | fansOf / likesOf / workLikes；hm-stats 原始数字，rchips fmt |
| 构建号 | 20261226a |


### 9.20 公开主页关注按钮位置（2026-12-30 修订）

| 契约 | 说明 |
|---|---|
| 结构 | publicView Hero: `.hm-hero-titlerow` = `h1.hm-hi[data-hi-len]` + `button.hm-follow.hm-follow-top[data-act=pub-follow]`；无 hm-followrow / hm-followtip |
| 位置 | Hero 最右上角，与「你好，{姓名}」同一行，与内容右边缘（= Hero 内边距右缘）对齐 |
| 响应式 | data-hi-len 字号：10→23 / 11→21；≤380 全 23、10→20、11→18；≤340 20、18、16；white-space:nowrap |
| 构建号 | 20261230a |

### 9.21 六维详情 / 体检导航 / 启动加载页（2026-12-30）

| 契约 | 说明 |
|---|---|
| 六维详情 | `detailView(state,id)`（id ∈ visual / interest / ability / persona / capital / potential）首块为 `.dim-top > button.btn.ghost.sm.dim-back[data-act=go][data-view=dims]`「← 返回六维」；无 ui.head（无 eyebrow / h1.h1 / lede）；底部按钮保留 |
| 体检导航 | dims 页内 `.dmp-tab` = 体检 / 拆解 / 规划（3 个，无 logic）；`nav.TABS.ip.sections` = 3 个（无「六层」）；logic 视图保留但不在导航树（`nav.allViews()` 不含 logic，直接路由可访问） |
| 启动加载页 | index.html `#ipm-splash[role=status]` 位于 .app 之前；文案「让每个学员的每一步都查得到证据」「不代写、不代评、不代签」；boot.js `revealApp()` 启动完成后 .is-hidden → 420ms 移除；watchdog `hideSplash()`；noscript 隐藏 |
| 构建号 | 20261230c |

### 9.22 证据审核 + 负责人（2026-12-30）

| 契约 | 说明 |
|---|---|
| 负责人 | 新证据 `sealed.content.owner` 必填（默认 `state.meta.owner`）；旧记录缺省只读回退；证据入柜后 owner 与内容一起封存，无编辑入口 |
| 负责人输入 | 证据输入快速录入 `#evOwner`（默认本人、可改）；材料库 `mt-owner`；六维旧登记表单 `evowner`；其他自动入柜入口默认当前本人 |
| 审核入口 | 证据柜 `.ev-reviewbar` → `ev-admin-open` 弹层 → 口令（本地演示 `admin123`）→ 隐藏视图 `evidence-review`（group:hidden） |
| 管理员态 | `IPM.evidenceReview.isAdmin() / unlock(code) / lock() / approve(state,id) / reject(state,id,reason)`；会话内 sessionStorage 记忆 |
| 状态机 | 待核 → 已核 / 已驳回（仅管理员，`opts.role==='管理员'`）；已驳回必须非空理由；审核后的记录不再可审核；作废仍可（不改 sealed） |
| 留痕 | `rec.review={by:'管理员',role,at,decision,note}`；`rec.log` 追加 status 行（含 note + ledgerSeq）；审计链 `evidence.verify` / `evidence.reject`（detail: from/to/note/by/role）；驳回不删除、sealed 与哈希不变 |
| UI | 证据柜状态筛选项 all / 已核 / 待核 / 已驳回 / 作废；卡片元信息（仅证据柜）含负责人；作品详情标题「证据链与审核」，无 ev-verify，保留 ev-correct / ev-void |
| 构建号 | 20261230e；smoke 第 28 组 |
