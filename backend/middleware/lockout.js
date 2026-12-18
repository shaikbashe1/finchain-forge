// Brute-force protection: lock a key (email / Aadhaar) for 1 minute after 5 failed attempts. In-memory (demo).
const MAX_FAILS = 5, LOCK_MS = 60_000;
const state = new Map(); // key -> { fails, until }

const norm = (k) => String(k || "").trim().toLowerCase();

/** Returns seconds remaining if the key is currently locked, else 0. */
function lockedFor(key) {
  const s = state.get(norm(key));
  if (!s || !s.until) return 0;
  if (Date.now() >= s.until) { state.delete(norm(key)); return 0; }
  return Math.ceil((s.until - Date.now()) / 1000);
}
function fail(key) {
  const k = norm(key); const s = state.get(k) || { fails: 0, until: 0 };
  s.fails += 1;
  if (s.fails >= MAX_FAILS) { s.until = Date.now() + LOCK_MS; s.fails = 0; }
  state.set(k, s);
  return s.until ? Math.ceil((s.until - Date.now()) / 1000) : 0;
}
const succeed = (key) => state.delete(norm(key));

/** Send a 429 if locked; returns true when it did. */
function blockIfLocked(res, key) {
  const s = lockedFor(key);
  if (!s) return false;
  res.set("Retry-After", String(s));
  res.status(429).json({ error: `Too many failed attempts. Try again in ${s} seconds.`, locked: true, retry_after: s });
  return true;
}

// Simple sliding-window rate limiter: allow `max` hits per `windowMs` for a key.
const hits = new Map();
function rateLimited(key, max, windowMs) {
  const now = Date.now(); const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return Math.ceil((windowMs - (now - arr[0])) / 1000); }
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return 0;
}
/** Express middleware: `max` requests per `windowMs` per client IP for this named bucket. */
const limit = (name, max, windowMs = 60_000) => (req, res, next) => {
  const wait = rateLimited(`${name}|${req.ip}`, max, windowMs);
  if (!wait) return next();
  res.set("Retry-After", String(wait));
  res.status(429).json({ error: `Too many requests. Try again in ${wait} seconds.`, retry_after: wait });
};

module.exports = { lockedFor, fail, succeed, blockIfLocked, limit, rateLimited, MAX_FAILS, LOCK_MS };
