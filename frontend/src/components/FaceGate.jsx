import { useEffect, useState } from "react";
import { api, setFaceCheck } from "../api.js";
import LiveCapture from "./LiveCapture.jsx";
import { Modal } from "./ui.jsx";

/** Opens the camera when the server asks for a face check before a payment */
export default function FaceGate() {
  const [pending, setPending] = useState(null);
  useEffect(() => { setFaceCheck(() => new Promise((resolve) => setPending({ resolve }))); return () => setFaceCheck(null); }, []);
  if (!pending) return null;
  const close = (ok) => { pending.resolve(ok); setPending(null); };
  return (
    <Modal title="Is it you? Verify your face to pay" onClose={() => close(false)}>
      <LiveCapture mode="verify" onCancel={() => close(false)} onDone={async ({ descriptor }) => { await api.post("/kyc/verify-face", { descriptor }); close(true); }} />
    </Modal>
  );
}
