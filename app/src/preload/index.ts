import { contextBridge, ipcRenderer } from 'electron'

const api = {
  platform: process.platform,
  appInfo: () => ipcRenderer.invoke('app:info'),
  projects: {
    list: () => ipcRenderer.invoke('project:list'),
    load: (id: string) => ipcRenderer.invoke('project:load', id),
    save: (project: unknown) => ipcRenderer.invoke('project:save', project),
    remove: (id: string) => ipcRenderer.invoke('project:delete', id),
    history: (id: string) =>
      ipcRenderer.invoke('project:history', id) as Promise<Array<{ version: string; updatedAt: number; updatedBy?: string; droneCount: number; scenes: number }>>,
    version: (id: string, version: string) => ipcRenderer.invoke('project:version', id, version)
  },
  workspace: {
    get: () => ipcRenderer.invoke('workspace:get') as Promise<{ dir: string; shared: boolean; user: string; role?: string; kind?: 'local' | 'folder' | 'server' }>,
    connect: (url: string, token: string) => ipcRenderer.invoke('workspace:connect', url, token) as Promise<{ name: string; role: string }>,
    choose: () => ipcRenderer.invoke('workspace:choose') as Promise<string | null>,
    reset: () => ipcRenderer.invoke('workspace:reset') as Promise<void>
  },
  saveFile: (opts: { defaultName: string; filters?: Array<{ name: string; extensions: string[] }>; data: ArrayBuffer | string }) =>
    ipcRenderer.invoke('file:save', opts) as Promise<string | null>,
  openFile: (opts: { filters?: Array<{ name: string; extensions: string[] }> }) =>
    ipcRenderer.invoke('file:open', opts) as Promise<{ name: string; data: ArrayBuffer } | null>,
  reveal: (path: string) => ipcRenderer.invoke('shell:reveal', path),
  /** native GPU inference for the CV core (main-process ONNX Runtime: DirectML / CoreML / WebGPU / CPU) */
  cvNative: {
    info: () =>
      ipcRenderer.invoke('cv-native:info') as Promise<{
        available: boolean
        backend?: string
        version?: string
        reason?: string
        cached?: string[]
      }>,
    ensure: (key: string) => ipcRenderer.invoke('cv-native:ensure', key) as Promise<void>,
    run: (key: string, feeds: Record<string, { data: Float32Array; dims: number[] }>) =>
      ipcRenderer.invoke('cv-native:run', key, feeds) as Promise<
        Record<string, { data: Float32Array; dims: number[] }>
      >,
    onProgress: (cb: (key: string, progress: number) => void) => {
      const h = (_e: unknown, key: string, progress: number): void => cb(key, progress)
      ipcRenderer.on('cv-native:progress', h)
      return (): void => void ipcRenderer.removeListener('cv-native:progress', h)
    }
  }
}

export type AerolumeApi = typeof api

contextBridge.exposeInMainWorld('api', api)
