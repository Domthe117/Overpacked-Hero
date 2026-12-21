// Auto-updater: electron-updater against GitHub Releases
// (Domthe117/Overpacked-Hero, public repo — no client token needed).
// Releases must carry latest.yml + the NSIS Setup.exe + its .blockmap,
// which electron-builder uploads when publishing with the github
// provider configured in package.json. A generic static-host feedUrl in
// update-config.json (or a userData override) still works as a fallback.
const fs = require("fs");
const path = require("path");

function loadConfig(app) {
  // userData override wins, so the feed can be pointed at a real host
  // without reinstalling.
  for (const file of [
    path.join(app.getPath("userData"), "update-config.json"),
    path.join(__dirname, "update-config.json"),
  ]) {
    try {
      const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
      if (cfg.provider === "github" && cfg.owner && cfg.repo) return cfg;
      if (cfg.feedUrl) return cfg;
    } catch {}
  }
  return { provider: "github", owner: "Domthe117", repo: "Overpacked-Hero", checkIntervalHours: 4 };
}

function banner(win, text, sticky = false) {
  if (!win || win.isDestroyed()) return;
  win.webContents.executeJavaScript(`(() => {
    let el = document.getElementById('oh-update-banner');
    if (!el) { el = document.createElement('div'); el.id = 'oh-update-banner';
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:28px;z-index:99998;background:#14101f;color:#ffe9c4;border:1px solid #ffb02e;border-radius:10px;padding:10px 18px;font:600 15px system-ui;box-shadow:0 8px 32px rgba(0,0,0,.6)';
      document.body.appendChild(el); }
    el.textContent = ${JSON.stringify(text)};
    el.style.display = 'block';
    ${sticky ? "" : "setTimeout(() => { el.style.display = 'none'; }, 6000);"}
  })()`).catch(() => {});
}

function backupSaveBeforeUpdate(app) {
  // Rollback safety: snapshot the save before any update installs, keep
  // the last 3 pre-update snapshots. Save lives in userData, which the
  // NSIS installer never touches, so updates cannot wipe progress.
  try {
    const dir = app.getPath("userData");
    const save = path.join(dir, "save.json");
    if (!fs.existsSync(save)) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(save, path.join(dir, `save.pre-update-${stamp}.json`));
    const snaps = fs.readdirSync(dir)
      .filter((f) => f.startsWith("save.pre-update-")).sort();
    for (const old of snaps.slice(0, Math.max(0, snaps.length - 3)))
      fs.unlinkSync(path.join(dir, old));
  } catch {}
}

function initUpdater(app, getWin) {
  if (!app.isPackaged) return; // dev runs never self-update
  let autoUpdater;
  try { ({ autoUpdater } = require("electron-updater")); }
  catch { return; }
  const cfg = loadConfig(app);
  if (cfg.provider === "github" && cfg.owner && cfg.repo) {
    autoUpdater.setFeedURL({ provider: "github", owner: cfg.owner, repo: cfg.repo });
  } else if (cfg.feedUrl && !cfg.feedUrl.includes("example")) {
    autoUpdater.setFeedURL({ provider: "generic", url: cfg.feedUrl });
  } else {
    console.log("[updater] no real feed configured; skipping checks");
    return;
  }
  autoUpdater.autoDownload = true;          // download patches automatically
  autoUpdater.autoInstallOnAppQuit = true;  // install on quit if not sooner
  autoUpdater.allowDowngrade = false;

  autoUpdater.on("update-available", (info) =>
    banner(getWin(), `⬇ Update ${info.version} downloading in the background…`));
  autoUpdater.on("download-progress", (p) =>
    banner(getWin(), `⬇ Downloading update… ${Math.round(p.percent)}%`));
  autoUpdater.on("update-downloaded", (info) => {
    backupSaveBeforeUpdate(app);
    banner(getWin(),
      `✔ Update ${info.version} ready — restarting into it now. Save backed up.`,
      true);
    setTimeout(() => { try { autoUpdater.quitAndInstall(true, true); } catch {} }, 3000);
  });
  autoUpdater.on("error", (err) =>
    console.log("[updater]", String(err && err.message || err)));

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 15000); // after boot, never blocks play
  setInterval(check, Math.max(1, cfg.checkIntervalHours || 4) * 3600 * 1000);
}

module.exports = { initUpdater };
