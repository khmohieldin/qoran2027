'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = (id) => ($('#' + id) ? $('#' + id).value.trim() : '');
const fmt = (v) => v ? String(v).replace('T', ' ').slice(0, 16) : '—';

let me = null;
let financeEntries = [];
let financeIsSuper = false;
let finAllowed = [];
let levelsCache = [];
let pPage = 1;

const PANEL_TITLES = {
  overview: 'نظرة عامة', participants: 'إدارة المتسابقين', accepted: 'المقبولون وقوائم الأسماء',
  levels: 'مستويات الحفظ', results: 'إدارة النتائج', news: 'الأخبار والإعلانات',
  sponsors: 'الرعاة والداعمون', finance: 'بنك المسابقة', settings: 'إعدادات الموقع', users: 'المستخدمون والصلاحيات',
  logs: 'سجل العمليات', backup: 'النسخ الاحتياطي'
};
const PANEL_ACCESS = {
  super_admin: Object.keys(PANEL_TITLES),
  competition_manager: ['overview', 'participants', 'accepted', 'levels', 'results', 'news', 'sponsors', 'settings'],
  registration_officer: ['overview', 'participants', 'accepted', 'levels'],
  results_officer: ['overview', 'results', 'levels', 'news']
};

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  let data;
  try { data = await res.json(); } catch { data = { ok: false, error: 'استجابة غير صالحة' }; }
  if (res.status === 401 && path !== '/api/admin/login') { showLogin(); throw new Error('انتهت الجلسة'); }
  if (!res.ok || data.ok === false) throw new Error(data.error || `خطأ ${res.status}`);
  return data;
}
function toast(message, type = '') {
  const el = document.createElement('div'); el.className = 'toast ' + type; el.textContent = message;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), 3800);
}
function showLogin() { $('#appView').hidden = true; $('#loginView').style.display = 'grid'; }
function showApp() { $('#loginView').style.display = 'none'; $('#appView').hidden = false; decorateTables(); }

/* ---------- المظهر ---------- */
const THEMES = ['light', 'dark', 'neon', 'gold', 'crimson'];
const THEME_NAMES = { light: 'فاتح', dark: 'داكن', neon: 'نيون', gold: 'أسود/أصفر', crimson: 'أحمر' };
function adminTheme() { try { return localStorage.getItem('qan_admin_theme') || 'auto'; } catch { return 'auto'; } }
function applyAdminTheme(mode) {
  const theme = THEMES.includes(mode) ? mode : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  const btn = $('#adminThemeToggle');
  if (btn) { btn.classList.toggle('is-dark', theme !== 'light'); btn.title = 'المظهر: ' + THEME_NAMES[theme]; }
}
$('#adminThemeToggle').onclick = () => {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length] || 'light';
  try { localStorage.setItem('qan_admin_theme', next); } catch { /* ignore */ }
  applyAdminTheme(next); toast('مظهر اللوحة: ' + THEME_NAMES[next]);
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (adminTheme() === 'auto') applyAdminTheme('auto'); });

/* ---------- جداول الهاتف ---------- */
function decorateTables() {
  $$('.table-wrap table').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim());
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => td.setAttribute('data-label', heads[i] || '')));
  });
}
new MutationObserver(() => decorateTables()).observe(document.getElementById('appView'), { childList: true, subtree: true });

/* ---------- modal ---------- */
function openModal({ title, body, buttons = [], small = false }) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = body;
  $('#modal').classList.toggle('small', small);
  const foot = $('#modalFoot'); foot.innerHTML = '';
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.className = 'btn ' + (b.cls || 'btn-ghost'); btn.textContent = b.label;
    btn.onclick = async () => { try { await b.onClick(); } catch (e) { toast(e.message, 'error'); } };
    foot.appendChild(btn);
  }
  $('#modalBackdrop').classList.add('open');
}
function closeModal() { $('#modalBackdrop').classList.remove('open'); }
$('#modalClose').onclick = closeModal;
$('#modalBackdrop').addEventListener('click', (e) => { if (e.target.id === 'modalBackdrop') closeModal(); });
function confirmBox(message, onYes) {
  openModal({ title: 'تأكيد العملية', small: true, body: `<p style="margin:0">${esc(message)}</p>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'تأكيد', cls: 'btn-danger', onClick: async () => { await onYes(); closeModal(); } }] });
}

/* ---------- صور ---------- */
function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error('صيغة الصورة غير مدعومة'));
    if (file.size > 12 * 1024 * 1024) return reject(new Error('الصورة كبيرة جدًا'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('تعذّر فتح الصورة'));
      img.onload = () => {
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale)); c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function bindImage(inputSelector, previewSelector) {
  const input = $(inputSelector), preview = $(previewSelector);
  if (!input) return;
  input.onchange = async () => {
    try { const data = await compressImage(input.files[0]); if (preview) { preview.src = data || ''; preview.style.display = data ? 'block' : 'none'; } }
    catch (e) { input.value = ''; toast(e.message, 'error'); }
  };
}
const levelOptions = (selected, empty = false) =>
  `${empty ? '<option value="">— بدون مستوى —</option>' : ''}` +
  levelsCache.map((l) => `<option value="${l.id}" ${String(selected) === String(l.id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
const statusOptions = (selected) => ['جديد', 'تم تأكيد التسجيل', 'مؤهل للاختبار', 'تم الاختبار', 'متأهل للمرحلة التالية', 'فائز', 'غير مستكمل']
  .map((s) => `<option ${s === selected ? 'selected' : ''}>${s}</option>`).join('');
const statusClass = (s) => ({ 'جديد': 'new', 'تم تأكيد التسجيل': 'ok', 'مؤهل للاختبار': 'warn', 'تم الاختبار': '', 'متأهل للمرحلة التالية': 'ok', 'فائز': 'ok', 'غير مستكمل': 'bad' }[s] || '');

/* ---------- دخول ---------- */
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const btn = $('#loginBtn'); btn.disabled = true; $('#loginError').style.display = 'none';
  try {
    const res = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ username: val('username'), password: $('#password').value }) });
    me = res.user; await afterLogin();
  } catch (err) { $('#loginError').textContent = err.message; $('#loginError').style.display = 'block'; }
  finally { btn.disabled = false; }
});
$('#logoutBtn').onclick = async () => { try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* ignore */ } me = null; showLogin(); };

async function afterLogin() {
  if (me && me.active === false) {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* ignore */ }
    me = null; showLogin();
    toast('حسابك موقوف من الإدارة', 'error');
    return;
  }
  showApp(); applyAdminTheme(adminTheme());
  $('#userLabel').innerHTML = `<span class="avatar" aria-hidden="true">${esc(String(me.full_name || '?').trim().charAt(0))}</span><span class="user-mail">مرحبًا، <strong>${esc(me.full_name)}</strong></span>`;
  const roleNames = { super_admin: 'المدير العام', competition_manager: 'مدير المسابقة', registration_officer: 'مسؤول التسجيل', results_officer: 'مسؤول النتائج' };
  $('#roleBadge').textContent = roleNames[me.role] || me.role;
  const allowed = (Array.isArray(me.panels) && me.panels.length) ? me.panels : (PANEL_ACCESS[me.role] || []);
  $$('.nav-item[data-panel]').forEach((b) => { b.hidden = !allowed.includes(b.dataset.panel); });
  try {
    const fm = await api('/api/admin/finance/meta');
    financeIsSuper = !!fm.isSuper;
    const fn = $('#financeNav');
    const financePanelOk = !Array.isArray(me.panels) || me.panels.includes('finance');
    if (fn && fm.canView && financePanelOk) fn.hidden = false;
  } catch { /* القسم مخفي لغير المسموح لهم */ }
  await loadLevels(true); await loadParticipants(); await loadOverview();
}

/* ---------- تنقل ---------- */
$$('.nav-item[data-panel]').forEach((btn) => btn.onclick = async () => {
  if (innerWidth <= 900) { $('.layout')?.classList.remove('drawer-open'); const bd = $('#sidebarBackdrop'); if (bd) bd.hidden = true; }
  $$('.nav-item').forEach((b) => b.classList.remove('active')); btn.classList.add('active');
  const key = btn.dataset.panel;
  $$('.panel').forEach((p) => p.classList.remove('active'));
  $('#panel-' + key).classList.add('active');
  $('#panelTitle').textContent = PANEL_TITLES[key];
  const crumb = $('#crumbPage'); if (crumb) crumb.textContent = PANEL_TITLES[key];
  const loaders = { overview: loadOverview, participants: loadParticipants, accepted: loadAccepted, levels: loadLevelsTable,
    results: loadResults, news: loadNews, sponsors: loadSponsors, finance: loadFinance, settings: loadSettings, users: loadUsers, logs: loadLogs };
  if (loaders[key]) { try { await loaders[key](); } catch (e) { toast(e.message, 'error'); } }
});

/* ---------- السايدبار: طيّ عالأيقونات (سطح المكتب) + درج (موبايل) ---------- */
const sidebarLayout = $('.layout');
try { if (localStorage.getItem('qan_admin_sidebar') === 'collapsed' && innerWidth > 900) sidebarLayout?.classList.add('collapsed'); } catch { /* ignore */ }
$('#sidebarToggle')?.addEventListener('click', () => {
  const bd = $('#sidebarBackdrop');
  if (innerWidth <= 900) {
    const open = sidebarLayout?.classList.toggle('drawer-open');
    if (bd) bd.hidden = !open;
  } else {
    const c = sidebarLayout?.classList.toggle('collapsed');
    try { localStorage.setItem('qan_admin_sidebar', c ? 'collapsed' : 'open'); } catch { /* ignore */ }
    if (bd) bd.hidden = true;
  }
});
$('#sidebarBackdrop')?.addEventListener('click', () => { sidebarLayout?.classList.remove('drawer-open'); const bd = $('#sidebarBackdrop'); if (bd) bd.hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { sidebarLayout?.classList.remove('drawer-open'); const bd = $('#sidebarBackdrop'); if (bd) bd.hidden = true; } });
$('#globalSearch')?.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const q = e.target.value.trim();
  document.querySelector('[data-panel="participants"]')?.click();
  const ps = $('#pSearch');
  if (ps) { ps.value = q; ps.dispatchEvent(new Event('input', { bubbles: true })); }
});

/* ---------- نظرة عامة ---------- */
async function loadOverview() {
  const { overview: o } = await api('/api/admin/overview');
  const cards = [['👥', o.total, 'إجمالي المتسابقين'], ['🆕', o.new, 'تسجيلات جديدة'], ['✅', o.confirmed, 'تسجيلات مؤكدة'],
    ['🎓', o.qualified, 'متأهلون'], ['🏆', o.winners, 'فائزون']];
  $('#statCards').innerHTML = cards.map(([em, n, l]) => `<div class="stat"><span class="em">${em}</span><b>${n}</b><span>${l}</span></div>`).join('');
  const max = Math.max(1, ...o.levels.map((x) => x.n));
  $('#overviewLevels').innerHTML = o.levels.length
    ? o.levels.map((l) => `<div class="bar-row"><div class="bar-head"><span>${esc(l.name)}</span><b>${l.n}</b></div><div class="bar-track"><div class="bar-fill" style="width:${(l.n / max) * 100}%"></div></div></div>`).join('')
    : '<div class="empty">لا توجد بيانات بعد</div>';
  const smax = Math.max(1, ...o.statuses.map((x) => x.n));
  $('#overviewStatuses').innerHTML = o.statuses.length
    ? o.statuses.map((s) => `<div class="bar-row"><div class="bar-head"><span class="pill ${statusClass(s.status)}">${esc(s.status)}</span><b>${s.n}</b></div><div class="bar-track"><div class="bar-fill" style="width:${(s.n / smax) * 100}%"></div></div></div>`).join('')
    : '<div class="empty">لا توجد بيانات بعد</div>';
  $('#recentLogs').innerHTML = o.recent.length
    ? o.recent.map((r) => `<tr><td>${esc(r.username)}</td><td><span class="pill">${esc(r.action)}</span></td><td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.details)}</td><td>${fmt(r.created_at)}</td></tr>`).join('')
    : '<tr><td colspan="4" class="empty">لا توجد عمليات بعد</td></tr>';
}

/* ---------- مستويات ---------- */
async function loadLevels(silent = false) {
  const { levels } = await api('/api/admin/levels'); levelsCache = levels;
  for (const id of ['pLevel', 'rLevel', 'publishLevel', 'aLevel']) {
    const el = $('#' + id); if (!el) continue; const current = el.value;
    el.innerHTML = '<option value="">كل المستويات</option>' + levels.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
    el.value = current;
  }
  return silent;
}
async function loadLevelsTable() {
  const { levels } = await api('/api/admin/levels'); levelsCache = levels;
  const { overview: o } = await api('/api/admin/overview'); const counts = {};
  (o.levels || []).forEach((l) => { counts[l.id] = l.n; });
  $('#levelsBody').innerHTML = levels.map((l) => `<tr><td>${l.id}</td><td><strong>${esc(l.name)}</strong></td><td>${counts[l.id] ?? 0}</td><td>${l.sort_order}</td>
    <td><span class="pill ${l.active ? 'ok' : 'bad'}">${l.active ? 'مفعّل' : 'موقوف'}</span></td>
    <td><div class="actions"><button class="btn btn-ghost btn-sm" data-act="edit" data-id="${l.id}">✎</button><button class="btn btn-danger btn-sm" data-act="delete" data-id="${l.id}">🗑</button></div></td></tr>`).join('');
  $$('#levelsBody [data-act]').forEach((b) => b.onclick = () => {
    const l = levels.find((x) => x.id === Number(b.dataset.id));
    if (b.dataset.act === 'edit') openLevelForm(l);
    else confirmBox(`حذف المستوى «${l.name}»؟`, async () => { await api('/api/admin/levels/' + l.id, { method: 'DELETE' }); toast('تم الحذف'); loadLevelsTable(); loadLevels(true); });
  });
}
function openLevelForm(l = null) {
  const edit = !!l;
  openModal({ title: edit ? 'تعديل المستوى' : 'مستوى جديد', small: true,
    body: `<div class="field"><label>اسم المستوى</label><input type="text" id="l_name" value="${esc(l?.name || '')}" placeholder="مثال: 3 أجزاء"></div>
      <div class="field"><label>ترتيب الظهور</label><input type="number" id="l_order" value="${l?.sort_order ?? 99}"></div>
      <div class="field"><label>الحالة</label><select id="l_active"><option value="1" ${l?.active !== false ? 'selected' : ''}>مفعّل</option><option value="0" ${l?.active === false ? 'selected' : ''}>موقوف</option></select></div>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const name = val('l_name'); if (!name) { toast('اسم المستوى مطلوب', 'error'); return; }
      await api('/api/admin/levels' + (edit ? '/' + l.id : ''), { method: edit ? 'PUT' : 'POST', body: JSON.stringify({ name, sort_order: Number($('#l_order').value) || 0, active: $('#l_active').value === '1' }) });
      toast('تم الحفظ'); closeModal(); loadLevelsTable(); loadLevels(true);
    } }] });
}
$('#addLevel').onclick = () => openLevelForm();

/* ---------- المتسابقون ---------- */
async function loadParticipants() {
  const q = new URLSearchParams({ q: val('pSearch'), level_id: $('#pLevel').value, status: $('#pStatus').value, sort: $('#pSort').value, page: String(pPage), perPage: '20' });
  const { participants: rows, total, pages, page } = await api('/api/admin/participants?' + q);
  $('#participantsBody').innerHTML = rows.length ? rows.map((r) => `<tr>
    <td data-label="الصورة">${r.photo ? `<img class="thumb photo-clickable" src="${esc(r.photo)}" data-zoom-src="${esc(r.photo)}" data-zoom-cap="${esc(r.full_name)}" title="اضغط للتكبير" alt="${esc(r.full_name)}">` : '<div class="thumb" style="display:grid;place-items:center">👤</div>'}</td>
    <td data-label="الاسم"><strong>${esc(r.full_name)}</strong></td><td data-label="المستوى">${esc(r.level_name || '—')}</td>
    <td data-label="الهاتف" dir="ltr">${esc(r.phone || '—')}</td><td data-label="الشيخ">${esc(r.teacher_name || '—')}</td>
    <td data-label="الحالة"><span class="pill ${statusClass(r.status)}">${esc(r.status)}</span></td><td data-label="التاريخ">${fmt(r.created_at)}</td>
    <td data-label="إجراءات"><div class="actions">
      <button class="btn btn-ghost btn-sm" data-act="view" data-id="${r.id}">👁</button>
      <button class="btn btn-ghost btn-sm" data-act="edit" data-id="${r.id}">✎</button>
      <button class="btn btn-ghost btn-sm" data-act="status" data-id="${r.id}">🔄</button>
      <button class="btn btn-danger btn-sm" data-act="delete" data-id="${r.id}">🗑</button></div></td></tr>`).join('')
    : '<tr><td colspan="8" class="empty">لا يوجد متسابقون مطابقون</td></tr>';
  $('#participantsPager').innerHTML = `الإجمالي: ${total} — صفحة ${page} من ${pages}` +
    `<button class="btn btn-ghost btn-sm" id="prevPage" ${page <= 1 ? 'disabled' : ''}>السابق</button><button class="btn btn-ghost btn-sm" id="nextPage" ${page >= pages ? 'disabled' : ''}>التالي</button>`;
  $('#prevPage').onclick = () => { pPage = Math.max(1, pPage - 1); loadParticipants(); };
  $('#nextPage').onclick = () => { pPage = Math.min(pages, pPage + 1); loadParticipants(); };
  $$('#participantsBody [data-act]').forEach((b) => b.onclick = () => participantAction(b.dataset.act, Number(b.dataset.id)));
}
let searchTimer;
$('#pSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { pPage = 1; loadParticipants(); }, 300); });
['pLevel', 'pStatus', 'pSort'].forEach((id) => $('#' + id).addEventListener('change', () => { pPage = 1; loadParticipants(); }));
$('#pReset').onclick = () => { $('#pSearch').value = ''; $('#pLevel').value = ''; $('#pStatus').value = ''; $('#pSort').value = 'name'; pPage = 1; loadParticipants(); };
$('#exportBtn').onclick = async () => {
  try {
    const q = new URLSearchParams({ q: val('pSearch'), level_id: $('#pLevel').value, status: $('#pStatus').value });
    const res = await fetch('/api/admin/participants/export?' + q);
    if (!res.ok) throw new Error('تعذّر التصدير');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a'); a.href = url;
    a.download = 'participants_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click(); URL.revokeObjectURL(url);
  } catch (e) { toast(e.message, 'error'); }
};

async function participantAction(act, id) {
  if (act === 'view') {
    const { participant: p } = await api('/api/admin/participants/' + id);
    const f = (l, v) => `<div><small>${l}</small><strong>${esc(v || '—')}</strong></div>`;
    openModal({ title: 'بيانات المتسابق', body: `${p.photo ? `<img class="photo-clickable" src="${esc(p.photo)}" data-zoom-src="${esc(p.photo)}" data-zoom-cap="${esc(p.full_name)}" title="اضغط للتكبير" alt="${esc(p.full_name)}" style="max-width:140px;border-radius:11px;margin-bottom:12px">` : ''}
      <div class="detail-grid">${f('الاسم الرباعي', p.full_name)}${f('المستوى', p.level_name)}${f('تاريخ الميلاد', p.birth_date)}${f('الهاتف', p.phone)}
      ${f('واتساب', p.whatsapp)}${f('ولي الأمر', p.guardian_phone)}${f('العنوان', p.address)}${f('الشيخ', p.teacher_name)}
      ${f('هاتف الشيخ', p.teacher_phone)}${f('الحالة', p.status)}${f('معتمد في القائمة', p.accepted ? 'نعم' : 'لا')}
      ${f('ظاهر للعامة', p.list_visible ? 'نعم' : 'لا')}${f('رقم العرض', p.list_order)}${f('ملاحظات', p.notes)}${f('تاريخ التسجيل', fmt(p.created_at))}</div>`,
      buttons: [{ label: 'إغلاق', onClick: closeModal }] });
  }
  if (act === 'edit') { const { participant: p } = await api('/api/admin/participants/' + id); openParticipantForm(p); }
  if (act === 'status') {
    openModal({ title: 'تغيير حالة المتسابق', small: true, body: `<div class="field"><label>الحالة الجديدة</label><select id="newStatus">${statusOptions('')}</select></div>`,
      buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
        await api('/api/admin/participants/' + id + '/status', { method: 'PATCH', body: JSON.stringify({ status: $('#newStatus').value }) });
        toast('تم تحديث الحالة'); closeModal(); loadParticipants(); loadOverview();
      } }] });
  }
  if (act === 'delete') {
    const { participant: p } = await api('/api/admin/participants/' + id);
    confirmBox(`هل تريد حذف المتسابق «${p.full_name}» نهائيًا؟`, async () => {
      await api('/api/admin/participants/' + id, { method: 'DELETE' }); toast('تم الحذف'); loadParticipants(); loadOverview(); loadAccepted();
    });
  }
}
function openParticipantForm(p = null) {
  const edit = !!p;
  const body = `<div class="grid-form">
    <div class="field full"><label>الاسم الرباعي *</label><input type="text" id="f_name" value="${esc(p?.full_name || '')}"></div>
    <div class="field"><label>تاريخ الميلاد</label><input type="date" id="f_birth" value="${esc(p?.birth_date || '')}"></div>
    <div class="field"><label>المستوى</label><select id="f_level">${levelOptions(p?.level_id, true)}</select></div>
    <div class="field"><label>الهاتف الشخصي</label><input type="text" id="f_phone" value="${esc(p?.phone || '')}"></div>
    <div class="field"><label>رقم واتساب</label><input type="text" id="f_wa" value="${esc(p?.whatsapp || '')}"></div>
    <div class="field"><label>رقم ولي الأمر</label><input type="text" id="f_guardian" value="${esc(p?.guardian_phone || '')}"></div>
    <div class="field"><label>اسم الشيخ / المعلم</label><input type="text" id="f_teacher" value="${esc(p?.teacher_name || '')}"></div>
    <div class="field"><label>هاتف الشيخ</label><input type="text" id="f_tphone" value="${esc(p?.teacher_phone || '')}"></div>
    <div class="field"><label>الحالة</label><select id="f_status">${statusOptions(p?.status || 'جديد')}</select></div>
    <div class="field full"><label>العنوان</label><textarea id="f_address">${esc(p?.address || '')}</textarea></div>
    <div class="field full"><label>ملاحظات</label><textarea id="f_notes">${esc(p?.notes || '')}</textarea></div>
    <div class="field full"><label>الاسم في قائمة المقبولين</label>
      <label class="check-label"><input type="checkbox" id="f_accepted" ${p?.accepted ? 'checked' : ''}> معتمد</label>
      <label class="check-label"><input type="checkbox" id="f_visible" ${p?.list_visible ? 'checked' : ''}> ظاهر للعامة</label>
      <input type="number" id="f_order" value="${p?.list_order ?? 0}" placeholder="رقم الترتيب"></div>
    <div class="field full"><label>الصورة الشخصية (لا تُنشر للزوار)</label><input type="file" id="f_photo" accept="image/jpeg,image/png,image/webp">
      <img class="preview-img" id="f_photo_preview" src="${esc(p?.photo || '')}" alt="معاينة" style="${p?.photo ? '' : 'display:none'}">
      ${edit && p?.photo ? '<label class="check-label" style="margin-top:8px"><input type="checkbox" id="f_remove_photo"> حذف الصورة الحالية</label>' : ''}</div>
  </div>`;
  openModal({ title: edit ? 'تعديل بيانات المتسابق' : 'إضافة متسابق جديد', body,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: edit ? 'حفظ التعديلات' : 'إضافة', cls: 'btn-primary', onClick: async () => {
      const name = val('f_name'); if (!name) { toast('الاسم مطلوب', 'error'); return; }
      let photo;
      if ($('#f_remove_photo')?.checked) photo = null;
      else if ($('#f_photo').files[0]) photo = await compressImage($('#f_photo').files[0]);
      const payload = { full_name: name, birth_date: val('f_birth'), level_id: Number($('#f_level').value) || null,
        phone: val('f_phone'), whatsapp: val('f_wa'), guardian_phone: val('f_guardian'), teacher_name: val('f_teacher'),
        teacher_phone: val('f_tphone'), status: $('#f_status').value, address: $('#f_address').value, notes: $('#f_notes').value,
        accepted: $('#f_accepted').checked, list_visible: $('#f_visible').checked, list_order: Number($('#f_order').value) || 0 };
      if (photo !== undefined) payload.photo = photo;
      await api('/api/admin/participants' + (edit ? '/' + p.id : ''), { method: edit ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      toast(edit ? 'تم حفظ التعديلات' : 'تمت الإضافة'); closeModal(); loadParticipants(); loadOverview(); loadAccepted();
    } }] });
  bindImage('#f_photo', '#f_photo_preview');
}
$('#addParticipant').onclick = () => openParticipantForm();

/* ---------- المقبولون ---------- */
async function loadAccepted() {
  const { settings } = await api('/api/admin/settings');
  $('#acceptedPublicState').innerHTML = `<span class="pill ${settings.acceptance?.enabled !== false ? 'ok' : 'bad'}">${settings.acceptance?.enabled !== false ? 'ظاهرة' : 'مخفية'}</span>`;
  const q = new URLSearchParams({ q: val('aSearch'), level_id: $('#aLevel').value });
  const { participants: rows } = await api('/api/admin/participants?' + q + '&perPage=100');
  const filter = $('#aFilter').value;
  const list = rows.filter((r) => filter === 'all' || (filter === 'accepted' ? !!r.accepted : !r.list_visible));
  $('#acceptedBody').innerHTML = list.length ? list.map((r) => `<tr>
    <td data-label="رقم العرض"><input type="number" style="width:70px" value="${r.list_order || 0}" data-order="${r.id}"></td>
    <td data-label="الاسم"><strong>${esc(r.full_name)}</strong></td><td data-label="المستوى">${esc(r.level_name || '—')}</td>
    <td data-label="معتمد"><span class="pill ${r.accepted ? 'ok' : 'bad'}">${r.accepted ? 'نعم' : 'لا'}</span></td>
    <td data-label="ظاهر"><span class="pill ${r.list_visible ? 'ok' : 'bad'}">${r.list_visible ? 'نعم' : 'لا'}</span></td>
    <td data-label="إجراءات"><div class="actions">
      <button class="btn btn-blue btn-sm" data-act="toggle" data-id="${r.id}" data-mode="accepted">${r.accepted ? 'إلغاء الاعتماد' : 'اعتماد'}</button>
      <button class="btn btn-ghost btn-sm" data-act="toggle" data-id="${r.id}" data-mode="visible">${r.list_visible ? 'إخفاء' : 'إظهار'}</button>
      <button class="btn btn-ghost btn-sm" data-act="edit" data-id="${r.id}">✎</button></div></td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">لا يوجد متسابقون مطابقون</td></tr>';
  $$('#acceptedBody [data-act]').forEach((b) => b.onclick = async () => {
    const id = Number(b.dataset.id);
    if (b.dataset.act === 'edit') { const { participant: p } = await api('/api/admin/participants/' + id); openParticipantForm(p); return; }
    const row = list.find((r) => r.id === id);
    const mode = b.dataset.mode;
    const payload = mode === 'accepted'
      ? { accepted: !row.accepted, list_visible: row.list_visible, list_order: row.list_order }
      : { accepted: row.accepted, list_visible: !row.list_visible, list_order: row.list_order };
    await api('/api/admin/participants/' + id + '/acceptance', { method: 'PATCH', body: JSON.stringify(payload) });
    toast('تم التحديث'); loadAccepted();
  });
  $$('#acceptedBody input[data-order]').forEach((input) => input.onchange = async () => {
    const id = Number(input.dataset.order), row = list.find((r) => r.id === id);
    await api('/api/admin/participants/' + id + '/acceptance', { method: 'PATCH', body: JSON.stringify({ accepted: !!row.accepted, list_visible: !!row.list_visible, list_order: Number(input.value) || 0 }) });
    toast('تم تحديث الترتيب'); loadAccepted();
  });
}
let aTimer;
$('#aSearch').addEventListener('input', () => { clearTimeout(aTimer); aTimer = setTimeout(loadAccepted, 300); });
['aLevel', 'aFilter'].forEach((id) => $('#' + id).addEventListener('change', loadAccepted));

/* ---------- النتائج ---------- */
async function loadResults() {
  const q = new URLSearchParams({ q: val('rSearch'), level_id: $('#rLevel').value });
  const { results: rows } = await api('/api/admin/results?' + q);
  $('#resultsBody').innerHTML = rows.length ? rows.map((r) => `<tr>
    <td data-label="الاسم"><strong>${esc(r.full_name)}</strong></td><td data-label="المستوى">${esc(r.level_name || '—')}</td>
    <td data-label="الدرجة">${r.score == null ? '—' : esc(r.score)}</td><td data-label="التاريخ">${fmt(r.exam_date)}</td>
    <td data-label="متأهل">${r.qualified ? '✅' : '—'}</td><td data-label="فائز">${r.winner ? '🏆' : '—'}</td>
    <td data-label="منشور"><span class="pill ${r.published ? 'ok' : ''}">${r.published ? 'منشور' : 'مخفي'}</span></td>
    <td data-label="إجراءات"><button class="btn btn-ghost btn-sm" data-id="${r.id}">✎ تعديل</button></td></tr>`).join('')
    : '<tr><td colspan="8" class="empty">لا يوجد متسابقون</td></tr>';
  $$('#resultsBody button[data-id]').forEach((b) => b.onclick = () => openResultForm(Number(b.dataset.id), rows.find((x) => x.id === Number(b.dataset.id))));
}
let rTimer;
$('#rSearch').addEventListener('input', () => { clearTimeout(rTimer); rTimer = setTimeout(loadResults, 300); });
$('#rLevel').addEventListener('change', loadResults);
function openResultForm(id, r = {}) {
  openModal({ title: 'نتيجة: ' + (r.full_name || ''), small: true,
    body: `<div class="grid-form"><div class="field"><label>الدرجة</label><input type="number" step="0.5" id="r_score" value="${esc(r.score ?? '')}"></div>
      <div class="field"><label>تاريخ الاختبار</label><input type="date" id="r_date" value="${esc((r.exam_date || '').slice(0, 10))}"></div>
      <div class="field"><label>متأهل</label><select id="r_qualified"><option value="0" ${!r.qualified ? 'selected' : ''}>لا</option><option value="1" ${r.qualified ? 'selected' : ''}>نعم</option></select></div>
      <div class="field"><label>فائز</label><select id="r_winner"><option value="0" ${!r.winner ? 'selected' : ''}>لا</option><option value="1" ${r.winner ? 'selected' : ''}>نعم</option></select></div>
      <div class="field full"><label>نشر للزوار</label><select id="r_published"><option value="0" ${!r.published ? 'selected' : ''}>مخفي</option><option value="1" ${r.published ? 'selected' : ''}>منشور</option></select></div>
      <div class="field full"><label>ملاحظات</label><textarea id="r_notes">${esc(r.notes || '')}</textarea></div></div>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ النتيجة', cls: 'btn-primary', onClick: async () => {
      await api('/api/admin/results/' + id, { method: 'PUT', body: JSON.stringify({ score: $('#r_score').value === '' ? null : Number($('#r_score').value),
        exam_date: val('r_date'), qualified: $('#r_qualified').value === '1', winner: $('#r_winner').value === '1',
        published: $('#r_published').value === '1', notes: $('#r_notes').value }) });
      toast('تم حفظ النتيجة'); closeModal(); loadResults(); loadOverview();
    } }] });
}
async function publishAll(published) {
  await api('/api/admin/results/publish', { method: 'POST', body: JSON.stringify({ level_id: Number($('#publishLevel').value) || null, published }) });
  toast(published ? 'تم نشر النتائج' : 'تم إخفاء النتائج'); loadResults();
}
$('#publishAll').onclick = () => publishAll(true);
$('#hideAll').onclick = () => publishAll(false);

/* ---------- الأخبار ---------- */
async function loadNews() {
  const { news } = await api('/api/admin/news');
  $('#newsBody').innerHTML = news.length ? news.map((n) => `<tr>
    <td data-label="العنوان"><strong>${esc(n.title)}</strong></td><td data-label="النوع"><span class="pill">${esc(n.type)}</span></td>
    <td data-label="التاريخ">${fmt(n.created_at)}</td><td data-label="الفترة" style="font-size:11px">${n.start_at ? fmt(n.start_at) : '—'} → ${n.end_at ? fmt(n.end_at) : '—'}</td>
    <td data-label="الحالة"><span class="pill ${n.active ? 'ok' : 'bad'}">${n.active ? 'ظاهر' : 'مخفي'}</span></td>
    <td data-label="إجراءات"><div class="actions"><button class="btn btn-ghost btn-sm" data-act="edit" data-id="${n.id}">✎</button><button class="btn btn-danger btn-sm" data-act="delete" data-id="${n.id}">🗑</button></div></td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">لا توجد أخبار بعد</td></tr>';
  $$('#newsBody [data-act]').forEach((b) => b.onclick = () => {
    const n = news.find((x) => String(x.id) === String(b.dataset.id)); if (!n) return;
    if (b.dataset.act === 'edit') openNewsForm(n);
    else confirmBox(`حذف الخبر «${n.title}»؟`, async () => { await api('/api/admin/news/' + n.id, { method: 'DELETE' }); toast('تم الحذف'); loadNews(); });
  });
}
const toLocal = (v) => v ? String(v).replace(' ', 'T').slice(0, 16) : '';
const fromLocal = (v) => v ? String(v).replace('T', ' ') + ':00' : '';
function openNewsForm(n = null) {
  const edit = !!n;
  openModal({ title: edit ? 'تعديل الخبر' : 'إضافة خبر / إعلان',
    body: `<div class="grid-form"><div class="field full"><label>العنوان</label><input type="text" id="n_title" value="${esc(n?.title || '')}"></div>
      <div class="field"><label>النوع</label><select id="n_type">${['خبر', 'إعلان', 'تنبيه', 'عاجل', 'نتيجة'].map((t) => `<option ${n?.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>الحالة</label><select id="n_active"><option value="1" ${n?.active !== false ? 'selected' : ''}>ظاهر</option><option value="0" ${n?.active === false ? 'selected' : ''}>مخفي</option></select></div>
      <div class="field"><label>بداية الظهور</label><input type="datetime-local" id="n_start" value="${toLocal(n?.start_at)}"></div>
      <div class="field"><label>نهاية الظهور</label><input type="datetime-local" id="n_end" value="${toLocal(n?.end_at)}"></div>
      <div class="field full"><label>النص</label><textarea id="n_body" style="min-height:130px">${esc(n?.body || '')}</textarea></div>
      <div class="field full"><label>صورة اختيارية</label><input type="file" id="n_image" accept="image/jpeg,image/png,image/webp"><img class="preview-img" id="n_image_preview" src="${esc(n?.image || '')}" alt="" style="${n?.image ? '' : 'display:none'}"></div></div>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const title = val('n_title'), bodyText = $('#n_body').value; if (!title || !bodyText) { toast('العنوان والنص مطلوبان', 'error'); return; }
      const payload = { title, body: bodyText, type: $('#n_type').value, active: $('#n_active').value === '1', start_at: fromLocal($('#n_start').value), end_at: fromLocal($('#n_end').value) };
      if ($('#n_image').files[0]) payload.image = await compressImage($('#n_image').files[0]);
      await api('/api/admin/news' + (edit ? '/' + n.id : ''), { method: edit ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      toast('تم الحفظ'); closeModal(); loadNews();
    } }] });
  bindImage('#n_image', '#n_image_preview');
}
$('#addNews').onclick = () => openNewsForm();

/* ---------- الرعاة ---------- */
async function loadSponsors() {
  const { sponsors } = await api('/api/admin/sponsors');
  $('#sponsorsBody').innerHTML = sponsors.length ? sponsors.map((s) => `<tr>
    <td data-label="الشعار">${s.logo ? `<img class="thumb" src="${esc(s.logo)}" alt="">` : '—'}</td>
    <td data-label="الاسم"><strong>${esc(s.name)}</strong></td><td data-label="الوصف">${esc(s.description || '—')}</td>
    <td data-label="الهاتف">${esc(s.phone || '—')}</td><td data-label="الترتيب">${s.sort_order}</td>
    <td data-label="الحالة"><span class="pill ${s.active ? 'ok' : 'bad'}">${s.active ? 'ظاهر' : 'مخفي'}</span></td>
    <td data-label="إجراءات"><div class="actions"><button class="btn btn-ghost btn-sm" data-act="edit" data-id="${s.id}">✎</button><button class="btn btn-danger btn-sm" data-act="delete" data-id="${s.id}">🗑</button></div></td></tr>`).join('')
    : '<tr><td colspan="7" class="empty">لا يوجد رعاة بعد</td></tr>';
  $$('#sponsorsBody [data-act]').forEach((b) => b.onclick = () => {
    const s = sponsors.find((x) => String(x.id) === String(b.dataset.id)); if (!s) return;
    if (b.dataset.act === 'edit') openSponsorForm(s);
    else confirmBox(`حذف الراعي «${s.name}»؟`, async () => { await api('/api/admin/sponsors/' + s.id, { method: 'DELETE' }); toast('تم الحذف'); loadSponsors(); });
  });
}
function openSponsorForm(s = null) {
  const edit = !!s;
  const imgs = Array.isArray(s?.images) ? s.images : [];
  const social = s?.social || {};
  openModal({ title: edit ? 'تعديل الراعي' : 'راعٍ جديد',
    body: `<div class="grid-form">
      <div class="field"><label>اسم الراعي</label><input type="text" id="s_name" value="${esc(s?.name || '')}"></div>
      <div class="field"><label>ترتيب الظهور</label><input type="number" id="s_order" value="${s?.sort_order ?? 0}"></div>
      <div class="field full"><label>نبذة تعريفية</label><textarea id="s_desc">${esc(s?.description || '')}</textarea></div>
      <div class="field full"><label>الخدمات أو المنتجات</label><textarea id="s_services">${esc(s?.services || '')}</textarea></div>
      <div class="field"><label>الهاتف</label><input type="text" id="s_phone" value="${esc(s?.phone || '')}"></div>
      <div class="field"><label>واتساب</label><input type="text" id="s_wa" value="${esc(s?.whatsapp || '')}"></div>
      <div class="field"><label>الموقع الإلكتروني</label><input type="url" id="s_url" value="${esc(s?.url || '')}"></div>
      <div class="field"><label>فيسبوك</label><input type="url" id="s_fb" value="${esc(social.facebook || '')}"></div>
      <div class="field"><label>إنستجرام</label><input type="url" id="s_ig" value="${esc(social.instagram || '')}"></div>
      <div class="field"><label>تويتر / X</label><input type="url" id="s_tw" value="${esc(social.twitter || '')}"></div>
      <div class="field full"><label>العنوان</label><input type="text" id="s_address" value="${esc(s?.address || '')}"></div>
      <div class="field full"><label>رابط الموقع على الخريطة</label><input type="url" id="s_map" value="${esc(s?.map_url || '')}"></div>
      <div class="field"><label>الشعار</label><input type="file" id="s_logo" accept="image/jpeg,image/png,image/webp"><img class="preview-img" id="s_logo_preview" src="${esc(s?.logo || '')}" alt="" style="${s?.logo ? '' : 'display:none'}"></div>
      <div class="field"><label>صور إضافية (حتى 12 صورة)</label><input type="file" id="s_images" accept="image/jpeg,image/png,image/webp" multiple>
        <div class="image-strip" id="s_images_preview">${imgs.map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div></div>
      <div class="field"><label>الحالة</label><select id="s_active"><option value="1" ${s?.active !== false ? 'selected' : ''}>ظاهر</option><option value="0" ${s?.active === false ? 'selected' : ''}>مخفي</option></select></div>
    </div>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const name = val('s_name'); if (!name) { toast('اسم الراعي مطلوب', 'error'); return; }
      const images = [...imgs];
      for (const file of ($('#s_images').files || [])) { const data = await compressImage(file); if (data) images.push(data); }
      const payload = { name, description: $('#s_desc').value, services: $('#s_services').value, phone: val('s_phone'),
        whatsapp: val('s_wa'), url: val('s_url'), sort_order: Number($('#s_order').value) || 0, active: $('#s_active').value === '1',
        address: val('s_address'), map_url: val('s_map'), images,
        social: { facebook: val('s_fb'), instagram: val('s_ig'), twitter: val('s_tw') } };
      if ($('#s_logo').files[0]) payload.logo = await compressImage($('#s_logo').files[0]);
      await api('/api/admin/sponsors' + (edit ? '/' + s.id : ''), { method: edit ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      toast('تم الحفظ'); closeModal(); loadSponsors();
    } }] });
  bindImage('#s_logo', '#s_logo_preview');
  $('#s_images').onchange = async () => {
    const box = $('#s_images_preview');
    for (const file of $('#s_images').files) { try { const d = await compressImage(file); if (d) { const img = document.createElement('img'); img.src = d; box.appendChild(img); } } catch (e) { toast(e.message, 'error'); } }
  };
}
$('#addSponsor').onclick = () => openSponsorForm();

/* ---------- بنك المسابقة ---------- */
const fmtMoney = (n) => Number(n || 0).toLocaleString('ar-EG') + ' جنيه';
async function loadFinance() {
  const [d, m] = await Promise.all([
    api('/api/admin/finance'),
    api('/api/admin/finance/meta').catch(() => ({ isSuper: false, allowedEmails: [], openingBalance: 0 }))
  ]);
  financeEntries = d.entries || [];
  financeIsSuper = !!m.isSuper;
  const opening = Number(d.openingBalance || 0);
  const sumIn = financeEntries.filter((x) => x.type === 'in').reduce((a, x) => a + Number(x.amount || 0), 0);
  const sumOut = financeEntries.filter((x) => x.type === 'out').reduce((a, x) => a + Number(x.amount || 0), 0);
  const cards = [['🏦', opening + sumIn - sumOut, 'الرصيد الحالي'], ['⬇️', sumIn, 'إجمالي الوارد'], ['⬆️', sumOut, 'إجمالي الصادر'], ['🧾', financeEntries.length, 'عدد العمليات']];
  $('#financeStats').innerHTML = cards.map(([em, n, l]) => `<div class="stat"><span class="em">${em}</span><b>${em === '🧾' ? n : fmtMoney(n)}</b><span>${l}</span></div>`).join('');
  const box = $('#financeAccessBox');
  if (box) box.hidden = !financeIsSuper;
  if (financeIsSuper) {
    finAllowed = [...(m.allowedEmails || [])];
    const op = $('#finOpening'); if (op) op.value = opening;
    renderFinAllowed();
  }
  renderFinanceTable();
}
function renderFinanceTable() {
  const typeF = $('#finTypeFilter')?.value || '';
  const q = ($('#finSearch')?.value || '').trim();
  const rows = financeEntries.filter((x) => (!typeF || x.type === typeF) && (!q || `${x.description} ${x.reason} ${x.created_by}`.includes(q)));
  $('#financeBody').innerHTML = rows.length ? rows.map((x) => `<tr>
    <td data-label="التاريخ">${esc(x.date || '—')}</td>
    <td data-label="النوع"><span class="pill ${x.type === 'in' ? 'ok' : 'bad'}">${x.type === 'in' ? 'وارد' : 'صادر'}</span></td>
    <td data-label="المبلغ"><b class="${x.type === 'in' ? 'fin-in' : 'fin-out'}">${x.type === 'in' ? '+' : '−'}${fmtMoney(x.amount)}</b></td>
    <td data-label="الوصف"><strong>${esc(x.title || '')}</strong></td>
    <td data-label="السبب / الجهة">${esc(x.reason || '—')}</td>
    <td data-label="سجّلها">${esc(x.created_by || '—')}</td>
    <td data-label="إجراءات"><div class="actions"><button class="btn btn-ghost btn-sm" data-act="edit" data-id="${x.id}">✎</button>${financeIsSuper ? `<button class="btn btn-danger btn-sm" data-act="delete" data-id="${x.id}">🗑</button>` : ''}</div></td></tr>`).join('')
    : '<tr><td colspan="7" class="empty">لا توجد عمليات مطابقة</td></tr>';
  $$('#financeBody [data-act]').forEach((b) => b.onclick = () => {
    const item = financeEntries.find((x) => String(x.id) === String(b.dataset.id));
    if (!item) return;
    if (b.dataset.act === 'edit') openFinanceForm(item);
    else confirmBox(`حذف العملية «${item.title}» نهائيًا؟`, async () => { await api('/api/admin/finance/' + item.id, { method: 'DELETE' }); toast('تم الحذف'); loadFinance(); });
  });
}
function openFinanceForm(x = null) {
  const edit = !!x;
  openModal({ title: edit ? 'تعديل عملية' : 'عملية جديدة', body: `<div class="grid-form">
      <div class="field"><label>النوع *</label><select id="fin_type"><option value="in" ${x?.type !== 'out' ? 'selected' : ''}>وارد</option><option value="out" ${x?.type === 'out' ? 'selected' : ''}>صادر</option></select></div>
      <div class="field"><label>المبلغ (جنيه) *</label><input type="number" id="fin_amount" min="0.01" step="any" value="${x?.amount ?? ''}"></div>
      <div class="field"><label>التاريخ</label><input type="date" id="fin_date" value="${esc(x?.date || new Date().toISOString().slice(0, 10))}"></div>
      <div class="field full"><label>الوصف *</label><input type="text" id="fin_title" value="${esc(x?.title || '')}" placeholder="مثال: تبرع رعاية الموسم"></div>
      <div class="field full"><label>السبب / الجهة</label><input type="text" id="fin_reason" value="${esc(x?.reason || '')}" placeholder="مثال: شركة الأمل — رعاية ذهبية"></div>
      <div class="field full"><label>ملاحظات</label><textarea id="fin_notes">${esc(x?.notes || '')}</textarea></div>
    </div>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const amount = Number($('#fin_amount').value);
      const title = val('fin_title');
      if (!amount || amount <= 0) { toast('أدخل مبلغًا صحيحًا أكبر من صفر', 'error'); return; }
      if (!title) { toast('الوصف مطلوب', 'error'); return; }
      const payload = { type: $('#fin_type').value, amount, title, reason: val('fin_reason'), notes: $('#fin_notes').value, date: $('#fin_date').value || new Date().toISOString().slice(0, 10) };
      await api('/api/admin/finance' + (edit ? '/' + x.id : ''), { method: edit ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      toast('تم الحفظ'); closeModal(); loadFinance();
    } }] });
}
$('#addFinance')?.addEventListener('click', () => openFinanceForm());
$('#finTypeFilter')?.addEventListener('change', renderFinanceTable);
$('#finSearch')?.addEventListener('input', renderFinanceTable);
function renderFinAllowed() {
  const box = $('#finAllowedList'); if (!box) return;
  box.innerHTML = finAllowed.length ? finAllowed.map((e) => `<span class="pill ok" style="margin:2px">${esc(e)} <button type="button" class="fin-remove" data-email="${esc(e)}" aria-label="إزالة" style="background:none;border:0;color:inherit;cursor:pointer;font-weight:800">×</button></span>`).join('') : '<div class="empty" style="padding:12px">لا أحد مضاف — القسم للمدير العام فقط حاليًا</div>';
  $$('#finAllowedList .fin-remove').forEach((b) => b.onclick = () => { finAllowed = finAllowed.filter((e) => e !== b.dataset.email); renderFinAllowed(); });
}
$('#finAddEmail')?.addEventListener('click', () => {
  const inp = $('#finEmail'); const v = (inp?.value || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { toast('أدخل بريدًا إلكترونيًا صحيحًا', 'error'); return; }
  if (!finAllowed.includes(v)) finAllowed.push(v);
  inp.value = ''; renderFinAllowed();
});
$('#finSaveAccess')?.addEventListener('click', async () => {
  await api('/api/admin/finance/access', { method: 'PUT', body: JSON.stringify({ allowedEmails: finAllowed, openingBalance: Number($('#finOpening')?.value || 0) }) });
  toast('تم حفظ صلاحيات بنك المسابقة'); loadFinance();
});

/* ---------- الإعدادات ---------- */
$('#settingsTabs').addEventListener('click', (e) => {
  const t = e.target.closest('.tab'); if (!t) return;
  $$('#settingsTabs .tab').forEach((x) => x.classList.toggle('active', x === t));
  $$('#settingsForm .tab-content').forEach((c) => c.classList.toggle('active', c.dataset.tab === t.dataset.tab));
});
let collectionCache = [];
function renderCollection() {
  $('#collectionList').innerHTML = collectionCache.length ? collectionCache.map((c, i) => `<div class="box" style="margin-bottom:10px;padding:12px">
    <div class="box-head"><h3 style="margin:0">${esc(c.name || 'مسؤول')}</h3><div class="spacer"></div>
      <button class="btn btn-ghost btn-sm" data-i="${i}" data-act="edit">✎</button>
      <button class="btn btn-danger btn-sm" data-i="${i}" data-act="delete">🗑</button></div>
    <div style="font-size:12px;color:var(--muted)">${esc(c.phone || '—')} — ${esc(c.label || '—')} — ${c.active !== false ? 'ظاهر' : 'مخفي'}</div></div>`).join('')
    : '<div class="empty">لا توجد أماكن استلام بعد</div>';
  $$('#collectionList [data-act]').forEach((b) => b.onclick = () => {
    const i = Number(b.dataset.i);
    if (b.dataset.act === 'delete') { collectionCache.splice(i, 1); renderCollection(); return; }
    openCollectionForm(collectionCache[i], i);
  });
}
function openCollectionForm(c = null, index = -1) {
  openModal({ title: c ? 'تعديل مسؤول الاستمارات' : 'مسؤول استلام جديد', small: true,
    body: `<div class="field"><label>اسم المسؤول</label><input type="text" id="c_name" value="${esc(c?.name || '')}"></div>
      <div class="field"><label>رقم الهاتف</label><input type="text" id="c_phone" value="${esc(c?.phone || '')}"></div>
      <div class="field"><label>رقم واتساب</label><input type="text" id="c_wa" value="${esc(c?.whatsapp || '')}"></div>
      <div class="field"><label>نص الزر</label><input type="text" id="c_label" value="${esc(c?.label || '')}" placeholder="استلم استمارتك من ..."></div>
      <div class="field"><label>ترتيب الظهور</label><input type="number" id="c_order" value="${c?.sort_order ?? 1}"></div>
      <div class="field"><label>الحالة</label><select id="c_active"><option value="1" ${c?.active !== false ? 'selected' : ''}>ظاهر</option><option value="0" ${c?.active === false ? 'selected' : ''}>مخفي</option></select></div>`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const item = { name: val('c_name'), phone: val('c_phone'), whatsapp: val('c_wa'), label: val('c_label'),
        sort_order: Number($('#c_order').value) || 1, active: $('#c_active').value === '1' };
      if (!item.name) { toast('اسم المسؤول مطلوب', 'error'); return; }
      if (index >= 0) collectionCache[index] = item; else collectionCache.push(item);
      await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ collection: collectionCache }) });
      toast('تم الحفظ'); closeModal(); renderCollection();
    } }] });
}
$('#addCollection').onclick = () => openCollectionForm();
async function loadSettings() {
  const { settings: s } = await api('/api/admin/settings');
  const site = s.site || {}, contact = s.contact || {}, exam = s.exam || {}, radio = s.radio || {}, identity = s.identity || {};
  const acc = s.acceptance || {}, strip = s.sponsorStrip || {}, appearance = s.appearance || {};
  const init = s.initiative || {}, comp = s.complaints || {}, arch = s.archive || {};
  const set = (id, v) => { const el = $('#' + id); if (el) el.value = v == null ? '' : v; };
  set('set_site_name', site.name); set('set_site_season', site.season); set('set_site_organizer', site.organizer);
  set('set_site_tagline', site.tagline); set('set_site_description', site.description); set('set_site_goals', site.goals);
  set('set_site_details', site.details); set('set_site_terms', site.terms); set('set_site_prizes', site.prizes); set('set_site_stages', site.stages);
  set('set_contact_whatsapp', contact.whatsapp); set('set_contact_telegram', contact.telegram); set('set_contact_facebook', contact.facebook);
  set('set_contact_email', contact.email); set('set_contact_phone', contact.phone); set('set_contact_address', contact.address);
  set('set_exam_date', exam.date); set('set_exam_result_date', exam.result_date); set('set_exam_label', exam.label);
  set('set_radio_url', radio.url); set('set_radio_title', radio.title); set('set_radio_enabled', radio.enabled !== false ? '1' : '0');
  set('set_acceptance_enabled', acc.enabled !== false ? '1' : '0'); set('set_acceptance_title', acc.title);
  set('set_strip_enabled', strip.enabled !== false ? '1' : '0'); set('set_strip_paused', strip.paused ? '1' : '0'); set('set_strip_speed', strip.speed || 38);
  set('set_appearance_theme', appearance.theme || 'auto'); set('set_appearance_stats', appearance.showStats !== false ? '1' : '0');
  set('set_initiative_name', init.name); set('set_initiative_facebook', init.facebook);
  set('set_complaints_enabled', comp.enabled !== false ? '1' : '0'); set('set_complaints_title', comp.title);
  set('set_complaints_text', comp.text); set('set_complaints_whatsapp', comp.whatsapp);
  set('set_complaints_phone', comp.phone); set('set_complaints_email', comp.email);
  set('set_archive_enabled', arch.enabled !== false ? '1' : '0'); set('set_archive_title', arch.title);
  set('set_archive_note', arch.note); set('set_archive_url', arch.url || '/old/');
  $('#set_logo_preview').src = identity.logo || ''; $('#set_logo_preview').style.display = identity.logo ? 'block' : 'none';
  collectionCache = Array.isArray(s.collection) ? s.collection : []; renderCollection();
}
bindImage('#set_logo_file', '#set_logo_preview');
$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const btn = $('#saveSettings'); btn.disabled = true;
  try {
    const payload = {
      site: { name: val('set_site_name'), season: val('set_site_season'), organizer: val('set_site_organizer'), tagline: val('set_site_tagline'),
        description: $('#set_site_description').value, goals: $('#set_site_goals').value, details: $('#set_site_details').value,
        terms: $('#set_site_terms').value, prizes: $('#set_site_prizes').value, stages: val('set_site_stages') },
      contact: { whatsapp: val('set_contact_whatsapp'), telegram: val('set_contact_telegram'), facebook: val('set_contact_facebook'),
        email: val('set_contact_email'), phone: val('set_contact_phone'), address: val('set_contact_address') },
      exam: { date: val('set_exam_date'), result_date: val('set_exam_result_date'), label: val('set_exam_label') },
      radio: { url: val('set_radio_url'), title: val('set_radio_title'), enabled: $('#set_radio_enabled').value === '1' },
      acceptance: { enabled: $('#set_acceptance_enabled').value === '1', title: val('set_acceptance_title') },
      sponsorStrip: { enabled: $('#set_strip_enabled').value === '1', paused: $('#set_strip_paused').value === '1', speed: Number($('#set_strip_speed').value) || 38 },
      appearance: { theme: $('#set_appearance_theme').value, showStats: $('#set_appearance_stats').value === '1' },
      initiative: { name: val('set_initiative_name'), facebook: val('set_initiative_facebook') },
      complaints: { enabled: $('#set_complaints_enabled').value === '1', title: val('set_complaints_title'),
        text: $('#set_complaints_text').value, whatsapp: val('set_complaints_whatsapp'),
        phone: val('set_complaints_phone'), email: val('set_complaints_email') },
      archive: { enabled: $('#set_archive_enabled').value === '1', title: val('set_archive_title'),
        note: val('set_archive_note'), url: val('set_archive_url') || '/old/' }
    };
    if ($('#set_logo_file').files[0]) payload.logo = await compressImage($('#set_logo_file').files[0]);
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
    toast('تم حفظ الإعدادات بنجاح');
  } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
});

/* ---------- المستخدمون ---------- */
async function loadUsers() {
  const { users, roles } = await api('/api/admin/users');
  const names = { super_admin: 'المدير العام', competition_manager: 'مدير المسابقة', registration_officer: 'مسؤول التسجيل', results_officer: 'مسؤول النتائج', custom: 'صلاحيات مخصصة', viewer: 'مشاهد فقط' };
  $('#usersBody').innerHTML = users.length ? users.map((u) => `<tr>
    <td data-label="المدير"><strong>${esc(u.full_name || '—')}</strong>${String(u.id) === String(me.uid || me.id) ? ' <span class="pill ok">أنت</span>' : ''}<br><small dir="ltr" style="color:var(--muted)">${esc(u.email || u.username || '')}</small></td>
    <td data-label="الصلاحية"><span class="pill ${u.role === 'super_admin' ? 'ok' : ''}">${names[u.role] || u.role}</span></td>
    <td data-label="الأقسام المسموحة">${Array.isArray(u.panels) ? (u.panels.length ? u.panels.map((k) => esc(PANEL_TITLES[k] || k)).join('، ') : 'لا شيء') : 'كل الأقسام'}</td>
    <td data-label="الحالة"><span class="pill ${u.active ? 'ok' : 'bad'}">${u.active ? 'نشط' : 'موقوف'}</span></td><td data-label="التاريخ">${fmt(u.created_at)}</td>
    <td data-label="إجراءات"><div class="actions"><button class="btn btn-ghost btn-sm" data-act="edit" data-id="${u.id}">✎</button>${String(u.id) !== String(me.uid || me.id) ? `<button class="btn btn-danger btn-sm" data-act="delete" data-id="${u.id}">🗑</button>` : ''}</div></td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">لا يوجد مستخدمون</td></tr>';
  $$('#usersBody [data-act]').forEach((b) => b.onclick = () => {
    const u = users.find((x) => String(x.id) === String(b.dataset.id));
    if (!u) return;
    if (b.dataset.act === 'edit') openUserForm(u, roles);
    else confirmBox(`حذف صلاحيات المستخدم «${u.full_name || u.email}»؟<br><small>سيُحذف ملف الصلاحيات من هنا — ولإلغاء حساب الدخول نهائيًا احذفه أيضًا من Firebase Console ← Authentication</small>`, async () => { await api('/api/admin/users/' + u.id, { method: 'DELETE' }); toast('تم الحذف'); loadUsers(); });
  });
}
function openUserForm(u = null, roles = {}) {
  const edit = !!u;
  const roleOpts = Object.entries(roles).map(([k, label]) => `<option value="${k}" ${u?.role === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
  const curPanels = Array.isArray(u?.panels) ? u.panels : (PANEL_ACCESS[u?.role] || Object.keys(PANEL_TITLES));
  const permBoxes = Object.entries(PANEL_TITLES).map(([k, label]) => `
      <label class="perm-item"><input type="checkbox" class="perm-chk" value="${k}" ${curPanels.includes(k) ? 'checked' : ''}> ${esc(label)}${k === 'finance' ? ' <small style="color:var(--muted)">(يتطلب أيضًا إضافته في بنك المسابقة)</small>' : ''}</label>`).join('');
  openModal({ title: edit ? 'تعديل المدير' : 'مدير جديد',
    body: `<div class="grid-form">
      <div class="field"><label>الاسم الكامل *</label><input type="text" id="u_full" value="${esc(u?.full_name || '')}"></div>
      <div class="field"><label>البريد الإلكتروني (حساب الدخول) *</label><input type="email" id="u_email" dir="ltr" value="${esc(u?.email || u?.username || '')}" ${edit ? 'disabled' : ''}></div>
      ${edit ? '' : `<div class="field"><label>كلمة المرور *</label><input type="password" id="u_pass" autocomplete="new-password" placeholder="6 أحرف على الأقل"></div>`}
      <div class="field"><label>الحالة</label><select id="u_active"><option value="1" ${u?.active !== false ? 'selected' : ''}>نشط</option><option value="0" ${u?.active === false ? 'selected' : ''}>موقوف</option></select></div>
    </div>
    <div class="field"><label>مجموعة الصلاحية الجاهزة</label><select id="u_role">${roleOpts}<option value="custom" ${u?.role === 'custom' ? 'selected' : ''}>صلاحيات مخصصة</option></select></div>
    <div class="field"><label>الأقسام المسموحة لهذا المدير</label><div class="perm-grid">${permBoxes}</div></div>
    ${edit ? '' : '<p class="hint">سيتم إنشاء حساب دخول حقيقي (Firebase Authentication) لهذا المدير تلقائيًا بهذا البريد وكلمة المرور.</p>'}`,
    buttons: [{ label: 'إلغاء', onClick: closeModal }, { label: 'حفظ', cls: 'btn-primary', onClick: async () => {
      const fullName = val('u_full');
      const panels = $$('.perm-chk:checked').map((i) => i.value);
      const role = $('#u_role').value;
      const active = $('#u_active').value === '1';
      if (!fullName) { toast('الاسم الكامل مطلوب', 'error'); return; }
      if (edit) {
        await api('/api/admin/users/' + u.id, { method: 'PUT', body: JSON.stringify({ full_name: fullName, role, panels, active }) });
        toast('تم الحفظ'); closeModal(); loadUsers();
        return;
      }
      const email = val('u_email').toLowerCase();
      const password = $('#u_pass')?.value || '';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('أدخل بريدًا إلكترونيًا صحيحًا', 'error'); return; }
      if (password.length < 6) { toast('كلمة المرور يجب أن تكون 6 أحرف على الأقل', 'error'); return; }
      const secName = 'mgr' + Date.now();
      const secApp = firebase.initializeApp(firebase.app().options, secName);
      try {
        const cred = await firebase.auth(secApp).createUserWithEmailAndPassword(email, password);
        try {
          await api('/api/admin/users', { method: 'POST', body: JSON.stringify({ uid: cred.user.uid, full_name: fullName, email, role, panels, active }) });
        } catch (pe) {
          try { await cred.user.delete(); } catch { /* ignore */ }
          throw pe;
        }
      } catch (ce) {
        if (ce.code !== 'auth/email-already-in-use') throw ce;
        // البريد له حساب موجود: جرّب تسجيل الدخول به وربط صلاحياته تلقائيًا
        let linked = false;
        try {
          const cred2 = await firebase.auth(secApp).signInWithEmailAndPassword(email, password);
          await api('/api/admin/users', { method: 'POST', body: JSON.stringify({ uid: cred2.user.uid, full_name: fullName, email, role, panels, active }) });
          linked = true;
        } catch { /* ignore */ }
        try { await firebase.auth(secApp).signOut(); } catch { /* ignore */ }
        if (!linked) {
          toast('البريد ده مسجل من قبل بكلمة مرور مختلفة — تأكد من كلمة المرور، أو غيّرها من Firebase Console ثم حاول مرة أخرى', 'error');
          return;
        }
        toast('تم ربط الحساب الموجود وحفظ صلاحياته'); closeModal(); loadUsers();
        return;
      } finally {
        try { await firebase.auth(secApp).signOut(); } catch { /* ignore */ }
        try { await secApp.delete(); } catch { /* ignore */ }
      }
      toast('تم إنشاء المدير وحفظ صلاحياته'); closeModal(); loadUsers();
    } }] });
  const applyPreset = (role) => {
    const list = PANEL_ACCESS[role] || [];
    $$('.perm-chk').forEach((c) => { c.checked = list.includes(c.value); });
  };
  $('#u_role').addEventListener('change', (e) => applyPreset(e.target.value));
  $$('.perm-chk').forEach((c) => c.addEventListener('change', () => { $('#u_role').value = 'custom'; }));
}
$('#addUser').onclick = () => openUserForm(null, { super_admin: 'المدير العام', competition_manager: 'مدير المسابقة', registration_officer: 'مسؤول التسجيل', results_officer: 'مسؤول النتائج', custom: 'صلاحيات مخصصة', viewer: 'مشاهد فقط' });

/* ---------- السجل والنسخ ---------- */
async function loadLogs() {
  const { logs } = await api('/api/admin/logs');
  $('#logsBody').innerHTML = logs.length ? logs.map((l) => `<tr><td data-label="#">${l.id}</td><td data-label="المستخدم">${esc(l.username)}</td><td data-label="الإجراء"><span class="pill">${esc(l.action)}</span></td><td data-label="التفاصيل" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l.details)}</td><td data-label="الوقت">${fmt(l.created_at)}</td></tr>`).join('')
    : '<tr><td colspan="5" class="empty">لا توجد عمليات</td></tr>';
}
$('#refreshLogs').onclick = loadLogs;
$('#downloadBackup').onclick = async () => {
  try {
    const res = await fetch('/api/admin/backup'); if (!res.ok) throw new Error('فشل تصدير النسخة');
    const url = URL.createObjectURL(await res.blob()); const a = document.createElement('a'); a.href = url;
    a.download = 'qan_backup_' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); URL.revokeObjectURL(url);
    toast('تم تحميل النسخة الاحتياطية');
  } catch (e) { toast(e.message, 'error'); }
};
$('#restoreBtn').onclick = () => {
  const file = $('#restoreFile').files[0]; if (!file) { toast('اختر ملف النسخة أولًا', 'error'); return; }
  confirmBox('سيتم استبدال كل البيانات الحالية بالنسخة المرفوعة. هل أنت متأكد؟', async () => {
    const dump = JSON.parse(await file.text());
    await api('/api/admin/restore', { method: 'POST', body: JSON.stringify({ dump }) });
    toast('تمت الاستعادة'); location.reload();
  });
};

/* ---------- الإقلاع ---------- */
(async function init() {
  applyAdminTheme(adminTheme());
  try {
    const res = await api('/api/admin/me');
    if (res.user) { me = res.user; await afterLogin(); } else showLogin();
  } catch { showLogin(); }
})();


/* ---------- إدارة الأقسام المخصصة ---------- */
(function initCustomSectionsAdmin() {
  const listEl = document.getElementById('csList');
  const addBtn = document.getElementById('csAddBtn');
  if (!listEl || !addBtn) return;

  let customSections = [];

  async function loadSections() {
    try {
      const res = await fetch('/api/admin/settings');
      const data = await res.json();
      if (data && data.ok && data.settings) {
        const raw = data.settings.custom_sections;
        customSections = Array.isArray(raw) ? raw : [];
        renderList();
      }
    } catch { /* ignore */ }
  }

  async function saveSections() {
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ custom_sections: customSections })
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      alert(data.error || 'تعذّر حفظ الأقسام');
      return false;
    }
    return true;
  }

  function renderList() {
    if (!customSections.length) {
      listEl.innerHTML = '<p style="color:var(--muted);text-align:center;padding:16px">لا توجد أقسام مخصصة بعد</p>';
      return;
    }
    listEl.innerHTML = customSections.map((s, i) => `
      <div class="card" style="padding:14px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:12px">
        <div>
          <strong>${s.icon ? s.icon + ' ' : ''}${String(s.title || '').replace(/</g, '&lt;')}</strong>
          ${s.kicker ? `<small style="display:block;color:var(--muted)">${String(s.kicker).replace(/</g, '&lt;')}</small>` : ''}
        </div>
        <button type="button" class="btn btn-danger btn-sm" data-cs-del="${i}">حذف</button>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-cs-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.csDel);
        customSections.splice(idx, 1);
        if (await saveSections()) renderList();
      });
    });
  }

  addBtn.addEventListener('click', async () => {
    const title = document.getElementById('csTitle').value.trim();
    const kicker = document.getElementById('csKicker').value.trim();
    const icon = document.getElementById('csIcon').value.trim();
    const body = document.getElementById('csBody').value.trim();
    if (!title || !body) {
      alert('يرجى إدخال عنوان القسم والمحتوى');
      return;
    }
    customSections.push({ title, kicker, icon, body });
    if (await saveSections()) {
      document.getElementById('csTitle').value = '';
      document.getElementById('csKicker').value = '';
      document.getElementById('csIcon').value = '';
      document.getElementById('csBody').value = '';
      renderList();
    }
  });

  loadSections();
})();


/* ---------- صندوق الرسائل والشكاوى ---------- */
(function initComplaintsInbox() {
  const listEl = document.getElementById('inboxList');
  const refreshBtn = document.getElementById('inboxRefresh');
  if (!listEl) return;

  const escHtml = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function loadInbox() {
    try {
      const res = await fetch('/api/admin/complaints');
      const data = await res.json();
      if (!res.ok || !data.ok) return;
      const rows = data.complaints || [];
      if (!rows.length) {
        listEl.innerHTML = '<p style="color:var(--muted);text-align:center;padding:20px">لا توجد رسائل أو شكاوى واردة حتى الآن</p>';
        return;
      }
      listEl.innerHTML = rows.map((r) => `
        <div class="card" style="padding:16px;margin-bottom:12px">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px">
            <div>
              <span class="badge" style="background:var(--accent-soft);color:var(--primary-800);padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700">${escHtml(r.type)}</span>
              <strong style="margin-inline-start:8px">${escHtml(r.subject || 'بدون عنوان')}</strong>
              <small style="display:block;color:var(--muted);margin-top:4px">المرسل: ${escHtml(r.name || 'غير محدد')} • ${escHtml(r.created_at)}</small>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-cp-del="${r.id}">حذف</button>
          </div>
          <p style="margin:0;white-space:pre-line;line-height:1.7">${escHtml(r.message)}</p>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-cp-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const resDel = await fetch(`/api/admin/complaints/${btn.dataset.cpDel}`, { method: 'DELETE' });
          if (resDel.ok) loadInbox();
        });
      });
    } catch { /* ignore */ }
  }

  if (refreshBtn) refreshBtn.addEventListener('click', loadInbox);
  loadInbox();
})();


/* ---------- إدارة خطوات المشاركة (كيف تشارك؟) ---------- */
(function initStepsAdmin() {
  const listEl = document.getElementById('stList');
  const addBtn = document.getElementById('stAddBtn');
  if (!listEl || !addBtn) return;

  let compData = {};
  let steps = [];

  async function loadSteps() {
    try {
      const res = await fetch('/api/admin/settings');
      const data = await res.json();
      if (data && data.ok && data.settings) {
        compData = data.settings.competition || {};
        const raw = Array.isArray(compData.steps) ? compData.steps : [];
        steps = raw.map((s) => {
          if (typeof s === 'string') {
            const parts = s.split(':');
            return { title: (parts[0] || '').trim(), desc: parts.slice(1).join(':').trim() };
          }
          return { title: s.title || '', desc: s.desc || '' };
        });
        renderList();
      }
    } catch { /* ignore */ }
  }

  async function saveSteps() {
    const formatted = steps.map((s) => (s.desc ? `${s.title} : ${s.desc}` : s.title));
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ competition: { ...compData, steps: formatted } })
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      alert(data.error || 'تعذّر حفظ الخطوات');
      return false;
    }
    compData.steps = formatted;
    return true;
  }

  function renderList() {
    if (!steps.length) {
      listEl.innerHTML = '<p style="color:var(--muted);text-align:center;padding:16px">لا توجد خطوات مضافة بعد</p>';
      return;
    }
    listEl.innerHTML = steps.map((s, i) => `
      <div class="card" style="padding:14px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:12px">
        <div>
          <strong>${i + 1}. ${String(s.title || '').replace(/</g, '&lt;')}</strong>
          ${s.desc ? `<small style="display:block;color:var(--muted)">${String(s.desc).replace(/</g, '&lt;')}</small>` : ''}
        </div>
        <button type="button" class="btn btn-danger btn-sm" data-st-del="${i}">حذف</button>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-st-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        steps.splice(Number(btn.dataset.stDel), 1);
        if (await saveSteps()) renderList();
      });
    });
  }

  addBtn.addEventListener('click', async () => {
    const title = document.getElementById('stTitle').value.trim();
    const desc = document.getElementById('stDesc').value.trim();
    if (!title) {
      alert('يرجى إدخال عنوان الخطوة');
      return;
    }
    steps.push({ title, desc });
    if (await saveSteps()) {
      document.getElementById('stTitle').value = '';
      document.getElementById('stDesc').value = '';
      renderList();
    }
  });

  loadSteps();
})();


/* ---------- تكبير الصور الشخصية في لوحة التحكم ---------- */
(function initAdminPhotoLightbox() {
  const lb = document.createElement('div');
  lb.className = 'admin-lightbox';
  lb.hidden = true;
  lb.innerHTML = '<button type="button" class="admin-lightbox-close" aria-label="إغلاق">×</button><img alt=""><div class="admin-lightbox-cap"></div>';
  document.body.appendChild(lb);

  const img = lb.querySelector('img');
  const cap = lb.querySelector('.admin-lightbox-cap');
  const closeBtn = lb.querySelector('.admin-lightbox-close');
  const close = () => { lb.hidden = true; img.src = ''; };

  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-zoom-src]');
    if (!target) return;
    img.src = target.dataset.zoomSrc;
    cap.textContent = target.dataset.zoomCap || '';
    lb.hidden = false;
  });
  closeBtn.addEventListener('click', close);
  lb.addEventListener('click', (e) => { if (e.target === lb) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lb.hidden) close(); });
})();
