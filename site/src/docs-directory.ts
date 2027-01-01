import { t } from './locale';

export const docsDirectory = [
  { title: t('原生开发', 'Native development'), entries: [
    { path: 'start', label: t('互动教程', 'Tutorial') },
    { path: 'setup', label: t("入门配置", "Project setup") },
    { path: 'quickstart', label: t('第一个组件', 'First component') },
    { path: 'component', label: t('组件与布局', 'Components') },
    { path: 'state', label: t("响应式状态", "Reactive state") },
    { path: 'styles', label: t("布局和样式", "Layout and styles") },
    { path: 'events', label: t("事件与焦点", "Events and focus") },
    { path: 'painter', label: t('自定义画笔', 'Painters') },
    { path: 'layers', label: t("独立图层", "Custom layers") },
    { path: 'frames', label: t('首屏缓存', 'First-frame cache') },
    { path: 'lifecycle', label: t('状态与生命周期', 'State & lifecycle') },
    { path: 'ecosystem', label: t('安装生态包', 'Install packages') },
    { path: 'skill', label: t("与 AI 协作", "Work with AI") },
    { path: 'migration', label: t("迁移指南", "Migration") },
  ] },
  { title: t('应用实践', 'Working with UI'), entries: [
    { path: 'form', label: t('表单交互', 'Forms') },
    { path: 'text', label: t('文字排版', 'Typography') },
    { path: 'table', label: t('虚拟表格', 'Virtual grid') },
    { path: 'semantics', label: t('语义与操作', 'Semantics') },
  ] },
  { title: t('内核与扩展', 'Core & integrations'), entries: [
    { path: 'blocks', label: t('积木缓存实验', 'Block caching') },
    { path: 'compose', label: t('组件嵌套', 'Compose components') },
    { path: 'motion', label: t('组件动画', 'Animate components') },
    { path: 'worker', label: t('离屏渲染', 'Workers') },
    { path: 'react', label: t('接入 React', 'React') },
    { path: 'tests', label: t('测试', 'Testing') },
    { path: 'changes', label: t('版本说明', 'Release notes') },
  ] },
];
