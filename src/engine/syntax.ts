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
    const rest = line.slice(i);
    const numOrLit = rest.match(/^(?:(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
    if (numOrLit) {
      pushToken(out, "num", numOrLit[0]);
      i += numOrLit[0].length;
      continue;
    }
    pushToken(out, "plain", ch);
    i += 1;
  }
  return out;
}

function tokenizeTomlLine(line: string): CodeToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return [{ role: "com", text: line }];

  // Support both [table] and [[array_of_tables]] with optional trailing # comment
  const tableHeader = line.match(/^(\s*\[{1,2}[^\]]+\]{1,2})(\s*(?:#.*)?)$/);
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
      const rest = rhs.slice(i);
      const lit = rest.match(/^(?:(?:true|false)\b|-?\d+(?:\.\d+)?)/);
      if (lit) {
        pushToken(out, "num", lit[0]);
        i += lit[0].length;
        continue;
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

function tokenizeShellLine(line: string): CodeToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return [{ role: "com", text: line }];

  const out: CodeToken[] = [];
  const re =
    /("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*')|(\b(?:ok|passed|PASS|succeeded)\b|\[(?:ok|0)\])|(\b(?:FAIL|failed|error|Error|denied)\b|\[(?:x|!)\])|((?:^|\s)--?[a-zA-Z0-9_-]+)|((?:^|\s)\$\s+[a-zA-Z0-9_.-]+)|(\b(?:git|pnpm|npm|npx|cargo|sqlx|node|python|docker|gh|curl|adb|tauri)\b)|(&&|\|\||[|;])|(\b\d+(?:\.\d+)?(?:ms|s|px|%|KB|MB|MiB)?\b)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) pushToken(out, "plain", line.slice(last, m.index));
    if (m[1]) pushToken(out, "str", m[1]);
    else if (m[2]) pushToken(out, "add", m[2]);
    else if (m[3]) pushToken(out, "del", m[3]);
    else if (m[4]) pushToken(out, "kw", m[4]);
    else if (m[5]) pushToken(out, "fn", m[5]);
    else if (m[6]) pushToken(out, "fn", m[6]);
    else if (m[7]) pushToken(out, "punc", m[7]);
    else if (m[8]) pushToken(out, "num", m[8]);
    last = re.lastIndex;
  }
  if (last < line.length) pushToken(out, "plain", line.slice(last));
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
  // TOML table/array-of-tables headers must be checked before JSON `[`
  if (/^\[{1,2}[a-zA-Z0-9_.-]+\]{1,2}\s*(?:#.*)?$/m.test(trimmed)) return "toml";
  if (trimmed.startsWith("{") || /^\[\s*(?:[\[{"\d]|true\b|false\b|null\b|\])/.test(trimmed)) return "json";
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
