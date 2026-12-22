// Theme switch only. Stores the choice in localStorage of the visitor's own browser; no cookies, no network, no tracking.
(function () {
  var r = document.documentElement, b = document.getElementById('theme');
  try { var s = localStorage.getItem('mm-theme'); if (s === 'light' || s === 'dark') r.setAttribute('data-theme', s); } catch (e) { /* private mode */ }
  if (!b) return;
  b.addEventListener('click', function () {
    var cur = r.getAttribute('data-theme') || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    var next = cur === 'dark' ? 'light' : 'dark'; r.setAttribute('data-theme', next);
    try { localStorage.setItem('mm-theme', next); } catch (e) { /* ignore */ }
  });
})();
