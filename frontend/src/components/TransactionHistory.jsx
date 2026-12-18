import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Empty } from "./ui.jsx";
import { inr, pct } from "../api.js";

export default function TransactionHistory({ transactions = [] }) {
  if (!transactions.length) return <Empty>New member — no transaction history yet.</Empty>;
  const data = transactions.map((t) => ({ month: t.month, Income: t.total_credits, Expenses: t.total_debits }));
  return (
    <div>
      <div className="h-64">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ left: 8, right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => (v >= 100000 ? `${(v / 100000).toFixed(1)}L` : `${Math.round(v / 1000)}k`)} />
            <Tooltip formatter={(v) => inr(v)} />
            <Legend />
            <Bar dataKey="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
            <Bar dataKey="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-100 text-sm">
          <thead><tr>{["Month", "Credits", "Debits", "EMI paid", "Avg balance", "Savings", "UPI txns", "Bounced"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">
            {transactions.map((t) => (
              <tr key={t.month}>
                <td className="td font-medium">{t.month}</td><td className="td">{inr(t.total_credits)}</td><td className="td">{inr(t.total_debits)}</td>
                <td className="td">{inr(t.emi_payments)}</td><td className="td">{inr(t.avg_monthly_balance)}</td><td className="td">{pct(t.savings_rate)}</td>
                <td className="td">{t.upi_transaction_count}</td><td className={`td ${t.bounced_cheques ? "font-bold text-red-600" : ""}`}>{t.bounced_cheques}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
