// Runs before Console paints so a saved light theme never flashes dark.
(function () {
  var theme = 'dark';
  try {
    if (window.localStorage.getItem('malibu-console-theme') === 'light') theme = 'light';
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#F6F9FB' : '#0B1117');
})();
