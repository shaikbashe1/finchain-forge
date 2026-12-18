import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import jsQR from "jsqr";
import { api, inr } from "../api.js";
import { ErrorBox } from "./ui.jsx";

/** Lender/borrower: create a payment QR for a loan */
export function ShowQr({ appId, defaultAmount }) {
  const [amount, setAmount] = useState(defaultAmount || "");
  const [qr, setQr] = useState(null);
  const [err, setErr] = useState("");
  const [paid, setPaid] = useState(false);
  const make = async () => {
    setErr(""); setPaid(false);
    try { const r = await api.post("/pay/create", { application_id: appId, amount: Number(amount) }); setQr({ ...r, img: await QRCode.toDataURL(r.payload, { width: 240, margin: 1 }) }); } catch (e) { setErr(e.message); }
  };
  useEffect(() => { if (!qr) return; const t = setInterval(async () => { try { const r = await api.get(`/pay/${qr.token}`); if (r.status === "PAID") { setPaid(true); clearInterval(t); } } catch { /* borrower-only view */ } }, 3000); return () => clearInterval(t); }, [qr]);
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <h4 className="mb-2 text-sm font-bold">Collect payment with a QR code</h4>
      <div className="flex flex-wrap items-end gap-2">
        <div><label className="label" htmlFor={`qr-amt-${appId}`}>Amount (₹)</label><input id={`qr-amt-${appId}`} type="number" className="input w-40" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <button className="btn-primary" onClick={make} disabled={!Number(amount)}>Generate QR</button>
      </div>
      <ErrorBox error={err} />
      {qr && (
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <img src={qr.img} alt={`Payment QR for ${inr(qr.amount)}`} width="200" height="200" className="rounded-lg border border-slate-200" />
          <div className="text-sm">
            <div className="text-xl font-extrabold">{inr(qr.amount)}</div>
            <div className="text-slate-500">Loan {qr.application_id}</div>
            {paid ? <div className="mt-2 font-bold text-emerald-700">✓ Paid - amount credited</div> : <div className="mt-2 text-xs text-slate-500">Borrower: open “Scan &amp; pay” and scan this code.<br />Valid 15 minutes, one use.<br /><code className="break-all text-[10px]">{qr.payload}</code></div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Borrower: scan (camera / image / pasted code) and pay */
export function ScanPay({ onPaid }) {
  const video = useRef(null), canvas = useRef(null), stream = useRef(null), raf = useRef(0);
  const [cam, setCam] = useState(false);
  const [code, setCode] = useState("");
  const [req, setReq] = useState(null);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const stop = () => { cancelAnimationFrame(raf.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setCam(false); };
  useEffect(() => stop, []);

  async function lookup(text) {
    setErr(""); setReq(null);
    const token = String(text).trim().replace(/^finchain:\/\/pay\//, "");
    if (!/^[a-f0-9]{32}$/.test(token)) return setErr("That is not a FinChain payment code");
    try { setReq(await api.get(`/pay/${token}`)); } catch (e) { setErr(e.message); }
  }
  async function startCam() {
    setErr("");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      stream.current = s; setCam(true);
      requestAnimationFrame(async () => {
        video.current.srcObject = s; await video.current.play();
        const tick = () => {
          const v = video.current; if (!v || !stream.current) return;
          if (v.readyState === v.HAVE_ENOUGH_DATA) {
            const c = canvas.current; c.width = v.videoWidth; c.height = v.videoHeight;
            const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(v, 0, 0);
            const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
            if (q?.data) { stop(); setCode(q.data); lookup(q.data); return; }
          }
          raf.current = requestAnimationFrame(tick);
        };
        tick();
      });
    } catch { setErr("Camera is not available. Upload a screenshot of the QR or paste the code instead."); }
  }
  function onFile(e) {
    const f = e.target.files?.[0]; if (!f) return;
    const img = new Image();
    img.onload = () => { const c = canvas.current; c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0); const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (q?.data) { setCode(q.data); lookup(q.data); } else setErr("No QR code found in that image"); };
    img.src = URL.createObjectURL(f);
  }
  async function pay() {
    setBusy(true); setErr("");
    try { const r = await api.post(`/pay/${req.token}/confirm`, {}); setRes(r); onPaid?.(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  if (res) return (
    <div className="space-y-3">
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
        <div className="text-lg font-bold">✓ Payment of {inr(res.repayment.amount)} successful</div>
        <p className="text-sm">Recorded on the smart contract. Remaining balance {inr(res.repayment.remaining)}.</p>
        <p className="mt-1 break-all font-mono text-xs">Tx {res.tx.txHash}</p>
      </div>
      <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">📱 “Credited” SMS to the lender: <b>{res.sms.lender ? res.sms.lender.status : "no lender mobile on file"}</b> · SMS used {res.sms.quota.used}/{res.sms.quota.limit} ({res.sms.quota.mode}). See the SMS inbox.</div>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className={`${cam ? "" : "hidden"} overflow-hidden rounded-xl bg-black`}><video ref={video} muted playsInline className="w-full" /></div>
      <canvas ref={canvas} className="hidden" />
      <div className="flex flex-wrap gap-2">
        {!cam ? <button className="btn-primary" onClick={startCam}>📷 Scan QR with camera</button> : <button className="btn-secondary" onClick={stop}>Stop camera</button>}
        <label className="btn-secondary cursor-pointer">Upload QR image<input type="file" accept="image/*" className="hidden" onChange={onFile} /></label>
      </div>
      <div className="flex gap-2"><input aria-label="Payment code" className="input font-mono text-xs" placeholder="…or paste finchain://pay/… code" value={code} onChange={(e) => setCode(e.target.value)} /><button className="btn-secondary" onClick={() => lookup(code)} disabled={!code}>Check</button></div>
      <ErrorBox error={err} />
      {req && (
        <div className="rounded-xl border border-slate-200 p-4">
          <div className="text-sm text-slate-500">Pay towards loan {req.application_id} · {req.loan_purpose}</div>
          <div className="text-3xl font-extrabold text-slate-900">{inr(req.amount)}</div>
          {req.status === "PENDING" ? <button className="btn-success mt-3" disabled={busy} onClick={pay}>{busy ? "Paying on-chain…" : `Pay ${inr(req.amount)}`}</button> : <div className="mt-2 text-sm font-semibold text-red-700">This code is {req.status.toLowerCase()}.</div>}
        </div>
      )}
    </div>
  );
}
