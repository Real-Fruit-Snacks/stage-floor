/* The controls of the session replay. */

import { SessionDvrBar } from "../../components/SessionDvrBar";
import type { ViewProps } from "./types";

export function ReplayBar({ studio }: Pick<ViewProps, "studio">) {
  const { setSelectedId } = studio.nav;
  const { showToast } = studio.notices;
  const { activeRepoTitle } = studio.model;
  const { replay } = studio;

  return (
    <SessionDvrBar
      sessions={[
        ...(replay.sessions.some((s) => s.id === replay.liveId)
          ? []
          : [{ id: replay.liveId, title: "Current session", repo: activeRepoTitle, startedAt: replay.liveEvents[0]?.ts ?? Date.now(), endedAt: null, eventCount: replay.liveEvents.length }]),
        ...replay.sessions
      ]}
      activeSessionId={replay.activeId}
      events={replay.events}
      recording={replay.recording}
      replayMode={replay.replayMode}
      cursorTs={replay.cursorTs}
      onToggleRecording={replay.toggleRecording}
      onSelectSession={(id) => void replay.openSession(id).then((problem) => { if (problem) showToast(problem); })}
      onToggleReplayMode={replay.changeReplayMode}
      onSeekTs={replay.seek}
      onJumpToAgent={(aid) => setSelectedId(aid)}
      onToast={showToast}
    />
  );
}
