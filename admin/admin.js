'use strict';
/* لوحة تحكم نسخة GitHub Pages — تعمل بالكامل على Firebase (Auth + Firestore + Storage) */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));
  const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const toLocal = (v) => v ? String(v).replace(' ', 'T').slice(0, 16) : '';
  const fromLocal = (v) => v ? String(v).replace('T', ' ') + ':00' : '';
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

  const TABS = [
    ['overview', 'نظرة عامة'], ['accepted', 'المقبولون'], ['levels', 'المستويات'],
    ['results', 'النتائج'], ['news', 'الأخبار'], ['sponsors', 'الرعاة'],
    ['messages', 'الشكاوى'], ['settings', 'الإعدادات']
  ];
  let db, auth, storage;
  let cfg = {}, newsList = [], sponsorList = [], messages = [];
  let tab = 'overview', editor = null;

  function toast(msg, error) {
    const el = document.createElement('div');
    el.className = 'toast' + (error ? ' error' : '');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }
  const fatal = (msg) => { $('#loadingView').innerHTML = `<div class="login-card"><h1>تعذّر الاتصال</h1><p class="muted">${esc(msg)}</p><a class="back-link" href="../">→ العودة للموقع</a></div>`; };

  /* ---------- Firebase ---------- */
  function start() {
    const fb = window.QAN_FIREBASE;
    if (!fb || !fb.db || typeof firebase === 'undefined') { fatal('تأكد من تحميل مكتبات Firebase واتصال الإنترنت.'); return; }
    db = fb.db; storage = fb.storage; auth = firebase.auth();
    setTimeout(() => {
      if ($('#appView').hidden && $('#loginView').hidden) fatal('تعذّر الاتصال بـ Firebase خلال الوقت المحدد. تأكد من اتصال الإنترنت ومن إعدادات المشروع.');
    }, 12000);
    auth.onAuthStateChanged(async (user) => {
      if (!user) { showLogin(); return; }
      $('#userEmail').textContent = user.email || '';
      try { await loadAll(); showApp(); }
      catch (e) { toast('تعذّر تحميل البيانات: ' + e.message, true); }
    });
  }
  function showLogin() { $('#loginView').hidden = false; $('#loadingView').hidden = true; $('#appView').hidden = true; }
  function showApp() {
    $('#loginView').hidden = true; $('#loadingView').hidden = true; $('#appView').hidden = false;
    renderTabs(); render();
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn'); btn.disabled = true;
    $('#loginError').hidden = true;
    try {
      await auth.signInWithEmailAndPassword($('#email').value.trim(), $('#password').value);
    } catch (err) {
      $('#loginError').textContent = err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential'
        ? 'البريد أو كلمة المرور غير صحيحة' : (err.message || 'تعذّر الدخول');
      $('#loginError').hidden = false;
    } finally { btn.disabled = false; }
  });
  $('#logoutBtn').onclick = () => auth.signOut();

  async function loadAll() {
    const [c, n, s, m] = await Promise.all([
      db.collection('config').doc('site').get(),
      db.collection('news').get(),
      db.collection('sponsors').get(),
      db.collection('complaints').limit(200).get().catch(() => ({ docs: [] }))
    ]);
    const base = clone(window.QAN_STATIC_DATA || {});
    cfg = c.exists ? Object.assign(base, c.data()) : base;
    cfg.levels = Array.isArray(cfg.levels) ? cfg.levels : [];
    cfg.results = Array.isArray(cfg.results) ? cfg.results : [];
    cfg.collection = Array.isArray(cfg.collection) ? cfg.collection : [];
    cfg.custom_sections = Array.isArray(cfg.custom_sections) ? cfg.custom_sections : [];
    cfg.steps = Array.isArray(cfg.steps) ? cfg.steps : [];
    newsList = n.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    sponsorList = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => num(a.sort_order) - num(b.sort_order));
    messages = m.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }
  async function saveCfg(silent) {
    recomputeStats();
    await db.collection('config').doc('site').set(cfg);
    if (!silent) toast('تم حفظ الإعدادات');
  }
  function recomputeStats() {
    cfg.stats = {
      total: cfg.levels.reduce((n, l) => n + (l.names || []).filter(Boolean).length, 0),
      winners: cfg.results.filter((r) => r && r.winner).length
    };
  }
  async function uploadImage(file) {
    if (!file) return '';
    if (storage) {
      const name = `qan/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${file.name}`;
      const ref = storage.ref(name);
      await ref.put(file);
      return await ref.getDownloadURL();
    }
    return await new Promise((resolve, reject) => {
      const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  /* ---------- واجهة ---------- */
  function renderTabs() {
    $('#tabs').innerHTML = TABS.map(([id, label]) => `<button class="tab ${tab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`).join('');
    $$('#tabs .tab').forEach((b) => b.onclick = () => { tab = b.dataset.tab; editor = null; renderTabs(); render(); });
  }
  function head(title, sub) { return `<div class="panel-head"><h2>${esc(title)}</h2><p>${esc(sub || '')}</p></div>`; }
  function render() {
    const views = { overview: viewOverview, accepted: viewAccepted, levels: viewLevels, results: viewResults,
      news: viewNews, sponsors: viewSponsors, messages: viewMessages, settings: viewSettings };
    $('#content').innerHTML = (views[tab] || viewOverview)();
    bindView();
  }
  function bindView() {
    $$('#content [data-act]').forEach((el) => el.onclick = () => handleAction(el.dataset.act, el.dataset.id, el));
    const form = $('#editorForm');
    if (form) form.onsubmit = (e) => { e.preventDefault(); submitEditor(form); };
    const save = $('#saveSettings');
    if (save) save.onclick = saveSettingsClick;
  }

  function viewOverview() {
    const total = cfg.levels.reduce((n, l) => n + (l.names || []).filter(Boolean).length, 0);
    return head('نظرة عامة', 'ملخص بيانات مسابقة رتل وارتق — الموسم الثاني') + `
      <div class="card">
        <div class="row">
          <div><div class="badge">المقبولون</div><b style="font-size:28px">${total}</b></div>
          <div><div class="badge">المستويات</div><b style="font-size:28px">${cfg.levels.length}</b></div>
          <div><div class="badge">الأخبار</div><b style="font-size:28px">${newsList.length}</b></div>
          <div><div class="badge">الرعاة</div><b style="font-size:28px">${sponsorList.length}</b></div>
          <div><div class="badge">الشكاوى</div><b style="font-size:28px">${messages.length}</b></div>
        </div>
      </div>
      <div class="card"><h3>حسب المستوى</h3>
        ${cfg.levels.map((l) => `<div class="item-head"><span class="num">${esc(String(l.id))}</span><span class="title">${esc(l.name)}</span><span class="badge">${(l.names || []).length} اسمًا</span></div>`).join('') || '<div class="empty">لا توجد مستويات</div>'}
      </div>`;
  }

  /* ---------- المقبولون والمستويات ---------- */
  function viewAccepted() {
    if (editor && editor.type === 'names') {
      const lvl = cfg.levels.find((l) => String(l.id) === String(editor.id)) || { names: [] };
      return head('تعديل أسماء المقبولين', lvl.name) + `<div class="card"><form id="editorForm">
        <label class="field">الأسماء (اسم في كل سطر، سيُعرض مباشرة للزوار)
          <textarea id="names" style="min-height:260px" dir="rtl">${esc((lvl.names || []).join('\n'))}</textarea>
          <span class="hint">ترتيب الأسطر هو ترتيب العرض في الموقع. الاسم يُنشر بعد إضافته هنا.</span>
        </label>
        <div class="row"><button class="btn btn-gold" type="submit">💾 حفظ القائمة</button><button class="btn btn-ghost" type="button" data-act="cancel">إلغاء</button></div>
      </form></div>`;
    }
    return head('قوائم المقبولين', 'أضف أسماء المقبولين في كل مستوى — تُحدَّث صفحة المستوى تلقائيًا') + `
      ${cfg.levels.map((l) => `<div class="card">
        <div class="item-head"><span class="num">${esc(String(l.id))}</span><span class="title">${esc(l.name)}</span>
          <span class="badge">${(l.names || []).length} مقبولًا</span>
          <div class="item-actions"><button class="btn btn-ghost btn-sm" data-act="edit-names" data-id="${l.id}">✎ الأسماء</button>
          <button class="btn btn-danger btn-sm" data-act="clear-names" data-id="${l.id}">مسح</button></div></div>
        <div class="muted" style="font-size:13px">${esc((l.names || []).slice(0, 8).join(' — ') || 'لا توجد أسماء بعد')}${(l.names || []).length > 8 ? ' ...' : ''}</div>
      </div>`).join('') || '<div class="empty">أضف مستويات أولًا من تبويب المستويات</div>'}`;
  }
  function viewLevels() {
    if (editor && editor.type === 'level') {
      const l = cfg.levels.find((x) => String(x.id) === String(editor.id));
      return head(l ? 'تعديل المستوى' : 'مستوى جديد', '') + `<div class="card"><form id="editorForm">
        <label class="field">اسم المستوى<input type="text" id="name" value="${esc(l?.name || '')}" required placeholder="مثال: 15 جزءًا"></label>
        <div class="row"><button class="btn btn-gold" type="submit">💾 حفظ</button><button class="btn btn-ghost" type="button" data-act="cancel">إلغاء</button></div>
      </form></div>`;
    }
    return head('مستويات الحفظ', 'تستطيع تعديل الأسماء وإضافة مستويات وحذفها') + `
      <div class="card"><button class="btn btn-gold" data-act="add-level">＋ مستوى جديد</button></div>
      ${cfg.levels.map((l, i) => `<div class="card"><div class="item-head">
        <span class="num">${i + 1}</span><span class="title">${esc(l.name)}</span>
        <div class="item-actions">
          <button class="btn btn-ghost btn-sm" data-act="up" data-id="${l.id}">▲</button>
          <button class="btn btn-ghost btn-sm" data-act="down" data-id="${l.id}">▼</button>
          <button class="btn btn-ghost btn-sm" data-act="edit-level" data-id="${l.id}">✎</button>
          <button class="btn btn-danger btn-sm" data-act="del-level" data-id="${l.id}">🗑</button>
        </div></div></div>`).join('')}`;
  }

  /* ---------- النتائج ---------- */
  function viewResults() {
    if (editor && editor.type === 'result') {
      const r = cfg.results.find((x) => String(x.id) === String(editor.id));
      return head(r ? 'تعديل النتيجة' : 'نتيجة جديدة', '') + `<div class="card"><form id="editorForm">
        <label class="field">اسم المتسابق<input type="text" id="full_name" value="${esc(r?.full_name || '')}" required></label>
        <label class="field">المستوى<input type="text" id="level_name" value="${esc(r?.level_name || '')}"></label>
        <label class="field">الدرجة<input type="number" step="0.5" id="score" value="${esc(r?.score ?? '')}"></label>
        <label class="check"><input type="checkbox" id="winner" ${r?.winner ? 'checked' : ''}> فائز</label>
        <div class="row"><button class="btn btn-gold" type="submit">💾 حفظ</button><button class="btn btn-ghost" type="button" data-act="cancel">إلغاء</button></div>
      </form></div>`;
    }
    return head('النتائج', 'النتائج المنشورة تظهر في صفحة النتائج بالموقع') + `
      <div class="card"><button class="btn btn-gold" data-act="add-result">＋ نتيجة جديدة</button></div>
      ${cfg.results.map((r) => `<div class="card"><div class="item-head"><span class="title">${esc(r.full_name)}</span>
        <span class="badge">${esc(r.level_name || '—')} — ${esc(r.score ?? '—')}</span>${r.winner ? '<span class="badge">🏆 فائز</span>' : ''}
        <div class="item-actions"><button class="btn btn-ghost btn-sm" data-act="edit-result" data-id="${r.id}">✎</button>
        <button class="btn btn-danger btn-sm" data-act="del-result" data-id="${r.id}">🗑</button></div></div></div>`).join('') || '<div class="empty">لا توجد نتائج بعد</div>'}`;
  }

  /* ---------- الأخبار ---------- */
  function viewNews() {
    if (editor && editor.type === 'news') {
      const n = newsList.find((x) => x.id === editor.id);
      return head(n ? 'تعديل الخبر' : 'خبر جديد', '') + `<div class="card"><form id="editorForm">
        <label class="field">العنوان<input type="text" id="title" value="${esc(n?.title || '')}" required></label>
        <label class="field">النوع<select id="type">${['خبر', 'إعلان', 'تنبيه', 'عاجل', 'نتيجة'].map((t) => `<option ${n?.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field">النص<textarea id="body" required>${esc(n?.body || '')}</textarea></label>
        <div class="row"><label class="field">بداية الظهور<input type="datetime-local" id="start_at" value="${toLocal(n?.start_at)}"></label>
        <label class="field">نهاية الظهور<input type="datetime-local" id="end_at" value="${toLocal(n?.end_at)}"></label></div>
        <label class="check"><input type="checkbox" id="active" ${n?.active !== false ? 'checked' : ''}> ظاهر في الموقع</label>
        <label class="field">صورة (اختياري)<input type="file" id="image" accept="image/*"></label>
        ${n?.image ? `<img class="img-preview" src="${esc(n.image)}" alt="">` : ''}
        <div class="row"><button class="btn btn-gold" type="submit">💾 حفظ</button><button class="btn btn-ghost" type="button" data-act="cancel">إلغاء</button></div>
      </form></div>`;
    }
    return head('الأخبار والإعلانات', 'تظهر الأخبار في الرئيسية وصفحة الأخبار') + `
      <div class="card"><button class="btn btn-gold" data-act="add-news">＋ إضافة خبر</button></div>
      ${newsList.map((n) => `<div class="card"><div class="item-head"><span class="title">${esc(n.title)}</span>
        <span class="badge">${esc(n.type || 'خبر')}</span>${n.active === false ? '<span class="badge">مخفي</span>' : ''}
        <div class="item-actions"><button class="btn btn-ghost btn-sm" data-act="edit-news" data-id="${n.id}">✎</button>
        <button class="btn btn-danger btn-sm" data-act="del-news" data-id="${n.id}">🗑</button></div></div>
        <div class="muted" style="font-size:13px">${esc(String(n.body || '').slice(0, 140))}</div></div>`).join('') || '<div class="empty">لا توجد أخبار بعد</div>'}`;
  }

  /* ---------- الرعاة ---------- */
  function viewSponsors() {
    if (editor && editor.type === 'sponsor') {
      const s = sponsorList.find((x) => x.id === editor.id);
      const images = Array.isArray(s?.images) ? s.images : [];
      const social = s?.social || {};
      return head(s ? 'تعديل الراعي' : 'راعٍ جديد', 'تظهر بياناته في شريط الرعاة وصفحته الخاصة') + `<div class="card"><form id="editorForm">
        <div class="row"><label class="field">اسم الراعي<input type="text" id="name" value="${esc(s?.name || '')}" required></label>
        <label class="field">الترتيب<input type="number" id="sort_order" value="${num(s?.sort_order, 0)}"></label></div>
        <label class="field">نبذة<textarea id="description">${esc(s?.description || '')}</textarea></label>
        <label class="field">الخدمات والمنتجات<textarea id="services">${esc(s?.services || '')}</textarea></label>
        <div class="row">
          <label class="field">الهاتف<input type="text" id="phone" value="${esc(s?.phone || '')}"></label>
          <label class="field">واتساب<input type="text" id="whatsapp" value="${esc(s?.whatsapp || '')}"></label>
          <label class="field">الموقع<input type="url" id="url" value="${esc(s?.url || '')}"></label>
          <label class="field">فيسبوك<input type="url" id="facebook" value="${esc(social.facebook || '')}"></label>
          <label class="field">إنستجرام<input type="url" id="instagram" value="${esc(social.instagram || '')}"></label>
          <label class="field">تويتر<input type="url" id="twitter" value="${esc(social.twitter || '')}"></label>
        </div>
        <label class="field">العنوان<input type="text" id="address" value="${esc(s?.address || '')}"></label>
        <label class="field">رابط الخريطة<input type="url" id="map_url" value="${esc(s?.map_url || '')}"></label>
        <label class="field">الشعار<input type="file" id="logo" accept="image/*"></label>
        ${s?.logo ? `<img class="img-preview" src="${esc(s.logo)}" alt="">` : ''}
        <label class="field">صور إضافية (متعددة)<input type="file" id="images" accept="image/*" multiple></label>
        ${images.length ? `<div class="row">${images.map((u) => `<img class="img-preview" src="${esc(u)}" alt="">`).join('')}</div>` : ''}
        <label class="check"><input type="checkbox" id="active" ${s?.active !== false ? 'checked' : ''}> ظاهر في الموقع</label>
        <div class="row"><button class="btn btn-gold" type="submit">💾 حفظ</button><button class="btn btn-ghost" type="button" data-act="cancel">إلغاء</button></div>
      </form></div>`;
    }
    return head('الرعاة والداعمون', 'شريط متحرك في الرئيسية وصفحة مستقلة لكل راعٍ') + `
      <div class="card"><button class="btn btn-gold" data-act="add-sponsor">＋ راعٍ جديد</button></div>
      ${sponsorList.map((s) => `<div class="card"><div class="item-head">
        ${s.logo ? `<img src="${esc(s.logo)}" alt="" style="width:42px;height:42px;object-fit:contain;border-radius:8px;background:#0f0820">` : ''}
        <span class="title">${esc(s.name)}</span><span class="badge">${esc(s.phone || '—')}</span>${s.active === false ? '<span class="badge">مخفي</span>' : ''}
        <div class="item-actions"><button class="btn btn-ghost btn-sm" data-act="edit-sponsor" data-id="${s.id}">✎</button>
        <button class="btn btn-danger btn-sm" data-act="del-sponsor" data-id="${s.id}">🗑</button></div></div></div>`).join('') || '<div class="empty">لا يوجد رعاة بعد</div>'}`;
  }

  function viewMessages() {
    return head('الشكاوى والاستفسارات', 'الرسائل المرسلة عبر نموذج الشكاوى (Firebase)') +
      (messages.length ? messages.map((m) => `<div class="card"><div class="msg-meta">${esc(m.created_at || '')} — ${esc(m.type || '')} — ${esc(m.name || 'بدون اسم')}</div>
        <b>${esc(m.subject || 'بدون عنوان')}</b><p class="muted" style="white-space:pre-line">${esc(m.message || '')}</p>
        ${m.email ? `<span class="badge">${esc(m.email)}</span>` : ''}</div>`).join('')
        : '<div class="empty">لا توجد رسائل بعد</div>');
  }

  /* ---------- الإعدادات ---------- */
  function setPath(obj, path, value) {
    const parts = path.split('.'); let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}; cur = cur[parts[i]]; }
    cur[parts[parts.length - 1]] = value;
  }
  function f(id, label, path, type = 'text', value = '') {
    const v = value !== '' ? value : (path.split('.').reduce((o, k) => (o || {})[k], cfg) ?? '');
    if (type === 'textarea') return `<label class="field">${label}<textarea data-cfg="${path}">${esc(v)}</textarea></label>`;
    if (type === 'bool') return `<label class="check"><input type="checkbox" data-cfg="${path}" ${v === true || v === 1 || v === '1' || v === 'true' ? 'checked' : ''}> ${label}</label>`;
    return `<label class="field">${label}<input type="${type}" data-cfg="${path}" value="${esc(v)}"></label>`;
  }
  function viewSettings() {
    return head('إعدادات الموقع', 'كل التعديلات تُحفظ مباشرة في Firebase وتظهر على GitHub Pages') + `
      <div class="card"><h3>معلومات المسابقة</h3>
        ${f('', 'اسم المسابقة', 'site.name')}${f('', 'الموسم', 'site.season')}${f('', 'الجهة المنظمة', 'site.organizer')}
        ${f('', 'الشعار التعريفي', 'site.tagline')}${f('', 'الوصف', 'site.description', 'textarea')}
        ${f('', 'الأهداف', 'site.goals', 'textarea')}${f('', 'شروط المشاركة', 'site.terms', 'textarea')}
        ${f('', 'تفاصيل المسابقة', 'site.details', 'textarea')}${f('', 'الجوائز', 'site.prizes', 'textarea')}
        ${f('', 'المراحل (افصل بـ ←)', 'site.stages')}</div>
      <div class="card"><h3>التواصل والمبادرة</h3>
        ${f('', 'واتساب العام', 'contact.whatsapp')}${f('', 'فيسبوك', 'contact.facebook')}${f('', 'بريد إلكتروني', 'contact.email')}
        ${f('', 'هاتف', 'contact.phone')}${f('', 'العنوان', 'contact.address')}
        ${f('', 'اسم المبادرة', 'initiative.name')}${f('', 'رابط صفحة المبادرة', 'initiative.facebook', 'url')}</div>
      <div class="card"><h3>الشكاوى والأرشيف</h3>
        ${f('', 'إظهار قسم الشكاوى', 'complaints.enabled', 'bool')}${f('', 'عنوان الشكاوى', 'complaints.title')}
        ${f('', 'نص الشكاوى', 'complaints.text', 'textarea')}${f('', 'واتساب الشكاوى', 'complaints.whatsapp')}
        ${f('', 'هاتف الشكاوى', 'complaints.phone')}${f('', 'بريد الشكاوى', 'complaints.email')}
        ${f('', 'إظهار الموسم الأول', 'archive.enabled', 'bool')}${f('', 'عنوان الأرشيف', 'archive.title')}${f('', 'وصف الأرشيف', 'archive.note')}</div>
      <div class="card"><h3>المواعيد والقوائم والرعاة</h3>
        ${f('', 'موعد الاختبارات', 'exam.date', 'date')}${f('', 'إعلان النتائج', 'exam.result_date', 'date')}
        ${f('', 'إظهار قوائم المقبولين', 'acceptance.enabled', 'bool')}${f('', 'عنوان المقبولين', 'acceptance.title')}
        ${f('', 'إظهار شريط الرعاة', 'sponsorStrip.enabled', 'bool')}${f('', 'إيقاف الحركة', 'sponsorStrip.paused', 'bool')}
        ${f('', 'سرعة الشريط (ثانية)', 'sponsorStrip.speed', 'number')}
        ${f('', 'الوضع الافتراضي', 'appearance.theme')}${f('', 'إظهار الإحصائيات', 'appearance.showStats', 'bool')}</div>
      <div class="card"><h3>الإذاعة</h3>
        ${f('', 'رابط البث', 'radio.url', 'url')}${f('', 'عنوان الإذاعة', 'radio.title')}${f('', 'مفعّل', 'radio.enabled', 'bool')}</div>
      <div class="savebar"><button class="btn btn-gold" id="saveSettings">💾 حفظ كل الإعدادات</button></div>`;
  }

  /* ---------- الأفعال ---------- */
  async function handleAction(act, id, el) {
    try {
      if (act === 'cancel') { editor = null; render(); return; }
      if (act === 'add-level') { editor = { type: 'level', id: null }; render(); return; }
      if (act === 'edit-level') { editor = { type: 'level', id }; render(); return; }
      if (act === 'edit-names') { editor = { type: 'names', id }; render(); return; }
      if (act === 'clear-names') {
        const l = cfg.levels.find((x) => String(x.id) === String(id));
        if (l && confirm('مسح كل أسماء المستوى «' + l.name + '»؟')) { l.names = []; await saveCfg(true); toast('تم المسح'); render(); }
        return;
      }
      if (act === 'up' || act === 'down') {
        const i = cfg.levels.findIndex((x) => String(x.id) === String(id));
        const j = i + (act === 'up' ? -1 : 1);
        if (i >= 0 && j >= 0 && j < cfg.levels.length) { [cfg.levels[i], cfg.levels[j]] = [cfg.levels[j], cfg.levels[i]]; await saveCfg(true); render(); }
        return;
      }
      if (act === 'del-level') {
        const l = cfg.levels.find((x) => String(x.id) === String(id));
        if (l && confirm('حذف المستوى «' + l.name + '»؟')) { cfg.levels = cfg.levels.filter((x) => String(x.id) !== String(id)); await saveCfg(true); toast('تم الحذف'); render(); }
        return;
      }
      if (act === 'add-result') { editor = { type: 'result', id: null }; render(); return; }
      if (act === 'edit-result') { editor = { type: 'result', id }; render(); return; }
      if (act === 'del-result') {
        if (confirm('حذف النتيجة؟')) { cfg.results = cfg.results.filter((x) => String(x.id) !== String(id)); await saveCfg(true); render(); }
        return;
      }
      if (act === 'add-news') { editor = { type: 'news', id: null }; render(); return; }
      if (act === 'edit-news') { editor = { type: 'news', id }; render(); return; }
      if (act === 'del-news') {
        if (confirm('حذف الخبر؟')) { await db.collection('news').doc(id).delete(); toast('تم الحذف'); await loadAll(); render(); }
        return;
      }
      if (act === 'add-sponsor') { editor = { type: 'sponsor', id: null }; render(); return; }
      if (act === 'edit-sponsor') { editor = { type: 'sponsor', id }; render(); return; }
      if (act === 'del-sponsor') {
        if (confirm('حذف الراعي؟')) { await db.collection('sponsors').doc(id).delete(); toast('تم الحذف'); await loadAll(); render(); }
        return;
      }
    } catch (e) { toast(e.message, true); }
  }

  async function submitEditor(form) {
    const v = (id) => { const e = $('#' + id, form); return e ? e.value.trim() : ''; };
    const c = (id) => { const e = $('#' + id, form); return !!(e && e.checked); };
    try {
      if (editor.type === 'names') {
        const l = cfg.levels.find((x) => String(x.id) === String(editor.id));
        l.names = $('#names', form).value.split('\n').map((s) => s.trim()).filter(Boolean);
        await saveCfg(); editor = null; render(); return;
      }
      if (editor.type === 'level') {
        const name = v('name'); if (!name) { toast('اسم المستوى مطلوب', true); return; }
        if (editor.id) { const l = cfg.levels.find((x) => String(x.id) === String(editor.id)); l.name = name; }
        else cfg.levels.push({ id: Date.now(), name, names: [] });
        await saveCfg(); editor = null; render(); return;
      }
      if (editor.type === 'result') {
        const full_name = v('full_name'); if (!full_name) { toast('الاسم مطلوب', true); return; }
        const data = { id: editor.id || Date.now(), full_name, level_name: v('level_name'), score: num(v('score')), winner: c('winner') };
        if (editor.id) cfg.results = cfg.results.map((r) => String(r.id) === String(editor.id) ? data : r);
        else cfg.results.push(data);
        await saveCfg(); editor = null; render(); return;
      }
      if (editor.type === 'news') {
        const title = v('title'), body = v('body'); if (!title || !body) { toast('العنوان والنص مطلوبان', true); return; }
        const data = { title, body, type: v('type'), active: c('active'),
          start_at: fromLocal(v('start_at')), end_at: fromLocal(v('end_at')), created_at: now() };
        const imageFile = $('#image', form).files[0];
        if (imageFile) data.image = await uploadImage(imageFile);
        if (editor.id) await db.collection('news').doc(editor.id).update(data);
        else await db.collection('news').add(data);
        toast('تم الحفظ'); editor = null; await loadAll(); render(); return;
      }
      if (editor.type === 'sponsor') {
        const name = v('name'); if (!name) { toast('اسم الراعي مطلوب', true); return; }
        const old = sponsorList.find((x) => String(x.id) === String(editor.id));
        const data = { name, description: v('description'), services: v('services'), phone: v('phone'), whatsapp: v('whatsapp'),
          url: v('url'), address: v('address'), map_url: v('map_url'), sort_order: num(v('sort_order')),
          active: c('active'), social: { facebook: v('facebook'), instagram: v('instagram'), twitter: v('twitter') },
          images: old && Array.isArray(old.images) ? [...old.images] : [], created_at: old ? old.created_at : now() };
        const logoFile = $('#logo', form).files[0];
        if (logoFile) data.logo = await uploadImage(logoFile);
        else if (old && old.logo) data.logo = old.logo;
        for (const file of ($('#images', form).files || [])) data.images.push(await uploadImage(file));
        if (editor.id) await db.collection('sponsors').doc(editor.id).set(data);
        else await db.collection('sponsors').add(data);
        toast('تم الحفظ'); editor = null; await loadAll(); render();
      }
    } catch (e) { toast('تعذّر الحفظ: ' + e.message, true); }
  }

  async function saveSettingsClick() {
    try {
      $$('[data-cfg]').forEach((el) => {
        const path = el.dataset.cfg;
        const value = el.type === 'checkbox' ? el.checked
          : el.type === 'number' ? num(el.value)
            : (el.type === 'date' || el.type === 'url' || el.type === 'email') ? el.value.trim() : el.value;
        setPath(cfg, path, value);
      });
      await saveCfg();
    } catch (e) { toast('تعذّر الحفظ: ' + e.message, true); }
  }

  start();
})();
