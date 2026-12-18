import { useEffect, useState } from "react";
import { api, fmtTime } from "../api.js";
import { Badge, Empty, ErrorBox } from "./ui.jsx";

const TONE = { SIMULATED: "yellow", SENT: "green", FAILED: "red", LIMIT_REACHED: "red" };
/** Shows every SMS the app sent (simulated unless Twilio keys are configured). */
export default function SmsInbox({ reloadKey }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get("/sms").then(setD).catch((e) => setErr(e.message)); }, [reloadKey]);
  return (
    <div>
      <ErrorBox error={err} />
      {d && <p className="mb-3 text-xs text-slate-500">Credit alerts used: <b>{d.quota.used}/{d.quota.limit}</b> free messages · mode: <b>{d.quota.mode}</b>{d.quota.mode === "simulated" && " (messages are shown here instead of being sent to a phone)"}</p>}
      {!d ? null : d.messages.length === 0 ? <Empty>No messages yet.</Empty> : (
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {d.messages.map((m) => (
            <li key={m.id} className="rounded-lg border border-slate-200 p-3 text-sm">
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span className="font-mono">To {m.to_phone}</span><Badge tone={TONE[m.status] || "gray"}>{m.status.replace("_", " ")}</Badge><span>{m.kind}</span><span>{fmtTime(m.created_at)}</span></div>
              <div>{m.body}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
