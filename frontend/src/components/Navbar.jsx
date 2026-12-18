import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { Badge } from "./ui.jsx";

const ROLE_TONE = { borrower: "blue", lender: "green", admin: "indigo", auditor: "yellow" };

export default function Navbar() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-lg font-extrabold text-white">F</div>
          <div className="leading-tight">
            <div className="text-sm font-extrabold tracking-tight text-slate-900">FinChain Forge <span className="text-brand-600">2K26</span></div>
            <div className="text-[11px] text-slate-500">Smart Lending &amp; Financial Trust Platform</div>
          </div>
        </div>
        {user && (
          <div className="flex items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <div className="text-sm font-semibold text-slate-800">{user.name}</div>
              <div className="font-mono text-[11px] text-slate-400">{user.member_id}</div>
            </div>
            <Badge tone={ROLE_TONE[user.role]} className="uppercase">{user.role}</Badge>
            <button className="btn-secondary" onClick={() => { logout(); nav("/login"); }}>Log out</button>
          </div>
        )}
      </div>
    </header>
  );
}
