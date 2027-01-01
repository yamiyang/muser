// This function also runs inside the self-contained, offline trends report.
// Every cell comes from one record. Missing measurements never borrow another run.
export function compareGrid(record, size, tiles, mode = 'auto') {
  const find = (kind, renderer) =>
    record.summary[kind].find(
      (r) => r.mode === renderer && r.size === size && (kind === 'first' || r.tiles === tiles)
    );
  const fields = [
    ['first', 'fcpMs', '首次内容绘制 FCP', 'First contentful paint', 'FCP', 'FCP'],
    ['first', 'fcpP95Ms', '首屏 FCP P95', 'First paint P95', 'FCP P95', 'FCP P95'],
    ['first', 'mountMs', '首次挂载', 'Initial mount', '首次挂载', 'Mount'],
    ['updates', 'medianMs', '更新提交中位数', 'Median update', '更新中位数', 'Update P50'],
    ['updates', 'p95Ms', '更新提交 P95', 'Update P95', '更新 P95', 'Update P95'],
    ['updates', 'cpuMs', '每次更新主线程耗时', 'Main thread per update', '主线程', 'Main thread'],
    ['updates', 'frameMs', '帧间隔中位数', 'Median frame interval', '帧间隔', 'Frame P50'],
    ['updates', 'frameP95Ms', '帧间隔 P95', 'Frame interval P95', '帧间隔 P95', 'Frame P95'],
    ['updates', 'over25', '帧间隔超过 25 ms 的占比', 'Frame intervals over 25 ms', '帧 >25 ms', '>25 ms'],
    ['scripts', 'gzipBytes', '网格脚本 gzip 体积', 'Grid script (gzip)', '脚本 gzip', 'JS gzip'],
  ];
  return fields.map(([section, key, zh, en, shortZh, shortEn]) => {
    const rate = key === 'over25';
    const unit = rate ? '%' : section === 'scripts' ? 'KiB' : 'ms';
    const read = (renderer) => {
      const item = section === 'scripts' ? record.scripts?.[renderer] : find(section, renderer);
      const v = item?.[key];
      return Number.isFinite(v) && v >= 0 ? v / (unit === 'KiB' ? 1024 : 1) : null;
    };
    const dom = read('dom'),
      kinyo = read(mode);
    const delta = dom === null || kinyo === null ? null : kinyo - dom;
    const percent = delta !== null && dom > 0 ? (100 * delta) / dom : null;
    const signed = (v, digits) => {
      if (v === null) return '—';
      const abs = Math.abs(v).toFixed(digits);
      return Number(abs) === 0 ? '0' : (v > 0 ? '+' : '−') + abs;
    };
    const display = (v) => (v === null ? '—' : v.toFixed(2) + (rate ? '%' : ''));
    const change = signed(percent, 1);
    return {
      key,
      zh,
      en,
      shortZh,
      shortEn,
      unit,
      dom,
      kinyo,
      baseline: display(dom),
      measured: display(kinyo),
      difference: signed(delta, 2),
      relative: percent === null ? '—' : change === '0' ? '≈0%' : change + '%',
      direction: delta === null || change === '0' ? 0 : Math.sign(delta),
    };
  });
}
