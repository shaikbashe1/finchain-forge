import { useEffect, useState } from "react";
import { api, short } from "../api.js";
import { Badge, ErrorBox, Hash, Section, Spinner } from "../components/ui.jsx";
import LoanTimeline from "../components/LoanTimeline.jsx";
import { FraudAlerts, PartnerReview, Portfolio, Statement } from "../components/Partner.jsx";
import TamperDetection from "../components/TamperDetection.jsx";

function CredentialVerifier() {
  const [id, setId] = useState("");
  const [list, setList] = useState([]);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/auth/signatures").then((d) => setList(d.signatures)).catch(() => {}); }, []);
  async function check(memberId = id) {
    setErr(""); setRes(null); setBusy(true);
    try { setRes(await api.get(`/auth/signature/${encodeURIComponent(memberId.trim())}`)); } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <Section title="Verify a signature (pencil + RSA)">
      <label className="label" htmlFor="sig-id">Member ID</label>
      <div className="flex gap-2">
        <input id="sig-id" className="input" value={id} onChange={(e) => setId(e.target.value)} placeholder="e.g. MBR-0001" onKeyDown={(e) => e.key === "Enter" && id.trim() && check()} />
        <button className="btn-primary" onClick={() => check()} disabled={!id.trim() || busy}>Verify</button>
      </div>
      {list.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">Signed:
          {list.slice(0, 8).map((s) => <button key={s.member_id} className="rounded-full border border-slate-300 bg-white px-2 py-0.5 font-mono text-slate-600 hover:bg-slate-50" onClick={() => { setId(s.member_id); check(s.member_id); }}>{s.member_id}</button>)}
        </div>
      )}
      <ErrorBox error={err} />
      {res && (
        <div className="mt-3 space-y-3">
          <div className={`rounded-lg px-4 py-3 text-white ${res.valid ? "bg-emerald-600" : "bg-red-600"}`}>
            <div className="font-extrabold">{res.valid ? "✓ VALID" : "✗ INVALID"}</div>
            <div className="text-xs opacity-90">{res.name} ({res.member_id}) · signed {new Date(res.signed_at).toLocaleString()}</div>
          </div>
          <div><div className="label">Signature on file</div><img src={res.image} alt={`Drawn signature of ${res.name}`} className="max-h-40 rounded-lg border border-slate-200 bg-white" /></div>
          <ul className="space-y-1 text-sm">
            <li className={res.image_matches ? "text-emerald-700" : "text-red-600"}>{res.image_matches ? "✓" : "✗"} Image hash matches the hash sealed in the credential</li>
            <li className={res.rsa_valid ? "text-emerald-700" : "text-red-600"}>{res.rsa_valid ? "✓" : "✗"} {res.rsa_reason}</li>
            {res.anchor
              ? <li className={res.anchor.matches ? "text-emerald-700" : "text-red-600"}>{res.anchor.matches ? "✓" : "✗"} Signature hash is anchored on the blockchain (block {res.anchor.block_number}) and still matches</li>
              : <li className="text-amber-700">⚠ Not anchored on-chain yet (re-save the signature to anchor it)</li>}
          </ul>
          <div className="text-xs text-slate-400">Issuer: {res.issuer} · credential {res.credential_id}<br />SHA-256: <span className="font-mono break-all">{res.recomputed_hash}</span></div>
        </div>
      )}
    </Section>
  );
}

function CidChecker() {
  const [cid, setCid] = useState("");
  const [res, setRes] = useState(null);
  const [docs, setDocs] = useState([]);
  useEffect(() => { api.get("/admin/documents").then((d) => setDocs(d.documents || [])).catch(() => {}); }, []);
  const check = async (value = cid) => { try { setRes(await api.get(`/ipfs/verify/${value.trim()}`)); } catch (e) { setRes({ error: e.message }); } };
  return (
    <Section title="IPFS content check">
      <p className="mb-2 text-xs text-slate-500">Pick a stored document (no copying needed) or paste any 64-character CID, then click Check. The server re-hashes the stored file and compares it with the CID.</p>
      {docs.length > 0 && (
        <select aria-label="Pick a stored document" className="input mb-2 text-xs" value="" onChange={(e) => { const v = e.target.value; if (v) { setCid(v); setRes(null); check(v); } }}>
          <option value="">— Pick a stored document —</option>
          {docs.map((d) => <option key={d.id ?? d.cid + d.filename} value={d.cid}>{d.filename} · {d.member_id}{d.application_id ? ` · ${d.application_id}` : ""} · {d.cid.slice(0, 8)}…</option>)}
        </select>
      )}
      <div className="flex gap-2"><input aria-label="CID" className="input font-mono text-xs" placeholder="64-char SHA-256 CID" value={cid} onChange={(e) => setCid(e.target.value)} /><button className="btn-secondary" onClick={() => check()}>Check</button></div>
      {res && <p className="mt-2 text-sm">{res.error ? <span className="text-red-600">{res.error}</span> : !res.exists ? <span className="text-red-600">CID not found</span> : res.intact ? <span className="text-emerald-700">✓ Stored bytes re-hash to this CID ({res.size} bytes) — content is intact.</span> : <span className="text-red-600">✗ Stored content no longer matches CID!</span>}</p>}
    </Section>
  );
}

export default function AuditorDashboard() {
  const [q, setQ] = useState("APP-0001");
  const [key, setKey] = useState(null);
  const [tl, setTl] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState([]);
  useEffect(() => { api.get("/loans?limit=6&source=platform").then((d) => setRecent(d.applications.map((a) => a.application_id))).catch(() => {}); }, []);

  async function search(id = q) {
    const k = id.trim().toUpperCase();
    if (!k) return;
    setBusy(true); setErr(""); setTl(null); setKey(k);
    try { setTl(await api.get(`/blockchain/timeline/${k}`)); } catch (e) { setErr(e.message); setKey(null); } finally { setBusy(false); }
  }
  const refresh = async () => { if (key) try { setTl(await api.get(`/blockchain/timeline/${key}`)); } catch { /* ignore */ } };
  const chips = [...new Set(["APP-0001", "APP-0002", "APP-0003", ...recent])];

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Auditor console</h1>
        <p className="text-sm text-slate-500">Independently verify that nothing in the database was changed after it was anchored on the blockchain.</p>
      </div>
      <Section title="Fraud alerts"><FraudAlerts /></Section>
      <Section title="Lender partner audit"><PartnerReview role="auditor" /></Section>
      <Section title="Balance, profit share &amp; deductions"><Statement /></Section>
      <Section title="Borrower balances"><Portfolio /></Section>
      <Section title="Find a loan">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <input aria-label="Loan ID" className="input max-w-xs font-mono" placeholder="APP-0001 or MEM-MBR-0001" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn-primary" disabled={busy}>{busy ? "Searching…" : "Search"}</button>
        </form>
        <div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="py-1 text-slate-400">Try:</span>{chips.map((c) => <button key={c} className="rounded-full bg-slate-100 px-3 py-1 font-mono hover:bg-brand-50" onClick={() => { setQ(c); search(c); }}>{c}</button>)}</div>
        <div className="mt-2"><ErrorBox error={err} /></div>
      </Section>

      {busy && <Spinner label="Anchoring & reading the blockchain…" />}
      {key && tl && (
        <div className="grid gap-5 xl:grid-cols-2">
          <Section title={`Timeline — ${key}`} action={<Badge tone="indigo">{tl.events.length} on-chain events</Badge>}>
            <LoanTimeline events={tl.events} loan={tl.loan} />
          </Section>
          <Section title="Integrity verification">
            {key.startsWith("APP-") ? <TamperDetection appId={key} timeline={tl.events} onChange={refresh} />
              : <TamperDetection appId={key} timeline={tl.events} onChange={refresh} />}
          </Section>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2"><CredentialVerifier /><CidChecker /></div>
    </div>
  );
}
