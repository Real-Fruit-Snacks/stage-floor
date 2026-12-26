/* The studio floor with its live chat, replay bar and composer. */

import { FloorComposer } from "./FloorComposer";
import { FloorStage } from "./FloorStage";
import { LiveChatDrawer } from "./LiveChatDrawer";
import { ReplayBar } from "./ReplayBar";
import type { ViewProps } from "./types";

export function FloorPage({ studio, actions }: ViewProps) {
  const { floorChatOpen } = studio.nav;
  const { replay } = studio;

  return (
    <>
      <div className={`floor-chat-layout ${floorChatOpen ? "is-chat-open" : ""} ${replay.open ? "has-dvr" : ""}`}>
        <div className="floor-chat-stage">
          <FloorStage studio={studio} actions={actions} />
        </div>
        {floorChatOpen && <LiveChatDrawer studio={studio} actions={actions} />}
      </div>
      {replay.open && <ReplayBar studio={studio} />}
      <FloorComposer studio={studio} actions={actions} />
    </>
  );
}
