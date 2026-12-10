import { Fragment, useMemo, useState } from "react";
import { isTauriDesktop, openExternalUrl } from "../engine/desktop-bridge";
import { parseInlineMarkdown, parseMarkdownBlocks } from "../engine/markdown";
import type { SyntaxLang } from "../engine/syntax";
import { RfsCodeBlock } from "./RfsCodeBlock";

interface Props {
  text: string;
  streaming?: boolean;
  compact?: boolean;
}

function normalizeFenceLang(raw: string): SyntaxLang | undefined {
  const l = raw.trim().toLowerCase();
  if (!l) return undefined;
  if (l === "json" || l === "jsonc") return "json";
  if (l === "toml") return "toml";
  if (l === "md" || l === "markdown") return "markdown";
  if (l === "diff" || l === "patch") return "diff";
  if (l === "sh" || l === "bash" || l === "zsh" || l === "shell" || l === "ps1" || l === "powershell") return "shell";
  return "plain";
}

function InlineRuns({ text }: { text: string }) {
  const tokens = useMemo(() => parseInlineMarkdown(text), [text]);
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.type === "code") {
          return (
            <code key={i} className="rfs-md-code">
              {tok.text}
            </code>
          );
        }
        if (tok.type === "strong") {
          return <strong key={i}>{tok.text}</strong>;
        }
        if (tok.type === "em") {
          return <em key={i}>{tok.text}</em>;
        }
        if (tok.type === "strike") {
          return <del key={i}>{tok.text}</del>;
        }
        if (tok.type === "link") {
          return (
            <a
              key={i}
              href={tok.href}
              target="_blank"
              rel="noopener noreferrer"
              className="rfs-md-link"
              onClick={(e) => {
                if (isTauriDesktop()) {
                  e.preventDefault();
                  void openExternalUrl(tok.href);
                }
              }}
            >
              {tok.label}
            </a>
          );
        }
        return <Fragment key={i}>{tok.text}</Fragment>;
      })}
    </>
  );
}

function CopyableCodeBlock({ code, lang, unclosed }: { code: string; lang: string; unclosed?: boolean }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="rfs-md-codewrap">
      <div className="rfs-md-codehead">
        <span className="mono mute" style={{ fontSize: 10 }}>
          {lang || "code"}
          {unclosed ? " · streaming..." : ""}
        </span>
        <button
          type="button"
          className="rfs-btn rfs-btn-outline"
          style={{ padding: "1px 7px", fontSize: 10, height: 22 }}
          onClick={() => void handleCopy()}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <RfsCodeBlock
        code={code}
        lang={normalizeFenceLang(lang)}
        style={{
          border: 0,
          borderLeft: 0,
          borderRadius: 0,
          margin: 0,
          fontSize: 11.5
        }}
      />
    </div>
  );
}

export function RfsMarkdown({ text, streaming = false, compact = false }: Props) {
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text]);
  if (blocks.length === 0) {
    return streaming ? <span className="rfs-stream-caret" aria-hidden="true" /> : null;
  }

  return (
    <div className={`rfs-md ${compact ? "is-compact" : ""}`}>
      {blocks.map((block, idx) => {
        const isLast = idx === blocks.length - 1;
        if (block.type === "heading") {
          const Tag = block.level === 1 ? "h3" : block.level === 2 ? "h4" : "h5";
          return (
            <Tag key={idx} className={`rfs-md-h rfs-md-h${block.level}`}>
              <InlineRuns text={block.text} />
              {streaming && isLast && <span className="rfs-stream-caret" aria-hidden="true" />}
            </Tag>
          );
        }
        if (block.type === "code") {
          return <CopyableCodeBlock key={idx} code={block.code} lang={block.lang} unclosed={block.unclosed} />;
        }
        if (block.type === "blockquote") {
          return (
            <blockquote key={idx} className="rfs-md-quote">
              {block.lines.map((l, li) => (
                <div key={li}>
                  <InlineRuns text={l} />
                </div>
              ))}
            </blockquote>
          );
        }
        if (block.type === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag key={idx} className="rfs-md-list">
              {block.items.map((item, ii) => (
                <li key={ii}>
                  <InlineRuns text={item} />
                  {streaming && isLast && ii === block.items.length - 1 && (
                    <span className="rfs-stream-caret" aria-hidden="true" />
                  )}
                </li>
              ))}
            </ListTag>
          );
        }
        if (block.type === "table") {
          return (
            <div key={idx} className="rfs-md-table-wrap">
              <table className="rfs-md-table">
                <thead>
                  <tr>
                    {block.headers.map((h, hi) => (
                      <th key={hi}>
                        <InlineRuns text={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr key={ri}>
                      {block.headers.map((_, ci) => (
                        <td key={ci}>
                          <InlineRuns text={row[ci] ?? ""} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === "hr") {
          return <hr key={idx} className="rfs-md-hr" />;
        }
        return (
          <p key={idx} className="rfs-md-p">
            <InlineRuns text={block.text} />
            {streaming && isLast && <span className="rfs-stream-caret" aria-hidden="true" />}
          </p>
        );
      })}
    </div>
  );
}
