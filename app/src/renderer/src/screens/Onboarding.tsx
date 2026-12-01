import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, AlertTriangle, Cpu, Download, ScanLine, Building2, ShieldCheck, ArrowRight } from 'lucide-react'
import { cvCapabilities, preloadModels, type CvCapabilities } from '@renderer/core/cv'
import { Logo } from '@renderer/shell/Shell'
import { Badge, Button, Toggle, cx, ease, spring } from '@renderer/ui/kit'

/** A1 hardware check → A2 model download → done. Shown once (localStorage 'onboarded'). */
export function Onboarding({ onDone }: { onDone: () => void }): React.JSX.Element {
  const [step, setStep] = useState<1 | 2>(1)
  const [caps, setCaps] = useState<CvCapabilities | null>(null)
  const [prog, setProg] = useState<Record<string, number>>({})
  const [required, setRequired] = useState(true)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    cvCapabilities().then(setCaps).catch(() => setCaps({ webgpu: false, models: [] }))
  }, [])

  const models = (caps?.models ?? []).filter((m) => m.commercial && (!required || m.key === 'sam' || m.key === 'depth'))
  const download = async (): Promise<void> => {
    setBusy(true)
    for (const m of models) {
      if (m.cached) {
        setProg((p) => ({ ...p, [m.key]: 1 }))
        continue
      }
      try {
        await preloadModels([m.key], (e) => setProg((p) => ({ ...p, [m.key]: Math.max(0.02, e.progress) })))
        setProg((p) => ({ ...p, [m.key]: 1 }))
      } catch {
        setProg((p) => ({ ...p, [m.key]: -1 }))
      }
    }
    setBusy(false)
  }
  const allDone = models.length > 0 && models.every((m) => prog[m.key] === 1 || m.cached)
  const checks: Array<[string, boolean | null, string]> = [
    ['WebGPU', caps ? caps.webgpu : null, caps?.webgpu ? 'GPU 추론 사용' : 'WASM(CPU)로 대체'],
    ['GPU 어댑터', caps ? !!caps.adapter : null, caps?.adapter ?? '확인 불가'],
    ['CPU 코어', true, `${navigator.hardwareConcurrency}개`],
    ['오프라인 동작', true, '고전 CV 파이프라인 내장'],
    ['서울 명소 데이터', true, '7곳 내장 (OSM · SRTM)']
  ]

  return (
    <div className="h-full relative overflow-hidden ae-grain" style={{ background: 'var(--gradient-night-sky)' }}>
      <div className="drag absolute inset-x-0 top-0 h-10" />
      <Sky />
      <div className="absolute left-24 top-36 w-[520px]">
        <Logo size={56} />
        <div className="mt-6 font-brand text-[52px] leading-[56px] font-bold tracking-[-0.03em]">Aerolume</div>
        <p className="mt-3 text-[18px] text-fg-muted">이미지에서 하늘까지 — CV 기반 드론쇼 디자인·검증 스튜디오</p>
        <div className="mt-8 space-y-4">
          {[
            [ScanLine, '프런티어 CV', 'SAM 2.1 · Depth Anything V2를 이 PC의 GPU에서'],
            [ShieldCheck, '수학적으로 검증된 안전', '연속 시간 충돌·속도·가속도 해석 검사'],
            [Building2, '서울 명소 시뮬레이션', '노들섬 · 여의도 · 잠실 · 반포 · 남산 · 광화문 · DDP']
          ].map(([I, t, d], i) => {
            const Icon = I as typeof ScanLine
            return (
              <motion.div key={i} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.08, ...spring.gentle }} className="flex items-center gap-3">
                <span className="size-9 rounded-lg ae-glass grid place-items-center text-accent">
                  <Icon size={18} />
                </span>
                <span>
                  <span className="block text-[14px] font-semibold">{t as string}</span>
                  <span className="block text-[12px] text-fg-muted">{d as string}</span>
                </span>
              </motion.div>
            )
          })}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0, transition: { duration: 0.4, ease: ease.glide } }}
          exit={{ opacity: 0, x: -24, transition: { duration: 0.2, ease: ease.launch } }}
          className="absolute right-20 top-24 w-[560px] ae-glass bg-glass-strong rounded-2xl p-7"
        >
          <div className="text-[12px] text-fg-subtle">{step} / 2</div>
          {step === 1 ? (
            <>
              <h2 className="mt-1 text-[24px] font-semibold">하드웨어 확인</h2>
              <ul className="mt-5 space-y-1">
                {checks.map(([k, ok, d], i) => (
                  <motion.li key={k} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.12 }} className="flex items-center gap-3 h-[52px] px-3 rounded-lg bg-white/[0.02]">
                    {ok === null ? <span className="ae-skeleton size-5 rounded-full" /> : ok ? <CheckCircle2 size={20} className="text-safe" /> : <AlertTriangle size={20} className="text-warn" />}
                    <span className="flex-1 text-[14px]">{k}</span>
                    <span className="text-[12px] text-fg-muted truncate max-w-[260px]">{d}</span>
                  </motion.li>
                ))}
              </ul>
              <div className="mt-5 rounded-lg border border-line-subtle bg-raised p-3 flex items-center gap-3">
                <Cpu size={18} className="text-aurora" />
                <span className="flex-1 text-[13px]">성능 등급</span>
                {caps && <Badge tone={caps.webgpu ? 'safe' : 'warn'}>{caps.webgpu ? '상 — 실시간 GPU 추론' : '중 — CPU 추론'}</Badge>}
              </div>
              <div className="mt-6 flex justify-between">
                <Button variant="ghost" onClick={onDone}>
                  건너뛰기
                </Button>
                <Button variant="primary" iconRight={ArrowRight} disabled={!caps} onClick={() => setStep(2)}>
                  다음
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-1 text-[24px] font-semibold">AI 모델 준비</h2>
              <p className="mt-1 text-[13px] text-fg-muted">한 번만 내려받으면 오프라인에서도 동작합니다. 상업 이용 가능한 라이선스(Apache-2.0)만 기본 설치합니다.</p>
              <ul className="mt-5 space-y-2">
                {models.map((m) => {
                  const p = m.cached ? 1 : (prog[m.key] ?? 0)
                  return (
                    <li key={m.key} className="rounded-lg bg-raised border border-line-subtle px-3 py-2.5">
                      <div className="flex items-center gap-2 text-[13px]">
                        <span className="flex-1 font-medium">{m.id.split('/')[1]}</span>
                        <span className="ae-num text-[11px] text-fg-subtle">{m.sizeMB} MB</span>
                        {p === 1 ? <CheckCircle2 size={16} className="text-safe" /> : p < 0 ? <AlertTriangle size={16} className="text-danger" /> : null}
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-ink-600 overflow-hidden">
                        <motion.div className={cx('h-full', p === 1 ? 'bg-safe' : 'bg-[image:var(--gradient-aurora)]')} animate={{ width: `${Math.max(0, p) * 100}%` }} transition={{ duration: 0.2 }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
              <div className="mt-4">
                <Toggle label="필수 모델만 (SAM 2.1 · Depth V2 Small)" checked={required} onChange={setRequired} />
              </div>
              <div className="mt-6 flex justify-between">
                <Button variant="ghost" onClick={onDone}>
                  나중에 (고전 파이프라인으로 시작)
                </Button>
                {allDone ? (
                  <Button variant="primary" iconRight={ArrowRight} onClick={onDone}>
                    시작하기
                  </Button>
                ) : (
                  <Button variant="primary" icon={Download} loading={busy} onClick={download}>
                    모델 받기
                  </Button>
                )}
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

/** twinkling stars + a drone "constellation" (CSS only) */
function Sky(): React.JSX.Element {
  const stars = Array.from({ length: 90 }, (_, i) => ({ x: (i * 73.13) % 100, y: (i * 41.7) % 80, s: (i % 3) + 1, d: (i % 7) * 0.3 }))
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden>
      {stars.map((s, i) => (
        <motion.span key={i} className="absolute rounded-full bg-white" style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s }} initial={{ opacity: 0 }} animate={{ opacity: [0.2, 0.9, 0.2] }} transition={{ duration: 2.4 + s.d, repeat: Infinity, delay: s.d }} />
      ))}
      <div className="absolute bottom-0 inset-x-0 h-[18%]" style={{ background: 'var(--gradient-han-river)', opacity: 0.5 }} />
    </div>
  )
}
