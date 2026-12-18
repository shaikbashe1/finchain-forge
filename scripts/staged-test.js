// End-to-end test of the staged (year-wise) education loan flow. Needs the stack running (npm run dev / start.sh).
const B = "http://localhost:5000/api";
const j = async (path, { method = "GET", body, form, token, _raw } = {}) => {
  if (path === "/auth/register") return register(body);
  if (path === "/auth/staff-login" && body && !body.challenge_id && !_raw) { const a = await j(path, { method, body, _raw: 1 }); if (!a.d?.otp_required) return a; return j(path, { method, body: { ...body, challenge_id: a.d.challenge_id, otp: a.d.demo_otp } }); }
  const headers = token ? { Authorization: "Bearer " + token } : {};
  if (body) headers["Content-Type"] = "application/json";
  const r = await fetch(B + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  return { s: r.status, d: await r.json().catch(() => ({})) };
};
const register = async (body) => { const mobile = "9" + String(Math.floor(Math.random() * 1e9)).padStart(9, "0"); const s = await j("/auth/signup/start", { method: "POST", body: { ...body, mobile, email: `t${mobile}@example.com` } }); if (s.s !== 200) return s; return j("/auth/signup/verify", { method: "POST", body: { signup_id: s.d.signup_id, otp: s.d.demo_otp } }); }; // sign-up needs a mobile OTP
const file = (name, text) => { const f = new FormData(); f.set("file", new Blob([text], { type: "application/pdf" }), name); return f; };
const show = (l, r, pick) => console.log(l.padEnd(44), r.s, pick ? pick(r.d) : "");
(async () => {
  const reg = await j("/auth/register", { method: "POST", body: { full_name: "Staged Test Student", date_of_birth: "1996-04-04", gender: "Male", city: "Hyderabad", employment_type: "Salaried", employment_years: 4, employer_name: "Acme", annual_income: 1800000, monthly_expenses: 25000 } });
  const cr = reg.d.demo_credentials || reg.d;
  const otp = (await j("/auth/borrower-otp/request", { method: "POST", body: { aadhaar: cr.aadhaar, pan: cr.pan } })).d;
  const bt = (await j("/auth/borrower-login", { method: "POST", body: { aadhaar: cr.aadhaar, pan: cr.pan, challenge_id: otp.challenge_id, otp: otp.demo_otp } })).d.token;
  const lt = (await j("/auth/staff-login", { method: "POST", body: { email: "lender@demo.finchain.io", password: "Lender@123" } })).d.token;
  const fs = file("fee_structure.pdf", "%PDF-1.4 synthetic fee structure " + Date.now()); fs.set("doc_type", "FEE_STRUCTURE");
  show("upload fee structure", await j("/ipfs/upload", { method: "POST", form: fs, token: bt }));
  show("apply 18.5L (expect 422)", await j("/loans/apply", { method: "POST", token: bt, body: { loan_purpose: "Education", requested_tenure_months: 60, fee_schedule: [450000, 450000, 475000, 475000] } }), (d) => d.error);
  const ap = await j("/loans/apply", { method: "POST", token: bt, body: { loan_purpose: "Education", requested_tenure_months: 48, fee_schedule: [100000, 100000, 100000] } });
  show("apply 3L over 3 years", ap, (d) => `${d.application?.application_id} rate ${d.application?.interest_rate}% emi ${d.application?.emi_with_interest} total ${d.application?.total_repayable} ${d.error || ""}`);
  const id = ap.d.application.application_id;
  const cl = await j(`/loans/${id}/checklist`, { token: lt });
  cl.d.items.forEach((i) => console.log("   ", i.ok ? "✓" : "✗", i.blocking ? "" : "(warn)", i.label));
  show("old one-shot disburse (expect 409)", await j(`/loans/${id}/disburse`, { method: "POST", token: lt }), (d) => d.error?.slice(0, 60));
  const at = (await j("/auth/staff-login", { method: "POST", body: { email: "admin@demo.finchain.io", password: "Admin@123" } })).d.token;
  await j(`/video/${id}/start`, { method: "POST", token: at, body: {} }); await j(`/video/${id}/join`, { method: "POST", token: bt, body: {} });
  show("video KYC complete", await j(`/video/${id}/complete`, { method: "POST", token: at, body: { note: "staged test: ID matched" } }), (d) => d.call?.status);
  show("approve", await j(`/loans/${id}/decision`, { method: "POST", token: lt, body: { decision: "APPROVE", reason: "Checklist met" } }), (d) => d.application?.status || d.error);
  show("receipt y2 before y1 (expect 409)", await j(`/loans/${id}/tranches/2/receipt`, { method: "POST", token: bt, form: Object.assign(file("r.pdf", "x"), {}) }), (d) => d.error?.slice(0, 70));
  const r1 = file("fee_receipt_y1.pdf", "%PDF college receipt year1 " + Date.now()); r1.set("amount", "90000");
  show("year1 receipt (₹90,000 < planned 1,00,000)", await j(`/loans/${id}/tranches/1/receipt`, { method: "POST", token: bt, form: r1 }), (d) => d.tranches?.[0]?.status);
  show("year1 disburse", await j(`/loans/${id}/tranches/1/disburse`, { method: "POST", token: lt }), (d) => d.note || d.error);
  show("year2 receipt before bill (expect 409)", await j(`/loans/${id}/tranches/2/receipt`, { method: "POST", token: bt, form: (() => { const f = file("r2.pdf", "y2"); f.set("amount", "100000"); return f; })() }), (d) => d.error?.slice(0, 70));
  show("year1 verify before bill (expect 409)", await j(`/loans/${id}/tranches/1/verify`, { method: "POST", token: lt }), (d) => d.error);
  show("year1 payment bill", await j(`/loans/${id}/tranches/1/proof`, { method: "POST", token: bt, form: file("paid_y1.pdf", "%PDF paid y1 " + Date.now()) }), (d) => d.tranches?.[0]?.status);
  show("year1 verify", await j(`/loans/${id}/tranches/1/verify`, { method: "POST", token: lt }), (d) => d.tranches?.[0]?.status);
  const r2 = file("fee_receipt_y2.pdf", "%PDF college receipt y2 " + Date.now()); r2.set("amount", "100000");
  show("year2 receipt", await j(`/loans/${id}/tranches/2/receipt`, { method: "POST", token: bt, form: r2 }), (d) => d.tranches?.[1]?.status);
  show("year2 disburse", await j(`/loans/${id}/tranches/2/disburse`, { method: "POST", token: lt }), (d) => d.note || d.error);
  show("repay ₹5,000", await j(`/loans/${id}/repay`, { method: "POST", token: bt, body: { amount: 5000 } }), (d) => JSON.stringify(d.repayment) || d.error);
  show("overpay (expect revert)", await j(`/loans/${id}/repay`, { method: "POST", token: bt, body: { amount: 9999999 } }), (d) => d.reason || d.error);
  const pv = (await j(`/loans/${id}/plan`, { token: bt })).d;
  console.log("plan:", pv.monthly_rule.text);
  console.log("disbursed so far", pv.disbursed_so_far, "remaining to disburse", pv.remaining_to_disburse);
  const v = await j(`/blockchain/verify/${id}`, { token: lt });
  console.log("verify chain events:", v.s, (v.d.events || []).map((e) => e.event_type + ":" + e.status).join(", "));
})().catch((e) => console.error("ERR", e));
