import { useEffect, useState } from "react";
import { api, short } from "../api.js";
import { Badge, ErrorBox, Hash, Section, Spinner } from "../components/ui.jsx";
import LoanTimeline from "../components/LoanTimeline.jsx";
import TamperDetection from "../components/TamperDetection.jsx";

function CredentialVerifier() {
  const [text, setText] = useState("");
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  async function check() {
    setErr(""); setRes(null);
    try { setRes(await api.post("/auth/verify-credential", JSON.parse(text))); } catch (e) { setErr(e instanceof SyntaxError ? "That is not valid JSON" : e.message); }
  }
  return (
    <Section title="Verify a credential (RSA signature)">
      <label className="label" htmlFor="vc-json">Paste credential JSON ({"{ credential, signature }"})</label>
      <textarea id="vc-json" rows={7} className="input font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder='{"credential":{...},"signature":"...","algorithm":"RSA-SHA256"}' />
      <div className="mt-2 flex items-center gap-3"><button className="btn-primary" onClick={check} disabled={!text.trim()}>Verify signature</button>
        <span className="text-xs text-slate-400">Tip: edit any field of a valid credential and re-verify to see it fail.</span></div>
      <ErrorBox error={err} />
      {res && <div className={`mt-3 rounded-lg px-4 py-3 text-white ${res.valid ? "bg-emerald-600" : "bg-red-600"}`}><div className="font-extrabold">{res.valid ? "✓ VALID" : "✗ INVALID"}</div><div className="text-xs opacity-90">{res.reason}{res.subject && ` — subject ${res.subject} (${res.role})`}</div></div>}
    </Section>
  );
}

function CidChecker() {
  const [cid, setCid] = useState("");
  const [res, setRes] = useState(null);
  const check = async () => { try { setRes(await api.get(`/ipfs/verify/${cid.trim()}`)); } catch (e) { setRes({ error: e.message }); } };
  return (
    <Section title="IPFS content check">
      <div className="flex gap-2"><input aria-label="CID" className="input font-mono text-xs" placeholder="64-char SHA-256 CID" value={cid} onChange={(e) => setCid(e.target.value)} /><button className="btn-secondary" onClick={check}>Check</button></div>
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
