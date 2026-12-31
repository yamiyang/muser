# 参与 Motmot 开发

安装时若无其他钩子管理器，Motmot 会启用仓库本地的提交前钩子。每次提交时自动对比暂存版本和生产构建的 React DOM，将结果摘要随代码一起提交。详见[测量口径和钩子说明](examples/react/bench/README.md)。

[English](CONTRIBUTING.md) · [工作区准备](https://yamiyang.github.io/motmot/?lang=zh#/docs/ecosystem) · [最近的检查](https://github.com/yamiyang/motmot/actions/workflows/canvas.yml)

使用 Node.js 22.12+ 和 npm 10。在核心仓库运行以下命令。首次安装会初始化 packages 下缺少的 Git 子模块，并下载 Chromium。官网构建还需要 zip 命令。

| 任务 | 命令 |
| --- | --- |
| 按锁文件安装依赖并构建工作区 | `npm run setup` |
| 核心编译、静态检查、Jest 与像素比对 | `npm run check` |
| 完整验收 | `npm run verify` |
| 修改子模块后重新编译 | `npm run build --prefix packages/motmot-text`、`npm run build --prefix packages/motmot-ui` 或 `npm run build --prefix packages/motmot-table` |
| 构建原生 TS 与 JSX 示例 | `npm run example:app` |
| 验证生命周期和局部重绘 | `npm test --prefix packages/native` · `npm run bench:app` |
| 运行 React 示例与性能对比 | `npm run dev --prefix examples/react` 或 `npm run bench --prefix examples/react` |
| React、JSX 转换与 Worker 验证 | `npm test --prefix examples/react` |
| 浏览器交互与双语示例 | `npm test --prefix site` |
| 排序、滚动、Worker 和 CSV | `npm test --prefix lab` |

## 提交改动

1. 从目标仓库的 master 创建分支，先添加一个能复现问题的断言或[最小绘制场景](test/visual/README_CN.md)。
2. 修改实现并同步两种语言的说明，执行 `npm run verify`。确认渲染差异符合设计后再更新基准图。
3. 在拉取请求中说明用户可见的变化、已执行的检查和关联仓库。涉及绘制时附上图片。跨包改动先合并子模块的提交，再到主仓库更新并提交对应的子模块指针。

## 发布规则

布局、React 和 Vite 插件各自运行独立的包检查。核心、文字、组件和表格四个仓库在 master 推送和目标为 master 的拉取请求中调用[同一套只读检查](.github/workflows/suite.yml)。核心仓库的推送和拉取请求检出锁定的子模块提交。排版、组件库和表格的检查使用调用方提交和其余仓库的 master。像素检查失败后可查看 `canvas-diffs` 产物。

核心 master 通过检查后，[Pages 流程](.github/workflows/canvas.yml)发布经过测试的静态页面。每小时第 19 分钟计划检查六个子模块的 master 版本，无变化时跳过构建。需要立即更新时，在核心仓库选择 **Actions → Canvas CI → Run workflow** 并指定 master。仅部署任务申请 Pages 写入和 OIDC 权限，拉取请求不能发布。线上七个提交见[版本清单](https://yamiyang.github.io/motmot/revisions.txt)。

官网源码在 [site](site/README_CN.md)。原 canvas-site 与 gh-pages 分支保留为历史快照。需要回退时，在出问题的源码仓库撤销对应提交，让流程重新验证并发布。
