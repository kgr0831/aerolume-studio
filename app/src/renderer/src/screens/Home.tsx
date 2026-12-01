import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { Plus, Clock, Building2, Trash2, FileUp } from 'lucide-react'
import type { Venue } from '@shared/types'
import { listVenues } from '@renderer/core/geo'
import { buildFormation, TEMPLATES, templateTarget, type TemplateId } from '@renderer/core/show'
import { useStudio, type ProjectSummary } from '@renderer/state/store'
import { loadSeoulDemo, targetThumb } from '@renderer/state/demo'
import { FormationPreview } from '@renderer/scene/FormationPreview'
import { Button, cx, ease, spring } from '@renderer/ui/kit'
import { toast } from '@renderer/shell/Shell'

function HeroShow(): React.JSX.Element {
  const ids: TemplateId[] = ['heart', 'taegeuk', 'star', 'circle']
  const [k, setK] = useState(0)
  const forms = useMemo(() => ids.map((id) => buildFormation(templateTarget(id), 220, 'fill', { box: { width: 80, height: 60, depth: 10 }, baseAltitude: -30 })), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => setK((x) => (x + 1) % forms.length), 3600)
    return () => clearInterval(t)
  }, [forms.length])
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [0, 0, 105], fov: 40 }}>
      <color attach="background" args={['#0a0a0a']} />
      <FormationPreview formation={forms[k]} intensity={2.6} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.8} luminanceThreshold={0.6} mipmapBlur radius={0.55} />
      </EffectComposer>
    </Canvas>
  )
}

export function Home(): React.JSX.Element {
  const { newProject, load, addKeyframe, go } = useStudio()
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [ws, setWs] = useState<{ dir: string; shared: boolean }>()
  const [venues, setVenues] = useState<Venue[]>([])
  useEffect(() => void listVenues().then(setVenues), [])
  useEffect(() => void window.api.workspace.get().then(setWs), [])
  const refresh = (): void => void window.api.projects.list().then((p) => setProjects((p as ProjectSummary[]).sort((a, b) => b.updatedAt - a.updatedAt)))
  useEffect(refresh, [])

  const demo = async (): Promise<void> => {
    await loadSeoulDemo()
    useStudio.setState({ screen: 'simulate', playing: true, speed: 1 })
    toast('info', '서울 드론쇼 데모', '노들섬 한강 바지선 2곳, 300대, 4장면')
  }

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="flex gap-6 px-10 py-7">
        <div className="flex-1 min-w-0">
          {/* hero: says what the tool does, shows its real output (a planned formation) */}
          <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: ease.glide }} className="relative h-[260px] rounded-lg overflow-hidden border border-line-subtle bg-ink-950">
            <div className="absolute inset-y-0 right-0 w-[52%]">
              <HeroShow />
            </div>
            <div className="relative p-8 w-[540px]">
              <h1 className="text-[30px] leading-[36px] font-medium tracking-[-0.02em]">드론쇼 설계·안전 검증 스튜디오</h1>
              <p className="mt-3 text-[14px] leading-[22px] text-fg-muted">
                이미지·영상·텍스트를 드론 편대로 바꾸고, 충돌·속도·가속도·배터리를 검사한 뒤 서울 명소 7곳의 3D 야경 위에서 재생합니다. 결과는 Skybrush에서 읽는 드론별 CSV로 내보냅니다.
              </p>
              <div className="mt-6 flex gap-2">
                <Button size="lg" variant="primary" icon={Building2} onClick={demo}>
                  노들섬 데모 열기
                </Button>
                <Button size="lg" icon={Plus} onClick={() => newProject()}>
                  새 프로젝트 만들기
                </Button>
              </div>
            </div>
          </motion.section>

          {/* recent */}
          <div className="mt-8 flex items-center justify-between">
            <h2 className="text-[18px] font-medium">최근 프로젝트</h2>
            <div className="flex items-center gap-2">
              <span className="text-[12px] text-fg-subtle">{ws?.shared ? '팀 공유 워크스페이스' : '개인 워크스페이스'}</span>
              <Button size="sm" variant="ghost" icon={FileUp} onClick={() => useStudio.getState().importProject().catch((e) => toast('error', '가져오기 실패', String(e.message ?? e)))}>
                가져오기
              </Button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-6">
            {projects === null &&
              [0, 1, 2].map((i) => (
                <div key={i} className="rounded-lg border border-line-subtle bg-raised p-3">
                  <div className="ae-skeleton h-[150px]" />
                  <div className="ae-skeleton h-4 mt-3 w-2/3" />
                  <div className="ae-skeleton h-3 mt-2 w-1/3" />
                </div>
              ))}
            {projects?.map((p, i) => (
              <motion.button
                key={p.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 8) * 0.024, duration: 0.28, ease: ease.glide }}
                whileHover={{ y: -2 }}
                onClick={() => load(p.id)}
                className="group text-left rounded-lg border border-line-subtle bg-raised hover:border-line-strong p-3 transition-colors"
              >
                <div className="h-[150px] rounded-md bg-[#111111] overflow-hidden grid place-items-center">{p.thumbnail ? <img src={p.thumbnail} alt="" className="h-full transition-transform duration-300 group-hover:scale-[1.03]" /> : <span className="text-[11px] text-fg-subtle">미리보기 없음</span>}</div>
                <div className="mt-3 flex items-center gap-2">
                  <span className="flex-1 text-[14px] font-medium truncate">{p.name}</span>
                  <span
                    role="button"
                    aria-label="삭제"
                    onClick={(e) => (e.stopPropagation(), window.api.projects.remove(p.id).then(refresh))}
                    className="opacity-0 group-hover:opacity-100 text-fg-subtle hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </span>
                </div>
                <div className="mt-1 text-[12px] text-fg-subtle flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <Clock size={11} /> {new Date(p.updatedAt).toLocaleDateString('ko-KR')}
                  </span>
                  <span>{p.droneCount}대</span>
                  {p.updatedBy && <span>· {p.updatedBy}</span>}
                  <span>{p.venueId}</span>
                </div>
              </motion.button>
            ))}
            {projects?.length === 0 && (
              <div className="col-span-3 rounded-lg border border-dashed border-line-strong p-8 text-center text-[13px] text-fg-muted">
                저장된 프로젝트가 없습니다
              </div>
            )}
          </div>

          {/* templates */}
          <h2 className="mt-8 text-[18px] font-medium">템플릿으로 시작</h2>
          <div className="mt-3 grid grid-cols-6 gap-3">
            {TEMPLATES.map((t, i) => {
              const target = templateTarget(t.id)
              return (
                <motion.button
                  key={t.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.024, ...spring.gentle }}
                  whileHover={{ y: -2 }}
                  onClick={() => {
                    newProject(`${t.nameKo} 쇼`)
                    addKeyframe({ name: t.nameKo, target, thumb: targetThumb(target) })
                    go('formation')
                  }}
                  className="rounded-lg border border-line-subtle bg-raised hover:border-line-strong p-2 text-left"
                >
                  <img src={targetThumb(target, 120)} alt="" className="w-full rounded-md" />
                  <div className="mt-2 text-[12px] font-medium">{t.nameKo}</div>
                </motion.button>
              )
            })}
          </div>
        </div>

        {/* side column */}
        <aside className="w-[296px] shrink-0 space-y-4">
          <div className="rounded-lg border border-line-subtle bg-raised p-4">
            <div className="text-[13px] font-medium">장소</div>
            <ul className="mt-2 divide-y divide-line-subtle">
              {venues.map((v) => (
                <li key={v.id}>
                  <button onClick={() => (useStudio.getState().set({ venueId: v.id }), go('simulate'))} className="w-full flex items-center justify-between py-2 text-left text-[13px] hover:text-accent transition-colors">
                    <span>{v.nameKo}</span>
                    <span className="ae-num text-[11px] text-fg-subtle">이륙 지점 {v.showSites?.length ?? 1}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border border-line-subtle bg-raised p-4">
            <div className="text-[13px] font-medium">작업 공간</div>
            <p className="mt-2 text-[12px] leading-[18px] text-fg-muted">{ws?.shared ? '팀 공유 폴더 또는 팀 서버에 저장합니다. 저장할 때마다 이전 버전이 남습니다.' : '이 PC에만 저장합니다. 팀과 쓰려면 공유 폴더나 팀 서버를 연결하세요.'}</p>
            <Button className="mt-3" size="sm" onClick={() => go('settings')}>
              작업 공간 설정
            </Button>
          </div>
        </aside>
      </div>
      <div className={cx('h-4')} />
    </div>
  )
}
