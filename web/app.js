const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/** base path for GitHub project Pages (/user/repo/) */
function appBase() {
  const p = location.pathname;
  if (p.endsWith("/")) return p;
  if (/\.html?$/i.test(p)) return p.replace(/[^/]+$/, "");
  return p + "/";
}

function dataUrl(rel) {
  return new URL(rel.replace(/^\.\//, ""), location.origin + appBase()).pathname;
}

const EVENT_ORDER = [
  "01a1f6d0-b9de-7098-8ffc-ea929f5ad285", // Nasional
  "01a10b29-e7be-70f1-bf52-9abbb8d40000", // Guru Agama SR
  "2a088b36-5cfe-40b5-ba85-331076b90411", // Sekolah Rakyat
];

const COMBO_LIMIT = 80;

const state = {
  events: [],
  eventId: "",
  rows: [],
  filtered: [],
  page: 0,
  pageSize: 40,
  loading: false,
  options: {
    jabatan: [],
    lokasi: [],
    pendidikan: [],
    instansi: [],
  },
  /** exact pick from dropdown; null = free text. lokasi/pendidikan always keyword. */
  exact: {
    jabatan: null,
    instansi: null,
  },
  suppressUrlWrite: false,
  /** multi exclude instansi */
  excludeInstansi: new Set(),
  persyaratanFile: "",
  persyaratanMap: null,
  persyaratanLoading: null,
  syncedAt: null,
  builtAt: null,
  sessionBuiltAt: null,
  syncing: false,
  loadPhase: "",
  loadBytes: 0,
  loadTotal: 0,
  updateAvailable: false,
  updateRemoteBuiltAt: null,
  dismissedBuiltAt: null,
  updateCheckTimer: null,
  /** null=belum dicek, true=ada serve.mjs, false=static/Pages/Live Server */
  syncApi: null,
  /** cache formasi per event di sesi tab (hindari unduh ulang saat ganti tab) */
  eventCache: new Map(),
};

const DATA_SESSION_KEY = "sscasn:sessionBuiltAt";

const els = {
  eventTabs: $("#eventTabs"),
  qLokasi: $("#qLokasi"),
  qInstansi: $("#qInstansi"),
  qExcludeInstansi: $("#qExcludeInstansi"),
  excludeChips: $("#excludeChips"),
  qJabatan: $("#qJabatan"),
  qPendidikan: $("#qPendidikan"),
  qJobdesc: $("#qJobdesc"),
  qJenis: $("#qJenis"),
  qDisabilitas: $("#qDisabilitas"),
  status: $("#status"),
  loadProgress: $("#loadProgress"),
  loadProgressBar: $("#loadProgressBar"),
  updateBanner: $("#updateBanner"),
  updateBannerText: $("#updateBannerText"),
  btnReloadData: $("#btnReloadData"),
  btnDismissUpdate: $("#btnDismissUpdate"),
  btnOpenFilters: $("#btnOpenFilters"),
  btnCloseFilters: $("#btnCloseFilters"),
  filterScrim: $("#filterScrim"),
  filtersPanel: $("#filtersPanel"),
  list: $("#list"),
  more: $("#more"),
  reset: $("#reset"),
  apply: $("#apply"),
  detail: $("#detail"),
  detailBody: $("#detailBody"),
  detailClose: $("#detailClose"),
  syncInfo: $("#syncInfo"),
  btnSync: $("#btnSync"),
  syncDialog: $("#syncDialog"),
  syncForm: $("#syncForm"),
  syncPin: $("#syncPin"),
  syncMsg: $("#syncMsg"),
  syncCancel: $("#syncCancel"),
  syncSubmit: $("#syncSubmit"),
};

function syncHeaderOffset() {
  const h = document.querySelector("header");
  if (!h) return;
  const apply = () => {
    const px = Math.ceil(h.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--header-h", `${px}px`);
  };
  apply();
  requestAnimationFrame(apply);
}

function isMobileFilters() {
  return window.matchMedia("(max-width: 900px)").matches;
}

/** Keep filter panel out of .layout grid on mobile so opening drawer never shifts main. */
function placeFiltersForViewport() {
  const panel = els.filtersPanel;
  const scrim = els.filterScrim;
  if (!panel) return;
  const layout = document.querySelector(".layout");
  const main = layout?.querySelector("main");
  if (!layout || !main) return;
  if (isMobileFilters()) {
    if (scrim && scrim.parentElement !== document.body) document.body.appendChild(scrim);
    if (panel.parentElement !== document.body) document.body.appendChild(panel);
  } else {
    closeFilters();
    if (panel.parentElement !== layout) layout.insertBefore(panel, main);
    if (scrim && scrim.parentElement !== document.body) document.body.insertBefore(scrim, layout);
  }
}

function openFilters() {
  placeFiltersForViewport();
  document.body.classList.add("filters-drawer-open");
  if (els.filterScrim) els.filterScrim.hidden = false;
  els.btnOpenFilters?.setAttribute("aria-expanded", "true");
}

function closeFilters() {
  document.body.classList.remove("filters-drawer-open");
  if (els.filterScrim) els.filterScrim.hidden = true;
  els.btnOpenFilters?.setAttribute("aria-expanded", "false");
}

function fmtMoney(n) {
  if (n == null || n === "") return "—";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n);
}

function norm(s) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "");
}

function tokens(s) {
  return norm(s)
    .split(/[\s,;/|]+/)
    .filter(Boolean);
}

function matchAnd(hay, query) {
  const q = tokens(query);
  if (!q.length) return true;
  const h = norm(hay);
  return q.every((t) => h.includes(t));
}

function uniqueSorted(arr) {
  return [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
}

/** pecah nama_pendidikan seperti situs resmi (| dan / di luar kurung) */
function splitPendidikan(e) {
  const t = [];
  let n = 0;
  let r = "";
  for (const i of String(e || "")) {
    if (i === "(") n++;
    else if (i === ")") n = Math.max(0, n - 1);
    if ((i === "|" || i === "/") && n === 0) {
      t.push(r);
      r = "";
    } else r += i;
  }
  t.push(r);
  return t.map((x) => x.trim()).filter(Boolean);
}

function fillSelect(el, values, allLabel = "Semua") {
  const cur = el.value;
  el.innerHTML = "";
  const o0 = document.createElement("option");
  o0.value = "";
  o0.textContent = allLabel;
  el.appendChild(o0);
  for (const v of values) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v;
    el.appendChild(o);
  }
  if ([...el.options].some((o) => o.value === cur)) el.value = cur;
}

function rebuildOptions() {
  state.options.jabatan = uniqueSorted(state.rows.map((r) => r.nama_jabatan));
  state.options.lokasi = uniqueSorted(state.rows.map((r) => r.lokasi_formasi));
  state.options.instansi = uniqueSorted(state.rows.map((r) => r.instansi));
  const pen = [];
  for (const r of state.rows) pen.push(...splitPendidikan(r.nama_pendidikan));
  state.options.pendidikan = uniqueSorted(pen);
  fillSelect(els.qJenis, uniqueSorted(state.rows.map((r) => r.jenis_formasi)));
}

function filterOptions(list, query) {
  const q = norm(query);
  if (!q) return list.slice(0, COMBO_LIMIT);
  const out = [];
  for (const item of list) {
    if (norm(item).includes(q)) {
      out.push(item);
      if (out.length >= COMBO_LIMIT) break;
    }
  }
  return out;
}

function comboEls(name) {
  const root = document.querySelector(`[data-combo="${name}"]`);
  return {
    root,
    input: root.querySelector("input"),
    list: root.querySelector(".combo-list"),
  };
}

function closeAllCombos(except) {
  $$(".combo-list").forEach((ul) => {
    if (ul !== except) ul.hidden = true;
  });
}

function pickCombo(name, value) {
  const { input, list } = comboEls(name);
  input.value = value;
  state.exact[name] = value;
  list.hidden = true;
}

function clearExactIfEdited(name) {
  const { input } = comboEls(name);
  if (state.exact[name] != null && input.value !== state.exact[name]) {
    state.exact[name] = null;
  }
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttr(s) {
  return escapeHtml(s).replaceAll("`", "&#96;");
}

function currentFilters() {
  return {
    jabatan: els.qJabatan.value.trim(),
    lokasi: els.qLokasi.value.trim(),
    pendidikan: els.qPendidikan.value.trim(),
    instansi: els.qInstansi.value.trim(),
    jobdesc: els.qJobdesc.value.trim(),
    jenis: els.qJenis.value,
    disabilitas: els.qDisabilitas.value,
    excludeCount: state.excludeInstansi.size,
  };
}

function renderExcludeChips() {
  const items = [...state.excludeInstansi].sort((a, b) => a.localeCompare(b, "id"));
  if (!items.length) {
    els.excludeChips.innerHTML = "";
    return;
  }
  els.excludeChips.innerHTML = items
    .map(
      (v) =>
        `<span class="chip" title="${escapeAttr(v)}"><span>${escapeHtml(v)}</span><button type="button" data-remove="${escapeAttr(v)}" aria-label="Hapus exclude">×</button></span>`
    )
    .join("");
}

function addExcludeInstansi(value) {
  if (!value) return;
  state.excludeInstansi.add(value);
  els.qExcludeInstansi.value = "";
  const { list } = comboEls("excludeInstansi");
  list.hidden = true;
  renderExcludeChips();
}

function removeExcludeInstansi(value) {
  state.excludeInstansi.delete(value);
  renderExcludeChips();
}

function applyFilter({ skipUrl } = {}) {
  const f = currentFilters();
  const ex = state.exact;
  state.filtered = state.rows.filter((r) => {
    if (state.excludeInstansi.has(r.instansi)) return false;
    if (f.jenis && r.jenis_formasi !== f.jenis) return false;
    if (f.disabilitas === "1" && String(r.is_disabilitas) !== "1") return false;
    if (f.disabilitas === "0" && String(r.is_disabilitas) === "1") return false;

    if (ex.jabatan) {
      if (r.nama_jabatan !== ex.jabatan) return false;
    } else if (!matchAnd(r.nama_jabatan, f.jabatan)) return false;

    // lokasi & pendidikan selalu keyword
    if (!matchAnd(r.lokasi_formasi, f.lokasi)) return false;
    if (!matchAnd(`${r.nama_pendidikan || ""} ${r.group_pendidikan || ""}`, f.pendidikan)) return false;

    if (ex.instansi) {
      if (r.instansi !== ex.instansi) return false;
    } else if (!matchAnd(r.instansi, f.instansi)) return false;

    if (!matchAnd(r.jobdesc, f.jobdesc)) return false;
    return true;
  });
  state.page = 0;
  renderList(true);
  updateStatus();
  if (!skipUrl && !state.suppressUrlWrite) writeFiltersToUrl();
}

function writeFiltersToUrl() {
  const f = currentFilters();
  const p = new URLSearchParams();
  if (state.eventId) p.set("e", state.eventId);
  if (f.lokasi) p.set("lokasi", f.lokasi);
  if (f.jabatan) p.set("jabatan", f.jabatan);
  if (f.pendidikan) p.set("pendidikan", f.pendidikan);
  if (f.instansi) p.set("instansi", f.instansi);
  if (f.jobdesc) p.set("jobdesc", f.jobdesc);
  if (f.jenis) p.set("jenis", f.jenis);
  if (f.disabilitas) p.set("disabilitas", f.disabilitas);
  for (const v of [...state.excludeInstansi].sort((a, b) => a.localeCompare(b, "id"))) {
    p.append("exclude", v);
  }
  const qs = p.toString();
  const path = location.pathname.endsWith("/") || /\.html?$/i.test(location.pathname)
    ? location.pathname
    : location.pathname + "/";
  const next = qs ? `${path}?${qs}` : path;
  if (next !== `${location.pathname}${location.search}`) {
    history.replaceState(null, "", next);
  }
}

function readFiltersFromUrl() {
  const p = new URLSearchParams(location.search);
  return {
    eventId: p.get("e") || "",
    lokasi: p.get("lokasi") || "",
    jabatan: p.get("jabatan") || "",
    pendidikan: p.get("pendidikan") || "",
    instansi: p.get("instansi") || "",
    jobdesc: p.get("jobdesc") || "",
    jenis: p.get("jenis") || "",
    disabilitas: p.get("disabilitas") || "",
    exclude: p.getAll("exclude").filter(Boolean),
  };
}

function applyUrlToForm(u) {
  els.qLokasi.value = u.lokasi;
  els.qJabatan.value = u.jabatan;
  els.qPendidikan.value = u.pendidikan;
  els.qInstansi.value = u.instansi;
  els.qJobdesc.value = u.jobdesc;
  els.qJenis.value = u.jenis;
  els.qDisabilitas.value = u.disabilitas;
  state.exact = { jabatan: null, instansi: null };
  if (u.jabatan && state.options.jabatan.includes(u.jabatan)) state.exact.jabatan = u.jabatan;
  if (u.instansi && state.options.instansi.includes(u.instansi)) state.exact.instansi = u.instansi;
  state.excludeInstansi = new Set(u.exclude);
  renderExcludeChips();
}

function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function setLoadingUI(phase, { bytes = 0, total = 0, indeterminate = false } = {}) {
  state.loadPhase = phase || "";
  state.loadBytes = bytes;
  state.loadTotal = total;
  if (!els.loadProgress) return;
  if (!phase) {
    els.loadProgress.hidden = true;
    els.loadProgress.classList.remove("indeterminate");
    els.loadProgressBar.style.width = "0%";
    return;
  }
  els.loadProgress.hidden = false;
  if (indeterminate || !total) {
    els.loadProgress.classList.add("indeterminate");
    els.loadProgressBar.style.width = "40%";
  } else {
    els.loadProgress.classList.remove("indeterminate");
    const pct = Math.max(1, Math.min(100, Math.round((bytes / total) * 100)));
    els.loadProgressBar.style.width = `${pct}%`;
  }
}

function loadingStatusText() {
  const phase = state.loadPhase || "Memuat…";
  const { loadBytes: bytes, loadTotal: total } = state;
  if (total > 0 && bytes >= 0 && !/mengurai|menyiapkan|daftar/i.test(phase)) {
    const pct = Math.max(1, Math.min(100, Math.round((bytes / Math.max(total, bytes || 1)) * 100)));
    return `${phase} · ${fmtBytes(bytes) || "0 MB"} / ${fmtBytes(total)} (${pct}%)`;
  }
  return phase;
}

function updateStatus() {
  const f = currentFilters();
  let active = 0;
  for (const [k, v] of Object.entries(f)) {
    if (k === "excludeCount") {
      if (v) active += 1;
    } else if (v) active += 1;
  }
  if (state.loading) {
    els.status.textContent = loadingStatusText();
    return;
  }
  els.status.textContent =
    `${state.filtered.length.toLocaleString("id-ID")} / ${state.rows.length.toLocaleString("id-ID")} formasi` +
    (active ? ` · ${active} filter aktif` : "") +
    (f.excludeCount ? ` · exclude ${f.excludeCount} instansi` : "");
}

async function fetchJsonWithProgress(url, label, expectedBytes = 0) {
  // expectedBytes = ukuran file asli (manifest). Content-Length di Pages sering
  // ukuran gzip (~2–3MB) sementara reader sudah decode (~31MB) → jangan pakai CL.
  const hint = expectedBytes > 0 ? expectedBytes : 0;
  setLoadingUI(label, { indeterminate: !hint, total: hint, bytes: 0 });
  updateStatus();
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`gagal load (${res.status})`);
  if (!res.body || !res.body.getReader) {
    setLoadingUI("Mengurai JSON…", { indeterminate: true });
    updateStatus();
    return res.json();
  }
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    const total = hint > 0 ? Math.max(hint, received) : 0;
    setLoadingUI(label, {
      bytes: received,
      total,
      indeterminate: !total,
    });
    updateStatus();
  }
  setLoadingUI("Mengurai JSON…", { indeterminate: true });
  updateStatus();
  const buf = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8").decode(buf));
}

function rememberSessionBuiltAt(builtAt) {
  state.sessionBuiltAt = builtAt || null;
  try {
    if (builtAt) sessionStorage.setItem(DATA_SESSION_KEY, builtAt);
  } catch {
    /* ignore */
  }
}

function readSessionBuiltAt() {
  try {
    return sessionStorage.getItem(DATA_SESSION_KEY) || state.sessionBuiltAt || null;
  } catch {
    return state.sessionBuiltAt;
  }
}

function showUpdateBanner(remoteBuiltAt) {
  if (state.dismissedBuiltAt && state.dismissedBuiltAt === remoteBuiltAt) return;
  state.updateAvailable = true;
  state.updateRemoteBuiltAt = remoteBuiltAt;
  if (!els.updateBanner) return;
  els.updateBanner.hidden = false;
  const when = fmtSyncTime(remoteBuiltAt);
  els.updateBannerText.textContent = `Data baru di server (dibangun ${when}). Halaman ini masih pakai data lama di memori/cache.`;
  syncHeaderOffset();
}

function hideUpdateBanner({ dismiss = false } = {}) {
  if (dismiss && state.updateRemoteBuiltAt) state.dismissedBuiltAt = state.updateRemoteBuiltAt;
  state.updateAvailable = false;
  if (els.updateBanner) els.updateBanner.hidden = true;
  syncHeaderOffset();
}

async function checkRemoteDataVersion() {
  if (state.loading || state.syncing) return;
  try {
    const res = await fetch(dataUrl(`data/events.json?_=${Date.now()}`), { cache: "no-store" });
    if (!res.ok) return;
    const man = await res.json();
    const remote = man.builtAt || man.syncedAt || null;
    const local = state.builtAt || state.syncedAt || readSessionBuiltAt();
    if (remote && local && remote !== local) showUpdateBanner(remote);
    else if (remote && local && remote === local) hideUpdateBanner();
  } catch {
    /* ignore */
  }
}

function startUpdatePolling() {
  if (state.updateCheckTimer) clearInterval(state.updateCheckTimer);
  state.updateCheckTimer = setInterval(checkRemoteDataVersion, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkRemoteDataVersion();
  });
}

function cardHtml(r) {
  const loc = r.lokasi_formasi || "—";
  const pay =
    r.penghasilan_min || r.penghasilan_max
      ? `${fmtMoney(r.penghasilan_min)} – ${fmtMoney(r.penghasilan_max)}`
      : null;
  return `<article class="card" data-id="${r.id}" tabindex="0">
    <div class="card-top">
      <h3>${escapeHtml(r.nama_jabatan || "—")}</h3>
      <span class="badge">${escapeHtml(r.jenis_pengadaan || "")}</span>
      <span class="badge muted">${escapeHtml(r.jenis_formasi || "")}</span>
      ${String(r.is_disabilitas) === "1" ? `<span class="badge warn">Disabilitas</span>` : ""}
    </div>
    <p class="instansi">${escapeHtml(r.instansi || "")}</p>
    <p class="lokasi" title="${escapeHtml(loc)}"><strong>Lokasi:</strong> ${escapeHtml(loc)}</p>
    ${r.jobdesc ? `<p class="jobdesc">${escapeHtml(r.jobdesc)}</p>` : ""}
    <div class="meta">
      <span>${r.jumlah ?? "?"} kebutuhan</span>
      <span>Usia ${r.usia_min ?? "?"}–${r.usia_max ?? "?"}</span>
      ${pay ? `<span>${escapeHtml(pay)}</span>` : ""}
    </div>
  </article>`;
}

function renderList(reset) {
  if (reset) els.list.innerHTML = "";
  const start = state.page * state.pageSize;
  const chunk = state.filtered.slice(start, start + state.pageSize);
  els.list.insertAdjacentHTML("beforeend", chunk.map(cardHtml).join(""));
  els.more.hidden = start + state.pageSize >= state.filtered.length;
  if (!state.filtered.length) {
    els.list.innerHTML = `<p class="empty">Tidak ada formasi cocok. Longgarkan filter lokasi / jobdesc.</p>`;
  }
}

function fmtSyncTime(iso) {
  if (!iso) return "belum pernah";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function updateSyncInfo() {
  if (!els.syncInfo) return;
  els.syncInfo.textContent = state.syncing
    ? "Sync berjalan…"
    : `Terakhir sync: ${fmtSyncTime(state.syncedAt)}`;
  if (els.btnSync) els.btnSync.disabled = !!state.syncing;
}

async function refreshSyncStatus() {
  // Hanya relevan untuk `node scripts/serve.mjs`. Pages / Live Server → skip (hindari 404 berulang).
  if (state.syncApi === false) {
    if (els.btnSync) els.btnSync.hidden = true;
    updateSyncInfo();
    return;
  }
  try {
    const res = await fetch("/api/sync-status", { cache: "no-store" });
    if (res.ok) {
      state.syncApi = true;
      const j = await res.json();
      state.syncedAt = j.syncedAt || state.syncedAt;
      state.syncing = !!j.syncing;
      if (els.btnSync) els.btnSync.hidden = false;
    } else {
      state.syncApi = false;
      if (els.btnSync) els.btnSync.hidden = true;
    }
  } catch {
    state.syncApi = false;
    if (els.btnSync) els.btnSync.hidden = true;
  }
  updateSyncInfo();
}

function setUiBusy(busy) {
  $$(".tab").forEach((b) => {
    b.disabled = !!busy;
    b.setAttribute("aria-disabled", busy ? "true" : "false");
  });
  if (els.apply) els.apply.disabled = !!busy;
  if (els.reset) els.reset.disabled = !!busy;
  if (els.btnOpenFilters) els.btnOpenFilters.disabled = !!busy;
  if (els.more) els.more.disabled = !!busy;
}

async function ensurePersyaratan() {
  if (state.persyaratanMap) return state.persyaratanMap;
  if (!state.persyaratanFile) return null;
  if (state.persyaratanLoading) return state.persyaratanLoading;
  state.persyaratanLoading = fetch(dataUrl(`data/${state.persyaratanFile}`))
    .then((r) => {
      if (!r.ok) throw new Error("gagal load persyaratan");
      return r.json();
    })
    .then((map) => {
      state.persyaratanMap = map;
      state.persyaratanLoading = null;
      const cached = state.eventCache.get(state.eventId);
      if (cached) cached.persyaratanMap = map;
      else state.eventCache.set(state.eventId, { rows: state.rows, persyaratanMap: map });
      return map;
    })
    .catch((err) => {
      state.persyaratanLoading = null;
      throw err;
    });
  return state.persyaratanLoading;
}

function persyaratanHtml(list) {
  if (!list) return `<p class="hint">Memuat persyaratan…</p>`;
  if (!list.length) return `<p class="hint">Tidak ada data persyaratan.</p>`;
  return `<ol class="req-list">${list
    .map((p) => {
      const wajib = Number(p.mandatory) === 1;
      return `<li class="${wajib ? "" : "optional"}">${escapeHtml(p.nama || "—")}${
        wajib ? `<span class="req-tag">wajib</span>` : ""
      }</li>`;
    })
    .join("")}</ol>`;
}

async function openDetail(id) {
  const r = state.rows.find((x) => x.id === id);
  if (!r) return;
  const rows = [
    ["Jabatan", r.nama_jabatan],
    ["Kode", r.jabatan_kode],
    ["Instansi", r.instansi],
    ["Lokasi formasi", r.lokasi_formasi],
    ["Jenis pengadaan", r.jenis_pengadaan],
    ["Jenis formasi", r.jenis_formasi],
    ["Pendidikan", r.nama_pendidikan],
    ["Group pendidikan", r.group_pendidikan],
    ["Kebutuhan", r.jumlah],
    ["Usia", `${r.usia_min ?? "?"}–${r.usia_max ?? "?"}`],
    ["Penghasilan", `${fmtMoney(r.penghasilan_min)} – ${fmtMoney(r.penghasilan_max)}`],
    ["Disabilitas", String(r.is_disabilitas) === "1" ? "Ya" : "Tidak / n/a"],
    ["Butuh STR", r.is_butuh_str ?? "—"],
    ["Event", r.nama_event],
    ["ID", r.id],
  ];
  els.detailBody.innerHTML = `
    <h2>${escapeHtml(r.nama_jabatan || "")}</h2>
    <dl>${rows
      .map(
        ([k, v]) =>
          `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v ?? "—")}</dd></div>`
      )
      .join("")}</dl>
    <h3>Uraian / jobdesc</h3>
    <p class="jobdesc-full">${escapeHtml(r.jobdesc || "Tidak ada jobdesc di data.")}</p>
    <h3>Persyaratan dokumen</h3>
    <div id="reqBox">${persyaratanHtml(null)}</div>
  `;
  els.detail.showModal();
  try {
    const map = await ensurePersyaratan();
    const box = els.detailBody.querySelector("#reqBox");
    if (box) box.innerHTML = persyaratanHtml(map?.[id] || []);
  } catch (err) {
    const box = els.detailBody.querySelector("#reqBox");
    if (box) box.innerHTML = `<p class="hint">${escapeHtml(err.message || String(err))}</p>`;
  }
}

function sortEvents(events) {
  return [...events].sort((a, b) => {
    const ia = EVENT_ORDER.indexOf(a.event_id);
    const ib = EVENT_ORDER.indexOf(b.event_id);
    const sa = ia === -1 ? 999 : ia;
    const sb = ib === -1 ? 999 : ib;
    return sa - sb;
  });
}

async function loadEvents() {
  state.loading = true;
  setUiBusy(true);
  setLoadingUI("Memuat daftar event…", { indeterminate: true });
  updateStatus();
  els.list.classList.add("loading-state");
  els.list.innerHTML = `<p class="empty">Menyiapkan data formasi…</p>`;
  els.more.hidden = true;
  try {
    const man = await fetchJsonWithProgress(dataUrl("data/events.json"), "Memuat daftar event");
    state.events = sortEvents(man.events || []);
    state.syncedAt = man.syncedAt || man.builtAt || null;
    state.builtAt = man.builtAt || man.syncedAt || null;
    rememberSessionBuiltAt(state.builtAt);
    hideUpdateBanner();
    state.eventCache.clear();
    updateSyncInfo();
    els.eventTabs.innerHTML = state.events
      .map(
        (e, i) =>
          `<button type="button" class="tab${i === 0 ? " active" : ""}" data-id="${e.event_id}" disabled aria-disabled="true">${escapeHtml(
            e.nama_event
          )} <small>${e.records.toLocaleString("id-ID")}</small></button>`
      )
      .join("");
    syncHeaderOffset();
    await refreshSyncStatus();
    const fromUrl = readFiltersFromUrl();
    const startId =
      (fromUrl.eventId && state.events.some((e) => e.event_id === fromUrl.eventId) && fromUrl.eventId) ||
      state.events[0]?.event_id;
    if (startId) await loadEvent(startId, { fromUrl });
    else {
      state.loading = false;
      setLoadingUI("");
      setUiBusy(false);
      updateStatus();
      els.list.classList.remove("loading-state");
    }
  } catch (err) {
    state.loading = false;
    setLoadingUI("");
    setUiBusy(false);
    updateStatus();
    els.list.classList.remove("loading-state");
    els.list.innerHTML = `<p class="empty">${escapeHtml(err.message || String(err))}</p>`;
    throw err;
  }
}

function applyLoadedEvent(fromUrl) {
  state.exact = { jabatan: null, instansi: null };
  // keep excludeInstansi across event switch (same names often useful)
  rebuildOptions();
  state.loading = false;
  setLoadingUI("");
  setUiBusy(false);
  els.list.classList.remove("loading-state");
  if (fromUrl) {
    state.suppressUrlWrite = true;
    applyUrlToForm(fromUrl);
    applyFilter({ skipUrl: true });
    state.suppressUrlWrite = false;
    writeFiltersToUrl();
  } else {
    applyFilter();
  }
  syncHeaderOffset();
}

async function loadEvent(eventId, { fromUrl, keepFilters, force } = {}) {
  if (state.loading && state.eventId && state.eventId !== eventId) return;
  const ev = state.events.find((e) => e.event_id === eventId);
  if (!ev) throw new Error("event tidak ditemukan");

  state.eventId = eventId;
  $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.id === eventId));
  state.persyaratanFile = ev.persyaratanFile || "";
  state.persyaratanLoading = null;

  const cached = !force ? state.eventCache.get(eventId) : null;
  if (cached) {
    state.rows = cached.rows;
    state.persyaratanMap = cached.persyaratanMap || null;
    applyLoadedEvent(fromUrl);
    return;
  }

  state.loading = true;
  setUiBusy(true);
  state.persyaratanMap = null;
  const sizeHint = ev.bytes || 0;
  const phaseLabel = sizeHint ? `Mengunduh formasi (~${fmtBytes(sizeHint)})` : "Mengunduh formasi";
  els.list.classList.add("loading-state");
  els.list.innerHTML = `<p class="empty">Memuat formasi…</p>`;
  els.more.hidden = true;
  setLoadingUI(phaseLabel, {
    total: sizeHint,
    indeterminate: !sizeHint,
  });
  updateStatus();
  try {
    const rows = await fetchJsonWithProgress(dataUrl(`data/${ev.file}`), phaseLabel, sizeHint);
    state.rows = rows;
    state.eventCache.set(eventId, { rows, persyaratanMap: null });
    setLoadingUI("Menyiapkan filter…", { indeterminate: true });
    updateStatus();
    applyLoadedEvent(fromUrl);
  } catch (err) {
    state.loading = false;
    setLoadingUI("");
    setUiBusy(false);
    updateStatus();
    els.list.classList.remove("loading-state");
    els.list.innerHTML = `<p class="empty">${escapeHtml(err.message || String(err))}</p>`;
    throw err;
  }
}

function bindComboField(name, { onPick, onEnterFree } = {}) {
  const { input, list } = comboEls(name);
  const optionSource = name === "excludeInstansi" ? "instansi" : name;
  input.addEventListener("focus", () => {
    closeAllCombos(list);
    renderComboListFrom(name, optionSource, input.value);
  });
  input.addEventListener("input", () => {
    if (name !== "excludeInstansi") clearExactIfEdited(name);
    renderComboListFrom(name, optionSource, input.value);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      list.hidden = true;
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const first = list.querySelector("li[data-value]");
      if (!list.hidden && first) {
        if (onPick) onPick(first.dataset.value);
        else {
          pickCombo(name, first.dataset.value);
          applyFilter();
        }
      } else if (onEnterFree) {
        onEnterFree(input.value.trim());
      } else {
        state.exact[name] = null;
        list.hidden = true;
        applyFilter();
      }
    }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-value]");
    if (!li) return;
    e.preventDefault();
    if (onPick) onPick(li.dataset.value);
    else {
      pickCombo(name, li.dataset.value);
      applyFilter();
    }
  });
}

function renderComboListFrom(comboName, optionKey, query) {
  const { list } = comboEls(comboName);
  let source = state.options[optionKey] || [];
  if (comboName === "excludeInstansi") {
    source = source.filter((v) => !state.excludeInstansi.has(v));
  }
  const items = filterOptions(source, query);
  if (!items.length) {
    list.innerHTML = `<li class="combo-empty">Tidak ada opsi</li>`;
  } else {
    list.innerHTML = items
      .map(
        (v) =>
          `<li role="option" tabindex="-1" data-value="${escapeAttr(v)}">${escapeHtml(v)}</li>`
      )
      .join("");
  }
  list.hidden = false;
}

function bindCombos() {
  for (const name of ["jabatan", "instansi"]) {
    bindComboField(name);
  }
  // lokasi & pendidikan: suggestion only, always keyword filter
  for (const name of ["lokasi", "pendidikan"]) {
    bindComboField(name, {
      onPick: (value) => {
        const { input, list } = comboEls(name);
        input.value = value;
        list.hidden = true;
        applyFilter();
      },
      onEnterFree: () => {
        comboEls(name).list.hidden = true;
        applyFilter();
      },
    });
  }
  bindComboField("excludeInstansi", {
    onPick: (value) => {
      addExcludeInstansi(value);
      applyFilter();
    },
    onEnterFree: (value) => {
      const hit = state.options.instansi.find((v) => norm(v) === norm(value));
      if (hit) {
        addExcludeInstansi(hit);
        applyFilter();
      }
    },
  });

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest(".combo")) closeAllCombos();
  });
}

async function pollSyncUntilDone() {
  for (let i = 0; i < 180; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    await refreshSyncStatus();
    if (!state.syncing) {
      // reload events + current event data
      await loadEvents();
      return;
    }
  }
}

function bind() {
  els.eventTabs.addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (!b || b.disabled || state.loading) return;
    loadEvent(b.dataset.id, { keepFilters: true });
  });
  els.btnOpenFilters?.addEventListener("click", openFilters);
  els.btnCloseFilters?.addEventListener("click", closeFilters);
  els.filterScrim?.addEventListener("click", closeFilters);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("filters-drawer-open")) closeFilters();
  });
  window.matchMedia("(max-width: 900px)").addEventListener("change", (e) => {
    if (!e.matches) closeFilters();
    placeFiltersForViewport();
    syncHeaderOffset();
  });
  placeFiltersForViewport();
  els.apply.addEventListener("click", () => {
    for (const name of ["jabatan", "instansi"]) clearExactIfEdited(name);
    closeAllCombos();
    applyFilter();
    if (isMobileFilters()) closeFilters();
  });
  els.reset.addEventListener("click", () => {
    for (const id of [
      "qLokasi",
      "qInstansi",
      "qExcludeInstansi",
      "qJabatan",
      "qPendidikan",
      "qJobdesc",
      "qJenis",
      "qDisabilitas",
    ]) {
      els[id].value = "";
    }
    state.exact = { jabatan: null, instansi: null };
    state.excludeInstansi.clear();
    renderExcludeChips();
    closeAllCombos();
    applyFilter();
    if (isMobileFilters()) closeFilters();
  });
  for (const el of [els.qLokasi, els.qPendidikan]) {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        closeAllCombos();
        applyFilter();
      }
    });
  }
  window.addEventListener("popstate", async () => {
    const fromUrl = readFiltersFromUrl();
    const target =
      (fromUrl.eventId && state.events.some((e) => e.event_id === fromUrl.eventId) && fromUrl.eventId) ||
      state.eventId;
    if (target !== state.eventId) await loadEvent(target, { fromUrl });
    else {
      state.suppressUrlWrite = true;
      applyUrlToForm(fromUrl);
      applyFilter({ skipUrl: true });
      state.suppressUrlWrite = false;
    }
  });
  els.btnSync.addEventListener("click", () => {
    els.syncMsg.textContent = "";
    els.syncPin.value = "";
    els.syncDialog.showModal();
    els.syncPin.focus();
  });
  els.syncCancel.addEventListener("click", () => els.syncDialog.close());
  els.syncForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pin = els.syncPin.value;
    els.syncMsg.textContent = "Mengirim…";
    els.syncSubmit.disabled = true;
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        els.syncMsg.textContent = j.error || `Gagal (${res.status})`;
        return;
      }
      els.syncMsg.textContent = "Sync dimulai. Tunggu, halaman akan reload data…";
      state.syncing = true;
      updateSyncInfo();
      els.syncDialog.close();
      pollSyncUntilDone();
    } catch (err) {
      els.syncMsg.textContent = err.message || String(err);
    } finally {
      els.syncSubmit.disabled = false;
    }
  });
  els.excludeChips.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-remove]");
    if (!btn) return;
    removeExcludeInstansi(btn.dataset.remove);
    applyFilter();
  });
  els.qJobdesc.addEventListener("keydown", (e) => {
    if (e.key === "Enter") applyFilter();
  });
  els.qJenis.addEventListener("change", applyFilter);
  els.qDisabilitas.addEventListener("change", applyFilter);
  els.more.addEventListener("click", () => {
    state.page += 1;
    renderList(false);
  });
  els.list.addEventListener("click", (e) => {
    const c = e.target.closest(".card");
    if (c) openDetail(c.dataset.id);
  });
  els.list.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const c = e.target.closest(".card");
      if (c) openDetail(c.dataset.id);
    }
  });
  els.detailClose.addEventListener("click", () => els.detail.close());
  els.btnReloadData?.addEventListener("click", () => {
    hideUpdateBanner();
    state.eventCache.clear();
    location.reload();
  });
  els.btnDismissUpdate?.addEventListener("click", () => hideUpdateBanner({ dismiss: true }));
  bindCombos();
  syncHeaderOffset();
  window.addEventListener("resize", syncHeaderOffset);
  startUpdatePolling();
}

bind();
loadEvents().catch((err) => {
  els.status.textContent = String(err.message || err);
  console.error(err);
});
