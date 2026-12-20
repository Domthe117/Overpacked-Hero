# OVERPACKED HERO — Desktop (Electron)

OVERPACKED HERO 46.0 ETERNA — VOID AND ARMORED, ONE CONTINUOUS FIGHT (desktop package 46.0.0, `client/dist` of the live Space, synced 2026-12-20; published v46.0.0 for Domingo monitor test) in an
Electron shell. No rebuild, no Godot. Loopback server serves the game and
answers its save actions locally (`userData/save.json`, rolling `.bak`,
no personal seed save bundled; existing userData save preserved).

- Fullscreen at native resolution (32:9 verified 3840x1080), F11 toggle
- Xbox controller mapped to game keys + stick cursor (preload.js)
- Auto-updater: electron-updater, **GitHub Releases provider**
  (Domthe117/Overpacked-Hero). Checks 15s after boot then every 4h,
  downloads in background, installs on quit, in-game banner, pre-update
  save snapshots (last 3 kept), no downgrades. See `AUTO_UPDATE.md`;
  `.github/workflows/release.yml` builds + publishes the NSIS installer
  on a version tag. First NSIS release installs manually once (current
  artifact is a zip); after that updates are automatic.
- NSIS installer config is ready (desktop + start-menu shortcuts) but
  building it on this Linux VM needs working wine (broken here: Bad system
  call); the shipped artifact is the Windows zip + shortcut .bat. Build
  NSIS on Windows or a wine-capable machine: `npm run dist:win`.
- Unsigned: SmartScreen may warn (More info -> Run anyway).
