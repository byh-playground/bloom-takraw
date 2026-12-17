import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { buildPwaSimulationAssets } from './vendor/gamekit/pwa-build.mjs';

const lock = JSON.parse(await readFile('gamekit.lock.json'));
const checkout = process.env.TAKRAW_GAMEKIT_DIST;

async function verified(file, sha256, url) {
    const bytes = checkout
        ? await readFile(resolve(checkout, file))
        : await fetch(url).then(async (response) => {
              if (!response.ok) throw new Error(`GameKit ${file}: HTTP ${response.status}`);
              return new Uint8Array(await response.arrayBuffer());
          });
    if (sha256 !== createHash('sha256').update(bytes).digest('hex'))
        throw new Error(`GameKit ${file}: SHA-256 mismatch`);
    return bytes;
}

const cached = new Map();
const pinnedGameKit = {
    name: 'takraw-pinned-gamekit',
    setup(builder) {
        builder.onResolve({ filter: /^@bloom-gamekit\// }, ({ path }) => {
            const name = path.split('/')[1],
                entry = lock.modules[name] ?? lock.assets[name];
            if (!entry) throw new Error(`Missing GameKit runtime dependency: ${name}`);
            return { path: name, namespace: 'takraw-gamekit' };
        });
        builder.onResolve({ filter: /^rapier$/ }, () => ({
            path: resolve('node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs'),
        }));
        builder.onLoad({ filter: /./, namespace: 'takraw-gamekit' }, async ({ path }) => {
            const entry = lock.modules[path] ?? lock.assets[path];
            if (!cached.has(path))
                cached.set(path, verified(`${path}.js`, entry.sha256, entry.url));
            return { contents: await cached.get(path), loader: 'js' };
        });
    },
};
const { outputFiles } = await build({
    entryPoints: ['src/runtime/authority-runtime.js'],
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    legalComments: 'inline',
    plugins: [pinnedGameKit],
});
const hostPin = lock.assets['simulation-host'],
    workerPin = lock.assets['simulation-host-worker'];
const [host, worker] = await Promise.all([
    verified('simulation-host.js', hostPin.sha256, hostPin.url),
    verified('simulation-host-worker.js', workerPin.sha256, workerPin.url),
]);
await buildPwaSimulationAssets({
    out: '.',
    assetDirectory: 'src/vendor/generated-simulation',
    entry: 'src/vendor/simulation-assets.js',
    runtime: outputFiles[0].contents,
    host: { bytes: host, sha256: hostPin.sha256 },
    worker: { bytes: worker, sha256: workerPin.sha256 },
    check: process.argv.includes('--check'),
});
