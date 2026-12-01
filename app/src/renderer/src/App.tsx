import { useEffect, useMemo, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { Building2, FilePlus2, Save, MapPin, ShieldCheck, Package, History, FileDown, FileUp, Users } from 'lucide-react'
import { NAV, Shell, saveAndNotify, toast, type Command } from './shell/Shell'
import { useStudio } from './state/store'
import { loadSeoulDemo } from './state/demo'
import { cvCapabilities } from './core/cv'
import { listVenues } from './core/geo'
import { Home } from './screens/Home'
import { Create } from './screens/Create'
import { FormationScreen } from './screens/Formation'
import { Timeline } from './screens/Timeline'
import { Simulate } from './screens/Simulate'
import { Safety } from './screens/Safety'
import { ExportScreen } from './screens/Export'
import { Settings } from './screens/Settings'
import { Onboarding } from './screens/Onboarding'
import { HistoryModal, useHistoryModal } from './screens/History'
import { ScreenBoundary } from './shell/ErrorBoundary'

export default function App(): React.JSX.Element {
  const screen = useStudio((s) => s.screen)
  const [onboarded, setOnboarded] = useState(() => !!localStorage.getItem('onboarded'))
  const [gpu, setGpu] = useState<string>()
  const [venues, setVenues] = useState<Array<{ id: string; nameKo: string }>>([])
  const reduce = !!localStorage.getItem('reduce-motion')

  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduce)
    cvCapabilities()
      .then((c) => setGpu(c.webgpu ? `WebGPU · ${c.adapter ?? 'GPU'}` : 'WASM (CPU)'))
      .catch(() => setGpu('고전 파이프라인'))
    listVenues().then(setVenues)
  }, [reduce])

  const commands = useMemo<Command[]>(() => {
    const s = useStudio.getState()
    return [
      ...NAV.map((n) => ({ id: `go-${n.id}`, label: `${n.label}로 이동`, hint: `Ctrl+${n.key}`, icon: n.icon, run: () => s.go(n.id) })),
      { id: 'new', label: '새 프로젝트', icon: FilePlus2, run: () => s.newProject() },
      { id: 'demo', label: '서울 드론쇼 데모 불러오기', hint: '노들섬 · 300대', icon: Building2, run: () => loadSeoulDemo().then(() => useStudio.setState({ screen: 'simulate', playing: true })) },
      { id: 'save', label: '프로젝트 저장', hint: 'Ctrl+S', icon: Save, run: () => void saveAndNotify() },
      { id: 'check', label: '안전 검사 실행', icon: ShieldCheck, run: () => s.rebuild().then(() => s.go('safety')) },
      { id: 'export', label: '비행 패키지 내보내기', icon: Package, run: () => s.go('export') },
      { id: 'history', label: '버전 기록 보기', icon: History, run: () => useHistoryModal.setState({ open: true }) },
      { id: 'share', label: '프로젝트 파일 공유 (.aerolume 내보내기)', icon: FileDown, run: () => s.exportProject().then((p) => p && toast('success', '프로젝트 파일을 저장했습니다', p)) },
      { id: 'import', label: '프로젝트 가져오기 (.aerolume)', icon: FileUp, run: () => s.importProject().then((ok) => ok && toast('success', '프로젝트를 가져왔습니다')).catch((e) => toast('error', '가져오기 실패', String(e.message ?? e))) },
      { id: 'team', label: '팀 워크스페이스 설정', icon: Users, run: () => s.go('settings') },
      ...venues.map((v) => ({ id: `venue-${v.id}`, label: `장소: ${v.nameKo}`, icon: MapPin, run: () => (s.set({ venueId: v.id }), s.go('simulate')) })),
      { id: 'sim', label: '서울 시뮬레이션 열기', icon: Building2, run: () => s.go('simulate') }
    ]
  }, [venues])

  const body = (() => {
    switch (screen) {
      case 'home':
        return <Home />
      case 'create':
        return <Create />
      case 'formation':
        return <FormationScreen />
      case 'timeline':
        return <Timeline />
      case 'simulate':
        return <Simulate />
      case 'safety':
        return <Safety />
      case 'export':
        return <ExportScreen />
      case 'settings':
        return <Settings />
    }
  })()

  return (
    <MotionConfig reducedMotion={reduce ? 'always' : 'user'}>
      {onboarded ? (
        <Shell commands={commands} gpu={gpu}>
          <ScreenBoundary resetKey={screen} onHome={() => useStudio.getState().go('home')}>
            {body}
          </ScreenBoundary>
          <HistoryModal />
        </Shell>
      ) : (
        <Onboarding onDone={() => (localStorage.setItem('onboarded', '1'), setOnboarded(true))} />
      )}
    </MotionConfig>
  )
}
