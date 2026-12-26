/* Everything a user can do. The functions keep their identity, and each call sees the current state. */

import { useStableActions } from "../stable-actions";
import type { StudioState } from "../studio-state";
import { contextMenus } from "./context-menus";
import { directorActions } from "./director-actions";
import { floorActions } from "./floor-actions";
import { promptActions } from "./prompt-actions";
import { removalActions } from "./removal-actions";
import { requestActions } from "./request-actions";
import { threadActions } from "./thread-actions";

export type StudioActions = ReturnType<typeof useStudioActions>;

export function useStudioActions(studio: StudioState) {
  const requests = requestActions(studio);
  const threads = threadActions(studio);
  const floors = floorActions(studio);
  return useStableActions({
    ...requests,
    ...threads,
    ...floors,
    ...directorActions(studio),
    ...removalActions(studio),
    ...promptActions(studio),
    ...contextMenus(studio, { ...requests, ...threads, ...floors })
  });
}
