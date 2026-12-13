# itch.io HTML5 출시 패키징

BLOOM 발배구의 itch.io 패키지는 [BLOOM Publisher](https://github.com/byh-playground/bloom-publisher)의 공통 `itch` 어댑터로 만든다. Pages 및 `npm run dev`는 기존 원본 HTML/ES 모듈을 계속 사용하며, **게임 실행 코드와 itch.io 공개 페이지는 이 작업으로 변경되지 않는다.**

## 각 게임에서 호출하는 계약

게임 레포는 `bloom-publisher.json` 하나로 출시 파일을 지정하고, `package.json`의 `build:itch`에서 Publisher CLI를 호출한다. Publisher 자체는 게임 레포에 복사하거나 GameKit 런타임에 포함하지 않는다.

```text
C:\projects\
  bloom-takraw\           # 현재 게임
    bloom-publisher.json
    package.json          # npm run build:itch
  bloom-publisher\        # 공통 패키저
    bin\bloom-publisher.mjs
```

### 로컬 사용 (Windows / Node.js 22+)

처음 한 번만 **게임과 같은 `C:\projects` 하위**에 Publisher를 클론한다.

```powershell
cd C:\projects
git clone https://github.com/byh-playground/bloom-publisher.git
cd C:\projects\bloom-takraw
npm run build:itch
```

만약 폴더가 이미 있으면 클론을 반복할 필요가 없다. `npm run build:itch`는 게임 레포 루트에서 실행해야 하며, Publisher가 바로 상위 폴더 아래 형제 `../bloom-publisher`에 없으면 명확하게 실패한다. 게임 repo 내부에 패키저의 사본을 유지하지 않는다.

GitHub Actions는 Publisher 커밋 `f45456ef16e03da0a9d39f6cc25a34fc1dc61681`을 고정해서 사용한다. 로컬 Publisher가 다른 버전이면 ZIP 결과가 달라질 수 있으므로 CI 기준과 완전히 동일하게 확인할 때는 `git -C ../bloom-publisher rev-parse HEAD`로 현재 커밋을 확인하고 필요하면 고정 커밋을 체크아웃한다.

### 산출물

```text
dist/bloom-publisher/itch/                               # 압축 전 사이트
dist/bloom-publisher/bloom-takraw-itch-<버전>.zip       # itch.io HTML5 업로드
dist/bloom-publisher/bloom-takraw-itch-<버전>.report.json
```

`dist/`는 Git에서 제외한다. 버전은 기존 `package.json`에서 읽는다. ZIP 루트에 `index.html`이 있어야 한다.

## 패키저가 하는 일

1. 게임에서 지정한 `index.html`, `manifest.webmanifest`, `sw.js`, `src/`, `styles/`, `assets/`, `pwa/`만 별도 staging에 복사한다.
2. import map의 jsDelivr CDN 모듈(Three.js, Rapier, GameKit 및 상대 import)을 `vendor/`에 내려받고 패키지 안의 참조를 로컬 경로로 변환한다. `gamekit.lock.json`에 고정된 의존성은 SHA-256 불일치 시 실패하며, 그 외 고정되지 않은 의존성은 리포트에 경고한다.
3. itch.io HTML5 한도(최대 1,000개 파일, 압축 해제 500MiB, 단일 파일 200MiB, 파일 경로 240바이트 등)를 검사하고 ZIP과 리포트를 만든다.
4. **게임 소스는 수정하지 않는다.** 실패 시 성공한 것처럼 다른 경로로 폴백하지 않는다.

## GitHub Actions 사용

[itch.io HTML5 package](../.github/workflows/itch-package.yml) 워크플로에서

1. 게임을 `bloom-takraw/`에, Publisher를 `bloom-publisher/`에 체크아웃한다. 두 디렉터리가 **동일한 작업공간의 형제**여야 한다.
2. Publisher를 위의 전체 Git SHA로 고정한다. `main`/최신 버전 참조는 사용하지 않는다.
3. 게임 폴더에서 **동일한 `npm run build:itch`**를 실행한다.
4. ZIP을 검사하고 실행 결과물 ZIP·리포트를 GitHub Actions Artifacts에 보관한다.

PR과 main 변경 시 관련 파일이 변경되면 검증 빌드가 동작하고, **Actions → itch.io HTML5 package → Run workflow**에서도 수동 생성할 수 있다. 이 워크플로는 itch.io에 자동 업로드하지 않는다.

## 실제 itch.io에서 확인할 것

- 프로젝트 종류 HTML, ZIP에 `This file will be played in the browser` 설정
- Viewport 960×540 이상, Fullscreen 버튼, Mobile friendly, Landscape
- iframe에서 서비스워커 비활성화, 외부 CDN 요청 없이 초기 로딩, 스크롤 없는 키보드/모바일 조작
- 오디오, 저장·새로고침, 브라우저를 달리한 친구 온라인 대전, 콘솔 오류 확인

기존 `v0.15.2` 패키징 스모크에서는 Chromium 로컬 교차출처 iframe과 오프라인 CDN 차단 조건에서 동작을 확인했다. **이는 새 패키징의 itch.io 실제 Draft iframe 검수 완료를 뜻하지 않는다.** 실물 모바일 및 itch.io 페이지 안의 통합 플레이는 아직 미검증이다.

### 이전 산출물과의 동등성

Publisher 저장소의 [발배구 고정 기준선 비교](https://github.com/byh-playground/bloom-publisher/actions/runs/49085562513)는 발배구 `bf1794ab7afe9e5b7570649485eeec448454a529`에서 기존 `scripts/build-itch.mjs`와 새 Publisher가 만든 ZIP의 **115개 파일 경로·추출 내용 SHA-256이 모두 일치**함을 확인했다. ZIP 압축 메타데이터/해시는 달라도 된다.

이전 빌더는 패키저로 이전하면서 제거했다. 이후 비교 검증은 Publisher의 **불변 게임 커밋**을 기준으로 유지한다.

## 배포 정책

이 문서와 워크플로는 게임을 빌드하고 검수용 아티팩트를 제공하는 단계까지만 자동화한다. 기존 itch.io 게임 페이지의 ZIP을 교체하거나 Public으로 공개하는 것은 검수·최종 승인 후 별도 단계로 진행한다.
