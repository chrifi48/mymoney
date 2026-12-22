# MyMoney - personal finance desktop app

Offline personal finance manager: salary & income, expenses, accounts/wallets, budgets, savings goals,
debts, reports, CSV/PDF export, PIN lock, backup/restore, reminders.
Built with **Electron + plain HTML/CSS/JavaScript** (no frameworks, no CDN, no internet, no account).
Languages: English, Français, العربية (right-to-left). Default currency: MAD (changeable). Light and dark theme.

## 1. Install and run

You need [Node.js](https://nodejs.org) 18 or newer (includes npm).

```bash
cd bud            # the project folder
npm install       # downloads Electron (~100 MB, once)
npm start         # launches MyMoney
```

The first launch shows **sample data** (12 months of history) so you can see every screen filled in.
When you are ready: *Settings → Start fresh (erase all)*, then *Dashboard → Set my salary*.

## 2. Build the installer

```bash
npm run dist:win      # Windows: dist/MyMoney-Setup-<version>.exe (per-user installer, auto-update)
npm run dist:portable # Windows: dist/MyMoney-<version>-portable-no-auto-update.exe (no installer, NO auto-update)
npm run dist:mac     # macOS:   dist/MyMoney-1.0.0.dmg   (must be run ON a Mac)
npm run dist:linux   # Linux:   dist/MyMoney-1.0.0.AppImage
```

Notes
- Each OS must be built on that OS (a `.dmg` cannot be produced on Windows).
- The Windows config sets `signAndEditExecutable: false` so the build works without Administrator rights / Developer Mode
  (otherwise electron-builder fails with "Cannot create symbolic link"). Side effect: the .exe file itself keeps the default
  Electron icon (the app window icon is correct). For an exe with the custom icon, enable Windows Developer Mode and set it to `true`.
- The apps are not code-signed. Windows SmartScreen / macOS Gatekeeper will warn on first launch
  (Windows: *More info → Run anyway*; macOS: right-click the app → *Open*).
- The icon is `build/icon.png` (regenerate with `npx electron test/make-icon.js`).

## 3. Using it

| You want to… | Do this |
|---|---|
| Add a transaction in 2 seconds | `Ctrl+N` (or the **+ Add** button): type the amount, press Enter. Category, account and date default sensibly |
| Switch expense / income / transfer | the toggle at the top of the form |
| Make something repeat monthly | tick **Repeat every month** in the form, or *Settings → Recurring* |
| Set your salary | *Dashboard → Set my salary* or *Settings → Salary* (amount, payday, employer, account). It is added automatically every payday |
| Search | `Ctrl+F`, then filter by text, type, category, account, dates, min/max amount |
| Budgets | *Budget*: type a monthly amount per category. Warnings at 80 % and 100 % (banner + toast when you add an expense) |
| Savings goal | *Goals → New goal*; the card shows the monthly amount needed |
| Debts | *Debts*; "I owe" and "Owed to me", with due dates; recording a payment can also post it to an account |
| Reports | *Reports*: monthly/yearly, comparison with the previous period, top categories, **Excel/CSV** and **PDF** export |
| Backup | *Settings → Backup to file* (JSON). Restore with *Restore from file* |
| Import a bank CSV | *Transactions → Import CSV*. Needs a date column and an amount column (negative = expense). Dates `YYYY-MM-DD` or `DD/MM/YYYY`; `,` `;` or tab separated; optional description / category / type columns |
| Lock the app | *Settings → Set a PIN* (4-8 digits) |

Shortcuts: `Ctrl+N` new transaction · `Ctrl+F` search · `Esc` close dialog (`Cmd` instead of `Ctrl` on Mac).

### How the numbers are defined
- **Account balance** = opening balance + income − expenses ± transfers (future-dated entries are ignored until their date).
- **Net worth** = sum of all accounts. Transfers never change it.
- **Money left** = this month's income (plus salary still expected this month) − this month's spending.
- **Saved this month** = money transferred into *Savings* accounts this month.
- **Safe to spend per day** = (balance of all non-savings accounts − bills and debts due before payday) ÷ days until next payday.
- **Goals** are tracked on their own ("Add funds"); they do not move money between accounts.
- CSV export uses `;` and decimal commas when the app language is French (so French Excel opens it correctly), `,` otherwise.

## 4. Data and privacy

- Everything is one file on your computer: `%APPDATA%\MyMoney\mymoney-data.json` (Windows), `~/Library/Application Support/MyMoney/` (macOS), `~/.config/MyMoney/` (Linux). The exact path is in *Settings*.
- The app makes **no network requests** (CSP + a main-process filter that cancels every non-local request).
- A PIN / password locks the app. **Encryption** (Settings → Security) encrypts the data file, receipts and backups with AES-256-GCM. See section 7.
- Reminders (bills due in ≤ 3 days, payday, debts) are desktop notifications. By default they never show amounts or names.

## 5. Project structure

```
bud/
├── package.json              scripts + electron-builder config
├── build/icon.png            app icon
├── src/
│   ├── main/
│   │   ├── main.js           Electron main process: window, IPC (validated), lock, encryption, backups, attachments, PDF
│   │   ├── vault.js          crypto: AES-256-GCM, scrypt, key wrapping, recovery key, atomic write, secure delete, file-type sniffing
│   │   ├── validate.js       strict schema validation of every document the UI sends or a backup contains
│   │   ├── report.css        PDF stylesheet
│   │   └── preload.js        the only bridge (window.api): named functions, no generic channel
│   └── renderer/
│       ├── index.html        page shell + strict CSP
│       ├── css/style.css     light/dark theme, RTL-safe (logical properties)
│       └── js/
│           ├── core.js       pure data logic: balances, stats, recurring, budgets, goals, CSV, sample data
│           ├── i18n.js       English / French / Arabic dictionaries
│           ├── ui.js         safe HTML templating (auto-escaping), formatting, modals, toasts, SVG charts
│           ├── views.js      one render function per page
│           ├── app.js        state, forms, event handling, import/export, reminders, boot
│           └── secure.js     lock screen, recovery key, PIN/encryption dialogs, Security card, backup/restore, receipts
└── test/
    ├── logic.test.js         unit tests for core.js           (npm test)
    ├── i18n.test.js          EN/FR/AR keys complete + all used keys exist
    ├── security.unit.test.js crypto + validation unit tests (in npm test)
    ├── smoke.js              UI end-to-end inside Electron:  npm run test:e2e   (optional arg: screenshot folder)
    └── security.js           security end-to-end (IPC, lockout, encryption, tamper, backups, receipts):  npm run test:security
```

Run all checks: `npm test && npm run test:e2e && npm run test:security`

## 6. Customizing
- Add a language: add a dictionary in `js/i18n.js`, a `LOCALES` entry in `js/ui.js`, and an `<option>` in `views.js` (settings).
- Add a currency: add its code to the `currencies` list in `views.js` (`settings()`).
- Default categories / sample data: `core.js` (`EXPENSE_DEFAULTS`, `INCOME_DEFAULTS`, `sampleData`).

## 7. Security

### 7.1 Audit report (what was found, and what was done)

| # | Risk | Finding (before) | Fix |
|---|------|------------------|-----|
| 1 | **High** | Renderer could read/write the whole data file through a generic `load/save/paths` API; no sender check, no validation in the main process | Named IPC functions only; every handler checks the sender window **and page URL**, requires the app to be unlocked, validates every argument; errors are mapped to safe codes |
| 2 | **High** | Data file in clear text on disk | Optional AES-256-GCM encryption (random key, scrypt-wrapped by password **and** recovery key), atomic writes, fresh IV per save |
| 3 | **High** | PIN hash lived inside the data file (and in backups); a PIN check ran in the UI and could be skipped | The lock is enforced in the **main process** (data handlers refuse while locked, key wiped on lock); PIN hash is in a separate file, never in data/backups |
| 4 | **High** | Unlimited PIN guessing | Lockout after 5 failures (30 s, doubling up to 15 min), counter persisted across restarts |
| 5 | **High** | Restoring a backup / saving data accepted any JSON | Strict schema validation (types, ranges, enums, ids, references, unknown fields dropped); restore shows a preview, verifies a checksum (or the GCM tag), and makes a safety copy first |
| 6 | **Medium** | Inline styles/scripts needed `unsafe-inline` | Strict CSP with no `unsafe-inline`; dynamic colours/widths go through validated `data-*` attributes |
| 7 | **Medium** | CSV export only neutralised `= + - @` | Also TAB and CR; unencrypted-export warning before CSV/PDF/plain backup |
| 8 | **Medium** | Notifications showed amounts; clipboard/screenshots unmanaged | Private notifications (default on); clipboard cleared 30 s after copy; optional screenshot/recording block; "hide amounts" (Ctrl+H) |
| 9 | **Medium** | Old Electron 33, no fuses | Electron 45.8.1, fuses (RunAsNode/NODE_OPTIONS/inspect off, ASAR integrity on, only-load-from-ASAR), no DevTools in packaged app |
| 10 | **Medium** | Dev-toolchain `npm audit` findings (glob/tar/minimatch/semver) | Patched through `overrides`; `npm audit` = 0 vulnerabilities; versions pinned exactly |
| 11 | **Low** | Partial file writes could corrupt data | tmp file + fsync + rename, `.bak` of the last good save, damaged file kept aside (never deleted) |
| 12 | **Low** | No visibility of the security state | Security card with a 6-point score and a "Fix" button per item |

### 7.2 What each section does

1. **Electron hardening** - `contextIsolation`, `sandbox`, no `nodeIntegration`, `webSecurity`, no `<webview>`, DevTools only from source, navigation/new windows/permissions denied, every non-local request cancelled, strict CSP (meta + header), fuses set in `build/afterPack.js`. Check: `npx @electron/fuses read --app dist/win-unpacked/MyMoney.exe`.
2. **IPC** - see `src/main/preload.js` (the whole surface) and the `handle()` wrapper in `main.js`. Nothing is evaluated; file paths come only from native dialogs.
3. **XSS / injection** - every dynamic string goes through the auto-escaping `html` template; no `innerHTML` of user text; imported CSV text is plain text; limits on note/name lengths and amounts (≤ 1 000 000 000).
4. **PIN / lock** - scrypt-hashed, 4-128 characters (PIN or password), lockout, auto-lock (1/5/15/30 min or never, decided in the main process), lock on OS screen lock and sleep, tray "Lock", **Ctrl+L**. Locking removes all data from the page.
5. **Encryption** - Settings → Security → *Turn on encryption*. A random 256-bit key encrypts the data (AES-256-GCM); it is wrapped twice with scrypt (N=32768): by your password and by an 8×4-character **recovery key** shown once (copy / print, and you must re-type two groups to confirm). After a recovery-key unlock you must choose a new password. Optional "unlock with my Windows/Mac account" uses the OS secure storage (off by default). Turning it on is a migration: the encrypted copy is **verified first**, the plain file is only then replaced, then the plain file, plain `.bak` and plain auto-backups are overwritten with random data and deleted; receipts are converted too. Turning it off reverses it. **Without the password or the recovery key the data cannot be recovered - by anyone.**
6. **File safety** - atomic writes, `.bak`, `backups/` (last 5 automatic safety copies), schema validation on every load, a modified encrypted file is detected by the GCM tag and the app offers the last good backup. **Receipts**: JPG/PNG/WEBP/PDF only, type read from the file's first bytes (not the extension), ≤ 10 MB, ≤ 5 per transaction, stored under a random name, encrypted when encryption is on, never executed or opened by the OS (images in a dialog, PDFs in a sandboxed viewer window).
7. **Exports** - CSV cells starting with `= + - @ TAB CR` are neutralised; a warning appears before any unencrypted export; with encryption on, backups are encrypted too.
8. **Privacy** - hide amounts (👁 button / Ctrl+H, optional on startup), optional screenshot/recording block, private notifications, clipboard auto-clear (30 s), no logging of data, no network.
9. **Build / dependencies** - exact versions, `npm audit` clean, ASAR integrity, version shown in Settings. Updates are **manual** (download a new build and install over the old one; data is kept). If auto-update is ever added it must use HTTPS **and** signature verification.
10. **Security page** - Settings → Security: score, checklist with fix buttons, PIN, encryption, recovery key, auto-lock, private notifications, screenshot block, hide-on-start, last backup and whether it was encrypted, version.

### 7.3 Code signing (not done here: it needs a certificate you buy)

An unsigned installer shows "Windows protected your PC / Unknown publisher" (SmartScreen) and macOS refuses it by default. Signing proves the file comes from you and was not modified.
- **Windows**: buy an OV or EV code-signing certificate, then build with `CSC_LINK=<cert.pfx path> CSC_KEY_PASSWORD=<pw> npm run dist:win` and remove `"signAndEditExecutable": false` from `package.json` (that line only exists because building on Windows without Developer Mode cannot extract the signing tools). EV certificates get SmartScreen trust immediately; OV builds reputation over time.
- **macOS**: Apple Developer ID certificate + notarization (`electron-builder` `mac.notarize`, with `APPLE_ID`, app-specific password and team id).

### 7.4 Test checklist (do these yourself)

1. **Account + lockout** - first launch shows the register wizard. After it, lock (Ctrl+L) and enter a wrong password 5 times → a countdown appears; close and reopen the app: still counting. (Details: section 8.)
2. **Encryption** - it is always on. Open `mymoney-data.json` in Notepad: only unreadable JSON, no words from your data.
3. **Recovery** - lock, click *Forgot password? Use recovery key*, enter the key: you are forced to choose a new password and receive a NEW recovery key.
4. **Tampering** - close the app, change one character inside `"ct":"..."` in the data file, reopen: *Data file damaged* with an offer to restore the last good backup.
5. **CSV formula injection** - add a transaction with the note `=HYPERLINK("http://x","hi")`, export CSV, open in Excel: it shows as text (the cell starts with `'`).
6. **XSS** - add a note `<img src=x onerror=alert(1)>`: it is shown as text, nothing runs.
7. **Fake receipt** - rename a .txt or .html to .png and attach it: refused. Attach a >10 MB file: refused.
8. **Backups** - export with encryption on (file is unreadable), restore it (preview first), corrupt it and try again (refused).
9. **Auto-lock** - set 1 minute, leave the app idle: it locks and the screen is empty. Lock Windows (Win+L): the app locks too.
10. **Privacy** - Ctrl+H hides every amount; copy text, wait 30 s, paste elsewhere: clipboard is empty.
11. Automated: `npm test && npm run test:e2e && npm run test:security` and `npm audit`.

### 7.5 Honest limits

- **Password strength is what protects a copied file**: scrypt (N=2^17) makes every guess slow, but a weak password can still be guessed offline. The app blocks the 10,000 most common passwords and demands 10+ characters; a long passphrase is best.
- The lockout counter is a UI-level protection: someone with the file and their own tools is not limited by it - that is what encryption + a strong password is for.
- **Secure delete** overwrites the file before deleting it, but SSDs/wear levelling and backups/cloud sync can keep old copies. Full-disk encryption (BitLocker/FileVault) is still recommended.
- Exported CSV/PDF and plain backups are **not encrypted**; only encrypted-app backups are.
- Malware running as you on the same session can read what the app shows. This app protects data at rest and against a stolen/copied file, not against a compromised computer.
- PDF receipts open in Chromium's built-in viewer in a separate sandboxed window (it loads without errors in the automated test, but I could not check the rendering visually in a headless run - if the window looks blank on your machine, the app falls back to "Save a copy").
- Unsigned builds: see 7.3.

**Keeping Electron up to date** - Electron ships a new major roughly every 8 weeks and supports only the 3 latest. Every month or two: `npm view electron version`, `npm install --save-exact electron@<new>`, run all tests, rebuild.

## 8. Accounts, login, two-factor authentication and email alerts

### 8.1 What you get
- **Register wizard** (6 steps, first launch): language/theme → name, email, password (strength meter, 10+ characters, the 10,000 most common passwords blocked, optional hint) → **recovery key** (shown once; you must retype its last two groups) → **two-factor** + Gmail App Password (both skippable) → basic setup (skippable) → done. The app starts **empty**; Settings → *Load sample data* fills it with examples.
- **Login**: "Welcome back, <name>", password (show/hide, Caps Lock warning), then the 6-digit code if 2FA is on. Options: backup code instead of the code, "Trust this computer for 30 days" (off by default, revocable in Settings), "Forgot password? Use recovery key", optional quick-unlock PIN (same session only: after a restart the full password + 2FA are needed).
- **Two-factor (TOTP, RFC 6238)**: 6 digits, 30 s, SHA-1, 160-bit secret, local QR code (no internet). Codes of the previous/next 30 s are accepted (clock drift); a code can be used once. 10 one-time backup codes (only hashes are stored; a warning appears below 3).
- **Recovery**: forgot password → recovery key → new password (+ 2FA code). Lost phone → password + a backup code → set up the authenticator again. Lost phone **and** backup codes → recovery key + password turn 2FA off (there is no waiting period in an offline app, so this is logged and e-mailed). Lost password **and** recovery key → the data **cannot** be recovered by anyone. A new recovery key is always generated after a recovery.
- **Lockout**: 5 wrong attempts → 30 s, doubling up to 15 min; the counter survives restarts and is HMAC-protected (editing it gives the maximum wait). 5 wrong 2FA codes → back to the password step. Auto-lock 1/5/15/30 min/never, lock on sleep and on Windows lock, Ctrl+L, tray *Lock*; optional full re-login after 8 h / 24 h.
- **Activity log** (Settings → Security): logins, failures, backup/recovery-key use, password changes, 2FA changes, trusted computers, lockouts, restores, exports, e-mails. Stored encrypted, kept 1 year, never contains secrets. After login a banner says what happened "since your last visit".
- **Security score** with *Fix* buttons: strong password, 2FA on, 3+ backup codes, backup in the last 7 days, recovery key saved, email alerts working.

### 8.2 Files (in the app's user-data folder)
| File | Content |
|---|---|
| `mymoney-data.json` (+`.bak`) | your data, AES-256-GCM; the data key is wrapped twice (by the password and by the recovery key) with scrypt N=2^17 |
| `mymoney-account.json` (+`.bak`) | encrypted with the same key, readable only by the main process: name, email, hint, 2FA secret, backup-code hashes, Gmail App Password, trusted-computer hashes, activity log |
| `mymoney-security.json` | pre-login facts only: display name, language, lockout counter (HMAC), preferences, a small queue of pending emails (no secrets), OS-protected (safeStorage) blobs |

### 8.3 Email alerts (Gmail)
Sent **only from the main process**, to `smtp.gmail.com:465` (TLS, `rejectUnauthorized: true`), only when you entered an App Password and alerts are ON. Sent immediately: 5+ failed logins/lockout, recovery key used, password changed, 2FA turned off/reset, backup code used (with how many are left), new trusted computer. They never contain passwords, 2FA codes, the recovery key, backup codes or money data, and have no links, images or tracking. If you are offline they are retried after 5 min, 30 min, 2 h, then every 6 h, for at most 24 h; failed ones appear in the activity log with **Retry**; the same email is never sent twice. EN/FR/AR (Arabic right-to-left). The account email `your Gmail` is only a **default** (`src/auth/defaults.json`); it is copied into your encrypted settings and can be changed there.

**The Gmail App Password is never in the code, in any config file or in any log.** You type it in the wizard or in Settings → Security → Email alerts; it is stored encrypted (inside the encrypted account file) and afterwards only shown as `••••••` with *Change*.

#### How to create your Gmail App Password
Each user uses **their own Gmail**: it is the sender, and alerts go to the email of your profile (the same Gmail by default). Nothing is built in.
1. Sign in to <https://myaccount.google.com> with **your own Gmail account**.
2. **Security → 2-Step Verification → turn it on** (an App Password cannot exist without it).
3. Open **Security → 2-Step Verification → App passwords** (or search "App passwords" in the account search box) and create one named **MyMoney**.
4. Google shows 16 characters (e.g. `abcd efgh ijkl mnop`). Copy them (spaces don't matter).
5. In MyMoney: wizard step 4, or **Settings → Security → Email alerts → Gmail App Password → Change**, paste them and press **Send test email**. You should see "Email alerts are working" and a test email arrives. Wrong password, no internet, 2-Step Verification off, or a blocked port are each reported with their own message.

### 8.4 Moving from the old version
On the first launch after updating, the wizard offers to **keep your existing data**: a safety backup is made first (`backups/pre-account-*.mymoney`), the copy is checked, the data is encrypted, the new files are checked again, and only then are the old plain files removed. If any step fails, everything is rolled back automatically and nothing changes. Old PIN users type the old PIN once.

### 8.5 Tests
`npm test` (logic, i18n, security and auth unit tests incl. RFC 6238 vectors, backup codes, lockout, mail queue), `npm run test:e2e` (drives the real wizard/login UI), `npm run test:security` (end-to-end: register, 2FA, lockout, recovery, lost phone, trusted computer, quick PIN, migration with rollback, email queue), `npm audit`.

### 8.6 Honest limits
- 2FA stops someone who uses your PC and knows or guesses your password. It does **not** protect a copied data file: the strong password + encryption do that.
- The lockout is a speed bump for the app window; it cannot stop someone who copies the file and attacks it offline.
- "Lost phone + lost backup codes" is recoverable with the recovery key + password by design (offline app, no waiting period possible).
- Windows secure storage (safeStorage) ties trusted-computer tokens and the counter key to this Windows user; copying the folder to another PC loses them (full login is then required).

## 9. Gold by karat and grams (version 1.3.0)

Gold is its own account type ("Gold"). You never type an amount: you enter **karat + grams** and the app computes the value.

- **Add gold** (Gold page > "Add gold"): name, type (jewelry / bar / coin / other), karat (24, 22, 21, 18, 14, 9; default 18), grams (up to 3 decimals, > 0 and <= 10,000), optional purchase date, price paid (only for profit/loss), making cost ("facon") included in the price, note, photo/receipt (encrypted like other attachments). How it came to you: already owned, bought (optionally paid from an account: money goes bank -> gold, it is NOT an expense and does not touch budgets) or gift (no money movement).
- **Prices** ("Update price"): you type the **24k price per gram (MAD)** and a date. Other karats are computed by purity (24k 0.999, 22k 0.916, 21k 0.875, 18k 0.75, 14k 0.585, 9k 0.375; e.g. 950 -> 18k = 712.50). You may override any karat by hand. Choose the price type (what a jeweler pays you = default, or what you would pay). History and a small chart are shown. If the last price is older than 30 days a reminder appears on the Gold page, the Dashboard and in notifications. Prices are stored in MAD; for another currency set an exchange rate in the price form.
- **Value** = grams x price of that karat on the date. Pure grams = grams x purity. Each item shows karat, grams, pure grams, value, value date and profit/loss (green up / red down, % if you entered a price paid). Totals per karat, total pure grams, total value and P/L. Gold is part of net worth automatically (Dashboard, Accounts); the net worth history uses the price valid on each date.
- **Sell** an item or part of it (sale price + receiving account): grams are removed and the realized profit/loss is recorded (cost basis = price paid - making cost, scaled to the grams sold). **Edit** grams/karat and **Delete** (with confirmation) are on each row. All gold movements appear on the Gold page and in Transactions with the "Gold" filter.
- **Zakat** is computed on **pure grams**: nisab 85 g (editable), each item can be included or excluded (default included; confirm the ruling with a trusted scholar), zakat = 2.5% of the value of the included pure gold at the current price.
- **Reports / export / privacy**: Dashboard "Gold" card, Reports section (value over time, bought vs sold grams per year, realized P/L), CSV/Excel/PDF include gold items (karat, grams, pure grams, value). Privacy mode hides gold values and grams.
- **Old gold accounts**: accounts that used the old "Gold & assets" type are migrated to Gold safely: an encrypted backup (`backups/pre-gold-*.mymoney`) is made and verified first, the migration is verified after writing, and on any failure the original file is restored. The old amount stays as "Old value (before update)" and keeps counting in net worth until you enter karat and grams (banner "Please enter karat and grams for <account>"). If an account is not gold, choose "This is not gold" and it stays a plain "Other asset".
- Sample data contains 3 gold items (18k bracelet 20 g, 18k ring 5 g, 24k bar 10 g) and a price.

### Checklist
1. Gold > Add gold: 18k, 12.5 g -> value appears. 2. Update price: 24k = 1000 -> the 18k value follows (750/g). 3. Update price again and override 18k = 800. 4. Sell 5 g of the item, choose the receiving account. 5. Check net worth on the Dashboard. 6. Zakat card: pure grams, nisab, 2.5%. 7. Old gold account: banner -> enter karat/grams.

## 10. Notifications (version 1.4.0)

A full notification system that runs in the main process (so it keeps working with the window closed), with an in-app notification centre.

- **Where**: `src/notifications/` - `rules.js` (one small function per rule), `scheduler.js` (the engine: checks every minute and on start, wake from sleep and data change), `service.js` (Electron glue: popups, tray, centre, e-mail), `catalog.js` (types + texts in EN/FR/AR), `email.js`. The page part is `src/renderer/js/notif.js`.
- **Types** (each: on/off, timing, [Popup] [E-mail]): bills (X days before, tomorrow, on the day, overdue), salary (payday, not recorded), budgets (category 80/100%, total 80/100% of income), balance (account below the limit you set in the account form, unusual expense), goals (monthly saving, 25/50/75/100% with confetti, deadline, behind schedule), debts (before, on the day, owed to me, weekly overdue), gold (price not updated, big change, yearly zakat date), habits (daily "log your expenses" - OFF by default, weekly summary Sunday 20:00, monthly summary on the 1st, no-spend streaks 7/14/30), data (backup older than 7 days, backup failed), updates ("new version ready", "updated to X" -> What's new) and all the security alerts.
- **Bills / salary you record yourself**: in the recurring form tick "I record it myself". Such items are not posted automatically; they can be overdue, and the notification has **Mark as paid** / **Record salary**. Normal recurring items keep being posted automatically (and still get reminders).
- **Never twice**: sent ids are stored (hashed, with the day). **Missed while closed / PC off**: ONE summary "While you were away: 2 bills due, payday passed". **Locked**: reminders still work, always with private text; the calendar of the next 14 days is kept as types, times and hashed ids only (no names, no amounts), and clicking asks for the login first.
- **Quiet hours** (22:00-08:00), **Do Not Disturb** (tray menu: 1 hour / until tomorrow / until turned off), **max 5 popups a day** (the rest becomes one "You have N more alerts"), same-type alerts grouped. Security alerts ignore all of that.
- **Privacy**: popups and e-mails are private by default (no amounts, no names); per type "Show amounts". Never a password, code, recovery key, backup code or account number.
- **E-mail** uses the existing Gmail module and retry queue: per-type checkbox, optional daily digest, max 10 a day (the rest goes to the next digest), private by default, no images or links.
- **Centre**: the bell in the top bar, Today / This week / Older, filter by type, mark read / all, delete / clear, snooze (1 hour, this evening, tomorrow, 3 days), action buttons, 90 days of history (stored encrypted in the account file). Tray icon and taskbar button show a dot when something is unread.
- **Tray**: closing the window keeps MyMoney in the tray (setting, ON by default); "Start with my computer" (OFF by default, suggested once) starts it hidden.
- **Settings > Notifications** has everything above, a test popup, a test e-mail, reset to defaults and the Windows Focus Assist help.
- **Windows limits**: Electron cannot put action buttons inside a Windows system popup. Clicking the popup opens the right page and the buttons (Mark as paid, Snooze, Record salary, Add expense, Update price) are in the notification centre.
- **Not in the app yet (hooks only)**: subscriptions, payday checklist, special occasions, auto-update. Add a rule with `Rules.register({ id, dateBased, run })` when they exist; `service.updateReady(version)` is the hook for an updater.

### Checklist
1. Add a recurring bill due in 3 days -> reminder at 09:00 (popup + centre). 2. Tick "I record it myself", let the date pass -> overdue next day, then every 3 days; press **Mark as paid**. 3. Set a budget and spend 80% / 100%. 4. Gold: leave the price for 30 days. 5. Quiet hours: change them to now -> alerts wait and come as one summary. 6. Snooze an item. 7. Lock the app, wait for a reminder -> private text. 8. Turn on e-mail alerts, check the weekly summary e-mail option. 9. Change the password -> security alert in the centre. 10. Turn on "Start with my computer".

## 11. Install guide (version 1.5.0)

### English - for users
1. Open <https://github.com/chrifi48/mymoney/releases/latest> and download **MyMoney-Setup-x.y.z.exe**.
2. Double-click it. Windows may show a blue screen "Windows protected your PC" because the app is not signed yet (this is normal for a free app).
   Click **More info**, then **Run anyway**. *(screenshot: docs/smartscreen.png - to be added)*
3. Follow the installer (no administrator needed). Choose where to install, then Finish. A desktop icon and a Start-menu entry are created.
4. **Future updates are automatic**: MyMoney checks in the background, downloads the new version, backs up your data, and asks "Restart and update now / Later".
   You can also use *Settings > About and updates > Check for updates now*.
5. Uninstalling asks "Also delete my data?". The default is **No**: your data stays on the computer.

### Français - pour les utilisateurs
1. Ouvrez <https://github.com/chrifi48/mymoney/releases/latest> et téléchargez **MyMoney-Setup-x.y.z.exe**.
2. Double-cliquez. Windows peut afficher un écran bleu « Windows a protégé votre PC » car l'application n'est pas encore signée (normal pour une application gratuite).
   Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**. *(capture d'écran : docs/smartscreen.png - à ajouter)*
3. Suivez l'installateur (aucun droit administrateur). Une icône de bureau et une entrée du menu Démarrer sont créées.
4. **Les mises à jour futures sont automatiques** : MyMoney vérifie en arrière-plan, télécharge la nouvelle version, sauvegarde vos données, puis propose « Redémarrer et mettre à jour / Plus tard ».
5. À la désinstallation, « Supprimer aussi mes données ? » : la réponse par défaut est **Non**, vos données restent sur l'ordinateur.

### العربية - للمستخدمين
1. افتح <https://github.com/chrifi48/mymoney/releases/latest> ونزّل الملف **MyMoney-Setup-x.y.z.exe**.
2. انقر عليه مرتين. قد يعرض ويندوز شاشة زرقاء «Windows protected your PC» لأن التطبيق غير موقَّع بعد (أمر عادي للتطبيقات المجانية).
   اضغط **More info** ثم **Run anyway**. *(لقطة شاشة: docs/smartscreen.png - ستُضاف)*
3. اتبع برنامج التثبيت (لا يحتاج صلاحيات المسؤول). تُنشأ أيقونة على سطح المكتب ومدخل في قائمة ابدأ.
4. **التحديثات القادمة تلقائية**: يفحص MyMoney في الخلفية، وينزّل الإصدار الجديد، ويحفظ نسخة من بياناتك، ثم يسأل «إعادة التشغيل والتحديث الآن / لاحقاً».
5. عند إلغاء التثبيت يُسأل «حذف بياناتي أيضاً؟». الجواب الافتراضي **لا**: تبقى بياناتك على الجهاز.

### For the developer - publishing a release
- Create a fine-grained GitHub token: GitHub > Settings > Developer settings > Fine-grained tokens > Generate. Repository access: **only chrifi48/mymoney**. Permission: **Contents: Read and write**.
- Put it in the environment, never in a file: `setx GH_TOKEN "your-token"`, then open a NEW terminal.
- `npm run release` bumps the version if the current one is already on GitHub, runs the tests, builds the installer, creates the release (notes = top block of CHANGES.md), uploads `MyMoney-Setup-x.y.z.exe`, `latest.yml` and the `.blockmap`, then publishes. `npm run release -- --dry-run` builds only.
- The repository must be **public** so installed apps can read updates without a token.
- Update checks: 30 seconds after login, then every 6 hours. Only github.com, api.github.com, objects.githubusercontent.com and release-assets.githubusercontent.com are allowed (plus smtp.gmail.com:465 when e-mail is on).
- The installer is **not code-signed** yet (`verifyUpdateCodeSignature: false`, no publisherName; the sha512 check in latest.yml stays on). When a certificate exists, see the TODO(code signing) in `src/main/updater.js`.
- The portable exe has no auto-update. Local update test: set `MYMONEY_UPDATE_FEED=http://127.0.0.1:<port>` with `npm start` (works only in development).

## 12. Factures: scan receipts and bills (version 1.7.0)

**Use it:** press **Scan facture** (Dashboard, Transactions or the Factures page), or drop a file anywhere in the window, or press Ctrl+V after copying a picture, or use the Camera button. You always get a review screen first: check the orange fields, then **Save as expense**, **Save as bill to pay**, keep it in the library only, or discard.

**Privacy:** the text is read on this computer by a built-in OCR engine (tesseract.js with French, Arabic and English data). Nothing is uploaded. Originals are encrypted attachments; the text found is stored inside your encrypted data so you can search it. The camera is only allowed while the camera window is open. A watched folder is chosen with the normal folder dialog and only *offers* new files.

**Tips:** flat paper, good light, whole page in the picture. HEIC photos: if Windows cannot open them, share them as JPG. Export (ZIP + CSV) is **not encrypted** - the app warns you.

**Installer size:** the OCR language files add about 5 MB, the OCR engine about 12 MB (see CHANGES.md for the measured numbers).

### Checklist
- Scan a supermarket receipt photo; a Lydec/ONEE bill PDF; an Inwi bill; a crumpled or rotated photo; a batch of 5; the same receipt twice ("Already added"); a purchase with a warranty; a watched folder; search in the Factures library.

## Life modules (1.8.0)
Toolbox screen with tiles for: Health refunds, Car, Documents, Ramadan, Split, Projects, Loans, Investments, Challenges, Monthly review, Prices, Year in review, Salary estimator, Achievements, Factures. A cash counter (Accounts), a monthly PDF report (Reports) and a mini window (tray or Ctrl+Alt+M). All data stays in the encrypted file. See CHANGES.md for details and decisions.

## 16 improvements (1.9.0)
Help Center + guided tours, undo/redo (Ctrl+Z / Ctrl+Y), cloud backup to a synced folder you choose (encrypted files only), data health check, opt-in error reports, import wizard (CSV/Excel, Money Manager, Wallet, Spendee, Monefy, Bluecoins), transaction templates, voice notes, retirement simulator, Children page (+ child filter in Reports), "Can I afford it?", website in `/website`, feedback button, accessibility (text size, high contrast, reduced motion, axe-core tests). See CHANGES.md for details and decisions.

Website: `node website/build.js` (output in `website/dist`), published by `.github/workflows/pages.yml` once the source is pushed and Settings > Pages > Source is "GitHub Actions".
Feedback e-mail: set `SUPPORT_EMAIL` in `src/main/support.js`.

## Backup when you leave (1.10.0)
When you quit or log out after changing data, MyMoney offers to save an encrypted copy to a USB drive, a Google Drive / OneDrive / Dropbox folder, a phone or SD card shown as a drive, or any folder (Settings > "Backup when I leave"). The copy is written to a temporary file, verified, then renamed; the last 10 are kept per place. On a new PC, "I already use MyMoney" finds the backups on your drives. See CHANGES.md.
