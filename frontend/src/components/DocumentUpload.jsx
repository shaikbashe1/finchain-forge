import { useRef, useState } from "react";
import { api } from "../api.js";
import { ErrorBox, Hash } from "./ui.jsx";

const TYPES = [["AADHAAR", "Aadhaar card"], ["SALARY_SLIP", "Salary slip"], ["BANK_STATEMENT", "Bank statement"], ["FEE_STRUCTURE", "Fee structure / admission letter"], ["QUOTATION", "Quotation / estimate (vendor, dealer, contractor)"], ["MEDICAL_ESTIMATE", "Hospital estimate / medical bill"], ["BUSINESS_PROOF", "Business proof (GST / registration)"], ["DEBT_STATEMENT", "Existing loans statement"], ["OTHER", "Other"]];

export default function DocumentUpload({ applicationId, onUploaded }) {
  const ref = useRef();
  const [type, setType] = useState("SALARY_SLIP");
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const f = ref.current.files[0];
    if (!f) return setErr("Choose a file first");
    setBusy(true); setErr("");
    try {
      const fd = new FormData();
      fd.append("file", f); fd.append("doc_type", type);
      if (applicationId) fd.append("application_id", applicationId);
      setRes(await api.upload("/ipfs/upload", fd));
      onUploaded?.();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <label className="label" htmlFor="doc-file">Document (max 5 MB)</label>
          <input id="doc-file" ref={ref} type="file" className="input file:mr-3 file:rounded file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-sm file:font-semibold file:text-brand-700" />
        </div>
        <div>
          <label className="label" htmlFor="doc-type">Type</label>
          <select id="doc-type" className="input" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
      </div>
      <button className="btn-primary" disabled={busy}>{busy ? "Uploading…" : "Upload to IPFS"}</button>
      <ErrorBox error={err} />
      {res && (
        <div className={`rounded-lg border p-3 text-sm ${res.deduplicated ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
          <div className="font-semibold">{res.message}</div>
          <div className="mt-1 text-xs">CID: <Hash value={res.cid} /> · {res.size} bytes</div>
        </div>
      )}
    </form>
  );
}
