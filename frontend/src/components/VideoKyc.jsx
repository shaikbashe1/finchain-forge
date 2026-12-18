import { useCallback, useEffect, useState } from "react";
import { api, fmtTime } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Badge, ErrorBox } from "./ui.jsx";

// Video KYC over Jitsi Meet (free, no account/keys). The lender cannot approve a new application until the call is marked complete.
export default function VideoKyc({ appId, role, status }) {
  const { session } = useAuth();
  const [call, setCall] = useState(undefined);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [inCall, setInCall] = useState(false);
  const [when, setWhen] = useState("");
  const [now, setNow] = useState(Date.now());
  const [sentInfo, setSentInfo] = useState(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const load = useCallback(() => api.get(`/video/${appId}`).then((r) => setCall(r.call ?? null)).catch((e) => setErr(e.message)), [appId]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  const act = async (path, body) => { setBusy(true); setErr(""); try { const r = await api.post(`/video/${appId}/${path}`, body || {}); setCall(r.call ?? null); return r.call; } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  if (call === undefined) return null;
  if (status && status !== "PENDING" && !call) return null;

  const staff = role === "lender" || role === "admin";
  const slot = call?.status === "SCHEDULED" ? new Date(call.scheduled_at) : null;
  const slotText = slot ? slot.toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" }) : "";
  const msLeft = slot ? slot.getTime() - now : 0;
  const canJoinNow = slot ? msLeft <= 10 * 60 * 1000 : true;
  const countdown = (ms) => { const t = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${d ? d + "d " : ""}${h ? h + "h " : ""}${m}m ${x}s`; };
  async function schedule() {
    setBusy(true); setErr(""); setSentInfo(null);
    try { const r = await api.post(`/video/${appId}/schedule`, { at: new Date(when).toISOString() }); setCall(r.call ?? null); setSentInfo(r); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const minLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const scheduleForm = (
    <div className="space-y-2 rounded-lg bg-white p-3 ring-1 ring-indigo-200">
      <div className="text-sm font-semibold">Schedule the call</div>
      <label className="label" htmlFor={`vk-when-${appId}`}>Date and time</label>
      <input id={`vk-when-${appId}`} type="datetime-local" className="input" min={minLocal} value={when} onChange={(e) => setWhen(e.target.value)} />
      <button className="btn-primary" disabled={busy || !when} onClick={schedule}>{slot ? "Reschedule & email borrower" : "Schedule & email borrower"}</button>
      {sentInfo && <p className="text-xs text-emerald-800">✓ Scheduled for {sentInfo.when}. Borrower email: <b>{sentInfo.borrower_email}</b> · your copy: <b>{sentInfo.officer_email}</b></p>}
    </div>
  );
  const frame = (c) => (
    <div className="space-y-2">
      <iframe title="Video KYC call" allow="camera; microphone; fullscreen; display-capture; autoplay" className="h-[420px] w-full rounded-xl border border-slate-200 bg-black"
        src={`https://meet.jit.si/${c.room}#config.prejoinPageEnabled=false&config.startWithVideoMuted=false&userInfo.displayName=${encodeURIComponent(session?.user?.name || role)}`} />
      <a className="text-xs text-brand-700 underline" href={c.url} target="_blank" rel="noreferrer">Camera blocked? Open the call in a new tab</a>
    </div>
  );

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4" aria-label="Video KYC">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-bold text-slate-900">🎥 Video KYC call</h4>
        {call ? <Badge tone={call.status === "COMPLETED" ? "green" : "yellow"}>{call.status === "COMPLETED" ? "Completed" : call.status === "SCHEDULED" ? "Scheduled" : call.borrower_joined_at ? "Borrower joined" : "Waiting for borrower"}</Badge> : <Badge tone="gray">Not started</Badge>}
      </div>
      <ErrorBox error={err} />
      {call?.status === "COMPLETED" && <p className="text-sm text-emerald-800">✓ Completed by {call.completed_by} on {fmtTime(call.completed_at)}. Officer's note: “{call.note}”</p>}

      {staff && status === "PENDING" && !call && <><p className="mb-2 text-sm text-slate-600">Meet the applicant on video, match their face to their ID, then mark the call complete. A new application cannot be approved before this.</p><div className="space-y-3">{scheduleForm}<div className="text-xs text-slate-500">or meet right now:</div><button className="btn-secondary" disabled={busy} onClick={() => act("start")}>Start video call now</button></div></>}
      {staff && slot && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">📅 Scheduled for <b>{slotText}</b>{msLeft > 0 ? <> · starts in <b>{countdown(msLeft)}</b></> : " · the slot has begun"}. The borrower was emailed and joins from this panel.</p>
          <button className="btn-primary" disabled={busy} onClick={() => act("start")}>{msLeft > 10 * 60 * 1000 ? "Start the call early" : "Start the call now"}</button>
          {scheduleForm}
        </div>
      )}
      {staff && call && call.status === "STARTED" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Room is ready. {call.borrower_joined_at ? "The borrower has joined." : "Ask the borrower to open this application and press “Join video call”."}</p>
          {!inCall ? <button className="btn-secondary" onClick={() => setInCall(true)}>Join the call here</button> : frame(call)}
          <div><label className="label" htmlFor={`vk-note-${appId}`}>What did you verify? (required)</label>
            <input id={`vk-note-${appId}`} className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Face matches Aadhaar photo; confirmed purpose and income" /></div>
          <button className="btn-success" disabled={busy || !call.borrower_joined_at || !note.trim()} onClick={() => act("complete", { note })}>Mark video KYC complete</button>
          {!call.borrower_joined_at && <p className="text-xs text-slate-500">Complete is enabled once the borrower has joined.</p>}
        </div>
      )}
      {role === "borrower" && !call && <p className="text-sm text-slate-600">The loan officer will schedule a short video call to verify you before approving. You will get the date and time by email and see the Join button here.</p>}
      {role === "borrower" && slot && (
        <div className="space-y-2">
          <p className="text-sm text-slate-700">📅 Your video KYC is scheduled for <b>{slotText}</b>.</p>
          {!inCall ? (<>
            <button className="btn-primary" disabled={busy || !canJoinNow} onClick={async () => { if (await act("join")) setInCall(true); }}>Join video call</button>
            {!canJoinNow && <p className="text-xs text-slate-500">Opens in {countdown(msLeft - 10 * 60 * 1000)} (10 minutes before the slot). Keep this page open or sign in again at that time.</p>}
          </>) : frame(call)}
        </div>
      )}
      {role === "borrower" && call && call.status === "STARTED" && (
        <div className="space-y-2">
          {!inCall ? <button className="btn-primary" disabled={busy} onClick={async () => { if (await act("join")) setInCall(true); }}>Join video call</button> : frame(call)}
        </div>
      )}
    </div>
  );
}
