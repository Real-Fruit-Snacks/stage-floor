export type SyntaxLang = "json" | "toml" | "markdown" | "diff" | "shell" | "plain";
export type TokenRole = "plain" | "kw" | "fn" | "str" | "num" | "com" | "add" | "del" | "punc";

export interface CodeToken {
  role: TokenRole;
  text: string;
}

function pushToken(out: CodeToken[], role: TokenRole, text: string) {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && prev.role === role) {
    prev.text += text;
  } else {
    out.push({ role, text });
  }
}

/** Linear-time scan for a quoted string literal starting at `start` (immune to ReDoS). */
function scanQuotedString(line: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "\\" && quote === '"') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    i += 1;
  }
  return -1;
}

function tokenizeJsonLine(line: string): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '"') {
      const end = scanQuotedString(line, i, '"');
      if (end !== -1) {
        const str = line.slice(i, end);
        let j = end;
        while (j < line.length && (line[j] === " " || line[j] === "\t")) j += 1;
        if (line[j] === ":") {
          pushToken(out, "kw", str);
          pushToken(out, "punc", line.slice(end, j + 1));
          i = j + 1;
        } else {
          pushToken(out, "str", str);
          i = end;
        }
        continue;
      }
      pushToken(out, "plain", line.slice(i));
      break;
    }
    if (ch === "{" || ch === "}" || ch === "[" || ch === "]" || ch === "," || ch === ":") {
      pushToken(out, "punc", ch);
      i += 1;
      continue;
    }
    const atWordBoundary = i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]);
    if (atWordBoundary) {
      const rest = line.slice(i);
      const numOrLit = rest.match(/^(?:(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/);
      if (numOrLit) {
        pushToken(out, "num", numOrLit[0]);
        i += numOrLit[0].length;
        continue;
      }
    }
    pushToken(out, "plain", ch);
    i += 1;
  }
  return out;
}

function tokenizeTomlLine(line: string): CodeToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return [{ role: "com", text: line }];

  // Support both [table] and [[array_of_tables]] with symmetric brackets and optional trailing # comment
  const tableHeader = line.match(/^(\s*(?:\[\[[A-Za-z_"][A-Za-z0-9_."'-]*\]\]|\[[A-Za-z_"][A-Za-z0-9_."'-]*\]))(\s*(?:#.*)?)$/);
  if (tableHeader) {
    const out: CodeToken[] = [{ role: "fn", text: tableHeader[1] }];
    const tail = tableHeader[2];
    if (tail) {
      const hashIdx = tail.indexOf("#");
      if (hashIdx >= 0) {
        if (hashIdx > 0) pushToken(out, "plain", tail.slice(0, hashIdx));
        pushToken(out, "com", tail.slice(hashIdx));
      } else {
        pushToken(out, "plain", tail);
      }
    }
    return out;
  }

  // Find key = value outside quotes/comments
  const keyMatch = line.match(/^(\s*[A-Za-z0-9_."'-]+\s*)(=)(.*)$/);
  if (keyMatch) {
    const out: CodeToken[] = [];
    pushToken(out, "kw", keyMatch[1]);
    pushToken(out, "punc", keyMatch[2]);
    const rhs = keyMatch[3];
    let i = 0;
    while (i < rhs.length) {
      const ch = rhs[i];
      if (ch === '"' || ch === "'") {
        const end = scanQuotedString(rhs, i, ch);
        if (end !== -1) {
          pushToken(out, "str", rhs.slice(i, end));
          i = end;
          continue;
        }
        pushToken(out, "plain", rhs.slice(i));
        break;
      }
      if (ch === "#") {
        pushToken(out, "com", rhs.slice(i));
        break;
      }
      if (ch === "[" || ch === "]" || ch === "{" || ch === "}" || ch === ",") {
        pushToken(out, "punc", ch);
        i += 1;
        continue;
      }
      const atWordBoundary = i === 0 || !/[A-Za-z0-9_]/.test(rhs[i - 1]);
      if (atWordBoundary) {
        const rest = rhs.slice(i);
        const lit = rest.match(/^(?:(?:true|false)\b|-?\d+(?:\.\d+)?\b)/);
        if (lit) {
          pushToken(out, "num", lit[0]);
          i += lit[0].length;
          continue;
        }
      }
      pushToken(out, "plain", ch);
      i += 1;
    }
    return out;
  }

  return tokenizeJsonLine(line);
}

function tokenizeMarkdownLine(line: string): CodeToken[] {
  if (/^\s*#{1,6}\s/.test(line)) return [{ role: "fn", text: line }];
  if (/^\s*>/.test(line)) return [{ role: "com", text: line }];

  const out: CodeToken[] = [];
  let rest = line;
  const listPrefix = rest.match(/^(\s*(?:\d+\.|[-*])\s+)/);
  if (listPrefix) {
    pushToken(out, "kw", listPrefix[1]);
    rest = rest.slice(listPrefix[1].length);
  }

  const re = /(`[^`]+`)|(\[(?:ok|done|pass)\])|(\[(?:!|warn|gate)\])|(\[(?:x|fail|err)\])|(\[[a-z0-9_-]+\])|(\*\*[^*]+\*\*)/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest)) !== null) {
    if (m.index > last) pushToken(out, "plain", rest.slice(last, m.index));
    if (m[1]) pushToken(out, "str", m[1]);
    else if (m[2]) pushToken(out, "add", m[2]);
    else if (m[3]) pushToken(out, "fn", m[3]);
    else if (m[4]) pushToken(out, "del", m[4]);
    else if (m[5]) pushToken(out, "kw", m[5]);
    else if (m[6]) pushToken(out, "fn", m[6]);
    last = re.lastIndex;
  }
  if (last < rest.length) pushToken(out, "plain", rest.slice(last));
  return out;
}

function tokenizeDiffLine(line: string): CodeToken[] {
  if (line.startsWith("+++ ") || line.startsWith("--- ")) return [{ role: "com", text: line }];
  if (line.startsWith("@@")) return [{ role: "kw", text: line }];
  if (line.startsWith("+")) return [{ role: "add", text: line }];
  if (line.startsWith("-")) return [{ role: "del", text: line }];
  return tokenizeShellLine(line);
}

const SHELL_SEGMENT_RE =
  /(\b(?:ok|passed|PASS|succeeded)\b|\[(?:ok|0)\])|(\b(?:FAIL|failed|error|Error|denied)\b|\[(?:x|!)\])|((?:^|\s)--?[a-zA-Z0-9_-]+)|((?:^|\s)\$\s+[a-zA-Z0-9_.-]+)|(\b(?:git|pnpm|npm|npx|cargo|sqlx|node|python|docker|gh|curl|adb|tauri)\b)|(&&|\|\||[|;])|(\b\d+(?:\.\d+)?(?:ms|s|px|%|KB|MB|MiB)?\b)/g;

function tokenizeShellSegment(seg: string, out: CodeToken[]) {
  if (!seg) return;
  SHELL_SEGMENT_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = SHELL_SEGMENT_RE.exec(seg)) !== null) {
    if (m.index > last) pushToken(out, "plain", seg.slice(last, m.index));
    if (m[1]) pushToken(out, "add", m[1]);
    else if (m[2]) pushToken(out, "del", m[2]);
    else if (m[3]) pushToken(out, "kw", m[3]);
    else if (m[4]) pushToken(out, "fn", m[4]);
    else if (m[5]) pushToken(out, "fn", m[5]);
    else if (m[6]) pushToken(out, "punc", m[6]);
    else if (m[7]) pushToken(out, "num", m[7]);
    last = SHELL_SEGMENT_RE.lastIndex;
  }
  if (last < seg.length) pushToken(out, "plain", seg.slice(last));
}

function tokenizeShellLine(line: string): CodeToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return [{ role: "com", text: line }];

  const out: CodeToken[] = [];
  let i = 0;
  let segStart = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '"' || ch === "'") {
      const end = scanQuotedString(line, i, ch);
      if (end !== -1) {
        tokenizeShellSegment(line.slice(segStart, i), out);
        pushToken(out, "str", line.slice(i, end));
        i = end;
        segStart = end;
        continue;
      }
      tokenizeShellSegment(line.slice(segStart, i), out);
      pushToken(out, "plain", line.slice(i));
      return out;
    }
    i += 1;
  }
  tokenizeShellSegment(line.slice(segStart), out);
  return out;
}

export function detectSyntaxLang(code: string, hint?: string): SyntaxLang {
  const h = (hint ?? "").toLowerCase();
  if (h.endsWith(".toml") || h === "toml") return "toml";
  if (h.endsWith(".json") || h === "json") return "json";
  if (h.endsWith(".md") || h === "markdown" || h === "md") return "markdown";
  if (h === "diff" || h === "edit") return "diff";
  if (h === "shell" || h === "sh" || h === "bash") return "shell";

  const trimmed = code.trim();
  if (trimmed.startsWith("{")) return "json";
  // Anchored symmetric TOML [[array_of_tables]] header before JSON `[[` nested arrays
  if (/^\[\[\s*[a-zA-Z_][a-zA-Z0-9_.-]*\s*\]\]\s*(?:#.*)?(?:\r?\n|$)/.test(trimmed)) return "toml";
  if (/^(?:\[\s*)+(?:[{"\]]|-?\d+(?:\.\d+)?(?:\s*[,\]])|(?:true|false|null)\b)/.test(trimmed)) return "json";
  // Symmetric TOML table header paired with key = value (or anchored dotted/underscored header)
  const hasTomlTable = /^(?:\[\[[a-zA-Z_][a-zA-Z0-9_.-]*\]\]|\[[a-zA-Z_][a-zA-Z0-9_.-]*\])\s*(?:#.*)?$/m.test(trimmed);
  const hasTomlAssign = /^[a-zA-Z_][a-zA-Z0-9_.-]*\s*=\s*\S/m.test(trimmed);
  if (hasTomlTable && hasTomlAssign) return "toml";
  if (/^\[[a-zA-Z_][a-zA-Z0-9_-]*\.[a-zA-Z0-9_.-]+\]\s*(?:#.*)?(?:\r?\n|$)/.test(trimmed)) return "toml";
  // Markdown headings before diff so `# Plan\n- item` stays markdown
  if (/^#{1,6}\s/m.test(trimmed)) return "markdown";
  if (/^(?:@@\s|\+\+\+\s|---\s|[+-]\s)/m.test(trimmed)) return "diff";
  return "shell";
}

export function tokenizeCode(code: string, lang: SyntaxLang = "plain"): CodeToken[][] {
  const lines = code.split(/\r?\n/);
  if (lang === "plain") return lines.map((l) => [{ role: "plain", text: l }]);
  return lines.map((line) => {
    switch (lang) {
      case "json":
        return tokenizeJsonLine(line);
      case "toml":
        return tokenizeTomlLine(line);
      case "markdown":
        return tokenizeMarkdownLine(line);
      case "diff":
        return tokenizeDiffLine(line);
      case "shell":
        return tokenizeShellLine(line);
      default:
        return [{ role: "plain", text: line }];
    }
  });
}
