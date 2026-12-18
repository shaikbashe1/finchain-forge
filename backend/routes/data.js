// Member data + admin analytics
const express = require("express");
const { db } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const chain = require("../services/blockchain");

const router = express.Router();
router.use(["/me", "/members", "/admin"], authenticate);

const bools = (m) => ({ ...m, id_verified: !!m.id_verified, address_verified: !!m.address_verified, income_verified: !!m.income_verified });
const fraudSet = () => new Set(db.prepare("SELECT masked_aadhaar FROM members GROUP BY masked_aadhaar HAVING COUNT(*)>1").all().map((r) => r.masked_aadhaar));

function profile(id, hideWallet) {
  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(id);
  if (!m) return null;
  const fraud = fraudSet().has(m.masked_aadhaar);
  if (hideWallet) delete m.wallet_address;
  return {
    member: { ...bools(m), duplicate_aadhaar_flag: fraud },
    cibil: db.prepare("SELECT * FROM cibil_scores WHERE member_id=?").get(id),
    transactions: db.prepare("SELECT * FROM transactions WHERE member_id=? ORDER BY month").all(id),
    loan_history: db.prepare("SELECT * FROM loan_history WHERE member_id=? ORDER BY start_date DESC").all(id),
    applications: db.prepare(`SELECT application_id, loan_purpose, requested_amount, requested_tenure_months, approved_amount, status, risk_level, confidence, ml_risk_level, ml_confidence,
      application_date, agreement_cid, disbursed_amount, repaid_amount, decision_reason FROM loan_applications WHERE member_id=? ORDER BY created_at DESC, application_id DESC`).all(id),
  };
}

router.get("/me", requireRole("borrower"), (req, res) => {
  const p = profile(req.user.sub, true);
  p ? res.json(p) : res.status(404).json({ error: "Member not found" });
});

router.get("/members/:id", requireRole("lender", "admin", "auditor"), (req, res) => {
  const p = profile(req.params.id, false);
  p ? res.json(p) : res.status(404).json({ error: "Member not found" });
});

router.get("/members", requireRole("admin", "lender", "auditor"), (req, res) => {
  const q = `%${req.query.q || ""}%`, limit = Math.min(Number(req.query.limit) || 25, 500), offset = Number(req.query.offset) || 0;
  const w = `WHERE m.full_name LIKE @q OR m.member_id LIKE @q OR m.city LIKE @q OR m.email LIKE @q OR m.masked_aadhaar LIKE @q OR m.masked_pan LIKE @q`;
  const total = db.prepare(`SELECT COUNT(*) c FROM members m ${w}`).get({ q }).c;
  const fr = fraudSet();
  const rows = db.prepare(`SELECT m.member_id, m.full_name, m.age, m.city, m.employment_type, m.annual_income, m.masked_aadhaar, m.masked_pan, m.verification_status, m.created_via,
    m.wallet_address, c.cibil_score, c.score_category FROM members m LEFT JOIN cibil_scores c ON c.member_id=m.member_id ${w} ORDER BY m.member_id LIMIT ${limit} OFFSET ${offset}`).all({ q });
  res.json({ total, members: rows.map((r) => ({ ...r, duplicate_aadhaar_flag: fr.has(r.masked_aadhaar) })) });
});

router.get("/admin/stats", requireRole("admin", "lender", "auditor"), async (req, res) => {
  const one = (sql) => db.prepare(sql).get();
  const rows = (sql) => db.prepare(sql).all();
  const fr = rows("SELECT masked_aadhaar, GROUP_CONCAT(member_id) members, COUNT(*) n FROM members GROUP BY masked_aadhaar HAVING COUNT(*)>1");
  res.json({
    members: one("SELECT COUNT(*) c FROM members").c,
    applications: one("SELECT COUNT(*) c FROM loan_applications").c,
    pending: one("SELECT COUNT(*) c FROM loan_applications WHERE status='PENDING'").c,
    by_status: rows("SELECT status name, COUNT(*) value FROM loan_applications GROUP BY status"),
    risk_distribution: ["Low", "Medium", "High"].map((n) => ({ name: n, value: one(`SELECT COUNT(*) c FROM loan_applications WHERE risk_level='${n}'`).c })),
    total_requested: one("SELECT IFNULL(SUM(requested_amount),0) s FROM loan_applications").s,
    total_disbursed: one("SELECT IFNULL(SUM(disbursed_amount),0) s FROM loan_applications").s,
    total_repaid: one("SELECT IFNULL(SUM(repaid_amount),0) s FROM loan_applications").s,
    chain_events: one("SELECT COUNT(*) c FROM chain_events").c,
    documents: one("SELECT COUNT(*) c FROM documents").c,
    duplicate_aadhaar_groups: fr.map((f) => ({ aadhaar: f.masked_aadhaar, members: f.members.split(","), count: f.n })),
    blockchain: await chain.status(),
  });
});

router.get("/admin/chain-events", requireRole("admin", "auditor"), (req, res) => {
  const total = db.prepare("SELECT COUNT(*) c FROM chain_events").get().c;
  const events = db.prepare(`SELECT id, chain_key, idx, event_type, data_hash, tx_hash, block_number, block_ts, created_at
    FROM chain_events ORDER BY id DESC LIMIT ?`).all(Math.min(Number(req.query.limit) || 200, 500));
  res.json({ total, events });
});

router.get("/admin/documents", requireRole("admin", "auditor", "lender"), (req, res) => {
  const total = db.prepare("SELECT COUNT(*) c FROM documents").get().c;
  const documents = db.prepare(`SELECT d.id, d.cid, d.filename, d.doc_type, d.size, d.member_id, d.application_id, d.uploaded_at, m.full_name
    FROM documents d LEFT JOIN members m ON m.member_id = d.member_id ORDER BY d.id DESC LIMIT ?`).all(Math.min(Number(req.query.limit) || 300, 500));
  res.json({ total, documents });
});

router.get("/admin/activity", requireRole("admin", "auditor"), (req, res) => {
  res.json({ activity: db.prepare("SELECT * FROM activity_log ORDER BY id DESC LIMIT ?").all(Math.min(Number(req.query.limit) || 100, 500)) });
});

module.exports = router;
