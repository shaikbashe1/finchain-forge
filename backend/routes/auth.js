// Borrower login (Aadhaar+PAN), new borrower registration, staff login, credential verification
const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { db, log } = require("../database");
const { sign, authenticate } = require("../middleware/auth");
const identity = require("../services/identity");
const ledger = require("../services/ledger");
const documents = require("../services/documents");
const chain = require("../services/blockchain");
const { Wallet } = require("ethers");

const router = express.Router();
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
  res.json({ token, user: toUser(m), credential: vc, checks, ...extra });
}

router.get("/demo-accounts", (req, res) => {
  const ids = ["MBR-0001", "MBR-0002", "MBR-0003"];
  res.json({
    borrowers: db.prepare(`SELECT member_id, full_name, masked_aadhaar, masked_pan FROM members WHERE member_id IN (${ids.map(() => "?").join(",")})`).all(...ids),
    staff: [
      { role: "lender", email: "lender@demo.finchain.io", password: "Lender@123" },
      { role: "admin", email: "admin@demo.finchain.io", password: "Admin@123" },
      { role: "auditor", email: "auditor@demo.finchain.io", password: "Auditor@123" },
    ],
    note: "Synthetic hackathon demo credentials",
  });
});

router.get("/cities", (req, res) => res.json(CITY_STATE));

router.post("/borrower-login", (req, res) => {
  const aadhaar = String(req.body.aadhaar || "").trim().toUpperCase().replace(/^xxxx/i, "XXXX");
  const pan = String(req.body.pan || "").trim().toUpperCase();
  const m = db.prepare("SELECT * FROM members WHERE masked_aadhaar=? AND masked_pan=?").get(aadhaar, pan);
  const byAadhaar = db.prepare("SELECT * FROM members WHERE masked_aadhaar=?").get(aadhaar);
  const checks = runChecks(m || byAadhaar, aadhaar, pan);
  if (!checks.aadhaar_format_valid || !checks.pan_format_valid)
    return res.status(400).json({ error: "Invalid format. Aadhaar: XXXX-XXXX-1234, PAN: ABCDE1234F", checks });
  if (!checks.aadhaar_exists || !checks.pan_exists)
    return res.status(401).json({ error: !checks.aadhaar_exists ? "Aadhaar not found in registry" : "PAN not found in registry", checks });
  if (!m) return res.status(401).json({ error: "Aadhaar and PAN belong to different members - verification failed", checks });
  if (checks.duplicate_aadhaar) {
    log(m.member_id, "borrower", "FRAUD_ALERT", { reason: "Duplicate Aadhaar", members: checks.duplicate_aadhaar_members });
    return res.status(403).json({ error: `FRAUD ALERT: Aadhaar ${aadhaar} is registered to multiple members (${checks.duplicate_aadhaar_members.join(", ")}). Login blocked.`, fraud: true, checks });
  }
  if (!checks.age_18_plus) return res.status(403).json({ error: "Applicant must be 18 or older", checks });
  finishLogin(res, m, checks);
});

router.post("/register", async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.full_name || "").trim().replace(/\s+/g, " ");
    if (name.length < 3 || !/^[A-Za-z .'-]+$/.test(name)) return res.status(400).json({ error: "Enter a valid full name (letters only)" });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date_of_birth || "") || isNaN(new Date(b.date_of_birth))) return res.status(400).json({ error: "Enter a valid date of birth" });
    if (ageOf(b.date_of_birth) < 18) return res.status(400).json({ error: "Applicant must be 18 or older (age check failed)" });
    if (ageOf(b.date_of_birth) > 100) return res.status(400).json({ error: "Enter a valid date of birth" });
    if (!["Male", "Female"].includes(b.gender)) return res.status(400).json({ error: "Select a gender" });
    if (!CITY_STATE[b.city]) return res.status(400).json({ error: "Select a city" });
    if (!EMP_TYPES.includes(b.employment_type)) return res.status(400).json({ error: "Select an employment type" });
    const years = Number(b.employment_years), income = Number(b.annual_income), exp = Number(b.monthly_expenses);
    if (!(years >= 0 && years <= 50)) return res.status(400).json({ error: "Employment years must be 0-50" });
    if (!(income >= 0 && income <= 100000000)) return res.status(400).json({ error: "Enter a valid annual income" });
    if (!(exp >= 0)) return res.status(400).json({ error: "Enter valid monthly expenses" });

    const next = db.prepare("SELECT MAX(CAST(SUBSTR(member_id,5) AS INTEGER)) n FROM members").get().n + 1;
    const member_id = `MBR-${String(next).padStart(4, "0")}`;
    let aadhaar, pan;
    do { aadhaar = `XXXX-XXXX-${rnd(1000, 9999)}`; } while (db.prepare("SELECT 1 FROM members WHERE masked_aadhaar=?").get(aadhaar));
    do { pan = `${letters(5)}${rnd(1000, 9999)}${letters(1)}`; } while (db.prepare("SELECT 1 FROM members WHERE masked_pan=?").get(pan));
    const [first, ...rest] = name.split(" ");
    const slug = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
    let email = `${slug(first)}.${slug(rest.join("") || "user")}@demo.finchain.io`;
    if (db.prepare("SELECT 1 FROM members WHERE email=?").get(email)) email = email.replace("@", `${next}@`);
    const phone = `+91-9${rnd(100000000, 999999999)}`;
    const employer = String(b.employer_name || "").trim() || (b.employment_type === "Student" ? "N/A" : b.employment_type === "Salaried" ? "Not specified" : "Self");
    const wallet = Wallet.createRandom().address;
    const age = ageOf(b.date_of_birth);
    const today = new Date().toISOString().slice(0, 10);

    // Steps 1-9: create PENDING member, CIBIL and empty transaction history
    db.transaction(() => {
      db.prepare(`INSERT INTO members (member_id, full_name, gender, age, date_of_birth, city, state, phone, email, masked_aadhaar, masked_pan, employment_type,
        employment_years, employer_name, annual_income, monthly_income, monthly_expenses, id_verified, address_verified, income_verified, verification_score,
        registration_date, wallet_address, verification_status, created_via) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0,0,?,?,'PENDING','registration')`)
        .run(member_id, name, b.gender, age, b.date_of_birth, b.city, CITY_STATE[b.city], phone, email, aadhaar, pan, b.employment_type, Math.round(years), employer,
          Math.round(income), Math.round(income / 12), Math.round(exp), today, wallet);
      const score = rnd(500, 750);
      db.prepare(`INSERT INTO cibil_scores (member_id, cibil_score, score_category, total_accounts, active_accounts, closed_accounts, past_defaults, late_payments_last_6m,
        on_time_payment_pct, total_credit_limit, credit_used, credit_utilization, outstanding_debt, debt_to_income_ratio, recent_enquiries_3m, oldest_account_years, last_updated)
        VALUES (?,?,?,0,0,0,0,0,100,0,0,0,0,0,0,0,?)`).run(member_id, score, scoreCategory(score), today);
    })();

    // Step 10: identity verification
    const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(member_id);
    const checks = runChecks(m, aadhaar, pan);
    const passed = checks.aadhaar_format_valid && checks.pan_format_valid && checks.aadhaar_pan_same_member && !checks.duplicate_aadhaar && checks.age_18_plus;
    if (!passed) {
      db.prepare("UPDATE members SET verification_status='REJECTED' WHERE member_id=?").run(member_id);
      return res.status(422).json({ error: "Identity verification failed", checks });
    }
    db.prepare("UPDATE members SET verification_status='VERIFIED', id_verified=1, address_verified=1, income_verified=0, verification_score=0.67 WHERE member_id=?").run(member_id);
    const fresh = db.prepare("SELECT * FROM members WHERE member_id=?").get(member_id);

    // Steps 11-12: credential + blockchain registration hash + demo Aadhaar PDF on IPFS
    let chainNote = null;
    if (chain.isReady()) {
      await ledger.safeRecord(`MEM-${member_id}`, "MEMBER_REGISTERED", member_id);
      await documents.ensureMemberDocs(fresh);
    } else chainNote = "Blockchain offline - registration hash not anchored";
    log(member_id, "borrower", "REGISTERED", { member_id });
    const c = { ...checks }; delete c.duplicate_aadhaar_members;
    const vc = identity.issueCredential({ subjectId: member_id, name, role: "borrower", checks: c });
    const token = sign({ sub: member_id, role: "borrower", name });
    // Step 9 (display) + 13: credentials shown + auto login
    res.status(201).json({ token, user: toUser(fresh), credential: vc, checks, chain_warning: chainNote,
      demo_credentials: { member_id, aadhaar, pan, email, message: "Your Demo Credentials — save these to login next time!" } });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

router.post("/staff-login", (req, res) => {
  const { email, password, role } = req.body || {};
  const u = db.prepare("SELECT * FROM users WHERE email=?").get(String(email || "").trim().toLowerCase());
  if (!u || !bcrypt.compareSync(String(password || ""), u.password_hash)) { log(email, "unknown", "LOGIN_FAILED", {}); return res.status(401).json({ error: "Invalid email or password" }); }
  if (role && role !== u.role) return res.status(403).json({ error: `This account is a ${u.role}, not a ${role}` });
  const vc = identity.issueCredential({ subjectId: `STAFF-${u.id}`, name: u.name, role: u.role, checks: { password_verified: true, role_assigned: u.role } });
  const token = sign({ sub: `STAFF-${u.id}`, role: u.role, name: u.name, email: u.email });
  log(u.email, u.role, "LOGIN", { method: "password" });
  res.json({ token, user: { member_id: `STAFF-${u.id}`, name: u.name, role: u.role, email: u.email }, credential: vc });
});

router.post("/verify-credential", (req, res) => {
  const body = req.body?.credential && req.body?.signature ? req.body : req.body?.signed || req.body;
  res.json(identity.verifyCredential(body));
});
router.get("/public-key", (req, res) => res.json({ algorithm: "RSA-2048 / SHA-256", fingerprint: identity.fingerprint(), pem: identity.publicKeyPem() }));
router.get("/me", authenticate, (req, res) => res.json({ user: req.user }));

module.exports = router;
