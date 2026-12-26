/* The split layout: the floor on the left, one agent on the right. */

import { AgentStrip } from "./AgentStrip";
import { CommandCenter } from "./CommandCenter";
import { FloorStage } from "./FloorStage";
import { ReplayBar } from "./ReplayBar";
import type { ViewProps } from "./types";

export function SplitLayout({ studio, actions }: ViewProps) {
  const { replay } = studio;

  return (
    <section className="split-shell" aria-label="Split layout" data-focus-rest tabIndex={-1}>
      <div className="split-left">
        <FloorStage studio={studio} actions={actions} />
        {replay.open && <ReplayBar studio={studio} />}
        <AgentStrip studio={studio} actions={actions} />
      </div>
      <CommandCenter studio={studio} actions={actions} />
    </section>
  );
}
