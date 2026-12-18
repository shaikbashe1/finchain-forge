import { useState } from "react";
import { Link } from "react-router-dom";

// End-to-end journey per role. Each step: [screenshot, title, [what each red number means], what you get]
const FLOWS = {
  Borrower: [
    ["register.png", "New here? Sign up", ["Sign up tab", "Continue with Google to fill your email", "Or type your name, Gmail and other details"], "A code is emailed; after it, your account, signed credential and on-chain hash are created."],
    ["borrower.png", "Sign in", ["Sign in tab", "Enter Aadhaar and PAN, then Verify identity & get code", "Or Continue with Google", "Or a Quick demo login"], "Your identity is checked and your dashboard opens. New users use Sign up first."],
    ["b1.jpg", "Your dashboard", ["Apply for Loan", "View your RSA-signed credential", "Sign with pencil"], "You see your profile, CIBIL score and loans. The credential proves who you are."],
    ["b2.jpg", "Live KYC", ["Live KYC section", "Capture now: photo, location and face"], "Your address is matched with your live location. This appears in the lender's checklist."],
    ["b3.jpg", "Estimate before applying", ["Estimate section", "Calculate estimated approval"], "You learn how much you are likely to get for each purpose."],
    ["b4.jpg", "Apply", ["Choose the purpose", "Enter the amount or the year-wise fees"], "The AI gives a Low, Medium or High risk score with reasons, a loan agreement is created and its hash goes to the blockchain."],
    ["b5.jpg", "Track your application", ["My loan applications", "Details"], "You see status, documents, video KYC call and the loan timeline."],
    ["b6.jpg", "Money, repayments and documents", ["Balance and payments: press Pay to repay", "My documents: each file has a CID"], "You see amount received, paid back, still to pay, and every transaction."],
  ],
  Lender: [
    ["lender.png", "Sign in", ["Lender tab", "New company: Request to become a lender", "Email, password, then the emailed code", "Or Continue with Google"], "Only the registered lender can enter."],
    ["request.png", "New company request", ["Company name", "Company .com email", "Send verification code"], "After verification you are told the company will connect soon. A form link and deposit scanner follow by email."],
    ["l1.jpg", "New lender requests", ["Requests waiting", "Send form link"], "The company receives the form by email. The admin confirms the deposit and the account is created."],
    ["l2.jpg", "Pick an application", ["Applications", "Review"], "You open the borrower's details, AI risk score and SHAP explanation."],
    ["l3.jpg", "Decide", ["Approve (enabled when the checklist is met)", "Reject with a mandatory reason"], "The smart contract records the decision. Approved loans can then be paid out in test ETH."],
    ["l4.jpg", "Safety demo", ["Repay an unapproved loan", "Overpay", "Unauthorized caller"], "Each attempt is reverted by the smart contract, showing the rules cannot be skipped."],
    ["l5.jpg", "Partnership and balance", ["Lender partnership", "Balance and deductions"], "You see the deposit, money lent, repayments, the platform's 10% share of profit and your balance."],
  ],
  Admin: [
    ["a1.jpg", "Overview", ["Overview", "Partners", "Money", "Fraud"], "Totals of members, applications, money paid out and repaid."],
    ["a2.jpg", "Partners", ["New lender requests", "Send form link (and confirm the deposit once submitted)", "Lender partner verification"], "New lenders are checked and only approved ones can lend."],
    ["a3.jpg", "Money", ["Money tab", "Balance, profit share and deductions"], "Every rupee in and out, including the admin's 10% share."],
    ["a4.jpg", "Fraud", ["Fraud tab", "Fraud alerts"], "Duplicate Aadhaar, repeated failed logins and reused documents are listed."],
    ["a5.jpg", "AI model", ["AI model tab", "Which inputs matter most", "Fairness note"], "You see accuracy and that gender and age are not used."],
  ],
  Auditor: [
    ["u1.jpg", "Verify a signature", ["Signature check", "Verify"], "Shows whether a member's signature was altered."],
    ["u2.jpg", "Check a document", ["IPFS content check", "Pick a stored document", "Check"], "The file is re-hashed and compared with its CID (simulated IPFS)."],
    ["u3.jpg", "Find a loan", ["Find a loan: type the application id", "Search"], "The full blockchain timeline of that loan opens."],
    ["u4.jpg", "Verify integrity", ["Verify Integrity", "Simulate Tamper", "Read the chain directly"], "Database records are compared with the hashes on the blockchain."],
    ["u5.jpg", "Tamper is caught", ["Simulate Tamper: the table below shows the changed values, then the result"], "A changed record shows TAMPERED, then the original values are restored."],
  ],
};

export default function About() {
  const [role, setRole] = useState("Borrower");
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <div className="card p-5 text-sm leading-relaxed">
        <h1 className="mb-2 text-xl font-bold text-slate-900">About FinChain Forge</h1>
        <p>A hackathon demo of smart lending. An AI model scores the risk, a person decides, a smart contract enforces the loan steps, and every record is hashed on a test blockchain. All data and money are synthetic.</p>
        <p className="mt-2 font-semibold">How a loan moves: Sign up → Apply → AI risk score → Lender approves → Money released (test) → Repay → Auditor verifies.</p>
        <Link className="mt-3 inline-block text-indigo-700 underline" to="/login">Go to sign in</Link>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {Object.keys(FLOWS).map((r) => <button key={r} role="tab" aria-selected={role === r} className={role === r ? "btn-primary" : "btn-secondary"} onClick={() => setRole(r)}>{r}</button>)}
      </div>
      {FLOWS[role].map(([img, title, marks, result], n) => (
        <section key={role + img} className="card space-y-3 p-4">
          <h2 className="text-base font-bold text-slate-900">Step {n + 1}: {title}</h2>
          <a href={`/guide/${img}`} target="_blank" rel="noreferrer"><img src={`/guide/${img}`} alt={`${role}: ${title}`} loading="lazy" className="w-full rounded-lg border border-slate-200" /></a>
          <ol className="list-decimal space-y-1 pl-5 text-sm">{marks.map((m) => <li key={m}>{m}</li>)}</ol>
          <p className="rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><b>What happens:</b> {result}</p>
        </section>
      ))}
    </div>
  );
}
