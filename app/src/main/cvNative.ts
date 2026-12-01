// IPC for native CV inference (see ./cv/native.ts). Imported for its side effect by src/main/index.ts.
// The renderer only names registry model keys; URLs and hashes never come from the renderer.
import { app, ipcMain } from 'electron'
import { join } from 'path'
import { createNativeCv, type Feed, type NativeCv } from './cv/native'

let cv: NativeCv | null = null
const get = (): NativeCv =>
  (cv ??= createNativeCv({ modelDir: join(app.getPath('userData'), 'models') }))

ipcMain.handle('cv-native:info', () => get().info())
ipcMain.handle('cv-native:ensure', (e, key: string) =>
  get().ensure(key, (p) => {
    if (!e.sender.isDestroyed()) e.sender.send('cv-native:progress', key, p)
  })
)
ipcMain.handle('cv-native:run', (_e, key: string, feeds: Record<string, Feed>) =>
  get().run(key, feeds)
)
