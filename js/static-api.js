'use strict';
// Static API Bridge for GitHub Pages (serves public snapshot from gh-pages-data.js
// and sends complaints to Firebase Firestore when rules allow it).
(function initStaticApi() {
  const realFetch = window.fetch.bind(window);
  const data = () => window.QAN_STATIC_DATA || {};

  function jsonResp(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  window.fetch = async function (input, options = {}) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
    let url;
    try {
      url = new URL(rawUrl, location.href);
    } catch {
      return realFetch(input, options);
    }

    const p = url.pathname;
    if (!p.startsWith('/api/')) return realFetch(input, options);

    const method = String(options.method || 'GET').toUpperCase();
    const d = data();

    if (p === '/api/health' && method === 'GET') {
      return jsonResp({ ok: true, status: 'static-github-pages' });
    }

    if (p === '/api/site' && method === 'GET') {
      const publicCopy = { ...d };
      delete publicCopy._acceptedByLevel;
      delete publicCopy._results;
      return jsonResp({ ok: true, ...publicCopy });
    }

    if (p === '/api/public/results' && method === 'GET') {
      return jsonResp({ ok: true, results: d._results || [] });
    }

    if (p === '/api/public/accepted' && method === 'GET') {
      const enabled = d.acceptance?.enabled !== false;
      if (!enabled) return jsonResp({ ok: true, enabled: false, level: null, names: [] });
      const levelId = url.searchParams.get('level_id');
      const level = (d.levels || []).find((l) => String(l.id) === String(levelId));
      if (!level) return jsonResp({ ok: true, enabled: true, level: null, names: [] });
      const names = (d._acceptedByLevel && d._acceptedByLevel[String(level.id)]) || [];
      return jsonResp({ ok: true, enabled: true, level: { id: level.id, name: level.name }, names });
    }

    if (p.startsWith('/api/public/sponsors/') && method === 'GET') {
      const id = decodeURIComponent(p.split('/').pop() || '');
      const sponsor = (d.sponsors || []).find((s) => String(s.id) === id);
      if (!sponsor) return jsonResp({ ok: false, error: 'الراعي غير موجود' }, 404);
      return jsonResp({ ok: true, sponsor });
    }

    if (p === '/api/complaints' && method === 'POST') {
      let body = {};
      try { body = JSON.parse(options.body || '{}'); } catch { /* ignore */ }
      const message = String(body.message || '').trim().slice(0, 800);
      if (!message) return jsonResp({ ok: false, error: 'يرجى كتابة تفاصيل الرسالة' }, 400);

      // Submit to Firebase Firestore if configured & rules allow public create
      const fb = window.QAN_FIREBASE;
      if (fb && fb.db) {
        try {
          const ref = await fb.db.collection('complaints').add({
            name: String(body.name || '').trim().slice(0, 80),
            type: String(body.type || 'استفسار عام').trim().slice(0, 40),
            subject: String(body.subject || '').trim().slice(0, 120),
            message,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          return jsonResp({ ok: true, id: ref.id });
        } catch {
          return jsonResp({
            ok: false,
            error: 'تعذّر الحفظ في السحابة حاليًا (تأكد من صلاحيات Firestore) — استخدم زر النسخ أو واتساب'
          }, 503);
        }
      }
      return jsonResp({ ok: false, error: 'خدمة الرسائل غير متاحة بدون خادم — تواصل عبر واتساب' }, 503);
    }

    return jsonResp({ ok: false, error: 'هذه الخاصية تتطلب خادمًا' }, 501);
  };
})();
