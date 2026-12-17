(function () {
  try {
    var stored = localStorage.getItem('theme');
    var mode = stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var shouldDark = mode === 'dark' || (mode === 'system' && prefersDark);
    var root = document.documentElement;
    if (shouldDark) {
      root.classList.add('dark');
      root.style.backgroundColor = '#05070f';
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.backgroundColor = '#f8fafc';
      root.style.colorScheme = 'light';
    }
  } catch (e) {
    // Ignore and fall back to default styling.
  }
})();
