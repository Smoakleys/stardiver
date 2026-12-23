/* Stardiver: Planet Defense — audio.
   Every sound is synthesized with the Web Audio API (oscillators, filtered noise, envelopes): no files, no fetches.
   window.SDAudio = { handle(events, state), unlock(), toggle(), setMuted(b), isMuted(), setVolume(v), getVolume(),
                      preview(), onChange(fn), stats() }
   handle() is called once per frame with that frame's sim events. It never throws, and it does nothing
   (cheaply) when Web Audio is missing, the context is still locked, or sound is muted.
   Mix rules: per-sound rate limits (min gap + token bucket + per-frame cap), a global voice cap with priorities,
   density ducking (a sound that repeats a lot gets quieter per hit), random pitch/gain, stereo pan from screen x,
   a master compressor and a gentle master level. */
(function (root) {
  'use strict';

  var KEY = 'stardiver_audio_v1';
  var AC = root.AudioContext || root.webkitAudioContext || null;
  var settings = { on: true, vol: 0.5 };     // default: sound on, modest level
  var listeners = [];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function vary(v, amt) { return v * (1 + (Math.random() * 2 - 1) * amt); }

  /* ---------- settings ---------- */
  (function load() {
    try {
      var raw = root.localStorage && root.localStorage.getItem(KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o.on === 'boolean') settings.on = o.on;
        if (o && typeof o.vol === 'number' && isFinite(o.vol)) settings.vol = clamp(o.vol, 0, 1);
      }
    } catch (e) { /* storage blocked or bad JSON: keep defaults */ }
  })();
  function saveSettings() {
    try { if (root.localStorage) root.localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* blocked */ }
  }
  function notify() {
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](settings.on, settings.vol); } catch (e) { /* ignore */ } }
  }

  /* ---------- graph ---------- */
  var ctx = null, master = null, comp = null, sfx = null, hero = null, verbIn = null, padOut = null, noiseBuf = null, dead = !AC;
  var hasPan = false;
  function masterLevel() { return settings.on ? 1.8 * Math.pow(settings.vol, 1.6) : 0; }   // the limiter after it keeps full volume clean

  function build() {
    if (ctx || dead) return !!ctx;
    try {
      // iOS 16.4+: mix with the player's music and respect the silent switch, like a game should
      try { if (root.navigator && root.navigator.audioSession) root.navigator.audioSession.type = 'ambient'; } catch (e) { /* ignore */ }
      ctx = new AC();
      hasPan = typeof ctx.createStereoPanner === 'function';
      master = ctx.createGain(); master.gain.value = masterLevel();
      var tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 9500; tone.Q.value = 0.5;   // takes the edge off
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.knee.value = 14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.28;
      sfx = ctx.createGain(); sfx.gain.value = 1;
      // everything passes a soft clipper first: it rounds off peaks and gives the low thumps overtones, which is all a phone speaker can play of them
      var drive = ctx.createWaveShaper(), n = 1025, cu = new Float32Array(n);
      for (var q = 0; q < n; q++) cu[q] = Math.tanh((q / (n - 1) * 2 - 1) * 2.4) / Math.tanh(2.4);
      drive.curve = cu;
      hero = ctx.createGain(); hero.gain.value = 1;   // the big moments skip the sfx bus, which dips under them (duck)
      var lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -6; lim.knee.value = 3; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
      sfx.connect(drive); hero.connect(drive); drive.connect(comp); comp.connect(tone); tone.connect(master); master.connect(lim); lim.connect(ctx.destination);
      // shared white-noise buffer (2 s, mono)
      var len = Math.floor(ctx.sampleRate * 2);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // small synthetic hall: decaying stereo noise impulse
      try {
        var cv = ctx.createConvolver(), il = Math.floor(ctx.sampleRate * 2.4), ir = ctx.createBuffer(2, il, ctx.sampleRate);
        for (var c = 0; c < 2; c++) {
          var ch = ir.getChannelData(c);
          for (var j = 0; j < il; j++) { var k = j / il; ch[j] = (Math.random() * 2 - 1) * Math.pow(1 - k, 3.2) * (j < 60 ? j / 60 : 1); }
        }
        cv.buffer = ir;
        var vOut = ctx.createGain(); vOut.gain.value = 0.32;
        var vLp = ctx.createBiquadFilter(); vLp.type = 'lowpass'; vLp.frequency.value = 4200;
        verbIn = ctx.createGain(); verbIn.gain.value = 1;
        verbIn.connect(cv); cv.connect(vLp); vLp.connect(vOut); vOut.connect(comp);
      } catch (e) { verbIn = null; }
      // ambient bed goes after the compressor so big fights do not make it pump
      padOut = ctx.createGain(); padOut.gain.value = 0; padOut.connect(tone);
      return true;
    } catch (e) {
      ctx = null; dead = true;
      return false;
    }
  }

  /* ---------- unlock (iOS needs a gesture) ---------- */
  var padStarted = false;
  function unlock() {
    if (!settings.on || dead) return;
    if (!ctx && !build()) return;
    try {
      if (ctx.state !== 'running' && ctx.resume) { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); }
      // a silent one-sample buffer, played inside the gesture, is what wakes old iOS Safari
      var b = ctx.createBuffer(1, 1, ctx.sampleRate), src = ctx.createBufferSource();
      src.buffer = b; src.connect(ctx.destination); src.start(0);
    } catch (e) { /* ignore */ }
    if (!padStarted) startPad();
  }
  function onGesture() { if (settings.on && !dead && (!ctx || ctx.state !== 'running')) unlock(); }
  try {
    ['pointerdown', 'touchstart', 'touchend', 'mousedown', 'keydown', 'click'].forEach(function (n) {
      root.addEventListener(n, onGesture, true);
    });
  } catch (e) { /* no window events */ }
  try {
    if (root.document) root.document.addEventListener('visibilitychange', function () {
      if (!ctx) return;
      try {
        if (root.document.hidden) { if (ctx.suspend) ctx.suspend().catch(function () {}); }
        else if (settings.on && ctx.resume) ctx.resume().catch(function () {});
      } catch (e) { /* ignore */ }
    });
  } catch (e) { /* ignore */ }

  function running() { return !!(ctx && settings.on && ctx.state === 'running'); }

  /* ---------- node helpers ---------- */
  // per-sound output: gain -> (pan) -> sfx bus, plus optional reverb send. Disconnected after `life` seconds.
  var bus = null;   // where the sound being built goes: sfx, or hero for the big moments
  function out(g, pan, wet, life) {
    var gn = ctx.createGain(); gn.gain.value = g;
    var dst = gn;
    if (hasPan && pan) { var pn = ctx.createStereoPanner(); pn.pan.value = clamp(pan, -1, 1); gn.connect(pn); dst = pn; }
    dst.connect(bus);
    if (wet > 0 && verbIn) { var w = ctx.createGain(); w.gain.value = wet; dst.connect(w); w.connect(verbIn); }
    setTimeout(function () { try { gn.disconnect(); if (dst !== gn) dst.disconnect(); } catch (e) { /* ignore */ } }, (life + 0.6) * 1000);
    return gn;
  }
  function env(dest, t, a, peak, d) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(dest);
    return g;
  }
  function osc(type, f0, f1, t, dur, dest, glide) {
    var o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f0), t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + (glide || dur));
    o.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, dest) {
    var n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    n.connect(dest); n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
    return n;
  }
  function filt(type, f, q, dest) {
    var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; b.connect(dest);
    return b;
  }
  function sweep(param, t, v0, v1, dur) { param.setValueAtTime(v0, t); param.exponentialRampToValueAtTime(Math.max(1, v1), t + dur); }

  // a bell-ish note: sine + a quiet inharmonic partial
  function bell(o, t, f, a, d, g, bright) {
    osc('sine', f, 0, t, a + d, env(o, t, a, g, d));
    osc('triangle', f * 2, 0, t, a + d * 0.6, env(o, t, a, g * 0.25, d * 0.6));
    if (bright) osc('sine', f * 2.76, 0, t, a + d * 0.4, env(o, t, a, g * 0.18, d * 0.4));
  }
  // a dull low thud; the quieter 2x partial keeps it audible on phone speakers that cannot play the fundamental
  function thump(o, t, f0, f1, d, g) {
    osc('sine', f0, f1, t, d, env(o, t, 0.004, g, d), d * 0.8);
    osc('triangle', f0 * 2, f1 * 2, t, d * 0.5, env(o, t, 0.003, g * 0.3, d * 0.45), d * 0.4);
  }
  // filtered noise burst
  function hiss(o, t, type, f0, f1, q, a, d, g) {
    var f = filt(type, f0, q, env(o, t, a, g, d));
    if (f1 && f1 !== f0) sweep(f.frequency, t, f0, f1, a + d);
    noise(t, a + d, f);
  }

  /* ---------- sounds ---------- */
  // each: fn(t, g, pan, e) -> builds nodes; life = seconds until it can be disconnected
  var S = {};
  function def(key, o) { o.key = key; o.frame = o.frame || 2; o.burst = o.burst || 2; o.prio = o.prio || 0; S[key] = o; }

  def('mortar', { gap: 0.07, rate: 7, burst: 3, prio: 1, life: 0.35, fn: function (t, g, p) {
    var o = out(g, p, 0.08, 0.35), k = vary(1, 0.08);
    thump(o, t, 118 * k, 42 * k, 0.22, 0.55);
    hiss(o, t, 'lowpass', 420, 160, 0.8, 0.003, 0.08, 0.22);
  } });
  def('crump', { gap: 0.05, rate: 8, burst: 3, prio: 1, life: 0.5, fn: function (t, g, p, e) {
    var big = !!(e && e.big), o = out(g, p, big ? 0.22 : 0.1, 0.5), k = vary(big ? 0.8 : 1, 0.12);
    hiss(o, t, 'lowpass', 900 * k, 180, 0.7, 0.004, big ? 0.38 : 0.2, big ? 0.38 : 0.24);
    thump(o, t, 86 * k, 36, big ? 0.36 : 0.2, big ? 0.42 : 0.24);
  } });
  def('chain', { gap: 0.04, rate: 8, burst: 3, prio: 0, life: 0.3, fn: function (t, g, p) {
    var o = out(g, p, 0.06, 0.3), k = vary(1, 0.15);
    hiss(o, t, 'bandpass', 1300 * k, 500, 1.2, 0.002, 0.12, 0.2);
    thump(o, t, 160 * k, 70, 0.1, 0.14);
  } });
  def('railgun', { gap: 0.12, rate: 4, burst: 2, prio: 2, life: 0.75, fn: function (t, g, p) {
    var o = out(g, p, 0.26, 0.75), k = vary(1, 0.05), tc = t + 0.11;
    // charge whine
    var bp = filt('bandpass', 900, 5, env(o, t, 0.07, 0.07, 0.06));
    sweep(bp.frequency, t, 700 * k, 2600 * k, 0.12);
    osc('sawtooth', 480 * k, 2400 * k, t, 0.13, bp);
    // crack
    hiss(o, tc, 'highpass', 2200, 1200, 0.8, 0.001, 0.09, 0.34);
    osc('triangle', 2100 * k, 140, tc, 0.09, env(o, tc, 0.001, 0.12, 0.08), 0.07);
    thump(o, tc, 110 * k, 38, 0.38, 0.3);
  } });
  def('rhit', { gap: 0.08, rate: 6, burst: 2, prio: 0, life: 0.2, fn: function (t, g, p) {
    var o = out(g, p, 0.05, 0.2);
    hiss(o, t, 'bandpass', vary(3400, 0.15), 0, 3, 0.001, 0.05, 0.1);
    osc('sine', vary(1900, 0.1), 0, t, 0.08, env(o, t, 0.001, 0.035, 0.07));
  } });
  def('pew', { gap: 0.045, rate: 8, burst: 3, prio: 0, life: 0.12, fn: function (t, g, p) {
    var o = out(g, p, 0, 0.12), k = vary(1, 0.12);
    var lp = filt('lowpass', 2600, 0.7, env(o, t, 0.002, 0.03, 0.05));
    osc('square', 1500 * k, 650 * k, t, 0.06, lp, 0.05);
  } });
  def('pop', { gap: 0.022, rate: 14, burst: 4, frame: 3, prio: 1, life: 0.2, fn: function (t, g, p) {
    var o = out(g, p, 0.05, 0.2), k = vary(1, 0.18);
    hiss(o, t, 'bandpass', 1500 * k, 700 * k, 1.1, 0.002, 0.07, 0.16);
    osc('sine', 560 * k, 170 * k, t, 0.07, env(o, t, 0.001, 0.08, 0.06), 0.06);
  } });
  def('popmid', { gap: 0.04, rate: 8, burst: 3, prio: 1, life: 0.3, fn: function (t, g, p) {
    var o = out(g, p, 0.1, 0.3), k = vary(1, 0.14);
    hiss(o, t, 'lowpass', 1600 * k, 300, 0.8, 0.002, 0.16, 0.22);
    thump(o, t, 190 * k, 60, 0.16, 0.2);
  } });
  def('boomsm', { gap: 0.08, rate: 4, burst: 2, prio: 2, life: 0.8, fn: function (t, g, p) {
    var o = out(g, p, 0.22, 0.8), k = vary(1, 0.1);
    hiss(o, t, 'lowpass', 1100 * k, 140, 0.7, 0.004, 0.5, 0.34);
    thump(o, t, 92 * k, 32, 0.5, 0.42);
    hiss(o, t + 0.05, 'bandpass', 2600, 1200, 1.5, 0.01, 0.25, 0.05);   // crackle tail
  } });
  def('boom', { hero: 0.45, gap: 0.25, rate: 3, burst: 2, prio: 3, life: 2.2, fn: function (t, g, p, e) {
    var sup = e && e.type === 'super', o = out(g, p, sup ? 0.5 : 0.42, sup ? 3.2 : 2.2), k = vary(1, 0.05);
    var d = sup ? 2.6 : 1.5;
    thump(o, t, 66 * k, 26, d, 0.62);
    hiss(o, t, 'lowpass', 1500, 90, 0.7, 0.006, d * 0.9, 0.5);
    hiss(o, t, 'bandpass', 420, 200, 1.2, 0.004, 0.35, 0.3);
    hiss(o, t + 0.2, 'lowpass', 300, 80, 0.7, 0.3, d * 0.7, 0.14);   // rolling rumble
    if (sup) {
      var lp = filt('lowpass', 900, 1, env(o, t + 0.05, 0.02, 0.06, 2.2));
      osc('sawtooth', 220, 104, t + 0.05, 2.3, lp);
      osc('sawtooth', 233, 110, t + 0.05, 2.3, lp);
    }
  } });
  def('thud', { gap: 0.09, rate: 5, burst: 3, prio: 1, life: 0.45, fn: function (t, g, p, e) {
    var heavy = e && (e.k === 'impact' && e.type !== 'mite' || e.k === 'bomb'), o = out(g, p, 0.1, 0.45), k = vary(heavy ? 0.8 : 1, 0.1);
    thump(o, t, 95 * k, 38, heavy ? 0.34 : 0.2, heavy ? 0.42 : 0.24);
    hiss(o, t, 'lowpass', 600, 150, 0.7, 0.003, heavy ? 0.24 : 0.12, heavy ? 0.22 : 0.12);
  } });
  def('crumble', { hero: 0.4, gap: 0.4, rate: 2, burst: 2, prio: 3, life: 1.4, fn: function (t, g, p) {
    var o = out(g, p, 0.35, 1.4);
    thump(o, t, 70, 28, 1.0, 0.5);
    hiss(o, t, 'lowpass', 700, 110, 0.7, 0.01, 1.1, 0.36);
    for (var i = 0; i < 4; i++) hiss(o, t + 0.12 + i * rnd(0.08, 0.16), 'bandpass', rnd(500, 1100), 0, 1.5, 0.004, 0.12, 0.08);
  } });
  def('shimmer', { gap: 0.07, rate: 4, burst: 3, prio: 1, life: 0.4, fn: function (t, g, p) {
    var o = out(g, p, 0.3, 0.4);
    hiss(o, t, 'bandpass', vary(4200, 0.15), 2600, 2.2, 0.002, 0.14, 0.09);
    for (var i = 0; i < 3; i++) osc('sine', rnd(1700, 3300), 0, t, 0.3, env(o, t, 0.003, 0.03, rnd(0.15, 0.3)));
  } });
  def('shielddown', { hero: 0.3, gap: 0.5, rate: 2, burst: 1, prio: 3, life: 1.3, fn: function (t, g) {
    var o = out(g, 0, 0.4, 1.3);
    thump(o, t, 150, 38, 0.55, 0.5);
    hiss(o, t, 'lowpass', 1000, 120, 0.7, 0.004, 0.4, 0.3);
    osc('sine', 980, 260, t, 0.8, env(o, t, 0.01, 0.07, 0.75), 0.75);
    osc('sine', 1320, 330, t, 0.7, env(o, t, 0.01, 0.04, 0.6), 0.6);
  } });
  def('shieldup', { gap: 0.5, rate: 2, burst: 1, prio: 2, life: 1.6, fn: function (t, g) {
    var o = out(g, 0, 0.5, 1.6), n = [659.25, 987.77, 1318.5];
    for (var i = 0; i < n.length; i++) bell(o, t + i * 0.07, n[i], 0.01, 0.9, 0.07, true);
    hiss(o, t, 'bandpass', 2000, 6000, 2, 0.15, 0.3, 0.03);
  } });
  def('warpin', { gap: 0.6, rate: 2, burst: 1, prio: 3, life: 3.6, fn: function (t, g, p, e) {
    var sup = e && e.type === 'super', L = sup ? 2.6 : 1.7, o = out(g, p * 0.5, 0.5, L + 1.2);
    // rising swell: sweeping band of noise + low detuned saws opening up
    var nb = filt('bandpass', 200, 1.6, env(o, t, L, 0.16, 0.7)); sweep(nb.frequency, t, 180, sup ? 1400 : 1900, L);
    noise(t, L + 0.8, nb);
    var lp = filt('lowpass', 140, 2, env(o, t, L * 0.9, 0.12, 0.9)); sweep(lp.frequency, t, 140, sup ? 700 : 1000, L);
    var f = sup ? 41.2 : 55;
    osc('sawtooth', f, 0, t, L + 1, lp); osc('sawtooth', f * 1.006, 0, t, L + 1, lp); osc('sawtooth', f * (sup ? 1.06 : 1.5), 0, t, L + 1, lp);
    // arrival
    thump(o, t + L, sup ? 58 : 70, 28, sup ? 1.1 : 0.7, sup ? 0.55 : 0.42);
    hiss(o, t + L, 'lowpass', 900, 100, 0.7, 0.005, 0.6, 0.2);
  } });
  // first-sighting enemy intro (intro.js): one soft low whoosh that settles into a quiet thump, nothing loud
  def('intro', { gap: 1, rate: 1, burst: 1, prio: 3, life: 1.8, fn: function (t, g, p) {
    var o = out(g, p * 0.4, 0.45, 1.8);
    hiss(o, t, 'lowpass', 160, 900, 1.2, 0.55, 0.6, 0.16);
    var lp = filt('lowpass', 120, 1.4, env(o, t, 0.6, 0.1, 0.7)); sweep(lp.frequency, t, 120, 420, 0.7);
    osc('sawtooth', 49, 0, t, 1.3, lp); osc('sawtooth', 49.3, 0, t, 1.3, lp);
    thump(o, t + 0.82, 62, 30, 0.6, 0.22);
  } });
  def('wave', { gap: 0.8, rate: 1, burst: 1, prio: 3, life: 2.2, fn: function (t, g, p, e) {
    var o = out(g, 0, 0.55, 2.2), dread = e && e.superBoss;
    if (dread) {
      bell(o, t, 293.66, 0.02, 1.6, 0.07, false); bell(o, t + 0.22, 277.18, 0.02, 1.6, 0.065, false);
      var lp = filt('lowpass', 300, 1, env(o, t, 0.4, 0.1, 1.4)); osc('sawtooth', 73.4, 0, t, 1.9, lp); osc('sawtooth', 73.9, 0, t, 1.9, lp);
    } else {
      bell(o, t, 659.25, 0.012, 1.2, 0.07, false); bell(o, t + 0.16, 987.77, 0.012, 1.4, 0.06, false);
      var lp2 = filt('lowpass', 400, 0.8, env(o, t, 0.3, 0.05, 1.0)); osc('triangle', 164.8, 0, t, 1.4, lp2);
    }
  } });
  def('clear', { gap: 0.8, rate: 1, burst: 1, prio: 3, life: 3, fn: function (t, g, p, e) {
    var o = out(g, 0, 0.55, 3), perfect = e && e.perfect;
    var n = perfect ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99];
    for (var i = 0; i < n.length; i++) bell(o, t + i * 0.085, n[i], 0.01, perfect ? 1.6 : 1.1, perfect ? 0.065 : 0.075, perfect);
    if (perfect) {   // soft shimmer on top
      for (var j = 0; j < 6; j++) osc('sine', rnd(2000, 3600), 0, t + 0.35 + j * 0.07, 0.8, env(o, t + 0.35 + j * 0.07, 0.02, 0.012, 0.7));
      var lp = filt('lowpass', 800, 0.7, env(o, t, 0.5, 0.04, 1.8)); osc('triangle', 261.63, 0, t, 2.4, lp); osc('triangle', 392, 0, t, 2.4, lp);
    }
  } });
  def('upgrade', { gap: 0.045, rate: 12, burst: 3, prio: 1, life: 0.2, fn: function (t, g) {
    var o = out(g, 0, 0.05, 0.2);
    hiss(o, t, 'highpass', 3200, 0, 0.7, 0.001, 0.02, 0.1);
    var f = 880 * climb('upgrade', 0.6, 5);   // a buying spree climbs
    osc('sine', f, 0, t, 0.12, env(o, t, 0.001, 0.1, 0.11));
    osc('triangle', f * 2, 0, t, 0.06, env(o, t, 0.001, 0.03, 0.05));
  } });
  def('tier', { gap: 0.25, rate: 3, burst: 2, prio: 3, life: 2, fn: function (t, g) {
    var o = out(g, 0, 0.5, 2), n = [783.99, 1174.66, 1567.98];
    for (var i = 0; i < n.length; i++) bell(o, t + i * 0.05, n[i], 0.006, 1.3, 0.07, true);
  } });
  // weapons 4-7 (weapons2.js): quiet, each its own colour, all rate-limited well below the mortar
  def('wflak', { gap: 0.09, rate: 5, burst: 2, prio: 0, life: 0.2, fn: function (t, g, p) {
    // a dry triple pop: three tight bandpassed ticks over a small low knock
    var o = out(g, p, 0.05, 0.2), k = vary(1, 0.1);
    for (var i = 0; i < 3; i++) hiss(o, t + i * 0.045, 'bandpass', 1500 * k, 700, 2.2, 0.001, 0.035, 0.12);
    thump(o, t, 150 * k, 70, 0.08, 0.14);
  } });
  def('wtesla', { gap: 0.14, rate: 4, burst: 2, prio: 0, life: 0.3, fn: function (t, g, p) {
    // an electric zap: a buzzy square ringing at mains-like rate, brushed by a short high crackle
    var o = out(g, p, 0.1, 0.3), k = vary(1, 0.1);
    var c = osc('square', 110 * k, 90 * k, t, 0.16, filt('bandpass', 1800 * k, 2.5, env(o, t, 0.003, 0.05, 0.14)));
    var m = ctx.createOscillator(); m.frequency.value = 60; var mg = ctx.createGain(); mg.gain.value = 40; m.connect(mg); mg.connect(c.frequency); m.start(t); m.stop(t + 0.2);
    hiss(o, t, 'highpass', 4200, 2500, 0.8, 0.001, 0.07, 0.07);
  } });
  def('wmissile', { gap: 0.3, rate: 2, burst: 2, prio: 1, life: 0.7, fn: function (t, g, p) {
    // a soft whoosh of a launch: rising band of noise with a low thump at ignition
    var o = out(g, p, 0.14, 0.7), k = vary(1, 0.08);
    hiss(o, t, 'bandpass', 380 * k, 1600 * k, 1.4, 0.03, 0.45, 0.16);
    thump(o, t, 90 * k, 50, 0.14, 0.16);
  } });
  def('wlance', { gap: 0.5, rate: 2, burst: 1, prio: 1, life: 0.9, fn: function (t, g, p) {
    // the beam lighting up: a short charge sweep that settles into a quiet hum
    var o = out(g, p, 0.16, 0.9), k = vary(1, 0.05);
    var bp = filt('bandpass', 700, 6, env(o, t, 0.02, 0.05, 0.7)); sweep(bp.frequency, t, 500 * k, 1500 * k, 0.12);
    osc('sawtooth', 220 * k, 330 * k, t, 0.75, bp, 0.12);
    osc('sine', 660 * k, 0, t, 0.7, env(o, t, 0.05, 0.025, 0.6));
  } });
  // enemy fire: quiet, a little alien, one voice per gun type
  def('needle', { gap: 0.1, rate: 5, burst: 2, prio: 0, life: 0.1, fn: function (t, g, p) {
    var o = out(g, p, 0, 0.1), k = vary(1, 0.1);
    var c = osc('sine', 2300 * k, 3100 * k, t, 0.045, env(o, t, 0.002, 0.016, 0.04), 0.04);
    var m = ctx.createOscillator(); m.frequency.value = 170; var mg = ctx.createGain(); mg.gain.value = 400; m.connect(mg); mg.connect(c.frequency); m.start(t); m.stop(t + 0.1);
  } });
  def('flak', { gap: 0.12, rate: 5, burst: 2, prio: 0, life: 0.15, fn: function (t, g, p) {
    var o = out(g, p, 0.04, 0.15), k = vary(1, 0.12);
    hiss(o, t, 'bandpass', 900 * k, 600, 3, 0.002, 0.07, 0.07);
    osc('square', 230 * k, 150 * k, t, 0.06, filt('lowpass', 900, 0.7, env(o, t, 0.002, 0.025, 0.05)));
  } });
  def('slug', { gap: 0.2, rate: 3, burst: 2, prio: 1, life: 0.3, fn: function (t, g, p) {
    var o = out(g, p, 0.08, 0.3), k = vary(1, 0.08);
    var c = osc('sine', 170 * k, 85 * k, t, 0.22, env(o, t, 0.004, 0.08, 0.2));
    var m = ctx.createOscillator(); m.frequency.value = 32; var mg = ctx.createGain(); mg.gain.value = 18; m.connect(mg); mg.connect(c.frequency); m.start(t); m.stop(t + 0.27);
  } });
  def('spore', { gap: 0.2, rate: 3, burst: 2, prio: 0, life: 0.4, fn: function (t, g, p) {
    var o = out(g, p, 0.12, 0.4), k = vary(1, 0.12);
    var c = osc('sine', 380 * k, 520 * k, t, 0.3, env(o, t, 0.02, 0.04, 0.26));
    var m = ctx.createOscillator(); m.frequency.value = 17; var mg = ctx.createGain(); mg.gain.value = 110; m.connect(mg); mg.connect(c.frequency); m.start(t); m.stop(t + 0.35);
  } });
  def('lance', { gap: 0.2, rate: 3, burst: 2, prio: 1, life: 0.3, fn: function (t, g, p) {
    var o = out(g, p, 0.12, 0.3), k = vary(1, 0.06);
    var bp = filt('bandpass', 1400, 4, env(o, t, 0.003, 0.05, 0.16)); sweep(bp.frequency, t, 1800 * k, 500 * k, 0.16);
    osc('sawtooth', 1700 * k, 420 * k, t, 0.17, bp);
  } });
  def('torpedo', { gap: 0.35, rate: 2, burst: 2, prio: 1, life: 0.8, fn: function (t, g, p) {
    var o = out(g, p, 0.2, 0.8);
    var lp = filt('lowpass', 380, 1.5, env(o, t, 0.12, 0.09, 0.5));
    osc('sawtooth', 72, 48, t, 0.62, lp); osc('sawtooth', 74, 50, t, 0.62, lp);
    hiss(o, t, 'lowpass', 500, 250, 0.7, 0.1, 0.45, 0.06);
  } });
  def('shotdown', { gap: 0.07, rate: 6, burst: 2, prio: 0, life: 0.12, fn: function (t, g, p) {
    var o = out(g, p, 0.05, 0.12);
    hiss(o, t, 'bandpass', vary(2400, 0.2), 0, 1.5, 0.001, 0.05, 0.09);
  } });
  def('mount', { gap: 0.3, rate: 2, burst: 2, prio: 2, life: 0.5, fn: function (t, g) {
    var o = out(g, 0, 0.15, 0.5);
    hiss(o, t, 'lowpass', 1500, 400, 0.8, 0.002, 0.05, 0.2);
    osc('square', 120, 0, t, 0.04, filt('lowpass', 700, 0.7, env(o, t, 0.001, 0.08, 0.04)));
    osc('triangle', 300, 640, t + 0.06, 0.24, env(o, t + 0.06, 0.02, 0.04, 0.2));
  } });
  def('mountup', { gap: 0.2, rate: 3, burst: 2, prio: 1, life: 0.3, fn: function (t, g) {
    var o = out(g, 0, 0.08, 0.3);
    osc('triangle', 360, 720, t, 0.16, env(o, t, 0.01, 0.035, 0.14));
  } });
  def('hive', { gap: 0.4, rate: 2, burst: 1, prio: 0, life: 0.35, fn: function (t, g, p) {
    var o = out(g, p, 0.1, 0.35);
    for (var i = 0; i < 3; i++) osc('sine', vary(300, 0.1), vary(620, 0.1), t + i * 0.06, 0.06, env(o, t + i * 0.06, 0.004, 0.025, 0.05));
  } });
  def('launch', { gap: 0.15, rate: 3, burst: 2, prio: 0, life: 0.25, fn: function (t, g, p) {
    var o = out(g, p, 0.05, 0.25);
    hiss(o, t, 'bandpass', 1100, 2600, 2, 0.04, 0.12, 0.04);
  } });
  def('dronedie', { gap: 0.12, rate: 4, burst: 2, prio: 1, life: 0.25, fn: function (t, g, p) {
    var o = out(g, p, 0.08, 0.25);
    osc('square', 900, 180, t, 0.12, filt('lowpass', 1800, 0.7, env(o, t, 0.002, 0.04, 0.11)), 0.11);
    hiss(o, t, 'bandpass', 1800, 700, 1.2, 0.002, 0.09, 0.1);
  } });
  // EMP (strike.js): a quick rising charge, then the release: a sub drop, an electric buzz and a crackle that sweeps out with the front
  def('emp', { hero: 0.35, gap: 0.4, rate: 2, burst: 1, prio: 3, life: 1.8, fn: function (t, g) {
    var o = out(g, 0, 0.45, 1.8), k = vary(1, 0.03), r = t + 0.09;
    osc('sine', 180 * k, 520 * k, t, 0.1, env(o, t, 0.06, 0.12, 0.05), 0.09);
    thump(o, r, 95 * k, 32, 0.8, 0.75);
    osc('sawtooth', 118 * k, 70 * k, r, 0.55, filt('lowpass', 900, 2, env(o, r, 0.005, 0.16, 0.5)), 0.55);
    osc('square', 236 * k, 140 * k, r, 0.35, filt('bandpass', 1400, 4, env(o, r, 0.004, 0.06, 0.32)), 0.35);
    hiss(o, r, 'bandpass', 7000, 900, 1.6, 0.004, 0.6, 0.22);
    hiss(o, r, 'lowpass', 1600, 120, 0.7, 0.005, 0.7, 0.18);
  } });
  // a small zap as the front fries one enemy (rate-limited: a dense pack reads as a crackle, not a wall)
  def('empzap', { gap: 0.035, rate: 14, burst: 2, prio: 1, life: 0.2, fn: function (t, g, p) {
    var o = out(g, p, 0.05, 0.2), k = vary(1, 0.25);
    hiss(o, t, 'highpass', 5200 * k, 2600 * k, 0.8, 0.001, 0.05, 0.07);
    osc('square', 1700 * k, 600 * k, t, 0.05, filt('bandpass', 2400, 3, env(o, t, 0.001, 0.025, 0.04)), 0.05);
    osc('triangle', 392 * climb('empzap', 0.3), 0, t, 0.14, env(o, t, 0.001, 0.09, 0.13));   // the catch counts itself up the scale
  } });
  // the buttons: a dry tick, a low double knock for no, two rising notes when the EMP is back, a warm chord for a perk
  def('tap', { gap: 0.04, rate: 12, burst: 3, prio: 2, life: 0.08, fn: function (t, g) {
    var o = out(g, 0, 0, 0.08);
    hiss(o, t, 'bandpass', 2600, 1800, 1.5, 0.001, 0.018, 0.12);
    osc('sine', 720, 520, t, 0.035, env(o, t, 0.001, 0.06, 0.03));
  } });
  def('deny', { gap: 0.15, rate: 4, burst: 2, prio: 2, life: 0.25, fn: function (t, g) {
    var o = out(g, 0, 0, 0.25);
    for (var i = 0; i < 2; i++) osc('square', 196, 165, t + i * 0.085, 0.06, filt('lowpass', 1100, 0.8, env(o, t + i * 0.085, 0.002, 0.11, 0.055)));
  } });
  def('empready', { gap: 1, rate: 1, burst: 1, prio: 3, life: 0.9, fn: function (t, g) {
    var o = out(g, -0.3, 0.3, 0.9);
    bell(o, t, 587.33, 0.006, 0.3, 0.1, false); bell(o, t + 0.1, 880, 0.006, 0.6, 0.11, true);
    hiss(o, t + 0.1, 'bandpass', 3000, 6000, 2, 0.02, 0.2, 0.04);
  } });
  def('perk', { gap: 0.3, rate: 2, burst: 1, prio: 3, life: 1.6, fn: function (t, g) {
    var o = out(g, 0, 0.45, 1.6), n = [392, 587.33, 783.99, 1174.66];
    thump(o, t, 120, 55, 0.18, 0.25);
    for (var i = 0; i < n.length; i++) bell(o, t + i * 0.04, n[i], 0.006, 1, 0.07, i > 1);
  } });
  // the planet falls: a deep blow, then everything slides down and away
  def('fall', { hero: 2, gap: 2, rate: 1, burst: 1, prio: 3, life: 3.4, fn: function (t, g) {
    var o = out(g, 0, 0.6, 3.4), i;
    thump(o, t, 80, 24, 2, 0.7);
    hiss(o, t, 'lowpass', 2200, 80, 0.7, 0.005, 2.2, 0.5);
    for (i = 0; i < 3; i++) { thump(o, t + 0.28 + i * 0.24, 70 - i * 8, 28, 0.6, 0.35); hiss(o, t + 0.28 + i * 0.24, 'lowpass', 1300, 120, 0.7, 0.004, 0.5, 0.25); }
    var lp = filt('lowpass', 1400, 1, env(o, t + 0.05, 0.03, 0.14, 2.6)); sweep(lp.frequency, t, 1400, 160, 2.4);
    [220, 261.63, 329.63].forEach(function (f) { osc('sawtooth', f, f / 2, t + 0.05, 2.6, lp); });
  } });
  def('orbital', { gap: 0.3, rate: 2, burst: 1, prio: 2, life: 1, fn: function (t, g, p) {
    var o = out(g, p, 0.35, 1);
    osc('sawtooth', 2200, 90, t, 0.32, filt('lowpass', 3000, 1, env(o, t, 0.005, 0.06, 0.3)), 0.3);
    thump(o, t + 0.28, 80, 30, 0.6, 0.45);
    hiss(o, t + 0.28, 'lowpass', 1200, 120, 0.7, 0.004, 0.5, 0.3);
  } });
  def('sun', { gap: 2, rate: 1, burst: 1, prio: 2, life: 2.2, fn: function (t, g) {
    var o = out(g, 0, 0.5, 2.2);
    var bp = filt('bandpass', 1500, 3, env(o, t, 0.4, 0.07, 1.2)); sweep(bp.frequency, t, 900, 5000, 1.5);
    noise(t, 1.7, bp);
    bell(o, t, 880, 0.3, 1.4, 0.03, false); bell(o, t, 1318.5, 0.3, 1.4, 0.02, false);
  } });
  def('chime', { gap: 0.5, rate: 2, burst: 1, prio: 2, life: 1.4, fn: function (t, g) {
    var o = out(g, 0, 0.5, 1.4);
    bell(o, t, 1046.5, 0.01, 1.0, 0.04, true); bell(o, t + 0.09, 1567.98, 0.01, 1.0, 0.03, true);
  } });
  def('squad', { gap: 0.18, rate: 3, burst: 2, prio: 0, life: 0.7, fn: function (t, g, p) {
    var o = out(g, p, 0.3, 0.7), k = vary(1, 0.12);
    var bp = filt('bandpass', 3000, 2, env(o, t, 0.06, 0.05, 0.4)); sweep(bp.frequency, t, 3200 * k, 600 * k, 0.45);
    noise(t, 0.5, bp);
    osc('sine', 900 * k, 300 * k, t, 0.4, env(o, t, 0.03, 0.02, 0.35));
  } });
  def('assault', { gap: 0.35, rate: 2, burst: 2, prio: 1, life: 1.1, fn: function (t, g, p) {
    var o = out(g, p, 0.35, 1.1), k = vary(1, 0.04);
    var lp = filt('lowpass', 260, 1.2, env(o, t, 0.25, 0.06, 0.7)); sweep(lp.frequency, t, 260, 480, 0.4);
    osc('sawtooth', 98 * k, 0, t, 1.0, lp); osc('sawtooth', 103.5 * k, 0, t, 1.0, lp);
  } });
  // enemies2.js: Gunship bolt, Jammer charge + EMP, boss phase change, Splitter burst (levels match the enemy shot sounds)
  def('bolt', { gap: 0.16, rate: 4, burst: 2, prio: 0, life: 0.2, fn: function (t, g, p) {
    var o = out(g, p, 0.06, 0.2), k = vary(1, 0.08);
    osc('square', 640 * k, 300 * k, t, 0.11, filt('lowpass', 1600, 1, env(o, t, 0.002, 0.045, 0.1)));
    osc('sine', 1300 * k, 900 * k, t, 0.05, env(o, t, 0.001, 0.02, 0.04));
  } });
  def('jamcharge', { gap: 0.4, rate: 2, burst: 1, prio: 0, life: 1.4, fn: function (t, g, p) {
    var o = out(g, p, 0.2, 1.4), k = vary(1, 0.05);
    osc('sine', 320 * k, 1500 * k, t, 1.3, env(o, t, 0.9, 0.022, 0.35));
  } });
  def('jam', { gap: 0.3, rate: 2, burst: 2, prio: 1, life: 0.6, fn: function (t, g, p) {
    var o = out(g, p, 0.15, 0.6), k = vary(1, 0.08);
    var bp = filt('bandpass', 1800, 3, env(o, t, 0.002, 0.07, 0.4)); sweep(bp.frequency, t, 2600 * k, 400 * k, 0.4);
    noise(t, 0.45, bp);
    osc('square', 110 * k, 70 * k, t, 0.35, filt('lowpass', 700, 1, env(o, t, 0.003, 0.03, 0.3)));
  } });
  def('phase', { gap: 1, rate: 1, burst: 1, prio: 3, life: 1.6, fn: function (t, g, p) {
    var o = out(g, p, 0.3, 1.6);
    var lp = filt('lowpass', 200, 1.6, env(o, t, 0.15, 0.08, 1.2)); sweep(lp.frequency, t, 200, 900, 0.8);
    osc('sawtooth', 55, 82, t, 1.4, lp); osc('sawtooth', 58, 87, t, 1.4, lp);
  } });
  def('split', { gap: 0.2, rate: 3, burst: 2, prio: 1, life: 0.5, fn: function (t, g, p) {
    var o = out(g, p, 0.12, 0.5), k = vary(1, 0.1);
    hiss(o, t, 'lowpass', 1400 * k, 300, 1, 0.003, 0.3, 0.06);
    osc('sine', 320 * k, 110 * k, t, 0.3, env(o, t, 0.003, 0.06, 0.28));
  } });

  /* ---------- ambient pad ---------- */
  var CHORDS = [
    [73.42, 110.0, 174.61, 220.0, 329.63],   // Dm(add9) colour
    [58.27, 116.54, 174.61, 233.08, 293.66], // Bb
    [87.31, 130.81, 174.61, 261.63, 329.63], // F
    [65.41, 98.0, 164.81, 196.0, 293.66]     // C
  ];
  var pad = null, padTimer = null, padChord = 0;
  function startPad() {
    if (!ctx || padStarted) return;
    padStarted = true;
    try {
      var t = ctx.currentTime;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.9; lp.connect(padOut);
      var lfo = ctx.createOscillator(); lfo.frequency.value = 0.045; var lg = ctx.createGain(); lg.gain.value = 140; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(t);
      var voices = [];
      CHORDS[0].forEach(function (f, i) {
        var vg = ctx.createGain(); vg.gain.value = i === 0 ? 0.5 : 0.32; vg.connect(lp);
        var a = ctx.createOscillator(); a.type = 'sawtooth'; a.frequency.value = f; a.detune.value = -6; a.connect(vg); a.start(t);
        var b = ctx.createOscillator(); b.type = 'triangle'; b.frequency.value = f; b.detune.value = 7; b.connect(vg); b.start(t);
        // slow per-voice breathing
        var bl = ctx.createOscillator(); bl.frequency.value = 0.05 + i * 0.013; var bg = ctx.createGain(); bg.gain.value = 0.12; bl.connect(bg); bg.connect(vg.gain); bl.start(t);
        voices.push([a, b]);
      });
      // faint space air
      var nz = ctx.createBufferSource(); nz.buffer = noiseBuf; nz.loop = true;
      var nbp = ctx.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = 520; nbp.Q.value = 0.6;
      var ng = ctx.createGain(); ng.gain.value = 0.05; nz.connect(nbp); nbp.connect(ng); ng.connect(padOut); nz.start(t);
      pad = { lp: lp, voices: voices, base: 420 };
      padOut.gain.setValueAtTime(0, t); padOut.gain.linearRampToValueAtTime(0.085, t + 6);   // fade the bed in
      padTimer = setInterval(nextChord, 15000);
    } catch (e) { pad = null; }
  }
  function nextChord() {
    if (!pad || !ctx || ctx.state !== 'running') return;
    try {
      padChord = (padChord + 1) % CHORDS.length;
      var t = ctx.currentTime, ch = CHORDS[padChord];
      pad.voices.forEach(function (v, i) { v[0].frequency.setTargetAtTime(ch[i], t, 1.6); v[1].frequency.setTargetAtTime(ch[i], t, 1.9); });
    } catch (e) { /* ignore */ }
  }
  var lastIntensity = -1;
  function padIntensity(s) {
    if (!pad || !s || !s.bots) return;
    var n = s.bots.length, k = Math.min(1, n / 90);
    if (Math.abs(k - lastIntensity) < 0.04) return;
    lastIntensity = k;
    try { pad.lp.frequency.setTargetAtTime(pad.base + k * 520, ctx.currentTime, 2.5); } catch (e) { /* ignore */ }
  }

  /* ---------- mixing: rate limits, voices, density ---------- */
  var RL = {}, voices = [], MAXV = 26;
  var stat = { played: {}, dropped: {}, events: 0 };
  function allow(d, now) {
    var r = RL[d.key] || (RL[d.key] = { last: -1e9, tok: d.burst, tt: now, heat: 0, ht: now });
    r.tok = Math.min(d.burst, r.tok + (now - r.tt) * d.rate); r.tt = now;
    if (now - r.last < d.gap || r.tok < 1) return 0;
    r.tok -= 1; r.last = now;
    r.heat = r.heat * Math.exp(-(now - r.ht) / 0.7) + 1; r.ht = now;
    return 1 / Math.sqrt(1 + 0.22 * (r.heat - 1));     // a sound that keeps repeating gets quieter per hit
  }
  function voiceOK(prio, life, now) {
    var n = 0;
    for (var i = 0; i < voices.length; i++) if (voices[i] > now) voices[n++] = voices[i];
    voices.length = n;
    var cap = prio >= 3 ? MAXV + 10 : prio === 2 ? MAXV + 4 : prio === 1 ? MAXV : MAXV - 6;
    if (n >= cap) return false;
    voices.push(now + Math.min(life, 1.2));   // long tails count as a voice for 1.2 s at most
    return true;
  }
  function panOf(x, y) {
    if (typeof x !== 'number' || !isFinite(x)) return { p: 0, g: 1 };
    var sx = x / 210, w = root.innerWidth || 390;
    try {
      var C = root.SDCamera;
      if (C && C.worldToScreen) { var q = C.worldToScreen(x, typeof y === 'number' ? y : 0); if (q && isFinite(q.x)) sx = q.x / w * 2 - 1; }
    } catch (e) { /* keep world-x guess */ }
    return { p: clamp(sx * 0.65, -0.75, 0.75), g: Math.abs(sx) > 1.25 ? 0.6 : 1 };   // off-screen sounds sit back a little
  }
  // the rest of the battle dips to 40% for `hold` s under a big moment, then comes back
  function duck(t, hold) {
    try { var p = sfx.gain; p.cancelScheduledValues(t); p.setTargetAtTime(0.4, t, 0.02); p.setTargetAtTime(1, t + hold, 0.25); } catch (e) { /* ignore */ }
  }
  // a run of the same thing climbs a pentatonic ladder: each step within `win` s of the last goes one note up
  var LAD = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24], runs = {};
  function climb(key, win, top) {
    var r = runs[key] || (runs[key] = { t: -1e9, n: 0 }), now = ctx.currentTime;
    r.n = now - r.t < win ? r.n + 1 : 0; r.t = now;
    return Math.pow(2, LAD[Math.min(top || LAD.length - 1, r.n)] / 12);
  }
  // the balance, by ear of a phone speaker (loudest 50 ms above 450 Hz): the fight sits close under the big moments, and the
  // chimes no longer tower 20 dB over it. 1 = as built
  var LV = { pop: 2, popmid: 1.8, crump: 1.7, mortar: 2, chain: 1.6, thud: 2.4, rhit: 1.5, empzap: 2, wflak: 1.3, wtesla: 1.5, tap: 1.6, emp: 1.5, boom: 1.3,
    railgun: 0.8, warpin: 0.7, chime: 0.7, sun: 0.5, empready: 0.45, tier: 0.4, perk: 0.4, wave: 0.4, jamcharge: 0.4, shieldup: 0.35, clear: 0.32 };
  var frameN = {};
  function play(key, e, x, y, extra) {
    var d = S[key]; if (!d) return;
    var n = frameN[key] || 0;
    if (n >= d.frame) { stat.dropped[key] = (stat.dropped[key] || 0) + 1; return; }
    var now = ctx.currentTime, dg = allow(d, now);
    if (!dg || !voiceOK(d.prio, d.life, now)) { stat.dropped[key] = (stat.dropped[key] || 0) + 1; return; }
    frameN[key] = n + 1;
    var pp = panOf(x, y), g = dg * pp.g * vary(1, 0.12) * (extra || 1) * (LV[key] || 1);
    var t = now + 0.008 + (n ? rnd(0.008, 0.03) : rnd(0, 0.006));   // spread same-frame hits so they do not phase
    bus = d.hero ? hero : sfx; if (d.hero) duck(t, d.hero);
    try { d.fn(t, g, pp.p, e || null); stat.played[key] = (stat.played[key] || 0) + 1; } catch (err) { /* never break the frame */ }
  }

  var W2SND = { flak: 'wflak', tesla: 'wtesla', missile: 'wmissile', lance: 'wlance' };   // weapons 4-7 fire voices
  var EFIRE = { needle: 'needle', flak: 'flak', slug: 'slug', spore: 'spore', lance: 'lance', torpedo: 'torpedo', bolt: 'bolt' };
  var GUN_OF = { mite: 'needle', dropper: 'flak', bulwark: 'slug', hive: 'spore', boss: 'lance', super: 'torpedo', gunship: 'bolt' };
  function route(e) {
    switch (e.k) {
      case 'fire': if (e.wp === 'railgun') play('railgun', e); else if (W2SND[e.wp]) play(W2SND[e.wp], e); else play('mortar', e); break;
      case 'blast':
        if (e.src === 'chain') play('chain', e, e.x, e.y);
        else if (e.src === 'railgun' || e.big) play('crump', { big: true }, e.x, e.y);
        else play('crump', e, e.x, e.y, e.src === 'station' ? 0.7 : 1);
        break;
      case 'kill': {
        var sz = e.size || 6;
        if (e.type === 'super' || e.type === 'boss' || e.boss) play('boom', e, e.x, e.y);
        else if (sz >= 11) play('boomsm', e, e.x, e.y);
        else if (sz >= 7) play('popmid', e, e.x, e.y);
        else play('pop', e, e.x, e.y);
        break;
      }
      case 'rhit': play('rhit', e, e.x, e.y); break;
      case 'impact': case 'land': case 'ehit': play('thud', e, e.x, e.y, e.k === 'ehit' ? 0.6 : 1); break;
      case 'bomb': play('thud', e, e.x * 0.6, e.y * 0.6); break;
      case 'zone': if (e.dead) play('crumble', e); else if (e.amt >= 1) play('thud', e, undefined, undefined, 0.5); break;
      case 'shieldhit': play('shimmer', e, e.x, e.y, clamp(0.6 + (e.dmg || 1) / 12, 0.6, 1.6)); break;
      case 'shielddown': play('shielddown', e); break;
      case 'shieldup': play('shieldup', e); break;
      case 'boss': play('warpin', e, bossX(e)); break;
      case 'wave': play('wave', e); break;
      case 'clear': play('clear', e); break;
      case 'upgrade': play(e.tier ? 'tier' : 'upgrade', e); break;
      case 'efire': { var k = EFIRE[e.type] || EFIRE[e.gun] || GUN_OF[e.type] || 'needle'; play(k, e, e.x, e.y); break; }
      case 'eshotdown': play('shotdown', e, e.x, e.y); break;
      case 'jamcharge': play('jamcharge', e, e.x, e.y); break;
      case 'jam': play('jam', e, e.mx, e.my); break;
      case 'phase': play('phase', e, e.x, e.y); break;
      case 'split': play('split', e, e.x, e.y); break;
      case 'build': play('tier', e); break;
      case 'mount': play('mount', e); break;
      case 'mountup': play('mountup', e); break;
      case 'hivelaunch': play('hive', e, e.x, e.y); break;
      case 'launch': play('launch', e, e.x, e.y); break;
      case 'dronedie': play('dronedie', e, e.x, e.y); break;
      case 'orbital': play('orbital', e, e.x, e.y); break;
      case 'emp': runs.empzap = null; play('emp', e); break;
      case 'strikeready': play('empready', e); break;
      case 'overrun': play('fall', e); break;
      case 'empzap': play('empzap', e, e.x, e.y); break;
      case 'perkoffer': play('chime', e); break;
      case 'sun': play('sun', e); break;
      case 'reserve': play('chime', e); break;
      case 'squad': if (typeof e.ang === 'number') play('squad', e, Math.cos(e.ang) * 210, Math.sin(e.ang) * 210, e.kind === 'wing' ? 0.8 : 1.1); else play('squad', e); break;
      case 'assault': if (typeof e.ang === 'number') play('assault', e, Math.cos(e.ang) * 190, Math.sin(e.ang) * 190); else play('assault', e); break;
    }
  }
  var curState = null;
  function bossX(e) {
    var s = curState; if (!s || !s.bots) return undefined;
    for (var i = 0; i < s.bots.length; i++) if (s.bots[i].type === e.type) return s.bots[i].x;
    return undefined;
  }
  // drone shots are not sim events: spot new bullets in the state
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null;
  function droneShots(s) {
    if (!seen || !s || !s.bullets || !s.bullets.length) return;
    for (var i = 0; i < s.bullets.length; i++) {
      var b = s.bullets[i];
      if (b && typeof b === 'object' && !seen.has(b)) { seen.add(b); play('pew', null, b.x, b.y); }
    }
  }

  function handle(evs, s) {
    try {
      if (!running()) return;
      curState = s || null;
      frameN = {};
      if (evs && evs.length) {
        stat.events += evs.length;
        for (var i = 0; i < evs.length; i++) { var e = evs[i]; if (e && e.k) route(e); }
      }
      droneShots(s);
      padIntensity(s);
    } catch (err) { /* sound must never break the game loop */ }
  }

  /* ---------- controls ---------- */
  function applyLevel() {
    if (!ctx || !master) return;
    try { master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, 0.05); } catch (e) { /* ignore */ }
  }
  function setMuted(m) {
    settings.on = !m;
    saveSettings();
    if (settings.on) { unlock(); applyLevel(); }
    else if (ctx) { applyLevel(); setTimeout(function () { try { if (!settings.on && ctx.suspend) ctx.suspend().catch(function () {}); } catch (e) { /* ignore */ } }, 200); }
    notify();
  }
  function setVolume(v) {
    if (typeof v !== 'number' || !isFinite(v)) return;
    settings.vol = clamp(v, 0, 1);
    saveSettings(); applyLevel(); notify();
  }
  function preview(again) {
    try {
      if (!running()) { if (!again && settings.on && ctx) setTimeout(function () { preview(true); }, 150); return; }   // resume() is async
      frameN = {}; RL.chime = null; play('chime', null);
    } catch (e) { /* ignore */ }
  }

  // every button answers the finger; buying has its own sound (or the no), and so has the EMP
  if (root.document) root.document.addEventListener('click', function (ev) {
    try {
      var b = ev.target && ev.target.closest && ev.target.closest('button,[role="button"]');
      if (!b || b.disabled || b.id === 'sdStrike' || b.closest('.buy,.gb,.up,.op,[data-buy],[data-ir^="buy"]')) return;
      if (running()) { frameN = {}; play('tap', null); }
      if (root.SDHaptics) root.SDHaptics.play('tap');
    } catch (e) { /* ignore */ }
  }, true);

  root.SDAudio = {
    handle: handle,
    unlock: unlock,
    toggle: function () { setMuted(settings.on); return settings.on; },
    setMuted: setMuted,
    isMuted: function () { return !settings.on; },
    setVolume: setVolume,
    getVolume: function () { return settings.vol; },
    available: function () { return !dead; },
    preview: function () { preview(false); },
    cue: function (key, x, y) { try { if (!running() || !S[key]) return; frameN = frameN || {}; play(key, null, x, y); } catch (e) { /* never break the caller */ } },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    stats: function () { return { played: stat.played, dropped: stat.dropped, events: stat.events, voices: voices.length, state: ctx ? ctx.state : (dead ? 'none' : 'locked') }; }
  };
})(typeof window !== 'undefined' ? window : this);
