'use strict';

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'qan.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'registration_officer',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS levels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  birth_date TEXT,
  address TEXT,
  phone TEXT,
  whatsapp TEXT,
  guardian_phone TEXT,
  level_id INTEGER REFERENCES levels(id) ON DELETE SET NULL,
  teacher_name TEXT,
  teacher_phone TEXT,
  photo TEXT,
  status TEXT NOT NULL DEFAULT 'جديد',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_participants_level ON participants(level_id);
CREATE INDEX IF NOT EXISTS idx_participants_status ON participants(status);

CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(name, phone)
);

CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  level_id INTEGER REFERENCES levels(id) ON DELETE SET NULL,
  score REAL,
  exam_date TEXT,
  qualified INTEGER NOT NULL DEFAULT 0,
  winner INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(participant_id, level_id)
);

CREATE TABLE IF NOT EXISTS sponsors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  url TEXT,
  logo TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'خبر',
  image TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  start_at TEXT,
  end_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'استفسار عام',
  subject TEXT DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---------- ترقية المخطط (دعم قاعدة بيانات قديمة) ----------
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
ensureColumn('participants', 'accepted', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('participants', 'list_visible', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('participants', 'list_order', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('sponsors', 'services', 'TEXT');
ensureColumn('sponsors', 'images', 'TEXT');
ensureColumn('sponsors', 'phone', 'TEXT');
ensureColumn('sponsors', 'whatsapp', 'TEXT');
ensureColumn('sponsors', 'social', 'TEXT');
ensureColumn('sponsors', 'address', 'TEXT');
ensureColumn('sponsors', 'map_url', 'TEXT');

// ---------- helpers ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored).split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const actual = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

function setSetting(key, value) {
  db.prepare(`INSERT INTO settings(key, value, updated_at) VALUES(?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
    .run(key, JSON.stringify(value));
}

function log(user, action, details) {
  db.prepare('INSERT INTO audit_logs(user_id, username, action, details) VALUES(?,?,?,?)')
    .run(user ? user.id : null, user ? user.username : 'system', action,
      typeof details === 'string' ? details : JSON.stringify(details || {}));
}

function seed() {
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (Number(userCount) === 0) {
    db.prepare('INSERT INTO users(username, password_hash, full_name, role) VALUES(?,?,?,?)')
      .run('admin', hashPassword('admin12345'), 'مدير المسابقة', 'super_admin');
    log(null, 'system', 'تم إنشاء الحساب الأولي باسم admin');
  }

  const levelCount = db.prepare('SELECT COUNT(*) AS n FROM levels').get().n;
  if (Number(levelCount) === 0) {
    const insert = db.prepare('INSERT INTO levels(name, sort_order, active) VALUES(?,?,1)');
    ['3 أجزاء', '5 أجزاء', '10 أجزاء', '15 جزءًا', '20 جزءًا', '30 جزءًا']
      .forEach((name, i) => insert.run(name, i + 1));
  }

  if (!getSetting('site')) {
    setSetting('site', {
      name: 'رتل وارتق',
      season: 'الموسم الثاني',
      organizer: 'مبادرة شباب شبراسندي الحديثة',
      tagline: 'رتّل قرآنك.. وارتقِ بدينك',
      description: 'مسابقة قرآن كريم لتنمية الحفظ والتدبر، تنظيم مبادرة شباب شبراسندي الحديثة. مساحة للشباب يتنافسون في حفظ كتاب الله على مستويات متدرجة، يرافقهم مشايخ ومعلمون أفاضل.',
      goals: '• إشاعة حب القرآن في قلوب الشباب.\n• تنمية الحفظ والتداول والتدبر.\n• تكريم الحافظين وتشجيع الاستمرار.\n• بناء جيل يعتز بكتاب الله.',
      terms: '• التسجيل مفتوح لمن تتوفر فيه شروط المستوى المتقدم إليه.\n• يُحدد موعد الاختبار لاحقًا ويُعلن في قسم الأخبار.\n• يحضر المتسابق ومعه ولي أمره عند الاختبار.\n• يُحتسب الحفظ والأداء والفهم في التقييم.\n• القرار النهائي للجنة التحكيم.',
      details: 'تقوم المسابقة على اختبار الحفظ حسب المستوى المختار، مع الالتزام بالأداء والتجويد، ويُعلن عن المتأهلين عبر الموقع.',
      prizes: 'تكريم الفائزين في كل مستوى، وشهادات مشاركة، وجوائز قيمة بإذن الله.',
      stages: 'التسجيل ← تأكيد التسجيل ← الاختبار ← إعلان المتأهلين ← التكريم'
    });
  }
  if (!getSetting('contact')) {
    setSetting('contact', {
      whatsapp: 'https://wa.me/201000000000',
      telegram: '',
      facebook: 'https://www.facebook.com/Shubrasandi',
      email: '',
      phone: '',
      address: 'شبراسندي - الجمهورية مصر العربية'
    });
  }
  if (!getSetting('radio')) {
    setSetting('radio', { url: '', enabled: true, title: 'إذاعة القرآن الكريم' });
  }
  if (!getSetting('registration')) {
    setSetting('registration', {
      open: true,
      message: 'مرحبًا بك! سجّل بياناتك وسن تواصل معك لتأكيد التسجيل.',
      deadline: ''
    });
  }
  if (!getSetting('exam')) {
    setSetting('exam', { date: '', result_date: '', label: 'موعد الاختبارات' });
  }
  if (!getSetting('identity')) {
    setSetting('identity', { logo: '', competition_logo: '' });
  }
  if (!getSetting('appearance')) {
    setSetting('appearance', { primary: '#3b1d84', accent: '#f5b301', secondary: '#2563d6', showStats: true, theme: 'auto' });
  }
  if (!getSetting('acceptance')) {
    setSetting('acceptance', { enabled: true, title: 'المقبولون في المسابقة' });
  }
  if (!getSetting('sponsorStrip')) {
    setSetting('sponsorStrip', { enabled: true, paused: false, speed: 38 });
  }
  if (!getSetting('initiative')) {
    setSetting('initiative', {
      name: 'مبادرة شباب شبراسندي الحديثة',
      facebook: 'https://www.facebook.com/Shubrasandi'
    });
  }
  if (!getSetting('complaints')) {
    setSetting('complaints', {
      enabled: true,
      title: 'الشكاوى والاستفسارات العام',
      text: 'أي شكوى أو استفسار عام عن المسابقة، يمكنكم إرساله مباشرة إلى مسؤول المسابقة عبر واتساب أو الاتصال به.',
      whatsapp: '01018282460',
      phone: '01018282460',
      email: ''
    });
  }
  if (!getSetting('archive')) {
    setSetting('archive', {
      enabled: true,
      title: 'الموسم الأول',
      note: 'تابعوا ما تحقق في الموسم الأول من مسابقة رتل وارتق',
      url: '/old/'
    });
  }
  if (!getSetting('collection')) {
    setSetting('collection', [
      { name: 'خالد محي الدين', phone: '01018282460', whatsapp: '01018282460', label: 'استلم استمارتك من خالد محي الدين', active: true, sort_order: 1 },
      { name: 'الأستاذ إبراهيم حمدي', phone: '01023487607', whatsapp: '01023487607', label: 'استلم استمارتك من الأستاذ إبراهيم حمدي', active: true, sort_order: 2 }
    ]);
  }
}

seed();

module.exports = {
  db, ROOT, DATA_DIR, UPLOAD_DIR,
  hashPassword, verifyPassword, getSetting, setSetting, log
};
