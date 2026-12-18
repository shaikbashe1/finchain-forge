// A new company asks to become a lender: company email verified -> staff sends a form link -> company submits details and deposit reference -> admin creates the account
const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { db, log } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const lockout = require("../middleware/lockout");
const mail = require("../services/mail");
const partner = require("../services/partner");

db.exec(`CREATE TABLE IF NOT EXISTS lender_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, company TEXT, contact TEXT, email TEXT, code_hash TEXT, expires INTEGER, tries INTEGER DEFAULT 0,
  status TEXT, token_hash TEXT, details TEXT, amount REAL, txn_ref TEXT, created_at TEXT, updated_at TEXT)`);

const router = express.Router();
const SITE = () => process.env.PUBLIC_URL || "https://finchain-forge-beta.vercel.app";
const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|rediffmail|rediff|icloud|me|aol|gmx|yandex|zoho|zohomail|mail|proton|protonmail|pm|tutanota|mailinator|yopmail|tempmail|guerrillamail)\./i;
const COMPANY_COM = /^[^@\s]+@([a-z0-9-]+\.)+com$/;
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const now = () => new Date().toISOString();
const text = (v, max = 120) => String(v || "").trim().slice(0, max);
const get = (id) => db.prepare("SELECT * FROM lender_requests WHERE id=?").get(id);
const set = (id, f) => db.prepare(`UPDATE lender_requests SET ${Object.keys(f).map((k) => `${k}=@${k}`).join(", ")}, updated_at=@updated_at WHERE id=@id`).run({ ...f, updated_at: now(), id });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(500).json({ error: "Something went wrong. Please try again." }); });

// ---- public: the company ----
router.post("/", lockout.limit("lender-request", 5), wrap(async (req, res) => {
  const company = text(req.body.company), contact = text(req.body.contact), email = text(req.body.email).toLowerCase();
  if (!company || !contact) return res.status(400).json({ error: "Enter your company name and your name" });
  if (!COMPANY_COM.test(email) || FREE_MAIL.test(email)) return res.status(400).json({ error: "Use your company .com email (name@yourcompany.com). Gmail, Yahoo, Outlook and similar are not accepted." });
  if (db.prepare("SELECT 1 FROM users WHERE email=?").get(email)) return res.status(409).json({ error: "This email already has an account" });
  if (db.prepare("SELECT 1 FROM lender_requests WHERE email=? AND status NOT IN ('CODE_SENT','REJECTED')").get(email)) return res.status(409).json({ error: "We already have a request from this email. The company will connect soon." });
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  db.prepare("DELETE FROM lender_requests WHERE email=? AND status='CODE_SENT'").run(email);
  const id = db.prepare("INSERT INTO lender_requests (company, contact, email, code_hash, expires, status, created_at, updated_at) VALUES (?,?,?,?,?,'CODE_SENT',?,?)")
    .run(company, contact, email, sha(code), Date.now() + 10 * 60_000, now(), now()).lastInsertRowid;
  const m = await mail.send({ to: email, subject: "Verify your company email - FinChain Forge", text: `Hello ${contact}, your verification code is ${code}. It is valid for 10 minutes.` });
  if (m.status === "FAILED") return res.status(502).json({ error: "We could not send the email. Please try again." });
  res.status(201).json({ id, delivery: m.status });
}));

router.post("/:id/verify", lockout.limit("lender-request-verify", 20), wrap(async (req, res) => {
  const r = get(req.params.id);
  if (!r || r.status !== "CODE_SENT" || r.expires < Date.now() || r.tries >= 5) return res.status(410).json({ error: "Code expired. Send the request again." });
  if (sha(text(req.body.code)) !== r.code_hash) { set(r.id, { tries: r.tries + 1 }); return res.status(401).json({ error: "Wrong code" }); }
  set(r.id, { status: "VERIFIED", code_hash: null });
  await mail.send({ to: r.email, subject: "Request received - the company will connect soon", text: `Hello ${r.contact}, we received the lender request of ${r.company}. Our company will connect with you soon.` });
  log(r.email, "system", "LENDER_REQUEST_VERIFIED", { id: r.id, company: r.company });
  res.json({ status: "VERIFIED" });
}));

const byToken = (t) => db.prepare("SELECT * FROM lender_requests WHERE token_hash=?").get(sha(t));
router.get("/form/:token", lockout.limit("lender-form", 60), (req, res) => {
  const r = byToken(req.params.token);
  if (!r) return res.status(404).json({ error: "This link is not valid. Ask us to send it again." });
  res.json({ company: r.company, contact: r.contact, email: r.email, status: r.status, min_deposit: partner.MIN_DEPOSIT, qr: "finchain://payto/platform" });
});
router.post("/form/:token", lockout.limit("lender-form-submit", 10), wrap(async (req, res) => {
  const r = byToken(req.params.token);
  if (!r) return res.status(404).json({ error: "This link is not valid" });
  if (r.status !== "LINK_SENT") return res.status(409).json({ error: "This form was already submitted" });
  const details = { registration_no: text(req.body.registration_no, 60), address: text(req.body.address, 300), phone: text(req.body.phone, 20) };
  const amount = Number(req.body.amount), txn = text(req.body.txn_ref, 60);
  if (!details.registration_no || !details.address || !/^\+?[0-9 -]{10,15}$/.test(details.phone)) return res.status(400).json({ error: "Fill the registration number, address and a valid phone number" });
  if (!(amount >= partner.MIN_DEPOSIT && amount <= 1e9)) return res.status(400).json({ error: `Minimum deposit is ₹${partner.MIN_DEPOSIT.toLocaleString("en-IN")}` });
  if (txn.length < 6) return res.status(400).json({ error: "Enter the payment reference number" });
  if (req.body.share_accepted !== true) return res.status(400).json({ error: "Accept the 10% profit share to continue" });
  set(r.id, { status: "SUBMITTED", details: JSON.stringify(details), amount, txn_ref: txn });
  await mail.send({ to: r.email, subject: "Form received - FinChain Forge", text: `Hello ${r.contact}, we received your details and deposit reference ${txn}. We will check the deposit and tell you the next steps.` });
  res.json({ status: "SUBMITTED" });
}));

// ---- staff ----
router.get("/", authenticate, requireRole("admin", "lender"), (req, res) =>
  res.json({ requests: db.prepare("SELECT id, company, contact, email, status, details, amount, txn_ref, created_at FROM lender_requests WHERE status!='CODE_SENT' ORDER BY id DESC").all() }));

router.post("/:id/send-link", authenticate, requireRole("admin", "lender"), wrap(async (req, res) => {
  const r = get(req.params.id);
  if (!r || !["VERIFIED", "LINK_SENT"].includes(r.status)) return res.status(409).json({ error: "This request is not waiting for a form link" });
  const token = crypto.randomBytes(24).toString("hex"), link = `${SITE()}/lender-form?token=${token}`;
  const m = await mail.send({ to: r.email, subject: "Next step: complete your lender form - FinChain Forge", text: `Hello ${r.contact}, please fill the lender form and pay the deposit using the scanner shown on it:\n\n${link}\n\nDo not forward this link.` });
  if (m.status === "FAILED") return res.status(502).json({ error: "The email could not be sent. Try again." });
  set(r.id, { status: "LINK_SENT", token_hash: sha(token) });
  log(req.user.email, req.user.role, "LENDER_FORM_LINK_SENT", { id: r.id });
  res.json({ status: "LINK_SENT", delivery: m.status });
}));

router.post("/:id/confirm", authenticate, requireRole("admin"), wrap(async (req, res) => {
  const r = get(req.params.id);
  if (!r || r.status !== "SUBMITTED") return res.status(409).json({ error: "The company has not submitted the form" });
  if (db.prepare("SELECT 1 FROM users WHERE email=?").get(r.email)) return res.status(409).json({ error: "This email already has an account" });
  const password = crypto.randomBytes(9).toString("base64url"), at = now();
  db.transaction(() => {
    const uid = db.prepare("INSERT INTO users (email, password_hash, role, name) VALUES (?,?, 'lender', ?)").run(r.email, bcrypt.hashSync(password, 10), r.company).lastInsertRowid;
    db.prepare("INSERT OR REPLACE INTO lender_partners (user_id, company, company_email, email_verified, share_accepted, status, admin_note, decided_by, decided_at) VALUES (?,?,?,1,1,'APPROVED',?,?,?)")
      .run(uid, r.company, r.email, "Joined through a lender request", req.user.email, at);
    db.prepare("INSERT INTO payments (user_key, purpose, method, label, amount, status, created_at, paid_at) VALUES (?,'DEPOSIT','QR',?,?,'PAID',?,?)").run(String(uid), `${r.company} deposit, ref ${r.txn_ref}`, r.amount, at, at);
    set(r.id, { status: "APPROVED", token_hash: null });
  })();
  const m = await mail.send({ to: r.email, subject: "Welcome - your lender account is ready", text: `Hello ${r.contact}, your deposit is confirmed. Sign in at ${SITE()}/login (Lender tab).\nEmail: ${r.email}\nTemporary password: ${password}\nA sign-in code will also be emailed to you.` });
  log(req.user.email, "admin", "LENDER_ACCOUNT_CREATED", { id: r.id, company: r.company });
  res.json({ status: "APPROVED", delivery: m.status });
}));

module.exports = router;
