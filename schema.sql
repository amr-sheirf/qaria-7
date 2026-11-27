-- مخطط قاعدة بيانات D1 لموقع مدرسة قرية 7 الابتدائية (qaria-7)
-- يُنفَّذ مرة واحدة عند الإعداد:  npm run db:init

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY,
  school_name TEXT NOT NULL DEFAULT 'مدرسة قرية 7 الابتدائية',
  tagline TEXT NOT NULL DEFAULT '',
  about_text TEXT NOT NULL DEFAULT '',
  vision_text TEXT NOT NULL DEFAULT '',
  mission_text TEXT NOT NULL DEFAULT '',
  principal_name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  students_count INTEGER,
  classes_count INTEGER,
  teachers_count INTEGER,
  founded_year TEXT NOT NULL DEFAULT '',
  -- الدرجة العظمى والصغرى لكل مادة بصيغة JSON:
  -- { "<subjectKey>": { "max": number, "passMin": number } }
  subject_scales TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  news_date TEXT NOT NULL DEFAULT '',
  image_blob_key TEXT,
  image_fit TEXT NOT NULL DEFAULT 'cover',
  image_zoom INTEGER NOT NULL DEFAULT 100,
  image_pos_x INTEGER NOT NULL DEFAULT 50,
  image_pos_y INTEGER NOT NULL DEFAULT 50,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  job_title TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  qualification TEXT NOT NULL DEFAULT '',
  image_blob_key TEXT,
  image_fit TEXT NOT NULL DEFAULT 'cover',
  image_zoom INTEGER NOT NULL DEFAULT 100,
  image_pos_x INTEGER NOT NULL DEFAULT 50,
  image_pos_y INTEGER NOT NULL DEFAULT 50,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_name TEXT NOT NULL,
  seat_number TEXT NOT NULL,
  grade TEXT NOT NULL DEFAULT '',
  term TEXT NOT NULL DEFAULT '',
  arabic REAL,
  math REAL,
  english REAL,
  science REAL,
  social REAL,
  religion REAL,
  total REAL,
  grade_label TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS status_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  national_id TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  qualification TEXT NOT NULL DEFAULT '',
  qualification_date TEXT NOT NULL DEFAULT '',
  appointment_date TEXT NOT NULL DEFAULT '',
  seniority_date TEXT NOT NULL DEFAULT '',
  current_grade TEXT NOT NULL DEFAULT '',
  grade_date TEXT NOT NULL DEFAULT '',
  marital_status TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  pdf_url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0
);

-- كاش نتائج البحث المباشر في مجلد Google Drive لصحائف الحالة.
CREATE TABLE IF NOT EXISTS sheet_drive_lookups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  files_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- صور الأخبار والمعلمين المرفوعة من لوحة الإدارة (تُحفظ Base64 داخل D1
-- لتبقى النسخة معتمدة على قاعدة واحدة فقط؛ أي صورة أقل من 4MB).
CREATE TABLE IF NOT EXISTS blobs (
  key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL
);
