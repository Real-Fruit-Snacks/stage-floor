/** A room outside the viewport needs no animation frames. In reduced motion
 * mode redraw on input, data or size changes without a continuous clock. */
export function watchCanvas(canvas: HTMLCanvasElement, frame: (now: number, still: boolean) => void, fps = 60) {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false;
  let previous = -Infinity;
  let raf = 0;
  const step = (now: number) => {
    raf = 0;
    if (!visible || document.hidden) return;
    if (now - previous >= 1000 / fps - 1 || preference.matches) {
      previous = now;
      frame(now, preference.matches);
    }
    if (!preference.matches) raf = requestAnimationFrame(step);
  };
  const refresh = () => {
    previous = -Infinity;
    if (raf) cancelAnimationFrame(raf);
    raf = visible && !document.hidden ? requestAnimationFrame(step) : 0;
  };
  const repaint = () => {
    if (preference.matches && visible && !document.hidden && !raf) raf = requestAnimationFrame(step);
  };
  // The sky follows the hour, also when nothing else changes.
  const minute = setInterval(repaint, 60_000);
  const viewport = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  });
  const size = new ResizeObserver(repaint);
  size.observe(canvas);
  viewport.observe(canvas);
  document.addEventListener("visibilitychange", refresh);
  preference.addEventListener("change", refresh);
  return {
    repaint,
    dispose() {
      clearInterval(minute);
      viewport.disconnect();
      size.disconnect();
      preference.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      cancelAnimationFrame(raf);
      visible = false;
    }
  };
}
