(() => {
  'use strict';

  const cfg = window.RYUGA_CONFIG || {};
  const SUPABASE_URL = String(cfg.SUPABASE_URL || '').trim();
  const SUPABASE_ANON_KEY = String(cfg.SUPABASE_ANON_KEY || '').trim();
  const MIN_CREDIT_PURCHASE = 2;

  const CREDIT_PACKAGES = [
    { qty: 2,  note: '1x Key 3 hari',               tag: 'Minimal' },
    { qty: 5,  note: '1x Key 7 hari',               tag: '' },
    { qty: 7,  note: '1x 7 hari + 1x 3 hari',       tag: 'Hemat' },
    { qty: 15, note: '1x Key 30 hari',              tag: 'Populer' },
    { qty: 30, note: '2x Key 30 hari',              tag: 'Reseller' },
    { qty: 50, note: 'Stok grosir (3x 30d + 5 kr)', tag: 'Terbaik' }
  ];

  const VIEW_META = {
    dashboard:     { title: 'Dashboard',      subtitle: 'Ringkasan saldo kredit dan aktivitas lisensi' },
    generate:      { title: 'Generate Key',   subtitle: 'Buat license key baru untuk aplikasi aktif' },
    licenses:      { title: 'Lisensi',        subtitle: 'Kelola, perpanjang, reset perangkat, dan cabut key' },
    topup:         { title: 'Top-Up Kredit',  subtitle: 'Isi ulang saldo kredit melalui pembayaran QRIS' },
    apps:          { title: 'Aplikasi & API', subtitle: 'Registrasi aplikasi, simulator verifikasi, dan snippet API' },
    'topups-admin':{ title: 'Antrean Top-Up', subtitle: 'Verifikasi permintaan pembelian kredit member' },
    users:         { title: 'Pengguna',       subtitle: 'Kelola saldo, role, dan status akun member' },
    blacklist:     { title: 'Blacklist HWID', subtitle: 'Daftar perangkat yang diblokir dari verifikasi' },
    settings:      { title: 'Pengaturan',     subtitle: 'QRIS, pengumuman global, tarif key, dan mode maintenance' },
    logs:          { title: 'Audit Log',      subtitle: 'Riwayat aktivitas penting pada sistem' }
  };

  const state = {
    sb: null,
    session: null,
    loadedUserId: null,
    profile: null,
    settings: {
      qris_url: '',
      qris_merchant: 'RyugaXMods',
      announcement: '',
      maintenance_mode: false,
      allow_registration: true,
      pricing: { 1: 1, 3: 2, 7: 5, 30: 15 }
    },
    apps: [],
    licenses: [],
    myTopups: [],
    adminTopups: [],
    users: [],
    blacklist: [],
    logs: [],
    selectedLicenseIds: new Set(),
    activeLang: 'proxy',
    selectedApiAppId: '',
    lastCreatedAppId: '',
    slugTouched: false
  };

  const $ = (id) => document.getElementById(id);

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatRupiah(num) {
    return 'Rp' + Number(num || 0).toLocaleString('id-ID');
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function slugify(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function normalizePrefix(str) {
    return String(str || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 12);
  }

  function calcCreditPriceIDR(qty) {
    const n = Math.floor(Number(qty));
    if (!Number.isFinite(n) || n < MIN_CREDIT_PURCHASE) return null;
    if (n <= 14) return 1000 + (n * 2000);
    if (n <= 29) return 30000 + ((n - 15) * 1700);
    if (n <= 49) return 55000 + ((n - 30) * 1500);
    return n * 1700;
  }

  function getCreditCost(days) {
    const p = state.settings.pricing || {};
    const val = Number(p[String(days)] ?? p[days]);
    if (Number.isFinite(val) && val > 0) return val;
    const defaults = { 1: 1, 3: 2, 7: 5, 30: 15 };
    return defaults[days] || Math.max(1, Math.ceil((days * 15) / 30));
  }

  function isAdmin() {
    return state.profile?.role === 'admin' && !state.profile?.is_banned;
  }

  function getIdentity() {
    return state.profile?.username || state.profile?.email || 'member';
  }

  function toast(msg, type = 'ok') {
    const stack = $('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function setInlineMsg(el, msg, type = '') {
    if (!el) return;
    el.className = `inline-msg ${type}`;
    el.textContent = msg;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function copyText(text, label = 'Berhasil disalin.') {
    try {
      await navigator.clipboard.writeText(text);
      toast(label, 'ok');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(label, 'ok');
    }
  }

  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
  }

  function openPromptModal({ title, label, placeholder = '', defaultValue = '' }) {
    return new Promise((resolve) => {
      $('promptTitle').textContent = title;
      $('promptLabel').textContent = label;
      const input = $('promptInput');
      input.value = defaultValue;
      input.placeholder = placeholder;
      openModal('promptOverlay');
      setTimeout(() => input.focus(), 50);

      const done = (val) => {
        closeModal('promptOverlay');
        $('promptConfirmBtn').onclick = null;
        $('promptCancelBtn').onclick = null;
        resolve(val);
      };

      $('promptConfirmBtn').onclick = () => done(input.value.trim());
      $('promptCancelBtn').onclick = () => done(null);
    });
  }

  function openConfirmModal({ title = 'Konfirmasi', message, confirmText = 'Hapus' }) {
    return new Promise((resolve) => {
      $('confirmTitle').textContent = title;
      $('confirmMessage').textContent = message;
      $('confirmOkBtn').textContent = confirmText;
      openModal('confirmOverlay');

      const done = (ok) => {
        closeModal('confirmOverlay');
        $('confirmOkBtn').onclick = null;
        $('confirmCancelBtn').onclick = null;
        resolve(ok);
      };

      $('confirmOkBtn').onclick = () => done(true);
      $('confirmCancelBtn').onclick = () => done(false);
    });
  }

  // ===== SUPABASE INIT =====
  function initSupabase() {
    const missingCfg = !SUPABASE_URL || !SUPABASE_ANON_KEY ||
      SUPABASE_URL.includes('YOUR_SUPABASE_URL') ||
      SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY');

    if (missingCfg) {
      $('configWarning').hidden = false;
      $('topbarStatus').className = 'status-pill err';
      $('topbarStatus').textContent = 'Belum dikonfigurasi';
      return null;
    }

    if (!window.supabase?.createClient) {
      $('configWarning').hidden = false;
      $('configWarning').textContent = 'SDK Supabase gagal dimuat. Periksa koneksi internet lalu muat ulang.';
      return null;
    }

    return window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }

  // ===== SETTINGS & PROFILE =====
  async function loadSettings() {
    try {
      const { data, error } = await state.sb
        .from('app_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        state.settings = {
          qris_url: data.qris_url || '',
          qris_merchant: data.qris_merchant || 'RyugaXMods',
          announcement: data.announcement || '',
          maintenance_mode: Boolean(data.maintenance_mode),
          allow_registration: data.allow_registration !== false,
          pricing: data.pricing && typeof data.pricing === 'object'
            ? data.pricing
            : { 1: 1, 3: 2, 7: 5, 30: 15 }
        };
      }
      applySettingsUI();
    } catch (err) {
      console.warn('loadSettings error:', err);
    }
  }

  function applySettingsUI() {
    const s = state.settings;
    $('broadcastBanner').hidden = !s.announcement;
    $('broadcastText').textContent = s.announcement;
    $('maintenanceBanner').hidden = !s.maintenance_mode;

    $('qrisMerchant').textContent = s.qris_merchant || 'RyugaXMods';
    if (s.qris_url) {
      $('qrisImg').src = s.qris_url;
      $('qrisImg').hidden = false;
      $('qrisPlaceholder').hidden = true;
    } else {
      $('qrisImg').hidden = true;
      $('qrisPlaceholder').hidden = false;
    }

    if (isAdmin()) {
      $('setQrisMerchant').value = s.qris_merchant || '';
      $('setQrisUrl').value = s.qris_url || '';
      $('setAnnouncement').value = s.announcement || '';
      $('setMaintenance').checked = Boolean(s.maintenance_mode);
      $('setAllowReg').checked = s.allow_registration !== false;
      $('setPrice1').value = getCreditCost(1);
      $('setPrice3').value = getCreditCost(3);
      $('setPrice7').value = getCreditCost(7);
      $('setPrice30').value = getCreditCost(30);
    }

    renderDurationPacks();
    updateGeneratePreview();
  }

  async function ensureProfile() {
    const { data, error } = await state.sb.rpc('ensure_profile');
    if (error) {
      const { data: p, error: e2 } = await state.sb
        .from('profiles')
        .select('*')
        .eq('id', state.session.user.id)
        .single();
      if (e2) throw error;
      state.profile = p;
    } else {
      state.profile = data;
    }

    if (state.profile?.is_banned) {
      await state.sb.auth.signOut();
      throw new Error('Akun kamu diblokir oleh admin.');
    }

    $('sidebarUserLabel').textContent = getIdentity();
    $('sidebarCredits').textContent = isAdmin() ? `${state.profile.credits} (Gratis)` : String(state.profile.credits || 0);
    $('statCredits').textContent = String(state.profile.credits || 0);

    const roleBadge = $('sidebarRoleBadge');
    roleBadge.textContent = isAdmin() ? 'Admin' : 'Member';
    roleBadge.className = isAdmin() ? 'badge neutral' : 'badge';

    $('adminNavGroup').hidden = !isAdmin();
    $('btnExportCsv').hidden = !isAdmin();
    updateGeneratePreview();
    refreshTopupDisplay();
  }

  // ===== DATA LOADERS =====
  async function loadApps() {
    const tbody = $('appsListBody');
    try {
      const { data, error } = await state.sb
        .from('apps')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      state.apps = Array.isArray(data) ? data : [];

      if (!state.selectedApiAppId && state.apps.length > 0) {
        state.selectedApiAppId = state.apps[0].id;
      } else if (state.selectedApiAppId && !state.apps.some((a) => a.id === state.selectedApiAppId)) {
        state.selectedApiAppId = state.apps[0]?.id || '';
      }

      populateAppSelects();
      renderApps();
      renderApiSnippet();
      $('statApps').textContent = String(state.apps.filter((a) => a.is_active !== false).length);
    } catch (err) {
      console.error('loadApps error:', err);
      toast(`Gagal memuat aplikasi: ${err.message}`, 'err');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:var(--err);">Gagal memuat data public.apps: ${esc(err.message)}</td></tr>`;
      }
    }
  }

  async function loadLicenses() {
    try {
      const { data, error } = await state.sb
        .from('licenses')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      state.licenses = Array.isArray(data) ? data : [];
      state.selectedLicenseIds.clear();
      $('licCheckAll').checked = false;
      renderDashboard();
      renderLicenses();
      renderApps();
    } catch (err) {
      console.error('loadLicenses error:', err);
      toast(`Gagal memuat lisensi: ${err.message}`, 'err');
      $('licTableBody').innerHTML = `<tr><td colspan="8" style="color:var(--err);">${esc(err.message)}</td></tr>`;
    }
  }

  async function loadMyTopups() {
    try {
      const { data, error } = await state.sb
        .from('topup_requests')
        .select('*')
        .eq('user_id', state.session.user.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      state.myTopups = data || [];
      renderMyTopups();
    } catch (err) {
      toast(`Gagal memuat riwayat top-up: ${err.message}`, 'err');
    }
  }

  async function loadAdminTopups() {
    if (!isAdmin()) return;
    try {
      const filter = $('adminTopupFilter').value;
      let q = state.sb.from('topup_requests').select('*').order('created_at', { ascending: false });
      if (filter) q = q.eq('status', filter);
      const { data, error } = await q;
      if (error) throw error;
      state.adminTopups = data || [];
      renderAdminTopups();
    } catch (err) {
      toast(`Gagal memuat antrean top-up: ${err.message}`, 'err');
    }
  }

  async function loadUsers() {
    if (!isAdmin()) return;
    try {
      const { data, error } = await state.sb
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      state.users = data || [];
      renderUsers();
      if (state.adminTopups.length) renderAdminTopups();
    } catch (err) {
      toast(`Gagal memuat daftar pengguna: ${err.message}`, 'err');
    }
  }

  async function loadBlacklist() {
    if (!isAdmin()) return;
    try {
      const { data, error } = await state.sb
        .from('banned_hwids')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      state.blacklist = data || [];
      renderBlacklist();
    } catch (err) {
      toast(`Gagal memuat blacklist: ${err.message}`, 'err');
    }
  }

  async function loadLogs() {
    if (!isAdmin()) return;
    try {
      const { data, error } = await state.sb
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      state.logs = data || [];
      renderLogs();
    } catch (err) {
      toast(`Gagal memuat audit log: ${err.message}`, 'err');
    }
  }

  async function loadAllData() {
    await loadSettings();
    await loadApps();
    await loadLicenses();
    await loadMyTopups();
    if (isAdmin()) {
      await Promise.all([loadUsers(), loadAdminTopups(), loadBlacklist(), loadLogs()]);
    }
  }

  // ===== RENDERERS =====
  function getAppById(id) {
    return state.apps.find((a) => a.id === id) || null;
  }

  function effectiveStatus(lic) {
    if (lic.status === 'revoked') return 'revoked';
    if (lic.expires_at && new Date(lic.expires_at).getTime() <= Date.now()) return 'expired';
    return lic.status || 'active';
  }

  function statusBadge(st) {
    const map = {
      active:   { cls: 'ok',      label: 'Aktif' },
      approved: { cls: 'ok',      label: 'Disetujui' },
      pending:  { cls: 'pending', label: 'Menunggu' },
      revoked:  { cls: 'err',     label: 'Dicabut' },
      rejected: { cls: 'err',     label: 'Ditolak' },
      expired:  { cls: 'err',     label: 'Kedaluwarsa' }
    };
    const item = map[st] || { cls: '', label: st };
    return `<span class="badge ${item.cls}">${esc(item.label)}</span>`;
  }

  function populateAppSelects() {
    const genSel = $('genAppSelect');
    const prevGen = genSel.value;
    const genApps = isAdmin() ? state.apps : state.apps.filter((a) => a.is_active !== false);

    if (genApps.length === 0) {
      genSel.innerHTML = `<option value="">Belum ada aplikasi aktif</option>`;
    } else {
      genSel.innerHTML = genApps.map((a) => {
        const suffix = a.is_active === false ? ' (Nonaktif)' : '';
        return `<option value="${esc(a.id)}">${esc(a.name)} — ${esc(a.key_prefix || 'RYUGA')}${suffix}</option>`;
      }).join('');
      if (genApps.some((a) => a.id === prevGen)) genSel.value = prevGen;
    }

    const filterSel = $('licAppFilter');
    const prevFilter = filterSel.value;
    filterSel.innerHTML = `<option value="">Semua Aplikasi</option>` +
      state.apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
    filterSel.value = prevFilter;

    const apiOpts = state.apps.length
      ? state.apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.slug)})</option>`).join('')
      : `<option value="">Belum ada aplikasi</option>`;

    $('apiAppSelect').innerHTML = apiOpts;
    $('simAppSelect').innerHTML = apiOpts;
    if (state.selectedApiAppId && state.apps.some((a) => a.id === state.selectedApiAppId)) {
      $('apiAppSelect').value = state.selectedApiAppId;
      $('simAppSelect').value = state.selectedApiAppId;
    }
  }

  function renderDashboard() {
    const total = state.licenses.length;
    const active = state.licenses.filter((l) => effectiveStatus(l) === 'active').length;
    $('statTotalKeys').textContent = String(total);
    $('statActiveKeys').textContent = String(active);
    $('statApps').textContent = String(state.apps.filter((a) => a.is_active !== false).length);

    const recent = state.licenses.slice(0, 6);
    const body = $('dashRecentBody');
    if (recent.length === 0) {
      body.innerHTML = `<tr><td colspan="5" class="muted">Belum ada lisensi. Mulai buat key melalui menu Generate Key.</td></tr>`;
      return;
    }
    body.innerHTML = recent.map((l) => {
      const app = getAppById(l.app_id);
      return `
        <tr>
          <td class="mono">${esc(l.license_key)}</td>
          <td>${esc(app?.name || '-')}</td>
          <td>${esc(l.duration_days)} hari</td>
          <td>${statusBadge(effectiveStatus(l))}</td>
          <td class="muted">${esc(formatDate(l.expires_at))}</td>
        </tr>
      `;
    }).join('');
  }

  function renderDurationPacks() {
    const grid = $('genDurationGrid');
    const selected = Number($('genDurationSelect').value || 3);
    const days = [1, 3, 7, 30];
    grid.innerHTML = days.map((d) => {
      const cost = getCreditCost(d);
      return `
        <button type="button" class="option-card ${d === selected ? 'active' : ''}" data-days="${d}">
          <div class="option-title">${d} Hari</div>
          <div class="option-price">${isAdmin() ? 'Gratis' : `${cost} kredit`}</div>
          <div class="option-meta">${isAdmin() ? 'Akses admin' : `Setara ~${formatRupiah(cost * 2500)}`}</div>
        </button>
      `;
    }).join('');

    $('extendDaysSelect').innerHTML = days.map((d) => {
      const cost = getCreditCost(d);
      return `<option value="${d}">${d} hari (${isAdmin() ? 'gratis' : `${cost} kredit`})</option>`;
    }).join('');
  }

  function updateGeneratePreview() {
    const days = Number($('genDurationSelect').value || 3);
    const cost = isAdmin() ? 0 : getCreditCost(days);
    const bal = Number(state.profile?.credits || 0);
    const after = bal - cost;

    $('genCostPreview').textContent = isAdmin() ? 'Gratis (Admin)' : `${cost} kredit`;
    $('genBalanceAfter').textContent = isAdmin() ? `${bal} kredit` : `${after} kredit`;

    const warn = $('genWarning');
    const btn = $('genSubmitBtn');
    const hasApp = Boolean($('genAppSelect').value);

    if (!hasApp) {
      setInlineMsg(warn, 'Tambahkan atau pilih aplikasi aktif terlebih dahulu.', 'err');
      btn.disabled = true;
    } else if (state.settings.maintenance_mode && !isAdmin()) {
      setInlineMsg(warn, 'Sistem sedang maintenance. Silakan coba lagi nanti.', 'err');
      btn.disabled = true;
    } else if (!isAdmin() && after < 0) {
      setInlineMsg(warn, 'Saldo kredit tidak cukup. Silakan top-up minimal 2 kredit.', 'err');
      btn.disabled = true;
    } else {
      setInlineMsg(warn, '', '');
      btn.disabled = false;
    }
  }

  function getFilteredLicenses() {
    const q = $('licSearch').value.trim().toLowerCase();
    const appId = $('licAppFilter').value;
    const stFilter = $('licStatusFilter').value;

    return state.licenses.filter((l) => {
      if (appId && l.app_id !== appId) return false;
      const st = effectiveStatus(l);
      if (stFilter && st !== stFilter) return false;
      if (q) {
        const hay = `${l.license_key} ${l.note || ''} ${l.hwid || ''} ${(l.hwids || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderLicenses() {
    const rows = getFilteredLicenses();
    $('licCountInfo').textContent = `${rows.length} lisensi`;
    const body = $('licTableBody');
    if (rows.length === 0) {
      body.innerHTML = `<tr><td colspan="8" class="muted">Tidak ada lisensi yang cocok dengan filter.</td></tr>`;
      updateBulkBar();
      return;
    }

    body.innerHTML = rows.map((l) => {
      const app = getAppById(l.app_id);
      const st = effectiveStatus(l);
      const checked = state.selectedLicenseIds.has(l.id) ? 'checked' : '';
      const hwidCount = Array.isArray(l.hwids) && l.hwids.length ? l.hwids.length : (l.hwid ? 1 : 0);
      return `
        <tr>
          <td class="col-check"><input type="checkbox" class="lic-row-check" data-id="${esc(l.id)}" ${checked} /></td>
          <td class="mono">${esc(l.license_key)}</td>
          <td>${esc(app?.name || '-')}</td>
          <td>${statusBadge(st)}</td>
          <td class="muted">${hwidCount}/${esc(l.max_devices || 1)}</td>
          <td class="muted">${esc(formatDate(l.expires_at))}</td>
          <td class="muted">${esc(l.note || '-')}</td>
          <td>
            <div class="row-actions">
              <button type="button" class="btn btn-xs" data-action="copy-key" data-key="${esc(l.license_key)}">Salin</button>
              <button type="button" class="btn btn-xs" data-action="extend-key" data-id="${esc(l.id)}" data-key="${esc(l.license_key)}">Perpanjang</button>
              <button type="button" class="btn btn-xs" data-action="reset-hwid" data-id="${esc(l.id)}">Reset HWID</button>
              <button type="button" class="btn btn-xs" data-action="revoke-key" data-id="${esc(l.id)}" data-status="${esc(st)}">${st === 'revoked' ? 'Aktifkan' : 'Cabut'}</button>
              ${isAdmin() ? `<button type="button" class="btn btn-xs btn-ghost-danger" data-action="delete-key" data-id="${esc(l.id)}">Hapus</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    updateBulkBar();
  }

  function updateBulkBar() {
    const count = state.selectedLicenseIds.size;
    $('bulkCount').textContent = String(count);
    $('bulkBar').hidden = count === 0;
  }

  function renderCreditPacks() {
    const grid = $('creditPackGrid');
    grid.innerHTML = CREDIT_PACKAGES.map((pkg) => {
      const price = calcCreditPriceIDR(pkg.qty);
      const unit = Math.round(price / pkg.qty);
      return `
        <button type="button" class="option-card" data-qty="${pkg.qty}">
          ${pkg.tag ? `<span class="option-tag">${esc(pkg.tag)}</span>` : ''}
          <div class="option-title">${pkg.qty} Kredit</div>
          <div class="option-price">${formatRupiah(price)}</div>
          <div class="option-meta">${formatRupiah(unit)}/kredit · ${esc(pkg.note)}</div>
        </button>
      `;
    }).join('');
    refreshTopupDisplay();
  }

  function refreshTopupDisplay() {
    const input = $('customCreditQty');
    if (!input) return;
    const qty = Math.floor(Number(input.value));
    const price = calcCreditPriceIDR(qty);

    $('creditPackGrid').querySelectorAll('.option-card').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.qty) === qty);
    });

    if (price === null) {
      setInlineMsg($('topupError'), `Minimal pembelian adalah ${MIN_CREDIT_PURCHASE} kredit.`, 'err');
      $('topupTotalDisplay').textContent = '-';
      $('btnSubmitTopup').disabled = true;
      return;
    }

    setInlineMsg($('topupError'), '', '');
    $('topupTotalDisplay').textContent = formatRupiah(price);
    $('qrisNotePreview').textContent = `beli credit (${getIdentity()}+${qty}) bang`;
    $('btnSubmitTopup').disabled = false;
  }

  function renderMyTopups() {
    const body = $('myTopupBody');
    if (!state.myTopups.length) {
      body.innerHTML = `<tr><td colspan="6" class="muted">Belum ada permintaan top-up.</td></tr>`;
      return;
    }
    body.innerHTML = state.myTopups.map((t) => `
      <tr>
        <td class="muted">${esc(formatDate(t.created_at))}</td>
        <td><strong>${esc(t.credits)}</strong></td>
        <td>${esc(formatRupiah(t.amount_idr))}</td>
        <td class="mono small">${esc(t.transfer_note || '-')}</td>
        <td>${statusBadge(t.status)}</td>
        <td class="muted">${esc(t.admin_note || '-')}</td>
      </tr>
    `).join('');
  }

  function renderApps() {
    const tbody = $('appsListBody');
    $('appsCountBadge').textContent = String(state.apps.length);
    if (!tbody) return;

    if (state.apps.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="muted">Belum ada aplikasi terdaftar. Tambahkan melalui form di atas.</td></tr>`;
      return;
    }

    tbody.innerHTML = state.apps.map((a) => {
      const count = state.licenses.filter((l) => l.app_id === a.id).length;
      const active = a.is_active !== false;
      const flash = a.id === state.lastCreatedAppId ? 'flash-ok' : '';
      return `
        <tr class="${flash}">
          <td><strong>${esc(a.name)}</strong></td>
          <td class="mono small">${esc(a.slug)}</td>
          <td class="mono small">${esc(a.key_prefix || 'RYUGA')}</td>
          <td class="muted">${esc(a.version || '1.0.0')}</td>
          <td>${count}</td>
          <td>${active ? '<span class="badge ok">Aktif</span>' : '<span class="badge err">Nonaktif</span>'}</td>
          <td>
            <div class="row-actions">
              <button type="button" class="btn btn-xs" data-app-act="api" data-id="${esc(a.id)}">Snippet</button>
              <button type="button" class="btn btn-xs" data-app-act="edit" data-id="${esc(a.id)}">Edit</button>
              <button type="button" class="btn btn-xs" data-app-act="toggle" data-id="${esc(a.id)}">${active ? 'Nonaktifkan' : 'Aktifkan'}</button>
              <button type="button" class="btn btn-xs btn-ghost-danger" data-app-act="delete" data-id="${esc(a.id)}">Hapus</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    if (state.lastCreatedAppId) {
      setTimeout(() => { state.lastCreatedAppId = ''; }, 1500);
    }
  }

  function renderApiSnippet() {
    const app = getAppById(state.selectedApiAppId) || state.apps[0];
    const slug = app?.slug || 'nama-slug-app';
    const prefix = app?.key_prefix || 'RYUGA';
    const origin = window.location.origin || 'https://panel-kamu.netlify.app';
    const proxyUrl = `${origin}${cfg.VERIFY_PROXY_PATH || '/api/verify'}`;
    const rpcUrl = `${SUPABASE_URL}/rest/v1/rpc/verify_app_license`;
    const sampleKey = `${prefix}-XXXX-XXXX-XXXX-XXXX`;

    const snippets = {
      proxy: `// Direkomendasikan untuk produksi (key Supabase tersimpan di Env Netlify)
const res = await fetch("${proxyUrl}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    app: "${slug}",
    key: "${sampleKey}",
    hwid: "device-id-user"
  })
});
const data = await res.json();
console.log(data);`,

      js: `const res = await fetch("${rpcUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "apikey": "${SUPABASE_ANON_KEY}",
    "Authorization": "Bearer ${SUPABASE_ANON_KEY}"
  },
  body: JSON.stringify({
    p_app_slug: "${slug}",
    p_license_key: "${sampleKey}",
    p_hwid: "device-id-user"
  })
});
console.log(await res.json());`,

      py: `import requests

r = requests.post(
    "${proxyUrl}",
    json={
        "app": "${slug}",
        "key": "${sampleKey}",
        "hwid": "device-id-user"
    },
    timeout=10
)
print(r.json())`,

      cs: `using System.Net.Http;
using System.Text;

var client = new HttpClient();
var json = "{\\"app\\":\\"${slug}\\",\\"key\\":\\"${sampleKey}\\",\\"hwid\\":\\"device-id-user\\"}";
var content = new StringContent(json, Encoding.UTF8, "application/json");
var resp = await client.PostAsync("${proxyUrl}", content);
Console.WriteLine(await resp.Content.ReadAsStringAsync());`,

      curl: `curl -X POST "${proxyUrl}" \\
  -H "Content-Type: application/json" \\
  -d '{"app":"${slug}","key":"${sampleKey}","hwid":"device-id-user"}'`
    };

    $('apiSnippetCode').textContent = snippets[state.activeLang] || snippets.proxy;
  }

  function renderAdminTopups() {
    const body = $('adminTopupBody');
    if (!state.adminTopups.length) {
      body.innerHTML = `<tr><td colspan="7" class="muted">Antrean kosong.</td></tr>`;
      return;
    }
    body.innerHTML = state.adminTopups.map((t) => {
      const u = state.users.find((x) => x.id === t.user_id);
      const label = u ? (u.username || u.email) : t.user_id.slice(0, 8);
      return `
        <tr>
          <td class="muted">${esc(formatDate(t.created_at))}</td>
          <td><strong>${esc(label)}</strong></td>
          <td>${esc(t.credits)}</td>
          <td>${esc(formatRupiah(t.amount_idr))}</td>
          <td class="mono small">${esc(t.transfer_note || '-')}</td>
          <td>${statusBadge(t.status)}</td>
          <td>
            ${t.status === 'pending' ? `
              <div class="row-actions">
                <button type="button" class="btn btn-xs btn-primary" data-topup-act="approve" data-id="${esc(t.id)}">Setujui</button>
                <button type="button" class="btn btn-xs btn-ghost-danger" data-topup-act="reject" data-id="${esc(t.id)}">Tolak</button>
              </div>
            ` : `<span class="muted">${esc(t.admin_note || 'Selesai')}</span>`}
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderUsers() {
    const q = $('userSearch').value.trim().toLowerCase();
    const list = state.users.filter((u) => {
      if (!q) return true;
      return `${u.username || ''} ${u.email || ''} ${u.full_name || ''}`.toLowerCase().includes(q);
    });
    const body = $('usersTableBody');
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="6" class="muted">Pengguna tidak ditemukan.</td></tr>`;
      return;
    }
    body.innerHTML = list.map((u) => `
      <tr>
        <td><strong>${esc(u.username || '-')}</strong></td>
        <td class="muted">${esc(u.email || '-')}</td>
        <td>${u.role === 'admin' ? '<span class="badge neutral">Admin</span>' : '<span class="badge">Member</span>'}</td>
        <td>${esc(u.credits || 0)}</td>
        <td>${u.is_banned ? '<span class="badge err">Diblokir</span>' : '<span class="badge ok">Aktif</span>'}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-xs" data-user-act="credit" data-id="${esc(u.id)}" data-label="${esc(u.username || u.email)}">Atur Kredit</button>
            <button type="button" class="btn btn-xs" data-user-act="role" data-id="${esc(u.id)}" data-role="${esc(u.role)}">${u.role === 'admin' ? 'Jadikan Member' : 'Jadikan Admin'}</button>
            <button type="button" class="btn btn-xs btn-ghost-danger" data-user-act="ban" data-id="${esc(u.id)}" data-banned="${u.is_banned ? '1' : '0'}">${u.is_banned ? 'Buka Blokir' : 'Blokir'}</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  function renderBlacklist() {
    const body = $('blacklistBody');
    if (!state.blacklist.length) {
      body.innerHTML = `<tr><td colspan="4" class="muted">Tidak ada HWID yang diblokir.</td></tr>`;
      return;
    }
    body.innerHTML = state.blacklist.map((b) => `
      <tr>
        <td class="mono small">${esc(b.hwid)}</td>
        <td class="muted">${esc(b.reason || '-')}</td>
        <td class="muted">${esc(formatDate(b.created_at))}</td>
        <td><button type="button" class="btn btn-xs btn-ghost-danger" data-bl-del="${esc(b.id)}">Hapus</button></td>
      </tr>
    `).join('');
  }

  function renderLogs() {
    const q = $('logSearch').value.trim().toLowerCase();
    const list = state.logs.filter((l) => {
      if (!q) return true;
      return `${l.actor_label || ''} ${l.action || ''} ${l.target || ''} ${JSON.stringify(l.details || {})}`.toLowerCase().includes(q);
    });
    const body = $('logsTableBody');
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="5" class="muted">Belum ada catatan aktivitas.</td></tr>`;
      return;
    }
    body.innerHTML = list.map((l) => `
      <tr>
        <td class="muted">${esc(formatDate(l.created_at))}</td>
        <td>${esc(l.actor_label || '-')}</td>
        <td><span class="badge">${esc(l.action || '-')}</span></td>
        <td class="mono small">${esc(l.target || '-')}</td>
        <td class="muted small mono">${esc(JSON.stringify(l.details || {}))}</td>
      </tr>
    `).join('');
  }

  // ===== MODAL GENERATE KEY (CLEAN SAAS) =====
  async function runGenerateFlow({ appId, appName, durationDays, maxDevices, note }) {
    const badge = $('genModalBadge');
    const bar = $('genModalProgressBar');
    const stageText = $('genModalStageText');
    const progWrap = $('genModalProgressWrap');
    const resultBox = $('genModalResultBox');
    const errorBox = $('genModalErrorBox');
    const copyBtn = $('genModalCopyBtn');
    const closeBtn = $('genModalCloseBtn');

    $('genModalTitle').textContent = 'Membuat Lisensi';
    badge.className = 'badge pending';
    badge.textContent = 'Memproses';
    progWrap.hidden = false;
    resultBox.hidden = true;
    errorBox.hidden = true;
    copyBtn.hidden = true;
    closeBtn.disabled = true;
    bar.style.width = '18%';
    stageText.textContent = `Memvalidasi aplikasi ${appName}...`;
    openModal('genModalOverlay');

    const rpcPromise = state.sb.rpc('generate_key', {
      p_app_id: appId,
      p_duration_days: durationDays,
      p_note: note,
      p_max_devices: maxDevices
    });

    await sleep(180);
    bar.style.width = '58%';
    stageText.textContent = 'Membuat license key unik dan menyimpan ke database...';

    const { data, error } = await rpcPromise;
    bar.style.width = '100%';

    if (error) {
      progWrap.hidden = true;
      errorBox.hidden = false;
      errorBox.textContent = error.message;
      $('genModalTitle').textContent = 'Gagal Membuat Lisensi';
      badge.className = 'badge err';
      badge.textContent = 'Gagal';
      closeBtn.disabled = false;
      toast(error.message, 'err');
      return;
    }

    await sleep(150);
    progWrap.hidden = true;
    resultBox.hidden = false;
    const finalKey = data?.license_key || '';
    $('genModalTitle').textContent = 'Lisensi Berhasil Dibuat';
    badge.className = 'badge ok';
    badge.textContent = 'Selesai';
    $('genModalKeyValue').textContent = finalKey;
    $('genModalMetaApp').textContent = data?.app_name || appName;
    $('genModalMetaExp').textContent = formatDate(data?.expires_at);
    $('genModalMetaBal').textContent = isAdmin() ? 'Gratis (Admin)' : `${data?.credits_remaining ?? '-'} kredit`;
    copyBtn.hidden = false;
    copyBtn.onclick = () => copyText(finalKey, 'License key berhasil disalin.');
    closeBtn.disabled = false;

    toast('License key baru berhasil dibuat.');
    await Promise.all([ensureProfile(), loadLicenses(), isAdmin() ? loadLogs() : Promise.resolve()]);
  }

  // ===== NAVIGATION =====
  function switchView(viewName) {
    if (!VIEW_META[viewName]) viewName = 'dashboard';
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));
    $(`view-${viewName}`)?.classList.add('active');
    $('topbarTitle').textContent = VIEW_META[viewName].title;
    $('topbarSubtitle').textContent = VIEW_META[viewName].subtitle;

    $('sidebar').classList.remove('open');
    $('sidebarBackdrop').classList.remove('open');

    if (viewName === 'apps') loadApps();
    if (viewName === 'licenses') loadLicenses();
    if (viewName === 'topup') loadMyTopups();
    if (viewName === 'topups-admin') loadAdminTopups();
    if (viewName === 'users') loadUsers();
    if (viewName === 'blacklist') loadBlacklist();
    if (viewName === 'logs') loadLogs();
  }

  function resetAppForm() {
    $('editAppId').value = '';
    $('appName').value = '';
    $('appSlug').value = '';
    $('appPrefix').value = '';
    $('appVersion').value = '1.0.0';
    $('appDesc').value = '';
    $('appActive').checked = true;
    $('appFormTitle').textContent = 'Tambah Aplikasi';
    $('btnSaveApp').textContent = 'Simpan Aplikasi';
    $('btnResetAppForm').hidden = true;
    state.slugTouched = false;
  }

  function exportCsv() {
    const rows = getFilteredLicenses();
    const header = ['license_key', 'app_name', 'status', 'duration_days', 'max_devices', 'expires_at', 'note'];
    const csv = [header.join(',')].concat(rows.map((l) => {
      const app = getAppById(l.app_id)?.name || '';
      return [l.license_key, app, effectiveStatus(l), l.duration_days, l.max_devices || 1, l.expires_at || '', l.note || '']
        .map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');
    })).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ryugaxmods-licenses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ===== EVENTS =====
  function bindEvents() {
    // Auth tabs
    $('tabLogin').onclick = () => {
      $('tabLogin').classList.add('active');
      $('tabRegister').classList.remove('active');
      $('tabLogin').setAttribute('aria-selected', 'true');
      $('tabRegister').setAttribute('aria-selected', 'false');
      $('loginForm').hidden = false;
      $('registerForm').hidden = true;
      setInlineMsg($('authMsg'), '', '');
    };
    $('tabRegister').onclick = () => {
      $('tabRegister').classList.add('active');
      $('tabLogin').classList.remove('active');
      $('tabRegister').setAttribute('aria-selected', 'true');
      $('tabLogin').setAttribute('aria-selected', 'false');
      $('registerForm').hidden = false;
      $('loginForm').hidden = true;
      setInlineMsg($('authMsg'), '', '');
    };

    $('loginForm').onsubmit = async (e) => {
      e.preventDefault();
      if (!state.sb) return;
      setInlineMsg($('authMsg'), 'Memverifikasi akun...', 'ok');
      const { error } = await state.sb.auth.signInWithPassword({
        email: $('loginEmail').value.trim(),
        password: $('loginPassword').value
      });
      if (error) setInlineMsg($('authMsg'), error.message, 'err');
    };

    $('registerForm').onsubmit = async (e) => {
      e.preventDefault();
      if (!state.sb) return;
      await loadSettings();
      if (!state.settings.allow_registration) {
        setInlineMsg($('authMsg'), 'Registrasi member baru sedang ditutup oleh admin.', 'err');
        return;
      }
      setInlineMsg($('authMsg'), 'Membuat akun...', 'ok');
      const { data, error } = await state.sb.auth.signUp({
        email: $('regEmail').value.trim(),
        password: $('regPassword').value,
        options: {
          data: {
            full_name: $('regName').value.trim(),
            username: $('regUsername').value.trim()
          }
        }
      });
      if (error) {
        setInlineMsg($('authMsg'), error.message, 'err');
        return;
      }
      if (!data.session) {
        setInlineMsg($('authMsg'), 'Akun dibuat. Cek email konfirmasi (atau matikan Confirm Email di Supabase Auth).', 'ok');
      } else {
        setInlineMsg($('authMsg'), 'Registrasi berhasil. Membuka panel...', 'ok');
      }
    };

    // Navigation & toggleable sidebar (desktop collapse + mobile drawer)
    $('navList').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-item');
      if (btn) switchView(btn.dataset.view);
    });
    $('btnMenuToggle').onclick = () => {
      if (window.matchMedia('(max-width: 960px)').matches) {
        $('sidebar').classList.toggle('open');
        $('sidebarBackdrop').classList.toggle('open');
      } else {
        $('appShell').classList.toggle('sidebar-collapsed');
      }
    };
    $('sidebarBackdrop').onclick = () => {
      $('sidebar').classList.remove('open');
      $('sidebarBackdrop').classList.remove('open');
    };
    $('btnLogout').onclick = async () => {
      await state.sb?.auth.signOut();
    };

    // Escape closes simple modals
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      closeModal('extendOverlay');
      closeModal('creditOverlay');
      if ($('promptOverlay').classList.contains('open')) $('promptCancelBtn').click();
      if ($('confirmOverlay').classList.contains('open')) $('confirmCancelBtn').click();
      if ($('genModalOverlay').classList.contains('open') && !$('genModalCloseBtn').disabled) {
        closeModal('genModalOverlay');
      }
    });

    $('genModalCloseBtn').onclick = () => closeModal('genModalOverlay');

    // Quick actions
    $('dashQuickGen').onclick = () => switchView('generate');
    $('dashQuickTopup').onclick = () => switchView('topup');

    // Generate Key
    $('genDurationGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.option-card');
      if (!card) return;
      $('genDurationSelect').value = card.dataset.days;
      renderDurationPacks();
      updateGeneratePreview();
    });
    $('genAppSelect').onchange = updateGeneratePreview;
    $('genForm').onsubmit = async (e) => {
      e.preventDefault();
      const app = getAppById($('genAppSelect').value);
      if (!app) {
        toast('Pilih aplikasi terlebih dahulu.', 'err');
        return;
      }
      await runGenerateFlow({
        appId: app.id,
        appName: app.name,
        durationDays: Number($('genDurationSelect').value),
        maxDevices: Math.max(1, Number($('genMaxDevices').value || 1)),
        note: $('genNote').value.trim()
      });
    };

    // Licenses
    $('licSearch').oninput = renderLicenses;
    $('licAppFilter').onchange = renderLicenses;
    $('licStatusFilter').onchange = renderLicenses;
    $('btnRefreshLicenses').onclick = loadLicenses;
    $('btnExportCsv').onclick = exportCsv;

    $('licCheckAll').onchange = (e) => {
      const rows = getFilteredLicenses();
      if (e.target.checked) rows.forEach((r) => state.selectedLicenseIds.add(r.id));
      else state.selectedLicenseIds.clear();
      renderLicenses();
    };

    $('licTableBody').addEventListener('change', (e) => {
      const cb = e.target.closest('.lic-row-check');
      if (!cb) return;
      if (cb.checked) state.selectedLicenseIds.add(cb.dataset.id);
      else state.selectedLicenseIds.delete(cb.dataset.id);
      updateBulkBar();
    });

    $('licTableBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id, key, status } = btn.dataset;

      if (action === 'copy-key') {
        await copyText(key, 'License key disalin.');
      } else if (action === 'extend-key') {
        $('extendLicId').value = id;
        $('extendLicKey').textContent = key;
        const days = Number($('extendDaysSelect').value || 1);
        $('extendCostInfo').textContent = isAdmin() ? 'Gratis untuk akun admin.' : `Biaya: ${getCreditCost(days)} kredit`;
        openModal('extendOverlay');
      } else if (action === 'reset-hwid') {
        const { error } = await state.sb.rpc('reset_device', { p_license_id: id });
        if (error) return toast(error.message, 'err');
        toast('HWID berhasil direset.');
        await Promise.all([loadLicenses(), isAdmin() ? loadLogs() : Promise.resolve()]);
      } else if (action === 'revoke-key') {
        let reason = '';
        if (status !== 'revoked') {
          const res = await openPromptModal({
            title: 'Cabut Lisensi',
            label: 'Alasan pencabutan (opsional)',
            placeholder: 'Contoh: refund atau pelanggaran'
          });
          if (res === null) return;
          reason = res;
        }
        const { error } = await state.sb.rpc('revoke_key', { p_license_id: id, p_reason: reason });
        if (error) return toast(error.message, 'err');
        toast(status === 'revoked' ? 'Lisensi diaktifkan kembali.' : 'Lisensi berhasil dicabut.');
        await Promise.all([loadLicenses(), isAdmin() ? loadLogs() : Promise.resolve()]);
      } else if (action === 'delete-key') {
        const ok = await openConfirmModal({
          title: 'Hapus Lisensi',
          message: 'Lisensi ini akan dihapus permanen dan tidak dapat dipulihkan.',
          confirmText: 'Hapus Permanen'
        });
        if (!ok) return;
        const { error } = await state.sb.rpc('delete_license', { p_license_id: id });
        if (error) return toast(error.message, 'err');
        toast('Lisensi dihapus.');
        await Promise.all([loadLicenses(), isAdmin() ? loadLogs() : Promise.resolve()]);
      }
    });

    $('btnBulkRevoke').onclick = async () => {
      const ids = Array.from(state.selectedLicenseIds);
      if (!ids.length) return;
      let failed = 0;
      for (const id of ids) {
        const { error } = await state.sb.rpc('revoke_key', { p_license_id: id, p_reason: 'Aksi massal' });
        if (error) failed++;
      }
      toast(failed ? `${ids.length - failed} berhasil, ${failed} gagal.` : `${ids.length} lisensi berhasil diperbarui.`, failed ? 'warn' : 'ok');
      await loadLicenses();
    };

    $('btnBulkDelete').onclick = async () => {
      if (!isAdmin()) return;
      const ids = Array.from(state.selectedLicenseIds);
      if (!ids.length) return;
      const ok = await openConfirmModal({
        title: 'Hapus Massal',
        message: `Hapus permanen ${ids.length} lisensi yang dipilih?`,
        confirmText: `Hapus ${ids.length} Lisensi`
      });
      if (!ok) return;
      let failed = 0;
      for (const id of ids) {
        const { error } = await state.sb.rpc('delete_license', { p_license_id: id });
        if (error) failed++;
      }
      toast(failed ? `${ids.length - failed} terhapus, ${failed} gagal.` : `${ids.length} lisensi dihapus.`, failed ? 'warn' : 'ok');
      await loadLicenses();
    };

    // Extend Modal
    $('btnCloseExtend').onclick = () => closeModal('extendOverlay');
    $('extendDaysSelect').onchange = () => {
      const d = Number($('extendDaysSelect').value || 1);
      $('extendCostInfo').textContent = isAdmin() ? 'Gratis untuk akun admin.' : `Biaya: ${getCreditCost(d)} kredit`;
    };
    $('extendForm').onsubmit = async (e) => {
      e.preventDefault();
      const id = $('extendLicId').value;
      const extraDays = Number($('extendDaysSelect').value);
      const { error } = await state.sb.rpc('extend_key', { p_license_id: id, p_extra_days: extraDays });
      if (error) return toast(error.message, 'err');
      closeModal('extendOverlay');
      toast(`Lisensi diperpanjang +${extraDays} hari.`);
      await Promise.all([ensureProfile(), loadLicenses(), isAdmin() ? loadLogs() : Promise.resolve()]);
    };

    // Top-Up
    $('creditPackGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.option-card');
      if (!card) return;
      $('customCreditQty').value = card.dataset.qty;
      refreshTopupDisplay();
    });
    $('customCreditQty').oninput = refreshTopupDisplay;
    $('btnCopyQrisNote').onclick = () => copyText($('qrisNotePreview').textContent, 'Catatan transfer disalin.');
    $('btnRefreshMyTopup').onclick = loadMyTopups;
    $('btnSubmitTopup').onclick = async () => {
      const qty = Math.floor(Number($('customCreditQty').value));
      const price = calcCreditPriceIDR(qty);
      if (price === null) {
        refreshTopupDisplay();
        return;
      }
      const note = `beli credit (${getIdentity()}+${qty}) bang`;
      $('btnSubmitTopup').disabled = true;
      const { error } = await state.sb.rpc('submit_topup', { p_credits: qty, p_transfer_note: note });
      $('btnSubmitTopup').disabled = false;
      if (error) {
        setInlineMsg($('topupError'), error.message, 'err');
        return toast(error.message, 'err');
      }
      toast(`Permintaan ${qty} kredit (${formatRupiah(price)}) terkirim.`);
      await loadMyTopups();
    };

    // ADMIN: APLIKASI & API (FIX UTAMA)
    $('appName').oninput = () => {
      if (!state.slugTouched && !$('editAppId').value) {
        $('appSlug').value = slugify($('appName').value);
      }
    };
    $('appSlug').oninput = () => { state.slugTouched = true; };
    $('appPrefix').oninput = () => { $('appPrefix').value = normalizePrefix($('appPrefix').value); };
    $('btnResetAppForm').onclick = () => {
      resetAppForm();
      setInlineMsg($('appFormMsg'), '', '');
    };
    $('btnRefreshApps').onclick = loadApps;

    $('appForm').onsubmit = async (e) => {
      e.preventDefault();
      const editId = $('editAppId').value;
      const name = $('appName').value.trim();
      const slug = slugify($('appSlug').value.trim() || name);
      const prefix = normalizePrefix($('appPrefix').value.trim() || 'RYUGA') || 'RYUGA';
      const version = $('appVersion').value.trim() || '1.0.0';
      const description = $('appDesc').value.trim();
      const isActive = $('appActive').checked;

      if (!name || !slug) {
        setInlineMsg($('appFormMsg'), 'Nama dan slug aplikasi wajib diisi.', 'err');
        return;
      }

      $('btnSaveApp').disabled = true;
      setInlineMsg($('appFormMsg'), 'Menyimpan aplikasi...', '');

      try {
        const { data, error } = editId
          ? await state.sb.rpc('update_app', {
              p_app_id: editId,
              p_name: name,
              p_slug: slug,
              p_key_prefix: prefix,
              p_version: version,
              p_description: description,
              p_is_active: isActive
            })
          : await state.sb.rpc('create_app', {
              p_name: name,
              p_slug: slug,
              p_key_prefix: prefix,
              p_version: version,
              p_description: description,
              p_is_active: isActive
            });

        if (error) throw error;

        if (data && data.id) {
          const idx = state.apps.findIndex((a) => a.id === data.id);
          if (idx >= 0) state.apps[idx] = data;
          else state.apps.unshift(data);
          state.selectedApiAppId = data.id;
          state.lastCreatedAppId = editId ? '' : data.id;
          populateAppSelects();
          renderApps();
          renderApiSnippet();
        }

        const msg = editId ? `Aplikasi "${name}" berhasil diperbarui.` : `Aplikasi "${name}" berhasil ditambahkan.`;
        setInlineMsg($('appFormMsg'), msg, 'ok');
        toast(msg, 'ok');
        resetAppForm();

        await loadApps();
        if (isAdmin()) loadLogs();
      } catch (err) {
        console.error('saveApp error:', err);
        setInlineMsg($('appFormMsg'), err.message, 'err');
        toast(err.message, 'err');
      } finally {
        $('btnSaveApp').disabled = false;
      }
    };

    $('appsListBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-app-act]');
      if (!btn) return;
      const act = btn.dataset.appAct;
      const app = getAppById(btn.dataset.id);
      if (!app) return;

      if (act === 'api') {
        state.selectedApiAppId = app.id;
        $('apiAppSelect').value = app.id;
        $('simAppSelect').value = app.id;
        renderApiSnippet();
        toast(`Snippet API diarahkan ke "${app.slug}".`);
      } else if (act === 'edit') {
        $('editAppId').value = app.id;
        $('appName').value = app.name || '';
        $('appSlug').value = app.slug || '';
        $('appPrefix').value = app.key_prefix || 'RYUGA';
        $('appVersion').value = app.version || '1.0.0';
        $('appDesc').value = app.description || '';
        $('appActive').checked = app.is_active !== false;
        $('appFormTitle').textContent = `Edit Aplikasi`;
        $('btnSaveApp').textContent = 'Simpan Perubahan';
        $('btnResetAppForm').hidden = false;
        state.slugTouched = true;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (act === 'toggle') {
        const nextActive = app.is_active === false;
        const { error } = await state.sb.rpc('update_app', {
          p_app_id: app.id,
          p_name: app.name,
          p_slug: app.slug,
          p_key_prefix: app.key_prefix || 'RYUGA',
          p_version: app.version || '1.0.0',
          p_description: app.description || '',
          p_is_active: nextActive
        });
        if (error) return toast(error.message, 'err');
        toast(`"${app.name}" sekarang ${nextActive ? 'aktif' : 'nonaktif'}.`);
        await loadApps();
      } else if (act === 'delete') {
        const ok = await openConfirmModal({
          title: 'Hapus Aplikasi',
          message: `Hapus "${app.name}"? Lisensi lama tidak ikut terhapus.`,
          confirmText: 'Hapus Aplikasi'
        });
        if (!ok) return;
        const { error } = await state.sb.rpc('delete_app', { p_app_id: app.id });
        if (error) return toast(error.message, 'err');
        if ($('editAppId').value === app.id) resetAppForm();
        toast(`Aplikasi "${app.name}" dihapus.`);
        await loadApps();
      }
    });

    $('apiAppSelect').onchange = () => {
      state.selectedApiAppId = $('apiAppSelect').value;
      $('simAppSelect').value = state.selectedApiAppId;
      renderApiSnippet();
    };
    $('apiLangTabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      $('apiLangTabs').querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeLang = btn.dataset.lang;
      renderApiSnippet();
    });
    $('btnCopySnippet').onclick = () => copyText($('apiSnippetCode').textContent, 'Snippet API disalin.');

    $('simForm').onsubmit = async (e) => {
      e.preventDefault();
      const app = getAppById($('simAppSelect').value);
      const key = $('simKey').value.trim();
      const hwid = $('simHwid').value.trim() || null;
      if (!app) {
        $('simOutput').textContent = JSON.stringify({ valid: false, message: 'Pilih aplikasi terlebih dahulu.' }, null, 2);
        return;
      }
      $('simOutput').textContent = '// Menjalankan verify_app_license...';
      const { data, error } = await state.sb.rpc('verify_app_license', {
        p_app_slug: app.slug,
        p_license_key: key,
        p_hwid: hwid
      });
      $('simOutput').textContent = JSON.stringify(error ? { error: error.message } : data, null, 2);
    };

    // ADMIN: TOP-UPS
    $('adminTopupFilter').onchange = loadAdminTopups;
    $('btnRefreshAdminTopup').onclick = loadAdminTopups;
    $('adminTopupBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-topup-act]');
      if (!btn) return;
      const { topupAct, id } = btn.dataset;
      if (topupAct === 'approve') {
        const { error } = await state.sb.rpc('approve_topup', { p_request_id: id, p_admin_note: 'Disetujui' });
        if (error) return toast(error.message, 'err');
        toast('Top-up disetujui, kredit member bertambah.');
      } else {
        const reason = await openPromptModal({
          title: 'Tolak Top-Up',
          label: 'Alasan penolakan',
          placeholder: 'Contoh: pembayaran belum diterima'
        });
        if (reason === null) return;
        const { error } = await state.sb.rpc('reject_topup', { p_request_id: id, p_admin_note: reason });
        if (error) return toast(error.message, 'err');
        toast('Permintaan top-up ditolak.');
      }
      await Promise.all([loadAdminTopups(), loadUsers(), ensureProfile(), loadLogs()]);
    });

    // ADMIN: USERS
    $('userSearch').oninput = renderUsers;
    $('btnRefreshUsers').onclick = loadUsers;
    $('usersTableBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-user-act]');
      if (!btn) return;
      const { userAct, id, label, role, banned } = btn.dataset;
      if (userAct === 'credit') {
        $('creditUserId').value = id;
        $('creditUserLabel').textContent = `Pengguna: ${label}`;
        $('creditDelta').value = 10;
        $('creditReason').value = '';
        openModal('creditOverlay');
      } else if (userAct === 'role') {
        const nextRole = role === 'admin' ? 'member' : 'admin';
        const { error } = await state.sb.rpc('admin_update_user', { p_user_id: id, p_role: nextRole });
        if (error) return toast(error.message, 'err');
        toast(`Role pengguna diubah menjadi ${nextRole}.`);
        await loadUsers();
      } else if (userAct === 'ban') {
        const nextBan = banned !== '1';
        const { error } = await state.sb.rpc('admin_update_user', { p_user_id: id, p_is_banned: nextBan });
        if (error) return toast(error.message, 'err');
        toast(nextBan ? 'Pengguna diblokir.' : 'Blokir pengguna dicabut.');
        await loadUsers();
      }
    });

    $('btnCloseCredit').onclick = () => closeModal('creditOverlay');
    $('creditForm').onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await state.sb.rpc('admin_adjust_credits', {
        p_user_id: $('creditUserId').value,
        p_delta: Number($('creditDelta').value),
        p_reason: $('creditReason').value.trim()
      });
      if (error) return toast(error.message, 'err');
      closeModal('creditOverlay');
      toast('Kredit pengguna diperbarui.');
      await Promise.all([loadUsers(), ensureProfile(), loadLogs()]);
    };

    // ADMIN: BLACKLIST
    $('btnRefreshBlacklist').onclick = loadBlacklist;
    $('blacklistForm').onsubmit = async (e) => {
      e.preventDefault();
      const hwid = $('blHwid').value.trim();
      const reason = $('blReason').value.trim();
      const { error } = await state.sb.from('banned_hwids').insert({
        hwid, reason, created_by: state.session.user.id
      });
      if (error) return toast(error.message, 'err');
      $('blHwid').value = '';
      $('blReason').value = '';
      toast('HWID ditambahkan ke blacklist.');
      await loadBlacklist();
    };
    $('blacklistBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-bl-del]');
      if (!btn) return;
      const { error } = await state.sb.from('banned_hwids').delete().eq('id', btn.dataset.blDel);
      if (error) return toast(error.message, 'err');
      toast('HWID dihapus dari blacklist.');
      await loadBlacklist();
    });

    // ADMIN: SETTINGS
    $('settingsForm').onsubmit = async (e) => {
      e.preventDefault();
      const payload = {
        id: 1,
        qris_merchant: $('setQrisMerchant').value.trim() || 'RyugaXMods',
        qris_url: $('setQrisUrl').value.trim(),
        announcement: $('setAnnouncement').value.trim(),
        maintenance_mode: $('setMaintenance').checked,
        allow_registration: $('setAllowReg').checked,
        pricing: {
          1: Math.max(1, Number($('setPrice1').value || 1)),
          3: Math.max(1, Number($('setPrice3').value || 2)),
          7: Math.max(1, Number($('setPrice7').value || 5)),
          30: Math.max(1, Number($('setPrice30').value || 15))
        },
        updated_at: new Date().toISOString()
      };
      const { error } = await state.sb.from('app_settings').upsert(payload);
      if (error) {
        setInlineMsg($('settingsMsg'), error.message, 'err');
        return toast(error.message, 'err');
      }
      state.settings = payload;
      applySettingsUI();
      setInlineMsg($('settingsMsg'), 'Pengaturan global berhasil disimpan.', 'ok');
      toast('Pengaturan disimpan.');
    };

    // ADMIN: LOGS
    $('logSearch').oninput = renderLogs;
    $('btnRefreshLogs').onclick = loadLogs;
  }

  // ===== BOOT =====
  function startClock() {
    const tick = () => {
      const el = $('dashClock');
      if (el) {
        el.textContent = new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        }) + ' WIB';
      }
    };
    tick();
    setInterval(tick, 1000);
  }

  async function handleSession(session, eventName = '') {
    state.session = session;
    if (!session) {
      state.loadedUserId = null;
      state.profile = null;
      $('appShell').hidden = true;
      $('authView').hidden = false;
      $('topbarStatus').className = 'status-pill';
      $('topbarStatus').textContent = 'Offline';
      return;
    }

    // Hindari fetch ganda dari event TOKEN_REFRESHED / INITIAL_SESSION untuk user yang sama
    if (eventName === 'TOKEN_REFRESHED' && state.loadedUserId === session.user.id) return;
    if (eventName === 'INITIAL_SESSION' && state.loadedUserId === session.user.id) return;

    state.loadedUserId = session.user.id;
    $('authView').hidden = true;
    $('appShell').hidden = false;
    $('topbarStatus').className = 'status-pill ok';
    $('topbarStatus').textContent = 'Terhubung';

    try {
      await ensureProfile();
      await loadAllData();
    } catch (err) {
      state.loadedUserId = null;
      toast(err.message || 'Gagal memuat sesi.', 'err');
    }
  }

  async function boot() {
    bindEvents();
    renderCreditPacks();
    renderDurationPacks();
    startClock();

    state.sb = initSupabase();
    if (!state.sb) return;

    const { data } = await state.sb.auth.getSession();
    await handleSession(data?.session || null, 'BOOT');

    state.sb.auth.onAuthStateChange(async (event, session) => {
      await handleSession(session || null, event);
    });
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
