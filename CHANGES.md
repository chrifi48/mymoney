# CHANGES - Backup prompt when you quit or log out (version 1.10.0, NOT published - test it first)

## What it does
- **When the popup appears**: on Log out (button, tray menu), on Quit (tray "Quit"), and when the window X / Alt+F4 really closes the app ("Keep running in tray" OFF). With "Keep running in tray" ON the X only hides the window (no popup); the popup comes when you really quit from the tray. It appears ONLY if the data changed since the last successful backup (the app compares a hash of the data with the hash saved at the last backup; changing something and changing it back is "no change").
- **Setting** (Settings > "Backup when I leave"): every time data changed (default) / once a day at most / never. Also "Backups kept per place" (5 / 10 / 20 / all) and a "Back up now..." button.
- **Windows shutdown / restart / sign-out**: no popup (it would block Windows). A quick ENCRYPTED copy is written to the app's own `backups` folder (`shutdown-...mymoney`, last 5 kept).
- **The popup**: USB drives (letter, label, free space, list updates live when a drive is plugged in), Google Drive / OneDrive / Dropbox / iCloud folders found on this PC, phone / SD card when it shows as a drive letter (otherwise a help link), "Other folder...". Several at once; the choice is remembered; each place shows "Last backup here". Buttons: Back up and quit / log out (primary), Quit / Log out without backup, Cancel (Esc), "Don't ask again today". Keyboard (Tab is trapped inside, Esc = Cancel), screen-reader labels, EN/FR/AR (RTL), light/dark, high contrast; axe-core finds no serious/critical violation in it (EN light and AR dark).
- **Saving** (all in the main process, UI stays responsive, one progress bar per place): free-space check -> write to a temporary `.part` file in chunks -> flush -> verify (size, SHA-256 of the written bytes, and the file is opened again like a restore would: authentication tag / checksum) -> rename to `MyMoney-backup-YYYY-MM-DD-HHmm.mymoney` -> delete older backups (only files with exactly that name pattern, never anything else). A place that fails (USB removed, disk full, no permission, folder missing, more than 60 s) shows its own error and the other places carry on; the popup then offers Try again / Choose another place / Quit anyway. After success: "Backup saved to USB (E:) and Google Drive.", a tip to remove the USB safely, and the app quits / logs out after 1.5 s.
- **Locked app**: the backup still works without a password. When the app is unlocked it writes the normal backup format (data + attachments + account file). When it is locked it copies the files that are already encrypted into one "snapshot" container (`kind: "snapshot"`, still encrypted, SHA-256 checked). Both restore the same way.
- **Restore**: on a new PC the first screen ("I already use MyMoney") now lists the backups found on connected USB drives, synced folders, the chosen "other" folder and the cloud-backup folder (newest first: date, size, place) or "Choose file...". Settings > Restore shows the same list. Then password or recovery key (+ 2FA at sign-in). Restoring over existing data still makes an automatic safety copy first and asks for confirmation.
- **Reminder**: the existing "backup is old" notification (older than 7 days, on/off + private text) now also counts these backups (they set the "last backup" date).
- **Activity log**: "Backup saved when leaving" (number of places OK / failed, no file contents) and "Quick backup at Windows shutdown".
- **Help**: 3 new articles in EN/FR/AR: How backups work, Moving to a new PC, Getting your backup on your phone.
- No network: the app only writes files. Drive / OneDrive / Dropbox apps do the syncing. Plain (not encrypted) installs are never copied outside the app.

## Decisions taken without asking
- The popup is an overlay inside the app window (not a second OS window) so it has the same language, theme and accessibility as the rest and also works on top of the lock screen. If the window is hidden in the tray it is shown first.
- Backups go into a `MyMoney-Backups` sub-folder of the chosen place (never loose in the root).
- "USB drive" = removable drives; "Phone / SD card" = removable drives whose label looks like a phone / SD card (Windows does not say more). Others are listed under USB. Detection uses one PowerShell call (cached while the set of drive letters is unchanged).
- The renderer never sends a path: it sends ids of places that the main process detected itself.
- Locked-app snapshots are restorable only with the password / recovery key of that data file (the same as for any backup).
- Version 1.10.0 (1.9.0 was never published; this is a separate step so you can test them one at a time).
- Cloud backup (1.9.0) and manual export also count as "backed up": the popup does not ask again if one of them ran after your last change.
- Tests stub `app.quit` and use development-only hooks (`mymoney-test-*` events, only when not packaged and `MYMONEY_TEST` / `MYMONEY_LEAVE` is set; `MYMONEY_LEAVE=1` re-enables the popup in test mode).

## Tests
`test/leave.e2e.js` (66 checks, 3 processes): popup only when data changed; each setting; USB detection (mock, live update); synced folder detection; SD card; two places succeed; one place fails (device removed) and the others go on; not enough space; hanging write (timeout); corrupted write refused by the verification; keep 10 / 5 / all and other files untouched; Windows shutdown quick backup; tray-mode X does not show the popup; log out; "once a day"; "don't ask again today"; locked-app backup; restore list on a new PC with the **recovery key** (locked-app backup) and with the **password** (normal backup); axe-core on the popup (EN light, AR dark). `test/security.js` also checks the new IPC channels.

# CHANGES - 16 improvements (version 1.9.0, NOT published - test it first)

Everything is local and offline. No new network host, no new permission except the microphone (only after a click, see 10). Everything new is EN/FR/AR (RTL), light and dark, and is included in backups, restore and export.

## Phase 1 - Help and guidance
1. **Help Center**: a "Help" tile (before Settings) and a "?" button in the top bar. 48 articles in EN/FR/AR (stored in JS files because the CSP forbids fetching files), categories, search, FAQ (forgot password, lost phone, backup, updates, "Windows protected your PC", new PC, privacy). Markdown is turned into safe HTML by our own converter (no innerHTML with user text, no links except the allow-list).
2. **Guided tours**: 3-5 steps per page on the first visit (Next / Back / Skip / "don't show again"), restart in Settings > Help, RTL, keyboard (Esc, arrows), repositioned on resize. Tours are switched off in automatic tests with `tour=off`.
3. **Empty-state helpers** (what this page is for + one button) versus **No results** (+ "Clear filters"): they are different screens.
4. **Undo / Redo** (Ctrl+Z / Ctrl+Y): 50 steps in memory (also limited to 120 MB), one bulk action = one step. Security actions (password, 2FA, recovery key...) are NOT undoable: Ctrl+Z explains why.

## Phase 2 - Safety of the data
5. **Cloud backup to a folder you pick** (OneDrive, Google Drive, Dropbox, Syncthing...): only encrypted files (the same envelope as a normal backup), daily + after big changes (import of more than 50 rows), 14 kept, warning + notification when the last copy is more than 7 days old. The app never talks to the cloud: it only copies a file. "I already use MyMoney" on a new PC restores from that folder (password or recovery key, then a normal sign-in).
6. **Data health check**: duplicates, expense+income pairs that look like a transfer, "Other" category, unusual balances, future dates, budgets of deleted categories, missing attachment files, broken links. Each problem has Fix (with a preview and a confirmation), Ignore, or "Fix all" for the safe kinds. Optional monthly automatic check. Undoable.
7. **Opt-in error reports**: nothing is saved without a click; the text is shown first; emails, paths, numbers of money and names are scrubbed; rotating log of 2 MB.
8. **Import wizard** (CSV / Excel): profiles for Money Manager, Wallet, Spendee, Monefy, Bluecoins and generic files, column mapping, date and decimal formats, accounts/categories mapping, duplicate detection, a template file, ONE undo step for the whole import.

## Phase 3 - Daily use
9. **Transaction templates** (max 30): one-click chips on Transactions, "ask the amount", suggestion "make it a template?" after the same entry 3 times.
10. **Voice note** (max 60 s) on a transaction: the microphone is armed only by a click on the record button and disarmed after 15 s; the audio is encrypted like an attachment and is part of backups. `media-src blob:` was added to the CSP (index.html AND main.js) only for playback.
11. **Retirement simulator** (3 scenarios, live inputs, chart with a text summary, no advice).

## Phase 4 - Family and decisions
12. **Children page**: profiles, per-child tagging of entries, goals (school fees...) with the monthly amount needed, back-to-school and birthday reminders, and a **child filter in Reports** (statistics, charts, CSV and PDF).
13. **"Can I afford it?"** (green / orange / red with the reasons and what would make it possible; "add as planned expense", "create a goal", "buy now").

## Phase 5 - Reach
14. **Website** in `/website` (EN/FR/AR, RTL, light/dark, no tracking, system fonts): `node website/build.js` writes `website/dist`; `.github/workflows/pages.yml` builds, tests and deploys it with GitHub Actions.
15. **Feedback button**: mailto (address in `src/main/support.js`, placeholder `[SUPPORT EMAIL]`), GitHub issue link, copy to clipboard. Never any financial data, only app version, language and Windows version.
16. **Accessibility**: text size 100/115/130/150 % (window zoom, works on the lock screen), high contrast, reduce motion, labels on every control, skip link, Ctrl+/ lists the shortcuts, and **axe-core** in the tests (19 pages x 3 setups: 0 serious/critical WCAG A/AA violations).

Also: Home tiles for Help and Children with a "New" badge; 4 new notification types (cloud backup too old, data-check found problems, back-to-school, birthday) with on/off and private text; "What's new" for 1.9.0 in EN/FR/AR; old (1.8) data files get the new defaults when opened.

## Decisions taken without asking
- Undo is snapshot based per data section and only records changes that follow a user action within 4 s; orphan attachments are kept 10 minutes so that undoing a delete works.
- New-PC restore needs a backup that contains the account file (older backups give a clear message). Cloud backup refuses folders inside the app data folder, relative paths and plain-data installs.
- Text size uses window zoom (`ui:zoom`, open also when locked), preferences are in localStorage `mm-a11y`.
- "Can I afford it?" planned expenses are stored in `mods.afford.plans` and counted in later checks.
- Website: GitHub Pages through Actions because the source is not pushed yet. Needs repo Settings > Pages > Source "GitHub Actions". Default URL `https://chrifi48.github.io/mymoney/`; for a custom domain add a `CNAME` file in `website/src` and the DNS records.
- Imported income categories use group "needs" (like the built-in ones).
- Bugs found by the new tests and fixed: the data check ignored attachment objects; stale Data-check dialog stayed under the new one after a fix; imported income categories were rejected by the validator (nothing was saved); progress bars, charts and some selects had no accessible name; some chips/buttons had low contrast.
- Not published, not pushed. Version is 1.9.0 in package.json.

# CHANGES - Life modules: 17 new features (version 1.8.0, NOT published)

Everything below is local, offline, stored inside the encrypted data file (`data.mods`), validated by the strict sanitizer, with sample data in sample mode only. Texts exist in EN/FR/AR (RTL), light/dark, stroke-SVG icons (no emoji icons in the new pages), CSP unchanged (no inline styles).

## Phase 1
1. **Health refunds** (AMO/CNSS/CNOPS/private): claims, statuses To send / Sent / Partly refunded / Refunded / Rejected, recording a refund creates an income transaction linked to the claim, per-organisation overview, reminders after 7 days not sent and 60 days sent without refund (editable).
2. **Car costs**: vehicles, fuel log (any 2 of liters / price / total), cost per 100 km and L/100 km from full tanks, maintenance, extra costs, reminders by date and/or km (vignette, insurance, visite technique, oil, tires); expenses are real transactions tagged Car.
3. **Documents vault**: types, number stored encrypted and hidden; "show" asks for the password again when the session is older than 5 minutes; expiry reminders 90/30/7 days that never contain the number; content protection is forced ON while this page is open.
4. **Cash counter** (Accounts): MAD notes/coins, compare with balance, "Cash adjustment" category after confirmation, find-missing-expenses helper, history.
5. **Ramadan mode**: dates suggested 30 days before (tabular Hijri calendar, +-1 day, editable), budget per category, Zakat al-Fitr helper, progress, comparison with last year.

## Phase 2
6. **Split expenses**: equal / shares / exact / percent, minimum settle-up transfers, my share in budget or full amount + "owed to me" debts, text/PDF export, close group.
7. **Project budgets**: templates, lines, planned vs actual, deadlines, goal link, "To claim" checkbox on transactions.
8. **Loans** (reached from Debts): amortization schedule, status, what-if extra payment, optional recurring expense, bank-balance correction, disclaimer.
9. **Investments**: manual prices, 30-day stale reminder, dividends, sales realized P/L, property equity vs loan, included in net worth; no advice.
10. **Savings challenges**: 52-week, 30-day no-takeaway, round-up, custom; feed Goals; confetti.

## Phase 3
11. **Monthly review** (6 steps, save/resume, notification on the 1st). 12. **Price tracker** from Factures line items (normalized names), watch list, price-up notification. 13. **Year in review** (story screens, arrow keys, PDF, private mode). 14. **Salary & tax estimator** with EDITABLE example rules, "last updated", "Use as my salary".

## Phase 4
15. **Mini window** (about 300x190, always on top, tray item + global shortcut Ctrl+Alt+M, draggable, remembers position, opacity setting). It never holds data: the main window pushes a small summary; hidden amounts in privacy mode; shows only a lock + Unlock when the app is locked; own sandboxed window with strict CSP and content protection.
16. **Achievements** (badges). 17. **Printable monthly report PDF** in Reports (sections, private version, EN/FR/AR, loan-application template, "not encrypted" warning).

## Phase 5
Toolbox tiles (order/hide in Settings, "New" badge 14 days, attention dot), a new notification category "Life" with 12 types (on/off, timing, private text, quiet hours), What's-new text EN/FR/AR, backup/restore/export include the new data automatically (it is part of the data file).

## Decisions taken (spec assumed things this app did not have)
- No Home tile screen existed: built a **Toolbox page** (first called Home; renamed to avoid confusion with Dashboard) (sidebar item after Dashboard). New pages are reached from Home tiles; the sidebar was not extended.
- No Statistics page / Tools menu: Monthly review and Year in review are their own tiles; Statistics summary cards were **skipped**.
- No smart quick-add parser existed: a tiny one was written ("coffee 15").
- No security score existed: the "security score 100%" badge was **omitted**.
- Global search only covers transactions; adding documents/projects/groups/vehicles/products to search was **not done** (listed as follow-up).
- Cash adjustments use category "Cash adjustment" created on demand; Ramadan spending is attributed with `proj: 'ramadan:<key>'`; project lines with `proj: '<id>:<lineId>'`; split "full" mode recreates "owed to me" debts statelessly.
- Tax rules and Ramadan dates are shipped as editable EXAMPLES, not official figures.
- Document numbers, claim amounts never appear in notifications or the mini window.

## Tests
`npm test` now includes `test/mods.test.js` (91 logic checks + data/migration/sample/reminder checks). `npx electron test/mods.e2e.js [shotsDir]` opens every new page in English light and Arabic dark, round-trips the data through the encrypted save, checks hidden document numbers, re-confirmation refusal, refund link, the report dialog in 3 languages, the mini window and no console errors.

# CHANGES - Factures: receipt and bill scanning (version 1.7.0)

- New page **Factures** + **Scan facture** buttons (Dashboard, Transactions, quick-add), drag and drop anywhere, Ctrl+V paste, webcam, optional watched folder (it only offers; never imports by itself), batch with progress bar and Cancel.
- Files: JPG / PNG / WEBP / HEIC (converted locally when Windows can open it, otherwise a clear message) / PDF (text and scanned), 20 MB max, magic-byte check.
- 100 % local OCR: bundled tesseract.js (French, Arabic, English) in a worker thread, photo clean-up (rotation, crop, contrast, deskew), pdf.js for PDFs. No cloud, no new network host.
- Understanding: type, merchant (known shops and billers, editable), date (FR/EN/AR formats), total TTC, VAT, payment, facture number, ICE, bill due date / period / contract (stored encrypted, never in notifications), line items, confidence per field.
- Review screen before saving: zoomable picture, click a text line to fill a field, orange low-confidence fields, split by line items, Save as expense / Save as bill / Keep only / Discard; original kept as an encrypted attachment.
- Bills: reminders through the existing notification system, history chart per biller, 'much higher than usual' alert, optional monthly recurrence. Warranties list + notification 30 days before the end. Library with search (merchant, date, amount, OCR text), filters, ZIP + CSV export (with a 'not encrypted' warning).
- Learning from your corrections per merchant (encrypted) and duplicate detection (same merchant + total + date +/-1 day, or same number).
- Data: new `invoices` section in the encrypted data file; old files migrate seamlessly (normalize + sanitize). Attachment limit 10 MB -> 20 MB.
- Tests: test/invoice.test.js (parser, 100 checks), test/invoice.e2e.js (real OCR on generated fake receipts in an Electron window), security + smoke tests updated.

# CHANGES - Futuristic look (version 1.6.0)

- New skin `src/renderer/css/futuristic.css` (loaded after style.css) + `src/renderer/js/fx.js`: glass cards with pointer glow, neon gradients, animated aurora + grid background, glowing sidebar, page entrance animations, digits that "decode" on the figures, charts that draw/grow, shimmering progress bars, ripple on buttons, animated modals/toasts/lock/login with a running border light. Light and dark, EN/FR/AR (RTL mirrored).
- Settings > General > **Animations** switch; also follows the Windows "reduce motion" option and is off when printing. Automated tests run with animations off (`?fx=off`); `MYMONEY_FX=1` keeps them on for screenshots.
- No behaviour, data or security change (CSP unchanged: classes and CSSOM only, no inline styles, no new network).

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
