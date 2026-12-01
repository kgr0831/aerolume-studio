// Browser (web demo) implementation of the desktop bridge (src/preload/index.ts).
// Same surface, so every screen runs unchanged on the web: projects in localStorage, saves become downloads.
import type { AerolumeApi } from '../../../preload/index'

const KEY = 'aerolume:projects'
type Stored = Record<string, { id: string; updatedAt: number } & Record<string, unknown>>
const all = (): Stored => JSON.parse(localStorage.getItem(KEY) ?? '{}')
const put = (s: Stored): void => localStorage.setItem(KEY, JSON.stringify(s))

function download(name: string, data: ArrayBuffer | string): string {
  const url = URL.createObjectURL(new Blob([data]))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return `다운로드: ${name}`
}

function pick(exts: string[]): Promise<{ name: string; data: ArrayBuffer } | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: exts.map((e) => '.' + e).join(',') })
    input.onchange = async () => {
      const f = input.files?.[0]
      resolve(f ? { name: f.name, data: await f.arrayBuffer() } : null)
    }
    input.click()
  })
}

export const webApi: AerolumeApi = {
  platform: 'web' as NodeJS.Platform,
  appInfo: async () => ({ platform: 'web', version: '2.0.1-web', gpu: { webgpu: 'gpu' in navigator ? 'enabled' : 'unavailable' }, userData: 'browser localStorage' }),
  projects: {
    list: async () => Object.values(all()),
    load: async (id: string) => {
      const p = all()[id]
      if (!p) throw new Error('project not found')
      return p
    },
    save: async (project: unknown) => {
      const p = project as Stored[string]
      put({ ...all(), [p.id]: p })
      return true
    },
    remove: async (id: string) => {
      const s = all()
      delete s[id]
      put(s)
    },
    history: async () => [],
    version: async () => {
      throw new Error('웹 데모에서는 버전 기록을 지원하지 않습니다')
    }
  },
  workspace: {
    get: async () => ({ dir: '브라우저 저장소 (이 기기 전용)', shared: false, user: 'web' }),
    choose: async () => null,
    connect: async () => {
      throw new Error('팀 서버 연결은 데스크톱 앱에서 사용하세요')
    },
    reset: async () => undefined
  },
  saveFile: async (opts) => download(opts.defaultName, opts.data),
  openFile: async (opts) => pick(opts.filters?.flatMap((f) => f.extensions) ?? []),
  reveal: async () => undefined,
  // native GPU inference exists only in the desktop app; the CV core falls back to WebGPU / WASM / classic
  cvNative: {
    info: async () => ({ available: false, reason: '웹 데모에서는 네이티브 GPU 추론을 지원하지 않습니다' }),
    ensure: async () => {
      throw new Error('네이티브 GPU 추론은 데스크톱 앱에서 사용하세요')
    },
    run: async () => {
      throw new Error('네이티브 GPU 추론은 데스크톱 앱에서 사용하세요')
    },
    onProgress: () => () => undefined
  }
} as unknown as AerolumeApi
