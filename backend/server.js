// FinChain Forge 2K26 backend - Express + SQLite + Ethers (HACKATHON DEMO, synthetic data only)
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
  identity.init();                // RSA keypair
  await chain.init();             // connect to the ALREADY-DEPLOYED contract (never deploys)
  if (chain.isReady()) {
    ledger.resetIfNewContract();
    // Warm demo data: anchor first applications + demo member documents so the auditor has something to inspect immediately.
    try {
      for (const id of ["APP-0001", "APP-0002", "APP-0003"]) await ledger.ensureAnchored(id);
      for (const id of ["MBR-0001", "MBR-0002", "MBR-0003"]) await documents.ensureMemberDocs(db.prepare("SELECT * FROM members WHERE member_id=?").get(id));
      for (const a of db.prepare("SELECT application_id FROM loan_applications WHERE source='platform'").all()) await ledger.ensureAnchored(a.application_id);
    } catch (e) { console.warn("[startup] warm-up skipped:", e.message); }
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", async (req, res) => res.json({ status: "ok", blockchain: await chain.status(), disclaimer: "HACKATHON DEMO - synthetic data only" }));
  app.use("/api/auth", require("./routes/auth"));
  app.use("/api/loans", require("./routes/loans"));
  app.use("/api/blockchain", require("./routes/blockchain"));
  app.use("/api/ipfs", require("./routes/ipfs"));
  app.use("/api", require("./routes/data"));
  app.get("/api/ml/model-info", async (req, res) => {
    try { res.json(await (await fetch((process.env.ML_URL || "http://127.0.0.1:8000") + "/model-info")).json()); }
    catch { res.status(503).json({ error: "ML service not reachable on port 8000" }); }
  });
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
  app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: err.message }); });

  app.listen(PORT, () => console.log(`[server] FinChain Forge API on http://localhost:${PORT}`));
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
