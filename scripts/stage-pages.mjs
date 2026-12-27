import { cp, mkdir, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stageBrowserRelease, verifyBrowserRelease } from '../.browser-kit/browser-build.mjs';
import { buildPwaRelease } from './vendor/gamekit/pwa-build.mjs';

const rawLoader = await readFile('src/community/browser-loader.js');
if (!rawLoader.equals(await readFile('.browser-kit/browser-loader.js'))) {
    throw Error('Community SDK and browser build must use the same GameKit loader');
}
const outDir = resolve('dist');
await mkdir(outDir, { recursive: true });
if ((await readdir(outDir)).length) throw Error('Use an empty dist folder');
for (const name of [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'assets',
    'community',
    'src',
    'pwa',
    'styles',
]) {
    await cp(name, resolve(outDir, name), { recursive: true });
}
const options = { outDir, community: true };
await stageBrowserRelease(options);
const graph = { html: resolve(outDir, 'index.html'), out: outDir, check: false };
await buildPwaRelease(graph);
await buildPwaRelease({ ...graph, check: true });
await verifyBrowserRelease(options);

// 게임 본체와 PWA에는 넣지 않고 재생 요청 때만 받는다.
await import('./replay/build.mjs');
