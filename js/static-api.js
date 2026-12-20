'use strict';
// جسر البيانات لنسخة GitHub Pages:
// يقرأ البيانات الحية من Firebase (التي تعدّلها من لوحة التحكم)،
// وإن لم تتوفر يستخدم النسخة الثابتة المضمّنة في gh-pages-data.js
(function initStaticApi() {
  const realFetch = window.fetch.bind(window);
  const snapshot = () => window.QAN_STATIC_DATA || {};
  let dataPromise = null;

  function jsonResp(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
  }

  async function loadLive() {
    const fb = window.QAN_FIREBASE;
    if (!fb || !fb.db) return null;
    const [cfgDoc, newsSnap, spSnap] = await Promise.all([
      fb.db.collection('config').doc('site').get(),
      fb.db.collection('news').get(),
      fb.db.collection('sponsors').get()
    ]);
    if (!cfgDoc.exists && newsSnap.empty && spSnap.empty) return null;
    return {
      cfg: cfgDoc.exists ? cfgDoc.data() : {},
      news: newsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      sponsors: spSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    };
  }

  function stepsFromStages(stages) {
    return String(stages || '').split('←').map((x) => x.trim()).filter(Boolean)
      .map((title) => ({ title, desc: 'مرحلة من مراحل مسابقة رتل وارتق' }));
  }

  function compose(snap, live) {
    const d = JSON.parse(JSON.stringify(snap || {}));
    d.archive = { ...(d.archive || {}), url: './old/' };
    if (!Array.isArray(d.steps)) d.steps = stepsFromStages(d.site && d.site.stages);
    if (!live) return d;

    const c = live.cfg || {};
    for (const key of ['site', 'contact', 'radio', 'exam', 'identity', 'appearance', 'acceptance', 'sponsorStrip', 'initiative', 'complaints']) {
      if (c[key] && typeof c[key] === 'object') d[key] = { ...(d[key] || {}), ...c[key] };
    }
    if (c.archive) d.archive = { ...d.archive, title: c.archive.title || d.archive.title, note: c.archive.note || d.archive.note, url: './old/' };
    if (Array.isArray(c.collection)) d.collection = c.collection.filter((x) => x && x.name);
    if (Array.isArray(c.custom_sections)) d.custom_sections = c.custom_sections.filter((x) => x && x.title);
    if (Array.isArray(c.steps)) d.steps = c.steps.filter((x) => x && x.title);
    if (Array.isArray(c.levels)) {
      d.levels = c.levels.filter((l) => l && l.name).map((l, i) => ({
        id: l.id, name: l.name, sort_order: i + 1,
        accepted: (l.names || []).filter(Boolean).length
      }));
      d._acceptedByLevel = {};
      c.levels.forEach((l) => {
        d._acceptedByLevel[String(l.id)] = (l.names || []).filter(Boolean).map((name, i) => ({ number: i + 1, name }));
      });
    }
    if (Array.isArray(c.results)) {
      d._results = c.results.filter((r) => r && r.full_name)
        .map((r) => ({ full_name: r.full_name, level_name: r.level_name || '', score: Number(r.score) || 0 }))
        .sort((a, b) => b.score - a.score);
    }
    if (c.stats) d.stats = { ...(d.stats || {}), total: Number(c.stats.total) || 0, winners: Number(c.stats.winners) || 0 };

    d.news = live.news.filter((n) => n.active !== false)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    d.sponsors = live.sponsors.filter((s) => s.active !== false)
      .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
      .map((s) => ({ images: [], social: {}, ...s }));
    return d;
  }

  function getData() {
    if (!dataPromise) {
      dataPromise = withTimeout(loadLive(), 8000)
        .catch(() => null)
        .then((live) => compose(snapshot(), live));
    }
    return dataPromise;
  }

  window.fetch = async function (input, options = {}) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
    let url;
    try { url = new URL(rawUrl, location.href); } catch { return realFetch(input, options); }
    const p = url.pathname;
    if (!p.startsWith('/api/')) return realFetch(input, options);

    const method = String(options.method || 'GET').toUpperCase();

    if (p === '/api/health') return jsonResp({ ok: true, status: 'github-pages' });

    if (p === '/api/complaints' && method === 'POST') {
      let body = {};
      try { body = JSON.parse(options.body || '{}'); } catch { /* ignore */ }
      const message = String(body.message || '').trim().slice(0, 800);
      if (!message) return jsonResp({ ok: false, error: 'يرجى كتابة تفاصيل الرسالة' }, 400);
      const fb = window.QAN_FIREBASE;
      if (!fb || !fb.db) return jsonResp({ ok: false, error: 'خدمة الرسائل غير متاحة حاليًا — تواصل عبر واتساب' }, 503);
      try {
        const ref = await fb.db.collection('complaints').add({
          name: String(body.name || '').trim().slice(0, 80),
          type: String(body.type || 'استفسار عام').trim().slice(0, 40),
          subject: String(body.subject || '').trim().slice(0, 120),
          message,
          created_at: new Date().toISOString()
        });
        return jsonResp({ ok: true, id: ref.id });
      } catch {
        return jsonResp({ ok: false, error: 'تعذّر إرسال الرسالة الآن — حاول لاحقًا أو تواصل عبر واتساب' }, 503);
      }
    }

    if (method !== 'GET') return jsonResp({ ok: false, error: 'غير متاح' }, 405);
    const d = await getData();

    if (p === '/api/site') {
      const publicCopy = { ...d };
      delete publicCopy._acceptedByLevel;
      delete publicCopy._results;
      return jsonResp({ ok: true, ...publicCopy });
    }
    if (p === '/api/public/results') return jsonResp({ ok: true, results: d._results || [] });
    if (p === '/api/public/accepted') {
      if (d.acceptance && d.acceptance.enabled === false) return jsonResp({ ok: true, enabled: false, level: null, names: [] });
      const levelId = url.searchParams.get('level_id');
      const level = (d.levels || []).find((l) => String(l.id) === String(levelId));
      if (!level) return jsonResp({ ok: true, enabled: true, level: null, names: [] });
      const names = (d._acceptedByLevel && d._acceptedByLevel[String(level.id)]) || [];
      return jsonResp({ ok: true, enabled: true, level: { id: level.id, name: level.name }, names });
    }
    if (p.startsWith('/api/public/sponsors/')) {
      const id = decodeURIComponent(p.split('/').pop() || '');
      const sponsor = (d.sponsors || []).find((s) => String(s.id) === id);
      if (!sponsor) return jsonResp({ ok: false, error: 'الراعي غير موجود' }, 404);
      return jsonResp({ ok: true, sponsor });
    }
    return jsonResp({ ok: false, error: 'غير متاح' }, 404);
  };
})();
