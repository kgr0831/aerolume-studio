import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import {
  Home, ScanLine, Grid3x3, ListVideo, Building2, ShieldCheck, PackageCheck, Settings, Search, Cpu, CheckCircle2,
  AlertTriangle, XCircle, Info, Save, Sparkles, type LucideIcon
} from 'lucide-react'
import { useStudio, type Screen } from '@renderer/state/store'
import { verdict } from '@renderer/core/show'
import { Badge, Kbd, cx, ease, spring } from '@renderer/ui/kit'

const isMac = window.api?.platform === 'darwin'
const isWeb = (window.api?.platform as string) === 'web'

export const NAV: Array<{ id: Screen; label: string; icon: LucideIcon; key: string }> = [
  { id: 'home', label: '홈', icon: Home, key: '1' },
  { id: 'create', label: '스튜디오 · 생성', icon: ScanLine, key: '2' },
  { id: 'formation', label: '편대', icon: Grid3x3, key: '3' },
  { id: 'timeline', label: '타임라인', icon: ListVideo, key: '4' },
  { id: 'simulate', label: '서울 시뮬레이션', icon: Building2, key: '5' },
  { id: 'safety', label: '안전 · 분석', icon: ShieldCheck, key: '6' },
  { id: 'export', label: '내보내기', icon: PackageCheck, key: '7' }
]

/* ---------------- toasts ---------------- */
type ToastTone = 'success' | 'warn' | 'error' | 'info'
interface ToastItem { id: number; tone: ToastTone; title: string; body?: string }
const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }))
let tid = 0
export function toast(tone: ToastTone, title: string, body?: string): void {
  const id = ++tid
  useToasts.setState((s) => ({ items: [...s.items.slice(-3), { id, tone, title, body }] }))
  setTimeout(() => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), tone === 'error' ? 8000 : 4500)
}
const toastIcon: Record<ToastTone, LucideIcon> = { success: CheckCircle2, warn: AlertTriangle, error: XCircle, info: Info }
const toastColor: Record<ToastTone, string> = { success: 'text-safe', warn: 'text-warn', error: 'text-danger', info: 'text-info' }

function Toasts(): React.JSX.Element {
  const items = useToasts((s) => s.items)
  return (
    <div className="fixed bottom-10 right-4 z-[80] flex flex-col gap-2 w-[340px]" aria-live="polite">
      <AnimatePresence initial={false}>
        {items.map((t) => {
          const I = toastIcon[t.tone]
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, x: 40, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, transition: { duration: 0.16 } }}
              transition={spring.gentle}
              className="ae-glass rounded-xl px-3.5 py-3 flex gap-3 bg-glass-strong"
            >
              <I size={18} className={cx('mt-0.5 shrink-0', toastColor[t.tone])} />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">{t.title}</div>
                {t.body && <div className="text-[12px] text-fg-muted mt-0.5">{t.body}</div>}
              </div>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}

/** save with user-facing outcome; a team-server conflict means someone else saved first — never overwrite silently */
export function saveAndNotify(): Promise<void> {
  return useStudio
    .getState()
    .save()
    .then(() => toast('success', '프로젝트를 저장했습니다'))
    .catch((e: Error) => {
      const m = String(e?.message ?? e)
      const c = m.match(/CONFLICT:([^'"]*)/)
      if (c) toast('warn', '다른 팀원이 먼저 저장했습니다', `${c[1] || '팀원'}의 변경이 서버에 있습니다. 홈에서 최신본을 연 뒤 다시 적용하세요 (내 변경은 아직 이 창에 남아 있습니다).`)
      else toast('error', '저장 실패', m)
    })
}

/* ---------------- command palette ---------------- */
export const usePalette = create<{ open: boolean }>(() => ({ open: false }))
export interface Command { id: string; label: string; hint?: string; icon: LucideIcon; run: () => void }

function Palette({ commands }: { commands: Command[] }): React.JSX.Element {
  const open = usePalette((s) => s.open)
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const list = useMemo(() => commands.filter((c) => (c.label + (c.hint ?? '')).toLowerCase().includes(q.toLowerCase())), [commands, q])
  useEffect(() => {
    setI(0)
  }, [q, open])
  const close = (): void => (usePalette.setState({ open: false }), setQ(''))
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[70] flex justify-center pt-[14vh] bg-scrim backdrop-blur-[var(--blur-scrim)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div
            role="dialog"
            aria-label="명령 팔레트"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={spring.snappy}
            onClick={(e) => e.stopPropagation()}
            className="ae-glass bg-glass-strong rounded-xl w-[600px] h-fit max-h-[420px] overflow-hidden flex flex-col"
          >
            <div className="flex items-center gap-2 px-4 h-12 border-b border-line-subtle">
              <Search size={16} className="text-fg-subtle" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') (setI((x) => Math.min(list.length - 1, x + 1)), e.preventDefault())
                  if (e.key === 'ArrowUp') (setI((x) => Math.max(0, x - 1)), e.preventDefault())
                  if (e.key === 'Enter' && list[i]) (list[i].run(), close())
                  if (e.key === 'Escape') close()
                }}
                placeholder="명령, 화면, 명소 검색…"
                className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-fg-subtle"
              />
              <Kbd>ESC</Kbd>
            </div>
            <div className="overflow-y-auto p-1.5">
              {list.map((c, k) => (
                <button
                  key={c.id}
                  onMouseEnter={() => setI(k)}
                  onClick={() => (c.run(), close())}
                  className={cx('relative w-full flex items-center gap-3 h-10 px-3 rounded-md text-left text-[13px]', k === i ? 'text-fg' : 'text-fg-muted')}
                >
                  {k === i && <motion.span layoutId="pal-hl" transition={spring.snappy} className="absolute inset-0 rounded-md bg-hover" />}
                  <c.icon size={16} className="relative" />
                  <span className="relative flex-1">{c.label}</span>
                  {c.hint && <span className="relative text-[11px] text-fg-subtle">{c.hint}</span>}
                </button>
              ))}
              {!list.length && <div className="p-6 text-center text-fg-subtle text-[13px]">일치하는 명령이 없습니다</div>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/* ---------------- chrome ---------------- */
function TitleBar(): React.JSX.Element {
  const { name, dirty } = useStudio()
  return (
    <header className="drag relative z-[100] flex items-center h-[var(--layout-titlebar)] bg-app border-b border-line-subtle" style={{ paddingLeft: isMac ? 84 : 14, paddingRight: isMac || isWeb ? 14 : 150 }}>
      <div className="flex items-center gap-2">
        <Logo />
        <span className="font-brand font-semibold tracking-[-0.01em] text-[13px]">Aerolume</span>
        <span className="text-fg-subtle text-[13px]">/</span>
        <span className="text-[13px] text-fg-muted truncate max-w-[240px]">{name}</span>
        {dirty ? (
          <button className="no-drag ml-1 inline-flex items-center gap-1 text-[11px] text-fg-subtle hover:text-fg" onClick={() => saveAndNotify()}>
            <Save size={12} /> 저장 안 됨
          </button>
        ) : (
          <span className="ml-1 text-[11px] text-fg-subtle">저장됨</span>
        )}
      </div>
      <Stepper />
      <div className="ml-auto flex items-center gap-2 no-drag">
        <button onClick={() => usePalette.setState({ open: true })} className="flex items-center gap-1.5 h-7 px-2 rounded-md text-fg-subtle hover:text-fg hover:bg-hover text-[12px]" aria-label="명령 팔레트">
          <Search size={13} />
          <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
          <Kbd>K</Kbd>
        </button>
        <Badge tone="ai">
          <Sparkles size={11} /> Pro
        </Badge>
      </div>
    </header>
  )
}

const STEPS: Array<{ id: Screen; label: string }> = [
  { id: 'create', label: '생성' },
  { id: 'formation', label: '편대' },
  { id: 'timeline', label: '안무' },
  { id: 'simulate', label: '시뮬레이션' },
  { id: 'safety', label: '안전' },
  { id: 'export', label: '내보내기' }
]

/** non-linear project stepper; a step is enabled once its input exists, issues show as a dot */
function Stepper(): React.JSX.Element | null {
  const { screen, go, keyframes, plan, metrics } = useStudio()
  if (!STEPS.some((x) => x.id === screen)) return null
  const v = metrics ? verdict(metrics) : undefined
  const enabled = (id: Screen): boolean => (id === 'create' || id === 'simulate' ? true : id === 'export' ? !!plan : keyframes.length > 0)
  return (
    <nav aria-label="프로젝트 단계" className="no-drag absolute left-1/2 -translate-x-1/2 flex items-center gap-0.5 h-7 p-0.5 rounded-md bg-ink-950/60 border border-line-subtle">
      {STEPS.map((x, i) => {
        const active = x.id === screen
        const dot = x.id === 'safety' && v && v !== 'pass'
        return (
          <button
            key={x.id}
            disabled={!enabled(x.id)}
            onClick={() => go(x.id)}
            aria-current={active ? 'step' : undefined}
            className={cx('relative h-6 px-2.5 rounded-sm text-[12px] flex items-center gap-1.5 disabled:opacity-35', active ? 'text-fg' : 'text-fg-subtle hover:text-fg-muted')}
          >
            {active && <motion.span layoutId="stepper-pill" transition={spring.snappy} className="absolute inset-0 rounded-sm bg-active border border-line" />}
            <span className={cx('relative ae-num text-[10px] size-4 rounded-full grid place-items-center', active ? 'bg-accent text-fg-on-accent' : 'bg-white/5')}>{i + 1}</span>
            <span className="relative">{x.label}</span>
            {dot && <span className={cx('relative size-1.5 rounded-full', v === 'fail' ? 'bg-danger' : 'bg-warn')} />}
          </button>
        )
      })}
    </nav>
  )
}

export function Logo({ size = 18 }: { size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3fe3ff" />
          <stop offset="1" stopColor="#7d5cff" />
        </linearGradient>
      </defs>
      <path d="M12 2 L21 20 H3 Z" fill="none" stroke="url(#lg)" strokeWidth="2" strokeLinejoin="round" />
      {[[12, 9], [9, 15], [15, 15], [12, 15]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.4" fill="#8af0ff" />
      ))}
    </svg>
  )
}

function Rail(): React.JSX.Element {
  const { screen, go } = useStudio()
  const items = [...NAV, { id: 'settings' as Screen, label: '설정', icon: Settings, key: ',' }]
  return (
    <nav aria-label="주요 화면" className="w-[var(--layout-rail)] shrink-0 bg-app border-r border-line-subtle flex flex-col items-center py-2 gap-1">
      {items.map((n, k) => {
        const active = screen === n.id
        return (
          <div key={n.id} className={cx('relative', k === items.length - 1 && 'mt-auto')}>
            {active && <motion.span layoutId="rail-ind" transition={spring.snappy} className="absolute -left-2 top-2 bottom-2 w-[3px] rounded-r-full bg-accent shadow-glow" />}
            <button
              aria-label={n.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => go(n.id)}
              title={`${n.label}  (${isMac ? '⌘' : 'Ctrl'}+${n.key})`}
              className={cx('size-10 rounded-lg flex items-center justify-center transition-colors duration-[var(--duration-fast)]', active ? 'bg-accent-soft text-accent' : 'text-fg-subtle hover:text-fg hover:bg-hover')}
            >
              <n.icon size={19} strokeWidth={1.7} />
            </button>
          </div>
        )
      })}
    </nav>
  )
}

function StatusBar({ gpu }: { gpu?: string }): React.JSX.Element {
  const { droneCount, plan, metrics, planning, planMs, keyframes } = useStudio()
  const v = metrics ? verdict(metrics) : undefined
  return (
    <footer className="h-[var(--layout-statusbar)] shrink-0 flex items-center gap-4 px-3 bg-app border-t border-line-subtle text-[11px] text-fg-subtle">
      <span className="flex items-center gap-1.5">
        <Cpu size={12} /> {gpu ?? 'GPU 확인 중…'}
      </span>
      <span>드론 <span className="ae-num text-fg-muted">{droneCount}</span></span>
      <span>장면 <span className="ae-num text-fg-muted">{keyframes.length}</span></span>
      {plan && <span>길이 <span className="ae-num text-fg-muted">{plan.duration.toFixed(1)}s</span></span>}
      {planning ? (
        <span className="text-accent animate-breathe">경로 계획 중…</span>
      ) : (
        planMs !== undefined && <span>계획 <span className="ae-num">{planMs.toFixed(0)}ms</span></span>
      )}
      <span className="ml-auto">
        {v === 'pass' && <Badge tone="safe" dot>안전 검증 통과</Badge>}
        {v === 'warn' && <Badge tone="warn" dot>경고 {metrics!.violations.length}</Badge>}
        {v === 'fail' && <Badge tone="danger" dot pulse>위반 {metrics!.violations.length}</Badge>}
      </span>
    </footer>
  )
}

export function Shell({ children, commands, gpu }: { children: ReactNode; commands: Command[]; gpu?: string }): React.JSX.Element {
  const screen = useStudio((s) => s.screen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = isMac ? e.metaKey : e.ctrlKey
      if (!mod) return
      if (e.key.toLowerCase() === 'k') (e.preventDefault(), usePalette.setState({ open: !usePalette.getState().open }))
      if (e.key.toLowerCase() === 's') (e.preventDefault(), saveAndNotify())
      const nav = NAV.find((n) => n.key === e.key)
      if (nav) (e.preventDefault(), useStudio.getState().go(nav.id))
      if (e.key === ',') (e.preventDefault(), useStudio.getState().go('settings'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="h-full flex flex-col">
      <TitleBar />
      <div className="flex-1 flex min-h-0">
        <Rail />
        <main className="relative flex-1 min-w-0 bg-viewport">
          <AnimatePresence mode="wait">
            <motion.div
              key={screen}
              className="absolute inset-0"
              initial={{ opacity: 0, y: 8, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -4, filter: 'blur(2px)', transition: { duration: 0.14, ease: ease.standard } }}
              transition={{ duration: 0.32, ease: ease.glide }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <StatusBar gpu={gpu} />
      <Palette commands={commands} />
      <Toasts />
    </div>
  )
}
