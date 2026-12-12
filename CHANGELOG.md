# 更新日志（Changelog）

记录 **Dataoer Nav** 各版本的更新明细，版本号与网页左下角 `Dataoer vX.Y.Z` 及 [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases) 保持一致。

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
