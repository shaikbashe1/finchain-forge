// Optional Firebase (phone OTP + Google sign-in). Active only when VITE_FIREBASE_* values are present in frontend/.env.local.
// Without them the app uses its built-in simulated OTP and demo Google chooser, so the demo never breaks.
const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY, authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID, appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
export const firebaseEnabled = !!(cfg.apiKey && cfg.projectId && cfg.appId);
let core;
async function init() {
  if (!core) {
    const [{ initializeApp }, auth] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    core = { auth, a: auth.getAuth(initializeApp(cfg)) };
  }
  return core;
}
/** Google popup -> Firebase ID token (the server verifies it against Google's public keys) */
export async function googleIdToken() {
  const { auth, a } = await init();
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" }); // always show Google's chooser, with "Use another account"
  let res;
  try { res = await auth.signInWithPopup(a, provider); } catch (e) {
    const text = {
      "auth/popup-closed-by-user": "The Google window was closed before sign-in finished. Please try again.",
      "auth/cancelled-popup-request": "The Google window was closed before sign-in finished. Please try again.",
      "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
      "auth/unauthorized-domain": `Google sign-in is not allowed on ${location.hostname} yet. Add it under Firebase > Authentication > Settings > Authorized domains.`,
      "auth/network-request-failed": "No internet connection to Google. Check the network and try again.",
    }[e.code];
    throw new Error(text || `Google sign-in failed (${e.code || e.message}). Use the other login option.`);
  }
  const token = await res.user.getIdToken();
  await auth.signOut(a); // keep no Firebase session in the browser; our own cookie session is what the app uses
  return token;
}
/** Sends the SMS OTP (Firebase free tier). `containerId` must be an empty element for the invisible reCAPTCHA. Returns a confirmation object. */
export async function sendPhoneOtp(mobile10, containerId) {
  const { auth, a } = await init();
  window._fcRecaptcha?.clear?.();
  window._fcRecaptcha = new auth.RecaptchaVerifier(a, containerId, { size: "invisible" });
  return auth.signInWithPhoneNumber(a, "+91" + mobile10, window._fcRecaptcha);
}
/** Confirms the code and returns the Firebase ID token proving the phone number */
export async function confirmPhoneOtp(confirmation, code) {
  const r = await confirmation.confirm(code);
  return r.user.getIdToken();
}
