// Pinch to zoom. Windows precision touchpads send a pinch as a wheel event with
// ctrlKey set, the same as turning a mouse wheel with Ctrl held, so both work. On
// a Mac Cmd works as well. On a touch screen it is two fingers.
// The listener can't be passive: it has to stop the webview zooming the whole page.
export function onPinch(el: HTMLElement, cb: (factor: number, x: number, y: number) => void) {
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const d = Math.max(-25, Math.min(25, px)); // a mouse notch is ~100, a pinch frame ~1-10
    const r = el.getBoundingClientRect();
    cb(Math.exp(-d * 0.01), e.clientX - r.left, e.clientY - r.top);
  };
  let gap = 0;
  const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const start = (e: TouchEvent) => { gap = e.touches.length === 2 ? spread(e.touches) : 0; };
  const move = (e: TouchEvent) => {
    if (e.touches.length !== 2 || !gap) return;
    e.preventDefault();
    const now = spread(e.touches), r = el.getBoundingClientRect(), [a, b] = [e.touches[0], e.touches[1]];
    if (Math.abs(now - gap) < 2) return;
    cb(now / gap, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top);
    gap = now;
  };
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("touchstart", start, { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  return () => {
    el.removeEventListener("wheel", wheel);
    el.removeEventListener("touchstart", start);
    el.removeEventListener("touchmove", move);
  };
}
