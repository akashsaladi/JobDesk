// Runs inside the hidden Haveloc window when a job's address ended on another of its pages.
// Opens the job the way a press on its row does: the page changes, the site isn't loaded again.
// It presses nothing. TO is filled in with the job's address.
(() => {
  window.__jdFrom = performance.now();
  history.pushState({ idx: ((history.state || {}).idx || 0) + 1, key: "jobdesk", usr: null }, "", __TO__);
  dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  return 1;
})()
