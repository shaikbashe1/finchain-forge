// Live capture + address check, face enrolment, SMS inbox, QR payments and video KYC
const express = require("express");
const crypto = require("crypto");
const { db, log } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const lockout = require("../middleware/lockout");
const face = require("../middleware/faceCheck");
const documents = require("../services/documents");
const chain = require("../services/blockchain");
const ledger = require("../services/ledger");
const kyc = require("../services/kyc");
const sms = require("../services/sms");
const repayment = require("../services/repay");
const mail = require("../services/mail");

const router = express.Router();
router.use(authenticate);
const getApp = (id) => db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(id);
const inr = (n) => "Rs." + Math.round(n || 0).toLocaleString("en-IN");
const canView = (u, app) => u.role !== "borrower" || app.member_id === u.sub;

// ---------- live capture (selfie + GPS) ----------
router.get("/kyc/status", requireRole("borrower"), (req, res) => res.json(kyc.status(req.user.sub)));

router.post("/kyc/verify-face", requireRole("borrower"), lockout.limit("face-verify", 15), (req, res) => {
  if (!face.enrolled(req.user.sub)) return res.status(409).json({ error: "Capture your face in Live KYC first" });
  if (!kyc.validDescriptor(req.body.descriptor)) return res.status(400).json({ error: "No valid face found in the camera image" });
  if (!face.verify(req.user.sub, req.body.descriptor).match) return res.status(401).json({ error: "Face does not match this account. Payment blocked." });
  res.json({ ok: true });
});
router.post("/kyc/capture", requireRole("borrower"), lockout.limit("kyc-capture", 20), async (req, res) => {
  try {
    const image = String(req.body.image || "");
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(image)) return res.status(400).json({ error: "Live capture must be a JPEG or PNG photo" });
    if (image.length > 1_500_000) return res.status(400).json({ error: "Photo is too large" });
    const lat = Number(req.body.lat), lon = Number(req.body.lon);
    const hasGps = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && req.body.lat !== null && req.body.lat !== "";
    const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(req.user.sub);
    const buf = Buffer.from(image.split(",")[1], "base64");
    const mime = image.startsWith("data:image/png") ? "image/png" : "image/jpeg";
    const doc = await documents.addDocument({ buffer: buf, filename: `live_capture_${m.member_id}_${Date.now()}.${mime === "image/png" ? "png" : "jpg"}`, mime, docType: "LIVE_CAPTURE", memberId: m.member_id, by: m.member_id });
    const ac = hasGps ? kyc.addressCheck(m, lat, lon) : { match: null, distance_km: null, note: "Location permission not given - address not checked" };
    const id = db.prepare("INSERT INTO live_captures (member_id,cid,lat,lon,accuracy_m,registered_city,distance_km,address_match,location_note,captured_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(m.member_id, doc.cid, hasGps ? lat : null, hasGps ? lon : null, Number(req.body.accuracy) || null, m.city, ac.distance_km, ac.match === null ? null : ac.match ? 1 : 0, ac.note, new Date().toISOString()).lastInsertRowid;
    if (ac.match === true) db.prepare("UPDATE members SET address_verified=1 WHERE member_id=?").run(m.member_id);
    if (ac.match === false) db.prepare("UPDATE members SET address_verified=0 WHERE member_id=?").run(m.member_id);
    let faceMsg = null;
    if (req.body.descriptor !== undefined && req.body.descriptor !== null) {
      if (!kyc.validDescriptor(req.body.descriptor)) return res.status(400).json({ error: "Face data is invalid" });
      db.prepare("INSERT INTO face_templates (member_id,descriptor_json,enrolled_at,capture_id) VALUES (?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET descriptor_json=excluded.descriptor_json,enrolled_at=excluded.enrolled_at,capture_id=excluded.capture_id")
        .run(m.member_id, JSON.stringify(req.body.descriptor), new Date().toISOString(), id);
      faceMsg = "Face enrolled (only a 128-number template is kept, not a second photo)";
    }
    log(m.member_id, "borrower", "LIVE_CAPTURE", { cid: doc.cid, address_match: ac.match, distance_km: ac.distance_km, face_enrolled: !!faceMsg });
    res.status(201).json({ ok: true, cid: doc.cid, address: ac, face: faceMsg, status: kyc.status(m.member_id) });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not save the live capture" }); }
});

// borrower removes their face template (right to delete biometric data)
router.delete("/kyc/face", requireRole("borrower"), (req, res) => {
  db.prepare("DELETE FROM face_templates WHERE member_id=?").run(req.user.sub);
  log(req.user.sub, "borrower", "FACE_DELETED", {});
  res.json({ ok: true });
});

// ---------- SMS inbox ----------
router.get("/sms", (req, res) => {
  const rows = req.user.role === "borrower"
    ? db.prepare("SELECT * FROM sms_outbox WHERE member_id=? ORDER BY id DESC LIMIT 50").all(req.user.sub)
    : req.user.role === "lender" || req.user.role === "admin"
      ? db.prepare("SELECT * FROM sms_outbox ORDER BY id DESC LIMIT 100").all()
      : null;
  if (!rows) return res.status(403).json({ error: "Not allowed" });
  res.json({ messages: rows, quota: sms.quota() });
});

// Lender presses "Send SMS" on an approved / paid-out loan: the borrower's mobile gets the credit message (max SMS_FREE_QUOTA per demo)
router.post("/sms/credit", requireRole("lender"), lockout.limit("sms-credit", 30), async (req, res) => {
  const app = getApp(String(req.body.application_id || ""));
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (!["APPROVED", "APPROVED_WITH_CONDITIONS", "DISBURSED"].includes(app.status)) return res.status(409).json({ error: `Nothing to notify: this application is ${app.status}. Approve it first.` });
  const m = db.prepare("SELECT phone, full_name FROM members WHERE member_id=?").get(app.member_id);
  if (!m?.phone) return res.status(409).json({ error: "The borrower has no mobile number on file" });
  const paidOut = app.status === "DISBURSED";
  const amount = paidOut ? (app.disbursed_amount || app.approved_amount || app.requested_amount) : (app.approved_amount || app.requested_amount);
  // only a paid-out loan is "credited"; an approved loan gets an approval notice (not counted against the credit-SMS quota)
  const r = paidOut ? await sms.notifyCredit(app.member_id, amount, app.application_id)
    : await sms.send({ to: m.phone, memberId: app.member_id, kind: "INFO", body: `FinChain: your loan ${app.application_id} of ${inr(amount)} is approved. It will be credited to your wallet once the lender disburses it.` });
  log(req.user.email, "lender", "SMS_CREDIT_NOTICE", { appId: app.application_id, status: r.status });
  res.json({ ok: r.status !== "LIMIT_REACHED" && r.status !== "FAILED", result: r.status, kind: paidOut ? "CREDITED" : "APPROVED", amount, to: m.phone.replace(/\d(?=\d{2})/g, (d, i) => (i > 3 ? "*" : d)), provider: r.provider, quota: sms.quota(),
    ...(r.status === "LIMIT_REACHED" ? { error: `SMS limit reached (${sms.QUOTA}). No more credit messages can be sent.` } : {}) });
});

// ---------- QR payments ----------
const PAY_TTL_MS = 15 * 60_000;
router.post("/pay/create", requireRole("lender", "borrower"), lockout.limit("pay-create", 30), (req, res) => {
  const app = getApp(String(req.body.application_id || ""));
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (!canView(req.user, app)) return res.status(403).json({ error: "Not your application" });
  if (!["DISBURSED"].includes(app.status)) return res.status(409).json({ error: `Only an active (disbursed) loan can be paid. This one is ${app.status}.` });
  const amount = Math.round(Number(req.body.amount) || repayment.defaultEmi(app));
  if (!(amount > 0)) return res.status(400).json({ error: "Invalid amount" });
  const token = crypto.randomBytes(16).toString("hex");
  const now = Date.now();
  db.prepare("INSERT INTO pay_requests (token,application_id,amount,created_by,created_at,expires_at) VALUES (?,?,?,?,?,?)")
    .run(token, app.application_id, amount, req.user.email || req.user.sub, new Date(now).toISOString(), new Date(now + PAY_TTL_MS).toISOString());
  res.status(201).json({ token, payload: `finchain://pay/${token}`, application_id: app.application_id, amount, expires_at: new Date(now + PAY_TTL_MS).toISOString() });
});

const payRow = (token) => db.prepare("SELECT * FROM pay_requests WHERE token=?").get(String(token || "").replace(/^finchain:\/\/pay\//, "").trim());

// ---------- ONE standard platform QR: any borrower scans it, enters an amount; the lender AND the admin are notified (email + "credited" SMS), the borrower gets a debit email (synthetic money) ----------
const maskEmail = (e) => (e ? e.replace(/^(.{2}).*(@.*)$/, "$1***$2") : null);
const maskPhone = (p) => (p ? p.replace(/\d(?=\d{2})/g, (d, i) => (i > 3 ? "*" : d)) : null);
const PLATFORM = "platform";
const receivers = () => db.prepare("SELECT id, role, name AS full_name, email, notify_email, phone FROM users WHERE role IN ('lender','admin') ORDER BY role").all();
router.get("/pay/me", requireRole("lender", "admin", "auditor"), (req, res) => res.json({ payload: `finchain://payto/${PLATFORM}`, name: "FinChain Forge", role: "platform" }));
router.get("/pay/payee/:id", requireRole("borrower"), (req, res) => {
  if (req.params.id !== PLATFORM) return res.status(404).json({ error: "This payment code is not a FinChain payment code" });
  res.json({ id: PLATFORM, name: "FinChain Forge loan payments", role: "platform", notifies: receivers().map((u) => ({ role: u.role, name: u.full_name, email: maskEmail(u.notify_email || u.email), phone: maskPhone(u.phone) })) });
});
router.post("/pay/payee/:id/send", requireRole("borrower"), lockout.limit("pay-send", 30), face.requireFace, async (req, res) => {
  if (req.params.id !== PLATFORM) return res.status(404).json({ error: "This payment code is not a FinChain payment code" });
  const amount = Math.round(Number(req.body.amount) * 100) / 100;
  if (!(amount >= 1 && amount <= 1000000)) return res.status(400).json({ error: "Enter an amount between 1 and 10,00,000" });
  const m = db.prepare("SELECT member_id, full_name, email, google_email FROM members WHERE member_id=?").get(req.user.sub);
  const at = new Date().toISOString(), when = at.slice(0, 19).replace("T", " ");
  const notified = [];
  for (const u of receivers()) { // lender and admin each get an email and a "credited" SMS
    const e = await mail.send({ to: u.notify_email || u.email, userId: u.id, kind: "EMAIL_PAYMENT", subject: `${inr(amount)} received on FinChain Forge`,
      text: `Hello ${u.full_name},\n\n${inr(amount)} was received from borrower ${m.full_name} (${m.member_id}) through the FinChain payment QR on ${when} UTC.\n\nThis is synthetic demo money, not a real transaction.\n` });
    const t = u.phone ? await sms.send({ to: u.phone, userId: u.id, kind: "CREDIT", body: `FinChain: ${inr(amount)} credited - payment from ${m.full_name} (${m.member_id}).` }) : { status: "NO_PHONE" };
    notified.push({ role: u.role, name: u.full_name, email: maskEmail(u.notify_email || u.email), phone: maskPhone(u.phone), email_status: e.status, sms_status: t.status });
  }
  const p = await mail.send({ to: m.google_email || m.email, memberId: m.member_id, kind: "EMAIL_PAYMENT", subject: `${inr(amount)} debited on FinChain Forge`,
    text: `Hello ${m.full_name},\n\n${inr(amount)} was debited from you and paid through the FinChain payment QR on ${when} UTC.\nAvailable balance in your account: ${inr(Math.max(0, (require("../services/partner").borrowers(m.member_id)[0]?.available || 0) - amount))}\n\nThis is synthetic demo money, not a real transaction.\n` });
  db.prepare("INSERT INTO wallet_transfers (from_member,to_user,amount,note,email_status,sms_status,created_at) VALUES (?,?,?,?,?,?,?)").run(m.member_id, 0, amount, "Platform QR", notified.map((n) => n.email_status).join(","), notified.map((n) => n.sms_status).join(","), at);
  log(req.user.email, "borrower", "QR_TRANSFER", { amount });
  res.status(201).json({ ok: true, amount, from: m.full_name, notified, payer_email: p.status, quota: sms.quota(), at });
});

router.get("/pay/:token", (req, res) => {
  const p = payRow(req.params.token);
  if (!p) return res.status(404).json({ error: "Unknown payment code" });
  const app = getApp(p.application_id);
  if (!canView(req.user, app)) return res.status(403).json({ error: "This payment code is for another borrower's loan" });
  const expired = new Date(p.expires_at) < new Date();
  res.json({ token: p.token, application_id: p.application_id, amount: p.amount, status: p.status === "PENDING" && expired ? "EXPIRED" : p.status, expires_at: p.expires_at,
    loan_purpose: app.loan_purpose, remaining_hint: Math.max(0, (app.approved_amount || app.requested_amount) - (app.repaid_amount || 0)) });
});

router.post("/pay/:token/confirm", requireRole("borrower"), lockout.limit("pay-confirm", 30), face.requireFace, async (req, res) => {
  const p = payRow(req.params.token);
  if (!p) return res.status(404).json({ error: "Unknown payment code" });
  const app = getApp(p.application_id);
  if (app.member_id !== req.user.sub) return res.status(403).json({ error: "This payment code is for another borrower's loan" });
  if (p.status !== "PENDING") return res.status(409).json({ error: `This payment code was already ${p.status.toLowerCase()}` });
  if (new Date(p.expires_at) < new Date()) { db.prepare("UPDATE pay_requests SET status='EXPIRED' WHERE id=?").run(p.id); return res.status(409).json({ error: "This payment code has expired" }); }
  // claim the code first so a double-tap cannot pay twice
  const claim = db.prepare("UPDATE pay_requests SET status='PROCESSING' WHERE id=? AND status='PENDING'").run(p.id);
  if (!claim.changes) return res.status(409).json({ error: "This payment code is already being used" });
  try {
    const { rid, loan, tx, ev } = await repayment.applyRepayment(app, Math.round(p.amount), req.user);
    db.prepare("UPDATE pay_requests SET status='PAID', paid_at=?, paid_by=?, repayment_id=? WHERE id=?").run(new Date().toISOString(), req.user.sub, rid, p.id);
    const lender = db.prepare("SELECT id, phone FROM users WHERE role='lender' AND phone IS NOT NULL ORDER BY id LIMIT 1").get();
    const m = db.prepare("SELECT phone, full_name FROM members WHERE member_id=?").get(app.member_id);
    const after = loan.remaining;
    const lenderSms = lender ? await sms.send({ to: lender.phone, userId: lender.id, kind: "CREDIT",
      body: `FinChain: ${inr(p.amount)} credited for loan ${app.application_id} from ${m.full_name} (${app.member_id}). Balance left ${inr(after)}. Txn ${tx.txHash.slice(0, 10)}...` }) : null;
    const borrowerSms = await sms.send({ to: m.phone, memberId: app.member_id, kind: "INFO", body: `FinChain: payment of ${inr(p.amount)} received for loan ${app.application_id}. Remaining ${inr(after)}. Thank you!` });
    res.json({ ok: true, repayment: { id: rid, amount: p.amount, remaining: after }, tx, event: ev, sms: { lender: lenderSms, borrower: borrowerSms, quota: sms.quota() } });
  } catch (e) {
    db.prepare("UPDATE pay_requests SET status='PENDING' WHERE id=? AND status='PROCESSING'").run(p.id); // nothing was recorded; allow a retry
    const reason = chain.revertReason(e);
    res.status(e.status || 409).json({ error: `Smart contract reverted: ${reason}`, reason, reverted: true });
  }
});

// ---------- video KYC call (Jitsi) ----------
const callOf = (appId) => db.prepare("SELECT * FROM video_calls WHERE application_id=? ORDER BY id DESC LIMIT 1").get(appId);
const callView = (c) => !c ? null : ({ id: c.id, application_id: c.application_id, room: c.room, status: c.status, started_by: c.started_by, started_at: c.started_at,
  borrower_joined_at: c.borrower_joined_at, scheduled_at: c.scheduled_at, scheduled_by: c.scheduled_by, completed_by: c.completed_by, completed_at: c.completed_at, note: c.note, url: `https://meet.jit.si/${c.room}` });

router.get("/video/:appId", (req, res) => {
  const app = getApp(req.params.appId);
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (!canView(req.user, app)) return res.status(403).json({ error: "Not your application" });
  if (req.user.role === "auditor") return res.status(403).json({ error: "Not allowed" });
  res.json({ call: callView(callOf(app.application_id)) });
});

router.post("/video/:appId/start", requireRole("admin", "lender"), (req, res) => {
  const app = getApp(req.params.appId);
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (app.status !== "PENDING") return res.status(409).json({ error: `Application already ${app.status}` });
  const cur = callOf(app.application_id);
  if (cur && cur.status === "SCHEDULED") { db.prepare("UPDATE video_calls SET status='STARTED', started_by=?, started_at=? WHERE id=?").run(req.user.email, new Date().toISOString(), cur.id); log(req.user.email, req.user.role, "VIDEO_KYC_STARTED", { appId: app.application_id, scheduled: true }); return res.json({ call: callView(callOf(app.application_id)) }); }
  if (cur && cur.status !== "COMPLETED") return res.json({ call: callView(cur) });
  const room = `FinChainForge-${app.application_id}-${crypto.randomBytes(5).toString("hex")}`; // unguessable room name
  const id = db.prepare("INSERT INTO video_calls (application_id,room,status,started_by,started_at) VALUES (?,?,'STARTED',?,?)").run(app.application_id, room, req.user.email, new Date().toISOString()).lastInsertRowid;
  log(req.user.email, req.user.role, "VIDEO_KYC_STARTED", { appId: app.application_id });
  res.status(201).json({ call: callView(db.prepare("SELECT * FROM video_calls WHERE id=?").get(id)) });
});

const JOIN_EARLY_MS = 10 * 60 * 1000, JOIN_LATE_MS = 3 * 3600 * 1000;
const istTime = (iso) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" }) + " IST";
const SITE = () => (process.env.SITE_URL || "https://finchain-forge-beta.vercel.app").replace(/\/$/, "");

// Admin / lender schedules the video KYC; the borrower is emailed the slot and both sign in at that time
router.post("/video/:appId/schedule", requireRole("admin", "lender"), lockout.limit("video-schedule", 30), async (req, res) => {
  const app = getApp(req.params.appId);
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (app.status !== "PENDING") return res.status(409).json({ error: `Application already ${app.status}` });
  const at = new Date(String(req.body.at || ""));
  if (isNaN(at)) return res.status(400).json({ error: "Choose a date and time" });
  if (at.getTime() < Date.now() - 60_000) return res.status(400).json({ error: "Choose a time in the future" });
  if (at.getTime() > Date.now() + 30 * 86400_000) return res.status(400).json({ error: "Choose a time within the next 30 days" });
  const iso = at.toISOString(), cur = callOf(app.application_id);
  if (cur && cur.status === "COMPLETED") return res.status(409).json({ error: "Video KYC is already completed" });
  if (cur) db.prepare("UPDATE video_calls SET status='SCHEDULED', scheduled_at=?, scheduled_by=?, borrower_joined_at=NULL WHERE id=?").run(iso, req.user.email, cur.id);
  else db.prepare("INSERT INTO video_calls (application_id,room,status,scheduled_at,scheduled_by) VALUES (?,?,'SCHEDULED',?,?)").run(app.application_id, `FinChainForge-${app.application_id}-${crypto.randomBytes(5).toString("hex")}`, iso, req.user.email);
  const m = db.prepare("SELECT member_id, full_name, email, google_email FROM members WHERE member_id=?").get(app.member_id);
  const staff = db.prepare("SELECT id, notify_email, email FROM users WHERE email=?").get(req.user.email);
  const when = istTime(iso);
  const mailBody = (name) => `Hello ${name},\n\nA video KYC call for your loan application ${app.application_id} is scheduled for:\n\n  ${when}\n\nWhat to do:\n  1. At that time, sign in at ${SITE()}/login (Sign in tab).\n  2. Open your application ${app.application_id} and press "Join video call". The button works from 10 minutes before the slot.\n  3. Keep your Aadhaar / PAN handy and allow camera and microphone access.\n\nThe loan officer joins at the same time and completes the verification with you.\n\nThis is a hackathon demo with synthetic data.\n`;
  const e1 = await mail.send({ to: m.google_email || m.email, memberId: m.member_id, kind: "EMAIL_VIDEO", subject: `Your video KYC is scheduled: ${when}`, text: mailBody(m.full_name) });
  const e2 = staff ? await mail.send({ to: staff.notify_email || staff.email, userId: staff.id, kind: "EMAIL_VIDEO", subject: `Video KYC scheduled for ${app.application_id}: ${when}`, text: `You scheduled a video KYC with ${m.full_name} (${m.member_id}) for ${when}.\nSign in at ${SITE()}/login at that time and open ${app.application_id}, Video KYC panel.\n` }) : { status: "NONE" };
  log(req.user.email, req.user.role, "VIDEO_KYC_SCHEDULED", { appId: app.application_id, at: iso });
  res.status(201).json({ call: callView(callOf(app.application_id)), borrower_email: e1.status, officer_email: e2.status, when });
});

router.post("/video/:appId/join", requireRole("borrower"), (req, res) => {
  const app = getApp(req.params.appId);
  if (!app || app.member_id !== req.user.sub) return res.status(403).json({ error: "Not your application" });
  const c = callOf(app.application_id);
  if (!c || c.status === "COMPLETED") return res.status(409).json({ error: "No video call is waiting. The officer will start one." });
  if (c.status === "SCHEDULED") {
    const at = new Date(c.scheduled_at).getTime(), now = Date.now();
    if (now < at - JOIN_EARLY_MS) return res.status(409).json({ error: `Your video KYC is scheduled for ${istTime(c.scheduled_at)}. You can join from ${Math.round(JOIN_EARLY_MS / 60000)} minutes before that.`, scheduled_at: c.scheduled_at });
    if (now > at + JOIN_LATE_MS) return res.status(409).json({ error: "Your scheduled video KYC slot has passed. Please ask the officer to schedule a new time." });
    db.prepare("UPDATE video_calls SET status='STARTED', started_by=COALESCE(started_by, scheduled_by), started_at=? WHERE id=?").run(new Date().toISOString(), c.id); // the slot has begun: staff panel switches to the live call
  }
  if (!c.borrower_joined_at) db.prepare("UPDATE video_calls SET borrower_joined_at=? WHERE id=?").run(new Date().toISOString(), c.id);
  log(req.user.sub, "borrower", "VIDEO_KYC_JOINED", { appId: app.application_id });
  res.json({ call: callView(callOf(app.application_id)) });
});

router.post("/video/:appId/complete", requireRole("admin", "lender"), (req, res) => {
  const app = getApp(req.params.appId);
  if (!app) return res.status(404).json({ error: "Application not found" });
  const c = callOf(app.application_id);
  if (!c) return res.status(409).json({ error: "Start the video call first" });
  if (c.status === "COMPLETED") return res.json({ call: callView(c) });
  if (!c.borrower_joined_at) return res.status(409).json({ error: "The borrower has not joined the call yet" });
  const note = String(req.body.note || "").trim().slice(0, 500);
  if (!note) return res.status(400).json({ error: "Write a short note on what you verified in the call" });
  db.prepare("UPDATE video_calls SET status='COMPLETED', completed_by=?, completed_at=?, note=? WHERE id=?").run(req.user.email, new Date().toISOString(), note, c.id);
  log(req.user.email, req.user.role, "VIDEO_KYC_COMPLETED", { appId: app.application_id });
  res.json({ call: callView(callOf(app.application_id)) });
});

module.exports = router;
