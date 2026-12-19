import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { goTo } from "../lib/navigate.js";

// "open fraud", "take me to sign up", "లోన్లు చూపించు" move to the page; questions go to the assistant
const MOVE = /^(please )?(go to|goto|open|show( me)?|take me to|navigate( me)? to|convert to|switch to|scroll|close|log ?out)\b|(ఓపెన్ చేయి|చూపించు|తీసుకెళ్ళు|తీసుకెళ్లు|వెళ్ళు|వెళ్లు)[.!]?$/i;

export default function ChatBot() {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState([{ role: "bot", text: "Hi! Ask me how to use FinChain Forge, or say where to go: \"open sign up\", \"show fraud\" (English or తెలుగు). Please do not type Aadhaar, PAN or passwords here." }]);
  const end = useRef(null);
  const { user, logout } = useAuth();
  const nav = useNavigate();
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs, open]);
  const send = async (e) => {
    e.preventDefault();
    const text = q.trim(); if (!text || busy) return;
    const history = [...msgs, { role: "user", text }];
    setMsgs(history); setQ(""); setBusy(true);
    if (MOVE.test(text)) {
      const opened = await goTo(text, { user, logout, nav }).catch(() => null);
      if (opened) { setMsgs([...history, { role: "bot", text: `➡ ${opened}` }]); setBusy(false); return; }
    }
    try { const r = await api.post("/chat", { messages: history.slice(-8) }); setMsgs([...history, { role: "bot", text: r.reply }]); }
    catch (x) { setMsgs([...history, { role: "bot", text: x.message }]); }
    finally { setBusy(false); }
  };
  return (
    <div className="fixed bottom-4 left-4 z-40">
      {open && (
        <div className="mb-2 flex h-96 w-80 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="rounded-t-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white">FinChain Help</div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
            {msgs.map((m, i) => <p key={i} className={`whitespace-pre-wrap rounded-lg px-3 py-2 ${m.role === "user" ? "ml-8 bg-indigo-50" : "mr-8 bg-slate-100"}`}>{m.text}</p>)}
            {busy && <p className="text-xs text-slate-500">Thinking…</p>}
            <div ref={end} />
          </div>
          <form onSubmit={send} className="flex gap-2 border-t border-slate-200 p-2">
            <input className="input flex-1" aria-label="Your question" placeholder="Type your doubt…" maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn-primary" disabled={busy}>Send</button>
          </form>
        </div>
      )}
      <button className="rounded-full bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-lg" onClick={() => setOpen(!open)}>{open ? "Close help" : "💬 Help"}</button>
    </div>
  );
}
