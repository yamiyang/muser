# Muser 官网

[English](README.md) · [中文官网](https://yamiyang.github.io/muser/?lang=zh) · [English site](https://yamiyang.github.io/muser/?lang=en)

官网本身就是三个包一起工作的示例。站内可见内容由画布绘制。HTML 宿主管理滚动和视口，临时透明 textarea 接入浏览器文字编辑服务。画布文字对页面查找、搜索引擎索引和读屏支持有限，两种语言均另有 Markdown 文档。

## 首屏动效

直接访问首页时，[开场动画](src/entrance.ts)从第一帧采样文字、控件和图形的位置。橙色波带在 1.68 秒内聚合成当前视口，最后一段波峰传给[叠层图形](src/art.ts)。导航始终可用。点按、滚动或按键会立即结束动画。页面内切换路由时不会重播。

开场结束后，划过标题可以拨动[墨点](src/ink.ts)，移动到叠层上可以改变倾斜角度。系统开启减少动态效果时，首页跳过这些动效。直接打开工具链接也会跳过开场。

## [基础组件的交互反馈](https://yamiyang.github.io/muser/?lang=zh#/components)

在输入框里打字，按方向键移动光标，再选中一段文字。底边的墨迹会跟随光标，选区两端由画笔标记。展开下拉框，划过几个选项，观察高亮边缘怎样拉伸。移动中的高亮不会改变选项的点击范围。

试试拨动滑块轨道，或快速反向拖动。圆点直接跟手，弦线在身后回落。按钮用点阵响应指针，开关的滑块在移动时拉长，复选框沿笔画打勾。以上效果由基础组件直接绘制，复用现有的 `value` 和事件接口。设置 `motion: false` 或开启系统减少动态效果即可关闭动效。

## [Canvas 动效](https://yamiyang.github.io/muser/?lang=zh#/components/canvas)

进入动效页时，六个控件会联动演示一次。按键或点按可以打断演示。演示值和用户输入分开存放，系统开启减少动态效果时会跳过演示。[浏览器测试](verify.mjs)固定时钟，在第 85 毫秒对比磁吸选项的图像，再反向切换并检查重绘是否停止。

## Canvas Lab

在任意页面点击标志旁的点阵按钮，按 1、2、3 或使用画布底部工具栏切换。按 Esc 或点击 × 退出。工具开启期间，鼠标和触屏由实验台接管，避免误触页面。

| 工具 | 操作 | 绘制方式 |
| --- | --- | --- |
| 粒子场 | 按住空格临时开启，按住鼠标或触屏拖动 | 从当前合成画面采样，跳过背景色。每个点有独立速度，弹簧和阻尼让它回到采样位置。滚动或调整尺寸后重新采样。 |
| 像素镜 | 移动指针或触摸，点击切换 4×、10×、18× | 从画布读取局部物理像素，在绘制工具栏之前取色。放大时关闭插值，显示十六进制颜色和局部坐标。 |
| 绘制边界 | 移动到文字、按钮或组件上 | 记录绘制位置、文字布局框和命中区域，显示选区大小与相对位置。文字框反映排版范围。 |

[输入与合成](src/lab.ts) · [粒子模拟](src/particles.ts)

## 开发

按[工作区说明](../README_CN.md)安装依赖，在核心目录执行 `npm test --prefix site`，直接打开生成的 `site/index.html`。线上验证命令为 `MUSER_SITE_URL=https://yamiyang.github.io/muser/ npm test --prefix site`。

| 源码 | 职责 |
| --- | --- |
| [main.ts](src/main.ts) | 导航、组件组合、指南、表单和虚拟表格 |
| [locale.ts](src/locale.ts) | 依次读取 ?lang=zh 或 ?lang=en、已保存设置、浏览器语言 |
| [catalog.ts](src/catalog.ts) | 38 个组件的演示参数和 TypeScript 代码 |
| [design.ts](src/design.ts) 与 [art.ts](src/art.ts) | 字体、主题和首页交互动效，支持减少动态效果 |
| [verify.mjs](verify.mjs) | 示例类型检查、路由、交互与 PNG 对比 |

[个人资料](https://yamiyang.github.io/muser/?lang=zh#/examples/profile) 只在点击保存后写入本机存储。[表格](https://yamiyang.github.io/muser/?lang=zh#/examples/table) 在内存中生成 10 万行模拟数据。[图形工坊](https://yamiyang.github.io/muser/?lang=zh#/examples/studio) 支持实时调节绘制参数。

像素比对失败时检查 `site/visual/results`。重新构建并确认四张图形基准都符合预期后，才在 site 目录执行 `node verify.mjs --update-images`。另见[部署说明](../CONTRIBUTING_CN.md)。
