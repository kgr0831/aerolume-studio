# CV 프런티어 리서치 — Aerolume Studio CV 코어 (2026-12-01 기준)

> 대상: 이미지·영상·텍스트 → 드론 편대 좌표(`ShapeTarget` / `ShapeSequence`)를 만드는 `src/renderer/src/core/cv`.
> 원칙: **앱 안에서 로컬로 돈다**(WebGPU → WASM → classic), **모델이 하나도 없어도 동작**, **상용 배포 가능한 라이선스가 기본값**.
> 모든 모델 id·파일 크기·라이선스는 2026-12-01에 Hugging Face API(`/api/models/<id>?blobs=true`)로 직접 확인했다. 논문 id는 arXiv API로 제목·날짜를 대조했다.

## 0. 요약

- **기본 앱 내 스택(실측 검증 완료)**: SAM 2.1 Hiera-Tiny(Apache-2.0) — 클릭 분할 + **자동 박스 프롬프트로 피사체 분할** · Depth Anything V2 Small(Apache-2.0, 단안 깊이) · 고전 피라미드 Lucas–Kanade(영상 대응) · 고전 파이프라인(Otsu/적응 임계값·모폴로지·연결요소·Suzuki–Abe·Douglas–Peucker, 모델 없음).
- **원래 1순위였던 DIS 모델(BiRefNet-lite, BEN2)은 지금 앱 안에서 못 돈다**: ORT-web 1.31(WebGPU EP)이 셰이더당 스토리지 버퍼 17개를 요구하는데 Dawn 한도가 16개(내장·외장 GPU 모두), WASM에서는 1024² 활성값이 wasm32 4 GB 힙을 넘는다(`std::bad_alloc`). 레지스트리에 옵트인(`models: { subject: 'birefnet' }`)으로만 남기고, 네이티브 ONNX Runtime 사이드카를 로드맵에 올렸다.
- **SAM은 살리언시 모델이 아니다**: 사진에서는 박스 프롬프트가 피사체를 잘 주지만, 단색 배경 그래픽(로고·도형)에서는 배경을 고른다. 그래서 `pickSubject()`가 (1) 프레임 테두리 50% 이상을 덮는 후보를 버리고 (2) 단색 배경이면 classic 마스크와 IoU ≥ 0.5일 때만 SAM을 채택한다 — 순수 함수로 단위 테스트됨.
- **프런티어지만 기본값에서 뺀 것**: SAM 3/3.1(개념 텍스트 프롬프트, SAM License·게이트·인코더 ~1 GB), Depth Anything 3(any-view, ONNX는 있으나 transformers.js 전처리 미지원), MoGe-2/3(메트릭 포인트맵, 커스텀 러너 필요), CoTracker3(CC-BY-NC), TAPNext/SEA-RAFT/MEMFOF(공식 ONNX 없음), VGGT/π³/MapAnything/AnySplat(장소 3D 복원, 서버 GPU급).
- **라이선스 함정**: RMBG-2.0(CC-BY-NC, 게이트), RMBG-1.4(Bria 상용계약 필요), Depth Anything V2 Base/Large(CC-BY-NC), CoTracker3(CC-BY-NC), MASt3R(CC-BY-NC-SA), ISNet ONNX 카드(AGPL-3.0), VGGT 원본 체크포인트(비상업, 상용은 별도 `VGGT-1B-Commercial`). 코드에서 `commercial: false` 모델은 `allowNonCommercial: true` 없이는 **로드 자체를 거부**한다(테스트됨).
- **이 PC 실측**: Electron WebGPU에서 사진 1장 피사체+깊이 **RTX 5060 230 ms / AMD 내장 GPU 886 ms**(웜), 클릭 재분할 120–175 ms. 단, Chromium은 기본으로 **내장 GPU를 고른다** → 메인 프로세스에 `force_high_performance_gpu` 스위치 권고(§5).

## 1. 제품 요구 → CV 과제

| 제품 기능 | CV 과제 | 출력(계약) |
| --- | --- | --- |
| 로고/사진 → 편대 | 전경 분할(피사체/투명도/임계값), 윤곽 | `mask`, `contours`, `points(w=1 윤곽)` |
| "이 부분만" 클릭 | 프롬프트 분할 | 같은 출력, 클릭 부품만 |
| 입체 편대(volume) | 단안 깊이/기하 → z | `points[].z ∈ [-0.5,0.5]` |
| 라인아트 쇼 | 엣지/선화 | 획 위 블루노이즈 점 |
| 영상 → 애니메이션 쇼 | 프레임별 분할 + 시간 대응 | `ShapeSequence.frames`, `tracks` |
| 텍스트/SVG | 래스터화 + classic | `textToTarget`, `svgToTarget` |
| 서울 명소 3D(옵션) | 사진 → 3DGS 장소 복원 | `.spz` (Spark 렌더러, 이미 의존성에 있음) |

## 2. 지형도 (2024–2026)

표기: **앱 내** = Electron 렌더러(WebGPU/WASM)에서 지금 실행 가능한가. 크기는 선택한 dtype의 ONNX 가중치.

### 2.1 프롬프트/자동/개념 분할

| 방법 | 연도 | 과제 | 우리에게 주는 것 | 앱 내? | 라이선스 | 모델 id / 크기 |
| --- | --- | --- | --- | --- | --- | --- |
| [SAM 2 / 2.1](https://arxiv.org/abs/2408.00714) | 2024 | 점·박스 프롬프트 이미지/영상 분할 | 클릭으로 부품 선택, 영상 메모리 전파 | **예**(이미지) — transformers.js `Sam2Model` | Apache-2.0 ([facebook/sam2.1-hiera-tiny](https://huggingface.co/facebook/sam2.1-hiera-tiny)) | `onnx-community/sam2.1-hiera-tiny-ONNX` 인코더 fp16 67 MB + 디코더 10.5 MB (fp32 134+21 MB) |
| [EdgeTAM](https://arxiv.org/abs/2501.07256) | 2025 | 온디바이스 SAM 2 | 같은 API로 더 가벼움 | 예 — `EdgeTamModel` | Apache-2.0 | `onnx-community/EdgeTAM-ONNX` 인코더 fp16 9.7 MB + 디코더 10.5 MB |
| [SAM 3](https://arxiv.org/abs/2511.16719) (ICLR 2026) | 2025 | **개념 분할**(명사구·예시로 모든 인스턴스) | "모든 드론/모든 사람" 같은 텍스트 선택 | 부분 — `Sam3TrackerModel`은 점/박스만, 텍스트 경로는 transformers.js 미지원 | SAM License(상용 허용·제한 조항·게이트) | `onnx-community/sam3-tracker-ONNX` 인코더 fp16 935 MB / q4f16 296 MB |
| [SAM 3.1](https://huggingface.co/facebook/sam3.1) | 2026-03 | SAM 3 + 객체 멀티플렉싱(영상 처리량↑) | 다객체 영상 추적 | 아니오(PyTorch, 게이트) | SAM License | — |
| [EfficientSAM](https://arxiv.org/abs/2312.00863) | 2023 | 경량 SAM | 경량 대안 | ONNX 별도 변환 필요 | Apache-2.0 | — |
| [EdgeSAM](https://arxiv.org/abs/2312.06660) | 2023 | 경량 SAM(모바일) | 경량 대안 | ONNX 별도 | S-Lab License(비상업 조항 — 원문 확인 필요) | — |
| SlimSAM | 2023 | SAM 1 가지치기 | 아주 작음(구세대 품질) | 예 — `SamModel` | Apache-2.0 | `Xenova/slimsam-77-uniform` fp16 12+8.6 MB |

### 2.2 피사체/배경 분리 (DIS · 매팅 · 살리언시)

| 방법 | 연도 | 과제 | 우리에게 주는 것 | 앱 내? | 라이선스 | 모델 id / 크기 |
| --- | --- | --- | --- | --- | --- | --- |
| [BiRefNet](https://arxiv.org/abs/2401.03407) (CAAI AIR 2024) | 2024 | 고해상도 이분 분할(DIS) | 사진에서 피사체 실루엣, 머리카락 수준 경계 | **아니오(실측)** — ORT-web WebGPU 셰이더 한도(17>16), WASM 메모리 초과. 네이티브 ORT(Node CPU)에서는 IoU 1.000 | MIT | `onnx-community/BiRefNet_lite-ONNX` fp16 114.5 MB / fp32 224 MB, 1024²; 풀모델 `BiRefNet-ONNX` fp16 490 MB |
| [BEN2](https://arxiv.org/abs/2501.06230) | 2025 | 신뢰도 기반 매팅 DIS | 경계 품질↑ 대안 | **아니오(실측)** — WebGPU 버퍼 생성 실패 | MIT | `onnx-community/BEN2-ONNX` fp16 219 MB |
| [RMBG-2.0](https://huggingface.co/briaai/RMBG-2.0) | 2024 | BiRefNet + Bria 데이터 | 품질 최상급 | 기술적으로 예 | **CC-BY-NC-4.0 + 게이트(토큰 필요)** — 상용 불가 | `briaai/RMBG-2.0` q4f16 234 MB |
| RMBG-1.4 | 2023 | 배경 제거 | — | 예 | **Bria 라이선스(상용 계약 필요)** | `briaai/RMBG-1.4` fp16 88 MB |
| ISNet (IS-Net) | 2022 | DIS | — | 예 | **ONNX 카드 AGPL-3.0** | `onnx-community/ISNet-ONNX` |
| MODNet | 2020 | 인물 매팅 | 인물 전용 초경량 | 예 | Apache-2.0 | `Xenova/modnet` fp16 13 MB |

### 2.3 단안 깊이 / 기하 (2D → 입체 편대)

| 방법 | 연도 | 과제 | 우리에게 주는 것 | 앱 내? | 라이선스 | 모델 id / 크기 |
| --- | --- | --- | --- | --- | --- | --- |
| [Depth Anything V2](https://arxiv.org/abs/2406.09414) | 2024 | 상대 깊이(디스패리티) | 실루엣 내부 z 부조(relief) | **예** — `depth-estimation` | Small **Apache-2.0** / Base·Large **CC-BY-NC-4.0** | `onnx-community/depth-anything-v2-small` fp16 49.6 MB, q8 27 MB, q4f16 19 MB; base fp16 195 MB(NC) |
| [Depth Anything 3](https://arxiv.org/abs/2511.10647) (ICLR 2026) | 2025 | any-view 깊이+레이(포즈 포함), VGGT 대비 포즈 +35.7% | 다장 사진 → 일관 기하, 단안도 DA2 이상 | 부분 — `onnx-community/depth-anything-v3-small`(Apache-2.0, fp32 105 MB)이 있으나 전처리 설정 없음 → 커스텀 러너 필요 | Small/Base Apache-2.0, Large/Giant CC-BY-NC | 위 |
| [Depth Pro](https://arxiv.org/abs/2410.02073) | 2024 | 메트릭 깊이·초점거리 | 절대 스케일 | 무거움(q4f16 600 MB, fp16 1.9 GB) | Apple 라이선스(apple-ascl) — 상용 전 법무 검토 | `onnx-community/DepthPro-ONNX` |
| [MoGe-2](https://arxiv.org/abs/2507.02546) (NeurIPS 2025) | 2025 | 메트릭 포인트맵 + 노멀 | **볼륨 편대용 3D 점 + 표면 노멀** | 부분 — 저자 공식 ONNX `Ruicheng/moge-2-vits-normal-onnx`, transformers.js 미지원(onnxruntime-web 직접 호출 필요) | MIT | ViT-S/B/L |
| [MoGe-3](https://arxiv.org/abs/2607.17967) (NeurIPS 2026) | 2026 | 희소 볼륨 정제로 미세 디테일 | 최상급 디테일 | 아니오(ViT-L 370M / ViT-G 1.25B) | (리포 확인 필요) | — |

### 2.4 포인트 추적 / 옵티컬 플로 (영상 드론 정체성 유지)

| 방법 | 연도 | 과제 | 우리에게 주는 것 | 앱 내? | 라이선스 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| [CoTracker3](https://arxiv.org/abs/2410.11831) (ICCV 2025) | 2024 | 조밀 점 추적(온라인/오프라인) | 가림에도 강한 장기 트랙 | 아니오(공식 ONNX 없음) | **CC-BY-NC-4.0** | 상용 불가 |
| [BootsTAP](https://arxiv.org/abs/2402.00847) / [TAPNext](https://arxiv.org/abs/2504.05579) (ICCV 2025) / TAPNext++ ([2604.10582](https://arxiv.org/abs/2604.10582)) | 2024–26 | 온라인 TAP(다음 토큰 예측) | 프레임 단위 온라인 추적 SOTA | 아니오(JAX/PyTorch, ONNX 없음) | google-deepmind/tapnet 리포(라이선스 원문 확인 필요) | 서버/오프라인 변환 후보 |
| [SEA-RAFT](https://arxiv.org/abs/2405.14793) (ECCV 2024) | 2024 | 2프레임 플로 | 조밀 플로로 점 이송 | 아니오(ONNX 변환 필요) | BSD-3(리포 기준) | 변환 후보 1순위 |
| [MEMFOF](https://arxiv.org/abs/2506.23151) (ICCV 2025) | 2025 | 3프레임 플로, 1080p 2.09 GB | 고해상도 플로 | 아니오 | 리포 확인 필요 | — |
| **피라미드 Lucas–Kanade (Bouguet)** | 고전 | 희소 추적 | 모델 없이 즉시, 결정적 | **예(구현됨)** | — | FB 검사 + 모멘트 폴백 |

### 2.5 엣지 / 선화 / 벡터화

| 방법 | 연도 | 과제 | 앱 내? | 라이선스 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [TEED](https://arxiv.org/abs/2308.06468) (ICCVW 2023) | 2023 | 58K 파라미터 엣지 검출 | 변환 필요(커뮤니티 ONNX 미검증) | 코드 MIT, 학습셋 BIPED 비상업 주의 | 차기 라인아트 후보 |
| DexiNed / LDC | 2020–22 | 학습 엣지 | OpenCV zoo ONNX(`opencv/edge_detection_dexined`) | 리포 확인 | — |
| Informative Drawings (선화 생성) | 2022 | 사진→선화 | 커뮤니티 ONNX | 리포 확인 | 스타일 선화 |
| **Canny (구현됨)** | 고전 | 엣지 | **예** | — | Otsu 자동 임계값 + 히스테리시스, 피사체 마스크 안으로 제한 |

### 2.6 장소 3D 복원 (노들섬 등 사진 → 3DGS, 옵션 파이프라인)

| 방법 | 연도 | 과제 | 앱 내? | 라이선스 | 비고 |
| --- | --- | --- | --- | --- | --- |
| [3D Gaussian Splatting](https://arxiv.org/abs/2308.04079) | 2023 | 최적화 기반 3DGS | 아니오(학습 수십 분, CUDA) | 원 구현 비상업(Inria) — gsplat 등 대체 구현 사용 | 품질 기준선 |
| [Splatfacto-W](https://arxiv.org/abs/2407.12306) | 2024 | 관광 사진(조명·가림 다양)용 3DGS | 아니오 | Apache-2.0(nerfstudio) | **노들섬 인터넷 사진에 적합** |
| [VGGT](https://arxiv.org/abs/2503.11651) (CVPR 2025) | 2025 | 피드포워드 포즈·깊이·포인트맵 | 아니오(1B) | 원본 비상업, [`VGGT-1B-Commercial`](https://huggingface.co/facebook/VGGT-1B-Commercial) 별도(게이트) | SfM 대체 |
| [π³](https://arxiv.org/abs/2507.13347) | 2025 | 기준 뷰 없는 순열 등변 기하 | 아니오 | 리포 확인 | VGGT보다 빠름(57 FPS 보고) |
| [MapAnything](https://arxiv.org/abs/2509.13414) | 2025 | 메트릭 피드포워드 복원(12+ 과제) | 아니오 | Apache-2.0(논문 기준) | 메트릭 스케일 장소 정합 |
| [MASt3R](https://arxiv.org/abs/2406.09756) | 2024 | 3D 정합 매칭 | 아니오 | **CC-BY-NC-SA** | 상용 불가 |
| [AnySplat](https://arxiv.org/abs/2505.23716) (SIGGRAPH Asia 2025) | 2025 | 무보정 다장 → 3DGS 한 번에 | 아니오(서버 GPU) | MIT ([lhjiang/anysplat](https://huggingface.co/lhjiang/anysplat)) | **장소 복원 1순위 후보** |
| [Wild3R](https://arxiv.org/abs/2606.11894) | 2026 | 비제약 희소 사진 모음 → 3DGS | 아니오 | 확인 필요 | AnySplat 기반, 관광 사진 대응 |
| [SPZ](https://github.com/nianticlabs/spz) / SPZ 4 | 2024/2026-05 | 압축 스플랫 포맷(PLY 대비 ~10×) | 렌더는 예 — [Spark](https://github.com/sparkjsdev/spark)(`@sparkjsdev/spark` 이미 의존성) | MIT | Spark 쓰기 지원 버전은 SPZ 3로 보고됨 |

## 3. 선택한 앱 내 스택과 근거

| 역할 | 선택 | 근거 | 대안(교체 지점) |
| --- | --- | --- | --- |
| 클릭 분할(`prompt`) | **SAM 2.1 Hiera-Tiny** WebGPU fp16 78 MB / WASM fp32 156 MB | Apache-2.0, transformers.js `Sam2Model`, 이미지 임베딩 캐시로 두 번째 클릭부터 디코더만(실측 120–175 ms) | EdgeTAM(20 MB), SAM 3 tracker(q4f16 296 MB, SAM License) |
| 피사체(`subject`, `auto`) | **같은 SAM 2.1 + 3% 안쪽 전체 박스 프롬프트 → `pickSubject()`** | 모델 하나로 두 역할(다운로드 78 MB). 사진에서 매팅급 실루엣(인물 사진 실측), 그래픽은 classic로 라우팅 | BiRefNet-lite/BEN2(MIT) — ORT-web 수정 또는 네이티브 사이드카 후 `models.ts` 한 줄 |
| 깊이(`depth: true`) | **Depth Anything V2 Small** WebGPU fp16 50 MB / WASM q8 27 MB | 상용 가능한 유일한 DA2 크기, 파이프라인 지원, WebGPU 웜 64 ms(RTX 5060) | NC 옵트인 `depth-hq-nc`(DA2 Base), 차기: DA3-Small(Apache) 커스텀 러너, MoGe-2 ViT-S(MIT) |
| 영상 대응 | **피라미드 LK + 전후방 검사 + 마스크 모멘트 폴백 + 탐욕 1:1 연관** | 상용 가능한 학습 트래커가 ONNX로 없음(CoTracker3 NC, TAPNext/SEA-RAFT ONNX 없음). 결정적·오프라인 | SEA-RAFT ONNX 변환 → `track.ts`의 `predict()`만 교체 |
| 시간 평활 | 3프레임 다수결 마스크 + 트랙 따라 z 3탭 평활 + 공통 정규화 박스·격자 간격 | 프레임 깜박임·깊이 떨림이 드론쇼에서 가장 눈에 띔 | — |
| classic(항상) | 배경색 거리 Otsu / Bradley 적응 임계값, 열기·닫기, 연결요소(모든 유의 부품 유지), 핀홀 채우기, Suzuki–Abe 윤곽 계층, Douglas–Peucker, Canny | C 엔진(`engine/src/cv`)의 아이디어를 TS로 이식·확장(가장 큰 부품만 → 모든 글자·구멍 유지, 극성 자동) | — |

장치 순서: 어댑터가 있으면 WebGPU(`shader-f16` 있으면 fp16) → 실패 시 같은 모델을 WASM → 그래도 실패하면 classic. 실패 사유는 `meta.pipeline`에 기록된다(예: `subject:classic (birefnet unavailable: …)`).
**백엔드 오염 대응**: 실측 결과 ORT 실행이 한 번 실패하면(WebGPU 셰이더 한도, WASM bad_alloc) 같은 JS 영역의 이후 세션이 모두 실패한다. 그래서 실패한 장치는 그 워커에서 다시 쓰지 않고, 워커가 `recycle` 플래그를 보내면 메인 스레드가 유휴 시점에 워커를 새로 만든다(영상 세션 중에는 미룸).

## 4. 이 스택이 여는 기능

1. **자동 실루엣**(`auto`): 투명 PNG면 알파, 아니면 (캐시돼 있으면) SAM 자동 박스 + `pickSubject`, 아니면 classic. 자동 모드는 *다운로드를 유발하지 않는다* — 온보딩의 `preloadModels(['sam','depth'])`로 받는다.
2. **클릭으로 부분 선택**(`prompt`): 양/음 클릭 → SAM 2.1. 모델이 없으면 classic 마스크에서 클릭한 부품만 남긴다.
3. **입체 편대**: 깊이 → `z ∈ [-0.5,0.5]`(마스크 내부 2–98 퍼센타일로 강건 정규화, 가까울수록 +).
4. **윤곽/채우기/볼륨 모두 지원하는 점 구름**: 윤곽 위 s/2 간격 점(w=1) + 육각 격자 내부 점(w=0.15–1, 내부 디테일 엣지 가중) — 총량은 `maxPoints`(기본 2만) 이하로 간격을 풀어서 결정.
5. **라인아트**(`lineart`): 피사체 내부 Canny + 외곽선, 블루노이즈(포아송 디스크) 샘플.
6. **영상 → 시퀀스**: 렌더러에서 `<video>` seek + `createImageBitmap` 디코드(코덱 = Chromium), 프레임별 분할, LK 대응으로 `tracks`, 클릭 프롬프트는 LK로 다음 프레임에 운반해 SAM 재프롬프트.
7. **텍스트/SVG**: 한글 폰트 폴백 스택(Pretendard → Noto Sans KR → 맑은 고딕 → Apple SD 고딕) 렌더 후 classic.
8. **모델 관리 화면**: `cvCapabilities()`(WebGPU 여부·어댑터·모델별 크기/캐시/라이선스), `preloadModels()`(진행률).

## 5. 실측 검증 (이 PC: Windows 11, RTX 5060 Laptop 8 GB + AMD Radeon 내장 GPU, Electron 44)

| 검증 | 방법 | 결과 |
| --- | --- | --- |
| 순수 로직 26건 | `npx vitest run tests/cv` (합성 이미지·텍스처) | 통과 — Otsu/적응/모폴로지/연결요소, Suzuki–Abe 계층·구멍·1px 선, DP, 정규화·종횡비·y 위, 윤곽/내부 가중치·상한, 깊이→z, 라인아트 블루노이즈 간격, `pickSubject`, LK(서브픽셀·11 px 이동 오차 < 0.15 px), 연관·트랙 연결, 움직이는 원판 시퀀스 |
| 실제 모델(Node CPU) 6건 | `$env:CV_E2E=1; npx vitest run tests/cv/ml.e2e.test.ts` — 워커와 **같은 `runtime.ts`** | 통과: 정사각형 subject → SAM 후보 검사 후 classic 채택 IoU **1.000**; 클릭 SAM IoU **0.936**, 두 번째 클릭 ~100 ms; 인물 사진 subject+깊이 1.4 s, 전경 51.8 %, 19,335점, z −0.5…0.5; BiRefNet(WASM 빌드 없음) → 사유와 함께 classic; NC 모델 거부; 캐시 보고 |
| Electron WebGPU(실제 `runtime.ts`) | 숨김 BrowserWindow, 기본 GPU / `force_high_performance_gpu` | AMD 내장: 사진 subject+깊이 첫 4.1 s / 웜 **886 ms**, 클릭 174 ms. RTX 5060: 첫 1.4 s / 웜 **230 ms**, 클릭 121 ms. 정사각형 IoU 1.0, 워커 재활용 불필요 |
| **빌드된 앱 번들**(Vite 기본 워커 설정, 실제 `index.ts` → 모듈 워커) | Electron, RTX 5060 | `cvCapabilities` 정상, `textToTarget('드론 쇼 2026')` 68 ms·17,079점·윤곽 12, `preloadModels` 진행률, `auto`+깊이 482 ms, 클릭 137 ms, 라인아트 204 ms, 중단 → `AbortError`, `analyzeVideo(motion.mp4, 20프레임)` 2.6 s·트랙 1,065개 전부 전 구간 |
| 모델별 호환(Electron) | 모델·장치별 단독 프로세스 | SAM 2.1 tiny: WebGPU ✓(내장·외장), WASM ✓(10 s). DA2 Small: WebGPU ✓, WASM ✓. **BiRefNet-lite: WebGPU ✗**(스토리지 버퍼 17 > 16, 그래프 최적화 끄기·fp32·ORT-web 1.31.1 단독 모두 동일), **WASM ✗**(fp32·fp16 모두 bad_alloc). **BEN2: WebGPU ✗**(BufferManager 버퍼 생성 실패) |
| 캐시·오프라인 | Electron `file://` | `isSecureContext=true`, Cache API 동작 → 모델 재시작 후 유지. Vite가 ORT wasm(26 MB)을 번들 자산으로 내보냄 → 런타임은 CDN 불필요, 모델만 최초 1회 다운로드 |

**조치/권고(다른 담당 영역)**
- 메인 프로세스: `app.commandLine.appendSwitch('force_high_performance_gpu')` — 듀얼 GPU 노트북에서 Chromium은 `powerPreference`를 무시하고 내장 GPU를 고른다(실측: 4배 느림).
- CSP는 이미 `huggingface.co`, `*.hf.co`, `cdn.jsdelivr.net`, `wasm-unsafe-eval`, `worker-src 'self' blob:`을 허용 — 그대로 유지 필요.

## 6. 로드맵 — 서버/오프라인 도구가 필요한 것

| 단계 | 항목 | 형태 | 이유 |
| --- | --- | --- | --- |
| v2.1 | **네이티브 ORT 사이드카**(Electron `utilityProcess` + onnxruntime-node DirectML/CoreML)로 BiRefNet/BEN2 DIS 실행 — Node CPU에서 BiRefNet-lite IoU 1.000 확인됨 | 앱 내(네이티브) | 사진 피사체 경계 품질 최상, ORT-web 한도 우회 |
| v2.1 | DA3-Small(Apache) 커스텀 러너, MoGe-2 ViT-S(MIT) 메트릭 포인트맵+노멀 | 앱 내(onnxruntime-web 직접) | 볼륨 편대 품질↑, 노멀로 표면 법선 방향 조명 |
| v2.1 | SEA-RAFT(BSD-3) ONNX 변환 → `predict()` 교체 | 오프라인 변환 + 앱 내 | 텍스처 없는 영역 대응↑ |
| v2.1 | EdgeTAM으로 영상 프롬프트 메모리 전파 | 앱 내 | SAM 2식 비디오 메모리(현재는 LK로 클릭 운반) |
| v2.2 | SAM 3/3.1 개념 프롬프트("사람", "로고 글자") | 로컬 Python 사이드카 또는 서버(SAM License 준수, 게이트 승인 필요) | 텍스트 개념 분할은 transformers.js 미지원, 인코더 ~1 GB |
| v2.2 | 장소 복원: 사진 수십 장 → AnySplat(MIT) 또는 VGGT-Commercial/MapAnything 포즈 → Splatfacto-W 정제 → `.spz` | 서버 GPU 배치 작업(오프라인 도구) | 1B급 모델·3DGS 최적화는 8 GB 노트북 GPU로 비현실적 |
| 보류 | CoTracker3, MASt3R, RMBG-2.0, DA2 Base/Large | 연구용만 | 비상업 라이선스 |

## 7. 출처

- 논문: [SAM 2](https://arxiv.org/abs/2408.00714) · [SAM 3](https://arxiv.org/abs/2511.16719) · [EdgeTAM](https://arxiv.org/abs/2501.07256) · [EfficientSAM](https://arxiv.org/abs/2312.00863) · [EdgeSAM](https://arxiv.org/abs/2312.06660) · [BiRefNet](https://arxiv.org/abs/2401.03407) · [BEN](https://arxiv.org/abs/2501.06230) · [Depth Anything V2](https://arxiv.org/abs/2406.09414) · [Depth Anything 3](https://arxiv.org/abs/2511.10647) · [Depth Pro](https://arxiv.org/abs/2410.02073) · [MoGe-2](https://arxiv.org/abs/2507.02546) · [MoGe-3](https://arxiv.org/abs/2607.17967) · [VGGT](https://arxiv.org/abs/2503.11651) · [π³](https://arxiv.org/abs/2507.13347) · [MapAnything](https://arxiv.org/abs/2509.13414) · [MASt3R](https://arxiv.org/abs/2406.09756) · [AnySplat](https://arxiv.org/abs/2505.23716) · [Wild3R](https://arxiv.org/abs/2606.11894) · [3DGS](https://arxiv.org/abs/2308.04079) · [Splatfacto-W](https://arxiv.org/abs/2407.12306) · [CoTracker3](https://arxiv.org/abs/2410.11831) · [BootsTAP](https://arxiv.org/abs/2402.00847) · [TAPNext](https://arxiv.org/abs/2504.05579) · [TAPNext++](https://arxiv.org/abs/2604.10582) · [SEA-RAFT](https://arxiv.org/abs/2405.14793) · [MEMFOF](https://arxiv.org/abs/2506.23151) · [TEED](https://arxiv.org/abs/2308.06468)
- 모델 카드/리포: [onnx-community/BiRefNet_lite-ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) · [onnx-community/BEN2-ONNX](https://huggingface.co/onnx-community/BEN2-ONNX) · [onnx-community/sam2.1-hiera-tiny-ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX) · [onnx-community/EdgeTAM-ONNX](https://huggingface.co/onnx-community/EdgeTAM-ONNX) · [onnx-community/sam3-tracker-ONNX](https://huggingface.co/onnx-community/sam3-tracker-ONNX) · [facebook/sam3](https://huggingface.co/facebook/sam3) · [facebook/sam3.1](https://huggingface.co/facebook/sam3.1) · [onnx-community/depth-anything-v2-small](https://huggingface.co/onnx-community/depth-anything-v2-small) · [onnx-community/depth-anything-v2-base](https://huggingface.co/onnx-community/depth-anything-v2-base) · [onnx-community/depth-anything-v3-small](https://huggingface.co/onnx-community/depth-anything-v3-small) · [onnx-community/DepthPro-ONNX](https://huggingface.co/onnx-community/DepthPro-ONNX) · [Ruicheng/moge-2-vits-normal-onnx](https://huggingface.co/Ruicheng/moge-2-vits-normal-onnx) · [briaai/RMBG-2.0](https://huggingface.co/briaai/RMBG-2.0) · [onnx-community/ISNet-ONNX](https://huggingface.co/onnx-community/ISNet-ONNX) · [Xenova/modnet](https://huggingface.co/Xenova/modnet) · [facebook/VGGT-1B-Commercial](https://huggingface.co/facebook/VGGT-1B-Commercial) · [lhjiang/anysplat](https://huggingface.co/lhjiang/anysplat) · [facebook/cotracker3](https://huggingface.co/facebook/cotracker3) · [nianticlabs/spz](https://github.com/nianticlabs/spz) · [sparkjsdev/spark](https://github.com/sparkjsdev/spark) · [microsoft/MoGe](https://github.com/microsoft/moge) · [SAM 3.1 출시 보도](https://gigazine.net/gsc_news/en/20260331-meta-releasing-sam-3-1) · [Roboflow SAM 3 라이선스 요약](https://roboflow.com/model-licenses/segment-anything-3)
