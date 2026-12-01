// Dev-only preview harness: npx vite --config tests/geo/preview/vite.config.ts  ->  /?venue=nodeul&vp=nodeul-madang
// vp = viewpoint id, or 'aerial' (default). Used by tests/geo/preview/shoot.cjs for screenshots.
import { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useFrame } from '@react-three/fiber'
import type { Vec3 } from '@shared/types'
import { ShowCanvas } from '@renderer/scene/ShowCanvas'
import { VenueScene, listVenues, toShowFrame } from '@renderer/core/geo'

const q = new URLSearchParams(location.search)
const venueId = q.get('venue') ?? 'nodeul'
const vpId = q.get('vp') ?? 'aerial'

/** logs draw calls / triangles / frame time every 120 frames (read by shoot.cjs) */
// eslint-disable-next-line react-refresh/only-export-components -- dev harness entry, no HMR boundary needed
function Perf(): null {
  const st = useRef({ n: 0, t0: 0 })
  useFrame(({ gl }) => {
    gl.info.autoReset = false // EffectComposer renders several passes per frame: count them all
    const r = gl.info.render
    const c = st.current
    if (++c.n % 120 === 0) {
      const ms = (performance.now() - c.t0) / 120
      console.log(
        `PERF calls=${r.calls} tris=${r.triangles} points=${r.points} ms/frame=${ms.toFixed(1)}`
      )
      c.t0 = performance.now()
    }
    gl.info.reset()
  })
  return null
}

listVenues().then((idx) => {
  const venue = idx.find((v) => v.id === venueId)!
  const vp = venue.viewpoints.find((x) => x.id === vpId)
  const position: Vec3 = vp ? toShowFrame(venue, vp.position) : [-700, 450, 1100]
  createRoot(document.getElementById('root')!).render(
    <ShowCanvas camera={{ position }} showBox>
      <VenueScene
        venueId={venueId}
        onLoaded={() => setTimeout(() => console.log('VENUE_READY'), 2500)}
      />
      <Perf />
    </ShowCanvas>
  )
})
