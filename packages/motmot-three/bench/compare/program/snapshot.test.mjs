import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { comparisonModes, compile, rotateModes } from '../build.mjs';

test('snapshot lanes rotate evenly in isolated and matched rounds, with or without the single host', () => {
  for (const expected of [
    ['before', 'fiber', 'motmot'],
    ['before', 'fiber', 'motmot-hand', 'motmot'],
  ]) {
    const modes = comparisonModes(expected.includes('motmot-hand'));
    assert.deepEqual(modes, expected);
    const n = modes.length;
    for (let scene = 0; scene < 6; scene++) {
      const rounds = Array.from({ length: 2 * n }, (_, round) => rotateModes(modes, round, scene));
      for (let i = 0; i < n; i++) assert.deepEqual(rounds[i + n], [...rounds[i]].reverse());
      // Isolated trials use offset zero. A shared animation frame advances
      // the starting lane once per input, including the warmup frames.
      for (let offset = 0; offset < n; offset++) {
        for (let position = 0; position < n; position++) {
          const seen = rounds.map((order) => order[(position + offset) % n]);
          assert.deepEqual(seen.sort(), [...expected, ...expected].sort());
        }
      }
    }
  }
});

test('a snapshot compiles the same live scenes and rejects unreviewed Node plugins', async (t) => {
  const previous = await mkdtemp(join(tmpdir(), 'motmot-snapshot-'));
  t.after(() => rm(previous, { recursive: true, force: true }));
  const pkg = 'packages/motmot-three/';
  const compiler = pkg + 'compiler/index.mjs';
  for (const path of ['dist/esm', pkg + 'src', pkg + 'tsconfig.json', pkg + 'build.mjs', compiler]) {
    await cp(new URL('../../../../../' + path, import.meta.url), join(previous, path), { recursive: true });
  }
  const hash = (code) => createHash('sha256').update(code).digest('hex');
  const historical = () => compile('snapshot', false, previous);
  assert.equal(hash(await historical()), hash(await compile('motmot')));
  await writeFile(join(previous, compiler), 'throw Error("snapshot plugin executed")');
  await assert.rejects(historical(), /Unreviewed snapshot compiler/);
});
