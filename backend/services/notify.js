// Gmail messages after a repayment: the borrower sees what was deducted and what is left, the lender what arrived and what is pending
const { db } = require("../database");
const mail = require("./mail");

const inr = (n) => "Rs." + Math.round(n || 0).toLocaleString("en-IN");

async function onRepayment(repaymentId) {
  const r = db.prepare("SELECT * FROM repayments WHERE id=?").get(repaymentId);
  const a = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(r.application_id);
  if (a.source !== "platform") return;
  const partner = require("./partner");
  const m = db.prepare("SELECT member_id, full_name, email, google_email FROM members WHERE member_id=?").get(a.member_id);
  const b = partner.borrowers(a.member_id)[0];
  const loanLeft = Math.max(0, Math.max(a.total_repayable || 0, a.disbursed_amount || 0) - (a.repaid_amount || 0));
  const foot = "\n\nThis is synthetic demo money, not a real transaction.\n";
  await mail.send({ to: m.google_email || m.email, memberId: m.member_id, kind: "EMAIL_PAYMENT", subject: `${inr(r.amount)} paid for loan ${a.application_id}`,
    text: `Hello ${m.full_name},\n\nAmount deducted: ${inr(r.amount)}\nAvailable balance in your account: ${inr(b.available)}\nStill to pay on this loan: ${inr(loanLeft)}\nStill to pay on all loans: ${inr(b.pending)}${foot}` });
  const s = partner.statement();
  for (const u of db.prepare("SELECT id, name, email, notify_email FROM users WHERE role='lender'").all())
    await mail.send({ to: u.notify_email || u.email, userId: u.id, kind: "EMAIL_PAYMENT", subject: `${inr(r.amount)} received from ${m.full_name}`,
      text: `Hello ${u.name},\n\nAmount received: ${inr(r.amount)} from ${m.full_name} (${m.member_id}), loan ${a.application_id}\nTotal received from this borrower: ${inr(b.paid)}\nStill pending from this borrower: ${inr(b.pending)}\nYour available balance: ${inr(s.available)}${foot}` });
}
/** After the lender releases money: what was credited and what the borrower has to pay */
async function onCredit(appId, amount) {
  const a = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(appId);
  const m = db.prepare("SELECT member_id, full_name, email, google_email FROM members WHERE member_id=?").get(a.member_id);
  const b = require("./partner").borrowers(a.member_id)[0];
  const due = a.staged ? require("./staged").planView(a).monthly_rule.text
    : `Monthly instalment (EMI): ${inr(a.emi_with_interest || (a.approved_amount || a.requested_amount) / a.requested_tenure_months)} for ${a.requested_tenure_months} months.`;
  await mail.send({ to: m.google_email || m.email, memberId: m.member_id, kind: "EMAIL_PAYMENT", subject: `${inr(amount)} credited for loan ${appId}`,
    text: `Hello ${m.full_name},\n\n${inr(amount)} is credited to your account for loan ${appId}.\n\nWhat you have to pay: ${due}\nStill to pay on all loans: ${inr(b?.pending)}\nAvailable balance: ${inr(b?.available)}\n\nBefore you pay, the site may ask you to verify your face.\n\nThis is synthetic demo money, not a real transaction.\n` });
}
module.exports = { onRepayment, onCredit };
