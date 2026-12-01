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
  reveal: (path: string) => ipcRenderer.invoke('shell:reveal', path)
}

export type AerolumeApi = typeof api

contextBridge.exposeInMainWorld('api', api)
