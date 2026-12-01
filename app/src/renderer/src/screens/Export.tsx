import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Package, Table, FileText, FolderOpen, CheckCircle2, ShieldAlert } from 'lucide-react'
import { exportFlightPackage, safetyReportHtml, verdict, type ExportSite } from '@renderer/core/show'
import { listVenues, venueLocalToLatLon } from '@renderer/core/geo'
import { activeSites, siteYaw } from '@renderer/scene/sites'
import { useStudio } from '@renderer/state/store'
import { Badge, Button, Segmented, cx, spring } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

export function ExportScreen(): React.JSX.Element {
  const s = useStudio()
  const { plan, metrics } = s
  const [hz, setHz] = useState('10')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [ack, setAck] = useState(false)
  const [sites, setSites] = useState<ExportSite[]>([])
  useEffect(() => {
    listVenues().then((vs) => {
      const v = vs.find((x) => x.id === s.venueId)
      if (!v) return
      setSites(
        activeSites(v, s.siteIds).map((st) => {
          const g = venueLocalToLatLon(v, st.origin)
          return { id: st.id, name: st.nameKo, yaw: siteYaw(v, st), lat: g.lat, lon: g.lon, alt: g.alt }
        })
      )
    })
  }, [s.venueId, s.siteIds])
  if (!plan || !metrics)
    return (
      <div className="absolute inset-0 grid place-items-center text-fg-muted text-[13px]">
        먼저 경로를 계획하세요
        <Button className="mt-3" onClick={() => s.go('formation')}>
          편대로
        </Button>
      </div>
    )
  const v = verdict(metrics)
  const meta = { title: s.name, venue: s.venueId }
  const n = plan.droneCount
  const estMB = ((plan.duration * Number(hz) * n * 52 * Math.max(1, sites.length)) / 1e6 / 3).toFixed(1) // ≈52 B per CSV row, ~3× deflate

  const run = async (): Promise<void> => {
    setBusy(true)
    try {
      const blob = await exportFlightPackage(plan, metrics, meta, Number(hz), sites)
      const path = await window.api.saveFile({ defaultName: `${s.name.replace(/[\\/:*?"<>|]/g, '_')}.aerolume.zip`, filters: [{ name: 'Flight package', extensions: ['zip'] }], data: await blob.arrayBuffer() })
      if (path) {
        setDone(path)
        toast('success', '비행 패키지를 내보냈습니다', path)
      }
    } catch (e) {
      toast('error', '내보내기 실패', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const report = async (): Promise<void> => {
    const path = await window.api.saveFile({ defaultName: `${s.name}-안전리포트.html`, filters: [{ name: 'HTML', extensions: ['html'] }], data: safetyReportHtml(plan, metrics, meta) })
    if (path) toast('success', '안전 리포트를 저장했습니다', path)
  }

  return (
    <div className="absolute inset-0 flex">
      <div className="flex-1 overflow-y-auto px-10 py-8">
        <h1 className="text-[24px] leading-8 font-medium tracking-[-0.015em]">비행 패키지 내보내기</h1>
        <p className="text-[13px] text-fg-muted mt-1">
          {s.name} · 드론 {n}대 · {plan.duration.toFixed(1)}초
        </p>
        <div className="grid grid-cols-2 gap-4 mt-6 max-w-[820px]">
          <Target icon={Table} title="드론별 CSV (Skybrush 임포트 형식)" body="drones/Drone_0001.csv … · Time [msec], x, y, z [m] (ENU), RGB 0–255. Skybrush Studio for Blender의 CSV 임포트로 .skyc 생성" on />
          <Target icon={Package} title="show.json (무손실)" body="5차 다항식 구간 전체 · 한계값 · 지표. 자체 지상국·후처리 도구에서 읽는 원본 데이터" on />
          <Target icon={FileText} title="안전 리포트 (HTML/PDF 인쇄)" body="판정 · 지표 · 위반 목록 · 검증 방식 · 법적 고지" on />
          <Target icon={ShieldAlert} title=".skyc 직접 생성" body="조명 바이트코드 사양이 공개되지 않아 지원하지 않습니다. CSV를 Skybrush에서 가져오세요" />
        </div>
        <div className="mt-6 max-w-[820px] rounded-lg bg-raised border border-line-subtle p-4 text-[12px] text-fg-muted space-y-1.5">
          <div className="text-[13px] font-medium text-fg">좌표 &amp; 파일</div>
          <div>좌표계: 쇼 원점 기준 로컬 ENU (x 동, y 북, z 상) · 단위 m · 시간 ms</div>
          <div>지점별 원점 = 이륙장 중심, 좌표축은 실제 동·북·상(ENU)으로 회전 반영 · sites.json에 위경도·방위 기록</div>
          <ul className="space-y-0.5">
            {sites.map((x, i) => (
              <li key={x.id} className="ae-num text-[11px]">
                {String(i + 1).padStart(2, '0')} · {x.name} · {x.lat.toFixed(5)}, {x.lon.toFixed(5)} · 방위 {Math.round((((x.yaw * 180) / Math.PI) % 360 + 360) % 360)}°
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            샘플링
            <Segmented size="sm" value={hz} onChange={setHz} options={[{ value: '4', label: '4 Hz' }, { value: '10', label: '10 Hz' }, { value: '25', label: '25 Hz' }]} />
            <span className="ae-num">≈ {estMB} MB</span>
          </div>
        </div>
        {done && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring.gentle} className="mt-6 max-w-[820px] rounded-lg border border-safe/30 bg-safe-soft p-4 flex items-center gap-3">
            <CheckCircle2 className="text-safe" />
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-medium">내보내기 완료</div>
              <div className="text-[12px] text-fg-muted truncate ae-num">{done}</div>
            </div>
            <Button size="sm" icon={FolderOpen} onClick={() => window.api.reveal(done)}>
              폴더 열기
            </Button>
          </motion.div>
        )}
      </div>
      <aside className="w-[var(--layout-inspector)] shrink-0 bg-panel border-l border-line-subtle flex flex-col">
        <div className="p-4 border-b border-line-subtle">
          <div className="overline mb-2">검증 상태</div>
          {v === 'pass' ? <Badge tone="safe" dot>안전 검증 통과</Badge> : <Badge tone={v === 'warn' ? 'warn' : 'danger'} dot>{v === 'warn' ? '경고' : '위반'} {metrics.violations.length}건</Badge>}
        </div>
        <div className="p-4 space-y-2.5 text-[12px]">
          {[
            ['안전 검증 통과', v === 'pass'],
            ['배터리 여유 ≥ 0%', metrics.batteryMarginPct >= 0],
            ['프로젝트 저장됨', !s.dirty]
          ].map(([t, ok]) => (
            <div key={String(t)} className="flex items-center gap-2">
              <span className={cx('size-4 rounded-full grid place-items-center text-[10px]', ok ? 'bg-safe text-ink-950' : 'bg-warn text-ink-950')}>{ok ? '✓' : '!'}</span>
              <span className="text-fg-muted">{t}</span>
            </div>
          ))}
          <label className="flex items-start gap-2 pt-2 cursor-pointer">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 accent-[var(--color-accent-primary)]" />
            <span className="text-fg-muted">시뮬레이션 결과이며 비행 승인이 아님을 이해했습니다 (드론원스톱 승인 별도)</span>
          </label>
        </div>
        <div className="mt-auto p-4 space-y-2">
          <Button className="w-full" icon={FileText} onClick={report}>
            안전 리포트만 저장
          </Button>
          <Button className="w-full" size="lg" variant="primary" icon={Package} loading={busy} disabled={!ack} onClick={run}>
            {v === 'pass' ? '내보내기' : '확인 후 내보내기'}
          </Button>
        </div>
      </aside>
    </div>
  )
}

function Target({ icon: Icon, title, body, on }: { icon: typeof Package; title: string; body: string; on?: boolean }): React.JSX.Element {
  return (
    <motion.div whileHover={{ y: -2 }} transition={spring.gentle} className={cx('rounded-lg border p-4 h-[150px]', on ? 'border-accent/40 bg-accent-soft/40' : 'border-line-subtle bg-raised opacity-60')}>
      <div className="flex items-center gap-2">
        <Icon size={18} className={on ? 'text-accent' : 'text-fg-subtle'} />
        <span className="text-[14px] font-medium">{title}</span>
        {on && <CheckCircle2 size={15} className="ml-auto text-accent" />}
      </div>
      <p className="mt-2 text-[12px] text-fg-muted leading-[18px]">{body}</p>
    </motion.div>
  )
}
