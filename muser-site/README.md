# Muser 官网 · Canvas 2D

直接打开 [index.html](index.html)。页面内置运行时、组件库、表格、绘图和示例，无需启动服务器。静态托管只需上传这一个文件。[在线官网](https://yamiyang.github.io/muser/) 由 GitHub Pages 托管。

| 入口 | 可以做什么 |
| --- | --- |
| [首页](index.html#/home) | 切换明暗主题，拖动或切换几何图形，暂停动画，试用控件 |
| [文档](index.html#/docs) | 快速开始、组件组合、状态与动画、表单、逐像素测试和版本说明 |
| [组件库](index.html#/components) | 搜索和筛选 32 个组件，点击卡片标题查看可复制的 TypeScript 代码 |
| [输入框](index.html#/components/Input) 和 [选择器](index.html#/components/Select) | 试用中文输入、文字选择、方向键、Enter 和 Escape |
| [示例](index.html#/examples) | 编辑个人资料，浏览 10 万行模拟数据的分页表格，调整图形参数 |

个人资料示例只在点击保存后写入当前浏览器的 localStorage，键名为 muser-profile。文件模式下的存储和剪贴板权限取决于浏览器。GitHub 链接指向 [官网源码和三个组件包](https://github.com/yamiyang/muser/tree/canvas-site)。

![首页](preview.png)

![选择器展开效果](components.png)

## 如何绘制

- [src/main.ts](src/main.ts) 使用 Muser 处理组件树、布局、导航、滚动位置和交互。所有可见的站内内容都画在 Canvas 上。浮层单独创建临时 Canvas，避免被父组件裁切。
- [src/catalog.ts](src/catalog.ts) 维护演示参数和代码示例，[src/design.ts](src/design.ts) 维护画笔、字体和颜色，[src/art.ts](src/art.ts) 按参数实时绘制首页图形，支持减少动态效果的系统偏好。
- [src/shell.html](src/shell.html) 提供画布宿主、视口和页面滚动。输入时临时创建透明 textarea 接入输入法、选区、粘贴和软键盘，失焦后移除。复制代码时也可能使用临时文本控件。文字、插入光标和选区由 Canvas 绘制。
- 画布上的文字没有完整的 HTML 语义。搜索引擎索引、浏览器查找和读屏访问受限。本次验证使用 Chromium，包含触屏模拟，未覆盖所有浏览器和真机输入法。

## 从源码运行

从 GitHub 克隆时使用 `git clone --branch canvas-site --recurse-submodules https://github.com/yamiyang/muser.git muser-workspace`。如果使用完整开发包，请保留同级目录结构。使用 Node.js 22 和 npm 10，在 muser-site 目录执行以下命令。首次安装依赖和 Chromium 需要联网。

```sh
npm run setup
npm test
npm run check --prefix ../muser
```

setup 顺序安装和构建 muser、muser-ui、muser-table、muser-site，并安装视觉测试工具。修改组件包后先在该包运行 `npm run build`。仅修改网站时在本目录运行 `npm run build` 即可更新 index.html。另一个独立示例 [Muser Lab](../muser-lab/README.md) 有自己的安装与验收命令。

## 绘制回归

`npm test` 会构建网站，检查 32 段示例的类型，在浏览器打开所有详情页并验证交互。另有 3 项测试在 1360 × 900 的组件库页面截取悬停输入框、展开选择器和滑块，与 [visual/baselines](visual/baselines) 中的 PNG 逐像素对比。为排除系统字体差异，只有这三个场景跳过字形绘制。真实文字绘制和输入事件由交互测试验证。

失败时检查 visual/results 下对应场景的 expected.png、actual.png 和 diff.png。确认改动符合设计后，执行 `npm run build && node verify.mjs --update-images` 更新三张基准图，再运行 `npm test`。核心引擎还有 [7 个独立像素场景](../muser/test/visual/README.md)。
