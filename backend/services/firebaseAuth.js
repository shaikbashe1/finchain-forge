// Verifies Firebase ID tokens (Google sign-in, phone OTP) on the server using Google's public keys - no service-account file needed.
// Active only when FIREBASE_PROJECT_ID is set. Without it the app uses its simulated OTP / demo Google chooser.
const { createRemoteJWKSet, jwtVerify } = require("jose");

const projectId = () => process.env.FIREBASE_PROJECT_ID || "";
const enabled = () => !!projectId();
let jwks;
const keyset = () => (jwks ||= createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")));

/** Returns { uid, phone, email, name, provider } or throws. `resolver` lets tests supply their own key set. */
async function verifyIdToken(idToken, resolver) {
  if (!enabled()) throw new Error("Firebase is not configured on the server");
  const { payload } = await jwtVerify(String(idToken || ""), resolver || keyset(), { issuer: `https://securetoken.google.com/${projectId()}`, audience: projectId() });
  if (!payload.sub) throw new Error("Token has no subject");
  return { uid: payload.sub, phone: payload.phone_number || null, email: payload.email_verified === false ? null : (payload.email || null), name: payload.name || null,
    provider: payload.firebase?.sign_in_provider || null };
}

module.exports = { enabled, projectId, verifyIdToken };
