const { db } = require("../database");

// Demo lending policy. Numbers are illustrative assumptions, NOT real bank rules.
const FOIR = 0.5; // total EMIs may use at most 50% of monthly income

const DOC = {
  ID: { label: "Identity proof (Aadhaar)", types: ["AADHAAR"] },
  INCOME: { label: "Income proof (salary slip or bank statement)", types: ["SALARY_SLIP", "BANK_STATEMENT"] },
  FEE: { label: "Fee structure / admission letter", types: ["FEE_STRUCTURE"] },
  QUOTE: { label: "Quotation / estimate from the vendor, dealer or contractor", types: ["QUOTATION"] },
  MEDICAL: { label: "Hospital estimate or medical bill", types: ["MEDICAL_ESTIMATE"] },
  BUSINESS: { label: "Business proof (GST / registration / business bank statement)", types: ["BUSINESS_PROOF"] },
  DEBT: { label: "Statement of the existing loans being consolidated", types: ["DEBT_STATEMENT"] },
};

// credit_factor scales the credit-profile limit (riskier / unsecured purposes get less);
// abs_cap is the hard ceiling; no_doc_limit is the most you can borrow before the purpose documents are uploaded.
const POLICY = {
  "Education":          { docs: [DOC.ID, DOC.INCOME, DOC.FEE],      max_tenure: 60, credit_factor: 1,   abs_cap: 2500000, no_doc_limit: 50000,  note: "Fee structure is required. The loan is paid out year by year against fee receipts; the next year unlocks after the previous year payment bill is verified." },
  "Home Renovation":    { docs: [DOC.ID, DOC.INCOME, DOC.QUOTE],    max_tenure: 60, credit_factor: 1,   abs_cap: 1500000, no_doc_limit: 50000,  note: "Contractor quotation required." },
  "Vehicle Purchase":   { docs: [DOC.ID, DOC.INCOME, DOC.QUOTE],    max_tenure: 60, credit_factor: 0.8, abs_cap: 1500000, no_doc_limit: 50000,  note: "Dealer quotation required; limit is 80% of the normal credit limit (margin money)." },
  "Business Expansion": { docs: [DOC.ID, DOC.INCOME, DOC.BUSINESS], max_tenure: 48, credit_factor: 1,   abs_cap: 3000000, no_doc_limit: 50000,  note: "Business proof required." },
  "Medical Emergency":  { docs: [DOC.ID, DOC.INCOME, DOC.MEDICAL], max_tenure: 36, credit_factor: 1,   abs_cap: 1000000, no_doc_limit: 100000, note: "Higher no-document limit for emergencies; hospital estimate raises it." },
  "Wedding":            { docs: [DOC.ID, DOC.INCOME, DOC.QUOTE],    max_tenure: 36, credit_factor: 0.5, abs_cap: 500000,  no_doc_limit: 50000,  note: "Consumption loan: half the normal credit limit." },
  "Debt Consolidation": { docs: [DOC.ID, DOC.INCOME, DOC.DEBT],     max_tenure: 48, credit_factor: 0.8, abs_cap: 2000000, no_doc_limit: 50000,  note: "Cannot exceed your outstanding debt on the CIBIL report." },
  "Personal":           { docs: [DOC.ID, DOC.INCOME],               max_tenure: 36, credit_factor: 0.5, abs_cap: 300000,  no_doc_limit: 50000,  note: "Unsecured: half the normal credit limit, short tenure." },
};

const BASE_RATE = { "Education": 9.5, "Home Renovation": 10.5, "Vehicle Purchase": 11, "Business Expansion": 13, "Medical Emergency": 12, "Wedding": 14, "Debt Consolidation": 12.5, "Personal": 15 };
const rateFor = (purpose, cibil) => +((BASE_RATE[purpose] ?? 15) + (cibil >= 750 ? 0 : cibil >= 700 ? 1 : cibil >= 650 ? 2 : cibil >= 600 ? 3 : 4.5)).toFixed(2);
const annuity = (rate, n) => { const r = rate / 1200; return r === 0 ? n : (1 - Math.pow(1 + r, -n)) / r; };
const emiWithInterest = (principal, rate, n) => Math.round(principal / annuity(rate, n));
const incomeMultiple = (s) => (s >= 750 ? 4 : s >= 700 ? 3 : s >= 650 ? 2 : s >= 600 ? 1 : 0.5);
const inr = (n) => "₹" + Math.round(n).toLocaleString("en-IN");

function policyFor(purpose) { return POLICY[purpose] ? { purpose, ...POLICY[purpose] } : { purpose: "Personal", ...POLICY.Personal }; }

function publicPolicy() {
  return Object.entries(POLICY).map(([purpose, p]) => ({ purpose, max_tenure: p.max_tenure, abs_cap: p.abs_cap, credit_factor: p.credit_factor, no_doc_limit: p.no_doc_limit, documents: p.docs.map((d) => d.label), note: p.note }));
}

function evaluate(memberId, { amount, tenure, purpose, annual: annualOv, cibil: cibilOv, assumeDocs = false }) {
  const pol = policyFor(purpose);
  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(memberId);
  const c = db.prepare("SELECT * FROM cibil_scores WHERE member_id=?").get(memberId);
  const t = db.prepare("SELECT AVG(emi_payments) emi, SUM(bounced_cheques) bc FROM transactions WHERE member_id=?").get(memberId);
  const existingEmi = Math.round(t.emi || 0);
  const annual = annualOv ?? m.annual_income, income = annualOv != null ? Math.round(annualOv / 12) : m.monthly_income;
  c.cibil_score = cibilOv ?? c.cibil_score;
  const checks = [];

  const tenureOk = tenure <= pol.max_tenure;
  checks.push({ name: `${pol.purpose} policy`, detail: `${pol.note} Max tenure ${pol.max_tenure} months; hard ceiling ${inr(pol.abs_cap)}.${tenureOk ? "" : ` You chose ${tenure} months - too long for this purpose.`}`, limit: pol.abs_cap });

  const emiCap = Math.max(0, Math.min(FOIR * income - existingEmi, income - m.monthly_expenses - existingEmi));
  const effTenure = Math.min(tenure, pol.max_tenure);
  const rate = rateFor(pol.purpose, c.cibil_score);
  const byEmi = Math.floor(emiCap * annuity(rate, effTenure));
  checks.push({ name: "Monthly repayment capacity", detail: `Income ${inr(income)} - expenses ${inr(m.monthly_expenses)} - existing EMIs ${inr(existingEmi)}; EMIs capped at ${FOIR * 100}% of income → spare EMI room ${inr(emiCap)}/month; at ${rate}% interest over ${effTenure} months that supports a principal of ${inr(emiCap * annuity(rate, effTenure))}`, limit: byEmi });

  let mult = incomeMultiple(c.cibil_score), why = `CIBIL ${c.cibil_score} allows ${mult}× annual income`;
  if (c.past_defaults > 0) { mult /= 2; why += `; halved for ${c.past_defaults} past default(s)`; }
  if ((t.bc || 0) > 2) { mult /= 2; why += `; halved for ${t.bc} bounced cheques`; }
  const byCredit = Math.floor(annual * mult * pol.credit_factor);
  checks.push({ name: "Credit profile", detail: `${why} → ${mult}× ${inr(annual)}${pol.credit_factor !== 1 ? ` × purpose factor ${pol.credit_factor}` : ""}`, limit: byCredit });

  const limits = [byEmi, byCredit, pol.abs_cap];
  if (pol.purpose === "Debt Consolidation") { const od = Math.round(c.outstanding_debt || 0); limits.push(od); checks.push({ name: "Debt to consolidate", detail: `Outstanding debt on CIBIL report is ${inr(od)}; you cannot borrow more than you owe`, limit: od }); }
  let max = Math.min(...limits);

  const have = new Set(db.prepare("SELECT DISTINCT doc_type FROM documents WHERE member_id=?").all(memberId).map((d) => d.doc_type));
  const missing = assumeDocs ? [] : pol.docs.filter((d) => !d.types.some((x) => have.has(x)));
  if (missing.length) {
    max = Math.min(max, pol.no_doc_limit);
    checks.push({ name: "Documents", detail: `Missing: ${missing.map((x) => x.label).join("; ")}. Until uploaded, the limit is ${inr(pol.no_doc_limit)}`, limit: pol.no_doc_limit, missing: missing.map((x) => x.label) });
  } else checks.push({ name: "Documents", detail: "All documents required for this purpose are on file", limit: null, missing: [] });

  max = Math.max(0, Math.floor(max / 1000) * 1000);
  const amountOk = amount == null ? null : amount <= max;
  const within = amount == null ? null : amountOk && tenureOk;
  const reason = !tenureOk ? `${tenure} months is above the ${pol.max_tenure}-month maximum for ${pol.purpose}` : null;
  return {
    member_id: memberId, purpose: pol.purpose, tenure, max_tenure: pol.max_tenure, tenure_ok: tenureOk, requested_amount: amount ?? null, max_eligible_amount: max,
    within_range: within, verdict: within == null ? "INFO" : within ? "WITHIN_RANGE" : "ABOVE_RANGE", proposed_emi: amount ? Math.round(amount / tenure) : null, interest_rate: rate,
    emi_with_interest: amount ? emiWithInterest(amount, rate, tenure) : null, total_repayable: amount ? emiWithInterest(amount, rate, tenure) * tenure : null,
    total_interest: amount ? emiWithInterest(amount, rate, tenure) * tenure - amount : null,
    existing_emi: existingEmi, monthly_income: income,
    affordable: amount ? existingEmi + emiWithInterest(amount, rate, tenure) <= FOIR * income && income - m.monthly_expenses - existingEmi - emiWithInterest(amount, rate, tenure) >= 0 : null,
    spare_emi_room: Math.round(emiCap), checks, missing_documents: missing.map((x) => x.label), required_documents: pol.docs.map((d) => d.label),
    summary: within == null ? `For ${pol.purpose} you are eligible for up to ${inr(max)}`
      : within ? `${inr(amount)} for ${pol.purpose} is within your eligible limit of ${inr(max)}`
      : reason || `${inr(amount)} is above your ${pol.purpose} limit of ${inr(max)}${missing.length ? " (upload the missing documents to raise it)" : ""}`,
  };
}
const AADHAAR_RE = /^(\d{4}-?){2}\d{4}$|^X{4}-?X{4}-?\d{4}$/i, PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
function estimate(memberId, { annual_income, cibil_score, aadhaar, pan, tenure }) {
  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(memberId);
  const norm = (x) => String(x || "").toUpperCase().replace(/\s/g, "");
  const a = norm(aadhaar), p = norm(pan);
  const last4 = (x) => x.replace(/-/g, "").slice(-4);
  const identity = [
    { check: "Aadhaar format valid", ok: AADHAAR_RE.test(a) },
    { check: "PAN format valid", ok: PAN_RE.test(p) },
    { check: "Aadhaar matches your registered record", ok: AADHAAR_RE.test(a) && last4(a) === last4(norm(m.masked_aadhaar)) },
    { check: "PAN matches your registered record", ok: p === norm(m.masked_pan) },
  ];
  const identity_ok = identity.every((x) => x.ok);
  const annual = Number(annual_income), cibil = Number(cibil_score);
  const inputsOk = annual > 0 && cibil >= 300 && cibil <= 900;
  const ten = Number(tenure) || 36;
  const rows = Object.keys(POLICY).map((purpose) => {
    const t = Math.min(ten, POLICY[purpose].max_tenure);
    if (!identity_ok || !inputsOk) return { purpose, tenure: t, max_now: 0, max_with_documents: 0 };
    const now = evaluate(memberId, { amount: null, tenure: t, purpose, annual, cibil });
    const full = evaluate(memberId, { amount: null, tenure: t, purpose, annual, cibil, assumeDocs: true });
    return { purpose, tenure: t, max_now: now.max_eligible_amount, max_with_documents: full.max_eligible_amount, missing_documents: now.missing_documents,
      binding: full.checks.filter((c) => c.limit != null && c.name !== "Documents").sort((x, y) => x.limit - y.limit)[0]?.name };
  });
  const best = rows.reduce((b, r) => (r.max_with_documents > b.max_with_documents ? r : b), rows[0]);
  return { identity, identity_ok, inputs_ok: inputsOk, annual_income: annual, cibil_score: cibil, tenure: ten, rows, best_purpose: best.purpose, best_amount: best.max_with_documents,
    explain: inputsOk ? `Credit limit = annual income ${inr(annual)} × ${incomeMultiple(cibil)} (CIBIL ${cibil}${(db.prepare("SELECT past_defaults d FROM cibil_scores WHERE member_id=?").get(memberId).d > 0) ? ", halved for a past default" : ""}) × purpose factor, capped by EMI capacity and the purpose ceiling` : "Enter a valid income and a CIBIL score between 300 and 900" };
}
module.exports = { rateFor, annuity, emiWithInterest, FOIR, estimate, evaluate, publicPolicy, POLICY };
