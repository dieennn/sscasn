# Analisis sumber data SSCASN Daftar Formasi

URL: https://sscasn.bkn.go.id/daftar-formasi/

Tanggal observasi: 2026-12-21

## Jawaban singkat

Filter **tidak memanggil API** karena seluruh daftar formasi per event sudah di-download sekali ke browser, lalu difilter di memori (client-side). Network tab hanya “sepi” saat ganti filter/CARI; request API muncul saat **load awal** atau **ganti tab event**.

## Alur data (observed)

1. Halaman Astro hydrate React island `DaftarFormasi`.
2. `GET https://api-rekrutmen.bkn.go.id/portal/api/event` → daftar event/tab.
3. `GET https://api-rekrutmen.bkn.go.id/portal/api/spf/{event_id}` → **seluruh** formasi event itu (JSON besar).
4. Data masuk Zustand store + cache IndexedDB.
5. Filter / CARI / infinite scroll jalan di client: `Array.filter` + `slice`. Tidak ada query param filter ke server.

Bukti runtime: isi filter “guru” lalu klik CARI → **0 request API baru**. UI tetap dari data yang sudah ada.

## Endpoint

| Method | URL | Fungsi |
|--------|-----|--------|
| GET | `/portal/api/event` | List event (`event_id`, `nama_event`) |
| GET | `/portal/api/spf/{event_id}` | Full dump formasi event |

Base: `https://api-rekrutmen.bkn.go.id`

Header penting dari browser: `Origin: https://sscasn.bkn.go.id`, `Referer: https://sscasn.bkn.go.id/`, CORS same-site.

Auth: **tidak ada** token/cookie khusus untuk dua endpoint ini (public portal).

## Snapshot data tersimpan

Lihat `meta.json` dan folder `api-rekrutmen.bkn.go.id/portal/api/`.

| Event | event_id | records | ukuran file |
|-------|----------|---------|-------------|
| Seleksi CASN Guru Agama Sekolah Rakyat 2026 | `01a10b29-e7be-70f1-bf52-9abbb8d40000` | 258 | ~1.0 MB |
| Seleksi CASN Nasional 2026 | `01a1f6d0-b9de-7098-8ffc-ea929f5ad285` | 28683 | ~70.4 MB |
| Seleksi CASN Sekolah Rakyat 2026 | `2a088b36-5cfe-40b5-ba85-331076b90411` | 1754 | ~4.5 MB |

Response shape:

```json
{
  "status": 200,
  "error": false,
  "message": "success",
  "data": [ /* array formasi */ ]
}
```

Field per record (nasional):  
`id`, `event_id`, `nama_event`, `rekrutmen_id`, `instansi`, `jenis_pengadaan`, `jenis_formasi`, `periode`, `jabatan_kode`, `nama_jabatan`, `group_pendidikan`, `nama_pendidikan`, `lokasi_formasi`, `is_disabilitas`, `jumlah`, `usia_min`, `usia_max`, `jobdesc`, `penghasilan_min`, `penghasilan_max`, `is_butuh_str`, `persyaratan[]`.

Sample 3 record: `sample-formasi-nasional-3.json`.

## Logic filter di client (dari `DaftarFormasi.pretty.js`)

Sumber: `/_astro/DaftarFormasi.C-AU4ZtS.js` (Astro/React island).

### Fetch + cache

- API event: `https://api-rekrutmen.bkn.go.id/portal/api/event`
- API formasi: `https://api-rekrutmen.bkn.go.id/portal/api/spf/{event_id}`
- IndexedDB DB: `portal-sscasn`, store: `kv`
- Key cache: `formasi-cache:{event_id}` → `{ data, fetchedAt }`
- TTL: `900000` ms = **15 menit** (`ge = 9e5`)
- Ganti event: coba baca cache dulu; kalau masih fresh + ada data, skip fetch ulang
- Legacy `localStorage` key `formasi-cache` dihapus saat load

### Scope data sebelum filter form

1. Ambil subset by `event_id` aktif.
2. Opsional filter instansi via tab/chip (`jenis_pengadaan` / mapping instansi).
3. Options dropdown dibangun dari dataset hasil langkah di atas (`nama_jabatan`, `lokasi_formasi`, `jenis_formasi`, pecahan `nama_pendidikan`).

### Saat CARI (applied filters `D`)

Exact match (bukan substring fuzzy) untuk:

- `nama_jabatan === D.namaJabatan`
- `lokasi_formasi === D.lokasiFormasi`
- `jenis_formasi === D.jenisFormasi`

Pendidikan pakai helper `me()`:

- pecah `nama_pendidikan` by `|` / `/` (hormati kurung)
- cocokkan jenjang + jurusan; `SEMUA JURUSAN` wildcard di jurusan yang sama jenjang

Apply filter debounce ~500 ms setelah state draft berubah (flag search aktif).

### Render list

- Infinite scroll client-side: awal 10 item, +10 tiap intersect sentinel
- Bukan paging server

## Kenapa DevTools terasa “tidak ada API saat filter”

| Aksi | Request API? |
|------|----------------|
| Buka `/daftar-formasi/` pertama kali | Ya: `/event` + `/spf/{id}` |
| Ganti tab event (cache miss / expired) | Ya: `/spf/{id_baru}` |
| Ganti tab event (cache hit <15 menit) | Tidak (baca IndexedDB) |
| Isi Nama Jabatan / Lokasi / Jenis / Pendidikan | Tidak |
| Klik CARI / Reset | Tidak |
| Scroll “Memuat formasi lainnya...” | Tidak |

Kalau filter Network hanya `Fetch/XHR` **setelah** page sudah load, memang kosong. Cek request di **awal load**, atau kosongkan cache IndexedDB / hard reload.

## Stack frontend (observed)

- Astro v7 island + React
- State: Zustand (`l()` store di bundle)
- UI icons: Lucide
- Analytics: GA4 `G-GVHRDBE7MS` (bukan sumber formasi)

## File di folder ini

```
projects/sscasn/
  ANALISIS.md
  meta.json
  sample-formasi-nasional-3.json
  api-rekrutmen.bkn.go.id/portal/api/event.json
  api-rekrutmen.bkn.go.id/portal/api/spf/{event_id}.json
  assets/DaftarFormasi.C-AU4ZtS.js
  assets/DaftarFormasi.pretty.js
  assets/...
```

## Catatan

- Dump nasional ~70 MB; buka dengan streaming/tool, jangan load penuh di editor sembarangan.
- Endpoint public portal; tetap hormati ToS/rate limit BKN jika scrape ulang.
- `event_id` bisa berubah tiap periode seleksi; selalu mulai dari `/portal/api/event`.
