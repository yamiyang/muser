# Muser · Canvas 2D

[访问官网](https://yamiyang.github.io/muser/) · [交互组件库](https://yamiyang.github.io/muser/#/components) · [示例](https://yamiyang.github.io/muser/#/examples)

这个分支汇集 Muser 2 的官网、组件演示和回归测试。三个依赖通过 Git 子模块固定到构建所用的提交。可以在浏览器打开 muser-site/index.html，页面不需要外部脚本或 CDN。

![Muser 官网](muser-site/preview.png)

## 获取完整源码

```sh
git clone --branch canvas-site --recurse-submodules https://github.com/yamiyang/muser.git muser-workspace
cd muser-workspace/muser-site
npm run setup
npm test
```

开发环境使用 Node.js 22 和 npm 10。首次安装需要联网。已克隆本分支但未拉取子模块时，在工作区根目录运行 `git submodule update --init --recursive`。GitHub 自动生成的 ZIP 不含子模块内容。

| 目录 | 内容 |
| --- | --- |
| [muser-site](muser-site) | 全画布官网、32 个可交互组件、TypeScript 示例及 PNG 比对 |
| [muser-lab](muser-lab) | 10 万行库存示例与联合验收 |
| [muser](https://github.com/yamiyang/muser/tree/rewrite/canvas-runtime) | 渲染引擎、组件树、事件、动画、Worker 与视觉测试 |
| [muser-ui](https://github.com/yamiyang/muser-ui/tree/feature/canvas-controls) | 输入与选择、导航、展示和反馈组件 |
| [muser-table](https://github.com/yamiyang/muser-table/tree/feature/table-palette) | 表格布局、虚拟滚动、固定列和主题 |

## 发布与验证

GitHub Pages 从 gh-pages 分支根目录发布。官网使用哈希路由。修改页面后，在 muser-site 内运行 npm test 并提交源码和生成的 index.html。更新子模块时也要提交对应版本指针。发布时只同步通过测试的 index.html，保留 .nojekyll。

```sh
# 在 canvas-site 根目录运行
git fetch origin gh-pages
git worktree add --detach ../muser-pages origin/gh-pages
cp muser-site/index.html ../muser-pages/index.html
git -C ../muser-pages add index.html
git -C ../muser-pages commit -m "Publish tested Muser site"
git -C ../muser-pages push origin HEAD:gh-pages
git worktree remove ../muser-pages
```

更多细节见 [官网开发指南](muser-site/README.md) 和 [库存示例](muser-lab/README.md)。
