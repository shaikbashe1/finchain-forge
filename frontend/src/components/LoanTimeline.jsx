import { Hash, Empty } from "./ui.jsx";
import { fmtTime } from "../api.js";

const META = {
  MEMBER_REGISTERED: ["Member registered", "🪪", "bg-blue-500"],
  APPLICATION_SUBMITTED: ["Application submitted", "📝", "bg-indigo-500"],
  RISK_SCORED: ["AI risk score calculated", "🤖", "bg-violet-500"],
  LENDER_DECISION: ["Lender decision", "⚖️", "bg-amber-500"],
  DISBURSEMENT: ["Loan disbursed (test ETH)", "💸", "bg-emerald-500"],
  REPAYMENT: ["Repayment made", "↩️", "bg-teal-500"],
  DOCUMENT_UPLOADED: ["Document stored on IPFS", "📄", "bg-sky-500"],
  SIGNATURE_SAVED: ["Handwritten signature anchored", "✍️", "bg-fuchsia-500"],
  TRANCHE_DISBURSED: ["Year-wise payout (test ETH)", "🎓", "bg-emerald-600"],
  CUSTOM: ["Custom note", "🗒️", "bg-slate-500"],
};

/** verification: optional result from /blockchain/verify - colours each step green/red */
export default function LoanTimeline({ events = [], verification, loan }) {
  if (!events.length) return <Empty>No blockchain events recorded for this record yet.</Empty>;
  const vmap = Object.fromEntries((verification?.events || []).map((e) => [e.idx, e]));
  return (
    <div>
      {loan && (
        <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <span>On-chain status: <b className="text-slate-900">{loan.status}</b></span>
          <span>Amount: <b>₹{loan.amount?.toLocaleString("en-IN")}</b></span>
          <span>Repaid: <b>₹{loan.repaid?.toLocaleString("en-IN")}</b></span>
          <span>Borrower wallet: <Hash value={loan.borrower} /></span>
        </div>
      )}
      <ol className="relative ml-3 border-l-2 border-slate-200">
        {events.map((e) => {
          const [label, icon, color] = META[e.eventType] || [e.eventType, "•", "bg-slate-400"];
          const v = vmap[e.idx];
          const ring = v ? (v.status === "VERIFIED" ? "ring-emerald-400 bg-emerald-50/60" : "ring-red-400 bg-red-50") : "ring-slate-200 bg-white";
          return (
            <li key={e.idx} className="mb-4 ml-6">
              <span className={`absolute -left-[17px] flex h-8 w-8 items-center justify-center rounded-full text-sm text-white ring-4 ring-white ${color}`}>{icon}</span>
              <div className={`rounded-lg p-3 ring-1 ${ring}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">{label} <span className="ml-1 text-xs font-normal text-slate-400">#{e.idx}</span></div>
                  <div className="flex items-center gap-2">
                    {v && <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${v.status === "VERIFIED" ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`}>{v.status === "VERIFIED" ? "✓ Verified" : "✗ " + v.status.replace("_", " ")}</span>}
                    <span className="text-xs text-slate-500">{fmtTime(e.timestamp)}</span>
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-[88px_1fr] gap-y-1 text-xs">
                  <dt className="text-slate-400">Data hash</dt><dd><Hash value={e.onChainHash || e.dataHash} /></dd>
                  <dt className="text-slate-400">Tx hash</dt><dd><Hash value={e.txHash} /></dd>
                  <dt className="text-slate-400">Block</dt><dd className="font-mono text-slate-600">{e.blockNumber}</dd>
                  <dt className="text-slate-400">Chain link</dt><dd><Hash value={e.chainHash} /></dd>
                </dl>
                {v && v.status !== "VERIFIED" && <p className="mt-2 text-xs font-medium text-red-700">{v.note}<br />Recomputed from DB: <Hash value={v.recomputedHash} /> ≠ on-chain <Hash value={v.onChainHash} /></p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
