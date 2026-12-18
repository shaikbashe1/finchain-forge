// RSA keypair + verifiable credential signing (Node crypto)
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const KEY_DIR = path.join(__dirname, "..", "keys");
let privateKey, publicKey;

function init() {
  fs.mkdirSync(KEY_DIR, { recursive: true });
  const priv = path.join(KEY_DIR, "issuer_private.pem");
  const pub = path.join(KEY_DIR, "issuer_public.pem");
  if (!fs.existsSync(priv) || !fs.existsSync(pub)) {
    const kp = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    fs.writeFileSync(priv, kp.privateKey.export({ type: "pkcs8", format: "pem" }));
    fs.writeFileSync(pub, kp.publicKey.export({ type: "spki", format: "pem" }));
    console.log("[identity] Generated new RSA-2048 issuer keypair");
  }
  privateKey = crypto.createPrivateKey(fs.readFileSync(priv));
  publicKey = crypto.createPublicKey(fs.readFileSync(pub));
}

const stable = (o) => {
  if (o === null || typeof o !== "object") return JSON.stringify(o);
  if (Array.isArray(o)) return "[" + o.map(stable).join(",") + "]";
  return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
};

const fingerprint = () => crypto.createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex").slice(0, 32);
const publicKeyPem = () => publicKey.export({ type: "spki", format: "pem" });

function issueCredential({ subjectId, name, role, checks }) {
  const credential = {
    "@type": "FinChainVerifiableCredential",
    id: "vc-" + crypto.randomBytes(8).toString("hex"),
    issuer: "FinChain Forge Demo Authority",
    issuer_key_fingerprint: fingerprint(),
    member_id: subjectId,
    name,
    role,
    verification_checks: checks || {},
    issued_at: new Date().toISOString(),
    disclaimer: "HACKATHON DEMO - synthetic identity, not a real credential",
  };
  const signature = crypto.sign("sha256", Buffer.from(stable(credential)), privateKey).toString("base64");
  return { credential, signature, algorithm: "RSA-SHA256" };
}

function verifyCredential(signed) {
  try {
    if (!signed || !signed.credential || !signed.signature) return { valid: false, reason: "Malformed credential" };
    const ok = crypto.verify("sha256", Buffer.from(stable(signed.credential)), publicKey, Buffer.from(signed.signature, "base64"));
    return ok
      ? { valid: true, reason: "RSA signature verified against issuer public key", subject: signed.credential.member_id, role: signed.credential.role, issued_at: signed.credential.issued_at }
      : { valid: false, reason: "Signature mismatch - credential was altered or not issued by this authority" };
  } catch (e) {
    return { valid: false, reason: "Verification error: " + e.message };
  }
}

module.exports = { init, issueCredential, verifyCredential, publicKeyPem, fingerprint, stable };
