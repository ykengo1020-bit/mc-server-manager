/* 見た目(ライト/ダーク・アニメーション)を、画面が出る前に決める */
(function () {
  var root = document.documentElement;
  var mqLight = window.matchMedia('(prefers-color-scheme: light)');
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var look = (window.api && window.api.look) || { theme: 'auto', animations: true };
  var pref = look.theme || 'auto';
  var motion = look.animations !== false;
  function resolve(p) { return p === 'light' || p === 'dark' ? p : (mqLight.matches ? 'light' : 'dark'); }
  function applyTheme(p, animate) {
    pref = p || 'auto';
    var next = resolve(pref);
    if (animate && root.dataset.theme !== next && root.dataset.motion !== 'off') {
      root.classList.add('theme-anim');
      clearTimeout(applyTheme.t);
      applyTheme.t = setTimeout(function () { root.classList.remove('theme-anim'); }, 450);
    }
    root.dataset.theme = next;
    root.dataset.themePref = pref;
  }
  function applyMotion(on) { motion = on !== false; root.dataset.motion = motion && !mqReduce.matches ? 'on' : 'off'; }
  applyTheme(pref);
  applyMotion(motion);
  mqLight.addEventListener('change', function () { if (pref === 'auto') applyTheme('auto', true); });
  mqReduce.addEventListener('change', function () { applyMotion(motion); });
  window.mcsmLook = {
    setTheme: function (p) { applyTheme(p, true); },
    setMotion: applyMotion,
    get theme() { return pref; },
    get resolved() { return resolve(pref); },
    get motion() { return root.dataset.motion === 'on'; },
  };
})();
