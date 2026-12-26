(() => {
  "use strict";

const CFG = window.RYUGA_CONFIG || {};
const supaUrl = String(CFG.SUPABASE_URL || "").trim();
const supaKey = String(CFG.SUPABASE_ANON_KEY || "").trim();
const isConfigured =
  supaUrl.startsWith("https://") &&
  supaKey.length > 0 &&
  !supaUrl.includes("YOUR_SUPABASE_URL") &&
  !supaKey.includes("YOUR_SUPABASE_ANON_KEY");

const sb = isConfigured
  ? window.supabase.createClient(supaUrl, supaKey)
  : null;

  const state = {
    user: null,
    profile: null,
    settings: {
      announcement_text: "",
      announcement_enabled: false,
      announcement_type: "gold",
      maintenance_mode: false,
      registration_open: true,
      price_1d: 1,
      price_3d: 2,
      price_7d: 5,
      price_30d: 15,
      price_extend_per_day: 1
    },
    keys: [],
    users: [],
    logs: [],
    selectedGenDays: 1,
    selectedExtDays: 1,
    selectedKeyId: null,
    latestBatch: [],
    creditTargetId: null,
    confirmCallback: null,
    realtimeChannel: null
  };

  const VIEW_META = {
    "view-overview": ["Ringkasan", "Status lisensi dan performa panel"],
    "view-generate": ["Generate Key", "Buat license key baru atau batch massal"],
    "view-key-control": ["Extend & Revoke", "Panel khusus perpanjangan, pencabutan, dan reset HWID"],
    "view-keys": ["Direktori Key", "Cari, filter, dan kelola seluruh lisensi"],
    "view-users": ["Member & Kredit", "Moderasi akun dan saldo kredit pengguna"],
    "view-command": ["Command Center", "Kontrol pengumuman global, mode sistem, dan harga"],
    "view-logs": ["Audit Log", "Histori keamanan setiap aktivitas panel"],
    "view-export": ["Export & API", "Backup CSV/JSON dan integrasi verifikasi client"]
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function toast(message, type = "info") {
    const box = $("toast-container");
    const el = document.createElement("div");
    el.className = `toast toast-${type}`;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function showAuthFeedback(message, isError = true) {
    const el = $("auth-feedback");
    el.textContent = message;
    el.className = `feedback ${isError ? "feedback-error" : "feedback-success"}`;
    el.classList.remove("hidden");
  }

  function clearAuthFeedback() {
    $("auth-feedback").classList.add("hidden");
  }

  function isAdmin() {
    return state.profile?.role === "admin";
  }

  function calcCost(days) {
    if (isAdmin()) return 0;
    const s = state.settings;
    if (days === 1) return s.price_1d;
    if (days === 3) return s.price_3d;
    if (days === 7) return s.price_7d;
    if (days === 30) return s.price_30d;
    return Math.max(1, days * s.price_extend_per_day);
  }

  function getComputedStatus(lic) {
    if (lic.status === "revoked") return "revoked";
    const diff = new Date(lic.expires_at).getTime() - Date.now();
    if (diff <= 0) return "expired";
    if (diff <= 86400 * 1000) return "expiring";
    return "active";
  }

  function statusBadgeHtml(st) {
    const map = {
      active: ["ACTIVE", "badge-active"],
      expiring: ["EXPIRING", "badge-expiring"],
      expired: ["EXPIRED", "badge-expired"],
      revoked: ["REVOKED", "badge-revoked"]
    };
    const [label, cls] = map[st] || ["UNKNOWN", "badge-expired"];
    return `<span class="badge ${cls}">${label}</span>`;
  }

  function formatDate(iso) {
    if (!iso) return "-";
    const d = new Date(iso);
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatRemaining(iso, st) {
    if (st === "revoked") return "Dicabut";
    const diff = new Date(iso).getTime() - Date.now();
    if (diff <= 0) return "Kedaluwarsa";
    const mins = Math.floor(diff / 60000);
    const days = Math.floor(mins / 1440);
    const hrs = Math.floor((mins % 1440) / 60);
    const remM = mins % 60;
    if (days > 0) return `${days}h ${hrs}j`;
    if (hrs > 0) return `${hrs}j ${remM}m`;
    return `${remM} menit`;
  }

  function getOwnerEmail(ownerId) {
    if (!ownerId) return "-";
    const u = state.users.find((x) => x.id === ownerId);
    if (u) return u.email;
    if (state.profile && state.profile.id === ownerId) return state.profile.email;
    return ownerId.slice(0, 8);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Berhasil disalin ke clipboard.", "success");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("Berhasil disalin ke clipboard.", "success");
    }
  }

  function downloadFile(content, filename, mime = "text/plain;charset=utf-8") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function toCsv(rows, columns) {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = columns.map((c) => esc(c.label)).join(",");
    const body = rows.map((r) => columns.map((c) => esc(c.get(r))).join(","));
    return [head, ...body].join("\n");
  }

  /* Modal Helpers */
  function openConfirm({ title, message, okLabel = "Lanjutkan", danger = false, inputLabel = null, inputPlaceholder = "", inputType = "text", defaultVal = "" }, onConfirm) {
    $("confirm-title").textContent = title;
    $("confirm-message").textContent = message;
    const okBtn = $("confirm-ok-btn");
    okBtn.textContent = okLabel;
    okBtn.className = danger ? "btn btn-danger" : "btn btn-gold";

    const wrap = $("confirm-input-wrap");
    const inp = $("confirm-input");
    if (inputLabel) {
      $("confirm-input-label").textContent = inputLabel;
      inp.type = inputType;
      inp.placeholder = inputPlaceholder;
      inp.value = defaultVal;
      wrap.classList.remove("hidden");
    } else {
      wrap.classList.add("hidden");
    }

    state.confirmCallback = onConfirm;
    $("modal-confirm").classList.remove("hidden");
    if (inputLabel) setTimeout(() => inp.focus(), 60);
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
    if (id === "modal-confirm") state.confirmCallback = null;
  }

  /* View Switching */
  function switchView(viewId) {
    if (["view-users", "view-command", "view-logs", "view-export"].includes(viewId) && !isAdmin()) {
      viewId = "view-overview";
    }
    document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
    const target = $(viewId);
    if (target) target.classList.remove("hidden");

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewId);
    });

    const [t, s] = VIEW_META[viewId] || ["Console", ""];
    $("topbar-title").textContent = t;
    $("topbar-subtitle").textContent = s;

    // Close mobile drawer
    $("sidebar").classList.remove("open");
    $("sidebar-overlay").classList.add("hidden");

    if (viewId === "view-overview") drawStatusChart();
  }

  /* Data Loading */
  async function loadPublicSettings() {
    if (!sb) return;
    const { data } = await sb.from("app_settings").select("*").eq("id", 1).maybeSingle();
    if (data) {
      state.settings = { ...state.settings, ...data };
      applySettingsUI();
    }
  }

  function applySettingsUI() {
    const s = state.settings;
    $("auth-maintenance-note").classList.toggle("hidden", !s.maintenance_mode);
    $("reg-locked-note").classList.toggle("hidden", s.registration_open);
    $("reg-submit").disabled = !s.registration_open;

    const ann = $("announcement-bar");
    if (s.announcement_enabled && s.announcement_text) {
      ann.className = `banner banner-${s.announcement_type || "gold"}`;
      $("announcement-text").textContent = s.announcement_text;
      ann.classList.remove("hidden");
    } else {
      ann.classList.add("hidden");
    }

    $("maintenance-banner").classList.toggle("hidden", !(s.maintenance_mode && !isAdmin()));

    // Update dynamic preset cost labels
    [1, 3, 7, 30].forEach((d) => {
      const c = isAdmin() ? "GRATIS" : `${calcCost(d)} Kredit`;
      document.querySelectorAll(`[data-cost-label="${d}"]`).forEach((el) => (el.textContent = c));
      document.querySelectorAll(`[data-ext-cost="${d}"]`).forEach((el) => (el.textContent = c));
    });

    // Populate Command Center inputs
    $("set-announcement").value = s.announcement_text || "";
    $("set-ann-type").value = s.announcement_type || "gold";
    $("set-ann-enabled").checked = !!s.announcement_enabled;
    $("set-maintenance").checked = !!s.maintenance_mode;
    $("set-reg-open").checked = !!s.registration_open;
    $("set-p1").value = s.price_1d;
    $("set-p3").value = s.price_3d;
    $("set-p7").value = s.price_7d;
    $("set-p30").value = s.price_30d;
    $("set-pext").value = s.price_extend_per_day;

    updateGenPreview();
    updateExtendPreview();
  }

  async function loadDashboardData() {
    if (!sb || !state.profile) return;
    await loadPublicSettings();

    const { data: profRes } = await sb.rpc("ensure_my_profile");
    if (profRes?.success && profRes.profile) {
      state.profile = profRes.profile;
    }

    const keysQuery = sb.from("licenses").select("*").order("created_at", { ascending: false }).limit(500);
    const { data: keysData, error: keysErr } = await keysQuery;
    if (keysErr) toast("Gagal memuat data lisensi: " + keysErr.message, "error");
    state.keys = keysData || [];

    if (isAdmin()) {
      const [{ data: usersData }, { data: logsData }] = await Promise.all([
        sb.from("profiles").select("*").order("created_at", { ascending: false }),
        sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200)
      ]);
      state.users = usersData || [];
      state.logs = logsData || [];
    } else {
      state.users = [];
      state.logs = [];
    }

    renderAll();
  }

  function setupRealtime() {
    if (!sb || state.realtimeChannel) return;
    state.realtimeChannel = sb
      .channel("ryuga-settings-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "app_settings" }, () => {
        loadPublicSettings();
      })
      .subscribe();
  }

  /* Auth & Session */
  async function enterApp() {
    const { data, error } = await sb.rpc("ensure_my_profile");
    if (error || !data?.success) {
      await sb.auth.signOut();
      showAuthFeedback(data?.message || error?.message || "Gagal memuat profil akun.");
      return;
    }

    state.profile = data.profile;
    $("auth-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");

    const admin = isAdmin();
    document.querySelectorAll(".admin-only").forEach((el) => el.classList.toggle("hidden", !admin));

    $("gen-qty").max = admin ? 50 : 10;
    $("gen-title").textContent = admin ? "Bulk & Single Key Generator" : "Generate License Key";
    $("gen-subtitle").textContent = admin
      ? "Cetak hingga 50 key per batch dengan prefix & durasi kustom tanpa potong kredit"
      : "Pilih paket durasi dan buat lisensi secara instan dengan saldo kredit Anda";
    $("keys-dir-title").textContent = admin ? "Direktori Global License Key" : "License Key Saya";

    renderHeaderIdentity();
    renderApiSnippet();
    setupRealtime();
    await loadDashboardData();
  }

  function renderHeaderIdentity() {
    const p = state.profile;
    $("user-badge-name").textContent = p?.full_name || p?.email || "Member";
    $("user-badge-role").textContent = isAdmin() ? "ADMINISTRATOR" : "MEMBER";
    $("topbar-credits").textContent = isAdmin() ? "UNLIMITED ADMIN" : `${p?.credits ?? 0} Kredit`;
  }

  /* Renderers */
  function renderAll() {
    renderHeaderIdentity();
    applySettingsUI();
    renderOverview();
    renderKeysDirectory();
    populateControlSelect();
    if (state.selectedKeyId) renderControlDetail(state.selectedKeyId);
    if (isAdmin()) {
      renderUsersTable();
      renderLogsTable();
    }
  }

  function renderOverview() {
    let active = 0, expiring = 0, expired = 0, revoked = 0;
    state.keys.forEach((k) => {
      const st = getComputedStatus(k);
      if (st === "active") active++;
      else if (st === "expiring") { active++; expiring++; }
      else if (st === "expired") expired++;
      else if (st === "revoked") revoked++;
    });

    const cards = isAdmin()
      ? [
          { label: "Total Lisensi", val: state.keys.length, sub: `${revoked} dicabut`, cls: "kpi-gold" },
          { label: "Key Aktif", val: active, sub: `${expiring} habis < 24 jam`, cls: "kpi-emerald" },
          { label: "Total Member", val: state.users.length, sub: `${state.users.filter((u) => u.is_banned).length} dibatasi`, cls: "" },
          { label: "Total Kredit Beredar", val: state.users.reduce((a, b) => a + (b.credits || 0), 0), sub: "Saldo seluruh akun", cls: "kpi-amber" }
        ]
      : [
          { label: "Saldo Kredit", val: state.profile?.credits ?? 0, sub: "Siap digunakan", cls: "kpi-gold" },
          { label: "Key Aktif", val: active, sub: `${expiring} habis < 24 jam`, cls: "kpi-emerald" },
          { label: "Total Key Saya", val: state.keys.length, sub: `${expired} kedaluwarsa`, cls: "" },
          { label: "Key Di-revoke", val: revoked, sub: "Nonaktif permanen", cls: "kpi-danger" }
        ];

    $("kpi-grid").innerHTML = cards
      .map(
        (c) => `
      <div class="kpi-card ${c.cls}">
        <div class="kpi-label">${escapeHtml(c.label)}</div>
        <div class="kpi-val">${escapeHtml(c.val)}</div>
        <div class="kpi-sub">${escapeHtml(c.sub)}</div>
      </div>`
      )
      .join("");

    // Recent 5 keys
    const recent = state.keys.slice(0, 5);
    if (!recent.length) {
      $("recent-keys-wrap").innerHTML = `<div class="empty-state">Belum ada license key yang dibuat.</div>`;
    } else {
      $("recent-keys-wrap").innerHTML = buildKeysTableHtml(recent, true);
    }

    drawStatusChart();
  }

  function drawStatusChart() {
    const canvas = $("status-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(260, rect.width);
    const h = 190;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const counts = { active: 0, expiring: 0, expired: 0, revoked: 0 };
    state.keys.forEach((k) => counts[getComputedStatus(k)]++);
    const items = [
      { label: "Active", val: counts.active, color: "#34d399" },
      { label: "Expiring", val: counts.expiring, color: "#f5b942" },
      { label: "Expired", val: counts.expired, color: "#94a3b8" },
      { label: "Revoked", val: counts.revoked, color: "#f87171" }
    ];
    const maxVal = Math.max(1, ...items.map((i) => i.val));
    const padX = 24;
    const padTop = 28;
    const padBot = 34;
    const chartH = h - padTop - padBot;
    const slotW = (w - padX * 2) / items.length;
    const barW = Math.min(54, slotW * 0.56);

    ctx.strokeStyle = "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, padTop + chartH);
    ctx.lineTo(w - padX, padTop + chartH);
    ctx.stroke();

    items.forEach((it, idx) => {
      const cx = padX + slotW * idx + slotW / 2;
      const barH = Math.max(4, (it.val / maxVal) * chartH);
      const y = padTop + chartH - barH;
      const x = cx - barW / 2;

      ctx.fillStyle = it.color;
      ctx.globalAlpha = 0.86;
      ctx.beginPath();
      ctx.roundRect(x, y, barW, barH, [8, 8, 0, 0]);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = "#f4f2ec";
      ctx.font = "600 13px Plus Jakarta Sans, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(it.val), cx, y - 8);

      ctx.fillStyle = "#98a0b2";
      ctx.font = "500 11px Plus Jakarta Sans, sans-serif";
      ctx.fillText(it.label, cx, h - 12);
    });
  }

  function buildKeysTableHtml(list, compact = false) {
    const admin = isAdmin();
    return `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>License Key</th>
              <th>Status</th>
              ${admin && !compact ? "<th>Pemilik</th>" : ""}
              <th>Sisa Waktu</th>
              ${!compact ? "<th>HWID</th>" : ""}
              ${!compact ? "<th>Catatan</th>" : ""}
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${list
              .map((k) => {
                const st = getComputedStatus(k);
                const devices = Array.isArray(k.bound_devices) ? k.bound_devices.length : 0;
                return `
                  <tr>
                    <td><span class="mono" style="color:var(--gold-bright)">${escapeHtml(k.license_key)}</span></td>
                    <td>${statusBadgeHtml(st)}</td>
                    ${admin && !compact ? `<td class="muted small">${escapeHtml(getOwnerEmail(k.owner_id))}</td>` : ""}
                    <td>
                      <div>${escapeHtml(formatRemaining(k.expires_at, st))}</div>
                      <div class="muted small mono">${escapeHtml(formatDate(k.expires_at))}</div>
                    </td>
                    ${!compact ? `<td class="mono muted">${devices} / ${k.max_devices}</td>` : ""}
                    ${!compact ? `<td class="muted small">${escapeHtml(k.note || "-")}</td>` : ""}
                    <td>
                      <div class="actions-cell">
                        <button type="button" class="btn btn-ghost btn-sm" data-copy-key="${escapeHtml(k.license_key)}">Salin</button>
                        <button type="button" class="btn btn-gold-outline btn-sm" data-manage-key="${escapeHtml(k.id)}">Kelola</button>
                      </div>
                    </td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderKeysDirectory() {
    const q = ($("keys-search").value || "").trim().toLowerCase();
    const sf = $("keys-status-filter").value;

    const filtered = state.keys.filter((k) => {
      const st = getComputedStatus(k);
      if (sf !== "all" && st !== sf) return false;
      if (!q) return true;
      const hay = `${k.license_key} ${k.note || ""} ${getOwnerEmail(k.owner_id)}`.toLowerCase();
      return hay.includes(q);
    });

    $("keys-dir-count").textContent = `${filtered.length} dari ${state.keys.length} lisensi`;
    $("keys-table-wrap").innerHTML = filtered.length
      ? buildKeysTableHtml(filtered, false)
      : `<div class="empty-state">Tidak ada license key yang sesuai filter.</div>`;
  }

  function populateControlSelect() {
    const sel = $("ctrl-key-select");
    const prev = sel.value;
    sel.innerHTML =
      `<option value="">-- Pilih license key (${state.keys.length}) --</option>` +
      state.keys
        .map((k) => {
          const st = getComputedStatus(k).toUpperCase();
          return `<option value="${escapeHtml(k.id)}">${escapeHtml(k.license_key)} [${st}]</option>`;
        })
        .join("");
    if (prev && state.keys.some((k) => k.id === prev)) sel.value = prev;
  }

  function renderControlDetail(keyId) {
    const lic = state.keys.find((k) => k.id === keyId);
    if (!lic) {
      $("ctrl-empty").classList.remove("hidden");
      $("ctrl-workspace").classList.add("hidden");
      state.selectedKeyId = null;
      return;
    }

    state.selectedKeyId = lic.id;
    $("ctrl-key-select").value = lic.id;
    $("ctrl-search-input").value = lic.license_key;
    $("ctrl-empty").classList.add("hidden");
    $("ctrl-workspace").classList.remove("hidden");

    const st = getComputedStatus(lic);
    $("ctrl-key-text").textContent = lic.license_key;
    const badge = $("ctrl-status-badge");
    badge.outerHTML = `<span id="ctrl-status-badge" class="badge badge-${st}">${st.toUpperCase()}</span>`;

    $("ctrl-owner").textContent = getOwnerEmail(lic.owner_id);
    $("ctrl-expiry").textContent = formatDate(lic.expires_at);
    $("ctrl-remaining").textContent = formatRemaining(lic.expires_at, st);
    const devCount = Array.isArray(lic.bound_devices) ? lic.bound_devices.length : 0;
    $("ctrl-hwid").textContent = `${devCount} / ${lic.max_devices}`;

    const reasonWrap = $("ctrl-revoke-reason-wrap");
    if (st === "revoked" && lic.revoke_reason) {
      $("ctrl-revoke-reason").textContent = lic.revoke_reason;
      reasonWrap.classList.remove("hidden");
    } else {
      reasonWrap.classList.add("hidden");
    }

    // Revoked key extend allowed only for Admin
    $("ctrl-extend-btn").disabled = st === "revoked" && !isAdmin();
    $("ctrl-revoke-btn").disabled = st === "revoked";
    $("ctrl-restore-btn").classList.toggle("hidden", !(isAdmin() && st === "revoked"));

    updateExtendPreview();
  }

  function renderUsersTable() {
    const q = ($("users-search").value || "").trim().toLowerCase();
    const rf = $("users-role-filter").value;

    const filtered = state.users.filter((u) => {
      if (rf === "banned" && !u.is_banned) return false;
      if ((rf === "admin" || rf === "member") && u.role !== rf) return false;
      if (!q) return true;
      return `${u.full_name} ${u.email}`.toLowerCase().includes(q);
    });

    $("users-count-label").textContent = `${filtered.length} dari ${state.users.length} akun`;

    if (!filtered.length) {
      $("users-table-wrap").innerHTML = `<div class="empty-state">Tidak ada member yang ditemukan.</div>`;
      return;
    }

    $("users-table-wrap").innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Pengguna</th>
              <th>Role</th>
              <th>Kredit</th>
              <th>Key Dimiliki</th>
              <th>Status</th>
              <th>Aksi Admin</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((u) => {
                const owned = state.keys.filter((k) => k.owner_id === u.id).length;
                const isSelf = u.id === state.profile.id;
                return `
                  <tr>
                    <td>
                      <div style="font-weight:600">${escapeHtml(u.full_name)}</div>
                      <div class="muted small">${escapeHtml(u.email)}</div>
                    </td>
                    <td><span class="badge ${u.role === "admin" ? "badge-gold" : "badge-expired"}">${escapeHtml(u.role)}</span></td>
                    <td class="mono" style="color:var(--gold-bright);font-weight:600">${u.credits}</td>
                    <td class="mono muted">${owned}</td>
                    <td>${u.is_banned ? '<span class="badge badge-revoked">BANNED</span>' : '<span class="badge badge-active">AKTIF</span>'}</td>
                    <td>
                      <div class="actions-cell">
                        <button type="button" class="btn btn-gold-outline btn-sm" data-credit-user="${escapeHtml(u.id)}">Kredit</button>
                        ${
                          isSelf
                            ? `<span class="muted small">Akun Anda</span>`
                            : `
                          <button type="button" class="btn btn-ghost btn-sm" data-toggle-role="${escapeHtml(u.id)}">${u.role === "admin" ? "Turunkan" : "Jadikan Admin"}</button>
                          <button type="button" class="btn ${u.is_banned ? "btn-emerald" : "btn-danger-outline"} btn-sm" data-toggle-ban="${escapeHtml(u.id)}">${u.is_banned ? "Unban" : "Ban"}</button>`
                        }
                      </div>
                    </td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderLogsTable() {
    const q = ($("logs-search").value || "").trim().toLowerCase();
    const af = $("logs-action-filter").value;

    const filtered = state.logs.filter((l) => {
      if (af !== "all" && !l.action.includes(af)) return false;
      if (!q) return true;
      return `${l.actor_email} ${l.action} ${l.target} ${JSON.stringify(l.details)}`.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      $("logs-table-wrap").innerHTML = `<div class="empty-state">Belum ada log aktivitas yang sesuai.</div>`;
      return;
    }

    $("logs-table-wrap").innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Aktor</th>
              <th>Aksi</th>
              <th>Target</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (l) => `
              <tr>
                <td class="mono small muted">${escapeHtml(formatDate(l.created_at))}</td>
                <td class="small">${escapeHtml(l.actor_email)}</td>
                <td><span class="badge badge-gold">${escapeHtml(l.action)}</span></td>
                <td class="mono small">${escapeHtml(l.target)}</td>
                <td class="mono small muted">${escapeHtml(JSON.stringify(l.details || {}))}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderApiSnippet() {
    const url = CFG.SUPABASE_URL || "YOUR_SUPABASE_URL";
    const key = CFG.SUPABASE_ANON_KEY || "YOUR_SUPABASE_ANON_KEY";
    $("api-snippet-box").textContent = `// Verifikasi lisensi dari client / mod (JS Fetch)
const res = await fetch("${url}/rest/v1/rpc/verify_license", {
  method: "POST",
  headers: {
    "apikey": "${key}",
    "Authorization": "Bearer ${key}",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    p_license_key: "RYUGA-XXXX-XXXX-XXXX",
    p_hwid: "DEVICE_UNIQUE_ID"
  })
});
const result = await res.json();
// result => { valid: true/false, reason, expires_at, remaining_seconds }`;
  }

  /* Previews */
  function updateGenPreview() {
    const customDays = parseInt($("gen-custom-days").value, 10);
    const days = isAdmin() && customDays >= 1 ? customDays : state.selectedGenDays;
    const qty = Math.max(1, parseInt($("gen-qty").value, 10) || 1);
    const cost = calcCost(days) * qty;
    $("gen-cost-preview").textContent = isAdmin() ? "GRATIS (Admin)" : `${cost} Kredit`;
    const exp = new Date(Date.now() + days * 86400000);
    $("gen-expiry-preview").textContent = formatDate(exp.toISOString());
  }

  function updateExtendPreview() {
    const customExt = parseInt($("ext-custom-days").value, 10);
    const days = isAdmin() && customExt >= 1 ? customExt : state.selectedExtDays;
    $("ext-cost-preview").textContent = isAdmin() ? "GRATIS (Admin)" : `${calcCost(days)} Kredit`;

    const lic = state.keys.find((k) => k.id === state.selectedKeyId);
    if (lic) {
      const base = Math.max(new Date(lic.expires_at).getTime(), Date.now());
      $("ext-new-expiry").textContent = formatDate(new Date(base + days * 86400000).toISOString());
    } else {
      $("ext-new-expiry").textContent = "-";
    }
  }

  /* Actions */
  async function handleGenerate(e) {
    e.preventDefault();
    const customDays = parseInt($("gen-custom-days").value, 10);
    const days = isAdmin() && customDays >= 1 ? customDays : state.selectedGenDays;
    const qty = parseInt($("gen-qty").value, 10) || 1;
    const prefix = ($("gen-prefix").value || "RYUGA").trim();
    const note = ($("gen-note").value || "").trim();
    const maxDev = parseInt($("gen-max-devices").value, 10) || 1;

    const btn = $("gen-submit-btn");
    btn.disabled = true;
    btn.textContent = "Memproses...";

    const { data, error } = await sb.rpc("generate_keys", {
      p_duration_days: days,
      p_quantity: qty,
      p_prefix: prefix,
      p_note: note,
      p_max_devices: maxDev
    });

    btn.disabled = false;
    btn.textContent = "Generate Sekarang";

    if (error || !data?.success) {
      toast(data?.message || error?.message || "Gagal membuat license key.", "error");
      return;
    }

    state.latestBatch = data.keys || [];
    $("gen-output-box").value = state.latestBatch.map((k) => k.license_key).join("\n");
    $("copy-latest-btn").disabled = !state.latestBatch.length;
    $("dl-latest-btn").disabled = !state.latestBatch.length;
    toast(data.message, "success");
    await loadDashboardData();
  }

  async function handleExtendSelected() {
    if (!state.selectedKeyId) return;
    const customExt = parseInt($("ext-custom-days").value, 10);
    const days = isAdmin() && customExt >= 1 ? customExt : state.selectedExtDays;
    const lic = state.keys.find((k) => k.id === state.selectedKeyId);
    const costText = isAdmin() ? "tanpa memotong kredit" : `dengan biaya ${calcCost(days)} kredit`;

    openConfirm(
      {
        title: "Konfirmasi Extend Key",
        message: `Perpanjang ${lic?.license_key} selama +${days} hari ${costText}?`,
        okLabel: "Perpanjang"
      },
      async () => {
        const { data, error } = await sb.rpc("extend_key", {
          p_key_id: state.selectedKeyId,
          p_add_days: days
        });
        if (error || !data?.success) {
          toast(data?.message || error?.message || "Gagal memperpanjang key.", "error");
          return;
        }
        toast(data.message, "success");
        await loadDashboardData();
      }
    );
  }

  async function handleRevokeSelected() {
    if (!state.selectedKeyId) return;
    const lic = state.keys.find((k) => k.id === state.selectedKeyId);
    const reason = ($("ctrl-reason-input").value || "Dicabut melalui panel").trim();

    openConfirm(
      {
        title: "Revoke License Key",
        message: `Key ${lic?.license_key} akan langsung dinonaktifkan dan tidak bisa dipakai. Lanjutkan?`,
        okLabel: "Ya, Revoke",
        danger: true
      },
      async () => {
        const { data, error } = await sb.rpc("revoke_key", {
          p_key_id: state.selectedKeyId,
          p_reason: reason
        });
        if (error || !data?.success) {
          toast(data?.message || error?.message || "Gagal revoke key.", "error");
          return;
        }
        $("ctrl-reason-input").value = "";
        toast(data.message, "success");
        await loadDashboardData();
      }
    );
  }

  async function handleRestoreSelected() {
    if (!state.selectedKeyId) return;
    const { data, error } = await sb.rpc("restore_key", { p_key_id: state.selectedKeyId });
    if (error || !data?.success) {
      toast(data?.message || error?.message || "Gagal memulihkan key.", "error");
      return;
    }
    toast(data.message, "success");
    await loadDashboardData();
  }

  async function handleResetHwidSelected() {
    if (!state.selectedKeyId) return;
    const { data, error } = await sb.rpc("reset_key_hwid", { p_key_id: state.selectedKeyId });
    if (error || !data?.success) {
      toast(data?.message || error?.message || "Gagal reset HWID.", "error");
      return;
    }
    toast(data.message, "success");
    await loadDashboardData();
  }

  async function handleDeleteSelected() {
    if (!state.selectedKeyId) return;
    const lic = state.keys.find((k) => k.id === state.selectedKeyId);
    openConfirm(
      {
        title: "Hapus Permanen",
        message: `Tindakan ini menghapus ${lic?.license_key} secara permanen dari database.`,
        okLabel: "Hapus Permanen",
        danger: true
      },
      async () => {
        const { data, error } = await sb.rpc("delete_key", { p_key_id: state.selectedKeyId });
        if (error || !data?.success) {
          toast(data?.message || error?.message || "Gagal menghapus key.", "error");
          return;
        }
        state.selectedKeyId = null;
        toast(data.message, "success");
        await loadDashboardData();
      }
    );
  }

  /* Exports */
  function handleExport(kind) {
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === "keys-csv") {
      const csv = toCsv(state.keys, [
        { label: "license_key", get: (k) => k.license_key },
        { label: "status", get: (k) => getComputedStatus(k) },
        { label: "owner", get: (k) => getOwnerEmail(k.owner_id) },
        { label: "duration_days", get: (k) => k.duration_days },
        { label: "max_devices", get: (k) => k.max_devices },
        { label: "expires_at", get: (k) => k.expires_at },
        { label: "note", get: (k) => k.note },
        { label: "revoke_reason", get: (k) => k.revoke_reason || "" }
      ]);
      downloadFile(csv, `ryugaxmods-keys-${stamp}.csv`, "text/csv;charset=utf-8");
    } else if (kind === "keys-json") {
      downloadFile(JSON.stringify(state.keys, null, 2), `ryugaxmods-keys-${stamp}.json`, "application/json");
    } else if (kind === "users-csv") {
      const csv = toCsv(state.users, [
        { label: "full_name", get: (u) => u.full_name },
        { label: "email", get: (u) => u.email },
        { label: "role", get: (u) => u.role },
        { label: "credits", get: (u) => u.credits },
        { label: "is_banned", get: (u) => u.is_banned },
        { label: "created_at", get: (u) => u.created_at }
      ]);
      downloadFile(csv, `ryugaxmods-users-${stamp}.csv`, "text/csv;charset=utf-8");
    } else if (kind === "users-json") {
      downloadFile(JSON.stringify(state.users, null, 2), `ryugaxmods-users-${stamp}.json`, "application/json");
    } else if (kind === "logs-csv") {
      const csv = toCsv(state.logs, [
        { label: "created_at", get: (l) => l.created_at },
        { label: "actor_email", get: (l) => l.actor_email },
        { label: "action", get: (l) => l.action },
        { label: "target", get: (l) => l.target },
        { label: "details", get: (l) => JSON.stringify(l.details) }
      ]);
      downloadFile(csv, `ryugaxmods-audit-${stamp}.csv`, "text/csv;charset=utf-8");
    } else if (kind === "logs-json") {
      downloadFile(JSON.stringify(state.logs, null, 2), `ryugaxmods-audit-${stamp}.json`, "application/json");
    }
    toast("File export berhasil diunduh.", "success");
  }

  /* Bind Events */
  function bindEvents() {
    // Password reveal toggles
    document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = $(btn.dataset.togglePass);
        inp.type = inp.type === "password" ? "text" : "password";
      });
    });

    // Auth tabs
    $("tab-login").addEventListener("click", () => {
      clearAuthFeedback();
      $("tab-login").classList.add("active");
      $("tab-register").classList.remove("active");
      $("login-form").classList.remove("hidden");
      $("register-form").classList.add("hidden");
    });
    $("tab-register").addEventListener("click", () => {
      clearAuthFeedback();
      $("tab-register").classList.add("active");
      $("tab-login").classList.remove("active");
      $("register-form").classList.remove("hidden");
      $("login-form").classList.add("hidden");
    });

    // Login
    $("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return showAuthFeedback("Isi SUPABASE_URL dan SUPABASE_ANON_KEY terlebih dahulu di config.js.");
      clearAuthFeedback();
      const btn = $("login-submit");
      btn.disabled = true;
      btn.textContent = "Memverifikasi...";

      const { error } = await sb.auth.signInWithPassword({
        email: $("login-email").value.trim(),
        password: $("login-password").value
      });

      btn.disabled = false;
      btn.textContent = "Masuk ke Console";

      if (error) return showAuthFeedback(error.message);
      await enterApp();
    });

    // Register
    $("register-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!sb) return showAuthFeedback("Isi SUPABASE_URL dan SUPABASE_ANON_KEY terlebih dahulu di config.js.");
      if (!state.settings.registration_open) return showAuthFeedback("Pendaftaran sedang ditutup oleh Administrator.");
      clearAuthFeedback();
      const btn = $("reg-submit");
      btn.disabled = true;
      btn.textContent = "Mendaftarkan...";

      const { data, error } = await sb.auth.signUp({
        email: $("reg-email").value.trim(),
        password: $("reg-password").value,
        options: {
          data: { full_name: $("reg-name").value.trim() }
        }
      });

      btn.disabled = false;
      btn.textContent = "Buat Akun Member";

      if (error) return showAuthFeedback(error.message);
      if (data.session) {
        await enterApp();
      } else {
        showAuthFeedback("Pendaftaran berhasil. Periksa email verifikasi Anda atau nonaktifkan 'Confirm email' di Supabase Auth agar akun langsung aktif.", false);
      }
    });

    // Sidebar controls
    $("sidebar-collapse-btn").addEventListener("click", () => {
      $("sidebar").classList.toggle("collapsed");
    });
    $("mobile-menu-btn").addEventListener("click", () => {
      $("sidebar").classList.add("open");
      $("sidebar-overlay").classList.remove("hidden");
    });
    $("sidebar-overlay").addEventListener("click", () => {
      $("sidebar").classList.remove("open");
      $("sidebar-overlay").classList.add("hidden");
    });

    // Nav items & Quick jumps
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    document.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.jump));
    });

    $("refresh-btn").addEventListener("click", async () => {
      await loadDashboardData();
      toast("Data berhasil disegarkan.", "info");
    });

    $("logout-btn").addEventListener("click", async () => {
      if (state.realtimeChannel) {
        await sb.removeChannel(state.realtimeChannel);
        state.realtimeChannel = null;
      }
      await sb.auth.signOut();
      state.profile = null;
      state.keys = [];
      state.users = [];
      state.logs = [];
      state.selectedKeyId = null;
      $("app-view").classList.add("hidden");
      $("auth-view").classList.remove("hidden");
      clearAuthFeedback();
    });

    // Generate presets
    document.querySelectorAll("#duration-presets .preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#duration-presets .preset-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.selectedGenDays = parseInt(btn.dataset.days, 10);
        $("gen-custom-days").value = "";
        updateGenPreview();
      });
    });
    $("gen-custom-days").addEventListener("input", updateGenPreview);
    $("gen-qty").addEventListener("input", updateGenPreview);
    $("generate-form").addEventListener("submit", handleGenerate);

    $("copy-latest-btn").addEventListener("click", () => {
      copyText($("gen-output-box").value);
    });
    $("dl-latest-btn").addEventListener("click", () => {
      downloadFile($("gen-output-box").value, `ryugaxmods-batch-${Date.now()}.txt`);
    });

    // Dedicated Extend & Revoke Control Panel
    $("ctrl-key-select").addEventListener("change", (e) => {
      renderControlDetail(e.target.value);
    });
    $("ctrl-search-input").addEventListener("input", (e) => {
      const val = e.target.value.trim().toUpperCase();
      if (!val) return;
      const found = state.keys.find((k) => k.license_key.toUpperCase() === val);
      if (found) renderControlDetail(found.id);
    });
    $("ctrl-copy-btn").addEventListener("click", () => {
      const lic = state.keys.find((k) => k.id === state.selectedKeyId);
      if (lic) copyText(lic.license_key);
    });

    document.querySelectorAll("#extend-presets .preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#extend-presets .preset-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.selectedExtDays = parseInt(btn.dataset.extDays, 10);
        $("ext-custom-days").value = "";
        updateExtendPreview();
      });
    });
    $("ext-custom-days").addEventListener("input", updateExtendPreview);
    $("ctrl-extend-btn").addEventListener("click", handleExtendSelected);
    $("ctrl-revoke-btn").addEventListener("click", handleRevokeSelected);
    $("ctrl-restore-btn").addEventListener("click", handleRestoreSelected);
    $("ctrl-reset-hwid-btn").addEventListener("click", handleResetHwidSelected);
    $("ctrl-delete-btn").addEventListener("click", handleDeleteSelected);

    // Keys Directory Filters & Admin Bulk Actions
    $("keys-search").addEventListener("input", renderKeysDirectory);
    $("keys-status-filter").addEventListener("change", renderKeysDirectory);

    $("bulk-revoke-exp-btn").addEventListener("click", () => {
      openConfirm(
        {
          title: "Revoke Massal Key Expired",
          message: "Seluruh key yang telah kedaluwarsa akan diubah statusnya menjadi REVOKED.",
          okLabel: "Jalankan Cleanup",
          danger: true
        },
        async () => {
          const { data, error } = await sb.rpc("bulk_revoke_expired");
          if (error || !data?.success) return toast(data?.message || error?.message || "Gagal cleanup.", "error");
          toast(data.message, "success");
          await loadDashboardData();
        }
      );
    });

    $("bulk-extend-btn").addEventListener("click", () => {
      openConfirm(
        {
          title: "Bulk Extend Key Aktif",
          message: "Tambahkan hari bonus ke seluruh license key yang saat ini berstatus aktif.",
          okLabel: "Extend Semua",
          inputLabel: "Tambahan Hari",
          inputType: "number",
          defaultVal: "1"
        },
        async () => {
          const days = parseInt($("confirm-input").value, 10);
          if (!days || days < 1) return toast("Jumlah hari tidak valid.", "error");
          const { data, error } = await sb.rpc("bulk_extend_active", { p_add_days: days });
          if (error || !data?.success) return toast(data?.message || error?.message || "Gagal bulk extend.", "error");
          toast(data.message, "success");
          await loadDashboardData();
        }
      );
    });

    // Users & Logs Filters
    $("users-search").addEventListener("input", renderUsersTable);
    $("users-role-filter").addEventListener("change", renderUsersTable);
    $("logs-search").addEventListener("input", renderLogsTable);
    $("logs-action-filter").addEventListener("change", renderLogsTable);

    // Admin Settings Form
    $("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("save-settings-btn");
      btn.disabled = true;
      btn.textContent = "Menyimpan...";

      const { data, error } = await sb.rpc("admin_update_settings", {
        p_announcement_text: $("set-announcement").value,
        p_announcement_enabled: $("set-ann-enabled").checked,
        p_announcement_type: $("set-ann-type").value,
        p_maintenance_mode: $("set-maintenance").checked,
        p_registration_open: $("set-reg-open").checked,
        p_price_1d: parseInt($("set-p1").value, 10) || 0,
        p_price_3d: parseInt($("set-p3").value, 10) || 0,
        p_price_7d: parseInt($("set-p7").value, 10) || 0,
        p_price_30d: parseInt($("set-p30").value, 10) || 0,
        p_price_extend_per_day: parseInt($("set-pext").value, 10) || 0
      });

      btn.disabled = false;
      btn.textContent = "Simpan & Terapkan Global";

      if (error || !data?.success) return toast(data?.message || error?.message || "Gagal menyimpan.", "error");
      toast(data.message, "success");
      await loadDashboardData();
    });

    // Credit Modal
    $("credit-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.creditTargetId) return;
      const { data, error } = await sb.rpc("admin_adjust_credits", {
        p_target_user_id: state.creditTargetId,
        p_amount: parseInt($("credit-amount").value, 10) || 0,
        p_mode: $("credit-mode").value,
        p_note: $("credit-note").value.trim()
      });
      if (error || !data?.success) return toast(data?.message || error?.message || "Gagal update kredit.", "error");
      closeModal("modal-credit");
      toast(data.message, "success");
      await loadDashboardData();
    });

    // Export buttons & API snippet copy
    document.querySelectorAll("[data-export]").forEach((btn) => {
      btn.addEventListener("click", () => handleExport(btn.dataset.export));
    });
    $("copy-api-btn").addEventListener("click", () => copyText($("api-snippet-box").textContent));

    // Close modals
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    $("confirm-ok-btn").addEventListener("click", async () => {
      const cb = state.confirmCallback;
      closeModal("modal-confirm");
      if (cb) await cb();
    });

    // Delegated table clicks
    document.body.addEventListener("click", async (e) => {
      const copyKeyBtn = e.target.closest("[data-copy-key]");
      if (copyKeyBtn) return copyText(copyKeyBtn.dataset.copyKey);

      const manageBtn = e.target.closest("[data-manage-key]");
      if (manageBtn) {
        switchView("view-key-control");
        renderControlDetail(manageBtn.dataset.manageKey);
        return;
      }

      const creditBtn = e.target.closest("[data-credit-user]");
      if (creditBtn) {
        const u = state.users.find((x) => x.id === creditBtn.dataset.creditUser);
        if (!u) return;
        state.creditTargetId = u.id;
        $("credit-target-label").textContent = `${u.full_name} (${u.email}) — Saldo saat ini: ${u.credits}`;
        $("credit-amount").value = 10;
        $("credit-note").value = "";
        $("modal-credit").classList.remove("hidden");
        return;
      }

      const roleBtn = e.target.closest("[data-toggle-role]");
      if (roleBtn) {
        const u = state.users.find((x) => x.id === roleBtn.dataset.toggleRole);
        if (!u) return;
        const nextRole = u.role === "admin" ? "member" : "admin";
        openConfirm(
          {
            title: "Ubah Role Pengguna",
            message: `Ubah role ${u.email} menjadi ${nextRole.toUpperCase()}?`,
            okLabel: "Ubah Role"
          },
          async () => {
            const { data, error } = await sb.rpc("admin_update_user_status", {
              p_target_user_id: u.id,
              p_is_banned: u.is_banned,
              p_role: nextRole
            });
            if (error || !data?.success) return toast(data?.message || error?.message || "Gagal ubah role.", "error");
            toast(data.message, "success");
            await loadDashboardData();
          }
        );
        return;
      }

      const banBtn = e.target.closest("[data-toggle-ban]");
      if (banBtn) {
        const u = state.users.find((x) => x.id === banBtn.dataset.toggleBan);
        if (!u) return;
        const nextBan = !u.is_banned;
        openConfirm(
          {
            title: nextBan ? "Batasi Akun Member" : "Pulihkan Akun Member",
            message: `${nextBan ? "Blokir" : "Aktifkan kembali"} akses login untuk ${u.email}?`,
            okLabel: nextBan ? "Ban Akun" : "Unban Akun",
            danger: nextBan
          },
          async () => {
            const { data, error } = await sb.rpc("admin_update_user_status", {
              p_target_user_id: u.id,
              p_is_banned: nextBan,
              p_role: u.role
            });
            if (error || !data?.success) return toast(data?.message || error?.message || "Gagal memperbarui akun.", "error");
            toast(data.message, "success");
            await loadDashboardData();
          }
        );
      }
    });

    window.addEventListener("resize", () => {
      if (!$("view-overview").classList.contains("hidden")) drawStatusChart();
    });
  }

  /* Init */
  async function init() {
    bindEvents();
    if (!sb) {
      showAuthFeedback("Konfigurasi Supabase belum diisi. Perbarui SUPABASE_URL dan SUPABASE_ANON_KEY di config.js.");
      return;
    }

    await loadPublicSettings();
    const { data } = await sb.auth.getSession();
    if (data?.session) {
      await enterApp();
    }
  }

  init();
})();
