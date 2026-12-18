// Google sign-in is allowed only on the main address, so send any other Vercel address of this site there
if (location.hostname.endsWith(".vercel.app") && location.hostname !== "finchain-forge-beta.vercel.app") location.replace("https://finchain-forge-beta.vercel.app" + location.pathname + location.hash);
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
