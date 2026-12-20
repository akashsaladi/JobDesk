import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./app.css";
import { IconSprite } from "./icons";
import { AppProvider } from "./state";
import App from "./App";

// Right-click menus are for text fields only; elsewhere the app behaves like a native window.
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest("input, textarea, [contenteditable], .md, .log, .code")) e.preventDefault();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <IconSprite />
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
