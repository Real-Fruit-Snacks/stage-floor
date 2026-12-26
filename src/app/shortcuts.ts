import { useEffect } from "react";
import { playStudioTone } from "../engine/audio";
import { resolveGlobalShortcut } from "../engine/shortcuts";
import type { StudioState } from "./studio-state";

/** Ctrl+K, 1 to 9 for an agent, and Alt+Enter for the first open approval. Quiet in fields and dialogs. */
export function useGlobalShortcuts(
  { workspace, nav, dialogs, model }: StudioState,
  handleResolveGate: (gateId: string, decision: "approved" | "denied", always?: boolean) => Promise<boolean>
): void {
  const { soundOn } = workspace;
  const { mobileDrawerOpen, setSelectedId } = nav;
  const { paletteOpen, setPaletteOpen, newAgentOpen, connectOpen, destructive, renameFloorReq, ctxMenu } = dialogs;
  const { visibleAgents, visibleGates } = model;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inEditable =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);
      const modalOpen =
        Boolean(document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) ||
        paletteOpen ||
        newAgentOpen ||
        connectOpen ||
        mobileDrawerOpen ||
        Boolean(ctxMenu) ||
        Boolean(destructive) ||
        Boolean(renameFloorReq);

      const action = resolveGlobalShortcut({
        repeat: e.repeat,
        isComposing: e.isComposing,
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        inEditable,
        modalOpen,
        paletteOpen: paletteOpen && !newAgentOpen && !connectOpen && !destructive
      });
      if (!action) return;

      if (action.type === "palette") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (action.type === "approve-top-gate") {
        const topGate = visibleGates.find((g) => g.status === "pending");
        if (topGate) {
          e.preventDefault();
          void handleResolveGate(topGate.id, "approved", false);
        }
      } else if (action.type === "focus-bay") {
        const target = visibleAgents[action.index];
        if (target) {
          setSelectedId(target.id);
          playStudioTone(soundOn, "click");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    visibleAgents, visibleGates, soundOn, paletteOpen, newAgentOpen, connectOpen, mobileDrawerOpen, ctxMenu, destructive,
    renameFloorReq, setPaletteOpen, setSelectedId, handleResolveGate
  ]);
}
