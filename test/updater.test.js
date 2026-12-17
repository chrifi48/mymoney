'use strict';
// Updater state machine with a fake electron-updater (no network, no Electron).
const assert = require('assert');
const { EventEmitter } = require('events');
const U = require('../src/main/updater');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mk(over) {
  const au = new EventEmitter(); au.calls = 0; au.quit = null;
  au.checkForUpdates = async () => { au.calls++; if (au.fail) throw au.fail; if (au.script) au.script(au); };
  au.quitAndInstall = (a, b) => { au.quit = [a, b]; };
  const cfg = { auto: true, lastChecked: 0 }, log = { backup: [], ready: [], notify: 0 };
  const env = Object.assign({ autoUpdater: au, version: '1.5.0', supported: true, reason: '', now: () => 1234, get: () => cfg, set: (p) => Object.assign(cfg, p),
    onReady: (v) => log.ready.push(v), backup: (v) => log.backup.push(v), notify: () => log.notify++, T: 0.001 }, over || {});
  return { au, cfg, log, u: U.create(env) };
}
(async () => {
  // constants
  eq(U.NET_HOSTS, ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
  eq(U.CHECK_AFTER_LOGIN, 30000); eq(U.CHECK_EVERY, 6 * 3600 * 1000);

  // safe defaults on the real updater object
  let m = mk();
  ok(m.au.autoDownload === true && m.au.autoInstallOnAppQuit === true && m.au.allowPrerelease === false && m.au.allowDowngrade === false, 'defaults');

  // unsupported (portable / dev): never checks
  m = mk({ supported: false, reason: 'portable' });
  const s0 = await m.u.check(true); eq(m.au.calls, 0); eq(s0.supported, false); eq(s0.reason, 'portable');
  ok(m.u.install() === false);

  // manual check records lastChecked; nothing available
  m = mk(); m.au.script = (a) => { a.emit('checking-for-update'); a.emit('update-not-available', {}); };
  let s = await m.u.check(true); eq(m.au.calls, 1); eq(s.status, 'uptodate'); eq(m.cfg.lastChecked, 1234);
  ok(m.u.install() === false, 'install needs a ready update');

  // full flow: available -> progress -> downloaded -> backup + notification hook
  m = mk(); m.au.script = (a) => { a.emit('checking-for-update'); a.emit('update-available', { version: '1.5.1' }); a.emit('download-progress', { percent: 41.6 }); a.emit('update-downloaded', { version: '1.5.1' }); };
  s = await m.u.check(true);
  eq(s.status, 'ready'); eq(s.ready, '1.5.1'); eq(m.log.backup, ['1.5.1']); eq(m.log.ready, ['1.5.1']);
  await m.u.check(true); eq(m.au.calls, 1, 'a ready update is not re-checked');
  ok(m.u.install() === true); eq(m.au.quit, [true, true]); eq(m.log.backup, ['1.5.1', '1.5.1'], 'fresh backup before install');

  // auto off: scheduled checks skipped, manual ones allowed
  m = mk(); m.cfg.auto = false;
  await m.u.check(false); eq(m.au.calls, 0); await m.u.check(true); eq(m.au.calls, 1);
  eq(m.u.setAuto(true).auto, true); eq(m.cfg.auto, true);

  // scheduling: 30 s after login, then every 6 h (scaled by T)
  m = mk({ T: 0.000005 }); m.u.afterLogin(); m.u.start();
  await sleep(30); ok(m.au.calls >= 1, 'login check'); const c1 = m.au.calls;
  await sleep(400); ok(m.au.calls > c1, 'periodic check'); m.u.stop();
  const c2 = m.au.calls; await sleep(200); eq(m.au.calls, c2, 'stopped');

  // error codes (short, no URLs/stack)
  for (const [err, code] of [[{ code: 'ENOTFOUND' }, 'offline'], [new Error('sha512 checksum mismatch https://x'), 'checksum'], [new Error('Cannot find latest.yml'), 'nofeed'], [new Error('boom'), 'other']]) {
    m = mk(); m.au.fail = err; s = await m.u.check(true); eq(s.status, 'error'); eq(s.error, code); ok(!/http/.test(JSON.stringify(s)));
  }
  // error event too
  m = mk(); m.au.script = (a) => a.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED')); s = await m.u.check(true); eq(s.error, 'offline');
  // a failing backup must not hide the update
  m = mk({ backup: () => { throw new Error('disk'); } }); m.au.script = (a) => a.emit('update-downloaded', { version: '1.6.0' });
  s = await m.u.check(true); eq(s.status, 'ready'); eq(m.log.ready, ['1.6.0']);
  console.log(`updater unit ok: ${n} checks`);
})().catch((e) => { console.error(e); process.exit(1); });
