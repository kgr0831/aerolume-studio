// Must be the first import of main.tsx: provides window.api when running outside Electron (web demo).
import { webApi } from './webShim'

const web = !('api' in window) || !window.api
if (web) {
  // sandboxed hosts may block storage; fall back to an in-memory Storage so the demo still runs (nothing persists)
  try {
    localStorage.setItem('__probe', '1')
    localStorage.removeItem('__probe')
  } catch {
    const mem = new Map<string, string>()
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, String(v)),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
      key: (i: number) => [...mem.keys()][i] ?? null,
      get length() {
        return mem.size
      }
    }
    Object.defineProperty(window, 'localStorage', { value: storage, configurable: true })
  }
  // the web demo opens straight on Home; model downloads are a desktop-app step
  localStorage.setItem('onboarded', '1')
  Object.assign(window, { api: webApi })
}
