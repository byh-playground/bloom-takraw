const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function requireCondition(value, message) {
    if (!value) throw Error(message);
}
// index.html의 고정 번역 키는 UI가 아닌 PAGE에 있어야 한다. 누락되면 applyPage에서 부팅이 중단된다.
const pageSource = fs.readFileSync(path.join(root, 'src/i18n/messages/page.js'), 'utf8');
const pageTable = pageSource.match(/const PAGE = LOCALE\.messages\(\{([\s\S]*?)\n\}\);/);
requireCondition(pageTable, 'PAGE translation table not found');
const pageKeys = new Set([...pageTable[1].matchAll(/^ {4}(\w+):/gm)].map((match) => match[1]));
for (const match of html.matchAll(/\bdata-i18n(?:-[\w-]+)?="([^"]+)"/g)) {
    requireCondition(pageKeys.has(match[1]), `Missing PAGE translation: ${match[1]}`);
}
console.log('PAGE translation keys are valid.');
