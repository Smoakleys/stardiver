/* Injected before the game loads. Takes over the page's clocks (rAF, performance.now, Date, timers, CSS animations and
   transitions, smooth scrolling) so the game runs exactly one 60 Hz frame at a time, and after every frame notes where every
   piece of UI is. Nothing is missed however slow the machine is. window.MO = { step(n), log, flags } */
(function () {
  'use strict';
  var now = 1000, D0 = Date.now(), DT = 1000 / 60, id = 1, rafs = [], timers = {}, frameN = 0, RealDate = Date;
  performance.now = function () { return now; };
  function FD(a, b, c, d, e, f, g) { var n = arguments.length; if (!(this instanceof FD)) return new RealDate(D0 + now).toString();
    return n === 0 ? new RealDate(D0 + now) : n === 1 ? new RealDate(a) : new RealDate(a, b, c || 1, d || 0, e || 0, f || 0, g || 0); }
  FD.now = function () { return D0 + Math.floor(now); }; FD.parse = RealDate.parse; FD.UTC = RealDate.UTC; FD.prototype = RealDate.prototype; window.Date = FD;
  window.requestAnimationFrame = function (f) { rafs.push({ id: ++id, f: f }); return id; };
  window.cancelAnimationFrame = function (i) { rafs = rafs.filter(function (r) { return r.id !== i; }); };
  window.setTimeout = function (f, ms) { timers[++id] = { f: f, at: now + (+ms || 0), a: [].slice.call(arguments, 2) }; return id; };
  window.setInterval = function (f, ms) { timers[++id] = { f: f, at: now + (+ms || 1), ev: Math.max(1, +ms || 1), a: [].slice.call(arguments, 2) }; return id; };
  window.clearTimeout = window.clearInterval = function (i) { delete timers[i]; };
  var scrolls = new Map(), st0 = Element.prototype.scrollTo;
  Element.prototype.scrollTo = function (o) { if (o && o.behavior === 'smooth') scrolls.set(this, { from: this.scrollTop, to: o.top, t: 0 }); else st0.apply(this, arguments); };

  // nothing here looks at the battle's pixels, and drawing them in software is most of the time: off unless MO_DRAW is set
  if (!window.MO_DRAW) {   // (tools/frames sets MO_DRAW and switches drawing itself)
    var C2 = CanvasRenderingContext2D.prototype, none = function () {};
    ['drawImage', 'fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'clearRect', 'putImageData'].forEach(function (k) { C2[k] = none; });
    if (window.WebGLRenderingContext) { WebGLRenderingContext.prototype.drawArrays = none; WebGLRenderingContext.prototype.drawElements = none; }
  }
  function css(dt) {
    document.getAnimations().forEach(function (a) {
      var T; try { T = a.effect.getComputedTiming().endTime; } catch (e) { return; }
      if (!a._mo) { a._mo = 1; a.pause(); a.currentTime = a.currentTime || 0; return; }
      var c = (a.currentTime || 0) + dt; if (isFinite(T) && c >= T) { if (a.playState !== 'finished') a.finish(); } else a.currentTime = c;
    });
  }
  /* ---- what is on screen ---- */
  var SKIP = /^(SCRIPT|STYLE|CANVAS|SVG|PATH|CIRCLE|G|BR|HTML|BODY|HEAD)$/i, tids = 0;
  function nameOf(e) { if (!e._mn) { var c = String(e.className && e.className.baseVal === undefined ? e.className : '').split(/\s+/).filter(function (x) { return x && !/^(hidden|on|in|out|pop|mo-out|typing|talk|primary|off|can|poor)$/.test(x); })[0];
      var p = e, own = e.id ? '#' + e.id : (c ? '.' + c : e.tagName.toLowerCase()); if (!e.id) { p = e.parentElement; while (p && !p.id) p = p.parentElement; if (p) own = '#' + p.id + ' ' + own; } e._mn = own; e._ti = ++tids; } return e._mn; }
  // something of its own to see (a backdrop, an edge, words, a picture), not just a box around other things
  var OWN = /toast|banner/, CLEAR = /^(rgba\(0, 0, 0, 0\)|transparent)$/;
  function seen(e, cs) {
    if (!CLEAR.test(cs.backgroundColor) || cs.backgroundImage !== 'none' || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') || cs.boxShadow !== 'none') return true;
    for (var c = e.firstChild; c; c = c.nextSibling) if ((c.nodeType === 3 && c.nodeValue.trim()) || c.nodeName.toLowerCase() === 'svg') return true;
    return false;
  }
  function shot() {
    var out = new Map();
    (function walk(e, op, under) {   // under: beneath a card's old face while it fades (SDMotion.swap)
      under = under || !!(e.nextElementSibling && e.nextElementSibling.classList.contains('mo-ghost'));
      if ((SKIP.test(e.tagName) && e !== document.body) || e.classList.contains('mo-ghost')) return;
      if (e !== document.body) {
        var cs = getComputedStyle(e); if (cs.display === 'none') return;
        op *= +cs.opacity; var r = e.getBoundingClientRect(), v = cs.visibility !== 'hidden' ? op : 0;
        if (r.width * r.height > 60 && r.height > 5 && seen(e, cs) && (e.id || OWN.test(e.className) || cs.position === 'absolute' || cs.position === 'fixed' || e.tagName === 'BUTTON')) {
          { var ci = /^inset\(([^)]*?)( round|\))/.exec(cs.clipPath), q = ci && ci[1].trim().split(/\s+/).map(parseFloat); if (q) { q = [q[0], q[1] === undefined ? q[0] : q[1], q[2] === undefined ? q[0] : q[2], q[3] === undefined ? (q[1] === undefined ? q[0] : q[1]) : q[3]]; r = { left: r.left + q[3], top: r.top + q[0], width: r.width - q[1] - q[3], height: r.height - q[0] - q[2] }; } }
          out.set(e, { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, o: v, b: !CLEAR.test(cs.backgroundColor) || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0, g: under }); }
      }
      for (var c = e.firstElementChild; c; c = c.nextElementSibling) walk(c, op, under);
    })(document.body, 1, false);
    return out;
  }
  var prev = null, hist = new Map(), flags = [], watch = {};
  function onScreen(q) { return q.x + q.w / 2 > 2 && q.x - q.w / 2 < innerWidth - 2 && q.y + q.h / 2 > 2 && q.y - q.h / 2 < innerHeight - 2; }
  function flag(e, kind, d, set) { for (var p = e.parentElement; p; p = p.parentElement) if (set.has(p)) return; set.add(e); flags.push({ f: frameN, who: nameOf(e), kind: kind, d: d, step: window.SDTutorial && SDTutorial.step, note: MO.note }); }
  function judge(cur) {
    if (!prev) { prev = cur; return; }
    var sIn = new Set(), sMove = new Set(), gone = [];
    // the same thing rebuilt in the same place (innerHTML refreshes) is not a pop: pair new elements with ones just gone
    prev.forEach(function (p, e) { if (!cur.has(e)) gone.push([e, p]); });
    cur.forEach(function (q, e) { if (prev.has(e) || !gone.length) return; var n = nameOf(e);
      for (var i = 0; i < gone.length; i++) { var g = gone[i]; if (nameOf(g[0]) === n && Math.abs(g[1].x - q.x) < 3 && Math.abs(g[1].y - q.y) < 3) { prev.set(e, g[1]); prev.delete(g[0]); gone.splice(i, 1); break; } } });
    cur.forEach(function (q, e) {
      var p = prev.get(e); nameOf(e);
      var was = p ? p.o : 0;
      if (q.g) { /* covered */ }
      else if (was < 0.02 && q.o > 0.45 && onScreen(q)) flag(e, 'pops in', q.o.toFixed(2), sIn);
      else if (Math.abs(q.o - was) > 0.65 && onScreen(q)) flag(e, 'opacity snaps', was.toFixed(2) + '>' + q.o.toFixed(2), sIn);
      if (p && q.o > 0.15 && p.o > 0.15 && (onScreen(q) || onScreen(p))) {
        // a jump: this frame's move is out of line with the frame before (a start or stop at speed, or a teleport)
        var dx = q.x - p.x, dy = q.y - p.y, h = hist.get(e) || { dx: 0, dy: 0 }, a = Math.hypot(dx - h.dx, dy - h.dy), m = Math.hypot(dx, dy), dw = q.w - p.w, dh = q.h - p.h;
        var lim = Math.max(26, 0.9 * Math.hypot(h.dx, h.dy));
        if (m > 26 && a > lim) { // relative to a moving parent it may be still
          var pa = e.parentElement, still = false; while (pa && pa !== document.body) { var a1 = cur.get(pa), a0 = prev.get(pa); if (a1 && a0) { if (Math.hypot(a1.x - a0.x - dx, a1.y - a0.y - dy) < 2) still = sMove.has(pa); break; } pa = pa.parentElement; }
          if (!still) flag(e, 'jumps', Math.round(dx) + ',' + Math.round(dy), sMove); }
        else if (!/^[\d.,+ ]*[KMB]?$/.test(e.textContent || '-') && (Math.abs(dw) > 18 || Math.abs(dh) > 10) && Math.abs(dw - (h.dw || 0)) + Math.abs(dh - (h.dh || 0)) > 40 && q.b && !q.g) flag(e, 'size snaps', Math.round(p.w) + 'x' + Math.round(p.h) + '>' + Math.round(q.w) + 'x' + Math.round(q.h), sMove);
        hist.set(e, { dx: dx, dy: dy, dw: dw, dh: dh });
      } else hist.delete(e);
    });
    var sOut = new Set(), gh = [].map.call(document.querySelectorAll('.mo-ghost'), function (g) { return g.getBoundingClientRect(); });
    function covered(p) { return gh.some(function (r) { return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom; }); }
    prev.forEach(function (p, e) { if (p.o > 0.45 && onScreen(p) && !cur.has(e) && !covered(p)) flag(e, 'vanishes', p.o.toFixed(2), sOut); });
    prev = cur;
  }
  // drawn on the canvas, so asked of the game: the camera, and the intro's bars, name tag and "tap" line
  var cam0 = null, iv0 = null;
  function drawn() {
    var put = function (who, kind, d) { flags.push({ f: frameN, who: who, kind: kind, d: d, note: MO.note }); };
    var R = window.SDRender, p = R && R.worldToScreen ? R.worldToScreen(0, 0) : null, q = p && R.worldToScreen(10, 0);
    if (p) { var c = { x: p.x, y: p.y, k: (q.x - p.x) / 10 };
      if (cam0) { c.vx = c.x - cam0.x; c.vy = c.y - cam0.y; c.vk = c.k / cam0.k;
        if (frameN > 5 && cam0.vk && (Math.hypot(c.vx - cam0.vx, c.vy - cam0.vy) > 60 || Math.abs(c.vk - cam0.vk) > 0.12)) put('camera', 'jumps', [c.vx - cam0.vx, c.vy - cam0.vy].map(Math.round) + ' zoom x' + c.vk.toFixed(2)); }
      cam0 = c; }
    var v = window.SDIntro && SDIntro.view(), n = { bars: v ? v.bars : 0, tagA: v ? v.tagA : 0, tapA: v ? v.tapA : 0 };
    if (iv0) for (var k in n) if (Math.abs(n[k] - iv0[k]) > 0.45) put('intro ' + k, 'snaps', iv0[k].toFixed(2) + '>' + n[k].toFixed(2));
    iv0 = n;
  }
  function one() {
    now += DT; frameN++;
    Object.keys(timers).forEach(function (k) { var t = timers[k]; if (t && t.at <= now) { if (t.ev) t.at = now + t.ev; else delete timers[k]; try { t.f.apply(null, t.a); } catch (e) { console.error(e); } } });
    scrolls.forEach(function (s, e) { s.t += DT / 350; var k = Math.min(1, s.t); e.scrollTop = s.from + (s.to - s.from) * k * k * (3 - 2 * k); if (k >= 1) scrolls.delete(e); });
    css(DT);
    var q = rafs; rafs = []; q.forEach(function (r) { try { r.f(now); } catch (e) { console.error(e); } });
  }
  window.MO = { note: '', flags: flags, log: [], track: [],
    away: function (ms) { D0 += ms; },   // wall clock only (time spent out of the app); the frame clock keeps its pace
    step: function (n, blind) { return (async function () { for (var i = 0; i < n; i++) { one(); await null; await null; css(0);
        if (!blind) { var c = shot(); judge(c); drawn(); if (MO.track.length) { var row = { f: frameN }; MO.track.forEach(function (sel) { var e = document.querySelector(sel), v = e && c.get(e); if (v) row[sel] = [Math.round(v.x), Math.round(v.y), Math.round(v.w), Math.round(v.h), +v.o.toFixed(2)]; }); MO.log.push(row); } } else prev = cam0 = iv0 = null;
      } return frameN; })(); } };
})();
