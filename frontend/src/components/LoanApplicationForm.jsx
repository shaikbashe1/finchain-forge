import { useEffect, useState } from "react";
import { api, inr } from "../api.js";
import { ErrorBox } from "./ui.jsx";

const PURPOSES = ["Education", "Medical Emergency", "Business Expansion", "Home Renovation", "Vehicle Purchase", "Wedding", "Personal", "Debt Consolidation"];
const TENURES = [6, 12, 18, 24, 36, 48, 60];

export default function LoanApplicationForm({ onDone }) {
  const [f, setF] = useState({ loan_purpose: "Education", requested_amount: 200000, requested_tenure_months: 24 });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const [years, setYears] = useState(4);
  const [fees, setFees] = useState([100000, 100000, 100000, 100000, 100000]);
  const isEdu = f.loan_purpose === "Education";
  const feeList = fees.slice(0, years).map((x) => Number(x) || 0);
  const total = isEdu ? feeList.reduce((a, b) => a + b, 0) : Number(f.requested_amount);
  const [el, setEl] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ amount: total, tenure: f.requested_tenure_months, purpose: f.loan_purpose });
      api.get(`/loans/eligibility?${q}`).then(setEl).catch(() => setEl(null));
    }, 300);
    return () => clearTimeout(t);
  }, [total, f.requested_tenure_months, f.loan_purpose]);
  useEffect(() => { if (el && Number(f.requested_tenure_months) > el.max_tenure) setF((x) => ({ ...x, requested_tenure_months: el.max_tenure })); }, [el]);
  const emi = el?.emi_with_interest ?? (Math.round(total / Number(f.requested_tenure_months)) || 0);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      onDone(await api.post("/loans/apply", { ...f, requested_amount: total, requested_tenure_months: Number(f.requested_tenure_months), ...(isEdu ? { fee_schedule: feeList } : {}) }));
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label" htmlFor="purpose">Purpose</label>
        <select id="purpose" className="input" value={f.loan_purpose} onChange={set("loan_purpose")}>{PURPOSES.map((p) => <option key={p}>{p}</option>)}</select>
      </div>
      {isEdu ? (
        <div className="space-y-3 rounded-lg border border-slate-200 p-3">
          <div className="text-sm font-semibold">Course fee, year by year</div>
          <div><label className="label" htmlFor="years">Course duration</label>
            <select id="years" className="input" value={years} onChange={(e) => setYears(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y} year{y > 1 ? "s" : ""}</option>)}</select></div>
          <div className="grid gap-2 sm:grid-cols-2">{Array.from({ length: years }, (_, i) => (
            <div key={i}><label className="label" htmlFor={`fee${i}`}>Year {i + 1} fee (₹)</label>
              <input id={`fee${i}`} type="number" min="1000" step="1000" required className="input" value={fees[i]} onChange={(e) => setFees(fees.map((x, k) => (k === i ? e.target.value : x)))} /></div>))}</div>
          <div className="rounded bg-slate-50 px-3 py-2 text-sm">Total course cost: <b>{inr(total)}</b></div>
          <p className="text-xs text-slate-500">The loan is paid out <b>one year at a time</b>. For each year you submit the college's fee receipt; the lender pays that amount; you then upload the payment bill, which unlocks the next year. Upload your fee structure / admission letter first (My documents).</p>
        </div>
      ) : (
      <div>
        <label className="label" htmlFor="amount">Amount (₹)</label>
        <input id="amount" type="number" min="10000" max="10000000" step="1000" required className="input" value={f.requested_amount} onChange={set("requested_amount")} />
        <input type="range" min="10000" max="3000000" step="10000" className="mt-2 w-full accent-brand-600" aria-label="Amount slider" value={Math.min(f.requested_amount, 3000000)} onChange={set("requested_amount")} />
      </div>
      )}
      <div>
        <label className="label" htmlFor="tenure">Tenure</label>
        <select id="tenure" className="input" value={f.requested_tenure_months} onChange={set("requested_tenure_months")}>{TENURES.filter((t) => !el || t <= el.max_tenure).map((t) => <option key={t} value={t}>{t} months</option>)}</select>
      </div>
      <div className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">
        {el ? <>Interest rate <b>{el.interest_rate}% p.a.</b> · EMI <b>{inr(emi)}</b>/month for {f.requested_tenure_months} months · total repayable <b>{inr(el.total_repayable)}</b> (interest {inr(el.total_interest)})
          {!el.affordable && <div className="mt-1 font-semibold text-red-700">✗ This EMI plus your existing EMIs exceeds 50% of your income - you cannot afford this loan.</div>}</> : <>Estimated EMI: <b>{inr(emi)}</b> / month</>}
      </div>
      {el && (
        <div className={`rounded-lg border p-3 text-sm ${el.within_range ? "border-emerald-300 bg-emerald-50" : "border-red-300 bg-red-50"}`} aria-live="polite">
          <div className={`font-semibold ${el.within_range ? "text-emerald-800" : "text-red-800"}`}>{el.within_range ? "✓ Within your eligible range" : "✗ Not allowed: " + el.summary}</div>
          <div className="mt-0.5">Maximum for you: <b>{inr(el.max_eligible_amount)}</b> for {el.tenure} months</div>
          <ul className="mt-2 space-y-1 text-xs text-slate-600">
            {el.checks.map((c) => <li key={c.name}><b>{c.name}:</b> {c.detail}{c.limit != null && c.name !== "Documents" ? <> → up to <b>{inr(c.limit)}</b></> : null}</li>)}
          </ul>
          <p className="mt-2 text-xs text-slate-600"><b>Documents needed for {el.purpose}:</b> {el.required_documents.join("; ")}</p>
          {el.missing_documents.length > 0 && <p className="mt-2 text-xs font-semibold text-amber-800">Upload to raise your limit: {el.missing_documents.join("; ")} (Borrower dashboard → My documents)</p>}
        </div>
      )}
      <ErrorBox error={err} />
      <p className="text-xs text-slate-500">On submit: your data is scored by the AI model, hashed onto the blockchain, and a loan agreement is stored on IPFS.</p>
      <button className="btn-primary w-full" disabled={busy || (el && !el.within_range)}>{busy ? "Scoring & anchoring on-chain…" : "Submit application"}</button>
    </form>
  );
}
