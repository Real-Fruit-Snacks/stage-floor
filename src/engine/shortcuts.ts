export interface ShortcutContext {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  inEditable: boolean;
  modalOpen: boolean;
  paletteOpen?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

export type ShortcutAction =
  | { type: "palette" }
  | { type: "approve-top-gate" }
  | { type: "focus-bay"; index: number }
  | null;

/** Pure global keyboard shortcut resolver (tested directly to prevent approval/tab-switch/modal-stacking regressions). */
export function resolveGlobalShortcut(ctx: ShortcutContext): ShortcutAction {
  // A held key must never approve the next request or toggle the palette twice.
  if (ctx.repeat || ctx.isComposing) return null;
  if ((ctx.ctrlKey || ctx.metaKey) && ctx.key.toLowerCase() === "k") {
    if (ctx.modalOpen && !ctx.paletteOpen) return null;
    return { type: "palette" };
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

/** Strips ANSI/VT100 escape sequences (CSI, OSC, SS3, 2-byte ESC) and parses xterm input chunks into buffer edits and submitted commands. */
export function processTerminalChunk(
  currentBuf: string,
  chunk: string
): { nextBuf: string; submitted: string[]; echo: string } {
  // Remove CSI (\x1b[...), OSC (\x1b]...), SS3 (\x1bO.), and 2-byte ESC sequences before character handling
  const clean = chunk
    // eslint-disable-next-line no-control-regex -- terminal input really holds ESC and BEL
    .replace(/\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|O[A-Za-z]|.)/g, "")
    .replace(/\r\n/g, "\n");
  let buf = currentBuf;
  const submitted: string[] = [];
  let echo = "";

  for (const ch of clean) {
    if (ch === "\r" || ch === "\n") {
      const trimmed = buf.trim();
      if (trimmed) submitted.push(trimmed);
      buf = "";
    } else if (ch === "\x7f" || ch === "\b") {
      if (buf.length > 0) {
        buf = buf.slice(0, -1);
        if (submitted.length === 0) echo += "\b \b";
      }
    } else if (ch >= " ") {
      buf += ch;
      if (submitted.length === 0) echo += ch;
    }
  }

  return { nextBuf: buf, submitted, echo };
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
