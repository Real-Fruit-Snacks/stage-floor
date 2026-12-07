import type React from "react";
import { useMemo } from "react";
import { detectSyntaxLang, tokenizeCode, type SyntaxLang } from "../engine/syntax";

interface RfsCodeBlockProps {
  code: string;
  lang?: SyntaxLang | "auto";
  hint?: string;
  inline?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function RfsCodeBlock({
  code,
  lang = "auto",
  hint,
  inline = false,
  className = "",
  style
}: RfsCodeBlockProps) {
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
    <pre className={`rfs-code-pre mono ${className}`.trim()} style={style}>
      <code>{content}</code>
    </pre>
  );
}
