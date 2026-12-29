// Runs in the person's own Haveloc window, before the page. Job Desk's opener plugin catches
// links to new tabs and opens them through Job Desk, which a website may not reach: they did
// nothing, and Haveloc's apply form starts with such a link.
(() => {
  // Before the plugin's own listener, which is on the window and leaves handled clicks alone.
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey) return;
    const a = e.composedPath().find((n) => n instanceof Node && n.nodeName.toUpperCase() === "A");
    if (!a || !a.href || (a.getAttribute("target") !== "_blank" && !e.ctrlKey && !e.shiftKey)) return;
    e.preventDefault();
    window.open(a.href, "_blank", "noopener");
  });
})();
