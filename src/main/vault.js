/**
 * MyMoney vault: encryption, key handling and safe file primitives (main process, pure Node - unit-tested).
 *
 * KEY DESIGN (envelope encryption)
 *   - A random 256-bit Data Key (DEK) encrypts the data with AES-256-GCM (fresh random 12-byte IV on EVERY save).
 *   - The DEK is stored wrapped (AES-256-GCM) twice: once under a key derived from the user's password/PIN
 *     (scrypt, random 16-byte salt) and once under a key derived from the RECOVERY KEY. Either one opens the vault.
 *   - Changing the password only re-wraps the DEK (no need to re-encrypt the data); the recovery key keeps working.
 *   - GCM authentication means a wrong key OR any modified byte makes decryption fail - we never load partial data.
 *
 * FILE FORMAT (JSON text):
 *   { "app":"MyMoney", "v":2, "alg":"AES-256-GCM", "kdf":{name,N,r,p},
 *     "wraps":{ "pw":{salt,iv,tag,ct}, "rk":{salt,iv,tag,ct} }, "enc":{iv,tag,ct} }   (all binary fields base64)
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KDF = { name: 'scrypt', N: 1 << 17, r: 8, p: 1 };          // 2^17: ~134 MB of memory and ~0.5-1 s per guess: slow for attackers, fine for one login. (Mutable ONLY so the dev-mode test runner can lower it; see main.js)
const AAD_DATA = Buffer.from('MyMoney|data|v2'), AAD_WRAP = Buffer.from('MyMoney|wrap|v2'), AAD_BACKUP = Buffer.from('MyMoney|backup|v2');
const ATT_MAGIC = Buffer.from('MMA1');                           // header of an encrypted attachment file

class VaultError extends Error { constructor(code, msg) { super(msg || code); this.code = code; this.name = 'VaultError'; } }
const b64 = (b) => Buffer.from(b).toString('base64');
const unb64 = (s) => Buffer.from(String(s), 'base64');

/** Header parameters come from a file that an attacker may have edited: bound them so they cannot cause a DoS. */
function checkKdf(k) {
  if (!k || k.name !== 'scrypt' || !Number.isInteger(k.N) || !Number.isInteger(k.r) || !Number.isInteger(k.p)) throw new VaultError('FORMAT', 'bad kdf');
  const pow2 = k.N > 0 && (k.N & (k.N - 1)) === 0;
  if (!pow2 || k.N < (1 << 14) || k.N > (1 << 20) || k.r !== 8 || k.p < 1 || k.p > 4) throw new VaultError('FORMAT', 'kdf parameters out of range');
  return k;
}
function scryptAsync(secret, salt, k) {
  checkKdf(k);
  return new Promise((resolve, reject) => crypto.scrypt(Buffer.from(String(secret), 'utf8'), salt, 32, { N: k.N, r: k.r, p: k.p, maxmem: 256 * k.N * k.r }, (e, key) => (e ? reject(e) : resolve(key))));
}

// ---------- AES-256-GCM primitives ----------
function gcmEncrypt(key, plaintext, aad) {
  const iv = crypto.randomBytes(12);                      // NEW random IV for every encryption (never reused with the same key)
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(aad);
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return { iv, tag: c.getAuthTag(), ct };
}
function gcmDecrypt(key, { iv, tag, ct }, aad) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAAD(aad); d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]);
  } catch (_) { throw new VaultError('AUTH', 'authentication failed'); }
}
const pack = (o) => ({ iv: b64(o.iv), tag: b64(o.tag), ct: b64(o.ct) });
const unpack = (o) => {
  if (!o || typeof o.iv !== 'string' || typeof o.tag !== 'string' || typeof o.ct !== 'string') throw new VaultError('FORMAT', 'bad block');
  const r = { iv: unb64(o.iv), tag: unb64(o.tag), ct: unb64(o.ct) };
  if (r.iv.length !== 12 || r.tag.length !== 16) throw new VaultError('FORMAT', 'bad block sizes');
  return r;
};

// ---------- keys ----------
const newDek = () => crypto.randomBytes(32);
async function wrapDek(dek, secret, kdf = KDF) {
  const salt = crypto.randomBytes(16), kek = await scryptAsync(secret, salt, kdf);
  const w = pack(gcmEncrypt(kek, dek, AAD_WRAP)); kek.fill(0);
  return Object.assign({ salt: b64(salt) }, w);
}
/** Returns the DEK, or throws VaultError('BAD_SECRET') when the password/recovery key is wrong. */
async function unwrapDek(wrap, secret, kdf = KDF) {
  if (!wrap || typeof wrap.salt !== 'string') throw new VaultError('FORMAT', 'bad wrap');
  const kek = await scryptAsync(secret, unb64(wrap.salt), kdf);
  try { return gcmDecrypt(kek, unpack(wrap), AAD_WRAP); }
  catch (e) { throw e.code === 'FORMAT' ? e : new VaultError('BAD_SECRET', 'wrong password'); }
  finally { kek.fill(0); }
}

// ---------- recovery key ----------
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';               // no I, O, 0, 1: nothing to misread when written down
/** 160 random bits shown as 8 groups of 4 characters: ABCD-EFGH-... */
function generateRecoveryKey() {
  const bytes = crypto.randomBytes(32); let s = '';
  for (let i = 0; i < 32; i++) s += B32[bytes[i] & 31];
  return s.match(/.{4}/g).join('-');
}
/** Accepts lowercase / spaces / missing dashes. Returns the canonical key or null. */
function normalizeRecoveryKey(input) {
  const s = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 32 || [...s].some((c) => !B32.includes(c))) return null;
  return s.match(/.{4}/g).join('-');
}

// ---------- the file ----------
/** Parse a data/backup file. Returns {kind:'enc', env} or {kind:'plain', doc}; throws VaultError('FORMAT'). */
function parseFile(text) {
  let j; try { j = JSON.parse(text); } catch (_) { throw new VaultError('FORMAT', 'not valid JSON'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new VaultError('FORMAT', 'unexpected content');
  if (j.alg !== undefined || j.wraps !== undefined) {
    if (j.v !== 2 || j.alg !== 'AES-256-GCM' || !j.wraps || !j.wraps.pw || !j.wraps.rk || !j.enc) throw new VaultError('FORMAT', 'unsupported or damaged envelope');
    checkKdf(j.kdf); unpack(j.enc);
    return { kind: 'enc', env: j };
  }
  return { kind: 'plain', doc: j };
}
const buildEnvelope = (kdf, wraps, encBlock, extra) => JSON.stringify(Object.assign({ app: 'MyMoney', v: 2, alg: 'AES-256-GCM', kdf, wraps, enc: encBlock }, extra || {}));
/** Encrypt a JSON-serialisable payload into a full file string. */
function encryptDoc(dek, header, jsonString, aad = AAD_DATA) {
  return buildEnvelope(header.kdf, header.wraps, pack(gcmEncrypt(dek, Buffer.from(jsonString, 'utf8'), aad)), header.extra);
}
/** Decrypt the payload of a parsed envelope. Throws VaultError('AUTH') if the file was modified or the key is wrong. */
function decryptDoc(dek, env, aad = AAD_DATA) { return gcmDecrypt(dek, unpack(env.enc), aad).toString('utf8'); }

// ---------- attachments (binary) ----------
const encryptBuffer = (dek, buf) => { const e = gcmEncrypt(dek, buf, AAD_DATA); return Buffer.concat([ATT_MAGIC, e.iv, e.tag, e.ct]); };
const isEncryptedBuffer = (b) => b.length > 32 && b.subarray(0, 4).equals(ATT_MAGIC);
function decryptBuffer(dek, b) {
  if (!isEncryptedBuffer(b)) throw new VaultError('FORMAT', 'not encrypted');
  return gcmDecrypt(dek, { iv: b.subarray(4, 16), tag: b.subarray(16, 32), ct: b.subarray(32) }, AAD_DATA);
}
/** Real file type from the first bytes - the extension is never trusted. */
function sniffType(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.length > 8 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (isWebm(b)) return 'audio/webm';                                                       // voice notes (MediaRecorder: WebM / Opus)
  return null;
}

/** WebM / Matroska container (EBML header). */
function isWebm(b) { return b.length > 64 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3; }

/** HEIC / HEIF photo (iPhone): not accepted as an attachment, but recognised so the app can convert it or explain. */
function isHeic(b) { return b.length > 16 && b.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|hevc|hevx|mif1|msf1|heim|heis)$/.test(b.subarray(8, 12).toString('latin1')); }

// ---------- safe files ----------
/**
 * Atomic write: temp file in the same folder -> fsync -> rename. A crash or power cut leaves either the old file or
 * the new file, never a half-written one. Owner-only permissions (0600) on Mac/Linux.
 */
function atomicWrite(file, data) {
  const tmp = file + '.tmp-' + crypto.randomBytes(4).toString('hex');
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  try { fs.renameSync(tmp, file); } catch (e) { try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ } throw e; }
  if (process.platform !== 'win32') {
    try { fs.chmodSync(file, 0o600); const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch (_) { /* best effort */ }
  }
}
/**
 * Overwrite a file with random bytes, flush, then delete it. NOTE: on SSDs / journaling or copy-on-write file systems
 * the old blocks may survive somewhere; full-disk encryption (BitLocker / FileVault) is the real protection.
 */
function secureDelete(file) {
  try {
    const size = fs.statSync(file).size, fd = fs.openSync(file, 'r+');
    try { for (let off = 0; off < size; off += 1 << 20) fs.writeSync(fd, crypto.randomBytes(Math.min(1 << 20, size - off)), 0, Math.min(1 << 20, size - off), off); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.unlinkSync(file);
  } catch (e) { if (e.code !== 'ENOENT') { try { fs.unlinkSync(file); } catch (_) { /* ignore */ } } }
}
/** Read a file with a hard size limit (refuses before reading). */
function readLimited(file, maxBytes) {
  const st = fs.statSync(file);
  if (!st.isFile()) throw new VaultError('FORMAT', 'not a file');
  if (st.size > maxBytes) throw new VaultError('TOO_BIG', 'file too large');
  return fs.readFileSync(file);
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** Is `child` strictly inside `dir`? (path-traversal guard) */
const isInside = (dir, child) => { const r = path.relative(path.resolve(dir), path.resolve(child)); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };

module.exports = {
  KDF, AAD_DATA, AAD_BACKUP, VaultError, checkKdf, scryptAsync, gcmEncrypt, gcmDecrypt, newDek, wrapDek, unwrapDek,
  generateRecoveryKey, normalizeRecoveryKey, parseFile, buildEnvelope, encryptDoc, decryptDoc, encryptBuffer, decryptBuffer,
  isEncryptedBuffer, sniffType, isWebm, isHeic, atomicWrite, secureDelete, readLimited, sha256, isInside, pack, unpack,
};
