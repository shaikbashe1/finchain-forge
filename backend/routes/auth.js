// Borrower login (Aadhaar+PAN), new borrower registration, staff login, credential verification
const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { db, log } = require("../database");
const { sign, authenticate, requireRole, revoke, setAuthCookie, clearAuthCookie } = require("../middleware/auth");
const lockout = require("../middleware/lockout");
const firebaseAuth = require("../services/firebaseAuth");
const sms = require("../services/sms");
const mail = require("../services/mail");
const kyc = require("../services/kyc");
const identity = require("../services/identity");
const ledger = require("../services/ledger");
const documents = require("../services/documents");
const chain = require("../services/blockchain");
const integrity = require("../services/integrity");
const { Wallet } = require("ethers");

const router = express.Router();
const SESSION_MS = 8 * 3600 * 1000;
const clientKey = (req, id) => `${String(id || "").trim().toLowerCase()}|${req.ip}`; // lock per account AND client, so a stranger cannot lock you out
const AADHAAR_RE = /^XXXX-XXXX-\d{4}$/;
const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
const CITY_STATE = {
  Hyderabad: "Telangana", Mumbai: "Maharashtra", Bengaluru: "Karnataka", Chennai: "Tamil Nadu", Delhi: "Delhi", Pune: "Maharashtra",
  Kolkata: "West Bengal", Ahmedabad: "Gujarat", Jaipur: "Rajasthan", Visakhapatnam: "Andhra Pradesh", Vijayawada: "Andhra Pradesh",
  Tirupati: "Andhra Pradesh", Guntur: "Andhra Pradesh", Kakinada: "Andhra Pradesh", Rajahmundry: "Andhra Pradesh",
};
const EMP_TYPES = ["Salaried", "Self-Employed", "Freelancer", "Business Owner", "Student"];
const rnd = (a, b) => crypto.randomInt(a, b + 1);
const letters = (n) => Array.from({ length: n }, () => String.fromCharCode(65 + rnd(0, 25))).join("");

const ageOf = (dob) => {
  const d = new Date(dob), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--;
  return a;
};
const scoreCategory = (s) => (s >= 750 ? "Excellent" : s >= 700 ? "Good" : s >= 650 ? "Fair" : s >= 500 ? "Poor" : "Very Poor");
const toUser = (m, role = "borrower") => ({ member_id: m.member_id, name: m.full_name, role });

function runChecks(m, aadhaar, pan) {
  const dupes = db.prepare("SELECT member_id FROM members WHERE masked_aadhaar=?").all(aadhaar);
  const dupPan = db.prepare("SELECT member_id FROM members WHERE masked_pan=?").all(pan);
  return {
    aadhaar_format_valid: AADHAAR_RE.test(aadhaar),
    pan_format_valid: PAN_RE.test(pan),
    aadhaar_exists: dupes.length > 0,
    pan_exists: dupPan.length > 0,
    aadhaar_pan_same_member: !!m && m.masked_aadhaar === aadhaar && m.masked_pan === pan,
    duplicate_aadhaar: dupes.length > 1,
    duplicate_aadhaar_members: dupes.length > 1 ? dupes.map((d) => d.member_id) : [],
    age_18_plus: m ? ageOf(m.date_of_birth) >= 18 : false,
  };
}

function finishLogin(res, m, checks, extra = {}) {
  const passed = { ...checks }; delete passed.duplicate_aadhaar_members;
  const vc = identity.issueCredential({ subjectId: m.member_id, name: m.full_name, role: "borrower", checks: passed });
  const token = sign({ sub: m.member_id, role: "borrower", name: m.full_name });
  log(m.member_id, "borrower", "LOGIN", { method: "aadhaar+pan" });
  setAuthCookie(res, token);
  res.json({ token, expires_at: Date.now() + SESSION_MS, user: toUser(m), credential: vc, checks, ...extra });
}

router.get("/demo-accounts", (req, res) => {
  const ids = ["MBR-0001", "MBR-0002", "MBR-0003"];
  res.json({
    borrowers: db.prepare(`SELECT member_id, full_name, masked_aadhaar, masked_pan FROM members WHERE member_id IN (${ids.map(() => "?").join(",")})`).all(...ids),
    note: "Synthetic hackathon demo borrowers",
  });
});

router.get("/cities", (req, res) => res.json(CITY_STATE));

// Step 1 of borrower login: verify Aadhaar + PAN, then "send" a one-time code. SMS is simulated, so the code is returned for the demo.
const otps = new Map(); // challenge_id -> { member_id, otp, expires, tries }
const OTP_TTL_MS = 5 * 60_000, OTP_MAX_TRIES = 3;

function identify(req) {
  const aadhaar = String(req.body.aadhaar || "").trim().toUpperCase().replace(/^xxxx/i, "XXXX");
  const pan = String(req.body.pan || "").trim().toUpperCase();
  const m = db.prepare("SELECT * FROM members WHERE masked_aadhaar=? AND masked_pan=?").get(aadhaar, pan);
  const byAadhaar = db.prepare("SELECT * FROM members WHERE masked_aadhaar=?").get(aadhaar);
  const checks = runChecks(m || byAadhaar, aadhaar, pan);
  const err = (status, body) => ({ aadhaar, error: { status, body: { ...body, checks } } });
  if (!checks.aadhaar_format_valid || !checks.pan_format_valid)
    return err(400, { error: "Invalid format. Aadhaar: XXXX-XXXX-1234, PAN: ABCDE1234F" });
  if (!m) { // one generic message: do not reveal whether the Aadhaar or the PAN exists
    const generic = { aadhaar_format_valid: checks.aadhaar_format_valid, pan_format_valid: checks.pan_format_valid };
    return { aadhaar, error: { status: 401, body: { error: "We could not verify this Aadhaar and PAN combination", checks: generic } } };
  }
  if (checks.duplicate_aadhaar) {
    log(m.member_id, "borrower", "FRAUD_ALERT", { reason: "Duplicate Aadhaar", members: checks.duplicate_aadhaar_members });
    return err(403, { error: `FRAUD ALERT: Aadhaar ${aadhaar} is registered to multiple members (${checks.duplicate_aadhaar_members.join(", ")}). Login blocked.`, fraud: true });
  }
  if (!checks.age_18_plus) return err(403, { error: "Applicant must be 18 or older" });
  return { aadhaar, m, checks };
}

// ---------- second factor (OTP) shared by Aadhaar+PAN sign-in and Google sign-in ----------
const maskPhone = (p) => String(p || "").replace(/\d(?=\d{2})/g, (d, i) => (i > 3 ? "*" : d));
const last10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);

const maskMail = (e) => String(e).replace(/^(.{2}).*(@.+)$/, "$1***$2");
/** Emails the one-time code (Gmail/SMTP). SMS is reserved for "amount credited" alerts only. */
async function startSecondFactor(m, checks) {
  for (const [k, v] of otps) if (v.member_id === m.member_id) otps.delete(k); // only the newest code is valid
  const challenge_id = crypto.randomUUID();
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  otps.set(challenge_id, { member_id: m.member_id, otp, expires: Date.now() + OTP_TTL_MS, tries: 0 });
  for (const [k, v] of otps) if (v.expires < Date.now()) otps.delete(k); // purge expired
  const to = m.google_email || m.email;
  const r = await mail.send({ to, memberId: m.member_id, subject: "Your FinChain Forge sign-in code", text: `Your sign-in code is ${otp}. It is valid for 5 minutes. Never share it.` });
  log(m.member_id, "borrower", "OTP_SENT", { channel: "email", delivery: r.status });
  return { method: "email", challenge_id, expires_in: OTP_TTL_MS / 1000, sent_to: maskMail(to), checks, delivery: r.status,
    ...(r.status === "SIMULATED" ? { demo_otp: otp, note: "HACKATHON DEMO: SMTP is not configured, so no email is sent. The code is shown here and in the inbox." } : {}) };
}

/** Checks the emailed code. Returns { ok } or { ok:false, status, body }. */
async function verifySecondFactor(body, m, key) {
  const ch = otps.get(String(body.challenge_id || ""));
  if (!ch || !body.otp) return { ok: false, status: 401, body: { error: "One-time code required - request one first", otp_required: true } };
  if (ch.member_id !== m.member_id || ch.expires < Date.now()) { otps.delete(body.challenge_id); return { ok: false, status: 401, body: { error: "One-time code expired - request a new one", otp_required: true } }; }
  const given = Buffer.from(String(body.otp).trim()), want = Buffer.from(ch.otp);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    ch.tries += 1; const locked = lockout.fail(key);
    if (ch.tries >= OTP_MAX_TRIES) otps.delete(body.challenge_id);
    log(m.member_id, "borrower", "OTP_FAILED", { tries: ch.tries });
    return { ok: false, status: 401, body: { error: ch.tries >= OTP_MAX_TRIES ? "Wrong code too many times - request a new one" : "Wrong one-time code", otp_required: true, locked: !!locked } };
  }
  otps.delete(body.challenge_id); lockout.succeed(key);
  return { ok: true, mfa: "email-otp" };
}

// ---------- optional face step after the OTP (only for members who enrolled a face) ----------
const faceChallenges = new Map(); // id -> { member_id, checks, tries, expires, extra }
const FACE_MODE = () => process.env.FACE_LOGIN || "optional"; // off | optional (can skip) | required

function afterSecondFactor(res, m, checks, extra = {}) {
  if (FACE_MODE() !== "off" && db.prepare("SELECT 1 FROM face_templates WHERE member_id=?").get(m.member_id)) {
    const id = crypto.randomUUID();
    faceChallenges.set(id, { member_id: m.member_id, checks, tries: 0, expires: Date.now() + 5 * 60_000, extra });
    return res.json({ face_required: true, face_optional: FACE_MODE() !== "required", face_challenge_id: id, name: m.full_name.split(" ")[0] });
  }
  finishLogin(res, m, checks, extra);
}

router.post("/face-login", lockout.limit("face-login", 20), (req, res) => {
  const ch = faceChallenges.get(String(req.body.face_challenge_id || ""));
  if (!ch || ch.expires < Date.now()) return res.status(401).json({ error: "Face check expired - sign in again" });
  if (!kyc.validDescriptor(req.body.descriptor)) return res.status(400).json({ error: "No valid face found in the camera image" });
  const cmp = kyc.faceCompare(ch.member_id, req.body.descriptor);
  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(ch.member_id);
  if (!cmp.match) {
    ch.tries += 1; log(ch.member_id, "borrower", "FACE_FAILED", { tries: ch.tries, distance: cmp.distance });
    if (ch.tries >= 3) faceChallenges.delete(req.body.face_challenge_id);
    return res.status(401).json({ error: ch.tries >= 3 ? "Face did not match 3 times - sign in again" : "Face did not match. Try again in good light.", face_required: true });
  }
  faceChallenges.delete(req.body.face_challenge_id);
  log(ch.member_id, "borrower", "FACE_OK", { distance: cmp.distance });
  finishLogin(res, m, ch.checks, { ...ch.extra, face: "matched", face_distance: cmp.distance });
});
router.post("/face-skip", lockout.limit("face-login", 20), (req, res) => {
  const ch = faceChallenges.get(String(req.body.face_challenge_id || ""));
  if (!ch || ch.expires < Date.now()) return res.status(401).json({ error: "Face check expired - sign in again" });
  if (FACE_MODE() === "required") return res.status(403).json({ error: "Face check is required for this account" });
  faceChallenges.delete(req.body.face_challenge_id);
  log(ch.member_id, "borrower", "FACE_SKIPPED", {});
  finishLogin(res, db.prepare("SELECT * FROM members WHERE member_id=?").get(ch.member_id), ch.checks, { ...ch.extra, face: "skipped" });
});

// ---------- sign in with Aadhaar + PAN ----------
router.post("/borrower-otp/request", lockout.limit("otp-request", 10), async (req, res) => {
  const key = clientKey(req, String(req.body.aadhaar || "").trim().toUpperCase());
  if (lockout.blockIfLocked(res, key)) return;
  const r = identify(req);
  if (r.error) { lockout.fail(key); return res.status(r.error.status).json(r.error.body); }
  res.json(await startSecondFactor(r.m, r.checks));
});

router.post("/borrower-login", lockout.limit("borrower-login", 30), async (req, res) => {
  const key = clientKey(req, String(req.body.aadhaar || "").trim().toUpperCase());
  if (lockout.blockIfLocked(res, key)) return;
  const r = identify(req);
  if (r.error) { lockout.fail(key); return res.status(r.error.status).json(r.error.body); }
  const f = await verifySecondFactor(req.body, r.m, key);
  if (!f.ok) return res.status(f.status).json(f.body);
  afterSecondFactor(res, r.m, r.checks, { mfa: f.mfa });
});

// ---------- Google sign-in ----------
// With Firebase configured the browser sends a Google ID token. Without it a clearly-labelled demo chooser is used,
// limited to the demo borrowers (and accounts that were linked to a Google email at sign-up).
const googleDemoOn = () => !firebaseAuth.enabled();
const DEMO_IDS = ["MBR-0001", "MBR-0002", "MBR-0003"];
async function googleIdentity(body) {
  if (body.id_token) { const c = await firebaseAuth.verifyIdToken(body.id_token); if (!c.email) throw new Error("Google account has no verified email"); return { email: c.email.toLowerCase(), name: c.name }; }
  if (body.demo_email && googleDemoOn()) return { email: String(body.demo_email).trim().toLowerCase(), name: String(body.demo_name || "").trim() || null, demo: true };
  throw new Error("Google sign-in is not available");
}

router.get("/config", (req, res) => {
  const demos = db.prepare(`SELECT member_id, full_name, email FROM members WHERE member_id IN (${DEMO_IDS.map(() => "?").join(",")})`).all(...DEMO_IDS);
  res.json({ firebase: firebaseAuth.enabled(), google_demo: googleDemoOn(), face_login: FACE_MODE(), sms_quota: sms.quota(),
    demo_google_accounts: googleDemoOn() ? demos.map((d) => ({ email: d.email, name: d.full_name })) : [] });
});

router.post("/google", lockout.limit("google", 20), async (req, res) => {
  let id; try { id = await googleIdentity(req.body || {}); } catch (e) { return res.status(401).json({ error: e.message }); }
  const m = db.prepare("SELECT * FROM members WHERE google_email=? OR LOWER(email)=?").get(id.email, id.email);
  const allowed = m && (!id.demo || m.google_email === id.email || DEMO_IDS.includes(m.member_id));
  if (!allowed) return res.json({ found: false, profile: { email: id.email, name: id.name } }); // not registered yet -> sign up prefilled
  const checks = runChecks(m, m.masked_aadhaar, m.masked_pan);
  if (checks.duplicate_aadhaar) return res.status(403).json({ error: "FRAUD ALERT: duplicate Aadhaar - login blocked", fraud: true });
  if (m.verification_status !== "VERIFIED") return res.status(403).json({ error: "Identity verification is not complete for this account" });
  log(m.member_id, "borrower", "GOOGLE_SIGNIN", { demo: !!id.demo });
  res.json({ found: true, name: m.full_name.split(" ")[0], ...(await startSecondFactor(m, checks)) });
});

router.post("/google/verify", lockout.limit("google", 20), async (req, res) => {
  let id; try { id = await googleIdentity(req.body || {}); } catch (e) { return res.status(401).json({ error: e.message }); }
  const m = db.prepare("SELECT * FROM members WHERE google_email=? OR LOWER(email)=?").get(id.email, id.email);
  if (!m) return res.status(401).json({ error: "Google account is not registered" });
  const key = clientKey(req, "google:" + id.email);
  if (lockout.blockIfLocked(res, key)) return;
  const f = await verifySecondFactor(req.body, m, key);
  if (!f.ok) return res.status(f.status).json(f.body);
  afterSecondFactor(res, m, runChecks(m, m.masked_aadhaar, m.masked_pan), { mfa: f.mfa, via: "google" });
});

// ---------- sign up (profile -> OTP on your mobile -> account) ----------
/** Returns an error string, or null when the profile is valid. */
function validateProfile(b) {
  const name = String(b.full_name || "").trim().replace(/\s+/g, " ");
  if (name.length < 3 || !/^[A-Za-z .'-]+$/.test(name)) return "Enter a valid full name (letters only)";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date_of_birth || "") || isNaN(new Date(b.date_of_birth))) return "Enter a valid date of birth";
  if (ageOf(b.date_of_birth) < 18) return "Applicant must be 18 or older (age check failed)";
  if (ageOf(b.date_of_birth) > 100) return "Enter a valid date of birth";
  if (!["Male", "Female"].includes(b.gender)) return "Select a gender";
  if (!CITY_STATE[b.city]) return "Select a city";
  if (!EMP_TYPES.includes(b.employment_type)) return "Select an employment type";
  const years = Number(b.employment_years), income = Number(b.annual_income), exp = Number(b.monthly_expenses);
  if (!(years >= 0 && years <= 50)) return "Employment years must be 0-50";
  if (!(income >= 0 && income <= 100000000)) return "Enter a valid annual income";
  if (!(exp >= 0)) return "Enter valid monthly expenses";
  return null;
}

/** Creates the member (+CIBIL, identity checks, on-chain registration). Returns { status, body, token? }. */
async function createMember(b, extra = {}) {
  const name = String(b.full_name || "").trim().replace(/\s+/g, " ");
  const years = Number(b.employment_years), income = Number(b.annual_income), exp = Number(b.monthly_expenses);
  const next = db.prepare("SELECT MAX(CAST(SUBSTR(member_id,5) AS INTEGER)) n FROM members").get().n + 1;
  const member_id = `MBR-${String(next).padStart(4, "0")}`;
  let aadhaar, pan;
  do { aadhaar = `XXXX-XXXX-${rnd(1000, 9999)}`; } while (db.prepare("SELECT 1 FROM members WHERE masked_aadhaar=?").get(aadhaar));
  do { pan = `${letters(5)}${rnd(1000, 9999)}${letters(1)}`; } while (db.prepare("SELECT 1 FROM members WHERE masked_pan=?").get(pan));
  const [first, ...rest] = name.split(" ");
  const slug = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
  let email = extra.email || `${slug(first)}.${slug(rest.join("") || "user")}@demo.finchain.io`;
  if (db.prepare("SELECT 1 FROM members WHERE LOWER(email)=?").get(email.toLowerCase())) email = email.replace("@", `${next}@`);
  const phone = extra.phone || `+91-9${rnd(100000000, 999999999)}`;
  const employer = String(b.employer_name || "").trim() || (b.employment_type === "Student" ? "N/A" : b.employment_type === "Salaried" ? "Not specified" : "Self");
  const wallet = Wallet.createRandom().address;
  const age = ageOf(b.date_of_birth);
  const today = new Date().toISOString().slice(0, 10);

  db.transaction(() => {
    db.prepare(`INSERT INTO members (member_id, full_name, gender, age, date_of_birth, city, state, phone, email, masked_aadhaar, masked_pan, employment_type,
      employment_years, employer_name, annual_income, monthly_income, monthly_expenses, id_verified, address_verified, income_verified, verification_score,
      registration_date, wallet_address, verification_status, created_via, phone_verified, auth_provider, google_email) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,'PENDING','registration',?,?,?)`)
      .run(member_id, name, b.gender, age, b.date_of_birth, b.city, CITY_STATE[b.city], phone, email, aadhaar, pan, b.employment_type, Math.round(years), employer,
        Math.round(income), Math.round(income / 12), Math.round(exp), today, wallet, extra.phone_verified ? 1 : 0, extra.auth_provider || "password", extra.google_email || null);
    const score = rnd(500, 750);
    db.prepare(`INSERT INTO cibil_scores (member_id, cibil_score, score_category, total_accounts, active_accounts, closed_accounts, past_defaults, late_payments_last_6m,
      on_time_payment_pct, total_credit_limit, credit_used, credit_utilization, outstanding_debt, debt_to_income_ratio, recent_enquiries_3m, oldest_account_years, last_updated)
      VALUES (?,?,?,0,0,0,0,0,100,0,0,0,0,0,0,0,?)`).run(member_id, score, scoreCategory(score), today);
  })();

  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(member_id);
  const checks = runChecks(m, aadhaar, pan);
  const passed = checks.aadhaar_format_valid && checks.pan_format_valid && checks.aadhaar_pan_same_member && !checks.duplicate_aadhaar && checks.age_18_plus;
  if (!passed) {
    db.prepare("UPDATE members SET verification_status='REJECTED' WHERE member_id=?").run(member_id);
    return { status: 422, body: { error: "Identity verification failed", checks } };
  }
  db.prepare("UPDATE members SET verification_status='VERIFIED', id_verified=1, address_verified=0, income_verified=0, verification_score=0.67 WHERE member_id=?").run(member_id); // address becomes verified by the live location check
  const fresh = db.prepare("SELECT * FROM members WHERE member_id=?").get(member_id);

  let chainNote = null;
  if (chain.isReady()) {
    await ledger.safeRecord(`MEM-${member_id}`, "MEMBER_REGISTERED", member_id);
    await documents.ensureMemberDocs(fresh);
  } else chainNote = "Blockchain offline - registration hash not anchored";
  log(member_id, "borrower", "REGISTERED", { member_id, phone_verified: !!extra.phone_verified, provider: extra.auth_provider || "password" });
  const c = { ...checks }; delete c.duplicate_aadhaar_members;
  const vc = identity.issueCredential({ subjectId: member_id, name, role: "borrower", checks: c });
  const token = sign({ sub: member_id, role: "borrower", name });
  return { status: 201, token, body: { token, expires_at: Date.now() + SESSION_MS, user: toUser(fresh), credential: vc, checks, chain_warning: chainNote,
    demo_credentials: { member_id, aadhaar, pan, email, phone, message: "Your Demo Credentials — save these to sign in next time!" } } };
}

const signups = new Map(); // signup_id -> pending sign-up awaiting OTP
const MOBILE_RE = /^[6-9]\d{9}$/;

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
router.post("/signup/start", lockout.limit("signup-start", 10), async (req, res) => {
  try {
    const b = req.body || {};
    const bad = validateProfile(b); if (bad) return res.status(400).json({ error: bad });
    const mobile = String(b.mobile || "").replace(/\D/g, "").slice(-10); // mobile is only used for "amount credited" SMS alerts
    if (!MOBILE_RE.test(mobile)) return res.status(400).json({ error: "Enter a valid 10-digit Indian mobile number" });
    if (db.prepare("SELECT 1 FROM members WHERE phone=?").get(`+91-${mobile}`)) return res.status(409).json({ error: "This mobile number is already registered. Sign in instead." });
    let google = null;
    if (b.google_id_token || b.google_demo_email) { try { google = await googleIdentity({ id_token: b.google_id_token, demo_email: b.google_demo_email }); } catch (e) { return res.status(401).json({ error: e.message }); } }
    const email = (google?.email || String(b.email || "")).trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: "Enter a valid Gmail address - your sign-in codes are emailed there" });
    if (db.prepare("SELECT 1 FROM members WHERE LOWER(email)=? OR google_email=?").get(email, email)) return res.status(409).json({ error: "An account with this email already exists. Sign in instead." });
    const signup_id = crypto.randomUUID();
    const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    for (const [k, v] of signups) if (v.expires < Date.now() || v.email === email) signups.delete(k);
    signups.set(signup_id, { profile: b, mobile, email, expires: Date.now() + OTP_TTL_MS, tries: 0, otp, google_email: google?.email || null });
    const r = await mail.send({ to: email, subject: "Your FinChain Forge sign-up code", text: `Your sign-up code is ${otp}. It is valid for 5 minutes. If you did not ask for it, ignore this email.` });
    res.json({ signup_id, method: "email", expires_in: OTP_TTL_MS / 1000, sent_to: maskMail(email), delivery: r.status,
      ...(r.status === "SIMULATED" ? { demo_otp: otp, note: "HACKATHON DEMO: SMTP is not configured, so no email is sent. The code is shown here." } : {}) });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not start sign-up" }); }
});

router.post("/signup/verify", lockout.limit("signup-verify", 20), async (req, res) => {
  try {
    const sid = String(req.body.signup_id || ""); const s = signups.get(sid);
    if (!s || s.expires < Date.now()) { signups.delete(sid); return res.status(401).json({ error: "Sign-up code expired - start again" }); }
    const given = Buffer.from(String(req.body.otp || "").trim()), want = Buffer.from(s.otp);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      s.tries += 1; if (s.tries >= OTP_MAX_TRIES) signups.delete(sid);
      return res.status(401).json({ error: s.tries >= OTP_MAX_TRIES ? "Wrong code too many times - start again" : "Wrong one-time code" });
    }
    signups.delete(sid);
    const r = await createMember(s.profile, { phone: `+91-${s.mobile}`, phone_verified: false, auth_provider: s.google_email ? "google" : "email", google_email: s.google_email, email: s.email });
    if (r.token) setAuthCookie(res, r.token);
    res.status(r.status).json(r.body);
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not create the account" }); }
});

// Staff sign-in: password, then a one-time code emailed to the staff member's Gmail (STAFF_OTP=off disables the second step)
const staffOtps = new Map(); // challenge_id -> { user_id, otp, expires, tries }
const maskEmail = (e) => String(e).replace(/^(.{2}).*(@.+)$/, "$1***$2");

function finishStaff(res, u, method) {
  const vc = identity.issueCredential({ subjectId: `STAFF-${u.id}`, name: u.name, role: u.role, checks: { password_verified: true, email_otp_verified: method === "password+email-otp", role_assigned: u.role } });
  const token = sign({ sub: `STAFF-${u.id}`, role: u.role, name: u.name, email: u.email });
  log(u.email, u.role, "LOGIN", { method });
  setAuthCookie(res, token);
  res.json({ token, expires_at: Date.now() + SESSION_MS, user: { member_id: `STAFF-${u.id}`, name: u.name, role: u.role, email: u.email }, credential: vc });
}

router.post("/staff-login", lockout.limit("staff-login", 30), async (req, res) => {
  const { email, password, role, challenge_id, otp } = req.body || {};
  const ekey = clientKey(req, email);
  if (lockout.blockIfLocked(res, ekey)) return;
  const bad = (msg) => { const wait = lockout.fail(ekey); return res.status(wait ? 429 : 401).json({ error: wait ? `Too many failed attempts. Try again in ${wait} seconds.` : msg, ...(wait ? { locked: true, retry_after: wait } : {}) }); };
  // the account email, or the Gmail that receives this role's codes, can be typed here; the password is still required
  const typed = String(email || "").trim().toLowerCase();
  const u = db.prepare("SELECT * FROM users WHERE email=?").get(typed) || (role ? db.prepare("SELECT * FROM users WHERE lower(notify_email)=? AND role=?").get(typed, role) : undefined);
  if (!u || !bcrypt.compareSync(String(password || ""), u.password_hash)) { log(email, "unknown", "LOGIN_FAILED", {}); return bad("Invalid email or password"); }
  if (role && role !== u.role) { log(u.email, "unknown", "LOGIN_FAILED", { reason: "role mismatch" }); return bad("Invalid email, password or role"); } // same response as a wrong password
  if (process.env.STAFF_OTP === "off") { lockout.succeed(ekey); return finishStaff(res, u, "password"); }

  if (!challenge_id) { // step 1 passed: email the code
    for (const [k, v] of staffOtps) if (v.user_id === u.id || v.expires < Date.now()) staffOtps.delete(k); // only the newest code is valid
    const id = crypto.randomUUID(), code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    staffOtps.set(id, { user_id: u.id, otp: code, expires: Date.now() + OTP_TTL_MS, tries: 0 });
    const to = u.notify_email || u.email;
    const m = await mail.send({ to, userId: u.id, subject: "Your FinChain Forge sign-in code", text: `Your sign-in code is ${code}. It is valid for 5 minutes. If this was not you, ignore this email and tell your admin.` });
    log(u.email, u.role, "STAFF_OTP_SENT", { delivery: m.status });
    return res.json({ otp_required: true, challenge_id: id, expires_in: OTP_TTL_MS / 1000, sent_to: maskEmail(to), delivery: m.status,
      ...(m.status === "SIMULATED" ? { demo_otp: code, note: "HACKATHON DEMO: no email is sent because SMTP is not configured. The code is shown here and in the SMS/email inbox." } : {}) });
  }
  const ch = staffOtps.get(String(challenge_id));
  if (!ch || ch.user_id !== u.id || ch.expires < Date.now()) { staffOtps.delete(challenge_id); return res.status(401).json({ error: "Code expired - sign in again", otp_required: true }); }
  const given = Buffer.from(String(otp || "").trim()), want = Buffer.from(ch.otp);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    ch.tries += 1; if (ch.tries >= OTP_MAX_TRIES) staffOtps.delete(challenge_id);
    log(u.email, u.role, "STAFF_OTP_FAILED", { tries: ch.tries });
    return bad(ch.tries >= OTP_MAX_TRIES ? "Wrong code too many times - sign in again" : "Wrong code");
  }
  staffOtps.delete(challenge_id); lockout.succeed(ekey);
  finishStaff(res, u, "password+email-otp");
});

// Staff (lender / admin / auditor) sign in with Google: the Google email must be that role's registered Gmail, then the usual emailed code
router.post("/staff-google", lockout.limit("staff-google", 20), async (req, res) => {
  const { role, challenge_id, otp } = req.body || {};
  if (!["lender", "admin", "auditor"].includes(role)) return res.status(400).json({ error: "Choose lender, admin or auditor" });
  let id; try { id = await googleIdentity(req.body || {}); } catch (e) { return res.status(401).json({ error: e.message }); }
  let u = db.prepare("SELECT * FROM users WHERE role=? AND (LOWER(notify_email)=? OR LOWER(email)=?)").get(role, id.email, id.email);
  // teammates the owner added for a role (e.g. LENDER_EXTRA_GMAILS in backend/.env): their code goes to their own Gmail
  const extra = !u && String(process.env[`${role.toUpperCase()}_EXTRA_GMAILS`] || "").toLowerCase().split(",").map((x) => x.trim()).includes(id.email);
  if (extra) u = db.prepare("SELECT * FROM users WHERE role=? ORDER BY id LIMIT 1").get(role);
  if (!u) { log(id.email, "unknown", "STAFF_GOOGLE_DENIED", { role }); return res.status(403).json({ error: `This Google account (${id.email}) is not authorized for the ${role} role.` }); }
  const ekey = clientKey(req, "staff-google:" + id.email);
  if (lockout.blockIfLocked(res, ekey)) return;
  if (!challenge_id) {
    for (const [k, v] of staffOtps) if (v.user_id === u.id || v.expires < Date.now()) staffOtps.delete(k);
    const cid = crypto.randomUUID(), code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    staffOtps.set(cid, { user_id: u.id, email: id.email, otp: code, expires: Date.now() + OTP_TTL_MS, tries: 0 });
    const to = extra ? id.email : u.notify_email || u.email;
    const m = await mail.send({ to, userId: u.id, subject: "Your FinChain Forge sign-in code", text: `Your sign-in code is ${code}. It is valid for 5 minutes. If this was not you, ignore this email.` });
    log(u.email, u.role, "STAFF_GOOGLE_OTP_SENT", { delivery: m.status, google: id.email });
    return res.json({ otp_required: true, challenge_id: cid, expires_in: OTP_TTL_MS / 1000, sent_to: maskEmail(to), delivery: m.status,
      ...(m.status === "SIMULATED" ? { demo_otp: code, note: "HACKATHON DEMO: email is not configured, so the code is shown here." } : {}) });
  }
  const ch = staffOtps.get(String(challenge_id));
  if (!ch || ch.user_id !== u.id || ch.email !== id.email || ch.expires < Date.now()) { staffOtps.delete(challenge_id); return res.status(401).json({ error: "Code expired - sign in again", otp_required: true }); }
  const given = Buffer.from(String(otp || "").trim()), want = Buffer.from(ch.otp);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    ch.tries += 1; if (ch.tries >= OTP_MAX_TRIES) staffOtps.delete(challenge_id);
    const wait = lockout.fail(ekey);
    return res.status(wait ? 429 : 401).json({ error: wait ? `Too many failed attempts. Try again in ${wait} seconds.` : ch.tries >= OTP_MAX_TRIES ? "Wrong code too many times - sign in again" : "Wrong code" });
  }
  staffOtps.delete(challenge_id); lockout.succeed(ekey);
  finishStaff(res, u, "google+email-otp");
});

router.post("/verify-credential", (req, res) => {
  const body = req.body?.credential && req.body?.signature ? req.body : req.body?.signed || req.body;
  res.json(identity.verifyCredential(body));
});

// ---- Hand-drawn (pencil) signature: image hash is bound into an RSA-signed credential ----
db.exec(`CREATE TABLE IF NOT EXISTS member_signature_history (id INTEGER PRIMARY KEY AUTOINCREMENT, member_id TEXT, image TEXT, image_sha256 TEXT, signed_at TEXT)`);
db.exec(`CREATE TABLE IF NOT EXISTS member_signatures (member_id TEXT PRIMARY KEY, image TEXT, image_sha256 TEXT, credential_json TEXT, signature TEXT, signed_at TEXT)`);
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

router.post("/signature", authenticate, requireRole("borrower"), async (req, res) => {
  const image = String(req.body?.image || "");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) return res.status(400).json({ error: "Signature must be a PNG drawing" });
  if (image.length > 300000) return res.status(400).json({ error: "Signature image is too large" });
  if (image.length < 1500) return res.status(400).json({ error: "Please draw your signature first" });
  const m = db.prepare("SELECT member_id, full_name FROM members WHERE member_id=?").get(req.user.sub);
  const who = m || { member_id: req.user.sub, full_name: req.user.name };
  const hash = sha(image);
  const vc = identity.issueCredential({ subjectId: who.member_id, name: who.full_name, role: req.user.role,
    checks: { handwritten_signature_sha256: hash } });
  db.prepare(`INSERT INTO member_signatures (member_id,image,image_sha256,credential_json,signature,signed_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(member_id) DO UPDATE SET image=excluded.image,image_sha256=excluded.image_sha256,credential_json=excluded.credential_json,signature=excluded.signature,signed_at=excluded.signed_at`)
    .run(who.member_id, image, hash, JSON.stringify(vc.credential), vc.signature, new Date().toISOString());
  const hist = db.prepare("INSERT INTO member_signature_history (member_id,image,image_sha256,signed_at) VALUES (?,?,?,?)").run(who.member_id, image, hash, new Date().toISOString());
  log(req.user.email || who.member_id, req.user.role, "SIGNATURE_SAVED", { member_id: who.member_id, sha256: hash });
  // Anchor the signature hash on-chain (event on the member's own chain key); never fail the request if the chain is down
  const ev = chain.isReady() ? await ledger.safeRecord(`MEM-${who.member_id}`, "SIGNATURE_SAVED", hist.lastInsertRowid) : null;
  res.status(201).json({ ok: true, image_sha256: hash, anchored: ev ? { tx_hash: ev.tx_hash, block_number: ev.block_number } : null });
});

router.get("/signatures", authenticate, (req, res) => {
  if (!["auditor", "admin", "lender"].includes(req.user.role)) return res.status(403).json({ error: "Not allowed" });
  res.json({ signatures: db.prepare(`SELECT s.member_id, m.full_name AS name, s.signed_at FROM member_signatures s LEFT JOIN members m ON m.member_id=s.member_id ORDER BY s.signed_at DESC`).all() });
});

router.get("/signature/:memberId", authenticate, (req, res) => {
  const id = req.params.memberId.toUpperCase();
  if (!["auditor", "admin", "lender"].includes(req.user.role) && req.user.sub !== id) return res.status(403).json({ error: "Not allowed" });
  const r = db.prepare("SELECT * FROM member_signatures WHERE member_id=?").get(id);
  if (!r) return res.status(404).json({ error: `No signature on file for ${id}` });
  const credential = JSON.parse(r.credential_json);
  const rsa = identity.verifyCredential({ credential, signature: r.signature });
  const recomputed = sha(r.image);
  const imageMatches = recomputed === credential.verification_checks?.handwritten_signature_sha256;
  const m = db.prepare("SELECT full_name FROM members WHERE member_id=?").get(id);
  // On-chain evidence: latest SIGNATURE_SAVED event for this member, re-hashed from the DB history row
  let anchor = null;
  const evRow = db.prepare("SELECT * FROM chain_events WHERE chain_key=? AND event_type='SIGNATURE_SAVED' ORDER BY idx DESC LIMIT 1").get(`MEM-${id}`);
  if (evRow) {
    const canon = integrity.canonicalFor(db, evRow);
    const rehash = canon ? integrity.hashObject(canon) : null;
    const hist = db.prepare("SELECT image_sha256 FROM member_signature_history WHERE id=?").get(Number(evRow.ref_id));
    anchor = { tx_hash: evRow.tx_hash, block_number: evRow.block_number, matches: rehash === evRow.data_hash && hist?.image_sha256 === recomputed };
  }
  res.json({
    anchor, member_id: id, name: m?.full_name || credential.name, signed_at: r.signed_at, image: r.image,
    stored_hash: credential.verification_checks?.handwritten_signature_sha256, recomputed_hash: recomputed,
    image_matches: imageMatches, rsa_valid: rsa.valid, rsa_reason: rsa.reason,
    valid: imageMatches && rsa.valid && (anchor ? anchor.matches : true), issuer: credential.issuer, credential_id: credential.id,
  });
});

router.get("/public-key", (req, res) => res.json({ algorithm: "RSA-2048 / SHA-256", fingerprint: identity.fingerprint(), pem: identity.publicKeyPem() }));
router.post("/logout", authenticate, (req, res) => { revoke(req.user); clearAuthCookie(res); log(req.user.email || req.user.sub, req.user.role, "LOGOUT", {}); res.json({ ok: true }); });
router.get("/me", authenticate, (req, res) => res.json({ user: req.user }));

module.exports = router;
