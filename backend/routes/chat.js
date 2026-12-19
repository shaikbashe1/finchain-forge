// Help chatbot. Uses Google Gemini when GEMINI_API_KEY is set in backend/.env; otherwise (or if Gemini fails) answers from a built-in list.
const express = require("express");
const lockout = require("../middleware/lockout");

const router = express.Router();
const GUIDE = `FinChain Forge is a hackathon demo lending platform. All data and money are synthetic.
Borrower: Sign up tab, then Sign in with masked Aadhaar + PAN and an emailed code, or Continue with Google. Apply for a loan in the dashboard, upload documents, do live KYC and the video KYC call.
Required documents: identity and income proof; education loans also need the fee structure; other purposes need a quotation, medical estimate or business proof.
Lender: Lender tab, password then emailed code. A new company uses "Request to become a lender" with a company .com email, gets a form link, pays a minimum deposit of 10 lakh rupees (demo) and the admin confirms. The platform takes 10% of the lender's profit.
Admin manages partners, money, fraud alerts and members. Auditor checks records and can simulate tampering.
AI: a Random Forest model gives Low/Medium/High risk with SHAP reasons; a person makes the final decision. Test accuracy 86.76% on synthetic data.
Blockchain: Solidity contract on a local Hardhat test chain, storing hashes and enforcing loan steps. Documents use simulated IPFS (CID = SHA-256).
The About page shows screenshots of every sign-in step.`;
const FAQ = [
  [/google/i, "Press Continue with Google on the Sign in tab. Sign up first with the same Gmail. Use Chrome or Edge, not an in-app browser."],
  [/lender|లెండర్/i, "New company: open Lender tab and press Request to become a lender. Use a company .com email."],
  [/document|డాక్యుమెంట్/i, "You need identity and income proof. Education loans also need the fee structure."],
  [/sign ?up|register|account|రిజిస్టర్/i, "Open the Sign up tab, fill your details and Gmail, then enter the emailed code."],
  [/code|otp|కోడ్/i, "The code is emailed to your registered Gmail. Check Spam, then send again after a minute."],
  [/risk|score|ml|ai/i, "A Random Forest model gives Low, Medium or High risk with the reasons. A person makes the final decision."],
  [/block ?chain|contract/i, "Loan steps run on a Solidity contract on a local test chain, which also stores record hashes."],
];
const offline = (q) => (FAQ.find(([re]) => re.test(q)) || [null, "I can help with sign up, sign in, documents, lender requests, risk score and blockchain. The About page shows each step with screenshots."])[1];
// identity and card numbers must never leave this server
const redact = (s) => s.replace(/[A-Z]{5}\d{4}[A-Z]/gi, "[PAN]").replace(/(\d[ -]?){12,19}/g, "[number]");

router.post("/", lockout.limit("chat", 15), async (req, res) => {
  const msgs = (Array.isArray(req.body.messages) ? req.body.messages : []).slice(-8).map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: redact(String(m.text || "").slice(0, 500)) }] }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  const question = msgs.length ? msgs[msgs.length - 1].parts[0].text : "";
  if (!question) return res.status(400).json({ error: "Type a question" });
  const key = process.env.GEMINI_API_KEY;
  if (key) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-flash-latest"}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(9000),
        body: JSON.stringify({ systemInstruction: { parts: [{ text: `You are the help assistant of this website. Answer briefly, in the user's language, only about this platform, using this guide. If unsure, say so.\n${GUIDE}` }] }, contents: msgs }) });
      const j = await r.json();
      const reply = j.candidates?.[0]?.content?.parts?.map((p) => p.text).join("").trim();
      if (r.ok && reply) return res.json({ reply, source: "gemini" });
      console.warn("[chat] gemini:", r.status, j.error?.message?.slice(0, 150));
    } catch (e) { console.warn("[chat] gemini:", e.message); }
  }
  res.json({ reply: offline(question), source: "builtin" });
});

// Speech to text for the voice button: a short WAV clip is transcribed by Gemini (used when the browser's own recognition does not work)
router.post("/listen", lockout.limit("listen", 20), async (req, res) => {
  const audio = String(req.body.audio || ""), key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: "Voice typing is not set up. Please type the command." });
  if (audio.length < 1000 || audio.length > 1_500_000 || !/^[A-Za-z0-9+/=]+$/.test(audio)) return res.status(400).json({ error: "Recording is empty or too long" });
  for (const model of ["gemini-flash-lite-latest", process.env.GEMINI_MODEL || "gemini-flash-latest"]) { // the light model first: it answers fastest
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Transcribe this short voice command exactly. Keep English in English and Telugu in Telugu script. Reply with the words only. If there is no speech, reply with nothing." }, { inlineData: { mimeType: "audio/wav", data: audio } }] }] }) });
      const j = await r.json();
      if (r.ok) return res.json({ text: redact((j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim()).slice(0, 300) });
      console.warn("[listen]", model, r.status, j.error?.message?.slice(0, 150));
    } catch (e) { console.warn("[listen]", model, e.message); }
  }
  res.status(502).json({ error: "Voice service is busy. Try again, or type the command." });
});

module.exports = router;
