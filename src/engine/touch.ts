import type React from "react";

export interface LongPressPosition {
  clientX: number;
  clientY: number;
}

/**
 * Lightweight touch long-press helper for mobile action sheets.
 * Cancels cleanly if the finger moves more than 10px so vertical scrolling is never hijacked.
 */
export function createLongPressProps(
  onLongPress: (pos: LongPressPosition) => void,
  delayMs = 520
): {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
  onTouchCancel: () => void;
} {
  let timer: number | null = null;
  let startX = 0;
  let startY = 0;

  const clear = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  return {
    onTouchStart: (e) => {
      if (e.touches.length !== 1) {
        clear();
        return;
      }
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      clear();
      timer = window.setTimeout(() => {
        timer = null;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          try {
            navigator.vibrate(14);
          } catch {
            /* ignore unsupported haptics */
          }
        }
        onLongPress({ clientX: startX, clientY: startY });
      }, delayMs);
    },
    onTouchMove: (e) => {
      if (timer === null || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
        clear();
      }
    },
    onTouchEnd: clear,
    onTouchCancel: clear
  };
}
