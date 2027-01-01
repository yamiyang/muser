// Create a portable local report. Optional scene images are captured in
// separate audit pages using --pictures, never during a timed trial.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { scenes } from './build.mjs';

const [, , input, output, images, diagnostic] = process.argv;
if (!input || !output)
  throw Error(
    'Usage: node bench/compare/report.mjs results.json report.html [picture-directory] [profile.json]'
  );
const data = JSON.parse(await readFile(input, 'utf8'));
if (data.profile) throw Error('Provide a regular comparison run as the main input');
if (!data.complete || !data.raw.length) throw Error('Expected a completed timing run');
let profile;
if (diagnostic) {
  const other = JSON.parse(await readFile(diagnostic, 'utf8'));
  if (
    !other.complete ||
    !other.profile ||
    !other.raw.length ||
    other.browser !== data.browser ||
    other.backend !== data.backend ||
    other.core !== data.core ||
    other.scripts.three !== data.scripts.three
  )
    throw Error('Expected a matching --profile run');
  profile = other.summary;
  // Quantile of the per-frame sum, not the sum of two percentiles.
  for (const [name, phases] of Object.entries(profile)) {
    for (const [phase, modes] of Object.entries(phases)) {
      const totals = other.raw
        .filter((r) => r.name === name && r.mode === 'motmot')
        .flatMap((r) => r.samples.filter((s) => s.phase === phase && s.kind === 'latency'))
        .map((s) => s.input + s.commit)
        .sort((a, b) => a - b);
      const n = totals.length;
      if (n && totals.every(Number.isFinite))
        modes.motmot.logical = {
          median: (totals[(n - 1) >> 1] + totals[n >> 1]) / 2,
          p95: totals[Math.ceil(n * 0.95) - 1],
        };
    }
  }
}
const pictures = {};
if (images)
  for (const name of scenes) {
    if (!data.summary[name]) continue;
    const bytes = await readFile(resolve(images, name + '.png'));
    pictures[name] = 'data:image/png;base64,' + bytes.toString('base64');
  }
const html = await readFile(new URL('./template.html', import.meta.url), 'utf8');
const encoded = JSON.stringify({ data, pictures, profile }).replaceAll('<', '\\u003c');
const marker = '__ARENA_DATA__';
if (!html.includes(marker)) throw Error('Missing report data placeholder');
await writeFile(
  output,
  html.replace(marker, () => encoded)
);
