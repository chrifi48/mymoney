/**
 * E-mail texts for notifications (subject, plain text, HTML) in the app language; Arabic is right-to-left.
 * No external images, no links, no tracking. Private by default (no amounts, no names).
 * Sent through the existing queue / Gmail module (src/auth/mailer.js).
 */
'use strict';
const Cat = require('./catalog');

const FOOT = {
  en: 'You get this e-mail because e-mail notifications are ON. Change it in MyMoney > Settings > Notifications.',
  fr: 'Vous recevez cet e-mail car les notifications par e-mail sont activées. Modifiez-le dans MyMoney > Réglages > Notifications.',
  ar: 'تصلك هذه الرسالة لأن الإشعارات بالبريد مفعّلة. يمكنك تغييرها من MyMoney > الإعدادات > الإشعارات.',
};
const DIGEST = { en: 'Your MyMoney digest', fr: 'Votre résumé MyMoney', ar: 'ملخص MyMoney' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function wrap(l, title, lines, when) {
  l = Cat.lang(l); const dir = l === 'ar' ? 'rtl' : 'ltr', date = new Intl.DateTimeFormat(l, { dateStyle: 'full', timeStyle: 'short' }).format(when || new Date());
  const text = `${title}\n\n${lines.join('\n')}\n\n${date}\n\n${FOOT[l]}\n`;
  const html = `<!DOCTYPE html><html lang="${l}" dir="${dir}"><body style="font-family:Segoe UI,Arial,sans-serif;color:#111827;line-height:1.5;max-width:520px;margin:0 auto;padding:16px">`
    + `<h2 style="margin:0 0 12px">MyMoney</h2><p style="font-weight:600;margin:0 0 8px">${esc(title)}</p>${lines.map((x) => `<p style="margin:0 0 8px">${esc(x)}</p>`).join('')}`
    + `<p style="margin:12px 0;color:#6b7280;font-size:13px">${esc(date)}</p><p style="margin:0;color:#6b7280;font-size:13px">${esc(FOOT[l])}</p></body></html>`;
  return { subject: `MyMoney: ${title}`, text, html };
}
/** One notification. detailed=false -> private text. */
function item(type, l, params, detailed, fmt) {
  const r = Cat.render(type, l, detailed ? 'f' : 'p', params, fmt);
  return wrap(l, r.title, [r.body], new Date());
}
/** Several notifications in one e-mail: [{type, n}] -> "3 bills due this week" ... */
function digest(items, l) {
  const lines = items.map((x) => { const r = Cat.render(x.type, l, 'p', { n: x.n, days: '' }); return x.n > 1 ? r.group : r.title; });
  return wrap(l, DIGEST[Cat.lang(l)], lines, new Date());
}
module.exports = { item, digest, wrap };
