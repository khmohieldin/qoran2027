'use strict';

const crypto = require('node:crypto');
const { db, verifyPassword, log } = require('./db');

const ROLES = {
  super_admin: 'المدير العام',
  competition_manager: 'مدير المسابقة',
  registration_officer: 'مسؤول التسجيل',
  results_officer: 'مسؤول النتائج'
};

// صلاحيات دقيقة تُفحص على الخادم وليس في الواجهة فقط
const PERMISSIONS = {
  super_admin: ['*'],
  competition_manager: [
    'dashboard.view', 'participants.view', 'participants.create', 'participants.update',
    'participants.delete', 'participants.status', 'participants.export',
    'levels.view', 'levels.manage', 'news.view', 'news.manage',
    'sponsors.view', 'sponsors.manage', 'results.view', 'results.manage',
    'teachers.view', 'settings.view'
  ],
  registration_officer: [
    'dashboard.view', 'participants.view', 'participants.create',
    'participants.update', 'participants.export', 'levels.view', 'teachers.view'
  ],
  results_officer: [
    'dashboard.view', 'participants.view', 'results.view', 'results.manage',
    'levels.view', 'news.view', 'news.manage'
  ]
};

function can(user, permission) {
  if (!user || !user.active) return false;
  const list = PERMISSIONS[user.role] || [];
  if (list.includes('*')) return true;
  if (list.includes(permission)) return true;
  const prefix = permission.split('.')[0] + '.*';
  return list.includes(prefix);
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionFromRequest(req) {
  const token = parseCookies(req.headers.cookie).qan_session;
  if (!token) return null;
  const row = db.prepare(`
    SELECT s.token, s.expires_at, u.id, u.username, u.full_name, u.role, u.active
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
  if (!row) return null;
  if (new Date(row.expires_at.replace(' ', 'T') + 'Z') < new Date()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return {
    id: row.id, username: row.username, full_name: row.full_name,
    role: row.role, active: row.active, token
  };
}

const failedAttempts = new Map(); // in-memory، كافٍ لحماية أساسية

function login(username, password, req) {
  const key = (req.socket.remoteAddress || 'unknown') + ':' + username;
  const attempt = failedAttempts.get(key) || { count: 0, until: 0 };
  if (attempt.until > Date.now()) {
    const wait = Math.ceil((attempt.until - Date.now()) / 1000);
    return { error: `محاولات كثيرة، حاول بعد ${wait} ثانية` };
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(username || '').trim());
  if (!user || !verifyPassword(password, user.password_hash)) {
    attempt.count += 1;
    if (attempt.count >= 5) {
      attempt.until = Date.now() + 5 * 60 * 1000;
      attempt.count = 0;
    }
    failedAttempts.set(key, attempt);
    log(null, 'login_failed', { username, ip: req.socket.remoteAddress });
    return { error: 'بيانات الدخول غير صحيحة' };
  }
  failedAttempts.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  db.prepare('INSERT INTO sessions(token, user_id, expires_at) VALUES(?,?,?)').run(token, user.id, expires);
  log(user, 'login', 'دخول إلى لوحة التحكم');
  return {
    token,
    user: { id: user.id, username: user.username, full_name: user.full_name, role: user.role }
  };
}

function logout(user) {
  if (user && user.token) db.prepare('DELETE FROM sessions WHERE token = ?').run(user.token);
  if (user) log(user, 'logout', 'خروج من لوحة التحكم');
}

function sessionCookie(token, secure) {
  return `qan_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}${secure ? '; Secure' : ''}`;
}

module.exports = { ROLES, PERMISSIONS, can, sessionFromRequest, login, logout, sessionCookie };
