import { useEffect, useMemo, useRef, useState } from "react";
import type { LiveSkillEntry, ProjectEntryHit } from "../transport/types";
import {
  applyComposerCompletion,
  detectComposerTrigger
} from "../engine/composer-assist";

export interface AssistItem {
  id: string;
  kind: "skill" | "command" | "file" | "directory";
  insertText: string;
  label: string;
  hint?: string;
  action?: "plan" | "build" | "diff" | "terminal" | "clear";
}

const STUDIO_COMMANDS: AssistItem[] = [
  { id: "cmd-plan", kind: "command", insertText: "", label: "/plan", hint: "Switch this thread into Plan Mode", action: "plan" },
  { id: "cmd-build", kind: "command", insertText: "", label: "/build", hint: "Switch this thread back to Build Mode", action: "build" },
  { id: "cmd-diff", kind: "command", insertText: "", label: "/diff", hint: "Inspect live git diffs for this worktree", action: "diff" },
  { id: "cmd-term", kind: "command", insertText: "", label: "/terminal", hint: "Open Terminal Deck PTY for this agent", action: "terminal" },
  { id: "cmd-clear", kind: "command", insertText: "", label: "/clear", hint: "Clear composer input", action: "clear" }
];

export function useComposerAssist({
  text,
  cursorPos,
  skills,
  searchFiles,
  onRunCommand,
  onReplaceText
}: {
  text: string;
  cursorPos: number;
  skills: LiveSkillEntry[];
  searchFiles?: (query: string) => Promise<ProjectEntryHit[]>;
  onRunCommand?: (action: NonNullable<AssistItem["action"]>) => void;
  onReplaceText: (nextText: string, nextCursor: number) => void;
}) {
  const trigger = useMemo(() => detectComposerTrigger(text, cursorPos), [text, cursorPos]);
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [fileHits, setFileHits] = useState<ProjectEntryHit[]>([]);

  const triggerSig = trigger ? `${trigger.kind}:${trigger.start}:${trigger.query}` : null;
  const isOpen = Boolean(trigger && triggerSig !== dismissedAt);
  const searchFilesRef = useRef(searchFiles);
  searchFilesRef.current = searchFiles;

  useEffect(() => {
    setActiveIdx((prev) => (prev === 0 ? prev : 0));
    if (!triggerSig) setDismissedAt((prev) => (prev === null ? prev : null));
  }, [triggerSig]);

  useEffect(() => {
    if (!isOpen || trigger?.kind !== "mention" || !searchFilesRef.current) {
      setFileHits((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      const fn = searchFilesRef.current;
      if (!fn) return;
      void fn(trigger.query)
        .then((hits) => {
          if (alive) setFileHits(hits);
        })
        .catch(() => {
          if (alive) setFileHits([]);
        });
    }, 75);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [isOpen, trigger?.kind, trigger?.query]);

  const items: AssistItem[] = useMemo(() => {
    if (!isOpen || !trigger) return [];
    const q = trigger.query.toLowerCase();
    if (trigger.kind === "slash") {
      const skillItems: AssistItem[] = skills
        .filter((s) => s.enabled !== false)
        .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.description ?? "").toLowerCase().includes(q))
        .map((s) => ({
          id: `skill-${s.name}`,
          kind: "skill" as const,
          insertText: `/${s.name}`,
          label: `/${s.name}`,
          hint: s.description || (s.providers.length > 0 ? s.providers.join(", ") : "T3 Code skill")
        }));
      const cmdItems = STUDIO_COMMANDS.filter(
        (c) => !q || c.label.slice(1).includes(q) || (c.hint ?? "").toLowerCase().includes(q)
      );
      return [...skillItems, ...cmdItems].slice(0, 8);
    }
    return fileHits
      .filter((f) => !q || f.path.toLowerCase().includes(q))
      .slice(0, 8)
      .map((f) => ({
        id: `file-${f.path}`,
        kind: f.kind,
        insertText: `@${f.path}`,
        label: f.path,
        hint: f.kind === "directory" ? "dir" : "file"
      }));
  }, [isOpen, trigger, skills, fileHits]);

  const safeActiveIdx = items.length > 0 ? Math.min(activeIdx, items.length - 1) : 0;

  const selectItem = (item: AssistItem) => {
    if (!trigger) return;
    if (item.action && onRunCommand) {
      const prefix = text.slice(0, trigger.start);
      const suffix = text.slice(trigger.end);
      const cleanPrefix = prefix.endsWith(" ") && suffix.startsWith(" ") ? prefix.slice(0, -1) : prefix;
      const nextText = `${cleanPrefix}${suffix}`;
      const nextCursor = cleanPrefix.length;
      onReplaceText(nextText, nextCursor);
      onRunCommand(item.action);
      setDismissedAt(triggerSig);
      return;
    }
    const { nextText, nextCursor } = applyComposerCompletion(text, trigger, item.insertText);
    onReplaceText(nextText, nextCursor);
    setDismissedAt(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent): boolean => {
    if (!isOpen) return false;
    if (items.length === 0) {
      if (trigger?.kind === "mention" && e.key === "Escape") {
        e.preventDefault();
        setDismissedAt(triggerSig);
        return true;
      }
      return false;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (Math.min(i, items.length - 1) + 1) % items.length);
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (Math.min(i, items.length - 1) - 1 + items.length) % items.length);
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setDismissedAt(triggerSig);
      return true;
    }
    if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      const picked = items[safeActiveIdx] ?? items[0];
      if (picked) selectItem(picked);
      return true;
    }
    return false;
  };

  return {
    isOpen: isOpen && (items.length > 0 || trigger?.kind === "mention"),
    triggerKind: trigger?.kind ?? null,
    items,
    activeIdx: safeActiveIdx,
    setActiveIdx,
    selectItem,
    handleKeyDown
  };
}

export function ComposerAssistPopover({
  isOpen,
  triggerKind,
  items,
  activeIdx,
  onHover,
  onSelect
}: {
  isOpen: boolean;
  triggerKind: "slash" | "mention" | null;
  items: AssistItem[];
  activeIdx: number;
  onHover: (idx: number) => void;
  onSelect: (item: AssistItem) => void;
}) {
  if (!isOpen || (items.length === 0 && triggerKind !== "mention")) return null;
  return (
    <div
      className="t3-assist-pop"
      role="listbox"
      aria-label={triggerKind === "slash" ? "Skills and slash commands" : "Workspace files"}
    >
      <div className="t3-assist-head">
        <span>{triggerKind === "slash" ? "SKILLS & COMMANDS" : "WORKSPACE FILES"}</span>
        <span className="mute">↑↓ · Tab/Enter · Esc</span>
      </div>
      {items.length === 0 ? (
        <div className="mute" style={{ padding: "8px 10px", fontSize: 11 }}>
          No matching workspace files — spawn or select a live repo thread to search <code>@files</code>.
        </div>
      ) : (
        items.map((it, idx) => (
        <button
          key={it.id}
          type="button"
          role="option"
          aria-selected={idx === activeIdx}
          className={`t3-assist-item ${idx === activeIdx ? "is-active" : ""}`}
          onMouseEnter={() => onHover(idx)}
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(it);
          }}
        >
          <span className="row" style={{ gap: 6, minWidth: 0, flexWrap: "nowrap" }}>
            <span className={`rfs-badge ${it.kind === "skill" ? "b-beacon" : it.kind === "command" ? "b-steel" : ""}`} style={{ fontSize: 9, padding: "0 4px" }}>
              <span className="k">[{it.kind === "directory" ? "dir" : it.kind}]</span>
            </span>
            <strong className="mono" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {it.label}
            </strong>
          </span>
          {it.hint && (
            <span className="t3-assist-hint">{it.hint}</span>
          )}
        </button>
      ))
      )}
    </div>
  );
}
