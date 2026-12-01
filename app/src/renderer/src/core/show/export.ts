import JSZip from 'jszip'
import type { ShowMetrics, ShowPlan } from '@shared/types'
import { samplePlan } from './plan'

export interface ExportMeta {
  title: string
  venue?: string
  author?: string
}

/**
 * Flight package (zip):
 *  - drones/Drone_0001.csv … : `Time [msec],x [m],y [m],z [m],Red,Green,Blue` — the per-drone CSV layout that
 *    Skybrush Studio for Blender imports ("Import from CSV"); axes converted to ENU (x east, y north, z up), RGB 0–255.
 *  - show.json : full piecewise-quintic segment description (lossless) + limits + metrics
 *  - report.html : printable safety report
 * ponytail: no native .skyc writer — its light-program bytecode is not publicly specified; import the CSV zip in
 * Skybrush Studio and export .skyc there. Add a writer when the spec can be verified against Skybrush Viewer.
 */
export async function exportFlightPackage(plan: ShowPlan, metrics: ShowMetrics, meta: ExportMeta, hz = 10): Promise<Blob> {
  const zip = new JSZip()
  const n = plan.droneCount
  const steps = Math.floor(plan.duration * hz) + 1
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3)
  const rows: string[][] = Array.from({ length: n }, () => ['Time [msec],x [m],y [m],z [m],Red,Green,Blue'])
  for (let k = 0; k < steps; k++) {
    const t = Math.min(k / hz, plan.duration)
    samplePlan(plan, t, pos, col)
    for (let i = 0; i < n; i++) {
      // three.js (x east, y up, z south) → ENU (x east, y north, z up)
      const x = pos[i * 3], up = pos[i * 3 + 1], south = pos[i * 3 + 2]
      rows[i].push(
        `${Math.round(t * 1000)},${x.toFixed(3)},${(-south).toFixed(3)},${up.toFixed(3)},` +
          `${Math.round(col[i * 3] * 255)},${Math.round(col[i * 3 + 1] * 255)},${Math.round(col[i * 3 + 2] * 255)}`
      )
    }
  }
  rows.forEach((r, i) => zip.file(`drones/Drone_${String(i + 1).padStart(4, '0')}.csv`, r.join('\n')))
  zip.file('show.json', JSON.stringify({ format: 'aerolume-show', version: 1, meta, frame: 'three.js local (x east, y up, z south), metres', plan, metrics }))
  zip.file('report.html', safetyReportHtml(plan, metrics, meta))
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}

export function verdict(m: ShowMetrics): 'pass' | 'warn' | 'fail' {
  if (m.violations.some((v) => v.kind === 'separation' || v.kind === 'geofence' || v.kind === 'altitude')) return 'fail'
  if (m.violations.length || m.batteryMarginPct < 0) return 'warn'
  return 'pass'
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function safetyReportHtml(plan: ShowPlan, m: ShowMetrics, meta: ExportMeta): string {
  const v = verdict(m)
  const L = plan.limits
  const counts = m.violations.reduce<Record<string, number>>((a, x) => ((a[x.kind] = (a[x.kind] ?? 0) + 1), a), {})
  const row = (k: string, val: string, ok = true): string => `<tr><td>${k}</td><td class="${ok ? 'ok' : 'bad'}">${val}</td></tr>`
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(meta.title)} — 안전 리포트</title>
<style>body{font:14px/1.6 system-ui,'Pretendard',sans-serif;max-width:820px;margin:40px auto;color:#111}
h1{margin:0}.v{display:inline-block;padding:4px 12px;border-radius:99px;font-weight:700;color:#fff;background:${v === 'pass' ? '#0a8f5a' : v === 'warn' ? '#b26b00' : '#c62828'}}
table{border-collapse:collapse;width:100%;margin:16px 0}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}.bad{color:#c62828;font-weight:700}
small{color:#666}</style>
<h1>${esc(meta.title)}</h1><p>${esc(meta.venue ?? '')} · 드론 ${plan.droneCount}대 · ${plan.duration.toFixed(1)}초 · 생성 ${new Date().toLocaleString('ko-KR')}</p>
<p>판정: <span class="v">${v === 'pass' ? 'PASS' : v === 'warn' ? 'WARNING' : 'FAIL'}</span></p>
<table><tr><th>항목</th><th>값 (한계)</th></tr>
${row('최소 이격 거리', `${m.minSeparation.toFixed(2)} m (≥ ${L.minSeparation} m)`, m.minSeparation >= L.minSeparation)}
${row('최고 속도', `${m.peakSpeed.toFixed(2)} m/s (수평 ≤ ${L.maxSpeed}, 수직 ≤ ${L.maxVerticalSpeed})`, !counts.speed)}
${row('최고 가속도', `${m.peakAccel.toFixed(2)} m/s² (≤ ${L.maxAccel})`, !counts.accel)}
${row('최대 고도 한계', `${L.maxAltitude} m`, !counts.altitude)}
${row('배터리 여유(예비 제외)', `${m.batteryMarginPct.toFixed(1)} %`, m.batteryMarginPct >= 0)}
${row('총/최대 이동 거리', `${m.totalDistance.toFixed(0)} m / ${m.maxDistance.toFixed(0)} m`)}
${row('형상 재현 Chamfer', m.chamfer.map((c) => (Number.isFinite(c) ? c.toFixed(2) : '–')).join(', ') + ' m')}
</table>
<h3>위반 ${m.violations.length}건</h3>
<table><tr><th>시각(s)</th><th>종류</th><th>드론</th><th>값/한계</th></tr>
${m.violations.slice(0, 200).map((x) => `<tr><td>${x.t.toFixed(2)}</td><td>${x.kind}</td><td>${x.drones.map((d) => d + 1).join(', ')}</td><td>${x.value.toFixed(2)} / ${x.limit}</td></tr>`).join('')}
</table>
<small>검증 방식: 모든 구간은 동기화된 5차(min-jerk) 다항식이며, 이격은 구간별 해석적 최근접 거리로, 속도·가속도는 해석적 최댓값으로 검사했습니다.
본 리포트는 시뮬레이션 결과이며 비행 승인이 아닙니다. 실제 비행 전 드론원스톱(drone.onestop.go.kr) 비행·촬영 승인, 현장 안전계획을 반드시 확인하십시오.</small></html>`
}
