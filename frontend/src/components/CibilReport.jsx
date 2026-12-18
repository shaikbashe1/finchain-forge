import { CibilBadge, KV } from "./ui.jsx";
import { inr, pct } from "../api.js";

const colorFor = (s) => (s >= 750 ? "#059669" : s >= 700 ? "#16a34a" : s >= 650 ? "#d97706" : s >= 500 ? "#ea580c" : "#dc2626");

export default function CibilReport({ cibil }) {
  if (!cibil) return null;
  const s = cibil.cibil_score, pos = Math.min(100, Math.max(0, ((s - 300) / 600) * 100));
  return (
    <div>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">CIBIL score</div>
          <div className="text-4xl font-extrabold" style={{ color: colorFor(s) }}>{s}</div>
        </div>
        <CibilBadge category={cibil.score_category} />
      </div>
      <div className="mt-3" aria-label={`CIBIL score ${s} out of 900`}>
        <div className="relative h-2.5 rounded-full" style={{ background: "linear-gradient(90deg,#dc2626,#ea580c 33%,#d97706 50%,#16a34a 75%,#059669)" }}>
          <div className="absolute -top-1 h-4.5 w-1.5 -translate-x-1/2 rounded bg-slate-900" style={{ left: `${pos}%`, height: 18 }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-slate-400"><span>300</span><span>500</span><span>650</span><span>750</span><span>900</span></div>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        <div>
          <KV k="Total / active accounts">{cibil.total_accounts} / {cibil.active_accounts}</KV>
          <KV k="Past defaults"><span className={cibil.past_defaults ? "text-red-600" : "text-emerald-600"}>{cibil.past_defaults}</span></KV>
          <KV k="Late payments (6m)">{cibil.late_payments_last_6m}</KV>
          <KV k="On-time payments">{cibil.on_time_payment_pct}%</KV>
        </div>
        <div>
          <KV k="Credit limit">{inr(cibil.total_credit_limit)}</KV>
          <KV k="Credit utilization">{pct(cibil.credit_utilization)}</KV>
          <KV k="Outstanding debt">{inr(cibil.outstanding_debt)}</KV>
          <KV k="Debt-to-income">{pct(cibil.debt_to_income_ratio)}</KV>
          <KV k="Enquiries (3m)">{cibil.recent_enquiries_3m}</KV>
        </div>
      </div>
    </div>
  );
}
