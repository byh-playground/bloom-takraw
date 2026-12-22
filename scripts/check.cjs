// Source validation only: no game execution, generated app, or test fixture.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const { imports: map, integrity } = JSON.parse(
    html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1],
);
const lock = JSON.parse(fs.readFileSync(path.join(root, 'gamekit.lock.json')));
function requireCondition(value, message) {
    if (!value) throw Error(message);
}
execFileSync(process.execPath, [path.join(root, 'scripts/check-page-i18n.cjs')], {
    cwd: root,
    stdio: 'inherit',
});
execFileSync(process.execPath, [path.join(root, 'scripts/check-community-actions.mjs')], {
    cwd: root,
    stdio: 'inherit',
});
const used = new Set();
for (const directory of ['src', 'scripts', 'tests']) {
    for (const name of fs.readdirSync(path.join(root, directory), { recursive: true })) {
        if (!/\.(?:js|cjs|mjs)$/.test(name)) continue;
        const file = path.join(root, directory, name);
        execFileSync(process.execPath, ['--check', file]);
        if (directory !== 'src') continue;
        const code = fs.readFileSync(file, 'utf8');
        for (const match of code.matchAll(/(?:from\s+|import\()['"]([^'"]+)['"]/g)) {
            const specifier = match[1];
            if (specifier.startsWith('.'))
                requireCondition(
                    fs.existsSync(path.resolve(path.dirname(file), specifier)),
                    `Missing ${specifier} from ${file}`,
                );
            else {
                const workerImport =
                    specifier.startsWith('@bloom-gamekit/') &&
                    name.split(path.sep).join('/').startsWith('runtime/authority-') &&
                    lock.assets[specifier.slice('@bloom-gamekit/'.length)];
                requireCondition(map[specifier] || workerImport, `Unmapped import ${specifier}`);
                used.add(specifier);
            }
        }
    }
}
for (const match of html.matchAll(/(?:src|href)="(\.\/[^"?#]+)"/g))
    requireCondition(
        fs.existsSync(path.resolve(root, match[1])),
        `Missing HTML resource ${match[1]}`,
    );
for (const [name, entry] of Object.entries(lock.modules)) {
    const alias = '@bloom-gamekit/' + name;
    requireCondition(
        map[alias] === entry.url && entry.url.includes('@' + lock.version + '/'),
        `GameKit link drift: ${name}`,
    );
    requireCondition(/^[a-f0-9]{64}$/.test(entry.sha256), `Missing digest: ${name}`);
    const sri = 'sha256-' + Buffer.from(entry.sha256, 'hex').toString('base64');
    requireCondition(integrity?.[entry.url] === sri, `GameKit import integrity drift: ${name}`);
    requireCondition(used.has(alias), `Unused dependency: ${name}`);
}
// Node 도구(pwa-build.mjs)는 저장소에 복사본을 두고 같은 버전 태그·SHA-256에 고정한다.
for (const [name, entry] of Object.entries(lock.tools)) {
    requireCondition(
        entry.url.includes('@' + lock.version + '/'),
        `GameKit tool drift: ${name}`,
    );
    const digest = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(root, entry.file)))
        .digest('hex');
    requireCondition(digest === entry.sha256, `GameKit tool digest mismatch: ${name}`);
}
for (const [name, url] of Object.entries(lock.external))
    requireCondition(map[name] === url, `External link drift: ${name}`);
// 커밋된 manifest·아이콘·sw.js·<head> 태그가 원본(assets/pwa, scripts/pwa.mjs 설정)과 같은지 확인한다. 다르면 `node scripts/pwa.mjs`로 다시 만든다.
execFileSync(process.execPath, [path.join(root, 'scripts/pwa.mjs'), '--check'], {
    cwd: root,
    stdio: 'inherit',
});
// 게임 이름의 단일 출처(src/config/game.js)와 정적 파일의 일치를 검사한다.
// 페이지 기본 언어(index.html·manifest)는 en이고, 저장소 문서는 ko 이름을 쓴다.
const [product, productEn] = fs
    .readFileSync(path.join(root, 'src/config/game.js'), 'utf8')
    .match(/TAKRAW_GAME_NAME = Object\.freeze\(\{ ko: '([^']+)', en: '([^']+)' \}\)/)
    .slice(1);
const productName = `블룸 ${product}`,
    productNameEn = `Bloom ${productEn}`;
requireCondition(
    html.includes(`<title>${productNameEn}</title>`),
    `index.html 제목이 ${productNameEn}과 다르다`,
);
requireCondition(
    fs.readFileSync(path.join(root, 'README.md'), 'utf8').startsWith(`# ${productName}`),
    `README 제목이 ${productName}과 다르다`,
);
requireCondition(
    fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8').startsWith(`# ${productName}`),
    `AGENTS 제목이 ${productName}과 다르다`,
);
requireCondition(
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).description.startsWith(
        productName,
    ),
    `package.json 설명이 ${productName}과 다르다`,
);
// 제품 버전은 package.json과 src/config/game.js(TAKRAW_VERSION) 두 곳에 있다. 빌드 단계가 없어 한 곳에서 읽을 수 없으므로 일치를 검사한다.
const [sourceVersion] = fs
    .readFileSync(path.join(root, 'src/config/game.js'), 'utf8')
    .match(/const TAKRAW_VERSION = '([^']+)'/)
    .slice(1);
const packageVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
requireCondition(
    sourceVersion === packageVersion,
    `버전이 다르다: package.json ${packageVersion}, src/config/game.js ${sourceVersion}`,
);
execFileSync(process.execPath, ['--check', path.join(root, 'playwright.config.js')]);
console.log('Source syntax, native import paths, and pinned dependency links are valid.');
