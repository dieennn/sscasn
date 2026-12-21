import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = path.join(root, "api-rekrutmen.bkn.go.id", "portal", "api");
const outDir = path.join(root, "web", "data");
const reqDir = path.join(outDir, "persyaratan");

const SLIM_KEYS = [
  "id",
  "event_id",
  "nama_event",
  "instansi",
  "jenis_pengadaan",
  "jenis_formasi",
  "jabatan_kode",
  "nama_jabatan",
  "group_pendidikan",
  "nama_pendidikan",
  "lokasi_formasi",
  "is_disabilitas",
  "jumlah",
  "usia_min",
  "usia_max",
  "jobdesc",
  "penghasilan_min",
  "penghasilan_max",
  "is_butuh_str",
];

function slimRow(r) {
  const o = {};
  for (const k of SLIM_KEYS) o[k] = r[k] ?? null;
  return o;
}

function slimPersyaratan(list) {
  if (!Array.isArray(list)) return [];
  return list.map((p) => ({
    nama: p?.nama ?? "",
    mandatory: p?.mandatory ?? 0,
  }));
}

fs.mkdirSync(reqDir, { recursive: true });

const eventPath = path.join(apiDir, "event.json");
if (!fs.existsSync(eventPath)) {
  console.error("Missing event.json. Run scripts/refresh.mjs first.");
  process.exit(1);
}

const events = JSON.parse(fs.readFileSync(eventPath, "utf8"));
if (events.error !== false || !Array.isArray(events.data)) {
  console.error("Bad event.json shape");
  process.exit(1);
}

let syncedAt = new Date().toISOString();
const metaPath = path.join(root, "meta.json");
if (fs.existsSync(metaPath)) {
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    if (meta.fetchedAt) syncedAt = meta.fetchedAt;
  } catch {
    /* ignore */
  }
}

const manifest = {
  builtAt: new Date().toISOString(),
  syncedAt,
  events: [],
};

for (const ev of events.data) {
  const src = path.join(apiDir, "spf", `${ev.event_id}.json`);
  if (!fs.existsSync(src)) {
    console.warn("skip missing", ev.event_id);
    continue;
  }
  console.log("index", ev.nama_event);
  const raw = JSON.parse(fs.readFileSync(src, "utf8"));
  const data = Array.isArray(raw.data) ? raw.data : [];
  const rows = data.map(slimRow);
  const reqMap = {};
  for (const r of data) {
    reqMap[r.id] = slimPersyaratan(r.persyaratan);
  }

  const outName = `${ev.event_id}.json`;
  const outPath = path.join(outDir, outName);
  const reqPath = path.join(reqDir, outName);
  fs.writeFileSync(outPath, JSON.stringify(rows));
  fs.writeFileSync(reqPath, JSON.stringify(reqMap));
  const bytes = fs.statSync(outPath).size;
  const reqBytes = fs.statSync(reqPath).size;
  manifest.events.push({
    event_id: ev.event_id,
    nama_event: ev.nama_event,
    records: rows.length,
    file: outName,
    persyaratanFile: `persyaratan/${outName}`,
    bytes,
    persyaratanBytes: reqBytes,
  });
  console.log(
    `  ${rows.length} rows → list ${(bytes / 1e6).toFixed(1)} MB, persyaratan ${(reqBytes / 1e6).toFixed(1)} MB`
  );
}

fs.writeFileSync(path.join(outDir, "events.json"), JSON.stringify(manifest, null, 2));
console.log("wrote web/data/events.json");
