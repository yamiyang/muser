import { createApp } from 'motmot';
import { Bookmark } from './lesson/bookmark';
import { Pair } from './lesson/counters';
import { Demo as JsxDemo } from './lesson/demo';
import { Demo as TsDemo } from './lesson/plain';
import { Pen, mono } from './design';
import { guideText } from './tutorial';
import { en, t } from './locale';

declare const LESSON_SOURCE: Record<string, string>;
type Code = (g: Pen, x: number, y: number, w: number, source: string, file: string) => number;
export const nativeChapters = [
  [t('互动教程', 'Tutorial'), 'start'],
  [t('第一个组件', 'First component'), 'quickstart'],
  [t('组件与布局', 'Components'), 'component'],
  [t('自定义画笔', 'Painters'), 'painter'],
  [t('状态与生命周期', 'State & lifecycle'), 'lifecycle'],
];

export function exampleLink(name: 'curves' | 'chat') {
  const path =
    location.protocol === 'file:' && !location.pathname.endsWith('/dist/index.html')
      ? '../packages/native/example/dist/' + (name === 'chat' ? 'index' : name) + '.html'
      : 'native/' + name + '.html';
  const href = new URL(path, location.href);
  href.searchParams.set('lang', en ? 'en' : 'zh');
  window.open(href.href, '_blank', 'noopener,noreferrer');
}
function download(name: 'kinyo-starter.zip' | 'motmot-skill.zip') {
  const link = document.createElement('a');
  link.href = new URL(name, location.href).href;
  link.download = name;
  link.click();
}

// The site owns scrolling and keyboard navigation. The lesson owns its
// canvas, state, hit testing and paint counters, even inside the site.
class WavePreview {
  private surface = document.createElement('canvas');
  private app?: ReturnType<typeof createApp>;
  private width = 0;
  private ratio = 0;
  private label = t('切换波形', 'Change wave');
  constructor(private request: () => void) {}
  destroy() {
    this.app?.unmount();
    this.app = undefined;
  }
  paint(g: Pen, x: number, y: number, width: number, plain: boolean) {
    const w = Math.floor(width);
    const pr = devicePixelRatio || 1;
    if (!g.visible(y, 321)) return;
    if (!this.app) {
      // The detached preview is composed into the page. Its accessible
      // actions belong to the page alongside the live counters below.
      this.app = createApp(this.surface, { width: w, height: 258, pixelRatio: pr, semantics: false });
      const Demo = plain ? TsDemo : JsxDemo;
      this.app.render(Demo({ label: this.label }));
    } else if (this.width !== w || this.ratio !== pr) {
      this.app.resize(w, 258, pr);
    }
    this.width = w;
    this.ratio = pr;
    const app = this.app;
    const click = async (u: number, v: number) => {
      if (this.app !== app) return;
      this.surface.dispatchEvent(new MouseEvent('click', { clientX: u, clientY: v }));
      await app.flush();
      if (this.app === app) this.request();
    };
    g.c.save();
    g.box(x, y, w, 204, 12, '');
    g.c.rect(x, y + 216, w, 42);
    g.c.clip();
    g.c.drawImage(this.surface, x, y, w, 258);
    g.c.restore();
    g.action(
      x,
      y,
      w,
      204,
      t('点击曲线', 'Change curve'),
      (u, v) => void click((u ?? x + w / 2) - x, (v ?? y + 100) - y)
    );
    const hot = g.action(x, y + 216, w, 42, this.label, () => void click(w / 2, 237));
    if (hot) g.box(x + 1, y + 217, w - 2, 40, 8, g.down(this.label) ? '#0003' : '#ffffff18');
    const { renders, draws, layouts } = app.stats();
    const values = [
      [t('组件执行', 'Renders'), renders],
      [t('画笔执行', 'Draws'), draws],
      [t('布局', 'Layouts'), layouts],
    ] as const;
    values.forEach(([name, value], i) => {
      const left = x + (i * w) / 3;
      const color = i === 1 ? g.p.accent : g.p.body;
      if (i) g.line(left, y + 277, left, y + 316, g.p.line);
      g.text(String(value), left + w / 6, y + 286, 22, color, 620, 'center', mono);
      g.text(name, left + w / 6, y + 311, 13, color, 480, 'center');
    });
  }
}

export class NativeGuide {
  private preview: WavePreview;
  private sample?: {
    app: ReturnType<typeof createApp>;
    canvas: HTMLCanvasElement;
    ratio: number;
    kind: 'pair' | 'bookmark';
  };
  private plain = false;
  constructor(private request: () => void, private go: (path: string) => void, private code: Code) {
    this.preview = new WavePreview(request);
  }
  destroy() {
    this.preview.destroy();
    this.sample?.app.unmount();
    this.sample = undefined;
    this.plain = false;
  }
  private showSample(g: Pen, x: number, y: number, kind: 'pair' | 'bookmark') {
    const height = kind === 'pair' ? 96 : 56;
    if (!g.visible(y, height)) return;
    const ratio = devicePixelRatio || 1;
    if (this.sample?.kind !== kind) {
      this.sample?.app.unmount();
      const canvas = document.createElement('canvas');
      const app = createApp(canvas, { width: 280, height, pixelRatio: ratio, semantics: false });
      app.render(
        kind === 'pair'
          ? Pair({ swap: t('交换位置', 'Swap positions') })
          : Bookmark({ save: t('收藏', 'Save'), saved: t('已收藏', 'Saved') })
      );
      this.sample = { canvas, app, ratio, kind };
    }
    const sample = this.sample;
    if (sample.ratio !== ratio) {
      sample.app.resize(280, height, ratio);
      sample.ratio = ratio;
    }
    g.c.drawImage(sample.canvas, x, y, 280, height);
    const fire = async (left: number, top: number) => {
      if (this.sample !== sample) return;
      sample.canvas.dispatchEvent(new MouseEvent('click', { clientX: left, clientY: top }));
      await sample.app.flush();
      if (this.sample === sample) this.request();
    };
    // Use the committed names and bounds after each toggle or counter swap.
    for (const item of sample.app.snapshot().items) {
      if (item.role !== 'button' || !item.bounds || !item.actions.includes('press')) continue;
      const { x: left, y: top, width, height } = item.bounds;
      g.action(
        x + left,
        y + top,
        width,
        height,
        item.name,
        () => void fire(left + width / 2, top + height / 2)
      );
    }
  }
  private source(g: Pen, x: number, y: number, w: number, name: string) {
    return this.code(g, x, y, w, LESSON_SOURCE[name], name);
  }
  private syntax(g: Pen, x: number, y: number, w: number) {
    const width = Math.min(w, 236);
    g.box(x, y, width, 40, 11, g.p.soft);
    [t('原生 JSX', 'Native JSX'), t('纯 TS', 'Plain TS')].forEach((label, i) => {
      const left = x + (i * width) / 2;
      const selected = +this.plain === i;
      const hot = g.action(left, y, width / 2, 40, label, () => {
        if (selected) return;
        this.preview.destroy();
        this.plain = !!i;
        this.request();
      });
      if (selected) g.surface(left + 3, y + 3, width / 2 - 6, 34, 8, g.p.surface, g.p.line);
      g.text(
        label,
        left + width / 4,
        y + 20,
        14,
        selected || hot ? g.p.accent : g.p.body,
        selected ? 620 : 480,
        'center'
      );
    });
  }
  home(g: Pen, x: number, y: number, w: number) {
    const stacked = w < 760;
    const width = stacked ? w : Math.floor((w - 64) / 2);
    g.line(x, y, x + w, y);
    const intro = y + (stacked ? 38 : 66);
    g.text('@kinyo/ui', x, intro, 14, g.p.accent, 600, 'left', mono);
    g.heading(
      t('用组件组织界面，用画笔画曲线', 'Components and custom drawing'),
      x,
      intro + 42,
      width,
      stacked ? 23 : 29
    );
    const end = guideText(
      g,
      t(
        '点一下波形，看看下面三个数字。只有画笔读取了相位，所以曲线会改变，组件和布局都不用再执行。',
        'Click the wave and watch the counts. Only the painter reads the phase, so it can draw the next curve without running the component or layout again.'
      ),
      x,
      intro + 87,
      width
    );
    g.button(x, end + 34, Math.min(203, width), t('查看完整教程', 'Open tutorial'), () =>
      this.go('docs/start')
    );
    const top = stacked ? end + 114 : y + 42;
    this.preview.paint(g, x + w - width, top, width, false);
    return Math.max(top + 367, end + 122);
  }
  paint(g: Pen, x: number, y: number, w: number, page: string) {
    let cy = y;
    const heading = (label: string) => {
      g.heading(label, x, cy + 44, w, 21);
      cy += 81;
    };
    const paragraph = (body: string) => {
      cy = guideText(g, body, x, cy, w);
    };
    const file = (name: string) => {
      cy = this.source(g, x, cy + 26, w, name);
    };
    const example = (name: 'chat' | 'curves') => {
      g.button(
        x,
        cy + 28,
        Math.min(238, w),
        name === 'chat' ? t('打开会话示例', 'Open chat example') : t('打开曲线编辑器', 'Open curve editor'),
        () => exampleLink(name)
      );
      cy += 86;
    };
    if (page === 'start') {
      g.heading(t('画一条会变化的曲线', 'Build an interactive wave'), x, y, w, w < 500 ? 28 : 36);
      cy += 48;
      paragraph(
        t(
          '用 component(setup) 组合界面，用 component("canvas", setup) 画波形。点一下波形或按钮，看看哪个数字变了。',
          'Use component(setup) for the UI and component("canvas", setup) for the wave. Click the wave or button and watch which count changes.'
        )
      );
      const stacked = w < 800;
      const left = stacked ? w : Math.floor((w - 28) * 0.43);
      const top = cy + 34;
      this.preview.paint(g, x, top, left, this.plain);
      const hint = guideText(
        g,
        t(
          '首次挂载时，Demo 和 Button 各执行一次。只有画笔读取 phase.value，点击按钮时只重画波形。',
          'Demo and Button each render once on mount. Only the painter reads phase.value, so clicking repaints the wave alone.'
        ),
        x,
        top + 358,
        left
      );
      const bx = stacked ? x : x + left + 28,
        by = stacked ? hint + 106 : top,
        bw = w - (bx - x);
      this.syntax(g, bx, by, bw);
      const end = this.source(g, bx, by + 12 + 40, bw, this.plain ? 'plain.ts' : 'demo.tsx');
      const buttonY = hint + 30;
      g.button(x, buttonY, stacked ? left : Math.min(left, 234), t('下载入门项目', 'Download starter'), () =>
        download('kinyo-starter.zip')
      );
      cy = Math.max(end, buttonY + 50) + 8;
      heading(t('01   在本地运行', '01   Run it locally'));
      paragraph(
        t(
          '下载并解压 kinyo-starter.zip，在 kinyo-starter 目录打开终端。使用 Node.js 22 和 npm 10。压缩包已带上 @kinyo/ui 预览包，首次安装还会下载 TypeScript 和 esbuild。',
          'Unzip kinyo-starter.zip and open a terminal in the kinyo-starter folder. Use Node.js 22 and npm 10. The archive includes the @kinyo/ui preview. The first install also downloads TypeScript and esbuild.'
        )
      );
      cy = this.code(g, x, cy + 25, w, 'npm install\nnpm run ' + (this.plain ? 'dev:ts' : 'dev'), 'Terminal');
      cy += 32;
      paragraph(
        t(
          '打开 http://127.0.0.1:8000/，点击按钮就能看到上方的效果。停止服务后，用 npm run dev:ts 启动纯 TS 版，npm run dev 启动 JSX 版。两者都使用 Kinyo 自己的运行时，无需安装 React。',
          'Visit http://127.0.0.1:8000/ and click the button. Stop the server before switching. Use npm run dev:ts for plain TS or npm run dev for JSX. Both use the native Kinyo runtime without React.'
        )
      );
      g.button(
        x,
        cy + 24,
        Math.min(w, 260),
        t('第一个组件与 AI Skill', 'First component & AI Skill'),
        () => this.go('docs/quickstart'),
        false
      );
      cy += 74;
      heading(t('02   把组件挂到画布', '02   Mount the component'));
      paragraph(
        t(
          'index.html 提供一个 <canvas></canvas>。createApp 绑定画布并设置逻辑尺寸，render 挂载 Demo。窗口变化时用 resize 同步尺寸和像素比。页面销毁时调用 unmount，释放订阅和事件。',
          'The page provides one <canvas></canvas>. createApp owns the canvas and sets its logical size. render mounts Demo. Call resize when the viewport changes and unmount when leaving the page to release subscriptions and listeners.'
        )
      );
      file(this.plain ? 'main.ts' : 'main.tsx');
      heading(t('03   改一行，看看波形', '03   Make the wave your own'));
      paragraph(
        t(
          '打开 curve.ts，把 0.23 改成 0.10，保存并刷新。波峰和波谷会靠近中线。再回到组件，把 v + 1 改成 v + 0.25，每次点击的位移就会缩小。',
          'In curve.ts change 0.23 to 0.10, save and reload. The peaks move closer to the center. In the component, change v + 1 to v + 0.25 to take smaller steps on each click.'
        )
      );
      file('curve.ts');
      cy += 28;
      paragraph(
        t(
          '已有项目？在「安装生态包」中查看本地依赖和 JSX 配置。想做更复杂的交互，可以试试带控制点和播放预览的编辑器。',
          'For an existing project, see Install packages for local dependencies and JSX settings. For a larger example, try the curve editor with draggable control points and playback.'
        )
      );
      example('curves');
    } else if (page === 'quickstart') {
      g.heading(t('做一个收藏按钮', 'Build a save button'), x, y, w, w < 500 ? 26 : 36);
      cy += 48;
      paragraph(
        t(
          '点一下收藏，按钮会变蓝，再点一次就会取消。这个按钮画在 Canvas 上，你可以下载正在运行的代码。',
          'Press Save, then press it again to undo. This button runs on Canvas. Download the same component to try it locally.'
        )
      );
      g.box(x, cy + 24, w, 104, 14, g.p.soft);
      this.showSample(g, x + Math.floor((w - 280) / 2), cy + 48, 'bookmark');
      cy += 150;
      const stacked = w < 440;
      const bw = stacked ? w : 210;
      g.button(x, cy, bw, t('下载入门项目', 'Download starter'), () => download('kinyo-starter.zip'));
      g.button(
        stacked ? x : x + bw + 12,
        cy + (stacked ? 60 : 0),
        bw,
        t('单独下载 Skill', 'Download Skill'),
        () => download('motmot-skill.zip'),
        false
      );
      cy += stacked ? 110 : 50;
      heading(t('01   在本地运行', '01   Run locally'));
      paragraph(
        t(
          '解压入门项目，在 kinyo-starter 目录中运行下面两行。推荐 Node.js 22 和 npm 10。项目内含 Kinyo 预览包和 AI Skill。',
          'Unzip the starter and run these commands in kinyo-starter with Node.js 22 and npm 10. The preview packages and AI Skill are included.'
        )
      );
      cy = this.code(g, x, cy + 24, w, 'npm install\nnpm run dev:first', 'Terminal');
      cy += 32;
      paragraph(
        t(
          '打开 http://127.0.0.1:8000/，点击按钮，或从页面起点按两次 Tab，先进入画布再聚焦按钮，然后按空格。按钮的文字和颜色应当一起变化。',
          'Open http://127.0.0.1:8000/. Click or start at the top of the page and press Tab twice (canvas, then button) followed by Space. The label and color should change together.'
        )
      );
      heading(t('02   让状态决定外观', '02   State and style'));
      paragraph(
        t(
          'component 的外层函数在每个实例创建时运行一次。signal 保存收藏状态。点击触发 toggle，内层函数重新读取 marked.value，选出新的文字和颜色。',
          'Each instance runs setup once. A signal holds its saved state. Clicking calls toggle. The inner function reads marked.value again to choose the label and colors.'
        )
      );
      file('bookmark.tsx');
      cy += 32;
      paragraph(
        t(
          '试着把 bg-blue-600 改成 bg-green-600，保存并刷新。只有已收藏时才会变绿。className 接收样式字符串，style() 把固定的文字样式转成对象，两者都由 motmot 提供。',
          'Change bg-blue-600 to bg-green-600 and reload. Only the saved button turns green. Use className for utility strings and style() for a fixed style object. Both come from motmot.'
        )
      );
      cy += 32;
      paragraph(
        t(
          '读懂尺寸只需记住一档是 4 个逻辑像素。h-14 把按钮高度设为 56，py-4 在上下各留 16，剩下的 24 刚好容纳 text-base/6 的一行字。把 rounded-xl 换成 rounded-full，就能得到胶囊按钮。',
          'Each spacing step is 4 logical pixels. The button is 56 high (h-14). Padding of 16 on each side vertically (py-4) leaves exactly 24 for one line of text (text-base/6). Replace rounded-xl with rounded-full to make a pill.'
        )
      );
      heading(t('03   挂到画布上', '03   Mount the button'));
      paragraph(
        t(
          'index.html 提供一个 canvas。createApp 设置逻辑尺寸，render 挂载组件，unmount 释放资源。起步项目已配置 jsxImportSource 为 motmot，无需安装 React。',
          'The HTML provides a canvas. createApp sets its logical size, render mounts the component and unmount releases resources. The starter uses motmot as jsxImportSource. No React dependency is needed.'
        )
      );
      file('first.tsx');
      cy += 32;
      paragraph(
        t(
          '按 Ctrl+C 停止服务。运行 npm run check 检查类型，再用 npm run build:first 生成 app.js。将它和 index.html 放在一起即可部署。',
          'Stop the server with Ctrl+C. Run npm run check to verify types and npm run build:first to generate app.js. Deploy it alongside index.html.'
        )
      );
      heading(t('04   让 AI 接手', '04   Work with AI'));
      paragraph(
        t(
          '用 Codex 打开起步项目就能使用内置 Skill。已有项目可以把单独下载的 motmot 文件夹解压到项目的 .agents/skills/ 下。打开新会话，试试这条指令。',
          'Open the starter in Codex to use its bundled skill. For an existing project, extract the standalone motmot folder into .agents/skills/ at the project root. Try this prompt in a new session.'
        )
      );
      cy = this.code(
        g,
        x,
        cy + 24,
        w,
        t(
          '$motmot 在 first.tsx 中并排放两个收藏按钮，调整画布宽度。验证点击左边时右边不变，再用键盘测试右边。',
          '$motmot Place two save buttons side by side in first.tsx and resize the canvas. Verify that clicking the left button leaves the right one unchanged. Test the right button with the keyboard.'
        ),
        'Codex'
      );
      g.button(x, cy + 28, Math.min(w, 240), t('继续学习组件与布局', 'Explore components'), () =>
        this.go('docs/component')
      );
      cy += 86;
    } else if (page === 'component') {
      g.heading(t('同一个组件，两份独立状态', 'One component, two counters'), x, y, w, w < 500 ? 27 : 36);
      cy += 50;
      paragraph(
        t(
          '点两次 A，再点「交换位置」。数字会跟着 A 移动。A 用 JSX 创建，B 用函数调用创建。两个实例各自有一份 clicks。',
          'Click A twice, then swap positions. Its count moves with it. A uses JSX and B uses a function call. Each instance owns its own clicks state.'
        )
      );
      this.showSample(g, x, cy + 27, 'pair');
      cy += 162;
      paragraph(
        t(
          '在入门项目中新建 counters.tsx，替换 main.tsx，然后运行 npm run dev。',
          'Add counters.tsx to the starter, replace main.tsx and run npm run dev.'
        )
      );
      file('counters.tsx');
      cy = this.code(g, x, cy + 20, w, LESSON_SOURCE['pair-entry.tsx'], 'main.tsx');
      heading(t('创建一次，按需更新', 'Set up once, update on demand'));
      paragraph(
        t(
          '只记一条规则。每个实例执行一次 setup，返回一个按需运行的 render 函数。component(setup) 的 render 返回节点，component("canvas", setup) 的 render 用 ctx 绘制。两者共享状态和生命周期规则。JSX 和纯 TypeScript 生成同一棵树。',
          'Each instance runs setup once and returns a render function that runs on demand. Use component(setup) to return nodes or component("canvas", setup) to draw with ctx. They share the same state and lifecycle rules. JSX and plain TypeScript build the same tree.'
        )
      );
      paragraph(
        t(
          '在 render 里读 signal 或 computed 的 .value 就会订阅变化。只有 A 读了自己的 clicks.value，所以点击 A 只更新 A。入门项目里只有 Wave 读 phase.value，切换波形时只更新 Wave。ref 用来取得节点，读取 .current 不会订阅变化。',
          'Reading .value on signal or computed during render subscribes that instance. Only A reads its clicks.value, so a click on A updates A alone. Only Wave reads phase.value, so a phase change repaints Wave alone. A ref gives you a node handle. Reading .current creates no subscription.'
        )
      );
      heading(t('安排尺寸和位置', 'Arrange the layout'));
      paragraph(
        t(
          "Row 横排，Column 竖排。gap 控制间隔，padding 控制内边距，flex 分配剩余空间。两个按钮均设 flex={1}，所以平分可用宽度。在 Counter 中把 flex={1} 改为 flex={name === 'A' ? 2 : 1}，让 A 分到两倍的空间。",
          "Row arranges children horizontally and Column vertically. Use gap between children, padding inside a container and flex for the remaining space. In Counter, replace flex={1} with flex={name === 'A' ? 2 : 1} to give A twice the share."
        )
      );
      heading(t('列表里的身份', 'Keep identity in lists'));
      paragraph(
        t(
          '相同父节点下，稳定的 key 和组件类型让状态跟着数据移动。列表用记录 ID 作 key。无 key 时按位置匹配，删除后重新插入会创建新实例。长列表交给 ScrollView，滚出视口仍保留逻辑状态。',
          'Under one parent, a stable key and type keep state with each item. Use record IDs in lists. Unkeyed children match by position. Removal followed by reinsertion creates a new instance. ScrollView retains logical state offscreen.'
        )
      );
      heading(t('把组件库接进来', 'Use the component library'));
      paragraph(
        t(
          'Button、Input、Textarea 可以直接从 motmot 导入。要用 motmot-ui 的 Select，把它交给 Control，并把 value 和 onChange 放进 props。打开下方示例，选择 JSX 后复制到入门项目的 main.tsx，运行 npm run dev。纯 TS 示例放进 main.ts，用 npm run dev:ts 启动。',
          'Import Button, Input and Textarea from motmot. For Select from motmot-ui, pass it to Control and put value and onChange in props. Open the example and paste the JSX into main.tsx in the starter. Run npm run dev. For plain TS use main.ts and npm run dev:ts.'
        )
      );
      g.button(x, cy + 28, Math.min(238, w), t('查看 Select 示例', 'Open Select example'), () =>
        this.go('components/Select')
      );
      cy += 86;
      example('chat');
    } else if (page === 'painter') {
      g.heading(t('把绘图变成可复用的组件', 'Turn a drawing into a component'), x, y, w, w < 500 ? 27 : 36);
      cy += 50;
      paragraph(
        t(
          '打开入门项目的 curve.ts。component("canvas", setup) 为每个实例执行一次 setup。返回的 render 函数接收 ctx、width、height、pixelRatio 和 props。这里沿横轴计算正弦曲线，叠画 32 次。',
          'Open curve.ts in the starter. Each painter runs setup once. Its render function receives ctx, width, height, pixelRatio and props. This example traces 32 sine curves across the canvas.'
        )
      );
      file('curve.ts');
      heading(t('让鼠标位置控制相位', 'Use the pointer to set the phase'));
      paragraph(
        t(
          '在 demo.tsx 中用下面的代码替换 Wave 标签。点击画布的不同位置。x 和 width 都是画笔自己的逻辑坐标，嵌套和缩放由 Kinyo 处理。试试把 onPointerDown 换成 onPointerMove。',
          'Replace the Wave tag in demo.tsx. Click at different positions. Both x and width use the painter’s local coordinates. Kinyo accounts for nesting and scaling. Try changing onPointerDown to onPointerMove.'
        )
      );
      cy = this.code(
        g,
        x,
        cy + 26,
        w,
        '<Wave height={204} phase={phase}\n  onPointerDown={({ x, width }) => {\n    phase.value = x / width * Math.PI * 2\n  }}\n/>',
        'demo.tsx'
      );
      heading(t('决定谁需要重画', 'Choose what updates'));
      paragraph(
        t(
          '只在绘制函数里读 phase.value，改相位就能跳过组件渲染和布局。尺寸改变仍需布局。画笔每次都要画完整图层，ctx 已设置像素比，无需再缩放。请在事件中写状态，绘制期间只读取。',
          'When only the painter reads phase.value, a phase change skips component render and layout. A size change can still require layout. Redraw the complete layer each time. The context already accounts for device pixels. Write state in event handlers and keep render read-only.'
        )
      );
      heading(t('直接写绘制函数', 'Inline a drawing'));
      paragraph(
        t(
          '在组件中用 Paint 的 render 属性画一个点。需要独立状态或复用时可以提取为 painter。多个互不重叠的画笔可以自动共享画布，遇到需要独立像素的操作，Kinyo 自动切回独立画布。',
          'Use the render prop on Paint for a single dot. Extract a painter for local state or reuse. Kinyo can batch disjoint painters automatically and switches to a private surface when an operation needs isolated pixels.'
        )
      );
      cy = this.code(
        g,
        x,
        cy + 24,
        w,
        "import { Paint } from 'motmot'\n\nconst dot = <Paint height={48} render={({ ctx }) => {\n  ctx.beginPath()\n  ctx.arc(24, 24, 16, 0, Math.PI * 2)\n  ctx.fillStyle = '#163fff'\n  ctx.fill()\n}} />",
        'dot.tsx'
      );
      example('curves');
    } else {
      g.heading(t('状态从哪里来，何时释放', 'State and lifecycle'), x, y, w, w < 500 ? 27 : 36);
      cy += 50;
      paragraph(
        t(
          '把下面的计时器放进 main.ts，运行 npm run dev:ts。signal 存秒数，computed 按需产生显示文字。onMount 在第一次提交后启动定时器，组件卸载时调用它返回的清理函数。',
          'Replace main.ts and run npm run dev:ts. A signal stores seconds and computed derives the label on demand. onMount starts the timer after the first commit. Unmounting calls its cleanup function.'
        )
      );
      cy = this.code(g, x, cy + 20, w, LESSON_SOURCE['timer.ts'], 'main.ts');
      heading(t('更新和订阅', 'Updates and subscriptions'));
      paragraph(
        t(
          '用 value 赋新值，或用 update 根据上一个值计算下一个值。对象和数组请创建新引用。只订阅本次实际读取的依赖。条件分支切换后，旧依赖会被移除。计算、渲染、绘制期间禁止写入状态。',
          'Assign to value or use update to derive the next value. Replace object and array references. Kinyo tracks actual reads and drops obsolete dependencies after a branch changes. Keep computations and render functions free of state writes.'
        )
      );
      heading(t('引用与清理', 'References and cleanup'));
      paragraph(
        t(
          'setup 中用 ref() 创建引用，传给原生节点的 ref。onMount 中可用 field.current?.focus()。卸载时引用清空，实例状态停止响应写入。onCleanup 注册的函数也会在首次提交前的创建失败时执行。模块级共享状态由创建者调用 dispose()。',
          'Create refs during setup and pass them to native nodes. Call field.current?.focus() in onMount. Unmount clears the ref and disables writes to owned state. onCleanup also runs when setup is discarded before commit. The creator disposes module-level state.'
        )
      );
      heading(t('验证更新', 'Verify an update'));
      paragraph(
        t(
          '连续写入的数据会合并。用 await app.flush() 等待排队的更新和绘制，再用 app.stats() 查看 renders、draws、layouts 的增量。flush 不等待显示器呈现。下方命令在 Kinyo 源码仓库中执行。',
          'Writes can coalesce. Await app.flush() before checking the change in renders, draws and layouts with app.stats(). This waits for queued work, not display presentation. Run these checks in the Kinyo source checkout.'
        )
      );
      cy = this.code(g, x, cy + 26, w, 'npm test --prefix packages/native\nnpm run bench:app', 'Terminal');
      heading(t('错误处理', 'Handling errors'));
      paragraph(
        t(
          '组件声明或布局失败时保留上一次已提交的树，外部状态不会自动回滚。绘制出错可能已经改写像素，应用会卸载并释放画布。用 try/catch 处理同步异常，通过 createApp 的 onError 观察异步错误。',
          'A failed render declaration or layout keeps the last committed tree. External state writes persist. Drawing failures can leave partial pixels, so the app unmounts and releases its canvas. Catch synchronous errors and provide onError to createApp for asynchronous failures.'
        )
      );
    }
    return cy + 18;
  }
}
