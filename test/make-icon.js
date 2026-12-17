// Generates build/icon.png (512x512) using Electron itself:  npx electron test/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, useContentSize: true, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,' + encodeURIComponent(`<meta charset="utf-8"><body style="margin:0;overflow:hidden;background:transparent"><div style="width:512px;height:512px;border-radius:112px;background:linear-gradient(135deg,#4f46e5,#7c3aed);display:grid;place-items:center;font-size:290px">💰</div></body>`));
  await new Promise((r) => setTimeout(r, 400));
  const img = (await win.webContents.capturePage()).resize({ width: 512, height: 512 }); fs.writeFileSync(path.join(__dirname, "..", "build", "icon.png"), img.toPNG());
  app.quit();
});
