// JWT verification + role-based access control + token revocation (logout)
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { db } = require("../database");

// Secret: JWT_SECRET env var, otherwise a random one generated once and kept in backend/keys (git-ignored).
function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const dir = path.join(__dirname, "..", "keys"); const file = path.join(dir, "jwt_secret");
  try { fs.mkdirSync(dir, { recursive: true }); if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim(); } catch { /* fall through */ }
  const s = crypto.randomBytes(48).toString("hex");
  try { fs.writeFileSync(file, s, { mode: 0o600 }); } catch { /* in-memory only */ }
  return s;
}
const SECRET = loadSecret();

db.exec("CREATE TABLE IF NOT EXISTS revoked_tokens (jti TEXT PRIMARY KEY, exp INTEGER)");
const isRevoked = (jti) => !!jti && !!db.prepare("SELECT 1 FROM revoked_tokens WHERE jti=?").get(jti);
function revoke(payload) {
  if (!payload?.jti) return;
  db.prepare("INSERT OR REPLACE INTO revoked_tokens (jti, exp) VALUES (?,?)").run(payload.jti, payload.exp || 0);
  db.prepare("DELETE FROM revoked_tokens WHERE exp < ?").run(Math.floor(Date.now() / 1000)); // purge expired
}

const sign = (payload) => jwt.sign(payload, SECRET, { expiresIn: "8h", jwtid: crypto.randomUUID() });

const COOKIE = "fc_session";
const readCookie = (req, name) => {
  for (const part of String(req.headers.cookie || "").split(";")) { const i = part.indexOf("="); if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim()); }
  return null;
};
/** Browser sessions live in an httpOnly, SameSite=Strict cookie (JavaScript cannot read it, so XSS cannot steal it). */
const setAuthCookie = (res, token) => res.cookie ? res.cookie(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 8 * 3600 * 1000, path: "/" }) : null;
const clearAuthCookie = (res) => res.clearCookie && res.clearCookie(COOKIE, { path: "/" });

function authenticate(req, res, next) {
  const h = req.headers.authorization || "";
  // Authorization header (scripts/API clients) or the httpOnly session cookie (browser) - never tokens in URLs
  const token = h.startsWith("Bearer ") ? h.slice(7) : readCookie(req, COOKIE);
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    const p = jwt.verify(token, SECRET);
    if (isRevoked(p.jti)) return res.status(401).json({ error: "Session ended - please log in again" });
    req.user = p; next();
  } catch { res.status(401).json({ error: "Invalid or expired token" }); }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : res.status(403).json({ error: `Role '${req.user?.role}' is not allowed here (requires ${roles.join(" / ")})` });

module.exports = { authenticate, requireRole, sign, revoke, setAuthCookie, clearAuthCookie };
