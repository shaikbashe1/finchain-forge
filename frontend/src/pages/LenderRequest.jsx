import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import { api } from "../api.js";

function useSubmit() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async (e, fn) => { e.preventDefault(); setBusy(true); setError(""); try { await fn(); } catch (x) { setError(x.message); } finally { setBusy(false); } };
  return { busy, error, run };
}
const Field = ({ label, value, onChange, ...p }) => <label className="block"><span className="label">{label}</span><input className="input w-full" required value={value} onChange={(e) => onChange(e.target.value)} {...p} /></label>;
const Card = ({ title, children }) => <div className="mx-auto mt-8 w-full max-w-md space-y-3 px-4"><div className="card space-y-3 p-5"><h1 className="text-lg font-bold text-slate-900">{title}</h1>{children}</div><Link className="text-sm text-indigo-700 underline" to="/login">Back to sign in</Link></div>;
const Err = ({ text }) => text ? <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-800">{text}</p> : null;

export default function LenderRequest() {
  const [f, setF] = useState({ company: "", contact: "", email: "" }), [id, setId] = useState(null), [code, setCode] = useState(""), [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();
  const set = (k) => (v) => setF({ ...f, [k]: v });
  if (done) return <Card title="Request verified"><p className="text-sm">Thank you. The company will connect soon. We have emailed {f.email}.</p></Card>;
  return (
    <Card title="Request to become a lender">
      {!id ? <form className="space-y-3" onSubmit={(e) => run(e, async () => setId((await api.post("/lender-requests", f)).id))}>
        <Field label="Company name" value={f.company} onChange={set("company")} />
        <Field label="Your name" value={f.contact} onChange={set("contact")} />
        <Field label="Company email (.com only)" type="email" placeholder="name@yourcompany.com" value={f.email} onChange={set("email")} />
        <Err text={error} /><button className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Send verification code"}</button>
      </form> : <form className="space-y-3" onSubmit={(e) => run(e, async () => { await api.post(`/lender-requests/${id}/verify`, { code }); setDone(true); })}>
        <p className="text-sm">A code was emailed to {f.email}.</p>
        <Field label="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={setCode} />
        <Err text={error} /><button className="btn-primary w-full" disabled={busy}>{busy ? "Checking…" : "Verify and send request"}</button>
      </form>}
    </Card>
  );
}

export function LenderForm() {
  const token = useSearchParams()[0].get("token") || "";
  const [info, setInfo] = useState(null), [qr, setQr] = useState(""), [loadError, setLoadError] = useState("");
  const [f, setF] = useState({ registration_no: "", address: "", phone: "", amount: "1000000", txn_ref: "" }), [ok, setOk] = useState(false), [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();
  const set = (k) => (v) => setF({ ...f, [k]: v });
  useEffect(() => { api.get(`/lender-requests/form/${encodeURIComponent(token)}`).then(async (d) => { setInfo(d); setQr(await QRCode.toDataURL(d.qr, { width: 240 })); }).catch((e) => setLoadError(e.message)); }, [token]);
  if (loadError) return <Card title="Lender form"><Err text={loadError} /></Card>;
  if (!info) return <Card title="Lender form"><p className="text-sm">Loading…</p></Card>;
  if (done || info.status !== "LINK_SENT") return <Card title="Form received"><p className="text-sm">We will check the deposit and email you the next steps.</p></Card>;
  return (
    <Card title={`Lender form: ${info.company}`}>
      <form className="space-y-3" onSubmit={(e) => run(e, async () => { await api.post(`/lender-requests/form/${encodeURIComponent(token)}`, { ...f, share_accepted: ok }); setDone(true); })}>
        <Field label="Company registration number" value={f.registration_no} onChange={set("registration_no")} />
        <Field label="Office address" value={f.address} onChange={set("address")} />
        <Field label="Phone number" value={f.phone} onChange={set("phone")} />
        <div className="rounded-lg border border-slate-200 p-3 text-center">
          {qr && <img src={qr} alt="FinChain deposit scanner" className="mx-auto" />}
          <p className="text-xs font-semibold text-amber-800">DEMO scanner: no real money. Bank apps cannot pay it, so enter any demo reference.</p>
        </div>
        <Field label={`Deposit amount (minimum ₹${info.min_deposit.toLocaleString("en-IN")})`} type="number" min={info.min_deposit} value={f.amount} onChange={set("amount")} />
        <Field label="Payment reference number" value={f.txn_ref} onChange={set("txn_ref")} />
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> We accept that 10% of our profit goes to the platform</label>
        <Err text={error} /><button className="btn-primary w-full" disabled={busy}>{busy ? "Submitting…" : "Submit"}</button>
      </form>
    </Card>
  );
}
