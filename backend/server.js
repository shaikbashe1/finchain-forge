// FinChain Forge 2K26 backend - Express + SQLite + Ethers (HACKATHON DEMO, synthetic data only)
try { process.loadEnvFile(require("path").join(__dirname, ".env")); } catch { /* no backend/.env - optional settings stay off */ }
const express = require("express");
const cors = require("cors");
const { init, db } = require("./database");
const identity = require("./services/identity");
const chain = require("./services/blockchain");
const ledger = require("./services/ledger");
const documents = require("./services/documents");

const PORT = process.env.PORT || 5000;

(async () => {
  init();                         // SQLite + CSV seed + wallets + staff accounts
  require("./services/partner").migrate();
  identity.init();                // RSA keypair
  await chain.init();             // connect to the ALREADY-DEPLOYED contract (never deploys)
  if (chain.isReady()) {
    await ledger.resetIfNewContract();
    // Warm demo data: anchor first applications + demo member documents so the auditor has something to inspect immediately.
    try {
      for (const id of ["APP-0001", "APP-0002", "APP-0003"]) await ledger.ensureAnchored(id);
      for (const id of ["MBR-0001", "MBR-0002", "MBR-0003"]) await documents.ensureMemberDocs(db.prepare("SELECT * FROM members WHERE member_id=?").get(id));
      for (const a of db.prepare("SELECT application_id FROM loan_applications WHERE source='platform'").all()) await ledger.ensureAnchored(a.application_id);
    } catch (e) { console.warn("[startup] warm-up skipped:", e.message); }
  }

  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => { // security headers (API responses are JSON/PDF only - nothing should be framed, sniffed or scripted)
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-site",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", "Cache-Control": "no-store" });
    next();
  });
  const ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173").split(",").map((o) => o.trim());
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || ORIGINS.includes(origin)), credentials: true })); // no Origin header = same-origin/proxy/curl
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", async (req, res) => res.json({ status: "ok", blockchain: await chain.status(), disclaimer: "HACKATHON DEMO - synthetic data only" }));
  app.use("/api/auth", require("./routes/auth"));
  app.use("/api/loans", require("./routes/loans"));
  app.use("/api/blockchain", require("./routes/blockchain"));
  app.use("/api/ipfs", require("./routes/ipfs"));
  app.use("/api/partner", require("./routes/partner"));
  app.use("/api/chat", require("./routes/chat"));
  app.use("/api/lender-requests", require("./routes/lenderRequests"));
  app.use("/api", require("./routes/kyc"));
  app.use("/api", require("./routes/data"));
  app.get("/api/ml/model-info", async (req, res) => {
    try { res.json(await (await fetch((process.env.ML_URL || "http://127.0.0.1:8000") + "/model-info")).json()); }
    catch { res.status(503).json({ error: "ML service not reachable on port 8000" }); }
  });
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON in request body" });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Request body too large" });
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? "Internal server error" : err.message });
  });

  app.listen(PORT, () => console.log(`[server] FinChain Forge API on http://localhost:${PORT}`));
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
