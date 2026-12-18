import { useCallback, useEffect, useState } from "react";
import { api, inr, openCid, pct, short } from "../api.js";
import { Badge, ErrorBox, Hash, KV, Spinner, StatusBadge, Tabs, Empty } from "./ui.jsx";
import RiskScoreCard from "./RiskScoreCard.jsx";
import ShapExplanation from "./ShapExplanation.jsx";
import CibilReport from "./CibilReport.jsx";
import TransactionHistory from "./TransactionHistory.jsx";
import LoanTimeline from "./LoanTimeline.jsx";
import DocumentUpload from "./DocumentUpload.jsx";
import SmsNotify from "./SmsNotify.jsx";
import VideoKyc from "./VideoKyc.jsx";
import { ShowQr } from "./PayQr.jsx";
import StagedPlan, { LoanTerms } from "./StagedPlan.jsx";

const REJECT_REASONS = [
  "CIBIL score below acceptable threshold", "EMI burden exceeds safe limit of income", "Multiple past defaults on credit record",
  "Existing debt too high relative to income", "Insufficient employment stability", "Identity / income verification incomplete",
  "Requested amount too high relative to income", "Negative disposable income after EMIs", "Other (see note)",
];
const DOC_LABEL = { FEE_STRUCTURE: "Fee structure", FEE_RECEIPT: "Fee receipt", FEE_PAYMENT_PROOF: "Fee payment bill", QUOTATION: "Quotation / estimate", MEDICAL_ESTIMATE: "Hospital estimate", BUSINESS_PROOF: "Business proof", DEBT_STATEMENT: "Existing loans statement", AADHAAR: "Aadhaar card", SALARY_SLIP: "Salary slip", LOAN_AGREEMENT: "Loan agreement", BANK_STATEMENT: "Bank statement", OTHER: "Other" };

function Actions({ data, role, reload }) {
  const a = data.application;
  const emi = a.emi_with_interest ? Math.round(a.emi_with_interest) : Math.round((a.approved_amount || a.requested_amount) / a.requested_tenure_months);
  const [amt, setAmt] = useState(a.requested_amount);
  const [reasonSel, setReasonSel] = useState(REJECT_REASONS[0]);
  const [note, setNote] = useState("");
  const [repay, setRepay] = useState(emi);
  const [kind, setKind] = useState("not_disbursed");
  const [busy, setBusy] = useState("");
  const [cl, setCl] = useState(null);
  const [apprNote, setApprNote] = useState("");
  const loadChecklist = useCallback(() => api.get(`/loans/${a.application_id}/checklist`).then(setCl).catch(() => setCl(null)), [a.application_id]);
  useEffect(() => { // keep the approval checklist live: the video call, documents and live capture can change while this window is open
    if (!((role === "lender" || role === "admin") && a.status === "PENDING" && a.source === "platform")) return;
    loadChecklist(); const t = setInterval(loadChecklist, 4000); return () => clearInterval(t);
  }, [role, a.status, a.source, loadChecklist]);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState("");

  const run = async (name, fn) => {
    setBusy(name); setErr(""); setMsg(null);
    try { const r = await fn(); setMsg(r); await reload(); } catch (e) { setErr(e.message); } finally { setBusy(""); }
  };

  if (role === "borrower") {
    if (a.status !== "DISBURSED") return null;
    return (
      <div className="rounded-lg border border-slate-200 p-4">
        <h4 className="mb-2 text-sm font-bold">Make a repayment (test ETH on Hardhat)</h4>
        <div className="flex gap-2">
          <input aria-label="Repayment amount" type="number" className="input max-w-[180px]" value={repay} onChange={(e) => setRepay(e.target.value)} />
          <button className="btn-success" disabled={!!busy} onClick={() => run("repay", () => api.post(`/loans/${a.application_id}/repay`, { amount: Number(repay) }))}>Pay {inr(repay)}</button>
        </div>
        <ErrorBox error={err} />
        {msg?.repayment && <p className="mt-2 text-sm text-emerald-700">Repayment recorded on-chain. Remaining balance {inr(msg.repayment.remaining)}.</p>}
      </div>
    );
  }
  if (role !== "lender" && role !== "admin") return null;

  return (
    <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h4 className="text-sm font-bold text-slate-800">{role === "admin" ? "Admin actions" : "Lender actions"}</h4>
      {a.status === "PENDING" && cl && (
        <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200" aria-label="Approval checklist">
          <div className="mb-2 text-sm font-bold">Approval checklist {cl.ok ? <span className="text-emerald-700">- all requirements met</span> : <span className="text-red-700">- requirements NOT met</span>}</div>
          <ul className="space-y-1 text-sm">{cl.items.map((i) => (
            <li key={i.key} className={i.ok ? "text-emerald-800" : i.blocking ? "text-red-700" : "text-amber-700"}>
              <b>{i.ok ? "✓" : i.blocking ? "✗" : "⚠"} {i.label}</b><div className="pl-5 text-xs text-slate-600">{i.detail}</div>
            </li>))}</ul>
        </div>
      )}
      {a.status === "PENDING" && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-lg bg-white p-3 ring-1 ring-emerald-200">
            <div className="text-sm font-semibold text-emerald-700">Approve</div>
            <label className="label" htmlFor="appr-amt">Approved amount (reduce for conditional approval)</label>
            <input id="appr-amt" type="number" className="input" value={amt} max={a.requested_amount} onChange={(e) => setAmt(e.target.value)} />
            <input aria-label="Approval note" className="input" placeholder={a.ml_risk_level === "High" ? "Reason for approving a HIGH-risk loan (required)" : "Approval note (optional)"} value={apprNote} onChange={(e) => setApprNote(e.target.value)} />
            <button className="btn-success w-full" disabled={!!busy || (cl && !cl.ok)} onClick={() => run("approve", () => api.post(`/loans/${a.application_id}/decision`, { decision: "APPROVE", approved_amount: Number(amt), reason: apprNote }))}>
              {busy === "approve" ? "Recording on-chain…" : Number(amt) < a.requested_amount ? `Approve reduced ${inr(amt)}` : "Approve loan"}
            </button>
          </div>
          <div className="space-y-2 rounded-lg bg-white p-3 ring-1 ring-red-200">
            <div className="text-sm font-semibold text-red-700">Reject (reason mandatory)</div>
            <label className="label" htmlFor="rej-reason">Reason</label>
            <select id="rej-reason" className="input" value={reasonSel} onChange={(e) => setReasonSel(e.target.value)}>
              {data.suggested_reasons?.map((r) => <option key={r} value={r}>AI: {r}</option>)}
              {REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}
            </select>
            <input aria-label="Additional note" className="input" placeholder="Additional note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="btn-danger w-full" disabled={!!busy} onClick={() => run("reject", () => api.post(`/loans/${a.application_id}/decision`, { decision: "REJECT", reason: note ? `${reasonSel} — ${note}` : reasonSel }))}>
              {busy === "reject" ? "Recording on-chain…" : "Reject loan"}
            </button>
          </div>
        </div>
      )}
      {a.staged && ["APPROVED", "APPROVED_WITH_CONDITIONS", "DISBURSED"].includes(a.status) && <p className="text-sm text-slate-600">This is a year-wise education loan: pay out each year from the <b>Year-wise disbursement</b> panel above, after the student's fee receipt.</p>}
      {!a.staged && ["APPROVED", "APPROVED_WITH_CONDITIONS"].includes(a.status) && (
        <button className="btn-primary" disabled={!!busy} onClick={() => run("disburse", () => api.post(`/loans/${a.application_id}/disburse`))}>
          {busy === "disburse" ? "Sending test ETH…" : `Disburse ${inr(a.approved_amount)} (test ETH)`}
        </button>
      )}
      {["DISBURSED", "APPROVED", "APPROVED_WITH_CONDITIONS"].includes(a.status) && (
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-500">Simulate repayment → contract makeRepayment()</div>
            <div className="flex gap-2">
              <input aria-label="Repayment amount" type="number" className="input" value={repay} onChange={(e) => setRepay(e.target.value)} />
              <button className="btn-success whitespace-nowrap" disabled={!!busy} onClick={() => run("repay", () => api.post(`/loans/${a.application_id}/repay`, { amount: Number(repay) }))}>Simulate Repayment</button>
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-slate-500">Simulate failed repayment → expect revert</div>
            <div className="flex gap-2">
              <select aria-label="Failure kind" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="not_disbursed">Repay unapproved/undisbursed loan</option>
                <option value="overpay">Overpay beyond balance</option>
                <option value="unauthorized">Unauthorized caller</option>
              </select>
              <button className="btn-warn whitespace-nowrap" disabled={!!busy} onClick={() => run("fail", () => api.post("/blockchain/simulate-failure", { kind, application_id: a.application_id }))}>Simulate Failure</button>
            </div>
          </div>
        </div>
      )}
      <ErrorBox error={err} />
      {msg?.kind && (
        <div className={`rounded-lg border p-3 text-sm ${msg.reverted ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50"}`}>
          <b>Contract call {msg.reverted ? "REVERTED" : "did not revert"}</b> — <code className="rounded bg-white px-1">revert("{msg.reason}")</code>
          <div className="mt-1 text-xs">Caller: {msg.signer} · attempted ₹{msg.attemptedAmount} · no state changed (staticCall). Expected: "{msg.expected}".</div>
        </div>
      )}
      {msg?.repayment && <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">✓ Repayment of {inr(msg.repayment.amount)} succeeded on-chain. Remaining {inr(msg.repayment.remaining)}. Tx <Hash value={msg.tx.txHash} /></div>}
      {msg?.tx && !msg.repayment && <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">✓ Transaction mined in block {msg.tx.blockNumber}: <Hash value={msg.tx.txHash} /></div>}
      {msg?.event && !msg.tx && <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">✓ Decision recorded. Event hash <Hash value={msg.event.data_hash} /> anchored in block {msg.event.block_number}.</div>}
    </div>
  );
}

export default function ApplicationDetail({ id, role, onChanged }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("overview");
  const [timeline, setTimeline] = useState(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try { setData(await api.get(`/loans/${id}`)); setErr(""); } catch (e) { setErr(e.message); }
  }, [id]);
  const loadTimeline = useCallback(async () => { try { setTimeline(await api.get(`/blockchain/timeline/${id}`)); } catch (e) { setTimeline({ error: e.message, events: [] }); } }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (tab === "chain") loadTimeline(); }, [tab, loadTimeline]);
  const reload = async () => { await load(); if (tab === "chain") await loadTimeline(); onChanged?.(); };

  if (err) return <ErrorBox error={err} onRetry={load} />;
  if (!data) return <Spinner label="Loading application…" />;
  const { application: a, member: m } = data;
  const tabs = [["overview", "Overview & AI"], ["applicant", "Applicant"], ["docs", "Documents"], ["chain", "Blockchain"]];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono text-xs text-slate-400">{a.application_id}</div>
          <div className="text-lg font-bold text-slate-900">{a.applicant_name} <span className="font-normal text-slate-500">· {a.loan_purpose}</span></div>
        </div>
        <div className="flex items-center gap-2"><span className="text-xl font-extrabold">{inr(a.requested_amount)}</span><StatusBadge status={a.status} /></div>
      </div>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === "overview" && (
        <div className="space-y-4">
          <LoanTerms a={a} />
          {a.source === "platform" && role !== "auditor" && <VideoKyc appId={a.application_id} role={role} status={a.status} />}
          {role === "lender" && ["APPROVED", "APPROVED_WITH_CONDITIONS", "DISBURSED"].includes(a.status) && <SmsNotify appId={a.application_id} status={a.status} />}
          {role === "lender" && a.status === "DISBURSED" && <ShowQr appId={a.application_id} defaultAmount={a.emi_with_interest ? Math.round(a.emi_with_interest) : Math.round((a.approved_amount || a.requested_amount) / a.requested_tenure_months)} />}
          <StagedPlan app={a} role={role} onChanged={reload} />
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="card p-4"><RiskScoreCard app={a} /></div>
            <div className="card p-4">
              <KV k="Requested">{inr(a.requested_amount)} / {a.requested_tenure_months} mo</KV>
              {a.approved_amount != null && <KV k="Approved amount">{inr(a.approved_amount)}</KV>}
              <KV k="Proposed EMI">{inr(a.proposed_emi)}</KV>
              <KV k="Total EMI / income">{pct(a.emi_to_income_ratio)}</KV>
              <KV k="Loan / annual income">{a.loan_to_income_ratio}x</KV>
              <KV k="Disposable after EMI"><span className={a.disposable_after_emi < 0 ? "text-red-600" : ""}>{inr(a.disposable_after_emi)}</span></KV>
              <KV k="CIBIL">{a.cibil_score} ({a.cibil_category})</KV>
              {a.disbursed_amount != null && <KV k="Repaid / disbursed">{inr(a.repaid_amount)} / {inr(a.disbursed_amount)}</KV>}
              <KV k="Applied on">{a.application_date}</KV>
            </div>
          </div>
          <div className="card p-4"><h3 className="mb-2 text-sm font-bold">Why the AI scored it this way (SHAP)</h3><ShapExplanation ml={a.ml} /></div>
          {(a.decision_reason || a.rule_engine_reasons?.length > 0) && (
            <div className="card space-y-2 p-4 text-sm">
              {a.decision_reason && <div><b>Decision note:</b> {a.decision_reason} <span className="text-xs text-slate-400">— {a.decided_by}</span></div>}
              {a.rule_engine_reasons?.length > 0 && <div><b>Rule-engine findings:</b><ul className="ml-5 list-disc text-slate-600">{a.rule_engine_reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>}
            </div>
          )}
          {role !== "borrower" && data.suggested_reasons?.length > 0 && a.status === "PENDING" && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><b>AI-flagged concerns:</b> {data.suggested_reasons.join(" · ")}</div>
          )}
          <Actions data={data} role={role} reload={reload} />
          {data.repayments.length > 0 && (
            <div className="card p-4">
              <h3 className="mb-2 text-sm font-bold">Repayments</h3>
              <table className="w-full text-sm"><thead><tr><th className="th">#</th><th className="th">When</th><th className="th">Amount</th><th className="th">Remaining</th><th className="th">Tx</th></tr></thead>
                <tbody>{data.repayments.map((r) => <tr key={r.id} className="border-t border-slate-100"><td className="td">{r.id}</td><td className="td">{new Date(r.paid_at).toLocaleString("en-IN")}</td><td className="td">{inr(r.amount)}</td><td className="td">{inr(r.remaining_after)}</td><td className="td"><Hash value={r.tx_hash} /></td></tr>)}</tbody></table>
            </div>
          )}
        </div>
      )}

      {tab === "applicant" && (
        <div className="space-y-4">
          <div className="card grid gap-x-8 p-4 sm:grid-cols-2">
            <div>
              <KV k="Member">{m.full_name} ({m.member_id})</KV><KV k="City">{m.city}, {m.state}</KV><KV k="Employment">{m.employment_type}, {m.employment_years} yrs</KV>
              <KV k="Annual income">{inr(m.annual_income)}</KV>
            </div>
            <div>
              <KV k="ID verified">{m.id_verified ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</KV>
              <KV k="Address verified">{m.address_verified ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</KV>
              <KV k="Income verified">{m.income_verified ? <Badge tone="green">Yes</Badge> : <Badge tone="red">No</Badge>}</KV>
              <KV k="Aadhaar / PAN"><span className="font-mono text-xs">{m.masked_aadhaar} · {m.masked_pan}</span></KV>
            </div>
          </div>
          <div className="card p-4"><CibilReport cibil={data.cibil} /></div>
          <div className="card p-4"><h3 className="mb-2 text-sm font-bold">6-month transactions</h3><TransactionHistory transactions={data.transactions} /></div>
          <div className="card overflow-x-auto p-4">
            <h3 className="mb-2 text-sm font-bold">Past loans ({data.loan_history.length})</h3>
            {data.loan_history.length === 0 ? <Empty>No past loans</Empty> : (
              <table className="min-w-full text-sm"><thead><tr>{["Type", "Amount", "Rate", "Status", "Missed EMIs", "Rating", "Lender"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>{data.loan_history.map((l) => <tr key={l.loan_id} className="border-t border-slate-100"><td className="td">{l.loan_type}</td><td className="td">{inr(l.loan_amount)}</td><td className="td">{l.interest_rate}%</td><td className="td">{l.status}</td><td className="td">{l.missed_emis}</td><td className="td">{l.payment_rating}</td><td className="td">{l.lender_name}</td></tr>)}</tbody></table>
            )}
          </div>
        </div>
      )}

      {tab === "docs" && (
        <div className="space-y-4">
          <div className="card divide-y divide-slate-100">
            {data.documents.length === 0 && <Empty>No documents yet.</Empty>}
            {data.documents.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div><div className="font-semibold">{DOC_LABEL[d.doc_type] || d.doc_type}</div><div className="text-xs text-slate-500">{d.filename} · {d.size} B · CID <Hash value={d.cid} /></div></div>
                <button className="btn-secondary" onClick={() => openCid(d.cid, d.filename)}>View document</button>
              </div>
            ))}
          </div>
          {role === "borrower" && <div className="card p-4"><h3 className="mb-2 text-sm font-bold">Upload supporting document</h3><DocumentUpload applicationId={a.application_id} onUploaded={load} /></div>}
        </div>
      )}

      {tab === "chain" && (
        <div className="card p-4">
          {!timeline ? <Spinner label="Reading blockchain…" /> : timeline.error ? <ErrorBox error={timeline.error} onRetry={loadTimeline} /> : <LoanTimeline events={timeline.events} loan={timeline.loan} />}
        </div>
      )}
    </div>
  );
}
