// A borrower who has enrolled a face must verify it on camera before each payment. One verification allows one payment.
const { db, log } = require("../database");
const kyc = require("../services/kyc");

const TTL_MS = 2 * 60_000;
const passed = new Map(); // member_id -> expiry (in memory: a restart just asks again)
const enrolled = (id) => !!db.prepare("SELECT 1 FROM face_templates WHERE member_id=?").get(id);

function verify(memberId, descriptor) {
  const cmp = kyc.faceCompare(memberId, descriptor);
  if (cmp.match) passed.set(memberId, Date.now() + TTL_MS);
  log(memberId, "borrower", cmp.match ? "PAYMENT_FACE_OK" : "PAYMENT_FACE_FAILED", { distance: cmp.distance });
  return cmp;
}
function requireFace(req, res, next) {
  if (req.user?.role !== "borrower" || process.env.FACE_CHECK === "off" || !enrolled(req.user.sub)) return next();
  if ((passed.get(req.user.sub) || 0) > Date.now()) { passed.delete(req.user.sub); return next(); }
  res.status(428).json({ error: "Verify your face to continue with this payment", face_required: true });
}
module.exports = { requireFace, verify, enrolled };
