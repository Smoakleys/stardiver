/* Stardiver: Planet Defense — the first-session tutorial and the Command Core reveal cards (owner: "add a great tutorial",
   "I want us to ease into everything"). Rewritten Dec 13 in a quick mobile-game voice (owner: "the wording ... very ai", "in the
   clash of clans way, with maybe a character popping up"): Lt. Vega, your second-in-command, pops up with a portrait and a
   speech bubble, the line types on, a tap moves on, and one thing at a time lights up. Short lines, said out loud.
   - Main steps, one thing at a time, each with a pulsing ring on exactly what to look at or tap: the planet, the shield,
     begin wave 1, watch the Mortar, spend scrap on the first upgrade, the Command Core goal.
   - Before wave 1 nothing is attacking, so the break before it waits for the BEGIN tap (sim.js s.hold, honoured only while
     s.wave is 0). Once a wave runs, nothing here stops the game clock: every card is a small panel, never a modal, never
     a pause (the owner: "no pause buttons ever").
   - Every Command Core level-up: a reveal card that says what opened and what to do with it, then one coach mark per
     new thing the first time it appears (build it, fire the strike once, pick a perk, change a target chip, mark an enemy,
     spend SP in the tree after the run ends). Things that live on the skill-tree screen show there.
   - Every coach mark that asks for something optional (build, EMP, target orders, focus, ...) has LATER, is put away by a
     tap on the open battlefield (except focus, where that tap is the action), and leaves by itself after 30 s on screen.
     Nothing here ever forces a choice (owner: it "FORCED me to select a new target method").
   - Skip ends the coach marks for good (reveal cards still say what opened, without rings). Everything shown is saved in
     meta.tut, so nothing repeats after a reload. Settings has Replay tutorial.
   Hooks: ui.js tick calls SDTutorial.handle(evs, s, meta) every frame; ui.js asks SDTutorial.busy() to hold its small
   hints back; the settings card adds SDTutorial.settingsRow(). */
(function () {
  'use strict';
  var D = window.SD_DATA, Sim = window.SDSim;
  if (!D || !Sim || !Sim.CMD || !document.getElementById('game')) return;
  var CMD = Sim.CMD;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function setHtml(e, h) { if (e._h !== h) { e._h = h; e.innerHTML = h; } }
  function setCls(e, c, on) { on = !!on; if (e['_c_' + c] !== on) { e['_c_' + c] = on; e.classList.toggle(c, on); } }
  function U() { return window.SDUI || null; }
  function save() { var u = U(); if (u && u.save) try { u.save(); } catch (e) { /* ignore */ } }
  function visible(e) { return !!(e && !e.classList.contains('hidden') && e.style.display !== 'none' && (!e.closest || !e.closest('.hidden'))); }

  /* ---------- the lines (short, one idea each) ---------- */
  // tap: a tap on the card (or anywhere on the battlefield) moves on; btn: a real button; neither: the action itself moves on
  var WHO = 'LT. VEGA';
  var MAIN = [
    // (Bridger 2026-12-25: teach through felt problems. The planet and shield lectures before wave 1 are gone: the shield is
    // shown the first time it takes hits, with the answer, and every unlock waits for the problem it solves, see NEED below)
    { id: 'hello', pre: true, line: 'Commander! Good timing. We\'ve got incoming!', tap: true },
    { id: 'mortar', pre: true, line: 'Quick! We need a Mortar.' },
    { id: 'start', pre: true, line: 'Here they come. Ready when you are.', btn: 'START WAVE 1' },
    { id: 'scrap', line: 'Nice shot! Kills drop scrap.', tap: true },
    // waits for Mites getting past the one Mortar to hit the shield (the light shows the hit, then the Upgrades tab)
    { id: 'upgrade', opt: true, line: 'Some are hitting our shield! More Mortar, fewer hits.', calm: 'Let\'s spend it. More boom!' },
    // (Bridger 2026-12-28: "give them $$ to purchase a second mortar"): waits for a hit on the side the one Mortar can't see as
    // the planet turns, then Vega hands over the price (GIFT) and the light goes to the 2nd Mortar row
    { id: 'gun2', opt: true, line: 'They\'re hitting our blind side! Here\'s scrap. Get a second Mortar.', calm: 'Good work! Here\'s scrap for a second Mortar.' },
    { id: 'goal', line: 'That\'s more like it! Clear waves to unlock new gear.', alt: 'Clear waves to unlock new gear.', tap: true }
  ];
  var START_I = 0, FIRST_LIVE = 0;
  MAIN.forEach(function (m, i) { if (m.id === 'start') START_I = i; if (m.pre) FIRST_LIVE = i + 1; });
  // coach marks after a reveal: where they show (run or tree screen) and the one thing to do
  var COACH = {
    station: { act: 'build' }, railgun: { act: 'build' }, flak: { act: 'build' }, tesla: { act: 'build' }, missile: { act: 'build' }, lance: { act: 'build' },
    defense: { act: 'defense' },
    strike: { act: 'strike' },
    pref: { act: 'pref' },
    focus: { act: 'focus' },
    perks: { act: 'perk' },
    tree: { act: 'info', line: 'Prestige is open! Cash out for skill points now, or fall and keep 60%.' },
    treeuse: { act: 'treeuse', where: 'tree', line: 'Spend those skill points, then launch!', poor: 'Not enough yet. Go earn some more!' },
    stats: { act: 'stats' },
    readout: { act: 'info' },
    depot: { act: 'info', where: 'tree' }, awards: { act: 'info', where: 'tree' }, warp: { act: 'info', where: 'tree' },
    // not a Command Core unlock: the first time the Mortar nears level 10, how you get more of a defense (owner's ask)
    guns: { act: 'guns' },
    // not an unlock either: the first run after a loss or a prestige, so the second run doesn't start in silence
    run2: { act: 'info' }
  };
  // the coach marks that ask for something optional: each gets LATER, a tap on the open battlefield puts it away, and it
  // goes by itself after OPT_T seconds on screen (owner: a card "FORCED me to select a new target method" and would not leave)
  var OPT = { build: 1, defense: 1, strike: 1, pref: 1, focus: 1, perk: 1, stats: 1, guns: 1, treeuse: 1 }, OPT_T = 30;
  // where the action itself is a tap on the battlefield, a tap there never puts the card away
  var FIELD_ACT = { focus: 1 };
  var GUNS_FROM = 5, GUNS_AT = (D.mounts && D.mounts.mortar && D.mounts.mortar[1]) || 10;
  function nth(s) { return s && Sim.built(s, 'mortar2') ? 'a third' : 'a second one'; }   // a bought second Mortar: level 10 adds the third
  function gunsLine(s) { return 'Mortar level ' + GUNS_AT + ' gets you ' + nth(s) + '. Same for every gun.'; }
  // what Vega says for each unlock (the Command data keeps the plain descriptions for the panels)
  // Said right after the player sees the problem each one answers (NEED below); CALM is the line if it comes without one
  var SAY = {
    station: 'It dug in where shells can\'t reach. Drones dig them out.',
    railgun: 'Shells bounce off that armor. Railgun punches through.',
    flak: 'That\'s a lot of Mites. Flak shreds swarms.',
    tesla: 'They\'re right on the shield. Zap, zap, zap.',
    missile: 'That one hangs back out of reach. Missiles chase.',
    lance: 'Armor\'s piling up. The Lance melts it.',
    defense: 'Ouch! A stronger shield stops that.',
    strike: 'Too close! The EMP fries them all.',
    pref: 'Shooting small fry with that coming? You pick who\'s first.',
    focus: 'Got a big one? Every gun piles on.',
    perks: 'Bonus time! Pick one. The fight keeps going.',
    stats: 'Like numbers? Tap the chart.',
    readout: 'I\'ll call out the next wave between fights.',
    depot: 'Depot\'s open! What you buy here is yours for good.',
    awards: 'Awards are up! Hit goals, get skill points.',
    warp: 'Bored of the early waves? Warp past them.',
    run2: 'Fresh run! Guns start over. Let\'s beat that last wave.'
  };
  var CALM = {
    station: 'Droppers dig in. Drones dig them out.', railgun: 'Armor? What armor?', flak: 'This one shreds swarms.', tesla: 'Zap, zap, zap.',
    missile: 'They can run. Missiles chase.', lance: 'The big one. It melts armor.', defense: 'Let\'s toughen up that shield.',
    strike: 'EMP\'s charged. It fries anything close.', pref: 'You pick who the guns shoot first.'
  };
  /* ---------- felt problems (Bridger 2026-12-25: "see the obviously too slow mortar unable to defend everything ... show what
     happens when a bot crashes into the shield ... and say 'A stronger shield can prevent this damage! Tap here'", then
     "do that line of thinking ... across the board"). An unlock's card waits until the player has just seen the problem it
     answers; the light lands on the problem for a moment (a short slow beat), then glides to the fix. If the problem never
     shows, the card comes anyway after FB game seconds with its CALM line. need(s, evs) returns where the problem is, or null. */
  var FB = 75, SEE_MS = 1700, GUN2_WAIT = 20;
  // Vega's scrap: it lands in the bank with a gold "+N" rising off the scrap counter and the upgrade chime
  function giveScrap(s, n) {
    s.scrap += n;   // (not counted as earned: away pay and records go by what play earns)
    if (window.SDAudio && window.SDAudio.cue) window.SDAudio.cue('upgrade');
    if (window.SDHaptics && window.SDHaptics.play) window.SDHaptics.play('good');
    var r = $('scrapVal') || $('res'); if (!r || !r.getBoundingClientRect) return;
    var b = r.getBoundingClientRect(), p = el('div', 'sdGift', '+' + n);
    p.style.cssText = 'position:fixed;z-index:40;pointer-events:none;font-weight:700;font-size:17px;line-height:1;color:' + GOLD + ';text-shadow:0 1px 6px rgba(0,0,0,.6);' +
      'left:' + Math.round(b.left + b.width / 2 - 14) + 'px;top:' + Math.round(b.bottom + 4) + 'px';
    document.body.appendChild(p);
    if (p.animate && !calm()) p.animate([{ opacity: 0, transform: 'translateY(10px) scale(.8)' }, { opacity: 1, transform: 'translateY(0) scale(1.15)', offset: 0.25 },
      { opacity: 1, transform: 'translateY(0) scale(1)', offset: 0.7 }, { opacity: 0, transform: 'translateY(-8px) scale(1)' }], { duration: 1600, easing: 'ease-out', fill: 'forwards' });
    setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, 1650);
  }
  function alive(s, f) { for (var i = 0; i < s.bots.length; i++) { var b = s.bots[i]; if (b.hp > 0 && f(b)) return b; } return null; }
  function count(s, f) { var n = 0; for (var i = 0; i < s.bots.length; i++) if (s.bots[i].hp > 0 && f(s.bots[i])) n++; return n; }
  function rad(b) { return Math.hypot(b.x, b.y); }
  function hitEv(evs, ramOnly) { for (var i = evs.length - 1; i >= 0; i--) { var e = evs[i];
      if ((e.k === 'shieldhit' && (!ramOnly || e.type === 'ram')) || (e.k === 'impact' && !e.sh) || e.k === 'ehit') return { x: e.x, y: e.y, shield: e.k === 'shieldhit' }; } return null; }
  function shieldLow(s, f) { var sh = s.shield; return sh && sh.max > 0 && sh.hp < sh.max * f; }
  function armored(b) { return (b.armor || 0) >= 2 || b.type === 'bulwark' || b.type === 'aegis' || b.boss; }
  var NEED = {
    upgrade: function (s, evs) { return hitEv(evs, false); },
    gun2: function (s, evs) { return NEED.guns(s, evs); },
    defense: function (s, evs) { var h = hitEv(evs, true); if (h) return h; if (shieldLow(s, 0.7)) { var g = hitEv(evs, false); if (g) return g; } return null; },
    station: function (s) { var b = alive(s, function (o) { return o.state === 'landed'; }); return b ? { bot: b } : null; },
    railgun: function (s) { var b = alive(s, function (o) { return o.type === 'bulwark' && rad(o) < 165; }); return b ? { bot: b } : null; },
    flak: function (s) { if (count(s, function (o) { return o.type === 'mite' && rad(o) < 175; }) < 12) return null; var b = nearestBot(s); return b ? { bot: b } : null; },
    tesla: function (s) { if (count(s, function (o) { return rad(o) < 90; }) < 5) return null; var b = nearestBot(s); return b ? { bot: b } : null; },
    missile: function (s) { var b = alive(s, function (o) { return o.type === 'gunship' || (o.type === 'hive' && rad(o) > 140); }); return b ? { bot: b } : null; },
    lance: function (s) { var b = alive(s, function (o) { return armored(o) && rad(o) < 160; }); return b ? { bot: b } : null; },
    pref: function (s) { var b = alive(s, function (o) { return (o.size || 0) >= 12 && rad(o) < 150; }); return b ? { bot: b } : null; },
    // the second gun: a hit on a side no Mortar faces
    guns: function (s, evs) { var h = hitEv(evs, false); if (!h) return null; var a = Math.atan2(h.y, h.x), ms = s.mounts || [], far = true;
      for (var i = 0; i < ms.length; i++) if (ms[i].wp === 'mortar') { var d = Math.abs(((a - ms[i].ang) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI); if (d < 1.9) far = false; }
      return far ? h : null; }
  };
  var felt = {}, availAt = {};   // key -> { x, y, bot, at (game s), real (ms) } the latest sighting of its problem; key -> game s it first could show

  /* ---------- styles + elements ----------
     The look is the game's own warm graphite and gold. One spotlight: a soft veil around a cutout shaped like the thing to look
     at (circle on the battlefield, the element's own rounded corners in the panels), a thin gold edge with a ripple, and an arrow
     only when something should be tapped. Positions are eased per frame in JS (never CSS linear transitions), so the light
     glides from one thing to the next. pointer-events stay off: taps and the battle are never blocked. */
  var GOLD = '#ffc65a';
  var css = [
    '#sdTut{position:absolute;z-index:29;left:0;top:0;width:min(352px,calc(100vw - 24px));box-sizing:border-box;padding:10px 12px 8px 10px;border-radius:18px;',
    'background:var(--panel);border:1px solid var(--edge);',
    'box-shadow:0 14px 34px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,240,200,.08);color:#fff0c8;font-size:13px;line-height:1.42;pointer-events:auto;',
    // every bit of its motion is driven per frame below (opacity, lift, scale, height, words, notch): no CSS transitions or
    // keyframes on the shell, which used to blink it out and back for every new line and snap its notch on
    'opacity:var(--o,0);transition:none;will-change:transform,opacity;backface-visibility:hidden}',
    'html body.sdIntroOn #sdTut{opacity:var(--o,0) !important}#sdTut.gone{pointer-events:none}',
    '#sdTut .bd{opacity:var(--ca,1)}#sdTut .tb{opacity:var(--fa,1)}',
    '#sdTut::before{content:"";position:absolute;left:var(--nx,50%);width:12px;height:12px;margin-left:-6px;transform:rotate(45deg);display:none;opacity:var(--na,0);',
    'background:rgba(30,27,23,.97);border:1px solid rgba(255,198,90,.34)}',
    '#sdTut.nDown::before{display:block;bottom:-7px;border-left:0;border-top:0}',
    '#sdTut.nUp::before{display:block;top:-7px;background:rgba(48,45,41,.97);border-right:0;border-bottom:0}',
    '#sdTut .vg{display:flex;gap:11px;align-items:flex-start}',
    '#sdTut .pt{flex:0 0 56px;width:56px;height:56px;border-radius:50%;overflow:hidden;background:#24201b;box-shadow:0 0 0 2px rgba(255,198,90,.6),0 6px 14px rgba(0,0,0,.5)}',
    '#sdTut .pt svg{display:block;width:56px;height:56px}',
    '#sdTut.pop .pt{animation:sdPop .5s cubic-bezier(.25,1.3,.5,1) .04s both}@keyframes sdPop{0%{transform:scale(.6);opacity:0}60%{opacity:1}100%{transform:none;opacity:1}}',
    '#sdTut .pt .mo{transform-box:fill-box;transform-origin:center}#sdTut.talk .pt .mo{animation:sdTalk .17s steps(2,jump-none) infinite}',
    '@keyframes sdTalk{0%{transform:scaleY(.35)}100%{transform:scaleY(1.6)}}',
    '#sdTut .bd{flex:1;min-width:0}',
    '#sdTut .who{font-size:10.5px;font-weight:800;letter-spacing:.18em;color:' + GOLD + ';margin:2px 0 3px}#sdTut .who i{font-style:normal;color:#a39a8a;font-weight:600}',
    '#sdTut .tx{color:#fff8e6;font-size:15px;font-weight:600;line-height:1.34}#sdTut .tx .un{visibility:hidden}',
    '#sdTut .rv{display:flex;flex-wrap:wrap;gap:5px;margin:7px 0 1px}',
    '#sdTut .rv span{font-size:10.5px;font-weight:700;letter-spacing:.12em;padding:3px 7px;border-radius:7px;color:' + GOLD + ';background:rgba(255,198,90,.12);box-shadow:inset 0 0 0 1px rgba(255,198,90,.3)}',
    '#sdTut .tap{font-size:10.5px;font-weight:800;letter-spacing:.2em;color:' + GOLD + ';padding:6px 2px 4px;animation:sdBlink 1.3s ease-in-out infinite}',
    '@keyframes sdBlink{0%,100%{opacity:.45}50%{opacity:1}}#sdTut.typing .tap{visibility:hidden}',
    // the tap the step wants, in the footer: it changes in place as the panel opens (the line itself never retypes)
    '#sdTut .ask{font-size:10.5px;font-weight:800;letter-spacing:.14em;color:' + GOLD + ';padding:6px 0 4px;white-space:nowrap;transition:opacity .16s}',
    '#sdTut.typing .ask{opacity:.0}#sdTut .tb .sk,#sdTut .tb button.go{white-space:nowrap}#sdTut .tb .sk{flex:0 0 auto}',
    '@media (max-width:359px){#sdTut .tb{gap:6px}#sdTut .tb .sk{padding:0 1px;letter-spacing:0}#sdTut .ask{letter-spacing:.05em;font-size:10px}#sdTut .tb button.go{padding:0 11px;letter-spacing:.1em}}',
    '#sdTut .tb{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:6px}',
    '#sdTut .tb button.go{min-height:40px;padding:0 16px;font-size:12px;font-weight:700;letter-spacing:.16em;border-radius:11px;border:1px solid ' + GOLD + ';',
    'background:var(--goldfill);color:#1d1710;box-shadow:0 0 14px rgba(255,198,90,.22),inset 0 1px 0 rgba(255,250,230,.6)}',
    '#sdTut .tb .sk{min-height:36px;padding:0 4px;border:0;background:transparent;color:#a39a8a;font-size:11px;letter-spacing:.06em;text-decoration:underline;text-underline-offset:3px}',
    '#sdTut .tb .sp{flex:1}',
    // the spotlight: the cutout's edge is the gold line; the veil is its box-shadow (set per frame, it relaxes after a few seconds)
    '#sdRing{position:absolute;z-index:27;left:0;top:0;pointer-events:none;box-sizing:border-box;border:1.25px solid ' + GOLD + ';border-radius:50%;will-change:transform,opacity;transition:border-color .2s}',
    '#sdRing.incard{z-index:30}#sdRing.ghost{border-color:transparent}#sdRing.ghost::before{display:none}',
    // a soft breathing glow hugging the line (opacity only: it never repaints while the light moves)
    '#sdRing::before{content:"";position:absolute;inset:-1.5px;border-radius:inherit;box-shadow:0 0 6px 1px rgba(255,198,90,.7),inset 0 0 4px rgba(255,198,90,.35);animation:sdBreath 1.8s ease-in-out infinite}',
    '@keyframes sdBreath{0%,100%{opacity:.25}50%{opacity:1}}',
    '#sdArrow{position:absolute;z-index:30;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;pointer-events:none;will-change:transform,opacity}',
    '#sdArrow svg{display:block;width:34px;height:34px;overflow:visible;animation:sdBob 1.1s ease-in-out infinite;filter:drop-shadow(0 2px 4px rgba(0,0,0,.6))}',
    '@keyframes sdBob{0%,100%{transform:translateY(2px)}50%{transform:translateY(-5px)}}',
    '.sdh-calm #sdRing::before,.sdh-calm #sdArrow svg,.sdh-calm #sdTut .pt,.sdh-calm #sdTut .mo,.sdh-calm #sdTut .tap{animation:none !important}'
  ].join('\n');
  // Lt. Vega: a shaded portrait lit from the upper left like the planet, graphite and gold (class mo = the mouth, it flaps while a line types on)
  var FACE = '<svg viewBox="7 5 50 50" aria-hidden="true"><defs>' +
    '<radialGradient id="vgB" cx=".34" cy=".26" r=".95"><stop offset="0" stop-color="#5a4a33"/><stop offset=".5" stop-color="#2a241d"/><stop offset="1" stop-color="#100e0c"/></radialGradient>' +
    '<linearGradient id="vgS" x1=".12" y1=".1" x2=".95" y2=".75"><stop offset="0" stop-color="#f3c39c"/><stop offset=".45" stop-color="#d99a72"/><stop offset=".8" stop-color="#a3664a"/><stop offset="1" stop-color="#6d4031"/></linearGradient>' +
    '<linearGradient id="vgN" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b3f2f"/><stop offset="1" stop-color="#b27a5a"/></linearGradient>' +
    '<linearGradient id="vgH" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#6a4731"/><stop offset=".4" stop-color="#35211a"/><stop offset="1" stop-color="#140d0b"/></linearGradient>' +
    '<linearGradient id="vgU" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#5b554d"/><stop offset=".5" stop-color="#35312c"/><stop offset="1" stop-color="#171512"/></linearGradient>' +
    '<linearGradient id="vgG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe3a4"/><stop offset=".45" stop-color="' + GOLD + '"/><stop offset="1" stop-color="#8d6524"/></linearGradient></defs>' +
    '<rect width="64" height="64" fill="url(#vgB)"/><path d="M17.6 31C15.4 15.5 24 8.6 33 8.8c9.6.2 15.6 8 13.6 21.6-.5 4-1.2 8-2.6 11.400H20.400c-1.4-3-2.3-7-2.8-10.800Z" fill="url(#vgH)"/>' +
    '<path d="M3 66C5 54.5 15 51.4 25.5 48.600h13C49 51.4 59 54.5 61 66Z" fill="url(#vgU)"/><path d="M26.2 39.500h11.800v8.600c-1.5 4.4-4 6.9-5.9 7.9-2-1-4.5-3.5-5.9-7.900Z" fill="url(#vgN)"/>' +
    '<path d="M25.6 46.4 32.1 56l6.5-9.6 3.9 3L33.6 63h-3L21.7 49.400Z" fill="#1d1a16"/><path d="M24.3 47.6 32.1 58.800l7.8-11.2" fill="none" stroke="url(#vgG)" stroke-width="1.5" stroke-linejoin="round"/>' +
    '<path d="M9 57.800l8.5-3.300M55.2 57.800l-8.5-3.3" stroke="url(#vgG)" stroke-width="1.7" stroke-linecap="round"/>' +
    '<path d="M21.3 26C21.3 17.5 26 14.2 32.2 14.200S43 17.5 43 26c0 7.6-2 11.8-5 15-1.9 2-3.8 3-5.8 3s-4-1-5.9-3c-3-3.2-5-7.4-5-15Z" fill="url(#vgS)"/>' +
    '<path d="M43 24c.2 8.6-1.9 13.7-5 17-1.9 2-3.8 3-5.8 3 4-3.4 6.3-7.5 7-12.5.5-3.5.4-6 1-8.500Z" fill="#4e2a22" opacity=".34"/>' +
    '<path d="M23 35c1 3.5 3 6.2 5 7.7" fill="none" stroke="#ffe0c0" stroke-width=".6" opacity=".3" stroke-linecap="round"/>' +
    '<path d="M24.3 26.300c1.5-1.5 3.7-1.8 5.9-.5M34.2 25.800c2.2-1.3 4.4-1 5.9.5" fill="none" stroke="#2a1912" stroke-width="1.150" stroke-linecap="round"/>' +
    '<path d="M25.2 29.700c1.2-1.5 3.6-1.5 4.9.2-1.3 1.1-3.6 1.2-4.9-.2ZM34.3 29.900c1.3-1.7 3.7-1.7 4.9-.2-1.3 1.4-3.6 1.3-4.9.2Z" fill="#f4ebe0"/>' +
    '<circle cx="27.9" cy="29.6" r="1.150" fill="#3b2415"/><circle cx="36.6" cy="29.6" r="1.150" fill="#3b2415"/><circle cx="27.5" cy="29.2" r=".35" fill="#fff"/><circle cx="36.2" cy="29.2" r=".35" fill="#fff"/>' +
    '<path d="M24.9 29.600c1.3-1.9 4-1.9 5.4.2M34.1 29.800c1.4-2.1 4.1-2.1 5.4-.2" fill="none" stroke="#1f120d" stroke-width=".9" stroke-linecap="round"/>' +
    '<path d="M33.2 29.500c.4 2 .9 3.3 1.1 4.3-.5.7-1.3.9-2.1.9s-1.4-.2-1.8-.6" fill="none" stroke="#8c523c" stroke-width=".8" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<ellipse class="mo" cx="32.2" cy="38.3" rx="2.9" ry="1" fill="#7c3430"/>' +
    '<path d="M28.7 37.700c1.9 1.1 5.2 1.1 7.1-.1M30.7 40.800c1 .3 2 .3 3 0" fill="none" stroke="#8c523c" stroke-width=".55" stroke-linecap="round" opacity=".7"/>' +
    '<path d="M20.4 30.500C18.8 18.5 24 11.4 33 11.600c8 .2 12.2 6.4 11 18.4-.9-1.6-1.3-3.4-1.5-5.4-3.7-.6-7.6-2.5-10-5.6-2 3.3-5.3 5.2-9.9 6-.4 1.9-1 3.8-2.2 5.500Z" fill="url(#vgH)"/>' +
    '<path d="M23.5 20.500c1.8-4 5-6.3 9-6.600M26 21.500c1.9-1 3.6-2.6 4.7-4.6" fill="none" stroke="#a3744f" stroke-width=".7" stroke-linecap="round" opacity=".6"/>' +
    '<path d="M19.8 28.500C18.6 3.8 45.8 3.8 44.6 28.5" fill="none" stroke="#1a1612" stroke-width="3"/><path d="M19.8 28.500C18.6 3.8 45.8 3.8 44.6 28.5" fill="none" stroke="url(#vgG)" stroke-width="1.7"/>' +
    '<rect x="17" y="26.3" width="5.2" height="9" rx="2.3" fill="url(#vgU)" stroke="url(#vgG)" stroke-width="1"/>' +
    '<rect x="42.6" y="26.3" width="4.4" height="9" rx="2" fill="#1f1c18" stroke="#8d6524" stroke-width=".9"/><path d="M19.6 35.200c.6 4.2 3.6 6.3 7.3 5.9" fill="none" stroke="#1a1612" stroke-width="2"/>' +
    '<path d="M19.6 35.200c.6 4.2 3.6 6.3 7.3 5.9" fill="none" stroke="url(#vgG)" stroke-width="1.1" stroke-linecap="round"/><rect x="26" y="39.9" width="3.6" height="2.2" rx="1.1" fill="url(#vgG)"/></svg>';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var card = el('div', 'hidden'); card.id = 'sdTut'; card.setAttribute('role', 'status'); card.setAttribute('aria-live', 'polite');
  var ring = el('div', 'hidden'); ring.id = 'sdRing';
  // an arrow pointing up (its tip at the top); rotated to point at the target from the card's side
  var arrow = el('div', 'hidden', '<svg viewBox="0 0 34 34"><path d="M17 3 L28 15 H21 V30 H13 V15 H6 Z" fill="' + GOLD + '" stroke="#2a2520" stroke-width="1.5" stroke-linejoin="round"/></svg>');
  arrow.id = 'sdArrow';
  document.body.appendChild(ring); document.body.appendChild(arrow); document.body.appendChild(card);

  /* ---------- the frame loop: eases the card, the spotlight and the arrow toward where handle() wants them ---------- */
  var want = { show: false, html: '', foot: '', k: '' };    // what handle() asked for this frame
  var G = null;                                   // spotlight target {x, y, w, h, r, circle, incard, arrow, veil} (screen px)
  var shownK = '', seenK = '', stepAt = -1e9, nowT = 0, lastT = 0;
  var L = { x: 0, y: 0, w: 0, h: 0, r: 0, o: 0, veil: 0, arrow: false, incard: false };   // the light as drawn
  var O = { x: 0, y: 0, w: 0, h: 0, r: 0 }, TP = null, DIM = ['x', 'y', 'w', 'h', 'r'];  // how far the light still is from its target; the target last frame
  var C = { x: 0, y: 0, on: false, side: '' };                                             // the card as drawn
  var AR = { o: 0, side: '' };
  var moveCard = false, FAR = 80;   // a card never jumps or sweeps across the screen: further than this it dips out and comes back there
  var BEAT = 260, FADE_IN = 280, FADE_OUT = 180, SWAP = 170;
  function calm() { return document.body.classList.contains('sdh-calm'); }
  function rectOf(id) { var e = $(id); if (!e || !visible(e) || !e.getBoundingClientRect) return null; var r = e.getBoundingClientRect(); return r && r.height > 0 ? r : null; }
  function bounds() {
    var H = window.innerHeight || 844, tr = rectOf('top'), top = (tr ? tr.bottom : 50) + 8, low = H - 8;
    var dr = rectOf('dock'); if (dr && dr.top > top) low = Math.min(low, dr.top - 8);
    var sr = rectOf('sheet'); if (sr && sr.top > top) low = Math.min(low, sr.top - 8);
    var u = U(); if (u && u.screen === 'tree') { var fr = rectOf('treeFoot'); if (fr && fr.top > top) low = Math.min(low, fr.top - 8); }
    return { top: top, low: low, H: H, W: window.innerWidth || 390 };
  }
  // where the card sits: beside its target with a notch pointing at it, never over it, the Upgrades sheet or the tab bar
  var narrow = { on: false, x: 0, k: '', side: 'l' };
  function cardSpot() {
    if (narrow.k !== shownK) { narrow.k = shownK; narrow.on = false; }
    var B = bounds(), cw = card.offsetWidth || Math.min(340, B.W - 24), ch = K.ht || card.offsetHeight || 96, x = (B.W - cw) / 2, y, side = '';
    var u = U(), tree = u && u.screen === 'tree';
    if (G && G.moving) {   // a moving enemy: the card parks for the step (opposite half of the screen from where the enemy was), no notch
      if (pin.y === null) pin.y = G.y > (B.top + B.low) / 2 ? 'top' : 'low';
      var py = pin.y === 'top' ? B.top + 8 : B.low - ch, pr = G.w / 2 + 10;
      if (C.on && G.y + pr > py && G.y - pr < py + ch && !(nowT - (pin.flipAt || -1e9) < 1500)) { pin.flipAt = nowT; pin.y = pin.y === 'top' ? 'low' : 'top'; py = pin.y === 'top' ? B.top + 8 : B.low - ch; }   // it flew under the card: the other end
      y = py;
    } else if (G && !G.incard) {   // beside its target from the first frame (it used to start at the top and slide over after the beat)
      var gap = (G.arrow ? 46 : 0) + 14, tTop = G.y - G.h / 2, tBot = G.y + G.h / 2;
      if (tBot > B.low + 8) { y = Math.min(tTop, B.low) - gap - ch; side = 'down'; }        // a target in the panel / tab bar: the card waits above it
      else if (G.y > B.H / 2) { y = tTop - gap - ch; side = 'down'; }
      else { y = tBot + gap; side = 'up'; }
      y = Math.max(B.top, Math.min(B.low - ch, y));
      if (side === 'down' && y + ch > tTop - 6) side = ''; if (side === 'up' && y < tBot + 6) side = '';
      x = Math.max(12, Math.min(B.W - cw - 12, G.x - cw / 2));
      C.nx = Math.max(20, Math.min(cw - 20, G.x - x));
    } else if (tree) { y = Math.max(60, B.low - ch - 62); }
    else y = B.top + 38;
    // never on top of what it points at or of a popup the player is using (the details bubble, the EMP button, a bonus
    // choice): if the spot above collides, try below, then the top and the bottom of the free area, and keep the clearest
    var obs = [], tgt = G && !G.incard && !G.moving ? { l: G.x - G.w / 2 - 6, t: G.y - G.h / 2 - 6, r: G.x + G.w / 2 + 6, b: G.y + G.h / 2 + 6 } : null;
    if (tgt) obs.push(tgt);
    // a marked enemy that would sit under the parked card counts for more than the EMP button (the card used to dodge the button and land on the enemy)
    else if (G && G.moving) { var mr = G.w / 2 + 10; obs.push({ l: G.x - mr, t: G.y - mr, r: G.x + mr, b: G.y + mr, heavy: 1 }); }
    ['gbBub', 'sdStrike', 'sdPerk', 'sdPerkPill', 'sdInfo'].forEach(function (id) { var e = $(id); if (e && visible(e)) { var r = e.getBoundingClientRect(); if (r.width > 0) obs.push({ l: r.left - 4, t: r.top - 4, r: r.right + 4, b: r.bottom + 4 }); } });
    if (obs.length) {
      var hit = function (yy) { var a = 0; obs.forEach(function (o) { var w = Math.min(x + cw, o.r) - Math.max(x, o.l), h = Math.min(yy + ch, o.b) - Math.max(yy, o.t); if (w > 0 && h > 0) a += w * h * (o.heavy ? 1000 : 1); });
        if (tgt && G.y > yy && G.y < yy + ch && G.x > x && G.x < x + cw) a += 1e7;   // never over the middle of a big target
        return a; };
      var gp = G && G.arrow ? 60 : 14, cands = [y];
      if (tgt) cands.push(tgt.t - gp - ch, tgt.b + gp);
      cands.push(B.top, B.low - ch);
      var best = null, bestA = Infinity;
      for (var ci = 0; ci < cands.length; ci++) { var yy = Math.max(B.top, Math.min(B.low - ch, cands[ci])), a = hit(yy); if (a < bestA - 1) { bestA = a; best = yy; } if (a <= 0) break; }
      if (best !== y) { y = best; side = ''; if (tgt && G && !G.moving) { if (y + ch <= tgt.t && tgt.t - (y + ch) < gp + 30) side = 'down'; else if (y >= tgt.b && y - tgt.b < gp + 30) side = 'up'; } }
      // still on something at the screen's left edge (the EMP button when the free space is short): the card slims down and
      // stands beside it. Once slim it stays slim for this card (no flip-flop as its height changes).
      // (the EMP button lives at the RIGHT edge since PR #13: frame film 2026-12-25, with Upgrades open the "TAP EMP" card sat on
      // the button's top half and its arrow on LATER. A right-edge obstacle: the card stands to its left, the arrow between them.)
      if (bestA > 0 && !narrow.on) obs.forEach(function (o) { if (Math.min(y + ch, o.b) - Math.max(y, o.t) <= 0 || narrow.on) return;
        if (o.l < 40 && o.r < B.W * 0.35) { narrow.on = true; narrow.side = 'l'; narrow.x = o.r + 6; }
        else if (o.r > B.W - 40 && o.l > B.W * 0.65) { narrow.on = true; narrow.side = 'r'; narrow.x = o.l - (G && G.arrow ? 50 : 8); } });
    }
    var nw = narrow.on ? Math.round(narrow.side === 'r' ? Math.max(220, narrow.x - 12) : Math.max(240, B.W - narrow.x - 12)) + 'px' : '', fits = card.style.width === nw;
    if (!fits && !C.on) { card.style.width = nw; if (card.style.width === nw) return cardSpot(); }   // resized only while it is out of sight, then placed at its new height
    if (narrow.on) { x = narrow.side === 'r' ? 12 : Math.max(12, B.W - 12 - (card.offsetWidth || 260)); C.nx = Math.max(20, Math.min((card.offsetWidth || 260) - 20, (G ? G.x : 0) - x)); }
    return { x: x, y: y, side: side, fits: fits };
  }
  function ease(a, b, k) { return a + (b - a) * k; }
  // a critically damped spring, solved exactly (stable at any frame time): leaves at rest, arrives without overshoot.
  // This is what makes the light and the card move like a hand placed them (exponential easing jumps off at full speed).
  function spring(o, key, target, w, dt) {
    var x = o[key], v = o['v' + key] || 0, c1 = x - target, c2 = v + w * c1, e = Math.exp(-w * dt);
    o[key] = target + (c1 + c2 * dt) * e; o['v' + key] = (c2 - w * (c1 + c2 * dt)) * e;
    if (Math.abs(o[key] - target) < 0.05 && Math.abs(o['v' + key]) < 0.5) { o[key] = target; o['v' + key] = 0; }
  }
  // the line types on (about 62 letters a second, Vega's mouth moving); a tap finishes it at once. The untyped rest is already in
  // place (hidden), so the bubble never grows or reflows while it types.
  var CPS = 62, TY = { full: '', at: 0, done: true };
  function typeSync(now, still, hold, dt) {
    var tx = card.querySelector('.tx'); if (!tx) { setCls(card, 'typing', false); setCls(card, 'talk', false); return; }
    var full = tx.getAttribute('data-full') || '';
    if (full !== TY.full) {   // a line that only changes its ending (Tap Upgrades -> Tap Build) types just the new part
      var same = 0; while (same < full.length && full[same] === TY.full[same]) same++;
      TY.full = full; TY.at = now - (same > 8 ? same * 1000 / CPS : 0); TY.done = false; }
    if (hold && !TY.done) TY.at += (dt || 0) * 1000;   // the words are faded out (a swap): typing waits for them
    var n = still || TY.done ? full.length : Math.max(0, Math.floor((now - TY.at) * CPS / 1000));
    if (n >= full.length) { n = full.length; TY.done = true; }
    if (tx._n !== n) { tx._n = n; var a = tx.firstChild, b = tx.lastChild; if (a && b && a !== b) { a.textContent = full.slice(0, n); b.textContent = full.slice(n); } }
    setCls(card, 'typing', !TY.done); setCls(card, 'talk', !TY.done && !still);
  }
  function typed() { return TY.done || !TY.full; }
  function finishTyping() { TY.done = true; }
  function px(v) { return (Math.round(v * 10) / 10) + 'px'; }   // tenth-pixel steps: no visible stair-stepping as things settle
  var W_LIGHT = 15, W_CARD = 13;
  // the card as drawn: o shell opacity, ly lift (px), sc scale, h height, ht the height it is heading for, ca the words'
  // opacity, fa the footer's, na the notch's (on side nside). mode: off | on | swap (words out) | grow (new height) | hop | leave
  var K = { o: 0, ly: 0, sc: 1, h: 0, ht: 0, ca: 1, fa: 1, na: 0, nside: '', mode: 'off', body: '', foot: '', hidAt: -1e9 };
  var W_IN = 17, W_OUT = 28, W_H = 24, PADV = 0;
  var cx = el('div', 'cx'), cxb = el('div', 'cxb'), tbx = el('div', 'tb'); cx.appendChild(cxb); cx.appendChild(tbx); card.appendChild(cx);
  function setBody(h) { K.body = h; cxb.innerHTML = h; }
  function setFoot(h) { K.foot = h; tbx.innerHTML = h; }
  // the height the words need (the untyped rest is already laid out, hidden, so this never changes while a line types on)
  function natural() {
    if (!PADV) { var cs = window.getComputedStyle(card); PADV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0); }
    return cx.offsetHeight + PADV;
  }
  function frame(now) {
    window.requestAnimationFrame(frame);
    var dt = lastT ? Math.max(0, Math.min(0.1, (now - lastT) / 1000)) : 0; lastT = now; nowT = now;
    var still = calm();
    // --- the card. It rises in once (fade, a 10 px lift, a breath of scale) and then stays: a new line fades its words out,
    // the shell glides to the new height, the words fade back in and type on. The footer (the tap it wants, LATER, TAP)
    // crossfades in place. Only a move too far to glide (FAR) or a goodbye fades the whole shell.
    var hid = card.classList.contains('hidden');
    if (want.show && hid) {
      setBody(want.html); setFoot(want.foot); shownK = want.k; seenK = want.k; stepAt = now;
      setCls(card, 'hidden', false); setCls(card, 'gone', false); K.mode = 'on'; K.o = 0; K.ly = still ? 0 : 10; K.sc = still ? 1 : 0.965;
      K.vo = K.vly = K.vsc = 0; K.ca = 1; K.fa = 1; K.ht = K.h = natural(); K.vh = 0; K.na = 0; K.nside = ''; C.on = false; moveCard = false;
      card.classList.remove('pop'); void card.offsetWidth; if (!still) card.classList.add('pop');
      hid = false;
    }
    if (!hid) {
      if (!want.show) { if (K.mode !== 'leave') { K.mode = 'leave'; setCls(card, 'gone', true); } }
      else {
        if (K.mode === 'leave') { K.mode = 'on'; setCls(card, 'gone', false); }
        if (moveCard && K.mode !== 'hop') K.mode = 'hop';
        else if (K.mode === 'on' && want.html !== K.body) K.mode = 'swap';
      }
      var m = K.mode;
      if (m === 'leave' || m === 'hop') {
        if (still) K.o = 0; else { spring(K, 'o', 0, W_OUT, dt); spring(K, 'ly', m === 'leave' ? 6 : 0, W_OUT, dt); spring(K, 'sc', 0.985, W_OUT, dt); }
        if (K.o < 0.02) {
          if (m === 'leave') { setCls(card, 'hidden', true); setCls(card, 'gone', false); K.mode = 'off'; K.o = 0; K.hidAt = now; shownK = ''; C.on = false; moveCard = false; hid = true; }
          else {   // hop: put away here, back in at the new spot (with the new words if there are any)
            if (want.html !== K.body) { setBody(want.html); if (want.k !== shownK) stepAt = now; shownK = seenK = want.k; }
            if (want.foot !== K.foot) setFoot(want.foot);
            K.ht = K.h = natural(); K.vh = 0; K.ly = still ? 0 : 8; K.sc = still ? 1 : 0.975; K.vly = K.vsc = 0; K.ca = 1; K.fa = 1; K.na = 0; K.nside = ''; C.on = false; moveCard = false; K.mode = 'on';
          }
        }
      } else {
        if (still) { K.o = 1; K.ly = 0; K.sc = 1; } else { spring(K, 'o', 1, W_IN, dt); spring(K, 'ly', 0, W_IN, dt); spring(K, 'sc', 1, W_IN, dt); }
        if (m === 'swap') {
          K.ca = still ? 0 : Math.max(0, K.ca - dt / 0.09);
          if (K.ca <= 0) {
            setBody(want.html);
            if (want.k !== shownK) stepAt = now; shownK = seenK = want.k;
            K.ht = natural(); K.mode = 'grow';
          }
        } else {
          if (K.mode === 'on') K.ht = natural();
          if (K.mode === 'grow' && (Math.abs(K.h - K.ht) < 3 || still)) K.mode = 'on';
          if (K.mode === 'on') K.ca = still ? 1 : Math.min(1, K.ca + dt / 0.16);
        }
        // the footer on its own: out, swapped, back in (the same footer stays put through a new line)
        if (want.foot !== K.foot) { K.fa = still ? 0 : Math.max(0, K.fa - dt / 0.08); if (K.fa <= 0) setFoot(want.foot); }
        else K.fa = still ? 1 : Math.min(1, K.fa + dt / 0.14);
        if (still) { K.h = K.ht; K.vh = 0; } else spring(K, 'h', K.ht, W_H, dt);
      }
      if (!hid) {
        card.style.setProperty('--o', K.o.toFixed(3));
        var cav = K.ca * K.ca * (3 - 2 * K.ca), fav = K.fa * K.fa * (3 - 2 * K.fa);
        card.style.setProperty('--ca', cav.toFixed(3)); card.style.setProperty('--fa', fav.toFixed(3));
        var hs0 = px(K.h); if (card.style.height !== hs0) card.style.height = hs0;
        typeSync(now, still, K.mode !== 'on' || K.ca < 0.5 || K.o < 0.6, dt);
      }
    }
    // --- the light: waits a beat after a new card, glides from where it was, grows in from a little larger when it appears
    // (a glide once begun is never held up: the beat used to start when the new card came in, which froze the light half way)
    var go = !!G && (still || (L.o > 0.01 && L.key === G.key) || (now - stepAt >= BEAT && (shownK === want.k || !want.show)));
    if (go) {
      var t0 = G;
      // what springs to zero is the light's distance from its target, not its place on the screen: once there it is glued on, and
      // it closes in on a moving target just as surely. A new target, or the same one jumping (a panel opened and its button
      // moved, a list grew a row), only adds distance, so the light always glides on from where it was drawn last.
      var tk = t0.key || '';
      if (L.o <= 0.01) { L.key = tk; L.veil = 0; DIM.forEach(function (d) { O[d] = O['v' + d] = 0; }); O.w = t0.w * 0.25; O.h = t0.h * 0.25; O.r = t0.r * 0.25; }
      else {
        var hop = TP ? Math.max(Math.abs(t0.x - TP.x - TP.sx), Math.abs(t0.y - TP.y - TP.sy), Math.abs(t0.w - TP.w), Math.abs(t0.h - TP.h)) : 1e9;
        if (L.key !== tk || hop > 6) { L.key = tk; DIM.forEach(function (d) { O[d] = L[d] - t0[d]; O['v' + d] = 0; }); TP = null; }
      }
      TP = { x: t0.x, y: t0.y, w: t0.w, h: t0.h, sx: TP ? t0.x - TP.x : 0, sy: TP ? t0.y - TP.y : 0 };
      DIM.forEach(function (d) { if (still) O[d] = O['v' + d] = 0; else spring(O, d, 0, W_LIGHT, dt); L[d] = t0[d] + O[d]; });
      L.o = still ? 1 : Math.min(1, L.o + dt * 1000 / FADE_IN); L.arrow = !!t0.arrow; L.incard = !!t0.incard; L.inlist = !!t0.inlist;
      // the veil draws the eye, then relaxes so a long step does not keep the battle dark
      var vt = t0.veil || 0; if (now - stepAt > 3000) vt *= 0.4;
      L.veil = ease(L.veil, vt, still ? 1 : 1 - Math.exp(-dt * 4));
    } else { TP = null; if (!G) L.o = still ? 0 : Math.max(0, L.o - dt * 1000 / FADE_OUT); }
    var lo = L.o * L.o * (3 - 2 * L.o);   // eased fade
    if (L.o > 0.01) {
      // position by transform (moves on the compositor); size and the veil only change when they really change
      ring.style.transform = 'translate3d(' + px(L.x - L.w / 2) + ',' + px(L.y - L.h / 2) + ',0)';
      ring.dataset.cx = L.x.toFixed(1); ring.dataset.cy = L.y.toFixed(1);
      var ws = px(L.w), hs = px(L.h); if (ring.style.width !== ws) ring.style.width = ws; if (ring.style.height !== hs) ring.style.height = hs;
      var br = Math.round(Math.min(L.r, Math.min(L.w, L.h) / 2)) + 'px'; if (ring.style.borderRadius !== br) ring.style.borderRadius = br;
      var op = lo.toFixed(2); if (ring.style.opacity !== op) ring.style.opacity = op;
      var vv = Math.round(L.veil * lo * 50) / 50, bs = vv > 0 ? '0 0 0 200vmax rgba(10,8,6,' + vv.toFixed(2) + ')' : 'none';   // the veil (none on a moving enemy)
      if (ring._bs !== bs) { ring._bs = bs; ring.style.boxShadow = bs; }
      setCls(ring, 'incard', L.incard); setCls(ring, 'ghost', !!(G && G.ghost)); setCls(ring, 'hidden', false);
    } else setCls(ring, 'hidden', true);
    // --- the card's place: straight to its spot beside the target when it appears, then it glides on a spring
    if (!card.classList.contains('hidden')) {
      var sp = cardSpot();
      if (!C.on || still) { C.x = sp.x; C.y = sp.y; C.vx = C.vy = 0; C.on = true; }
      else if (K.mode === 'leave' || K.mode === 'hop') { /* on its way out: it fades where it is */ }
      else if (!sp.fits || Math.hypot(sp.x - C.x, sp.y - C.y) > FAR) moveCard = true;
      else { spring(C, 'x', sp.x, W_CARD, dt); spring(C, 'y', sp.y, W_CARD, dt); }
      // gliding must never drag the card across the middle of what the light is on (the camera easing back after Upgrades
      // closes moved the planet under it): if it would, it dips out and comes back at its spot instead
      if (C.on && K.mode !== 'leave' && K.mode !== 'hop' && Math.hypot(sp.x - C.x, sp.y - C.y) > 8 && G && !G.incard && !G.moving && L.o > 0.01) {
        var cw0 = card.offsetWidth || 340, ch0 = K.ht || 96, inC = function (px0, py0) { return px0 > C.x && px0 < C.x + cw0 && py0 > C.y && py0 < C.y + ch0; };
        if ((inC(L.x, L.y) || inC(G.x, G.y)) && !(sp.y < G.y && sp.y + ch0 > G.y)) moveCard = true;
      }
      // placed by transform (the compositor moves it; left/top repainted the shell and its shadow every frame on a phone),
      // grown from the side its notch is on
      var tf = 'translate3d(' + px(C.x) + ',' + px(C.y + K.ly) + ',0)' + (K.sc !== 1 ? ' scale(' + K.sc.toFixed(4) + ')' : '');
      if (card._tf !== tf) { card._tf = tf; card.style.transform = tf; }
      var tor = K.nside === 'down' ? '50% 100%' : K.nside === 'up' ? '50% 0%' : '50% 40%'; if (card._to !== tor) { card._to = tor; card.style.transformOrigin = tor; }
      // the notch fades in once the card and the light have settled, and fades off one edge before it shows on the other
      var near = Math.abs(C.y - sp.y) < 3 && L.o > 0.6 && K.mode === 'on' && K.o > 0.9, nWant = near ? sp.side : '';
      if (K.nside !== nWant) { K.na = still ? 0 : Math.max(0, K.na - dt / 0.12); if (K.na <= 0) K.nside = nWant; }
      else K.na = still ? (nWant ? 1 : 0) : nWant ? Math.min(1, K.na + dt / 0.2) : 0;
      setCls(card, 'nDown', K.nside === 'down'); setCls(card, 'nUp', K.nside === 'up');
      var nav = (K.na * K.na * (3 - 2 * K.na)).toFixed(2); if (card._na !== nav) { card._na = nav; card.style.setProperty('--na', nav); }
      if (C.nx !== undefined) { var nx = Math.round(C.nx) + 'px'; if (card._nx !== nx) { card._nx = nx; card.style.setProperty('--nx', nx); } }
    }
    // --- the arrow: outside the light, on the card's side, pointing in. A buy button in the Upgrades list is pointed at from its
    // left: from above, the arrow sat on the row above's button (it pointed at Defense for the 2nd Mortar)
    // (it comes in once the light has nearly landed; changing sides, it fades off one and in on the other; it used to flip across in one frame)
    var showA = L.arrow && L.o > 0.01, cy = C.on ? C.y + (K.ht || 96) / 2 : 0, beside = narrow.on && narrow.side === 'r' && C.on && L.y > C.y && L.y < C.y + (K.ht || 96),
      wantSide = L.incard || beside || L.inlist ? 'left' : (C.on && cy > L.y ? 'bottom' : 'top');
    if (AR.o <= 0.01) AR.side = wantSide;
    if (showA && AR.side === wantSide && Math.abs(O.x) + Math.abs(O.y) < 40) AR.o = still ? 1 : Math.min(1, AR.o + dt * 1000 / 180); else AR.o = still ? 0 : Math.max(0, AR.o - dt * 1000 / 120);
    if (AR.o > 0.01 && L.o > 0.01) {
      var side = AR.side;
      var ax = L.x, ay = L.y, rot = 180;
      if (side === 'top') { ay = L.y - L.h / 2 - 24; rot = 180; }
      else if (side === 'bottom') { ay = L.y + L.h / 2 + 24; rot = 0; }
      else { ax = L.x - L.w / 2 - 24; rot = 90; }
      arrow.style.transform = 'translate3d(' + px(ax) + ',' + px(ay) + ',0) rotate(' + rot + 'deg)';
      arrow.style.opacity = (lo * AR.o).toFixed(2); setCls(arrow, 'hidden', false);
    } else setCls(arrow, 'hidden', true);
  }
  window.requestAnimationFrame(frame);

  /* ---------- saved state: meta.tut = { v, main, skip, seen } ---------- */
  function T(meta) {
    if (!meta) return null;
    var t = meta.tut;
    if (!t || typeof t !== 'object') t = meta.tut = { v: 3, main: 0, skip: 0, seen: {} };
    if (!t.seen || typeof t.seen !== 'object') t.seen = {};
    if (typeof t.main !== 'number' || !isFinite(t.main)) t.main = 0;
    // v1 had the planet and shield cards (8 steps): a save in the middle of the opening keeps its place
    if (t.v !== 2 && t.v !== 3) { var M1 = [0, 1, 1, 1, 2, 3, 4, 5]; t.main = t.main >= 8 ? 6 : M1[Math.max(0, t.main | 0)]; t.v = 2; }
    // v2 had 6 steps (no second Mortar): a finished opening stays finished; one stopped at the goal card gets the Mortar first
    if (t.v === 2) { t.main = t.main >= 6 ? MAIN.length : t.main; t.v = 3; }
    return t;
  }
  function mainDone(t) { return t.skip || t.main >= MAIN.length; }

  /* ---------- the current card ---------- */
  // cur = { kind: 'main', i } | { kind: 'coach', key, lv, adds, foes, j } ; null = nothing on screen
  var cur = null, curMeta = null, lastS = null, stepT = 0, shownT = 0, kills = 0, prefAt = null, armedSeen = false, autoT = 0, gunsOpenT = 0;
  function line(k) {
    var c = COACH[k];
    if (cur && cur.key === k && cur.felt === false && CALM[k]) return CALM[k];   // it came without its problem (FB): the plain line
    return (c && c.line) || SAY[k] || CMD.info(k).do || '';   // the tap it wants is said in the footer (ask)
  }
  function where(k) { var c = COACH[k]; return (c && c.where) || 'run'; }

  // does a tap (on the card or the battlefield) move this card on?
  function tapOK(meta) {
    var t = T(meta); if (!cur || !t) return false;
    if (cur.kind === 'main') return !!MAIN[cur.i].tap;
    var act = (COACH[cur.key] || {}).act;
    if (t.skip || act === 'info' || act === 'stats' || !COACH[cur.key]) return true;
    if (act === 'guns') return !!(window.SDRail && window.SDRail.tab === 'up');
    return false;
  }
  function renderCard(meta, s) {
    var t = T(meta), btn = null, tx = '', who = WHO, chips = '', skipLink = !t.skip;
    if (cur.kind === 'main') {
      var m = MAIN[cur.i];
      tx = m.alt && t.upLater ? m.alt : m.calm && cur.felt === false ? m.calm : m.line;
      btn = m.btn || (m.opt && !t.skip ? 'LATER' : null);
    } else {
      var k = cur.key;
      if (cur.j === 0 && cur.lv) {
        who += ' <i>\u00b7 WAVE ' + CMD.wave(cur.lv) + '</i>';
        // a new Command level: the things it opened, as gold chips (new enemy types get their own intro when they first spawn)
        (cur.adds || []).forEach(function (a) { if (a === 'treeuse') return; chips += '<span>' + esc(String(CMD.info(a).name || a).toUpperCase()) + '</span>'; });
      }
      tx = k === 'guns' ? (cur.felt ? 'That side has no Mortar. Level ' + GUNS_AT + ' adds ' + nth(s).replace(' one', '') + '.' : gunsLine(s)) : k === 'treeuse' && !document.querySelector('#rsTree .gb.can') ? COACH.treeuse.poor : line(k);
      var act = (COACH[k] || {}).act;
      if (OPT[act] && !t.skip && !tapOK(meta)) btn = 'LATER';
    }
    var tap = !btn && tapOK(meta);
    var h = '<div class="vg"><div class="pt">' + FACE + '</div><div class="bd"><div class="who">' + who + '</div>' +
      '<div class="tx" data-full="' + esc(tx) + '"><span class="ty"></span><span class="un">' + esc(tx) + '</span></div>' +
      (chips ? '<div class="rv">' + chips + '</div>' : '') + '</div></div>';
    var ak = ask(t);
    var f = (skipLink ? '<button class="sk" data-tut="skip" type="button">Skip tutorial</button>' : '<span></span>') + '<span class="sp"></span>' +
      (ak ? '<span class="ask">' + esc(ak) + '</span>' : '') +
      (btn ? '<button class="go" data-tut="go" type="button">' + esc(btn) + '</button>' : tap ? '<span class="tap">TAP \u25b8</span>' : '');
    want.show = true; want.html = h; want.foot = f; want.k = cur.kind === 'main' ? 'm' + cur.i : 'c' + cur.key;
  }
  function hideCard() { want.show = false; G = null; }
  // the one tap the step is asking for, as a small gold line in the footer. It follows the panel (Upgrades, then the button
  // inside it) without retyping Vega's line: the line used to flip between "Tap Upgrades" and "Tap Build" and blink the card
  function ask(t) {
    if (!cur || t.skip) return '';
    var up = !!(window.SDRail && window.SDRail.tab === 'up');
    if (cur.kind === 'main') { var id = MAIN[cur.i].id;
      if (id === 'mortar') return up ? 'TAP BUILD' : 'TAP UPGRADES';
      if (id === 'upgrade') return up ? 'TAP TO UPGRADE' : 'TAP UPGRADES';
      if (id === 'gun2') return up ? 'TAP BUILD' : 'TAP UPGRADES';
      return ''; }
    var a = (COACH[cur.key] || {}).act;
    if (a === 'build') return up ? 'TAP BUILD' : 'TAP UPGRADES';
    if (a === 'defense') return up ? 'TAP DEFENSE' : 'TAP UPGRADES';
    if (a === 'pref') return up ? 'TAP THE MORTAR' : 'TAP UPGRADES';
    if (a === 'strike') return window.SDInRunUI && window.SDInRunUI.armed ? 'TAP THE SWARM' : 'TAP EMP';
    if (a === 'focus') return 'TAP IT';
    if (a === 'guns') return up ? '' : 'TAP UPGRADES';
    return '';
  }

  /* ---------- ring targets ---------- */
  function view() { var R = window.SDRender; return R && R.worldToScreen ? R : null; }
  // these set the spotlight's target (G); the frame loop eases the light there
  function noRing() { G = null; }
  function ringAt(x, y, r, box, w, h, rad, incard) {
    if (!isFinite(x) || !isFinite(y)) { noRing(); return; }
    var W = box ? w : 2 * r, H = box ? h : 2 * r;
    G = { x: x, y: y, w: W, h: H, r: box ? (rad || 12) : W / 2, circle: !box, incard: !!incard };
  }
  function radiusOf(e) {
    var v = NaN; try { v = parseFloat(window.getComputedStyle(e).borderTopLeftRadius); } catch (x) { /* no styles */ }
    return isFinite(v) && v > 0 ? v : 10;
  }
  function ringEl(e, pad) {
    if (!e || !visible(e)) { noRing(); return false; }
    var r = e.getBoundingClientRect(); pad = pad || 5;
    if (!(r.width > 0)) { noRing(); return false; }
    // scrolled out of its list: no light floating over whatever is there instead
    var box = e.closest ? e.closest('#upList,#resPane,#treeBody') : null, bb = box && box !== e ? box.getBoundingClientRect() : null, my = r.top + r.height / 2;
    if (bb && bb.height > 0 && (my < bb.top || my > bb.bottom)) { noRing(); return true; }
    ringAt(r.left + r.width / 2, r.top + r.height / 2, 0, true, r.width + 2 * pad, r.height + 2 * pad, radiusOf(e) + pad, card.contains(e));
    if (G) { G.tid = 'e' + (e._sdTid || (e._sdTid = ++tidN)); G.poor = !!(e.classList && e.classList.contains('poor')); G.inlist = !!(box && box.id === 'upList'); }
    return true;
  }
  var tidN = 0;   // what the light is on (a new target: it glides over; the same one: it stays glued on)
  function ringWorld(wx, wy, wr) {
    var R = view(); if (!R) { noRing(); return; }
    var p = R.worldToScreen(wx, wy), q = R.worldToScreen(wx + wr, wy), r = Math.max(22, Math.hypot(q.x - p.x, q.y - p.y));
    ringAt(p.x, p.y, r, false);
  }
  function mortarMount(s) { var ms = s.mounts || []; for (var i = 0; i < ms.length; i++) if (ms[i].wp === 'mortar') return ms[i]; return null; }
  // an enemy to point at: the same one until it dies (picking the nearest every frame made the light and the card jump
  // between Mites), and the card parks in one place for the whole step instead of chasing it (owner's report)
  var pin = { key: null, bot: null, y: null };
  function pinKey() { return cur ? (cur.kind === 'main' ? 'm' + cur.i : cur.key) : null; }
  function ringBot(s, big) {
    var k = pinKey(); if (pin.key !== k) { pin.key = k; pin.bot = null; pin.y = null; }
    var b = pin.bot; if (!(b && b.hp > 0 && s.bots.indexOf(b) >= 0)) b = pin.bot = (big ? bigBot(s) : nearestBot(s));
    if (!b) { noRing(); return null; }
    ringWorld(b.x, b.y, Math.max(10, b.size)); if (G) { G.moving = true; G.tid = 'b' + b.id; } return b;
  }
  // "Got a big one?": the biggest thing out there, a boss first (it used to point at the nearest Mite with a Warden beside it)
  function bigBot(s) { var b = null, bz = 0; for (var i = 0; i < s.bots.length; i++) { var o = s.bots[i]; if (!(o.hp > 0)) continue; var z = (o.size || 0) + (o.boss || o.type === 'super' ? 100 : 0); if ((o.size || 0) >= 10 && z > bz) { bz = z; b = o; } } return b; }
  // enough enemies close in for the first EMP to land on a crowd (a first pulse into empty space teaches nothing)
  function swarmNear(s) { var n = 0; for (var i = 0; i < s.bots.length; i++) { var o = s.bots[i]; if (o.hp > 0 && Math.hypot(o.x, o.y) < 165) n += (o.size || 0) >= 10 ? 6 : 1; } return n >= 6; }
  function nearestBot(s) { var b = null, bd = Infinity; for (var i = 0; i < s.bots.length; i++) { var o = s.bots[i]; if (!(o.hp > 0) || o.boss) continue; var d = Math.hypot(o.x, o.y); if (d < bd) { bd = d; b = o; } } return b; }
  // the Upgrades panel (ui_tabs.js): while it is closed (or Research is open) the Upgrades tab that opens it; once open, the buy
  // button of that defense's section (brought to the top once, then the scrolling is the player's)
  function railEl(k) { var A = window.SDRail; if (!A) return null; if (A.tab !== 'up') return A.tabUpEl; if (A.reveal) A.reveal(k);
    // scrolled out of the panel: the light must not follow the row under the tab bar (it ended up on Research). It goes out,
    // and once the player's finger has rested a moment the row comes back
    if (A.inView && !A.inView(k)) { if (performance.now() - lastTapAt > 1500 && performance.now() - backAt > 1000) { backAt = performance.now(); A.bringBack(k); } return null; }
    return A.btnEl(k); }
  var backAt = -1e9;

  function placeRing(meta, s) {
    var t = T(meta);
    if (t.skip) { noRing(); return; }
    if (seeing() && placeSee(s)) { G.arrow = false; G.veil = 0; G.key = pinKey() + ':see'; return; }
    placeTarget(meta, s);
    if (G) { var tap = tapStep() && !G.poor;   // a buy it can't afford yet gets the light, not the "tap here" arrow (it pointed at BUILD with 3 scrap)
      G.arrow = tap; G.veil = G.incard || G.moving ? 0 : tap ? 0.42 : 0.34; G.key = pinKey() + ':' + (G.tid || 'w'); }
  }
  // the felt problem: for SEE_MS after the card arrives the light is on the problem itself (the Mite that hit the shield, the
  // Dropper that dug in), then it glides to the fix. A hit on the shield lights the spot and the whole shield pulses.
  function seeing() { return !!(cur && cur.see && performance.now() < cur.see.until); }
  // The card waits low on the screen, clear of the planet (beside the small light it sat on the planet it was showing), right
  // where it will point at the Upgrades tab next, so it only glides a little when the light moves on to the fix.
  function placeSee(s) {
    var v = cur.see, k = pinKey(); if (pin.key !== k) { pin.key = k; pin.bot = null; pin.y = 'low'; }
    if (v.bot) { if (!(v.bot.hp > 0 && s.bots.indexOf(v.bot) >= 0)) { cur.see.until = 0; return false; }
      ringWorld(v.bot.x, v.bot.y, Math.max(12, (v.bot.size || 8) * 1.1)); }
    else ringWorld(v.x, v.y, 13);
    if (G) { G.moving = true; G.tid = 'see'; } return !!G;
  }
  // decided once, as the card first shows: did it come right on its problem (the problem line and the look), or by the clock?
  function decideFelt(s) {
    if (!cur || 'felt' in cur) return;
    var k = cur.kind === 'main' ? MAIN[cur.i].id : cur.key, f = felt[k], fresh = !!(f && s && s.t - f.at <= 3.5 && (!f.bot || (f.bot.hp > 0 && s.bots.indexOf(f.bot) >= 0)));
    cur.felt = NEED[k] ? fresh : true;
    var T0 = T(curMeta);
    if (fresh && !(T0 && T0.skip)) {
      cur.see = { x: f.x, y: f.y, bot: f.bot || null, shield: !!f.shield, until: performance.now() + SEE_MS };
      var R0 = window.SDRender, I0 = window.SDIntro; if (R0 && R0.slowBeat && !calm() && !(I0 && I0.active && I0.active())) R0.slowBeat(1.1, 0.35);
    }
  }
  // steps where something is to be tapped get the arrow; "look at this" steps get the light alone
  function tapStep() {
    if (!cur) return false;
    if (cur.kind === 'main') { var id0 = MAIN[cur.i].id; return id0 === 'start' || id0 === 'upgrade' || id0 === 'mortar' || id0 === 'gun2'; }
    var a0 = (COACH[cur.key] || {}).act;
    if (a0 === 'guns') return !(window.SDRail && window.SDRail.tab === 'up');
    return a0 === 'build' || a0 === 'defense' || a0 === 'strike' || a0 === 'pref' || a0 === 'focus' || a0 === 'perk' || a0 === 'stats' || a0 === 'treeuse' || cur.key === 'tree';
  }
  function placeTarget(meta, s) {
    var P = D.world.planetR;
    if (cur.kind === 'main') {
      var id = MAIN[cur.i].id;
      if (id === 'hello') noRing();
      else if (id === 'planet') ringWorld(0, 0, P + 4);
      else if (id === 'shield') { ringWorld(0, 0, (D.shield && D.shield.r) || P + 6); if (G) G.ghost = true; }   // owner: the gold ring hid the green one; the shield itself pulses (render.js)
      else if (id === 'start') ringEl(card.querySelector('[data-tut="go"]'), 4);
      else if (id === 'mortar') ringEl(railEl('mortar'), 4);   // the Upgrades tab, then the Mortar's + build button
      else if (id === 'scrap') ringEl($('res'), 5);
      else if (id === 'upgrade') ringEl(railEl('mortar'), 4);
      else if (id === 'gun2') ringEl(railEl('mortar2'), 4);
      else if (id === 'goal') { var A2 = window.SDRail; ringEl(A2 && A2.cmdEl, 3); }
      return;
    }
    var k = cur.key, act = (COACH[k] || {}).act;
    if (act === 'guns') { var A9 = window.SDRail;
      if (A9 && A9.tab === 'up') { if (A9.reveal) A9.reveal('mortar'); var sec9 = A9.infoEl && A9.infoEl('mortar'), lb9 = sec9 && sec9.querySelector('.lb'); if (!ringEl(lb9, 6)) ringEl(sec9, 3); }
      else ringEl(A9 && A9.tabUpEl, 4);
      return; }
    if (act === 'build') ringEl(railEl(k), 4);
    else if (act === 'defense') ringEl(railEl('defense'), 4);
    else if (act === 'strike') {
      if (window.SDInRunUI && window.SDInRunUI.armed) ringBot(s);
      else ringEl($('sdStrike'), 3);
    }
    else if (act === 'pref') { var A5 = window.SDRail, upOn = A5 && A5.tab === 'up'; if (upOn && A5.reveal) A5.reveal('mortar');
      // the target chips live in the details bubble: light the row's icon until the bubble is open, then the chips
      var ch = (upOn && A5.chipsEl && A5.chipsEl('mortar')) || document.querySelector('#gbBub:not(.hidden) .tsel');
      if (!(ch && ringEl(ch, 5))) ringEl(upOn ? A5.infoEl('mortar') : railEl('mortar'), upOn ? 6 : 4); }
    else if (act === 'focus') ringBot(s, true);
    else if (act === 'perk') { ringEl($('sdPerk'), 3) || ringEl($('sdPerkPill'), 3); }
    else if (act === 'stats') ringEl($('statsBtn'), 3);
    else if (k === 'tree') { if (!ringEl($('prestigeBtn'), 3)) ringEl(window.SDRail && window.SDRail.tabResEl, 3); }
    else if (k === 'treeuse') { var bb = document.querySelector('#gbBub .rsbuy.can'), tb = bb && visible(bb) ? bb : document.querySelector('#rsTree .gb.can'); if (!ringEl(tb, 4)) ringEl($('launchBtn'), 3); }
    else if (k === 'depot' || k === 'awards') ringEl(window.SDRail && window.SDRail.secEl(k, true), 4);
    else if (k === 'warp') ringEl($('warpRow'), 4);
    else noRing();
  }

  /* ---------- advancing ---------- */
  function isBuilt(s, k) { var W2 = window.SDWeapons2; if (W2 && W2.isW2 && W2.isW2(k)) return (s.levels[k] || 0) > 0; return Sim.built(s, k); }
  function finishMain(t) { t.main++; cur = null; stepT = 0; shownT = 0; save(); }
  function finishCoach(t) {
    if (!cur) return;
    t.seen[cur.key] = 1; delete felt[cur.key];
    cur = null;   // the next one (this level's next thing, on its own screen) is picked by pendingCoach
    stepT = 0; shownT = 0; armedSeen = false; prefAt = null; prefIn = prefTap = false; autoT = 0; gunsOpenT = 0;
    save();
  }
  // LATER means later: the first time an optional card is put off it steps away (not marked seen) and returns SNOOZE game
  // seconds on; the second time it is done for good (blind review 2026-12-23: ignored cards vanished for the whole session)
  var prefIn = false, prefTap = false;   // the targeting step: the player has been in Upgrades; a target was tapped
  document.addEventListener('click', function (ev) { if (cur && cur.key === 'pref' && ev.target.closest && ev.target.closest('[data-tgt]')) prefTap = true; }, true);
  var SNOOZE = 45, snoozeAt = {};
  function putOff(t, s) {
    if (!cur || cur.kind !== 'coach') return;
    t.snz = t.snz || {};
    if (t.snz[cur.key] || cur.key === 'run2' || cur.key === 'guns' || !s) { finishCoach(t); return; }
    t.snz[cur.key] = 1; snoozeAt[cur.key] = (isFinite(s.t) ? s.t : 0) + SNOOZE;
    cur = null; stepT = 0; shownT = 0; armedSeen = false; prefAt = null; prefIn = prefTap = false; autoT = 0; save();
  }
  function snoozed(k, s) { var at = snoozeAt[k]; if (at === undefined) return false; var now = s && isFinite(s.t) ? s.t : 0; if (now >= at || now < at - SNOOZE - 1) { delete snoozeAt[k]; return false; } return true; }
  function go(meta) {
    var t = T(meta), u = U(), s = u && u.state; if (!cur || !t) return;
    if (cur.kind === 'main') {
      var id = MAIN[cur.i].id;
      if (id === 'upgrade' || id === 'gun2') t.upLater = 1;   // put off (LATER or a battlefield tap): the next line doesn't praise a buy
      if (id === 'start' && s) { s.hold = false; if (s.wave === 0 && s.phase === 'break') s.phaseT = Math.min(s.phaseT, 0.4); }
      finishMain(t);
    } else if (OPT[(COACH[cur.key] || {}).act] && !tapOK(meta) && !t.skip) putOff(t, s);
    else finishCoach(t);
  }
  function skip(meta) {
    var t = T(meta); if (!t) return;
    t.skip = 1; t.main = MAIN.length;
    var u = U(), s = u && u.state; if (s) { s.hold = false; if (Sim.buildMortar) Sim.buildMortar(s); }
    if (cur) { if (cur.kind === 'coach') t.seen[cur.key] = 1; cur = null; }
    hideCard(); save();
  }
  card.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
  card.addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-tut]') : null;
    var u = U(), meta = u && u.meta; if (!meta || !cur) return;
    if (performance.now() - stepAt < SETTLE) return;   // it only just arrived (on its own): that tap was meant for something else
    if (b && b.getAttribute('data-tut') === 'skip') {   // one stray tap used to end the whole tutorial: it asks once
      if (performance.now() - (b._sure || -1e9) < 3000) { skip(meta); return; }
      b._sure = performance.now(); b.textContent = 'Tap again to skip';
      setTimeout(function () { if (b.isConnected) b.textContent = 'Skip tutorial'; }, 3000); return; }
    if (b) { finishTyping(); go(meta); return; }   // a button does what it says at once, typing or not (START WAVE 1 tapped mid-line did nothing)
    if (!typed()) { finishTyping(); return; }   // the first tap finishes the line, the next one moves on
    if (tapOK(meta)) go(meta);
  });
  // a tap anywhere on the battlefield does the same for "tap to go on" cards (never on the HUD, the panel or a menu)
  var downAt = null, lastTapAt = -1e9, ENGAGED_IDLE = 8000, SETTLE = 300;
  document.addEventListener('pointerdown', function (ev) { downAt = { x: ev.clientX, y: ev.clientY }; lastTapAt = performance.now(); }, true);
  document.addEventListener('pointerup', function (ev) {
    var d = downAt; downAt = null; if (!d || !cur || card.classList.contains('hidden') || !want.show) return;
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 12) return;   // a drag or pan, not a tap
    var tg = ev.target; if (tg && tg.closest && tg.closest('#sdTut,#top,#dock,#sheet,#modal,#tree,#stack,#gbBub,#sdStrike,#sdPerk,#sdPerkPill,button')) return;
    if (window.SDIntro && window.SDIntro.active && window.SDIntro.active()) return;
    if (performance.now() - stepAt < SETTLE * 2) return;   // a card that just turned up isn't put away by the battle tap already under way (tips lasted half a second)
    var u = U(), meta = u && u.meta; if (!meta) return;
    if (!tapOK(meta) && !(optNow() && !(cur.kind === 'coach' && FIELD_ACT[(COACH[cur.key] || {}).act]))) return;
    if (window.SDCamera && window.SDCamera.tapSpent) window.SDCamera.tapSpent();
    if (!typed()) { finishTyping(); return; }   // the first tap shows the whole line, so nothing is put away unread
    go(meta);   // "tap to go on" moves on; an optional ask is put away (the tap still reaches the battle)
  }, true);
  // is what's on screen an optional ask (LATER, put away by a battlefield tap, gone after OPT_T)?
  function optNow() { if (!cur) return false; return cur.kind === 'main' ? !!MAIN[cur.i].opt : !!OPT[(COACH[cur.key] || {}).act]; }

  // the player is carrying out the step on screen: its card was shown, and now they're in the Upgrades panel or a details
  // bubble doing it (the card steps aside for the bubble). Intros wait for that as they wait for the card (owner, 2026-12-20)
  function curK() { return cur ? (cur.kind === 'main' ? 'm' + cur.i : 'c' + cur.key) : ''; }
  function engaged() {
    if (!cur || !seenK || seenK !== curK()) return false;
    if (performance.now() - lastTapAt > ENGAGED_IDLE) return false;   // the panel or bubble just left open, no taps: they're not doing it, intros may go
    var sh = $('sheet'); return visible(sh) || visible($('gbBub')) || visible($('sdInfo'));
  }
  // a boss the player has never met arrives this wave (the first Warden, the Dreadnought): cards not yet on screen wait for
  // its intro, so the boss is never hidden under a card and introduced a wave late (blind review 2026-12-23). BOSS_WAIT game
  // seconds into the wave at most.
  var BOSS_WAIT = 40, waveN = -1, waveT = 0;
  function bossComing(meta, s) {
    if (waveT > BOSS_WAIT) return false;
    var I = window.SDIntro, ls = CMD.levels();
    for (var i = 0; i < ls.length; i++) { var e = ls[i]; if (e.wave !== s.wave) continue;
      for (var j = 0; j < (e.foes || []).length; j++) { var f = e.foes[j]; if ((f === 'boss' || f === 'super') && I && I.seen && !I.seen(meta, f)) return true; } }
    return false;
  }
  // in the opening lesson Vega's next card goes before a waiting new-enemy intro (each step ends by itself in seconds, and
  // the intro waits for a card on screen); only what the player just built (the first Mortar) gets the screen between steps
  function enemyOnly(I) { var q = I.queue || []; for (var i = 0; i < q.length; i++) if (/^(def|gun2):/.test(q[i])) return false; return q.length > 0; }

  // what is still owed a card: unlocked keys not yet seen, grouped by Command level, for the screen we are on
  function pendingCoach(meta, screen) {
    var t = T(meta), lv = CMD.level(meta), ls = CMD.levels();
    for (var i = 0; i < ls.length; i++) {
      var e = ls[i]; if (e.lv > lv) break;
      var adds = (e.adds || []).slice(); if (adds.indexOf('tree') >= 0) adds.push('treeuse');
      for (var j = 0; j < adds.length; j++) {
        var k = adds[j]; if (t.seen[k] || k === 'mortar' || snoozed(k, lastS)) continue;
        if (where(k) !== screen) continue;
        if (NEED[k] && !t.skip && screen === 'run' && lastS && !feltNow(k, lastS)) continue;   // waits for its problem (or FB s)
        // the reveal lists the level's things once (at its first card)
        var first = true; for (var q = 0; q < adds.length; q++) if (q !== j && t.seen[adds[q]]) first = false;   // (any of them: an unlock waiting for its problem can come second)
        return { kind: 'coach', key: k, lv: first ? e.lv : 0, adds: adds, foes: first ? (e.foes || []) : [], j: j };
      }
    }
    return null;
  }

  // its problem was just seen (fresh), or it has waited FB game seconds since it could first show
  function feltNow(k, s) { var f = felt[k], now = isFinite(s.t) ? s.t : 0; if (availAt[k] === undefined) availAt[k] = now;
    if (f && now - f.at <= 3 && (!f.bot || (f.bot.hp > 0 && s.bots.indexOf(f.bot) >= 0))) return true;
    return now - availAt[k] >= FB; }
  // every frame on the battle: note where each waiting unlock's problem shows up
  function scan(meta, s, evs) {
    var t = T(meta); if (!s || s.ended || s.overrun || t.skip) return;
    var lv = CMD.level(meta), ls = CMD.levels();
    for (var i = 0; i < ls.length; i++) { var e = ls[i]; if (e.lv > lv) break;
      (e.adds || []).forEach(function (k) { if (!NEED[k] || t.seen[k]) return; var p = NEED[k](s, evs); if (p) mark(k, p, s); }); }
    if (cur && cur.kind === 'main' && MAIN[cur.i].id === 'upgrade') { var h = NEED.upgrade(s, evs); if (h) mark('upgrade', h, s); }
    if (cur && cur.kind === 'main' && MAIN[cur.i].id === 'gun2') { var h2 = NEED.gun2(s, evs); if (h2) mark('gun2', h2, s); }
    if (!t.seen.guns && (s.levels.mortar || 0) >= GUNS_FROM) { var g = NEED.guns(s, evs); if (g) mark('guns', g, s); }
  }
  function mark(k, p, s) { felt[k] = { x: p.bot ? p.bot.x : p.x, y: p.bot ? p.bot.y : p.y, bot: p.bot || null, shield: !!p.shield, at: s.t }; }

  // the condition that ends a step by itself (the real action), checked every frame
  function check(meta, s, evs, dt) {
    var t = T(meta);
    stepT += dt;
    if (cur.kind === 'main') {
      var id = MAIN[cur.i].id;
      if (MAIN[cur.i].pre && !(s.wave === 0)) { finishMain(t); return; }   // the wave already began (a reload): skip ahead
      if (id === 'scrap' && ((kills >= 4 && shownT > 3.5) || shownT > 9)) finishMain(t);   // a few kills to see scrap come in
      else if (id === 'mortar' && Sim.built(s, 'mortar')) {   // built by the player's tap: its deploy intro, then on
        if (window.SDIntro && window.SDIntro.play && !(meta.seen && meta.seen['def:mortar'])) window.SDIntro.play('def:mortar');
        if (window.SDRail && window.SDRail.close) window.SDRail.close();
        finishMain(t); }
      else if (id === 'upgrade') { for (var j = 0; j < evs.length; j++) if (evs[j].k === 'upgrade' || evs[j].k === 'build') { finishMain(t); return; } }
      else if (id === 'gun2' && (Sim.built(s, 'mortar2') || !(Sim.canSecond && Sim.canSecond(s)))) { delete t.gift; if (Sim.built(s, 'mortar2') && window.SDRail && window.SDRail.close) window.SDRail.close(); finishMain(t); }   // bought (the panel steps away for its showcase), or no room for it
      else if (id === 'goal' && stepT > 12) finishMain(t);
      else if (MAIN[cur.i].opt && shownT > OPT_T) { if (id === 'upgrade' || id === 'gun2') t.upLater = 1; finishMain(t); }
      return;
    }
    var k = cur.key, act = (COACH[k] || {}).act;
    if (t.skip) { autoT += dt; if (autoT > 7) finishCoach(t); return; }   // skipped: the reveal card alone, gone after 7 s
    if ((OPT[act] || act === 'info') && shownT > OPT_T) { if (OPT[act]) putOff(t, s); else finishCoach(t); return; }   // never stuck for good on something the player puts off
    if (act === 'build' && isBuilt(s, k)) finishCoach(t);
    else if (act === 'defense' && (s.defense || 0) > 0) finishCoach(t);
    else if (act === 'strike') { if (window.SDInRunUI && window.SDInRunUI.armed) armedSeen = true;
      for (var a = 0; a < evs.length; a++) if (evs[a].k === 'emp') { finishCoach(t); return; } }
    else if (act === 'pref') { var p = JSON.stringify(meta.pref || {}), inUp = !!(window.SDRail && window.SDRail.tab === 'up'); if (prefAt === null) prefAt = p;
      // any target tapped counts, the lit one too (keeping it is a choice). Opened Upgrades and left again without choosing: put
      // off like LATER, or the card starts over from "Tap Upgrades" every time a tap on the battle closes the panel
      if (p !== prefAt || prefTap) finishCoach(t);
      else if (inUp) prefIn = true;
      else if (prefIn) putOff(t, s); }
    else if (act === 'focus') { if (s.focus) finishCoach(t); }
    else if (act === 'perk') { for (var b = 0; b < evs.length; b++) if (evs[b].k === 'perk') { finishCoach(t); return; }
      if (window.SDPerks && !window.SDPerks.offer(s) && stepT > 1) finishCoach(t); }   // no offer waiting (picked elsewhere)
    else if (act === 'stats' && window.SDStats && window.SDStats.isOpen) finishCoach(t);
    else if (act === 'guns') { var gOpen = !!(window.SDRail && window.SDRail.tab === 'up'); if (gOpen && shownT > 0) gunsOpenT += dt;
      // said once: after the gold-bar line has been up long enough to read, closing the panel ends it (it used to come back as a second and third telling)
      if ((s.levels.mortar || 0) >= GUNS_AT || stepT > 90 || (!gOpen && gunsOpenT > 3)) finishCoach(t); }   // it happened, or long enough
  }

  /* ---------- per frame (ui.js tick) ---------- */
  var lastNow = 0, wasScreen = null, treeUsed = false, bannerAt = -1e9, GAP = 700;
  function handle(evs, s, meta) {
    var u = U(); if (!u || !meta) return;
    // step timers run on game time (the sim clock), so they never race ahead of play at any speed
    var gt = s && isFinite(s.t) ? s.t : 0, dt = s && s === lastS ? Math.max(0, Math.min(0.5, gt - lastNow)) : 0; lastNow = gt;
    if (u.screen === 'tree') dt = 1 / 60;
    if (meta !== curMeta) { curMeta = meta; cur = null; }
    var t = T(meta), screen = u.screen;
    if (s !== lastS) { lastS = s; kills = 0; felt = {}; availAt = {}; if (cur && cur.kind === 'main') stepT = 0;
      if (t.replay && s && !(s.wave > 0)) { delete t.replay; t.main = 0; t.skip = 0; cur = null; shownT = 0; save(); } }
    for (var ki = 0; ki < evs.length; ki++) if (evs[ki].k === 'kill') kills++;
    if (screen === 'run' && s) scan(meta, s, evs);
    // a lesson the player has already done on their own is never given (2026-12-25 review: the EMP lesson came after they had
    // fired it, and the targeting card came back two waves after they had set a target). The card being shown finishes in check().
    var learnt = function (k) { if (!t.seen[k] && !(cur && cur.kind === 'coach' && cur.key === k)) { t.seen[k] = 1; delete snoozeAt[k]; save(); } };
    for (var li = 0; li < evs.length; li++) { if (evs[li].k === 'emp') learnt('strike'); else if (evs[li].k === 'focus') learnt('focus'); }
    if (meta.pref && Object.keys(meta.pref).length) learnt('pref');
    if (s) { if (s.wave !== waveN) { waveN = s.wave; waveT = 0; } waveT += dt; }
    // Command Core level-ups: a toast only for what waits on the Research screen; Vega's card names the rest
    for (var i = 0; i < evs.length; i++) if (evs[i].k === 'cmdup') {
      var e = evs[i], names = (e.adds || []).filter(function (k) { return where(k) === 'tree'; }).map(function (k) { return CMD.info(k).name; });
      if (u.toast && names.length) u.toast(names.join(' + ') + ' unlocked');
    }
    // the break before wave 1 waits for BEGIN while the tutorial is on its first steps
    if (s && s.wave === 0) s.hold = !mainDone(t) && t.main <= START_I && screen === 'run';
    var modal = $('modal'), modalOpen = modal && !modal.classList.contains('hidden');
    if (treeUsed) { treeUsed = false; if (cur && cur.key === 'treeuse') finishCoach(t); }
    if (screen !== wasScreen) { wasScreen = screen;
      if (cur && cur.kind === 'coach' && cur.key === 'tree' && screen === 'tree') finishCoach(t);   // they prestiged: the Prestige card did its job
      if (cur && cur.kind === 'coach' && where(cur.key) !== (screen === 'tree' ? 'tree' : 'run')) cur = null; }
    if (modalOpen || (screen !== 'run' && screen !== 'tree')) { hideCard(); return; }
    // an intro (a new enemy or defense) has the screen: the card steps aside and comes back after
    // (a card already up is left to finish: the intro waits for it, intro.js blocked(), so the two never overlap)
    var I = window.SDIntro, opening = !mainDone(t) && !t.skip;
    if (screen === 'run' && I && ((I.active && I.active()) || (I.queue && I.queue.length && s && !s.overrun && !s.ended && !engaged() && !(opening && enemyOnly(I)) && (shownK !== (cur ? (cur.kind === 'main' ? 'm' + cur.i : 'c' + cur.key) : '') || card.classList.contains('hidden') || (I.yielding && I.yielding()))))) { hideCard(); return; }
    if (!cur) {
      if (screen === 'run' && s && !s.ended && !s.overrun && !mainDone(t)) {
        cur = { kind: 'main', i: t.main }; stepT = 0;
        if (MAIN[t.main].pre && s.wave > 0) { t.main = FIRST_LIVE; cur.i = FIRST_LIVE; }
        t.seen.mortar = 1;
      } else if (mainDone(t)) {
        if (screen === 'run' && s && !t.skip && !t.seen.run2 && (meta.runs || 0) >= 1 && s.wave <= 1 && !s.ended && !s.overrun) cur = { kind: 'coach', key: 'run2', lv: 0, adds: [], foes: [], j: 1 };
        if (!cur) cur = pendingCoach(meta, screen === 'tree' ? 'tree' : 'run');
        // more of a defense: once, when the Mortar first gets near level 10 (a save already past it never sees it)
        if (!cur && screen === 'run' && s && !t.skip && !t.seen.guns) {
          var mL = s.levels.mortar || 0;
          if (mL >= GUNS_AT) t.seen.guns = 1;
          else if (mL >= GUNS_FROM && !s.ended && !s.overrun) cur = { kind: 'coach', key: 'guns', lv: 0, adds: [], foes: [], j: 1 };
        }
        stepT = 0; autoT = 0; shownT = 0;
      }
    }
    // a Command Core reveal outranks the more-guns lesson: it steps aside (unseen) and comes back after
    if (cur && cur.kind === 'coach' && cur.key === 'guns' && pendingCoach(meta, 'run')) { if (gunsOpenT > 3) t.seen.guns = 1; cur = pendingCoach(meta, 'run'); stepT = 0; autoT = 0; shownT = 0; }
    if (!cur) { hideCard(); return; }
    if (screen === 'run' && (!s || s.ended || s.overrun)) { hideCard(); return; }
    // the real action ends a step (checked before any wait below hides the card, so no event is missed)
    if (s && screen === 'run') { check(meta, s, evs, dt); if (!cur) { hideCard(); return; } }
    // "Nice shot!" waits for the first kill (it was said 0.3 s after START, to an empty sky), and for the Mite's intro if one is due
    if (cur.kind === 'main' && MAIN[cur.i].id === 'scrap' && shownT <= 0 && (kills < 1 || (I && I.queue && I.queue.length && enemyOnly(I) && stepT < 14))) { hideCard(); return; }
    // the upgrade step waits, card hidden, until the Mortar's next level is affordable (or bought)
    if (cur.kind === 'main' && MAIN[cur.i].id === 'upgrade' && shownT <= 0 && s && s.scrap < Sim.upgradeCost(s, 'mortar')) { hideCard(); return; }
    // ... and for Mites getting past the Mortar to hit the shield (felt), or 25 s with nothing getting through
    if (cur.kind === 'main' && MAIN[cur.i].id === 'upgrade' && shownT <= 0 && s && !t.skip) { cur.wait = (cur.wait || 0) + dt; if (!(felt.upgrade && s.t - felt.upgrade.at <= 2.5) && cur.wait < 25) { hideCard(); return; } }
    // the second Mortar: on a hit to the side the Mortar can't see (felt), in the break after the wave, or GUN2_WAIT game s on; never before
    // wave 1 is under way; the moment the card shows, Vega hands over its price (once: t.gift survives a reload)
    if (cur.kind === 'main' && MAIN[cur.i].id === 'gun2' && shownT <= 0 && s) {
      cur.wait = (cur.wait || 0) + dt;   // (the break after a cleared wave is the calm moment for it too)
      if (!((s.highestCleared || 0) >= 1) || (cur.wait < GUN2_WAIT && !(felt.gun2 && s.t - felt.gun2.at <= 2.5) && !(s.phase === 'break' && cur.wait > 1.5))) { hideCard(); return; }
      if (!t.gift && Sim.canSecond && Sim.canSecond(s)) { t.gift = 1; giveScrap(s, Sim.upgradeCost(s, 'mortar2')); save(); } }
    // the more-guns lesson: on a hit to a side no Mortar faces (felt), or by the clock after 60 s
    if (cur.kind === 'coach' && cur.key === 'guns' && shownT <= 0 && s && !t.skip) { cur.wait = (cur.wait || 0) + dt; if (!(felt.guns && s.t - felt.guns.at <= 2.5) && cur.wait < 60) { hideCard(); return; } }
    // perk coach waits for the offer card; focus waits for an enemy; strike waits for a charge
    // a bonus choice on screen has the player's attention: any other card waits for it (never two asks at once)
    if (screen === 'run' && visible($('sdPerk')) && !(cur.kind === 'coach' && (COACH[cur.key] || {}).act === 'perk')) { hideCard(); return; }
    // the same for a gun or enemy card the player opened: Vega waits until they close it
    if (screen === 'run' && visible($('sdInfo'))) { hideCard(); return; }
    if (cur.kind === 'coach' && !t.skip && s && screen === 'run') {
      var act = (COACH[cur.key] || {}).act;
      if (act === 'perk' && !visible($('sdPerk')) && !visible($('sdPerkPill'))) { if (window.SDPerks && !window.SDPerks.offer(s)) finishCoach(t); hideCard(); return; }
      if (act === 'focus' && !bigBot(s)) { hideCard(); return; }
      // "Tap Defense" waits until the first level is affordable (playtester: it asked with 4 scrap against a price of 40)
      // spent on something else while it was up: put off like LATER (back once, then done), so it neither blinks with the scrap
      // nor keeps pointing at a button the player can't pay for
      if (act === 'defense' && window.SDEnemies2 && window.SDEnemies2.defCost && s.scrap < window.SDEnemies2.defCost(s)) { if (shownT > 0) putOff(t, s); hideCard(); return; }
      // "You can Prestige now" waits until the button really pays (it came a wave early, pointing at Research)
      if (cur.key === 'tree' && !(Sim.prestigeValue && Sim.prestigeValue(s, false) > 0)) { hideCard(); return; }
      // the numbers and the forecast are for a quiet moment, not the middle of a fight
      if ((act === 'stats' || cur.key === 'readout') && s.phase !== 'break' && shownT <= 0) { hideCard(); return; }
      // a new enemy (a boss above all) is on screen and its intro is due: an optional card the player isn't acting on steps aside and comes back after
      if (shownT <= 0 && bossComing(meta, s)) { hideCard(); return; }
      // "Tap Build" waits until the gun can be paid for (the playtester tapped a 5-scrap Build seven times with 2 in the bank)
      if (act === 'build' && shownT <= 0 && s.scrap < Sim.upgradeCost(s, cur.key)) { hideCard(); return; }
      // an unlock that answers a problem shows on a fresh sighting of it (or after FB s): a card held back by its price
      // otherwise turned up later, out of the blue
      if (shownT <= 0 && NEED[cur.key] && !feltNow(cur.key, s)) { hideCard(); return; }
      if (act === 'strike' && window.SDStrike && (!window.SDStrike.ready(s) || (shownT <= 0 && !swarmNear(s)))) { hideCard(); return; }
    }
    if (screen === 'tree' && cur && cur.kind === 'coach' && t.skip) { autoT += dt; if (autoT > 7) finishCoach(t); }
    if (!cur) { hideCard(); return; }
    // one thing at a time: a card that is not up yet waits for a wave banner to finish (they used to land on each other) and
    // leaves a breath after the last card went away, so two cards never read as one flickering card
    var pn = performance.now(); if (document.querySelector('#fx .banner')) bannerAt = pn;
    if (card.classList.contains('hidden') && screen === 'run' && s && s.wave > 0 && (pn - bannerAt < 450 || pn - K.hidAt < GAP)) { hideCard(); return; }
    var rn = performance.now(), rdt = Math.max(0, Math.min(0.25, (rn - (handle._rn || rn)) / 1000)); handle._rn = rn;
    if (!card.classList.contains('hidden') && want.show) shownT += rdt;   // real seconds on screen: reading time doesn't halve at 2x speed
    if (screen === 'run' && s) decideFelt(s);
    renderCard(meta, s);
    // the details bubble is open: the player is doing it. The card stands aside (it can't fit beside the bubble on a phone,
    // and it would sit on the bubble's buttons); the light stays on what to tap
    if (visible($('gbBub'))) want.show = false;
    if (s || screen === 'tree') placeRing(meta, s);
  }
  // the tree screen's own coach: buying a tier or launching ends it
  document.addEventListener('click', function (ev) {
    if (!cur || cur.kind !== 'coach' || cur.key !== 'treeuse') return;
    var b = ev.target.closest ? ev.target.closest('#gbBub .rsbuy.can,.buyTier,#launchBtn') : null; if (!b) return;
    treeUsed = true;   // finished on the next frame (handle), after the tree's own click handler has run
  }, true);

  /* ---------- settings: replay ---------- */
  function replay() {
    var u = U(), meta = u && u.meta; if (!meta) return;
    // mid-run, Replay used to walk 15+ cards for things already owned against whatever was on screen (blind review 2026-12-23):
    // it now starts with the next run, and replays the opening lesson only
    var st = u.state, fresh = !st || st.ended || st.overrun || !(st.wave > 0);
    if (!fresh) { meta.tut = meta.tut || {}; meta.tut.replay = 1; if (u.toast) u.toast('Tutorial replays on your next run'); save(); return; }
    meta.tut = { v: 3, main: 0, skip: 0, seen: (meta.tut && meta.tut.seen) || {} };
    cur = null; stepT = 0; kills = 0; shownT = 0;
    save();
  }
  function settingsRow() {
    return '<div class="stat"><span class="dim">Tutorial</span><span><button data-tutset="replay" class="sdh-opt" type="button">REPLAY</button></span></div>';
  }
  var modal = $('modal');
  if (modal) modal.addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-tutset]') : null; if (!b) return;
    var u = U(); if (u && u.closeModal) u.closeModal();
    replay();
  });

  window.SDTutorial = {
    handle: handle, settingsRow: settingsRow, replay: replay,
    skip: function () { var u = U(); if (u && u.meta) skip(u.meta); },
    next: function () { var u = U(); if (u && u.meta) go(u.meta); },
    busy: function () { return !card.classList.contains('hidden') || engaged(); },
    get pulse() { return seeing() && cur.see.shield ? 'shield' : null; },
    get step() { return cur ? (cur.kind === 'main' ? MAIN[cur.i].id : cur.key) : null; }, get shown() { return shownT; },
    get card() { return card; }, get ring() { return ring; }, MAIN: MAIN
  };
})();
