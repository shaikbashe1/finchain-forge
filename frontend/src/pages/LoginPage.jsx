import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { ErrorBox, Hash, Tabs, Badge } from "../components/ui.jsx";

export const HOME = { borrower: "/borrower", lender: "/lender", admin: "/admin", auditor: "/auditor" };
const FALLBACK_BORROWERS = [
  { member_id: "MBR-0001", full_name: "Praneel Sarkar", masked_aadhaar: "XXXX-XXXX-2685", masked_pan: "QAHFT1769V" },
  { member_id: "MBR-0002", full_name: "Ranveer Srivastava", masked_aadhaar: "XXXX-XXXX-1189", masked_pan: "TOPAC3734H" },
];
const STAFF = [
  { role: "lender", email: "lender@demo.finchain.io", password: "Lender@123" },
  { role: "admin", email: "admin@demo.finchain.io", password: "Admin@123" },
  { role: "auditor", email: "auditor@demo.finchain.io", password: "Auditor@123" },
];
const CITIES = ["Hyderabad", "Vijayawada", "Tirupati", "Kakinada", "Visakhapatnam", "Guntur", "Rajahmundry", "Bengaluru", "Chennai", "Mumbai", "Delhi", "Pune", "Kolkata", "Ahmedabad", "Jaipur"];
const CITY_STATE = { Hyderabad: "Telangana", Mumbai: "Maharashtra", Bengaluru: "Karnataka", Chennai: "Tamil Nadu", Delhi: "Delhi", Pune: "Maharashtra", Kolkata: "West Bengal", Ahmedabad: "Gujarat", Jaipur: "Rajasthan" };
const EMP = ["Salaried", "Self-Employed", "Freelancer", "Business Owner", "Student"];

function Field({ id, label, children }) {
  return <div><label htmlFor={id} className="label">{label}</label>{children}</div>;
}

function BorrowerLogin({ onSession }) {
  const [aadhaar, setAadhaar] = useState("");
  const [pan, setPan] = useState("");
  const [err, setErr] = useState("");
  const [checks, setChecks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(FALLBACK_BORROWERS);
  useEffect(() => { api.get("/auth/demo-accounts").then((d) => setDemo(d.borrowers)).catch(() => {}); }, []);

  async function go(a, p) {
    setBusy(true); setErr(""); setChecks(null);
    try { onSession(await api.post("/auth/borrower-login", { aadhaar: a, pan: p })); }
    catch (e) { setErr(e.message); setChecks(e.data?.checks || null); } finally { setBusy(false); }
  }
  const labels = { aadhaar_format_valid: "Aadhaar format", pan_format_valid: "PAN format", aadhaar_exists: "Aadhaar exists", pan_exists: "PAN exists", aadhaar_pan_same_member: "Aadhaar & PAN same member", age_18_plus: "Age ≥ 18" };

  return (
    <div className="space-y-4">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go(aadhaar, pan); }}>
        <Field id="aadhaar" label="Aadhaar (masked)"><input id="aadhaar" className="input font-mono" placeholder="XXXX-XXXX-1234" value={aadhaar} onChange={(e) => setAadhaar(e.target.value.toUpperCase())} required /></Field>
        <Field id="pan" label="PAN"><input id="pan" className="input font-mono" placeholder="ABCDE1234F" maxLength={10} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} required /></Field>
        <ErrorBox error={err} />
        {checks && (
          <ul className="grid grid-cols-2 gap-1 rounded-lg bg-slate-50 p-3 text-xs">
            {Object.entries(labels).map(([k, l]) => <li key={k} className={checks[k] ? "text-emerald-700" : "text-red-600"}>{checks[k] ? "✓" : "✗"} {l}</li>)}
            <li className={checks.duplicate_aadhaar ? "font-bold text-red-600" : "text-emerald-700"}>{checks.duplicate_aadhaar ? "✗ DUPLICATE AADHAAR — FRAUD FLAG" : "✓ No duplicate Aadhaar"}</li>
          </ul>
        )}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Verifying identity…" : "Verify & Login"}</button>
      </form>
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quick demo login</div>
        <div className="flex flex-wrap gap-2">
          {demo.map((d) => <button key={d.member_id} type="button" className="btn-secondary" onClick={() => { setAadhaar(d.masked_aadhaar); setPan(d.masked_pan); go(d.masked_aadhaar, d.masked_pan); }}>{d.member_id} {d.full_name.split(" ")[0]}</button>)}
        </div>
        <p className="mt-2 text-xs text-slate-500">MBR-0001 → Aadhaar <code>XXXX-XXXX-2685</code> · PAN <code>QAHFT1769V</code></p>
      </div>
    </div>
  );
}

function Register({ onSession }) {
  const [f, setF] = useState({ full_name: "", date_of_birth: "", gender: "Male", city: "Hyderabad", employment_type: "Salaried", employment_years: 2, employer_name: "", annual_income: 600000, monthly_expenses: 20000 });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const state = CITY_STATE[f.city] || "Andhra Pradesh";
  const maxDob = new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try { setDone(await api.post("/auth/register", f)); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  if (done) {
    const c = done.demo_credentials;
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="text-lg font-bold text-emerald-800">✓ Registered & identity verified</div>
          <p className="mt-1 text-sm text-emerald-900">{c.message}</p>
          <dl className="mt-3 grid grid-cols-[110px_1fr] gap-y-1 text-sm">
            <dt className="text-slate-500">Member ID</dt><dd className="font-mono font-bold">{c.member_id}</dd>
            <dt className="text-slate-500">Aadhaar</dt><dd className="font-mono font-bold">{c.aadhaar}</dd>
            <dt className="text-slate-500">PAN</dt><dd className="font-mono font-bold">{c.pan}</dd>
            <dt className="text-slate-500">Email</dt><dd className="font-mono">{c.email}</dd>
          </dl>
        </div>
        <ul className="grid grid-cols-2 gap-1 text-xs text-emerald-700">{Object.entries(done.checks).filter(([, v]) => typeof v === "boolean").map(([k, v]) => <li key={k} className={k === "duplicate_aadhaar" ? (v ? "text-red-600" : "") : v ? "" : "text-red-600"}>{(k === "duplicate_aadhaar" ? !v : v) ? "✓" : "✗"} {k.replaceAll("_", " ")}</li>)}</ul>
        {done.chain_warning && <p className="text-xs text-amber-700">{done.chain_warning}</p>}
        <button className="btn-primary w-full" onClick={() => onSession(done)}>Continue to dashboard →</button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field id="r-name" label="Full name"><input id="r-name" className="input" required value={f.full_name} onChange={set("full_name")} placeholder="e.g. Asha Reddy" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-dob" label="Date of birth (18+)"><input id="r-dob" type="date" className="input" required max={maxDob} value={f.date_of_birth} onChange={set("date_of_birth")} /></Field>
        <Field id="r-gender" label="Gender"><select id="r-gender" className="input" value={f.gender} onChange={set("gender")}><option>Male</option><option>Female</option></select></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-city" label="City"><select id="r-city" className="input" value={f.city} onChange={set("city")}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field id="r-state" label="State (auto)"><input id="r-state" className="input bg-slate-50" readOnly value={state} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-emp" label="Employment type"><select id="r-emp" className="input" value={f.employment_type} onChange={set("employment_type")}>{EMP.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field id="r-years" label="Employment years"><input id="r-years" type="number" min="0" max="50" className="input" value={f.employment_years} onChange={set("employment_years")} /></Field>
      </div>
      <Field id="r-employer" label="Employer name (or Self / N/A)"><input id="r-employer" className="input" value={f.employer_name} onChange={set("employer_name")} placeholder="Self" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-income" label="Annual income (₹)"><input id="r-income" type="number" min="0" required className="input" value={f.annual_income} onChange={set("annual_income")} /></Field>
        <Field id="r-exp" label="Monthly expenses (₹)"><input id="r-exp" type="number" min="0" required className="input" value={f.monthly_expenses} onChange={set("monthly_expenses")} /></Field>
      </div>
      <p className="text-xs text-slate-500">Phone, Aadhaar, PAN and email are auto-generated demo values. A synthetic CIBIL score (500–750) is assigned.</p>
      <ErrorBox error={err} />
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Registering, verifying & anchoring on-chain…" : "Register & Verify"}</button>
    </form>
  );
}

function StaffLogin({ onSession }) {
  const [role, setRole] = useState("lender");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function go(e, p, r) {
    setBusy(true); setErr("");
    try { onSession(await api.post("/auth/staff-login", { email: e, password: p, role: r })); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-4">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go(email, password, role); }}>
        <Field id="s-email" label="Email"><input id="s-email" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="lender@demo.finchain.io" /></Field>
        <Field id="s-pass" label="Password"><input id="s-pass" type="password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field id="s-role" label="Role"><select id="s-role" className="input" value={role} onChange={(e) => setRole(e.target.value)}><option value="lender">Lender</option><option value="admin">Admin</option><option value="auditor">Auditor</option></select></Field>
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Signing in…" : "Login"}</button>
      </form>
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quick login</div>
        <div className="flex gap-2">{STAFF.map((s) => <button key={s.role} className="btn-secondary capitalize" onClick={() => { setEmail(s.email); setPassword(s.password); setRole(s.role); go(s.email, s.password, s.role); }}>{s.role}</button>)}</div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const { session, login } = useAuth();
  const nav = useNavigate();
  const [tab, setTab] = useState("borrower");
  if (session) return <Navigate to={HOME[session.user.role]} replace />;
  const onSession = (s) => { login(s); nav(HOME[s.user.role]); };

  return (
    <div className="mx-auto grid max-w-5xl gap-6 px-4 py-10 lg:grid-cols-[1fr_380px]">
      <div className="card p-6 sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-2xl font-extrabold text-white">F</div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">FINCHAIN FORGE <span className="text-brand-600">2K26</span></h1>
          <p className="text-sm text-slate-500">Smart Lending &amp; Financial Trust Platform</p>
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[["borrower", "Borrower Login"], ["register", "Register New Borrower"], ["staff", "Staff Login"]]} />
        <div className="mt-5">
          {tab === "borrower" && <BorrowerLogin onSession={onSession} />}
          {tab === "register" && <Register onSession={onSession} />}
          {tab === "staff" && <StaffLogin onSession={onSession} />}
        </div>
      </div>
      <aside className="space-y-4">
        <div className="card p-5 text-sm">
          <h2 className="mb-3 font-bold text-slate-900">Test credentials</h2>
          <div className="space-y-3">
            <div><Badge tone="blue">Borrower</Badge><div className="mt-1 font-mono text-xs">XXXX-XXXX-2685<br />QAHFT1769V</div></div>
            {STAFF.map((s) => <div key={s.role}><Badge tone={{ lender: "green", admin: "indigo", auditor: "yellow" }[s.role]} className="capitalize">{s.role}</Badge><div className="mt-1 font-mono text-xs">{s.email}<br />{s.password}</div></div>)}
          </div>
        </div>
        <div className="card p-5 text-xs leading-relaxed text-slate-600">
          <h2 className="mb-2 text-sm font-bold text-slate-900">What you can try</h2>
          <ul className="list-disc space-y-1 pl-4">
            <li>Borrower: apply for a loan → instant AI risk score + SHAP explanation</li>
            <li>Lender: approve / reject with reasons, disburse test ETH, trigger contract reverts</li>
            <li>Auditor: verify integrity &amp; <b>simulate a tamper</b> to see it caught</li>
            <li>Registering yields RSA-signed credentials &amp; an on-chain hash</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
