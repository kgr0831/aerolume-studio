import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { History as HistoryIcon, RotateCcw, X } from 'lucide-react'
import { create } from 'zustand'
import { useStudio } from '@renderer/state/store'
import { Button, spring } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

export const useHistoryModal = create<{ open: boolean }>(() => ({ open: false }))
type Version = Awaited<ReturnType<typeof window.api.projects.history>>[number]

/** version history of the current project (kept on every save, last 20) with one-click restore */
export function HistoryModal(): React.JSX.Element {
  const open = useHistoryModal((s) => s.open)
  const { id, name, restoreVersion } = useStudio()
  const [list, setList] = useState<Version[] | null>(null)
  useEffect(() => {
    if (open) window.api.projects.history(id).then(setList)
  }, [open, id])
  const close = (): void => useHistoryModal.setState({ open: false })
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center bg-scrim backdrop-blur-[6px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div role="dialog" aria-modal aria-label="버전 기록" onClick={(e) => e.stopPropagation()} initial={{ scale: 0.96, y: 8, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.98, opacity: 0 }} transition={spring.gentle} className="ae-glass bg-glass-strong rounded-2xl w-[560px] max-h-[70vh] flex flex-col p-6">
            <div className="flex items-center gap-2">
              <HistoryIcon size={18} className="text-accent" />
              <span className="text-[18px] font-semibold flex-1">버전 기록 · {name}</span>
              <button aria-label="닫기" onClick={close} className="text-fg-subtle hover:text-fg">
                <X size={18} />
              </button>
            </div>
            <p className="mt-1 text-[12px] text-fg-muted">저장할 때마다 직전 버전이 보관됩니다 (최근 20개). 팀 워크스페이스에서는 누가 저장했는지 함께 표시됩니다.</p>
            <ul className="mt-4 overflow-y-auto space-y-1.5">
              {list?.map((v) => (
                <li key={v.version} className="flex items-center gap-3 rounded-lg bg-raised border border-line-subtle px-3 py-2.5">
                  <span className="flex-1">
                    <span className="block text-[13px] ae-num">{new Date(v.updatedAt).toLocaleString('ko-KR')}</span>
                    <span className="block text-[11px] text-fg-subtle">{v.updatedBy ?? '알 수 없음'} · 드론 {v.droneCount}대 · 장면 {v.scenes}</span>
                  </span>
                  <Button size="sm" icon={RotateCcw} onClick={() => restoreVersion(v.version).then(() => (close(), toast('success', '이전 버전을 복원했습니다', '저장하면 현재 버전으로 확정됩니다')))}>
                    복원
                  </Button>
                </li>
              ))}
              {list?.length === 0 && <li className="py-8 text-center text-[13px] text-fg-subtle">아직 이전 버전이 없습니다 — 저장하면 기록이 쌓입니다</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
