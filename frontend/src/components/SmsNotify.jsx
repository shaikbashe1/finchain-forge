import { useState } from "react";
import { api, inr } from "../api.js";
import { ErrorBox } from "./ui.jsx";

/** Lender: send the "amount credited" SMS to the borrower's mobile (counts against the free SMS quota once the loan is paid out) */
export default function SmsNotify({ appId, status }) {
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const paidOut = status === "DISBURSED";
  async function send() {
    setBusy(true); setErr(""); setRes(null);
    try { setRes(await api.post("/sms/credit", { application_id: appId })); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="rounded-lg border border-slate-200 p-4" aria-label="SMS to borrower">
      <h4 className="mb-1 text-sm font-bold">📱 SMS to the borrower</h4>
      <p className="mb-3 text-xs text-slate-500">{paidOut ? "The loan is paid out: this sends “amount credited” to the borrower's mobile." : "The loan is approved but not paid out yet: this sends an approval notice. Disburse it to send the “credited” message."}</p>
      <button className="btn-primary" disabled={busy} onClick={send}>{busy ? "Sending…" : paidOut ? "Send “credited” SMS" : "Send approval SMS"}</button>
      <ErrorBox error={err} />
      {res && (
        <div className={`mt-3 rounded-lg border p-3 text-sm ${res.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
          {res.ok ? <>✓ {res.kind === "CREDITED" ? `“${inr(res.amount)} credited”` : "Approval notice"} {res.provider === "simulated" ? "recorded (simulated)" : "sent"} to <b className="font-mono">{res.to}</b></> : <>✗ {res.error || "SMS was not sent"}</>}
          <div className="mt-1 text-xs">SMS used {res.quota.used}/{res.quota.limit} · mode {res.quota.mode}{res.provider === "simulated" && " · open “SMS inbox” to see the message"}</div>
        </div>
      )}
    </div>
  );
}
