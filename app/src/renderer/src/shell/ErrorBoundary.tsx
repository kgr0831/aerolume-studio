import { Component, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

/** keeps one failing screen (e.g. no WebGL on this machine) from blanking the whole app */
export class ScreenBoundary extends Component<{ children: ReactNode; resetKey: string; onHome: () => void }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  componentDidUpdate(prev: { resetKey: string }): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render(): ReactNode {
    const e = this.state.error
    if (!e) return this.props.children
    const gl = /webgl|context|gpu/i.test(e.message)
    return (
      <div className="absolute inset-0 grid place-items-center p-10">
        <div className="max-w-[520px] rounded-lg border border-line bg-raised p-6">
          <div className="flex items-center gap-2 text-warn">
            <AlertTriangle size={18} />
            <span className="text-[15px] font-medium">{gl ? '이 PC에서 3D 화면을 그릴 수 없습니다' : '이 화면을 표시하지 못했습니다'}</span>
          </div>
          <p className="mt-2 text-[13px] leading-[20px] text-fg-muted">
            {gl
              ? 'GPU 가속(WebGL)을 사용할 수 없는 환경입니다. 그래픽 드라이버를 업데이트하거나 원격 데스크톱이 아닌 환경에서 실행하세요. 편대 설계·안전 검사·내보내기는 그대로 쓸 수 있습니다.'
              : '다른 화면은 계속 사용할 수 있습니다. 같은 문제가 반복되면 아래 오류 내용을 함께 알려 주세요.'}
          </p>
          <pre className="mt-3 max-h-24 overflow-auto rounded-sm bg-ink-950 p-2 text-[11px] text-fg-subtle whitespace-pre-wrap">{e.message}</pre>
          <button onClick={this.props.onHome} className="mt-4 h-8 px-3 rounded-md border border-line text-[13px] hover:bg-hover">
            홈으로
          </button>
        </div>
      </div>
    )
  }
}
