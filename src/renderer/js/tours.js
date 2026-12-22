/**
 * GUIDED TOURS - edit this file to change a tour.
 * One entry per page (the "view" name). Each step: { sel: 'CSS selector(s) of the part to highlight', k: 'text key' }.
 * The texts live in t-d.js as  'tour.<k>.t'  (title) and  'tour.<k>.d'  (description)  in English / French / Arabic.
 * Several selectors can be given, separated by commas: the first one found on the page is used. A step whose part is not on the
 * screen is skipped. Keep 3 to 5 steps per page. A page that is not listed here gets the generic 3-step tour (see "generic" below).
 */
(function (root) {
  'use strict';
  const CONFIG = {
    // the main tour, after the first login (about 1 minute)
    dashboard: [
      { sel: '.launch-head', k: 'dashboard.1' }, { sel: '.tiles', k: 'dashboard.2' }, { sel: '#add-btn', k: 'dashboard.3' }, { sel: '#bell-btn', k: 'dashboard.4' }, { sel: '#help-btn', k: 'dashboard.5' },
    ],
    transactions: [{ sel: '#view .page-head', k: 'transactions.1' }, { sel: '.tpl-bar, #view .filters, #view .toolbar', k: 'transactions.2' }, { sel: '#view .table-wrap, #view .card', k: 'transactions.3' }],
    accounts: [{ sel: '#view .page-head', k: 'accounts.1' }, { sel: '#view .card', k: 'accounts.2' }, { sel: '#view .grid .card:last-child, #view .card:last-child', k: 'accounts.3' }],
    budget: [{ sel: '#view .page-head', k: 'budget.1' }, { sel: '#view .card', k: 'budget.2' }, { sel: '#view .progress, #view .card:last-child', k: 'budget.3' }],
    goals: [{ sel: '#view .page-head', k: 'goals.1' }, { sel: '#view .card', k: 'goals.2' }, { sel: '#view .progress, #view .card', k: 'goals.3' }],
    debts: [{ sel: '#view .page-head', k: 'debts.1' }, { sel: '#view .card', k: 'debts.2' }],
    invoices: [{ sel: '#view .page-head', k: 'invoices.1' }, { sel: '#view .card', k: 'invoices.2' }, { sel: '#view .page-head .btn.primary', k: 'invoices.3' }],
    reports: [{ sel: '#view .page-head', k: 'reports.1' }, { sel: '#view .card', k: 'reports.2' }, { sel: '[data-act=report-pdf]', k: 'reports.3' }],
    settings: [{ sel: '#view .page-head', k: 'settings.1' }, { sel: '#set-display', k: 'settings.2' }, { sel: '#set-backup', k: 'settings.3' }, { sel: '#set-help', k: 'settings.4' }],
  };
  /** Generic tour for every other page (health, car, documents, ...). Texts use the page name and description. */
  const generic = () => [{ sel: '#view .crumbs, #view .page-head', k: 'gen.1' }, { sel: '#view .page-head .btn.primary, #view .head-actions .btn', k: 'gen.2' }, { sel: '#view .card, #view .tiles', k: 'gen.3' }];
  root.Tours = { CONFIG, generic };
})(typeof window !== 'undefined' ? window : globalThis);
