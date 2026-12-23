/* Stardiver: Planet Defense — long-term screens (workstream C): the Depot (permanent upgrades bought with SP) and the
   Awards list (achievements), both on the skill-tree screen; achievement toasts; the Tactical Readout in the break.
   Logic is in longterm.js (window.SDLong), data in data.js (perm, achievements). Hooks: ui.js tick calls
   SDLongUI.handle(evs, s, meta) each frame; away play reaches it through window.SDAway.events (as ui_stats.js does). */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim, L = window.SDLong;
  if (!D || !Sim || !L) return;
  L.init(D, Sim);

  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function commas(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function U() { return window.SDUI || null; }
  function M() { var u = U(); return u ? u.meta : null; }

  var css = document.createElement('style');
  css.textContent =
    '#sdlRow{display:flex;gap:6px;margin-top:6px}' +
    '#sdlRow button{flex:1;font-size:10.5px;letter-spacing:.18em;font-weight:600;min-height:40px;text-transform:uppercase;border-color:var(--hair)}' +
    '#sdlRow button.on{background:rgba(232,193,112,.12);color:var(--text);border-color:rgba(232,193,112,.5)}' +
    '#sdlRow .tc{display:block;font-size:9.5px;font-weight:500;color:var(--dim);letter-spacing:.08em;margin-top:1px}' +
    '#sdlTitle{font-size:11px;color:var(--gold);letter-spacing:.14em;margin-top:4px;text-transform:uppercase}#sdlTitle:empty{display:none}' +
    '.sdl-item{border:1px solid var(--hair);border-radius:14px;padding:10px 12px;margin:0 0 8px;background:rgba(255,255,255,.02)}' +
    '.sdl-item.got{border-color:rgba(232,193,112,.45)}.sdl-item.max{border-color:rgba(127,224,194,.4)}' +
    '.sdl-h{display:flex;justify-content:space-between;gap:8px;align-items:baseline}.sdl-n{font-size:13.5px;font-weight:600;color:var(--text)}' +
    '.sdl-r{font-size:11px;color:var(--gold);white-space:nowrap}.sdl-d{font-size:12px;color:var(--dim);margin-top:3px;line-height:1.35}' +
    '.sdl-item.locked .sdl-n{color:var(--dim)}.sdl-item button{margin-top:8px;width:100%;min-height:44px;font-size:12px}' +
    '.sdl-note{font-size:11.5px;color:var(--dim);margin:2px 0 12px;line-height:1.4}' +
    '.sdl-tl{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}.sdl-tl button{min-height:36px;font-size:11px;padding:0 10px}.sdl-tl button.on{color:var(--gold);border-color:var(--gold)}' +
    '.toast.sdl-toast{color:var(--gold);border-color:rgba(232,193,112,.5)}.toast.sdl-read{color:var(--accent);white-space:normal;max-width:320px;text-align:center}';
  document.head.appendChild(css);

  /* ---------- toasts ---------- */
  function toast(text, cls, ms) {
    var box = $('toasts'); if (!box) return;
    var t = document.createElement('div'); t.className = 'toast ' + (cls || 'sdl-toast'); t.textContent = text;
    if (ms) t.style.animationDuration = (ms / 1000) + 's';
    box.appendChild(t); setTimeout(function () { t.remove(); }, (ms || 2700) + 100);
  }
  var queue = [], qT = 0;
  function announce(list, paidLater) {
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      queue.push('Award: ' + a.name + (a.sp ? ' · +' + a.sp + ' SP' + (paidLater ? ' after this run' : '') : ''));
    }
  }
  function drain(now) { if (queue.length && now >= qT) { toast(queue.shift()); qT = now + 1400; } }

  /* ---------- the Tactical Readout (permanent upgrade): the next wave's makeup, once, at the start of each break ---------- */
  var BNAME = { mite: 'Mites', dropper: 'Droppers', bulwark: 'Bulwarks', hive: 'Hives' };
  function readout(s) {
    var n = L.nextWave(s); if (!n) return;
    var parts = [], order = Object.keys(n.counts).sort(function (a, b) { return n.counts[b] - n.counts[a]; });
    for (var i = 0; i < order.length; i++) {
      var k = order[i], nm = BNAME[k] || (D.bots[k] && D.bots[k].name ? D.bots[k].name + (/s$/.test(D.bots[k].name) ? '' : 's') : k);
      parts.push(n.counts[k] + ' ' + (n.counts[k] === 1 ? nm.replace(/([^i])s$/, '$1') : nm));
    }
    if (n.boss) parts.push(n.boss === 'super' ? 'a Dreadnought' : 'a Warden');
    toast('Wave ' + n.w + ': ' + parts.join(', '), 'sdl-read', 4200);
  }

  /* ---------- per-frame hook ---------- */
  var lastMeta = null, endDone = null;
  function prep(meta) { if (meta !== lastMeta || !meta.ach || !meta.perm) { L.ensure(meta); lastMeta = meta; } }
  function handle(evs, s, meta) {
    if (!meta) return;
    prep(meta);
    var live = !!(s && !s.ended && !s.overrun);
    if (s && evs && evs.length) {
      var got = L.onEvents(evs, s, meta);
      if (got.length) announce(got, live);
      if (live && (L.permLv(meta, 'readout') || (Sim.cmdOn && Sim.cmdOn() && Sim.cmdHas(meta, 'readout')))) for (var i = 0; i < evs.length; i++) if (evs[i].k === 'clear') { readout(s); break; }
    }
    if (s && (s.ended || s.overrun) && endDone !== s) {   // the run just ended: prestige by choice, runs finished
      endDone = s;
      var e = L.onRunEnd(s, meta, !!s.overrun);
      if (e.length) { announce(e, false); refreshTree(); save(); }
    }
  }
  // away play: the wave in progress resolves on its own (ui.js); its events count like live ones
  (function () {
    var A = window.SDAway = window.SDAway || {}, prev = typeof A.events === 'function' ? A.events : null;
    A.events = function (evs, st) {
      try { var meta = (st && st.meta) || M(); if (meta && st) { prep(meta); announce(L.onEvents(evs, st, meta), !st.ended && !st.overrun); } } catch (e) { /* never break away play */ }
      if (prev) prev(evs, st);
    };
  })();
  function save() { var u = U(); if (u && u.save) try { u.save(); } catch (e) { /* ignore */ } }

  /* ---------- Depot and Awards on the skill-tree screen ---------- */
  var tree = $('tree'), head = $('treeHead'), body = $('treeBody'), tabs = $('tabs');
  var mode = null, row = null, titleEl = null;
  if (head && body && tabs) {
    row = document.createElement('div'); row.id = 'sdlRow';
    row.innerHTML = '<button type="button" data-sdl="depot">Depot<span class="tc"></span></button><button type="button" data-sdl="awards">Awards<span class="tc"></span></button>';
    titleEl = document.createElement('div'); titleEl.id = 'sdlTitle';
    tabs.parentNode.insertBefore(row, tabs.nextSibling);
    var st = $('treeStats'); if (st) st.parentNode.insertBefore(titleEl, st.nextSibling);
    row.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-sdl]') : null; if (!b) return;
      show(b.getAttribute('data-sdl'));
    });
    tabs.addEventListener('click', function (ev) { if (ev.target.closest && ev.target.closest('[data-tab]')) { mode = null; marks(); } });
    body.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-lbuy],[data-ltitle]') : null; if (!b || !mode) return;
      var meta = M(); if (!meta) return;
      if (b.hasAttribute('data-lbuy')) {
        if (L.buyPerm(meta, b.getAttribute('data-lbuy'))) { announce(L.checkMeta(meta, null)); save(); refreshTree(); }
      } else { L.setTitle(meta, b.getAttribute('data-ltitle')); save(); render(); }
    });
  }
  function marks() {
    if (!row) return;
    var bs = row.querySelectorAll('[data-sdl]');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-sdl') === mode);
    if (mode) { var tb = tabs.querySelectorAll('button'); for (var j = 0; j < tb.length; j++) tb[j].classList.remove('on'); }
  }
  function counts() {
    var meta = M(); if (!row || !meta) return;
    prep(meta);
    var n = 0, have = 0, ks = L.permDefs();
    for (var i = 0; i < ks.length; i++) { n += D.perm[ks[i]].cost.length; have += L.permLv(meta, ks[i]); }
    var tc = row.querySelectorAll('.tc'), a = String(have) + '/' + n, b = L.count(meta) + '/' + L.list().length;
    if (tc[0].textContent !== a) tc[0].textContent = a;
    if (tc[1].textContent !== b) tc[1].textContent = b;
    var t = meta.ach.title ? 'Title: ' + meta.ach.title : '';
    if (titleEl.textContent !== t) titleEl.textContent = t;
  }
  function show(m) { mode = m; marks(); render(); body.scrollTop = 0; }
  // after a purchase: the tree screen re-renders (SP shown in its header), then this view is put back
  function refreshTree() {
    var u = U(); if (!u || u.screen !== 'tree' || !body) return;
    var m = mode, top = body.scrollTop;
    try { u.openTree(); } catch (e) { /* ignore */ }
    if (m) { mode = m; marks(); render(); body.scrollTop = top; }
    counts();
  }
  function render() {
    var meta = M(); if (!meta || !body || !mode) return;
    prep(meta);
    var h = '';
    if (mode === 'depot') {
      h += '<p class="sdl-note">Permanent upgrades, bought with SP. They change how a run plays, never how hard your guns hit, and they stay through every prestige. You have <b>' + (window.SDDev && window.SDDev.money ? '\u221e' : commas(meta.sp)) + '</b> SP.</p>';
      var ks = L.permDefs();
      for (var i = 0; i < ks.length; i++) {
        var k = ks[i], P = D.perm[k], lv = L.permLv(meta, k), maxed = lv >= P.cost.length, c = L.permCost(meta, k), can = !maxed && meta.sp >= c;
        h += '<div class="sdl-item' + (maxed ? ' max' : lv ? ' got' : '') + '"><div class="sdl-h"><span class="sdl-n">' + esc(P.name) + '</span><span class="sdl-r">' +
          (P.cost.length > 1 ? 'Level ' + lv + '/' + P.cost.length : lv ? 'Owned' : '') + '</span></div>' +
          '<div class="sdl-d">' + esc(P.desc) + '. ' + (lv ? 'Now: ' + esc(L.permText(k, lv)) + '.' : '') +
          (!maxed ? ' Next: ' + esc(L.permText(k, lv + 1)) + '.' : '') + '</div>' +
          (maxed ? '' : '<button type="button" class="' + (can ? 'primary' : '') + '" data-lbuy="' + k + '"' + (can ? '' : ' disabled') + '>' +
            (can ? 'Buy · ' + commas(c) + ' SP' : 'Needs ' + commas(c) + ' SP') + '</button>') + '</div>';
      }
    } else {
      var got = L.count(meta), all = L.list(), tl = L.titles(meta);
      h += '<p class="sdl-note">' + got + ' of ' + all.length + ' earned. SP from an achievement earned in a run is paid when that run ends.</p>';
      if (tl.length) {
        h += '<div class="sdl-tl"><button type="button" data-ltitle=""' + (meta.ach.title ? '' : ' class="on"') + '>No title</button>';
        for (var t = 0; t < tl.length; t++) h += '<button type="button" data-ltitle="' + esc(tl[t]) + '"' + (meta.ach.title === tl[t] ? ' class="on"' : '') + '>' + esc(tl[t]) + '</button>';
        h += '</div>';
      }
      var A = meta.ach;
      for (var j = 0; j < all.length; j++) {
        var a = all[j], g = L.has(meta, a.id), w = a.when || {}, prog = '';
        if (!g && w.kills) prog = ' (' + commas(A.kills) + ' so far)';
        if (!g && w.dn > 1) prog = ' (' + A.dn + ' so far)';
        h += '<div class="sdl-item' + (g ? ' got' : ' locked') + '"><div class="sdl-h"><span class="sdl-n">' + (g ? '' : '') + esc(a.name) + '</span><span class="sdl-r">' +
          (a.sp ? '+' + a.sp + ' SP' : '') + (a.title ? (a.sp ? ' · ' : '') + 'title' : '') + (g ? ' · earned' : '') + '</span></div>' +
          '<div class="sdl-d">' + esc(a.desc) + esc(prog) + (a.title ? '. Title: ' + esc(a.title) : '') + '</div></div>';
      }
    }
    body.innerHTML = h;
    counts();
  }

  // meta-only achievements (tree, Mastery) are noticed on the tree screen, paid at once, and the header is refreshed
  var nextT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    drain(now);
    if (now < nextT) return;
    nextT = now + 250;
    var u = U(), meta = M(); if (!u || !meta) return;
    prep(meta);
    if (u.screen === 'tree') {
      var s = u.state, e = L.checkMeta(meta, s && !s.ended && !s.overrun ? s : null);
      if (e.length) { announce(e, false); save(); refreshTree(); }
      if (mode && tree && tree.classList.contains('hidden')) mode = null;
      counts();
    }
  }
  requestAnimationFrame(frame);

  window.SDLongUI = { handle: handle, show: show, toast: toast, announce: announce, get mode() { return mode; } };
})();
