import { t, en } from './locale';
import * as ui from 'motmot-ui/layers';
import { ElementConfig, RenderNode } from 'motmot/core';

export const sections = {
  basic: t('基础', 'Basics'),
  layout: t('布局', 'Layout'),
  navigation: t('导航', 'Navigation'),
  forms: t('表单', 'Forms'),
  data: t('展示', 'Display'),
  feedback: t('反馈', 'Feedback'),
  media: t('媒体', 'Media'),
  canvas: t('Canvas 动效', 'Canvas Motion'),
};
export type Group = keyof typeof sections;
export const groups = Object.keys(sections) as Group[];
export const categories = [t('全部', 'All'), ...Object.values(sections)];
export const groupPath = (group: Group | '') => (group ? 'components/' + group : 'components');

function name(zh: string, english: string) {
  return { label: t(zh, english), names: [zh, english] };
}
const aliases: Partial<Record<keyof typeof ui, string>> = {
  Input: 'text input 文本框',
  AutoComplete: 'combobox 联想输入',
  InputOTP: 'otp 验证码',
  InputTag: 'tags input 标签框',
  ButtonGroup: '按钮组合',
  RadioGroup: '单选按钮',
  Collapse: 'accordion 手风琴',
  Dialog: 'modal 模态框 弹窗',
  Switch: 'toggle 切换',
  Spinner: 'spin loading 加载中',
  Drawer: 'sheet 侧边面板',
  Message: 'toast snackbar 消息提示',
  Carousel: 'slideshow 走马灯',
  Container: 'box 容器',
  Transfer: 'transfer list 穿梭',
  Stack: 'space 间距',
  Splitter: 'split pane 分栏',
  Badge: '徽章',
  Steps: 'stepper',
  Tag: 'chip',
  Dropdown: '下拉操作',
  Popconfirm: '确认框',
  Tree: 'tree view 树形控件',
  Segmented: 'segmented control 分段选择',
  Divider: '分隔线',
};
const normalize = (text: string) => text.toLowerCase().replace(/[\s_-]/g, '');
export function matches(d: Example, term: string) {
  const query = normalize(term);
  return (
    !query ||
    [d.key, ...d.names, ...(aliases[d.key] ?? '').split(' ')].some((word) => normalize(word).includes(query))
  );
}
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
  names: string[];
  group: Group;
  w: number;
  h: number;
  initial: any;
  props: Record<string, unknown>;
  event?: string;
  description: string;
  hint?: string;
};
// The category tabs define section order. Within each section, keep related
// controls together in the same order in both languages.
const examples: Record<Group, Omit<Example, 'group'>[]> = {
  basic: [
    {
      key: 'Button',
      ...name('按钮', 'Button'),
      w: 128,
      h: 42,
      initial: 0,
      props: { text: t('点击试用', 'Click me') },
      event: 'action',
      description: t(
        '使用 onClick 响应点击。底层图层 对应的属性是 action。',
        'Handle clicks with onClick. The layer API calls this prop action.'
      ),
    },
    {
      key: 'ButtonGroup',
      ...name('按钮组', 'Button group'),
      w: 276,
      h: 42,
      initial: null,
      props: { options: [t('撤销', 'Undo'), t('重做', 'Redo'), t('保存', 'Save')] },
      event: 'onAction',
      description: t(
        '每个按钮独立响应点击和键盘操作。可为某一项设置 disabled。',
        'Each button handles clicks and keyboard input independently. Disable individual options as needed.'
      ),
    },
    {
      key: 'Link',
      ...name('链接', 'Link'),
      w: 142,
      h: 34,
      initial: null,
      props: { text: t('访问 Kinyo 仓库 ↗', 'Kinyo on GitHub ↗'), href: 'https://github.com/yamiyang/motmot' },
      description: t('打开指定地址，支持 HTTP、HTTPS 和邮件。', 'Open an HTTP, HTTPS or email link.'),
    },
    {
      key: 'Typography',
      ...name('排版', 'Typography'),
      w: 244,
      h: 64,
      initial: null,
      props: {
        text: t(
          '江流天地外，山色有无中。\n王维 · 汉江临泛',
          'River beyond the horizon.\nMountains fading into mist.'
        ),
        font: '500 16pr system-ui',
        lineHeight: 28,
        maxLines: 2,
        align: 'center',
      },
      description: t(
        '由 motmot-text 计算中英文换行和省略位置。通过 maxLines 限制行数。',
        'Wrap and truncate paragraphs with motmot-text. Set maxLines to limit the number of lines.'
      ),
    },
    {
      key: 'Icon',
      ...name('图标', 'Icon'),
      w: 48,
      h: 48,
      initial: null,
      props: { name: 'compass', strokeWidth: 1.5 },
      description: t(
        '用名称选取内置图标，也可以传入 24 × 24 坐标系的 SVG 路径 path。',
        'Use a built-in name or supply an SVG path in a 24 × 24 view box.'
      ),
    },
  ],
  layout: [
    {
      key: 'Container',
      ...name('布局容器', 'Container'),
      w: 280,
      h: 80,
      initial: null,
      props: { padding: 16, maxWidth: 168 },
      description: t(
        '在容器里放入按钮。内容始终居中，窄屏时会缩到两侧留白以内。',
        'A nested button stays centered and shrinks to fit the padded container.'
      ),
    },
    {
      key: 'Stack',
      ...name('堆叠布局', 'Stack'),
      w: 276,
      h: 54,
      initial: null,
      props: { items: [t('侧栏', 'Aside'), t('正文', 'Content')], weights: [1, 2], gap: 8 },
      description: t(
        '按权重分配一行或一列。renderItem 收到每项的坐标与尺寸，可以在其中放入子组件。',
        'Divide a row or column by weight. Place children using the bounds passed to renderItem.'
      ),
    },
    {
      key: 'Grid',
      ...name('网格布局', 'Grid'),
      w: 276,
      h: 86,
      initial: null,
      props: { items: ['01', '02', '03', '04', '05', '06'], columns: 3, gap: 6 },
      description: t(
        '指定列数，按行排列等宽单元格。用 renderItem 为每个单元格放置组件。',
        'Choose the column count. Use renderItem to place a component in each equal-sized cell.'
      ),
    },
    {
      key: 'Divider',
      ...name('分割线', 'Divider'),
      w: 276,
      h: 32,
      initial: null,
      props: { text: t('更多内容', 'More') },
      description: t('在分割线上绘制居中的短标签。', 'Separate sections with a centered caption.'),
    },
    {
      key: 'Splitter',
      ...name('分割面板', 'Splitter'),
      w: 280,
      h: 84,
      initial: 38,
      props: { items: [t('图层', 'Layers'), t('画布', 'Canvas')], min: 20, max: 80 },
      description: t(
        '拖动分隔条或按左右方向键调整两栏比例。Home 和 End 可直接移到范围边界。',
        'Drag the divider or press the arrow keys to resize panes. Home and End jump to the limits.'
      ),
    },
  ],
  navigation: [
    {
      key: 'NavigationBar',
      ...name('导航栏', 'Navigation bar'),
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
      key: 'Menu',
      ...name('菜单', 'Menu'),
      w: 280,
      h: 42,
      initial: t('概览', 'Overview'),
      props: { options: [t('概览', 'Overview'), t('成员', 'Team'), t('设置', 'Settings')] },
      description: t(
        '点击菜单项切换栏目，方向键会跳过禁用项。',
        'Select a section. Arrow keys skip disabled items.'
      ),
    },
    {
      key: 'Dropdown',
      ...name('下拉菜单', 'Dropdown menu'),
      w: 148,
      h: 42,
      initial: null,
      props: { text: t('导出格式', 'Export as'), options: ['PNG', 'SVG', 'PDF'] },
      event: 'onSelect',
      description: t(
        '选择一项触发命令。与 Select 不同，下拉菜单本身不保存选中值。',
        'Choose an action. Unlike Select, this menu does not retain a selected value.'
      ),
    },
    {
      key: 'Breadcrumb',
      ...name('面包屑', 'Breadcrumb'),
      w: 278,
      h: 38,
      initial: 2,
      props: { items: [t('首页', 'Home'), t('文档', 'Docs'), t('指南', 'Guide')] },
      description: t('点击任意层级，返回相应索引。', 'Select a level to get its index.'),
    },
    {
      key: 'Tabs',
      ...name('标签页', 'Tabs'),
      w: 270,
      h: 44,
      initial: t('概览', 'Overview'),
      props: { options: [t('概览', 'Overview'), t('活动', 'Activity'), t('设置', 'Settings')] },
      description: t(
        '用 value 绑定当前标签对应的内容。',
        'Use value to connect the active tab to its content.'
      ),
    },
    {
      key: 'Segmented',
      ...name('分段控制器', 'Segments'),
      w: 258,
      h: 42,
      initial: t('月', 'Month'),
      props: { options: [t('日', 'Day'), t('周', 'Week'), t('月', 'Month')] },
      description: t('在一组视图模式间切换。', 'Switch between related views.'),
    },
    {
      key: 'Steps',
      ...name('步骤条', 'Steps'),
      w: 274,
      h: 58,
      initial: 1,
      props: { items: [t('创建', 'Create'), t('配置', 'Setup'), t('完成', 'Done')] },
      description: t(
        '选中某一步，展示当前进度。序号从 0 开始。',
        'Show progress using a zero-based step index.'
      ),
    },
    {
      key: 'Pagination',
      ...name('分页', 'Pagination'),
      w: 274,
      h: 37,
      initial: 2,
      props: { total: 12 },
      description: t(
        '上一页、下一页及相邻页码。total 是页数。',
        'Move between pages. Set total to the page count.'
      ),
    },
  ],
  forms: [
    {
      key: 'Input',
      ...name('输入框', 'Text field'),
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
      key: 'Textarea',
      ...name('多行文本', 'Text area'),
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
      key: 'InputNumber',
      ...name('数字步进器', 'Number input'),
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
      key: 'InputOTP',
      ...name('验证码输入', 'One-time code'),
      w: 276,
      h: 50,
      initial: '36',
      props: { length: 6 },
      description: t(
        '输入数字，或一次粘贴整段验证码。输入完整后可用 onComplete 接收结果。',
        'Type digits or paste the whole code. Use onComplete to receive a full code.'
      ),
    },
    {
      key: 'InputTag',
      ...name('标签输入', 'Tag input'),
      w: 276,
      h: 90,
      initial: ['Canvas', 'WebGL'],
      props: { placeholder: t('新标签', 'New tag'), maxTags: 5 },
      description: t(
        '回车或逗号添加标签，输入为空时按退格键移除末项。',
        'Press Enter or comma to add a tag. Backspace removes the last tag when the field is empty.'
      ),
    },
    {
      key: 'AutoComplete',
      ...name('自动补全', 'Autocomplete'),
      w: 276,
      h: 46,
      initial: '',
      props: {
        placeholder: t('输入城市名称', 'Find a city'),
        options: [
          t('杭州', 'Hangzhou'),
          t('苏州', 'Suzhou'),
          t('广州', 'Guangzhou'),
          t('桂林', 'Guilin'),
          t('成都', 'Chengdu'),
        ],
      },
      description: t(
        '输入文字筛选城市，用方向键定位并回车选择，也可以保留自己输入的内容。',
        'Filter cities, then choose with the arrow keys and Enter, or keep your own text.'
      ),
    },
    {
      key: 'Select',
      ...name('选择器', 'Select'),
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
      key: 'MultiSelect',
      ...name('多选框', 'Multi-select'),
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
      key: 'RadioGroup',
      ...name('单选组', 'Radio group'),
      w: 268,
      h: 38,
      initial: t('居中', 'Center'),
      props: { options: [t('居左', 'Left'), t('居中', 'Center'), t('居右', 'Right')] },
      description: t('从一组互斥选项里选择一个值。', 'Select exactly one option.'),
    },
    {
      key: 'Checkbox',
      ...name('复选框', 'Checkbox'),
      w: 24,
      h: 24,
      initial: true,
      props: {},
      description: t('选中和取消选中，状态由调用方控制。', 'Store the checked value in your application.'),
    },
    {
      key: 'Switch',
      ...name('开关', 'Switch'),
      w: 50,
      h: 28,
      initial: true,
      props: {},
      description: t('在开启和关闭之间切换。', 'Toggle a setting on or off.'),
    },
    {
      key: 'Slider',
      ...name('滑块', 'Slider'),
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
      key: 'Rate',
      ...name('评分', 'Rating'),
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
      key: 'ColorPicker',
      ...name('颜色选择器', 'Color picker'),
      w: 264,
      h: 36,
      initial: colors[0],
      props: { colors },
      description: t('从预设调色板中选择颜色。', 'Choose a color from a preset palette.'),
    },
    {
      key: 'DatePicker',
      ...name('日期选择器', 'Date picker'),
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
      key: 'TimePicker',
      ...name('时间选择器', 'Time picker'),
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
      key: 'Transfer',
      ...name('穿梭框', 'Transfer'),
      w: 284,
      h: 214,
      initial: [t('画布', 'Canvas'), t('图层', 'Layers')],
      props: {
        options: [
          t('画布', 'Canvas'),
          t('图层', 'Layers'),
          t('相机', 'Camera'),
          t('灯光', 'Lights'),
          t('材质', 'Material'),
          t('纹理', 'Texture'),
        ],
      },
      description: t(
        '勾选后点击中间箭头。方向键定位，空格勾选，回车移动。',
        'Check items and use the center arrows. Navigate with arrows, check with Space and move with Enter.'
      ),
    },
  ],
  data: [
    {
      key: 'Avatar',
      ...name('头像', 'Avatar'),
      w: 58,
      h: 58,
      initial: null,
      props: { text: 'MY' },
      description: t('显示一至两个字母或汉字。', 'Display initials or a short name.'),
    },
    {
      key: 'Badge',
      ...name('徽标', 'Badge'),
      w: 80,
      h: 29,
      initial: null,
      props: { text: t('运行中', 'Live') },
      description: t('用文字和颜色标记状态。', 'Pair a short status label with a color.'),
    },
    {
      key: 'Tag',
      ...name('可选标签', 'Tag'),
      w: 124,
      h: 34,
      initial: true,
      props: { text: 'Canvas 2D' },
      description: t('点击切换标签的选中状态。', 'Click to select or clear a tag.'),
    },
    {
      key: 'Card',
      ...name('卡片', 'Card'),
      w: 280,
      h: 96,
      initial: null,
      props: {
        title: t('漓江晨光', 'Morning on the Li River'),
        description: t('山水系列 · 桂林', 'Landscapes · Guilin'),
        extra: '01 / 06',
      },
      description: t(
        '组合标题、辅助信息和描述。使用默认插槽和 bodyBounds 放置自定义内容。',
        'Group a title, metadata and a description. Place custom content in the default slot using bodyBounds.'
      ),
    },
    {
      key: 'Descriptions',
      ...name('描述列表', 'Descriptions'),
      w: 280,
      h: 102,
      initial: null,
      props: {
        items: [
          { label: t('文件名', 'File'), value: 'guilin.png' },
          { label: t('尺寸', 'Size'), value: '1920 × 1080' },
          { label: t('色彩空间', 'Color space'), value: 'sRGB' },
        ],
      },
      description: t(
        '按行对齐属性名和值，适合展示对象详情。',
        'Align labels and values in rows to show object details.'
      ),
    },
    {
      key: 'Statistic',
      ...name('统计数值', 'Statistic'),
      w: 280,
      h: 90,
      initial: null,
      props: { title: t('本周访问量', 'Visits this week'), value: 12840, trend: 12.8 },
      description: t(
        '用数值、单位和变化幅度呈现指标。传入 precision 指定小数位。',
        'Show a value with units and a trend. Set precision to control decimal places.'
      ),
    },
    {
      key: 'Collapse',
      ...name('折叠面板', 'Disclosure'),
      w: 278,
      h: 70,
      initial: false,
      props: {
        title: t('什么是 Kinyo？', 'What is Kinyo?'),
        text: t('用于构建交互界面的 Canvas 组件框架。', 'A UI framework for Canvas 2D.'),
      },
      description: t('点击标题收起或展开内容。', 'Click the heading to reveal or hide the content.'),
    },
    {
      key: 'Popover',
      ...name('气泡卡片', 'Popover'),
      w: 146,
      h: 42,
      initial: null,
      props: {
        text: t('画布信息', 'Canvas info'),
        title: t('画布尺寸', 'Canvas size'),
        content: t('1920 × 1080 像素，宽高比 16:9。', '1920 × 1080 pixels at 16:9.'),
      },
      description: t(
        '点击打开补充说明，点击外部或按 Esc 关闭。',
        'Click for context. Click outside or press Escape to close.'
      ),
    },
    {
      key: 'Empty',
      ...name('空状态', 'Empty state'),
      w: 280,
      h: 100,
      initial: null,
      props: {
        title: t('没有匹配的图层', 'No matching layers'),
        description: t('试试其他关键词', 'Try another keyword'),
      },
      description: t(
        '结果为空时说明原因并给出操作建议。',
        'Explain an empty result and suggest a next step.'
      ),
    },
    {
      key: 'Tree',
      ...name('树形列表', 'Tree'),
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
      key: 'Timeline',
      ...name('时间线', 'Timeline'),
      w: 280,
      h: 102,
      initial: null,
      props: {
        items: [
          { label: t('建立项目', 'Project created'), time: '09:00', status: 'done' },
          { label: t('审核中', 'In review'), time: '10:30', status: 'active' },
          { label: t('发布', 'Publish'), status: 'pending' },
        ],
      },
      description: t(
        '按时间排列事件，标记已完成、进行中和待处理的节点。',
        'Show completed, active and pending events in order.'
      ),
    },
    {
      key: 'Calendar',
      ...name('日历', 'Calendar'),
      w: 280,
      h: 258,
      initial: '2026-05-18',
      props: {},
      description: t(
        '翻月浏览，按方向键定位日期，回车或点击后提交选择。',
        'Browse months and move with arrow keys. Press Enter or click to choose a date.'
      ),
    },
    {
      key: 'Carousel',
      ...name('轮播', 'Carousel'),
      w: 276,
      h: 110,
      initial: 0,
      props: {
        items: [
          t('桂林 · 漓江', 'Guilin · Li River'),
          t('杭州 · 西湖', 'Hangzhou · West Lake'),
          t('苏州 · 拙政园', 'Suzhou · Humble Administrator’s Garden'),
        ],
      },
      description: t(
        '用方向键、两侧箭头或圆点切换。用 renderItem 放入自己的内容。',
        'Use arrow keys, controls or dots to switch slides. Supply renderItem to place your own content.'
      ),
    },
  ],
  feedback: [
    {
      key: 'Alert',
      ...name('提示信息', 'Alert'),
      w: 268,
      h: 48,
      initial: null,
      props: { text: t('设置已保存', 'Settings saved'), type: 'success' },
      description: t(
        '支持信息、成功、警告和错误四种提示。',
        'Show info, success, warning or error messages.'
      ),
    },
    {
      key: 'Message',
      ...name('短消息', 'Message'),
      w: 148,
      h: 42,
      initial: null,
      props: { text: t('更改已保存', 'Changes saved'), type: 'success', duration: 2200 },
      description: t(
        '点击显示短消息。使用 Message.show 返回的 close() 提前关闭，或等待自动消失。',
        'Show a temporary message. Use the returned close() to dismiss it early.'
      ),
    },
    {
      key: 'Tooltip',
      ...name('文字提示', 'Tooltip'),
      w: 254,
      h: 76,
      initial: null,
      props: { text: t('查看提示', 'Show tip'), tip: t('可以使用 Tab 切换焦点', 'Press Tab to move focus') },
      description: t('鼠标悬停或获取焦点时显示补充信息。', 'Hover or focus to reveal an extra hint.'),
    },
    {
      key: 'Popconfirm',
      ...name('气泡确认', 'Popconfirm'),
      w: 148,
      h: 42,
      initial: null,
      props: { text: t('移除图层', 'Remove layer'), title: t('确认移除这个图层？', 'Remove this layer?') },
      event: 'onConfirm',
      description: t(
        '在操作位置确认或取消，按 Esc 可关闭。',
        'Confirm or cancel beside the trigger. Press Escape to dismiss.'
      ),
    },
    {
      key: 'Dialog',
      ...name('对话框', 'Dialog'),
      w: 148,
      h: 42,
      initial: null,
      props: {
        trigger: t('打开对话框', 'Open dialog'),
        title: t('保存更改', 'Save changes'),
        text: t('将当前设置保存为默认配置？', 'Use these settings as defaults?'),
      },
      event: 'onConfirm',
      description: t(
        '点击触发器打开对话框，回车确认或 Esc 取消。',
        'Press Enter to confirm or Escape to cancel.'
      ),
    },
    {
      key: 'Drawer',
      ...name('抽屉', 'Drawer'),
      w: 148,
      h: 42,
      initial: null,
      props: {
        trigger: t('查看详情', 'View details'),
        title: t('漓江晨光', 'Morning on the Li River'),
        text: t(
          '桂林 · 漓江\n\n这组画面由山峦、雾气与水面三个图层组成。调整任意一层，其他图层依然可以复用。',
          'Guilin · Li River\n\nMountains, mist and water live on separate layers. Change one layer and reuse the rest.'
        ),
        placement: 'right',
      },
      description: t(
        '从侧边查看详细内容。点击遮罩或按 Esc 关闭并返回原控件。',
        'Open the side panel. Dismiss it with Escape or the backdrop to return to the trigger.'
      ),
    },
    {
      key: 'Result',
      ...name('结果页', 'Result'),
      w: 280,
      h: 100,
      initial: null,
      props: {
        title: t('导出完成', 'Export complete'),
        description: t('已生成 6 张图片', '6 images created'),
        status: 'success',
      },
      description: t(
        '展示任务结果，支持成功、警告、失败和信息四种状态。',
        'Report an outcome with success, warning, error or info status.'
      ),
    },
    {
      key: 'Progress',
      ...name('进度条', 'Progress'),
      w: 254,
      h: 12,
      initial: 72,
      props: { max: 100 },
      description: t('以 value 和 max 计算进度比例。', 'Show the fraction of value over max.'),
    },
    {
      key: 'Spinner',
      ...name('加载指示器', 'Spinner'),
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
      key: 'Skeleton',
      ...name('骨架屏', 'Skeleton'),
      w: 240,
      h: 68,
      initial: null,
      props: { rows: 3 },
      description: t('在数据加载时显示多行占位。', 'Show placeholder lines while content loads.'),
    },
  ],
  media: [
    {
      key: 'Image',
      ...name('图片', 'Image'),
      w: 276,
      h: 120,
      initial: null,
      props: {
        src: 'media/peaks.webp',
        fit: 'cover',
        radius: 12,
        alt: t('漓江晨光', 'Morning on the Li River'),
      },
      description: t(
        '切换适配方式，观察同一张图片如何裁切或缩放。src 也可以传入 Canvas 或 ImageBitmap。',
        'Change how the image fits its frame. You can also pass a canvas or ImageBitmap as src.'
      ),
    },
    {
      key: 'Video',
      ...name('视频', 'Video'),
      w: 276,
      h: 120,
      initial: null,
      props: {
        src: 'media/river.webm',
        poster: 'media/river-poster.webp',
        muted: true,
        showMute: false,
        radius: 12,
        playbackRate: 1,
      },
      description: t(
        '点击画面播放或暂停，拖动进度条定位。也可以用空格控制播放，用左右方向键快进或后退。',
        'Click or press Space to play and pause. Drag the timeline or use the arrow keys to seek.'
      ),
    },
  ],
  canvas: [
    {
      key: 'WaveSlider',
      ...name('波形滑杆', 'Wave slider'),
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
      ...name('轨道旋钮', 'Orbit dial'),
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
      ...name('引力场', 'Field pad'),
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
      ...name('色相光谱', 'Spectrum picker'),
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
      ...name('液位球', 'Liquid gauge'),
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
      ...name('磁吸选项', 'Magnetic tabs'),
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
  ],
};

export const catalog = groups.map((group) => ({
  group,
  items: examples[group].map((item): Example => ({ ...item, group })),
}));
export const demos = catalog.flatMap(({ items }) => items);

function demo(key: Example['key']) {
  const item = demos.find((d) => d.key === key);
  if (!item) throw new Error('Missing demo for ' + key);
  return item;
}

// The home sampler and form tutorial should not depend on gallery positions.
export const homeDemos = (['Input', 'Select', 'Slider', 'Button', 'Switch', 'Checkbox'] as const).map(demo);
export const inputDemo = demo('Input');

export const ctor = (d: Example) => ui[d.key] as new (config: ElementConfig) => RenderNode<any>;
export type SnippetMode = 'tsx' | 'ts' | 'element';
export function snippet(d: Example, mode: SnippetMode = 'tsx', distribution: 'source' | 'npm' = 'source') {
  const source = sourceSnippet(d, mode);
  if (distribution === 'source') return source;
  return source
    .replace(/from 'motmot\/core'/g, "from '@kinyo/ui/core'")
    .replace(/from 'motmot-ui\/layers'/g, "from '@kinyo/ui/layers'")
    .replace(/from 'motmot-ui'/g, "from '@kinyo/ui/controls'")
    .replace(/from 'motmot'/g, "from '@kinyo/ui'");
}

function sourceSnippet(d: Example, mode: SnippetMode) {
  const { key, w, h, initial, props, event } = d;
  if (key === 'Message' && mode === 'element') {
    return [
      "import { Button, Message } from 'motmot-ui/layers';",
      '',
      "const canvas = document.querySelector('canvas')!;",
      'const button = new Button({ canvas, width: 148, height: 42 });',
      'button.init({',
      '  text: ' + JSON.stringify(t('显示消息', 'Show message')) + ',',
      '  action: () => Message.show(' + JSON.stringify(props) + '),',
      '});',
    ].join('\n');
  }
  // Keep copied examples runnable outside the website's media directory.
  const config = Object.entries(props).map(([k, v]) => {
    const asset = d.group === 'media' && (k === 'src' || k === 'poster');
    return '  ' + k + ': ' + JSON.stringify(asset ? 'https://yamiyang.github.io/motmot/' + v : v) + ',';
  });
  if (d.group === 'media') config.push("  crossOrigin: 'anonymous',");
  if (
    [
      'Input',
      'Textarea',
      'Select',
      'MultiSelect',
      'Slider',
      'Switch',
      'Button',
      'Checkbox',
      'InputNumber',
      'DatePicker',
      'TimePicker',
      'AutoComplete',
      'InputTag',
      'ButtonGroup',
    ].includes(key)
  )
    config.push("  theme: { appearance: 'web' },");
  if (key === 'Container' && mode === 'element')
    config.push(
      "  background: '#ebefff',",
      '  renderContent: ({x, y, width, height}) => {',
      "    const child = useRenderNode(Button, {key: 'action', width, height});",
      '    child({text: ' +
        JSON.stringify(t('居中按钮', 'Centered button')) +
        ', action: () => console.log("ok")}).paste({x, y});',
      '  },'
    );
  const current = mode === 'element' ? 'value' : 'model.value';
  if (key === 'NavigationBar')
    config.push('  expanded: ' + current + ' !== ' + JSON.stringify(initial) + ',');
  const controlled = initial !== null && !event && key !== 'Progress';
  if (
    en &&
    [
      'Select',
      'MultiSelect',
      'TimePicker',
      'DatePicker',
      'Dialog',
      'Calendar',
      'Drawer',
      'Transfer',
      'Image',
      'Video',
      'Popconfirm',
      'InputOTP',
      'InputTag',
      'Empty',
      'Result',
    ].includes(key)
  )
    config.push("  locale: 'en',");
  if (event) {
    const handler =
      event === 'onAction' || event === 'onSelect'
        ? '(value) => console.log(value)'
        : '() => console.log("ok")';
    const prop = key === 'Button' && mode !== 'element' ? 'onClick' : event;
    config.push('  ' + prop + ': ' + handler + ',');
  }
  if (initial !== null && !event)
    config.unshift(
      '  ' +
        (key === 'Collapse' ? 'open' : 'value') +
        ': ' +
        (controlled ? current : JSON.stringify(initial)) +
        ','
    );
  if (controlled) config.push('  onChange: update,');
  const valueType =
    key === 'FieldPad' ? '{ x: number; y: number }' : Array.isArray(initial) ? 'string[]' : typeof initial;
  const imports =
    key === 'Container'
      ? ["import { useRenderNode } from 'motmot/core';", "import { Button, Container } from 'motmot-ui/layers';"]
      : ['import { ' + key + " } from 'motmot-ui/layers';"];
  if (mode !== 'element') {
    const jsx = mode === 'tsx';
    const names: Partial<Record<Example['key'], string>> = {
      Checkbox: 'CheckboxMark',
      RadioGroup: 'RadioButtons',
      Collapse: 'Disclosure',
      Grid: 'ItemGrid',
      Dialog: 'ConfirmDialog',
      Message: 'Button',
    };
    const name = names[key] ?? key;
    const lines =
      key === 'Message'
        ? [
            '  text: ' + JSON.stringify(t('显示消息', 'Show message')) + ',',
            '  onClick: () => Message.show(' + JSON.stringify(props) + '),',
          ]
        : config;
    const size = 'width: ' + w + ', height: ' + h;
    let render = jsx
      ? [
          '    <' + name + ' width={' + w + '} height={' + h + '}',
          ...lines.map((line) => {
            const colon = line.indexOf(': ');
            return '      ' + line.slice(0, colon) + '={' + line.slice(colon + 2, -1) + '}';
          }),
          '    />',
        ]
      : ['    ' + name + '({', '      ' + size + ',', ...lines.map((line) => '    ' + line), '    })'];
    if (key === 'Container') {
      const caption = JSON.stringify(t('居中按钮', 'Centered button'));
      render = jsx
        ? [
            '    <Container width={' + w + '} height={' + h + '} padding={16}',
            '      contentWidth={168} backgroundColor="#ebefff">',
            '      <Button flex={1} onClick={() => console.log("ok")}>{' + caption + '}</Button>',
            '    </Container>',
          ]
        : [
            '    Container({ ' + size + ', padding: 16,',
            '      contentWidth: 168, backgroundColor: "#ebefff",',
            '      children: Button({ flex: 1, text: ' + caption + ', onClick: () => console.log("ok") })',
            '    })',
          ];
    }
    const extra = key === 'Message' ? ', Message' : key === 'Container' ? ', Button' : '';
    return [
      'import { component, createApp, ' + name + extra + " } from 'motmot';",
      '',
      'const App = component(' + (controlled ? '({ signal })' : '()') + ' => {',
      ...(controlled
        ? [
            '  const model = signal<' + valueType + '>(' + JSON.stringify(initial) + ');',
            '  const update = (next: ' + valueType + ') => { model.value = next; };',
          ]
        : []),
      '  return () => (',
      ...render,
      '  );',
      '});',
      '',
      "const canvas = document.querySelector('canvas')!;",
      'const app = createApp(canvas, { ' + size + ' });',
      jsx ? 'app.render(<App />);' : 'app.render(App());',
    ].join('\n');
  }
  return [
    ...imports,
    '',
    "const canvas = document.querySelector('canvas')!;",
    'const field = new ' + key + '({ canvas, width: ' + w + ', height: ' + h + ' });',
    '',
    ...(controlled ? ['function update(value: ' + valueType + ') {'] : []),
    ...['field.init({', ...config, '});'].map((line) => (controlled ? '  ' : '') + line),
    ...(controlled ? ['}', 'update(' + JSON.stringify(initial) + ');'] : []),
  ].join('\n');
}
