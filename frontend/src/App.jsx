import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth.jsx";
import DisclaimerBanner from "./components/DisclaimerBanner.jsx";
import Navbar from "./components/Navbar.jsx";
import LoginPage, { HOME } from "./pages/LoginPage.jsx";
import BorrowerDashboard from "./pages/BorrowerDashboard.jsx";
import LenderDashboard from "./pages/LenderDashboard.jsx";
import AdminDashboard from "./pages/AdminDashboard.jsx";
import AuditorDashboard from "./pages/AuditorDashboard.jsx";
import LenderRequest, { LenderForm } from "./pages/LenderRequest.jsx";
import About from "./pages/About.jsx";
import ChatBot from "./components/ChatBot.jsx";
import FaceGate from "./components/FaceGate.jsx";
import VoiceNav from "./components/VoiceNav.jsx";
import DocViewerHost from "./components/DocViewer.jsx";

function Guard({ role, children }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  if (session.user.role !== role) return <Navigate to={HOME[session.user.role]} replace />;
  return children;
}

export default function App() {
  const { session } = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <DisclaimerBanner />
      <Navbar />
      <main className="flex-1">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/request-lender" element={<LenderRequest />} />
          <Route path="/lender-form" element={<LenderForm />} />
          <Route path="/about" element={<About />} />
          <Route path="/borrower" element={<Guard role="borrower"><BorrowerDashboard /></Guard>} />
          <Route path="/lender" element={<Guard role="lender"><LenderDashboard /></Guard>} />
          <Route path="/admin" element={<Guard role="admin"><AdminDashboard /></Guard>} />
          <Route path="/auditor" element={<Guard role="auditor"><AuditorDashboard /></Guard>} />
          <Route path="*" element={<Navigate to={session ? HOME[session.user.role] : "/login"} replace />} />
        </Routes>
      </main>
      <footer className="py-4 text-center text-[11px] text-slate-400">FinChain Forge 2K26 · Hackathon prototype · Test ETH on a local Hardhat chain only</footer>
      <DocViewerHost />
      <VoiceNav />
      <ChatBot />
      <FaceGate />
    </div>
  );
}
