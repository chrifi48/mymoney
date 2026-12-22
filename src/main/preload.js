/**
 * Preload: the ONLY bridge between the UI and the main process.
 * It exposes a small set of NAMED functions. It never exposes ipcRenderer, require, fs, or any function that lets the
 * page choose an arbitrary channel. Every call is validated again in the main process (the UI is untrusted).
 */
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  // --- login / lock ---
  getAuthStatus: call('auth:status'),
  unlock: (password) => ipcRenderer.invoke('auth:unlock', password),
  verify2fa: (code, trust) => ipcRenderer.invoke('auth:verify2fa', code, trust === true),
  verifyBackupCode: (code) => ipcRenderer.invoke('auth:verifyBackup', code),
  abort2fa: call('auth:abort2fa'),
  quickUnlock: (pin) => ipcRenderer.invoke('auth:quickUnlock', pin),
  lock: call('auth:lock'),
  logout: call('auth:logout'),
  activity: call('auth:activity'),
  miniPush: (s) => ipcRenderer.send('mini:push', s), miniOpen: call('mini:open'), miniGet: call('mini:get'), miniSet: (p) => ipcRenderer.invoke('mini:set', p),
  onMiniQuick: (cb) => { if (typeof cb === 'function') ipcRenderer.on('mini:quick', (_e, s) => cb(typeof s === 'string' ? s.slice(0, 100) : '')); },
  reportBuild: call('report:build'), reportSave: (t) => ipcRenderer.invoke('report:save', t), appRelaunch: call('app:relaunch'), logRenderer: (e) => { try { ipcRenderer.send('log:renderer', { name: String(e && e.name || '').slice(0, 60), message: String(e && e.message || '').slice(0, 400), stack: String(e && e.stack || '').slice(0, 4000) }); } catch (_) { /* ignore */ } },
  onAppError: (cb) => { if (typeof cb === 'function') ipcRenderer.on('app:error', () => cb()); },
  extInfo: call('ext:info'), extOpen: (k, t, b) => ipcRenderer.invoke('ext:open', k, t, b), uiZoom: (p) => ipcRenderer.invoke('ui:zoom', p), micArm: call('mic:arm'), voiceSave: (b) => ipcRenderer.invoke('voice:save', b), attExists: (ids) => ipcRenderer.invoke('att:exists', ids),
  cloudGet: call('cloud:get'), cloudChoose: call('cloud:choose'), cloudSet: (d, on) => ipcRenderer.invoke('cloud:set', d, on), cloudNow: call('cloud:now'), newpcPick: call('newpc:pick'), newpcApply: (tk, s) => ipcRenderer.invoke('newpc:apply', tk, s),
  authRecent: call('auth:recent'), authReconfirm: (pw) => ipcRenderer.invoke('auth:reconfirm', pw), uiProtect: (on) => ipcRenderer.invoke('ui:protect', on === true),
  // --- factures (scan / OCR / library) ---
  invPick: call('inv:pick'), invStage: (bytes, name) => ipcRenderer.invoke('inv:stage', bytes, name), invBytes: (token) => ipcRenderer.invoke('inv:bytes', token), invDrop: (token) => ipcRenderer.invoke('inv:drop', token),
  invOcr: (png) => ipcRenderer.invoke('inv:ocr', png), invCancel: call('inv:cancel'), invCommit: (token, label) => ipcRenderer.invoke('inv:commit', token, label), invCamAllow: call('inv:camAllow'),
  invWatchGet: call('inv:watchGet'), invWatchChoose: call('inv:watchChoose'), invWatchClear: call('inv:watchClear'), invWatchTake: (id) => ipcRenderer.invoke('inv:watchTake', id), invWatchIgnore: (ids) => ipcRenderer.invoke('inv:watchIgnore', ids),
  invExport: (rows) => ipcRenderer.invoke('inv:export', rows),
  onInvProgress: (cb) => { if (typeof cb === 'function') ipcRenderer.on('inv:progress', (_e, d) => cb({ pct: Number(d && d.pct) || 0 })); },
  onInvFound: (cb) => { if (typeof cb === 'function') ipcRenderer.on('inv:found', (_e, d) => cb({ n: Number(d && d.n) || 0 })); },
  // --- updates ---
  updateGet: call('update:get'), updateCheck: call('update:check'), updateSetAuto: (on) => ipcRenderer.invoke('update:setAuto', on === true), updateInstall: call('update:install'),
  onUpdateState: (cb) => { if (typeof cb === 'function') ipcRenderer.on('update:state', (_e, s) => cb({ version: String(s && s.version || ''), supported: !!(s && s.supported), reason: String(s && s.reason || ''), auto: !!(s && s.auto), lastChecked: Number(s && s.lastChecked) || 0, status: String(s && s.status || ''), available: String(s && s.available || ''), ready: String(s && s.ready || ''), progress: Number(s && s.progress) || 0, error: String(s && s.error || '') })); },
  // --- notifications ---
  notifGet: call('notif:get'), notifSet: (p) => ipcRenderer.invoke('notif:set', p), notifReset: call('notif:reset'), notifDnd: (k) => ipcRenderer.invoke('notif:dnd', k),
  notifList: (f) => ipcRenderer.invoke('notif:list', f), notifRead: (id) => ipcRenderer.invoke('notif:read', id), notifReadAll: call('notif:readAll'),
  notifDelete: (id) => ipcRenderer.invoke('notif:delete', id), notifClear: call('notif:clear'), notifSnooze: (id, k) => ipcRenderer.invoke('notif:snooze', id, k),
  notifTest: call('notif:test'), notifTestEmail: call('notif:testEmail'), notifWhatsNewSeen: call('notif:whatsNewSeen'),
  onNotifChanged: (cb) => { if (typeof cb === 'function') ipcRenderer.on('notif:changed', (_e, d) => cb({ unread: Number(d && d.unread) || 0 })); },
  onNotifNew: (cb) => { if (typeof cb === 'function') ipcRenderer.on('notif:new', (_e, d) => cb({ type: String(d && d.type || ''), confetti: !!(d && d.confetti), sound: d && d.sound ? { on: !!d.sound.on, tone: Number(d.sound.tone) || 1 } : null })); },
  onNotifToast: (cb) => { if (typeof cb === 'function') ipcRenderer.on('notif:toast', (_e, d) => cb({ title: String(d && d.title || ''), body: String(d && d.body || ''), type: String(d && d.type || '') })); },
  onNotifOpen: (cb) => { if (typeof cb === 'function') ipcRenderer.on('notif:open', (_e, d) => cb({ view: String(d && d.link && d.link.view || ''), id: String(d && d.id || '') })); },
  // --- back up before you leave / restore from drives ---
  leaveGet: call('leave:get'), leaveSet: (p) => ipcRenderer.invoke('leave:set', p), leaveOther: call('leave:other'), leaveRun: (ids) => ipcRenderer.invoke('leave:run', ids),
  leaveFinish: (kind, action, dontAsk) => ipcRenderer.invoke('leave:finish', kind, action, dontAsk), leaveFind: call('leave:find'), leaveStage: (i) => ipcRenderer.invoke('leave:stage', i),
  onLeaveAsk: (cb) => { if (typeof cb === 'function') ipcRenderer.on('leave:ask', (_e, d) => cb({ kind: d && d.kind === 'logout' ? 'logout' : 'quit', locked: !!(d && d.locked) })); },
  onLeaveProgress: (cb) => { if (typeof cb === 'function') ipcRenderer.on('leave:progress', (_e, d) => cb({ id: String(d && d.id || '').slice(0, 20), pct: Number(d && d.pct) || 0, state: String(d && d.state || '').slice(0, 12), error: String(d && d.error || '').slice(0, 12) })); },
  onLocked: (cb) => { if (typeof cb === 'function') ipcRenderer.on('app:locked', () => cb()); },   // the event object is never handed to the page
  // --- forgot password / lost phone ---
  recover: (key) => ipcRenderer.invoke('auth:recover', key),
  resetPassword: (pw) => ipcRenderer.invoke('auth:resetPassword', pw),
  lostPhone: (key, password) => ipcRenderer.invoke('auth:lostPhone', key, password),
  // --- registration / migration wizard ---
  checkPassword: (pw, name, email) => ipcRenderer.invoke('pw:check', pw, name, email),
  legacyUnlock: (secret) => ipcRenderer.invoke('auth:legacyUnlock', secret),
  regCreate: (o) => ipcRenderer.invoke('reg:create', o),
  regVerifyKey: (g7, g8) => ipcRenderer.invoke('reg:verifyKey', g7, g8),
  regTotpBegin: call('reg:totpBegin'),
  regTotpConfirm: (code) => ipcRenderer.invoke('reg:totpConfirm', code),
  regMail: (pass, from) => ipcRenderer.invoke('reg:mail', pass, from),
  regCommit: (doc) => ipcRenderer.invoke('reg:commit', doc),
  openGmailHelp: call('help:gmail'),
  // --- account / two-factor / security settings (every sensitive one re-checks the password, and the 2FA code when 2FA is on) ---
  setProfile: (o) => ipcRenderer.invoke('acct:profile', o),
  changePassword: (proof, newPw) => ipcRenderer.invoke('acct:changePassword', proof, newPw),
  keySaved: call('acct:keySaved'),
  regenerateRecoveryKey: (proof) => ipcRenderer.invoke('rk:regen', proof),
  remind: (choice) => ipcRenderer.invoke('acct:remind', choice),
  tfaBegin: (proof) => ipcRenderer.invoke('tfa:begin', proof),
  tfaConfirm: (code) => ipcRenderer.invoke('tfa:confirm', code),
  tfaDisable: (proof) => ipcRenderer.invoke('tfa:disable', proof),
  tfaRegenerateCodes: (proof) => ipcRenderer.invoke('tfa:regen', proof),
  revokeTrusted: call('trust:revoke'),
  setQuickPin: (pin, password) => ipcRenderer.invoke('quick:set', pin, password),
  removeQuickPin: call('quick:remove'),
  saveMail: (o, proof) => ipcRenderer.invoke('mail:save', o, proof),
  setMailPassword: (pass, proof, from) => ipcRenderer.invoke('mail:password', pass, proof, from),
  testMail: call('mail:test'),
  retryMail: (id) => ipcRenderer.invoke('mail:retry', id),
  getLog: call('log:get'),
  // --- data ---
  getData: call('data:get'),
  saveData: (doc) => ipcRenderer.invoke('data:save', doc),
  restoreLastGoodBackup: call('data:restoreBak'),
  // --- security preferences ---
  getSecurity: call('sec:get'),
  setSecurity: (patch) => ipcRenderer.invoke('sec:set', patch),
  // --- backup / restore ---
  exportBackup: call('backup:export'),
  pickBackup: call('backup:pick'),
  decryptBackup: (token, secret) => ipcRenderer.invoke('backup:decrypt', token, secret),
  applyBackup: (token) => ipcRenderer.invoke('backup:apply', token),
  // --- files ---
  openCsv: call('csv:open'),
  saveFile: (name, text) => ipcRenderer.invoke('file:save', name, text),
  savePdf: (name, html, lang) => ipcRenderer.invoke('pdf:save', name, html, lang),
  // --- attachments ---
  addAttachment: call('att:add'),
  getAttachment: (id) => ipcRenderer.invoke('att:get', id),
  viewPdf: (id) => ipcRenderer.invoke('att:view', id),
  saveAttachmentCopy: (id, label) => ipcRenderer.invoke('att:saveCopy', id, label),
  // --- misc ---
  copyText: (text) => ipcRenderer.invoke('clip:copy', text),
  scheduleClipboardClear: call('clip:scheduleClear'),
  printRecoveryKey: (key, lang) => ipcRenderer.invoke('rk:print', key, lang),
  printCodes: (codes, lang) => ipcRenderer.invoke('codes:print', codes, lang),
  importOpen: call('import:open'),
  saveTextFile: (name, text) => ipcRenderer.invoke('file:saveText', name, text),
});
