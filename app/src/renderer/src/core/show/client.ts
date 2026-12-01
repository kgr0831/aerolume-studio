import type { ShowMetrics, ShowPlan } from '@shared/types'
import type { FormationResult } from './formation'
import type { WorkerJob } from './show.worker'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: PlanResult) => void; reject: (e: Error) => void }>()

export interface PlanResult {
  formations: FormationResult[]
  plan: ShowPlan
  metrics: ShowMetrics
  ms: number
}

/** buildFormation + planShow + evaluatePlan off the UI thread (Hungarian is O(n³)). */
export function planInWorker(job: Omit<WorkerJob, 'id'>): Promise<PlanResult> {
  if (!worker) {
    worker = new Worker(new URL('./show.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id)
      if (!p) return
      pending.delete(e.data.id)
      if (e.data.error) p.reject(new Error(e.data.error))
      else p.resolve(e.data)
    }
  }
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker!.postMessage({ id, ...job })
  })
}
