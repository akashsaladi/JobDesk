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

if (isPhone) document.documentElement.classList.add("phone");

const app = <AppProvider><App /></AppProvider>;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <IconSprite />
    <Boundary>{isPhone ? <PhoneGate>{app}</PhoneGate> : app}</Boundary>
  </StrictMode>,
);
