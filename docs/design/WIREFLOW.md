# Aerolume Studio — Wireflow & Interaction Spec v1.0

> **v2 (2026-12-01, current):** real-screen wireflow with flows, motion notes and the v2 tokens: `docs/design/wireflow-v2/` (regenerate with `make_wireflow.py`), Figma file C2IuWJImsJIDtL8BAwfubM node 27-337. Screens alone: nodes 22-337 to 26-337. Glow/glass items below were removed in the v2 taste pass.

> Figma: https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM. The originally targeted file `gP3oF6jC6iKWGgfH1lZOV1` is read-only for this account (View seat), so the work lives in this new file.
> Design tokens: `app/src/renderer/src/styles/tokens.css`. Components and visual rules: `docs/design/DESIGN_SYSTEM.md`.
> All durations and easings below are token names: `400 ms glide` = `var(--duration-slow) var(--ease-glide)`, and in JS `M.dur.slow`, `M.ease.glide` (see §5).

---

## 0. Where things are in Figma

| Page | Content |
| --- | --- |
| `🎨 Design System` | Foundations + components (node ids in DESIGN_SYSTEM.md) |
| `🗺 Wireflow` and the imported board page | 13 hi-fi screens (1440 × 900), 8 state minis, flow arrows, pins and motion notes |

**Screen node ids:** see §9 (filled in after the HTML → Figma import). Each screen frame is named `scr-<ID>` (e.g. `scr-C3`) and keeps the board layout of rows A–B / C–D / E–H / J + state gallery.

Annotation convention: violet numbered **pins** on a screen match the numbered **notes** under it. Arrow colours: **cyan solid** = primary flow, **violet dashed** = shortcut/global, **amber dashed** = error/back-navigation. Each arrow label = trigger (bold) + transition spec (mono).

---

## 1. Screen inventory

| ID | Screen | Route (suggested) | States shown | Rail | Stepper |
| --- | --- | --- | --- | --- | --- |
| A1 | Onboarding · 하드웨어 확인 | `/onboarding/hardware` | loading → success; mini S1 = WebGPU unavailable (error) | — | — |
| A2 | Onboarding · AI 모델 다운로드 | `/onboarding/models` | per-model queued / downloading / done / error | — | — |
| B1 | Home · 워크스페이스 | `/` | success; mini S2 = empty first-run | 홈 | — |
| I | Settings · 하드웨어 & GPU | `/settings/:section` | default | 설정 | — |
| C1 | Studio › 생성 · 가져오기 | `/p/:id/create` | empty; mini S3 = drag-over | 스튜디오 | 1 |
| C2 | Studio › 생성 · CV 분석 중 | same (state) | loading (scan line, skeletons); mini S4 = analysis failed | 스튜디오 | 1 |
| C3 | Studio › 생성 · 분석 결과 | same (state) | success + refine points, before/after | 스튜디오 | 1 |
| D | Formation · 편대 | `/p/:id/formation` | editing (slider dragging) | 스튜디오 | 2 |
| E | Choreography · 타임라인 | `/p/:id/timeline` | playback, warning present | 스튜디오 | 3 |
| F | Simulate · 서울 (노들섬) | `/p/:id/simulate` | playing; mini S5 = venue loading | 장소 | 4 |
| G | Safety & Analytics | `/p/:id/safety` | **fail** (1 violation, 2 warnings); mini S6 = pass; mini S8 = auto-fix modal | 스튜디오 | 5 |
| H | Export · 비행 패키지 | `/p/:id/export` | ready + checklist; mini S7 = export complete | 스튜디오 | 6 |
| J | ⌘K Command palette + toasts | overlay (any route) | overlay over F | — | — |

State gallery minis (560 × 350): S1 WebGPU 미지원 · S2 첫 실행 · S3 드래그 오버 · S4 분석 실패 · S5 장소 로딩 · S6 검증 통과 · S7 내보내기 완료 · S8 자동 수정 모달.

---

## 2. Layout grid and region dimensions

Reference window **1440 × 900** (Electron `minWidth 1280, minHeight 800`). All values in px.

### 2.1 Shell (every screen except onboarding)

| Region | x | y | w | h | Notes |
| --- | --- | --- | --- | --- | --- |
| Titlebar | 0 | 0 | 1440 | **40** | drag region; traffic lights at x 16 (mac) / caption buttons 3 × 46 at the right (win). Stepper centred at x = 720. |
| Rail | 0 | 40 | **56** | 832 | items 40 × 40, gap 6, padding 12 0; bottom group: 알림, 설정, avatar 28 |
| Body | 56 | 40 | **1384** | **832** | everything below is relative to the body |
| Statusbar | 0 | 872 | 1440 | **28** | padding 0 12, gap 16 |

Body column presets:

| Preset | Columns (w) | Used by |
| --- | --- | --- |
| **Studio 3-col** | left panel **280** · canvas/viewport **784** (flex) · inspector **320** | C1, C2, C3, D |
| **Timeline** | viewport 1064 × **552** · inspector 320 × 552 · timeline panel 1384 × **280** (transport 40 + ruler 28 + 5 tracks × 40 + 12 spare; track header 160) | E |
| **Full-bleed** | viewport 1384 × 832 with glass panels floating 16 px from the edges | F, J |
| **Dashboard** | padding 24/20; 12-col fluid grid, gutter 12–16 | G |
| **Document** | main 860 (padding 40/32) + inspector 320 | H |
| **Settings** | nav 240 · content 680 (from x 280) · side column 360 (from x 992) | I |
| **Home** | padding 40/28; main 984 · gap 24 · side 296 | B1 |

Responsive rules: panels keep fixed widths and the canvas/viewport flexes. Below 1360 px wide the inspector collapses to a 48 px icon strip (toggle `]`). Below 1280 the left panel becomes an overlay (`[`). Timeline height is user-resizable from 200 to 480 (drag handle 6 px, persisted).

### 2.2 Per-screen regions (body coordinates)

- **A1/A2 Onboarding** (no rail/statusbar; body = 1440 × 860 from y 40):
  - Night-sky scene is full-bleed: horizon at 82 %, whale formation at (47 %, 15 %), width 420.
  - Brand column at (96, 140), width 520: logo 56, wordmark Geist 52/56, tagline 18, 3 feature rows of 36 px icon tiles.
  - Glass card at (800, 96) [A2: (800, 72)], width **560**, radius 20, padding 28, gap 18–20.
  - A1 card: step indicator · title H1 · 5 check rows × 52 · performance-tier card · footer.
  - A2 card: overall progress (bar h 6) · 4 ProgressRows · "필수 모델만" toggle · footer.
- **B1 Home**:
  - Hero (40, 28, 984 × 260, r 20). Text block at (36, 36), w 520. CTA row: Primary L + Secondary L. Venue chip bottom-right.
  - "최근 프로젝트" header at y 316 + 3 × ProjectCard 312 (thumb 150) with gap 24.
  - "템플릿으로 시작" at y 644: 4 tiles of 228 × 100.
  - Side column (1048, 28, 296): plan card · team activity · what's new.
- **C1/C2/C3 Create**:
  - Left panel 280: tabs 40 · source rows 56 (thumb 48 × 34).
  - Canvas 784 (`bg-canvas` + 20 px dot grid): top bar (16, 16, 752 × 32), view segmented on the left, chips and zoom on the right. Image frame 640 × 427 at (72, 76–92), r 12.
  - C2 status glass card (152, 556, 480). C3 floating toolbar centred at y 532 (h 40). C3 depth picture-in-picture (536, 600, 220 × 150).
  - Inspector 320 with a sticky footer CTA (h 72).
- **D Formation**:
  - Viewport 784: radial night bg, perspective floor grid (vanishing point at (392, 470)), show box (122, 120, 540 × 320, depth offset (60, −44)).
  - Floating stat glass (512, 760, 256 × 56) and axis gizmo bottom-left.
  - Left panel: keyframe rows 56. Inspector sections: 편대 / 색상 / 품질 + sticky footer.
- **E Timeline**:
  - Ruler maps 0–200 s onto x 160–1384 (6.12 px/s at default zoom).
  - Playhead: 2 px with a 72 × 20 timecode bubble on the ruler.
- **F Simulate** (all glass, inset 16):
  - Venue card (16, 16, 300) · viewpoints (16, 176, 300; rows 34) · environment inspector (1068, 16, 300).
  - HUD chip row centred (370, 16, 644 × 32) · transport (340, 732, 704 × 84) · compass + 50 m scale bar (16, 772) · perf readout bottom-right.
  - Scene composition: horizon at 60 %; Namsan + N Seoul Tower at x 20 %; 63 Building silhouette at x 6–9.5 %; Hangang bridge deck at horizon + 66 spanning 0–62 %; Nodeul island foreground from x 50 %; show box at (30 %, 12 %, 42 % × 38 %).
- **G Safety**:
  - Verdict banner (24, 20, 1336 × 88).
  - KPI row y 124: 6 × 213 × 120, gap 12.
  - Row 2 y 260 (h 230): violation timeline 880 + histogram 440.
  - Row 3 y 506 (h 300): airspace map 660 + battery 330 + checklist 314.
- **H Export**: target cards 2 × 2 (400 × 156, gap 16) · "좌표 & 파일" card · recent exports · inspector checklist with sticky export CTA.
- **J Palette**:
  - Scrim over everything except titlebar/statusbar.
  - Palette 640 at body (372, 80). On a resizable window, centre horizontally at `top: 10vh`.
  - Toast stack right 16 / bottom 16 (3 max, 360 wide, gap 10).

---

## 3. Navigation map

```mermaid
flowchart LR
  A1[A1 하드웨어 확인] -- 다음 --> A2[A2 AI 모델]
  A2 -- 시작하기 / 샘플로 시작 --> B1[B1 Home]
  B1 -- 새 프로젝트 --> C1[C1 가져오기]
  B1 -. 서울 드론쇼 데모 .-> F
  B1 -. ⌘, / 레일 설정 .-> I[I Settings]
  C1 -- 이미지 드롭 --> C2[C2 CV 분석 중]
  C2 -- 분석 완료 --> C3[C3 분석 결과]
  C2 -. 실패 .-> S4[S4 분석 실패] -. 다시 분석 .-> C2
  C3 -- 편대 만들기 ⌘↵ --> D[D Formation]
  D -- 안무로 --> E[E Timeline]
  E -- 시뮬레이션 --> F[F Simulate]
  F -- 안전 검사 --> G[G Safety]
  G -. 위반 클릭 .-> E
  G -. 3D에서 보기 .-> F
  G -- 자동 수정 S8 → 통과 S6 --> H[H Export]
  H -. 완료 Toast .-> J[J ⌘K + Toasts]
  ANY((any)) -. ⌘K .-> J
```

- The **stepper** in the titlebar is non-linear: any completed step is clickable, and a future step is clickable once its input exists (e.g. Timeline needs ≥ 2 keyframes). A step with an issue shows an amber or red dot on its index.
- **Global shortcuts:**
  - ⌘K palette · ⌘1–4 rail · ⌘⇧1–6 stepper · ⌘, settings · ⌘S save (versioned) · ⌘Z / ⇧⌘Z undo / redo · Space play/pause · J/K/L shuttle · ⌘E export.
  - In Create: ⌘↵ = "편대 만들기". In Simulate: 1–5 select a viewpoint.
  - On Windows, ⌘ is Ctrl.

---

## 4. Screen-by-screen interactions

Columns: **Trigger → Target / property → Duration · easing · stagger → Reduced motion**.

### A1 Hardware check
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | Mount | check rows: skeleton → result; icon `scale .6→1`; row bg flash `status-safe-subtle` 0→1→0 | rows stagger 120 ms; icon spring-bouncy; flash 280 ms standard | instant results |
| 2 | Row still checking | `.ae-skeleton` shimmer | 2400 ms linear loop | static fill |
| 3 | "다음" / Enter | card swap: out `x 0→−24, opacity→0`; in `x 24→0, opacity 0→1`. The sky stays mounted. | out 200 ms launch, in 400 ms glide | 120 ms fade |
| — | WebGPU missing (S1) | banner replaces tier card; CTA "WASM으로 계속" | 280 ms glide | fade |

### A2 Model download
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | progress events | overall bar `scaleX`, ticker numbers (MB, %, ETA) | bar 200 ms linear per update; ticker 400 ms lume; highlight band loop 2400 ms | no band |
| 2 | row state change | Downloading → Done: check spring-bouncy, bar colour cyan→green 280 ms. Error: row `x: [0,−6,6,−4,4,0]` 240 ms + red border. | — | no shake |
| 3 | "시작하기" | whole-window crossfade to B1; hero stars fade in staggered 4 ms/star (cap 400 ms) | 400 ms standard | fade |

### B1 Home
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | Demo CTA | load sample → route to F; camera fly-to 노들섬 | 900 ms drift | cut |
| — | Hero idle | drone layer brightness 0.85↔1 (breathe) | 2400 ms drift loop | off |
| 2 | Cards mount | `y 8→0, opacity` | 280 ms glide, stagger 24 ms (cap 8) | fade |
| 2 | Card hover | `y −2`, border-strong, thumbnail bloom +20 %, ±4 px parallax following the pointer | 140 ms standard; parallax spring-gentle | no parallax |
| 3 | Usage bars mount | width 0→value | 600 ms lume | instant |

### I Settings
| # | Trigger | Target / property | Timing |
| --- | --- | --- | --- |
| 1 | GPU stats (1 s poll) | ticker on VRAM / % / °C, sparkline appends a point | 400 ms lume |
| 2 | Device change | toast "WASM으로 전환됨" + statusbar engine label crossfade | 200 ms |
| — | "모션 줄이기" | toggles `html.reduce-motion` (same overrides as the media query) | — |

### C1 Import (empty)
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | `dragenter` (S3) | drop zone border dashed → 2 px solid cyan; outer glow 0 → 40 px; `scale 1→1.015`; centre icon becomes `Download` with a 40 px glow | 200 ms standard | no scale |
| — | idle | dashed border `stroke-dashoffset` marching ants (SVG rect) | 1 s linear loop | off |
| 2 | drop / 파일 선택 / ⌘V | drop zone `scale .98, opacity 0`. The thumbnail shares a `layoutId="source-<id>"` with the C2 canvas image (FLIP). | 200 ms launch → 400 ms glide | fade |
| 3 | 분석 시작 | enabled once a source exists; ⌘↵ | — | — |

### C2 CV analysis (loading)
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | analysis running | **scan line** (§6.2): line `top 0→100 %`; mask layer `clip-path: inset(0 0 calc(100% - var(--scan)) 0)` | 1200 ms linear, repeat until done | static "분석 중" + progress bar |
| 2 | pipeline step events | active step icon spin 1 s linear; done → check spring-bouncy; durations written as mono | — | no spin |
| 3 | result ready | inspector skeletons → numbers (ticker 400 ms lume, rows stagger 40 ms); scan line fades out | 200 ms | fade |
| — | failure (S4) | error card replaces the status card (spring-gentle). Suggestions are actionable. | — | fade |

### C3 Analysis result
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | divider drag | before/after split `--split` | spring-scrub | direct |
| — | result mount | mask fill opacity 0→.26 (280 ms standard); outline points appear outline-first, then interior | stagger 0.6 ms/pt, cap 300 ms; 200 ms lume each | cut |
| 2 | click / ⌥click on image | refine marker `scale 0→1` (spring-bouncy) + halo; SAM re-run ≤ 120 ms; mask path morph (flubber / SVG `d` tween) | 200 ms standard | cut |
| 3 | toolbar | enters `y 8→0, blur 0→28px` | 280 ms glide | fade |
| — | view segmented (원본/마스크/깊이/포인트) | layer crossfade | 200 ms standard | cut |
| 4 | 편대 만들기 (⌘↵) | route to D; sampled points carry over into **Particle Assemble** (§6.3) | 900 ms lume | cut |

### D Formation
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | count / mode / spacing / box change | Particle Assemble from current → new slots; bloom pulse 1.2→1.6→1.2 | 900 ms lume, 0.6 ms/drone (cap 300 ms); debounce input 120 ms | cut |
| 2 | spacing slider drag | value bubble spring-scrub; viewport shows 2r separation rings on 12 sampled drones (fade 140 ms) | — | no rings anim |
| 3 | mode segmented | indicator spring-snappy; "볼륨" auto-orbits the camera +15° | 600 ms drift | no orbit |
| 4 | keyframe list drag | reorder with `Reorder.Group` (spring-gentle); status dot = transition safety | — | — |
| — | 2D ↔ 3D | camera ortho ↔ perspective blend | 400 ms drift | cut |

### E Timeline
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | playhead scrub | §6.6 physics: follow spring-scrub; on release, inertia (velocity × 0.92/frame); snap ±8 px to keyframes/beats | — | no inertia |
| 2 | chip drag | chip follows the pointer 1:1; drop = spring-bouncy settle; snap hit flashes the beat line (140 ms) | — | — |
| 3 | transition playback | trails: each drone draws a 0.6 s fading polyline (opacity .14) | — | trails off |
| 4 | safety marker click | playhead jump (400 ms lume) + viewport highlight of the offending drone pair (cyan ring pulse ×2) | — | cut |
| 5 | inspector edits | path recompute in a Worker; utilisation bars tick (400 ms lume); ≥ 95 % turns amber | — | — |
| — | Space | play/pause; the button icon morphs play↔pause (200 ms) | — | — |

### F Simulate
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | venue dropdown | VenueCard grid popover (scale .98→1, y −8→0, spring-gentle). Selecting a venue: camera fly-to 900 ms drift; tiles stream (S5 progress glass) | — | cut |
| 2 | viewpoint 1–5 | camera position/target tween (§6.7); HUD panels dim to 50 % during the move | 900 ms drift | cut |
| 3 | time-of-day slider | sky gradient, star opacity, city light intensity, water reflection update live (no tween); the wind arrow rotates with spring-gentle | — | — |
| 4 | transport scrub | as §6.6; keyframe ticks + safety marks on the bar | — | — |
| 5 | drone hover / select | glass label (fade + y 4→0, 140 ms); selected bloom 1.6, others 1.0 | — | — |
| — | live safety HUD | chip value tickers; on violation the chip flips amber/red and glows (pulse 600 ms ×2) | — | no pulse |

### G Safety & Analytics
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | 자동 수정 | Modal S8 (§8) → Worker re-plan; progress inside the button; on success the verdict banner crossfades red → green (S6) and KPI values tick | 400 ms standard; ticker 400 ms lume | fade |
| 2 | mount | KPI cards `y 8→0` stagger 40 ms; the violation card pulses Glow/Red once | 280 ms glide; pulse 600 ms | fade |
| 3 | violation marker | hover tooltip (140 ms); click → E at time t; "3D에서 보기" → F with the camera on the pair | — | — |
| 4 | airspace layer hover | polygon fill 12 → 22 % | 140 ms | — |

### H Export
| # | Trigger | Target / property | Timing |
| --- | --- | --- | --- |
| 1 | target card toggle | check spring-snappy; ring + glow 140 ms; total size ticker | — |
| 2 | checklist | an unchecked required item changes the CTA to "확인 후 내보내기" (scrolls to the item) | — |
| 3 | 내보내기 (⌘E) | CTA morphs into a ProgressRow (`layoutId`); per-file rows; done → S7 + success toast | 280 ms glide |

### J Command palette and toasts
| # | Trigger | Target / property | Timing | RM |
| --- | --- | --- | --- | --- |
| 1 | ⌘K | scrim opacity 0→1 + `backdrop-filter blur(6px)` (140 ms); panel `scale .98→1, y −8→0, opacity` | 200 ms glide | fade |
| 2 | ↑ ↓ | highlight `layoutId="cmdk-hl"` | spring-snappy | instant |
| — | ↵ / Esc | panel out `scale .98, opacity 0` | 140 ms launch | fade |
| 3 | toast push | new toast `y 16→0, scale .96→1`; others shift with `layout` | spring-gentle; exit `x +24, opacity` 200 ms launch | fade |

---

## 5. Motion constants (single source for JS)

Create `app/src/renderer/src/ui/motion.ts` and mirror the CSS tokens:

```ts
export const dur = { micro: 0.08, fast: 0.14, base: 0.2, moderate: 0.28, slow: 0.4, slower: 0.6, cinematic: 0.9, scan: 1.2, ambient: 2.4 } as const // seconds (motion uses s)
export const ease = {
  standard: [0.2, 0, 0, 1], glide: [0.05, 0.7, 0.1, 1], launch: [0.3, 0, 0.8, 0.15],
  lume: [0.16, 1, 0.3, 1], drift: [0.65, 0, 0.35, 1],
} as const
export const spring = {
  snappy: { type: 'spring', stiffness: 520, damping: 38, mass: 1 },
  gentle: { type: 'spring', stiffness: 260, damping: 30, mass: 1 },
  bouncy: { type: 'spring', stiffness: 420, damping: 20, mass: 1 },
  scrub:  { type: 'spring', stiffness: 900, damping: 60, mass: 0.6 },
} as const
export const stagger = { list: 0.024, drone: 0.0006, droneCap: 0.3 }
```

App root: `<MotionConfig reducedMotion="user" transition={{ duration: dur.base, ease: ease.standard }}>`. Also add `html.reduce-motion` when the in-app setting is on, and in that case pass `reducedMotion="always"`.

---

## 6. Signature effects — implementation recipes

### 6.1 Page transitions (stepper / rail)
- `AnimatePresence mode="popLayout"` around `<Screen key={route}>`.
- Panels: enter `{opacity: 0, x: dir * 16}` → `{opacity: 1, x: 0}` (400 ms glide); exit `{opacity: 0, x: -dir * 16}` (200 ms launch). `dir` = +1 when moving forward along the stepper.
- **The 3D viewport is a persistent element**: one `<Canvas>` lives in the shell and screens only change its container rect (`layoutId="viewport"`, FLIP 400 ms glide). Never remount the GL context.
- Stepper pill: `layoutId="stepper-pill"`, spring-snappy.

### 6.2 CV scan-line shimmer (C2)
```tsx
const scan = useMotionValue(0) // 0..1
useEffect(() => { const c = animate(scan, [0, 1], { duration: dur.scan, ease: 'linear', repeat: Infinity }); return c.stop }, [])
const clip = useTransform(scan, (v) => `inset(0 0 ${(1 - v) * 100}% 0)`)
const top = useTransform(scan, (v) => `${v * 100}%`)
// <img src={raw}/> <motion.img src={maskOverlay} style={{ clipPath: clip }}/> 
// <motion.div className="scanline" style={{ top }}/>
```
- `.scanline`: h 2 px, `background: var(--color-cyan-300)`, `box-shadow: 0 0 12px var(--color-cyan-400), 0 0 32px var(--color-cyan-400)`, plus a `::before` tail 48 px high above it with `linear-gradient(transparent, rgb(63 227 255 / .22))`.
- Mask overlay: fill cyan 26 %, a 10 px stroke at 25 % and a 2 px cyan-300 stroke (SVG from the mask contours).
- Grid overlay: 32 px lines at `border-subtle`.
- When the result arrives, finish the current pass, then fade the line out over 200 ms.

### 6.3 Particle "assemble" (D, C3 → D)
- R3F `InstancedMesh` (sphere 0.25 m, `MeshBasicMaterial`, `toneMapped={false}`), one instance per drone.
- Attributes: `aStart` (vec3), `aEnd` (vec3), `aDelay` = `min(i * 0.0006, 0.3)` s, plus a colour start/end pair. A uniform `uT` runs 0→1 over 0.9 s.
- Per instance, compute local progress `p = clamp((uT·0.9 − aDelay) / (0.9 − 0.3), 0, 1)` and ease it with `lume` (cubic-bezier evaluated in the shader, or a precomputed 256-sample LUT texture).
- Position = `mix(aStart, aEnd, e) + arc`, where `arc = normal * sin(π·e) * 0.15·dist` (a slight lift so the paths read as flight).
- Start positions:
  - from C3: the sampled 2D points projected onto the formation plane;
  - on parameter change: the current positions;
  - first build: random in the show box (seeded).
- Ordering: outline drones first (lower `aDelay`), then fill by saliency `w`.
- Reduced motion: set `uT = 1` immediately.

### 6.4 Bloom drone lights
- Use `@react-three/postprocessing` → `<EffectComposer><Bloom mipmapBlur intensity={1.2} luminanceThreshold={0.2} luminanceSmoothing={0.15} radius={0.7}/></EffectComposer>`.
- Drone colour = show RGB × 4 (HDR), so drones bloom while the city stays below the threshold. Clamp scene emissives below 0.9.
- Selected drone: per-instance scale ×1.4 and colour ×6; animate intensity 1.2 → 1.6 over 140 ms.
- Add a faint `Noise` (opacity .035) for film grain. Add `Vignette` (offset .3, darkness .6) **only** in Simulate.
- Water reflection: `MeshReflectorMaterial` (drei) on the river plane: blur [300, 80], mixStrength 1.2, mirror 0.6, roughness 0.85, colour `river-700`. Low GPU tier: replace it with a vertical gradient sprite per formation colour.
- GPU tiers (Settings › 렌더 품질): 절전 = no bloom/reflection · 균형 = bloom only · 최고 = bloom + reflector + 3DGS (Spark).

### 6.5 Glass panels
- Use the `.ae-glass` class from tokens.css.
- Enter: `{opacity: 0, y: 8, filter: 'blur(4px)'}` → `{opacity: 1, y: 0, filter: 'blur(0px)'}` over 280 ms glide. Animate the backdrop-filter radius with the CSS variable `--glass-blur` 0→28 px (`@property` registered as `<length>`).
- Panels never animate their size while the viewport renders. Use `layout="position"` only.
- Lift the hairline highlight to `rgb(255 255 255 / .12)` on hover.

### 6.6 Timeline scrub physics (E, F transport)
```ts
// pointer down: dragging = true; target = xToTime(pointerX)
const t = useSpring(time, spring.scrub)            // playhead follows with spring-scrub
// pointer move: record velocity v (s per frame) from the last 3 samples
// pointer up: let v; raf(() => { v *= 0.92; target += v; if (|v| < 0.001) stop; snap() })
// snap(): nearest keyframe/beat within 8px → animate(t, snapTime, spring.snappy) + chip glow 140ms
```
- While scrubbing, the engine samples `sample(plan, t)` on every frame (no tween in the 3D view).
- Time readout: `01:12.40` with tabular nums.
- Ruler zoom: ⌘+wheel around the pointer, clamped to 10–400 px/s, eased 200 ms standard.

### 6.7 Camera fly-to (venue / viewpoint / "3D에서 보기")
- drei `CameraControls`: `controls.setLookAt(...pos, ...target, true)` with `smoothTime = 0.45` (≈ 900 ms perceived). For deterministic timing, use a custom tween: position `slerp` around the target plus a lerp, ease `drift`, 900 ms. HUD panels go to opacity .5 during the move.
- Reduced motion: jump directly.

### 6.8 Number ticker
```tsx
function Ticker({ value, format }: { value: number; format: (n: number) => string }) {
  const mv = useMotionValue(value); const text = useTransform(mv, format)
  useEffect(() => { const c = animate(mv, value, { duration: dur.slow, ease: ease.lume }); return c.stop }, [value])
  return <motion.span className="ae-num">{text}</motion.span>
}
```
- KPI hero numbers can also use per-digit vertical roll: each digit is a 10-row column, `y = -digit * 1em`, spring-gentle, staggered 20 ms from right to left.
- Always use `tabular-nums`.

### 6.9 Skeleton loaders
- Use `.ae-skeleton` (shimmer band 110°, 6 % white, 2400 ms linear). Match the final layout's boxes (same heights) so nothing shifts.
- Replace with real content using a 200 ms crossfade, plus 40 ms row stagger for lists.

### 6.10 Drop zone (C1)
- The SVG `rect` border uses `stroke-dasharray: 8 8` and `animation: ae-marching-ants 1s linear infinite`.
- On drag-over: solid stroke, `box-shadow: 0 0 40px rgb(63 227 255 / .35), inset 0 0 40px rgb(63 227 255 / .15)`, scale 1.015.
- Accept list: PNG/JPG/WEBP/SVG/MP4/MOV. Reject: shake + inline error with the reason.

### 6.11 Toast stack
- `AnimatePresence` + `motion.li layout`. Enter `{y: 16, scale: .96, opacity: 0}` with spring-gentle. Exit `{x: 24, opacity: 0}` over 200 ms launch.
- The timer bar animates `scaleX 1→0` linearly over the toast's lifetime and pauses on hover/focus.

### 6.12 Verdict crossfade (G)
- The banner background and border tokens interpolate (`danger-subtle` → `safe-subtle`) over 400 ms standard. The icon swaps with scale .8→1 spring-bouncy, the title text crossfades, and confetti is forbidden (this is a safety tool).

### 6.13 Ambient
- Hero/onboarding drones breathe: opacity .85↔1 over 2400 ms drift.
- The live HUD status dot pulses (box-shadow 0→6 px) over 2400 ms.
- Both stop under reduced motion and when the window is blurred (`document.hidden`).

---

## 7. States catalog

| Screen | Empty | Loading | Error | Success / other |
| --- | --- | --- | --- | --- |
| Onboarding | — | A1 skeleton rows; A2 progress | S1 WebGPU unavailable; A2 model error row | tier "상" |
| Home | S2 first run (heart formation + 2 CTAs) | cards skeleton (thumb 150 + 3 lines) | offline banner: "로컬 프로젝트만 표시 중" | B1 |
| Create | C1 | C2 scan + skeletons | S4 analysis failed (3 suggestions) | C3 |
| Formation | "키프레임이 없어요 — 소스에서 만들기" | assemble in progress (spinner in the CTA) | slot-fill < 100 %: amber row "슬롯 부족, 드론 수를 늘리세요" | D |
| Timeline | 1 keyframe → "키프레임을 하나 더 추가하세요" | path planning bar in the transport | planning failed → toast + Retry | E |
| Simulate | — | S5 tile streaming | venue load failure → fallback grid ground + toast | F |
| Safety | not run → "안전 검사 실행" CTA | 0.4 s progress in the banner | G fail | S6 pass |
| Export | nothing selected → CTA disabled | ProgressRow per file | write error → Danger row "다시 시도" + path picker | S7 |

---

## 8. Auto-fix modal (S8) and other overlays

- Modal content:
  - Title: "경로를 다시 계획할까요?"
  - Diff cards: 간격 위반 1→0, 경고 2→1, 쇼 길이 3:20.0→3:21.5.
  - Toggle: "적용 후 안전 검증 자동 실행".
  - Actions: 취소 / **다시 계획**.
- Venue picker: modal-large (880 × 560). VenueCard grid with 3 columns × 248; filters (한강 · 도심 · 산); search. The 6 venues are 노들섬, 여의도 한강공원, 잠실 롯데월드타워/석촌호수, 반포 한강공원, 남산, 광화문.
- Context menus: `surface-overlay`, radius 8, rows 28, shortcut on the right; enter 140 ms scale .98.

---

## 9. Figma node ids (screens)

The board is imported via `generate_figma_design` into file `C2IuWJImsJIDtL8BAwfubM`. The ids below are filled in from the import.

| ID | What | Node id | Link |
| --- | --- | --- | --- |
| **Board** | full wireflow: 13 screens + 8 state minis + arrows + pins/notes (imported page) | `14:337` | https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM?node-id=14-337 |
| F | Simulate · 서울 (standalone frame, page `🗺 Wireflow`) | `15:2` | https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM?node-id=15-2 |
| G | Safety & Analytics (standalone) | `16:2` | https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM?node-id=16-2 |
| E | Choreography · 타임라인 (standalone) | `17:2` | https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM?node-id=17-2 |
| C3 | Studio › 생성 · 분석 결과 (standalone) | `18:2` | https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM?node-id=18-2 |
| D | Formation · 편대 (standalone) | `20:2` | https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM?node-id=20-2 |
| A1, A2, B1, I, C1, C2, H, J, S1–S8 | inside the board `14:337` (each frame captioned with its ID); A1/B1 standalone imports were still processing at hand-off | — | — |

Figma's Starter plan caps MCP read/write calls at 20 per month, so frames were imported as raw layers via HTML capture. They are not yet linked to the component instances on the DS page. When quota allows, swap the shell, buttons, badges and cards for instances of the published components (same names). Prototype links (Smart Animate) were not set for the same reason. The transitions are specified in §4–§6 instead.

DS nodes (already in the file): cover `4:2` · color `4:32` · type `4:520` · space/elevation `5:2` · motion `5:124` · icons `5:303` · components `8:2` · Button `8:71` · Titlebar `13:221` · Rail `13:772` · Statusbar `13:936`.
