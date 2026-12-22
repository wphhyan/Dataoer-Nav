# 安全政策 / Security Policy

## 支持的版本 / Supported Versions

目前仅对最新的 `0.6.x` 发布分支提供安全修复与维护。

| 版本 / Version | 是否受支持 / Supported |
| :--- | :---: |
| `0.6.x`（最新） | ✅ 支持 / Yes |
| `< 0.6.0` | ❌ 不再维护 / No |

---

## 如何报告安全漏洞 / Reporting a Vulnerability

如果你在 **Dataoer Nav** 中发现安全隐患（例如鉴权绕过、XSS/注入、SSRF 绕过、隐私分组加密缺陷或敏感数据泄露），**请勿直接提交公开 GitHub Issue**。

请通过以下私密方式联系维护者：

1. 在仓库页面进入 **Security → Advisories → Report a vulnerability**（GitHub Private Vulnerability Reporting）提交私密漏洞报告；
2. 报告中请尽量提供：
   - 受影响的版本号与部署环境；
   - 最小复现步骤或概念验证（PoC）；
   - 影响范围评估与修复建议（如有）；
   - 请确保附件中不包含任何真实用户的密码或线上凭据。

维护者通常会在 **72 小时内** 确认收到报告，并在验证修复后与报告者协商公开披露节奏（如需署名致谢，请一并说明）。

---

## 安全架构边界与自部署建议 / Security Model & Self-Hosting Notes

自部署 Dataoer Nav 时，请留意以下已内置的安全护栏与运维职责：

- **生产环境强制配置 `SYNC_PASSWORD`**：写接口默认 fail-closed；未设置 `SYNC_PASSWORD` 时将拒绝所有云端写入与管理操作。
- **可选配置 `VIEW_PASSWORD`**：在站长公开模式下，将只读查看隐藏分类/链接的权限与写管理权限隔离。
- **AI API Key 仅本机保存选项**：可在「设置 → AI 助手」开启「仅本机保存 API Key（不同步到云端）」，避免明文密钥进入云端 KV 主数据与备份快照。
- **隐私分组本地加密**：隐私分组采用客户端 PBKDF2 + AES-256-GCM 加密，服务端仅存储密文；请妥善保管独立隐私密码，遗失后无法找回明文。
- **敏感文件隔离**：`wrangler.local.toml` 与 `.dev.vars` 均已加入 `.gitignore`，请勿将其提交至公开仓库，也不要在 `wrangler.toml` 中硬编码真实 KV ID 或密钥。
- **保留 `[assets] not_found_handling = "none"`**：确保缺失的 `/assets/*`、`/api/*` 与 `/favicon/*` 路径严格返回 `404` 而非被静态缓存的 HTML。
