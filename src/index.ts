// موقع مدرسة قرية 7 الابتدائية — النسخة المستقلة على Cloudflare Workers.
//
// الـ Worker يقدّم الواجهة الثابتة من public/ ويشغّل واجهة الإجراءات
// POST /actions بنفس أسماء وحقول موقع Muse الأصلي، والبيانات في D1.
// كلمة مرور الإدارة سر في Cloudflare (ADMIN_PASSWORD) ولا تُكتب في الكود.

import {
  findSheetFileInDrive,
  googleConfigured,
  listSheetFolder,
  listSpreadsheetTabs,
  readSheetValues,
  type DriveFileRef,
  type GoogleEnv,
} from "./google";

interface Env extends GoogleEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  ADMIN_PASSWORD?: string;
}

type Row = Record<string, unknown>;

const SUBJECT_KEYS = [
  "arabic",
  "math",
  "english",
  "science",
  "social",
  "religion",
] as const;
type SubjectKey = (typeof SUBJECT_KEYS)[number];

const SUBJECT_LABELS: Record<SubjectKey, string> = {
  arabic: "اللغة العربية",
  math: "الرياضيات",
  english: "اللغة الإنجليزية",
  science: "العلوم",
  social: "الدراسات الاجتماعية",
  religion: "التربية الدينية",
};

const DRIVE_LOOKUP_TTL_MS = 10 * 60 * 1000;

class ActionError extends Error {}

function str(v: unknown, max: number, fallback = ""): string {
  if (typeof v !== "string") return fallback;
  return v.slice(0, max);
}

function optStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function optScore(v: unknown): number | null {
  const n = num(v);
  return n !== null && n >= 0 && n <= 1000 ? n : null;
}

function intIn(v: unknown, min: number, max: number, fallback: number): number {
  const n = num(v);
  if (n === null) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function requireAdmin(env: Env, args: Row) {
  if (
    typeof env.ADMIN_PASSWORD !== "string" ||
    env.ADMIN_PASSWORD === "" ||
    args.password !== env.ADMIN_PASSWORD
  ) {
    throw new ActionError("كلمة المرور غير صحيحة");
  }
}

/* ------------------------------ Scales ------------------------------ */

interface SubjectScale {
  key: string;
  max: number;
  passMin: number;
}

function parseSubjectScales(json: unknown): SubjectScale[] {
  let stored: Record<string, { max?: unknown; passMin?: unknown }> = {};
  try {
    const parsed: unknown = JSON.parse(typeof json === "string" ? json : "{}");
    if (typeof parsed === "object" && parsed !== null) {
      stored = parsed as typeof stored;
    }
  } catch {
    stored = {};
  }
  return SUBJECT_KEYS.map((key) => {
    const s = stored[key];
    const max =
      typeof s?.max === "number" && Number.isFinite(s.max) && s.max > 0
        ? s.max
        : 100;
    const passMin =
      typeof s?.passMin === "number" &&
      Number.isFinite(s.passMin) &&
      s.passMin > 0
        ? Math.min(s.passMin, max)
        : 0;
    return { key, max, passMin };
  });
}

function serializeSubjectScales(scales: SubjectScale[]): string {
  const out: Record<string, { max: number; passMin: number }> = {};
  for (const s of scales) out[s.key] = { max: s.max, passMin: s.passMin };
  return JSON.stringify(out);
}

function readScalesInput(v: unknown): SubjectScale[] | null {
  if (!Array.isArray(v) || v.length !== SUBJECT_KEYS.length) return null;
  const out: SubjectScale[] = [];
  for (const item of v) {
    const it = item as Row;
    const key = it.key;
    if (
      typeof key !== "string" ||
      !(SUBJECT_KEYS as readonly string[]).includes(key)
    ) {
      return null;
    }
    const max = num(it.max);
    const passMin = num(it.passMin);
    if (max === null || max < 1 || max > 1000) return null;
    if (passMin === null || passMin < 0 || passMin > 1000) return null;
    if (passMin > max) {
      throw new ActionError("الدرجة الصغرى لا يمكن أن تكون أكبر من الدرجة العظمى");
    }
    out.push({ key, max, passMin });
  }
  return out;
}

/* ------------------------------ Mapping ------------------------------ */

function mapSettings(r: Row) {
  return {
    schoolName: r.school_name,
    tagline: r.tagline,
    aboutText: r.about_text,
    visionText: r.vision_text,
    missionText: r.mission_text,
    principalName: r.principal_name,
    address: r.address,
    phone: r.phone,
    email: r.email,
    studentsCount: r.students_count,
    classesCount: r.classes_count,
    teachersCount: r.teachers_count,
    foundedYear: r.founded_year,
    subjectScales: parseSubjectScales(r.subject_scales),
  };
}

function blobUrl(key: unknown): string {
  return typeof key === "string" && key !== "" ? `/blobs/${key}` : "";
}

function mapNews(r: Row) {
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    newsDate: r.news_date,
    imageUrl: blobUrl(r.image_blob_key),
    imageFit: r.image_fit,
    imageZoom: r.image_zoom,
    imagePosX: r.image_pos_x,
    imagePosY: r.image_pos_y,
  };
}

function mapTeacher(r: Row) {
  return {
    id: r.id,
    name: r.name,
    jobTitle: r.job_title,
    subject: r.subject,
    qualification: r.qualification,
    photoUrl: blobUrl(r.image_blob_key),
    imageFit: r.image_fit,
    imageZoom: r.image_zoom,
    imagePosX: r.image_pos_x,
    imagePosY: r.image_pos_y,
    sortOrder: r.sort_order,
  };
}

function mapResult(r: Row) {
  return {
    id: r.id,
    studentName: r.student_name,
    seatNumber: r.seat_number,
    grade: r.grade,
    term: r.term,
    arabic: r.arabic,
    math: r.math,
    english: r.english,
    science: r.science,
    social: r.social,
    religion: r.religion,
    total: r.total,
    gradeLabel: r.grade_label,
    outcome: r.outcome,
  };
}

function mapSheet(r: Row) {
  return {
    id: r.id,
    teacherName: r.teacher_name,
    code: r.code,
    nationalId: r.national_id,
    jobTitle: r.job_title,
    subject: r.subject,
    qualification: r.qualification,
    qualificationDate: r.qualification_date,
    appointmentDate: r.appointment_date,
    seniorityDate: r.seniority_date,
    currentGrade: r.current_grade,
    gradeDate: r.grade_date,
    maritalStatus: r.marital_status,
    address: r.address,
    phone: r.phone,
    notes: r.notes,
    pdfUrl: r.pdf_url,
  };
}

async function getSettingsRow(env: Env): Promise<Row> {
  const existing = await env.DB.prepare(
    "SELECT * FROM settings LIMIT 1",
  ).first<Row>();
  if (existing) return existing;
  await env.DB.prepare("INSERT INTO settings (id) VALUES (1)").run();
  const created = await env.DB.prepare(
    "SELECT * FROM settings LIMIT 1",
  ).first<Row>();
  if (!created) throw new ActionError("تعذر تحميل بيانات المدرسة");
  return created;
}

/* ------------------------------ Images ------------------------------ */

interface ImageUpload {
  dataBase64: string;
  mimeType: string;
}

function readImageUpload(v: unknown): ImageUpload | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Row;
  if (
    typeof o.dataBase64 !== "string" ||
    o.dataBase64.length < 1 ||
    o.dataBase64.length > 5_600_000 ||
    typeof o.mimeType !== "string" ||
    !/^image\/(jpeg|png|webp|gif)$/.test(o.mimeType)
  ) {
    return null;
  }
  return { dataBase64: o.dataBase64, mimeType: o.mimeType };
}

function frameValues(args: Row) {
  return {
    imageFit: ["cover", "contain", "fill"].includes(String(args.imageFit))
      ? String(args.imageFit)
      : "cover",
    imageZoom: intIn(args.imageZoom, 50, 200, 100),
    imagePosX: intIn(args.imagePosX, 0, 100, 50),
    imagePosY: intIn(args.imagePosY, 0, 100, 50),
  };
}

async function resolveImageKey(
  env: Env,
  prefix: string,
  currentKey: string | null,
  upload: ImageUpload | null,
  remove: boolean,
): Promise<string | null> {
  if (upload) {
    const ext = upload.mimeType.split("/")[1] ?? "bin";
    const key = `${prefix}/${Date.now()}.${ext}`;
    await env.DB.prepare(
      "INSERT OR REPLACE INTO blobs (key, content_type, data_base64) VALUES (?, ?, ?)",
    )
      .bind(key, upload.mimeType, upload.dataBase64)
      .run();
    if (currentKey && currentKey !== key) {
      await env.DB.prepare("DELETE FROM blobs WHERE key = ?")
        .bind(currentKey)
        .run();
    }
    return key;
  }
  if (remove) {
    if (currentKey) {
      await env.DB.prepare("DELETE FROM blobs WHERE key = ?")
        .bind(currentKey)
        .run();
    }
    return null;
  }
  return currentKey;
}

/* ------------------------------ Actions ------------------------------ */

async function getSiteData(env: Env) {
  const settingsRow = await getSettingsRow(env);
  const news = await env.DB.prepare(
    "SELECT * FROM news ORDER BY id DESC LIMIT 200",
  ).all<Row>();
  const teachers = await env.DB.prepare(
    "SELECT * FROM teachers ORDER BY sort_order ASC, id ASC LIMIT 300",
  ).all<Row>();
  const results = await env.DB.prepare(
    "SELECT * FROM results ORDER BY grade ASC, seat_number ASC LIMIT 2000",
  ).all<Row>();
  return {
    settings: mapSettings(settingsRow),
    news: news.results.map(mapNews),
    teachers: teachers.results.map(mapTeacher),
    results: results.results.map(mapResult),
  };
}

async function getSheets(env: Env) {
  const rows = await env.DB.prepare(
    "SELECT * FROM status_sheets ORDER BY teacher_name ASC LIMIT 500",
  ).all<Row>();
  return { sheets: rows.results.map(mapSheet) };
}

function parseDriveFiles(json: string): DriveFileRef[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is DriveFileRef =>
        typeof f === "object" &&
        f !== null &&
        typeof (f as DriveFileRef).name === "string" &&
        typeof (f as DriveFileRef).webViewLink === "string",
    );
  } catch {
    return [];
  }
}

async function saveDriveLookup(
  env: Env,
  code: string,
  files: DriveFileRef[],
) {
  const filesJson = JSON.stringify(
    files.map((f) => ({ name: f.name, webViewLink: f.webViewLink })),
  );
  const existing = await env.DB.prepare(
    "SELECT id FROM sheet_drive_lookups WHERE code = ? LIMIT 1",
  )
    .bind(code)
    .first<{ id: number }>();
  if (existing) {
    await env.DB.prepare(
      "UPDATE sheet_drive_lookups SET files_json = ?, updated_at = ? WHERE id = ?",
    )
      .bind(filesJson, Date.now(), existing.id)
      .run();
  } else {
    await env.DB.prepare(
      "INSERT INTO sheet_drive_lookups (code, files_json, updated_at) VALUES (?, ?, ?)",
    )
      .bind(code, filesJson, Date.now())
      .run();
  }
}

async function findSheet(env: Env, args: Row) {
  const code = str(args.code, 20).trim();
  if (!/^\d{7}$/.test(code)) {
    throw new ActionError("الكود يجب أن يتكون من 7 أرقام");
  }
  const rows = await env.DB.prepare(
    "SELECT * FROM status_sheets WHERE code = ? ORDER BY id ASC LIMIT 10",
  )
    .bind(code)
    .all<Row>();
  const matches = rows.results.map(mapSheet);
  const sheet = matches[0] ?? null;
  if (matches.some((m) => String(m.pdfUrl).trim() !== "")) {
    return { sheet, matches, searching: false };
  }

  const cache = await env.DB.prepare(
    "SELECT * FROM sheet_drive_lookups WHERE code = ? ORDER BY updated_at DESC LIMIT 1",
  )
    .bind(code)
    .first<Row>();
  const cacheFresh =
    cache != null &&
    Date.now() - Number(cache.updated_at ?? 0) < DRIVE_LOOKUP_TTL_MS;

  const buildDriveMatches = (files: DriveFileRef[]) =>
    files.map((f, i) => ({
      id: -(i + 1),
      teacherName: sheet?.teacherName ?? "",
      code,
      nationalId: "",
      jobTitle: sheet?.jobTitle ?? "",
      subject: sheet?.subject ?? "",
      qualification: "",
      qualificationDate: "",
      appointmentDate: "",
      seniorityDate: "",
      currentGrade: "",
      gradeDate: "",
      maritalStatus: "",
      address: "",
      phone: "",
      notes: "",
      pdfUrl: f.webViewLink,
    }));

  if (cacheFresh) {
    const files = parseDriveFiles(String(cache.files_json ?? "[]"));
    if (files.length === 0) return { sheet, matches, searching: false };
    const driveMatches = buildDriveMatches(files);
    return {
      sheet: sheet ?? driveMatches[0] ?? null,
      matches: [...matches, ...driveMatches],
      searching: false,
    };
  }

  // لا توجد نتيجة محفوظة ولا كاش حديث: ابحث في مجلد Drive مباشرة بحساب
  // الخدمة إن كان مضبوطاً، وخزّن النتيجة في الكاش للمرات التالية.
  if (googleConfigured(env)) {
    try {
      const files = await findSheetFileInDrive(env, code);
      await saveDriveLookup(env, code, files);
      if (files.length === 0) return { sheet, matches, searching: false };
      const driveMatches = buildDriveMatches(files);
      return {
        sheet: sheet ?? driveMatches[0] ?? null,
        matches: [...matches, ...driveMatches],
        searching: false,
      };
    } catch {
      return { sheet, matches, searching: false };
    }
  }
  return { sheet, matches, searching: false };
}

/* --------------------------- Drive/Sheets sync --------------------------- */

function readDriveFileList(v: unknown): DriveFileRef[] {
  if (!Array.isArray(v)) return [];
  const out: DriveFileRef[] = [];
  for (const item of v.slice(0, 1000)) {
    const it = item as Row;
    if (
      typeof it.name === "string" &&
      typeof it.webViewLink === "string" &&
      /^https:\/\/drive\.google\.com\//.test(it.webViewLink)
    ) {
      out.push({ name: it.name.slice(0, 300), webViewLink: it.webViewLink });
    }
  }
  return out;
}

async function applySheetFolderSync(env: Env, files: DriveFileRef[]) {
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  for (const f of files) {
    const m = /^(\d{7})\.pdf$/i.exec(f.name.trim());
    if (!m) {
      skipped++;
      continue;
    }
    const code = m[1] ?? "";
    const sameCode = await env.DB.prepare(
      "SELECT * FROM status_sheets WHERE code = ? LIMIT 50",
    )
      .bind(code)
      .all<Row>();
    if (sameCode.results.some((s) => s.pdf_url === f.webViewLink)) {
      skipped++;
      continue;
    }
    const blank = sameCode.results.find((s) => s.pdf_url === "");
    if (blank) {
      await env.DB.prepare(
        "UPDATE status_sheets SET pdf_url = ? WHERE id = ?",
      )
        .bind(f.webViewLink, blank.id)
        .run();
      updated++;
      continue;
    }
    await env.DB.prepare(
      "INSERT INTO status_sheets (teacher_name, code, pdf_url, created_at) VALUES ('', ?, ?, ?)",
    )
      .bind(code, f.webViewLink, Date.now())
      .run();
    imported++;
  }
  return { imported, updated, skipped };
}

interface ResultInput {
  studentName: string;
  seatNumber: string;
  grade: string;
  term: string;
  arabic: number | null;
  math: number | null;
  english: number | null;
  science: number | null;
  social: number | null;
  religion: number | null;
  total: number | null;
  gradeLabel: string;
  outcome: string;
}

function readResultRow(v: unknown): ResultInput | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Row;
  const studentName = str(r.studentName, 120).trim();
  const seatNumber = str(r.seatNumber, 40).trim();
  if (!studentName || !seatNumber) return null;
  return {
    studentName,
    seatNumber,
    grade: optStr(r.grade, 60),
    term: optStr(r.term, 60),
    arabic: optScore(r.arabic),
    math: optScore(r.math),
    english: optScore(r.english),
    science: optScore(r.science),
    social: optScore(r.social),
    religion: optScore(r.religion),
    total:
      typeof r.total === "number" && Number.isFinite(r.total) &&
      r.total >= 0 && r.total <= 10000
        ? r.total
        : null,
    gradeLabel: optStr(r.gradeLabel, 60),
    outcome: optStr(r.outcome, 60),
  };
}

async function insertResult(env: Env, r: ResultInput) {
  await env.DB.prepare(
    `INSERT INTO results (student_name, seat_number, grade, term, arabic, math, english, science, social, religion, total, grade_label, outcome, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      r.studentName,
      r.seatNumber,
      r.grade,
      r.term,
      r.arabic,
      r.math,
      r.english,
      r.science,
      r.social,
      r.religion,
      r.total,
      r.gradeLabel,
      r.outcome,
      Date.now(),
    )
    .run();
}

// يقرأ ورقة «النتائج» من جدول قاعدة البيانات ويطابق الأعمدة بأسماء عناوينها.
async function fetchResultsFromGoogleSheet(env: Env): Promise<{
  rows: ResultInput[];
  scales: SubjectScale[] | null;
}> {
  const values = await readSheetValues(env, "النتائج!A1:Z5000");
  const header = (values[0] ?? []).map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);
  const col = {
    seatNumber: idx("رقم الجلوس"),
    studentName: idx("اسم الطالب"),
    grade: idx("الصف"),
    term: idx("الفصل الدراسي"),
    arabic: idx("اللغة العربية"),
    math: idx("الرياضيات"),
    english: idx("اللغة الإنجليزية"),
    science: idx("العلوم"),
    social: idx("الدراسات الاجتماعية"),
    religion: idx("التربية الدينية"),
    total: idx("المجموع الكلي"),
    gradeLabel: idx("التقدير"),
    outcome: idx("النتيجة"),
  };
  if (col.outcome < 0) {
    for (const alias of [
      "النتيجة النهائية",
      "نتيجة الطالب",
      "حالة الطالب",
      "الحالة",
      "ناجح / دور ثان / راسب",
    ]) {
      const i = idx(alias);
      if (i >= 0) {
        col.outcome = i;
        break;
      }
    }
  }
  if (col.outcome < 0) {
    for (let i = header.length - 1; i >= 0; i--) {
      if (!Object.values(col).includes(i)) {
        col.outcome = i;
        break;
      }
    }
  }
  const cell = (cells: string[], i: number): string =>
    i >= 0 ? (cells[i] ?? "").trim() : "";
  const numCell = (cells: string[], i: number): number | null => {
    const t = cell(cells, i);
    if (t === "") return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  const rows: ResultInput[] = [];
  for (const cells of values.slice(1)) {
    const studentName = cell(cells, col.studentName);
    const seatNumber = cell(cells, col.seatNumber);
    if (!studentName || !seatNumber) continue;
    const scores = {
      arabic: numCell(cells, col.arabic),
      math: numCell(cells, col.math),
      english: numCell(cells, col.english),
      science: numCell(cells, col.science),
      social: numCell(cells, col.social),
      religion: numCell(cells, col.religion),
    };
    let total = numCell(cells, col.total);
    if (total === null) {
      const entered = Object.values(scores).filter((v) => v !== null);
      total = entered.length
        ? entered.reduce((a, b) => a + (b ?? 0), 0)
        : null;
    }
    rows.push({
      studentName,
      seatNumber,
      grade: cell(cells, col.grade),
      term: cell(cells, col.term),
      ...scores,
      total,
      gradeLabel: cell(cells, col.gradeLabel),
      outcome: cell(cells, col.outcome),
    });
  }

  let scales: SubjectScale[] | null = null;
  const tabs = await listSpreadsheetTabs(env);
  if (tabs.includes("الدرجات العظمى والصغرى")) {
    const sv = await readSheetValues(env, "الدرجات العظمى والصغرى!A1:Z100");
    const sheader = (sv[0] ?? []).map((h) => h.trim());
    const nameI = sheader.indexOf("المادة");
    const maxI = sheader.indexOf("الدرجة العظمى");
    const minI = sheader.indexOf("الدرجة الصغرى");
    if (nameI >= 0 && maxI >= 0) {
      const byLabel = new Map<string, { max: number; passMin: number }>();
      for (const cells of sv.slice(1)) {
        const label = (cells[nameI] ?? "").trim();
        if (!label) continue;
        const maxN = Number(cells[maxI]);
        const minRaw = minI >= 0 ? (cells[minI] ?? "") : "";
        const minN = minRaw === "" ? 0 : Number(minRaw);
        byLabel.set(label, {
          max: Number.isFinite(maxN) && maxN > 0 ? maxN : 100,
          passMin: Number.isFinite(minN) && minN > 0 ? minN : 0,
        });
      }
      if (byLabel.size > 0) {
        scales = SUBJECT_KEYS.map((key) => {
          const found = byLabel.get(SUBJECT_LABELS[key]);
          const max = found?.max ?? 100;
          return {
            key,
            max,
            passMin: Math.min(found?.passMin ?? 0, max),
          };
        });
      }
    }
  }
  return { rows, scales };
}

async function applyResultsSync(
  env: Env,
  rows: ResultInput[],
  scales: SubjectScale[] | null,
) {
  await env.DB.prepare("DELETE FROM results").run();
  for (const r of rows) await insertResult(env, r);
  if (scales) {
    const settingsRow = await getSettingsRow(env);
    await env.DB.prepare("UPDATE settings SET subject_scales = ? WHERE id = ?")
      .bind(serializeSubjectScales(scales), settingsRow.id)
      .run();
  }
  return { imported: rows.length };
}

/* ------------------------------ Dispatch ------------------------------ */

async function dispatch(
  env: Env,
  action: string,
  args: Row,
): Promise<unknown> {
  switch (action) {
    case "getSiteData":
      return await getSiteData(env);

    case "adminLogin":
      return {
        ok:
          typeof env.ADMIN_PASSWORD === "string" &&
          env.ADMIN_PASSWORD !== "" &&
          args.password === env.ADMIN_PASSWORD,
      };

    case "getSheets":
      requireAdmin(env, args);
      return await getSheets(env);

    case "findSheet":
      return await findSheet(env, args);

    case "reportSheetDriveFiles": {
      requireAdmin(env, args);
      const code = str(args.code, 20).trim();
      if (!/^\d{7}$/.test(code)) {
        throw new ActionError("الكود يجب أن يتكون من 7 أرقام");
      }
      const files = readDriveFileList(args.files);
      await saveDriveLookup(env, code, files);
      return { saved: files.length };
    }

    case "syncSheetDriveFolder": {
      requireAdmin(env, args);
      const files = readDriveFileList(args.files);
      if (files.length === 0) {
        throw new ActionError("لم تصل أي ملفات صالحة للمزامنة");
      }
      return await applySheetFolderSync(env, files);
    }

    case "refreshSheetPdfs": {
      requireAdmin(env, args);
      if (!googleConfigured(env)) {
        throw new ActionError(
          "ربط Google غير مضبوط في هذه النسخة بعد: أضف سر GOOGLE_SERVICE_ACCOUNT_JSON في Cloudflare أولاً (انظر README).",
        );
      }
      const files = await listSheetFolder(env);
      await applySheetFolderSync(env, files);
      return { started: true };
    }

    case "refreshResults": {
      requireAdmin(env, args);
      if (!googleConfigured(env)) {
        throw new ActionError(
          "ربط Google غير مضبوط في هذه النسخة بعد: أضف سر GOOGLE_SERVICE_ACCOUNT_JSON في Cloudflare أولاً (انظر README).",
        );
      }
      const { rows, scales } = await fetchResultsFromGoogleSheet(env);
      await applyResultsSync(env, rows, scales);
      return { started: true };
    }

    case "saveSettings": {
      requireAdmin(env, args);
      const settingsRow = await getSettingsRow(env);
      const count = (v: unknown) =>
        typeof v === "number" && Number.isFinite(v)
          ? Math.min(1_000_000, Math.max(0, Math.trunc(v)))
          : null;
      await env.DB.prepare(
        `UPDATE settings SET school_name = ?, tagline = ?, about_text = ?, vision_text = ?, mission_text = ?, principal_name = ?, address = ?, phone = ?, email = ?, students_count = ?, classes_count = ?, teachers_count = ?, founded_year = ? WHERE id = ?`,
      )
        .bind(
          str(args.schoolName, 120, "مدرسة قرية 7 الابتدائية"),
          optStr(args.tagline, 200),
          optStr(args.aboutText, 6000),
          optStr(args.visionText, 3000),
          optStr(args.missionText, 3000),
          optStr(args.principalName, 120),
          optStr(args.address, 300),
          optStr(args.phone, 60),
          optStr(args.email, 120),
          count(args.studentsCount),
          count(args.classesCount),
          count(args.teachersCount),
          optStr(args.foundedYear, 20),
          settingsRow.id,
        )
        .run();
      return { ok: true };
    }

    case "saveSubjectScales": {
      requireAdmin(env, args);
      const scales = readScalesInput(args.scales);
      if (!scales) throw new ActionError("بيانات الدرجات غير صحيحة");
      const settingsRow = await getSettingsRow(env);
      await env.DB.prepare(
        "UPDATE settings SET subject_scales = ? WHERE id = ?",
      )
        .bind(serializeSubjectScales(scales), settingsRow.id)
        .run();
      return { ok: true };
    }

    case "saveNews": {
      requireAdmin(env, args);
      const title = str(args.title, 200).trim();
      if (!title) throw new ActionError("اكتب عنوان الخبر أولاً");
      const id = typeof args.id === "number" ? args.id : null;
      let currentKey: string | null = null;
      if (id !== null) {
        const existing = await env.DB.prepare(
          "SELECT image_blob_key FROM news WHERE id = ?",
        )
          .bind(id)
          .first<{ image_blob_key: string | null }>();
        currentKey = existing?.image_blob_key ?? null;
      }
      const imageBlobKey = await resolveImageKey(
        env,
        "news",
        currentKey,
        readImageUpload(args.image),
        args.removeImage === true,
      );
      const frame = frameValues(args);
      if (id !== null) {
        await env.DB.prepare(
          "UPDATE news SET title = ?, body = ?, news_date = ?, image_blob_key = ?, image_fit = ?, image_zoom = ?, image_pos_x = ?, image_pos_y = ? WHERE id = ?",
        )
          .bind(
            title,
            optStr(args.body, 8000),
            optStr(args.newsDate, 20),
            imageBlobKey,
            frame.imageFit,
            frame.imageZoom,
            frame.imagePosX,
            frame.imagePosY,
            id,
          )
          .run();
        return { id };
      }
      const inserted = await env.DB.prepare(
        "INSERT INTO news (title, body, news_date, image_blob_key, image_fit, image_zoom, image_pos_x, image_pos_y, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      )
        .bind(
          title,
          optStr(args.body, 8000),
          optStr(args.newsDate, 20),
          imageBlobKey,
          frame.imageFit,
          frame.imageZoom,
          frame.imagePosX,
          frame.imagePosY,
          Date.now(),
        )
        .first<{ id: number }>();
      if (!inserted) throw new ActionError("تعذر حفظ الخبر");
      return { id: inserted.id };
    }

    case "deleteNews": {
      requireAdmin(env, args);
      const id = typeof args.id === "number" ? args.id : 0;
      const existing = await env.DB.prepare(
        "SELECT image_blob_key FROM news WHERE id = ?",
      )
        .bind(id)
        .first<{ image_blob_key: string | null }>();
      await env.DB.prepare("DELETE FROM news WHERE id = ?").bind(id).run();
      if (existing?.image_blob_key) {
        await env.DB.prepare("DELETE FROM blobs WHERE key = ?")
          .bind(existing.image_blob_key)
          .run();
      }
      return { ok: true };
    }

    case "saveTeacher": {
      requireAdmin(env, args);
      const name = str(args.name, 120).trim();
      if (!name) throw new ActionError("اكتب اسم المعلم أولاً");
      const id = typeof args.id === "number" ? args.id : null;
      let currentKey: string | null = null;
      if (id !== null) {
        const existing = await env.DB.prepare(
          "SELECT image_blob_key FROM teachers WHERE id = ?",
        )
          .bind(id)
          .first<{ image_blob_key: string | null }>();
        currentKey = existing?.image_blob_key ?? null;
      }
      const imageBlobKey = await resolveImageKey(
        env,
        "teachers",
        currentKey,
        readImageUpload(args.photo),
        args.removePhoto === true,
      );
      const frame = frameValues(args);
      const sortOrder = intIn(args.sortOrder, 0, 9999, 0);
      const values = [
        name,
        optStr(args.jobTitle, 120),
        optStr(args.subject, 120),
        optStr(args.qualification, 200),
        imageBlobKey,
        frame.imageFit,
        frame.imageZoom,
        frame.imagePosX,
        frame.imagePosY,
        sortOrder,
      ];
      if (id !== null) {
        await env.DB.prepare(
          "UPDATE teachers SET name = ?, job_title = ?, subject = ?, qualification = ?, image_blob_key = ?, image_fit = ?, image_zoom = ?, image_pos_x = ?, image_pos_y = ?, sort_order = ? WHERE id = ?",
        )
          .bind(...values, id)
          .run();
        return { id };
      }
      const inserted = await env.DB.prepare(
        "INSERT INTO teachers (name, job_title, subject, qualification, image_blob_key, image_fit, image_zoom, image_pos_x, image_pos_y, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      )
        .bind(...values, Date.now())
        .first<{ id: number }>();
      if (!inserted) throw new ActionError("تعذر حفظ بيانات المعلم");
      return { id: inserted.id };
    }

    case "deleteTeacher": {
      requireAdmin(env, args);
      const id = typeof args.id === "number" ? args.id : 0;
      const existing = await env.DB.prepare(
        "SELECT image_blob_key FROM teachers WHERE id = ?",
      )
        .bind(id)
        .first<{ image_blob_key: string | null }>();
      await env.DB.prepare("DELETE FROM teachers WHERE id = ?")
        .bind(id)
        .run();
      if (existing?.image_blob_key) {
        await env.DB.prepare("DELETE FROM blobs WHERE key = ?")
          .bind(existing.image_blob_key)
          .run();
      }
      return { ok: true };
    }

    case "saveResult": {
      requireAdmin(env, args);
      const row = readResultRow(args);
      if (!row) {
        throw new ActionError("اكتب اسم الطالب ورقم الجلوس أولاً");
      }
      const id = typeof args.id === "number" ? args.id : null;
      if (id !== null) {
        await env.DB.prepare(
          `UPDATE results SET student_name = ?, seat_number = ?, grade = ?, term = ?, arabic = ?, math = ?, english = ?, science = ?, social = ?, religion = ?, total = ?, grade_label = ?, outcome = ? WHERE id = ?`,
        )
          .bind(
            row.studentName,
            row.seatNumber,
            row.grade,
            row.term,
            row.arabic,
            row.math,
            row.english,
            row.science,
            row.social,
            row.religion,
            row.total,
            row.gradeLabel,
            row.outcome,
            id,
          )
          .run();
        return { id };
      }
      const inserted = await env.DB.prepare(
        `INSERT INTO results (student_name, seat_number, grade, term, arabic, math, english, science, social, religion, total, grade_label, outcome, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
        .bind(
          row.studentName,
          row.seatNumber,
          row.grade,
          row.term,
          row.arabic,
          row.math,
          row.english,
          row.science,
          row.social,
          row.religion,
          row.total,
          row.gradeLabel,
          row.outcome,
          Date.now(),
        )
        .first<{ id: number }>();
      if (!inserted) throw new ActionError("تعذر حفظ النتيجة");
      return { id: inserted.id };
    }

    case "deleteResult": {
      requireAdmin(env, args);
      const id = typeof args.id === "number" ? args.id : 0;
      await env.DB.prepare("DELETE FROM results WHERE id = ?")
        .bind(id)
        .run();
      return { ok: true };
    }

    case "importResults": {
      requireAdmin(env, args);
      if (!Array.isArray(args.rows)) {
        throw new ActionError("لا توجد صفوف للاستيراد");
      }
      let imported = 0;
      for (const item of args.rows.slice(0, 2000)) {
        const row = readResultRow(item);
        if (!row) continue;
        await insertResult(env, row);
        imported++;
      }
      if (imported === 0) {
        throw new ActionError("لا توجد صفوف صالحة للاستيراد");
      }
      return { imported };
    }

    case "syncResultsFromSheet": {
      requireAdmin(env, args);
      if (!Array.isArray(args.rows)) {
        throw new ActionError("لا توجد صفوف للمزامنة");
      }
      const scales = args.scales === undefined
        ? null
        : readScalesInput(args.scales);
      if (args.scales !== undefined && !scales) {
        throw new ActionError("بيانات الدرجات غير صحيحة");
      }
      const rows: ResultInput[] = [];
      for (const item of args.rows.slice(0, 2000)) {
        const row = readResultRow(item);
        if (row) rows.push(row);
      }
      return await applyResultsSync(env, rows, scales);
    }

    case "saveSheet": {
      requireAdmin(env, args);
      const teacherName = str(args.teacherName, 120).trim();
      if (!teacherName) throw new ActionError("اكتب اسم المعلم أولاً");
      const code = optStr(args.code, 20).trim();
      if (code !== "" && !/^\d{7}$/.test(code)) {
        throw new ActionError("الكود يجب أن يتكون من 7 أرقام");
      }
      const values = [
        teacherName,
        code,
        optStr(args.nationalId, 30),
        optStr(args.jobTitle, 120),
        optStr(args.subject, 120),
        optStr(args.qualification, 200),
        optStr(args.qualificationDate, 20),
        optStr(args.appointmentDate, 20),
        optStr(args.seniorityDate, 20),
        optStr(args.currentGrade, 80),
        optStr(args.gradeDate, 20),
        optStr(args.maritalStatus, 60),
        optStr(args.address, 300),
        optStr(args.phone, 40),
        optStr(args.notes, 2000),
        optStr(args.pdfUrl, 1000),
      ];
      const id = typeof args.id === "number" ? args.id : null;
      if (id !== null) {
        await env.DB.prepare(
          `UPDATE status_sheets SET teacher_name = ?, code = ?, national_id = ?, job_title = ?, subject = ?, qualification = ?, qualification_date = ?, appointment_date = ?, seniority_date = ?, current_grade = ?, grade_date = ?, marital_status = ?, address = ?, phone = ?, notes = ?, pdf_url = ? WHERE id = ?`,
        )
          .bind(...values, id)
          .run();
        return { id };
      }
      const inserted = await env.DB.prepare(
        `INSERT INTO status_sheets (teacher_name, code, national_id, job_title, subject, qualification, qualification_date, appointment_date, seniority_date, current_grade, grade_date, marital_status, address, phone, notes, pdf_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
        .bind(...values, Date.now())
        .first<{ id: number }>();
      if (!inserted) throw new ActionError("تعذر حفظ صحيفة الحالة");
      return { id: inserted.id };
    }

    case "deleteSheet": {
      requireAdmin(env, args);
      const id = typeof args.id === "number" ? args.id : 0;
      await env.DB.prepare("DELETE FROM status_sheets WHERE id = ?")
        .bind(id)
        .run();
      return { ok: true };
    }

    case "importSheetPdfLinks": {
      requireAdmin(env, args);
      if (!Array.isArray(args.rows)) {
        throw new ActionError("لا توجد صفوف للاستيراد");
      }
      let imported = 0;
      let updated = 0;
      let skipped = 0;
      for (const item of args.rows.slice(0, 1000)) {
        const r = item as Row;
        const code = optStr(r.code, 20).trim();
        const pdfUrl = optStr(r.pdfUrl, 1000).trim();
        if (
          !/^\d{7}$/.test(code) ||
          !/^https:\/\/drive\.google\.com\//.test(pdfUrl)
        ) {
          skipped++;
          continue;
        }
        const sameCode = await env.DB.prepare(
          "SELECT * FROM status_sheets WHERE code = ? LIMIT 50",
        )
          .bind(code)
          .all<Row>();
        if (sameCode.results.some((s) => s.pdf_url === pdfUrl)) {
          skipped++;
          continue;
        }
        const blank = sameCode.results.find((s) => s.pdf_url === "");
        if (blank) {
          await env.DB.prepare(
            "UPDATE status_sheets SET pdf_url = ?, teacher_name = ?, job_title = ?, subject = ?, notes = ? WHERE id = ?",
          )
            .bind(
              pdfUrl,
              String(blank.teacher_name) || optStr(r.teacherName, 120),
              String(blank.job_title) || optStr(r.jobTitle, 120),
              String(blank.subject) || optStr(r.subject, 120),
              String(blank.notes) || optStr(r.notes, 2000),
              blank.id,
            )
            .run();
          updated++;
          continue;
        }
        await env.DB.prepare(
          "INSERT INTO status_sheets (teacher_name, code, job_title, subject, pdf_url, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
          .bind(
            optStr(r.teacherName, 120),
            code,
            optStr(r.jobTitle, 120),
            optStr(r.subject, 120),
            pdfUrl,
            optStr(r.notes, 2000),
            Date.now(),
          )
          .run();
        imported++;
      }
      return { imported, updated, skipped };
    }

    case "exportSiteData": {
      requireAdmin(env, args);
      const site = await getSiteData(env);
      const sheets = await getSheets(env);
      const newsRows = await env.DB.prepare(
        "SELECT * FROM news ORDER BY id DESC LIMIT 1000",
      ).all<Row>();
      const teacherRows = await env.DB.prepare(
        "SELECT * FROM teachers ORDER BY sort_order ASC, id ASC LIMIT 1000",
      ).all<Row>();
      const imageRef = (key: unknown) =>
        typeof key === "string" && key !== ""
          ? { blobKey: key, url: `/blobs/${key}` }
          : null;
      return {
        format: "qaria7-site-export",
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: site.settings,
        news: newsRows.results.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          newsDate: r.news_date,
          image: imageRef(r.image_blob_key),
          imageFit: r.image_fit,
          imageZoom: r.image_zoom,
          imagePosX: r.image_pos_x,
          imagePosY: r.image_pos_y,
        })),
        teachers: teacherRows.results.map((r) => ({
          id: r.id,
          name: r.name,
          jobTitle: r.job_title,
          subject: r.subject,
          qualification: r.qualification,
          photo: imageRef(r.image_blob_key),
          imageFit: r.image_fit,
          imageZoom: r.image_zoom,
          imagePosX: r.image_pos_x,
          imagePosY: r.image_pos_y,
          sortOrder: r.sort_order,
        })),
        results: site.results,
        statusSheets: sheets.sheets,
      };
    }

    default:
      throw new ActionError("إجراء غير معروف");
  }
}

/* ------------------------------ HTTP ------------------------------ */

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/actions" && request.method === "POST") {
      try {
        const body = (await request.json()) as {
          action?: unknown;
          args?: unknown;
        };
        const action = typeof body.action === "string" ? body.action : "";
        const args =
          typeof body.args === "object" && body.args !== null
            ? (body.args as Row)
            : {};
        const data = await dispatch(env, action, args);
        return Response.json({ ok: true, data });
      } catch (e) {
        const message =
          e instanceof ActionError
            ? e.message
            : "حدث خطأ في الخادم، حاول مرة أخرى";
        return Response.json({ ok: false, error: message }, { status: 400 });
      }
    }

    if (url.pathname.startsWith("/blobs/") && request.method === "GET") {
      const key = decodeURIComponent(url.pathname.slice("/blobs/".length));
      const row = await env.DB.prepare(
        "SELECT content_type, data_base64 FROM blobs WHERE key = ?",
      )
        .bind(key)
        .first<{ content_type: string; data_base64: string }>();
      if (!row) return new Response("Not found", { status: 404 });
      return new Response(base64ToBytes(row.data_base64), {
        headers: {
          "Content-Type": row.content_type,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }

    return await env.ASSETS.fetch(request);
  },
};
