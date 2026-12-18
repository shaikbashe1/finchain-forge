// SMS: every message is stored in sms_outbox (the in-app "SMS inbox"). With TWILIO_* keys set it is also sent for real,
// otherwise it is simulated. "Credit" messages share a free quota (default 10) - the same limit Firebase's free tier gives.
const { db, log } = require("../database");

const QUOTA = Number(process.env.SMS_FREE_QUOTA || 10);
const realProvider = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
const used = () => db.prepare("SELECT COUNT(*) c FROM sms_outbox WHERE kind='CREDIT' AND status IN ('SIMULATED','SENT')").get().c;
const quota = () => ({ limit: QUOTA, used: used(), remaining: Math.max(0, QUOTA - used()), mode: realProvider() ? "twilio" : "simulated" });

async function send({ to, body, kind = "INFO", memberId = null, userId = null }) {
  const counted = kind === "CREDIT";
  let status = "SIMULATED", provider = "simulated";
  if (counted && used() >= QUOTA) { status = "LIMIT_REACHED"; provider = "none"; }
  else if (realProvider()) {
    try {
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
      const phone = "+" + String(to).replace(/\D/g, "");
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ To: phone, From: process.env.TWILIO_FROM, Body: body }) });
      status = r.ok ? "SENT" : "FAILED"; provider = "twilio";
    } catch { status = "FAILED"; provider = "twilio"; }
  }
  const id = db.prepare("INSERT INTO sms_outbox (to_phone, member_id, user_id, kind, body, status, provider, created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(to, memberId, userId, kind, body, status, provider, new Date().toISOString()).lastInsertRowid;
  log("system", "system", "SMS_" + status, { id, kind, to: String(to).slice(0, 4) + "******" });
  return { id, status, provider, quota: quota() };
}

/** "Amount credited" SMS to a borrower when loan money reaches their wallet */
async function notifyCredit(memberId, amount, appId, note = "") {
  const m = db.prepare("SELECT phone, full_name FROM members WHERE member_id=?").get(memberId);
  if (!m?.phone) return null;
  return send({ to: m.phone, memberId, kind: "CREDIT", body: `FinChain: Rs.${Math.round(amount).toLocaleString("en-IN")} credited to your wallet for loan ${appId}${note ? " (" + note + ")" : ""}. Repay on time to build your score.` });
}

module.exports = { send, quota, QUOTA, notifyCredit };
