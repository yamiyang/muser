import { t } from './locale';

export const quickstart = {
  title: t('做一个收藏按钮', 'Build a save button'),
  intro: t('点一下收藏，按钮会变蓝，再点一次就会取消。这个按钮画在 Canvas 上，你可以下载正在运行的代码。', 'Press Save, then press it again to undo. This button runs on Canvas. Download the same component to try it locally.'),
  starter: t('下载入门项目', 'Download starter'),
  skill: t('单独下载 Skill', 'Download Skill'),
  runTitle: t('01   在本地运行', '01   Run locally'),
  runIntro: t('解压入门项目，在 kinyo-starter 目录中运行下面两行。推荐 Node.js 22 和 npm 10。项目内含 Kinyo 预览包和 AI Skill。', 'Unzip the starter and run these commands in kinyo-starter with Node.js 22 and npm 10. The preview packages and AI Skill are included.'),
  runInstructions: t('打开 http://127.0.0.1:8000/，点击按钮，或从页面起点按两次 Tab，先进入画布再聚焦按钮，然后按空格。按钮的文字和颜色应当一起变化。', 'Open http://127.0.0.1:8000/. Click or start at the top of the page and press Tab twice (canvas, then button) followed by Space. The label and color should change together.'),
  stateTitle: t('02   让状态决定外观', '02   State and style'),
  stateIntro: t('component 的外层函数在每个实例创建时运行一次。signal 保存收藏状态。点击触发 toggle，内层函数重新读取 marked.value，选出新的文字和颜色。', 'Each instance runs setup once. A signal holds its saved state. Clicking calls toggle. The inner function reads marked.value again to choose the label and colors.'),
  tryColors: t('试着把 bg-blue-600 改成 bg-green-600，保存并刷新。只有已收藏时才会变绿。className 接收样式字符串，style() 把固定的文字样式转成对象，两者都由 Kinyo 提供。', 'Change bg-blue-600 to bg-green-600 and reload. Only the saved button turns green. Use className for utility strings and style() for a fixed style object. Both come from Kinyo.'),
  spacing: t('读懂尺寸只需记住一档是 4 个逻辑像素。h-14 把按钮高度设为 56，py-4 在上下各留 16，剩下的 24 刚好容纳 text-base/6 的一行字。把 rounded-xl 换成 rounded-full，就能得到胶囊按钮。', 'Each spacing step is 4 logical pixels. The button is 56 high (h-14). Padding of 16 on each side vertically (py-4) leaves exactly 24 for one line of text (text-base/6). Replace rounded-xl with rounded-full to make a pill.'),
  mountTitle: t('03   挂到画布上', '03   Mount the button'),
  mountIntro: t('createApp() 自动创建全屏画布。render 挂载组件，unmount() 移除画布并释放资源。起步项目已配置 jsxImportSource 为 @kinyo/ui，无需安装 React。', 'createApp() mounts a fullscreen canvas. render mounts the component and unmount() removes the canvas and releases resources. The starter uses @kinyo/ui as jsxImportSource. No React dependency is needed.'),
  build: t('按 Ctrl+C 停止服务。运行 npm run check 检查类型，再用 npm run build:first 生成 app.js。将它和 index.html 放在一起即可部署。', 'Stop the server with Ctrl+C. Run npm run check to verify types and npm run build:first to generate app.js. Deploy it alongside index.html.'),
  aiTitle: t('04   让 AI 接手', '04   Work with AI'),
  aiIntro: t('用 Codex 打开起步项目就能使用内置 Skill。已有项目可以把单独下载的 kinyo 文件夹解压到项目的 .agents/skills/ 下。打开新会话，试试这条指令。', 'Open the starter in Codex to use its bundled skill. For an existing project, extract the standalone kinyo folder into .agents/skills/ at the project root. Try this prompt in a new session.'),
  prompt: t('$kinyo 在 first.tsx 中并排放两个收藏按钮，调整画布宽度。验证点击左边时右边不变，再用键盘测试右边。', '$kinyo Place two save buttons side by side in first.tsx and resize the canvas. Verify that clicking the left button leaves the right one unchanged. Test the right button with the keyboard.'),
  next: t('继续学习组件与布局', 'Explore components'),
};
