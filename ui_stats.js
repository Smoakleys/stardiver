/* Stardiver: Planet Defense — battle stats (#10), run summary and run history.
   A collector that only reads what the sim reports (events + the s.dealt damage counter); it never changes the sim.
   Hooks in ui.js: the frame loop calls SDStats.handle(evs, s, meta); the overrun card and the prestige dialog call
   SDStats.decorate(card, s, meta, kind). Away play (ui.js awayResolve) arrives through window.SDAway.events.
   Kept in its own localStorage key, so the game save format is untouched. */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim;
  if (!D || !Sim) return;
  var KEY = 'stardiver_stats_v1', HIST = 20, MAXW = 600;
  var SRC_WP = { chain: 'mortar', burn: 'mortar' };   // Chain Detonation and Incendiary clouds are the Mortar's damage

  /* ---------- small helpers ---------- */
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function commas(n) { var s = String(Math.floor(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (n < 0 ? '-' : '') + s; }
  function big(n) { var U = window.SDUI; return U && U.fmt ? U.fmt(n) : String(Math.floor(n)); }
  // whole numbers with commas (exact up to a trillion, then the game's K/M/B format)
  function int(n) { n = +n || 0; if (Math.abs(n) >= 1e12) return big(n); return commas(Math.round(n)); }
  // fixed decimals with commas on the whole part
  function dec(n, d) { n = +n || 0; if (Math.abs(n) >= 1e12) return big(n); var t = n.toFixed(d), i = t.indexOf('.');
    return i < 0 ? commas(+t) : (n < 0 && +t.slice(0, i) === 0 ? '-' : '') + commas(+t.slice(0, i)) + t.slice(i); }
  // a damage figure: 2 decimals under 100, 1 under 10,000, whole above
  function dmgv(n) { n = +n || 0; return Math.abs(n) < 100 ? dec(n, 2) : Math.abs(n) < 10000 ? dec(n, 1) : int(n); }
  function pct(a, b) { return b > 0 ? (a / b * 100).toFixed(1) + '%' : '0.0%'; }
  function clock(sec) { sec = Math.max(0, Math.floor(sec || 0)); var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s; }
  function cap(t) { t = String(t); return t.charAt(0).toUpperCase() + t.slice(1); }
  function add(o, k, v) { o[k] = (o[k] || 0) + v; }
  function sum(o) { var t = 0; for (var k in o) t += o[k]; return t; }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  var errShown = false;
  function report(e) { if (!errShown) { errShown = true; if (window.console) console.error('SDStats error', e); } }

  /* ---------- names ---------- */
  function botName(t) { var b = D.bots && D.bots[t]; return (b && b.name) || cap(t); }
  function plural(n) { return /s$/.test(n) ? n : n + 's'; }
  var gunOwner = null, gunDmg = null, bombOwner = null, bombDmg = null;
  function guns() {
    if (gunOwner) return;
    gunOwner = {}; gunDmg = {};
    for (var t in D.bots) { var b = D.bots[t], g = b && b.gun;
      if (g && g.type && !gunOwner[g.type]) { gunOwner[g.type] = t; gunDmg[g.type] = g.dmg; }
      if (b && b.bombDmg && (bombDmg === null || b.bombDmg > bombDmg)) { bombDmg = b.bombDmg; bombOwner = t; } }
  }
  function drillOwner() { for (var t in D.bots) if (D.bots[t] && D.bots[t].drill) return t; return 'dropper'; }
  function srcLabel(k) {
    guns();
    if (k === 'drill') return plural(botName(drillOwner())) + ' drilling';
    if (k === 'bomb') return botName(bombOwner || 'super') + ' bombs';
    var p = k.indexOf(':'), kind = k.slice(0, p), t = k.slice(p + 1);
    if (kind === 'ram') return plural(botName(t)) + ' ramming';
    if (kind === 'shot') return (gunOwner[t] ? botName(gunOwner[t]) : cap(t)) + ' fire';
    return cap(k);
  }
  function wpName(wp) { var W = D.weapons && D.weapons[wp]; return (W && W.name) || (wp === 'emp' ? 'EMP' : cap(wp)); }
  function wpOf(src) { return SRC_WP[src] || src || 'other'; }
  // weapons to list: in this run's levels and either levelled, or with an upgrade button that is not hidden (locked slots stay out)
  function weaponKeys(s) {
    var out = [];
    for (var wp in D.weapons) {
      if (!s || !s.levels || s.levels[wp] === undefined) continue;
      var b = document.querySelector('.up[data-wp="' + wp + '"]');
      var open = window.SDSim && window.SDSim.unlocked ? window.SDSim.unlocked(s, wp) && window.SDSim.built(s, wp) : (b && !(b.closest && b.closest('.hidden,[hidden],.locked')));
      if (s.levels[wp] > 0 || open) out.push(wp);
    }
    return out;
  }

  /* ---------- expected zone damage of one cause (for attributing the zone events that precede it) ---------- */
  function zoneMult() { return D.shield && typeof D.shield.zoneMult === 'number' ? D.shield.zoneMult : 1; }
  function expLeak(t) { var b = D.bots[t]; return b && typeof b.leak === 'number' ? b.leak : null; }
  function expShot(t) { guns(); var v = t === 'bomb' ? bombDmg : gunDmg[t]; return typeof v === 'number' ? v * zoneMult() : null; }
  function drillCap() { var m = 0; for (var t in D.bots) if (D.bots[t] && D.bots[t].drill > m) m = D.bots[t].drill; return (m || 2.5) * 0.25; }

  /* ---------- store ---------- */
  function blank() { return { v: 1, cur: null, cp: null, hist: [], best: {}, life: { realT: 0, sp: 0, runs: 0 } }; }
  function loadStore() {
    try { var raw = window.localStorage.getItem(KEY); if (raw) { var d = JSON.parse(raw); if (d && d.v === 1 && d.hist instanceof Array) {
      d.best = d.best || {}; d.life = d.life || { realT: 0, sp: 0, runs: 0 }; return d; } } } catch (e) { /* blocked or broken: start clean */ }
    return blank();
  }
  var store = loadStore(), dirty = false, lastPersist = 0;
  function persist() { dirty = false; lastPersist = nowMs(); try { window.localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* storage blocked */ } }

  /* ---------- run tracking ---------- */
  var lastS = null, booted = false, lastNow = 0, pend = [];
  function newCur(s, meta, partial) {
    return { runNo: meta.runs, at: Date.now(), wave0: s.wave, life0: meta.lifetimeSp, best0: meta.bestWave, partial: !!partial,
      simT: 0, realT: 0, lastST: s.t, dealt: {}, raw: {}, base: {}, kills: {}, ktype: {}, killN: 0,
      taken: {}, shield: {}, scrap: 0, waves: [], ws: { w: s.wave, st: s.t, dealt: {}, scrap: 0, taken: 0 }, done: false };
  }
  function attach(s, meta) {
    var c = store.cur, first = !booted;
    booted = true; lastS = s; pend.length = 0;
    // a reset save (fewer runs than the history knows) also clears the stats
    if (store.hist.length && meta.runs < (store.hist[0].n || 0)) { store = blank(); c = null; }
    if (first && c && !c.done && c.runNo === meta.runs && !(s.t < 0.5 && c.lastST > 0.5)) {   // a fresh run (t = 0) never resumes old stats
      // same run after a reload. A mid-wave reload replays the wave from its start: go back to the stats taken there
      if (s.t < c.lastST - 1e-6) {
        var cp = store.cp, rt = c.realT;
        if (cp && cp.runNo === c.runNo && cp.lastST <= s.t + 1e-6 && s.phase !== 'break' && cp.ws && cp.ws.w === s.wave) { c = copy(cp); c.realT = rt; }
        else c.lastST = s.t;
        store.cur = c;
      }
      c.base = {};   // this state object was made by this page load: everything in its damage counter is new
      if (!c.ws) c.ws = { w: s.wave, st: s.t, dealt: copy(c.dealt), scrap: c.scrap, taken: sum(c.taken) };
    } else {
      store.cur = newCur(s, meta, s.t > 0.5);
      store.cp = null;
    }
    dirty = true;
  }

  function attr(c, key, E) {
    var cut = drillCap(), got = 0, i = pend.length - 1;
    if (E === null) i = -1, got = sum(pend);
    else while (i >= 0) { var a = pend[i]; if (got >= E * (1 - 1e-9) - 1e-9 && a <= cut) break; got += a; i--; }
    var rest = 0; for (var j = 0; j <= i; j++) rest += pend[j];
    if (rest > 0) add(c.taken, 'drill', rest);
    if (got > 0) add(c.taken, key, got);
    pend.length = 0;
  }
  function feed(evs, s) {
    var c = store.cur; if (!c || c.done) return;
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      switch (e.k) {
        case 'zone': pend.push(+e.amt || 0); break;
        case 'impact': attr(c, 'ram:' + e.type, expLeak(e.type)); break;
        case 'ehit': attr(c, e.type === 'bomb' ? 'bomb' : 'shot:' + e.type, expShot(e.type)); break;
        case 'shieldhit': add(c.shield, e.type === 'bomb' ? 'bomb' : 'shot:' + e.type, +e.dmg || 0); break;
        case 'kill': add(c.kills, wpOf(e.src), 1); add(c.ktype, e.type, 1); c.killN++; c.scrap += +e.v || 0; break;
        case 'clear':
          c.scrap += +e.bonus || 0;
          if (c.waves.length < MAXW) c.waves.push({ w: e.w, t: Math.max(0, s.t - (c.ws && c.ws.w === e.w ? c.ws.st : s.t)), p: e.perfect ? 1 : 0 });
          break;
        case 'wave': {
          var st = s.snap && typeof s.snap.t === 'number' ? s.snap.t : s.t;
          if (pend.length) attr(c, 'drill', null);
          syncDealt(c, s);
          c.ws = { w: e.w, st: st, dealt: copy(c.dealt), scrap: c.scrap, taken: sum(c.taken) };
          var cp = copy(c); cp.simT = c.simT + Math.max(0, st - c.lastST); cp.lastST = st; store.cp = cp;
          break;
        }
      }
    }
    if (pend.length) attr(c, 'drill', null);   // zone damage with no ram or hit after it is drilling
  }
  function syncDealt(c, s) {
    var dl = s.dealt || {};
    for (var k in dl) { var v = dl[k], b = c.base[k] || 0, d = v - b;
      if (d < 0) d = v;                       // the counter restarted (new state object)
      if (d > 0) { add(c.raw, k, d); add(c.dealt, wpOf(k), d); }
      c.base[k] = v; }
  }
  function clockStep(c, s, dtR) {
    if (s.t > c.lastST) { c.simT += s.t - c.lastST; if (!s.ended && !s.overrun) { c.realT += dtR; store.life.realT += dtR; } }
    c.lastST = s.t;
  }

  function handle(evs, s, meta) {
    try {
      var n = nowMs(), dtR = lastNow ? Math.min(0.25, Math.max(0, (n - lastNow) / 1000)) : 0; lastNow = n;
      if (!s || !meta) return;
      if (s !== lastS) attach(s, meta);
      var c = store.cur;
      if (c && !c.done) {
        if (evs && evs.length) feed(evs, s);
        syncDealt(c, s);
        clockStep(c, s, dtR);
        dirty = true;
        if (s.ended) finalize(s, meta);
      }
      if (panelOpen && n - panelT > 400 && !panelHeld) { panelT = n; renderPanel(); }
      if (dirty && n - lastPersist > 5000) persist();
    } catch (e) { report(e); }
  }
  // away play (ui.js resolves the wave in progress with Sim.resolveWave and passes each step's events here)
  function awayEvents(evs, s) {
    try {
      var U = window.SDUI, meta = (s && s.meta) || (U && U.meta); if (!s || !meta) return;   // at boot SDUI is not defined yet
      if (s !== lastS) attach(s, meta);
      var c = store.cur; if (!c || c.done) return;
      feed(evs, s); syncDealt(c, s); clockStep(c, s, 0); dirty = true;
    } catch (e) { report(e); }
  }
  (function () {
    var A = window.SDAway = window.SDAway || {}, prev = typeof A.events === 'function' ? A.events : null;
    A.events = function (evs, st) { awayEvents(evs, st); if (prev) prev(evs, st); };
  })();

  /* ---------- records ---------- */
  function topCause(taken) { var best = null, bv = 0; for (var k in taken) if (taken[k] > bv) { bv = taken[k]; best = k; } return best ? { k: best, v: bv } : null; }
  function bestPrev() {
    var b = store.best || {};
    return { wave: b.wave || 0, sp: b.sp || 0, sph: b.sph || 0, kills: b.kills || 0, scrap: b.scrap || 0 };
  }
  function makeRec(s, meta, c, end, sp) {
    return { n: c.runNo + 1, end: end, wave: s.wave, cleared: s.highestCleared, warp: s.warp || 0, realT: c.realT, simT: c.simT, sp: sp,
      kills: c.killN, kw: copy(c.kills), dw: copy(c.dealt), taken: copy(c.taken), shield: copy(c.shield), scrap: c.scrap,
      waves: c.waves.length, at: Date.now(), partial: c.partial };
  }
  function sph(rec) { return rec.realT > 0 ? rec.sp / (rec.realT / 3600) : 0; }
  var lastRec = null;
  function finalize(s, meta) {
    var c = store.cur;
    if (!c || c.done) return lastRec;
    if (pend.length) attr(c, 'drill', null);
    syncDealt(c, s);
    var forced = !!s.overrun, gain = (meta.lifetimeSp || 0) - (c.life0 || 0);
    if (!(gain > 0)) gain = Math.max(0, Sim.prestigeValue(s, forced) || 0);   // SP not booked yet: what the run pays
    var rec = makeRec(s, meta, c, forced ? 'overrun' : 'prestige', gain);
    rec.prev = bestPrev(); rec.prev.wave = Math.max(rec.prev.wave, c.best0 || 0);
    c.done = true;
    store.hist.unshift(rec); if (store.hist.length > HIST) store.hist.length = HIST;
    var b = store.best = store.best || {};
    b.wave = Math.max(b.wave || 0, rec.cleared); b.sp = Math.max(b.sp || 0, rec.sp); b.kills = Math.max(b.kills || 0, rec.kills);
    b.scrap = Math.max(b.scrap || 0, rec.scrap); if (rec.realT >= 60) b.sph = Math.max(b.sph || 0, sph(rec));
    store.life.sp += rec.sp; store.life.runs++; store.life.doneT = (store.life.doneT || 0) + rec.realT;
    store.cp = null; lastRec = rec;
    persist();
    return rec;
  }
  function preview(s, meta) {
    var c = store.cur; if (!c) return null;
    syncDealt(c, s);
    var rec = makeRec(s, meta, c, 'preview', Math.max(0, Sim.prestigeValue(s, false) || 0));
    rec.prev = bestPrev(); rec.prev.wave = Math.max(rec.prev.wave, c.best0 || 0);
    return rec;
  }

  /* ---------- run summary (overrun / prestige card) ---------- */
  function cmp(v, prev, fmtf, higher) {
    if (!(prev > 0)) return '';
    if (v > prev && higher !== false) return ' <b class="sds-new">NEW BEST</b>';
    return ' <span class="dim">best ' + fmtf(prev) + '</span>';
  }
  function whyLine(rec) {
    var tot = sum(rec.taken), t = topCause(rec.taken);
    if (!t || !(tot > 0)) return rec.end === 'overrun' ? 'The planet fell.' : 'No planet damage taken this run.';
    return srcLabel(t.k) + ' did ' + pct(t.v, tot) + ' of the damage (' + dec(t.v, 2) + ' of ' + dec(tot, 2) + ' planet HP).';
  }
  function takenRows(taken, limit) {
    var tot = sum(taken), ks = Object.keys(taken).filter(function (k) { return taken[k] > 0; }).sort(function (a, b) { return taken[b] - taken[a]; });
    if (!ks.length) return '<div class="sds-row dim">None</div>';
    return ks.slice(0, limit || 99).map(function (k) {
      return '<div class="sds-row"><span>' + esc(srcLabel(k)) + '</span><span class="num">' + dec(taken[k], 2) + ' <span class="dim">' + pct(taken[k], tot) + '</span></span></div>';
    }).join('');
  }
  function killRows(kw, dw) {
    var tk = sum(kw), td = sum(dw), ks = Object.keys(dw).concat(Object.keys(kw)).filter(function (k, i, a) { return a.indexOf(k) === i; });
    ks.sort(function (a, b) { return (dw[b] || 0) - (dw[a] || 0); });
    if (!ks.length) return '<div class="sds-row dim">None</div>';
    return ks.map(function (k) {
      return '<div class="sds-row"><span>' + esc(wpName(k)) + '</span><span class="num">' + int(kw[k] || 0) + ' kills <span class="dim">' + pct(kw[k] || 0, tk) +
        '</span> · ' + int(dw[k] || 0) + ' dmg <span class="dim">' + pct(dw[k] || 0, td) + '</span></span></div>';
    }).join('');
  }
  function histRows(limit) {
    if (!store.hist.length) return '<div class="sds-row dim">No finished runs yet.</div>';
    return store.hist.slice(0, limit || HIST).map(function (r) {
      var t = topCause(r.taken), tot = sum(r.taken);
      return '<div class="sds-hist"><div class="sds-row"><span>Run ' + r.n + ' · ' + (r.end === 'overrun' ? 'overrun' : 'prestige') + ' · wave ' + r.wave +
        '</span><span class="num">' + clock(r.realT) + ' · +' + int(r.sp) + ' SP · ' + dec(sph(r), 1) + '/h</span></div>' +
        '<div class="sds-sub dim">' + int(r.kills) + ' kills · ' + r.waves + ' waves cleared' +
        (t && tot > 0 ? ' · ' + esc(srcLabel(t.k)) + ' ' + pct(t.v, tot) : '') + (r.partial ? ' · tracked from mid-run' : '') + '</div></div>';
    }).join('');
  }
  function summaryHtml(rec) {
    var P = rec.prev || {}, h = '<div class="sds-sum">';
    if (rec.end === 'overrun') h += '<p class="sds-why">' + esc(whyLine(rec)) + '</p>';
    h += '<div class="sds-grid">' +
      '<div><span class="dim">Time</span><b class="num">' + clock(rec.realT) + '</b><i class="dim">battle ' + clock(rec.simT) + '</i></div>' +
      '<div><span class="dim">Waves cleared</span><b class="num">' + rec.cleared + '</b><i>' + cmp(rec.cleared, P.wave, String) + '</i></div>' +
      '<div><span class="dim">Kills</span><b class="num">' + int(rec.kills) + '</b><i>' + cmp(rec.kills, P.kills, int) + '</i></div>' +
      '<div><span class="dim">SP ' + (rec.end === 'preview' ? 'if you prestige' : 'earned') + '</span><b class="num">+' + int(rec.sp) + '</b><i>' + cmp(rec.sp, P.sp, int) + '</i></div>' +
      '<div><span class="dim">SP per hour</span><b class="num">' + dec(sph(rec), 1) + '</b><i>' + (rec.realT >= 60 ? cmp(sph(rec), P.sph, function (v) { return dec(v, 1); }) : '') + '</i></div>' +
      '<div><span class="dim">Scrap earned</span><b class="num">' + int(rec.scrap) + '</b><i>' + cmp(rec.scrap, P.scrap, int) + '</i></div>' +
      '</div>';
    if (rec.partial) h += '<p class="dim sds-note">Stats were tracked from the middle of this run, so they cover part of it.</p>';
    h += '<div class="sds-h">KILLS AND DAMAGE BY WEAPON</div>' + killRows(rec.kw, rec.dw);
    h += '<div class="sds-h">PLANET DAMAGE TAKEN · ' + dec(sum(rec.taken), 2) + ' HP</div>' + takenRows(rec.taken, 6);
    if (rec.end !== 'overrun' && sum(rec.taken) > 0) h += '<p class="dim sds-note">' + esc(whyLine(rec)) + '</p>';
    h += '<div class="sds-h">LAST ' + Math.min(HIST, store.hist.length) + ' RUNS</div>' + histRows(HIST);
    return h + '</div>';
  }
  function decorate(card, s, meta, kind) {
    if (!card || !s || !meta) return;
    if (s !== lastS) attach(s, meta);
    var rec = kind === 'overrun' ? finalize(s, meta) : preview(s, meta);
    if (!rec) return;
    var old = card.querySelector('.sds-sum'); if (old) old.remove();
    var wrap = document.createElement('div'); wrap.innerHTML = summaryHtml(rec);
    var node = wrap.firstChild, btns = card.querySelector('.btns');
    if (btns) card.insertBefore(node, btns); else card.appendChild(node);
    scrollable(node);
  }
  // the page blocks touchmove outside the tree list; let these lists scroll
  function scrollable(node) { node.addEventListener('touchmove', function (ev) { if (!ev.touches || ev.touches.length < 2) ev.stopPropagation(); }, { passive: true }); }

  /* ---------- stats panel (the game keeps running) ---------- */
  var panel = null, panelBody = null, panelOpen = false, panelT = 0, panelHeld = false;
  function hitAt(s, wp, L) {
    var W = D.weapons[wp]; if (!W || typeof W.dmg !== 'number' || !s || !s.levels) return null;
    var t = Object.create(s); t.levels = {}; for (var k in s.levels) t.levels[k] = s.levels[k]; t.levels[wp] = L;
    var m; try { m = Sim.wpMult(t, wp); } catch (e) { return null; }
    return isFinite(m) ? W.dmg * m : null;
  }
  function build() {
    if (panel) return;
    panel = document.createElement('div'); panel.id = 'sdStats'; panel.className = 'sds-panel hidden';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Battle stats');
    panel.innerHTML = '<div class="sds-head"><span>BATTLE STATS</span><button class="sds-x" data-sds="close" aria-label="Close stats">' +
      '<svg class="ic" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div><div class="sds-body"></div>';
    document.body.appendChild(panel);
    panelBody = panel.querySelector('.sds-body');
    scrollable(panelBody);
    panel.addEventListener('pointerdown', function () { panelHeld = true; });
    ['pointerup', 'pointercancel'].forEach(function (n) { panel.addEventListener(n, function () { setTimeout(function () { panelHeld = false; }, 0); }); });
    panel.addEventListener('click', function (ev) {
      var t = ev.target.closest ? ev.target.closest('[data-sds]') : null; if (!t) return;
      var a = t.getAttribute('data-sds');
      if (a === 'close') { close(); return; }
      if (a.indexOf('pref:') === 0) {
        var p = a.split(':'), U = window.SDUI, meta = U && U.meta;
        if (meta && Sim.setPref(meta, p[1], p[2])) { if (U.save) U.save(); if (window.SDHud && window.SDHud.refresh) window.SDHud.refresh(); renderPanel(); }
      }
    });
  }
  function place() {
    if (!panel) return;
    var top = document.getElementById('top'), dock = document.getElementById('dock');
    var t = top ? top.getBoundingClientRect().bottom : 40, b = dock ? dock.getBoundingClientRect().top : window.innerHeight - 90;
    if (!(b > t + 160)) b = window.innerHeight - 90;
    panel.style.top = Math.round(t + 6) + 'px';
    panel.style.maxHeight = Math.max(200, Math.round(b - t - 12)) + 'px';
  }
  function open() { build(); panelOpen = true; panel.classList.remove('hidden'); place(); renderPanel(); }
  function close() { if (!panel) return; panelOpen = false; panel.classList.add('hidden'); }
  function toggle() { if (panelOpen) close(); else open(); }
  window.addEventListener('resize', function () { if (panelOpen) setTimeout(place, 80); });

  function prefCtl(meta, s, wp) {
    var cur = (s ? Sim.pref(s, wp) : (meta.pref && meta.pref[wp])) || 'closest';
    return '<span class="sds-seg">' + Sim.PREFS.map(function (p) {
      return '<button data-sds="pref:' + wp + ':' + p + '" class="' + (p === cur ? 'on' : '') + '" aria-pressed="' + (p === cur) + '">' + p + '</button>';
    }).join('') + '</span>';
  }
  function renderPanel() {
    if (!panel || !panelOpen) return;
    var U = window.SDUI, s = U && U.state, meta = U && U.meta, c = store.cur;
    if (!s || !meta || !c) { panelBody.innerHTML = '<p class="dim">No run in progress.</p>' + '<div class="sds-h">LAST RUNS</div>' + histRows(HIST); return; }
    syncDealt(c, s);
    var h = '', P = D.world, totHP = P.zones * P.zoneHP, hp = 0; for (var z = 0; z < s.zones.length; z++) hp += Math.max(0, s.zones[z]);
    var ws = c.ws || { st: s.t, dealt: {}, scrap: 0, taken: 0 }, inBreak = s.phase === 'break';
    var wt = Math.max(0, s.t - ws.st), sp = Math.max(0, Sim.prestigeValue(s, false) || 0), sh = s.shield;
    // run
    h += '<div class="sds-h">THIS RUN</div>';
    h += row('Wave', (inBreak ? s.wave + ' cleared, ' + (s.wave + 1) + ' next' : s.wave + ' in progress') + ' · ' + s.highestCleared + ' cleared');
    h += row('Planet health', dec(hp, 2) + ' / ' + int(totHP) + ' <span class="dim">' + pct(hp, totHP) + '</span>');
    if (sh && sh.max > 0) h += row('Shield', dec(Math.max(0, sh.hp), 1) + ' / ' + dec(sh.max, 1));
    h += row('Time played', clock(c.realT) + ' <span class="dim">battle time ' + clock(c.simT) + '</span>');
    h += row('Scrap earned', int(c.scrap));
    h += row('Scrap per minute', (c.simT > 0 ? int(c.scrap / (c.simT / 60)) : '0') + ' <span class="dim">battle · ' + (c.realT > 0 ? int(c.scrap / (c.realT / 60)) : '0') + ' real</span>');
    h += row('SP if you prestige now', '+' + int(sp));
    h += row('SP per hour, this run', c.realT > 0 ? dec(sp / (c.realT / 3600), 1) : '0.0');
    var L = store.life; if (L.doneT > 0) h += row('SP per hour, recorded runs', dec(L.sp / (L.doneT / 3600), 1) + ' <span class="dim">' + int(L.sp) + ' SP in ' + clock(L.doneT) + '</span>');
    if (window.SDInRunUI && window.SDInRunUI.statsHtml) { try { h += window.SDInRunUI.statsHtml(s); } catch (e) { report(e); } }   // strike + perks (ui_inrun.js)
    // weapons
    var wps = weaponKeys(s), td = sum(c.dealt), tk = sum(c.kills);
    for (var k in c.dealt) if (wps.indexOf(k) < 0) wps.push(k);
    h += '<div class="sds-h">WEAPONS · ' + (inBreak ? 'DPS LAST WAVE' : 'DPS THIS WAVE') + ' (' + dec(wt, 1) + ' s)</div>';
    wps.forEach(function (wp) {
      var d = c.dealt[wp] || 0, dw = d - (ws.dealt[wp] || 0), isW = !!D.weapons[wp] && s.levels[wp] !== undefined;
      h += '<div class="sds-wp"><div class="sds-row"><b>' + esc(wpName(wp)) + (isW ? ' <span class="dim">Lv ' + s.levels[wp] + '</span>' : '') + '</b>' +
        '<span class="num">' + dec(wt > 0 ? dw / wt : 0, 1) + ' DPS</span></div>' +
        '<div class="sds-sub"><span>Damage ' + int(d) + ' <span class="dim">' + pct(d, td) + '</span></span><span>Kills ' + int(c.kills[wp] || 0) + ' <span class="dim">' + pct(c.kills[wp] || 0, tk) + '</span></span></div>';
      if (isW) {
        var L0 = s.levels[wp], de = D.power.doubleEvery, a = hitAt(s, wp, L0), b = hitAt(s, wp, L0 + 1);
        if (a !== null && b !== null) h += '<div class="sds-sub"><span>Hit ' + dmgv(a) + ' → ' + dmgv(b) + ' next level' + ((L0 + 1) % de === 0 ? ' <b class="gold">×2</b>' : '') +
          '</span><span class="dim">×2 at ' + (Math.floor(L0 / de) + 1) * de + '</span></div>';
        if (Sim.PREFS && Sim.pref) h += '<div class="sds-sub"><span class="dim">Target</span>' + prefCtl(meta, s, wp) + '</div>';
      }
      h += '</div>';
    });
    // planet damage
    var tt = sum(c.taken);
    h += '<div class="sds-h">PLANET DAMAGE TAKEN · ' + dec(tt, 2) + ' HP</div>' + takenRows(c.taken);
    var st = sum(c.shield); if (st > 0) h += '<div class="sds-h">ABSORBED BY THE SHIELD · ' + dec(st, 1) + '</div>' + takenRows(c.shield);
    // waves
    var wv = c.waves, nW = wv.length;
    h += '<div class="sds-h">WAVES CLEARED · ' + nW + '</div>';
    if (nW) {
      var tw = 0, perf = 0, fast = Infinity, slow = 0; wv.forEach(function (x) { tw += x.t; perf += x.p; fast = Math.min(fast, x.t); slow = Math.max(slow, x.t); });
      h += row('Time in waves', clock(tw) + ' <span class="dim">avg ' + dec(tw / nW, 1) + ' s · fastest ' + dec(fast, 1) + ' · slowest ' + dec(slow, 1) + '</span>');
      h += row('Perfect waves', perf + ' of ' + nW);
      h += '<div class="sds-waves">' + wv.slice(-8).reverse().map(function (x) { return '<span>W' + x.w + ' ' + dec(x.t, 1) + ' s' + (x.p ? ' ★' : '') + '</span>'; }).join('') + '</div>';
    } else h += '<div class="sds-row dim">None yet</div>';
    if (c.partial) h += '<p class="dim sds-note">Tracking started mid-run (wave ' + c.wave0 + ').</p>';
    h += '<div class="sds-h">LAST ' + Math.min(HIST, store.hist.length) + ' RUNS</div>' + histRows(HIST);
    var B = store.best; if (B && (B.wave || B.sp)) h += row('Best ever', 'wave ' + Math.max(B.wave || 0, meta.bestWave || 0) + ' · +' + int(B.sp || 0) + ' SP · ' + dec(B.sph || 0, 1) + ' SP/h');
    panelBody.innerHTML = h;
  }
  function row(k, v) { return '<div class="sds-row"><span class="dim">' + k + '</span><span class="num">' + v + '</span></div>'; }

  /* ---------- styles ---------- */
  (function () {
    var st = document.createElement('style');
    st.textContent =
      '.sds-panel{position:absolute;z-index:15;left:calc(var(--sal) + 8px);right:calc(var(--sar) + 8px);max-width:460px;margin:0 auto;display:flex;flex-direction:column;' +
      'background:rgba(6,10,22,.9);border:1px solid var(--hair2);border-radius:14px;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 14px 40px rgba(0,0,0,.5);animation:fadeDown .3s var(--ease)}' +
      '.sds-head{display:flex;align-items:center;justify-content:space-between;padding:4px 4px 0 14px;font-size:11px;font-weight:600;letter-spacing:.26em;color:var(--dim)}' +
      '.sds-x{width:44px;height:44px;min-height:44px;padding:0;border:0;background:transparent;color:var(--dim);display:flex;align-items:center;justify-content:center}' +
      '.sds-body{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;padding:0 14px 12px;font-size:12px}' +
      '.sds-h{font-size:11px;font-weight:600;letter-spacing:.2em;color:var(--dim);margin:12px 0 4px}' +
      '.sds-row{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:3px 0;font-size:12px;line-height:1.35}' +
      '.sds-row>span:last-child{text-align:right}.num{font-variant-numeric:tabular-nums}' +
      '.sds-sub{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;padding:1px 0;font-variant-numeric:tabular-nums}' +
      '.sds-wp{border-top:1px solid var(--hair);padding:5px 0 6px}.sds-wp b{font-weight:600}' +
      '.sds-seg{display:flex;gap:4px}.sds-seg button{min-height:30px;height:30px;padding:0 9px;font-size:11px;letter-spacing:.06em;border-radius:8px;border-color:var(--hair);background:transparent;color:var(--dim);position:relative}' +
      '.sds-seg button::after{content:"";position:absolute;left:-2px;right:-2px;top:-7px;bottom:-7px}' +
      '.sds-seg button.on{color:var(--text);border-color:rgba(143,216,255,.55);background:rgba(143,216,255,.12)}' +
      '.sds-waves{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:11px;color:var(--dim);font-variant-numeric:tabular-nums;padding:2px 0}' +
      '.sds-hist{border-top:1px solid var(--hair);padding:3px 0}.sds-hist .sds-row{padding:2px 0}.sds-hist .sds-sub{font-size:11px;display:block}' +
      '.sds-note{font-size:11px !important;margin:6px 0 0 !important}' +
      '.sds-sum{max-height:44vh;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;margin:6px -4px 0;padding:0 4px;border-top:1px solid var(--hair)}' +
      '.sds-sum .sds-why{font-size:13px !important;color:#ffb3bf !important;margin:10px 0 6px !important}' +
      '.sds-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;margin:8px 0 2px}' +
      '.sds-grid>div{display:flex;flex-direction:column;gap:1px;font-size:11px}.sds-grid b{font-size:17px;font-weight:500;color:var(--text)}.sds-grid i{font-style:normal;font-size:11px;min-height:13px}' +
      '.sds-new{color:var(--gold);font-weight:700;letter-spacing:.08em;font-size:11px}';
    document.head.appendChild(st);
  })();

  /* ---------- lifecycle ---------- */
  document.addEventListener('visibilitychange', function () { if (document.hidden && dirty) persist(); });
  window.addEventListener('pagehide', function () { if (dirty) persist(); });

  window.SDStats = {
    handle: handle, decorate: decorate, open: open, close: close, toggle: toggle,
    get isOpen() { return panelOpen; },
    hitAt: hitAt, summaryHtml: summaryHtml, srcLabel: srcLabel,
    get store() { return store; }, get cur() { return store.cur; }, persist: persist,
    fmt: { int: int, dec: dec, dmg: dmgv, pct: pct, clock: clock }
  };
})();
