"use strict";
/* موقع مدرسة قرية 7 الابتدائية — واجهة النسخة المستقلة على Cloudflare.
   نفس تبويبات ووظائف الموقع الأصلي، وتتصل بإجراءات الخادم عبر POST /actions. */

/* ------------------------------ Helpers ------------------------------ */

const $main = document.getElementById("main");
const $tabs = document.getElementById("tabs");
const $notice = document.getElementById("notice");

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function showNotice(msg) {
  $notice.textContent = msg;
  $notice.hidden = false;
  clearTimeout(showNotice._t);
  showNotice._t = setTimeout(() => ($notice.hidden = true), 6000);
}

async function api(action, args = {}) {
  const res = await fetch("./actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const json = await res.json().catch(() => null);
  if (!json || json.ok !== true) {
    throw new Error(
      json && typeof json.error === "string"
        ? json.error
        : "حدث خطأ، حاول مرة أخرى",
    );
  }
  return json.data;
}

const SUBJECTS = [
  { key: "arabic", label: "اللغة العربية", color: "#15803d", soft: "#dcfce7" },
  { key: "math", label: "الرياضيات", color: "#1d4ed8", soft: "#dbeafe" },
  { key: "english", label: "اللغة الإنجليزية", color: "#b45309", soft: "#fef3c7" },
  { key: "science", label: "العلوم", color: "#0f766e", soft: "#ccfbf1" },
  { key: "social", label: "الدراسات الاجتماعية", color: "#b4532a", soft: "#ffedd5" },
  { key: "religion", label: "التربية الدينية", color: "#6d28d9", soft: "#ede9fe" },
];

function scaleFor(scales, key) {
  return (scales || []).find((s) => s.key === key) || { key, max: 100, passMin: 0 };
}

function fmtNum(n) {
  return n === null || n === undefined ? "—" : n.toLocaleString("ar-EG");
}

function fmtScore(n) {
  if (n === null || n === undefined) return "—";
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" });
}

function sectionTitle(text) {
  return el("h2", "section-title", text);
}

function emptyNote(text) {
  return el("div", "empty-note", text);
}

function framedImage(src, alt, frame, cls) {
  const wrap = el("div", `framed ${cls || ""}`);
  const img = document.createElement("img");
  img.src = src;
  img.alt = alt || "";
  img.style.objectFit = frame.imageFit || "cover";
  img.style.objectPosition = `${frame.imagePosX ?? 50}% ${frame.imagePosY ?? 50}%`;
  img.style.transform = `scale(${(frame.imageZoom || 100) / 100})`;
  wrap.appendChild(img);
  return wrap;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const url = String(reader.result || "");
      const comma = url.indexOf(",");
      resolve({
        dataBase64: comma >= 0 ? url.slice(comma + 1) : "",
        mimeType: file.type,
      });
    };
    reader.readAsDataURL(file);
  });
}

/* ------------------------------ State ------------------------------ */

const TABS = [
  { id: "home", label: "الرئيسية" },
  { id: "about", label: "عن المدرسة" },
  { id: "news", label: "الأخبار" },
  { id: "teachers", label: "هيئة التدريس" },
  { id: "results", label: "نتيجة الامتحانات" },
  { id: "sheets", label: "صحيفة الحالة" },
  { id: "admin", label: "الإدارة" },
];

let siteData = null;
let currentTab = "home";
let adminPw = null;
try {
  adminPw = sessionStorage.getItem("school-admin-pw");
} catch {
  adminPw = null;
}
let adminSheets = null;

async function refreshData() {
  siteData = await api("getSiteData", {});
  if (adminPw) {
    try {
      adminSheets = (await api("getSheets", { password: adminPw })).sheets;
    } catch {
      adminSheets = null;
    }
  }
  renderShell();
  renderTab();
}

function renderShell() {
  const s = siteData?.settings;
  document.getElementById("brand").textContent =
    s?.schoolName || "مدرسة قرية 7 الابتدائية";
  document.title = s?.schoolName || "مدرسة قرية 7 الابتدائية";
  const contact = document.getElementById("header-contact");
  contact.textContent = [
    s?.phone ? `الهاتف: ${s.phone}` : "",
    s?.email || "",
  ]
    .filter(Boolean)
    .join(" — ");

  $tabs.innerHTML = "";
  for (const t of TABS) {
    const b = el("button", `tab-btn${currentTab === t.id ? " active" : ""}`, t.label);
    b.type = "button";
    if (currentTab === t.id) b.setAttribute("aria-current", "page");
    b.addEventListener("click", () => {
      currentTab = t.id;
      renderShell();
      renderTab();
      window.scrollTo({ top: 0 });
    });
    $tabs.appendChild(b);
  }
  document.getElementById("brand").onclick = () => {
    currentTab = "home";
    renderShell();
    renderTab();
  };

  const footer = document.getElementById("footer");
  footer.innerHTML = "";
  footer.appendChild(
    el("p", "fname", s?.schoolName || "مدرسة قرية 7 الابتدائية"),
  );
  if (s?.address) footer.appendChild(el("p", "", `العنوان: ${s.address}`));
  if (s?.phone) footer.appendChild(el("p", "", `الهاتف: ${s.phone}`));
  if (s?.email) footer.appendChild(el("p", "", `البريد الإلكتروني: ${s.email}`));
}

function renderTab() {
  if (!siteData) return;
  $main.innerHTML = "";
  const views = {
    home: viewHome,
    about: viewAbout,
    news: viewNews,
    teachers: viewTeachers,
    results: viewResults,
    sheets: viewSheets,
    admin: viewAdmin,
  };
  views[currentTab]($main, siteData);
}

/* ------------------------------ Home ------------------------------ */

function viewHome(root, data) {
  const s = data.settings;
  const wrap = el("div", "stack");

  const hero = el("section", "hero");
  const heroText = el("div");
  heroText.appendChild(el("h1", "", s.schoolName));
  if (s.tagline) heroText.appendChild(el("p", "tagline", s.tagline));
  if (s.foundedYear)
    heroText.appendChild(el("p", "founded", `تأسست عام ${s.foundedYear}`));
  const heroBtns = el("div", "row-flex");
  heroBtns.style.marginTop = "1.5rem";
  const bResults = el("button", "btn btn-primary", "الاستعلام عن النتيجة");
  bResults.type = "button";
  bResults.addEventListener("click", () => {
    currentTab = "results";
    renderShell();
    renderTab();
  });
  const bAbout = el("button", "btn btn-outline", "تعرّف على المدرسة");
  bAbout.type = "button";
  bAbout.addEventListener("click", () => {
    currentTab = "about";
    renderShell();
    renderTab();
  });
  heroBtns.append(bResults, bAbout);
  heroText.appendChild(heroBtns);
  const heroImg = document.createElement("img");
  heroImg.src = "./school-hero.webp";
  heroImg.alt = "رسم توضيحي لمبنى مدرسة قروية وأطفال يدخلون من البوابة صباحاً";
  hero.append(heroText, heroImg);
  wrap.appendChild(hero);

  const stats = el("section", "stats");
  stats.setAttribute("aria-label", "إحصائيات المدرسة");
  for (const st of [
    { label: "طالب وطالبة", value: s.studentsCount },
    { label: "فصل دراسي", value: s.classesCount },
    { label: "معلم ومعلمة", value: s.teachersCount },
  ]) {
    const cell = el("div");
    cell.appendChild(el("div", "num", fmtNum(st.value)));
    cell.appendChild(el("div", "lbl", st.label));
    stats.appendChild(cell);
  }
  wrap.appendChild(stats);

  if (s.aboutText) {
    const sec = el("section");
    sec.appendChild(sectionTitle("نبذة عن المدرسة"));
    const p = el("p", "pre-line loose", s.aboutText);
    p.style.maxWidth = "48rem";
    sec.appendChild(p);
    wrap.appendChild(sec);
  }

  const newsSec = el("section");
  const head = el("div", "row-between");
  head.appendChild(sectionTitle("آخر الأخبار"));
  if (data.news.length > 0) {
    const all = el("button", "btn btn-plain btn-sm", "كل الأخبار");
    all.type = "button";
    all.style.border = "none";
    all.style.color = "var(--accent)";
    all.style.textDecoration = "underline";
    all.addEventListener("click", () => {
      currentTab = "news";
      renderShell();
      renderTab();
    });
    head.appendChild(all);
  }
  newsSec.appendChild(head);
  const latest = data.news.slice(0, 3);
  if (latest.length === 0) {
    newsSec.appendChild(emptyNote("لا توجد أخبار منشورة بعد."));
  } else {
    const grid = el("div", "grid grid-3");
    grid.style.marginTop = "1rem";
    for (const n of latest) grid.appendChild(newsCard(n, true));
    newsSec.appendChild(grid);
  }
  wrap.appendChild(newsSec);
  root.appendChild(wrap);
}

function newsCard(n, compact) {
  const card = el("article", "card");
  if (n.imageUrl) {
    const img = framedImage(n.imageUrl, "", n, "aspect-video");
    img.style.marginBottom = "0.75rem";
    card.appendChild(img);
  }
  if (n.newsDate) card.appendChild(el("p", "news-date", fmtDate(n.newsDate)));
  card.appendChild(
    el("h3", `news-title${compact ? "" : " news-title-lg"}`, n.title),
  );
  if (n.body) {
    const p = el("p", `pre-line loose dim${compact ? " clamp-3" : ""}`, n.body);
    p.style.margin = "0.5rem 0 0";
    card.appendChild(p);
  }
  return card;
}

/* ------------------------------ About ------------------------------ */

function viewAbout(root, data) {
  const s = data.settings;
  const wrap = el("div", "stack");
  wrap.appendChild(sectionTitle("عن المدرسة"));
  const hasAny = s.aboutText || s.visionText || s.missionText || s.principalName;
  if (!hasAny)
    wrap.appendChild(emptyNote("لم تُدخل إدارة المدرسة بيانات هذا القسم بعد."));
  if (s.aboutText) {
    const sec = el("section");
    sec.appendChild(el("h3", "sub-title", "نبذة عن المدرسة"));
    const p = el("p", "pre-line loose", s.aboutText);
    p.style.maxWidth = "48rem";
    sec.appendChild(p);
    wrap.appendChild(sec);
  }
  const vm = el("div", "grid grid-2");
  if (s.visionText) {
    const sec = el("section", "card");
    sec.style.background = "var(--surface-alt)";
    const h = el("h3", "sub-title", "رؤيتنا");
    h.style.color = "var(--accent-ink)";
    sec.append(h, el("p", "pre-line loose", s.visionText));
    vm.appendChild(sec);
  }
  if (s.missionText) {
    const sec = el("section", "card");
    sec.style.background = "var(--surface-alt)";
    const h = el("h3", "sub-title", "رسالتنا");
    h.style.color = "var(--accent-ink)";
    sec.append(h, el("p", "pre-line loose", s.missionText));
    vm.appendChild(sec);
  }
  if (vm.children.length) wrap.appendChild(vm);
  if (s.principalName) {
    const p = el("p", "", "");
    const b = el("b", "", "مدير المدرسة:");
    p.append(b, document.createTextNode(` ${s.principalName}`));
    p.style.fontSize = "1.125rem";
    wrap.appendChild(p);
  }
  const info = el("section", "card");
  info.appendChild(el("h3", "sub-title", "بيانات المدرسة"));
  const dl = el("div", "grid grid-3");
  for (const [label, value] of [
    ["عدد الطلاب", s.studentsCount],
    ["عدد الفصول", s.classesCount],
    ["عدد المعلمين", s.teachersCount],
  ]) {
    const cell = el("div");
    cell.appendChild(el("div", "small dim", label));
    const dd = el("div", "", fmtNum(value));
    dd.style.fontSize = "1.5rem";
    dd.style.fontWeight = "800";
    cell.appendChild(dd);
    dl.appendChild(cell);
  }
  info.appendChild(dl);
  if (s.foundedYear) {
    const p = el("p", "", "");
    p.style.marginTop = "0.75rem";
    p.append(el("b", "", "سنة التأسيس:"), document.createTextNode(` ${s.foundedYear}`));
    info.appendChild(p);
  }
  wrap.appendChild(info);
  root.appendChild(wrap);
}

/* ------------------------------ News ------------------------------ */

function viewNews(root, data) {
  const wrap = el("div", "stack-sm");
  wrap.appendChild(sectionTitle("أخبار المدرسة"));
  if (data.news.length === 0) {
    wrap.appendChild(emptyNote("لا توجد أخبار منشورة بعد."));
  } else {
    for (const n of data.news) wrap.appendChild(newsCard(n, false));
  }
  root.appendChild(wrap);
}

/* ------------------------------ Teachers ------------------------------ */

function viewTeachers(root, data) {
  const wrap = el("div", "stack-sm");
  wrap.appendChild(sectionTitle("أعضاء هيئة التدريس"));
  if (data.teachers.length === 0) {
    wrap.appendChild(emptyNote("لم تُدخل إدارة المدرسة بيانات هيئة التدريس بعد."));
  } else {
    const grid = el("div", "grid grid-3");
    for (const t of data.teachers) {
      const card = el("article", "card");
      if (t.photoUrl) {
        card.appendChild(framedImage(t.photoUrl, `صورة ${t.name}`, t, "avatar"));
      } else {
        card.appendChild(
          el("div", "avatar-fallback", (t.name.trim().charAt(0) || "؟")),
        );
      }
      const h = el("h3", "news-title", t.name);
      h.style.marginTop = "0.75rem";
      card.appendChild(h);
      if (t.jobTitle) {
        const p = el("p", "", t.jobTitle);
        p.style.fontWeight = "600";
        p.style.color = "var(--accent)";
        p.style.margin = "0.25rem 0 0";
        card.appendChild(p);
      }
      if (t.subject) {
        const p = el("p", "dim", `المادة: ${t.subject}`);
        p.style.margin = "0.25rem 0 0";
        card.appendChild(p);
      }
      if (t.qualification) {
        const p = el("p", "dim", `المؤهل: ${t.qualification}`);
        p.style.margin = "0.25rem 0 0";
        card.appendChild(p);
      }
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
  }
  root.appendChild(wrap);
}

/* ------------------------------ Results ------------------------------ */

function outcomeKind(outcome) {
  const t = (outcome || "").trim();
  if (!t) return null;
  if (t.includes("دور ثان") || t.includes("دور ثاني") || t.includes("ملحق")) return "second";
  if (t.includes("ناجح") || t.includes("ناجحة") || t.includes("منقول")) return "pass";
  if (t.includes("راسب") || t.includes("راسبة") || t.includes("باق")) return "fail";
  return "other";
}

const OUTCOME_SYMBOL = { pass: "✓", second: "↻", fail: "✕", other: "•" };

function outcomeBadge(outcome) {
  const kind = outcomeKind(outcome);
  if (!kind) return null;
  const b = el("span", `badge badge-${kind}`);
  b.append(
    el("span", "", OUTCOME_SYMBOL[kind]),
    document.createTextNode(outcome.trim()),
  );
  return b;
}

function resultCard(r, scales) {
  const card = el("article", "card result-card");
  const head = el("div", "result-head");
  const headRow = el("div", "row-between");
  headRow.append(
    el("h3", "", r.studentName),
    el("span", "seat-chip", `رقم الجلوس: ${r.seatNumber}`),
  );
  head.appendChild(headRow);
  const meta = [r.grade, r.term].filter(Boolean).join(" — ");
  if (meta) {
    const p = el("p", "", meta);
    p.style.margin = "0.25rem 0 0";
    p.style.fontWeight = "600";
    p.style.color = "rgb(255 255 255 / 0.85)";
    head.appendChild(p);
  }
  card.appendChild(head);

  const kind = outcomeKind(r.outcome);
  if (kind) {
    const banner = el("div", `outcome-banner outcome-${kind}`);
    banner.append(
      el("span", "", `النتيجة: ${r.outcome.trim()}`),
      el("span", "", OUTCOME_SYMBOL[kind]),
    );
    card.appendChild(banner);
  }

  const scores = SUBJECTS.map((sub) => {
    const scale = scaleFor(scales, sub.key);
    const value = r[sub.key];
    return {
      ...sub,
      value,
      max: scale.max,
      passMin: scale.passMin,
      belowMin: value !== null && value !== undefined && scale.passMin > 0 && value < scale.passMin,
    };
  }).filter((x) => x.value !== null && x.value !== undefined);

  if (scores.length > 0) {
    const wrapT = el("div", "score-table-wrap");
    const table = el("table", "score-table");
    const thead = el("thead");
    const htr = el("tr");
    for (const [txt, cls] of [
      ["المادة", ""],
      ["الدرجة", ""],
      ["الدرجة الصغرى", ""],
      ["المستوى", "hide-sm"],
    ]) {
      htr.appendChild(el("th", cls, txt));
    }
    thead.appendChild(htr);
    table.appendChild(thead);
    const tbody = el("tbody");
    for (const x of scores) {
      const tr = el("tr");
      const tdSub = el("td", "score-subject");
      tdSub.style.backgroundColor = x.soft;
      tdSub.style.color = "#1c2420";
      const dot = el("span", "dot");
      dot.style.backgroundColor = x.color;
      tdSub.append(dot, document.createTextNode(x.label));
      const tdScore = el("td", "");
      tdScore.style.backgroundColor = x.soft;
      const val = el("span", "score-value", fmtScore(x.value));
      val.style.color = x.belowMin ? "#b91c1c" : x.color;
      tdScore.append(val, el("span", "score-max", ` / ${fmtScore(x.max)}`));
      if (x.belowMin) tdScore.appendChild(el("span", "below-note", "أقل من الدرجة الصغرى"));
      const tdMin = el("td", "");
      tdMin.style.backgroundColor = x.soft;
      tdMin.style.fontWeight = "700";
      tdMin.style.color = x.belowMin ? "#b91c1c" : "#1c2420";
      tdMin.textContent = x.passMin > 0 ? fmtScore(x.passMin) : "—";
      const tdBar = el("td", "hide-sm score-last");
      tdBar.style.backgroundColor = x.soft;
      const bar = el("span", "bar");
      const fill = el("span", "fill");
      fill.style.width = `${Math.min(100, Math.max(0, (x.value / x.max) * 100))}%`;
      fill.style.backgroundColor = x.belowMin ? "#dc2626" : x.color;
      bar.appendChild(fill);
      if (x.passMin > 0) {
        const mark = el("span", "mark");
        mark.style.insetInlineStart = `${Math.min(100, (x.passMin / x.max) * 100)}%`;
        bar.appendChild(mark);
      }
      tdBar.appendChild(bar);
      tr.append(tdSub, tdScore, tdMin, tdBar);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrapT.appendChild(table);
    card.appendChild(wrapT);
  }

  const enteredTotal = scores.reduce((sum, x) => sum + (x.value ?? 0), 0);
  const total = r.total ?? (scores.length ? enteredTotal : null);
  const maxTotal = scores.reduce((sum, x) => sum + x.max, 0);
  const pct =
    total !== null && maxTotal > 0
      ? Math.round((total / maxTotal) * 1000) / 10
      : null;
  const foot = el("div", "result-foot");
  const addStat = (label, valueNode) => {
    const p = el("p", "");
    p.style.margin = "0";
    p.append(el("b", "", `${label}:`), document.createTextNode(" "));
    p.appendChild(valueNode);
    foot.appendChild(p);
  };
  if (total !== null) {
    const v = el("span", "big", fmtScore(total) + (maxTotal ? ` من ${maxTotal}` : ""));
    addStat("المجموع", v);
  }
  if (pct !== null) addStat("النسبة المئوية", el("span", "big", `${pct}%`));
  if (r.gradeLabel) addStat("التقدير", el("span", "big", r.gradeLabel));
  if ((r.outcome || "").trim()) {
    const p = el("p", "row-flex");
    p.style.margin = "0";
    p.append(el("b", "", "النتيجة:"), outcomeBadge(r.outcome));
    foot.appendChild(p);
  }
  card.appendChild(foot);
  return card;
}

function viewResults(root, data) {
  const wrap = el("div", "stack-sm");
  wrap.appendChild(sectionTitle("نتيجة الامتحانات"));
  const form = el("form", "row-flex");
  form.style.alignItems = "flex-end";
  const fieldWrap = el("div");
  fieldWrap.style.flex = "1";
  fieldWrap.style.minWidth = "12rem";
  const label = el("label", "field-label", "ابحث برقم الجلوس أو باسم الطالب");
  label.htmlFor = "result-query";
  const input = el("input", "input");
  input.id = "result-query";
  input.placeholder = "مثال: 12345";
  fieldWrap.append(label, input);
  const btn = el("button", "btn btn-primary", "بحث");
  btn.type = "submit";
  form.append(fieldWrap, btn);
  wrap.appendChild(form);
  const out = el("div", "stack-sm");
  out.style.marginTop = "1rem";
  out.appendChild(el("p", "dim", "أدخل رقم الجلوس أو اسم الطالب لعرض النتيجة."));
  wrap.appendChild(out);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    out.innerHTML = "";
    if (!q) {
      out.appendChild(el("p", "dim", "أدخل رقم الجلوس أو اسم الطالب لعرض النتيجة."));
      return;
    }
    const found = data.results.filter(
      (r) => r.seatNumber === q || r.studentName.includes(q),
    );
    if (found.length === 0) {
      out.appendChild(
        emptyNote("لا توجد نتيجة مطابقة. تأكد من رقم الجلوس أو الاسم وحاول مرة أخرى."),
      );
      return;
    }
    for (const r of found) out.appendChild(resultCard(r, data.settings.subjectScales));
  });
  root.appendChild(wrap);
}

/* ------------------------------ Status sheets ------------------------------ */

const SHEET_DOC_ROWS = [
  ["الاسم", "teacherName"],
  ["كود المعلم", "code"],
  ["الرقم القومي", "nationalId"],
  ["الوظيفة", "jobTitle"],
  ["التخصص / المادة", "subject"],
  ["المؤهل الدراسي", "qualification"],
  ["تاريخ الحصول على المؤهل", "qualificationDate"],
  ["تاريخ التعيين", "appointmentDate"],
  ["تاريخ الأقدمية", "seniorityDate"],
  ["الدرجة الحالية", "currentGrade"],
  ["تاريخ الحصول على الدرجة", "gradeDate"],
  ["الحالة الاجتماعية", "maritalStatus"],
  ["العنوان", "address"],
  ["رقم الهاتف", "phone"],
];

function sheetDocument(sheet, schoolName) {
  const doc = el("div", "card sheet-doc print-area");
  doc.appendChild(el("p", "ministry", "وزارة التربية والتعليم والتعليم الفني"));
  doc.appendChild(el("h3", "", "صحيفة أحوال معلم"));
  doc.appendChild(el("p", "school", schoolName));
  const table = el("table", "sheet-table");
  const tbody = el("tbody");
  for (const [label, key] of SHEET_DOC_ROWS) {
    const value = String(sheet[key] ?? "");
    if (value.trim() === "") continue;
    const tr = el("tr");
    tr.append(el("th", "", label), el("td", "", value));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  doc.appendChild(table);
  if (sheet.notes) {
    const p = el("p", "pre-line loose", "");
    p.style.marginTop = "1rem";
    p.append(el("b", "", "ملاحظات:"), document.createTextNode(` ${sheet.notes}`));
    doc.appendChild(p);
  }
  const sig = el("div", "signatures");
  sig.append(
    el("p", "", "توقيع المعلم: ........................"),
    el("p", "", "مدير المدرسة: ........................"),
  );
  doc.appendChild(sig);
  return doc;
}

function viewSheets(root, data) {
  const wrap = el("div", "stack-sm");
  wrap.appendChild(sectionTitle("طباعة صحيفة الحالة"));
  const intro = el(
    "p",
    "dim loose",
    "صحيفة الحالة وثيقة شخصية خاصة بالمعلم. اكتب كود المعلم المكوّن من 7 أرقام، وسيبحث الموقع عن ملف صحيفة حالتك (PDF) مباشرة في مجلد صحائف الحالة على Google Drive، حيث يُحفظ كل ملف باسم الكود نفسه.",
  );
  intro.style.maxWidth = "42rem";
  wrap.appendChild(intro);

  const form = el("form", "row-flex");
  form.style.alignItems = "flex-end";
  form.style.maxWidth = "36rem";
  const fieldWrap = el("div");
  fieldWrap.style.flex = "1";
  fieldWrap.style.minWidth = "12rem";
  const label = el("label", "field-label", "كود المعلم (7 أرقام)");
  label.htmlFor = "sheet-code";
  const input = el("input", "input");
  input.id = "sheet-code";
  input.setAttribute("aria-label", "كود المعلم");
  input.inputMode = "numeric";
  input.maxLength = 7;
  fieldWrap.append(label, input);
  const btn = el("button", "btn btn-primary", "عرض الصحيفة");
  btn.type = "submit";
  form.append(fieldWrap, btn);
  wrap.appendChild(form);

  const out = el("div", "stack-sm");
  out.style.marginTop = "1rem";
  wrap.appendChild(out);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = input.value.trim();
    out.innerHTML = "";
    if (!/^\d{7}$/.test(code)) {
      out.appendChild(el("p", "error-text", "اكتب كود المعلم المكوّن من 7 أرقام"));
      return;
    }
    btn.disabled = true;
    out.appendChild(el("p", "dim", "جارٍ البحث…"));
    try {
      const res = await api("findSheet", { code });
      out.innerHTML = "";
      const sheet = res.sheet;
      const matches = res.matches || [];
      const pdfMatches = matches.filter((m) => (m.pdfUrl || "").trim() !== "");
      if (!sheet && pdfMatches.length === 0) {
        out.appendChild(
          emptyNote(
            "لا توجد صحيفة حالة مسجلة بهذا الكود، ولم نجد ملفاً باسمه في مجلد صحائف الحالة على Google Drive. راجع إدارة المدرسة للتأكد من تسجيل بياناتك وكودك.",
          ),
        );
        return;
      }
      if (pdfMatches.length > 0) {
        const box = el("div", "card no-print");
        box.appendChild(
          el("p", "", "تم العثور على ملف صحيفة الحالة لهذا الكود. افتح الملف ثم اطبعه من عارض PDF."),
        );
        box.firstChild.style.fontWeight = "700";
        box.firstChild.style.marginTop = "0";
        const links = el("div", "row-flex");
        pdfMatches.forEach((m, i) => {
          const a = el(
            "a",
            "btn btn-primary",
            pdfMatches.length > 1
              ? `فتح ملف PDF لصحيفة الحالة (نسخة ${i + 1})`
              : "فتح ملف PDF لصحيفة الحالة",
          );
          a.href = m.pdfUrl;
          a.target = "_blank";
          a.rel = "noreferrer";
          a.style.textDecoration = "none";
          a.style.display = "inline-flex";
          a.style.alignItems = "center";
          links.appendChild(a);
        });
        box.appendChild(links);
        if (sheet && sheet.teacherName) {
          const p = el(
            "p",
            "small dim",
            `المعلم: ${sheet.teacherName}${sheet.jobTitle ? ` — ${sheet.jobTitle}` : ""}${sheet.subject ? ` — ${sheet.subject}` : ""}`,
          );
          box.appendChild(p);
        }
        out.appendChild(box);
      }
      const hasSheetData =
        sheet &&
        [
          sheet.teacherName, sheet.nationalId, sheet.jobTitle, sheet.subject,
          sheet.qualification, sheet.qualificationDate, sheet.appointmentDate,
          sheet.seniorityDate, sheet.currentGrade, sheet.gradeDate,
          sheet.maritalStatus, sheet.address, sheet.phone,
        ].some((v) => String(v ?? "").trim() !== "");
      if (sheet && hasSheetData) {
        out.appendChild(sheetDocument(sheet, data.settings.schoolName));
        const printBtn = el("button", "btn btn-primary no-print", "طباعة صحيفة الحالة");
        printBtn.type = "button";
        printBtn.addEventListener("click", () => window.print());
        out.appendChild(printBtn);
      }
    } catch {
      out.innerHTML = "";
      out.appendChild(el("p", "error-text", "حدث خطأ أثناء البحث، حاول مرة أخرى."));
    } finally {
      btn.disabled = false;
    }
  });
  root.appendChild(wrap);
}

/* ------------------------------ Admin ------------------------------ */

function field(labelText, control) {
  const wrap = el("div");
  wrap.appendChild(el("span", "field-label", labelText));
  wrap.appendChild(control);
  return wrap;
}

function textInput(value, attrs = {}) {
  const i = el("input", "input");
  i.value = value ?? "";
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "ariaLabel") i.setAttribute("aria-label", v);
    else i[k] = v;
  }
  return i;
}

function saveNote() {
  const p = el("p", "");
  p.style.margin = "0";
  return {
    node: p,
    ok() {
      p.className = "ok-text";
      p.textContent = "تم الحفظ بنجاح.";
    },
    err(msg) {
      p.className = "error-text";
      p.textContent = msg || "حدث خطأ، حاول مرة أخرى";
    },
    clear() {
      p.textContent = "";
    },
  };
}

async function runSave(note, fn) {
  note.clear();
  try {
    await fn();
    note.ok();
    await refreshData();
    return true;
  } catch (e) {
    note.err(e instanceof Error ? e.message : undefined);
    return false;
  }
}

const DEFAULT_FRAME = { imageFit: "cover", imageZoom: 100, imagePosX: 50, imagePosY: 50 };
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function frameOf(item) {
  return {
    imageFit: ["contain", "fill"].includes(item.imageFit) ? item.imageFit : "cover",
    imageZoom: item.imageZoom || 100,
    imagePosX: item.imagePosX ?? 50,
    imagePosY: item.imagePosY ?? 50,
  };
}

// مكوّن اختيار صورة مع معاينة حية وأدوات التحكم في الإطار.
function imagePicker({ label, currentUrl, frame, previewClass }) {
  const state = {
    picked: null,
    removed: false,
    frame: { ...frame },
    currentUrl: currentUrl || "",
  };
  const root = el("div", "stack-sm");
  root.appendChild(el("span", "field-label", label));
  const row = el("div", "row-flex");
  row.style.alignItems = "flex-start";
  const previewBox = el("div");
  const controlsBox = el("div", "stack-sm");
  const buttons = el("div");
  buttons.style.display = "flex";
  buttons.style.flexDirection = "column";
  buttons.style.gap = "0.5rem";
  const err = el("p", "error-text", "");
  const frameBox = el("div");

  const fileLabel = el("label", "file-btn", "اختيار صورة");
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/jpeg,image/png,image/webp,image/gif";
  fileInput.className = "sr-only";
  fileInput.setAttribute("aria-label", label);
  fileLabel.appendChild(fileInput);
  buttons.appendChild(fileLabel);

  const removeBtn = el("button", "btn btn-danger btn-sm", "حذف الصورة");
  removeBtn.type = "button";
  const restoreBtn = el("button", "btn btn-plain btn-sm", "التراجع عن الحذف");
  restoreBtn.type = "button";
  const cancelBtn = el("button", "btn btn-plain btn-sm", "إلغاء الصورة الجديدة");
  cancelBtn.type = "button";
  buttons.append(removeBtn, restoreBtn, cancelBtn);

  function previewSrc() {
    if (state.picked)
      return `data:${state.picked.mimeType};base64,${state.picked.dataBase64}`;
    if (state.removed) return "";
    return state.currentUrl || "";
  }

  function render() {
    previewBox.innerHTML = "";
    frameBox.innerHTML = "";
    const src = previewSrc();
    fileLabel.childNodes[0].textContent = src ? "تغيير الصورة" : "اختيار صورة";
    if (src) {
      previewBox.appendChild(framedImage(src, "", state.frame, previewClass));
    } else {
      const ph = el("div", previewClass, "لا توجد صورة");
      ph.style.display = "flex";
      ph.style.alignItems = "center";
      ph.style.justifyContent = "center";
      ph.style.border = "1px dashed var(--border)";
      ph.style.color = "var(--dim)";
      ph.style.fontSize = "0.875rem";
      previewBox.appendChild(ph);
    }
    removeBtn.style.display = src && !state.picked ? "" : "none";
    restoreBtn.style.display = state.removed ? "" : "none";
    cancelBtn.style.display = state.picked ? "" : "none";
    if (src) frameBox.appendChild(frameControls());
  }

  function frameControls() {
    const fs = el("fieldset", "frame-controls stack-sm");
    fs.appendChild(el("legend", "", "التحكم في عرض الصورة داخل الإطار"));
    const fitWrap = el("div");
    fitWrap.appendChild(el("label", "field-label", "طريقة عرض الصورة"));
    const sel = el("select", "input");
    sel.setAttribute("aria-label", "طريقة عرض الصورة داخل الإطار");
    for (const [v, t] of [
      ["cover", "ملء الإطار وقصّ الزائد"],
      ["contain", "إظهار الصورة كاملة داخل الإطار"],
      ["fill", "تمديد الصورة لملء الإطار"],
    ]) {
      const o = el("option", "", t);
      o.value = v;
      sel.appendChild(o);
    }
    sel.value = state.frame.imageFit;
    sel.addEventListener("change", () => {
      state.frame.imageFit = sel.value;
      render();
    });
    fitWrap.appendChild(sel);
    fs.appendChild(fitWrap);
    const slider = (key, lbl, min, max) => {
      const w = el("div");
      const lab = el("label", "field-label row-between", "");
      lab.append(el("span", "", lbl), el("span", "dim", `${state.frame[key]}%`));
      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = min;
      inp.max = max;
      inp.step = 1;
      inp.value = state.frame[key];
      inp.setAttribute("aria-label", lbl);
      inp.addEventListener("input", () => {
        state.frame[key] = Number(inp.value);
        lab.lastChild.textContent = `${inp.value}%`;
        renderPreviewOnly();
      });
      inp.addEventListener("change", render);
      w.append(lab, inp);
      return w;
    };
    fs.append(
      slider("imageZoom", "تكبير الصورة", 50, 200),
      slider("imagePosX", "تحريك الصورة يميناً ويساراً", 0, 100),
      slider("imagePosY", "تحريك الصورة لأعلى وأسفل", 0, 100),
    );
    const reset = el("button", "btn btn-plain btn-sm", "إعادة الضبط");
    reset.type = "button";
    reset.addEventListener("click", () => {
      state.frame = { ...DEFAULT_FRAME };
      render();
    });
    fs.appendChild(reset);
    return fs;
  }

  function renderPreviewOnly() {
    const src = previewSrc();
    if (!src) return;
    previewBox.innerHTML = "";
    previewBox.appendChild(framedImage(src, "", state.frame, previewClass));
  }

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      err.textContent = "اختر ملف صورة بصيغة JPG أو PNG أو WebP";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      err.textContent = "حجم الصورة كبير جداً، الحد الأقصى 4 ميجابايت";
      return;
    }
    err.textContent = "";
    try {
      state.picked = await fileToBase64(file);
      state.removed = false;
      render();
    } catch {
      err.textContent = "تعذر قراءة الصورة، حاول مرة أخرى";
    }
  });
  removeBtn.addEventListener("click", () => {
    state.removed = true;
    render();
  });
  restoreBtn.addEventListener("click", () => {
    state.removed = false;
    render();
  });
  cancelBtn.addEventListener("click", () => {
    state.picked = null;
    render();
  });

  row.append(previewBox, buttons);
  controlsBox.append(row, frameBox, err);
  root.appendChild(controlsBox);
  root.addEventListener("qaria-refresh-picker", render);
  render();
  return { node: root, state };
}

function adminFormShell(title) {
  const form = el("form", "card stack-sm");
  form.appendChild(el("p", "", title));
  form.firstChild.style.fontWeight = "700";
  form.firstChild.style.margin = "0";
  return form;
}

function listRow(mainNode, onEdit, onDelete) {
  const li = el("li", "list-row");
  li.style.listStyle = "none";
  const actions = el("span", "row-flex");
  const editB = el("button", "btn btn-outline btn-sm", "تعديل");
  editB.type = "button";
  editB.addEventListener("click", onEdit);
  const delB = el("button", "btn btn-danger btn-sm", "حذف");
  delB.type = "button";
  delB.addEventListener("click", onDelete);
  actions.append(editB, delB);
  li.append(mainNode, actions);
  return li;
}

/* ----- Admin: settings ----- */

function adminSettings(root, data, pw) {
  const s = data.settings;
  const wrap = el("div", "stack-sm");
  wrap.appendChild(el("h3", "sub-title", "بيانات المدرسة والإحصائيات"));
  const form = el("form", "stack-sm");
  const note = saveNote();
  const inputs = {};
  const text = (key, label, maxLength) => {
    const i = textInput(s[key], { ariaLabel: label, maxLength });
    inputs[key] = i;
    return field(label, i);
  };
  const num = (key, label) => {
    const i = textInput(s[key] === null ? "" : String(s[key]), {
      ariaLabel: label,
      type: "number",
    });
    inputs[key] = i;
    return field(label, i);
  };
  const grid = el("div", "grid grid-2");
  grid.append(
    text("schoolName", "اسم المدرسة", 120),
    text("tagline", "عبارة تعريفية قصيرة", 200),
    text("principalName", "اسم مدير المدرسة", 120),
    text("foundedYear", "سنة التأسيس", 20),
    num("studentsCount", "عدد الطلاب"),
    num("classesCount", "عدد الفصول"),
    num("teachersCount", "عدد المعلمين"),
    text("address", "العنوان", 300),
    text("phone", "رقم الهاتف", 60),
    text("email", "البريد الإلكتروني", 120),
  );
  form.appendChild(grid);
  const area = (key, label) => {
    const t = el("textarea", "input");
    t.rows = 4;
    t.maxLength = 6000;
    t.value = s[key] || "";
    t.setAttribute("aria-label", label);
    inputs[key] = t;
    return field(label, t);
  };
  form.append(
    area("aboutText", "نبذة عن المدرسة"),
    area("visionText", "رؤية المدرسة"),
    area("missionText", "رسالة المدرسة"),
  );
  const rowBtn = el("div", "row-flex");
  const submit = el("button", "btn btn-primary", "حفظ البيانات");
  submit.type = "submit";
  rowBtn.append(submit, note.node);
  form.appendChild(rowBtn);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const numOrNull = (v) => {
      const t = v.trim();
      if (t === "") return null;
      const n = Number(t);
      return Number.isFinite(n) ? Math.trunc(n) : null;
    };
    submit.disabled = true;
    runSave(note, async () => {
      await api("saveSettings", {
        password: pw,
        schoolName: inputs.schoolName.value,
        tagline: inputs.tagline.value,
        aboutText: inputs.aboutText.value,
        visionText: inputs.visionText.value,
        missionText: inputs.missionText.value,
        principalName: inputs.principalName.value,
        address: inputs.address.value,
        phone: inputs.phone.value,
        email: inputs.email.value,
        studentsCount: numOrNull(inputs.studentsCount.value),
        classesCount: numOrNull(inputs.classesCount.value),
        teachersCount: numOrNull(inputs.teachersCount.value),
        foundedYear: inputs.foundedYear.value,
      });
    }).finally(() => (submit.disabled = false));
  });
  wrap.appendChild(form);
  root.appendChild(wrap);
}

/* ----- Admin: news ----- */

function adminNews(root, data, pw) {
  const wrap = el("div", "stack");
  wrap.appendChild(el("h3", "sub-title", "الأخبار"));
  let editing = null;
  const form = adminFormShell("إضافة خبر جديد");
  const formTitle = form.firstChild;
  const titleI = textInput("", { ariaLabel: "عنوان الخبر", maxLength: 200 });
  const dateI = textInput("", { ariaLabel: "تاريخ الخبر", type: "date", maxLength: 20 });
  const bodyI = el("textarea", "input");
  bodyI.rows = 4;
  bodyI.maxLength = 8000;
  bodyI.setAttribute("aria-label", "نص الخبر");
  const picker = imagePicker({
    label: "صورة الخبر (اختياري)",
    currentUrl: "",
    frame: DEFAULT_FRAME,
    previewClass: "aspect-video",
  });
  picker.node.style.width = "16rem";
  picker.node.style.maxWidth = "100%";
  const formErr = el("p", "error-text", "");
  const note = saveNote();
  const submit = el("button", "btn btn-primary", "نشر الخبر");
  submit.type = "submit";
  const cancel = el("button", "btn btn-plain", "إلغاء التعديل");
  cancel.type = "button";
  cancel.style.display = "none";
  const btnRow = el("div", "row-flex");
  btnRow.append(submit, cancel, note.node);
  form.append(
    field("عنوان الخبر", titleI),
    field("تاريخ الخبر", dateI),
    field("نص الخبر", bodyI),
    picker.node,
    formErr,
    btnRow,
  );

  function resetForm() {
    editing = null;
    formTitle.textContent = "إضافة خبر جديد";
    submit.textContent = "نشر الخبر";
    cancel.style.display = "none";
    titleI.value = "";
    dateI.value = "";
    bodyI.value = "";
    picker.state.picked = null;
    picker.state.removed = false;
    picker.state.frame = { ...DEFAULT_FRAME };
    setPickerCurrent(picker, "");
    formErr.textContent = "";
  }
  cancel.addEventListener("click", resetForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!titleI.value.trim()) {
      formErr.textContent = "اكتب عنوان الخبر أولاً";
      return;
    }
    formErr.textContent = "";
    submit.disabled = true;
    runSave(note, async () => {
      await api("saveNews", {
        password: pw,
        id: editing ? editing.id : null,
        title: titleI.value,
        body: bodyI.value,
        newsDate: dateI.value,
        image: picker.state.picked,
        removeImage: picker.state.removed,
        ...picker.state.frame,
      });
    })
      .then((ok) => {
        if (ok) resetForm();
      })
      .finally(() => (submit.disabled = false));
  });
  wrap.appendChild(form);

  const list = el("ul", "stack-sm");
  list.style.padding = "0";
  list.style.margin = "0";
  const delNote = saveNote();
  for (const n of data.news) {
    const main = el("span", "row-flex");
    main.style.fontWeight = "600";
    if (n.imageUrl) {
      const img = document.createElement("img");
      img.src = n.imageUrl;
      img.alt = "";
      img.className = "list-thumb";
      main.appendChild(img);
    }
    main.append(
      document.createTextNode(
        n.title + (n.newsDate ? ` — ${fmtDate(n.newsDate)}` : ""),
      ),
    );
    list.appendChild(
      listRow(
        main,
        () => {
          editing = n;
          formTitle.textContent = "تعديل خبر";
          submit.textContent = "حفظ التعديل";
          cancel.style.display = "";
          titleI.value = n.title;
          bodyI.value = n.body;
          dateI.value = n.newsDate;
          picker.state.picked = null;
          picker.state.removed = false;
          picker.state.frame = frameOf(n);
          setPickerCurrent(picker, n.imageUrl);
          form.scrollIntoView({ behavior: "smooth" });
        },
        () => {
          runSave(delNote, async () => {
            await api("deleteNews", { password: pw, id: n.id });
          });
        },
      ),
    );
  }
  wrap.append(list, delNote.node);
  root.appendChild(wrap);
}

// يحدّث الصورة الحالية المعروضة في منتقي الصور عند بدء تعديل عنصر.
function setPickerCurrent(picker, url) {
  picker.state.currentUrl = url;
  const evt = new Event("qaria-refresh-picker");
  picker.node.dispatchEvent(evt);
}

/* ----- Admin: teachers ----- */

function adminTeachers(root, data, pw) {
  const wrap = el("div", "stack");
  wrap.appendChild(el("h3", "sub-title", "أعضاء هيئة التدريس"));
  let editing = null;
  const form = adminFormShell("إضافة معلم جديد");
  const formTitle = form.firstChild;
  const nameI = textInput("", { ariaLabel: "اسم المعلم", maxLength: 120 });
  const jobI = textInput("", { ariaLabel: "وظيفة المعلم", maxLength: 120, placeholder: "مثال: معلم أول" });
  const subI = textInput("", { ariaLabel: "مادة المعلم", maxLength: 120 });
  const qualI = textInput("", { ariaLabel: "مؤهل المعلم", maxLength: 200 });
  const grid = el("div", "grid grid-2");
  grid.append(
    field("الاسم", nameI),
    field("الوظيفة", jobI),
    field("المادة", subI),
    field("المؤهل", qualI),
  );
  const picker = imagePicker({
    label: "صورة المعلم (اختياري)",
    currentUrl: "",
    frame: DEFAULT_FRAME,
    previewClass: "avatar",
  });
  const formErr = el("p", "error-text", "");
  const note = saveNote();
  const submit = el("button", "btn btn-primary", "إضافة المعلم");
  submit.type = "submit";
  const cancel = el("button", "btn btn-plain", "إلغاء التعديل");
  cancel.type = "button";
  cancel.style.display = "none";
  const btnRow = el("div", "row-flex");
  btnRow.append(submit, cancel, note.node);
  form.append(grid, picker.node, formErr, btnRow);

  function resetForm() {
    editing = null;
    formTitle.textContent = "إضافة معلم جديد";
    submit.textContent = "إضافة المعلم";
    cancel.style.display = "none";
    nameI.value = "";
    jobI.value = "";
    subI.value = "";
    qualI.value = "";
    picker.state.picked = null;
    picker.state.removed = false;
    picker.state.frame = { ...DEFAULT_FRAME };
    setPickerCurrent(picker, "");
    formErr.textContent = "";
  }
  cancel.addEventListener("click", resetForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!nameI.value.trim()) {
      formErr.textContent = "اكتب اسم المعلم أولاً";
      return;
    }
    formErr.textContent = "";
    submit.disabled = true;
    runSave(note, async () => {
      await api("saveTeacher", {
        password: pw,
        id: editing ? editing.id : null,
        name: nameI.value,
        jobTitle: jobI.value,
        subject: subI.value,
        qualification: qualI.value,
        photo: picker.state.picked,
        removePhoto: picker.state.removed,
        ...picker.state.frame,
        sortOrder: editing ? editing.sortOrder : data.teachers.length,
      });
    })
      .then((ok) => {
        if (ok) resetForm();
      })
      .finally(() => (submit.disabled = false));
  });
  wrap.appendChild(form);

  const list = el("ul", "stack-sm");
  list.style.padding = "0";
  list.style.margin = "0";
  const delNote = saveNote();
  for (const t of data.teachers) {
    const main = el("span", "row-flex");
    main.style.fontWeight = "600";
    if (t.photoUrl) {
      const img = document.createElement("img");
      img.src = t.photoUrl;
      img.alt = "";
      img.className = "list-thumb-round";
      main.appendChild(img);
    }
    main.append(
      document.createTextNode(
        t.name +
          (t.jobTitle ? ` — ${t.jobTitle}` : "") +
          (t.subject ? ` — ${t.subject}` : ""),
      ),
    );
    list.appendChild(
      listRow(
        main,
        () => {
          editing = t;
          formTitle.textContent = "تعديل بيانات معلم";
          submit.textContent = "حفظ التعديل";
          cancel.style.display = "";
          nameI.value = t.name;
          jobI.value = t.jobTitle;
          subI.value = t.subject;
          qualI.value = t.qualification;
          picker.state.picked = null;
          picker.state.removed = false;
          picker.state.frame = frameOf(t);
          setPickerCurrent(picker, t.photoUrl);
          form.scrollIntoView({ behavior: "smooth" });
        },
        () => {
          runSave(delNote, async () => {
            await api("deleteTeacher", { password: pw, id: t.id });
          });
        },
      ),
    );
  }
  wrap.append(list, delNote.node);
  root.appendChild(wrap);
}

/* ----- Admin: subject scales ----- */

function subjectScalesPanel(root, scales, pw) {
  const form = el("form", "card stack-sm");
  form.appendChild(el("p", "", "الدرجة العظمى والصغرى لكل مادة"));
  form.firstChild.style.fontWeight = "700";
  form.firstChild.style.margin = "0";
  const intro = el(
    "p",
    "small dim loose",
    "حدّد لكل مادة درجتها العظمى (أعلى درجة) ودرجتها الصغرى (أقل درجة للنجاح فيها) — مثلاً التربية الدينية درجتها الصغرى 70 من 100. تظهر الدرجة للطالب منسوبة إلى العظمى الخاصة بالمادة، وتُعلَّم أي درجة أقل من الصغرى بلون أحمر في شيت النتيجة. اترك «الدرجة الصغرى» فارغة إذا لم تكن للمادة درجة نجاح محددة.",
  );
  intro.style.margin = "0";
  form.appendChild(intro);
  const scroll = el("div", "table-scroll");
  const table = el("table", "scales-table");
  const thead = el("thead");
  const htr = el("tr");
  for (const t of ["المادة", "الدرجة العظمى", "الدرجة الصغرى (حد النجاح)"])
    htr.appendChild(el("th", "", t));
  thead.appendChild(htr);
  table.appendChild(thead);
  const tbody = el("tbody");
  const inputs = {};
  for (const sub of SUBJECTS) {
    const sc = scaleFor(scales, sub.key);
    const tr = el("tr");
    const tdName = el("td", "");
    tdName.style.fontWeight = "700";
    const dot = el("span", "dot");
    dot.style.backgroundColor = sub.color;
    tdName.append(dot, document.createTextNode(sub.label));
    const maxI = textInput(String(sc.max), {
      type: "number",
      ariaLabel: `الدرجة العظمى لمادة ${sub.label}`,
    });
    const minI = textInput(sc.passMin > 0 ? String(sc.passMin) : "", {
      type: "number",
      ariaLabel: `الدرجة الصغرى لمادة ${sub.label}`,
      placeholder: "بدون حد",
    });
    inputs[sub.key] = { maxI, minI };
    const tdMax = el("td");
    tdMax.appendChild(maxI);
    const tdMin = el("td");
    tdMin.appendChild(minI);
    tr.append(tdName, tdMax, tdMin);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  scroll.appendChild(table);
  form.appendChild(scroll);
  const formErr = el("p", "error-text", "");
  const note = saveNote();
  const submit = el("button", "btn btn-primary", "حفظ الدرجات العظمى والصغرى");
  submit.type = "submit";
  const row = el("div", "row-flex");
  row.append(submit, note.node);
  form.append(formErr, row);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const out = [];
    for (const sub of SUBJECTS) {
      const max = Number(inputs[sub.key].maxI.value);
      const passMin =
        inputs[sub.key].minI.value.trim() === ""
          ? 0
          : Number(inputs[sub.key].minI.value);
      if (!Number.isFinite(max) || max <= 0 || max > 1000) {
        formErr.textContent = `اكتب درجة عظمى صحيحة لمادة ${sub.label} (من 1 إلى 1000)`;
        return;
      }
      if (!Number.isFinite(passMin) || passMin < 0 || passMin > 1000) {
        formErr.textContent = `اكتب درجة صغرى صحيحة لمادة ${sub.label} (من 0 إلى 1000)`;
        return;
      }
      if (passMin > max) {
        formErr.textContent = `الدرجة الصغرى لمادة ${sub.label} أكبر من درجتها العظمى، صحّحها أولاً`;
        return;
      }
      out.push({ key: sub.key, max, passMin });
    }
    formErr.textContent = "";
    submit.disabled = true;
    runSave(note, async () => {
      await api("saveSubjectScales", { password: pw, scales: out });
    }).finally(() => (submit.disabled = false));
  });
  root.appendChild(form);
}

/* ----- Admin: results + Excel ----- */

const RESULT_COLUMNS = [
  { header: "رقم الجلوس", key: "seatNumber" },
  { header: "اسم الطالب", key: "studentName" },
  { header: "الصف الدراسي", key: "grade" },
  { header: "الفصل الدراسي", key: "term" },
  ...SUBJECTS.map((s) => ({ header: s.label, key: s.key })),
  { header: "المجموع", key: "total" },
  { header: "التقدير", key: "gradeLabel" },
  { header: "النتيجة", key: "outcome" },
];
const OUTCOME_HEADER_ALIASES = [
  "النتيجة النهائية",
  "نتيجة الطالب",
  "حالة الطالب",
  "الحالة",
  "ناجح / دور ثان / راسب",
];
const SCALES_SHEET_NAME = "الدرجات العظمى والصغرى";

function exportResultsExcel(results, scales) {
  if (typeof XLSX === "undefined") {
    showNotice("تعذر تحميل مكتبة Excel، تحقق من الاتصال بالإنترنت وحاول مرة أخرى.");
    return;
  }
  const rows = results.map((r) => {
    const row = {};
    for (const col of RESULT_COLUMNS) {
      const v = r[col.key];
      row[col.header] = v === null || v === undefined ? "" : v;
    }
    return row;
  });
  const ws = XLSX.utils.json_to_sheet(rows, {
    header: RESULT_COLUMNS.map((c) => c.header),
  });
  ws["!cols"] = RESULT_COLUMNS.map((c) => ({ wch: c.key === "studentName" ? 28 : 16 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "النتائج");
  const scaleRows = SUBJECTS.map((s) => {
    const sc = scaleFor(scales, s.key);
    return {
      المادة: s.label,
      "الدرجة العظمى": sc.max,
      "الدرجة الصغرى": sc.passMin > 0 ? sc.passMin : "",
    };
  });
  const sws = XLSX.utils.json_to_sheet(scaleRows, {
    header: ["المادة", "الدرجة العظمى", "الدرجة الصغرى"],
  });
  sws["!cols"] = [{ wch: 24 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, sws, SCALES_SHEET_NAME);
  XLSX.writeFile(wb, "نتائج-الامتحانات.xlsx");
}

function parseScalesSheet(wb) {
  const ws = wb.Sheets[SCALES_SHEET_NAME];
  if (!ws) return null;
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
  const header = (aoa[0] || []).map((h) => String(h).trim());
  const nameI = header.indexOf("المادة");
  const maxI = header.indexOf("الدرجة العظمى");
  const minI = header.indexOf("الدرجة الصغرى");
  if (nameI < 0 || maxI < 0) return null;
  const byLabel = new Map();
  for (const cells of aoa.slice(1)) {
    const label = String(cells[nameI] ?? "").trim();
    if (!label) continue;
    const maxN = Number(cells[maxI]);
    const minRaw = minI >= 0 ? cells[minI] : "";
    const minN = minRaw === "" || minRaw === null || minRaw === undefined ? 0 : Number(minRaw);
    byLabel.set(label, {
      max: Number.isFinite(maxN) && maxN > 0 ? maxN : 100,
      passMin: Number.isFinite(minN) && minN > 0 ? minN : 0,
    });
  }
  if (byLabel.size === 0) return null;
  return SUBJECTS.map((s) => {
    const found = byLabel.get(s.label);
    const max = found?.max ?? 100;
    return { key: s.key, max, passMin: Math.min(found?.passMin ?? 0, max) };
  });
}

function parseResultsWorkbook(buf) {
  const wb = XLSX.read(buf, { type: "array" });
  const scales = parseScalesSheet(wb);
  const wsName = wb.SheetNames.find((n) => n !== SCALES_SHEET_NAME) ?? wb.SheetNames[0];
  if (!wsName) return { rows: [], skipped: 0, scales };
  const ws = wb.Sheets[wsName];
  if (!ws) return { rows: [], skipped: 0, scales };
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
  const headerRow = (aoa[0] || []).map((h) => String(h).trim());
  const colIndex = new Map();
  for (const c of RESULT_COLUMNS) {
    const i = headerRow.indexOf(c.header);
    if (i >= 0) colIndex.set(c.key, i);
  }
  if (!colIndex.has("outcome")) {
    for (const alias of OUTCOME_HEADER_ALIASES) {
      const i = headerRow.indexOf(alias);
      if (i >= 0) {
        colIndex.set("outcome", i);
        break;
      }
    }
  }
  if (!colIndex.has("outcome")) {
    for (let i = headerRow.length - 1; i >= 0; i--) {
      if (![...colIndex.values()].includes(i)) {
        colIndex.set("outcome", i);
        break;
      }
    }
  }
  const cell = (cells, key) => {
    const i = colIndex.get(key);
    if (i === undefined) return "";
    const v = cells[i];
    return v === null || v === undefined ? "" : String(v).trim();
  };
  const num = (cells, key) => {
    const t = cell(cells, key);
    if (t === "") return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  const rows = [];
  let skipped = 0;
  for (const cells of aoa.slice(1)) {
    const studentName = cell(cells, "studentName");
    const seatNumber = cell(cells, "seatNumber");
    if (!studentName && !seatNumber) continue;
    if (!studentName || !seatNumber) {
      skipped++;
      continue;
    }
    rows.push({
      studentName,
      seatNumber,
      grade: cell(cells, "grade"),
      term: cell(cells, "term"),
      arabic: num(cells, "arabic"),
      math: num(cells, "math"),
      english: num(cells, "english"),
      science: num(cells, "science"),
      social: num(cells, "social"),
      religion: num(cells, "religion"),
      total: num(cells, "total"),
      gradeLabel: cell(cells, "gradeLabel"),
      outcome: cell(cells, "outcome"),
    });
  }
  return { rows, skipped, scales };
}

function parseScoreInput(v) {
  const t = (v || "").trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function adminResults(root, data, pw) {
  const wrap = el("div", "stack");
  wrap.appendChild(el("h3", "sub-title", "نتائج الامتحانات"));

  // Drive sync box
  const syncBox = el("div", "card stack-sm");
  const syncNote = saveNote();
  const syncBtn = el("button", "btn btn-primary", "تحديث النتائج والدرجات من ملف Google Drive");
  syncBtn.type = "button";
  const syncText = el(
    "p",
    "small dim loose",
    "قاعدة بيانات النتائج والدرجات هي ورقة «النتائج» في ملف «قاعدة بيانات مدرسة قرية 7 الابتدائية» على Google Drive. عدّل الدرجات في الملف في أي وقت ثم اضغط هذا الزر ليقرأ الموقع الملف ويحدّث النتائج المعروضة؛ فالتحديث يستبدل نتائج الموقع كلها بما في الملف، ويقرأ أيضاً ورقة «الدرجات العظمى والصغرى» إن أضفتها إلى الملف.",
  );
  syncText.style.margin = "0";
  syncBtn.addEventListener("click", () => {
    syncBtn.disabled = true;
    runSave(syncNote, async () => {
      await api("refreshResults", { password: pw });
    }).finally(() => (syncBtn.disabled = false));
  });
  syncBox.append(syncBtn, syncText, syncNote.node);
  wrap.appendChild(syncBox);

  subjectScalesPanel(wrap, data.settings.subjectScales, pw);

  // Add/edit form
  let editing = null;
  const form = adminFormShell("إضافة نتيجة طالب");
  const formTitle = form.firstChild;
  const nameI = textInput("", { ariaLabel: "اسم الطالب", maxLength: 120 });
  const seatI = textInput("", { ariaLabel: "رقم الجلوس", maxLength: 40 });
  const gradeI = textInput("", { ariaLabel: "الصف الدراسي", maxLength: 60, placeholder: "مثال: الصف الرابع الابتدائي" });
  const termI = textInput("", { ariaLabel: "الفصل الدراسي", maxLength: 60, placeholder: "مثال: الفصل الدراسي الأول" });
  const grid1 = el("div", "grid grid-2");
  grid1.append(
    field("اسم الطالب", nameI),
    field("رقم الجلوس", seatI),
    field("الصف الدراسي", gradeI),
    field("الفصل الدراسي", termI),
  );
  form.appendChild(grid1);
  const scoreInputs = {};
  const grid2 = el("div", "grid grid-3");
  for (const sub of SUBJECTS) {
    const sc = scaleFor(data.settings.subjectScales, sub.key);
    const inp = textInput("", {
      type: "number",
      min: 0,
      max: sc.max,
      step: "any",
      ariaLabel: `درجة ${sub.label}`,
    });
    scoreInputs[sub.key] = inp;
    grid2.appendChild(
      field(
        `${sub.label} (العظمى ${fmtScore(sc.max)}${sc.passMin > 0 ? ` — الصغرى ${fmtScore(sc.passMin)}` : ""})`,
        inp,
      ),
    );
  }
  form.appendChild(grid2);
  const labelI = textInput("", { ariaLabel: "التقدير", maxLength: 60, placeholder: "مثال: ممتاز" });
  const outcomeI = el("select", "input");
  outcomeI.setAttribute("aria-label", "النتيجة");
  for (const v of ["", "ناجح", "دور ثان", "راسب"]) {
    const o = el("option", "", v === "" ? "— بدون نتيجة —" : v);
    o.value = v;
    outcomeI.appendChild(o);
  }
  const grid3 = el("div", "grid grid-2");
  grid3.append(field("التقدير (اختياري)", labelI), field("النتيجة (اختياري)", outcomeI));
  form.appendChild(grid3);
  const formErr = el("p", "error-text", "");
  const note = saveNote();
  const submit = el("button", "btn btn-primary", "إضافة النتيجة");
  submit.type = "submit";
  const cancel = el("button", "btn btn-plain", "إلغاء التعديل");
  cancel.type = "button";
  cancel.style.display = "none";
  const btnRow = el("div", "row-flex");
  btnRow.append(submit, cancel, note.node);
  form.append(formErr, btnRow);

  function resetForm() {
    editing = null;
    formTitle.textContent = "إضافة نتيجة طالب";
    submit.textContent = "إضافة النتيجة";
    cancel.style.display = "none";
    nameI.value = "";
    seatI.value = "";
    gradeI.value = "";
    termI.value = "";
    labelI.value = "";
    outcomeI.value = "";
    for (const sub of SUBJECTS) scoreInputs[sub.key].value = "";
    formErr.textContent = "";
  }
  cancel.addEventListener("click", resetForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!nameI.value.trim() || !seatI.value.trim()) {
      formErr.textContent = "اكتب اسم الطالب ورقم الجلوس أولاً";
      return;
    }
    formErr.textContent = "";
    const payload = { password: pw, id: editing ? editing.id : null, studentName: nameI.value, seatNumber: seatI.value, grade: gradeI.value, term: termI.value, gradeLabel: labelI.value, outcome: outcomeI.value, total: null };
    for (const sub of SUBJECTS)
      payload[sub.key] = parseScoreInput(scoreInputs[sub.key].value);
    submit.disabled = true;
    runSave(note, async () => {
      await api("saveResult", payload);
    })
      .then((ok) => {
        if (ok) resetForm();
      })
      .finally(() => (submit.disabled = false));
  });
  wrap.appendChild(form);

  // Excel box
  const xlBox = el("div", "card stack-sm");
  xlBox.appendChild(el("p", "", "تصدير واستيراد Excel"));
  xlBox.firstChild.style.fontWeight = "700";
  xlBox.firstChild.style.margin = "0";
  const xlText = el(
    "p",
    "small dim loose",
    "صدّر النتائج المسجلة إلى ملف Excel يحتوي رقم الجلوس واسم الطالب والصف ودرجات المواد، وآخر عمود فيه هو «النتيجة» (ناجح / دور ثان / راسب)، بالإضافة إلى ورقة «الدرجات العظمى والصغرى» بإعدادات كل مادة. وعند الاستيراد تُقرأ النتيجة من آخر عمود في ملف Excel الذي ترفعه، وتظهر للطالب بخانة ملوّنة حسب حالته، وتُحدَّث الدرجات العظمى والصغرى إذا وُجدت ورقتها في الملف.",
  );
  xlText.style.margin = "0";
  xlBox.appendChild(xlText);
  const xlRow = el("div", "row-flex");
  const exportBtn = el("button", "btn btn-primary", `تصدير النتائج إلى Excel (${data.results.length})`);
  exportBtn.type = "button";
  exportBtn.disabled = data.results.length === 0;
  exportBtn.addEventListener("click", () =>
    exportResultsExcel(data.results, data.settings.subjectScales),
  );
  const importLabel = el("label", "file-btn", "استيراد من ملف Excel");
  const importInput = document.createElement("input");
  importInput.type = "file";
  importInput.accept = ".xlsx,.xls";
  importInput.className = "sr-only";
  importInput.setAttribute("aria-label", "استيراد النتائج من ملف Excel");
  importLabel.appendChild(importInput);
  const importMsg = el("p", "", "");
  xlRow.append(exportBtn, importLabel);
  xlBox.append(xlRow, importMsg);
  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    importInput.value = "";
    if (!file) return;
    importMsg.textContent = "";
    importMsg.className = "";
    if (typeof XLSX === "undefined") {
      importMsg.className = "error-text";
      importMsg.textContent = "تعذر تحميل مكتبة Excel، تحقق من الاتصال بالإنترنت وحاول مرة أخرى.";
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const { rows, skipped, scales } = parseResultsWorkbook(buf);
      if (rows.length === 0) {
        importMsg.className = "error-text";
        importMsg.textContent =
          "لم يتم العثور على صفوف صالحة في الملف. تأكد أن الصف الأول يحتوي عناوين الأعمدة مثل: رقم الجلوس، اسم الطالب، الصف الدراسي، ودرجات المواد.";
        return;
      }
      importMsg.textContent = "جارٍ الاستيراد…";
      if (scales) await api("saveSubjectScales", { password: pw, scales });
      const res = await api("importResults", { password: pw, rows });
      importMsg.className = "ok-text";
      importMsg.textContent = `تم استيراد ${res.imported} نتيجة بنجاح${skipped ? `، وتم تخطي ${skipped} صف ناقص البيانات` : ""}${scales ? "، وتم تحديث الدرجات العظمى والصغرى من ورقة الإعدادات في الملف" : ""}.`;
      await refreshData();
    } catch (err) {
      importMsg.className = "error-text";
      importMsg.textContent =
        err instanceof Error && err.message
          ? err.message
          : "تعذر قراءة الملف. تأكد أنه ملف Excel صالح (.xlsx أو .xls).";
    }
  });
  wrap.appendChild(xlBox);

  // Filter + list
  const filterWrap = el("div");
  const fLabel = el("label", "field-label", `البحث في النتائج المسجلة (${data.results.length})`);
  fLabel.htmlFor = "admin-result-filter";
  const filterI = el("input", "input");
  filterI.id = "admin-result-filter";
  filterI.placeholder = "ابحث بالاسم أو رقم الجلوس";
  filterI.style.maxWidth = "28rem";
  filterWrap.append(fLabel, filterI);
  wrap.appendChild(filterWrap);
  const list = el("ul", "stack-sm");
  list.style.padding = "0";
  list.style.margin = "0";
  const delNote = saveNote();
  function renderList() {
    list.innerHTML = "";
    const q = filterI.value.trim();
    const listed = q
      ? data.results.filter((r) => r.studentName.includes(q) || r.seatNumber.includes(q))
      : data.results;
    for (const r of listed.slice(0, 100)) {
      const main = el("span", "row-flex");
      main.style.fontWeight = "600";
      main.append(
        document.createTextNode(
          `${r.studentName} — رقم الجلوس ${r.seatNumber}${r.grade ? ` — ${r.grade}` : ""}`,
        ),
      );
      const badge = outcomeBadge(r.outcome);
      if (badge) main.appendChild(badge);
      list.appendChild(
        listRow(
          main,
          () => {
            editing = r;
            formTitle.textContent = "تعديل نتيجة";
            submit.textContent = "حفظ التعديل";
            cancel.style.display = "";
            nameI.value = r.studentName;
            seatI.value = r.seatNumber;
            gradeI.value = r.grade;
            termI.value = r.term;
            labelI.value = r.gradeLabel;
            if (!["", "ناجح", "دور ثان", "راسب"].includes(r.outcome)) {
              const o = el("option", "", r.outcome);
              o.value = r.outcome;
              outcomeI.appendChild(o);
            }
            outcomeI.value = r.outcome;
            for (const sub of SUBJECTS) {
              const v = r[sub.key];
              scoreInputs[sub.key].value = v === null || v === undefined ? "" : String(v);
            }
            form.scrollIntoView({ behavior: "smooth" });
          },
          () => {
            runSave(delNote, async () => {
              await api("deleteResult", { password: pw, id: r.id });
            });
          },
        ),
      );
    }
  }
  filterI.addEventListener("input", renderList);
  renderList();
  wrap.append(list, delNote.node);
  root.appendChild(wrap);
}

/* ----- Admin: status sheets ----- */

const SHEET_FIELDS = [
  { key: "teacherName", label: "اسم المعلم" },
  { key: "code", label: "كود المعلم (7 أرقام)" },
  { key: "nationalId", label: "الرقم القومي" },
  { key: "jobTitle", label: "الوظيفة" },
  { key: "subject", label: "التخصص / المادة" },
  { key: "qualification", label: "المؤهل الدراسي" },
  { key: "qualificationDate", label: "تاريخ الحصول على المؤهل", date: true },
  { key: "appointmentDate", label: "تاريخ التعيين", date: true },
  { key: "seniorityDate", label: "تاريخ الأقدمية", date: true },
  { key: "currentGrade", label: "الدرجة الحالية" },
  { key: "gradeDate", label: "تاريخ الحصول على الدرجة", date: true },
  { key: "maritalStatus", label: "الحالة الاجتماعية" },
  { key: "address", label: "العنوان" },
  { key: "phone", label: "رقم الهاتف" },
];

function adminSheetsSection(root, sheets, pw) {
  const wrap = el("div", "stack");
  wrap.appendChild(el("h3", "sub-title", "صحائف الحالة"));

  const syncBox = el("div", "card stack-sm");
  const syncNote = saveNote();
  const syncBtn = el("button", "btn btn-primary", "تحديث روابط PDF من مجلد Google Drive");
  syncBtn.type = "button";
  const syncText = el(
    "p",
    "small dim loose",
    "يعرض مجلد «صحائف الحالة - PDF» في Google Drive ويضيف إلى الموقع أي ملف جديد مسمى بكود مكوّن من 7 أرقام. ملحوظة: البحث بالكود في تبويب صحيفة الحالة يبحث في المجلد مباشرة أيضاً، فأي ملف جديد يُرفع باسم الكود يصبح قابلاً للبحث دون انتظار هذا التحديث.",
  );
  syncText.style.margin = "0";
  syncBtn.addEventListener("click", () => {
    syncBtn.disabled = true;
    runSave(syncNote, async () => {
      await api("refreshSheetPdfs", { password: pw });
    }).finally(() => (syncBtn.disabled = false));
  });
  syncBox.append(syncBtn, syncText, syncNote.node);
  wrap.appendChild(syncBox);

  let editing = null;
  const form = adminFormShell("إضافة صحيفة حالة جديدة");
  const formTitle = form.firstChild;
  const inputs = {};
  const grid = el("div", "grid grid-2");
  for (const f of SHEET_FIELDS) {
    const i = textInput("", {
      ariaLabel: f.label,
      type: f.date ? "date" : "text",
    });
    inputs[f.key] = i;
    grid.appendChild(field(f.label, i));
  }
  form.appendChild(grid);
  const pdfI = textInput("", {
    ariaLabel: "رابط ملف PDF لصحيفة الحالة",
    type: "url",
    maxLength: 1000,
  });
  pdfI.dir = "ltr";
  inputs.pdfUrl = pdfI;
  form.appendChild(field("رابط ملف PDF لصحيفة الحالة (Google Drive)", pdfI));
  const notesI = el("textarea", "input");
  notesI.rows = 3;
  notesI.setAttribute("aria-label", "ملاحظات صحيفة الحالة");
  inputs.notes = notesI;
  form.appendChild(field("ملاحظات", notesI));
  const formErr = el("p", "error-text", "");
  const note = saveNote();
  const submit = el("button", "btn btn-primary", "إضافة الصحيفة");
  submit.type = "submit";
  const cancel = el("button", "btn btn-plain", "إلغاء التعديل");
  cancel.type = "button";
  cancel.style.display = "none";
  const btnRow = el("div", "row-flex");
  btnRow.append(submit, cancel, note.node);
  form.append(formErr, btnRow);

  function resetForm() {
    editing = null;
    formTitle.textContent = "إضافة صحيفة حالة جديدة";
    submit.textContent = "إضافة الصحيفة";
    cancel.style.display = "none";
    for (const k of Object.keys(inputs)) inputs[k].value = "";
    formErr.textContent = "";
  }
  cancel.addEventListener("click", resetForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!inputs.teacherName.value.trim()) {
      formErr.textContent = "اكتب اسم المعلم أولاً";
      return;
    }
    const codeValue = inputs.code.value.trim();
    if (codeValue && !/^\d{7}$/.test(codeValue)) {
      formErr.textContent = "كود المعلم يجب أن يتكون من 7 أرقام";
      return;
    }
    formErr.textContent = "";
    const payload = { password: pw, id: editing ? editing.id : null };
    for (const f of SHEET_FIELDS)
      payload[f.key] = f.key === "code" ? codeValue : inputs[f.key].value;
    payload.notes = inputs.notes.value;
    payload.pdfUrl = inputs.pdfUrl.value.trim();
    submit.disabled = true;
    runSave(note, async () => {
      await api("saveSheet", payload);
    })
      .then((ok) => {
        if (ok) resetForm();
      })
      .finally(() => (submit.disabled = false));
  });
  wrap.appendChild(form);

  const list = el("ul", "stack-sm");
  list.style.padding = "0";
  list.style.margin = "0";
  const delNote = saveNote();
  for (const s of sheets || []) {
    const main = el("span", "");
    main.style.fontWeight = "600";
    main.textContent =
      (s.teacherName || "صحيفة بدون اسم") +
      (s.code ? ` — الكود ${s.code}` : "") +
      (s.jobTitle ? ` — ${s.jobTitle}` : "") +
      (s.pdfUrl ? " — يوجد ملف PDF" : "");
    list.appendChild(
      listRow(
        main,
        () => {
          editing = s;
          formTitle.textContent = "تعديل صحيفة حالة";
          submit.textContent = "حفظ التعديل";
          cancel.style.display = "";
          for (const f of SHEET_FIELDS) inputs[f.key].value = s[f.key] ?? "";
          inputs.notes.value = s.notes;
          inputs.pdfUrl.value = s.pdfUrl;
          form.scrollIntoView({ behavior: "smooth" });
        },
        () => {
          runSave(delNote, async () => {
            await api("deleteSheet", { password: pw, id: s.id });
          });
        },
      ),
    );
  }
  wrap.append(list, delNote.node);
  root.appendChild(wrap);
}

/* ----- Admin: export / migration ----- */

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const url = String(reader.result || "");
      const comma = url.indexOf(",");
      resolve({
        dataBase64: comma >= 0 ? url.slice(comma + 1) : "",
        mimeType: blob.type || "application/octet-stream",
      });
    };
    reader.readAsDataURL(blob);
  });
}

function adminExport(root, pw) {
  const wrap = el("div", "stack");
  wrap.appendChild(el("h3", "sub-title", "نسخة الكود والترحيل إلى Cloudflare"));
  const info = el("div", "card stack-sm loose");
  const p1 = el("p", "", "");
  p1.style.margin = "0";
  p1.append(
    document.createTextNode(
      "هذه النسخة المستقلة من الموقع تعمل على Cloudflare Workers مع قاعدة بيانات D1، وكودها محفوظ في مستودع GitHub باسم ",
    ),
  );
  const repo = el("bdi", "", "qaria-7");
  repo.dir = "ltr";
  repo.style.fontWeight = "700";
  p1.append(repo, document.createTextNode("."));
  const p2 = el(
    "p",
    "",
    "كلمة مرور الإدارة وباقي الأسرار لا تُكتب داخل الكود أبداً: تُضبط في Cloudflare كمتغيرات سرية، وربط Google (قراءة ورقة «النتائج» والبحث في مجلد صحائف الحالة) يعمل بحساب خدمة Google خاص بهذه النسخة.",
  );
  p2.style.margin = "0";
  info.append(p1, p2);
  wrap.appendChild(info);

  const box = el("div", "card stack-sm");
  box.appendChild(el("p", "", "بيانات الموقع الحالية"));
  box.firstChild.style.fontWeight = "700";
  box.firstChild.style.margin = "0";
  const text = el(
    "p",
    "small dim loose",
    "نزّل ملفاً واحداً بصيغة JSON يحمل كل بيانات الموقع: إعدادات المدرسة وإحصائياتها، الدرجات العظمى والصغرى للمواد، الأخبار وصورها، أعضاء هيئة التدريس وصورهم، نتائج الامتحانات، وصحائف الحالة بروابط ملفاتها. هذا الملف هو النسخة الاحتياطية الكاملة للموقع، ومنه يُولَّد ملف زرع قاعدة البيانات (seed.sql) عند إعداد أي نسخة جديدة.",
  );
  text.style.margin = "0";
  box.appendChild(text);
  const row = el("div", "row-flex");
  const btn = el("button", "btn btn-primary", "تنزيل بيانات الموقع (JSON)");
  btn.type = "button";
  const msg = el("span", "", "");
  row.append(btn, msg);
  box.appendChild(row);
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "جارٍ تجهيز الملف…";
    msg.textContent = "";
    msg.className = "";
    try {
      const data = await api("exportSiteData", { password: pw });
      const embed = async (ref) => {
        if (!ref) return null;
        const res = await fetch(ref.url);
        if (!res.ok) throw new Error("image");
        return await blobToBase64(await res.blob());
      };
      const out = {
        format: data.format,
        version: data.version,
        exportedAt: data.exportedAt,
        settings: data.settings,
        news: [],
        teachers: [],
        results: data.results,
        statusSheets: data.statusSheets,
      };
      for (const n of data.news) {
        out.news.push({
          id: n.id, title: n.title, body: n.body, newsDate: n.newsDate,
          image: await embed(n.image), imageFit: n.imageFit,
          imageZoom: n.imageZoom, imagePosX: n.imagePosX, imagePosY: n.imagePosY,
        });
      }
      for (const t of data.teachers) {
        out.teachers.push({
          id: t.id, name: t.name, jobTitle: t.jobTitle, subject: t.subject,
          qualification: t.qualification, photo: await embed(t.photo),
          imageFit: t.imageFit, imageZoom: t.imageZoom,
          imagePosX: t.imagePosX, imagePosY: t.imagePosY, sortOrder: t.sortOrder,
        });
      }
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "qaria-7-site-data.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      msg.className = "ok-text";
      msg.textContent = "تم تنزيل ملف بيانات الموقع.";
    } catch {
      msg.className = "error-text";
      msg.textContent = "تعذر تجهيز ملف التصدير، حاول مرة أخرى.";
    } finally {
      btn.disabled = false;
      btn.textContent = "تنزيل بيانات الموقع (JSON)";
    }
  });
  wrap.appendChild(box);
  root.appendChild(wrap);
}

/* ----- Admin shell ----- */

let adminSection = "settings";

function viewAdmin(root, data) {
  if (!adminPw) {
    const wrap = el("div", "login-box stack-sm");
    wrap.appendChild(sectionTitle("دخول الإدارة"));
    const form = el("form", "card stack-sm");
    const pwI = textInput("", {
      ariaLabel: "كلمة مرور الإدارة",
      type: "password",
      maxLength: 64,
    });
    const err = el("p", "error-text", "");
    const submit = el("button", "btn btn-primary", "دخول");
    submit.type = "submit";
    submit.style.width = "100%";
    form.append(field("كلمة مرور الإدارة", pwI), err, submit);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!pwI.value) return;
      submit.disabled = true;
      err.textContent = "";
      try {
        const res = await api("adminLogin", { password: pwI.value });
        if (res.ok) {
          adminPw = pwI.value;
          try {
            sessionStorage.setItem("school-admin-pw", adminPw);
          } catch {
            /* تجاهل */
          }
          await refreshData();
        } else {
          err.textContent = "كلمة المرور غير صحيحة، حاول مرة أخرى";
        }
      } catch {
        err.textContent = "حدث خطأ، حاول مرة أخرى";
      } finally {
        submit.disabled = false;
      }
    });
    wrap.appendChild(form);
    root.appendChild(wrap);
    return;
  }

  const wrap = el("div", "stack");
  const head = el("div", "row-between");
  head.appendChild(sectionTitle("لوحة إدارة الموقع"));
  const logout = el("button", "btn btn-plain", "تسجيل الخروج");
  logout.type = "button";
  logout.addEventListener("click", () => {
    try {
      sessionStorage.removeItem("school-admin-pw");
    } catch {
      /* تجاهل */
    }
    adminPw = null;
    adminSheets = null;
    renderTab();
  });
  head.appendChild(logout);
  wrap.appendChild(head);

  const sections = [
    { id: "settings", label: "بيانات المدرسة" },
    { id: "news", label: "الأخبار" },
    { id: "teachers", label: "هيئة التدريس" },
    { id: "results", label: "النتائج" },
    { id: "sheets", label: "صحائف الحالة" },
    { id: "export", label: "نسخة الكود والترحيل" },
  ];
  const nav = el("div", "admin-sections");
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", "أقسام الإدارة");
  for (const sec of sections) {
    const b = el(
      "button",
      `tab-btn${adminSection === sec.id ? " active" : ""}`,
      sec.label,
    );
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", adminSection === sec.id ? "true" : "false");
    b.addEventListener("click", () => {
      adminSection = sec.id;
      renderTab();
    });
    nav.appendChild(b);
  }
  wrap.appendChild(nav);

  const body = el("div");
  if (adminSection === "settings") adminSettings(body, data, adminPw);
  else if (adminSection === "news") adminNews(body, data, adminPw);
  else if (adminSection === "teachers") adminTeachers(body, data, adminPw);
  else if (adminSection === "results") adminResults(body, data, adminPw);
  else if (adminSection === "sheets") {
    if (adminSheets === null) {
      body.appendChild(el("p", "dim", "جارٍ تحميل صحائف الحالة…"));
      api("getSheets", { password: adminPw })
        .then((res) => {
          adminSheets = res.sheets;
          renderTab();
        })
        .catch(() => {
          body.innerHTML = "";
          body.appendChild(el("p", "error-text", "تعذر تحميل صحائف الحالة."));
        });
    } else {
      adminSheetsSection(body, adminSheets, adminPw);
    }
  } else if (adminSection === "export") adminExport(body, adminPw);
  wrap.appendChild(body);
  root.appendChild(wrap);
}

/* ------------------------------ Boot ------------------------------ */

refreshData().catch(() => {
  $main.innerHTML = "";
  const wrap = el("div");
  wrap.style.paddingBlock = "4rem";
  wrap.style.textAlign = "center";
  wrap.appendChild(el("p", "", "تعذر تحميل بيانات الموقع."));
  wrap.firstChild.style.fontSize = "1.125rem";
  wrap.firstChild.style.fontWeight = "600";
  const retry = el("button", "btn btn-primary", "إعادة المحاولة");
  retry.type = "button";
  retry.style.marginTop = "1rem";
  retry.addEventListener("click", () => location.reload());
  wrap.appendChild(retry);
  $main.appendChild(wrap);
});
