// Pinch to zoom. Windows precision touchpads send a pinch as a wheel event with
// ctrlKey set, the same as turning a mouse wheel with Ctrl held, so both work.
// The listener can't be passive: it has to stop the webview zooming the whole page.
export function onPinch(el: HTMLElement, cb: (factor: number, x: number, y: number) => void) {
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const d = Math.max(-25, Math.min(25, px)); // a mouse notch is ~100, a pinch frame ~1-10
    const r = el.getBoundingClientRect();
    cb(Math.exp(-d * 0.01), e.clientX - r.left, e.clientY - r.top);
  };
  el.addEventListener("wheel", wheel, { passive: false });
  return () => el.removeEventListener("wheel", wheel);
}
