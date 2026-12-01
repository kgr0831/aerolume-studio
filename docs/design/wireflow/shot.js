const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const [url, out, w, h, zoom] = process.argv.slice(2);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: +w, height: +h, show: false, webPreferences: { offscreen: true } });
  win.webContents.on('console-message', (e, lvl, msg) => { if (lvl >= 2) console.log('console:', msg); });
  await win.loadURL(url);
  if (zoom) win.webContents.setZoomFactor(+zoom);
  await new Promise(r => setTimeout(r, 3500));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(out, img.toPNG());
  app.quit();
});
