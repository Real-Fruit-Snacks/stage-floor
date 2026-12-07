export interface ComposerTrigger {
  kind: "slash" | "mention";
  start: number;
  end: number;
  query: string;
}

/** Detect an active `/skill` or `@file` token immediately preceding the caret. */
export function detectComposerTrigger(text: string, cursorPos: number): ComposerTrigger | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, text.length));
  const before = text.slice(0, safeCursor);
  const mentionMatch = before.match(/(^|\s)@([^\s@]*)$/);
  if (mentionMatch) {
    const query = mentionMatch[2] ?? "";
    return {
      kind: "mention",
      start: safeCursor - query.length - 1,
      end: safeCursor,
      query
    };
  }
  const slashMatch = before.match(/(^|\s)\/([^\s/@]*)$/);
  if (slashMatch) {
    const query = slashMatch[2] ?? "";
    return {
      kind: "slash",
      start: safeCursor - query.length - 1,
      end: safeCursor,
      query
    };
  }
  return null;
}

/** Splice a completed `/skill` or `@file` mention into the composer text cleanly. */
export function applyComposerCompletion(
  text: string,
  trigger: ComposerTrigger,
  insertText: string
): { nextText: string; nextCursor: number } {
  const prefix = text.slice(0, trigger.start);
  const suffix = text.slice(trigger.end);
  const trailingSpace = suffix.startsWith(" ") ? "" : " ";
  const nextText = `${prefix}${insertText}${trailingSpace}${suffix}`;
  const nextCursor = prefix.length + insertText.length + trailingSpace.length;
  return { nextText, nextCursor };
}
