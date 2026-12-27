// 게임별 재생 번들은 경기 당시에 쓰던 규칙과 현재 월드 통신 규약을 조합한다.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { sources } from './versions.mjs';
import { TAKRAW_PRODUCT_VERSION } from '../../src/product.js';

const here = dirname(fileURLToPath(import.meta.url));
const takraw = resolve(here, '../..');
const target = resolve(takraw, 'dist/replay');
const kit = resolve(process.env.GAMEKIT_REPO || join(takraw, '.browser-kit'));
const template = await readFile(join(here, 'simulation.mjs'), 'utf8');
const view = await readFile(join(here, 'view.mjs'), 'utf8');
const limit = 32 * 1024 * 1024;
const git = (cwd, ...args) =>
    execFileSync('git', args, { cwd, maxBuffer: limit, encoding: 'utf8' });
const sha256 = (input) => createHash('sha256').update(input).digest('hex');

async function writeSource(file, bytes) {
    await writeFile(join(target, file), bytes);
    return { file, sha256: sha256(bytes) };
}

function readFiles(repo, paths) {
    const data = execFileSync('git', ['cat-file', '--batch'], {
        cwd: repo,
        input: paths.join('\n') + '\n',
        maxBuffer: limit,
    });
    let offset = 0;
    return paths.map((path) => {
        const end = data.indexOf(10, offset);
        const header = data.toString('utf8', offset, end).match(/^[a-f0-9]{40} blob (\d+)$/);
        if (!header) throw Error('고정된 파일을 찾을 수 없습니다. ' + path);
        offset = end + 1 + Number(header[1]) + 1;
        return data.toString('utf8', end + 1, offset - 1);
    });
}

const dist = new Map();
const player = readFiles(kit, ['v0.77.0:replay.js'])[0];
if (sha256(player) !== 'db8932d2f0c425d1d8adb25622454cb6180ec9481b7948a704f8f4b941fbdc92')
    throw Error('리플레이 SDK 0.77.0 해시를 확인하세요.');
const manifest = { protocol: 1, game: 'bloom-takraw', builds: {} };
const namePattern = /^\d+\.\d+\.\d+$/;
const revisions = new Map(Object.entries(sources));
// 제품 버전 분리 이후에는 출시 별 게임 커밋을 Git 첫 부모 이력에서 복원한다.
// 소스가 바뀌지 않은 병합·문서 커밋이 기존 경기를 다른 빌드로 덮지 않는다.
for (const sha of git(
    takraw,
    'log',
    '--reverse',
    '--first-parent',
    '--format=%H',
    '--',
    'src/product.js',
)
    .trim()
    .split('\n')
    .filter(Boolean)) {
    const [product] = readFiles(takraw, [sha + ':src/product.js']);
    const version = product.match(/TAKRAW_PRODUCT_VERSION = '([^']+)'/)?.[1];
    if (!namePattern.test(version) || revisions.has(version))
        throw Error('제품 버전 이력을 확인하세요. ' + sha);
    revisions.set(version, sha);
}
if (!revisions.has(TAKRAW_PRODUCT_VERSION))
    throw Error('현재 제품 빌드가 이력에 없습니다. 전체 이력을 확인하세요.');
await mkdir(target, { recursive: true });
const rapierDir = join(takraw, 'node_modules/@dimforge/rapier3d-compat');
if (JSON.parse(await readFile(join(rapierDir, 'package.json'), 'utf8')).version !== '0.21.0')
    throw Error('Rapier 0.21.0 버전을 확인하세요.');
const library = await build({
    entryPoints: [join(rapierDir, 'dist/rapier.mjs')],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'TakrawPhysics',
    minify: true,
});
const rapier = await writeSource('rapier.js', library.outputFiles[0].contents);
await copyFile(join(rapierDir, 'LICENSE'), join(target, 'rapier-license.txt'));
for (const [version, sha] of revisions) {
    const files = git(
        takraw,
        'ls-tree',
        '-r',
        '--name-only',
        sha,
        'src/config',
        'src/simulation',
        'src/motion',
    )
        .split('\n')
        .filter((file) => file.endsWith('.js'));
    const [html, lock, pkg, ...code] = readFiles(
        takraw,
        ['index.html', 'gamekit.lock.json', 'package.json', ...files].map(
            (file) => sha + ':' + file,
        ),
    );
    const { distCommit } = JSON.parse(lock);
    if (
        !html.includes('@dimforge/rapier3d-compat@0.21.0/dist/rapier.mjs') ||
        !/^[\da-f]{40}$/.test(distCommit)
    )
        throw Error('의존 버전을 확인하세요. ' + version);
    const modules = new Map(files.map((path, i) => [path, code[i]]));
    const simulationVersion = modules
        .get('src/config/game.js')
        .match(/TAKRAW_VERSION = '([^']+)'/)?.[1];
    if (
        !namePattern.test(simulationVersion) ||
        JSON.parse(pkg).version !== version ||
        (Object.hasOwn(sources, version) && version !== simulationVersion)
    )
        throw Error('게임 버전이 일치하지 않습니다. ' + version);
    if (!dist.has(distCommit))
        dist.set(
            distCommit,
            readFiles(
                kit,
                ['deterministic.js', 'replay.js'].map((file) => distCommit + ':' + file),
            ),
        );
    const [deterministic, replay] = dist.get(distCommit);
    modules.set('deterministic.js', deterministic);
    modules.set('replay.js', replay);
    modules.set('player-sdk.js', player);
    modules.set('view.mjs', view);
    modules.set('rapier.mjs', 'export default TakrawPhysics.default;');
    const runtimeLayout = simulationVersion.startsWith('0.15.');
    if (runtimeLayout && !modules.get('src/config/runtime.js').includes('input: { size: 6,'))
        throw Error('입력 버전을 확인하세요. ' + version);
    modules.set(
        'contract.js',
        (runtimeLayout
            ? 'export const inputSize = 6;'
            : "import { TAKRAW_CONFIG as config } from './src/config/game.js'; export const inputSize = config.input.size;") +
            (/^0\.(15|17|18|19)\./.test(simulationVersion)
                ? 'export const createTime = () => undefined;'
                : "import { tickTime } from './deterministic.js'; export const createTime = tickRate => tickTime({ tickRate });"),
    );
    modules.set('simulation.mjs', template);
    const result = await build({
        write: false,
        entryPoints: ['simulation.mjs'],
        bundle: true,
        minify: true,
        format: 'iife',
        plugins: [
            {
                name: 'pinned-source',
                setup(api) {
                    api.onResolve({ filter: /.*/ }, ({ path, importer }) => {
                        const key = posix.join(posix.dirname(importer), path);
                        if (!modules.has(key)) throw Error('고정되지 않은 모듈 ' + key);
                        return { path: key, namespace: 'source' };
                    });
                    api.onLoad({ filter: /.*/, namespace: 'source' }, ({ path }) => ({
                        contents: modules.get(path),
                    }));
                },
            },
        ],
    });
    const worker = await writeSource(version + '.js', result.outputFiles[0].contents);
    manifest.builds[version] = {
        revision: sha,
        sdk: distCommit,
        productVersion: version === '0.32.10' ? null : version,
        simulationVersion,
        sources: [rapier, worker],
    };
}
await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('발배구 재생 모듈 ' + revisions.size + '개 확인');
