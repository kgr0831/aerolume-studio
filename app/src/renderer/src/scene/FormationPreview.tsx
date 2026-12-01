import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Formation } from '@shared/types'

/**
 * Static formation with the signature "assemble" effect: on every new formation the drones fly in from their
 * previous positions (or a scattered cloud) with a per-drone stagger, expo-out.
 */
export function FormationPreview({ formation, intensity = 2.2 }: { formation: Formation; intensity?: number }): React.JSX.Element {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const n = formation.positions.length
  const state = useMemo(() => ({ from: new Float32Array(n * 3), to: new Float32Array(n * 3), t0: 0, inst: new Float32Array(n * 3), m: new THREE.Matrix4(), cur: new Float32Array(n * 3) }), [n])

  useEffect(() => {
    // start from where the drones are now (or a random cloud on first show)
    const first = state.t0 === 0
    for (let i = 0; i < n; i++) {
      const p = formation.positions[i]
      for (let a = 0; a < 3; a++) state.from[i * 3 + a] = first ? p[a] + (Math.random() - 0.5) * 220 * (a === 1 ? 0.4 : 1) : state.cur[i * 3 + a]
      state.to.set(p, i * 3)
      state.inst.set(formation.colors[i].map((c) => c * intensity), i * 3)
    }
    state.t0 = performance.now()
    const im = mesh.current
    if (im?.instanceColor) im.instanceColor.needsUpdate = true
  }, [formation, n, state, intensity])

  useFrame(() => {
    const im = mesh.current
    if (!im) return
    const now = performance.now()
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    for (let i = 0; i < n; i++) {
      const delay = Math.min(i * 0.6, 300) // --stagger-drone, capped
      const u = reduce ? 1 : Math.min(1, Math.max(0, (now - state.t0 - delay) / 900))
      const e = 1 - Math.pow(1 - u, 4) // expo-ish out
      for (let a = 0; a < 3; a++) state.cur[i * 3 + a] = state.from[i * 3 + a] + (state.to[i * 3 + a] - state.from[i * 3 + a]) * e
      state.m.makeTranslation(state.cur[i * 3], state.cur[i * 3 + 1], state.cur[i * 3 + 2])
      im.setMatrixAt(i, state.m)
    }
    im.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, n]} frustumCulled={false}>
      <sphereGeometry args={[0.6, 10, 8]} />
      <instancedBufferAttribute attach="instanceColor" args={[state.inst, 3]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}
