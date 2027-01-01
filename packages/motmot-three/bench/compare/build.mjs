import { lower, transformPlugin } from '../../compiler/index.mjs';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

// Both lanes compile today's application files. The older runtime needs its
// own transform ABI, including the original compiler's binding checks.
async function snapshotTransforms(previous) {
  const entry = await readFile(resolve(previous, 'dist/esm/index.js'), 'utf8');
  if (!entry.includes('compiledTransform')) return [];
  const pkg = resolve(previous, 'packages/motmot-three');
  const config = await readFile(join(pkg, 'build.mjs'), 'utf8');
  if (!config.includes('transformPlugin(')) return [];
  const source = await readFile(join(pkg, 'compiler/index.mjs'));
  const compiler = new URL('../../compiler/index.mjs', import.meta.url);
  if (source.equals(await readFile(compiler))) return [transformPlugin()];

  // Never import a plugin or its Node dependencies from the supplied path.
  // Bundle only reviewed bytes, resolving local source aliases and TypeScript
  // in the current workspace, just like the live build.
  const digest = createHash('sha256').update(source).digest('hex');
  const dev10 = 'e290431957f877f3bad90dbe9e85b19d01de8ecd394c61b7c1b5709d4b2a4c03';
  const dev11 = '459b859b0d15b1766d0f9a1bf5faa7916eee38e6d2682ff900e3e2a19ddd952b';
  const dev12 = '3eaeaf717ada2415f1c3f258188829799b56ab3c4cb42ddd90ba10c09c1a95a3';
  if (![dev10, dev11, dev12].includes(digest)) throw Error('Unreviewed snapshot compiler ' + digest);
  const { outputFiles } = await build({
    stdin: { contents: source, resolveDir: root },
    define: { 'import.meta.url': JSON.stringify(compiler.href) },
    alias: { typescript: import.meta.resolve('typescript') },
    external: ['file://*'],
    platform: 'node',
    format: 'esm',
    bundle: true,
    write: false,
  });
  const data = Buffer.from(outputFiles[0].contents).toString('base64');
  const historical = await import('data:text/javascript;base64,' + data);
  return [historical.transformPlugin()];
}

export const scenes = ['fleet', 'motion', 'corridor', 'churn', 'transparent', 'mixed'];
export function modes(scene) {
  const hosts = ['three', 'react', 'fiber', 'motmot', 'react-ref'];
  if (scene === 'fleet') hosts.push('fiber-tree', 'react-tree', 'motmot-tree');
  return hosts;
}

// The reference Three.js scene is audited separately from these timed lanes.
export function comparisonModes(sameModel) {
  return sameModel ? ['before', 'fiber', 'motmot-hand', 'motmot'] : ['before', 'fiber', 'motmot'];
}

export function rotateModes(order, round, sceneIndex) {
  const n = order.length;
  const start = (sceneIndex + round) % n;
  const rotated = order.slice(start).concat(order.slice(0, start));
  return Math.floor(round / n) % 2 ? rotated.reverse() : rotated;
}

// Change only the declaration in the public example, in memory and before
// the production compiler runs. Do not add anything to the timed step().
export function instanceSource(source) {
  const declaration = 'child(Car, key, props)';
  if (source.split(declaration).length !== 2) throw Error('Expected one ordinary Car declaration');
  return source.replace(declaration, 'child(Car, key, props, { instance: true })');
}

const instances = {
  name: 'arena-instance-option',
  setup(b) {
    b.onLoad({ filter: /fleet\.js$/, namespace: 'file' }, async ({ path }) => {
      if (path !== resolve(root, '../../example/fleet.js')) return;
      const source = instanceSource(await readFile(path, 'utf8'));
      const { contents } = await lower(path, source);
      return { contents, loader: 'js' };
    });
  },
};

// Keep the JSON lane names compatible with the four-way snapshot reports.
// Here the baseline uses the same production build as the explicit lane.
export function instanceMode(mode) {
  return mode === 'before' ? 'motmot' : mode === 'motmot' ? 'instances' : mode;
}

// Check each recorded sample outside the timed section, including mount.
// A fallback can render the correct pixels without exercising the option.
export function checkInstanceLane(mode, samples) {
  if (mode !== 'motmot' && mode !== 'before') return;
  for (const { phase, t, virtualInstances: count = 0 } of samples) {
    if (!Number.isSafeInteger(count) || (mode === 'motmot' ? count <= 0 : count !== 0))
      throw Error([mode, phase, t].join('/') + ' unexpected virtual instance count ' + count);
  }
}

export async function compile(mode, profile = false, previous, diagnostics) {
  // esbuild resolves nested imports to real paths. Match them in onResolve
  // so an alias such as /tmp cannot load the snapshot's entry point twice.
  if (previous) previous = await realpath(previous);
  const entries = {
    'motmot-hand': ["import {hand} from './motmot-hand.js';", 'hand(canvas,spec)'],
    three: ["import {direct} from './direct.js';", 'direct(canvas,spec)'],
    react: ["import {react} from './react.jsx';", 'react(canvas,spec,false)'],
    'react-tree': ["import {reactTree} from './react-tree.jsx';", 'reactTree(canvas,spec)'],
    'react-ref': ["import {react} from './react.jsx';", 'react(canvas,spec,true)'],
    fiber: ["import {fiber} from './fiber.jsx';", 'fiber(canvas,spec)'],
    'fiber-tree': [
      "import {fiber} from './fiber.jsx';import {FleetTree} from './fiber-tree.jsx';",
      'fiber(canvas,spec,FleetTree)',
    ],
  };
  const [imports, call] =
    entries[mode] ??
    ((previous && mode !== 'snapshot') || mode === 'legacy'
      ? [
          "import {Mot} from 'motmot/core';import {ThreeStage,ThreeComponent} from '../../src/index.ts';import {mountLegacy} from './legacy-fleet.js';",
          'spec.mountMot(canvas,{THREE,Mot,ThreeStage,ThreeComponent,mountLegacy,batching})',
        ]
      : [
          "import {Mot} from 'motmot/core';import {mot,ThreeStage,ThreeComponent} from '../../src/index.ts';import {Fleet} from '../../example/fleet.js';",
          'spec.mountMot(canvas,{THREE,Mot,ThreeStage,ThreeComponent,Fleet,mot,batching})',
        ]);
  const code = `
    import * as THREE from 'three';
    import {fleet} from './fleet.js';
    import * as other from './scenes.js';
    ${imports}${profile ? "export {breakdown} from './profile.js';" : ''}
    export function mount(canvas,name,batching=${mode !== 'motmot-tree'}){
      const spec=(name==='fleet'?fleet:other[name])(THREE);
      return ${call};
    }
  `;
  const result = await build({
    stdin: { contents: code, resolveDir: root },
    plugins: previous
      ? [
          {
            name: 'historical-motmot',
            setup(b) {
              b.onResolve({ filter: /^motmot\/core$/ }, () => ({
                path: resolve(previous, 'dist/esm/index.js'),
              }));
              b.onResolve({ filter: /\/src\/index\.ts$/ }, () => ({
                path: resolve(previous, 'packages/motmot-three/src/index.ts'),
              }));
            },
          },
          ...(mode === 'snapshot' ? await snapshotTransforms(previous) : []),
        ]
      : [
          ...(diagnostics?.plugins ?? []),
          ...(mode === 'instances' ? [instances] : []),
          ...((mode === 'motmot' || mode === 'instances') && !diagnostics?.runtimeOnly
            ? [transformPlugin()]
            : []),
        ],
    ...(diagnostics?.map ? { sourcemap: 'external', outfile: 'arena.js' } : {}),
    nodePaths: [resolve(root, '../../node_modules')],
    bundle: true,
    format: 'iife',
    globalName: 'arena',
    minify: true,
    metafile: true,
    write: false,
    jsx: 'automatic',
    target: 'es2022',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const inputs = Object.keys(result.metafile.inputs);
  if (previous) {
    const paths = inputs.map((path) => resolve(path));
    for (const entry of ['dist/esm/index.js', 'packages/motmot-three/src/index.ts']) {
      if (!paths.includes(resolve(previous, entry))) throw Error('Missing historical module ' + entry);
    }
    if (paths.includes(resolve(root, '../../src/index.ts'))) throw Error('Mixed runtime versions');
    if (
      paths.filter((path) => path.endsWith(join('packages', 'motmot-three', 'src', 'index.ts'))).length !== 1
    )
      throw Error('Duplicate Three entry point in snapshot');
  }
  if (inputs.some((k) => k.includes('development.js')))
    throw Error('Unexpected development dependency in ' + mode);
  if (inputs.some((k) => k.includes('@react-three/fiber/')) !== mode.startsWith('fiber'))
    throw Error('Wrong Fiber dependency for ' + mode);
  if (diagnostics?.map) {
    diagnostics.map(JSON.parse(result.outputFiles.find((f) => f.path.endsWith('.js.map')).text));
    return result.outputFiles.find((f) => f.path.endsWith('.js')).text;
  }
  return result.outputFiles[0].text;
}
