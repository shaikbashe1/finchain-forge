import { useState } from "react";
import { Contract, JsonRpcProvider } from "ethers";
import { api } from "../api.js";
import { ErrorBox, Hash } from "./ui.jsx";
import LoanTimeline from "./LoanTimeline.jsx";

const Banner = ({ result, label }) => {
  const ok = result.overall === "VERIFIED";
  return (
    <div className={`flex items-center justify-between rounded-lg px-4 py-3 text-white ${ok ? "bg-emerald-600" : "bg-red-600"}`} role="status">
      <div>
        <div className="text-lg font-extrabold">{ok ? "✓ VERIFIED" : "✗ TAMPERED"}</div>
        <div className="text-xs opacity-90">{label}</div>
      </div>
      <div className="text-right text-xs opacity-90">{result.total - result.tampered}/{result.total} events match the blockchain</div>
    </div>
  );
};

export default function TamperDetection({ appId, timeline, onChange }) {
  const [verify, setVerify] = useState(null);
  const [sim, setSim] = useState(null);
  const [direct, setDirect] = useState(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const run = async (name, fn) => { setBusy(name); setErr(""); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(""); } };

  const doVerify = () => run("verify", async () => { setSim(null); setVerify(await api.get(`/blockchain/verify/${appId}`)); onChange?.(); });
  const doSim = () => run("sim", async () => { setVerify(null); setSim(await api.post(`/blockchain/simulate-tamper/${appId}`)); });
  const doDirect = () => run("direct", async () => {
    const cfg = await api.get("/blockchain/config");
    const provider = new JsonRpcProvider(cfg.rpcUrl);
    const c = new Contract(cfg.contractAddress, cfg.abi, provider);
    const t = await c.getLoanTimeline(appId);
    setDirect({ block: await provider.getBlockNumber(), address: cfg.contractAddress, events: t.map((e, i) => ({ idx: i, type: e.eventType, hash: e.dataHash })) });
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={doVerify} disabled={!!busy}>{busy === "verify" ? "Verifying…" : "🔍 Verify Integrity"}</button>
        <button className="btn-danger" onClick={doSim} disabled={!!busy}>{busy === "sim" ? "Simulating…" : "💥 Simulate Tamper"}</button>
        <button className="btn-secondary" onClick={doDirect} disabled={!!busy}>{busy === "direct" ? "Reading chain…" : "⛓ Read chain directly (ethers.js)"}</button>
      </div>
      <ErrorBox error={err} />

      {verify && (
        <div className="space-y-3">
          <Banner result={verify} label={`Re-hashed current database records for ${appId} and compared with on-chain hashes`} />
          <LoanTimeline events={timeline || []} verification={verify} />
        </div>
      )}

      {sim && (
        <div className="space-y-3">
          {sim.steps.map((s) => (
            <div key={s.step} className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-xs text-white">{s.step}</span>{s.title}
              </div>
              {s.result && <Banner result={s.result} label={s.step === 1 ? "Before any change" : s.step === 3 ? "Database record differs from the immutable on-chain hash" : "Original values restored"} />}
              {s.changes && (
                <table className="mt-1 w-full text-xs">
                  <thead><tr><th className="th">Field</th><th className="th">Original</th><th className="th">Tampered to</th></tr></thead>
                  <tbody>{Object.keys(s.changes).map((k) => (
                    <tr key={k} className="border-t border-slate-100"><td className="td font-mono">{k}</td><td className="td text-emerald-700">{String(s.original[k])}</td><td className="td font-bold text-red-600">{String(s.changes[k])}</td></tr>
                  ))}</tbody>
                </table>
              )}
              {s.step === 3 && <div className="mt-3"><LoanTimeline events={timeline || []} verification={s.result} /></div>}
            </div>
          ))}
        </div>
      )}

      {direct && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="mb-1 font-bold text-slate-800">Independent read straight from the Hardhat node (browser → ethers.js → contract)</div>
          <div className="text-slate-500">Contract <Hash value={direct.address} /> · current block {direct.block} · {direct.events.length} events for {appId}</div>
          <ul className="mt-2 space-y-1">{direct.events.map((e) => <li key={e.idx} className="flex gap-2"><span className="w-44 font-semibold">{e.idx}. {e.type}</span><Hash value={e.hash} /></li>)}</ul>
        </div>
      )}
    </div>
  );
}
