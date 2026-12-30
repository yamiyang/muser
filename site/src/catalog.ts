import { t, en } from './locale';
import * as ui from 'muser-ui';
import { ElementConfig, Element } from 'muser';

export const categories = [
  t('全部', 'All'),
  t('表单', 'Forms'),
  t('基础', 'Basics'),
  t('导航', 'Navigation'),
  t('展示', 'Display'),
  t('反馈', 'Feedback'),
  t('Canvas 动效', 'Canvas Motion'),
  t('媒体', 'Media'),
];
export const colors = ['#f35b21', '#f0a424', '#1c976d', '#3682ed', '#7950db', '#de5181'];
export const choices = [
  t('产品设计', 'Design'),
  t('前端开发', 'Engineering'),
  t('数据分析', 'Analytics'),
  t('内容运营', 'Content'),
  t('其他', 'Other'),
];
export type Example = {
  key: keyof typeof ui;
  label: string;
  group: number;
  w: number;
  h: number;
  initial: any;
  props: Record<string, unknown>;
  event?: string;
  description: string;
  hint?: string;
};
export const demos: Example[] = [
  {
    key: 'Input',
    label: t('输入框', 'Text field'),
    group: 1,
    w: 284,
    h: 44,
    initial: '',
    props: { placeholder: t('请输入你的名字', 'Enter your name') },
    description: t(
      '单行编辑，支持光标定位、选区、剪贴板和中文输入。',
      'Place the caret, select text, paste and use an IME.'
    ),
  },
  {
    key: 'Select',
    label: t('选择器', 'Select'),
    group: 1,
    w: 284,
    h: 44,
    initial: '',
    props: { options: choices, placeholder: t('选择你的工作方向', 'Choose your role') },
    description: t(
      '点击打开菜单，使用方向键选择，回车确认。',
      'Open the list, use the arrow keys and press Enter.'
    ),
  },
  {
    key: 'Slider',
    label: t('滑块', 'Slider'),
    group: 1,
    w: 266,
    h: 36,
    initial: 64,
    props: { min: 0, max: 100, step: 1 },
    description: t(
      '拖动圆点调整数值，支持方向键和 Home、End。',
      'Drag the thumb or use the arrows, Home and End.'
    ),
  },
  {
    key: 'Button',
    label: t('按钮', 'Button'),
    group: 2,
    w: 128,
    h: 42,
    initial: 0,
    props: { text: t('点击试用', 'Click me') },
    event: 'action',
    description: t(
      '使用 action 响应点击，可设置 outline 外观。',
      'Handle clicks with action. Try the outline variant.'
    ),
  },
  {
    key: 'Switch',
    label: t('开关', 'Switch'),
    group: 1,
    w: 50,
    h: 28,
    initial: true,
    props: {},
    description: t('在开启和关闭之间切换。', 'Toggle a setting on or off.'),
  },
  {
    key: 'Checkbox',
    label: t('复选框', 'Checkbox'),
    group: 1,
    w: 24,
    h: 24,
    initial: true,
    props: {},
    description: t('选中和取消选中，状态由调用方控制。', 'Store the checked value in your application.'),
  },
  {
    key: 'WaveSlider',
    label: t('波形滑杆', 'Wave slider'),
    group: 6,
    w: 295,
    h: 96,
    initial: 62,
    props: {},
    hint: t('左右拖动，定位波形', 'Drag to scrub'),
    description: t(
      '横向拖动定位进度。传入 samples 可显示自己的振幅数据。',
      'Scrub the waveform. Supply normalized amplitudes in samples to draw your own data.'
    ),
  },
  {
    key: 'OrbitDial',
    label: t('轨道旋钮', 'Orbit dial'),
    group: 6,
    w: 152,
    h: 120,
    initial: 72,
    props: { min: 0, max: 100 },
    hint: t('沿圆弧旋转', 'Drag around the dial'),
    description: t(
      '沿刻度旋转，或用方向键逐级微调数值。',
      'Drag around the arc or use arrow keys for fine adjustments.'
    ),
  },
  {
    key: 'FieldPad',
    label: t('引力场', 'Field pad'),
    group: 6,
    w: 290,
    h: 114,
    initial: { x: 0.39, y: 0.46 },
    props: {},
    hint: t('拖动网格，同时调节两个值', 'Drag in two dimensions'),
    description: t(
      '横纵坐标从 0 到 1，左上角为原点。按住 Shift 配合方向键快速移动。',
      'Move in two dimensions from 0 to 1. Hold Shift with an arrow key for larger steps.'
    ),
  },
  {
    key: 'SpectrumPicker',
    label: t('色相光谱', 'Spectrum picker'),
    group: 6,
    w: 290,
    h: 92,
    initial: 221,
    props: {},
    hint: t('滑动选择色相', 'Slide to choose a hue'),
    description: t(
      '横向拖动选择 0 到 360 度的色相。',
      'Drag horizontally to choose a hue from 0 to 360 degrees.'
    ),
  },
  {
    key: 'LiquidGauge',
    label: t('液位球', 'Liquid gauge'),
    group: 6,
    w: 142,
    h: 120,
    initial: 68,
    props: {},
    hint: t('上下拖动，改变液位', 'Drag up or down'),
    description: t(
      '竖向拖动调节液位，波浪会随动作平息。',
      'Drag vertically to set the level and watch the waves settle.'
    ),
  },
  {
    key: 'MagneticTabs',
    label: t('磁吸选项', 'Magnetic tabs'),
    group: 6,
    w: 288,
    h: 48,
    initial: t('柔和', 'Soft'),
    props: { options: [t('柔和', 'Soft'), t('平衡', 'Even'), t('强烈', 'Bold')] },
    hint: t('点击选项，试试快速来回切换', 'Switch between options'),
    description: t(
      '点击或按方向键切换选项。选中背景会跟随手势拉伸。',
      'Click or use arrow keys. The highlight stretches as it moves between options.'
    ),
  },
  {
    key: 'Textarea',
    label: t('多行文本', 'Text area'),
    group: 1,
    w: 284,
    h: 82,
    initial: '',
    props: { placeholder: t('写下你的想法…', 'Write a note…'), maxLength: 200 },
    description: t(
      '输入多行文字，按回车换行，文本按可用宽度折行。',
      'Press Enter for a new line. Long lines wrap automatically.'
    ),
  },
  {
    key: 'MultiSelect',
    label: t('多选框', 'Multi-select'),
    group: 1,
    w: 284,
    h: 44,
    initial: [t('产品设计', 'Design')],
    props: { options: choices },
    description: t(
      '点击多个选项，按 Esc 或点击菜单外关闭。',
      'Pick several options. Press Escape to close the list.'
    ),
  },
  {
    key: 'InputNumber',
    label: t('数字步进器', 'Number input'),
    group: 1,
    w: 186,
    h: 42,
    initial: 3,
    props: { min: 0, max: 20 },
    description: t(
      '使用加减按钮或方向键在指定范围内步进。',
      'Use the buttons or arrow keys to step through a range.'
    ),
  },
  {
    key: 'DatePicker',
    label: t('日期选择器', 'Date picker'),
    group: 1,
    w: 256,
    h: 44,
    initial: '',
    props: {},
    description: t(
      '使用月历选择日期，返回 YYYY-MM-DD 格式的字符串。',
      'Pick a date to receive a YYYY-MM-DD string.'
    ),
  },
  {
    key: 'RadioGroup',
    label: t('单选组', 'Radio group'),
    group: 1,
    w: 268,
    h: 38,
    initial: t('居中', 'Center'),
    props: { options: [t('居左', 'Left'), t('居中', 'Center'), t('居右', 'Right')] },
    description: t('从一组互斥选项里选择一个值。', 'Select exactly one option.'),
  },
  {
    key: 'ColorPicker',
    label: t('颜色选择器', 'Color picker'),
    group: 1,
    w: 264,
    h: 36,
    initial: colors[0],
    props: { colors },
    description: t('从预设调色板中选择颜色。', 'Choose a color from a preset palette.'),
  },
  {
    key: 'Rate',
    label: t('评分', 'Rating'),
    group: 1,
    w: 183,
    h: 37,
    initial: 4,
    props: { max: 5 },
    description: t(
      '通过点击星形或使用方向键选择评分。',
      'Click a star or change the rating with the arrow keys.'
    ),
  },
  {
    key: 'Segmented',
    label: t('分段控制器', 'Segments'),
    group: 3,
    w: 258,
    h: 42,
    initial: t('月', 'Month'),
    props: { options: [t('日', 'Day'), t('周', 'Week'), t('月', 'Month')] },
    description: t('在一组视图模式间切换。', 'Switch between related views.'),
  },
  {
    key: 'Tabs',
    label: t('标签页', 'Tabs'),
    group: 3,
    w: 270,
    h: 44,
    initial: t('概览', 'Overview'),
    props: { options: [t('概览', 'Overview'), t('活动', 'Activity'), t('设置', 'Settings')] },
    description: t('用 value 绑定当前标签对应的内容。', 'Use value to connect the active tab to its content.'),
  },
  {
    key: 'Steps',
    label: t('步骤条', 'Steps'),
    group: 3,
    w: 274,
    h: 58,
    initial: 1,
    props: { items: [t('创建', 'Create'), t('配置', 'Setup'), t('完成', 'Done')] },
    description: t('选中某一步，展示当前进度。序号从 0 开始。', 'Show progress using a zero-based step index.'),
  },
  {
    key: 'Pagination',
    label: t('分页', 'Pagination'),
    group: 3,
    w: 274,
    h: 37,
    initial: 2,
    props: { total: 12 },
    description: t(
      '上一页、下一页及相邻页码。total 是页数。',
      'Move between pages. Set total to the page count.'
    ),
  },
  {
    key: 'Breadcrumb',
    label: t('面包屑', 'Breadcrumb'),
    group: 3,
    w: 278,
    h: 38,
    initial: 2,
    props: { items: [t('首页', 'Home'), t('文档', 'Docs'), t('指南', 'Guide')] },
    description: t('点击任意层级，返回相应索引。', 'Select a level to get its index.'),
  },
  {
    key: 'Link',
    label: t('链接', 'Link'),
    group: 2,
    w: 142,
    h: 34,
    initial: null,
    props: { text: t('访问 Muser 仓库 ↗', 'Muser on GitHub ↗'), href: 'https://github.com/yamiyang/muser' },
    description: t('打开指定地址，支持 HTTP、HTTPS 和邮件。', 'Open an HTTP, HTTPS or email link.'),
  },
  {
    key: 'Divider',
    label: t('分割线', 'Divider'),
    group: 2,
    w: 276,
    h: 32,
    initial: null,
    props: { text: t('更多内容', 'More') },
    description: t('在分割线上绘制居中的短标签。', 'Separate sections with a centered caption.'),
  },
  {
    key: 'Badge',
    label: t('徽标', 'Badge'),
    group: 4,
    w: 80,
    h: 29,
    initial: null,
    props: { text: t('运行中', 'Live') },
    description: t('用文字和颜色标记状态。', 'Pair a short status label with a color.'),
  },
  {
    key: 'Avatar',
    label: t('头像', 'Avatar'),
    group: 4,
    w: 58,
    h: 58,
    initial: null,
    props: { text: 'MY' },
    description: t('显示一至两个字母或汉字。', 'Display initials or a short name.'),
  },
  {
    key: 'Progress',
    label: t('进度条', 'Progress'),
    group: 4,
    w: 254,
    h: 12,
    initial: 72,
    props: { max: 100 },
    description: t('以 value 和 max 计算进度比例。', 'Show the fraction of value over max.'),
  },
  {
    key: 'Collapse',
    label: t('折叠面板', 'Disclosure'),
    group: 4,
    w: 278,
    h: 70,
    initial: false,
    props: {
      title: t('什么是 Muser？', 'What is Muser?'),
      text: t('用于构建交互界面的 Canvas 组件框架。', 'A UI framework for Canvas 2D.'),
    },
    description: t('点击标题收起或展开内容。', 'Click the heading to reveal or hide the content.'),
  },
  {
    key: 'Alert',
    label: t('提示信息', 'Alert'),
    group: 5,
    w: 268,
    h: 48,
    initial: null,
    props: { text: t('设置已保存', 'Settings saved'), type: 'success' },
    description: t('支持信息、成功、警告和错误四种提示。', 'Show info, success, warning or error messages.'),
  },
  {
    key: 'Skeleton',
    label: t('骨架屏', 'Skeleton'),
    group: 5,
    w: 240,
    h: 68,
    initial: null,
    props: { rows: 3 },
    description: t('在数据加载时显示多行占位。', 'Show placeholder lines while content loads.'),
  },
  {
    key: 'Dialog',
    label: t('对话框', 'Dialog'),
    group: 5,
    w: 148,
    h: 42,
    initial: null,
    props: {
      trigger: t('打开对话框', 'Open dialog'),
      title: t('保存更改', 'Save changes'),
      text: t('将当前设置保存为默认配置？', 'Use these settings as defaults?'),
    },
    event: 'onConfirm',
    description: t('点击触发器打开对话框，回车确认或 Esc 取消。', 'Press Enter to confirm or Escape to cancel.'),
  },
  {
    key: 'TimePicker',
    label: t('时间选择器', 'Time picker'),
    group: 1,
    w: 246,
    h: 44,
    initial: '09:30',
    props: { minuteStep: 15 },
    description: t(
      '按分钟间隔选择时刻，滚动菜单查看一天中的选项。',
      'Scroll through the day in fixed minute intervals.'
    ),
  },
  {
    key: 'Tag',
    label: t('可选标签', 'Tag'),
    group: 4,
    w: 124,
    h: 34,
    initial: true,
    props: { text: 'Canvas 2D' },
    description: t('点击切换标签的选中状态。', 'Click to select or clear a tag.'),
  },
  {
    key: 'Tooltip',
    label: t('文字提示', 'Tooltip'),
    group: 5,
    w: 254,
    h: 76,
    initial: null,
    props: { text: t('查看提示', 'Show tip'), tip: t('可以使用 Tab 切换焦点', 'Press Tab to move focus') },
    description: t('鼠标悬停或获取焦点时显示补充信息。', 'Hover or focus to reveal an extra hint.'),
  },
  {
    key: 'Spinner',
    label: t('加载指示器', 'Spinner'),
    group: 5,
    w: 44,
    h: 44,
    initial: null,
    props: {},
    description: t(
      '循环绘制等待状态。遵循系统减少动态效果偏好。',
      'Show activity and respect reduced motion preferences.'
    ),
  },
  {
    key: 'Tree',
    label: t('树形列表', 'Tree'),
    group: 4,
    w: 209,
    h: 81,
    initial: 'input',
    props: {
      items: [
        {
          id: 'form',
          label: t('表单组件', 'Form controls'),
          children: [
            { id: 'input', label: t('输入框', 'Text field') },
            { id: 'select', label: t('选择器', 'Select') },
          ],
        },
      ],
    },
    description: t(
      '点击父节点展开或收起，选择叶节点返回对应 ID。',
      'Expand a branch and select a leaf to get its ID.'
    ),
  },
  {
    key: 'NavigationBar',
    label: t('导航栏', 'Navigation bar'),
    group: 3,
    w: 300,
    h: 68,
    initial: t('首页', 'Home'),
    props: { options: en ? ['Home', 'Docs', 'Demos'] : ['首页', '文档', '示例'], itemWidths: [68, 65, 74] },
    description: t(
      '选择「文档」或「示例」展开导航栏，点「首页」收回胶囊。官网用滚动位置控制 expanded，选中项由 value 控制。',
      'Choose Docs or Demos to expand the bar. Choose Home to restore the capsule. The site sets expanded on scroll and value on navigation.'
    ),
  },
  {
    key: 'Image',
    label: t('图片', 'Image'),
    group: 7,
    w: 276,
    h: 120,
    initial: null,
    props: { src: 'media/peaks.webp', fit: 'cover', radius: 12, alt: t('漓江晨光', 'Morning on the Li River') },
    description: t(
      '切换适配方式，观察同一张图片如何裁切或缩放。src 也可以传入 Canvas 或 ImageBitmap。',
      'Change how the image fits its frame. You can also pass a canvas or ImageBitmap as src.'
    ),
  },
  {
    key: 'Video',
    label: t('视频', 'Video'),
    group: 7,
    w: 276,
    h: 120,
    initial: null,
    props: { src: 'media/river.webm', poster: 'media/river-poster.webp', muted: true, showMute: false, radius: 12, playbackRate: 1 },
    description: t(
      '点击画面播放或暂停，拖动进度条定位。也可以用空格控制播放，用左右方向键快进或后退。',
      'Click or press Space to play and pause. Drag the timeline or use the arrow keys to seek.'
    ),
  },
];
export const ctor = (d: Example) => ui[d.key] as new (config: ElementConfig) => Element<any>;
export function snippet(d: Example) {
  const { key, w, h, initial, props, event } = d;
  // Keep copied examples runnable outside the website's media directory.
  const config = Object.entries(props).map(([k, v]) => {
    const asset = d.group === 7 && (k === 'src' || k === 'poster');
    return '  ' + k + ': ' + JSON.stringify(asset ? 'https://yamiyang.github.io/muser/' + v : v) + ',';
  });
  if (d.group === 7) config.push("  crossOrigin: 'anonymous',");
  if (
    [
      'Input', 'Textarea', 'Select', 'MultiSelect', 'Slider', 'Switch',
      'Button', 'Checkbox', 'InputNumber', 'DatePicker', 'TimePicker',
    ].includes(key)
  )
    config.push("  theme: { appearance: 'web' },");
  if (key === 'NavigationBar') config.push('  expanded: value !== ' + JSON.stringify(initial) + ',');
  const controlled = initial !== null && !event && key !== 'Progress';
  if (en && ['Select', 'MultiSelect', 'TimePicker', 'DatePicker', 'Dialog', 'Image', 'Video'].includes(key))
    config.push("  locale: 'en',");
  if (event) config.push('  ' + event + ': () => console.log("ok"),');
  if (initial !== null && !event)
    config.unshift(
      '  ' +
        (key === 'Collapse' ? 'open' : 'value') +
        ': ' +
        (controlled ? 'value' : JSON.stringify(initial)) +
        ','
    );
  if (controlled) config.push('  onChange: update,');
  return [
    'import { ' + key + " } from 'muser-ui';",
    '',
    "const canvas = document.querySelector('canvas')!;",
    'const field = new ' + key + '({ canvas, width: ' + w + ', height: ' + h + ' });',
    '',
    ...(controlled
      ? [
          'function update(value: ' +
            (key === 'FieldPad'
              ? '{ x: number; y: number }'
              : Array.isArray(initial)
              ? 'string[]'
              : typeof initial) +
            ') {',
        ]
      : []),
    ...['field.init({', ...config, '});'].map((line) => (controlled ? '  ' : '') + line),
    ...(controlled ? ['}', 'update(' + JSON.stringify(initial) + ');'] : []),
  ].join('\n');
}
