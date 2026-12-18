import { useCallback, useEffect, useState } from "react";
import { api, inr, openCid, downloadCid, short } from "../api.js";
import SignaturePad from "../components/SignaturePad.jsx";
import LiveCapture from "../components/LiveCapture.jsx";
import { ScanPay } from "../components/PayQr.jsx";
import SmsInbox from "../components/SmsInbox.jsx";
import { Badge, CibilBadge, Empty, ErrorBox, Hash, KV, Modal, RiskBadge, Section, Spinner, Stat, StatusBadge } from "../components/ui.jsx";
import CibilReport from "../components/CibilReport.jsx";
import TransactionHistory from "../components/TransactionHistory.jsx";
import LoanEstimator from "../components/LoanEstimator.jsx";
import LoanApplicationForm from "../components/LoanApplicationForm.jsx";
import ApplicationDetail from "../components/ApplicationDetail.jsx";
import ShapExplanation from "../components/ShapExplanation.jsx";
import { BorrowerMoney } from "../components/Partner.jsx";
import RiskScoreCard from "../components/RiskScoreCard.jsx";
import DocumentUpload from "../components/DocumentUpload.jsx";
import { useAuth } from "../auth.jsx";

const DOC_LABEL = { AADHAAR: "Aadhaar card (demo)", SALARY_SLIP: "Salary slip (demo)", LOAN_AGREEMENT: "Loan agreement", BANK_STATEMENT: "Bank statement", FEE_STRUCTURE: "Fee structure / admission letter", QUOTATION: "Quotation / estimate", MEDICAL_ESTIMATE: "Hospital estimate / bill", BUSINESS_PROOF: "Business proof", DEBT_STATEMENT: "Existing loans statement", OTHER: "Other" };

export default function BorrowerDashboard() {
  const { session } = useAuth();
  const [d, setD] = useState(null);
  const [docs, setDocs] = useState([]);
  const [err, setErr] = useState("");
  const [modal, setModal] = useState(null); // 'apply' | {result} | {detail}
  const [showVc, setShowVc] = useState(false);
  const [showSign, setShowSign] = useState(false);
  const [signBusy, setSignBusy] = useState(false);
  const [signMsg, setSignMsg] = useState("");
  const [kyc, setKyc] = useState(null);
  const [kycMsg, setKycMsg] = useState("");
  const [smsKey, setSmsKey] = useState(0);
  const loadKyc = () => api.get("/kyc/status").then(setKyc).catch(() => {});
  useEffect(() => { loadKyc(); }, []);
  async function saveKyc(p) { const r = await api.post("/kyc/capture", p); setKycMsg(r.address.note + (r.face ? " · " + r.face : "")); setKyc(r.status); setModal(null); load(); }
  async function deleteFace() { await api.del("/kyc/face"); loadKyc(); }
  const [savedSig, setSavedSig] = useState(null);   // existing signature image (data URL) or null
  const [sigMode, setSigMode] = useState("view");   // view | edit | new
  async function openSign() {
    setSignMsg(""); setSavedSig(null); setSigMode("new"); setShowSign(true);
    try { const r = await api.get(`/auth/signature/${session.user.member_id}`); setSavedSig(r.image); setSigMode("view"); } catch { /* none saved yet */ }
  }
  async function saveSignature(image) {
    setSignBusy(true); setSignMsg("");
    try { await api.post("/auth/signature", { image }); setSavedSig(image); setSigMode("view"); setSignMsg("✓ Signature saved and bound to your signed credential."); }
    catch (e) { setSignMsg("✗ " + e.message); }
    setSignBusy(false);
  }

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
  const activeList = applications.filter((a) => ["PENDING", "APPROVED", "APPROVED_WITH_CONDITIONS", "DISBURSED"].includes(a.status));
  const active = activeList.length;
  const jump = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.add("ring-2", "ring-brand-500");
    setTimeout(() => el.classList.remove("ring-2", "ring-brand-500"), 1800);
  };
  const repaidList = applications.filter((a) => a.status === "REPAID");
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
          <button className="btn-secondary mt-2 w-full" onClick={openSign}>✍️ Sign with pencil</button>
        </div>
        <div className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="CIBIL" value={cibil.cibil_score} sub={<CibilBadge category={cibil.score_category} />} />
            <Stat label="Active loans / apps" value={active} sub={`${applications.length} total applications`} onClick={() => jump("active-loans")} />
            <Stat label="Past loans" value={d.loan_history.length + repaidList.length} sub={`${d.loan_history.filter((l) => l.status === "Active").length} active`} onClick={() => jump("past-loans")} />
          </div>
          <Section title="CIBIL credit report"><CibilReport cibil={cibil} /></Section>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Live KYC: photo, address &amp; face">
          <ul className="space-y-1 text-sm">
            <li className={kyc?.live_capture ? "text-emerald-700" : "text-slate-500"}>{kyc?.live_capture ? "✓" : "○"} Live photo {kyc?.live_capture ? <>saved <span className="font-mono text-xs">({kyc.live_capture.cid.slice(0, 14)}…)</span></> : "not captured yet"}</li>
            <li className={kyc?.live_capture?.address_match === true ? "text-emerald-700" : kyc?.live_capture?.address_match === false ? "text-red-600" : "text-slate-500"}>{kyc?.live_capture?.address_match === true ? "✓" : kyc?.live_capture?.address_match === false ? "✗" : "○"} {kyc?.live_capture?.note || "Address not checked yet"}</li>
            <li className={kyc?.face?.enrolled ? "text-emerald-700" : "text-slate-500"}>{kyc?.face?.enrolled ? "✓ Face enrolled — you can sign in with your face" : "○ Face not enrolled"}</li>
          </ul>
          {kycMsg && <p className="mt-2 text-xs text-slate-600">{kycMsg}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => setModal("kyc")}>{kyc?.live_capture ? "Capture again" : "📸 Capture now"}</button>
            {kyc?.face?.enrolled && <button className="btn-secondary" onClick={deleteFace}>Delete my face data</button>}
          </div>
        </Section>
        <Section title="Pay &amp; messages">
          <p className="mb-3 text-sm text-slate-600">Pay an EMI by scanning the QR code your lender shows. The lender gets a “credited” SMS.</p>
          <div className="flex flex-wrap gap-2"><button className="btn-primary" onClick={() => setModal("scan")}>📷 Scan &amp; pay</button><button className="btn-secondary" onClick={() => setModal("sms")}>📱 SMS inbox</button></div>
        </Section>
      </div>

      <Section title="My balance &amp; payments (card / PhonePe)"><BorrowerMoney /></Section>
      <Section title="Estimate my loan approval"><LoanEstimator member={m} cibilScore={cibil.cibil_score} /></Section>

      <Section id="active-loans" title={`Active loans (${activeList.length})`}>
        {activeList.length === 0 ? <Empty>No active loans right now.</Empty> : (
          <div className="grid gap-3 md:grid-cols-2">
            {activeList.map((a) => {
              const amount = a.approved_amount || a.requested_amount;
              const prog = a.disbursed_amount ? Math.min(100, Math.round(((a.repaid_amount || 0) / a.disbursed_amount) * 100)) : 0;
              return (
                <button key={a.application_id} onClick={() => setModal({ detail: a.application_id })}
                  className="rounded-xl border border-slate-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-xs text-slate-400">{a.application_id}</div>
                      <div className="font-semibold text-slate-900">{a.loan_purpose}</div>
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                  <div className="mt-2 text-xl font-extrabold">{inr(amount)} <span className="text-xs font-normal text-slate-500">/ {a.requested_tenure_months} months</span></div>
                  {a.status === "DISBURSED" ? (
                    <div className="mt-2">
                      <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-emerald-500" style={{ width: `${prog}%` }} /></div>
                      <div className="mt-1 text-xs text-slate-500">Repaid {inr(a.repaid_amount)} of {inr(a.disbursed_amount)} · remaining {inr(a.disbursed_amount - (a.repaid_amount || 0))}</div>
                    </div>
                  ) : <div className="mt-2 text-xs text-slate-500">{a.status === "PENDING" ? "Waiting for lender decision" : "Approved — awaiting disbursement"}</div>}
                </button>
              );
            })}
          </div>
        )}
      </Section>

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
                    <td className="td">{a.agreement_cid ? <button className="text-brand-600 underline" onClick={() => openCid(a.agreement_cid, `agreement_${a.application_id}.pdf`)}>{short(a.agreement_cid, 8, 4)}</button> : "—"}</td>
                    <td className="td text-right"><button className="btn-secondary" onClick={() => setModal({ detail: a.application_id })}>Details</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section id="past-loans" title={`Past loans (${d.loan_history.length + repaidList.length})`}>
        {d.loan_history.length + repaidList.length === 0 ? <Empty>No past loans.</Empty> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {repaidList.map((a) => (
              <button key={a.application_id} onClick={() => setModal({ detail: a.application_id })} className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-left hover:border-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                <div className="flex items-start justify-between gap-2"><div><div className="font-mono text-xs text-slate-400">{a.application_id}</div><div className="font-semibold">{a.loan_purpose}</div></div><StatusBadge status={a.status} /></div>
                <div className="mt-2 text-xl font-extrabold">{inr(a.disbursed_amount)}</div>
                <div className="text-xs text-slate-500">Fully repaid on FinChain</div>
              </button>
            ))}
            {d.loan_history.map((l) => (
              <div key={l.loan_id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><div className="font-mono text-xs text-slate-400">{l.loan_id}</div><div className="font-semibold text-slate-900">{l.loan_type}</div></div>
                  <Badge tone={l.status === "Closed" ? "green" : l.status === "Settled" ? "yellow" : "blue"}>{l.status}</Badge>
                </div>
                <div className="mt-2 text-xl font-extrabold">{inr(l.loan_amount)} <span className="text-xs font-normal text-slate-500">/ {l.tenure_months} months @ {l.interest_rate}%</span></div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  <dt className="text-slate-500">EMI</dt><dd className="text-right font-medium">{inr(l.emi_amount)}</dd>
                  <dt className="text-slate-500">Started</dt><dd className="text-right font-medium">{l.start_date}</dd>
                  <dt className="text-slate-500">Missed EMIs</dt><dd className={`text-right font-medium ${l.missed_emis > 0 ? "text-red-600" : "text-emerald-600"}`}>{l.missed_emis}</dd>
                  <dt className="text-slate-500">Payment rating</dt><dd className="text-right font-medium">{l.payment_rating}</dd>
                  <dt className="text-slate-500">Lender</dt><dd className="text-right font-medium">{l.lender_name}</dd>
                </dl>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="6-month transaction summary"><TransactionHistory transactions={d.transactions} /></Section>

      <div className="grid gap-5">
        <Section title="My documents (stored on simulated IPFS)">
          <div className="space-y-2">
            {docs.map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 text-sm">
                <div><div className="font-semibold">{DOC_LABEL[x.doc_type] || x.doc_type}</div><div className="text-xs text-slate-500">{x.filename} · CID <Hash value={x.cid} /></div></div>
                <div className="flex gap-1"><button className="btn-secondary" onClick={() => openCid(x.cid, x.filename)}>View</button><button className="btn-secondary" onClick={() => downloadCid(x.cid, x.filename)}>⬇</button></div>
              </div>
            ))}
          </div>
          <div className="mt-4 border-t border-slate-100 pt-4"><DocumentUpload onUploaded={load} /></div>
        </Section>
      </div>

      {showSign && (
        <Modal title="Sign with pencil" onClose={() => setShowSign(false)}>
          <div className="p-5">
            <p className="mb-3 text-sm text-slate-600">Your drawn signature is hashed (SHA-256) and that hash is sealed inside your RSA-signed credential. An auditor can later check it has not been altered.</p>
            {sigMode === "view" && savedSig ? (
              <div>
                <div className="label">Your signature on file</div>
                <img src={savedSig} alt="Your saved signature" className="max-h-40 rounded-lg border border-slate-200 bg-white" />
                <div className="mt-2 flex gap-2">
                  <button className="btn-primary" onClick={() => setSigMode("edit")}>✏️ Edit signature</button>
                  <button className="btn-secondary" onClick={() => setSigMode("new")}>Draw a new one</button>
                </div>
              </div>
            ) : (
              <div>
                <SignaturePad key={sigMode} initial={sigMode === "edit" ? savedSig : undefined} onSave={saveSignature} busy={signBusy} label={sigMode === "edit" ? "Save changes" : "Save signature"} />
                {savedSig && <button className="mt-2 text-xs text-slate-500 underline" onClick={() => setSigMode("view")}>Cancel</button>}
              </div>
            )}
            {signMsg && <p className={`mt-3 text-sm font-semibold ${signMsg.startsWith("✓") ? "text-emerald-700" : "text-red-600"}`}>{signMsg}</p>}
          </div>
        </Modal>
      )}
      {modal === "kyc" && <Modal title="Live capture" onClose={() => setModal(null)}><LiveCapture mode="enroll" onDone={saveKyc} onCancel={() => setModal(null)} /></Modal>}
      {modal === "scan" && <Modal title="Scan & pay" onClose={() => setModal(null)}><ScanPay onPaid={() => { load(); setSmsKey((k) => k + 1); }} /></Modal>}
      {modal === "sms" && <Modal title="SMS inbox" onClose={() => setModal(null)}><SmsInbox reloadKey={smsKey} /></Modal>}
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
                {result.agreement ? <><div className="text-xs text-slate-500">CID (SHA-256 of content)</div><Hash value={result.agreement.cid} /><div className="mt-3"><button className="btn-secondary" onClick={() => openCid(result.agreement.cid, result.agreement.filename)}>Open agreement PDF</button></div></> : <p className="text-sm text-slate-400">Not generated.</p>}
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
