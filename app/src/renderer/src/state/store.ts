import { create } from 'zustand'
import type { DroneLimits, FormationMode, RGB, ShapeTarget, ShowMetrics, ShowPlan } from '@shared/types'
import { maxDronesFor, DEFAULT_LIMITS, type FormationResult } from '@renderer/core/show'
import { planInWorker } from '@renderer/core/show/client'

export type Screen = 'home' | 'create' | 'formation' | 'timeline' | 'simulate' | 'safety' | 'export' | 'settings'

export interface Keyframe {
  id: string
  name: string
  /** small preview (data URL) of the source */
  thumb?: string
  target: ShapeTarget
  mode: FormationMode
  color?: RGB
  hold: number
  /** manual transition duration into this keyframe (s); undefined = fastest safe */
  transition?: number
  formation?: FormationResult
}

export interface ShowBox {
  width: number
  height: number
  depth: number
  baseAltitude: number
}

export interface ProjectSummary {
  id: string
  name: string
  venueId: string
  updatedAt: number
  updatedBy?: string
  droneCount: number
  thumbnail?: string
}

interface State {
  screen: Screen
  id: string
  name: string
  venueId: string
  /** launch/show sites used at the venue (several = simultaneous multi-site show); empty = venue default */
  siteIds: string[]
  droneCount: number
  limits: DroneLimits
  box: ShowBox
  keyframes: Keyframe[]
  selected: number
  plan?: ShowPlan
  metrics?: ShowMetrics
  planning: boolean
  planMs?: number
  error?: string
  dirty: boolean
  /** server-side updatedAt this copy is based on (optimistic concurrency with the team server) */
  baseUpdatedAt?: number
  /** playback */
  playing: boolean
  speed: number

  go: (s: Screen) => void
  newProject: (name?: string) => void
  set: (p: Partial<Pick<State, 'name' | 'venueId' | 'siteIds' | 'droneCount' | 'limits' | 'box'>>) => void
  addKeyframe: (k: Omit<Keyframe, 'id' | 'hold' | 'mode'> & Partial<Pick<Keyframe, 'hold' | 'mode'>>) => void
  updateKeyframe: (i: number, k: Partial<Keyframe>) => void
  removeKeyframe: (i: number) => void
  moveKeyframe: (from: number, to: number) => void
  select: (i: number) => void
  capacity: (i: number) => number
  /** rebuild formations + plan + metrics (worker) */
  rebuild: () => Promise<void>
  save: () => Promise<void>
  load: (id: string) => Promise<void>
  /** share a project as a single .aerolume file (team hand-off, e-mail, review) */
  exportProject: () => Promise<string | null>
  importProject: () => Promise<boolean>
  restoreVersion: (version: string) => Promise<void>
  setPlaying: (p: boolean) => void
  setSpeed: (s: number) => void
}

const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

/** playback clock lives outside React so the 3D loop never re-renders components */
export const clock = { t: 0, last: 0 }

export const DEFAULT_BOX: ShowBox = { width: 180, height: 110, depth: 40, baseAltitude: 30 }

export const useStudio = create<State>((set, get) => ({
  screen: 'home',
  id: uid(),
  name: '새 드론쇼',
  venueId: 'nodeul',
  siteIds: [],
  droneCount: 300,
  limits: DEFAULT_LIMITS,
  box: DEFAULT_BOX,
  keyframes: [],
  selected: 0,
  planning: false,
  dirty: false,
  playing: false,
  speed: 1,

  go: (screen) => set({ screen }),
  newProject: (name = '새 드론쇼') => {
    clock.t = 0
    set({ id: uid(), name, baseUpdatedAt: undefined, siteIds: [], keyframes: [], selected: 0, plan: undefined, metrics: undefined, error: undefined, dirty: false, screen: 'create' })
  },
  set: (p) =>
    set((s) => ({
      ...p,
      // a new venue has its own sites
      ...('venueId' in p && p.venueId !== s.venueId && !('siteIds' in p) ? { siteIds: [] } : {}),
      dirty: true,
      // geometry inputs changed → formations are stale
      keyframes: 'box' in p || 'droneCount' in p ? s.keyframes.map((k) => ({ ...k, formation: undefined })) : s.keyframes
    })),
  addKeyframe: (k) =>
    set((s) => ({
      keyframes: [...s.keyframes, { id: uid(), hold: 5, mode: 'fill', ...k }],
      selected: s.keyframes.length,
      dirty: true
    })),
  updateKeyframe: (i, k) => set((s) => ({ keyframes: s.keyframes.map((x, j) => (j === i ? { ...x, ...k, formation: k.formation ?? (needsReform(k) ? undefined : x.formation) } : x)), dirty: true })),
  removeKeyframe: (i) => set((s) => ({ keyframes: s.keyframes.filter((_, j) => j !== i), selected: Math.max(0, Math.min(s.selected, s.keyframes.length - 2)), dirty: true })),
  moveKeyframe: (from, to) =>
    set((s) => {
      const k = [...s.keyframes]
      const [x] = k.splice(from, 1)
      k.splice(to, 0, x)
      return { keyframes: k, selected: to, dirty: true }
    }),
  select: (selected) => set({ selected }),
  capacity: (i) => {
    const s = get()
    const k = s.keyframes[i]
    return k ? maxDronesFor(k.target, k.mode, { box: s.box, baseAltitude: s.box.baseAltitude }, s.limits.minSeparation) : 0
  },

  rebuild: async () => {
    const s = get()
    if (!s.keyframes.length) return set({ plan: undefined, metrics: undefined })
    set({ planning: true, error: undefined })
    try {
      const r = await planInWorker({
        items: s.keyframes.map((k) => ({
          target: { ...k.target, mask: undefined },
          mode: k.mode,
          color: k.color,
          name: k.name,
          formation: k.formation && k.formation.positions.length === s.droneCount ? k.formation : undefined
        })),
        droneCount: s.droneCount,
        box: s.box,
        input: {
          holds: s.keyframes.map((k) => k.hold),
          transitions: s.keyframes.map((k) => k.transition),
          limits: s.limits,
          fence: { halfWidth: s.box.width / 2 + 20, halfDepth: s.box.depth / 2 + 60, maxHeight: s.box.baseAltitude + s.box.height + 10 }
        }
      })
      // keyframes may have been edited meanwhile; only attach formations to the ones we planned
      set((cur) => ({
        keyframes: cur.keyframes.map((k) => {
          const i = s.keyframes.findIndex((x) => x.id === k.id)
          return i >= 0 && k.target === s.keyframes[i].target ? { ...k, formation: r.formations[i] } : k
        }),
        plan: r.plan,
        metrics: r.metrics,
        planMs: r.ms,
        planning: false
      }))
    } catch (e) {
      set({ planning: false, error: e instanceof Error ? e.message : String(e) })
    }
  },

  save: async () => {
    const doc = serialize(get())
    const r = (await window.api.projects.save({ ...doc, baseUpdatedAt: get().baseUpdatedAt })) as { updatedAt?: number } | boolean
    set({ dirty: false, baseUpdatedAt: typeof r === 'object' && r?.updatedAt ? r.updatedAt : doc.updatedAt })
  },
  exportProject: async () => {
    const p = serialize(get())
    return window.api.saveFile({ defaultName: `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.aerolume`, filters: [{ name: 'Aerolume project', extensions: ['aerolume'] }], data: JSON.stringify({ format: 'aerolume-project', version: 1, project: p }) })
  },
  importProject: async () => {
    const f = await window.api.openFile({ filters: [{ name: 'Aerolume project', extensions: ['aerolume', 'json'] }] })
    if (!f) return false
    const doc = JSON.parse(new TextDecoder().decode(f.data))
    if (doc.format !== 'aerolume-project' || !doc.project?.id || !Array.isArray(doc.project.keyframes)) throw new Error('Aerolume 프로젝트 파일이 아닙니다')
    await window.api.projects.save(doc.project)
    await get().load(doc.project.id)
    return true
  },
  restoreVersion: async (version) => {
    const p = await window.api.projects.version(get().id, version)
    clock.t = 0
    set({ ...p, selected: 0, plan: undefined, metrics: undefined, dirty: true })
    await get().rebuild()
  },
  load: async (id) => {
    const p = await window.api.projects.load(id)
    clock.t = 0
    set({ siteIds: [], ...p, baseUpdatedAt: p.updatedAt, selected: 0, plan: undefined, metrics: undefined, dirty: false, screen: 'formation' })
    await get().rebuild()
  },
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed })
}))

/** project document as stored on disk / shared as .aerolume (masks and formations are re-derivable, so dropped) */
function serialize(s: State): ProjectSummary & Record<string, unknown> {
  return {
    id: s.id,
    name: s.name,
    venueId: s.venueId,
    siteIds: s.siteIds,
    droneCount: s.droneCount,
    limits: s.limits,
    box: s.box,
    updatedAt: Date.now(),
    thumbnail: s.keyframes[0]?.thumb,
    keyframes: s.keyframes.map(({ formation: _f, ...k }) => ({ ...k, target: { ...k.target, mask: undefined } }))
  }
}

const needsReform = (k: Partial<Keyframe>): boolean => 'mode' in k || 'color' in k || 'target' in k
