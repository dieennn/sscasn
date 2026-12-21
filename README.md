# SSCASN formasi — filter lokal / GitHub Pages

Mirror ringan data publik daftar formasi SSCASN + UI filter lebih fleksibel (lokasi/jobdesc/pendidikan keyword, exclude instansi, shareable URL).

## Kenapa

Situs resmi download **seluruh** formasi per event sekali, lalu filter client-side. UI resmi kurang fleksibel. Tool ini pakai data API publik yang sama.

## Pakai lokal

Butuh Node.js. Data index ada di `web/data/` (atau sync dulu).

```bash
node scripts/build-index.mjs   # dari dump api-rekrutmen… bila ada
node scripts/serve.mjs         # http://127.0.0.1:5177
```

Sync lokal (unduh API + rebuild):

```bash
node scripts/refresh.mjs
```

Atau tombol **Sync data** di UI saat pakai `serve.mjs` (PIN di `.sync-pin` / env `SSCASN_SYNC_PIN`, default `sscasn-local`).

## Deploy GitHub Pages

Repo: https://github.com/dieennn/sscasn  
Site (setelah Pages aktif): https://dieennn.github.io/sscasn/

1. Repo Settings → Pages → Source: **GitHub Actions**.
2. Actions → **Deploy GitHub Pages** → Run workflow (atau push ke `web/`).
3. Update data: Actions → **Sync formasi BKN** → Run workflow (manual).

Setelah sync sukses, Action commit `web/data/` + `meta.json`; workflow Pages deploy ulang.

**Tidak ada tombol Sync di Pages** (static hosting). Sync hanya lewat Actions / mesin lokal.

### Shareable filter URL

Contoh:

```
https://dieennn.github.io/sscasn/?e=01a1f6d0-b9de-7098-8ffc-ea929f5ad285&lokasi=semarang&pendidikan=sistem+informasi
```

Param: `e`, `lokasi`, `jabatan`, `pendidikan`, `instansi`, `jobdesc`, `jenis`, `disabilitas`, `exclude` (bisa berulang).

## Struktur

- `web/` — UI + `data/` (index slim + persyaratan)
- `scripts/refresh.mjs` — unduh API BKN + build
- `scripts/build-index.mjs` — JSON slim dari dump mentah
- `scripts/serve.mjs` — static + `/api/sync` (lokal)
- `ANALISIS.md` — bagaimana situs resmi ambil data
- `.github/workflows/` — Pages deploy + sync manual

Dump mentah `api-rekrutmen.bkn.go.id/` di-gitignore (besar). Action / `refresh.mjs` regenerate saat sync.

## Catatan

- Endpoint portal BKN publik; hormati rate limit.
- Ukuran dump nasional ~puluhan MB (bisa berubah tiap sync).
