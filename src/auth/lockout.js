/**
 * Brute-force counter that survives restarts and notices when someone edits it.
 *
 *   5 failures -> wait 30 s, then the wait doubles with every further failure, up to 15 min.
 *
 * INTEGRITY: the counter is saved with an HMAC-SHA256 whose key is protected by the operating system (Electron
 * safeStorage: Windows DPAPI / macOS Keychain). Editing "fails" or "until" in the file, or deleting just the counter,
 * is detected and punished with the maximum wait instead of resetting it.
 *
 * HONEST LIMIT: this is a speed bump for someone using the app window. A person who can run programs as you, or who
 * deletes the whole security file, is not stopped by it. What protects the DATA FILE if it is copied is the encryption
 * and a strong password (scrypt makes every guess slow), not this counter.
 */
'use strict';
const crypto = require('crypto');

const mac = (key, fails, until) => crypto.createHmac('sha256', key).update(`${fails}|${until}`).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

class Lockout {
  /** store: {get() -> {fails, until, mac}|undefined, set(obj)}; key: Buffer; scale: test time scale (1 in production). */
  constructor({ store, key, now = () => Date.now(), scale = 1 }) {
    this.store = store; this.key = key; this.now = now; this.scale = scale; this.fails = 0; this.until = 0; this.tampered = false;
    const s = store.get();
    if (!s) { this._save(); return; }                                   // first start: create it so that a later deletion is visible
    if (typeof s.fails === 'number' && typeof s.until === 'number' && typeof s.mac === 'string' && eq(s.mac, mac(key, s.fails, s.until)) && s.fails >= 0 && s.fails < 1000) { this.fails = s.fails; this.until = s.until; }
    else { this.tampered = true; this.fails = 5; this.until = this.now() + 900e3 * scale; this._save(); }   // edited: maximum wait
  }
  _save() { this.store.set({ fails: this.fails, until: this.until, mac: mac(this.key, this.fails, this.until) }); }
  wait() { return Math.max(0, this.until - this.now()); }
  /** Register a failure. Returns true when this failure STARTED (or extended) a lockout. */
  fail() {
    this.fails++;
    let started = false;
    if (this.fails >= 5) { this.until = this.now() + Math.min(30 * 2 ** (this.fails - 5), 900) * 1000 * this.scale; started = true; }
    this._save(); return started;
  }
  ok() { if (this.fails || this.until) { this.fails = 0; this.until = 0; this._save(); } }
  attemptsLeft() { return Math.max(0, 5 - this.fails); }
}
module.exports = { Lockout, mac };
