const splash = document.getElementById("startup-splash");
const app = document.getElementById("root");
const duration = 5000;

// Time the splash independently of React and the engine, which start behind it.
requestAnimationFrame(() => {
  const revealApp = () => {
    window.clearTimeout(fallback);
    splash.remove();
    app.inert = false;
  };

  // The animation clock starts when WebView can paint, even on a cold launch.
  const fallback = window.setTimeout(revealApp, duration + 3000);
  splash.addEventListener("animationend", (event) => {
    if (event.target === splash) revealApp();
  });
  splash.style.setProperty("--startup-duration", `${duration}ms`);
  splash.classList.add("is-running");
});
