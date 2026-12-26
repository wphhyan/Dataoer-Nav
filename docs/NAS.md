# NAS 定时备份与恢复

脚本由 NAS 主动访问已部署的导航站点。无需开放 NAS 入站端口，也无需把 NAS 凭据交给 Worker。脚本不会自行运行或修改云端数据。

## 配置

1. 在 NAS 安装 Node.js 22 或更高版本，将 [nas-backup.mjs](../scripts/nas-backup.mjs) 复制到仅任务账户可写的位置，无需安装 npm 依赖。
2. 创建任务账户专用的私有目录和密码文件。文件只写一行站点的同步密码，限制为仅该账户可读。同步密码有写权限，请勿放入命令行、日志、Git 或共享目录。
3. 在 NAS 任务计划中填写下面的命令。按实际环境替换示例路径和站点根地址。先手动执行一次，确认输出的书签数和文件内容，再设为每天执行。

```sh
export NAV_ORIGIN=https://nav.example.org
export NAV_PASSWORD_FILE=/private/nav/sync-password
export NAV_BACKUP_DIR=/private/nav/snapshots
/usr/local/bin/node /private/nav/nas-backup.mjs
```

## 核对与恢复

- 通过 HTTPS 校验管理员身份并读取已同步的数据。拒绝重定向、公开视图、缺少设备标识或没有书签的响应。失败时进程返回非零退出码，适合使用 NAS 的任务失败通知。
- 快照先写入临时文件，再在同目录重命名。每次创建新文件，不自动删除历史记录。请按 NAS 容量配置保留策略。
- **JSON 文件含明文书签、隐藏项、内网地址、备注和站点设置**。请使用私有加密存储并核对共享权限。隐私分组仅保留原有密文。快照排除顶层 AI 配置，不包含设备本地的到期日期、访问记录和未同步更改。
- 在「导入」中选择 JSON，先预览并核对书签、分类、搜索配置和隐藏状态。建议先在独立环境试恢复。普通导入不会还原站点设置或隐私金库，完整回滚请使用站点现有云端备份。

## English

Run the command above on your NAS using Node.js 22+ and the standalone script. Replace the example paths and HTTPS origin. Store the sync password in a private one-line file outside shared folders. The credential has write access, although the script uses GET only. Test once before scheduling and enable failure alerts.

Snapshots are append-only. Manage retention on the NAS. Keep snapshots encrypted and private because they include hidden bookmarks, local URLs, notes and settings in plaintext. The private vault stays encrypted. AI configuration and device-local reminders are excluded. Preview the JSON in Import to recover bookmarks, categories and search settings. Standard import does not restore the vault or site settings.
