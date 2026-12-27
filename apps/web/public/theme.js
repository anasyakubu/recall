// Runs before the first paint, so the page never flashes the wrong theme.
(function () {
  var t = 'system';
  try { t = localStorage.getItem('recall:theme') || t; } catch (e) { /* storage is blocked */ }
  var dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
