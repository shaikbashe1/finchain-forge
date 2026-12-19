// Tiny fetch wrapper. The login token lives in an httpOnly cookie (JavaScript cannot read it); localStorage only keeps the display profile.
const KEY = "finchain_session";
export const getSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const setSession = (s) => {
  if (!s) return localStorage.removeItem(KEY);
  const { token, ...safe } = s; // never keep the token where scripts can read it
  localStorage.setItem(KEY, JSON.stringify(safe));
};
export const setNotice = (msg) => sessionStorage.setItem("finchain_notice", msg);
export const takeNotice = () => { const m = sessionStorage.getItem("finchain_notice"); sessionStorage.removeItem("finchain_notice"); return m; };

let faceCheck = null;
export const setFaceCheck = (fn) => { faceCheck = fn; };

async function request(path, options = {}) {
  const { method = "GET", body, form, retried } = options;
  const s = getSession();
  const headers = {};
  if (s?.token) headers.Authorization = `Bearer ${s.token}`;
  if (body) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, credentials: "same-origin", body: form || (body ? JSON.stringify(body) : undefined) });
  } catch {
    throw Object.assign(new Error("Cannot reach the server. Please check your connection and try again."), { status: 0 });
  }
  const ct = res.headers.get("content-type") || "";
  const isFile = /^(application\/pdf|image\/|audio\/|application\/octet-stream)/.test(ct);
  if (res.ok && !ct.includes("json") && !isFile) throw Object.assign(new Error("The server is not reachable right now. Please try again in a moment."), { status: 0 }); // e.g. the site's HTML came back instead of the API
  const data = ct.includes("json") ? await res.json() : await res.blob();
  if (res.status === 428 && data?.face_required && faceCheck && !retried) {
    if (await faceCheck()) return request(path, { ...options, retried: true });
    throw Object.assign(new Error("Payment cancelled: face not verified"), { status: 428 });
  }
  if (!res.ok) {
    if (res.status === 401 && s && !path.startsWith("/auth/")) { setNotice("Your session has ended. Please log in again."); setSession(null); window.location.href = "/login"; }
    throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status, data });
  }
  return data;
}
export const api = {
  get: (p) => request(p),
  post: (p, body) => request(p, { method: "POST", body: body || {} }),
  del: (p) => request(p, { method: "DELETE" }),
  upload: (p, form) => request(p, { method: "POST", form }),
};

/** Show an IPFS document in the in-app viewer (works without a browser PDF plugin) */
export function openCid(cid, filename) {
  window.dispatchEvent(new CustomEvent("open-doc", { detail: { cid, filename } }));
}
export async function downloadCid(cid, filename) {
  const blob = await api.get(`/ipfs/retrieve/${cid}`);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename || cid; a.click();
}

export const inr = (n) => (n == null ? "—" : "₹" + Math.round(Number(n)).toLocaleString("en-IN"));
export const pct = (n) => (n == null ? "—" : Math.round(Number(n) * 100) + "%");
export const short = (h, a = 8, b = 6) => (h && h.length > a + b + 3 ? `${h.slice(0, a)}…${h.slice(-b)}` : h || "—");
export const fmtTime = (ts) => (ts ? new Date(typeof ts === "number" ? ts * 1000 : ts).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium" }) : "—");
