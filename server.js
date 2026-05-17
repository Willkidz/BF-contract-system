const path = require("path");
const fs = require("fs");
require("dotenv").config();
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || "change-this-session-secret-before-deploy";
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || bcrypt.hashSync("admin123", 12);
const COOKIE_SECURE = process.env.COOKIE_SECURE === "true";
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || undefined;
const PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN || "";
const LOGIN_ORIGIN = process.env.LOGIN_ORIGIN || "";
const ADMIN_ORIGIN = process.env.ADMIN_ORIGIN || "";
const FIXED_CONTRACT_AMOUNT = 5000;
const TAIWAN_TIME_ZONE = "Asia/Taipei";
const agreementText =
  "我已詳細閱讀並完全理解本協議的所有內容，並自願同意接受本協議的所有條款和條件。我確認已充分了解相關的權利、義務和風險，並願意承擔相應的法律責任。";

const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "contracts.db"));
db.pragma("journal_mode = DELETE");

db.exec(`
  CREATE TABLE IF NOT EXISTS contracts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_number TEXT NOT NULL UNIQUE,
    borrower_name TEXT NOT NULL,
    identity_number TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 5000,
    effective_date TEXT NOT NULL,
    signed_date TEXT NOT NULL,
    agreement_text TEXT NOT NULL,
    signature_image TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    level TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expired INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

class SqliteSessionStore extends session.Store {
  constructor(database) {
    super();
    this.db = database;
    this.getSession = this.db.prepare("SELECT sess FROM sessions WHERE sid = ? AND expired > ?");
    this.setSession = this.db.prepare(
      "INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired",
    );
    this.destroySession = this.db.prepare("DELETE FROM sessions WHERE sid = ?");
    this.cleanupSessions = this.db.prepare("DELETE FROM sessions WHERE expired <= ?");
  }

  get(sid, callback) {
    try {
      const row = this.getSession.get(sid, Date.now());
      callback(null, row ? JSON.parse(row.sess) : null);
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sess, callback) {
    try {
      const maxAge = sess.cookie?.maxAge || 1000 * 60 * 60 * 8;
      this.setSession.run(sid, JSON.stringify(sess), Date.now() + maxAge);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback) {
    try {
      this.destroySession.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  pruneExpired() {
    this.cleanupSessions.run(Date.now());
  }
}

const memberCount = db.prepare("SELECT COUNT(*) AS count FROM members").get().count;
if (memberCount === 0) {
  const insertMember = db.prepare("INSERT INTO members (name, level, note) VALUES (?, ?, ?)");
  [
    ["管理員", "系統管理員", "可檢視全部合約、會員層級與列印紀錄"],
    ["審核主管", "高級會員", "可審核合約與查詢簽署資料"],
    ["客服人員", "一般會員", "可協助查詢簽署狀態與會員資料"],
  ].forEach((member) => insertMember.run(...member));
}

const adminUserCount = db.prepare("SELECT COUNT(*) AS count FROM admin_users").get().count;
if (adminUserCount === 0) {
  db.prepare("INSERT INTO admin_users (username, password_hash, role) VALUES (?, ?, ?)").run(
    ADMIN_USERNAME,
    ADMIN_PASSWORD_HASH,
    "super_admin",
  );
}

const sessionStore = new SqliteSessionStore(db);
sessionStore.pruneExpired();
setInterval(() => sessionStore.pruneExpired(), 1000 * 60 * 30);

app.set("trust proxy", 1);
app.use(express.json({ limit: "15mb" }));
app.use(
  session({
    name: "contract_admin_sid",
    store: sessionStore,
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      domain: COOKIE_DOMAIN,
      httpOnly: true,
      maxAge: 1000 * 60 * 60 * 8,
      sameSite: "lax",
      secure: COOKIE_SECURE,
    },
  }),
);

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  if (!req.session.admin) {
    res.status(401).json({ message: "尚未登入。" });
    return;
  }

  res.json({
    username: req.session.admin.username,
    role: req.session.admin.role,
  });
});

app.post("/api/auth/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const adminUser = db.prepare("SELECT * FROM admin_users WHERE username = ?").get(username);

  if (!adminUser || !(await bcrypt.compare(password, adminUser.password_hash))) {
    res.status(401).json({ message: "帳號或密碼錯誤。" });
    return;
  }

  req.session.regenerate((error) => {
    if (error) {
      res.status(500).json({ message: "登入失敗，請稍後再試。" });
      return;
    }

    req.session.admin = {
      id: adminUser.id,
      username: adminUser.username,
      role: adminUser.role,
    };
    res.json({ ok: true });
  });
});

app.post("/api/auth/logout", requireAuth, (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      res.status(500).json({ message: "登出失敗，請稍後再試。" });
      return;
    }

    res.clearCookie("contract_admin_sid", { domain: COOKIE_DOMAIN });
    res.json({ ok: true });
  });
});

app.get("/api/contracts", requireAuth, (req, res) => {
  const search = String(req.query.search || "").trim();
  const rows = search
    ? db
        .prepare(
          `
          SELECT * FROM contracts
          WHERE contract_number LIKE @keyword
             OR borrower_name LIKE @keyword
             OR identity_number LIKE @keyword
          ORDER BY id DESC
        `,
        )
        .all({ keyword: `%${search}%` })
    : db.prepare("SELECT * FROM contracts ORDER BY id DESC").all();

  res.json(rows.map(toContractDto));
});

app.post("/api/contracts", (req, res) => {
  const borrowerName = String(req.body.borrowerName || "").trim();
  const identityNumber = String(req.body.identityNumber || "").trim().toUpperCase();
  const signatureImage = String(req.body.signatureImage || "");
  const today = getToday();

  if (!borrowerName || !identityNumber || !signatureImage) {
    res.status(400).json({ message: "姓名、身分證字號與電子簽名皆為必填。" });
    return;
  }

  if (!hasValidSignatureImage(signatureImage)) {
    res.status(400).json({ message: "電子簽名無效，請重新手寫簽名後再送出。" });
    return;
  }

  if (!/^[A-Z0-9]{10}$/.test(identityNumber)) {
    res.status(400).json({ message: "身分證格式錯誤。" });
    return;
  }

  if (!req.body.agreementAccepted) {
    res.status(400).json({ message: "請先勾選同意條款。" });
    return;
  }

  const contractNumber = createContractNumber();
  const info = db
    .prepare(
      `
      INSERT INTO contracts (
        contract_number,
        borrower_name,
        identity_number,
        amount,
        effective_date,
        signed_date,
        agreement_text,
        signature_image
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    )
    .run(
      contractNumber,
      borrowerName,
      identityNumber,
      FIXED_CONTRACT_AMOUNT,
      today,
      today,
      agreementText,
      signatureImage,
    );

  const row = db.prepare("SELECT * FROM contracts WHERE id = ?").get(info.lastInsertRowid);
  res.status(201).json(toContractDto(row));
});

app.post("/api/contracts/seed", requireAuth, (req, res) => {
  const examples = [
    ["C-2026-033", "飛俠", "Y389492111", "2026-05-07"],
    ["C-2026-032", "最終測試用戶", "A999777666", "2026-05-07"],
    ["C-2026-031", "測試用戶", "Z999888777", "2026-05-07"],
    ["C-2026-030", "韓打", "K556644987", "2026-05-08"],
    ["C-2026-029", "藍款", "A182829292", "2026-05-08"],
  ];

  const exists = db.prepare("SELECT id FROM contracts WHERE contract_number = ?");
  const insert = db.prepare(`
    INSERT INTO contracts (
      contract_number,
      borrower_name,
      identity_number,
      amount,
      effective_date,
      signed_date,
      agreement_text,
      signature_image
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seed = db.transaction(() => {
    examples.forEach(([contractNumber, borrowerName, identityNumber, signedDate]) => {
      if (exists.get(contractNumber)) return;
      insert.run(
        contractNumber,
        borrowerName,
        identityNumber,
        FIXED_CONTRACT_AMOUNT,
        signedDate,
        signedDate,
        agreementText,
        createSignatureSvg(borrowerName),
      );
    });
  });

  seed();
  res.json({ ok: true });
});

app.get("/api/members", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT name, level, note FROM members ORDER BY id ASC").all();
  res.json(rows);
});

app.get("/api/admin-users", requireAuth, requireSuperAdmin, (req, res) => {
  const rows = db
    .prepare("SELECT id, username, role, created_at FROM admin_users ORDER BY id ASC")
    .all();
  res.json(rows.map(toAdminUserDto));
});

app.post("/api/admin-users", requireAuth, requireSuperAdmin, async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");

  if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
    res.status(400).json({ message: "帳號需為 3-30 碼英文、數字或底線。" });
    return;
  }

  if (password.length < 6) {
    res.status(400).json({ message: "密碼至少需要 6 碼。" });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const info = db
      .prepare("INSERT INTO admin_users (username, password_hash, role) VALUES (?, ?, 'staff')")
      .run(username, passwordHash);
    const row = db.prepare("SELECT id, username, role, created_at FROM admin_users WHERE id = ?").get(info.lastInsertRowid);
    res.status(201).json(toAdminUserDto(row));
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      res.status(409).json({ message: "此帳號已存在。" });
      return;
    }

    res.status(500).json({ message: "新增帳號失敗。" });
  }
});

app.patch("/api/admin-users/:id/password", requireAuth, requireSuperAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const password = String(req.body.password || "");

  if (password.length < 6) {
    res.status(400).json({ message: "密碼至少需要 6 碼。" });
    return;
  }

  const user = db.prepare("SELECT id FROM admin_users WHERE id = ?").get(id);
  if (!user) {
    res.status(404).json({ message: "找不到此帳號。" });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  db.prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?").run(passwordHash, id);
  res.json({ ok: true });
});

app.delete("/api/admin-users/:id", requireAuth, requireSuperAdmin, (req, res) => {
  const id = Number(req.params.id);

  if (id === req.session.admin.id) {
    res.status(400).json({ message: "不可刪除目前登入中的帳號。" });
    return;
  }

  const user = db.prepare("SELECT id, role FROM admin_users WHERE id = ?").get(id);
  if (!user) {
    res.status(404).json({ message: "找不到此帳號。" });
    return;
  }

  if (user.role === "super_admin") {
    res.status(400).json({ message: "不可刪除總權限帳號。" });
    return;
  }

  db.prepare("DELETE FROM admin_users WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/styles.css", (req, res) => {
  res.sendFile(path.join(__dirname, "styles.css"));
});

app.get("/app.js", (req, res) => {
  res.sendFile(path.join(__dirname, "app.js"));
});

app.get("/runtime-config.js", (req, res) => {
  res.type("application/javascript");
  res.send(`window.ADMIN_ORIGIN = ${JSON.stringify(ADMIN_ORIGIN)};`);
});

app.get("/", (req, res) => {
  if (isLoginHost(req)) {
    res.redirect("/login.html");
    return;
  }

  if (isAdminHost(req)) {
    res.redirect("/admin.html");
    return;
  }

  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/index.html", (req, res) => {
  if (isLoginHost(req)) {
    res.redirect("/login.html");
    return;
  }

  if (isAdminHost(req)) {
    res.redirect("/admin.html");
    return;
  }

  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/login.html", redirectIfAuthenticated, (req, res) => {
  if (isPublicHost(req)) {
    res.redirect(loginUrl(req));
    return;
  }

  res.sendFile(path.join(__dirname, "login.html"));
});

app.get(["/admin", "/admin.html"], requirePageAuth, (req, res) => {
  if (!isAdminHost(req) && ADMIN_ORIGIN) {
    res.redirect(adminUrl(req));
    return;
  }

  res.sendFile(path.join(__dirname, "admin.html"));
});

const server = app.listen(PORT, () => {
  console.log(`電子簽約系統已啟動：http://localhost:${PORT}`);
  if (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD_HASH) {
    console.warn("提醒：部署到 VPS 前請設定 SESSION_SECRET 與 ADMIN_PASSWORD_HASH。");
    console.warn("本機預設登入：admin / admin123");
  }
});
server.ref();

function requireAuth(req, res, next) {
  if (req.session.admin) {
    next();
    return;
  }

  res.status(401).json({ message: "請先登入管理後台。" });
}

function requireSuperAdmin(req, res, next) {
  if (req.session.admin?.role === "super_admin") {
    next();
    return;
  }

  res.status(403).json({ message: "此功能僅限總權限帳號使用。" });
}

function requirePageAuth(req, res, next) {
  if (req.session.admin) {
    next();
    return;
  }

  res.redirect(loginUrl(req));
}

function redirectIfAuthenticated(req, res, next) {
  if (req.session.admin) {
    res.redirect(adminUrl(req));
    return;
  }

  next();
}

function requestHost(req) {
  return String(req.headers.host || "").split(":")[0].toLowerCase();
}

function originHost(origin) {
  try {
    return origin ? new URL(origin).hostname.toLowerCase() : "";
  } catch {
    return "";
  }
}

function isPublicHost(req) {
  return PUBLIC_ORIGIN && requestHost(req) === originHost(PUBLIC_ORIGIN);
}

function isLoginHost(req) {
  return LOGIN_ORIGIN && requestHost(req) === originHost(LOGIN_ORIGIN);
}

function isAdminHost(req) {
  return ADMIN_ORIGIN && requestHost(req) === originHost(ADMIN_ORIGIN);
}

function loginUrl(req) {
  return LOGIN_ORIGIN ? `${LOGIN_ORIGIN}/login.html` : "/login.html";
}

function adminUrl(req) {
  return ADMIN_ORIGIN ? `${ADMIN_ORIGIN}/admin.html` : "/admin.html";
}

function createContractNumber() {
  const { year } = getTaiwanDateParts();
  const count = db
    .prepare("SELECT COUNT(*) AS count FROM contracts WHERE contract_number LIKE ?")
    .get(`C-${year}-%`).count;
  return `C-${year}-${String(count + 1).padStart(3, "0")}`;
}

function getTaiwanDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TAIWAN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  return parts.reduce((result, part) => {
    if (part.type !== "literal") {
      result[part.type] = part.value;
    }
    return result;
  }, {});
}

function getToday() {
  const { year, month, day } = getTaiwanDateParts();
  return `${year}-${month}-${day}`;
}

function hasValidSignatureImage(dataUrl) {
  const match = /^data:image\/png;base64,(.+)$/i.exec(String(dataUrl || ""));
  if (!match) return false;

  let buffer;
  try {
    buffer = Buffer.from(match[1], "base64");
  } catch {
    return false;
  }

  if (buffer.length < 8 || buffer.toString("ascii", 1, 4) !== "PNG") {
    return false;
  }

  return buffer.length >= 8000;
}

function toContractDto(row) {
  return {
    id: row.id,
    contractNumber: row.contract_number,
    borrowerName: row.borrower_name,
    identityNumber: row.identity_number,
    amount: row.amount,
    effectiveDate: row.effective_date,
    signedDate: row.signed_date,
    agreementText: row.agreement_text,
    signatureImage: row.signature_image,
    createdAt: row.created_at,
  };
}

function toAdminUserDto(row) {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    createdAt: row.created_at,
  };
}

function createSignatureSvg(name) {
  const safeName = escapeHtml(name);
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="420" height="140" viewBox="0 0 420 140">
      <rect width="420" height="140" fill="#fff"/>
      <path d="M28 100H392" stroke="#e8cda8"/>
      <text x="92" y="82" fill="#1f1d1b" font-size="42" font-family="Microsoft JhengHei, Arial, sans-serif">${safeName}</text>
    </svg>
  `;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
