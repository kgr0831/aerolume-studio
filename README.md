# Aerolume Studio — CV 기반 드론쇼 제어 시뮬레이터 (v2.0)

이미지·영상·텍스트 → **프런티어 CV 분석** → 간격 보장 편대 → **CAPT 무충돌 배정** → 5차 궤적 **해석적 안전 검증** → **서울 명소 3D 시뮬레이션** → 비행 패키지 내보내기까지 하나로 묶은 데스크톱 앱(Windows / macOS) + 웹 데모.

| 산출물 | 위치 |
| --- | --- |
| 다운로드 | **https://github.com/kgr0831/aerolume-studio/releases/tag/v2.0.0** — Windows `.exe`, macOS `.dmg`(Apple Silicon / Intel), SHA256SUMS |
| Windows 설치본 | `AerolumeStudio-2.0.0-win-x64-setup.exe` (159 MB, 코드 서명 인증서 없음 → 첫 실행 시 "추가 정보 → 실행") |
| macOS 앱 | `AerolumeStudio-2.0.0-mac-arm64.dmg` / `-mac-x64.dmg` (GitHub Actions macOS 러너에서 빌드·실행 검증, ad-hoc 서명·공증 전 → 첫 실행 시 "그래도 열기") |
| 소스 저장소 | https://github.com/kgr0831/aerolume-studio (CI: Windows·macOS 빌드 + macOS 실행 스모크 테스트) |
| 팀 서버 (SaaS 백엔드) | `server/aerolume-server.mjs` + `server/README.md` (사본: `deliverables/final/team-server/`) |
| 웹 데모 (보조) | https://kgr0831.github.io/aerolume-studio/ (같은 UI의 브라우저 빌드, CI가 배포, Edge로 열어 검증: `app/tests/web/pagecheck.mjs`) · 정적 파일 `deliverables/final/web-demo/` |
| 제안서 완성본 | `CV_기반_드론쇼_제어_시뮬레이터.docx` / `.pdf` (본문 3장 + 출처, 원본 양식 백업: `docs/archive/`) |
| 앱 소스 | `app/` (Electron 44 · React 19 · TypeScript · three.js/R3F) |
| CV 리서치 | `docs/research/CV_FRONTIER_RESEARCH.md` |
| 아키텍처 | `docs/product/ARCHITECTURE.md`, 장소 포맷 `docs/product/VENUE_FORMAT.md` |
| 디자인 | `docs/design/DESIGN_SYSTEM.md`, `docs/design/WIREFLOW.md`, 원본 HTML `docs/design/wireflow/`, Figma: https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM |
| 서울 3D 베이크 도구 | `tools/venues/bake.py` (OSM Geofabrik + SRTM) |

## 실행 · 빌드

```bash
cd app
npm install
npm run dev          # 데스크톱 앱 개발 실행
npm test             # 71개 테스트 (+ 모델 다운로드가 필요한 e2e 9개는 환경변수로 실행)
npm run web:dev      # 웹 데모 (같은 렌더러 + 브라우저 shim)
npm run web:build    # → app/web-dist (정적 호스팅 가능)
npm run build:win    # Windows NSIS 설치본 → app/dist
npm run build:mac    # macOS dmg — macOS에서 실행 (또는 .github/workflows/desktop-build.yml)
# Windows에서 macOS 앱 zip 조립 (build:win 이후):
python tools/package_mac.py <electron-v44.11.6-darwin-arm64.zip> dist/win-unpacked/resources build/icon.icns dist/AerolumeStudio-2.0.0-mac-arm64.zip
```

macOS에서 처음 실행: dmg에서 앱을 응용 프로그램 폴더로 옮겨 한 번 실행 → "확인되지 않은 개발자" 안내가 뜨면 시스템 설정 › 개인정보 보호 및 보안 › "그래도 열기". (ad-hoc 서명 앱이라 Apple 공증 전까지 이 한 번의 허용이 필요합니다. 터미널이 편하면 `xattr -cr "/Applications/Aerolume Studio.app"`도 됩니다.)
실제 모델 다운로드·추론 검증(선택): `$env:CV_E2E=1; npx vitest run tests/cv/ml.e2e.test.ts`.

## 주요 기능

- **CV 코어** (`core/cv`, `src/main/cv`): 일러스트 **외곽선·선 따기** = anime-seg 실루엣(Apache-2.0) + MangaLineExtraction 내부 선(MIT), 사진 선화 = Informative Drawings(MIT), SAM 2.1 피사체·클릭 분할, Depth Anything V2 깊이 → 입체 편대, 영상 Lucas–Kanade 추적, 고전 파이프라인(모델 없이 오프라인). 실행 장치: **네이티브 GPU(ONNX Runtime + DirectML, RTX 5060에서 선 추출 약 0.5–0.7초)** → WebGPU → WASM → classic 자동 폴백. 모델은 처음 사용할 때 내려받고 SHA-256으로 검증.
- **UI**: taste 스킬(design-taste-frontend) 기준 v2 — 딜링된 soot/lime 팔레트, 보라·그라데이션·글로우·유리 효과 제거, sharp 모서리, Pretendard + DM Mono, 실제 데이터 위주 카피 (`docs/design/DESIGN_SYSTEM.md` 첫 절).
- **쇼 엔진** (`core/show`): Poisson-disk 편대(최소 간격 보장) + Lloyd, 헝가리안 배정(CAPT), 수직 이착륙, 충돌 쌍만 깊이 레인 우회, 5차 min-jerk 궤적, 연속 시간 최소거리·속도·가속도·고도·지오펜스 해석 검증, 배터리 모델. Web Worker에서 실행.
- **서울 3D** (`core/geo`): 노들섬·여의도·잠실·반포·남산·광화문·DDP. 야간 창문·항공등·강물 반사·교량 조명, 관람객 시점, 바람 영향, **사진 한 장 → 3D 장소 복원**(Depth Anything V2 단안 깊이 → 컬러 포인트 클라우드를 촬영 시점에 배치, PLY 저장), 3DGS 스플랫(.ply/.spz/.splat) 임포트.
- **안전 · 내보내기**: PASS/WARN/FAIL 판정, 위반 타임라인, 자동 수정, 공역 참고 지도, 드론별 CSV(Skybrush 임포트 형식, ENU)·show.json·HTML 안전 리포트.
- **팀 (SaaS)**: 자체 호스팅 **팀 서버**(토큰 계정, viewer/editor/admin 역할, 서버 버전 기록, 동시 저장 충돌 409 감지) 연결, 또는 팀 공유 폴더(OneDrive·Dropbox·NAS) 워크스페이스. 저장마다 버전 기록·복원, 저장한 사람 기록, `.aerolume` 프로젝트 파일 공유/가져오기.

## 알려진 한계

- **Figma**: 처음 지정한 파일은 연결 계정이 보기 권한뿐이라 쓰기가 거부되어, 합의에 따라 새 파일(위 링크)을 정본으로 사용합니다. Starter 플랜의 월 MCP 호출 한도가 소진되어 화면은 HTML 임포트 레이어이며 프로토타입 링크는 없습니다.
- **서울 3D**: 서울 전역 공개 3D 모델은 사용하지 않았고, OSM 건물 높이 태그(약 13–30%)와 추정치로 명소 7곳을 베이크했습니다. 사진 복원은 단일 사진 단안 깊이 방식(상대 깊이를 거리 슬라이더로 보정)이며, 다중 사진 3DGS 학습은 서버급 GPU가 필요해 결과 임포트만 지원합니다.
- **macOS**: dmg는 GitHub Actions에서 빌드하고 Apple Silicon(arm64)과 Intel(x64) 러너에서 실제로 실행해 서울 데모 계획·안전 판정을 검증했습니다(`deliverables/final/mac-verification/`). Intel 러너는 GPU가 없는 VM이라 WebGL을 만들 수 없습니다(Metal 없음, SwiftShader Vulkan 초기화 실패 — 로그 `gpu-log-excerpt.txt`). 그 경우 3D 자리에 안내 화면이 뜨고 나머지 기능은 동작하는 것까지 확인했습니다. ad-hoc 서명(인증서 없이 유효한 서명, CI에서 `codesign --verify` 통과)이라 첫 실행 때 시스템 설정의 "그래도 열기" 한 번이 필요합니다. Developer ID 인증서가 생기면 `electron-builder.yml`의 `identity`와 `notarize`만 바꾸면 됩니다. 네이티브 CV의 CoreML 경로와 Intel Mac은 미검증(Intel Mac은 WebGPU로 동작).
- **웹 데모**: 본 제품은 데스크톱 앱이며, 웹 데모는 같은 화면을 브라우저에서 보여 주는 보조 빌드입니다(프로젝트는 브라우저 저장소, 내보내기는 다운로드, 네이티브 GPU 추론 없음).
- **SaaS**: 팀 서버는 단일 노드·JSON 파일 저장 방식입니다(규모가 커지면 DB로 교체). SSO·감사 로그·과금은 미구현이며, 인터넷 공개 시 HTTPS 리버스 프록시가 필요합니다.
- `.skyc` 직접 생성은 하지 않습니다(조명 바이트코드 사양 미공개) — CSV zip을 Skybrush Studio에서 임포트하세요.
- 공역 정보는 참고용 근사치입니다. 실제 비행은 드론원스톱(drone.onestop.go.kr) 승인과 현장 안전계획을 따르십시오.
