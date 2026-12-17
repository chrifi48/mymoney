/**
 * Password rules: minimum length, strength meter, and a block list of the 10,000 most common passwords
 * (src/auth/common-passwords.txt, from SecLists, MIT - see common-passwords.LICENSE).
 * Runs in the main process; the UI asks through IPC so the list is never shipped to the page.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const MIN_LEN = 10, MAX_LEN = 128;
let common = null;
function commonSet() {
  if (!common) common = new Set(fs.readFileSync(path.join(__dirname, 'common-passwords.txt'), 'utf8').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean));
  return common;
}
/** Common even after typical tweaks: case, trailing digits/symbols, leet-speak substitutions. */
function isCommon(pw) {
  const set = commonSet(), low = String(pw).toLowerCase();
  const leet = low.replace(/0/g, 'o').replace(/1/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/@/g, 'a').replace(/\$/g, 's');
  const stripped = (s) => s.replace(/[\d\W_]+$/, '');
  return [low, leet, stripped(low), stripped(leet)].some((v) => v.length >= 4 && set.has(v));
}
/**
 * Strength 0..3 -> weak / medium / strong. Honest estimate (length and variety), not a promise:
 * a long passphrase beats a short "complex" password.
 */
function strength(pw, personal = []) {
  const s = String(pw || ''); if (!s) return { score: 0, label: 'weak', common: false, tooShort: true };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(s)).length;
  const uniq = new Set(s).size;
  let pts = 0;
  if (s.length >= 10) pts++; if (s.length >= 14) pts++; if (s.length >= 18) pts++; if (s.length >= 24) pts++;
  if (classes >= 3) pts++;
  if (uniq < s.length / 2) pts--;
  if (/^(.)\1+$/.test(s) || /(0123|1234|2345|abcd|qwer|azer)/i.test(s)) pts--;
  const isC = isCommon(s), mine = personal.some((p) => p && p.length >= 3 && s.toLowerCase().includes(String(p).toLowerCase()));
  let score = Math.max(0, Math.min(3, pts));
  if (isC || mine) score = 0;
  if (s.length < MIN_LEN) score = Math.min(score, 1);
  return { score, label: ['weak', 'weak', 'medium', 'strong'][score], common: isC, personal: mine, tooShort: s.length < MIN_LEN };
}
/** Returns null when acceptable, otherwise a short error code the UI translates. */
function check(pw, personal = []) {
  if (typeof pw !== 'string' || pw.length < MIN_LEN) return 'short';
  if (pw.length > MAX_LEN) return 'long';
  if (isCommon(pw)) return 'common';
  if (personal.some((p) => p && p.length >= 3 && pw.toLowerCase().includes(String(p).toLowerCase()))) return 'personal';
  return null;
}
module.exports = { MIN_LEN, MAX_LEN, isCommon, strength, check };
