import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Film, Type, Shapes, MousePointerClick, Layers, ArrowRight, Trash2, ScanLine, CircleDot, Box, X } from 'lucide-react'
import type { ShapeTarget } from '@shared/types'
import { analyzeImage, analyzeVideo, textToTarget, svgToTarget, type Pipeline, type PromptPoint } from '@renderer/core/cv'
import { TEMPLATES, templateTarget, type TemplateId } from '@renderer/core/show'
import { useStudio } from '@renderer/state/store'
import { targetThumb } from '@renderer/state/demo'
import { Badge, Button, IconButton, Section, Segmented, Slider, Toggle, cx, ease, spring } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

type Source = { kind: 'image' | 'video'; name: string; blob: Blob; url: string } | null

export function Create(): React.JSX.Element {
  const { keyframes, selected, select, addKeyframe, removeKeyframe, go } = useStudio()
  const [source, setSource] = useState<Source>(null)
  const [pipeline, setPipeline] = useState<Pipeline>('auto')
  const [depth, setDepth] = useState(true)
  const [lineDetail, setLineDetail] = useState(0.5)
  const [view, setView] = useState<'overlay' | 'points' | 'depth'>('overlay')
  const [points, setPoints] = useState<PromptPoint[]>([])
  const [result, setResult] = useState<ShapeTarget | null>(null)
  const [busy, setBusy] = useState<{ stage: string; progress: number } | null>(null)
  const [text, setText] = useState('')
  const abort = useRef<AbortController | null>(null)
  const detailTimer = useRef<number>(0)
  const fileInput = useRef<HTMLInputElement>(null)

  const run = async (src: Source, opts: { pipeline: Pipeline; points?: PromptPoint[]; lineDetail?: number }): Promise<void> => {
    if (!src) return
    abort.current?.abort()
    const ac = (abort.current = new AbortController())
    setBusy({ stage: '분석 준비', progress: 0 })
    try {
      if (src.kind === 'video') {
        const seq = await analyzeVideo(src.blob, { pipeline: opts.pipeline, depth, lineDetail, fps: 6, maxFrames: 24, signal: ac.signal, onProgress: (p) => setBusy(p) })
        seq.frames.forEach((f, i) => addKeyframe({ name: `${src.name} #${i + 1}`, target: f.target, thumb: targetThumb(f.target), hold: 0, mode: 'fill' }))
        toast('success', `영상 ${seq.frames.length}프레임을 장면으로 추가했습니다`, `추적 ${seq.tracks?.length ?? 0}개 · ${seq.frames[0]?.target.meta.pipeline}`)
        setResult(seq.frames[0]?.target ?? null)
      } else {
        const t = await analyzeImage(src.blob, { pipeline: opts.pipeline, points: opts.points, depth, lineDetail: opts.lineDetail ?? lineDetail, signal: ac.signal, onProgress: (p) => setBusy(p) })
        setResult(t)
        const warn = (t.meta as { warning?: string }).warning
        if (warn) toast('warn', 'AI 모델을 쓰지 못해 대체 처리했습니다', warn)
      }
    } catch (e) {
      if (!ac.signal.aborted) toast('error', 'CV 분석 실패', e instanceof Error ? e.message : String(e))
    } finally {
      if (abort.current === ac) setBusy(null)
    }
  }

  const onFile = async (f: File): Promise<void> => {
    if (f.type === 'image/svg+xml' || f.name.endsWith('.svg')) {
      const t = await svgToTarget(await f.text())
      setSource(null)
      setResult(t)
      return
    }
    const s: Source = { kind: f.type.startsWith('video') ? 'video' : 'image', name: f.name.replace(/\.[^.]+$/, ''), blob: f, url: URL.createObjectURL(f) }
    setSource(s)
    setPoints([])
    setResult(null)
    run(s, { pipeline })
  }

  const isLines = (t: ShapeTarget): boolean => /lineart|ink|mangaline|informative|:lines|edges/.test(t.meta.pipeline)
  const accept = (): void => {
    if (!result) return
    // strokes stay in the drawing plane: depth would scatter the lines
    const mode = isLines(result) ? 'fill' : result.points.some((p) => p.z !== 0) ? 'volume' : 'fill'
    const first = useStudio.getState().keyframes.length === 0
    addKeyframe({ name: source?.name ?? (text || '장면'), target: result, thumb: targetThumb(result), mode })
    let extra = ''
    if (first && isLines(result)) {
      // line art reads well only with dense drones along the strokes: use the shape's safe capacity (capped)
      const st = useStudio.getState()
      const cap = Math.min(1200, Math.floor(st.capacity(st.keyframes.length - 1) / 10) * 10)
      if (cap >= 20 && cap !== st.droneCount) {
        st.set({ droneCount: cap })
        extra = cap > st.droneCount ? ` · 선이 촘촘하도록 드론 ${cap}대로 늘림` : ` · 안전 간격 확보를 위해 드론 ${cap}대로 조정`
      }
    }
    toast('success', '장면에 추가했습니다', `후보점 ${result.points.length.toLocaleString()}개 · ${result.meta.pipeline}${extra}`)
  }

  useEffect(() => () => abort.current?.abort(), [])
  // files can also arrive from outside the screen (OS "open with", QA automation)
  useEffect(() => {
    const h = (e: Event): void => void onFile((e as CustomEvent<File>).detail)
    window.addEventListener('aerolume:file', h)
    return () => window.removeEventListener('aerolume:file', h)
  })

  return (
    <div className="absolute inset-0 flex">
      {/* ---------- sidebar: inputs + scenes ---------- */}
      <aside className="w-[var(--layout-sidebar)] shrink-0 bg-panel border-r border-line-subtle flex flex-col">
        <Section title="입력">
          <input ref={fileInput} type="file" accept="image/*,video/*,.svg" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <div className="grid grid-cols-2 gap-2">
            <SourceTile icon={ImagePlus} label="이미지 · SVG" onClick={() => fileInput.current?.click()} />
            <SourceTile icon={Film} label="영상" onClick={() => fileInput.current?.click()} />
          </div>
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && text && (setSource(null), setResult(textToTarget(text)))}
              placeholder="텍스트 (예: 서울 2026)"
              className="flex-1 h-8 px-2.5 rounded-md bg-ink-950/60 border border-line text-[13px] outline-none focus:border-accent"
            />
            <IconButton icon={Type} label="텍스트로 형상 만들기" onClick={() => text && (setSource(null), setResult(textToTarget(text)))} />
          </div>
        </Section>
        {/* optional starter shapes: collapsed so a new project does not look pre-filled */}
        <Section title="기본 도형 템플릿 (선택)" defaultOpen={false}>
          <div className="grid grid-cols-3 gap-2">
            {TEMPLATES.map((t) => (
              <button key={t.id} onClick={() => (setSource(null), setResult(templateTarget(t.id as TemplateId)))} className="group rounded-md bg-raised border border-line-subtle hover:border-line-strong p-2 text-[11px] text-fg-muted hover:text-fg transition-colors">
                <Shapes size={16} className="mx-auto mb-1 text-fg-subtle group-hover:text-accent transition-colors" />
                {t.nameKo}
              </button>
            ))}
          </div>
        </Section>
        <div className="flex items-center justify-between px-4 h-10">
          <span className="overline">장면 {keyframes.length}</span>
          <Button size="sm" variant="ghost" iconRight={ArrowRight} onClick={() => go('formation')} disabled={!keyframes.length}>
            편대
          </Button>
        </div>
        <ol className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
          <AnimatePresence initial={false}>
            {keyframes.map((k, i) => (
              <motion.li key={k.id} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} transition={spring.gentle}>
                <button onClick={() => select(i)} className={cx('group w-full flex items-center gap-2.5 p-1.5 rounded-md text-left transition-colors', i === selected ? 'bg-accent-soft' : 'hover:bg-hover')}>
                  <img src={k.thumb} alt="" className="size-10 rounded-sm border border-line-subtle object-cover" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] truncate">{k.name}</span>
                    <span className="block text-[11px] text-fg-subtle">{k.target.meta.pipeline.split(':')[0]} · {k.mode}</span>
                  </span>
                  <span role="button" aria-label="장면 삭제" onClick={(e) => (e.stopPropagation(), removeKeyframe(i))} className="opacity-0 group-hover:opacity-100 p-1 text-fg-subtle hover:text-danger">
                    <Trash2 size={14} />
                  </span>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
          {!keyframes.length && <li className="px-3 py-6 text-center text-[12px] text-fg-subtle">이미지·영상·텍스트를 분석해 장면을 추가하세요</li>}
        </ol>
      </aside>

      {/* ---------- canvas ---------- */}
      <section
        className="relative flex-1 min-w-0 bg-canvas"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const f = e.dataTransfer.files[0]
          if (f) onFile(f)
        }}
      >
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 ae-glass rounded-lg p-1">
          <Segmented
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'overlay', label: '마스크', icon: Layers },
              { value: 'points', label: '후보점', icon: CircleDot },
              { value: 'depth', label: '깊이', icon: Box }
            ]}
          />
        </div>
        {source || result ? (
          <AnalysisView
            source={source}
            result={result}
            view={view}
            busy={busy}
            points={points}
            onClick={(p) => {
              if (!source || source.kind !== 'image') return
              const next = [...points, p]
              setPoints(next)
              setPipeline('prompt')
              run(source, { pipeline: 'prompt', points: next })
            }}
          />
        ) : (
          <DropZone onPick={() => fileInput.current?.click()} />
        )}
        {busy && <BusyChip busy={busy} onCancel={() => (abort.current?.abort(), setBusy(null))} />}
      </section>

      {/* ---------- inspector ---------- */}
      <aside className="w-[var(--layout-inspector)] shrink-0 bg-panel border-l border-line-subtle flex flex-col">
        <Section title="CV 파이프라인">
          <div className="grid grid-cols-1 gap-1.5">
            {(
              [
                ['auto', '자동', '일러스트 → 라인아트 · 투명 배경 → 피사체 → 고전'],
                ['subject', '피사체 분할', 'SAM 2.1 자동 박스 프롬프트'],
                ['prompt', '클릭 분할', '캔버스 클릭: 포함 / Alt+클릭: 제외'],
                ['lineart', '라인아트 (선 따기)', '그림의 선을 그대로 따라 그리기'],
                ['classic', '고전 (모델 없음)', 'Otsu · 모폴로지 · Suzuki–Abe 윤곽']
              ] as Array<[Pipeline, string, string]>
            ).map(([id, label, hint]) => (
              <button key={id} onClick={() => (setPipeline(id), source && run(source, { pipeline: id, points }))} className={cx('relative text-left rounded-md px-3 py-2 border transition-colors', pipeline === id ? 'border-accent/60 bg-accent-soft' : 'border-line-subtle hover:bg-hover')}>
                <div className="text-[13px] font-medium flex items-center gap-1.5">
                                    {label}
                </div>
                <div className="text-[11px] text-fg-subtle">{hint}</div>
              </button>
            ))}
          </div>
          <Toggle label="깊이 추정 (Depth Anything V2) → 입체 편대" checked={depth} onChange={(v) => (setDepth(v), source && run(source, { pipeline, points }))} />
          {(pipeline === 'lineart' || pipeline === 'auto') && (
            <Slider
              label="선 디테일 (굵은 외곽선 ↔ 머리결·주름)"
              value={lineDetail}
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => {
                setLineDetail(v)
                clearTimeout(detailTimer.current)
                detailTimer.current = window.setTimeout(() => source && run(source, { pipeline, points, lineDetail: v }), 250)
              }}
            />
          )}
          {points.length > 0 && (
            <Button size="sm" variant="ghost" icon={X} onClick={() => (setPoints([]), source && run(source, { pipeline: 'auto' }))}>
              클릭 {points.length}개 지우기
            </Button>
          )}
        </Section>
        <Section title="분석 결과">
          {result ? (
            <div className="space-y-2 text-[12px]">
              <Row k="파이프라인" v={result.meta.pipeline} />
              <Row k="장치" v={<Badge tone={result.meta.device === 'classic' ? 'neutral' : 'safe'}>{(result.meta as { backend?: string }).backend ?? result.meta.device}</Badge>} />
              <Row k="모델" v={result.meta.models.join(', ') || '없음'} />
              <Row k="소요" v={`${result.meta.ms.toFixed(0)} ms`} />
              <Row k="후보점" v={result.points.length.toLocaleString()} />
              <Row k="윤곽" v={`${result.contours.length}개`} />
              <Row k="깊이" v={result.points.some((p) => p.z !== 0) ? '있음 (volume 가능)' : '평면'} />
              {isLines(result) && <Row k="선" v={`${result.contours.length}개 획`} />}
              {(result.meta as { warning?: string }).warning && <div className="rounded-md border border-warn/40 bg-warn-soft text-warn px-2.5 py-2 text-[11px] leading-[16px]">{(result.meta as { warning?: string }).warning}</div>}
            </div>
          ) : (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="ae-skeleton h-4" style={{ width: `${90 - i * 12}%` }} />
              ))}
            </div>
          )}
        </Section>
        <div className="mt-auto p-4">
          <Button variant="primary" size="lg" className="w-full" icon={MousePointerClick} disabled={!result || !!busy} onClick={accept}>
            장면으로 추가
          </Button>
        </div>
      </aside>
    </div>
  )
}

const Row = ({ k, v }: { k: string; v: React.ReactNode }): React.JSX.Element => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-fg-subtle">{k}</span>
    <span className="text-fg-muted truncate text-right">{v}</span>
  </div>
)

function SourceTile({ icon: Icon, label, onClick }: { icon: typeof ImagePlus; label: string; onClick: () => void }): React.JSX.Element {
  return (
    <motion.button whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }} onClick={onClick} className="rounded-lg border border-dashed border-line-strong bg-raised/60 hover:border-accent/60 hover:bg-accent-soft py-3 text-[12px] text-fg-muted hover:text-fg transition-colors">
      <Icon size={18} className="mx-auto mb-1 text-accent" />
      {label}
    </motion.button>
  )
}

function DropZone({ onPick }: { onPick: () => void }): React.JSX.Element {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <motion.button
        onClick={onPick}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5, ease: ease.glide }}
        className="group relative w-[520px] rounded-2xl border border-dashed border-line-strong px-10 py-14 text-center hover:border-accent/70 transition-colors"
      >
        <div className="absolute inset-0 rounded-2xl bg-[radial-gradient(ellipse_at_center,rgb(63_227_255/0.08),transparent_70%)] opacity-0 group-hover:opacity-100 transition-opacity" />
        <ImagePlus size={36} className="mx-auto text-accent mb-4" strokeWidth={1.4} />
        <div className="text-[18px] font-medium">이미지 · 영상 · SVG를 끌어다 놓으세요</div>
        <div className="mt-2 text-[13px] text-fg-muted">SAM 2.1 피사체 분할 · Depth Anything V2 깊이 · Lucas–Kanade 추적이 이 PC의 GPU에서 실행됩니다</div>
        <div className="mt-1 text-[12px] text-fg-subtle">인터넷 없이도 고전 파이프라인으로 동작</div>
      </motion.button>
    </div>
  )
}

const STAGE: Record<string, string> = {
  decode: '디코딩',
  frames: '프레임 추출',
  segment: '분할 (SAM 2.1 / 고전)',
  depth: '깊이 추정 (Depth Anything V2)',
  sample: '후보점 샘플링',
  track: '프레임 간 추적 (Lucas–Kanade)'
}
const stageLabel = (s: string): string => (s.startsWith('download:') ? `모델 다운로드 · ${s.slice(9)}` : (STAGE[s] ?? s))

function BusyChip({ busy, onCancel }: { busy: { stage: string; progress: number }; onCancel: () => void }): React.JSX.Element {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 ae-glass rounded-xl px-4 py-2.5 flex items-center gap-3 w-[380px]">
      <ScanLine size={16} className="text-accent" />
      <div className="flex-1">
        <div className="text-[12px] flex justify-between">
          <span>{stageLabel(busy.stage)}</span>
          <span className="ae-num text-fg-subtle">{Math.round(busy.progress * 100)}%</span>
        </div>
        <div className="mt-1 h-1 rounded-full bg-ink-600 overflow-hidden">
          <motion.div className="h-full bg-accent" animate={{ width: `${Math.max(4, busy.progress * 100)}%` }} transition={spring.gentle} />
        </div>
      </div>
      <button onClick={onCancel} className="text-[12px] text-fg-subtle hover:text-fg">취소</button>
    </motion.div>
  )
}

/** source image + mask/points/depth overlay, scan-line while busy, click-to-refine markers */
function AnalysisView({ source, result, view, busy, points, onClick }: { source: Source; result: ShapeTarget | null; view: 'overlay' | 'points' | 'depth'; busy: unknown; points: PromptPoint[]; onClick: (p: PromptPoint) => void }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [nat, setNat] = useState<number>()
  useEffect(() => {
    if (!source || source.kind !== 'image') return
    const im = new Image()
    im.onload = () => setNat(im.naturalWidth / im.naturalHeight)
    im.src = source.url
  }, [source])
  const aspect = result ? result.width / result.height : (nat ?? 16 / 9)

  useEffect(() => {
    const c = canvas.current
    if (!c || !result) return
    const g = c.getContext('2d')!
    c.width = result.width
    c.height = result.height
    g.clearRect(0, 0, c.width, c.height)
    const strokes = /lineart|ink|mangaline|informative|:lines|edges/.test(result.meta.pipeline)
    if (view === 'overlay' && strokes) {
      // line art: draw the traced strokes themselves (open polylines) over the image
      g.strokeStyle = '#e9fcc8'
      g.lineWidth = Math.max(1.5, result.width / 600)
      g.lineJoin = g.lineCap = 'round'
      g.shadowColor = '#dafa9c'
      g.shadowBlur = 6
      for (const ct of result.contours) {
        g.beginPath()
        ct.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.stroke()
      }
    } else if (view === 'overlay' && result.mask) {
      const img = g.createImageData(result.width, result.height)
      for (let i = 0; i < result.mask.length; i++)
        if (result.mask[i]) {
          img.data[i * 4] = 218
          img.data[i * 4 + 1] = 250
          img.data[i * 4 + 2] = 156
          img.data[i * 4 + 3] = 70
        }
      g.putImageData(img, 0, 0)
      g.strokeStyle = '#e9fcc8'
      g.lineWidth = Math.max(1.5, result.width / 500)
      g.shadowColor = '#dafa9c'
      g.shadowBlur = 8
      for (const ct of result.contours) {
        g.beginPath()
        ct.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.stroke()
      }
    } else {
      // points live in normalised mask-bbox space; map back over the raster
      const s = Math.min(result.width, result.height) * 0.92
      const step = Math.max(1, Math.floor(result.points.length / 9000))
      for (let i = 0; i < result.points.length; i += step) {
        const p = result.points[i]
        if (view === 'depth') {
          const d = (p.z + 0.5) * 255
          g.fillStyle = `rgb(${d * 0.6},${d * 0.4 + 40},${255 - d * 0.5})`
        } else g.fillStyle = `rgba(${p.color.map((v) => Math.round(v * 255)).join(',')},${0.4 + 0.6 * p.w})`
        g.fillRect(result.width / 2 + p.x * s - 1, result.height / 2 - p.y * s - 1, 2.2, 2.2)
      }
    }
  }, [result, view])

  return (
    <div className="absolute inset-0 grid place-items-center p-10">
      <div
        ref={box}
        className={cx('relative max-w-full max-h-full overflow-hidden rounded-lg shadow-e3', source?.kind === 'image' && 'cursor-crosshair')}
        style={{ aspectRatio: String(aspect), height: aspect > 1.4 ? 'auto' : '100%', width: aspect > 1.4 ? '100%' : 'auto' }}
        onClick={(e) => {
          const r = box.current!.getBoundingClientRect()
          onClick({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, label: e.altKey ? 0 : 1 })
        }}
      >
        {source?.kind === 'image' && (view === 'overlay' || !result) && <img src={source.url} alt="" className="absolute inset-0 w-full h-full object-contain opacity-70" />}
        {source?.kind === 'video' && <video src={source.url} className="absolute inset-0 w-full h-full object-contain opacity-60" muted autoPlay loop />}
        <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
        {points.map((p, i) => (
          <motion.span key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={spring.bouncy} className={cx('absolute size-3 -ml-1.5 -mt-1.5 rounded-full border-2 border-white', p.label ? 'bg-safe' : 'bg-danger')} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} />
        ))}
        {busy ? <div className="absolute inset-x-0 h-24 bg-[image:var(--gradient-scan)] opacity-60 mix-blend-screen animate-scan pointer-events-none" /> : null}
      </div>
    </div>
  )
}
