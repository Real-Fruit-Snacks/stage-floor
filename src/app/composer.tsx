/* The message being written. It lives here and not in App, so that typing draws the composer and nothing else. */

import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { handleClipboardFiles } from "../components/AttachmentStrip";
import { useComposerAssist } from "../components/ComposerAssist";
import { readFilesAsAttachments } from "../engine/persistence";
import { useVoiceDictation } from "../engine/voice";
import type { PermissionMode, TurnAttachment } from "../transport/types";
import type { ViewProps } from "./views/types";

/** What other parts of the screen can do with the message. */
interface ComposerControls {
  setText: (text: string) => void;
  replace: (text: string, cursor: number) => void;
  focus: () => void;
}

type Composer = ReturnType<typeof useComposerState>;

const ControlsContext = createContext<ComposerControls | null>(null);
const ComposerContext = createContext<Composer | null>(null);

function useComposerState({ studio, actions }: ViewProps) {
  const { selectedAgent, activeSkills } = studio.model;
  const { connStatus } = studio.link;
  const { setPage } = studio.nav;
  const { showToast } = studio.notices;

  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [attachments, setAttachments] = useState<TurnAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [focused, setFocused] = useState(false);

  const controls = useMemo<ComposerControls>(() => ({
    setText,
    replace(nextText, nextCursor) {
      setText(nextText);
      setCursor(nextCursor);
    },
    focus: () => inputRef.current?.focus()
  }), []);

  /** Adds words or a quick prompt behind what is already written. */
  const append = (part: string, joiner: string) => {
    // Two dictated phrases can arrive before the first one is drawn.
    setText((prev) => {
      const next = prev.trim() ? `${prev.trimEnd()}${joiner}${part}` : part;
      setCursor(next.length);
      return next;
    });
    controls.focus();
  };

  // Dictation goes on while another page is open.
  const voice = useVoiceDictation({ onTranscript: (spoken) => append(spoken, " "), onError: showToast });

  const assist = useComposerAssist({
    text,
    cursorPos: cursor,
    skills: activeSkills,
    searchFiles: (q) => actions.handleSearchProjectEntries(selectedAgent.id === "ORCH-01" ? selectedAgent.repo : selectedAgent.id, q),
    onRunCommand: (action) => {
      if (action === "plan") void actions.handleSetInteractionMode(selectedAgent.id, "plan");
      else if (action === "build") void actions.handleSetInteractionMode(selectedAgent.id, "default");
      else if (action === "diff") setPage("diffs");
      else if (action === "terminal") setPage("pty");
      else if (action === "clear") setText("");
    },
    onReplaceText: (nextText, nextCursor) => {
      controls.replace(nextText, nextCursor);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    }
  });

  const addAttachments = (items: TurnAttachment[]) => setAttachments((prev) => [...prev, ...items]);

  /** Sends the message to the selected agent, and empties the composer once it is on its way. */
  const send = async (options: { permissionMode?: PermissionMode; worktree?: boolean; stayOnPage?: boolean }) => {
    const v = text.trim();
    if (!v && attachments.length === 0) return;
    const ok = await actions.sendAgentTurn(selectedAgent.id, v || `Attached ${attachments.length} file(s)`, {
      ...options,
      attachments,
      ...(connStatus === "connected" && selectedAgent.state === "typing" ? { dispatchMode: "queue" } : {})
    });
    if (!ok) return;
    controls.replace("", 0);
    setAttachments([]);
  };

  return {
    controls, text, attachments, dragging, focused, setFocused, inputRef, voice, send, addAttachments,
    removeAttachment: (id: string) => setAttachments((prev) => prev.filter((a) => a.id !== id)),
    addPrompt: (prompt: string) => append(prompt, "\n"),
    assistPopover: {
      isOpen: assist.isOpen,
      triggerKind: assist.triggerKind,
      items: assist.items,
      activeIdx: assist.activeIdx,
      onHover: assist.setActiveIdx,
      onSelect: assist.selectItem
    },
    /** For the form: files can be dropped anywhere on it. */
    dropTarget: {
      onDragOver(e: React.DragEvent) {
        e.preventDefault();
        setDragging(true);
      },
      onDragLeave: () => setDragging(false),
      async onDrop(e: React.DragEvent) {
        e.preventDefault();
        setDragging(false);
        if (!e.dataTransfer.files?.length) return;
        const { attachments: added, rejected } = await readFilesAsAttachments(e.dataTransfer.files, attachments.length);
        if (added.length > 0) addAttachments(added);
        if (rejected.length > 0) showToast(`[!] skipped: ${rejected.join(", ")}`);
      }
    },
    inputProps: {
      value: text,
      onChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
        controls.replace(e.target.value, e.target.selectionStart ?? e.target.value.length);
      },
      onClick: (e: React.MouseEvent<HTMLTextAreaElement>) => setCursor(e.currentTarget.selectionStart ?? text.length),
      onKeyUp: (e: React.KeyboardEvent<HTMLTextAreaElement>) => setCursor(e.currentTarget.selectionStart ?? text.length),
      onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) =>
        void handleClipboardFiles(e, attachments.length, addAttachments, showToast),
      onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
        if (assist.handleKeyDown(e)) return;
        if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }
      }
    }
  };
}

export function ComposerProvider({ studio, actions, children }: ViewProps & { children: ReactNode }) {
  const composer = useComposerState({ studio, actions });
  return (
    <ControlsContext.Provider value={composer.controls}>
      <ComposerContext.Provider value={composer}>{children}</ComposerContext.Provider>
    </ControlsContext.Provider>
  );
}

/** The whole message. A component that calls this is drawn on every key press. */
export function useComposer(): Composer {
  const composer = useContext(ComposerContext);
  if (!composer) throw new Error("useComposer needs a ComposerProvider above it");
  return composer;
}

/** Puts text into the composer from another part of the screen, without following what is typed. */
export function useComposerControls(): ComposerControls {
  const controls = useContext(ControlsContext);
  if (!controls) throw new Error("useComposerControls needs a ComposerProvider above it");
  return controls;
}
