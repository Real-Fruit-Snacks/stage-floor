/* The conversation with the selected agent, opened beside the floor. */

import { AgentPortrait } from "../../components/AgentPortrait";
import { AgentTranscript } from "./AgentTranscript";
import type { ViewProps } from "./types";

export function LiveChatDrawer({ studio, actions }: ViewProps) {
  const { setPage, setFloorChatOpen } = studio.nav;
  const { isLight } = studio.theme;
  const { selectedAgent } = studio.model;

  return (
    <aside className="floor-chat-drawer" aria-label="Live Chat Transcript Drawer">
      <div className="rfs-card-head" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 7, minWidth: 0, flexWrap: "nowrap" }}>
          <AgentPortrait appearance={selectedAgent.appearance} size={24} isLight={isLight} />
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 5, flexWrap: "nowrap" }}>
              <strong style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {selectedAgent.name}
              </strong>
              <span
                className={`rfs-badge ${selectedAgent.state === "alert" ? "b-warn" : selectedAgent.state === "typing" ? "b-beacon" : "b-steel"}`}
                style={{ padding: "0 4px", fontSize: 11 }}
              >
                <span className="k">[{selectedAgent.state === "typing" ? "live" : selectedAgent.state}]</span>
              </span>
            </div>
            <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {selectedAgent.model} · {selectedAgent.worktree}
            </div>
          </div>
        </div>
        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            style={{ padding: "2px 7px", fontSize: 11 }}
            onClick={() => setPage("thread")}
          >
            Full Thread
          </button>
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            style={{ padding: "2px 7px", fontSize: 11 }}
            aria-label="Close Live Chat drawer"
            onClick={() => setFloorChatOpen(false)}
          >
            ×
          </button>
        </div>
      </div>
      <AgentTranscript studio={studio} actions={actions} onTerminalOpened={() => setPage("pty")} />
    </aside>
  );
}
