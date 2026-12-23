import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./app.css";
import "./phone.css";
import { IconSprite } from "./icons";
import { isPhone } from "./os";
import { AppProvider } from "./state";
import App from "./App";
import { Boundary } from "./ui/Boundary";
import { PhoneGate } from "./pages/Phone";

// Right-click menus are for text fields only; elsewhere the app behaves like a native window.
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest("input, textarea, [contenteditable], .md, .log, .code")) e.preventDefault();
});

// Windows only passes a touchpad pinch on when zooming is allowed for the window
// (tauri.windows.conf.json). PDFs and pictures use it (ui/pinch.ts); the app itself stays the same size.
if (!isPhone) {
  window.addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  window.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && ["+", "-", "=", "_", "0"].includes(e.key)) e.preventDefault(); });
}

if (isPhone) document.documentElement.classList.add("phone");

const app = <AppProvider><App /></AppProvider>;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <IconSprite />
    <Boundary>{isPhone ? <PhoneGate>{app}</PhoneGate> : app}</Boundary>
  </StrictMode>,
);
