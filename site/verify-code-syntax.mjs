import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { layoutText } = require('motmot-text');
const built = await build({
  entryPoints: ['src/code-syntax.ts'], bundle: true, platform: 'node', format: 'cjs', write: false,
});
const compiled = { exports: {} };
new Function('module', 'exports', built.outputFiles[0].text)(compiled, compiled.exports);
const { codeSpans, codeFill, codeText } = compiled.exports;

function colorAt(source, label, fragment, delta = 0) {
  const index = source.indexOf(fragment) + delta;
  assert.ok(source.includes(fragment), fragment);
  return codeSpans(source, label).find(span => span.start <= index && index < span.end)?.color ?? codeText;
}
test('highlights TypeScript and TSX tokens without confusing strings and comments', () => {
  const source = "  const example = <Text tone=\"calm\">{'// text'}</Text>; /* const 5 */";
  const color = (fragment) => colorAt(source, 'lesson.tsx', fragment);
  assert.notEqual(color('const example'), color('example'));
  assert.notEqual(color('Text tone'), color('tone'));
  assert.notEqual(color('tone'), color('"calm"'));
  assert.equal(color('calm'), color('// text'));
  assert.notEqual(color("'// text'"), color('/* const'));
  assert.equal(colorAt(source, 'lesson.tsx', '/* const', 3), color('/* const'));
  for (const span of codeSpans(source, 'lesson.tsx')) assert.ok(span.end > span.start);
});

test('renders wrapped continuations using offsets into the original source', () => {
  const source = '/* This comment contains a long string 中文\n   const remains a comment */\n  const next = 7';
  const block = layoutText(source, { width: 18, wrap: 'code', measure: (s) => s.length });
  const spans = codeSpans(source, 'TypeScript');
  const fake = {
    createLinearGradient() {
      const stops = [];
      return { stops, addColorStop(offset, color) { stops.push([offset, color]); } };
    },
  };
  const comment = colorAt(source, 'TypeScript', '/*');
  const lines = block.lines.filter(line => line.end <= source.indexOf('*/') + 2);
  assert.ok(lines.length > 2);
  for (const line of lines) assert.equal(codeFill(fake, line, 12, spans), comment);
  const last = block.lines.at(-1);
  const gradient = codeFill(fake, last, 12, spans);
  assert.ok(gradient.stops.length > 4);
  assert.equal(gradient.stops[0][0], 0);
  assert.equal(gradient.stops.at(-1)[0], 1);
  assert.ok(gradient.stops.every(([offset], i, stops) => i === 0 || offset >= stops[i - 1][0]));
});

test('uses the matching grammar for HTML, JSON and Shell and leaves prose plain', () => {
  const html = '<canvas id="preview"></canvas>';
  const json = '{"jsx": "react-jsx", "enabled": true}';
  const shell = 'npm install @kinyo/ui # install the preview';
  assert.notEqual(colorAt(html, 'HTML', 'id='), colorAt(html, 'HTML', '"preview"'));
  assert.notEqual(colorAt(json, 'tsconfig.json', '"jsx"'), colorAt(json, 'tsconfig.json', '"react-jsx"'));
  assert.notEqual(colorAt(shell, 'Terminal', '# install'), codeText);
  assert.deepEqual(codeSpans(shell, 'Codex'), []);
});
