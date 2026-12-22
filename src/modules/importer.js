/**
 * Import from other apps (pure): CSV / Excel tables -> candidate transactions. Profiles for common money apps are "best effort"
 * (their exports change over time): the wizard always lets the user edit the column mapping.
 * Works in the browser (window.Importer) and in Node (tests).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Importer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const pad = (n) => String(n).padStart(2, '0');
  const fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const FIELDS = ['date', 'amount', 'debit', 'credit', 'type', 'category', 'account', 'note'];

  // ---------------------------------------------------------------- CSV
  function parseTable(text) {
    text = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join('\n');   // lines starting with # are comments (our template)
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = [',', ';', '\t', '|'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c.trim() !== '')) rows.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell); if (row.some((c) => c.trim() !== '')) rows.push(row);
    return { delim, rows: rows.slice(0, 200000).map((r) => r.map((c) => c.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim())) };
  }

  // ---------------------------------------------------------------- numbers and dates
  function parseAmount(s, decimal) {
    if (typeof s === 'number') return s;
    s = String(s == null ? '' : s).trim(); if (!s) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/^-|-$/.test(s) || /^−/.test(s)) { neg = true; }
    s = s.replace(/[−–-]/g, '').replace(/[^\d.,\s']/g, '').replace(/[\s']/g, '');
    if (!/\d/.test(s)) return NaN;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (decimal === 'comma') s = s.replace(/\./g, '').replace(',', '.');
    else if (decimal === 'dot') s = s.replace(/,/g, '');
    else if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc >= 0) s = /,\d{1,2}$/.test(s) && s.indexOf(',') === lc ? s.replace(',', '.') : s.replace(/,/g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? (neg ? -n : n) : NaN;
  }
  const dim = (y, m) => new Date(y, m, 0).getDate();
  /** fmt: 'auto' | 'dmy' | 'mdy' | 'ymd'. Excel serial numbers are accepted. */
  function parseDate(s, fmt) {
    s = String(s == null ? '' : s).trim(); if (!s) return '';
    let y, m, d, x;
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) { const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86400000); return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`; }
    if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
      let a = +x[1], b = +x[2]; y = +x[3]; if (y < 100) y += 2000;
      if (fmt === 'mdy') { m = a; d = b; } else if (fmt === 'dmy' || fmt === 'auto' || !fmt) { d = a; m = b; if (fmt !== 'dmy' && m > 12 && d <= 12) { d = b; m = a; } } else { d = a; m = b; }
    } else return '';
    if (m < 1 || m > 12 || d < 1 || d > dim(y, m)) return '';
    return `${y}-${pad(m)}-${pad(d)}`;
  }

  // ---------------------------------------------------------------- profiles ("best effort", editable mapping)
  // cols: header names (folded, regexes) per field. typeMode: 'sign' | 'column' | 'split'
  const PROFILES = [
    { id: 'mymoney', label: 'MyMoney template', best: false, detect: (h) => h.includes('date') && h.includes('type') && h.includes('amount') && h.includes('category') && h.includes('account') && !h.includes('currency') && !h.includes('payment_type'),
      map: { date: /^date$/, amount: /^amount$/, type: /^type$/, category: /^category$/, account: /^account$/, note: /^note$/ }, typeMode: 'column', dateFmt: 'ymd' },
    { id: 'moneymanager', label: 'Money Manager', best: true, detect: (h) => h.includes('income/expense') && h.includes('category'),
      map: { date: /^date$/, amount: /^(amount|[a-z]{3})$/, type: /^income\/expense$/, category: /^category$/, account: /^account$/, note: /^(note|description)$/ }, typeMode: 'column', dateFmt: 'auto' },
    { id: 'wallet', label: 'Wallet by BudgetBakers', best: true, detect: (h) => h.includes('ref_currency_amount') || (h.includes('payment_type') && h.includes('account')),
      map: { date: /^date$/, amount: /^amount$/, category: /^category$/, account: /^account$/, note: /^note$/, type: /^type$/ }, typeMode: 'sign', dateFmt: 'ymd' },
    { id: 'spendee', label: 'Spendee', best: true, detect: (h) => h.includes('wallet') && h.includes('category name'),
      map: { date: /^date$/, amount: /^amount$/, category: /^category name$/, account: /^wallet$/, note: /^note$/ }, typeMode: 'sign', dateFmt: 'auto' },
    { id: 'monefy', label: 'Monefy', best: true, detect: (h) => h.includes('converted amount') || (h.includes('description') && h.includes('account') && h.includes('category') && h.includes('amount') && h.includes('currency')),
      map: { date: /^date$/, amount: /^amount$/, category: /^category$/, account: /^account$/, note: /^description$/ }, typeMode: 'sign', dateFmt: 'auto' },
    { id: 'bluecoins', label: 'Bluecoins', best: true, detect: (h) => h.includes('item or payee') || h.includes('parent category'),
      map: { date: /^date$/, amount: /^amount$/, type: /^\(?type\)?$/, category: /^category$/, account: /^account$/, note: /^(item or payee|notes)$/ }, typeMode: 'column', dateFmt: 'auto' },
  ];
  const GENERIC = {
    date: /date|jour|fecha|\bday\b|تاريخ/, amount: /^(amount|montant|value|valeur|sum|total|somme|مبلغ|المبلغ)$|amount|montant/, debit: /d[eé]bit|withdraw|sortie|expense out|مدين/, credit: /cr[eé]dit|deposit|entr[eé]e|دائن/,
    type: /^type$|^sens$|income\/expense|nature|operation type/, category: /categ|rubrique|فئة|تصنيف/, account: /account|compte|wallet|portefeuille|حساب/, note: /desc|note|libell|label|memo|detail|payee|title|reference|objet|بيان|ملاحظة/,
  };
  /** Which profile do these header cells look like? -> profile id ('generic' when none). */
  function detectProfile(headRow) {
    const h = headRow.map(fold);
    for (const p of PROFILES) if (p.detect(h)) return p.id;
    return 'generic';
  }
  /** Column index per field (or -1). */
  function autoMap(headRow, profileId) {
    const h = headRow.map(fold), m = {}; FIELDS.forEach((f) => { m[f] = -1; });
    const prof = PROFILES.find((p) => p.id === profileId);
    const src = prof ? prof.map : GENERIC;
    FIELDS.forEach((f) => { if (src[f]) { const i = h.findIndex((x, k) => src[f].test(x) && !Object.values(m).includes(k)); if (i >= 0) m[f] = i; } });
    if (prof) FIELDS.forEach((f) => { if (m[f] < 0 && GENERIC[f]) { const i = h.findIndex((x, k) => GENERIC[f].test(x) && !Object.values(m).includes(k)); if (i >= 0) m[f] = i; } });
    return m;
  }
  const looksHeader = (row) => row.length > 1 && row.filter((c) => c !== '' && !/^[\d\s.,/:+-]+$/.test(c)).length >= Math.ceil(row.length / 2);

  const TYPE_IN = /income|revenu|credit|cr[eé]dit|salary|salaire|deposit|entree|دخل|إيراد/, TYPE_OUT = /expense|d[eé]pense|debit|d[eé]bit|withdraw|sortie|payment|paiement|مصروف|نفقة/, TYPE_TR = /transfer|virement|تحويل/;

  /**
   * rows (with or without a header), mapping {field: index}, opts {header: bool, dateFmt, decimal: 'auto'|'dot'|'comma', typeMode: 'sign'|'column'|'split', positive: 'expense'|'income'}.
   * -> {items: [{date, amount, type, category, account, note, row}], errors: [{row, reason}], transfers}
   */
  function convert(rows, map, opts) {
    opts = opts || {}; const body = opts.header === false ? rows : rows.slice(1), items = [], errors = []; let transfers = 0;
    const g = (r, f) => (map[f] >= 0 && map[f] != null ? (r[map[f]] == null ? '' : r[map[f]]) : '');
    body.forEach((r, k) => {
      const rowNo = k + (opts.header === false ? 1 : 2);
      if (!r || !r.some((c) => String(c).trim() !== '')) return;
      const date = parseDate(g(r, 'date'), opts.dateFmt || 'auto'); if (!date) { errors.push({ row: rowNo, reason: 'date' }); return; }
      let amt, type;
      if (map.debit >= 0 && map.credit >= 0 && (opts.typeMode === 'split' || map.amount < 0 || map.amount == null)) {
        const dv = parseAmount(g(r, 'debit'), opts.decimal), cv = parseAmount(g(r, 'credit'), opts.decimal);
        if (Number.isFinite(dv) && dv !== 0) { amt = Math.abs(dv); type = 'expense'; } else if (Number.isFinite(cv) && cv !== 0) { amt = Math.abs(cv); type = 'income'; } else { errors.push({ row: rowNo, reason: 'amount' }); return; }
      } else {
        const a = parseAmount(g(r, 'amount'), opts.decimal); if (!Number.isFinite(a) || a === 0) { errors.push({ row: rowNo, reason: 'amount' }); return; }
        amt = Math.abs(a);
        const tcell = fold(g(r, 'type'));
        if (opts.typeMode === 'column' && tcell) {
          if (TYPE_TR.test(tcell)) { transfers++; return; }
          type = TYPE_IN.test(tcell) && !TYPE_OUT.test(tcell) ? 'income' : TYPE_OUT.test(tcell) ? 'expense' : (a < 0 ? 'expense' : (opts.positive === 'income' ? 'income' : 'expense'));
        } else if (tcell && TYPE_TR.test(tcell)) { transfers++; return; }
        else if (tcell && (TYPE_IN.test(tcell) || TYPE_OUT.test(tcell)) && opts.typeMode !== 'sign') type = TYPE_IN.test(tcell) && !TYPE_OUT.test(tcell) ? 'income' : 'expense';
        else type = a < 0 ? 'expense' : (opts.positive === 'income' || !opts.positive ? 'income' : 'expense');
        if (opts.typeMode === 'sign' && a > 0 && opts.positive === 'expense') type = 'expense';
      }
      if (amt > 1e9) { errors.push({ row: rowNo, reason: 'amount' }); return; }
      items.push({ date, amount: r2(amt), type, category: String(g(r, 'category')).slice(0, 60), account: String(g(r, 'account')).slice(0, 60), note: String(g(r, 'note')).slice(0, 120), row: rowNo });
    });
    return { items, errors, transfers };
  }

  /** Distinct names found in the file for a field, with the best existing match (exact, then contained) or null. existing: [{id, name}] */
  function nameMap(items, field, existing) {
    const seen = new Map();
    items.forEach((i) => { const n = (i[field] || '').trim(); if (n) seen.set(n, (seen.get(n) || 0) + 1); });
    return Array.from(seen.entries()).sort((a, b) => b[1] - a[1]).map(([name, count]) => {
      const f = fold(name); let hit = existing.find((e) => fold(e.name) === f) || existing.find((e) => fold(e.name).includes(f) || (f.length > 3 && f.includes(fold(e.name)) && fold(e.name).length > 2));
      return { name, count, match: hit ? hit.id : null };
    });
  }
  /** Same day + amount + account + note as something that already exists (or earlier in the same file). */
  function duplicates(items, existing, accountOf) {
    const key = (d, a, acc, n) => [d, Math.round(a * 100), acc, String(n || '').toLowerCase().trim()].join('|');
    const have = new Set(existing.map((t) => key(t.date, t.amount, t.accountId, t.note))), dup = [];
    items.forEach((it, i) => { const k = key(it.date, it.amount, accountOf(it), it.note); if (have.has(k)) dup.push(i); });
    return dup;
  }

  // ---------------------------------------------------------------- Excel (.xlsx) without any library: zip + DecompressionStream
  async function inflateRaw(u8) {
    const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder(), files = {};
    let e = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('NOT_ZIP');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    for (let i = 0; i < n && i < 2000; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
      if (!/^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml)$/.test(name)) continue;
      if (usize > 60 * 1024 * 1024) throw new Error('TOO_BIG');
      const lo = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = u8.subarray(lo, lo + csize);
      files[name] = dec.decode(method === 0 ? data : await inflateRaw(data));
    }
    return files;
  }
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(+c)).replace(/&#x([0-9a-f]+);/gi, (_, c) => String.fromCodePoint(parseInt(c, 16))).replace(/&amp;/g, '&');
  const colIdx = (ref) => { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  /** -> array of rows (strings). Reads the first sheet. Dates stay Excel serial numbers (parseDate understands them). */
  async function readXlsx(buf) {
    const f = await unzip(buf), sheetName = Object.keys(f).filter((k) => /worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/(\d+)\.xml/)[1]) - parseInt(b.match(/(\d+)\.xml/)[1]))[0];
    if (!sheetName) throw new Error('NO_SHEET');
    const sst = [];
    if (f['xl/sharedStrings.xml']) { const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g; let m; while ((m = re.exec(f['xl/sharedStrings.xml']))) sst.push(unesc((m[1].match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || []).map((x) => x.replace(/<[^>]+>/g, '')).join(''))); }
    const rows = [], rre = /<row\b[^>]*>([\s\S]*?)<\/row>/g; let rm;
    while ((rm = rre.exec(f[sheetName])) && rows.length < 200000) {
      const row = [], cre = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let cm;
      while ((cm = cre.exec(rm[1]))) {
        const at = cm[1], ref = (/r="([A-Z]+\d+)"/.exec(at) || [])[1]; if (!ref) continue;
        const t = (/t="(\w+)"/.exec(at) || [])[1], inner = cm[2] || ''; let v = '';
        if (t === 's') v = sst[+((/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1])] || '';
        else if (t === 'inlineStr') v = unesc((inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || []).map((x) => x.replace(/<[^>]+>/g, '')).join(''));
        else v = unesc(((/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1]) || '');
        const ci = colIdx(ref); while (row.length < ci) row.push(''); row[ci] = String(v).trim();
      }
      if (row.some((c) => c !== '')) rows.push(row);
    }
    return rows;
  }

  // ---------------------------------------------------------------- downloadable template (3 languages; lines starting with # are ignored when importing)
  const TPL = {
    en: ['# MyMoney import template. Delete these # lines if you like: they are ignored.', '# Columns: Date (YYYY-MM-DD), Type (income or expense), Amount (positive number), Category, Account, Note.', '# Use the names of your MyMoney categories and accounts, or new names: the import wizard lets you map them.', 'Date,Type,Amount,Category,Account,Note', '2026-01-05,expense,45.50,Groceries,Cash,Weekly shopping', '2026-01-28,income,12000,Salary,Bank,January salary'],
    fr: ['# Modèle d\'import MyMoney. Les lignes commençant par # sont ignorées.', '# Colonnes : Date (AAAA-MM-JJ), Type (income ou expense), Montant (nombre positif), Catégorie, Compte, Note.', '# Utilisez les noms de vos catégories et comptes MyMoney, ou de nouveaux noms : l\'assistant vous laisse les associer.', 'Date,Type,Amount,Category,Account,Note', '2026-01-05,expense,45.50,Courses,Espèces,Courses de la semaine', '2026-01-28,income,12000,Salaire,Banque,Salaire de janvier'],
    ar: ['# قالب الاستيراد في MyMoney. الأسطر التي تبدأ بـ # يتم تجاهلها.', '# الأعمدة: Date (السنة-الشهر-اليوم)، Type (income أو expense)، Amount (رقم موجب)، Category، Account، Note.', '# استعمل أسماء فئاتك وحساباتك في MyMoney أو أسماء جديدة: المعالج يسمح لك بربطها.', 'Date,Type,Amount,Category,Account,Note', '2026-01-05,expense,45.50,مشتريات,نقد,تسوق الأسبوع', '2026-01-28,income,12000,راتب,بنك,راتب يناير'],
  };
  const template = (lang) => (TPL[lang] || TPL.en).join('\r\n') + '\r\n';

  return { parseTable, parseAmount, parseDate, PROFILES, detectProfile, autoMap, looksHeader, convert, nameMap, duplicates, readXlsx, template, FIELDS };
});
