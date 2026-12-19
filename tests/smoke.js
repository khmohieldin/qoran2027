'use strict';
/* اختبار شامل للتأكد من عمل الخادم والـ APIs */
const BASE = process.env.BASE || 'http://127.0.0.1:3000';
let cookie = '';
let passed = 0, failed = 0;

async function call(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(options.headers || {}) },
    ...options
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie && setCookie.startsWith('qan_session=')) cookie = setCookie.split(';')[0];
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
function check(name, condition, detail = '') {
  if (condition) { passed++; console.log('✓ ' + name); }
  else { failed++; console.log('✗ ' + name + (detail ? ' → ' + JSON.stringify(detail) : '')); }
}

(async () => {
  const health = await call('/api/health');
  check('الخادم يعمل', health.status === 200 && health.data.ok);

  const site = await call('/api/site');
  check('بيانات الموقع والأماكن', site.status === 200 && site.data.levels.length === 6 && site.data.collection.length === 2, site.data.collection);
  check('صفحة المبادرة والشكاوى والموسم الأول', site.data.initiative.facebook === 'https://www.facebook.com/Shubrasandi' && !!site.data.complaints && site.data.archive.url === '/old/');

  const oldSite = await fetch(BASE + '/old/').then(async (r) => ({ status: r.status, text: (await r.text()).slice(0, 400) }));
  check('أرشيف الموسم الأول يُخدم', oldSite.status === 200 && oldSite.text.length > 100, oldSite.status);

  const unauth = await call('/api/admin/overview');
  check('حماية لوحة التحكم', unauth.status === 401);

  const publicResults = await fetch(BASE + '/api/public/results').then((r) => r.json());
  check('النتائج متاحة للزوار', publicResults.ok === true && Array.isArray(publicResults.results));

  const acceptedBefore = await fetch(BASE + '/api/public/accepted?level_id=1').then((r) => r.json());
  check('قائمة المقبولين للزوار', acceptedBefore.ok === true && !!acceptedBefore.level && Array.isArray(acceptedBefore.names));

  const login = await call('/api/admin/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin12345' }) });
  check('دخول المدير العام', login.status === 200 && !!cookie, login.data);

  const me = await call('/api/admin/me');
  check('جلسة المستخدم', me.status === 200 && me.data.user.role === 'super_admin');

  const overview = await call('/api/admin/overview');
  check('إحصائيات لوحة التحكم', overview.status === 200 && typeof overview.data.overview.total === 'number');

  const created = await call('/api/admin/participants', { method: 'POST', body: JSON.stringify({
    full_name: 'اختبار Smoke', phone: '01000000099', level_id: 1, status: 'جديد',
    accepted: true, list_visible: true, list_order: 5
  }) });
  check('إضافة متسابق معتمد للقائمة', created.status === 200, created.data);
  const id = created.data.id;

  const acceptedAfter = await fetch(BASE + '/api/public/accepted?level_id=1').then((r) => r.json());
  check('الاسم يظهر للزوار بعد الاعتماد', acceptedAfter.names.some((n) => n.name === 'اختبار Smoke' && Object.keys(n).length === 2), acceptedAfter.names);
  check('بيانات المتسابق سرية', !JSON.stringify(acceptedAfter).includes('01000000099'));

  const hide = await call('/api/admin/participants/' + id + '/acceptance', { method: 'PATCH', body: JSON.stringify({ accepted: true, list_visible: false, list_order: 5 }) });
  check('إخفاء الاسم دون حذف البيانات', hide.status === 200 && !(await fetch(BASE + '/api/public/accepted?level_id=1').then((r) => r.json())).names.some((n) => n.name === 'اختبار Smoke'));

  const show = await call('/api/admin/participants/' + id + '/acceptance', { method: 'PATCH', body: JSON.stringify({ accepted: true, list_visible: true, list_order: 5 }) });
  check('إعادة إظهار الاسم', show.status === 200);

  const list = await call('/api/admin/participants?q=Smoke');
  check('البحث عن المتسابق', list.data.participants.length === 1);

  const updated = await call('/api/admin/participants/' + id, { method: 'PUT', body: JSON.stringify({ full_name: 'اختبار Smoke معدّل', status: 'تم تأكيد التسجيل' }) });
  check('تعديل المتسابق', updated.status === 200, updated.data);

  const result = await call('/api/admin/results/' + id, { method: 'PUT', body: JSON.stringify({ score: 95, qualified: true, winner: true, published: true }) });
  check('حفظ النتيجة', result.status === 200);

  const pub = await call('/api/public/results');
  check('النتائج المنشورة للزوار', pub.data.results.some((r) => r.full_name.includes('Smoke')));

  const sponsor = await call('/api/admin/sponsors', { method: 'POST', body: JSON.stringify({
    name: 'راعي Smoke', description: 'وصف', services: 'خدمات', phone: '01011111111',
    whatsapp: '01011111111', url: 'https://example.com', address: 'شبراسندي',
    social: { facebook: 'https://facebook.com/x' }, images: [], active: true, sort_order: 9
  }) });
  check('إضافة راعي', sponsor.status === 200, sponsor.data);
  const sponsorDetail = await fetch(BASE + '/api/public/sponsors/' + sponsor.data.id).then((r) => r.json());
  check('صفحة الراعي من قاعدة البيانات', sponsorDetail.ok === true && sponsorDetail.sponsor.name === 'راعي Smoke' && sponsorDetail.sponsor.services === 'خدمات');
  check('حذف الراعي', (await call('/api/admin/sponsors/' + sponsor.data.id, { method: 'DELETE' })).status === 200);

  const settings = await call('/api/admin/settings');
  check('قراءة الإعدادات', settings.status === 200 && !!settings.data.settings.site && !!settings.data.settings.collection && !!settings.data.settings.initiative && !!settings.data.settings.complaints);

  const setRes = await call('/api/admin/settings', { method: 'PUT', body: JSON.stringify({
    site: { ...settings.data.settings.site, tagline: 'تجربة' },
    acceptance: { enabled: false, title: 'المقبولون' },
    appearance: { theme: 'dark', showStats: true }
  }) });
  check('حفظ الإعدادات', setRes.status === 200);
  const siteAfter = await fetch(BASE + '/api/site').then((r) => r.json());
  check('الموقع يعكس الإعدادات فورًا', siteAfter.appearance.theme === 'dark' && siteAfter.acceptance.enabled === false);

  const deleted = await call('/api/admin/participants/' + id, { method: 'DELETE' });
  check('حذف المتسابق', deleted.status === 200);

  const backup = await call('/api/admin/backup');
  check('تصدير النسخة الاحتياطية', backup.status === 200 && !!backup.data.dump.data.users);

  const html = await fetch(BASE + '/').then((r) => r.text());
  check('الصفحة الرئيسية وSEO', html.includes('رتل وارتق') && html.includes('og:title') && html.includes('أماكن الحصول على استمارة الاشتراك') && html.includes('الشكاوى') && html.includes('الموسم الأول'));
  const adminHtml = await fetch(BASE + '/admin').then((r) => r.text());
  check('صفحة لوحة التحكم', adminHtml.includes('لوحة تحكم المسابقة'));

  console.log(`\nالنتيجة: ${passed} نجح، ${failed} فشل`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
