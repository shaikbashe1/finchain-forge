import { RiskBadge, Badge } from "./ui.jsx";

const BAR = { Low: "bg-emerald-500", Medium: "bg-amber-500", High: "bg-red-500" };

export default function RiskScoreCard({ app }) {
  const ml = app?.ml;
  const level = ml?.risk_level || app?.risk_level;
  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">AI risk assessment</div>
          <div className="mt-1 flex items-center gap-2">
            <RiskBadge level={level} />
            {ml && <span className="text-sm text-slate-600">confidence <b>{Math.round(ml.confidence * 100)}%</b></span>}
          </div>
        </div>
        {app?.recommended_action && <Badge tone={{ APPROVE: "green", MANUAL_REVIEW: "yellow", REJECT: "red" }[app.recommended_action] || "gray"}>Suggested: {app.recommended_action.replace("_", " ")}</Badge>}
      </div>
      {ml?.probabilities ? (
        <div className="mt-4 space-y-2">
          {["Low", "Medium", "High"].map((k) => (
            <div key={k} className="flex items-center gap-3 text-xs">
              <span className="w-14 text-slate-500">{k}</span>
              <div className="h-2.5 flex-1 rounded-full bg-slate-100"><div className={`h-2.5 rounded-full ${BAR[k]}`} style={{ width: `${Math.round((ml.probabilities[k] || 0) * 100)}%` }} /></div>
              <span className="w-10 text-right font-mono text-slate-600">{Math.round((ml.probabilities[k] || 0) * 100)}%</span>
            </div>
          ))}
        </div>
      ) : <p className="mt-3 text-sm text-slate-400">{app?.ml_status === "UNAVAILABLE" ? "AI service was offline when this was submitted." : "Not yet scored by the AI model."}</p>}
      {app?.source === "dataset" && app.risk_level && ml && app.risk_level !== ml.risk_level && (
        <p className="mt-3 rounded bg-slate-50 p-2 text-xs text-slate-500">Dataset rule-engine rated this <b>{app.risk_level}</b> ({app.risk_points} pts); the ML model rated it <b>{ml.risk_level}</b>.</p>
      )}
    </div>
  );
}
