// Lender partnership, sandbox payments, balances and fraud alerts. All money here is simulated.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtTime, inr, openCid } from "../api.js";
import LiveCapture from "./LiveCapture.jsx";
import { Badge, Empty, ErrorBox, Modal, Section, Spinner, Stat } from "./ui.jsx";

// data reloads by itself every 5 seconds; the Refresh button reloads now and shows when it last did
const useLoad = (path) => {
  const [data, setData] = useState(null), [err, setErr] = useState(""), [at, setAt] = useState(null);
  const load = useCallback(() => api.get(path).then((d) => { setData(d); setErr(""); setAt(new Date()); }).catch((e) => setErr(e.message)), [path]);
  useEffect(() => { load(); const t = setInterval(() => !document.hidden && load(), 5000); return () => clearInterval(t); }, [load]);
  load.at = at;
  return [data, load, err, setData];
};
function Refresh({ load }) {
  const [busy, setBusy] = useState(false);
  const click = async () => { setBusy(true); await Promise.all([load(), new Promise((r) => setTimeout(r, 500))]); setBusy(false); };
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn-secondary" onClick={click} disabled={busy}>{busy ? "Refreshing…" : "⟳ Refresh"}</button>
      <span className="text-xs text-slate-400" role="status">{load.at ? `Updated ${load.at.toLocaleTimeString("en-IN")} · updates every 5 s` : ""}</span>
    </div>
  );
}
const readFile = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
const Table = ({ head, rows, onRow }) => (rows.length === 0 ? <Empty>Nothing yet.</Empty> : (
  <div className="max-h-80 overflow-auto"><table className="min-w-full text-sm">
    <thead><tr>{head.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-100">{rows.map((r, i) => <tr key={i} className={onRow ? "cursor-pointer hover:bg-slate-50" : ""} onClick={onRow && (() => onRow(i))}>{r.map((c, j) => <td key={j} className="td">{c}</td>)}</tr>)}</tbody>
  </table></div>));

export function SandboxPay({ defaultAmount, applicationId, onPaid }) {
  const [f, setF] = useState({ method: "CREDIT_CARD", amount: defaultAmount || "", card_number: "4111 1111 1111 1111", expiry: "12/30", cvv: "123", upi_id: "demo@testupi" });
  const [step, setStep] = useState(null), [otp, setOtp] = useState(""), [done, setDone] = useState(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const run = async (fn) => { setBusy(true); setErr(""); try { await fn(); } catch (e) { setErr(e.message); } setBusy(false); };
  const start = (e) => { e.preventDefault(); run(async () => { setDone(null); setStep(await api.post("/partner/pay/start", { ...f, application_id: applicationId })); setOtp(""); }); };
  const confirm = (e) => { e.preventDefault(); run(async () => { const r = await api.post("/partner/pay/confirm", { id: step.id, otp }); setDone(r); setStep(null); onPaid?.(); }); };
  const field = (k, label) => <label className="block"><span className="label">{label}</span><input className="input" value={f[k]} onChange={set(k)} required /></label>;
  return (
    <div className="max-w-md space-y-3">
      <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">SANDBOX: test numbers only. Never enter a real card or UPI ID. No money moves.</p>
      {!step ? (
        <form onSubmit={start} className="space-y-2">
          <label className="block"><span className="label">Pay with</span><select className="input" value={f.method} onChange={set("method")}><option value="CREDIT_CARD">Credit card</option><option value="DEBIT_CARD">Debit card</option><option value="PHONEPE">PhonePe (UPI)</option></select></label>
          {field("amount", "Amount (₹)")}
          {f.method === "PHONEPE" ? field("upi_id", "Test UPI ID") : <>{field("card_number", "Test card number")}<div className="grid grid-cols-2 gap-2">{field("expiry", "Expiry MM/YY")}{field("cvv", "CVV")}</div></>}
          <button className="btn-primary" disabled={busy}>{busy ? "Checking…" : "Send verification code"}</button>
        </form>
      ) : (
        <form onSubmit={confirm} className="space-y-2">
          <p className="text-sm">{step.label} · {inr(step.amount)}<br />Demo bank code: <b className="font-mono">{step.demo_otp}</b></p>
          <label className="block"><span className="label">Verification code</span><input className="input" inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} required /></label>
          <div className="flex gap-2"><button className="btn-primary" disabled={busy}>{busy ? "Paying…" : "Verify and pay"}</button><button type="button" className="btn-secondary" onClick={() => setStep(null)}>Cancel</button></div>
        </form>
      )}
      <ErrorBox error={err} />
      {done && <p className="text-sm font-semibold text-emerald-700">✓ Paid {inr(done.amount)} by {done.label}{done.remaining != null ? ` · remaining on loan ${inr(done.remaining)}` : ""}</p>}
    </div>
  );
}

function VoiceRecorder({ onDone }) {
  const rec = useRef(null), [on, setOn] = useState(false), [err, setErr] = useState("");
  async function start() {
    setErr("");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(s), chunks = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => { s.getTracks().forEach((t) => t.stop()); setOn(false); try { await onDone(await readFile(new Blob(chunks, { type: r.mimeType.split(";")[0] }))); } catch (e) { setErr(e.message); } };
      rec.current = r; r.start(); setOn(true); setTimeout(() => r.state === "recording" && r.stop(), 8000);
    } catch { setErr("Microphone is not available. Allow microphone access and try again."); }
  }
  return <div className="space-y-1"><button type="button" className={on ? "btn-warn" : "btn-secondary"} onClick={() => (on ? rec.current.stop() : start())}>{on ? "■ Stop recording" : "🎙 Record voice (max 8 s)"}</button><p className="text-xs text-slate-500">Say: “I am joining FinChain as a lender.”</p><ErrorBox error={err} /></div>;
}

async function deviceThumb() {
  if (!window.PublicKeyCredential) throw new Error("This browser has no device fingerprint support");
  const { challenge } = await api.get("/partner/thumb/challenge");
  const bytes = Uint8Array.from(atob(challenge.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const cred = await navigator.credentials.create({ publicKey: { challenge: bytes, rp: { name: "FinChain Forge" }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "lender", displayName: "Lender" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" }, timeout: 60000 } });
  return btoa(String.fromCharCode(...new Uint8Array(cred.response.clientDataJSON)));
}

export function LenderOnboarding() {
  const [d, load, loadErr, setD] = useLoad("/partner/me");
  const [company, setCompany] = useState(""), [email, setEmail] = useState(""), [sent, setSent] = useState(null), [otp, setOtp] = useState("");
  const [accept, setAccept] = useState(false), [camera, setCamera] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!d) return loadErr ? <ErrorBox error={loadErr} onRetry={load} /> : <Spinner />;
  const p = d.partner || {};
  const run = async (fn) => { setBusy(true); setErr(""); try { const r = await fn(); if (r?.min_deposit) setD(r); } catch (e) { setErr(e.message); } setBusy(false); };
  const Done = ({ ok, children }) => <h4 className="text-sm font-bold">{ok ? "✅" : "⬜"} {children}</h4>;
  if (p.status === "EXIT_REQUESTED" || p.status === "EXITED") return (
    <div className="space-y-2 text-sm">
      <p><Badge tone="yellow">{p.status === "EXITED" ? "You have left the platform" : "Exit requested: waiting for Admin to return your money"}</Badge></p>
      <p>The money returned to you and the amount still with borrowers are shown under Balance &amp; deductions. Borrower repayments are returned to you as they arrive.</p>
      {p.status === "EXIT_REQUESTED" && <button className="btn-primary" disabled={busy} onClick={() => run(() => api.post("/partner/exit/cancel"))}>Cancel: stay on the platform</button>}
      {p.status === "EXITED" && <button className="btn-secondary" onClick={() => run(() => api.post("/partner/reset"))}>Join again</button>}
      <ErrorBox error={err} />
    </div>
  );
  if (p.status === "APPROVED" || p.status === "PENDING_ADMIN") return (
    <div className="space-y-2 text-sm">
      <p><Badge tone={p.status === "APPROVED" ? "green" : "yellow"}>{p.status === "APPROVED" ? "Verified partner" : "Waiting for Admin approval"}</Badge> {p.company} · {p.company_email}</p>
      <p>Deposited {inr(d.deposited)} · Admin receives {d.admin_share * 100}% of your profit (interest){p.auditor_by ? " · ✓ Auditor verified" : ""}</p>
      {p.status === "APPROVED" && <><details><summary className="cursor-pointer font-semibold text-brand-700">Add more money</summary><div className="mt-2"><SandboxPay onPaid={load} /></div></details>
        <button className="btn-warn mr-3" onClick={() => window.confirm("Leave the platform? No new loans can be given and your money will be returned.") && run(() => api.post("/partner/exit"))}>Leave platform and get my money back</button>
        <button className="text-xs text-slate-500 underline" onClick={() => window.confirm("Restart verification? You cannot approve loans until Admin approves you again.") && run(() => api.post("/partner/reset"))}>Restart verification (demo)</button></>}
      <ErrorBox error={err} />
    </div>
  );
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">Complete these steps to become a lending partner. Until Admin approves you, you cannot approve or pay out loans.</p>
      {p.status === "REJECTED" && <ErrorBox error={`Admin rejected: ${p.admin_note}. Fix and submit again.`} />}
      <div className="space-y-2">
        <Done ok={!!p.email_verified}>1. Company email {p.email_verified ? `(${p.company_email})` : ""}</Done>
        {!p.email_verified && (!sent ? (
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => setSent(await api.post("/partner/company", { company, email }))); }}>
            <input aria-label="Company name" className="input w-52" placeholder="Company name" value={company} onChange={(e) => setCompany(e.target.value)} required />
            <input aria-label="Company email" type="email" className="input w-64" placeholder="you@yourcompany.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <button className="btn-primary" disabled={busy}>Send code</button>
          </form>
        ) : (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api.post("/partner/company/verify", { otp }); setSent(null); return r; }); }}>
            <input aria-label="Email code" className="input w-40" placeholder="6-digit code" value={otp} onChange={(e) => setOtp(e.target.value)} required />
            <button className="btn-primary" disabled={busy}>Verify</button><button type="button" className="btn-secondary" onClick={() => setSent(null)}>Back</button>
            <span className="text-xs text-slate-500">{sent.demo_otp ? <>Demo code: <b className="font-mono">{sent.demo_otp}</b></> : "Code sent to your inbox"}</span>
          </form>
        ))}
      </div>
      {p.email_verified ? <>
        <div className="space-y-2"><Done ok={!!p.id_card_cid}>2. Company ID card (image or PDF, under 1 MB)</Done>
          <input aria-label="Company ID card" type="file" accept="image/png,image/jpeg,application/pdf" onChange={(e) => { const f = e.target.files[0]; if (f) run(async () => api.post("/partner/idcard", { file: await readFile(f) })); }} /></div>
        <div className="space-y-2"><Done ok={!!p.photo_cid}>3. Live photo with face detection {p.photo_cid && !p.face_checked ? "(no face found - Admin will check)" : ""}</Done>
          <button type="button" className="btn-secondary" onClick={() => setCamera(true)}>📸 Take photo</button></div>
        <div className="space-y-2"><Done ok={!!p.voice_cid}>4. Voice sample</Done><VoiceRecorder onDone={(audio) => run(() => api.post("/partner/voice", { audio }))} /></div>
        <div className="space-y-2"><Done ok={!!p.thumb_ok}>5. Thumbprint (optional: uses this device's fingerprint or PIN unlock)</Done>
          <button type="button" className="btn-secondary" onClick={() => run(async () => api.post("/partner/thumb", { client_data: await deviceThumb() }))}>👆 Verify on this device</button></div>
        <div className="space-y-2"><Done ok={d.deposited >= d.min_deposit}>6. Minimum deposit {inr(d.min_deposit)} (deposited {inr(d.deposited)})</Done>
          {d.deposited < d.min_deposit && <SandboxPay defaultAmount={d.min_deposit - d.deposited} onPaid={load} />}</div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> I agree to partner with the Admin and give {d.admin_share * 100}% of my profit (interest) to the Admin.</label>
        <button className="btn-primary" disabled={busy} onClick={() => run(() => api.post("/partner/submit", { accept_share: accept }))}>Send to Admin for approval</button>
      </> : null}
      <ErrorBox error={err} />
      {camera && <Modal title="Live photo" onClose={() => setCamera(false)}><LiveCapture mode="enroll" onCancel={() => setCamera(false)} onDone={async (x) => { setD(await api.post("/partner/photo", x)); setCamera(false); }} /></Modal>}
    </div>
  );
}

export function Statement() {
  const [s, load, err] = useLoad("/partner/statement");
  if (!s) return err ? <ErrorBox error={err} onRetry={load} /> : <Spinner />;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Available balance" value={inr(s.available)} tone="text-emerald-600" />
        <Stat label="Deposited" value={inr(s.deposited)} />
        <Stat label="Lent out" value={inr(s.lent)} />
        <Stat label="Repaid" value={inr(s.repaid)} />
        <Stat label="Admin share (10%)" value={inr(s.admin_share)} sub={`of ${inr(s.profit)} profit`} />
        {s.returned > 0 && <Stat label="Returned to lender" value={inr(s.returned)} />}
      </div>
      <Refresh load={load} />
      <Table head={["Date", "Entry", "Detail", "Money in", "Money out", "Balance"]} rows={s.entries.map((e) => [fmtTime(e.date), e.type, e.detail, e.credit ? inr(e.credit) : "—", e.debit ? inr(e.debit) : "—", inr(e.balance)])} />
    </div>
  );
}

const STATE = { PENDING: ["yellow", "Waiting for approval"], APPROVED: ["green", "Approved, money not paid yet"], APPROVED_WITH_CONDITIONS: ["blue", "Approved (reduced), money not paid yet"],
  DISBURSED: ["indigo", "Approved and paid, repaying"], REPAID: ["green", "Fully repaid"], REJECTED: ["red", "Rejected"] };
const State = ({ status }) => { const [tone, text] = STATE[status] || ["gray", status]; return <Badge tone={tone}>{text}</Badge>; };

const History = ({ rows }) => <Table head={["Date", "Entry", "Detail", "Money in", "Money out"]} rows={rows.map((h) => [fmtTime(h.date), h.type, h.detail, h.in ? inr(h.in) : "—", h.out ? inr(h.out) : "—"])} />;

function BorrowerDetail({ id }) {
  const [d, load, err] = useLoad(`/partner/borrower/${id}`);
  if (!d) return err ? <ErrorBox error={err} onRetry={load} /> : <Spinner />;
  const s = d.summary;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Loan given" value={inr(s.given)} />
        <Stat label="Paid back" value={inr(s.paid)} />
        <Stat label="Pending" value={inr(s.pending)} tone="text-amber-600" />
        <Stat label="Balance in account" value={inr(s.available)} tone="text-emerald-600" />
      </div>
      {d.loans.map((a) => (
        <div key={a.application_id} className="rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><b className="font-mono">{a.application_id}</b><State status={a.status} /></div>
          <p className="mt-1">{a.loan_purpose} · asked {inr(a.requested_amount)}{a.approved_amount ? ` · approved ${inr(a.approved_amount)}` : ""}{a.disbursed_amount ? ` · paid out ${inr(a.disbursed_amount)} · paid back ${inr(a.repaid_amount || 0)} · pending ` : ""}{a.disbursed_amount ? <b>{inr(a.pending)}</b> : null}</p>
          <p className="text-xs text-slate-500">Applied {a.application_date} · AI risk {a.ml_risk_level || "not scored"}{a.decided_by ? ` · decided by ${a.decided_by} on ${fmtTime(a.decided_at)}` : " · no decision yet"}{a.decision_reason ? ` · ${a.decision_reason}` : ""}</p>
        </div>
      ))}
      <h4 className="text-sm font-bold">Transaction history</h4>
      <History rows={d.history} />
    </div>
  );
}

export function Portfolio() {
  const [open, setOpen] = useState(null);
  const [d, load, err] = useLoad("/partner/overview");
  if (!d) return err ? <ErrorBox error={err} onRetry={load} /> : <Spinner />;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Lender fixed deposit" value={inr(d.deposited)} />
        <Stat label="Users given credit" value={d.credited_users} />
        <Stat label="Users sharing profit" value={d.share_users} sub={`${inr(d.admin_share)} to Admin`} />
        <Stat label="Pending from users" value={inr(d.pending)} tone="text-amber-600" />
        <Stat label="Available with lender" value={inr(d.available)} tone="text-emerald-600" sub={d.returned ? `${inr(d.returned)} returned` : undefined} />
      </div>
      <Refresh load={load} />
      <p className="text-xs font-semibold text-brand-700">Click a borrower to see all details.</p>
      <Table onRow={(i) => setOpen(d.borrowers[i])} head={["Borrower", "Approval", "Given", "Total to repay", "Paid back", "Pending", "Balance in account", "Admin share"]}
        rows={d.borrowers.map((b) => [<button type="button" className="text-left font-semibold text-brand-700 underline">{b.name}<div className="font-mono text-[11px] text-slate-400">{b.member_id}</div></button>,
          <div className="flex flex-wrap gap-1">{b.waiting > 0 && <Badge tone="yellow">{b.waiting} waiting</Badge>}{b.approved > 0 && <Badge tone="green">{b.approved} approved</Badge>}{b.rejected > 0 && <Badge tone="red">{b.rejected} rejected</Badge>}</div>,
          inr(b.given), inr(b.total), inr(b.paid), <b>{inr(b.pending)}</b>, inr(b.available), inr(b.admin_share)])} />
      {open && <Modal title={`${open.name} (${open.member_id})`} wide onClose={() => setOpen(null)}><BorrowerDetail id={open.member_id} /></Modal>}
      <p className="text-xs text-slate-400">Balance in account = loan money received − repayments − QR payments (simulated).</p>
    </div>
  );
}

export function PartnerReview({ role }) {
  const [d, load, err] = useLoad("/partner/list");
  const [note, setNote] = useState(""), [msg, setMsg] = useState("");
  const act = async (path, body) => { setMsg(""); try { await api.post(path, body); setNote(""); load(); } catch (e) { setMsg(e.message); } };
  if (!d) return err ? <ErrorBox error={err} onRetry={load} /> : <Spinner />;
  return (
    <div className="space-y-3">
      <Refresh load={load} />
      <ErrorBox error={msg} />
      {d.partners.length === 0 && <Empty>No lender partners yet.</Empty>}
      {d.partners.map((p) => (
        <div key={p.user_id} className="rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><b>{p.company || p.name}</b><Badge tone={p.status === "APPROVED" ? "green" : p.status === "REJECTED" ? "red" : "yellow"}>{p.status.replace("_", " ")}</Badge>{p.auditor_by && <Badge tone="indigo">Auditor verified</Badge>}</div>
          <p className="mt-1 text-xs text-slate-500">{p.company_email} {p.email_verified ? "✓ verified" : "not verified"} · deposit {inr(p.deposited)} · face {p.face_checked ? "✓" : "✗"} · thumb {p.thumb_ok ? "✓" : "✗"} · 10% share {p.share_accepted ? "accepted" : "not accepted"}{p.lat != null ? ` · location ${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}` : ""}</p>
          {role === "admin" && (p.status === "EXIT_REQUESTED" || p.status === "EXITED") && <button className="btn-primary mt-2" onClick={() => window.confirm("Return the available balance to this lender? (sandbox)") && act(`/partner/${p.user_id}/refund`)}>Return money to lender</button>}
          <div className="mt-2 flex flex-wrap gap-2">
            {p.id_card_cid && <button className="btn-secondary" onClick={() => openCid(p.id_card_cid, "company-id")}>ID card</button>}
            {p.photo_cid && <button className="btn-secondary" onClick={() => openCid(p.photo_cid, "live-photo.jpeg")}>Photo</button>}
            {p.voice_cid && <Voice cid={p.voice_cid} />}
          </div>
          {role === "admin" && p.status === "PENDING_ADMIN" && <div className="mt-2 flex flex-wrap gap-2"><input aria-label="Reason" className="input w-64" placeholder="Reason (needed to reject)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="btn-primary" onClick={() => act(`/partner/${p.user_id}/decision`, { decision: "APPROVE", note })}>Approve</button><button className="btn-warn" onClick={() => act(`/partner/${p.user_id}/decision`, { decision: "REJECT", note })}>Reject</button></div>}
          {role === "auditor" && p.status === "APPROVED" && !p.auditor_by && <button className="btn-primary mt-2" onClick={() => act(`/partner/${p.user_id}/audit`)}>Mark as audited</button>}
        </div>
      ))}
    </div>
  );
}
function Voice({ cid }) {
  const [url, setUrl] = useState(null);
  return url ? <audio controls autoPlay src={url} /> : <button className="btn-secondary" onClick={async () => setUrl(URL.createObjectURL(await api.get(`/ipfs/retrieve/${cid}`)))}>▶ Voice</button>;
}

export function FraudAlerts() {
  const [d, load, err] = useLoad("/partner/alerts");
  if (!d) return err ? <ErrorBox error={err} onRetry={load} /> : <Spinner />;
  return <div className="space-y-2"><Refresh load={load} />
    <Table head={["Severity", "Alert", "Who", "Detail"]} rows={d.alerts.map((a) => [<Badge tone={a.severity === "HIGH" ? "red" : "yellow"}>{a.severity}</Badge>, a.type, a.subject, a.detail])} /></div>;
}

export function BorrowerMoney() {
  const [d, load, err] = useLoad("/partner/my-money");
  const [pay, setPay] = useState(null);
  if (!d) return err ? <ErrorBox error={err} onRetry={load} /> : <Spinner />;
  return (
    <div className="space-y-3">
      {d.summary && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Available balance" value={inr(d.summary.available)} tone="text-emerald-600" sub="received − paid" />
        <Stat label="Loan received" value={inr(d.summary.given)} />
        <Stat label="Paid back" value={inr(d.summary.paid)} />
        <Stat label="Still to pay" value={inr(d.summary.pending)} tone="text-amber-600" sub={d.summary.advance > 0 ? `${inr(d.summary.advance)} paid in advance` : undefined} />
      </div>}
      {d.waiting.length > 0 && <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">Not paid out yet, so nothing is due on: {d.waiting.map((w) => `${w.application_id} (${inr(w.requested_amount)}, ${w.status === "PENDING" ? "waiting for approval" : "approved, waiting for payment"})`).join(", ")}.</p>}
      <Refresh load={load} />
      <Table head={["Loan", "Received", "Total to repay", "Interest", "Paid", "Balance left", ""]} rows={d.loans.map((l) => [l.application_id, inr(l.received), inr(l.total_to_repay), inr(l.interest), inr(l.paid), <b>{inr(l.outstanding)}</b>,
        l.status === "DISBURSED" ? <button className="btn-primary" onClick={() => setPay(l)}>Pay</button> : "—"])} />
      <h4 className="text-sm font-bold">Transaction history</h4>
      <History rows={d.history} />
      {pay && <Modal title={`Repay ${pay.application_id}`} onClose={() => setPay(null)}><SandboxPay applicationId={pay.application_id} defaultAmount={Math.min(pay.outstanding, Math.round(pay.total_to_repay / 12) || pay.outstanding)} onPaid={load} /></Modal>}
    </div>
  );
}
