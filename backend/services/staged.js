// Education loans: year-wise (staged) disbursement, repayment rule and the lender's approval checklist
const { db } = require("../database");
const elig = require("./eligibility");

const inr = (n) => "₹" + Math.round(n || 0).toLocaleString("en-IN");
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const STATUS_TEXT = { PLANNED: "Waiting for fee receipt", RECEIPT_SUBMITTED: "Fee receipt submitted - awaiting lender payout", DISBURSED: "Paid out - upload the fee payment bill", PROOF_SUBMITTED: "Payment bill submitted - awaiting lender check", COMPLETED: "Completed" };

const tranchesOf = (appId) => db.prepare("SELECT * FROM loan_tranches WHERE application_id=? ORDER BY year_no").all(appId);

function createPlan(app) {
  const fees = parse(app.fee_schedule_json) || [];
  const ins = db.prepare("INSERT OR IGNORE INTO loan_tranches (application_id, year_no, fee_amount, status) VALUES (?,?,?, 'PLANNED')");
  fees.forEach((f, i) => ins.run(app.application_id, i + 1, f));
}

/** Everything the borrower and lender need to see about the staged loan. */
function planView(app) {
  const sanction = app.approved_amount || app.requested_amount;
  const rate = app.interest_rate ?? 0;
  const tr = tranchesOf(app.application_id);
  const disbursed = tr.reduce((s, t) => s + (t.disbursed_amount || 0), 0);
  const emi = elig.emiWithInterest(sanction, rate, app.requested_tenure_months);
  const monthlyInterest = Math.round(disbursed * rate / 1200);
  const rows = tr.map((t, i) => {
    const prevDone = i === 0 || tr[i - 1].status === "COMPLETED";
    return { ...t, unlocked: prevDone, status_text: STATUS_TEXT[t.status] || t.status,
      payable_now: t.status === "RECEIPT_SUBMITTED" ? Math.max(0, Math.min(t.claimed_amount, t.fee_amount, sanction - disbursed)) : null,
      next_action: !prevDone ? `Locked until year ${t.year_no - 1} payment bill is verified` : STATUS_TEXT[t.status] };
  });
  const allPaid = tr.length > 0 && tr.every((t) => t.disbursed_amount);
  return {
    fee_schedule: parse(app.fee_schedule_json) || [], staged: !!app.staged, course_years: app.course_years, total_course_cost: app.total_course_cost, sanctioned_amount: sanction,
    interest_rate: rate, tenure_months: app.requested_tenure_months, emi_with_interest: emi, total_repayable: emi * app.requested_tenure_months,
    total_interest: emi * app.requested_tenure_months - sanction, disbursed_so_far: disbursed, remaining_to_disburse: Math.max(0, sanction - disbursed),
    monthly_rule: {
      during_study: monthlyInterest, full_emi: emi,
      text: `Pay at least ${inr(monthlyInterest)}/month (interest on the ${inr(disbursed)} paid out so far) while you study, and ${inr(emi)}/month (EMI at ${rate}% p.a. over ${app.requested_tenure_months} months) once the last year is paid out.`,
      current_due: allPaid ? emi : monthlyInterest,
    },
    tranches: rows,
  };
}

/** Every requirement the lender must see met before approving. blocking=false items are warnings. */
function checklist(app) {
  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(app.member_id);
  const e = elig.evaluate(app.member_id, { amount: app.requested_amount, tenure: app.requested_tenure_months, purpose: app.loan_purpose });
  const items = [];
  const add = (key, label, ok, detail, blocking = true) => items.push({ key, label, ok: !!ok, detail, blocking });

  add("identity", "Identity verified (Aadhaar + PAN)", m.id_verified && m.verification_status === "VERIFIED", m.id_verified ? "Aadhaar and PAN verified at login" : "Identity is not verified");
  add("address", "Live location matches the registered city", !!m.address_verified, m.address_verified ? "Live GPS capture matched the registered city" : "No matching live location capture yet (borrower should capture from the dashboard)", false);
  const vcall = db.prepare("SELECT status FROM video_calls WHERE application_id=? ORDER BY id DESC LIMIT 1").get(app.application_id);
  add("video", "Video KYC call completed with the borrower", vcall?.status === "COMPLETED", vcall ? (vcall.status === "COMPLETED" ? "Officer met the borrower on video and recorded a note" : "Call started - waiting to be completed") : "Not started: use the Video KYC panel", process.env.VIDEO_KYC_REQUIRED !== "false");
  add("range", "Amount is within the borrower's eligible range", e.within_range, e.summary);
  add("docs", `Required documents for ${app.loan_purpose} are on file`, e.missing_documents.length === 0, e.missing_documents.length ? `Missing: ${e.missing_documents.join("; ")}` : "All present");
  add("afford", "Borrower can afford the monthly payment (EMI incl. interest, ≤ 50% of income)", e.affordable,
    `${inr(e.emi_with_interest)}/month at ${e.interest_rate}% + existing ${inr(e.existing_emi)} = ${inr((e.emi_with_interest || 0) + e.existing_emi)} vs limit ${inr(elig.FOIR * e.monthly_income)} (50% of ${inr(e.monthly_income)}). Total repayable ${inr(e.total_repayable)} (interest ${inr(e.total_interest)}).`);
  if (app.staged) {
    const fees = parse(app.fee_schedule_json) || [];
    const sum = fees.reduce((a, b) => a + b, 0);
    add("schedule", "Year-wise fee schedule adds up to the requested amount", fees.length > 0 && sum === app.requested_amount, `${fees.map((f, i) => `Year ${i + 1}: ${inr(f)}`).join(", ")} = ${inr(sum)} (requested ${inr(app.requested_amount)})`);
  }
  add("ai", "AI risk assessment", app.ml_risk_level !== "High", app.ml_risk_level ? `${app.ml_risk_level} risk (${Math.round((app.ml_confidence || 0) * 100)}% confidence) - ${app.ml_risk_level === "High" ? "lender must write a reason to approve" : "no objection"}` : "Not scored", false);
  return { items, ok: items.filter((i) => i.blocking).every((i) => i.ok), eligibility: e };
}

module.exports = { createPlan, planView, checklist, tranchesOf };
