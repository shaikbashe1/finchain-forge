// End-to-end API smoke test. Run with the full stack up:  node scripts/smoke-test.js
// Exercises login, fraud flag, registration, apply, decision, disburse, repay, contract reverts and tamper detection.
const B="http://localhost:5000/api";
const j=async(p,o={},t)=>{if(p==="/auth/register")return register(o.body);if(p==="/auth/staff-login"&&!o.body.challenge_id&&!o._raw)return staffTwoStep(o.body);const r=await fetch(B+p,{...o,headers:{"Content-Type":"application/json",...(t?{Authorization:"Bearer "+t}:{}),...(o.headers||{})},body:o.body?JSON.stringify(o.body):undefined});let d;try{d=await r.json()}catch{d=null}return{s:r.status,d}};
const staffTwoStep=async(body)=>{const a=await j("/auth/staff-login",{method:"POST",body,_raw:1});if(!a.d?.otp_required)return a;return j("/auth/staff-login",{method:"POST",body:{...body,challenge_id:a.d.challenge_id,otp:a.d.demo_otp}})};
const register=async(body)=>{const mobile="9"+String(Math.floor(Math.random()*1e9)).padStart(9,"0");const s=await j("/auth/signup/start",{method:"POST",body:{...body,mobile,email:`t${mobile}@example.com`}});if(s.s!==200)return s;return j("/auth/signup/verify",{method:"POST",body:{signup_id:s.d.signup_id,otp:s.d.demo_otp}})}; // sign-up now needs a mobile OTP
// borrower login is 2-step: identity check -> simulated OTP (returned in the response for the demo) -> login
const bLogin=async(aadhaar,pan)=>{const o=await j("/auth/borrower-otp/request",{method:"POST",body:{aadhaar,pan}});if(o.s!==200)return o;return j("/auth/borrower-login",{method:"POST",body:{aadhaar,pan,challenge_id:o.d.challenge_id,otp:o.d.demo_otp}})};
(async()=>{
 let r=await bLogin("XXXX-XXXX-2685","QAHFT1769V");console.log("borrower login",r.s,r.d.user,r.d.checks);const bt=r.d.token;
 const vc=await j("/auth/verify-credential",{method:"POST",body:r.d.credential});console.log("vc",vc.d.valid);
 const bad=JSON.parse(JSON.stringify(r.d.credential));bad.credential.name="Hacker";console.log("vc tampered",(await j("/auth/verify-credential",{method:"POST",body:bad})).d.valid);
 console.log("wrong pan",(await bLogin("XXXX-XXXX-2685","ZZZZZ9999Z")).s);
 // duplicates
 const st=await j("/auth/staff-login",{method:"POST",body:{email:"admin@demo.finchain.io",password:"Admin@123"}});const at=st.d.token;
 const stats=await j("/admin/stats",{},at);console.log("stats",stats.s,{m:stats.d.members,apps:stats.d.applications,pending:stats.d.pending,dups:stats.d.duplicate_aadhaar_groups.length,chain:stats.d.blockchain.connected});
 if(stats.d.duplicate_aadhaar_groups[0]){const g=stats.d.duplicate_aadhaar_groups[0];const m=await j("/members/"+g.members[0],{},at);const f=await bLogin(g.aadhaar,m.d.member.masked_pan);console.log("fraud login",f.s,f.d.error)}
 // register
 const reg=await j("/auth/register",{method:"POST",body:{full_name:"Test Borrower",date_of_birth:"1995-05-05",gender:"Male",city:"Hyderabad",employment_type:"Salaried",employment_years:4,employer_name:"Acme",annual_income:900000,monthly_expenses:25000}});console.log("register",reg.s,reg.d.demo_credentials||reg.d);
 const nt=reg.d.token;
 const mine=await j("/me",{},nt);console.log("me",mine.s,mine.d.member.member_id,mine.d.cibil.cibil_score,mine.d.transactions.length);
 const big=await j("/loans/apply",{method:"POST",body:{loan_purpose:"Personal",requested_amount:2000000,requested_tenure_months:24}},nt);console.log("apply above range (expect 422)",big.s,big.d.eligibility?.verdict,big.d.eligibility?.max_eligible_amount);
 const ap=await j("/loans/apply",{method:"POST",body:{loan_purpose:"Personal",requested_amount:50000,requested_tenure_months:24}},nt);console.log("apply",ap.s,ap.d.application?.application_id,ap.d.application?.ml?.risk_level,ap.d.ml_error,ap.d.chain_warning,ap.d.agreement?.cid?.slice(0,10));
 const id=ap.d.application.application_id;
 // lender
 const lt=(await j("/auth/staff-login",{method:"POST",body:{email:"lender@demo.finchain.io",password:"Lender@123"}})).d.token;
 console.log("reject w/o reason",(await j(`/loans/${id}/decision`,{method:"POST",body:{decision:"REJECT"}},lt)).s);
 {await j(`/video/${id}/start`,{method:"POST",body:{}},at);await j(`/video/${id}/join`,{method:"POST",body:{}},nt);console.log("video KYC complete",(await j(`/video/${id}/complete`,{method:"POST",body:{note:"smoke test: face matched ID"}},at)).s);}
 const dec=await j(`/loans/${id}/decision`,{method:"POST",body:{decision:"APPROVE",approved_amount:40000}},lt);console.log("approve",dec.s,dec.d.application?.status,dec.d.error);
 console.log("repay before disburse",(await j(`/loans/${id}/repay`,{method:"POST",body:{amount:5000}},lt)).d);
 const dis=await j(`/loans/${id}/disburse`,{method:"POST"},lt);console.log("disburse",dis.s,dis.d.application?.status,dis.d.error);
 const rp=await j(`/loans/${id}/repay`,{method:"POST",body:{amount:20000}},lt);console.log("repay",rp.s,rp.d.repayment,rp.d.error);
 console.log("overpay",(await j(`/loans/${id}/repay`,{method:"POST",body:{amount:999999}},lt)).d.reason);
 for(const k of["not_disbursed","unauthorized"])console.log("revert",k,(await j("/blockchain/simulate-failure",{method:"POST",body:{kind:k}},lt)).d);
 console.log("revert overpay",(await j("/blockchain/simulate-failure",{method:"POST",body:{kind:"overpay",application_id:id}},lt)).d);
 const at2=(await j("/auth/staff-login",{method:"POST",body:{email:"auditor@demo.finchain.io",password:"Auditor@123"}})).d.token;
 const v=await j(`/blockchain/verify/${id}`,{},at2);console.log("verify",v.d.overall,v.d.events.map(e=>e.eventType+":"+e.status).join(", "));
 const sim=await j(`/blockchain/simulate-tamper/${id}`,{method:"POST"},at2);console.log("tamper",sim.s,sim.d.steps?.map(s=>s.result?.overall||s.title));
 const sim2=await j(`/blockchain/simulate-tamper/APP-0005`,{method:"POST"},at2);console.log("tamper dataset",sim2.s,sim2.d.steps?.map(s=>s.result?.overall||s.title),sim2.d.error);
 console.log("verify after",(await j(`/blockchain/verify/${id}`,{},at2)).d.overall);
 const pend=await j("/loans?status=PENDING&limit=3",{},lt);console.log("pending",pend.d.total,pend.d.applications[0]?.application_id);
 const det=await j("/loans/"+pend.d.applications[0].application_id,{},lt);console.log("detail",det.s,det.d.application.ml?.risk_level,det.d.application.ml?.top_factors?.[0],det.d.suggested_reasons);
 console.log("docs",(await j("/ipfs/member/MBR-0001",{},at2)).d.documents.length);
 console.log("timeline",(await j(`/blockchain/timeline/${id}`,{},at2)).d.loan);
})().catch(e=>console.error("ERR",e));
