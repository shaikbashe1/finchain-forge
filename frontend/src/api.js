// Tiny fetch wrapper - token lives in localStorage
const KEY = "finchain_session";
export const getSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const setSession = (s) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));

async function request(path, { method = "GET", body, form } = {}) {
  const s = getSession();
  const headers = {};
  if (s?.token) headers.Authorization = `Bearer ${s.token}`;
  if (body) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  } catch {
    throw Object.assign(new Error("Cannot reach the backend on port 5000. Is `node server.js` running?"), { status: 0 });
  }
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json() : await res.blob();
  if (!res.ok) {
    if (res.status === 401 && s && !path.startsWith("/auth/")) { setSession(null); window.location.href = "/login"; }
    throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status, data });
  }
  return data;
}
export const api = {
  get: (p) => request(p),
  post: (p, body) => request(p, { method: "POST", body: body || {} }),
  upload: (p, form) => request(p, { method: "POST", form }),
};

/** Open an IPFS document (needs auth header, so fetch as blob) */
export async function openCid(cid) {
  const blob = await api.get(`/ipfs/retrieve/${cid}`);
  window.open(URL.createObjectURL(blob), "_blank");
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
