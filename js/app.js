'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (v) => {
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T') + (String(v).includes('Z') ? '' : 'Z'));
  return isNaN(d) ? String(v) : d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
};
const digits = (v) => String(v || '').replace(/\D/g, '');
const waLink = (v) => {
  if (!v) return '#';
  if (/^https?:\/\//i.test(v)) return v;
  const d = digits(v);
  return `https://wa.me/${d.startsWith('20') ? d : '20' + d.replace(/^0/, '')}`;
};
const telLink = (v) => `tel:${digits(v) || ''}`;

let state = null;
let tickerTimer = null;

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  let data;
  try { data = await res.json(); } catch { data = { ok: false, error: 'استجابة غير صالحة' }; }
  if (!res.ok || data.ok === false) throw new Error(data.error || `خطأ ${res.status}`);
  return data;
}
function toast(message, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type; el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

/* ---------- المظهر ---------- */
const THEME_ORDER = ['light', 'dark', 'auto'];
function applyTheme(mode) {
  const theme = ['light', 'dark', 'neon', 'gold', 'crimson'].includes(mode) ? mode : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  const btn = $('#themeToggle');
  if (btn) btn.classList.toggle('is-dark', theme !== 'light');
}
function currentTheme() {
  try { return localStorage.getItem('qan_theme') || state?.appearance?.theme || 'auto'; } catch { return 'auto'; }
}
$('#themeToggle').addEventListener('click', () => {
  const ORDER = ['light', 'dark', 'neon', 'gold', 'crimson'];
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  const next = ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length] || 'light';
  try { localStorage.setItem('qan_theme', next); } catch { /* ignore */ }
  applyTheme(next);
  toast('المظهر: ' + ({ light: 'فاتح', dark: 'داكن', neon: 'نيون', gold: 'أسود/أصفر', crimson: 'أحمر' })[next]);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (currentTheme() === 'auto') applyTheme('auto'); });

/* ---------- حجم الخط بالسحب ---------- */
function fontPct() {
  try {
    let v = Number(localStorage.getItem('qan_font_size') || 100);
    if (v <= 3) v = [100, 112, 125, 138][v] || 100;
    return Math.min(200, Math.max(100, Math.round(v / 5) * 5));
  } catch { return 100; }
}
function applyFontPct(pct, save = true) {
  pct = Math.min(200, Math.max(100, Math.round(Number(pct) / 5) * 5));
  document.documentElement.setAttribute('data-fontpct', String(pct));
  const r = $('#fontRange'); if (r) { r.value = pct; r.style.setProperty('--fill', ((pct - 100) / 100 * 100) + '%'); }
  const l = $('#fontPct'); if (l) l.textContent = pct + '%';
  const b = $('#fontSizeBtn');
  if (b) b.title = 'حجم الخط: ' + pct + '%';
  $$('.font-preset').forEach((p) => p.classList.toggle('active', Number(p.dataset.pct) === pct));
  if (save) { try { localStorage.setItem('qan_font_size', String(pct)); } catch { /* ignore */ } }
  return pct;
}
applyFontPct(fontPct(), false);
const fontPanel = $('#fontPanel');
$('#fontSizeBtn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!fontPanel) return;
  fontPanel.hidden = !fontPanel.hidden;
  if (!fontPanel.hidden) $('#fontRange')?.focus();
});
$('#fontRange')?.addEventListener('input', (e) => applyFontPct(Number(e.target.value)));
$('#fontReset')?.addEventListener('click', () => applyFontPct(100));
$$('.font-preset').forEach((p) => p.addEventListener('click', () => applyFontPct(Number(p.dataset.pct))));
$('#fontDone')?.addEventListener('click', () => { if (fontPanel) fontPanel.hidden = true; toast('حجم الخط: ' + fontPct() + '%'); });
document.addEventListener('click', (e) => { if (fontPanel && !fontPanel.hidden && !e.target.closest('.font-wrap')) fontPanel.hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && fontPanel) fontPanel.hidden = true; });

/* ---------- العداد ---------- */
let countdownTimer = null;
function startCountdown(dateStr, label) {
  const box = $('#countdown');
  if (!dateStr) { box.hidden = true; return; }
  const target = new Date(String(dateStr).length <= 10 ? dateStr + 'T23:59:59' : String(dateStr).replace(' ', 'T'));
  if (isNaN(target.getTime())) { box.hidden = true; return; }
  box.hidden = false;
  const tick = () => {
    const diff = target - new Date();
    if (diff <= 0) { box.innerHTML = `<div class="cd-label">${esc(label || 'موعد الاختبارات')} — بدأ بإذن الله</div>`; clearInterval(countdownTimer); return; }
    const d = Math.floor(diff / 86400000), h = Math.floor(diff / 3600000) % 24,
      m = Math.floor(diff / 60000) % 60, s = Math.floor(diff / 1000) % 60;
    box.innerHTML = [['اليوم', d], ['الساعة', h], ['الدقيقة', m], ['الثانية', s]]
      .map(([l, v]) => `<div class="cd-box"><b>${String(v).padStart(2, '0')}</b><span>${l}</span></div>`).join('') +
      `<div class="cd-label">${esc(label || 'موعد الاختبارات')} — ${fmtDate(dateStr)}</div>`;
  };
  tick(); clearInterval(countdownTimer); countdownTimer = setInterval(tick, 1000);
}

/* ---------- بطاقات ---------- */
function levelCard(level) {
  const number = String(level.name).split(/\s+/)[0] || level.name;
  return `<a class="card level-card" href="#/level/${level.id}">
    <div class="num">${esc(number)}</div><h3>${esc(level.name)}</h3>
    <p>${level.accepted ? `${level.accepted} مقبولًا` : 'اضغط لعرض المقبولين'}</p>
    <span class="go">عرض المقبولين ←</span>
  </a>`;
}
function newsCard(item) {
  return `<article class="card news-card">
    <div class="meta"><span class="tag${item.type === 'عاجل' ? ' tag-hot' : ''}">${esc(item.type || 'خبر')}</span><span>${fmtDate(item.created_at)}</span></div>
    <h3>${esc(item.title)}</h3><p>${esc(item.body)}</p>
    ${item.image ? `<img src="${esc(item.image)}" alt="" loading="lazy" style="border-radius:10px;margin-top:10px;max-height:170px;width:100%;object-fit:cover">` : ''}
  </article>`;
}
function sponsorCard(s) {
  const inner = s.logo ? `<img src="${esc(s.logo)}" alt="${esc(s.name)}" loading="lazy">` : `<span class="sponsor-fallback">${esc(s.name)}</span>`;
  return `<a class="card sponsor-card" href="#/sponsor/${s.id}">${inner}${s.description ? `<p>${esc(s.description)}</p>` : ''}</a>`;
}
function officialCard(c) {
  const name = c.name || 'مسؤول المسابقة';
  return `<article class="card official-card">
    <div class="official-top"><div class="official-avatar">${esc(String(name).charAt(0))}</div>
      <div><h3>${esc(name)}</h3><small>مسؤول استلام الاستمارات والاستفسارات</small></div></div>
    <div class="official-phone">${esc(c.phone || '—')}</div>
    <div class="official-actions">
      <a class="btn btn-primary btn-sm" href="${telLink(c.phone)}">📞 اتصال مباشر</a>
      <a class="btn btn-wa btn-sm" href="${waLink(c.whatsapp || c.phone)}" target="_blank" rel="noopener">💬 واتساب</a>
    </div>
    <a class="btn btn-gold btn-sm" href="${waLink(c.whatsapp || c.phone)}?text=${encodeURIComponent('السلام عليكم، أريد استلام استمارة اشتراك مسابقة رتل وارتق')}" target="_blank" rel="noopener">${esc(c.label || 'استلم استمارتك')}</a>
    <div class="note-strip">الاستمارات الورقية متاحة لدى ${esc(name)}</div>
  </article>`;
}

/* ---------- الرندر ---------- */
function renderHome() {
  const s = state.site;
  $('#brandSeason').textContent = s.season || 'الموسم الثاني';
  $('#heroSeason').textContent = s.season || 'الموسم الثاني';
  $('#heroTtagline').textContent = s.tagline || '';
  $('#heroOrganizer').textContent = s.organizer || '';
  $('#homeIntro').textContent = s.description || '';
  $('#homeGoals').textContent = s.goals || '—';
  $('#homeMessage').textContent = s.details || s.tagline || '';
  $('#footerDesc').textContent = (s.description || '').slice(0, 170);
  $('#footerOrg').textContent = s.organizer || '';
  $('#year').textContent = new Date().getFullYear();

  if (state.identity && state.identity.logo) {
    $('#siteLogo').src = state.identity.logo; $('#siteLogo').hidden = false; $('#logoFallback').hidden = true;
  }
  if (state.appearance && state.appearance.showStats) {
    $('#heroStats').innerHTML = `<div><b data-count="${state.stats.total}">0</b><span>متسابق مسجل</span></div>
      <div><b data-count="${state.levels.length}">0</b><span>مستوى حفظ</span></div>
      <div><b data-count="${state.stats.winners}">0</b><span>فائز مُكرَّم</span></div>`;
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    $$('#heroStats b[data-count]').forEach((el) => {
      const target = Number(el.dataset.count) || 0;
      if (reduceMotion || !target) { el.textContent = target; return; }
      const t0 = performance.now(), dur = 900;
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  startCountdown(state.exam && state.exam.date, state.exam && state.exam.label);

  const steps = Array.isArray(state.steps) && state.steps.length
    ? state.steps
    : String(s.stages || '').split('←').map((x) => x.trim()).filter(Boolean).map((title) => ({ title, desc: 'مرحلة من مراحل مسابقة رتل وارتق' }));
  $('#stepsGrid').innerHTML = steps.length
    ? steps.map((st) => `<div class="step"><h4>${esc(st.title)}</h4><p>${esc(st.desc || '')}</p></div>`).join('')
    : '<div class="empty">ستُعلن المراحل قريبًا</div>';

  const cards = state.levels.map(levelCard).join('');
  if ($('#homeLevels')) $('#homeLevels').innerHTML = cards || '<div class="empty">لا توجد مستويات متاحة</div>';
  if ($('#homeNews')) $('#homeNews').innerHTML = state.news.slice(0, 3).map(newsCard).join('') || '<div class="empty">لا توجد أخبار بعد</div>';
  if ($('#homeSponsors')) $('#homeSponsors').innerHTML = state.sponsors.length ? state.sponsors.map(sponsorCard).join('') : '<div class="empty">سيظهر الرعاة قريبًا</div>';
  if ($('#homeCollection')) $('#homeCollection').innerHTML = state.collection.length ? state.collection.map(officialCard).join('') : '<div class="empty">لا توجد أماكن محددة بعد</div>';
  if ($('#formsGrid') && $('#homeCollection')) $('#formsGrid').innerHTML = $('#homeCollection').innerHTML;

  // شريط الرعاة المتحرك
  const strip = state.sponsorStrip || {};
  const sec = $('#marqueeSection');
  if (strip.enabled !== false) {
    sec.hidden = false;
    const head = sec.querySelector('.marquee-head');
    if (state.sponsors.length) {
      if (head) head.textContent = '🤝 شركاء المسابقة وداعموها';
      const logoA = (s, dup) => `<a class="marquee-logo" href="#/sponsor/${s.id}"${dup ? ' aria-hidden="true" tabindex="-1"' : ''}>${s.logo ? `<img src="${esc(s.logo)}" alt="${dup ? '' : esc(s.name)}" loading="eager" decoding="async">` : `<span>${esc(s.name)}</span>`}</a>`;
      const reps = Math.max(1, Math.ceil(4 / state.sponsors.length));
      const half = state.sponsors.map((s) => logoA(s, false)).join('').repeat(reps);
      const halfDup = state.sponsors.map((s) => logoA(s, true)).join('').repeat(reps);
      $('#marqueeTrack').innerHTML = half + halfDup;
    } else {
      if (head) head.textContent = '🤝 رعاة الموسم الثاني — قريبًا';
      const soonTile = (dup) => `<span class="marquee-logo marquee-soon"${dup ? ' aria-hidden="true"' : ''}><span class="soon-badge">قريبًا</span><span class="soon-name">شعار الراعي هنا</span></span>`;
      const seq = soonTile(false).repeat(4);
      const seqDup = soonTile(true).repeat(4);
      $('#marqueeTrack').innerHTML = seq + seqDup;
    }
    $('#marqueeTrack').style.setProperty('--marquee-speed', `${strip.speed || 38}s`);
    $('#marqueeTrack').classList.toggle('paused', !!strip.paused);
  } else sec.hidden = true;

  if (state.contact.whatsapp) { $('#waFab').hidden = false; $('#waFab').href = waLink(state.contact.whatsapp); }
  const footerMap = [['واتساب', state.contact.whatsapp ? waLink(state.contact.whatsapp) : ''], ['تليجرام', state.contact.telegram], ['فيسبوك', state.contact.facebook], ['البريد', state.contact.email ? 'mailto:' + state.contact.email : '']];
  $('#footerContact').innerHTML = footerMap.filter(([, u]) => u).map(([l, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)}</a>`).join('');

  // المبادرة والموسم الأول
  const init = state.initiative || {}, arch = state.archive || {};
  $('#navInitiative').href = init.facebook || '#';
  $('#navArchive').href = arch.url || '/old/';
  $('#footerInitiative').href = init.facebook || '#';
  $('#footerArchive').href = arch.url || '/old/';
  $('#homeExtra').innerHTML = `
    <article class="card official-card">
      <div class="official-top"><div class="official-avatar">م</div><div><h3>${esc(init.name || 'المبادرة')}</h3><small>الجهة المنظمة للمسابقة</small></div></div>
      <p>${esc(state.site.organizer || '')}</p>
      <div class="official-actions">
        <a class="btn btn-blue btn-sm" href="${esc(init.facebook || '#')}" target="_blank" rel="noopener">📘 صفحة المبادرة على فيسبوك</a>
        <a class="btn btn-ghost btn-sm" href="#/contact">ℹ️ تواصل معنا</a>
      </div>
    </article>
    <article class="card official-card">
      <div class="official-top"><div class="official-avatar">1</div><div><h3>${esc(arch.title || 'الموسم الأول')}</h3><small>أرشيف المسابقة</small></div></div>
      <p>${esc(arch.note || 'تابع ما تحقق في الموسم الأول')}</p>
      <div class="official-actions"><a class="btn btn-gold btn-sm" href="${esc(arch.url || '/old/')}" target="_blank">🕊️ زر موقع الموسم الأول</a></div>
    </article>`;

  const ann = state.news.find((n) => /تنبيه|إعلان|عاجل/.test(n.type || ''));
  if (ann) {
    const a = $('#announce'); a.hidden = false;
    a.innerHTML = `<span class="dot"></span>${esc(ann.title)} — <a href="#/news" style="text-decoration:underline">التفاصيل</a>`;
  }
}

function renderCompetition() {
  const s = state.site;
  $('#compTitle').textContent = `${s.name || ''} — ${s.season || ''}`;
  $('#compDesc').textContent = s.description || '';
  $('#compTerms').textContent = s.terms || '—';
  $('#compPrizes').textContent = s.prizes || '—';
  $('#compDates').textContent = [(Array.isArray(state.steps) && state.steps.length ? state.steps.map((x) => x.title).join(' ← ') : s.stages), state.exam?.date ? `موعد الاختبارات: ${fmtDate(state.exam.date)}` : '', state.exam?.result_date ? `إعلان النتائج: ${fmtDate(state.exam.result_date)}` : ''].filter(Boolean).join('\n') || 'تُعلن المواعيد قريبًا';
  $('#compSystem').textContent = s.details || '—';
}

function renderLevels() { $('#levelsGrid').innerHTML = state.levels.map(levelCard).join('') || '<div class="empty">لا توجد مستويات متاحة</div>'; }
function renderAcceptedIndex() {
  $('#acceptedHeading').textContent = state.acceptance?.title || 'المقبولون في المسابقة';
  $('#acceptedLevels').innerHTML = state.levels.map(levelCard).join('') || '<div class="empty">لا توجد مستويات متاحة</div>';
}
function renderNews() { $('#newsGrid').innerHTML = state.news.map(newsCard).join('') || '<div class="empty">لا توجد أخبار أو إعلانات حاليًا</div>'; }
function renderSponsors() { $('#sponsorsGrid').innerHTML = state.sponsors.map(sponsorCard).join('') || '<div class="empty">سيظهر الرعاة قريبًا</div>'; }
function renderContact() {
  $('#contactOfficials').innerHTML = state.collection.length ? state.collection.map(officialCard).join('') : '<div class="empty">لا توجد وسائل تواصل</div>';
  const c = state.contact;
  const items = [['📘', 'فيسبوك', c.facebook], ['✉️', 'البريد', c.email ? 'mailto:' + c.email : ''], ['📞', 'الهاتف', c.phone ? 'tel:' + c.phone : ''], ['📍', 'العنوان', null, c.address]];
  $('#contactList').innerHTML = items.filter((i) => i[2] || i[3]).map(([icon, label, url, value]) =>
    `<div class="contact-item"><div class="ci">${icon}</div><div><small>${esc(label)}</small><strong>${esc(value || label)}</strong></div></div>`).join('');
}

async function renderLevel(id) {
  clearInterval(tickerTimer);
  const box = $('#levelContent'), title = $('#levelTitle'), sub = $('#levelSubtitle');
  title.textContent = 'جارٍ التحميل...'; sub.textContent = '';
  box.innerHTML = '<div class="skeleton">جارٍ تحميل الأسماء...</div>';
  try {
    const res = await api('/api/public/accepted?level_id=' + encodeURIComponent(id));
    if (!res.enabled) {
      title.textContent = 'قوائم المقبولين';
      box.innerHTML = '<div class="empty"><span class="big">🔒</span>قوائم المقبولين مخفية حاليًا من الإدارة.</div>';
      return;
    }
    if (!res.level) { title.textContent = 'المستوى غير موجود'; box.innerHTML = '<div class="empty">اختر مستوى صحيحًا</div>'; return; }
    title.textContent = `المقبولون في ${res.level.name}`;
    sub.textContent = `${res.names.length} اسمًا معتمدًا من الإدارة`;
    const names = res.names.map((n) => n.name);
    window.__acceptedNames = names;
    showListMode(names);
    $('#modeList').onclick = () => { clearInterval(tickerTimer); showListMode(names); setMode('list'); };
    $('#modeTicker').onclick = () => { showTickerMode(names); setMode('ticker'); };
    setMode('list');
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function setMode(mode) {
  $('#modeList').classList.toggle('active', mode === 'list');
  $('#modeTicker').classList.toggle('active', mode === 'ticker');
}
function showListMode(names) {
  $('#levelContent').innerHTML = names.length
    ? `<div class="accepted-list">${names.map((n, i) => `<div class="accepted-row" style="--i:${i}"><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="name">${esc(n)}</span></div>`).join('')}</div>`
    : '<div class="empty"><span class="big">📋</span>لم يُعتمد أي اسم في هذا المستوى بعد.</div>';
}
function showTickerMode(names) {
  if (!names.length) { showListMode(names); return; }
  const box = $('#levelContent');
  box.innerHTML = `<div class="ticker-box"><div><small>المقبولون في هذا المستوى</small><div class="ticker-name" id="tickerName"></div></div></div>
    <div class="ticker-controls"><button class="btn btn-ghost btn-sm" id="tickerPrev">◀ السابق</button><button class="btn btn-ghost btn-sm" id="tickerNext">التالي ▶</button></div>`;
  let i = 0;
  const show = () => {
    const el = $('#tickerName'); if (!el) return;
    el.classList.remove('enter'); void el.offsetWidth;
    el.textContent = names[i]; el.classList.add('enter');
  };
  show();
  clearInterval(tickerTimer);
  tickerTimer = setInterval(() => { i = (i + 1) % names.length; show(); }, 2600);
  $('#tickerPrev').onclick = () => { i = (i - 1 + names.length) % names.length; show(); };
  $('#tickerNext').onclick = () => { i = (i + 1) % names.length; show(); };
}

async function renderSponsorPage(id) {
  const box = $('#sponsorDetail');
  box.innerHTML = '<div class="skeleton">جارٍ التحميل...</div>';
  try {
    const { sponsor: s } = await api('/api/public/sponsors/' + encodeURIComponent(id));
    const social = Object.entries(s.social || {}).filter(([, v]) => v).map(([k, v]) => `<a class="btn btn-ghost btn-sm" href="${esc(v)}" target="_blank" rel="noopener">${esc(k)} ↗</a>`).join('');
    box.innerHTML = `<div class="sponsor-hero">
      <div>${s.logo ? `<img class="logo" src="${esc(s.logo)}" alt="${esc(s.name)}">` : '<div class="empty">لا يوجد شعار</div>'}</div>
      <div>
        <h2>${esc(s.name)}</h2><p>${esc(s.description || '')}</p><p class="pre-line">${esc(s.services || '')}</p>
        <div class="official-actions" style="margin-top:14px">
          ${s.phone ? `<a class="btn btn-primary btn-sm" href="${telLink(s.phone)}">📞 ${esc(s.phone)}</a>` : ''}
          ${s.whatsapp ? `<a class="btn btn-wa btn-sm" href="${waLink(s.whatsapp)}" target="_blank" rel="noopener">💬 واتساب</a>` : ''}
          ${s.url ? `<a class="btn btn-gold btn-sm" href="${esc(s.url)}" target="_blank" rel="noopener">🌐 الموقع</a>` : ''}
          ${social}
        </div>
        ${s.address ? `<p style="margin-top:12px">📍 ${esc(s.address)} ${s.map_url ? `<a class="map-link" href="${esc(s.map_url)}" target="_blank" rel="noopener">الموقع على الخريطة ↗</a>` : ''}</p>` : ''}
      </div></div>
      ${s.images?.length ? `<div class="section-head" style="margin-top:30px"><h3>معرض الصور</h3></div><div class="sponsor-images">${s.images.map((img) => `<img src="${esc(img)}" alt="${esc(s.name)}" loading="lazy">`).join('')}</div>` : ''}
      <div style="text-align:center;margin-top:26px"><button class="btn btn-ghost" data-go="sponsors">← كل الرعاة</button></div>`;
    $$('[data-go]', box).forEach((b) => b.onclick = () => { location.hash = '#/' + b.dataset.go; });
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function renderResults() {
  const box = $('#resultsBox'); box.innerHTML = '<div class="skeleton">جارٍ التحميل...</div>';
  try {
    const res = await api('/api/public/results');
    box.innerHTML = res.results.length
      ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>الاسم</th><th>المستوى</th><th>الدرجة</th></tr></thead><tbody>${res.results.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.full_name)}</td><td>${esc(r.level_name || '—')}</td><td>${esc(r.score == null ? '—' : r.score)}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><span class="big">🏅</span>لم تُنشر نتائج بعد. تابع قسم الأخبار.</div>';
  } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

function complaintText() {
  const name = $('#cpName').value.trim(), type = $('#cpType').value, subject = $('#cpSubject').value.trim(), message = $('#cpMessage').value.trim();
  return `السلام عليكم ورحمة الله وبركاته،\n${name ? 'أنا ' + name + '، ' : ''}أتقدم بـ ${type}${subject ? ' بعنوان: ' + subject : ''}:\n${message || '(بدون تفاصيل إضافية)'}\n\nشكرًا لكم.`;
}
function renderComplaints() {
  const c = state.complaints || {};
  if (!c.enabled) { $('#complaintsHome').hidden = true; return; }
  $('#complaintsHome').hidden = false;
  $('#complaintsTitle').textContent = c.title || 'الشكاوى والاستفسارات العام';
  $('#complaintsText').textContent = c.text || '';
  const items = [];
  if (c.phone) items.push(`<a class="btn btn-primary" href="${telLink(c.phone)}">📞 اتصال مباشر<br><b dir="ltr">${esc(c.phone)}</b></a>`);
  if (c.whatsapp) items.push(`<a class="btn btn-wa" href="${waLink(c.whatsapp)}" target="_blank" rel="noopener">💬 مراسلة واتساب<br><b dir="ltr">${esc(c.whatsapp)}</b></a>`);
  if (c.email) items.push(`<a class="btn btn-ghost" href="mailto:${esc(c.email)}">✉️ بريد إلكتروني<br><b>${esc(c.email)}</b></a>`);
  $('#complaintsContact').innerHTML = `<div class="card" style="height:100%">
    <div class="icon">📞</div><h3>مسؤول المسابقة</h3>
    <p>خالد محي الدين — مستعد لاستقبال شكواك واستفسارك مباشرة.</p>
    <div class="official-actions" style="margin-top:16px">${items.join('') || '<div class="empty">لا توجد وسائل تواصل محددة</div>'}</div>
    <div class="note-strip">مسؤول استلام الاستمارات: الأستاذ إبراهيم حمدي — 01023487607</div>
    <div style="margin-top:12px"><a class="btn btn-ghost btn-sm" href="#/contact">كل وسائل التواصل ←</a></div></div>`;

  $('#cpMessage').addEventListener('input', () => { $('#cpCount').textContent = `${$('#cpMessage').value.length} / 800`; });
  $('#complaintForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = $('#cpMessage').value.trim(), subject = $('#cpSubject').value.trim();
    if (!message) { toast('اكتب تفاصيل الرسالة أولًا', 'error'); $('#cpMessage').focus(); return; }
    const btn = $('#complaintForm button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      await api('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          name: $('#cpName').value.trim(),
          type: $('#cpType').value,
          subject,
          message
        })
      });
      toast('تم إرسال رسالتك إلى إدارة المسابقة بنجاح ✅');
      $('#complaintForm').reset();
      $('#cpCount').textContent = '0 / 800';
    } catch (err) {
      toast(err.message || 'تعذّر إرسال الرسالة', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  $('#cpCopy').onclick = async () => {
    const text = complaintText();
    try { await navigator.clipboard.writeText(text); toast('تم نسخ الرسالة'); }
    catch { toast('تعذّر النسخ، حدد النص وانسخه يدويًا', 'error'); }
  };
}

/* ---------- التنقل ---------- */
const VIEWS = ['home', 'competition', 'levels', 'accepted', 'news', 'results', 'sponsors', 'contact', 'forms', 'complaints', 'archive'];
function route() {
  clearInterval(tickerTimer);
  const hash = location.hash.replace(/^#\/?/, '');
  const parts = hash.split('/').filter(Boolean);
  let view = VIEWS.includes(parts[0]) ? parts[0] : 'home';
  if (parts[0] === 'level' && parts[1]) view = 'level';
  if (parts[0] === 'sponsor' && parts[1]) view = 'sponsor';
  const displayView = (view === 'complaints' || view === 'forms') ? 'home' : view;
  $$('.view').forEach((el) => el.classList.toggle('active', el.id === 'view-' + displayView));
  const navKey = view === 'level' ? 'accepted' : (view === 'sponsor' ? 'sponsors' : view);
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === navKey));
  $('#nav').classList.remove('open');
  const label = $('#nav a[data-view="' + navKey + '"]')?.textContent || '';
  document.title = `${state?.site?.name || 'رتل وارتق'} | ${state?.site?.season || ''}${label ? ' — ' + label : ''}`;
  if (view === 'complaints') {
    setTimeout(() => $('#complaintsHome')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  if (view === 'forms') {
    setTimeout(() => $('#forms')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }
  if (view === 'results') renderResults();
  if (view === 'level') renderLevel(parts[1]);
  if (view === 'sponsor') renderSponsorPage(parts[1]);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
$$('[data-go]').forEach((btn) => btn.addEventListener('click', () => {
  const target = '#/' + btn.dataset.go;
  if (location.hash === target) route();
  else location.hash = target;
}));
$('#menuBtn').onclick = () => $('#nav').classList.toggle('open');
window.addEventListener('hashchange', route);

/* ---------- الإذاعة ---------- */
function setupRadio() {
  const radio = state.radio || {};
  if (radio.enabled === false) return;
  const streamUrl = radio.url || 'https://stream.radiojar.com/8s5u5tpdtwzuv';
  const fab = $('#radioFab'), audio = $('#radioAudio'), toggle = $('#radioToggle');
  $('#radioTitle').textContent = radio.title || 'إذاعة القرآن الكريم';
  audio.src = streamUrl;
  audio.volume = Number($('#radioVolume').value);
  fab.hidden = false;

  const tryPlay = async () => {
    try {
      await audio.play();
      toggle.textContent = '❚❚';
      return true;
    } catch {
      toggle.textContent = '▶';
      return false;
    }
  };

  // تشغيل تلقائي عند فتح الموقع، أو عند أول تفاعل إذا حظر المتصفح التشغيل التلقائي
  tryPlay().then((ok) => {
    if (!ok) {
      const unlock = () => {
        if (audio.paused) tryPlay();
        document.removeEventListener('pointerdown', unlock);
        document.removeEventListener('keydown', unlock);
      };
      document.addEventListener('pointerdown', unlock, { once: true });
      document.addEventListener('keydown', unlock, { once: true });
    }
  });

  toggle.addEventListener('click', async () => {
    if (audio.paused) {
      const ok = await tryPlay();
      if (!ok) toast('تعذّر تشغيل البث، تحقق من رابط الإذاعة', 'error');
    } else {
      audio.pause();
      toggle.textContent = '▶';
    }
  });
  $('#radioVolume').addEventListener('input', (e) => { audio.volume = Number(e.target.value); });
  audio.addEventListener('error', () => toast('رابط الإذاعة غير متاح حاليًا', 'error'));
}

function renderCustomSections() {
  const box = $('#customSectionsHome');
  if (!box) return;
  let sections = [];
  try {
    const raw = state.custom_sections || state.appearance?.custom_sections;
    sections = typeof raw === 'string' ? JSON.parse(raw) : (Array.isArray(raw) ? raw : []);
  } catch { sections = []; }
  if (!sections.length) { box.innerHTML = ''; return; }
  box.innerHTML = sections.map((s, idx) => `
    <div class="section ${idx % 2 === 0 ? '' : 'alt'} reveal revealed">
      <div class="container">
        <div class="section-head">
          ${s.kicker ? `<span class="kicker">${esc(s.kicker)}</span>` : ''}
          <h2>${esc(s.icon ? s.icon + ' ' : '')}${esc(s.title)}</h2>
        </div>
        <div class="card" style="max-width:860px;margin:auto">
          <p class="pre-line" style="margin:0">${esc(s.body)}</p>
        </div>
      </div>
    </div>
  `).join('');
}

/* ---------- الإقلاع ---------- */
(async function init() {
  try {
    state = await api('/api/site');
    applyTheme(currentTheme());
    renderHome(); renderCompetition(); renderLevels(); renderAcceptedIndex();
    renderNews(); renderSponsors(); renderContact(); renderCustomSections(); renderComplaints(); setupRadio(); route();
  } catch (err) { toast('تعذّر تحميل بيانات الموقع: ' + err.message, 'error'); }
})();


/* ---------- تحسينات التفاعل والسرد البصري ---------- */
(function initNarrativeUX() {
  const progressBar = $('#scrollProgress');
  const header = $('.site-header');
  const backToTop = $('#backToTop');

  const onScroll = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (progressBar) {
      const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
      progressBar.style.width = pct + '%';
    }
    if (header) header.classList.toggle('scrolled', scrollTop > 24);
    if (backToTop) backToTop.hidden = scrollTop < 380;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (backToTop) {
    backToTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  // مزامنة شريط التنقل السفلي للهواتف مع المسار الحالي
  const syncMobileNav = () => {
    const hash = location.hash || '#/';
    const view = (hash.replace(/^#\/?/, '').split('/')[0]) || 'home';
    const activeView = view === 'level' ? 'accepted' : view;
    $$('#mobileBottomNav a').forEach((a) => {
      a.classList.toggle('active', a.dataset.view === activeView);
    });
  };
  window.addEventListener('hashchange', syncMobileNav);
  syncMobileNav();

  // ظهور تدريجي للفصول عند التمرير
  const reveals = $$('.reveal');
  if ('IntersectionObserver' in window && reveals.length) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('revealed'));
  }
})();


/* ---------- أرشيف الموسم الأول (أبيض وأسود) ---------- */
function renderArchive() {
  const spBox = document.getElementById('archiveSponsors');
  const galBox = document.getElementById('archiveGallery');
  if (spBox) {
    const sponsors = (state && state.sponsors) ? state.sponsors : [];
    spBox.innerHTML = sponsors.length
      ? sponsors.map((s) => sponsorCard(s)).join('')
      : '<p style="grid-column:1/-1;text-align:center;color:#666">رعاة الموسم الأول موثقون في سجل المبادرة</p>';
  }
  if (galBox) {
    const newsImages = (state && state.news ? state.news : []).filter((n) => n.image).map((n) => ({ src: n.image, caption: n.title }));
    const photos = newsImages.length ? newsImages : [
      { src: '/logo.jpg', caption: 'شعار مسابقة رتل وارتقِ — الذاكرة الأولى' }
    ];
    galBox.innerHTML = photos.map((p) => `
      <figure class="archive-photo">
        <img src="${esc(p.src)}" alt="${esc(p.caption)}" loading="lazy">
        <figcaption>${esc(p.caption)}</figcaption>
      </figure>
    `).join('');
  }
}
window.addEventListener('hashchange', () => { if ((location.hash || '').includes('archive')) renderArchive(); });
setTimeout(() => { if ((location.hash || '').includes('archive')) renderArchive(); }, 400);


/* ---------- بحث ذكي في قوائم المقبولين (يدعم العربية) ---------- */
(function initAcceptedSearch() {
  const normAr = (s) => String(s || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/عبد\s+/g, 'عبد')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  const matchesQuery = (name, query) => {
    const qNorm = normAr(query);
    if (!qNorm) return true;
    const nNorm = normAr(name);
    const tokens = qNorm.split(' ').filter(Boolean);
    return tokens.every((t) => nNorm.includes(t));
  };

  let allAcceptedCache = null;
  let loadingPromise = null;

  async function loadAllAccepted() {
    if (allAcceptedCache) return allAcceptedCache;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      const levels = (state && state.levels) ? state.levels : [];
      const rows = [];
      let enabled = true;
      await Promise.all(levels.map(async (lvl) => {
        try {
          const res = await api('/api/public/accepted?level_id=' + encodeURIComponent(lvl.id));
          if (res && res.enabled === false) { enabled = false; return; }
          const names = (res && res.names) || [];
          names.forEach((n) => rows.push({ name: n.name || n, levelId: lvl.id, levelName: (res.level && res.level.name) || lvl.name }));
        } catch { /* ignore */ }
      }));
      allAcceptedCache = { enabled, rows };
      return allAcceptedCache;
    })();
    return loadingPromise;
  }

  const globalInput = $('#acceptedSearch');
  const globalClear = $('#acceptedSearchClear');
  const globalMeta = $('#acceptedSearchMeta');
  const globalResults = $('#acceptedSearchResults');
  const levelsGrid = $('#acceptedLevels');

  if (globalInput && globalResults && globalMeta) {
    let timer;
    const runSearch = async () => {
      const q = globalInput.value.trim();
      if (globalClear) globalClear.hidden = !q;
      if (!q) {
        globalResults.hidden = true;
        globalMeta.hidden = true;
        globalResults.innerHTML = '';
        if (levelsGrid) levelsGrid.hidden = false;
        return;
      }
      if (levelsGrid) levelsGrid.hidden = true;
      globalMeta.hidden = false;
      globalMeta.textContent = 'جارٍ البحث...';
      globalResults.hidden = false;
      globalResults.innerHTML = '';

      const { enabled, rows } = await loadAllAccepted();
      if (!enabled) {
        globalMeta.textContent = 'قوائم المقبولين مخفية حاليًا من الإدارة.';
        return;
      }
      const hits = rows.filter((r) => matchesQuery(r.name, q));
      if (!hits.length) {
        globalMeta.textContent = `لم يُعثر على اسم مطابق لـ «${q}»`;
        globalResults.innerHTML = '<div class="empty"><span class="big">🔎</span>لا يوجد اسم مقبول مطابق للبحث. تأكد من كتابة الاسم بشكل صحيح.</div>';
        return;
      }
      globalMeta.textContent = `تم العثور على ${hits.length} ${hits.length === 1 ? 'اسم مطابق' : 'أسماء مطابقة'}`;
      globalResults.innerHTML = hits.map((h) => `
        <a class="accepted-search-result" href="#/level/${encodeURIComponent(h.levelId)}">
          <div>
            <div class="res-name">${esc(h.name)}</div>
            <span class="res-ok">✅ مقبول في المسابقة</span>
          </div>
          <span class="res-level">${esc(h.levelName)}</span>
        </a>
      `).join('');
    };

    globalInput.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runSearch, 180); });
    if (globalClear) globalClear.addEventListener('click', () => { globalInput.value = ''; runSearch(); globalInput.focus(); });
  }

  // البحث داخل صفحة مستوى محدد
  const levelInput = $('#levelSearch');
  const levelClear = $('#levelSearchClear');
  if (levelInput) {
    const filterLevel = () => {
      const q = levelInput.value.trim();
      if (levelClear) levelClear.hidden = !q;
      const baseNames = Array.isArray(window.__acceptedNames) ? window.__acceptedNames : [];
      const filtered = q ? baseNames.filter((n) => matchesQuery(n, q)) : baseNames;
      if (!filtered.length && q) {
        $('#levelContent').innerHTML = `<div class="empty"><span class="big">🔎</span>لا يوجد اسم مطابق لـ «${esc(q)}» في هذا المستوى.</div>`;
        return;
      }
      showListMode(filtered);
      setMode('list');
    };
    levelInput.addEventListener('input', filterLevel);
    if (levelClear) levelClear.addEventListener('click', () => { levelInput.value = ''; filterLevel(); levelInput.focus(); });
    window.addEventListener('hashchange', () => {
      if ((location.hash || '').startsWith('#/level/')) {
        levelInput.value = '';
        if (levelClear) levelClear.hidden = true;
      }
    });
  }
})();


/* ---------- تثبيت التطبيق (PWA للأندرويد والآيفون) ---------- */
(function initPWA() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  let deferredPrompt = null;
  const androidBtn = $('#installAndroidBtn');
  const iosBtn = $('#installIosBtn');
  const modal = $('#pwaGuideModal');
  const mTitle = $('#pwaModalTitle');
  const mBody = $('#pwaModalBody');
  const mClose = $('#pwaModalClose');
  const mOk = $('#pwaModalOk');
  const closeModal = () => { if (modal) modal.hidden = true; };
  const openModal = (title, html) => {
    if (!modal) return;
    if (mTitle) mTitle.textContent = title;
    if (mBody) mBody.innerHTML = html;
    modal.hidden = false;
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (androidBtn) androidBtn.textContent = '⬇ تثبيت التطبيق الآن';
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    toast('تم تثبيت تطبيق رتل وارتق على جهازك ✅');
  });

  if (androidBtn) {
    androidBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') toast('جارٍ تثبيت التطبيق...');
        deferredPrompt = null;
        return;
      }
      openModal('تثبيت التطبيق على أندرويد', `
        <ol class="pwa-steps">
          <li>افتح الموقع من متصفح <strong>Chrome</strong>.</li>
          <li>اضغط على قائمة <strong>⋮</strong> (الثلاث نقاط أعلى الشاشة).</li>
          <li>اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«الإضافة إلى الشاشة الرئيسية»</strong>.</li>
          <li>اضغط <strong>تثبيت</strong> ليظهر التطبيق بأيقونته على هاتفك فورًا.</li>
        </ol>
      `);
    });
  }

  if (iosBtn) {
    iosBtn.addEventListener('click', () => {
      openModal('تثبيت التطبيق على آيفون', `
        <ol class="pwa-steps">
          <li>افتح الموقع من متصفح <strong>Safari</strong>.</li>
          <li>اضغط على زر <strong>المشاركة ⬆️</strong> أسفل الشاشة.</li>
          <li>مرّر للأسفل واختر <strong>«إضافة إلى الصفحة الرئيسية» (Add to Home Screen)</strong>.</li>
          <li>اضغط <strong>إضافة (Add)</strong> ليظهر التطبيق على شاشة الآيفون بملء الشاشة.</li>
        </ol>
      `);
    });
  }

  if (mClose) mClose.addEventListener('click', closeModal);
  if (mOk) mOk.addEventListener('click', closeModal);
  if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
})();
