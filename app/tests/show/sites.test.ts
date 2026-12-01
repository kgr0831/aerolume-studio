import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Venue } from '@shared/types'
import { activeSites, minSiteGap, siteYaw, venueSites } from '@renderer/scene/sites'

const dir = join(__dirname, '../../src/renderer/public/venues')
const venues: Venue[] = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))

describe('launch / show sites', () => {
  for (const v of venues)
    it(`${v.id}: several well-separated sites over water or open park, each facing an audience viewpoint`, () => {
      const sites = venueSites(v)
      expect(sites.length).toBeGreaterThanOrEqual(3)
      expect(minSiteGap(sites)).toBeGreaterThanOrEqual(449)
      expect(sites[0].origin).toEqual(v.showOrigin) // default site = planning frame
      const f = JSON.parse(readFileSync(join(dir, v.geometry), 'utf8'))
      const { n, size } = f.landcover
      const water = Buffer.from(f.landcover.water, 'base64')
      for (const s of sites) {
        expect(v.viewpoints.some((p) => p.id === s.facing)).toBe(true)
        expect(Number.isFinite(siteYaw(v, s))).toBe(true)
        const i = Math.floor((s.origin[2] + size / 2) / (size / n)), j = Math.floor((s.origin[0] + size / 2) / (size / n))
        if (s.kind === 'water') expect(water[i * n + j]).toBeGreaterThan(127) // barge really floats on the river/lake
        else expect(water[i * n + j]).toBeLessThanOrEqual(127)
      }
      expect(activeSites(v, []).map((s) => s.id)).toEqual([sites[0].id])
      expect(activeSites(v, [sites[1].id, sites[2].id])).toHaveLength(2)
    })
})
