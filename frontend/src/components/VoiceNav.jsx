// Voice navigation with the browser's own speech recognition (free, no key; Chrome and Edge).
// It only moves around (tabs, sections, scroll, close, log out). It never approves or pays.
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { goTo } from "../lib/navigate.js";

export default function VoiceNav() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false), [on, setOn] = useState(false), [lang, setLang] = useState("en-IN"), [typed, setTyped] = useState(""), [msg, setMsg] = useState("");
  const rec = useRef(null);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

  async function run(said) {
    const what = await goTo(said, { user, logout, nav });
    setMsg(`“${said}” → ${what || "I did not understand that command"}`);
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
