import type { Terminal } from "@xterm/xterm";

/**
 * Scrolls the terminal with one finger. xterm did this itself until version 6.
 * Returns a function that removes the listeners.
 */
export function scrollByTouch(term: Terminal, host: HTMLElement): () => void {
  let finger = -1;
  let lastY = 0;
  let rows = 0;

  const onTouchMove = (ev: TouchEvent) => {
    // Leave pinching to the browser, the scrollbar to xterm, and mouse mode to the program that asked for it.
    const onScrollbar = (ev.target as Element).closest(".scrollbar");
    if (ev.touches.length !== 1 || onScrollbar || term.modes.mouseTrackingMode !== "none") {
      finger = -1;
      return;
    }
    const { identifier, pageY } = ev.touches[0];
    if (identifier !== finger) {
      finger = identifier;
      lastY = pageY;
      rows = 0;
      return;
    }
    const rowHeight = (host.querySelector(".xterm-screen")?.clientHeight ?? 0) / term.rows;
    if (pageY === lastY || !rowHeight) return;
    const up = pageY > lastY;
    const { viewportY, baseY } = term.buffer.active;
    // At either end the page scrolls instead.
    if (up ? viewportY > 0 : viewportY < baseY) {
      if (ev.cancelable) ev.preventDefault();
      rows += (lastY - pageY) / rowHeight;
      const whole = Math.trunc(rows);
      rows -= whole;
      term.scrollLines(whole);
    } else {
      rows = 0;
    }
    lastY = pageY;
  };
  const onTouchStart = (ev: TouchEvent) => {
    finger = -1;
    onTouchMove(ev);
  };

  host.addEventListener("touchstart", onTouchStart, { passive: true });
  host.addEventListener("touchmove", onTouchMove, { passive: false });
  return () => {
    host.removeEventListener("touchstart", onTouchStart);
    host.removeEventListener("touchmove", onTouchMove);
  };
}
