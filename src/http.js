'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { UPLOAD_DIR } = require('./db');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8'
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}

function json(res, status, data, extraHeaders = {}) {
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
}

function ok(res, data, extraHeaders) { json(res, 200, { ok: true, ...(data || {}) }, extraHeaders); }
function fail(res, status, message, extra) {
  json(res, status, { ok: false, error: message, ...(extra || {}) });
}

async function readBody(req, maxBytes = 12 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('حجم الطلب كبير جدًا'), { code: 'TOO_LARGE' });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, maxBytes) {
  const buf = await readBody(req, maxBytes);
  if (!buf.length) return {};
  try {
    const value = JSON.parse(buf.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('bad');
    return value;
  } catch {
    throw Object.assign(new Error('بيانات الطلب غير صالحة'), { code: 'BAD_JSON' });
  }
}

function text(value, max = 300) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function bool(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
}

// حفظ صورة من Data URL بعد التحقق من النوع والحجم
function saveImage(dataUrl, prefix = 'img') {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  if (!dataUrl.startsWith('data:image/')) return null;
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 2.5 * 1024 * 1024) return null;
  const type = match[1].toLowerCase();
  const ext = type === 'jpeg' ? 'jpg' : (type === 'jpg' ? 'jpg' : type);
  const name = `${prefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
  return `/uploads/${name}`;
}

function deleteImage(rel) {
  if (!rel || !String(rel).startsWith('/uploads/')) return;
  const name = path.basename(String(rel));
  const file = path.join(UPLOAD_DIR, name);
  if (fs.existsSync(file)) { try { fs.unlinkSync(file); } catch { /* ignore */ } }
}

function serveStatic(req, res, urlPath, rootDir) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return fail(res, 400, 'مسار غير صالح'); }
  const clean = decoded.replace(/\?.*$/, '').replace(/\/$/, '') || '/';
  const rel = clean.replace(/^\/+/, '');
  const target = path.resolve(rootDir, rel);
  const allowedRoot = path.resolve(rootDir);
  if (!target.startsWith(allowedRoot + path.sep) && target !== allowedRoot) return fail(res, 403, 'ممنوع');
  let file = target;
  try {
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  } catch { /* ignore */ }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  const ext = path.extname(file).toLowerCase();
  const body = fs.readFileSync(file);
  send(res, 200, body, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache'
  });
  return true;
}

function csvResponse(res, rows, filename) {
  const head = ['الاسم', 'تاريخ الميلاد', 'العنوان', 'الهاتف', 'واتساب', 'ولي الأمر', 'المستوى', 'الشيخ', 'هاتف الشيخ', 'الحالة', 'تاريخ التسجيل'];
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(',')];
  for (const r of rows) {
    lines.push([
      r.full_name, r.birth_date, r.address, r.phone, r.whatsapp, r.guardian_phone,
      r.level_name, r.teacher_name, r.teacher_phone, r.status, r.created_at
    ].map(esc).join(','));
  }
  const bom = Buffer.from('\uFEFF', 'utf8');
  send(res, 200, Buffer.concat([bom, Buffer.from(lines.join('\r\n'), 'utf8')]), {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}.csv"`
  });
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // طلبات نفس المصدربدون Origin
  try {
    const host = req.headers.host;
    return new URL(origin).host === host;
  } catch { return false; }
}

module.exports = {
  send, json, ok, fail, readBody, readJson, text, bool,
  saveImage, deleteImage, serveStatic, csvResponse, originAllowed, MIME
};
