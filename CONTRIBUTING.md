# 参与贡献 / Contributing to Dataoer Nav

感谢你关注 **Dataoer Nav**！无论提交缺陷修复、文档完善还是体验优化，请先阅读下面的开发约定与提交流程。

Thank you for your interest in contributing to **Dataoer Nav**! Please review the guidelines below before opening a Pull Request.

---

## 1. 本地开发环境 / Local Development

- **环境要求**：Node.js 22+ LTS（需支持原生 ES Module 与 `node --test`）。
- **安装依赖**：

```bash
npm ci
```

- **常用命令**：

| 命令 | 说明 |
| :--- | :--- |
| `npm run dev` | 启动前端 Vite 开发服务器 |
| `npm run dev:workers` | 构建并启动本地 Cloudflare Worker + 模拟 KV 预览（`http://localhost:8787`，免登录） |
| `npm run check` | 运行前后端 TypeScript 类型检查、全部单元/Worker 测试与生产构建 |
| `npm run test:e2e` | 运行全部 Playwright 浏览器端到端测试（首次需执行 `npx playwright install chromium`） |
| `npm run doctor` | 检查本机 Node、依赖、版本号同步、`.gitignore` 与 Wrangler 配置状态 |
| `npm run deploy:check -- --template` | 运行部署前静态校验与模板 `wrangler deploy --dry-run` |

---

## 2. 产品边界与设计约定 / Product Guardrails

提交功能改动前，请先确认符合项目的长期边界（完整说明见 [AGENTS.md](AGENTS.md) 与 [docs/ROADMAP.md](docs/ROADMAP.md)）：

- **仅支持 OpenAI 兼容接口**：不接受恢复原生 Google Gemini 服务商或移除旧密钥拦截护栏的改动。
- **零 Web 字体与克制视觉**：全站统一使用系统字体栈，不引入 `@fontsource/*` 或打包 `.woff2` 文件，不恢复背景高光动态效果。
- **卡片标签默认关闭**：保持 `showTags` 默认为 `false`（用户可在外观设置自行开启）。
- **中英文双语一致**：凡新增或修改界面文案，必须同步更新 `src/i18n/zh.ts` 与 `src/i18n/en.ts` 并保持键集合完全一致，确保 `tests/i18n.test.mjs` 与英文 E2E 检查通过。
- **严禁提交个人敏感配置**：切勿修改公共模板 `wrangler.toml` 加入真实 KV Namespace ID、账号 ID 或个人域名；本机调试请使用被 `.gitignore` 忽略的 `wrangler.local.toml`（可用 `npm run setup` 生成）与 `.dev.vars`。

---

## 3. 提交与 PR 验收清单 / Pull Request Checklist

在提交 Pull Request 前，请确保本地全部通过以下检查：

1. **严格类型检查零报错**：
   ```bash
   npx tsc --noEmit --noUnusedLocals && npx tsc -p worker/tsconfig.json --noEmit --noUnusedLocals
   ```
2. **全量单测与生产构建通过**：`npm run check`
3. **预检脚本通过**：`npm run doctor && npm run deploy:check -- --template`
4. **浏览器端到端测试通过**（涉及前端交互、i18n 或同步逻辑改动时必跑）：`npm run test:e2e`
5. **保持 PR 聚焦**：每个 PR 尽量只解决一个独立问题或功能点，附上简明的改动背景与验证结果；如涉及界面调整，欢迎附上脱敏后的前后截图。
6. **提交信息**：建议使用 Conventional Commits 风格前缀（如 `fix:`、`feat:`、`perf:`、`refactor:`、`docs:`、`test:`）。

---

## 4. 开源协议 / License

提交至本仓库的贡献将依照项目根目录的 [LICENSE](LICENSE)（**MITNC-1.0 / MIT + No Claude**）条款发布。请确认你有权提交相关代码与文档，且符合许可要求。
