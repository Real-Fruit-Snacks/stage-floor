export interface ShortcutContext {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  inEditable: boolean;
  modalOpen: boolean;
}

export type ShortcutAction =
  | { type: "palette" }
  | { type: "capture" }
  | { type: "approve-top-gate" }
  | { type: "focus-bay"; index: number }
  | null;

/** Pure global keyboard shortcut resolver (tested directly to prevent approval/tab-switch regressions). */
export function resolveGlobalShortcut(ctx: ShortcutContext): ShortcutAction {
  if ((ctx.ctrlKey || ctx.metaKey) && ctx.key.toLowerCase() === "k") {
    return { type: "palette" };
  }
  if ((ctx.ctrlKey || ctx.metaKey) && ctx.shiftKey && ctx.code === "Space") {
    return { type: "capture" };
  }
  if (ctx.inEditable || ctx.modalOpen) {
    return null;
  }
  if (ctx.altKey && ctx.key === "Enter" && !ctx.ctrlKey && !ctx.metaKey) {
    return { type: "approve-top-gate" };
  }
  if (!ctx.ctrlKey && !ctx.metaKey && !ctx.altKey && ctx.key >= "1" && ctx.key <= "9") {
    return { type: "focus-bay", index: Number(ctx.key) - 1 };
  }
  return null;
}

/** Computes new lines to append to xterm using a monotonic total counter so rolling 400-line caps never freeze output. */
export function getPendingPtyLines(
  ptyLog: string[],
  ptyTotal: number,
  lastSeenTotal: number
): { lines: string[]; nextSeenTotal: number } {
  const effectiveTotal = Math.max(ptyTotal, ptyLog.length);
  if (effectiveTotal <= lastSeenTotal) {
    return { lines: [], nextSeenTotal: lastSeenTotal };
  }
  const delta = Math.min(effectiveTotal - lastSeenTotal, ptyLog.length);
  return {
    lines: ptyLog.slice(ptyLog.length - delta),
    nextSeenTotal: effectiveTotal
  };
}
