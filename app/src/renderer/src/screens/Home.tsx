import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { Plus, Sparkles, MapPin, Clock, Users, Zap, Building2, Trash2, FileUp } from 'lucide-react'
import { buildFormation, TEMPLATES, templateTarget, type TemplateId } from '@renderer/core/show'
import { useStudio, type ProjectSummary } from '@renderer/state/store'
import { loadSeoulDemo, targetThumb } from '@renderer/state/demo'
import { FormationPreview } from '@renderer/scene/FormationPreview'
import { Badge, Button, cx, ease, spring } from '@renderer/ui/kit'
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
    <Canvas dpr={[1, 2]} camera={{ position: [0, 0, 105], fov: 40 }} gl={{ alpha: true }}>
      <FormationPreview formation={forms[k]} intensity={2.6} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={1.6} luminanceThreshold={0.5} mipmapBlur radius={0.8} />
      </EffectComposer>
    </Canvas>
  )
}

export function Home(): React.JSX.Element {
  const { newProject, load, addKeyframe, go } = useStudio()
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [ws, setWs] = useState<{ dir: string; shared: boolean }>()
  useEffect(() => void window.api.workspace.get().then(setWs), [])
  const refresh = (): void => void window.api.projects.list().then((p) => setProjects((p as ProjectSummary[]).sort((a, b) => b.updatedAt - a.updatedAt)))
  useEffect(refresh, [])

  const demo = async (): Promise<void> => {
    await loadSeoulDemo()
    useStudio.setState({ screen: 'simulate', playing: true, speed: 1 })
    toast('info', '서울 드론쇼 데모', '노들섬 위 300대 · 4장면 — 관람객 시점을 바꿔 보세요')
  }

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="flex gap-6 px-10 py-7">
        <div className="flex-1 min-w-0">
          {/* hero */}
          <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: ease.glide }} className="relative h-[260px] rounded-2xl overflow-hidden border border-line-subtle ae-grain" style={{ background: 'var(--gradient-night-sky)' }}>
            <div className="absolute inset-y-0 right-0 w-[56%] animate-breathe">
              <HeroShow />
            </div>
            <div className="absolute bottom-0 inset-x-0 h-16" style={{ background: 'var(--gradient-han-river)', opacity: 0.35, maskImage: 'linear-gradient(transparent, black)' }} />
            <div className="relative p-9 w-[520px]">
              <Badge tone="ai">
                <Sparkles size={11} /> CV 기반 드론쇼 스튜디오
              </Badge>
              <h1 className="mt-3 text-[32px] leading-10 font-bold tracking-[-0.02em]">
                이미지 한 장이
                <br />
                한강 위의 빛이 되기까지
              </h1>
              <p className="mt-2 text-[14px] text-fg-muted">SAM 2.1 · Depth Anything V2로 형상을 읽고, 무충돌 경로를 계획해 서울 명소에서 미리 봅니다.</p>
              <div className="mt-5 flex gap-2">
                <Button size="lg" variant="ai" icon={Building2} onClick={demo}>
                  서울 드론쇼 데모
                </Button>
                <Button size="lg" icon={Plus} onClick={() => newProject()}>
                  새 프로젝트
                </Button>
              </div>
            </div>
            <div className="absolute right-4 bottom-4 ae-glass rounded-full px-3 h-7 flex items-center gap-1.5 text-[11px] text-fg-muted">
              <MapPin size={12} className="text-accent" /> 노들섬 · 37.5176°N 126.9583°E
            </div>
          </motion.section>

          {/* recent */}
          <div className="mt-8 flex items-center justify-between">
            <h2 className="text-[18px] font-semibold">최근 프로젝트</h2>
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
                <div className="h-[150px] rounded-md bg-[#060a18] overflow-hidden grid place-items-center">{p.thumbnail ? <img src={p.thumbnail} alt="" className="h-full transition-transform duration-300 group-hover:scale-105" /> : <Sparkles className="text-fg-subtle" />}</div>
                <div className="mt-3 flex items-center gap-2">
                  <span className="flex-1 text-[14px] font-semibold truncate">{p.name}</span>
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
                첫 프로젝트를 만들어 보세요 — 또는 위의 서울 데모로 30초 만에 체험
              </div>
            )}
          </div>

          {/* templates */}
          <h2 className="mt-8 text-[18px] font-semibold">템플릿으로 시작</h2>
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
          <div className="rounded-xl border border-line-subtle bg-raised p-4">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold">Aerolume Pro</span>
              <Badge tone="ai">팀 플랜</Badge>
            </div>
            <div className="mt-3 space-y-2.5 text-[12px]">
              {[
                ['로컬 GPU 추론', 'WebGPU', 1],
                ['드론 수 상한', '1,500대', 0.6],
                ['서울 명소', '7곳', 1]
              ].map(([k, v, f]) => (
                <div key={String(k)}>
                  <div className="flex justify-between text-fg-muted">
                    <span>{k}</span>
                    <span className="ae-num">{v}</span>
                  </div>
                  <div className="mt-1 h-1 rounded-full bg-ink-600 overflow-hidden">
                    <motion.div className="h-full bg-[image:var(--gradient-aurora)]" initial={{ width: 0 }} animate={{ width: `${Number(f) * 100}%` }} transition={{ duration: 0.6, ease: ease.lume }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-line-subtle bg-raised p-4">
            <div className="text-[13px] font-semibold flex items-center gap-1.5">
              <Zap size={14} className="text-accent" /> 새로운 기능
            </div>
            <ul className="mt-3 space-y-3 text-[12px] text-fg-muted">
              <li><b className="text-fg">SAM 2.1 클릭 분할</b> — 원하는 부분만 클릭해 편대로</li>
              <li><b className="text-fg">입체 편대</b> — 단안 깊이로 2D 사진을 3D 볼륨으로</li>
              <li><b className="text-fg">CAPT 무충돌 배정</b> — 간격 √2·d 이상이면 충돌 원천 차단</li>
              <li><b className="text-fg">3DGS 장소</b> — 사진으로 복원한 스플랫을 장면에 배치</li>
            </ul>
          </div>
          <div className="rounded-xl border border-line-subtle bg-raised p-4">
            <div className="text-[13px] font-semibold flex items-center gap-1.5">
              <Users size={14} /> 팀
            </div>
            <p className="mt-2 text-[12px] text-fg-muted">{ws?.shared ? '팀 공유 폴더에서 프로젝트 목록·버전 기록을 함께 씁니다.' : '지금은 개인 워크스페이스입니다. 공유 폴더(OneDrive·NAS 등)를 지정하면 팀이 함께 씁니다.'}</p>
            <Button className="mt-3" size="sm" onClick={() => go('settings')}>
              팀 워크스페이스 설정
            </Button>
          </div>
        </aside>
      </div>
      <div className={cx('h-4')} />
    </div>
  )
}
