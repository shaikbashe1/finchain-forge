// End-to-end test: sign-up OTP, Google sign-in, live capture, face login, video KYC gate, QR pay + SMS quota
const B = process.env.API || "http://127.0.0.1:5000/api";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const call = async (p, o = {}, tok) => { const r = await fetch(B + p, { method: o.method || (o.body ? "POST" : "GET"), headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const png = "data:image/png;base64," + Buffer.alloc(2000, 7).toString("base64");
const desc = (seed, noise = 0) => Array.from({ length: 128 }, (_, i) => Math.sin(i * seed) * 0.2 + (noise ? (Math.random() - 0.5) * noise : 0));
(async () => {
  const prof = { full_name: "Test Kyc Person", date_of_birth: "1995-04-02", gender: "Male", city: "Hyderabad", employment_type: "Salaried", employment_years: 4, annual_income: 900000, monthly_expenses: 15000, employer_name: "Acme" };
  // sign-up
  let r = await call("/auth/signup/start", { body: { ...prof, mobile: "12345", email: "a@example.com" } }); ok(r.s === 400, "bad mobile rejected");
  const mobile = "9" + String(Math.floor(Math.random() * 1e9)).padStart(9, "0"); const email = `kyc${mobile}@example.com`;
  r = await call("/auth/signup/start", { body: { ...prof, mobile, email } }); ok(r.s === 200 && r.j.demo_otp && r.j.method === "email", "signup/start emails a code (demo: shown)");
  const sid = r.j.signup_id, otp = r.j.demo_otp;
  r = await call("/auth/signup/verify", { body: { signup_id: sid, otp: otp === "000000" ? "111111" : "000000" } }); ok(r.s === 401, "wrong signup otp rejected");
  r = await call("/auth/signup/verify", { body: { signup_id: sid, otp } }); ok(r.s === 201 && r.j.demo_credentials, "signup verified -> account created");
  const me = r.j.demo_credentials, tok = r.j.token;
  r = await call("/auth/signup/verify", { body: { signup_id: sid, otp } }); ok(r.s === 401, "signup otp single-use");
  r = await call("/auth/signup/start", { body: { ...prof, mobile, email } }); ok(r.s === 409, "duplicate mobile/email blocked");
  const cfg = (await call("/auth/config")).j;
  if (cfg.google_demo) {
  // Google demo
  r = await call("/auth/google", { body: { demo_email: "nobody@example.com" } }); ok(r.s === 200 && r.j.found === false, "unknown google account -> sign up prefilled");
  r = await call("/auth/google", { body: { demo_email: "ranveer.srivastava51@demo.finchain.io" } }); ok(r.j.found && r.j.demo_otp, "demo google account -> OTP step");
  const g = r.j;
  r = await call("/auth/google/verify", { body: { demo_email: "ranveer.srivastava51@demo.finchain.io", challenge_id: g.challenge_id, otp: g.demo_otp } });
  ok(r.s === 200 && r.j.user?.member_id, "google + otp signs in (or asks face): " + JSON.stringify(Object.keys(r.j)));
  } else console.log("SKIP google demo checks (Firebase is configured: real Google popup needs a browser)");
  // live capture + address
  r = await call("/kyc/capture", { body: { image: png, lat: 17.4, lon: 78.5, accuracy: 20, descriptor: desc(1) } }, tok); ok(r.s === 201 && r.j.address.match === true, "capture in Hyderabad -> address matches");
  r = await call("/kyc/capture", { body: { image: png, lat: 28.6, lon: 77.2 } }, tok); ok(r.s === 201 && r.j.address.match === false, "capture in Delhi -> address mismatch");
  r = await call("/kyc/capture", { body: { image: "data:text/html;base64,AAAA", lat: 1, lon: 1 } }, tok); ok(r.s === 400, "non-image rejected");
  r = await call("/kyc/capture", { body: { image: png, lat: 17.4, lon: 78.5, descriptor: desc(1) } }, tok); ok(r.s === 201, "re-capture ok");
  // face login: borrower login -> otp -> face required
  const lg = async () => { const q = await call("/auth/borrower-otp/request", { body: { aadhaar: me.aadhaar, pan: me.pan } }); return call("/auth/borrower-login", { body: { aadhaar: me.aadhaar, pan: me.pan, challenge_id: q.j.challenge_id, otp: q.j.demo_otp } }); };
  r = await lg(); ok(r.j.face_required && r.j.face_challenge_id, "enrolled member gets face step after OTP");
  let f = await call("/auth/face-login", { body: { face_challenge_id: r.j.face_challenge_id, descriptor: desc(2) } }); ok(f.s === 401, "different face rejected");
  f = await call("/auth/face-login", { body: { face_challenge_id: r.j.face_challenge_id, descriptor: desc(1, 0.02) } }); ok(f.s === 200 && f.j.user, "same face signs in");
  r = await lg(); f = await call("/auth/face-skip", { body: { face_challenge_id: r.j.face_challenge_id } }); ok(f.s === 200 && f.j.user, "optional face can be skipped");
  // video gate
  const staff = async (e, p, role) => { const a = await call("/auth/staff-login", { body: { email: e, password: p, role } }); ok(a.j.otp_required && a.j.demo_otp, "staff password step asks for the emailed code"); const bad = await call("/auth/staff-login", { body: { email: e, password: p, role, challenge_id: a.j.challenge_id, otp: "000000" } }); ok(bad.s === 401, "wrong staff code rejected"); const b = await call("/auth/staff-login", { body: { email: e, password: p, role, challenge_id: a.j.challenge_id, otp: a.j.demo_otp } }); return b.j.token; };
  const lender = await staff("lender@demo.finchain.io", "Lender@123", "lender"), admin = await staff("admin@demo.finchain.io", "Admin@123", "admin");
  ok(lender && admin, "staff tokens");
  r = await call("/loans/apply", { body: { requested_amount: 30000, requested_tenure_months: 12, loan_purpose: "Personal" } }, tok);
  const appId = r.j.application?.application_id || r.j.application_id; ok(!!appId, "borrower applied " + appId + " " + (r.j.error || ""));
  r = await call(`/loans/${appId}/decision`, { body: { decision: "APPROVE" } }, lender); ok(r.s === 409 && r.j.video_required, "approve blocked without video KYC: " + r.j.error);
  r = await call(`/video/${appId}/complete`, { body: { note: "x" } }, admin); ok(r.s === 409, "cannot complete before start");
  r = await call(`/video/${appId}/start`, { body: {} }, admin); ok(r.s === 201 && r.j.call.url.includes("meet.jit.si"), "admin starts call");
  r = await call(`/video/${appId}/complete`, { body: { note: "ID matched face" } }, admin); ok(r.s === 409, "cannot complete before borrower joins");
  r = await call(`/video/${appId}/join`, { body: {} }, tok); ok(r.s === 200 && r.j.call.borrower_joined_at, "borrower joins");
  r = await call(`/video/${appId}/join`, { body: {} }, lender); ok(r.s === 403, "lender cannot use borrower join");
  r = await call(`/video/${appId}/complete`, { body: { note: "ID matched face" } }, admin); ok(r.s === 200 && r.j.call.status === "COMPLETED", "admin completes call");
  r = await call(`/loans/${appId}/decision`, { body: { decision: "APPROVE" } }, lender); ok(r.s === 200 || (r.s === 409 && !r.j.video_required), "approve passes the video gate (status " + r.s + " " + (r.j.error || "") + ")");
  if (r.s === 200) {
    r = await call(`/loans/${appId}/disburse`, { body: {} }, lender); ok(r.s === 200, "disbursed " + (r.j.error || ""));
    // QR pay
    const before = (await call("/sms", {}, lender)).j.quota.used;
    r = await call("/pay/create", { body: { application_id: appId, amount: 2500 } }, lender); ok(r.s === 201 && r.j.payload.startsWith("finchain://pay/"), "QR payload created");
    const t = r.j.token;
    const other = await call("/auth/borrower-login", { body: {} }); 
    r = await call(`/pay/${t}`, {}, tok); ok(r.s === 200 && r.j.amount === 2500 && r.j.status === "PENDING", "borrower sees the request");
    r = await call(`/pay/${t}/confirm`, { body: {} }, lender); ok(r.s === 403, "lender cannot confirm as borrower");
    r = await call(`/pay/${t}/confirm`, { body: {} }, tok); ok(r.s === 200 && r.j.repayment.amount === 2500, "borrower scans and pays: remaining " + r.j.repayment?.remaining);
    ok(r.j.sms.lender?.status === "SIMULATED", "credit SMS sent to lender's mobile");
    r = await call(`/pay/${t}/confirm`, { body: {} }, tok); ok(r.s === 409, "code cannot be reused");
    r = await call("/pay/create", { body: { application_id: appId, amount: 999999999 } }, lender); const t2 = r.j.token;
    r = await call(`/pay/${t2}/confirm`, { body: {} }, tok); ok(r.s === 409 && r.j.reverted, "overpay reverts on-chain, nothing recorded: " + r.j.reason);
    const inbox = await call("/sms", {}, lender); ok(inbox.j.messages.some((m) => m.kind === "CREDIT" && m.body.includes("credited")) && inbox.j.quota.used === before + 1, "SMS inbox shows credit message; quota used " + inbox.j.quota.used + "/" + inbox.j.quota.limit);
    r = await call("/pay/create", { body: { application_id: "APP-0001", amount: 100 } }, tok); ok(r.s === 403 || r.s === 404 || r.s === 409, "cannot make a pay code for someone else's loan (" + r.s + ")");
  }
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
