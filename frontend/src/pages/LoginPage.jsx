import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, takeNotice } from "../api.js";
import { useAuth } from "../auth.jsx";
import { ErrorBox, Hash, Tabs, Badge, Modal } from "../components/ui.jsx";
import LiveCapture from "../components/LiveCapture.jsx";
import { firebaseEnabled, googleIdToken } from "../firebase.js";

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


/** Face step shown after the OTP for members who enrolled a face */
function FaceStep({ step, onSession, onBack }) {
  const [err, setErr] = useState("");
  async function verify({ descriptor }) {
    setErr("");
    try { onSession(await api.post("/auth/face-login", { face_challenge_id: step.face_challenge_id, descriptor })); } catch (e) { setErr(e.message); if (/expired|3 times/i.test(e.message)) onBack(); }
  }
  async function skip() { try { onSession(await api.post("/auth/face-skip", { face_challenge_id: step.face_challenge_id })); } catch (e) { setErr(e.message); } }
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">✓ Code verified. One last step, {step.name}: look at the camera so we can confirm it is you.</div>
      <ErrorBox error={err} />
      <LiveCapture mode="verify" onDone={verify} onCancel={step.face_optional ? skip : undefined} />
      <button type="button" className="btn-secondary w-full" onClick={onBack}>← Back to sign in</button>
    </div>
  );
}

/** 6-digit code entry used by sign-in, Google sign-in and sign-up */
function OtpBox({ info, otp, setOtp, err, busy, submitLabel, onSubmit, onBack }) {
  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">✓ A one-time code was emailed to {info.sent_to}. Check your inbox (and spam).</div>
      {info.demo_otp && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">HACKATHON DEMO: email sending is not configured, so no email was sent. Your code is <b className="font-mono text-base tracking-widest" data-testid="demo-otp">{info.demo_otp}</b> (valid {Math.round(info.expires_in / 60)} min).</div>}
      <div><label htmlFor="otp" className="label">Enter the 6-digit code</label><input id="otp" className="input font-mono tracking-widest" inputMode="numeric" maxLength={6} autoFocus value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} placeholder="123456" required /></div>
      <ErrorBox error={err} />
      <button className="btn-primary w-full" disabled={busy || otp.length !== 6}>{busy ? "Verifying…" : submitLabel}</button>
      <button type="button" className="btn-secondary w-full" onClick={onBack}>← Back</button>
    </form>
  );
}

const GoogleG = () => <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>;

/** "Continue with Google": real Firebase popup when configured, otherwise a clearly-labelled demo account chooser */
function GoogleButton({ cfg, onFound, onNew }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function go(body) {
    setBusy(true); setErr("");
    try { const r = await api.post("/auth/google", body); setOpen(false); r.found ? onFound(r, body) : onNew(r.profile, body); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  async function click() {
    if (firebaseEnabled && cfg?.firebase !== false) { try { go({ id_token: await googleIdToken() }); } catch (e) { setErr(e.message); } } else setOpen(true);
  }
  return (
    <>
      <button type="button" className="btn-secondary w-full gap-2" onClick={click}><GoogleG /> Continue with Google</button>
      {err && !open && <ErrorBox error={err} />}
      {open && (
        <Modal title="Choose a Google account (demo)" onClose={() => setOpen(false)}>
          <p className="mb-3 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">DEMO MODE: this is a simulated chooser, not Google. Add Firebase keys to use real Google sign-in.</p>
          <div className="space-y-2">
            {(cfg?.demo_google_accounts || []).map((a) => (
              <button key={a.email} className="flex w-full items-center gap-3 rounded-lg border border-slate-200 p-3 text-left hover:bg-slate-50" disabled={busy} onClick={() => go({ demo_email: a.email, demo_name: a.name })}>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{a.name[0]}</span>
                <span><span className="block text-sm font-semibold">{a.name}</span><span className="block text-xs text-slate-500">{a.email}</span></span>
              </button>
            ))}
            <form className="flex gap-2 pt-2" onSubmit={(e) => { e.preventDefault(); go({ demo_email: email, demo_name: email.split("@")[0] }); }}>
              <input aria-label="Other Google email" type="email" required className="input" placeholder="Use another Google account (new user)" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn-primary" disabled={busy}>Next</button>
            </form>
          </div>
          <ErrorBox error={err} />
        </Modal>
      )}
    </>
  );
}

function Divider() { return <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400"><span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" /></div>; }

function BorrowerLogin({ onSession, cfg, onGoSignup }) {
  const [aadhaar, setAadhaar] = useState("");
  const [pan, setPan] = useState("");
  const [err, setErr] = useState("");
  const [checks, setChecks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(FALLBACK_BORROWERS);
  const [otpStep, setOtpStep] = useState(null); // { challenge_id | method:"firebase", demo_otp, expires_in, aadhaar, pan, google? }
  const [otp, setOtp] = useState("");
  const [face, setFace] = useState(null);
  const [noAccount, setNoAccount] = useState(null); // Google email that has no account yet
  useEffect(() => { api.get("/auth/demo-accounts").then((d) => setDemo(d.borrowers || [])).catch(() => {}); }, []);

  const route = (r) => { if (r.face_required) setFace(r); else onSession(r); };

  // Step 1: verify Aadhaar + PAN, "send" the one-time code
  async function requestOtp(a, p) {
    setBusy(true); setErr(""); setChecks(null); setOtp("");
    try { const r = await api.post("/auth/borrower-otp/request", { aadhaar: a, pan: p }); setOtpStep({ ...r, aadhaar: a, pan: p }); setChecks(r.checks); }
    catch (e) { setErr(e.message); setChecks(e.data?.checks || null); } finally { setBusy(false); }
  }
  // Google sign-in found an account -> same OTP step
  function fromGoogle(r, body) { setOtp(""); setErr(""); setOtpStep({ ...r, google: body }); }
  // Step 2: log in with the code (or the Firebase phone code)
  async function verifyOtp(e) {
    e?.preventDefault(); setBusy(true); setErr("");
    try {
      const base = otpStep.google ? { ...otpStep.google } : { aadhaar: otpStep.aadhaar, pan: otpStep.pan };
      const extra = { challenge_id: otpStep.challenge_id, otp };
      route(await api.post(otpStep.google ? "/auth/google/verify" : "/auth/borrower-login", { ...base, ...extra }));
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  const labels = { aadhaar_format_valid: "Aadhaar format", pan_format_valid: "PAN format", aadhaar_exists: "Aadhaar exists", pan_exists: "PAN exists", aadhaar_pan_same_member: "Aadhaar & PAN same member", age_18_plus: "Age ≥ 18" };

  if (face) return <FaceStep step={face} onSession={onSession} onBack={() => { setFace(null); setOtpStep(null); }} />;
  if (otpStep) return <OtpBox info={otpStep} otp={otp} setOtp={setOtp} err={err} busy={busy} submitLabel="Verify code & Sign in" onSubmit={verifyOtp} onBack={() => { setOtpStep(null); setErr(""); }} />;

  return (
    <div className="space-y-4">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); requestOtp(aadhaar, pan); }}>
        <Field id="aadhaar" label="Aadhaar (masked)"><input id="aadhaar" className="input font-mono" placeholder="XXXX-XXXX-1234" value={aadhaar} onChange={(e) => setAadhaar(e.target.value.toUpperCase())} required /></Field>
        <Field id="pan" label="PAN"><input id="pan" className="input font-mono" placeholder="ABCDE1234F" maxLength={10} value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} required /></Field>
        <ErrorBox error={err} />
        {checks && (
          <ul className="grid grid-cols-2 gap-1 rounded-lg bg-slate-50 p-3 text-xs">
            {Object.entries(labels).filter(([k]) => k in checks).map(([k, l]) => <li key={k} className={checks[k] ? "text-emerald-700" : "text-red-600"}>{checks[k] ? "✓" : "✗"} {l}</li>)}
            {"duplicate_aadhaar" in checks && <li className={checks.duplicate_aadhaar ? "font-bold text-red-600" : "text-emerald-700"}>{checks.duplicate_aadhaar ? "✗ DUPLICATE AADHAAR — FRAUD FLAG" : "✓ No duplicate Aadhaar"}</li>}
          </ul>
        )}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Verifying identity…" : "Verify identity & get code"}</button>
      </form>
      <Divider />
      <GoogleButton cfg={cfg} onFound={(r, b) => { setNoAccount(null); fromGoogle(r, b); }} onNew={(profile) => setNoAccount(profile.email)} />
      {noAccount && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          No account exists for <b>{noAccount}</b>. Please sign up first, then sign in with Google.
          <button type="button" className="btn-primary mt-2 w-full" onClick={onGoSignup}>Go to Sign up</button>
        </div>
      )}
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quick demo login</div>
        <div className="flex flex-wrap gap-2">
          {demo.map((d) => <button key={d.member_id} type="button" className="btn-secondary" onClick={() => { setAadhaar(d.masked_aadhaar); setPan(d.masked_pan); requestOtp(d.masked_aadhaar, d.masked_pan); }}>{d.member_id} {d.full_name.split(" ")[0]}</button>)}
        </div>
        <p className="mt-2 text-xs text-slate-500">MBR-0001 → Aadhaar <code>XXXX-XXXX-2685</code> · PAN <code>QAHFT1769V</code></p>
      </div>
    </div>
  );
}

function Register({ onSession, prefill, cfg, onGoogleExisting, onGoogleNew }) {
  const [f, setF] = useState({ full_name: prefill?.profile?.name?.replace(/[^A-Za-z .'-]/g, "") || "", date_of_birth: "", gender: "Male", city: "Hyderabad", employment_type: "Salaried", employment_years: 2, employer_name: "", annual_income: 600000, monthly_expenses: 20000, mobile: "", email: prefill?.profile?.email || "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null); // OTP sent
  const [otp, setOtp] = useState("");
  const [done, setDone] = useState(null);
  const [kycDone, setKycDone] = useState(null); // live capture result
  const [kycOpen, setKycOpen] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const state = CITY_STATE[f.city] || "Andhra Pradesh";
  const maxDob = new Date(Date.now() - 18 * 365.25 * 864e5).toISOString().slice(0, 10);
  const g = prefill?.google;

  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const r = await api.post("/auth/signup/start", { ...f, ...(g?.id_token ? { google_id_token: g.id_token } : g?.demo_email ? { google_demo_email: g.demo_email } : {}) });
      setPending(r);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  async function verify(e) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      setDone(await api.post("/auth/signup/verify", { signup_id: pending.signup_id, otp }));
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  async function saveKyc(p) {
    const r = await api.post("/kyc/capture", p); setKycDone(r); setKycOpen(false);
  }

  if (done) {
    const c = done.demo_credentials;
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="text-lg font-bold text-emerald-800">✓ Email verified, registered &amp; identity verified</div>
          <p className="mt-1 text-sm text-emerald-900">{c.message}</p>
          <dl className="mt-3 grid grid-cols-[110px_1fr] gap-y-1 text-sm">
            <dt className="text-slate-500">Member ID</dt><dd className="font-mono font-bold">{c.member_id}</dd>
            <dt className="text-slate-500">Aadhaar</dt><dd className="font-mono font-bold">{c.aadhaar}</dd>
            <dt className="text-slate-500">PAN</dt><dd className="font-mono font-bold">{c.pan}</dd>
            <dt className="text-slate-500">Mobile (credit SMS)</dt><dd className="font-mono">{c.phone}</dd>
            <dt className="text-slate-500">Email</dt><dd className="font-mono">{c.email}</dd>
          </dl>
        </div>
        <div className="rounded-xl border border-slate-200 p-4">
          <div className="mb-1 font-bold text-slate-900">Live capture &amp; address check <span className="text-xs font-normal text-slate-500">(recommended)</span></div>
          {kycDone ? (
            <ul className="space-y-1 text-sm">
              <li className="text-emerald-700">✓ Live photo saved to IPFS · <span className="font-mono text-xs">{kycDone.cid.slice(0, 18)}…</span></li>
              <li className={kycDone.address.match === true ? "text-emerald-700" : kycDone.address.match === false ? "text-red-600" : "text-amber-700"}>{kycDone.address.match === true ? "✓" : kycDone.address.match === false ? "✗" : "⚠"} {kycDone.address.note}</li>
              <li className={kycDone.face ? "text-emerald-700" : "text-amber-700"}>{kycDone.face ? "✓ " + kycDone.face : "⚠ Face not enrolled (no clear face in the photo)"}</li>
            </ul>
          ) : <p className="text-sm text-slate-600">Take a live selfie and share your location. We compare it to your registered city and keep a face template so you can sign in with your face next time.</p>}
          {!kycDone && <button className="btn-secondary mt-3" onClick={() => setKycOpen(true)}>📸 Capture now</button>}
        </div>
        {kycOpen && <Modal title="Live capture" onClose={() => setKycOpen(false)}><LiveCapture mode="enroll" onDone={saveKyc} onCancel={() => setKycOpen(false)} /></Modal>}
        {done.chain_warning && <p className="text-xs text-amber-700">{done.chain_warning}</p>}
        <button className="btn-primary w-full" onClick={() => onSession(done)}>Continue to dashboard →</button>
      </div>
    );
  }
  if (pending) return (
    <div className="space-y-3">
      <OtpBox info={pending} otp={otp} setOtp={setOtp} err={err} busy={busy} submitLabel="Verify email & create account" onSubmit={verify} onBack={() => { setPending(null); setErr(""); setOtp(""); }} />
    </div>
  );
  return (
    <form onSubmit={submit} className="space-y-3">
      {!g && <><GoogleButton cfg={cfg} onFound={onGoogleExisting} onNew={onGoogleNew} /><Divider /></>}
      {g && <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">Signing up with Google: <b>{prefill.profile.email}</b>. Fill the rest and verify the code we email you.</div>}
      <Field id="r-name" label="Full name"><input id="r-name" className="input" required value={f.full_name} onChange={set("full_name")} placeholder="e.g. Asha Reddy" /></Field>
      <Field id="r-email" label="Gmail address (sign-in codes are emailed here)"><input id="r-email" type="email" className="input" required readOnly={!!g} value={f.email} onChange={set("email")} placeholder="you@gmail.com" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-mobile" label="Mobile (only for loan-credit SMS)"><div className="flex"><span className="rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-500">+91</span><input id="r-mobile" className="input rounded-l-none font-mono" inputMode="numeric" maxLength={10} required value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value.replace(/\D/g, "") })} placeholder="9876543210" /></div></Field>
        <Field id="r-dob" label="Date of birth (18+)"><input id="r-dob" type="date" className="input" required max={maxDob} value={f.date_of_birth} onChange={set("date_of_birth")} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-gender" label="Gender"><select id="r-gender" className="input" value={f.gender} onChange={set("gender")}><option>Male</option><option>Female</option></select></Field>
        <Field id="r-city" label="City (checked against your live location)"><select id="r-city" className="input" value={f.city} onChange={set("city")}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
      </div>
      <Field id="r-state" label="State (auto)"><input id="r-state" className="input bg-slate-50" readOnly value={state} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-emp" label="Employment type"><select id="r-emp" className="input" value={f.employment_type} onChange={set("employment_type")}>{EMP.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field id="r-years" label="Employment years"><input id="r-years" type="number" min="0" max="50" className="input" value={f.employment_years} onChange={set("employment_years")} /></Field>
      </div>
      <Field id="r-employer" label="Employer name (or Self / N/A)"><input id="r-employer" className="input" value={f.employer_name} onChange={set("employer_name")} placeholder="Self" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-income" label="Annual income (₹)"><input id="r-income" type="number" min="0" required className="input" value={f.annual_income} onChange={set("annual_income")} /></Field>
        <Field id="r-exp" label="Monthly expenses (₹)"><input id="r-exp" type="number" min="0" required className="input" value={f.monthly_expenses} onChange={set("monthly_expenses")} /></Field>
      </div>
      <p className="text-xs text-slate-500">Aadhaar and PAN are auto-generated demo values; your email and mobile are yours. A synthetic CIBIL score (500–750) is assigned.</p>
      <ErrorBox error={err} />
      <button className="btn-primary w-full" disabled={busy || f.mobile.length !== 10}>{busy ? "Sending code…" : "Email me a code"}</button>
    </form>
  );
}

function StaffLogin({ onSession, role, cfg }) {
  const me = STAFF.find((x) => x.role === role);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(null); // email-code step: { challenge_id, sent_to, demo_otp, expires_in, email, password, role }
  const [otp, setOtp] = useState("");
  async function go(e, p, r) {
    setBusy(true); setErr("");
    try {
      const res = await api.post("/auth/staff-login", { email: e, password: p, role: r });
      if (res.otp_required) { setOtp(""); setStep({ ...res, email: e, password: p, role: r }); } else onSession(res);
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  async function googleStart() {
    setBusy(true); setErr("");
    try {
      const id_token = await googleIdToken();
      const res = await api.post("/auth/staff-google", { id_token, role });
      setOtp(""); setStep({ ...res, role, google: { id_token } });
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  async function verify(ev) {
    ev.preventDefault(); setBusy(true); setErr("");
    if (step.google) { try { onSession(await api.post("/auth/staff-google", { id_token: step.google.id_token, role, challenge_id: step.challenge_id, otp })); } catch (x) { setErr(x.message); } finally { setBusy(false); } return; }
    try { onSession(await api.post("/auth/staff-login", { email: step.email, password: step.password, role: step.role, challenge_id: step.challenge_id, otp })); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  if (step) return (
    <OtpBox info={{ ...step, sent_to: step.sent_to + " (email)" }} otp={otp} setOtp={setOtp} err={err} busy={busy} submitLabel="Verify code & Sign in" onSubmit={verify} onBack={() => { setStep(null); setErr(""); }} />
  );
  return (
    <div className="space-y-4">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go(email, password, role); }}>
        <h3 className="text-lg font-bold capitalize">{role} sign-in</h3>
        <p className="-mt-2 text-xs text-slate-500">This page is only for the {role} account. Password first, then a 6-digit code emailed to the {role}'s Gmail.</p>
        <Field id="s-email" label="Email"><input id="s-email" type="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={me.email} /></Field>
        <Field id="s-pass" label="Password"><input id="s-pass" type="password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Checking…" : "Login & email me a code"}</button>
        <p className="text-xs text-slate-500">After your password, a 6-digit code is emailed to your Gmail.</p>
      </form>
      {firebaseEnabled && cfg?.firebase !== false && (
        <>
          <Divider />
          <button type="button" className="btn-secondary w-full gap-2" disabled={busy} onClick={googleStart}><GoogleG /> Continue with Google</button>
          <p className="text-xs text-slate-500">Only the Google account registered for the {role} role is accepted. A 6-digit code is then emailed to it.</p>
        </>
      )}
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Quick demo login</div>
        <div className="flex gap-2"><button className="btn-secondary capitalize" onClick={() => { setEmail(me.email); setPassword(me.password); go(me.email, me.password, role); }}>{role} demo login</button></div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const { session, login } = useAuth();
  const nav = useNavigate();
  const [tab, setTabRaw] = useState(() => (["lender", "admin", "auditor", "register"].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : "borrower"));
  const setTab = (t) => { setTabRaw(t); window.history.replaceState(null, "", t === "borrower" ? "/login" : `/login#${t}`); };
  const [notice] = useState(() => takeNotice());
  const [cfg, setCfg] = useState(null);
  const [prefill, setPrefill] = useState(null);
  useEffect(() => { // keep trying if the server is briefly unreachable
    let timer, gone = false;
    const load = () => api.get("/auth/config").then((c) => !gone && setCfg(c)).catch(() => { if (!gone) timer = setTimeout(load, 4000); });
    load();
    return () => { gone = true; clearTimeout(timer); };
  }, []);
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
        {notice && <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</div>}
        <a className="mb-3 block text-right text-sm font-semibold text-indigo-700 underline" href="/about">About: how to use this site</a>
        <Tabs value={tab} onChange={setTab} tabs={[["borrower", "Sign in"], ["register", "Sign up"], ["lender", "Lender"], ["admin", "Admin"], ["auditor", "Auditor"]]} />
        <div className="mt-5">
          {tab === "borrower" && <BorrowerLogin onSession={onSession} cfg={cfg} onGoSignup={() => setTab("register")} />}
          {tab === "register" && (
            <Register key={prefill?.profile?.email || "plain"} onSession={onSession} prefill={prefill} cfg={cfg} onGoogleExisting={() => setTab("borrower")} onGoogleNew={(profile, google) => setPrefill({ profile, google })} />
          )}
          {tab === "lender" && <a className="mb-3 block rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-center text-sm font-semibold text-indigo-800" href="/request-lender">New company? Request to become a lender →</a>}
          {["lender", "admin", "auditor"].includes(tab) && <StaffLogin key={tab} role={tab} onSession={onSession} cfg={cfg} />}
        </div>
      </div>
      <aside className="space-y-4">
        <div className="card p-5 text-sm">
          <h2 className="mb-1 font-bold text-slate-900">Test credentials</h2>
          <p className="mb-3 rounded bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">DEMO ONLY — synthetic accounts for the hackathon. Not real credentials.</p>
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
            <li><a className="underline" href="/request-lender">Request to become a lender</a> (company email)</li>
            <li>Registering yields RSA-signed credentials &amp; an on-chain hash</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
