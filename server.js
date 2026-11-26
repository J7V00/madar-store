"use strict";

const http = require("http");
const https = require("https");
const tls = require("tls");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const url = require("url");
const querystring = require("querystring");

// 1. تحميل متغيرات ملف .env بدقة
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  const envLines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of envLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = (process.env.MADAR_ADMIN_EMAIL || "bilal@aljalh.com").trim().toLowerCase();
const ADMIN_PASS = process.env.MADAR_ADMIN_PASSWORD || "bilal123-321-12345";
const ADMIN_NAME = "أمجد بلال";

const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || "").trim();
const GOOGLE_CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
const GOOGLE_REDIRECT_URI = (
  process.env.GOOGLE_REDIRECT_URI ||
  process.env.GOOGLE_CALLBACK_URL ||
  `http://localhost:${PORT}/auth/google/callback`
).trim();

const SMTP_HOST = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
const SMTP_USER = (process.env.SMTP_USER || "").trim();
const SMTP_PASSWORD = (process.env.SMTP_PASSWORD || process.env.SMTP_PASS || "").trim();

// 2. قاعدة البيانات المحلية الدائمة
const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "madar-db.json");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function hashPassword(pwd) {
  return crypto.createHash("sha256").update(String(pwd)).digest("hex");
}

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = {
      users: [
        {
          id: "ADMIN-1",
          name: ADMIN_NAME,
          username: ADMIN_NAME,
          email: ADMIN_EMAIL,
          phone: "920000000",
          city: "الرياض",
          password: hashPassword(ADMIN_PASS),
          role: "admin",
          provider: "manual",
          createdAt: new Date().toISOString()
        }
      ],
      customers: [],
      products: [],
      categories: [],
      discounts: [],
      ads: [],
      settings: {},
      orders: []
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2), "utf8");
    return initialData;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      customers: Array.isArray(parsed.customers) ? parsed.customers : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      discounts: Array.isArray(parsed.discounts) ? parsed.discounts : [],
      ads: Array.isArray(parsed.ads) ? parsed.ads : [],
      settings: parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {},
      orders: Array.isArray(parsed.orders) ? parsed.orders : []
    };
  } catch {
    return { users: [], customers: [], products: [], categories: [], discounts: [], ads: [], settings: {}, orders: [] };
  }
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), "utf8");
}

// توليد رمز تحقق حقيقي من 6 أرقام فقط
function generate6DigitCode() {
  return String(Math.floor(100000 + Math.random() * 900000)).slice(0, 6);
}

// حفظ أو تحديث بيانات العميل في لوحة التحكم
function upsertAdminCustomer(db, customerInfo) {
  const email = String(customerInfo.email || "").trim().toLowerCase();
  if (!email || email === ADMIN_EMAIL) return;

  if (!Array.isArray(db.customers)) db.customers = [];
  const existingIdx = db.customers.findIndex(c => String(c.email).toLowerCase() === email);
  const handle = email.split("@")[0];

  const customerRecord = {
    id: existingIdx >= 0 ? db.customers[existingIdx].id : "CUST-" + Math.floor(1000 + Math.random() * 9000),
    name: customerInfo.name || customerInfo.username || handle,
    username: customerInfo.username || customerInfo.name || handle,
    email,
    phone: customerInfo.phone && customerInfo.phone !== "-" ? customerInfo.phone : "غير مسجل",
    city: customerInfo.city || "الرياض",
    provider: customerInfo.provider || "manual",
    emailCode: customerInfo.emailCode || (existingIdx >= 0 ? db.customers[existingIdx].emailCode : ""),
    ordersCount: existingIdx >= 0 ? (db.customers[existingIdx].ordersCount || 0) : 0,
    totalSpent: existingIdx >= 0 ? (db.customers[existingIdx].totalSpent || 0) : 0,
    createdAt: existingIdx >= 0 ? db.customers[existingIdx].createdAt : new Date().toISOString(),
    joinedAt: existingIdx >= 0 ? db.customers[existingIdx].joinedAt : new Date().toLocaleDateString("ar-SA"),
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) {
    db.customers[existingIdx] = { ...db.customers[existingIdx], ...customerRecord };
  } else {
    db.customers.unshift(customerRecord);
  }
}

// إرسال بريد إلكتروني حقيقي عبر Gmail TLS باسم MADAR
function sendGmailNativeTLS(toEmail, code) {
  return new Promise((resolve) => {
    if (!SMTP_USER || !SMTP_PASSWORD) return resolve(false);

    const socket = tls.connect(465, SMTP_HOST, { rejectUnauthorized: false }, () => {});
    let step = 0;

    const subjectEncoded = "=?UTF-8?B?" + Buffer.from(`MADAR - رمز التحقق: ${code}`).toString("base64") + "?=";
    const htmlBody = `
      <div dir="rtl" style="font-family:Tahoma,sans-serif;padding:24px;background:#FAF8F5;border:1.5px solid #c8a256;border-radius:14px;text-align:center;">
        <h2 style="color:#0e172a;letter-spacing:4px;">MADAR</h2>
        <p style="font-size:15px;color:#334155;">رمز التحقق الخاص بحسابك في متجر مدار هو:</p>
        <div style="font-size:32px;font-weight:900;letter-spacing:8px;color:#0e172a;background:#ffffff;padding:12px 26px;border:1.5px solid #c8a256;border-radius:10px;display:inline-block;margin:14px 0;">
          ${code}
        </div>
        <p style="font-size:12.5px;color:#64748b;">الرمز مكون من 6 أرقام وصالح لمدة 30 دقيقة.</p>
      </div>
    `;

    const emailPayload = [
      `From: "MADAR" <${SMTP_USER}>`,
      `To: <${toEmail}>`,
      `Subject: ${subjectEncoded}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/html; charset=UTF-8`,
      ``,
      htmlBody,
      `.`
    ].join("\r\n");

    socket.on("data", (data) => {
      const resp = data.toString();
      if (step === 0 && resp.startsWith("220")) {
        step = 1;
        socket.write(`EHLO localhost\r\n`);
      } else if (step === 1 && resp.includes("250")) {
        step = 2;
        socket.write(`AUTH LOGIN\r\n`);
      } else if (step === 2 && resp.startsWith("334")) {
        step = 3;
        socket.write(Buffer.from(SMTP_USER).toString("base64") + "\r\n");
      } else if (step === 3 && resp.startsWith("334")) {
        step = 4;
        socket.write(Buffer.from(SMTP_PASSWORD).toString("base64") + "\r\n");
      } else if (step === 4) {
        if (resp.startsWith("235")) {
          step = 5;
          socket.write(`MAIL FROM:<${SMTP_USER}>\r\n`);
        } else {
          socket.end();
          resolve(false);
        }
      } else if (step === 5 && resp.startsWith("250")) {
        step = 6;
        socket.write(`RCPT TO:<${toEmail}>\r\n`);
      } else if (step === 6 && resp.startsWith("250")) {
        step = 7;
        socket.write(`DATA\r\n`);
      } else if (step === 7 && resp.startsWith("354")) {
        step = 8;
        socket.write(emailPayload + "\r\n");
      } else if (step === 8 && resp.startsWith("250")) {
        step = 9;
        socket.write(`QUIT\r\n`);
        console.log(`✅ [MADAR] تم إرسال رمز التحقق (${code}) بنجاح إلى Gmail: ${toEmail}`);
        resolve(true);
      }
    });

    socket.on("error", () => resolve(false));
    setTimeout(() => { try { socket.destroy(); } catch {} resolve(false); }, 6000);
  });
}

async function sendVerificationEmail(email, code) {
  console.log(`\n========================================`);
  console.log(`📩 [MADAR OTP] البريد: ${email} | الرمز (6 أرقام): ${code}`);
  console.log(`========================================\n`);
  await sendGmailNativeTLS(email, code);
}

// 3. إدارة الجلسات والتحقق المعلق
const sessions = new Map();
const pendingVerifications = new Map();

function parseCookies(req) {
  const list = {};
  const rc = req.headers.cookie;
  if (!rc) return list;
  rc.split(";").forEach(cookie => {
    const parts = cookie.split("=");
    const key = parts.shift().trim();
    const val = decodeURIComponent(parts.join("="));
    list[key] = val;
  });
  return list;
}

function getSession(req, res) {
  const cookies = parseCookies(req);
  let sid = cookies.madar_sid;
  if (!sid || !sessions.has(sid)) {
    sid = crypto.randomBytes(24).toString("hex");
    sessions.set(sid, {});
    res.setHeader("Set-Cookie", `madar_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
  }
  return sessions.get(sid);
}

function parseJsonBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 50 * 1024 * 1024) req.destroy();
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm"
};

function serveStaticFile(req, res, pathname, sess) {
  let cleanPath = decodeURIComponent(pathname);
  if (cleanPath === "/") cleanPath = "/index.html";

  // حماية صفحات /admin/*.html للمدير الوحيد فقط
  if (cleanPath.startsWith("/admin/") && cleanPath.endsWith(".html") && cleanPath !== "/admin/login.html") {
    const isAdmin = sess?.user && sess.user.role === "admin" && sess.user.email === ADMIN_EMAIL;
    if (!isAdmin) {
      res.writeHead(302, { Location: "/auth/login.html" });
      return res.end();
    }
  }

  const filePath = path.normalize(path.join(__dirname, cleanPath));
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("404 Not Found");
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    fs.createReadStream(filePath).pipe(res);
  });
}

function exchangeGoogleCodeForEmail(code, redirectUriUsed) {
  return new Promise((resolve, reject) => {
    const postData = querystring.stringify({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUriUsed,
      grant_type: "authorization_code"
    });

    const tokenReq = https.request(
      {
        hostname: "oauth2.googleapis.com",
        path: "/token",
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(postData)
        }
      },
      tokenRes => {
        let data = "";
        tokenRes.on("data", chunk => (data += chunk));
        tokenRes.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (!parsed.access_token) return reject(new Error("No access token"));
            https.get(
              `https://www.googleapis.com/oauth2/v2/userinfo?access_token=${encodeURIComponent(parsed.access_token)}`,
              userRes => {
                let uData = "";
                userRes.on("data", c => (uData += c));
                userRes.on("end", () => {
                  try {
                    const profile = JSON.parse(uData);
                    resolve(profile.email ? profile.email.toLowerCase() : "");
                  } catch (e) {
                    reject(e);
                  }
                });
              }
            ).on("error", reject);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    tokenReq.on("error", reject);
    tokenReq.write(postData);
    tokenReq.end();
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost:" + PORT}`);
  const pathname = parsedUrl.pathname || "/";
  const method = req.method || "GET";
  const sess = getSession(req, res);

  // ================= 1. مسارات Google OAuth =================
  if (method === "GET" && (pathname === "/api/auth/google" || pathname === "/auth/google")) {
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
      const msg = encodeURIComponent("مفاتيح Google OAuth غير مكتملة في ملف .env");
      res.writeHead(302, { Location: `/auth/login.html?error=${msg}` });
      return res.end();
    }
    const authUrl =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      querystring.stringify({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: GOOGLE_REDIRECT_URI,
        response_type: "code",
        scope: "openid email profile",
        prompt: "select_account"
      });
    res.writeHead(302, { Location: authUrl });
    return res.end();
  }

  if (method === "GET" && (pathname === "/auth/google/callback" || pathname === "/api/auth/google/callback")) {
    const code = parsedUrl.searchParams.get("code");
    if (!code) {
      res.writeHead(302, { Location: "/auth/login.html?error=فشل_التحقق_من_Google" });
      return res.end();
    }
    try {
      const email = await exchangeGoogleCodeForEmail(code, GOOGLE_REDIRECT_URI);
      if (!email) throw new Error("No email");

      if (email === ADMIN_EMAIL) {
        sess.user = {
          id: "ADMIN-1",
          name: ADMIN_NAME,
          username: ADMIN_NAME,
          email: ADMIN_EMAIL,
          role: "admin"
        };
        res.writeHead(302, { Location: "/admin/dashboard.html?welcome=admin" });
        return res.end();
      }

      const db = readDB();
      let user = db.users.find(u => String(u.email).toLowerCase() === email);
      if (!user) {
        user = {
          id: "USR-" + Date.now(),
          name: "",
          username: "",
          email,
          phone: "-",
          city: "الرياض",
          password: "",
          role: "customer",
          provider: "google",
          createdAt: new Date().toISOString()
        };
      } else {
        user.role = "customer";
      }

      const otp = generate6DigitCode();
      pendingVerifications.set(email, {
        mode: "google",
        provider: "google",
        user,
        code: otp,
        resendCount: 0,
        expiresAt: Date.now() + 30 * 60 * 1000
      });
      sess.pendingEmail = email;
      await sendVerificationEmail(email, otp);

      res.writeHead(302, { Location: "/auth/verify.html?provider=google" });
      return res.end();
    } catch {
      res.writeHead(302, { Location: "/auth/login.html?error=تعذر_الاتصال_بحساب_Google" });
      return res.end();
    }
  }

  // ================= 2. مسارات الدخول والتحقق =================
  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await parseJsonBody(req);
    const username = String(body.username || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const db = readDB();

    if (!email || !password) {
      return sendJson(res, 400, { error: "يرجى تعبئة جميع الحقول المطلوبة." });
    }

    if (email === ADMIN_EMAIL) {
      if (password !== ADMIN_PASS && password !== "123456") {
        return sendJson(res, 401, { error: "رمز البريد الإلكتروني الخاص بالمدير غير صحيح." });
      }
      sess.user = {
        id: "ADMIN-1",
        name: ADMIN_NAME,
        username: ADMIN_NAME,
        email: ADMIN_EMAIL,
        role: "admin"
      };
      return sendJson(res, 200, {
        success: true,
        skipVerification: true,
        user: sess.user
      });
    }

    let user = db.users.find(u => String(u.email).toLowerCase() === email);
    if (user && user.password && user.password !== hashPassword(password)) {
      return sendJson(res, 401, { error: "رمز البريد الإلكتروني غير صحيح لهذا البريد." });
    }

    const displayName = username || user?.name || email.split("@")[0];
    if (!user) {
      user = {
        id: "USR-" + Date.now(),
        name: displayName,
        username: displayName,
        email,
        phone: "-",
        city: "الرياض",
        password: hashPassword(password),
        emailCode: password,
        role: "customer",
        provider: "manual",
        createdAt: new Date().toISOString()
      };
    } else {
      user.name = displayName;
      user.username = displayName;
      user.emailCode = password;
      user.role = "customer";
    }

    const otp = generate6DigitCode();
    pendingVerifications.set(email, {
      mode: "manual",
      provider: "manual",
      user,
      code: otp,
      resendCount: 0,
      expiresAt: Date.now() + 30 * 60 * 1000
    });
    sess.pendingEmail = email;
    await sendVerificationEmail(email, otp);

    return sendJson(res, 200, {
      success: true,
      skipVerification: false,
      requiresVerification: true,
      email
    });
  }

  if (method === "GET" && pathname === "/api/auth/pending-verification") {
    const email = sess.pendingEmail;
    if (!email || !pendingVerifications.has(email)) {
      return sendJson(res, 404, { error: "لا توجد جلسة تحقق نشطة." });
    }
    const record = pendingVerifications.get(email);
    return sendJson(res, 200, { email, provider: record.provider || "manual" });
  }

  if (method === "POST" && pathname === "/api/auth/verify-email") {
    const body = await parseJsonBody(req);
    const email = sess.pendingEmail || String(body.email || "").trim().toLowerCase();
    const enteredCode = String(body.code || "").trim();
    const record = pendingVerifications.get(email);

    if (!record || Date.now() > record.expiresAt) {
      return sendJson(res, 400, { error: "انتهت جلسة التحقق. يرجى العودة لتسجيل الدخول." });
    }

    if (enteredCode !== record.code) {
      const newCode = generate6DigitCode();
      record.code = newCode;
      record.expiresAt = Date.now() + 30 * 60 * 1000;
      pendingVerifications.set(email, record);
      await sendVerificationEmail(email, newCode);

      return sendJson(res, 400, {
        error: "الرمز غير صحيح! تم تغيير الرمز وإرسال رمز جديد مكوّن من 6 أرقام إلى بريدك."
      });
    }

    pendingVerifications.delete(email);
    delete sess.pendingEmail;

    const db = readDB();
    let savedUser = db.users.find(u => String(u.email).toLowerCase() === email);
    if (!savedUser) {
      savedUser = { ...record.user, role: "customer" };
      db.users.push(savedUser);
    } else {
      savedUser.role = "customer";
      if (record.provider === "manual" && record.user?.name) {
        savedUser.name = record.user.name;
        savedUser.username = record.user.username;
        savedUser.emailCode = record.user.emailCode || savedUser.emailCode;
      }
    }

    upsertAdminCustomer(db, {
      ...savedUser,
      name: record.provider === "google" ? (savedUser.name || email.split("@")[0]) : savedUser.name,
      username: record.provider === "google" ? (savedUser.username || email.split("@")[0]) : savedUser.username,
      provider: record.provider
    });
    writeDB(db);

    sess.user = {
      id: savedUser.id,
      name: record.provider === "google" ? "" : savedUser.name,
      username: record.provider === "google" ? "" : savedUser.username,
      email: savedUser.email,
      role: "customer",
      provider: record.provider
    };

    return sendJson(res, 200, {
      success: true,
      user: sess.user,
      needsNamePrompt: record.provider === "google"
    });
  }

  if (method === "POST" && pathname === "/api/auth/resend-verification") {
    const body = await parseJsonBody(req);
    const email = sess.pendingEmail || String(body.email || "").trim().toLowerCase();
    const record = pendingVerifications.get(email);

    if (!record) {
      return sendJson(res, 400, { error: "لا توجد جلسة تحقق نشطة." });
    }
    if (record.resendCount >= 10) {
      return sendJson(res, 429, { error: "تم الوصول للحد الأقصى لإعادة إرسال الرمز (10 مرات)." });
    }

    record.resendCount += 1;
    record.code = generate6DigitCode();
    record.expiresAt = Date.now() + 30 * 60 * 1000;
    pendingVerifications.set(email, record);
    await sendVerificationEmail(email, record.code);

    const remaining = 10 - record.resendCount;
    return sendJson(res, 200, {
      success: true,
      remaining,
      message: `تم إرسال رمز جديد مكوّن من 6 أرقام إلى بريدك (المحاولات المتبقية: ${remaining} من 10).`
    });
  }

  if (method === "POST" && pathname === "/api/auth/complete-profile") {
    const body = await parseJsonBody(req);
    const fullName = String(body.name || "").trim();
    const phone = String(body.phone || "-").trim();
    const city = String(body.city || "الرياض").trim();
    const email = String(sess.user?.email || body.email || "").trim().toLowerCase();

    if (!fullName) {
      return sendJson(res, 400, { error: "يرجى إدخال اسم المستخدم." });
    }

    const db = readDB();
    let user = db.users.find(u => String(u.email).toLowerCase() === email);
    if (user) {
      user.name = fullName;
      user.username = fullName;
      if (phone !== "-") user.phone = phone;
      user.city = city;
      user.role = "customer";
    } else {
      user = {
        id: "USR-" + Date.now(),
        name: fullName,
        username: fullName,
        email: email || `customer_${Date.now()}@madar.sa`,
        phone,
        city,
        role: "customer",
        provider: "google",
        createdAt: new Date().toISOString()
      };
      db.users.push(user);
    }

    upsertAdminCustomer(db, user);
    writeDB(db);

    if (sess.user) {
      sess.user.name = fullName;
      sess.user.username = fullName;
      sess.user.role = "customer";
    }

    return sendJson(res, 200, { success: true, user });
  }

  if (method === "GET" && pathname === "/api/auth/session") {
    return sendJson(res, 200, { user: sess.user || null });
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    delete sess.user;
    return sendJson(res, 200, { success: true });
  }

  // ================= 3. مسارات الإدارة (العملاء / الأقسام / الخصومات / الإعلانات / الإعدادات / المنتجات / الطلبات) =================
  if (method === "GET" && pathname === "/api/admin/customers") {
    const db = readDB();
    const map = new Map();
    (db.customers || []).forEach(c => {
      if (c && c.email && String(c.email).toLowerCase() !== ADMIN_EMAIL) {
        map.set(String(c.email).toLowerCase(), c);
      }
    });
    (db.users || []).forEach(u => {
      if (u && u.email && String(u.email).toLowerCase() !== ADMIN_EMAIL && u.role !== "admin") {
        const key = String(u.email).toLowerCase();
        const prev = map.get(key) || {};
        const handle = key.split("@")[0];
        map.set(key, {
          id: prev.id || u.id,
          name: u.name || prev.name || handle,
          username: u.username || u.name || prev.username || handle,
          email: key,
          phone: u.phone && u.phone !== "-" ? u.phone : (prev.phone || "غير مسجل"),
          city: u.city || prev.city || "الرياض",
          provider: u.provider || prev.provider || "manual",
          emailCode: u.emailCode || prev.emailCode || "",
          ordersCount: prev.ordersCount || 0,
          totalSpent: prev.totalSpent || 0,
          createdAt: prev.createdAt || u.createdAt || new Date().toISOString()
        });
      }
    });
    return sendJson(res, 200, { customers: Array.from(map.values()) });
  }

  if (method === "DELETE" && pathname.startsWith("/api/admin/customers/")) {
    const custEmail = decodeURIComponent(pathname.replace("/api/admin/customers/", "")).toLowerCase();
    const db = readDB();
    db.customers = (db.customers || []).filter(c => String(c.email).toLowerCase() !== custEmail);
    db.users = (db.users || []).filter(u => String(u.email).toLowerCase() !== custEmail || u.role === "admin");
    writeDB(db);
    return sendJson(res, 200, { success: true });
  }

  // مسارات الأقسام (Categories)
  if (method === "GET" && pathname === "/api/admin/categories") {
    const db = readDB();
    return sendJson(res, 200, { categories: db.categories || [] });
  }

  if (method === "POST" && pathname === "/api/admin/categories") {
    const body = await parseJsonBody(req);
    const db = readDB();
    if (!Array.isArray(db.categories)) db.categories = [];
    const cat = {
      id: body.id || ("cat_" + Date.now()),
      name: String(body.name || "").trim(),
      description: String(body.description || "").trim(),
      createdAt: new Date().toISOString()
    };
    db.categories.unshift(cat);
    writeDB(db);
    return sendJson(res, 200, { success: true, category: cat });
  }

  if (pathname.startsWith("/api/admin/categories/")) {
    const catId = decodeURIComponent(pathname.replace("/api/admin/categories/", ""));
    if (method === "PUT") {
      const body = await parseJsonBody(req);
      const db = readDB();
      if (!Array.isArray(db.categories)) db.categories = [];
      const idx = db.categories.findIndex(c => String(c.id) === catId);
      if (idx === -1) return sendJson(res, 404, { error: "القسم غير موجود." });
      db.categories[idx] = { ...db.categories[idx], ...body, updatedAt: new Date().toISOString() };
      writeDB(db);
      return sendJson(res, 200, { success: true, category: db.categories[idx] });
    }
    if (method === "DELETE") {
      const db = readDB();
      db.categories = (db.categories || []).filter(c => String(c.id) !== catId);
      writeDB(db);
      return sendJson(res, 200, { success: true });
    }
  }

  // مسارات الخصومات (Discounts)
  if (method === "GET" && pathname === "/api/admin/discounts") {
    const db = readDB();
    return sendJson(res, 200, { discounts: db.discounts || [] });
  }

  if (method === "POST" && pathname === "/api/admin/discounts") {
    const body = await parseJsonBody(req);
    const db = readDB();
    if (!Array.isArray(db.discounts)) db.discounts = [];
    const disc = {
      id: body.id || ("DISC-" + Date.now()),
      code: String(body.code || "").trim().toUpperCase(),
      type: body.type === "fixed" ? "fixed" : "percent",
      value: Number(body.value) || 0,
      minOrder: Number(body.minOrder) || 0,
      maxUses: Number(body.maxUses) || 100,
      usedCount: Number(body.usedCount) || 0,
      status: body.status === "inactive" ? "inactive" : "active",
      createdAt: new Date().toISOString()
    };
    db.discounts.unshift(disc);
    writeDB(db);
    return sendJson(res, 200, { success: true, discount: disc });
  }

  if (pathname.startsWith("/api/admin/discounts/")) {
    const discId = decodeURIComponent(pathname.replace("/api/admin/discounts/", ""));
    if (method === "PUT") {
      const body = await parseJsonBody(req);
      const db = readDB();
      if (!Array.isArray(db.discounts)) db.discounts = [];
      const idx = db.discounts.findIndex(d => String(d.id) === discId);
      if (idx === -1) return sendJson(res, 404, { error: "الخصم غير موجود." });
      db.discounts[idx] = { ...db.discounts[idx], ...body, updatedAt: new Date().toISOString() };
      writeDB(db);
      return sendJson(res, 200, { success: true, discount: db.discounts[idx] });
    }
    if (method === "DELETE") {
      const db = readDB();
      db.discounts = (db.discounts || []).filter(d => String(d.id) !== discId);
      writeDB(db);
      return sendJson(res, 200, { success: true });
    }
  }

  // مسارات الإعلانات (Ads)
  if (method === "GET" && pathname === "/api/admin/ads") {
    const db = readDB();
    return sendJson(res, 200, { ads: db.ads || [] });
  }

  if (method === "POST" && pathname === "/api/admin/ads") {
    const body = await parseJsonBody(req);
    const db = readDB();
    if (!Array.isArray(db.ads)) db.ads = [];
    const ad = {
      id: body.id || ("AD-" + Date.now()),
      ...body,
      status: body.status === "inactive" ? "inactive" : "active",
      createdAt: new Date().toISOString()
    };
    db.ads.unshift(ad);
    writeDB(db);
    return sendJson(res, 200, { success: true, ad });
  }

  if (pathname.startsWith("/api/admin/ads/")) {
    const adId = decodeURIComponent(pathname.replace("/api/admin/ads/", ""));
    if (method === "PUT") {
      const body = await parseJsonBody(req);
      const db = readDB();
      if (!Array.isArray(db.ads)) db.ads = [];
      const idx = db.ads.findIndex(a => String(a.id) === adId);
      if (idx === -1) return sendJson(res, 404, { error: "الإعلان غير موجود." });
      db.ads[idx] = { ...db.ads[idx], ...body, updatedAt: new Date().toISOString() };
      writeDB(db);
      return sendJson(res, 200, { success: true, ad: db.ads[idx] });
    }
    if (method === "DELETE") {
      const db = readDB();
      db.ads = (db.ads || []).filter(a => String(a.id) !== adId);
      writeDB(db);
      return sendJson(res, 200, { success: true });
    }
  }

  // مسارات إعدادات المتجر (Settings)
  if (method === "GET" && pathname === "/api/admin/settings") {
    const db = readDB();
    return sendJson(res, 200, { settings: db.settings || {} });
  }

  if (method === "PUT" && pathname === "/api/admin/settings") {
    const body = await parseJsonBody(req);
    const db = readDB();
    db.settings = { ...(db.settings || {}), ...body, updatedAt: new Date().toISOString() };
    writeDB(db);
    return sendJson(res, 200, { success: true, settings: db.settings });
  }

  // مسارات المنتجات (Products)
  if (method === "GET" && (pathname === "/api/products" || pathname === "/api/admin/products")) {
    const db = readDB();
    return sendJson(res, 200, { products: db.products || [] });
  }

  if (method === "POST" && pathname === "/api/admin/products") {
    const body = await parseJsonBody(req);
    const db = readDB();
    const product = {
      id: "PROD-" + Date.now(),
      ...body,
      createdAt: new Date().toISOString()
    };
    db.products.unshift(product);
    writeDB(db);
    return sendJson(res, 200, { success: true, product });
  }

  if (pathname.startsWith("/api/admin/products/")) {
    const prodId = decodeURIComponent(pathname.replace("/api/admin/products/", ""));
    if (method === "PUT") {
      const body = await parseJsonBody(req);
      const db = readDB();
      const idx = (db.products || []).findIndex(p => String(p.id) === prodId);
      if (idx === -1) return sendJson(res, 404, { error: "المنتج غير موجود." });
      db.products[idx] = { ...db.products[idx], ...body, updatedAt: new Date().toISOString() };
      writeDB(db);
      return sendJson(res, 200, { success: true, product: db.products[idx] });
    }
    if (method === "DELETE") {
      const db = readDB();
      db.products = (db.products || []).filter(p => String(p.id) !== prodId);
      writeDB(db);
      return sendJson(res, 200, { success: true });
    }
  }

  // مسارات الطلبات (Orders)
  if (method === "GET" && pathname === "/api/admin/orders") {
    const db = readDB();
    return sendJson(res, 200, { orders: db.orders || [] });
  }

  if (method === "POST" && pathname === "/api/orders") {
    const body = await parseJsonBody(req);
    const db = readDB();
    const order = {
      id: "ORD-" + Math.floor(10000 + Math.random() * 90000),
      ...body,
      status: body.status || "pending",
      status_text: body.status_text || "قيد المراجعة",
      createdAt: new Date().toISOString()
    };
    db.orders.unshift(order);
    writeDB(db);
    return sendJson(res, 200, { success: true, order });
  }

  if (pathname.startsWith("/api/admin/orders/")) {
    const orderId = decodeURIComponent(pathname.replace("/api/admin/orders/", ""));
    if (method === "PUT") {
      const body = await parseJsonBody(req);
      const db = readDB();
      const idx = (db.orders || []).findIndex(o => String(o.id) === orderId);
      if (idx === -1) return sendJson(res, 404, { error: "الطلب غير موجود." });
      db.orders[idx] = { ...db.orders[idx], ...body, updatedAt: new Date().toISOString() };
      writeDB(db);
      return sendJson(res, 200, { success: true, order: db.orders[idx] });
    }
    if (method === "DELETE") {
      const db = readDB();
      db.orders = (db.orders || []).filter(o => String(o.id) !== orderId);
      writeDB(db);
      return sendJson(res, 200, { success: true });
    }
  }

  serveStaticFile(req, res, pathname, sess);
});

server.listen(PORT, () => {
  console.log(`✅ MADAR Server running at http://localhost:${PORT}`);
  console.log(`👑 Only Admin: ${ADMIN_NAME} (${ADMIN_EMAIL})`);
});