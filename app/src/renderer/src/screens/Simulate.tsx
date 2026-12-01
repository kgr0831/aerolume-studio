import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { CameraControls } from '@react-three/drei'
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { AnimatePresence, motion } from 'motion/react'
import * as THREE from 'three'
import { MapPin, Camera, Wind, Plane, SlidersHorizontal, Box as BoxIcon, Eye, Upload, ChevronDown, ImagePlus, Download, Ship, Trees, Rocket } from 'lucide-react'
import { activeSites, centroid, minSiteGap, siteYaw, venueSites } from '@renderer/scene/sites'
import { estimateDepth } from '@renderer/core/cv'
import { depthToPointCloud, lookYaw, toPly, type PointCloud } from '@renderer/core/geo/photoRecon'
import { toast } from '@renderer/shell/Shell'
import type { Venue, Vec3 } from '@shared/types'
import { listVenues, OSM_ATTRIBUTION, SplatLayer, VenueScene } from '@renderer/core/geo'
import { clock, useStudio } from '@renderer/state/store'
import { DroneSwarm } from '@renderer/scene/DroneSwarm'
import { Playback } from '@renderer/scene/ShowCanvas'
import { FlyKeys } from '@renderer/scene/FlyKeys'
import { ShowHazeEffect } from '@renderer/scene/ShowHaze'
import { PlaybackBar } from '@renderer/ui/PlaybackBar'
import { Badge, Button, Panel, Slider, Toggle, cx, ease, spring } from '@renderer/ui/kit'
import { loadSeoulDemo } from '@renderer/state/demo'


export function Simulate(): React.JSX.Element {
  const { plan, venueId, siteIds, set, box, keyframes, limits, metrics } = useStudio()
  const [venues, setVenues] = useState<Venue[]>([])
  const [vpId, setVpId] = useState<string>()
  const [trails, setTrails] = useState(false)
  const [showBox, setShowBox] = useState(false)
  const [wind, setWind] = useState(3)
  const [bloom, setBloom] = useState(1.2)
  const [haze, setHaze] = useState(1)
  const [picker, setPicker] = useState(false)
  const [splat, setSplat] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const cam = useRef<CameraControls>(null)
  const [recon, setRecon] = useState<{ cloud: PointCloud; from: Vec3; yaw: number; name: string; far: number; raw: Parameters<typeof depthToPointCloud>[0] } | null>(null)
  const [reconBusy, setReconBusy] = useState<string | null>(null)

  useEffect(() => {
    listVenues().then(setVenues)
  }, [])
  // QA automation: aim the camera from scripts (window.__aerolume.camera.current.setLookAt(...))
  useEffect(() => void Object.assign((window as unknown as { __aerolume?: object }).__aerolume ?? {}, { camera: cam }), [])
  const venue = venues.find((v) => v.id === venueId)

  // venue-local frame (x east, y up, z south). Each active launch site hosts one copy of the show,
  // its formation turned to face that site's audience viewpoint.
  const sites = useMemo(() => (venue ? activeSites(venue, siteIds) : []), [venue, siteIds])
  const focus = useMemo<Vec3>(() => {
    const c = sites.length ? centroid(sites) : [0, 0, 0]
    return [c[0], c[1] + box.baseAltitude + box.height / 2, c[2]]
  }, [sites, box])

  const fly = (id: string, smooth = true): void => {
    const vp = venue?.viewpoints.find((v) => v.id === id)
    if (!vp || !venue || !cam.current || !sites.length) return
    // look at the show this audience spot faces (else the nearest active one), not the gap between sites
    const site =
      sites.find((st) => st.facing === id) ??
      sites.reduce((a, b) => (Math.hypot(b.origin[0] - vp.position[0], b.origin[2] - vp.position[2]) < Math.hypot(a.origin[0] - vp.position[0], a.origin[2] - vp.position[2]) ? b : a))
    const ty = site.origin[1] + box.baseAltitude + box.height / 2
    cam.current.setLookAt(vp.position[0], Math.max(vp.position[1], 2) + 1.7, vp.position[2], site.origin[0], ty, site.origin[2], smooth)
    setVpId(id)
  }
  const overview = (): void => {
    if (!venue || !sites.length) return
    const yaw = siteYaw(venue, sites[0])
    const spread = sites.length > 1 ? Math.max(...sites.map((s) => Math.hypot(s.origin[0] - focus[0], s.origin[2] - focus[2]))) : 0
    const r = Math.max(box.width, 200) * 1.7 + spread * 1.3
    cam.current?.setLookAt(focus[0] + Math.sin(yaw + 0.45) * r, focus[1] + r * 0.28, focus[2] + Math.cos(yaw + 0.45) * r, focus[0], focus[1], focus[2], true)
    setVpId(undefined)
  }
  const toggleSite = (id: string): void => {
    if (!venue) return
    const cur = activeSites(venue, siteIds).map((s) => s.id)
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
    set({ siteIds: next.length ? next : cur })
  }
  const gap = sites.length > 1 ? minSiteGap(sites) : Infinity

  /** photo taken at the current audience viewpoint → monocular depth → point cloud placed at that viewpoint */
  const reconstruct = async (given?: { name: string; data: ArrayBuffer }): Promise<void> => {
    if (!venue) return
    const f = given ?? (await window.api.openFile({ filters: [{ name: '사진', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] }))
    if (!f) return
    const vp = venue.viewpoints.find((v) => v.id === vpId) ?? venue.viewpoints[0]
    setReconBusy('깊이 추정 준비')
    try {
      const raw = await estimateDepth(new Blob([f.data]), { onProgress: (p) => setReconBusy(`${p.stage.startsWith('download') ? '모델 다운로드' : '깊이 추정'} ${Math.round(p.progress * 100)}%`) })
      const from: Vec3 = [vp.position[0], vp.position[1] + 1.7, vp.position[2]] // eye height
      const far = Math.round(Math.hypot(from[0] - focus[0], from[2] - focus[2]) * 1.8)
      setRecon({ cloud: depthToPointCloud(raw, { far }), from, yaw: lookYaw(from, [focus[0], from[1], focus[2]]), name: f.name, far, raw })
      fly(vp.id)
      toast('success', '사진을 3D로 복원했습니다', `${vp.nameKo} 시점 · ${raw.model.split('/')[1]} · ${raw.device}`)
    } catch (e) {
      toast('error', '복원 실패', e instanceof Error ? e.message : String(e))
    } finally {
      setReconBusy(null)
    }
  }

  // photos can also arrive from outside the screen (QA automation, OS "open with")
  useEffect(() => {
    const h = (e: Event): void => void (e as CustomEvent<File>).detail.arrayBuffer().then((data) => reconstruct({ name: (e as CustomEvent<File>).detail.name, data }))
    window.addEventListener('aerolume:recon-file', h)
    return () => window.removeEventListener('aerolume:recon-file', h)
  })

  const wobble = wind * 0.08
  const effSep = metrics ? metrics.minSeparation - 2 * wobble : undefined
  const sceneName = useSceneName()

  return (
    <div className="absolute inset-0">
      {/* HDR: the scene renders linear into half-float targets (MSAA x4), blooms on real highlights, then AgX tone maps */}
      <Canvas dpr={[1, 2]} gl={{ antialias: false, powerPreference: 'high-performance' }} camera={{ position: [0, 300, 900], fov: 42, near: 1, far: 30000 }}>
        <color attach="background" args={['#0a0a0a']} />
        <CameraControls ref={cam} makeDefault minDistance={10} maxDistance={8000} maxPolarAngle={Math.PI * 0.49} smoothTime={0.6} />
        <FlyKeys onMove={() => vpId !== 'free' && setVpId('free')} />
        <ambientLight intensity={0.12} />
        {venue && <VenueScene venueId={venue.id} anchor="venue" />}
        {venue && <OnControls key={venue.id + sites.map((x) => x.id).join()} run={overview} />}
        {splat && <SplatLayer fileBytes={splat.bytes} fileName={splat.name} />}
        {recon && <ReconPoints recon={recon} />}
        {plan && <Playback duration={plan.duration} />}
        {venue &&
          sites.map((site) => (
            <group key={site.id} position={site.origin} rotation-y={siteYaw(venue, site)}>
              {showBox && (
                <mesh position={[0, box.baseAltitude + box.height / 2, 0]}>
                  <boxGeometry args={[box.width, box.height, box.depth]} />
                  <meshBasicMaterial color="#8f8f8f" wireframe transparent opacity={0.12} />
                </mesh>
              )}
              {plan && <DroneSwarm plan={plan} time={() => clock.t} trails={trails} wind={wind} intensity={3.2} size={0.9} />}
            </group>
          ))}
        <EffectComposer multisampling={4}>
          <Bloom intensity={bloom} luminanceThreshold={0.9} luminanceSmoothing={0.35} mipmapBlur radius={0.85} />
          <Haze density={haze} />
          <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          <Vignette offset={0.3} darkness={0.6} />
          <Noise opacity={0.015} />
        </EffectComposer>
      </Canvas>

      {/* venue picker */}
      <div className="absolute top-3 left-3 bottom-20 w-[300px] z-10 overflow-y-auto pr-1 space-y-0">
        <Panel className="overflow-hidden">
          <button onClick={() => setPicker(!picker)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
            <MapPin size={18} className="text-accent" />
            <span className="flex-1">
              <span className="block text-[11px] text-fg-subtle">장소</span>
              <span className="block text-[15px] font-medium">{venue?.nameKo ?? '불러오는 중…'}</span>
            </span>
            <motion.span animate={{ rotate: picker ? 180 : 0 }}>
              <ChevronDown size={16} className="text-fg-subtle" />
            </motion.span>
          </button>
          <AnimatePresence initial={false}>
            {picker && (
              <motion.ul initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} transition={{ duration: 0.28, ease: ease.standard }} className="overflow-hidden border-t border-line-glass">
                {venues.map((v, i) => (
                  <motion.li key={v.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.024, ...spring.gentle }}>
                    <button onClick={() => (set({ venueId: v.id }), setPicker(false))} className={cx('w-full flex items-center justify-between px-4 py-2 text-left hover:bg-white/5', v.id === venueId && 'text-accent')}>
                      <span>
                        <span className="block text-[13px]">{v.nameKo}</span>
                        <span className="block text-[11px] text-fg-subtle">{v.nameEn} · {v.lat.toFixed(4)}, {v.lon.toFixed(4)}</span>
                      </span>
                      {v.airspace.some((a) => a.kind === 'CTR' || a.kind === 'P') && <Plane size={13} className="text-warn" />}
                    </button>
                  </motion.li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </Panel>

        {venue && (
          <Panel className="mt-2 p-3">
            <div className="text-[12px] text-fg-muted flex items-center gap-1.5 mb-2">
              <Rocket size={14} /> 이륙·쇼 지점 <span className="ml-auto text-[11px] text-fg-subtle">{sites.length}곳 동시</span>
            </div>
            <div className="space-y-1">
              {venueSites(venue).map((st) => {
                const on = sites.some((x) => x.id === st.id)
                return (
                  <button key={st.id} onClick={() => toggleSite(st.id)} aria-pressed={on} className={cx('w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-left text-[12px] border transition-colors', on ? 'border-accent/40 bg-accent-soft text-fg' : 'border-transparent text-fg-muted hover:bg-white/5')}>
                    {st.kind === 'water' ? <Ship size={13} className="shrink-0 text-info" /> : <Trees size={13} className="shrink-0 text-safe" />}
                    <span className="flex-1 leading-[16px]">{st.nameKo}</span>
                    {st.clearance ? <span className="ae-num text-[10px] text-fg-subtle shrink-0">여유 {Math.round(st.clearance)}m</span> : null}
                  </button>
                )
              })}
            </div>
            {gap < box.width + 100 && <div className="mt-2"><Badge tone="warn">지점 간격 {Math.round(gap)} m, 쇼 박스가 겹칠 수 있음</Badge></div>}
          </Panel>
        )}
        {venue && (
          <Panel className="mt-2 p-3">
            <div className="text-[12px] text-fg-muted flex items-center gap-1.5 mb-2">
              <Camera size={14} /> 관람객 시점
            </div>
            <div className="space-y-1">
              <ViewBtn active={!vpId} onClick={overview} label="전경 (드론 뷰)" />
              {venue.viewpoints.map((vp) => (
                <ViewBtn key={vp.id} active={vpId === vp.id} onClick={() => fly(vp.id)} label={vp.nameKo} />
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-[16px] text-fg-subtle">
              <span className="ae-num text-fg-muted">WASD</span> 이동 · <span className="ae-num text-fg-muted">Q/E</span> 높이 · <span className="ae-num text-fg-muted">Shift</span> 가속 · 드래그 회전
            </p>
          </Panel>
        )}
      </div>

      {/* environment + safety */}
      <div className="absolute top-3 right-3 w-[300px] z-10 space-y-2">
        <Panel className="p-4 space-y-3">
          <div className="text-[12px] text-fg-muted flex items-center gap-1.5">
            <SlidersHorizontal size={14} /> 연출 · 환경
          </div>
          <Slider label="평균 풍속" value={wind} min={0} max={12} step={0.5} unit=" m/s" onChange={setWind} />
          <Slider label="블룸 강도" value={bloom} min={0.2} max={3} step={0.1} onChange={setBloom} format={(v) => v.toFixed(1)} />
          <Slider label="대기 산란 (드론 빛 번짐)" value={haze} min={0} max={3} step={0.1} onChange={setHaze} format={(v) => v.toFixed(1)} />
          <Toggle label="라이트 페인팅 트레일" checked={trails} onChange={setTrails} />
          <Toggle label="쇼 박스 표시" checked={showBox} onChange={setShowBox} />
          <div className="rounded-lg border border-line-glass p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[12px] text-fg-muted">
              <span>사진 → 3D 장소 복원 (단안 깊이)</span>
              <Button size="sm" icon={ImagePlus} loading={!!reconBusy} onClick={() => reconstruct()} disabled={!venue}>
                사진
              </Button>
            </div>
            {reconBusy && <div className="text-[11px] text-fg-muted">{reconBusy}</div>}
            {recon && (
              <>
                <div className="text-[11px] text-fg-subtle truncate">{recon.name} · 점 {recon.cloud.count.toLocaleString()}개 · 선택한 관람 시점 기준</div>
                <Slider label="원경 거리" value={recon.far} min={200} max={4000} step={50} unit=" m" onChange={(far) => setRecon({ ...recon, far, cloud: depthToPointCloud(recon.raw, { far }) })} />
                <div className="flex gap-2">
                  <Button size="sm" icon={Download} onClick={() => window.api.saveFile({ defaultName: recon.name.replace(/\.[^.]+$/, '') + '.ply', filters: [{ name: 'PLY', extensions: ['ply'] }], data: toPly(recon.cloud) })}>
                    PLY 저장
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRecon(null)}>
                    지우기
                  </Button>
                </div>
              </>
            )}
          </div>
          <label className="flex items-center justify-between text-[12px] text-fg-muted">
            <span>3DGS 장소 스플랫 (.ply/.spz/.splat)</span>
            <Button size="sm" icon={Upload} onClick={async () => {
              const f = await window.api.openFile({ filters: [{ name: 'Gaussian Splat', extensions: ['ply', 'spz', 'splat', 'ksplat'] }] })
              if (f) setSplat({ name: f.name, bytes: new Uint8Array(f.data) })
            }}>
              {splat ? splat.name.slice(0, 10) : '열기'}
            </Button>
          </label>
        </Panel>
        <Panel className="p-4 space-y-2 text-[12px]">
          <div className="text-fg-muted flex items-center gap-1.5">
            <Wind size={14} /> 바람 영향 추정
          </div>
          <div className="flex justify-between">
            <span className="text-fg-subtle">위치 유지 오차</span>
            <span className="ae-num">±{wobble.toFixed(2)} m</span>
          </div>
          {effSep !== undefined && (
            <div className="flex justify-between">
              <span className="text-fg-subtle">유효 최소 이격 (바람 반영)</span>
              <span className={cx('ae-num', effSep < limits.minSeparation * 0.75 ? 'text-danger' : effSep < limits.minSeparation ? 'text-warn' : 'text-safe')}>{effSep.toFixed(2)} m</span>
            </div>
          )}
          {wind > 8 && <Badge tone="danger" dot pulse>풍속 8 m/s 초과, 쇼 중단 권고</Badge>}
          {wind > 5 && wind <= 8 && <Badge tone="warn" dot>돌풍 주의</Badge>}
        </Panel>
        {venue && (
          <Panel className="p-4 text-[12px] space-y-2 max-h-[260px] overflow-y-auto">
            <div className="text-fg-muted flex items-center gap-1.5">
              <Plane size={14} /> 공역 참고 (법적 승인 아님)
            </div>
            {venue.airspace.map((a, i) => (
              <div key={i} className="rounded-md bg-white/[0.03] border border-line-glass p-2">
                <div className="flex items-center gap-1.5">
                  <Badge tone={a.kind === 'P' ? 'danger' : a.kind === 'CTR' || a.kind === 'R' ? 'warn' : 'info'}>{a.kind}</Badge>
                  <span className="font-medium">{a.label}</span>
                </div>
                <p className="mt-1 text-fg-subtle leading-[17px]">{a.note}</p>
              </div>
            ))}
          </Panel>
        )}
      </div>

      {/* HUD */}
      {plan && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 ae-glass rounded-full px-4 h-9 flex items-center gap-4 text-[12px]">
          <span className="flex items-center gap-1.5 text-fg-muted">
            <Eye size={13} /> {sceneName}
          </span>
          <span className="ae-num">{plan.droneCount}대{sites.length > 1 ? ` × ${sites.length}곳` : ''}</span>
          <span className="ae-num text-fg-subtle">{keyframes.length}장면</span>
        </div>
      )}

      <div className="absolute bottom-3 left-[316px] right-[316px] z-10">
        {plan ? (
          <PlaybackBar />
        ) : (
          <Panel className="h-14 flex items-center justify-center gap-3 text-[13px] text-fg-muted">
            <BoxIcon size={16} /> 쇼가 아직 없습니다
            <Button size="sm" variant="primary" onClick={() => loadSeoulDemo().then(() => useStudio.setState({ playing: true }))}>
              서울 데모 쇼 불러오기
            </Button>
          </Panel>
        )}
      </div>
      <div className="absolute bottom-1 left-3 z-10 text-[10px] text-fg-subtle/80">{OSM_ATTRIBUTION} · 지형 SRTM (AWS Terrain Tiles)</div>
    </div>
  )
}

/** reconstructed photo as coloured points, posed at the viewpoint it was shot from */
function ReconPoints({ recon }: { recon: { cloud: PointCloud; from: Vec3; yaw: number } }): React.JSX.Element {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(recon.cloud.positions, 3))
    g.setAttribute('color', new THREE.BufferAttribute(recon.cloud.colors, 3))
    return g
  }, [recon.cloud])
  useEffect(() => () => geo.dispose(), [geo])
  return (
    <points geometry={geo} position={recon.from} rotation-y={recon.yaw}>
      <pointsMaterial size={2.2} sizeAttenuation vertexColors color="#8c8c8c" transparent opacity={0.85} depthWrite={false} toneMapped />
    </points>
  )
}

/** drone light scattered in the haze (see ShowHaze.ts); density is a multiplier of the calibrated level */
function Haze({ density }: { density: number }): React.JSX.Element {
  const camera = useThree((st) => st.camera)
  const fx = useMemo(() => new ShowHazeEffect(camera), [camera])
  useEffect(() => () => fx.dispose(), [fx])
  useEffect(() => {
    fx.density = 2e-4 * density
  }, [fx, density])
  // eslint-disable-next-line react/no-unknown-property -- R3F <primitive object>
  return <primitive object={fx} />
}

/** runs once the CameraControls instance exists (avoids racing the canvas mount) */
function OnControls({ run }: { run: () => void }): null {
  const controls = useThree((st) => st.controls)
  useEffect(() => {
    if (controls) run()
  }, [controls]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function ViewBtn({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }): React.JSX.Element {
  return (
    <button onClick={onClick} className={cx('relative w-full text-left px-2.5 py-1.5 rounded-md text-[12px] transition-colors', active ? 'text-fg' : 'text-fg-muted hover:text-fg hover:bg-white/5')}>
      {active && <motion.span layoutId="vp-active" transition={spring.snappy} className="absolute inset-0 rounded-md bg-accent-soft border border-accent/30" />}
      <span className="relative">{label}</span>
    </button>
  )
}

/** current scene name, polled at 4 Hz from the playback clock */
function useSceneName(): string {
  const [name, setName] = useState('')
  useEffect(() => {
    const id = setInterval(() => {
      const { plan, keyframes } = useStudio.getState()
      if (!plan) return
      let k = -1
      for (const s of plan.segments) {
        if (s.kind === 'hold') k++
        if (clock.t < s.t1) {
          setName(s.kind === 'hold' ? (keyframes[k]?.name ?? '') : `→ ${keyframes[k + 1]?.name ?? '착륙'}`)
          return
        }
      }
    }, 250)
    return () => clearInterval(id)
  }, [])
  return name
}
