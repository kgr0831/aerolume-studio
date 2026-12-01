import { Suspense, useEffect, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { CameraControls, Stars } from '@react-three/drei'
import { Bloom, EffectComposer, Vignette, Noise } from '@react-three/postprocessing'
import * as THREE from 'three'
import type { ShowPlan } from '@shared/types'
import { DroneSwarm } from './DroneSwarm'
import { clock, useStudio } from '@renderer/state/store'

interface Props {
  plan?: ShowPlan
  /** venue layer etc. */
  children?: ReactNode
  trails?: boolean
  showBox?: boolean
  camera?: { position: [number, number, number]; target?: [number, number, number] }
  bloom?: number
}

/** advances the shared playback clock (outside React state) */
export function Playback({ duration }: { duration: number }): null {
  useFrame((_, dt) => {
    const { playing, speed } = useStudio.getState()
    if (!playing || duration <= 0) return
    clock.t += Math.min(dt, 0.1) * speed
    if (clock.t >= duration) clock.t = 0 // loop like a rehearsal
  })
  return null
}

/** aim the default camera at the show box once (not on every render) */
export function FrameShow(): null {
  const controls = useThree((s) => s.controls) as unknown as { setLookAt: (...a: [number, number, number, number, number, number, boolean]) => void } | null
  useEffect(() => {
    const b = useStudio.getState().box
    const cy = b.baseAltitude + b.height / 2
    controls?.setLookAt(0, cy + b.height * 0.15, Math.max(b.width, b.height) * 1.45, 0, cy, 0, false)
  }, [controls])
  return null
}

function ShowBox(): React.JSX.Element {
  const box = useStudio((s) => s.box)
  return (
    <mesh position={[0, box.baseAltitude + box.height / 2, 0]}>
      <boxGeometry args={[box.width, box.height, box.depth]} />
      <meshBasicMaterial color="#8f8f8f" wireframe transparent opacity={0.08} />
    </mesh>
  )
}

export function ShowCanvas({ plan, children, trails, showBox = true, camera, bloom = 1.4 }: Props): React.JSX.Element {
  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ position: camera?.position ?? [0, 70, 260], fov: 45, near: 0.5, far: 20000 }}
      onCreated={({ gl, scene }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping
        scene.background = new THREE.Color('#0a0a0a')
        scene.fog = new THREE.FogExp2('#0a0a0a', 0.00035)
      }}
    >
      <CameraControls makeDefault minDistance={20} maxDistance={4000} maxPolarAngle={Math.PI * 0.495} />
      {!camera && <FrameShow />}
      <Stars radius={3000} depth={600} count={4000} factor={60} saturation={0.2} fade speed={0.4} />
      <ambientLight intensity={0.15} />
      <Suspense fallback={null}>{children}</Suspense>
      {!children && <gridHelper args={[1200, 60, '#262626', '#161616']} />}
      {showBox && <ShowBox />}
      {plan && (
        <>
          <Playback duration={plan.duration} />
          <DroneSwarm plan={plan} time={() => clock.t} trails={trails} />
        </>
      )}
      <EffectComposer multisampling={0}>
        <Bloom intensity={bloom} luminanceThreshold={0.6} luminanceSmoothing={0.2} mipmapBlur radius={0.75} />
        <Noise opacity={0.025} />
        <Vignette offset={0.25} darkness={0.75} />
      </EffectComposer>
    </Canvas>
  )
}
