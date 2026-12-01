# CV 프런티어 리서치 — Aerolume Studio CV 코어 (2026-12-01 기준)

> 대상: 이미지·영상·텍스트 → 드론 편대 좌표(`ShapeTarget` / `ShapeSequence`)를 만드는 `src/renderer/src/core/cv`.
> 원칙: **앱 안에서 로컬로 돈다**(WebGPU → WASM → classic), **모델이 하나도 없어도 동작**, **상용 배포 가능한 라이선스가 기본값**.
> 모든 모델 id·파일 크기·라이선스는 2026-12-01에 Hugging Face API(`/api/models/<id>?blobs=true`)로 직접 확인했다. 논문 id는 arXiv API로 제목·날짜를 대조했다.

## 0. 요약

- **기본 앱 내 스택(실측 검증 완료)**: SAM 2.1 Hiera-Tiny(Apache-2.0) — 클릭 분할 + **자동 박스 프롬프트로 피사체 분할** · Depth Anything V2 Small(Apache-2.0, 단안 깊이) · 고전 피라미드 Lucas–Kanade(영상 대응) · 고전 파이프라인(Otsu/적응 임계값·모폴로지·연결요소·Suzuki–Abe·Douglas–Peucker, 모델 없음).
- **외곽선 품질 + 네이티브 GPU(2026-12 2차)**: 라인아트 = **anime-seg 실루엣(Apache-2.0) → 서브픽셀 외곽 루프** + **MangaLineExtraction(MIT) 내부 선**(사진은 Informative Drawings). 메인 프로세스의 **ONNX Runtime for Node + DirectML**로 RTX 5060에서 실행(브라우저 WebGPU 대비 약 3배, 추론만 4–8배), 없으면 같은 모델을 WebGPU/WASM, 그다음 고전. 자세히 §8.
- **선 따기(라인아트, 2026-12 추가)**: 사용자가 원하는 것은 분할이 아니라 *그림의 선을 드론이 그리는 것*. 잉크 선이 있는 일러스트(애니·만화·로고)는 **모델 없이** 블랙 톱햇(어두운 가는 구조) + 잉크가 어두운 면과 붙은 경계 → 히스테리시스 → Zhang–Suen 세선화 → 가지 제거 → 교차수(crossing number) 그래프 추적으로 **열린/닫힌 폴리라인**을 얻고 호 길이 등간격으로 샘플한다(채움 점 없음). 사진은 학습형 **Informative Drawings `contour`**(MIT, 8.6 MB)로 선화를 만든 뒤 같은 후처리. `auto`는 일러스트(팔레트 집중 + 평탄 + 잉크 비율)를 감지하면 라인아트로 간다.
- **"sam unavailable: Failed t…" 원인(재현됨)**: transformers.js가 ORT 런타임(wasm+glue)을 **cdn.jsdelivr.net**에서 받도록 설정한다. 그 요청이 실패하면 SAM·깊이 등 *모든* 모델이 함께 실패했고, 네트워크 오류를 장치 고장으로 오인해 WebGPU/WASM을 모두 "broken" 처리 → 같은 분석에서 깊이도 시도조차 안 됨(= "평면"). 수정: 프로덕션 번들에 이미 들어 있는 ORT wasm 사용(CDN 요청 0건 확인), 네트워크 오류는 장치 탓으로 돌리지 않음, 원문 오류 대신 짧은 한국어 사유 `meta.warning`.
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

### 2.5 선화 추출 / 엣지 (라인아트 쇼)

| 방법 | 연도 | 과제 | 앱 내? | 라이선스 | 모델 id / 크기 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| [Informative Drawings](https://github.com/carolineec/informative-drawings) (Chan·Durand·Isola, CVPR 2022) | 2022 | 사진 → 선화(contour / anime / opensketch 스타일) | **예(실측)** — onnxruntime-web 1.31.1 WebGPU, RTX 5060 2.0 s(다운로드 포함), Node CPU 1.5 s | MIT(코드·가중치) | [`ipsilondev/informative-drawings-onnx`](https://huggingface.co/ipsilondev/informative-drawings-onnx) `contour.onnx` fp16 가중치·fp32 입출력 8.6 MB, 동적 H·W(8의 배수). SHA-256 `df4e518f…` 확인 | **채택(사진 라인아트)**. 동일 해시의 독립 변환본 [`hironow/informative-drawings-anime-ONNX`](https://huggingface.co/hironow/informative-drawings-anime-ONNX)(MIT) 존재 |
| 같은 모델 `anime` 스타일 | 2022 | 사진/그림 → 애니풍 선화 | 예 | MIT | 위 리포 `anime.onnx` 8.6 MB | 잉크 일러스트에는 해칭·이중선이 생겨 고전 잉크 추적보다 못함(Wikipe-tan 비교) |
| [MangaLineExtraction](https://huggingface.co/hironow/MangaLineExtraction-ONNX) (ljsabc) | 2017 | 만화 스크린톤 제거·구조선 | 가능(미채택) | MIT | `hironow/MangaLineExtraction-ONNX` fp16 86 MB | 스크린톤 원고용 후보 |
| [TEED](https://arxiv.org/abs/2308.06468) (ICCVW 2023) | 2023 | 58K 파라미터 엣지 | 가능(미채택) | 코드 MIT, 가중치는 BIPED 폴더(학습셋 비상업 조건 불명확) | [`Shaboomi/teed-onnx`](https://huggingface.co/Shaboomi/teed-onnx) 0.2 MB | 엣지(윤곽) 검출기 — 선화가 아님 |
| ControlNet `lineart_anime` 주석기 | 2023 | 애니 선화 | 아니오(.pth, ONNX 없음) | `lllyasviel/Annotators` "other" | — | — |
| **고전 잉크 추적(구현)** | — | 잉크 선 = 블랙 톱햇 + 어두운 면 경계 | **예, 모델 없음** | — | — | Wikipe-tan 541×1024: 193 폴리라인, 0.3 s. **채택(일러스트·로고)** |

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
| 라인아트(`lineart`, `auto`의 일러스트) | **고전 잉크 추적**(일러스트) / **Informative Drawings `contour`**(사진, onnxruntime-web, 8.6 MB) | 잉크 선은 모델 없이 정확히 따는 것이 최선(실측 비교). 사진은 학습형 선화가 압도적. 출력: 획 위 점만(w = 0.4–1 획 세기, 색 = 선이 감싸는 면의 색), `contours` = 획 폴리라인 | `lineDetail` 0..1 슬라이더 |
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
| **원인 재현·수정** | 빌드 번들, Electron `webRequest`로 cdn.jsdelivr.net 차단 + 빈 프로필 | 수정 전: `subject:classic (sam unavailable: no available backend found … Failed to fetch dynamically imported module …jsdelivr…/ort-wasm-simd-threaded.asyncify.mjs; depth unavailable: … no usable device)`. 수정 후: CDN 요청 0건, `subject:subject+depth` WebGPU 정상, 라인아트 학습 모델 정상 |
| 라인아트(실제 앱) | `npx electron-vite build` + `AEROLUME_SNAPSHOT_*`, Create에 Wikipe-tan(CC BY-SA 3.0, 회색 배경) 투입 | `auto` → `auto:ink+depth`, 후보점 8,251·폴리라인 193·채움 점 0, 편대 화면에서 300대가 선을 따라 배치(최소 간격 4.17 m) |
| 캐시·오프라인 | Electron `file://` | `isSecureContext=true`, Cache API 동작 → 모델 재시작 후 유지. Vite가 ORT wasm(26 MB)을 번들 자산으로 내보냄 → 런타임은 CDN 불필요, 모델만 최초 1회 다운로드 |

**조치/권고(다른 담당 영역)**
- 메인 프로세스: `app.commandLine.appendSwitch('force_high_performance_gpu')` — 듀얼 GPU 노트북에서 Chromium은 `powerPreference`를 무시하고 내장 GPU를 고른다(실측: 4배 느림).
- 번들에 ORT wasm이 두 개(transformers 내장 1.31.0-dev + 선화용 onnxruntime-web 1.31.1, 각 ~27 MB) 들어간다. transformers.js가 내부 ORT를 공개하지 않아서이며, 공개 API만 쓰는 대가로 감수(설치본 +27 MB).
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

## 8. 외곽선 품질 + 네이티브 GPU 경로 (2026-12 추가, RTX 5060 Laptop 실측)

### 8.1 왜 바꿨나
사용자 요구 "외곽선 잘 따기" = **캐릭터의 깨끗하고 연속된 실루엣 외곽선 + 화가가 따는 내부 선(얼굴·눈·머리결·옷 주름)**. 잉크 추적만으로는 (1) 흰 머리 ↔ 밝은 회색 배경처럼 대비가 낮은 실루엣이 끊기고 (2) 선이 조각난다. 그래서 **실루엣 모델 + 선화 모델 + 합성**으로 재구성했다.

### 8.2 후보 비교 (모두 HF API로 파일·라이선스·SHA-256 확인, RTX 5060에서 1024² 실측)

| 역할 | 모델 | 라이선스 | 크기 | 네이티브 DirectML (RTX) | 브라우저 WebGPU (RTX) | 판정 |
| --- | --- | --- | --- | --- | --- | --- |
| 실루엣 | [skytnt/anime-seg](https://huggingface.co/skytnt/anime-seg) `isnetis.onnx` (ISNet, 애니 캐릭터 학습) | Apache-2.0 | 176 MB | **32 ms**, VRAM 1.1 GB | 131 ms | **채택(기본)** — 흰 머리/회색 배경, 토끼 귀, 가방까지 정확 |
| 실루엣 | ToonOut ([arXiv 2509.06839](https://arxiv.org/abs/2509.06839), BiRefNet 애니 미세조정) [`sprited/birefnet-toonout-onnx`](https://huggingface.co/sprited/birefnet-toonout-onnx) | MIT | 492 MB fp16 | 381–590 ms, **VRAM ~7.6 GB** | — (BiRefNet은 WebGPU 셰이더 한도 초과) | 옵트인(`models.silhouette: 'toonout'`) — 사진 머리카락이 더 날카로움 |
| 실루엣 | [wonfy/BiRefNet_lite-ONNX-webgpu](https://huggingface.co/wonfy/BiRefNet_lite-ONNX-webgpu) (그래프 재작성: 셰이더당 버퍼 ≤ 7) | MIT | 123 MB | ✗ DirectML 커널 오류 | 네이티브 WebGPU 697 ms | 미채택(anime-seg가 빠르고 정확) |
| 실루엣 | BiRefNet_lite 원본 (onnx-community) | MIT | 115 MB | 3.3 s, VRAM 7.3 GB | ✗ | 탈락 |
| 선화 | [MangaLineExtraction](https://huggingface.co/hironow/MangaLineExtraction-ONNX) (ljsabc) | MIT | 86 MB fp16 | **166 ms** | 903 ms | **채택(일러스트)** — 화가가 딴 듯한 구조선, 채색·톤 제거 |
| 선화 | Informative Drawings `contour` | MIT | 8.6 MB | **50 ms** | 412 ms | **채택(사진)** |
| 선화 | ControlNet `lineart_anime`, Anime2Sketch | 기타/MIT | — | ONNX 배포본 없음(.pth) | — | 변환 필요 → 로드맵 |
| 엣지 | [MuGE](https://openaccess.thecvf.com/content/CVPR2024/html/Zhou_MuGE_Multiple_Granularity_Edge_Detection_CVPR_2024_paper.html) (CVPR 2024), DiffusionEdge (AAAI 2024) | 리포 라이선스 미확인 | — | ONNX 없음, DiffusionEdge는 다단계 확산 | — | 엣지(경계) 검출기이지 선화가 아님 → 미채택 |

### 8.3 합성 알고리즘 (`lines.ts` `composeOutline`)
1. 실루엣 알파(0..1) → 정리(작은 조각 제거, 구멍 유지) → **마칭 스퀘어로 서브픽셀 등치선(iso 0.5)** → 1 px 재표본 + 원형 가우시안 평활(σ 1.2 px) → 닫힌 `outline` 루프(점 w = 1, 색 = 바로 안쪽 채색).
2. 선화 맵(MangaLine/contour, 모델이 없으면 잉크 추적) → **실루엣 내부, 외곽에서 (획 반경+2) px 안쪽으로만** 히스테리시스 → 세선화 → 그래프 추적 → `inner` 획(w = 0.4–0.9, 색 = 획이 감싸는 면). 외곽선과 같은 선을 두 번 그리지 않는다.
3. 정렬: 외곽 루프 먼저, 이후 내부 획(각각 긴 것부터), 호 길이 등간격 재표본. 드론은 빛을 내므로 색 밝기 하한 55 %.

### 8.4 네이티브 GPU 경로
- **ONNX Runtime for Node 1.30.0**(transformers.js가 고정한 버전과 동일 → 한 벌만 설치): Windows x64 빌드에 `DirectML.dll`·`dxcompiler.dll` 포함, `listSupportedBackends()` = `cpu`, `dml`, `webgpu`(네이티브 Dawn). **CUDA EP는 npm Windows 빌드에 없음**(Linux x64 전용) → sm_120 CUDA는 미사용.
- DirectML은 `deviceId`만 받고 `performance_preference`/`device_filter`를 무시(실측) → 옵티머스 노트북에서 0번 = 내장 GPU. 그래서 **첫 실행 시 어댑터별 1회 측정 후 가장 빠른 것을 `userData/models/native.json`에 기억**(실측: 0번 506 ms vs 1번 33 ms).
- 순서: Windows `dml#N` → 네이티브 `webgpu` → `cpu` / macOS `coreml` → `webgpu` → `cpu`. 실행 중 실패하면 그 모델만 다음 공급자로 재시도(예: BiRefNet-webgpu는 DML 실패 → WebGPU).
- 모델은 **번들하지 않고** 첫 사용 시 `userData/models/<key>/`로 내려받아 SHA-256 검증 후 rename. 렌더러는 레지스트리 키만 보낼 수 있다(URL·해시는 메인이 보유).
- 렌더러 CV 워커 → 페이지(`index.ts`) → preload `api.cvNative` → IPC → 메인 순으로 텐서를 전달(Transferable). 네이티브가 없으면(웹 데모·macOS Intel 등) 같은 모델을 onnxruntime-web(WebGPU→WASM)으로, 그것도 없으면 고전 경로.

### 8.5 실측 (RTX 5060 Laptop, 라인아트 전체 파이프라인: 실루엣 + 선화 + 합성 + 샘플링, warm)

| 이미지 | 네이티브 DirectML | 브라우저 WebGPU | 결과 |
| --- | --- | --- | --- |
| Wikipe-tan 전신 541×1024 | 644 ms | 1,814 ms | 외곽 루프 5 + 내부 획 156 |
| Wikipe-tan 얼굴 880×880 | 687 ms | 1,828 ms | 1 + 136 |
| 합성 토끼귀 캐릭터 640×1024 | 528 ms | 1,665 ms | 1 + 48 (5,247점) |
| 인물 사진 360×450 | 179 ms | 575 ms | 2 + 80 |

실제 앱(빌드본, 깊이 포함): 첫 실행 11.2 s(모델 262 MB 다운로드 포함) → 앱 재시작 후 첫 분석 9.2 s(세션 생성·셰이더 컴파일) → 이후 **1.13 s**. 패키지된 exe(`dist/win-unpacked`)에서도 동일 결과(5,247점, 0.97 s) — `onnxruntime-node`의 `.node`/DLL이 `app.asar.unpacked`에서 로드됨을 확인.

## 7. 출처

- 논문: [SAM 2](https://arxiv.org/abs/2408.00714) · [SAM 3](https://arxiv.org/abs/2511.16719) · [EdgeTAM](https://arxiv.org/abs/2501.07256) · [EfficientSAM](https://arxiv.org/abs/2312.00863) · [EdgeSAM](https://arxiv.org/abs/2312.06660) · [BiRefNet](https://arxiv.org/abs/2401.03407) · [BEN](https://arxiv.org/abs/2501.06230) · [Depth Anything V2](https://arxiv.org/abs/2406.09414) · [Depth Anything 3](https://arxiv.org/abs/2511.10647) · [Depth Pro](https://arxiv.org/abs/2410.02073) · [MoGe-2](https://arxiv.org/abs/2507.02546) · [MoGe-3](https://arxiv.org/abs/2607.17967) · [VGGT](https://arxiv.org/abs/2503.11651) · [π³](https://arxiv.org/abs/2507.13347) · [MapAnything](https://arxiv.org/abs/2509.13414) · [MASt3R](https://arxiv.org/abs/2406.09756) · [AnySplat](https://arxiv.org/abs/2505.23716) · [Wild3R](https://arxiv.org/abs/2606.11894) · [3DGS](https://arxiv.org/abs/2308.04079) · [Splatfacto-W](https://arxiv.org/abs/2407.12306) · [CoTracker3](https://arxiv.org/abs/2410.11831) · [BootsTAP](https://arxiv.org/abs/2402.00847) · [TAPNext](https://arxiv.org/abs/2504.05579) · [TAPNext++](https://arxiv.org/abs/2604.10582) · [SEA-RAFT](https://arxiv.org/abs/2405.14793) · [MEMFOF](https://arxiv.org/abs/2506.23151) · [TEED](https://arxiv.org/abs/2308.06468)
- 모델 카드/리포: [onnx-community/BiRefNet_lite-ONNX](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) · [onnx-community/BEN2-ONNX](https://huggingface.co/onnx-community/BEN2-ONNX) · [onnx-community/sam2.1-hiera-tiny-ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX) · [onnx-community/EdgeTAM-ONNX](https://huggingface.co/onnx-community/EdgeTAM-ONNX) · [onnx-community/sam3-tracker-ONNX](https://huggingface.co/onnx-community/sam3-tracker-ONNX) · [facebook/sam3](https://huggingface.co/facebook/sam3) · [facebook/sam3.1](https://huggingface.co/facebook/sam3.1) · [onnx-community/depth-anything-v2-small](https://huggingface.co/onnx-community/depth-anything-v2-small) · [onnx-community/depth-anything-v2-base](https://huggingface.co/onnx-community/depth-anything-v2-base) · [onnx-community/depth-anything-v3-small](https://huggingface.co/onnx-community/depth-anything-v3-small) · [onnx-community/DepthPro-ONNX](https://huggingface.co/onnx-community/DepthPro-ONNX) · [Ruicheng/moge-2-vits-normal-onnx](https://huggingface.co/Ruicheng/moge-2-vits-normal-onnx) · [briaai/RMBG-2.0](https://huggingface.co/briaai/RMBG-2.0) · [onnx-community/ISNet-ONNX](https://huggingface.co/onnx-community/ISNet-ONNX) · [Xenova/modnet](https://huggingface.co/Xenova/modnet) · [facebook/VGGT-1B-Commercial](https://huggingface.co/facebook/VGGT-1B-Commercial) · [lhjiang/anysplat](https://huggingface.co/lhjiang/anysplat) · [facebook/cotracker3](https://huggingface.co/facebook/cotracker3) · [nianticlabs/spz](https://github.com/nianticlabs/spz) · [sparkjsdev/spark](https://github.com/sparkjsdev/spark) · [microsoft/MoGe](https://github.com/microsoft/moge) · [SAM 3.1 출시 보도](https://gigazine.net/gsc_news/en/20260331-meta-releasing-sam-3-1) · [Roboflow SAM 3 라이선스 요약](https://roboflow.com/model-licenses/segment-anything-3)
