# Dataoer Nav - 个人智能导航仪表盘

> Originally forked from [yml2213/Y-Nav](https://github.com/yml2213/Y-Nav).

<div align="center">

![React](https://img.shields.io/badge/React-19-blue?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?style=flat-square&logo=typescript)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38bdf8?style=flat-square&logo=tailwindcss)
![Cloudflare](https://img.shields.io/badge/Cloudflare-Workers-orange?style=flat-square&logo=cloudflare)

**极简、隐私、智能。**  
**基于 Local-First 架构，配合 Cloudflare Workers + KV 实现无感多端同步。**

[快速部署](#-快速部署)

</div>

---

## ✨ 核心特性

| 特性            | 说明                                             |
| --------------- | ------------------------------------------------ |
| 🚀 **极简设计** | React 19 + Tailwind CSS v4，极速启动，丝滑交互   |
| ☁️ **云端同步** | Cloudflare Workers + KV 实现多设备实时同步       |
| 🧠 **AI 整理**  | Gemini / OpenAI 兼容接口一键生成网站简介         |
| 🔒 **安全隐私** | Local-First 架构，数据优先本地存储，支持同步密码 |
| 👑 **站长模式** | 可将站点切换为公开只读，访客不可编辑/导入/同步   |
| 🙈 **隐藏内容** | 支持隐藏分类/链接，输入密码后才显示（可保留原分类） |
| 🎨 **个性化**   | 深色模式、自定义主题色、背景风格、卡片布局       |
| 📱 **响应式**   | 完美适配桌面端和移动端                           |

---

## 🚀 快速部署（Cloudflare Workers）

> 支持自定义域名 + 优选 IP，国内访问更快更稳定。

### 前置要求

- GitHub 账号
- Cloudflare 账号（免费）
- 一个托管在 Cloudflare 的域名（可选，用于自定义域名与优选 IP）

### 步骤 1：获取仓库代码

前往 [wphhyan/Dataoer-Nav](https://github.com/wphhyan/Dataoer-Nav) 克隆或派生项目。

### 步骤 2：创建 KV 命名空间

1. 在 Cloudflare Dashboard 进入 **Workers & Pages** → **KV**
2. 点击 **Create a namespace**
3. 名称填入：`YNAV_WORKER_KV`（或通过 `npm run kv:create` 创建）
4. 创建后，**复制 Namespace ID**

### 步骤 3：更新配置文件

编辑仓库中的 `wrangler.toml` 文件，确认 KV 绑定与 Namespace ID：

```toml
[[kv_namespaces]]
binding = "YNAV_WORKER_KV"
id = "你的 Namespace ID"
```

### 步骤 4：配置密码与环境变量（推荐）

在 Cloudflare Dashboard → 你的 Worker → **Settings** → **Variables and Secrets** 中添加：

- `SYNC_PASSWORD`：写入权限（推送同步、创建/删除备份、恢复备份、站长模式解锁编辑）
- `VIEW_PASSWORD`：（可选）隐藏内容只读解锁密码（用于站长模式下“显示隐藏分类/链接”）

### 步骤 5：构建并部署

```bash
npm install
npm run deploy:workers
```

如需绑定自定义域名，可在 Worker 的 **Settings** → **Domains & Routes** 中添加子域名（如 `nav.example.com`）。

---

## 🔐 同步密码设置

同步密码用于保护你的导航数据，防止他人通过 API 修改。

在 Cloudflare Worker 的 **Settings** → **Variables and Secrets** 设置 `SYNC_PASSWORD` 后，在网站的 **设置** → **数据** 中输入相同密码即可开启同步。

> 同步接口默认使用 `/api/v1/sync`（兼容旧的 `/api/sync`）。

### `SYNC_PASSWORD` vs `VIEW_PASSWORD`

- `SYNC_PASSWORD`：写入权限（推送同步、创建/删除备份、恢复备份、站长模式解锁编辑）。
- `VIEW_PASSWORD`：只读解锁隐藏内容（仅用于“显示隐藏分类/链接”，不授予写权限）。

---

## 👑 站长模式（公开只读）

当站点设置为 **站长模式**（设置 → 数据 → 站长模式）时：

- 访客：只能浏览/搜索/打开链接，无法新增/编辑/删除/导入/同步。
- 站长：在 **设置 → 数据** 输入 `SYNC_PASSWORD` 并点击“验证站长密码”后可编辑与同步。

> 建议务必在 Cloudflare 配置 `SYNC_PASSWORD`，否则站长模式无法从服务端阻止写入。

---

## 🙈 隐藏内容（分类/链接）

支持“隐藏但不改变分类结构”：隐藏链接仍留在原分类里，解锁后才显示。

- 隐藏分类：打开“分类管理”，点“眼睛”图标即可隐藏/取消隐藏。
- 隐藏链接：编辑链接弹窗顶部“隐藏”按钮，或右键菜单“隐藏链接/取消隐藏”。

### 如何解锁隐藏内容

- 本地（个人模式）：在 **设置 → 数据** 填写“隐藏内容密码”后即可显示隐藏内容。
- 站长模式（公开只读）：需要在 Cloudflare 配置 `VIEW_PASSWORD`，访客在 **设置 → 数据** 填写相同密码后，才会从服务端获取并显示隐藏内容。

> 出于安全考虑：站长模式下，即使解锁隐藏内容，服务端仍不会对访客返回 `aiConfig` / `privateVault`。

---

## 💻 本地开发

```bash
# 克隆仓库
git clone https://github.com/wphhyan/Dataoer-Nav.git
cd Dataoer-Nav

# 安装依赖
npm install

# 启动开发服务器
npm run dev

# 启动 Workers 模拟环境（需要先 wrangler login）
npm run dev:workers
```

本地服务运行在 `http://localhost:3000`

---

## 📦 项目结构

```
Dataoer-Nav/
├── src/                    # React 前端源码
├── worker/                 # Cloudflare Workers 入口与静态资源托管
│   └── index.ts
├── public/                 # 静态响应头等公共文件
├── wrangler.toml           # Workers 部署配置
└── package.json
```

---

## 🛠️ 技术栈

| 层级      | 技术                          |
| --------- | ----------------------------- |
| 前端      | React 19, TypeScript, Vite    |
| 样式      | Tailwind CSS v4, Lucide Icons |
| 状态/同步 | LocalStorage + 自定义同步引擎 |
| 后端      | Cloudflare Workers + KV       |
| AI        | Gemini / OpenAI 兼容 REST API |

---

## 🙏 鸣谢

本项目基于以下开源项目重构：

- [CloudNav-abcd](https://github.com/aabacada/CloudNav-abcd) by aabacada
- [CloudNav](https://github.com/sese972010/CloudNav-) by sese972010

感谢原作者们的开源贡献！

---

<div align="center">

Dataoer Nav

</div>
