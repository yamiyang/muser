# Muser 官网

[English](README.md) · [中文官网](https://yamiyang.github.io/muser/?lang=zh) · [English site](https://yamiyang.github.io/muser/?lang=en)

官网本身就是三个包一起工作的示例。站内可见内容由画布绘制。HTML 宿主管理滚动和视口，临时透明 textarea 接入浏览器文字编辑服务。画布文字对页面查找、搜索引擎索引和读屏支持有限，两种语言均另有 Markdown 文档。

## 开发

按[工作区说明](../README_CN.md)安装依赖，在核心目录执行 `npm test --prefix site`，直接打开生成的 `site/index.html`。线上验证命令为 `MUSER_SITE_URL=https://yamiyang.github.io/muser/ npm test --prefix site`。

| 源码 | 职责 |
| --- | --- |
| [main.ts](src/main.ts) | 导航、组件组合、指南、表单和虚拟表格 |
| [locale.ts](src/locale.ts) | 依次读取 ?lang=zh 或 ?lang=en、已保存设置、浏览器语言 |
| [catalog.ts](src/catalog.ts) | 32 个组件的演示参数和 TypeScript 代码 |
| [design.ts](src/design.ts) 与 [art.ts](src/art.ts) | 字体、主题和首页交互动效，支持减少动态效果 |
| [verify.mjs](verify.mjs) | 示例类型检查、路由、交互与 PNG 对比 |

[个人资料](https://yamiyang.github.io/muser/?lang=zh#/examples/profile) 只在点击保存后写入本机存储。[表格](https://yamiyang.github.io/muser/?lang=zh#/examples/table) 在内存中生成 10 万行模拟数据。[图形工坊](https://yamiyang.github.io/muser/?lang=zh#/examples/studio) 支持实时调节绘制参数。

像素比对失败时检查 `site/visual/results`。重新构建并确认三张图形基准都符合预期后，才在 site 目录执行 `node verify.mjs --update-images`。另见[部署说明](../CONTRIBUTING_CN.md)。
