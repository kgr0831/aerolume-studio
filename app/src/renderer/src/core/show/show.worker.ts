import type { Formation, FormationMode, RGB, ShapeTarget } from '@shared/types'
import { buildFormation } from './formation'
import { evaluatePlan, planShow, type PlanInput } from './plan'

export interface BuildItem {
  target: ShapeTarget
  mode: FormationMode
  color?: RGB
  name: string
  /** reuse when still valid (same drone count/box) */
  formation?: Formation
}
export interface WorkerJob {
  id: number
  items: BuildItem[]
  droneCount: number
  box: { width: number; height: number; depth: number; baseAltitude: number }
  input: Omit<PlanInput, 'keyframes'>
}

// formations + plan + validation all off the UI thread
self.onmessage = (e: MessageEvent<WorkerJob>) => {
  const { id, items, droneCount, box, input } = e.data
  try {
    const t0 = performance.now()
    const formations = items.map(
      (it) => it.formation ?? buildFormation(it.target, droneCount, it.mode, { box, baseAltitude: box.baseAltitude, color: it.color, name: it.name })
    )
    const plan = planShow({ ...input, keyframes: formations })
    const metrics = evaluatePlan(plan, input.fence)
    self.postMessage({ id, formations, plan, metrics, ms: performance.now() - t0 })
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
}
