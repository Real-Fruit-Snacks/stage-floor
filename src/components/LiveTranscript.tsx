import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ApprovalGate,
  FloorAgent,
  PendingQuestionRequest,
  ThreadToolCall,
  ThreadTurn
} from "../transport/types";
import { AttachmentTray } from "./AttachmentStrip";
import { InteractiveQuestionCard, ProposedPlanCard, TodoListCard } from "./QuestionAndPlanCards";
import { RfsCodeBlock } from "./RfsCodeBlock";
import { RfsMarkdown } from "./RfsMarkdown";

interface LiveTranscriptProps {
  agent: FloorAgent;
  turns: ThreadTurn[];
  pendingGates: ApprovalGate[];
  pendingQuestions?: PendingQuestionRequest[];
  isHydrating?: boolean;
  hasMoreHistory?: boolean;
  searchQuery?: string;
  compact?: boolean;
  /** External scroll container if the parent owns scrolling; omit to use an internal scroll region. */
  externalScrollRef?: React.RefObject<HTMLElement | null>;
  onInterrupt?: () => void;
  onRunInTerminal?: (cmd: string) => void;
  onResolveGate?: (gateId: string, decision: "approved" | "denied", always?: boolean) => void;
  onRespondQuestion?: (requestId: string, answers: Record<string, string | string[]>) => Promise<boolean> | boolean;
  onDismissQuestion?: (requestId: string) => Promise<boolean> | boolean;
  onImplementPlan?: (planId: string) => Promise<boolean> | boolean;
  onRequestPlanRevision?: () => void;
  onOpenSubagentThread?: (threadId: string) => void;
  onFetchTurnItemDetail?: (itemId: string) => Promise<boolean>;
  onLoadEarlierHistory?: () => Promise<boolean>;
}

function isToolActive(tool: ThreadToolCall): boolean {
  return tool.status === "running" || tool.status === "pending" || tool.status === "waiting";
}

function isToolFailed(tool: ThreadToolCall): boolean {
  if (tool.status === "failed") return true;
  if (tool.summary === "failed") return true;
  if (tool.summary.startsWith("exit ") && tool.summary !== "exit 0") return true;
  return false;
}

function toolTagClass(tool: ThreadToolCall): string {
  if (isToolFailed(tool)) return "t-fail";
  if (tool.kind === "edit" || tool.kind === "subagent") return "t-beacon";
  if (tool.kind === "notice") return "mute";
  return "t-steel";
}

function toolSummaryClass(tool: ThreadToolCall): string {
  if (isToolFailed(tool)) return "t-fail";
  if (isToolActive(tool)) return "t-beacon";
  return "t-ok";
}

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}:${String(rem).padStart(2, "0")}` : `${rem}s`;
}

export function LiveTranscript({
  agent,
  turns,
  pendingGates,
  pendingQuestions = [],
  isHydrating = false,
  hasMoreHistory = false,
  searchQuery = "",
  compact = false,
  externalScrollRef,
  onInterrupt,
  onRunInTerminal,
  onResolveGate,
  onRespondQuestion,
  onDismissQuestion,
  onImplementPlan,
  onRequestPlanRevision,
  onOpenSubagentThread,
  onFetchTurnItemDetail,
  onLoadEarlierHistory
}: LiveTranscriptProps) {
  const internalScrollRef = useRef<HTMLDivElement | null>(null);
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const [pinnedToBottom, setPinnedToBottom] = useState(true);
  const pinnedRef = useRef(true);
  pinnedRef.current = pinnedToBottom;

  // Track user's explicit expand/collapse overrides per tool item so streaming updates never fight clicks
  const [toolToggleOverrides, setToolToggleOverrides] = useState<Record<string, boolean>>({});
  const [loadingDetailIds, setLoadingDetailIds] = useState<Record<string, boolean>>({});
  const [copyFailed, setCopyFailed] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const runFallbackStartRef = useRef<{ agentId: string; startedAtMs: number } | null>(null);

  // Reset overrides & scroll pin when switching agents
  useEffect(() => {
    setToolToggleOverrides({});
    setLoadingDetailIds({});
    setPinnedToBottom(true);
    pinnedRef.current = true;
    runFallbackStartRef.current = null;
  }, [agent.id]);

  const allAgentTurns = useMemo(() => turns.filter((t) => t.agentId === agent.id), [turns, agent.id]);
  const cleanSearch = searchQuery.trim().toLowerCase();
  const agentTurns = useMemo(() => {
    if (!cleanSearch) return allAgentTurns;
    return allAgentTurns.filter((t) => {
      if (t.text.toLowerCase().includes(cleanSearch)) return true;
      if (t.thinking && t.thinking.toLowerCase().includes(cleanSearch)) return true;
      if (t.proposedPlan?.markdown.toLowerCase().includes(cleanSearch)) return true;
      if (
        t.tools?.some(
          (tl) =>
            tl.label.toLowerCase().includes(cleanSearch) ||
            tl.body.toLowerCase().includes(cleanSearch) ||
            tl.summary.toLowerCase().includes(cleanSearch)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [allAgentTurns, cleanSearch]);
  const activeGate = useMemo(
    () => pendingGates.find((g) => g.agentId === agent.id && g.status === "pending"),
    [pendingGates, agent.id]
  );
  const agentPendingQuestions = useMemo(
    () => pendingQuestions.filter((q) => q.agentId === agent.id && q.status === "pending"),
    [pendingQuestions, agent.id]
  );
  const renderedQuestionIds = useMemo(
    () => new Set(agentTurns.map((t) => t.userInputRequest?.id).filter(Boolean)),
    [agentTurns]
  );
  const standaloneQuestions = useMemo(
    () => agentPendingQuestions.filter((q) => !renderedQuestionIds.has(q.id)),
    [agentPendingQuestions, renderedQuestionIds]
  );

  const lastTurn = agentTurns.length > 0 ? agentTurns[agentTurns.length - 1] : null;
  const isLiveRunning =
    agent.state === "typing" ||
    Boolean(lastTurn?.streaming) ||
    Boolean(lastTurn?.tools?.some(isToolActive));

  // Tick elapsed timer every 1s strictly while an agent turn is actively running
  useEffect(() => {
    if (!isLiveRunning) {
      runFallbackStartRef.current = null;
      return;
    }
    if (!runFallbackStartRef.current || runFallbackStartRef.current.agentId !== agent.id) {
      runFallbackStartRef.current = { agentId: agent.id, startedAtMs: Date.now() };
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isLiveRunning, agent.id]);

  // Build a lightweight content signature so auto-scroll fires on new turns, streaming tokens, or tool stdout
  const streamSignature = useMemo(() => {
    const last = agentTurns[agentTurns.length - 1];
    if (!last) return `0:${activeGate?.id ?? ""}:${standaloneQuestions.length}`;
    const toolsLen = (last.tools ?? []).reduce((sum, tl) => sum + tl.body.length + (tl.status?.length ?? 0), 0);
    return `${agentTurns.length}:${last.id}:${last.text.length}:${last.thinking?.length ?? 0}:${toolsLen}:${activeGate?.id ?? ""}:${standaloneQuestions.length}`;
  }, [agentTurns, activeGate?.id, standaloneQuestions.length]);

  // Monitor scroll position on whichever container owns scrolling
  useEffect(() => {
    const el = externalScrollRef?.current ?? internalScrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      const nearBottom = dist <= 72;
      if (pinnedRef.current !== nearBottom) {
        pinnedRef.current = nearBottom;
        setPinnedToBottom(nearBottom);
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [externalScrollRef, agent.id]);

  // Stick to bottom smoothly whenever new content streams in while pinned
  useEffect(() => {
    if (!pinnedRef.current) return;
    const el = externalScrollRef?.current ?? internalScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    } else {
      bottomSentinelRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [streamSignature, agent.id, externalScrollRef]);

  const jumpToLatest = () => {
    setPinnedToBottom(true);
    pinnedRef.current = true;
    const el = externalScrollRef?.current ?? internalScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      bottomSentinelRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  };

  const activeStartMs = lastTurn?.startedAtMs ?? runFallbackStartRef.current?.startedAtMs ?? nowMs;
  const elapsedSec = Math.max(0, Math.floor((nowMs - activeStartMs) / 1000));
  const activeActivityLabel =
    lastTurn?.activeActivity ||
    (agent.bubble && agent.bubble !== "idle" && agent.bubble !== "ready" ? agent.bubble : "Working...");

  const copyTurnText = async (turn: ThreadTurn) => {
    const content = turn.text || turn.proposedPlan?.markdown || turn.thinking || "";
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
    setCopiedTurnId(turn.id);
    window.setTimeout(() => setCopiedTurnId(cur => cur === turn.id ? null : cur), 2000);
  };

  const body = (
    <div className={`rfs-transcript-list ${compact ? "is-compact" : ""}`}>
      {hasMoreHistory && onLoadEarlierHistory && (
        <div className="row" style={{ justifyContent: "center" }}>
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            disabled={loadingEarlier}
            style={{ fontSize: 11, padding: "4px 12px" }}
            onClick={async () => {
              setLoadingEarlier(true);
              try {
                await onLoadEarlierHistory();
              } finally {
                setLoadingEarlier(false);
              }
            }}
          >
            {loadingEarlier ? "Loading earlier messages..." : "↑ Load earlier messages"}
          </button>
        </div>
      )}
      {cleanSearch && (
        <div className="mono mute" style={{ fontSize: 11 }}>
          [find] {agentTurns.length} of {allAgentTurns.length} turn{allAgentTurns.length === 1 ? "" : "s"} matching &ldquo;{searchQuery.trim()}&rdquo;
        </div>
      )}
      {agentTurns.length === 0 ? (
        <div className={compact ? "rfs-transcript-empty mono mute" : "rfs-card"}>
          <div className={compact ? "" : "rfs-card-body mono mute"}>
            {cleanSearch
              ? `[find] No turns match "${searchQuery.trim()}".`
              : isHydrating
                ? `[sync] Loading live transcript for ${agent.name}...`
                : `[empty] 0 turns recorded for ${agent.name} yet — send a turn below to start.`}
          </div>
        </div>
      ) : (
        agentTurns.map((t, turnIdx) => {
          const isLastTurn = turnIdx === agentTurns.length - 1;
          const thinkingAutoOpen = Boolean(t.streaming && !t.text && isLastTurn);
          return (
            <article
              key={t.id}
              className={compact ? "rfs-turn-compact" : "rfs-card"}
              style={{
                borderLeft: `3px solid ${t.role === "operator" ? "var(--rfs-steel-ink)" : "var(--rfs-beacon)"}`
              }}
            >
              <div
                className={compact ? "rfs-turn-compact-body" : "rfs-card-body"}
                style={{ display: "grid", gap: compact ? 7 : 10 }}
              >
                <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
                  <span className={`rfs-badge ${t.role === "operator" ? "b-steel" : "b-beacon"}`}>
                    <span className="k">[{t.role}]</span> {t.timestamp}
                  </span>
                  <div className="row" style={{ gap: 5 }}>
                    {t.streaming && (
                      <span className="rfs-badge b-beacon">
                        <span className="rfs-live-dot" aria-hidden="true" />
                        <span className="k">[live]</span> streaming
                      </span>
                    )}
                    {(t.text || t.proposedPlan?.markdown) && (
                      <button
                        type="button"
                        className="rfs-btn rfs-btn-outline"
                        style={{ padding: "1px 6px", fontSize: 11, height: 22 }}
                        title="Copy full message" aria-live="polite"
                        onClick={() => void copyTurnText(t)}
                      >
                        {copiedTurnId === t.id ? (copyFailed ? "Copy failed" : "Copied") : "Copy"}
                      </button>
                    )}
                  </div>
                </div>

                {t.thinking && (
                  <details
                    open={thinkingAutoOpen}
                    style={{
                      background: "var(--rfs-code-bg)",
                      border: "1px solid var(--rfs-line)",
                      borderRadius: 5
                    }}
                  >
                    <summary
                      style={{
                        padding: "5px 10px",
                        cursor: "pointer",
                        fontFamily: "var(--rfs-font-mono)",
                        fontSize: 11
                      }}
                    >
                      <strong className="t-steel">[thinking]</strong>{" "}
                      {thinkingAutoOpen ? "reasoning live..." : "inspect reasoning trace"}
                    </summary>
                    <div
                      className="mono mute"
                      style={{
                        padding: "8px 10px",
                        borderTop: "1px solid var(--rfs-line)",
                        fontSize: compact ? 11 : 12,
                        whiteSpace: "pre-wrap"
                      }}
                    >
                      {t.thinking}
                    </div>
                  </details>
                )}

                {t.tools && t.tools.length > 0 && (
                  <div style={{ display: "grid", gap: 6 }}>
                    {t.tools.map((tool, i) => {
                      const toolKey = tool.id || `${t.id}:tool:${i}`;
                      const running = isToolActive(tool);
                      const failed = isToolFailed(tool);
                      // Smart auto-collapse: auto-expand active or failed tools; collapse completed tools to 1-line pills
                      const defaultOpen = running || failed;
                      const isOpen =
                        toolKey in toolToggleOverrides ? toolToggleOverrides[toolKey] : defaultOpen;
                      const isLoadingDetail = Boolean(tool.id && loadingDetailIds[tool.id]);
                      return (
                        <div
                          key={toolKey}
                          className={`rfs-tool-card ${running ? "is-running" : ""} ${failed ? "is-failed" : ""}`}
                        >
                          <button
                            type="button"
                            className="rfs-tool-head"
                            aria-expanded={isOpen}
                            onClick={() =>
                              setToolToggleOverrides((prev) => ({ ...prev, [toolKey]: !isOpen }))
                            }
                          >
                            <span className="rfs-tool-title">
                              <span className="rfs-tool-chev" aria-hidden="true">
                                {isOpen ? "▾" : "▸"}
                              </span>
                              <strong className={toolTagClass(tool)}>[{tool.kind}]</strong>{" "}
                              <span className="rfs-tool-label">{tool.label}</span>
                            </span>
                            <span className="row" style={{ gap: 6, flexShrink: 0 }}>
                              {running && <span className="rfs-live-dot" aria-hidden="true" />}
                              <span className={toolSummaryClass(tool)}>{tool.summary}</span>
                            </span>
                          </button>

                          {isOpen && (
                            <div className="rfs-tool-body">
                              <RfsCodeBlock
                                code={tool.body}
                                lang={tool.kind === "edit" ? "diff" : tool.kind === "bash" ? "shell" : undefined}
                                style={{
                                  border: 0,
                                  borderTop: "1px solid var(--rfs-line)",
                                  borderLeft: 0,
                                  borderRadius: 0,
                                  fontSize: compact ? 11 : 11.5,
                                  maxHeight: compact ? 220 : 320,
                                  overflowY: "auto"
                                }}
                              />
                              {(tool.runnable || tool.childThreadId || (tool.detailOmitted && tool.id && onFetchTurnItemDetail)) && (
                                <div className="rfs-tool-actions">
                                  {tool.liveOutput && (
                                    <span className="mono t-beacon" style={{ fontSize: 11 }}>
                                      [stdout] streaming live
                                    </span>
                                  )}
                                  <span className="spacer" />
                                  {tool.detailOmitted && tool.id && onFetchTurnItemDetail && (
                                    <button
                                      className="rfs-btn rfs-btn-outline"
                                      type="button"
                                      disabled={isLoadingDetail}
                                      style={{ padding: "2px 7px", fontSize: 11 }}
                                      onClick={async () => {
                                        const iid = tool.id!;
                                        setLoadingDetailIds((prev) => ({ ...prev, [iid]: true }));
                                        try {
                                          await onFetchTurnItemDetail(iid);
                                        } finally {
                                          setLoadingDetailIds((prev) => ({ ...prev, [iid]: false }));
                                        }
                                      }}
                                    >
                                      {isLoadingDetail ? "Loading..." : "Load Full Output"}
                                    </button>
                                  )}
                                  {tool.childThreadId && onOpenSubagentThread && (
                                    <button
                                      className="rfs-btn rfs-btn-steel"
                                      type="button"
                                      style={{ padding: "2px 7px", fontSize: 11 }}
                                      onClick={() => onOpenSubagentThread(tool.childThreadId!)}
                                    >
                                      Open Subagent -&gt;
                                    </button>
                                  )}
                                  {tool.runnable && onRunInTerminal && (
                                    <button
                                      className="rfs-btn"
                                      type="button"
                                      style={{ padding: "2px 7px", fontSize: 11 }}
                                      onClick={() => onRunInTerminal(tool.runnable!)}
                                    >
                                      Run in Terminal
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {t.text && (
                  t.role === "agent" ? (
                    <RfsMarkdown text={t.text} streaming={Boolean(t.streaming && isLastTurn)} compact={compact} />
                  ) : (
                    <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{t.text}</div>
                  )
                )}

                {t.attachments && t.attachments.length > 0 && (
                  <AttachmentTray attachments={t.attachments} />
                )}

                {t.todoList && <TodoListCard todo={t.todoList} />}

                {t.proposedPlan && onImplementPlan && (
                  <ProposedPlanCard
                    key={t.proposedPlan.planId}
                    plan={t.proposedPlan}
                    onImplement={onImplementPlan}
                    onRequestRevision={onRequestPlanRevision}
                  />
                )}

                {t.userInputRequest && onRespondQuestion && (() => {
                  const liveQ =
                    pendingQuestions.find((q) => q.id === t.userInputRequest!.id) ?? t.userInputRequest;
                  return (
                    <InteractiveQuestionCard
                      key={liveQ.id}
                      request={liveQ}
                      compact={compact}
                      onSubmit={onRespondQuestion}
                      onDismiss={onDismissQuestion}
                    />
                  );
                })()}
              </div>
            </article>
          );
        })
      )}

      {standaloneQuestions.map((q) =>
        onRespondQuestion ? (
          <InteractiveQuestionCard
            key={q.id}
            request={q}
            compact={compact}
            onSubmit={onRespondQuestion}
            onDismiss={onDismissQuestion}
          />
        ) : null
      )}

      {activeGate && onResolveGate && (
        <div
          className={compact ? "rfs-turn-compact" : "rfs-card"}
          style={{ borderLeft: "3px solid var(--rfs-warn)", background: "var(--rfs-warn-wash)" }}
        >
          <div className={compact ? "rfs-turn-compact-body" : "rfs-card-body"} style={{ display: "grid", gap: 8 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="rfs-badge b-warn">
                <span className="k">[!]</span> approval required
              </span>
              <span className="rfs-badge b-steel">
                <span className="k">[scope]</span> {activeGate.scope}
              </span>
            </div>
            <strong>{activeGate.title}</strong>
            <RfsCodeBlock code={activeGate.command} lang="shell" inline />
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button className="rfs-btn rfs-btn-steel" type="button" onClick={() => onResolveGate(activeGate.id, "approved", false)}>
                Approve Once
              </button>
              <button className="rfs-btn" type="button" onClick={() => onResolveGate(activeGate.id, "approved", true)}>
                Always Allow
              </button>
              <button className="rfs-btn rfs-btn-outline" type="button" onClick={() => onResolveGate(activeGate.id, "denied")}>
                Deny
              </button>
            </div>
          </div>
        </div>
      )}

      {isLiveRunning && (
        <div className="rfs-live-activity-bar" role="status" aria-live="polite">
          <div className="row" style={{ gap: 8, minWidth: 0, flexWrap: "nowrap", overflow: "hidden" }}>
            <span className="rfs-live-dot" aria-hidden="true" />
            <span className="mono t-beacon" style={{ fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
              [working]
            </span>
            <span
              className="mono"
              style={{
                fontSize: 11,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {activeActivityLabel}
            </span>
          </div>
          <div className="row" style={{ gap: 8, flexShrink: 0 }}>
            <span className="mono mute" style={{ fontSize: 11 }}>
              {formatElapsed(elapsedSec)}
            </span>
            {onInterrupt && (
              <button
                type="button"
                className="rfs-btn rfs-btn-fault"
                style={{ padding: "2px 8px", fontSize: 11, height: 24 }}
                onClick={onInterrupt}
              >
                Stop
              </button>
            )}
          </div>
        </div>
      )}

      <div ref={bottomSentinelRef} style={{ height: 1 }} />
    </div>
  );

  if (externalScrollRef) {
    return (
      <div className="rfs-transcript-shell">
        {body}
        {!pinnedToBottom && (
          <button
            type="button"
            className="rfs-jump-latest"
            onClick={jumpToLatest}
          >
            ↓ {isLiveRunning ? "Live output" : "Jump to latest"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rfs-transcript-shell is-self-scroll">
      <div ref={internalScrollRef} className="rfs-transcript-scroll">
        {body}
      </div>
      {!pinnedToBottom && (
        <button
          type="button"
          className="rfs-jump-latest"
          onClick={jumpToLatest}
        >
          ↓ {isLiveRunning ? "Live output" : "Jump to latest"}
        </button>
      )}
    </div>
  );
}
