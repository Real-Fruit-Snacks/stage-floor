/* Which dialogs and menus are open. */

import { useState } from "react";
import type { DestructiveRequest, RenameFloorRequest } from "../components/Modals";
import type { ContextMenuState } from "../components/RfsContextMenu";
import type { Uses } from "./still";

/** The menu closes as soon as something that it uses changes. */
export type MenuRequest = ContextMenuState & { uses: Uses };

/** What it used when it opened. */
type Opened = { before: unknown[] };

export type Dialogs = ReturnType<typeof useDialogs>;

export function useDialogs() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [destructive, setDestructive] = useState<(DestructiveRequest & Opened) | null>(null);
  const [renameFloorReq, setRenameFloorReq] = useState<RenameFloorRequest | null>(null);
  const [ctxMenu, setCtxMenu] = useState<(MenuRequest & Opened) | null>(null);
  return {
    paletteOpen, setPaletteOpen,
    newAgentOpen, setNewAgentOpen,
    connectOpen, setConnectOpen,
    designerOpen, setDesignerOpen,
    destructive, setDestructive,
    renameFloorReq, setRenameFloorReq,
    ctxMenu, setCtxMenu
  };
}
