// Email (staff login codes). Real delivery through any SMTP server - e.g. Gmail with an App Password - when SMTP_USER/SMTP_PASS are set;
// otherwise the message is only recorded in the in-app inbox (simulated), so the demo works with no setup.
const nodemailer = require("nodemailer");
const { db, log } = require("../database");

const configured = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
const isDemoAddress = (a) => /@demo\.finchain\.io$/i.test(String(a || "")); // synthetic seed accounts have no real inbox: show their code on screen
let transport;
const tx = () => (transport ||= nodemailer.createTransport({ host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT || 465), secure: (process.env.SMTP_PORT || "465") === "465",
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }));

async function send({ to, subject, text, kind = "EMAIL_OTP", userId = null, memberId = null }) {
  let status = "SIMULATED", provider = "simulated";
  if (configured() && !isDemoAddress(to)) {
    try { await tx().sendMail({ from: process.env.MAIL_FROM || `FinChain Forge <${process.env.SMTP_USER}>`, to, subject, text }); status = "SENT"; provider = "smtp"; }
    catch (e) { status = "FAILED"; provider = "smtp"; console.error("[mail] send failed:", e.message); }
  }
  db.prepare("INSERT INTO sms_outbox (to_phone, member_id, user_id, kind, body, status, provider, created_at) VALUES (?,?,?,?,?,?,?,?)").run(to, memberId, userId, kind, `${subject} - ${text}`, status, provider, new Date().toISOString());
  log("system", "system", "EMAIL_" + status, { kind, to: String(to).replace(/(.).+(@.+)/, "$1***$2") });
  return { status, provider };
}

module.exports = { send, configured };
