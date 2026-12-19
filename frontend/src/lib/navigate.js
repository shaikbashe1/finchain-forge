// Turns a spoken or typed command into page navigation. It only moves around; it never approves or pays.
// spoken words (English / Telugu) -> text to look for in a tab or section heading; first match wins
const PAGES = [
  [["about", "how to use", "guide", "గైడ్", "అబౌట్"], [], "/about"],
  [["become a lender", "lender request", "new lender", "లెండర్ రిక్వెస్ట్"], ["new lender requests", "partners"], "/request-lender"],
  [["sign up", "signup", "register", "సైన్ అప్", "రిజిస్టర్"], ["sign up"]],
  [["sign in", "login page", "సైన్ ఇన్", "లాగిన్"], ["sign in"]],
  [["fraud", "ఫ్రాడ్", "మోసం"], ["fraud"]],
  [["partner", "partnership", "పార్ట్నర్", "డిపాజిట్", "deposit"], ["partners", "lender partner"]],
  [["borrower", "బోరోయర్", "బారోవర్"], ["borrowers", "borrower balances", "lender deposit"]],
  [["balance", "money", "బ్యాలెన్స్", "డబ్బు", "మనీ"], ["money", "balance"]],
  [["past loan", "పాత లోన్"], ["past loans"]],
  [["active loan"], ["active loans"]],
  [["loan", "application", "లోన్", "అప్లికేషన్"], ["loans", "applications", "loan applications"]],
  [["member", "user", "మెంబర్", "యూజర్"], ["members"]],
  [["document", "డాక్యుమెంట్"], ["documents"]],
  [["transaction", "ట్రాన్సాక్షన్"], ["transaction", "on-chain events"]],
  [["blockchain", "chain", "బ్లాక్", "event"], ["on-chain", "timeline"]],
  [["activity", "యాక్టివిటీ"], ["activity"]],
  [["message", "sms", "inbox", "మెసేజ్"], ["sms"]],
  [["model", "మోడల్"], ["ai model"]],
  [["cibil", "credit report", "సిబిల్"], ["cibil"]],
  [["kyc", "video", "photo", "వీడియో"], ["kyc"]],
  [["qr", "scan", "క్యూఆర్"], ["payment qr", "pay &"]],
  [["overview", "home", "హోమ్"], ["overview"]],
  [["lender", "లెండర్"], ["lender"]],
  [["admin", "అడ్మిన్"], ["admin"]],
  [["auditor", "audit", "ఆడిటర్"], ["auditor", "audit"]],
];
const has = (t, words) => words.some((w) => t.includes(w));

const HOME = { borrower: "/borrower", lender: "/lender", admin: "/admin", auditor: "/auditor" };
const TAB_OF = { "sign up": "register", "sign in": "", lender: "lender", admin: "admin", auditor: "auditor" }; // sign-in page tabs
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (x) => x.innerText.toLowerCase().replace(/\s+/g, " ").trim();

function onThisPage(targets) {
  for (const target of targets) {
    const tab = [...document.querySelectorAll("main [role=tab]")].find((x) => norm(x).includes(target));
    if (tab) { tab.click(); tab.scrollIntoView({ behavior: "smooth", block: "center" }); return tab.innerText.replace(/\s+/g, " "); }
    const h = [...document.querySelectorAll("main h2")].find((x) => norm(x).includes(target));
    if (h) { h.closest("section")?.scrollIntoView({ behavior: "smooth", block: "start" }); return h.innerText; }
  }
  return null;
}

/** True when the text names a page or section */
export const knows = (text) => PAGES.some(([words]) => has(text.toLowerCase(), words));

/** Returns what was opened, or null when the text is not a navigation command we can follow */
export async function goTo(said, { user, logout, nav }) {
  const t = said.toLowerCase().trim();
  if (has(t, ["log out", "logout", "లాగౌట్", "లాగ్ అవుట్"])) { if (!user) return "You are not logged in"; logout(); nav("/login"); return "Logged out"; }
  if (has(t, ["close", "మూసే", "క్లోజ్"])) { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); return "Closed"; }
  if (has(t, ["scroll down", "go down", "కిందకి", "కిందకు"])) { window.scrollBy({ top: 500, behavior: "smooth" }); return "Scrolled down"; }
  if (has(t, ["scroll up", "go up", "పైకి"])) { window.scrollBy({ top: -500, behavior: "smooth" }); return "Scrolled up"; }
  if (has(t, ["go to top", "top of", "మొదటికి"])) { window.scrollTo({ top: 0, behavior: "smooth" }); return "Top of page"; }
  if (user && has(t, ["apply", "అప్లై"])) {
    if (window.location.pathname !== HOME[user.role]) { nav(HOME[user.role]); await wait(1500); }
    const btn = [...document.querySelectorAll("button")].find((x) => x.innerText.includes("Apply for Loan"));
    if (btn) { btn.click(); return "Loan application form"; }
  }
  const page = PAGES.find(([words]) => has(t, words));
  if (!page) return null;
  const [, targets, route] = page;
  if (route === "/about" || (route && !user)) { nav(route); window.scrollTo(0, 0); return route === "/about" ? "About page" : "Lender request page"; }
  if (!user) { // not logged in: open the matching tab of the sign-in page
    const tab = targets.find((x) => x in TAB_OF);
    if (tab === undefined) return "Please sign in first, then ask me again";
    if (window.location.pathname === "/login") return onThisPage([tab]);
    nav(TAB_OF[tab] ? `/login#${TAB_OF[tab]}` : "/login"); return `${tab} page`;
  }
  let found = onThisPage(targets);
  if (!found && window.location.pathname !== HOME[user.role]) { nav(HOME[user.role]); await wait(1500); found = onThisPage(targets); }
  return found || "I could not find that for your login";
}
