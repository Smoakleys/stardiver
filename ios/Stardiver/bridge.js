/* Runs in the iOS app only, before any game script. The game itself never has to know it is in an app:
   - navigator.vibrate(ms or pattern) becomes iPhone haptics (Safari has no vibrate)
   - navigator.wakeLock keeps the screen on through the app
   - every stardiver* save key is copied to a file the system keeps, and put back if the web storage was wiped
   Game code may also call window.SDNative.haptic('light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error'). */
(function () {
  'use strict';
  var port = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.stardiver;
  if (!port) return;
  function post(m) { try { port.postMessage(m); } catch (e) { /* app is closing */ } }

  /* ---------- save copy ---------- */
  var ls = window.localStorage, SP = Storage.prototype, setItem = SP.setItem, removeItem = SP.removeItem, clear = SP.clear;
  function ours() { var o = {}, i, k; for (i = 0; i < ls.length; i++) { k = ls.key(i); if (k.indexOf('stardiver') === 0) o[k] = ls.getItem(k); } return o; }
  var old = window.__sdBackup, restored = false;
  delete window.__sdBackup;
  if (old && !Object.keys(ours()).length) { for (var k in old) setItem.call(ls, k, old[k]); restored = true; }

  var timer = 0;
  function copy() { clearTimeout(timer); timer = 0; post({ save: ours() }); }
  function changed() { if (document.hidden) copy(); else if (!timer) timer = setTimeout(copy, 2000); }   // hidden: iOS may stop us any moment
  SP.setItem = function (k, v) { setItem.call(this, k, v); if (this === ls) changed(); };
  SP.removeItem = function (k) { removeItem.call(this, k); if (this === ls) changed(); };
  SP.clear = function () { clear.call(this); if (this === ls) changed(); };

  /* ---------- haptics ---------- */
  function haptic(kind) { post({ haptic: kind }); }
  function buzz(ms) { haptic(ms <= 12 ? 'light' : ms <= 30 ? 'medium' : 'heavy'); }
  var pending = [];
  function vibrate(p) {
    pending.forEach(clearTimeout); pending = [];
    var a = Array.isArray(p) ? p : [p], at = 0;
    a.forEach(function (ms, i) {
      if (i % 2 === 0 && ms > 0) { if (at) pending.push(setTimeout(buzz, at, ms)); else buzz(ms); }
      at += ms;
    });
    return true;
  }
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });

  /* ---------- screen stays on ---------- */
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: function () {
    post({ awake: true });
    var lock = new EventTarget();
    lock.released = false;
    lock.release = function () {
      if (!lock.released) { lock.released = true; post({ awake: false }); lock.dispatchEvent(new Event('release')); }
      return Promise.resolve();
    };
    return Promise.resolve(lock);
  } } });

  /* ---------- the app lifts its cover once the game has drawn, not when the page has merely loaded ---------- */
  (function up() { if (window.SDUI) requestAnimationFrame(function () { requestAnimationFrame(function () { post({ ready: true }); }); }); else setTimeout(up, 30); })();

  window.SDNative = { haptic: haptic, restored: restored,
    // Settings row (ui.js openSettings). Apple wants the privacy policy reachable inside the app.
    settingsRow: function () {
      return '<div class="stat"><span class="dim">Privacy</span><span><button class="sdh-opt" onclick="location.href=\'https://smoakleys.github.io/stardiver/privacy.html\'">VIEW</button></span></div>';
    } };
})();
