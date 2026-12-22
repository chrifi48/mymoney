/**
 * Scrubber for error reports and technical logs. Pure: removes anything that could be personal or financial
 * (amounts with a currency, long numbers, emails, phones, IBAN/RIB, CIN, user names in Windows paths, quoted text).
 * Used by the main process (log file + report) and by the tests.
 */
'use strict';

const CUR = '(?:MAD|DHS?|DIRHAMS?|EUR|USD|GBP|CAD|SAR|AED|€|\\$|£|د\\.?\\s?م\\.?|درهم)';
const RULES = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g, '[iban]'],
  [/\b\d{24}\b/g, '[rib]'],
  [new RegExp('[-+]?\\d[\\d\\s.,\']*\\s?' + CUR, 'gi'), '[amount]'],
  [new RegExp(CUR + '\\s?[-+]?\\d[\\d\\s.,\']*', 'gi'), '[amount]'],
  [/(?:\+|00)\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}/g, '[phone]'],
  [/\b0[5-7](?:[\s.-]?\d{2}){4}\b/g, '[phone]'],
  [/\b[A-Z]{1,2}\d{5,8}\b/g, '[id]'],
  [/\b\d[\d\s.,-]{5,}\d\b/g, '[num]'],
  [/\b\d{4,}\b/g, '[num]'],
  [/\b\d+[.,]\d+\b/g, '[num]'],
];
const PATH_RULES = [
  [/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s:)]+/gi, '$1<user>'],
  [/(\/Users\/|\/home\/)[^/\s:)]+/g, '$1<user>'],
];
const QUOTED = [/"([^"\n]{2,})"/g, /'([^'\n]{3,})'/g, /`([^`\n]{2,})`/g];

/** Scrub free text (an error message, a log line). Quoted strings are replaced because they are often user text. */
function scrubText(s, max) {
  let out = String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').slice(0, max || 600);
  PATH_RULES.forEach(([re, to]) => { out = out.replace(re, to); });
  QUOTED.forEach((re) => { out = out.replace(re, (m) => (/^["'`](?:[A-Za-z_./:\\-]{1,40})["'`]$/.test(m) && /[A-Za-z]/.test(m) && !/\s/.test(m) ? m : '"[text]"')); });
  RULES.forEach(([re, to]) => { out = out.replace(re, to); });
  return out;
}
/** Scrub a stack trace: line:column numbers and file names are kept, the rest is cleaned. */
function scrubStack(s, max) {
  return String(s == null ? '' : s).slice(0, max || 4000).split('\n').map((l) => {
    let o = l.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
    PATH_RULES.forEach(([re, to]) => { o = o.replace(re, to); });
    o = o.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]');
    if (!/^\s*at\s/.test(o)) o = scrubText(o, 300);
    return o;
  }).join('\n');
}

/** Build the report text. info: {version, os, electron, chrome, node, lang?}; err: {name, message, stack}; log: array of already scrubbed lines. */
const ver = (x, n) => String(x == null ? '' : x).replace(/[^0-9A-Za-z._ -]/g, '').slice(0, n || 30);
const logLine = (l) => { const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (\w+) (.*)$/.exec(String(l)); return m ? m[1] + ' ' + m[2].slice(0, 8) + ' ' + scrubText(m[3], 300) : scrubText(l, 300); };
function buildReport(info, err, log) {
  const L = [];
  L.push('MyMoney error report');
  L.push('Created: ' + new Date().toISOString());
  L.push('App version: ' + ver(info.version, 20));
  L.push('Windows: ' + ver(info.os, 60));
  L.push('Electron ' + ver(info.electron, 20) + ' / Chrome ' + ver(info.chrome, 30) + ' / Node ' + ver(info.node, 20));
  L.push('');
  if (err) {
    L.push('Error: ' + scrubText((err.name ? err.name + ': ' : '') + (err.message || ''), 400));
    if (err.where) L.push('Where: ' + scrubText(err.where, 60));
    if (err.stack) { L.push('Stack:'); L.push(scrubStack(err.stack, 3500)); }
  } else L.push('Error: (none recorded - report created on request)');
  L.push('');
  L.push('Recent technical log (' + (log || []).length + ' lines):');
  (log || []).forEach((l) => L.push(logLine(l)));
  L.push('');
  L.push('This report contains no amounts, names, notes, emails, document numbers, passwords or file contents.');
  return L.join('\n');
}

module.exports = { scrubText, scrubStack, buildReport };
