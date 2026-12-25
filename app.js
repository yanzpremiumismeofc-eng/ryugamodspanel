// === KONFIGURASI SUPABASE ===
// Masukkan kredensial dari Supabase Dashboard -> Settings -> API
const SUPABASE_URL = 'https://kelrbyovlfpjfttvprah.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Xa95zqT7d6ZleMHC1W9qxA_XsiybHmV';

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Tarif credit (harus sama dengan RPC generate_license_key di SQL)
const CREDIT_COST = { 1: 1, 3: 2, 7: 5, 30: 15 };

// === STATE ===
let authMode = 'login';
let currentProfile = null;
let selectedDays = 1;
let allLicenses = [];
let allMembers = [];
let lastGeneratedKey = '';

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
const navBtns = document.querySelectorAll('.nav-btn');

const costHint = document.getElementById('costHint');
const durButtons = document.querySelectorAll('.dur-btn');
const noteInput = document.getElementById('noteInput');
const generateBtn = document.getElementById('generateBtn');
const resultBox = document.getElementById('resultBox');
const generatedKeyEl = document.getElementById('generatedKey');
const copyResultBtn = document.getElementById('copyResultBtn');
const resultMeta = document.getElementById('resultMeta');

const listTitle = document.getElementById('listTitle');
const searchInput = document.getElementById('searchInput');
const refreshBtn = document.getElementById('refreshBtn');
const tableBody = document.getElementById('licenseTableBody');
const statTotal = document.getElementById('statTotal');
const statActive = document.getElementById('statActive');
const statExpired = document.getElementById('statExpired');

const memberSearchInput = document.getElementById('memberSearchInput');
const refreshMembersBtn = document.getElementById('refreshMembersBtn');
const memberTableBody = document.getElementById('memberTableBody');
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
    () => showToast('License key disalin'),
    () => showToast('Gagal menyalin key')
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

  if (authMode === 'register') {
    authMsg.textContent = 'Pendaftaran berhasil. Silakan cek email jika verifikasi aktif, lalu masuk.';
  } else {
    await initSession();
  }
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
    if (target === 'membersView' && isAdmin()) loadMembers();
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

// === LOAD SESSION & PROFILE ===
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
  const key = createLicenseKey(selectedDays);

  const { data, error } = await sb.rpc('generate_license_key', {
    p_license_key: key,
    p_duration_days: selectedDays,
    p_note: noteInput.value.trim()
  });

  generateBtn.disabled = false;

  if (error) {
    showToast(error.message);
    return;
  }

  if (!isAdmin()) {
    currentProfile.credits = Math.max(0, currentProfile.credits - CREDIT_COST[selectedDays]);
    updateHeaderAndCosts();
  }

  allLicenses.unshift(data);
  noteInput.value = '';
  lastGeneratedKey = data.license_key;
  generatedKeyEl.textContent = data.license_key;
  resultMeta.textContent = `Durasi ${data.duration_days} hari • Berakhir ${formatDate(data.expires_at)}`;
  resultBox.classList.remove('hidden');
  renderTable();
  showToast('Lisensi RyugaXMods dibuat');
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
  showToast('Lisensi dihapus');
}

function renderTable() {
  const q = searchInput.value.trim().toLowerCase();
  const now = Date.now();
  const filtered = allLicenses.filter((item) => {
    if (!q) return true;
    return (
      item.license_key.toLowerCase().includes(q) ||
      (item.note || '').toLowerCase().includes(q) ||
      (item.owner_email || '').toLowerCase().includes(q)
    );
  });

  const activeCount = allLicenses.filter(
    (item) => new Date(item.expires_at).getTime() > now && item.status !== 'revoked'
  ).length;
  statTotal.textContent = allLicenses.length;
  statActive.textContent = activeCount;
  statExpired.textContent = allLicenses.length - activeCount;

  if (!filtered.length) {
    tableBody.innerHTML = '<tr><td colspan="7" class="empty-cell">Belum ada lisensi.</td></tr>';
    return;
  }

  tableBody.innerHTML = filtered
    .map((item) => {
      const expired = new Date(item.expires_at).getTime() <= now || item.status === 'revoked';
      const noteText = item.note ? item.note.replace(/</g, '&lt;') : '-';
      const ownerCell = isAdmin() ? `<td>${item.owner_email}</td>` : '';
      const delBtn = isAdmin()
        ? `<button type="button" class="btn-danger" onclick="deleteLicense('${item.id}')">Hapus</button>`
        : '';

      return `
        <tr>
          <td><code>${item.license_key}</code></td>
          ${ownerCell}
          <td>${item.duration_days} hari</td>
          <td><span class="badge ${expired ? 'badge-expired' : 'badge-active'}">${expired ? 'Kedaluwarsa' : 'Aktif'}</span></td>
          <td>${formatDate(item.expires_at)}</td>
          <td>${noteText}</td>
          <td>
            <div class="action-cell">
              <button type="button" class="btn-ghost" onclick="copyText('${item.license_key}')">Salin</button>
              ${delBtn}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

// === ADMIN: MEMBERS & CREDITS ===
async function loadMembers() {
  const { data, error } = await sb
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    showToast('Gagal memuat member: ' + error.message);
    return;
  }
  allMembers = data || [];
  renderMembers();
}

async function adjustCredits(memberId, delta) {
  const { data, error } = await sb.rpc('admin_adjust_credits', {
    p_member_id: memberId,
    p_amount: delta
  });

  if (error) {
    showToast('Gagal ubah credit: ' + error.message);
    return;
  }

  allMembers = allMembers.map((m) => (m.id === memberId ? data : m));
  renderMembers();
  showToast(`Credit diperbarui: ${data.credits}`);
}

function adjustCustomCredit(memberId) {
  const input = document.getElementById(`amt-${memberId}`);
  const val = parseInt(input?.value, 10);
  if (!val || Number.isNaN(val)) {
    showToast('Masukkan angka credit');
    return;
  }
  adjustCredits(memberId, val);
}

function renderMembers() {
  const q = memberSearchInput.value.trim().toLowerCase();
  const filtered = allMembers.filter((m) => m.email.toLowerCase().includes(q));

  if (!filtered.length) {
    memberTableBody.innerHTML = '<tr><td colspan="4" class="empty-cell">Tidak ada member.</td></tr>';
    return;
  }

  memberTableBody.innerHTML = filtered
    .map((m) => `
      <tr>
        <td>${m.email}</td>
        <td><span class="badge ${m.role === 'admin' ? 'badge-active' : ''}">${m.role.toUpperCase()}</span></td>
        <td><strong>${m.credits}</strong> Credit</td>
        <td>
          <div class="action-cell">
            <input type="number" class="credit-input" id="amt-${m.id}" value="10" />
            <button type="button" class="btn-ghost" onclick="adjustCustomCredit('${m.id}')">+ Tambah</button>
            <button type="button" class="btn-danger" onclick="adjustCredits('${m.id}', -1)">-1</button>
          </div>
        </td>
      </tr>
    `)
    .join('');
}

// === EVENTS ===
generateBtn.addEventListener('click', generateLicense);
copyResultBtn.addEventListener('click', () => lastGeneratedKey && copyText(lastGeneratedKey));
searchInput.addEventListener('input', renderTable);
refreshBtn.addEventListener('click', loadLicenses);
memberSearchInput.addEventListener('input', renderMembers);
refreshMembersBtn.addEventListener('click', loadMembers);

initSession();
