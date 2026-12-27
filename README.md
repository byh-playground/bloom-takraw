# 블룸 발 배구 · BLOOM Foot Volleyball

블룸 세계관의 3D 발 배구 게임입니다. 점프와 발차기의 타이밍을 맞추고 동료 선수와 함께 공을 이어 상대 코트에 득점합니다.

**[바로 플레이](https://byh-playground.github.io/bloom-takraw/)** · [BLOOM PLAYGROUND](https://byh-playground.github.io/bloom-world/playground/)

## 별빛 광장에서 플레이

[BLOOM Community](https://byh-playground.github.io/bloom-community/)의 발 배구 경기장에 혼자 들어가면 AI 대전, 훈련, 도장깨기 또는 친구와의 방 코드 대전을 고를 수 있습니다. 두 명이 손잡고 들어가면 준비 장판이 나타납니다. 둘 다 준비하면 서로 대전하고 경기 중 메뉴나 결과의 **대기방으로**를 눌러 복귀합니다. 세 명 이상은 함께 입장할 수 없습니다.

혼자 또는 두 명이 들어온 대기방에서 **쇼케이스** 장판을 밟으면 실제 AI 경기와 조작 요령을 볼 수 있습니다. 첫 득점 뒤 랠리가 반복됩니다. 창을 닫으면 같은 대기방으로 돌아갑니다.

## 플레이 화면

![발배구 실제 플레이](docs/media/gameplay.gif)

## 주요 특징

- 3D 물리 기반 발 배구 경기
- 점프·토스·스파이크를 연습하는 훈련 모드
- 도장깨기와 선수·팀 관리
- AI 상대 경기와 친구와의 온라인 대전
- 득점 리플레이
- [월드에서 경기 기록 확인](docs/replay.md)

## 플레이 방법

연습에서 조작과 발차기 타이밍을 익힌 뒤 경기를 시작합니다. 팀을 편성하고 도장깨기 또는 친구와의 대전에 도전할 수 있습니다.

PC·모바일 웹 브라우저에서 실행하며 설치 가능한 웹 앱(PWA)을 지원합니다. 최초 외부 모듈 로딩 및 온라인 대전에는 인터넷이 필요합니다. 로컬 개발에는 Node.js 22 이상이 필요합니다.

## 로컬 실행

저장소 루트에서 다음 명령을 실행합니다.

```sh
npm ci
npm run dev
```

터미널에 표시된 주소를 브라우저에서 엽니다. 개발 시 게임은 원본 HTML·모듈과 커밋된 권위 시뮬레이션 번들을 HTTP 서버에서 읽습니다. 물리·규칙·시뮬레이션 설정을 고치면 `npm run build:simulation`으로 번들과 배포 해시를 갱신합니다. `npm run check`, `npm test`, `npm run verify:dependencies`를 사용합니다.

## 관련 문서

- [아키텍처](docs/architecture.md)
- [언어](docs/i18n.md)
- [itch.io 패키징](docs/itch.md) — 로컬 `npm run build:itch` 및 GitHub Actions로 공통 [BLOOM Publisher](https://github.com/byh-playground/bloom-publisher) 사용
- [개발 지침](AGENTS.md)
- [이전 README 기록](docs/readme-archive.md)
- [공통 개발 규칙](https://github.com/byh-playground/bloom-reference)

공개 배포는 [Pages 워크플로](.github/workflows/pages.yml)처럼 GameKit v0.69.13의 `browser-build.mjs`와 `browser-loader.js`를 `.browser-kit/`에 준비하고 `npm ci`, `npm run build:pages` 순서로 실행합니다. 비어 있는 `dist/`에만 생성하며 브라우저 번들과 PWA 릴리스 검사를 통과한 결과물을 게시합니다.
