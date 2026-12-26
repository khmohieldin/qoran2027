'use strict';
// جسر Firebase الكامل للوحة التحكم الأصلية (يعمل على GitHub Pages بدون خادم Node.js)
(function initFirebaseAdminApi() {
  const realFetch = window.fetch.bind(window);
  const nowStr = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));
  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

  function jsonResp(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  let authReady = null;
  function waitAuth() {
    if (!authReady) {
      authReady = new Promise((resolve) => {
        if (typeof firebase === 'undefined' || !firebase.auth) return resolve(null);
        const unsub = firebase.auth().onAuthStateChanged((u) => { unsub(); resolve(u); });
      });
    }
    return authReady;
  }

  function currentUser() {
    if (typeof firebase === 'undefined' || !firebase.auth) return null;
    const u = firebase.auth().currentUser;
    if (!u) return null;
    return { id: 1, uid: u.uid, username: u.email || 'admin', full_name: u.displayName || u.email || 'المدير العام', role: 'super_admin', active: true };
  }

  function getDb() {
    return window.QAN_FIREBASE && window.QAN_FIREBASE.db;
  }

  async function saveImageIfDataUrl(val, prefix) {
    if (!val || typeof val !== 'string' || !val.startsWith('data:image/')) return val;
    const storage = window.QAN_FIREBASE && window.QAN_FIREBASE.storage;
    if (!storage) return val;
    try {
      const ref = storage.ref(`qan/${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`);
      await ref.putString(val, 'data_url');
      return await ref.getDownloadURL();
    } catch {
      return val; // fallback to compressed Data URL if Storage rules aren't enabled yet
    }
  }

  async function addLog(action, details) {
    const db = getDb(); if (!db) return;
    const u = currentUser();
    try {
      await db.collection('audit_logs').add({
        id: Date.now(),
        username: u ? u.username : 'system',
        action,
        details: typeof details === 'string' ? details : JSON.stringify(details || {}),
        created_at: nowStr()
      });
    } catch { /* ignore */ }
  }

  async function readConfigDoc() {
    const db = getDb();
    const base = clone(window.QAN_STATIC_DATA || {});
    delete base._acceptedByLevel;
    delete base._results;
    const snap = await db.collection('config').doc('site').get();
    const doc = snap.exists ? snap.data() : {};
    const merged = { ...base, ...doc };
    if (!Array.isArray(merged.levels) || !merged.levels.length) {
      merged.levels = (base.levels || []).map((l, i) => ({ id: Number(l.id) || (i + 1), name: l.name, sort_order: l.sort_order || (i + 1), active: true, names: [] }));
    }
    return merged;
  }

  async function readCollection(name) {
    const db = getDb();
    const snap = await db.collection(name).get();
    return snap.docs.map((d) => {
      const data = d.data() || {};
      const numericId = Number(data.id);
      return { ...data, _docId: d.id, id: Number.isFinite(numericId) && numericId > 0 ? numericId : d.id };
    });
  }

  // ---------- بنك المسابقة: صلاحيات على مستوى البريد الإلكتروني ----------
  async function financeMeta(db) {
    const snap = await db.collection('config').doc('finance').get();
    const d = snap.exists ? snap.data() : {};
    return {
      openingBalance: num(d.openingBalance),
      allowedEmails: Array.isArray(d.allowedEmails) ? d.allowedEmails.map((x) => String(x).toLowerCase()) : [],
      superAdminEmail: String(d.superAdminEmail || '').toLowerCase()
    };
  }
  async function financeAuth(db) {
    const u = currentUser();
    if (!u) return { ok: false, isSuper: false, meta: null, email: '' };
    let meta = await financeMeta(db);
    const email = String(u.username || '').toLowerCase();
    // أول دخول بعد النشر: إنشاء مستند الصلاحيات وتعيين المدير العام الحالي تلقائيًا
    if (!meta.superAdminEmail) {
      try {
        await db.collection('config').doc('finance').set({
          superAdminEmail: email,
          allowedEmails: meta.allowedEmails || [],
          openingBalance: meta.openingBalance || 0
        }, { merge: true });
        meta = await financeMeta(db);
      } catch { /* القواعد بتمنع الإنشاء لو فيه مدير عام متسجل أصلًا */ }
    }
    const isSuper = meta.superAdminEmail === email;
    const canView = isSuper || meta.allowedEmails.includes(email);
    return { ok: canView, isSuper, meta, email };
  }

  // ملف صلاحيات المدير من مجموعة admins (المدير العام الحالي بدون ملف = صلاحيات كاملة)
  async function profileFor(u) {
    if (!u) return null;
    const db = getDb();
    let prof = null;
    try {
      const snap = await db.collection('admins').doc(u.uid).get();
      if (snap.exists) prof = snap.data();
    } catch { /* ignore */ }
    const email = String(u.username || '').toLowerCase();
    if (prof) {
      return {
        id: 1, uid: u.uid, username: prof.email || email,
        full_name: prof.full_name || u.full_name,
        role: prof.role || 'super_admin',
        panels: Array.isArray(prof.panels) ? prof.panels : null,
        active: prof.active !== false,
        created_at: prof.created_at || ''
      };
    }
    let meta = null;
    try { meta = await financeMeta(db); } catch { /* ignore */ }
    if (!meta || !meta.superAdminEmail || meta.superAdminEmail === email) {
      return { ...u, panels: null };
    }
    return { id: 1, uid: u.uid, username: email, full_name: u.full_name, role: 'viewer', panels: ['overview'], active: true };
  }

  // مزامنة البيانات العامة فقط (المستويات + أسماء المقبولين + النتائج المنشورة + الإحصائيات) للموقع العام
  async function syncPublicSummary(cfgOverride) {
    const db = getDb();
    const cfg = cfgOverride || await readConfigDoc();
    const participants = await readCollection('participants');
    const levelMap = new Map((cfg.levels || []).map((l) => [String(l.id), l.name]));

    const syncedLevels = (cfg.levels || []).map((l) => {
      const acceptedNames = participants
        .filter((p) => String(p.level_id) === String(l.id) && p.accepted && p.list_visible)
        .sort((a, b) => (num(a.list_order) - num(b.list_order)) || String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ar'))
        .map((p) => p.full_name);
      return { ...l, names: acceptedNames, accepted: acceptedNames.length };
    });

    const publishedResults = participants
      .filter((p) => p.result && p.result.published)
      .map((p) => ({
        id: p.id,
        full_name: p.full_name,
        level_name: levelMap.get(String(p.level_id)) || '',
        score: p.result.score == null ? 0 : Number(p.result.score),
        winner: !!p.result.winner
      }))
      .sort((a, b) => b.score - a.score);

    const winners = participants.filter((p) => p.result && p.result.winner).length;
    const updated = {
      ...cfg,
      levels: syncedLevels,
      results: publishedResults,
      stats: { total: participants.length, winners }
    };
    await db.collection('config').doc('site').set(updated, { merge: true });
    return updated;
  }

  function parseBody(options) {
    if (!options || !options.body) return {};
    try { return JSON.parse(options.body); } catch { return {}; }
  }

  window.fetch = async function (input, options = {}) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
    let url;
    try { url = new URL(rawUrl, location.href); } catch { return realFetch(input, options); }
    const p = url.pathname;
    if (!p.startsWith('/api/admin')) return realFetch(input, options);

    const method = String(options.method || 'GET').toUpperCase();
    const db = getDb();
    if (!db || typeof firebase === 'undefined' || !firebase.auth) {
      return jsonResp({ ok: false, error: 'تعذّر الاتصال بـ Firebase' }, 503);
    }

    // ---------- المصادقة ----------
    if (p === '/api/admin/login' && method === 'POST') {
      const body = parseBody(options);
      try {
        await firebase.auth().signInWithEmailAndPassword(String(body.username || '').trim(), String(body.password || ''));
        const profiled = await profileFor(currentUser());
        if (profiled && profiled.active === false) {
          await firebase.auth().signOut();
          return jsonResp({ ok: false, error: 'الحساب موقوف من الإدارة — تواصل مع المدير العام' }, 403);
        }
        await addLog('login', 'دخول إلى لوحة التحكم');
        return jsonResp({ ok: true, user: profiled || currentUser() });
      } catch (err) {
        const msg = err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found'
          ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
          : (err.code === 'auth/invalid-email' ? 'يرجى إدخال بريد إلكتروني صحيح' : (err.message || 'تعذّر الدخول'));
        return jsonResp({ ok: false, error: msg }, 401);
      }
    }

    if (p === '/api/admin/logout' && method === 'POST') {
      await addLog('logout', 'خروج من لوحة التحكم');
      await firebase.auth().signOut();
      return jsonResp({ ok: true });
    }

    await waitAuth();
    const user = currentUser();

    const profiledUser = await profileFor(user);
    if (p === '/api/admin/me' && method === 'GET') {
      if (profiledUser && profiledUser.active === false) return jsonResp({ ok: false, error: 'الحساب موقوف من الإدارة' }, 403);
      return jsonResp({ ok: true, user: profiledUser || user });
    }

    if (!user) return jsonResp({ ok: false, error: 'انتهت الجلسة، سجّل الدخول مجددًا' }, 401);
    if (profiledUser && profiledUser.active === false) return jsonResp({ ok: false, error: 'الحساب موقوف من الإدارة' }, 403);

    try {
      // ---------- نظرة عامة ----------
      if (p === '/api/admin/overview' && method === 'GET') {
        const [cfg, participants, logs] = await Promise.all([
          readConfigDoc(),
          readCollection('participants'),
          readCollection('audit_logs').catch(() => [])
        ]);
        const levelCounts = (cfg.levels || []).map((l) => ({
          id: l.id,
          name: l.name,
          n: participants.filter((x) => String(x.level_id) === String(l.id)).length
        }));
        const statusMap = {};
        participants.forEach((x) => { const s = x.status || 'جديد'; statusMap[s] = (statusMap[s] || 0) + 1; });
        const statuses = Object.entries(statusMap).map(([status, n]) => ({ status, n }));
        const recent = logs.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 12);
        return jsonResp({
          ok: true,
          overview: {
            total: participants.length,
            new: participants.filter((x) => (x.status || 'جديد') === 'جديد').length,
            confirmed: participants.filter((x) => x.status === 'تم تأكيد التسجيل').length,
            qualified: participants.filter((x) => x.status === 'مؤهل للاختبار' || x.status === 'متأهل للمرحلة التالية').length,
            winners: participants.filter((x) => x.result && x.result.winner).length,
            levels: levelCounts,
            statuses,
            recent
          }
        });
      }

      // ---------- المستويات ----------
      if (p === '/api/admin/levels' && method === 'GET') {
        const cfg = await readConfigDoc();
        const levels = (cfg.levels || []).slice().sort((a, b) => num(a.sort_order) - num(b.sort_order));
        return jsonResp({ ok: true, levels });
      }
      if (p === '/api/admin/levels' && method === 'POST') {
        const body = parseBody(options);
        const cfg = await readConfigDoc();
        const nextId = Math.max(0, ...(cfg.levels || []).map((l) => num(l.id))) + 1;
        cfg.levels.push({ id: nextId, name: String(body.name || '').trim(), sort_order: num(body.sort_order), active: body.active !== false, names: [] });
        await syncPublicSummary(cfg);
        await addLog('level_create', body.name);
        return jsonResp({ ok: true, id: nextId });
      }
      let m;
      if ((m = p.match(/^\/api\/admin\/levels\/(\d+)$/))) {
        const id = Number(m[1]);
        const cfg = await readConfigDoc();
        if (method === 'PUT') {
          const body = parseBody(options);
          cfg.levels = (cfg.levels || []).map((l) => Number(l.id) === id ? { ...l, name: String(body.name || l.name).trim(), sort_order: num(body.sort_order, l.sort_order), active: body.active !== false } : l);
          await syncPublicSummary(cfg);
          await addLog('level_update', body.name);
          return jsonResp({ ok: true });
        }
        if (method === 'DELETE') {
          cfg.levels = (cfg.levels || []).filter((l) => Number(l.id) !== id);
          await syncPublicSummary(cfg);
          await addLog('level_delete', String(id));
          return jsonResp({ ok: true });
        }
      }

      // ---------- المتسابقون ----------
      if (p === '/api/admin/participants/export' && method === 'GET') {
        const [cfg, rows] = await Promise.all([readConfigDoc(), readCollection('participants')]);
        const levelMap = new Map((cfg.levels || []).map((l) => [String(l.id), l.name]));
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const lid = url.searchParams.get('level_id') || '';
        const st = url.searchParams.get('status') || '';
        const filtered = rows.filter((r) => (!q || String(r.full_name || '').toLowerCase().includes(q) || String(r.phone || '').includes(q)) && (!lid || String(r.level_id) === lid) && (!st || r.status === st));
        const head = ['الاسم', 'تاريخ الميلاد', 'العنوان', 'الهاتف', 'واتساب', 'ولي الأمر', 'المستوى', 'الشيخ', 'هاتف الشيخ', 'الحالة', 'تاريخ التسجيل'];
        const csvEsc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const lines = [head.map(csvEsc).join(',')];
        for (const r of filtered) {
          lines.push([r.full_name, r.birth_date, r.address, r.phone, r.whatsapp, r.guardian_phone, levelMap.get(String(r.level_id)) || '', r.teacher_name, r.teacher_phone, r.status, r.created_at].map(csvEsc).join(','));
        }
        return new Response('\uFEFF' + lines.join('\r\n'), {
          status: 200,
          headers: { 'Content-Type': 'text/csv; charset=utf-8' }
        });
      }

      if (p === '/api/admin/participants' && method === 'GET') {
        const [cfg, all] = await Promise.all([readConfigDoc(), readCollection('participants')]);
        const levelMap = new Map((cfg.levels || []).map((l) => [String(l.id), l.name]));
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const lid = url.searchParams.get('level_id') || '';
        const st = url.searchParams.get('status') || '';
        const sort = url.searchParams.get('sort') || 'name';
        const page = Math.max(1, num(url.searchParams.get('page'), 1));
        const perPage = Math.max(1, num(url.searchParams.get('perPage'), 20));

        let rows = all.map((r) => ({ ...r, level_name: levelMap.get(String(r.level_id)) || '' }))
          .filter((r) => (!q || String(r.full_name || '').toLowerCase().includes(q) || String(r.phone || '').includes(q))
            && (!lid || String(r.level_id) === lid)
            && (!st || r.status === st));

        if (sort === 'created') rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        else rows.sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ar'));

        const total = rows.length;
        const pages = Math.max(1, Math.ceil(total / perPage));
        const slice = rows.slice((page - 1) * perPage, page * perPage);
        return jsonResp({ ok: true, participants: slice, total, pages, page });
      }

      if (p === '/api/admin/participants' && method === 'POST') {
        const body = parseBody(options);
        const id = Date.now();
        const photo = body.photo ? await saveImageIfDataUrl(body.photo, 'participant') : null;
        const doc = {
          id,
          full_name: String(body.full_name || '').trim(),
          birth_date: body.birth_date || '',
          address: body.address || '',
          phone: body.phone || '',
          whatsapp: body.whatsapp || '',
          guardian_phone: body.guardian_phone || '',
          level_id: body.level_id ? Number(body.level_id) : null,
          teacher_name: body.teacher_name || '',
          teacher_phone: body.teacher_phone || '',
          photo,
          status: body.status || 'جديد',
          notes: body.notes || '',
          accepted: !!body.accepted,
          list_visible: !!body.list_visible,
          list_order: num(body.list_order, 0),
          created_at: nowStr(),
          updated_at: nowStr()
        };
        await db.collection('participants').doc(String(id)).set(doc);
        await syncPublicSummary();
        await addLog('participant_create', doc.full_name);
        return jsonResp({ ok: true, id });
      }

      if ((m = p.match(/^\/api\/admin\/participants\/(\d+)\/status$/)) && method === 'PATCH') {
        const id = m[1];
        const body = parseBody(options);
        await db.collection('participants').doc(id).update({ status: body.status || 'جديد', updated_at: nowStr() });
        await addLog('participant_status', `${id} -> ${body.status}`);
        return jsonResp({ ok: true });
      }

      if ((m = p.match(/^\/api\/admin\/participants\/(\d+)\/acceptance$/)) && method === 'PATCH') {
        const id = m[1];
        const body = parseBody(options);
        await db.collection('participants').doc(id).update({
          accepted: !!body.accepted,
          list_visible: !!body.list_visible,
          list_order: num(body.list_order, 0),
          updated_at: nowStr()
        });
        await syncPublicSummary();
        return jsonResp({ ok: true });
      }

      if ((m = p.match(/^\/api\/admin\/participants\/(\d+)$/))) {
        const id = m[1];
        const ref = db.collection('participants').doc(id);
        if (method === 'GET') {
          const [cfg, snap] = await Promise.all([readConfigDoc(), ref.get()]);
          if (!snap.exists) return jsonResp({ ok: false, error: 'المتسابق غير موجود' }, 404);
          const data = snap.data();
          const lvl = (cfg.levels || []).find((l) => String(l.id) === String(data.level_id));
          return jsonResp({ ok: true, participant: { ...data, level_name: lvl ? lvl.name : '' } });
        }
        if (method === 'PUT') {
          const body = parseBody(options);
          const patch = {
            full_name: String(body.full_name || '').trim(),
            birth_date: body.birth_date || '',
            address: body.address || '',
            phone: body.phone || '',
            whatsapp: body.whatsapp || '',
            guardian_phone: body.guardian_phone || '',
            level_id: body.level_id ? Number(body.level_id) : null,
            teacher_name: body.teacher_name || '',
            teacher_phone: body.teacher_phone || '',
            status: body.status || 'جديد',
            notes: body.notes || '',
            accepted: !!body.accepted,
            list_visible: !!body.list_visible,
            list_order: num(body.list_order, 0),
            updated_at: nowStr()
          };
          if (body.photo !== undefined) patch.photo = body.photo ? await saveImageIfDataUrl(body.photo, 'participant') : null;
          await ref.update(patch);
          await syncPublicSummary();
          await addLog('participant_update', patch.full_name);
          return jsonResp({ ok: true });
        }
        if (method === 'DELETE') {
          await ref.delete();
          await syncPublicSummary();
          await addLog('participant_delete', id);
          return jsonResp({ ok: true });
        }
      }

      // ---------- النتائج ----------
      if (p === '/api/admin/results' && method === 'GET') {
        const [cfg, all] = await Promise.all([readConfigDoc(), readCollection('participants')]);
        const levelMap = new Map((cfg.levels || []).map((l) => [String(l.id), l.name]));
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const lid = url.searchParams.get('level_id') || '';
        const rows = all
          .filter((r) => (!q || String(r.full_name || '').toLowerCase().includes(q)) && (!lid || String(r.level_id) === lid))
          .map((r) => {
            const res = r.result || {};
            return {
              id: r.id,
              full_name: r.full_name,
              level_id: r.level_id,
              level_name: levelMap.get(String(r.level_id)) || '',
              score: res.score ?? null,
              exam_date: res.exam_date || '',
              qualified: !!res.qualified,
              winner: !!res.winner,
              published: !!res.published,
              notes: res.notes || ''
            };
          });
        return jsonResp({ ok: true, results: rows });
      }
      if (p === '/api/admin/results/publish' && method === 'POST') {
        const body = parseBody(options);
        const all = await readCollection('participants');
        const lid = body.level_id ? String(body.level_id) : '';
        const batch = db.batch();
        all.filter((r) => (!lid || String(r.level_id) === lid) && r.result && r.result.score != null).forEach((r) => {
          batch.update(db.collection('participants').doc(String(r._docId)), {
            result: { ...r.result, published: !!body.published },
            updated_at: nowStr()
          });
        });
        await batch.commit();
        await syncPublicSummary();
        await addLog('results_publish', body.published ? 'نشر النتائج' : 'إخفاء النتائج');
        return jsonResp({ ok: true });
      }
      if ((m = p.match(/^\/api\/admin\/results\/(\d+)$/)) && method === 'PUT') {
        const id = m[1];
        const body = parseBody(options);
        await db.collection('participants').doc(id).update({
          result: {
            score: body.score === '' || body.score == null ? null : Number(body.score),
            exam_date: body.exam_date || '',
            qualified: !!body.qualified,
            winner: !!body.winner,
            published: !!body.published,
            notes: body.notes || ''
          },
          updated_at: nowStr()
        });
        await syncPublicSummary();
        await addLog('result_save', id);
        return jsonResp({ ok: true });
      }

      // ---------- الأخبار ----------
      if (p === '/api/admin/news' && method === 'GET') {
        const news = (await readCollection('news')).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        return jsonResp({ ok: true, news });
      }
      if (p === '/api/admin/news' && method === 'POST') {
        const body = parseBody(options);
        const id = Date.now();
        const image = body.image ? await saveImageIfDataUrl(body.image, 'news') : '';
        await db.collection('news').doc(String(id)).set({
          id, title: body.title, body: body.body, type: body.type || 'خبر',
          active: body.active !== false, start_at: body.start_at || '', end_at: body.end_at || '',
          image, created_at: nowStr()
        });
        await addLog('news_create', body.title);
        return jsonResp({ ok: true, id });
      }
      if ((m = p.match(/^\/api\/admin\/news\/([^/]+)$/))) {
        const id = m[1];
        if (method === 'PUT') {
          const body = parseBody(options);
          const patch = { title: body.title, body: body.body, type: body.type || 'خبر', active: body.active !== false, start_at: body.start_at || '', end_at: body.end_at || '' };
          if (body.image) patch.image = await saveImageIfDataUrl(body.image, 'news');
          await db.collection('news').doc(id).update(patch);
          await addLog('news_update', body.title);
          return jsonResp({ ok: true });
        }
        if (method === 'DELETE') {
          await db.collection('news').doc(id).delete();
          await addLog('news_delete', id);
          return jsonResp({ ok: true });
        }
      }

      // ---------- الرعاة ----------
      if (p === '/api/admin/sponsors' && method === 'GET') {
        const sponsors = (await readCollection('sponsors')).sort((a, b) => num(a.sort_order) - num(b.sort_order));
        return jsonResp({ ok: true, sponsors });
      }
      if (p === '/api/admin/sponsors' && method === 'POST') {
        const body = parseBody(options);
        const id = Date.now();
        const logo = body.logo ? await saveImageIfDataUrl(body.logo, 'sponsor_logo') : '';
        const images = [];
        for (const img of (body.images || [])) images.push(await saveImageIfDataUrl(img, 'sponsor_img'));
        await db.collection('sponsors').doc(String(id)).set({
          id, name: body.name, description: body.description || '', services: body.services || '',
          phone: body.phone || '', whatsapp: body.whatsapp || '', url: body.url || '',
          address: body.address || '', map_url: body.map_url || '', sort_order: num(body.sort_order),
          active: body.active !== false, social: body.social || {}, logo, images, created_at: nowStr()
        });
        await addLog('sponsor_create', body.name);
        return jsonResp({ ok: true, id });
      }
      if ((m = p.match(/^\/api\/admin\/sponsors\/([^/]+)$/))) {
        const id = m[1];
        if (method === 'PUT') {
          const body = parseBody(options);
          const images = [];
          for (const img of (body.images || [])) images.push(await saveImageIfDataUrl(img, 'sponsor_img'));
          const patch = {
            name: body.name, description: body.description || '', services: body.services || '',
            phone: body.phone || '', whatsapp: body.whatsapp || '', url: body.url || '',
            address: body.address || '', map_url: body.map_url || '', sort_order: num(body.sort_order),
            active: body.active !== false, social: body.social || {}, images
          };
          if (body.logo) patch.logo = await saveImageIfDataUrl(body.logo, 'sponsor_logo');
          await db.collection('sponsors').doc(id).update(patch);
          await addLog('sponsor_update', body.name);
          return jsonResp({ ok: true });
        }
        if (method === 'DELETE') {
          await db.collection('sponsors').doc(id).delete();
          await addLog('sponsor_delete', id);
          return jsonResp({ ok: true });
        }
      }

      // ---------- الإعدادات ----------
      if (p === '/api/admin/settings' && method === 'GET') {
        const cfg = await readConfigDoc();
        return jsonResp({ ok: true, settings: cfg });
      }
      if (p === '/api/admin/settings' && method === 'PUT') {
        const body = parseBody(options);
        const cfg = await readConfigDoc();
        const merged = { ...cfg };
        for (const [k, v] of Object.entries(body)) {
          if (k === 'logo') continue;
          merged[k] = v;
        }
        if (body.logo) {
          const savedLogo = await saveImageIfDataUrl(body.logo, 'site_logo');
          merged.identity = { ...(merged.identity || {}), logo: savedLogo };
        }
        if (body.competition && Array.isArray(body.competition.steps)) {
          merged.steps = body.competition.steps.map((s) => {
            if (typeof s === 'string') {
              const parts = s.split(':');
              return { title: (parts[0] || '').trim(), desc: parts.slice(1).join(':').trim() };
            }
            return s;
          });
        }
        await db.collection('config').doc('site').set(merged, { merge: true });
        await addLog('settings_update', Object.keys(body).join(', '));
        return jsonResp({ ok: true });
      }

      // ---------- الشكاوى والرسائل ----------
      if (p === '/api/admin/complaints' && method === 'GET') {
        const rows = (await readCollection('complaints')).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        return jsonResp({ ok: true, complaints: rows });
      }
      if ((m = p.match(/^\/api\/admin\/complaints\/([^/]+)$/)) && method === 'DELETE') {
        await db.collection('complaints').doc(decodeURIComponent(m[1])).delete();
        return jsonResp({ ok: true, deleted: true });
      }

      // ---------- بنك المسابقة ----------
      if (p.startsWith('/api/admin/finance')) {
        const db = getDb();
        const auth = await financeAuth(db);
        if (p === '/api/admin/finance/meta' && method === 'GET') {
          if (!auth.ok) return jsonResp({ ok: false, error: 'غير مصرح لك بالاطلاع على بنك المسابقة' }, 403);
          return jsonResp({ ok: true, canView: true, isSuper: auth.isSuper, openingBalance: auth.meta.openingBalance, allowedEmails: auth.meta.allowedEmails, superAdminEmail: auth.meta.superAdminEmail, myEmail: auth.email });
        }
        if (p === '/api/admin/finance/access' && method === 'PUT') {
          if (!auth.isSuper) return jsonResp({ ok: false, error: 'إدارة المسموح لهم للمدير العام فقط' }, 403);
          const body = parseBody(options);
          const allowed = [...new Set((body.allowedEmails || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
          await db.collection('config').doc('finance').set({
            superAdminEmail: auth.meta.superAdminEmail || auth.email,
            allowedEmails: allowed,
            openingBalance: num(body.openingBalance, auth.meta.openingBalance)
          }, { merge: true });
          await addLog('finance_access_update', allowed.join(', '));
          return jsonResp({ ok: true });
        }
        if (!auth.ok) return jsonResp({ ok: false, error: 'غير مصرح لك بالاطلاع على بنك المسابقة' }, 403);
        if (p === '/api/admin/finance' && method === 'GET') {
          const entries = (await readCollection('finance_entries')).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id) - Number(a.id));
          return jsonResp({ ok: true, entries, openingBalance: auth.meta.openingBalance });
        }
        if (p === '/api/admin/finance' && method === 'POST') {
          const body = parseBody(options);
          const amount = num(body.amount);
          if (!['in', 'out'].includes(body.type) || !(amount > 0) || !String(body.title || '').trim()) {
            return jsonResp({ ok: false, error: 'النوع والمبلغ والوصف مطلوبة وبشكل صحيح' }, 400);
          }
          const id = Date.now();
          await db.collection('finance_entries').doc(String(id)).set({
            id, type: body.type, amount, title: String(body.title).trim(),
            reason: String(body.reason || '').trim(), notes: String(body.notes || '').trim(),
            date: String(body.date || new Date().toISOString().slice(0, 10)),
            created_by: auth.email, created_at: nowStr()
          });
          await addLog('finance_create', `${body.type === 'in' ? 'وارد' : 'صادر'} ${amount}: ${body.title}`);
          return jsonResp({ ok: true, id });
        }
        const fm = p.match(/^\/api\/admin\/finance\/([^/]+)$/);
        if (fm) {
          const fid = decodeURIComponent(fm[1]);
          const ref = db.collection('finance_entries').doc(fid);
          if (method === 'PUT') {
            const cur = await ref.get();
            if (!cur.exists) return jsonResp({ ok: false, error: 'العملية غير موجودة' }, 404);
            const body = parseBody(options);
            const amount = num(body.amount);
            if (!['in', 'out'].includes(body.type) || !(amount > 0)) return jsonResp({ ok: false, error: 'بيانات العملية غير صحيحة' }, 400);
            await ref.update({
              type: body.type, amount, title: String(body.title || cur.data().title || '').trim(),
              reason: String(body.reason || ''), notes: String(body.notes || ''), date: String(body.date || cur.data().date || '')
            });
            await addLog('finance_update', String(body.title || fid));
            return jsonResp({ ok: true });
          }
          if (method === 'DELETE') {
            if (!auth.isSuper) return jsonResp({ ok: false, error: 'الحذف للمدير العام فقط' }, 403);
            await ref.delete();
            await addLog('finance_delete', fid);
            return jsonResp({ ok: true });
          }
        }
      }

      // ---------- المستخدمون والصلاحيات ----------
      const PANEL_KEYS = ['overview', 'participants', 'accepted', 'levels', 'results', 'news', 'sponsors', 'finance', 'settings', 'users', 'logs', 'backup'];
      const cleanPanels = (arr) => [...new Set((Array.isArray(arr) ? arr : []).filter((k) => PANEL_KEYS.includes(k)))];
      if (p === '/api/admin/users' && method === 'GET') {
        const docs = await readCollection('admins').catch(() => []);
        let users = docs.map((x) => ({
          id: x._docId || x.id, uid: x._docId || x.id, username: x.email || '', email: x.email || '',
          full_name: x.full_name || '', role: x.role || 'custom',
          panels: Array.isArray(x.panels) ? x.panels : null, active: x.active !== false, created_at: x.created_at || ''
        }));
        if (!users.some((x) => String(x.uid) === String(user.uid))) {
          const meP = profiledUser || user;
          users.unshift({
            id: user.uid, uid: user.uid, username: meP.username || user.username, email: meP.username || user.username,
            full_name: meP.full_name || user.full_name, role: meP.role || 'super_admin',
            panels: meP.panels || null, active: meP.active !== false, created_at: meP.created_at || ''
          });
        }
        return jsonResp({
          ok: true, users,
          roles: { super_admin: 'المدير العام', competition_manager: 'مدير المسابقة', registration_officer: 'مسؤول التسجيل', results_officer: 'مسؤول النتائج', custom: 'صلاحيات مخصصة', viewer: 'مشاهد فقط' }
        });
      }
      if (p === '/api/admin/users' && method === 'POST') {
        const body = parseBody(options);
        const uid = String(body.uid || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        if (!uid || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return jsonResp({ ok: false, error: 'بيانات المدير غير صحيحة' }, 400);
        await db.collection('admins').doc(uid).set({
          uid, email, full_name: String(body.full_name || '').trim(),
          role: String(body.role || 'custom'), panels: cleanPanels(body.panels),
          active: body.active !== false, created_at: nowStr()
        });
        await addLog('user_create', email);
        return jsonResp({ ok: true, id: uid });
      }
      const um = p.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (um && method === 'PUT') {
        const uid = decodeURIComponent(um[1]);
        const ref = db.collection('admins').doc(uid);
        const cur = await ref.get();
        const body = parseBody(options);
        if (!cur.exists) {
          // أول حفظ لملف المدير الحالي (حساب الكونسول الأصلي) — إنشاء الملف تلقائيًا
          await ref.set({
            uid, email: String(body.email || (profiledUser && profiledUser.username) || user.username || '').toLowerCase(),
            full_name: String(body.full_name || (profiledUser && profiledUser.full_name) || user.full_name || '').trim(),
            role: String(body.role || 'super_admin'), panels: cleanPanels(body.panels),
            active: body.active !== false, created_at: nowStr()
          });
        } else {
          await ref.update({
            full_name: String(body.full_name ?? cur.data().full_name ?? '').trim(),
            role: String(body.role || cur.data().role || 'custom'),
            panels: cleanPanels(body.panels ?? cur.data().panels),
            active: body.active !== false
          });
        }
        await addLog('user_update', uid);
        return jsonResp({ ok: true });
      }
      if (um && method === 'DELETE') {
        const uid = decodeURIComponent(um[1]);
        if (String(uid) === String(user.uid)) return jsonResp({ ok: false, error: 'لا يمكنك حذف حسابك الحالي' }, 400);
        await db.collection('admins').doc(uid).delete();
        await addLog('user_delete', uid);
        return jsonResp({ ok: true, note: 'تم حذف ملف الصلاحيات — احذف حساب الدخول نفسه من Firebase Authentication' });
      }

      // ---------- السجل والنسخ الاحتياطي ----------
      if (p === '/api/admin/logs' && method === 'GET') {
        const logs = (await readCollection('audit_logs')).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 100);
        return jsonResp({ ok: true, logs });
      }
      if (p === '/api/admin/backup' && method === 'GET') {
        const [config, participants, news, sponsors, complaints] = await Promise.all([
          readConfigDoc(), readCollection('participants'), readCollection('news'), readCollection('sponsors'), readCollection('complaints')
        ]);
        const dump = { exported_at: nowStr(), config, participants, news, sponsors, complaints };
        return new Response(JSON.stringify(dump, null, 2), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
      }
      if (p === '/api/admin/restore' && method === 'POST') {
        const { dump } = parseBody(options);
        if (!dump || typeof dump !== 'object') return jsonResp({ ok: false, error: 'ملف نسخة غير صالح' }, 400);
        if (dump.config) await db.collection('config').doc('site').set(dump.config);
        for (const col of ['participants', 'news', 'sponsors', 'complaints']) {
          if (!Array.isArray(dump[col])) continue;
          for (const item of dump[col]) {
            const docId = String(item._docId || item.id || Date.now());
            const clean = { ...item }; delete clean._docId;
            await db.collection(col).doc(docId).set(clean);
          }
        }
        await syncPublicSummary();
        return jsonResp({ ok: true });
      }

      return jsonResp({ ok: false, error: 'مسار غير معروف' }, 404);
    } catch (err) {
      return jsonResp({ ok: false, error: err && err.message ? err.message : 'حدث خطأ في الاتصال بـ Firebase' }, 500);
    }
  };
})();
