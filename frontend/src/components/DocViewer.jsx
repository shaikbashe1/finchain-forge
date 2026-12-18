import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api, downloadCid } from "../api.js";
import { CopyButton } from "./ui.jsx";
import { ErrorBox, Modal, Spinner } from "./ui.jsx";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

function PdfPages({ data }) {
  const host = useRef(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          const viewport = page.getViewport({ scale: 1.4 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width; canvas.height = viewport.height;
          canvas.className = "mx-auto mb-3 w-full max-w-[720px] rounded border border-slate-200 bg-white shadow-sm";
          await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
          if (cancelled) return;
          host.current?.appendChild(canvas);
        }
      } catch (e) { if (!cancelled) setErr("Could not render this PDF: " + e.message); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [data]);

  return (<>{loading && <Spinner label="Rendering PDF…" />}<ErrorBox error={err} /><div ref={host} /></>);
}

/** Listens for `open-doc` events so any "View" button can show a document in-app (no browser PDF plugin needed). */
export default function DocViewerHost() {
  const [doc, setDoc] = useState(null);
  const [state, setState] = useState({ loading: false, error: "", kind: "", data: null, url: "" });

  useEffect(() => {
    const h = (e) => setDoc(e.detail);
    window.addEventListener("open-doc", h);
    return () => window.removeEventListener("open-doc", h);
  }, []);

  useEffect(() => {
    if (!doc) return;
    let url = "";
    setState({ loading: true, error: "", kind: "", data: null, url: "" });
    api.get(`/ipfs/retrieve/${doc.cid}`).then(async (blob) => {
      const buf = await blob.arrayBuffer();
      const isPdf = new TextDecoder().decode(buf.slice(0, 4)) === "%PDF";
      if (isPdf) setState({ loading: false, error: "", kind: "pdf", data: buf, url: "" });
      else if (blob.type.startsWith("image/")) { url = URL.createObjectURL(blob); setState({ loading: false, error: "", kind: "image", data: null, url }); }
      else setState({ loading: false, error: "", kind: "other", data: null, url: "" });
    }).catch((e) => setState({ loading: false, error: e.message, kind: "", data: null, url: "" }));
    return () => url && URL.revokeObjectURL(url);
  }, [doc]);

  if (!doc) return null;
  return (
    <Modal title={doc.filename || "Document"} wide onClose={() => setDoc(null)}>
      <div className="mb-3 flex items-center justify-between gap-2 text-xs text-slate-500">
        <span className="flex min-w-0 items-center"><span className="truncate font-mono">CID {doc.cid}</span><CopyButton value={doc.cid} /></span>
        <button className="btn-secondary" onClick={() => downloadCid(doc.cid, doc.filename)}>⬇ Download</button>
      </div>
      <div className="max-h-[70vh] overflow-auto rounded-lg bg-slate-100 p-3">
        {state.loading && <Spinner label="Fetching from IPFS…" />}
        <ErrorBox error={state.error} />
        {state.kind === "pdf" && <PdfPages data={state.data} />}
        {state.kind === "image" && <img src={state.url} alt={doc.filename} className="mx-auto max-w-full" />}
        {state.kind === "other" && <p className="py-8 text-center text-sm text-slate-500">No inline preview for this file type — use Download.</p>}
      </div>
    </Modal>
  );
}
