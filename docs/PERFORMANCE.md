# 性能验收

## 本地与 CI

- 执行 `npm run check`，会在生产构建后自动执行以下两项检查。草稿 PR 及主分支 CI 运行同一命令。
- `npm run check:assets` 读取 dist/index.html 中直接引用的入口 JS、预加载模块和 CSS，逐个 gzip 后求和。入口 JS 上限 160,000 字节，总计上限 260,000 字节。缺少入口或样式表、超出预算均失败。不计懒加载模块、图标、网络开销或用户背景图。
- `npm run benchmark` 使用合成书签，分别生成 1,000、5,000、10,000 和 50,000 条记录。每项预热一次后取七次中位数，输出毫秒。检查结果数量，时间只作记录。比较性能请固定机器和 Node 版本。

## 处理范围

- 普通站内搜索在当前范围达到 1,000 条时创建模块 Worker。同一范围仅首次传递可搜索字段，之后传递查询条件，按请求序号丢弃过期响应。退出搜索、切换范围时结束对应 Worker。隐私分组及智能指令仍走独立逻辑。
- 整理中心在当前结果达到 1,000 条时将 ID 和网址发给独立 Worker 进行精确分组。已选书签和合并决策保留在界面端。
- 256 KiB 及以上的 JSON 备份在独立 Worker 解析，沿用相同的分类校验与 URL 清理。HTML 导入使用 DOM 解析，仍在主线程。Worker 不上传书签数据。
- 基准只测算法，不含线程启动、消息传递、网络和界面绘制。浏览器验收使用 Playwright 检查大库切换查询、重复识别、大文件预览与 Worker 创建。

## English

Run `npm run check` to build, enforce the 160,000-byte gzipped entry and 260,000-byte combined initial JS/CSS budgets, and run `npm run benchmark`. The latter checks result counts and reports median milliseconds over seven warm runs on 1k, 5k, 10k and 50k synthetic bookmarks. These are algorithm timings, excluding messaging and rendering. Ordinary search and duplicate grouping use workers from 1,000 items. JSON imports use workers from 256 KiB. HTML parsing, smart filters and private searches remain separate.
