# Dataoer Nav

<p align="left">
  <strong>简体中文</strong> · <a href="./README_EN.md">English</a>
</p>

[![CI](https://img.shields.io/github/actions/workflow/status/wphhyan/Dataoer-Nav/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/wphhyan/Dataoer-Nav/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/wphhyan/Dataoer-Nav?label=Release&logo=github&logoColor=white)](https://github.com/wphhyan/Dataoer-Nav/releases)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
[![Last Commit](https://img.shields.io/github/last-commit/wphhyan/Dataoer-Nav?label=Last%20Commit&logo=git&logoColor=white)](https://github.com/wphhyan/Dataoer-Nav/commits/main)
[![Repo Size](https://img.shields.io/github/repo-size/wphhyan/Dataoer-Nav?label=Repo%20Size)](https://github.com/wphhyan/Dataoer-Nav)
[![Issues](https://img.shields.io/github/issues/wphhyan/Dataoer-Nav?label=Issues)](https://github.com/wphhyan/Dataoer-Nav/issues)
[![Stars](https://img.shields.io/github/stars/wphhyan/Dataoer-Nav?style=flat&logo=github&logoColor=white&label=Stars)](https://github.com/wphhyan/Dataoer-Nav/stargazers)

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflareworkers&logoColor=white)
![Cloudflare KV](https://img.shields.io/badge/Cloudflare-KV-F38020?logo=cloudflare&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![Playwright E2E](https://img.shields.io/badge/Playwright-E2E-2EAD33)
![PWA Ready](https://img.shields.io/badge/PWA-Ready-5A0FC8?logo=pwa&logoColor=white)
[![Extension Manifest V3](https://img.shields.io/badge/Extension-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](extension/README.md)
![i18n 中文 / EN](https://img.shields.io/badge/i18n-%E4%B8%AD%E6%96%87%20%2F%20EN-0969DA)

Dataoer Nav 是一个运行在 Cloudflare Workers Static Assets 与 Cloudflare KV 之上的个人导航工作台，采用本地优先（Local-First）数据流与无外置数据库架构，兼顾毫秒级本地响应、多端增量同步与公开只读展示。

版本变更记录见 [CHANGELOG.md](CHANGELOG.md) 与 [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases)；面向 AI 编程/运维助手的项目规范见 [AGENTS.md](AGENTS.md)。

**目录**：[界面预览](#界面预览) · [架构与数据流](#架构与数据流) · [核心设计](#核心设计) · [🚀 快速上手与部署](#-快速上手与部署) · [目录结构](#目录结构) · [开源协议与来源](#开源协议与来源)

性能基准与首屏资源预算见 [性能验收说明](docs/PERFORMANCE.md)。

## 界面预览

截图来自 v0.5.2 本地实际运行界面，使用公开网站示例链接与模拟同步数据。

### 导航首页

![Dataoer Nav 浅色首页](docs/screenshots/v052-home.png)

大字号时间、站内外搜索、常用链接与最近访问集中在顶部。左侧分类可瞬间定位，主页面支持高密度卡片、简约条状和小图标宫格。

| 深色模式 | 多关键词检索与匹配高亮 |
| :---: | :---: |
| [![深色首页](docs/screenshots/v052-dark.png)](docs/screenshots/v052-dark.png) | [![搜索结果与一键清空](docs/screenshots/v052-search.png)](docs/screenshots/v052-search.png) |

### 自定义宽度

![宽度滑块与两列长卡片](docs/screenshots/v052-wide.png)

主页面宽度支持紧凑网格到整行长卡片，拖动滑块时保持布局稳定，松开后更新页面。左右空白区均可使用鼠标滚轮浏览主列表。

### 链接与分类管理

| 编辑链接 | 分类管理 |
| :---: | :---: |
| [![链接编辑、置顶、备用线路、标签与 AI 简介](docs/screenshots/v052-edit.png)](docs/screenshots/v052-edit.png) | [![分类排序、多选、隐藏与子分类管理](docs/screenshots/v052-categories.png)](docs/screenshots/v052-categories.png) |

### 设置中心

| 网站设置 | 外观与布局 |
| :---: | :---: |
| [![网站设置](docs/screenshots/v052-settings.png)](docs/screenshots/v052-settings.png) | [![布局、卡片和宽度设置](docs/screenshots/v052-appearance.png)](docs/screenshots/v052-appearance.png) |
| **AI 助手** | **云端同步与数据管理** |
| [![OpenAI 兼容接口和本机模型](docs/screenshots/v052-ai.png)](docs/screenshots/v052-ai.png) | [![同步状态和密码设置](docs/screenshots/v052-data.png)](docs/screenshots/v052-data.png) |

### 移动端

<p align="center">
  <img src="docs/screenshots/v052-mobile.png" alt="移动端导航首页" width="300" />
  <img src="docs/screenshots/v052-mobile-sidebar.png" alt="移动端分类菜单" width="300" />
</p>

## 架构与数据流

```mermaid
flowchart LR
  Browser["浏览器客户端 (React 19 + localStorage)"] -->|静态资源 / SPA 导航| WorkerAssets["Cloudflare Static Assets (ASSETS)"]
  Browser -->|/api/v1/* (sync/feed/share/tokens 等)| WorkerAPI["Cloudflare Worker (worker/index.ts)"]
  Browser -->|GET /favicon/host| FaviconProxy["同源图标代理 (CSP sandbox + 30d Cache)"]
  WorkerAPI -->|主数据、30 天快照、Token 与分享记录| KV[("Cloudflare KV (YNAV_WORKER_KV)")]
  FaviconProxy -->|5s 超时 + MIME 校验| Upstream["上游图标服务"]
```

## 核心设计

* **本地优先与防冲突同步**
  * 链接、分类、搜索配置与主题状态默认落盘浏览器本地，界面操作零等待；高频编辑自动合并并在空闲时段写入本地，页面刷新、关闭或切到后台时同步强制刷盘防丢数据，同时在「设置 → 数据」展示浏览器本地存储空间占用与分级预警。
  * 变更后以 3 秒防抖串行推送至云端并复用单次序列化签名；每次同步携带设备指纹与单调递增版本号，遇到多设备并发冲突时保留现场、自动备份被覆盖一侧并弹出本地/云端/合并仲裁弹窗；备份快照利用 KV 原生 `metadata` 存储元信息，列表读取不再产生 N+1 次额外查询。
* **分层鉴权与隐私隔离**
  * 支持个人模式与公开只读的站长模式；写接口密码 `SYNC_PASSWORD` 与只读解锁隐藏内容密码 `VIEW_PASSWORD` 均在服务端通过 SHA-256 摘要常量时间比对校验（分别通过请求头 `X-Sync-Password`、`X-View-Password` 传递）。
  * 写鉴权采用 fail-closed：未配置 `SYNC_PASSWORD` 时线上写入与同步一律拒绝，仅 localhost 本地开发保留免密码写入；个人模式未解锁时显示同步密码引导页，而不是示例数据。
  * 站长只读模式下服务端自动剥离 `aiConfig`、`privateVault`、`meta.deviceId` / `browser` / `os` 及隐藏分类的整条子孙链路；隐私分组采用浏览器端 PBKDF2-SHA256（100,000 次迭代）派生密钥与 AES-256-GCM 加密后同步。
* **按需拆包与全链路安全边界**
  * 全站统一采用系统字体栈、零 Web 字体请求；默认分类图标随入口加载，其余 Lucide 图标按名称分组按需加载；设置中心 6 个标签页、第三方图标库浏览器、拖拽排序（`@dnd-kit`）与管理弹窗均按需懒加载。
  * 导航链接达到 200 条时，浏览界面按视口分批挂载卡片，滚动到新的区块时提前加载；排序置顶时主列表仍保持渐进挂载。
  * 瀑布流分类导航瞬间对齐实际标题，点击折叠分类自动展开对应层级，分批渲染期间短时校正布局位移，并为末尾分类保留必要的滚动空间。
  * 上传自定义图标时前端自动按最长边 128px 等比缩放并择优压缩为 WebP 或 PNG；站内外链接、书签导入与重定向在全链路拦截危险协议并保留内网裸端口地址；同源 `/favicon/<host>` 代理强制 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`。
* **自适应导航与交互**
  * 支持可调主页面与卡片宽度、深色模式、顶部置顶链接及本机持久化的最近访问列表（最多 20 条、可滚动、支持一键清空，不记录隐藏与隐私分组链接），搜索框支持一键清空，页面两侧空白区均可滚动主内容区。
  * 移动端顶部工具栏精简为菜单、站点名、搜索、添加与「更多（⋯）」，保留长站点名显示空间，且切换移动端搜索框时保持当前「站内 / 站外」模式不变。
* **自建服务**。在顶部工具栏或手机「更多」中管理当前工作区的服务，手动巡检默认公网地址。服务选择和到期日期仅存本机，提前 30 天提示。参阅 [NAS 定时备份与恢复](docs/NAS.md)。
* **检索与原生 AI 简介补全**
  * 智能导航可在当前工作区保存动态筛选条件，例如 `@开发 domain:github.com added:7d`、`is:duplicate`、`is:inactive`。开启标签后支持 `#AI` 和 `is:untagged`。访问次数从本版开始在本机累计，清空最近访问时一并删除。仅打开结果时记录最近 10 条查询，可单独清空。点击 ✨ 会将查询文字发送到已配置的 AI 服务。
  * 🏷️ **标签功能默认关闭**，可在「设置 → 外观 → 显示链接标签」按需开启（最多 20 个/条，支持 AND/OR 筛选）；关闭时保留已有标签数据，界面与搜索不显示也不匹配隐藏标签。
  * 站内和已解锁隐私分组搜索复用内存索引，按标题、描述、备注、URL、线路（及开启后的标签）分级计算相关度，支持全拼 / 首字母匹配。空格、逗号或顿号表示同时匹配所有词，`|` 表示匹配任一组合，双引号表示精确短语；结果高亮匹配内容，并显示隐藏字段的命中片段。
  * `⌘K` / `Ctrl+K` 打开命令面板，可跳转分类、切换主题与视图、导入导出、执行巡检或直接站内/站外搜索；同时支持 `/`、`N`、`1–9`、`?`、`Esc` 快捷键。
  * AI 模块通过原生 `fetch` 连接第三方 OpenAI 兼容接口；AI 批量整理先生成描述、标签、分类建议，预览确认后才写入，并提供 Ollama / LM Studio 本机模型预设。
* **工作区、可选组件与国际化**
  * 可把常用分类组合成最多 12 个工作区并在侧边栏一键切换；便签、倒计时与天气组件默认关闭、按需加载，个人组件数据不会同步给公开访客。
  * 支持中文 / English 界面切换（覆盖主导航、命令面板、完整设置页含导入/导出/同步冲突弹窗、只读分享页与新增模块）、首次使用向导和快捷键/书签脚本帮助页。
* **只读分享与开放 API**
  * 可创建全站或指定分类（含子分类）的只读分享链接，支持 7/30/90 天或永久有效，并可随时撤销；公开结果会过滤隐藏分类、隐藏链接、备注、隐私金库、AI 配置与个人组件。
  * 可在「设置 → 扩展」创建只读或写入 API Token；Token 仅以 SHA-256 哈希保存，明文只在创建时显示一次，创建/撤销 Token 与分享链接需要同步密码。只读 Token 可访问 `GET /api/v1/feed`（支持 `category`、`tag`、`q`、`limit`），写入 Token 可调用同步与备份写接口，但不能读取完整同步数据/备份，也不能使用 AI、元信息、图标库、巡检等站长代理端点。
  * 调用开放 API 时，可通过 `Authorization: Bearer ynav_...` 或 `X-API-Token: ynav_...` 传递 Token，例如：

    ```bash
    curl -H "Authorization: Bearer ynav_your_token" \
      "https://your-domain.example/api/v1/feed?tag=dev&limit=20"
    ```

* **采集入口与数据安全网**
  * 支持批量粘贴 URL、页面拖拽导入书签 HTML / JSON、PWA Web Share Target 与 `extension/` 下的 MV3 浏览器扩展（支持多站点、快捷键收藏和右键复制 Markdown，[安装与权限说明](extension/README.md)）。
  * 删除公开链接进入 30 天回收站并支持 toast 撤销；同步冲突提供差异摘要、两侧对比、合并与自动备份；导出支持 JSON 与浏览器书签 HTML。
  * 链接巡检通过站长密码鉴权的 `POST /api/v1/health-check` 手动触发，只返回状态不写 KV；使用逐跳重定向校验与私网/回环拦截，并限制 URL 数量、超时与并发。
  * PWA 缓存应用壳与静态资源、排除 `/api/*` 与 `/favicon/*`；同步 outbox 持久化最新待推送快照，断网恢复后自动同步，临时失败按 5 秒起步指数退避并遵守 `Retry-After`。同步请求最多等待 15 秒，鉴权失败和版本冲突暂停自动推送，重复发送同一设备的同一次变更不会再次增加云端版本。
  * 全局 ErrorBoundary 在渲染异常时提供本地数据复制/下载与重新加载入口；Playwright 端到端测试覆盖桌面搜索/工作区/命令面板/添加链接、首次使用向导、英文设置页无中文残留检查和移动端侧栏/只读分享页。

## 🚀 快速上手与部署

> **🤖 可以直接把这个仓库丢给你的 Agent 来部署，不必自己逐条研究参数；不过 Cloudflare 登录授权、确认 Worker 名称、设置同步密码和首次浏览器解锁等步骤，需要你本人确认或操作。**（Agent 规则详见 [AGENTS.md](AGENTS.md)）

### 🧰 内置自动化运维命令

| 命令 | 用途 |
| :--- | :--- |
| `npm run doctor` | 检查 Node 版本、依赖、锁文件版本同步、`.gitignore`、Wrangler 配置与构建产物（支持 `--json`、`--auth`） |
| `npm run setup` | 交互或非交互安全生成 `wrangler.local.toml`，已存在时不覆盖（支持 `--name`、`--kv-id`、`--custom-domain`、`--non-interactive`、`--force`） |
| `npm run deploy:check` | 部署前自动预检：校验版本一致、真实 KV ID、`dist/` 产物并执行 `wrangler deploy --dry-run`（支持 `--build`、`--json`） |
| `npm run verify -- --url https://你的域名` | 部署后自动验收：校验首页 200、入口 JS 资源哈希与版本号、`sw.js`、`whoami` 与 `/api/v1/feed` 鉴权（支持 `--json`） |

### 💻 本地运行

> 前置环境：**Node.js 22+**（推荐 LTS，与 GitHub Actions CI 一致）和 npm。前端开发与本地 Worker 模拟不需要登录 Cloudflare；只有创建 KV、设置 Secret 和发布时才需要 Cloudflare 账号。

```bash
git clone https://github.com/wphhyan/Dataoer-Nav.git
cd Dataoer-Nav
npm install   # 如需与 CI 完全一致的锁定依赖，可改用 npm ci

# ① 前端热更新开发（默认端口 3000）
npm run dev

# ② 运行单元/Worker 测试，或执行完整校验（类型检查 + 测试 + 生产构建）
npm test
npm run check

# ③ 构建静态资源并在本地模拟 Worker 与 KV（无需登录 Cloudflare）
# 脚本固定 --infer-origin-from-routes=false，确保 localhost 请求仍可免密写入
npm run dev:workers

# ④ Playwright 端到端测试（本机使用已安装的 Google Chrome；CI 使用 Chromium）
npm run test:e2e
```

- **前端预览**：打开 `http://localhost:3000`。
- **本地 Worker 预览**：打开 `http://localhost:8787`，静态资源、`/api/v1/*` 接口与本地 KV 会一起运行。如使用 `wrangler.local.toml`，将第 ③ 步换为 `npm run build && npx wrangler dev -c wrangler.local.toml --infer-origin-from-routes=false`。
- **本地模拟密码校验（可选）**：在项目根目录新建已被 `.gitignore` 忽略的 `.dev.vars` 并重启 `npm run dev:workers`：

  ```dotenv
  SYNC_PASSWORD=你的本地测试密码
  VIEW_PASSWORD=你的隐藏内容测试密码
  ```

  不配置 `.dev.vars` 时，只有 `localhost` / `127.0.0.1` / `::1` 免密可写；线上域名始终 fail-closed。

### ☁️ 发布到 Cloudflare Workers

整体流程：登录 Cloudflare → 创建 KV → 部署 Worker → 设置同步密码 → 打开站点并输入同一密码解锁（→ 可选绑定自定义域名）。

> **开始前确认（Agent 遇到缺失项时先停下来问用户，不要自行猜测）**
>
> - 已有可登录的 Cloudflare 账号；如需绑定自定义域名，域名须已托管在同一账号。
> - 本机 `node -v` 为 **v22 或更高**。
> - 确定 Worker 名称：模板默认是 `nav`，同名部署会覆盖账号里已有的同名 Worker；请先确认或改成唯一名称。
> - 准备同步密码 `SYNC_PASSWORD`，由用户在终端隐藏输入或保存在密码管理器中，不要发到聊天、写进 Git 或打印到日志；确认是否需要可选的 `VIEW_PASSWORD`。
> - 是否需要自定义域名；可以先完成部署，之后再绑定。

#### 1. 🔑 登录并确认账号

**本机有浏览器（推荐）**：

```bash
npx wrangler login
npx wrangler whoami
```

远程服务器、容器或无图形界面可使用 `npx wrangler login --device`，按终端提示打开验证链接并输入一次性验证码。

**Agent / CI 非交互环境**：让用户在 Cloudflare 后台 **My Profile → API Tokens** 按 **Edit Cloudflare Workers** 模板创建 Token（至少包含 `Workers Scripts: Write`、`Workers KV Storage: Write`、`Account Settings: Read`、`User Details: Read`；如要在配置里绑定自定义域名，再补对应 Zone 的 Workers Routes 权限），然后设置环境变量并验证：

```bash
export CLOUDFLARE_API_TOKEN="..."   # 不要提交到 Git、聊天或日志
export CLOUDFLARE_ACCOUNT_ID="..."
npx wrangler whoami
```

`whoami` 应列出目标账号与 Worker 写权限。若提示缺少凭据或权限，请停止并把报错交给用户处理，不要尝试绕过登录。

#### 2. 🗂️ 创建 KV 命名空间并绑定

```bash
npm run kv:create
```

成功后会输出一段 `[[kv_namespaces]]` 配置，格式类似：

```toml
[[kv_namespaces]]
binding = "YNAV_WORKER_KV"
id = "<复制这里输出的真实 KV ID>"
```

如果提示同名命名空间已存在，不要重复创建：运行 `npx wrangler kv namespace list`，找到标题为 `YNAV_WORKER_KV` 的条目并复用它的 `id`。

生成未跟踪的 `wrangler.local.toml`（推荐使用内置向导，已存在时不会误覆盖）：

```bash
# 交互模式
npm run setup

# 或非交互模式（适合 Agent / 脚本）
npm run setup -- --non-interactive --name nav --kv-id <复制这里输出的32位KV_ID>
# 如需同时写入自定义域名，追加：--custom-domain nav.example.com
```

> `wrangler.local.toml` 已被 `.gitignore` 忽略，不要提交。也可以手工 `cp wrangler.toml wrangler.local.toml` 后编辑 `name` 和 `id`；若直接修改的是 `wrangler.toml`，请去掉下文命令中的 `-c wrangler.local.toml`，并把 `deploy:workers:local` 换成 `deploy:workers`（切勿提交真实 KV ID 或域名）。

#### 3. 🚀 部署 Worker 与静态资源

先执行部署预检（会检查版本一致、真实 KV ID、`dist/` 产物并执行 `wrangler deploy --dry-run`）：

```bash
npm run deploy:check -- --build
```

确认无误后正式部署：

```bash
npm run deploy:workers:local
```

脚本会依次执行类型检查、单元/Worker 测试和生产构建（输出到 `dist/`），然后把 `worker/index.ts`、`dist/` 静态资源与 KV 绑定一起部署。看到 `Uploaded ...` 和 `Current Version ID:` 表示上传完成。

**获取站点地址**：

- Dashboard：**Workers & Pages → 对应 Worker → Settings → Domains & Routes**。
- 使用默认 workers.dev 地址时，格式为 `https://<Worker 名称>.<你的 workers.dev 子域>.workers.dev`。
- 使用 API Token 的 Agent 可查询 workers.dev 子域：

  ```bash
  curl -sS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
    "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/subdomain"
  # 从返回 JSON 的 result.subdomain 读取子域，再拼出站点地址
  ```

  若接口返回权限错误，请让用户提供 workers.dev 子域或自定义域名。
- 若账号尚未注册 workers.dev 子域，Wrangler 可能交互式询问是否注册；这是需要用户确认的一步，不要静默假设子域已存在。

#### 4. 🔐 设置同步密码（线上必填）

**交互式终端（站长本人）**：

```bash
npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml
# 可选：站长只读模式下用于只读解锁隐藏分类与链接
npx wrangler secret put VIEW_PASSWORD -c wrangler.local.toml
```

**Agent / 非交互环境**：不要把密码放进命令参数；从环境变量或密钥管理器通过标准输入传入（Wrangler 在非 TTY 环境会读取 stdin）：

```bash
printf '%s' "$SYNC_PASSWORD" | npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml
# 可选
printf '%s' "$VIEW_PASSWORD" | npx wrangler secret put VIEW_PASSWORD -c wrangler.local.toml
```

核对已配置的 Secret 名称（只显示名称，不显示值）：

```bash
npx wrangler secret list -c wrangler.local.toml
# 期望包含 SYNC_PASSWORD（以及可选的 VIEW_PASSWORD）
```

- 命令输入内容不会回显；Agent 不要把密码值打印到聊天、日志或终端记录。
- `SYNC_PASSWORD` 未配置时，线上写入、同步和需要站长权限的接口会按 fail-closed 拒绝（仅 `localhost` 本地开发例外）。
- 建议先完成第 3 步部署，再执行 `secret put`；否则 Wrangler 会提示先创建一个空的草稿 Worker。Secret 更新后即时生效，无需重新部署。

#### 5. ✅ 首次访问与验收

默认访问 `https://<Worker 名称>.<你的 workers.dev 子域>.workers.dev` 或已绑定的自定义域名；下文用 `$SITE_URL` 代表站点地址。

1. **服务端验收（一键自动执行）**：

   ```bash
   npm run verify -- --url "$SITE_URL"
   # 自动校验：首页 HTTP 200 与安全响应头、线上入口 JS 哈希与本地 dist 一致、
   # 版本号匹配、sw.js 缓存策略、/api/v1/sync?action=whoami 与 /api/v1/feed 鉴权及 no-store
   ```

2. **用户首次解锁**：用浏览器打开站点，首次进入会显示「输入同步密码解锁」，输入第 4 步设置的 `SYNC_PASSWORD`。若提示「站长尚未配置同步密码」，请回到第 4 步检查 Secret 名称拼写与登录账号。Agent 不应输出或记录密码，做到这里即可把站点地址交给用户完成解锁。
3. **后续使用**：解锁后进入导航首页。之后可在「设置 → 数据」确认同步状态并填写本机保存的同步密码，它必须与 Worker 的 `SYNC_PASSWORD` 保持一致；如需更换密码，先重新执行 `secret put`，再在设置中填入新密码。

#### 6. 🌐 绑定自定义域名（可选）

- **Cloudflare Dashboard**：进入 **Workers & Pages → 对应 Worker → Settings → Domains & Routes → Add → Custom Domain**，选择已托管在同一 Cloudflare 账号下的域名（例如 `nav.example.com`），等待证书与 DNS 自动生效。
- **配置文件**：在 `wrangler.local.toml` 中取消注释并填写 `routes`：

  ```toml
  routes = [
    { pattern = "nav.example.com", custom_domain = true }
  ]
  ```

  保存后重新执行 `npm run deploy:workers:local`。

### 🔄 版本升级与同步

已部署用户升级到上游最新版本时，**不需要重新走初始化流程**。未受 Git 跟踪的 `wrangler.local.toml`、线上 `YNAV_WORKER_KV` 书签与备份数据、`SYNC_PASSWORD` / `VIEW_PASSWORD` 密钥以及自定义域名都会**原样保留**。

> 升级前可先查看 [CHANGELOG.md](CHANGELOG.md) 或 [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases) 了解新版本变更。

- **方式一（推荐）：Cloudflare Workers Git 自动部署（Workers Builds）**
  - 这是面向日常部署用户的主流方式：先 **Fork** 本仓库，并在 **Cloudflare Dashboard → Workers & Pages → 对应 Worker → Settings → Build** 中将 Worker 关联到你的 Fork 仓库。
  - 之后每次上游发布新版本，只需在 GitHub 自己的仓库页面点击 **Sync fork → Update branch**，Cloudflare 便会自动拉取、构建并发布上线，全程无需敲命令。
  - 注意：如果没有在 Cloudflare 绑定 Git 自动构建，仅在 GitHub 点击 `Sync fork` 不会自动更新线上站点。

- **方式二（开发者 / 本机调试）：本机 CLI 升级**
  - 适合本地二次开发或手动调试发布的场景。若为 Fork 仓库请先在 GitHub 点击 **Sync fork → Update branch**，再在本机项目目录执行：

  ```bash
  git pull
  npm ci
  npm run deploy:workers:local
  ```

  部署完成后可选运行 `npm run verify -- --url https://你的域名` 自动核验线上资源与版本号。

- **浏览器端切换**：线上发布完成后，页面内置的更新检测会自动发现新版本并在左下角弹出刷新提示，点击刷新即可无缝切换至新版，不影响本地与云端数据。

#### 🤖 Agent 执行清单

1. 先阅读项目根 [AGENTS.md](AGENTS.md)，运行 `npm ci`、`npm run doctor -- --json` 与 `npm run check`。
2. 用 `npx wrangler whoami` 确认 Cloudflare 登录状态；需要人工登录或 API Token 时先请用户处理授权，不要让用户把 Token 发进聊天。
3. 向用户确认 Worker 名称是否可用、同步密码如何提供，以及是否需要自定义域名；已有同名 KV 时先确认是否复用，切勿静默共用其他站点的数据。
4. 创建或复用 `YNAV_WORKER_KV`，通过 `npm run setup -- --non-interactive --name <name> --kv-id <id>` 写入未跟踪的 `wrangler.local.toml`（已有配置时不覆盖）。
5. 先执行 `npm run deploy:check -- --build --json` 预检，再执行 `npm run deploy:workers:local`。
6. 先确认 `SYNC_PASSWORD` 非空，再通过 stdin 写入 `SYNC_PASSWORD`（及可选的 `VIEW_PASSWORD`），并用 `npx wrangler secret list -c wrangler.local.toml` 核对名称。
7. 获取站点 URL，执行 `npm run verify -- --url "$SITE_URL" --json` 自动验收，然后把站点地址和“请首次打开并输入同步密码”交给用户完成最后一步。
8. 全程不要把 Token、密码、真实 KV ID 或域名配置写进受版本控制的文件、聊天、命令参数或日志。

### 📋 绑定与密钥说明

| 名称 | 类型 | 作用与说明 |
| :--- | :--- | :--- |
| `YNAV_WORKER_KV` | KV Namespace | 必填，存放主数据 `ynav:data:v1`、30 天自动过期备份快照、API Token 哈希（`ynav:api-tokens:v1`）及只读分享记录（`ynav:share:v1:*`） |
| `SYNC_PASSWORD` | Secret Text | 线上必填，控制写入同步、备份管理与站长模式解锁编辑权限；未配置时线上 fail-closed |
| `VIEW_PASSWORD` | Secret Text | 可选配置，用于在站长只读模式下供访客只读解锁隐藏分类与链接 |

## 目录结构

```text
Dataoer-Nav/
├── .github/
│   └── workflows/
│   ├── ISSUE_TEMPLATE/         # Issue 反馈与功能建议表单模板
│   ├── dependabot.yml          # npm 与 GitHub Actions 依赖周更配置
│   └── workflows/
│       └── ci.yml              # GitHub Actions CI（类型检查、单测、构建、预检与 E2E）
├── AGENTS.md                   # 项目级 AI Agent 开发与部署操作规范
├── CONTRIBUTING.md             # 贡献指南与 PR 验收清单
├── SECURITY.md                 # 安全漏洞私密披露与自部署安全说明
├── README.md                   # 简体中文说明文档（默认首页）
├── README_EN.md                # 英文说明文档
├── CHANGELOG.md                # 各版本中文更新日志
├── index.html                  # 页面入口
├── scripts/                    # doctor / setup / deploy:check / verify 运维脚本
├── public/
│   ├── theme-init.js           # 首屏防闪烁主题初始化（满足 CSP script-src 'self'）
│   ├── manifest.webmanifest    # PWA 配置与 Web Share Target
│   ├── sw.js                   # 应用壳 / 静态资源离线缓存
│   └── _headers                # 静态资源缓存策略与全站安全响应头（CSP / HSTS 等）
├── extension/                  # MV3 浏览器扩展（安装说明见 extension/README.md）
├── tests/                      # 单元与 Worker 测试（19 个 .test.mjs 文件及辅助模块）
├── e2e/                        # Playwright 端到端测试（4 个测试套件）
├── docs/
│   ├── ROADMAP.md              # 演进路线图与已完成里程碑归档
│   └── screenshots/            # 首页、功能、设置与移动端示例截图
├── worker/
│   ├── index.ts                # Worker 路由分发入口（/api/v1/*、/favicon/* 与 SPA 回退）
│   ├── types.ts / http.ts / auth.ts / sync.ts / proxies.ts / health.ts / shares.ts / static.ts / siteMeta.ts
│   └── tsconfig.json           # Worker 独立严格 TypeScript 编译配置
├── src/
│   ├── App.tsx                 # 主界面编排与全局视图状态
│   ├── components/             # 布局组件、弹窗面板（按需懒加载）与基础 UI
│   ├── hooks/                  # useCloudSync、useWebmasterAuth、usePrivateVault 等状态钩子
│   ├── i18n/                   # 按需加载的中英文词典（zh.ts 内联、en.ts 动态加载）
│   ├── services/               # 书签解析、AI 兼容接口、图标库、站点元信息与分享 API 封装
│   └── utils/                  # 协议安全校验、图标压缩、加密保险箱、存储容错等工具
├── playwright.config.ts        # E2E 开发服务器与浏览器配置
├── vite.config.ts              # Vite 构建与分包策略
└── wrangler.toml               # Cloudflare Workers 与 Static Assets 模板配置
```

## 缓存与路由约定

* **防资源误回退**：`wrangler.toml` 设置 `not_found_handling = "none"`，由 Worker 仅对带 `text/html` 请求头的浏览器导航请求回退 `index.html`，确保 `/assets/*`、`/favicon/*`、`/api/*` 下缺失路径直接返回带有 `Cache-Control: no-store` 的 404。
* **缓存与安全响应头**：`public/_headers` 对带内容哈希的 `/assets/*` 启用一年 `immutable` 强缓存，对 `/sw.js` 设置 `no-cache`，对 `/manifest.webmanifest` 设置 `max-age=3600`；同时为全站补充 CSP、HSTS、`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy`、`Permissions-Policy` 与 `Cross-Origin-Opener-Policy`。
* **API 路由与防缓存**：Worker 精确匹配 9 组 API 路由（`/api/v1/` 下的 `sync`、`ai-proxy`、`meta`、`icon-library`、`health-check`、`feed`、`tokens`、`shares`、`share`，同时兼容无 `v1` 前缀的 `/api/*`），并统一返回 `Cache-Control: no-store`。

## 贡献、安全与开源协议

- 参与开发与提交流程请查看 [CONTRIBUTING.md](CONTRIBUTING.md)；安全漏洞请按 [SECURITY.md](SECURITY.md) 走私密披露流程；演进规划见 [docs/ROADMAP.md](docs/ROADMAP.md)。
- 本项目采用 [MITNC-1.0](LICENSE)（MIT + No Claude）许可发布。

Originally forked from [yml2213/Y-Nav](https://github.com/yml2213/Y-Nav).
