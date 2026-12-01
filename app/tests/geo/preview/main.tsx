// Dev-only preview harness: npx vite --config tests/geo/preview/vite.config.ts  ->  /?venue=nodeul&vp=nodeul-madang
// vp = viewpoint id, or 'aerial' (default). Used by tests/geo/preview/shoot.cjs for screenshots.
import { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useFrame, useThree } from '@react-three/fiber'
import type { CameraControls } from '@react-three/drei'
import type { Vec3 } from '@shared/types'
import { ShowCanvas } from '@renderer/scene/ShowCanvas'
import { VenueScene, listVenues, toShowFrame } from '@renderer/core/geo'

const q = new URLSearchParams(location.search)
const venueId = q.get('venue') ?? 'nodeul'
const vpId = q.get('vp') ?? 'aerial'
const vec = (k: string): Vec3 | null =>
  q.get(k) ? (q.get(k)!.split(',').map(Number) as Vec3) : null

/** ?cam=x,y,z&look=x,y,z (show frame) for landmark close-ups */
// eslint-disable-next-line react-refresh/only-export-components -- dev harness entry
function Aim(): null {
  const controls = useThree((s) => s.controls) as CameraControls | null
  const cam = vec('cam')
  const look = vec('look')
  if (controls && cam && look) controls.setLookAt(...cam, ...look, false)
  return null
}

/** logs draw calls / triangles / GPU ms per frame (EXT_disjoint_timer_query_webgl2) every 120 frames; ?hide=a,b */
// eslint-disable-next-line react-refresh/only-export-components -- dev harness entry, no HMR boundary needed
function Perf(): null {
  const st = useRef({
    n: 0,
    t0: 0,
    q: [] as WebGLQuery[],
    ms: [] as number[],
    cur: null as WebGLQuery | null
  })
  useFrame(({ gl, scene }) => {
    const c = gl.getContext() as WebGL2RenderingContext
    const ext = c.getExtension('EXT_disjoint_timer_query_webgl2')
    const s = st.current
    gl.info.autoReset = false // EffectComposer renders several passes per frame: count them all
    if (ext) {
      if (s.cur) {
        c.endQuery(ext.TIME_ELAPSED_EXT)
        s.q.push(s.cur)
      }
      s.q = s.q.filter((qq) => {
        if (!c.getQueryParameter(qq, c.QUERY_RESULT_AVAILABLE)) return true
        s.ms.push(c.getQueryParameter(qq, c.QUERY_RESULT) / 1e6)
        return false
      })
      s.cur = c.createQuery()
      c.beginQuery(ext.TIME_ELAPSED_EXT, s.cur!)
    }
    const hide = (q.get('hide') ?? '').split(',').filter(Boolean)
    if (hide.length) scene.traverse((o) => void (hide.includes(o.name) && (o.visible = false)))
    if (++s.n % 120 === 0) {
      const r = gl.info.render
      const ms = s.ms.sort((a, b) => a - b)
      const frame = (performance.now() - s.t0) / 120
      console.log(
        `PERF calls=${r.calls} tris=${r.triangles} points=${r.points} gpuMs=${ms[ms.length >> 1]?.toFixed(2)} ` +
          `p90=${ms[Math.floor(ms.length * 0.9)]?.toFixed(2)} frameMs=${frame.toFixed(1)} px=${gl.domElement.width}x${gl.domElement.height} ` +
          `gpu=${c.getParameter(c.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? c.RENDERER)}`
      )
      s.ms = []
      s.t0 = performance.now()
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
        quality={q.get('quality') === 'low' ? 'low' : 'high'}
        venueId={venueId}
        onLoaded={() => setTimeout(() => console.log('VENUE_READY'), 2500)}
      />
      <Perf />
      <Aim />
    </ShowCanvas>
  )
})
