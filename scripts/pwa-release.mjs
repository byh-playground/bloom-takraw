import { buildPwaRelease } from './vendor/gamekit/pwa-build.mjs';

// 리소스 배포 키와 해시만 갱신한다. 아이콘·설치 메타데이터까지 바꿀 때는 pwa.mjs를 사용한다.
await buildPwaRelease({ html: 'index.html', out: '.', check: process.argv.includes('--check') });
