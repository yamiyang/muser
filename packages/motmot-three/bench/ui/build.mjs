import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(dir, '../../../..');
export const revision = (ref) =>
  execFileSync('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
export const modes = ['motmot', 'dom', 'uikit'];
export async function compile(mode, base) {
  const sources = new Map();
  const input = mode === 'prior' ? 'motmot' : mode;
  const historicalSignals =
    mode !== 'prior' ||
    execFileSync('git', ['show', base + ':src/index.ts'], {
      cwd: root,
      encoding: 'utf8',
    }).includes('store/reactivity');
  const plugins = [
    {
      name: 'core-snapshot',
      setup(ctx) {
        ctx.onLoad({ filter: /\.ts$/ }, ({ path }) => {
          const name = relative(root, path);
          if (!name.startsWith('src/') || name.startsWith('src/app/')) return;
          // Old cores predate signal and target exports. Load the same app
          // compatibility modules for the paired native grid in that case.
          if (
            mode === 'prior' &&
            ['src/store/reactivity.ts', 'src/store/program.ts', 'src/targets.ts'].includes(name) &&
            !historicalSignals
          )
            return;
          const contents =
            mode === 'prior'
              ? execFileSync('git', ['show', base + ':' + name], { cwd: root })
              : readFileSync(path);
          sources.set(name, contents);
          if (!historicalSignals && name === 'src/index.ts')
            return {
              contents:
                contents.toString() + "\nexport * from './targets'; export * from './store/reactivity';",
              loader: 'ts',
            };
          return { contents, loader: 'ts' };
        });
      },
    },
  ];
  const alias = {};
  if (input === 'motmot') {
    alias['motmot/core'] = resolve(root, 'src/index.ts');
    alias['motmot/runtime'] = resolve(root, 'src/app/runtime.ts');
    alias['@kinyo/ui/core'] = alias['motmot/core'];
    alias['@kinyo/ui'] = resolve(root, 'src/app/index.ts');
    alias.motmot = alias['@kinyo/ui'];
    for (const dep of ['motmot-text', 'motmot-layout', 'motmot-ui']) {
      alias[dep] = resolve(process.env.MOTMOT_PACKAGES || resolve(root, 'packages'), dep, 'src/index.ts');
    }
  }
  const output = await build({
    stdin: {
      contents: `import { mount } from './${input}';
        import { grid,command,background,width,height } from './model.mjs';
        let app,state;
        export async function start(count) {
          const spec=grid(count),host=document.getElementById('host');
          host.style.cssText='background:'+background+';width:'+width+'px;height:'+height+'px';
          state=spec.initial.slice();
          app=await mount(host,spec);
        }
        export function prepare(phase,t){
          const edits=command(state,phase,t);
          return ()=>app.update(edits);
        }
        export function stats(){return app.stats()}
        export function destroy(){app.destroy()}`,
      resolveDir: dir,
    },
    plugins,
    alias,
    minify: true,
    format: 'iife',
    jsx: 'automatic',
    target: 'es2022',
    bundle: true,
    globalName: 'arena',
    write: false,
    metafile: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    banner: { js: 'performance.mark("module-entry");' },
  });
  const inputs = Object.keys(output.metafile.inputs);
  assert.equal(
    inputs.some((x) => x.includes('@react-three/uikit/')),
    mode === 'uikit'
  );
  assert.equal(
    inputs.some((x) => x.includes('yoga-layout/')),
    mode === 'uikit'
  );
  assert.equal(
    inputs.some((x) => x.includes('src/app/native.ts')),
    input === 'motmot'
  );
  assert(!inputs.some((x) => x.includes('development.js')));
  const hash = createHash('sha256');
  for (const name of Array.from(sources.keys()).sort()) hash.update(name).update(sources.get(name));
  return { code: output.outputFiles[0].text, coreHash: sources.size ? hash.digest('hex') : undefined };
}
