// Generates demo documents, stores them on simulated IPFS, indexes them in SQLite and anchors the CID on-chain
const { db } = require("../database");
const ipfs = require("./ipfs");
const pdf = require("./pdf");
const ledger = require("./ledger");
const chain = require("./blockchain");

async function addDocument({ buffer, filename, mime = "application/pdf", docType, memberId = null, applicationId = null, by = "system" }) {
  const { cid, size, deduplicated } = ipfs.store(buffer);
  let doc = db.prepare("SELECT * FROM documents WHERE cid=? AND doc_type=? AND IFNULL(member_id,'')=IFNULL(?,'') AND IFNULL(application_id,'')=IFNULL(?,'')").get(cid, docType, memberId, applicationId);
  let created = false;
  if (!doc) {
    const id = db.prepare("INSERT INTO documents (cid, filename, mime, size, doc_type, member_id, application_id, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(cid, filename, mime, size, docType, memberId, applicationId, by, new Date().toISOString()).lastInsertRowid;
    doc = db.prepare("SELECT * FROM documents WHERE id=?").get(id);
    created = true;
    if (chain.isReady()) await ledger.safeRecord(applicationId || `MEM-${memberId}`, "DOCUMENT_UPLOADED", doc.id);
  }
  return { ...doc, deduplicated, created };
}

async function ensureMemberDocs(member) {
  const a = await addDocument({ buffer: pdf.aadhaarPdf(member), filename: `aadhaar_${member.member_id}.pdf`, docType: "AADHAAR", memberId: member.member_id });
  const s = await addDocument({ buffer: pdf.salaryPdf(member), filename: `salary_${member.member_id}.pdf`, docType: "SALARY_SLIP", memberId: member.member_id });
  return [a, s];
}

async function ensureAgreement(app, member) {
  const d = await addDocument({ buffer: pdf.agreementPdf(app, member), filename: `agreement_${app.application_id}.pdf`, docType: "LOAN_AGREEMENT", memberId: member.member_id, applicationId: app.application_id, by: member.member_id });
  db.prepare("UPDATE loan_applications SET agreement_cid=? WHERE application_id=?").run(d.cid, app.application_id);
  return d;
}

module.exports = { addDocument, ensureMemberDocs, ensureAgreement };
