# 参与 Muser 开发

[English](CONTRIBUTING.md) · [工作区准备](README_CN.md) · [最近的检查](https://github.com/yamiyang/muser/actions/workflows/canvas.yml)

将三个仓库放在同一父目录下，在核心仓库运行下列命令。使用 Node.js 22 和 npm 10。首次安装会下载 Chromium。

| 任务 | 命令 |
| --- | --- |
| 按锁文件安装依赖并构建工作区 | `npm run setup` |
| 核心编译、静态检查、Jest 与像素比对 | `npm run check` |
| 完整验收 | `npm run verify` |
| 修改同级包后重新编译 | `npm run build --prefix ../muser-ui` 或 `npm run build --prefix ../muser-table` |
| 浏览器交互与双语示例 | `npm test --prefix site` |
| 排序、滚动、Worker 和 CSV | `npm test --prefix lab` |

## 提交改动

1. 从目标仓库的 master 创建分支，先添加一个能复现问题的断言或[最小绘制场景](test/visual/README_CN.md)。
2. 修改实现并同步两种语言的说明，执行 `npm run verify`。确认渲染差异符合设计后再更新基准图。
3. 在拉取请求中说明用户可见的变化、已执行的检查和关联仓库。涉及绘制时附上图片。跨包改动先合并兼容旧接口的依赖，再更新使用方，因为 CI 取另外两个仓库的 master。

## 发布规则

三个仓库在 master 推送和目标为 master 的拉取请求中调用[同一套只读检查](.github/workflows/suite.yml)。调用方使用本次提交，另外两个仓库使用 master。像素检查失败后可查看 `canvas-diffs` 产物。

核心 master 通过检查后，[Pages 流程](.github/workflows/canvas.yml)发布经过测试的静态页面。每小时第 19 分钟计划检查同级包版本，无变化时跳过构建。需要立即更新时，在核心仓库选择 **Actions → Canvas CI → Run workflow** 并指定 master。仅部署任务申请 Pages 写入和 OIDC 权限，拉取请求不能发布。线上三个提交见[版本清单](https://yamiyang.github.io/muser/revisions.txt)。

官网源码在 [site](site/README_CN.md)。原 canvas-site 与 gh-pages 分支保留为历史快照。需要回退时，在出问题的源码仓库撤销对应提交，让流程重新验证并发布。
