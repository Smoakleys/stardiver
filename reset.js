/* Stardiver: Planet Defense — the reset of everyone's progress (owner: "Let's reset all"). Loaded before every other
   script. On the first load of this build (no save under the new key and no reset mark yet) it removes every stored
   game key: the old save (stardiver_pd_v1), the stats store, the HUD settings and anything else under the stardiver_
   prefix. Only the sound setting (stardiver_audio_v1) is kept. ui.js only reads the new key and accepts only saves of
   format 4, so no old save can come back through a migration. */
(function (root) {
  'use strict';
  var NEW_SAVE = 'stardiver_pd_v4', MARK = 'stardiver_reset_v4', KEEP = { stardiver_audio_v1: 1 };
  function run(ls) {
    if (!ls) return 0;
    if (ls.getItem(NEW_SAVE) !== null || ls.getItem(MARK) !== null) return 0;   // already reset on this device
    var gone = [], i, k;
    for (i = 0; i < ls.length; i++) { k = ls.key(i); if (k && k.indexOf('stardiver') === 0 && !KEEP[k]) gone.push(k); }
    for (i = 0; i < gone.length; i++) ls.removeItem(gone[i]);
    ls.setItem(MARK, '1');
    return gone.length;
  }
  var n = 0;
  try { n = run(root.localStorage); } catch (e) { n = 0; }   // storage blocked: nothing to reset
  root.SDReset = { NEW_SAVE: NEW_SAVE, MARK: MARK, removed: n, run: run };
})(this);
