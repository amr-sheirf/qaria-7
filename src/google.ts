// ربط Google للنسخة المستقلة: حساب خدمة (Service Account) يقرأ جدول
// قاعدة البيانات ومجلد صحائف الحالة على Google Drive مباشرة من الـ Worker.
//
// الإعداد (مرة واحدة):
//  1. من Google Cloud Console أنشئ حساب خدمة وفعّل له Drive API وSheets API.
//  2. أنشئ مفتاح JSON للحساب، وشارك مع بريده الإلكتروني:
//     - جدول «قاعدة بيانات مدرسة قرية 7 الابتدائية» (قارئ)
//     - مجلد «صحائف الحالة - PDF» (قارئ)
//  3. ضع محتوى ملف الـ JSON كاملاً سراً في Cloudflare:
//       npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON
//
// بدون هذا السر تعمل كل وظائف الموقع عدا «تحديث النتائج من Drive»
// و«مزامنة مجلد الصحائف» والبحث المباشر في المجلد للأكواد غير المحفوظة.

export interface GoogleEnv {
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  GOOGLE_SPREADSHEET_ID?: string;
  GOOGLE_DRIVE_FOLDER_ID?: string;
}

interface ServiceAccount {
  client_email: string;
  private_key: string;
}

function parseServiceAccount(env: GoogleEnv): ServiceAccount | null {
  const raw = env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (
      typeof parsed.client_email === "string" &&
      typeof parsed.private_key === "string"
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key,
      };
    }
  } catch {
    /* سر غير صالح */
  }
  return null;
}

export function googleConfigured(env: GoogleEnv): boolean {
  return parseServiceAccount(env) !== null;
}

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes =
    typeof data === "string"
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return await crypto.subtle.importKey(
    "pkcs8",
    der.buffer as ArrayBuffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

let tokenCache: { token: string; expiresAt: number } | null = null;

async function accessToken(env: GoogleEnv): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 60_000) {
    return tokenCache.token;
  }
  const sa = parseServiceAccount(env);
  if (!sa) throw new Error("لم يُضبط حساب خدمة Google (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const key = await importPrivateKey(sa.private_key);
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(`${header}.${claim}`),
  );
  const jwt = `${header}.${claim}.${b64url(sig)}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`تعذر الحصول على رمز وصول Google (${res.status})`);
  }
  const json = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  tokenCache = {
    token: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return json.access_token;
}

async function googleFetch(env: GoogleEnv, url: string): Promise<unknown> {
  const token = await accessToken(env);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`طلب Google فشل (${res.status})`);
  }
  return (await res.json()) as unknown;
}

export interface DriveFileRef {
  name: string;
  webViewLink: string;
}

interface DriveListResponse {
  files?: { name?: string; webViewLink?: string; mimeType?: string }[];
  nextPageToken?: string;
}

async function listDriveFiles(
  env: GoogleEnv,
  query: string,
): Promise<DriveFileRef[]> {
  const out: DriveFileRef[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: query,
      pageSize: "100",
      fields: "files(name,mimeType,webViewLink),nextPageToken",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const json = (await googleFetch(
      env,
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    )) as DriveListResponse;
    for (const f of json.files ?? []) {
      if (typeof f.name === "string" && typeof f.webViewLink === "string") {
        out.push({ name: f.name, webViewLink: f.webViewLink });
      }
    }
    pageToken = json.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

// يبحث في مجلد صحائف الحالة عن ملف باسم الكود مباشرة.
export async function findSheetFileInDrive(
  env: GoogleEnv,
  code: string,
): Promise<DriveFileRef[]> {
  const folderId = env.GOOGLE_DRIVE_FOLDER_ID;
  if (!folderId) return [];
  const exact = await listDriveFiles(
    env,
    `'${folderId}' in parents and name = '${code}.pdf' and trashed = false`,
  );
  if (exact.length > 0) return exact;
  const near = await listDriveFiles(
    env,
    `'${folderId}' in parents and name contains '${code}' and trashed = false`,
  );
  return near.filter((f) => f.name.replace(/\.pdf$/i, "") === code);
}

// يعرض كل ملفات مجلد صحائف الحالة.
export async function listSheetFolder(env: GoogleEnv): Promise<DriveFileRef[]> {
  const folderId = env.GOOGLE_DRIVE_FOLDER_ID;
  if (!folderId) return [];
  return await listDriveFiles(
    env,
    `'${folderId}' in parents and trashed = false`,
  );
}

// يقرأ ورقة من جدول قاعدة البيانات ويعيدها مصفوفة صفوف من النصوص.
export async function readSheetValues(
  env: GoogleEnv,
  range: string,
): Promise<string[][]> {
  const id = env.GOOGLE_SPREADSHEET_ID;
  if (!id) return [];
  const json = (await googleFetch(
    env,
    `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}`,
  )) as { values?: unknown[][] };
  return (json.values ?? []).map((row) =>
    row.map((c) => (c === null || c === undefined ? "" : String(c))),
  );
}

// أسماء أوراق الجدول (للتحقق من وجود ورقة «الدرجات العظمى والصغرى»).
export async function listSpreadsheetTabs(env: GoogleEnv): Promise<string[]> {
  const id = env.GOOGLE_SPREADSHEET_ID;
  if (!id) return [];
  const json = (await googleFetch(
    env,
    `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=sheets(properties(title))`,
  )) as { sheets?: { properties?: { title?: string } }[] };
  return (json.sheets ?? [])
    .map((s) => s.properties?.title ?? "")
    .filter((t) => t !== "");
}
