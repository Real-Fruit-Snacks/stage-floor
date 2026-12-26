import { memo, type FunctionComponent } from "react";
import type { StudioState } from "../studio-state";
import type { ViewProps } from "./types";

/** Leaves a dialog alone while it is closed. From the moment it opens it is drawn like any other view. */
export function skipWhileClosed<P extends Pick<ViewProps, "studio">>(dialog: FunctionComponent<P>, isOpen: (dialogs: StudioState["dialogs"]) => boolean) {
  return memo(dialog, (before, after) => !isOpen(before.studio.dialogs) && !isOpen(after.studio.dialogs));
}
