import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtTime, inr, openCid } from "../api.js";
import { Badge, ErrorBox, Section, Spinner } from "./ui.jsx";

const TONE = { PLANNED: "gray", RECEIPT_SUBMITTED: "yellow", DISBURSED: "blue", PROOF_SUBMITTED: "yellow", COMPLETED: "green" };
const LABEL = { PLANNED: "Planned", RECEIPT_SUBMITTED: "Receipt submitted", DISBURSED: "Paid out", PROOF_SUBMITTED: "Bill submitted", COMPLETED: "Completed" };

/** Interest rate, EMI and total cost - shown for every platform loan */
export function LoanTerms({ a }) {
  if (!a.interest_rate) return null;
  const total = a.total_repayable, principal = a.approved_amount || a.requested_amount;
  return (
    <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-4">
      <div><div className="text-xs text-slate-500">Interest rate</div><div className="text-lg font-bold">{a.interest_rate}% p.a.</div></div>
      <div><div className="text-xs text-slate-500">Monthly EMI ({a.requested_tenure_months} months)</div><div className="text-lg font-bold">{inr(a.emi_with_interest)}</div></div>
      <div><div className="text-xs text-slate-500">Total repayable</div><div className="text-lg font-bold">{inr(total)}</div></div>
      <div><div className="text-xs text-slate-500">Total interest</div><div className="text-lg font-bold">{inr(total - principal)}</div></div>
    </div>
  );
}

function ReceiptForm({ appId, t, onDone }) {
  const ref = useRef(null);
  const [amt, setAmt] = useState(t.fee_amount);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function go(e) {
    e.preventDefault();
    if (!ref.current.files[0]) return setErr("Choose the college fee receipt / demand notice");
    setBusy(true); setErr("");
    try { const fd = new FormData(); fd.append("file", ref.current.files[0]); fd.append("amount", amt); onDone(await api.upload(`/loans/${appId}/tranches/${t.year_no}/receipt`, fd)); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={go} className="mt-2 grid gap-2 sm:grid-cols-[1fr_140px_auto]">
      <input aria-label={`Year ${t.year_no} fee receipt`} ref={ref} type="file" className="input text-xs" />
      <input aria-label="Amount on receipt" type="number" min="1" max={t.fee_amount} className="input" value={amt} onChange={(e) => setAmt(e.target.value)} />
      <button className="btn-primary" disabled={busy}>{busy ? "Sending…" : "Submit fee receipt"}</button>
      <div className="sm:col-span-3"><ErrorBox error={err} /><p className="text-xs text-slate-500">Upload the college's fee receipt / demand notice and the amount on it (up to {inr(t.fee_amount)}). The lender pays out that amount.</p></div>
    </form>
  );
}

function ProofForm({ appId, t, onDone }) {
  const ref = useRef(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function go(e) {
    e.preventDefault();
    if (!ref.current.files[0]) return setErr("Choose the college's payment receipt");
    setBusy(true); setErr("");
    try { const fd = new FormData(); fd.append("file", ref.current.files[0]); onDone(await api.upload(`/loans/${appId}/tranches/${t.year_no}/proof`, fd)); }
    catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={go} className="mt-2 flex flex-wrap items-center gap-2">
      <input aria-label={`Year ${t.year_no} payment bill`} ref={ref} type="file" className="input max-w-xs text-xs" />
      <button className="btn-primary" disabled={busy}>{busy ? "Sending…" : "Upload payment bill"}</button>
      <ErrorBox error={err} />
    </form>
  );
}

export default function StagedPlan({ app, role, onChanged }) {
  const [plan, setPlan] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api.get(`/loans/${app.application_id}/plan`).then(setPlan).catch((e) => setErr(e.message)), [app.application_id]);
  useEffect(() => { load(); }, [load, app.status, app.disbursed_amount, app.repaid_amount]);
  const done = (p) => { setPlan(p?.plan || p); onChanged?.(); };
  const act = async (name, fn) => { setBusy(name); setErr(""); try { done(await fn()); } catch (e) { setErr(e.message); } finally { setBusy(""); } };

  if (!app.staged) return null;
  if (!plan) return <Spinner label="Loading year-wise plan…" />;
  const approved = plan.tranches.length > 0;
  return (
    <Section title="Year-wise (staged) disbursement">
      <div className="space-y-4 p-4">
        <div className="grid gap-3 text-sm sm:grid-cols-4">
          <div><div className="text-xs text-slate-500">Total course cost ({plan.course_years} yrs)</div><div className="text-lg font-bold">{inr(plan.total_course_cost)}</div></div>
          <div><div className="text-xs text-slate-500">Sanctioned loan</div><div className="text-lg font-bold">{inr(plan.sanctioned_amount)}</div></div>
          <div><div className="text-xs text-slate-500">Paid out so far</div><div className="text-lg font-bold">{inr(plan.disbursed_so_far)}</div></div>
          <div><div className="text-xs text-slate-500">Still to pay out</div><div className="text-lg font-bold">{inr(plan.remaining_to_disburse)}</div></div>
        </div>
        <div className="grid gap-3 rounded-lg bg-brand-50 p-3 text-sm sm:grid-cols-4">
          <div><div className="text-xs text-slate-600">Interest rate</div><b>{plan.interest_rate}% p.a.</b></div>
          <div><div className="text-xs text-slate-600">EMI after final payout</div><b>{inr(plan.emi_with_interest)} × {plan.tenure_months}</b></div>
          <div><div className="text-xs text-slate-600">Total repayable</div><b>{inr(plan.total_repayable)}</b></div>
          <div><div className="text-xs text-slate-600">Total interest</div><b>{inr(plan.total_interest)}</b></div>
        </div>
        <div className="rounded-lg border-l-4 border-amber-500 bg-amber-50 p-3 text-sm"><b>Monthly payment rule:</b> {plan.monthly_rule.text}</div>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-600">
          <li>For each year the student submits the college's fee receipt with the amount on it.</li>
          <li>The lender pays out exactly that amount (never above the planned fee or the sanction).</li>
          <li>The student uploads the college's payment bill; once the lender verifies it, the next year unlocks.</li>
        </ol>
        <ErrorBox error={err} />
        {!approved ? (
          <div>
            <p className="mb-2 text-sm text-slate-600">Planned fee per year (the plan opens for payouts once the loan is approved):</p>
            <div className="flex flex-wrap gap-2">{plan.fee_schedule.map((f, i) => <Badge key={i}>Year {i + 1}: {inr(f)}</Badge>)}</div>
          </div>
        ) : (
          <div className="space-y-3">
            {plan.tranches.map((t) => (
              <div key={t.year_no} className={`rounded-lg border p-3 ${t.unlocked ? "border-slate-200" : "border-slate-100 bg-slate-50 opacity-70"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold">Year {t.year_no} <span className="font-normal text-slate-500">· planned fee {inr(t.fee_amount)}</span></div>
                  <Badge tone={TONE[t.status]}>{LABEL[t.status]}</Badge>
                </div>
                <div className="mt-1 text-xs text-slate-500">{t.next_action}</div>
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                  {t.claimed_amount != null && <div><dt className="inline text-slate-500">Receipt amount: </dt><dd className="inline font-medium">{inr(t.claimed_amount)}</dd> {t.receipt_cid && <button className="text-brand-600 underline" onClick={() => openCid(t.receipt_cid, t.receipt_filename)}>view receipt</button>}</div>}
                  {t.disbursed_amount != null && <div><dt className="inline text-slate-500">Paid out: </dt><dd className="inline font-medium">{inr(t.disbursed_amount)}</dd> <span className="text-slate-400">{fmtTime(t.disbursed_at)}</span></div>}
                  {t.proof_cid && <div><dt className="inline text-slate-500">Payment bill: </dt><button className="text-brand-600 underline" onClick={() => openCid(t.proof_cid, t.proof_filename)}>view bill</button></div>}
                </dl>
                {role === "borrower" && t.unlocked && t.status === "PLANNED" && <ReceiptForm appId={app.application_id} t={t} onDone={done} />}
                {role === "borrower" && t.status === "DISBURSED" && <ProofForm appId={app.application_id} t={t} onDone={done} />}
                {role === "lender" && t.status === "RECEIPT_SUBMITTED" && (
                  <button className="btn-primary mt-2" disabled={!!busy} onClick={() => act(`d${t.year_no}`, () => api.post(`/loans/${app.application_id}/tranches/${t.year_no}/disburse`))}>
                    {busy === `d${t.year_no}` ? "Sending test ETH…" : `Pay out ${inr(t.payable_now)} for year ${t.year_no} (test ETH)`}
                  </button>
                )}
                {role === "lender" && t.status === "PROOF_SUBMITTED" && (
                  <button className="btn-success mt-2" disabled={!!busy} onClick={() => act(`v${t.year_no}`, () => api.post(`/loans/${app.application_id}/tranches/${t.year_no}/verify`))}>Verify payment bill → unlock next year</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}
