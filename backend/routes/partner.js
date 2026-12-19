// Lender onboarding, sandbox card/PhonePe payments, admin + auditor verification, statements and fraud alerts
const express = require("express");
const crypto = require("crypto");
const { db, log } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const lockout = require("../middleware/lockout");
const documents = require("../services/documents");
const ledger = require("../services/ledger");
const mail = require("../services/mail");
const repayment = require("../services/repay");
const partner = require("../services/partner");
const fraud = require("../services/fraud");
const chain = require("../services/blockchain");

const router = express.Router();
router.use(authenticate);

const TEST_CARDS = ["4111111111111111", "4242424242424242", "5555555555554444"]; // published test numbers - real cards are refused
const FREE_MAIL = /@(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|rediffmail|rediff|icloud|me|aol|gmx|yandex|zohomail|mail|proton(mail)?|pm|tutanota|mailinator|yopmail|tempmail|guerrillamail)\./i;
const userId = (req) => db.prepare("SELECT id FROM users WHERE email=?").get(req.user.email)?.id;
const code6 = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
const emailCodes = new Map(), thumbChallenges = new Map();
const save = (uid, fields) => db.prepare(`UPDATE lender_partners SET ${Object.keys(fields).map((k) => `${k}=@${k}`).join(", ")} WHERE user_id=@uid`).run({ ...fields, uid });

// ---------- sandbox payments (deposit by lender, repayment by borrower) ----------
router.post("/pay/start", requireRole("lender", "borrower"), lockout.limit("sandbox-pay", 30), require("../middleware/faceCheck").requireFace, (req, res) => {
  const b = req.body || {}, lender = req.user.role === "lender";
  const amount = Math.round(Number(b.amount));
  if (!(amount >= 1 && amount <= 10000000)) return res.status(400).json({ error: "Enter an amount between ₹1 and ₹1,00,00,000" });
  let label;
  if (b.method === "CREDIT_CARD" || b.method === "DEBIT_CARD") {
    const n = String(b.card_number || "").replace(/\s/g, "");
    if (!TEST_CARDS.includes(n)) return res.status(400).json({ error: "Sandbox only: use test card 4111 1111 1111 1111. Never enter a real card." });
    const m = /^(\d{2})\/(\d{2})$/.exec(String(b.expiry || ""));
    if (!m || +m[1] < 1 || +m[1] > 12 || new Date(2000 + +m[2], +m[1], 1) <= new Date()) return res.status(400).json({ error: "Enter a future expiry date as MM/YY" });
    if (!/^\d{3}$/.test(String(b.cvv || ""))) return res.status(400).json({ error: "Enter any 3-digit test CVV" });
    label = `${b.method === "CREDIT_CARD" ? "Credit" : "Debit"} card ••${n.slice(-4)}`; // the number and CVV are never stored
  } else if (b.method === "PHONEPE") {
    const upi = String(b.upi_id || "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}@testupi$/.test(upi)) return res.status(400).json({ error: "Sandbox only: use a test UPI ID such as demo@testupi" });
    label = `PhonePe ${upi}`;
  } else return res.status(400).json({ error: "Choose credit card, debit card or PhonePe" });
  let appId = null;
  if (!lender) {
    const a = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(String(b.application_id || ""));
    if (!a || a.member_id !== req.user.sub) return res.status(404).json({ error: "Choose one of your own loans" });
    if (a.status !== "DISBURSED") return res.status(409).json({ error: "This loan has nothing to repay right now" });
    appId = a.application_id;
  }
  const code = code6();
  const id = db.prepare("INSERT INTO payments (user_key, purpose, application_id, method, label, amount, code, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(String(lender ? userId(req) : req.user.sub), lender ? "DEPOSIT" : "REPAY", appId, b.method, label, amount, code, "OTP_SENT", new Date().toISOString()).lastInsertRowid;
  res.status(201).json({ id, label, amount, demo_otp: code, note: "SANDBOX bank verification: no real bank is contacted and no real money moves." });
});

router.post("/pay/confirm", requireRole("lender", "borrower"), lockout.limit("sandbox-confirm", 40), async (req, res) => {
  const key = String(req.user.role === "lender" ? userId(req) : req.user.sub);
  const p = db.prepare("SELECT * FROM payments WHERE id=? AND user_key=?").get(Number(req.body.id), key);
  if (!p || p.status !== "OTP_SENT" || Date.now() - new Date(p.created_at) > 10 * 60000) return res.status(409).json({ error: "This payment has expired. Start again." });
  if (String(req.body.otp || "").trim() !== p.code) {
    db.prepare("UPDATE payments SET tries=tries+1, status=CASE WHEN tries>=4 THEN 'FAILED' ELSE status END WHERE id=?").run(p.id);
    return res.status(401).json({ error: "Wrong verification code" });
  }
  // claim the payment first so a double click cannot pay twice
  if (!db.prepare("UPDATE payments SET status='PAID', paid_at=?, code=NULL WHERE id=? AND status='OTP_SENT'").run(new Date().toISOString(), p.id).changes) return res.status(409).json({ error: "Already paid" });
  try {
    let extra = {};
    if (p.purpose === "REPAY") {
      const a = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(p.application_id);
      const r = await repayment.applyRepayment(a, p.amount, req.user);
      extra = { remaining: r.loan.remaining };
    } else await ledger.safeRecord(`PARTNER-${key}`, "CUSTOM", `PAY-${p.id}`, { deposit: p.amount, method: p.method, payment_id: p.id });
    log(req.user.email || req.user.sub, req.user.role, "SANDBOX_PAYMENT", { purpose: p.purpose, amount: p.amount, method: p.method });
    res.json({ ok: true, amount: p.amount, label: p.label, ...extra });
  } catch (e) {
    db.prepare("UPDATE payments SET status='FAILED' WHERE id=?").run(p.id);
    res.status(409).json({ error: "Payment reversed: " + chain.revertReason(e) });
  }
});

// ---------- lender onboarding ----------
const view = (uid) => {
  const p = partner.partnerOf(uid);
  return { partner: p || null, deposited: partner.depositsOf(uid), min_deposit: partner.MIN_DEPOSIT, admin_share: partner.ADMIN_SHARE };
};
router.get("/me", requireRole("lender"), (req, res) => res.json(view(userId(req))));

router.post("/company", requireRole("lender"), lockout.limit("partner-email", 10), async (req, res) => {
  const company = String(req.body.company || "").trim(), email = String(req.body.email || "").trim().toLowerCase();
  if (company.length < 3 || company.length > 80) return res.status(400).json({ error: "Enter your company name" });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid email" });
  if (FREE_MAIL.test(email)) return res.status(400).json({ error: "Use your company email (name@yourcompany.com). Gmail, Yahoo, Outlook and similar are not accepted." });
  const uid = userId(req), code = code6();
  if (["EXIT_REQUESTED", "EXITED"].includes(partner.partnerOf(uid)?.status)) return res.status(409).json({ error: "You are leaving the platform. Use Join again first." });
  emailCodes.set(uid, { code, email, company, tries: 0, expires: Date.now() + 10 * 60000 });
  const m = await mail.send({ to: email, userId: uid, subject: "Verify your company email - FinChain Forge", text: `Your company email code is ${code}. It is valid for 10 minutes.` });
  res.json({ delivery: m.status, ...(m.status === "SIMULATED" ? { demo_otp: code } : {}) });
});

router.post("/company/verify", requireRole("lender"), lockout.limit("partner-email-verify", 20), (req, res) => {
  const uid = userId(req), c = emailCodes.get(uid);
  if (!c || c.expires < Date.now() || c.tries >= 5) return res.status(401).json({ error: "Code expired. Send a new one." });
  if (String(req.body.otp || "").trim() !== c.code) { c.tries++; return res.status(401).json({ error: "Wrong code" }); }
  emailCodes.delete(uid);
  db.prepare("INSERT OR IGNORE INTO lender_partners (user_id) VALUES (?)").run(uid);
  save(uid, { company: c.company, company_email: c.email, email_verified: 1, status: "DRAFT", admin_note: null, auditor_by: null, auditor_at: null });
  log(req.user.email, "lender", "COMPANY_EMAIL_VERIFIED", { company: c.company });
  res.json(view(uid));
});

const draft = (req, res) => {
  const uid = userId(req), p = partner.partnerOf(uid);
  if (!p?.email_verified) { res.status(409).json({ error: "Verify your company email first" }); return null; }
  if (["PENDING_ADMIN", "APPROVED", "EXIT_REQUESTED"].includes(p.status)) { res.status(409).json({ error: "Your verification is already submitted" }); return null; }
  return uid;
};
async function store(dataUrl, types, uid, docType, name, by, max) {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+)(;codecs=[^;,]+)?;base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ""));
  if (!m || !types.includes(m[1].toLowerCase())) throw Object.assign(new Error(`Unsupported file type for ${name}`), { status: 400 });
  if (m[3].length > max) throw Object.assign(new Error(`${name} is too large`), { status: 400 });
  const doc = await documents.addDocument({ buffer: Buffer.from(m[3], "base64"), filename: `${name}_${Date.now()}.${m[1].split("/")[1]}`, mime: m[1], docType, memberId: `LENDER-${uid}`, by });
  return doc.cid;
}
const upload = (fn) => async (req, res) => {
  try { const uid = draft(req, res); if (!uid) return; await fn(req, uid); res.json(view(uid)); }
  catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ error: e.status ? e.message : "Could not save" }); }
};
router.post("/idcard", requireRole("lender"), upload(async (req, uid) => save(uid, { id_card_cid: await store(req.body.file, ["image/png", "image/jpeg", "application/pdf"], uid, "COMPANY_ID", "company_id", req.user.email, 1_800_000) })));
router.post("/photo", requireRole("lender"), upload(async (req, uid) => {
  const cid = await store(req.body.image, ["image/png", "image/jpeg"], uid, "LIVE_CAPTURE", "partner_photo", req.user.email, 1_500_000);
  const d = req.body.descriptor, ok = Array.isArray(d) && d.length === 128 && d.every(Number.isFinite);
  save(uid, { photo_cid: cid, face_checked: ok ? 1 : 0, lat: Number.isFinite(req.body.lat) ? req.body.lat : null, lon: Number.isFinite(req.body.lon) ? req.body.lon : null });
}));
router.post("/voice", requireRole("lender"), upload(async (req, uid) => save(uid, { voice_cid: await store(req.body.audio, ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"], uid, "VOICE_SAMPLE", "voice", req.user.email, 1_500_000) })));

// thumbprint: the device's own fingerprint / face / PIN unlock through WebAuthn. The print never leaves the device.
router.get("/thumb/challenge", requireRole("lender"), (req, res) => {
  const c = crypto.randomBytes(32).toString("base64url"); thumbChallenges.set(userId(req), c);
  res.json({ challenge: c });
});
router.post("/thumb", requireRole("lender"), upload(async (req, uid) => {
  let cd; try { cd = JSON.parse(Buffer.from(String(req.body.client_data || ""), "base64").toString()); } catch { cd = null; }
  if (!cd || cd.type !== "webauthn.create" || cd.challenge !== thumbChallenges.get(uid)) throw Object.assign(new Error("Device check failed. Try again."), { status: 400 });
  thumbChallenges.delete(uid); save(uid, { thumb_ok: 1 });
}));

router.post("/submit", requireRole("lender"), (req, res) => {
  const uid = draft(req, res); if (!uid) return;
  const p = partner.partnerOf(uid);
  const missing = [!p.id_card_cid && "company ID card", !p.photo_cid && "live photo", !p.voice_cid && "voice sample", partner.depositsOf(uid) < partner.MIN_DEPOSIT && "₹10,00,000 deposit", req.body.accept_share !== true && "acceptance of the 10% profit share"].filter(Boolean);
  if (missing.length) return res.status(409).json({ error: "Still missing: " + missing.join(", ") });
  save(uid, { share_accepted: 1, status: "PENDING_ADMIN" });
  log(req.user.email, "lender", "PARTNER_SUBMITTED", {});
  res.json(view(uid));
});
router.post("/reset", requireRole("lender"), (req, res) => { // demo helper: walk through onboarding again
  const uid = userId(req);
  if (partner.partnerOf(uid)?.status === "EXIT_REQUESTED") return res.status(409).json({ error: "Your exit is waiting for the Admin to return your money" });
  if (partner.partnerOf(uid)) save(uid, { email_verified: 0, status: "DRAFT", id_card_cid: null, photo_cid: null, voice_cid: null, thumb_ok: 0, face_checked: 0, share_accepted: 0, deposit_from: new Date().toISOString(), admin_note: null, auditor_by: null, auditor_at: null });
  log(req.user.email, "lender", "PARTNER_RESET", {});
  res.json(view(uid));
});

// ---------- admin decision, auditor verification ----------
router.get("/list", requireRole("admin", "auditor"), (req, res) => res.json({ partners: db.prepare("SELECT p.*, u.name, u.email login FROM lender_partners p JOIN users u ON u.id=p.user_id").all().map((p) => ({ ...p, deposited: partner.depositsOf(p.user_id) })) }));
router.post("/:uid/decision", requireRole("admin"), async (req, res) => {
  const uid = Number(req.params.uid), p = partner.partnerOf(uid), note = String(req.body.note || "").trim();
  if (!p || p.status !== "PENDING_ADMIN") return res.status(409).json({ error: "Nothing waiting for a decision" });
  if (!["APPROVE", "REJECT"].includes(req.body.decision)) return res.status(400).json({ error: "decision must be APPROVE or REJECT" });
  if (req.body.decision === "REJECT" && !note) return res.status(400).json({ error: "Write the reason for rejecting" });
  const status = req.body.decision === "APPROVE" ? "APPROVED" : "REJECTED";
  save(uid, { status, admin_note: note || null, decided_by: req.user.email, decided_at: new Date().toISOString() });
  await ledger.safeRecord(`PARTNER-${uid}`, "CUSTOM", `DECISION-${Date.now()}`, { decision: status, by: req.user.email });
  log(req.user.email, "admin", "PARTNER_" + status, { uid });
  res.json({ ok: true, status });
});
router.post("/:uid/audit", requireRole("auditor"), (req, res) => {
  const uid = Number(req.params.uid), p = partner.partnerOf(uid);
  if (!p || p.status !== "APPROVED") return res.status(409).json({ error: "Only approved partners can be audited" });
  save(uid, { auditor_by: req.user.email, auditor_at: new Date().toISOString() });
  log(req.user.email, "auditor", "PARTNER_AUDITED", { uid });
  res.json({ ok: true });
});

// ---------- leaving the platform: the lender's money goes back ----------
router.post("/exit", requireRole("lender"), async (req, res) => {
  const uid = userId(req), p = partner.partnerOf(uid);
  if (p?.status !== "APPROVED") return res.status(409).json({ error: "Only an approved partner can leave" });
  save(uid, { status: "EXIT_REQUESTED", admin_note: null });
  await ledger.safeRecord(`PARTNER-${uid}`, "CUSTOM", `EXIT-${Date.now()}`, { exit: "REQUESTED" });
  log(req.user.email, "lender", "PARTNER_EXIT_REQUESTED", {});
  res.json(view(uid));
});
router.post("/exit/cancel", requireRole("lender"), async (req, res) => { // possible until the Admin has returned the money
  const uid = userId(req), p = partner.partnerOf(uid);
  if (p?.status !== "EXIT_REQUESTED") return res.status(409).json({ error: "There is no exit request to cancel" });
  save(uid, { status: "APPROVED" });
  await ledger.safeRecord(`PARTNER-${uid}`, "CUSTOM", `EXIT-CANCEL-${Date.now()}`, { exit: "CANCELLED" });
  log(req.user.email, "lender", "PARTNER_EXIT_CANCELLED", {});
  res.json(view(uid));
});
router.post("/:uid/refund", requireRole("admin"), async (req, res) => {
  const uid = Number(req.params.uid), p = partner.partnerOf(uid);
  if (!p || !["EXIT_REQUESTED", "EXITED"].includes(p.status)) return res.status(409).json({ error: "This lender has not asked to leave" });
  const o = partner.overview(), amount = Math.floor(o.available);
  if (amount < 1) return res.status(409).json({ error: o.pending > 0 ? "Nothing to return yet. The rest comes back as borrowers repay." : "Everything has been returned" });
  // synchronous check + insert, so a double click cannot refund twice
  const now = new Date().toISOString();
  db.prepare("INSERT INTO payments (user_key, purpose, method, label, amount, status, created_at, paid_at) VALUES (?,?,?,?,?,?,?,?)").run(String(uid), "WITHDRAW", "REFUND", "Refund on exit (sandbox)", amount, "PAID", now, now);
  save(uid, { status: "EXITED", decided_by: req.user.email, decided_at: now, deposit_from: now });
  await ledger.safeRecord(`PARTNER-${uid}`, "CUSTOM", `REFUND-${Date.now()}`, { returned: amount, by: req.user.email });
  log(req.user.email, "admin", "PARTNER_REFUNDED", { uid, amount });
  res.json({ ok: true, returned: amount, still_with_borrowers: o.pending });
});

// ---------- balances and alerts ----------
router.get("/overview", requireRole("lender", "admin", "auditor"), (req, res) => res.json(partner.overview()));
router.get("/borrower/:id", requireRole("lender", "admin", "auditor"), (req, res) => {
  const d = partner.borrowerDetail(req.params.id);
  return d ? res.json(d) : res.status(404).json({ error: "No loans for this borrower" });
});
router.get("/statement", requireRole("lender", "admin", "auditor"), (req, res) => res.json(partner.statement()));
router.get("/my-money", requireRole("borrower"), (req, res) => {
  const loans = db.prepare("SELECT application_id, status, total_repayable, approved_amount, disbursed_amount, repaid_amount FROM loan_applications WHERE member_id=? AND source='platform' AND disbursed_amount>0").all(req.user.sub)
    .map((a) => { const due = Math.round(a.total_repayable || a.disbursed_amount); return { application_id: a.application_id, status: a.status, received: a.disbursed_amount, total_to_repay: due, paid: a.repaid_amount || 0, outstanding: Math.max(0, due - (a.repaid_amount || 0)), interest: Math.max(0, due - (a.approved_amount || a.disbursed_amount)) }; });
  const waiting = db.prepare("SELECT application_id, status, requested_amount FROM loan_applications WHERE member_id=? AND source='platform' AND IFNULL(disbursed_amount,0)=0 AND status!='REJECTED'").all(req.user.sub);
  const history = partner.history(req.user.sub);
  const spent = history.filter((h) => h.type === "QR payment").reduce((t, h) => t + h.out, 0);
  res.json({ loans, waiting, history, summary: partner.borrowers(req.user.sub)[0] || { given: 0, paid: spent, pending: 0, available: 0, advance: spent } });
});
router.get("/alerts", requireRole("admin", "auditor"), (req, res) => res.json({ alerts: fraud.alerts() }));

module.exports = router;
