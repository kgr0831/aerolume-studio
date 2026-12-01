import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Cpu, Download, CheckCircle2, Gauge, User, Info, MonitorCog } from 'lucide-react'
import { cvCapabilities, preloadModels, type CvCapabilities } from '@renderer/core/cv'
import { useStudio } from '@renderer/state/store'
import { DEFAULT_LIMITS } from '@renderer/core/show'
import { Badge, Button, NumberField, Toggle, cx, ease } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

const SECTIONS = [
  { id: 'hw', label: '하드웨어 & GPU', icon: Cpu },
  { id: 'models', label: 'AI 모델', icon: Download },
  { id: 'limits', label: '기본 비행 한계', icon: Gauge },
  { id: 'display', label: '표시 & 접근성', icon: MonitorCog },
  { id: 'account', label: '계정 & 팀', icon: User },
  { id: 'about', label: '정보 & 라이선스', icon: Info }
] as const

export function useCaps(): CvCapabilities | null {
  const [caps, setCaps] = useState<CvCapabilities | null>(null)
  useEffect(() => {
    cvCapabilities().then(setCaps).catch(() => setCaps({ webgpu: false, models: [] }))
  }, [])
  return caps
}

export function Settings(): React.JSX.Element {
  const [sec, setSec] = useState<(typeof SECTIONS)[number]['id']>('hw')
  const caps = useCaps()
  const [info, setInfo] = useState<{ platform: string; version: string; gpu: Record<string, string>; userData: string }>()
  const [dl, setDl] = useState<Record<string, number>>({})
  const [reduce, setReduce] = useState(document.documentElement.classList.contains('reduce-motion'))
  const s = useStudio()
  useEffect(() => {
    window.api.appInfo().then(setInfo)
  }, [])

  const download = async (key: string): Promise<void> => {
    setDl((d) => ({ ...d, [key]: 0.01 }))
    try {
      await preloadModels([key], (p) => setDl((d) => ({ ...d, [key]: p.progress })))
      setDl((d) => ({ ...d, [key]: 1 }))
      toast('success', '모델 준비 완료', key)
    } catch (e) {
      setDl((d) => ({ ...d, [key]: -1 }))
      toast('error', '모델 다운로드 실패', e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="absolute inset-0 flex">
      <nav className="w-[240px] shrink-0 bg-panel border-r border-line-subtle p-3 space-y-1">
        {SECTIONS.map((x) => (
          <button key={x.id} onClick={() => setSec(x.id)} className={cx('relative w-full flex items-center gap-2.5 h-9 px-3 rounded-md text-[13px]', sec === x.id ? 'text-fg' : 'text-fg-muted hover:bg-hover')}>
            {sec === x.id && <motion.span layoutId="set-nav" className="absolute inset-0 rounded-md bg-active" />}
            <x.icon size={15} className="relative" />
            <span className="relative">{x.label}</span>
          </button>
        ))}
      </nav>
      <motion.div key={sec} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.28, ease: ease.glide }} className="flex-1 overflow-y-auto px-10 py-8 max-w-[760px] space-y-4">
        <h1 className="text-[24px] font-semibold">{SECTIONS.find((x) => x.id === sec)!.label}</h1>
        {sec === 'hw' && (
          <>
            <Card>
              <Row k="WebGPU" v={caps ? caps.webgpu ? <Badge tone="safe" dot>사용 가능</Badge> : <Badge tone="warn">미지원 — WASM 사용</Badge> : '확인 중…'} />
              <Row k="GPU 어댑터" v={caps?.adapter ?? '—'} />
              <Row k="CPU 코어" v={`${navigator.hardwareConcurrency}`} />
              <Row k="플랫폼" v={info ? `${info.platform} · v${info.version}` : '—'} />
            </Card>
            <Card>
              <div className="text-[13px] font-semibold mb-2">Chromium GPU 기능</div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[12px]">
                {info &&
                  Object.entries(info.gpu).map(([k, v]) => (
                    <div key={k} className="flex justify-between">
                      <span className="text-fg-subtle">{k}</span>
                      <span className={cx('ae-num', String(v).startsWith('enabled') ? 'text-safe' : 'text-fg-muted')}>{String(v)}</span>
                    </div>
                  ))}
              </div>
            </Card>
          </>
        )}
        {sec === 'models' && (
          <Card>
            <p className="text-[12px] text-fg-muted mb-3">모든 추론은 이 PC에서 실행됩니다. 모델은 처음 한 번만 내려받아 캐시합니다. 모델이 없어도 고전 파이프라인으로 동작합니다.</p>
            {caps?.models.map((m) => {
              const p = dl[m.key]
              return (
                <div key={m.key} className="flex items-center gap-3 py-3 border-t border-line-subtle">
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium flex items-center gap-2">
                      {m.id.split('/')[1]}
                      <Badge tone={m.commercial ? 'safe' : 'warn'}>{m.license}</Badge>
                    </div>
                    <div className="text-[11px] text-fg-subtle">{m.task} · {m.sizeMB} MB {m.note ? `· ${m.note}` : ''}</div>
                    {p !== undefined && p > 0 && p < 1 && (
                      <div className="mt-1.5 h-1 rounded-full bg-ink-600 overflow-hidden">
                        <motion.div className="h-full bg-[image:var(--gradient-aurora)]" animate={{ width: `${p * 100}%` }} />
                      </div>
                    )}
                  </div>
                  {m.cached || p === 1 ? (
                    <CheckCircle2 size={18} className="text-safe" />
                  ) : (
                    <Button size="sm" icon={Download} disabled={!m.commercial || (p !== undefined && p > 0 && p < 1)} onClick={() => download(m.key)}>
                      {m.commercial ? '받기' : '비상업 전용'}
                    </Button>
                  )}
                </div>
              )
            })}
          </Card>
        )}
        {sec === 'limits' && (
          <Card>
            <p className="text-[12px] text-fg-muted mb-3">현재 프로젝트에 적용됩니다. 기체 제조사 사양과 현장 기상에 맞춰 조정하세요.</p>
            <div className="space-y-2.5 max-w-[360px]">
              <NumberField label="수평 최고 속도" unit="m/s" step={0.5} value={s.limits.maxSpeed} onChange={(maxSpeed) => s.set({ limits: { ...s.limits, maxSpeed } })} />
              <NumberField label="수직 최고 속도" unit="m/s" step={0.5} value={s.limits.maxVerticalSpeed} onChange={(maxVerticalSpeed) => s.set({ limits: { ...s.limits, maxVerticalSpeed } })} />
              <NumberField label="최고 가속도" unit="m/s²" step={0.5} value={s.limits.maxAccel} onChange={(maxAccel) => s.set({ limits: { ...s.limits, maxAccel } })} />
              <NumberField label="최소 이격" unit="m" step={0.1} value={s.limits.minSeparation} onChange={(minSeparation) => s.set({ limits: { ...s.limits, minSeparation } })} />
              <NumberField label="최고 고도" unit="m" step={5} value={s.limits.maxAltitude} onChange={(maxAltitude) => s.set({ limits: { ...s.limits, maxAltitude } })} />
              <Button size="sm" variant="ghost" onClick={() => s.set({ limits: DEFAULT_LIMITS })}>기본값으로</Button>
            </div>
          </Card>
        )}
        {sec === 'display' && (
          <Card>
            <Toggle
              label="모션 줄이기 (전환·스캔·조립 애니메이션 최소화)"
              checked={reduce}
              onChange={(v) => {
                setReduce(v)
                document.documentElement.classList.toggle('reduce-motion', v)
                localStorage.setItem('reduce-motion', v ? '1' : '')
              }}
            />
          </Card>
        )}
        {sec === 'account' && <TeamWorkspace />}
        {sec === 'about' && (
          <Card>
            <Row k="제품" v={`Aerolume Studio ${info?.version ?? ''}`} />
            <Row k="CV 모델" v="SAM 2.1 (Apache-2.0) · Depth Anything V2 Small (Apache-2.0)" />
            <Row k="지도 데이터" v="© OpenStreetMap contributors (ODbL) · SRTM 지형" />
            <Row k="3D 렌더링" v="three.js · React Three Fiber · Spark (3DGS)" />
            <p className="text-[12px] text-fg-subtle mt-2">시뮬레이션 결과는 비행 승인이 아닙니다. 실제 비행은 드론원스톱(drone.onestop.go.kr) 승인과 현장 안전계획을 따르십시오.</p>
          </Card>
        )}
      </motion.div>
    </div>
  )
}

function TeamWorkspace(): React.JSX.Element {
  const [ws, setWs] = useState<{ dir: string; shared: boolean; user: string; role?: string; kind?: string }>()
  const [url, setUrl] = useState('http://')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = (): void => void window.api.workspace.get().then(setWs)
  const connect = async (): Promise<void> => {
    setBusy(true)
    try {
      const me = await window.api.workspace.connect(url, token)
      toast('success', '팀 서버에 연결했습니다', `${me.name} · ${me.role}`)
      setToken('')
      refresh()
    } catch (e) {
      toast('error', '연결 실패', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(refresh, [])
  const web = (window.api.platform as string) === 'web'
  return (
    <>
      <Card>
        <Row k="워크스페이스" v={ws?.kind === 'server' ? <Badge tone="safe" dot>팀 서버</Badge> : ws?.shared ? <Badge tone="info" dot>팀 공유 폴더</Badge> : <Badge>개인 (이 PC)</Badge>} />
        <Row k="저장 위치" v={<span className="ae-num text-[11px] break-all">{ws?.dir}</span>} />
        <Row k="사용자" v={`${ws?.user ?? ''}${ws?.role ? ` · ${ws.role}` : ''}`} />
        <Row k="플랜" v={<Badge tone="ai">Pro · 팀</Badge>} />
        {!web && (
          <div className="flex gap-2 pt-2">
            <Button size="sm" variant="primary" onClick={() => window.api.workspace.choose().then((d) => (d && toast('success', '팀 워크스페이스로 전환했습니다', d), refresh()))}>
              팀 공유 폴더 선택…
            </Button>
            {ws?.shared && (
              <Button size="sm" variant="ghost" onClick={() => window.api.workspace.reset().then(refresh)}>
                개인 워크스페이스로
              </Button>
            )}
          </div>
        )}
      </Card>
      {!web && (
        <Card>
          <div className="text-[13px] font-semibold">팀 서버 연결 (SaaS)</div>
          <p className="text-[12px] text-fg-muted">사내 또는 클라우드에 띄운 Aerolume 팀 서버(server/aerolume-server.mjs)에 연결하면 계정·역할 권한(viewer/editor/admin), 서버 버전 기록, 동시 저장 충돌 감지를 사용합니다.</p>
          <label className="block text-[12px] text-fg-muted">
            서버 주소
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://aerolume.example.com" className="mt-1 w-full h-8 px-2.5 rounded-md bg-ink-950/60 border border-line text-[13px] outline-none focus:border-accent ae-num" />
          </label>
          <label className="block text-[12px] text-fg-muted">
            API 토큰
            <input value={token} onChange={(e) => setToken(e.target.value)} type="password" placeholder="aer_…" className="mt-1 w-full h-8 px-2.5 rounded-md bg-ink-950/60 border border-line text-[13px] outline-none focus:border-accent ae-num" />
          </label>
          <Button size="sm" variant="primary" loading={busy} disabled={!token || url.length < 10} onClick={connect}>
            연결
          </Button>
        </Card>
      )}
      <Card>
        <div className="text-[13px] font-semibold">팀 협업 방식</div>
        <ul className="text-[12px] text-fg-muted space-y-1.5 list-disc pl-4">
          <li>OneDrive · Dropbox · Google Drive · 사내 NAS의 같은 폴더를 팀원 모두 워크스페이스로 지정하면 프로젝트 목록을 함께 씁니다.</li>
          <li>저장할 때마다 직전 버전이 보관되고(최근 20개), 저장한 사람이 기록됩니다 — 명령 팔레트 › 버전 기록.</li>
          <li>외부 협력사·관제에는 .aerolume 프로젝트 파일 또는 비행 패키지(.zip)와 안전 리포트로 전달합니다.</li>
          <li>계정·권한이 필요하면 팀 서버를 띄워 연결하세요: 뷰어는 열람만, 에디터는 저장, 관리자는 삭제까지 가능하며 다른 사람이 먼저 저장하면 덮어쓰지 않고 알려 줍니다.</li>
        </ul>
      </Card>
    </>
  )
}

const Card = ({ children }: { children: React.ReactNode }): React.JSX.Element => <div className="rounded-xl border border-line-subtle bg-raised p-5 space-y-2">{children}</div>
const Row = ({ k, v }: { k: string; v: React.ReactNode }): React.JSX.Element => (
  <div className="flex items-center justify-between gap-4 text-[13px] py-1">
    <span className="text-fg-muted">{k}</span>
    <span className="text-right">{v}</span>
  </div>
)
