import { Bar, BarChart, Cell, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Empty } from "./ui.jsx";

const LABELS = {
  annual_income: "Annual income", employment_years: "Employment years", existing_emi: "Existing EMI", emi_to_income_ratio: "EMI-to-income",
  loan_to_income_ratio: "Loan-to-income", disposable_after_emi: "Disposable income after EMI", cibil_score: "CIBIL score", past_defaults: "Past defaults",
  debt_to_income_ratio: "Debt-to-income", credit_utilization: "Credit utilization", avg_6m_balance: "Avg 6m balance", savings_rate_6m: "Savings rate",
  bounced_cheques_6m: "Bounced cheques", requested_amount: "Requested amount", requested_tenure_months: "Tenure (months)",
};
export const featureLabel = (f) => LABELS[f] || f;

export default function ShapExplanation({ ml, max = 8 }) {
  if (!ml?.shap_values) return <Empty>AI explanation not available (ML service offline).</Empty>;
  const featureValue = Object.fromEntries((ml.top_factors || []).map((f) => [f.feature, f.value]));
  const data = Object.entries(ml.shap_values)
    .map(([f, v]) => ({ name: featureLabel(f), value: v, raw: featureValue[f] }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, max);
  return (
    <div>
      <div className="mb-2 flex items-center gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-red-500" /> raises risk</span>
        <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500" /> lowers risk</span>
        <span className="ml-auto">SHAP contribution to High-risk probability</span>
      </div>
      <div style={{ height: 36 * data.length + 40 }}>
        <ResponsiveContainer>
          <BarChart data={data} layout="vertical" margin={{ left: 10, right: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 11 }} />
            <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 12 }} />
            <ReferenceLine x={0} stroke="#64748b" />
            <Tooltip formatter={(v) => [v.toFixed(3), "SHAP"]} />
            <Bar dataKey="value" radius={3}>
              {data.map((d, i) => <Cell key={i} fill={d.value > 0 ? "#ef4444" : "#10b981"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {data.slice(0, 3).map((d) => <li key={d.name}><b>{d.name}</b>{d.raw != null ? ` (${d.raw})` : ""} {d.value > 0 ? <span className="text-red-600">pushed the risk up</span> : <span className="text-emerald-700">brought the risk down</span>}.</li>)}
      </ul>
      <p className="mt-1 text-[11px] text-slate-400">{ml.disclaimer}</p>
    </div>
  );
}
