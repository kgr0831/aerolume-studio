import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

/** springs from the design system (WIREFLOW §Motion) */
export const spring = {
  snappy: { type: 'spring', stiffness: 520, damping: 38, mass: 1 },
  gentle: { type: 'spring', stiffness: 260, damping: 30, mass: 1 },
  bouncy: { type: 'spring', stiffness: 420, damping: 20, mass: 1 },
  scrub: { type: 'spring', stiffness: 900, damping: 60, mass: 0.6 }
} as const
export const ease = { glide: [0.05, 0.7, 0.1, 1], launch: [0.3, 0, 0.8, 0.15], lume: [0.16, 1, 0.3, 1], standard: [0.2, 0, 0, 1], drift: [0.65, 0, 0.35, 1] } as const

const cx = (...c: Array<string | false | undefined | null>): string => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'secondary' | 'ghost' | 'ai' | 'danger'
type Size = 'sm' | 'md' | 'lg'

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  iconRight: IconR,
  loading,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: LucideIcon; iconRight?: LucideIcon; loading?: boolean }): React.JSX.Element {
  const h = size === 'sm' ? 'h-7 px-2.5 text-[12px] gap-1.5' : size === 'lg' ? 'h-10 px-4 text-[14px] gap-2' : 'h-8 px-3 text-[13px] gap-1.5'
  const v: Record<Variant, string> = {
    primary:
      'bg-accent text-fg-on-accent hover:bg-accent-hover active:bg-accent-pressed shadow-[var(--shadow-button-primary)] hover:shadow-glow font-semibold',
    secondary: 'bg-raised text-fg border border-line hover:bg-hover hover:border-line-strong',
    ghost: 'text-fg-muted hover:text-fg hover:bg-hover',
    ai: 'text-white font-semibold bg-[image:var(--gradient-aurora-diagonal)] hover:shadow-glow-ai',
    danger: 'bg-danger-soft text-danger border border-[rgb(255_93_115/0.3)] hover:bg-[rgb(255_93_115/0.2)]'
  }
  return (
    <motion.button
      whileTap={{ scale: 0.97 }}
      transition={spring.snappy}
      className={cx(
        'relative inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap overflow-hidden transition-[background,box-shadow,color,border] duration-[var(--duration-fast)] disabled:opacity-40 disabled:pointer-events-none no-drag',
        h,
        v[variant],
        className
      )}
      {...(rest as object)}
    >
      {(variant === 'primary' || variant === 'ai') && <span className="pointer-events-none absolute inset-0 bg-[image:var(--gradient-button-sheen)] opacity-60" />}
      {loading ? <span className="size-3.5 rounded-full border-2 border-current border-t-transparent animate-spin-slow" /> : Icon && <Icon size={size === 'lg' ? 18 : 15} strokeWidth={1.75} />}
      {children && <span className="relative">{children}</span>}
      {IconR && <IconR size={15} strokeWidth={1.75} />}
    </motion.button>
  )
}

export function IconButton({
  icon: Icon,
  label,
  active,
  size = 'md',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean; size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  const s = size === 'sm' ? 'size-7' : size === 'lg' ? 'size-10' : 'size-8'
  return (
    <Tooltip label={label}>
      <motion.button
        aria-label={label}
        aria-pressed={active}
        whileTap={{ scale: 0.92 }}
        transition={spring.snappy}
        className={cx(
          'inline-flex items-center justify-center rounded-md transition-colors duration-[var(--duration-fast)] no-drag',
          s,
          active ? 'bg-accent-soft text-accent' : 'text-fg-muted hover:text-fg hover:bg-hover',
          className
        )}
        {...(rest as object)}
      >
        <Icon size={size === 'lg' ? 20 : 16} strokeWidth={1.75} />
      </motion.button>
    </Tooltip>
  )
}

export function Tooltip({ label, children, side = 'top' }: { label: ReactNode; children: ReactNode; side?: 'top' | 'right' | 'bottom' }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const timer = useRef<number>(0)
  const pos = side === 'right' ? 'left-full top-1/2 -translate-y-1/2 ml-2' : side === 'bottom' ? 'top-full left-1/2 -translate-x-1/2 mt-2' : 'bottom-full left-1/2 -translate-x-1/2 mb-2'
  return (
    <span
      className="relative inline-flex"
      onPointerEnter={() => (timer.current = window.setTimeout(() => setOpen(true), 450))}
      onPointerLeave={() => (clearTimeout(timer.current), setOpen(false))}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <motion.span
          role="tooltip"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.14, ease: ease.lume }}
          className={cx('pointer-events-none absolute z-[90] whitespace-nowrap rounded-sm bg-overlay border border-line px-2 py-1 text-[11px] text-fg shadow-e2', pos)}
        >
          {label}
        </motion.span>
      )}
    </span>
  )
}

/** segmented control with a sliding active pill (layoutId) */
export function Segmented<T extends string>({ value, onChange, options, size = 'md' }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: ReactNode; icon?: LucideIcon }>; size?: 'sm' | 'md' }): React.JSX.Element {
  const id = useId()
  return (
    <div role="radiogroup" className={cx('inline-flex rounded-md bg-ink-950/60 border border-line-subtle p-0.5 no-drag', size === 'sm' ? 'h-7' : 'h-8')}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx('relative flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-sm text-[12px] font-medium whitespace-nowrap transition-colors', o.value === value ? 'text-fg' : 'text-fg-subtle hover:text-fg-muted')}
        >
          {o.value === value && <motion.span layoutId={id} transition={spring.snappy} className="absolute inset-0 rounded-sm bg-active border border-line shadow-e1" />}
          {o.icon && <o.icon size={14} className="relative" />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** slider with gradient fill and a value bubble while dragging */
export function Slider({ label, value, min, max, step = 1, unit = '', onChange, format }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; format?: (v: number) => string }): React.JSX.Element {
  const [drag, setDrag] = useState(false)
  const pct = ((value - min) / (max - min)) * 100
  const text = format ? format(value) : `${value}${unit}`
  return (
    <label className="block no-drag">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12px] text-fg-muted">{label}</span>
        <span className="ae-num text-[12px] text-fg">{text}</span>
      </div>
      <div className="relative h-5 flex items-center">
        <div className="absolute inset-x-0 h-1 rounded-full bg-ink-600" />
        <div className="absolute left-0 h-1 rounded-full bg-[image:var(--gradient-aurora)]" style={{ width: `${pct}%` }} />
        <motion.div className="absolute size-3.5 -ml-[7px] rounded-full bg-white shadow-glow pointer-events-none" style={{ left: `${pct}%` }} animate={{ scale: drag ? 1.25 : 1 }} transition={spring.snappy} />
        {drag && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="absolute -top-7 -translate-x-1/2 rounded-xs bg-overlay border border-line px-1.5 py-0.5 ae-num text-[11px] pointer-events-none" style={{ left: `${pct}%` }}>
            {text}
          </motion.div>
        )}
        <input
          type="range"
          aria-label={label}
          className="absolute inset-0 w-full opacity-0 cursor-pointer"
          min={min}
          max={max}
          step={step}
          value={value}
          onPointerDown={() => setDrag(true)}
          onPointerUp={() => setDrag(false)}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </div>
    </label>
  )
}

export function NumberField({ label, value, onChange, unit, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; unit?: string; min?: number; max?: number; step?: number }): React.JSX.Element {
  return (
    <label className="flex items-center justify-between gap-3 no-drag">
      <span className="text-[12px] text-fg-muted">{label}</span>
      <span className="flex items-center h-7 rounded-sm bg-ink-950/60 border border-line focus-within:border-accent focus-within:shadow-focus transition-shadow">
        <input
          type="number"
          className="w-16 bg-transparent px-2 ae-num text-[12px] text-right outline-none"
          value={Number.isFinite(value) ? value : ''}
          min={min}
          max={max}
          step={step}
          onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
        />
        {unit && <span className="pr-2 text-[11px] text-fg-subtle">{unit}</span>}
      </span>
    </label>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }): React.JSX.Element {
  return (
    <label className="flex items-center justify-between gap-3 cursor-pointer no-drag">
      <span className="text-[12px] text-fg-muted">{label}</span>
      <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cx('relative w-8 h-[18px] rounded-full transition-colors duration-[var(--duration-base)]', checked ? 'bg-accent shadow-glow' : 'bg-ink-600')}>
        <motion.span initial={false} animate={{ x: checked ? 14 : 0 }} transition={spring.snappy} className="absolute top-[2px] left-[2px] size-[14px] rounded-full bg-white" />
      </button>
    </label>
  )
}

export function Section({ title, children, action, defaultOpen = true }: { title: string; children: ReactNode; action?: ReactNode; defaultOpen?: boolean }): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="border-b border-line-subtle">
      <header className="flex items-center justify-between h-10 px-4">
        <button className="overline hover:text-fg-muted transition-colors" onClick={() => setOpen(!open)} aria-expanded={open}>
          {title}
        </button>
        {action}
      </header>
      <motion.div initial={false} animate={{ height: open ? 'auto' : 0, opacity: open ? 1 : 0 }} transition={{ duration: 0.28, ease: ease.standard }} className="overflow-hidden">
        <div className="px-4 pb-4 space-y-3">{children}</div>
      </motion.div>
    </section>
  )
}

type Tone = 'safe' | 'warn' | 'danger' | 'info' | 'ai' | 'neutral'
const toneCls: Record<Tone, string> = {
  safe: 'bg-safe-soft text-safe',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  ai: 'bg-aurora-soft text-aurora',
  neutral: 'bg-hover text-fg-muted'
}
export function Badge({ tone = 'neutral', children, dot, pulse }: { tone?: Tone; children: ReactNode; dot?: boolean; pulse?: boolean }): React.JSX.Element {
  return (
    <span className={cx('inline-flex items-center gap-1.5 h-5 px-2 rounded-full text-[11px] font-semibold whitespace-nowrap', toneCls[tone])}>
      {dot && <span className={cx('size-1.5 rounded-full bg-current', pulse && 'animate-breathe')} />}
      {children}
    </span>
  )
}

/** number ticker: animates to the new value with the "lume" ease */
export function Ticker({ value, digits = 0, className }: { value: number; digits?: number; className?: string }): React.JSX.Element {
  const mv = useMotionValue(value)
  const text = useTransform(mv, (v) => (Number.isFinite(v) ? v.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–'))
  useEffect(() => {
    if (!Number.isFinite(value)) return void mv.set(value)
    const c = animate(mv, value, { duration: 0.4, ease: ease.lume })
    return () => c.stop()
  }, [value, mv])
  return <motion.span className={cx('ae-num', className)}>{text}</motion.span>
}

export function MetricCard({ label, value, unit, digits = 1, tone = 'neutral', hint, spark }: { label: string; value: number; unit?: string; digits?: number; tone?: Tone; hint?: ReactNode; spark?: number[] }): React.JSX.Element {
  const color = tone === 'safe' ? 'var(--color-status-safe)' : tone === 'warn' ? 'var(--color-status-warn)' : tone === 'danger' ? 'var(--color-status-danger)' : 'var(--color-accent-primary)'
  return (
    <motion.div layout className="relative rounded-lg bg-raised border border-line-subtle p-3.5 shadow-e1 overflow-hidden">
      <div className="text-[12px] text-fg-muted flex items-center justify-between">
        {label}
        {tone !== 'neutral' && <span className="size-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />}
      </div>
      <div className="mt-1 flex items-baseline gap-1">
        <Ticker value={value} digits={digits} className="text-[20px] leading-6 font-semibold text-fg" />
        {unit && <span className="text-[12px] text-fg-subtle">{unit}</span>}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-fg-subtle">{hint}</div>}
      {spark && spark.length > 1 && <Sparkline data={spark} color={color} />}
    </motion.div>
  )
}

export function Sparkline({ data, color }: { data: number[]; color: string }): React.JSX.Element {
  const max = Math.max(...data), min = Math.min(...data)
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${28 - ((v - min) / (max - min || 1)) * 24}`).join(' ')
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-2 w-full h-7" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function Panel({ children, className }: { children: ReactNode; className?: string }): React.JSX.Element {
  return <div className={cx('ae-glass rounded-xl', className)}>{children}</div>
}

export function Kbd({ children }: { children: ReactNode }): React.JSX.Element {
  return <kbd className="inline-flex items-center h-5 min-w-5 px-1 rounded-xs border border-line bg-raised ae-num text-[10px] text-fg-muted">{children}</kbd>
}

export { cx }
