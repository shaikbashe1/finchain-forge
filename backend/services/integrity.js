// SHA-256 hashing, hash chain, canonical records and tamper detection helpers
const crypto = require("crypto");
const { stable } = require("./identity");

const ZERO = "0x" + "0".repeat(64);
const sha256Hex = (data) => crypto.createHash("sha256").update(data).digest("hex");
const hashObject = (obj) => "0x" + sha256Hex(stable(obj));
const chainHash = (prev, dataHash) => "0x" + sha256Hex((prev || ZERO) + dataHash);

const APP_FIELDS = {
  APPLICATION_SUBMITTED: ["application_id", "member_id", "loan_purpose", "requested_amount", "requested_tenure_months", "monthly_income", "cibil_score", "application_date"],
  RISK_SCORED: ["application_id", "risk_level", "confidence"],
  LENDER_DECISION: ["application_id", "decision", "approved_amount", "decision_reason", "decided_by"],
  DISBURSEMENT: ["application_id", "disbursed_amount", "disbursed_at"],
};

/** Rebuild, from the CURRENT database state, the exact object that was hashed when the event was recorded. */
function canonicalFor(db, ev) {
  const t = ev.event_type;
  if (APP_FIELDS[t]) {
    const row = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(ev.ref_id);
    if (!row) return null;
    // Lifecycle status moves on (DISBURSED, REPAID) after the decision, so hash the stable decision outcome instead.
    row.decision = row.status === "REJECTED" ? "REJECTED" : row.status === "PENDING" ? "PENDING"
      : row.approved_amount != null && row.approved_amount < row.requested_amount ? "APPROVED_WITH_CONDITIONS" : "APPROVED";
    const o = { event: t };
    for (const f of APP_FIELDS[t]) o[f] = row[f] ?? null;
    return o;
  }
  if (t === "TRANCHE_DISBURSED") {
    const r = db.prepare("SELECT * FROM loan_tranches WHERE id=?").get(Number(ev.ref_id));
    return r ? { event: t, id: r.id, application_id: r.application_id, year_no: r.year_no, disbursed_amount: r.disbursed_amount, disbursed_at: r.disbursed_at } : null;
  }
  if (t === "REPAYMENT") {
    const r = db.prepare("SELECT * FROM repayments WHERE id=?").get(Number(ev.ref_id));
    return r ? { event: t, id: r.id, application_id: r.application_id, amount: r.amount, remaining_after: r.remaining_after, paid_at: r.paid_at } : null;
  }
  if (t === "DOCUMENT_UPLOADED") {
    const d = db.prepare("SELECT * FROM documents WHERE id=?").get(Number(ev.ref_id));
    return d ? { event: t, id: d.id, cid: d.cid, filename: d.filename, doc_type: d.doc_type, size: d.size, member_id: d.member_id, application_id: d.application_id } : null;
  }
  if (t === "MEMBER_REGISTERED") {
    const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(ev.ref_id);
    return m ? { event: t, member_id: m.member_id, full_name: m.full_name, date_of_birth: m.date_of_birth, masked_aadhaar: m.masked_aadhaar, masked_pan: m.masked_pan, annual_income: m.annual_income } : null;
  }
  if (t === "SIGNATURE_SAVED") {
    const h = db.prepare("SELECT * FROM member_signature_history WHERE id=?").get(Number(ev.ref_id));
    return h ? { event: t, id: h.id, member_id: h.member_id, image_sha256: sha256Hex(h.image), signed_at: h.signed_at } : null;
  }
  if (t === "CUSTOM") return ev.payload_json ? { event: t, payload: JSON.parse(ev.payload_json) } : null;
  return null;
}

module.exports = { sha256Hex, hashObject, chainHash, canonicalFor, ZERO, stable };
