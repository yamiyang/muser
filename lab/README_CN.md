# 库存示例

[English](README.md) · [在线表格](https://yamiyang.github.io/motmot/?lang=zh#/examples/table) · [验收源码](verify.mjs)

完成[工作区安装](../README_CN.md)后，在核心目录执行 `npm test --prefix lab`。打开 `lab/index.html`，可按 SKU 搜索、切换仓库、筛选低库存、排序、勾选和导出 CSV。导出优先使用勾选行，没有勾选时导出当前筛选结果。切换数据规模会清空勾选。

库存示例采用中文界面，结合原生搜索和滚动控件与 Motmot 表头、行和自定义单元格。双语全画布示例见[官网](../site/README_CN.md)。

![库存界面](preview.png)

视口高 400 像素、行高 50 像素，对齐时显示 8 行，上下各有部分行时最多 9 行。浏览器测试统计格式化次数和存活的单元格实例。它不测量帧率。筛选和排序仍在主线程处理。
