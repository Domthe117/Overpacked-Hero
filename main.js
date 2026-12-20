// OVERPACKED HERO desktop shell.
// Serves the exact current browser build (game/ = client/dist of the live
// Space, 42.0 PC FIRST; desktop package 42.0.1) over a loopback HTTP server and answers the game's save
// actions locally, so the save lives on this PC in userData/save.json.
const { app, BrowserWindow, screen, Menu, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");

const GAME_DIR = path.join(__dirname, "game");
const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webp": "image/webp", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
  ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf",
};

function saveFile() { return path.join(app.getPath("userData"), "save.json"); }

function readSave() {
  // First launch: seed from Domingo's browser save bundled with the app,
  // so the desktop version continues his exact progress. Later launches
  // always use the local save (seed never overwrites).
  try {
    if (!fs.existsSync(saveFile())) {
      const seed = path.join(__dirname, "seed-save.json");
      if (fs.existsSync(seed)) {
        fs.mkdirSync(path.dirname(saveFile()), { recursive: true });
        fs.copyFileSync(seed, saveFile());
      }
    }
  } catch {}
  try {
    const raw = fs.readFileSync(saveFile(), "utf8");
    const parsed = JSON.parse(raw);
    return { data: typeof parsed.data === "string" ? parsed.data : null,
             updatedAt: parsed.updatedAt || null };
  } catch { return { data: null, updatedAt: null }; }
}

function writeSave(data) {
  const file = saveFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Keep one rolling backup of the previous save before overwriting.
  try { if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak"); } catch {}
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ data, updatedAt: new Date().toISOString() }));
  fs.renameSync(tmp, file);
  return { ok: true, bytes: data.length };
}

function handleAction(body, res) {
  let payload;
  try { payload = JSON.parse(body); } catch { payload = {}; }
  let data;
  if (payload.action === "getSave") data = readSave();
  else if (payload.action === "putSave" && typeof payload.args?.data === "string")
    data = writeSave(payload.args.data);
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
        req.on("data", (c) => { body += c; if (body.length > 4_000_000) req.destroy(); });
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
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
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
  await createWindow();
  try { require("./updater").initUpdater(app, () => win); } catch {}
});
app.on("window-all-closed", () => app.quit());
