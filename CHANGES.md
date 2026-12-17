# CHANGES - Own Gmail for alerts (version 1.5.1)

- E-mail alerts use the user's own Gmail (sender) and App Password; the built-in address was removed. Alerts go to the profile e-mail (the same Gmail by default).

# CHANGES - Installer and auto-update (version 1.5.0)

- **Installer**: NSIS per-user installer `MyMoney-Setup-x.y.z.exe` (no admin, desktop + Start-menu shortcuts, upgrades in place). Same appId `com.mymoney.app` and productName, so the data folder (%APPDATA%\MyMoney) is unchanged. Uninstall keeps your data unless you answer Yes to "Also delete my data?" (a simple Yes/No question instead of a checkbox, default No). The portable build is still available as `npm run dist:portable`, named "portable-no-auto-update".
- **Auto-update**: electron-updater 6.8.11 (pinned) with GitHub Releases of chrifi48/mymoney. Checks 30 s after login and every 6 h; downloads in the background; "Restart and update now / Later"; installs on quit. sha512 check stays ON. Unsigned for now (verifyUpdateCodeSignature false, no publisherName; TODO in updater.js).
- **Safety**: automatic data backup before every update (last 3 kept in backups/); if the new version cannot open the data, the backup is restored automatically.
- **Network lockdown**: main process may only reach github.com, api.github.com, objects.githubusercontent.com, release-assets.githubusercontent.com (+ smtp.gmail.com:465 when e-mail is on).
- **Settings > About and updates**: version, Check for updates now, last checked, auto-update on/off. Connected to the "New version ready" and "MyMoney was updated" notifications and What's new.
- **Release script**: `npm run release` (token only from GH_TOKEN). Not run by Claude.
- **Git**: a new standalone repository was created in bud/ with remote https://github.com/chrifi48/mymoney.git; the parent folder's repo (school project, remote ecoleplatform) was not touched. Nothing committed or pushed.
- **No built-in e-mail address any more**: each user enters their own Gmail and App Password (wizard step 4 or Settings > Security); `src/auth/defaults.json` was removed.

# CHANGES - Notifications (version 1.4.0)

## Per section
1. **Engine and background** - `src/notifications/scheduler.js` + `service.js`: native Electron `Notification` from the main process only, `setAppUserModelId('com.mymoney.app')` (same as the build appId), close button -> tray (default ON), "Start with my computer" (default OFF, asked once, starts hidden with `--hidden`; portable builds point at the real exe), checks every minute + on start, wake from sleep (powerMonitor resume) and data change, one rule per function (`rules.js`), never twice (hashed ids + day), ONE "While you were away" summary, locked = private text, system clock only (Casablanca/Ramadan changes need nothing), payday on the 29th-31st -> last day of short months, optional weekend -> previous Friday.
2. **Types** - all of them are in `catalog.js`. Done: bills, salary, budget, balance, goals, debts, gold, habits, summaries, security (existing alerts), backups, updates.
3. **Actions** - click opens the right page; Mark as paid / Snooze / Record salary / Add expense / Update price are buttons in the centre. Snooze 1 hour / this evening 20:00 / tomorrow 09:00 / 3 days.
4. **Quiet hours & limits** - done as specified; security ignores them.
5. **Privacy** - private by default, per-type "show amounts".
6. **E-mail** - existing Gmail queue extended (`type 'n'` items); detailed e-mails live only in memory (never written to disk); max 10 a day, extra -> next digest; optional daily digest.
7. **Centre** - bell, panel, filters, 90 days (encrypted in the account file), tray + taskbar dot, toast/popup/both when the window is open.
8. **Sound & look** - 3 soft tones made with Web Audio (nothing to bundle), colour/icon per type, confetti when a goal is reached.
9. **Settings** - Settings > Notifications (everything, test popup, test e-mail, reset, OS help).
10. **Tests** - `test/notif.test.js` (342 checks), security e2e section 12, smoke test (bell, centre, settings, Arabic dark).

## Decisions taken without asking
- **Auto-update / "npm run release" / GitHub Releases do not exist in this project** (no updater, no publish config, and the git remote is an unrelated school repository). Nothing was published. The update notifications are wired as hooks (`service.updateReady(version)`, and "updated to X -> What's new" works from the version number).
- Recurring items are posted automatically, so they cannot be overdue. New option "I record it myself" (`manual`) on recurring items and on the salary: those are never auto-posted, can be overdue, and get Mark as paid / Record salary. Existing items are unchanged.
- Subscriptions, payday checklist and special occasions do not exist in the app: only hooks (`Rules.register`).
- "Behind schedule" for a goal = deadline within 60 days and less than 75% saved, or deadline passed. "Unusual expense" = at least 3x the 6-month average of its category (5+ earlier expenses). Low balance alert once per week per account. Account form got "Alert me below" (`minBalance`).
- Windows system popups cannot hold buttons in Electron: the popup click opens the page, buttons are in the centre.
- While the app is locked the reminders use a calendar of the next 14 days kept in the settings file as types, times and hashed ids (no names, no amounts). It is refreshed every 10 minutes while the app is open, so it also works after a restart.
- The old "Desktop reminders" checkbox is replaced by the master switch (an old OFF choice is carried over once). `data.notified` is no longer used (kept in files, harmless).
- First run after an update: existing progress (goal %, no-spend streaks, unusual expenses) is marked as seen, not announced.
- No data migration was needed (new fields are optional); the notification settings block is created with defaults when missing.
- A half-finished login is no longer dropped while a request is running (fixes a test-mode race).

# CHANGES - Gold by karat and grams (version 1.3.0)

Decisions taken without asking (safest option):
- Account type `gold` is new; the old `asset` type stays as "Other asset". **All** old asset accounts are migrated to Gold (legacy) because they cannot be told apart; the banner has a "This is not gold" button to keep one as a plain asset.
- Until the first item is added to a migrated account its old amount is used in net worth; when the first item is added the old amount is replaced by the calculated value and remembered as "Old value (before update)".
- Buying/selling gold is a **transfer** (account <-> gold), never income/expense, so budgets are untouched. Transfers do not change a gold account balance (computed from items and prices).
- Cost basis for P/L = price paid - making cost, scaled proportionally on partial sales. Fully sold items are kept (grams 0) for history.
- Exchange rate (`goldFx`) is only used when the app currency is not MAD. Chart tooltips use the app currency symbol.
- Migration: backup (encrypted) -> verify backup -> migrate -> write -> read back and compare; any failure restores the original file bytes.
- Half-finished login (2FA / reset) now counts as active while a request is being handled (fixes a test-mode race with slow key derivation).
- Tests: `test/gold.test.js` (36 checks), security e2e section 10b (migration + rollback), smoke test extended with the Gold page, forms, privacy and sell.

# CHANGES - Register / Login / 2FA / Email alerts (version 1.2.0 work)

## Per section

1. **Register wizard** - 6 steps with progress bar and Back (`src/renderer/js/auth.js`). Language/theme, name, email , password with strength meter + 10,000 common passwords blocked (`src/auth/passwords.js`, list + MIT licence vendored) + optional hint (hint may not contain the password), recovery key (copy / print / save as file, must retype groups 7 and 8), 2FA + Gmail App Password (both skippable), basic setup (skippable), done. The app starts empty; "Load sample data" lives in Settings. **Nothing is written to disk until the last step.**
2. **2FA (TOTP)** - `src/auth/totp.js`: RFC 6238, 6 digits, 30 s, SHA-1, 160-bit secret, +-1 step, anti-replay (last accepted step), `timingSafeEqual`. Local QR code (`qrcode-generator` 2.0.4 pinned, copied to `src/renderer/vendor/` with its licence, no CDN). 10 backup codes stored only as scrypt hashes, removed on use, warning below 3. PC clock + help text shown when a code fails. Settings: turn on/off (password + current code), reset (password + code or backup code), regenerate codes, count left.
3. **Login** - "Welcome back, <name>", show/hide, Caps Lock warning, 6 digit boxes (auto-advance, paste), backup-code mode, "Trust this computer for 30 days" (off by default, OS-protected token, revocable), quick-unlock PIN (same session only), "Forgot password?".
4. **Recovery flows** - forgot password (recovery key -> new password -> 2FA), lost phone (password + backup code), lost phone + codes (recovery key + password turn 2FA off; logged + popup + email), lost everything (clear "cannot be recovered" text). A new recovery key is generated after every recovery.
5. **Security core** - scrypt N=2^17 (was 2^15), always-on encryption, password verified by unwrapping the data key (GCM), key wrapped by password and by recovery key, lockout with HMAC (5 fails -> 30 s, doubling, max 15 min, persisted, tamper -> max wait), 5 wrong 2FA codes -> back to password, auto-lock 1/5/15/30/never, lock on sleep / Windows lock / Ctrl+L / tray, session max 8 h / 24 h / off, nothing rendered behind login, content protection always on for login/recovery screens, no autocomplete/spellcheck.
6. **Activity log** - encrypted in the account file, 1-year retention, events listed in the spec; pre-login failures wait in a small file and move into the encrypted log at the next login. "Since your last visit" banner with "View activity".
7. **Notifications** - OS popups (generic text, no secrets), in-app banners, monthly "2FA is off" reminder (with "Don't remind me"), 12-month password-age reminder, low-backup-code warning.
8. **Email alerts** - `src/auth/mailer.js` + `src/auth/texts.js`: nodemailer 10.6.7 (pinned) -> `smtp.gmail.com:465`, TLS, `rejectUnauthorized: true`, main process only, only when alerts are ON. EN/FR/AR (Arabic RTL), HTML + text, no links/images. Retry queue 5 min / 30 min / 2 h / then every 6 h, give up after 24 h, "Retry" in the activity log, dedupe by key. Gmail help page in 3 languages. Test email on entering the App Password with specific errors (wrong App Password, 2-Step Verification, no internet, certificate, blocked port).
9. **Settings > Security** - account, 2FA, recovery key regeneration, trusted computer, auto-lock / quick PIN / session length, email alerts (password shown as `••••••`, Change, Send test email, last status), activity log, security score with Fix buttons.
10. **Tests** - `test/auth.unit.test.js` (48 checks), rewritten `test/security.js` (end-to-end, ~190 checks incl. migration + rollback), updated `test/smoke.js` (drives the real wizard and login UI), i18n test extended with the new dynamic key families. See "Test results" below.

## Decisions (small choices, safest option taken)

- **Separate encrypted account file** (`mymoney-account.json`) instead of putting 2FA/email settings in the data document: the page (renderer) can write the data document, so keeping the 2FA secret or App Password there would let a compromised page tamper with them. The account file is opened only by the main process, after the password is verified.
- Recovery key stays **32 characters** (8 groups of 4, 160 bits); the confirmation asks for groups 7 and 8.
- The **display name** is kept in the small plain security file so the login screen can say "Welcome back, <name>" before the password is known (not secret, no financial data).
- **Default email**: none (removed in 1.5.1); the user's own Gmail is the sender.
- **Gmail App Password**: never in code/config/logs; stored in the encrypted account file (and, in memory/at rest in the security file only if OS `safeStorage` is available, as an OS-protected blob). Only `••••••` is shown afterwards.
- **Quick-unlock PIN** exists only in memory (scrypt-wrapped data key, N=2^15); cleared on restart, log out, 5 wrong PINs or session expiry.
- **Trusted computer** requires OS secure storage (`safeStorage`); if unavailable the option is silently not offered/ignored (the full login is used).
- **Lost phone + lost backup codes**: no waiting period is possible in an offline app, so the recovery key + password disable 2FA at once, with a strong warning, an activity-log entry, a popup and a security email.
- **Old PIN users** type the old PIN once during the wizard (to prove who they are) before any data is moved. Users of the intermediate "encryption" version type their old encryption password.
- In automated tests only (`MYMONEY_TEST=1` in a development run): scrypt cost is lowered to 2^14 and the lockout / retry timers run 1000x faster. The unit test asserts that the production value is 2^17. These switches are ignored in a packaged app.
- The Chromium windows still have **no network** (every request blocked, CSP `connect-src 'none'`). The only network use is Node in the main process talking to `smtp.gmail.com:465`.
- Backups are always encrypted now (encryption is always on), so the "this file is not encrypted" warning remains only for CSV/PDF exports.

## Problems found and fixed during the work

- Pasting the `rk:print` handler used a marker that occurs twice in `main.js` and duplicated a large block; repaired and verified (`node --check`, 58 unique handlers).
- Security e2e hang from auto-lock timers running at test speed: IPC activity now counts as activity; the test disables auto-lock around slow calls.
- PDF viewer was blocked by the injected CSP: the viewer session now skips the page CSP (it still has no network and a private scheme).
- Renderer: duplicate `const blobs` in `secure.js`, and `go('settings')` needed to render immediately then refresh asynchronously.
- Test hosts: Windows userData holds files locked by Chromium; the e2e file walker only reads `mymoney-*`, `attachments`, `backups`.
- `scryptSync` with N=2^15 needs `maxmem` in the test that fabricates an old PIN record.

## Test results (final run)

See the final report; all of `npm test`, `npm run test:e2e`, `npm run test:security`, `npm audit` were run after the last code change.
