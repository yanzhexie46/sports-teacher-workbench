# 在线演示部署与维护

演示地址：https://yanzhexie46.github.io/sports-teacher-workbench/

GitHub Pages 的 Source 选择 GitHub Actions。main 分支每次推送触发 `.github/workflows/deploy.yml`，也支持在 Actions 页面手动运行。工作流用 Node 24、pnpm 9.15.9 和 frozen-lockfile 安装，根据锁文件构建并上传 dist，再部署到 github-pages 环境。

本地普通开发和 `npm run build` 继续使用根路径、BrowserRouter；演示构建使用仓库前缀和 HashRouter，子页面地址例如 `/sports-teacher-workbench/#/meets`。因此无需 404.html 回退，分享、刷新子页面时服务器仍请求真实存在的首页。

本地生成演示产物：

```text
npm run build:demo
```

CI 等效方式是在构建环境设置 `GITHUB_PAGES=true` 后执行 `pnpm build`。构建后检查 dist/index.html 的 JS/CSS 路径包含 `/sports-teacher-workbench/assets/`。普通开发仍使用 `pnpm dev`。

首页仅空库显示示例入口；配置班级数及各班人数后生成虚构名册与固定课表，不自动生成教案、体测、赛事或运动队。数据备份页使用同一个配置弹窗。全部记录只保存在访客自己的浏览器，刷新保留，清除网站数据会丢失；线上与本地通过 JSON 导出/导入迁移，不自动同步。作息设置也包含在新版 JSON 备份中，旧备份缺少此字段时保留当前作息。发布产物不包含使用者现有的浏览器数据库。

GitHub Pages 不运行本地 /api 代理。演示站未配置 Worker 时检索按钮不可用，并提供手动粘贴；用户可自行配置 HTTPS Worker 使用联网功能。

维护验收：检查 Actions build/deploy 均绿色；用新浏览器环境打开首页，生成样例、刷新和访问 Hash 子页面；在手机尺寸验证菜单、课表横向滚动和联网参考提示；查看控制台与失败请求。锁文件安装失败应修正锁文件或配置，保持可复现安装，不直接取消 frozen-lockfile。

