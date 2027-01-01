import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const [, , input, output, pictures] = process.argv;
if (!input || !output || !pictures)
  throw Error('Usage: node bench/ui/report.mjs results.json report.html pictures');
const d = JSON.parse(await readFile(input, 'utf8'));
if (!d.complete || !d.trials[0].clean.all) throw Error('A complete timing run is required');
const names = { motmot: 'Kinyo', prior: 'Kinyo 优化前', dom: 'React DOM', uikit: 'R3F + UIKit' };
const colors = { motmot: '#1640e6', prior: '#808da6', dom: '#a04915', uikit: '#087971' };
const phases = { mount: '首个完整画面', partial: '更新 10%', all: '全量更新' };
const data = {};
for (const [size, values] of Object.entries(d.summary)) {
  data[size] = {};
  for (const phase of Object.keys(phases)) {
    const series = (data[size][phase] = []);
    for (const key of Object.keys(names)) {
      if (!values[key]) continue;
      const stats = values[key][phase];
      const times = d.trials
        .filter((t) => t.size === Number(size) && t.mode === key)
        .map((t) => t.captured.find((c) => c.phase === phase).visible);
      const bytes = await readFile(join(pictures, key + '-' + size + '-' + phase + '.png'));
      series.push({
        name: names[key],
        color: colors[key],
        image: 'data:image/png;base64,' + bytes.toString('base64'),
        times,
        stats,
      });
    }
  }
}
function render(data, phases) {
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toFixed(2);
  for (const [phase, title] of Object.entries(phases)) $('phase').add(new Option(title, phase));
  function paint() {
    const size = $('size').value,
      phase = $('phase').value;
    const series = data[size][phase];
    const max = Math.max(...series.flatMap((s) => s.times)) * 1.1;
    const n = series[0].times.length,
      X = (i) => (n === 1 ? 450 : 70 + (i * 800) / (n - 1)),
      Y = (t) => 222 - (200 * t) / max;
    let chart = '';
    for (const f of [0, 0.25, 0.5, 0.75, 1])
      chart +=
        '<path stroke="#dce2e4" d="M70 ' +
        Y(f * max) +
        'H870"/><text x="60" y="' +
        (5 + Y(f * max)) +
        '" text-anchor="end">' +
        fmt(f * max) +
        '</text>';
    for (let i = 0; i < n; i++)
      chart += '<text text-anchor="middle" x="' + X(i) + '" y="248">' + (i + 1) + '</text>';
    for (const s of series) {
      chart +=
        '<polyline fill="none" stroke="' +
        s.color +
        '" stroke-width="2.5" points="' +
        s.times.map((t, i) => X(i) + ',' + Y(t)).join(' ') +
        '"/>';
      s.times.forEach(
        (t, i) =>
          (chart +=
            '<circle cx="' +
            X(i) +
            '" cy="' +
            Y(t) +
            '" r="4" fill="' +
            s.color +
            '"><title>' +
            s.name +
            ' ' +
            fmt(t) +
            ' ms</title></circle>')
      );
    }
    $('plot').innerHTML = chart;
    const first = phase === 'mount';
    $('table').innerHTML =
      '<thead><tr><th>实现</th><th>可见 P50</th><th>可见 P95</th>' +
      (first ? '<th>解析执行 P50</th><th>挂载提交 P50</th>' : '<th>帧间隔 P95</th><th>超过 25 ms</th>') +
      '</tr></thead><tbody>' +
      series
        .map(
          ({ name, color, stats: s }) =>
            '<tr><td style="color:' +
            color +
            '">● ' +
            name +
            '</td><td><b>' +
            fmt(s.visible.median) +
            '</b></td><td>' +
            fmt(s.visible.p95) +
            '</td><td>' +
            fmt(first ? s.parseAndEval.median : s.clean.interval.p95) +
            '</td><td>' +
            (first ? fmt(s.commit.median) : s.clean.over25ms + ' / ' + s.clean.interval.n) +
            '</td></tr>'
        )
        .join('') +
      '</tbody>';
    $('proof').innerHTML = series
      .map(
        (s) =>
          '<div><strong>' +
          s.name +
          '</strong><a href="' +
          s.image +
          '" download="' +
          s.name +
          '-' +
          size +
          '-' +
          phase +
          '.png"><img src="' +
          s.image +
          '" alt="' +
          s.name +
          ' 合成帧"></a></div>'
      )
      .join('');
  }
  $('size').onchange = $('phase').onchange = paint;
  paint();
}
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kinyo · 2D 网格对照</title>
<style>
body{max-width:980px;margin:30px auto;padding:0 20px;font:15px/1.65 -apple-system,"PingFang SC",sans-serif;background:#f6f6f3;color:#19232b;font-variant-numeric:tabular-nums}
h1{font-size:clamp(28px,4vw,44px);margin:14px 0 4px;line-height:1.25;letter-spacing:-1px}h2{font-size:20px;margin:24px 0 12px}header{font-weight:700;color:#1640e6}p{color:#505d69;margin:8px 0 16px}
select{padding:9px 12px;font:inherit;color:#1640e6;background:white;border:1px solid #d7d9dd;border-radius:8px;margin:0 8px 12px 0}
section{background:white;padding:16px 20px;border-radius:12px;border:1px solid #d7d9dd;overflow-x:auto}
svg{display:block;min-width:550px;fill:#506078;width:100%;font-size:14px}table{border-collapse:collapse;width:100%;white-space:nowrap}th,td{border-top:1px solid #d7d9dd;text-align:right;padding:10px}th:first-child,td:first-child{text-align:left}#proof{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:14px}img{width:100%;margin-top:6px;display:block}
</style>
<header>Kinyo　/　2D PERFORMANCE</header><h1>同一块屏幕，三种渲染方式</h1>
<p>${d.cpu}　/　Chromium ${d.browser}　/　${d.rounds} 轮　/　1,200 × 720　/　DPR 1</p>
<select id="size" aria-label="网格规模"><option value="2400">2,400 格</option><option value="240">240 格</option></select>
<select id="phase" aria-label="操作"></select>
<section><b>每轮首个正确合成帧的耗时 · ms</b><svg id="plot" viewBox="0 0 920 262" aria-label="分轮可见耗时"></svg><table id="table"></table></section>
<p>首屏从注入脚本计时，含解析执行、初始化、异步布局与绘制。更新从输入指令计时。终点取 Chromium 首个通过像素检查的录屏帧交换时间，采集可能漏帧，不代表物理屏幕显示时间。</p>
<p>挂载提交从脚本执行完成后开始。React DOM 的提交不含浏览器后续排版，UIKit 等待 Yoga 与首个面板绘制。帧间隔来自关闭录屏后的连续动画，每阶段预热 ${
  d.warmup
} 帧，每轮采集 ${d.frames} 帧。首屏及可见耗时的 P95 样本较少，接近最大值。</p>
<h2>第一轮实测画面</h2><p>点击图片下载原始 PNG。每格包含一个色块和一条进度条。逐像素检查整个网格，UIKit 允许面板边缘抗锯齿。</p><div id="proof"></div>
<p>React ${d.packages.react} · UIKit ${d.packages['@react-three/uikit']} · R3F ${
  d.packages['@react-three/fiber']
} · Kinyo ${d.core}${d.base ? ' · 对照内核 ' + d.base.slice(0, 7) : ''}</p>
<script>(${render.toString()})(${JSON.stringify(data)},${JSON.stringify(phases)})</script></html>`;
await writeFile(output, html);
