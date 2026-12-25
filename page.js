// The device picker, and links to the newest files.
const tabs = [...document.querySelectorAll("[role=tab]")];
const strip = document.querySelector(".tabs");

function show(tab, focus) {
  tabs.forEach((t, i) => {
    const on = t === tab;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).classList.toggle("on", on);
    if (on) strip.style.setProperty("--at", i);
  });
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => show(tab));
  tab.addEventListener("keydown", (e) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(tabs[(to + tabs.length) % tabs.length], true);
  });
});

const ua = navigator.userAgent;
const device = /Android/.test(ua) ? "android" : /Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua) ? "mac" : /Linux|X11/.test(ua) ? "linux" : "windows";
show(document.getElementById("t-" + device));

// The links in the page work as they are. This moves them on when a newer version is out.
fetch("https://api.github.com/repos/akashsaladi/JobDesk/releases/latest")
  .then((r) => (r.ok ? r.json() : null))
  .then((release) => {
    if (!release) return;
    for (const link of document.querySelectorAll("[data-file]")) {
      const file = release.assets.find((a) => a.name.endsWith("_" + link.dataset.file));
      if (!file) continue;
      link.href = file.browser_download_url;
      const size = link.querySelector(".size");
      if (size) size.textContent = Math.round(file.size / 1e6) + " MB";
    }
    document.getElementById("version").textContent = " in " + release.tag_name.replace("v", "");
  })
  .catch(() => {});

// Sharing: the phone's own share menu on a phone, a copied message or WhatsApp on a computer.
// The WhatsApp link in index.html has the same message.
const invite = "Try Job Desk! It finds jobs, shows how well they fit and makes a resume for each one. It's free.";
const address = document.querySelector("link[rel=canonical]").href;
const copy = document.querySelector(".copy"), send = document.querySelector(".send");
if (navigator.share && matchMedia("(pointer: coarse)").matches) {
  send.hidden = false;
  document.querySelector(".whatsapp").hidden = true;
  send.addEventListener("click", () => {
    navigator.share({ title: "Job Desk", text: invite, url: address }).catch(() => {});
  });
} else if (navigator.clipboard) {
  const say = copy.querySelector(".say");
  let back;
  copy.hidden = false;
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(invite + " " + address); say.textContent = "Copied"; }
    catch { say.textContent = "Couldn't copy"; }
    clearTimeout(back);
    back = setTimeout(() => { say.textContent = "Copy invite"; }, 2500);
  });
}
