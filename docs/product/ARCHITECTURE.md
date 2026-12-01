# Aerolume Studio — 제품 아키텍처 v2 (상용판)

> 기존 제안서(`CV_기반_드론쇼_제어_시뮬레이터.docx`)의 목표 — 이미지·영상 → CV 분석 → N대 편대 좌표 → 목표 배정 → 충돌 회피 경로 → 3D 검증 — 를 그대로 계승하고,
> 실제 드론쇼 기획사·엔지니어가 쓰는 **데스크톱 앱(Windows/macOS)** 으로 재설계한다. Unity·C CLI·CSV 파일 연동 구조(v1)는 폐기하고
> 단일 Electron 앱 안에서 GPU 추론과 3D 시뮬레이션을 수행한다. v1의 검증된 아이디어(5차 다항식 동기 구간, 레인 재계획, Chamfer 평가)는 엔진에 이식한다.

## 1. 제품 정의

| 사용자 | 하는 일 | 앱이 주는 것 |
| --- | --- | --- |
| 쇼 디자이너 | 로고·사진·영상을 드론 편대로 | 프런티어 CV로 자동 실루엣/깊이/색 추출 → 편대 생성 |
| 플라이트 엔지니어 | 안전·동역학 검증 | 연속 시간 최소거리·속도·가속도 검사, 위반 타임라인, 배터리 마진 |
| 기획/영업 | 서울 명소에서의 시각화 | 노들섬·여의도·잠실 등 3D 장소 위 실시간 렌더, 관람객 시점 |
| 운영 | 실제 비행 패키지 | Skybrush `.skyc` / 드론별 CSV / 안전 리포트 내보내기 |

"SaaS" 요소: 워크스페이스(프로젝트 목록·버전), 팀 공유용 내보내기, 데모 모드(샘플 프로젝트 원클릭). 계정/클라우드 동기화는 v2.1 범위(로컬 우선 설계, `ProjectStore` 인터페이스로 교체 가능).

## 2. 런타임 구조

```
Electron main (Node)          ─ 창/메뉴/파일 다이얼로그/프로젝트 저장(userData)/내보내기/자동 업데이트 자리
  │ IPC (preload, contextIsolation)
Renderer (React 19 + TS)
  ├─ ui/            디자인 시스템 컴포넌트 (Figma 와이어플로우 기준)
  ├─ screens/       Home · Studio(Create) · Formation · Timeline · Simulate(Seoul) · Safety · Export
  ├─ scene/         R3F 3D: 드론 InstancedMesh + Bloom, 장소 지오메트리, 3DGS(Spark) 스플랫
  ├─ core/cv/       CV 코어 (Web Worker, WebGPU→WASM→classic 폴백)       ← CV 담당
  ├─ core/show/     편대 샘플링·배정·경로·검증·지표 (순수 TS, Worker 가능)  ← 엔진
  ├─ core/geo/      장소 로딩, 위경도↔로컬 미터 변환
  └─ shared/types.ts  모듈 간 계약 (src/shared/types.ts)
src/renderer/public/venues/  베이크된 서울 명소 3D (OSM Geofabrik + SRTM 지형)   ← 서울 3D 담당
```

- 모든 CV 추론은 **로컬**(오프라인 가능). 모델은 최초 사용 시 내려받아 캐시, 모델 없이도 classic 파이프라인으로 동작.
- 계산 결과는 `ShowPlan` 하나로 수렴하며 3D 재생·검증·내보내기가 같은 수식(quintic)을 공유한다.

## 3. 모듈 계약

`src/shared/types.ts`가 유일한 계약이다. 요약:

- CV: `analyzeImage(src, opts) → ShapeTarget`, `analyzeVideo(src, opts) → ShapeSequence`
- Show: `buildFormation(target, N, mode, box) → Formation`, `planShow(keyframes, limits, timing) → ShowPlan`, `evaluate(plan) → ShowMetrics`, `sample(plan, t) → positions/colors`
- Geo: `loadVenue(id) → { venue, geometry }`
- Export: `.skyc`(Skybrush), `drones/*.csv`, `report.html`

## 4. 플랫폼·배포

electron-builder: Windows NSIS `.exe`(x64), macOS `.dmg`(arm64+x64, GitHub Actions의 macOS 러너에서 빌드). WebGPU는 Chromium 내장(Win D3D12 / mac Metal).
