import { useEffect, useMemo, useState } from "react";
import { exportDvrPostMortemMarkdown } from "../engine/dvr";
import type { DvrEvent, DvrSessionSummary } from "../transport/types";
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
  const minTs = sorted[0]?.ts ?? Date.now() - 1000;
  const maxTs = sorted[sorted.length - 1]?.ts ?? Date.now();
  const span = Math.max(1000, maxTs - minTs);

  // Playback timer
  useEffect(() => {
    if (!replayMode || !playing || sorted.length < 2) return;
    const interval = window.setInterval(() => {
      onSeekTs(
        cursorTs + 250 * speed >= maxTs ? maxTs : cursorTs + 250 * speed
      );
    }, 250);
    return () => window.clearInterval(interval);
  }, [replayMode, playing, speed, cursorTs, maxTs, sorted.length, onSeekTs]);

  useEffect(() => {
    if (playing && cursorTs >= maxTs) {
      setPlaying(false);
    }
  }, [playing, cursorTs, maxTs]);

  const activeIdx = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].ts <= cursorTs) idx = i;
      else break;
    }
    return idx;
  }, [sorted, cursorTs]);

  const activeEvent = activeIdx >= 0 ? sorted[activeIdx] : sorted[0] ?? null;

  const handleExportPostMortem = () => {
    const sess = sessions.find((s) => s.id === activeSessionId) ?? {
      id: activeSessionId,
      title: "Studio Session",
      repo: sorted[0]?.repo || "stage-floor",
      startedAt: minTs,
      endedAt: maxTs
    };
    const md = exportDvrPostMortemMarkdown(sess, sorted);
    try {
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stage-floor-${sess.id}-postmortem.md`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(`[ok] exported DVR post-mortem (${sorted.length} events)`);
    } catch {
      onToast("[!] could not trigger download");
    }
  };

  return (
    <section className={`dvr-bar ${replayMode ? "is-replaying" : ""}`} data-testid="session-dvr-bar" aria-label="Time-Travel Session DVR">
      <div className="dvr-top">
        <div className="row" style={{ gap: 7, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`rfs-btn rfs-btn-sm ${replayMode ? "rfs-btn-steel" : recording ? "rfs-btn-primary" : ""}`}
            onClick={onToggleRecording}
            disabled={replayMode}
            title={replayMode ? "Recording paused visually during Replay Mode" : recording ? "Pause DVR recording" : "Resume DVR recording"}
          >
            {replayMode ? "[REPLAY]" : recording ? "[REC] Live" : "[PAUSED]"}
          </button>
          <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
            SESSION DVR · {sorted.length} events
          </span>
          {sessions.length > 1 && (
            <RfsSelect
              ariaLabel="Select recorded DVR session"
              value={activeSessionId}
              options={sessions.map((s) => ({
                value: s.id,
                label: s.title,
                hint: `${s.eventCount} ev`
              }))}
              onChange={(sid) => {
                setPlaying(false);
                onSelectSession(sid);
              }}
              style={{ minWidth: 155 }}
            />
          )}
        </div>

        <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`rfs-btn rfs-btn-sm ${replayMode ? "rfs-btn-primary" : ""}`}
            onClick={() => {
              const next = !replayMode;
              setPlaying(false);
              onToggleReplayMode(next);
              if (next && sorted.length > 0) onSeekTs(sorted[0].ts);
            }}
          >
            {replayMode ? "Exit Replay -> Live" : "Enter Replay Mode"}
          </button>

          {replayMode && (
            <>
              <button
                type="button"
                className="rfs-btn rfs-btn-sm"
                onClick={() => {
                  if (cursorTs >= maxTs) onSeekTs(minTs);
                  setPlaying((p) => !p);
                }}
              >
                {playing ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                className="rfs-btn rfs-btn-sm"
                disabled={activeIdx <= 0}
                onClick={() => {
                  setPlaying(false);
                  const prev = sorted[Math.max(0, activeIdx - 1)];
                  if (prev) onSeekTs(prev.ts);
                }}
              >
                Prev
              </button>
              <button
                type="button"
                className="rfs-btn rfs-btn-sm"
                disabled={activeIdx >= sorted.length - 1}
                onClick={() => {
                  setPlaying(false);
                  const next = sorted[Math.min(sorted.length - 1, activeIdx + 1)];
                  if (next) onSeekTs(next.ts);
                }}
              >
                Next
              </button>
              <div className="rfs-seg" role="group" aria-label="Replay speed">
                {([1, 4, 16] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    aria-pressed={speed === sp}
                    className={`rfs-seg-btn ${speed === sp ? "on" : ""}`}
                    onClick={() => setSpeed(sp)}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            </>
          )}

          <button type="button" className="rfs-btn rfs-btn-sm rfs-btn-outline" onClick={handleExportPostMortem}>
            Export Post-Mortem (.md)
          </button>
        </div>
      </div>

      <div className="dvr-track-wrap">
        <div className="dvr-markers" aria-hidden="true">
          {sorted.map((ev) => {
            const pct = Math.max(0, Math.min(100, ((ev.ts - minTs) / span) * 100));
            return (
              <span
                key={ev.id}
                className={`dvr-marker tone-${ev.tone ?? "neutral"}`}
                style={{ left: `${pct}%` }}
                title={`${ev.agentName}: ${ev.summary}`}
              />
            );
          })}
        </div>
        <input
          type="range"
          className="dvr-scrubber"
          min={minTs}
          max={maxTs}
          value={Math.max(minTs, Math.min(maxTs, replayMode ? cursorTs : maxTs))}
          onChange={(e) => {
            if (!replayMode) onToggleReplayMode(true);
            setPlaying(false);
            onSeekTs(Number(e.target.value));
          }}
          aria-label="Session DVR timeline scrubber"
        />
      </div>

      {activeEvent && (
        <div className="dvr-readout">
          <div className="row" style={{ gap: 6, minWidth: 0, flex: 1 }}>
            <span className={`rfs-badge ${activeEvent.tone === "beacon" ? "b-beacon" : activeEvent.tone === "warn" ? "b-warn" : activeEvent.tone === "bad" ? "b-fail" : activeEvent.tone === "ok" ? "b-ok" : "b-steel"}`}>
              <span className="k">[{activeEvent.kind}]</span> {activeEvent.agentName}
            </span>
            <span className="mono" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {activeEvent.summary}
            </span>
          </div>
          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            <span className="mono mute" style={{ fontSize: 10 }}>
              {new Date(activeEvent.ts).toTimeString().slice(0, 8)} · #{Math.max(1, activeIdx + 1)}/{sorted.length}
            </span>
            {onJumpToAgent && (
              <button type="button" className="rfs-btn rfs-btn-sm" onClick={() => onJumpToAgent(activeEvent.agentId)}>
                Focus
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
