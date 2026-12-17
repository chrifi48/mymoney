/**
 * Auto-update (Windows installer builds only), main process.
 *
 * Source: GitHub Releases of chrifi48/mymoney through electron-updater (pinned, bundled). The release is created by
 * `npm run release` (scripts/release.js) and contains MyMoney-Setup-x.y.z.exe + latest.yml + .blockmap.
 *
 * SECURITY
 *  - The sha512 of the installer is checked against latest.yml: that check stays ON.
 *  - TODO(code signing): the installer is NOT signed yet, so verifyUpdateCodeSignature is false and there is no
 *    publisherName. When a certificate exists: sign the build, set win.publisherName in package.json, remove
 *    verifyUpdateCodeSignature:false, and update the README ("More info -> Run anyway" disappears).
 *  - Network: only the hosts in NET_HOSTS (HTTPS, main process) - see hardenSession in main.js.
 *
 * Everything the module needs comes in through `env`, so test/updater.test.js can drive it with a fake autoUpdater.
 */
'use strict';

/** The ONLY hosts the main process may reach for updates (the e-mail host is handled by the mail module). */
const NET_HOSTS = ['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const CHECK_AFTER_LOGIN = 30 * 1000, CHECK_EVERY = 6 * 3600 * 1000;

/**
 * env { autoUpdater, version, supported (bool), reason ('' | 'portable' | 'dev' | 'platform'), now(), get() -> {auto, lastChecked},
 *       set(patch), onReady(version), backup(version), notify(state), T (time scale for tests) }
 */
function create(env) {
  const au = env.autoUpdater, T = env.T || 1;
  const st = { status: 'idle', available: '', progress: 0, error: '', ready: '' };
  let timer = null, loginTimer = null, checking = false;
  const state = () => {
    const c = env.get();
    return { version: env.version, supported: !!env.supported, reason: env.reason || '', auto: !!c.auto, lastChecked: c.lastChecked || 0, status: st.status, available: st.available, ready: st.ready, progress: st.progress, error: st.error };
  };
  const push = () => { try { env.notify(state()); } catch (_) { /* no window */ } };

  if (env.supported && au) {
    au.autoDownload = true;                  // background download
    au.autoInstallOnAppQuit = true;          // "Later" = install when the user quits
    au.allowPrerelease = false;              // only PUBLISHED releases
    au.allowDowngrade = false;
    au.autoRunAppAfterInstall = true;
    au.logger = null;                        // nothing is logged
    // sha512 verification of the download stays ON (electron-updater does it with latest.yml). No signature check yet: see the TODO above.
    au.on('checking-for-update', () => { st.status = 'checking'; push(); });
    au.on('update-available', (i) => { st.status = 'downloading'; st.available = String((i && i.version) || ''); st.progress = 0; push(); });
    au.on('update-not-available', () => { st.status = 'uptodate'; st.available = ''; push(); });
    au.on('download-progress', (p) => { st.progress = Math.round(Number(p && p.percent) || 0); push(); });
    au.on('update-downloaded', (i) => {
      st.status = 'ready'; st.ready = st.available = String((i && i.version) || st.available); st.progress = 100;
      try { env.backup(st.ready); } catch (_) { /* a failed backup must not hide the update: the install step makes another one */ }
      try { env.onReady(st.ready); } catch (_) { /* ignore */ }
      push();
    });
    au.on('error', (e) => { st.status = 'error'; st.error = code(e); push(); });
  }
  /** A short error code for the UI (never a stack trace, URL or token). */
  function code(e) {
    const m = String((e && (e.code || e.message)) || '');
    if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ERR_INTERNET|ERR_NAME|ERR_NETWORK|ERR_CONNECTION|ETIMEDOUT|ECONNREFUSED|ERR_BLOCKED/i.test(m)) return 'offline';
    if (/sha512|checksum/i.test(m)) return 'checksum';
    if (/404|not found|latest\.yml|Cannot find/i.test(m)) return 'nofeed';
    return 'other';
  }
  async function check(manual) {
    if (!env.supported || !au) return state();
    if (!manual && !env.get().auto) return state();
    if (checking || st.status === 'downloading' || st.status === 'ready') return state();     // one at a time; a ready update waits for the restart
    checking = true; st.error = '';
    try { env.set({ lastChecked: env.now() }); await au.checkForUpdates(); }
    catch (e) { st.status = 'error'; st.error = code(e); }
    finally { checking = false; }
    push(); return state();
  }
  return {
    state, check, NET_HOSTS,
    /** 30 s after a login. */
    afterLogin() { if (loginTimer) clearTimeout(loginTimer); loginTimer = setTimeout(() => check(false), CHECK_AFTER_LOGIN * T); if (loginTimer.unref) loginTimer.unref(); },
    /** Every 6 hours while the app runs. */
    start() { if (timer) return; timer = setInterval(() => check(false), CHECK_EVERY * T); if (timer.unref) timer.unref(); },
    stop() { clearInterval(timer); clearTimeout(loginTimer); timer = loginTimer = null; },
    setAuto(on) { env.set({ auto: !!on }); push(); return state(); },
    /** "Restart and update now": a fresh data backup first, then close and install silently. */
    install() {
      if (st.status !== 'ready' || !au) return false;
      try { env.backup(st.ready); } catch (_) { /* ignore */ }
      au.quitAndInstall(true, true); return true;
    },
  };
}
module.exports = { create, NET_HOSTS, CHECK_AFTER_LOGIN, CHECK_EVERY };
