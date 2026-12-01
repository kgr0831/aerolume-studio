# Aerolume Studio — Design System v1.0 ("Night Sky over the Han")

> **v2 (2026-12-01, taste pass) — 이 절이 아래 v1 내용보다 우선합니다.** 사용자 피드백 "UI가 AI 티 난다"에 따라
> tasteskill(design-taste-frontend 2.5.1) 기준으로 다시 정했습니다. 코드 토큰(`tokens.css`)은 이미 v2 값입니다. Figma 파일은 MCP 한도로 아직 v1입니다.
>
> | 항목 | v1 | v2 |
> | --- | --- | --- |
> | 팔레트 | 남색(ink) + 시안 + 보라(Aurora) | 딜링 결과 `soot-pale-lime`: 바탕 #0f0f0f · 면 #1a1a1a · 글자 #fff · 보조 #8f8f8f · 강조 #dafa9c(연라임) 하나 |
> | 보라색 | AI·보조 강조 | 사용 안 함(스킬 금지 항목). 보조는 중성 회색 |
> | 그라데이션·글로우 | 시안→보라 그라데이션, 네온 글로우 | 단색 면, 글로우 없음, 포커스는 링만 |
> | 유리 패널·노이즈 | blur 28 + saturate, 필름 노이즈 | 94% 불투명 면, 블러·노이즈 없음 |
> | 모서리 | 4–20px | sharp: 2/4/4/6/8px (전문 도구) |
> | 서체 | Pretendard + Geist / Geist Mono | 딜링 결과 Instrument Sans(라틴) + Pretendard(한글) + DM Mono, 제목 400–500 |
> | 카피 | 문학적 히어로, em dash, 가짜 Pro·플랜 배지, 기능 나열 | 하는 일을 그대로 말하는 문장, 동사+대상 버튼, 실제 데이터(명소·이륙 지점·작업 공간)만 |
> | 로고 | 그라데이션 삼각형 + 점 | 강조색 정사각형 안 이니셜 "A" |
>
> 3D 뷰포트의 드론 조명·블룸은 쇼 콘텐츠이므로 그대로 둡니다(강조색 규칙의 예외).


> Source of truth: Figma **Aerolume Studio — Design System & Wireflow**
> https://www.figma.com/design/C2IuWJImsJIDtL8BAwfubM (page `🎨 Design System`)
> Code tokens: `app/src/renderer/src/styles/tokens.css` (names match Figma variable code syntax 1:1).
> Screen/flow/motion specs: `docs/design/WIREFLOW.md`.

| Figma node | What |
| --- | --- |
| `4:2` | Cover + principles |
| `4:32` | 01 · Color (primitives, semantic, gradients, contrast table) |
| `4:520` | 02 · Typography (16 text styles) |
| `5:2` | 03 · Space · Radius · Elevation · Glass |
| `5:124` | 04 · Motion (easing curves, durations, springs, signature effects) |
| `5:303` | 05 · Icons (97 lucide icon components, `icon/<name>`) |
| `8:2` | 06 · Components (all component sets below) |
| `8:71` | `Button` set (Variant × Size × State = 60) |
| `13:221` / `13:772` / `13:936` | `Shell/Titlebar` (9 stages) / `Shell/Rail` (5) / `Shell/Statusbar` |

Figma variable collections: **Color** (mode `Night`, 86 vars: primitives hidden from publishing, semantic aliases), **Dimension** (space/radius/blur/size/layout), **Motion** (duration FLOAT ms, easing + spring STRING), **Type** (font families). Text styles: 16. Effect styles: 12 (`Elevation/1–4`, `Glass/Panel`, `Glass/Strong`, `Glow/*`, `Focus/Ring`, `Drone/Bloom`).
Starter-plan Figma allows one mode per collection, so only **Night** exists. A future "Day" theme only needs to override the semantic block in `tokens.css`.

---

## 1. Principles

1. **The viewport comes first.** The show (3D viewport, CV canvas) is the hero. Chrome stays dark, flat and quiet. Glass is used only where panels float *over* the viewport.
2. **Light carries meaning.** Every hue has one job: **Cyan** = selection / progress / primary action / playhead. **Violet** = AI/CV, music, secondary flows. **Amber** = warning (near a limit). **Red** = violation / destructive. **Green** = safe / passed. Decorative colour is only allowed for drone lights in the show itself.
3. **Honest numbers.** Every metric shows its unit and its limit (`1.82 m · 한계 ≥ 2.0 m`). Numbers use Geist Mono tabular figures and never jitter.
4. **Motion explains causality.** Animate only to show *what changed and why* (a scan line reveals the mask, drones fly to their slots, the playhead jumps to the violation). Never animate just to decorate. Every animation has a reduced-motion fallback.
5. **Pro density, consumer polish.** The defaults are 13 px text and 28–32 px controls, in the spirit of Linear, Figma UI3 and Resolve. Craft shows in hairline highlights, glow and spring physics.

---

## 2. Color

### 2.1 Primitives (do not use directly in components)

| Ramp | Stops (hex) | Notes |
| --- | --- | --- |
| **Ink** (night navy) | 950 `#04060D` · 900 `#070B16` · 850 `#0A1020` · 800 `#0E1628` · 750 `#121C32` · 700 `#17223C` · 600 `#1F2C4A` · 500 `#2A3A5E` · 400 `#3A4B73` · 300 `#5B6B91` · 200 `#8A97B8` · 100 `#B7C1DA` · 50 `#E8EDFA` | All surfaces. Blue-shifted, never neutral grey. |
| **Lume Cyan** | 300 `#8AF0FF` · **400 `#3FE3FF`** · 500 `#12C2E3` · 600 `#0A8FB0` · 900 `#06303C` | Brand / primary. |
| **Aurora Violet** | 300 `#C9BBFF` · **400 `#A48CFF`** · 500 `#7D5CFF` · 600 `#5B3BE0` · 900 `#1E1450` | AI, music, secondary. |
| Magenta | 400 `#FF6BD6` · 500 `#E83DB8` | Show colours, colour track only. |
| Amber | 300 `#FFD38F` · **400 `#FFB547`** · 500 `#F29A1F` · 900 `#3A2508` | Warning. |
| Red | 300 `#FF9AA8` · **400 `#FF5D73`** · 500 `#E8344F` · 900 `#3D0F18` | Violation / danger. |
| Green | 300 `#8CF5C9` · **400 `#3DE0A0`** · 500 `#19B97F` · 900 `#0A3324` | Safe. |
| Blue | 400 `#5E9BFF` · 500 `#3B7BF0` | Info, camera track, airspace CTR. |
| River | 900 `#061A2C` · 700 `#0B2C48` · 500 `#145A86` | Han river water in 3D/2D maps. |

### 2.2 Semantic tokens (use these)

| Token (`--color-…`) | Value | Usage |
| --- | --- | --- |
| `bg-app` | ink-900 | Titlebar, rail, statusbar, page background |
| `bg-viewport` | ink-950 | 3D clear colour, scrim base |
| `bg-canvas` | `#050810` | CV image canvas (with 20 px dot grid at 14 % border colour) |
| `surface-panel` | ink-850 | Left panel (280) and inspector (320) |
| `surface-raised` | ink-800 | Cards, inputs, metric cards |
| `surface-overlay` | ink-750 | Menus, popovers, tooltips |
| `surface-hover` | ink-700 | Hover fill |
| `surface-active` | ink-600 | Pressed / selected row / active segment |
| `surface-glass` | ink-800 @ 64 % | Glass panels over the viewport (+ blur 28) |
| `surface-glass-strong` | ink-850 @ 85 % | Command palette, modal, toast (+ blur 48) |
| `surface-scrim` | ink-950 @ 70 % | Modal / palette backdrop (+ blur 6–8) |
| `border-subtle` | `#8FA6E6` @ 10 % | Panel dividers, card borders |
| `border-default` | @ 16 % | Inputs, secondary buttons |
| `border-strong` | @ 28 % | Hover borders, active segment, unchecked toggle |
| `border-glass` | white @ 8 % | Glass panel edge |
| `text-primary` | `#EDF2FF` | Body and titles |
| `text-secondary` | `#AAB6D3` | Labels, secondary copy |
| `text-tertiary` | `#7F8CAD` | Meta, captions, units — **lowest contrast allowed for text** |
| `text-disabled` | `#4F5B7A` | Disabled only |
| `text-on-accent` | ink-950 | Text on cyan / gradient fills |
| `text-link` | cyan-300 | Inline actions ("폴더 열기") |
| `accent-primary` / `-hover` / `-pressed` / `-subtle` | cyan 400 / 300 / 500 / 12 % | Primary button, selection, playhead, focus |
| `accent-secondary` / `-subtle` | violet 400 / 14 % | AI badges, music, secondary flows |
| `status-safe` / `-warn` / `-danger` / `-info` (+ `-subtle` 12 %) | green / amber / red / blue 400 | Badges, verdicts, chart marks |
| `focus-ring` | cyan-300 | 2 px ring with 2 px gap |
| `drone-white/warm/cyan/violet/magenta/red/green/blue` | see tokens | Show colour swatches, 3D emissive defaults |

### 2.3 Gradients and light

- `--gradient-aurora` (cyan → violet, 90°): progress fills, slider fill, logo, "PRO" plan badge. **Do not** use it for large backgrounds.
- `--gradient-night-sky`: viewport sky, hero, onboarding.
- `--gradient-han-river`: river surface (2D map and 3D water tint).
- `--gradient-scan`: the CV scan line.
- `--gradient-heat`: depth maps, density, speed heat maps (violet → cyan → amber → red).
- **Glow** is used only on: the primary button (hover), selected or active indicators, drones, the playhead and status dots. It is never applied to text.

### 2.4 Contrast (WCAG 2.2, measured on `surface-panel`)

| Pair | Ratio | Level |
| --- | --- | --- |
| text-primary | 16.9 : 1 | AAA |
| text-secondary | 9.1 : 1 | AAA |
| text-tertiary | 5.6 : 1 (4.7 : 1 on `surface-hover`) | AA |
| text-on-accent on accent-primary | 14.8 : 1 | AAA |
| status-danger text | 6.4 : 1 | AA |
| status-warn text | 11.2 : 1 | AAA |
| focus-ring vs bg-app (non-text, ≥ 3 : 1) | 14.1 : 1 | Pass |

Rule: never put `text-tertiary` on anything lighter than `surface-hover`, and never put text on `surface-glass` without the blur. If blur is unsupported, fall back to `surface-glass-strong`.

---

## 3. Typography

| Role | Family | Fallback |
| --- | --- | --- |
| UI (Korean + Latin) | **Pretendard Variable** | Apple SD Gothic Neo, Malgun Gothic, Noto Sans KR |
| Numbers, timecode, coordinates, file names | **Geist Mono** (tabular, slashed zero) | JetBrains Mono, ui-monospace |
| Latin display (wordmark, onboarding hero) | **Geist** | Pretendard |

The Figma preview uses Noto Sans KR + Inter, which are the source fonts that Pretendard is built from. Bundle Pretendard Variable (`pretendard` npm, woff2 subset) and Geist / Geist Mono (`geist` npm) locally. **No CDN fonts:** the app must work offline.

| Style (Figma) | Size / LH | Weight | Tracking | Use |
| --- | --- | --- | --- | --- |
| Display/XL | 40 / 48 | 700 | −2.5 % | Onboarding hero |
| Display/L | 32 / 40 | 700 | −2 % | Home hero title |
| Heading/H1 | 24 / 32 | 600 | −1.5 % | Screen title (Export, Settings) |
| Heading/H2 | 18 / 26 | 600 | −1 % | Section titles, toast/modal titles |
| Heading/H3 | 15 / 22 | 600 | −0.5 % | Card titles |
| Body/L | 15 / 24 | 400 | −0.5 % | Long copy (onboarding) |
| **Body/M** | **13 / 20** | 400 | 0 | **Default UI text** |
| Body/S | 12 / 18 | 400 | 0 | Secondary copy, descriptions |
| Label/M | 13 / 16 | 500 | 0 | Buttons, tabs, list rows |
| Label/S | 12 / 16 | 500 | 0 | Inspector labels, segmented items |
| Caption | 11 / 14 | 500 | +1 % | Meta, badges, statusbar |
| Overline | 10 / 12 | 600 | +8 % UPPER | Latin-only section overlines |
| Mono/Metric XL | 32 / 36 | 600 | −3 % | KPI hero numbers |
| Mono/Metric L | 20 / 24 | 500 | −2 % | Inline metrics, timecode in HUD |
| Mono/M | 13 / 16 | 400 | 0 | Number fields, timecode |
| Mono/S | 11 / 14 | 400 | 0 | Ruler ticks, coordinates |

Rules:
- Use `word-break: keep-all` for Korean, so lines never break inside a word, and `font-feature-settings: "ss06"` (Pretendard: single-storey a, optional).
- Never set Hangul in the mono font. Units in Korean (`대`, `초`) stay in the sans font.
- Numbers that change live must be mono + `tabular-nums`, otherwise the layout jitters.
- Never use Overline (uppercase) for Korean. Use Label/S weight 600 instead.

---

## 4. Space, radius, size, layout

- **4 px grid**: `--space-N` = N × 4 px (0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16). This matches Tailwind `p-N`.
- Panel inner padding is 12–16. Inspector rows are 32 high, with a 92 px label column and an 8 px gap. Sections are separated by a 1 px `border-subtle` and use a 36 px header.
- **Radius**: xs 4 (kbd, chips) · sm 6 (fields, segment items) · md 8 (buttons) · lg 12 (cards) · xl 16 (glass panels, toast, palette) · 2xl 20 (modal, hero) · full (pills, toggles).
- **Controls**: S 28 · M 32 · L 40. Icons 14 (inline) / 16 (UI) / 20 (rail, transport).
- **Shell regions** (px at the 1440 × 900 reference; min window 1280 × 800): titlebar 40 · rail 56 · left panel 280 · inspector 320 · timeline 248 (Timeline screen: 280) · statusbar 28 · floating toolbar 40. See WIREFLOW §2.

## 5. Elevation, glass, glow, grain

Shadows are nearly invisible on ink, so depth comes from a **1 px inset top highlight** plus surface steps (`panel → raised → overlay`).

| Token | Use |
| --- | --- |
| `--shadow-elevation-1` | Cards, inputs |
| `--shadow-elevation-2` | Floating toolbar, dropdown |
| `--shadow-elevation-3` | Popover, venue picker |
| `--shadow-elevation-4` | Modal, palette, window |
| `--shadow-glass` + `.ae-glass` | Glass panels over the 3D viewport |
| `--shadow-glow-{cyan,violet,amber,red}` | Primary hover, AI processing, warn, violation pulse |
| `--shadow-focus-ring` | Every focusable element (`:focus-visible`) |

**Glass done right**:
1. Use it *only* over live content (viewport, canvas, onboarding sky).
2. Always pair the blur (28) with `saturate(140%)`, a 64 % tint, a white 8 % border and the inset highlight.
3. Text on glass is ≥ 12 px and `text-secondary` or brighter.
4. If `backdrop-filter` is unsupported or the GPU tier is low, switch to `surface-glass-strong` with no blur.

**Grain**: `.ae-grain` (SVG noise, 3.5 % overlay) goes only on the viewport and the hero, never on panels.
**Bloom**: the 3D view uses postprocessing `Bloom` (see WIREFLOW §6.4). DOM previews use `--glow-drone`.

## 6. Motion (summary — full specs in WIREFLOW.md §5–6)

| Duration | ms | Easing | curve | Use |
| --- | --- | --- | --- | --- |
| micro | 80 | standard | `cubic-bezier(.2,0,0,1)` | Default |
| fast | 140 | glide | `cubic-bezier(.05,.7,.1,1)` | Enter |
| base | 200 | launch | `cubic-bezier(.3,0,.8,.15)` | Exit |
| moderate | 280 | lume | `cubic-bezier(.16,1,.3,1)` | Tickers, glows, settle |
| slow | 400 | drift | `cubic-bezier(.65,0,.35,1)` | Camera, loops |
| slower / cinematic / scan / ambient | 600 / 900 / 1200 / 2400 | linear | — | Progress, scan, playback |

Springs (`motion`): **snappy** 520/38/1 (toggles, segment indicator, chips) · **gentle** 260/30/1 (panels, popovers, toasts) · **bouncy** 420/20/1 (success checks, keyframe drop) · **scrub** 900/60/0.6 (playhead, slider bubble).
Reduced motion: transforms become a 120 ms opacity cross-fade, ambient loops and scan lines stop, and particle assembly becomes an instant cut (tokens.css already zeroes the durations).

## 7. Iconography

- **lucide-react** (installed). Use the 24 grid with stroke 2. Render at 16 (UI), 14 (inline/meta) or 20 (rail, transport). Keep `absoluteStrokeWidth` off, so the stroke is 1.33 at 16 px.
- Colour is always `currentColor` and inherits the text token. Icon-only buttons need `aria-label` plus a Tooltip.
- Canonical mapping (lucide names): Home `House` · Studio `Sparkles` · Library `Layers` · Venues `MapPin` · Settings `Settings` · Notifications `Bell` · Command `Search`/`Command` · Import `Upload`, `FolderOpen` · Image/Video/Text/SVG `Image`, `Video`, `Type`, `PenTool` · Formation modes `Circle` (outline), `Grid2x2` (fill), `Box` (volume) · Timeline `Play`, `Pause`, `SkipBack`, `SkipForward`, `Repeat`, `Diamond` (keyframe), `Magnet` (snap), `Music` · Simulate `Camera` (viewpoint), `Sun`/`Moon`, `Wind`, `Compass`, `Crosshair` · Safety `ShieldCheck`, `ShieldAlert`, `Ruler` (separation), `Gauge` (speed), `Battery`, `Plane` (airspace) · Export `Package` (.skyc), `Table` (CSV), `FileText` (report), `Film` (video) · AI `Sparkles`, `Wand`, `Scan`, `MousePointerClick` · Status `CircleCheck`, `TriangleAlert`, `CircleX`, `Info`, `LoaderCircle`.
- Brand mark: a 20 px aurora-gradient tile with a three-drone constellation (see the Titlebar component). It is not a lucide icon.

---

## 8. Components

All components live in `app/src/renderer/src/ui/` with the Figma names. Every interactive component has these states: **Default · Hover · Pressed/Active · Focus-visible · Disabled** (+ Error where relevant). The focus ring is always `--shadow-focus-ring`.

### Button
- Anatomy: [leading icon?] label [trailing icon/kbd?]. Gap 6 (L: 8).
- Sizes: S 28 h / 10 px x / 12 px text / 14 icon · **M 32 / 12 / 13 / 16** · L 40 / 16 / 14 / 16.
- Variants:
  - **Primary**: cyan + sheen gradient + inset white 45 %, `text-on-accent`, hover = cyan-300 + Glow/Cyan. Only one per view.
  - **Secondary**: `surface-raised` + `border-default`.
  - **Ghost**: transparent, `text-secondary`, hover fill `surface-hover`.
  - **Danger**: `status-danger-subtle` + red 40 % border, `red-300` text.
  - Aurora (special): gradient fill, for upgrade/demo CTAs only.
- Motion: hover 140 ms standard (colour + glow). Press: `scale .98`, 80 ms. Loading: the label stays put, the icon becomes `LoaderCircle` spinning 1 s linear, and the width stays fixed.
- Disabled: `surface-raised`, `text-disabled`, no glow, `aria-disabled`, with a Tooltip explaining why.
- Figma props: `Variant`, `Size`, `State`, `Label` (text), `Leading icon` (bool), `Icon` (instance swap).

### IconButton
- S 28 / M 32 square, radius 6 / 8, icon 16.
- Variants: Ghost (toolbars) · Subtle (raised + border, in panels) · Accent (cyan subtle).
- `Active` = toggled on: cyan subtle fill, 30 % cyan inset ring, cyan icon.
- Requires `aria-label`; `aria-pressed` for toggles.

### SegmentedControl
- h 28, padding 2, track `#04060D` @ 60 % with `border-subtle`. Items: h 24, radius 6, padding 0 10, Label/S.
- Active item: `surface-active` + `border-strong` + inset highlight. The indicator is one element shared via `layoutId` and moves with **spring-snappy**.
- `role="radiogroup"`. Arrow keys move the selection.
- Used for: 외곽선/채우기/볼륨, 2D/3D, 원본/마스크/깊이/포인트, units.

### Slider (+ value bubble)
- Track 4 px `border-default`. Fill uses the aurora gradient with a 6 px cyan glow. Thumb 14 white with a 2 px cyan ring (Hover/Drag 16 + 7 px halo).
- The value sits right-aligned as Mono/S. While dragging, a cyan bubble shows above the thumb and follows it with **spring-scrub**.
- Keys: ←/→ step, Shift ×10, Home/End. Double-click resets to default.
- Optional ticks for snap points. Use `role="slider"` with aria-valuenow / aria-valuetext including the unit.

### NumberField
- h 28, radius 6, `surface-raised` + `border-default`.
- Anatomy: [prefix label (scrub handle)] value (mono) [unit] [stepper].
- **Scrub:** dragging the prefix changes the value (1 px = 1 step, Shift ×10, Alt ×0.1) with `cursor: ew-resize`.
- Focus: cyan border + 3 px 18 % halo. Error: red border + halo, value in red, helper text below in 11 px red-300.

### Toggle
- 32 × 18 track, 14 thumb.
- Off: `surface-active` + `border-strong`, thumb ink-100. On: cyan gradient + 8 px glow, thumb ink-950.
- The thumb moves with **spring-snappy**. `role="switch"`. The label is clickable.

### Tabs
- h 36–40, Label/M with an optional count pill. Active: text-primary plus a 2 px cyan underline with glow, shared via `layoutId` (spring-snappy).
- Inactive: text-tertiary. Hover: text-secondary. Roving tabindex.

### NavItem
- **Rail**: 40 × 40, radius 10, icon 20. Active: cyan subtle fill + a 3 × 18 cyan indicator bar at the rail's left edge with glow. The tooltip shows on the right with the shortcut (⌘1–4).
- **List**: h 32, radius 8, icon 16 + label + count. Active: `surface-active` + a 2 px left indicator.

### Toolbar (floating)
- Glass/Panel, radius 12, padding 4, IconButtons 32, 1 × 20 separators.
- Appears with y 8→0, blur 0→28, opacity, over 280 ms glide. Tool shortcuts are shown in tooltips.

### InspectorSection
- Width 320. Header 36: chevron 14 + title (12, 700) + action (`more`).
- Body: padding 0 16 14, row gap 4, rows 32 (label 92 px | control).
- Collapse animates height auto + opacity with spring-gentle. The chevron rotates 90° in 200 ms.
- Open/closed state is persisted per section.

### MetricCard (+ Sparkline)
- Width 213–216, padding 14 16 12, radius 12, `surface-raised`.
- Anatomy: label + status dot · value (Mono 28 / 600) + unit · limit line (11) · sparkline 28 h.
- Tones: Safe / Warn (limit text amber-300) / **Danger** (red 35 % border, 12 % red top gradient, red value) / Neutral.
- The value animates with Number Ticker. Sparkline: 1.5 px line, 30 % → 0 area fill, end dot, optional dashed limit line.

### TimelineTrack + KeyframeChip
- Track: h 40. Header 160 (icon + name + visibility + lock). Lane bottom border is `border-subtle`.
- Scale: px/s is zoomable from 10 to 400. Default fits the show: 1224 px / 200 s ≈ 6.1 px/s.
- **KeyframeChip**: h 28, min-width 92, radius 6. Fill is `surface-hover` + a cyan→violet 22 % overlay, with a diamond icon and the label.
  - States: Default (`border-strong`) · Selected (1.5 px cyan + glow) · Warning (amber + `TriangleAlert`).
- Transition block: h 16, radius 8, cyan→violet 38 %. The label (`7.5s · min-jerk`) shows only if the block is ≥ 96 px wide.
- Colour track: continuous gradient + white diamond keys. Camera track: blue diamonds. Music: violet waveform + beat lines. Safety: amber/red bars at violation times.
- Playhead: 2 px cyan + 8 px glow, with a timecode bubble on the ruler.

### Toast
- 360 wide, glass-strong, radius 14, padding 14.
- Anatomy: tinted icon circle 28 · title (13 / 600) · body (12) · action link · close.
- A 2 px timer bar on the top edge uses the tone colour. Tones: Success / Warning / Error / Info(AI).
- Stack: bottom-right, 16 px inset, 10 px gap, maximum 3. `role="status"`, or `alert` for Error.
- Timing: 6 s by default (Error stays until dismissed). Hover pauses the timer.

### Modal
- 520 wide, radius 20, glass-strong, scrim `surface-scrim` + blur 8.
- Header: 36 tile + title + subtitle + close. Body. Footer: tinted `#04060D66`, top border, actions right-aligned.
- The primary action is last and gets initial focus. Focus is trapped. Esc closes.
- Used for: auto-fix (레인 재계획) confirmation, destructive confirms, the venue picker (large variant, 880 wide).

### ProgressRow
- 520 wide, padding 12 14, radius 10.
- Anatomy: 36 tile · name (13 / 600) + status (mono 11) · meta (11) · 4 px bar · trailing action.
- States: Queued (x) · Downloading (aurora bar + shimmer, pause) · Done (green bar + `CircleCheck`) · Error (red border/bar + Danger S "다시 시도").

### VenueCard
- 248 wide, radius 14.
- Anatomy: 248 × 120 night thumbnail (baked venue render) · name KO (14 / 600) + EN (11) · meta (show box, viewpoint count) · airspace badge.
- Hover: y −2 + `border-strong`. Selected: 1.5 px cyan + glow + check (spring-bouncy).

### ProjectCard
- 300–312 wide, radius 14.
- Anatomy: 150–168 h thumbnail (formation render) · title · meta (`드론 500 · 노들섬 · 3:20`) · footer: StatusBadge · updated time · avatars.
- Hover: thumbnail bloom +20 % + ±4 px parallax.
- Interactions: double-click opens. The context menu offers 이름 변경 / 복제 / 내보내기 / 삭제.

### StatusBadge
- h 20, pill: dot 6 (glow) + label 11 / 500, with a 12 % tone fill and a 30 % tone ring.
- Tones: Safe `안전 통과`, Warn `경고 N`, Danger `위반 N`, Info, Neutral `초안`, AI `AI 분석`.
- The label must always carry the meaning. Colour is never the only signal.

### Tooltip
- `surface-overlay` + `border-strong`, radius 6, padding 6 8, Label/S + optional Kbd, with a 5 px caret.
- Delay 400 ms for the first tooltip, 0 ms while moving between tooltips. Enter: fade + scale .96→1 in 140 ms.

### CommandPalette
- 640 wide, glass-strong, radius 16, top offset 80–120.
- Input row 56: search icon (cyan) · query · scope segmented (전체/장소/명령/프로젝트) · `Esc`.
- Results are grouped (장소, 명령, 최근 프로젝트). Rows are 40 high: 26 icon tile · title · description · shortcut. The selected row gets cyan subtle fill + a 2 px indicator.
- Footer: key hints.
- Matching is fuzzy and supports Hangul initial-consonant (초성) search: `ㄴㄷㅅ` → 노들섬.

### Shell
- **Titlebar** (40): macOS traffic lights at 16 px · logo + "Aerolume Studio" · `/` breadcrumb (workspace + PRO, or project + cloud save state) · **pipeline stepper**, centred on the window (생성 · 편대 · 안무 · 시뮬레이션 · 안전 · 내보내기) · search (220 on Home, 112 in projects, ⌘K) · GPU chip (Home/Settings only) · avatars · 공유.
  - Windows: caption buttons sit on the right (46 × 40 each; close hover `#E81123`) and the search/share group moves left by 138.
  - The titlebar is draggable (`-webkit-app-region: drag`); controls opt out with `no-drag`.
- **Rail** (56): 홈 · 스튜디오 · 라이브러리 · 장소 at the top; 알림 (unread cyan dot) · 설정 · account avatar at the bottom.
- **Statusbar** (28): engine state dot + text, drones, duration, venue, min separation at the left; GPU %, VRAM, fps and version at the right. All values are Mono/S. Items are clickable shortcuts to the relevant panel.

### Kbd / Chip
- **Kbd**: Mono 11, padding 1 5, radius 4, white 5 % fill + `border-default`.
- **Chip**: h 24, radius 6, 11 px, white 4 % fill + `border-subtle`. Used in viewport HUD rows.

---

## 9. Data visualisation

- Status colours are reserved for status. For categorical series use cyan, violet, magenta, amber, blue, green **in that order**.
- Thresholds are drawn as dashed or solid lines in the status colour with a mono label (`2.0 m 한계`). Bars below a limit turn red, bars near it turn amber.
- Axes: Mono/S `text-tertiary`. Gridlines: `border-subtle`. Charts never use drop shadows. Glow is only for the "current" mark (playhead, selected violation).
- Airspace overlays (P-73, CTR) are always marked **"참고용 — 법적 자문 아님"**.

## 10. Accessibility checklist

- Text contrast is ≥ 4.5:1 (see §2.4). Large numbers and non-text UI are ≥ 3:1.
- `:focus-visible` shows a 2 px cyan ring with a 2 px gap on **every** interactive element, including canvas tools and timeline chips (arrow keys move by 1 frame, Shift by 1 s).
- Colour is never the only signal: badges have labels and violation markers have icons and tooltips.
- `prefers-reduced-motion` plus the in-app "모션 줄이기" setting (`html.reduce-motion`) apply the same overrides.
- Photosensitivity: show content flashing > 3 Hz is blocked by default (the "깜빡임 금지" toggle) and safety-checked. This is a viewer-safety rule for the drone show itself.
- Hit targets are ≥ 28 × 28 (rail 40). Every icon-only control has an `aria-label`. The viewport exposes an `aria-live` summary ("재생 01:12, 경고 1").
- Language: `lang="ko"`. Use English technical terms the way users speak them (WebGPU, Chamfer, min-jerk, .skyc).

## 11. Voice and copy

- Korean, polite 해요체, short and active: "편대 만들기", "다시 시도", "놓으면 바로 분석을 시작해요".
- Numbers always carry units and limits (`2.31 m ✓ ≥ 2.0`). Times are `mm:ss.ff`. Coordinates are `37.5172, 126.9580`.
- Errors say what happened, then what to do next ("전경을 찾지 못했어요 → 포함 점 추가 / 프리셋 변경 / 임계값 0.45").
- Regulatory copy is never phrased as legal advice. Always append "참고용".
