import type React from "react";
import { copyText } from "../engine/clipboard";
import { useMemo, useState } from "react";
import { detectSyntaxLang, tokenizeCode, type SyntaxLang } from "../engine/syntax";

interface RfsCodeBlockProps {
  code: string;
  lang?: SyntaxLang | "auto";
  hint?: string;
  heading?: string;
  showCopy?: boolean;
  inline?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function RfsCodeBlock({
  code,
  lang = "auto",
  hint,
  heading,
  showCopy = true,
  inline = false,
  className = "",
  style
}: RfsCodeBlockProps) {
  const [message, setMessage] = useState("");
  const resolvedLang: SyntaxLang = useMemo(
    () => (lang === "auto" ? detectSyntaxLang(code, hint) : lang),
    [code, lang, hint]
  );

  const lines = useMemo(() => tokenizeCode(code, resolvedLang), [code, resolvedLang]);

  const content = lines.map((tokens, lineIdx) => (
    <span key={lineIdx}>
      {tokens.map((tok, tokIdx) =>
        tok.role === "plain" ? (
          tok.text
        ) : (
          <span key={tokIdx} className={`rfs-tok-${tok.role}`}>
            {tok.text}
          </span>
        )
      )}
      {lineIdx < lines.length - 1 ? "\n" : null}
    </span>
  ));

  if (inline) {
    return (
      <div className={`rfs-code-inline mono ${className}`.trim()} style={style}>
        {content}
      </div>
    );
  }

  return (
    <div className="rfs-code-card">
      <div className="rfs-code-head">
        <span className="rfs-code-head-meta">{heading || (resolvedLang === "plain" ? "Text" : resolvedLang)}</span>
        {showCopy && (
          <button type="button" className="rfs-btn rfs-btn-sm" onClick={async () => {
            setMessage(await copyText(code) ? "Copied" : "Copy failed");
            window.setTimeout(() => setMessage(""), 2200);
          }} aria-live="polite">{message || "Copy"}</button>
        )}
      </div>
      <pre className={`rfs-code-pre mono ${className}`.trim()} style={style} tabIndex={0}
        aria-label={`${heading || resolvedLang} code`} role="region">
        <code>{content}</code>
      </pre>
    </div>
  );
}
