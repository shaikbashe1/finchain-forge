import LenderRequests from "../components/LenderRequests.jsx";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, fmtTime, inr, openCid } from "../api.js";
import SmsInbox from "../components/SmsInbox.jsx";
import { ReceiveQr } from "../components/PayQr.jsx";
import { Badge, CibilBadge, ErrorBox, Hash, Modal, RiskBadge, Section, Spinner, Stat, StatusBadge, Tabs } from "../components/ui.jsx";
import { FraudAlerts, PartnerReview, Portfolio, Statement } from "../components/Partner.jsx";
import ApplicationDetail from "../components/ApplicationDetail.jsx";
import { featureLabel } from "../components/ShapExplanation.jsx";

const RISK_COLORS = { Low: "#10b981", Medium: "#f59e0b", High: "#ef4444" };

const SearchBox = ({ value, onChange, placeholder, label }) => (
  <input aria-label={label} type="search" className="input w-64" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
);
const matches = (q, ...fields) => { const t = q.trim().toLowerCase(); return !t || fields.some((f) => String(f ?? "").toLowerCase().includes(t)); };
const NoMatch = ({ q }) => <p className="py-6 text-center text-sm text-slate-400">No results for “{q}”.</p>;

function Members() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [r, setR] = useState(null);
  const [err, setErr] = useState("");
  const size = 20;
  useEffect(() => {
    const t = setTimeout(() => api.get(`/members?q=${encodeURIComponent(q)}&limit=${size}&offset=${page * size}`).then((d) => { setR(d); setErr(""); }).catch((e) => setErr(e.message)), 200);
    return () => clearTimeout(t);
  }, [q, page]);
  return (
    <Section title={`All members${r ? ` (${r.total})` : ""}`} action={<input aria-label="Search members" className="input w-64" placeholder="Search name, ID, city, Aadhaar…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />}>
      <ErrorBox error={err} />
      {!r ? <Spinner /> : (
        <>
          <div className="overflow-x-auto"><table className="min-w-full text-sm">
            <thead><tr>{["ID", "Name", "City", "Employment", "Income", "CIBIL", "Aadhaar", "Status", "Flags"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{r.members.map((m) => (
              <tr key={m.member_id} className={m.duplicate_aadhaar_flag ? "bg-red-50" : ""}>
                <td className="td font-mono text-xs">{m.member_id}</td><td className="td font-medium">{m.full_name}</td><td className="td">{m.city}</td><td className="td">{m.employment_type}</td>
                <td className="td">{inr(m.annual_income)}</td><td className="td">{m.cibil_score} <CibilBadge category={m.score_category} /></td><td className="td font-mono text-xs">{m.masked_aadhaar}</td>
                <td className="td"><Badge tone={m.verification_status === "VERIFIED" ? "green" : m.verification_status === "PENDING" ? "yellow" : "gray"}>{m.verification_status}</Badge></td>
                <td className="td">{m.duplicate_aadhaar_flag && <Badge tone="red">DUP AADHAAR</Badge>}{m.created_via === "registration" && <Badge tone="indigo">NEW</Badge>}</td>
              </tr>))}</tbody>
          </table></div>
          <div className="mt-3 flex items-center justify-between text-sm">
            <span className="text-slate-500">Page {page + 1} of {Math.max(1, Math.ceil(r.total / size))}</span>
            <div className="flex gap-2"><button className="btn-secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Prev</button><button className="btn-secondary" disabled={(page + 1) * size >= r.total} onClick={() => setPage(page + 1)}>Next</button></div>
          </div>
        </>
      )}
    </Section>
  );
}

function Loans({ initialStatus = "" }) {
  const [status, setStatus] = useState(initialStatus);
  const [r, setR] = useState(null);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => { api.get(`/loans?limit=150${status ? `&status=${status}` : ""}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`).then(setR).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [status, q]);
  return (
    <Section title={`Loans overview${r ? ` (${r.total})` : ""}`} action={<div className="flex flex-wrap gap-2"><SearchBox label="Search loans" placeholder="Search name, member ID, APP ID…" value={q} onChange={setQ} />
      <select aria-label="Filter status" className="input w-52" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All statuses</option>{["PENDING", "APPROVED", "APPROVED_WITH_CONDITIONS", "REJECTED", "DISBURSED", "REPAID"].map((s) => <option key={s}>{s}</option>)}
      </select></div>}>
      {!r ? <Spinner /> : r.applications.length === 0 ? <NoMatch q={q} /> : (
        <div className="max-h-[520px] overflow-auto"><table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-white"><tr>{["ID", "Applicant", "Purpose", "Amount", "Risk", "Status", "Applied"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{r.applications.map((a) => (
            <tr key={a.application_id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(a.application_id)}>
              <td className="td font-mono text-xs">{a.application_id}</td><td className="td">{a.applicant_name}</td><td className="td">{a.loan_purpose}</td><td className="td">{inr(a.requested_amount)}</td>
              <td className="td"><RiskBadge level={a.risk_level} /></td><td className="td"><StatusBadge status={a.status} /></td><td className="td">{a.application_date}</td></tr>))}</tbody>
        </table></div>
      )}
      {open && <Modal title="Application: review & decide" wide onClose={() => setOpen(null)}><ApplicationDetail id={open} role="admin" /></Modal>}
    </Section>
  );
}

function Activity() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const load = useCallback(() => api.get("/admin/activity?limit=500").then((d) => setRows(d.activity)).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  return (
    <Section title="System activity log" action={<div className="flex gap-2"><SearchBox label="Search activity" placeholder="Search user ID, action, detail…" value={q} onChange={setQ} /><button className="btn-secondary" onClick={load}>Refresh</button></div>}>
      {!rows ? <Spinner /> : rows.filter((r) => matches(q, r.actor, r.role, r.action, r.detail)).length === 0 ? <NoMatch q={q} /> : (
        <div className="max-h-[520px] overflow-auto"><table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-white"><tr>{["Time", "Actor", "Role", "Action", "Detail"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.filter((r) => matches(q, r.actor, r.role, r.action, r.detail)).map((r) => (
            <tr key={r.id} className={/FRAUD|FAILED|TAMPER/.test(r.action) ? "bg-red-50" : ""}><td className="td whitespace-nowrap text-xs">{fmtTime(r.ts)}</td><td className="td text-xs">{r.actor}</td><td className="td"><Badge>{r.role}</Badge></td>
              <td className="td font-semibold">{r.action}</td><td className="td max-w-md truncate font-mono text-xs text-slate-500" title={r.detail}>{r.detail}</td></tr>))}</tbody>
        </table></div>
      )}
    </Section>
  );
}

function Model() {
  const [m, setM] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/ml/model-info").then(setM).catch((e) => setErr(e.message)); }, []);
  if (err) return <ErrorBox error={err} />;
  if (!m) return <Spinner />;
  const imp = Object.entries(m.feature_importance).map(([k, v]) => ({ name: featureLabel(k), value: +(v * 100).toFixed(1) }));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Model" value="Random Forest" sub={`${m.n_estimators} trees`} /><Stat label="Test accuracy" value={`${(m.test_accuracy * 100).toFixed(1)}%`} />
        <Stat label="5-fold CV" value={`${(m.cv_accuracy_mean * 100).toFixed(1)}%`} sub={`± ${(m.cv_accuracy_std * 100).toFixed(1)}`} /><Stat label="Training rows" value={m.training_rows} />
      </div>
      <Section title="Feature importance (%)"><div style={{ height: 420 }}><ResponsiveContainer><BarChart data={imp} layout="vertical" margin={{ left: 20 }}><CartesianGrid horizontal={false} stroke="#e2e8f0" /><XAxis type="number" /><YAxis type="category" dataKey="name" width={190} tick={{ fontSize: 12 }} /><Tooltip /><Bar dataKey="value" fill="#6366f1" radius={3} /></BarChart></ResponsiveContainer></div></Section>
      <Section title="Fairness"><p className="text-sm text-slate-600">Protected attributes excluded from training: <b>{m.excluded_protected_attributes.join(", ")}</b>. {m.disclaimer}.</p>
        <table className="mt-3 text-sm"><thead><tr><th className="th">true \ predicted</th>{m.confusion_matrix.labels.map((l) => <th key={l} className="th">{l}</th>)}</tr></thead>
          <tbody>{m.confusion_matrix.matrix.map((row, i) => <tr key={i} className="border-t border-slate-100"><td className="td font-semibold">{m.confusion_matrix.labels[i]}</td>{row.map((v, j) => <td key={j} className={`td ${i === j ? "font-bold text-emerald-700" : ""}`}>{v}</td>)}</tr>)}</tbody></table></Section>
    </div>
  );
}

const EVENT_LABEL = { MEMBER_REGISTERED: "Member registered", APPLICATION_SUBMITTED: "Application submitted", RISK_SCORED: "AI risk scored", LENDER_DECISION: "Lender decision", DISBURSEMENT: "Disbursement", REPAYMENT: "Repayment", DOCUMENT_UPLOADED: "Document stored", SIGNATURE_SAVED: "Signature anchored", TRANCHE_DISBURSED: "Year-wise payout", CUSTOM: "Custom note" };

function ChainEvents() {
  const [q, setQ] = useState("");
  const [r, setR] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/admin/chain-events").then(setR).catch((e) => setErr(e.message)); }, []);
  return (
    <Section title={`On-chain events${r ? ` (${r.total})` : ""}`} action={<SearchBox label="Search events" placeholder="Search APP/MEM ID, event, hash…" value={q} onChange={setQ} />}>
      <ErrorBox error={err} />
      {!r ? <Spinner /> : r.events.filter((e) => matches(q, e.chain_key, e.event_type, EVENT_LABEL[e.event_type], e.data_hash, e.tx_hash, e.block_number)).length === 0 ? <NoMatch q={q} /> : (
        <div className="max-h-[560px] overflow-auto"><table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-white"><tr>{["Record", "#", "Event", "Data hash", "Tx hash", "Block", "Time"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{r.events.filter((e) => matches(q, e.chain_key, e.event_type, EVENT_LABEL[e.event_type], e.data_hash, e.tx_hash, e.block_number)).map((e) => (
            <tr key={e.id}><td className="td font-mono text-xs">{e.chain_key}</td><td className="td">{e.idx}</td><td className="td font-medium">{EVENT_LABEL[e.event_type] || e.event_type}</td>
              <td className="td"><Hash value={e.data_hash} /></td><td className="td"><Hash value={e.tx_hash} /></td><td className="td">{e.block_number}</td><td className="td whitespace-nowrap text-xs">{fmtTime(e.block_ts)}</td></tr>))}</tbody>
        </table></div>
      )}
    </Section>
  );
}

function Documents() {
  const [q, setQ] = useState("");
  const [r, setR] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/admin/documents").then(setR).catch((e) => setErr(e.message)); }, []);
  const label = { AADHAAR: "Aadhaar card", SALARY_SLIP: "Salary slip", LOAN_AGREEMENT: "Loan agreement", BANK_STATEMENT: "Bank statement", OTHER: "Other" };
  return (
    <Section title={`IPFS documents${r ? ` (${r.total})` : ""}`} action={<SearchBox label="Search documents" placeholder="Search member name/ID, file, CID…" value={q} onChange={setQ} />}>
      <ErrorBox error={err} />
      {!r ? <Spinner /> : r.documents.filter((d) => matches(q, d.full_name, d.member_id, d.application_id, d.filename, d.cid, label[d.doc_type], d.doc_type)).length === 0 ? <NoMatch q={q} /> : (
        <div className="max-h-[560px] overflow-auto"><table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-white"><tr>{["Type", "File", "Member", "Application", "CID", "Size", "Uploaded", ""].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{r.documents.filter((d) => matches(q, d.full_name, d.member_id, d.application_id, d.filename, d.cid, label[d.doc_type], d.doc_type)).map((d) => (
            <tr key={d.id}><td className="td font-medium">{label[d.doc_type] || d.doc_type}</td><td className="td text-xs">{d.filename}</td>
              <td className="td text-xs">{d.full_name ? `${d.full_name} (${d.member_id})` : "—"}</td><td className="td font-mono text-xs">{d.application_id || "—"}</td>
              <td className="td"><Hash value={d.cid} /></td><td className="td">{d.size} B</td><td className="td whitespace-nowrap text-xs">{fmtTime(d.uploaded_at)}</td>
              <td className="td"><button className="btn-secondary" onClick={() => openCid(d.cid, d.filename)}>View</button></td></tr>))}</tbody>
        </table></div>
      )}
    </Section>
  );
}

export default function AdminDashboard() {
  const [tab, setTab] = useState("overview");
  const [loanFilter, setLoanFilter] = useState("");
  const go = (t, f = "") => { setLoanFilter(f); setTab(t); };
  const [s, setS] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/admin/stats").then(setS).catch((e) => setErr(e.message)); }, []);
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4">
      <h1 className="text-2xl font-extrabold text-slate-900">Admin console</h1>
      <Tabs value={tab} onChange={setTab} tabs={[["overview", "Overview"], ["partners", "Partners"], ["money", "Money"], ["fraud", "Fraud"], ["members", "Members"], ["loans", "Loans"], ["events", "On-chain events"], ["docs", "Documents"], ["activity", "Activity log"], ["sms", "SMS inbox"], ["model", "AI model"]]} />
      <ErrorBox error={err} />
      {tab === "overview" && (s ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Members" value={s.members} onClick={() => go("members")} /><Stat label="Applications" value={s.applications} sub={`${s.pending} pending`} onClick={() => go("loans")} />
            <Stat label="Total requested" value={inr(s.total_requested)} sub="across all applications" onClick={() => go("loans")} /><Stat label="On-chain events" value={s.chain_events} sub="click to see hashes" onClick={() => go("events")} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Pending review" value={s.pending} tone="text-amber-600" onClick={() => go("loans", "PENDING")} />
            <Stat label="IPFS documents" value={s.documents} onClick={() => go("docs")} />
            <Stat label="Disbursed" value={inr(s.total_disbursed)} onClick={() => go("loans", "DISBURSED")} />
            <Stat label="Repaid" value={inr(s.total_repaid)} onClick={() => go("loans", "DISBURSED")} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Section title="Risk distribution"><div className="h-72"><ResponsiveContainer><PieChart>
              <Pie data={s.risk_distribution} dataKey="value" nameKey="name" outerRadius={100} label={({ name, value }) => `${name}: ${value}`}>{s.risk_distribution.map((d) => <Cell key={d.name} fill={RISK_COLORS[d.name]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer></div></Section>
            <Section title="Applications by status"><div className="h-72"><ResponsiveContainer><BarChart data={s.by_status}><CartesianGrid vertical={false} stroke="#e2e8f0" /><XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-15} height={50} /><YAxis /><Tooltip /><Bar dataKey="value" fill="#6366f1" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Section>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Section title={`Fraud flags — duplicate Aadhaar (${s.duplicate_aadhaar_groups.length} groups)`}>
              <ul className="max-h-60 space-y-1 overflow-auto text-sm">{s.duplicate_aadhaar_groups.map((g) => <li key={g.aadhaar} className="flex justify-between rounded bg-red-50 px-3 py-1.5"><span className="font-mono text-xs">{g.aadhaar}</span><span className="font-semibold text-red-700">{g.members.join(" ↔ ")}</span></li>)}</ul>
            </Section>
            <Section title="Blockchain">
              {s.blockchain.connected ? <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-sm"><dt className="text-slate-500">Status</dt><dd><Badge tone="green">Connected</Badge></dd><dt className="text-slate-500">Contract</dt><dd><Hash value={s.blockchain.contractAddress} /></dd><dt className="text-slate-500">Chain / block</dt><dd>{s.blockchain.chainId} / {s.blockchain.blockNumber}</dd><dt className="text-slate-500">Loans on-chain</dt><dd>{s.blockchain.totalLoans}</dd></dl>
                : <ErrorBox error={`Blockchain offline: ${s.blockchain.error}`} />}
            </Section>
          </div>
        </div>) : <Spinner />)}
      {tab === "partners" && <Section title="New lender requests"><LenderRequests admin /></Section>}
      {tab === "partners" && <Section title="Lender partner verification"><PartnerReview role="admin" /></Section>}
      {tab === "partners" && <Section title="Lender deposit &amp; borrowers"><Portfolio /></Section>}
      {tab === "money" && <Section title="Balance, profit share &amp; deductions"><Statement /></Section>}
      {tab === "fraud" && <Section title="Fraud alerts"><FraudAlerts /></Section>}
      {tab === "members" && <Members />}
      {tab === "loans" && <Loans key={loanFilter} initialStatus={loanFilter} />}
      {tab === "events" && <ChainEvents />}
      {tab === "docs" && <Documents />}
      {tab === "activity" && <Activity />}
      {tab === "sms" && <><Section title="My payment QR (receive money)"><ReceiveQr /></Section><Section title="SMS inbox"><SmsInbox /></Section></>}
      {tab === "model" && <Model />}
    </div>
  );
}
