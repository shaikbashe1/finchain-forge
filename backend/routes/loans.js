// Loan applications: apply, list, detail, lender decision, disbursement, repayment
const express = require("express");
const eligibility = require("../services/eligibility");
const staged = require("../services/staged");
const repayment = require("../services/repay");
const sms = require("../services/sms");
const { requirePartner } = require("../services/partner");
const multer = require("multer");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const { db, log } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const chain = require("../services/blockchain");
const ledger = require("../services/ledger");
const documents = require("../services/documents");

const router = express.Router();
const ML_URL = process.env.ML_URL || "http://127.0.0.1:8000";
const PURPOSES = ["Education", "Medical Emergency", "Business Expansion", "Home Renovation", "Vehicle Purchase", "Wedding", "Personal", "Debt Consolidation"];
const TENURES = [6, 12, 18, 24, 36, 48, 60];
const FEATURES = ["annual_income", "employment_years", "existing_emi", "emi_to_income_ratio", "loan_to_income_ratio", "disposable_after_emi", "cibil_score",
  "past_defaults", "debt_to_income_ratio", "credit_utilization", "avg_6m_balance", "savings_rate_6m", "bounced_cheques_6m", "requested_amount", "requested_tenure_months"];
const APPROVED = ["APPROVED", "APPROVED_WITH_CONDITIONS"];
const round2 = (n) => Math.round(n * 100) / 100;

const REASONS = {
  cibil_score: (v) => `CIBIL score ${v} indicates elevated credit risk`,
  emi_to_income_ratio: (v) => `Total EMI burden is ${Math.round(v * 100)}% of monthly income`,
  loan_to_income_ratio: (v) => `Requested amount is ${v}x annual income`,
  disposable_after_emi: (v) => `Disposable income after EMIs is only ₹${Math.round(v).toLocaleString("en-IN")}`,
  past_defaults: (v) => `${v} past loan default(s) on credit record`,
  debt_to_income_ratio: (v) => `Existing debt is ${Math.round(v * 100)}% of annual income`,
  credit_utilization: (v) => `Credit utilization at ${Math.round(v * 100)}%`,
  savings_rate_6m: (v) => `Low savings rate (${Math.round(v * 100)}%) over last 6 months`,
  bounced_cheques_6m: (v) => `${v} bounced cheque(s) in the last 6 months`,
  employment_years: (v) => `Short employment history (${v} years)`,
  avg_6m_balance: (v) => `Low average balance (₹${Math.round(v).toLocaleString("en-IN")})`,
  requested_amount: (v) => `Large requested amount (₹${Math.round(v).toLocaleString("en-IN")})`,
  existing_emi: (v) => `Existing EMI obligations of ₹${Math.round(v).toLocaleString("en-IN")}/month`,
  annual_income: (v) => `Annual income of ₹${Math.round(v).toLocaleString("en-IN")} is low for this request`,
  requested_tenure_months: (v) => `Requested tenure of ${v} months`,
};
const suggestReasons = (top) => (top || []).filter((f) => f.contribution > 0.02).slice(0, 4).map((f) => (REASONS[f.feature] ? REASONS[f.feature](f.value) : f.feature));

async function callML(features) {
  const r = await fetch(`${ML_URL}/predict`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(features), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`ML service HTTP ${r.status}`);
  return r.json();
}

function featuresOf(a) {
  return { annual_income: a.monthly_income * 12, employment_years: a.employment_years, existing_emi: a.existing_emi, emi_to_income_ratio: a.emi_to_income_ratio,
    loan_to_income_ratio: a.loan_to_income_ratio, disposable_after_emi: a.disposable_after_emi, cibil_score: a.cibil_score, past_defaults: a.past_defaults,
    debt_to_income_ratio: a.debt_to_income_ratio, credit_utilization: a.credit_utilization, avg_6m_balance: a.avg_6m_balance, savings_rate_6m: a.savings_rate_6m,
    bounced_cheques_6m: a.bounced_cheques_6m, requested_amount: a.requested_amount, requested_tenure_months: a.requested_tenure_months };
}

/** Store ML output. For platform apps it also becomes the official risk_level/confidence (hashed on-chain). */
function saveML(appId, ml, official) {
  db.prepare(`UPDATE loan_applications SET ml_status='OK', ml_risk_level=?, ml_confidence=?, ml_probabilities_json=?, ml_shap_json=?, ml_top_factors_json=? WHERE application_id=?`)
    .run(ml.risk_level, ml.confidence, JSON.stringify(ml.probabilities), JSON.stringify(ml.shap_values), JSON.stringify(ml.top_factors), appId);
  if (official) db.prepare("UPDATE loan_applications SET risk_level=?, confidence=?, recommended_action=? WHERE application_id=?")
    .run(ml.risk_level, ml.confidence, { Low: "APPROVE", Medium: "MANUAL_REVIEW", High: "REJECT" }[ml.risk_level], appId);
}

async function scoreIfNeeded(app) {
  if (app.ml_status === "OK") return app;
  try {
    saveML(app.application_id, await callML(featuresOf(app)), app.source === "platform" && !app.risk_level);
  } catch (e) { db.prepare("UPDATE loan_applications SET ml_status='UNAVAILABLE' WHERE application_id=?").run(app.application_id); }
  return db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(app.application_id);
}

const getApp = (id) => db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(id);
function canView(user, app) { return user.role !== "borrower" || app.member_id === user.sub; }
const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

function present(a) {
  return { ...a, id_verified: !!a.id_verified, income_verified: !!a.income_verified,
    ml: a.ml_status === "OK" ? { risk_level: a.ml_risk_level, confidence: a.ml_confidence, probabilities: parseJson(a.ml_probabilities_json),
      shap_values: parseJson(a.ml_shap_json), top_factors: parseJson(a.ml_top_factors_json), disclaimer: "Demo model — not a real credit decision" } : null,
    rule_engine_reasons: parseJson(a.rejection_reasons_json) || [],
    risk_factors: parseJson(a.risk_factors_json) || {},
    remaining: (a.disbursed_amount || 0) - (a.repaid_amount || 0),
    ml_probabilities_json: undefined, ml_shap_json: undefined, ml_top_factors_json: undefined, risk_factors_json: undefined, rejection_reasons_json: undefined };
}

router.use(authenticate);

// ---------- APPLY ----------
router.get("/policy", (req, res) => res.json({ policy: eligibility.publicPolicy() }));

router.get("/eligibility", requireRole("borrower"), (req, res) => {
  const tenure = TENURES.includes(Number(req.query.tenure)) ? Number(req.query.tenure) : 12;
  const amount = req.query.amount ? Number(req.query.amount) : null;
  res.json(eligibility.evaluate(req.user.sub, { amount, tenure, purpose: String(req.query.purpose || "") }));
});

router.post("/estimate", requireRole("borrower"), (req, res) => res.json(eligibility.estimate(req.user.sub, req.body || {})));

router.post("/apply", requireRole("borrower"), async (req, res) => {
  try {
    const { loan_purpose } = req.body;
    const feeSchedule = Array.isArray(req.body.fee_schedule) ? req.body.fee_schedule.map(Number) : null;
    if (loan_purpose === "Education" && (!feeSchedule || feeSchedule.length < 1 || feeSchedule.length > 5 || feeSchedule.some((f) => !(f >= 1000))))
      return res.status(400).json({ error: "Education loans need your year-wise fee schedule (1 to 5 years, each year at least ₹1,000)" });
    const amount = loan_purpose === "Education" ? feeSchedule.reduce((a, b) => a + b, 0) : Number(req.body.requested_amount), tenure = Number(req.body.requested_tenure_months);
    if (!PURPOSES.includes(loan_purpose)) return res.status(400).json({ error: "Select a valid loan purpose" });
    if (!(amount >= 10000 && amount <= 10000000)) return res.status(400).json({ error: "Amount must be between ₹10,000 and ₹1,00,00,000" });
    if (!TENURES.includes(tenure)) return res.status(400).json({ error: "Select a valid tenure" });
    const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(req.user.sub);
    if (!m) return res.status(404).json({ error: "Member not found" });
    if (m.verification_status === "REJECTED") return res.status(403).json({ error: "Identity verification failed - cannot apply" });
    const elig = eligibility.evaluate(m.member_id, { amount, tenure, purpose: loan_purpose });
    if (!elig.within_range) return res.status(422).json({ error: elig.summary, eligibility: elig });
    const open = db.prepare("SELECT COUNT(*) c FROM loan_applications WHERE member_id=? AND status='PENDING'").get(m.member_id).c;
    if (open >= 3) return res.status(429).json({ error: "You already have 3 pending applications" });
    const c = db.prepare("SELECT * FROM cibil_scores WHERE member_id=?").get(m.member_id);
    const t = db.prepare("SELECT AVG(emi_payments) emi, AVG(avg_monthly_balance) bal, AVG(savings_rate) sr, SUM(bounced_cheques) bc, COUNT(*) n FROM transactions WHERE member_id=?").get(m.member_id);

    const existingEmi = Math.round(t.emi || 0), proposedEmi = Math.round(amount / tenure), totalEmi = existingEmi + proposedEmi;
    const n = db.prepare("SELECT MAX(CAST(SUBSTR(application_id,5) AS INTEGER)) n FROM loan_applications").get().n + 1;
    const appId = `APP-${String(n).padStart(4, "0")}`;
    const row = {
      application_id: appId, member_id: m.member_id, applicant_name: m.full_name, loan_purpose, requested_amount: amount, requested_tenure_months: tenure,
      proposed_emi: proposedEmi, monthly_income: m.monthly_income, monthly_expenses: m.monthly_expenses, existing_emi: existingEmi, total_emi_with_new: totalEmi,
      emi_to_income_ratio: round2(totalEmi / Math.max(m.monthly_income, 1)), loan_to_income_ratio: round2(amount / Math.max(m.annual_income, 1)),
      disposable_after_emi: m.monthly_income - m.monthly_expenses - totalEmi, cibil_score: c.cibil_score, cibil_category: c.score_category, past_defaults: c.past_defaults,
      debt_to_income_ratio: c.debt_to_income_ratio, credit_utilization: c.credit_utilization, avg_6m_balance: Math.round(t.bal || 0), savings_rate_6m: round2(t.sr || 0),
      bounced_cheques_6m: t.bc || 0, id_verified: m.id_verified, income_verified: m.income_verified, employment_type: m.employment_type, employment_years: m.employment_years,
      application_date: new Date().toISOString().slice(0, 10), status: "PENDING", source: "platform", repaid_amount: 0, created_at: new Date().toISOString(),
      interest_rate: elig.interest_rate, emi_with_interest: elig.emi_with_interest, total_repayable: elig.total_repayable,
      ...(loan_purpose === "Education" ? { staged: 1, course_years: feeSchedule.length, total_course_cost: amount, fee_schedule_json: JSON.stringify(feeSchedule) } : {}),
    };
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO loan_applications (${cols.join(",")}) VALUES (${cols.map((k) => "@" + k).join(",")})`).run(row);
    log(m.member_id, "borrower", "LOAN_APPLIED", { appId, amount, tenure });

    // AI risk scoring (real RandomForest + SHAP)
    let mlError = null;
    try { saveML(appId, await callML(featuresOf(row)), true); }
    catch (e) { mlError = `AI service unavailable (${e.message}). Start ml-service on port 8000.`; db.prepare("UPDATE loan_applications SET ml_status='UNAVAILABLE' WHERE application_id=?").run(appId); }

    // Documents + blockchain anchoring
    let app = getApp(appId), doc = null, chainWarning = null;
    if (chain.isReady()) {
      await ledger.safeRecord(appId, "APPLICATION_SUBMITTED", appId);
      if (!mlError) await ledger.safeRecord(appId, "RISK_SCORED", appId);
    } else chainWarning = "Blockchain offline - events not anchored yet (they anchor when the chain is available)";
    try { doc = await documents.ensureAgreement(app, m); } catch (e) { console.warn("agreement:", e.message); }
    app = getApp(appId);
    res.status(201).json({ application: present(app), agreement: doc && { cid: doc.cid, filename: doc.filename }, ml_error: mlError, chain_warning: chainWarning,
      suggested_concerns: suggestReasons(present(app).ml?.top_factors) });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// ---------- LIST ----------
router.get("/", (req, res) => {
  const where = [], p = {};
  if (req.user.role === "borrower") { where.push("a.member_id=@me"); p.me = req.user.sub; }
  if (req.query.status) { where.push("a.status=@status"); p.status = String(req.query.status); }
  if (req.query.risk) { where.push("a.risk_level=@risk"); p.risk = String(req.query.risk); }
  if (req.query.source) { where.push("a.source=@source"); p.source = String(req.query.source); }
  if (req.query.q) { where.push("(a.application_id LIKE @q OR a.applicant_name LIKE @q OR a.member_id LIKE @q)"); p.q = `%${req.query.q}%`; }
  const w = where.length ? "WHERE " + where.join(" AND ") : "";
  const limit = Math.min(Number(req.query.limit) || 200, 500), offset = Number(req.query.offset) || 0;
  const total = db.prepare(`SELECT COUNT(*) c FROM loan_applications a ${w}`).get(p).c;
  const rows = db.prepare(`SELECT a.application_id, a.member_id, a.applicant_name, a.loan_purpose, a.requested_amount, a.requested_tenure_months, a.approved_amount, a.status,
    a.risk_level, a.confidence, a.ml_risk_level, a.ml_confidence, a.recommended_action, a.cibil_score, a.application_date, a.source, a.disbursed_amount, a.repaid_amount, a.agreement_cid
    FROM loan_applications a ${w} ORDER BY CASE a.source WHEN 'platform' THEN 0 ELSE 1 END, a.created_at DESC, a.application_id DESC LIMIT ${limit} OFFSET ${offset}`).all(p);
  res.json({ total, applications: rows });
});

// ---------- DETAIL ----------
router.get("/:id", async (req, res) => {
  let app = getApp(req.params.id);
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (!canView(req.user, app)) return res.status(403).json({ error: "Not your application" });
  app = await scoreIfNeeded(app);
  const member = db.prepare("SELECT * FROM members WHERE member_id=?").get(app.member_id);
  const out = {
    application: present(app),
    member: { ...member, id_verified: !!member.id_verified, address_verified: !!member.address_verified, income_verified: !!member.income_verified },
    cibil: db.prepare("SELECT * FROM cibil_scores WHERE member_id=?").get(app.member_id),
    transactions: db.prepare("SELECT * FROM transactions WHERE member_id=? ORDER BY month").all(app.member_id),
    loan_history: db.prepare("SELECT * FROM loan_history WHERE member_id=? ORDER BY start_date DESC").all(app.member_id),
    documents: db.prepare("SELECT * FROM documents WHERE application_id=? OR (member_id=? AND application_id IS NULL) ORDER BY id").all(app.application_id, app.member_id),
    repayments: db.prepare("SELECT * FROM repayments WHERE application_id=? ORDER BY id").all(app.application_id),
    suggested_reasons: suggestReasons(present(app).ml?.top_factors),
  };
  if (req.user.role === "borrower") delete out.member.wallet_address;
  res.json(out);
});

// ---------- LENDER DECISION ----------
router.post("/:id/decision", requireRole("lender", "admin"), requirePartner, async (req, res) => {
  try {
    let app = getApp(req.params.id);
    if (!app) return res.status(404).json({ error: "Application not found" });
    if (app.status !== "PENDING") return res.status(409).json({ error: `Application already ${app.status}` });
    const { decision } = req.body, note = String(req.body.reason || "").trim();
    const m = db.prepare("SELECT wallet_address FROM members WHERE member_id=?").get(app.member_id);
    if (!chain.isReady()) return res.status(503).json({ error: "Blockchain not connected - cannot record decision" });
    await ledger.ensureAnchored(app.application_id); // makes sure application + risk events exist on-chain first
    const now = new Date().toISOString();
    if (decision === "REJECT") {
      if (!note) return res.status(400).json({ error: "A rejection reason is mandatory" });
      db.prepare("UPDATE loan_applications SET status='REJECTED', decision_reason=?, decided_by=?, decided_at=?, approved_amount=NULL WHERE application_id=?").run(note, req.user.email, now, app.application_id);
      app = getApp(app.application_id);
      await chain.syncLoan({ ...app, status: "PENDING" }, m.wallet_address);
      await chain.reject(app.application_id, note);
    } else if (decision === "APPROVE") {
      if (app.source === "platform") {
        const cl = staged.checklist(app);
        const vc = db.prepare("SELECT status FROM video_calls WHERE application_id=? ORDER BY id DESC LIMIT 1").get(app.application_id);
        if (process.env.VIDEO_KYC_REQUIRED !== "false" && vc?.status !== "COMPLETED") return res.status(409).json({ error: "Cannot approve: video KYC call not completed. Start the call from the Video KYC panel, meet the borrower, then mark it complete.", video_required: true, checklist: cl.items });
        if (!cl.ok) return res.status(409).json({ error: "Cannot approve: " + cl.items.filter((i) => i.blocking && !i.ok).map((i) => i.label).join("; "), checklist: cl.items });
        if (app.ml_risk_level === "High" && !note) return res.status(400).json({ error: "High AI risk: write the reason for approving in the note field", checklist: cl.items });
      }
      const amt = req.body.approved_amount ? Number(req.body.approved_amount) : app.requested_amount;
      if (!(amt > 0 && amt <= app.requested_amount)) return res.status(400).json({ error: "Approved amount must be between 1 and the requested amount" });
      const reduced = amt < app.requested_amount;
      const reason = reduced ? `Approved for reduced amount ₹${amt.toLocaleString("en-IN")} instead of ₹${app.requested_amount.toLocaleString("en-IN")}${note ? " - " + note : ""}` : note || "Approved after lender review";
      db.prepare("UPDATE loan_applications SET status=?, approved_amount=?, decision_reason=?, decided_by=?, decided_at=? WHERE application_id=?")
        .run(reduced ? "APPROVED_WITH_CONDITIONS" : "APPROVED", amt, reason, req.user.email, now, app.application_id);
      app = getApp(app.application_id);
      await chain.syncLoan({ ...app, status: "PENDING", approved_amount: amt }, m.wallet_address);
      await chain.approve(app.application_id);
      if (app.staged) staged.createPlan(app);
    } else return res.status(400).json({ error: "decision must be APPROVE or REJECT" });
    const ev = await ledger.record(app.application_id, "LENDER_DECISION", app.application_id);
    log(req.user.email, req.user.role, `LOAN_${decision}D`, { appId: app.application_id });
    res.json({ application: present(getApp(app.application_id)), event: ev });
  } catch (e) {
    console.error(e);
    // roll back on failure so DB and chain stay consistent
    db.prepare("UPDATE loan_applications SET status='PENDING', decision_reason=NULL, decided_by=NULL, decided_at=NULL, approved_amount=NULL WHERE application_id=? AND status IN ('APPROVED','APPROVED_WITH_CONDITIONS','REJECTED') AND decided_by IS NOT 'dataset'").run(req.params.id);
    res.status(e.status || 500).json({ error: chain.revertReason(e) });
  }
});

// ---------- DISBURSE ----------
router.post("/:id/disburse", requireRole("lender", "admin"), requirePartner, async (req, res) => {
  try {
    const app = getApp(req.params.id);
    if (!app) return res.status(404).json({ error: "Application not found" });
    if (app.staged) return res.status(409).json({ error: "This is a year-wise (staged) education loan - disburse each year from the Staged disbursement panel after the fee receipt is submitted" });
    if (!APPROVED.includes(app.status)) return res.status(409).json({ error: `Cannot disburse a loan in status ${app.status}` });
    const m = db.prepare("SELECT wallet_address FROM members WHERE member_id=?").get(app.member_id);
    await ledger.ensureAnchored(app.application_id);
    await chain.syncLoan(app, m.wallet_address);
    const amt = app.approved_amount || app.requested_amount;
    const tx = await chain.disburse(app.application_id, amt);
    db.prepare("UPDATE loan_applications SET status='DISBURSED', disbursed_amount=?, disbursed_at=? WHERE application_id=?").run(amt, new Date().toISOString(), app.application_id);
    const ev = await ledger.record(app.application_id, "DISBURSEMENT", app.application_id);
    log(req.user.email, "lender", "LOAN_DISBURSED", { appId: app.application_id, amt, tx: tx.txHash });
    const credit = await sms.notifyCredit(app.member_id, amt, app.application_id).catch(() => null);
    require("../services/notify").onCredit(app.application_id, amt).catch((e) => console.error("[notify]", e.message));
    res.json({ application: present(getApp(app.application_id)), tx, event: ev, sms: credit && { status: credit.status }, note: `${amt} INR disbursed as ${amt} gwei test ETH to borrower wallet ${m.wallet_address}` });
  } catch (e) { console.error(e); res.status(e.status || 409).json({ error: chain.revertReason(e) }); }
});

// ---------- REPAY (success path; reverts surface the contract's reason) ----------
router.post("/:id/repay", requireRole("lender", "borrower"), require("../middleware/faceCheck").requireFace, async (req, res) => {
  try {
    const app = getApp(req.params.id);
    if (!app) return res.status(404).json({ error: "Application not found" });
    if (!canView(req.user, app)) return res.status(403).json({ error: "Not your application" });
    const amount = Math.round(Number(req.body.amount) || repayment.defaultEmi(app));
    if (!(amount > 0)) return res.status(400).json({ error: "Invalid amount" });
    const { rid, loan, tx, ev } = await repayment.applyRepayment(app, amount, req.user);
    res.json({ application: present(getApp(app.application_id)), repayment: { id: rid, amount, remaining: loan.remaining }, tx, event: ev });
  } catch (e) {
    const reason = chain.revertReason(e);
    res.status(e.status || 409).json({ error: `Smart contract reverted: ${reason}`, reason, reverted: true });
  }
});


// ---------- PLAN / CHECKLIST / STAGED (year-wise) DISBURSEMENT ----------
const loadApp = (req, res) => {
  const app = getApp(req.params.id);
  if (!app) { res.status(404).json({ error: "Application not found" }); return null; }
  if (!canView(req.user, app)) { res.status(403).json({ error: "Not your application" }); return null; }
  return app;
};

router.get("/:id/plan", (req, res) => { const a = loadApp(req, res); if (a) res.json(staged.planView(a)); });
router.get("/:id/checklist", requireRole("lender", "admin", "borrower"), (req, res) => { const a = loadApp(req, res); if (a) res.json(staged.checklist(a)); });

const tranche = (req, res, app) => {
  const t = db.prepare("SELECT * FROM loan_tranches WHERE application_id=? AND year_no=?").get(app.application_id, Number(req.params.year));
  if (!t) res.status(404).json({ error: "No such year in this loan's plan (loan must be approved first)" });
  return t;
};
const prevDone = (app, t) => t.year_no === 1 || db.prepare("SELECT status FROM loan_tranches WHERE application_id=? AND year_no=?").get(app.application_id, t.year_no - 1)?.status === "COMPLETED";

// borrower: submit this year's fee receipt + the amount to be paid
router.post("/:id/tranches/:year/receipt", requireRole("borrower"), upload.single("file"), async (req, res) => {
  try {
    const app = loadApp(req, res); if (!app) return;
    const t = tranche(req, res, app); if (!t) return;
    if (!app.staged || !APPROVED.includes(app.status) && app.status !== "DISBURSED") return res.status(409).json({ error: "Loan is not approved for staged disbursement" });
    if (!prevDone(app, t)) return res.status(409).json({ error: `Year ${t.year_no - 1} must be paid out, its payment bill uploaded and verified first` });
    if (t.status !== "PLANNED") return res.status(409).json({ error: `Year ${t.year_no} is already ${t.status}` });
    if (!req.file) return res.status(400).json({ error: "Attach the fee receipt / demand notice from the college" });
    const amount = Number(req.body.amount);
    if (!(amount > 0 && amount <= t.fee_amount)) return res.status(400).json({ error: `Receipt amount must be between ₹1 and the planned fee ₹${t.fee_amount.toLocaleString("en-IN")} for year ${t.year_no}` });
    const doc = await documents.addDocument({ buffer: req.file.buffer, filename: req.file.originalname, mime: req.file.mimetype, docType: "FEE_RECEIPT", memberId: app.member_id, applicationId: app.application_id, by: req.user.sub });
    db.prepare("UPDATE loan_tranches SET status='RECEIPT_SUBMITTED', claimed_amount=?, receipt_cid=?, receipt_filename=?, receipt_at=? WHERE id=?").run(amount, doc.cid, doc.filename, new Date().toISOString(), t.id);
    log(req.user.sub, "borrower", "FEE_RECEIPT_SUBMITTED", { appId: app.application_id, year: t.year_no, amount });
    res.status(201).json(staged.planView(getApp(app.application_id)));
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// lender: pay out the year (amount = receipt amount, never above the planned fee or the sanction)
router.post("/:id/tranches/:year/disburse", requireRole("lender", "admin"), requirePartner, async (req, res) => {
  try {
    const app = loadApp(req, res); if (!app) return;
    const t = tranche(req, res, app); if (!t) return;
    if (t.status !== "RECEIPT_SUBMITTED") return res.status(409).json({ error: `Year ${t.year_no}: ${t.status === "PLANNED" ? "the borrower has not submitted the fee receipt yet" : "already paid out"}` });
    const view = staged.planView(app);
    const amt = view.tranches.find((x) => x.year_no === t.year_no).payable_now;
    if (!(amt > 0)) return res.status(409).json({ error: "Nothing left to disburse within the sanctioned amount" });
    const m = db.prepare("SELECT wallet_address FROM members WHERE member_id=?").get(app.member_id);
    await ledger.ensureAnchored(app.application_id);
    const key = `${app.application_id}-Y${t.year_no}`;
    await chain.syncLoan({ application_id: key, approved_amount: amt, requested_tenure_months: app.requested_tenure_months, status: "APPROVED" }, m.wallet_address);
    const tx = await chain.disburse(key, amt);
    const now = new Date().toISOString();
    db.prepare("UPDATE loan_tranches SET status='DISBURSED', disbursed_amount=?, disbursed_at=?, tx_hash=? WHERE id=?").run(amt, now, tx.txHash, t.id);
    const total = staged.tranchesOf(app.application_id).reduce((a, x) => a + (x.disbursed_amount || 0), 0);
    db.prepare("UPDATE loan_applications SET status='DISBURSED', disbursed_amount=?, disbursed_at=COALESCE(disbursed_at, ?) WHERE application_id=?").run(total, now, app.application_id);
    const ev = await ledger.record(app.application_id, "TRANCHE_DISBURSED", t.id);
    log(req.user.email, "lender", "TRANCHE_DISBURSED", { appId: app.application_id, year: t.year_no, amt, tx: tx.txHash });
    const credit = await sms.notifyCredit(app.member_id, amt, app.application_id, `year ${t.year_no} fees`).catch(() => null);
    require("../services/notify").onCredit(app.application_id, amt).catch((e) => console.error("[notify]", e.message));
    res.json({ plan: staged.planView(getApp(app.application_id)), tx, event: ev, sms: credit && { status: credit.status }, note: `Year ${t.year_no}: ₹${amt.toLocaleString("en-IN")} sent as ${amt} gwei test ETH to ${m.wallet_address}` });
  } catch (e) { console.error(e); res.status(e.status || 409).json({ error: chain.revertReason(e) }); }
});

// borrower: prove the fee was actually paid to the college (unlocks the next year once the lender verifies)
router.post("/:id/tranches/:year/proof", requireRole("borrower"), upload.single("file"), async (req, res) => {
  try {
    const app = loadApp(req, res); if (!app) return;
    const t = tranche(req, res, app); if (!t) return;
    if (t.status !== "DISBURSED") return res.status(409).json({ error: t.status === "PLANNED" || t.status === "RECEIPT_SUBMITTED" ? "Money for this year has not been paid out yet" : `Year ${t.year_no} is already ${t.status}` });
    if (!req.file) return res.status(400).json({ error: "Attach the college's payment receipt / bill showing this year's fee was paid" });
    const doc = await documents.addDocument({ buffer: req.file.buffer, filename: req.file.originalname, mime: req.file.mimetype, docType: "FEE_PAYMENT_PROOF", memberId: app.member_id, applicationId: app.application_id, by: req.user.sub });
    db.prepare("UPDATE loan_tranches SET status='PROOF_SUBMITTED', proof_cid=?, proof_filename=?, proof_at=? WHERE id=?").run(doc.cid, doc.filename, new Date().toISOString(), t.id);
    log(req.user.sub, "borrower", "FEE_PROOF_SUBMITTED", { appId: app.application_id, year: t.year_no });
    res.status(201).json(staged.planView(getApp(app.application_id)));
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

// lender: confirm the payment bill -> next year unlocks
router.post("/:id/tranches/:year/verify", requireRole("lender", "admin"), (req, res) => {
  const app = loadApp(req, res); if (!app) return;
  const t = tranche(req, res, app); if (!t) return;
  if (t.status !== "PROOF_SUBMITTED") return res.status(409).json({ error: "No payment bill to verify for this year" });
  db.prepare("UPDATE loan_tranches SET status='COMPLETED', verified_by=?, verified_at=? WHERE id=?").run(req.user.email, new Date().toISOString(), t.id);
  log(req.user.email, "lender", "FEE_PROOF_VERIFIED", { appId: app.application_id, year: t.year_no });
  res.json(staged.planView(getApp(app.application_id)));
});

// ---------- RE-SCORE (when AI service was down) ----------
router.post("/:id/rescore", requireRole("lender", "admin"), async (req, res) => {
  let app = getApp(req.params.id);
  if (!app) return res.status(404).json({ error: "Application not found" });
  if (app.ml_status === "OK") return res.json({ application: present(app), note: "Already scored" });
  app = await scoreIfNeeded(app);
  if (app.ml_status !== "OK") return res.status(503).json({ error: "AI service still unavailable" });
  if (app.source === "platform" && chain.isReady()) await ledger.safeRecord(app.application_id, "RISK_SCORED", app.application_id);
  res.json({ application: present(app) });
});

module.exports = router;
