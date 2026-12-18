import { useCallback, useEffect, useState } from "react";
import { api, inr, openCid, downloadCid, short } from "../api.js";
import { Badge, CibilBadge, Empty, ErrorBox, Hash, KV, Modal, RiskBadge, Section, Spinner, Stat, StatusBadge } from "../components/ui.jsx";
import CibilReport from "../components/CibilReport.jsx";
import TransactionHistory from "../components/TransactionHistory.jsx";
import LoanApplicationForm from "../components/LoanApplicationForm.jsx";
import ApplicationDetail from "../components/ApplicationDetail.jsx";
import ShapExplanation from "../components/ShapExplanation.jsx";
import RiskScoreCard from "../components/RiskScoreCard.jsx";
import DocumentUpload from "../components/DocumentUpload.jsx";
import { useAuth } from "../auth.jsx";

const DOC_LABEL = { AADHAAR: "Aadhaar card (demo)", SALARY_SLIP: "Salary slip (demo)", LOAN_AGREEMENT: "Loan agreement", BANK_STATEMENT: "Bank statement", OTHER: "Other" };

export default function BorrowerDashboard() {
  const { session } = useAuth();
  const [d, setD] = useState(null);
  const [docs, setDocs] = useState([]);
  const [err, setErr] = useState("");
  const [modal, setModal] = useState(null); // 'apply' | {result} | {detail}
  const [showVc, setShowVc] = useState(false);

  const load = useCallback(async () => {
    try {
      setD(await api.get("/me"));
      setDocs((await api.get("/ipfs/member/me")).documents);
      setErr("");
    } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (err) return <div className="mx-auto max-w-7xl p-4"><ErrorBox error={err} onRetry={load} /></div>;
  if (!d) return <Spinner label="Loading your dashboard…" />;
  const { member: m, cibil, applications } = d;
  const active = applications.filter((a) => ["PENDING", "APPROVED", "APPROVED_WITH_CONDITIONS", "DISBURSED"].includes(a.status)).length;
  const result = modal?.result;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Welcome, {m.full_name.split(" ")[0]}</h1>
          <p className="text-sm text-slate-500">Your trust profile, credit report and loans — anchored on-chain.</p>
        </div>
        <button className="btn-primary" onClick={() => setModal("apply")}>＋ Apply for Loan</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-1">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-lg font-bold">{m.full_name}</div>
              <div className="font-mono text-xs text-slate-400">{m.member_id}</div>
            </div>
            <Badge tone={m.verification_status === "VERIFIED" ? "green" : m.verification_status === "PENDING" ? "yellow" : "gray"}>{m.verification_status}</Badge>
          </div>
          <div className="mt-3">
            <KV k="City">{m.city}, {m.state}</KV>
            <KV k="Employment">{m.employment_type} · {m.employment_years} yrs</KV>
            <KV k="Employer">{m.employer_name}</KV>
            <KV k="Annual income">{inr(m.annual_income)}</KV>
            <KV k="Monthly expenses">{inr(m.monthly_expenses)}</KV>
            <KV k="Aadhaar / PAN"><span className="font-mono text-xs">{m.masked_aadhaar}<br />{m.masked_pan}</span></KV>
            <KV k="ID verified">{m.id_verified ? "✅" : "❌"}</KV>
            <KV k="Address verified">{m.address_verified ? "✅" : "❌"}</KV>
            <KV k="Income verified">{m.income_verified ? "✅" : "❌"}</KV>
          </div>
          {m.duplicate_aadhaar_flag && <p className="mt-2 rounded bg-red-50 p-2 text-xs font-semibold text-red-700">⚠ Duplicate Aadhaar flagged</p>}
          <button className="btn-secondary mt-3 w-full" onClick={() => setShowVc(true)}>🔏 View signed credential</button>
        </div>
        <div className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="CIBIL" value={cibil.cibil_score} sub={<CibilBadge category={cibil.score_category} />} />
            <Stat label="Active loans / apps" value={active} sub={`${applications.length} total applications`} />
            <Stat label="Past loans" value={d.loan_history.length} sub={`${d.loan_history.filter((l) => l.status === "Active").length} active`} />
          </div>
          <Section title="CIBIL credit report"><CibilReport cibil={cibil} /></Section>
        </div>
      </div>

      <Section title="My loan applications">
        {applications.length === 0 ? <Empty>No applications yet — click “Apply for Loan”.</Empty> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr>{["ID", "Purpose", "Amount", "Tenure", "AI risk", "Status", "Agreement (IPFS)", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {applications.map((a) => (
                  <tr key={a.application_id} className="hover:bg-slate-50">
                    <td className="td font-mono text-xs">{a.application_id}</td><td className="td">{a.loan_purpose}</td>
                    <td className="td">{inr(a.requested_amount)}{a.approved_amount && a.approved_amount !== a.requested_amount ? <div className="text-xs text-blue-600">approved {inr(a.approved_amount)}</div> : null}</td>
                    <td className="td">{a.requested_tenure_months} mo</td>
                    <td className="td"><RiskBadge level={a.risk_level} /></td><td className="td"><StatusBadge status={a.status} /></td>
                    <td className="td">{a.agreement_cid ? <button className="text-brand-600 underline" onClick={() => openCid(a.agreement_cid)}>{short(a.agreement_cid, 8, 4)}</button> : "—"}</td>
                    <td className="td text-right"><button className="btn-secondary" onClick={() => setModal({ detail: a.application_id })}>Details</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="6-month transaction summary"><TransactionHistory transactions={d.transactions} /></Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={`Past loan history (${d.loan_history.length})`}>
          {d.loan_history.length === 0 ? <Empty>No past loans.</Empty> : (
            <div className="max-h-80 overflow-auto">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 bg-white"><tr>{["Type", "Amount", "Status", "Missed", "Lender"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">{d.loan_history.map((l) => (
                  <tr key={l.loan_id}><td className="td">{l.loan_type}</td><td className="td">{inr(l.loan_amount)}</td><td className="td">{l.status}</td>
                    <td className={`td ${l.missed_emis > 0 ? "font-bold text-red-600" : ""}`}>{l.missed_emis}</td><td className="td">{l.lender_name}</td></tr>))}</tbody>
              </table>
            </div>
          )}
        </Section>
        <Section title="My documents (stored on simulated IPFS)">
          <div className="space-y-2">
            {docs.map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 text-sm">
                <div><div className="font-semibold">{DOC_LABEL[x.doc_type] || x.doc_type}</div><div className="text-xs text-slate-500">{x.filename} · CID <Hash value={x.cid} /></div></div>
                <div className="flex gap-1"><button className="btn-secondary" onClick={() => openCid(x.cid)}>View</button><button className="btn-secondary" onClick={() => downloadCid(x.cid, x.filename)}>⬇</button></div>
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-slate-100 pt-4"><DocumentUpload onUploaded={load} /></div>
        </Section>
      </div>

      {modal === "apply" && (
        <Modal title="Apply for a loan" onClose={() => setModal(null)}>
          <LoanApplicationForm onDone={(r) => { setModal({ result: r }); load(); }} />
        </Modal>
      )}
      {result && (
        <Modal title="Application submitted ✓" onClose={() => setModal(null)} wide>
          <div className="space-y-4">
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
              <b>{result.application.application_id}</b> for {inr(result.application.requested_amount)} is now <b>PENDING</b> lender review. The application and AI score were hashed and written to the blockchain.
            </div>
            {result.ml_error && <ErrorBox error={result.ml_error} />}
            {result.chain_warning && <p className="text-xs text-amber-700">{result.chain_warning}</p>}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="card p-4"><RiskScoreCard app={result.application} /></div>
              <div className="card p-4"><h3 className="mb-2 text-sm font-bold">Loan agreement on IPFS</h3>
                {result.agreement ? <><div className="text-xs text-slate-500">CID (SHA-256 of content)</div><Hash value={result.agreement.cid} /><div className="mt-3"><button className="btn-secondary" onClick={() => openCid(result.agreement.cid)}>Open agreement PDF</button></div></> : <p className="text-sm text-slate-400">Not generated.</p>}
                {result.suggested_concerns?.length > 0 && <div className="mt-3 text-xs text-amber-800"><b>Factors that may count against this application:</b><ul className="ml-4 list-disc">{result.suggested_concerns.map((c) => <li key={c}>{c}</li>)}</ul></div>}
              </div>
            </div>
            <div className="card p-4"><h3 className="mb-2 text-sm font-bold">SHAP explanation</h3><ShapExplanation ml={result.application.ml} /></div>
          </div>
        </Modal>
      )}
      {modal?.detail && <Modal title="Application details" onClose={() => setModal(null)} wide><ApplicationDetail id={modal.detail} role="borrower" onChanged={load} /></Modal>}
      {showVc && (
        <Modal title="Verifiable credential (RSA-SHA256 signed)" onClose={() => setShowVc(false)} wide>
          <p className="mb-2 text-xs text-slate-500">Auditors can paste this JSON into the credential verifier to re-check the RSA signature.</p>
          <pre className="max-h-96 overflow-auto rounded-lg bg-slate-900 p-4 text-xs text-emerald-300">{JSON.stringify(session.credential, null, 2)}</pre>
          <button className="btn-secondary mt-3" onClick={() => navigator.clipboard?.writeText(JSON.stringify(session.credential))}>Copy JSON</button>
        </Modal>
      )}
    </div>
  );
}
