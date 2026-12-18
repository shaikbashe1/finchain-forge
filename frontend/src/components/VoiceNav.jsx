// Voice navigation with the browser's own speech recognition (free, no key; Chrome and Edge).
// It only moves around (tabs, sections, scroll, close, log out). It never approves or pays.
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";

// spoken words (English / Telugu) -> text to look for in a tab or section heading; first match wins
const PAGES = [
  [["sign up", "signup", "register", "సైన్ అప్", "రిజిస్టర్"], ["sign up"]],
  [["sign in", "login page", "సైన్ ఇన్", "లాగిన్"], ["sign in"]],
  [["fraud", "ఫ్రాడ్", "మోసం"], ["fraud"]],
  [["partner", "partnership", "పార్ట్నర్", "డిపాజిట్", "deposit"], ["partners", "lender partner"]],
  [["borrower", "బోరోయర్", "బారోవర్"], ["borrowers", "borrower balances", "lender deposit"]],
  [["balance", "money", "బ్యాలెన్స్", "డబ్బు", "మనీ"], ["money", "balance"]],
  [["past loan", "పాత లోన్"], ["past loans"]],
  [["active loan"], ["active loans"]],
  [["loan", "application", "లోన్", "అప్లికేషన్"], ["loans", "applications", "loan applications"]],
  [["member", "user", "మెంబర్", "యూజర్"], ["members"]],
  [["document", "డాక్యుమెంట్"], ["documents"]],
  [["transaction", "ట్రాన్సాక్షన్"], ["transaction", "on-chain events"]],
  [["blockchain", "chain", "బ్లాక్", "event"], ["on-chain", "timeline"]],
  [["activity", "యాక్టివిటీ"], ["activity"]],
  [["message", "sms", "inbox", "మెసేజ్"], ["sms"]],
  [["model", "మోడల్"], ["ai model"]],
  [["cibil", "credit report", "సిబిల్"], ["cibil"]],
  [["kyc", "video", "photo", "వీడియో"], ["kyc"]],
  [["qr", "scan", "క్యూఆర్"], ["payment qr", "pay &"]],
  [["overview", "home", "హోమ్"], ["overview"]],
  [["lender", "లెండర్"], ["lender"]],
  [["admin", "అడ్మిన్"], ["admin"]],
  [["auditor", "audit", "ఆడిటర్"], ["auditor", "audit"]],
];
const has = (t, words) => words.some((w) => t.includes(w));

export default function VoiceNav() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false), [on, setOn] = useState(false), [lang, setLang] = useState("en-IN"), [typed, setTyped] = useState(""), [msg, setMsg] = useState("");
  const rec = useRef(null);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

  function run(said) {
    const t = said.toLowerCase().trim();
    const done = (what) => setMsg(`“${said}” → ${what}`);
    if (has(t, ["log out", "logout", "లాగౌట్", "లాగ్ అవుట్"])) { if (!user) return done("you are not logged in"); logout(); nav("/login"); return done("logged out"); }
    if (has(t, ["close", "మూసే", "క్లోజ్"])) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return done("closed"); }
    if (has(t, ["scroll down", "down", "కిందకి", "కిందకు"])) { window.scrollBy({ top: 500, behavior: "smooth" }); return done("scrolled down"); }
    if (has(t, ["scroll up", "up page", "పైకి"])) { window.scrollBy({ top: -500, behavior: "smooth" }); return done("scrolled up"); }
    if (has(t, ["top", "మొదటికి"])) { window.scrollTo({ top: 0, behavior: "smooth" }); return done("top of page"); }
    if (user && has(t, ["apply", "అప్లై"])) { const b = [...document.querySelectorAll("button")].find((x) => x.innerText.includes("Apply for Loan")); if (b) { b.click(); return done("loan application form"); } }
    for (const [words, targets] of PAGES) {
      if (!has(t, words)) continue;
      for (const target of targets) {
        const tab = [...document.querySelectorAll("main [role=tab]")].find((x) => x.innerText.toLowerCase().replace(/\s+/g, " ").includes(target));
        if (tab) { tab.click(); tab.scrollIntoView({ behavior: "smooth", block: "center" }); return done(tab.innerText.replace(/\s+/g, " ")); }
        const h = [...document.querySelectorAll("main h2")].find((x) => x.innerText.toLowerCase().includes(target));
        if (h) { h.closest("section").scrollIntoView({ behavior: "smooth", block: "start" }); return done(h.innerText); }
      }
    }
    done("I could not find that on this page");
  }

  function listen() {
    if (on) return rec.current?.stop();
    const r = new Speech();
    r.lang = lang; r.interimResults = false;
    r.onresult = (e) => run(e.results[0][0].transcript);
    r.onerror = (e) => setMsg(e.error === "not-allowed" ? "Allow the microphone in the browser, then try again." : e.error === "no-speech" ? "I did not hear anything." : `Voice error: ${e.error}. You can type the command.`);
    r.onend = () => setOn(false);
    rec.current = r; setMsg("Listening…"); setOn(true); r.start();
  }

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {open && (
        <div className="card w-72 space-y-2 p-3 text-sm shadow-lg">
          <div className="flex items-center justify-between"><b>Voice navigation</b>
            <select aria-label="Voice language" className="rounded border border-slate-300 text-xs" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en-IN">English</option><option value="te-IN">తెలుగు</option></select></div>
          {Speech ? <button type="button" className={on ? "btn-warn w-full" : "btn-primary w-full"} onClick={listen}>{on ? "■ Stop" : "🎙 Speak"}</button> : <p className="text-xs text-amber-700">Voice needs Chrome or Edge. Type the command instead.</p>}
          <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { run(typed); setTyped(""); } }}><input aria-label="Type a command" className="input" placeholder="Or type: fraud, money, loans…" value={typed} onChange={(e) => setTyped(e.target.value)} /></form>
          {msg && <p className="text-xs text-slate-600" role="status">{msg}</p>}
          <p className="text-[11px] text-slate-400">Say: “open fraud”, “show balance”, “loans”, “scroll down”, “close”, “log out”.</p>
        </div>
      )}
      <button type="button" aria-label="Voice navigation" className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-xl text-white shadow-lg" onClick={() => setOpen(!open)}>🎙</button>
    </div>
  );
}
