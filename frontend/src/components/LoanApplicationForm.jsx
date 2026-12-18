import { useState } from "react";
import { api, inr } from "../api.js";
import { ErrorBox } from "./ui.jsx";

const PURPOSES = ["Education", "Medical Emergency", "Business Expansion", "Home Renovation", "Vehicle Purchase", "Wedding", "Personal", "Debt Consolidation"];
const TENURES = [6, 12, 18, 24, 36, 48, 60];

export default function LoanApplicationForm({ onDone }) {
  const [f, setF] = useState({ loan_purpose: "Education", requested_amount: 200000, requested_tenure_months: 24 });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const emi = Math.round(Number(f.requested_amount) / Number(f.requested_tenure_months)) || 0;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      onDone(await api.post("/loans/apply", { ...f, requested_amount: Number(f.requested_amount), requested_tenure_months: Number(f.requested_tenure_months) }));
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label" htmlFor="purpose">Purpose</label>
        <select id="purpose" className="input" value={f.loan_purpose} onChange={set("loan_purpose")}>{PURPOSES.map((p) => <option key={p}>{p}</option>)}</select>
      </div>
      <div>
        <label className="label" htmlFor="amount">Amount (₹)</label>
        <input id="amount" type="number" min="10000" max="10000000" step="1000" required className="input" value={f.requested_amount} onChange={set("requested_amount")} />
        <input type="range" min="10000" max="3000000" step="10000" className="mt-2 w-full accent-brand-600" aria-label="Amount slider" value={Math.min(f.requested_amount, 3000000)} onChange={set("requested_amount")} />
      </div>
      <div>
        <label className="label" htmlFor="tenure">Tenure</label>
        <select id="tenure" className="input" value={f.requested_tenure_months} onChange={set("requested_tenure_months")}>{TENURES.map((t) => <option key={t} value={t}>{t} months</option>)}</select>
      </div>
      <div className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">Estimated EMI (principal only): <b>{inr(emi)}</b> / month</div>
      <ErrorBox error={err} />
      <p className="text-xs text-slate-500">On submit: your data is scored by the AI model, hashed onto the blockchain, and a loan agreement is stored on IPFS.</p>
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Scoring & anchoring on-chain…" : "Submit application"}</button>
    </form>
  );
}
