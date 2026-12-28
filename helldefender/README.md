# Helldefender

A 3D wall-defense game for phones. Pull back the slingshot on top of the wall to lob shots at the demon horde. Earn gold, evolve the launcher (Slingshot → Firepot → Bombard → Mortar → Rocket Pod → Hellcannon → Hellbomb), add turrets and call in Strikes.

Plain ES modules, no build step. three.js 0.187.0 (plus BufferGeometryUtils) is vendored as one file, `lib/three.js`, so the game needs no CDN.

- `js/data.js` – every balance number (launchers, enemies, waves, upgrade costs)
- `js/main.js` – loop, input (pull to aim), shots, turrets, waves, shop actions
- `js/fx.js` – particles, explosions, hellbomb, shake
- `js/enemies.js` – instanced horde, blast physics (bodies get flung)
- `js/world.js` – hellscape, wall, launcher and turret models
- `js/ui.js`, `style.css` – HUD, banners, shop
- `js/audio.js` – synthesised sound

Test hooks: `window.HD` in the console; `?speed=3` runs game time faster.
Save key: `localStorage.helldefender_v1`.
