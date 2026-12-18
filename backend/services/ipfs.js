// Simulated IPFS: content-addressed store. CID = SHA-256 of the file bytes.
const fs = require("fs");
const path = require("path");
const { sha256Hex } = require("./integrity");

const DIR = path.join(__dirname, "..", "..", "ipfs_storage");
fs.mkdirSync(DIR, { recursive: true });

const validCid = (cid) => /^[a-f0-9]{64}$/.test(cid || "");

function store(buffer) {
  const cid = sha256Hex(buffer);
  const file = path.join(DIR, cid);
  const deduplicated = fs.existsSync(file);
  if (!deduplicated) fs.writeFileSync(file, buffer);
  return { cid, size: buffer.length, deduplicated };
}
function retrieve(cid) {
  if (!validCid(cid)) return null;
  const file = path.join(DIR, cid);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}
function verify(cid) {
  const buf = retrieve(cid);
  if (!buf) return { exists: false };
  const actual = sha256Hex(buf);
  return { exists: true, intact: actual === cid, recomputed_cid: actual, size: buf.length };
}

module.exports = { store, retrieve, verify, validCid, DIR };
