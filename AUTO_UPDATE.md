# Auto-updater — GitHub Releases

Feed: **Domthe117/Overpacked-Hero** GitHub Releases (public repo, no
client token needed).

## How it works
- `package.json` → `build.publish`: github provider, owner `Domthe117`,
  repo `Overpacked-Hero`, releaseType `release`.
- `update-config.json` → provider github + owner/repo, plus `feedUrl`
  `https://github.com/Domthe117/Overpacked-Hero/releases/latest/download/`
  so older generic-provider builds can also read `latest.yml` from the
  newest release.
- `updater.js`: checks 15s after boot, then every 4h; downloads in the
  background; installs on quit; in-game banner; pre-update save
  snapshots (last 3); no downgrades. Save lives in userData, installers
  never touch it.
- `.github/workflows/release.yml`: on a `v*.*.*` tag (or manual run),
  a Windows runner builds the NSIS installer and publishes
  `latest.yml` + Setup.exe + `.blockmap` to GitHub Releases using the
  built-in `GITHUB_TOKEN` (contents: write).

## Publishing a patch
1. Sync the new browser build into `game/`, bump `version` in
   `package.json` (e.g. 35.2.0).
2. Commit, tag `v35.2.0`, push the tag.
3. CI builds + publishes the release; installed copies update
   themselves.

Local alternative on a Windows machine:
`npm run dist:win:publish` with `GH_TOKEN` set to a token with
contents write on the repo.

## Caveats
- Auto-update installs via the **NSIS installer** target. The first
  NSIS release (36.0.0, 2026-12-19) must be installed once manually;
  after that, updates are automatic. Zip/portable builds cannot
  self-install — NSIS is the self-updating form.
- Unsigned installer: SmartScreen may warn on first manual install.
- The game source (`game/`, 2,034 files) is committed to the repo;
  sync it from the live browser build before tagging each release.
  `seed-save.json` (personal save) is never committed or bundled in
  CI builds; existing installs keep their userData save.
