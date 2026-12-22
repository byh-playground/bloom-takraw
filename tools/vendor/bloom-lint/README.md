# BLOOM 개발 린트

<!-- bloom-toc:begin -->
## 목차

- [규칙 ↔ 자동 검사 계약](#규칙--자동-검사-계약)
    - [적용과 검증의 경계](#적용과-검증의-경계)
- [결정론 모듈 경계](#결정론-모듈-경계)
- [검수](#검수)
    - [전투 자원 프리로드 (DEV-032)](#전투-자원-프리로드-dev-032)
    - [미등록 표현 자원 차단](#미등록-표현-자원-차단)
<!-- bloom-toc:end -->

이 폴더는 공통 프리셋의 원본이다. 게임 빌드나 GameKit 런타임에 넣지 않는다.
소비 레포는 `preset.mjs`와 `run.mjs`를 이 레포의 **고정 커밋**에서 가져오고, 원본 커밋과 SHA-256을 함께 기록한다. 실행 시 원격의 최신 코드를 받지 않는다.
게임 측은 대상 파일·순수 시뮬레이션·공개 API·데이터 파일만 지정한다.

## 규칙 ↔ 자동 검사 계약

아래 표는 프리셋이 강제하는 검사 ID와 상위 규칙의 연결 원본이다. 문서의 규칙이 정책을 소유하고, 프리셋은 그중 정적으로 판별 가능한 부분만 강제한다. 아래 모든 검사는 적용 대상에서 오류(error)로 처리한다.

| 검사 ID | 상위 규칙 | 활성 범위 | 실제 검출과 한계 |
| --- | --- | --- | --- |
| `bloom/no-inline-config` | [DEV-030](../../rules/development.md#code-formatting) | `files` | 인라인 ESLint 설정/disable 주석. 코드 수정 또는 사유를 명시한 좁은 공용 설정 예외를 리뷰한다. 설정 자체가 올바른지는 별도 확인한다. |
| `bloom/no-silent-catch` | [DEV-027](../../rules/development.md#exception) | `files` | 이유 주석도 없는 빈 catch. 내용이 있거나 주석만 있어도 통과하므로 실제 복구·원본 예외 보존은 리뷰가 필요하다. |
| `bloom/no-hash-pin` | [PM-015](../../rules/project-management.md#gamekit-pin) | `files` + runner의 index.html, gamekit.lock.json, gamekit.json | JS 문자열과 지정 파일에서 7~40자 16진수 해시 고정 패턴. jsDelivr GitHub URL 전체에도 패턴이 적용된다. 태그 존재·내용 및 모든 잘못된 형식을 검증하지는 않는다. |
| `bloom/browser-boundary` | [DEV-006](../../rules/development.md#dependency) | `browser` (simulation 제외) | 서버 구현 직접 참조 및 계산형 import. |
| `bloom/core-boundary` | [DEV-006](../../rules/development.md#dependency) | `simulation` | UI·서버 및 지정 금지 경로 직접 참조, 계산형 import. 간접 의존성이나 실제 워커 격리는 증명하지 않는다. |
| `bloom/no-ambient-time` | [AI-017](../../rules/ai-development.md#verification) | `simulation` | 환경 시계·난수 직접 참조. 틱 시간과 시드 RNG를 사용한다. 간접 호출·결정론 전체는 검증하지 않는다. |
| `bloom/owned-public-api` | [DEV-001](../../rules/development.md#ownership), [DEV-010](../../rules/development.md#semantic) | `ownedApi` | 독립 공개 함수 및 로컬 별칭. 소유권·API 의미 자체가 올바른지까지 판정하지 않는다. |
| `sonarjs/cognitive-complexity` | [DEV-012](../../rules/development.md#srp), [DEV-021](../../rules/development.md#abstraction) | `files` | 인지 복잡도 15 초과. 책임 분리의 보조 지표이지 SRP 증명이 아니다. |
| `max-lines` | [DEV-012](../../rules/development.md#srp) | `files` (data 제외) | 파일 500줄 초과(빈 줄·주석 제외). 숫자를 맞추기 위한 임의 분리는 하지 않는다. |
| `max-lines-per-function` | [DEV-021](../../rules/development.md#abstraction) | `files` (data 제외) | 함수 80줄 초과(빈 줄·주석 제외). 독립 단계만 분리한다. |
| `bloom/no-direct-preload` | [DEV-032](../../rules/development.md#preload) | `preload.files` | 직접 로딩·GPU 준비·자원 할당 호출. 아래 프리로드 범위 참고. |
| `bloom/no-unregistered-presentation` | [DEV-032](../../rules/development.md#preload) | `presentation.files` | 등록 밖의 표현 자원 생성. 아래 표현 자원 범위 참고. |

### 적용과 검증의 경계

- 기본 검사 6개는 `files`로 지정한 대상에 적용한다(줄 수 2개는 data 제외). 나머지 6개는 적용 대상 프로필을 소비 게임이 지정해야 켜진다. 프로필 누락은 통과가 아니라 미검사다. 기본 runner의 JS 후보는 src/server 아래 .js 파일이므로 다른 위치·확장자까지 검사하려면 소비 설정 및 실행 경로를 확인한다.
- 이 프리셋 자체는 Prettier나 ESLint recommended·HTML 인라인 JS 검사를 대체하지 않는다. [공통 포맷팅·정적 검사 규약](../../rules/development.md#code-formatting)의 별도 검사와 병행한다.
- SSOT, 상태 전이, SRP, 실제 렌더/시뮬레이션 분리, 첫 사용 렉 등 의미·실행 계약은 코드 리뷰나 해당 기능 검수로 확인한다. 린트 통과만으로 이 규칙을 만족했다고 보고하지 않는다.
- 반복되는 위반을 정적으로 판별할 수 있으면 공통 프리셋에 자산화하고 정상·위반 fixture를 함께 갱신한다. 상위 규칙과 검사 ID의 연결은 이 표에 한 번만 기록한다. 규칙 ID/절 링크는 문서 생성기, 프리셋 검사 ID의 누락·중복은 fixture가 검증한다.

`instance()`는 초기화나 부작용 없이 이미 만들어진 앱 스코프 객체를 반환한다. 로컬 헬퍼·콜백·GameKit 기존 API는 공개 도메인 검사로 일괄 전환하지 않는다.
공개 함수 검사는 해당 파일 안의 선언과 로컬 export 별칭을 추적한다. 외부 모듈의 심벌 종류를 파고들어 재노출까지 판정하지 않는다.

## 결정론 모듈 경계

신규 적용은 순수 틱 계산·월드 판정 모듈을 `simulation/` 폴더로 묶고 폴더를 한 번만 선언한다. 파일을 새로 추가해도 자동 검사되며, 같은 상위 폴더의 렌더러나 브라우저 시계가 필요한 표시·전송 코드는 넣지 않는다.

```js
bloomLint({
  files: ["src/**/*.js", "server/**/*.js"],
  browser: ["src/**/*.js"],
  simulation: {
    roots: ["src/raid/simulation"],
    forbidden: ["src/raid/render-*.js", "src/dungeon/*-art.js"],
  },
  moduleAliases: {
    "@raid/": "src/raid/",
    "@renderer": "src/raid/render-presentation.js",
  },
});
```

- `roots`는 저장소 기준의 실제 디렉터리이며, 하위 JavaScript 모듈을 모두 검사한다. 기존 `simulation: ['…']` 설정은 호환되지만 신규 시뮬레이션에는 사용하지 않는다.
- `forbidden`은 기본 UI·서버 경계에 **더** 적용하는 대상 경로 glob이다. 같은 상위 폴더의 렌더/아트도 막을 수 있고, UI가 시뮬레이션 모듈을 가져가는 반대 방향은 허용한다.
- 상대 경로, 프로젝트 기준 절대 경로 및 `moduleAliases`에 등록한 별칭을 동일한 경로로 처리한다. 별칭에는 실제 import map/번들러와 동일한 대상을 입력한다. 접두 별칭은 `/`로 끝내고, 더 구체적인 별칭을 우선한다. 등록하지 않은 외부 패키지는 경로 규칙의 대상이 아니다.
- 정적 import·재노출·고정 문자열 동적 import에 같은 경계를 적용한다. 계산형 동적 import는 경로를 확인할 수 없어 오류다. 일반 유틸 모듈의 간접 의존성까지 찾아가는 전체 그래프 검사나 결정론 증명은 아니다.

시계·난수 검사는 직접 참조를 잡는 가드레일이지, 별칭·간접 호출까지 증명하는 결정론 검증기는 아니다.

소비 레포의 기존 린트와 테스트는 유지한다. 새 프로필만 PR 변경 JS 파일에 실행한다.
설정·프리셋 변경은 분리해 리뷰하고 `--all`로 전수 영향 범위를 확인한다.
PR에서는 변경한 JS 파일 전체의 모든 새 프리셋 오류가 차단된다. 손대지 않은 레거시 파일은 다른 PR을 막지 않는다. 전수 검사는 기존 부채도 동일한 오류로 보여 준다.
`explainLint()`는 파일·행·규칙 ID와 수정 방향을 CI 로그에 같이 출력한다.

## 검수

문서 생성기가 설치 의존성의 Markdown을 읽지 않도록 이 폴더를 임시 디렉터리에 복사한 다음 그곳에서 `npm ci && npm test`를 실행한다. 정상 경로·위반 경로를 각각 검증한다.

### 전투 자원 프리로드 (DEV-032)

`preload: { files: ['src/raid/**/*.js'], allow: {} }`를 지정하면
`bloom/no-direct-preload`가 오류로 켜집니다. 동적 import, 브라우저 로더,
Three 텍스처·렌더 타깃 생성자, 오디오 디코딩과 명시적 GPU 준비 호출을 막습니다.
예외는 파일 전체가 아니라 단일 최상위 로딩 함수와 해당 API 이름만 지정합니다.
실행 중 Three 내부에서 생기는 셰이더 변종·리사이즈·간접 로딩까지 증명하는 규칙은 아닙니다.
GameKit의 프리로드 등록으로 실제 사용 조건에서 처음 한 번 그려 준비합니다.

### 미등록 표현 자원 차단

`presentation.files`로 전투 렌더·UI 경로를 지정하면 `bloom/no-unregistered-presentation`이 오류로 적용됩니다. 메시·지오메트리·재질 생성, 태그 생성과 HTML 삽입은 `preload.registerFactory('고정-키', () => { … }, 준비작업)`의 즉시 실행되는 생성 함수 안에서만 허용합니다. 콜백이 나중에 반환하는 함수까지는 허용하지 않습니다. 전투에선 준비된 자원의 읽기 함수만 보관합니다.

기존 게임은 `presentation.legacy`에 파일별 기존 호출의 지문과 횟수만 고정해 단계적으로 옮길 수 있습니다. 새로운 호출, 같은 호출의 추가, 인자가 바뀐 호출은 다시 오류가 납니다. 파일 전체를 허용하거나 CI에서 목록을 자동 갱신하지 않습니다. 셰이더 변종, CSS 합성, 간접적인 외부 렌더러 동작까지 증명하는 규칙은 아니므로 영향받은 첫 사용 장면을 실행해 검수합니다.

bloom-takraw 고정 원본: BLOOM Reference `b9cca49a03ab516b56fc434273540cd7f631ad21` tools/bloom-lint, `preset.mjs` SHA-256 `379e78cf04cc4f1e9124d9daa76f63b89e30e3a1fd01052843e5debe6ca11772`, `run.mjs` SHA-256 `774e11e7356fcfa2d0050d04857b9a6b68eee4040d1cd190c4169e3448192305`.
