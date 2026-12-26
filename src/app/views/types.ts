import type { StudioActions } from "../actions/studio-actions";
import type { StudioState } from "../studio-state";

/** What a part of the screen needs to arrange its contents. */
export interface ViewProps {
  studio: StudioState;
  actions: StudioActions;
}
