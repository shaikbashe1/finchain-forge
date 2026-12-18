import { Link } from "react-router-dom";

// Numbers in each list match the red numbered markers on the screenshot
const GUIDES = [
  { title: "Borrower: sign in", img: "borrower", to: "/login", steps: ["Open the Sign in tab.", "Enter your masked Aadhaar and PAN, then press Verify identity & get code. Enter the emailed code.", "Or press Continue with Google (only after you have signed up).", "For a quick demo, pick a Quick demo login."] },
  { title: "New borrower: sign up", img: "register", to: "/login#register", steps: ["Open the Sign up tab.", "Continue with Google to fill your email, or type your details below.", "Give your name and Gmail. Sign-in codes are emailed there."] },
  { title: "Lender: sign in or request access", img: "lender", to: "/login#lender", steps: ["Open the Lender tab.", "New company? Press Request to become a lender.", "Existing lender: enter email and password, then the emailed code.", "Or use Continue with Google with the registered lender account."] },
  { title: "Company: request to become a lender", img: "request", to: "/request-lender", steps: ["Enter your company name and your name.", "Enter your company .com email. Gmail and other free mail are refused.", "Press Send verification code, enter the code, and we will connect soon."] },
];

export default function About() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <div className="card p-5 text-sm leading-relaxed">
        <h1 className="mb-2 text-xl font-bold text-slate-900">About FinChain Forge</h1>
        <p>A hackathon demo of smart lending. An AI model scores the risk, a person decides, a smart contract enforces the loan steps, and every record is hashed on a test blockchain. All data and money are synthetic.</p>
        <p className="mt-2 font-semibold">How a loan moves: Sign up → Apply → AI risk score → Lender approves → Money released (test) → Repay → Auditor verifies.</p>
        <Link className="mt-3 inline-block text-indigo-700 underline" to="/login">Go to sign in</Link>
      </div>
      {GUIDES.map((g) => (
        <section key={g.img} className="card space-y-3 p-5">
          <h2 className="text-base font-bold text-slate-900">{g.title}</h2>
          <img src={`/guide/${g.img}.png`} alt={`Screen guide: ${g.title}`} loading="lazy" className="w-full rounded-lg border border-slate-200" />
          <ol className="list-decimal space-y-1 pl-5 text-sm">{g.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <a className="text-sm text-indigo-700 underline" href={g.to}>Open this screen →</a>
        </section>
      ))}
    </div>
  );
}
