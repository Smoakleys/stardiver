/* Stardiver: Planet Defense — haptics: a short buzz for the moments that matter (never for ordinary kills).
   window.SDHaptics = { available(), on(), toggle(), play(name), handle(evs) }
   Backends: window.SDNative.haptic (the iPhone app, ios/), else navigator.vibrate (Android browsers). iPhone Safari gives web pages
   no haptics, so there available() is false and the settings row stays hidden until the game runs in its native shell.
   A stronger buzz may follow a weaker one at once; an equal or weaker one waits GAP ms, so a busy fight never turns to mush. */
(function (root) {
  'use strict';
  var KEY = 'stardiver_haptics_v1', GAP = 90, enabled = true, lastT = -1e9, lastP = 0;
  try { enabled = root.localStorage.getItem(KEY) !== '0'; } catch (e) { /* storage blocked */ }
  // p: strength order; v: vibrate pattern (ms); n: the native app's name for it
  var B = {
    tap:    { p: 1, v: 8,                 n: 'light' },
    buy:    { p: 1, v: 10,                n: 'light' },
    ready:  { p: 2, v: [12, 50, 12],      n: 'medium' },
    deny:   { p: 2, v: [14, 40, 14],      n: 'warning' },
    good:   { p: 3, v: [14, 50, 24],      n: 'success' },
    hurt:   { p: 3, v: 35,                n: 'medium' },
    heavy:  { p: 4, v: 45,                n: 'heavy' },
    big:    { p: 5, v: [60, 40, 90],      n: 'heavy' },
    fall:   { p: 6, v: [80, 60, 80, 60, 180], n: 'error' }
  };
  function native() { var n = root.SDNative; return n && typeof n.haptic === 'function' ? n : null; }
  function available() { var n = root.navigator; return !!native() || !!(n && typeof n.vibrate === 'function' && n.maxTouchPoints > 0); }
  function play(name) {
    var b = B[name]; if (!b || !enabled || !available()) return;
    if (root.document && root.document.hidden) return;
    var t = Date.now(); if (t - lastT < GAP && b.p <= lastP) return;
    lastT = t; lastP = b.p;
    try {
      var h = native();
      if (h) h.haptic(b.n);
      else root.navigator.vibrate(b.v);
    } catch (e) { /* a buzz never breaks the game */ }
  }
  function route(e) {
    switch (e.k) {
      case 'emp': play('heavy'); break;
      case 'strikeready': play('ready'); break;
      case 'kill': if (e.type === 'super') play('big'); else if (e.boss) play('heavy'); break;
      case 'shielddown': play('hurt'); break;
      case 'zone': if (e.dead) play('heavy'); break;
      case 'upgrade': play(e.tier ? 'good' : 'buy'); break;
      case 'build': play('good'); break;
      case 'overrun': play('fall'); break;
    }
  }
  root.SDHaptics = {
    available: available, on: function () { return enabled; }, play: play,
    toggle: function () { enabled = !enabled; try { root.localStorage.setItem(KEY, enabled ? '1' : '0'); } catch (e) { /* storage blocked */ } if (enabled) play('good'); return enabled; },
    handle: function (evs) { for (var i = 0; i < evs.length; i++) if (evs[i]) route(evs[i]); }
  };
})(typeof window !== 'undefined' ? window : this);
