import { useEffect, useRef } from 'react'
import { Pause, Play, SkipBack, Repeat } from 'lucide-react'
import { clock, useStudio } from '@renderer/state/store'
import { Segmented, cx } from './kit'

const fmt = (t: number): string => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`

/** transport + scrubber. Reads the shared clock every frame without re-rendering React. */
export function PlaybackBar({ className }: { className?: string }): React.JSX.Element | null {
  const { plan, playing, setPlaying, speed, setSpeed, keyframes } = useStudio()
  const fill = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  const track = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let raf = 0
    const tick = (): void => {
      const d = useStudio.getState().plan?.duration ?? 1
      const pct = `${(clock.t / d) * 100}%`
      if (fill.current) fill.current.style.width = pct
      if (head.current) head.current.style.left = pct
      if (time.current) time.current.textContent = fmt(clock.t)
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) (e.preventDefault(), setPlaying(!useStudio.getState().playing))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPlaying])

  if (!plan) return null
  const seek = (clientX: number): void => {
    const r = track.current!.getBoundingClientRect()
    clock.t = Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * plan.duration
  }
  const holds = plan.segments.filter((s) => s.kind === 'hold')

  return (
    <div className={cx('ae-glass rounded-xl h-14 px-3 flex items-center gap-3', className)}>
      <button aria-label="처음으로" className="text-fg-muted hover:text-fg" onClick={() => (clock.t = 0)}>
        <SkipBack size={18} />
      </button>
      <button aria-label={playing ? '일시정지' : '재생'} onClick={() => setPlaying(!playing)} className="size-9 rounded-full bg-accent text-fg-on-accent grid place-items-center shadow-glow hover:bg-accent-hover transition-colors">
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
      </button>
      <span ref={time} className="ae-num text-[13px] w-16 text-fg">00:00.0</span>
      <div
        ref={track}
        className="relative flex-1 h-8 cursor-pointer group"
        onPointerDown={(e) => {
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          seek(e.clientX)
        }}
        onPointerMove={(e) => e.buttons && seek(e.clientX)}
      >
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-ink-600" />
        {holds.map((h, i) => (
          <div key={i} title={keyframes[i]?.name} className="absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-aurora/50" style={{ left: `${(h.t0 / plan.duration) * 100}%`, width: `${((h.t1 - h.t0) / plan.duration) * 100}%` }} />
        ))}
        <div ref={fill} className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-[image:var(--gradient-aurora)]" />
        <div ref={head} className="absolute top-1/2 -translate-y-1/2 -ml-1.5 size-3 rounded-full bg-white shadow-glow group-hover:scale-125 transition-transform" />
      </div>
      <span className="ae-num text-[12px] text-fg-subtle w-14 text-right">{fmt(plan.duration)}</span>
      <Segmented size="sm" value={String(speed)} onChange={(v) => setSpeed(Number(v))} options={[{ value: '0.5', label: '0.5×' }, { value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '4', label: '4×' }]} />
      <Repeat size={15} className="text-fg-subtle" aria-label="반복 재생" />
    </div>
  )
}
