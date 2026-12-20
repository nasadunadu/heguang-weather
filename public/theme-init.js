(function () {
  var d = document.documentElement;
  var mode = 'system';
  var top = null;
  var lastScene = null;
  try {
    var raw = localStorage.getItem('hgtc_settings_v1') || localStorage.getItem('wgfy_settings_v1');
    var p = raw ? JSON.parse(raw) : null;
    if (p && (p.themeMode === 'light' || p.themeMode === 'dark')) {
      mode = p.themeMode;
    }
  } catch (e) {}

  var dark =
    mode === 'dark' ||
    (mode === 'system' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  try {
    var cachedTop = localStorage.getItem('hgtc_last_top_color_' + (dark ? 'dark' : 'light'));
    if (cachedTop && /^#[0-9a-fA-F]{6}$/.test(cachedTop)) {
      top = cachedTop;
    }
    var cachedScene = localStorage.getItem('hgtc_last_scene');
    if (cachedScene && /^\.\/scenes\/[a-z0-9-]+\.jpg$/i.test(cachedScene)) {
      lastScene = cachedScene;
    }
  } catch (e) {}

  var canvas = dark ? '#0E1419' : '#F5F2EB';
  var topColor = top || canvas;

  d.setAttribute('data-theme', dark ? 'xuanmi' : 'xuanzhi');
  d.style.colorScheme = dark ? 'dark' : 'light';
  d.style.backgroundColor = topColor;
  d.style.setProperty('--top-theme-color', topColor);

  var metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas[0].removeAttribute('media');
    metas[0].setAttribute('content', topColor);
    for (var i = 1; i < metas.length; i++) {
      if (metas[i].parentNode) metas[i].parentNode.removeChild(metas[i]);
    }
  } else if (document.head) {
    var m = document.createElement('meta');
    m.setAttribute('name', 'theme-color');
    m.setAttribute('content', topColor);
    document.head.appendChild(m);
  }

  if (lastScene && document.head) {
    try {
      var link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.href = lastScene;
      document.head.appendChild(link);
    } catch (e) {}
  }
})();
