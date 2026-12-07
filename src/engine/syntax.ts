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

function tokenizeJsonLine(line: string): CodeToken[] {
  const out: CodeToken[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|(\b(?:true|false|null)\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) pushToken(out, "plain", line.slice(last, m.index));
    if (m[1]) {
      if (m[2]) {
        pushToken(out, "kw", m[1]);
        pushToken(out, "punc", m[2]);
      } else {
        pushToken(out, "str", m[1]);
      }
    } else if (m[3] || m[4]) {
      pushToken(out, "num", m[0]);
    } else if (m[5]) {
      pushToken(out, "punc", m[5]);
    }
    last = re.lastIndex;
  }
  if (last < line.length) pushToken(out, "plain", line.slice(last));
  return out;
}

function tokenizeTomlLine(line: string): CodeToken[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) return [{ role: "com", text: line }];
  if (/^\s*\[[^\]]+\]\s*$/.test(line)) return [{ role: "fn", text: line }];

  const eqIdx = line.indexOf("=");
  if (eqIdx > 0) {
    const out: CodeToken[] = [];
    pushToken(out, "kw", line.slice(0, eqIdx));
    pushToken(out, "punc", "=");
    const rhs = line.slice(eqIdx + 1);
    const re = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#.*$)|(\b(?:true|false)\b|-?\d+(?:\.\d+)?)|([[\],{}])/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(rhs)) !== null) {
      if (m.index > last) pushToken(out, "plain", rhs.slice(last, m.index));
      if (m[1]) pushToken(out, "str", m[1]);
      else if (m[2]) pushToken(out, "com", m[2]);
      else if (m[3]) pushToken(out, "num", m[3]);
      else if (m[4]) pushToken(out, "punc", m[4]);
      last = re.lastIndex;
    }
    if (last < rhs.length) pushToken(out, "plain", rhs.slice(last));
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
  if (line.startsWith("+++") || line.startsWith("---")) return [{ role: "com", text: line }];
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
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b(?:ok|passed|PASS|succeeded)\b|\[(?:ok|0)\])|(\b(?:FAIL|failed|error|Error|denied)\b|\[(?:x|!)\])|((?:^|\s)--?[a-zA-Z0-9_-]+)|((?:^|\s)\$\s+[a-zA-Z0-9_.-]+)|(\b(?:git|pnpm|npm|npx|cargo|sqlx|node|python|docker|gh|curl|adb|tauri)\b)|(&&|\|\||[|;])|(\b\d+(?:\.\d+)?(?:ms|s|px|%|KB|MB|MiB)?\b)/g;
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
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  if (/^\[[a-zA-Z0-9_.-]+\]/m.test(trimmed)) return "toml";
  if (/^(?:[+-]\s|@@\s)/m.test(trimmed)) return "diff";
  if (/^#{1,6}\s/m.test(trimmed)) return "markdown";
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
