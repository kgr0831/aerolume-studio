import { useMemo, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { CameraControls, Stars } from '@react-three/drei'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { Circle, Grid2x2, Box, ArrowRight, AlertTriangle, Palette } from 'lucide-react'
import type { FormationMode, RGB } from '@shared/types'
import { buildFormation } from '@renderer/core/show'
import { useStudio } from '@renderer/state/store'
import { FormationPreview } from '@renderer/scene/FormationPreview'
import { FrameShow } from '@renderer/scene/ShowCanvas'
import { Badge, Button, NumberField, Section, Segmented, Slider, cx } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

const SWATCHES: Array<{ name: string; rgb?: RGB }> = [
  { name: '원본 색' },
  { name: 'white', rgb: [0.96, 0.97, 1] },
  { name: 'warm', rgb: [1, 0.76, 0.48] },
  { name: 'cyan', rgb: [0.25, 0.89, 1] },
  { name: 'violet', rgb: [0.64, 0.55, 1] },
  { name: 'magenta', rgb: [1, 0.42, 0.84] },
  { name: 'red', rgb: [1, 0.36, 0.45] },
  { name: 'green', rgb: [0.24, 0.88, 0.63] }
]

export function FormationScreen(): React.JSX.Element {
  const s = useStudio()
  const k = s.keyframes[s.selected]
  const [error, setError] = useState<string>()
  const capacity = useMemo(() => (k ? s.capacity(s.selected) : 0), [k?.target, k?.mode, s.box, s.limits.minSeparation, s.selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const formation = useMemo(() => {
    if (!k) return null
    if (k.formation && k.formation.positions.length === s.droneCount) return k.formation
    try {
      setError(undefined)
      return buildFormation(k.target, s.droneCount, k.mode, { box: s.box, baseAltitude: s.box.baseAltitude, color: k.color, name: k.name })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return null
    }
  }, [k?.target, k?.mode, k?.color, k?.formation, s.droneCount, s.box]) // eslint-disable-line react-hooks/exhaustive-deps

  const safeSpacing = Math.SQRT2 * s.limits.minSeparation
  const over = s.droneCount > capacity

  return (
    <div className="absolute inset-0 flex">
      <aside className="w-[var(--layout-sidebar)] shrink-0 bg-panel border-r border-line-subtle overflow-y-auto">
        <div className="px-4 h-10 flex items-center overline">장면</div>
        <ol className="px-2 space-y-1">
          {s.keyframes.map((x, i) => (
            <li key={x.id}>
              <button onClick={() => s.select(i)} className={cx('w-full flex items-center gap-2.5 p-1.5 rounded-md text-left', i === s.selected ? 'bg-accent-soft' : 'hover:bg-hover')}>
                <span className="ae-num text-[11px] w-5 text-fg-subtle text-right">{i + 1}</span>
                <img src={x.thumb} alt="" className="size-9 rounded-sm border border-line-subtle" />
                <span className="flex-1 min-w-0 text-[13px] truncate">{x.name}</span>
                <Badge>{x.mode}</Badge>
              </button>
            </li>
          ))}
        </ol>
        {!s.keyframes.length && (
          <div className="p-6 text-center text-[12px] text-fg-subtle">
            장면이 없습니다.
            <Button className="mt-3" size="sm" onClick={() => s.go('create')}>
              스튜디오에서 만들기
            </Button>
          </div>
        )}
      </aside>

      <section className="relative flex-1 min-w-0 ae-grain">
        <Canvas dpr={[1, 2]} camera={{ position: [0, s.box.baseAltitude + s.box.height / 2, Math.max(s.box.width, s.box.height) * 1.5], fov: 45, far: 20000 }} onCreated={({ scene }) => (scene.background = null)}>
          <color attach="background" args={['#04060d']} />
          <CameraControls makeDefault />
          <FrameShow />
          <Stars radius={2000} depth={400} count={2500} factor={40} fade speed={0.3} />
          <gridHelper args={[600, 40, '#1d2a55', '#0d1430']} />
          <mesh position={[0, s.box.baseAltitude + s.box.height / 2, 0]}>
            <boxGeometry args={[s.box.width, s.box.height, s.box.depth]} />
            <meshBasicMaterial color="#5b8cff" wireframe transparent opacity={0.08} />
          </mesh>
          {formation && <FormationPreview formation={formation} />}
          <EffectComposer multisampling={0}>
            <Bloom intensity={1.4} luminanceThreshold={0.6} mipmapBlur radius={0.75} />
            <Vignette offset={0.25} darkness={0.7} />
          </EffectComposer>
        </Canvas>
        {formation && (
          <div className="absolute top-3 left-3 ae-glass rounded-xl px-3.5 py-2.5 flex gap-5 text-[12px]">
            <Stat k="드론" v={`${formation.positions.length}`} />
            <Stat k="최소 간격" v={`${formation.achievedSpacing.toFixed(2)} m`} tone={formation.achievedSpacing >= safeSpacing ? 'safe' : formation.achievedSpacing >= s.limits.minSeparation ? 'warn' : 'danger'} />
            <Stat k="형상 Chamfer" v={`${formation.chamfer?.toFixed(2)} m`} />
          </div>
        )}
        {error && (
          <div className="absolute inset-x-0 bottom-6 mx-auto w-fit ae-glass rounded-xl px-4 py-2.5 text-[13px] text-danger flex items-center gap-2">
            <AlertTriangle size={16} /> {error}
          </div>
        )}
      </section>

      <aside className="w-[var(--layout-inspector)] shrink-0 bg-panel border-l border-line-subtle flex flex-col overflow-y-auto">
        <Section title="편대">
          {k && (
            <Segmented<FormationMode>
              value={k.mode}
              onChange={(mode) => s.updateKeyframe(s.selected, { mode })}
              options={[
                { value: 'outline', label: '외곽선', icon: Circle },
                { value: 'fill', label: '채움', icon: Grid2x2 },
                { value: 'volume', label: '입체', icon: Box }
              ]}
            />
          )}
          <Slider label="드론 수" value={s.droneCount} min={20} max={1500} step={10} unit="대" onChange={(droneCount) => s.set({ droneCount })} />
          <div className={cx('rounded-md px-3 py-2 text-[12px] border', over ? 'border-warn/40 bg-warn-soft text-warn' : 'border-line-subtle bg-raised text-fg-muted')}>
            이 형상의 안전 수용량 <span className="ae-num font-semibold">{capacity}</span>대
            <div className="text-[11px] opacity-80">간격 √2 × {s.limits.minSeparation} m = {safeSpacing.toFixed(2)} m 이상이면 CAPT 배정으로 충돌이 원천 차단됩니다</div>
          </div>
        </Section>
        <Section title="쇼 박스">
          <NumberField label="폭" unit="m" value={s.box.width} onChange={(width) => s.set({ box: { ...s.box, width } })} />
          <NumberField label="높이" unit="m" value={s.box.height} onChange={(height) => s.set({ box: { ...s.box, height } })} />
          <NumberField label="깊이" unit="m" value={s.box.depth} onChange={(depth) => s.set({ box: { ...s.box, depth } })} />
          <NumberField label="하단 고도" unit="m" value={s.box.baseAltitude} onChange={(baseAltitude) => s.set({ box: { ...s.box, baseAltitude } })} />
          {s.box.baseAltitude + s.box.height > s.limits.maxAltitude && <Badge tone="danger">최고 고도 {s.limits.maxAltitude} m 초과</Badge>}
        </Section>
        <Section title="조명 색">
          <div className="grid grid-cols-4 gap-2">
            {SWATCHES.map((c) => {
              const active = k && (c.rgb ? k.color?.join() === c.rgb.join() : !k.color)
              return (
                <button
                  key={c.name}
                  aria-label={c.name}
                  onClick={() => k && s.updateKeyframe(s.selected, { color: c.rgb })}
                  className={cx('h-9 rounded-md border flex items-center justify-center text-[11px]', active ? 'border-accent shadow-glow' : 'border-line-subtle hover:border-line-strong')}
                  style={c.rgb ? { background: `rgb(${c.rgb.map((v) => v * 255).join(',')})`, boxShadow: active ? undefined : `inset 0 0 12px rgba(0,0,0,.4)` } : undefined}
                >
                  {!c.rgb && <Palette size={14} />}
                </button>
              )
            })}
          </div>
        </Section>
        <div className="mt-auto p-4">
          <Button variant="primary" size="lg" className="w-full" iconRight={ArrowRight} disabled={!s.keyframes.length || s.planning} loading={s.planning} onClick={() => s.rebuild().then(() => (useStudio.getState().error ? toast('error', '경로 계획 실패', useStudio.getState().error) : (toast('success', '안무 경로를 계획했습니다', `${useStudio.getState().plan?.duration.toFixed(1)}초 · ${useStudio.getState().metrics?.violations.length}건 위반`), s.go('timeline'))))}>
            경로 계획 → 타임라인
          </Button>
        </div>
      </aside>
    </div>
  )
}

function Stat({ k, v, tone }: { k: string; v: string; tone?: 'safe' | 'warn' | 'danger' }): React.JSX.Element {
  return (
    <div>
      <div className="text-[11px] text-fg-subtle">{k}</div>
      <div className={cx('ae-num text-[15px] font-semibold', tone === 'safe' && 'text-safe', tone === 'warn' && 'text-warn', tone === 'danger' && 'text-danger')}>{v}</div>
    </div>
  )
}
