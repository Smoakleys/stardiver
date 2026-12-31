/* Payoff: scrap you earn flies to the money counter, and the counter only counts it when it lands (2026-12-31, round 2 of
   "better than AdVenture Capitalist on feel"). A kill throws a gold shard (a boss throws a fistful) that pops out, then
   homes on the counter; a wave clear's bonus pours out of the banner. ui.js rollScrap() shows s.scrap minus pending(),
   so the number climbs in step with the shards arriving: the money is visibly the thing you just shot.

   Cheap on purpose: one fixed canvas, plain fills, at most MAX shards in the air; past that a kill is paid at once. Nothing
   here changes the run: s.scrap is credited by the sim as before, this only delays what the counter shows (never more than
   ~1 s, and everything still in the air lands at once if the run ends, the app hides or the screen changes). */
(function () {
  'use strict';
  var MAX = 48, cv = null, ctx = null, dpr = 1, W = 0, H = 0;
  var shards = [], pend = 0, runRef = null, dest = null, destAt = 0, pulse = 0;
  function R() { return window.SDRender || null; }
  function calm() { return document.body.classList.contains('sdh-calm'); }

  function ensure() {
    if (cv) return;
    cv = document.createElement('canvas'); cv.id = 'sdFly';
    cv.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:11;pointer-events:none';
    document.body.appendChild(cv); ctx = cv.getContext('2d'); size();
    window.addEventListener('resize', size);
  }
  function size() { if (!cv) return; dpr = Math.min(2, window.devicePixelRatio || 1); W = window.innerWidth; H = window.innerHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  // where shards land: the diamond at the left of the money pill
  function target(now) {
    if (dest && now - destAt < 250) return dest;
    var e = document.getElementById('scrapVal'); destAt = now;
    if (!e || !e.offsetParent) { dest = null; return null; }
    var r = e.getBoundingClientRect(); dest = { x: r.left + 15, y: r.top + r.height / 2 }; return dest;
  }
  function settle() { shards.length = 0; pend = 0; if (ctx) ctx.clearRect(0, 0, cv.width, cv.height); }

  // n shards from screen point (x, y) carrying v scrap between them; spread = how wide they burst out; delay staggers them
  function throwFrom(x, y, v, n, spread, stagger) {
    if (!(v > 0)) return;
    if (shards.length + n > MAX) n = Math.max(0, MAX - shards.length);
    if (!n) return;   // too much in the air: this one is just paid (the counter rolls up on its own)
    var each = v / n;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = spread * (0.5 + Math.random() * 0.6);
      shards.push({ x0: x, y0: y, bx: x + Math.cos(a) * sp, by: y + Math.sin(a) * sp * 0.8 - spread * 0.25,
        t: -(stagger || 0) * (i / Math.max(1, n - 1)) - Math.random() * 0.04, out: 0.16 + Math.random() * 0.05, fly: 0.42 + Math.random() * 0.14,
        v: each, s: 3.2 + Math.random() * 1.6, spin: Math.random() * 6 });
      pend += each;
    }
  }

  function handle(evs, s, dt, live) {
    ensure();
    if (s !== runRef || !live) { if (s !== runRef || shards.length) settle(); runRef = s; if (!live) return; }
    var now = performance.now(), rr = R(), dst = target(now);
    if (!dst || document.hidden) { settle(); return; }
    var intro = document.body.classList.contains('sdIntroOn');
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      if (e.k === 'kill' && e.v > 0 && rr && rr.worldToScreen && !intro) {
        var p = rr.worldToScreen(e.x, e.y);
        if (p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) continue;
        var big = e.type === 'boss' || e.type === 'super';
        throwFrom(p.x, p.y, e.v, big ? 14 : (e.size || 6) >= 11 ? 3 : 1, big ? 70 : (e.size || 6) >= 11 ? 26 : 14, big ? 0.25 : 0);
      } else if (e.k === 'clear' && e.bonus > 0) {
        // the bonus pours out of the "+N" banner (ui.js banner(): 27% down the screen), a beat after it stamps in
        var bn = document.querySelector('#fx .banner.gain'), by = H * 0.27 + 14;
        if (bn) { var rb = bn.getBoundingClientRect(); if (rb.height) by = rb.top + rb.height / 2; }
        throwFrom(W / 2, by, e.bonus, 16, 60, 0.45);
        for (var j = shards.length - 16; j < shards.length; j++) if (j >= 0) shards[j].t -= 0.35;
      }
    }
    unclash();
    step(Math.min(0.05, dt || 0), dst);
    draw(dst);
  }

  // a toast that arrives under a banner after it stamped in: the banner glides down below it (never two lines on top of each other)
  function unclash() {
    var bn = document.querySelector('#fx .banner:not(.mo-out)'); if (!bn) return;
    var ts = document.querySelectorAll('#toasts .toast:not(.mo-out)'); if (!ts.length) return;
    var br = bn.getBoundingClientRect(), low = 0;
    for (var i = 0; i < ts.length; i++) { var r = ts[i].getBoundingClientRect(); if (r.height && br.bottom > r.top - 6 && br.top < r.bottom + 6) low = Math.max(low, r.bottom); }
    if (!low) return;
    var fr = bn.parentNode.getBoundingClientRect();
    bn.style.transition = 'top .25s cubic-bezier(.22,.8,.24,1)'; bn.style.top = Math.round(low + 12 - fr.top) + 'px';
  }
  function ease(t) { return t * t * (3 - 2 * t); }
  function step(dt, dst) {
    for (var i = shards.length - 1; i >= 0; i--) {
      var h = shards[i]; h.t += dt; h.spin += dt * 9;
      if (h.t >= h.out + h.fly) { pend -= h.v; shards.splice(i, 1); pulse = 1; }
    }
    if (pend < 0.5 && !shards.length) pend = 0;
    pulse = Math.max(0, pulse - dt * 5);
  }
  function pos(h, dst) {
    if (h.t <= 0) return { x: h.x0, y: h.y0, a: 0 };
    if (h.t < h.out) { var u = 1 - Math.pow(1 - h.t / h.out, 3); return { x: h.x0 + (h.bx - h.x0) * u, y: h.y0 + (h.by - h.y0) * u, a: 1 }; }
    var k = ease(Math.min(1, (h.t - h.out) / h.fly)), k2 = k * k;   // slow off the burst, fast into the counter
    var cx = h.bx + (dst.x - h.bx) * 0.15, cy = Math.min(h.by, dst.y) - 40;   // a lift: they arc up toward the HUD
    var x = (1 - k2) * (1 - k2) * h.bx + 2 * (1 - k2) * k2 * cx + k2 * k2 * dst.x;
    var y = (1 - k2) * (1 - k2) * h.by + 2 * (1 - k2) * k2 * cy + k2 * k2 * dst.y;
    return { x: x, y: y, a: 1, k: k };
  }
  function draw(dst) {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (!shards.length && pulse <= 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (var i = 0; i < shards.length; i++) {
      var h = shards[i]; if (h.t <= 0) continue;
      var p = pos(h, dst), sz = h.s * (p.k ? 1 - 0.35 * p.k : 1);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(h.spin * 0.25 + Math.PI / 4);
      ctx.fillStyle = 'rgba(70,40,4,.8)'; ctx.fillRect(-sz - 1, -sz - 1, 2 * sz + 2, 2 * sz + 2);
      ctx.fillStyle = '#ffc94d'; ctx.fillRect(-sz, -sz, 2 * sz, 2 * sz);
      ctx.fillStyle = '#fff4c2'; ctx.fillRect(-sz, -sz, sz, sz);
      ctx.restore();
    }
    // the counter's diamond flares as they land
    if (pulse > 0 && !calm()) {
      ctx.globalAlpha = pulse * 0.8; ctx.fillStyle = '#ffe9a6';
      ctx.beginPath(); ctx.arc(dst.x, dst.y, 6 + 10 * (1 - pulse), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
  }

  window.SDPayoff = { handle: handle, pending: function () { return pend; }, settle: settle };
})();
