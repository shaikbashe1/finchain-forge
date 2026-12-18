// Blockchain status, timelines, integrity verification, tamper simulation, revert demos
const express = require("express");
const { db, log } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const chain = require("../services/blockchain");
const ledger = require("../services/ledger");

const router = express.Router();
router.use(authenticate);

const guard = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { console.error("[blockchain route]", e.message); res.status(e.status || 500).json({ error: e.message }); }
};
const keyOf = (id) => String(id).trim().toUpperCase();
function canSee(req, key) {
  if (req.user.role !== "borrower") return true;
  if (key.startsWith("MEM-")) return key === `MEM-${req.user.sub}`;
  return !!db.prepare("SELECT 1 FROM loan_applications WHERE application_id=? AND member_id=?").get(key, req.user.sub);
}

router.get("/config", guard(async (req, res) => {
  const { contractAddress, abi } = chain.state.ready ? { contractAddress: chain.state.address, abi: chain.state.abi } : {};
  if (!contractAddress) return res.status(503).json({ error: "Blockchain not connected" });
  res.json({ contractAddress, abi, rpcUrl: "http://127.0.0.1:8545", chainId: chain.state.chainId });
}));

router.get("/status", guard(async (req, res) => res.json(await chain.status())));

router.get("/timeline/:id", guard(async (req, res) => {
  const key = keyOf(req.params.id);
  if (!canSee(req, key)) return res.status(403).json({ error: "Not your record" });
  if (key.startsWith("APP-") && !db.prepare("SELECT 1 FROM loan_applications WHERE application_id=?").get(key)) return res.status(404).json({ error: "Application not found" });
  await ledger.ensureAnchoredKey(key);
  const rows = db.prepare("SELECT * FROM chain_events WHERE chain_key=? ORDER BY idx").all(key);
  const onchain = await chain.getTimeline(key);
  const loan = key.startsWith("APP-") ? await chain.getLoan(key) : null;
  res.json({ key, loan, events: rows.map((r) => ({ idx: r.idx, eventType: r.event_type, refId: r.ref_id, dataHash: r.data_hash, prevHash: r.prev_hash, chainHash: r.chain_hash,
    txHash: r.tx_hash, blockNumber: r.block_number, timestamp: onchain[r.idx]?.timestamp ?? r.block_ts, recorder: onchain[r.idx]?.recorder, onChainHash: onchain[r.idx]?.dataHash || null })) });
}));

router.get("/verify/:id", requireRole("auditor", "admin", "lender", "borrower"), guard(async (req, res) => {
  const key = keyOf(req.params.id);
  if (!canSee(req, key)) return res.status(403).json({ error: "Not your record" });
  await ledger.ensureAnchoredKey(key);
  const result = await ledger.verify(key);
  log(req.user.email || req.user.sub, req.user.role, "INTEGRITY_CHECK", { key, overall: result.overall });
  res.json(result);
}));

router.post("/simulate-tamper/:id", requireRole("auditor", "admin"), guard(async (req, res) => {
  const key = keyOf(req.params.id);
  if (!key.startsWith("APP-")) return res.status(400).json({ error: "Tamper simulation works on application ids (APP-xxxx)" });
  res.json(await ledger.simulateTamper(key));
}));

router.post("/simulate-failure", requireRole("lender", "admin", "auditor"), guard(async (req, res) => {
  const { kind, application_id } = req.body || {};
  const r = await chain.demonstrateRevert(kind, application_id && keyOf(application_id));
  log(req.user.email, req.user.role, "CONTRACT_REVERT_DEMO", { kind, reason: r.reason });
  res.json(r);
}));

router.post("/record", requireRole("lender", "admin"), guard(async (req, res) => {
  const { chain_key, note } = req.body || {};
  if (!chain_key || !note) return res.status(400).json({ error: "chain_key and note are required" });
  const ev = await ledger.record(keyOf(chain_key), "CUSTOM", Date.now(), { note: String(note).slice(0, 500), by: req.user.email });
  res.status(201).json(ev);
}));

router.get("/loan/:id", guard(async (req, res) => {
  const key = keyOf(req.params.id);
  if (!canSee(req, key)) return res.status(403).json({ error: "Not your record" });
  res.json({ onChain: await chain.getLoan(key) });
}));

module.exports = router;
