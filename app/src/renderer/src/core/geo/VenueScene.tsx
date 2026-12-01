/* eslint-disable react/no-unknown-property -- R3F intrinsic props (<primitive object position>) */
import { useEffect, useMemo } from 'react'
import { useFrame, type RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { buildVenueObject } from './buildVenue'
import type { LoadedVenue } from './venueData'
import { useVenue } from './useVenue'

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
  onLoaded?: (v: LoadedVenue) => void
}

/** Seoul venue night context. Use inside an R3F <Canvas>; camera far >= 20000 recommended. */
export function VenueScene({
  venueId,
  anchor = 'show',
  sky = true,
  onLoaded
}: VenueSceneProps): React.JSX.Element | null {
  const loaded = useVenue(venueId)
  const obj = useMemo(
    () => (loaded ? buildVenueObject(loaded.geometry, { sky }) : null),
    [loaded, sky]
  )
  useEffect(() => () => obj?.dispose(), [obj])
  useEffect(() => {
    if (loaded) onLoaded?.(loaded)
  }, [loaded]) // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((s) => obj?.update(s.clock.elapsedTime, pxScale(s)))
  if (!obj || !loaded) return null
  const o = loaded.venue.showOrigin
  return (
    <primitive
      object={obj.group}
      position={anchor === 'show' ? [-o[0], -o[1], -o[2]] : [0, 0, 0]}
    />
  )
}
