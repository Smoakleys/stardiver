# Stardiver: Planet Defense

Planet-defense idle game for phones. Plain HTML/JS, no build step: open `index.html` or the playtest link.

Playtest: https://smoakleys.github.io/stardiver/ (GitHub Pages, served from `main`).

The earlier base-building Stardiver is kept on the `legacy/base-builder` branch.

## Playtester

Before publishing a change, run `node tools/playtest/playtest.js` and read `playtest-report/report.md`. It plays the game on a phone-sized screen as four kinds of player and reports forced or stuck prompts, cinematics that cut in or get skipped by accident, dead taps, layout faults and errors, with screenshots. See [tools/playtest/README.md](tools/playtest/README.md).
