/* Stardiver playtester: the judge. Reads the observer's events and turns them into findings a player would complain about.
   One Judge per playthrough. feed() returns the findings that are new this poll; the runner screenshots them on the spot.

   What counts as a problem (Bridger's report of Dec 15 is the model: a tutorial card that forced an action with no way out,
   stayed up while they tapped elsewhere, and a new-enemy intro that cut in so they missed it):
     forced        a prompt during live play that can only be cleared by doing what it says (no Later/close, a tap elsewhere
                   doesn't move it on; "Skip tutorial" doesn't count, it throws away the whole tutorial)
     sticky        a prompt that stays up while the player is clearly busy with other things
     interrupt     a cinematic (new enemy or defense) cuts in while a prompt is waiting on the player
     missed-intro  a cinematic closed almost as soon as it could be, by a tap that was meant for something else
     competing     two things asking for attention at once
     eaten-tap     a tap on a control that the game swallowed
     dead-tap      a tap on a control that did nothing visible
     cutoff / clipped / covers / offscreen-target / overlap / small   phone-size layout faults
     frozen        the battle stopped moving with nothing on screen saying why
     stuck         the playtester did exactly what a prompt asked and it still didn't move on
     error         a script error
   Severity: major = a player would notice and be annoyed or lose something; minor = polish; info = worth a look. */
'use strict';

const EXIT = /^(later|not now|maybe later|close|dismiss|hide|minimi[sz]e|ok|okay|got it|no thanks|cancel|done|back|skip|x|×|✕|✖)$/i;

function short(t, n = 70) { t = String(t || '').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function secs(ms) { return (ms / 1000).toFixed(1) + ' s'; }

class Judge {
  constructor(persona) {
    this.persona = persona;
    this.open = {};        // prompt key -> record
    this.lastHide = {};    // key -> { at, rec }
    this.taps = {};        // id -> tap event
    this.tapList = [];
    this.found = {};       // rule|key -> finding
    this.out = [];
    this.intro = null;
    this.lastGt = null; this.lastGtAt = 0;
    this.sample = null;
    this.preShots = {}; this.pendingInt = []; this.pairs = {};
  }
  add(rule, sev, key, title, detail, extra) {
    const id = rule + '|' + key;
    const f = this.found[id];
    if (f) { f.count++; if (extra && extra.also && !f.also.includes(extra.also)) f.also.push(extra.also); return null; }
    const s = this.sample || {};
    const nf = Object.assign({ rule, sev, key, title, detail: detail || '', persona: this.persona, count: 1, wave: s.wave, t: s.t, shot: true }, extra || {});
    nf.also = extra && extra.also ? [extra.also] : [];
    this.found[id] = nf; this.out.push(nf); return nf;
  }
  ownExit(rec) { return rec.tapHint || rec.tapAnywhere || (rec.buttons || []).some(b => EXIT.test(String(b.label).trim())); }
  isPrompt(kind) { return kind === 'prompt' || kind === 'unknown'; }

  feed(evs, sample) {
    this.sample = sample;
    const fresh = []; const keep = f => { if (f) fresh.push(f); };
    for (const e of evs) {
      if (e.k === 'show') {
        if (this.isPrompt(e.kind) || e.kind === 'modal' || e.kind === 'hint') {
          // a prompt that a cinematic pushed off the screen, coming back afterwards: it was interrupted
          const pi = this.pendingInt && this.pendingInt.find(p => p.rec.key === e.key && e.at - p.endAt < 2500);
          if (pi) { pi.done = true; keep(this.intFinding(pi)); }
          this.open[e.key] = { key: e.key, name: e.name, kind: e.kind, text: e.text, buttons: e.buttons, tapHint: e.tapHint, since: e.at,
            live: !!(e.game && e.game.wave > 0), outside: 0, outsideFirst: 0, tapAnywhere: false, lastOutsideAt: 0 };
          if (e.kind === 'unknown') keep(this.add('unlisted', 'info', e.key, `New overlay the playtester doesn't know: ${e.name}`, `Says "${short(e.text)}". Add it to SURFACES in observer.js so it is judged properly.`, { shot: false }));
        }
      } else if (e.k === 'change') {
        const o = this.open[e.key]; if (o) { o.text = e.text; o.buttons = e.buttons; o.tapHint = e.tapHint; }
      } else if (e.k === 'hide') {
        const o = this.open[e.key];
        if (o) { if (o.lastOutsideAt && e.at - o.lastOutsideAt < 900) o.tapAnywhere = true; this.lastHide[e.key] = { at: e.at, rec: o }; delete this.open[e.key]; }
      } else if (e.k === 'tap') {
        this.taps[e.id] = e; this.tapList.push(e);
        if (/^comply/.test(e.why || '') && /skip tutorial/i.test(e.ctrlLabel || ''))
          keep(this.add('mis-tap', 'major', 'skip:' + ((e.game && e.game.step) || ''), 'Tapping what the tutorial points at hit "Skip tutorial"',
            `On the "${(e.game && e.game.step) || ''}" step the card lies over its own target, with "Skip tutorial" where the target is. A player tapping the target throws away the rest of the tutorial.`));
        if (!e.intro) for (const k in this.open) {
          const o = this.open[k]; if (!this.isPrompt(o.kind)) continue;
          if (e.inside.includes(k) || /^comply/.test(e.why || '')) { o.lastComplyAt = e.at; continue; }
          o.outside++; o.lastOutsideAt = e.at; if (!o.outsideFirst) o.outsideFirst = e.at;
        }
      } else if (e.k === 'tapResult') {
        const t = this.taps[e.id]; if (!t || !t.ctrl) continue;
        if (!e.reached && !t.intro) keep(this.add('eaten-tap', 'major', t.ctrl, `A tap on "${t.ctrlLabel || t.ctrl}" was swallowed`,
          'The tap never reached the button (something on top of the game ate it, e.g. just after a cinematic).'));
        else if (e.reached && !e.changed && !e.local && !t.disabled && !t.intro)
          keep(this.add('dead-tap', t.why === 'comply' ? 'major' : 'minor', t.ctrl, `Tapping "${t.ctrlLabel || t.ctrl}" did nothing`,
            'No change on screen within 0.7 s: no feedback, no state change.'));
      } else if (e.k === 'intro') {
        if (e.ph === 'start') {
          this.intro = { key: e.key, name: e.name, start: e.at, sinceTap: e.sinceTap, early: 0 };
          // a prompt that was waiting on the player when the cinematic took the screen
          const waiting = [];
          for (const k in this.open) if (this.isPrompt(this.open[k].kind)) waiting.push(this.open[k]);
          for (const k in this.lastHide) { const h = this.lastHide[k]; if (this.isPrompt(h.rec.kind) && e.at - h.at < 700) waiting.push(h.rec); }
          this.intro.waiting = waiting.map(w => ({ rec: w, up: e.at - w.since, intro: e }));
          if (waiting.length) fresh.push({ pre: e.key });   // runner: screenshot the cinematic now, in case the prompt comes back after
          for (const k of e.on || []) if (/^#modal|^#sdInfo|^#gbBub|^#sdPerk$/.test(k)) keep(this.add('interrupt', 'minor', e.key + ' over ' + k, `The ${e.name} intro started while ${k} was open`, ''));
        } else if (e.ph === 'release' && this.intro) {
          this.intro.relAt = e.at;
          const tap = this.taps[e.tap], prev = this.tapList.filter(t => t.id < e.tap).pop();
          const burst = tap && prev && tap.at - prev.at < 1000;
          if (e.shown < 2200 || e.readyFor < 350 || burst)
            keep(this.add('missed-intro', 'major', e.key, `The ${e.name} intro was closed before it could be read`,
              `Closed after ${secs(e.shown)}` + (e.readyFor >= 0 ? `, ${secs(e.readyFor)} after it started taking taps` : '') + (burst ? ', by a tap that came right after another one (the player was tapping something else)' : '') + '.'));
        } else if (e.ph === 'end') {
          if (this.intro && this.intro.waiting) for (const w of this.intro.waiting) {
            w.endAt = e.at; w.preShot = this.preShots[this.intro.key];
            if (this.open[w.rec.key]) { w.done = true; keep(this.intFinding(w)); } else (this.pendingInt = this.pendingInt || []).push(w);
          }
          this.intro = null;
        }
      } else if (e.k === 'layout') {
        const passive = /toast|banner/.test(e.key);
        const sev = { cutoff: 'major', covers: 'major', 'offscreen-target': 'major', overlap: !passive && /tut:|#sdPerk|#modal/.test(e.key) ? 'major' : 'minor', clipped: 'minor', small: 'minor' }[e.issue] || 'minor';
        const ctx = (e.with || []).filter(n => /panel|Menu|bubble|card|Stats/i.test(n) && !/Tutorial/.test(n));
        const title = { cutoff: 'Runs off the screen', covers: 'Card covers what it points at', 'offscreen-target': 'Points at something off the screen', overlap: 'Overlapping popups', clipped: 'Text cut off', small: 'Tap target too small' }[e.issue] || e.issue;
        if (e.issue === 'overlap' && passive) {   // toasts and banners: one finding per thing they land on
          const other = e.key.split(' + ').find(k => !/toast|banner/.test(k)) || e.key;
          keep(this.add('overlap', 'minor', 'passive|' + other, `Toasts and banners land on top of ${other}`, `First: ${e.detail}.`)); continue;
        }
        if (e.issue === 'overlap') {
          const nm = e.detail.replace(/ on top of each other$/, '');
          keep(this.add('overlap', sev, nm, `${nm} on top of each other`, `One covers the other for a second or more.`, { also: e.key.split(' + ').filter(k => /^tut:/.test(k)).join('') || e.key }));
          continue;
        }
        keep(this.add(e.issue, sev, e.key + '|' + (e.detail || ''), `${title}: ${e.key}`, (e.detail || '') + (ctx.length ? ` (while the ${ctx.join(' and ')} ${ctx.length > 1 ? 'were' : 'was'} open)` : '') + '.'));
      } else if (e.k === 'error') {
        keep(this.add('error', 'major', e.msg, `Script error: ${short(e.msg, 90)}`, e.where || ''));
      }
    }
    // taps that hit the cinematic before it would take them (the first ~1.2 s): they do nothing at all
    // (counted, reported once as info: it is by design, but it is what made "the screen ignore me" in the first place)
    // ---- conditions that build up over time: checked every poll, so the screenshot shows the moment
    const now = sample.t;
    for (const k in this.open) {
      const o = this.open[k]; if (!this.isPrompt(o.kind)) continue;
      const up = now - o.since;
      if (o.lastComplyAt && now - o.lastComplyAt < 1500) continue;   // the player just did what it asked: give it a moment to move on
      if (o.live && !this.ownExit(o) && o.outside >= 2 && up > 4000)
        keep(this.add('forced', 'major', k, `"${short(o.text, 60)}" forces an action`,
          `${o.name} during live play with no way to put it off: no Later/close button, and ${o.outside} taps elsewhere didn't move it on. Its only buttons: ${(o.buttons || []).map(b => '"' + b.label + '"').join(', ') || 'none'}.`));
      if (o.outside >= 3 && up > 10000 && this.found['forced|' + k]) { const f = this.found['forced|' + k]; if (!f.sticky) { f.sticky = 1; f.detail += ` It then stayed up ${secs(up)}+ while the player tapped elsewhere ${o.outside} times.`; } }
      else if (o.outside >= 3 && up > 10000)
        keep(this.add('sticky', !o.live ? 'info' : this.ownExit(o) ? 'minor' : 'major', k, `"${short(o.text, 60)}" stays up while you do other things`,
          `On screen ${secs(up)} so far while the player tapped elsewhere ${o.outside} times.` + (o.live ? '' : ' (Before wave 1, while the game waits for the player: likely on purpose.)')));
    }
    // two things asking for attention at once, for long enough to notice (0.8 s; a swap or fade is not a clash)
    const ks = Object.keys(this.open).filter(k => /prompt|unknown|modal|hint/.test(this.open[k].kind)), live = {};
    for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
      const A = this.open[ks[i]], B = this.open[ks[j]]; if (!this.isPrompt(A.kind) && !this.isPrompt(B.kind)) continue;
      if (this.coaching(A, B, sample) || this.coaching(B, A, sample)) continue;   // the tutorial card pointing at the other one
      const id = A.key + ' + ' + B.key; live[id] = 1; this.pairs[id] = this.pairs[id] || now;
      if (now - this.pairs[id] > 800) keep(this.add('competing', this.isPrompt(A.kind) && this.isPrompt(B.kind) ? 'major' : 'minor', id,
        `${A.name} and ${B.name} up at the same time`, `"${short(A.text)}" and "${short(B.text)}" both asking for attention.`));
    }
    for (const id in this.pairs) if (!live[id]) delete this.pairs[id];
    if (this.intro && now - this.intro.start > 30000 && !this.intro.relAt)
      keep(this.add('frozen', 'major', 'intro ' + this.intro.key, `The ${this.intro.name} intro never let go`, `It has held the screen for ${secs(now - this.intro.start)}.`));
    if (sample.screen === 'run' && !sample.ended && !sample.hold && !sample.intro) {
      if (this.lastGt === null || sample.gt !== this.lastGt) { this.lastGt = sample.gt; this.lastGtAt = now; }
      else if (now - this.lastGtAt > 6000 && !sample.surfaces.some(s => s.kind === 'modal' || s.kind === 'screen'))
        keep(this.add('frozen', 'major', 'wave ' + sample.wave, 'The battle froze', `Game time stood still for ${secs(now - this.lastGtAt)} with nothing on screen explaining why.`));
    } else { this.lastGt = sample.gt; this.lastGtAt = now; }
    return fresh;
  }
  intFinding(w) {
    const r = w.rec, needsAct = !r.tapHint, sev = needsAct && w.up > 1200 ? 'major' : 'minor';
    return this.add('interrupt', sev, w.intro.key + ' over ' + r.key, `The ${w.intro.name} intro cut in over "${short(r.text, 50)}"`,
      `${r.name} "${short(r.text)}" had been up ${secs(w.up)}` + (needsAct ? ' waiting for the player to do something' : '') + ` when the ${w.intro.name} cinematic took the screen; it came back afterwards. Taps meant for the prompt land on the cinematic, so one of the two gets missed.`,
      w.preShot ? { shot: w.preShot, shotNote: 'screenshot: the cinematic, taken the moment it cut in' } : null);
  }
  coaching(T, O, sample) {
    if (!/^tut:/.test(T.key) || !sample.ring) return false;
    const s = sample.surfaces.find(x => x.key === O.key), r = sample.ring; if (!s) return false;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, q = s.rect;
    return cx >= q.x && cx <= q.x + q.w && cy >= q.y && cy <= q.y + q.h;
  }
  preShot(key, file) { this.preShots[key] = file; }
  stuck(key, text, what) {
    return this.add('stuck', 'major', key, `Did what "${short(text, 60)}" asked, it didn't move on`, what);
  }
  close() {
    // prompts still up when the run stopped
    return [];
  }
  findings() { return Object.values(this.found); }
}

module.exports = { Judge, short };
