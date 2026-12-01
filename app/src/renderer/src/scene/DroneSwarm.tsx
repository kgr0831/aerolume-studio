import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { ShowPlan } from '@shared/types'
import { samplePlan } from '@renderer/core/show/plan'
import { claimShowLight, releaseShowLight, SHOW_LIGHTS } from '@renderer/core/geo/materials'

interface Props {
  plan: ShowPlan
  /** returns current show time (s); read every frame so playback never re-renders React */
  time: () => number
  /** brightness multiplier (>1 drives the bloom pass) */
  intensity?: number
  size?: number
  /** fading light-painting trails */
  trails?: boolean
  /** mean wind (m/s): adds position-hold wobble ≈ 0.08 m per m/s, like real GNSS/RTK drones in gusts */
  wind?: number
}

const TRAIL = 24
/** lighting power per unit of drone colour x intensity (tuned by eye: a visible wash within ~300 m, faint beyond) */
const SHOW_POWER = 9
const centre = new THREE.Vector3()

/** All drones in one instanced draw call; colours above 1.0 bloom. */
export function DroneSwarm({ plan, time, intensity = 2.2, size = 0.55, trails = false, wind = 0 }: Props): React.JSX.Element {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const trailRef = useRef<THREE.Points>(null)
  const n = plan.droneCount
  const buf = useMemo(() => ({ pos: new Float32Array(n * 3), col: new Float32Array(n * 3), inst: new Float32Array(n * 3), m: new THREE.Matrix4(), c: new THREE.Color() }), [n])
  const trail = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * TRAIL * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * TRAIL * 3), 3))
    return { g, head: 0 }
  }, [n])
  // this swarm lights the venue (see SHOW_LIGHTS) through one of 4 slots
  const slot = useRef(-1)
  useEffect(() => {
    const s = claimShowLight()
    slot.current = s
    return () => releaseShowLight(s)
  }, [])

  useFrame(() => {
    const im = mesh.current
    if (!im) return
    const t = time()
    samplePlan(plan, t, buf.pos, buf.col)
    if (wind > 0) {
      const a = wind * 0.08
      for (let i = 0; i < n; i++) {
        buf.pos[i * 3] += a * Math.sin(t * 1.3 + i * 1.7) * Math.sin(t * 0.37 + i)
        buf.pos[i * 3 + 1] += a * 0.4 * Math.sin(t * 1.9 + i * 2.3)
        buf.pos[i * 3 + 2] += a * Math.cos(t * 1.1 + i * 0.9) * Math.sin(t * 0.29 + i * 1.3)
      }
    }
    for (let i = 0; i < n; i++) {
      buf.m.makeTranslation(buf.pos[i * 3], buf.pos[i * 3 + 1], buf.pos[i * 3 + 2])
      im.setMatrixAt(i, buf.m)
      buf.c.setRGB(buf.col[i * 3] * intensity, buf.col[i * 3 + 1] * intensity, buf.col[i * 3 + 2] * intensity)
      im.setColorAt(i, buf.c)
    }
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true

    if (slot.current >= 0) {
      let x = 0, y = 0, z = 0, q = 0, r = 0, g = 0, b = 0
      for (let i = 0; i < n * 3; i += 3) {
        x += buf.pos[i]; y += buf.pos[i + 1]; z += buf.pos[i + 2]
        q += buf.pos[i] ** 2 + buf.pos[i + 1] ** 2 + buf.pos[i + 2] ** 2
        r += buf.col[i]; g += buf.col[i + 1]; b += buf.col[i + 2]
      }
      x /= n; y /= n; z /= n
      const radius = Math.sqrt(Math.max(q / n - x * x - y * y - z * z, 1))
      centre.set(x, y, z).applyMatrix4(im.matrixWorld)
      SHOW_LIGHTS.uShowPos.value[slot.current].set(centre.x, centre.y, centre.z, radius)
      SHOW_LIGHTS.uShowCol.value[slot.current].set(r, g, b).multiplyScalar(intensity * SHOW_POWER)
    }

    if (trails && trailRef.current) {
      const P = trail.g.attributes.position as THREE.BufferAttribute
      const C = trail.g.attributes.color as THREE.BufferAttribute
      const h = trail.head
      trail.head = (h + 1) % TRAIL
      for (let i = 0; i < n; i++) {
        const k = (i * TRAIL + h) * 3
        ;(P.array as Float32Array).set(buf.pos.subarray(i * 3, i * 3 + 3), k)
      }
      // older samples fade: recompute colours relative to head
      const ca = C.array as Float32Array
      for (let i = 0; i < n; i++)
        for (let j = 0; j < TRAIL; j++) {
          const age = (h - j + TRAIL) % TRAIL
          const f = (1 - age / TRAIL) ** 2 * 0.9
          const k = (i * TRAIL + j) * 3
          ca[k] = buf.col[i * 3] * f
          ca[k + 1] = buf.col[i * 3 + 1] * f
          ca[k + 2] = buf.col[i * 3 + 2] * f
        }
      P.needsUpdate = true
      C.needsUpdate = true
    }
  })

  return (
    <group>
      <instancedMesh ref={mesh} args={[undefined, undefined, n]} frustumCulled={false}>
        <sphereGeometry args={[size, 10, 8]} />
        <instancedBufferAttribute attach="instanceColor" args={[buf.inst, 3]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {trails && (
        <points ref={trailRef} geometry={trail.g} frustumCulled={false}>
          <pointsMaterial size={0.35} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </points>
      )}
    </group>
  )
}
