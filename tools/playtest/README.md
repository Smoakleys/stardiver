# Playtester

An automated playtester for Stardiver. It plays the real game on an iPhone-sized screen from a fresh save, with real taps,
as four kinds of player at once, and writes a report (with screenshots) of the flow problems a player would hit.

Run it before every publish:

```sh
node tools/playtest/playtest.js                 # this checkout, all four players, to wave 11 (about 10 minutes)
node tools/playtest/playtest.js --waves 4       # quick pass: the opening tutorial only (about 2 minutes)
node tools/playtest/playtest.js --url https://smoakleys.github.io/stardiver/   # the live link
```

After any change to a popup, card, panel, tutorial step or the HUD, also run the motion check (10 seconds, frame by frame,
finds anything that jumps, pops in or vanishes): `node tools/motion/motion.js`.

Then read `playtest-report/report.md`. Every finding has a plain-language title, what happened, which players hit it,
the wave, and a screenshot from the moment it was caught. `playtest-report/<player>-timeline.txt` lists every prompt,
tap and cinematic in order, for working out the why. The command exits with code 1 if anything major was found
(`--no-fail` turns that off). The report folder is not committed.

Needs Playwright. Cloud sessions have it; on a fresh machine: `npm i -D playwright && npx playwright install chromium`.

`node tools/playtest/chaos.js` (about a minute) is the rough-handling check: random taps mixed with leaving the app, reloads,
turning the phone and losing. It reports script errors, a frozen battle and dead screens. Run it after touching saves, screens or input.

## The players

| Player | Plays like |
|---|---|
| follower | reads each prompt, then does what it says |
| ignorer | ignores each prompt for ~10 s (taps the battlefield, an enemy, opens and closes Upgrades), then gives in |
| skipper | taps "Skip tutorial" the moment it can, then just plays |
| masher | does what prompts say, but taps enemies twice a second the whole time |

All of them react to a cinematic like a person: a reaction time, then reading, then a tap. Between prompts an autopilot
spends scrap with the game's own buy function so runs survive to the later unlocks; buying itself is not what is tested.

## What it catches

The model is Bridger's report of Dec 15: the "Got a big one?" tutorial card forced a targeting choice with no way to put
it off, stayed up while they tapped elsewhere, and a new-enemy intro cut in at the same time so they missed it.

| Finding | Meaning |
|---|---|
| forced | a prompt during live play that can only be cleared by doing what it says: no Later/close, a tap elsewhere doesn't move it on ("Skip tutorial" doesn't count: it throws the whole tutorial away) |
| sticky | a prompt that stays up while the player is clearly busy elsewhere |
| interrupt | a cinematic (new enemy or defense) takes the screen while a prompt is waiting on the player, and the prompt comes back after |
| missed-intro | a cinematic closed almost as soon as it could be, by a tap meant for something else |
| competing | two things asking for attention at the same time |
| eaten-tap / dead-tap | a tap on a control that the game swallowed / that did nothing visible |
| cutoff, clipped, covers, offscreen-target, overlap, small | phone-size layout faults: off the screen, text cut, a card on top of what it points at, popups on top of each other, tap targets under 30 px |
| frozen | game time stopped with nothing on screen saying why |
| stuck | the player did exactly what a prompt asked, nine times, and it never moved on |
| error | a script error |

Major means a player would notice and be annoyed or miss something; minor is polish; info is worth a look.

## How it works, and how to extend it

- `observer.js` is injected into the page before the game loads. It records what is on screen (every popup, card,
  panel, toast, and the canvas-drawn cinematics), every tap and whether it did anything, and layout faults. It judges
  nothing. **A new kind of popup goes in its `SURFACES` list** (one line: selector, kind, name). Anything big, on top
  and wordy that is not listed still shows up as an "unlisted overlay" finding, so new UI is never invisible to it.
- `rules.js` turns those events into findings. A new kind of problem is a new rule there.
- `personas.js` holds the players. A new way of playing is a new entry in `PERSONAS`.
- `playtest.js` runs them in parallel browsers and writes the report.

Options: `--players follower,masher`, `--waves N`, `--minutes M` (time budget per player, default 9), `--speed 1|2`
(game speed, default 2), `--device "iPhone SE"` (any Playwright device name), `--parallel N` (default 2), `--out DIR`.
