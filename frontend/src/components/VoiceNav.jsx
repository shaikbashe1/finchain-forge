// "Mitra": a hands-free voice assistant using the browser's own speech recognition and speech output (free, no key; Chrome and Edge).
// It moves around the site and answers questions. It never approves or pays.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { api } from "../api.js";
import { goTo } from "../lib/navigate.js";

const WAKE = /(?:\b(?:hey|hi|hello|ok|okay)\s+)?(?:\b(?:mitra|mithra|meetra|fin ?chain)\b|మిత్రమా|మిత్ర|ఫిన్‌?చైన్)[\s,.!]*/i;
// a sentence that starts like a command is followed even without the wake word
const COMMAND = /^(please )?(go|open|show|take|navigate|convert|switch|move|scroll|close|log ?out|apply)\b|(ఓపెన్ చేయి|చూపించు|తీసుకెళ్ళు|తీసుకెళ్లు|వెళ్ళు|వెళ్లు|కన్వర్ట్ అవ్వు)[.!]?$/i;
const AWAKE_MS = 8000;

export default function VoiceNav() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false), [on, setOn] = useState(false), [lang, setLang] = useState("en-IN"), [typed, setTyped] = useState(""), [msg, setMsg] = useState("");
  const rec = useRef(null), wanted = useRef(false), speaking = useRef(false), awakeUntil = useRef(0), handler = useRef(null);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

  function say(text) {
    setMsg(text);
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[*_#`➡]/g, "").slice(0, 300));
    u.lang = /[ఀ-౿]/.test(text) ? "te-IN" : "en-IN";
    speaking.current = true; rec.current?.abort(); // do not listen to our own voice
    u.onend = u.onerror = () => { speaking.current = false; if (wanted.current) start(); };
    window.speechSynthesis.speak(u);
  }

  async function handle(heard, typedByHand = false) {
    let text = heard.trim();
    const woke = WAKE.test(text);
    if (woke) text = text.replace(WAKE, "").trim();
    const awake = woke || typedByHand || Date.now() < awakeUntil.current;
    if (woke && !text) { awakeUntil.current = Date.now() + AWAKE_MS; return say(lang === "te-IN" ? "చెప్పండి" : "Yes, tell me"); }
    if (!awake && !COMMAND.test(text)) return; // background talk
    awakeUntil.current = 0;
    const asksQuestion = /\?$|^(how|what|why|when|who|can|is|does)\b|ఎలా|ఏమిటి|ఎందుకు/i.test(text);
    const what = asksQuestion ? null : await goTo(text, { user, logout, nav }).catch(() => null);
    if (what) return say(what);
    setMsg("Thinking…");
    try { say((await api.post("/chat", { messages: [{ role: "user", text }] })).reply); }
    catch (e) { say(e.message); }
  }
  handler.current = handle; // always the newest login state and page

  function start() {
    if (!Speech || speaking.current) return;
    rec.current?.abort();
    const r = new Speech();
    r.lang = lang; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => { const x = e.results[e.results.length - 1]; if (x.isFinal) handler.current(x[0].transcript); };
    r.onerror = (e) => { if (["not-allowed", "service-not-allowed", "audio-capture"].includes(e.error)) { wanted.current = false; setOn(false); setMsg("Allow the microphone in the browser, then try again."); } };
    r.onend = () => { if (wanted.current && !speaking.current && rec.current === r) setTimeout(() => wanted.current && rec.current === r && start(), 300); };
    rec.current = r;
    try { r.start(); } catch { /* already running */ }
  }
  function toggle() {
    if (wanted.current) { wanted.current = false; setOn(false); rec.current?.abort(); window.speechSynthesis?.cancel(); speaking.current = false; return setMsg("Stopped listening."); }
    wanted.current = true; setOn(true); setMsg("Listening. Say “Mitra”, then what you want."); start();
  }
  useEffect(() => { if (wanted.current) start(); }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { wanted.current = false; rec.current?.abort(); }, []);

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {open && (
        <div className="card w-72 space-y-2 p-3 text-sm shadow-lg">
          <div className="flex items-center justify-between"><b>Mitra, voice assistant</b>
            <select aria-label="Voice language" className="rounded border border-slate-300 text-xs" value={lang} onChange={(e) => setLang(e.target.value)}><option value="en-IN">English</option><option value="te-IN">తెలుగు</option></select></div>
          {Speech ? <button type="button" className={on ? "btn-warn w-full" : "btn-primary w-full"} onClick={toggle}>{on ? "■ Stop listening" : "🎙 Start hands-free"}</button> : <p className="text-xs text-amber-700">Voice needs Chrome or Edge. Type the command instead.</p>}
          <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { handle(typed, true); setTyped(""); } }}><input aria-label="Type a command" className="input" placeholder="Or type: open sign up…" value={typed} onChange={(e) => setTyped(e.target.value)} /></form>
          {msg && <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-slate-600" role="status">{msg}</p>}
          <p className="text-[11px] text-slate-400">Say: “Mitra, open sign up”, “Mitra, show fraud”, “Mitra, how do I apply?”</p>
        </div>
      )}
      <button type="button" aria-label="Voice assistant" className={`flex h-12 w-12 items-center justify-center rounded-full text-xl text-white shadow-lg ${on ? "animate-pulse bg-red-600" : "bg-brand-600"}`} onClick={() => setOpen(!open)}>🎙</button>
    </div>
  );
}
