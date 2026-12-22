/**
 * Data health check (pure). scan(d, opts) finds problems and describes each one as a structured item; fix(d, fix) repairs one item
 * by changing the data in place (the app then saves it through the normal commit, so every fix can be undone).
 * Nothing is ever deleted without the user confirming a preview in the UI.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DataCheck = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const GROUPS = ['dup', 'transfer', 'nocat', 'balance', 'future', 'budget', 'att', 'link', 'gold'];
  const OTHER_CATS = new Set(['c_other', 'c_other_income', 'c_misc']);

  /** d: data document. opts: {today, missingAtts: [ids], balanceOf(accountId) -> number}. Returns {groups: [{id, items}], total}. */
  function scan(d, opts) {
    opts = opts || {}; const today = opts.today, ign = new Set(((d.mods && d.mods.check && d.mods.check.ignored) || []));
    const out = {}; GROUPS.forEach((g) => { out[g] = []; });
    const add = (g, key, params, fix) => { if (!ign.has(key)) out[g].push({ key, group: g, params: params || {}, fix: fix || null }); };
    const txs = d.transactions || [], catIds = new Set((d.categories || []).map((c) => c.id)), accIds = new Set((d.accounts || []).map((a) => a.id));
    const txIds = new Set(txs.map((t) => t.id));

    // 1. possible duplicates: same day, amount, type, account, category and note
    const seen = {};
    txs.forEach((t) => {
      if (t.recurringId || t.adjust) return;
      const k = [t.date, t.type, t.amount, t.accountId, t.toAccountId || '', t.categoryId || '', String(t.note || '').trim().toLowerCase()].join('|');
      (seen[k] = seen[k] || []).push(t);
    });
    Object.keys(seen).forEach((k) => { const l = seen[k]; if (l.length > 1) add('dup', 'dup:' + l.map((x) => x.id).sort().join(','), { date: l[0].date, amount: l[0].amount, note: l[0].note || '', n: l.length }, { kind: 'delete', ids: l.slice(1).map((x) => x.id) }); });

    // 2. an expense in one account and an income of the same amount the same day in another: probably one transfer entered twice
    const byDay = {};
    txs.forEach((t) => { if ((t.type === 'expense' || t.type === 'income') && !t.recurringId && !t.adjust && !t.ref && !t.proj) (byDay[t.date + '|' + t.amount] = byDay[t.date + '|' + t.amount] || []).push(t); });
    Object.values(byDay).forEach((l) => {
      const e = l.find((x) => x.type === 'expense'), i = l.find((x) => x.type === 'income' && e && x.accountId !== e.accountId);
      if (e && i && OTHER_CATS.has(e.categoryId) && OTHER_CATS.has(i.categoryId)) add('transfer', 'tr:' + e.id + ',' + i.id, { date: e.date, amount: e.amount }, { kind: 'mergeTransfer', expense: e.id, income: i.id });
    });
    txs.forEach((t) => { if (t.type === 'transfer' && (!t.toAccountId || t.toAccountId === t.accountId || !accIds.has(t.toAccountId))) add('transfer', 'tb:' + t.id, { date: t.date, amount: t.amount }, { kind: 'delete', ids: [t.id] }); });

    // 3. in the generic "other" category although the same note was filed elsewhere before
    const noteCat = {};
    txs.forEach((t) => { if (t.type === 'transfer' || OTHER_CATS.has(t.categoryId) || !t.note) return; const k = t.type + '|' + t.note.trim().toLowerCase(); const m = (noteCat[k] = noteCat[k] || {}); m[t.categoryId] = (m[t.categoryId] || 0) + 1; });
    txs.forEach((t) => {
      if (t.type === 'transfer' || !OTHER_CATS.has(t.categoryId)) return;
      const m = noteCat[t.type + '|' + String(t.note || '').trim().toLowerCase()];
      const best = m && Object.keys(m).sort((a, b) => m[b] - m[a])[0];
      if (best && catIds.has(best)) add('nocat', 'nc:' + t.id, { date: t.date, amount: t.amount, note: t.note, cat: best }, { kind: 'setCat', id: t.id, cat: best });
      else if (!t.note) add('nocat', 'nc:' + t.id, { date: t.date, amount: t.amount, note: '' }, null);
    });

    // 4. unusual balances: negative cash / savings / wallet
    if (opts.balanceOf) (d.accounts || []).forEach((a) => { if (['cash', 'savings', 'wallet'].includes(a.type)) { const b = opts.balanceOf(a.id); if (b < 0) add('balance', 'bal:' + a.id, { acct: a.id, balance: r2(b) }, null); } });

    // 5. future-dated
    txs.forEach((t) => { if (today && t.date > today && !t.recurringId) add('future', 'fu:' + t.id, { date: t.date, amount: t.amount, note: t.note || '' }, { kind: 'setDate', id: t.id, date: today }); });

    // 6. budgets of deleted categories
    Object.keys(d.budgets || {}).forEach((id) => { if (!catIds.has(id)) add('budget', 'bu:' + id, { amount: d.budgets[id] }, { kind: 'dropBudget', id }); });

    // 7. broken attachments (files that are not on disk any more)
    const miss = new Set(opts.missingAtts || []);
    if (miss.size) {
      txs.forEach((t) => { const bad = (t.attachments || []).map((a) => (a && a.id) || a).filter((a) => miss.has(a)); if (bad.length) add('att', 'at:' + t.id, { date: t.date, amount: t.amount, n: bad.length }, { kind: 'dropAtt', tx: t.id, missing: bad }); if (t.voice && miss.has(t.voice)) add('att', 'av:' + t.id, { date: t.date, amount: t.amount, n: 1, voice: true }, { kind: 'dropVoice', tx: t.id }); });
    }

    // 8. links to things that were deleted
    const M = d.mods || {}, goalIds = new Set((d.goals || []).map((g) => g.id)), projIds = new Set((M.projects || []).map((p) => p.id)), childIds = new Set(((M.children && M.children.list) || []).map((c) => c.id));
    const link = (key, what, fix) => add('link', key, { what }, fix);
    (M.projects || []).forEach((p) => { if (p.goalId && !goalIds.has(p.goalId)) link('lp:' + p.id, 'project', { kind: 'clear', path: ['projects', p.id, 'goalId'] }); (p.lines || []).forEach((l) => { const bad = (l.txIds || []).filter((x) => !txIds.has(x)); if (bad.length) link('ll:' + l.id, 'projectLine', { kind: 'clearLineTx', pid: p.id, lid: l.id }); }); });
    (M.chal || []).forEach((c) => { if (c.goalId && !goalIds.has(c.goalId)) link('lc:' + c.id, 'challenge', { kind: 'clear', path: ['chal', c.id, 'goalId'] }); });
    ((M.health && M.health.claims) || []).forEach((c) => { if (c.txId && !txIds.has(c.txId)) link('lh:' + c.id, 'claim', { kind: 'clear', path: ['health', c.id, 'txId'] }); });
    ['fuel', 'maint', 'extra'].forEach((k) => ((M.car && M.car[k]) || []).forEach((f) => { if (f.txId && !txIds.has(f.txId)) link('lf:' + f.id, 'car', { kind: 'clear', path: ['car' + k, f.id, 'txId'] }); }));
    txs.forEach((t) => { if (t.child && !childIds.has(t.child)) link('lt:' + t.id, 'child', { kind: 'clearTx', id: t.id, field: 'child' }); if (t.proj && !projIds.has(String(t.proj).split(':')[0]) && !/^ramadan$/.test(String(t.proj).split(':')[0])) link('lj:' + t.id, 'projectTx', { kind: 'clearTx', id: t.id, field: 'proj' }); });
    ((M.templates && M.templates.list) || []).forEach((x) => { if (!catIds.has(x.categoryId) || !accIds.has(x.accountId)) link('lm:' + x.id, 'template', { kind: 'dropTemplate', id: x.id }); });

    // 9. gold items without karat / grams
    ((d.gold && d.gold.items) || []).forEach((i) => { if (!i.karat || !(i.grams > 0)) add('gold', 'go:' + i.id, { name: i.name || '' }, null); });

    const groups = GROUPS.map((id) => ({ id, items: out[id] })).filter((g) => g.items.length);
    return { groups, total: groups.reduce((s, g) => s + g.items.length, 0) };
  }

  /** Apply one fix in place. Returns a short description key of what changed (for tests / toast). */
  function fix(d, f) {
    const M = d.mods || (d.mods = {});
    switch (f.kind) {
      case 'delete': d.transactions = d.transactions.filter((t) => !f.ids.includes(t.id)); return 'deleted';
      case 'mergeTransfer': {
        const e = d.transactions.find((t) => t.id === f.expense), i = d.transactions.find((t) => t.id === f.income); if (!e || !i) return 'gone';
        d.transactions = d.transactions.filter((t) => t.id !== e.id && t.id !== i.id);
        d.transactions.push({ id: e.id, ts: e.ts, type: 'transfer', amount: e.amount, date: e.date, accountId: e.accountId, toAccountId: i.accountId, note: e.note || i.note || '', method: e.method || 'bank' });
        return 'merged'; }
      case 'setCat': { const t = d.transactions.find((x) => x.id === f.id); if (t) t.categoryId = f.cat; return 'cat'; }
      case 'setDate': { const t = d.transactions.find((x) => x.id === f.id); if (t) t.date = f.date; return 'date'; }
      case 'dropBudget': delete d.budgets[f.id]; return 'budget';
      case 'dropAtt': { const t = d.transactions.find((x) => x.id === f.tx); if (t) t.attachments = (t.attachments || []).filter((a) => !f.missing || !f.missing.includes((a && a.id) || a)); return 'att'; }
      case 'dropVoice': { const t = d.transactions.find((x) => x.id === f.tx); if (t) delete t.voice; return 'voice'; }
      case 'clearTx': { const t = d.transactions.find((x) => x.id === f.id); if (t) delete t[f.field]; return 'clear'; }
      case 'clearLineTx': { const p = (M.projects || []).find((x) => x.id === f.pid), l = p && p.lines.find((x) => x.id === f.lid); const ids = new Set(d.transactions.map((t) => t.id)); if (l) l.txIds = (l.txIds || []).filter((x) => ids.has(x)); return 'clear'; }
      case 'dropTemplate': M.templates.list = M.templates.list.filter((x) => x.id !== f.id); return 'template';
      case 'clear': {
        const [sec, id, field] = f.path;
        const list = sec === 'projects' ? M.projects : sec === 'chal' ? M.chal : sec === 'health' ? M.health.claims : sec === 'carfuel' ? M.car.fuel : sec === 'carmaint' ? M.car.maint : sec === 'carextra' ? M.car.extra : [];
        const it = (list || []).find((x) => x.id === id); if (it) it[field] = ''; return 'clear'; }
      default: return 'none';
    }
  }
  return { scan, fix, GROUPS };
});
