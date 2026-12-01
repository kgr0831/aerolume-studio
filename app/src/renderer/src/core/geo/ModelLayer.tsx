/* eslint-disable react/no-unknown-property -- R3F intrinsic props (<primitive object position rotation scale>) */
import { useContext, useEffect, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { latLonToLocal } from './projection'
import { groundHeight } from './venueData'
import { useVenue, VenueContext } from './useVenue'

export interface ModelLayerProps {
  /** .glb / .gltf (self-contained: embedded or data-URI buffers) */
  url?: string
  /** or the file's bytes (file picker, IPC); fileName is used for messages */
  fileBytes?: ArrayBuffer | Uint8Array
  fileName?: string
  /** WGS84 position of the model origin */
  lat: number
  lon: number
  /** metres above the venue datum (y = 0); default: the ground height at lat/lon */
  alt?: number
  /** compass heading in degrees, clockwise from north, applied about the model's up axis (glTF +y) */
  yawDeg?: number
  scale?: number
  /** only when used outside <VenueScene>: the venue whose local frame to use (rendered at the venue origin) */
  venueId?: string
  onLoad?: (model: THREE.Group) => void
  onError?: (err: unknown) => void
}

function disposeObject(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh
    m.geometry?.dispose()
    for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose()
      mat.dispose()
    }
  })
}

/**
 * Geo-anchored glTF layer: drop in official S-Map / V-World / photogrammetry models once obtained.
 * Inside <VenueScene> it uses that venue's frame (and anchor); elsewhere pass venueId (venue-local frame).
 * Meshopt-compressed files are supported; Draco needs decoder files and is not wired.
 */
export function ModelLayer({
  url,
  fileBytes,
  fileName,
  lat,
  lon,
  alt,
  yawDeg = 0,
  scale = 1,
  venueId,
  onLoad,
  onError
}: ModelLayerProps): React.JSX.Element | null {
  const ctx = useContext(VenueContext)
  const own = useVenue(ctx ? null : venueId)
  const venue = ctx ?? own
  const [model, setModel] = useState<THREE.Group | null>(null)

  useEffect(() => {
    if (!url && !fileBytes) return
    let alive = true
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const ok = (gltf: GLTF): void => {
      if (!alive) return disposeObject(gltf.scene)
      setModel(gltf.scene)
      onLoad?.(gltf.scene)
    }
    const fail = (e: unknown): void => {
      if (alive)
        (onError ?? ((x: unknown) => console.error(`[geo] model ${fileName ?? url} failed`, x)))(e)
    }
    if (fileBytes) {
      const buf = fileBytes instanceof Uint8Array ? fileBytes.slice().buffer : fileBytes
      loader.parse(buf, '', ok, fail)
    } else loader.loadAsync(url!).then(ok, fail)
    return () => {
      alive = false
    }
  }, [url, fileBytes, fileName]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      if (model) disposeObject(model)
    },
    [model]
  )

  if (!model || !venue) return null
  const [x, , z] = latLonToLocal(venue.geometry.frame, lat, lon)
  const y = alt ?? groundHeight(venue.geometry, x, z)
  return (
    <primitive
      object={model}
      position={[x, y, z]}
      rotation={[0, (-yawDeg * Math.PI) / 180, 0]}
      scale={scale}
    />
  )
}
