import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { explainLint } from './preset.mjs';

const root = process.cwd();
const base = process.env.BASE_SHA;
if (base && !/^[a-f0-9]{40}$/u.test(base)) throw Error('BASE_SHA에는 Git 커밋 SHA가 필요합니다.');
function gitPaths(...args) {
    return execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
}
const changed = new Set(
    base
        ? gitPaths('diff', '--name-only', '-z', base + '...HEAD')
        : [
              ...gitPaths('diff', '--name-only', '-z', 'HEAD'),
              ...gitPaths('ls-files', '-z', '--others', '--exclude-standard'),
          ],
);
const full = process.argv.includes('--all');
const candidates = full
    ? ['src/**/*.js', 'server/**/*.js']
    : [...changed].filter((file) => /^(?:src|server)\/.*\.js$/u.test(file) && existsSync(file));
const lint = new ESLint({ overrideConfigFile: 'eslint.bloom.config.mjs' });
const results = candidates.length ? await lint.lintFiles(candidates, { warnIgnored: false }) : [];
for (const line of explainLint(results, root)) console.log(line);
// importmap(index.html)과 lock 파일은 ESLint 대상이 아니므로 여기서 검사한다.
// GameKit 고정은 버전 태그(`0.69.2`)로만 하고 커밋 해시 고정은 오류다.
const hashPinPattern =
    /(?:cdn\.jsdelivr\.net\/gh\/[^\s'"@]+|bloom-gamekit)@([0-9a-f]{7,40})\b/gu;
const pinFiles = ['index.html', 'gamekit.lock.json', 'gamekit.json'].filter(
    (file) => existsSync(file) && (full || changed.has(file)),
);
let pinErrors = 0;
for (const file of pinFiles) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
        for (const match of line.matchAll(hashPinPattern)) {
            pinErrors += 1;
            console.log(
                `${file}:${index + 1}:${match.index + 1} [오류 bloom/no-hash-pin] ` +
                    `GameKit 해시 고정(${match[1]}) 금지. 의도: 고정된 버전이 읽혀야 합니다. ` +
                    '해결: 버전 태그(예: @0.69.2)로 바꾸세요. 생성 도구는 GameKit의 project/gamekit-pin.mjs입니다.',
            );
        }
    });
}
const errors = results.reduce((total, result) => total + result.errorCount, 0) + pinErrors;
const warnings = results.reduce((total, result) => total + result.warningCount, 0);
console.log(
    `BLOOM lint (${full ? '전체' : '변경 파일'}): ${results.length}개 파일 · 오류 ${errors} · 경고 ${warnings}`,
);
process.exitCode = Number(errors > 0);
