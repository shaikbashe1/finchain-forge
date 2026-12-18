import { useState } from "react";
import { api, inr } from "../api.js";
import { ErrorBox } from "./ui.jsx";

const TENURES = [12, 24, 36, 48, 60];

export default function LoanEstimator({ member, cibilScore }) {
  const [f, setF] = useState({ annual_income: member.annual_income, cibil_score: cibilScore, aadhaar: member.masked_aadhaar, pan: member.masked_pan, tenure: 36 });
  const [r, setR] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function calc(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try { setR(await api.post("/loans/estimate", { ...f, annual_income: Number(f.annual_income), cibil_score: Number(f.cibil_score), tenure: Number(f.tenure) })); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={calc} className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="est-inc">Annual income (₹)</label><input id="est-inc" type="number" min="1" required className="input" value={f.annual_income} onChange={set("annual_income")} /></div>
        <div><label className="label" htmlFor="est-cibil">CIBIL score (300–900)</label><input id="est-cibil" type="number" min="300" max="900" required className="input" value={f.cibil_score} onChange={set("cibil_score")} /></div>
        <div><label className="label" htmlFor="est-aad">Aadhaar (masked)</label><input id="est-aad" required className="input font-mono" value={f.aadhaar} onChange={set("aadhaar")} /></div>
        <div><label className="label" htmlFor="est-pan">PAN</label><input id="est-pan" required className="input font-mono" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} /></div>
        <div><label className="label" htmlFor="est-ten">Tenure</label><select id="est-ten" className="input" value={f.tenure} onChange={set("tenure")}>{TENURES.map((t) => <option key={t} value={t}>{t} months</option>)}</select></div>
        <div className="flex items-end"><button className="btn-primary w-full" disabled={busy}>{busy ? "Calculating…" : "Calculate estimated approval"}</button></div>
      </form>
      <p className="text-xs text-slate-500">Try “what-if” values: change income or CIBIL to see how the estimate moves. Identity must match your registered Aadhaar and PAN.</p>
      <ErrorBox error={err} />
      {r && (
        <div className="space-y-3" aria-live="polite">
          <ul className="grid gap-1 text-sm sm:grid-cols-2">{r.identity.map((i) => <li key={i.check} className={i.ok ? "text-emerald-700" : "text-red-700"}>{i.ok ? "✓" : "✗"} {i.check}</li>)}</ul>
          {r.identity_ok && r.inputs_ok ? (
            <>
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
                <div className="text-xs font-semibold uppercase text-emerald-800">Estimated approval (best case, all documents uploaded)</div>
                <div className="text-3xl font-extrabold text-emerald-900">up to {inr(r.best_amount)}</div>
                <div className="text-sm text-emerald-800">best fit: {r.best_purpose} · {r.tenure} months</div>
              </div>
              <p className="text-xs text-slate-600">{r.explain}</p>
              <div className="overflow-x-auto"><table className="min-w-full text-sm">
                <thead><tr>{["Purpose", "Tenure", "Approvable now", "With all documents", "Limited by"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">{r.rows.map((x) => (
                  <tr key={x.purpose}><td className="td font-medium">{x.purpose}</td><td className="td">{x.tenure} mo</td><td className="td">{inr(x.max_now)}</td>
                    <td className="td font-semibold text-emerald-700">{inr(x.max_with_documents)}</td><td className="td text-xs text-slate-500">{x.binding}</td></tr>))}</tbody>
              </table></div>
              <p className="text-xs text-slate-500">An estimate, not an approval: the lender still reviews the AI risk score and documents. Demo policy numbers only.</p>
            </>
          ) : <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">Estimate unavailable — {r.identity_ok ? r.explain : "your Aadhaar/PAN could not be verified against your registered record."}</p>}
        </div>
      )}
    </div>
  );
}
