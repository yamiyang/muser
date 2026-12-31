# Inventory lab

[简体中文](README_CN.md) · [Table demo](https://yamiyang.github.io/motmot/?lang=en#/examples/table) · [Test source](verify.mjs)

After [workspace setup](../README.md), run `npm test --prefix lab` from the core directory. Open `lab/index.html` to search by SKU, change warehouses, filter low stock, sort, select rows and export CSV. Export uses selected rows when present and the filtered dataset otherwise. Changing dataset size clears the selection.

The inventory demo combines native search and scroll controls with Motmot headers, rows and custom cells. Its labels are in Chinese. The [website](../site) demonstrates bilingual all-canvas controls.

![Inventory demo](preview.png)

At a row height of 50 px, a 400 px viewport shows eight complete rows or up to nine partial rows. The browser tests count formatting calls and live custom cells. These checks do not measure frame rate. Filtering and sorting still run on the main thread.
