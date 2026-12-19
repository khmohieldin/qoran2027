'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, DATA_DIR, UPLOAD_DIR, getSetting } = require('./src/db');
const { sessionFromRequest } = require('./src/auth');
const { handle } = require('./src/api');
const { send, json, fail, serveStatic, originAllowed } = require('./src/http');

const PUBLIC_DIR = path.join(ROOT, 'public');
const ARCHIVE_DIR = path.join(ROOT, 'archev');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const SECURITY_HEADERS = {
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'microphone=(), camera=()'
};

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderTemplate(file, replacements) {
  let html = fs.readFileSync(file, 'utf8');
  for (const [key, value] of Object.entries(replacements)) {
    html = html.split(`{{${key}}}`).join(escapeHtml(value));
  }
  return html;
}

function homePage(res) {
  const site = getSetting('site', {});
  const name = `${site.name || 'رتل وارتق'} | ${site.season || 'الموسم الثاني'}`;
  const html = renderTemplate(path.join(PUBLIC_DIR, 'index.html'), {
    TITLE: name,
    DESCRIPTION: (site.description || '').replace(/\s+/g, ' ').slice(0, 160),
    SITE_NAME: site.name || 'رتل وارتق',
    ORGANIZER: site.organizer || '',
    DEFAULT_THEME: (getSetting('appearance', {}) || {}).theme || 'auto'
  });
  send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
}

function adminPage(res) {
  const html = fs.readFileSync(path.join(PUBLIC_DIR, 'admin', 'index.html'), 'utf8');
  send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
}

const server = http.createServer(async (req, res) => {
  try {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (mutating && !originAllowed(req)) return fail(res, 403, 'طلب غير مسموح به');

    if (pathname.startsWith('/api/')) {
      const user = sessionFromRequest(req);
      return await handle(req, res, pathname, user);
    }

    // أرشيف الموسم الأول (موقع قديم مستقل)
    if (pathname === '/old') {
      send(res, 302, '', { Location: '/old/', 'Cache-Control': 'no-store' });
      return;
    }
    if (pathname.startsWith('/old/')) {
      const rel = pathname.slice(4) || '/';
      const target = path.resolve(ARCHIVE_DIR, '.' + (rel === '/' ? '/index.html' : rel));
      if (!target.startsWith(ARCHIVE_DIR + path.sep)) return fail(res, 403, 'ممنوع');
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return fail(res, 404, 'صفحة الموسم الأول غير موجودة');
      if (path.extname(target).toLowerCase() === '.html') {
        const bar = `<div style="position:fixed;top:0;left:0;right:0;z-index:99999;background:#1e1048;color:#ffd75e;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:8px 12px;font-family:Tajawal,Arial,sans-serif;font-size:13px;box-shadow:0 3px 14px rgba(0,0,0,.35)">
  <span>📜 أرشيف مسابقة رتل وارتق — الموسم الأول</span>
  <a href="/" style="background:#f5b301;color:#2a1b00;padding:5px 14px;border-radius:8px;font-weight:800;text-decoration:none">العودة إلى الموسم الثاني ←</a>
</div><style>body{padding-top:52px!important}</style>`;
        let html = fs.readFileSync(target, 'utf8').replace('</body>', bar + '</body>');
        send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        return;
      }
      if (serveStatic(req, res, rel, ARCHIVE_DIR)) return;
      return fail(res, 404, 'صفحة الموسم الأول غير موجودة');
    }

    if (pathname.startsWith('/uploads/')) {
      if (serveStatic(req, res, pathname, DATA_DIR)) return;
      return fail(res, 404, 'الصورة غير موجودة');
    }

    if (pathname === '/' || pathname === '/index.html') return homePage(res);
    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin/index.html') return adminPage(res);

    if (serveStatic(req, res, pathname, PUBLIC_DIR)) return;
    // SPA fallback
    if (!path.extname(pathname)) return homePage(res);
    return fail(res, 404, 'الصفحة غير موجودة');
  } catch (err) {
    console.error('[server error]', err);
    if (!res.headersSent) {
      if (err.code === 'BAD_JSON' || err.code === 'TOO_LARGE') return fail(res, 400, err.message);
      return fail(res, 500, 'حدث خطأ في الخادم');
    }
    res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`✓ مسابقة رتل وارتق تعمل على http://localhost:${PORT}`);
  console.log(`✓ لوحة التحكم: http://localhost:${PORT}/admin`);
  console.log(`✓ البيانات: ${path.join(DATA_DIR, 'qan.db')}`);
});
