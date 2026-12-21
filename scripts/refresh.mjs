import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "api-rekrutmen.bkn.go.id", "portal", "api");
const spfDir = path.join(apiDir, "spf");
const BASE = "https://api-rekrutmen.bkn.go.id";

fs.mkdirSync(spfDir, { recursive: true });

const headers = {
  Origin: "https://sscasn.bkn.go.id",
  Referer: "https://sscasn.bkn.go.id/",
  Accept: "application/json, text/plain, */*",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
};

async function getJson(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

console.log("fetch events…");
const events = await getJson(`${BASE}/portal/api/event`);
if (events.error !== false || !Array.isArray(events.data)) {
  throw new Error("bad /event response");
}
fs.writeFileSync(path.join(apiDir, "event.json"), JSON.stringify(events, null, 2));

for (const ev of events.data) {
  const url = `${BASE}/portal/api/spf/${encodeURIComponent(ev.event_id)}`;
  console.log("fetch", ev.nama_event);
  const data = await getJson(url);
  if (data.error !== false || !Array.isArray(data.data)) {
    throw new Error(`bad /spf for ${ev.event_id}`);
  }
  const out = path.join(spfDir, `${ev.event_id}.json`);
  fs.writeFileSync(out, JSON.stringify(data));
  console.log(`  ${data.data.length} rows → ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
}

const meta = {
  fetchedAt: new Date().toISOString(),
  endpoints: {
    events: `GET ${BASE}/portal/api/event`,
    formasiByEvent: `GET ${BASE}/portal/api/spf/{event_id}`,
  },
  events: events.data.map((e) => {
    const p = path.join(spfDir, `${e.event_id}.json`);
    const j = JSON.parse(fs.readFileSync(p, "utf8"));
    return {
      event_id: e.event_id,
      nama_event: e.nama_event,
      records: j.data.length,
      bytes: fs.statSync(p).size,
    };
  }),
  cache: {
    indexedDB: "portal-sscasn / objectStore kv",
    keyPrefix: "formasi-cache:",
    ttlMs: 900000,
  },
};
fs.writeFileSync(path.join(root, "meta.json"), JSON.stringify(meta, null, 2));

console.log("build index…");
const r = spawnSync(process.execPath, [path.join(root, "scripts", "build-index.mjs")], {
  stdio: "inherit",
});
process.exit(r.status ?? 1);
