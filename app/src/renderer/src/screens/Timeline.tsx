import { useEffect, useRef, useState } from 'react'
import { motion, Reorder } from 'motion/react'
import { Diamond, GripVertical, Building2, Wand2 } from 'lucide-react'
import { clock, useStudio } from '@renderer/state/store'
import { ShowCanvas } from '@renderer/scene/ShowCanvas'
import { PlaybackBar } from '@renderer/ui/PlaybackBar'
import { Badge, Button, NumberField, Section, cx, spring } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

const HEADER = 160

export function Timeline(): React.JSX.Element {
  const s = useStudio()
  const { plan, metrics, keyframes } = s
  const [pps, setPps] = useState(12) // px per second
  const head = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!plan && keyframes.length) s.rebuild()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let raf = 0
    const tick = (): void => {
      if (head.current) head.current.style.transform = `translateX(${clock.t * pps}px)`
      if (bubble.current) bubble.current.textContent = clock.t.toFixed(2) + 's'
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [pps])

  const k = keyframes[s.selected]
  const width = (plan?.duration ?? 60) * pps + 200
  const holds = plan?.segments.filter((x) => x.kind === 'hold') ?? []
  const trans = plan?.segments.filter((x) => x.kind === 'transition') ?? []
  const seekX = (clientX: number): void => {
    const r = scroller.current!.getBoundingClientRect()
    clock.t = Math.max(0, Math.min(plan?.duration ?? 0, (clientX - r.left + scroller.current!.scrollLeft) / pps))
  }
  const replan = (): void => void s.rebuild().then(() => toast('info', '경로를 다시 계획했습니다', `${useStudio.getState().plan?.duration.toFixed(1)}초`))

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex-1 min-h-0 flex">
        <div className="relative flex-1 min-w-0">
          <ShowCanvas plan={plan} trails />
          <div className="absolute bottom-3 inset-x-3">
            <PlaybackBar />
          </div>
          {!plan && keyframes.length < 2 && (
            <div className="absolute inset-0 grid place-items-center text-fg-muted text-[13px]">장면을 2개 이상 추가하면 전환 경로가 계획됩니다</div>
          )}
        </div>
        <aside className="w-[var(--layout-inspector)] shrink-0 bg-panel border-l border-line-subtle overflow-y-auto">
          <Section title="선택한 장면">
            {k ? (
              <>
                <div className="flex items-center gap-2.5">
                  <img src={k.thumb} alt="" className="size-10 rounded-sm border border-line-subtle" />
                  <input value={k.name} onChange={(e) => s.updateKeyframe(s.selected, { name: e.target.value })} className="flex-1 h-8 px-2 rounded-md bg-ink-950/60 border border-line text-[13px] outline-none focus:border-accent" />
                </div>
                <NumberField label="유지 시간" unit="s" min={0} step={0.5} value={k.hold} onChange={(hold) => s.updateKeyframe(s.selected, { hold })} />
                <NumberField label="진입 전환 (빈칸=최단 안전)" unit="s" min={0} step={0.5} value={k.transition ?? NaN} onChange={(transition) => s.updateKeyframe(s.selected, { transition })} />
                {k.transition !== undefined && (
                  <Button size="sm" variant="ghost" onClick={() => s.updateKeyframe(s.selected, { transition: undefined })}>
                    최단 안전 시간으로 되돌리기
                  </Button>
                )}
              </>
            ) : (
              <div className="text-[12px] text-fg-subtle">장면이 없습니다</div>
            )}
          </Section>
          <Section title="동역학 한계">
            <NumberField label="수평 최고 속도" unit="m/s" step={0.5} value={s.limits.maxSpeed} onChange={(maxSpeed) => s.set({ limits: { ...s.limits, maxSpeed } })} />
            <NumberField label="수직 최고 속도" unit="m/s" step={0.5} value={s.limits.maxVerticalSpeed} onChange={(maxVerticalSpeed) => s.set({ limits: { ...s.limits, maxVerticalSpeed } })} />
            <NumberField label="최고 가속도" unit="m/s²" step={0.5} value={s.limits.maxAccel} onChange={(maxAccel) => s.set({ limits: { ...s.limits, maxAccel } })} />
            <NumberField label="최소 이격" unit="m" step={0.1} value={s.limits.minSeparation} onChange={(minSeparation) => s.set({ limits: { ...s.limits, minSeparation } })} />
            <NumberField label="최고 고도" unit="m" step={5} value={s.limits.maxAltitude} onChange={(maxAltitude) => s.set({ limits: { ...s.limits, maxAltitude } })} />
          </Section>
          <div className="p-4 flex gap-2">
            <Button className="flex-1" icon={Wand2} loading={s.planning} onClick={replan}>
              다시 계획
            </Button>
            <Button className="flex-1" variant="primary" icon={Building2} onClick={() => s.go('simulate')} disabled={!plan}>
              서울에서 보기
            </Button>
          </div>
        </aside>
      </div>

      {/* ---------- timeline panel ---------- */}
      <section className="h-[280px] shrink-0 bg-panel border-t border-line-subtle flex flex-col">
        <div className="h-10 flex items-center gap-3 px-3 border-b border-line-subtle">
          <span className="text-[12px] font-semibold">타임라인</span>
          {plan && <Badge tone="info">{plan.duration.toFixed(1)}s</Badge>}
          {metrics && (metrics.violations.length ? <Badge tone="danger" dot>위반 {metrics.violations.length}</Badge> : <Badge tone="safe" dot>무충돌</Badge>)}
          <div className="ml-auto flex items-center gap-2 text-[11px] text-fg-subtle">
            확대
            <input type="range" min={2} max={40} value={pps} onChange={(e) => setPps(Number(e.target.value))} className="w-28 accent-[var(--color-accent-primary)]" aria-label="타임라인 확대" />
          </div>
        </div>
        <div className="flex-1 flex min-h-0">
          <div className="shrink-0 border-r border-line-subtle text-[12px] text-fg-muted" style={{ width: HEADER }}>
            <div className="h-7 border-b border-line-subtle" />
            {['장면 (드래그로 순서)', '전환', '조명 색', '안전'].map((t) => (
              <div key={t} className="h-10 px-3 flex items-center border-b border-line-subtle/50">{t}</div>
            ))}
          </div>
          <div ref={scroller} className="relative flex-1 overflow-x-auto overflow-y-hidden" onWheel={(e) => e.ctrlKey && setPps((p) => Math.max(2, Math.min(40, p * (e.deltaY < 0 ? 1.15 : 0.87))))}>
            <div className="relative h-full" style={{ width }}>
              {/* ruler */}
              <div className="h-7 border-b border-line-subtle relative cursor-pointer" onPointerDown={(e) => ((e.target as HTMLElement).setPointerCapture(e.pointerId), seekX(e.clientX))} onPointerMove={(e) => e.buttons && seekX(e.clientX)}>
                {Array.from({ length: Math.ceil(width / pps / 5) }, (_, i) => (
                  <span key={i} className="absolute top-0 h-full border-l border-line-subtle ae-num text-[10px] text-fg-subtle pl-1 pt-1" style={{ left: i * 5 * pps }}>
                    {i * 5}s
                  </span>
                ))}
              </div>
              {/* scenes (hold chips, reorderable) */}
              <Reorder.Group axis="x" values={keyframes} onReorder={(next) => useStudio.setState({ keyframes: next, dirty: true, plan: undefined })} className="relative h-10 border-b border-line-subtle/50">
                {keyframes.map((kf, i) => {
                  const h = holds[i]
                  return (
                    <Reorder.Item
                      key={kf.id}
                      value={kf}
                      onDragEnd={replan}
                      className={cx('absolute top-1.5 h-7 rounded-md px-2 flex items-center gap-1.5 text-[11px] cursor-grab active:cursor-grabbing border', i === s.selected ? 'bg-accent-soft border-accent/50 text-fg' : 'bg-raised border-line text-fg-muted')}
                      style={{ left: h ? h.t0 * pps : i * 60, width: h ? Math.max(48, (h.t1 - h.t0) * pps) : 56 }}
                      onClick={() => (s.select(i), h && (clock.t = h.t0))}
                      transition={spring.gentle}
                    >
                      <GripVertical size={11} className="shrink-0 opacity-50" />
                      <Diamond size={10} className="shrink-0 text-accent" />
                      <span className="truncate">{kf.name}</span>
                    </Reorder.Item>
                  )
                })}
              </Reorder.Group>
              {/* transitions */}
              <div className="relative h-10 border-b border-line-subtle/50">
                {trans.map((t, i) => (
                  <div key={i} className="absolute top-3 h-4 rounded-sm bg-[image:var(--gradient-aurora)] opacity-30" style={{ left: t.t0 * pps, width: (t.t1 - t.t0) * pps }} title={`${(t.t1 - t.t0).toFixed(1)}s · ${t.paths[0].length > 2 ? '레인 우회' : '직선(CAPT)'}`} />
                ))}
              </div>
              {/* colour track */}
              <div className="relative h-10 border-b border-line-subtle/50">
                {holds.map((h, i) => {
                  const c = h.colorsTo
                  const pick = (j: number): string => `rgb(${c[j].map((v) => Math.round(v * 255)).join(',')})`
                  return <div key={i} className="absolute top-3 h-4 rounded-sm" style={{ left: h.t0 * pps, width: (h.t1 - h.t0) * pps, background: `linear-gradient(90deg, ${pick(0)}, ${pick(Math.floor(c.length / 2))}, ${pick(c.length - 1)})` }} />
                })}
              </div>
              {/* safety markers */}
              <div className="relative h-10">
                {metrics?.violations.slice(0, 400).map((v, i) => (
                  <button key={i} title={`${v.kind} · 드론 ${v.drones.map((d) => d + 1).join(',')} · ${v.value.toFixed(2)}/${v.limit}`} onClick={() => (clock.t = v.t)} className={cx('absolute top-2.5 size-3 -ml-1.5 rotate-45 rounded-[2px]', v.kind === 'separation' || v.kind === 'geofence' || v.kind === 'altitude' ? 'bg-danger shadow-glow-danger' : 'bg-warn')} style={{ left: v.t * pps }} />
                ))}
              </div>
              {/* playhead */}
              <motion.div ref={head} className="absolute top-0 bottom-0 left-0 w-0.5 bg-accent shadow-glow pointer-events-none">
                <span ref={bubble} className="absolute -top-0 left-1 rounded-xs bg-accent text-fg-on-accent ae-num text-[10px] px-1">0.00s</span>
              </motion.div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
