import { useEffect, useRef, useState } from "react";

// Draw-with-a-pencil signature pad (mouse, touch or stylus). Calls onSave(pngDataUrl).
const PENCIL = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 24 24'><path d='M3 21l3.5-.8L19 7.7 16.3 5 3.8 17.5z' fill='%23f59e0b' stroke='%23334155' stroke-width='1.2'/><path d='M3 21l.8-3.5 2.7 2.7z' fill='%23334155'/></svg>") 2 26, crosshair`;

export default function SignaturePad({ onSave, busy, label = "Save signature", initial }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current; const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#1e293b";
    if (initial) { // edit mode: load the saved signature so the user can keep drawing on it
      const img = new Image();
      img.onload = () => { ctx.drawImage(img, 0, 0, c.width, c.height); setEmpty(false); };
      img.src = initial;
    }
  }, []);

  const pos = (e) => {
    const c = ref.current; const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  function down(e) {
    e.preventDefault(); ref.current.setPointerCapture?.(e.pointerId);
    drawing.current = true; const { x, y } = pos(e); const ctx = ref.current.getContext("2d");
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 0.1, y + 0.1); ctx.stroke(); setEmpty(false);
  }
  function move(e) {
    if (!drawing.current) return; e.preventDefault();
    const { x, y } = pos(e); const ctx = ref.current.getContext("2d"); ctx.lineTo(x, y); ctx.stroke();
  }
  const up = () => { drawing.current = false; };
  function clear() {
    const c = ref.current; const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); setEmpty(true);
  }

  return (
    <div>
      <canvas ref={ref} width={560} height={200} aria-label="Signature drawing area"
        className="w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
        style={{ cursor: PENCIL }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      <p className="mt-1 text-xs text-slate-400">Draw your signature above with the pencil (mouse, finger or stylus).</p>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn-secondary" onClick={clear}>Clear</button>
        <button type="button" className="btn-primary" disabled={empty || busy} onClick={() => onSave(ref.current.toDataURL("image/png"))}>{busy ? "Saving…" : label}</button>
      </div>
    </div>
  );
}
