import { api, apiBlob, apiBlobWithMeta } from './frontend/api.js';
import { formDataToJson, validateClient, readFileAsDataUrl } from './frontend/forms.js';
import { appState, currentRole, loading, selectedStudentId, setAppState, setCurrentRole, setLoading, setSelectedStudentId, setToken, token, uiState, updateUiState, replaceUiState, resetSessionState } from './frontend/state.js';
import { clearInlineError, inlineError, toast } from './frontend/ui.js';
import { renderLoginScreen, renderPaginationBar, renderSectionNav, renderSidebar, renderStatCard, renderTopbar } from './frontend/renderers.js';
import { $, $$, arrearsCount, attendanceRate, avgProgress, currency, escapeHtml, fmtDate, packageSessionSummary, paymentFollowUp, pill } from './frontend/utils.js';

let searchDebounceTimer = null;
let recordEditorState = null;


const STUDENT_CATEGORY_RULES = {
  privat: { label: 'Privat', description: '1 pelatih • 1 siswa' },
  semi_privat: { label: 'Semi Privat', description: '1 pelatih • 2 siswa' },
  grup: { label: 'Grup', description: '1 pelatih • 3 siswa' },
  trial: { label: 'Trial', description: 'Kategori trial' },
};

const STUDENT_AGE_CATEGORY_RULES = {
  toddler: {
    label: 'Pra-Renang',
    range: '2-3 tahun',
    description: 'Fokus adaptasi air, rasa aman, instruksi sederhana, dan keselamatan dengan pendamping.',
    targets: { water_safety: 40, basic: 25, freestyle: 0, backstroke: 0, breaststroke: 0, butterfly: 0 },
  },
  early_child: {
    label: 'Anak Awal',
    range: '4-5 tahun',
    description: 'Fokus water confidence, bubble, apung, glide pendek, dan gerak mandiri sederhana.',
    targets: { water_safety: 60, basic: 60, freestyle: 25, backstroke: 25, breaststroke: 0, butterfly: 0 },
  },
  child: {
    label: 'Anak Dasar',
    range: '6-8 tahun',
    description: 'Fondasi renang diperkuat, mulai membentuk gaya bebas, punggung, dan pengenalan gaya dada.',
    targets: { water_safety: 80, basic: 85, freestyle: 60, backstroke: 50, breaststroke: 35, butterfly: 0 },
  },
  preteen: {
    label: 'Anak Lanjutan',
    range: '9-12 tahun',
    description: 'Pemantapan teknik, koordinasi napas, stamina pendek, dan pengenalan 4 gaya lebih lengkap.',
    targets: { water_safety: 90, basic: 100, freestyle: 85, backstroke: 75, breaststroke: 70, butterfly: 40 },
  },
  teen_adult: {
    label: 'Remaja / Dewasa',
    range: '13+ tahun',
    description: 'Target teknik lebih matang, efisiensi gerak, stamina, self-rescue, dan penguasaan gaya bertahap.',
    targets: { water_safety: 100, basic: 100, freestyle: 100, backstroke: 90, breaststroke: 90, butterfly: 60 },
  },
};

function normalizeAgeCategory(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (['toddler', 'pra_renang', 'pra renang', '2-3', '2-3 tahun', 'batita'].includes(raw)) return 'toddler';
  if (['early_child', 'anak_awal', 'anak awal', '4-5', '4-5 tahun', 'preschool'].includes(raw)) return 'early_child';
  if (['child', 'anak_dasar', 'anak dasar', '6-8', '6-8 tahun'].includes(raw)) return 'child';
  if (['preteen', 'anak_lanjutan', 'anak lanjutan', 'pra_remaja', 'pra remaja', '9-12', '9-12 tahun'].includes(raw)) return 'preteen';
  if (['teen_adult', 'remaja_dewasa', 'remaja / dewasa', 'remaja', 'dewasa', '13+', '13 tahun ke atas'].includes(raw)) return 'teen_adult';
  return 'child';
}

function getStudentAgeCategoryMeta(student = {}) {
  const key = normalizeAgeCategory(student.ageCategory || student.ageGroup || 'child');
  return { key, ...(STUDENT_AGE_CATEGORY_RULES[key] || STUDENT_AGE_CATEGORY_RULES.child) };
}

function renderAgeCategoryOptions(selected = '') {
  const active = normalizeAgeCategory(selected);
  return Object.entries(STUDENT_AGE_CATEGORY_RULES).map(([key, item]) => `<option value="${key}" ${active === key ? 'selected' : ''}>${escapeHtml(item.label)} (${escapeHtml(item.range)})</option>`).join('');
}

const DEFAULT_PACKAGE_SESSION_TOTAL = 4;
const STUDENT_ADMIN_WHATSAPP_NUMBER = '6285355865886';

function normalizeStudentCategory(value, fallbackPackageName = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'privat' || raw === 'private') return 'privat';
  if (raw === 'semi_privat' || raw === 'semi privat' || raw === 'semiprivat' || raw === 'semi-private') return 'semi_privat';
  if (raw === 'grup' || raw === 'group') return 'grup';
  if (raw === 'trial') return 'trial';
  const packageName = String(fallbackPackageName || '').toLowerCase();
  if (packageName.includes('private') || packageName.includes('privat')) return 'privat';
  if (packageName.includes('semi privat') || packageName.includes('semi-private')) return 'semi_privat';
  if (packageName.includes('group') || packageName.includes('grup')) return 'grup';
  if (packageName.includes('trial')) return 'trial';
  return 'privat';
}

function getStudentCategoryMeta(student = {}) {
  const key = normalizeStudentCategory(student.trainingCategory, student.packageName);
  return { key, ...(STUDENT_CATEGORY_RULES[key] || STUDENT_CATEGORY_RULES.privat) };
}

function renderStudentCategoryOptions(selected = '') {
  const active = normalizeStudentCategory(selected);
  return Object.entries(STUDENT_CATEGORY_RULES).map(([key, item]) => `<option value="${key}" ${active === key ? 'selected' : ''}>${escapeHtml(item.label)} - ${escapeHtml(item.description)}</option>`).join('');
}

function parseStudentPackageSessionTotal(student = {}) {
  const explicitTotal = Number(student?.packageSessionTotal || student?.packageTotalSessions || 0);
  if (explicitTotal > 0) return explicitTotal;
  const match = String(student?.packageName || '').match(/(\d+)\s*x/i);
  return match ? Number(match[1]) : DEFAULT_PACKAGE_SESSION_TOTAL;
}

function buildPackageLabel(categoryValue, packageSessionTotal) {
  const meta = getStudentCategoryMeta({ trainingCategory: categoryValue });
  const count = Number(packageSessionTotal || 0);
  return count > 0 ? `${meta.label} ${count}x` : meta.label;
}

function renderPackageSessionInput(selected = DEFAULT_PACKAGE_SESSION_TOTAL) {
  const active = Number(selected || 0) || DEFAULT_PACKAGE_SESSION_TOTAL;
  return `<input class="input" type="number" name="packageSessionTotal" min="1" step="1" value="${active}" required placeholder="Contoh: 6, 10, 20" />`;
}


function normalizeInvoiceItems(rawItems = []) {
  let items = rawItems;
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items || '[]');
    } catch {
      items = [];
    }
  }
  return (Array.isArray(items) ? items : [])
    .map((item) => ({
      description: String(item?.description || item?.name || '').trim(),
      amount: Number(item?.amount || 0),
    }))
    .filter((item) => item.description || item.amount > 0);
}

function buildDefaultInvoiceItems(record = {}) {
  const existing = normalizeInvoiceItems(record.invoiceItems);
  if (existing.length) return existing;
  return [{ description: String(record.description || 'Biaya kursus renang').trim() || 'Biaya kursus renang', amount: Number(record.amount || 0) || 0 }];
}

function renderInvoiceItemFields(items = []) {
  const normalized = items.length ? items : [{ description: 'Biaya kursus renang', amount: 0 }];
  return `<div class="invoice-items-box"><div class="stack compact-stack" data-invoice-items-list>${normalized.map((item, index) => `<div class="grid grid-2 invoice-item-row" data-invoice-item-row><div><div class="label">Rincian biaya ${index + 1}</div><input class="input" name="invoiceItemDescription" value="${escapeHtml(item.description || '')}" placeholder="Contoh: Biaya kursus April" /></div><div><div class="label">Nominal</div><div style="display:flex;gap:8px;align-items:center"><input class="input" type="number" min="0" name="invoiceItemAmount" value="${Number(item.amount || 0)}" placeholder="150000" /><button class="btn ghost tiny" type="button" data-remove-invoice-item ${normalized.length === 1 ? 'disabled' : ''}>Hapus</button></div></div></div>`).join('')}</div><div class="actions" style="justify-content:space-between;align-items:center"><button class="btn ghost small" type="button" data-add-invoice-item>+ Tambah rincian</button><div class="muted">Total invoice akan dihitung otomatis dari rincian.</div></div></div>`;
}

function syncInvoiceItemsForm(form) {
  if (!form) return;
  const rows = [...form.querySelectorAll('[data-invoice-item-row]')];
  const items = rows.map((row) => ({
    description: row.querySelector('[name="invoiceItemDescription"]')?.value?.trim() || '',
    amount: Number(row.querySelector('[name="invoiceItemAmount"]')?.value || 0),
  })).filter((item) => item.description || item.amount > 0);
  const hidden = form.querySelector('[name="invoiceItems"]');
  if (hidden) hidden.value = JSON.stringify(items.filter((item) => item.description && item.amount > 0));
  const total = items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const amountInput = form.querySelector('[name="amount"]');
  if (amountInput) amountInput.value = total > 0 ? String(total) : '';
  const preview = form.querySelector('[data-invoice-total-preview]');
  if (preview) preview.textContent = total > 0 ? currency(total) : 'Rp 0';
  const removeButtons = form.querySelectorAll('[data-remove-invoice-item]');
  removeButtons.forEach((button) => { button.disabled = rows.length <= 1; });
}

function attachInvoiceItemsEvents(form) {
  if (!form || form.dataset.invoiceItemsBound === 'true') {
    if (form) syncInvoiceItemsForm(form);
    return;
  }
  form.dataset.invoiceItemsBound = 'true';
  form.addEventListener('click', (e) => {
    const addButton = e.target.closest('[data-add-invoice-item]');
    if (addButton) {
      const list = form.querySelector('[data-invoice-items-list]');
      if (list) {
        list.insertAdjacentHTML('beforeend', `<div class="grid grid-2 invoice-item-row" data-invoice-item-row><div><div class="label">Rincian biaya</div><input class="input" name="invoiceItemDescription" placeholder="Contoh: Seragam / biaya kursus" /></div><div><div class="label">Nominal</div><div style="display:flex;gap:8px;align-items:center"><input class="input" type="number" min="0" name="invoiceItemAmount" placeholder="100000" /><button class="btn ghost tiny" type="button" data-remove-invoice-item>Hapus</button></div></div></div>`);
        syncInvoiceItemsForm(form);
      }
      return;
    }
    const removeButton = e.target.closest('[data-remove-invoice-item]');
    if (removeButton) {
      removeButton.closest('[data-invoice-item-row]')?.remove();
      syncInvoiceItemsForm(form);
    }
  });
  form.addEventListener('input', (e) => {
    if (e.target.matches('[name="invoiceItemDescription"], [name="invoiceItemAmount"]')) syncInvoiceItemsForm(form);
  });
  syncInvoiceItemsForm(form);
}

function renderPackageHistory(student) {
  const items = (student?.packageHistory || []).slice(0, 6);
  if (!items.length) return '<div class="empty-mini">Belum ada riwayat paket.</div>';
  return `<div class="list history-scroll package-history-scroll">${items.map((item) => `<div class="item metric-row compact-row"><div><div style="font-weight:700">${escapeHtml(item.label || '-')}</div><div class="muted">${item.status === 'active' ? 'Paket aktif' : 'Riwayat paket'} • Terpakai ${Number(item.usedSessions || 0)} dari ${Number(item.totalSessions || 0)} sesi</div></div><div class="stack-mini" style="align-items:flex-end"><span class="badge ${item.status === 'active' ? '' : 'dark'}">${item.status === 'active' ? 'Aktif' : 'Riwayat'}</span><strong>${Number(item.remainingSessions || 0)} sisa</strong></div></div>`).join('')}</div>`;
}

function renderStudentSelectOptions(selected = '') {
  return (appState.students || []).map((student) => `<option value="${escapeHtml(student.id)}" ${String(selected || '') === String(student.id) ? 'selected' : ''}>${escapeHtml(student.name)} - ${escapeHtml(student.coach || '-')}</option>`).join('');
}

function syncPaymentStudentContext(force = false) {
  const paymentForm = $('#payment-form');
  if (!paymentForm) return;
  const studentSelect = paymentForm.querySelector('[name="studentId"]');
  if (!studentSelect) return;
  if (force || !studentSelect.value) studentSelect.value = selectedStudentId || studentSelect.value || '';
  const activeStudent = (appState.students || []).find((student) => student.id === studentSelect.value) || selectedStudent();
  if (!activeStudent) return;
  const amountInput = paymentForm.querySelector('[name="amount"]');
  if (amountInput && (force || !amountInput.value)) amountInput.value = activeStudent.monthlyFee || '';
  const methodInput = paymentForm.querySelector('[name="method"]');
  if (methodInput && (force || !methodInput.value)) methodInput.value = 'Transfer';
  const monthInput = paymentForm.querySelector('[name="month"]');
  if (monthInput && (force || !monthInput.value)) monthInput.value = new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const helper = $('#payment-student-helper');
  const category = getStudentCategoryMeta(activeStudent);
  if (helper) helper.innerHTML = `<strong>${escapeHtml(activeStudent.name)}</strong> • ${escapeHtml(category.label)} (${escapeHtml(category.description)}) • ${currency(activeStudent.monthlyFee || 0)}`;
  if (force) {
    const list = paymentForm.querySelector('[data-invoice-items-list]');
    if (list) {
      list.innerHTML = `<div class="grid grid-2 invoice-item-row" data-invoice-item-row><div><div class="label">Rincian biaya 1</div><input class="input" name="invoiceItemDescription" value="${escapeHtml(`Biaya kursus ${monthInput?.value || ''}`.trim())}" placeholder="Contoh: Biaya kursus April" /></div><div><div class="label">Nominal</div><div style="display:flex;gap:8px;align-items:center"><input class="input" type="number" min="0" name="invoiceItemAmount" value="${Number(activeStudent.monthlyFee || 0) || 0}" placeholder="150000" /><button class="btn ghost tiny" type="button" data-remove-invoice-item disabled>Hapus</button></div></div></div>`;
    }
  }
  syncInvoiceItemsForm(paymentForm);
}

function syncStudentCategoryFields(form, force = false) {
  if (!form) return;
  const categoryInput = form.querySelector('[name="trainingCategory"]');
  if (!categoryInput) return;
  const meta = getStudentCategoryMeta({ trainingCategory: categoryInput.value });
  const helper = form.querySelector('[data-training-category-helper]');
  if (helper) helper.textContent = `${meta.label}: ${meta.description}`;
  const sessionInput = form.querySelector('[name="packageSessionTotal"]');
  const rawCount = String(sessionInput?.value || '').trim();
  const countNumber = Number(rawCount || 0);
  const hasManualCount = rawCount !== '' && countNumber > 0;
  const currentCount = hasManualCount ? countNumber : 0;
  const packageInput = form.querySelector('[name="packageName"]');
  if (packageInput) packageInput.value = buildPackageLabel(categoryInput.value, currentCount);
  const packageHelper = form.querySelector('[data-package-helper]');
  if (packageHelper) packageHelper.textContent = hasManualCount
    ? `Paket aktif: ${buildPackageLabel(categoryInput.value, currentCount)} • Sisa paket di halaman murid akan berkurang otomatis saat absensi Hadir diinput.`
    : 'Jumlah paket bisa dikosongkan sementara, lalu isi manual sebelum disimpan.';
}

let coachEditorState = null;

const RECORD_COLLECTION_KEYS = {
  attendance: 'attendance',
  schedule: 'schedule',
  program: 'programs',
  development: 'development',
  payment: 'payments',
};

function canManageStudentContent() {
  return currentRole === 'admin' || currentRole === 'coach';
}

function canManageSelectedStudent() {
  return Boolean(selectedStudent()) && canManageStudentContent();
}

function findStudentById(studentId) {
  return (appState.students || []).find((student) => student.id === studentId) || null;
}

function findStudentRecord(studentId, type, recordId) {
  const student = findStudentById(studentId);
  if (!student) return null;
  const key = RECORD_COLLECTION_KEYS[type];
  return (student[key] || []).find((item) => String(item.id) === String(recordId)) || null;
}

function openRecordEditor(type, studentId, recordId) {
  recordEditorState = { type, studentId, recordId };
  render();
}

function closeRecordEditor() {
  recordEditorState = null;
  render();
}



function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function renderPackageSessionInfo(student) {
  const summary = packageSessionSummary(student);
  if (!summary.hasTrackedPackage) return '<div class="muted">Sisa paket belum tersedia. Tambahkan format seperti 8x pada nama paket.</div>';
  return `<div class="package-session-stack"><div class="item metric-row"><div><div style="font-weight:700">Sisa paket latihan</div><div class="muted">Otomatis berkurang saat admin/coach mengisi absensi hadir.</div></div><div class="progress-badge">${summary.remaining} / ${summary.total}</div></div><div class="muted">Terpakai ${summary.used} sesi dari paket ${summary.total} sesi.</div></div>`;
}

function buildJournalGroups(student) {
  const groups = new Map();
  const ensure = (date) => {
    const key = date || todayIso();
    if (!groups.has(key)) groups.set(key, { date: key, attendance: null, entries: [] });
    return groups.get(key);
  };

  (student?.attendance || []).forEach((item) => {
    const group = ensure(item.date);
    group.attendance = item;
  });

  (student?.development || []).forEach((item) => {
    const group = ensure(item.date);
    group.entries.push(item);
  });

  return [...groups.values()]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((group) => ({ ...group, entries: group.entries.sort((a, b) => String(b.id).localeCompare(String(a.id)) ) }));
}

function parseJournalNote(rawNote = '') {
  const text = String(rawNote || '').trim();
  const result = { summary: text, focus: '', result: '', plan: '', coachNote: '', material: '', progress: '', compact: false };
  text.split(/\n+/).forEach((line) => {
    const [label, ...rest] = line.split(':');
    if (!rest.length) return;
    const value = rest.join(':').trim();
    const key = String(label || '').trim().toLowerCase();
    if (key === 'fokus') result.focus = value;
    else if (key === 'materi') { result.material = value; result.focus = result.focus || value; }
    else if (key === 'capaian') result.result = value;
    else if (key === 'perkembangan' || key === 'nilai perkembangan') result.progress = value;
    else if (key === 'catatan' || key === 'catatan coach') result.coachNote = value;
    else if (key === 'tindak lanjut' || key === 'target berikutnya') result.plan = value;
  });
  if (result.focus || result.result || result.plan || result.coachNote || result.material || result.progress) {
    result.summary = result.coachNote || result.result || result.progress || text;
  } else {
    result.compact = true;
  }
  return result;
}

function composeMiniReportNote(payload = {}) {
  const lines = [];
  const material = String(payload.material || payload.title || '').trim();
  const progress = String(payload.progress || '').trim();
  const coachNote = String(payload.coachNote || payload.note || '').trim();
  const nextTarget = String(payload.nextTarget || '').trim();
  if (material) lines.push(`Materi: ${material}`);
  if (progress) lines.push(`Perkembangan: ${progress}`);
  if (coachNote) lines.push(`Catatan Coach: ${coachNote}`);
  if (nextTarget) lines.push(`Target Berikutnya: ${nextTarget}`);
  return lines.join('\n');
}


const SWIM_SKILL_GROUPS = [
  {
    key: 'water_safety',
    label: 'Keselamatan Air',
    description: 'Kemampuan inti untuk aman di area kolam, mengapung saat perlu, dan kembali ke tepi.',
    items: [
      { key: 'safe_entry_exit', label: 'Masuk & keluar kolam dengan aman' },
      { key: 'pool_rules', label: 'Paham aturan dasar kolam' },
      { key: 'rest_float', label: 'Mengapung untuk istirahat' },
      { key: 'return_to_edge', label: 'Kembali ke tepi kolam' },
      { key: 'emergency_response', label: 'Respons instruksi darurat' },
    ],
  },
  {
    key: 'basic',
    label: 'Dasar Renang',
    description: 'Fondasi inti: adaptasi air, napas, apung, berdiri aman, meluncur, kaki, dan keselamatan.',
    items: [
      { key: 'water_confidence', label: 'Adaptasi & percaya diri di air' },
      { key: 'face_submersion', label: 'Wajah masuk air & bubble' },
      { key: 'breath_control', label: 'Kontrol napas dasar' },
      { key: 'front_float', label: 'Mengapung telungkup & telentang' },
      { key: 'recovery_stand', label: 'Kembali berdiri dengan aman' },
      { key: 'streamline_position', label: 'Streamline & meluncur' },
      { key: 'front_kick', label: 'Gerakan kaki dasar' },
      { key: 'water_safety_response', label: 'Respons keselamatan dasar' },
    ],
  },
  {
    key: 'freestyle',
    label: 'Gaya Bebas',
    description: 'Koordinasi kaki, tarikan tangan, napas samping, dan ritme.',
    items: [
      { key: 'kick', label: 'Kaki gaya bebas' },
      { key: 'arm_pull', label: 'Tarikan tangan' },
      { key: 'side_breathing', label: 'Napas samping' },
      { key: 'coordination', label: 'Koordinasi lengkap' },
    ],
  },
  {
    key: 'breaststroke',
    label: 'Gaya Dada',
    description: 'Kaki katak, tarikan tangan, timing napas, dan glide.',
    items: [
      { key: 'frog_kick', label: 'Kaki katak' },
      { key: 'arm_sweep', label: 'Tarikan tangan' },
      { key: 'breathing_timing', label: 'Timing napas' },
      { key: 'glide_coordination', label: 'Koordinasi & glide' },
    ],
  },
  {
    key: 'backstroke',
    label: 'Gaya Punggung',
    description: 'Posisi punggung, kaki, rotasi, dan koordinasi tangan.',
    items: [
      { key: 'body_position', label: 'Posisi tubuh' },
      { key: 'back_kick', label: 'Kaki punggung' },
      { key: 'arm_rotation', label: 'Rotasi tangan' },
      { key: 'coordination', label: 'Koordinasi lengkap' },
    ],
  },
  {
    key: 'butterfly',
    label: 'Gaya Kupu-kupu',
    description: 'Dolphin kick, undulasi, recovery tangan, dan timing napas.',
    items: [
      { key: 'dolphin_kick', label: 'Dolphin kick' },
      { key: 'body_wave', label: 'Undulasi tubuh' },
      { key: 'arm_recovery', label: 'Recovery tangan' },
      { key: 'breathing_timing', label: 'Timing napas' },
    ],
  },
];

const SKILL_LEVEL_OPTIONS = [
  { value: 0, label: 'Belum mulai' },
  { value: 25, label: 'Mulai latihan' },
  { value: 50, label: 'Mulai bisa' },
  { value: 75, label: 'Cukup baik' },
  { value: 100, label: 'Tercapai / mandiri' },
];

function clampPercent(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function skillStatusLabel(value) {
  const percent = clampPercent(value);
  if (percent >= 100) return 'Tercapai';
  if (percent >= 75) return 'Cukup baik';
  if (percent >= 50) return 'Mulai bisa';
  if (percent >= 25) return 'Mulai latihan';
  return 'Belum mulai';
}

function getDefaultSkillProgress() {
  const groups = SWIM_SKILL_GROUPS.map((group) => {
    const items = group.items.map((item) => ({ key: item.key, label: item.label, percent: 0, status: skillStatusLabel(0) }));
    return { key: group.key, label: group.label, description: group.description, percent: 0, items };
  });
  return { overall: 0, groups, updatedAt: '', updatedBy: '' };
}

function normalizeSkillProgress(raw = {}) {
  const sourceGroups = Array.isArray(raw?.groups) ? raw.groups : [];
  const byGroup = new Map(sourceGroups.map((group) => [String(group?.key || ''), group]));
  const groups = SWIM_SKILL_GROUPS.map((definition) => {
    const existing = byGroup.get(definition.key) || {};
    const itemMap = new Map((Array.isArray(existing.items) ? existing.items : []).map((item) => [String(item?.key || ''), item]));
    const items = definition.items.map((item) => {
      const existingItem = itemMap.get(item.key) || {};
      const percent = clampPercent(existingItem.percent ?? existingItem.value ?? 0);
      return { key: item.key, label: item.label, percent, status: skillStatusLabel(percent) };
    });
    const percent = items.length ? clampPercent(items.reduce((sum, item) => sum + item.percent, 0) / items.length) : 0;
    return { key: definition.key, label: definition.label, description: definition.description, percent, items };
  });
  const overall = groups.length ? clampPercent(groups.reduce((sum, group) => sum + group.percent, 0) / groups.length) : 0;
  return { overall, groups, updatedAt: raw?.updatedAt || '', updatedBy: raw?.updatedBy || '' };
}

function getLatestSkillProgress(student = {}) {
  const record = (student.development || []).find((entry) => entry?.skillProgress?.groups?.length);
  return normalizeSkillProgress(record?.skillProgress || {});
}

function getAgeSkillTargetRows(student = {}) {
  const ageMeta = getStudentAgeCategoryMeta(student);
  const targets = ageMeta.targets || {};
  return SWIM_SKILL_GROUPS
    .map((group) => ({ ...group, target: clampPercent(targets[group.key] ?? 0) }))
    .filter((group) => group.target > 0);
}

function getAgeTargetCompletion(student = {}, progress = getLatestSkillProgress(student)) {
  const targetRows = getAgeSkillTargetRows(student);
  const groupMap = new Map((progress.groups || []).map((group) => [group.key, group]));
  const rows = targetRows.map((target) => {
    const current = clampPercent(groupMap.get(target.key)?.percent || 0);
    const achieved = target.target ? clampPercent((current / target.target) * 100) : 100;
    return { ...target, current, achieved, status: achieved >= 100 ? 'Sesuai target' : achieved >= 75 ? 'Hampir sesuai' : achieved >= 50 ? 'Dalam proses' : 'Perlu latihan' };
  });
  const overall = rows.length ? clampPercent(rows.reduce((sum, row) => sum + row.achieved, 0) / rows.length) : 0;
  return { ageMeta: getStudentAgeCategoryMeta(student), overall, rows };
}

function renderAgeStandardPanel(student = {}, options = {}) {
  const target = getAgeTargetCompletion(student);
  const compact = Boolean(options.compact);
  return `<div class="age-standard-panel ${compact ? 'compact' : ''}"><div class="age-standard-head"><div><span>Standar kategori umur</span><strong>${escapeHtml(target.ageMeta.label)} • ${escapeHtml(target.ageMeta.range)}</strong><small>${escapeHtml(target.ageMeta.description)}</small></div><div class="age-standard-score"><b>${target.overall}%</b><em>terhadap target</em></div></div><div class="age-standard-list">${target.rows.map((row) => `<div class="age-standard-row"><div><strong>${escapeHtml(row.label)}</strong><span>Target ${row.target}% • Saat ini ${row.current}%</span></div><div class="skill-mini-meter"><span style="width:${row.achieved}%"></span></div><em>${escapeHtml(row.status)}</em></div>`).join('')}</div></div>`;
}

function collectSkillProgressFromForm(form) {
  const groups = SWIM_SKILL_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    description: group.description,
    items: group.items.map((item) => {
      const input = form.querySelector(`[name="skill_${group.key}_${item.key}"]`);
      const percent = clampPercent(input?.value || 0);
      return { key: item.key, label: item.label, percent, status: skillStatusLabel(percent) };
    }),
  }));
  return normalizeSkillProgress({ groups });
}

function renderCoachSkillProgressFields(student) {
  const latest = getLatestSkillProgress(student || {});
  const groupMap = new Map(latest.groups.map((group) => [group.key, group]));
  return `<div class="skill-progress-editor"><div class="section-title compact"><div><h3>Progress capaian renang</h3><div class="muted">Diisi oleh coach berdasarkan observasi latihan. Tidak ada patokan target berdasarkan umur.</div></div><div class="skill-overall-pill"><span>Terakhir</span><strong>${latest.overall}%</strong></div></div>${SWIM_SKILL_GROUPS.map((group) => {
    const savedGroup = groupMap.get(group.key) || { items: [] };
    const savedItemMap = new Map((savedGroup.items || []).map((item) => [item.key, item]));
    return `<details class="skill-editor-group" ${group.key === 'basic' ? 'open' : ''}><summary><span>${escapeHtml(group.label)}</span><strong>${clampPercent(savedGroup.percent || 0)}%</strong></summary><div class="skill-editor-grid">${group.items.map((item) => {
      const saved = savedItemMap.get(item.key) || {};
      const active = clampPercent(saved.percent || 0);
      return `<label class="skill-editor-row"><span>${escapeHtml(item.label)}</span><select class="select" name="skill_${escapeHtml(group.key)}_${escapeHtml(item.key)}">${SKILL_LEVEL_OPTIONS.map((option) => `<option value="${option.value}" ${active === option.value ? 'selected' : ''}>${option.label} (${option.value}%)</option>`).join('')}</select></label>`;
    }).join('')}</div></details>`;
  }).join('')}</div>`;
}

function renderSkillProgressDashboard(student) {
  const progress = getLatestSkillProgress(student);
  const updatedText = progress.updatedAt ? `Update terakhir ${fmtDate(String(progress.updatedAt).slice(0, 10))}${progress.updatedBy ? ` oleh ${progress.updatedBy}` : ''}` : 'Belum ada update skill dari coach.';
  return `<div class="card surface-card student-skill-progress-card"><div class="section-title"><div><h3>Progress capaian renang</h3><div class="muted">Keselamatan air, dasar renang, dan 4 gaya renang. Semua nilai berasal dari penilaian coach, tanpa patokan kategori umur.</div></div><div class="skill-overall-score"><strong>${progress.overall}%</strong><span>capaian aktual</span></div></div><div class="skill-overall-meter"><span style="width:${progress.overall}%"></span></div><div class="muted skill-updated-text">${escapeHtml(updatedText)}</div><div class="skill-progress-group-grid">${progress.groups.map((group) => `<article class="skill-progress-group"><div class="skill-progress-group-head"><div><strong>${escapeHtml(group.label)}</strong><span>${escapeHtml(group.description)}</span></div><b>${group.percent}%</b></div><div class="skill-mini-meter"><span style="width:${group.percent}%"></span></div><div class="skill-progress-items">${group.items.map((item) => `<div class="skill-progress-item"><span>${escapeHtml(item.label)}</span><strong>${item.percent}%</strong><em>${escapeHtml(item.status)}</em></div>`).join('')}</div></article>`).join('')}</div></div>`;
}


function getAgeTargetOverviewRows(student = {}, progress = getLatestSkillProgress(student)) {
  const groupMap = new Map((progress.groups || []).map((group) => [group.key, group]));
  return SWIM_SKILL_GROUPS.map((group) => {
    const current = clampPercent(groupMap.get(group.key)?.percent || 0);
    return { ...group, current, achieved: current, status: skillStatusLabel(current) };
  });
}

function renderSkillAchievementSummary(student, options = {}) {
  const progress = getLatestSkillProgress(student);
  const updatedText = progress.updatedAt ? `Update terakhir ${fmtDate(String(progress.updatedAt).slice(0, 10))}${progress.updatedBy ? ` oleh ${progress.updatedBy}` : ''}` : 'Belum ada update capaian dari coach.';
  const title = options.title || 'Capaian renang';
  const subtitle = options.subtitle || 'Ringkasan capaian aktual dari penilaian coach.';
  const details = progress.groups.map((group, index) => `<details class="achievement-detail-row" ${index === 0 ? 'open' : ''}><summary><div><strong>${escapeHtml(group.label)}</strong><span>${escapeHtml(group.description)}</span></div><b>${group.percent}%</b></summary><div class="skill-mini-meter"><span style="width:${group.percent}%"></span></div><div class="achievement-detail-items">${group.items.map((item) => `<div class="achievement-detail-item"><span>${escapeHtml(item.label)}</span><strong>${item.percent}%</strong><em>${escapeHtml(item.status)}</em></div>`).join('')}</div></details>`).join('');
  return `<div class="card surface-card achievement-summary-card"><div class="section-title"><div><h3>${escapeHtml(title)}</h3><div class="muted">${escapeHtml(subtitle)}</div></div><div class="skill-overall-score"><strong>${progress.overall}%</strong><span>capaian aktual</span></div></div><div class="achievement-age-strip"><div><span>Penilai</span><strong>Coach</strong></div><div><span>Progress aktual</span><strong>${progress.overall}%</strong></div><div><span>Status update</span><strong>${escapeHtml(updatedText)}</strong></div></div><div class="skill-overall-meter"><span style="width:${progress.overall}%"></span></div><div class="achievement-detail-list">${details}</div></div>`;
}

function renderCoachAchievementEditor(student) {
  if (!student) return `<section id="achievements" class="section-panel stack"><div class="section-title"><div><h2>Capaian renang</h2><div class="muted">Pilih murid dulu untuk mengisi capaian.</div></div></div><div class="card surface-card"><div class="empty-mini">Belum ada murid dipilih.</div></div></section>`;
  return `<section id="achievements" class="section-panel stack"><div class="section-title"><div><h2>Capaian renang</h2><div class="muted">Section khusus untuk update skill. Jurnal harian tetap terpisah agar form tidak terlalu panjang.</div></div></div>${renderSelectedStudentContext('coach')}${renderSkillAchievementSummary(student, { title: 'Ringkasan capaian murid', subtitle: 'Lihat posisi capaian sebelum mengubah indikator.' })}<div class="card surface-card forms-card forms-card-primary"><div class="section-title"><div><h3>Update capaian skill</h3><div class="muted">Isi capaian berdasarkan observasi coach. Tidak ada target persentase berdasarkan kategori umur.</div></div></div><form id="skill-progress-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Tanggal update</div><input class="input" type="date" name="date" required /></div><div><div class="label">Catatan singkat</div><input class="input" name="note" placeholder="Contoh: Dasar renang makin stabil" /></div></div>${renderCoachSkillProgressFields(student)}<div class="inline-helper compact-helper"><span>Capaian ini akan tampil di akun murid. Gunakan nilai berdasarkan observasi latihan, bukan estimasi otomatis.</span></div><button class="btn" type="submit" data-busy-key="skill-progress" data-busy-text="Menyimpan...">Simpan capaian renang</button></form></div></section>`;
}

function renderStudentAchievementSection(student) {
  return `<section id="achievements" class="section-panel stack student-system-page"><div class="section-title"><div><h2>Capaian Renang</h2><div class="muted">Semua progress skill ada di section ini. Data diisi dari section Capaian renang di akun coach.</div></div></div>${renderSkillAchievementSummary(student, { title: 'Capaian renang', subtitle: 'Mencakup keselamatan air, dasar renang, dan 4 gaya renang berdasarkan input coach.' })}</section>`;
}

function renderMiniReportCard(entry, group, student) {
  const parsed = parseJournalNote(entry.note);
  const coachLabel = entry.coachName || student?.coach || 'Coach';
  const material = parsed.material || parsed.focus || entry.title || 'Latihan renang';
  const progress = parsed.progress || parsed.result || 'Baik';
  const coachNote = parsed.coachNote || parsed.summary || '-';
  const target = parsed.plan || 'Lanjutkan latihan konsisten.';
  return `<div class="activity-card-entry mini-report-card student-journal-result-card"><div class="activity-entry-head student-journal-entry-head"><div><div class="section-mini-label">Hasil jurnal harian</div><strong>${escapeHtml(entry.title || material)}</strong><div class="muted">${escapeHtml(fmtDate(group.date))} • ${escapeHtml(coachLabel)}</div></div>${currentRole !== 'student' ? renderRecordActions('development', entry.id, student.id) : ''}</div><div class="journal-highlight-grid"><div class="journal-highlight-pill"><span>Materi utama</span><strong>${escapeHtml(material)}</strong></div><div class="journal-highlight-pill"><span>Perkembangan</span><strong>${escapeHtml(progress)}</strong></div></div><div class="journal-note-grid"><div class="journal-summary-card mini-report-note"><div class="section-mini-label">Catatan Coach</div><p>${escapeHtml(coachNote)}</p></div><div class="journal-summary-card mini-report-target"><div class="section-mini-label">Target Berikutnya</div><p>${escapeHtml(target)}</p></div></div></div>`;
}

function getJournalTimelinePage(student, pageSize = 4) {
  const groups = buildJournalGroups(student).filter((group) => group.entries.length);
  const totalItems = groups.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, Number(uiState.journalPage || 1)), totalPages);
  const startIndex = (safePage - 1) * pageSize;
  return {
    page: safePage,
    totalPages,
    totalItems,
    start: totalItems ? startIndex + 1 : 0,
    end: Math.min(startIndex + pageSize, totalItems),
    items: groups.slice(startIndex, startIndex + pageSize),
  };
}

function renderJournalPaginationBar(meta) {
  if (!meta.totalItems) return '';
  return `<div class="journal-pagination-card"><div class="muted">Menampilkan ${meta.start}-${meta.end} dari ${meta.totalItems} catatan</div><div class="actions"><button class="btn ghost small" type="button" id="prev-journal-page-btn" ${meta.page <= 1 ? 'disabled' : ''}>Sebelumnya</button><div class="page-chip">Halaman ${meta.page} / ${meta.totalPages}</div><button class="btn ghost small" type="button" id="next-journal-page-btn" data-total-pages="${meta.totalPages}" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Berikutnya</button></div></div>`;
}

function renderJournalTimeline(student, options = {}) {
  const pageSize = options.pageSize || options.limit || 6;
  const meta = getJournalTimelinePage(student, pageSize);
  if (!meta.totalItems) return '<div class="empty-mini">Belum ada jurnal harian.</div>';
  const sliderId = `student-activity-slider-${escapeHtml(student.id || 'default')}`;
  const visibleEntryCount = meta.items.reduce((total, group) => total + group.entries.length, 0);
  const latestGroup = meta.items[0] || null;
  return `<div class="activity-carousel-shell student-journal-showcase"><div class="student-journal-summary-grid"><div class="student-journal-summary-pill"><span>Sesi tampil</span><strong>${meta.items.length}</strong><small>Halaman ${meta.page} dari ${meta.totalPages}</small></div><div class="student-journal-summary-pill"><span>Catatan tampil</span><strong>${visibleEntryCount}</strong><small>${meta.totalItems} sesi tersimpan</small></div><div class="student-journal-summary-pill"><span>Update terbaru</span><strong>${latestGroup ? escapeHtml(fmtDate(latestGroup.date)) : '-'}</strong><small>${latestGroup ? `${latestGroup.entries.length} catatan perkembangan` : 'Belum ada data'}</small></div></div><div class="activity-carousel-toolbar"><div><div class="section-mini-label">Hasil jurnal harian</div><div class="muted">Jurnal harian kini dibuat lebih bersih, modern, dan mudah dibaca agar murid maupun orang tua cepat menangkap materi, progres, serta target latihan.</div></div><div class="activity-carousel-actions"><button class="btn ghost small activity-scroll-btn" type="button" data-scroll-target="${sliderId}" data-scroll-direction="left" aria-label="Geser ke kiri">←</button><button class="btn ghost small activity-scroll-btn" type="button" data-scroll-target="${sliderId}" data-scroll-direction="right" aria-label="Geser ke kanan">→</button></div></div><div class="activity-carousel-track student-journal-track" id="${sliderId}">${meta.items.map((group) => `<article class="activity-landscape-card student-journal-day-card"><div class="activity-card-top student-journal-day-head"><div><div class="section-mini-label">Sesi renang</div><h4>${fmtDate(group.date)}</h4><div class="muted">${group.entries.length} catatan perkembangan</div></div><div class="student-journal-day-meta"><div class="student-journal-day-chip"><span>Kehadiran</span><strong>${escapeHtml(group.attendance?.status || 'Belum dicatat')}</strong></div>${group.attendance ? pill(group.attendance.status) : ''}</div></div><div class="activity-card-content">${group.entries.map((entry) => renderMiniReportCard(entry, group, student)).join('')}</div></article>`).join('')}</div>${renderJournalPaginationBar(meta)}</div>`;
}

function getAttendanceRecap(student) {
  const records = [...(student?.attendance || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const counts = { Hadir: 0, Izin: 0, Sakit: 0, Absen: 0 };
  records.forEach((item) => {
    if (counts[item.status] !== undefined) counts[item.status] += 1;
  });
  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const monthRecords = records.filter((item) => String(item.date || '').slice(0, 7) === currentMonthKey);
  return {
    total: records.length,
    hadir: counts.Hadir,
    izin: counts.Izin,
    sakit: counts.Sakit,
    absen: counts.Absen,
    rate: records.length ? Math.round((counts.Hadir / records.length) * 100) : 0,
    recent: records.slice(0, 6),
    latest: records[0] || null,
    monthTotal: monthRecords.length,
    monthHadir: monthRecords.filter((item) => item.status === 'Hadir').length,
  };
}

function paginateStudentRows(items = [], pageKey = 'studentTablePage', pageSize = 5) {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(Math.max(1, Number(uiState[pageKey] || 1)), totalPages);
  const start = (page - 1) * pageSize;
  return {
    page,
    totalPages,
    totalItems,
    start: totalItems ? start + 1 : 0,
    end: Math.min(start + pageSize, totalItems),
    items: items.slice(start, start + pageSize),
  };
}

function renderStudentTablePager(meta, pageKey, label = 'data') {
  if (!meta.totalItems || meta.totalPages <= 1) return '';
  return `<div class="student-table-pager"><span>Menampilkan ${meta.start}-${meta.end} dari ${meta.totalItems} ${escapeHtml(label)}</span><div class="actions"><button class="btn ghost tiny" type="button" data-student-page-key="${escapeHtml(pageKey)}" data-student-page-direction="prev" ${meta.page <= 1 ? 'disabled' : ''}>Sebelumnya</button><div class="page-chip">${meta.page} / ${meta.totalPages}</div><button class="btn ghost tiny" type="button" data-student-page-key="${escapeHtml(pageKey)}" data-student-page-direction="next" data-total-pages="${meta.totalPages}" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Berikutnya</button></div></div>`;
}

function renderStudentPaymentStatus(status) {
  return `<span class="student-status-text">${escapeHtml(status || '-')}</span>`;
}

function renderStudentInvoiceTable(student, payments = []) {
  const rows = [...payments].sort((a, b) => String(b.date || b.month || '').localeCompare(String(a.date || a.month || '')));
  const meta = paginateStudentRows(rows, 'studentInvoicePage', 5);
  if (!meta.totalItems) return '<div class="student-system-empty">Belum ada invoice.</div>';
  return `<div class="student-table-module"><div class="student-table-wrap"><table class="student-compact-table"><thead><tr><th>Invoice</th><th>Nominal</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${meta.items.map((item) => {
    const canLoadInvoice = Boolean(student.id && item.id);
    const actions = canLoadInvoice ? `<div class="student-table-actions"><button class="link-mini link-button" type="button" data-invoice-view data-invoice-student="${escapeHtml(student.id)}" data-invoice-payment="${escapeHtml(String(item.id))}">Lihat</button><button class="link-mini link-button" type="button" data-invoice-download data-invoice-student="${escapeHtml(student.id)}" data-invoice-payment="${escapeHtml(String(item.id))}" data-invoice-month="${escapeHtml(item.month || 'pembayaran')}">Download</button></div>` : '-';
    return `<tr><td><strong>${escapeHtml(item.month || '-')}</strong><small>${escapeHtml(item.date ? fmtDate(item.date) : 'Invoice pembayaran')}</small></td><td>${currency(item.amount || 0)}</td><td>${renderStudentPaymentStatus(item.status)}</td><td>${actions}</td></tr>`;
  }).join('')}</tbody></table></div>${renderStudentTablePager(meta, 'studentInvoicePage', 'invoice')}</div>`;
}

function renderStudentPaymentHistoryTable(payments = []) {
  const rows = [...payments].sort((a, b) => String(b.date || b.month || '').localeCompare(String(a.date || a.month || '')));
  const meta = paginateStudentRows(rows, 'studentPaymentPage', 5);
  if (!meta.totalItems) return '<div class="student-system-empty">Belum ada riwayat pembayaran.</div>';
  return `<div class="student-table-module"><div class="student-table-wrap"><table class="student-compact-table"><thead><tr><th>Tanggal/Bulan</th><th>Metode</th><th>Nominal</th><th>Status</th></tr></thead><tbody>${meta.items.map((item) => {
    const proof = item.proofDataUrl ? `<a class="link-mini" href="${item.proofDataUrl}" download="${escapeHtml(item.proofName || 'bukti-pembayaran')}">Bukti</a>` : '';
    return `<tr><td><strong>${escapeHtml(item.date ? fmtDate(item.date) : (item.month || '-'))}</strong><small>${escapeHtml(item.month || '-')}</small></td><td>${escapeHtml(item.method || 'Belum dicatat')}${proof ? `<small>${proof}</small>` : ''}</td><td>${currency(item.amount || 0)}</td><td>${renderStudentPaymentStatus(item.status)}</td></tr>`;
  }).join('')}</tbody></table></div>${renderStudentTablePager(meta, 'studentPaymentPage', 'pembayaran')}</div>`;
}

function renderStudentAttendanceHistoryTable(student) {
  const rows = [...(student?.attendance || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const meta = paginateStudentRows(rows, 'studentAttendancePage', 5);
  if (!meta.totalItems) return '<div class="student-system-empty compact">Belum ada absensi.</div>';
  return `<div class="student-table-module"><div class="student-table-wrap"><table class="student-compact-table"><thead><tr><th>Tanggal</th><th>Status</th><th>Catatan</th></tr></thead><tbody>${meta.items.map((item) => `<tr><td><strong>${escapeHtml(fmtDate(item.date))}</strong></td><td>${pill(item.status)}</td><td>${escapeHtml(item.coachNote || '-')}</td></tr>`).join('')}</tbody></table></div>${renderStudentTablePager(meta, 'studentAttendancePage', 'absensi')}</div>`;
}

function renderAttendanceRecap(student) {
  const recap = getAttendanceRecap(student);
  if (!recap.total) {
    return `<div class="card surface-card student-attendance-feature"><div class="section-title"><div><h3>Rekap kehadiran</h3><div class="muted">Ringkasan kehadiran latihan akan muncul otomatis setelah admin mencatat absensi.</div></div></div><div class="empty-mini">Belum ada data kehadiran.</div></div>`;
  }
  const recentItems = recap.recent.map((item) => `<div class="student-attendance-item"><div><strong>${escapeHtml(fmtDate(item.date))}</strong><div class="muted">${escapeHtml(item.coachNote || 'Tidak ada catatan tambahan.')}</div></div><div class="student-attendance-item-side"><div>${pill(item.status)}</div><small>${item.status === 'Hadir' ? 'Sesi tercatat' : 'Perlu perhatian'}</small></div></div>`).join('');
  return `<div class="card surface-card student-attendance-feature"><div class="section-title"><div><h3>Rekap kehadiran</h3><div class="muted">Lihat persentase kehadiran, status terakhir, dan riwayat absensi terbaru dalam satu tampilan ringkas.</div></div><div class="badge dark">${recap.rate}% hadir</div></div><div class="student-attendance-summary-grid"><div class="student-attendance-stat primary"><span>Total absensi</span><strong>${recap.total}</strong><small>${recap.monthTotal ? `${recap.monthTotal} tercatat bulan ini` : 'Belum ada catatan bulan ini'}</small></div><div class="student-attendance-stat"><span>Hadir</span><strong>${recap.hadir}</strong><small>${recap.monthHadir ? `${recap.monthHadir} hadir bulan ini` : 'Belum ada hadir bulan ini'}</small></div><div class="student-attendance-stat"><span>Izin / Sakit</span><strong>${recap.izin + recap.sakit}</strong><small>Izin: ${recap.izin} • Sakit: ${recap.sakit}</small></div><div class="student-attendance-stat danger"><span>Absen</span><strong>${recap.absen}</strong><small>${recap.latest ? `Status terakhir: ${recap.latest.status}` : 'Belum ada status terakhir'}</small></div></div><div class="student-attendance-panel"><div class="student-attendance-insight"><div class="student-attendance-meter"><div class="student-attendance-meter-head"><span>Konsistensi latihan</span><strong>${recap.rate}%</strong></div><div class="student-attendance-meter-track"><span style="width:${Math.max(0, Math.min(recap.rate, 100))}%"></span></div><small>${recap.rate >= 80 ? 'Kehadiran sangat baik, pertahankan ritme latihan.' : recap.rate >= 60 ? 'Kehadiran cukup baik, tetap jaga konsistensi.' : 'Kehadiran perlu ditingkatkan agar progres latihan lebih optimal.'}</small></div><div class="student-attendance-status-row"><div class="student-attendance-status-pill"><span>Status terakhir</span><strong>${recap.latest ? escapeHtml(recap.latest.status) : '-'}</strong></div><div class="student-attendance-status-pill"><span>Tanggal terakhir</span><strong>${recap.latest ? escapeHtml(fmtDate(recap.latest.date)) : '-'}</strong></div></div></div><div class="student-attendance-history"><div class="section-mini-label">Riwayat absensi terbaru</div><div class="student-attendance-list">${recentItems}</div></div></div></div>`;
}


function getLatestStudentJournalData(student) {
  const latestGroup = buildJournalGroups(student).find((group) => group.entries?.length);
  const entry = latestGroup?.entries?.[0] || null;
  const parsed = entry ? parseJournalNote(entry.note) : null;
  return { group: latestGroup || null, entry, parsed };
}

function getStudentNextSchedule(student) {
  const items = [...(student?.schedule || [])];
  return items[0] || null;
}

function getStudentLatestPayment(student) {
  const payments = [...(student?.payments || [])];
  const unpaid = payments.find((item) => item.status && item.status !== 'Lunas');
  return unpaid || payments[0] || null;
}

function getStudentCoachContact(student) {
  return (appState.coaches || []).find((coach) => String(coach.name || '').trim().toLowerCase() === String(student?.coach || '').trim().toLowerCase()) || null;
}

function buildStudentWhatsappLink(message) {
  return `https://wa.me/${STUDENT_ADMIN_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

function getStudentPortalSummary(student) {
  const packageSummary = packageSessionSummary(student);
  const journal = getLatestStudentJournalData(student);
  const latestAttendance = [...(student?.attendance || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
  const nextSchedule = getStudentNextSchedule(student);
  const payment = getStudentLatestPayment(student);
  const paymentStatus = payment ? payment.status : 'Belum ada';
  const progress = avgProgress(student);
  const attendance = attendanceRate(student);
  const target = journal.parsed?.plan || 'Target akan muncul setelah coach mengisi jurnal terbaru.';
  const coachNote = journal.parsed?.coachNote || journal.parsed?.summary || 'Belum ada catatan coach terbaru.';
  return { packageSummary, journal, latestAttendance, nextSchedule, payment, paymentStatus, progress, attendance, target, coachNote };
}

function getStudentActionLinks(student, summary = getStudentPortalSummary(student)) {
  const schedule = summary.nextSchedule;
  const scheduleText = schedule ? `${schedule.day || '-'} ${schedule.time || '-'} di ${schedule.pool || student.pool || '-'}` : 'Belum ada jadwal aktif';
  const packageText = summary.packageSummary.hasTrackedPackage ? `${student.packageName || 'Paket aktif'} • sisa ${summary.packageSummary.remaining} dari ${summary.packageSummary.total} sesi` : `${student.packageName || 'Paket belum tercatat'} • sisa sesi belum tersedia`;
  const paymentText = summary.payment ? `${summary.payment.month || 'tagihan terbaru'} • ${summary.payment.status || '-'} • ${currency(summary.payment.amount || 0)}` : 'Belum ada tagihan terbaru';
  const rescheduleMessage = `Halo Admin Swim Bangar, saya orang tua/murid ${student.name}. Saya ingin mengajukan reschedule. Jadwal saat ini: ${scheduleText}. Alasan: ... Pilihan jadwal pengganti: ...`;
  const renewMessage = `Halo Admin Swim Bangar, saya ingin perpanjang paket untuk ${student.name}. Paket saat ini: ${packageText}. Mohon info pilihan paket lanjutan.`;
  const paymentMessage = `Halo Swim Bangar, saya ingin konfirmasi pembayaran ${student.name}. Status saat ini: ${paymentText}.`;
  const scheduleMessage = `Halo Admin Swim Bangar, saya orang tua/murid ${student.name}. Saya ingin dibantu mengatur jadwal latihan. Preferensi jadwal: ...`;
  const attendanceMessage = `Halo Admin Swim Bangar, saya ingin konsultasi jadwal dan kehadiran ${student.name}. Kehadiran saat ini ${summary.attendance}%.`;
  const coach = getStudentCoachContact(student);
  const coachDigits = String(coach?.phone || '').replace(/\D/g, '').replace(/^0/, '62');
  const coachHref = coachDigits ? `https://wa.me/${coachDigits}?text=${encodeURIComponent(`Halo Coach ${student.coach}, saya ingin konsultasi perkembangan latihan ${student.name}.`)}` : buildStudentWhatsappLink(`Halo Swim Bangar, saya ingin dibantu menghubungi coach ${student.coach} untuk murid ${student.name}.`);
  return {
    reschedule: buildStudentWhatsappLink(rescheduleMessage),
    renew: buildStudentWhatsappLink(renewMessage),
    payment: buildStudentWhatsappLink(paymentMessage),
    schedule: buildStudentWhatsappLink(scheduleMessage),
    attendance: buildStudentWhatsappLink(attendanceMessage),
    coach: coachHref,
  };
}

function getStudentPortalAlerts(student, summary = getStudentPortalSummary(student)) {
  const links = getStudentActionLinks(student, summary);
  const alerts = [];
  if (summary.payment && summary.payment.status !== 'Lunas') alerts.push({ priority: 1, title: 'Pembayaran perlu follow-up', text: `${summary.payment.month || 'Tagihan'} berstatus ${summary.payment.status}.`, tone: 'danger', actionLabel: 'Konfirmasi pembayaran', actionHref: links.payment });
  if (summary.packageSummary.hasTrackedPackage && summary.packageSummary.remaining <= 2) alerts.push({ priority: 2, title: 'Paket hampir habis', text: `Sisa ${summary.packageSummary.remaining} sesi dari ${summary.packageSummary.total}. Siapkan perpanjangan paket.`, tone: 'warn', actionLabel: 'Perpanjang paket', actionHref: links.renew });
  if (!summary.nextSchedule) alerts.push({ priority: 3, title: 'Belum ada jadwal latihan', text: 'Hubungi admin untuk mengatur jadwal latihan berikutnya.', tone: 'warn', actionLabel: 'Atur jadwal', actionHref: links.schedule });
  if (!summary.journal.entry) alerts.push({ priority: 4, title: 'Belum ada jurnal perkembangan', text: 'Catatan coach akan tampil setelah jurnal latihan diisi.', tone: 'info', actionLabel: 'Tanya coach', actionHref: links.coach });
  if (summary.attendance > 0 && summary.attendance < 75) alerts.push({ priority: 5, title: 'Kehadiran perlu dijaga', text: `Kehadiran saat ini ${summary.attendance}%. Konsistensi latihan membantu progress lebih stabil.`, tone: 'warn', actionLabel: 'Konsultasi jadwal', actionHref: links.attendance });
  if (!alerts.length) alerts.push({ priority: 9, title: 'Semua aman untuk minggu ini', text: 'Jadwal, paket, pembayaran, dan jurnal terlihat baik untuk saat ini.', tone: 'success', actionLabel: '', actionHref: '' });
  return alerts.sort((a, b) => a.priority - b.priority);
}

function renderStudentAlertCenter(student, summary = getStudentPortalSummary(student)) {
  const alerts = getStudentPortalAlerts(student, summary).slice(0, 2);
  return `<div class="student-parent-alerts compact-alerts">${alerts.map((item) => `<div class="student-parent-alert ${escapeHtml(item.tone)}"><span>${escapeHtml(item.title)}</span><p>${escapeHtml(item.text)}</p>${item.actionHref ? `<a class="student-alert-action" href="${item.actionHref}" target="_blank" rel="noreferrer">${escapeHtml(item.actionLabel || 'Hubungi admin')}</a>` : ''}</div>`).join('')}</div>`;
}

function renderStudentContactActions(student, summary = getStudentPortalSummary(student)) {
  const links = getStudentActionLinks(student, summary);
  const adminMessage = `Halo Swim Bangar, saya orang tua/murid ${student.name}. Saya ingin konsultasi terkait jadwal/paket/pembayaran.`;
  return `<div class="student-contact-actions"><a class="btn ghost small" href="${buildStudentWhatsappLink(adminMessage)}" target="_blank" rel="noreferrer">WhatsApp Admin</a><a class="btn ghost small" href="${links.coach}" target="_blank" rel="noreferrer">Hubungi Coach</a></div>`;
}

function renderStudentTodayOverview(student, summary = getStudentPortalSummary(student)) {
  const links = getStudentActionLinks(student, summary);
  const schedule = summary.nextSchedule;
  const scheduleText = schedule ? `${schedule.day || '-'} • ${schedule.time || '-'}` : 'Belum ada jadwal aktif';
  const scheduleMeta = schedule ? `${schedule.pool || student.pool || '-'} • ${schedule.focus || 'Latihan renang'}` : 'Hubungi admin untuk mengatur jadwal.';
  const pkg = summary.packageSummary;
  const payment = summary.payment;
  const paidAmount = payment ? Number(payment.paidAmount || (payment.status === 'Lunas' ? payment.amount : 0)) : 0;
  const remainingAmount = payment ? Math.max(0, Number(payment.amount || 0) - paidAmount) : 0;
  const paymentStatus = payment ? `${payment.status} • ${payment.month || '-'}` : 'Belum ada pembayaran';
  const packageText = pkg.hasTrackedPackage ? `${pkg.remaining} sesi tersisa` : 'Paket belum dilacak';
  const journalDate = summary.journal.group ? fmtDate(summary.journal.group.date) : 'Belum ada jurnal';
  const coachNote = summary.coachNote || 'Catatan coach akan tampil setelah jurnal latihan diisi.';
  const target = summary.target || 'Target akan tampil setelah coach mengisi jurnal.';
  const canLoadInvoice = Boolean(student.id && payment?.id);
  const packageActions = [];
  if (pkg.hasTrackedPackage && pkg.remaining <= 2) packageActions.push(`<a class="btn secondary small" href="${links.renew}" target="_blank" rel="noreferrer">Perpanjang Paket</a>`);
  if (payment && payment.status !== 'Lunas') packageActions.push(`<a class="btn small" href="${links.payment}" target="_blank" rel="noreferrer">Konfirmasi Pembayaran</a>`);
  if (canLoadInvoice) packageActions.push(`<button class="btn ghost small" type="button" data-invoice-download data-invoice-student="${escapeHtml(student.id)}" data-invoice-payment="${escapeHtml(String(payment.id))}" data-invoice-month="${escapeHtml(payment.month || 'pembayaran')}">Download Invoice</button>`);
  return `<div class="student-minimal-summary"><div class="card surface-card student-summary-card student-summary-card-main"><div class="student-card-top"><span>Jadwal berikutnya</span>${schedule ? pill('Aktif') : pill('Perlu diatur')}</div><h3>${escapeHtml(scheduleText)}</h3><p>${escapeHtml(scheduleMeta)}</p><div class="student-card-actions"><a class="btn small" href="${schedule ? links.reschedule : links.schedule}" target="_blank" rel="noreferrer">${schedule ? 'Ajukan Reschedule' : 'Atur Jadwal'}</a></div></div><div class="card surface-card student-summary-card"><div class="student-card-top"><span>Paket & pembayaran</span>${payment ? pill(payment.status) : pill('Belum ada')}</div><h3>${escapeHtml(packageText)}</h3><p>${escapeHtml(paymentStatus)}${payment ? ` • Sisa tagihan ${payment.status === 'Lunas' ? 'Lunas' : currency(remainingAmount)}` : ''}</p>${packageActions.length ? `<div class="student-card-actions">${packageActions.join('')}</div>` : '<div class="student-card-note">Administrasi terlihat aman.</div>'}</div><div class="card surface-card student-summary-card"><div class="student-card-top"><span>Perkembangan terakhir</span>${summary.journal.entry ? pill('Terupdate') : pill('Menunggu')}</div><h3>${escapeHtml(journalDate)}</h3><p>${escapeHtml(coachNote)}</p><div class="student-target-line"><strong>Target:</strong> ${escapeHtml(target)}</div><div class="student-card-actions"><a class="btn ghost small" href="${links.coach}" target="_blank" rel="noreferrer">Tanya Coach</a></div></div></div>`;
}

function renderStudentProgressPortal(student, summary = getStudentPortalSummary(student)) {
  return '';
}

function renderStudentPackagePortal(student, summary = getStudentPortalSummary(student)) {
  const pkg = summary.packageSummary;
  const remaining = pkg.hasTrackedPackage ? pkg.remaining : 0;
  const status = !pkg.hasTrackedPackage ? 'Belum dilacak' : remaining <= 0 ? 'Habis' : remaining <= 2 ? 'Hampir habis' : 'Aktif';
  return `<div class="card surface-card student-package-card"><div class="section-title"><div><h3>Riwayat paket & sisa sesi</h3><div class="muted">Pantau paket aktif, sesi terpakai, dan kapan perlu perpanjangan.</div></div>${pill(status)}</div><div class="student-package-meter"><div><span>Paket aktif</span><strong>${escapeHtml(student.packageName || '-')}</strong><small>${pkg.hasTrackedPackage ? `Sisa ${pkg.remaining} dari ${pkg.total} sesi` : 'Belum tersedia data sesi paket'}</small></div><div class="student-package-big-number">${pkg.hasTrackedPackage ? pkg.remaining : '-'}</div></div><div class="student-package-progress"><span style="width:${pkg.hasTrackedPackage && pkg.total ? Math.max(0, Math.min(100, Math.round((pkg.used / pkg.total) * 100))) : 0}%"></span></div><div class="muted">${pkg.hasTrackedPackage ? `Terpakai ${pkg.used} sesi. ${remaining <= 2 ? 'Disarankan hubungi admin untuk perpanjangan.' : 'Paket masih aman untuk latihan berikutnya.'}` : 'Admin dapat mengaktifkan pelacakan paket dari data murid.'}</div>${renderPackageHistory(student)}</div>`;
}

function renderStudentPaymentPortal(student, summary = getStudentPortalSummary(student)) {
  const payment = summary.payment;
  if (!payment) return `<div class="card surface-card student-payment-card"><div class="section-title"><div><h3>Pembayaran</h3><div class="muted">Status pembayaran dan invoice terakhir akan tampil di sini.</div></div></div><div class="empty-mini">Belum ada pembayaran.</div></div>`;
  const canLoadInvoice = Boolean(student.id && payment.id);
  const paidAmount = Number(payment.paidAmount || (payment.status === 'Lunas' ? payment.amount : 0));
  const remainingAmount = Math.max(0, Number(payment.amount || 0) - paidAmount);
  const invoiceButtons = canLoadInvoice ? `<div class="student-payment-actions"><button class="btn ghost small" type="button" data-invoice-view data-invoice-student="${escapeHtml(student.id)}" data-invoice-payment="${escapeHtml(String(payment.id))}">Lihat invoice</button><button class="btn ghost small" type="button" data-invoice-download data-invoice-student="${escapeHtml(student.id)}" data-invoice-payment="${escapeHtml(String(payment.id))}" data-invoice-month="${escapeHtml(payment.month || 'pembayaran')}">Download invoice</button><a class="btn small" href="${getStudentActionLinks(student, summary).payment}" target="_blank" rel="noreferrer">Konfirmasi WA</a></div>` : '';
  return `<div class="card surface-card student-payment-card"><div class="section-title"><div><h3>Pembayaran</h3><div class="muted">Ringkasan dibuat singkat agar orang tua langsung tahu status administrasi.</div></div>${pill(payment.status)}</div><div class="student-payment-summary"><div><span>Tagihan terakhir</span><strong>${escapeHtml(payment.month || '-')}</strong><small>${escapeHtml(payment.method || 'Metode belum dicatat')}</small></div><div class="student-payment-amount">${currency(payment.amount)}</div></div><div class="student-payment-breakdown"><div><span>Total tagihan</span><strong>${currency(payment.amount)}</strong></div><div><span>Sudah dibayar</span><strong>${currency(paidAmount)}</strong></div><div><span>Sisa tagihan</span><strong>${payment.status === 'Lunas' ? 'Lunas' : currency(remainingAmount)}</strong></div></div>${invoiceButtons}</div>`;
}

function renderStudentMonthlySchedule(student) {
  const schedules = student.schedule || [];
  return `<div class="card surface-card student-monthly-schedule"><div class="section-title"><div><h3>Jadwal bulan ini</h3><div class="muted">Daftar sesi aktif agar orang tua lebih mudah mengatur antar-jemput.</div></div></div><div class="student-monthly-list">${schedules.length ? schedules.map((item, index) => `<div class="student-monthly-item"><div class="student-monthly-date">${index + 1}</div><div><strong>${escapeHtml(item.day || '-')} • ${escapeHtml(item.time || '-')}</strong><small>${escapeHtml(item.pool || student.pool || '-')} • ${escapeHtml(item.focus || 'Latihan renang')}</small></div></div>`).join('') : '<div class="empty-mini">Belum ada jadwal bulan ini.</div>'}</div></div>`;
}

function renderStudentInvoiceHistory(student) {
  const payments = student.payments || [];
  return `<div class="card surface-card student-invoice-history"><div class="section-title"><div><h3>Riwayat invoice</h3><div class="muted">Invoice lama tetap bisa dilihat atau diunduh dari portal murid.</div></div></div><div class="list scroll-list scroll-list-3">${payments.length ? payments.map((payment) => renderPaymentItem(payment, student.id)).join('') : '<div class="empty-mini">Belum ada invoice.</div>'}</div></div>`;
}

function renderStudentHistoryOverview(student, summary = getStudentPortalSummary(student)) {
  const pkg = summary.packageSummary;
  const nextSchedule = summary.nextSchedule ? `${summary.nextSchedule.day || '-'} ${summary.nextSchedule.time || '-'}` : 'Belum ada';
  const paymentLabel = summary.payment ? `${summary.payment.status || '-'} • ${summary.payment.month || '-'}` : 'Belum ada';
  const journalLabel = summary.journal.group ? fmtDate(summary.journal.group.date) : 'Belum ada';
  const attendanceLabel = summary.attendance ? `${summary.attendance}% hadir` : 'Belum ada';
  return `<div class="student-history-overview"><div><span>Jadwal</span><strong>${escapeHtml(nextSchedule)}</strong></div><div><span>Paket</span><strong>${pkg.hasTrackedPackage ? `${pkg.remaining}/${pkg.total} sesi` : '-'}</strong></div><div><span>Pembayaran</span><strong>${escapeHtml(paymentLabel)}</strong></div><div><span>Jurnal</span><strong>${escapeHtml(journalLabel)}</strong></div><div><span>Kehadiran</span><strong>${escapeHtml(attendanceLabel)}</strong></div></div>`;
}

function renderStudentJournalCompact(student) {
  const groups = buildJournalGroups(student).filter((group) => group.entries.length).slice(0, 4);
  if (!groups.length) return `<div class="empty-mini">Belum ada jurnal perkembangan.</div>`;
  return `<div class="student-history-list journal-history-list">${groups.map((group) => {
    const entry = group.entries[0];
    const parsed = parseJournalNote(entry.note || '');
    const material = parsed.material || parsed.focus || entry.title || 'Latihan renang';
    const progress = parsed.progress || parsed.result || 'Perkembangan dicatat';
    const note = parsed.coachNote || parsed.summary || 'Belum ada catatan detail.';
    const target = parsed.plan || 'Lanjutkan latihan konsisten.';
    return `<article class="student-history-row journal-row"><div class="student-history-row-date"><strong>${escapeHtml(fmtDate(group.date))}</strong><span>${escapeHtml(group.attendance?.status || 'Sesi')}</span></div><div class="student-history-row-main"><div class="student-history-row-title"><strong>${escapeHtml(material)}</strong>${group.attendance ? pill(group.attendance.status) : ''}</div><p>${escapeHtml(note)}</p><div class="student-history-row-meta"><span>Progress: ${escapeHtml(progress)}</span><span>Target: ${escapeHtml(target)}</span></div></div></article>`;
  }).join('')}</div>`;
}

function renderStudentAttendanceCompact(student) {
  const recap = getAttendanceRecap(student);
  if (!recap.total) return `<div class="student-history-muted-row">Belum ada data kehadiran.</div>`;
  const recent = recap.recent.slice(0, 4).map((item) => `<div class="student-history-mini-row"><span>${escapeHtml(fmtDate(item.date))}</span><strong>${escapeHtml(item.status)}</strong></div>`).join('');
  return `<div class="student-history-mini-summary"><div class="student-history-score"><span>Kehadiran</span><strong>${recap.rate}%</strong><small>${recap.hadir} hadir dari ${recap.total} absensi</small></div><div class="student-history-mini-list">${recent}</div></div>`;
}

function renderStudentScheduleCompact(student) {
  const schedules = (student.schedule || []).slice(0, 6);
  if (!schedules.length) return `<div class="student-history-muted-row">Belum ada jadwal aktif.</div>`;
  return `<div class="student-history-mini-list">${schedules.map((item) => `<div class="student-history-mini-row"><span>${escapeHtml(item.day || '-')} • ${escapeHtml(item.time || '-')}</span><strong>${escapeHtml(item.pool || student.pool || '-')}</strong></div>`).join('')}</div>`;
}

function renderStudentAdminCompact(student, summary = getStudentPortalSummary(student)) {
  const pkg = summary.packageSummary;
  const payments = (student.payments || []).slice(0, 4);
  const packageLabel = pkg.hasTrackedPackage ? `${pkg.remaining} dari ${pkg.total} sesi tersisa` : 'Sisa sesi belum dilacak';
  const paymentRows = payments.length ? payments.map((payment) => `<div class="student-history-mini-row"><span>${escapeHtml(payment.month || '-')} • ${escapeHtml(payment.method || '-')}</span><strong>${escapeHtml(payment.status || '-')} · ${currency(payment.amount || 0)}</strong></div>`).join('') : '<div class="student-history-muted-row">Belum ada pembayaran.</div>';
  return `<div class="student-history-admin-stack"><div class="student-history-score"><span>Paket berjalan</span><strong>${escapeHtml(student.packageName || '-')}</strong><small>${escapeHtml(packageLabel)}</small></div><div class="student-history-mini-list">${paymentRows}</div></div>`;
}

function getStudentJournalEntryPages(student) {
  const groups = buildJournalGroups(student).filter((group) => group.entries.length);
  return groups.flatMap((group) => group.entries.map((entry) => {
    const parsed = parseJournalNote(entry.note || '');
    return {
      id: entry.id || `${group.date}-${entry.title || 'journal'}`,
      date: group.date,
      attendance: group.attendance || null,
      coach: entry.coachName || student?.coach || 'Coach',
      material: parsed.material || parsed.focus || entry.title || 'Latihan renang',
      progress: parsed.progress || parsed.result || 'Perkembangan dicatat',
      note: parsed.coachNote || parsed.summary || 'Catatan detail belum diisi coach.',
      target: parsed.plan || 'Lanjutkan latihan konsisten.',
    };
  }));
}

function renderStudentJournalPager(student) {
  const journals = getStudentJournalEntryPages(student);
  if (!journals.length) {
    return `<div class="card surface-card student-journal-reader-card student-journal-daily-card"><div class="student-journal-simple-head"><div><div class="student-system-eyebrow">Jurnal Harian</div><h3>Belum ada jurnal</h3><p>Jurnal harian akan tampil setelah coach menulis catatan latihan.</p></div></div><div class="student-journal-empty-state">Belum ada catatan latihan dari coach.</div></div>`;
  }
  const totalPages = journals.length;
  const page = Math.min(Math.max(1, Number(uiState.journalPage || 1)), totalPages);
  const journal = journals[page - 1];
  const coach = journal.coach || student?.coach || 'Coach';
  const attendanceLabel = journal.attendance?.status || 'Jurnal';
  const locationLabel = journal.attendance?.pool || student?.pool || '';
  const metaParts = [coach, attendanceLabel, locationLabel].filter(Boolean);
  const pageMarkers = journals.map((_, index) => `<button class="student-journal-dot ${index + 1 === page ? 'active' : ''}" type="button" data-journal-page="${index + 1}" aria-label="Buka jurnal halaman ${index + 1}"></button>`).join('');
  return `<article class="card surface-card student-journal-reader-card student-journal-daily-card"><div class="student-journal-simple-head"><div><div class="student-system-eyebrow">Jurnal Harian</div><h3>${escapeHtml(fmtDate(journal.date))}</h3><p>${escapeHtml(metaParts.join(' • '))}</p></div><div class="student-journal-page-badge"><span>Jurnal</span><strong>${page}/${totalPages}</strong></div></div><div class="student-journal-simple-nav"><button class="btn ghost small" type="button" id="prev-journal-page-btn" ${page <= 1 ? 'disabled' : ''}>← Lebih baru</button><div class="student-journal-dots">${pageMarkers}</div><button class="btn ghost small" type="button" id="next-journal-page-btn" data-total-pages="${totalPages}" ${page >= totalPages ? 'disabled' : ''}>Lebih lama →</button></div><div class="student-journal-simple-content"><section><span>Fokus latihan</span><strong>${escapeHtml(journal.material)}</strong></section><section class="student-journal-note-clean"><span>Catatan coach</span><p>${escapeHtml(journal.note)}</p></section><section><span>Target berikutnya</span><strong>${escapeHtml(journal.target)}</strong></section><div class="student-journal-status-line"><span>Perkembangan</span>${pill(journal.progress)}</div></div></article>`;
}

function renderStudentProgressHistorySection(student, summary = getStudentPortalSummary(student)) {
  return `<section id="progress" class="section-panel stack student-system-page student-journal-only-page"><div class="section-title student-journal-section-title"><div><h2>Jurnal Harian</h2><div class="muted">Section ini hanya berisi catatan latihan harian yang ditulis coach.</div></div></div>${renderStudentJournalPager(student)}</section>`;
}

function renderStudentScheduleSection(student, summary = getStudentPortalSummary(student)) {
  const links = getStudentActionLinks(student, summary);
  const schedule = summary.nextSchedule;
  const schedules = student.schedule || [];
  const scheduleRows = schedules.length ? schedules.map((item, index) => `<div class="student-system-row"><div><strong>Sesi ${index + 1}</strong><span>Jadwal aktif</span></div><div><strong>${escapeHtml(item.day || '-')} • ${escapeHtml(item.time || '-')}</strong><span>${escapeHtml(item.pool || student.pool || '-')}</span></div><div><span>Fokus latihan</span><strong>${escapeHtml(item.focus || 'Latihan renang')}</strong></div></div>`).join('') : '<div class="student-system-empty">Belum ada jadwal aktif.</div>';
  const recap = getAttendanceRecap(student);
  const attendanceTable = renderStudentAttendanceHistoryTable(student);
  const latestAttendance = (student.attendance || [])[0];
  const todayAttendance = (student.attendance || []).find((item) => item.date === todayIso());
  const attendanceStatusCard = `<div class="card surface-card student-system-table-card"><div class="section-title"><div><h3>Status kehadiran</h3><div class="muted">Orang tua bisa langsung melihat apakah absensi hari ini sudah dicatat admin.</div></div>${todayAttendance ? pill(todayAttendance.status) : pill('Belum dicatat')}</div><div class="student-system-table"><div class="student-system-row"><div><strong>Hari ini</strong><span>${escapeHtml(fmtDate(todayIso()))}</span></div><div><strong>${todayAttendance ? escapeHtml(todayAttendance.status) : 'Belum ada absensi'}</strong><span>${todayAttendance ? escapeHtml(todayAttendance.coachNote || '-') : 'Menunggu input admin'}</span></div><div><span>Terakhir</span><strong>${latestAttendance ? `${escapeHtml(fmtDate(latestAttendance.date))} · ${escapeHtml(latestAttendance.status)}` : '-'}</strong></div></div></div></div>`;
  return `<section id="schedule" class="section-panel stack student-system-page"><div class="section-title"><div><h2>Jadwal & Kehadiran</h2><div class="muted">Jadwal latihan, status absensi hari ini, dan riwayat kehadiran dibuat ringkas agar mudah dicek orang tua.</div></div></div><div class="student-system-grid"><article class="card surface-card student-system-main"><div class="student-system-eyebrow">Jadwal berikutnya</div><h3>${escapeHtml(schedule ? `${schedule.day || '-'} • ${schedule.time || '-'}` : 'Belum ada jadwal aktif')}</h3><p>${escapeHtml(schedule ? `${schedule.pool || student.pool || '-'} • ${schedule.focus || 'Latihan renang'}` : 'Hubungi admin untuk mengatur jadwal latihan berikutnya.')}</p><div class="student-card-actions"><a class="btn small" href="${schedule ? links.reschedule : links.schedule}" target="_blank" rel="noreferrer">${schedule ? 'Ajukan Reschedule' : 'Atur Jadwal'}</a><a class="btn ghost small" href="${links.attendance}" target="_blank" rel="noreferrer">Konsultasi Jadwal</a></div></article><aside class="card surface-card student-system-side"><h3>Ringkasan kehadiran</h3><div class="student-system-big-number">${recap.total ? `${recap.rate}%` : '-'}</div><p>${recap.total ? `${recap.hadir} hadir dari ${recap.total} absensi` : 'Belum ada data kehadiran.'}</p><div class="student-system-stat-list compact-stats"><div><span>Hadir</span><strong>${recap.hadir}</strong></div><div><span>Izin/Sakit</span><strong>${recap.izin + recap.sakit}</strong></div><div><span>Absen</span><strong>${recap.absen}</strong></div></div></aside></div>${attendanceStatusCard}<div class="card surface-card student-system-table-card"><div class="section-title"><div><h3>Riwayat kehadiran</h3><div class="muted">Tabel dibatasi 5 data per halaman. Gunakan tombol pindah halaman untuk melihat absensi lama.</div></div></div>${attendanceTable}</div><div class="card surface-card student-system-table-card"><div class="section-title"><div><h3>Jadwal aktif</h3><div class="muted">Semua sesi ditampilkan sebagai list ringkas agar mudah dibaca.</div></div></div><div class="student-system-table">${scheduleRows}</div></div></section>`;
}

function renderStudentBillingSection(student, summary = getStudentPortalSummary(student)) {
  const links = getStudentActionLinks(student, summary);
  const pkg = summary.packageSummary;
  const payment = summary.payment;
  const paidAmount = payment ? Number(payment.paidAmount || (payment.status === 'Lunas' ? payment.amount : 0)) : 0;
  const remainingAmount = payment ? Math.max(0, Number(payment.amount || 0) - paidAmount) : 0;
  const packageStatus = !pkg.hasTrackedPackage ? 'Belum dilacak' : pkg.remaining <= 0 ? 'Habis' : pkg.remaining <= 2 ? 'Hampir habis' : 'Aktif';
  const payments = student.payments || [];
  const primaryActions = [];
  if (pkg.hasTrackedPackage && pkg.remaining <= 2) primaryActions.push(`<a class="btn secondary small" href="${links.renew}" target="_blank" rel="noreferrer">Perpanjang Paket</a>`);
  if (payment && payment.status !== 'Lunas') primaryActions.push(`<a class="btn small" href="${links.payment}" target="_blank" rel="noreferrer">Konfirmasi Pembayaran</a>`);
  if (payment?.id && student.id) primaryActions.push(`<button class="btn ghost small" type="button" data-invoice-download data-invoice-student="${escapeHtml(student.id)}" data-invoice-payment="${escapeHtml(String(payment.id))}" data-invoice-month="${escapeHtml(payment.month || 'pembayaran')}">Download Invoice</button>`);
  return `<section id="billing" class="section-panel stack student-system-page"><div class="section-title"><div><h2>Paket & Pembayaran</h2><div class="muted">Invoice dan riwayat pembayaran dibuat tabel dengan pagination agar tidak menumpuk ke bawah.</div></div></div><div class="student-system-grid"><article class="card surface-card student-system-main"><div class="student-system-eyebrow">Paket berjalan</div><h3>${escapeHtml(student.packageName || '-')}</h3><div class="student-system-feature"><div><span>Status paket</span><strong>${escapeHtml(packageStatus)}</strong></div><div><span>Sisa sesi</span><strong>${pkg.hasTrackedPackage ? `${pkg.remaining}/${pkg.total}` : '-'}</strong></div></div><div class="student-package-progress slim"><span style="width:${pkg.hasTrackedPackage && pkg.total ? Math.max(0, Math.min(100, Math.round((pkg.used / pkg.total) * 100))) : 0}%"></span></div><p>${pkg.hasTrackedPackage ? `Terpakai ${pkg.used} sesi. ${pkg.remaining <= 2 ? 'Disarankan perpanjang paket agar jadwal tidak terputus.' : 'Paket masih aman.'}` : 'Admin dapat mengaktifkan pelacakan sisa paket dari data murid.'}</p></article><aside class="card surface-card student-system-side"><h3>Ringkasan tagihan</h3><div class="student-system-stat-list"><div><span>Bulan</span><strong>${escapeHtml(payment?.month || '-')}</strong></div><div><span>Status</span><strong>${escapeHtml(payment?.status || 'Belum ada')}</strong></div><div><span>Total</span><strong>${payment ? currency(payment.amount || 0) : '-'}</strong></div><div><span>Sisa</span><strong>${payment ? (payment.status === 'Lunas' ? 'Lunas' : currency(remainingAmount)) : '-'}</strong></div></div>${primaryActions.length ? `<div class="student-card-actions">${primaryActions.join('')}</div>` : '<div class="student-system-empty compact">Administrasi terlihat aman.</div>'}</aside></div><div class="student-billing-tables"><div class="card surface-card student-system-table-card"><div class="section-title"><div><h3>Invoice</h3><div class="muted">Tabel invoice dibatasi 5 data per halaman.</div></div></div>${renderStudentInvoiceTable(student, payments)}</div><div class="card surface-card student-system-table-card"><div class="section-title"><div><h3>Riwayat pembayaran</h3><div class="muted">Tabel riwayat pembayaran dibatasi 5 data per halaman.</div></div></div>${renderStudentPaymentHistoryTable(payments)}</div></div></section>`;
}

function renderStudentHelpCard(student, summary = getStudentPortalSummary(student)) {
  const links = getStudentActionLinks(student, summary);
  const adminMessage = `Halo Swim Bangar, saya orang tua/murid ${student.name}. Saya ingin konsultasi terkait jadwal/paket/pembayaran.`;
  return `<div class="student-help-bar"><div><strong>Butuh bantuan?</strong><span>Admin untuk jadwal, paket, dan pembayaran. Coach untuk perkembangan latihan.</span></div><div class="student-help-actions"><a class="btn ghost small" href="${buildStudentWhatsappLink(adminMessage)}" target="_blank" rel="noreferrer">WhatsApp Admin</a><a class="btn ghost small" href="${links.coach}" target="_blank" rel="noreferrer">Hubungi Coach</a></div></div>`;
}

function renderStudentParentPortal(student, summary = getStudentPortalSummary(student)) {
  return `<section class="section-panel stack student-parent-portal"><div class="section-title"><div><h2>Portal Murid</h2><div class="muted">Ringkasan dibuat minimal: jadwal berikutnya, paket & pembayaran, dan perkembangan terakhir.</div></div></div>${renderStudentAlertCenter(student, summary)}${renderStudentTodayOverview(student, summary)}${renderStudentHelpCard(student, summary)}</section>`;
}

function renderFloatingPageTools() {
  return '';
}

function selectedCoach() {
  return (appState.coaches || []).find((coach) => coach.id === coachEditorState) || null;
}

function renderCoachOptions(selectedName = '') {
  const names = [...new Set((appState.coaches || []).map((coach) => coach.name).filter(Boolean))];
  return names.map((name) => `<option value="${escapeHtml(name)}" ${selectedName === name ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('');
}

function renderCoachStudentChecklist(selectedIds = []) {
  const selected = new Set((selectedIds || []).map((id) => String(id)));
  const students = appState.students || [];
  if (!students.length) return '<div class="empty-mini">Belum ada murid untuk ditautkan.</div>';

  const query = String(uiState.coachLinkQuery || '').trim().toLowerCase();
  const filter = uiState.coachLinkFilter || 'Semua';
  const pageSize = Number(uiState.coachLinkPageSize || 10);
  const currentPage = Math.max(1, Number(uiState.coachLinkPage || 1));

  const filteredStudents = students.filter((student) => {
    const haystack = [student.name, student.level, student.category, student.classCategory, student.packageType, student.coach]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const matchesQuery = !query || haystack.includes(query);
    const isAssignedHere = selected.has(String(student.id));
    const hasAnyCoach = Boolean(String(student.coach || '').trim());
    const matchesFilter = filter === 'Semua'
      || (filter === 'Tertaut ke coach ini' && isAssignedHere)
      || (filter === 'Belum punya coach' && !hasAnyCoach && !isAssignedHere)
      || (filter === 'Sudah punya coach' && hasAnyCoach);
    return matchesQuery && matchesFilter;
  });

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const page = Math.min(currentPage, totalPages);
  const start = (page - 1) * pageSize;
  const visible = filteredStudents.slice(start, start + pageSize);
  const visibleIds = new Set(visible.map((student) => String(student.id)));
  const hiddenSelectedInputs = [...selected]
    .filter((id) => !visibleIds.has(String(id)))
    .map((id) => `<input type="hidden" form="coach-form" name="assignedStudentIds" value="${escapeHtml(id)}" />`)
    .join('');

  const rows = visible.length ? visible.map((student) => {
    const category = getStudentCategoryMeta(student);
    const scheduleText = (student.schedule || []).slice(0, 1).map((slot) => `${slot.day || '-'} ${slot.time || ''}`.trim()).join('') || '-';
    const assignedHere = selected.has(String(student.id));
    return `<tr><td><label class="checkbox-line"><input type="checkbox" form="coach-form" name="assignedStudentIds" value="${escapeHtml(student.id)}" ${assignedHere ? 'checked' : ''} /><span>${escapeHtml(student.name)}</span></label></td><td><span class="student-category-tag category-${escapeHtml(category.key)}">${escapeHtml(category.label)}</span></td><td>${escapeHtml(scheduleText)}</td><td>${escapeHtml(student.coach || '-')}</td></tr>`;
  }).join('') : '<tr><td colspan="4"><div class="empty-mini">Tidak ada murid sesuai pencarian/filter.</div></td></tr>';

  const filterOptions = ['Semua', 'Belum punya coach', 'Sudah punya coach', 'Tertaut ke coach ini']
    .map((item) => `<option value="${escapeHtml(item)}" ${filter === item ? 'selected' : ''}>${escapeHtml(item)}</option>`)
    .join('');

  return `<div class="coach-link-tools"><input class="input" id="coach-link-search" type="search" placeholder="Cari nama murid..." value="${escapeHtml(uiState.coachLinkQuery || '')}" /><select class="select" id="coach-link-filter">${filterOptions}</select></div><div class="coach-link-summary"><span>Murid dipilih: <strong>${selected.size}</strong></span><span>Menampilkan ${filteredStudents.length ? start + 1 : 0}-${Math.min(start + visible.length, filteredStudents.length)} dari ${filteredStudents.length} murid</span></div><div class="table-scroll"><table class="compact-table coach-link-table"><thead><tr><th>Nama murid</th><th>Kategori</th><th>Jadwal</th><th>Coach saat ini</th></tr></thead><tbody>${rows}</tbody></table></div>${hiddenSelectedInputs}<div class="pagination-bar compact"><button class="btn ghost tiny" type="button" data-coach-link-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Sebelumnya</button><span>Halaman ${page} dari ${totalPages}</span><button class="btn ghost tiny" type="button" data-coach-link-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Berikutnya</button></div>`;
}


function getSelectedScheduleCoach() {
  const coaches = appState.coaches || [];
  if (currentRole === 'coach') return getCurrentCoachProfile();
  if (!coaches.length) return null;
  const selectedId = uiState.scheduleCoachId || coaches[0].id;
  return coaches.find((coach) => String(coach.id) === String(selectedId)) || coaches[0];
}

function getStudentsForScheduleCoach(coach) {
  if (!coach) return [];
  const assignedIds = new Set((coach.assignedStudentIds || []).map((id) => String(id)));
  return (appState.students || []).filter((student) => {
    const matchesAssigned = assignedIds.has(String(student.id));
    const matchesName = String(student.coach || '').trim().toLowerCase() === String(coach.name || '').trim().toLowerCase();
    return matchesAssigned || matchesName;
  });
}

function renderScheduleCoachSelector() {
  const coaches = appState.coaches || [];
  const selectedCoach = getSelectedScheduleCoach();
  if (!coaches.length) return '<div class="card surface-card"><div class="empty-mini">Belum ada coach. Tambahkan akun coach terlebih dahulu sebelum mengatur jadwal.</div></div>';
  return `<div class="card surface-card coach-schedule-selector-card"><div class="section-title"><div><h3>Pilih coach</h3><div class="muted">Tabel jadwal dipisah per coach, jadi jadwal coach lain tidak tercampur.</div></div></div><div class="coach-schedule-selector-row"><select class="select" id="coach-schedule-selector">${coaches.map((coach) => `<option value="${escapeHtml(coach.id)}" ${String(selectedCoach?.id || '') === String(coach.id) ? 'selected' : ''}>${escapeHtml(coach.name || coach.username || 'Coach')}</option>`).join('')}</select><div class="context-pill"><span>Coach aktif</span><strong>${escapeHtml(selectedCoach?.name || '-')}</strong></div></div></div>`;
}

const WEEKLY_DAYS = ['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'];
const WEEKLY_HOURS = Array.from({ length: 14 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);

function normalizeScheduleHour(value = '') {
  const match = String(value || '').match(/(\d{1,2})[.:](\d{2})/);
  if (!match) return '';
  return `${String(Number(match[1])).padStart(2, '0')}:${match[2]}`;
}

function getCoachUnavailableSlots(coach = {}) {
  return Array.isArray(coach?.unavailableSlots) ? coach.unavailableSlots : [];
}

function findCoachUnavailableSlot(coach, day, hour) {
  const normalizedHour = normalizeScheduleHour(hour);
  return getCoachUnavailableSlots(coach).find((slot) => String(slot.day || '').trim() === String(day || '').trim() && normalizeScheduleHour(slot.time) === normalizedHour) || null;
}

function renderSlotUnavailable(slot, canBlockSlots, day, hour) {
  return '<td class="weekly-slot unavailable"><div class="weekly-unavailable-badge">Tidak tersedia</div></td>';
}

function renderWeeklySlotStudents(items = []) {
  if (!items.length) return '';
  const grouped = new Map();
  items.forEach(({ student, item }) => {
    const category = getStudentCategoryMeta(student);
    const location = student?.pool || item?.pool || '-';
    const key = `${category.key || 'privat'}|${String(location).trim().toLowerCase()}`;
    if (!grouped.has(key)) grouped.set(key, { category, location, rows: [] });
    grouped.get(key).rows.push({ student, item });
  });
  return [...grouped.values()].map(({ category, location, rows }) => {
    const allNames = rows.map(({ student }) => student.name || '-');
    const primaryText = allNames.join(', ');
    const secondaryText = `${category.label} · ${location || '-'}`;
    const title = escapeHtml(`${primaryText} • ${secondaryText}`);
    return `<div class="weekly-schedule-line weekly-session-unit category-${escapeHtml(category.key)}" title="${title}"><div class="weekly-compact-name">${escapeHtml(primaryText)}</div><div class="weekly-compact-meta"><span class="weekly-location-text">${escapeHtml(secondaryText)}</span></div></div>`;
  }).join('');
}

function renderWeeklyScheduleBoard(students = [], options = {}) {
  const visibleStudents = students || [];
  const canEditSchedule = options.canEditSchedule ?? options.canManageSchedule ?? currentRole === 'admin';
  const canBlockSlots = options.canBlockSlots ?? currentRole === 'coach';
  const scheduleCoach = options.selectedCoach || getSelectedScheduleCoach();
  const unavailableSlots = getCoachUnavailableSlots(scheduleCoach);
  const unavailableMap = new Map(unavailableSlots.map((slot) => [`${String(slot.day || '').trim()}|${normalizeScheduleHour(slot.time)}`, slot]));
  const bySlot = new Map();
  visibleStudents.forEach((student) => {
    (student.schedule || []).forEach((item) => {
      const day = String(item.day || '').trim();
      const hour = normalizeScheduleHour(item.time);
      if (!WEEKLY_DAYS.includes(day) || !WEEKLY_HOURS.includes(hour)) return;
      const key = `${day}|${hour}`;
      if (!bySlot.has(key)) bySlot.set(key, []);
      bySlot.get(key).push({ student, item });
    });
  });
  const studentOptions = visibleStudents.map((student) => `<option value="${escapeHtml(student.id)}">${escapeHtml(student.name)}</option>`).join('');
  const dayOptions = WEEKLY_DAYS.map((day) => `<option value="${escapeHtml(day)}">${escapeHtml(day)}</option>`).join('');
  const hourOptions = WEEKLY_HOURS.map((hour) => `<option value="${escapeHtml(hour)}">${escapeHtml(hour)}</option>`).join('');
  const adminActionOptions = canEditSchedule ? `<div><div class="label">Aksi</div><select class="select" id="weekly-global-action-type"><option value="add">Tambah murid ke slot</option><option value="edit">Edit murid pertama</option><option value="delete">Hapus murid pertama</option></select></div>` : '';
  const coachActionOptions = !canEditSchedule && canBlockSlots ? `<div><div class="label">Aksi</div><select class="select" id="weekly-global-action-type"><option value="toggle">Tandai / buka slot</option></select></div>` : '';
  const scheduleActionPanel = (canEditSchedule || canBlockSlots) ? `<div class="weekly-schedule-quick-form weekly-global-action-form"><div><div class="label">Hari</div><select class="select" id="weekly-global-day">${dayOptions}</select></div><div><div class="label">Jam</div><select class="select" id="weekly-global-hour">${hourOptions}</select></div>${adminActionOptions || coachActionOptions}<button class="btn" type="button" id="weekly-global-action-btn" data-busy-key="weekly-global-action" data-busy-text="Memproses..." ${canEditSchedule && !studentOptions ? 'disabled' : ''}>${canEditSchedule ? 'Jalankan aksi' : 'Ubah status slot'}</button></div>` : '';
  const scheduleLegend = `<div class="weekly-schedule-legend"><span><i class="legend-dot filled"></i> Terisi</span><span><i class="legend-dot empty"></i> Kosong</span><span><i class="legend-dot unavailable"></i> Tidak tersedia</span></div>`;
  const rows = WEEKLY_HOURS.map((hour) => {
    return `<tr><th class="weekly-time-cell">${hour}</th>${WEEKLY_DAYS.map((day) => {
      const items = bySlot.get(`${day}|${hour}`) || [];
      const unavailableSlot = unavailableMap.get(`${day}|${hour}`);
      if (unavailableSlot && !items.length) return renderSlotUnavailable(unavailableSlot, canBlockSlots, day, hour);
      if (items.length) return `<td class="weekly-slot filled">${renderWeeklySlotStudents(items)}</td>`;
      return '<td class="weekly-slot empty"></td>';
    }).join('')}</tr>`;
  }).join('');
  const scheduleModal = canEditSchedule ? `<div class="weekly-schedule-modal hidden" id="weekly-schedule-modal"><form id="weekly-schedule-form" class="weekly-schedule-card" novalidate><div class="section-title"><div><h3 id="weekly-modal-title">Tambah murid ke jadwal</h3><div class="muted" id="weekly-slot-label">Pilih murid, jam, dan lokasi. Murid lain pada slot yang sama akan tetap tersimpan.</div></div><button class="btn ghost small" type="button" id="weekly-modal-close">Tutup</button></div><input type="hidden" name="recordId" id="weekly-record-id" /><input type="hidden" name="originalStudentId" id="weekly-original-student-id" /><input type="hidden" name="day" id="weekly-day-input" /><input type="hidden" name="focus" value="Latihan" /><div class="grid grid-2"><div><div class="label">Nama murid</div><select class="select" name="studentId" id="weekly-student-input" required ${studentOptions ? '' : 'disabled'}>${studentOptions || '<option value="">Belum ada murid</option>'}</select></div><div><div class="label">Jam</div><input class="input" name="time" id="weekly-time-input" type="time" min="06:00" max="19:00" step="3600" required /></div><input type="hidden" name="pool" id="weekly-pool-input" /><div class="weekly-auto-location-note"><span>Lokasi otomatis</span><strong id="weekly-pool-preview">-</strong></div></div><div class="inline-helper compact-helper">Lokasi diambil otomatis dari data murid. Untuk Semi Privat/Grup, pilih murid lain dengan hari dan jam yang sama; jika lokasi murid sama, nama akan bergabung dalam satu slot.</div><div class="actions"><button class="btn" type="submit" data-busy-key="weekly-schedule" data-busy-text="Menyimpan..." ${studentOptions ? '' : 'disabled'}>Simpan jadwal</button><button class="btn danger hidden" type="button" id="weekly-delete-btn" data-busy-key="weekly-delete" data-busy-text="Menghapus...">Hapus jadwal</button></div></form></div>` : '';
  const boardCoachName = options.selectedCoach?.name || '';
  const helperText = canEditSchedule ? 'Pilih coach, hari, jam, lalu tambah murid langsung dari area ini. Untuk Semi Privat/Grup, ulangi Tambah murid ke slot dengan jadwal dan lokasi yang sama.' : 'Coach melihat nama murid, paket, dan lokasi dalam format singkat.';
  const coachInlineSelector = options.showCoachSelector && currentRole === 'admin'
    ? `<label class="weekly-inline-coach-select"><span>Coach</span><select class="select" id="coach-schedule-selector">${(appState.coaches || []).map((coach) => `<option value="${escapeHtml(coach.id)}" ${String(options.selectedCoach?.id || '') === String(coach.id) ? 'selected' : ''}>${escapeHtml(coach.name || coach.username || 'Coach')}</option>`).join('')}</select></label>`
    : '';
  return `<div class="weekly-schedule-shell"><div class="section-title weekly-schedule-title-row"><div><h3>Jadwal latihan mingguan${boardCoachName ? ` · ${escapeHtml(boardCoachName)}` : ''}</h3><div class="muted">${helperText}</div></div>${coachInlineSelector}</div><div class="weekly-schedule-toolbar"><div class="context-pill"><span>Murid coach ini</span><strong>${visibleStudents.length}</strong></div><div class="context-pill"><span>Slot terisi</span><strong>${bySlot.size}</strong></div><div class="context-pill"><span>Tidak tersedia</span><strong>${unavailableSlots.length}</strong></div><div class="context-pill"><span>Jam operasional</span><strong>06.00-19.00</strong></div></div>${scheduleLegend}${scheduleActionPanel}<div class="weekly-schedule-wrapper no-scroll" id="weekly-schedule-wrapper"><table class="weekly-schedule-table compact-fit"><thead><tr><th>Jam</th>${WEEKLY_DAYS.map((day) => `<th>${day}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>${scheduleModal}</div>`;
}

function renderCoachManager() {
  const editingCoach = selectedCoach();
  const coaches = appState.coaches || [];
  const assignedCount = editingCoach?.studentCount || editingCoach?.assignedStudentIds?.length || 0;
  return `<div class="coach-manager-shell coach-manager-split"><div class="coach-manager-main"><div class="card surface-card forms-card forms-card-primary"><div class="section-title"><div><h3>${editingCoach ? 'Edit akun coach' : 'Tambah akun coach'}</h3><div class="muted">Card ini khusus untuk data akun coach agar form tetap pendek dan fokus.</div></div>${editingCoach ? '<button class="btn ghost small" type="button" id="cancel-coach-edit-btn">Batal edit</button>' : ''}</div><form id="coach-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Nama coach</div><input class="input" name="name" required value="${escapeHtml(editingCoach?.name || '')}" /></div><div><div class="label">Username</div><input class="input" name="username" required minlength="3" value="${escapeHtml(editingCoach?.username || '')}" /></div><div><div class="label">Password ${editingCoach ? 'baru (opsional)' : 'awal'}</div><input class="input" name="password" type="password" ${editingCoach ? '' : 'required minlength="6"'} placeholder="${editingCoach ? 'Kosongkan jika tidak diubah' : 'coach123'}" value="" /></div><div><div class="label">No. HP</div><input class="input" name="phone" value="${escapeHtml(editingCoach?.phone || '')}" /></div><div><div class="label">Status akun</div><select class="select" name="status"><option ${(editingCoach?.status || 'Aktif') === 'Aktif' ? 'selected' : ''}>Aktif</option><option ${(editingCoach?.status || 'Aktif') === 'Nonaktif' ? 'selected' : ''}>Nonaktif</option></select></div><div><div class="label">Jumlah murid binaan</div><div class="input static-input">${assignedCount} murid</div></div></div><div><div class="label">Catatan coach</div><textarea class="textarea" name="notes" placeholder="Misalnya spesialisasi, jadwal, atau catatan internal">${escapeHtml(editingCoach?.notes || '')}</textarea></div><div class="actions"><button class="btn" type="submit" data-busy-key="coach-form" data-busy-text="Menyimpan...">${editingCoach ? 'Simpan perubahan coach' : 'Tambah coach'}</button></div></form></div><div class="card surface-card forms-card coach-link-card"><div class="section-title"><div><h3>Tautkan murid binaan</h3><div class="muted">${editingCoach ? `Pilih murid yang menjadi binaan ${escapeHtml(editingCoach.name)}. Gunakan pencarian, filter, dan halaman agar daftar tidak menumpuk.` : 'Tambahkan atau pilih tombol Edit pada coach terlebih dahulu, lalu tautkan murid di card ini.'}</div></div></div>${editingCoach ? renderCoachStudentChecklist(editingCoach.assignedStudentIds || []) : '<div class="empty-mini">Pilih coach dari daftar akun untuk menautkan murid binaan.</div>'}</div></div><div class="card surface-card forms-card coach-directory-card"><div class="section-title"><div><h3>Daftar akun coach</h3><div class="muted">Setiap informasi coach ditata rapi agar citra tim pelatih terasa profesional dan mudah dipahami.</div></div></div><div class="coach-directory-list">${coaches.length ? coaches.map((coach) => {
    const initials = String(coach.name || 'Coach').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || 'C';
    const studentCount = Number(coach.studentCount || coach.assignedStudentIds?.length || 0);
    const noteText = coach.notes ? escapeHtml(coach.notes) : 'Belum ada catatan tambahan';
    return `<article class="coach-minimal-card"><div class="coach-minimal-head"><div class="coach-identity"><div class="coach-avatar">${escapeHtml(initials)}</div><div><h4>${escapeHtml(coach.name)}</h4><div class="coach-subtitle">@${escapeHtml(coach.username)}${coach.phone ? ` • ${escapeHtml(coach.phone)}` : ''}</div></div></div><div class="coach-status-wrap">${pill(coach.status || 'Aktif')}</div></div><div class="coach-meta-row"><div class="coach-meta-pill"><span>Murid</span><strong>${studentCount}</strong></div><div class="coach-meta-pill"><span>Status</span><strong>${escapeHtml(coach.status || 'Aktif')}</strong></div></div><p class="coach-note-text">${noteText}</p><div class="coach-minimal-actions"><button class="btn tiny" type="button" data-coach-edit="${escapeHtml(coach.id)}">Edit</button><button class="btn ghost tiny" type="button" data-coach-reset="${escapeHtml(coach.id)}" data-busy-key="coach-reset-${escapeHtml(coach.id)}" data-busy-text="Mereset...">Reset Password</button><button class="btn ghost tiny" type="button" data-coach-toggle="${escapeHtml(coach.id)}" data-busy-key="coach-toggle-${escapeHtml(coach.id)}" data-busy-text="Memproses...">${(coach.status || 'Aktif') === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}</button><button class="btn danger tiny" type="button" data-coach-delete="${escapeHtml(coach.id)}" data-busy-key="coach-delete-${escapeHtml(coach.id)}" data-busy-text="Menghapus...">Hapus</button></div></article>`;
  }).join('') : '<div class="empty-mini">Belum ada akun coach.</div>'}</div></div></div>`;
}

function renderRecordActions(type, recordId, studentId = selectedStudentId) {
  if (type === 'schedule' && currentRole !== 'admin') return '';
  if (!canManageStudentContent()) return '';
  if (type === 'attendance' && currentRole !== 'admin') return '';
  return `<div class="record-actions"><button class="btn ghost tiny" type="button" data-record-edit="${escapeHtml(type)}" data-record-id="${escapeHtml(String(recordId))}" data-record-student="${escapeHtml(studentId || '')}">Edit</button><button class="btn danger tiny" type="button" data-record-delete="${escapeHtml(type)}" data-record-id="${escapeHtml(String(recordId))}" data-record-student="${escapeHtml(studentId || '')}" data-busy-key="delete-${escapeHtml(type)}-${escapeHtml(String(recordId))}" data-busy-text="Menghapus...">Hapus</button></div>`;
}

function renderScheduleItem(a, studentId = selectedStudentId) {
  return `<div class="item schedule-item record-item"><div><div style="font-weight:700">${escapeHtml(a.day)}</div><div class="muted" style="margin-top:6px">${escapeHtml(a.time)} • ${escapeHtml(a.pool)}</div></div><div class="record-item-side"><div class="schedule-focus">${escapeHtml(a.focus)}</div>${renderRecordActions('schedule', a.id, studentId)}</div></div>`;
}

function renderProgramItem(a, studentId = selectedStudentId) {
  return `<div class="item metric-row record-item"><div><div style="font-weight:700">${escapeHtml(a.name)}</div><div class="muted">${escapeHtml(a.target)}</div></div><div class="record-item-side"><div class="progress-badge">${Number(a.done || 0)}%</div>${renderRecordActions('program', a.id, studentId)}</div></div>`;
}

function renderAttendanceItem(a, studentId = selectedStudentId) {
  return `<div class="item timeline-item record-item"><div class="timeline-dot"></div><div class="timeline-content"><div class="row"><div style="font-weight:700">${escapeHtml(a.status)}</div><div class="muted">${fmtDate(a.date)}</div></div><div class="muted" style="margin-top:8px">${escapeHtml(a.coachNote)}</div>${renderRecordActions('attendance', a.id, studentId)}</div></div>`;
}

function renderDevelopmentItem(a, studentId = selectedStudentId) {
  return `<div class="item timeline-item record-item"><div class="timeline-dot"></div><div class="timeline-content"><div class="row"><div style="font-weight:700">${escapeHtml(a.title)}</div><div class="muted">${fmtDate(a.date)}</div></div><div style="margin-top:8px">${escapeHtml(a.note)}</div>${renderRecordActions('development', a.id, studentId)}</div></div>`;
}

function renderRecordEditorModal() {
  if (!recordEditorState || !canManageStudentContent()) return '';
  const { type, studentId, recordId } = recordEditorState;
  const student = findStudentById(studentId);
  const record = findStudentRecord(studentId, type, recordId);
  if (!student || !record) return '';

  const modalBody = type === 'attendance'
    ? `<div class="stack"><div class="grid grid-2"><div><div class="label">Tanggal</div><input class="input" type="date" name="date" value="${escapeHtml(record.date || todayIso())}" required /></div><div><div class="label">Status</div><select class="select" name="status"><option ${record.status === 'Hadir' ? 'selected' : ''}>Hadir</option><option ${record.status === 'Izin' ? 'selected' : ''}>Izin</option><option ${record.status === 'Sakit' ? 'selected' : ''}>Sakit</option><option ${record.status === 'Absen' ? 'selected' : ''}>Absen</option></select></div></div><div><div class="label">Catatan coach</div><textarea class="textarea" name="coachNote" required>${escapeHtml(record.coachNote || '')}</textarea></div></div>`
    : type === 'schedule'
      ? `<div class="grid grid-2"><div><div class="label">Hari</div><input class="input" name="day" value="${escapeHtml(record.day || '')}" required /></div><div><div class="label">Jam</div><input class="input" name="time" value="${escapeHtml(record.time || '')}" required /></div><div><div class="label">Kolam</div><input class="input" name="pool" value="${escapeHtml(record.pool || '')}" required /></div><div><div class="label">Fokus</div><input class="input" name="focus" value="${escapeHtml(record.focus || '')}" required /></div></div>`
      : type === 'program'
        ? `<div class="stack"><div><div class="label">Nama program</div><input class="input" name="name" value="${escapeHtml(record.name || '')}" required /></div><div><div class="label">Target</div><input class="input" name="target" value="${escapeHtml(record.target || '')}" required /></div><div><div class="label">Progress (%)</div><input class="input" type="number" name="done" min="0" max="100" value="${Number(record.done || 0)}" required /></div></div>`
        : type === 'development'
          ? `<div class="stack"><div class="grid grid-2"><div><div class="label">Tanggal</div><input class="input" type="date" name="date" value="${escapeHtml(record.date || todayIso())}" required /></div><div><div class="label">Judul</div><input class="input" name="title" value="${escapeHtml(record.title || '')}" required /></div></div><div><div class="label">Catatan</div><textarea class="textarea" name="note" required>${escapeHtml(record.note || '')}</textarea></div></div>`
          : `<div class="stack"><div class="grid grid-2"><div><div class="label">Bulan</div><input class="input" name="month" value="${escapeHtml(record.month || '')}" required /></div><div><div class="label">Total pembayaran</div><input class="input" type="number" name="amount" min="1" value="${Number(record.amount || 0)}" required readonly /></div><div><div class="label">Status</div><select class="select" name="status"><option ${record.status === 'Lunas' ? 'selected' : ''}>Lunas</option><option ${record.status === 'Cicil' ? 'selected' : ''}>Cicil</option><option ${record.status === 'Menunggu' ? 'selected' : ''}>Menunggu</option></select></div><div><div class="label">Metode</div><input class="input" name="method" value="${escapeHtml(record.method || '')}" /></div></div><div class="grid grid-3"><div><div class="label">Bank transfer</div><input class="input" name="bankName" value="${escapeHtml(record.bankName || '')}" placeholder="BRI / BCA / Mandiri" /></div><div><div class="label">Nomor rekening</div><input class="input" name="bankAccountNumber" value="${escapeHtml(record.bankAccountNumber || '')}" placeholder="Nomor rekening" /></div><div><div class="label">Atas nama</div><input class="input" name="bankAccountName" value="${escapeHtml(record.bankAccountName || '')}" placeholder="Nama pemilik rekening" /></div></div><input type="hidden" name="invoiceItems" value='${escapeHtml(JSON.stringify(buildDefaultInvoiceItems(record)))}' /><div><div class="label">Rincian invoice</div>${renderInvoiceItemFields(buildDefaultInvoiceItems(record))}<div class="muted" style="margin-top:8px">Total invoice: <strong data-invoice-total-preview>${currency(record.amount || 0)}</strong></div></div><div class="record-modal-wide"><div class="label">Upload bukti baru (opsional)</div><input class="input" type="file" name="proofFile" accept="image/*,.pdf" /></div></div><div class="muted">Jika tidak upload ulang, bukti pembayaran lama tetap dipertahankan.</div>`;

  const titleMap = { attendance: 'Edit absensi', schedule: 'Edit jadwal', program: 'Edit program', development: 'Edit catatan perkembangan', payment: 'Edit pembayaran' };

  return `<div class="modal-backdrop" id="record-editor-backdrop"><div class="modal-card"><div class="section-title"><div><h3>${titleMap[type] || 'Edit data'}</h3><div class="muted">${escapeHtml(student.name)} • hanya admin dan coach yang dapat mengubah data ini.</div></div><button class="btn ghost small" type="button" id="close-record-editor-btn">Tutup</button></div><form id="record-editor-form" class="stack" data-record-type="${escapeHtml(type)}" data-record-student="${escapeHtml(studentId)}" data-record-id="${escapeHtml(String(recordId))}" novalidate>${modalBody}<div class="actions"><button class="btn" type="submit" data-busy-key="record-editor" data-busy-text="Menyimpan...">Simpan perubahan</button><button class="btn ghost" type="button" id="cancel-record-editor-btn">Batal</button></div></form></div></div>`;
}

function setBusy(key, value) {
  uiState.busyMap[key] = value;
  document.querySelectorAll(`[data-busy-key="${key}"]`).forEach((el) => {
    if (value) {
      el.dataset.originalText ||= el.textContent;
      el.textContent = el.dataset.busyText || 'Memproses...';
      el.disabled = true;
      el.classList.add('is-busy');
    } else {
      if (el.dataset.originalText) el.textContent = el.dataset.originalText;
      el.disabled = false;
      el.classList.remove('is-busy');
    }
  });
}


function getCurrentCoachProfile() {
  const user = appState.user || {};
  const coaches = appState.coaches || [];
  return coaches.find((coach) => {
    const sameId = user.coachId && String(coach.id) === String(user.coachId);
    const sameUserId = user.id && String(coach.id) === String(user.id);
    const sameUsername = user.username && String(coach.username || '').toLowerCase() === String(user.username).toLowerCase();
    const sameName = user.name && String(coach.name || '').trim().toLowerCase() === String(user.name).trim().toLowerCase();
    return sameId || sameUserId || sameUsername || sameName;
  }) || (currentRole === 'coach' ? user : null);
}

function isStudentOwnedByCurrentCoach(student) {
  if (currentRole !== 'coach') return true;
  const user = appState.user || {};
  const coach = getCurrentCoachProfile();
  const assignedIds = new Set([...(coach?.assignedStudentIds || []), ...(user.assignedStudentIds || [])].map((id) => String(id)));
  const studentId = String(student?.id || '');
  const studentCoach = String(student?.coach || '').trim().toLowerCase();
  const profileName = String(coach?.name || '').trim().toLowerCase();
  const userName = String(user.name || '').trim().toLowerCase();
  return Boolean((studentId && assignedIds.has(studentId)) || (profileName && studentCoach === profileName) || (userName && studentCoach === userName));
}

function getCoachOwnedStudents() {
  return (appState.students || []).filter((student) => isStudentOwnedByCurrentCoach(student));
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function todayDayName() {
  return ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'][new Date().getDay()];
}

function dayNameFromDate(dateValue = todayIso()) {
  const date = new Date(`${dateValue || todayIso()}T00:00:00`);
  if (Number.isNaN(date.getTime())) return todayDayName();
  return ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'][date.getDay()];
}

function getTodayCoachAgenda() {
  const day = todayDayName();
  return getVisibleStudents().flatMap((student) => (student.schedule || [])
    .filter((slot) => String(slot.day || '').toLowerCase() === day.toLowerCase())
    .map((slot) => ({ student, slot })))
    .sort((a, b) => String(a.slot.time || '').localeCompare(String(b.slot.time || '')));
}

function hasJournalToday(student) {
  const today = todayKey();
  return (student?.development || []).some((entry) => entry.date === today);
}

function getStudentsNeedingJournalToday() {
  const seen = new Set();
  return getTodayCoachAgenda()
    .filter(({ student }) => {
      if (seen.has(student.id) || hasJournalToday(student)) return false;
      seen.add(student.id);
      return true;
    })
    .map(({ student }) => student);
}

function getCoachFollowUpStudents() {
  return getVisibleStudents().filter((student) => attendanceRate(student) < 75 || avgProgress(student) < 50 || paymentFollowUp(student) === 'Tunggakan' || !hasJournalToday(student));
}

function getCoachEarningsForCurrentCoach(items = []) {
  if (currentRole !== 'coach') return items;
  const user = appState.user || {};
  const coach = getCurrentCoachProfile();
  const coachId = String(coach?.id || user.coachId || user.id || '');
  const coachName = String(coach?.name || user.name || '').trim().toLowerCase();
  return items.filter((item) => {
    const itemCoachId = String(item.coachId || item.coachID || '');
    const itemCoachName = String(item.coachName || item.name || '').trim().toLowerCase();
    return Boolean((coachId && itemCoachId === coachId) || (coachName && itemCoachName === coachName));
  });
}

function summarizeCoachEarningsForCurrentCoach(items = []) {
  const owned = getCoachEarningsForCurrentCoach(items);
  return owned.reduce((acc, item) => {
    const amount = Number(item.amount || 0);
    const paid = String(item.status || '').toLowerCase().includes('dibayar') && !String(item.status || '').toLowerCase().includes('belum');
    if (paid) { acc.paidTotal += amount; acc.paidCount += 1; }
    else { acc.pendingTotal += amount; acc.pendingCount += 1; }
    return acc;
  }, { pendingTotal: 0, paidTotal: 0, pendingCount: 0, paidCount: 0 });
}

function renderCoachTodayAgenda() {
  const agenda = getTodayCoachAgenda();
  return `<div class="card surface-card section-emphasis"><div class="section-title"><div><h3>Agenda hari ini</h3><div class="muted">Jadwal ${escapeHtml(todayDayName())} untuk murid binaan coach login.</div></div><div class="context-pill"><span>Total sesi</span><strong>${agenda.length}</strong></div></div><div class="list compact-list">${agenda.length ? agenda.map(({ student, slot }) => `<div class="item metric-row"><div><div style="font-weight:700">${escapeHtml(slot.time || '-')} · ${escapeHtml(student.name)}</div><div class="muted">${escapeHtml(student.level)} • ${escapeHtml(student.pool)}${slot.note ? ` • ${escapeHtml(slot.note)}` : ''}</div></div><div class="actions"><button class="btn ghost tiny" type="button" data-pick-student="${escapeHtml(student.id)}">Profil</button><button class="btn secondary tiny" type="button" data-coach-journal-student="${escapeHtml(student.id)}">Isi jurnal</button></div></div>`).join('') : '<div class="empty-mini">Tidak ada jadwal untuk hari ini.</div>'}</div></div>`;
}


function renderCoachJournalTodoPanel(limit = 6) {
  const items = getStudentsNeedingJournalToday().slice(0, limit);
  return `<div class="card surface-card coach-journal-todo-card"><div class="section-title"><div><h3>Jurnal belum diisi hari ini</h3><div class="muted">Murid berjadwal hari ini yang belum memiliki jurnal pada tanggal ${escapeHtml(fmtDate(todayIso()))}.</div></div><div class="context-pill"><span>Sisa jurnal</span><strong>${items.length}</strong></div></div><div class="coach-todo-list">${items.length ? items.map((student) => { const schedule = (student.schedule || []).find((item) => String(item.day || '').toLowerCase() === String(todayDayName()).toLowerCase()) || {}; return `<div class="coach-todo-row"><div><strong>${escapeHtml(student.name)}</strong><div class="muted">${escapeHtml(schedule.time || '-')} • ${escapeHtml(student.pool || '-')} • ${escapeHtml(student.level || '-')}</div></div><button class="btn secondary tiny" type="button" data-coach-journal-student="${escapeHtml(student.id)}">Isi jurnal</button></div>`; }).join('') : '<div class="empty-mini">Semua jurnal jadwal hari ini sudah terisi.</div>'}</div></div>`;
}

function renderCoachWeeklyWorkSummary() {
  const students = getVisibleStudents();
  const scheduleItems = students.flatMap((student) => (student.schedule || []).map((slot) => ({ student, slot })));
  const todayItems = scheduleItems.filter(({ slot }) => String(slot.day || '').toLowerCase() === String(todayDayName()).toLowerCase());
  const noSchedule = students.filter((student) => !(student.schedule || []).length).length;
  const dayCounts = WEEKLY_DAYS.map((day) => ({ day, count: scheduleItems.filter(({ slot }) => String(slot.day || '').toLowerCase() === day.toLowerCase()).length }));
  const busiest = dayCounts.sort((a, b) => b.count - a.count)[0] || { day: '-', count: 0 };
  const unavailable = getCoachUnavailableSlots(getCurrentCoachProfile()).length;
  return `<div class="card surface-card coach-weekly-summary-card"><div class="section-title"><div><h3>Ringkasan jadwal mingguan</h3><div class="muted">Ringkasan cepat agar coach tahu beban latihan, hari terpadat, dan slot yang perlu diperhatikan.</div></div></div><div class="coach-weekly-summary-grid"><div class="coach-weekly-stat"><span>Total sesi/minggu</span><strong>${scheduleItems.length}</strong><small>${students.length} murid binaan</small></div><div class="coach-weekly-stat"><span>Sesi hari ini</span><strong>${todayItems.length}</strong><small>${escapeHtml(todayDayName())}</small></div><div class="coach-weekly-stat"><span>Hari terpadat</span><strong>${escapeHtml(busiest.day)}</strong><small>${busiest.count} sesi</small></div><div class="coach-weekly-stat"><span>Perlu jadwal</span><strong>${noSchedule}</strong><small>${unavailable} slot ditutup</small></div></div></div>`;
}

function renderCoachStudentInsight(student) {
  if (!student) return '<div class="card surface-card"><div class="empty-mini">Pilih murid untuk melihat insight latihan.</div></div>';
  const packageInfo = packageSessionSummary(student);
  const latestJournal = (student.development || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
  const parsed = latestJournal ? parseJournalNote(latestJournal.note || '') : {};
  const nextSchedule = (student.schedule || [])[0];
  return `<div class="card surface-card coach-student-insight-card"><div class="section-title"><div><h3>Insight murid terpilih</h3><div class="muted">Konteks cepat sebelum atau sesudah latihan.</div></div><button class="btn secondary small" type="button" data-coach-journal-student="${escapeHtml(student.id)}">Isi jurnal</button></div><div class="coach-insight-grid"><div class="coach-insight-pill"><span>Sisa paket</span><strong>${packageInfo.hasTrackedPackage ? `${packageInfo.remaining}/${packageInfo.total}` : '-'}</strong></div><div class="coach-insight-pill"><span>Jadwal berikut</span><strong>${nextSchedule ? `${escapeHtml(nextSchedule.day)} ${escapeHtml(nextSchedule.time)}` : 'Belum ada'}</strong></div><div class="coach-insight-pill"><span>Jurnal terakhir</span><strong>${latestJournal ? escapeHtml(fmtDate(latestJournal.date)) : 'Belum ada'}</strong></div><div class="coach-insight-pill"><span>Pembayaran</span><strong>${escapeHtml(paymentFollowUp(student))}</strong></div></div><div class="journal-summary-card coach-latest-note"><div class="section-mini-label">Catatan terakhir</div><p>${escapeHtml(parsed.coachNote || parsed.summary || 'Belum ada catatan coach terakhir.')}</p></div></div>`;
}

function renderJournalTemplateChips() {
  const templates = [
    { label: 'Teknik membaik', material: 'Teknik dasar renang', progress: 'Baik', target: 'Pertahankan koordinasi gerakan dan latihan napas.', note: 'Teknik dasar mulai membaik. Murid terlihat lebih percaya diri dan mampu mengikuti instruksi latihan dengan baik.' },
    { label: 'Latihan napas', material: 'Breathing / pernapasan', progress: 'Perlu Latihan', target: 'Fokus latihan napas samping dan ritme gerakan.', note: 'Murid masih perlu latihan pernapasan agar lebih tenang dan stabil saat berenang. Tetap ada kemajuan dari sesi sebelumnya.' },
    { label: 'Percaya diri', material: 'Adaptasi air dan keberanian', progress: 'Baik', target: 'Tambah durasi latihan dan variasi gerakan.', note: 'Kepercayaan diri di air meningkat. Murid lebih berani mencoba instruksi baru dan mulai lebih nyaman selama sesi latihan.' },
    { label: 'Stamina', material: 'Stamina dan konsistensi', progress: 'Sangat Baik', target: 'Jaga konsistensi latihan dan tambah repetisi bertahap.', note: 'Stamina terlihat lebih baik. Murid mampu menyelesaikan latihan dengan ritme yang lebih stabil dan semangat.' },
  ];
  return `<div class="coach-template-panel"><div class="section-mini-label">Template cepat jurnal</div><div class="coach-template-list">${templates.map((item) => `<button class="quick-filter-chip coach-journal-template" type="button" data-template-material="${escapeHtml(item.material)}" data-template-progress="${escapeHtml(item.progress)}" data-template-target="${escapeHtml(item.target)}" data-template-note="${escapeHtml(item.note)}">${escapeHtml(item.label)}</button>`).join('')}</div></div>`;
}

function renderCoachFollowUpList(limit = 5) {
  const items = getCoachFollowUpStudents().slice(0, limit);
  return `<div class="card surface-card"><div class="section-title"><div><h3>Follow up murid</h3><div class="muted">Prioritas dibuat dari progress, kehadiran, pembayaran, dan jurnal hari ini.</div></div></div><div class="list compact-list">${items.length ? items.map((student) => {
    const reasons = [];
    if (attendanceRate(student) < 75) reasons.push('Kehadiran rendah');
    if (avgProgress(student) < 50) reasons.push('Progress rendah');
    if (paymentFollowUp(student) === 'Tunggakan') reasons.push('Tunggakan');
    if (!hasJournalToday(student)) reasons.push('Belum ada jurnal hari ini');
    return `<div class="item metric-row"><div><div style="font-weight:700">${escapeHtml(student.name)}</div><div class="muted">${reasons.map(escapeHtml).join(' • ')}</div></div><button class="btn ghost tiny" type="button" data-coach-journal-student="${escapeHtml(student.id)}">Buka jurnal</button></div>`;
  }).join('') : '<div class="empty-mini">Tidak ada follow up prioritas.</div>'}</div></div>`;
}

function renderCoachStudentQuickBadges(student) {
  const packageInfo = packageSessionSummary(student);
  const latestJournal = (student.development || [])[0];
  const nextSchedule = (student.schedule || [])[0];
  return `<div class="admin-student-item-meta coach-student-item-meta"><span class="admin-student-chip">${escapeHtml(getStudentCategoryMeta(student).label)}</span><span class="admin-student-chip">Progress ${avgProgress(student)}%</span><span class="admin-student-chip">${nextSchedule ? `${escapeHtml(nextSchedule.day)} ${escapeHtml(nextSchedule.time)}` : 'Belum ada jadwal'}</span><span class="admin-student-chip">${latestJournal ? `Jurnal ${escapeHtml(fmtDate(latestJournal.date))}` : 'Belum ada jurnal'}</span><span class="admin-student-chip">Paket ${packageInfo.hasTrackedPackage ? `${packageInfo.remaining}/${packageInfo.total}` : '-'}</span></div>`;
}

function renderCoachMiniReportGuide(student) {
  const latestJournal = (student?.development || [])[0];
  const parsed = latestJournal ? parseJournalNote(latestJournal.note || '') : {};
  const sampleName = student?.name || 'Murid terpilih';
  const material = parsed.material || parsed.focus || 'Materi latihan';
  const progress = parsed.progress || 'Baik';
  const coachNote = parsed.coachNote || parsed.summary || 'Tulis catatan singkat, jelas, dan mudah dipahami orang tua.';
  const target = parsed.plan || 'Tulis target latihan berikutnya.';
  const latestLabel = latestJournal ? `Contoh dari rapot terakhir • ${escapeHtml(fmtDate(latestJournal.date))}` : 'Preview format yang akan dilihat murid/orang tua';
  return `<div class="card surface-card forms-card secondary-form-card coach-report-guide"><div class="section-title"><div><h3>Format rapot di halaman murid</h3><div class="muted">${latestLabel}</div></div></div><div class="activity-card-entry mini-report-card"><div class="activity-entry-head"><div><div class="section-mini-label">Rapot latihan mini</div><strong>${escapeHtml(sampleName)}</strong><div class="muted">${escapeHtml(student?.coach || appState.user?.name || 'Coach')} • ${escapeHtml(fmtDate(todayIso()))}</div></div></div><div class="profile-grid compact mini-report-grid"><div class="meta-card"><div class="meta-label">Materi</div><div class="meta-value">${escapeHtml(material)}</div></div><div class="meta-card"><div class="meta-label">Perkembangan</div><div class="meta-value">${escapeHtml(progress)}</div></div></div><div class="journal-summary-card mini-report-note"><div class="section-mini-label">Catatan Coach</div><p>${escapeHtml(coachNote)}</p></div><div class="journal-summary-card mini-report-target"><div class="section-mini-label">Target Berikutnya</div><p>${escapeHtml(target)}</p></div></div><div class="inline-helper compact-helper"><span>Gunakan bahasa sederhana. Absensi tetap dikelola admin, jadi coach cukup fokus ke materi, perkembangan, catatan, dan target.</span></div></div>`;
}

function sortStudents(students) {
  const items = [...students];
  const sort = uiState.sort;
  items.sort((a, b) => {
    if (sort === 'name-asc') return a.name.localeCompare(b.name, 'id');
    if (sort === 'name-desc') return b.name.localeCompare(a.name, 'id');
    if (sort === 'join-desc') return (b.joinDate || '').localeCompare(a.joinDate || '');
    if (sort === 'progress-desc') return avgProgress(b) - avgProgress(a);
    if (sort === 'attendance-desc') return attendanceRate(b) - attendanceRate(a);
    if (sort === 'arrears-desc') return arrearsCount(b) - arrearsCount(a);
    return 0;
  });
  return items;
}

function getFilteredStudents() {
  const q = uiState.query.trim().toLowerCase();
  return (appState.students || []).filter((s) => {
    if (!isStudentOwnedByCurrentCoach(s)) return false;
    const category = getStudentCategoryMeta(s);
    const matchesQuery = !q || [s.name, s.parent, s.pool, s.coach, s.level, s.id, s.username, s.packageName, s.phone, category.label, category.description].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    const matchesStatus = uiState.status === 'Semua' || s.status === uiState.status;
    const matchesCoach = uiState.coach === 'Semua' || s.coach === uiState.coach;
    const matchesCategory = uiState.category === 'Semua' || category.key === uiState.category;
    const matchesFollowUp = uiState.followUp === 'Semua'
      || (uiState.followUp === 'Tunggakan' && paymentFollowUp(s) === 'Tunggakan')
      || (uiState.followUp === 'Lunas' && paymentFollowUp(s) === 'Lunas')
      || (uiState.followUp === 'Trial' && s.status === 'Trial')
      || (uiState.followUp === 'Progress Rendah' && avgProgress(s) < 50)
      || (uiState.followUp === 'Kehadiran Rendah' && attendanceRate(s) < 75);
    return matchesQuery && matchesStatus && matchesCoach && matchesCategory && matchesFollowUp;
  });
}

function getVisibleStudents() {
  return sortStudents(getFilteredStudents());
}

function getPaginatedStudents() {
  const visible = getVisibleStudents();
  const totalPages = Math.max(1, Math.ceil(visible.length / uiState.pageSize));
  if (uiState.page > totalPages) updateUiState({ page: totalPages });
  const start = (uiState.page - 1) * uiState.pageSize;
  return {
    items: visible.slice(start, start + uiState.pageSize),
    totalPages,
    totalItems: visible.length,
    start: visible.length ? start + 1 : 0,
    end: Math.min(start + uiState.pageSize, visible.length),
  };
}

function setDefaultSelection() {
  const visible = getVisibleStudents();
  if (!visible.length) {
    setSelectedStudentId(null);
    return;
  }
  if (!visible.some((s) => s.id === selectedStudentId)) setSelectedStudentId(visible[0].id);
}

function selectedStudent() {
  return (appState.students || []).find((s) => s.id === selectedStudentId) || getVisibleStudents()[0] || null;
}

function getSummaryMetrics() {
  const students = appState.students || [];
  const visible = getVisibleStudents();
  const payments = students.flatMap((s) => s.payments || []);
  const thisMonthRevenue = payments.filter((p) => p.status === 'Lunas' || p.status === 'Cicil').reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  const todayAttendance = students.flatMap((s) => s.attendance || []).filter((a) => a.date === today).length;
  const pendingPayments = students.filter((s) => paymentFollowUp(s) === 'Tunggakan').length;
  return { visibleCount: visible.length, totalCount: students.length, thisMonthRevenue, todayAttendance, pendingPayments };
}

function getDashboardChartData() {
  const students = appState.students || [];
  const revenueMap = {};
  const monthlyStatus = {};
  students.forEach((s) => {
    (s.payments || []).forEach((p) => {
      if (p.status === 'Lunas' || p.status === 'Cicil') revenueMap[p.month] = (revenueMap[p.month] || 0) + Number(p.amount || 0);
      if (!monthlyStatus[p.month]) monthlyStatus[p.month] = { lunas: 0, cicil: 0, menunggu: 0 };
      if (p.status === 'Lunas') monthlyStatus[p.month].lunas += 1;
      if (p.status === 'Cicil') monthlyStatus[p.month].cicil += 1;
      if (p.status === 'Menunggu') monthlyStatus[p.month].menunggu += 1;
    });
  });

  const revenueBars = Object.entries(revenueMap).slice(-6).map(([label, value]) => ({ label, value }));
  const maxRevenue = Math.max(...revenueBars.map((x) => x.value), 1);

  const statusMap = students.reduce((acc, s) => {
    acc[s.status || 'Unknown'] = (acc[s.status || 'Unknown'] || 0) + 1;
    return acc;
  }, {});
  const studentStatus = Object.entries(statusMap).map(([label, value]) => ({ label, value }));
  const maxStatus = Math.max(...studentStatus.map((x) => x.value), 1);

  const recentMonthly = Object.entries(monthlyStatus).slice(-4).map(([label, value]) => ({ label, ...value }));
  return { revenueBars, maxRevenue, studentStatus, maxStatus, recentMonthly };
}

const roleSections = {
  admin: ['overview', 'students', 'attendance', 'schedule', 'coaches', 'invoice'],
  coach: ['overview', 'students', 'journal', 'achievements', 'earnings'],
  finance: ['overview', 'transactions', 'coach-earnings'],
  student: ['overview', 'progress', 'achievements', 'schedule', 'billing'],
};

function roleKey() {
  return currentRole === 'admin' ? 'admin' : currentRole === 'coach' ? 'coach' : currentRole === 'finance' ? 'finance' : 'student';
}

function getActiveSection() {
  const sections = roleSections[roleKey()] || ['overview'];
  return sections.includes(uiState.activeSection) ? uiState.activeSection : sections[0];
}

function setActiveSection(section) {
  updateUiState({ activeSection: section, mobileMenuOpen: false });
}

function updateStudentListUi(patch = {}, { keepSelection = false } = {}) {
  updateUiState({ ...patch, page: 1 });
  if (!keepSelection) setDefaultSelection();
  render();
}

function jumpToSection(section) {
  setActiveSection(section);
  render();
  requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

function quickFilterOptions() {
  return [
    { label: 'Semua', value: 'Semua' },
    { label: 'Tunggakan', value: 'Tunggakan' },
    { label: 'Trial', value: 'Trial' },
    { label: 'Progress Rendah', value: 'Progress Rendah' },
    { label: 'Kehadiran Rendah', value: 'Kehadiran Rendah' },
  ];
}

function selectedStudentSnapshot() {
  const s = selectedStudent();
  if (!s) return null;
  const latestAttendance = (s.attendance || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
  const category = getStudentCategoryMeta(s);
  return {
    id: s.id,
    name: s.name,
    pool: s.pool || '',
    monthlyFee: Number(s.monthlyFee || 0),
    coach: s.coach || '',
    level: s.level || '',
    categoryKey: category.key,
    categoryLabel: category.label,
    categoryDescription: category.description,
    progress: avgProgress(s),
    attendanceRate: attendanceRate(s),
    latestAttendanceStatus: latestAttendance?.status || '-',
  };
}

function applySelectedStudentDefaults() {
  const student = selectedStudentSnapshot();
  if (!student) return;
  const paymentForm = $('#payment-form');
  if (paymentForm) {
    attachInvoiceItemsEvents(paymentForm);
    syncPaymentStudentContext();
  }
  const scheduleForm = $('#schedule-form');
  if (scheduleForm) {
    const poolInput = scheduleForm.querySelector('[name="pool"]');
    if (poolInput && !poolInput.value) poolInput.value = student.pool;
  }
  const attendanceForm = $('#attendance-form');
  if (attendanceForm) {
    const dateInput = attendanceForm.querySelector('[name="date"]');
    if (dateInput && !dateInput.value) dateInput.value = todayIso();
  }
  const journalForm = $('#journal-form');
  if (journalForm) {
    const dateInput = journalForm.querySelector('[name="date"]');
    if (dateInput && !dateInput.value) dateInput.value = todayIso();
  }
  const skillProgressForm = $('#skill-progress-form');
  if (skillProgressForm) {
    const dateInput = skillProgressForm.querySelector('[name="date"]');
    if (dateInput && !dateInput.value) dateInput.value = todayIso();
  }
  const addStudentForm = $('#add-student-form');
  if (addStudentForm) {
    const coachInput = addStudentForm.querySelector('[name="coach"]');
    if (coachInput && !coachInput.value) coachInput.value = student.coach;
  }
}

function renderSelectedStudentContext(mode = 'admin') {
  const student = selectedStudentSnapshot();
  if (!student) return `<div class="notice subtle"><strong>Belum ada murid dipilih.</strong><div class="muted" style="margin-top:6px">Pilih murid dari daftar dulu agar form bisa terisi lebih cepat.</div></div>`;
  const packageInfo = packageSessionSummary(selectedStudent() || {});
  const isJournalMode = mode === 'coach';
  const lastLabel = isJournalMode ? 'Sisa paket' : mode === 'attendance' ? 'Biaya bulanan' : 'Biaya bulanan';
  const lastValue = isJournalMode
    ? (packageInfo.hasTrackedPackage ? `${packageInfo.remaining} dari ${packageInfo.total} sesi` : '-')
    : (student.monthlyFee ? currency(student.monthlyFee) : '-');
  return `<div class="card surface-card quick-context-card"><div class="section-title"><div><h3>Murid aktif</h3><div class="muted">Form otomatis mengikuti murid yang sedang dipilih.</div></div><div class="actions"><button class="btn secondary small" type="button" id="prefill-selected-btn">Isi default</button><button class="btn ghost small" type="button" id="jump-students-btn">Ganti murid</button></div></div><div class="context-inline"><div class="context-pill"><span>Murid</span><strong>${escapeHtml(student.name)}</strong></div><div class="context-pill"><span>Coach</span><strong>${escapeHtml(student.coach || '-')}</strong></div><div class="context-pill"><span>Kategori</span><strong>${escapeHtml(student.categoryLabel)} • ${escapeHtml(student.categoryDescription)}</strong></div><div class="context-pill"><span>${lastLabel}</span><strong>${lastValue}</strong></div></div></div>`;
}

function auditQueryParams() {
  const params = new URLSearchParams();
  if (uiState.auditAction && uiState.auditAction !== 'Semua') params.set('action', uiState.auditAction.toLowerCase());
  if (uiState.auditRole && uiState.auditRole !== 'Semua') params.set('actorRole', uiState.auditRole.toLowerCase());
  if (uiState.auditEntity && uiState.auditEntity !== 'Semua') params.set('entityType', uiState.auditEntity.toLowerCase());
  if (uiState.auditSearch?.trim()) params.set('search', uiState.auditSearch.trim());
  params.set('limit', '50');
  return params.toString();
}

async function syncAuditLogs() {
  if (currentRole !== 'admin') return;
  const query = auditQueryParams();
  const data = await api(`/api/audit-logs${query ? `?${query}` : ''}`);
  setAppState({ ...appState, auditLogs: data.items || [] });
}

function triggerBlobDownload(blob, filename = 'download.bin') {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

async function downloadReport(type) {
  const params = new URLSearchParams({ type });
  if (type === 'audit') {
    const query = new URLSearchParams(auditQueryParams());
    for (const [key, value] of query.entries()) params.set(key, value);
  }
  const { blob, filename } = await apiBlobWithMeta(`/api/reports/export?${params.toString()}`);
  triggerBlobDownload(blob, filename || `report-${type}.csv`);
}

const FINANCE_REPORT_PRESETS = [
  { value: 'this-month', label: 'Bulan ini' },
  { value: '7d', label: '7 hari terakhir' },
  { value: '14d', label: '14 hari terakhir' },
  { value: '30d', label: '30 hari terakhir' },
  { value: '90d', label: '3 bulan terakhir' },
  { value: '180d', label: '6 bulan terakhir' },
  { value: '365d', label: '12 bulan terakhir' },
  { value: 'custom', label: 'Atur sendiri' },
];
const FINANCE_DEFAULT_CATEGORIES = ['Pendapatan kelas renang','Biaya sewa kolam','Gaji pelatih','Perlengkapan','Operasional'];
const FINANCE_PAYMENT_METHODS = ['Transfer Bank','Tunai','QRIS','E-Wallet','Kartu','Lainnya'];
function parseFinanceDate(value){if(!value)return null;const raw=String(value).trim();if(!raw)return null;const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw)?`${raw}T00:00:00`:raw);return Number.isNaN(date.getTime())?null:date;}
function startOfDate(date){const next=new Date(date);next.setHours(0,0,0,0);return next;} function endOfDate(date){const next=new Date(date);next.setHours(23,59,59,999);return next;} function shiftDays(date,amount){const next=new Date(date);next.setDate(next.getDate()+amount);return next;}
function monthKeyFromDate(value){const d=parseFinanceDate(value);return d?`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`:'';} function monthLabelFromKey(key){if(!/^\d{4}-\d{2}$/.test(String(key)))return key||'-';const [y,m]=key.split('-').map(Number);return new Date(y,m-1,1).toLocaleDateString('id-ID',{month:'long',year:'numeric'});} function currentMonthKey(){return monthKeyFromDate(new Date().toISOString().slice(0,10));}
function financeTransactionStatus(item={}){return item.status||item.paymentStatus||item.settlementStatus||'Lunas';} function financePaymentMethod(item={}){return item.paymentMethod||item.method||item.metodeBayar||'Transfer Bank';}
function getFinanceReportConfig(){return{range:uiState.financeReportRange||'this-month',format:uiState.financeReportFormat||'xlsx',startDate:uiState.financeReportStartDate||'',endDate:uiState.financeReportEndDate||'',month:uiState.financeFilterMonth||currentMonthKey(),category:uiState.financeFilterCategory||'Semua',paymentMethod:uiState.financeFilterPaymentMethod||'Semua'};}
function getFinanceReportRangeInfo(){const config=getFinanceReportConfig();if(config.range==='custom'){const start=parseFinanceDate(config.startDate);const end=parseFinanceDate(config.endDate);return{config,start:start?startOfDate(start):null,end:end?endOfDate(end):null,valid:Boolean(start&&end&&start<=end),label:start&&end?`${fmtDate(config.startDate)} - ${fmtDate(config.endDate)}`:'Pilih tanggal mulai dan akhir'};}if(config.range==='this-month'){const [y,m]=String(config.month||currentMonthKey()).split('-').map(Number);const start=new Date(y||new Date().getFullYear(),(m||new Date().getMonth()+1)-1,1);const end=new Date(start.getFullYear(),start.getMonth()+1,0);return{config,start:startOfDate(start),end:endOfDate(end),valid:true,label:monthLabelFromKey(config.month||currentMonthKey())};}const preset=FINANCE_REPORT_PRESETS.find((item)=>item.value===config.range);const daysMap={'7d':7,'14d':14,'30d':30,'90d':90,'180d':180,'365d':365};const totalDays=daysMap[config.range]||30;const today=new Date();return{config,start:startOfDate(shiftDays(today,-(totalDays-1))),end:endOfDate(today),valid:true,label:preset?.label||`${totalDays} hari terakhir`};}
function filterFinanceItemsByRange(items=[],type='transaction'){const range=getFinanceReportRangeInfo();if(!range.valid||!range.start||!range.end)return[];return(items||[]).filter((item)=>{const value=type==='coach'?(item.createdAt||item.paidAt||item.date):(item.date||item.createdAt);const date=parseFinanceDate(value);return date&&date>=range.start&&date<=range.end;});}
function financeCategories(){const set=new Set(FINANCE_DEFAULT_CATEGORIES);(financeData().transactions||[]).forEach((i)=>{if(i.category)set.add(i.category)});return Array.from(set);} function financePaymentMethods(){const set=new Set(FINANCE_PAYMENT_METHODS);(financeData().transactions||[]).forEach((i)=>set.add(financePaymentMethod(i)));return Array.from(set);}
function filteredFinanceTransactions(){const c=getFinanceReportConfig();const search=String(uiState.financeTransactionSearch||'').trim().toLowerCase();const statusFilter=uiState.financeFilterStatus||'Semua';return filterFinanceItemsByRange(financeData().transactions||[],'transaction').filter((i)=>{const status=financeTransactionStatus(i);const haystack=[i.description,i.category,i.type,financePaymentMethod(i),status,i.date,i.createdAt].map((v)=>String(v||'').toLowerCase()).join(' ');return(c.category==='Semua'||i.category===c.category)&&(c.paymentMethod==='Semua'||financePaymentMethod(i)===c.paymentMethod)&&(statusFilter==='Semua'||status===statusFilter)&&(!search||haystack.includes(search));});}
function getFinanceTransactionPageSize(){return Number(uiState.financeTransactionPageSize||10)||10;}
function getPaginatedFinanceTransactions(items=[]){const pageSize=getFinanceTransactionPageSize();const totalPages=Math.max(1,Math.ceil(items.length/pageSize));const page=Math.min(Math.max(1,Number(uiState.financeTransactionPage||1)||1),totalPages);const start=(page-1)*pageSize;return{page,pageSize,totalPages,total:items.length,items:items.slice(start,start+pageSize)};}
function coachNameFromId(coachId=''){const coach=(appState.coaches||[]).find((item)=>item.id===coachId);return coach?.name||'';}
function financeCoachFilterOptions(selected='Semua'){const fromCoaches=(appState.coaches||[]).map((coach)=>({id:coach.id,name:coach.name||coach.username||'Coach'}));const fromEarnings=(financeData().coachEarnings||[]).map((item)=>({id:item.coachId||item.coachName,name:item.coachName||coachNameFromId(item.coachId)||'Coach'}));const map=new Map();[...fromCoaches,...fromEarnings].forEach((item)=>{const id=String(item.id||item.name||'').trim();if(id&&!map.has(id))map.set(id,item.name||id);});return['<option value="Semua">Pilih semua coach</option>',...Array.from(map.entries()).map(([id,name])=>`<option value="${escapeHtml(id)}" ${selected===id?'selected':''}>${escapeHtml(name)}</option>`)].join('');}
function filterCoachEarningsByFinanceCoach(items=[]){const selected=uiState.financeCoachFilter||'Semua';if(selected==='Semua')return items;return(items||[]).filter((item)=>String(item.coachId||item.coachName||'')===String(selected));}
function filterCoachTotalsByFinanceCoach(items=[]){const selected=uiState.financeCoachFilter||'Semua';if(selected==='Semua')return items;return(items||[]).filter((item)=>String(item.coachId||item.coachName||'')===String(selected));}
function renderFinanceCoachPicker(){const selected=uiState.financeCoachFilter||'Semua';return`<div class="card surface-card finance-filter-card"><div class="section-title"><div><h3>Pilih coach untuk rekap</h3><div class="muted">Rekap dan riwayat di bawah hanya menampilkan coach yang dipilih, supaya tidak penuh oleh semua data sekaligus.</div></div></div><div class="finance-export-grid"><div class="filter-field"><div class="label">Nama coach</div><select class="select" id="finance-coach-filter">${financeCoachFilterOptions(selected)}</select></div></div></div>`;}
function summarizeFinanceRange(){const finance=financeData();const transactions=filteredFinanceTransactions();const coachEarnings=filterFinanceItemsByRange(finance.coachEarnings||[],'coach');const cashInTotal=transactions.filter((i)=>i.type==='Pendapatan').reduce((s,i)=>s+Number(i.amount||0),0);const cashOutTotal=transactions.filter((i)=>i.type==='Pengeluaran').reduce((s,i)=>s+Number(i.amount||0),0);const unpaid=transactions.filter((i)=>financeTransactionStatus(i)==='Belum Lunas');const studentReceivable=(appState.students||[]).flatMap((s)=>(s.payments||[])).filter((p)=>['Menunggu','Cicil','Belum Lunas'].includes(p.status));const coachPendingTotal=coachEarnings.filter((i)=>i.status!=='Dibayar').reduce((s,i)=>s+Number(i.amount||0),0);const coachPaidTotal=coachEarnings.filter((i)=>i.status==='Dibayar').reduce((s,i)=>s+Number(i.amount||0),0);const receivableTotal=unpaid.reduce((s,i)=>s+Number(i.amount||0),0)+studentReceivable.reduce((s,i)=>s+Number(i.remaining||i.amount||0),0)+coachPendingTotal;return{transactions,coachEarnings,cashInTotal,cashOutTotal,netCash:cashInTotal-cashOutTotal,coachPendingTotal,coachPaidTotal,receivableTotal,unpaidCount:unpaid.length+studentReceivable.length+coachEarnings.filter((i)=>i.status!=='Dibayar').length};}

function getFinanceReceivableItems(){
  const transactionItems=filteredFinanceTransactions().filter((item)=>financeTransactionStatus(item)==='Belum Lunas').map((item)=>({source:'Transaksi',name:item.description||item.category||'Transaksi belum lunas',date:item.date||item.createdAt,amount:Number(item.amount||0),status:financeTransactionStatus(item),caption:`${item.type||'-'} • ${financePaymentMethod(item)}`}));
  const paymentItems=(appState.students||[]).flatMap((student)=>(student.payments||[]).filter((payment)=>['Menunggu','Cicil','Belum Lunas'].includes(payment.status)).map((payment)=>({source:'Murid',name:student.name||'Murid',date:payment.date||payment.createdAt||student.joinDate,amount:Number(payment.remaining||payment.amount||0),status:payment.status,caption:`${payment.month||'Pembayaran'} • ${payment.method||'Metode belum diisi'}`})));
  const coachItems=filterFinanceItemsByRange(financeData().coachEarnings||[],'coach').filter((item)=>item.status!=='Dibayar').map((item)=>({source:'Coach',name:item.coachName||coachNameFromId(item.coachId)||'Coach',date:item.createdAt||item.date,amount:Number(item.amount||0),status:item.status||'Belum Dibayar',caption:item.month||item.notes||'Pendapatan coach'}));
  return [...transactionItems,...paymentItems,...coachItems].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
function renderFinanceCategoryBreakdown(){
  const tx=filteredFinanceTransactions();
  const categories={};
  tx.forEach((item)=>{const key=item.category||'Lainnya';categories[key]||={income:0,expense:0,count:0};if(item.type==='Pendapatan')categories[key].income+=Number(item.amount||0);if(item.type==='Pengeluaran')categories[key].expense+=Number(item.amount||0);categories[key].count+=1;});
  const rows=Object.entries(categories).map(([label,value])=>({label,...value,net:value.income-value.expense})).sort((a,b)=>Math.abs(b.income+b.expense)-Math.abs(a.income+a.expense)).slice(0,8);
  if(!rows.length)return `<div class="card surface-card"><div class="empty-mini">Belum ada rekap kategori pada filter ini.</div></div>`;
  return `<div class="card surface-card finance-category-breakdown"><div class="section-title"><div><h3>Rekap kategori pemasukan & pengeluaran</h3><div class="muted">Membantu melihat sumber uang terbesar dan biaya terbesar dalam periode yang dipilih.</div></div></div><div class="finance-table-wrap"><table class="finance-table"><thead><tr><th>Kategori</th><th>Pemasukan</th><th>Pengeluaran</th><th>Net</th><th>Transaksi</th></tr></thead><tbody>${rows.map((r)=>`<tr><td><strong>${escapeHtml(r.label)}</strong></td><td class="amount paid">${currency(r.income)}</td><td class="amount pending">${currency(r.expense)}</td><td class="amount">${currency(r.net)}</td><td>${r.count}</td></tr>`).join('')}</tbody></table></div></div>`;
}
function summarizeCurrentMonthFinance(){const month=currentMonthKey();const transactions=(financeData().transactions||[]).filter((i)=>monthKeyFromDate(i.date||i.createdAt)===month);const cashInTotal=transactions.filter((i)=>i.type==='Pendapatan').reduce((s,i)=>s+Number(i.amount||0),0);const cashOutTotal=transactions.filter((i)=>i.type==='Pengeluaran').reduce((s,i)=>s+Number(i.amount||0),0);return{transactions,cashInTotal,cashOutTotal,netCash:cashInTotal-cashOutTotal,count:transactions.length};}
function financeMonthlySeries(limit=6){const map={};(financeData().transactions||[]).forEach((i)=>{const key=monthKeyFromDate(i.date||i.createdAt);if(!key)return;map[key]||={label:monthLabelFromKey(key),income:0,expense:0,net:0};if(i.type==='Pendapatan')map[key].income+=Number(i.amount||0);if(i.type==='Pengeluaran')map[key].expense+=Number(i.amount||0);map[key].net=map[key].income-map[key].expense;});return Object.entries(map).sort(([a],[b])=>a.localeCompare(b)).slice(-limit).map(([,v])=>v);}
function financeCategorySeries(){const map={};filteredFinanceTransactions().filter((i)=>i.type==='Pengeluaran').forEach((i)=>{const key=i.category||'Lainnya';map[key]=(map[key]||0)+Number(i.amount||0);});return Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([label,value])=>({label,value}));}
function renderMiniBarChart(rows=[],keys=[{key:'income',label:'Pemasukan'},{key:'expense',label:'Pengeluaran'}]){const max=Math.max(...rows.flatMap((r)=>keys.map((k)=>Math.abs(Number(r[k.key]||0)))),1);if(!rows.length)return'<div class="empty-mini">Belum ada data grafik.</div>';return`<div class="finance-chart-bars">${rows.map((r)=>`<div class="finance-chart-row"><div class="finance-chart-label">${escapeHtml(r.label)}</div><div class="finance-chart-stack">${keys.map((k)=>`<div class="finance-chart-bar ${escapeHtml(k.key)}" style="width:${Math.max(3,Math.round(Math.abs(Number(r[k.key]||0))/max*100))}%"><span>${escapeHtml(k.label)} ${currency(r[k.key]||0)}</span></div>`).join('')}</div></div>`).join('')}</div>`;}
function renderCategoryChart(){const rows=financeCategorySeries();const max=Math.max(...rows.map((r)=>r.value),1);if(!rows.length)return'<div class="empty-mini">Belum ada pengeluaran pada filter ini.</div>';return`<div class="finance-category-chart">${rows.map((r)=>`<div class="finance-category-row"><div><strong>${escapeHtml(r.label)}</strong><span>${currency(r.value)}</span></div><div class="finance-category-track"><span style="width:${Math.max(4,Math.round(r.value/max*100))}%"></span></div></div>`).join('')}</div>`;}
function financeReportQueryString(formatOverride=''){const{range,format,startDate,endDate,month,category,paymentMethod}=getFinanceReportConfig();const params=new URLSearchParams({range,format:formatOverride||format||'xlsx'});if(range==='this-month'&&month)params.set('month',month);if(range==='custom'){if(startDate)params.set('startDate',startDate);if(endDate)params.set('endDate',endDate);}if(category&&category!=='Semua')params.set('category',category);if(paymentMethod&&paymentMethod!=='Semua')params.set('paymentMethod',paymentMethod);return params.toString();}
async function downloadFinanceReport(formatOverride=''){const range=getFinanceReportRangeInfo();if(range.config.range==='custom'&&!range.valid)throw new Error('Lengkapi tanggal mulai dan akhir terlebih dulu');const format=formatOverride||range.config.format||'xlsx';const{blob,filename}=await apiBlobWithMeta(`/api/finance/export?${financeReportQueryString(format)}`);triggerBlobDownload(blob,filename||`laporan-keuangan-swimbangar.${format}`);}
function renderFinanceExportStat(label,value,caption=''){return`<div class="finance-export-stat"><span>${escapeHtml(label)}</span><strong>${currency(value||0)}</strong>${caption?`<small>${escapeHtml(caption)}</small>`:''}</div>`;}
function renderFinanceFilters(options={}){const compact=Boolean(options.compact);const c=getFinanceReportConfig();const preset=FINANCE_REPORT_PRESETS.map((i)=>`<option value="${i.value}" ${i.value===c.range?'selected':''}>${i.label}</option>`).join('');const cats=['Semua',...financeCategories()].map((v)=>`<option value="${escapeHtml(v)}" ${c.category===v?'selected':''}>${escapeHtml(v)}</option>`).join('');const methods=['Semua',...financePaymentMethods()].map((v)=>`<option value="${escapeHtml(v)}" ${c.paymentMethod===v?'selected':''}>${escapeHtml(v)}</option>`).join('');return`<div class="card surface-card finance-filter-card ${compact?'finance-filter-card-compact':''}"><div class="section-title"><div><h3>${compact?'Periode ringkasan':'Filter transaksi'}</h3><div class="muted">${compact?'Pilih periode utama saja agar ringkasan tetap ringan.':'Gunakan kategori dan metode bayar untuk mencari transaksi detail.'}</div></div></div><div class="finance-export-grid ${compact?'finance-filter-grid-compact':''}"><div class="filter-field"><div class="label">Periode</div><select class="select" id="finance-report-range">${preset}</select></div><div class="filter-field ${c.range==='this-month'?'':'hidden'}"><div class="label">Bulan</div><input class="input" type="month" id="finance-filter-month" value="${escapeHtml(c.month)}" /></div><div class="filter-field ${c.range==='custom'?'':'hidden'}"><div class="label">Tanggal mulai</div><input class="input" type="date" id="finance-report-start" value="${escapeHtml(c.startDate)}" /></div><div class="filter-field ${c.range==='custom'?'':'hidden'}"><div class="label">Tanggal akhir</div><input class="input" type="date" id="finance-report-end" value="${escapeHtml(c.endDate)}" /></div>${compact?'':`<div class="filter-field"><div class="label">Kategori</div><select class="select" id="finance-filter-category">${cats}</select></div><div class="filter-field"><div class="label">Metode bayar</div><select class="select" id="finance-filter-payment-method">${methods}</select></div>`}</div></div>`;}
function renderFinanceExportPanel(){const range=getFinanceReportRangeInfo();const summary=summarizeFinanceRange();return`<div class="card surface-card finance-export-card finance-export-card-compact"><div><h3>Aksi cepat</h3><div class="muted">Periode: ${escapeHtml(range.label)} • ${summary.transactions.length} transaksi tercakup</div></div><div class="finance-export-actions finance-report-action-row"><button class="btn" type="button" id="download-finance-excel-btn">Export Excel</button><button class="btn secondary" type="button" id="export-finance-pdf-btn">Export PDF</button></div></div>`;}
function renderFinanceDashboardCards(){const current=summarizeCurrentMonthFinance();const range=summarizeFinanceRange();return`<div class="finance-summary-grid finance-summary-grid-clean finance-summary-grid-primary"><div class="finance-summary-card income"><span>Pemasukan</span><strong>${currency(current.cashInTotal)}</strong><small>${current.count} transaksi bulan ini</small></div><div class="finance-summary-card expense"><span>Pengeluaran</span><strong>${currency(range.cashOutTotal)}</strong><small>Sesuai periode aktif</small></div><div class="finance-summary-card net"><span>Laba bersih</span><strong>${currency(range.netCash)}</strong><small>Pemasukan - pengeluaran</small></div><div class="finance-summary-card receivable"><span>Piutang</span><strong>${currency(range.receivableTotal)}</strong><small>${range.unpaidCount} item perlu follow-up</small></div></div>`;}
function renderFinanceCharts(){const monthly=financeMonthlySeries();return`<div class="finance-chart-grid finance-chart-grid-single"><div class="card surface-card finance-chart-card"><div class="section-title"><div><h3>Pemasukan vs pengeluaran</h3><div class="muted">Satu grafik utama agar ringkasan mudah dibaca.</div></div></div>${renderMiniBarChart(monthly)}</div></div>`;}
function renderFinanceOptionalDetails(){return`<details class="card surface-card finance-optional-details"><summary><span>Detail tambahan</span><small>Kategori pengeluaran dan rekap bulanan</small></summary><div class="stack">${renderFinanceCategoryBreakdown()}${renderMonthlyRecap()}</div></details>`;}
function renderFinanceCoachSummaryCards(){const range=summarizeFinanceRange();return`<div class="finance-summary-grid finance-summary-grid-clean finance-summary-grid-coach"><div class="finance-summary-card coach-payroll pending"><span>Gaji belum dibayar</span><strong>${currency(range.coachPendingTotal)}</strong><small>Perlu diproses finance</small></div><div class="finance-summary-card coach-payroll paid"><span>Gaji sudah dibayar</span><strong>${currency(range.coachPaidTotal)}</strong><small>Sudah masuk pengeluaran</small></div></div>`;}

function renderFinanceHealthPanel(){const summary=summarizeFinanceRange();const cashRatio=summary.cashInTotal>0?Math.round((summary.cashOutTotal/summary.cashInTotal)*100):0;const risk=cashRatio>=80?'Tinggi':cashRatio>=55?'Sedang':'Sehat';const avgTransaction=summary.transactions.length?Math.round((summary.cashInTotal+summary.cashOutTotal)/summary.transactions.length):0;return`<div class="finance-health-grid finance-health-grid-clean"><div class="card surface-card finance-health-card finance-health-card-wide"><div class="section-title"><div><h3>Kontrol kesehatan kas</h3><div class="muted">Pantau rasio biaya, kas bersih, dan aktivitas transaksi.</div></div><span class="finance-risk-badge ${risk==='Sehat'?'green':risk==='Sedang'?'yellow':'red'}">${risk}</span></div><div class="finance-health-metrics finance-health-metrics-clean"><div><span>Rasio biaya</span><strong>${cashRatio}%</strong><small>Pengeluaran dibanding pemasukan</small></div><div><span>Kas bersih</span><strong>${currency(summary.netCash)}</strong><small>Sesuai filter laporan</small></div><div><span>Rata-rata transaksi</span><strong>${currency(avgTransaction)}</strong><small>Dari ${summary.transactions.length} transaksi</small></div></div></div></div>`;}
function renderFinanceTableTools(total=0,pageInfo={page:1,totalPages:1,pageSize:10}){const statusOptions=['Semua','Lunas','Belum Lunas','Cicil','Menunggu'].map((v)=>`<option value="${escapeHtml(v)}" ${((uiState.financeFilterStatus||'Semua')===v)?'selected':''}>${escapeHtml(v)}</option>`).join('');const sizeOptions=[10,25,50].map((v)=>`<option value="${v}" ${Number(pageInfo.pageSize||10)===v?'selected':''}>${v} data</option>`).join('');return`<div class="finance-table-tools"><div class="finance-table-search"><div class="label">Cari riwayat transaksi</div><input class="input" id="finance-transaction-search" value="${escapeHtml(uiState.financeTransactionSearch||'')}" placeholder="Cari keterangan, kategori, metode..." /></div><div><div class="label">Status</div><select class="select" id="finance-filter-status">${statusOptions}</select></div><div><div class="label">Tampilkan</div><select class="select" id="finance-page-size">${sizeOptions}</select></div><div class="finance-table-count"><span>${total}</span><small>total data</small></div><div class="finance-scroll-actions"><button class="btn ghost small" type="button" id="finance-page-prev" ${pageInfo.page<=1?'disabled':''}>Sebelumnya</button><span class="badge">Hal. ${pageInfo.page} / ${pageInfo.totalPages}</span><button class="btn secondary small" type="button" id="finance-page-next" ${pageInfo.page>=pageInfo.totalPages?'disabled':''}>Berikutnya</button></div></div>`;}

function financeStatusBadge(item={}){const status=financeTransactionStatus(item);return`<div class="finance-status-pair"><span class="finance-badge ${item.type==='Pendapatan'?'green':'red'}">${escapeHtml(item.type||'-')}</span><span class="finance-badge ${status==='Belum Lunas'?'yellow':'blue'}">${escapeHtml(status)}</span></div>`;}
function renderFinanceTransactionTable(items=[]){const pageInfo=getPaginatedFinanceTransactions(items);const tools=renderFinanceTableTools(items.length,pageInfo);if(!items.length)return`${tools}<div class="empty-mini">Belum ada transaksi pada filter ini.</div>`;return`${tools}<div class="finance-table-wrap finance-history-scroll" id="finance-history-scroll"><table class="finance-table"><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th>Tipe</th><th>Metode bayar</th><th>Nominal</th><th>Status</th><th></th></tr></thead><tbody>${pageInfo.items.map((item)=>`<tr><td>${fmtDate(item.date||item.createdAt||todayIso())}</td><td><strong>${escapeHtml(item.description||'-')}</strong>${item.locked?'<small>Otomatis dari pembayaran coach</small>':''}</td><td>${escapeHtml(item.category||'-')}</td><td><span class="finance-badge ${item.type==='Pendapatan'?'income':'expense'}">${escapeHtml(item.type||'-')}</span></td><td>${escapeHtml(financePaymentMethod(item))}</td><td class="amount">${currency(item.amount||0)}</td><td>${financeStatusBadge(item)}</td><td>${item.locked?'<span class="badge">Otomatis</span>':`<button class="btn danger tiny" type="button" data-finance-transaction-delete="${escapeHtml(item.id)}">Hapus</button>`}</td></tr>`).join('')}</tbody></table></div><div class="muted" style="margin-top:10px">Menampilkan ${pageInfo.items.length} dari ${pageInfo.total} transaksi. Gunakan filter, pencarian, dan pagination agar data tidak menumpuk ke bawah.</div>`;}
function renderMonthlyRecap(){const s=summarizeFinanceRange();const rows=FINANCE_DEFAULT_CATEGORIES.map((cat)=>({cat,value:s.transactions.filter((i)=>i.category===cat).reduce((sum,i)=>sum+Number(i.amount||0),0)}));return`<div class="card surface-card"><div class="section-title"><div><h3>Bagian rekap bulanan</h3><div class="muted">Pendapatan kelas renang, biaya sewa kolam, gaji pelatih, perlengkapan, operasional, dan laba bersih.</div></div></div><div class="finance-recap-grid">${rows.map((r)=>`<div class="finance-recap-item"><span>${escapeHtml(r.cat)}</span><strong>${currency(r.value)}</strong></div>`).join('')}<div class="finance-recap-item net"><span>Laba bersih</span><strong>${currency(s.netCash)}</strong></div></div></div>`;}
function printFinanceReport(){const range=getFinanceReportRangeInfo();const s=summarizeFinanceRange();const rows=s.transactions.map((i)=>`<tr><td>${fmtDate(i.date||i.createdAt)}</td><td>${escapeHtml(i.description||'-')}</td><td>${escapeHtml(i.category||'-')}</td><td>${escapeHtml(i.type||'-')}</td><td>${escapeHtml(financePaymentMethod(i))}</td><td>${currency(i.amount||0)}</td><td>${escapeHtml(financeTransactionStatus(i))}</td></tr>`).join('');const html=`<!doctype html><html><head><title>Keuangan SwimBangar</title><style>body{font-family:Arial,sans-serif;padding:32px;color:#0f172a}h1{margin:0 0 8px}.meta{color:#64748b;margin-bottom:24px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:24px}.card{border:1px solid #e2e8f0;border-radius:14px;padding:14px}.card span{display:block;color:#64748b;font-size:12px}.card strong{font-size:18px}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #e2e8f0;padding:10px;text-align:left;font-size:12px}th{background:#f8fafc}</style></head><body><h1>Keuangan SwimBangar</h1><div class="meta">Periode: ${escapeHtml(range.label)}<br>Dibuat oleh: Admin / Finance<br>Tanggal cetak: ${new Date().toLocaleString('id-ID')}</div><div class="grid"><div class="card"><span>Total pemasukan</span><strong>${currency(s.cashInTotal)}</strong></div><div class="card"><span>Total pengeluaran</span><strong>${currency(s.cashOutTotal)}</strong></div><div class="card"><span>Laba bersih</span><strong>${currency(s.netCash)}</strong></div></div><h2>Rekap bulanan</h2><p>Pendapatan kelas renang, biaya sewa kolam, gaji pelatih, perlengkapan, operasional, dan laba bersih.</p><h2>Tabel transaksi</h2><table><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th>Tipe</th><th>Metode bayar</th><th>Nominal</th><th>Status</th></tr></thead><tbody>${rows||'<tr><td colspan="7">Belum ada transaksi</td></tr>'}</tbody></table></body></html>`;const win=window.open('','_blank');if(!win)return toast('Popup diblokir. Izinkan popup untuk mencetak laporan.','error');win.document.write(html);win.document.close();win.focus();setTimeout(()=>win.print(),300);}

async function bootstrap(showToastMessage = false) {
  if (!token) return render();
  try {
    setLoading(true);
    render();
    const data = await api('/api/bootstrap');
    setCurrentRole(data.session.role);
    setAppState(data);
    if (data.session.role === 'admin') {
      await syncAuditLogs();
    }
    setDefaultSelection();
    if (showToastMessage) toast('Data terbaru berhasil dimuat');
  } catch {
    resetSessionState();
  } finally {
    setLoading(false);
    render();
  }
}

function renderFilterBar() {
  const coachOptions = ['Semua', ...new Set((appState.students || []).map((s) => s.coach).filter(Boolean))];
  const statusOptions = ['Semua', ...new Set((appState.students || []).map((s) => s.status).filter(Boolean))];
  const categoryOptions = [
    { value: 'Semua', label: 'Semua kategori' },
    ...Object.entries(STUDENT_CATEGORY_RULES).map(([value, item]) => ({ value, label: `${item.label} · ${item.description}` }))
  ];
  const followUpOptions = quickFilterOptions();
  const visibleCount = getVisibleStudents().length;
  const advancedOpen = Boolean(uiState.adminFiltersExpanded);
  const sortOptions = `
    <option value="name-asc" ${uiState.sort === 'name-asc' ? 'selected' : ''}>Nama A-Z</option>
    <option value="name-desc" ${uiState.sort === 'name-desc' ? 'selected' : ''}>Nama Z-A</option>
    <option value="join-desc" ${uiState.sort === 'join-desc' ? 'selected' : ''}>Terbaru bergabung</option>
    <option value="attendance-desc" ${uiState.sort === 'attendance-desc' ? 'selected' : ''}>Kehadiran tertinggi</option>
    <option value="progress-desc" ${uiState.sort === 'progress-desc' ? 'selected' : ''}>Progress tertinggi</option>
    <option value="arrears-desc" ${uiState.sort === 'arrears-desc' ? 'selected' : ''}>Tunggakan terbanyak</option>`;
  const pageSizeOptions = `
    <option value="4" ${uiState.pageSize === 4 ? 'selected' : ''}>4 / halaman</option>
    <option value="6" ${uiState.pageSize === 6 ? 'selected' : ''}>6 / halaman</option>
    <option value="8" ${uiState.pageSize === 8 ? 'selected' : ''}>8 / halaman</option>
    <option value="12" ${uiState.pageSize === 12 ? 'selected' : ''}>12 / halaman</option>`;

  if (currentRole === 'admin') {
    return `<div class="stack functional-filter-shell compact-filter-shell admin-filter-shell admin-filter-shell-slim"><div class="admin-filter-primary-grid slim"><div class="filter-field filter-field-search"><div class="label">Cari murid</div><div class="search-wrap"><input id="student-search" class="input" placeholder="Cari nama, coach, paket, kolam..." value="${escapeHtml(uiState.query)}" /></div></div><div class="filter-field"><div class="label">Status</div><select id="status-filter" class="select">${statusOptions.map((v) => `<option ${uiState.status === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select></div><div class="filter-field"><div class="label">Coach</div><select id="coach-filter" class="select">${coachOptions.map((v) => `<option ${uiState.coach === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select></div><div class="admin-filter-count-pill"><strong>${visibleCount}</strong><span>murid</span></div></div><div class="admin-filter-summary-row slim"><div class="quick-filter-row admin-quick-filter-row slim">${followUpOptions.map((item) => `<button class="quick-filter-chip compact ${uiState.followUp === item.value ? 'active' : ''}" type="button" data-followup-filter="${escapeHtml(item.value)}">${escapeHtml(item.label)}</button>`).join('')}</div><div class="admin-filter-actions slim"><button class="btn ghost small" type="button" id="toggle-advanced-filter-btn">${advancedOpen ? 'Tutup filter' : 'Filter lain'}</button><button class="btn ghost small" id="clear-filter-btn">Reset</button></div></div><div class="advanced-filter-panel ${advancedOpen ? 'open' : 'hidden'}"><div class="admin-advanced-filter-grid"><div class="filter-field"><div class="label">Kategori</div><select id="category-filter" class="select">${categoryOptions.map((item) => `<option value="${escapeHtml(item.value)}" ${uiState.category === item.value ? 'selected' : ''}>${escapeHtml(item.label)}</option>`).join('')}</select></div><div class="filter-field"><div class="label">Urutan</div><select id="sort-filter" class="select">${sortOptions}</select></div><div class="filter-field"><div class="label">Data</div><select id="page-size-filter" class="select">${pageSizeOptions}</select></div></div></div></div>`;
  }

  return `<div class="stack functional-filter-shell compact-filter-shell coach-filter-shell"><div class="coach-filter-grid"><div class="filter-field filter-field-search coach-filter-search"><div class="label">Cari murid</div><div class="search-wrap"><input id="student-search" class="input" placeholder="Cari nama murid atau jadwal latihan..." value="${escapeHtml(uiState.query)}" /></div></div><div class="filter-field"><div class="label">Status</div><select id="status-filter" class="select">${statusOptions.map((v) => `<option ${uiState.status === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select></div><div class="filter-field"><div class="label">Urutan</div><select id="sort-filter" class="select"><option value="name-asc" ${uiState.sort === 'name-asc' ? 'selected' : ''}>Nama A-Z</option><option value="name-desc" ${uiState.sort === 'name-desc' ? 'selected' : ''}>Nama Z-A</option><option value="join-desc" ${uiState.sort === 'join-desc' ? 'selected' : ''}>Terbaru bergabung</option><option value="attendance-desc" ${uiState.sort === 'attendance-desc' ? 'selected' : ''}>Kehadiran tertinggi</option><option value="progress-desc" ${uiState.sort === 'progress-desc' ? 'selected' : ''}>Progress tertinggi</option></select></div><div class="filter-field"><div class="label">Data</div><select id="page-size-filter" class="select"><option value="4" ${uiState.pageSize === 4 ? 'selected' : ''}>4 / halaman</option><option value="6" ${uiState.pageSize === 6 ? 'selected' : ''}>6 / halaman</option><option value="8" ${uiState.pageSize === 8 ? 'selected' : ''}>8 / halaman</option><option value="12" ${uiState.pageSize === 12 ? 'selected' : ''}>12 / halaman</option></select></div><div class="coach-filter-actions"><button class="btn ghost" id="clear-filter-btn">Reset</button></div></div><div class="coach-filter-summary muted"><strong>${visibleCount}</strong> murid cocok</div></div>`;
}


function renderCoachScheduleSummary(student, limit = 2) {
  const schedules = (student?.schedule || []).slice(0, limit);
  if (!schedules.length) return '<span class="admin-student-chip">Belum ada jadwal</span>';
  return schedules.map((item) => `<span class="admin-student-chip">${escapeHtml(item.day)} • ${escapeHtml(item.time)}</span>`).join('');
}

function renderStudentList(clickAttr) {
  const page = getPaginatedStudents();
  if (!page.totalItems) return `<div class="empty-state admin-empty-state"><div class="empty-emoji">🔎</div><h3>Tidak ada data yang cocok</h3><p class="muted">Coba ubah kata kunci atau filter yang dipilih.</p><button class="btn ghost small" type="button" id="clear-filter-empty-btn">Reset filter</button></div>`;
  return `<div class="stack"><div class="list admin-student-list compact-admin-student-list">${page.items.map((s) => {
    const category = getStudentCategoryMeta(s);
    const coachMeta = currentRole === 'coach'
      ? renderCoachStudentQuickBadges(s)
      : '';
    const defaultMeta = `<div class="admin-student-compact-meta"><span>${escapeHtml(category.label)}</span><span>${escapeHtml(s.coach || '-')}</span><span>${escapeHtml(s.pool || '-')}</span><strong>${escapeHtml(paymentFollowUp(s))}</strong></div>`;
    return `<button class="item admin-student-item compact ${selectedStudentId === s.id ? 'active' : ''}" ${clickAttr}="${s.id}" type="button"><div class="admin-student-item-main compact"><div class="admin-student-item-top compact"><div class="admin-student-identity compact"><div class="admin-student-name">${escapeHtml(s.name)}</div><div class="admin-student-subline">${escapeHtml(s.level || '-')} • ${escapeHtml(category.label)} • ${escapeHtml(s.pool || '-')}</div></div><div class="admin-student-status compact">${pill(s.status)}</div></div>${currentRole === 'coach' ? coachMeta : defaultMeta}</div></button>`;
  }).join('')}</div>${renderPaginationBar({ page: uiState.page, totalPages: page.totalPages, totalItems: page.totalItems, start: page.start, end: page.end })}</div>`;
}


function renderFunctionalGroup(title, subtitle, cards, extraClass = '') {
  return `<div class="card surface-card dashboard-group ${extraClass}"><div class="section-title"><div><h3>${escapeHtml(title)}</h3><div class="muted">${escapeHtml(subtitle)}</div></div></div><div class="dashboard-action-grid">${cards.join('')}</div></div>`;
}

function renderActionInfoCard({ eyebrow = '', title, description, meta = '', tone = 'default' }) {
  return `<article class="dashboard-action-card tone-${escapeHtml(tone)}"><div class="dashboard-action-eyebrow">${escapeHtml(eyebrow)}</div><h4>${escapeHtml(title)}</h4><p>${escapeHtml(description)}</p>${meta ? `<div class="dashboard-action-meta">${meta}</div>` : ''}</article>`;
}


function hasStudentScheduleToday(student) {
  const todayName = todayDayName();
  return (student?.schedule || []).some((item) => String(item.day || '').toLowerCase() === String(todayName || '').toLowerCase());
}

function hasStudentAttendanceOnDate(student, date = todayIso()) {
  return (student?.attendance || []).some((item) => item.date === date);
}

function getAdminPriorityData() {
  const students = appState.students || [];
  const today = todayIso();
  const scheduledToday = students.filter(hasStudentScheduleToday);
  const attendanceTodo = scheduledToday.filter((student) => !hasStudentAttendanceOnDate(student, today));
  const unpaid = students.filter((student) => paymentFollowUp(student) === 'Tunggakan');
  const lowPackage = students.filter((student) => {
    const summary = packageSessionSummary(student);
    return summary.hasTrackedPackage && summary.remaining <= 1;
  });
  const noSchedule = students.filter((student) => !(student.schedule || []).length);
  return { scheduledToday, attendanceTodo, unpaid, lowPackage, noSchedule };
}

function renderAdminActionCenter() {
  const data = getAdminPriorityData();
  const cards = [
    { label: 'Belum diabsen hari ini', value: data.attendanceTodo.length, hint: `${data.scheduledToday.length} murid punya jadwal ${todayDayName()}`, target: 'attendance', tone: 'green' },
    { label: 'Tunggakan aktif', value: data.unpaid.length, hint: 'Perlu follow-up pembayaran', target: 'students', tab: 'payment', tone: 'amber' },
    { label: 'Paket hampir habis', value: data.lowPackage.length, hint: 'Sisa paket 0-1 sesi', target: 'students', tone: 'purple' },
    { label: 'Belum punya jadwal', value: data.noSchedule.length, hint: 'Perlu dijadwalkan coach', target: 'schedule', tone: 'blue' },
  ];
  return `<div class="card surface-card admin-action-center"><div class="section-title"><div><div class="section-kicker">Prioritas hari ini</div><h3>Tugas Hari Ini</h3><div class="muted">Tugas harian yang paling perlu dicek admin ditampilkan lebih dulu agar operasional lebih cepat.</div></div><div class="actions"><button class="btn small" type="button" data-admin-jump="attendance">Catat absensi</button><button class="btn ghost small" type="button" data-admin-jump="students" data-admin-tab-target="payment">Follow up bayar</button></div></div><div class="admin-action-center-grid">${cards.map((item) => `<button class="admin-priority-card tone-${escapeHtml(item.tone)}" type="button" data-admin-jump="${escapeHtml(item.target)}" ${item.tab ? `data-admin-tab-target="${escapeHtml(item.tab)}"` : ''}><span>${escapeHtml(item.label)}</span><strong>${item.value}</strong><small>${escapeHtml(item.hint)}</small></button>`).join('')}</div></div>`;
}

function renderAdminStudentQuickActions(student) {
  if (!student) return '';
  const summary = packageSessionSummary(student);
  const latestPayment = (student.payments || [])[0];
  const latestSchedule = (student.schedule || [])[0];
  return `<div class="card surface-card admin-student-quick-panel"><div class="section-title"><div><div class="section-kicker">Aksi murid terpilih</div><h3>${escapeHtml(student.name)}</h3><div class="muted">Tombol cepat untuk pekerjaan admin paling umum tanpa mencari ulang murid.</div></div>${pill(paymentFollowUp(student))}</div><div class="admin-quick-action-grid"><button class="admin-quick-action" type="button" data-admin-jump="students" data-admin-tab-target="payment"><span>Bayar / Invoice</span><strong>${latestPayment ? escapeHtml(latestPayment.month || 'Pembayaran terakhir') : 'Belum ada data'}</strong></button><button class="admin-quick-action" type="button" data-admin-jump="attendance"><span>Absensi</span><strong>${hasStudentAttendanceOnDate(student) ? 'Sudah diabsen hari ini' : 'Catat hari ini'}</strong></button><button class="admin-quick-action" type="button" data-admin-jump="schedule"><span>Jadwal</span><strong>${latestSchedule ? `${escapeHtml(latestSchedule.day)} ${escapeHtml(latestSchedule.time)}` : 'Belum ada jadwal'}</strong></button><button class="admin-quick-action" type="button" data-admin-jump="students"><span>Paket</span><strong>${summary.hasTrackedPackage ? `${summary.remaining}/${summary.total} sesi` : '-'}</strong></button></div></div>`;
}

function getAdminAttendanceDate() {
  return uiState.adminAttendanceDate || todayIso();
}

function getAdminAttendanceCoachFilter() {
  const coaches = appState.coaches || [];
  const current = uiState.adminAttendanceCoachId;
  if (current && current !== 'Semua') return current;
  return coaches[0]?.id || 'Semua';
}

function buildAttendanceSessionGroups(dateValue = getAdminAttendanceDate()) {
  const targetDay = dayNameFromDate(dateValue);
  const coachFilter = getAdminAttendanceCoachFilter();
  const groups = new Map();
  (appState.students || []).forEach((student) => {
    if (coachFilter !== 'Semua') {
      const coach = (appState.coaches || []).find((item) => String(item.id) === String(coachFilter));
      const coachName = String(coach?.name || '').toLowerCase();
      const assigned = (coach?.assignedStudentIds || []).map(String).includes(String(student.id));
      if (!assigned && String(student.coach || '').toLowerCase() !== coachName) return;
    }
    (student.schedule || []).filter((slot) => String(slot.day || '').toLowerCase() === String(targetDay).toLowerCase()).forEach((slot) => {
      const category = getStudentCategoryMeta(student);
      const pool = slot.pool || student.pool || '-';
      const coachName = student.coach || '-';
      const key = `${slot.time || '-'}|${pool}|${coachName}|${category.key}`;
      if (!groups.has(key)) groups.set(key, { time: slot.time || '-', pool, coachName, category, focus: slot.focus || 'Latihan renang', students: [] });
      groups.get(key).students.push({ student, slot });
    });
  });
  return [...groups.values()].sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
}

function renderAdminAttendanceWorkspace() {
  const dateValue = getAdminAttendanceDate();
  const targetDay = dayNameFromDate(dateValue);
  const coachFilter = getAdminAttendanceCoachFilter();
  const groups = buildAttendanceSessionGroups(dateValue);
  const flatRows = groups.flatMap((group) => group.students.map(({ student }) => ({ group, student })));
  const doneCount = flatRows.filter(({ student }) => hasStudentAttendanceOnDate(student, dateValue)).length;
  const coachOptions = (appState.coaches || []).length ? (appState.coaches || []).map((coach) => `<option value="${escapeHtml(coach.id)}" ${String(coachFilter) === String(coach.id) ? 'selected' : ''}>${escapeHtml(coach.name || coach.username || 'Coach')}</option>`).join('') : '<option value="Semua">Belum ada coach</option>';
  const statusButtons = (student) => ['Hadir','Izin','Sakit','Absen'].map((status) => `<button class="btn ghost tiny admin-attendance-status-btn" type="button" data-quick-attendance-student="${escapeHtml(student.id)}" data-quick-attendance-status="${status}" data-quick-attendance-date="${escapeHtml(dateValue)}">${status}</button>`).join('');
  const sessionRows = flatRows.length ? flatRows.map(({ group, student }) => {
    const attendance = (student.attendance || []).find((item) => item.date === dateValue);
    const category = getStudentCategoryMeta(student);
    return `<tr><td><strong>${escapeHtml(group.time)}</strong></td><td><strong>${escapeHtml(student.name)}</strong><div class="muted mobile-only-meta">${escapeHtml(category.label)} • ${escapeHtml(group.pool)}</div></td><td><span class="student-category-tag category-${escapeHtml(category.key)}">${escapeHtml(category.label)}</span></td><td>${escapeHtml(group.pool)}</td><td class="admin-attendance-action-cell">${attendance ? `<span class="student-category-tag category-${escapeHtml(category.key)}">${escapeHtml(attendance.status)}</span>` : statusButtons(student)}</td></tr>`;
  }).join('') : `<tr><td colspan="5">Tidak ada jadwal untuk coach/tanggal ini.</td></tr>`;
  return `<div class="admin-attendance-workspace admin-attendance-workspace-compact"><div class="card surface-card admin-quick-attendance-card admin-attendance-compact-card"><div class="section-title compact-title"><div><div class="section-kicker">Absensi admin</div><h3>Absensi berdasarkan coach</h3><div class="muted">Pilih coach, lalu daftar murid sesuai jadwal langsung muncul beserta jam dan lokasi. Klik status untuk menyimpan absensi.</div></div><span class="badge dark">${doneCount}/${flatRows.length} selesai</span></div><div class="weekly-schedule-quick-form weekly-global-action-form admin-attendance-filter-row"><div><div class="label">Tanggal</div><input class="input" type="date" id="admin-attendance-date" value="${escapeHtml(dateValue)}" /></div><div><div class="label">Coach</div><select class="select" id="admin-attendance-coach">${coachOptions}</select></div><div class="context-pill"><span>Hari</span><strong>${escapeHtml(targetDay)}</strong></div><div class="context-pill"><span>Murid</span><strong>${flatRows.length}</strong></div></div><div class="student-table-wrap admin-attendance-table-wrap"><table class="student-compact-table admin-attendance-compact-table"><thead><tr><th>Jam</th><th>Murid</th><th>Paket</th><th>Lokasi</th><th>Status</th></tr></thead><tbody>${sessionRows}</tbody></table></div></div></div>`;
}

function renderQuickAttendancePanel() {
  return renderAdminAttendanceWorkspace();
}

function renderCoachWorkloadSummary() {
  const students = appState.students || [];
  const coaches = appState.coaches || [];
  if (!coaches.length) return '';
  const pageSize = 6;
  const totalItems = coaches.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, Number(uiState.adminCoachWorkloadPage || 1)), totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const visibleCoaches = coaches.slice(startIndex, startIndex + pageSize);
  const startLabel = totalItems ? startIndex + 1 : 0;
  const endLabel = Math.min(startIndex + visibleCoaches.length, totalItems);
  const pagination = totalItems > pageSize ? `<div class="pagination-bar compact admin-workload-pagination"><button class="btn ghost tiny" type="button" data-admin-workload-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>Sebelumnya</button><span>Menampilkan ${startLabel}-${endLabel} dari ${totalItems} coach • Halaman ${currentPage} dari ${totalPages}</span><button class="btn ghost tiny" type="button" data-admin-workload-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Berikutnya</button></div>` : '';
  return `<div class="card surface-card admin-coach-workload admin-coach-workload-compact admin-coach-workload-slim"><div class="section-title compact-title slim-title"><div><div class="section-kicker">Beban coach</div><h3>Ringkasan jadwal & murid coach</h3><div class="muted admin-workload-mini-legend">M = murid binaan · J = jadwal/minggu · H = jadwal hari ini · B = belum dijadwalkan</div></div><span class="badge dark">${startLabel}-${endLabel}/${totalItems}</span></div><div class="admin-coach-workload-list admin-coach-workload-list-slim">${visibleCoaches.map((coach) => { const assigned = students.filter((student) => student.coach === coach.name || (coach.assignedStudentIds || []).includes(student.id)); const scheduleCount = assigned.reduce((total, student) => total + (student.schedule || []).length, 0); const todayCount = assigned.reduce((total, student) => total + (student.schedule || []).filter((slot) => String(slot.day || '').toLowerCase() === String(todayDayName()).toLowerCase()).length, 0); const noSchedule = assigned.filter((student) => !(student.schedule || []).length).length; return `<div class="admin-coach-workload-row admin-coach-workload-row-slim"><strong title="Coach">${escapeHtml(coach.name)}</strong><div class="admin-workload-chip-row"><span title="Murid binaan">M ${assigned.length}</span><span title="Jadwal per minggu">J ${scheduleCount}</span><span title="Jadwal hari ini">H ${todayCount}</span><span title="Belum dijadwalkan">B ${noSchedule}</span></div></div>`; }).join('')}</div>${pagination}</div>`;
}

function renderAdminOverview() {
  return `<section class="section-panel stack">
    ${renderAdminActionCenter()}
    ${renderRecentAlerts()}
  </section>`;
}


function renderCoachOverview() {
  const s = selectedStudent();
  const summary = getSummaryMetrics();
  const agenda = getTodayCoachAgenda();
  const needsJournal = getStudentsNeedingJournalToday();
  return `<section class="section-panel stack">
    <div class="dashboard-group-grid admin-overview-minimal-grid">
      ${renderActionInfoCard({ eyebrow: 'Murid binaan', title: 'Murid aktif saya', description: 'Hanya murid yang tertaut dengan akun coach login.', meta: `<strong>${summary.visibleCount} murid</strong><span>Data coach lain tidak ditampilkan</span>`, tone: 'blue' })}
      ${renderActionInfoCard({ eyebrow: 'Agenda', title: 'Sesi hari ini', description: `Jadwal latihan untuk hari ${todayDayName()}.`, meta: `<strong>${agenda.length} sesi</strong><span>Siap diisi jurnal</span>`, tone: 'green' })}
      ${renderActionInfoCard({ eyebrow: 'Jurnal', title: 'Belum isi jurnal', description: 'Murid yang punya jadwal hari ini tetapi belum ada jurnal hari ini.', meta: `<strong>${needsJournal.length} murid</strong><span>Prioritas input catatan</span>`, tone: 'purple' })}
    </div>
    <div class="grid grid-2 analytics-grid simple-analytics-grid">
      ${renderCoachTodayAgenda()}
      ${renderCoachJournalTodoPanel(6)}
    </div>
    <div class="card surface-card">
      <div class="section-title"><div><h3>Ringkasan murid terpilih</h3><div class="muted">Gunakan sebagai konteks cepat sebelum mengisi jurnal. Absensi tetap dikelola admin.</div></div></div>
      ${s ? `<div class="quick-grid"><div class="quick-chip"><span>Murid</span><strong>${escapeHtml(s.name)}</strong></div><div class="quick-chip"><span>Kehadiran</span><strong>${attendanceRate(s)}%</strong></div><div class="quick-chip"><span>Progress</span><strong>${avgProgress(s)}%</strong></div><div class="quick-chip"><span>Jadwal</span><strong>${(s.schedule || []).length}</strong></div></div>` : '<div class="empty-mini">Belum ada murid dipilih.</div>'}
    </div>
  </section>`;
}

function renderOverviewCards(s) {
  const summary = getSummaryMetrics();
  const spotlight = s ? `${escapeHtml(s.name)} · ${escapeHtml(s.level)}` : 'Belum ada murid dipilih';
  return `
    <div class="grid grid-4 kpi-grid">
      <div class="card stat stat-modern">
        <div class="stat-head"><span class="stat-icon">👥</span><span class="muted">Murid Terlihat</span></div>
        <div class="value">${summary.visibleCount}</div>
        <div class="muted stat-sub">Dari total ${summary.totalCount} murid aktif di sistem</div>
      </div>
      <div class="card stat stat-modern">
        <div class="stat-head"><span class="stat-icon">✅</span><span class="muted">Kehadiran</span></div>
        <div class="value">${attendanceRate(s)}%</div>
        <div class="muted stat-sub">Fokus saat ini: ${spotlight}</div>
      </div>
      <div class="card stat stat-modern">
        <div class="stat-head"><span class="stat-icon">💰</span><span class="muted">Pendapatan</span></div>
        <div class="value">${currency(summary.thisMonthRevenue)}</div>
        <div class="muted stat-sub">Akumulasi pembayaran berstatus lunas atau cicil</div>
      </div>
      <div class="card stat stat-modern">
        <div class="stat-head"><span class="stat-icon">🔔</span><span class="muted">Butuh Follow Up</span></div>
        <div class="value">${summary.pendingPayments}</div>
        <div class="muted stat-sub">Murid dengan tagihan aktif yang perlu ditindaklanjuti</div>
      </div>
    </div>`;
}

function renderAuditLogs() {
  const logs = appState.auditLogs || [];
  const actionOptions = ['Semua', 'login', 'logout', 'create', 'update', 'delete', 'reset', 'migrate', 'seed'];
  const roleOptions = ['Semua', 'admin', 'coach', 'student', 'system'];
  const entityOptions = ['Semua', 'student', 'attendance', 'schedule', 'program', 'development', 'payment', 'session', 'system'];
  return `<div class="card surface-card"><div class="section-title"><div><h3>Audit log terbaru</h3><div class="muted">Pantau aktivitas login, perubahan data, dan tindakan penting.</div></div><button class="btn secondary small" data-export="audit">Export audit</button></div><div class="toolbar toolbar-secondary"><input id="audit-search" class="input" placeholder="Cari entity id atau detail lalu tekan Enter..." value="${escapeHtml(uiState.auditSearch || '')}" /><select id="audit-action-filter" class="select">${actionOptions.map((v) => `<option ${uiState.auditAction === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select><select id="audit-role-filter" class="select">${roleOptions.map((v) => `<option ${uiState.auditRole === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select><select id="audit-entity-filter" class="select">${entityOptions.map((v) => `<option ${uiState.auditEntity === v ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select><button class="btn ghost small" id="audit-reset-btn">Reset</button></div><div class="list compact-list timeline-list">${logs.length ? logs.map((item) => `<div class="item timeline-item"><div class="timeline-dot"></div><div><div class="row"><div><strong>${escapeHtml(item.action)}</strong> <span class="muted">${escapeHtml(item.entityType)}</span></div><div class="muted">${fmtDate(item.createdAt)}</div></div><div class="muted" style="margin-top:6px">${escapeHtml(item.actorRole || 'system')} • ${escapeHtml(item.entityId || '-')}</div><div class="muted" style="margin-top:8px">${escapeHtml(JSON.stringify(item.details || {}))}</div></div></div>`).join('') : '<div class="empty-mini">Belum ada aktivitas.</div>'}</div></div>`;
}

function renderStorageCard() {
  const storage = appState.meta?.storage || '-';
  const security = appState.meta?.security || '-';
  const audit = appState.meta?.audit || '-';
  return `<div class="card surface-card"><div class="section-title"><div><h3>Fondasi aplikasi</h3><div class="muted">Status teknis yang aktif saat ini.</div></div></div><div class="stack"><div class="meta-card"><div class="meta-label">Storage</div><div class="meta-value">${escapeHtml(storage)}</div></div><div class="meta-card"><div class="meta-label">Keamanan</div><div class="meta-value">${escapeHtml(security)}</div></div><div class="meta-card"><div class="meta-label">Audit</div><div class="meta-value">${escapeHtml(audit)}</div></div></div></div>`;
}

function renderDashboardCharts() {
  const { revenueBars, maxRevenue, studentStatus, maxStatus, recentMonthly } = getDashboardChartData();
  return `<div class="grid grid-2 analytics-grid simple-analytics-grid"><div class="card surface-card"><div class="section-title"><div><h3>Grafik pemasukan</h3><div class="muted">Enam periode pembayaran terakhir.</div></div><button class="btn secondary small" data-export="payments">Export pembayaran</button></div><div class="chart-list">${revenueBars.length ? revenueBars.map((item) => `<div class="chart-row"><div class="chart-label">${escapeHtml(item.label)}</div><div class="chart-track"><div class="chart-bar" style="width:${Math.max(10, Math.round((item.value / maxRevenue) * 100))}%"></div></div><div class="chart-value">${currency(item.value)}</div></div>`).join('') : '<div class="empty-mini">Belum ada data pembayaran.</div>'}</div></div><div class="card surface-card"><div class="section-title"><div><h3>Komposisi murid</h3><div class="muted">Distribusi status murid aktif yang paling perlu dipantau.</div></div><button class="btn ghost small" data-export="students">Export murid</button></div><div class="chart-list">${studentStatus.length ? studentStatus.map((item) => `<div class="chart-row"><div class="chart-label">${escapeHtml(item.label)}</div><div class="chart-track soft"><div class="chart-bar alt" style="width:${Math.max(12, Math.round((item.value / maxStatus) * 100))}%"></div></div><div class="chart-value">${item.value} murid</div></div>`).join('') : '<div class="empty-mini">Belum ada data murid.</div>'}</div>${recentMonthly.length ? `<div class="divider"></div><div class="stack compact-stack">${recentMonthly.map((item) => `<div class="item metric-row compact-row"><div><div style="font-weight:700">${escapeHtml(item.label)}</div><div class="meta-row"><span>Lunas ${item.lunas}</span><span>Cicil ${item.cicil}</span><span>Menunggu ${item.menunggu}</span></div></div><div class="stack-mini"><span class="badge">${item.lunas + item.cicil + item.menunggu}</span></div></div>`).join('')}</div>` : ''}</div></div>`;
}

function renderRecentAlerts() {
  const items = (appState.students || []).flatMap((s) => (s.notifications || []).slice(0, 2).map((n) => ({ ...n, studentName: s.name }))).slice(0, 4);
  if (!items.length) return `<div class="card surface-card"><div class="section-title"><div><h3>Tindak lanjut terbaru</h3><div class="muted">Belum ada notifikasi penting.</div></div></div><div class="empty-mini">Semua pembaruan akan muncul di sini.</div></div>`;
  return `<div class="card surface-card"><div class="section-title"><div><h3>Tindak lanjut terbaru</h3><div class="muted">Ringkasan singkat agar admin cepat menentukan prioritas.</div></div></div><div class="list">${items.map((n) => `<div class="item alert-item"><div class="row"><div style="font-weight:700">${escapeHtml(n.type)}</div><div class="muted">${escapeHtml(n.studentName)}</div></div><div class="muted" style="margin-top:8px">${escapeHtml(n.message)}</div></div>`).join('')}</div></div>`;
}

function renderStudentActions(s) {
  if (!canManageSelectedStudent() || !s) return '';
  const coachMode = currentRole === 'coach';
  const category = getStudentCategoryMeta(s);
  return `<div class="management-stack"><div class="card surface-card management-header-card"><div class="section-title"><div><h3>Kelola data murid</h3><div class="muted">${coachMode ? 'Coach dapat memperbarui data inti murid binaan tanpa membuat area detail terasa terlalu panjang.' : 'Area kelola murid dibuat terpisah agar edit data tidak menumpuk di bawah detail utama.'}</div></div><div class="actions"><button class="btn secondary small" id="edit-student-btn">Edit Murid</button><button class="btn danger small" id="delete-student-btn" data-busy-key="delete-student" data-busy-text="Menghapus...">Hapus Murid</button></div></div><div id="student-action-hint" class="muted">Gunakan tombol edit atau hapus. Form edit dibuka di panel terpisah di bawah kartu ini.</div></div><div class="card surface-card management-form-card"><form id="edit-student-form" class="stack hidden" novalidate><div class="grid grid-2"><div><div class="label">Username</div><input class="input" name="username" value="${escapeHtml(s.username || '')}" required minlength="3" ${coachMode ? 'readonly' : ''} /></div>${coachMode ? `<input type="hidden" name="password" value="" />` : `<div><div class="label">Password baru (opsional)</div><input class="input" name="password" placeholder="Kosongkan jika tidak diubah" minlength="6" /></div>`}<div><div class="label">Nama</div><input class="input" name="name" value="${escapeHtml(s.name)}" required /></div><div><div class="label">Level</div><input class="input" name="level" value="${escapeHtml(s.level)}" required /></div><div><div class="label">Kategori Umur</div><select class="select" name="ageCategory" ${coachMode ? 'disabled' : ''}>${renderAgeCategoryOptions(s.ageCategory)}</select>${coachMode ? `<input type="hidden" name="ageCategory" value="${escapeHtml(getStudentAgeCategoryMeta(s).key)}" />` : ''}<div class="muted">Kategori umur hanya menjadi data profil murid, tidak menentukan target capaian.</div></div><div><div class="label">Coach</div>${coachMode ? `<input class="input" name="coach" value="${escapeHtml(s.coach)}" required readonly />` : `<select class="select" name="coach" required><option value="">Pilih coach</option>${renderCoachOptions(s.coach)}</select>`}</div><div><div class="label">Kategori Murid</div><select class="select" name="trainingCategory" ${coachMode ? 'disabled' : ''}>${renderStudentCategoryOptions(category.key)}</select>${coachMode ? `<input type="hidden" name="trainingCategory" value="${escapeHtml(category.key)}" />` : ''}<div class="muted" data-training-category-helper>${escapeHtml(category.label)}: ${escapeHtml(category.description)}</div></div><div><div class="label">Status</div><select class="select" name="status"><option ${s.status === 'Aktif' ? 'selected' : ''}>Aktif</option><option ${s.status === 'Trial' ? 'selected' : ''}>Trial</option><option ${s.status === 'Nonaktif' ? 'selected' : ''}>Nonaktif</option></select></div><div><div class="label">Orang Tua</div><input class="input" name="parent" value="${escapeHtml(s.parent)}" /></div><div><div class="label">No. HP</div><input class="input" name="phone" value="${escapeHtml(s.phone)}" /></div><div><div class="label">Kolam</div><input class="input" name="pool" value="${escapeHtml(s.pool)}" /></div><div><div class="label">Jumlah Paket</div>${renderPackageSessionInput(parseStudentPackageSessionTotal(s))}<div class="muted" data-package-helper>Paket aktif: ${escapeHtml(buildPackageLabel(category.key, parseStudentPackageSessionTotal(s)))} • Sisa paket di halaman murid akan berkurang otomatis saat absensi Hadir diinput.</div><input type="hidden" name="packageName" value="${escapeHtml(buildPackageLabel(category.key, parseStudentPackageSessionTotal(s)))}" /></div><div><div class="label">Biaya Bulanan</div><input class="input" type="number" name="monthlyFee" min="0" value="${Number(s.monthlyFee || 0)}" /></div><div><div class="label">Alamat</div><input class="input" name="address" value="${escapeHtml(s.address)}" /></div></div><div><div class="label">Catatan</div><textarea class="textarea" name="notes">${escapeHtml(s.notes || '')}</textarea></div><div class="actions"><button class="btn" type="submit" data-busy-key="edit-student" data-busy-text="Menyimpan...">Simpan Perubahan</button><button class="btn ghost" type="button" id="cancel-edit-student-btn">Batal</button></div></form><div class="muted management-placeholder">Klik Edit Murid untuk membuka form pembaruan data.</div></div></div>`;
}

function renderPaymentItem(a, studentId = selectedStudentId) {
  const proof = a.proofDataUrl ? `<a class="link-mini" href="${a.proofDataUrl}" download="${escapeHtml(a.proofName || 'bukti-pembayaran')}">Lihat bukti</a>` : '';
  const canLoadInvoice = Boolean(studentId && a?.id);
  const invoiceView = canLoadInvoice ? `<button class="link-mini link-button" type="button" data-invoice-view data-invoice-student="${escapeHtml(studentId)}" data-invoice-payment="${escapeHtml(String(a.id))}">Lihat invoice</button>` : '';
  const invoiceDownload = canLoadInvoice ? `<button class="link-mini link-button" type="button" data-invoice-download data-invoice-student="${escapeHtml(studentId)}" data-invoice-payment="${escapeHtml(String(a.id))}" data-invoice-month="${escapeHtml(a.month || 'pembayaran')}">Download invoice</button>` : '';
  const links = [proof, invoiceView, invoiceDownload].filter(Boolean).join('<span class="muted">•</span>');
  return `<div class="item payment-item record-item"><div><div style="font-weight:700">${escapeHtml(a.month)}</div><div class="muted">${currency(a.amount)} • ${escapeHtml(a.method)}</div>${links ? `<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">${links}</div>` : ''}</div><div class="record-item-side"><div class="stack-mini" style="align-items:flex-end">${pill(a.status)}</div>${renderRecordActions('payment', a.id, studentId)}</div></div>`;
}


function renderStudentDetail(s) {
  if (!s) return `<div class="card surface-card"><div class="empty-state"><div class="empty-emoji">🏊</div><h3>Pilih murid untuk melihat detail</h3><p class="muted">Daftar akan tampil saat ada data yang cocok dengan filter.</p></div></div>`;
  const attendanceItems = (s.attendance || []).slice(0, 3).map((a) => renderAttendanceItem(a, s.id)).join('');
  const developmentItems = (s.development || []).slice(0, 3).map((a) => renderDevelopmentItem(a, s.id)).join('');
  const recentItems = `${attendanceItems}${developmentItems}` || '<div class="empty-mini">Belum ada riwayat.</div>';
  const category = getStudentCategoryMeta(s);
  return `<div class="stack"><div class="card hero student-hero"><div class="stack"><div class="hero-topline"><span class="badge dark">${escapeHtml(s.level)}</span>${pill(s.status)}</div><h2 style="font-size:34px">${escapeHtml(s.name)}</h2><p>${escapeHtml(s.pool)} • ${escapeHtml(s.coach)} • Paket ${escapeHtml(s.packageName)}</p><div class="quick-grid"><div class="quick-chip"><span>Status</span><strong>${escapeHtml(s.status)}</strong></div><div class="quick-chip"><span>Kategori</span><strong>${escapeHtml(category.label)}</strong></div><div class="quick-chip"><span>Umur</span><strong>${escapeHtml(getStudentAgeCategoryMeta(s).range)}</strong></div><div class="quick-chip"><span>Rasio</span><strong>${escapeHtml(category.description)}</strong></div><div class="quick-chip"><span>Kehadiran</span><strong>${attendanceRate(s)}%</strong></div><div class="quick-chip"><span>Progress</span><strong>${avgProgress(s)}%</strong></div></div><div class="actions"><button class="btn secondary small" type="button" id="student-open-forms-btn">Aksi Cepat</button><button class="btn ghost small" type="button" id="student-focus-billing-btn">Fokus Tagihan</button></div></div></div><div class="detail-columns"><div class="detail-column"><div class="card surface-card section-emphasis"><div class="section-title"><div><h3>Profil & pembayaran</h3><div class="muted">Informasi kontak inti dan status transaksi terakhir dalam satu alur baca.</div></div></div><div class="stack"><div class="meta-card"><div class="meta-label">Orang tua</div><div class="meta-value">${escapeHtml(s.parent)}</div></div><div class="meta-card"><div class="meta-label">No. HP</div><div class="meta-value">${escapeHtml(s.phone)}</div></div><div class="meta-card"><div class="meta-label">Alamat</div><div class="meta-value">${escapeHtml(s.address)}</div></div><div class="divider"></div><div class="section-mini-label">Pembayaran terbaru</div><div class="list">${(s.payments || []).slice(0, 4).map((a) => renderPaymentItem(a, s.id)).join('') || '<div class="empty-mini">Belum ada pembayaran.</div>'}</div></div></div></div><div class="detail-column"><div class="card surface-card section-emphasis"><div class="section-title"><div><h3>Program latihan</h3><div class="muted">Target aktif yang sedang berjalan untuk murid ini.</div></div></div><div class="list">${(s.programs || []).slice(0, 3).map((a) => renderProgramItem(a, s.id)).join('') || '<div class="empty-mini">Belum ada program.</div>'}</div></div><div class="card surface-card"><div class="section-title"><div><h3>Riwayat terbaru</h3><div class="muted">Absensi dan catatan perkembangan terbaru dalam satu panel.</div></div></div><div class="list">${recentItems}</div></div></div></div>${renderStudentActions(s)}</div>`;
}


function renderAdminInfoPanel(student) {
  if (!student) return `<div class="card surface-card admin-panel-card admin-info-panel"><div class="section-title"><div><div class="section-kicker">Workspace murid</div><h3>Ringkasan murid</h3><div class="muted">Pilih murid dari panel pencarian untuk membuka ringkasan di sini.</div></div></div><div class="empty-mini">Belum ada murid dipilih.</div></div>`;
  const category = getStudentCategoryMeta(student);
  const latestPayment = (student.payments || [])[0] || null;
  const latestSchedule = (student.schedule || [])[0] || null;
  const detailOpen = Boolean(uiState.adminDetailExpanded);
  const initials = (student.name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const packageSummary = packageSessionSummary(student);
  return `<div class="card surface-card admin-panel-card admin-info-panel premium-admin-panel"><div class="section-title"><div><div class="section-kicker">Workspace murid</div><h3>Ringkasan murid</h3><div class="muted">Fokus pada info inti, detail tambahan bisa dibuka saat perlu.</div></div><div>${pill(student.status)}</div></div><div class="admin-profile-head"><div class="admin-avatar-badge">${escapeHtml(initials)}</div><div class="admin-profile-copy"><strong>${escapeHtml(student.name)}</strong><span>${escapeHtml(student.level || '-')} • ${escapeHtml(student.coach || '-')}</span></div></div><div class="context-inline"><div class="context-pill"><span>Nama murid</span><strong>${escapeHtml(student.name)}</strong></div><div class="context-pill"><span>Coach</span><strong>${escapeHtml(student.coach || '-')}</strong></div><div class="context-pill"><span>Kategori</span><strong>${escapeHtml(category.label)}</strong></div><div class="context-pill"><span>Umur</span><strong>${escapeHtml(getStudentAgeCategoryMeta(student).label)} • ${escapeHtml(getStudentAgeCategoryMeta(student).range)}</strong></div><div class="context-pill"><span>Biaya bulanan</span><strong>${currency(student.monthlyFee || 0)}</strong></div></div><div class="admin-info-grid admin-info-grid-compact"><div class="meta-card admin-meta-highlight"><div class="meta-label">Paket aktif</div><div class="meta-value">${escapeHtml(student.packageName || '-')}</div><div class="muted">Sisa ${packageSummary.remaining} dari ${packageSummary.total} sesi</div></div><div class="meta-card admin-meta-highlight"><div class="meta-label">Pembayaran terakhir</div><div class="meta-value">${latestPayment ? `${escapeHtml(latestPayment.month)} • ${escapeHtml(latestPayment.status)}` : 'Belum ada pembayaran'}</div></div></div><div class="actions compact-actions"><button class="btn small" type="button" id="refill-package-btn" data-busy-key="refill-package" data-busy-text="Mengisi ulang...">Isi ulang paket</button><button class="btn secondary small" type="button" id="reset-package-btn" data-busy-key="reset-package" data-busy-text="Mereset...">Reset paket</button><button class="btn ghost small" type="button" id="toggle-admin-detail-btn">${detailOpen ? 'Sembunyikan detail lengkap' : 'Lihat detail lengkap'}</button></div>${detailOpen ? `<div class="admin-detail-expand stack"><div class="admin-info-grid"><div class="meta-card"><div class="meta-label">Orang tua</div><div class="meta-value">${escapeHtml(student.parent || '-')}</div></div><div class="meta-card"><div class="meta-label">No. HP</div><div class="meta-value">${escapeHtml(student.phone || '-')}</div></div><div class="meta-card"><div class="meta-label">Kolam</div><div class="meta-value">${escapeHtml(student.pool || '-')}</div></div><div class="meta-card"><div class="meta-label">Jadwal terdekat</div><div class="meta-value">${latestSchedule ? `${escapeHtml(latestSchedule.day)} • ${escapeHtml(latestSchedule.time)}` : 'Belum ada jadwal'}</div></div></div><div><div class="section-mini-label">Riwayat paket</div>${renderPackageHistory(student)}</div></div>` : ''}</div>`;
}


function renderAdminHistoryPanel(student) {
  if (!student) return `<div class="card surface-card admin-panel-card"><div class="section-title"><div><h3>Riwayat murid</h3><div class="muted">Riwayat terbaru akan tampil setelah murid dipilih.</div></div></div><div class="empty-mini">Belum ada murid dipilih.</div></div>`;
  const expanded = Boolean(uiState.adminHistoryExpanded);
  const paymentItems = (student.payments || []).slice(0, expanded ? 12 : 3).map((a) => renderPaymentItem(a, student.id)).join('') || '<div class="empty-mini">Belum ada pembayaran.</div>';
  const attendanceItems = (student.attendance || []).slice(0, expanded ? 4 : 4).map((a) => renderAttendanceItem(a, student.id)).join('');
  const developmentItems = (student.development || []).slice(0, expanded ? 12 : 3).map((a) => renderDevelopmentItem(a, student.id)).join('');
  const activityItems = `${attendanceItems}${developmentItems}` || '<div class="empty-mini">Belum ada aktivitas.</div>';
  return `<div class="card surface-card admin-panel-card premium-admin-panel"><div class="section-title"><div><div class="section-kicker">Riwayat ringkas</div><h3>Riwayat murid</h3><div class="muted">Secara default hanya menampilkan riwayat terbaru agar panel tetap ringan.</div></div><button class="btn ghost small" type="button" id="toggle-admin-history-btn">${expanded ? 'Tampilkan ringkas' : 'Lihat semua riwayat'}</button></div><div class="admin-history-stack"><div><div class="section-mini-label">3 pembayaran terakhir</div><div class="list history-scroll">${paymentItems}</div></div><div><div class="section-mini-label">Aktivitas terbaru</div><div class="list history-scroll" id="admin-history-scroll-target">${activityItems}</div></div></div></div>`;
}



function getInvoiceSettings() {
  return appState.invoiceSettings || {
    companyName: 'SWIM BANGAR',
    companyTagline: 'Program Kursus Renang Siswa & Dewasa',
    companyAddress: 'Bandung, Indonesia',
    companyEmail: 'Swimbangar@gmail.com',
    companyPhone: '0853-5586-5886',
    bankName: '',
    bankAccountNumber: '',
    bankAccountName: '',
    footerNote: 'Invoice ini sah, dibuat otomatis oleh sistem Swim Bangar, dan dapat digunakan sebagai bukti pembayaran resmi.',
  };
}

function renderInvoiceSettingsPanel() {
  const settings = getInvoiceSettings();
  return `<section id="invoice" class="section-panel stack"><div class="section-title"><div><h2>Pengaturan invoice</h2><div class="muted">Edit hanya data penting yang tampil pada invoice.</div></div></div><div class="card surface-card forms-card admin-panel-card"><form id="invoice-settings-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Nama usaha</div><input class="input" name="companyName" value="${escapeHtml(settings.companyName || '')}" required /></div><div><div class="label">No. telepon invoice</div><input class="input" name="companyPhone" value="${escapeHtml(settings.companyPhone || '')}" placeholder="0853-5586-5886" /></div><div><div class="label">Alamat</div><input class="input" name="companyAddress" value="${escapeHtml(settings.companyAddress || '')}" /></div><div><div class="label">Bank</div><input class="input" name="bankName" value="${escapeHtml(settings.bankName || '')}" placeholder="Contoh: BCA / Mandiri" /></div><div><div class="label">Nomor rekening</div><input class="input" name="bankAccountNumber" value="${escapeHtml(settings.bankAccountNumber || '')}" placeholder="Kosongkan jika tidak ingin tampil" /></div><div><div class="label">Atas nama</div><input class="input" name="bankAccountName" value="${escapeHtml(settings.bankAccountName || '')}" placeholder="Kosongkan jika tidak ingin tampil" /></div></div><div><div class="label">Catatan invoice</div><textarea class="textarea" name="footerNote">${escapeHtml(settings.footerNote || '')}</textarea></div><input type="hidden" name="companyTagline" value="${escapeHtml(settings.companyTagline || '')}" /><input type="hidden" name="companyEmail" value="${escapeHtml(settings.companyEmail || '')}" /><button class="btn" type="submit" data-busy-key="invoice-settings" data-busy-text="Menyimpan...">Simpan pengaturan invoice</button></form></div></section>`;
}

function renderAdminActionPanels() {
  const actionTabCandidate = uiState.adminActionTab || 'payment';
  const activeTab = ['payment', 'student'].includes(actionTabCandidate) ? actionTabCandidate : 'payment';
  const tabs = [
    { key: 'payment', label: 'Pembayaran' },
    { key: 'student', label: 'Murid baru' },
  ];
  const selected = selectedStudent();
  const invoiceSettings = getInvoiceSettings();
  const selectedBadge = selected ? `<div class="admin-selected-badge">Sedang mengelola: <strong>${escapeHtml(selected.name)}</strong></div>` : '<div class="admin-selected-badge muted">Pilih murid untuk mengisi pembayaran lebih cepat. Jadwal diatur dari section Jadwal coach.</div>';
  const paymentForm = `<form id="payment-form" class="stack" novalidate><div class="grid grid-2"><input type="hidden" name="studentId" value="${escapeHtml(selectedStudentId || '')}" /><input type="hidden" name="invoiceItems" value="[]" /><div><div class="label">Murid aktif</div><div class="input static-input">${selected ? escapeHtml(selected.name) : 'Belum dipilih'}</div></div><div><div class="label">Kategori murid</div><div id="payment-student-helper" class="input static-input"></div></div><div><div class="label">Bulan</div><input class="input" name="month" placeholder="April 2026" required /></div><div><div class="label">Total pembayaran</div><input class="input" type="number" name="amount" placeholder="350000" min="1" required readonly /></div><div><div class="label">Status</div><select class="select" name="status"><option>Lunas</option><option>Cicil</option><option>Menunggu</option></select></div><div><div class="label">Metode</div><input class="input" name="method" placeholder="Transfer bank" /></div></div><div class="grid grid-3"><div><div class="label">Bank transfer</div><input class="input" name="bankName" value="${escapeHtml(invoiceSettings.bankName || '')}" placeholder="BRI / BCA / Mandiri" /></div><div><div class="label">Nomor rekening</div><input class="input" name="bankAccountNumber" value="${escapeHtml(invoiceSettings.bankAccountNumber || '')}" placeholder="Nomor rekening" /></div><div><div class="label">Atas nama</div><input class="input" name="bankAccountName" value="${escapeHtml(invoiceSettings.bankAccountName || '')}" placeholder="Nama pemilik rekening" /></div></div><div><div class="label">Rincian invoice</div>${renderInvoiceItemFields([{ description: `Biaya kursus ${new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}`, amount: Number(selected?.monthlyFee || 0) || 0 }])}<div class="muted" style="margin-top:8px">Total invoice: <strong data-invoice-total-preview>${currency(selected?.monthlyFee || 0)}</strong></div></div><div><div class="label">Bukti pembayaran</div><input class="input" type="file" name="proofFile" accept="image/*,application/pdf" /></div><button class="btn" type="submit" data-busy-key="payment" data-busy-text="Menyimpan...">Simpan pembayaran</button></form>`;
  const scheduleForm = `<form id="schedule-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Hari</div><input class="input" name="day" placeholder="Senin" required /></div><div><div class="label">Jam</div><input class="input" name="time" placeholder="16.00 - 17.00" required /></div><div><div class="label">Kolam</div><input class="input" name="pool" placeholder="Kolam UPI" required /></div><div><div class="label">Fokus</div><input class="input" name="focus" placeholder="Teknik kaki" required /></div></div><button class="btn" type="submit" data-busy-key="schedule" data-busy-text="Menyimpan...">Tambah jadwal</button></form>`;
  const studentForm = `<form id="add-student-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Username</div><input class="input" name="username" required minlength="3" /></div><div><div class="label">Password</div><input class="input" name="password" type="password" required minlength="6" value="123456" /></div><div><div class="label">Nama</div><input class="input" name="name" required /></div><div><div class="label">Level</div><input class="input" name="level" required /></div><div><div class="label">Kategori Umur</div><select class="select" name="ageCategory">${renderAgeCategoryOptions('child')}</select><div class="muted">Admin dapat mencatat kategori umur sebagai data profil murid. Capaian tetap diisi sepenuhnya oleh coach.</div></div><div><div class="label">Coach</div><select class="select" name="coach" required><option value="">Pilih coach</option>${renderCoachOptions()}</select></div><div><div class="label">Kategori Murid</div><select class="select" name="trainingCategory">${renderStudentCategoryOptions('privat')}</select><div class="muted" data-training-category-helper>Privat: 1 pelatih • 1 siswa</div></div><div><div class="label">Orang Tua</div><input class="input" name="parent" /></div><div><div class="label">No. HP</div><input class="input" name="phone" /></div><div><div class="label">Kolam</div><input class="input" name="pool" /></div><div><div class="label">Jumlah Paket</div>${renderPackageSessionInput(4)}<div class="muted" data-package-helper>Paket aktif: Privat 4x • Sisa paket di halaman murid akan berkurang otomatis saat absensi Hadir diinput.</div><input type="hidden" name="packageName" value="Privat 4x" /></div><div><div class="label">Biaya Bulanan</div><input class="input" type="number" name="monthlyFee" value="350000" min="0" /></div></div><button class="btn" type="submit" data-busy-key="add-student" data-busy-text="Menyimpan...">Tambah murid</button></form>`;
  const tabContent = activeTab === 'payment'
    ? `<div class="card surface-card forms-card admin-panel-card"><div class="section-title"><div><h3>Aksi admin · Pembayaran</h3><div class="muted">Form pembayaran dibuat fokus pada murid yang sedang dipilih.</div></div></div>${selectedBadge}${paymentForm}</div>`
    : `<div class="card surface-card forms-card admin-panel-card"><div class="section-title"><div><h3>Aksi admin · Murid baru</h3><div class="muted">Penambahan murid baru tetap tersedia, tapi dipisah agar area lebih rapi.</div></div></div>${studentForm}</div>`;
  return `<div class="admin-actions-shell premium-admin-panel"><div class="section-kicker">Aksi cepat</div><div class="admin-tab-row">${tabs.map((tab) => `<button class="admin-tab ${activeTab === tab.key ? 'active' : ''}" type="button" data-admin-tab="${tab.key}">${tab.label}</button>`).join('')}</div>${tabContent}</div>`;
}


function renderAdmin() {
  const s = selectedStudent();
  const summary = getSummaryMetrics();
  const activeSection = getActiveSection();
  const navItems = [
    { key: 'overview', label: 'Ringkasan' },
    { key: 'students', label: 'Murid' },
    { key: 'attendance', label: 'Absensi admin' },
    { key: 'schedule', label: 'Jadwal coach' },
    { key: 'coaches', label: 'Coach' },
    { key: 'invoice', label: 'Invoice' },
  ];

  const overviewSection = renderAdminOverview();
  const studentsSection = `<section id="students" class="section-panel stack"><div class="section-title"><div><div class="section-kicker">Operasional harian</div><h2>Manajemen murid</h2><div class="muted">Kelola data murid, paket, pembayaran, jadwal, dan riwayat dari satu area.</div></div></div><div class="admin-students-shell"><div class="card surface-card workspace-list-card admin-panel-card premium-admin-panel admin-fullwidth-list-card admin-student-search-card-slim"><div class="section-title compact"><div><div class="section-kicker">Pencarian aktif</div><h3>Daftar murid</h3></div></div>${renderFilterBar()}<div class="admin-student-list-wrap compact">${renderStudentList('data-pick-student')}</div></div>${renderSelectedStudentContext('admin')}${renderAdminStudentQuickActions(s)}<div class="admin-detail-panels-grid">${renderAdminInfoPanel(s)}${renderAdminHistoryPanel(s)}</div>${renderAdminActionPanels()}${s ? renderStudentActions(s) : ''}</div></section>`;
  const attendanceSection = `<section id="attendance" class="section-panel stack"><div class="section-title"><div><h2>Absensi admin</h2><div class="muted">Absensi dibuat terpisah dari murid terpilih. Admin bisa mencatat langsung dari jadwal harian atau input manual.</div></div></div>${renderQuickAttendancePanel()}</section>`;
  const selectedScheduleCoach = getSelectedScheduleCoach();
  const scheduleStudents = getStudentsForScheduleCoach(selectedScheduleCoach);
  const scheduleSection = `<section id="schedule" class="section-panel stack"><div class="section-title"><div><h2>Jadwal coach</h2><div class="muted">Pemilihan coach sekarang berada langsung di dalam Jadwal Latihan Mingguan agar tidak perlu card terpisah.</div></div></div>${renderCoachWorkloadSummary()}<div class="card surface-card section-emphasis weekly-board-card">${renderWeeklyScheduleBoard(scheduleStudents, { canEditSchedule: true, canBlockSlots: false, selectedCoach: selectedScheduleCoach, showCoachSelector: true })}</div></section>`;

  const coachesSection = `<section id="coaches" class="section-panel stack"><div class="section-title"><div><h2>Kelola coach</h2><div class="muted">Akun coach dipisahkan ke section sendiri agar area admin lebih tertata dan fokus.</div></div></div>${renderCoachWorkloadSummary()}${renderCoachManager()}</section>`;
  const invoiceSection = renderInvoiceSettingsPanel();
  const content = activeSection === 'overview' ? overviewSection : activeSection === 'students' ? studentsSection : activeSection === 'attendance' ? attendanceSection : activeSection === 'schedule' ? scheduleSection : activeSection === 'coaches' ? coachesSection : invoiceSection;

  return `${renderTopbar({ title: 'Admin Dashboard', subtitle: 'Kelola operasional Swim Bangar secara online', currentRole, mobileMenuOpen: uiState.mobileMenuOpen })}<div class="container stack"><section class="card hero hero-panel admin-hero-panel" id="overview"><div class="hero-shell"><div class="stack"><span class="badge dark">Admin Workspace</span><div class="section-kicker section-kicker-hero">Panel operasional minimalis</div><h1 class="hero-title">Operasional inti dalam tampilan yang lebih ringkas.</h1><p class="hero-copy">Fokus admin dipadatkan ke ringkasan, murid, dan coach tanpa menghilangkan fungsi utama.</p></div><div class="hero-side-grid"><div class="hero-metric"><span>Murid aktif</span><strong>${summary.totalCount}</strong></div><div class="hero-metric"><span>Tunggakan</span><strong>${summary.pendingPayments} murid</strong></div><div class="hero-metric"><span>Check-in</span><strong>${summary.todayAttendance}</strong></div><div class="hero-metric"><span>Coach</span><strong>${(appState.coaches || []).length}</strong></div></div></div></section>${renderSectionNav(navItems, activeSection)}${content}</div>`;
}


function renderCoach() {
  const s = selectedStudent();
  const summary = getSummaryMetrics();
  const activeSection = getActiveSection();
  const needsProgressFollowUp = getVisibleStudents().filter((student) => avgProgress(student) < 50).length;
  const needsAttendanceFollowUp = getVisibleStudents().filter((student) => attendanceRate(student) < 75).length;
  const needsJournalToday = getStudentsNeedingJournalToday().length;
  const navItems = [
    { key: 'overview', label: 'Ringkasan coach' },
    { key: 'students', label: 'Murid binaan' },
    { key: 'journal', label: 'Jurnal harian' },
    { key: 'achievements', label: 'Capaian renang' },
    { key: 'earnings', label: 'Gaji coach' },
  ];

  const overviewSection = renderCoachOverview();
  const studentsSection = `<section id="students" class="section-panel stack">${renderFilterBar()}<div class="section-title"><div><h2>Murid binaan</h2><div class="muted">Daftar murid dibuat lebih ringkas. Jadwal latihan ditampilkan di bawah daftar agar bentuknya sama seperti tabel admin.</div></div></div><div class="coach-student-grid"><div class="card surface-card coach-list-card"><div class="section-title"><div><h3>Daftar murid</h3><div class="muted">Pilih nama murid untuk melihat ringkasan dan membuka jurnal.</div></div></div>${renderStudentList('data-pick-student')}</div><div class="coach-student-main stack">${s ? `<div class="card hero student-hero compact-student-hero"><div class="stack"><div class="hero-topline"><span class="badge dark">${escapeHtml(s.level)}</span>${pill(s.status)}</div><h2 style="font-size:32px">${escapeHtml(s.name)}</h2><p>${escapeHtml(s.pool)} • ${escapeHtml(s.coach)} • Paket ${escapeHtml(s.packageName)}</p><div class="quick-grid"><div class="quick-chip"><span>Status</span><strong>${escapeHtml(s.status)}</strong></div><div class="quick-chip"><span>Kehadiran</span><strong>${attendanceRate(s)}%</strong></div><div class="quick-chip"><span>Progress</span><strong>${avgProgress(s)}%</strong></div></div><div class="actions"><button class="btn secondary small" type="button" id="student-open-forms-btn">Buka jurnal</button></div></div></div>` : '<div class="card surface-card"><div class="empty-mini">Pilih murid untuk melihat ringkasan murid.</div></div>'}</div></div>${renderCoachWeeklyWorkSummary()}<div class="card surface-card section-emphasis weekly-board-card coach-weekly-board">${renderWeeklyScheduleBoard(getVisibleStudents(), { canEditSchedule: false, canBlockSlots: true, selectedCoach: getCurrentCoachProfile() })}</div></section>`;
  const formsSection = `<section id="journal" class="section-panel stack"><div class="section-title"><div><h2>Jurnal harian coach</h2><div class="muted">Jurnal dibuat seperti rapot mini: sederhana untuk coach, tetap rapi untuk orang tua.</div></div></div>${renderSelectedStudentContext('coach')}<div class="journal-layout"><div class="card surface-card forms-card forms-card-primary"><div class="section-title"><div><h3>Isi rapot latihan mini</h3><div class="muted">Cukup isi materi, perkembangan, catatan coach, dan target berikutnya.</div></div></div><form id="journal-form" class="stack" novalidate>${renderJournalTemplateChips()}<div class="grid grid-2"><div><div class="label">Tanggal</div><input class="input" type="date" name="date" required /></div><div><div class="label">Materi latihan</div><input class="input" name="material" placeholder="Contoh: Freestyle / Breathing" required /></div><div><div class="label">Perkembangan</div><select class="select" name="progress" required><option value="Baik">Baik</option><option value="Sangat Baik">Sangat Baik</option><option value="Perlu Latihan">Perlu Latihan</option></select></div><div><div class="label">Target berikutnya</div><input class="input" name="nextTarget" placeholder="Contoh: Latihan napas samping" /></div></div><div><div class="label">Catatan Coach</div><textarea class="textarea textarea-large" name="coachNote" placeholder="Tulis catatan singkat yang mudah dipahami orang tua." required></textarea></div><div class="inline-helper compact-helper"><span>Absensi tetap hanya di halaman admin. Coach cukup mengisi rapot latihan mini dan progress capaian.</span></div><button class="btn" type="submit" data-busy-key="journal" data-busy-text="Menyimpan...">Simpan rapot mini</button></form></div>${renderCoachMiniReportGuide(s)}<div class="card surface-card forms-card secondary-form-card"><div class="section-title"><div><h3>Riwayat rapot murid terpilih</h3><div class="muted">Riwayat jurnal tampil seperti rapot mini agar lebih mudah dibaca orang tua.</div></div></div>${s ? renderJournalTimeline(s, { pageSize: 4 }) : '<div class="empty-mini">Pilih murid untuk melihat riwayat rapot.</div>'}</div></div></section>`;

  const achievementSection = renderCoachAchievementEditor(s);
  const coachFinance = financeData();
  const coachFinanceSummary = summarizeCoachEarningsForCurrentCoach(coachFinance.coachEarnings || []);
  const coachOwnedEarnings = getCoachEarningsForCurrentCoach(coachFinance.coachEarnings || []);
  const earningsSection = `<section id="earnings" class="section-panel stack"><div class="section-title"><div><h2>Gaji coach</h2><div class="muted">Ringkasan pembayaran pribadi dari role Finance, ditampilkan read-only untuk coach.</div></div></div><div class="dashboard-group-grid admin-overview-minimal-grid"><div class="card surface-card"><div class="section-mini-label">Belum dibayar</div><div class="stat"><div class="value">${currency(coachFinanceSummary.pendingTotal || 0)}</div><div class="muted">${coachFinanceSummary.pendingCount || 0} data</div></div></div><div class="card surface-card"><div class="section-mini-label">Sudah dibayar</div><div class="stat"><div class="value">${currency(coachFinanceSummary.paidTotal || 0)}</div><div class="muted">${coachFinanceSummary.paidCount || 0} data</div></div></div></div><div class="card surface-card"><div class="section-title"><div><h3>Riwayat pendapatan saya</h3><div class="muted">Tampilan dipadatkan agar tetap rapi. Gunakan scroll untuk melihat riwayat lain tanpa membuat halaman terasa panjang.</div></div></div>${renderCoachEarningsList(coachOwnedEarnings, { scroll: true, emptyText: 'Belum ada pendapatan coach yang tercatat untuk akun ini.' })}</div></section>`;
  const content = activeSection === 'overview' ? overviewSection : activeSection === 'students' ? studentsSection : activeSection === 'journal' ? formsSection : activeSection === 'achievements' ? achievementSection : earningsSection;

  return `${renderTopbar({ title: 'Coach Dashboard', subtitle: appState.user.name, currentRole, mobileMenuOpen: uiState.mobileMenuOpen })}<div class="container stack"><section class="card hero hero-panel" id="overview"><div class="hero-shell"><div class="stack"><span class="badge dark">Coach Workspace</span><h1 class="hero-title">Agenda, murid binaan, dan jurnal dalam satu alur kerja.</h1><p class="hero-copy">Coach hanya melihat muridnya sendiri, bisa memulai jurnal dari agenda hari ini, sementara absensi tetap dikelola admin.</p></div><div class="hero-side-grid"><div class="hero-metric"><span>Murid binaan</span><strong>${summary.visibleCount}</strong></div><div class="hero-metric"><span>Belum stabil progres</span><strong>${needsProgressFollowUp}</strong></div><div class="hero-metric"><span>Kehadiran rendah</span><strong>${needsAttendanceFollowUp}</strong></div><div class="hero-metric"><span>Perlu isi jurnal</span><strong>${needsJournalToday}</strong></div></div></div></section>${renderSectionNav(navItems, activeSection)}${content}</div>`;
}


function financeData() {
  return appState.finance || { coachEarnings: [], transactions: [] };
}

function renderCoachEarningsList(items = [], options = {}) {
  const showActions = Boolean(options.showActions);
  const emptyText = options.emptyText || 'Belum ada data pendapatan coach.';
  const scrollClass = options.scroll ? ' scroll-list scroll-list-3' : '';
  const listHtml = items.map((item) => `<div class="item record-item"><div class="timeline-content"><div class="row"><div style="font-weight:700">${escapeHtml(item.coachName || '-')}</div><div>${pill(item.status || 'Belum Dibayar')}</div></div><div class="muted" style="margin-top:6px">${escapeHtml(item.month || '-')} • ${currency(item.amount || 0)}</div><div class="muted" style="margin-top:6px">${escapeHtml(item.notes || '-')}</div>${item.paidAt ? `<div class="muted" style="margin-top:6px">Dibayar: ${fmtDate(item.paidAt)}</div>` : ''}${showActions ? `<div class="record-actions"><button class="btn ghost tiny" type="button" data-coach-earning-pay="${escapeHtml(item.id)}">Tandai dibayar</button><button class="btn ghost tiny" type="button" data-coach-earning-reset="${escapeHtml(item.id)}">Reset</button><button class="btn danger tiny" type="button" data-coach-earning-delete="${escapeHtml(item.id)}">Hapus</button></div>` : ''}</div></div>`).join('');
  return `<div class="list${scrollClass}">${listHtml || `<div class="empty-mini">${escapeHtml(emptyText)}</div>`}</div>`;
}

function renderCoachTotalsList(items = [], options = {}) {
  const emptyText = options.emptyText || 'Belum ada total pendapatan coach.';
  const scrollClass = options.scroll ? ' scroll-list scroll-list-3' : '';
  const listHtml = items.map((item) => `<div class="item record-item"><div class="timeline-content"><div class="row"><div style="font-weight:700">${escapeHtml(item.coachName || '-')}</div><div>${pill(`${item.entryCount || 0} entri`)}</div></div><div class="muted" style="margin-top:6px">Total: ${currency(item.totalAmount || 0)}</div><div class="muted" style="margin-top:6px">Belum dibayar: ${currency(item.pendingAmount || 0)} • Sudah dibayar: ${currency(item.paidAmount || 0)}</div></div></div>`).join('');
  return `<div class="list${scrollClass}">${listHtml || `<div class="empty-mini">${escapeHtml(emptyText)}</div>`}</div>`;
}

function renderCoachPayrollTable(items = []) {
  if (!items.length) return '<div class="empty-mini">Belum ada data payroll pelatih.</div>';
  return `<div class="finance-table-wrap coach-payroll-scroll"><table class="finance-table coach-payroll-table"><thead><tr><th>Pelatih</th><th>Total Pendapatan</th><th>Sudah Dibayar</th><th>Belum Dibayar</th><th>Jumlah Entri</th><th>Status</th></tr></thead><tbody>${items.map((item)=>{const pending=Number(item.pendingAmount||0);const paid=Number(item.paidAmount||0);const total=Number(item.totalAmount||0);return `<tr><td><strong>${escapeHtml(item.coachName||'-')}</strong></td><td class="amount">${currency(total)}</td><td class="amount paid">${currency(paid)}</td><td class="amount pending">${currency(pending)}</td><td>${item.entryCount||0}</td><td>${pill(pending>0?'Belum lunas':'Lunas')}</td></tr>`;}).join('')}</tbody></table></div>`;
}

function renderFinanceOverview() {
  const summary = appState.financeSummary || { coachPendingTotal: 0, coachPaidTotal: 0, cashInTotal: 0, cashOutTotal: 0, netCash: 0, pendingCoachCount: 0, paidCoachCount: 0, coachTotals: [] };
  return `<section class="section-panel stack">${renderOverviewCards(null)}<div class="dashboard-group-grid admin-overview-minimal-grid">${renderActionInfoCard({ eyebrow: 'Coach', title: 'Belum dibayar', description: 'Akumulasi pendapatan coach yang masih menunggu pembayaran.', meta: `<strong>${currency(summary.coachPendingTotal)}</strong><span>${summary.pendingCoachCount} item</span>`, tone: 'amber' })}${renderActionInfoCard({ eyebrow: 'Coach', title: 'Sudah dibayar', description: 'Pendapatan coach yang sudah dibayarkan.', meta: `<strong>${currency(summary.coachPaidTotal)}</strong><span>${summary.paidCoachCount} item</span>`, tone: 'green' })}${renderActionInfoCard({ eyebrow: 'Kas masuk', title: 'Pendapatan tercatat', description: 'Total seluruh pemasukan yang diinput di modul keuangan.', meta: `<strong>${currency(summary.cashInTotal)}</strong><span>${summary.incomeCount || 0} transaksi</span>`, tone: 'blue' })}${renderActionInfoCard({ eyebrow: 'Kas bersih', title: 'Saldo rekap', description: 'Selisih pemasukan dan pengeluaran saat ini.', meta: `<strong>${currency(summary.netCash)}</strong><span>Pengeluaran ${currency(summary.cashOutTotal)}</span>`, tone: 'purple' })}</div><div class="card surface-card"><div class="section-title"><div><h3>Total pendapatan setiap coach</h3><div class="muted">Menampilkan akumulasi total, belum dibayar, dan sudah dibayar per coach. Daftar dibuat scroll agar tetap ringkas.</div></div></div>${renderCoachTotalsList(summary.coachTotals || [], { scroll: true, emptyText: 'Belum ada data total pendapatan coach.' })}</div></section>`;
}

function renderFinance() {
  const activeSection = getActiveSection();
  const navItems = [
    { key: 'overview', label: 'Ringkasan' },
    { key: 'transactions', label: 'Transaksi' },
    { key: 'coach-earnings', label: 'Gaji coach' },
  ];
  const finance = financeData();
  const coachOptions = (appState.coaches || []).map((coach) => `<option value="${escapeHtml(coach.id)}">${escapeHtml(coach.name)}</option>`).join('');
  const selectedCoachTotals = filterCoachTotalsByFinanceCoach((appState.financeSummary||{}).coachTotals||[]);
  const selectedCoachEarnings = filterCoachEarningsByFinanceCoach(finance.coachEarnings || []);
  const coachSection = `<section id="coach-earnings" class="section-panel stack"><div class="section-title"><div><h2>Gaji coach</h2><div class="muted">Input dan pantau pembayaran coach tanpa membuat ringkasan keuangan terlalu ramai.</div></div></div>${renderFinanceCoachSummaryCards()}<div class="admin-detail-panels-grid"><div class="card surface-card forms-card admin-panel-card"><div class="section-title"><div><h3>Input gaji coach</h3><div class="muted">Setiap entri akan masuk ke rekap pembayaran coach dan pengeluaran finance.</div></div></div><form id="coach-earning-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Coach</div><select class="select" name="coachId" required><option value="">Pilih coach</option>${coachOptions}</select></div><div><div class="label">Bulan</div><input class="input" name="month" placeholder="April 2026" required /></div><div><div class="label">Nominal</div><input class="input" type="number" name="amount" min="1" required /></div><div><div class="label">Catatan</div><input class="input" name="notes" placeholder="Fee privat minggu 1-2" /></div></div><button class="btn" type="submit" data-busy-key="coach-earning" data-busy-text="Menyimpan...">Simpan gaji coach</button></form></div><div class="card surface-card admin-panel-card"><div class="section-title"><div><h3>Rekap gaji coach</h3><div class="muted">Pilih nama coach agar rekap tidak tampil semuanya secara serentak.</div></div></div>${renderFinanceCoachPicker()}${renderCoachPayrollTable(selectedCoachTotals)}<div style="height:14px"></div>${renderCoachEarningsList(selectedCoachEarnings, { showActions: true, scroll: true, emptyText: 'Belum ada data pendapatan untuk coach yang dipilih.' })}</div></div></section>`;
  const methodOptions = financePaymentMethods().map((v) => `<option>${escapeHtml(v)}</option>`).join('');
  const categoryOptions = financeCategories().map((v) => `<option>${escapeHtml(v)}</option>`).join('');
  const inputCard = `<div class="card surface-card forms-card admin-panel-card"><div class="section-title"><div><h3>Tambah transaksi</h3><div class="muted">Input cepat pemasukan atau pengeluaran tanpa berpindah halaman.</div></div></div><form id="finance-transaction-form" class="stack" novalidate><div class="grid grid-2"><div><div class="label">Tipe</div><select class="select" name="type"><option>Pendapatan</option><option>Pengeluaran</option></select></div><div><div class="label">Tanggal</div><input class="input" type="date" name="date" value="${todayIso()}" required /></div><div><div class="label">Kategori</div><input class="input" name="category" list="finance-category-list" placeholder="Pendapatan kelas renang" required /><datalist id="finance-category-list">${categoryOptions}</datalist></div><div><div class="label">Metode bayar</div><select class="select" name="paymentMethod">${methodOptions}</select></div><div><div class="label">Status</div><select class="select" name="status"><option>Lunas</option><option>Belum Lunas</option></select></div><div><div class="label">Nominal</div><input class="input" type="number" name="amount" min="1" required /></div><div class="record-modal-wide"><div class="label">Keterangan</div><input class="input" name="description" placeholder="Isi detail transaksi" required /></div></div><button class="btn" type="submit" data-busy-key="finance-transaction" data-busy-text="Menyimpan...">Simpan transaksi</button></form></div>`;
  const overviewSection = `<section id="overview" class="section-panel stack finance-overview-slim"><div class="section-title finance-title-with-actions"><div><h2>Keuangan</h2><div class="muted">Ringkasan cepat: pemasukan, pengeluaran, laba bersih, piutang, dan status kas.</div></div>${renderFinanceExportPanel()}</div>${renderFinanceFilters({ compact: true })}${renderFinanceDashboardCards()}${renderFinanceHealthPanel()}${renderFinanceCharts()}${renderFinanceOptionalDetails()}</section>`;
  const transactionsSection = `<section id="transactions" class="section-panel stack"><div class="section-title"><div><h2>Transaksi</h2><div class="muted">Input dan kelola riwayat pemasukan/pengeluaran. Filter detail tersedia di halaman ini agar ringkasan finance tetap lega.</div></div></div>${inputCard}${renderFinanceFilters()}<div class="card surface-card admin-panel-card finance-table-card"><div class="section-title"><div><h3>Tabel transaksi</h3><div class="muted">Kolom: tanggal, keterangan, kategori, tipe, metode bayar, nominal, dan status.</div></div></div>${renderFinanceTransactionTable(filteredFinanceTransactions())}</div></section>`;
  const content = activeSection === 'coach-earnings' ? coachSection : activeSection === 'transactions' ? transactionsSection : overviewSection;
  const summary = summarizeCurrentMonthFinance();
  return `${renderTopbar({ title: 'Keuangan', subtitle: appState.user?.name || 'Keuangan Swim Bangar', currentRole, mobileMenuOpen: uiState.mobileMenuOpen })}<div class="container stack"><section class="card hero hero-panel" id="finance-hero"><div class="hero-shell"><div class="stack"><span class="badge dark">Finance Workspace</span><h1 class="hero-title">Keuangan SwimBangar</h1><p class="hero-copy">Periode: ${escapeHtml(monthLabelFromKey(currentMonthKey()))} • Dibuat oleh: Admin / Finance. Ringkasan kas, transaksi, gaji coach, dan export laporan.</p></div><div class="hero-side-grid"><div class="hero-metric"><span>Pemasukan bulan ini</span><strong>${currency(summary.cashInTotal)}</strong></div><div class="hero-metric"><span>Pengeluaran bulan ini</span><strong>${currency(summary.cashOutTotal)}</strong></div><div class="hero-metric"><span>Laba bersih</span><strong>${currency(summary.netCash)}</strong></div><div class="hero-metric"><span>Transaksi</span><strong>${summary.count}</strong></div></div></div></section>${renderSectionNav(navItems, activeSection)}${content}</div>`;
}

function renderStudent() {
  const s = appState.students?.[0];
  if (!s) {
    return `<div class="login"><div class="card" style="max-width:420px;width:100%"><div class="stack"><h2>Menyiapkan profil perenang...</h2><p class="muted">Mohon tunggu sebentar.</p></div></div></div>`;
  }
  const activeSection = getActiveSection();
  const navItems = [
    { key: 'overview', label: 'Ringkasan' },
    { key: 'progress', label: 'Jurnal' },
    { key: 'achievements', label: 'Capaian' },
    { key: 'billing', label: 'Pembayaran' },
  ];

  const portalSummary = getStudentPortalSummary(s);
  const packageSummary = portalSummary.packageSummary;
  const overviewSection = renderStudentParentPortal(s, portalSummary);
  const progressSection = renderStudentProgressHistorySection(s, portalSummary);
  const achievementSection = renderStudentAchievementSection(s);
  const scheduleSection = renderStudentScheduleSection(s, portalSummary);
  const billingSection = renderStudentBillingSection(s, portalSummary);

  const content = activeSection === 'progress' || activeSection === 'activity'
    ? progressSection
    : activeSection === 'achievements'
      ? achievementSection
      : activeSection === 'schedule'
      ? scheduleSection
      : activeSection === 'billing'
        ? billingSection
        : overviewSection;

  return `${renderTopbar({ title: 'Portal Murid', subtitle: s.name, currentRole, mobileMenuOpen: uiState.mobileMenuOpen })}<div class="container stack"><section class="card hero hero-panel student-hero-premium" id="overview"><div class="hero-shell student-hero-shell"><div class="stack student-hero-copy-block"><span class="badge dark">Portal Murid</span><h1 class="hero-title student-hero-title">${escapeHtml(s.name)}</h1><p class="hero-copy student-hero-copy">Pantau jadwal, sisa paket, rapot latihan, dan pembayaran terbaru dalam satu tempat.</p></div><div class="hero-side-grid student-hero-side-grid"><div class="hero-metric"><span>Coach pendamping</span><strong>${escapeHtml(s.coach)}</strong></div><div class="hero-metric"><span>Lokasi latihan</span><strong>${escapeHtml(s.pool)}</strong></div><div class="hero-metric"><span>Kategori umur</span><strong>${escapeHtml(getStudentAgeCategoryMeta(s).range)}</strong></div><div class="hero-metric"><span>Sisa pertemuan</span><strong>${packageSummary.hasTrackedPackage ? `${packageSummary.remaining} sesi` : '-'}</strong></div></div></div></section><div class="student-fullwidth-main">${renderSectionNav(navItems, activeSection)}${content}</div>`;
}

function render() {
  const root = $('#app');
  if (loading || (token && !currentRole)) {
    root.innerHTML = `<div class="login"><div class="card" style="max-width:420px;width:100%"><div class="stack"><h2>Menyiapkan Club Swimbangar…</h2><p class="muted">Menyiapkan pengalaman Club Swimbangar.</p></div></div></div>`;
    return;
  }
  const screen = !token ? renderLoginScreen() : currentRole === 'admin' ? renderAdmin() : currentRole === 'coach' ? renderCoach() : currentRole === 'finance' ? renderFinance() : renderStudent();
  root.innerHTML = screen + renderRecordEditorModal() + (loading && token ? `<div class="screen-loading"><div class="screen-loading-card"><div class="spinner"></div><div><strong>Menyelaraskan pembaruan...</strong><div class="muted" style="margin-top:6px">Menata pembaruan latihan terbaru.</div></div></div></div>` : '');
  attachInvoiceItemsEvents($('#payment-form'));
  syncPaymentStudentContext();
  syncStudentCategoryFields($('#add-student-form'));
  syncStudentCategoryFields($('#add-student-form'), true);
  syncStudentCategoryFields($('#edit-student-form'), true);
  bindEvents();
}

function bindTopbarEvents() {
  $('#mobile-menu-btn')?.addEventListener('click', () => { updateUiState({ mobileMenuOpen: !uiState.mobileMenuOpen }); render(); });
  $$('[data-section-nav]').forEach((el) => el.addEventListener('click', () => {
    setActiveSection(el.dataset.sectionNav);
    render();
  }));
  $$('[data-page-scroll]').forEach((el) => el.addEventListener('click', () => {
    const target = el.dataset.pageScroll;
    window.scrollTo({ top: target === 'bottom' ? document.body.scrollHeight : 0, behavior: 'smooth' });
  }));
  $$('[data-page-section]').forEach((el) => el.addEventListener('click', () => jumpToSection(el.dataset.pageSection)));
  $('#logout-btn')?.addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch {}
    resetSessionState();
    toast('Berhasil keluar');
    render();
  });
  $('#refresh-btn')?.addEventListener('click', async () => { setBusy('refresh', true); try { await bootstrap(true); } finally { setBusy('refresh', false); } });
  $('#reset-btn')?.addEventListener('click', async () => {
    if (!confirm('Reset semua data demo di server?')) return;
    setBusy('reset-data', true);
    try {
      await api('/api/reset', { method: 'POST' });
      toast('Data demo berhasil direset');
      await bootstrap();
      applySelectedStudentDefaults();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('reset-data', false);
    }
  });
  $$('[data-export]').forEach((el) => el.addEventListener('click', async () => {
    try {
      await downloadReport(el.dataset.export);
      toast('Laporan berhasil diunduh');
    } catch (err) {
      toast(err.message, 'error');
    }
  }));
}

function bindFilterEvents() {
  $('#student-search')?.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    const nextQuery = e.target.value;
    searchDebounceTimer = setTimeout(() => {
      updateStudentListUi({ query: nextQuery });
    }, 180);
  });
  $('#status-filter')?.addEventListener('change', (e) => updateStudentListUi({ status: e.target.value }));
  $('#coach-filter')?.addEventListener('change', (e) => updateStudentListUi({ coach: e.target.value }));
  $('#category-filter')?.addEventListener('change', (e) => updateStudentListUi({ category: e.target.value }));
  $('#sort-filter')?.addEventListener('change', (e) => updateStudentListUi({ sort: e.target.value }));
  $('#page-size-filter')?.addEventListener('change', (e) => updateStudentListUi({ pageSize: Number(e.target.value) }, { keepSelection: true }));
  $('#toggle-advanced-filter-btn')?.addEventListener('click', () => {
    updateUiState({ adminFiltersExpanded: !uiState.adminFiltersExpanded });
    render();
  });
  $$('[data-followup-filter]').forEach((el) => el.addEventListener('click', () => updateStudentListUi({ followUp: el.dataset.followupFilter })));
  const resetFilters = () => {
    replaceUiState({ ...uiState, query: '', status: 'Semua', coach: 'Semua', category: 'Semua', followUp: 'Semua', sort: 'name-asc', page: 1, pageSize: uiState.pageSize, mobileMenuOpen: false, activeSection: uiState.activeSection });
    setDefaultSelection();
    render();
  };
  $('#clear-filter-btn')?.addEventListener('click', resetFilters);
  $('#clear-filter-empty-btn')?.addEventListener('click', resetFilters);
  $('#prev-page-btn')?.addEventListener('click', () => {
    updateUiState({ page: Math.max(1, uiState.page - 1) });
    render();
  });
  $('#next-page-btn')?.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil(getVisibleStudents().length / uiState.pageSize));
    updateUiState({ page: Math.min(totalPages, uiState.page + 1) });
    render();
  });
  $('#prev-journal-page-btn')?.addEventListener('click', () => {
    updateUiState({ journalPage: Math.max(1, Number(uiState.journalPage || 1) - 1) });
    render();
  });
  $('#next-journal-page-btn')?.addEventListener('click', (e) => {
    const totalPages = Number(e.currentTarget.dataset.totalPages || 1);
    updateUiState({ journalPage: Math.min(totalPages, Number(uiState.journalPage || 1) + 1) });
    render();
  });
  $$('[data-journal-page]').forEach((el) => el.addEventListener('click', () => {
    updateUiState({ journalPage: Number(el.dataset.journalPage || 1) });
    render();
  }));
  $$('[data-student-page-key]').forEach((el) => el.addEventListener('click', () => {
    const key = el.dataset.studentPageKey;
    const totalPages = Number(el.dataset.totalPages || 1);
    const direction = el.dataset.studentPageDirection === 'prev' ? -1 : 1;
    const current = Number(uiState[key] || 1);
    updateUiState({ [key]: Math.min(Math.max(1, current + direction), totalPages) });
    render();
  }));
  $$('[data-admin-workload-page]').forEach((el) => el.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil((appState.coaches || []).length / 6));
    const nextPage = Math.min(Math.max(1, Number(el.dataset.adminWorkloadPage || 1)), totalPages);
    updateUiState({ adminCoachWorkloadPage: nextPage });
    render();
  }));
  $$('.activity-scroll-btn').forEach((el) => el.addEventListener('click', () => {
    const target = document.getElementById(el.dataset.scrollTarget || '');
    if (!target) return;
    const direction = el.dataset.scrollDirection === 'left' ? -1 : 1;
    const amount = Math.max(280, Math.round(target.clientWidth * 0.82)) * direction;
    target.scrollBy({ left: amount, behavior: 'smooth' });
  }));
}

function bindAuditEvents() {
  const applyAuditFilters = async () => {
    updateUiState({
      auditSearch: $('#audit-search')?.value || '',
      auditAction: $('#audit-action-filter')?.value || 'Semua',
      auditRole: $('#audit-role-filter')?.value || 'Semua',
      auditEntity: $('#audit-entity-filter')?.value || 'Semua',
    });
    try {
      await syncAuditLogs();
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  $('#audit-search')?.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      await applyAuditFilters();
    }
  });
  ['#audit-action-filter', '#audit-role-filter', '#audit-entity-filter'].forEach((selector) => {
    $(selector)?.addEventListener('change', async () => {
      await applyAuditFilters();
    });
  });
  $('#audit-reset-btn')?.addEventListener('click', async () => {
    updateUiState({ auditSearch: '', auditAction: 'Semua', auditRole: 'Semua', auditEntity: 'Semua' });
    try {
      await syncAuditLogs();
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function openInvoiceFromHistory(studentId, paymentId, mode = 'view', fallbackName = 'invoice.pdf') {
  if (!studentId || !paymentId) return toast('Data invoice tidak lengkap', 'error');
  try {
    const invoiceMeta = await apiBlobWithMeta(`/api/students/${encodeURIComponent(studentId)}/payment/${encodeURIComponent(paymentId)}/invoice.pdf`);
    const invoiceUrl = URL.createObjectURL(invoiceMeta.blob);
    if (mode === 'download') {
      triggerBlobDownload(invoiceMeta.blob, invoiceMeta.filename || fallbackName);
    } else {
      window.open(invoiceUrl, '_blank', 'noopener,noreferrer');
    }
    setTimeout(() => URL.revokeObjectURL(invoiceUrl), 60_000);
  } catch (err) {
    toast(err.message || 'Invoice gagal dibuka', 'error');
  }
}

function bindInvoiceHistoryEvents() {
  $$('[data-invoice-view]').forEach((el) => el.addEventListener('click', async () => {
    await openInvoiceFromHistory(el.dataset.invoiceStudent, el.dataset.invoicePayment, 'view');
  }));
  $$('[data-invoice-download]').forEach((el) => el.addEventListener('click', async () => {
    const fallbackName = `invoice-${el.dataset.invoiceMonth || 'pembayaran'}.pdf`;
    await openInvoiceFromHistory(el.dataset.invoiceStudent, el.dataset.invoicePayment, 'download', fallbackName);
  }));
}

function bindStudentActions() {
  $('#student-open-forms-btn')?.addEventListener('click', () => { jumpToSection(currentRole === 'coach' ? 'journal' : 'students'); applySelectedStudentDefaults(); });
  $('#student-focus-billing-btn')?.addEventListener('click', () => { updateStudentListUi({ followUp: 'Tunggakan', sort: 'arrears-desc' }); });
  $('#prefill-selected-btn')?.addEventListener('click', () => { applySelectedStudentDefaults(); toast('Form diisi otomatis dari murid aktif'); });
  $('#jump-students-btn')?.addEventListener('click', () => jumpToSection('students'));
  $('#edit-student-btn')?.addEventListener('click', () => {
    $('#edit-student-form')?.classList.remove('hidden');
    $('#student-action-hint')?.classList.add('hidden');
  });
  $('#cancel-edit-student-btn')?.addEventListener('click', () => {
    $('#edit-student-form')?.classList.add('hidden');
    $('#student-action-hint')?.classList.remove('hidden');
  });
  $('#edit-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('edit-student', true);
    if (!validateClient(e.target, [
      { name: 'username', label: 'Username', required: true, min: 3 },
      { name: 'name', label: 'Nama', required: true },
      { name: 'level', label: 'Level', required: true },
      { name: 'ageCategory', label: 'Kategori umur', required: true },
      { name: 'coach', label: 'Coach', required: true },
      { name: 'packageSessionTotal', label: 'Jumlah paket', required: true, minNum: 1 },
    ])) { setBusy('edit-student', false); return; }
    try {
      await api(`/api/students/${selectedStudentId}`, { method: 'PUT', body: JSON.stringify(formDataToJson(e.target)) });
      toast('Data murid berhasil diperbarui');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('edit-student', false);
    }
  });
  $('#coach-schedule-selector')?.addEventListener('change', (e) => {
    updateUiState({ scheduleCoachId: e.target.value });
    render();
  });
  $('#admin-attendance-date')?.addEventListener('change', (e) => {
    updateUiState({ adminAttendanceDate: e.target.value || todayIso() });
    render();
  });
  $('#admin-attendance-coach')?.addEventListener('change', (e) => {
    updateUiState({ adminAttendanceCoachId: e.target.value || 'Semua' });
    render();
  });
  $$('[data-admin-tab]').forEach((el) => el.addEventListener('click', () => {
    updateUiState({ adminActionTab: el.dataset.adminTab });
    render();
  }));
  $$('[data-admin-jump]').forEach((el) => el.addEventListener('click', () => {
    if (el.dataset.adminTabTarget) uiState.adminActionTab = el.dataset.adminTabTarget;
    setActiveSection(el.dataset.adminJump);
    render();
  }));
  $$('[data-quick-attendance-student]').forEach((el) => el.addEventListener('click', async () => {
    const studentId = el.dataset.quickAttendanceStudent;
    const status = el.dataset.quickAttendanceStatus;
    const attendanceDate = el.dataset.quickAttendanceDate || todayIso();
    if (!studentId || !status) return;
    setBusy('quick-attendance', true);
    try {
      await api(`/api/students/${studentId}/attendance`, { method: 'POST', body: JSON.stringify({ date: attendanceDate, status, coachNote: `Absensi cepat admin: ${status}` }) });
      setSelectedStudentId(studentId);
      toast(`Absensi ${status} berhasil disimpan`);
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('quick-attendance', false);
    }
  }));
  $('#toggle-admin-detail-btn')?.addEventListener('click', () => {
    updateUiState({ adminDetailExpanded: !uiState.adminDetailExpanded });
    render();
  });
  $('#toggle-admin-history-btn')?.addEventListener('click', () => {
    updateUiState({ adminHistoryExpanded: !uiState.adminHistoryExpanded });
    render();
  });
  $('#delete-student-btn')?.addEventListener('click', async () => {
    const student = selectedStudent();
    if (!student) return;
    if (!confirm(`Hapus murid ${student.name}? Tindakan ini tidak bisa dibatalkan.`)) return;
    setBusy('delete-student', true);
    try {
      await api(`/api/students/${student.id}`, { method: 'DELETE' });
      toast('Murid berhasil dihapus');
      setSelectedStudentId(null);
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('delete-student', false);
    }
  });
}

function bindRecordEditorEvents() {
  attachInvoiceItemsEvents($('#record-editor-form'));
  $('#close-record-editor-btn')?.addEventListener('click', closeRecordEditor);
  $('#cancel-record-editor-btn')?.addEventListener('click', closeRecordEditor);
  $('#record-editor-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'record-editor-backdrop') closeRecordEditor();
  });
  $$('[data-record-edit]').forEach((el) => el.addEventListener('click', () => {
    openRecordEditor(el.dataset.recordEdit, el.dataset.recordStudent, el.dataset.recordId);
  }));
  $$('[data-record-delete]').forEach((el) => el.addEventListener('click', async () => {
    const type = el.dataset.recordDelete;
    const studentId = el.dataset.recordStudent;
    const recordId = el.dataset.recordId;
    const student = findStudentById(studentId);
    const record = findStudentRecord(studentId, type, recordId);
    if (!student || !record) return;
    const label = type === 'payment' ? record.month : type === 'program' ? record.name : type === 'schedule' ? `${record.day} ${record.time}` : type === 'attendance' ? record.status : record.title;
    if (!confirm(`Hapus data ${label} milik ${student.name}?`)) return;
    const busyKey = `delete-${type}-${recordId}`;
    setBusy(busyKey, true);
    try {
      await api(`/api/students/${studentId}/${type}/${recordId}`, { method: 'DELETE' });
      toast('Data berhasil dihapus');
      if (recordEditorState?.recordId === recordId && recordEditorState?.type === type) recordEditorState = null;
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(busyKey, false);
    }
  }));
  $('#record-editor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('record-editor', true);
    const type = e.target.dataset.recordType;
    const studentId = e.target.dataset.recordStudent;
    const recordId = e.target.dataset.recordId;
    try {
      syncInvoiceItemsForm(e.target);
      const payload = formDataToJson(e.target);
      if (type === 'payment') {
        const existing = findStudentRecord(studentId, type, recordId) || {};
        const file = e.target.querySelector('[name="proofFile"]')?.files?.[0];
        delete payload.proofFile;
        payload.proofName = existing.proofName || '';
        payload.proofDataUrl = existing.proofDataUrl || '';
        if (file) {
          payload.proofName = file.name;
          payload.proofDataUrl = await readFileAsDataUrl(file);
        }
      }
      await api(`/api/students/${studentId}/${type}/${recordId}`, { method: 'PUT', body: JSON.stringify(payload) });
      toast('Perubahan data berhasil disimpan');
      recordEditorState = null;
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('record-editor', false);
    }
  });
}

function bindEvents() {
  bindTopbarEvents();
  bindFilterEvents();
  bindAuditEvents();
  bindStudentActions();
  bindRecordEditorEvents();
  bindInvoiceHistoryEvents();

  async function updateCoachUnavailableSlot(day, hour, action) {
    const coach = getSelectedScheduleCoach();
    if (!coach) return toast('Coach belum dipilih', 'error');
    const normalizedHour = normalizeScheduleHour(hour);
    const existing = getCoachUnavailableSlots(coach);
    const nextSlots = action === 'block'
      ? [...existing.filter((slot) => !(String(slot.day || '').trim() === String(day || '').trim() && normalizeScheduleHour(slot.time) === normalizedHour)), { id: `off-${Date.now()}`, day, time: normalizedHour, note: '' }]
      : existing.filter((slot) => !(String(slot.day || '').trim() === String(day || '').trim() && normalizeScheduleHour(slot.time) === normalizedHour));
    const payload = { ...coach, unavailableSlots: nextSlots };
    delete payload.studentCount;
    setBusy(`coach-slot-${action}`, true);
    try {
      if (currentRole === 'coach') {
        await api('/api/coaches/me/unavailable-slots', { method: 'PUT', body: JSON.stringify({ unavailableSlots: nextSlots }) });
      } else {
        await api(`/api/coaches/${coach.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      }
      toast(action === 'block' ? 'Slot ditandai tidak melatih' : 'Slot dibuka kembali');
      await bootstrap();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(`coach-slot-${action}`, false);
    }
  }
  function getStudentPoolById(studentId) {
    const student = (appState.students || []).find((item) => String(item.id) === String(studentId));
    return String(student?.pool || '').trim();
  }

  function syncWeeklyPoolFromStudent() {
    const studentInput = $('#weekly-student-input');
    const poolInput = $('#weekly-pool-input');
    const poolPreview = $('#weekly-pool-preview');
    const pool = getStudentPoolById(studentInput?.value || '') || '-';
    if (poolInput) poolInput.value = pool;
    if (poolPreview) poolPreview.textContent = pool;
  }

  function openWeeklyScheduleModal({ mode = 'add', day = '', hour = '', studentId = '', recordId = '' } = {}) {
    const modal = $('#weekly-schedule-modal');
    const dayInput = $('#weekly-day-input');
    const timeInput = $('#weekly-time-input');
    const recordInput = $('#weekly-record-id');
    const originalStudentInput = $('#weekly-original-student-id');
    const studentInput = $('#weekly-student-input');
    const poolInput = $('#weekly-pool-input');
    const label = $('#weekly-slot-label');
    const title = $('#weekly-modal-title');
    if (!modal || !dayInput || !timeInput) return;
    dayInput.value = day || '';
    timeInput.value = normalizeScheduleHour(hour) || hour || '';
    if (recordInput) recordInput.value = recordId || '';
    if (originalStudentInput) originalStudentInput.value = studentId || '';
    if (studentInput && studentId) studentInput.value = studentId;
    const existingEntry = findWeeklyScheduleEntry(day, hour);
    if (poolInput) poolInput.value = studentId ? (getStudentPoolById(studentId) || existingEntry?.item?.pool || '') : '';
    syncWeeklyPoolFromStudent();
    const deleteBtn = $('#weekly-delete-btn');
    if (deleteBtn) {
      deleteBtn.classList.toggle('hidden', !(mode === 'edit' && recordId));
      deleteBtn.dataset.studentId = studentId || '';
      deleteBtn.dataset.recordId = recordId || '';
    }
    if (title) title.textContent = mode === 'edit' ? 'Edit murid pertama di slot' : 'Tambah murid ke slot jadwal';
    if (label) label.textContent = mode === 'edit' ? 'Mode edit akan mengganti murid/jadwal pertama pada slot ini.' : 'Mode tambah akan menambahkan murid baru ke hari, jam, dan lokasi yang sama tanpa mengganti murid lain.';
    modal.classList.remove('hidden');
  }

  function findWeeklyScheduleEntry(day, hour) {
    const normalizedHour = normalizeScheduleHour(hour);
    const students = getStudentsForScheduleCoach(getSelectedScheduleCoach());
    for (const student of students) {
      const item = (student.schedule || []).find((entry) => String(entry.day || '').trim() === String(day || '').trim() && normalizeScheduleHour(entry.time) === normalizedHour);
      if (item) return { student, item };
    }
    return null;
  }

  $('#weekly-global-action-btn')?.addEventListener('click', async () => {
    const day = $('#weekly-global-day')?.value || '';
    const hour = $('#weekly-global-hour')?.value || '';
    if (!day || !hour) return toast('Pilih hari dan jam terlebih dahulu', 'error');
    if (currentRole === 'admin') {
      const entry = findWeeklyScheduleEntry(day, hour);
      const actionType = $('#weekly-global-action-type')?.value || 'manage';
      if (actionType === 'delete') {
        if (!entry) return toast('Slot ini sudah kosong, tidak ada jadwal yang perlu dihapus', 'error');
        await deleteWeeklySchedule(entry.student.id, entry.item.id, { skipConfirm: false, closeModal: false });
        return;
      }
      if (actionType === 'edit') {
        if (!entry) return toast('Slot ini masih kosong. Gunakan Tambah murid ke slot untuk mengisi jadwal.', 'error');
        openWeeklyScheduleModal({ mode: 'edit', day, hour, studentId: entry?.student?.id || '', recordId: entry?.item?.id || '' });
        return;
      }
      openWeeklyScheduleModal({ mode: 'add', day, hour, studentId: '', recordId: '' });
      return;
    }
    if (currentRole === 'coach') {
      const existingSlot = findCoachUnavailableSlot(getSelectedScheduleCoach(), day, hour);
      await updateCoachUnavailableSlot(day, hour, existingSlot ? 'unblock' : 'block');
    }
  });
  $('#weekly-modal-close')?.addEventListener('click', () => $('#weekly-schedule-modal')?.classList.add('hidden'));
  $('#weekly-scroll-left')?.addEventListener('click', () => $('#weekly-schedule-wrapper')?.scrollBy({ left: -480, behavior: 'smooth' }));
  $('#weekly-scroll-right')?.addEventListener('click', () => $('#weekly-schedule-wrapper')?.scrollBy({ left: 480, behavior: 'smooth' }));
  async function submitWeeklyScheduleForm(form, busyKey, closeModal = false) {
    clearInlineError(form);
    const selectedStudentIdBeforeValidate = form.elements.studentId?.value || '';
    const autoPoolBeforeValidate = getStudentPoolById(selectedStudentIdBeforeValidate);
    if (form.elements.pool && !String(form.elements.pool.value || '').trim()) form.elements.pool.value = autoPoolBeforeValidate || '-';
    if (!validateClient(form, [
      { name: 'studentId', label: 'Nama murid', required: true },
      { name: 'day', label: 'Hari', required: true },
      { name: 'time', label: 'Jam', required: true },
      { name: 'pool', label: 'Lokasi otomatis dari data murid', required: true },
    ])) return;
    const payload = formDataToJson(form);
    const studentId = payload.studentId;
    const originalStudentId = payload.originalStudentId || studentId;
    const recordId = payload.recordId || '';
    delete payload.studentId;
    delete payload.originalStudentId;
    delete payload.recordId;
    payload.time = normalizeScheduleHour(payload.time) || payload.time;
    const selectedStudentForSchedule = (appState.students || []).find((student) => String(student.id) === String(studentId));
    payload.pool = String(selectedStudentForSchedule?.pool || payload.pool || '').trim() || '-';
    payload.focus = payload.focus || 'Latihan';
    setBusy(busyKey, true);
    try {
      const selectedStudent = (appState.students || []).find((student) => String(student.id) === String(studentId));
      const duplicateEntry = !recordId && selectedStudent ? (selectedStudent.schedule || []).find((entry) => String(entry.day || '').trim() === String(payload.day || '').trim() && normalizeScheduleHour(entry.time) === normalizeScheduleHour(payload.time)) : null;
      if (duplicateEntry) {
        await api(`/api/students/${studentId}/schedule/${duplicateEntry.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast('Jadwal murid ini diperbarui pada slot yang sama');
      } else if (recordId) {
        if (String(originalStudentId) !== String(studentId)) {
          await api(`/api/students/${studentId}/schedule`, { method: 'POST', body: JSON.stringify(payload) });
          await api(`/api/students/${originalStudentId}/schedule/${recordId}`, { method: 'DELETE' });
        } else {
          await api(`/api/students/${originalStudentId}/schedule/${recordId}`, { method: 'PUT', body: JSON.stringify(payload) });
        }
        toast('Jadwal latihan berhasil diperbarui');
      } else {
        await api(`/api/students/${studentId}/schedule`, { method: 'POST', body: JSON.stringify(payload) });
        toast('Jadwal latihan berhasil disimpan');
      }
      if (closeModal) $('#weekly-schedule-modal')?.classList.add('hidden');
      form.reset();
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(form, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy(busyKey, false);
    }
  }
  async function deleteWeeklySchedule(studentId, recordId, options = {}) {
    if (!studentId || !recordId) return toast('Pilih jadwal yang ingin dihapus', 'error');
    const { skipConfirm = false, closeModal = true } = options || {};
    if (!skipConfirm && !confirm('Hapus jadwal ini?')) return;
    setBusy('weekly-delete', true);
    try {
      await api(`/api/students/${studentId}/schedule/${recordId}`, { method: 'DELETE' });
      toast('Jadwal latihan berhasil dihapus');
      if (closeModal) $('#weekly-schedule-modal')?.classList.add('hidden');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('weekly-delete', false);
    }
  }

  $('#weekly-delete-btn')?.addEventListener('click', async (e) => {
    await deleteWeeklySchedule(e.currentTarget.dataset.studentId || '', e.currentTarget.dataset.recordId || '');
  });

  $('#weekly-student-input')?.addEventListener('change', syncWeeklyPoolFromStudent);
  $('#weekly-schedule-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitWeeklyScheduleForm(e.target, 'weekly-schedule', true);
  });
  $('#cancel-coach-edit-btn')?.addEventListener('click', () => { coachEditorState = null; render(); });
  $$('[data-coach-edit]').forEach((el) => el.addEventListener('click', () => { coachEditorState = el.dataset.coachEdit; render(); }));
  $('#coach-link-search')?.addEventListener('input', (e) => {
    updateUiState({ coachLinkQuery: e.target.value, coachLinkPage: 1 });
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(render, 200);
  });
  $('#coach-link-filter')?.addEventListener('change', (e) => {
    updateUiState({ coachLinkFilter: e.target.value, coachLinkPage: 1 });
    render();
  });
  $$('[data-coach-link-page]').forEach((el) => el.addEventListener('click', () => {
    const nextPage = Number(el.dataset.coachLinkPage || 1);
    if (nextPage < 1) return;
    updateUiState({ coachLinkPage: nextPage });
    render();
  }));

  $$('[data-coach-reset]').forEach((el) => el.addEventListener('click', async () => {
    const coach = (appState.coaches || []).find((item) => item.id === el.dataset.coachReset);
    if (!coach) return;
    const nextPassword = prompt(`Masukkan password baru untuk ${coach.name}`, 'coach123');
    if (nextPassword == null) return;
    if (nextPassword.trim().length < 6) return toast('Password coach minimal 6 karakter', 'error');
    const busyKey = `coach-reset-${coach.id}`;
    setBusy(busyKey, true);
    try {
      await api(`/api/coaches/${coach.id}/reset-password`, { method: 'POST', body: JSON.stringify({ password: nextPassword.trim() }) });
      toast('Password coach berhasil direset');
      await bootstrap();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(busyKey, false);
    }
  }));
  $$('[data-coach-toggle]').forEach((el) => el.addEventListener('click', async () => {
    const coach = (appState.coaches || []).find((item) => item.id === el.dataset.coachToggle);
    if (!coach) return;
    const busyKey = `coach-toggle-${coach.id}`;
    setBusy(busyKey, true);
    try {
      await api(`/api/coaches/${coach.id}/toggle-status`, { method: 'POST' });
      toast('Status coach berhasil diperbarui');
      await bootstrap();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(busyKey, false);
    }
  }));
  $$('[data-coach-delete]').forEach((el) => el.addEventListener('click', async () => {
    const coach = (appState.coaches || []).find((item) => item.id === el.dataset.coachDelete);
    if (!coach) return;
    if (!confirm(`Hapus akun coach ${coach.name}? Murid binaan akan di-set ke Belum ditentukan.`)) return;
    const busyKey = `coach-delete-${coach.id}`;
    setBusy(busyKey, true);
    try {
      await api(`/api/coaches/${coach.id}`, { method: 'DELETE' });
      if (coachEditorState === coach.id) coachEditorState = null;
      toast('Akun coach berhasil dihapus');
      await bootstrap();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(busyKey, false);
    }
  }));
  $('#coach-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('coach-form', true);
    if (!validateClient(e.target, [
      { name: 'name', label: 'Nama coach', required: true },
      { name: 'username', label: 'Username coach', required: true, min: 3 },
    ])) { setBusy('coach-form', false); return; }
    try {
      const payload = formDataToJson(e.target);
      payload.assignedStudentIds = [...document.querySelectorAll('[name="assignedStudentIds"]:checked'), ...document.querySelectorAll('input[type="hidden"][name="assignedStudentIds"]')].map((input) => input.value).filter((value, index, arr) => value && arr.indexOf(value) === index);
      const isEdit = Boolean(coachEditorState);
      if (!isEdit && (!payload.password || String(payload.password).trim().length < 6)) throw new Error('Password coach minimal 6 karakter');
      await api(isEdit ? `/api/coaches/${coachEditorState}` : '/api/coaches', { method: isEdit ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      toast(isEdit ? 'Data coach berhasil diperbarui' : 'Akun coach berhasil dibuat');
      coachEditorState = null;
      await bootstrap();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('coach-form', false);
    }
  });


  $('#coach-earning-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('coach-earning', true);
    try {
      const payload = formDataToJson(e.target);
      const coach = (appState.coaches || []).find((item) => item.id === payload.coachId);
      if (coach) { payload.coachName = coach.name; payload.coachUsername = coach.username || ''; }
      await api('/api/finance/coach-earnings', { method: 'POST', body: JSON.stringify(payload) });
      e.target.reset();
      toast('Pendapatan coach berhasil disimpan');
      await bootstrap();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('coach-earning', false);
    }
  });

  $('#finance-transaction-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('finance-transaction', true);
    try {
      await api('/api/finance/transactions', { method: 'POST', body: JSON.stringify(formDataToJson(e.target)) });
      e.target.reset();
      const dateInput = e.target.querySelector('[name="date"]');
      if (dateInput) dateInput.value = todayIso();
      toast('Transaksi berhasil disimpan');
      await bootstrap();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('finance-transaction', false);
    }
  });

  $$('[data-coach-earning-pay]').forEach((el) => el.addEventListener('click', async () => {
    try {
      await api(`/api/finance/coach-earnings/${el.dataset.coachEarningPay}/pay`, { method: 'POST', body: JSON.stringify({}) });
      toast('Status pembayaran coach diperbarui');
      await bootstrap();
    } catch (err) { toast(err.message, 'error'); }
  }));

  $$('[data-coach-earning-reset]').forEach((el) => el.addEventListener('click', async () => {
    try {
      await api(`/api/finance/coach-earnings/${el.dataset.coachEarningReset}/reset`, { method: 'POST', body: JSON.stringify({}) });
      toast('Status pendapatan coach berhasil di-reset');
      await bootstrap();
    } catch (err) { toast(err.message, 'error'); }
  }));

  $$('[data-coach-earning-delete]').forEach((el) => el.addEventListener('click', async () => {
    try {
      await api(`/api/finance/coach-earnings/${el.dataset.coachEarningDelete}`, { method: 'DELETE' });
      toast('Data pendapatan coach dihapus');
      await bootstrap();
    } catch (err) { toast(err.message, 'error'); }
  }));

  $$('[data-finance-transaction-delete]').forEach((el) => el.addEventListener('click', async () => {
    try {
      await api(`/api/finance/transactions/${el.dataset.financeTransactionDelete}`, { method: 'DELETE' });
      toast('Transaksi dihapus');
      await bootstrap();
    } catch (err) { toast(err.message, 'error'); }
  }));

  $('#finance-report-range')?.addEventListener('change', (e) => {
    const nextRange = e.target.value || 'this-month';
    updateUiState({ financeReportRange: nextRange, financeReportStartDate: nextRange === 'custom' ? (uiState.financeReportStartDate || todayIso()) : uiState.financeReportStartDate, financeReportEndDate: nextRange === 'custom' ? (uiState.financeReportEndDate || todayIso()) : uiState.financeReportEndDate, financeFilterMonth: nextRange === 'this-month' ? (uiState.financeFilterMonth || currentMonthKey()) : uiState.financeFilterMonth });
    render();
  });
  $('#finance-filter-month')?.addEventListener('change', (e) => { updateUiState({ financeFilterMonth: e.target.value || currentMonthKey() }); render(); });
  $('#finance-report-start')?.addEventListener('change', (e) => { updateUiState({ financeReportStartDate: e.target.value || '' }); render(); });
  $('#finance-report-end')?.addEventListener('change', (e) => { updateUiState({ financeReportEndDate: e.target.value || '' }); render(); });
  $('#finance-filter-category')?.addEventListener('change', (e) => { updateUiState({ financeFilterCategory: e.target.value || 'Semua', financeTransactionPage: 1 }); render(); });
  $('#finance-filter-payment-method')?.addEventListener('change', (e) => { updateUiState({ financeFilterPaymentMethod: e.target.value || 'Semua', financeTransactionPage: 1 }); render(); });
  $('#finance-filter-status')?.addEventListener('change', (e) => { updateUiState({ financeFilterStatus: e.target.value || 'Semua', financeTransactionPage: 1 }); render(); });
  $('#finance-transaction-search')?.addEventListener('input', (e) => { updateUiState({ financeTransactionSearch: e.target.value || '', financeTransactionPage: 1 }); render(); });
  $('#finance-page-size')?.addEventListener('change', (e) => { updateUiState({ financeTransactionPageSize: Number(e.target.value || 10), financeTransactionPage: 1 }); render(); });
  $('#finance-page-prev')?.addEventListener('click', () => { updateUiState({ financeTransactionPage: Math.max(1, Number(uiState.financeTransactionPage || 1) - 1) }); render(); });
  $('#finance-page-next')?.addEventListener('click', () => { updateUiState({ financeTransactionPage: Number(uiState.financeTransactionPage || 1) + 1 }); render(); });
  $('#finance-coach-filter')?.addEventListener('change', (e) => { updateUiState({ financeCoachFilter: e.target.value || 'Semua' }); render(); });
  $('#download-finance-excel-btn')?.addEventListener('click', async () => { try { await downloadFinanceReport('xlsx'); toast('Export Excel berhasil diunduh'); } catch (err) { toast(err.message, 'error'); } });
  $('#download-finance-csv-btn')?.addEventListener('click', async () => { try { await downloadFinanceReport('csv'); toast('Export CSV berhasil diunduh'); } catch (err) { toast(err.message, 'error'); } });
  $('#export-finance-pdf-btn')?.addEventListener('click', () => printFinanceReport());
  $('#print-finance-report-btn')?.addEventListener('click', () => printFinanceReport());

  $('#toggle-login-password')?.addEventListener('click', () => {
    const passwordInput = $('#login-form [name="password"]');
    const toggleBtn = $('#toggle-login-password');
    if (!passwordInput || !toggleBtn) return;
    const showing = passwordInput.getAttribute('type') === 'text';
    passwordInput.setAttribute('type', showing ? 'password' : 'text');
    toggleBtn.textContent = showing ? 'Lihat' : 'Sembunyikan';
    toggleBtn.setAttribute('aria-label', showing ? 'Tampilkan password' : 'Sembunyikan password');
    toggleBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
  });

  $('#login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('login', true);
    if (!validateClient(e.target, [
      { name: 'username', label: 'Username', required: true, min: 3 },
      { name: 'password', label: 'Password', required: true, min: 6 },
    ])) { setBusy('login', false); return; }
    try {
      const payload = formDataToJson(e.target);
      const res = await api('/api/login', { method: 'POST', body: JSON.stringify(payload) });
      setToken(res.token);
      setCurrentRole(res.user?.role || null);
      setActiveSection(res.user?.role === 'admin' ? 'overview' : res.user?.role === 'coach' ? 'overview' : 'overview');
      toast('Login berhasil');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('login', false);
    }
  });

  $$('[data-pick-student]').forEach((el) => el.addEventListener('click', () => {
    setSelectedStudentId(el.dataset.pickStudent);
    updateUiState({ journalPage: 1 });
    render();
    applySelectedStudentDefaults();
  }));

  $$('[data-coach-journal-student]').forEach((el) => el.addEventListener('click', () => {
    setSelectedStudentId(el.dataset.coachJournalStudent);
    updateUiState({ journalPage: 1 });
    jumpToSection('journal');
    render();
    applySelectedStudentDefaults();
  }));


  $$('.coach-journal-template').forEach((el) => el.addEventListener('click', () => {
    const form = $('#journal-form');
    if (!form) return;
    const material = form.querySelector('[name="material"]');
    const progress = form.querySelector('[name="progress"]');
    const target = form.querySelector('[name="nextTarget"]');
    const note = form.querySelector('[name="coachNote"]');
    if (material) material.value = el.dataset.templateMaterial || '';
    if (progress) progress.value = el.dataset.templateProgress || 'Baik';
    if (target) target.value = el.dataset.templateTarget || '';
    if (note) note.value = el.dataset.templateNote || '';
    const date = form.querySelector('[name="date"]');
    if (date && !date.value) date.value = todayIso();
    toast('Template jurnal diterapkan');
  }));

  $('#add-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('add-student', true);
    if (!validateClient(e.target, [
      { name: 'username', label: 'Username', required: true, min: 3 },
      { name: 'name', label: 'Nama', required: true },
      { name: 'level', label: 'Level', required: true },
      { name: 'ageCategory', label: 'Kategori umur', required: true },
      { name: 'coach', label: 'Coach', required: true },
      { name: 'packageSessionTotal', label: 'Jumlah paket', required: true, minNum: 1 },
      { name: 'monthlyFee', label: 'Biaya bulanan', minNum: 0 },
    ])) { setBusy('add-student', false); return; }
    try {
      await api('/api/students', { method: 'POST', body: JSON.stringify(formDataToJson(e.target)) });
      e.target.reset();
      toast('Murid baru berhasil ditambahkan');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('add-student', false);
    }
  });

  $('#attendance-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('attendance', true);
    if (!validateClient(e.target, [
      { name: 'date', label: 'Tanggal', required: true },
      { name: 'status', label: 'Status kehadiran', required: true },
    ])) { setBusy('attendance', false); return; }
    try {
      const payload = formDataToJson(e.target);
      const studentId = payload.studentId || selectedStudentId;
      delete payload.studentId;
      if (!studentId) throw new Error('Pilih murid terlebih dahulu.');
      await api(`/api/students/${studentId}/attendance`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      e.target.reset();
      toast('Absensi admin berhasil disimpan');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('attendance', false);
    }
  });

  $('#journal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('journal', true);
    if (!validateClient(e.target, [
      { name: 'date', label: 'Tanggal', required: true },
      { name: 'material', label: 'Materi latihan', required: true },
      { name: 'progress', label: 'Perkembangan', required: true },
      { name: 'coachNote', label: 'Catatan Coach', required: true },
    ])) { setBusy('journal', false); return; }
    try {
      const payload = formDataToJson(e.target);
      const title = payload.material || 'Rapot latihan';
      const note = composeMiniReportNote(payload);
      const skillProgress = collectSkillProgressFromForm(e.target);
      await api(`/api/students/${selectedStudentId}/development`, {
        method: 'POST',
        body: JSON.stringify({ title, note, date: payload.date, skillProgress }),
      });
      e.target.reset();
      updateUiState({ journalPage: 1 });
      toast('Rapot mini berhasil disimpan');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('journal', false);
    }
  });


  $('#skill-progress-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('skill-progress', true);
    if (!validateClient(e.target, [
      { name: 'date', label: 'Tanggal update', required: true },
    ])) { setBusy('skill-progress', false); return; }
    try {
      const payload = formDataToJson(e.target);
      const skillProgress = collectSkillProgressFromForm(e.target);
      const noteText = String(payload.note || '').trim() || 'Capaian renang diperbarui oleh coach.';
      const note = composeMiniReportNote({
        material: 'Update capaian renang',
        progress: `${skillProgress.overall}% progress aktual`,
        coachNote: noteText,
        nextTarget: 'Lanjutkan latihan sesuai kebutuhan dan kemampuan murid.',
      });
      await api(`/api/students/${selectedStudentId}/development`, {
        method: 'POST',
        body: JSON.stringify({ title: 'Update capaian renang', note, date: payload.date, skillProgress }),
      });
      e.target.reset();
      toast('Capaian renang berhasil disimpan');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('skill-progress', false);
    }
  });

  $('#schedule-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('schedule', true);
    if (!validateClient(e.target, [
      { name: 'day', label: 'Hari', required: true },
      { name: 'time', label: 'Jam', required: true },
    ])) { setBusy('schedule', false); return; }
    try {
      await api(`/api/students/${selectedStudentId}/schedule`, { method: 'POST', body: JSON.stringify(formDataToJson(e.target)) });
      e.target.reset();
      toast('Jadwal berhasil ditambahkan');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('schedule', false);
    }
  });

  $('#program-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('program', true);
    if (!validateClient(e.target, [
      { name: 'name', label: 'Nama program', required: true },
      { name: 'target', label: 'Target', required: true },
      { name: 'done', label: 'Progress', required: true, minNum: 0, maxNum: 100 },
    ])) { setBusy('program', false); return; }
    try {
      await api(`/api/students/${selectedStudentId}/program`, { method: 'POST', body: JSON.stringify(formDataToJson(e.target)) });
      e.target.reset();
      toast('Program latihan berhasil ditambahkan');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('program', false);
    }
  });



  $('#refill-package-btn')?.addEventListener('click', async () => {
    const student = selectedStudent();
    if (!student) return toast('Pilih murid terlebih dahulu', 'error');
    const packageSessionTotal = Number(window.prompt('Masukkan jumlah paket baru sesuai kebutuhan (contoh: 6, 10, 20)', String(parseStudentPackageSessionTotal(student) || 4)) || 0);
    if (!packageSessionTotal) return;
    const packageName = buildPackageLabel(getStudentCategoryMeta(student).key, packageSessionTotal);
    try {
      setBusy('refill-package', true);
      await api(`/api/students/${student.id}/package-refill`, { method: 'POST', body: JSON.stringify({ packageSessionTotal, packageName }) });
      toast(`Paket baru ${packageName} berhasil diisi ulang`);
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('refill-package', false);
    }
  });

  $('#reset-package-btn')?.addEventListener('click', async () => {
    const student = selectedStudent();
    if (!student) return toast('Pilih murid terlebih dahulu', 'error');
    const packageSessionTotal = Number(window.prompt('Reset paket aktif ke jumlah sesi berapa?', String(parseStudentPackageSessionTotal(student) || 4)) || 0);
    if (!packageSessionTotal) return;
    const packageName = buildPackageLabel(getStudentCategoryMeta(student).key, packageSessionTotal);
    try {
      setBusy('reset-package', true);
      await api(`/api/students/${student.id}/package-reset`, { method: 'POST', body: JSON.stringify({ packageSessionTotal, packageName }) });
      toast(`Paket ${packageName} berhasil direset`);
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('reset-package', false);
    }
  });

  $('#scroll-attendance-history-btn')?.addEventListener('click', () => {
    $('#attendance-history-target')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#scroll-admin-history-btn')?.addEventListener('click', () => {
    $('#admin-history-scroll-target')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#invoice-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('invoice-settings', true);
    try {
      const payload = formDataToJson(e.target);
      const settings = await api('/api/invoice-settings', { method: 'PUT', body: JSON.stringify(payload) });
      setAppState({ ...appState, invoiceSettings: settings });
      toast('Pengaturan invoice berhasil disimpan.');
      await bootstrap();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('invoice-settings', false);
    }
  });

  $('#payment-form')?.addEventListener('change', (e) => {
    if (e.target.name === 'studentId') syncPaymentStudentContext(true);
  });

  $('#add-student-form [name="trainingCategory"]')?.addEventListener('input', (e) => syncStudentCategoryFields(e.target.form, true));
  $('#add-student-form [name="packageSessionTotal"]')?.addEventListener('input', (e) => syncStudentCategoryFields(e.target.form, true));
  $('#edit-student-form [name="trainingCategory"]')?.addEventListener('input', (e) => syncStudentCategoryFields(e.target.form, true));
  $('#edit-student-form [name="packageSessionTotal"]')?.addEventListener('input', (e) => syncStudentCategoryFields(e.target.form, true));

  $('#payment-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearInlineError(e.target);
    setBusy('payment', true);
    if (!validateClient(e.target, [
      { name: 'studentId', label: 'Nama murid', required: true },
      { name: 'month', label: 'Bulan', required: true },
      { name: 'amount', label: 'Jumlah', required: true, minNum: 1 },
    ])) { setBusy('payment', false); return; }
    try {
      const payload = formDataToJson(e.target);
      const studentId = payload.studentId || selectedStudentId;
      if (!studentId) throw new Error('Pilih murid terlebih dahulu sebelum menyimpan pembayaran.');
      delete payload.studentId;
      const file = e.target.querySelector('[name="proofFile"]')?.files?.[0];
      delete payload.proofFile;
      if (file) {
        payload.proofName = file.name;
        payload.proofDataUrl = await readFileAsDataUrl(file);
      }
      const payment = await api(`/api/students/${studentId}/payment`, { method: 'POST', body: JSON.stringify(payload) });
      const invoiceMeta = await apiBlobWithMeta(`/api/students/${studentId}/payment/${payment.id}/invoice.pdf`);
      const invoiceUrl = URL.createObjectURL(invoiceMeta.blob);
      window.open(invoiceUrl, '_blank', 'noopener,noreferrer');
      triggerBlobDownload(invoiceMeta.blob, invoiceMeta.filename || `invoice-${payment.month || 'pembayaran'}.pdf`);
      setTimeout(() => URL.revokeObjectURL(invoiceUrl), 60_000);
      e.target.reset();
      syncPaymentStudentContext(true);
      toast('Pembayaran berhasil disimpan. Invoice dibuka dan file PDF langsung ter-download.');
      await bootstrap();
      applySelectedStudentDefaults();
    } catch (err) {
      inlineError(e.target, err.message);
      toast(err.message, 'error');
    } finally {
      setBusy('payment', false);
    }
  });
}

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName || '';
  const editing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
  if (e.key === '/' && !editing && token) {
    e.preventDefault();
    if (currentRole !== 'student') jumpToSection('students');
    setTimeout(() => $('#student-search')?.focus(), 40);
  }
  if (e.key.toLowerCase() === 'n' && !editing && token && currentRole !== 'student') {
    e.preventDefault();
    jumpToSection('forms');
    applySelectedStudentDefaults();
  }
});

bootstrap();
