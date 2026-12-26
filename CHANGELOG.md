# 更新日志（Changelog）

记录 **Dataoer Nav** 各版本的更新明细，版本号与网页左下角 `Dataoer vX.Y.Z` 及 [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases) 保持一致。

## [未发布]

## [v0.11.0] - 2026-12-26

- 手动创建云端备份时可填写名称和备注。按标题、网址或标签搜索历史备份中的单条书签，恢复为副本，不覆盖已有书签。
- 回收站支持搜索、全选当前结果和批量恢复。同 ID 冲突记录留在回收站，原分类已删除的书签恢复后默认隐藏。
- 主分支稳定版本号升级时，在生产验证通过后从本日志生成 GitHub Release。
- 恢复备份前可预览书签与分类的增删改数量、设置及隐私金库变化。预览过期时停止恢复。
- 同步冲突支持展开对比书签与分类，区分仅本地、仅云端和同 ID 字段差异。合并时可逐项采用云端标题、网址、描述、备注、标签和备用线路。
- 选择云端字段后先备份本地和云端两份快照，任一失败即停止。整版替换须点击明确的操作按钮。

## [v0.10.2] - 2026-12-26

- 同步冲突处理必须先成功备份被覆盖版本，失败时保留冲突和待同步数据。备份期间阻止重复操作，点击冲突状态可返回处理窗口。
- 新设备默认仅本机保留 AI 密钥。编辑接口地址时清空密钥，云端地址变更不自动替换已绑定本机密钥的配置。
- 导入书签时单独选择搜索设置和 AI 地址、模型，默认都不导入，忽略文件中的密钥。
- 访客、只读密码、Feed 和公开分享采用字段白名单，不返回个人备注、备用线路、网络规则及搜索配置。地址按公开 HTTP(S) 规则过滤，排除内网地址、单标签主机名、IPv6 字面量和 ts.net 子域名。拥有同步密码的完整同步不受影响。

## [v0.10.1] - 2026-12-26

- 首页删除复用整理中心的回收保护，单次超过 200 条或回收站写入失败时停止删除。回收站可浏览全部保留记录。
- 导入按选中的目录与现有书签进行精确网址去重，保留不同锚点、查询参数和尾斜杠。
- 导入时重分配冲突的书签和分类 ID，同步调整父子关系和书签归属，拒绝分类 ID 重复的 JSON 文件。

## [v0.10.0] - 2026-12-25

### 书签整理中心支持批量加标签
- 可对选中的公开书签批量添加多个标签，按现有规范清理空格、重复值并限制数量。
- 中英文界面补齐对应文案，并增加整理中心端到端验证。

## [v0.9.1] - 2026-12-25

### 修复书签访问记录的初始化竞态
- 将访问记录事件监听改为布局阶段安装，并用同步 ref 更新最近访问列表，防止初次渲染后立即点击时丢失记录。
- 补充隐私书签不写入最近访问记录的回归检查。

## [v0.9.0] - 2026-12-25

- 待同步修改携带各自的基础版本和修订号。多个标签页各自保存草稿，发生版本差异时使用现有冲突处理流程。
- 同一个 Worker 实例内串行处理同步写入和备份恢复，并保留 24 小时的同步恢复点。Workers KV 的跨节点写入仍非原子操作。
- 数据设置新增本地操作历史。云端首次写入及大批量变更前建立自动备份，历史备份和近期恢复点可在数据设置查看。
- 书签和分类快照迁移到 IndexedDB，保留同步写入的 localStorage 镜像，以便立即刷新或数据库不可用时恢复。

## [v0.8.4] - 2026-12-25

- 整理中心删除和合并移除的书签会进入回收站，撤销和重做会同步更新回收站。切换搜索词会清除上一次选择。
- 重复书签检测保留路径、查询参数和末尾斜杠，避免把不同网址视为同一条书签。
- 恢复云端备份时校验版本，存在待同步修改或冲突时先处理这些修改。
- 同步队列写入或清除失败时显示提示。Service Worker 只清理本站应用的旧缓存，缓存异常时仍可使用网络响应。

## [v0.8.3] - 2026-12-24

### 顶部时钟与每日一言体验优化
- **时钟支持秒数与可选项**：首页时钟（`src/components/layout/ClockWidget.tsx`）新增秒数平滑滚动显示（`HH:MM:SS`），并在「设置 → 外观 → 首页组件显示」新增「时钟显示秒」开关（`showClockSeconds`，默认开启，支持实时预览与云同步；关闭「时钟与日期」时自动置灰禁用；关闭显示秒时自动切回每分钟校时以节省开销）。
- **每日一言移至顶部统计栏后方**：抽离独立组件 `src/components/layout/HitokotoInline.tsx`，将原本位于页面底部的「底部一言」移至顶部「XX 个分类 · XXX 个链接」后方，以细竖线形成规整三段式信息条，正文采用轻斜体配弯引号与低一级灰度区分层级，保留点击复制、悬停看全文、按钮刷新与按天缓存；同步移除 `LinkSections.tsx` 底部旧渲染。
- **文案统一**：外观设置中的开关文案同步更新为「每日一言 / Daily quote」并补齐中英文「时钟显示秒」词条。
- **全量校验**：通过前后端严格类型检查、136 项单元/Worker 测试、54 项 Playwright 端到端测试及预部署体检。

完整提交记录：[v0.8.2...v0.8.3 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.8.2...v0.8.3)

## [v0.8.2] - 2026-12-24

### 动效与文件导入体验升级（NumberFlow / React Dropzone）
- **数字平滑滚动动效（`@number-flow/react`）**：为首页时钟（`src/components/layout/ClockWidget.tsx`）、扩展小组件倒计时与天气温度（`src/components/layout/WidgetsBar.tsx`）、书签整理中心计数徽章（`src/components/modals/BookmarkOrganizerModal.tsx`）以及导入预览页统计数字接入 `NumberFlow` / `NumberFlowGroup`，自动遵循系统减弱动态效果偏好。
- **拖拽上传规范化（`react-dropzone`）**：重构 `src/components/modals/ImportModal.tsx` 的文件拖拽与选择上传区，为全弹窗、HTML 书签卡片与 JSON 备份卡片分别接入 `useDropzone`，补齐格式校验、可接收/拒绝拖拽高亮与防事件冒泡重复触发，并完整保留主页全局拖入兼容。
- **全量校验**：通过前后端严格类型检查、136 项单元/Worker 测试、54 项 Playwright 端到端测试及预部署体检。

完整提交记录：[v0.8.1...v0.8.2 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.8.1...v0.8.2)

## [v0.8.1] - 2026-12-24

### 交互组件套件升级（Sonner / Floating UI / cmdk）
- **全局消息弹窗升级（`sonner`）**：重构 `src/components/ui/DialogProvider.tsx` 内置 Toast，保留原有 `notify()` 接口完全兼容，新增自动深浅色主题同步、悬停暂停、滑动关闭、堆叠折叠动效与操作按钮支持。
- **浮层与右键菜单精准定位（`@floating-ui/react-dom`）**：升级 `src/components/layout/ContextMenu.tsx`（虚拟坐标锚点）与 `src/components/ui/AutoSortMenu.tsx`，通过 `flip` + `shift` + `autoUpdate` 实现屏幕边缘自动翻转与防溢出定位，替代原先硬编码宽高估算。
- **全局命令面板升级（`cmdk`）**：重构 `src/components/modals/CommandPalette.tsx`，原生支持实时分组过滤、站内/站外直达搜索、键盘上下循环导航与无障碍属性。
- **测试稳定性**：增强 `e2e/anchor.spec.ts` 批量删除撤销用例的持久化断言，通过全部 136 项单元/Worker 测试与 54 项 Playwright 端到端测试。

完整提交记录：[v0.8.0...v0.8.1 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.8.0...v0.8.1)

## [v0.8.0] - 2026-12-23

### 数据管理增强（重复链接智能合并与变更记录）
- 新增重复链接智能合并引擎（`src/utils/linkMerge.ts`）：支持将重复 URL 链接智能合并为主链接，自动聚合去重标签、合并备用访问路线（`routes`）、补全简介/备注/图标、保留置顶状态与最早创建时间。
- 书签整理中心接入「合并重复 (N)」一键入口：当当前视图存在重复 URL 链接时自动提示，支持一键合并且纳入 30 步撤销/重做栈，随时可回退。
- 新增轻量本地数据变更记录模块（`src/utils/changeLog.ts`）：记录批量删除、合并重复等关键数据变更的时间、类型与摘要（自动上限裁剪为 50 条）。
- 新增 `tests/dataManagement.test.mjs` 单元测试，通过全部 136 项单元/Worker 测试与 54 项 Playwright 端到端测试。

完整提交记录：[v0.7.3...v0.8.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.7.3...v0.8.0)

## [v0.7.3] - 2026-12-23

### 架构瘦身与模块拆分
- 将 706 行的 `worker/proxies.ts` 按职责拆分为 3 个独立子模块：`worker/aiProxy.ts`（AI 接口同源转发）、`worker/siteMetaProxy.ts`（网页元数据与回退图标抓取）、`worker/iconLibraryProxy.ts`（第三方图标库同源代理）；`worker/proxies.ts` 保留为统一重导出入口，对外接口与路由 100% 兼容、零行为回归。
- 通过前后端严格类型检查与 134 项单元/Worker 测试。

完整提交记录：[v0.7.2...v0.7.3 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.7.2...v0.7.3)

## [v0.7.2] - 2026-12-23

### 同步可靠性增强
- 增强 `worker/sync.ts` 同步写入与备份恢复的 `409` 版本冲突响应：除返回最新云端数据外，新增 `currentVersion` 与 `lastUpdatedBy`（含 `deviceId`、`browser`、`os`、`updatedAt`），便于前端与多设备同步排查冲突来源。
- 补强 `tests/worker.test.mjs` 冲突元数据断言，确认过期版本写入与恢复均返回精确冲突信息且不覆盖云端数据；通过 134 项单元/Worker 测试。

完整提交记录：[v0.7.1...v0.7.2 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.7.1...v0.7.2)

## [v0.7.1] - 2026-12-23

### 大数据性能优化与基准
- 排序算法复杂度优化：将 `src/utils/sorting.ts` 中 `moveCategoryLinkToEdge` 的可见子集查询由数组 `includes`（O(n²)）优化为 `Set` 查找（O(1)），消除大分类筛选排序时的二次复杂度瓶颈。
- 书签整理中心渐进分页渲染：`BookmarkOrganizerModal` 在大列表下默认首批挂载 100 条并提供「再加载 100 条 / 显示全部」按需展开，避免数千条书签一次性挂载全部 DOM 节点造成主线程卡顿，同时完整保留全选、指定位置、一键排序与批量操作能力。
- 新增 `tests/perfBenchmark.test.mjs` 大数据量性能回归基准测试，覆盖 5,000 条与 20,000 条（当前同步校验上限）链接的重排、置顶/指定位置、自动排序及精准快照恢复；通过 134 项单元/Worker 测试。

完整提交记录：[v0.7.0...v0.7.1 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.7.0...v0.7.1)

## [v0.7.0] - 2026-12-23

### 书签整理中心
- 新增独立的**书签整理中心**（`src/components/modals/BookmarkOrganizerModal.tsx`，按需懒加载、零首屏 JS 体积增量），非只读模式下可从桌面端顶栏设置旁或移动端「更多」菜单一键打开。
- 提供紧凑高密度列表视图，支持按分类筛选、关键词快速过滤、`@dnd-kit` 拖拽排序（含 `DragOverlay` 与触屏支持）、点击序号直接输入目标位置跳转、一键自动排序（标题/网址/添加时间/最近访问），以及单条快捷改分类、置顶与移到最前/最后。
- 支持多选批量整理（批量移动到指定分类、批量置顶/取消置顶、批量删除）与最多 30 步连续**撤销 / 重做**（支持 `Cmd/Ctrl+Z` 与 `Cmd/Ctrl+Shift+Z`）。
- 在 `src/utils/sorting.ts` 新增 `moveCategoryLinkToPosition` 纯函数，补齐中英文词条及单元/端到端回归测试；通过 132 项单元/Worker 测试与 54 项 Playwright 端到端测试。

完整提交记录：[v0.6.9...v0.7.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.9...v0.7.0)

## [v0.6.9] - 2026-12-23

### 数据可靠性补强
- 精准排序撤销：在 `src/utils/sorting.ts` 新增 `captureCategoryOrderSnapshot` / `restoreCategoryOrderSnapshot` 与 `capturePinnedOrderSnapshot` / `restorePinnedOrderSnapshot`，`src/hooks/useSorting.ts` 不再复制整份链接数组作为撤销快照，撤销时仅恢复 `order` / `pinnedOrder` 字段，保留排序期间并发发生的新增、编辑与远端同步内容。
- 标签筛选自动排序一致性：`sortCategoryLinksByPreset` 新增 `visibleOrderedIds` 支持，并在瀑布流父分类、子分类、单分类与子分组 4 处排序工具栏透传当前可见链接列表，确保标签筛选状态下执行一键自动排序时仅重排可见槽位，保持隐藏链接原位不动。
- 备份恢复结构复检与版本冲突保护：`worker/sync.ts` 的 `action=restore` 在写入主数据前先通过 `validateSyncDataShape` 校验备份格式（损坏或异常旧备份返回 HTTP `400` 拒绝恢复），并新增 `expectedVersion` 乐观锁版本校验；前端 `src/hooks/useSyncEngine.ts` 恢复备份时主动附带本地已知云端版本，若云端已被其他设备更新则返回 HTTP `409` 冲突并切入冲突状态，避免静默覆盖新数据。
- 新增 4 项回归测试（`tests/sorting.test.mjs` 与 `tests/worker.test.mjs`），通过 131 项单元/Worker 测试与 53 项 Playwright 端到端测试。

完整提交记录：[v0.6.8...v0.6.9 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.8...v0.6.9)

## [v0.6.8] - 2026-12-22

### 排序功能全面修复与交互升级
- 新增排序纯函数工具模块 `src/utils/sorting.ts`，统一收口链接重排、置顶归一化、移到最前/最后、一键自动排序及分类同级拖拽逻辑，并修复标签筛选状态下排序会打乱隐藏链接相对顺序的问题（改为仅交换可见项各自占用的排序槽位）。
- 修复触屏拖拽失效与视觉反馈问题：`SortableLinkCard` 补全 `touch-none select-none`、移除冲突的 transform 过渡样式并改为虚线占位框；`SortableLinkGrid` 新增 `TouchSensor`（长按 180ms 触发，避免与滚动冲突）及 `DragOverlay` 悬浮预览，卡片右上角新增快捷「移到最前 / 移到最后」按钮。
- 修复「常用推荐」分类下移后刷新强制回弹的问题：移除 `useDataStore.ts` 启动加载时强行置顶 `id === 'common'` 的逻辑，分类顺序完全按用户保存结果持久化。
- 升级为**即拖即存 + 可撤销**排序体验：调整顺序立即生效并自动防抖同步云端，切换分类不再静默回滚；排序工具条统一为「自动排序 ▾ / 撤销 / 完成」，支持按标题 A-Z、按网址 A-Z、最新添加、最早添加、最近访问一键重排并附带 Toast 撤销。`useSorting` 撤销状态改用 ref 兜底避免闭包陈旧。
- 补齐单分类视图（含子分类父分类）与移动端排序入口：移除 `canSortCategory` 对有子分类父分类的屏蔽限制，单分类视图标题栏与各子分组均提供清晰「排序」按钮。
- 「常用链接」（置顶区）与「分类管理」弹窗全面支持 `@dnd-kit` 拖拽排序 + `DragOverlay` + 快捷「移到最前 / 移到最后」按钮；其中置顶区拖拽列表 `SortableQuickList` 采用按需懒加载并在悬停/聚焦入口时预热，零首屏 JS 体积增量。
- 同步补充中英文国际化词条，新增 `tests/sorting.test.mjs`（6 项单元测试）与 2 项 Playwright 端到端测试（覆盖拖拽、即拖即存、撤销回滚、自动排序、`touch-action: none`、单分类父分类排序入口及「常用推荐」移动持久化）；通过 127 项单元/Worker 测试与 53 项 Playwright 端到端测试。

完整提交记录：[v0.6.7...v0.6.8 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.7...v0.6.8)

## [v0.6.7] - 2026-12-22

### 依赖小版本升级、Worker 类型收口与 Hook 测试
- 在既有 semver 范围内升级补丁与小版本依赖：`react` / `react-dom` 至 `19.3.1`、`tailwindcss` / `@tailwindcss/vite` 至 `4.3.5`、`wrangler` 至 `4.176.2`、`@playwright/test` 至 `1.66.1`、`@vitejs/plugin-react` 至 `5.2.0`、`@cloudflare/workers-types` 至 `4.20260702.1`、`@types/node` 至 `22.20.8`（跳过破坏性大版本，`npm audit --omit=dev` 保持 0 漏洞）。
- 清理 `worker/` 全目录 41 处 `any` 类型（清零）：在 `worker/types.ts` 定义 `WorkerCategory`、`WorkerLink`、`WorkerSiteSettings` 并收紧 `KVNamespaceInterface.get` 返回类型为 `Promise<unknown>`；同步更新 `worker/http.ts`、`worker/auth.ts`、`worker/sync.ts`、`worker/shares.ts`，并复用共享的 `isCategoryOrAncestorHidden` 消除重复逻辑。
- 从 `src/hooks/usePageFileDrop.ts` 抽离 `isSupportedBookmarkDropFile`、从 `src/hooks/usePaletteCommands.ts` 抽离 `buildPaletteCommands`，并新增 `tests/hooksHelpers.test.mjs`（2 项单元测试）。
- 通过 121 项单元/Worker 测试与 51 项 Playwright 端到端测试。

完整提交记录：[v0.6.6...v0.6.7 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.6...v0.6.7)

## [v0.6.6] - 2026-12-22

### 本地凭据增强
- 隐私分组加密升级至 `v2` 格式：采用 OWASP 推荐的 PBKDF2-HMAC-SHA256 **600,000 次**迭代（原 `v1` 为 100,000 次），完全兼容读取旧版 `v1` 密文；用户成功解锁旧金库时在本地透明重加密升级为 `v2` 并更新状态（升级异常不阻断解锁）。
- 新增 `src/utils/credentialStorage.ts`，统一收口 `SYNC_PASSWORD` 与 `VIEW_PASSWORD` 读写路径；在「设置 → 数据」新增「仅本次会话记住同步密码与访问密码」开关（支持中英文，默认关闭兼容旧习惯），开启后密码立即迁移至 `sessionStorage` 并清除 `localStorage` 残留，关闭标签页即自动失效；关闭开关时自动迁回。
- 新增 `tests/credentialsAndVault.test.mjs`（2 项单元测试）及 2 项 Playwright 端到端测试；通过 119 项单元/Worker 测试与 51 项 Playwright 端到端测试。

完整提交记录：[v0.6.5...v0.6.6 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.5...v0.6.6)

## [v0.6.5] - 2026-12-22

### 写入安全与密码防爆破
- Worker 同步写入与备份接口新增 `validateSyncDataShape` 数据结构校验：强制校验 `data`、`links`、`categories` 类型与数量上限（20,000 条链接 / 2,000 个分类）、链接 `id`+`url`、分类 `id`+`name` 及 `meta`/`searchConfig`/`aiConfig`/`siteSettings`/`privateVault` 字段形状，畸形写入直接返回 HTTP `400`。
- 脱敏 `worker/sync.ts` 的未捕获异常响应：内部 `console.error` 记录详情，对外统一返回通用提示，避免泄露底层错误细节。
- 修复备份数量上限清理排序：新增 `parseBackupKeyTime` 正确剥离 `rollback-` 前缀并按备份 key 的 UTC 时间戳排序（仅无时间戳旧 key 回退 `metadata.updatedAt`），防止设备时钟偏移或回滚备份长期占用配额。
- 全站密码鉴权入口（`sync`、`shares`、`tokens`、`ai-proxy`、`meta`、`icon-library`、`health-check`）新增基于客户端 IP 与鉴权域的失败限流防爆破（60 秒窗口最多 10 次错误密码尝试，超限返回 HTTP `429` + `Retry-After`；匿名请求不计入失败次数；单次请求不重复计数），并预留可选的 Cloudflare 原生 `AUTH_RATE_LIMITER` 绑定（`wrangler.toml` 附注释模板）。
- 新增 4 项 Worker 安全与边界测试；通过 117 项单元/Worker 测试。

完整提交记录：[v0.6.4...v0.6.5 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.4...v0.6.5)

## [v0.6.4] - 2026-12-22

### 部署稳定性与新版本提示
- 新增 `src/utils/chunkRecovery.ts` 并在 `src/main.tsx` 监听 `vite:preloadError`、在 `ErrorBoundary` 兜底识别各浏览器动态模块/CSS 加载失败；通过 `sessionStorage` 15 秒冷却窗口保证部署后旧标签页最多自动刷新一次，离线或存储异常时不刷新，冷却期内放行给错误页显示清晰提示与手动重载按钮。
- 新增 `src/utils/appUpdate.ts` 与左下角 `AppUpdateBanner.tsx`（主站与 `?share=` 只读分享页均生效，支持中英文、点击刷新与关闭），同时监测 Service Worker 更新与 `/` 入口 JS 哈希变化（切回标签页或每 30 分钟节流检测，即使 `sw.js` 未改也能及时发现新版）。
- `public/sw.js` 升级至 `dataoer-nav-v3`：移除安装即静默 `skipWaiting()`，改为监听 `SKIP_WAITING` 消息，避免用户操作中途静态资源缓存被后台静默切换。
- 新增 `tests/deployStability.test.mjs`（6 项单元测试）及 2 项 Playwright 端到端测试；通过 113 项单元/Worker 测试与 49 项 Playwright 端到端测试。

完整提交记录：[v0.6.3...v0.6.4 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.3...v0.6.4)

## [v0.6.3] - 2026-12-22

### 核心大文件模块化拆分
- 将 Cloudflare Worker 后端路由与业务从 2,501 行单文件 `worker/index.ts` 拆分为 72 行纯路由分发入口及 8 个职责单一、单向无环的子模块：`worker/types.ts`、`worker/http.ts`、`worker/auth.ts`、`worker/sync.ts`、`worker/proxies.ts`、`worker/shares.ts`、`worker/health.ts` 与 `worker/static.ts`，所有 API 路径、鉴权与响应行为保持 100% 兼容。
- 从 `src/App.tsx`（1,859 行降至 1,604 行）抽离命令面板命令组装 `src/hooks/usePaletteCommands.ts` 与页面级书签拖拽导入 `src/hooks/usePageFileDrop.ts`，并在 `src/hooks/index.ts` 统一导出。
- 从 `src/components/modals/LinkModal.tsx`（1,429 行降至 1,150 行）拆出图标区块 `LinkIconSection.tsx`、多线路编辑器 `LinkRoutesEditor.tsx` 与更多选项区块 `LinkMoreOptionsSection.tsx`。
- 同步更新项目级 `AGENTS.md` 架构目录地图，反映模块化后的 Worker 文件布局与按需加载的 `src/i18n/` 目录。
- 前端与 Worker 严格类型检查（`--noUnusedLocals`）零报错，通过 107 项单元/Worker 测试与 47 项 Playwright 端到端测试。

完整提交记录：[v0.6.2...v0.6.3 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.2...v0.6.3)

## [v0.6.2] - 2026-12-22

### 全站英文闭环与入口按需拆包
- 将国际化词典拆分为默认内联的 `src/i18n/zh.ts` 与动态按需加载的 `src/i18n/en.ts`（独立 chunk 约 70.9 kB / gzip 20.0 kB）；默认中文访问零额外请求，英文用户启动前自动预载避免闪烁，运行时切换语言即时加载并刷新视图。
- `src/main.tsx` 改为按需懒加载只读分享页 `SharedView`（独立 chunk 约 5.4 kB / gzip 2.0 kB），普通首页访问不再加载分享页代码；英文分享页加载后自动切换并拉取英文词典。
- 补齐 400+ 条双语词条，完成链接编辑/批量粘贴弹窗、图标库浏览器、分类管理、搜索源配置、右键菜单、主区与批量编辑工具栏、命令面板、系统提示与确认弹窗、异常兜底页、同步状态气泡、隐私分组、链接巡检、元数据与 Iconify 服务等核心界面的英文闭环。
- 强化 `tests/i18n.test.mjs` 词典键集合一致性、无重复与英文零汉字检查，并新增 2 项 Playwright 端到端测试验证按需拆包与全站英文体验。
- 通过 107 项单元/Worker 测试与 47 项 Playwright 端到端测试。

完整提交记录：[v0.6.1...v0.6.2 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.1...v0.6.2)

## [v0.6.1] - 2026-12-22

### 安全加固与死代码瘦身
- Worker 同步写入与备份接口增加 10 MiB 单次请求体上限（超限返回清晰 HTTP `413`），并在每次创建备份或恢复回滚点后自动保留最近 30 份云端备份，避免长期无上限堆积。
- 在「设置 → AI 助手」新增「仅本机保存 API Key（不同步到云端）」开关（支持中英文）：开启后云端同步与备份自动剥离明文 `apiKey`，仅保留 `baseUrl` 与模型名，且云端拉取不会覆盖本机密钥。
- 清理 `geminiService.ts` 中约 160 行不会触发的旧 Gemini 调用死分支（`geminiService` 产物缩小 21%），保留并强化旧 Gemini 配置拒绝与发送前拦截护栏。
- 新增 `src/utils/authHeaders.ts`，统一替换 8 个文件中重复的 `X-Sync-Password` / `X-View-Password` 请求头拼装逻辑。
- 通过 107 项单元/Worker 测试与 45 项 Playwright 端到端测试。

完整提交记录：[v0.6.0...v0.6.1 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.6.0...v0.6.1)

## [v0.6.0] - 2026-12-22

### 部署运维自动化与双语文档
- 新增 4 条开箱即用的运维与部署命令：
  - `npm run doctor`：检查 Node 版本、依赖、锁文件版本同步、`.gitignore` 保护、Wrangler 配置与构建状态（支持 `--json` / `--auth`）。
  - `npm run setup`：交互或非交互生成未跟踪的 `wrangler.local.toml`，默认拒绝覆盖已有配置（须显式 `--force`），自动校验 Worker 名称与 32 位 KV ID。
  - `npm run deploy:check`：部署前自动校验版本同步、真实 KV ID、`dist/` 产物并执行 `wrangler deploy --dry-run`（支持 `--template` / `--build` / `--json`）。
  - `npm run verify`：部署后自动验收线上首页、入口 JS 哈希与版本号、`sw.js` 缓存策略、`whoami` 与 `/api/v1/feed` 鉴权（支持 `--json`）。
- 新增项目级 [AGENTS.md](AGENTS.md)，为接手项目的 AI 助手明确架构边界、标准命令、敏感信息护栏、人工确认节点及已移除功能防回归清单。
- 仓库 README 升级为双语可切换：默认中文 [README.md](README.md) 与完整英文 [README_EN.md](README_EN.md) 顶部互切，并同步更新功能说明（标明标签默认关闭、零 Web 字体、最近访问与本地存储用量）及自动化部署清单。
- GitHub Actions CI 新增 `npm run doctor && npm run deploy:check -- --template` 预检步骤。
- 通过 104 项单元/Worker 测试与 44 项 Playwright 端到端测试。

完整提交记录：[v0.5.7...v0.6.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.7...v0.6.0)

## [v0.5.7] - 2026-12-22

### 数据可靠性与存储写入优化
- 本地数据写入改为短时合并 + 空闲时段落盘（`requestIdleCallback`），并在 `pagehide`、`beforeunload`、`visibilitychange` 与卸载时同步强制刷盘，减少主线程阻塞并确保刷新或切后台不丢数据。
- 消除云端同步链路中的重复序列化：输入引用未变直接跳过，变更时单次 `JSON.stringify` 复用至变更检测、outbox 去重与元数据拼装，10,000 条链接（1.74 MB JSON）序列化中位数耗时由 10.65 ms 降至 1.91 ms（-82%）。
- 在「设置 → 数据」新增浏览器本地存储空间用量条与分级预警（≥70% 警告、≥90% 危急，支持中英文）。
- 补充多设备并发编辑冲突/自动备份/合并、离线队列恢复交叉远端备份恢复，以及 3,000 条链接即时刷新落盘的自动化回归测试。
- 通过 98 项单元/Worker 测试与 44 项 Playwright 端到端测试。

完整提交记录：[v0.5.6...v0.5.7 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.6...v0.5.7)

## [v0.5.6] - 2026-12-22

### 性能与代码瘦身
- 设置中心 6 个标签页改为按需懒加载：首次打开设置加载体积由 124.08 kB（gzip 25.00 kB）降至 19.60 kB（gzip 6.11 kB），其余标签页在切换时加载。
- 图标选择器与新增/编辑链接弹窗中的第三方图标库浏览器（`IconLibraryBrowser`，26.94 kB / gzip 7.24 kB）改为按需懒加载，仅打开第三方/自定义图标面板时下载。
- 移除 Manrope 字体声明并卸载 `@fontsource/manrope`，全站统一采用系统字体栈，产物不再包含 `.woff2` 字体文件，首页零 Web 字体请求。
- 稳定传给 `MainHeader` 与 `LinkSections` 的回调函数及小组件插槽引用，恢复 `React.memo` 缓存效果；合并链接巡检统计为单次遍历 `useMemo`。
- 清理前端 6 处未使用变量、状态与导入，前端与 Worker 两侧 `tsc --noEmit --noUnusedLocals` 均零告警。
- 通过 91 项单元/Worker 测试与 41 项 Playwright 端到端测试。

完整提交记录：[v0.5.5...v0.5.6 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.5...v0.5.6)

## [v0.5.5] - 2026-12-22

### 使用体验精修
- 最近访问改为本机持久化保存（最多 20 条，不上传云端），刷新页面不再丢失；面板保持三行高度并支持滚动查看，自动去重并清理已删除或隐藏的链接，新增带二次确认的清空按钮；隐藏链接、隐藏分类及隐私分组链接均不写入记录。
- 移动端展开或收起搜索框时保留当前「站内 / 站外」搜索模式，不再自动切回站外搜索。
- 精简移动端顶部工具栏为菜单、站点名、搜索、添加与「更多（⋯）」，为长站点名称留出足够显示空间；主题切换、线路切换、排序入口与系统设置收进「更多」菜单并支持二级切换，同时修复桌面矮窗口下顶部工具按钮隐藏的样式冲突。
- 补全同步密码解锁页、图标选择器、快速访问面板与数据存储提示的中英文文案。
- 通过 91 项单元/Worker 测试与 40 项 Playwright 端到端测试。

完整提交记录：[v0.5.4...v0.5.5 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.4...v0.5.5)

## [v0.5.4] - 2026-12-22

### 界面精简与标签显示开关
- 移除“高光动态”开关及其背景光晕动画，保留自定义背景图、模糊和明暗遮罩设置。
- 标签功能改为“显示链接标签”开关，默认关闭：隐藏卡片标签、标签筛选、编辑表单与批量/AI 整理中的标签项，关闭时搜索不匹配隐藏标签；已有标签数据保留，可在“设置 → 外观”重新开启。
- 分享页面同步按该开关决定是否展示标签。
- 通过 91 项单元/Worker 测试与 35 项 Playwright 端到端测试。

完整提交记录：[v0.5.3...v0.5.4 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.3...v0.5.4)

## [v0.5.3] - 2026-12-22

### 安全清理与加载性能优化
- 自动清理旧版 Gemini 配置：移除旧 Gemini 密钥、接口地址与模型名，并在设置页提示清理结果；继续只支持第三方 OpenAI 兼容接口，旧 Gemini 密钥不会发往 OpenAI 兼容接口。
- 优化卡片渐进挂载批次，2000 条链接首屏初始挂载从约 72 张降至 24–48 张；置顶排序时主列表继续保持渐进挂载。
- 分类管理的图标选择器改为独立弹层，按 Esc 或点击遮罩只关闭最上层，关闭后焦点回到触发按钮。
- 通过 90 项单元/Worker 测试与 34 项 Playwright 端到端测试。

完整提交记录：[v0.5.2...v0.5.3 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.2...v0.5.3)

## [v0.5.2] - 2026-12-22

### 全站界面与交互优化
- 设置页采用分栏导航，添加、编辑、分类管理、搜索源、导入导出等弹窗统一配色、字体、输入控件与按钮，兼顾深色和移动端。
- 主页面宽度滑块支持超过 1600px 后继续加宽卡片，拖动时保持布局稳定，松手后应用新宽度；页面两侧空白区支持滚轮滚动，并显示主内容滚动条。
- 置顶网站集中在顶部常用链接面板，支持排序，移除主内容区和侧栏的重复置顶入口。
- 搜索框新增一键清空按钮；AI 设置统一为第三方 OpenAI 兼容接口，保留 Ollama 和 LM Studio 预设。
- 更新 README 界面截图与功能介绍。

完整提交记录：[v0.5.1...v0.5.2 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.1...v0.5.2)

## [v0.5.1] - 2026-12-22

### 首页布局修复
- 兼容旧版问候语和时钟配置，恢复大字号问候、时钟和左侧搜索框。
- 右侧常用链接面板展示全部置顶链接，保持三行高度并支持滚动。
- 默认收起主内容区的重复置顶卡片，支持展开全部和排序。
- 恢复宽屏顶部导航菜单，增加旧配置和大批量置顶链接的回归验证。

完整提交记录：[v0.5.0...v0.5.1 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.5.0...v0.5.1)

## [v0.5.0] - 2026-12-21

### 全新导航界面
- 采用浅灰白底色、系统字体、细边框和轻阴影，重设计顶部、分类栏与导航卡片。
- 自适应内容宽度与紧凑卡片网格，大屏最多显示 8 列。
- 顶部整合问候、时钟、搜索、常用链接和当前页面的最近访问记录。
- 保留分类定位、搜索、编辑、排序、隐私分组和现有同步功能。

完整提交记录：[v0.4.10...v0.5.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.10...v0.5.0)

## [v0.4.10] - 2026-12-21

### 卡片、弹窗与分类交互优化
- 点击卡片内边距也能打开链接，触屏布局为独立编辑按钮预留空间。
- 嵌套弹窗中按 Esc 只关闭最上层，关闭后将键盘焦点还给触发按钮。
- 单个或批量删除分类后，可在 6.5 秒内撤销，恢复父子分类和仍在接收分类中的链接归属。

完整提交记录：[v0.4.9...v0.4.10 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.9...v0.4.10)

## [v0.4.9] - 2026-12-21

### 搜索体验优化
- 缓存链接搜索索引及拼音转换结果，减少重复计算，连续输入时优先响应输入操作。
- 支持空格或中英文逗号分隔的多关键词组合查询、双引号短语匹配，以及竖线分隔的任选匹配。
- 高亮标题、描述、标签及匹配的备注、网址和线路片段，拼音搜索高亮对应汉字；隐私分组解锁后同样支持组合查询。
- 搜索时自动回到结果顶部。相同模拟数据下，四倍 CPU 降速的 Chrome 浏览器中，2000 条链接的搜索结果响应时间中位数由 50ms 降至 20ms，10000 条链接由 211ms 降至 62ms。
- 87 项单元/Worker 测试、25 项 Playwright 端到端测试及生产构建通过。

完整提交记录：[v0.4.8...v0.4.9 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.8...v0.4.9)

## [v0.4.8] - 2026-12-21

### 分类定位精度优化
- 点击侧边栏分类时瞬间对齐实际标题至主内容区顶部 16px，折叠父子分类自动展开并定位，分批渲染引起的布局变化在短时间内自动校正。
- 为末尾分类补充必要的滚动空间，快速连续点击始终跟随最新目标；用户手动滚动时停止校正。
- 本地 Chrome 测试中，130 个链接的远距离跳转标题位置由 248px 改善至 16px，1844 个链接场景由 101.5px 改善至 15.5px，折叠父子分类展开后由 280.5px 改善至 15.5px。
- 83 项单元/Worker 测试、22 项 Playwright 端到端测试及生产构建通过。

完整提交记录：[v0.4.7...v0.4.8 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.7...v0.4.8)

## [v0.4.7] - 2026-12-21

### 云端同步可靠性优化
- 同步请求加入 15 秒超时限制，临时网络及服务端失败从 5 秒起指数退避自动重试，遵守服务端 `Retry-After`；鉴权失败或版本冲突暂停自动推送。
- 持久化最新待同步快照，断网恢复或重新打开页面后继续同步，统一串行推送队列，避免旧响应覆盖较新的本地编辑。
- 为每次同步变更分配稳定的变更 ID，云端已提交但响应丢失时可安全确认同一次变更，避免重复增加版本号。
- 新增弱网、断网重连、请求超时、503、响应丢失、刷新恢复、鉴权失败及冲突暂停等浏览器回归测试；82 项单元/Worker 测试、15 项 Playwright 端到端测试和生产构建通过。

完整提交记录：[v0.4.6...v0.4.7 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.6...v0.4.7)

## [v0.4.6] - 2026-12-21

### 大量导航卡片渲染优化
- 当导航链接达到 200 条时，浏览界面按视口分批挂载卡片，提前加载即将进入视口的区块；已浏览卡片保留，分类瞬间定位和搜索正常工作。
- 排序与批量编辑继续使用完整卡片列表，保留原有拖拽和多选交互。
- 本地 Chrome 四倍 CPU 降速测试（每组 3 次取中位数）：2000 张卡片、20 个分类的初始挂载量由 2000 降至 48，首张卡片就绪时间由 593 ms 降至 403 ms；单个 2000 张卡片分类由 977 ms 降至 396 ms。
- 新增大数据量分类定位、窗口缩放和搜索回归测试，78 项单元/Worker 测试及 6 项 Playwright 端到端测试通过。

完整提交记录：[v0.4.5...v0.4.6 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.5...v0.4.6)

## [v0.4.5] - 2026-12-21

### 首屏资源与图标加载优化
- 将新增/编辑链接弹窗也改为使用时加载，取消首页剩余的自动弹窗预取。
- Lucide 图标改为常用图标与首字母分组加载，减少动态导入表与碎片化资源请求，保留常见名称格式和历史图标别名。
- 自定义图标名称校验增加防抖，并在校验未完成或名称无效时禁止确认，避免快速输入导致误选。
- 本地 Chrome 冷缓存对比 v0.4.4：默认首页 JS 请求由 15 个减至 3 个，gzip 下载量由 195.5 KB 降至 169.7 KB；包含冷门图标的首页由 247.3 KB 降至 181.8 KB。
- 78 项单元/Worker 测试及 5 项 Playwright 端到端测试全部通过，新增图标别名及无效输入校验测试。

完整提交记录：[v0.4.4...v0.4.5 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.4...v0.4.5)

## [v0.4.4] - 2026-12-20

### 首屏性能与缓存优化
- 图标按需加载：冷门 Lucide 图标改用 `dynamicIconImports` 只加载对应单图标模块，并把默认分类用到的 `Palette`、`Gamepad2` 加入首屏内联图标；图标选择器仅在输入自定义图标名时按需校验，不再在打开时拉取整套图标库。
- 空闲预取收敛：首屏加载完成后仅预取最高频的新增/编辑链接弹窗，其余弹窗留到打开时按需加载，减少空闲流量与首屏资源争用。
- 移除未使用的 Outfit 字体声明与 `@fontsource/outfit` 依赖，构建产物不再包含 4 个无用的 woff2 字体文件。
- Service Worker 缓存版本升至 `v2`，旧版本缓存自动清理，并为静态资源与运行时缓存增加条目上限（80 / 60），防止历史哈希文件无限累积占用用户空间。

完整提交记录：[v0.4.3...v0.4.4 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.3...v0.4.4)

## [v0.4.3] - 2026-12-17

### 部署配置与安全
- 将个人部署配置（自定义域名路由与真实 KV 命名空间 ID）从 `wrangler.toml` 抽离，保留 `wrangler.toml` 作为公开模板。
- `.gitignore` 新增 `wrangler.local.toml`；`package.json` 新增 `deploy:workers:local` 脚本以通过 `-c wrangler.local.toml` 发布。
- `README.md` 补充本地私有部署配置文件的使用说明。

完整提交记录：[v0.4.2...v0.4.3 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.2...v0.4.3)

## [v0.4.2] - 2026-12-17

### 文档与截图
- 新增 `docs/screenshots/` 英文设置页截图，覆盖网站、AI 助手、外观（浅色/深色）、图标库、数据管理（浅色/深色）与扩展标签页，以及 AI 批量整理弹窗。

完整提交记录：[v0.4.1...v0.4.2 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.1...v0.4.2)

## [v0.4.1] - 2026-12-17

### 国际化
- 补齐设置页剩余历史文案的英文翻译：网站、AI 助手、外观、图标库、数据、扩展六个标签页及其卡片、提示、确认框与错误信息均已接入中英文；同时覆盖设置流程打开的导入、导出、AI 批量整理与同步冲突弹窗，以及站长只读权限提示中的操作名。
- 新增 i18n 回归测试：校验词条唯一性与中英文完整性、英文文案不含中文、源码中静态 `t()` / `translate()` 键均存在，以及动态词条和语言切换插值；Playwright 新增英文设置页六个标签无中文残留的端到端检查。
- 单元/Worker 测试增至 78 项；Playwright 端到端测试增至 4 条。

完整提交记录：[v0.4.0...v0.4.1 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.4.0...v0.4.1)

## [v0.4.0] - 2026-12-17

### 第三批能力
- AI 批量整理：为链接生成描述、标签与分类建议，逐条预览、编辑、勾选后再应用；新增 Ollama / LM Studio 本地模型预设。
- 多工作区与可选组件：侧边栏切换工作区；便签、倒计时、天气默认关闭、按需懒加载，个人组件数据不会下发给公开访客。
- 只读分享与开放 API：可创建带有效期或永久的分类/全站只读分享页；支持密码管理、哈希存储的只读/写入 API Token，以及 `GET /api/v1/feed` JSON Feed。隐藏分类、隐藏链接、隐私金库、AI 配置与个人组件均不会进入公开分享或 Feed。
- 中英文切换、首次使用向导与帮助中心；英文优先覆盖导航栏、侧边栏、命令面板、设置外壳、共享页与第三批新增模块。
- 抽取背景、时钟、回到顶部、批量粘贴与全局快捷键等组件，加入全局 ErrorBoundary；新增 3 条 Playwright 端到端测试并在 CI 中运行。
- 单元/Worker 测试增至 74 项；`npm audit` 0 漏洞。

完整提交记录：[v0.3.0...v0.4.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.3.0...v0.4.0)

## [v0.3.0] - 2026-12-17

### 第二批能力
- 链接标签（多选 AND/OR 筛选）与站内搜索相关度排序、全拼/首字母匹配、按需加载拼音数据。
- 命令面板与全局快捷键（`⌘/Ctrl+K`、`/`、`N`、`1–9`、`?`、`Esc`），并为主要弹窗补齐焦点陷阱与 ARIA 标注。
- 批量粘贴 URL、页面拖拽导入书签 HTML / JSON、PWA Web Share Target，以及 `extension/` 下的 MV3 快速保存扩展。
- PWA manifest 与 service worker 应用壳/静态资源离线缓存；同步 outbox 持久化与联网自动退避重试，数据页新增同步诊断和重试/丢弃入口。
- Worker 新增站长鉴权的手动链接健康巡检端点；卡片展示异常徽标，支持当前视图/全部巡检与忽略名单。
- 同步冲突差异摘要、本地/云端对比、合并与自动备份；回收站（30 天）与删除撤销；浏览器书签 HTML 导出。
- 测试增至 68 项，并完成本地 Worker、无头浏览器交互冒烟与部署 dry-run 验证。

完整提交记录：[v0.2.6...v0.3.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.6...v0.3.0)

## [v0.2.6] - 2026-12-17

### 安全与同步可靠性
- 云端写鉴权改为 fail-closed：未配置同步密码时，线上写入与同步一律拒绝，仅 localhost 本地开发保留免密写入。
- 站长模式公开只读响应不再下发 `aiConfig`、`privateVault`，并移除 `meta.deviceId` / `browser` / `os`。
- 修复 `expectedVersion` 缺省绕过冲突检查的问题：客户端无本地版本时以 `0` 为基线，Worker 对缺失或过期版本返回 409，只有显式 `force: true` 才允许覆盖。
- 新增 CSP / HSTS，移除 `user-scalable=no`，写接口 CORS 收紧为同源；主题初始化脚本移至 `public/theme-init.js` 以满足 `script-src 'self'`。
- 同步失败原因在右下角状态条与设置页可见，浏览器恢复在线后自动重试最近一次失败的推送；新设备遇到 401 进入同步密码解锁引导页，不再展示示例数据。

### 部署与工程
- 升级 wrangler 至 4.175.0，清理 `npm audit` 漏洞（0 漏洞）；`dev:workers` 保留 localhost 免密开发语义（`--infer-origin-from-routes=false`）。
- 新增 `docs/ROADMAP.md` 优化评估与分阶段实施清单；自动化测试增至 59 项。

完整提交记录：[v0.2.5...v0.2.6 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.5...v0.2.6)

## [v0.2.5] - 2026-12-16

### 体验优化
- 点击左侧分类卡片时，主内容区瞬间定位到对应区块，不再有平滑滚动过渡动画；底部「回到顶部」按钮同步改为瞬间定位。

完整提交记录：[v0.2.4...v0.2.5 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.4...v0.2.5)

## [v0.2.4] - 2026-12-12

### 多源第三方图标库检索与浏览
- 接入四大内置第三方图标库：**HD-Icons**（1800+ 高清彩色圆角、覆盖国内与 NAS 常用应用）、**Dashboard Icons**（3600+ 自托管/SaaS 图标）、**selfh.st/icons**（3000+ 矢量自托管图标）及 **Iconify**（支持自托管/彩色过滤与单色配色）。
- 支持中英文关键词联想检索（如搜索 `飞牛`、`群晖`、`软路由`、`网盘`、`影音` 自动扩展匹配并按相关度排序），自动将 `raw.githubusercontent.com` 与 GitHub 文件地址改写为 `jsDelivr` CDN 加速地址并联动暗色黑图标检测。

### 自定义图标库订阅与同源代理
- 支持订阅最多 10 个社区或自建 JSON 图标源（自动识别 `HD-Icons`、`selfh.st`、`Dashboard Icons`、通用数组与扁平字典五种格式），并在「设置 → 图标库」提供源开关、30 分钟本地索引缓存清理及连通性测试预览。
- 浏览器直连遇到跨域受限时，自动回退至站长密码鉴权且带 SSRF 防护的 Worker 同源代理接口 `POST /api/v1/icon-library`（限制 2MB 体积与 10 秒超时）。

### 「我的图标」复用池、文字徽章与双入口打通
- 新增可复用「我的图标」池（最多 80 个、本地图片总配额 512 KB 随云端同步）：支持批量上传压缩（`96px` / `≤32KB`）、填写外链或 `selfhst:docker` 类 Iconify 简写、在第三方库悬停星标收藏，以及内置 1–4 字渐变文字徽章生成（`圆角`/`圆形` + 8 套配色）。
- 链接编辑/添加弹窗「图标库」面板升级为统一多源浏览器并支持一键收藏当前图标；分类管理同步升级图标选择器，支持从第三方库与「我的图标」选图（加载失败自动回退默认图标）。

### 工程测试
- 新增 GitHub/jsDelivr 改写、五种图标库格式解析与 XSS URL 过滤、中文别名检索排序、容量预算、文字 SVG 转义、CORS 代理回退及 `/api/v1/icon-library` 鉴权与 SSRF 防护单元测试，全量自动化测试增至 58 项。

完整提交记录：[v0.2.3...v0.2.4 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.3...v0.2.4)

## [v0.2.3] - 2026-12-12

### 主页面宽度可调与卡片列数自适应
- 新增主页面宽度自定义配置（`contentMaxWidth`）：支持 `960px–2400px`（步进 `40px`，默认 `1600px`）与 `铺满 (100%)`，内置 5 档快捷预设（`1200` / `1600` / `1920` / `2240` / `铺满`），同步写入本地配置与云端同步数据。
- 卡片网格取消固定屏幕断点限制，改用容器宽度自适应排列（`repeat(auto-fill, ...)`）：详情卡 `≥256px`、简约卡 `≥224px`、小图标宫格 `≥116px`（窄屏自动收紧），加宽主页面后每行自动容纳更多列，卡片稀疏时不强行拉宽；同步兼容拖拽排序网格与瀑布流区块估算高度。

### 实时预览与快捷调校
- 顶栏桌面端视图切换旁新增页面宽度调节弹出面板，无暗色遮罩与模糊遮挡，拖动滑块或点击预设即可通过 CSS 变量即时预览整页加宽与多列重排效果，收起自动保存。
- 「设置 → 外观」新增主页面宽度滑块、预设档位与实时列数测算，拖动宽度滑块或按住「按住看页面」时设置弹窗自动半透明并暂时隐藏背景遮罩，无需点击保存即可观察背后页面变化，关闭取消自动还原原配置。

### 工程测试
- 新增页面宽度归一化、滑块映射、三种卡片列宽模板、列数随宽递增与窄屏保护及瀑布流高度估算单元测试，全量自动化测试增至 49 项。

完整提交记录：[v0.2.2...v0.2.3 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.2...v0.2.3)

## [v0.2.2] - 2026-12-12

### 滚动流畅度与界面轻量化专项优化
- 精简重绘与动画开销：顶栏、侧栏、搜索框、批量工具条与同步状态指示器取消多层实时毛玻璃特效（`backdrop-blur`）改为实底；移除「添加」按钮常驻扫光动画、侧栏品牌光标跳动、卡片缩放悬浮等装饰动画，首页时钟改为按整分钟刷新。
- 简化并隔离背景合成层：移除暗色模式整屏 SVG 噪点滤镜与混合模式；关闭「高光动态」时改为纯净底色（取消网格与光晕渲染），并通过 `contain: strict` 隔离背景图层，自定义模糊壁纸固定独立合成层。
- 瀑布流滚动定位去重排与状态解耦：拆出外置轻量锚点状态仓库（`createStreamAnchorStore`）让侧栏独立订阅变化而不触发主列表区重渲染；滚动监听改为读取预缓存区块偏移量（结构或高度变化时由 `ResizeObserver` 刷新），每帧零布局重排；「回到顶部」按钮显隐改由局部 Ref 控制，侧栏跟随滚动改用即时定位。
- 瀑布流补回屏外跳过绘制：为置顶区块与各分类区块加上 `content-visibility: auto`、`contain: layout style` 及 `estimateStreamSectionHeight` 估算高度占位（拖拽排序中自动豁免），浏览器仅绘制视口附近卡片。
- 推迟暗色黑图标像素检测：通过 `getCachedDarkTreatment` 与 `scheduleDarkIconDetection` 将 Canvas 采样移出滚动关键帧，改在浏览器空闲时段（`requestIdleCallback`）每批最多 4 个异步处理，支持组件卸载时取消。

### 工程测试
- 新增外置锚点去重订阅、瀑布流区块高度预估与空闲分批图标采样单元测试，全量自动化测试增至 41 项。

完整提交记录：[v0.2.1...v0.2.2 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.1...v0.2.2)

## [v0.2.1] - 2026-12-12

### 连贯瀑布流与左侧锚点定位
- 新增「连贯瀑布流」主界面浏览模式并设为默认：按两级分类树纵向连续展示置顶与全部分类区块，无需在左侧频繁切页即可顺滑浏览；同时在「设置 → 外观」保留一键切回原「单分类切换」模式。
- 瀑布流下左侧菜单改为锚点定位与滚动跟随高亮（ScrollSpy）：点击分类自动展开被折叠区块并平滑滚动定位（含点击防抖锁与人工滚动即时接管），向下浏览时侧边栏自动高亮当前可视区块并在溢出时自动滚入视图，折叠态下子分类高亮自动回退至父分类。
- 瀑布流各分类区块支持独立折叠记忆（`__stream__` 作用域，与单分类模式互不干扰）、行内 `+` 预设分类添加链接及行内拖拽排序保存/取消；滚动超过 360px 时右下角显示「回到顶部」快捷按钮。
- 瀑布流下批量编辑改为底部居中悬浮毛玻璃工具条，严格对齐当前展开区块的屏幕视觉顺序以支持 `Shift+点击` 跨区连选与全选，「移动」菜单根据底部空间自动向上弹出；兼容隐私分组与站内搜索一键返回全部导航。

### 工程测试
- 新增瀑布流分块布局、折叠过滤视觉顺序、ScrollSpy 偏移与触底高亮及配置归一化单元测试，全量自动化测试增至 38 项。

完整提交记录：[v0.2.0...v0.2.1 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.2.0...v0.2.1)

## [v0.2.0] - 2026-12-12

### 卡片视图与排版效率
- 保留「详情视图（大图标）」为默认样式与「简约视图」，新增可选第三种「小图标宫格」视图（桌面端自适应 `3–10` 列紧凑排列，悬停预览简介/备注与线路标识），支持顶栏快捷按钮组与「设置 → 外观」一键切换并兼容拖拽排序。
- 父分类子分组支持点击标题折叠/展开并本地记忆，多子分组时顶栏自动提供「全部折叠 / 全部展开」按钮。
- 「设置 → 外观」新增首页问候语、时钟与日期、底部一言独立开关（关闭一言后不再请求外部接口）。

### 单卡片多线路与内外网切换
- 每张卡片支持添加最多 6 条备用线路（内置 `内网`、`公网`、`Tailscale` 快捷标签），顶栏新增全局线路切换器（`自动切换` / `默认` / 任一线路名）。
- 「网站设置」支持配置最多 20 条访问域名自动匹配规则（支持 `lan` 内网别名与 `*` 通配符）。
- 卡片右键菜单新增「全部线路」子菜单（含访客只读模式），支持一键打开或复制任意线路；站内搜索与重复链接检测同步覆盖备用线路。

### 按分类导出分享与 Iconify 图标检索
- 「设置 → 数据」新增按二级分类树勾选导出的分享弹窗（选中子分类自动带出父分类，默认不含多行备注与隐藏项且永不导出 AI/隐私密钥），支持一键复制或下载 JSON；修复书签导入保留父子分类层级的问题。
- 链接编辑弹窗新增开源 `Iconify` 图标检索面板（支持自托管/彩色优先排序、8 个常用自建服务快捷标签及单色图标配色），并为 SVG 启用跨域匿名采样以兼容暗色模式黑图标反白。

### 工程测试
- 新增 `v0.2.0` 核心功能单元测试，全量自动化测试增至 33 项。

完整提交记录：[v0.1.9...v0.2.0 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.1.9...v0.2.0)

## [v0.1.9] - 2026-12-12

### 高频体验与界面精修
- 修复中文输入法组合态按回车误触站外搜索的问题；新增非输入态按 `/` 快速聚焦搜索框、按 `Esc` 失焦。
- 桌面端为页面与设置弹窗预留滚动条槽位（`scrollbar-gutter: stable`），消除切分长短分组与设置页签时的版心左右抖动。
- 新增暗色模式深黑图标本地轻检测：纯黑透明单色图标自动反白，极深彩色透明图标自动垫柔和浅灰衬底，跨域图片静默降级。
- 自定义背景图新增模糊度（`0–32px`）与浅色/深色独立遮罩浓度（`0–90%`）滑块及双模实时预览，大模糊自动外扩图层防露白边。
- 批量编辑支持按住 `Shift` 点击连续区间选择/反选（含父分类子分组视图）与按 `Esc` 快速退出。
- 全站静态响应头（`public/_headers`）补充 `Permissions-Policy` 与 `Cross-Origin-Opener-Policy`。

### 智能建链与多行备注
- Worker 新增站长鉴权网页元信息抓取接口 `POST /api/v1/meta`（兼容 `/api/meta`），沿用严格 SSRF 防护，流式读取前 128KB 头部并自动识别 UTF-8/GBK 编码，提取网页标题、简介与最多 6 枚去重候选图标。
- 添加/编辑链接弹窗将网址输入框置顶：粘贴公网地址且标题为空时自动抓取标题与候选图标，已有标题时弹出一键采纳提示；支持长网址一键精简为根域名、实时精确/同域名查重、多图标候选切换，并将抓到的网页信息喂给「AI 填写」辅助生成更准的简介。
- 新增可站内搜索（含隐私分组）的多行备注字段（最多 2000 字），与「图标色调」一并收纳至「更多选项」折叠区，带备注卡片在标题旁显示克制便签提示。

### 工程质量与自动化检查
- 固化前后端 TypeScript 校验（`npm run typecheck`）、`node:test` 核心单元测试（累计 27 项）与打包门禁（`npm run check`），接入 `deploy:workers` 上线前自动校验。
- 新增 GitHub Actions 最小 CI 工作流（`.github/workflows/ci.yml`），基于 `actions/checkout@v7` 与 `actions/setup-node@v7` 自动检验每次推送与 PR。

完整提交记录：[v0.1.8...v0.1.9 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.1.8...v0.1.9)

## [v0.1.8] - 2026-12-09

### 新增功能与兼容性修复
- Worker 新增仅站长可用的同源 AI 转发接口 `POST /api/v1/ai-proxy`（兼容 `/api/ai-proxy`），自动代发公网 `https://` 第三方模型请求，彻底解决 `slb.apikey.fan` 等不支持浏览器跨域（CORS）的中转接口刷不出模型的问题。
- 转发接口强制校验同步密码 `X-Sync-Password`，屏蔽外站跨域调用，并内置严格 SSRF 防护（仅放行公网 HTTPS、拦截私网/回环/保留 IP 及危险重定向、限制 20 秒超时与收发体积上限）。
- 前端对公网 HTTPS 接口自动走同源转发（本地仅跑 `vite dev` 返回 404 时自动回退直连）；从 HTTPS 页面填写 HTTP 局域网地址时直接给出明确的混合内容拦截提示。

完整提交记录：[v0.1.7...v0.1.8 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.1.7...v0.1.8)

## [v0.1.7] - 2026-12-09

### 体验优化
- 重排「设置 → AI 助手」表单顺序为「AI 接口类型 → Base URL → API Key（支持显示/隐藏）→ 模型名称」，保留单组配置并新增「获取模型 / 刷新模型」按钮与实时模型列表请求地址预览。
- 模型列表改为表单流内嵌可滚动面板，支持点击空白处或按 `Esc` 收起，超过 8 个模型时内置关键词筛选框并高亮勾选当前模型。
- 去除普通链接卡片与排序模式非拖拽状态下的鼠标悬停上浮位移及图标放大动效，保留边框高亮、阴影与标题变色反馈。

### 第三方模型兼容与排错
- 未填协议头的 `Base URL` 自动补全协议（`localhost` 与内网地址补 `http://`，其余补 `https://`）；填写自定义 `Base URL` 时允许留空 `API Key`（不发送空 `Authorization` 头），兼容本地免鉴权接口。
- 兼容 `{ data: [...] }`、`{ models: [...] }` 与顶层数组三种模型列表格式，Gemini 模型列表不再仅过滤含 `gemini` 字样的模型。
- 为模型拉取与连接测试补充 15 秒超时中断，并对 401/403 鉴权失败、404 路径错误、超时及浏览器跨域（CORS）拦截给出中文错误提示；切到第三方接口时不再误留 `gemini-2.5-flash`。

完整提交记录：[v0.1.6...v0.1.7 变更对比](https://github.com/wphhyan/Dataoer-Nav/compare/v0.1.6...v0.1.7)

## [v0.1.6] - 2026-12-09

### 品牌与文档
- 项目更名为 **Dataoer Nav**，全站默认标题、仓库链接与设置文案统一指向 `wphhyan/Dataoer-Nav`。
- 侧边栏左上角改为动态显示导航名称（默认「大桃子」），站点设置新增「导航名称」输入框；左下角固定显示 `Dataoer vX.Y.Z · GitHub`。
- 全新重写 `README.md`，保留 Apache 2.0 协议与 `Originally forked from yml2213/Y-Nav.` 上游致谢。

### 安全加固
- `/favicon/<host>` 同源图标代理限制仅允许 `GET`/`HEAD` 请求，增加 5 秒上游超时、图片类型校验、`X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox` 沙箱隔离。
- 新增全链路网址协议校验（`urlSafety.ts`），在保留内网裸端口地址的同时拦截 `javascript:`、`data:`、`chrome:` 等非网页/高危协议，覆盖导入、增改、搜索跳转与卡片渲染。
- 补齐站长只读模式在置顶卡片与设置面板操作上的权限守卫。
- Worker 接口鉴权升级为 SHA-256 摘要常量时间比对，隐藏分类支持防环递归祖先链校验，精确匹配 `/api/sync` 与 `/api/v1/sync` 路由，非法 JSON 统一返回 400，API 响应补充 `Cache-Control: no-store` 与 `nosniff`；`public/_headers` 增加全站安全响应头。

### 性能与体积优化
- 移除 `@google/genai` 依赖改为原生 `fetch` 直连 Gemini / OpenAI 兼容 REST 接口（净减约 254 kB）。
- 修正 React 19 独立拆包，将全量图标选择器（`lucide-react`）、拖拽排序（`@dnd-kit`）与管理弹窗移出首屏关键路径，字体仅保留 `.woff2`。
- 只读访客跳过管理弹窗后台预取；侧边栏打字机动画独立组件化并在切后台时暂停；卡片去掉模糊滤镜、增加记忆化与 `content-visibility: auto`；优化背景渲染并支持系统降动效偏好。
- 上传自定义图标前端自动按最长边 128px 等比缩放压缩为 WebP/PNG；同步完成线上 KV 原有大图标瘦身，主数据体积缩减约 91%。
- Worker 备份快照写入 KV 原生 `metadata`，读取备份列表消除 N+1 次额外查询。

### 架构与功能演进
- 支持二级分类与父分类视图按子分类分块展示卡片。
- 从 Workers Sites 迁移至 Cloudflare Static Assets，并将 SPA 路由回退收进 Worker，缺失静态资源与接口路径直接返回 404。
- 拆分主入口 `App.tsx`（抽离 `useWebmasterAuth`、`usePrivateVault`、`useCloudSync`）与数据设置页 `DataTab.tsx`，清理未使用的 `functions/` 目录、`exportService.ts` 与冗余依赖。

### 问题修复
- 修复云同步版本冲突状态重复与防抖推送丢数据隐患，补充串行推送锁与关页/切后台兜底刷出。
- 修复置顶排序反转底表、取消排序未回滚、切换图标与批量添加链接串图问题。
- 修复 iOS/Android 手机系统识别顺序、跨设备同步丢失当前选中搜索引擎、OpenAI 兼容接口路径拼接、AI 批量生成失败覆盖原描述、暗色滚动条、窄屏右键菜单越界与同步状态条复位问题。
- 统一唯一 ID 生成与本地存储容错，并开启 TypeScript 严格空值校验选项。

完整提交记录：[v0.1.6 提交历史](https://github.com/wphhyan/Dataoer-Nav/commits/v0.1.6)
