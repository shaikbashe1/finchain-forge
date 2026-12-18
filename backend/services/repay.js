// One place that moves a repayment through the smart contract + ledger (used by the repay route and by QR payments)
const { db, log } = require("../database");
const chain = require("./blockchain");
const ledger = require("./ledger");
const staged = require("./staged");

/** Applies `amount` to the loan. Throws (with the contract's revert reason) if the chain refuses; nothing is recorded in that case. */
async function applyRepayment(app, amount, actor) {
  const m = db.prepare("SELECT wallet_address FROM members WHERE member_id=?").get(app.member_id);
  await ledger.ensureAnchored(app.application_id);
  let tx, loan;
  if (app.staged) {
    // each year is its own on-chain loan: allocate the payment to the oldest paid-out year first
    const paid = staged.tranchesOf(app.application_id).filter((t) => t.disbursed_amount);
    if (!paid.length) throw Object.assign(new Error("Loan not disbursed"), { status: 409 });
    const keyOf = (t) => `${app.application_id}-Y${t.year_no}`;
    const open = [];
    for (const t of paid) { const l = await chain.getLoan(keyOf(t)); if (l.remaining > 0) open.push({ key: keyOf(t), remaining: l.remaining }); }
    const totalRemaining = open.reduce((a, x) => a + x.remaining, 0);
    // reject an overpayment BEFORE moving any money: this single call reverts on-chain with the contract's own reason
    if (amount > totalRemaining) await chain.repay(open[0]?.key || keyOf(paid[paid.length - 1]), amount);
    let left = amount; const remainingAll = totalRemaining - amount;
    for (const o of open) { const part = Math.min(left, o.remaining); if (part > 0) { tx = await chain.repay(o.key, part); left -= part; } }
    const allOut = staged.tranchesOf(app.application_id).every((t) => t.disbursed_amount);
    loan = { remaining: remainingAll, done: allOut && remainingAll === 0 };
  } else {
    await chain.syncLoan(app, m.wallet_address);
    tx = await chain.repay(app.application_id, amount);   // contract enforces: disbursed? remaining balance? authorised?
    loan = await chain.getLoan(app.application_id); loan.done = loan.remaining === 0;
  }
  const repaid = (app.repaid_amount || 0) + amount;
  const rid = db.prepare("INSERT INTO repayments (application_id, amount, remaining_after, paid_at, paid_by, tx_hash) VALUES (?,?,?,?,?,?)")
    .run(app.application_id, amount, loan.remaining, new Date().toISOString(), actor.name, tx.txHash).lastInsertRowid;
  db.prepare("UPDATE loan_applications SET repaid_amount=?, status=? WHERE application_id=?").run(repaid, loan.done ? "REPAID" : "DISBURSED", app.application_id);
  const ev = await ledger.record(app.application_id, "REPAYMENT", rid);
  await require("./partner").onRepayment(rid); // 10% of the lender's profit goes to the admin
  require("./notify").onRepayment(rid).catch((e) => console.error("[notify]", e.message)); // email in the background; the payment never waits for it
  log(actor.email || actor.sub, actor.role, "REPAYMENT", { appId: app.application_id, amount, remaining: loan.remaining });
  return { rid, loan, tx, ev };
}

/** Default instalment for a loan */
const defaultEmi = (app) => app.emi_with_interest ? Math.round(app.emi_with_interest) : Math.round((app.approved_amount || app.requested_amount) / app.requested_tenure_months);

module.exports = { applyRepayment, defaultEmi };
