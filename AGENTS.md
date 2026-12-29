# 블룸 발 배구 작업 안내

## 기준 원문

작업 전에 [BLOOM 진입 규칙](https://github.com/byh-playground/bloom-reference/blob/main/AGENTS.md)과 아래 규칙의 관련 절을 읽고 최신 원문과 사용자 지시를 적용한다. 규칙 전문을 프로젝트 문서에 복제하지 않는다.

- [공통 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/development.html)
- [AI 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/ai-development.html)
- [프로젝트 관리·검증 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.html)
- UI 변경 시 [공통 UI/UX](https://github.com/byh-playground/bloom-reference/blob/main/rules/visual-ux.html)

## 이 저장소의 설정

- 개발 기준은 `C:\projects\bloom-takraw` 및 해당 Git 저장소의 작업 worktree다. 이전 임시 프로젝트는 삭제됐으며 실행/검사 의존성이 아니다.
- 저장소는 `byh-playground/bloom-takraw`, PR 대상은 `main`, 작업 브랜치는 `codex/` 접두사를 쓴다. 독립 worktree에서 수정하며 검증과 해당 작업에 필요한 검수 승인을 마친 PR은 머지한다.
- 효과 변경이 포함된 PR은 발동 조건과 적용 대상 등 변경한 효과 범위 전체를 확인하고, 구현자와 분리된 독립 검수자의 승인을 받은 뒤 머지한다. 버그 수정과 효과 변경을 함께 담은 PR에도 이 기준을 적용한다. 전체 검수 루프는 사용자가 명시할 때만 실행한다(AI-026).
- 원본은 `index.html` + `src/` + `styles/`다. `npm run dev`로 HTTP 실행한다. 권위 시뮬레이션 파일은 `npm run build:simulation`으로 생성한 불변 자산을 커밋한다. 배포와 태그 미리보기는 그 같은 스냅샷을 실행한다.
- 공통 기능은 `bloom-gamekit`의 기능 소유 모듈에서 직접 import한다. 핀은 `gamekit.lock.json`과 import map으로 관리한다. 게임 규칙·Rapier 어댑터·콘텐츠·표시는 이 저장소가 소유한다.
- 검사 명령은 `npm run check`, `npm test`, `npm run verify:dependencies`다. 영구 시험은 고정 사용자 흐름 `tests/user-flow.spec.js`·`tests/mobile-flow.spec.js`만 두고(부하·통계·성능 판정 금지, 180초 이내), 결과는 Git 제외 `artifacts/e2e/`에 있다. 검증 범위와 미실행을 구별해 PR에 기록한다.
- 구조와 상태 소유권은 `docs/architecture.md`, 실행 방법은 `README.md`를 따른다.
- GitHub Pages의 게시 소스는 GitHub Actions다. [Pages 워크플로](.github/workflows/pages.yml) 변경 PR에서는 PM-016에 따라 `npm run build:pages`로 만든 GameKit 브라우저 번들과 로더를 검사한다. 게시는 검증한 `main`의 dist만 사용한다. main 머지는 공개 게임에도 반영되며 별도 release 브랜치 승격 절차를 두지 않는다.
- 버전과 채널은 공통 관리 규칙 §2·§8.1을 따른다. 제품 세대는 MAJOR, 비호환 변경은 MINOR, 호환 변경은 PATCH이며 문서·CI·순수 내부 정리는 버전을 유지한다. main 푸시는 고정 커밋으로 참조한 공통 워크플로가 Nightly 태그를 발행한다. Stable은 검증·승인한 커밋에 불변 태그로 명시적으로 승격하며 Pages 배포만으로 Stable로 간주하지 않는다.
- 문서와 커밋은 한국어로 작성한다.

- 코드 포맷과 정적 검사는 BLOOM 공통 DEV-028~031을 따른다. PR 변경 파일 검사는 `BASE_SHA=<기준 커밋> node tools/check-changed.mjs`로 실행한다.
