import type { ShowSite, Vec3, Venue } from '@shared/types'

/** all launch/show sites of a venue (older venue files without showSites get one site at showOrigin) */
export function venueSites(v: Venue): ShowSite[] {
  return v.showSites?.length ? v.showSites : [{ id: `${v.id}-s1`, nameKo: '기본 쇼 지점', kind: 'water', origin: v.showOrigin, facing: v.viewpoints[0]?.id ?? '' }]
}

/** the sites selected for this project; none selected → the venue default (first) */
export function activeSites(v: Venue, ids: string[]): ShowSite[] {
  const all = venueSites(v)
  const sel = all.filter((s) => ids.includes(s.id))
  return sel.length ? sel : [all[0]]
}

/** rotation about +y that turns the formation's local +z (towards the audience) to its facing viewpoint */
export function siteYaw(v: Venue, s: ShowSite): number {
  const vp = v.viewpoints.find((p) => p.id === s.facing) ?? v.viewpoints[0]
  if (!vp) return 0
  return Math.atan2(vp.position[0] - s.origin[0], vp.position[2] - s.origin[2])
}

export function centroid(sites: ShowSite[]): Vec3 {
  const c: Vec3 = [0, 0, 0]
  for (const s of sites) for (let k = 0; k < 3; k++) c[k] += s.origin[k] / sites.length
  return c
}

/** smallest distance between two simultaneously used sites (m) — shows must not overlap */
export function minSiteGap(sites: ShowSite[]): number {
  let best = Infinity
  for (let i = 0; i < sites.length; i++)
    for (let j = i + 1; j < sites.length; j++)
      best = Math.min(best, Math.hypot(sites[i].origin[0] - sites[j].origin[0], sites[i].origin[2] - sites[j].origin[2]))
  return best
}
