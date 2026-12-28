// DOM side: HUD, banners, shop.
import { LAUNCHERS, UPGRADES } from './data.js';

const $ = id => document.getElementById(id);
const S = (d, c = '#ffd9b8') => `<svg viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const ICONS = {
  dmg: S('<path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="#ff8a3a" stroke="#ffd0a0"/>'),
  rate: S('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>'),
  blast: S('<path d="M12 2l2 5 5-2-2 5 5 2-5 2 2 5-5-2-2 5-2-5-5 2 2-5-5-2 5-2-2-5 5 2z" fill="#ff6a1c" stroke="#ffc080"/>'),
  wall: S('<path d="M3 21V9h3V6h3v3h2V6h2v3h2V6h3v3h3v12zM3 15h18M8 15v6M16 15v6M12 9v6" stroke="#d8c8bc"/>'),
  towers: S('<path d="M7 21V11l-2-2V4h3v2h2V4h4v2h2V4h3v5l-2 2v10z" stroke="#d8c8bc"/><path d="M10 21v-4h4v4"/>'),
  tpow: S('<path d="M5 19 19 5M14 5h5v5M5 14l5 5" stroke="#9fe0ff"/>'),
  strike: S('<circle cx="12" cy="14" r="6" fill="#ff5a1c" stroke="#ffc080"/><path d="M12 2v4M5 5l2 2M19 5l-2 2"/>'),
};

const L_ICONS = [
  S('<path d="M12 22v-9M12 13 6 4M12 13l6-9"/><path d="M6 4q6 9 12 0" stroke="#a0704a"/>'),
  S('<path d="M12 22v-9M12 13 5 4M12 13l7-9"/><circle cx="12" cy="9" r="3" fill="#ff7a1a" stroke="#ffc080"/>'),
  S('<rect x="3" y="9" width="14" height="7" rx="3" fill="#3a3330"/><path d="M17 10.5h4v4h-4M7 19a2 2 0 1 0 0-.1M13 19a2 2 0 1 0 0-.1"/>'),
  S('<path d="M8 21h8l-1-4H9zM9 17l-1-9a4 4 0 0 1 8 0l-1 9" fill="#3a3330"/><path d="M12 2v2"/>'),
  S('<rect x="3" y="6" width="18" height="12" rx="2" fill="#3a4030"/><circle cx="8" cy="10" r="1.5"/><circle cx="12" cy="10" r="1.5"/><circle cx="16" cy="10" r="1.5"/><circle cx="10" cy="14" r="1.5"/><circle cx="14" cy="14" r="1.5"/>'),
  S('<path d="M3 15h12l5-3-5-3H3z" fill="#2a1010" stroke="#ff6a1c"/><circle cx="20" cy="12" r="2" fill="#ffb040" stroke="none"/><path d="M6 15v4h6v-4"/>'),
  S('<path d="M12 2c3 3 4 6 4 10v6H8v-6c0-4 1-7 4-10z" fill="#2a2a18" stroke="#9cff5a"/><path d="M8 18l-3 3M16 18l3 3M10 12h4" stroke="#9cff5a"/>'),
];
export const launcherIcon = i => L_ICONS[i];

export function fmt(n) {
  n = Math.floor(n);
  if (n < 1000) return '' + n;
  const u = ['K', 'M', 'B', 'T', 'Q'];
  let i = -1; while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).replace(/\.0+$/, '') + u[i];
}

export class UI {
  constructor() {
    this.el = {};
    for (const id of ['hud', 'wallFill', 'wallBox', 'waveN', 'waveFill', 'gold', 'goldBox', 'boss', 'bossFill', 'mute', 'muteP', 'weaponName', 'reload', 'strike', 'strikeRing', 'strikeIc', 'hand', 'tip', 'banner', 'bannerT', 'bannerS', 'flash', 'title', 'play', 'shop', 'shopT', 'shopS', 'evolve', 'cards', 'fight', 'loading', 'titleSub'])
      this.el[id] = $(id);
    this.el.strikeIc.innerHTML = ICONS.strike;
    this._gold = -1; this._wall = -1; this._bannerT = 0;
  }

  gold(v) {
    if (Math.floor(v) === this._gold) return;
    const up = v > this._gold && this._gold >= 0;
    this._gold = Math.floor(v);
    this.el.gold.textContent = fmt(v);
    if (up) { const b = this.el.goldBox; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
  }

  wall(frac, hit) {
    const f = Math.max(0, Math.min(1, frac));
    if (Math.abs(f - this._wall) > 0.002) { this.el.wallFill.style.width = (f * 100) + '%'; this._wall = f; }
    this.el.wallBox.classList.toggle('low', f < 0.35);
    if (hit) { const b = this.el.wallBox; if (!b.classList.contains('hit')) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 260); } }
  }

  wave(n, frac) {
    const t = 'WAVE ' + n;
    if (this.el.waveN.textContent !== t) this.el.waveN.textContent = t;
    this.el.waveFill.style.width = (Math.max(0, Math.min(1, frac)) * 100) + '%';
  }

  boss(frac) {
    if (frac == null) { this.el.boss.classList.add('hidden'); return; }
    this.el.boss.classList.remove('hidden');
    this.el.bossFill.style.width = (Math.max(0, frac) * 100) + '%';
  }

  reload(frac, name) {
    this.el.reload.style.strokeDashoffset = (107 * (1 - frac)).toFixed(1);
    if (name && this.el.weaponName.textContent !== name) this.el.weaponName.textContent = name;
  }

  strike(show, frac, aiming) {
    const s = this.el.strike;
    s.classList.toggle('hidden', !show);
    if (!show) return;
    this.el.strikeRing.style.strokeDashoffset = (220 * (1 - Math.min(1, frac))).toFixed(1);
    s.classList.toggle('ready', frac >= 1);
    s.classList.toggle('aim', !!aiming);
  }

  banner(t, s = '', ms = 1400, bad = false) {
    const b = this.el.banner;
    clearTimeout(this._bannerT); clearTimeout(this._bannerT2);
    this.el.bannerT.textContent = t; this.el.bannerS.textContent = s;
    b.classList.remove('hidden', 'out'); b.classList.toggle('bad', bad);
    void b.offsetWidth;
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    this._bannerT = setTimeout(() => { b.classList.add('out'); this._bannerT2 = setTimeout(() => b.classList.add('hidden'), 360); }, ms);
  }

  flash(strength = 1, ms = 600) {
    const f = this.el.flash;
    f.style.transition = 'none'; f.style.opacity = strength; void f.offsetWidth;
    f.style.transition = `opacity ${ms}ms ease-out`; f.style.opacity = 0;
  }

  tip(text) {
    const t = this.el.tip;
    if (!text) { t.classList.add('hidden'); return; }
    t.textContent = text; t.classList.remove('hidden');
  }

  // ----- shop -----
  renderShop(game) {
    const st = game.save;
    const next = LAUNCHERS[st.tier + 1];
    const ev = this.el.evolve;
    if (next) {
      const can = st.gold >= next.cost;
      ev.className = '';
      ev.className = can ? 'can' : '';
      ev.innerHTML = `<div class="pic">${L_ICONS[st.tier + 1]}</div>
        <div><div class="sub">Next weapon</div><div class="nm">${next.name}</div>
          <div class="pbar"><i style="width:${Math.min(100, st.gold / next.cost * 100)}%"></i></div></div>
        <button class="btn-buy ${can ? '' : 'no'}" id="evBuy">${can ? 'EVOLVE' : ''}<span class="cost">${fmt(next.cost)}</span></button>`;
      ev.querySelector('#evBuy').onclick = () => game.evolve();
    } else {
      ev.className = 'max';
      ev.innerHTML = `<div class="pic">${L_ICONS[st.tier]}</div><div><div class="nm">${LAUNCHERS[st.tier].name}</div><div class="sub">Maximum firepower</div></div>`;
    }
    const cheapest = game.hintCard();
    const reached = Math.max(st.wave, st.best || 1);
    this.el.cards.innerHTML = UPGRADES.filter(u => (!u.need || st.up[u.need] > 0) && (u.id !== 'strike' || st.up.strike > 0) && reached >= u.from).map(u => {
      const l = st.up[u.id] || 0, max = l >= u.max;
      const cost = u.cost(l), can = !max && st.gold >= cost;
      const lv = u.id === 'towers' ? (l ? l + ' of 6' : '') : l ? 'Lv ' + l : '';
      return `<button class="card ${max ? 'maxed' : can ? 'can' : 'no'} ${cheapest === u.id ? 'hint' : ''}" data-u="${u.id}">
        <span class="ci">${ICONS[u.icon]}</span>
        <span class="ct"><span class="cn">${u.name} <em>${lv}</em></span><span class="cd">${u.desc}</span></span>
        <span class="btn-buy ${can ? '' : 'no'}"><span class="cost">${max ? 'MAX' : fmt(cost)}</span></span></button>`;
    }).join('');
    this.el.cards.querySelectorAll('.card').forEach(c => c.onclick = () => game.buy(c.dataset.u, c));
  }

  showShop(game, title, sub, lost) {
    const s = this.el.shop;
    this.el.shopT.textContent = title; this.el.shopS.textContent = sub || '';
    s.classList.toggle('lost', !!lost);
    this.el.fight.textContent = lost ? 'RETRY WAVE ' + game.save.wave : 'WAVE ' + game.save.wave;
    this.renderShop(game);
    this.el.cards.scrollTop = 0;
    s.classList.remove('hidden'); s.classList.add('down'); void s.offsetWidth; s.classList.remove('down');
    this.shopOpenAt = performance.now();
  }

  hideShop(cb) {
    const s = this.el.shop; s.classList.add('down');
    setTimeout(() => { s.classList.add('hidden'); cb && cb(); }, 380);
  }
}
