const { build } = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
async function example(entry, out, title, style = '') {
  const { outputFiles, metafile } = await build({
    entryPoints: [path.join(__dirname, entry)],
    bundle: true,
    write: false,
    minify: true,
    charset: 'utf8',
    metafile: true,
    jsx: 'automatic',
    jsxImportSource: '@kinyo/ui',
    alias: { '@kinyo/ui': 'motmot' },
  });
  if (
    Object.keys(metafile.inputs).some((file) => /(?:^|\/)(react|react-reconciler|motmot-react)\//.test(file))
  )
    throw Error('Native example unexpectedly included React');
  fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
  const file = path.join(__dirname, 'dist', out);
  fs.writeFileSync(
    file,
    `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kinyo · ${title}</title>
<style>body{margin:0;background:#edf1f8;overflow:hidden}canvas{display:block;margin:auto;box-shadow:0 4px 48px #2034540c;outline:none;${style}}</style>
<canvas aria-label="${title} · 本地演示"></canvas>
<script>${outputFiles[0].text.replaceAll('</script', '<\\/script')}</script></html>`
  );
  console.log(file);
}
Promise.all([
  example('main.ts', 'index.html', '会话示例'),
  example('curves/main.tsx', 'curves.html', '缓动曲线', 'touch-action:none'),
]).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
