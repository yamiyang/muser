import * as Prism from 'prismjs';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-bash';
import type { TextLine } from 'motmot-text';

export const codeText = '#f4f2eb';
const syntax: Record<string, string> = {
  comment: '#a6b1a8',
  prolog: '#a6b1a8',
  doctype: '#a6b1a8',
  keyword: '#bcb9ff',
  operator: '#cfcec6',
  punctuation: '#cfcec6',
  function: '#a1b7ff',
  'function-variable': '#a1b7ff',
  builtin: '#a1b7ff',
  'class-name': '#a4dcf1',
  tag: '#ffa99d',
  selector: '#ffa99d',
  'attr-name': '#f7d295',
  property: '#f7d295',
  parameter: '#f7d295',
  number: '#f7bb98',
  constant: '#f7bb98',
  boolean: '#f7bb98',
  variable: '#f7bb98',
  string: '#b1dfa8',
  'attr-value': '#b1dfa8',
  'template-string': '#b1dfa8',
  regex: '#b1dfa8',
  'plain-text': codeText,
};

function language(label: string) {
  const name = label.trim().toLowerCase();
  if (name === 'tsx' || name.endsWith('.tsx')) return 'tsx';
  if (name === 'jsx' || name.endsWith('.jsx')) return 'jsx';
  if (name === 'typescript' || name === 'ts' || /\.[cm]?ts$/.test(name)) return 'typescript';
  if (name === 'javascript' || name === 'console' || name === 'js' || /\.[cm]?js$/.test(name))
    return 'javascript';
  if (name === 'html' || name === 'xml' || /\.(html?|xml|svg)$/.test(name)) return 'markup';
  if (name === 'json' || /\.jsonc?$/.test(name)) return 'json';
  if (name === 'shell' || name === 'terminal' || name === 'bash' || name.endsWith('.sh')) return 'bash';
  if (name === 'css' || name.endsWith('.css')) return 'css';
}

interface Span {
  start: number;
  end: number;
  color: string;
}
const cache = new Map<string, readonly Span[]>();

/** Tokenize the source before wrapping so comments, strings and JSX keep their context. */
export function codeSpans(source: string, label: string): readonly Span[] {
  const grammar = language(label);
  if (!grammar || !source) return [];
  const key = grammar + '\n' + source;
  const existing = cache.get(key);
  if (existing) return existing;
  const spans: Span[] = [];
  let offset = 0;
  function walk(token: Prism.TokenStream, color: string) {
    if (typeof token === 'string') {
      if (!token.length) return;
      const end = offset + token.length;
      const last = spans[spans.length - 1];
      if (last?.color === color) last.end = end;
      else spans.push({ start: offset, end, color });
      offset = end;
    } else if (Array.isArray(token)) {
      for (const part of token) walk(part, color);
    } else {
      const shade = Object.prototype.hasOwnProperty.call(syntax, token.type) ? syntax[token.type] : color;
      walk(token.content, shade);
    }
  }
  walk(Prism.tokenize(source, Prism.languages[grammar]), codeText);
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(key, spans);
  return spans;
}

/** Use hard color stops so Canvas shapes and measures the complete line once. */
export function codeFill(
  ctx: CanvasRenderingContext2D,
  line: TextLine,
  x: number,
  spans: readonly Span[]
): string | CanvasGradient {
  if (!line.width || !spans.length) return codeText;
  let start = 0;
  let end = spans.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (spans[middle].end <= line.start) start = middle + 1;
    else end = middle;
  }
  let color = spans[start]?.color ?? codeText;
  let gradient: CanvasGradient | undefined;
  for (let i = start + 1; i < spans.length && spans[i].start < line.end; i++) {
    const offset = line.xAt(spans[i].start) / line.width;
    if (offset >= 1) break;
    if (offset > 0) {
      if (!gradient) {
        gradient = ctx.createLinearGradient(x, 0, x + line.width, 0);
        gradient.addColorStop(0, color);
      }
      gradient.addColorStop(offset, color);
      gradient.addColorStop(offset, spans[i].color);
    }
    color = spans[i].color;
  }
  if (!gradient) return color;
  gradient.addColorStop(1, color);
  return gradient;
}
