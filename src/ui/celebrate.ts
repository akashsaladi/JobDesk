// Small celebrations. Confetti is a 1.4 s burst on a canvas that is removed after,
// so nothing keeps running. The star request is asked once, ever.
import { openUrl } from "@tauri-apps/plugin-opener";
import { notify } from "./notify";
import { store } from "../state";

export function confetti(x: number, y: number) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.createElement("canvas");
  c.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:90";
  c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
  document.body.appendChild(c);
  const g = c.getContext("2d")!; g.scale(devicePixelRatio, devicePixelRatio);
  const colors = ["#1E5F74", "#4FA3B8", "#F0A847", "#5CC48D", "#E57C98", "#7C9BE5"];
  const bits = Array.from({ length: 90 }, () => ({
    x, y, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 3, r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3, w: 5 + Math.random() * 5, h: 3 + Math.random() * 4, c: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  const frame = (t: number) => {
    const k = (t - t0) / 1400;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) {
      b.vy += 0.28; b.x += b.vx; b.y += b.vy; b.r += b.vr; b.vx *= 0.99;
      g.save(); g.globalAlpha = Math.max(0, 1 - k); g.translate(b.x, b.y); g.rotate(b.r); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
    }
    if (k < 1) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}

export function askForStarOnce() {
  if (store.get("askedStar", false)) return;
  store.set("askedStar", true);
  setTimeout(() => notify({
    type: "info", title: "Is Job Desk helping?", desc: "A star on GitHub helps other job seekers find it. Free, and asked only once.", dur: 15000,
    actions: [{ label: "Star on GitHub", primary: true, run: () => openUrl("https://github.com/akashsaladi/JobDesk") }, { label: "No thanks" }],
  }), 1800);
}
