export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { type: "code"; lang: string; code: string; unclosed?: boolean }
  | { type: "blockquote"; lines: string[] }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" }
  | { type: "paragraph"; text: string };

export type InlineToken =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; text: string }
  | { type: "em"; text: string }
  | { type: "strike"; text: string }
  | { type: "link"; label: string; href: string };

/** Strictly allow only http(s):// links — blocks javascript:, data:, vbscript:, file:, etc. */
export function sanitizeMarkdownHref(rawHref: string): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol === "https:" || u.protocol === "http:") {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes("|") || !t.includes("-")) return false;
  return /^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(t);
}

function splitTableRow(line: string): string[] {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split("|").map((c) => c.trim());
}

/**
 * Parse Markdown into structured blocks, safely handling unclosed code fences
 * during live token streaming.
 */
export function parseMarkdownBlocks(raw: string): MarkdownBlock[] {
  const text = raw.replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (handles unclosed fences mid-stream)
    const fenceMatch = /^(`{3,}|~{3,})\s*([A-Za-z0-9_+.#-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = fenceMatch[2] || "";
      const codeLines: string[] = [];
      i += 1;
      let closed = false;
      while (i < lines.length) {
        const closeLine = lines[i].trim();
        if (
          closeLine.length >= fenceLen &&
          [...closeLine].every((ch) => ch === fenceChar)
        ) {
          closed = true;
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push({
        type: "code",
        lang,
        code: codeLines.join("\n"),
        ...(!closed ? { unclosed: true } : {})
      });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headMatch = /^(#{1,4})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headMatch) {
      blocks.push({
        type: "heading",
        level: headMatch[1].length as 1 | 2 | 3 | 4,
        text: headMatch[2]
      });
      i += 1;
      continue;
    }

    // Table (header row + separator row)
    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|") && !/^(`{3,}|~{3,})/.test(lines[i].trim())) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const qLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: qLines });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = /^[-*+]\s+(.+)$/.exec(trimmed);
    const olMatch = /^\d+[.)]\s+(.+)$/.exec(trimmed);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const m = ordered ? /^\d+[.)]\s+(.+)$/.exec(cur) : /^[-*+]\s+(.+)$/.exec(cur);
        if (!m) break;
        items.push(m[1]);
        i += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Paragraph (collect consecutive plain lines until next block boundary)
    const pLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const ct = cur.trim();
      if (
        !ct ||
        /^(`{3,}|~{3,})/.test(ct) ||
        /^(#{1,4})\s+/.test(ct) ||
        /^>\s?/.test(ct) ||
        /^[-*+]\s+/.test(ct) ||
        /^\d+[.)]\s+/.test(ct) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(ct) ||
        (ct.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      pLines.push(cur);
      i += 1;
    }
    if (pLines.length > 0) {
      blocks.push({ type: "paragraph", text: pLines.join("\n") });
    } else {
      i += 1;
    }
  }

  return blocks;
}

/**
 * Parse inline markdown formatting (inline code, links, bold, italic, strikethrough)
 * into flat safe tokens with zero raw HTML injection.
 */
export function parseInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ type: "text", text: text.slice(lastIdx, match.index) });
    }
    if (match[1]) {
      tokens.push({ type: "code", text: match[1].slice(1, -1) });
    } else if (match[2]) {
      const safeHref = sanitizeMarkdownHref(match[4]);
      if (safeHref) {
        tokens.push({ type: "link", label: match[3], href: safeHref });
      } else {
        tokens.push({ type: "text", text: match[3] });
      }
    } else if (match[5]) {
      tokens.push({ type: "strong", text: match[6] });
    } else if (match[7]) {
      tokens.push({ type: "strike", text: match[8] });
    } else if (match[9]) {
      tokens.push({ type: "em", text: match[10] });
    }
    lastIdx = pattern.lastIndex;
  }

  if (lastIdx < text.length) {
    tokens.push({ type: "text", text: text.slice(lastIdx) });
  }
  return tokens;
}
