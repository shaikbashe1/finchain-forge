import { useEffect, useRef, useState } from "react";
import { loadFace, describeFace } from "../lib/face.js";
import { ErrorBox } from "./ui.jsx";

/**
 * Live camera capture. mode="enroll": photo + GPS + face template (sent to /kyc/capture).
 * mode="verify": face template only (used at sign-in). Falls back to uploading a photo when no webcam is available.
 */
export default function LiveCapture({ mode = "enroll", onDone, onCancel, busyLabel }) {
  const video = useRef(null), canvas = useRef(null), stream = useRef(null);
  const [state, setState] = useState("starting"); // starting | live | nocam
  const [faceReady, setFaceReady] = useState(false);
  const [faceOk, setFaceOk] = useState(false);
  const [msg, setMsg] = useState("Starting camera…");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const faceApi = useRef(null);

  useEffect(() => {
    let dead = false, timer;
    (async () => {
      try { faceApi.current = await loadFace(); if (!dead) setFaceReady(true); } catch { if (!dead) setMsg("Face recognition could not load - photo and location will still be saved."); }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640, height: 480 }, audio: false });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s; video.current.srcObject = s; await video.current.play().catch(() => {}); setState("live"); setMsg("Look straight at the camera");
        timer = setInterval(async () => {
          if (!faceApi.current || !video.current || video.current.readyState < 2) return;
          try { const d = await describeFace(faceApi.current, video.current); setFaceOk(!!d); } catch { /* ignore frame */ }
        }, 700);
      } catch { if (!dead) { setState("nocam"); setMsg("No camera available - upload a clear face photo instead."); } }
    })();
    return () => { dead = true; clearInterval(timer); stream.current?.getTracks().forEach((t) => t.stop()); };
  }, []);

  const gps = () => new Promise((res) => {
    if (mode !== "enroll" || !navigator.geolocation) return res({});
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }), () => res({}), { enableHighAccuracy: true, timeout: 12000 });
  });

  async function finish(source) { // source = <video> or <img>
    setBusy(true); setErr("");
    try {
      const w = source.videoWidth || source.naturalWidth || 640, h = source.videoHeight || source.naturalHeight || 480, k = Math.min(1, 640 / w);
      const c = canvas.current; c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
      let face = null;
      if (faceApi.current) { try { face = await describeFace(faceApi.current, c); } catch { /* fall through */ } }
      if (!face && (mode === "verify" || faceApi.current)) { setErr(mode === "verify" ? "No face found. Move closer, face the light and try again." : "No clear face found in the photo. Try again (you can still save without face data)."); if (mode === "verify") { setBusy(false); return; } }
      const loc = await gps();
      await onDone({ image: c.toDataURL("image/jpeg", 0.8), descriptor: face?.descriptor ?? null, ...loc });
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  function onFile(e) {
    const f = e.target.files?.[0]; if (!f) return;
    const img = new Image(); img.onload = () => finish(img); img.onerror = () => setErr("That file is not a readable image"); img.src = URL.createObjectURL(f);
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl bg-slate-900" style={{ aspectRatio: "4 / 3" }}>
        <video ref={video} muted playsInline className={`h-full w-full object-cover ${state === "live" ? "" : "hidden"}`} style={{ transform: "scaleX(-1)" }} />
        {state !== "live" && <div className="flex h-full items-center justify-center p-6 text-center text-sm text-slate-300">{msg}</div>}
        {state === "live" && <div className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-semibold ${faceOk ? "bg-emerald-500 text-white" : "bg-amber-400 text-slate-900"}`}>{faceReady ? (faceOk ? "● Face detected" : "○ Looking for your face…") : "Loading face model…"}</div>}
      </div>
      <canvas ref={canvas} className="hidden" />
      <p className="text-xs text-slate-500">{mode === "enroll" ? "We save one live photo (on simulated IPFS), your GPS position to check the address, and a 128-number face template. No photo is shared outside this app." : "Your face is compared in the browser to a 128-number template; the photo is not stored."}</p>
      <ErrorBox error={err} />
      <div className="flex flex-wrap gap-2">
        {state === "live" && <button className="btn-primary" disabled={busy || (faceReady && !faceOk && mode === "verify")} onClick={() => finish(video.current)}>{busy ? (busyLabel || "Checking…") : mode === "enroll" ? "📸 Capture photo & location" : "Verify my face"}</button>}
        <label className="btn-secondary cursor-pointer">Upload a photo instead<input type="file" accept="image/*" className="hidden" onChange={onFile} disabled={busy} /></label>
        {onCancel && <button className="btn-secondary" onClick={onCancel} disabled={busy}>{mode === "verify" ? "Skip" : "Cancel"}</button>}
      </div>
    </div>
  );
}
