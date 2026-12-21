import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = path.join(projectRoot, "web");
const port = Number(process.env.PORT || 5177);
const host = process.env.HOST || "127.0.0.1";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

let syncing = false;

function readPin() {
  if (process.env.SSCASN_SYNC_PIN) return String(process.env.SSCASN_SYNC_PIN);
  const pinFile = path.join(projectRoot, ".sync-pin");
  if (fs.existsSync(pinFile)) return fs.readFileSync(pinFile, "utf8").trim();
  return "sscasn-local";
}

function readSyncMeta() {
  const eventsPath = path.join(webRoot, "data", "events.json");
  const metaPath = path.join(projectRoot, "meta.json");
  let syncedAt = null;
  let builtAt = null;
  if (fs.existsSync(eventsPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(eventsPath, "utf8"));
      syncedAt = j.syncedAt || null;
      builtAt = j.builtAt || null;
    } catch {
      /* ignore */
    }
  }
  if (!syncedAt && fs.existsSync(metaPath)) {
    try {
      syncedAt = JSON.parse(fs.readFileSync(metaPath, "utf8")).fetchedAt || null;
    } catch {
      /* ignore */
    }
  }
  return { syncedAt, builtAt, syncing };
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function runSync() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(projectRoot, "scripts", "refresh.mjs")], {
      cwd: projectRoot,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
      process.stdout.write(d);
    });
    child.stderr.on("data", (d) => {
      out += d.toString();
      process.stderr.write(d);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`refresh exited ${code}`));
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${host}:${port}`);

  if (url.pathname === "/api/sync-status" && req.method === "GET") {
    sendJson(res, 200, readSyncMeta());
    return;
  }

  if (url.pathname === "/api/sync" && req.method === "POST") {
    let pin = "";
    try {
      const raw = await readBody(req);
      const j = raw ? JSON.parse(raw) : {};
      pin = String(j.pin || "");
    } catch {
      sendJson(res, 400, { ok: false, error: "body JSON tidak valid" });
      return;
    }
    if (pin !== readPin()) {
      sendJson(res, 403, { ok: false, error: "PIN salah" });
      return;
    }
    if (syncing) {
      sendJson(res, 409, { ok: false, error: "Sync sedang berjalan" });
      return;
    }
    syncing = true;
    sendJson(res, 202, { ok: true, message: "Sync dimulai" });
    try {
      await runSync();
    } catch (err) {
      console.error("sync failed", err);
    } finally {
      syncing = false;
    }
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(webRoot, rel));
  if (!file.startsWith(webRoot)) {
    res.writeHead(403).end("forbidden");
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404).end("not found");
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      "Content-Type": mime[ext] || "application/octet-stream",
      "Cache-Control": ext === ".json" ? "no-cache" : "public, max-age=60",
    });
    res.end(buf);
  });
});

server.listen(port, host, () => {
  console.log(`http://${host}:${port}`);
  console.log(`sync PIN: file .sync-pin atau env SSCASN_SYNC_PIN (default: sscasn-local)`);
});
