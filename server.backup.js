  "use strict";

  require("dotenv").config();

  const crypto = require("node:crypto");
  const fs = require("node:fs");
  const path = require("node:path");
  const Database = require("better-sqlite3");
  const express = require("express");
  const nodemailer = require("nodemailer");

  const ROOT = __dirname;
  const DEFAULT_ADMIN_EMAIL = "amjdbilalsalah0@gmail.com";
  const SESSION_COOKIE = "madar_session";
  const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
  const PASSWORD_MIN_LENGTH = 12;

  function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
  }

  function createPasswordHash(password) {
    const salt = crypto.randomBytes(16);
    const derivedKey = crypto.scryptSync(password, salt, 64);
    return `scrypt$16384$8$1$${salt.toString("base64")}$${derivedKey.toString("base64")}`;
  }

  function verifyPassword(password, encodedHash) {
    if (typeof encodedHash !== "string") return false;
    const [algorithm, n, r, p, saltValue, hashValue] = encodedHash.split("$");
    if (algorithm !== "scrypt" || !saltValue || !hashValue) return false;

    try {
      const expected = Buffer.from(hashValue, "base64");
      const actual = crypto.scryptSync(password, Buffer.from(saltValue, "base64"), expected.length, {
        N: Number(n),
        r: Number(r),
        p: Number(p)
      });
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  function createApp(options = {}) {
    const databasePath = options.databasePath || process.env.MADAR_DATABASE_PATH || path.join(ROOT, "data", "madar.sqlite");
    const adminEmail = normalizeEmail(options.adminEmail || process.env.MADAR_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL);
    const adminPassword = options.adminPassword ?? process.env.MADAR_ADMIN_PASSWORD;
    const googleClientId = options.googleClientId || process.env.GOOGLE_CLIENT_ID || "";
    const googleClientSecret = options.googleClientSecret || process.env.GOOGLE_CLIENT_SECRET || "";
    const googleRedirectUri = options.googleRedirectUri || process.env.GOOGLE_REDIRECT_URI || "";
    const fetchExternal = options.fetch || globalThis.fetch;

    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    const database = new Database(databasePath);
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");

    database.exec(`
      CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN('admin', 'customer')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

      CREATE UNIQUE INDEX IF NOT EXISTS one_admin_only
        ON users(role) WHERE role = 'admin';

      CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

      CREATE INDEX IF NOT EXISTS sessions_expiry
        ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS products(
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL CHECK(price >= 0),
      description TEXT NOT NULL DEFAULT '',
      image TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
      published INTEGER NOT NULL DEFAULT 0 CHECK(published IN(0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

      CREATE INDEX IF NOT EXISTS products_published
        ON products(published, created_at DESC);

      CREATE TABLE IF NOT EXISTS orders(
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      customer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      city TEXT NOT NULL,
      neighborhood TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'طلب جديد',
      subtotal REAL NOT NULL,
      shipping REAL NOT NULL,
      total REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

      CREATE TABLE IF NOT EXISTS order_items(
      id INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      image TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit_price REAL NOT NULL,
      line_total REAL NOT NULL
    );

      CREATE INDEX IF NOT EXISTS orders_user
        ON orders(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS password_resets(
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

      CREATE TABLE IF NOT EXISTS google_oauth_states(
      state_hash TEXT PRIMARY KEY,
      code_verifier TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

      CREATE TABLE IF NOT EXISTS pending_email_verifications(
      email TEXT PRIMARY KEY COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
          CHECK(attempts BETWEEN 0 AND 5),
      sent_at INTEGER NOT NULL,
      window_started_at INTEGER NOT NULL,
      send_count INTEGER NOT NULL DEFAULT 1
          CHECK(send_count BETWEEN 1 AND 6)
    );

      CREATE INDEX IF NOT EXISTS pending_email_verifications_expiry
        ON pending_email_verifications(expires_at);

      CREATE TABLE IF NOT EXISTS user_activity(
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL
          REFERENCES users(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL
          CHECK(event_type IN('login', 'logout')),
      occurred_at INTEGER NOT NULL
    );

      CREATE INDEX IF NOT EXISTS user_activity_recent
        ON user_activity(user_id, occurred_at DESC);
    `);

    const existingAdmin = database.prepare("SELECT id, role FROM users WHERE email = ?").get(adminEmail);
    if (existingAdmin && existingAdmin.role !== "admin") {
      database.close();
      throw new Error("Configured manager email is already registered as a customer; resolve the account in the database before startup.");
    }
    if (!existingAdmin) {
      if (typeof adminPassword !== "string" || adminPassword.length < PASSWORD_MIN_LENGTH) {
        database.close();
        throw new Error(`Set MADAR_ADMIN_PASSWORD to a private password of at least ${PASSWORD_MIN_LENGTH} characters before first startup.`);
      }

      try {
        database.prepare(
          "INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'admin')"
        ).run(adminEmail, "أمجد بلال صلاح", createPasswordHash(adminPassword));
      } catch (error) {
        database.close();
        throw error;
      }
    }

    const userColumns = database.prepare("PRAGMA table_info(users)").all();
    if (!userColumns.some(column => column.name === "email_verified")) {
      database.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0 CHECK(email_verified IN (0, 1))");
    }

    database.prepare(
      "UPDATE users SET email_verified = 1 WHERE email = ? AND role = 'admin'"
    ).run(adminEmail);

    const verificationColumns = database
      .prepare("PRAGMA table_info(pending_email_verifications)")
      .all();

    if (!verificationColumns.some(column => column.name === "challenge_hash")) {
      database.exec(
        "ALTER TABLE pending_email_verifications ADD COLUMN challenge_hash TEXT"
      );
    }

    database.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS pending_email_verifications_challenge
      ON pending_email_verifications(challenge_hash)
      WHERE challenge_hash IS NOT NULL
    `);

    const app = express();
    const mailTransport = process.env.SMTP_HOST && process.env.SMTP_FROM
      ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === "true",
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
          : undefined
      })
      : null;
    const dummyPasswordHash = createPasswordHash(crypto.randomBytes(32).toString("hex"));
    app.disable("x-powered-by");
    app.use((request, response, next) => {
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Referrer-Policy", "same-origin");
      next();
    });
    app.use(express.json({ limit: "9mb" }));

    const requestWindows = new Map();
    function isRateLimited(request, key, limit) {
      const now = Date.now();
      const address = request.ip || request.socket.remoteAddress || "unknown";
      const bucketKey = `${key}:${address} `;
      const current = requestWindows.get(bucketKey);
      if (!current || now >= current.resetAt) {
        requestWindows.set(bucketKey, { count: 1, resetAt: now + 15 * 60 * 1000 });
        for (const [storedKey, bucket] of requestWindows) {
          if (now >= bucket.resetAt) requestWindows.delete(storedKey);
        }
        return false;
      }
      current.count += 1;
      return current.count > limit;
    }

    function rejectCrossOrigin(request, response, next) {
      const origin = request.get("origin");
      if (origin && origin !== `${request.protocol}://${request.get("host")}`) {
        response.status(403).json({ error: "تم رفض الطلب." });
        return;
      }
      next();
    }

    function getCurrentUser(request) {
      const token = request.cookies?.[SESSION_COOKIE] || request.get("cookie")?.match(/(?:^|;\s*)madar_session=([^;]+)/)?.[1];
      if (!token) return null;
      let decodedToken;
      try {
        decodedToken = decodeURIComponent(token);
      } catch {
        return null;
      }
      const tokenHash = crypto.createHash("sha256").update(decodedToken).digest("hex");
      const session = database.prepare(`
        SELECT users.id, users.email, users.name, users.role,
              users.email_verified, sessions.token_hash
        FROM sessions JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ? AND sessions.expires_at > ?
          AND (users.role = 'admin' OR users.email_verified = 1)
      `).get(tokenHash, Date.now());
      if (!session) return null;
      if (session.role === "customer" && session.email_verified !== 1) return null;
      return session;
    }
    function setSessionCookie(response, token) {
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      response.setHeader(
        "Set-Cookie",
        `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_DURATION_MS / 1000)}${secure}`
      );
    }

    function clearSessionCookie(response) {
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      response.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
    }

    function clearGoogleStateCookie(response) {
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      response.append("Set-Cookie", `madar_google_state=; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=0${secure}`);
    }


    function setEmailVerificationCookie(response, challenge) {
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      response.append(
        "Set-Cookie",
        `madar_email_challenge=${encodeURIComponent(challenge)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${secure}`
      );
    }

    function clearEmailVerificationCookie(response) {
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      response.append(
        "Set-Cookie",
        `madar_email_challenge=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
      );
    }

    function getEmailVerificationChallenge(request) {
      const value = request.get("cookie")?.match(
        /(?:^|;\s*)madar_email_challenge=([^;]+)/
      )?.[1];

      if (!value) return "";

      try {
        return decodeURIComponent(value);
      } catch {
        return "";
      }
    }

    async function sendEmailVerification(email, name, passwordHash) {
      if (!mailTransport) {
        throw new Error("إرسال رموز التحقق غير مفعّل. تحقق من إعدادات البريد.");
      }

      const now = Date.now();
      const existing = database.prepare(
        "SELECT window_started_at, send_count FROM pending_email_verifications WHERE email = ?"
      ).get(email);

      const withinWindow = existing &&
        now - existing.window_started_at < 15 * 60 * 1000;

      if (withinWindow && existing.send_count >= 6) {
        throw new Error("وصلت إلى الحد الأقصى لإرسال الرموز. حاول بعد 15 دقيقة.");
      }

      const sendCount = withinWindow ? existing.send_count + 1 : 1;
      const windowStartedAt = withinWindow ? existing.window_started_at : now;

      const challenge = crypto.randomBytes(32).toString("base64url");
      const challengeHash = crypto.createHash("sha256")
        .update(challenge).digest("hex");

      const code = String(crypto.randomInt(100000, 1000000));
      const codeHash = crypto.createHash("sha256")
        .update(`${challenge}:${code}`).digest("hex");

      database.prepare(`
        INSERT INTO pending_email_verifications (
          email, name, password_hash, code_hash, expires_at,
          attempts, sent_at, window_started_at, send_count, challenge_hash
        )
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET
          name = excluded.name,
          password_hash = excluded.password_hash,
          code_hash = excluded.code_hash,
          expires_at = excluded.expires_at,
          attempts = 0,
          sent_at = excluded.sent_at,
          window_started_at = excluded.window_started_at,
          send_count = excluded.send_count,
          challenge_hash = excluded.challenge_hash
      `).run(
        email,
        name,
        passwordHash,
        codeHash,
        now + 10 * 60 * 1000,
        now,
        windowStartedAt,
        sendCount,
        challengeHash
      );

      try {
        await mailTransport.sendMail({
          from: process.env.SMTP_FROM,
          to: email,
          subject: "رمز التحقق من مَدار",
          text:
            `مرحباً ${name || "بك"}،\n\n` +
            `رمز التحقق الخاص بك هو: ${code}\n\n` +
            `تنتهي صلاحية الرمز خلال 10 دقائق.`
        });
      } catch (error) {
        database.prepare(
          "DELETE FROM pending_email_verifications WHERE email = ? AND challenge_hash = ?"
        ).run(email, challengeHash);
        throw error;
      }

      return challenge;
    }

    function issueSession(response, userId) {
      const token = crypto.randomBytes(32).toString("base64url");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const expiresAt = Date.now() + SESSION_DURATION_MS;
      database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
      database.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
        .run(tokenHash, userId, expiresAt);
      setSessionCookie(response, token);
    }

    function publicUser(user) {
      return { email: user.email, name: user.name, role: user.role };
    }

    function requireRole(role) {
      return (request, response, next) => {
        const user = getCurrentUser(request);
        if (!user || (role && user.role !== role)) {
          response.status(401).json({ error: "يلزم تسجيل الدخول بالصلاحية المناسبة." });
          return;
        }
        request.madarUser = user;
        next();
      };
    }

    app.get("/api/auth/session", (request, response) => {
      const user = getCurrentUser(request);
      if (!user) {
        clearSessionCookie(response);
        response.json({ user: null });
        return;
      }
      response.json({ user: publicUser(user) });
    });

    app.patch(
      "/api/auth/profile/name",
      rejectCrossOrigin,
      requireRole("customer"),
      (request, response) => {
        const name = String(request.body?.name || "").trim();

        if (name.length < 2 || name.length > 100) {
          response.status(400).json({
            error: "الاسم يجب أن يكون بين حرفين و100 حرف."
          });
          return;
        }

        database.prepare(`
          UPDATE users
          SET name = ?
          WHERE id = ? AND role = 'customer'
        `).run(name, request.madarUser.id);

        const updatedUser = database.prepare(`
          SELECT id, email, name, role
          FROM users
          WHERE id = ?
        `).get(request.madarUser.id);

        response.json({
          message: "تم تحديث الاسم بنجاح.",
          user: publicUser(updatedUser)
        });
      }
    );


    app.post("/api/auth/verify-email", rejectCrossOrigin, (request, response, next) => {
      if (isRateLimited(request, "email-verify", 10)) {
        response.status(429).json({ error: "محاولات كثيرة. حاول لاحقاً." });
        return;
      }

      const challenge = getEmailVerificationChallenge(request);
      const code = String(request.body?.code || "").trim();

      if (!challenge) {
        response.status(400).json({ error: "انتهت جلسة التحقق. ابدأ تسجيل الدخول من جديد." });
        return;
      }

      const challengeHash = crypto.createHash("sha256")
        .update(challenge).digest("hex");

      const pending = database.prepare(`
        SELECT email, name, password_hash, code_hash, expires_at, attempts
        FROM pending_email_verifications
        WHERE challenge_hash = ?
      `).get(challengeHash);

      if (!pending || pending.expires_at <= Date.now()) {
        response.status(400).json({ error: "انتهت صلاحية رمز التحقق. أعد طلب رمز جديد." });
        return;
      }

      if (pending.attempts >= 5) {
        response.status(429).json({ error: "انتهت المحاولات المسموحة. اطلب رمزاً جديداً." });
        return;
      }

      const actualHash = crypto.createHash("sha256")
        .update(`${challenge}:${code}`).digest("hex");

      const expected = Buffer.from(pending.code_hash, "hex");
      const actual = Buffer.from(actualHash, "hex");
      const validCode = /^\d{6}$/.test(code) &&
        expected.length === actual.length &&
        crypto.timingSafeEqual(expected, actual);

      if (!validCode) {
        database.prepare(`
          UPDATE pending_email_verifications
          SET attempts = attempts + 1
          WHERE email = ? AND attempts < 5
        `).run(pending.email);

        response.status(400).json({ error: "رمز التحقق غير صحيح." });
        return;
      }

      try {
        const completeVerification = database.transaction(() => {
          const existing = database.prepare(
            "SELECT id, email, name, role FROM users WHERE email = ?"
          ).get(pending.email);

          let user;

          if (existing) {
            if (existing.role !== "customer") {
              throw new Error("لا يمكن استخدام مسار تحقق العملاء لهذا الحساب.");
            }

            database.prepare(
              "UPDATE users SET email_verified = 1 WHERE id = ?"
            ).run(existing.id);

            user = database.prepare(
              "SELECT id, email, name, role FROM users WHERE id = ?"
            ).get(existing.id);
          } else {
            const result = database.prepare(`
              INSERT INTO users (
                email, name, password_hash, role, email_verified
              )
              VALUES (?, ?, ?, 'customer', 1)
            `).run(pending.email, pending.name, pending.password_hash);

            user = database.prepare(
              "SELECT id, email, name, role FROM users WHERE id = ?"
            ).get(Number(result.lastInsertRowid));
          }

          database.prepare(
            "DELETE FROM pending_email_verifications WHERE email = ?"
          ).run(pending.email);

          return user;
        });

        const user = completeVerification();
        issueSession(response, user.id);
        clearEmailVerificationCookie(response);
        response.json({ user: publicUser(user) });
      } catch (error) {
        next(error);
      }
    });

    app.post("/api/auth/resend-verification", rejectCrossOrigin, async (request, response) => {
      if (isRateLimited(request, "verification-resend", 5)) {
        response.status(429).json({ error: "محاولات إعادة إرسال كثيرة. حاول لاحقاً." });
        return;
      }

      const challenge = getEmailVerificationChallenge(request);
      if (!challenge) {
        response.status(400).json({ error: "انتهت جلسة التحقق. ابدأ تسجيل الدخول من جديد." });
        return;
      }

      const challengeHash = crypto.createHash("sha256")
        .update(challenge).digest("hex");

      const pending = database.prepare(`
        SELECT email, name, password_hash
        FROM pending_email_verifications
        WHERE challenge_hash = ?
      `).get(challengeHash);

      if (!pending) {
        response.status(400).json({ error: "لم نعثر على طلب تحقق صالح. ابدأ تسجيل الدخول من جديد." });
        return;
      }

      try {
        const newChallenge = await sendEmailVerification(
          pending.email,
          pending.name,
          pending.password_hash
        );

        setEmailVerificationCookie(response, newChallenge);
        response.json({ message: "تم إرسال رمز تحقق جديد إلى بريدك الإلكتروني." });
      } catch (error) {
        response.status(429).json({ error: error.message || "تعذر إرسال رمز جديد." });
      }
    });

    app.post("/api/auth/register", rejectCrossOrigin, async (request, response) => {
      if (isRateLimited(request, "register", 6)) {
        response.status(429).json({ error: "محاولات كثيرة. حاول لاحقاً." });
        return;
      }

      const name = String(request.body?.name || "").trim();
      const email = normalizeEmail(request.body?.email);
      const password = String(request.body?.password || "");

      if (name.length < 2 || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        response.status(400).json({ error: "تحقق من الاسم والبريد الإلكتروني." });
        return;
      }

      if (password.length < PASSWORD_MIN_LENGTH || password.length > 200) {
        response.status(400).json({ error: `كلمة المرور يجب ألا تقل عن ${PASSWORD_MIN_LENGTH} حرفاً.` });
        return;
      }

      if (email === adminEmail) {
        response.status(409).json({ error: "هذا البريد مخصص لحساب الإدارة ولا يمكن تسجيله كعميل." });
        return;
      }

      const existingUser = database.prepare(
        "SELECT id FROM users WHERE email = ?"
      ).get(email);

      if (existingUser) {
        response.status(409).json({ error: "هذا البريد مسجل بالفعل. سجّل الدخول بدلاً من إنشاء حساب جديد." });
        return;
      }

      const existingPending = database.prepare(
        "SELECT email FROM pending_email_verifications WHERE email = ?"
      ).get(email);

      if (existingPending) {
        response.status(409).json({ error: "يوجد طلب تحقق سابق لهذا البريد. استخدم إعادة إرسال الرمز." });
        return;
      }

      try {
        const passwordHash = createPasswordHash(password);
        const challenge = await sendEmailVerification(email, name, passwordHash);

        setEmailVerificationCookie(response, challenge);
        response.status(201).json({ verificationRequired: true });
      } catch (error) {
        console.error("Registration verification failed:", error.message);
        const limited = error.message.includes("الحد الأقصى");
        response.status(limited ? 429 : 503).json({
          error: error.message || "تعذر إرسال رمز التحقق. حاول لاحقاً."
        });
      }
    });

    async function login(request, response, adminOnly) {
      const limiter = adminOnly ? "admin-login" : "login";

      if (isRateLimited(request, limiter, 8)) {
        response.status(429).json({ error: "محاولات كثيرة. حاول لاحقاً." });
        return;
      }

      const email = normalizeEmail(request.body?.email);
      const password = String(request.body?.password || "");

      const user = database.prepare(`
        SELECT id, email, name, role, password_hash, email_verified
        FROM users
        WHERE email = ?
      `).get(email);

      const passwordMatches = verifyPassword(
        password,
        user ? user.password_hash : dummyPasswordHash
      );

      if (!user || !passwordMatches) {
        response.status(401).json({
          error: "البريد الإلكتروني أو كلمة المرور غير صحيحة."
        });
        return;
      }

      if (adminOnly && user.role !== "admin") {
        response.status(403).json({
          error: "هذا الحساب ليس لديه صلاحية دخول الإدارة."
        });
        return;
      }

      if (user.role === "customer") {
        try {
          const challenge = await sendEmailVerification(
            user.email,
            user.name,
            user.password_hash
          );

          setEmailVerificationCookie(response, challenge);
          response.json({ verificationRequired: true });
        } catch (error) {
          console.error("Login verification failed:", error.message);
          const limited = error.message.includes("الحد الأقصى");
          response.status(limited ? 429 : 503).json({
            error: error.message || "تعذر إرسال رمز التحقق."
          });
        }
        return;
      }

      issueSession(response, user.id);
      response.json({ user: publicUser(user) });
    }

    app.post("/api/auth/login", rejectCrossOrigin, (request, response, next) => {
      login(request, response, false).catch(next);
    });

    app.post("/api/auth/admin-login", rejectCrossOrigin, (request, response, next) => {
      login(request, response, true).catch(next);
    });

    app.get("/api/auth/google", (request, response) => {
      if (isRateLimited(request, "google-login", 12)) {
        response.redirect(302, "/auth/login.html?error=google_failed");
        return;
      }
      if (!googleClientId || !googleClientSecret || !googleRedirectUri) {
        response.redirect(302, "/auth/login.html?error=google_unavailable");
        return;
      }

      let callback;
      try {
        callback = new URL(googleRedirectUri);
        if (callback.protocol !== "https:" &&
          !(callback.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(callback.hostname))) {
          throw new Error("Google OAuth redirect URI must use HTTPS.");
        }
      } catch (error) {
        console.error("Invalid Google OAuth redirect URI:", error.message);
        response.redirect(302, "/auth/login.html?error=google_unavailable");
        return;
      }

      const state = crypto.randomBytes(32).toString("base64url");
      const codeVerifier = crypto.randomBytes(32).toString("base64url");
      const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
      const expiresAt = Date.now() + 10 * 60 * 1000;
      database.prepare("DELETE FROM google_oauth_states WHERE expires_at <= ?").run(Date.now());
      database.prepare("INSERT INTO google_oauth_states (state_hash, code_verifier, expires_at) VALUES (?, ?, ?)")
        .run(crypto.createHash("sha256").update(state).digest("hex"), codeVerifier, expiresAt);
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      response.append("Set-Cookie", `madar_google_state=${state}; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=600${secure}`);

      const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorization.search = new URLSearchParams({
        client_id: googleClientId,
        redirect_uri: callback.toString(),
        response_type: "code",
        scope: "openid email profile",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account"
      }).toString();
      response.redirect(302, authorization.toString());
    });
    app.get("/auth/google/callback", async (request, response, next) => {
      const state = String(request.query.state || "");
      const cookieState = request.get("cookie")?.match(/(?:^|;\s*)madar_google_state=([^;]+)/)?.[1] || "";
      const stateHash = state
        ? crypto.createHash("sha256").update(state).digest("hex")
        : "";
      const savedState = stateHash
        ? database.prepare("SELECT code_verifier FROM google_oauth_states WHERE state_hash = ? AND expires_at > ?")
          .get(stateHash, Date.now())
        : null;
      const validState = Boolean(state && cookieState && state.length === cookieState.length &&
        crypto.timingSafeEqual(Buffer.from(state), Buffer.from(cookieState)) && savedState);
      if (stateHash) database.prepare("DELETE FROM google_oauth_states WHERE state_hash = ?").run(stateHash);

      if (!validState || request.query.error || typeof request.query.code !== "string") {
        clearGoogleStateCookie(response);
        response.redirect(302, "/auth/login.html?error=google_failed");
        return;
      }

      try {
        const callback = new URL(googleRedirectUri);
        const tokenResponse = await fetchExternal("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code: request.query.code,
            client_id: googleClientId,
            client_secret: googleClientSecret,
            redirect_uri: callback.toString(),
            grant_type: "authorization_code",
            code_verifier: savedState.code_verifier
          })
        });
        if (!tokenResponse.ok) throw new Error(`Google token exchange failed (${tokenResponse.status}).`);
        const tokenData = await tokenResponse.json();
        if (typeof tokenData.access_token !== "string") throw new Error("Google did not return an access token.");

        const profileResponse = await fetchExternal("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        if (!profileResponse.ok) throw new Error(`Google profile request failed (${profileResponse.status}).`);
        const profile = await profileResponse.json();
        const email = normalizeEmail(profile.email);
        if (profile.email_verified !== true || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error("Google account email is not verified.");
        }

        let user = database.prepare(`
          SELECT id, email, name, role, email_verified, password_hash
          FROM users
          WHERE email = ?
        `).get(email);

        // حساب الإدارة يدخل مباشرة ولا يمر برمز تحقق العملاء.
        if (user && user.role === "admin") {
          issueSession(response, user.id);
          clearGoogleStateCookie(response);
          response.redirect(302, "/admin/dashboard.html");
          return;
        }

        // كل دخول Google للعميل يمر برمز تحقق جديد عبر البريد.
        const customerName = user
          ? user.name
          : String(profile.name || "").trim().slice(0, 100);

        const customerPasswordHash = user
          ? user.password_hash
          : createPasswordHash(crypto.randomBytes(48).toString("hex"));

        const challenge = await sendEmailVerification(
          email,
          customerName,
          customerPasswordHash
        );

        clearSessionCookie(response);
        setEmailVerificationCookie(response, challenge);
        clearGoogleStateCookie(response);
        response.redirect(302, "/auth/verify.html");
      } catch (error) {
        if (response.headersSent) {
          next(error);
          return;
        }
        console.error("Google sign-in failed:", error.message);
        clearGoogleStateCookie(response);
        response.redirect(302, "/auth/login.html?error=google_failed");
      }
    });

    app.post("/api/auth/password-reset", rejectCrossOrigin, async (request, response, next) => {
      if (!mailTransport) {
        response.status(503).json({ error: "استعادة كلمة المرور غير مفعّلة بعد. تواصل مع دعم مَدار." });
        return;
      }
      if (isRateLimited(request, "password-reset", 4)) {
        response.status(429).json({ error: "محاولات كثيرة. حاول لاحقاً." });
        return;
      }
      const email = normalizeEmail(request.body?.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        response.status(400).json({ error: "أدخل بريداً إلكترونياً صالحاً." });
        return;
      }
      const user = database.prepare("SELECT id, email FROM users WHERE email = ?").get(email);
      if (user) {
        const token = crypto.randomBytes(32).toString("base64url");
        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
        const expiresAt = Date.now() + 30 * 60 * 1000;
        database.prepare("DELETE FROM password_resets WHERE expires_at <= ?").run(Date.now());
        database.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
          .run(tokenHash, user.id, expiresAt);
        const resetUrl = `${request.protocol}://${request.get("host")}/auth/forgot-password.html?token=${encodeURIComponent(token)}`;
        await mailTransport.sendMail({
          from: process.env.SMTP_FROM,
          to: user.email,
          subject: "إعادة تعيين كلمة مرور مَدار",
          text: `استخدم هذا الرابط لتعيين كلمة مرور جديدة خلال 30 دقيقة:\n${resetUrl}`
        }).catch(next);
        if (response.headersSent) return;
      }
      response.json({ message: "إذا كان البريد مسجلاً، فستصلك رسالة برابط آمن لإعادة تعيين كلمة المرور." });
    });

    app.post("/api/auth/reset-password", rejectCrossOrigin, (request, response) => {
      const token = String(request.body?.token || "");
      const password = String(request.body?.password || "");
      if (password.length < PASSWORD_MIN_LENGTH || password.length > 200) {
        response.status(400).json({ error: `كلمة المرور يجب ألا تقل عن ${PASSWORD_MIN_LENGTH} حرفاً.` });
        return;
      }
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const reset = database.prepare("SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?")
        .get(tokenHash, Date.now());
      if (!reset) {
        response.status(400).json({ error: "رابط الاستعادة غير صالح أو منتهي الصلاحية." });
        return;
      }
      const updatePassword = database.transaction(() => {
        database.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
          .run(createPasswordHash(password), reset.user_id);
        database.prepare("DELETE FROM password_resets WHERE user_id = ?").run(reset.user_id);
        database.prepare("DELETE FROM sessions WHERE user_id = ?").run(reset.user_id);
      });
      updatePassword();
      response.json({ message: "تم تغيير كلمة المرور. سجّل الدخول مجدداً." });
    });

    app.post("/api/auth/logout", rejectCrossOrigin, (request, response) => {
      const user = getCurrentUser(request);
      if (user) database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(user.token_hash);
      clearSessionCookie(response);
      response.status(204).end();
    });
    app.get("/api/products", (request, response) => {
      const categoryAliases = {
        electronics: "إلكترونيات",
        fashion: "أزياء",
        perfumes: "عطور",
        home: "المنزل",
        accessories: "إكسسوارات"
      };

      const category = categoryAliases[request.query.category] || request.query.category;
      const search = String(request.query.search || "").trim();
      const productId = Number(request.query.id);

      let sql = `
        SELECT id, name, category, price, quantity, description, image
        FROM products
        WHERE published = 1 AND quantity > 0
      `;
      const params = [];

      if (category) {
        sql += " AND category = ?";
        params.push(category);
      }

      if (Number.isInteger(productId) && productId > 0) {
        sql += " AND id = ?";
        params.push(productId);
      }

      if (search) {
        sql += " AND (name LIKE ? OR description LIKE ?)";
        params.push(`%${search}%`, `%${search}%`);
      }

      sql += " ORDER BY id DESC";

      const products = database.prepare(sql).all(...params);
      response.json({ products });
    });

    app.get("/api/admin/products", requireRole("admin"), (request, response) => {
      const products = database.prepare(`
        SELECT *
        FROM products
        ORDER BY id DESC
      `).all();

      response.json({ products });
    });
    app.get("/api/admin/users", requireRole("admin"), (request, response) => {
      const users = database.prepare(`
        SELECT id, name, email, created_at
        FROM users
        WHERE role = 'customer'
        ORDER BY created_at DESC, id DESC
      `).all();

      response.json({
        total: users.length,
        users
      });
    });

    app.get("/api/admin/overview", requireRole("admin"), (request, response) => {
      const products = database.prepare(`
        SELECT COUNT(*) AS total
        FROM products
      `).get();

      const orders = database.prepare(`
        SELECT COUNT(*) AS total
        FROM orders
      `).get();

      const customers = database.prepare(`
        SELECT COUNT(*) AS total
        FROM users
        WHERE role = 'customer'
      `).get();

      const revenue = database.prepare(`
        SELECT COALESCE(SUM(total), 0) AS total
        FROM orders
      `).get();

      response.json({
        products: products.total,
        orders: orders.total,
        customers: customers.total,
        revenue: revenue.total
      });
    });

      app.post("/api/admin/products", requireRole("admin"), (request, response) => {
        const name = String(request.body.name || "").trim();
        const category = String(request.body.category || "").trim();
        const price = Number(request.body.price);
        const quantity = Number(request.body.quantity);
        const description = String(request.body.description || "").trim();
        const image = String(request.body.image || "").trim();

        if (!name || name.length > 150) {
          return response.status(400).json({ error: "اسم المنتج غير صالح" });
        }

        if (!category || category.length > 80) {
          return response.status(400).json({ error: "تصنيف المنتج غير صالح" });
        }

        if (!Number.isFinite(price) || price <= 0) {
          return response.status(400).json({ error: "سعر المنتج غير صالح" });
        }

        if (!Number.isInteger(quantity) || quantity < 0) {
          return response.status(400).json({ error: "الكمية غير صالحة" });
        }

        if (description.length > 5000) {
          return response.status(400).json({ error: "وصف المنتج طويل جدًا" });
        }

        if (
          image &&
          !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)
        ) {
          return response.status(400).json({ error: "صورة المنتج غير صالحة" });
        }

        const result = database.prepare(`
        INSERT INTO products (
          name,
          category,
          price,
          quantity,
          description,
          image,
          published
        )
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `).run(name, category, price, quantity, description, image);

        const product = database.prepare(`
        SELECT *
        FROM products
        WHERE id = ?
      `).get(result.lastInsertRowid);

        response.status(201).json({ product });
      });
      app.post("/api/orders", rejectCrossOrigin, requireRole("customer"), (request, response) => {
        const { name, email, phone, city, neighborhood, address, note } = request.body || {};
        const latitude = request.body?.latitude === "" || request.body?.latitude == null ? null : Number(request.body.latitude);
        const longitude = request.body?.longitude === "" || request.body?.longitude == null ? null : Number(request.body.longitude);
        const items = request.body?.items;
        const customerName = String(name || "").trim();
        const normalizedEmail = normalizeEmail(email);
        const normalizedPhone = String(phone || "").trim();
        const normalizedCity = String(city || "").trim();
        const normalizedNeighborhood = String(neighborhood || "").trim();
        const normalizedAddress = String(address || "").trim();

        if (customerName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
          normalizedPhone.length < 7 || normalizedPhone.length > 30 ||
          normalizedCity.length < 2 || normalizedNeighborhood.length < 2 || normalizedAddress.length < 5) {
          response.status(400).json({ error: "أكمل بيانات العميل والتوصيل بشكل صحيح." });
          return;
        }
        if ((latitude === null) !== (longitude === null) ||
          (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
          (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
          response.status(400).json({ error: "إحداثيات الموقع غير صالحة." });
          return;
        }
        if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
          response.status(400).json({ error: "سلة التسوق فارغة أو تحتوي على عدد غير صالح من المنتجات." });
          return;
        }

        const quantities = new Map();
        for (const item of items) {
          const id = Number(item?.productId);
          const quantity = Number(item?.quantity);
          if (!Number.isInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
            response.status(400).json({ error: "توجد كمية أو بيانات منتج غير صالحة." });
            return;
          }
          quantities.set(id, (quantities.get(id) || 0) + quantity);
        }

        const productsById = new Map(
          database.prepare(`
            SELECT id, name, price, image, quantity FROM products
            WHERE published = 1 AND id IN (${Array.from(quantities.keys(), () => "?").join(",")})
          `).all(...quantities.keys()).map(product => [product.id, product])
        );
        const orderId = crypto.randomBytes(6).toString("hex").toUpperCase();
        const orderLines = [];
        let subtotal = 0;
        for (const [productId, quantity] of quantities) {
          const product = productsById.get(productId);
          if (!product || product.quantity < quantity) {
            response.status(409).json({ error: "أحد المنتجات لم يعد متاحاً بالكمية المطلوبة." });
            return;
          }
          const lineTotal = Math.round(product.price * quantity * 100) / 100;
          subtotal += lineTotal;
          orderLines.push({ product, quantity, lineTotal });
        }
        subtotal = Math.round(subtotal * 100) / 100;
        const shipping = subtotal > 0 ? 25 : 0;
        const total = Math.round((subtotal + shipping) * 100) / 100;

        const saveOrder = database.transaction(() => {
          database.prepare(`
            INSERT INTO orders
              (id, user_id, customer_name, email, phone, city, neighborhood, address, latitude, longitude, note, subtotal, shipping, total)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            orderId, request.madarUser.id, customerName, normalizedEmail, normalizedPhone,
            normalizedCity, normalizedNeighborhood, normalizedAddress, latitude, longitude,
            String(note || "").trim().slice(0, 1000), subtotal, shipping, total
          );
          const insertItem = database.prepare(`
            INSERT INTO order_items (order_id, product_id, product_name, image, quantity, unit_price, line_total)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `);
          const reduceStock = database.prepare("UPDATE products SET quantity = quantity - ? WHERE id = ? AND quantity >= ?");
          for (const line of orderLines) {
            insertItem.run(orderId, line.product.id, line.product.name, line.product.image, line.quantity, line.product.price, line.lineTotal);
            const stockResult = reduceStock.run(line.quantity, line.product.id, line.quantity);
            if (stockResult.changes !== 1) throw new Error("PRODUCT_STOCK_CONFLICT");
          }
        });

        try {
          saveOrder();
        } catch (error) {
          if (error.message === "PRODUCT_STOCK_CONFLICT") {
            response.status(409).json({ error: "تغيرت كمية أحد المنتجات. حدّث السلة وحاول مجدداً." });
            return;
          }
          throw error;
        }

        response.status(201).json({ order: { id: orderId, subtotal, shipping, total, status: "طلب جديد" } });
      });
      app.get("/api/orders", requireRole("customer"), (request, response) => {
        const orders = database.prepare(`
          SELECT id, customer_name, status, total, created_at
          FROM orders WHERE user_id = ? ORDER BY created_at DESC
        `).all(request.madarUser.id);
        response.json({ orders });
      });

      app.get("/api/orders/:orderId", requireRole("customer"), (request, response) => {
        const order = database.prepare(`
          SELECT id, customer_name, email, phone, city, neighborhood, address, latitude, longitude,
            note, status, subtotal, shipping, total, created_at
          FROM orders WHERE id = ? AND user_id = ?
        `).get(String(request.params.orderId).toUpperCase(), request.madarUser.id);
        if (!order) {
          response.status(404).json({ error: "لم يتم العثور على الطلب." });
          return;
        }
        const items = database.prepare(`
          SELECT product_name AS name, image, quantity, unit_price AS price, line_total
          FROM order_items WHERE order_id = ? ORDER BY id
        `).all(order.id);
        response.json({ order: { ...order, items } });
      });

      app.get("/api/admin/orders", requireRole("admin"), (request, response) => {
        const orders = database.prepare(`
          SELECT orders.id, orders.customer_name, orders.phone, orders.city, orders.neighborhood,
            orders.status, orders.total, orders.created_at, users.email
          FROM orders JOIN users ON users.id = orders.user_id
          ORDER BY orders.created_at DESC
        `).all();
        response.json({ orders });
      });

      app.get("/api/admin/orders/:orderId", requireRole("admin"), (request, response) => {
        const orderId = String(request.params.orderId).toUpperCase();
        const order = database.prepare(`
          SELECT orders.id, orders.customer_name, orders.email, orders.phone, orders.city,
            orders.neighborhood, orders.address, orders.latitude, orders.longitude, orders.note,
            orders.status, orders.subtotal, orders.shipping, orders.total, orders.created_at
          FROM orders WHERE orders.id = ?
        `).get(orderId);
        if (!order) {
          response.status(404).json({ error: "لم يتم العثور على الطلب." });
          return;
        }
        const items = database.prepare(`
          SELECT product_name AS name, image, quantity, unit_price AS price, line_total
          FROM order_items WHERE order_id = ? ORDER BY id
        `).all(order.id);
        response.json({ order: { ...order, items } });
      });

      app.patch("/api/admin/orders/:orderId", rejectCrossOrigin, requireRole("admin"), (request, response) => {
        const status = String(request.body?.status || "");
        const allowedStatuses = ["طلب جديد", "قيد التجهيز", "تم الشحن", "مكتمل", "ملغي"];
        if (!allowedStatuses.includes(status)) {
          response.status(400).json({ error: "حالة الطلب غير صالحة." });
          return;
        }
        const result = database.prepare("UPDATE orders SET status = ? WHERE id = ?")
          .run(status, String(request.params.orderId).toUpperCase());
        if (!result.changes) {
          response.status(404).json({ error: "لم يتم العثور على الطلب." });
          return;
        }
        response.json({ status });
      });

      app.use("/admin", (request, response, next) => {
        if (request.path === "/login.html") {
          next();
          return;
        }
        const user = getCurrentUser(request);
        if (!user || user.role !== "admin") {
          response.redirect(302, "/admin/login.html");
          return;
        }
        next();
      });

      app.use("/pages/account.html", (request, response, next) => {
        const user = getCurrentUser(request);
        if (!user) {
          response.redirect(302, "/pages/login.html");
          return;
        }
        if (user.role !== "customer") {
          response.redirect(302, "/admin/dashboard.html");
          return;
        }
        next();
      });

      app.get("/pages/login.html", (request, response) => response.redirect(302, "/auth/login.html"));
      app.get("/auth/login.html", (request, response, next) => {
        const user = getCurrentUser(request);
        if (!user) {
          next();
          return;
        }
        response.redirect(302, user.role === "admin" ? "/admin/dashboard.html" : "/index.html");
      });

      app.use((request, response, next) => {
        const isHtmlPage = request.method === "GET" &&
          (request.path === "/" || request.path.toLowerCase().endsWith(".html"));
        if (!isHtmlPage || request.path.startsWith("/auth/") || request.path === "/admin/login.html") {
          next();
          return;
        }

        const user = getCurrentUser(request);
        if (!user) {
          response.redirect(302, request.path.startsWith("/admin/")
            ? "/admin/login.html"
            : "/auth/login.html");
          return;
        }
        if (request.path.startsWith("/pages/") && user.role !== "customer") {
          response.redirect(302, "/admin/dashboard.html");
          return;
        }
        if (user.role === "admin" && request.path !== "/" && !request.path.startsWith("/admin/")) {
          response.redirect(302, "/admin/dashboard.html");
          return;
        }
        if (user.role === "customer" && request.path.startsWith("/admin/")) {
          response.redirect(302, "/admin/login.html");
          return;
        }
        next();
      });

      app.use("/assets", express.static(path.join(ROOT, "assets"), { dotfiles: "ignore", index: false }));
      app.use("/auth", express.static(path.join(ROOT, "auth"), { dotfiles: "ignore", index: false }));
      app.use("/css", express.static(path.join(ROOT, "css"), { dotfiles: "ignore", index: false }));
      app.use("/js", express.static(path.join(ROOT, "js"), { dotfiles: "ignore", index: false }));
      app.use("/pages", express.static(path.join(ROOT, "pages"), { dotfiles: "ignore", index: false }));
      app.use("/admin", express.static(path.join(ROOT, "admin"), { dotfiles: "ignore", index: false }));

      app.get("/", (request, response) => {
        const user = getCurrentUser(request);
        if (!user) {
          response.redirect(302, "/auth/login.html");
          return;
        }
        response.redirect(302, user.role === "admin" ? "/admin/dashboard.html" : "/index.html");
      });

      app.get("/index.html", (request, response) => response.sendFile(path.join(ROOT, "index.html")));

      app.use((error, request, response, next) => {
        if (response.headersSent) {
          next(error);
          return;
        }
        if (error instanceof SyntaxError && "body" in error) {
          response.status(400).json({ error: "بيانات الطلب غير صالحة." });
          return;
        }
        console.error("Request failed:", error);
        response.status(500).json({ error: "حدث خطأ في الخادم." });
      });

      return { app, database };
    }

  if (require.main === module) {
      const { app, database } = createApp();
      const port = Number(process.env.PORT || 3000);
      const server = app.listen(port, () => {
        console.log(`MADAR server listening at http://localhost:${port}`);
      });
      const shutdown = () => server.close(() => {
        database.close();
        process.exit(0);
      });
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    }

    module.exports = { createApp };

