import LenderRequests from "../components/LenderRequests.jsx";
import { useCallback, useEffect, useState } from "react";
import { api, inr } from "../api.js";
import { Empty, ErrorBox, Modal, RiskBadge, Section, Spinner, Stat, StatusBadge, Tabs } from "../components/ui.jsx";
import SmsInbox from "../components/SmsInbox.jsx";
import { ReceiveQr } from "../components/PayQr.jsx";
import { LenderOnboarding, Portfolio, Statement } from "../components/Partner.jsx";
import ApplicationDetail from "../components/ApplicationDetail.jsx";

const FILTERS = [["PENDING", "Pending review"], ["APPROVED", "Approved"], ["DISBURSED", "Repayment tracking"], ["REPAID", "Repaid"], ["REJECTED", "Rejected"], ["", "All"]];

function FailureDemo() {
  const [appId, setAppId] = useState("");
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const run = async (kind) => {
    setErr(""); setRes(null);
    try { setRes(await api.post("/blockchain/simulate-failure", { kind, application_id: appId || undefined })); } catch (e) { setErr(e.message); }
  };
  return (
    <Section title="Smart-contract safety demo — failures must revert">
      <div className="flex flex-wrap items-end gap-2">
        <div><label className="label" htmlFor="fd-app">Disbursed application (for overpay)</label><input id="fd-app" className="input w-48 font-mono" placeholder="APP-0340" value={appId} onChange={(e) => setAppId(e.target.value.toUpperCase())} /></div>
        <button className="btn-warn" onClick={() => run("not_disbursed")}>Repay unapproved loan</button>
        <button className="btn-warn" onClick={() => run("overpay")}>Overpay</button>
        <button className="btn-warn" onClick={() => run("unauthorized")}>Unauthorized caller</button>
      </div>
      <ErrorBox error={err} />
      {res && (
        <div className={`mt-3 rounded-lg border p-3 text-sm ${res.reverted ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50"}`}>
          <b>{res.reverted ? "❌ Transaction reverted" : "No revert!"}</b> — <code className="rounded bg-white px-1">revert("{res.reason}")</code>
          <div className="mt-1 text-xs">Caller: {res.signer} · amount ₹{res.attemptedAmount} · expected “{res.expected}” · state unchanged</div>
        </div>
      )}
    </Section>
  );
}

export default function LenderDashboard() {
  const [filter, setFilter] = useState("PENDING");
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  const [stats, setStats] = useState(null);
  const [open, setOpen] = useState(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (filter) params.set("status", filter === "APPROVED" ? "APPROVED" : filter);
      if (q) params.set("q", q);
      let r = await api.get(`/loans?${params}`);
      if (filter === "APPROVED") { const r2 = await api.get(`/loans?${new URLSearchParams({ limit: "100", status: "APPROVED_WITH_CONDITIONS", ...(q ? { q } : {}) })}`); r = { total: r.total + r2.total, applications: [...r.applications, ...r2.applications] }; }
      setList(r); setStats(await api.get("/admin/stats")); setErr("");
    } catch (e) { setErr(e.message); }
  }, [filter, q]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const s = Object.fromEntries((stats?.by_status || []).map((x) => [x.name, x.value]));
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Lender console</h1>
        <p className="text-sm text-slate-500">Review AI-scored applications, decide with reasons, disburse test ETH and track repayments.</p>
      </div>
      {stats && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="Pending" value={s.PENDING || 0} tone="text-amber-600" />
          <Stat label="Approved" value={(s.APPROVED || 0) + (s.APPROVED_WITH_CONDITIONS || 0)} tone="text-emerald-600" />
          <Stat label="Active loans" value={s.DISBURSED || 0} tone="text-brand-600" />
          <Stat label="Disbursed" value={inr(stats.total_disbursed)} />
          <Stat label="Repaid" value={inr(stats.total_repaid)} />
        </div>
      )}
      <Section title="New lender requests"><LenderRequests /></Section>
      <Section title="Lender partnership"><LenderOnboarding /></Section>
      <Section title="Balance &amp; deductions"><Statement /></Section>
      <Section title="My borrowers"><Portfolio /></Section>
      <Section title="Applications" action={<input aria-label="Search applications" className="input w-60" placeholder="Search ID / name…" value={q} onChange={(e) => setQ(e.target.value)} />}>
        <div className="mb-4 overflow-x-auto"><Tabs tabs={FILTERS} value={filter} onChange={setFilter} /></div>
        <ErrorBox error={err} onRetry={load} />
        {!list ? <Spinner /> : list.applications.length === 0 ? <Empty>No applications in this view.</Empty> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead><tr>{["Application", "Applicant", "Purpose", "Amount", "CIBIL", "AI risk", "Status", filter === "DISBURSED" ? "Repayment" : "Applied", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.applications.map((a) => {
                  const level = a.ml_risk_level || a.risk_level;
                  const prog = a.disbursed_amount ? Math.round(((a.repaid_amount || 0) / a.disbursed_amount) * 100) : 0;
                  return (
                    <tr key={a.application_id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(a.application_id)}>
                      <td className="td font-mono text-xs">{a.application_id}{a.source === "platform" && <span className="ml-1 rounded bg-brand-100 px-1 text-[10px] font-bold text-brand-700">NEW</span>}</td>
                      <td className="td">{a.applicant_name}</td><td className="td">{a.loan_purpose}</td>
                      <td className="td">{inr(a.approved_amount || a.requested_amount)}</td><td className="td">{a.cibil_score}</td>
                      <td className="td"><RiskBadge level={level} /></td><td className="td"><StatusBadge status={a.status} /></td>
                      <td className="td">{filter === "DISBURSED" ? <div className="w-28"><div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-emerald-500" style={{ width: `${prog}%` }} /></div><div className="mt-0.5 text-[10px] text-slate-500">{inr(a.repaid_amount)} / {inr(a.disbursed_amount)}</div></div> : a.application_date}</td>
                      <td className="td text-right"><button className="btn-secondary">Review</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-400">{list.applications.length} of {list.total} shown</p>
          </div>
        )}
      </Section>
      <Section title="My payment QR (receive money)"><ReceiveQr /></Section>
      <Section title="SMS inbox — payment credited alerts &amp; OTPs"><SmsInbox /></Section>
      <FailureDemo />
      {open && <Modal title="Application review" wide onClose={() => setOpen(null)}><ApplicationDetail id={open} role="lender" onChanged={load} /></Modal>}
    </div>
  );
}
