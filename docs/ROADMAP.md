# Dataoer Nav 演进路线图（Roadmap）

> 当前基线：**v0.10.2**（更新日期：2026-12-26）
> 测试防线：以 GitHub CI 当前结果为准，含单元/Worker 与 Playwright 端到端测试。

---

## 1. 当前架构状态

Dataoer Nav 是一套基于 **Cloudflare Workers Static Assets + KV** 的本地优先个人/站长导航系统，无需外置数据库即可部署运行。

- **前端（`src/`）**：React 19 + TypeScript + Tailwind CSS 4，采用系统字体栈（零 Web 字体请求）、按需懒加载设置标签页 / 弹窗 / 分享页（`SharedView`）/ 第三方图标库浏览器，中英文词典拆分（中文内联、`en.ts` 按需动态加载），支持空闲合并落盘与页面退出同步刷盘。
- **后端（`worker/`）**：模块化的 Cloudflare Worker（72 行路由入口 `index.ts` + `types.ts`、`http.ts`、`auth.ts`、`sync.ts`、`proxies.ts`、`health.ts`、`shares.ts`、`static.ts`、`siteMeta.ts`），所有接口支持精确路由、10 MiB 请求体上限、SSRF 防护、30 份自动备份保留上限、同源 Favicon 边缘缓存与 HTML-only SPA 回退。
- **安全与权限**：写操作默认 fail-closed（生产环境须配置 `SYNC_PASSWORD`），支持独立的只读隐藏内容密码（`VIEW_PASSWORD`）、PBKDF2 + AES-256-GCM 本地隐私分组加密、可选 AI API Key 仅本机保存（不同步到云端）、SHA-256 哈希 API Token 与可撤销只读分享链接，全站下发 CSP / HSTS 等安全响应头。
- **运维与协作**：内置 `npm run doctor`、`setup`、`deploy:check`、`verify` 四条自动化运维命令，配套双语 README（`README.md` / `README_EN.md`）与项目级 [AGENTS.md](../AGENTS.md)。

---

## 2. 已完成里程碑归档（v0.2.5 → v0.9.1）

| 阶段 / 版本 | 核心交付 | 状态 |
| :--- | :--- | :---: |
| **v0.3.x – v0.5.4** | 写鉴权 fail-closed、公开视图脱敏、CSP/HSTS 与同源策略、乐观锁与 outbox 持久化重试、链接健康巡检、标签体系与拼音搜索、命令面板、回收站/撤销、浏览器扩展与 Web Share Target、AI 批量整理与本地模型支持、多工作区/可选组件/只读分享/开放 Feed & API Token | ✅ 已完成 |
| **v0.5.5** | 主界面高频体验优化：卡片标签默认关闭（可按需开启）、最近访问持久化与过滤隐私链接、移动端精简工具栏、解锁页与图标选择器英文补齐、旧版原生 Gemini 配置本地清理与发送拦截 | ✅ 已完成 |
| **v0.5.6** | 性能与包体瘦身：设置中心 6 个标签页懒加载、图标库浏览器懒加载、移除 `@fontsource/manrope` 改用系统字体栈、稳定 `React.memo` 引用与清理未使用变量 | ✅ 已完成 |
| **v0.5.7** | 数据可靠性升级：`useDataStore` 空闲合并落盘 + 退出强制刷盘、消除云同步重复序列化（10,000 条链接序列化耗时 -82%）、本地存储容量分级预警、多设备并发与交叉恢复回归测试 | ✅ 已完成 |
| **v0.6.0** | 部署与运维自动化：新增 `doctor` / `setup` / `deploy:check` / `verify` 脚手架、项目级 `AGENTS.md`、双语 `README.md` / `README_EN.md` 与 CI 预检门禁 | ✅ 已完成 |
| **v0.6.1** | 安全加固与死代码瘦身：Worker 10 MiB 请求体上限（HTTP 413）与最近 30 份备份自动清理、AI API Key 可选仅本机保存、删除 `geminiService.ts` 死分支、统一 `src/utils/authHeaders.ts` | ✅ 已完成 |
| **v0.6.2** | 全站英文闭环与按需拆包：词典拆分为 `zh.ts` + 动态 `en.ts`、`SharedView` 懒加载、补齐 400+ 条双语词条覆盖全部核心弹窗/菜单/Hook、强化词典一致性与 E2E 校验 | ✅ 已完成 |
| **v0.6.3** | 核心大文件模块化拆分：`worker/index.ts`（2,501 → 72 行）拆分为 8 个单向无环业务模块；`App.tsx` 与 `LinkModal.tsx` 抽离独立 Hooks 与子区块 | ✅ 已完成 |

---

## 3. 长期产品护栏（请勿回退）

- **仅支持 OpenAI 兼容接口**：不再恢复原生 Google Gemini 服务商选项；旧配置与旧密钥继续在本地自动拦截清理。
- **保持克制视觉与系统字体栈**：不再恢复已移除的背景高光动态，也不再引入打包 `.woff2` 字体依赖。
- **卡片标签默认关闭**：`showTags` 默认保持 `false`，由用户在「设置 → 外观」按需开启。
- **无外置数据库与低运维成本**：保持 Cloudflare Workers Static Assets + KV 与 Wrangler 稳定工作流，不引入重型数据库依赖。

---

## 4. 升级计划

- **v0.10.0–v0.10.2 已上线**。整理中心批量标签、删除与导入保护、密钥和公开视图隐私保护、冲突覆盖前备份、GitHub Actions 自动部署与线上验证。
- **v0.11.0 数据可靠性，待发布**。冲突字段对比和多设备选择合并、备份恢复预览、手动备份名称与备注、历史备份单条恢复、回收站搜索与批量恢复。
- **v0.12.0** 整理中心 2.0
- **v0.13.0** 界面精修
- **v0.14.0** 移动端与浏览器扩展
- **v0.15.0** 智能导航
- **v0.16.0** 自建服务
- **v0.17.0** 工程优化
- **v1.0.0** 正式版

## 5. 历史候选方向（供后续评估）

| 优先级 | 方向 | 具体思路 |
| :--- | :--- | :--- |
| **P2** | **PWA 新版本刷新提示** | 前端监听 Service Worker 更新事件，在发布新版后向已打开的旧标签页弹出轻量“发现新版本，点击刷新”提示条，避免静默切换造成状态割裂 |
| **P2** | **浏览器扩展增强** | 为 `extension/` 补齐英文界面（`chrome.i18n` 或双语切换）、快捷键一键收藏与可选默认分类预设 |
| **P2** | **前端超大文件继续拆解与去 `any`** | 进一步按子功能拆分 `LinkSections.tsx`、`IconLibraryBrowser.tsx` 与 `App.tsx` 剩余编排逻辑，逐步消除源码中残留的 `any` 类型断言 |
| **P3** | **密码与加密安全进阶** | 隐私金库支持 PBKDF2 600,000 次迭代的 `v2` 格式并在解锁时透明升级；提供“仅本次会话记住同步密码（`sessionStorage`）”开关；可选接入 Worker 侧登录失败限流 |
| **P3** | **定时巡检与高级筛选** | 可选 Cloudflare Cron Trigger 后台巡检失效链接并记录摘要；支持保存常用搜索/标签筛选视图与主题预设一键切换 |
