// OVERPACKED HERO desktop save vault — 50.1 SAVE-RESET FIX.
//
// Root cause of "every update resets my progress": the shell served the
// game on a random loopback port every launch (listen(0)), so the page
// origin changed every launch and its IndexedDB/localStorage — where
// the game kept the save, because it treated Electron as "native, no
// save API" and never touched save.json — was empty every time.
//
// Now: fixed port (main.js), save.json in userData is the source of
// truth, and this vault guards it:
//   * getSave returns the MOST PROGRESSED valid copy among save.json,
//     save.json.bak, pre-update/boot snapshots, and a recovery scan of
//     the old per-port origins' Chromium storage (Local Storage and
//     IndexedDB leveldb files), where Domingo's real hero still sits.
//   * A recovered winner is restored into save.json (old file kept as
//     a snapshot first) and flagged so the game can warn loudly.
//   * putSave refuses to overwrite a progressed save with a fresh one
//     unless the player explicitly reset/restored (force).
//   * Rolling .bak plus timestamped snapshots (keep 5) on every boot
//     and before updates. Nothing here ever deletes the only copy.
const fs = require("fs");
const path = require("path");

const FRESH_SCORE = 90;

/** Progress score, log scale. Mirrors progressScore in the game's
 *  saveStore.ts and server actions.ts — keep the three in step. */
function progressScore(data) {
  let s = null;
  try { s = typeof data === "string" ? JSON.parse(data) : data; } catch { return -1; }
  if (!s || typeof s !== "object" || typeof s.shards !== "number" || !s.records) return -1;
  const log = (n) => Math.log1p(Math.max(0, Number(n) || 0));
  const sum = (o) => (o && typeof o === "object"
    ? Object.values(o).reduce((a, v) => a + (Number(v) || 0), 0) : 0);
  let score = log(s.shards) * 4 + log(s.souls) * 6 + log(s.bankGold) * 2;
  score += sum(s.meta) * 3;
  score += (Array.isArray(s.unlocked) ? s.unlocked.length : 0) * 5;
  score += (Array.isArray(s.achievements) ? s.achievements.length : 0) * 4;
  score += (Number(s.bpLevel) || 0) * 8;
  score += log(sum(s.materials)) * 3;
  const r = s.records;
  score += log(r.runs) * 6 + log(r.kills) * 3 + log(r.bosses) * 5 + log(r.bestWave) * 8
    + log(r.bestTower) * 5 + log(r.victories) * 8 + log(r.goldEarned) * 2 + log(r.merges) * 2;
  if (s.heroes && typeof s.heroes === "object") {
    for (const h of Object.values(s.heroes)) {
      if (!h || typeof h !== "object") continue;
      score += (Number(h.level) || 0) * 6 + log(h.xp) * 2
        + (Array.isArray(h.stash) ? h.stash.length : 0) * 1.5
        + (Array.isArray(h.loadout) ? h.loadout.length : 0) * 2;
    }
  }
  score += (Array.isArray(s.stash) ? s.stash.length : 0) * 1.5;
  score += log(s.raid && s.raid.kills) * 10 + log(s.raid && s.raid.trueKills) * 14
    + log(s.heaven && s.heaven.best) * 6 + log(s.heaven && s.heaven.adonKills) * 14
    + log(s.ranked && s.ranked.wins) * 4 + log(s.eterna && s.eterna.kills) * 16;
  score += (((s.collection && s.collection.items && s.collection.items.length) || 0)
    + ((s.collection && s.collection.enemies && s.collection.enemies.length) || 0)) * 0.5;
  return Math.round(score * 10) / 10;
}

function stamp() { return new Date().toISOString().replace(/[:.]/g, "-"); }

function readWrapped(file) {
  // save.json shape: { data: "<save JSON string>", updatedAt }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed.data === "string" && progressScore(parsed.data) >= 0) {
      return { data: parsed.data, updatedAt: parsed.updatedAt || null,
               mtime: fs.statSync(file).mtimeMs };
    }
    // Tolerate a bare save object written by anything else.
    const raw = fs.readFileSync(file, "utf8");
    if (progressScore(raw) >= 0) return { data: raw, updatedAt: null, mtime: fs.statSync(file).mtimeMs };
  } catch {}
  return null;
}

/** Extract every balanced {...} JSON object starting at `needle`. */
function extractObjects(text, needle, limit) {
  const out = [];
  let from = 0;
  while (out.length < limit) {
    const start = text.indexOf(needle, from);
    if (start < 0) break;
    from = start + needle.length;
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end > start) out.push(text.slice(start, end + 1));
  }
  return out;
}

/**
 * Recovery scan: the pre-50.1 shell changed port every launch, so each
 * session's save sits in Chromium storage under a dead origin. Those
 * leveldb files still hold the save JSON (localStorage wrapper with an
 * escaped data string, IndexedDB structured-clone with a plain UTF-16
 * string). Scan the raw bytes both ways and pull out any valid save.
 */
function scanLegacyStorage(userData) {
  const found = [];
  const dirs = [
    path.join(userData, "Local Storage", "leveldb"),
    path.join(userData, "IndexedDB"),
  ];
  const files = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.(log|ldb|sst)$/i.test(e.name)) files.push(p);
    }
  };
  for (const d of dirs) walk(d, 0);
  for (const file of files.slice(0, 200)) {
    let buf;
    try {
      if (fs.statSync(file).size > 64 * 1024 * 1024) continue;
      buf = fs.readFileSync(file);
    } catch { continue; }
    for (const encoding of ["utf8", "utf16le"]) {
      const text = buf.toString(encoding);
      if (!text.includes("shards")) continue;
      // Plain save objects (IndexedDB) and escaped ones (localStorage
      // wrapper {"data":"{\"v\":1,...}","savedAt":...}).
      for (const cand of extractObjects(text, '{"v":', 40)) {
        if (progressScore(cand) >= 0) found.push(cand);
        else {
          try {
            const wrapped = JSON.parse(cand);
            if (wrapped && typeof wrapped.data === "string" && progressScore(wrapped.data) >= 0)
              found.push(wrapped.data);
          } catch {}
        }
      }
      for (const cand of extractObjects(text, '{\\"v\\":', 40)) {
        try {
          const unescaped = JSON.parse(`"${cand.replace(/"/g, '\\"').replace(/\\\\"/g, '\\"')}"`);
          if (progressScore(unescaped) >= 0) found.push(unescaped);
        } catch {
          try {
            const unescaped = cand.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
            if (progressScore(unescaped) >= 0) found.push(unescaped);
          } catch {}
        }
      }
      // localStorage wrapper as a whole: {"data":"...","savedAt":N}
      for (const cand of extractObjects(text, '{"data":"', 40)) {
        try {
          const wrapped = JSON.parse(cand);
          if (wrapped && typeof wrapped.data === "string" && progressScore(wrapped.data) >= 0)
            found.push(wrapped.data);
        } catch {}
      }
    }
  }
  return found;
}

function createVault(userData) {
  const saveFile = path.join(userData, "save.json");

  function candidates() {
    const list = [];
    const main = readWrapped(saveFile);
    if (main) list.push({ ...main, source: "save.json" });
    const bak = readWrapped(saveFile + ".bak");
    if (bak) list.push({ ...bak, source: "the rolling backup (save.json.bak)" });
    let names = [];
    try { names = fs.readdirSync(userData); } catch {}
    for (const name of names) {
      if (/^save\.(pre-update|boot|replaced)-.*\.json$/.test(name)) {
        const c = readWrapped(path.join(userData, name));
        if (c) list.push({ ...c, source: `a snapshot (${name})` });
      }
    }
    for (const c of list) c.score = progressScore(c.data);
    return list.filter((c) => c.score >= 0);
  }

  let legacyCache = null;
  function best() {
    const list = candidates();
    // Only dig through the old per-port Chromium storage when no file
    // copy carries real progress — that scan is for recovery, and it
    // must never slow down ordinary saving during play.
    const topFile = list.reduce((m, c) => Math.max(m, c.score), -1);
    if (topFile <= FRESH_SCORE) {
      if (!legacyCache) {
        legacyCache = scanLegacyStorage(userData).map((data) => ({
          data, updatedAt: null, mtime: 0,
          source: "the old desktop storage (pre-50.1 sessions)",
          score: progressScore(data),
        })).filter((c) => c.score >= 0);
      }
      list.push(...legacyCache);
    }
    if (!list.length) return null;
    // Most progressed wins; near-ties go to the newest file. Legacy
    // scan hits have mtime 0 so a real file wins ties against them.
    list.sort((a, b) => (Math.abs(b.score - a.score) > 25
      ? b.score - a.score
      : (b.mtime - a.mtime) || (b.score - a.score)));
    return list[0];
  }

  function snapshot(tag) {
    try {
      if (!fs.existsSync(saveFile)) return null;
      fs.mkdirSync(userData, { recursive: true });
      const dest = path.join(userData, `save.${tag}-${stamp()}.json`);
      fs.copyFileSync(saveFile, dest);
      const snaps = fs.readdirSync(userData)
        .filter((f) => /^save\.(pre-update|boot|replaced)-.*\.json$/.test(f)).sort();
      for (const old of snaps.slice(0, Math.max(0, snaps.length - 5))) {
        try { fs.unlinkSync(path.join(userData, old)); } catch {}
      }
      return dest;
    } catch { return null; }
  }

  function writeRaw(data) {
    fs.mkdirSync(userData, { recursive: true });
    try { if (fs.existsSync(saveFile)) fs.copyFileSync(saveFile, saveFile + ".bak"); } catch {}
    const tmp = saveFile + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ data, updatedAt: new Date().toISOString() }));
    fs.renameSync(tmp, saveFile);
  }

  return {
    saveFile,
    progressScore,
    snapshot,
    /** Boot: snapshot whatever is on disk before anything can write. */
    bootSnapshot() { return snapshot("boot"); },
    getSave() {
      const winner = best();
      if (!winner) return { data: null, updatedAt: null, recovered: null };
      let recovered = null;
      if (winner.source !== "save.json") {
        // Restore the real hero into save.json; keep the replaced file.
        snapshot("replaced");
        try { writeRaw(winner.data); } catch {}
        recovered = winner.source;
      }
      return { data: winner.data, updatedAt: winner.updatedAt || new Date().toISOString(), recovered };
    },
    putSave(data, force) {
      const incoming = progressScore(data);
      if (incoming < 0) return { ok: false, bytes: 0, refused: true };
      if (!force) {
        const current = best();
        if (current && current.score > FRESH_SCORE && incoming <= FRESH_SCORE) {
          // A fresh/empty session must never bury a real hero. Keep
          // the refused write for forensics, keep the hero on disk.
          try {
            fs.mkdirSync(userData, { recursive: true });
            fs.writeFileSync(path.join(userData, `save.refused-fresh-${stamp()}.json`),
              JSON.stringify({ data, updatedAt: new Date().toISOString() }));
          } catch {}
          return { ok: false, bytes: 0, refused: true };
        }
      }
      writeRaw(data);
      return { ok: true, bytes: data.length, refused: false };
    },
  };
}

module.exports = { createVault, progressScore, scanLegacyStorage, FRESH_SCORE };
