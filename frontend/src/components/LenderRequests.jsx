import { useEffect, useState } from "react";
import { api } from "../api.js";

const LABEL = { VERIFIED: "Email verified", LINK_SENT: "Form link sent", SUBMITTED: "Form and deposit submitted", APPROVED: "Account created" };

export default function LenderRequests({ admin = false }) {
  const [rows, setRows] = useState([]), [msg, setMsg] = useState(""), [busy, setBusy] = useState(0);
  const load = () => api.get("/lender-requests").then((d) => setRows(d.requests)).catch((e) => setMsg(e.message));
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  const act = async (r, what, done) => { setBusy(r.id); setMsg(""); try { await api.post(`/lender-requests/${r.id}/${what}`); setMsg(`${done} ${r.email}`); await load(); } catch (e) { setMsg(e.message); } finally { setBusy(0); } };
  return (
    <div className="space-y-2">
      {msg && <p className="rounded bg-amber-50 px-3 py-2 text-sm">{msg}</p>}
      {!rows.length && <p className="text-sm text-slate-500">No lender requests yet. Companies use "Request to become a lender" on the sign-in page.</p>}
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
          <div>
            <b>{r.company}</b> · {r.contact} · {r.email}
            <div className="text-xs text-slate-500">{LABEL[r.status] || r.status}{r.amount ? ` · ₹${r.amount.toLocaleString("en-IN")} · ref ${r.txn_ref}` : ""}</div>
            {r.details && <div className="text-xs text-slate-500">{Object.values(JSON.parse(r.details)).join(" · ")}</div>}
          </div>
          <div className="flex gap-2">
            {["VERIFIED", "LINK_SENT"].includes(r.status) && <button className="btn-primary" disabled={busy === r.id} onClick={() => act(r, "send-link", "Form link emailed to")}>{r.status === "LINK_SENT" ? "Send link again" : "Send form link"}</button>}
            {admin && r.status === "SUBMITTED" && <button className="btn-primary" disabled={busy === r.id} onClick={() => act(r, "confirm", "Account created; login details emailed to")}>Confirm deposit &amp; create account</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
