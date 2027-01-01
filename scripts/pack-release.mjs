import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const companions = {
  layout: 'motmot-layout',
  text: 'motmot-text',
  controls: 'motmot-ui',
  table: 'motmot-table',
  'react-host': 'motmot-react',
};

const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));

function entry(file) {
  return { types: './dist/' + file + '.d.ts', default: './dist/' + file + '.js' };
}

// Relocate the local source packages into a single distributable. Their
// imports must all point at the same Element implementation and text cache.
async function relocateImports(directory, targets) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) {
      await relocateImports(path, targets);
    } else if (/\.(?:js|mjs|d\.ts)$/.test(item.name) && item.name !== 'embedded.js') {
      const source = await readFile(path, 'utf8');
      const updated = source.replace(
        /\b(from\s+|(?:require|import)\s*\(\s*|import\s+)(['"])(motmot[\w/-]*|@kinyo\/ui\/[\w/-]+)\2/g,
        (match, prefix, quote, specifier) => {
          const target = targets.get(specifier);
          if (!target) throw new Error('Unmapped workspace import ' + specifier + ' in ' + path);
          const local = relative(dirname(path), target).split(sep).join('/');
          return prefix + quote + (local.startsWith('.') ? local : './' + local) + quote;
        },
      );
      if (source !== updated) await writeFile(path, updated);
    }
  }
}

export async function packRelease(destination) {
  const manifest = await readJSON(join(root, 'package.json'));
  const react = await readJSON(join(root, 'packages/motmot-react/package.json'));
  const output = resolve(destination);
  await mkdir(output, { recursive: true });
  const stage = await mkdtemp(join(tmpdir(), 'kinyo-ui-'));
  const dist = join(stage, 'dist');
  try {
    await cp(join(root, 'dist'), dist, {
      recursive: true,
      filter: (source) => !/[/\\]legacy-runtime\.(?:js|d\.ts|js\.map)$/.test(source),
    });
    const targets = new Map([
      ['motmot', join(dist, 'index')],
      ['motmot/core', join(dist, 'index')],
      ['motmot/runtime', join(dist, 'app/runtime')],
      ['motmot-ui/layers', join(dist, 'vendor/controls/layers')],
      ['@kinyo/ui/core', join(dist, 'index')],
      ['motmot-react/host', join(dist, 'vendor/react-host/host')],
    ]);
    const exports = {
      ...manifest.exports,
      './core': entry('index'),
      './runtime': entry('app/runtime'),
      './layers': entry('vendor/controls/layers'),
    };
    for (const target of Object.values(exports)) if (typeof target === 'object') delete target.module;
    for (const [subpath, pkg] of Object.entries(companions)) {
      const folder = join(dist, 'vendor', subpath);
      await cp(join(root, 'packages', pkg, 'dist'), folder, { recursive: true });
      targets.set(pkg, join(folder, 'index'));
      if (subpath !== 'react-host') exports['./' + subpath] = entry('vendor/' + subpath + '/index');
    }
    await relocateImports(dist, targets);

    // Preserve the source checkout's build dependencies only in the checkout.
    const { name, version, description, main, types, files, license, author, repository } = manifest;
    const optional = { react: react.peerDependencies.react, 'react-reconciler': react.dependencies['react-reconciler'] };
    const release = {
      name, version, description, main, types, files, license, author, repository, exports,
      typesVersions: {
        '*': Object.fromEntries(Object.entries(exports)
          .filter(([key, value]) => key.startsWith('./') && value.types)
          .map(([key, value]) => [key.slice(2), [value.types.slice(2)]])),
      },
      peerDependencies: optional,
      peerDependenciesMeta: Object.fromEntries(Object.keys(optional).map((name) => [name, { optional: true }])),
      publishConfig: { access: 'public', tag: 'next' },
    };
    await writeFile(join(stage, 'package.json'), JSON.stringify(release, null, 2) + '\n');
    await cp(join(root, 'README.md'), join(stage, 'README.md'));
    const [packed] = JSON.parse(execFileSync('npm', [
      'pack', stage, '--pack-destination', output, '--json', '--offline', '--ignore-scripts',
    ], { encoding: 'utf8' }));
    if (!packed.files.some(({ path }) => path === 'dist/app/index.js')) {
      throw new Error('Missing native app build. Run npm run setup before packing.');
    }
    return packed;
  } finally {
    await rm(stage, { force: true, recursive: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const destination = process.argv[2] || '.';
  const packed = await packRelease(destination);
  console.log(join(resolve(destination), packed.filename));
}
