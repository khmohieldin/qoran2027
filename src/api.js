'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { db, DATA_DIR, getSetting, setSetting, hashPassword, log } = require('./db');
const { can, login, logout } = require('./auth');
const { ok, fail, readJson, text, bool, saveImage, deleteImage, csvResponse } = require('./http');

const STATUSES = ['جديد', 'تم تأكيد التسجيل', 'مؤهل للاختبار', 'تم الاختبار', 'متأهل للمرحلة التالية', 'فائز', 'غير مستكمل'];

function guard(user, perm, res) {
  if (!can(user, perm)) { fail(res, 403, 'لا تملك صلاحية للقيام بهذا الإجراء'); return false; }
  return true;
}

function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function participantInput(body, partial = false) {
  const out = {};
  const fields = ['full_name', 'birth_date', 'address', 'phone', 'whatsapp', 'guardian_phone', 'teacher_name', 'teacher_phone', 'notes'];
  for (const f of fields) {
    if (!partial || Object.prototype.hasOwnProperty.call(body, f)) out[f] = text(body[f], f === 'address' || f === 'notes' ? 500 : 200);
  }
  if (!partial || 'level_id' in body) out.level_id = num(body.level_id, null);
  if (!partial || 'status' in body) out.status = STATUSES.includes(body.status) ? body.status : 'جديد';
  if (!partial || 'photo' in body) out.photo = body.photo || null;
  if (!partial || 'accepted' in body) out.accepted = bool(body.accepted) ? 1 : 0;
  if (!partial || 'list_visible' in body) out.list_visible = bool(body.list_visible) ? 1 : 0;
  if (!partial || 'list_order' in body) out.list_order = num(body.list_order, 0) || 0;
  return out;
}

function validateParticipant(input, partial, res) {
  if (!partial && !input.full_name) { fail(res, 400, 'الاسم الرباعي مطلوب'); return false; }
  if ('level_id' in input && input.level_id !== null) {
    const level = db.prepare('SELECT id FROM levels WHERE id = ? AND active = 1').get(input.level_id);
    if (!level) { fail(res, 400, 'المستوى المختار غير صالح'); return false; }
  }
  return true;
}

function upsertTeacher(name, phone) {
  if (!name) return;
  db.prepare('INSERT OR IGNORE INTO teachers(name, phone) VALUES(?,?)').run(name, phone || '');
}

function buildParticipantQuery(params) {
  const where = [];
  const args = [];
  if (params.q) {
    where.push('(p.full_name LIKE ? OR p.phone LIKE ? OR p.whatsapp LIKE ?)');
    const q = `%${String(params.q).slice(0, 80)}%`;
    args.push(q, q, q);
  }
  if (params.level_id) { where.push('p.level_id = ?'); args.push(num(params.level_id)); }
  if (params.status) { where.push('p.status = ?'); args.push(String(params.status).slice(0, 60)); }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const sort = params.sort === 'created' ? 'p.created_at DESC' : 'p.full_name COLLATE NOCASE ASC';
  return { clause, args, sort };
}

function publicSite() {
  const site = getSetting('site', {});
  const contact = getSetting('contact', {});
  const radio = getSetting('radio', {});
  const exam = getSetting('exam', {});
  const identity = getSetting('identity', {});
  const registration = getSetting('registration', {});
  const appearance = getSetting('appearance', {});
  const collection = getSetting('collection', []);
  const sponsorStrip = getSetting('sponsorStrip', {});
  const acceptance = getSetting('acceptance', {});
  const initiative = getSetting('initiative', {});
  const complaints = getSetting('complaints', {});
  const archive = getSetting('archive', {});
  const levels = db.prepare('SELECT id, name, sort_order FROM levels WHERE active = 1 ORDER BY sort_order, id').all();
  const sponsors = db.prepare('SELECT * FROM sponsors WHERE active = 1 ORDER BY sort_order, id').all().map(parseSponsor);
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const news = db.prepare(`SELECT id, title, body, type, image, created_at FROM news
    WHERE active = 1 AND (start_at IS NULL OR start_at <= ?) AND (end_at IS NULL OR end_at >= ?)
    ORDER BY created_at DESC LIMIT 30`).all(now, now);
  const totals = db.prepare('SELECT COUNT(*) AS total FROM participants').get();
  const perLevel = db.prepare(`SELECT l.name, COUNT(p.id) AS n FROM levels l
    LEFT JOIN participants p ON p.level_id = l.id GROUP BY l.id ORDER BY l.sort_order`).all();
  const winners = db.prepare('SELECT COUNT(*) AS n FROM results WHERE winner = 1 AND published = 1').get();
  const acceptedPerLevel = db.prepare(`SELECT level_id, COUNT(*) n FROM participants
    WHERE accepted = 1 AND list_visible = 1 GROUP BY level_id`).all();
  return {
    site, contact, radio, exam, identity,
    registration: { open: bool(registration.open), message: registration.message || '', deadline: registration.deadline || '' },
    appearance: { showStats: bool(appearance.showStats !== false), theme: appearance.theme || 'auto' },
    custom_sections: getSetting('custom_sections') || [],
    collection: (Array.isArray(collection) ? collection : []).filter((c) => c && c.active !== false)
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)),
    sponsorStrip: { enabled: bool(sponsorStrip.enabled !== false), paused: bool(sponsorStrip.paused), speed: num(sponsorStrip.speed, 38) || 38 },
    acceptance: { enabled: bool(acceptance.enabled !== false), title: acceptance.title || 'المقبولون في المسابقة' },
    initiative: { name: initiative.name || 'مبادرة شباب شبراسندي الحديثة', facebook: initiative.facebook || '' },
    complaints: { enabled: bool(complaints.enabled !== false), title: complaints.title || 'الشكاوى والاستفسارات العام',
      text: complaints.text || '', whatsapp: complaints.whatsapp || '', phone: complaints.phone || '', email: complaints.email || '' },
    archive: { enabled: bool(archive.enabled !== false), title: archive.title || 'الموسم الأول',
      note: archive.note || '', url: archive.url || '/old/' },
    levels: levels.map((l) => ({ ...l, accepted: Number((acceptedPerLevel.find((a) => a.level_id === l.id) || {}).n || 0) })),
    sponsors, news,
    stats: {
      total: Number(totals.total),
      winners: Number(winners.n),
      perLevel: perLevel.map((r) => ({ name: r.name, count: Number(r.n) }))
    }
  };
}

async function handle(req, res, urlPath, user) {
  const method = req.method;
  const m = method;

  // ---------- عام ----------
  if (urlPath === '/api/health' && m === 'GET') return ok(res, { status: 'running' });

  if (urlPath === '/api/site' && m === 'GET') return ok(res, publicSite());

  if (urlPath === '/api/complaints' && m === 'POST') {
    const body = await readBody(req);
    const msg = String(body.message || '').trim().slice(0, 800);
    if (!msg) return fail(res, 400, 'يرجى كتابة تفاصيل الرسالة');
    const name = String(body.name || '').trim().slice(0, 80);
    const type = String(body.type || 'استفسار عام').trim().slice(0, 40);
    const subject = String(body.subject || '').trim().slice(0, 120);
    const info = db.prepare('INSERT INTO complaints (name, type, subject, message) VALUES (?, ?, ?, ?)').run(name, type, subject, msg);
    return ok(res, { id: info.lastInsertRowid });
  }

  // التسجيل إداري بالكامل: لا توجد استمارة إلكترونية للزوار
  if (urlPath === '/api/register' && m === 'POST') return fail(res, 403, 'التسجيل يتم عبر الاستمارات الورقية ولدى المسؤولين فقط');

  if (urlPath === '/api/public/results' && m === 'GET') {
    const levelId = num(new URLSearchParams(req.url.split('?')[1] || '').get('level_id'), null);
    const rows = db.prepare(`SELECT p.full_name, l.name level_name, r.score FROM results r
      JOIN participants p ON p.id=r.participant_id LEFT JOIN levels l ON l.id=r.level_id
      WHERE r.published=1 AND (? IS NULL OR r.level_id=?) ORDER BY r.score DESC`).all(levelId, levelId);
    return ok(res, { results: rows });
  }

  // أسماء المقبولين: الاسم فقط، بعد اعتماد الإدارة، دون أي بيانات شخصية
  if (urlPath === '/api/public/accepted' && m === 'GET') {
    const acc = getSetting('acceptance', {});
    if (!bool(acc.enabled)) return ok(res, { enabled: false, level: null, names: [] });
    const levelId = num(new URLSearchParams(req.url.split('?')[1] || '').get('level_id'), null);
    const level = levelId ? db.prepare('SELECT id, name FROM levels WHERE id = ? AND active = 1').get(levelId) : null;
    if (!level) return ok(res, { enabled: true, level: null, names: [] });
    const names = db.prepare(`SELECT full_name FROM participants
      WHERE level_id = ? AND accepted = 1 AND list_visible = 1
      ORDER BY list_order ASC, full_name COLLATE NOCASE ASC`).all(level.id).map((r, i) => ({ number: i + 1, name: r.full_name }));
    return ok(res, { enabled: true, level: { id: level.id, name: level.name }, names });
  }

  if (urlPath.startsWith('/api/public/sponsors/') && m === 'GET') {
    const id = urlPath.split('/').pop();
    const row = db.prepare('SELECT * FROM sponsors WHERE id = ? AND active = 1').get(id);
    if (!row) return fail(res, 404, 'الراعي غير موجود');
    return ok(res, { sponsor: parseSponsor(row) });
  }

  // ---------- دخول ----------
  if (urlPath === '/api/admin/login' && m === 'POST') {
    const body = await readJson(req);
    const result = login(body.username, body.password, req);
    if (result.error) return fail(res, 401, result.error);
    return ok(res, result, {
      'Set-Cookie': require('./auth').sessionCookie(result.token, String(req.headers['x-forwarded-proto'] || '').includes('https'))
    });
  }
  if (urlPath === '/api/admin/logout' && m === 'POST') {
    logout(user);
    return ok(res, {}, { 'Set-Cookie': 'qan_session=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax' });
  }
  if (urlPath === '/api/admin/me' && m === 'GET') {
    return ok(res, { user: user ? { id: user.id, username: user.username, full_name: user.full_name, role: user.role } : null });
  }

  // ما يلي يتطلب صلاحية دخول
  if (!user) return fail(res, 401, 'انتهت الجلسة، سجّل الدخول مجددًا');

  if (urlPath === '/api/admin/complaints' && m === 'GET') {
    const rows = db.prepare('SELECT * FROM complaints ORDER BY id DESC').all();
    return ok(res, { complaints: rows });
  }

  let cpMatch;
  if ((cpMatch = urlPath.match(/^\/api\/admin\/complaints\/(\d+)$/)) && m === 'DELETE') {
    db.prepare('DELETE FROM complaints WHERE id = ?').run(Number(cpMatch[1]));
    return ok(res, { deleted: true });
  }

  // ---------- لوحة التحكم: نظرة عامة ----------
  if (urlPath === '/api/admin/overview' && m === 'GET') {
    if (!guard(user, 'dashboard.view', res)) return;
    const count = (sql) => Number(db.prepare(sql).get().n);
    const overview = {
      total: count('SELECT COUNT(*) n FROM participants'),
      new: count("SELECT COUNT(*) n FROM participants WHERE status = 'جديد'"),
      qualified: count("SELECT COUNT(*) n FROM participants WHERE status IN ('مؤهل للاختبار','متأهل للمرحلة التالية')"),
      winners: count("SELECT COUNT(*) n FROM results WHERE winner = 1"),
      confirmed: count("SELECT COUNT(*) n FROM participants WHERE status = 'تم تأكيد التسجيل'"),
      levels: db.prepare(`SELECT l.id, l.name, COUNT(p.id) n FROM levels l LEFT JOIN participants p ON p.level_id = l.id
        GROUP BY l.id ORDER BY l.sort_order`).all().map((r) => ({ ...r, n: Number(r.n) })),
      statuses: db.prepare('SELECT status, COUNT(*) n FROM participants GROUP BY status').all().map((r) => ({ ...r, n: Number(r.n) })),
      recent: db.prepare(`SELECT a.action, a.details, a.created_at, a.username FROM audit_logs a
        ORDER BY a.id DESC LIMIT 12`).all(),
      registrations: db.prepare(`SELECT substr(created_at,1,10) day, COUNT(*) n FROM participants
        GROUP BY day ORDER BY day DESC LIMIT 14`).all().map((r) => ({ ...r, n: Number(r.n) }))
    };
    return ok(res, { overview });
  }

  // ---------- المتسابقون ----------
  if (urlPath === '/api/admin/participants/export' && m === 'GET') {
    if (!guard(user, 'participants.export', res)) return;
    const { clause, args, sort } = buildParticipantQuery(Object.fromEntries(new URLSearchParams(req.url.split('?')[1] || '')));
    const rows = db.prepare(`SELECT p.*, l.name level_name FROM participants p LEFT JOIN levels l ON l.id = p.level_id
      ${clause} ORDER BY ${sort}`).all(...args);
    return csvResponse(res, rows, 'participants');
  }

  let match;
  if (urlPath === '/api/admin/participants' && m === 'GET') {
    if (!guard(user, 'participants.view', res)) return;
    const query = Object.fromEntries(new URLSearchParams(req.url.split('?')[1] || ''));
    const { clause, args, sort } = buildParticipantQuery(query);
    const page = Math.max(1, num(query.page, 1) || 1);
    const perPage = Math.min(100, Math.max(5, num(query.perPage, 20) || 20));
    const total = Number(db.prepare(`SELECT COUNT(*) n FROM participants p ${clause}`).get(...args).n);
    const rows = db.prepare(`SELECT p.*, l.name level_name, r.score, r.qualified, r.winner, r.published
      FROM participants p LEFT JOIN levels l ON l.id = p.level_id LEFT JOIN results r ON r.participant_id = p.id
      ${clause} ORDER BY ${sort} LIMIT ? OFFSET ?`).all(...args, perPage, (page - 1) * perPage);
    return ok(res, { participants: rows, total, page, perPage, pages: Math.ceil(total / perPage) || 1 });
  }

  if (urlPath === '/api/admin/participants' && m === 'POST') {
    if (!guard(user, 'participants.create', res)) return;
    const body = await readJson(req);
    const input = participantInput(body);
    if (!validateParticipant(input, false, res)) return;
    if (!input.full_name) return fail(res, 400, 'الاسم مطلوب');
    const photo = saveImage(body.photo, 'candidate');
    const info = db.prepare(`INSERT INTO participants
      (full_name,birth_date,address,phone,whatsapp,guardian_phone,level_id,teacher_name,teacher_phone,photo,status,notes,accepted,list_visible,list_order)
      VALUES(@full_name,@birth_date,@address,@phone,@whatsapp,@guardian_phone,@level_id,@teacher_name,@teacher_phone,@photo,@status,@notes,@accepted,@list_visible,@list_order)`)
      .run({ ...input, photo, status: input.status || 'جديد', level_id: input.level_id || null });
    upsertTeacher(input.teacher_name, input.teacher_phone);
    log(user, 'participant_create', { id: Number(info.lastInsertRowid), name: input.full_name });
    return ok(res, { id: Number(info.lastInsertRowid), message: 'تمت الإضافة' });
  }

  if ((match = urlPath.match(/^\/api\/admin\/participants\/(\d+)\/status$/)) && m === 'PATCH') {
    if (!guard(user, 'participants.status', res)) return;
    const body = await readJson(req);
    if (!STATUSES.includes(body.status)) return fail(res, 400, 'حالة غير صالحة');
    const info = db.prepare("UPDATE participants SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .run(body.status, match[1]);
    if (!info.changes) return fail(res, 404, 'غير موجود');
    log(user, 'participant_status', { id: Number(match[1]), status: body.status });
    return ok(res, { message: 'تم تحديث الحالة' });
  }

  if ((match = urlPath.match(/^\/api\/admin\/participants\/(\d+)\/acceptance$/)) && m === 'PATCH') {
    if (!guard(user, 'participants.status', res)) return;
    const body = await readJson(req);
    const row = db.prepare('SELECT id FROM participants WHERE id=?').get(match[1]);
    if (!row) return fail(res, 404, 'غير موجود');
    db.prepare(`UPDATE participants SET accepted=?, list_visible=?, list_order=?, updated_at=datetime('now') WHERE id=?`)
      .run(bool(body.accepted) ? 1 : 0, bool(body.list_visible) ? 1 : 0, num(body.list_order, 0) || 0, match[1]);
    log(user, 'accepted_update', { id: Number(match[1]), accepted: bool(body.accepted), visible: bool(body.list_visible) });
    return ok(res, { message: 'تم تحديث قائمة المقبولين' });
  }

  if ((match = urlPath.match(/^\/api\/admin\/participants\/(\d+)$/))) {
    const id = match[1];
    if (m === 'GET') {
      if (!guard(user, 'participants.view', res)) return;
      const row = db.prepare(`SELECT p.*, l.name level_name FROM participants p LEFT JOIN levels l ON l.id = p.level_id WHERE p.id = ?`).get(id);
      if (!row) return fail(res, 404, 'غير موجود');
      return ok(res, { participant: row });
    }
    if (m === 'PUT') {
      if (!guard(user, 'participants.update', res)) return;
      const body = await readJson(req);
      const current = db.prepare('SELECT * FROM participants WHERE id = ?').get(id);
      if (!current) return fail(res, 404, 'غير موجود');
      const input = participantInput(body, true);
      if (!validateParticipant(input, true, res)) return;
      let photo = current.photo;
      if (Object.prototype.hasOwnProperty.call(body, 'photo')) {
        if (body.photo === null || body.photo === '') { deleteImage(photo); photo = null; }
        else photo = saveImage(body.photo, 'candidate') || photo;
      }
      const merged = { ...current, ...input, photo };
      const data = {
        id, full_name: merged.full_name || '', birth_date: merged.birth_date || null,
        address: merged.address || null, phone: merged.phone || null, whatsapp: merged.whatsapp || null,
        guardian_phone: merged.guardian_phone || null, level_id: merged.level_id || null,
        teacher_name: merged.teacher_name || null, teacher_phone: merged.teacher_phone || null,
        photo, status: merged.status || 'جديد', notes: merged.notes || null,
        accepted: merged.accepted || 0, list_visible: merged.list_visible || 0, list_order: merged.list_order || 0
      };
      db.prepare(`UPDATE participants SET full_name=@full_name,birth_date=@birth_date,address=@address,
        phone=@phone,whatsapp=@whatsapp,guardian_phone=@guardian_phone,level_id=@level_id,
        teacher_name=@teacher_name,teacher_phone=@teacher_phone,photo=@photo,status=@status,notes=@notes,
        accepted=@accepted,list_visible=@list_visible,list_order=@list_order,
        updated_at=datetime('now') WHERE id=@id`).run(data);
      upsertTeacher(data.teacher_name, data.teacher_phone);
      log(user, 'participant_update', { id: Number(id), name: data.full_name });
      return ok(res, { message: 'تم حفظ التعديلات' });
    }
    if (m === 'DELETE') {
      if (!guard(user, 'participants.delete', res)) return;
      const row = db.prepare('SELECT photo FROM participants WHERE id = ?').get(id);
      if (!row) return fail(res, 404, 'غير موجود');
      db.prepare('DELETE FROM participants WHERE id = ?').run(id);
      deleteImage(row.photo);
      log(user, 'participant_delete', { id: Number(id) });
      return ok(res, { message: 'تم الحذف' });
    }
  }

  // ---------- المستويات ----------
  if (urlPath === '/api/admin/levels' && m === 'GET') {
    if (!guard(user, 'levels.view', res)) return;
    return ok(res, { levels: db.prepare('SELECT * FROM levels ORDER BY sort_order, id').all().map(toBool) });
  }
  if (urlPath === '/api/admin/levels' && m === 'POST') {
    if (!guard(user, 'levels.manage', res)) return;
    const body = await readJson(req);
    const name = text(body.name, 80);
    if (!name) return fail(res, 400, 'اسم المستوى مطلوب');
    const order = num(body.sort_order, 99) || 99;
    const info = db.prepare('INSERT INTO levels(name, sort_order, active) VALUES(?,?,?)').run(name, order, bool(body.active) ? 1 : 0);
    log(user, 'level_create', { name });
    return ok(res, { id: Number(info.lastInsertRowid) });
  }
  if ((match = urlPath.match(/^\/api\/admin\/levels\/(\d+)$/))) {
    if (!guard(user, 'levels.manage', res)) return;
    if (m === 'PUT') {
      const body = await readJson(req);
      const name = text(body.name, 80);
      if (!name) return fail(res, 400, 'اسم المستوى مطلوب');
      db.prepare('UPDATE levels SET name=?, sort_order=?, active=? WHERE id=?')
        .run(name, num(body.sort_order, 0) || 0, bool(body.active) ? 1 : 0, match[1]);
      log(user, 'level_update', { id: Number(match[1]), name });
      return ok(res, { message: 'تم الحفظ' });
    }
    if (m === 'DELETE') {
      const used = Number(db.prepare('SELECT COUNT(*) n FROM participants WHERE level_id = ?').get(match[1]).n);
      if (used) return fail(res, 409, `لا يمكن الحذف؛ يوجد ${used} متسابقًا مسجلًا في هذا المستوى`);
      db.prepare('DELETE FROM levels WHERE id = ?').run(match[1]);
      log(user, 'level_delete', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحذف' });
    }
  }

  // ---------- الرعاة ----------
  if (urlPath === '/api/admin/sponsors' && m === 'GET') {
    if (!guard(user, 'sponsors.view', res)) return;
    return ok(res, { sponsors: db.prepare('SELECT * FROM sponsors ORDER BY sort_order, id').all().map(parseSponsor) });
  }
  if (urlPath === '/api/admin/sponsors' && m === 'POST') {
    if (!guard(user, 'sponsors.manage', res)) return;
    const body = await readJson(req);
    if (!text(body.name, 140)) return fail(res, 400, 'اسم الراعي مطلوب');
    const v = sponsorFields(body);
    const info = db.prepare(`INSERT INTO sponsors(name,description,url,logo,sort_order,active,services,images,phone,whatsapp,social,address,map_url)
      VALUES(@name,@description,@url,@logo,@sort_order,@active,@services,@images,@phone,@whatsapp,@social,@address,@map_url)`)
      .run({ ...v, logo: saveImage(body.logo, 'sponsor') || null });
    log(user, 'sponsor_create', { name: v.name });
    return ok(res, { id: Number(info.lastInsertRowid) });
  }
  if ((match = urlPath.match(/^\/api\/admin\/sponsors\/(\d+)$/))) {
    if (!guard(user, 'sponsors.manage', res)) return;
    if (m === 'PUT') {
      const body = await readJson(req);
      const row = db.prepare('SELECT * FROM sponsors WHERE id=?').get(match[1]);
      if (!row) return fail(res, 404, 'غير موجود');
      let logo = row.logo;
      if ('logo' in body) { if (!body.logo) { deleteImage(logo); logo = null; } else logo = saveImage(body.logo, 'sponsor') || logo; }
      const v = sponsorFields(body, row);
      db.prepare(`UPDATE sponsors SET name=@name,description=@description,url=@url,logo=@logo,sort_order=@sort_order,
        active=@active,services=@services,images=@images,phone=@phone,whatsapp=@whatsapp,social=@social,
        address=@address,map_url=@map_url WHERE id=@id`).run({ ...v, logo, id: match[1] });
      log(user, 'sponsor_update', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحفظ' });
    }
    if (m === 'DELETE') {
      const row = db.prepare('SELECT logo, images FROM sponsors WHERE id=?').get(match[1]);
      if (!row) return fail(res, 404, 'غير موجود');
      db.prepare('DELETE FROM sponsors WHERE id=?').run(match[1]);
      deleteImage(row.logo);
      try { (JSON.parse(row.images || '[]') || []).forEach(deleteImage); } catch { /* ignore */ }
      log(user, 'sponsor_delete', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحذف' });
    }
  }

  // ---------- الأخبار ----------
  if (urlPath === '/api/admin/news' && m === 'GET') {
    if (!guard(user, 'news.view', res)) return;
    return ok(res, { news: db.prepare('SELECT * FROM news ORDER BY id DESC').all().map(toBool) });
  }
  if (urlPath === '/api/admin/news' && m === 'POST') {
    if (!guard(user, 'news.manage', res)) return;
    const body = await readJson(req);
    const title = text(body.title, 200), content = text(body.body, 5000);
    if (!title || !content) return fail(res, 400, 'العنوان والنص مطلوبان');
    db.prepare('INSERT INTO news(title,body,type,image,active,start_at,end_at) VALUES(?,?,?,?,?,?,?)')
      .run(title, content, text(body.type, 40) || 'خبر', saveImage(body.image, 'news') || null,
        bool(body.active) ? 1 : 0, text(body.start_at, 19) || null, text(body.end_at, 19) || null);
    log(user, 'news_create', { title });
    return ok(res, { message: 'تم النشر' });
  }
  if ((match = urlPath.match(/^\/api\/admin\/news\/(\d+)$/))) {
    if (!guard(user, 'news.manage', res)) return;
    if (m === 'PUT') {
      const body = await readJson(req);
      const row = db.prepare('SELECT * FROM news WHERE id=?').get(match[1]);
      if (!row) return fail(res, 404, 'غير موجود');
      let image = row.image;
      if ('image' in body) { if (!body.image) { deleteImage(image); image = null; } else image = saveImage(body.image, 'news') || image; }
      db.prepare('UPDATE news SET title=?,body=?,type=?,image=?,active=?,start_at=?,end_at=? WHERE id=?')
        .run(text(body.title ?? row.title, 200), text(body.body ?? row.body, 5000), text(body.type ?? row.type, 40),
          image, bool(body.active ?? row.active) ? 1 : 0, text(body.start_at, 19) || null, text(body.end_at, 19) || null, match[1]);
      log(user, 'news_update', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحفظ' });
    }
    if (m === 'DELETE') {
      const row = db.prepare('SELECT image FROM news WHERE id=?').get(match[1]);
      if (!row) return fail(res, 404, 'غير موجود');
      db.prepare('DELETE FROM news WHERE id=?').run(match[1]);
      deleteImage(row.image);
      log(user, 'news_delete', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحذف' });
    }
  }

  // ---------- النتائج ----------
  if (urlPath === '/api/admin/results' && m === 'GET') {
    if (!guard(user, 'results.view', res)) return;
    const query = new URLSearchParams(req.url.split('?')[1] || '');
    const where = [], args = [];
    if (query.get('level_id')) { where.push('p.level_id = ?'); args.push(num(query.get('level_id'))); }
    if (query.get('q')) { where.push('p.full_name LIKE ?'); args.push(`%${query.get('q').slice(0, 80)}%`); }
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const rows = db.prepare(`SELECT p.id, p.full_name, p.status, l.name level_name,
      r.score, r.exam_date, r.qualified, r.winner, r.published, r.notes
      FROM participants p LEFT JOIN levels l ON l.id=p.level_id LEFT JOIN results r ON r.participant_id=p.id
      ${clause} ORDER BY l.sort_order, p.full_name COLLATE NOCASE`).all(...args);
    return ok(res, { results: rows.map((r) => ({ ...r, qualified: !!r.qualified, winner: !!r.winner, published: !!r.published })) });
  }
  if ((match = urlPath.match(/^\/api\/admin\/results\/(\d+)$/)) && m === 'PUT') {
    if (!guard(user, 'results.manage', res)) return;
    const body = await readJson(req);
    const participant = db.prepare('SELECT id, level_id FROM participants WHERE id=?').get(match[1]);
    if (!participant) return fail(res, 404, 'متسابق غير موجود');
    const score = body.score === null || body.score === '' ? null : num(body.score, null);
    db.prepare(`INSERT INTO results(participant_id,level_id,score,exam_date,qualified,winner,published,notes)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(participant_id, level_id) DO UPDATE SET
      score=excluded.score, exam_date=excluded.exam_date, qualified=excluded.qualified,
      winner=excluded.winner, published=excluded.published, notes=excluded.notes, updated_at=datetime('now')`)
      .run(participant.id, participant.level_id, score, text(body.exam_date, 30) || null,
        bool(body.qualified) ? 1 : 0, bool(body.winner) ? 1 : 0, bool(body.published) ? 1 : 0, text(body.notes, 500));
    if (bool(body.qualified) && participant.level_id) {
      db.prepare("UPDATE participants SET status='متأهل للمرحلة التالية', updated_at=datetime('now') WHERE id=?").run(participant.id);
    }
    if (bool(body.winner)) {
      db.prepare("UPDATE participants SET status='فائز', updated_at=datetime('now') WHERE id=?").run(participant.id);
    }
    log(user, 'result_save', { id: Number(match[1]), score, winner: bool(body.winner) });
    return ok(res, { message: 'تم حفظ النتيجة' });
  }
  if (urlPath === '/api/admin/results/publish' && m === 'POST') {
    if (!guard(user, 'results.manage', res)) return;
    const body = await readJson(req);
    const levelId = body.level_id ? num(body.level_id) : null;
    const info = levelId
      ? db.prepare('UPDATE results SET published=? WHERE level_id=?').run(bool(body.published) ? 1 : 0, levelId)
      : db.prepare('UPDATE results SET published=?').run(bool(body.published) ? 1 : 0);
    log(user, 'results_publish', { level_id: levelId, published: bool(body.published) });
    return ok(res, { message: `تم تحديث ${info.changes} نتيجة` });
  }
  // ---------- الإعدادات ----------
  if (urlPath === '/api/admin/settings' && m === 'GET') {
    if (!guard(user, 'settings.view', res)) return;
    const keys = ['site', 'contact', 'radio', 'registration', 'exam', 'identity', 'appearance', 'collection', 'sponsorStrip', 'acceptance', 'initiative', 'complaints', 'archive'];
    const out = {};
    for (const k of keys) out[k] = getSetting(k, {});
    return ok(res, { settings: out });
  }
  if (urlPath === '/api/admin/settings' && m === 'PUT') {
    if (!guard(user, 'settings.manage', res)) return;
    const body = await readJson(req);
    const keys = ['site', 'contact', 'radio', 'registration', 'exam', 'identity', 'appearance', 'collection', 'sponsorStrip', 'acceptance', 'initiative', 'complaints', 'archive'];
    for (const k of keys) {
      if (body[k] && typeof body[k] === 'object') setSetting(k, body[k]);
    }
    if (body.logo) setSetting('identity', { ...getSetting('identity', {}), logo: saveImage(body.logo, 'logo') });
    log(user, 'settings_update', { keys: Object.keys(body) });
    return ok(res, { message: 'تم حفظ الإعدادات' });
  }

  // ---------- المستخدمون ----------
  if (urlPath === '/api/admin/users' && m === 'GET') {
    if (!guard(user, 'users.manage', res)) return;
    const rows = db.prepare('SELECT id,username,full_name,role,active,created_at FROM users ORDER BY id').all();
    return ok(res, { users: rows.map(toBool), roles: require('./auth').ROLES });
  }
  if (urlPath === '/api/admin/users' && m === 'POST') {
    if (!guard(user, 'users.manage', res)) return;
    const body = await readJson(req);
    const username = text(body.username, 60).toLowerCase();
    const password = String(body.password || '');
    if (!username || password.length < 8) return fail(res, 400, 'اسم المستخدم مطلوب وكلمة المرور 8 أحرف على الأقل');
    if (!require('./auth').ROLES[body.role]) return fail(res, 400, 'نوع المستخدم غير صالح');
    try {
      db.prepare('INSERT INTO users(username,password_hash,full_name,role,active) VALUES(?,?,?,?,?)')
        .run(username, hashPassword(password), text(body.full_name, 120), body.role, bool(body.active) ? 1 : 0);
    } catch { return fail(res, 409, 'اسم المستخدم مستخدم بالفعل'); }
    log(user, 'user_create', { username, role: body.role });
    return ok(res, { message: 'تم إنشاء المستخدم' });
  }
  if ((match = urlPath.match(/^\/api\/admin\/users\/(\d+)$/))) {
    if (!guard(user, 'users.manage', res)) return;
    if (m === 'PUT') {
      const body = await readJson(req);
      const row = db.prepare('SELECT * FROM users WHERE id=?').get(match[1]);
      if (!row) return fail(res, 404, 'غير موجود');
      if (!require('./auth').ROLES[body.role ?? row.role]) return fail(res, 400, 'نوع المستخدم غير صالح');
      if (body.password && String(body.password).length < 8) return fail(res, 400, 'كلمة المرور 8 أحرف على الأقل');
      db.prepare('UPDATE users SET full_name=?, role=?, active=?, password_hash=? WHERE id=?')
        .run(text(body.full_name ?? row.full_name, 120), body.role ?? row.role,
          bool(body.active ?? row.active) ? 1 : 0,
          body.password ? hashPassword(String(body.password)) : row.password_hash, match[1]);
      log(user, 'user_update', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحفظ' });
    }
    if (m === 'DELETE') {
      if (Number(match[1]) === user.id) return fail(res, 400, 'لا يمكنك حذف حسابك');
      db.prepare('DELETE FROM users WHERE id=?').run(match[1]);
      log(user, 'user_delete', { id: Number(match[1]) });
      return ok(res, { message: 'تم الحذف' });
    }
  }

  // ---------- السجل والنسخ الاحتياطي ----------
  if (urlPath === '/api/admin/logs' && m === 'GET') {
    if (!guard(user, 'users.manage', res)) return;
    return ok(res, { logs: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300').all() });
  }
  if (urlPath === '/api/admin/backup' && m === 'GET') {
    if (!guard(user, 'users.manage', res)) return;
    const tables = ['users', 'sessions', 'levels', 'participants', 'teachers', 'results', 'sponsors', 'news', 'settings', 'audit_logs'];
    const dump = { version: 1, exported_at: new Date().toISOString(), data: {} };
    for (const t of tables) dump.data[t] = db.prepare(`SELECT * FROM ${t}`).all();
    log(user, 'backup', {});
    return ok(res, { dump }, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="qan_backup_${new Date().toISOString().slice(0, 10)}.json"`
    });
  }
  if (urlPath === '/api/admin/restore' && m === 'POST') {
    if (!guard(user, 'users.manage', res)) return;
    const body = await readJson(req, 40 * 1024 * 1024);
    const dump = body.dump;
    if (!dump || !dump.data || !dump.data.participants) return fail(res, 400, 'ملف النسخة الاحتياطية غير صالح');
    const tables = ['results', 'participants', 'teachers', 'levels', 'sponsors', 'news', 'sessions', 'audit_logs', 'users', 'settings'];
    db.exec('BEGIN');
    try {
      for (const t of tables) {
        if (!Array.isArray(dump.data[t])) continue;
        db.prepare(`DELETE FROM ${t}`).run();
        const rows = dump.data[t];
        if (!rows.length) continue;
        const cols = Object.keys(rows[0]).filter((c) => /^[a-z_]+$/i.test(c));
        const stmt = db.prepare(`INSERT INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`);
        for (const r of rows) stmt.run(...cols.map((c) => (r[c] == null ? null : r[c])));
      }
      db.exec('COMMIT');
      log(null, 'restore', { by: user.username });
      return ok(res, { message: 'تمت الاستعادة بنجاح' });
    } catch (e) {
      db.exec('ROLLBACK');
      return fail(res, 500, 'فشلت الاستعادة: ' + e.message);
    }
  }

  return fail(res, 404, 'الصفحة غير موجودة');
}

function sponsorFields(body, row = {}) {
  let images = [];
  try { images = JSON.parse(row.images || '[]'); } catch { images = []; }
  if ('images' in body && Array.isArray(body.images)) {
    images = body.images.map((x) => (typeof x === 'string' && x.startsWith('/uploads/') ? x : saveImage(x, 'sponsor')))
      .filter(Boolean).slice(0, 12);
  }
  let social = {};
  try { social = JSON.parse(row.social || '{}'); } catch { social = {}; }
  if (body.social && typeof body.social === 'object' && !Array.isArray(body.social)) {
    social = { ...social, ...body.social };
  }
  return {
    name: text(body.name ?? row.name, 140),
    description: text(body.description ?? row.description ?? '', 1200),
    url: text(body.url ?? row.url ?? '', 400),
    sort_order: num(body.sort_order, row.sort_order ?? 0) ?? 0,
    active: bool(body.active ?? row.active) ? 1 : 0,
    services: text(body.services ?? row.services ?? '', 3000),
    images: JSON.stringify(images),
    phone: text(body.phone ?? row.phone ?? '', 60),
    whatsapp: text(body.whatsapp ?? row.whatsapp ?? '', 60),
    social: JSON.stringify(social),
    address: text(body.address ?? row.address ?? '', 400),
    map_url: text(body.map_url ?? row.map_url ?? '', 600)
  };
}

function parseSponsor(row) {
  if (!row) return null;
  let images = [];
  try { images = JSON.parse(row.images || '[]'); } catch { images = []; }
  let social = {};
  try { social = JSON.parse(row.social || '{}'); } catch { social = {}; }
  return {
    ...row,
    images: Array.isArray(images) ? images : [],
    social: social && typeof social === 'object' ? social : {},
    active: !!row.active
  };
}

function toBool(row) {
  const out = { ...row };
  for (const k of ['active', 'qualified', 'winner', 'published']) if (k in out) out[k] = !!out[k];
  return out;
}

module.exports = { handle, publicSite, STATUSES };
