# Dataoer Nav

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

版本变更记录见 [CHANGELOG.md](CHANGELOG.md) 与 [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases)。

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
  * 链接、分类、搜索配置与主题状态默认落盘浏览器本地，界面操作零等待；变更后以 3 秒防抖串行推送至云端，页面关闭或切到后台时自动兜底刷出待同步队列。
  * 每次同步携带设备指纹与单调递增版本号，遇到版本冲突时保留现场并弹出本地/云端仲裁弹窗；备份快照利用 KV 原生 `metadata` 存储元信息，列表读取不再产生 N+1 次额外查询。
* **分层鉴权与隐私隔离**
  * 支持个人模式与公开只读的站长模式；写接口密码 `SYNC_PASSWORD` 与只读解锁隐藏内容密码 `VIEW_PASSWORD` 均在服务端通过 SHA-256 摘要常量时间比对校验（分别通过请求头 `X-Sync-Password`、`X-View-Password` 传递）。
  * 写鉴权采用 fail-closed：未配置 `SYNC_PASSWORD` 时线上写入与同步一律拒绝，仅 localhost 本地开发保留免密码写入；个人模式未解锁时显示同步密码引导页，而不是示例数据。
  * 站长只读模式下服务端自动剥离 `aiConfig`、`privateVault`、`meta.deviceId` / `browser` / `os` 及隐藏分类的整条子孙链路；隐私分组采用浏览器端 PBKDF2-SHA256（100,000 次迭代）派生密钥与 AES-256-GCM 加密后同步。
* **按需拆包与全链路安全边界**
  * 首屏预加载业务入口与 React 运行时，默认分类图标随入口加载，其他 Lucide 图标按名称分组加载；拖拽排序（`@dnd-kit`）与管理弹窗在使用时加载，字体资源仅保留 `.woff2` 格式。
  * 导航链接达到 200 条时，浏览界面按视口分批挂载卡片，滚动到新的区块时提前加载；排序和批量编辑保留完整卡片列表。
  * 瀑布流分类导航瞬间对齐实际标题，点击折叠分类自动展开对应层级，分批渲染期间短时校正布局位移，并为末尾分类保留必要的滚动空间。
  * 上传自定义图标时前端自动按最长边 128px 等比缩放并择优压缩为 WebP 或 PNG；站内外链接、书签导入与重定向在全链路拦截危险协议并保留内网裸端口地址；同源 `/favicon/<host>` 代理强制 `X-Content-Type-Options: nosniff` 与 `Content-Security-Policy: sandbox`。
* **自适应导航与交互**
  * 支持可调主页面与卡片宽度、深色模式、顶部置顶链接及最近访问列表，搜索框支持一键清空，页面两侧空白区均可滚动主内容区。
* **检索与原生 AI 简介补全**
  * 链接支持标签（最多 20 个/条）与 AND/OR 筛选；站内和已解锁隐私分组搜索复用内存索引，按标题、标签、描述、备注、URL、线路分级计算相关度，支持全拼 / 首字母匹配。空格、逗号或顿号表示同时匹配所有词，`|` 表示匹配任一组合，双引号表示精确短语；结果高亮匹配内容，并显示隐藏字段的命中片段。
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
  * 支持批量粘贴 URL、页面拖拽导入书签 HTML / JSON、PWA Web Share Target 与 `extension/` 下的 MV3 浏览器扩展（扩展仅保存你填写的站点地址与当前页网址/标题）。
  * 删除公开链接进入 30 天回收站并支持 toast 撤销；同步冲突提供差异摘要、两侧对比、合并与自动备份；导出支持 JSON 与浏览器书签 HTML。
  * 链接巡检通过站长密码鉴权的 `POST /api/v1/health-check` 手动触发，只返回状态不写 KV；使用逐跳重定向校验与私网/回环拦截，并限制 URL 数量、超时与并发。
  * PWA 缓存应用壳与静态资源、排除 `/api/*` 与 `/favicon/*`；同步 outbox 持久化最新待推送快照，断网恢复后自动同步，临时失败按 5 秒起步指数退避并遵守 `Retry-After`。同步请求最多等待 15 秒，鉴权失败和版本冲突暂停自动推送，重复发送同一设备的同一次变更不会再次增加云端版本。
  * 全局 ErrorBoundary 在渲染异常时提供本地数据复制/下载与重新加载入口；Playwright 端到端测试覆盖桌面搜索/工作区/命令面板/添加链接、首次使用向导、英文设置页无中文残留检查和移动端侧栏/只读分享页。

## 🚀 快速上手与部署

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

#### 1. 🔑 登录并确认账号

```bash
npx wrangler login
npx wrangler whoami
```

#### 2. 🗂️ 创建 KV 命名空间并绑定

```bash
npm run kv:create
```

终端会输出一段 `[[kv_namespaces]]` 配置和形如 `id = "..."` 的命名空间 ID。为避免把个人 KV ID 提交进仓库，推荐复制一份已被 `.gitignore` 忽略的本地配置，再把 ID 填进去：

```bash
cp wrangler.toml wrangler.local.toml
# 编辑 wrangler.local.toml，将 id = "your-kv-namespace-id" 替换为刚才输出的真实 KV ID
```

> 也可以直接修改 `wrangler.toml`，但不要把自己的真实 KV ID 或域名提交到 Git。下文命令按使用 `wrangler.local.toml` 给出；若直接修改的是 `wrangler.toml`，请去掉命令中的 `-c wrangler.local.toml`，并把 `deploy:workers:local` 换成 `deploy:workers`。

#### 3. 🚀 部署 Worker 与静态资源

```bash
npm run deploy:workers:local
```

脚本会依次执行类型检查、单元/Worker 测试和生产构建（输出到 `dist/`），然后把 `worker/index.ts`、`dist/` 静态资源与 KV 绑定一起部署。部署完成后，可在 Cloudflare Dashboard 的 **Workers & Pages → 对应 Worker → Settings → Domains & Routes** 找到默认的 `https://nav.<你的子域>.workers.dev` 地址（配置已开启 `workers_dev = true`）。

#### 4. 🔐 设置同步密码（线上必填）

```bash
npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml
# 可选：站长只读模式下用于只读解锁隐藏分类与链接
npx wrangler secret put VIEW_PASSWORD -c wrangler.local.toml
```

- 命令会提示输入 Secret 值，粘贴后回车即可，输入内容不会回显。
- `SYNC_PASSWORD` 未配置时，线上写入、同步和需要站长权限的接口会按 fail-closed 拒绝（仅 `localhost` 本地开发例外）。
- 建议先完成第 3 步部署，再执行 `secret put`；否则 Wrangler 会提示先创建一个空的草稿 Worker。Secret 更新后即时生效，无需重新部署。

#### 5. ✅ 首次访问与验收

打开 `https://nav.<你的子域>.workers.dev` 或已绑定的自定义域名：

1. 首次进入会显示「输入同步密码解锁」，输入第 4 步设置的 `SYNC_PASSWORD`。若提示「站长尚未配置同步密码」，请回到第 4 步检查 Secret 名称拼写与登录账号。
2. 解锁后进入导航首页。之后可在「设置 → 数据」确认同步状态并填写本机保存的同步密码，它必须与 Worker 的 `SYNC_PASSWORD` 保持一致；如需更换密码，先重新执行 `secret put`，再在设置中填入新密码。
3. 可用以下命令快速确认部署是否正常（将域名换成你的实际地址）：

   ```bash
   curl -I https://nav.<你的子域>.workers.dev/
   # 期望：HTTP 200，并带有 content-security-policy 等安全响应头

   curl -i https://nav.<你的子域>.workers.dev/api/v1/feed
   # 期望：默认个人模式下，未带 Token 时返回 401，且 Cache-Control: no-store
   ```

#### 6. 🌐 绑定自定义域名（可选）

- **Cloudflare Dashboard**：进入 **Workers & Pages → 对应 Worker → Settings → Domains & Routes → Add → Custom Domain**，选择已托管在同一 Cloudflare 账号下的域名（例如 `nav.example.com`），等待证书与 DNS 自动生效。
- **配置文件**：在 `wrangler.local.toml` 中取消注释并填写 `routes`：

  ```toml
  routes = [
    { pattern = "nav.example.com", custom_domain = true }
  ]
  ```

  保存后重新执行 `npm run deploy:workers:local`。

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
│       └── ci.yml              # GitHub Actions CI（类型检查、单测、构建与 E2E）
├── CHANGELOG.md                # 各版本中文更新日志
├── index.html                  # 页面入口
├── public/
│   ├── theme-init.js           # 首屏防闪烁主题初始化（满足 CSP script-src 'self'）
│   ├── manifest.webmanifest    # PWA 配置与 Web Share Target
│   ├── sw.js                   # 应用壳 / 静态资源离线缓存
│   └── _headers                # 静态资源缓存策略与全站安全响应头（CSP / HSTS 等）
├── extension/                  # MV3 浏览器扩展（安装说明见 extension/README.md）
├── tests/                      # 单元与 Worker 测试（17 个 .test.mjs 文件及辅助模块）
├── e2e/                        # Playwright 端到端测试
├── docs/
│   ├── ROADMAP.md              # 代码与体验优化评估及分阶段实施清单
│   └── screenshots/            # 首页、功能、设置与移动端示例截图
├── worker/
│   ├── index.ts                # Worker 路由：/api/v1/*（9 组接口）、/favicon/* 与 SPA 回退
│   ├── siteMeta.ts             # 站点元信息抓取与解析
│   └── tsconfig.json           # Worker 独立严格 TypeScript 编译配置
├── src/
│   ├── App.tsx                 # 主界面编排与全局视图状态
│   ├── components/             # 布局组件、弹窗面板（按需懒加载）与基础 UI
│   ├── hooks/                  # useCloudSync、useWebmasterAuth、usePrivateVault 等状态钩子
│   ├── i18n/                   # 中英文界面消息与语言状态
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

## 开源协议与来源

本项目采用 [MITNC-1.0](LICENSE)（MIT + No Claude）许可发布。

Originally forked from [yml2213/Y-Nav](https://github.com/yml2213/Y-Nav).
