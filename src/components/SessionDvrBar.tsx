import { ActionLabel } from "./ActionLabel";
import { useEffect, useMemo, useRef, useState } from "react";
import { exportDvrPostMortemMarkdown, sessionStops } from "../engine/dvr";
import type { DvrEvent, DvrSessionSummary } from "../transport/types";
import { Glyph } from "./NavIcon";
import { RfsSelect } from "./RfsSelect";

export function SessionDvrBar({
  sessions,
  activeSessionId,
  events,
  recording,
  replayMode,
  cursorTs,
  onToggleRecording,
  onSelectSession,
  onToggleReplayMode,
  onSeekTs,
  onJumpToAgent,
  onToast
}: {
  sessions: DvrSessionSummary[];
  activeSessionId: string;
  events: DvrEvent[];
  recording: boolean;
  replayMode: boolean;
  cursorTs: number;
  onToggleRecording: () => void;
  onSelectSession: (sessionId: string) => void;
  onToggleReplayMode: (next: boolean) => void;
  onSeekTs: (ts: number) => void;
  onJumpToAgent?: (agentId: string) => void;
  onToast: (msg: string) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 4 | 16>(4);

  const sorted = useMemo(() => [...events].sort((a, b) => a.ts - b.ts), [events]);
  const minTs = sorted[0]?.ts ?? 0;
  const maxTs = sorted.at(-1)?.ts ?? minTs;
  const span = Math.max(1, maxTs - minTs);
  const position = replayMode ? Math.max(minTs, Math.min(cursorTs, maxTs)) : maxTs;
  const current = useRef(position);
  current.current = position;

  // Use the clock, so changing frame rate never changes the duration.
  useEffect(() => {
    if (!playing || !replayMode || maxTs <= minTs) return;
    const start = performance.now();
    const from = current.current;
    const id = window.setInterval(() => {
      const next = Math.min(maxTs, from + Math.round((performance.now() - start) * speed));
      onSeekTs(next);
      if (next === maxTs) setPlaying(false);
    }, 50);
    return () => window.clearInterval(id);
  }, [maxTs, minTs, onSeekTs, playing, replayMode, speed]);

  useEffect(() => {
    if (!replayMode || maxTs <= minTs) setPlaying(false);
  }, [replayMode, maxTs, minTs]);

  const { activeIdx, active, previous, next } = sessionStops(sorted, position);
  const readout = active
    ? `${new Date(active.ts).toTimeString().slice(0, 8)} · #${activeIdx + 1}/${sorted.length}`
    : "No recorded events";
  const seek = (ts: number) => {
    setPlaying(false);
    if (!replayMode) onToggleReplayMode(true);
    onSeekTs(ts);
  };

  const exportSession = () => {
    const session = sessions.find(s => s.id === activeSessionId) ?? {
      id: activeSessionId, title: "Studio session", repo: sorted[0]?.repo || "stage-floor",
      startedAt: minTs, endedAt: maxTs
    };
    const md = exportDvrPostMortemMarkdown(session, sorted);
    try {
      const url = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `stage-floor-${session.id.replace(/[^a-zA-Z0-9_.-]/g, "-")}-review.md`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onToast(`[ok] Started a Markdown download with ${sorted.length} events.`);
    } catch {
      onToast("[!] The download didn’t start. Check your browser’s download settings.");
    }
  };

  return (
    <section className={`dvr-bar ${replayMode ? "is-replaying" : ""}`} data-testid="session-dvr-bar" aria-label="Session replay">
      <div className="dvr-top">
        <div className="row">
          <span className="mono dvr-mode">{replayMode ? "[REPLAY]" : "[LIVE]"}</span>
          <button type="button" className="rfs-btn rfs-btn-sm dvr-record" onClick={onToggleRecording}
            aria-pressed={recording} title="Record live events">
            {recording ? "Recording on" : "Recording off"}
          </button>
          {sessions.length > 1 && (
            <RfsSelect ariaLabel="Recorded session" value={activeSessionId}
              options={sessions.map(s => ({ value: s.id, label: s.title, hint: `${s.eventCount} events` }))}
              onChange={id => { setPlaying(false); onSelectSession(id); }}
              style={{ minWidth: 0, maxWidth: "100%" }}
            />
          )}
        </div>
        <div className="row dvr-actions">
          <button type="button" className="rfs-btn rfs-btn-sm rfs-btn-primary"
            disabled={!replayMode && !sorted.length}
            onClick={() => {
              setPlaying(false);
              onToggleReplayMode(!replayMode);
              if (!replayMode) onSeekTs(minTs);
            }}>
            <ActionLabel labels={["Start replay", "Live"]} current={replayMode} />
          </button>
          <button type="button" className="rfs-btn rfs-btn-sm rfs-btn-outline"
            onClick={exportSession} disabled={!sorted.length}>Export Markdown</button>
        </div>
      </div>
      {replayMode && (
        <div className="dvr-top dvr-playback">
          <div className="row">
            <button type="button" className="rfs-btn rfs-btn-sm" disabled={!previous}
              onClick={() => previous && seek(previous.ts)}>Previous</button>
            <button type="button" className="rfs-btn rfs-btn-sm dvr-play" disabled={maxTs <= minTs}
              onClick={() => {
                if (position === maxTs) onSeekTs(minTs);
                setPlaying(p => !p);
              }}>
              <Glyph name={playing ? "pause" : "play"} size={16} /><ActionLabel labels={["Play", "Pause"]} current={playing} />
            </button>
            <button type="button" className="rfs-btn rfs-btn-sm" disabled={!next}
              onClick={() => next && seek(next.ts)}>Next</button>
          </div>
          <div className="rfs-seg" role="group" aria-label="Replay speed">
            {([1, 4, 16] as const).map(rate => (
              <button key={rate} type="button" aria-pressed={speed === rate}
                className={`rfs-seg-btn ${speed === rate ? "on" : ""}`}
                onClick={() => setSpeed(rate)}>{rate}x</button>
            ))}
          </div>
        </div>
      )}
      <div className="dvr-track-wrap">
        <div className="dvr-markers" aria-hidden="true">
          {sorted.map(ev => (
            <span key={ev.id} className={`dvr-marker tone-${ev.tone ?? "neutral"}`}
              style={{ left: `${((ev.ts - minTs) / span) * 100}%` }} />
          ))}
        </div>
        <input type="range" className="dvr-scrubber" min={minTs} max={maxTs} value={position}
          disabled={maxTs <= minTs} step="1" onChange={e => seek(Number(e.target.value))}
          aria-label="Session timeline" aria-valuetext={readout}
          onKeyDown={e => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const target = e.key === "ArrowLeft" ? previous : next;
            if (target) seek(target.ts);
          }} />
      </div>
      <div className="dvr-readout">
        <span className="mono mute">{readout}</span>
        {active && (
          <>
            <strong>{active.agentName}</strong>
            <span className="dvr-summary">{active.summary}</span>
            {onJumpToAgent && (
              <button type="button" className="rfs-btn rfs-btn-sm" onClick={() => onJumpToAgent(active.agentId)}>
                Focus
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
