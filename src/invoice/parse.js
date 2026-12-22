/**
 * Invoice / receipt understanding (pure JavaScript, no DOM, no Electron, no network): takes the lines of text found by the OCR
 * (or read from a text PDF) and finds the merchant, date, total, VAT, due date, facture number ... with a confidence for each.
 * Works for French, Arabic and English (mixed receipts are common in Morocco). Used by the app and by the unit tests.
 *
 *   analyze(lines, { known: [names the user used before], learn: {key: {...}}, today: 'YYYY-MM-DD' }) -> result
 *   result = { type, lang, fields: {...}, conf: {...}, src: { field: lineIndex }, items: [...], warnings: [] }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InvParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- text helpers
  const AR_DIG = '٠١٢٣٤٥٦٧٨٩', FA_DIG = '۰۱۲۳۴۵۶۷۸۹';
  /** Normalise OCR text: Arabic-Indic digits -> 0-9, odd spaces and marks removed. Keeps letters (the OCR may have lost accents). */
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[٠-٩]/g, (c) => AR_DIG.indexOf(c)).replace(/[۰-۹]/g, (c) => FA_DIG.indexOf(c))
      .replace(/٫/g, '.').replace(/٬/g, ',').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
      .replace(/[\u00A0\u2007\u202F\u2009]/g, ' ').replace(/[–—−]/g, '-').replace(/[ \t]+/g, ' ').trim();
  }
  /** Lower-case, no accents, Arabic letters unified: used to compare words. */
  function fold(s) {
    return norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u064B-\u065F\u0640\u0670]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
  }
  const key = (s) => fold(s).replace(/[^a-z0-9\u0600-\u06FF]+/g, '').slice(0, 40);
  const pad = (n) => String(n).padStart(2, '0');
  const realDate = (y, m, d) => { const t = new Date(y, m - 1, d); return y >= 1990 && y <= 2200 && t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null; };
  const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
  const todayStr = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };

  // ---------------------------------------------------------------- amounts
  /** "1 234,50" "1.234,50" "1,234.50" "120.5" "120" -> number (or null). */
  function parseAmount(s) {
    let t = norm(s).replace(/(?<=\d)[Oo](?=[\d.,])/g, '0').replace(/[^\d.,\s-]/g, '').replace(/\s+/g, ' ').trim();
    const neg = /^-/.test(t); t = t.replace(/-/g, '').trim();
    if (!/\d/.test(t)) return null;
    t = t.replace(/(\d) (?=\d{3}(\D|$))/g, '$1');                        // "1 234" -> "1234"
    if (/ /.test(t)) return null;
    const seps = t.match(/[.,]/g) || [], lastC = t.lastIndexOf(','), lastD = t.lastIndexOf('.');
    let dec = -1;
    if (lastC >= 0 && lastD >= 0) dec = Math.max(lastC, lastD);              // both: the last one is the decimal mark
    else if (seps.length === 1) { const p = Math.max(lastC, lastD), after = t.length - p - 1; dec = after === 3 && !/^0/.test(t) ? -1 : p; }
    let v;
    if (dec >= 0) v = Number(t.slice(0, dec).replace(/[.,]/g, '') + '.' + t.slice(dec + 1));
    else v = Number(t.replace(/[.,]/g, ''));
    if (!Number.isFinite(v) || v < 0 || v > 1e8) return null;
    return Math.round(v * 100) / 100 * (neg ? -1 : 1);
  }
  const AMT_RE = /(?<![\d.,])(\d{1,3}(?:[ .,]\d{3})+(?:[.,]\d{1,2})?|\d+[.,]\d{1,2}|\d+)(?![\d]|[.,]\d)/g;
  /** Every money-looking number of a line, left to right. */
  function amountsIn(line) {
    const s = norm(line).replace(/(\d)\s*%/g, ' ').replace(/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/g, ' ').replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
    const out = []; let m; AMT_RE.lastIndex = 0;
    while ((m = AMT_RE.exec(s))) {
      const v = parseAmount(m[1]); if (v == null) continue;
      const bare = /^\d+$/.test(m[1]);
      out.push({ v, text: m[1].trim(), bare, idx: m.index });
    }
    return out;
  }
  const CUR_RE = /(mad|dhs?|درهم|د\.?\s?م)/i;

  // ---------------------------------------------------------------- known merchants (editable by the user through the data: learn / known)
  // [display name, category key, kind, aliases...]  kind: shop | bill
  const KNOWN = [
    ['Lydec', 'bills', 'bill', 'lydec'], ['Redal', 'bills', 'bill', 'redal'], ['Amendis', 'bills', 'bill', 'amendis'],
    ['ONEE', 'bills', 'bill', 'onee', 'office national de l electricite', 'office national de l\'electricite et de l\'eau', 'المكتب الوطني للكهرباء'],
    ['Maroc Telecom', 'bills', 'bill', 'maroc telecom', 'itissalat al-maghrib', 'itissalat al maghrib', 'iam', 'اتصالات المغرب'],
    ['Orange', 'bills', 'bill', 'orange maroc', 'orange'], ['Inwi', 'bills', 'bill', 'inwi', 'انوي'], ['Wana', 'bills', 'bill', 'wana corporate'],
    ['Radeema', 'bills', 'bill', 'radeema'], ['RADEEF', 'bills', 'bill', 'radeef'], ['RAK', 'bills', 'bill', 'radeeo', 'rak'], ['RADEEJ', 'bills', 'bill', 'radeej'],
    ['SRM', 'bills', 'bill', 'srm casablanca', 'srm souss', 'societe regionale multiservices'],
    ['Marjane', 'food', 'shop', 'marjane'], ['Carrefour', 'food', 'shop', 'carrefour'], ['BIM', 'food', 'shop', 'bim stores', 'bim'],
    ["Label'Vie", 'food', 'shop', 'labelvie', 'label vie', "label'vie", 'label’vie'], ['Acima', 'food', 'shop', 'acima'], ['Aswak Assalam', 'food', 'shop', 'aswak assalam', 'aswak'],
    ['Uniprix', 'food', 'shop', 'uniprix'], ['Metro', 'food', 'shop', 'metro cash', 'metro maroc'], ['Atacadao', 'food', 'shop', 'atacadao'],
    ['Afriquia', 'transport', 'shop', 'afriquia'], ['Shell', 'transport', 'shop', 'shell'], ['TotalEnergies', 'transport', 'shop', 'totalenergies', 'total energies', 'total maroc'],
    ['Winxo', 'transport', 'shop', 'winxo'], ['Petrom', 'transport', 'shop', 'petrom'], ['Kitea', 'shopping', 'shop', 'kitea'], ['Ikea', 'shopping', 'shop', 'ikea'],
    ['Decathlon', 'shopping', 'shop', 'decathlon'], ['Electroplanet', 'shopping', 'shop', 'electroplanet'], ['Jumia', 'shopping', 'shop', 'jumia'], ['Zara', 'shopping', 'shop', 'zara'],
    ['Bricoma', 'shopping', 'shop', 'bricoma'], ['Mr Bricolage', 'shopping', 'shop', 'mr bricolage'], ['Glovo', 'food', 'shop', 'glovo'], ['McDonald\'s', 'food', 'shop', 'mcdonald'],
    ['KFC', 'food', 'shop', 'kfc'], ['Pizza Hut', 'food', 'shop', 'pizza hut'], ['Burger King', 'food', 'shop', 'burger king'], ['Starbucks', 'food', 'shop', 'starbucks'],
    ['Paul', 'food', 'shop', 'boulangerie paul'], ['Pharmacie', 'health', 'shop', 'pharmacie', 'pharmacy', 'صيدلية'], ['Clinique', 'health', 'shop', 'clinique', 'laboratoire', 'polyclinique'],
  ];
  const BILL_WORDS = ['kwh', 'consommation', 'releve', 'abonnement', 'echeance', 'date limite', 'numero de contrat', 'n° contrat', 'reference client', 'ref client', 'compteur', 'assainissement', 'forfait', 'fibre', 'internet', 'electricite', 'eau potable', 'redevance', 'index', 'فاتورة الكهرباء', 'فاتورة الماء', 'رقم العقد', 'الاستهلاك', 'الاشتراك', 'الأجل', 'تاريخ الاستحقاق'];
  const SHOP_WORDS = ['ticket', 'caisse', 'especes', 'rendu', 'merci de votre visite', 'a bientot', 'carte bancaire', 'cb', 'tpe', 'article', 'cashier', 'change', 'thank you', 'receipt', 'cash', 'شكرا', 'تذكرة', 'الصندوق', 'نقدا', 'الباقي'];
  const INVOICE_WORDS = ['facture', 'invoice', 'client', 'doit', 'ht', 'conditions de paiement', 'bon de commande', 'bill to', 'فاتورة', 'الزبون', 'العميل'];

  function matchKnown(text, extra) {
    const f = ' ' + fold(text).replace(/[^a-z0-9\u0600-\u06FF' ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    let best = null;
    const test = (name, cat, kind, aliases) => aliases.forEach((a) => {
      const al = fold(a); if (!al) return; const needle = ' ' + al + ' ';
      const pos = f.indexOf(needle); if (pos < 0) return;
      const score = al.length + (pos < 200 ? 3 : 0);
      if (!best || score > best.score) best = { name, cat, kind, score, pos };
    });
    KNOWN.forEach(([name, cat, kind, ...al]) => test(name, cat, kind, al.concat([name])));
    (extra || []).forEach((n) => { const o = typeof n === 'string' ? { name: n, kind: 'user', cat: '' } : n; if (o && typeof o.name === 'string' && o.name.length >= 3) test(o.name, o.cat || '', o.kind === 'bill' || o.kind === 'shop' ? o.kind : 'user', [o.name]); });
    return best;
  }

  // ---------------------------------------------------------------- dates
  const MONTHS = {
    janvier: 1, jan: 1, january: 1, fevrier: 2, fev: 2, feb: 2, february: 2, mars: 3, mar: 3, march: 3, avril: 4, avr: 4, apr: 4, april: 4, mai: 5, may: 5, juin: 6, jun: 6, june: 6,
    juillet: 7, juil: 7, jul: 7, july: 7, aout: 8, aou: 8, aug: 8, august: 8, septembre: 9, sept: 9, sep: 9, september: 9, octobre: 10, oct: 10, october: 10,
    novembre: 11, nov: 11, november: 11, decembre: 12, dec: 12, december: 12,
    يناير: 1, فبراير: 2, مارس: 3, ابريل: 4, أبريل: 4, ماي: 5, مايو: 5, يونيو: 6, يوليوز: 7, يوليو: 7, غشت: 8, اغسطس: 8, شتنبر: 9, سبتمبر: 9, اكتوبر: 10, نونبر: 11, نوفمبر: 11, دجنبر: 12, ديسمبر: 12,
  };
  const monthOf = (w) => MONTHS[fold(w).replace(/\./g, '')] || MONTHS[String(w).replace(/\./g, '')] || null;
  /** All dates of a line: [{date, text, idx, sure}] (dd/mm/yyyy is assumed, as in Morocco; mm/dd is accepted when day>12 can only be the second). */
  function datesIn(line, nowYear) {
    const s = norm(line), out = []; let m;
    const ny = nowYear || new Date().getFullYear();
    const yy = (y) => { y = Number(y); return y < 100 ? (y <= (ny % 100) + 2 ? 2000 + y : 1900 + y) : y; };
    const re1 = /(?<!\d)(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4}|\d{2})(?!\d)/g;
    while ((m = re1.exec(s))) {
      let d = Number(m[1]), mo = Number(m[2]), y = yy(m[3]), sure = m[3].length === 4, dt = realDate(y, mo, d);
      if (!dt && mo > 12 && d <= 12) { dt = realDate(y, d, mo); sure = false; }
      if (dt) out.push({ date: dt, text: m[0], idx: m.index, sure });
    }
    const re2 = /(?<!\d)(\d{4})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})(?!\d)/g;
    while ((m = re2.exec(s))) { const dt = realDate(Number(m[1]), Number(m[2]), Number(m[3])); if (dt) out.push({ date: dt, text: m[0], idx: m.index, sure: true }); }
    const re3 = /(?<!\d)(\d{1,2})\s*(?:er)?\s+([A-Za-zÀ-ÿ\u0600-\u06FF.]{3,10})\.?\s*,?\s*(\d{4}|\d{2})(?!\d)/g;
    while ((m = re3.exec(s))) { const mo = monthOf(m[2]); if (!mo) continue; const dt = realDate(yy(m[3]), mo, Number(m[1])); if (dt) out.push({ date: dt, text: m[0], idx: m.index, sure: m[3].length === 4 }); }
    return out;
  }
  const DUE_KEYS = ['date limite', 'echeance', 'a payer avant', 'payer avant', 'avant le', 'due date', 'payable before', 'pay by', 'date de paiement limite', 'limite de paiement', 'تاريخ الاستحقاق', 'اخر اجل', 'اخر موعد', 'الاجل', 'اجل الاداء', 'اداء قبل'];
  const DATE_KEYS = ['date', 'le ', 'emis', 'emission', 'edite', 'facture du', 'ticket du', 'تاريخ', 'بتاريخ'];

  // ---------------------------------------------------------------- totals
  // priority: higher = more trustworthy. Lines containing a "bad" word are never the total.
  const TOTAL_KEYS = [
    [10, ['net a payer', 'net a regler', 'montant a payer', 'montant a regler', 'total a payer', 'total a regler', 'montant du', 'amount due', 'total due', 'balance due', 'المبلغ الواجب', 'المبلغ المستحق', 'المبلغ الاجمالي للاداء', 'الصافي للاداء', 'الصافي للدفع', 'المبلغ للاداء']],
    [9, ['total ttc', 'montant ttc', 'net ttc', 'ttc a payer', 'grand total', 'total amount', 'total general', 'المجموع العام', 'المجموع شامل', 'اجمالي', 'الاجمالي', 'المبلغ الاجمالي', 'المجموع']],
    [7, ['total', 'montant', 'a payer', 'ttc', 'amount', 'sum', 'مجموع', 'المبلغ']],
  ];
  const TOTAL_BAD = ['sous total', 'sous-total', 'subtotal', 'total ht', 'montant ht', 'hors taxe', 'total tva', 'tva', 'rendu', 'monnaie', 'espece', 'especes', 'recu', 'verse', 'given', 'change', 'remise', 'discount', 'articles', 'nombre', 'qte', 'quantite', 'points', 'cumul', 'solde', 'precedent', 'ancien', 'المتبقي', 'الباقي', 'خصم', 'ضريبة'];
  const hasAny = (f, list) => list.some((k) => f.includes(fold(k)));

  function findTotal(lines, learn) {
    const cands = [];
    const fl = lines.map(fold);
    lines.forEach((ln, i) => {
      const f = fl[i];
      let pr = 0, lab = '';
      TOTAL_KEYS.forEach(([p, ks]) => ks.forEach((k) => { const kk = fold(k); if (f.includes(kk) && p > pr) { pr = p; lab = kk; } }));
      if (learn && learn.totalLabel && f.includes(fold(learn.totalLabel))) { pr = 11; lab = fold(learn.totalLabel); }
      if (!pr) return;
      if (pr < 11 && hasAny(f, TOTAL_BAD) && !/(net a payer|total ttc|montant ttc|a payer|due|المبلغ الواجب)/.test(f)) return;
      let am = amountsIn(ln).filter((a) => !(a.bare && a.v < 1));
      const same = am.length > 0;
      if (!am.length) for (let k = 1; k <= 2 && i + k < lines.length && !am.length; k++) { if (hasAny(fl[i + k], TOTAL_BAD)) break; am = amountsIn(lines[i + k]).filter((a) => !(a.bare && a.v < 1)); }
      if (!am.length) return;
      const decimals = am.filter((a) => !a.bare);
      const pick = (decimals.length ? decimals : am).slice().sort((a, b) => b.v - a.v)[0];
      cands.push({ v: pick.v, line: i, text: pick.text, pr, lab, same, hasCur: CUR_RE.test(ln), pos: i });
    });
    if (cands.length) {
      cands.sort((a, b) => b.pr - a.pr || b.pos - a.pos || b.v - a.v);
      const best = cands[0];
      let conf = best.pr >= 10 ? 0.95 : best.pr >= 9 ? 0.9 : 0.75; if (!best.same) conf -= 0.12; if (best.hasCur) conf += 0.03;
      const rivals = cands.filter((c) => c.pr === best.pr && Math.abs(c.v - best.v) > 0.005 && c.line !== best.line);
      if (rivals.length && best.pr < 10) conf -= 0.18;
      return { v: best.v, line: best.line, text: best.text, label: best.lab, conf: Math.max(0.2, Math.min(0.99, conf)) };
    }
    // last resort: the biggest decimal amount in the bottom half
    let best = null;
    lines.forEach((ln, i) => { if (i < lines.length / 3 || hasAny(fl[i], TOTAL_BAD)) return; amountsIn(ln).filter((a) => !a.bare).forEach((a) => { if (!best || a.v > best.v) best = { v: a.v, line: i, text: a.text }; }); });
    return best ? { v: best.v, line: best.line, text: best.text, label: '', conf: 0.3 } : null;
  }

  // ---------------------------------------------------------------- VAT
  const VAT_RATES = [20, 14, 10, 7];
  function findVat(lines, total) {
    let rate = null, amount = null, line = -1, computed = false;
    const fl = lines.map(fold);
    lines.forEach((ln, i) => {
      const f = fl[i]; if (!/(tva|t\.v\.a|vat|ضريبه|ض\.ق\.م)/.test(f)) return;
      const rm = norm(ln).match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
      const r = rm ? parseAmount(rm[1]) : null;
      if (r != null && VAT_RATES.includes(Math.round(r)) && rate == null) { rate = Math.round(r); line = i; }
      const am = amountsIn(ln).filter((a) => !a.bare || a.v > 100 || /[.,]/.test(a.text));
      if (am.length >= 2 && r != null) {                                  // "20% 100,00 20,00 120,00": base, vat, ttc
        for (let a = 0; a < am.length; a++) for (let b = 0; b < am.length; b++) if (a !== b && Math.abs(am[a].v * r / 100 - am[b].v) < 0.03 + am[a].v * 0.002) { amount = am[b].v; line = i; }
      }
      if (amount == null && am.length) {
        const last = am.filter((a) => !a.bare || a.text !== String(r));
        const cand = last.length ? last[last.length - 1] : null;
        if (cand && (total == null || cand.v < total)) { amount = cand.v; line = i; }
      }
    });
    if (amount == null && rate != null && total) { amount = Math.round((total - total / (1 + rate / 100)) * 100) / 100; computed = true; }
    if (rate == null && amount != null && total && amount < total) {        // guess the rate from the amounts
      const ht = total - amount; const r = (amount / ht) * 100; const near = VAT_RATES.find((x) => Math.abs(x - r) < 0.9); if (near) rate = near;
    }
    if (rate == null && amount == null) return null;
    return { rate, amount, line, computed, conf: computed ? 0.5 : (rate != null && amount != null ? 0.85 : 0.6) };
  }

  // ---------------------------------------------------------------- small fields
  function findPayment(lines) {
    const f = fold(lines.join(' \n '));
    if (/(carte bancaire|\bcb\b|visa|mastercard|\btpe\b|credit card|debit|بطاقه)/.test(f)) return { v: 'card', conf: 0.8 };
    if (/(especes|\bcash\b|liquide|نقدا|نقدي)/.test(f)) return { v: 'cash', conf: 0.8 };
    if (/(virement|cheque|prelevement|bank transfer|تحويل)/.test(f)) return { v: 'bank', conf: 0.75 };
    return null;
  }
  function findNumber(lines) {
    const re = /(?:facture|invoice|fact\b|fact\.|n[°o]|no\b|numero|num[ée]ro|ticket|ref|رقم(?:\s+الفاتورة)?)\s*[:#.\-]?\s*(?:n[°o]\s*)?([A-Z0-9][A-Z0-9\/\-_.]{3,24})/i;
    for (let i = 0; i < lines.length; i++) {
      const s = norm(lines[i]); const f = fold(s);
      if (/(ice|contrat|client|abonne|compteur|telephone|tel\b|gsm|rc\b|if\b|patente|cnss)/.test(f) && !/facture|invoice|فاتوره/.test(f)) continue;
      const m = s.match(re); if (!m) continue;
      const v = m[1].replace(/[.\-_/]+$/, '');
      if (!/\d/.test(v) || /^\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}$/.test(v) || v.length < 4) continue;
      return { v, line: i, conf: /facture|invoice|فاتوره/.test(f) ? 0.85 : 0.6 };
    }
    return null;
  }
  function findIce(lines) {
    for (let i = 0; i < lines.length; i++) {
      const s = norm(lines[i]); if (!/(\bICE\b|التعريف الموحد)/i.test(s)) continue;
      const m = s.replace(/(\d)\s+(?=\d)/g, '$1').match(/(\d{15})/); if (m) return { v: m[1], line: i, conf: 0.9 };
    }
    return null;
  }
  function findContract(lines) {
    for (let i = 0; i < lines.length; i++) {
      const s = norm(lines[i]), f = fold(s);
      if (!/(contrat|abonne|n[°o] client|numero client|reference client|ref client|رقم العقد|رقم الاشتراك|رقم الزبون|customer|account no)/.test(f)) continue;
      const m = s.replace(/(\d)\s+(?=\d)/g, '$1').match(/(\d{6,14})/); if (m) return { v: m[1], line: i, conf: 0.8 };
    }
    return null;
  }
  function findPeriod(lines) {
    for (let i = 0; i < lines.length; i++) {
      const f = fold(lines[i]); if (!/(periode|consommation du|du .* au|mois de|billing period|الفتره|الشهر)/.test(f)) continue;
      const ds = datesIn(lines[i]); if (ds.length >= 2) return { v: ds[0].date + ' → ' + ds[1].date, line: i, conf: 0.8 };
      if (ds.length === 1) return { v: ds[0].date, line: i, conf: 0.5 };
      const m = norm(lines[i]).match(/(?:periode|période|mois de|billing period)\s*[:\-]?\s*(.{3,30})/i); if (m) return { v: m[1].trim().slice(0, 40), line: i, conf: 0.5 };
    }
    return null;
  }
  function findDates(lines, today) {
    const fl = lines.map(fold), all = [];
    lines.forEach((ln, i) => datesIn(ln).forEach((d) => all.push(Object.assign({ line: i, f: fl[i] }, d))));
    const tn = dayNum(today || todayStr());
    const ok = all.filter((d) => dayNum(d.date) >= tn - 365 * 8 && dayNum(d.date) <= tn + 366);
    // due date: a date on (or just under) a "date limite / échéance" line
    let due = null;
    for (const d of ok) {
      const near = [d.f, (fl[d.line - 1] || '')].some((f) => DUE_KEYS.some((k) => f.includes(fold(k))));
      if (near && (!due || d.line < due.line || (d.line === due.line && d.idx > due.idx))) due = d;
    }
    if (!due) for (let i = 0; i < lines.length && !due; i++) {            // label on this line, date on the next
      if (DUE_KEYS.some((k) => fl[i].includes(fold(k)))) { const nx = ok.find((d) => d.line === i + 1); if (nx) due = nx; }
    }
    const rest = ok.filter((d) => !due || d !== due);
    let main = rest.find((d) => DATE_KEYS.some((k) => d.f.includes(fold(k))) && !DUE_KEYS.some((k) => d.f.includes(fold(k))));
    if (!main) main = rest.slice().sort((a, b) => a.line - b.line || a.idx - b.idx)[0];
    const labelled = !!(main && DATE_KEYS.some((k) => main.f.includes(fold(k))));
    return {
      date: main ? { v: main.date, line: main.line, text: main.text, conf: Math.max(0.3, (labelled ? 0.92 : 0.65) - (main.sure ? 0 : 0.15)) } : null,
      due: due ? { v: due.date, line: due.line, text: due.text, conf: Math.max(0.3, 0.9 - (due.sure ? 0 : 0.15)) } : null,
    };
  }

  // ---------------------------------------------------------------- merchant
  const NOT_NAME = ['facture', 'ticket', 'date', 'tel', 'tél', 'fax', 'ice', 'rc ', 'patente', 'adresse', 'bd ', 'boulevard', 'rue ', 'avenue', 'www', 'http', '@', 'caisse', 'merci', 'client', 'cnss', 'if ', 'n°', 'heure', 'casablanca', 'rabat', 'marrakech', 'tanger', 'agadir', 'fes', 'maroc', 'morocco', 'receipt', 'invoice', 'total', 'tva', 'فاتوره', 'تاريخ', 'هاتف'];
  function findMerchant(lines, opts) {
    const head = lines.slice(0, 14).join('\n');
    const learnNames = Object.keys(opts.learn || {}).map((k) => opts.learn[k].name).filter(Boolean);
    const known = matchKnown(head + '\n' + lines.slice(14, 40).join('\n'), (opts.known || []).concat(learnNames));
    if (known) { const li = lines.findIndex((l) => fold(l).includes(fold(known.name)) || /./.test('')); return { v: known.name, line: Math.max(0, li), conf: known.userDefined || known.kind === 'user' ? 0.9 : 0.95, kind: known.kind, cat: known.cat }; }
    for (let i = 0; i < Math.min(lines.length, 8); i++) {
      const raw = norm(lines[i]); const f = fold(raw);
      const letters = (raw.match(/[A-Za-zÀ-ÿ\u0600-\u06FF]/g) || []).length;
      if (letters < 3 || letters < raw.replace(/\s/g, '').length * 0.6) continue;
      if (NOT_NAME.some((k) => f.includes(fold(k)))) continue;
      const clean = raw.replace(/[|_~*#=<>{}\[\]\\]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
      const upper = clean === clean.toUpperCase() && /[A-Z]/.test(clean);
      return { v: clean, line: i, conf: upper ? 0.55 : 0.4, kind: 'guess', cat: '' };
    }
    return null;
  }

  // ---------------------------------------------------------------- line items
  function findItems(lines, totalLine) {
    const out = [], fl = lines.map(fold);
    const stop = (i) => /(total|tva|sous total|rendu|especes|carte|net a payer|montant|ttc|ht\b)/.test(fl[i]);
    for (let i = 0; i < lines.length; i++) {
      if (stop(i)) { if (out.length) break; continue; }
      const s = norm(lines[i]);
      let m = s.match(/^(\d+(?:[.,]\d+)?)\s*[xX*]\s*(.{2,40}?)\s+(\d+[.,]\d{2})$/);          // 2 x BREAD 12,00
      if (m) { out.push({ n: m[2].trim(), q: parseAmount(m[1]) || 1, p: parseAmount(m[3]) }); continue; }
      m = s.match(/^([A-Za-zÀ-ÿ\u0600-\u06FF].{1,38}?)\s+(\d+(?:[.,]\d+)?)\s*[xX*×]\s*(\d+[.,]\d{2})\s+(\d+[.,]\d{2})$/);   // NAME qty unit total
      if (m) { out.push({ n: m[1].trim(), q: parseAmount(m[2]) || 1, p: parseAmount(m[4]) }); continue; }
      m = s.match(/^([A-Za-zÀ-ÿ\u0600-\u06FF][A-Za-zÀ-ÿ\u0600-\u06FF0-9 .'\-\/]{2,38}?)\s+(\d+[.,]\d{2})$/);           // NAME total
      if (m && !/(tel|date|ice|facture)/.test(fold(m[1]))) out.push({ n: m[1].trim(), q: 1, p: parseAmount(m[2]) });
    }
    const clean = out.filter((x) => x.p != null && x.p > 0).slice(0, 30);
    return clean.length >= 2 ? clean : [];
  }

  // ---------------------------------------------------------------- the document type
  function detectType(lines, merchant) {
    const f = fold(lines.join(' \n '));
    const count = (words) => words.reduce((n, w) => n + (f.includes(fold(w)) ? 1 : 0), 0);
    let bill = count(BILL_WORDS) + (merchant && merchant.kind === 'bill' ? 3 : 0);
    let shop = count(SHOP_WORDS) + (merchant && merchant.kind === 'shop' ? 2 : 0);
    let inv = count(INVOICE_WORDS);
    if (/\bfacture\b|\binvoice\b|فاتوره/.test(f)) inv += 1;
    if (/ticket de caisse|caisse|receipt|ticket/.test(f)) shop += 1;
    const scores = [['bill', bill], ['receipt', shop], ['invoice', inv]].sort((a, b) => b[1] - a[1]);
    if (scores[0][1] < 2) return { v: scores[0][1] >= 1 ? scores[0][0] : 'other', conf: scores[0][1] >= 1 ? 0.45 : 0.3 };
    const gap = scores[0][1] - scores[1][1];
    return { v: scores[0][0], conf: Math.min(0.95, 0.55 + gap * 0.12 + scores[0][1] * 0.04) };
  }
  function detectLang(text) {
    const ar = (text.match(/[\u0600-\u06FF]/g) || []).length, la = (text.match(/[A-Za-z]/g) || []).length;
    const fr = (fold(text).match(/\b(le|la|les|de|du|des|et|montant|facture|total|tva|date|merci|client|paiement|payer)\b/g) || []).length;
    if (ar > la * 0.5 && ar > 8) return 'ar';
    return fr >= 2 ? 'fr' : (la > 8 ? 'en' : 'fr');
  }

  // ---------------------------------------------------------------- suggestions, duplicates, learning, anomalies
  const merchantKey = key;
  /** Category key (food, transport, bills, ...) suggested for a merchant; learned choices win. */
  function suggestCategory(name, type, learn) {
    const k = merchantKey(name);
    if (learn && learn[k] && learn[k].cat) return { catId: learn[k].cat, from: 'learned' };
    const kn = matchKnown(name, []); if (kn && kn.cat) return { catKey: kn.cat, from: 'known' };
    if (type === 'bill') return { catKey: 'bills', from: 'type' };
    return { catKey: 'other', from: 'default' };
  }
  /** An invoice that looks like one already stored: same file, same facture number, or same merchant + total + date (+-1 day). */
  function findDuplicate(items, cand) {
    const ck = merchantKey(cand.merchant || '');
    for (const it of items || []) {
      if (cand.hash && it.hash && cand.hash === it.hash) return { item: it, why: 'file' };
      if (cand.number && it.number && fold(cand.number) === fold(it.number) && (!ck || !it.merchant || merchantKey(it.merchant) === ck || true)) return { item: it, why: 'number' };
      if (ck && it.merchant && merchantKey(it.merchant) === ck && cand.total != null && it.total != null && Math.abs(cand.total - it.total) < 0.005 && cand.date && it.date && Math.abs(dayNum(cand.date) - dayNum(it.date)) <= 1) return { item: it, why: 'same' };
    }
    return null;
  }
  /** "Lydec +45% vs average": needs at least 2 earlier bills of the same biller. */
  function billAnomaly(items, cand, minPct) {
    const ck = merchantKey(cand.merchant || ''); if (!ck || !(cand.total > 0)) return null;
    const prev = (items || []).filter((i) => i.type === 'bill' && merchantKey(i.merchant) === ck && i.total > 0 && i.id !== cand.id);
    if (prev.length < 2) return null;
    const avg = prev.reduce((s, i) => s + i.total, 0) / prev.length, pct = Math.round(((cand.total - avg) / avg) * 100);
    return pct >= (minPct || 30) ? { pct, avg: Math.round(avg * 100) / 100, n: prev.length } : null;
  }
  /** What to remember when the user corrected the form: spelling of the merchant, category, account, and the label next to the total. */
  function learnUpdate(learn, o) {
    const out = Object.assign({}, learn || {}); const k = merchantKey(o.merchant || ''); if (!k) return out;
    const old = out[k] || { name: '', cat: '', acct: '', totalLabel: '', n: 0 };
    const next = { name: String(o.merchant).slice(0, 60), cat: o.catId || old.cat, acct: o.acctId || old.acct, totalLabel: o.totalLabel != null ? String(o.totalLabel).slice(0, 30) : old.totalLabel, n: Math.min(9999, (old.n || 0) + 1) };
    out[k] = next;
    const keys = Object.keys(out); if (keys.length > 500) { keys.sort((a, b) => (out[a].n || 0) - (out[b].n || 0)).slice(0, keys.length - 500).forEach((x) => delete out[x]); }
    return out;
  }
  /** The text label (e.g. "net a payer") on the line of the amount the user picked: remembered for next time. */
  function labelOf(lines, lineIdx) {
    const f = fold(lines[lineIdx] || '');
    const all = TOTAL_KEYS.flatMap(([, ks]) => ks).map(fold).sort((a, b) => b.length - a.length);
    return all.find((k) => f.includes(k)) || '';
  }

  // ---------------------------------------------------------------- the main entry
  function analyze(input, opts) {
    opts = opts || {};
    const lines = (Array.isArray(input) ? input : String(input || '').split(/\r?\n/)).map((l) => norm(l)).filter((l) => l.length > 0);
    const text = lines.join('\n');
    const learnAll = opts.learn || {};
    const merchant = findMerchant(lines, opts);
    const learn = merchant ? learnAll[merchantKey(merchant.v)] : null;
    const total = findTotal(lines, learn);
    const type = detectType(lines, merchant);
    const dts = findDates(lines, opts.today);
    const vat = findVat(lines, total && total.v);
    const pay = findPayment(lines), num = findNumber(lines), ice = findIce(lines);
    const isBill = type.v === 'bill';
    const contract = isBill ? findContract(lines) : null, period = isBill ? findPeriod(lines) : null;
    const items = type.v === 'receipt' || type.v === 'invoice' ? findItems(lines, total && total.line) : [];
    const fields = {
      merchant: merchant ? merchant.v : '', date: dts.date ? dts.date.v : '', total: total ? total.v : null, vatRate: vat ? vat.rate : null, vatAmount: vat ? vat.amount : null,
      payment: pay ? pay.v : '', number: num ? num.v : '', ice: ice ? ice.v : '', due: isBill && dts.due ? dts.due.v : (dts.due ? dts.due.v : ''),
      period: period ? period.v : '', contract: contract ? contract.v : '', catKey: merchant && merchant.cat ? merchant.cat : '',
    };
    const conf = {
      type: type.conf, merchant: merchant ? merchant.conf : 0, date: dts.date ? dts.date.conf : 0, total: total ? total.conf : 0, vat: vat ? vat.conf : 0,
      payment: pay ? pay.conf : 0, number: num ? num.conf : 0, ice: ice ? ice.conf : 0, due: dts.due ? dts.due.conf : 0, period: period ? period.conf : 0, contract: contract ? contract.conf : 0,
    };
    // cross-check: items add up to the total -> the total is surely right
    if (items.length >= 2 && total) { const sum = items.reduce((s, x) => s + x.p, 0); if (Math.abs(sum - total.v) < 0.05 + total.v * 0.001) conf.total = Math.min(0.99, conf.total + 0.1); }
    const src = {}; const put = (k, o) => { if (o && o.line != null && o.line >= 0) src[k] = { line: o.line, text: o.text || '' }; };
    put('merchant', merchant && { line: merchant.line, text: merchant.v }); put('date', dts.date); put('total', total); put('due', dts.due); put('vat', vat); put('number', num && { line: num.line, text: num.v }); put('ice', ice && { line: ice.line, text: ice.v });
    put('contract', contract && { line: contract.line, text: contract.v }); put('period', period && { line: period.line });
    const warnings = [];
    if (!total) warnings.push('no-total'); if (!fields.date) warnings.push('no-date'); if (!fields.merchant) warnings.push('no-merchant');
    if (isBill && !fields.due) warnings.push('no-due');
    return { type: type.v, lang: detectLang(text), fields, conf, src, items, warnings, totalLabel: total ? total.label : '', text };
  }

  return { analyze, norm, fold, parseAmount, amountsIn, datesIn, merchantKey, suggestCategory, findDuplicate, billAnomaly, learnUpdate, labelOf, matchKnown, KNOWN, realDate, dayNum };
});
