// SQLite setup + seeding from the 5 CSV datasets (HACKATHON DEMO - synthetic data only)
const Database = require("better-sqlite3");
const fs = require("fs");
const path = require("path");
const { parse } = require("csv-parse/sync");
const { Wallet } = require("ethers");
const bcrypt = require("bcryptjs");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "finchain.db");
const DATA_DIR = fs.existsSync(path.join(__dirname, "data", "01_members.csv"))
  ? path.join(__dirname, "data")
  : path.join(__dirname, "..", "data");

const TABLES = {
  members: "01_members.csv",
  cibil_scores: "02_cibil_scores.csv",
  transactions: "03_transaction_history.csv",
  loan_history: "04_loan_history.csv",
  loan_applications: "05_loan_applications.csv",
};

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

function inferType(values) {
  const nonEmpty = values.filter((v) => v !== "" && v != null);
  if (!nonEmpty.length) return "TEXT";
  if (nonEmpty.every((v) => v === "True" || v === "False")) return "BOOL";
  if (nonEmpty.every((v) => /^-?\d+$/.test(v))) return "INTEGER";
  if (nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return "REAL";
  return "TEXT";
}

function loadCsv(table, file) {
  const rows = parse(fs.readFileSync(path.join(DATA_DIR, file)), { columns: true, skip_empty_lines: true });
  const cols = Object.keys(rows[0]);
  const types = {};
  cols.forEach((c) => (types[c] = inferType(rows.map((r) => r[c]))));
  db.exec(`DROP TABLE IF EXISTS ${table}`);
  db.exec(`CREATE TABLE ${table} (${cols.map((c) => `"${c}" ${types[c] === "BOOL" ? "INTEGER" : types[c]}`).join(", ")})`);
  const ins = db.prepare(`INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${cols.map(() => "?").join(",")})`);
  db.transaction(() => {
    for (const r of rows) {
      ins.run(cols.map((c) => {
        const v = r[c];
        if (v === "" || v == null) return null;
        if (types[c] === "BOOL") return v === "True" ? 1 : 0;
        if (types[c] === "INTEGER" || types[c] === "REAL") return Number(v);
        return v;
      }));
    }
  })();
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_member ON ${table}(member_id)`);
  return rows.length;
}

function hasColumn(table, col) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
}
function addColumn(table, col, type) {
  if (!hasColumn(table, col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}

function log(actor, role, action, detail) {
  db.prepare("INSERT INTO activity_log (ts, actor, role, action, detail) VALUES (?,?,?,?,?)")
    .run(new Date().toISOString(), actor || "system", role || "system", action, typeof detail === "string" ? detail : JSON.stringify(detail ?? {}));
}

function createSupportTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, password_hash TEXT, role TEXT, name TEXT);
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, filename TEXT, mime TEXT, size INTEGER,
      doc_type TEXT, member_id TEXT, application_id TEXT, uploaded_by TEXT, uploaded_at TEXT);
    CREATE TABLE IF NOT EXISTS repayments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, application_id TEXT, amount INTEGER, remaining_after INTEGER,
      paid_at TEXT, paid_by TEXT, tx_hash TEXT);
    CREATE TABLE IF NOT EXISTS chain_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, chain_key TEXT NOT NULL, idx INTEGER NOT NULL, event_type TEXT NOT NULL,
      ref_id TEXT, data_hash TEXT NOT NULL, prev_hash TEXT, chain_hash TEXT, tx_hash TEXT, block_number INTEGER,
      block_ts INTEGER, payload_json TEXT, created_at TEXT);
    CREATE INDEX IF NOT EXISTS idx_chain_key ON chain_events(chain_key);
    CREATE TABLE IF NOT EXISTS activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, actor TEXT, role TEXT, action TEXT, detail TEXT);
  `);
}

function parseReducedAmount(reason) {
  const m = /₹\s?([\d,]+)/.exec(reason || "");
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

function seedFromCsv() {
  console.log("[db] Seeding SQLite from CSV datasets ...");
  for (const [t, f] of Object.entries(TABLES)) console.log(`[db]   ${f} -> ${t}: ${loadCsv(t, f)} rows`);

  addColumn("members", "wallet_address", "TEXT");
  addColumn("members", "verification_status", "TEXT");
  addColumn("members", "created_via", "TEXT");
  db.exec(`UPDATE members SET created_via='dataset',
    verification_status = CASE WHEN id_verified=1 AND address_verified=1 AND income_verified=1 THEN 'VERIFIED' ELSE 'PARTIAL' END`);

  const extra = {
    status: "TEXT", source: "TEXT", ml_status: "TEXT", ml_risk_level: "TEXT", ml_confidence: "REAL",
    ml_probabilities_json: "TEXT", ml_shap_json: "TEXT", ml_top_factors_json: "TEXT", approved_amount: "INTEGER",
    decided_by: "TEXT", decided_at: "TEXT", disbursed_amount: "INTEGER", disbursed_at: "TEXT",
    repaid_amount: "INTEGER DEFAULT 0", agreement_cid: "TEXT", created_at: "TEXT",
  };
  for (const [c, t] of Object.entries(extra)) addColumn("loan_applications", c, t);

  // Dataset applications: MANUAL_REVIEW ones are left PENDING for the lender; the rest keep their historic decision.
  const apps = db.prepare("SELECT application_id, requested_amount, recommended_action, final_decision, decision_reason, application_date FROM loan_applications").all();
  const upd = db.prepare(`UPDATE loan_applications SET status=?, source='dataset', approved_amount=?, decided_by=?, decided_at=?,
    decision_reason=?, repaid_amount=0, created_at=? WHERE application_id=?`);
  db.transaction(() => {
    for (const a of apps) {
      let status, approved = null, by = "dataset", reason = a.decision_reason;
      if (a.recommended_action === "MANUAL_REVIEW") { status = "PENDING"; by = null; reason = null; }
      else {
        status = a.final_decision;
        if (status === "APPROVED") approved = a.requested_amount;
        if (status === "APPROVED_WITH_CONDITIONS") approved = parseReducedAmount(a.decision_reason) || Math.round(a.requested_amount * 0.5);
      }
      upd.run(status, approved, by, by ? a.application_date : null, reason, a.application_date, a.application_id);
    }
  })();
  db.exec("CREATE INDEX IF NOT EXISTS idx_apps_id ON loan_applications(application_id)");
}

function seedUsers() {
  const users = [
    ["lender@demo.finchain.io", "Lender@123", "lender", "Demo Lender (Loan Officer)"],
    ["admin@demo.finchain.io", "Admin@123", "admin", "Demo Administrator"],
    ["auditor@demo.finchain.io", "Auditor@123", "auditor", "Demo Auditor"],
  ];
  const ins = db.prepare("INSERT OR IGNORE INTO users (email, password_hash, role, name) VALUES (?,?,?,?)");
  for (const [e, p, r, n] of users) ins.run(e, bcrypt.hashSync(p, 10), r, n);
}

function assignWallets() {
  const missing = db.prepare("SELECT member_id FROM members WHERE wallet_address IS NULL OR wallet_address=''").all();
  if (!missing.length) return;
  const upd = db.prepare("UPDATE members SET wallet_address=? WHERE member_id=?");
  db.transaction(() => { for (const m of missing) upd.run(Wallet.createRandom().address, m.member_id); })();
  console.log(`[db] Assigned ${missing.length} wallet addresses`);
}

function init() {
  createSupportTables();
  const seeded = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='members'").get()
    && db.prepare("SELECT COUNT(*) c FROM members").get().c > 0
    && hasColumn("loan_applications", "status");
  if (!seeded) seedFromCsv();
  else console.log("[db] Existing database found - skipping CSV seed (delete backend/finchain.db to reseed)");
  seedUsers();
  assignWallets();
  return db;
}

const getMeta = (k) => db.prepare("SELECT value FROM meta WHERE key=?").get(k)?.value;
const setMeta = (k, v) => db.prepare("INSERT INTO meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(k, String(v));

module.exports = { db, init, log, getMeta, setMeta, DB_PATH };
