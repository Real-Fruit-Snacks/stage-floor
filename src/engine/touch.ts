import { useEffect, useRef } from "react";
import type React from "react";

export interface LongPressPosition {
  clientX: number;
  clientY: number;
  /** What the finger is on. */
  currentTarget: EventTarget | null;
}

export interface LongPressHandlers {
  onTouchStart: (e: React.TouchEvent) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: (e: React.TouchEvent) => void;
  onTouchCancel: () => void;
  onClickCapture: (e: React.MouseEvent) => void;
}

export interface LongPressController {
  bind: (onLongPress: (pos: LongPressPosition) => void) => LongPressHandlers;
  cancel: () => void;
  shouldSuppressClick: () => boolean;
}

/**
 * Pure, ref-backed long-press controller shared across renders so React state updates
 * mid-press never orphan pending timers, and ghost synthetic clicks after finger-up
 * are suppressed cleanly.
 */
export function createLongPressController(delayMs = 520): LongPressController {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let startX = 0;
  let startY = 0;
  let fired = false;
  let suppressClickUntil = 0;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const cancel = () => {
    clearTimer();
    fired = false;
  };

  const shouldSuppressClick = () => Date.now() < suppressClickUntil;

  return {
    cancel,
    shouldSuppressClick,
    bind: (onLongPress) => ({
      onTouchStart: (e) => {
        if (e.touches.length !== 1) {
          cancel();
          return;
        }
        const t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;
        const { currentTarget } = e;
        fired = false;
        suppressClickUntil = 0;
        clearTimer();
        timer = setTimeout(() => {
          timer = null;
          fired = true;
          suppressClickUntil = Date.now() + 500;
          if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            try {
              navigator.vibrate(14);
            } catch {
              /* ignore unsupported haptics */
            }
          }
          onLongPress({ clientX: startX, clientY: startY, currentTarget });
        }, delayMs);
      },
      onTouchMove: (e) => {
        if (timer === null || e.touches.length !== 1) return;
        const t = e.touches[0];
        if (Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
          clearTimer();
        }
      },
      onTouchEnd: (e) => {
        clearTimer();
        if (fired) {
          fired = false;
          suppressClickUntil = Date.now() + 500;
          if (typeof e?.preventDefault === "function") {
            e.preventDefault();
          }
        }
      },
      onTouchCancel: () => {
        cancel();
      },
      onClickCapture: (e) => {
        if (Date.now() < suppressClickUntil) {
          suppressClickUntil = 0;
          if (typeof e?.preventDefault === "function") e.preventDefault();
          if (typeof e?.stopPropagation === "function") e.stopPropagation();
        }
      }
    })
  };
}

/**
 * React hook returning a stable ref-backed long-press controller that automatically
 * cancels any pending timer on unmount and survives re-renders during a 520ms hold.
 */
export function useLongPressController(delayMs = 520): LongPressController {
  const ref = useRef<LongPressController | null>(null);
  if (!ref.current) {
    ref.current = createLongPressController(delayMs);
  }
  useEffect(() => {
    const ctrl = ref.current;
    return () => ctrl?.cancel();
  }, []);
  return ref.current;
}
