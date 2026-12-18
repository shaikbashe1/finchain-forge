// Lender partnership rules: minimum deposit, 10% admin share of the lender's profit, balance statement (all money is simulated)
const { db } = require("../database");
const ledger = require("./ledger");

const MIN_DEPOSIT = 1000000;   // ₹10,00,000
const SEED_DEPOSIT = 5000000;  // demo lending pool, large enough to cover the loans already paid out in the demo data
const ADMIN_SHARE = 0.10;      // 10% of the lender's profit (interest)
const round2 = (n) => Math.round(n * 100) / 100;

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lender_partners (user_id INTEGER PRIMARY KEY, company TEXT, company_email TEXT, email_verified INTEGER DEFAULT 0,
      id_card_cid TEXT, photo_cid TEXT, face_checked INTEGER DEFAULT 0, lat REAL, lon REAL, voice_cid TEXT, thumb_ok INTEGER DEFAULT 0,
      share_accepted INTEGER DEFAULT 0, status TEXT DEFAULT 'DRAFT', admin_note TEXT, decided_by TEXT, decided_at TEXT, auditor_by TEXT, auditor_at TEXT);
    CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_key TEXT, purpose TEXT, application_id TEXT, method TEXT, label TEXT,
      amount REAL, code TEXT, tries INTEGER DEFAULT 0, status TEXT, created_at TEXT, paid_at TEXT);
    CREATE TABLE IF NOT EXISTS profit_shares (repayment_id INTEGER PRIMARY KEY, application_id TEXT, amount REAL, profit REAL, admin_share REAL, created_at TEXT);`);
  if (!db.prepare("PRAGMA table_info(lender_partners)").all().some((c) => c.name === "deposit_from")) db.exec("ALTER TABLE lender_partners ADD COLUMN deposit_from TEXT");
  // the built-in demo lender starts as an already verified partner so the existing demo flow keeps working
  const lender = db.prepare("SELECT id FROM users WHERE email='lender@demo.finchain.io'").get();
  if (lender && !db.prepare("SELECT 1 FROM lender_partners WHERE user_id=?").get(lender.id)) {
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO lender_partners (user_id, company, company_email, email_verified, share_accepted, status, admin_note, decided_by, decided_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(lender.id, "FinChain Demo Capital", "lender@demo.finchain.io", 1, 1, "APPROVED", "Seeded demo partner", "system", now);
    db.prepare("INSERT INTO payments (user_key, purpose, method, label, amount, status, created_at, paid_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(String(lender.id), "DEPOSIT", "SEED", "Seeded demo deposit", SEED_DEPOSIT, "PAID", now, now);
  }
  db.prepare("UPDATE payments SET amount=? WHERE method='SEED'").run(SEED_DEPOSIT);
  for (const r of db.prepare("SELECT r.* FROM repayments r JOIN loan_applications a ON a.application_id=r.application_id WHERE a.source='platform' AND r.id NOT IN (SELECT repayment_id FROM profit_shares)").all()) addShare(r);
}

/** Interest part of a repayment, split so the admin gets ADMIN_SHARE of it. */
function addShare(r) {
  const a = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(r.application_id);
  const principal = a.approved_amount || a.requested_amount;
  const ratio = a.total_repayable > principal ? (a.total_repayable - principal) / a.total_repayable : 0;
  const profit = round2(r.amount * ratio), share = round2(profit * ADMIN_SHARE);
  db.prepare("INSERT OR IGNORE INTO profit_shares (repayment_id, application_id, amount, profit, admin_share, created_at) VALUES (?,?,?,?,?,?)")
    .run(r.id, r.application_id, r.amount, profit, share, r.paid_at);
  return { repayment_id: r.id, application_id: r.application_id, profit, admin_share: share };
}
async function onRepayment(repaymentId) {
  const r = db.prepare("SELECT * FROM repayments WHERE id=?").get(repaymentId);
  const s = addShare(r);
  if (s.admin_share > 0) await ledger.safeRecord(r.application_id, "CUSTOM", `SHARE-${r.id}`, s);
}

const partnerOf = (userId) => db.prepare("SELECT * FROM lender_partners WHERE user_id=?").get(userId);
const depositsOf = (userId) => db.prepare("SELECT IFNULL(SUM(amount),0) s FROM payments WHERE user_key=? AND purpose='DEPOSIT' AND status='PAID' AND paid_at > ?").get(String(userId), partnerOf(userId)?.deposit_from || "").s; // after a restart, only new deposits count

/** Middleware: a lender may decide or disburse only as a verified partner. Admin is not affected. */
function requirePartner(req, res, next) {
  if (req.user.role !== "lender") {
    // once the lender has asked to leave, nobody may pay out their money
    const s = db.prepare("SELECT status FROM lender_partners").all().map((r) => r.status);
    if (s.some((x) => x.startsWith("EXIT")) && !s.includes("APPROVED")) return res.status(403).json({ error: "The lender is leaving the platform, so no new loans can be approved or paid out." });
    return next();
  }
  const u = db.prepare("SELECT id FROM users WHERE email=?").get(req.user.email);
  if (u && partnerOf(u.id)?.status === "APPROVED") return next();
  res.status(403).json({ error: "Complete Lender partnership verification (company email, ID card, ₹10,00,000 deposit) and get Admin approval first." });
}

/** Money in and out of the lending pool, built from the records so it always matches them. */
function statement() {
  const rows = [];
  for (const p of db.prepare("SELECT * FROM payments WHERE purpose='DEPOSIT' AND status='PAID'").all()) rows.push({ date: p.paid_at, type: "Deposit", detail: p.label, credit: p.amount, debit: 0 });
  for (const a of db.prepare("SELECT application_id, disbursed_amount, disbursed_at FROM loan_applications WHERE source='platform' AND disbursed_amount>0").all())
    rows.push({ date: a.disbursed_at, type: "Loan paid out", detail: a.application_id, credit: 0, debit: a.disbursed_amount });
  for (const s of db.prepare("SELECT * FROM profit_shares").all()) {
    rows.push({ date: s.created_at, type: "Repayment received", detail: `${s.application_id} (profit ₹${s.profit})`, credit: s.amount, debit: 0 });
    if (s.admin_share > 0) rows.push({ date: s.created_at, type: "Admin share (10% of profit)", detail: s.application_id, credit: 0, debit: s.admin_share });
  }
  for (const p of db.prepare("SELECT * FROM payments WHERE purpose='WITHDRAW' AND status='PAID'").all()) rows.push({ date: p.paid_at, type: "Returned to lender", detail: p.label, credit: 0, debit: p.amount });
  for (const t of db.prepare("SELECT t.amount, t.created_at, m.full_name name FROM wallet_transfers t JOIN members m ON m.member_id=t.from_member").all())
    rows.push({ date: t.created_at, type: "QR payment received", detail: t.name, credit: t.amount, debit: 0 });
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let bal = 0; for (const r of rows) { bal = round2(bal + r.credit - r.debit); r.balance = bal; }
  const sum = (f) => round2(rows.reduce((t, r) => t + f(r), 0));
  const tot = db.prepare("SELECT IFNULL(SUM(profit),0) profit, IFNULL(SUM(admin_share),0) share FROM profit_shares").get();
  return { available: bal, deposited: sum((r) => (r.type === "Deposit" ? r.credit : 0)), lent: sum((r) => (r.type === "Loan paid out" ? r.debit : 0)),
    repaid: sum((r) => (r.type === "Repayment received" ? r.credit : 0)), qr_received: sum((r) => (r.type === "QR payment received" ? r.credit : 0)), returned: sum((r) => (r.type === "Returned to lender" ? r.debit : 0)), profit: round2(tot.profit), admin_share: round2(tot.share), entries: rows.reverse() };
}

/** Every borrower who applied here: approval state, what was given, paid back, still pending and left in their account. */
function borrowers(memberId = null) {
  const due = "MAX(IFNULL(a.total_repayable, a.disbursed_amount), a.disbursed_amount)";
  const given = "a.disbursed_amount>0";
  const rows = db.prepare(`SELECT a.member_id, m.full_name name, COUNT(*) loans,
      SUM(a.status='PENDING') waiting, SUM(a.status IN ('APPROVED','APPROVED_WITH_CONDITIONS','DISBURSED','REPAID')) approved, SUM(a.status='REJECTED') rejected,
      SUM(CASE WHEN ${given} THEN a.disbursed_amount ELSE 0 END) given,
      SUM(CASE WHEN ${given} THEN ${due} ELSE 0 END) total, SUM(IFNULL(a.repaid_amount,0)) paid,
      SUM(CASE WHEN ${given} THEN MAX(${due} - IFNULL(a.repaid_amount,0), 0) ELSE 0 END) pending
    FROM loan_applications a JOIN members m ON m.member_id=a.member_id
    WHERE a.source='platform' ${memberId ? "AND a.member_id=?" : ""} GROUP BY a.member_id ORDER BY waiting DESC, pending DESC`).all(...(memberId ? [memberId] : []));
  const spent = db.prepare("SELECT IFNULL(SUM(amount),0) s FROM wallet_transfers WHERE from_member=?");
  const share = db.prepare("SELECT IFNULL(SUM(p.admin_share),0) s FROM profit_shares p JOIN loan_applications a ON a.application_id=p.application_id WHERE a.member_id=?");
  return rows.map((r) => {
    const qr = spent.get(r.member_id).s;
    // QR payments are not tied to one loan: they reduce what the borrower owes in total; anything extra is an advance
    return { ...r, total: round2(r.total), paid: round2(r.paid + qr), pending: round2(Math.max(0, r.pending - qr)), advance: round2(Math.max(0, qr - r.pending)), qr_paid: qr, available: round2(Math.max(0, r.given - r.paid - qr)), admin_share: round2(share.get(r.member_id).s) };
  });
}
function overview() {
  const b = borrowers(), s = statement();
  return { borrowers: b, credited_users: b.filter((x) => x.given > 0).length, share_users: b.filter((x) => x.admin_share > 0).length, pending: round2(b.reduce((t, x) => t + x.pending, 0)), deposited: s.deposited, returned: s.returned, available: s.available, admin_share: s.admin_share };
}

/** One borrower's money history: loans received, repayments and QR payments, newest first. */
function history(memberId) {
  const rows = [];
  for (const a of db.prepare("SELECT application_id, disbursed_amount, disbursed_at FROM loan_applications WHERE source='platform' AND member_id=? AND disbursed_amount>0").all(memberId))
    rows.push({ date: a.disbursed_at, type: "Loan received", detail: a.application_id, in: a.disbursed_amount, out: 0 });
  for (const r of db.prepare("SELECT r.paid_at, r.application_id, r.amount FROM repayments r JOIN loan_applications a ON a.application_id=r.application_id WHERE a.source='platform' AND a.member_id=?").all(memberId))
    rows.push({ date: r.paid_at, type: "Loan repayment", detail: r.application_id, in: 0, out: r.amount });
  for (const t of db.prepare("SELECT amount, created_at FROM wallet_transfers WHERE from_member=?").all(memberId))
    rows.push({ date: t.created_at, type: "QR payment", detail: "Paid to FinChain (Admin and Lender)", in: 0, out: t.amount });
  return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** Everything about one borrower's loans here. */
function borrowerDetail(memberId) {
  const summary = borrowers(memberId)[0];
  if (!summary) return null;
  const loans = db.prepare(`SELECT application_id, loan_purpose, status, application_date, requested_amount, approved_amount, decided_by, decided_at, decision_reason,
      disbursed_amount, disbursed_at, total_repayable, repaid_amount, ml_risk_level FROM loan_applications WHERE source='platform' AND member_id=? ORDER BY application_id DESC`).all(memberId)
    .map((a) => ({ ...a, pending: a.disbursed_amount ? round2(Math.max(0, Math.max(a.total_repayable || 0, a.disbursed_amount) - (a.repaid_amount || 0))) : 0 }));
  return { summary, loans, history: history(memberId) };
}

module.exports = { history, borrowerDetail, borrowers, overview, MIN_DEPOSIT, ADMIN_SHARE, migrate, onRepayment, partnerOf, depositsOf, requirePartner, statement };
