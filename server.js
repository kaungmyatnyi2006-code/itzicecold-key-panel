require("dotenv").config();
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === "production";
if (isProd && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error("Set SESSION_SECRET to a random value of at least 32 characters.");
}
const sessionSecret = process.env.SESSION_SECRET || "local-development-secret-change-before-deploy";
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "panel.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS licenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, license_key TEXT UNIQUE NOT NULL,
  duration_days INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', device_id TEXT
);
`);

const adminUser = process.env.ADMIN_USERNAME || "admin";
const adminPass = process.env.ADMIN_PASSWORD || "ChangeThisPassword!123";
const existing = db.prepare("SELECT id FROM admins WHERE username=?").get(adminUser);
if (!existing) {
  const hash = bcrypt.hashSync(adminPass, 12);
  db.prepare("INSERT INTO admins(username,password_hash) VALUES(?,?)").run(adminUser, hash);
  console.log(`Created admin account: ${adminUser}`);
  if (!process.env.ADMIN_PASSWORD) console.warn("WARNING: Set ADMIN_PASSWORD before public deployment.");
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir }),
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: isProd, maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const keyLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

function requireAdmin(req, res, next) {
  if (!req.session.adminId) return res.status(401).json({ error: "Admin login required." });
  next();
}
function makeKey() {
  const part = () => crypto.randomBytes(3).toString("hex").toUpperCase();
  return `ITZ-${part()}-${part()}-${part()}`;
}
function datePlusDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}
function publicLicense(row) {
  return {
    id: row.id, key: row.license_key, durationDays: row.duration_days,
    createdAt: row.created_at, expiresAt: row.expires_at,
    status: new Date(row.expires_at) <= new Date() ? "expired" : row.status,
    deviceBound: Boolean(row.device_id)
  };
}

app.post("/api/admin/login", loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const admin = db.prepare("SELECT * FROM admins WHERE username=?").get(String(username || ""));
  if (!admin || !bcrypt.compareSync(String(password || ""), admin.password_hash)) {
    return res.status(401).json({ error: "Invalid username or password." });
  }
  req.session.adminId = admin.id;
  req.session.adminName = admin.username;
  res.json({ ok: true, username: admin.username });
});
app.post("/api/admin/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});
app.get("/api/admin/me", requireAdmin, (req, res) => res.json({ username: req.session.adminName }));

app.get("/api/admin/stats", requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT * FROM licenses").all();
  const active = rows.filter(r => r.status === "active" && new Date(r.expires_at) > new Date()).length;
  res.json({ total: rows.length, active, expired: rows.length - active, bound: rows.filter(r => r.device_id).length });
});
app.get("/api/admin/licenses", requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT * FROM licenses ORDER BY id DESC LIMIT 300").all();
  res.json(rows.map(publicLicense));
});
app.post("/api/admin/licenses", requireAdmin, (req, res) => {
  const days = Number(req.body.days);
  if (![1, 7, 30].includes(days)) return res.status(400).json({ error: "Choose 1, 7, or 30 days." });
  let key;
  do { key = makeKey(); } while (db.prepare("SELECT id FROM licenses WHERE license_key=?").get(key));
  const now = new Date().toISOString();
  const expires = datePlusDays(days);
  const result = db.prepare("INSERT INTO licenses(license_key,duration_days,created_at,expires_at) VALUES(?,?,?,?)")
    .run(key, days, now, expires);
  res.json({ ok: true, license: publicLicense(db.prepare("SELECT * FROM licenses WHERE id=?").get(result.lastInsertRowid)) });
});
app.post("/api/admin/licenses/:id/revoke", requireAdmin, (req, res) => {
  const result = db.prepare("UPDATE licenses SET status='revoked' WHERE id=?").run(Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: "Key not found." });
  res.json({ ok: true });
});
app.post("/api/admin/password", requireAdmin, (req, res) => {
  const password = String((req.body || {}).password || "");
  if (password.length < 12) return res.status(400).json({ error: "Use at least 12 characters." });
  const hash = bcrypt.hashSync(password, 12);
  db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hash, req.session.adminId);
  res.json({ ok: true });
});

// User activation/login: the first successful login binds the key to the submitted device ID.
app.post("/api/user/login", keyLimiter, (req, res) => {
  const key = String((req.body || {}).key || "").trim().toUpperCase();
  const deviceId = String((req.body || {}).deviceId || "").trim();
  if (!key || deviceId.length < 8 || deviceId.length > 128) {
    return res.status(400).json({ error: "Enter a valid key and device ID." });
  }
  const row = db.prepare("SELECT * FROM licenses WHERE license_key=?").get(key);
  if (!row) return res.status(401).json({ error: "Key not found." });
  if (row.status !== "active") return res.status(403).json({ error: "This key has been revoked." });
  if (new Date(row.expires_at) <= new Date()) return res.status(403).json({ error: "This key has expired." });
  if (row.device_id && row.device_id !== deviceId) {
    return res.status(403).json({ error: "This key is already bound to another device." });
  }
  if (!row.device_id) db.prepare("UPDATE licenses SET device_id=? WHERE id=?").run(deviceId, row.id);
  req.session.userLicenseId = row.id;
  res.json({ ok: true, expiresAt: row.expires_at, message: "License active and device bound." });
});
app.get("/api/user/me", (req, res) => {
  if (!req.session.userLicenseId) return res.status(401).json({ error: "Please log in with your license key." });
  const row = db.prepare("SELECT * FROM licenses WHERE id=?").get(req.session.userLicenseId);
  if (!row || row.status !== "active" || new Date(row.expires_at) <= new Date()) {
    req.session.userLicenseId = null;
    return res.status(403).json({ error: "License is no longer active." });
  }
  res.json({ ok: true, expiresAt: row.expires_at, deviceBound: Boolean(row.device_id) });
});
app.post("/api/user/logout", (req, res) => {
  req.session.userLicenseId = null;
  res.json({ ok: true });
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`ITZICECOLD panel running at http://localhost:${PORT}`));
