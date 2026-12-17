# Dataoer Nav 优化升级路线图（Roadmap）

> 评估日期：2026-12-17
> 评估基线：v0.2.5（`main` @ `f89599b`）
> 评估范围：仓库全部源码（`worker/` 约 1.6k 行、`src/` 约 24k 行、10 个测试文件 58 项单测）、线上站点实测（桌面与窄屏）、同类开源项目调研
> 文档状态：第一批、第二批与第三批主体已完成；更深层重构和后续增强项在对应条目中单独注明

## 1. 总体判断

项目的工程底子比多数个人导航项目扎实：

- Worker 端已有完整的 URL 校验、请求体与响应体上限、重定向逐跳校验、同源 favicon 代理与静态资源防误回退；
- 前端没有 `dangerouslySetInnerHTML`，站内外链接统一经 `normalizeSafeHttpUrl` 过滤，图标与图标库来源有校验；
- 隐私分组使用 PBKDF2 + AES-256-GCM 加密，公开只读站长模式会剥离 `aiConfig` / `privateVault` 与隐藏内容；
- 同步采用版本号 + 冲突提示 + 30 天云端备份，已有 58 项单元测试与 GitHub Actions CI；
- 首屏懒加载、图标按需加载、`content-visibility`、拆包与延迟暗色图标检测等性能优化已经到位。

主要短板集中在四件事：

1. **安全默认值**：未配置密码时写接口 fail-open；AI API Key 明文存储并随同步上云；没有 CSP/HSTS；CORS 为 `*`。
2. **数据可靠性**：本地无同步元数据时 `expectedVersion` 缺失会绕过云端冲突检测；同步失败后不自动重试；错误提示不可见。
3. **采集与查找效率**：没有标签体系、没有链接健康巡检、没有浏览器扩展 / 移动端分享入口、没有 PWA 离线。
4. **细节体验**：未解锁访客看到默认示例数据 + “同步失败”；纯图标按钮缺少可访问名称；卡片编辑按钮仅 hover 可见；外观配置项偏多。

结论：下一阶段不建议继续堆功能，而是先把**安全默认值、数据可靠性、采集与查找、细节体验**四项补齐，再考虑 AI 批处理、小组件与国际化。

## 2. 优先级与工作量定义

| 标记 | 含义 |
| :--- | :--- |
| **P0** | 安全或数据正确性问题，建议尽快处理 |
| **P1** | 高价值改进，建议进入下一迭代 |
| **P2** | 增强项，可灵活排期 |
| **S / M / L** | 预估工作量：S < 1 天，M 1–3 天，L > 3 天（均为单人估算） |

## 3. 已有亮点（保持，不要回退）

- **本地优先 + 无外置数据库**：Cloudflare Workers Static Assets + KV，部署成本与运维负担极低。
- **可视化配置**：相比 Homepage 等 YAML 配置型产品，所有配置都在界面内完成，这是差异化优势。
- **隐私分组**：独立的加密金库与“独立密码 / 同步密码”双模式，比多数同类项目走得更远。
- **分层鉴权**：写密码（`SYNC_PASSWORD`）与只读解锁隐藏内容密码（`VIEW_PASSWORD`）分离。
- **性能优化**：首屏只加载常用图标，完整 Lucide 图标库异步加载；瀑布流区块使用 `content-visibility` 与锚点滚动跟随。
- **测试与 CI**：58 项单测 + `typecheck / test / build` 门禁；`npm audit` 目前为 0。

## 4. 同类项目对标

| 项目 | 用户认可度高的能力 | 对 Dataoer Nav 的启示 |
| :--- | :--- | :--- |
| [Homepage](https://github.com/gethomepage/homepage) | 100+ 服务集成、40+ 语言、快速搜索、书签与组件；普遍评价“快、好看” | 保持 GUI 配置，不引入 YAML 门槛；只加可选组件 |
| [Dashy](https://github.com/Lissy93/dashy) | 实时状态监控、按名称/域名/标签即时搜索、快捷键、加密云备份、多用户/SSO | 链接健康巡检、标签搜索、命令面板与快捷键 |
| [Homarr](https://homarr.dev/) | 拖拽网格、组件、多语言、SSO | 多工作区、国际化、可选组件 |
| [Linkding](https://github.com/sissbruecker/linkding) | 标签、PWA、Chrome/Firefox 扩展、书签脚本、自动抓标题描述图标、REST API | 浏览器扩展、PWA、标签体系、开放 API |
| [Karakeep](https://github.com/karakeep-app/karakeep) | 全文/语义搜索、LLM 自动标签摘要（支持 Ollama）、全平台扩展与手机 App、离线阅读、floccus 书签同步 | AI 批量整理、本地模型预设、离线与采集入口 |
| [iTab](https://www.itab.link/) / [OneNav](https://github.com/helloxz/onenav) | 天气/便签/日历等组件、壁纸、图标宫格、多引擎搜索 | 可选组件与极简/专注模式 |

## 5. 安全方面

### 5.1 【P0 · S】写鉴权 fail-open，公开响应可能泄露敏感数据

- **现状**：`worker/index.ts:167` 的 `isWriteAuthenticated` 在未配置 `SYNC_PASSWORD` 时直接返回可写；`worker/index.ts:337` 的 `handleGet` 在站长模式下只要 `canWrite` 为真就返回完整数据，其中包含 `aiConfig.apiKey` 与 `privateVault`。UI 仅有红字警告（`SyncStatusCard.tsx:101`），不能阻止真实泄露。
- **建议**：
  - 未配置 `SYNC_PASSWORD` 时，写操作默认拒绝；本地开发用显式开关（例如 `ALLOW_INSECURE_DEV=true`）放行。
  - 站长模式下，未经“真实配置密码”校验的请求永不下发 `aiConfig` 与 `privateVault`，无论 `canWrite` 是否因缺密码而为真。
  - 公开响应中移除 `meta.deviceId` / `browser` / `os`。

### 5.2 【P0 · S】公开只读响应泄露设备信息

- **现状**：`buildSafeData`（`worker/index.ts:197`）原样返回 `meta`，访客可读到站长设备的 `deviceId`、浏览器与操作系统。
- **建议**：公开/只读响应只保留 `version` 与 `updatedAt`（以及必要的 `schemaVersion`）。

### 5.3 【P0 · M】AI API Key 明文存储且随云端同步

- **现状**：AI Key 存在 localStorage（`AI_CONFIG_KEY`），并被 `buildSyncData`（`src/hooks/useSyncEngine.ts:491`）一并同步到 KV；同步密码、查看密码、独立隐私密码也都明文保存在 localStorage（`src/utils/constants.ts:16-24`）。
- **建议**：
  - AI Key 至少改为“仅本机、不同步”；
  - 更优方案：AI Key 放进 Worker Secret，由服务端持有并代理请求，浏览器不接触明文 Key；
  - 密码提供“仅本次会话记住”（sessionStorage / IndexedDB 中的不可导出 CryptoKey）；
  - 文档提醒用户轮换曾同步到云端的 Key。

### 5.4 【P0 · S】安全响应头不完整、CORS 过宽、视口禁止缩放

- **现状**：线上实测没有 CSP、没有 HSTS；`public/_headers:7` 只有 `X-Frame-Options`、`nosniff`、`Referrer-Policy`、`Permissions-Policy`、`COOP`；API 响应带 `Access-Control-Allow-Origin: *`（`worker/index.ts:116`，线上已验证）；`index.html:8` 写了 `maximum-scale=1.0, user-scalable=no`（禁止缩放）。
- **建议**：
  - 增加 CSP（`default-src 'self'`；内联主题脚本用 hash 或移到外部文件；`img-src` 按实际需要加入 `https:` 与 `data:`；`connect-src` 只放必要域名）；
  - 开启 HSTS；
  - 将 CORS 收紧为同源；纯同源应用不需要 `Access-Control-Allow-Origin: *`；
  - 去掉 `user-scalable=no` 与 `maximum-scale=1.0`。

### 5.5 【P1 · M】隐私金库 KDF 强度与登录限速

- **现状**：`src/utils/privateVault.ts:10` 使用 PBKDF2 100,000 次，低于 OWASP 2023 建议的 PBKDF2-HMAC-SHA256 ≥ 600,000 次；`/api/v1/sync` 没有速率限制或失败锁定。
- **建议**：
  - 金库格式升为 `v2`（600,000 次），解锁成功后透明重加密旧 `v1` 数据；
  - 用 Cloudflare WAF Rate limiting 限制 401 与 `/api/v1/sync` 的 POST 频率，或用 Durable Object 做计数；
  - 密码输入加最小长度与强度提示，提供“生成强密码”；
  - 隐私“自动解锁”默认保持关闭，并提供空闲自动锁定。

### 5.6 【P1 · M】同步 API 缺少输入校验与配额

- **现状**：`handlePost`（`worker/index.ts:367`）完全信任 `body.data`：没有体积上限、结构校验、数量上限、`meta.version` 类型校验；`expectedVersion` 不传就跳过冲突检测；备份数量无上限；500 响应会回显内部 `error.message`。
- **建议**：
  - 限制请求体（如 1–2 MiB）、服务端再次校验链接协议与字段形状、限制 links/categories 数量；
  - 强制覆盖改为显式 `force: true`，缺失 `expectedVersion` 时返回 409；
  - 备份保留策略（最近 N 份 + 每日 1 份），防止 KV 无限增长；
  - 500 错误只返回通用文案，详细信息写日志。

### 5.7 【P2 · M】SSRF 与滥用面加固

- **现状**：`validatePublicTargetUrl`（`worker/index.ts:771`）只做字符串/IP 校验，允许任意公网 host 与任意端口；在 Cloudflare 上打不到内网，但可被用来扫描公网或作为跳板；`/api/meta`、`/api/icon-library` 仅靠站长密码保护。
- **建议**：端口限制为 80/443；给上述接口加限速；元数据抓取的重定向限制为同域或白名单；记录异常调用；对同源 `/favicon/*` 保持现有 host 正则与固定上游。

### 5.8 【P2 · S】开发与供应链安全

- **现状**：`vite.config.ts:10` 设置 `host: '0.0.0.0'`，`npm run dev` 会暴露到局域网；CI 没有 `npm audit`；部署为手工命令。
- **建议**：dev server 默认 `localhost`；CI 增加依赖审计与 Dependabot/Renovate；可选增加 `workflow_dispatch` 的部署 workflow 并绑定 GitHub Environment 保护。

## 6. 功能改进方面

### 6.1 【P1 · L】链接健康检查与失效巡检

- **现状**：只在编辑链接时抓取标题/描述/图标，没有任何定期检查。
- **依据**：Pew Research 的数据显示，[2013 年的网页到 2023 年有 38% 已不可访问，23% 的新闻页面包含坏链](https://www.pewresearch.org/data-labs/2024/05/17/when-online-content-disappears/)；Dashy / Homepage 的“状态监控”也是同类产品最受好评的功能之一。
- **建议**：
  - Worker 增加 `POST /api/v1/health-check`（登录后触发），只记录状态、不自动删除：
  - 卡片显示“失效 / 超时 / 需登录 / 已重定向”徽标；
  - 支持“仅检查当前分类 / 全部”、忽略名单、“重新抓取标题与图标”；
  - 可选 Cloudflare Cron Trigger 每日巡检，注意 Workers 请求预算。

### 6.2 【P1 · L】标签系统 + 搜索升级 + 命令面板

- **现状**：只有两级分类与备注；搜索是 `title / url / description / note / routes` 的简单子串过滤（`App.tsx:283`），无相关度排序、无标签、无拼音。
- **依据**：Linkding、Karakeep、Dashy 都把 tags / 全文搜索 / 即时搜索作为核心卖点。
- **建议**：
  - `LinkItem.tags?: string[]`，支持标签多选筛选（AND/OR）与保存筛选视图；
  - 搜索加相关度排序（标题 > 标签 > 描述 > 备注）与拼音/首字母匹配；
  - 把 `⌘K` 从“聚焦搜索框”升级为命令面板（跳分类、加链接、切主题/布局、打开设置、站内+站外搜索）；
  - 本机记录“最近打开 / 常用”，可关闭。

### 6.3 【P1 · L】补充采集入口

- **现状**：只有 `?add_url=` 书签脚本参数（`App.tsx:730`）和 HTML 书签导入；没有浏览器扩展或移动端分享。
- **依据**：Linkding 提供 Chrome/Firefox 扩展与书签脚本；Karakeep 有 Chrome/Firefox/Safari 扩展与手机 App，并支持 floccus 同步浏览器书签。社区反馈中“一键保存当前页”经常是采用与否的分水岭。
- **建议**：
  - MV3 浏览器扩展（保存当前 tab → 预填添加弹窗，或带凭据直接写入 API）；
  - PWA 加 Web Share Target，手机浏览器可“分享”到导航站；
  - 支持一次粘贴多条 URL 批量抓取标题/图标后添加；
  - 支持把书签 HTML 文件直接拖进页面导入。

### 6.4 【P0 · S】同步冲突检查可被绕过（数据丢失风险）

- **现状**：`src/hooks/useSyncEngine.ts:177` 的 `expectedVersion: force ? undefined : localMeta?.version`，在本地没有 `localMeta` 时会变成 `undefined`；Worker 只在 `expectedVersion !== undefined` 时比对版本，于是新设备或本地缓存被清后的首次推送会**静默覆盖云端**。
- **建议**：改为 `expectedVersion: localMeta?.version ?? 0`；服务端把“无版本信息”也视为需要冲突处理（除非显式 `force: true`）；为冲突解决前保留另一侧的临时快照。

### 6.5 【P1 · M】同步失败不重试、错误不可见

- **现状**：`executeSinglePush` 失败后清空 `queuedPushRef`，`pendingData` 也已被取走，网络恢复时不会自动重试；`handleSyncError`（`src/hooks/useCloudSync.ts:162`）只 `console.error`，界面只有角落的“同步失败”。
- **建议**：
  - 待同步数据持久化为 outbox（localStorage / IndexedDB），监听 `online` 自动重试并指数退避；
  - 同步失败提供 toast 或诊断面板：错误原因、待推送条数、在线状态、重试按钮；
  - 设置页展示最近一次同步错误与最后成功时间。

### 6.6 【P1 · M】冲突解决与备份增强

- **现状**：冲突只能“全本地 / 全云端”二选一（`SyncConflictModal`），没有差异视图与合并，未选的一侧直接丢；备份 30 天过期，不能下载为本地文件；导出只有 JSON。
- **建议**：
  - 显示差异摘要（新增/删除/修改数量，按链接列出），支持合并或至少“先备份另一侧再解决”；
  - 每日自动快照（版本变化时生成）、备份下载到本地；
  - 导出补“浏览器书签 HTML”格式，并提供“导出全部（含隐藏，可选加密）”。

### 6.7 【P1 · S】回收站 / 撤销

- **现状**：链接、分类、批量删除、隐私链接都是 confirm 后直接删，误删只能靠 30 天云备份手工恢复。
- **建议**：增加 7–30 天软删除回收站，或 toast 内“撤销”（保留原 id、顺序、置顶状态）。

### 6.8 【P2 · L】AI 能力延伸

- **现状**：已有生成简介与推荐分类（Gemini / OpenAI 兼容接口），配置里的 API Key 由浏览器持有。
- **依据**：Karakeep 的 LLM 自动打标签/摘要（支持 Ollama 本地模型）与全文/语义搜索受到社区好评。
- **建议**：
  - 批量“补全缺失描述 / 标签 / 图标”（先预览再确认）；
  - 自动去重与合并建议、按标签自动归类；
  - 增加 Ollama / LM Studio 等本地模型预设（注意 Worker 代理会拦截局域网地址，本地模型需直连模式）；
  - UI 明确提示“数据会发送给哪个服务”。

### 6.9 【P2 · L】可选组件与多工作区

- **现状**：已有问候语、时钟、一言、壁纸与 3 种卡片样式。
- **依据**：Homepage / Dashy / iTab 的可选组件与多页面是常见好评点；Dashy 支持 multiple pages 与 workspace view。
- **建议**：
  - 默认关闭、懒加载、可缓存的“天气 / 倒计时 / 便签 / 服务状态”组件；
  - “工作 / 生活”多工作区（看板）；
  - 给某个分类生成只读分享链接（现有选择性导出只能自己下载 JSON）。

### 6.10 【P2 · M】开放 API

- **现状**：只有同步接口，第三方只能复用站长密码。
- **依据**：Linkding 提供 REST API；Karakeep 支持 floccus 等外部工具。
- **建议**：增加受限 scope 的只读 / 写入 token API 与 JSON feed，供脚本、监控、浏览器扩展与 floccus 使用。

## 7. 便捷性方面

### 7.1 【P1 · S】快捷键补全

- **现状**：只有 `⌘/Ctrl+K` 聚焦搜索与 `/` 聚焦（`MainHeader.tsx:214-243`）。
- **建议**：补 `?` 快捷键帮助、`Esc` 清空搜索/关弹窗、`N` 新建链接、数字键跳分类、命令面板；在搜索框已有提示的基础上做可点击的快捷键说明。

### 7.2 【P1 · S】未解锁 / 未登录体验

- **现状**：用无痕窗口访问线上时，页面展示 15 条默认示例链接，右下角是红色“同步失败”（个人模式下 `GET /api/v1/sync` 返回 401）。对新设备或访客来说，这看起来像“数据丢了”。
- **建议**：本地无数据且拉取返回 401 时，显示明确的“输入同步密码解锁”页面，而不是渲染 `INITIAL_LINKS`（`src/hooks/useDataStore.ts:93`）；同步错误要有可读提示与重试。

### 7.3 【P1 · S】触屏与移动端操作

- **现状**：卡片编辑按钮是 `opacity-0 group-hover:opacity-100`（`LinkCard.tsx:208`），触屏设备看不到；添加按钮在右上角。
- **建议**：移动端常驻编辑入口或长按菜单；把“添加”做成右下角悬浮主按钮或底部操作条；触控目标不小于 44px。

### 7.4 【P1 · S】添加表单提效

- **现状**：`LinkModal.tsx`（1219 行）已能在粘贴 URL 后自动抓取图标与静默抓取标题；表单同时展示线路、备注、图标库等大量高级项。
- **建议**：默认折叠高级项；添加成功后提供“再添加一个”；支持一次粘贴多条 URL 自动抓取。

### 7.5 【P1 · S】设置里的同步诊断

- **现状**：已有同步状态卡与鉴权刷新；但错误只进控制台，缺少待推送数量、在线状态与一键重试。
- **建议**：在“数据”页展示最近一次同步错误、待推送条数、在线状态与“立即重试”；为只读访客隐藏误导性的“同步失败”角标。

### 7.6 【P1 · S】导入导出与迁移

- **现状**：导入支持 HTML 书签与 JSON；导出支持按分类选择与 JSON 下载。
- **建议**：增加“导出全部（含隐藏，可选加密）”“导出浏览器书签 HTML”“从 JSON 恢复全部”；文档中给出 floccus 等浏览器书签同步方案。

### 7.7 【P1 · M】可访问性

- **现状**：`index.html:8` 禁止缩放；大量纯图标按钮只有 `title` 没有 `aria-label`；`LinkCard` 的 `<a>` 没有 `focus-visible` 样式；弹窗没有焦点陷阱与 `aria-modal`；`index.css` 已有 `prefers-reduced-motion` 处理。
- **建议**：移除 `user-scalable=no`；补 `aria-label`；弹窗加焦点陷阱、`Esc` 关闭与 `aria-modal`；卡片链接加 `focus-visible` 样式；通知区加 `aria-live`；在 CI 或本地用 axe-core / Lighthouse 做基线检查。

### 7.8 【P2 · M】国际化与帮助

- **现状**：界面全中文；没有首次使用向导或帮助页。
- **建议**：增加 i18n（先英文）；提供“首次使用向导 / 帮助页”（快捷键、书签脚本、密码配置、部署步骤），降低上手成本。

## 8. 页面布局与页面风格

### 8.1 【P1 · S】首屏信息层级

- **现状**：桌面 1440 宽截图整体干净、卡片风格统一；但问候语把站点标题当称呼（“中午好，Dataoer Nav - 个人智能导航”），长标题会折行；右上角挤了一串纯图标按钮（3 个视图切换 + 页面宽度 + 拖拽排序 + 主题 + 设置）再加“添加”按钮，辨识度低。
- **建议**：问候语与站点标题分离（用短称呼）；三个视图切换合并为一个分段/下拉控件；把页面宽度与拖拽排序等低频操作收进“更多”；保留“添加”为主按钮；所有图标按钮加 tooltip + `aria-label`。

### 8.2 【P1 · S】空状态与置顶区留白

- **现状**：瀑布流中空分类仍占一整行“该分类暂无链接 + 添加链接”（`LinkSections.tsx:1109`，截图中的“常用推荐”），首屏浪费空间；置顶区 5 张卡在 4 列网格中留下 3 列空白。
- **建议**：空分类在浏览态折叠为一行紧凑提示或默认隐藏（编辑态再显示）；置顶区做成独立一行或更紧凑的卡片。

### 8.3 【P1 · M】卡片信息密度

- **现状**：detailed 卡片高度偏大（桌面 4 列，每张 110px+），导航页核心诉求是“一屏看到更多入口”；hover 编辑按钮会覆盖标题/徽标区域。
- **建议**：压缩默认高度（图标 40px、标题一行、描述一行），提供“舒适 / 标准 / 紧凑”密度档或按视口高度自适应；hover 操作按钮移到卡片底部固定位置。

### 8.4 【P2 · S】主题与视觉语言

- **现状**：整体是 slate 中性色 + 靛蓝 accent + 圆角 2xl，偏现代 SaaS，长期使用克制耐看。
- **建议**：保持克制，不再叠加装饰动画；增加 3–5 套预设主题（默认、纯暗、暖色纸张、高对比）与一键切换；夜间跟随系统已有；检查暗色下阴影/边框对比与徽标颜色语义一致性。

### 8.5 【P2 · S】移动端细节

- **现状**：500px 宽度下布局正常，顶部已收成 4 个图标，搜索可展开。
- **建议**：缩小问候语字号；窄屏隐藏统计胶囊（“15 站点 / 6 分类 / 5 置顶”）；增加底部“搜索 / 添加”快捷条。

### 8.6 【P2 · S】设置项分层

- **现状**：外观设置项较多（宽度、卡片样式、背景、模糊、遮罩、动态、组件开关、主题色、灰度），新用户容易迷路。
- **建议**：提供 3 个外观预设 + “恢复默认”；把模糊/遮罩/动态归入“高级”；保留现有实时预览。

### 8.7 【P2 · S】底部轻量状态栏

- **现状**：底部仅有一言与品牌信息。
- **建议**：增加可隐藏的状态栏：链接总数、失效数、最后同步时间、云端版本；可选组件（天气、倒计时、便签）默认关闭、懒加载、可缓存。

## 9. 工程与可维护性

- **【P2 · M】拆分大组件**：`App.tsx` 1222 行、`LinkSections.tsx` 1609 行、`LinkModal.tsx` 1219 行、`IconLibraryBrowser.tsx` 1214 行，建议按功能域拆分，降低改动冲突。
- **【P2 · S】增加 `ErrorBoundary`**：当前没有全局错误边界，渲染异常会白屏；可提供“复制本地数据 / 重载”的兜底。
- **【P2 · M】补端到端测试**：现有 58 项单测覆盖工具函数与 Worker 防护，但缺 UI 与移动端流程；建议用 Playwright 覆盖“添加链接、搜索、拖拽排序、同步冲突、移动端侧栏、导入导出”等关键路径。

## 10. 建议实施顺序

### 第一批（P0，改动小、收益大）

- [x] 写鉴权 fail-closed；站长模式未认证时不下发 `aiConfig` / `privateVault`
- [x] 公开只读响应移除 `meta.deviceId` / `browser` / `os`
- [x] 修复 `expectedVersion` 缺省导致的冲突检查绕过（`useSyncEngine.ts:177`）
- [x] CSP / HSTS，移除 `user-scalable=no`，CORS 收紧为同源
- [x] 同步错误可见化 + `online` 自动重试提示
- [x] 未解锁 / 401 的引导页，替代默认示例数据 + “同步失败”

### 第二批（P1，约 1–2 周）

- [x] 链接健康巡检（Worker 端点 + 手动巡检 + 卡片徽标 + 忽略名单；Cron 定时巡检留待后续）
- [x] 标签体系 + 搜索相关度/拼音 + 命令面板与快捷键（保存筛选视图、最近打开留待后续）
- [x] 浏览器扩展 / Web Share Target / 批量粘贴 URL / 页面拖拽导入
- [x] PWA 离线 + outbox 持久化（离线壳缓存、恢复在线自动退避重试）
- [x] 冲突差异视图与合并；回收站 / 撤销；HTML 书签导出
- [x] 移动端触控与可访问性修复（aria-label、焦点陷阱、focus-visible、键盘快捷键）

### 第三批（P2，灵活排期）

- [x] AI 批量整理 + Ollama / LM Studio 本地模型预设
- [x] 可选组件（便签 / 倒计时 / 天气）与多工作区；只读分享链接
- [x] 中英文界面（主导航、设置外壳、共享页与新增模块；历史设置文案后续继续补齐）与首次使用向导、帮助页
- [x] 组件拆分（背景、时钟、回到顶部、批量粘贴、全局快捷键等）、`ErrorBoundary`、3 条 Playwright 端到端测试并接入 CI
- [x] 开放 API（SHA-256 哈希存储的只读 / 写入 Token、密码管理的分享管理、受限 JSON Feed）

## 11. 附：本次评估的验证方式

- 逐文件阅读 `worker/`、`src/`、`tests/` 与配置文件；
- 运行 `npm run check`（typecheck + 58 项测试 + build）与 `npm audit`（0 漏洞）；
- 用无痕窗口访问线上桌面（1440 宽）与窄屏（500 宽）页面并截图核对；
- 对比 Homepage、Dashy、Homarr、Linkding、Karakeep、iTab、OneNav 的 README 与公开评测，核对功能与用户反馈；坏链数据来自 Pew Research Center 2024 年报告《When Online Content Disappears》。

第二批完成后验证：`npm run check` 通过（类型检查、68 项单元测试、Vite 构建）；`wrangler deploy --dry-run` 通过；本地 Worker 实测 manifest / service worker 响应头、`/api/v1/health-check` 鉴权与 SSRF 拦截；无头浏览器实测命令面板、设置焦点陷阱、批量粘贴、标签筛选、删除撤销与 Web Share Target 预填。

第三批完成后验证：`npm run check` 通过（类型检查、74 项单元/Worker 测试、Vite 构建）；`npm run test:e2e` 的 3 条 Playwright 流程通过；`npm audit` 0 漏洞；`wrangler deploy --dry-run` 通过；本地 Worker 实测 Token/分享/Feed 的鉴权、作用域、脱敏与撤销行为。
