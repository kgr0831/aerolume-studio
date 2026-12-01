import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import type { Vec3 } from '@shared/types'

// One SparkRenderer per scene, shared by every <SplatLayer> (Spark sorts all splats together in it).
const sparks = new WeakMap<THREE.Scene, { spark: SparkRenderer; refs: number }>()

function acquireSpark(scene: THREE.Scene, gl: THREE.WebGLRenderer): () => void {
  let e = sparks.get(scene)
  if (!e) {
    e = { spark: new SparkRenderer({ renderer: gl }), refs: 0 }
    scene.add(e.spark)
    sparks.set(scene, e)
  }
  e.refs++
  const entry = e
  return () => {
    if (--entry.refs > 0) return
    scene.remove(entry.spark)
    entry.spark.dispose()
    sparks.delete(scene)
  }
}

export interface SplatLayerProps {
  /** .ply / .spz / .splat / .ksplat / .sog URL (format from extension) */
  url?: string
  /** or raw file bytes (e.g. from a file picker / reconstruction worker); pass fileName so the format is detected */
  fileBytes?: ArrayBuffer | Uint8Array
  fileName?: string
  position?: Vec3
  /** Euler XYZ radians. Default [π,0,0]: most 3DGS trainers (COLMAP/Inria) export y-down, z-forward. */
  rotation?: Vec3
  scale?: number
  onLoad?: (mesh: SplatMesh) => void
  onError?: (err: unknown) => void
}

/** 3D Gaussian Splat layer (venue reconstructed from photos / 3D distillation) via Spark. Use inside <Canvas>. */
export function SplatLayer({
  url,
  fileBytes,
  fileName,
  position = [0, 0, 0],
  rotation = [Math.PI, 0, 0],
  scale = 1,
  onLoad,
  onError
}: SplatLayerProps): null {
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const ref = useRef<SplatMesh | null>(null)
  const apply = (m: SplatMesh): void => {
    m.position.set(...position)
    m.rotation.set(...rotation)
    m.scale.setScalar(scale)
  }

  useEffect(() => {
    if (!url && !fileBytes) return
    const release = acquireSpark(scene, gl)
    const mesh = new SplatMesh({ url, fileBytes, fileName })
    ref.current = mesh
    apply(mesh)
    let alive = true
    mesh.initialized.then(
      (m) => alive && onLoad?.(m),
      (e) => (alive ? (onError ?? console.error)(e) : undefined)
    )
    scene.add(mesh)
    return () => {
      alive = false
      ref.current = null
      scene.remove(mesh)
      mesh.dispose()
      release()
    }
  }, [scene, gl, url, fileBytes, fileName]) // eslint-disable-line react-hooks/exhaustive-deps

  // transform updates without reloading the splat
  useEffect(() => {
    if (ref.current) apply(ref.current)
  })
  return null
}
