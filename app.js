// === KONFIGURASI SUPABASE ===
const SUPABASE_URL = 'https://kelrbyovlfpjfttvprah.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Xa95zqT7d6ZleMHC1W9qxA_XsiybHmV';

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const CREDIT_COST = { 1: 1, 3: 2, 7: 5, 30: 15 };

// === STATE ===
let authMode = 'login';
let currentProfile = null;
let selectedDays = 1;
let allLicenses = [];
let allMembers = [];
let allLogs = [];
let lastGeneratedKey = '';
let extendTargetId = null;

// === ELEMENTS ===
const authSection = document.getElementById('authSection');
const appSection = document.getElementById('appSection');
const authForm = document.getElementById('authForm');
const authEmail = document.getElementById('authEmail');
const authPassword = document.getElementById('authPassword');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authMsg = document.getElementById('authMsg');

const userEmailText = document.getElementById('userEmailText');
const roleBadge = document.getElementById('roleBadge');
const creditPill = document.getElementById('creditPill');
const logoutBtn = document.getElementById('logoutBtn');
const membersNavBtn = document.getElementById('membersNavBtn');
const logsNavBtn = document.getElementById('logsNavBtn');
const navBtns = document.querySelectorAll('.nav-btn');

const costHint = document.getElementById('costHint');
const durButtons = document.querySelectorAll('.dur-btn');
const noteInput = document.getElementById('noteInput');
const bulkCountInput = document.getElementById('bulkCountInput');
const generateBtn = document.getElementById('generateBtn');
const resultBox = document.getElementById('resultBox');
const generatedKeyEl = document.getElementById('generatedKey');
const copyResultBtn = document.getElementById('copyResultBtn');
const resultMeta = document.getElementById('resultMeta');

const listTitle = document.getElementById('listTitle');
const searchInput = document.getElementById('searchInput');
const exportCsvBtn = document.getElementById('exportCsvBtn');
const refreshBtn = document.getElementById('refreshBtn');
const tableBody = document.getElementById('licenseTableBody');
const statTotal = document.getElementById('statTotal');
const statActive = document.getElementById('statActive');
const statRevoked = document.getElementById('statRevoked');
const statExpired = document.getElementById('statExpired');

const memberSearchInput = document.getElementById('memberSearchInput');
const refreshMembersBtn = document.getElementById('refreshMembersBtn');
const memberTableBody = document.getElementById('memberTableBody');
const refreshLogsBtn = document.getElementById('refreshLogsBtn');
const logsTableBody = document.getElementById('logsTableBody');

const extendModal = document.getElementById('extendModal');
const extendKeyText = document.getElementById('extendKeyText');
const closeExtendBtn = document.getElementById('closeExtendBtn');
const toastEl = document.getElementById('toast');

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

function randomChunk(len = 4) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

function createLicenseKey(days) {
  return `RXM-${String(days).padStart(2, '0')}D-${randomChunk(4)}-${randomChunk(4)}-${randomChunk(4)}`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(
    () => showToast('Disalin ke clipboard'),
    () => showToast('Gagal menyalin')
  );
}

function isAdmin() {
  return currentProfile?.role === 'admin';
}

function updateHeaderAndCosts() {
  userEmailText.textContent = currentProfile.email;
  roleBadge.textContent = isAdmin() ? 'ADMIN' : 'MEMBER';
  roleBadge.classList.toggle('admin', isAdmin());
  creditPill.textContent = isAdmin() ? 'Unlimited' : `${currentProfile.credits} Credit`;
  membersNavBtn.classList.toggle('hidden', !isAdmin());
  logsNavBtn.classList.toggle('hidden', !isAdmin());
  bulkCountInput.classList.toggle('hidden', !isAdmin());
  exportCsvBtn.classList.toggle('hidden', !isAdmin());
  document.querySelectorAll('.admin-col').forEach((el) => {
    el.classList.toggle('hidden', !isAdmin());
  });
  listTitle.textContent = isAdmin() ? 'Semua Lisensi (Admin)' : 'Lisensi Saya';

  document.querySelectorAll('.dur-cost').forEach((el) => {
    el.textContent = isAdmin() ? 'Gratis' : `${el.dataset.cost} Credit`;
  });
  costHint.textContent = isAdmin()
    ? 'Biaya: Gratis (Admin)'
    : `Biaya: ${CREDIT_COST[selectedDays]} Credit`;
}

// === AUTH ===
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    authMode = btn.dataset.auth;
    authSubmitBtn.textContent = authMode === 'login' ? 'Masuk' : 'Daftar Member';
    authMsg.textContent = '';
  });
});

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authSubmitBtn.disabled = true;
  authMsg.textContent = 'Memproses...';

  const email = authEmail.value.trim();
  const password = authPassword.value;

  const { error } = authMode === 'login'
    ? await sb.auth.signInWithPassword({ email, password })
    : await sb.auth.signUp({ email, password });

  authSubmitBtn.disabled = false;
  if (error) {
    authMsg.textContent = error.message;
    return;
  }
  await initSession();
});

logoutBtn.addEventListener('click', async () => {
  await sb.auth.signOut();
  currentProfile = null;
  authSection.classList.remove('hidden');
  appSection.classList.add('hidden');
});

// === NAVIGATION ===
navBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    navBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.dataset.view;
    document.getElementById('licensesView').classList.toggle('hidden', target !== 'licensesView');
    document.getElementById('membersView').classList.toggle('hidden', target !== 'membersView');
    document.getElementById('logsView').classList.toggle('hidden', target !== 'logsView');
    if (target === 'membersView' && isAdmin()) loadMembers();
    if (target === 'logsView' && isAdmin()) loadLogs();
  });
});

// === DURASI SELECTOR ===
durButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    durButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedDays = Number(btn.dataset.days);
    costHint.textContent = isAdmin()
      ? 'Biaya: Gratis (Admin)'
      : `Biaya: ${CREDIT_COST[selectedDays]} Credit`;
  });
});

// === INIT SESSION ===
async function initSession() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    authSection.classList.remove('hidden');
    appSection.classList.add('hidden');
    return;
  }

  const { data: profile, error } = await sb
    .from('profiles')
    .select('*')
    .eq('id', session.user.id)
    .single();

  if (error || !profile) {
    showToast('Profil gagal dimuat');
    return;
  }

  currentProfile = profile;
  authSection.classList.add('hidden');
  appSection.classList.remove('hidden');
  updateHeaderAndCosts();
  await loadLicenses();
}

// === LICENSES ===
async function loadLicenses() {
  const { data, error } = await sb
    .from('licenses')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    showToast('Gagal memuat lisensi: ' + error.message);
    return;
  }
  allLicenses = data || [];
  renderTable();
}

async function generateLicense() {
  generateBtn.disabled = true;
  const count = isAdmin() ? Math.min(20, Math.max(1, parseInt(bulkCountInput.value, 10) || 1)) : 1;
  const createdKeys = [];

  for (let i = 0; i < count; i++) {
    const key = createLicenseKey(selectedDays);
    const { data, error } = await sb.rpc('generate_license_key', {
      p_license_key: key,
      p_duration_days: selectedDays,
      p_note: noteInput.value.trim()
    });
    if (error) {
      showToast(error.message);
      break;
    }
    allLicenses.unshift(data);
    createdKeys.push(data.license_key);
    if (!isAdmin()) {
      currentProfile.credits = Math.max(0, currentProfile.credits - CREDIT_COST[selectedDays]);
    }
  }

  generateBtn.disabled = false;
  if (!createdKeys.length) return;

  updateHeaderAndCosts();
  noteInput.value = '';
  lastGeneratedKey = createdKeys.join('\n');
  generatedKeyEl.textContent = createdKeys.length === 1 ? createdKeys[0] : `${createdKeys.length} key dibuat (klik Salin)`;
  resultMeta.textContent = `Durasi ${selectedDays} hari`;
  resultBox.classList.remove('hidden');
  renderTable();
  showToast(`${createdKeys.length} lisensi dibuat`);
}

function openExtendModal(id, keyText) {
  extendTargetId = id;
  extendKeyText.textContent = keyText;
  extendModal.classList.remove('hidden');
}

document.querySelectorAll('.extend-opt').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!extendTargetId) return;
    const days = Number(btn.dataset.days);
    const { data, error } = await sb.rpc('extend_license_key', {
      p_license_id: extendTargetId,
      p_extra_days: days
    });
    if (error) {
      showToast(error.message);
      return;
    }
    if (!isAdmin()) {
      currentProfile.credits = Math.max(0, currentProfile.credits - CREDIT_COST[days]);
      updateHeaderAndCosts();
    }
    allLicenses = allLicenses.map((item) => (item.id === extendTargetId ? data : item));
    extendModal.classList.add('hidden');
    renderTable();
    showToast(`Key diperpanjang +${days} hari`);
  });
});

closeExtendBtn.addEventListener('click', () => extendModal.classList.add('hidden'));

async function toggleRevoke(id, revoke) {
  const { data, error } = await sb.rpc('toggle_revoke_license', {
    p_license_id: id,
    p_revoke: revoke
  });
  if (error) {
    showToast(error.message);
    return;
  }
  allLicenses = allLicenses.map((item) => (item.id === id ? data : item));
  renderTable();
  showToast(revoke ? 'Key direvoke' : 'Key diaktifkan kembali');
}

async function resetDevice(id) {
  const { data, error } = await sb.rpc('reset_license_device', {
    p_license_id: id
  });
  if (error) {
    showToast(error.message);
    return;
  }
  allLicenses = allLicenses.map((item) => (item.id === id ? data : item));
  renderTable();
  showToast('Device / HWID berhasil direset');
}

async function deleteLicense(id) {
  if (!isAdmin()) return;
  const { error } = await sb.from('licenses').delete().eq('id', id);
  if (error) {
    showToast('Gagal menghapus: ' + error.message);
    return;
  }
  allLicenses = allLicenses.filter((item) => item.id !== id);
  renderTable();
  showToast('Lisensi dihapus permanen');
}

function exportCSV() {
  const header = ['license_key', 'owner_email', 'duration_days', 'status', 'device_id', 'expires_at', 'note'];
  const rows = allLicenses.map((item) =>
    header.map((k) => `"${String(item[k] ?? '').replace(/"/g, '""')}"`).join(',')
  );
  const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ryugaxmods-licenses-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

function renderTable() {
  const q = searchInput.value.trim().toLowerCase();
  const now = Date.now();
  const filtered = allLicenses.filter((item) => {
    if (!q) return true;
    return (
      item.license_key.toLowerCase().includes(q) ||
      (item.note || '').toLowerCase().includes(q) ||
      (item.device_id || '').toLowerCase().includes(q) ||
      (item.owner_email || '').toLowerCase().includes(q)
    );
  });

  const revokedCount = allLicenses.filter((i) => i.status === 'revoked').length;
  const activeCount = allLicenses.filter((i) => i.status !== 'revoked' && new Date(i.expires_at).getTime() > now).length;
  statTotal.textContent = allLicenses.length;
  statActive.textContent = activeCount;
  statRevoked.textContent = revokedCount;
  statExpired.textContent = allLicenses.length - activeCount - revokedCount;

  if (!filtered.length) {
    tableBody.innerHTML = '<tr><td colspan="8" class="empty-cell">Belum ada lisensi.</td></tr>';
    return;
  }

  tableBody.innerHTML = filtered
    .map((item) => {
      const isRevoked = item.status === 'revoked';
      const isExpired = new Date(item.expires_at).getTime() <= now;
      const badgeClass = isRevoked ? 'badge-revoked' : isExpired ? 'badge-expired' : 'badge-active';
      const badgeText = isRevoked ? 'Revoked' : isExpired ? 'Kedaluwarsa' : 'Aktif';
      const noteText = item.note ? item.note.replace(/</g, '&lt;') : '-';
      const deviceText = item.device_id ? item.device_id.slice(0, 10) + '...' : 'Kosong';
      const ownerCell = isAdmin() ? `<td>${item.owner_email}</td>` : '';
      const revokeBtn = isRevoked
        ? (isAdmin() ? `<button type="button" class="btn-ghost" onclick="toggleRevoke('${item.id}', false)">Aktifkan</button>` : '')
        : `<button type="button" class="btn-warn" onclick="toggleRevoke('${item.id}', true)">Revoke</button>`;
      const delBtn = isAdmin()
        ? `<button type="button" class="btn-danger" onclick="deleteLicense('${item.id}')">Hapus</button>`
        : '';

      return `
        <tr>
          <td><code>${item.license_key}</code></td>
          ${ownerCell}
          <td>${item.duration_days} hari</td>
          <td><span class="badge ${badgeClass}">${badgeText}</span></td>
          <td><code>${deviceText}</code></td>
          <td>${formatDate(item.expires_at)}</td>
          <td>${noteText}</td>
          <td>
            <div class="action-cell">
              <button type="button" class="btn-ghost" onclick="copyText('${item.license_key}')">Salin</button>
              <button type="button" class="btn-ghost" onclick="openExtendModal('${item.id}', '${item.license_key}')">Extend</button>
              <button type="button" class="btn-ghost" onclick="resetDevice('${item.id}')">Reset HWID</button>
              ${revokeBtn}
              ${delBtn}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

// === ADMIN: MEMBERS ===
async function loadMembers() {
  const { data, error } = await sb.from('profiles').select('*').order('created_at', { ascending: false });
  if (error) { showToast(error.message); return; }
  allMembers = data || [];
  renderMembers();
}

async function adjustCredits(memberId, delta) {
  const { data, error } = await sb.rpc('admin_adjust_credits', { p_member_id: memberId, p_amount: delta });
  if (error) { showToast(error.message); return; }
  allMembers = allMembers.map((m) => (m.id === memberId ? data : m));
  renderMembers();
  showToast(`Credit diperbarui: ${data.credits}`);
}

function adjustCustomCredit(memberId) {
  const val = parseInt(document.getElementById(`amt-${memberId}`)?.value, 10);
  if (!val || Number.isNaN(val)) { showToast('Masukkan angka'); return; }
  adjustCredits(memberId, val);
}

async function setMemberRole(memberId, role) {
  const { data, error } = await sb.rpc('admin_set_role', { p_member_id: memberId, p_role: role });
  if (error) { showToast(error.message); return; }
  allMembers = allMembers.map((m) => (m.id === memberId ? data : m));
  renderMembers();
  showToast(`Role diubah ke ${role.toUpperCase()}`);
}

function renderMembers() {
  const q = memberSearchInput.value.trim().toLowerCase();
  const filtered = allMembers.filter((m) => m.email.toLowerCase().includes(q));
  if (!filtered.length) {
    memberTableBody.innerHTML = '<tr><td colspan="4" class="empty-cell">Tidak ada member.</td></tr>';
    return;
  }
  memberTableBody.innerHTML = filtered
    .map((m) => {
      const nextRole = m.role === 'admin' ? 'member' : 'admin';
      return `
        <tr>
          <td>${m.email}</td>
          <td><span class="badge ${m.role === 'admin' ? 'badge-active' : ''}">${m.role.toUpperCase()}</span></td>
          <td><strong>${m.credits}</strong> Credit</td>
          <td>
            <div class="action-cell">
              <input type="number" class="credit-input" id="amt-${m.id}" value="10" />
              <button type="button" class="btn-ghost" onclick="adjustCustomCredit('${m.id}')">+ Tambah</button>
              <button type="button" class="btn-danger" onclick="adjustCredits('${m.id}', -1)">-1</button>
              <button type="button" class="btn-warn" onclick="setMemberRole('${m.id}', '${nextRole}')">Jadikan ${nextRole}</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

// === ADMIN: LOGS ===
async function loadLogs() {
  const { data, error } = await sb
    .from('activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) { showToast(error.message); return; }
  allLogs = data || [];
  if (!allLogs.length) {
    logsTableBody.innerHTML = '<tr><td colspan="5" class="empty-cell">Belum ada aktivitas.</td></tr>';
    return;
  }
  logsTableBody.innerHTML = allLogs
    .map((l) => `
      <tr>
        <td>${formatDate(l.created_at)}</td>
        <td>${l.actor_email}</td>
        <td><span class="badge badge-active">${l.action}</span></td>
        <td><code>${l.target}</code></td>
        <td>${l.detail || '-'}</td>
      </tr>
    `)
    .join('');
}

// === EVENTS ===
generateBtn.addEventListener('click', generateLicense);
copyResultBtn.addEventListener('click', () => lastGeneratedKey && copyText(lastGeneratedKey));
searchInput.addEventListener('input', renderTable);
exportCsvBtn.addEventListener('click', exportCSV);
refreshBtn.addEventListener('click', loadLicenses);
memberSearchInput.addEventListener('input', renderMembers);
refreshMembersBtn.addEventListener('click', loadMembers);
refreshLogsBtn.addEventListener('click', loadLogs);

initSession();
