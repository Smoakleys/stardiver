/* Stardiver playtester: the players. Each one plays a fresh save on a phone-sized screen with real taps (Playwright
   touchscreen), the way a different kind of person would:
     follower  reads each prompt, then does what it says
     ignorer   ignores each prompt for ~10 s (taps the battlefield, an enemy, opens and closes Upgrades), then gives in
     skipper   taps "Skip tutorial" the moment it can, then just plays
     masher    does what prompts say, but taps enemies non-stop (twice a second) the whole time, like an impatient player
   Every one of them reacts to a cinematic like a person: keeps tapping for a reaction time, then waits to read it.
   Between prompts an autopilot spends scrap so the run survives long enough to reach later unlocks (it uses the game's own
   buy function: buying is not what is under test, the flow around it is). */
'use strict';

const sleep = ms => new Promise(r => setTimeout(r, ms));

class Player {
  constructor(name, page, judge, log) {
    this.name = name; this.page = page; this.judge = judge; this.log = log;
    this.lastAct = 0; this.prompt = {}; this.lastBuy = 0; this.lastIntroTap = 0; this.introSeen = null; this.lastMash = 0; this.assisted = [];
  }
  async tap(x, y, why) {
    x = Math.round(x); y = Math.round(y);
    await this.page.evaluate(w => window.__PT.why(w), why);
    await this.page.touchscreen.tap(x, y);
    this.lastAct = Date.now();
  }
  async tapRect(r, why) { return this.tap(r.x + r.w / 2, r.y + r.h / 2, why); }
  // a spot on the open battlefield: the canvas is on top there, and no enemy or planet underneath
  async battlefield() {
    return this.page.evaluate(() => {
      const R = window.SDRender, s = window.SDUI.state, W = innerWidth, H = innerHeight;
      for (let i = 0; i < 40; i++) {
        const x = 30 + Math.random() * (W - 60), y = H * 0.18 + Math.random() * H * 0.5, e = document.elementFromPoint(x, y);
        if (!e || e.id !== 'game') continue;
        const c = R.worldToScreen(0, 0), pr = R.worldToScreen(window.SD_DATA.world.planetR + 30, 0);
        if (Math.hypot(x - c.x, y - c.y) < Math.abs(pr.x - c.x)) continue;
        if (s && s.bots.some(b => { const p = R.worldToScreen(b.x, b.y); return Math.hypot(p.x - x, p.y - y) < 50; })) continue;
        return { x, y };
      }
      return null;
    });
  }
  async enemy() {
    return this.page.evaluate(() => {
      const R = window.SDRender, s = window.SDUI.state; if (!s) return null;
      let best = null, bd = Infinity;
      for (const b of s.bots) { if (!(b.hp > 0)) continue; const p = R.worldToScreen(b.x, b.y), d = Math.hypot(b.x, b.y);
        if (p.x < 10 || p.y < 60 || p.x > innerWidth - 10 || p.y > innerHeight - 120) continue;
        const e = document.elementFromPoint(p.x, p.y); if (!e || e.id !== 'game') continue;
        if (d < bd) { bd = d; best = p; } }
      return best;
    });
  }
  tutCard(sample) { return sample.surfaces.find(s => /^tut:/.test(s.key)); }

  // spend scrap like a sensible player would, once the opening lessons are done
  async autobuy(sample, build) {
    if (Date.now() - this.lastBuy < 1500 || sample.screen !== 'run' || sample.ended) return;
    const t = sample.tut || {}; if (!(t.skip || t.main >= 6)) return;   // 6 opening steps (ui_tutorial MAIN)
    this.lastBuy = Date.now();
    await this.page.evaluate(build => {
      const u = window.SDUI, s = u.state, Sim = window.SDSim; if (!s) return;
      const bad = {};   // locked or capped: skip it and buy the next cheapest
      for (let n = 0; n < 12; n++) {
        let best = null, bc = Infinity;
        for (const k of Object.keys(s.levels)) {
          if (bad[k]) continue;
          const T = u.meta.tut || {}, seen = T.seen || {};
          if (!(s.levels[k] > 0) && !(build || T.skip || (seen[k] && !(window.SDTutorial && window.SDTutorial.step === k)))) continue;   // new defenses: once its lesson is over
          let c; try { c = Sim.upgradeCost(s, k); } catch (e) { continue; }
          if (isFinite(c) && c <= s.scrap && c < bc) { bc = c; best = k; }
        }
        if (!best) break;
        if (!Sim.buy(s, best)) bad[best] = 1;
      }
    }, !!build);
  }

  // like a person: keep tapping through the reaction time, then read, then tap to move on
  async onIntro(sample, keepTapping) {
    const I = sample.intro; if (!I) { this.introSeen = null; return false; }
    if (this.introSeen !== I.key) { this.introSeen = I.key; this.introAt = Date.now() - I.t * 1000; }
    const age = Date.now() - this.introAt;   // from the cinematic's own start (its clock stops while it waits, so count from there)
    if (keepTapping && age < 700) return false;          // hasn't noticed yet: the caller keeps doing what it was doing
    if (I.held && age > 2600 && Date.now() - this.lastIntroTap > 1500) { this.lastIntroTap = Date.now(); await this.tap(195, 420, 'intro: read it, tap on'); }
    return true;
  }

  // do what the prompt on screen asks
  async comply(sample) {
    const card = this.tutCard(sample) || sample.surfaces.find(s => s.key === '#sdPerk');
    if (!card) { const pill = sample.surfaces.find(s => s.key === '#sdPerkPill'); if (pill && pill.rect) { await this.tapRect(pill.rect, 'comply'); return true; } return false; }
    const P = this.prompt[card.key] || (this.prompt[card.key] = { since: Date.now(), tries: 0, last: 0, pick: 0 });
    if (Date.now() - P.since < 1400 || Date.now() - P.last < 1100) return true;   // reading it
    P.last = Date.now(); P.tries++;
    if (P.tries > 9) {
      if (!P.gaveUp) { P.gaveUp = true; this.assisted.push(card.key);
        this.log(`gave up on ${card.key} after ${P.tries - 1} tries; moving the tutorial on by script`);
        return { stuck: card };
      }
      await this.page.evaluate(() => window.SDTutorial && window.SDTutorial.next());
      return true;
    }
    const go = card.buttons.find(b => !/skip tutorial/i.test(b.label) && !/^later$/i.test(b.label));
    if (card.key === '#sdPerk') { const b = card.buttons[P.pick++ % Math.max(1, card.buttons.length)]; if (b) await this.tapRect(b.rect, 'comply'); return true; }
    if (go) { await this.tapRect(go.rect, 'comply'); return true; }
    if (card.tapHint) { await this.tap(card.rect.x + card.rect.w * 0.6, card.rect.y + 30, 'comply'); return true; }
    if (sample.ring) {
      // fresh position (the light can be on a moving enemy); if the light holds several buttons, try a different one each time
      const t = await this.page.evaluate(i => {
        // never the tutorial card itself (a card lying over its own target would otherwise get its Skip tapped)
        const ring = document.getElementById('sdRing'), card = document.getElementById('sdTut'), r = ring.getBoundingClientRect(), seen = [], open = [];
        const top = (x, y) => document.elementsFromPoint(x, y).find(n => n !== ring && !ring.contains(n));
        for (let gy = 0.2; gy < 1; gy += 0.3) for (let gx = 0.15; gx < 1; gx += 0.14) {
          const x = r.left + r.width * gx, y = r.top + r.height * gy, e = top(x, y);
          if (!e || card.contains(e) || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
          open.push({ x, y });
          const b = e.closest && e.closest('button,[role=button],.tab,[data-ts]');
          if (b && !seen.includes(b) && !b.classList.contains('on')) seen.push(b);
        }
        if (seen.length > 1) { const b = seen[i % seen.length].getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2, c = top(cx, cy);
        if (c && !card.contains(c)) return { x: cx, y: cy };
        return open.length ? open[Math.floor(open.length / 2)] : { x: cx, y: cy };
      }, P.tries);
      await this.tap(t.x, t.y, 'comply');
      return true;
    }
    // nothing to tap on: tap the card (the first tap also finishes the typing)
    await this.tap(card.rect.x + card.rect.w * 0.6, card.rect.y + 30, 'comply (card)');
    return true;
  }
  async distract(i) {
    const k = i % 4;
    if (k === 0 || k === 3) { const p = await this.battlefield(); if (p) await this.tap(p.x, p.y, 'ignore: tap battlefield'); }
    else if (k === 1) { const p = await this.enemy(); if (p) await this.tap(p.x, p.y, 'ignore: tap an enemy'); }
    else {
      const r = await this.page.evaluate(() => { const e = document.getElementById('tabUp'); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { x: b.left, y: b.top, w: b.width, h: b.height } : null; });
      if (r) { await this.tapRect(r, 'ignore: open Upgrades'); await sleep(900);
        const x = await this.page.evaluate(() => { const e = document.getElementById('shX'); if (!e || !e.offsetWidth) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
        if (x) await this.tapRect(x, 'ignore: close Upgrades'); }
    }
  }
}

const PERSONAS = {
  follower: {
    about: 'reads each prompt, then does what it says',
    async act(p, s) { if (await p.onIntro(s, false)) return; const r = await p.comply(s); if (r && r.stuck) return r; await p.autobuy(s, false); }
  },
  ignorer: {
    about: 'ignores each prompt for ~10 s while doing other things, then gives in',
    async act(p, s) {
      if (await p.onIntro(s, false)) return;
      const card = p.tutCard(s) || s.surfaces.find(x => x.key === '#sdPerk');
      if (card) {
        const I = p.ign || (p.ign = {}), g = I[card.key] || (I[card.key] = { since: Date.now(), n: 0, last: 0 });
        if (Date.now() - g.since < 10000) { if (Date.now() - g.last > 1600) { g.last = Date.now(); await p.distract(g.n++); } return; }
      }
      const r = await p.comply(s); if (r && r.stuck) return r;
      await p.autobuy(s, false);
    }
  },
  skipper: {
    about: 'taps "Skip tutorial" the moment it can, then just plays',
    async act(p, s) {
      if (await p.onIntro(s, false)) return;
      const card = p.tutCard(s), sk = card && card.buttons.find(b => /skip tutorial/i.test(b.label));
      if (sk && Date.now() - (p.lastSkip || 0) > 1500) { p.lastSkip = Date.now(); await p.tapRect(sk.rect, 'skip tutorial'); return; }
      const r = await p.comply(s); if (r && r.stuck) return r;
      await p.autobuy(s, true);
    }
  },
  masher: {
    about: 'does what prompts say but taps enemies twice a second the whole time',
    async act(p, s) {
      const busy = await p.onIntro(s, true);
      if (!busy && Date.now() - p.lastMash > 450 && s.bots > 0 && s.wave > 0) { p.lastMash = Date.now(); const e = await p.enemy(); if (e) await p.tap(e.x, e.y, 'mash: tap an enemy'); }
      if (busy) return;
      const r = await p.comply(s); if (r && r.stuck) return r;
      await p.autobuy(s, false);
    }
  }
};

module.exports = { Player, PERSONAS };
