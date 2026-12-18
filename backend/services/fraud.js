// Fraud signals computed live from the records (nothing is blocked here; Admin and Auditor are alerted)
const { db } = require("../database");
const kyc = require("./kyc");

function alerts() {
  const out = [];
  const add = (severity, type, subject, detail) => out.push({ severity, type, subject, detail });
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  for (const r of db.prepare(`SELECT actor, COUNT(*) n, MAX(ts) last FROM activity_log WHERE ts>? AND action IN ('LOGIN_FAILED','OTP_FAILED','STAFF_OTP_FAILED','FACE_FAILED','STAFF_GOOGLE_DENIED') GROUP BY actor HAVING n>=3`).all(since))
    add(r.n >= 5 ? "HIGH" : "MEDIUM", "Repeated failed logins", r.actor, `${r.n} failed attempts in 24 hours, last at ${r.last}`);
  for (const r of db.prepare("SELECT actor, detail, ts FROM activity_log WHERE action='FRAUD_ALERT' ORDER BY id DESC LIMIT 20").all()) add("HIGH", "Login blocked", r.actor, `${r.detail} at ${r.ts}`);
  for (const r of db.prepare("SELECT masked_aadhaar k, GROUP_CONCAT(member_id, ', ') ids, COUNT(*) n FROM members GROUP BY masked_aadhaar HAVING n>1 LIMIT 20").all())
    add("HIGH", "Duplicate Aadhaar", r.ids, `Same Aadhaar ${r.k} on ${r.n} accounts`);
  for (const r of db.prepare("SELECT cid, GROUP_CONCAT(DISTINCT member_id) ids, COUNT(DISTINCT member_id) n FROM documents GROUP BY cid HAVING n>1 LIMIT 20").all())
    add("HIGH", "Same document used by different people", r.ids, `Document ${r.cid.slice(0, 12)}…`);
  const faces = db.prepare("SELECT member_id, descriptor_json FROM face_templates").all().map((f) => ({ id: f.member_id, d: JSON.parse(f.descriptor_json) }));
  for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
    const dist = kyc.faceDistance(faces[i].d, faces[j].d);
    if (dist <= kyc.FACE_THRESHOLD) add("HIGH", "Same face on two accounts", `${faces[i].id}, ${faces[j].id}`, `Face distance ${dist.toFixed(2)}`);
  }
  return out.sort((a, b) => a.severity.localeCompare(b.severity));
}
module.exports = { alerts };
