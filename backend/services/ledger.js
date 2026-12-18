// Ties DB state to on-chain hash events: record, anchor, verify, simulate tamper
const { db, getMeta, setMeta, log } = require("../database");
const chain = require("./blockchain");
const integrity = require("./integrity");

/** Hash the CURRENT db record for this event, write the hash on-chain and keep a local hash-chain row. */
async function record(chainKey, eventType, refId, payload) {
  const ev = { event_type: eventType, ref_id: String(refId), payload_json: payload ? JSON.stringify(payload) : null };
  const canon = integrity.canonicalFor(db, ev);
  if (!canon) throw new Error(`Cannot build canonical record for ${eventType}/${refId}`);
  const dataHash = integrity.hashObject(canon);
  const prev = db.prepare("SELECT chain_hash FROM chain_events WHERE chain_key=? ORDER BY idx DESC LIMIT 1").get(chainKey)?.chain_hash || null;
  const r = await chain.recordEvent(chainKey, eventType, dataHash);
  const row = { chain_key: chainKey, idx: r.idx, event_type: eventType, ref_id: String(refId), data_hash: dataHash, prev_hash: prev,
    chain_hash: integrity.chainHash(prev, dataHash), tx_hash: r.txHash, block_number: r.blockNumber, block_ts: r.timestamp,
    payload_json: ev.payload_json, created_at: new Date().toISOString() };
  db.prepare(`INSERT INTO chain_events (chain_key, idx, event_type, ref_id, data_hash, prev_hash, chain_hash, tx_hash, block_number, block_ts, payload_json, created_at)
    VALUES (@chain_key,@idx,@event_type,@ref_id,@data_hash,@prev_hash,@chain_hash,@tx_hash,@block_number,@block_ts,@payload_json,@created_at)`).run(row);
  return row;
}

/** Never throw into request handlers for non-critical anchoring. */
async function safeRecord(...a) {
  try { return await record(...a); } catch (e) { console.warn("[ledger] record failed:", e.message); log("system", "system", "CHAIN_RECORD_FAILED", e.message); return null; }
}

const hasEvents = (key) => db.prepare("SELECT COUNT(*) c FROM chain_events WHERE chain_key=?").get(key).c > 0;

/** Replay an application's DB history onto the chain if it has no on-chain events yet (dataset apps, or after a chain restart). */
async function ensureAnchored(appId) {
  if (!chain.isReady() || hasEvents(appId)) return;
  const app = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(appId);
  if (!app) return;
  const m = db.prepare("SELECT wallet_address FROM members WHERE member_id=?").get(app.member_id);
  if (app.status !== "PENDING") await chain.syncLoan(app, m.wallet_address);
  await record(appId, "APPLICATION_SUBMITTED", appId);
  if (app.risk_level) await record(appId, "RISK_SCORED", appId);
  if (app.status !== "PENDING") await record(appId, "LENDER_DECISION", appId);
  if (app.disbursed_at && !app.staged) await record(appId, "DISBURSEMENT", appId);
  for (const t of db.prepare("SELECT id FROM loan_tranches WHERE application_id=? AND disbursed_at IS NOT NULL ORDER BY year_no").all(appId)) await record(appId, "TRANCHE_DISBURSED", t.id);
  for (const r of db.prepare("SELECT id FROM repayments WHERE application_id=? ORDER BY id").all(appId)) await record(appId, "REPAYMENT", r.id);
  for (const d of db.prepare("SELECT id FROM documents WHERE application_id=? ORDER BY id").all(appId)) await record(appId, "DOCUMENT_UPLOADED", d.id);
}

async function ensureAnchoredKey(key) {
  if (key.startsWith("APP-")) return ensureAnchored(key);
}

/** Re-hash current DB records and compare with what is stored ON-CHAIN. */
async function verify(key) {
  const rows = db.prepare("SELECT * FROM chain_events WHERE chain_key=? ORDER BY idx").all(key);
  const onchain = await chain.getTimeline(key);
  let prev = null;
  const events = rows.map((r) => {
    const oc = onchain[r.idx];
    const canon = integrity.canonicalFor(db, r);
    const recomputed = canon ? integrity.hashObject(canon) : null;
    const linkOk = integrity.chainHash(prev, r.data_hash) === r.chain_hash; prev = r.chain_hash;
    let status = "VERIFIED", note = "Current database record hashes to the on-chain hash";
    if (!oc) { status = "MISSING_ON_CHAIN"; note = "No matching event on the blockchain"; }
    else if (recomputed === null) { status = "TAMPERED"; note = "Source record deleted from the database"; }
    else if (recomputed !== oc.dataHash) { status = "TAMPERED"; note = "Database record no longer matches the hash anchored on-chain"; }
    else if (!linkOk) { status = "TAMPERED"; note = "Local hash chain broken"; }
    return { idx: r.idx, eventType: r.event_type, refId: r.ref_id, status, note, onChainHash: oc?.dataHash || null, recomputedHash: recomputed,
      txHash: r.tx_hash, blockNumber: r.block_number, timestamp: oc?.timestamp ?? r.block_ts, chainHash: r.chain_hash, prevHash: r.prev_hash, recorder: oc?.recorder || null };
  });
  const bad = events.filter((e) => e.status !== "VERIFIED").length;
  return { key, overall: events.length === 0 ? "NO_EVENTS" : bad ? "TAMPERED" : "VERIFIED", total: events.length, tampered: bad, events, checkedAt: new Date().toISOString() };
}

/** 1) verify  2) temporarily modify DB  3) verify again  4) revert. Everything in one request. */
async function simulateTamper(appId) {
  await ensureAnchored(appId);
  const before = await verify(appId);
  const orig = db.prepare("SELECT * FROM loan_applications WHERE application_id=?").get(appId);
  if (!orig) throw Object.assign(new Error("Application not found"), { status: 404 });
  const changes = { requested_amount: Math.round(orig.requested_amount * 10), risk_level: orig.risk_level === "Low" ? "High" : "Low" };
  if (orig.approved_amount) changes.approved_amount = orig.approved_amount * 3;
  if (orig.disbursed_amount) changes.disbursed_amount = orig.disbursed_amount * 3;
  const original = Object.fromEntries(Object.keys(changes).map((k) => [k, orig[k]]));
  let during;
  try {
    db.prepare(`UPDATE loan_applications SET ${Object.keys(changes).map((k) => `${k}=@${k}`).join(", ")} WHERE application_id=@id`).run({ ...changes, id: appId });
    during = await verify(appId);
  } finally {
    db.prepare(`UPDATE loan_applications SET ${Object.keys(original).map((k) => `${k}=@${k}`).join(", ")} WHERE application_id=@id`).run({ ...original, id: appId });
  }
  const after = await verify(appId);
  log("auditor", "auditor", "TAMPER_SIMULATION", { appId, changes });
  return { applicationId: appId, steps: [
    { step: 1, title: "Baseline verification", result: before },
    { step: 2, title: "Database record temporarily modified", changes, original },
    { step: 3, title: "Re-verification after tampering", result: during },
    { step: 4, title: "Database reverted to original values", result: after },
  ] };
}

/** After a Hardhat restart the old chain events are gone. Hardhat redeploys to the SAME address, so also fingerprint the genesis block. */
async function resetIfNewContract() {
  const addr = chain.state.address;
  if (!addr) return;
  const genesis = (await chain.state.provider.getBlock(0)).hash;
  const fp = `${addr}:${genesis}`;
  if (getMeta("chain_fingerprint") !== fp) {
    const n = db.prepare("DELETE FROM chain_events").run().changes;
    setMeta("chain_fingerprint", fp);
    if (n) console.log(`[ledger] New chain detected - cleared ${n} stale local chain events (they re-anchor lazily)`);
  }
}

module.exports = { record, safeRecord, ensureAnchored, ensureAnchoredKey, verify, simulateTamper, resetIfNewContract, hasEvents };
