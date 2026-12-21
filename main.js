// OVERPACKED HERO desktop shell (50.1).
// Serves the exact current browser build (game/ = client/dist of the
// live Space) over a loopback HTTP server and answers the game's save
// actions from save.json in userData — the file is the source of truth.
//
// 50.1 SAVE-RESET FIX: this server used listen(0), a random port every
// launch. The page origin changed every launch, so its IndexedDB /
// localStorage was empty every time, and because the game treated
// Electron as "no save API" it never read save.json either: fresh hero
// on every launch/update. Now the port is FIXED (stable origin), the
// app name is pinned (stable %APPDATA% folder), and saveVault.js
// guards/repairs save.json, including recovering the real hero from
// the old per-port Chromium storage.
const { app, BrowserWindow, screen, Menu, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { createVault } = require("./saveVault");

// Pin the app name BEFORE anything reads userData, so the save home is
// %APPDATA%\overpacked-hero-desktop on every version, forever.
app.setName("overpacked-hero-desktop");
if (!app.requestSingleInstanceLock()) app.quit();

let vault = null;
function getVault() {
  if (!vault) {
    vault = createVault(app.getPath("userData"));
    vault.bootSnapshot(); // pre-boot snapshot, before any write
  }
  return vault;
}

// 50.2.2 ONE CLICK, REAL SHORTCUT: Domingo had to run setup every
// launch and asked for an actual desktop shortcut. The installer is
// one-click/silent now and always creates the shortcut; this is the
// belt to its braces — on every packaged Windows launch, if the
// desktop (or Start Menu) shortcut is missing, recreate it pointing
// at the installed exe. Create-if-missing only, never overwrites,
// never blocks boot.
function ensureShortcuts() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  const targets = [];
  try { targets.push(path.join(app.getPath("desktop"), "OVERPACKED HERO.lnk")); } catch {}
  try {
    targets.push(path.join(
      app.getPath("appData"),
      "Microsoft", "Windows", "Start Menu", "Programs",
      "OVERPACKED HERO.lnk"));
  } catch {}
  for (const link of targets) {
    try {
      if (fs.existsSync(link)) continue;
      fs.mkdirSync(path.dirname(link), { recursive: true });
      shell.writeShortcutLink(link, "create", {
        target: process.execPath,
        cwd: path.dirname(process.execPath),
        icon: process.execPath,
        iconIndex: 0,
        description: "OVERPACKED HERO",
      });
    } catch {}
  }
}

const GAME_DIR = path.join(__dirname, "game");
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webp": "image/webp", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
  ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
};

function readSave() { return getVault().getSave(); }
function writeSave(data, force) { return getVault().putSave(data, !!force); }

function handleAction(body, res) {
  let payload;
  try { payload = JSON.parse(body); } catch { payload = {}; }
  let data;
  if (payload.action === "getSave") data = readSave();
  else if (payload.action === "putSave" && typeof payload.args?.data === "string")
    data = writeSave(payload.args.data, payload.args.force);
  else data = { error: "unknown action" };
  const out = JSON.stringify({ data });
  res.writeHead(200, { "content-type": "application/json" });
  res.end(out);
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method === "POST" && url.pathname.endsWith("/actions")) {
        let body = "";
        // endgame saves outgrew the old 4MB cap
        req.on("data", (c) => { body += c; if (body.length > 16_000_000) req.destroy(); });
        req.on("end", () => handleAction(body, res));
        return;
      }
      let rel = decodeURIComponent(url.pathname);
      if (rel === "/" || rel === "") rel = "/index.html";
      const file = path.normalize(path.join(GAME_DIR, rel));
      if (!file.startsWith(GAME_DIR)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); res.end("not found"); return; }
        res.writeHead(200, {
          "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
          "cache-control": "no-cache",
        });
        res.end(buf);
      });
    });
    // FIXED port = stable origin = browser storage survives launches.
    // Fall forward a few ports if something else holds ours, random
    // only as a last resort (the save file still protects progress).
    const tryPort = (port, left) => {
      const onError = () => {
        server.removeListener("error", onError);
        if (left > 0) tryPort(port + 1, left - 1);
        else server.listen(0, "127.0.0.1", () => resolve(server.address().port));
      };
      server.once("error", onError);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", onError);
        resolve(server.address().port);
      });
    };
    tryPort(47821, 20);
  });
}

let win = null;
async function createWindow() {
  const port = await startServer();
  const display = screen.getPrimaryDisplay();
  const { width, height } = display.bounds; // native res incl. 32:9 super ultrawide
  win = new BrowserWindow({
    width, height,
    fullscreen: true,
    autoHideMenuBar: true,
    backgroundColor: "#07090f",
    title: "OVERPACKED HERO",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "F11") {
      win.setFullScreen(!win.isFullScreen());
      event.preventDefault();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  await win.loadURL(`http://127.0.0.1:${port}/index.html`);
  if (process.env.OH_SCREENSHOT) {
    // Verification hook: capture the real rendered game, then quit.
    const delay = Number(process.env.OH_SCREENSHOT_DELAY || 6000);
    setTimeout(async () => {
      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.OH_SCREENSHOT, img.toPNG());
        const probe = await win.webContents.executeJavaScript(
          `({title: document.title, text: document.body.innerText.slice(0,400),
             imgs: [...document.images].filter(i=>i.complete&&i.naturalWidth>0).length,
             canvases: document.querySelectorAll('canvas').length,
             w: innerWidth, h: innerHeight})`);
        console.log("OH_PROBE", JSON.stringify(probe));
      } catch (e) { console.error("OH_SCREENSHOT_FAIL", e); }
      app.quit();
    }, delay);
  }
}

app.whenReady().then(async () => {
  ensureShortcuts();
  await createWindow();
  try { require("./updater").initUpdater(app, () => win); } catch {}
});
app.on("window-all-closed", () => app.quit());
