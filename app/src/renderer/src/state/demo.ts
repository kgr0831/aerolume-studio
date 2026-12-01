import { textToTarget } from '@renderer/core/cv'
import { templateTarget } from '@renderer/core/show'
import type { ShapeTarget } from '@shared/types'
import { clock, useStudio, type Keyframe } from './store'

/** small canvas preview of a target's points (used as keyframe/project thumbnail) */
export function targetThumb(t: ShapeTarget, size = 160): string {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!
  g.fillStyle = '#060a18'
  g.fillRect(0, 0, size, size)
  const step = Math.max(1, Math.floor(t.points.length / 3000))
  for (let i = 0; i < t.points.length; i += step) {
    const p = t.points[i]
    g.fillStyle = `rgb(${p.color.map((v) => Math.round(v * 255)).join(',')})`
    g.globalAlpha = 0.35 + 0.65 * p.w
    g.fillRect((p.x + 0.5) * size * 0.9 + size * 0.05, (0.5 - p.y) * size * 0.9 + size * 0.05, 1.6, 1.6)
  }
  return c.toDataURL('image/png')
}

type KfSeed = Pick<Keyframe, 'name' | 'target'> & Partial<Pick<Keyframe, 'mode' | 'color' | 'hold'>>

/** "서울 드론쇼 데모": a 4-scene, 300-drone show over 노들섬 — works with zero models (templates + text). */
export async function loadSeoulDemo(): Promise<void> {
  const s = useStudio.getState()
  s.newProject('서울 드론쇼 데모 · 노들섬')
  // two launch barges on the Han at once: west of 노들섬 (default) and off 이촌한강공원
  s.set({ venueId: 'nodeul', siteIds: ['nodeul-s1', 'nodeul-s2'], droneCount: 300 })
  const seeds: KfSeed[] = [
    { name: '태극', target: templateTarget('taegeuk'), mode: 'fill', hold: 6 },
    { name: 'SEOUL', target: textToTarget('SEOUL'), mode: 'fill', color: [0.35, 0.85, 1], hold: 5 },
    { name: '하트', target: templateTarget('heart'), mode: 'fill', hold: 5 },
    { name: '별', target: templateTarget('star'), mode: 'fill', hold: 5 }
  ]
  for (const k of seeds) s.addKeyframe({ ...k, thumb: targetThumb(k.target) })
  clock.t = 0
  await useStudio.getState().rebuild()
  useStudio.setState({ dirty: true })
}
