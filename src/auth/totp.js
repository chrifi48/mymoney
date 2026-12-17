/**
 * TOTP (RFC 6238) + one-time backup codes. Pure Node (crypto only), no dependency, no I/O: easy to test.
 *
 *  - 6 digits, 30-second step, HMAC-SHA1: what Google Authenticator, Microsoft Authenticator, Authy, 2FAS, Aegis,
 *    Proton Pass, 1Password and Bitwarden all support.
 *  - The secret is 160 random bits (the size RFC 4226 recommends), shown to the user as base32.
 *  - A code is accepted for the current step and +-1 step (clock drift), compared in constant time, and a step that has
 *    already been used (or an older one) is refused: a code seen by someone looking over your shoulder cannot be replayed.
 *  - Backup codes are random, shown ONCE, and only salted scrypt hashes are stored. A used code is deleted.
 *
 * HONEST LIMIT (also shown to the user): the secret is kept inside the encrypted account file, so someone who already
 * knows your password AND copies your files could read it. 2FA stops a person using YOUR PC who knows/guesses your
 * password; the strong password + encryption is what protects the data file if it is copied.
 */
'use strict';
const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';          // RFC 4648 alphabet (what authenticator apps expect)
const STEP = 30, DIGITS = 6;

function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const s = String(str).toUpperCase().replace(/[\s=-]/g, ''); let bits = 0, value = 0; const out = [];
  for (const c of s) {
    const i = B32.indexOf(c); if (i < 0) throw new Error('bad base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
/** 160-bit secret as 32 base32 characters. */
const generateSecret = () => base32Encode(crypto.randomBytes(20));
/** "ABCD EFGH ..." for manual entry (groups of 4). */
const groupSecret = (s) => s.match(/.{1,4}/g).join(' ');

/** HOTP (RFC 4226) with a 31-bit dynamic truncation. `digits` is 6 for authenticator apps (8 is only used by the RFC test vectors). */
function hotp(secretB32, counter, digits = DIGITS) {
  const key = base32Decode(secretB32), msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
const stepOf = (nowMs) => Math.floor(nowMs / 1000 / STEP);
const codeAt = (secretB32, nowMs) => hotp(secretB32, stepOf(nowMs));

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * Check a user-typed code. Returns the matching time step (a number) or null.
 * lastStep = the highest step already accepted: anything <= lastStep is refused (replay protection).
 * All three candidate steps are always computed and compared (no early exit that leaks which one matched).
 */
function verify(secretB32, code, nowMs, lastStep = -1) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const cur = stepOf(nowMs); let hit = null;
  for (const d of [-1, 0, 1]) {
    const st = cur + d, ok = safeEq(hotp(secretB32, st), c);
    if (ok && st > lastStep && hit === null) hit = st;
  }
  return hit;
}

/** otpauth://totp/MyMoney:<name>?secret=...&issuer=MyMoney (the label is URL-encoded; the name is never trusted as a URL part). */
function otpauthUri(secretB32, accountName) {
  const label = encodeURIComponent('MyMoney') + ':' + encodeURIComponent(String(accountName || 'MyMoney').slice(0, 60));
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=MyMoney&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
}

// ---------------------------------------------------------------- backup codes
const BC_ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';     // no I, L, O, 0, 1
const BC_KDF = { N: 1 << 14, r: 8, p: 1 };
function generateBackupCodes(n = 10) {
  const out = [];
  while (out.length < n) {
    const b = crypto.randomBytes(8); let s = '';
    for (let i = 0; i < 8; i++) s += BC_ALPHA[b[i] % BC_ALPHA.length];
    if (!out.includes(s)) out.push(s);
  }
  return out;
}
/** Displayed as XXXX-XXXX. */
const formatBackupCode = (c) => c.slice(0, 4) + '-' + c.slice(4);
/** Accepts lowercase, spaces and a missing dash. Returns the canonical 8 characters or null. */
function normalizeBackupCode(input) {
  const s = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 8 && [...s].every((c) => BC_ALPHA.includes(c)) ? s : null;
}
const hashBackupCode = (code) => {
  const salt = crypto.randomBytes(16);
  return { s: salt.toString('hex'), h: crypto.scryptSync(code, salt, 32, { N: BC_KDF.N, r: BC_KDF.r, p: BC_KDF.p }).toString('hex') };
};
/** Returns the index of the matching stored hash, or -1. Every stored hash is checked (constant work). */
function findBackupCode(code, hashes) {
  const c = normalizeBackupCode(code); if (!c) return -1;
  let idx = -1;
  hashes.forEach((e, i) => {
    const h = crypto.scryptSync(c, Buffer.from(e.s, 'hex'), 32, { N: BC_KDF.N, r: BC_KDF.r, p: BC_KDF.p });
    if (crypto.timingSafeEqual(h, Buffer.from(e.h, 'hex')) && idx < 0) idx = i;
  });
  return idx;
}

module.exports = { STEP, DIGITS, base32Encode, base32Decode, generateSecret, groupSecret, hotp, stepOf, codeAt, verify, otpauthUri, generateBackupCodes, formatBackupCode, normalizeBackupCode, hashBackupCode, findBackupCode };
