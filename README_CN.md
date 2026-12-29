# Muser

[English](README.md) · **简体中文**　 [![Canvas CI](https://github.com/yamiyang/muser/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/muser/actions/workflows/canvas.yml)

**Muser 是一个用 TypeScript 构建复杂界面的 Canvas 组件化框架。** 你可以把一段绘图代码封装成独立的组件，给它传参数、绑定事件，再把这些组件组合成表单、数据表格，甚至一整个网站。

[官网](https://yamiyang.github.io/muser/?lang=zh) · [互动教程](https://yamiyang.github.io/muser/?lang=zh#/docs/start) · [组件库](https://yamiyang.github.io/muser/?lang=zh#/components) · [运行时指南](doc/INTERNAL.MD) · [Codex Skill](.agents/skills/muser/SKILL.md)

## 移动一块积木，需要再画一遍它吗？

假设我们有一个棋盘和一块「田」字积木。棋盘决定积木放在哪儿，积木只关心自己是什么颜色。移动时，棋盘可以把上次画好的积木贴到新位置。换色时，积木才需要重新画。

[![首次绘制、移动、换色三个时刻，容器的绘制次数为 1、2、3，积木为 1、1、2](doc/blocks-zh.png)](https://yamiyang.github.io/muser/?lang=zh#/docs/start)

[亲手试一试](https://yamiyang.github.io/muser/?lang=zh#/docs/start)。先点一个空白格，再点积木。图下方的数字记录了两个组件的绘制函数实际执行了几次。

这就是 Muser 的组件模型。用 `Element` 封装绘制和交互，用 `props` 传入数据，用 `state` 保存状态。Muser 跟踪每个绘制函数读取的字段，合并同一帧的更新，复用内容未变的组件画面。例如，表格滚动时，一枚内容没变的状态标签可以直接贴到新位置。

## 安装与运行

这份教程使用 **Muser 2.0.0-dev.0 源码预览版**。npm 默认发布的是 1.x，直接运行 `npm install muser` 会装到旧版。准备好 Git、Node.js 22 和 npm 10，先只克隆核心仓库。

```sh
git clone --depth 1 https://github.com/yamiyang/muser.git
cd muser
npm ci
npm run example
```

用浏览器打开生成的 `examples/blocks/index.html` 即可离线操作。左上角应有一块橙色积木，两个计数器都显示 `1`。修改 [`examples/blocks/main.ts`](examples/blocks/main.ts) 后，重新运行 `npm run example` 并刷新页面。

### 在自己的项目里使用

上一步已经生成 `muser/dist`。从 `muser` 根目录返回上一级，新建一个同级应用。已有项目可以直接在项目目录运行 `npm install ../muser`，按实际位置调整路径，并沿用已有的构建工具。

```sh
cd ..
mkdir my-app
cd my-app
npm init -y
npm install ../muser
npm install --save-dev esbuild@0.28.2
```

在 `my-app` 目录新建 `index.html`。画布负责显示组件，两个可选的计数器用来观察重绘。

```html
<!doctype html>
<meta charset="utf-8">
<title>Muser</title>
<canvas width="320" height="240"></canvas>
<p>Container <output id="container">0</output> · Block <output id="block">0</output></p>
<script src="./app.js" defer></script>
```

## 第一个组件

在 `my-app` 目录新建 `main.ts`，按顺序写入下面三段代码。如果你已经打开了仓库示例，可以直接对照源码阅读。

### 1. 让积木自己决定怎么画

`render()` 返回一个绘制函数。它收到的 `Brush` 使用逻辑像素。四块边长 28 的圆角方块，彼此间隔 4 像素，正好组成一块 60 × 60 的积木。

```ts
import { Element, Muser, useElement, type Brush } from 'muser';

function count(id: string) {
  const output = document.getElementById(id);
  if (output) output.textContent = String(Number(output.textContent) + 1);
}

class Block extends Element<{ color: string }> {
  render() {
    return ({ circleRect }: Brush) => {
      count('block');
      for (const x of [0, 32]) {
        for (const y of [0, 32]) {
          circleRect([x, y, 28, 28, 6], { fillStyle: this.props.color });
        }
      }
    };
  }
}
```

这里有个关键细节。把 `this.props.color` 放在绘制函数内部读取，Muser 才能记录这次绘制对颜色的依赖。若在外层提前取出颜色，闭包可能一直使用初始值。

### 2. 让容器决定积木放在哪儿

每个格子宽高都是 80。用 `useElement` 创建子组件，给它稳定的 `key`。调用 `block({ color })` 传入颜色，再用 `paste` 把它贴在格子中央。四边各留 10 像素。

```ts
class Container extends Element {
  state = { x: 0, y: 0, blue: false };

  render() {
    const block = useElement(Block, { key: 'tile', width: 60, height: 60, alpha: true });
    return ({ rect, circleRect }: Brush) => {
      count('container');
      rect([0, 0, 320, 240], { fillStyle: '#f3f2ee' });
      for (let x = 0; x < 320; x += 80) {
        for (let y = 0; y < 240; y += 80) {
          circleRect([x + 3, y + 3, 74, 74, 10], { fillStyle: '#ffffff' });
        }
      }
      const { x, y, blue } = this.state;
      block({ color: blue ? '#3268dc' : '#ef581e' }).paste({ x: x + 10, y: y + 10 });
    };
  }
}
```

试着把 `x` 或 `y` 的初始值改为 `80`。积木会换一个起点，而 `Block` 里连一行坐标计算都不用改。

### 3. 挂载到画布，响应点击

把容器交给 `Muser`，调用 `app.render()` 完成首次绘制。容器收到的 `x`、`y` 是自己的局部坐标。点击子组件时，事件会冒泡到容器，`type` 为 `bubble`。

```ts
const canvas = document.querySelector('canvas')!;
const board = new Container({ canvas, width: 320, height: 240 });
const app = new Muser([board]);
app.render();

board.addEventListener('click', ({ x, y, type }) => {
  if (type === 'bubble') {
    void board.setState({ blue: !board.state.blue });
  } else {
    void board.setState({ x: Math.floor(x / 80) * 80, y: Math.floor(y / 80) * 80 });
  }
});
```

在 `my-app` 目录打包入口脚本，然后用浏览器打开同目录的 `index.html`。修改代码后，重新执行这条命令即可。

```sh
npx esbuild main.ts --bundle --outfile=app.js
```

点击空白格只改变位置，`Container` 重新绘制并贴入缓存。点击积木改变了 `color`，`Block` 的绘制函数也会运行。在异步函数里需要等待更新完成时，可以使用 `await board.setState({ x: 80 })`。页面卸载时调用 `app.destroy()`。

**做个小实验**　给 `useElement` 的配置加上 `cache: false`，重新构建再移动积木。这一次，两个计数器都会增加。恢复默认缓存后，再试试把相同的积木[贴到多个位置](doc/INTERNAL.MD)。

## 用 Muser 做更大的界面

| 想解决的问题 | 可以从这里开始 |
| --- | --- |
| 表单、键盘焦点和中文输入 | [Muser UI](https://github.com/yamiyang/muser-ui/blob/master/README_CN.md) 提供 38 个组件。[试用 Select](https://yamiyang.github.io/muser/?lang=zh#/components/Select)，再复制它的 TypeScript 示例。 |
| 十万行数据怎样滚动 | [Muser Table](https://github.com/yamiyang/muser-table/blob/master/README_CN.md) 只绘制可见行。[库存示例](lab/README_CN.md) 串起排序、筛选和自定义单元格。 |
| 怎样组织图层、动画和 Worker | [运行时指南](doc/INTERNAL.MD) 解释绘制依赖、离屏缓存、局部更新的条件和 `WorkerBridge`。 |
| 怎样验证一次重构 | [像素回归测试](test/visual/README_CN.md) 在 Chromium 里绘制同一场景，逐像素对比 PNG，输出期望图、实际图和差异图。 |

[官网](https://yamiyang.github.io/muser/?lang=zh)本身也是一个 Muser 应用。打开[组件边界](https://yamiyang.github.io/muser/?lang=zh&lab=bounds#/components)查看命中区域，或按住空格把整页变成粒子。Canvas 适合精确控制像素、位置和合成顺序。长篇正文、页面搜索和读屏语义仍需宿主页面配合。

## 用 Codex 开发

仓库自带 [`$muser`](.agents/skills/muser/SKILL.md)。在 Codex 里打开仓库根目录，新建对话并输入下面的任务。也可以把 [`muser` 技能目录](.agents/skills/muser)复制到另一个项目的 `.agents/skills/` 下。

> $muser 给积木示例加一个键盘操作。方向键移动积木，空格切换颜色。验证移动时只有容器的绘制次数增加。

## 开发三个仓库

要改官网或联调组件库和表格，在上面克隆的 `muser` 根目录执行以下命令。三个仓库需要同级放置，以便复用同一份运行时。

```sh
git clone --depth 1 https://github.com/yamiyang/muser-ui.git ../muser-ui
git clone --depth 1 https://github.com/yamiyang/muser-table.git ../muser-table
npm run setup
npm run verify
```

`npm run setup` 安装依赖、构建各包并准备 Chromium。`npm run verify` 检查类型、代码规范、单元测试、绘制结果和浏览器交互。完成后可打开 `site/index.html` 和 `lab/index.html`。

[贡献指南](CONTRIBUTING_CN.md) · [官网源码](site/README_CN.md) · [线上版本清单](https://yamiyang.github.io/muser/revisions.txt) · [旧版源码](https://github.com/yamiyang/muser/tree/367e48b)
