# 월드 경기 재생

[게임 지표](https://bloom-world-admin.byh-playground.workers.dev/metrics?game=bloom-takraw)에서 경기와 빌드를 선택합니다. 원본 기록은 관리자 인증 뒤에만 월드가 전달합니다. 게임이 게시하는 [목록](https://byh-playground.github.io/bloom-takraw/replay/manifest.json)과 실행 파일에는 실제 경기와 조회 키가 없습니다.

## 버전과 호환성

화면·진단·지표에는 `src/product.js`의 제품 버전을 기록합니다. `npm run check`로 package.json과 대조합니다. 온라인 방·저장·경기 계산에 쓰는 호환 식별자는 `src/config/game.js`가 소유합니다. 0.32.13은 기존 0.32.10과 같은 규칙으로 계산하므로 저장 키와 방 이름을 바꾸지 않습니다.

과거에 0.32.10부터 0.32.12까지 배포된 게임의 수집 코드는 모두 0.32.10을 보냈습니다. 당시 지표만으로 제품 빌드를 구분할 수 없으므로 0.32.10 항목은 `productVersion`을 null로 둡니다. `simulationVersion`과 `revision`은 재현할 시뮬레이션과 원본 코드를 가리킵니다. `sdk`는 경기 당시의 GameKit 배포 커밋입니다.

## 배포와 확인

1. 발배구와 GameKit 전체 이력을 준비합니다. `.browser-kit`은 Pages 워크플로와 같은 GameKit v0.71.0 체크아웃입니다. 전체 GameKit 이력을 따로 보관하면 `GAMEKIT_REPO`로 해당 Git 저장소를 지정합니다. 태그와 dist 이력이 필요합니다.
2. `npm ci --ignore-scripts` 뒤 빈 dist에서 `npm run build:pages`를 실행합니다. 게임 본체와 PWA 검사가 끝나면 재생 파일을 dist/replay에 별도로 생성합니다. 과거 판본은 `scripts/replay/versions.mjs`에 고정했습니다. 이후 판본은 제품 버전을 바꾼 커밋을 첫 부모 이력에서 읽습니다. 제품 버전 변경과 변경한 게임 코드를 한 커밋에 담으세요.
3. 재생 목록에서 요청한 빌드의 `sources` 순서와 SHA-256을 확인합니다. Rapier와 게임 스크립트를 한 전용 Worker에서 실행합니다. 게임 본체는 재생 파일을 미리 받지 않습니다.
4. [GameKit](https://github.com/byh-playground/bloom-gamekit/tree/main/modules/replay)의 `installReplayPlayer`가 입력 목록과 탐색, 프레임 전달을 처리합니다. 발배구는 당시 규칙으로 각 구간의 마지막 틱과 상태 해시를 대조합니다. 해시가 다르면 코트 그리기를 중단합니다. 기기나 브라우저 차이로 계산 결과가 달라질 수 있으므로 기록과 재생 환경을 따로 확인합니다.
