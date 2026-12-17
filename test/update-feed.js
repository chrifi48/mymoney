'use strict';
// Local end-to-end check of the REAL electron-updater against a fake "GitHub" on 127.0.0.1 (nothing leaves the computer).
//   npx electron test/update-feed.js <folder with latest.yml + MyMoney-Setup-x.y.z.exe>
// The folder must offer a version NEWER than package.json. Prints the steps; exits 0 only if the download passes the sha512 check.
const { app } = require('electron'); const http = require('http'); const fs = require('fs'); const path = require('path');
const dir = process.argv[2]; if (!dir) { console.error('usage: electron test/update-feed.js <feed folder>'); process.exit(2); }
app.setPath('userData', path.join(require('os').tmpdir(), 'mymoney-update-test'));
app.whenReady().then(() => {
  const srv = http.createServer((q, r) => { const f = path.join(dir, path.basename(decodeURIComponent(q.url.split('?')[0]))); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Length', fs.statSync(f).size); fs.createReadStream(f).pipe(r); });
  srv.listen(0, '127.0.0.1', async () => {
    const { autoUpdater } = require('electron-updater'); autoUpdater.forceDevUpdateConfig = true; autoUpdater.currentVersion = require('../package.json').version; autoUpdater.autoInstallOnAppQuit = false; autoUpdater.logger = null;
    const cfgFile = path.join(require('os').tmpdir(), 'mymoney-dev-app-update.yml'); fs.writeFileSync(cfgFile, 'provider: generic\nurl: http://127.0.0.1\nupdaterCacheDirName: mymoney-updater-test\n'); autoUpdater.updateConfigPath = cfgFile;
    autoUpdater.setFeedURL({ provider: 'generic', url: `http://127.0.0.1:${srv.address().port}` });
    const t = setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 240000); let last = -1;
    autoUpdater.on('checking-for-update', () => console.log('checking... (running version ' + autoUpdater.currentVersion + ')'));
    autoUpdater.on('update-available', (i) => console.log('update available: ' + i.version));
    autoUpdater.on('download-progress', (p) => { const n = Math.floor(p.percent / 25); if (n !== last) { last = n; console.log('downloading ' + Math.round(p.percent) + '%'); } });
    autoUpdater.on('update-not-available', () => { console.log('NO UPDATE FOUND'); process.exit(1); });
    autoUpdater.on('error', (e) => { console.log('ERROR: ' + e.message); process.exit(1); });
    autoUpdater.on('update-downloaded', (i) => { console.log('downloaded and sha512 verified: ' + i.version); console.log('UPDATE FEED OK'); clearTimeout(t); process.exit(0); });
    autoUpdater.checkForUpdates().catch((e) => { console.log('ERROR: ' + e.message); process.exit(1); });
  });
});
