import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Community SDK 복사본 강제 검사. 기준 구현은 bloom-community tools/verify-sdk.mjs이며,
// CI가 단독 레포로 돌기 때문에 같은 검사를 자립 스크립트로 둔다. SDK 갱신은
// bloom-community에서 `node tools/install-sdk.mjs --tag vX.Y.Z --games <이 레포>`로 한다.
const directory = fileURLToPath(new URL('../src/community/', import.meta.url));
const lock = JSON.parse(await readFile(resolve(directory, 'sdk.lock.json'), 'utf8'));
if (!Number.isInteger(lock.sdk) || typeof lock.gamekit?.tag !== 'string')
    throw Error('Invalid Community SDK lock: ' + directory);
let bridge;
for (const file of ['bridge.js', 'community.generated.js', 'browser-loader.js']) {
    const bytes = await readFile(resolve(directory, file));
    if (file === 'bridge.js') bridge = bytes;
    if (createHash('sha256').update(bytes).digest('hex') !== lock.files?.[file])
        throw Error('Community SDK hash mismatch: ' + resolve(directory, file));
}
const sdkVersion = bridge.toString('utf8').match(/export const sdkVersion = (\d+);/u)?.[1];
if (Number(sdkVersion) !== lock.sdk)
    throw Error(`Community SDK version mismatch: bridge=${sdkVersion} lock=${lock.sdk}`);
console.log('Community SDK verified:', lock.sdk, lock.gamekit.tag);
