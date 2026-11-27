#!/usr/bin/env node
// يحوّل ملف بيانات الموقع (qaria7-site-export JSON) إلى ملف seed.sql
// يُنفَّذ على قاعدة D1 مرة واحدة عند إعداد النسخة المستقلة:
//
//   node tools/export-to-seed.mjs site-data.json seed.sql
//   npm run db:seed
//
// ملف البيانات يُنزَّل من الموقع الأصلي: تبويب «الإدارة» ← قسم
// «نسخة الكود والترحيل» ← زر «تنزيل بيانات الموقع (JSON)».
// الصور داخل الملف بصيغة { dataBase64, mimeType } وتُزرع في جدول blobs.
// إن وردت صورة بمرجع { blobKey, url } فقط (لقطة خادم بلا بايتات) تُزرع
// الصفوف بدونها مع تنبيه مطبوع، ويمكن استكمالها لاحقاً من لوحة الإدارة.

import { readFileSync, writeFileSync } from "node:fs";

const [, , inPath = "site-data.json", outPath = "seed.sql"] = process.argv;
const data = JSON.parse(readFileSync(inPath, "utf8"));
if (data.format !== "qaria7-site-export") {
  console.error("هذا الملف ليس بصيغة qaria7-site-export");
  process.exit(1);
}

const q = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  return `'${String(v).replace(/'/g, "''")}'`;
};

const lines = [];
lines.push("-- بيانات موقع مدرسة قرية 7 الابتدائية — مولّدة من ملف تصدير الموقع");
lines.push(`-- تاريخ التصدير: ${data.exportedAt ?? ""}`);
lines.push("-- تُنفَّذ بعد schema.sql مرة واحدة:  npm run db:seed");
lines.push("");
lines.push("DELETE FROM settings;");
lines.push("DELETE FROM news;");
lines.push("DELETE FROM teachers;");
lines.push("DELETE FROM results;");
lines.push("DELETE FROM status_sheets;");
lines.push("DELETE FROM blobs;");
lines.push("");

const warnings = [];
const blobKeys = { news: new Map(), teachers: new Map() };

function imageKey(kind, item) {
  const ref = kind === "news" ? item.image : item.photo;
  if (!ref) return null;
  if (ref.dataBase64) {
    const ext = (ref.mimeType || "image/png").split("/")[1] || "png";
    const key = `${kind}/${item.id}.${ext}`;
    blobKeys[kind].set(key, ref);
    return key;
  }
  warnings.push(
    `صورة ${kind === "news" ? "الخبر" : "المعلم"} رقم ${item.id} وردت بمرجع فقط (${ref.blobKey ?? ref.url ?? "؟"}) بلا بايتات — زُرعت بدون صورة. نزّل ملف البيانات من لوحة إدارة الموقع الأصلي (يضمّن البايتات) وأعد التوليد لاستكمالها.`,
  );
  return null;
}

const s = data.settings ?? {};
const scales = {};
for (const sc of s.subjectScales ?? []) {
  scales[sc.key] = { max: sc.max, passMin: sc.passMin };
}
lines.push(
  "INSERT INTO settings (id, school_name, tagline, about_text, vision_text, mission_text, principal_name, address, phone, email, students_count, classes_count, teachers_count, founded_year, subject_scales) VALUES (" +
    [
      1,
      q(s.schoolName ?? "مدرسة قرية 7 الابتدائية"),
      q(s.tagline ?? ""),
      q(s.aboutText ?? ""),
      q(s.visionText ?? ""),
      q(s.missionText ?? ""),
      q(s.principalName ?? ""),
      q(s.address ?? ""),
      q(s.phone ?? ""),
      q(s.email ?? ""),
      q(s.studentsCount ?? null),
      q(s.classesCount ?? null),
      q(s.teachersCount ?? null),
      q(s.foundedYear ?? ""),
      q(JSON.stringify(scales)),
    ].join(", ") +
    ");",
);
lines.push("");

for (const n of data.news ?? []) {
  const key = imageKey("news", n);
  lines.push(
    "INSERT INTO news (id, title, body, news_date, image_blob_key, image_fit, image_zoom, image_pos_x, image_pos_y) VALUES (" +
      [
        n.id,
        q(n.title ?? ""),
        q(n.body ?? ""),
        q(n.newsDate ?? ""),
        q(key),
        q(n.imageFit ?? "cover"),
        n.imageZoom ?? 100,
        n.imagePosX ?? 50,
        n.imagePosY ?? 50,
      ].join(", ") +
      ");",
    );
}

for (const t of data.teachers ?? []) {
  const key = imageKey("teachers", t);
  lines.push(
    "INSERT INTO teachers (id, name, job_title, subject, qualification, image_blob_key, image_fit, image_zoom, image_pos_x, image_pos_y, sort_order) VALUES (" +
      [
        t.id,
        q(t.name ?? ""),
        q(t.jobTitle ?? ""),
        q(t.subject ?? ""),
        q(t.qualification ?? ""),
        q(key),
        q(t.imageFit ?? "cover"),
        t.imageZoom ?? 100,
        t.imagePosX ?? 50,
        t.imagePosY ?? 50,
        t.sortOrder ?? 0,
      ].join(", ") +
      ");",
    );
}

for (const r of data.results ?? []) {
  lines.push(
    "INSERT INTO results (id, student_name, seat_number, grade, term, arabic, math, english, science, social, religion, total, grade_label, outcome) VALUES (" +
      [
        r.id,
        q(r.studentName ?? ""),
        q(r.seatNumber ?? ""),
        q(r.grade ?? ""),
        q(r.term ?? ""),
        q(r.arabic ?? null),
        q(r.math ?? null),
        q(r.english ?? null),
        q(r.science ?? null),
        q(r.social ?? null),
        q(r.religion ?? null),
        q(r.total ?? null),
        q(r.gradeLabel ?? ""),
        q(r.outcome ?? ""),
      ].join(", ") +
      ");",
    );
}

for (const sh of data.statusSheets ?? []) {
  lines.push(
    "INSERT INTO status_sheets (id, teacher_name, code, national_id, job_title, subject, qualification, qualification_date, appointment_date, seniority_date, current_grade, grade_date, marital_status, address, phone, notes, pdf_url) VALUES (" +
      [
        sh.id,
        q(sh.teacherName ?? ""),
        q(sh.code ?? ""),
        q(sh.nationalId ?? ""),
        q(sh.jobTitle ?? ""),
        q(sh.subject ?? ""),
        q(sh.qualification ?? ""),
        q(sh.qualificationDate ?? ""),
        q(sh.appointmentDate ?? ""),
        q(sh.seniorityDate ?? ""),
        q(sh.currentGrade ?? ""),
        q(sh.gradeDate ?? ""),
        q(sh.maritalStatus ?? ""),
        q(sh.address ?? ""),
        q(sh.phone ?? ""),
        q(sh.notes ?? ""),
        q(sh.pdfUrl ?? ""),
      ].join(", ") +
      ");",
    );
}

for (const kind of ["news", "teachers"]) {
  for (const [key, ref] of blobKeys[kind]) {
    lines.push(
      `INSERT INTO blobs (key, content_type, data_base64) VALUES (${q(key)}, ${q(ref.mimeType)}, ${q(ref.dataBase64)});`,
    );
  }
}

writeFileSync(outPath, lines.join("\n") + "\n", "utf8");
console.log(
  `تم توليد ${outPath}: ${(data.news ?? []).length} خبر، ${(data.teachers ?? []).length} معلم، ${(data.results ?? []).length} نتيجة، ${(data.statusSheets ?? []).length} صحيفة حالة.`,
);
for (const w of warnings) console.warn("تنبيه: " + w);
