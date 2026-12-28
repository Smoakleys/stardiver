/* Stardiver: Planet Defense — tuning data.
   Pure data, no code. Ports 1:1 to a JSON file in a native build. */
(function (root) {
// bot counts grow at full rate to wave 30, then at half rate (HP keeps scaling; screens stay readable)
const soft = w => w <= 30 ? w : 30 + (w - 30) / 2;
const D = {
  version: 1,
  world: { planetR: 56, orbitR: 90, arenaR: 196, spawnR: 210, zones: 8, zoneHP: 100,
           warnTime: 0.75, landR: 62,
           spinT: 60, spinLead: 6 },   // the planet turns once a minute, clockwise, and every gun and zone rides it (Bridger 2026-12-25)
  wave: { spawnWindow: 27,
          // the spawn window tightens from wave 11 to 20, so the middle of a run keeps pushing instead of coasting (balance/pacing.js)
          tighten: { from: 10, to: 20, window: 16 },
          // enemy HP climbs hpGrowth a wave, x hpLate.mult more a wave past hpLate.from
          breakTime: 6, hpGrowth: 1.10, hpLate: { from: 8, mult: 1.03 }, scrapGrowth: 1.075,
          // mid-run Wardens take longer to kill (x1.25 by wave 15), so EMP and focus fire matter between Dreadnoughts. Measured
          // (pacing.js, casual, 16 careers, 2026-12-26): the planet now loses a little most waves from 12 on instead of nothing
          // from 13 to 26; with Defense at x1.4 a level, run 1 still ends ~w34 for a player who never uses EMP
          bossMid: { from: 11, up: 0.25, over: 5 },
          clearBonus: 0.25, perfectMult: 2, superEvery: 10,
          first50: 10,   // SP the first time wave 50 is ever cleared (ui.js milestone50)
          bossAt: 0.75,  // boss warps in at 75% of the spawn window
          bossFrom: 5,   // the first Warden: wave 5 (about 3 minutes in), not seconds into the first fight (owner's ask)
          // calm opening: waves 1..until ramp Mite/Dropper counts from count0 and every bot's speed from speed0 up to full
          // the opening (waves 1..8), x on top of the ramp: more Mites, flying looser (spacing) so one shell can't wipe a whole
          // wing, faster, and a shorter stand-off before they dive (skirm). Lowest shield per wave for a player who shops every
          // 6-14 s and uses the EMP: about 95, 73, 77, 70, 69, 53, 49 and 50% for waves 1-8. It tightens a little
          // almost every wave (waves 4-6 used to ease off to 85 / 72 / 78%). Pressure, never a loss (owner's ask)
          opening: { count: [2, 3.5, 3.3, 3.4, 2.2, 1.7, 1.4, 1.2], spacing: [2, 3.4, 3.4, 3.4, 2, 1.6], speed: [1.2, 1.5, 1.45, 1.4, 1.2, 1.1], skirm: [0.5, 0.3, 0.3, 0.3, 0.5, 0.6] },
          // waves at least margin below the best wave of an earlier run, while the planet takes no hits: spawn window x window, break s
          rush: { margin: 3, window: 0.5, break: 3 },
          ramp: { until: 9, count0: 0.15, speed0: 0.6, bossHp0: 0.25, scrap0: 2.4 } },  // bossHp0: Warden HP; scrap0: scrap per Mite/Dropper (fewer but richer)
  bots: {
    // Mites are a swarm: 3x the count of the old Mite at 1/3 HP, scrap and leak each
    // gun: enemy fire. range from the shooter to its aim point (a mount it can see, else the nearest rim point), every s between shots,
    // dmg at wave 1 (x(1 + shield.dmgPerWave*(w-1))), speed pt/s of a straight projectile, hp > 0 means our mortar blasts / drones can shoot it down
    mite:    { hp: 5 / 3, armor: 0, scrap: 1 / 3, speed: 28, size: 5, leak: 1, knock: 2, first: 1, count: w => 3 * (8 + Math.floor(soft(w))),
               gun: { type: 'needle', range: 110, every: 2.5, dmg: 0.35, speed: 170 },
               pack: w => 6 + Math.floor(w / 10), packGap: 0.04, packSpread: 0.08 },  // Mites warp in as packs of this size, packGap s apart
    // 2x the count of the old Dropper at 1/2 HP, scrap and drill each
    dropper: { hp: 11,  armor: 0, scrap: 2.5, speed: 15, size: 7, drill: 2.5, knock: 1.5, first: 3,  count: w => 2 * (1 + Math.floor((soft(w) - 3) / 3)),
               gun: { type: 'flak', range: 100, every: 2.6, dmg: 2, speed: 115 } },
    bulwark: { hp: 140, armor: 4, scrap: 22, speed: 8.8, size: 12, leak: 40,  knock: 0.5, first: 6,  count: w => w < 12 ? 1 : 2 + Math.floor((soft(w) - 12) / 4),
               gun: { type: 'slug', range: 140, every: 3.5, dmg: 8, speed: 48, hp: 8 } },
    hive:    { hp: 90,  armor: 0, scrap: 18, speed: 14, size: 11, holdR: 160, orbitDeg: 6, launchEvery: 3, launchCount: 3, knock: 1, first: 10,
               count: w => 1 + Math.floor((soft(w) - 10) / 10),
               gun: { type: 'spore', range: 130, every: 3.5, dmg: 6, speed: 40, hp: 6 } },
    // Every wave from wave.bossFrom ends with a boss. Every 10th wave it is a super boss instead.
    boss:    { name: 'Warden', hp: 260, armor: 2, scrap: 12, speed: 11.5, size: 18, leak: 100, knock: 0.5,
               gun: { type: 'lance', range: 140, every: 3, dmg: 10, speed: 0, T: 0.12 } },  // speed 0: instant beam, lands after T s
    super:   { name: 'Dreadnought', hp: 1000, armor: 5, scrap: 120, speed: 8, size: 28, holdR: 150, orbitDeg: 4, knock: 0,
               launchEvery: 3, launchCount: 6, bombEvery: 5, bombDmg: 20,
               tierStep: 1, tierExp: 0.85,  // Dreadnought n (wave 10n) has x(1 + (n-1)^0.85) HP on top of wave scaling (wave 20 x2, wave 100 x7.5)
               gun: { type: 'torpedo', range: 120, every: 5, dmg: 30, speed: 34, hp: 30 } }  // bombs (bombDmg) also hit the shield first
  },
  // planetary shield (the blue rim). Enemy fire hits it first; at 0 hp shots hit the zone under the impact and can knock nearby mounts offline.
  // max = base + perLevel * (mortar + station + railgun levels) + perWave * (wave - 1); regen: share of max per s, after regenDelay s with no hits
  // (downDelay after a break); full between waves. r: shell radius where shots are absorbed.
  shield: { base: 60, perLevel: 4, perWave: 0.5, regen: 0.05, regenDelay: 2.5, downDelay: 4, r: 61,
            dmgAt: w => 1 + 0.05 * (soft(w) - 1),   // enemy shot damage to the shield: x(1 + 0.05(w-1)) to wave 30, then half that slope
            zoneMult: 1.2,                            // shield down: a zone takes gun.dmg x zoneMult (wave-1 value, no wave growth, like a leak)
            mountR: 10, down: [1, 2], hitFlash: 0.3, noKnock: ['needle'],   // shield down: mounts within mountR pt of an impact go offline this many s (needles only flash)
            ram: { mite: 1.5, any: 1 } },   // a rammer hitting the shield costs it leak x this (x dmgAt); Droppers and bosses go through
  // squads and fronts: a wave arrives as organized squads from several directions at once. Squads warp in and mass
  // in a staging band just past every gun's reach, then go in together on an assault order. On the way in Mites fly
  // in formation; at skirmish range they break off, hold and trade fire for a few seconds, then dive.
  battle: {
    stageR: [204, 214], stageDrift: 3,                   // staging band (pt from center) and sideways drift (pt/s)
    pulseEvery: 5, pulseFirst: 2.5, minStage: 1.5, maxStage: 9,   // assault orders every pulseEvery s; a squad waits minStage..maxStage s
    fronts: w => Math.min(6, 2 + Math.floor(w / 4)), frontJitter: 0.22,  // directions a wave comes from, evenly spread
    miteMult: 2, miteScrapMult: 0.5,                     // twice the Mites at half the scrap each
    wing: w => Math.min(16, 6 + Math.floor(w / 4)),      // Mites per wing
    spacing: 7,                                          // pt between formation slots
    strike: { droppers: 2, mites: 4 },                   // a strike group: Droppers line abreast, Mites on the flanks
    escort: { bulwark: w => 3 + Math.floor(w / 8), hive: w => 3 + Math.floor(w / 10),   // ring escorts (bulwark/hive from the Mite pool)
              boss: w => 3 + Math.floor(w / 6), super: w => 6 + Math.floor(w / 5) },    // boss escorts are extra
    breakR: 178, heavyBreakR: 140,                       // wings break at breakR; escorts leave a rammer at heavyBreakR
    skirm: { r: [146, 166], time: [3, 6], speed: 0.75 }, // Mites hold in this band, strafing, for time s, then dive
    hiveSkirm: [1.5, 3]
  },
  weapons: {
    // ranges are measured from each gun's own emplacement on the rim; a gun only sees its side of the planet (above its horizon)
    // fire rates start low at level 0 and reach full by level rateFullAt (on top of the normal damage growth)
    mortar:  { dmg: 10, rate: 1.2, rate0: 0.4, rateCurve: 2, rateFullAt: 12, rateGrowth: 0.02, blast: 22, range: 140, rangeAt15: 160, flight: 0.6, costBase: 8, cost0: 2, second: 15 },   // second: the second Mortar's price (sim.js buySecond)
    // drones only engage bots within patrol pt of their station that the station can see (not behind the planet)
    station: { dmg: 10, rate: 2, drones: 2, droneAt: [5, 14], dronePerLevels: 25, respawn: 4, droneSpeed: 48, lap: 30, patrol: 85, cannonRange: 90, costBase: 10 },
    railgun: { dmg: 100, every: 3, every0: 4.5, rateFullAt: 12, range: 200, charge: 0.6, width: 8, nearBias: 3, landedBias: 8, unguardedBias: 3, costBase: 12 }
  },
  // gun emplacements on the planet: a new one is built at each listed weapon level; all of them spread evenly around the planet
  mounts: { mortar: [0, 10, 20, 30, 50, 80], railgun: [0, 10, 20, 30, 50, 80] },   // another gun at levels 10, 20, 30, 50, 80 (owner: hit 10 upgrades, get another one). Six of every type: the full build interlocks evenly (sim.js layoutMounts)
  // weapons 4-7 (weapons2.js). Each opens at tree.weaponUnlocks[unlock] lifetime SP, then is bought and levelled in the run;
  // level 0 = not built (the first purchase builds its first emplacement). Damage scales like the first three (level x prestige).
  // standIn: true brings back the old flat damage bonus (weaponsBonus) and keeps these locked (for A/B balance measurement).
  // pref: default target preference (closest | furthest | largest). ranges are from each emplacement, above its horizon.
  weapons2: {
    standIn: false,
    // Balance (2026-12-23, tools/balance/pacing.js --ban <gun>): each gun must carry a casual first run further than spending the same
    // scrap on the others. Before, all of them together did under 4% of a run's damage. Flak clears Mites and rounds, Tesla and
    // Missiles ignore armor (Tesla at the rim, Missiles on anything bigger than a Mite), the Lance burns heavies.
    // Flak Battery: fast 3-shell airbursts at mid range; picks the target with the most Mites packed around it. Can burst enemy rounds.
    flak:    { unlock: 0, name: 'Flak', title: 'Flak Battery', job: 'Fast airbursts that shred Mite packs at mid range', pref: 'closest', dmg: 20, burst: 3, blast: 13, rate: 1, rate0: 0.65, rateFullAt: 10, rateGrowth: 0.006,
               range: 125, shellSpeed: 300, scatter: 5, clusterR: 16, clusterBonus: 14, hitsShots: true, costBase: 14 },
    // Tesla Coil: short range; an arc hits the target, then jumps to the nearest bots (chainR pt apart), losing falloff per jump.
    // Arcs reach landed Droppers. jumps grow by 1 every jumpsPer levels up to jumpsMax.
    tesla:   { unlock: 1, name: 'Tesla', title: 'Tesla Coil', job: 'Short-range arcs that jump through swarms at the rim', pref: 'closest', dmg: 55, rate: 0.9, rate0: 0.6, rateFullAt: 10, rateGrowth: 0.006, pierce: true,
               range: 80, jumps: 3, jumpsPer: 25, jumpsMax: 10, chainR: 30, falloff: 0.85, costBase: 16 },
    // Missile Pod: slow salvos of homing missiles at far targets (out to the arena edge); each explodes in a small blast.
    missile: { unlock: 2, name: 'Missile', title: 'Missile Pod', job: 'Slow salvos of homing missiles that hunt far targets', pref: 'furthest', dmg: 230, salvo: 2, salvoPer: 50, salvoMax: 6, every: 6, every0: 8, rateFullAt: 12, pierce: true,
               blast: 6, range: 260, v0: 45, vmax: 150, accel: 170, turn: 5, life: 4.5, costBase: 18 },
    // Beam Lance: a continuous beam out to range that turns at most turn rad/s, so it sweeps across the lane between targets
    // and burns everything along it (ignores armor). dps is shared by the emplacements that have a target.
    lance:   { unlock: 3, name: 'Lance', title: 'Beam Lance', job: 'A steady beam that sweeps a lane and burns through armor', pref: 'largest', dps: 40, range: 175, width: 5, turn: 0.8, tick: 0.2, costBase: 20 }
  },
  gunBonus: 0.08,   // each extra gun of a weapon: +8% to its total fire rate (keeps the first run near wave 25, as before) (sim.js gunBonus, weapons2.js)
  mounts2: { flak: [1, 10, 25, 50, 100, 200], tesla: [1, 10, 25, 50, 100, 200], missile: [1, 10, 25, 50, 100, 200], lance: [1, 10, 25, 50, 100, 200] },   // six of each, like the first two
  power: { perLevel: 0.1, doubleEvery: 25, costGrowth: 1.12, costEarly: { until: 10, f0: 0.5 } },   // costEarly: start small (sim.js costEarly)
  // late: past wave `from` each run pays x(1 + (W - from) / per), so runs keep getting richer after the last unlock
  prestige: { minWave: 11, exp: 1.3, div: 4, overrunShare: 0.6, late: { from: 50, per: 50 } },
  tree: {
    tierCost: t => 5 * Math.pow(2, t - 1),          // t = 1..8
    masteryCost: n => Math.round(150 * Math.pow(1.2, n - 1)),   // was 1000 x 1.25^(n-1); old saves get the difference back (ui.js MIGRATE[2])
    masteryDmg: 0.25,                                            // per level, that branch's weapon (was 0.1)
    // node values (sim.js fx(id, key, default)): a missing entry keeps the pre-rebalance value. See TREE_BALANCE.md.
    fx: {
      twin:       { dmg: 0.8 },                        // two shells at 80% each (was 100%): Twin was the only pick at its fork
      shock:      { shove: 10 },                       // knockback 12 -> 10 pt: less stalling at the arena edge (REVIEW #3)
      longbarrel: { reach: 50, flight: 0.7, dmg: 1.25 },          // was reach +40, same flight time
      incend:     { t: 3, dps: 0.45, ground: true },   // was 2 s, 30% of the shell, not on landed Droppers
      ground:     { pierce: true },                    // shells ignore armor (was: landed Droppers only)
      siege:      { every: 5 },                        // was every 6th shell
      nova:       { every: 14 },                       // was 20 s
      fourth:     { n: 4, pd: 70 },                    // point defense reach 45 -> 70 pt
      lancer:     { dmg: 1.6, pierce: true },          // was same damage as bullets, stopped by armor
      hangar:     { respawn: 1.5, per: 12, pd: 110 },  // was respawn 2 s, +1 drone per 25 Station levels; now also point defense from 110 pt (the Station's job)
      squadron:   { n: 8 },                            // was 6
      gunship:    { n: 2, dmg: 6 },                    // was one drone at 4x
      cannon:     { every: 0.5, dmg: 6, range: 130 },  // was every 1 s, 5x, range 90
      escort:     { dmg: 3, tough: true },             // was 2x, drones still died to Mite rams
      lastrun:    { r: 34, dmg: 12 },                  // was 20 pt, 5x
      mother:     { n: 14 },                           // was 10
      ion:        { r: 150, slow: 0.55 },              // was inside 90 pt, 30% slow
      overcharge: { charge: 0.9, cd: 1, dmg: 3 },      // was 1.5 s charge, x1.2 cooldown, 3x
      shred:      { armor: 0, t: 6 },                  // was half armor for 5 s
      wide:       { w: 26, dmg: 1.3 },                 // was 20 pt, same damage
      sunlance:   { every: 15 },                       // was 30 s
      orbital:    { every: 2, dmg: 3, r: 30 }          // was every 4 s, 2x, 24 pt
    },
    weaponUnlocks: [150, 400, 900, 1800],
    branches: {
      mortar: [
        [{ id: 'heavy', name: 'Heavy Shells', desc: 'Bigger shells, +35% blast' }],
        [{ id: 'twin', name: 'Twin Tubes', desc: '2 shells per volley, 80% damage each' }, { id: 'longbarrel', name: 'Long Barrel', desc: 'Longer range, +25% damage, faster shells' }],
        [{ id: 'shock', name: 'Shockwave', desc: 'Blasts shove enemies back' }],
        [{ id: 'cluster', name: 'Cluster', desc: 'Shells split into 4 bomblets' }, { id: 'incend', name: 'Incendiary', desc: 'Leaves a 3 s fire' }],
        [{ id: 'ground', name: 'Bunker Buster', desc: 'Shells ignore armor and hit landed Droppers' }],
        [{ id: 'triple', name: 'Triple Tubes', desc: '3 shells per volley' }, { id: 'siege', name: 'Siege Shell', desc: 'Every 5th shell: 3× blast' }],
        [{ id: 'chain', name: 'Chain Detonation', desc: 'Kills explode for 30%' }],
        [{ id: 'second', name: 'Second Mortar', desc: 'Mortars fire in pairs' }, { id: 'nova', name: 'Nova Shell', desc: 'Every 14 s: a huge blast' }]
      ],
      station: [
        [{ id: 'fourth', name: 'Fourth Drone', desc: '2 more drones. They shoot down enemy fire' }],
        [{ id: 'lancer', name: 'Lancer Drones', desc: 'Beams: +60% damage, ignore armor' }, { id: 'intercept', name: 'Interceptors', desc: '60% faster. Ram Mites and survive' }],
        [{ id: 'hangar', name: 'Fast Hangar', desc: 'Drones return in 1.5 s and guard wider' }],
        [{ id: 'squadron', name: 'Squadron', desc: '8 base drones' }, { id: 'gunship', name: 'Heavy Drones', desc: '2 drones hit 6× harder' }],
        [{ id: 'cannon', name: 'Station Cannon', desc: 'The station gets its own gun' }],
        [{ id: 'twinst', name: 'Twin Stations', desc: 'A second station' }, { id: 'escort', name: 'Escort Wings', desc: '3× drone damage. Mites can\u2019t down them' }],
        [{ id: 'lastrun', name: 'Last Run', desc: 'Drones explode when lost' }],
        [{ id: 'mother', name: 'Mothership', desc: '14 base drones' }, { id: 'ion', name: 'Ion Net', desc: 'Nearby enemies fly 45% slower' }]
      ],
      railgun: [
        [{ id: 'pierce', name: 'Pierce', desc: 'Beam hits 3 enemies' }],
        [{ id: 'twinrail', name: 'Twin Rails', desc: 'A second shot at the next strongest' }, { id: 'overcharge', name: 'Overcharge', desc: '3× damage, slower charge' }],
        [{ id: 'shred', name: 'Shred', desc: 'Hits strip all armor for 6 s' }],
        [{ id: 'arc', name: 'Arc Rail', desc: 'Lightning jumps to 3 enemies' }, { id: 'wide', name: 'Wide Lance', desc: '3× wider beam, +30% damage' }],
        [{ id: 'killshot', name: 'Kill Shot', desc: 'Kills refund half the reload' }],
        [{ id: 'triplerail', name: 'Triple Rails', desc: '3 shots per volley' }, { id: 'sunlance', name: 'Sunlance', desc: 'Every 15 s: a full-circle beam' }],
        [{ id: 'marked', name: 'Marked', desc: 'Targets take +25% from all guns' }],
        [{ id: 'orbital', name: 'Orbital Lance', desc: 'A satellite strike every 2 s' }, { id: 'antimatter', name: 'Antimatter Slug', desc: 'Beam ends in a big explosion' }]
      ]
    }
  },
  // ---- long-term (workstream C, longterm.js + ui_long.js) ----
  // permanent upgrades bought with SP between runs (the Depot on the skill-tree screen). None adds damage. levels[i] is the value at
  // level i+1, cost[i] the SP price of level i+1. supply: scrap at the start of every run (on top of a warp's); deploy: seconds of
  // break between waves (6 without); readout: the next wave's makeup shown in the break; overdrive: extra game speed on the speed
  // button; briefing: one more perk to choose from (shown only once perks.js reads s.perkChoices and D.perks.runChoices is true)
  perm: {
    supply:    { name: 'Supply Cache', desc: 'Start every run with scrap in hand', levels: [30, 80, 200, 500, 1200], cost: [3, 8, 20, 45, 100], fmt: 'Start with {v} scrap' },
    deploy:    { name: 'Quick Deploy', desc: 'Shorter breaks in the opening waves', levels: [5, 4], until: 25, cost: [12, 35], fmt: '{v} s breaks up to wave 25' },  // early waves only, so the long-term pace stays put
    readout:   { name: 'Tactical Readout', desc: 'See what the next wave brings during the break', levels: [1], cost: [4], fmt: 'Next wave shown in the break' },
    overdrive: { name: 'Overdrive', desc: 'A 3x setting on the speed button', levels: [3], cost: [40], fmt: '{v}× speed unlocked' },
    briefing:  { name: 'Wider Briefing', desc: 'One more perk to choose from', levels: [1], cost: [25], needs: 'perks', fmt: '+{v} perk choice' }
  },
  // achievements: checked from sim events and run results (longterm.js). sp is paid when the run ends (never into the run that earned
  // it); title: a cosmetic title to show on the skill-tree screen. when: wave (clear wave n), dn / kills (lifetime totals),
  // perfectRun (perfect waves in a row in one run), fullAt (clear wave n with every zone full), shieldRun (waves in a row without a
  // shield break), lastZone (clear a wave with one zone standing), prestige (prestige by choice), runs, tier8, tree (all 24 tiers),
  // mastery, perm (permanent upgrade levels), allBuilt (all 7 weapons in one run), level (one weapon level), drones, warp
  // late ones pay about what a run does by the time they are earned (a tier costs 80-640 SP there), so they stay worth chasing
  achievements: [
    { id: 'w10', name: 'Holding the Line', desc: 'Clear wave 10', sp: 1, when: { wave: 10 } },
    { id: 'w25', name: 'Veteran', desc: 'Clear wave 25', sp: 2, when: { wave: 25 } },
    { id: 'w50', name: 'Siege Breaker', desc: 'Clear wave 50', sp: 3, when: { wave: 50 } },
    { id: 'w75', name: 'Fortress World', desc: 'Clear wave 75', sp: 10, when: { wave: 75 } },
    { id: 'w100', name: 'Centurion', desc: 'Clear wave 100', sp: 25, title: 'Centurion', when: { wave: 100 } },
    { id: 'w150', name: 'Unbroken', desc: 'Clear wave 150', sp: 80, title: 'Unbroken', when: { wave: 150 } },
    { id: 'dn1', name: 'First Dreadnought', desc: 'Destroy a Dreadnought', sp: 1, when: { dn: 1 } },
    { id: 'dn10', name: 'Dreadnought Breaker', desc: 'Destroy 10 Dreadnoughts', sp: 5, when: { dn: 10 } },
    { id: 'dn50', name: 'Fleet Killer', desc: 'Destroy 50 Dreadnoughts', sp: 25, title: 'Fleet Killer', when: { dn: 50 } },
    { id: 'k10k', name: 'Ten Thousand', desc: 'Destroy 10,000 enemies', sp: 2, when: { kills: 10000 } },
    { id: 'k100k', name: 'Hundred Thousand', desc: 'Destroy 100,000 enemies', sp: 8, when: { kills: 100000 } },
    { id: 'perf10', name: 'Spotless', desc: '10 perfect waves in a row', sp: 2, when: { perfectRun: 10 } },
    { id: 'full20', name: 'Untouched', desc: 'Clear wave 20 with full planet health', sp: 2, when: { fullAt: 20 } },
    { id: 'shield25', name: 'Iron Dome', desc: '25 waves in a row, shield never down', sp: 2, when: { shieldRun: 25 } },
    { id: 'last', name: 'By a Thread', desc: 'Clear a wave with one zone left', sp: 2, title: 'Last Stand', when: { lastZone: true } },
    { id: 'pres', name: 'Strategic Withdrawal', desc: 'Prestige before you fall', sp: 1, when: { prestige: true } },
    { id: 'runs10', name: 'Old Hand', desc: 'Finish 10 runs', sp: 2, when: { runs: 10 } },
    { id: 'cap', name: 'Capstone', desc: 'Own a tier 8 node', sp: 40, when: { tier8: true } },
    { id: 'tree', name: 'Full Arsenal', desc: 'Finish all three gun trees', sp: 150, title: 'Grand Admiral', when: { tree: true } },
    { id: 'mast', name: 'Master Gunner', desc: 'Buy a Mastery level', sp: 20, when: { mastery: 1 } },
    { id: 'perm', name: 'Quartermaster', desc: 'Buy a Depot upgrade', sp: 1, when: { perm: 1 } },
    { id: 'seven', name: 'Seven Guns', desc: 'Build all seven guns in one run', sp: 5, when: { allBuilt: true } },
    { id: 'lv100', name: 'Overclocked', desc: 'Get a gun to level 100', sp: 5, when: { level: 100 } },
    { id: 'drones12', name: 'Drone Swarm', desc: '12 drones in the air', sp: 2, when: { drones: 12 } },
    { id: 'warp', name: 'Warp Jump', desc: 'Use a Warp Start', sp: 1, when: { warp: true } }
  ],
  // warp start (#1): a run may begin at share x best wave (only offered from minStart). Scrap there is modelled as every bot of the
  // skipped waves killed plus perfect clear bonuses, x scrapShare, spent cheapest-first. SP counts only waves fought after the warp.
  warp: { share: 0.5, minStart: 5, scrapShare: 0.83 },  // 0.83: what the real sim earns by wave 30-60 (measured 0.83-0.84 of the full-kill model)
  // idle (#7), the owner's rule: away (tab hidden or app backgrounded) the wave in progress plays out with no buying, then play stops.
  // maxSim: most sim seconds resolved on return (a wave still going after that carries on live); dt: step used for it; welcomeAfter: seconds away before the welcome-back card
  // away pay (owner, 2026-12-23: "Yes, scrap with a cap"): scrap for time away, from welcomeAfter s on. payCap s away (8 h) pays `payWaves`
  // full wave's scrap at the run's current wave, less time pays its share; no waves won, no SP. With no run standing the time is kept
  // (meta.away) and paid into the next run.
  idle: { maxSim: 900, dt: 1 / 30, minAway: 2, welcomeAfter: 900, payCap: 8 * 3600, payWaves: 1,
          awayRate: 0.5, awayWavesPerHour: 4 },   // away pay = this share of the run's live scrap per second, per second away (to payCap), capped at
          // what the next (awayWavesPerHour x hours) waves pay. THE knobs for away pay (coordinator's pick 2026-12-25; uncapped, 3 h bought 30x a run's scrap)
  // ---- enemies and defense (#8, #12): enemies2.js. on = master switch; each feature has its own switch (A/B measurement) ----
  // The new types join D.bots at sim init.
  enemies2: {
    on: true, types: true, elites: true, mods: true, phases: true, defense: true, knock: true,
    bots: {
      // Gunship (wave 30): comes in with its gunline, then HOLDS at range (holdR pt from center), strafing sideways and shelling the
      // guns it can see. It never rams, so it has to be hunted down. strafe: sideways pt/s, flip: s between direction changes.
      gunship:  { name: 'Gunship', hp: 110, armor: 2, scrap: 24, speed: 13, size: 13, knock: 0.6, first: 17, holdR: [146, 162], strafe: 7, flip: [3, 6], swap: { dropper: 6 },
                  count: w => w < 17 ? 0 : Math.max(1, 1 + Math.floor((soft(w) - 17) / 8)),
                  gun: { type: 'bolt', range: 120, every: 3, dmg: 4, speed: 95, hp: 4 } },
      // Aegis (wave 50): an armored rammer whose field covers the bots around it: within coverR pt they take `cover` less damage
      // (not the Aegis itself, and a mortar still one-shots a Mite under it)
      aegis:    { name: 'Aegis', hp: 220, armor: 6, scrap: 30, speed: 8.5, size: 13, leak: 30, knock: 0.3, first: 31, coverR: 30, cover: 0.4, swap: { bulwark: 1 },
                  count: w => w < 31 ? 0 : Math.max(1, 1 + Math.floor((soft(w) - 31) / 12)) },
      // Jammer (wave 75): holds at range; every jamEvery s it locks onto the nearest gun it can see (jamRange from that gun) and after
      // jamCharge s an EMP knocks that gun offline for jamDown s, through the shield, and drains jamShield (x wave growth) from the shield.
      jammer:   { name: 'Jammer', hp: 130, armor: 1, scrap: 22, speed: 15, size: 10, knock: 1, first: 38, holdR: [158, 172], strafe: 10, flip: [3, 5], swap: { dropper: 4 },
                  jamEvery: 7, jamCharge: 1.4, jamRange: 125, jamDown: [3, 4.5], jamShield: 5,
                  count: w => w < 38 ? 0 : Math.max(1, 1 + Math.floor((soft(w) - 38) / 8)) },
      // Splitter (wave 100): a heavy rammer; destroyed, it bursts into `split` Splinters with splitHp of its max HP each (rams do not split)
      splitter: { name: 'Splitter', hp: 480, armor: 6, scrap: 36, speed: 9, size: 18, leak: 50, knock: 0.3, first: 44, split: 3, splitHp: 0.15, swap: { bulwark: 2 },
                  count: w => w < 44 ? 0 : Math.max(1, 1 + Math.floor((soft(w) - 44) / 8)) },
      splinter: { name: 'Splinter', hp: 60, armor: 0, scrap: 3, speed: 24, size: 7, leak: 10, knock: 1.5, first: 999, count: () => 0 }
    },
    // switches above; settings below. elites: from wave `from` any regular non-Mite enemy may spawn elite (chance + perWave per wave past from, at most max):
    // hp and armor x, scrap x on the kill, a little bigger, its gun fires rof x faster. Marked with a gold halo.
    swapKeep: 0.35,
    elite: { from: 24, chance: 0.04, perWave: 0.0015, max: 0.08, hp: 2.2, armor: 1.5, scrap: 3.5, size: 1.15, rof: 1.3 },
    // wave modifiers: from wave `from`, a wave (not a Dreadnought wave) gets one at random with this chance; shown at wave start.
    // hp/speed x every enemy, armorX x the armor of armored enemies, mites x the Mite count, rof x enemy fire rate,
    // elite x the elite chance, scrap x every kill in that wave. The chance grows from 0 at wave from-1 to full over ramp waves.
    mod: { from: 15, chance: 0.3, ramp: 15, list: [
      { id: 'armored', name: 'Armored', desc: 'everything but Mites is tougher', hp: 1.2, armorX: 1.5, scrap: 1.3 },
      { id: 'swift', name: 'Swift', desc: 'everything flies 20% faster', speed: 1.2, scrap: 1.2 },
      { id: 'swarm', name: 'Swarm', desc: '40% more Mites', mites: 1.4 },
      { id: 'barrage', name: 'Barrage', desc: 'enemies fire 50% faster', rof: 1.5, scrap: 1.2 },
      { id: 'vanguard', name: 'Vanguard', desc: '3× the elites', elite: 3, minWave: 20, scrap: 1.1 } ] },
    // boss phases at HP share `at`: speed x, rof x (gun fire rate), mites (a pack called in once), bomb / launch x (Dreadnought bomb and
    // launch rate), salvo (bombs dropped at once across neighbouring zones)
    phase: {
      from: { boss: 8, super: 30 },   // first wave whose Warden / Dreadnought has phases
      boss:  [{ at: 0.5, name: 'firing faster', rof: 1.4 }, { at: 0.25, name: 'calling Mites', mites: 3 }],
      super: [{ at: 0.6, name: 'launching more Mites', launch: 1.3 }, { at: 0.3, name: 'heavy bombing', salvo: 2 }] },
    // Defense (#12), bought with scrap in the run from wave `from`: level L adds shield x L^curve of the shield's max, and at every wave clear each
    // zone still standing is repaired by repair x level HP. No top level. cost = costBase x costGrowth^level
    def: { from: 2, costBase: 5, costGrowth: 1.4, shield: 0.25, curve: 0.4, repair: 3 },   // no level cap (owner, 2026-12-15); the price curve is the limit. Round 4 (2026-12-26): was x1.6 a level, repair 2: priced out by wave 20, just as Wardens start to hurt
    // shield down: heavy rounds knock the guns they hit offline for `down` s (other rounds keep D.shield.down)
    knockout: { heavy: ['slug', 'torpedo', 'bomb', 'bolt'], down: [2, 3.2] }
  },
  // ---- in-run decisions (#3): strike.js, perks.js, ui_inrun.js. on: false turns a feature off entirely (A/B measurement) ----
  // EMP (strike.js; the key keeps its old name for saves): tap EMP and a pulse leaves the planet's shield and races out to reach pt
  // in T s. Every enemy it passes takes dmg x the wave's HP growth (hpm; landed Droppers x landedMult, size 10+ heavies x heavyMult),
  // is pushed out shove pt and frozen for stun s (bosses stunBoss s). Enemy rounds it passes are shot down. One charge, back every cd s; cd0: wait at the
  // start of a run. reach stops short of the staging band (stageR 204+), so it pays to wait until they close in.
  strike: { on: true, dmg: 10, landedMult: 4, heavyMult: 8, reach: 186, T: 0.62, stun: 3, stunBoss: 2, shove: 14, cd: 45, cd0: 12 },
  // focus fire: tap an enemy to mark it; every gun that can reach it prefers it while it lives
  focus: { on: true },
  // botInfo: the "what it does" line of the enemy card (types without a line show none)
  botInfo: { mite: 'Swarms, then rams.', dropper: 'Lands and drills. Drones dig it out.',
    bulwark: 'Armored. Rams for 40.', hive: 'Hangs back, launches Mites.', boss: 'Beams from range, then rams for 100.',
    super: 'Bombs the planet, launches Mites.', gunship: 'Hangs back, shells your guns.', aegis: 'Shields ships near it.',
    jammer: 'Knocks guns offline.', splitter: 'Bursts into Splinters.', splinter: 'A Splitter fragment. Rams.' },
  // perks: every `every` waves cleared, pick 1 of `choices` for the rest of the run (no pause, no auto-pick). A perk can come back in a
  // later offer up to max stacks; stacks add. need: only offered when strike / focus is on, or weapons 4-7 are unlocked (w2).
  // Effect keys (per stack): dmg { source: +share }, rate { mortar | railgun: +share }, drones (+n), respawn (share sooner), droneRate,
  // shieldMax, shieldRegen, repair (HP per living zone per wave cleared), scrap (kill scrap), strikeCd (share off), strikeDmg, empStun (EMP stun share longer),
  // charges (+n), reboot (knocked-out guns recover x(1 + n) as fast), slow (enemy speed share off), big (Bulwark/Hive/boss damage taken), paint (focused target)
  perks: { on: true, every: 5, choices: 3, runChoices: true, list: [
    { id: 'he', name: 'HE Shells', desc: 'Mortar damage +30%', max: 3, dmg: { mortar: 0.3, chain: 0.3, burn: 0.3 } },
    { id: 'loader', name: 'Autoloader', desc: 'Mortar fires 15% faster', max: 3, rate: { mortar: 0.15 } },
    { id: 'slugs', name: 'Tungsten Slugs', desc: 'Railgun damage +35%', max: 3, dmg: { railgun: 0.35 } },
    { id: 'caps', name: 'Capacitor Bank', desc: 'Railgun recharges 20% faster', max: 3, rate: { railgun: 0.2 } },
    { id: 'ammo', name: 'Drone Ammo', desc: 'Drone damage +40%', max: 3, dmg: { station: 0.4 } },
    { id: 'wing', name: 'Wingmen', desc: '+2 drones', max: 3, drones: 2 },
    { id: 'hangar', name: 'Hot Hangar', desc: 'Drones return 35% sooner, fire 25% faster', max: 2, respawn: 0.35, droneRate: 0.25 },
    { id: 'shcap', name: 'Shield Capacitors', desc: 'Shield strength +25%', max: 3, shieldMax: 0.25 },
    { id: 'regen', name: 'Shield Regenerator', desc: 'Shield recharges 60% faster', max: 3, shieldRegen: 0.6 },
    { id: 'repair', name: 'Field Repair', desc: 'Up to +40 planet health per wave', max: 3, repair: 5 },
    { id: 'salvage', name: 'Salvage Crews', desc: '+15% scrap', max: 3, scrap: 0.15 },
    { id: 'uplink', name: 'Quick Charge', desc: 'EMP recharges 25% faster', max: 2, strikeCd: 0.25, need: 'strike' },
    { id: 'payload', name: 'Big Pulse', desc: 'EMP damage +50%, stun +30%', max: 3, strikeDmg: 0.5, empStun: 0.3, need: 'strike' },
    { id: 'twin', name: 'Twin Pulse', desc: 'EMP holds a second charge', max: 1, charges: 1, need: 'strike' },
    { id: 'reboot', name: 'Rapid Reboot', desc: 'Knocked-out guns return twice as fast', max: 1, reboot: 1 },
    { id: 'drag', name: 'Ion Drag', desc: 'Enemies fly 8% slower', max: 2, slow: 0.08 },
    { id: 'slayer', name: 'Giant Slayer', desc: '+30% damage to big ships and bosses', max: 3, big: 0.3 },
    { id: 'battery', name: 'Secondary Batteries', desc: '+30% damage: Flak, Tesla, Missile, Lance', max: 3, dmg: { flak: 0.3, tesla: 0.3, missile: 0.3, lance: 0.3 }, need: 'w2' },
    { id: 'painter', name: 'Target Painter', desc: 'Focused enemy takes +50% damage', max: 2, paint: 0.5, need: 'focus' }
  ] },
  // ---- Command Core (command.js, ui_armory.js, ui_tutorial.js): the planet's command level, kept in meta.cmd across runs ----
  // It gates what exists. A level is earned by REACHING its wave (`wave`: the furthest wave reached in any run counts; owner, 2026-12-15: unlock on reaching a wave, not on beating it), so the goal is
  // always the next wave to beat and it never competes with scrap. Each level `adds` one or two things (weapons, systems, enemy
  // types in `foes`). Weapon levels have no cap (owner, 2026-12-15: "why is there a cap on upgrades??"). mounts: most emplacements a weapon may have. fronts: most directions a wave comes from, each aimed at one of the
  // planet's guns (no entry = the battle's own rule). on: false switches the whole thing off (everything unlocked, the old game).
  // Levels 12-15 (weapons 4-7) also need lifetime SP (`sp`): the same 150 / 400 / 900 / 1,800 SP the old weapon slots asked
  // for, so the long-term pace does not speed up (waves come far faster than SP once the tree is bought).
  // Station and Railgun are built once (their first purchase); every later run starts with them built (meta.cmd.built).
  // early: spawn window (s) of waves 1-3 for a commander below Command Core earlyBelow (shorter, quicker first wins).
  command: {
    on: true, name: 'Command Core',
    early: [16, 20, 24], earlyBelow: 5,   // the short first waves are for Command Core levels 1-4 only (a commander who hasn't reached wave 5)
    // waves 1-50 (owner, 2026-12-16: one number, the level IS the wave; plan 1-50 with no dead stretch): something new every 2-4
    // waves to 44, every weapon by 34, every enemy by 44. No SP gates (a level is a wave reached, nothing else).
    levels: [
      { lv: 1, wave: 0, adds: ['mortar'], foes: ['mite'], mounts: { mortar: 99, railgun: 99 }, fronts: 1 },   // guns come from level milestones now, not from Command levels
      // Defense the wave after the first: wave 1 shows Mites slipping past one Mortar and ramming the shield, so the answer
      // (a stronger shield) opens as soon as the player has felt the problem (Bridger 2026-12-25: teach upgrades through felt problems)
      { lv: 2, wave: 2, adds: ['defense'] },
      { lv: 3, wave: 3, adds: ['station'], foes: ['dropper'], fronts: 2 },
      // the EMP a wave before the first Warden: it is learned on a swarm, and the Warden gets a wave to itself
      { lv: 4, wave: 4, adds: ['strike'] },
      { lv: 5, wave: 5, foes: ['boss'] },
      { lv: 6, wave: 7, adds: ['railgun'], foes: ['bulwark'], fronts: 3 },
      { lv: 7, wave: 9, adds: ['pref', 'focus'], fronts: 0 },
      { lv: 8, wave: 10, adds: ['perks'], foes: ['hive', 'super'] },
      { lv: 9, wave: 11, adds: ['tree'] },
      { lv: 10, wave: 13, adds: ['flak'] },
      { lv: 11, wave: 15, adds: ['stats'] },
      { lv: 12, wave: 17, foes: ['gunship'] },
      { lv: 13, wave: 19, adds: ['tesla'] },
      { lv: 14, wave: 21, adds: ['readout'] },
      { lv: 15, wave: 22, adds: ['depot', 'awards'] },
      { lv: 16, wave: 24, foes: ['elite'] },
      { lv: 17, wave: 26, adds: ['missile'] },
      { lv: 18, wave: 28, adds: ['warp'] },
      { lv: 19, wave: 31, foes: ['aegis'] },
      { lv: 20, wave: 34, adds: ['lance'] },
      { lv: 21, wave: 38, foes: ['jammer'] },
      { lv: 22, wave: 44, foes: ['splitter'] }
    ],
    // reveal card text for each unlock (name, what it is, what to do). Short lines, the guide's voice.
    info: {
      mortar:  { name: 'Mortar', what: 'Long-range explosive artillery.', do: 'It fires on its own. Upgrade it with scrap.' },
      station: { name: 'Drone Station', what: 'Drones that hunt Droppers, even after they land.', do: 'Tap its + button below to build it.' },
      strike:  { name: 'EMP', what: 'A pulse from the planet: fries small enemies, freezes the rest.', do: 'Tap EMP when they close in.' },
      railgun: { name: 'Railgun', what: 'A long-range beam that punches through armor.', do: 'Tap its + button below to build it.' },
      pref:    { name: 'Target Orders', what: 'Each gun can shoot the closest, furthest or largest enemy first.', do: 'Tap a gun in Upgrades, then pick its target.' },
      focus:   { name: 'Focus Fire', what: 'Every gun in reach shoots the enemy you mark first.', do: 'Tap an enemy to mark it.' },
      perks:   { name: 'Perks', what: 'Every 5th wave cleared, pick 1 of 3 boosts for this run.', do: 'Pick one now. The battle keeps going.' },
      tree:    { name: 'Research', what: 'Skill points buy lasting power.', do: 'Spend them between runs.' },
      defense: { name: 'Defense', what: 'More shield, and repairs after every wave.', do: 'Tap it below to upgrade it.' },
      stats:   { name: 'Battle Stats', what: 'Damage by gun, threats and run history.', do: 'Tap the chart button to open it.' },
      readout: { name: 'Tactical Readout', what: 'The next wave shown during the break.', do: 'Watch for it after each clear.' },
      depot:   { name: 'Depot', what: 'Permanent upgrades bought with SP.', do: 'Find it under Research.' },
      awards:  { name: 'Awards', what: 'Goals that pay SP when the run ends.', do: 'See them under Research.' },
      warp:    { name: 'Warp Start', what: 'Start a run at half your best wave.', do: 'Pick it on the launch screen.' },
      flak:    { name: 'Flak Battery', what: 'Fast airbursts that shred Mite packs.', do: 'Tap its + button below to build it.' },
      tesla:   { name: 'Tesla Coil', what: 'Arcs that jump through swarms at the rim.', do: 'Tap its + button below to build it.' },
      missile: { name: 'Missile Pod', what: 'Homing salvos that hunt far targets.', do: 'Tap its + button below to build it.' },
      lance:   { name: 'Beam Lance', what: 'A sweeping beam that burns through armor.', do: 'Tap its + button below to build it.' },
      dropper: { name: 'Droppers', what: 'They land and drill the planet.', do: 'Drones dig them out.', foe: true },
      bulwark: { name: 'Bulwarks', what: 'Armored rammers that hit for 40.', do: 'The Railgun pierces armor.', foe: true },
      hive:    { name: 'Hives', what: 'Carriers that hold back and launch Mites.', do: 'EMP them or let the Railgun reach.', foe: true },
      mite:    { name: 'Mites', what: '', do: '', foe: true },
      boss:    { name: 'Warden', what: '', do: '', foe: true },
      super:   { name: 'Dreadnought', what: '', do: '', foe: true },
      gunship: { name: 'Gunships', what: '', do: '', foe: true },
      elite:   { name: 'Elites', what: '', do: '', foe: true },
      aegis:   { name: 'Aegis', what: '', do: '', foe: true },
      jammer:  { name: 'Jammers', what: '', do: '', foe: true },
      splitter: { name: 'Splitters', what: '', do: '', foe: true }
    }
  }
};
if (typeof module !== 'undefined') module.exports = D; else root.SD_DATA = D;
})(this);
