/* =====================================================================
 * RYUGAXMODS v4.0 — SIGMA MONOLITH CLIENT (app.js)
 * Zero Emoji • 4-Layer UI • Multi-App Hub • QRIS Manual • Super Admin
 * ===================================================================== */
(() => {
  "use strict";

  const CFG = window.RYUGA_CONFIG || {};
  const SUPA_URL = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const SUPA_KEY = String(CFG.SUPABASE_ANON_KEY || "").trim();

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
  const fmtIDR = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");
  const fmtDate = (iso) => {
    if (!iso) return "-";
    try {
      return new Intl.DateTimeFormat("id-ID", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
      }).format(new Date(iso));
    } catch { return String(iso); }
  };
  const fmtShortDate = (iso) => {
    if (!iso) return "-";
    try {
      return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short" }).format(new Date(iso));
    } catch { return String(iso); }
  };
  const relTime = (iso) => {
    const diff = new Date(iso).getTime() - Date.now();
    if (diff <= 0) return "Kedaluwarsa";
    const m = Math.floor(diff / 60000);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    if (d > 0) return `${d}h ${h % 24}j`;
    if (h > 0) return `${h}j ${m % 60}m`;
    return `${Math.max(1, m)}m`;
  };
  const effStatus = (lic) => {
    if (!lic) return "expired";
    if (lic.status === "revoked") return "revoked";
    const left = new Date(lic.expires_at).getTime() - Date.now();
    if (left <= 0) return "expired";
    if (left <= 86400000) return "expiring";
    return "active";
  };

  let sb = null;
  let rtChannel = null;
  const DEFAULT_SETTINGS = {
    announcement_text: "",
    announcement_enabled: false,
    announcement_type: "slate",
    maintenance_mode: false,
    registration_open: true,
    default_signup_credits: 2,
    price_1d: 1,
    price_3d: 2,
    price_7d: 5,
    price_30d: 15,
    price_extend_per_day: 1,
    qris_image_url: "/assets/qris.png",
    qris_merchant_name: "RYUGAXMODS",
    credit_price_idr: 1000,
    min_topup_credits: 5,
    admin_contact_url: ""
  };

  const state = {
    session: null,
    profile: null,
    settings: { ...DEFAULT_SETTINGS },
    apps: [],
    licenses: [],
    myTopups: [],
    adminTopups: [],
    users: [],
    logs: [],
    bannedHwids: [],
    selectedDays: 1,
    selectedExtDays: 1,
    selectedLicenseId: null,
    selectedKeysIds: new Set(),
    latestGenerated: [],
    activeSnippetApp: null,
    activeSnippetTab: "js",
    confirmCb: null,
    creditTargetId: null,
    metaTargetId: null,
    view: "view-overview"
  };

  const VIEW_META = {
    "view-overview":     ["Ringkasan", "Analitik lisensi, saldo, dan kontrol cepat"],
    "view-generate":     ["Generate Key", "Pilih aplikasi target dan terbitkan batch lisensi"],
    "view-topup":        ["Beli Kredit", "Pembayaran QRIS manual dengan catatan transfer wajib"],
    "view-key-control":  ["Extend & Revoke", "Perpanjang, cabut, edit HWID, dan uji API"],
    "view-keys":         ["Direktori Key", "Pencarian, multi-select, dan aksi massal lisensi"],
    "view-topups-admin": ["Antrean Top-Up", "Verifikasi manual transfer QRIS member"],
    "view-apps":         ["Aplikasi & API", "Kelola multi-aplikasi, slug, prefix, dan link verify"],
    "view-users":        ["Member & Kredit", "Moderasi akun, saldo, dan bonus massal"],
    "view-hwid-ban":     ["HWID Blacklist", "Blokir perangkat lintas seluruh aplikasi"],
    "view-command":      ["Command Center", "Broadcast, bonus daftar, tarif kredit, dan QRIS"],
    "view-logs":         ["Audit Log", "Jejak aktivitas keamanan dan moderasi panel"],
    "view-export":       ["Export & Backup", "Unduh CSV, JSON, dan snapshot database penuh"]
  };

  const isAdmin = () => state.profile?.role === "admin" && !state.profile?.is_banned;

  function toast(msg, type = "info") {
    const box = $("toast-container");
    if (!box) return;
    const el = document.createElement("div");
    el.className = `toast ${type !== "info" ? "toast-" + type : ""}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 220); }, 3400);
  }

  async function copyText(text, okMsg = "Disalin ke clipboard.") {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg, "success");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast(okMsg, "success");
    }
  }

  function downloadFile(filename, content, mime = "text/plain;charset=utf-8") {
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

  function toCSV(rows, cols) {
    const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    return [cols.map((c) => cell(c[0])).join(",")]
      .concat(rows.map((r) => cols.map((c) => cell(c[1](r))).join(",")))
      .join("\r\n");
  }

  function showAuthAlert(msg, type = "error") {
    const el = $("auth-feedback");
    el.className = `alert alert-${type}`;
    el.textContent = msg;
    el.classList.remove("hidden");
  }
  function hideAuthAlert() { $("auth-feedback").classList.add("hidden"); }

  function openModal(id) { $(id)?.classList.remove("hidden"); }
  function closeModal(id) { $(id)?.classList.add("hidden"); }

  function askConfirm({
    title, message, okText = "Lanjutkan", danger = false,
    inputLabel = null, inputPlaceholder = "", inputValue = "", inputType = "text",
    selectLabel = null, selectOptions = null, onConfirm
  }) {
    $("confirm-title").textContent = title;
    $("confirm-message").textContent = message;
    const okBtn = $("confirm-ok-btn");
    okBtn.textContent = okText;
    okBtn.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;

    const iw = $("confirm-input-wrap");
    if (inputLabel) {
      iw.classList.remove("hidden");
      $("confirm-input-label").textContent = inputLabel;
      const inp = $("confirm-input");
      inp.type = inputType;
      inp.placeholder = inputPlaceholder;
      inp.value = inputValue;
    } else {
      iw.classList.add("hidden");
      $("confirm-input").value = "";
    }

    const sw = $("confirm-select-wrap");
    if (selectLabel && Array.isArray(selectOptions)) {
      sw.classList.remove("hidden");
      $("confirm-select-label").textContent = selectLabel;
      $("confirm-select").innerHTML = selectOptions.map(
        (o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`
      ).join("");
    } else {
      sw.classList.add("hidden");
    }

    state.confirmCb = onConfirm;
    openModal("modal-confirm");
  }

  function unitPrice(days) {
    const s = state.settings;
    if (days === 1) return Number(s.price_1d || 0);
    if (days === 3) return Number(s.price_3d || 0);
    if (days === 7) return Number(s.price_7d || 0);
    if (days === 30) return Number(s.price_30d || 0);
    return Number(s.price_extend_per_day || 1) * Number(days || 0);
  }

  function getAppBySlug(slug) {
    return state.apps.find((a) => a.slug === slug) || null;
  }

  // ---------- INIT & AUTH ----------
  function initSupabase() {
    if (!window.supabase?.createClient) {
      showAuthAlert("SDK Supabase gagal dimuat. Periksa koneksi internet.");
      return false;
    }
    if (!SUPA_URL || !SUPA_KEY || SUPA_URL.includes("YOUR_SUPABASE") || SUPA_KEY.includes("YOUR_SUPABASE")) {
      showAuthAlert("Isi SUPABASE_URL dan SUPABASE_ANON_KEY di file config.js terlebih dahulu.");
      return false;
    }
    sb = window.supabase.createClient(SUPA_URL, SUPA_KEY);
    return true;
  }

  async function loadPublicSettings() {
    if (!sb) return;
    const { data } = await sb.rpc("get_public_settings");
    if (data && typeof data === "object") {
      state.settings = { ...DEFAULT_SETTINGS, ...data };
    }
    applySettingsUI();
  }

  async function bootSession(session) {
    state.session = session;
    if (!session) {
      teardownRealtime();
      state.profile = null;
      $("app-view").classList.add("hidden");
      $("auth-view").classList.remove("hidden");
      await loadPublicSettings();
      return;
    }

    const { data: ensured, error: eErr } = await sb.rpc("ensure_my_profile");
    if (eErr || !ensured?.id) {
      const { data: prof } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
      if (!prof) {
        showAuthAlert("Gagal memuat profil. Jalankan ulang supabase-schema.sql di Supabase SQL Editor.");
        return;
      }
      state.profile = prof;
    } else {
      state.profile = ensured;
    }

    if (state.profile.is_banned) {
      const reason = state.profile.ban_reason || "Pelanggaran ketentuan.";
      await sb.auth.signOut();
      showAuthAlert(`Akun Anda ditangguhkan: ${reason}`);
      return;
    }

    $("auth-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    applyRoleVisibility();
    await loadAllData();
    setupRealtime();
    switchView(state.view);
  }

  function applyRoleVisibility() {
    const admin = isAdmin();
    document.querySelectorAll(".admin-only").forEach((el) => el.classList.toggle("hidden", !admin));
    $("user-badge-name").textContent = state.profile?.full_name || state.profile?.username || state.profile?.email || "Member";
    $("user-badge-role").textContent = admin ? "ADMINISTRATOR" : "MEMBER";
    $("gen-qty").max = admin ? "100" : "10";
    $("gen-max-devices").max = admin ? "50" : "5";
    $("topbar-credits").textContent = admin
      ? `${state.profile?.credits ?? 0} Kredit (Admin)`
      : `${state.profile?.credits ?? 0} Kredit`;
  }

  function applySettingsUI() {
    const s = state.settings;
    const bonus = Number(s.default_signup_credits ?? 2);
    $("reg-bonus-credits").textContent = bonus;
    $("reg-locked-note").classList.toggle("hidden", !!s.registration_open);
    $("reg-submit").disabled = !s.registration_open;
    $("auth-maintenance-note").classList.toggle("hidden", !s.maintenance_mode);

    const ann = $("announcement-bar");
    if (s.announcement_enabled && String(s.announcement_text || "").trim()) {
      ann.classList.remove("hidden", "banner-amber", "banner-crimson");
      if (s.announcement_type === "amber" || s.announcement_type === "warning") ann.classList.add("banner-amber");
      if (s.announcement_type === "crimson") ann.classList.add("banner-crimson");
      $("announcement-text").textContent = s.announcement_text;
    } else {
      ann.classList.add("hidden");
    }

    $("maintenance-banner").classList.toggle("hidden", !s.maintenance_mode || isAdmin());

    document.querySelectorAll("[data-cost-label]").forEach((el) => {
      const d = Number(el.dataset.costLabel);
      el.textContent = isAdmin() ? "Gratis" : `${unitPrice(d)} Kredit`;
    });
    document.querySelectorAll("[data-ext-cost]").forEach((el) => {
      const d = Number(el.dataset.extCost);
      el.textContent = isAdmin() ? "Gratis" : `${unitPrice(d)} Kredit`;
    });

    const qrSrc = s.qris_image_url || "/assets/qris.png";
    const qrImg = $("qris-image");
    const qrFallback = $("qris-fallback");
    qrImg.onload = () => { qrImg.classList.remove("hidden"); qrFallback.classList.add("hidden"); };
    qrImg.onerror = () => { qrImg.classList.add("hidden"); qrFallback.classList.remove("hidden"); };
    qrImg.src = qrSrc;
    $("qris-download-link").href = qrSrc;
    $("qris-merchant-label").textContent = `Merchant: ${s.qris_merchant_name || "RYUGAXMODS"}`;
    $("topup-rate-label").textContent = fmtIDR(s.credit_price_idr);
    $("topup-min-label").textContent = `${s.min_topup_credits || 5} Kredit`;
    $("topup-credits-input").min = String(s.min_topup_credits || 1);

    const contact = $("qris-contact-link");
    if (String(s.admin_contact_url || "").trim()) {
      contact.href = s.admin_contact_url;
      contact.classList.remove("hidden");
    } else {
      contact.classList.add("hidden");
    }

    document.querySelectorAll("[data-idr]").forEach((el) => {
      el.textContent = fmtIDR(Number(el.dataset.idr) * Number(s.credit_price_idr || 1000));
    });

    if (isAdmin()) {
      $("set-announcement").value = s.announcement_text || "";
      $("set-ann-type").value = ["slate", "amber", "crimson"].includes(s.announcement_type) ? s.announcement_type : "slate";
      $("set-ann-enabled").checked = !!s.announcement_enabled;
      $("set-maintenance").checked = !!s.maintenance_mode;
      $("set-reg-open").checked = !!s.registration_open;
      $("set-signup-credits").value = bonus;
      $("set-p1").value = s.price_1d ?? 1;
      $("set-p3").value = s.price_3d ?? 2;
      $("set-p7").value = s.price_7d ?? 5;
      $("set-p30").value = s.price_30d ?? 15;
      $("set-pext").value = s.price_extend_per_day ?? 1;
      $("set-qris-url").value = s.qris_image_url || "/assets/qris.png";
      $("set-qris-merchant").value = s.qris_merchant_name || "RYUGAXMODS";
      $("set-contact-url").value = s.admin_contact_url || "";
      $("set-idr-rate").value = s.credit_price_idr ?? 1000;
      $("set-min-topup").value = s.min_topup_credits ?? 5;
      $("set-qris-preview").src = qrSrc;
    }

    updateGenPreview();
    updateTopupPreview();
    updateExtendPreview();
    renderGlobalApiBox();
  }

  // ---------- DATA LOADING ----------
  async function loadAllData() {
    if (!sb || !state.session) return;
    const uid = state.session.user.id;
    const admin = isAdmin();

    const tasks = [
      sb.rpc("get_public_settings"),
      sb.from("profiles").select("*").eq("id", uid).maybeSingle(),
      sb.from("apps").select("*").order("created_at", { ascending: true }),
      sb.from("licenses").select("*").order("created_at", { ascending: false }).limit(2000),
      sb.from("topup_requests").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(100)
    ];

    if (admin) {
      tasks.push(
        sb.from("topup_requests").select("*").order("created_at", { ascending: false }).limit(500),
        sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(1000),
        sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(400),
        sb.from("banned_hwids").select("*").order("created_at", { ascending: false }).limit(500)
      );
    }

    const res = await Promise.all(tasks);
    if (res[0].data) state.settings = { ...DEFAULT_SETTINGS, ...res[0].data };
    if (res[1].data) state.profile = res[1].data;
    state.apps = res[2].data || [];
    state.licenses = res[3].data || [];
    state.myTopups = res[4].data || [];

    if (admin) {
      state.adminTopups = res[5].data || [];
      state.users = res[6].data || [];
      state.logs = res[7].data || [];
      state.bannedHwids = res[8].data || [];
    }

    applyRoleVisibility();
    applySettingsUI();
    populateAppSelectors();
    populateMemberDatalist();
    updatePendingBadge();
    renderAll();
  }

  function updatePendingBadge() {
    const badge = $("pending-topup-badge");
    if (!isAdmin()) { badge.classList.add("hidden"); return; }
    const count = state.adminTopups.filter((t) => t.status === "pending").length;
    badge.textContent = String(count);
    badge.classList.toggle("hidden", count === 0);
  }

  function populateAppSelectors() {
    const genSel = $("gen-app-select");
    const prevGen = genSel.value;
    const availApps = isAdmin() ? state.apps : state.apps.filter((a) => a.is_active);
    genSel.innerHTML = availApps.length
      ? availApps.map((a) => `<option value="${esc(a.slug)}">${esc(a.name)} [${esc(a.key_prefix)}]${a.is_maintenance ? " — MAINT" : ""}${!a.is_active ? " — OFF" : ""}</option>`).join("")
      : `<option value="ryugaxmods-core">RyugaXMods Core [RYUGA]</option>`;
    if (prevGen && [...genSel.options].some((o) => o.value === prevGen)) genSel.value = prevGen;

    const dirFilter = $("keys-app-filter");
    const prevDir = dirFilter.value;
    dirFilter.innerHTML = `<option value="all">Semua Aplikasi</option>` +
      state.apps.map((a) => `<option value="${esc(a.slug)}">${esc(a.name)}</option>`).join("");
    if (prevDir && [...dirFilter.options].some((o) => o.value === prevDir)) dirFilter.value = prevDir;

    const simSel = $("sim-app");
    const prevSim = simSel.value;
    simSel.innerHTML = state.apps.length
      ? state.apps.map((a) => `<option value="${esc(a.slug)}">${esc(a.slug)} (${esc(a.name)})</option>`).join("")
      : `<option value="ryugaxmods-core">ryugaxmods-core</option>`;
    if (prevSim && [...simSel.options].some((o) => o.value === prevSim)) simSel.value = prevSim;

    updateGenAppMeta();
  }

  function updateGenAppMeta() {
    const el = $("gen-app-meta");
    if (!el) return;
    const app = getAppBySlug($("gen-app-select").value);
    if (!app) { el.textContent = "Pilih aplikasi target."; return; }
    const countActive = state.licenses.filter((l) => l.app_slug === app.slug && effStatus(l) === "active").length;
    el.textContent = `Slug: ${app.slug} • Prefix: ${app.key_prefix} • Ver: ${app.latest_version || "1.0.0"} • Aktif: ${countActive} key`;
  }

  function populateMemberDatalist() {
    const dl = $("member-email-list");
    if (!dl || !isAdmin()) return;
    dl.innerHTML = state.users.map((u) => `<option value="${esc(u.email || "")}">${esc(u.full_name || u.username || "")}</option>`).join("");
  }

  function setupRealtime() {
    teardownRealtime();
    if (!sb) return;
    rtChannel = sb.channel("ryuga-v4-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "app_settings" }, () => loadAllData())
      .on("postgres_changes", { event: "*", schema: "public", table: "apps" }, () => loadAllData())
      .on("postgres_changes", { event: "*", schema: "public", table: "licenses" }, () => loadAllData())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "topup_requests" }, (payload) => {
        if (isAdmin() && payload.new?.status === "pending") {
          toast(`Tiket top-up baru: +${payload.new.credits} kredit (${payload.new.user_email || "member"})`, "warning");
        }
        loadAllData();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "topup_requests" }, (payload) => {
        if (payload.new?.user_id === state.session?.user?.id) {
          if (payload.new.status === "approved") toast(`Top-up +${payload.new.credits} kredit telah di-Approve.`, "success");
          if (payload.new.status === "rejected") toast(`Top-up ditolak: ${payload.new.admin_note || "Cek riwayat."}`, "error");
        }
        loadAllData();
      })
      .subscribe();
  }

  function teardownRealtime() {
    if (rtChannel && sb) {
      sb.removeChannel(rtChannel);
      rtChannel = null;
    }
  }

  // ---------- NAVIGATION ----------
  function switchView(viewId) {
    const target = $(viewId);
    if (!target) return;
    if (target.classList.contains("admin-only") && !isAdmin()) {
      viewId = "view-overview";
    }
    state.view = viewId;
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== viewId));
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === viewId));
    const meta = VIEW_META[viewId] || ["Console", ""];
    $("topbar-title").textContent = meta[0];
    $("topbar-subtitle").textContent = meta[1];
    $("sidebar").classList.remove("open");
    $("sidebar-overlay").classList.add("hidden");

    if (viewId === "view-overview") {
      setTimeout(() => { drawStatusChart(); drawActivityChart(); }, 30);
    }
    if (viewId === "view-key-control") populateControlSelect();
    if (viewId === "view-topup") updateTopupPreview();
    if (viewId === "view-export") renderGlobalApiBox();
  }

  // ---------- RENDERERS ----------
  function renderAll() {
    renderKPIs();
    renderRecentKeys();
    renderAppsBreakdown();
    drawStatusChart();
    drawActivityChart();
    renderMyTopups();
    populateControlSelect();
    renderControlWorkspace();
    renderKeysTable();
    if (isAdmin()) {
      renderAdminTopups();
      renderAppsGrid();
      renderUsersTable();
      renderBannedHwids();
      renderLogsTable();
    }
  }

  function renderKPIs() {
    const counts = { active: 0, expiring: 0, expired: 0, revoked: 0 };
    let totalVerifies = 0;
    for (const l of state.licenses) {
      counts[effStatus(l)]++;
      totalVerifies += Number(l.verify_count || 0);
    }
    const admin = isAdmin();
    const cards = [
      ["Total Key", state.licenses.length, admin ? "Seluruh sistem" : "Milik akun Anda"],
      ["Aktif", counts.active, "Status valid"],
      ["Expiring (<24j)", counts.expiring, "Segera diperpanjang"],
      ["Saldo", state.profile?.credits ?? 0, admin ? "Mode Admin (Gratis)" : "Kredit tersedia"]
    ];
    if (admin) {
      const pendCount = state.adminTopups.filter((t) => t.status === "pending").length;
      const revTotal = state.adminTopups.filter((t) => t.status === "approved").reduce((s, t) => s + Number(t.amount_idr || 0), 0);
      cards.push(
        ["Pending Top-Up", pendCount, "Klik untuk verifikasi", "view-topups-admin", pendCount > 0],
        ["Omzet Approved", fmtIDR(revTotal), "Akumulasi QRIS manual", "view-topups-admin", false],
        ["Total Member", state.users.length, `${state.apps.length} aplikasi terdaftar`, "view-users", false],
        ["Total Verify", totalVerifies, "Hit API kumulatif", "view-apps", false]
      );
    }
    $("kpi-grid").innerHTML = cards.map((c) => `
      <div class="kpi-card ${c[3] ? "clickable" : ""} ${c[4] ? "kpi-amber" : ""}" ${c[3] ? `data-jump="${c[3]}"` : ""}>
        <div class="kpi-label">${esc(c[0])}</div>
        <div class="kpi-val">${esc(c[1])}</div>
        <div class="kpi-sub">${esc(c[2])}</div>
      </div>
    `).join("");
  }

  function renderAppsBreakdown() {
    const wrap = $("apps-breakdown-wrap");
    if (!wrap) return;
    if (!state.apps.length) {
      wrap.innerHTML = `<div class="empty-state" style="padding:18px;">Belum ada aplikasi terdaftar.</div>`;
      return;
    }
    const max = Math.max(1, ...state.apps.map((a) => state.licenses.filter((l) => l.app_slug === a.slug).length));
    wrap.innerHTML = state.apps.slice(0, 6).map((a) => {
      const all = state.licenses.filter((l) => l.app_slug === a.slug);
      const act = all.filter((l) => effStatus(l) === "active").length;
      const pct = Math.round((all.length / max) * 100);
      return `
        <div class="bd-row">
          <div class="bd-head">
            <span><strong>${esc(a.name)}</strong> <span class="mono small muted">${esc(a.slug)}</span></span>
            <span class="mono small">${act} aktif / ${all.length} total</span>
          </div>
          <div class="bd-track"><div class="bd-fill" style="width:${pct}%;"></div></div>
        </div>
      `;
    }).join("");
  }

  function drawStatusChart() {
    const canvas = $("status-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.parentElement.clientWidth || 340;
    const h = 200;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const counts = { active: 0, expiring: 0, expired: 0, revoked: 0 };
    state.licenses.forEach((l) => counts[effStatus(l)]++);
    const data = [
      ["Active", counts.active, "#34d399"],
      ["Expiring", counts.expiring, "#f59e0b"],
      ["Expired", counts.expired, "#71717a"],
      ["Revoked", counts.revoked, "#ef4444"]
    ];
    const total = data.reduce((s, d) => s + d[1], 0);
    const cx = Math.min(w * 0.28, 108);
    const cy = h / 2;
    const r = Math.min(cx - 16, 70);

    ctx.lineWidth = 17;
    if (total === 0) {
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    } else {
      let start = -Math.PI / 2;
      for (const [, val, color] of data) {
        if (!val) continue;
        const slice = (val / total) * Math.PI * 2;
        ctx.strokeStyle = color;
        ctx.beginPath(); ctx.arc(cx, cy, r, start, start + slice); ctx.stroke();
        start += slice;
      }
    }

    ctx.fillStyle = "#f4f4f5";
    ctx.font = "600 22px JetBrains Mono, monospace";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(total), cx, cy - 5);
    ctx.fillStyle = "#71717a";
    ctx.font = "600 9.5px Plus Jakarta Sans, sans-serif";
    ctx.fillText("TOTAL KEY", cx, cy + 15);

    const lx = cx + r + 32;
    data.forEach(([label, val, color], i) => {
      const ly = 44 + i * 32;
      ctx.fillStyle = color;
      ctx.fillRect(lx, ly - 5, 9, 9);
      ctx.fillStyle = "#d4d4d8";
      ctx.font = "500 12px Plus Jakarta Sans, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(label, lx + 17, ly);
      ctx.fillStyle = "#f4f4f5";
      ctx.font = "600 12px JetBrains Mono, monospace";
      ctx.textAlign = "right";
      ctx.fillText(String(val), Math.min(w - 10, lx + 150), ly);
    });
  }

  function drawActivityChart() {
    const canvas = $("activity-chart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.parentElement.clientWidth || 340;
    const h = 180;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push({ key: d.toISOString().slice(0, 10), label: `${d.getDate()}/${d.getMonth() + 1}`, count: 0 });
    }
    const map = Object.fromEntries(days.map((d) => [d.key, d]));
    for (const l of state.licenses) {
      const k = String(l.created_at || "").slice(0, 10);
      if (map[k]) map[k].count++;
    }
    const max = Math.max(4, ...days.map((d) => d.count));
    const padX = 24, padTop = 22, padBot = 28;
    const plotW = w - padX * 2, plotH = h - padTop - padBot;
    const step = plotW / days.length;
    const barW = Math.min(34, step * 0.56);

    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padX, h - padBot); ctx.lineTo(w - padX, h - padBot); ctx.stroke();

    days.forEach((d, idx) => {
      const x = padX + idx * step + (step - barW) / 2;
      const bh = (d.count / max) * plotH;
      const y = h - padBot - bh;
      ctx.fillStyle = d.count > 0 ? "#f4f4f5" : "rgba(255,255,255,0.08)";
      ctx.fillRect(x, Math.min(y, h - padBot - 2), barW, Math.max(bh, 2));
      ctx.fillStyle = "#a1a1aa";
      ctx.font = "500 10px JetBrains Mono, monospace";
      ctx.textAlign = "center";
      ctx.fillText(d.label, x + barW / 2, h - 10);
      if (d.count > 0) {
        ctx.fillStyle = "#f4f4f5";
        ctx.fillText(String(d.count), x + barW / 2, y - 8);
      }
    });
  }

  function renderRecentKeys() {
    const wrap = $("recent-keys-wrap");
    const rows = state.licenses.slice(0, 6);
    if (!rows.length) {
      wrap.innerHTML = `<div class="empty-state">Belum ada license key. Mulai dari menu Generate Key.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr><th>License Key</th><th>Aplikasi</th><th>Status</th><th>Berakhir</th><th>HWID</th><th>Aksi</th></tr></thead>
        <tbody>${rows.map((l) => {
          const st = effStatus(l);
          const used = Array.isArray(l.hwids) ? l.hwids.length : 0;
          return `<tr>
            <td class="mono">${esc(l.license_key)}</td>
            <td class="mono small muted">${esc(l.app_slug || "-")}</td>
            <td><span class="badge badge-${st}">${st}</span></td>
            <td class="mono small">${fmtShortDate(l.expires_at)} &middot; ${relTime(l.expires_at)}</td>
            <td class="mono">${used}/${l.max_devices}</td>
            <td><button type="button" class="btn btn-ghost btn-xs" data-manage-key="${l.id}">Kelola</button></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`;
  }

  function updateGenPreview() {
    const days = getSelectedGenDays();
    const qty = Math.max(1, Number($("gen-qty").value || 1));
    const cost = isAdmin() ? 0 : unitPrice(days) * qty;
    $("gen-cost-preview").textContent = isAdmin() ? "0 Kredit (Admin)" : `${cost} Kredit`;
    const exp = new Date(Date.now() + days * 86400000);
    $("gen-expiry-preview").textContent = fmtDate(exp.toISOString());
    $("gen-submit-btn").disabled = !isAdmin() && !!state.settings.maintenance_mode;
  }

  function getSelectedGenDays() {
    const custom = Number($("gen-custom-days")?.value || 0);
    if (isAdmin() && custom >= 1) return Math.min(3650, Math.floor(custom));
    return state.selectedDays;
  }

  function getRequiredTransferNote() {
    const credits = Math.max(1, Math.floor(Number($("topup-credits-input").value || 10)));
    const mode = $("topup-id-mode").value;
    const identity = mode === "username"
      ? (state.profile?.username || state.profile?.email?.split("@")[0] || "username")
      : (state.profile?.email || state.profile?.username || "email");
    return `beli credit (${identity}+${credits} kredit) bang`;
  }

  function updateTopupPreview() {
    const credits = Math.max(1, Math.floor(Number($("topup-credits-input").value || 10)));
    const rate = Number(state.settings.credit_price_idr || 1000);
    const total = credits * rate;
    const note = getRequiredTransferNote();
    $("qris-note-preview").textContent = note;
    $("topup-agree-note").textContent = note;
    $("topup-total-idr").textContent = fmtIDR(total);
    $("topup-total-credits").textContent = `${credits} Kredit`;
  }

  function renderMyTopups() {
    const wrap = $("my-topups-wrap");
    if (!state.myTopups.length) {
      wrap.innerHTML = `<div class="empty-state">Belum ada riwayat pengajuan top-up kredit.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr><th>Tanggal</th><th>Kredit</th><th>Nominal</th><th>Catatan Transfer</th><th>Status</th><th>Catatan Admin</th></tr></thead>
        <tbody>${state.myTopups.map((t) => `
          <tr>
            <td class="mono small">${fmtDate(t.created_at)}</td>
            <td class="mono">+${t.credits}</td>
            <td class="mono">${fmtIDR(t.amount_idr)}</td>
            <td class="mono small">${esc(t.transfer_note)}</td>
            <td><span class="badge badge-${t.status}">${t.status}</span></td>
            <td class="small muted">${esc(t.admin_note || "-")}</td>
          </tr>
        `).join("")}</tbody>
      </table></div>`;
  }

  // ---------- KEY CONTROL & SIMULATOR ----------
  function populateControlSelect() {
    const sel = $("ctrl-key-select");
    const prev = state.selectedLicenseId || sel.value;
    sel.innerHTML = `<option value="">-- Pilih license key --</option>` +
      state.licenses.map((l) => {
        const st = effStatus(l);
        return `<option value="${l.id}">${esc(l.license_key)} [${esc(l.app_slug || "-")}] — ${st.toUpperCase()}</option>`;
      }).join("");
    if (prev && state.licenses.some((l) => l.id === prev)) sel.value = prev;
  }

  function selectKeyForControl(id) {
    state.selectedLicenseId = id || null;
    if (id && $("ctrl-key-select")) $("ctrl-key-select").value = id;
    renderControlWorkspace();
  }

  function renderControlWorkspace() {
    const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
    if (!lic) {
      $("ctrl-empty").classList.remove("hidden");
      $("ctrl-workspace").classList.add("hidden");
      return;
    }
    $("ctrl-empty").classList.add("hidden");
    $("ctrl-workspace").classList.remove("hidden");

    const st = effStatus(lic);
    const hwids = Array.isArray(lic.hwids) ? lic.hwids : [];
    const bannedSet = new Set(state.bannedHwids.map((b) => b.hwid));

    $("ctrl-key-text").textContent = lic.license_key;
    const badge = $("ctrl-status-badge");
    badge.className = `badge badge-${st}`;
    badge.textContent = st.toUpperCase();
    $("ctrl-app").textContent = lic.app_slug || "-";
    $("ctrl-owner").textContent = lic.owner_email || "-";
    $("ctrl-expiry").textContent = fmtDate(lic.expires_at);
    $("ctrl-remaining").textContent = st === "revoked" ? "Dicabut" : relTime(lic.expires_at);
    $("ctrl-hwid").textContent = `${hwids.length} / ${lic.max_devices}`;
    $("ctrl-verifies").textContent = String(lic.verify_count || 0);
    $("ctrl-last-verify").textContent = lic.last_verified_at ? fmtDate(lic.last_verified_at) : "Belum pernah";
    $("ctrl-note-display").textContent = lic.note || "-";

    $("ctrl-hwid-list").innerHTML = hwids.length
      ? hwids.map((h) => `
          <span class="hwid-chip">
            <span>${esc(h)}</span>
            ${isAdmin()
              ? (bannedSet.has(h)
                ? `<span class="badge badge-banned" style="padding:1px 5px;font-size:9px;">BANNED</span>`
                : `<button type="button" class="hwid-ban-btn" data-quick-ban-hwid="${esc(h)}">BAN</button>`)
              : ""}
          </span>`).join("")
      : `<span class="muted small">Belum ada perangkat terikat.</span>`;

    const rw = $("ctrl-revoke-reason-wrap");
    if (lic.status === "revoked") {
      rw.classList.remove("hidden");
      $("ctrl-revoke-reason").textContent = lic.revoke_reason || "-";
    } else {
      rw.classList.add("hidden");
    }

    $("ctrl-restore-btn").classList.toggle("hidden", !(isAdmin() && lic.status === "revoked"));
    $("ctrl-revoke-btn").disabled = lic.status === "revoked";
    $("ctrl-extend-btn").disabled = !isAdmin() && (lic.status === "revoked" || !!state.settings.maintenance_mode);

    $("sim-key").value = lic.license_key;
    if (lic.app_slug && [...$("sim-app").options].some((o) => o.value === lic.app_slug)) {
      $("sim-app").value = lic.app_slug;
    }
    updateExtendPreview();
  }

  function getSelectedExtDays() {
    const custom = Number($("ext-custom-days")?.value || 0);
    if (isAdmin() && custom >= 1) return Math.min(3650, Math.floor(custom));
    return state.selectedExtDays;
  }

  function updateExtendPreview() {
    const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
    const days = getSelectedExtDays();
    $("ext-cost-preview").textContent = isAdmin() ? "0 Kredit (Admin)" : `${unitPrice(days)} Kredit`;
    if (!lic) { $("ext-new-expiry").textContent = "-"; return; }
    const base = Math.max(Date.now(), new Date(lic.expires_at).getTime());
    $("ext-new-expiry").textContent = fmtDate(new Date(base + days * 86400000).toISOString());
  }

  // ---------- KEYS DIRECTORY ----------
  function getFilteredKeys() {
    const q = String($("keys-search").value || "").trim().toLowerCase();
    const appF = $("keys-app-filter").value;
    const stF = $("keys-status-filter").value;
    const sortF = $("keys-sort").value;

    const list = state.licenses.filter((l) => {
      if (appF !== "all" && l.app_slug !== appF) return false;
      if (stF !== "all" && effStatus(l) !== stF) return false;
      if (q) {
        const blob = `${l.license_key} ${l.note || ""} ${l.owner_email || ""} ${l.app_slug || ""}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });

    if (sortF === "expiry_asc") list.sort((a, b) => new Date(a.expires_at) - new Date(b.expires_at));
    else if (sortF === "verifies_desc") list.sort((a, b) => Number(b.verify_count || 0) - Number(a.verify_count || 0));
    else list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return list;
  }

  function updateSelectionButtons() {
    const n = state.selectedKeysIds.size;
    $("selected-keys-count").textContent = String(n);
    $("copy-selected-keys-btn").classList.toggle("hidden", n === 0);
    $("bulk-extend-sel-btn").classList.toggle("hidden", !(isAdmin() && n > 0));
    $("bulk-revoke-sel-btn").classList.toggle("hidden", !(isAdmin() && n > 0));
  }

  function renderKeysTable() {
    const list = getFilteredKeys();
    $("keys-dir-count").textContent = `${list.length} lisensi ditampilkan`;
    const wrap = $("keys-table-wrap");
    if (!list.length) {
      wrap.innerHTML = `<div class="empty-state">Tidak ada key yang cocok dengan filter.</div>`;
      updateSelectionButtons();
      return;
    }
    const allChecked = list.length > 0 && list.every((l) => state.selectedKeysIds.has(l.id));
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr>
          <th style="width:36px;"><input type="checkbox" class="row-chk" id="keys-select-all" ${allChecked ? "checked" : ""} /></th>
          <th>License Key</th><th>Aplikasi</th><th>Pemilik</th><th>Status</th><th>Berakhir</th><th>HWID</th><th>Verify</th><th>Catatan</th><th>Aksi</th>
        </tr></thead>
        <tbody>${list.map((l) => {
          const st = effStatus(l);
          const used = Array.isArray(l.hwids) ? l.hwids.length : 0;
          const chk = state.selectedKeysIds.has(l.id) ? "checked" : "";
          return `<tr>
            <td><input type="checkbox" class="row-chk" data-key-chk="${l.id}" ${chk} /></td>
            <td class="mono">${esc(l.license_key)}</td>
            <td class="mono small muted">${esc(l.app_slug || "-")}</td>
            <td class="small muted">${esc(l.owner_email || "-")}</td>
            <td><span class="badge badge-${st}">${st}</span></td>
            <td class="mono small">${fmtShortDate(l.expires_at)} &middot; ${relTime(l.expires_at)}</td>
            <td class="mono">${used}/${l.max_devices}</td>
            <td class="mono">${l.verify_count || 0}</td>
            <td class="small muted">${esc(l.note || "-")}</td>
            <td><div class="btn-group">
              <button type="button" class="btn btn-ghost btn-xs" data-copy-val="${esc(l.license_key)}">Salin</button>
              <button type="button" class="btn btn-ghost btn-xs" data-manage-key="${l.id}">Kelola</button>
            </div></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`;
    updateSelectionButtons();
  }

  // ---------- ADMIN: TOP-UP QUEUE ----------
  function renderAdminTopups() {
    const pend = state.adminTopups.filter((t) => t.status === "pending");
    const appr = state.adminTopups.filter((t) => t.status === "approved");
    const pendRp = pend.reduce((s, t) => s + Number(t.amount_idr || 0), 0);
    const apprRp = appr.reduce((s, t) => s + Number(t.amount_idr || 0), 0);
    const apprCr = appr.reduce((s, t) => s + Number(t.credits || 0), 0);

    $("admin-topup-kpis").innerHTML = [
      ["Menunggu Cek", pend.length, "Tiket pending", pend.length > 0],
      ["Nilai Pending", fmtIDR(pendRp), "Potensi masuk", false],
      ["Total Approved", fmtIDR(apprRp), `${appr.length} transaksi sukses`, false],
      ["Kredit Diterbitkan", `+${apprCr}`, "Dari top-up manual", false]
    ].map((c) => `
      <div class="kpi-card ${c[3] ? "kpi-amber" : ""}">
        <div class="kpi-label">${esc(c[0])}</div>
        <div class="kpi-val">${esc(c[1])}</div>
        <div class="kpi-sub">${esc(c[2])}</div>
      </div>
    `).join("");

    const f = $("admin-topup-filter").value;
    const q = String($("admin-topup-search")?.value || "").trim().toLowerCase();
    const list = state.adminTopups.filter((t) => {
      if (f !== "all" && t.status !== f) return false;
      if (q) {
        const blob = `${t.user_email || ""} ${t.username || ""} ${t.transfer_note || ""} ${t.sender_name || ""} ${t.reference_code || ""}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });

    const wrap = $("admin-topups-wrap");
    if (!list.length) {
      wrap.innerHTML = `<div class="empty-state">Tidak ada tiket top-up pada filter ini.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr><th>Waktu</th><th>Member</th><th>Kredit / Nominal</th><th>Catatan Transfer (Cocokkan)</th><th>Pengirim / Ref</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>${list.map((t) => `
          <tr>
            <td class="mono small">${fmtDate(t.created_at)}</td>
            <td><div><strong>${esc(t.username || "-")}</strong></div><div class="small muted">${esc(t.user_email || "-")}</div></td>
            <td><div class="mono"><strong>+${t.credits}</strong> kredit</div><div class="mono small muted">${fmtIDR(t.amount_idr)}</div></td>
            <td>
              <div class="mono small" style="color:#fef3c7;">${esc(t.transfer_note)}</div>
              <button type="button" class="btn btn-ghost btn-xs" style="margin-top:4px;" data-copy-val="${esc(t.transfer_note)}">Salin Catatan</button>
            </td>
            <td class="small muted">${esc(t.sender_name || "-")}<br /><span class="mono">${esc(t.reference_code || "-")}</span></td>
            <td><span class="badge badge-${t.status}">${t.status}</span></td>
            <td>${t.status === "pending"
              ? `<div class="btn-group">
                   <button type="button" class="btn btn-emerald btn-xs" data-topup-approve="${t.id}">Approve</button>
                   <button type="button" class="btn btn-danger-outline btn-xs" data-topup-reject="${t.id}">Reject</button>
                 </div>`
              : `<span class="small muted">${esc(t.admin_note || "-")}</span>`}
            </td>
          </tr>
        `).join("")}</tbody>
      </table></div>`;
  }

  // ---------- ADMIN: APPS & API HUB ----------
  function renderAppsGrid() {
    const grid = $("apps-grid");
    if (!state.apps.length) {
      grid.innerHTML = `<div class="empty-state">Belum ada aplikasi. Klik Tambah Aplikasi untuk memulai.</div>`;
      return;
    }
    grid.innerHTML = state.apps.map((a) => {
      const total = state.licenses.filter((l) => l.app_slug === a.slug).length;
      const act = state.licenses.filter((l) => l.app_slug === a.slug && effStatus(l) === "active").length;
      const badge = !a.is_active
        ? `<span class="badge badge-revoked">OFF</span>`
        : a.is_maintenance
          ? `<span class="badge badge-amber">MAINT</span>`
          : `<span class="badge badge-active">ACTIVE</span>`;
      const netlifyUrl = `${location.origin}/api/verify/${a.slug}`;
      return `
        <div class="app-card well">
          <div class="app-card-top">
            <div>
              <strong>${esc(a.name)}</strong>
              <div><span class="app-slug-pill">${esc(a.slug)}</span></div>
            </div>
            ${badge}
          </div>
          <div class="app-meta">
            <div><span>Prefix</span><strong class="mono">${esc(a.key_prefix)}</strong></div>
            <div><span>Versi</span><strong class="mono">${esc(a.latest_version || "1.0.0")}</strong></div>
            <div><span>Key Aktif/Total</span><strong class="mono">${act}/${total}</strong></div>
          </div>
          <div class="btn-group">
            <button type="button" class="btn btn-primary btn-xs" data-app-snippet="${a.id}">Kode Integrasi</button>
            <button type="button" class="btn btn-ghost btn-xs" data-copy-val="${esc(netlifyUrl)}">Copy Link API</button>
            <button type="button" class="btn btn-ghost btn-xs" data-app-edit="${a.id}">Edit</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-app-del="${a.id}">Hapus</button>
          </div>
        </div>
      `;
    }).join("");
  }

  function buildSnippet(app, tab) {
    const rpcUrl = `${SUPA_URL}/rest/v1/rpc/verify_app_license`;
    const netlifyUrl = `${location.origin}/api/verify/${app.slug}`;
    const slug = app.slug;
    if (tab === "js") {
      return `// Verifikasi langsung ke Supabase RPC (${app.name})
async function verifyLicense(licenseKey, hwid = "WEB-CLIENT") {
  const res = await fetch("${rpcUrl}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": "${SUPA_KEY}"
    },
    body: JSON.stringify({
      p_app_slug: "${slug}",
      p_license_key: licenseKey.trim(),
      p_hwid: hwid
    })
  });
  const data = await res.json();
  if (!data.valid) throw new Error(data.message || data.code);
  return data; // { valid: true, expires_at, latest_version, download_url, ... }
}`;
    }
    if (tab === "py") {
      return `# Verifikasi Python (${app.name}) — pip install requests
import requests

RPC_URL = "${rpcUrl}"
API_KEY = "${SUPA_KEY}"

def verify_license(license_key: str, hwid: str = "PC-01"):
    r = requests.post(
        RPC_URL,
        headers={"Content-Type": "application/json", "apikey": API_KEY},
        json={
            "p_app_slug": "${slug}",
            "p_license_key": license_key.strip(),
            "p_hwid": hwid,
        },
        timeout=15,
    )
    return r.json()

print(verify_license("${app.key_prefix}-XXXX-XXXX-XXXX", "HWID-TEST"))`;
    }
    if (tab === "csharp") {
      return `// C# / .NET / Unity (${app.name})
using System.Net.Http;
using System.Text;
using System.Text.Json;

var client = new HttpClient();
client.DefaultRequestHeaders.Add("apikey", "${SUPA_KEY}");
var payload = JsonSerializer.Serialize(new {
    p_app_slug = "${slug}",
    p_license_key = "MASUKKAN-KEY",
    p_hwid = "HWID-DEVICE"
});
var content = new StringContent(payload, Encoding.UTF8, "application/json");
var resp = await client.PostAsync("${rpcUrl}", content);
var json = await resp.Content.ReadAsStringAsync();
Console.WriteLine(json);`;
    }
    if (tab === "curl") {
      return `curl -X POST "${rpcUrl}" \\
  -H "Content-Type: application/json" \\
  -H "apikey: ${SUPA_KEY}" \\
  -d '{"p_app_slug":"${slug}","p_license_key":"${app.key_prefix}-XXXX-XXXX-XXXX","p_hwid":"DEV-001"}'`;
    }
    return `// Endpoint Bersih via Netlify Functions (tanpa expose apikey Supabase di client!)
// Syarat:
//   1. Netlify Project Visibility diset Public (saat siap dipakai app luar)
//   2. Env Vars di Netlify: SUPABASE_URL & SUPABASE_ANON_KEY
//
// POST ${netlifyUrl}
// Content-Type: application/json
// Body: { "key": "${app.key_prefix}-XXXX-XXXX-XXXX", "hwid": "DEV-001" }

fetch("${netlifyUrl}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ key: "MASUKKAN-KEY", hwid: "DEV-001" })
}).then(r => r.json()).then(console.log);`;
  }

  function renderGlobalApiBox() {
    const el = $("global-api-box");
    if (!el) return;
    el.textContent =
`DIRECT SUPABASE RPC (Jalan walau Netlify Private)
POST ${SUPA_URL}/rest/v1/rpc/verify_app_license
Headers: Content-Type: application/json | apikey: <ANON_KEY>
Body: { "p_app_slug": "<slug>", "p_license_key": "<key>", "p_hwid": "<hwid>" }

NETLIFY CLEAN ENDPOINT (Wajib Env Vars + Site Public)
POST ${location.origin}/api/verify/<app_slug>
Body: { "key": "<key>", "hwid": "<hwid>" }`;
  }

  // ---------- ADMIN: USERS, HWID, LOGS ----------
  function renderUsersTable() {
    const q = String($("users-search").value || "").trim().toLowerCase();
    const rf = $("users-role-filter").value;
    const sortF = $("users-sort").value;

    const keyCounts = {};
    for (const l of state.licenses) {
      if (l.owner_id) keyCounts[l.owner_id] = (keyCounts[l.owner_id] || 0) + 1;
    }

    const list = state.users.filter((u) => {
      if (rf === "member" && (u.role !== "member" || u.is_banned)) return false;
      if (rf === "admin" && u.role !== "admin") return false;
      if (rf === "banned" && !u.is_banned) return false;
      if (q) {
        const blob = `${u.full_name || ""} ${u.username || ""} ${u.email || ""}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });

    if (sortF === "credits_desc") list.sort((a, b) => Number(b.credits || 0) - Number(a.credits || 0));
    else if (sortF === "keys_desc") list.sort((a, b) => (keyCounts[b.id] || 0) - (keyCounts[a.id] || 0));
    else if (sortF === "email_asc") list.sort((a, b) => String(a.email || "").localeCompare(String(b.email || "")));
    else list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    $("users-count-label").textContent = `${list.length} akun ditampilkan dari ${state.users.length} total`;
    const wrap = $("users-table-wrap");
    if (!list.length) {
      wrap.innerHTML = `<div class="empty-state">Akun tidak ditemukan.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr><th>Member</th><th>Username</th><th>Role</th><th>Saldo</th><th>Keys</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>${list.map((u) => {
          const isSelf = u.id === state.session?.user?.id;
          return `<tr>
            <td><div><strong>${esc(u.full_name || "-")}</strong></div><div class="small muted">${esc(u.email || "-")}</div></td>
            <td class="mono small muted">${esc(u.username || "-")}</td>
            <td><span class="badge ${u.role === "admin" ? "badge-admin" : "badge-muted"}">${esc(u.role)}</span></td>
            <td class="mono"><strong>${u.credits ?? 0}</strong></td>
            <td class="mono">${keyCounts[u.id] || 0}</td>
            <td>${u.is_banned ? `<span class="badge badge-banned">BANNED</span>` : `<span class="badge badge-active">OK</span>`}</td>
            <td><div class="btn-group">
              <button type="button" class="btn btn-ghost btn-xs" data-u-credit="${u.id}">Kredit</button>
              <button type="button" class="btn btn-ghost btn-xs" data-u-keys="${esc(u.email || "")}">Keys</button>
              ${!isSelf ? `<button type="button" class="btn btn-ghost btn-xs" data-u-role="${u.id}">${u.role === "admin" ? "Set Member" : "Set Admin"}</button>` : ""}
              ${!isSelf ? `<button type="button" class="btn ${u.is_banned ? "btn-emerald" : "btn-danger-outline"} btn-xs" data-u-ban="${u.id}">${u.is_banned ? "Unban" : "Ban"}</button>` : ""}
            </div></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`;
  }

  function renderBannedHwids() {
    const wrap = $("hwid-ban-wrap");
    if (!state.bannedHwids.length) {
      wrap.innerHTML = `<div class="empty-state">Tidak ada HWID di daftar blokir.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr><th>HWID</th><th>Alasan</th><th>Impact Key</th><th>Tanggal</th><th>Aksi</th></tr></thead>
        <tbody>${state.bannedHwids.map((b) => {
          const hits = state.licenses.filter((l) => Array.isArray(l.hwids) && l.hwids.includes(b.hwid)).length;
          return `<tr>
            <td class="mono">${esc(b.hwid)}</td>
            <td class="small muted">${esc(b.reason || "-")}</td>
            <td class="mono">${hits} key</td>
            <td class="mono small">${fmtDate(b.created_at)}</td>
            <td><button type="button" class="btn btn-ghost btn-xs" data-unban-hwid="${esc(b.hwid)}">Unban</button></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`;
  }

  function renderLogsTable() {
    const q = String($("logs-search").value || "").trim().toLowerCase();
    const af = $("logs-action-filter").value;
    const list = state.logs.filter((g) => {
      if (af !== "all" && !String(g.action || "").startsWith(af)) return false;
      if (q) {
        const blob = `${g.actor_email || ""} ${g.action || ""} ${g.target || ""} ${g.detail || ""}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
    const wrap = $("logs-table-wrap");
    if (!list.length) {
      wrap.innerHTML = `<div class="empty-state">Belum ada log aktivitas.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div class="table-wrap"><table>
        <thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Target</th><th>Detail</th></tr></thead>
        <tbody>${list.map((g) => `
          <tr>
            <td class="mono small">${fmtDate(g.created_at)}</td>
            <td class="small muted">${esc(g.actor_email || "-")}</td>
            <td><span class="badge badge-muted mono">${esc(g.action)}</span></td>
            <td class="mono small">${esc(g.target || "-")}</td>
            <td class="small muted">${esc(g.detail || "-")}</td>
          </tr>
        `).join("")}</tbody>
      </table></div>`;
  }

  // ---------- COMMAND PALETTE (Ctrl+K) ----------
  function openCommandPalette() {
    $("cmd-input").value = "";
    renderCmdResults("");
    openModal("modal-cmd");
    setTimeout(() => $("cmd-input").focus(), 40);
  }

  function renderCmdResults(query) {
    const q = String(query || "").trim().toLowerCase();
    const items = [];

    const navDefs = [
      ["Ringkasan", "view-overview", "VIEW"],
      ["Generate Key", "view-generate", "VIEW"],
      ["Beli Kredit QRIS", "view-topup", "VIEW"],
      ["Extend & Revoke", "view-key-control", "VIEW"],
      ["Direktori Key", "view-keys", "VIEW"]
    ];
    if (isAdmin()) {
      navDefs.push(
        ["Antrean Top-Up", "view-topups-admin", "ADMIN"],
        ["Aplikasi & API", "view-apps", "ADMIN"],
        ["Member & Kredit", "view-users", "ADMIN"],
        ["HWID Blacklist", "view-hwid-ban", "ADMIN"],
        ["Command Center", "view-command", "ADMIN"],
        ["Audit Log", "view-logs", "ADMIN"],
        ["Export & Backup", "view-export", "ADMIN"]
      );
    }

    for (const [label, viewId, tag] of navDefs) {
      if (!q || label.toLowerCase().includes(q)) {
        items.push({ label, tag, act: () => switchView(viewId) });
      }
    }

    if (isAdmin()) {
      const quickActs = [
        ["Tambah Aplikasi Baru", "ACTION", () => { switchView("view-apps"); openAppModal(null); }],
        ["Bonus Kredit Massal Member", "ACTION", () => $("mass-bonus-btn").click()],
        ["Full Backup Snapshot (.json)", "BACKUP", () => handleExport("full-snapshot")]
      ];
      for (const [label, tag, act] of quickActs) {
        if (!q || label.toLowerCase().includes(q)) items.push({ label, tag, act });
      }
    }

    // Live license key matches
    const kMatches = state.licenses.filter((l) =>
      q && `${l.license_key} ${l.note || ""} ${l.app_slug || ""}`.toLowerCase().includes(q)
    ).slice(0, 5);
    for (const l of kMatches) {
      items.push({
        label: `${l.license_key} (${l.app_slug || "-"})`,
        tag: effStatus(l).toUpperCase(),
        act: () => { switchView("view-key-control"); selectKeyForControl(l.id); }
      });
    }

    // Live member matches (Admin)
    if (isAdmin() && q) {
      const uMatches = state.users.filter((u) =>
        `${u.email || ""} ${u.username || ""} ${u.full_name || ""}`.toLowerCase().includes(q)
      ).slice(0, 5);
      for (const u of uMatches) {
        items.push({
          label: `${u.email || u.username} — ${u.credits} Kredit`,
          tag: "MEMBER",
          act: () => { switchView("view-users"); $("users-search").value = u.email || u.username || ""; renderUsersTable(); }
        });
      }
    }

    const box = $("cmd-results");
    if (!items.length) {
      box.innerHTML = `<div class="empty-state" style="padding:20px;">Tidak ada hasil cocok.</div>`;
      return;
    }
    box.innerHTML = items.map((it, i) => `
      <button type="button" class="cmd-item" data-cmd-idx="${i}">
        <span>${esc(it.label)}</span>
        <span class="cmd-tag">${esc(it.tag)}</span>
      </button>
    `).join("");
    box.querySelectorAll("[data-cmd-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeModal("modal-cmd");
        items[Number(btn.dataset.cmdIdx)].act();
      });
    });
  }

  // ---------- APP MODAL ----------
  function openAppModal(app) {
    $("app-modal-title").textContent = app ? "Edit Aplikasi" : "Tambah Aplikasi Baru";
    $("app-edit-id").value = app?.id || "";
    $("app-name").value = app?.name || "";
    $("app-slug").value = app?.slug || "";
    $("app-prefix").value = app?.key_prefix || "";
    $("app-version").value = app?.latest_version || "1.0.0";
    $("app-download").value = app?.download_url || "";
    $("app-notice").value = app?.notice_text || "";
    $("app-active").checked = app ? !!app.is_active : true;
    $("app-maintenance").checked = app ? !!app.is_maintenance : false;
    openModal("modal-app");
  }

  // ---------- EXPORT ----------
  function handleExport(kind) {
    const stamp = new Date().toISOString().slice(0, 10);
    const keyCols = [
      ["license_key", (r) => r.license_key], ["app_slug", (r) => r.app_slug],
      ["owner_email", (r) => r.owner_email], ["status", (r) => effStatus(r)],
      ["duration_days", (r) => r.duration_days], ["expires_at", (r) => r.expires_at],
      ["max_devices", (r) => r.max_devices], ["hwids", (r) => (r.hwids || []).join("|")],
      ["verify_count", (r) => r.verify_count], ["note", (r) => r.note], ["created_at", (r) => r.created_at]
    ];
    const userCols = [
      ["email", (r) => r.email], ["username", (r) => r.username], ["full_name", (r) => r.full_name],
      ["role", (r) => r.role], ["credits", (r) => r.credits], ["is_banned", (r) => r.is_banned],
      ["created_at", (r) => r.created_at]
    ];
    const topupCols = [
      ["created_at", (r) => r.created_at], ["user_email", (r) => r.user_email], ["username", (r) => r.username],
      ["credits", (r) => r.credits], ["amount_idr", (r) => r.amount_idr], ["transfer_note", (r) => r.transfer_note],
      ["sender_name", (r) => r.sender_name], ["reference_code", (r) => r.reference_code],
      ["status", (r) => r.status], ["admin_note", (r) => r.admin_note]
    ];
    const appCols = [
      ["name", (r) => r.name], ["slug", (r) => r.slug], ["key_prefix", (r) => r.key_prefix],
      ["latest_version", (r) => r.latest_version], ["download_url", (r) => r.download_url],
      ["is_active", (r) => r.is_active], ["is_maintenance", (r) => r.is_maintenance]
    ];
    const logCols = [
      ["created_at", (r) => r.created_at], ["actor_email", (r) => r.actor_email],
      ["action", (r) => r.action], ["target", (r) => r.target], ["detail", (r) => r.detail]
    ];

    if (kind === "keys-csv") downloadFile(`ryuga-keys-${stamp}.csv`, toCSV(state.licenses, keyCols), "text/csv");
    else if (kind === "keys-json") downloadFile(`ryuga-keys-${stamp}.json`, JSON.stringify(state.licenses, null, 2), "application/json");
    else if (kind === "users-csv") downloadFile(`ryuga-users-${stamp}.csv`, toCSV(state.users, userCols), "text/csv");
    else if (kind === "users-json") downloadFile(`ryuga-users-${stamp}.json`, JSON.stringify(state.users, null, 2), "application/json");
    else if (kind === "topups-csv") downloadFile(`ryuga-topups-${stamp}.csv`, toCSV(state.adminTopups, topupCols), "text/csv");
    else if (kind === "topups-json") downloadFile(`ryuga-topups-${stamp}.json`, JSON.stringify(state.adminTopups, null, 2), "application/json");
    else if (kind === "apps-csv") downloadFile(`ryuga-apps-${stamp}.csv`, toCSV(state.apps, appCols), "text/csv");
    else if (kind === "apps-json") downloadFile(`ryuga-apps-${stamp}.json`, JSON.stringify(state.apps, null, 2), "application/json");
    else if (kind === "logs-csv") downloadFile(`ryuga-logs-${stamp}.csv`, toCSV(state.logs, logCols), "text/csv");
    else if (kind === "logs-json") downloadFile(`ryuga-logs-${stamp}.json`, JSON.stringify(state.logs, null, 2), "application/json");
    else if (kind === "full-snapshot") {
      downloadFile(`ryuga-snapshot-${stamp}.json`, JSON.stringify({
        exported_at: new Date().toISOString(),
        version: "4.0.0",
        settings: state.settings,
        apps: state.apps,
        profiles: state.users,
        licenses: state.licenses,
        topup_requests: state.adminTopups,
        banned_hwids: state.bannedHwids,
        audit_logs: state.logs
      }, null, 2), "application/json");
    }
    toast("File export sedang diunduh.", "success");
  }

  // ---------- EVENTS ----------
  function bindEvents() {
    // Auth Tabs & Password toggles
    $("tab-login").addEventListener("click", () => {
      $("tab-login").classList.add("active");
      $("tab-register").classList.remove("active");
      $("login-form").classList.remove("hidden");
      $("register-form").classList.add("hidden");
      hideAuthAlert();
    });
    $("tab-register").addEventListener("click", () => {
      $("tab-register").classList.add("active");
      $("tab-login").classList.remove("active");
      $("register-form").classList.remove("hidden");
      $("login-form").classList.add("hidden");
      hideAuthAlert();
    });
    document.querySelectorAll("[data-toggle-pass]").forEach((b) => {
      b.addEventListener("click", () => {
        const inp = $(b.dataset.togglePass);
        inp.type = inp.type === "password" ? "text" : "password";
      });
    });

    $("login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      hideAuthAlert();
      const btn = $("login-submit");
      btn.disabled = true; btn.textContent = "Memverifikasi...";
      const { error } = await sb.auth.signInWithPassword({
        email: $("login-email").value.trim(),
        password: $("login-password").value
      });
      btn.disabled = false; btn.textContent = "Masuk Console";
      if (error) showAuthAlert(error.message);
    });

    $("register-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      hideAuthAlert();
      if (!state.settings.registration_open) return showAuthAlert("Pendaftaran sedang ditutup.");
      const btn = $("reg-submit");
      btn.disabled = true; btn.textContent = "Mendaftarkan...";
      const { data, error } = await sb.auth.signUp({
        email: $("reg-email").value.trim(),
        password: $("reg-password").value,
        options: { data: { full_name: $("reg-name").value.trim() } }
      });
      btn.disabled = false; btn.textContent = "Buat Akun Member";
      if (error) return showAuthAlert(error.message);
      if (data?.user && !data?.session) {
        showAuthAlert(`Akun dibuat dengan bonus ${state.settings.default_signup_credits ?? 2} kredit. Silakan cek email verifikasi lalu login.`, "success");
      } else {
        toast(`Registrasi berhasil. Bonus ${state.settings.default_signup_credits ?? 2} kredit aktif.`, "success");
      }
    });

    // Shell navigation
    document.querySelectorAll(".nav-item").forEach((b) => {
      b.addEventListener("click", () => switchView(b.dataset.view));
    });
    $("sidebar-collapse-btn").addEventListener("click", () => $("sidebar").classList.toggle("collapsed"));
    $("mobile-menu-btn").addEventListener("click", () => {
      $("sidebar").classList.add("open");
      $("sidebar-overlay").classList.remove("hidden");
    });
    $("sidebar-overlay").addEventListener("click", () => {
      $("sidebar").classList.remove("open");
      $("sidebar-overlay").classList.add("hidden");
    });
    $("logout-btn").addEventListener("click", async () => { await sb.auth.signOut(); });
    $("refresh-btn").addEventListener("click", async () => {
      await loadAllData();
      toast("Data disinkronkan.", "success");
    });
    $("cmd-palette-btn").addEventListener("click", openCommandPalette);
    $("cmd-input").addEventListener("input", (e) => renderCmdResults(e.target.value));

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        if (!state.session) return;
        e.preventDefault();
        openCommandPalette();
      } else if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop:not(.hidden)").forEach((m) => m.classList.add("hidden"));
      }
    });

    // Modals close
    document.querySelectorAll("[data-close-modal]").forEach((b) => {
      b.addEventListener("click", () => closeModal(b.dataset.closeModal));
    });
    $("confirm-ok-btn").addEventListener("click", async () => {
      const cb = state.confirmCb;
      const val = $("confirm-input").value.trim();
      const selVal = $("confirm-select").value;
      closeModal("modal-confirm");
      state.confirmCb = null;
      if (typeof cb === "function") await cb(val, selVal);
    });

    // Generate Key
    $("gen-app-select").addEventListener("change", updateGenAppMeta);
    document.querySelectorAll("#duration-presets .preset-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("#duration-presets .preset-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.selectedDays = Number(b.dataset.days);
        $("gen-custom-days").value = "";
        updateGenPreview();
      });
    });
    $("gen-custom-days").addEventListener("input", updateGenPreview);
    $("gen-qty").addEventListener("input", updateGenPreview);

    $("generate-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("gen-submit-btn");
      btn.disabled = true; btn.textContent = "Menerbitkan...";
      const { data, error } = await sb.rpc("generate_keys", {
        p_app_slug: $("gen-app-select").value,
        p_days: getSelectedGenDays(),
        p_qty: Number($("gen-qty").value || 1),
        p_max_devices: Number($("gen-max-devices").value || 1),
        p_note: $("gen-note").value.trim(),
        p_custom_prefix: isAdmin() ? ($("gen-prefix").value.trim() || null) : null,
        p_target_email: isAdmin() ? ($("gen-target-email").value.trim() || null) : null
      });
      btn.disabled = false; btn.textContent = "Terbitkan Key";
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal generate key.", "error");

      state.latestGenerated = data.keys || [];
      $("gen-output-box").value = state.latestGenerated.join("\n");
      $("copy-latest-btn").disabled = !state.latestGenerated.length;
      $("dl-latest-btn").disabled = !state.latestGenerated.length;
      toast(data.message, "success");
      await loadAllData();
    });

    $("copy-latest-btn").addEventListener("click", () => {
      if (state.latestGenerated.length) copyText(state.latestGenerated.join("\n"), "Batch key disalin.");
    });
    $("dl-latest-btn").addEventListener("click", () => {
      if (state.latestGenerated.length) {
        downloadFile(`ryuga-keys-${$("gen-app-select").value}-${Date.now()}.txt`, state.latestGenerated.join("\n"));
      }
    });

    // Top-Up QRIS Manual
    document.querySelectorAll("#topup-presets .preset-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("#topup-presets .preset-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        $("topup-credits-input").value = b.dataset.credits;
        updateTopupPreview();
      });
    });
    $("topup-credits-input").addEventListener("input", updateTopupPreview);
    $("topup-id-mode").addEventListener("change", updateTopupPreview);
    $("copy-transfer-note-btn").addEventListener("click", () => {
      copyText(getRequiredTransferNote(), "Catatan transfer wajib disalin. Tempel di berita transfer QRIS.");
    });

    $("topup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!$("topup-agree-check").checked) return toast("Centang konfirmasi catatan transfer terlebih dahulu.", "error");
      const btn = $("topup-submit-btn");
      btn.disabled = true; btn.textContent = "Mengirim tiket...";
      const { data, error } = await sb.rpc("request_topup", {
        p_credits: Number($("topup-credits-input").value),
        p_transfer_note: getRequiredTransferNote(),
        p_sender_name: $("topup-sender-input").value.trim(),
        p_reference: $("topup-ref-input").value.trim()
      });
      btn.disabled = false; btn.textContent = "Saya Sudah Transfer — Kirim Konfirmasi";
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal mengirim konfirmasi.", "error");
      $("topup-agree-check").checked = false;
      $("topup-sender-input").value = "";
      $("topup-ref-input").value = "";
      toast(data.message, "success");
      await loadAllData();
    });

    // Key Control
    $("ctrl-key-select").addEventListener("change", (e) => selectKeyForControl(e.target.value));
    $("ctrl-search-input").addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      if (!q) return;
      const hit = state.licenses.find((l) => l.license_key.toLowerCase() === q)
        || state.licenses.find((l) => l.license_key.toLowerCase().includes(q));
      if (hit) selectKeyForControl(hit.id);
    });
    $("ctrl-copy-btn").addEventListener("click", () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (lic) copyText(lic.license_key, "Key disalin.");
    });
    document.querySelectorAll("#extend-presets .preset-btn").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("#extend-presets .preset-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.selectedExtDays = Number(b.dataset.extDays);
        $("ext-custom-days").value = "";
        updateExtendPreview();
      });
    });
    $("ext-custom-days").addEventListener("input", updateExtendPreview);

    $("ctrl-extend-btn").addEventListener("click", async () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (!lic) return;
      const days = getSelectedExtDays();
      const { data, error } = await sb.rpc("extend_key", { p_license_id: lic.id, p_days: days });
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal extend.", "error");
      toast(data.message, "success");
      await loadAllData();
    });

    $("ctrl-revoke-btn").addEventListener("click", () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (!lic) return;
      askConfirm({
        title: "Revoke License Key?",
        message: `Key ${lic.license_key} akan langsung diblokir dari aplikasi client.`,
        okText: "Revoke", danger: true,
        onConfirm: async () => {
          const { data, error } = await sb.rpc("revoke_key", {
            p_license_id: lic.id,
            p_reason: $("ctrl-reason-input").value.trim()
          });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal revoke.", "error");
          $("ctrl-reason-input").value = "";
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    $("ctrl-restore-btn").addEventListener("click", async () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (!lic) return;
      const { data, error } = await sb.rpc("restore_key", { p_license_id: lic.id });
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal restore.", "error");
      toast(data.message, "success");
      await loadAllData();
    });

    $("ctrl-reset-hwid-btn").addEventListener("click", async () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (!lic) return;
      const { data, error } = await sb.rpc("reset_hwid", { p_license_id: lic.id });
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal reset HWID.", "error");
      toast(data.message, "success");
      await loadAllData();
    });

    $("ctrl-edit-meta-btn").addEventListener("click", () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (!lic) return;
      state.metaTargetId = lic.id;
      $("meta-key-label").textContent = lic.license_key;
      $("meta-max-devices").value = lic.max_devices || 1;
      $("meta-note").value = lic.note || "";
      openModal("modal-license-meta");
    });

    $("meta-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const { data, error } = await sb.rpc("admin_update_license_meta", {
        p_license_id: state.metaTargetId,
        p_max_devices: Number($("meta-max-devices").value),
        p_note: $("meta-note").value.trim()
      });
      closeModal("modal-license-meta");
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal update metadata.", "error");
      toast(data.message, "success");
      await loadAllData();
    });

    $("ctrl-delete-btn").addEventListener("click", () => {
      const lic = state.licenses.find((l) => l.id === state.selectedLicenseId);
      if (!lic) return;
      askConfirm({
        title: "Hapus Permanen?",
        message: `Key ${lic.license_key} akan dihapus permanen dari database.`,
        okText: "Hapus Permanen", danger: true,
        onConfirm: async () => {
          const { data, error } = await sb.rpc("delete_key", { p_license_id: lic.id });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal hapus.", "error");
          state.selectedLicenseId = null;
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    // Live Verify Simulator
    $("sim-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const out = $("sim-output");
      out.classList.remove("hidden");
      out.textContent = "Memanggil verify_app_license...";
      const { data, error } = await sb.rpc("verify_app_license", {
        p_app_slug: $("sim-app").value,
        p_license_key: $("sim-key").value.trim(),
        p_hwid: $("sim-hwid").value.trim() || null
      });
      out.textContent = JSON.stringify(error || data, null, 2);
      await loadAllData();
    });

    // Directory filters & Bulk Ops
    ["keys-search", "keys-app-filter", "keys-status-filter", "keys-sort"].forEach((id) => {
      $(id).addEventListener("input", renderKeysTable);
      $(id).addEventListener("change", renderKeysTable);
    });

    $("copy-selected-keys-btn").addEventListener("click", () => {
      const keys = state.licenses.filter((l) => state.selectedKeysIds.has(l.id)).map((l) => l.license_key);
      if (keys.length) copyText(keys.join("\n"), `${keys.length} key terpilih disalin.`);
    });

    $("bulk-extend-sel-btn").addEventListener("click", () => {
      const ids = [...state.selectedKeysIds];
      if (!ids.length) return;
      askConfirm({
        title: `Extend ${ids.length} Key Terpilih`,
        message: "Masukkan jumlah hari tambahan.",
        inputLabel: "Tambahan Hari (1-365)", inputType: "number", inputValue: "7",
        okText: "Extend Terpilih",
        onConfirm: async (val) => {
          const { data, error } = await sb.rpc("admin_bulk_extend_selected", { p_ids: ids, p_days: Number(val || 0) });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
          state.selectedKeysIds.clear();
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    $("bulk-revoke-sel-btn").addEventListener("click", () => {
      const ids = [...state.selectedKeysIds];
      if (!ids.length) return;
      askConfirm({
        title: `Revoke ${ids.length} Key Terpilih?`,
        message: "Seluruh key yang dicentang akan dinonaktifkan.",
        inputLabel: "Alasan Revoke", inputPlaceholder: "Bulk moderation",
        okText: "Revoke Terpilih", danger: true,
        onConfirm: async (val) => {
          const { data, error } = await sb.rpc("admin_bulk_revoke_selected", { p_ids: ids, p_reason: val });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
          state.selectedKeysIds.clear();
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    $("bulk-extend-btn").addEventListener("click", () => {
      const appOpts = [{ value: "", label: "Semua Aplikasi" }].concat(
        state.apps.map((a) => ({ value: a.slug, label: `${a.name} (${a.slug})` }))
      );
      askConfirm({
        title: "Bulk Extend Key Aktif",
        message: "Tambahkan hari kompensasi ke seluruh key berstatus aktif.",
        inputLabel: "Jumlah Hari (1-365)", inputType: "number", inputValue: "3",
        selectLabel: "Cakupan Aplikasi", selectOptions: appOpts,
        okText: "Jalankan",
        onConfirm: async (val, appSlug) => {
          const { data, error } = await sb.rpc("admin_bulk_extend_active", {
            p_days: Number(val || 0),
            p_app_slug: appSlug || null
          });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    $("bulk-revoke-exp-btn").addEventListener("click", () => {
      const appOpts = [{ value: "", label: "Semua Aplikasi" }].concat(
        state.apps.map((a) => ({ value: a.slug, label: `${a.name} (${a.slug})` }))
      );
      askConfirm({
        title: "Revoke Semua Key Expired",
        message: "Tandai seluruh key kedaluwarsa menjadi status revoked.",
        selectLabel: "Cakupan Aplikasi", selectOptions: appOpts,
        okText: "Revoke Semua", danger: true,
        onConfirm: async (_v, appSlug) => {
          const { data, error } = await sb.rpc("admin_bulk_revoke_expired", { p_app_slug: appSlug || null });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    // Admin Top-Up filters
    $("admin-topup-filter").addEventListener("change", renderAdminTopups);
    $("admin-topup-search").addEventListener("input", renderAdminTopups);

    // Apps CRUD
    $("add-app-btn").addEventListener("click", () => openAppModal(null));
    $("app-name").addEventListener("input", () => {
      if (!$("app-edit-id").value) {
        $("app-slug").value = $("app-name").value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      }
    });
    $("app-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const { data, error } = await sb.rpc("admin_upsert_app", {
        p_id: $("app-edit-id").value || null,
        p_name: $("app-name").value.trim(),
        p_slug: $("app-slug").value.trim().toLowerCase(),
        p_key_prefix: $("app-prefix").value.trim().toUpperCase(),
        p_latest_version: $("app-version").value.trim() || "1.0.0",
        p_download_url: $("app-download").value.trim(),
        p_notice_text: $("app-notice").value.trim(),
        p_is_active: $("app-active").checked,
        p_is_maintenance: $("app-maintenance").checked
      });
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal menyimpan aplikasi.", "error");
      closeModal("modal-app");
      toast(data.message, "success");
      await loadAllData();
    });

    // Snippet modal tabs
    document.querySelectorAll("[data-snip-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("[data-snip-tab]").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.activeSnippetTab = b.dataset.snipTab;
        if (state.activeSnippetApp) $("snippet-code").textContent = buildSnippet(state.activeSnippetApp, state.activeSnippetTab);
      });
    });
    $("copy-snippet-btn").addEventListener("click", () => {
      copyText($("snippet-code").textContent, "Kode integrasi disalin.");
    });

    // Users & Mass Bonus
    ["users-search", "users-role-filter", "users-sort"].forEach((id) => {
      $(id).addEventListener("input", renderUsersTable);
      $(id).addEventListener("change", renderUsersTable);
    });
    $("mass-bonus-btn").addEventListener("click", () => {
      askConfirm({
        title: "Bonus Massal Member Aktif",
        message: "Tambahkan kredit ke seluruh member non-banned sekaligus.",
        inputLabel: "Jumlah Kredit Bonus (1-1000)", inputType: "number", inputValue: "2",
        okText: "Bagikan Bonus",
        onConfirm: async (val) => {
          const { data, error } = await sb.rpc("admin_mass_bonus_credits", {
            p_amount: Number(val || 0), p_note: "Bonus massal Administrator"
          });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    $("credit-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const { data, error } = await sb.rpc("admin_adjust_credits", {
        p_user_id: state.creditTargetId,
        p_mode: $("credit-mode").value,
        p_amount: Number($("credit-amount").value || 0),
        p_note: $("credit-note").value.trim()
      });
      closeModal("modal-credit");
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal ubah saldo.", "error");
      toast(data.message, "success");
      await loadAllData();
    });

    // HWID Blacklist
    $("hwid-ban-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const { data, error } = await sb.rpc("admin_toggle_hwid_ban", {
        p_action: "ban",
        p_hwid: $("ban-hwid-input").value.trim(),
        p_reason: $("ban-hwid-reason").value.trim()
      });
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal blokir HWID.", "error");
      $("ban-hwid-input").value = "";
      $("ban-hwid-reason").value = "";
      toast(data.message, "success");
      await loadAllData();
    });

    // Settings Command Center
    $("set-qris-url").addEventListener("input", (e) => {
      $("set-qris-preview").src = e.target.value.trim() || "/assets/qris.png";
    });
    $("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        announcement_text: $("set-announcement").value.trim(),
        announcement_enabled: $("set-ann-enabled").checked,
        announcement_type: $("set-ann-type").value,
        maintenance_mode: $("set-maintenance").checked,
        registration_open: $("set-reg-open").checked,
        default_signup_credits: Number($("set-signup-credits").value),
        price_1d: Number($("set-p1").value),
        price_3d: Number($("set-p3").value),
        price_7d: Number($("set-p7").value),
        price_30d: Number($("set-p30").value),
        price_extend_per_day: Number($("set-pext").value),
        qris_image_url: $("set-qris-url").value.trim() || "/assets/qris.png",
        qris_merchant_name: $("set-qris-merchant").value.trim() || "RYUGAXMODS",
        admin_contact_url: $("set-contact-url").value.trim(),
        credit_price_idr: Number($("set-idr-rate").value),
        min_topup_credits: Number($("set-min-topup").value)
      };
      const { data, error } = await sb.rpc("admin_update_settings", { p_settings: payload });
      if (error || !data?.success) return toast(error?.message || data?.message || "Gagal menyimpan.", "error");
      toast(data.message, "success");
      await loadAllData();
    });

    // Audit Log filters & purge
    $("logs-search").addEventListener("input", renderLogsTable);
    $("logs-action-filter").addEventListener("change", renderLogsTable);
    $("purge-logs-btn").addEventListener("click", () => {
      askConfirm({
        title: "Purge Audit Log Lama",
        message: "Hapus log lebih lama dari jumlah hari berikut.",
        inputLabel: "Hapus Log Lebih Lama Dari (Hari)", inputType: "number", inputValue: "90",
        okText: "Purge", danger: true,
        onConfirm: async (val) => {
          const { data, error } = await sb.rpc("admin_purge_logs", { p_days: Number(val || 90) });
          if (error || !data?.success) return toast(error?.message || data?.message || "Gagal purge.", "error");
          toast(data.message, "success");
          await loadAllData();
        }
      });
    });

    // Exports
    document.querySelectorAll("[data-export]").forEach((b) => {
      b.addEventListener("click", () => handleExport(b.dataset.export));
    });

    // Delegated clicks & checkbox changes
    document.addEventListener("change", (e) => {
      if (e.target.id === "keys-select-all") {
        const list = getFilteredKeys();
        if (e.target.checked) list.forEach((l) => state.selectedKeysIds.add(l.id));
        else list.forEach((l) => state.selectedKeysIds.delete(l.id));
        renderKeysTable();
        return;
      }
      const keyChk = e.target.closest("[data-key-chk]");
      if (keyChk) {
        const id = keyChk.dataset.keyChk;
        if (keyChk.checked) state.selectedKeysIds.add(id);
        else state.selectedKeysIds.delete(id);
        updateSelectionButtons();
      }
    });

    document.addEventListener("click", async (e) => {
      const jump = e.target.closest("[data-jump]");
      if (jump) { switchView(jump.dataset.jump); return; }

      const copyVal = e.target.closest("[data-copy-val]");
      if (copyVal) { copyText(copyVal.dataset.copyVal, "Disalin."); return; }

      const mg = e.target.closest("[data-manage-key]");
      if (mg) { switchView("view-key-control"); selectKeyForControl(mg.dataset.manageKey); return; }

      const qBan = e.target.closest("[data-quick-ban-hwid]");
      if (qBan) {
        const hwid = qBan.dataset.quickBanHwid;
        askConfirm({
          title: "Blokir HWID Secara Global?",
          message: `HWID ${hwid} akan ditolak di seluruh aplikasi.`,
          inputLabel: "Alasan Blokir", inputPlaceholder: "Sharing key / abuse",
          okText: "Ban Global", danger: true,
          onConfirm: async (val) => {
            const { data, error } = await sb.rpc("admin_toggle_hwid_ban", { p_action: "ban", p_hwid: hwid, p_reason: val });
            if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
            toast(data.message, "success");
            await loadAllData();
          }
        });
        return;
      }

      const appSnip = e.target.closest("[data-app-snippet]");
      if (appSnip) {
        const app = state.apps.find((a) => a.id === appSnip.dataset.appSnippet);
        if (!app) return;
        state.activeSnippetApp = app;
        state.activeSnippetTab = "js";
        $("snippet-title").textContent = `Integrasi API — ${app.name}`;
        $("snippet-sub").textContent = `slug: ${app.slug} • prefix: ${app.key_prefix}`;
        document.querySelectorAll("[data-snip-tab]").forEach((x) => x.classList.toggle("active", x.dataset.snipTab === "js"));
        $("snippet-code").textContent = buildSnippet(app, "js");
        openModal("modal-snippet");
        return;
      }

      const appEdit = e.target.closest("[data-app-edit]");
      if (appEdit) {
        const app = state.apps.find((a) => a.id === appEdit.dataset.appEdit);
        if (app) openAppModal(app);
        return;
      }

      const appDel = e.target.closest("[data-app-del]");
      if (appDel) {
        const app = state.apps.find((a) => a.id === appDel.dataset.appDel);
        if (!app) return;
        askConfirm({
          title: `Hapus Aplikasi ${app.name}?`,
          message: "Key lama tetap aman di database, tetapi aplikasi ini dihapus dari registry API.",
          okText: "Hapus", danger: true,
          onConfirm: async () => {
            const { data, error } = await sb.rpc("admin_delete_app", { p_id: app.id });
            if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
            toast(data.message, "success");
            await loadAllData();
          }
        });
        return;
      }

      const tAppr = e.target.closest("[data-topup-approve]");
      if (tAppr) {
        const req = state.adminTopups.find((t) => t.id === tAppr.dataset.topupApprove);
        if (!req) return;
        askConfirm({
          title: "Approve Top-Up QRIS?",
          message: `Pastikan mutasi ${fmtIDR(req.amount_idr)} dengan catatan "${req.transfer_note}" sudah masuk. +${req.credits} kredit akan ditambahkan ke ${req.user_email || "member"}.`,
          inputLabel: "Catatan Admin (Opsional)", inputPlaceholder: "Terverifikasi mutasi",
          okText: "Approve & Tambah Kredit",
          onConfirm: async (val) => {
            const { data, error } = await sb.rpc("admin_process_topup", { p_request_id: req.id, p_decision: "approve", p_admin_note: val });
            if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
            toast(data.message, "success");
            await loadAllData();
          }
        });
        return;
      }

      const tRej = e.target.closest("[data-topup-reject]");
      if (tRej) {
        const req = state.adminTopups.find((t) => t.id === tRej.dataset.topupReject);
        if (!req) return;
        askConfirm({
          title: "Tolak Tiket Top-Up?",
          message: `Tolak tiket ${req.user_email || "member"} (${fmtIDR(req.amount_idr)}).`,
          inputLabel: "Alasan Penolakan", inputPlaceholder: "Catatan transfer tidak cocok / dana belum masuk",
          okText: "Tolak Tiket", danger: true,
          onConfirm: async (val) => {
            const { data, error } = await sb.rpc("admin_process_topup", { p_request_id: req.id, p_decision: "reject", p_admin_note: val });
            if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
            toast(data.message, "success");
            await loadAllData();
          }
        });
        return;
      }

      const uCred = e.target.closest("[data-u-credit]");
      if (uCred) {
        const u = state.users.find((x) => x.id === uCred.dataset.uCredit);
        if (!u) return;
        state.creditTargetId = u.id;
        $("credit-target-label").textContent = `${u.email} (Saldo saat ini: ${u.credits})`;
        $("credit-note").value = "";
        openModal("modal-credit");
        return;
      }

      const uKeys = e.target.closest("[data-u-keys]");
      if (uKeys) {
        switchView("view-keys");
        $("keys-search").value = uKeys.dataset.uKeys;
        renderKeysTable();
        return;
      }

      const uRole = e.target.closest("[data-u-role]");
      if (uRole) {
        const u = state.users.find((x) => x.id === uRole.dataset.uRole);
        if (!u) return;
        const nextRole = u.role === "admin" ? "member" : "admin";
        askConfirm({
          title: "Ubah Role Akun?",
          message: `Ubah ${u.email} menjadi ${nextRole.toUpperCase()}?`,
          okText: "Ubah Role",
          onConfirm: async () => {
            const { data, error } = await sb.rpc("admin_update_user", { p_user_id: u.id, p_role: nextRole, p_is_banned: !!u.is_banned, p_note: "" });
            if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
            toast(data.message, "success");
            await loadAllData();
          }
        });
        return;
      }

      const uBan = e.target.closest("[data-u-ban]");
      if (uBan) {
        const u = state.users.find((x) => x.id === uBan.dataset.uBan);
        if (!u) return;
        const doBan = !u.is_banned;
        askConfirm({
          title: doBan ? "Suspend / Ban Akun?" : "Pulihkan Akun?",
          message: `${u.email} akan ${doBan ? "diblokir dari login console" : "dapat login kembali"}.`,
          inputLabel: doBan ? "Alasan Ban" : null, inputPlaceholder: "Abuse / spam",
          okText: doBan ? "Ban Akun" : "Unban", danger: doBan,
          onConfirm: async (val) => {
            const { data, error } = await sb.rpc("admin_update_user", { p_user_id: u.id, p_role: u.role, p_is_banned: doBan, p_note: val });
            if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
            toast(data.message, "success");
            await loadAllData();
          }
        });
        return;
      }

      const unban = e.target.closest("[data-unban-hwid]");
      if (unban) {
        const { data, error } = await sb.rpc("admin_toggle_hwid_ban", { p_action: "unban", p_hwid: unban.dataset.unbanHwid });
        if (error || !data?.success) return toast(error?.message || data?.message || "Gagal.", "error");
        toast(data.message, "success");
        await loadAllData();
      }
    });

    window.addEventListener("resize", () => {
      if (state.view === "view-overview") { drawStatusChart(); drawActivityChart(); }
    });
  }

  async function init() {
    bindEvents();
    if (!initSupabase()) return;
    await loadPublicSettings();
    const { data: { session } } = await sb.auth.getSession();
    await bootSession(session);
    sb.auth.onAuthStateChange((_ev, s) => {
      if (s?.user?.id !== state.session?.user?.id || !s) bootSession(s);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
