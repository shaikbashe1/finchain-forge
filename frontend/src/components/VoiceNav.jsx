// "Mitra": a hands-free voice assistant using the browser's own speech recognition and speech output (free, no key; Chrome and Edge).
// It moves around the site and answers questions. It never approves or pays.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { api } from "../api.js";
import { goTo, knows } from "../lib/navigate.js";
import { recordWav } from "../lib/recordWav.js";

const WAKE = /(?:\b(?:hey|hi|hello|ok|okay)\s+)?(?:\b(?:mitra|mithra|meetra|fin ?chain)\b|మిత్రమా|మిత్ర|ఫిన్‌?చైన్)[\s,.!]*/i;
// a sentence that starts like a command is followed even without the wake word
const COMMAND = /^(please )?(go|open|show|take|navigate|convert|switch|move|scroll|close|log ?out|apply)\b|(ఓపెన్ చేయి|చూపించు|తీసుకెళ్ళు|తీసుకెళ్లు|వెళ్ళు|వెళ్లు|కన్వర్ట్ అవ్వు)[.!]?$/i;
const AWAKE_MS = 8000;
const PROBLEMS = {
  "not-allowed": "Microphone is blocked. Click the lock icon near the address, allow Microphone, then press Start again.",
  "service-not-allowed": "This browser does not allow speech recognition. Please use Google Chrome.",
  "audio-capture": "No microphone found. Connect or enable a microphone.",
  network: "The browser's speech service is not reachable. Use Google Chrome with internet, or type below.",
  "language-not-supported": "This browser cannot listen in this language. Choose English.",
};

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
    let finished = false;
    const resume = () => { if (finished) return; finished = true; speaking.current = false; if (wanted.current) start(); };
    u.onend = u.onerror = resume;
    setTimeout(resume, 2000 + u.text.length * 90); // some browsers never report the end of speech
    window.speechSynthesis.speak(u);
  }

  async function handle(heard, typedByHand = false) {
    let text = heard.trim().replace(/[.!]+$/, "").replace(/sign-(up|in)/gi, "sign $1");
    setMsg(`Heard: “${text}”`);
    const woke = WAKE.test(text);
    if (woke) text = text.replace(WAKE, "").trim();
    const awake = woke || typedByHand || Date.now() < awakeUntil.current;
    if (woke && !text) { awakeUntil.current = Date.now() + AWAKE_MS; return say(lang === "te-IN" ? "చెప్పండి" : "Yes, tell me"); }
    // without the wake word, only commands and short page names are followed
    if (!awake && !COMMAND.test(text) && !(text.split(/\s+/).length <= 4 && knows(text))) return setMsg(`Heard: “${text}”. Say “open …” or “Mitra, …”.`);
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
    r.onspeechstart = () => setMsg("I can hear you…");
    r.onerror = (e) => { if (PROBLEMS[e.error]) { wanted.current = false; setOn(false); setOpen(true); setMsg(PROBLEMS[e.error]); } };
    r.onend = () => { if (wanted.current && !speaking.current && rec.current === r) setTimeout(() => wanted.current && rec.current === r && start(), 300); };
    rec.current = r;
    try { r.start(); } catch { /* already running */ }
  }
  const [recording, setRecording] = useState(false);
  async function pressAndSpeak() { // works without the browser's speech service
    if (wanted.current) toggle();
    setRecording(true); setMsg("Speak now (4 seconds)…");
    try {
      const audio = await recordWav(4);
      setMsg("Understanding…");
      const { text } = await api.post("/chat/listen", { audio });
      if (text) await handle(text, true); else setMsg("I did not hear any words. Try again, closer to the microphone.");
    } catch (e) { setMsg(e.name === "NotAllowedError" ? PROBLEMS["not-allowed"] : e.name === "NotFoundError" ? PROBLEMS["audio-capture"] : e.message); }
    finally { setRecording(false); }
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
          <button type="button" className="btn-primary w-full" disabled={recording} onClick={pressAndSpeak}>{recording ? "● Listening…" : "⏺ Press and speak"}</button>
          {Speech ? <button type="button" className={on ? "btn-warn w-full" : "btn-secondary w-full"} onClick={toggle}>{on ? "■ Stop listening" : "🎙 Start hands-free (Chrome)"}</button> : <p className="text-xs text-amber-700">Voice needs Chrome or Edge. Type the command instead.</p>}
          <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { handle(typed, true); setTyped(""); } }}><input aria-label="Type a command" className="input" placeholder="Or type: open sign up…" value={typed} onChange={(e) => setTyped(e.target.value)} /></form>
          {msg && <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-slate-600" role="status">{msg}</p>}
          <p className="text-[11px] text-slate-400">Say: “Mitra, open sign up”, “Mitra, show fraud”, “Mitra, how do I apply?”</p>
        </div>
      )}
      <button type="button" aria-label="Voice assistant" className={`flex h-12 w-12 items-center justify-center rounded-full text-xl text-white shadow-lg ${on ? "animate-pulse bg-red-600" : "bg-brand-600"}`} onClick={() => setOpen(!open)}>🎙</button>
    </div>
  );
}
