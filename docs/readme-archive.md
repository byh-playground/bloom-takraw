# 이전 README 기록

이 문서는 README 정리 이전의 기획·구현·버전·검증 기록을 보존하는 읽기 전용 이력입니다. 기록 당시의 내용이며 현행 요구사항이나 검증 통과의 근거가 아닙니다. [원문 스냅샷](https://github.com/byh-playground/bloom-takraw/blob/31bef36b1ef29140ba70658e73f38c209be2e96e/README.md)에서 당시 상대 경로와 내용 전체를 확인할 수 있습니다. 현행 공개 안내는 [README](../README.md), 개발 기준은 [AGENTS](../AGENTS.md)를 따릅니다.

---

# 블룸 발 배구

블룸 세계관의 3D 온라인 발 배구 게임입니다. 개발 저장소는 `C:\projects\bloom-takraw`, 원격은 [byh-playground/bloom-takraw](https://github.com/byh-playground/bloom-takraw)입니다.

이름: 게임 이름은 `src/config/game.js`의 `TAKRAW_GAME_NAME`(발 배구)이 단일 출처이고 `npm run check`가 `index.html`·README·AGENTS·`package.json`과의 일치를 검사합니다. 저장소·패키지 이름 `bloom-takraw`, `TAKRAW_*`·`Takraw*` 식별자, `window.__takraw`, 저장 키는 바꾸지 않았습니다(이름이 아니라 식별자라서).

- [공개 게임](https://byh-playground.github.io/bloom-takraw/)은 `main /`의 원본을 상시 배포합니다.
- `main`은 개발·배포 기준입니다. PR이 main에 머지되면 공개 게임에도 반영되며 별도 release 브랜치를 갱신하지 않습니다.
- 개발 기준은 [bloom-reference 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/development.html), [AI 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/ai-development.html), [프로젝트 관리 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.html)입니다. 정책 전문을 이 저장소에 복제하지 않습니다.

## 실행

Node.js 22 이상에서 다음을 실행하고 `http://127.0.0.1:8766/`를 엽니다.

```powershell
npm ci
npm run dev
```

`index.html`은 화면 골격이며 CSS와 ES 모듈을 링크합니다. **HTML을 더블클릭하는 file:// 실행은 지원하지 않습니다.** GameKit·Three.js·Rapier를 고정 CDN URL에서 가져오므로 처음 실행과 온라인 연결에 인터넷이 필요합니다. 이웃 저장소의 파일을 런타임에서 읽지 않습니다.

설치(PWA): 공개 주소는 설치할 수 있고(설정 창 "앱으로 설치"), 새로고침하면 항상 최신 버전이고, 한 번 연 뒤에는 서비스 워커가 마지막으로 받은 게임 파일과 GameKit을 오프라인 사본으로 둡니다. Three.js·Rapier는 보관하지 않아 브라우저 HTTP 캐시가 비면 오프라인으로 시작하지 못합니다. `assets/pwa/`나 `scripts/pwa.mjs` 설정을 고치면 `node scripts/pwa.mjs`로 생성 파일을 다시 만듭니다(`npm run check`가 어긋남을 막습니다). 자세한 내용은 [구조 문서](../docs/architecture.md#설치오프라인pwa-v0140)를 참고하세요.

화면 주소: 처음 화면은 해시 없는 `…/`이고 예전 주소 `#/`로 들어와도 처음 화면이 열립니다. 안쪽 화면은 `#/start`(게임 시작), `#/multi`(멀티플레이), `#/settings`, `#/campaign`(도장깨기), `#/club`(팀 관리), `#/club/<선수 id>`(선수 상세), `#/network`(친구와 1대1), `#/showcase`(소개 보기)이고 경기 중에는 `#/play`입니다. 화면 이동은 브라우저 뒤로가기로 되돌아갑니다. 주소와 이력은 GameKit `navigation`이 맡습니다([구조 문서](../docs/architecture.md#ui-소유와-화면-주소)).

## 구조와 GameKit 참조

```text
index.html                   화면 골격, CSS/JS 링크, import map
gamekit.lock.json             GameKit 배포 커밋·파일 URL·SHA-256
manifest.webmanifest, sw.js, pwa/  설치·오프라인(PWA) 생성 결과. scripts/pwa.mjs가 만들고 npm run check가 어긋남을 막음
src/
  main.js                    로딩/오류 화면과 부팅
  launch.js                  페이지를 연 맥락(격리 장면·소개영상·iframe)의 단일 출처
  runtime.js                 조립 지점: 모듈 생성·콜백 연결·UI 콜백·window.__takraw·확인용 장면·PWA
  runtime/{match-session,network,render-loop,boot-status}.js  경기 세션 수명주기, 온라인 연결, 그리기 주기, 부팅 단계
  runtime/{presentation-feed,match-events,highlight-controller,rewards,match-record}.js  보간 표시, 경기 표시 이벤트, 득점 리플레이 제어, 경기 보상, 경기 기록 지표
  runtime/{audio,input,diagnostics,stores,hud-model,match-setup}.js  소리, 입력, 오류 기록, 저장소, HUD 모델, 경기 준비
  debug-scenes.js            주소(?debug=1&scene=…)로 여는 확인용 장면
  config/{game,physics,runtime,schools,intro}.js  게임 정의, 물리 설정, 실행 정책, 학교 외형, 소개영상 대본
  club/{club,generator,names}.js  선수·편성·보상·뽑기·IndexedDB 저장, 생성 선수, 이름 표
  motion/{data,model,matcher}.js  게임 고유 모션 자료와 매칭
  simulation/{game,physics,leg-plan,body-turn,timing,training,modes,ai-brain,ai-formation,identity,roster,joint-limits,random}.js
                             경기 규칙, Rapier 어댑터(단계 메서드로 나뉜 step·선수 제어·스냅샷 복원), 입력 타이밍 판정, 연습 레슨·규칙(TakrawTrainingDrill), 모드 프로필, AI 선수 행동과 대형, 온라인 팀 표기, 선수 id 배치(팀·슬롯·조종 선수), 관절 가동 범위, 시드 난수 이름
  presentation/              Three.js 표시(view), DOM UI(ui), 연습 안내(training-coach), 접촉·착지·득점 효과, 득점 리플레이(highlight*), 소리, 소개영상 연결
    ui.js                    화면 전환·주소 맞추기·포커스와 runtime이 부르는 공개 메서드(TakrawUI)
    routes.js                화면 주소 정규화(gamekit navigation에 넘김)
    {match-hud,touch-controls,training-panel,markup}.js  경기 HUD, 화면 조작(발차기 조준 버튼), 연습 패널, 문구·이스케이프
    screens/{home,club,campaign,draw-stage,settings,pause,network}.js  처음 화면 단계와 대화상자 화면별 상태·그리기
  i18n/                      화면 언어(ko/en) 선택과 문구 표
styles/app.css               화면 스타일
assets/                      배경 음악, PWA 아이콘·공유 이미지 원본(SVG)
scripts/                     원본 HTTP 서버, 정적 참조·의존성 검사, PWA 생성, 확인용 장면 실행기, itch.io 제출 zip
tools/check-changed.mjs      PR 변경 파일의 Prettier·ESLint 검사
playwright.config.js         사용자 시나리오 실행 구성
tests/{user-flow,mobile-flow}.spec.js  고정 사용자 흐름 E2E(공용 보조: tests/metrics.js)
docs/                        구조·화면 언어·itch.io 제출 문서
artifacts/                   새 실행 결과, Git 제외
```

공통 기능의 원본은 사용자 소유 [bloom-gamekit](https://github.com/byh-playground/bloom-gamekit)입니다. `runtime.js`와 `src/runtime/`은 `import { createRoomSession } from '@bloom-gamekit/rollback'`처럼 기능 소유 모듈에서 직접 가져옵니다. HTML import map이 별칭을 고정 배포 URL로 해석합니다. GameKit 소스를 복사하거나 별도 공통 엔진으로 감싸지 않습니다.

GameKit dist 커밋 `68456934188ff73905d6de0597b8733eec1641eb`(v0.65.0, three-kit 포함), Three.js 0.180.0, Rapier 0.21.0를 씁니다. 책임 경계와 수정 위치는 [구조 문서](../docs/architecture.md)를 참고하세요. 화면 문구는 한국어·영어이고 규칙은 [화면 언어](../docs/i18n.md)에 있습니다.

## 게임 지표

[gamekit metrics](https://github.com/byh-playground/bloom-gamekit/blob/main/modules/metrics/README.md)로 플레이 시간·행동 이벤트·경기 기록을 수집 서버(`TAKRAW_RUNTIME.metrics.endpoint`)에 보냅니다. 격리 장면(`?debug`, `?showcaseDemo=1`)은 메모리에만 남깁니다. 개발자 본인 플레이는 서버가 접속 키로 나중에 거르므로 게임 쪽 표시는 없습니다. 값의 뜻이 바뀌면 게임 버전을 올립니다(집계는 `build`로 나눕니다).

| category                        | target                                                                                  | action           | 언제                                                                                                                                                                           |
| ------------------------------- | --------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `menu`                          | `match`·`training`·`watch`·`online`                                                     | `click`          | 시작 메뉴 버튼                                                                                                                                                                 |
| `menu`                          | `campaign`                                                                              | `click`          | 도장깨기 학교 선택. props `{ schoolId }`                                                                                                                                       |
| `menu`                          | `watch_seed`                                                                            | `click`          | 관전 시드 입력·추천·무작위                                                                                                                                                     |
| `match`                         | 모드(`match`·`training`·`watch`·`online`)                                               | `start`          | 경기 시작(`metrics.beginMatch`). 재경기도 경기마다 한 번. 온라인은 두 사람이 모였을 때. props `{ matchId }`, 관전·연습은 `{ matchId, record: false }`                          |
| `match`                         | 모드                                                                                    | `restart`·`quit` | 다시 하기·연습 재시도, 메뉴에서 나가기                                                                                                                                         |
| `online`                        | `host`·`join`·`resume`                                                                  | `click`          | 방 만들기·입장·재접속                                                                                                                                                          |
| `club`                          | 클럽 동작(`rename`·`assign`·`train`·`draw` 등)                                          | `click`          | 팀 관리                                                                                                                                                                        |
| `fault`·`network`·`unsupported` | 아래 표                                                                                 | `fail`·`block`   | 놀이를 멈춘 실패를 성격별로. props `{ mode }`(메뉴면 `menu`), 연결 원인 이벤트(`network`·`fault:sync`·`unsupported:version`)는 `phase`도. 오류 메시지·스택은 보내지 않습니다   |
| `screen`                        | 화면 이름(`main`·`start`·`multi`·`play`·`settings`·`pause`·`network`·`club`·`campaign`) | `enter`          | 화면(주소 `#/…`)이 바뀔 때. 주소가 확정되는 한 곳(ui.js 주소 구독)에서 보내고 같은 화면 반복은 거른다. 선수 id 같은 항목은 보내지 않는다(v0.19.6~)                             |
| `training`                      | 레슨 id(`auto`·`downward`·`sideswipe`·`scissors` 등 연습 과제)                          | `start`·`pass`   | 레슨이 처음 보일 때, 그 레슨의 성공이 늘 때. props `{ tempo }`, pass는 `{ tempo, count }`(그 레슨의 누적 통과 수). 판정은 시뮬레이션이 하고 런타임은 값 변화만 본다(v0.19.6~)  |
| `boot`                          | `ready`                                                                                 | `done`           | 부팅이 끝나 처음 화면이 준비됐을 때 세션당 한 번. props `{ loadMs, pre, club, phys, gfx, ctl }`(페이지 시작 기준 전체·모듈 로딩·단계별 ms, 100ms 단위)                         |
| `boot`                          | `perf`                                                                                  | `done`           | 첫 경기가 약 10초(틱 1200) 진행되고 프레임이 120개 쌓였을 때 세션당 한 번. 기존 렌더 진단(`RenderStats`)을 구간으로 내린 props `{ mode, quality, dpr, fps, p95, draws, tris }` |

세션 시작(`session_start`)에는 모듈이 언어(`LOCALE.locale`)·화면 크기 구간·터치 여부를 붙입니다(gamekit v0.46.2).

| 이벤트                                          | 성격           | 지점                                                                                                                |
| ----------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `fault:simulation:fail`                         | 게임 결함 의심 | 시뮬레이션·루프 예외(`simulationFailed`). 세션 단계가 던진 예외(`fatal`)도 감싸지 않고 원래 예외 그대로 여기로 온다 |
| `fault:desync:fail`                             | 게임 결함 의심 | 세션 이벤트 `desync-unrecoverable`. 같은 실패의 연결 카드 분류(`desync`)는 지표를 다시 보내지 않는다(v0.17.2~)      |
| `fault:sync:fail` `{ phase }`                   | 게임 결함 의심 | 연결 중 경기 상태 검사(부트스트랩·체크포인트·스냅샷) 실패                                                           |
| `network:relay:fail` `{ phase }`                | 연결 사정      | 중계 서버(Nostr)에 닿지 못함                                                                                        |
| `network:peer:fail` `{ phase }`                 | 연결 사정      | 친구와 직접 연결(WebRTC·ICE) 실패                                                                                   |
| `network:secure:fail` `{ phase }`               | 연결 사정      | 보안 컨텍스트·WebCrypto 문제                                                                                        |
| `network:other:fail` `{ phase }`                | 연결 사정      | 위에 맞지 않는 연결 오류                                                                                            |
| `network:timeout:fail` `{ phase: 'handshake' }` | 연결 사정      | 연결은 됐지만 시간 안에 경기 상태를 못 맞춤                                                                         |
| `unsupported:version:block` `{ phase }`         | 환경           | 두 게임 버전이 달라 맞출 수 없음(새로고침으로 같은 버전을 받으면 해소)                                              |
| `unsupported:browser:block`                     | 환경           | 보안 연결·암호화·WebSocket·WebRTC 중 하나가 없는 브라우저                                                           |

`phase`는 `connect`(방 만들기·입장 중)·`session`(온라인 세션 중)·`handshake`(시간 초과)입니다. 원인은 화면 오류 문구·단계 이름과 같은 분류(`connectionCause`) `secure`·`sync`·`desync`·`game`·`version`·`relay`·`peer`·`other`이고(gamekit 실패 코드가 있으면 코드로 먼저 정한다), 지표는 원인의 성격(결함 의심·연결 사정·환경)으로 나눠 보냅니다. `version`은 게임 결함도 연결 사정도 아니라 이 두 사람의 버전 조합 문제라 `unsupported`로 둡니다. v0.15.6~0.15.7 빌드는 같은 지점을 `error:<kind>:fail`로 보냈습니다(D1에는 원본 그대로 남음). 놀이가 계속되는 실패(소리·저장·보상·PWA)와 부팅 실패(지표 생성 전)는 보내지 않습니다.

경기 시작과 경기 기록은 `metrics.beginMatch`가 한 번호(`matchId`)로 잇습니다. 경기가 시작될 때(`MatchRecord.start`, 첫 경기와 재경기 모두 한 지점) `beginMatch`가 시작 이벤트 `match:<모드>:start`를 보내고 recorder(`SessionReplayRecorder`)를 돌려주며, 경기가 끝나면 그 recorder로 `recordMatch`를 한 번 부릅니다. `match`(도장깨기·AI 대전)·`online`이 기록 대상이고, 관전·연습은 `beginMatch({ mode, record: false })`라 시작만 남고 완주율에서 빠집니다. 중도 종료(메뉴로 나가기)·오류로 끝난 경기는 `recordMatch`를 부르지 않아 서버 완주율에서 미완주로 셉니다. rollback `RoomSession`의 `recordReplay` 기록이라 같은 게임 버전에서 `playReplay`로 다시 계산할 수 있습니다. 온라인은 예측한 끝이 확정된 뒤에 남기고, 두 사람이 시작 시점에 같은 `matchId`(`방 세션:roster 세대:그 세대의 순번`)를 정해 서버가 시작도 기록도 한 번만 셉니다. 재경기(방장 명령 재시작)는 기록한 경기 다음에 끝남이 풀리는 지점에서 다음 순번으로 새로 시작합니다. 같은 경기 도중 한 사람이 재접속해 roster 세대가 바뀌면 두 사람의 시작 `matchId`가 달라질 수 있습니다(시작 때 세대로 정하기 때문).

| summary 키     | 뜻                                                          |
| -------------- | ----------------------------------------------------------- |
| `winner`       | 이긴 팀(0 홈, 1 원정)                                       |
| `sets`·`score` | 끝난 순간의 세트·점수                                       |
| `ticks`        | 경기 시뮬레이션 tick(`simulation.tickRate`)                 |
| `seed`         | 경기 변주 시드(`state.seed`). 기록의 시드는 세션 시드입니다 |
| `schoolId`     | `match`만: 도장깨기 상대 학교, AI 대전은 `null`             |
| `localTeam`    | `online`만: 보낸 사람의 팀                                  |

## 검사

```powershell
npm run check                 # 문법·소스 링크·GameKit 고정 참조
npm run verify:dependencies   # 실제 CDN 모듈 해시 확인
npx playwright install chromium
npm test                      # 서버·브라우저 시작부터 종료까지 자동 실행
```

`npm test`는 클럽 이름 변경·저장·새로고침 복구 → AI 경기 시작·퇴장 → 훈련 → 친구 초대·실제 WebRTC 입장 → 연결 단절·재접속 → 양쪽 새로고침 → 명시적 퇴장을 확인합니다. 물리·전송을 mock으로 대체하지 않습니다. 모바일 흐름은 터치 이동·점프·킥 동시 조작, 입력 해제, 화면 회전, 작은 화면 배치, 연습의 아군 토스 반복을 추가로 확인합니다. Windows Chromium 에뮬레이션이며 실물 휴대폰 검증과 구별합니다. 관찰에는 기존 런타임 진단과 같은 확정 경계의 해시를 사용하며 게임 상태를 강제로 종료 상태로 바꾸지 않습니다. 두 흐름 모두 지표 요청을 가로채(운영 서버로 보내지 않음) 행동 이벤트를 확인하고, 진행 중인 경기 기록(온라인은 재접속 구간 포함)을 새 게임에서 다시 계산해 같은 hash인지 봅니다. 경기 끝 기록은 한 판이 길어 이 흐름에 넣지 않습니다.

구조만 바꾸는 변경은 확인용 주소 장면을 두 체크아웃에서 열어 전후를 비교합니다. `node scripts/debug-scene.mjs "scene=watch&seed=1252&tick=844" --compare <기준 체크아웃>`이 같은 주소를 헤드리스 Chromium(SwiftShader, 1280x720)으로 두 번 열어 `__bloomDebug.state()`의 tick·점수와 장면 `hash()`(경기 전체 상태 `game.save()` 코덱 바이트의 FNV-1a)를 표로 냅니다. `--capture out.png`는 캡처(비교 쪽은 `out-compare.png`), `--ticks N`은 준비 뒤 N틱을 더 진행합니다. 실행기는 gamekit debug-tools의 `runDebugScene`(`scripts/vendor/gamekit/debug-scene.mjs`, `gamekit.lock.json`의 `tools`에 고정)이고 판정하지 않는 도구라 `npm test`에 넣지 않습니다. 주소에 항상 `debug=1`이 붙어 격리 장면(메모리 저장·지표 미전송)으로만 열립니다.

실행 구성은 `playwright.config.js`입니다. Playwright 전체 제한 170초와 시작/정리를 포함한 외부 상한 180초를 사용하며 초과는 실패입니다. 긴 전체 경기 종료 관찰을 이 기본 흐름의 성공으로 주장하지 않습니다. 결과·스크린샷은 `artifacts/e2e/`에 저장합니다. 성능/부하 측정은 이 버그 검사와 분리합니다. 정책 원문은 [검증 정책 §13](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.html#verification)을 따릅니다.

## 원본 실행·배포

`index.html`, `src/`, `styles/`를 같은 소스 스냅샷의 상대 경로로 제공합니다. 생성·번들링·변환 빌드나 별도 dist 산출물은 없습니다. GitHub Pages도 소스 파일을 그대로 제공합니다. GameKit은 `gamekit.lock.json`과 HTML import map의 고정 CDN 링크로 불러옵니다.

itch.io 웹 제출용 zip만 예외로 `npm run build:itch`가 만듭니다. 원본을 복사하고 CDN 의존을 zip 안 `vendor/`에 넣은 별도 산출물이며 원본은 바꾸지 않습니다([itch 제출 문서](../docs/itch.md)).

Pages 소스는 `main /`입니다. [태그 워크플로](../.github/workflows/game-release-tags.yml)는 공통 워크플로를 불변 커밋으로 참조하고, main 푸시마다 `nightly-YYYYMMDDTHHMMSSZ-SHA12` 태그를 자동 발행합니다. Nightly는 개발 채널이며 정상 실행을 보장하지 않습니다. Stable 태그는 검증·승인을 마친 전체 커밋 SHA와 제품 버전을 수동 실행에 명시해 발행합니다. 기존 태그는 이동하지 않으며 main 배포가 Stable을 자동 승격하지 않습니다. 상세 계약은 [관리 규칙 §8.1](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.html#tag-preview)을 따릅니다.

제품 버전은 [관리 규칙 §2](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.html#version)의 MAJOR=제품 세대, MINOR=비호환 변경, PATCH=호환 변경을 따릅니다. 문서·CI·순수 내부 정리는 버전을 유지합니다. 태그 날짜·커밋은 별도 제품 버전이 아닙니다.

재접속은 살아 있는 상대와 기존 탭의 sessionStorage(gamekit `save`의 방 복귀 레코드)가 필요합니다. 양쪽 동시 종료·상대가 없는 방의 복원을 보장하지 않습니다. 같은 PC의 데스크톱 검사 결과를 다른 OS·모바일·외부 NAT 환경으로 확대하지 않습니다.
