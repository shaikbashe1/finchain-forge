import { useEffect, useState } from "react";

export const Spinner = ({ label = "Loading…" }) => (
  <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" /> {label}
  </div>
);

export const ErrorBox = ({ error, onRetry }) =>
  error ? (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
      <span>{error}</span>
      {onRetry && <button className="shrink-0 font-semibold underline" onClick={onRetry}>Retry</button>}
    </div>
  ) : null;

export const Empty = ({ children }) => <div className="py-8 text-center text-sm text-slate-400">{children}</div>;

const TONES = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  yellow: "bg-amber-50 text-amber-700 ring-amber-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  indigo: "bg-brand-50 text-brand-700 ring-brand-100",
  gray: "bg-slate-100 text-slate-600 ring-slate-200",
};
export const Badge = ({ tone = "gray", children, className = "" }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONES[tone]} ${className}`}>{children}</span>
);

export const RiskBadge = ({ level }) =>
  level ? <Badge tone={{ Low: "green", Medium: "yellow", High: "red" }[level] || "gray"}>{level} risk</Badge> : <Badge>Not scored</Badge>;

const STATUS_TONE = { PENDING: "yellow", APPROVED: "green", APPROVED_WITH_CONDITIONS: "blue", REJECTED: "red", DISBURSED: "indigo", REPAID: "green" };
export const StatusBadge = ({ status }) => <Badge tone={STATUS_TONE[status] || "gray"}>{String(status || "").replaceAll("_", " ")}</Badge>;

export const CibilBadge = ({ category }) => (
  <Badge tone={{ Excellent: "green", Good: "green", Fair: "yellow", Poor: "red", "Very Poor": "red" }[category] || "gray"}>{category}</Badge>
);

export const Stat = ({ label, value, sub, tone, onClick }) => {
  const body = (
    <>
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
        <span>{label}</span>{onClick && <span className="text-brand-600 normal-case tracking-normal">View details →</span>}
      </div>
      <div className={`mt-1 text-2xl font-bold ${tone || "text-slate-900"}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </>
  );
  return onClick
    ? <button onClick={onClick} className="card w-full p-4 text-left transition hover:border-brand-500 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">{body}</button>
    : <div className="card p-4">{body}</div>;
};

export const Section = ({ title, action, children, className = "", id }) => (
  <section id={id} className={`card scroll-mt-4 transition ${className}`}>
    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
      <h2 className="text-sm font-bold text-slate-800">{title}</h2>
      {action}
    </div>
    <div className="p-5">{children}</div>
  </section>
);

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`card my-8 w-full ${wide ? "max-w-5xl" : "max-w-lg"}`}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 className="font-bold text-slate-900">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">✕</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
    {tabs.map(([k, label]) => (
      <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
        className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition ${value === k ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
        {label}
      </button>
    ))}
  </div>
);

/** Copy the FULL text to the clipboard (works on localhost and has a fallback for older browsers). */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok;
  }
}

export function CopyButton({ value, label = "Copy", className = "" }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <button type="button" title="Copy the full value" aria-label={`${label} full value`}
      className={`ml-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 ${className}`}
      onClick={async (e) => { e.stopPropagation(); if (await copyText(value)) { setDone(true); setTimeout(() => setDone(false), 1500); } }}>
      {done ? "✓ Copied" : label}
    </button>
  );
}

// Shows a shortened hash/CID, with a Copy button that copies the complete value.
export const Hash = ({ value, className = "", copy = true }) => (
  <span className="inline-flex items-center whitespace-nowrap">
    <code title={value} className={`rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 ${className}`}>
      {value ? (value.length > 22 ? `${value.slice(0, 12)}…${value.slice(-8)}` : value) : "—"}
    </code>
    {copy && value && value.length > 22 && <CopyButton value={value} />}
  </span>
);

export const KV = ({ k, children }) => (
  <div className="flex justify-between gap-4 border-b border-slate-100 py-1.5 text-sm last:border-0">
    <span className="text-slate-500">{k}</span>
    <span className="text-right font-medium text-slate-800">{children}</span>
  </div>
);
