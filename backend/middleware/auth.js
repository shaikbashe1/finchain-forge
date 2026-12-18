// JWT verification + role-based access control
const jwt = require("jsonwebtoken");
const SECRET = process.env.JWT_SECRET || "finchain-forge-2k26-demo-secret";

const sign = (payload) => jwt.sign(payload, SECRET, { expiresIn: "8h" });

function authenticate(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : req.query.token; // ?token= allows opening PDFs in a new tab
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try { req.user = jwt.verify(token, SECRET); next(); }
  catch { res.status(401).json({ error: "Invalid or expired token" }); }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : res.status(403).json({ error: `Role '${req.user?.role}' is not allowed here (requires ${roles.join(" / ")})` });

module.exports = { authenticate, requireRole, sign };
