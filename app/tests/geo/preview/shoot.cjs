/* eslint-disable @typescript-eslint/no-require-imports -- plain CommonJS electron script */
// electron tests/geo/preview/shoot.cjs <outDir> venue:vp [venue:vp ...]   (preview server must be running)
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')
const [outDir, ...shots] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('-') && !a.endsWith('shoot.cjs') && a !== '.')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
if (process.env.SCALE) app.commandLine.appendSwitch('force-device-scale-factor', process.env.SCALE)
app.commandLine.appendSwitch('force_high_performance_gpu') // laptops: measure on the discrete GPU
app.setPath('userData', path.join(require('os').tmpdir(), 'aerolume-venue-shoot'))
app.whenReady().then(async () => {
  for (const s of shots) {
    const [venue, vp, extra] = s.split(':') // venue:viewpoint[:extra query, e.g. cam=x,y,z&look=x,y,z&quality=low]
    const w = new BrowserWindow({
      width: 1280,
      height: 720,
      show: process.env.PERF === '1',
      opacity: 0,
      skipTaskbar: true,
      focusable: false,
      webPreferences: { backgroundThrottling: false }
    })
    const ready = new Promise((res) => {
      w.webContents.on('console-message', (e) => {
        const m = e.message ?? ''
        if (m.includes('VENUE_READY')) res()
        else if (m.includes('PERF')) console.log(`[${s}]`, m)
        else if (/error|warn/i.test(m)) console.log(`[${s}]`, m.slice(0, 400))
      })
      setTimeout(res, 30000)
    })
    await w.loadURL(`http://localhost:5199/?venue=${venue}&vp=${vp}${extra ? '&' + extra : ''}`)
    await ready
    await new Promise((r) => setTimeout(r, 4500))
    const img = await w.webContents.capturePage()
    fs.writeFileSync(path.join(outDir, `${venue}-${vp}.png`), img.toPNG())
    console.log('shot', s)
    w.destroy()
  }
  app.quit()
})
