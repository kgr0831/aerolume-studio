import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ShieldCheck, ShieldAlert, Wand2, Ruler, Gauge, Battery, Route, Shapes, Activity, Plane, PlayCircle, X } from 'lucide-react'
import type { ShowPlan, Venue } from '@shared/types'
import { samplePlan, verdict } from '@renderer/core/show'
import { listVenues } from '@renderer/core/geo'
import { activeSites, venueSites } from '@renderer/scene/sites'
import { clock, useStudio } from '@renderer/state/store'
import { Badge, Button, MetricCard, Panel, Toggle, cx, ease, spring } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

/** nearest-neighbour minimum distance over time (2 Hz), uniform grid → O(n) per sample */
function separationSeries(plan: ShowPlan): Array<[number, number]> {
  const n = plan.droneCount
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
  const out: Array<[number, number]> = []
  const cell = 6
  for (let t = 0; t <= plan.duration; t += 0.5) {
    samplePlan(plan, t, pos, col)
    const grid = new Map<string, number[]>()
    for (let i = 0; i < n; i++) {
      const k = `${Math.floor(pos[i * 3] / cell)},${Math.floor(pos[i * 3 + 1] / cell)},${Math.floor(pos[i * 3 + 2] / cell)}`
      const l = grid.get(k)
      if (l) l.push(i)
      else grid.set(k, [i])
    }
    let best = cell
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(pos[i * 3] / cell), cy = Math.floor(pos[i * 3 + 1] / cell), cz = Math.floor(pos[i * 3 + 2] / cell)
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++)
            for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? [])
              if (j > i) best = Math.min(best, Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]))
    }
    out.push([t, best])
  }
  return out
}

export function Safety(): React.JSX.Element {
  const s = useStudio()
  const { plan, metrics, limits } = s
  const [fix, setFix] = useState(false)
  const [venue, setVenue] = useState<Venue>()
  useEffect(() => {
    listVenues().then((v) => setVenue(v.find((x) => x.id === s.venueId)))
  }, [s.venueId])
  useEffect(() => {
    if (!plan && s.keyframes.length) s.rebuild()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const series = useMemo(() => (plan ? separationSeries(plan) : []), [plan])

  if (!plan || !metrics)
    return (
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center">
          <ShieldCheck size={40} className="mx-auto text-fg-subtle mb-3" strokeWidth={1.4} />
          <div className="text-[15px] font-semibold">아직 검증할 쇼가 없습니다</div>
          <Button className="mt-4" variant="primary" loading={s.planning} disabled={!s.keyframes.length} onClick={() => s.rebuild()}>
            안전 검사 실행
          </Button>
        </div>
      </div>
    )

  const v = verdict(metrics)
  const count = (k: string): number => metrics.violations.filter((x) => x.kind === k).length
  const chamferAvg = metrics.chamfer.filter(Number.isFinite).reduce((a, b, _, arr) => a + b / arr.length, 0)

  return (
    <div className="absolute inset-0 overflow-y-auto px-6 py-5 space-y-4">
      {/* verdict banner */}
      <motion.div
        layout
        animate={{ backgroundColor: v === 'pass' ? 'rgb(61 224 160 / 0.10)' : v === 'warn' ? 'rgb(255 181 71 / 0.10)' : 'rgb(255 93 115 / 0.10)' }}
        transition={{ duration: 0.4, ease: ease.standard }}
        className={cx('rounded-2xl border px-6 h-[88px] flex items-center gap-5', v === 'pass' ? 'border-safe/30' : v === 'warn' ? 'border-warn/30' : 'border-danger/40 shadow-glow-danger')}
      >
        <AnimatePresence mode="wait">
          <motion.div key={v} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.bouncy}>
            {v === 'pass' ? <ShieldCheck size={36} className="text-safe" /> : <ShieldAlert size={36} className={v === 'warn' ? 'text-warn' : 'text-danger'} />}
          </motion.div>
        </AnimatePresence>
        <div className="flex-1">
          <div className="text-[20px] font-semibold">{v === 'pass' ? '안전 검증 통과' : v === 'warn' ? '경고가 있습니다' : '비행 불가 — 안전 위반'}</div>
          <div className="text-[13px] text-fg-muted">
            드론 {plan.droneCount}대 · {plan.duration.toFixed(1)}초 · 모든 구간을 해석적으로 검사 (5차 동기 궤적의 최근접 거리, 속도·가속도 최댓값)
          </div>
        </div>
        {v !== 'pass' && (
          <Button variant="primary" icon={Wand2} onClick={() => setFix(true)}>
            자동 수정
          </Button>
        )}
        <Button onClick={() => s.go(v === 'pass' ? 'export' : 'timeline')}>{v === 'pass' ? '내보내기로' : '타임라인에서 보기'}</Button>
      </motion.div>

      {/* KPIs */}
      <div className="grid grid-cols-6 gap-3">
        {[
          { icon: Ruler, label: '최소 이격', value: metrics.minSeparation, unit: 'm', hint: `한계 ≥ ${limits.minSeparation} m`, tone: metrics.minSeparation >= limits.minSeparation ? 'safe' : 'danger' },
          { icon: Gauge, label: '최고 속도', value: metrics.peakSpeed, unit: 'm/s', hint: `수평 ≤ ${limits.maxSpeed} · 수직 ≤ ${limits.maxVerticalSpeed}`, tone: count('speed') ? 'warn' : 'safe' },
          { icon: Activity, label: '최고 가속도', value: metrics.peakAccel, unit: 'm/s²', hint: `한계 ≤ ${limits.maxAccel}`, tone: count('accel') ? 'warn' : 'safe' },
          { icon: Battery, label: '배터리 여유', value: metrics.batteryMarginPct, unit: '%', hint: '예비 20% 제외', tone: metrics.batteryMarginPct >= 10 ? 'safe' : metrics.batteryMarginPct >= 0 ? 'warn' : 'danger' },
          { icon: Route, label: '최대 이동 거리', value: metrics.maxDistance, unit: 'm', hint: `총 ${(metrics.totalDistance / 1000).toFixed(2)} km`, tone: 'neutral' },
          { icon: Shapes, label: '형상 Chamfer', value: chamferAvg, unit: 'm', hint: '목표 형상과의 평균 거리', tone: 'neutral' }
        ].map((k, i) => (
          <motion.div key={k.label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04, duration: 0.28, ease: ease.glide }}>
            <MetricCard label={k.label} value={k.value} unit={k.unit} hint={k.hint} tone={k.tone as 'safe'} digits={2} />
          </motion.div>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Panel className="col-span-2 p-4 bg-raised">
          <div className="flex items-center justify-between mb-2">
            <div className="text-[13px] font-semibold">시간별 최소 이격 거리</div>
            <div className="flex gap-1.5">
              <Badge tone="danger">이격 {count('separation')}</Badge>
              <Badge tone="warn">속도 {count('speed')}</Badge>
              <Badge tone="warn">가속 {count('accel')}</Badge>
              <Badge tone="danger">고도 {count('altitude')}</Badge>
              <Badge tone="danger">지오펜스 {count('geofence')}</Badge>
            </div>
          </div>
          <SeparationChart series={series} limit={limits.minSeparation} duration={plan.duration} violations={metrics.violations.map((x) => x.t)} onSeek={(t) => ((clock.t = t), s.go('simulate'))} />
        </Panel>
        <Panel className="p-4 bg-raised">
          <div className="text-[13px] font-semibold mb-3">비행 전 체크리스트</div>
          <Checklist ok={v === 'pass'} battery={metrics.batteryMarginPct >= 0} altitude={!count('altitude')} />
        </Panel>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Panel className="col-span-2 p-4 bg-raised">
          <div className="text-[13px] font-semibold mb-2 flex items-center gap-1.5">
            <Plane size={14} /> 공역 지도 · {venue?.nameKo}
          </div>
          {venue && <AirspaceMap venue={venue} boxWidth={s.box.width} activeIds={activeSites(venue, s.siteIds).map((x) => x.id)} />}
        </Panel>
        <Panel className="p-4 bg-raised">
          <div className="text-[13px] font-semibold mb-2">위반 목록</div>
          <ul className="space-y-1 max-h-[260px] overflow-y-auto text-[12px]">
            {metrics.violations.slice(0, 200).map((x, i) => (
              <li key={i}>
                <button onClick={() => ((clock.t = x.t), s.go('simulate'))} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-hover text-left">
                  <PlayCircle size={13} className="text-fg-subtle" />
                  <span className="ae-num w-14 text-fg-muted">{x.t.toFixed(1)}s</span>
                  <Badge tone={x.kind === 'separation' || x.kind === 'altitude' || x.kind === 'geofence' ? 'danger' : 'warn'}>{x.kind}</Badge>
                  <span className="ae-num text-fg-subtle truncate">#{x.drones.map((d) => d + 1).join(',#')} · {x.value.toFixed(2)}</span>
                </button>
              </li>
            ))}
            {!metrics.violations.length && <li className="text-fg-subtle py-6 text-center">위반 없음</li>}
          </ul>
        </Panel>
      </div>
      <AutoFix open={fix} onClose={() => setFix(false)} />
    </div>
  )
}

function SeparationChart({ series, limit, duration, violations, onSeek }: { series: Array<[number, number]>; limit: number; duration: number; violations: number[]; onSeek: (t: number) => void }): React.JSX.Element {
  const W = 800, H = 200, max = Math.max(limit * 2.5, ...series.map((p) => p[1]))
  const x = (t: number): number => (t / duration) * W
  const y = (d: number): number => H - (d / max) * (H - 10)
  const path = series.map(([t, d], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(d).toFixed(1)}`).join('')
  return (
    <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full h-[220px]" role="img" aria-label="시간별 최소 이격 거리">
      <defs>
        <linearGradient id="sepfill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3fe3ff" stopOpacity="0.25" />
          <stop offset="1" stopColor="#3fe3ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y={y(limit)} width={W} height={H - y(limit)} fill="rgb(255 93 115 / 0.08)" />
      <line x1="0" x2={W} y1={y(limit)} y2={y(limit)} stroke="#ff5d73" strokeDasharray="4 4" strokeWidth="1" />
      <text x={W - 4} y={y(limit) - 4} textAnchor="end" fontSize="10" fill="#ff9aa8">한계 {limit} m</text>
      <motion.path d={`${path}L${W},${H}L0,${H}Z`} fill="url(#sepfill)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
      <motion.path d={path} fill="none" stroke="#3fe3ff" strokeWidth="1.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: ease.lume }} />
      {violations.slice(0, 300).map((t, i) => (
        <circle key={i} cx={x(t)} cy={H - 4} r="3" fill="#ff5d73" className="cursor-pointer" onClick={() => onSeek(t)} />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <text key={i} x={(i / 5) * W} y={H + 14} fontSize="10" fill="#7f8cad" textAnchor={i === 0 ? 'start' : i === 5 ? 'end' : 'middle'} fontFamily="var(--font-mono)">
          {((i / 5) * duration).toFixed(0)}s
        </text>
      ))}
    </svg>
  )
}

function Checklist({ ok, battery, altitude }: { ok: boolean; battery: boolean; altitude: boolean }): React.JSX.Element {
  const items: Array<[string, boolean | null]> = [
    ['연속 시간 충돌 검사 통과', ok],
    ['배터리 예비 20% 확보', battery],
    ['최고 고도 150 m 이하', altitude],
    ['드론원스톱 비행·촬영 승인 (외부)', null],
    ['야간 비행 특별승인 (외부)', null],
    ['현장 안전요원·관람 구역 배치 (외부)', null]
  ]
  return (
    <ul className="space-y-2 text-[12px]">
      {items.map(([t, v]) => (
        <li key={t} className="flex items-center gap-2">
          <span className={cx('size-4 rounded-full grid place-items-center text-[10px]', v === true ? 'bg-safe text-ink-950' : v === false ? 'bg-danger text-ink-950' : 'border border-line-strong')}>{v === true ? '✓' : v === false ? '!' : ''}</span>
          <span className={v === null ? 'text-fg-subtle' : 'text-fg-muted'}>{t}</span>
        </li>
      ))}
    </ul>
  )
}

/** top-down venue map: show origin, audience viewpoints, CTR polygons (venue-local metres) */
function AirspaceMap({ venue, boxWidth, activeIds }: { venue: Venue; boxWidth: number; activeIds: string[] }): React.JSX.Element {
  const R = 1800
  const W = 1000, H = 260
  const s = Math.min(W, H) / (2 * R)
  const p = (x: number, z: number): [number, number] => [W / 2 + (x - venue.showOrigin[0]) * s, H / 2 + (z - venue.showOrigin[2]) * s]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[260px] rounded-lg bg-[#060b18]" role="img" aria-label="공역 지도">
      <defs>
        <clipPath id="mapclip">
          <rect width={W} height={H} rx="8" />
        </clipPath>
      </defs>
      <g clipPath="url(#mapclip)">
        {Array.from({ length: 9 }, (_, i) => (
          <line key={i} x1={(i * W) / 8} x2={(i * W) / 8} y1="0" y2={H} stroke="rgb(143 166 230 / 0.06)" />
        ))}
        {venue.airspace
          .filter((a) => a.polygon)
          .map((a, i) => (
            <polygon key={i} points={a.polygon!.map(([x, z]) => p(x, z).join(',')).join(' ')} fill={a.kind === 'P' ? 'rgb(255 93 115 / 0.14)' : 'rgb(94 155 255 / 0.12)'} stroke={a.kind === 'P' ? '#ff5d73' : '#5e9bff'} strokeDasharray="5 4" className="hover:fill-[rgb(94_155_255/0.22)] transition-colors">
              <title>{a.label}</title>
            </polygon>
          ))}
        {venueSites(venue).map((st) => {
          const [x, y] = p(st.origin[0], st.origin[2])
          const on = activeIds.includes(st.id)
          return (
            <g key={st.id} opacity={on ? 1 : 0.45}>
              <circle cx={x} cy={y} r={Math.max(4, (boxWidth / 2) * s)} fill={on ? 'rgb(63 227 255 / 0.25)' : 'none'} stroke={on ? '#3fe3ff' : '#5b6b91'} strokeDasharray={on ? undefined : '3 3'} />
              <text x={x + 8} y={y - 8} fontSize="10" fill={on ? '#8af0ff' : '#7f8cad'}>{st.nameKo.split(' · ')[0]}</text>
            </g>
          )
        })}
        {venue.viewpoints.map((vp) => {
          const [x, y] = p(vp.position[0], vp.position[2])
          return (
            <g key={vp.id}>
              <circle cx={x} cy={y} r="3.5" fill="#a48cff" />
              <text x={x + 6} y={y + 3} fontSize="10" fill="#c9bbff">{vp.nameKo.split(' (')[0]}</text>
            </g>
          )
        })}
        <text x="10" y={H - 10} fontSize="10" fill="#7f8cad">반경 2.5 km · 공역 경계는 근사/참고용 — drone.onestop.go.kr 확인 필수</text>
      </g>
    </svg>
  )
}

/** S8: re-plan with safe defaults; shows a before → after diff */
function AutoFix({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const s = useStudio()
  const [autoCheck, setAutoCheck] = useState(true)
  const [busy, setBusy] = useState(false)
  const before = s.metrics
  const caps = s.keyframes.map((_, i) => s.capacity(i))
  const minCap = Math.min(...caps)
  const sepIssue = !!before?.violations.some((v) => v.kind === 'separation')
  const changes = [
    s.keyframes.some((k) => k.transition !== undefined) && '수동 전환 시간 → 최단 안전 시간',
    sepIssue && s.droneCount > minCap && `드론 수 ${s.droneCount} → ${minCap}대 (모든 장면의 안전 수용량)`,
    before?.violations.some((v) => v.kind === 'altitude') && `쇼 박스 높이를 최고 고도 ${s.limits.maxAltitude} m 안으로`
  ].filter(Boolean) as string[]

  const apply = async (): Promise<void> => {
    setBusy(true)
    const st = useStudio.getState()
    const top = st.limits.maxAltitude - 5
    useStudio.setState({ keyframes: st.keyframes.map((k) => ({ ...k, transition: undefined })) })
    if (sepIssue && st.droneCount > minCap) st.set({ droneCount: minCap })
    if (st.box.baseAltitude + st.box.height > top) st.set({ box: { ...st.box, height: Math.max(20, top - st.box.baseAltitude) } })
    await useStudio.getState().rebuild()
    setBusy(false)
    onClose()
    const m = useStudio.getState().metrics
    toast(m && verdict(m) === 'pass' ? 'success' : 'warn', '다시 계획했습니다', `위반 ${before?.violations.length ?? 0} → ${m?.violations.length ?? 0}건`)
    if (autoCheck) useStudio.getState().go('safety')
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center bg-scrim backdrop-blur-[6px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal aria-label="경로를 다시 계획할까요?" onClick={(e) => e.stopPropagation()} initial={{ scale: 0.96, y: 8, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.98, opacity: 0 }} transition={spring.gentle} className="ae-glass bg-glass-strong rounded-2xl w-[520px] p-7">
            <div className="flex items-start justify-between">
              <div className="text-[18px] font-semibold">경로를 다시 계획할까요?</div>
              <button aria-label="닫기" onClick={onClose} className="text-fg-subtle hover:text-fg">
                <X size={18} />
              </button>
            </div>
            <ul className="mt-4 space-y-2">
              {(changes.length ? changes : ['전체 경로를 최신 한계값으로 다시 계획']).map((c) => (
                <li key={c} className="rounded-lg bg-raised border border-line-subtle px-3 py-2.5 text-[13px] flex items-center gap-2">
                  <Wand2 size={14} className="text-aurora" /> {c}
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <Toggle label="적용 후 안전 검증 화면 유지" checked={autoCheck} onChange={setAutoCheck} />
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                취소
              </Button>
              <Button variant="primary" loading={busy} onClick={apply}>
                다시 계획
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
