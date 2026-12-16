/* Stardiver playtester: the in-page observer. Injected before the game's own scripts (Playwright addInitScript), so its
   capture listeners run first and it sees every tap before the game does.

   It does not judge anything. It records what a player would notice, as plain events the runner (playtest.js) reads with
   __PT.drain():
     show / hide / change   something asking for attention appeared, went away, or changed its words (SURFACES below)
     tap / tapResult        every tap: what it landed on, what was on screen, and 700 ms later whether anything happened
     intro                  the canvas-drawn first-sighting cinematics (start, ready for a tap, released, gone)
     layout                 cut off, clipped text, a card covering the thing it points at, tiny tap targets
     error                  script errors
   and a snapshot of the game each poll (sample).

   To teach it about a new popup, add a line to SURFACES. Anything big and on top that is not listed still gets reported
   (kind 'unknown'), so new UI is never invisible to it. */
(function () {
  'use strict';
  if (window.__PT) return;
  var PT = window.__PT = { ev: [], tapN: 0 };
  var perf = window.performance;
  function now() { return Math.round(perf.now()); }
  function push(e) { e.at = now(); PT.ev.push(e); if (PT.ev.length > 5000) PT.ev.splice(0, 1000); }

  // ---- the things that ask for attention. kind: prompt (asks you to do something), cinematic, modal, popover, panel,
  // screen, hint, toast, badge. key(el) splits one element into several prompts (each tutorial step is its own prompt).
  var SURFACES = [
    { sel: '#sdTut', kind: 'prompt', name: 'Tutorial card', key: function (e) {   // a new key when the words change (the step id moves on a beat before the card swaps its text)
        var T = window.SDTutorial, st = T && T.step, tx = e.querySelector('.tx'), full = tx ? tx.getAttribute('data-full') : '';
        if (full !== e._ptText || !e._ptKey) { e._ptText = full; if (st) e._ptKey = 'tut:' + st; }
        return e._ptKey || 'tut:?'; },
      text: function (e) { var t = e.querySelector('.tx'); return t ? t.getAttribute('data-full') || t.textContent : e.textContent; } },
    { sel: '#sdPerk', kind: 'prompt', name: 'Perk choice' },
    { sel: '#sdInfo', kind: 'popover', name: 'Enemy card' },
    { sel: '#modal', kind: 'modal', name: 'Menu' },
    { sel: '#gbBub', kind: 'popover', name: 'Details bubble' },
    { sel: '#sheet', kind: 'panel', name: 'Upgrades panel' },
    { sel: '#sdStats', kind: 'panel', name: 'Stats' },
    { sel: '#tree', kind: 'screen', name: 'Skill tree' },
    { sel: '#tip', kind: 'hint', name: 'Hint' },
    { sel: '#sdPerkPill', kind: 'badge', name: 'Perk-ready pill' },
    { sel: '#toasts .toast', kind: 'toast', name: 'Toast', many: true },
    { sel: '#fx .banner', kind: 'banner', name: 'Banner', many: true }
  ];
  // on-top furniture that is always there, never reported as an unknown overlay
  var FURNITURE = '#hud,#top,#dock,#stack,#fx,#toasts,#game,#sdRing,#sdArrow,#sdStrike,#notch,#shield,#boss,#recenter,#sdhRail,#dockRow2,#sdModTag,#sdlRow,#sdlTitle,script,style,link';

  function visible(e, minOp) {
    if (!e || !e.isConnected) return false;
    minOp = minOp || 0.15;
    var op = 1;
    for (var n = e; n && n.nodeType === 1; n = n.parentElement) {
      if (n.classList.contains('hidden')) return false;
      var cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      op *= +cs.opacity; if (op < minOp) return false;
    }
    var r = e.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }
  function rectOf(e) { var r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }
  function clean(t) { return String(t || '').replace(/\s+/g, ' ').trim().slice(0, 140); }
  function label(e) { return clean(e.getAttribute('aria-label') || e.innerText || e.textContent || e.title || '').slice(0, 40); }
  function describe(e) {
    if (!e || e.nodeType !== 1) return '?';
    var s = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.classList.length ? '.' + Array.prototype.slice.call(e.classList, 0, 2).join('.') : '');
    var p = e.parentElement, up = [];
    while (p && up.length < 2 && p !== document.body) { if (p.id) { up.unshift('#' + p.id); break; } p = p.parentElement; }
    return (up.length ? up.join(' ') + ' ' : '') + s;
  }
  var TAPHINT = /\btap\b\s*(\u25b8|>|to (continue|close|go on)|anywhere)/i;   // "TAP ▸": the card itself says a tap moves on
  var INTERACTIVE = 'button,[role=button],a[href],input,select,label,.tab,[data-tut],[data-ir],[onclick]';
  function buttonsIn(e) {
    var out = []; e.querySelectorAll('button,[role=button],[data-tut]').forEach(function (b) { if (visible(b)) out.push({ label: label(b), rect: rectOf(b) }); });
    return out;
  }

  // ---- surfaces: what is on screen now, keyed; show/hide/change events on the difference
  var shown = {};   // key -> { name, kind, text, since }
  function scan() {
    var cur = {};
    SURFACES.forEach(function (S) {
      var els = S.many ? document.querySelectorAll(S.sel) : [document.querySelector(S.sel)];
      Array.prototype.forEach.call(els, function (e, i) {
        if (!visible(e)) return;
        var text = clean(S.text ? S.text(e) : e.innerText);
        var key = S.key ? S.key(e) : S.sel + (S.many ? ':' + text.slice(0, 30) : '');
        cur[key] = { key: key, name: S.name, kind: S.kind, text: text, rect: rectOf(e), buttons: S.kind === 'toast' ? [] : buttonsIn(e), tapHint: TAPHINT.test(e.innerText || ''), el: e };
      });
    });
    // anything big, on top and wordy that nobody listed
    var cands = document.querySelectorAll('body > *, #hud > *, #fx > *');
    for (var i = 0; i < cands.length; i++) {
      var e = cands[i]; if (e.matches(FURNITURE) || SURFACES.some(function (S) { return e.matches(S.sel) || e.querySelector(S.sel) === e; })) continue;
      var cs = getComputedStyle(e); if (cs.position !== 'fixed' && cs.position !== 'absolute') continue;
      if (!visible(e)) continue;
      var r = e.getBoundingClientRect(), tx = clean(e.innerText);
      if (r.width * r.height < 2500 || tx.length < 6) continue;
      var k = 'unknown:' + describe(e);
      cur[k] = { key: k, name: 'Unlisted overlay ' + describe(e), kind: 'unknown', text: tx, rect: rectOf(e), buttons: buttonsIn(e), tapHint: TAPHINT.test(tx), el: e };
    }
    var t = now();
    Object.keys(shown).forEach(function (k) { if (!cur[k]) { push({ k: 'hide', key: k, dur: t - shown[k].since, game: game() }); delete shown[k]; } });
    Object.keys(cur).forEach(function (k) {
      var c = cur[k], o = shown[k];
      if (!o) { shown[k] = { name: c.name, kind: c.kind, text: c.text, since: t }; push({ k: 'show', key: k, name: c.name, kind: c.kind, text: c.text, rect: c.rect, buttons: c.buttons, tapHint: c.tapHint, game: game() }); }
      else if (o.text !== c.text || o.bl !== c.buttons.length || o.th !== c.tapHint) { o.text = c.text; push({ k: 'change', key: k, text: c.text, buttons: c.buttons, tapHint: c.tapHint }); }
      o = shown[k]; o.bl = c.buttons.length; o.th = c.tapHint;
    });
    return cur;
  }

  // ---- the canvas cinematics (intro.js draws them; the DOM can't see them)
  var intro = null, TAP_MIN = 1.15;
  function introScan() {
    var I = window.SDIntro; if (!I || !I.active) return;
    var on = I.active(), v = on && I.view ? I.view() : null;
    if (on && v && (!intro || intro.key !== v.key)) {
      var nm = (I.KINDS && I.KINDS[v.key]) || (I.DEFS && /^def:/.test(v.key) && I.DEFS[v.key.slice(4)]) || null;
      intro = { key: v.key, name: nm ? nm.name : String(v.key).toUpperCase(), start: now(), ready: 0, rel: 0, prevTap: PT.lastTapAt || -1e9 };
      push({ k: 'intro', ph: 'start', key: intro.key, name: intro.name, sinceTap: now() - (PT.lastTapAt || -1e9), on: Object.keys(shown), game: game() });
    }
    if (intro && v) {
      if (!intro.ready && v.t >= TAP_MIN) { intro.ready = now(); push({ k: 'intro', ph: 'ready', key: intro.key }); }
      if (!intro.rel && v.held === false) { intro.rel = now(); push({ k: 'intro', ph: 'release', key: intro.key, name: intro.name, shown: intro.rel - intro.start, readyFor: intro.ready ? intro.rel - intro.ready : -1, tap: PT.lastTapId || 0, tapAt: PT.lastTapAt || 0 }); }
    }
    if (intro && !on) { push({ k: 'intro', ph: 'end', key: intro.key, dur: now() - intro.start }); intro = null; }
  }

  // ---- what "something happened" means after a tap: any of this changed, or the tapped control itself changed
  function game() {
    var u = window.SDUI, s = u && u.state, T = window.SDTutorial;
    return s ? { wave: s.wave, phase: s.phase, gt: Math.round((s.t || 0) * 10) / 10, step: T ? T.step : null, screen: u.screen } : null;
  }
  function sig() {
    var u = window.SDUI, s = u && u.state, R = window.SDRail, T = window.SDTutorial, I = window.SDIntro;
    var parts = [u && u.screen, R && R.tab, R && R.bubble ? 1 : 0, u && u.speed, u && u.dockCollapsed, T && T.step, I && I.active && I.active(),
      s && s.focus, s && JSON.stringify(s.levels), (function () { var C = window.SDCamera, g = C && C.get && C.get(); return g ? [g.following, g.pinned, g.took, Math.round(g.zoom * 20)].join(',') : ''; })(), s && s.defense, s && s.hold, u && u.meta && JSON.stringify(u.meta.pref || {}), u && u.meta && JSON.stringify((u.meta.tut || {}).main)];
    Object.keys(shown).forEach(function (k) { parts.push(k + '=' + shown[k].text); });
    return parts.join('|');
  }
  var muts = []; // [time, target]
  new MutationObserver(function (list) { var t = now(); for (var i = 0; i < list.length; i++) muts.push([t, list[i].target]); if (muts.length > 4000) muts.splice(0, 2000); })
    .observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  var pend = [];
  window.addEventListener('pointerdown', function (ev) {
    var id = ++PT.tapN, tg = ev.target, ia = tg && tg.closest ? tg.closest(INTERACTIVE) : null, I = window.SDIntro;
    var on = Object.keys(shown);
    var inside = []; Object.keys(lastCur).forEach(function (k) { var c = lastCur[k]; if (c.el && c.el.contains(tg)) inside.push(k); });
    var p = { id: id, at: now(), x: Math.round(ev.clientX), y: Math.round(ev.clientY), tgt: describe(tg), ctrl: ia ? describe(ia) : null, ctrlLabel: ia ? label(ia) : null,
      disabled: !!(ia && (ia.disabled || ia.getAttribute('aria-disabled') === 'true')), inside: inside, on: on, intro: !!(I && I.active && I.active()),
      reached: false, sig: sig(), el: ia, persona: PT.persona || null, ev: ev };
    PT.lastTapAt = p.at; PT.lastTapId = id; PT.persona = null;
    pend.push(p);
    push({ k: 'tap', id: id, x: p.x, y: p.y, tgt: p.tgt, ctrl: p.ctrl, ctrlLabel: p.ctrlLabel, disabled: p.disabled, inside: inside, on: on, intro: p.intro, why: p.persona, game: game() });
  }, true);
  // registered after the window listener above: if the game stops the tap at window level, this never fires
  document.addEventListener('pointerdown', function (ev) { var p = pend[pend.length - 1]; if (p && p.ev === ev) p.reached = true; }, true);   // the same event got through (timing missed it when sig() ran slow at load)
  function settleTaps() {
    var t = now();
    while (pend.length && t - pend[0].at >= 700) {
      var p = pend.shift(), local = 0;
      if (p.el) for (var i = 0; i < muts.length; i++) if (muts[i][0] >= p.at && p.el.contains(muts[i][1])) local++;
      push({ k: 'tapResult', id: p.id, reached: p.reached, changed: sig() !== p.sig, local: local });
    }
  }

  // ---- layout: things a phone player would see as broken (each reported once; passing states must hold for two checks in a row)
  var seenL = {}, held = {}, heldNow = {};
  function twice(id) { heldNow[id] = (held[id] || 0) + 1; return heldNow[id] >= 3; }   // three checks in a row: about a second, not a card gliding past
  function lay(issue, key, detail, rect) { var id = issue + '|' + key + '|' + (detail || '').slice(0, 40); if (seenL[id]) return; seenL[id] = 1; push({ k: 'layout', issue: issue, key: key, detail: detail, rect: rect, game: game(), with: Object.keys(lastCur).map(function (k) { return lastCur[k].name; }) }); }
  function layout(cur) {
    var W = innerWidth, H = innerHeight;
    Object.keys(cur).forEach(function (k) {
      var c = cur[k], e = c.el, r = e.getBoundingClientRect();
      if (c.kind === 'screen' || c.kind === 'panel') { /* full-screen layers scroll; only their contents are checked */ }
      else if (r.left < -2 || r.right > W + 2 || r.top < -2 || r.bottom > H + 2) { if (twice('cut' + k)) lay('cutoff', k, c.name + ' runs off the screen', rectOf(e)); }
      e.querySelectorAll('*').forEach(function (n) {
        if (n.children.length > 2 || !n.textContent || !n.textContent.trim()) return;
        var cs = getComputedStyle(n);
        if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.textOverflow === 'ellipsis') && n.scrollWidth > n.clientWidth + 2 && visible(n))
          lay('clipped', k, clean(n.textContent).slice(0, 50), rectOf(n));
      });
      if (c.kind !== 'toast' && c.kind !== 'screen') e.querySelectorAll('button,[role=button]').forEach(function (b) {
        if (!visible(b)) return; var br = b.getBoundingClientRect();
        if (Math.min(br.width, br.height) < 30) lay('small', k, '"' + label(b) + '" is ' + Math.round(br.width) + 'x' + Math.round(br.height) + ' px', rectOf(b));
      });
    });
    // a prompt card sitting on top of the very thing its light is on
    var ring = document.getElementById('sdRing'), tut = cur[Object.keys(cur).filter(function (k) { return /^tut:/.test(k); })[0]];
    if (ring && tut && visible(ring)) {
      var a = ring.getBoundingClientRect(), b = tut.el.getBoundingClientRect(), ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)), iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      var incard = ring.classList.contains('incard');
      var hit = document.elementsFromPoint(a.left + a.width / 2, a.top + a.height / 2).filter(function (n) { return n !== ring && !ring.contains(n); })[0];
      if (!incard && ix * iy > 0 && hit && tut.el.contains(hit) && visible(tut.el, 0.6) && twice('covers' + tut.key)) lay('covers', tut.key, 'the card covers what it points at', rectOf(ring));
      if (!incard && (a.right < 0 || a.left > W || a.bottom < 0 || a.top > H) && twice('off' + tut.key)) lay('offscreen-target', tut.key, 'it points at something off the screen', rectOf(ring));
    }
    // two attention surfaces on top of each other
    var ks = Object.keys(cur).filter(function (k) { var kd = cur[k].kind; return (kd === 'prompt' || kd === 'popover' || kd === 'hint' || kd === 'toast' || kd === 'banner' || kd === 'modal' || kd === 'unknown') && visible(cur[k].el, 0.6); });
    for (var i = 0; i < ks.length; i++) for (var j = i + 1; j < ks.length; j++) {
      var A = cur[ks[i]], B = cur[ks[j]]; if (/toast|banner/.test(A.kind) && /toast|banner/.test(B.kind)) continue;
      var ra = A.el.getBoundingClientRect(), rb = B.el.getBoundingClientRect();
      var ox = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left)), oy = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));
      if (ox * oy > 0.15 * Math.min(ra.width * ra.height, rb.width * rb.height) && twice('ov' + A.key + B.key)) lay('overlap', A.key + ' + ' + B.key, A.name + ' and ' + B.name + ' on top of each other', rectOf(A.el));
    }
  }

  window.addEventListener('error', function (e) { push({ k: 'error', msg: String(e.message), where: (e.filename || '').split('/').pop().split('?')[0] + ':' + e.lineno }); });
  window.addEventListener('unhandledrejection', function (e) { push({ k: 'error', msg: 'unhandled: ' + String(e.reason) }); });

  var lastCur = {}, lastLay = 0;
  function poll() {
    try {
      lastCur = scan(); introScan(); settleTaps();
      if (now() - lastLay > 400) { lastLay = now(); heldNow = {}; layout(lastCur); held = heldNow; }
    } catch (e) { push({ k: 'error', msg: 'observer: ' + e.message }); }
  }
  setInterval(poll, 80);

  // ---- for the runner
  PT.drain = function () {
    poll();
    var ev = PT.ev; PT.ev = [];
    var u = window.SDUI, s = u && u.state, T = window.SDTutorial, I = window.SDIntro, R = window.SDRail, ring = document.getElementById('sdRing'), arrow = document.getElementById('sdArrow');
    var sample = {
      t: now(), screen: u && u.screen, wave: s ? s.wave : 0, phase: s && s.phase, gt: s ? s.t : 0, ended: !!(s && (s.ended || s.overrun)), hold: !!(s && s.hold),
      hp: s && s.shield ? Math.round(100 * s.shield.hp / Math.max(1, s.shield.max)) : null, scrap: s ? Math.floor(s.scrap) : 0,
      step: T ? T.step : null, tut: u && u.meta ? u.meta.tut : null, tab: R ? R.tab : '', bots: s ? s.bots.length : 0,
      intro: I && I.active && I.active() ? (function () { var v = I.view(); return { key: v.key, t: v.t, held: v.held }; })() : null,
      ring: ring && visible(ring) ? rectOf(ring) : null, ringIn: !!(ring && ring.classList.contains('incard')), arrow: !!(arrow && visible(arrow)),
      surfaces: Object.keys(lastCur).map(function (k) { var c = lastCur[k]; return { key: k, kind: c.kind, name: c.name, text: c.text, rect: c.rect, buttons: c.buttons, tapHint: c.tapHint }; })
    };
    return { ev: ev, sample: sample };
  };
  // the runner marks its next tap with why it tapped (shows up in the timeline)
  PT.why = function (w) { PT.persona = w; };
})();
