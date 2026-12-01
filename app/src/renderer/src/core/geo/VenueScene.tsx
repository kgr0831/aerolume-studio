/* eslint-disable react/no-unknown-property -- R3F intrinsic props (<primitive object>, <group position>) */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useFrame, useThree, type RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { buildVenueObject, type ClearZone, type VenueQuality } from './buildVenue'
import { buildFarObject, loadFarField, type FarField } from './farField'
import { HORIZON } from './materials'
import type { LoadedVenue } from './venueData'
import { useVenue, VenueContext } from './useVenue'

const drawSize = new THREE.Vector2()
/** pixels per metre at 1 m distance, for world-sized point sprites */
function pxScale(s: RootState): number {
  const fov = (s.camera as THREE.PerspectiveCamera).fov ?? 45
  return s.gl.getDrawingBufferSize(drawSize).y / (2 * Math.tan((fov * Math.PI) / 360))
}

export interface VenueSceneProps {
  venueId: string
  /**
   * 'show' (default): venue.showOrigin sits at world (0,0,0) - the frame drone Formation/ShowPlan positions use.
   * 'venue': venue-local frame (origin = venue lat/lon at datum height).
   */
  anchor?: 'show' | 'venue'
  /** night sky dome with city-glow horizon (default true) */
  sky?: boolean
  /**
   * 'high' (default): planar river reflection (city, bridges and drones), trees, every far-field block.
   * 'low': shader-only river with light streaks, fewer trees, coarser far terrain, only far blocks ≥ 50 m.
   */
  quality?: VenueQuality
  /** atmospheric haze (scene.fog, restored on unmount); default true */
  haze?: boolean
  onLoaded?: (v: LoadedVenue) => void
  /** rendered in the same frame as the venue (e.g. <ModelLayer lat lon />) */
  children?: ReactNode
}

/** Seoul venue night context + Seoul far field. Use inside an R3F <Canvas>; camera far >= 30000 recommended. */
export function VenueScene({
  venueId,
  anchor = 'show',
  sky = true,
  quality = 'high',
  haze = true,
  onLoaded,
  children
}: VenueSceneProps): React.JSX.Element | null {
  const loaded = useVenue(venueId)
  const [far, setFar] = useState<FarField | null>(null)
  useEffect(() => {
    loadFarField()
      .then(setFar)
      .catch((e) => console.warn('[geo] far field unavailable', e))
  }, [])
  const obj = useMemo(() => {
    if (!loaded) return null
    // audience viewpoints and launch pads stay open (no trees)
    const sites =
      (loaded.venue as { showSites?: Array<{ origin: [number, number, number] }> }).showSites ?? []
    const clear: ClearZone[] = [
      // first 300 m of each audience sight line toward its show target
      ...loaded.venue.viewpoints.map((v): ClearZone => {
        const dx = v.target[0] - v.position[0]
        const dz = v.target[2] - v.position[2]
        const k = Math.min(1, 300 / (Math.hypot(dx, dz) || 1))
        return [v.position[0], v.position[2], v.position[0] + dx * k, v.position[2] + dz * k, 40]
      }),
      ...sites.map((s): ClearZone => [s.origin[0], s.origin[2], s.origin[0], s.origin[2], 70])
    ]
    return buildVenueObject(loaded.geometry, { sky, quality, clear })
  }, [loaded, sky, quality])
  useEffect(() => () => obj?.dispose(), [obj])
  useEffect(() => {
    if (!obj || !far || !loaded) return
    const f = buildFarObject(far, loaded.geometry, obj.uniforms, quality)
    obj.group.add(f)
    obj.heavy.push(f)
    return () => {
      obj.group.remove(f)
      obj.heavy.splice(obj.heavy.indexOf(f), 1)
      f.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        ;(m.material as THREE.Material | undefined)?.dispose?.() // the shared raster texture stays cached
      })
    }
  }, [obj, far, loaded, quality])
  useEffect(() => {
    if (loaded) onLoaded?.(loaded)
  }, [loaded]) // eslint-disable-line react-hooks/exhaustive-deps

  const get = useThree((s) => s.get)
  useEffect(() => {
    if (!haze) return
    const scene = get().scene
    const prev = scene.fog
    scene.fog = new THREE.FogExp2(HORIZON.clone(), quality === 'high' ? 0.000085 : 0.0001)
    return () => {
      scene.fog = prev
    }
  }, [get, haze, quality])

  useFrame((s) => obj?.update(s.clock.elapsedTime, pxScale(s), drawSize))
  if (!obj || !loaded) return null
  const o = loaded.venue.showOrigin
  return (
    <group position={anchor === 'show' ? [-o[0], -o[1], -o[2]] : [0, 0, 0]}>
      <primitive object={obj.group} />
      <VenueContext.Provider value={loaded}>{children}</VenueContext.Provider>
    </group>
  )
}
