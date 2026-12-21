import { ActionLabel } from "./ActionLabel";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ApprovalGate,
  DvrEvent,
  FloorAgent,
  HostConnectionInfo,
  PendingQuestionRequest,
  ThreadTurn
} from "../transport/types";
import { AgentPortrait } from "./AgentPortrait";
import { LiveTranscript } from "./LiveTranscript";
import { RfsSelect } from "./RfsSelect";

export interface FirehoseItem {
  id: string;
  ts: number;
  time: string;
  kind: "tool" | "gate" | "turn" | "error" | "swarm";
  agentId: string;
  agentName: string;
  repo: string;
  hostLabel?: string;
  summary: string;
  detail?: string;
  gateId?: string;
  gateStatus?: ApprovalGate["status"];
}

export function MissionControlView({
  agents,
  turns,
  gates,
  questions,
  dvrEvents,
  connectedHosts,
  isLight = false,
  pinnedTileIds,
  onPinnedTileIdsChange,
  onWatchedAgentsChange,
  onSendTurn,
  onStopAgent,
  onResolveGate,
  onAnswerQuestion,
  onDismissQuestion,
  onImplementPlan,
  onJumpToAgent,
  onFetchToolDetail
}: {
  agents: FloorAgent[];
  turns: ThreadTurn[];
  gates: ApprovalGate[];
  questions: PendingQuestionRequest[];
  dvrEvents: DvrEvent[];
  connectedHosts: HostConnectionInfo[];
  isLight?: boolean;
  pinnedTileIds: string[];
  onPinnedTileIdsChange: (ids: string[]) => void;
  onWatchedAgentsChange: (ids: string[]) => void;
  onSendTurn: (agentId: string, text: string, mode?: "auto" | "queue" | "steer") => void;
  onStopAgent: (agentId: string) => void;
  onResolveGate: (gateId: string, decision: "approved" | "denied", always?: boolean) => void;
  onAnswerQuestion: (agentId: string, requestId: string, answers: Record<string, string | string[]>) => Promise<boolean> | boolean;
  onDismissQuestion: (agentId: string, requestId: string) => Promise<boolean> | boolean;
  onImplementPlan: (agentId: string, planId: string) => Promise<boolean> | boolean;
  onJumpToAgent: (agentId: string) => void;
  onFetchToolDetail?: (agentId: string, itemId: string) => Promise<boolean>;
}) {
  const [layoutMode, setLayoutMode] = useState<"split" | "wall" | "firehose">("split");
  const [firehoseFilter, setFirehoseFilter] = useState<"all" | "tool" | "gate" | "turn" | "error">("all");
  const [firehoseSearch, setFirehoseSearch] = useState("");
  const [tileDrafts, setTileDrafts] = useState<Record<string, string>>({});

  // Default 4 tiles: prioritize alert/typing/active non-reception agents
  const effectiveTileIds = useMemo(() => {
    const validPinned = pinnedTileIds.filter((id) => agents.some((a) => a.id === id));
    if (validPinned.length > 0) return validPinned.slice(0, 4);
    const ranked = [...agents]
      .filter((a) => a.id !== "FRONT-01")
      .sort((a, b) => {
        const rank = (ag: FloorAgent) => (ag.state === "alert" ? 0 : ag.state === "typing" ? 1 : ag.id === "ORCH-01" ? 2 : 3);
        return rank(a) - rank(b);
      });
    return ranked.slice(0, 4).map((a) => a.id);
  }, [agents, pinnedTileIds]);

  const onWatchedRef = useRef(onWatchedAgentsChange);
  onWatchedRef.current = onWatchedAgentsChange;
  const watchedKey = effectiveTileIds.filter((id) => id !== "ORCH-01" && id !== "FRONT-01").join(",");

  useEffect(() => {
    onWatchedRef.current(watchedKey ? watchedKey.split(",") : []);
    return () => onWatchedRef.current([]);
  }, [watchedKey]);

  const agentById = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  const firehoseItems = useMemo<FirehoseItem[]>(() => {
    const out: FirehoseItem[] = [];
    const seen = new Set<string>();

    // 1. Live approval gates (always top visibility when pending)
    for (const g of gates) {
      const ag = agentById.get(g.agentId);
      const id = `gate:${g.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        ts: g.status === "pending" ? Date.now() : Date.now() - 30_000,
        time: g.age || "now",
        kind: "gate",
        agentId: g.agentId,
        agentName: g.agentName || ag?.name || g.agentId,
        repo: ag?.repo || "studio",
        hostLabel: g.hostLabel || ag?.hostLabel,
        summary: `${g.title}: ${g.command}`,
        detail: `Scope: ${g.scope} · ${g.worktree}`,
        gateId: g.id,
        gateStatus: g.status
      });
    }

    // 2. Recorded DVR events (real-time chronological telemetry across all floors)
    for (const ev of dvrEvents.slice(-80)) {
      const id = `dvr:${ev.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const ag = agentById.get(ev.agentId);
      const kind: FirehoseItem["kind"] =
        ev.tone === "bad"
          ? "error"
          : ev.kind === "gate" || ev.kind === "question"
            ? "gate"
            : ev.kind === "tool" || ev.kind === "diff" || ev.kind === "checkpoint"
              ? "tool"
              : ev.kind === "swarm" || ev.kind === "handoff"
                ? "swarm"
                : "turn";
      out.push({
        id,
        ts: ev.ts,
        time: new Date(ev.ts).toTimeString().slice(0, 8),
        kind,
        agentId: ev.agentId,
        agentName: ev.agentName,
        repo: ev.repo,
        hostLabel: ag?.hostLabel,
        summary: ev.summary,
        detail: ev.detail
      });
    }

    // 3. Recent turns & tool calls across all agents
    for (const t of turns.slice(-50)) {
      const ag = agentById.get(t.agentId);
      const baseTs = t.startedAtMs ?? Date.now() - 5000;
      if (t.tools && t.tools.length > 0) {
        t.tools.forEach((tool, idx) => {
          const id = `tool:${t.id}:${tool.id ?? idx}`;
          if (seen.has(id)) return;
          seen.add(id);
          const isErr = tool.status === "failed" || tool.label.toLowerCase() === "error";
          out.push({
            id,
            ts: baseTs + idx,
            time: t.timestamp,
            kind: isErr ? "error" : "tool",
            agentId: t.agentId,
            agentName: ag?.name || t.agentId,
            repo: ag?.repo || "studio",
            hostLabel: ag?.hostLabel,
            summary: `[${tool.label}] ${tool.summary}`,
            detail: tool.body
          });
        });
      }
      if (t.text.trim()) {
        const id = `turn:${t.id}`;
        if (!seen.has(id)) {
          seen.add(id);
          out.push({
            id,
            ts: baseTs + 100,
            time: t.timestamp,
            kind: "turn",
            agentId: t.agentId,
            agentName: t.role === "operator" ? `You -> ${ag?.name || t.agentId}` : ag?.name || t.agentId,
            repo: ag?.repo || "studio",
            hostLabel: ag?.hostLabel,
            summary: t.text.replace(/\s+/g, " ").trim().slice(0, 160)
          });
        }
      }
    }

    const q = firehoseSearch.trim().toLowerCase();
    return out
      .filter((item) => {
        if (firehoseFilter !== "all" && item.kind !== firehoseFilter) return false;
        if (!q) return true;
        return `${item.agentName} ${item.repo} ${item.summary} ${item.detail ?? ""}`.toLowerCase().includes(q);
      })
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 90);
  }, [gates, dvrEvents, turns, agentById, firehoseFilter, firehoseSearch]);

  const watchAllActive = () => {
    const active = agents
      .filter((a) => a.state === "alert" || a.state === "typing" || a.state === "walking")
      .slice(0, 4)
      .map((a) => a.id);
    if (active.length > 0) {
      onPinnedTileIdsChange(active);
    } else {
      onPinnedTileIdsChange(agents.filter((a) => a.id !== "FRONT-01").slice(0, 4).map((a) => a.id));
    }
  };

  const swapTileAgent = (slotIdx: number, nextAgentId: string) => {
    const next = [...effectiveTileIds];
    next[slotIdx] = nextAgentId;
    onPinnedTileIdsChange([...new Set(next)].slice(0, 4));
  };

  const agentOptions = agents.map((a) => ({
    value: a.id,
    label: `${a.name} · ${a.repo}${a.hostLabel ? ` (${a.hostLabel})` : ""}`,
    hint: `${a.state} · ${a.worktree}`
  }));

  const pendingGatesCount = gates.filter((g) => g.status === "pending").length;
  const activeCount = agents.filter((a) => a.state === "typing" || a.state === "alert").length;

  return (
    <div className="mc-shell" data-testid="mission-control-view">
      <div className="mc-toolbar">
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <strong className="mono" style={{ letterSpacing: "0.06em" }}>Mission control</strong>
          <span className="rfs-badge b-beacon">
            <span className="k">[live]</span> {effectiveTileIds.length} streams
          </span>
          <span className="rfs-badge b-steel">
            <span className="k">{activeCount}</span> active
          </span>
          {pendingGatesCount > 0 && (
            <span className="rfs-badge b-warn">
              <span className="k">[!]</span> {pendingGatesCount} gate{pendingGatesCount === 1 ? "" : "s"}
            </span>
          )}
          {connectedHosts.length > 1 && (
            <span className="rfs-badge b-ok">
              <span className="k">[mesh]</span> {connectedHosts.length} hosts
            </span>
          )}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button className="rfs-btn rfs-btn-sm" type="button" onClick={watchAllActive}>
            Watch All Active
          </button>
          <div className="rfs-seg" role="tablist" aria-label="Mission Control layout">
            {(
              [
                ["split", "Wall and activity"],
                ["wall", "2x2 Wall"],
                ["firehose", "Activity only"]
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={layoutMode === k}
                className={`rfs-seg-btn ${layoutMode === k ? "on" : ""}`}
                onClick={() => setLayoutMode(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={`mc-body mc-layout-${layoutMode}`}>
        {layoutMode !== "firehose" && (
          <section className="mc-wall-grid" aria-label="Tiled live agent transcripts">
            {effectiveTileIds.map((aid, idx) => {
              const ag = agentById.get(aid);
              if (!ag) return null;
              const tileTurns = turns.filter((t) => t.agentId === ag.id);
              const pendingGate = gates.find((g) => g.agentId === ag.id && g.status === "pending");
              const tileQuestions = questions.filter((q) => q.agentId === ag.id);
              const draft = tileDrafts[ag.id] ?? "";
              return (
                <article key={`${ag.id}-${idx}`} className={`mc-tile ${pendingGate ? "has-gate" : ""}`} data-testid={`mc-tile-${idx}`}>
                  <header className="mc-tile-head">
                    <div className="row" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                      <AgentPortrait appearance={ag.appearance} size={24} isLight={isLight} />
                      <span
                        className={`mono ${ag.state === "alert" ? "t-warn" : ag.state === "typing" ? "t-beacon" : "t-steel"}`}
                        style={{ fontSize: 11, flexShrink: 0 }}
                      >
                        [{ag.state === "alert" ? "gate" : ag.state === "typing" ? "run" : ag.state === "sleeping" ? "zzz" : "idle"}]
                      </span>
                      <RfsSelect
                        ariaLabel={`Tile ${idx + 1} agent`}
                        value={ag.id}
                        options={agentOptions}
                        onChange={(val) => swapTileAgent(idx, val)}
                        style={{ minWidth: 130 }}
                      />
                      {ag.hostLabel && (
                        <span className="rfs-badge b-steel" title={`Host: ${ag.hostLabel}`}>
                          <span className="k">{ag.hostLabel}</span>
                        </span>
                      )}
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      {ag.state === "typing" && (
                        <button className="rfs-btn rfs-btn-sm" type="button" onClick={() => onStopAgent(ag.id)}>
                          Stop
                        </button>
                      )}
                      <button className="rfs-btn rfs-btn-sm" type="button" onClick={() => onJumpToAgent(ag.id)}>
                        Focus
                      </button>
                    </div>
                  </header>

                  {pendingGate && (
                    <div className="mc-tile-gate">
                      <div className="mono" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        <strong style={{ color: "var(--rfs-warn)" }}>[!] GATE:</strong> {pendingGate.command}
                      </div>
                      <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                        <button
                          className="rfs-btn rfs-btn-primary rfs-btn-sm"
                          type="button"
                          onClick={() => onResolveGate(pendingGate.id, "approved", false)}
                        >
                          Approve
                        </button>
                        <button
                          className="rfs-btn rfs-btn-sm"
                          type="button"
                          onClick={() => onResolveGate(pendingGate.id, "denied")}
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="mc-tile-stream">
                    <LiveTranscript
                      agent={ag}
                      turns={tileTurns}
                      pendingGates={[]}
                      pendingQuestions={tileQuestions}
                      compact
                      onResolveGate={onResolveGate}
                      onRespondQuestion={(reqId, ans) => onAnswerQuestion(ag.id, reqId, ans)}
                      onDismissQuestion={(reqId) => onDismissQuestion(ag.id, reqId)}
                      onImplementPlan={(planId) => onImplementPlan(ag.id, planId)}
                      onFetchTurnItemDetail={onFetchToolDetail ? (itemId) => onFetchToolDetail(ag.id, itemId) : undefined}
                    />
                  </div>

                  <form
                    className="mc-tile-composer"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!draft.trim()) return;
                      onSendTurn(ag.id, draft.trim(), ag.state === "typing" ? "steer" : "auto");
                      setTileDrafts((prev) => ({ ...prev, [ag.id]: "" }));
                    }}
                  >
                    <input
                      className="rfs-input"
                      style={{ flex: 1, minHeight: "var(--studio-control)", fontSize: 12 }}
                      value={draft}
                      onChange={(e) => setTileDrafts((prev) => ({ ...prev, [ag.id]: e.target.value }))}
                      placeholder={ag.state === "typing" ? `Steer ${ag.name}...` : `Message ${ag.name}...`}
                      aria-label={`Message ${ag.name}`}
                    />
                    <button className="rfs-btn rfs-btn-primary rfs-btn-sm" type="submit" disabled={!draft.trim()}>
                      <ActionLabel labels={["Send", "Steer"]} current={ag.state === "typing"} />
                    </button>
                  </form>
                </article>
              );
            })}
          </section>
        )}

        {layoutMode !== "wall" && (
          <aside className="mc-firehose" aria-label="Live floor activity" data-testid="floor-firehose">
            <div className="mc-firehose-head">
              <div className="row" style={{ justifyContent: "space-between", width: "100%" }}>
                <strong className="mono" style={{ fontSize: 11, letterSpacing: "0.06em" }}>
                  Floor activity ({firehoseItems.length})
                </strong>
                <span className="mono mute" style={{ fontSize: 11 }}>All seats</span>
              </div>
              <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
                {(["all", "gate", "tool", "turn", "error"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`rfs-btn rfs-btn-sm ${firehoseFilter === f ? "rfs-btn-primary" : ""}`}
                    onClick={() => setFirehoseFilter(f)}
                  >
                    {f === "all" ? "All" : f === "gate" ? "Gates" : f === "tool" ? "Tools" : f === "turn" ? "Turns" : "Errors"}
                  </button>
                ))}
              </div>
              <input
                className="rfs-input"
                style={{ width: "100%", minHeight: "var(--studio-control)", fontSize: 12 }}
                value={firehoseSearch}
                onChange={(e) => setFirehoseSearch(e.target.value)}
                placeholder="Filter by agent, repo, or tool..."
                aria-label="Filter firehose events"
              />
            </div>

            <div className="mc-firehose-list">
              {firehoseItems.length === 0 ? (
                <div className="mono mute" style={{ padding: 14, fontSize: 12 }}>
                  No events match this filter yet.
                </div>
              ) : (
                firehoseItems.map((item) => (
                  <div key={item.id} className={`mc-fh-item kind-${item.kind}`}>
                    <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
                      <div className="row" style={{ gap: 5, minWidth: 0 }}>
                        <span
                          className={`rfs-badge ${
                            item.kind === "gate"
                              ? "b-warn"
                              : item.kind === "error"
                                ? "b-fail"
                                : item.kind === "swarm"
                                  ? "b-beacon"
                                  : item.kind === "tool"
                                    ? "b-steel"
                                    : "b-ok"
                          }`}
                        >
                          <span className="k">{item.kind}</span>
                        </span>
                        <strong style={{ fontSize: 11.5 }}>{item.agentName}</strong>
                        <span className="mono mute" style={{ fontSize: 11 }}>{item.repo}</span>
                        {item.hostLabel && (
                          <span className="mono mute" style={{ fontSize: 11 }}>@{item.hostLabel}</span>
                        )}
                      </div>
                      <span className="mono mute" style={{ fontSize: 11 }}>{item.time}</span>
                    </div>
                    <div className="mc-fh-summary">{item.summary}</div>
                    <div className="row" style={{ gap: 5, marginTop: 4 }}>
                      {item.gateId && item.gateStatus === "pending" && (
                        <>
                          <button
                            className="rfs-btn rfs-btn-primary rfs-btn-sm"
                            type="button"
                            onClick={() => onResolveGate(item.gateId!, "approved", false)}
                          >
                            Approve
                          </button>
                          <button
                            className="rfs-btn rfs-btn-sm"
                            type="button"
                            onClick={() => onResolveGate(item.gateId!, "denied")}
                          >
                            Deny
                          </button>
                        </>
                      )}
                      <button
                        className="rfs-btn rfs-btn-sm"
                        type="button"
                        onClick={() => onJumpToAgent(item.agentId)}
                      >
                        Jump
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
