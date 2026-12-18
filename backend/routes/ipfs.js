// Simulated IPFS API: upload by content hash, retrieve by CID, member documents
const express = require("express");
const multer = require("multer");
const { db } = require("../database");
const { authenticate, requireRole } = require("../middleware/auth");
const ipfs = require("../services/ipfs");
const documents = require("../services/documents");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
router.use(authenticate);

router.post("/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Attach a file in the 'file' field" });
    const docType = String(req.body.doc_type || "OTHER").toUpperCase();
    let memberId = req.user.role === "borrower" ? req.user.sub : req.body.member_id || null;
    let appId = req.body.application_id || null;
    if (appId) {
      const a = db.prepare("SELECT member_id FROM loan_applications WHERE application_id=?").get(appId);
      if (!a) return res.status(404).json({ error: "Application not found" });
      if (req.user.role === "borrower" && a.member_id !== req.user.sub) return res.status(403).json({ error: "Not your application" });
      memberId = a.member_id;
    }
    const doc = await documents.addDocument({ buffer: req.file.buffer, filename: req.file.originalname, mime: req.file.mimetype, docType, memberId, applicationId: appId, by: req.user.email || req.user.sub });
    res.status(201).json({ cid: doc.cid, size: doc.size, filename: doc.filename, deduplicated: doc.deduplicated,
      message: doc.deduplicated ? "Identical content already stored - same CID returned (content-addressed)" : "Stored. CID = SHA-256 of file content",
      retrieve_url: `/api/ipfs/retrieve/${doc.cid}` });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

router.get("/retrieve/:cid", (req, res) => {
  const cid = req.params.cid;
  const doc = db.prepare("SELECT * FROM documents WHERE cid=?").get(cid);
  if (doc && req.user.role === "borrower" && doc.member_id !== req.user.sub) return res.status(403).json({ error: "Not your document" });
  const buf = ipfs.retrieve(cid);
  if (!buf) return res.status(404).json({ error: "CID not found in IPFS store" });
  res.set({ "Content-Type": doc?.mime || (buf.slice(0, 4).toString() === "%PDF" ? "application/pdf" : "application/octet-stream"),
    "Content-Disposition": `inline; filename="${doc?.filename || cid}"`, "X-IPFS-CID": cid });
  res.send(buf);
});

router.get("/verify/:cid", (req, res) => res.json({ cid: req.params.cid, ...ipfs.verify(req.params.cid) }));

router.get("/member/:memberId", async (req, res) => {
  const id = req.params.memberId === "me" ? req.user.sub : req.params.memberId;
  if (req.user.role === "borrower" && id !== req.user.sub) return res.status(403).json({ error: "Not your documents" });
  const m = db.prepare("SELECT * FROM members WHERE member_id=?").get(id);
  if (!m) return res.status(404).json({ error: "Member not found" });
  try { await documents.ensureMemberDocs(m); } catch (e) { console.warn("ensureMemberDocs:", e.message); }
  res.json({ documents: db.prepare("SELECT id, cid, filename, mime, size, doc_type, application_id, uploaded_at FROM documents WHERE member_id=? ORDER BY id").all(id) });
});

router.get("/stats", requireRole("admin", "auditor", "lender"), (req, res) => {
  const s = db.prepare("SELECT COUNT(*) docs, COUNT(DISTINCT cid) unique_cids, IFNULL(SUM(size),0) bytes FROM documents").get();
  res.json(s);
});

module.exports = router;
