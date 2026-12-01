import type { RGB, ShapeTarget } from '@shared/types'

/** Parametric shape templates — instant formations without any image or model (demo, onboarding, offline). */
export type TemplateId = 'heart' | 'star' | 'circle' | 'taegeuk' | 'wave' | 'drone'

export const TEMPLATES: Array<{ id: TemplateId; nameKo: string }> = [
  { id: 'heart', nameKo: '하트' },
  { id: 'star', nameKo: '별' },
  { id: 'circle', nameKo: '원' },
  { id: 'taegeuk', nameKo: '태극' },
  { id: 'wave', nameKo: '한강 물결' },
  { id: 'drone', nameKo: '드론' }
]

type Curve = (u: number) => [number, number]

const curves: Record<Exclude<TemplateId, 'taegeuk' | 'drone'>, Curve> = {
  heart: (u) => {
    const t = u * Math.PI * 2
    return [(16 * Math.sin(t) ** 3) / 34, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 34]
  },
  star: (u) => {
    const k = u * 10, i = Math.floor(k), f = k - i
    const p = (j: number): [number, number] => {
      const r = j % 2 ? 0.2 : 0.5, a = Math.PI / 2 + (j * Math.PI) / 5
      return [r * Math.cos(a), r * Math.sin(a)]
    }
    const a = p(i), b = p(i + 1)
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  },
  circle: (u) => [0.45 * Math.cos(u * Math.PI * 2), 0.45 * Math.sin(u * Math.PI * 2)],
  wave: (u) => [u - 0.5, 0.12 * Math.sin(u * Math.PI * 4)]
}

const COLORS: Record<TemplateId, RGB> = {
  heart: [1, 0.25, 0.45],
  star: [1, 0.85, 0.35],
  circle: [0.3, 0.9, 1],
  taegeuk: [1, 1, 1],
  wave: [0.2, 0.7, 1],
  drone: [0.6, 0.8, 1]
}

/** point-in-polygon (even-odd) */
function inside(poly: Array<[number, number]>, x: number, y: number): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

export function templateTarget(id: TemplateId): ShapeTarget {
  const points: ShapeTarget['points'] = []
  const color = COLORS[id]
  const contours: Array<Array<[number, number]>> = []
  const push = (x: number, y: number, w: number, c: RGB = color, z = 0): void => void points.push({ x, y, z, color: c, w })

  if (id === 'taegeuk') {
    // red upper / blue lower yin-yang, coloured per point
    const R = 0.45
    for (let k = 0; k < 2400; k++) {
      const a = (k / 2400) * Math.PI * 2
      push(R * Math.cos(a), R * Math.sin(a), 1, Math.sin(a) >= 0 ? [0.95, 0.15, 0.25] : [0.1, 0.35, 1])
    }
    for (let k = 0; k < 6000; k++) {
      const r = R * 0.975 * Math.sqrt((k + 0.5) / 6000), a = k * 2.39996 // Vogel sunflower disk
      const x = r * Math.cos(a), y = r * Math.sin(a)
      // S-curve: upper half red except the small lower-right circle, etc.
      const inUpperSmall = Math.hypot(x - R / 2, y) < R / 2
      const inLowerSmall = Math.hypot(x + R / 2, y) < R / 2
      const red = inUpperSmall ? false : inLowerSmall ? true : y >= 0
      push(x, y, 0.25, red ? [0.95, 0.15, 0.25] : [0.1, 0.35, 1])
    }
  } else if (id === 'drone') {
    // stylised quadcopter: 4 rotor rings + X arms + body
    const rotors: Array<[number, number]> = [[-0.3, 0.3], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3]]
    for (const [cx, cy] of rotors)
      for (let k = 0; k < 600; k++) {
        const a = (k / 600) * Math.PI * 2
        push(cx + 0.14 * Math.cos(a), cy + 0.14 * Math.sin(a), 1)
      }
    for (let k = 0; k <= 800; k++) {
      const u = k / 800 - 0.5
      push(u * 0.6, u * 0.6, 0.8, [1, 1, 1])
      push(u * 0.6, -u * 0.6, 0.8, [1, 1, 1])
    }
  } else {
    const f = curves[id]
    const poly: Array<[number, number]> = []
    for (let k = 0; k < 2400; k++) {
      const [x, y] = f(k / 2400)
      poly.push([x, y])
      push(x, y, 1)
    }
    contours.push(poly)
    if (id !== 'wave')
      for (let k = 0; k < 6000; k++) {
        const x = ((k * 0.7548776662) % 1) - 0.5, y = ((k * 0.5698402910) % 1) - 0.5
        if (inside(poly, x, y)) push(x, y, 0.25)
      }
  }
  return { width: 1024, height: 1024, contours, points, meta: { pipeline: `template:${id}`, models: [], ms: 0, device: 'classic' } }
}
