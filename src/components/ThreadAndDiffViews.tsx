import { useEffect, useRef, useState } from "react";
import type {
  AgentDiffSnapshot,
  ApprovalGate,
  Checkpoint,
  DiffFileEntry,
  FloorAgent,
  InteractionMode,
  LiveSkillEntry,
  ModelOption,
  PendingQuestionRequest,
  PermissionMode,
  ProjectEntryHit,
  ThinkingLevel,
  ThreadFamilySnapshot,
  ThreadTurn,
  TurnAttachment,
  TurnDiffPreview
} from "../transport/types";
import { formatShortAgentId } from "../transport/t3code-adapter";
import { THINKING_LEVELS } from "../transport/mock-adapter";
import { AttachButton, AttachmentTray, handleClipboardFiles } from "./AttachmentStrip";
import { ComposerAssistPopover, useComposerAssist } from "./ComposerAssist";
import { InteractiveQuestionCard, ProposedPlanCard, TodoListCard } from "./QuestionAndPlanCards";
import { RfsCodeBlock } from "./RfsCodeBlock";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "./RfsSelect";
import { ThreadFamilyTree } from "./ThreadFamilyTree";
import { UiIcon } from "./NavIcon";
import { getRepoSuiteTheme } from "../engine/suites";
import { readFilesAsAttachments } from "../engine/persistence";

interface ThreadProps {
  agent: FloorAgent;
  repoIndex?: number;
  turns: ThreadTurn[];
  checkpoints: Checkpoint[];
  pendingGates: ApprovalGate[];
  pendingQuestions?: PendingQuestionRequest[];
  modelCatalog?: ModelOption[];
  skills?: LiveSkillEntry[];
  isHydrating?: boolean;
  onSendTurn: (
    text: string,
    attachments?: TurnAttachment[],
    dispatchMode?: "auto" | "queue" | "steer"
  ) => Promise<boolean> | boolean;
  onInterrupt: () => void;
  onRunInTerminal: (cmd: string) => void;
  onResolveGate: (gateId: string, decision: "approved" | "denied", always?: boolean) => void;
  onRespondQuestion?: (requestId: string, answers: Record<string, string | string[]>) => Promise<boolean> | boolean;
  onDismissQuestion?: (requestId: string) => Promise<boolean> | boolean;
  onImplementPlan?: (planId: string) => Promise<boolean> | boolean;
  onSetInteractionMode?: (mode: InteractionMode) => Promise<boolean> | boolean;
  onSetRuntimeMode?: (mode: PermissionMode) => Promise<boolean> | boolean;
  onUpdateModel?: (modelId: string, thinking: ThinkingLevel, modelOpt?: ModelOption) => Promise<boolean> | boolean;
  onSearchFiles?: (query: string) => Promise<ProjectEntryHit[]>;
  onTogglePinThread?: () => Promise<boolean | void> | boolean | void;
  onToggleSettleThread?: () => Promise<boolean | void> | boolean | void;
  onArchiveThread?: () => Promise<boolean | void> | boolean | void;
  onUnarchiveThread?: () => Promise<boolean | void> | boolean | void;
  onRenameThread?: (nextTitle: string) => Promise<boolean | void> | boolean | void;
  onDeleteThread?: () => void;
  onPreviewCheckpointDiff?: (ckpt: Checkpoint) => Promise<TurnDiffPreview | null>;
  onRequestRollback: (ckpt: Checkpoint) => void;
  family?: ThreadFamilySnapshot | null;
  familyLoading?: boolean;
  onRefreshFamily?: () => void;
  onSelectFamilyThread?: (threadId: string) => void;
  onOpenDiffs: () => void;
  onOpenTerminal?: () => void;
  onToast?: (msg: string) => void;
}

export function ThreadTimelineView({
  agent,
  repoIndex = 0,
  turns,
  checkpoints,
  pendingGates,
  pendingQuestions = [],
  modelCatalog = [],
  skills = [],
  isHydrating = false,
  onSendTurn,
  onInterrupt,
  onRunInTerminal,
  onResolveGate,
  onRespondQuestion,
  onDismissQuestion,
  onImplementPlan,
  onSetInteractionMode,
  onSetRuntimeMode,
  onUpdateModel,
  onSearchFiles,
  onTogglePinThread,
  onToggleSettleThread,
  onArchiveThread,
  onUnarchiveThread,
  onRenameThread,
  onDeleteThread,
  onPreviewCheckpointDiff,
  onRequestRollback,
  family = null,
  familyLoading = false,
  onRefreshFamily,
  onSelectFamilyThread,
  onOpenDiffs,
  onOpenTerminal,
  onToast
}: ThreadProps) {
  const [reply, setReply] = useState("");
  const [replyCursor, setReplyCursor] = useState(0);
  const [replyAtts, setReplyAtts] = useState<TurnAttachment[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [ckptDiffs, setCkptDiffs] = useState<Record<string, TurnDiffPreview | "loading" | "empty" | "error">>({});
  const ckptReqGenRef = useRef<Record<string, number>>({});
  const replyInputRef = useRef<HTMLInputElement | null>(null);

  // Reset per-thread inline edit & checkpoint diff caches whenever switching threads
  useEffect(() => {
    setRenaming(false);
    setRenameDraft("");
    setCkptDiffs({});
    ckptReqGenRef.current = {};
  }, [agent.id]);
  const isSyntheticStaff = agent.id === "ORCH-01" || agent.id === "FRONT-01";
  const isAgentRunning = agent.state === "typing";
  const agentTurns = turns.filter((t) => t.agentId === agent.id);
  const agentCkpts = checkpoints.filter((c) => c.agentId === agent.id);
  const hasCheckpoints = agentCkpts.length > 0;
  const familyCount = family?.nodes.length ?? 0;
  const hasFamilyPanel =
    !isSyntheticStaff &&
    Boolean(onSelectFamilyThread) &&
    (familyCount > 1 || Boolean(agent.parentThreadId) || (agent.pendingSubagentCount ?? 0) > 0);
  const hasRightRail = hasCheckpoints || hasFamilyPanel;
  const activeGate = pendingGates.find((g) => g.agentId === agent.id && g.status === "pending");
  const agentPendingQuestions = pendingQuestions.filter((q) => q.agentId === agent.id && q.status === "pending");
  const renderedQuestionIds = new Set(agentTurns.map((t) => t.userInputRequest?.id).filter(Boolean));
  const standaloneQuestions = agentPendingQuestions.filter((q) => !renderedQuestionIds.has(q.id));
  const suiteTheme = getRepoSuiteTheme(agent.repo, repoIndex);
  const activeMode: InteractionMode = agent.interactionMode ?? "default";
  const exactModelOpt =
    modelCatalog.find(
      (m) => (m.id === agent.model || m.label === agent.model) && m.providerId === agent.providerId
    ) ?? modelCatalog.find((m) => m.id === agent.model || m.label === agent.model);
  const displayModelOpt =
    exactModelOpt ??
    modelCatalog.find((m) => m.providerId === agent.providerId) ??
    modelCatalog[0];
  const makeModelSelectKey = (m: ModelOption) => `${m.providerId}::${m.id}`;
  const supportedThinking: ThinkingLevel[] =
    displayModelOpt?.thinkingLevels && displayModelOpt.thinkingLevels.length > 0
      ? displayModelOpt.thinkingLevels
      : ["off", "low", "medium", "high"];
  const currentThinking: ThinkingLevel =
    agent.thinkingLevel && supportedThinking.includes(agent.thinkingLevel)
      ? agent.thinkingLevel
      : supportedThinking.includes("high")
        ? "high"
        : supportedThinking[0];

  const assist = useComposerAssist({
    text: reply,
    cursorPos: replyCursor,
    skills,
    searchFiles: onSearchFiles,
    onRunCommand: (action) => {
      if (action === "plan") void onSetInteractionMode?.("plan");
      else if (action === "build") void onSetInteractionMode?.("default");
      else if (action === "diff") onOpenDiffs();
      else if (action === "terminal") onOpenTerminal?.();
      else if (action === "clear") setReply("");
    },
    onReplaceText: (nextText, nextCursor) => {
      setReply(nextText);
      setReplyCursor(nextCursor);
      window.requestAnimationFrame(() => {
        replyInputRef.current?.focus();
        replyInputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    }
  });

  return (
    <div className="page-wrap">
      <div className={hasRightRail ? "thread-split" : "thread-split is-single"}>
        <div style={{ display: "grid", gap: 12 }}>
          <div className="rfs-card">
            <div className="rfs-card-head">
              <div className="row">
                <span className="rfs-badge" style={{ borderColor: suiteTheme.inkVar }}>
                  <span className="k" style={{ color: suiteTheme.inkVar }}>[{suiteTheme.floorLabel}]</span> {agent.repo}
                </span>
                <span className="rfs-badge b-beacon" title={agent.id}>
                  <span className="k">[{agent.state}]</span> {agent.name} · {formatShortAgentId(agent.id)}
                </span>
                <span className="rfs-badge b-steel">
                  <span className="k">[{agent.cli}]</span> {agent.model}
                  {agent.thinkingLevel ? ` · think:${agent.thinkingLevel}` : ""}
                </span>
                <span className="rfs-badge">
                  <span className="k t-ok">[wt]</span> {agent.worktree}
                </span>
                {agent.pinnedAt && (
                  <span className="rfs-badge b-beacon">
                    <span className="k">[pin]</span>
                  </span>
                )}
                {agent.relationshipToParent && agent.parentThreadId && onSelectFamilyThread && (
                  <button
                    type="button"
                    className={`rfs-badge ${agent.relationshipToParent === "subagent" ? "b-beacon" : "b-steel"}`}
                    style={{ cursor: "pointer" }}
                    title={`Jump to parent thread (${formatShortAgentId(agent.parentThreadId)})`}
                    onClick={() => onSelectFamilyThread(agent.parentThreadId!)}
                  >
                    <span className="k">[{agent.relationshipToParent}]</span> parent ↑
                  </button>
                )}
                {familyCount > 1 && (
                  <button
                    type="button"
                    className="rfs-badge b-steel"
                    style={{ cursor: "pointer" }}
                    title="Jump to Thread Family Tree"
                    onClick={() => document.getElementById("rfs-thread-family")?.scrollIntoView({ behavior: "smooth", block: "nearest" })}
                  >
                    <span className="k">[family]</span> {familyCount} threads
                  </button>
                )}
                {activeMode === "plan" && (
                  <span className="rfs-badge b-beacon">
                    <span className="k">[plan]</span> planning mode
                  </span>
                )}
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <button className="rfs-btn" type="button" onClick={onOpenDiffs}>
                  View Diffs
                </button>
                <button className="rfs-btn rfs-btn-outline" type="button" onClick={onInterrupt}>
                  Interrupt Turn
                </button>
                {!isSyntheticStaff && onTogglePinThread && (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    aria-pressed={Boolean(agent.pinnedAt)}
                    style={agent.pinnedAt ? { borderColor: "var(--rfs-beacon)", color: "var(--rfs-beacon-ink)" } : undefined}
                    onClick={() => void onTogglePinThread()}
                  >
                    {agent.pinnedAt ? "Pinned" : "Pin"}
                  </button>
                )}
                {!isSyntheticStaff && onRenameThread && (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    onClick={() => {
                      setRenameDraft(agent.fullTitle || agent.name);
                      setRenaming((v) => !v);
                    }}
                  >
                    Rename
                  </button>
                )}
                {!isSyntheticStaff && onToggleSettleThread && (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    onClick={() => void onToggleSettleThread()}
                  >
                    {agent.state === "sleeping" ? "Unsettle" : "Settle"}
                  </button>
                )}
                {!isSyntheticStaff && agent.archivedAt && onUnarchiveThread ? (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    style={{ borderColor: "var(--rfs-steel-ink)", color: "var(--rfs-steel-ink)" }}
                    onClick={() => void onUnarchiveThread()}
                  >
                    Restore Thread
                  </button>
                ) : !isSyntheticStaff && onArchiveThread && (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    onClick={() => void onArchiveThread()}
                  >
                    Archive
                  </button>
                )}
                {!isSyntheticStaff && onDeleteThread && (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    style={{ color: "var(--rfs-fail)" }}
                    onClick={onDeleteThread}
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
            {renaming && !isSyntheticStaff && onRenameThread && (
              <form
                className="row"
                style={{ padding: "8px 12px", borderTop: "1px solid var(--rfs-line)", gap: 6, flexWrap: "wrap" }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const next = renameDraft.trim();
                  if (!next) return;
                  const res = await onRenameThread(next);
                  if (res !== false) {
                    setRenaming(false);
                  }
                }}
              >
                <input
                  className="rfs-input"
                  style={{ flex: 1, minWidth: 160 }}
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenaming(false);
                  }}
                  placeholder="New thread title..."
                  autoFocus
                />
                <button className="rfs-btn rfs-btn-horizon" type="submit" style={{ padding: "4px 10px" }}>
                  Save Title
                </button>
                <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "4px 10px" }} onClick={() => setRenaming(false)}>
                  Cancel
                </button>
              </form>
            )}
          </div>

          {agentTurns.length === 0 ? (
            <div className="rfs-card">
              <div className="rfs-card-body mono mute">
                {isHydrating
                  ? `[sync] Loading live thread history for ${agent.name}...`
                  : `[empty] 0 turns recorded for ${agent.name} yet — send a turn below to start.`}
              </div>
            </div>
          ) : (
            agentTurns.map((t) => (
              <article
                key={t.id}
                className="rfs-card"
                style={{
                  borderLeft: `3px solid ${t.role === "operator" ? "var(--rfs-steel-ink)" : "var(--rfs-beacon)"}`
                }}
              >
                <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <span className={`rfs-badge ${t.role === "operator" ? "b-steel" : "b-beacon"}`}>
                      <span className="k">[{t.role}]</span> {t.timestamp}
                    </span>
                    {t.streaming && (
                      <span className="rfs-badge b-beacon">
                        <span className="k">[live]</span> streaming
                      </span>
                    )}
                  </div>
                  {t.text && <div style={{ whiteSpace: "pre-line" }}>{t.text}</div>}
                  {t.attachments && t.attachments.length > 0 && (
                    <AttachmentTray attachments={t.attachments} />
                  )}

                  {t.thinking && (
                    <details style={{ background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 5 }}>
                      <summary style={{ padding: "6px 10px", cursor: "pointer", fontFamily: "var(--rfs-font-mono)", fontSize: 11 }}>
                        <strong className="t-steel">[thinking]</strong> inspect reasoning trace
                      </summary>
                      <div className="mono mute" style={{ padding: "8px 10px", borderTop: "1px solid var(--rfs-line)", fontSize: 12 }}>
                        {t.thinking}
                      </div>
                    </details>
                  )}

                  {t.tools?.map((tool, i) => (
                    <details key={i} open style={{ background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 5 }}>
                      <summary
                        style={{
                          padding: "6px 10px",
                          cursor: "pointer",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontFamily: "var(--rfs-font-mono)",
                          fontSize: 11
                        }}
                      >
                        <span>
                          <strong className={tool.kind === "edit" ? "t-beacon" : "t-steel"}>[{tool.kind}]</strong> {tool.label}
                        </span>
                        <span className="row">
                          <span className="t-ok">{tool.summary}</span>
                          {tool.runnable && (
                            <button
                              className="rfs-btn"
                              type="button"
                              style={{ padding: "2px 7px", fontSize: 11 }}
                              onClick={(e) => {
                                e.preventDefault();
                                onRunInTerminal(tool.runnable!);
                              }}
                            >
                              Run in Terminal
                            </button>
                          )}
                        </span>
                      </summary>
                      <RfsCodeBlock
                        code={tool.body}
                        lang={tool.kind === "edit" ? "diff" : "shell"}
                        style={{
                          border: 0,
                          borderTop: "1px solid var(--rfs-line)",
                          borderLeft: 0,
                          borderRadius: 0,
                          fontSize: 12
                        }}
                      />
                    </details>
                  ))}
                  {t.todoList && <TodoListCard todo={t.todoList} />}

                  {t.proposedPlan && onImplementPlan && (
                    <ProposedPlanCard
                      key={t.proposedPlan.planId}
                      plan={t.proposedPlan}
                      onImplement={onImplementPlan}
                      onRequestRevision={() => {
                        setReply("Please revise the plan: ");
                        setReplyCursor(24);
                        replyInputRef.current?.focus();
                      }}
                    />
                  )}

                  {t.userInputRequest && onRespondQuestion && (() => {
                    const liveQ = pendingQuestions.find((q) => q.id === t.userInputRequest!.id) ?? t.userInputRequest;
                    return (
                      <InteractiveQuestionCard
                        key={liveQ.id}
                        request={liveQ}
                        onSubmit={onRespondQuestion}
                        onDismiss={onDismissQuestion}
                      />
                    );
                  })()}
                </div>
              </article>
            ))
          )}

          {standaloneQuestions.map((q) =>
            onRespondQuestion ? (
              <InteractiveQuestionCard
                key={q.id}
                request={q}
                onSubmit={onRespondQuestion}
                onDismiss={onDismissQuestion}
              />
            ) : null
          )}

          {activeGate && (
            <div className="rfs-card" style={{ borderLeft: "3px solid var(--rfs-warn)", background: "var(--rfs-warn-wash)" }}>
              <div className="rfs-card-body" style={{ display: "grid", gap: 9 }}>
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
                <div className="row">
                  <button className="rfs-btn rfs-btn-steel" type="button" onClick={() => onResolveGate(activeGate.id, "approved", false)}>
                    Approve Once
                  </button>
                  <button className="rfs-btn" type="button" onClick={() => onResolveGate(activeGate.id, "approved", true)}>
                    Always Allow in Thread
                  </button>
                  <button className="rfs-btn rfs-btn-outline" type="button" onClick={() => onResolveGate(activeGate.id, "denied")}>
                    Deny
                  </button>
                </div>
              </div>
            </div>
          )}

          <form
            className={`rfs-card t3-assist-wrap ${dragOver ? "is-drop-active" : ""}`}
            style={{ overflow: "visible" }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragOver(false);
              if (!e.dataTransfer.files?.length) return;
              const { attachments, rejected } = await readFilesAsAttachments(e.dataTransfer.files, replyAtts.length);
              if (attachments.length > 0) setReplyAtts((prev) => [...prev, ...attachments]);
              if (rejected.length > 0) onToast?.(`[!] skipped: ${rejected.join(", ")}`);
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              const v = reply.trim();
              if (!v && replyAtts.length === 0) return;
              const ok = await onSendTurn(
                v || `Attached ${replyAtts.length} file(s)`,
                replyAtts,
                isAgentRunning ? "queue" : "auto"
              );
              if (ok) {
                setReply("");
                setReplyCursor(0);
                setReplyAtts([]);
              }
            }}
          >
            <ComposerAssistPopover
              isOpen={assist.isOpen}
              triggerKind={assist.triggerKind}
              items={assist.items}
              activeIdx={assist.activeIdx}
              onHover={assist.setActiveIdx}
              onSelect={assist.selectItem}
            />
            <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
              <div className="t3-composer-toolbar">
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {onSetInteractionMode && (
                    <div className="rfs-seg" role="group" aria-label="Interaction mode">
                      <button
                        type="button"
                        className="rfs-seg-btn"
                        aria-pressed={activeMode === "default"}
                        onClick={() => void onSetInteractionMode("default")}
                      >
                        Build
                      </button>
                      <button
                        type="button"
                        className="rfs-seg-btn"
                        aria-pressed={activeMode === "plan"}
                        onClick={() => void onSetInteractionMode("plan")}
                      >
                        Plan
                      </button>
                    </div>
                  )}
                  {onUpdateModel && modelCatalog.length > 0 && (
                    <RfsSelect
                      compact
                      ariaLabel="Thread model"
                      value={displayModelOpt ? makeModelSelectKey(displayModelOpt) : makeModelSelectKey(modelCatalog[0])}
                      options={modelCatalog.map((m) => ({
                        value: makeModelSelectKey(m),
                        label: m.label,
                        hint: `${m.providerId} · ${m.id}`
                      }))}
                      onChange={(nextKey) => {
                        const chosen = modelCatalog.find((m) => makeModelSelectKey(m) === nextKey);
                        if (!chosen) return;
                        const nextThink =
                          chosen.thinkingLevels?.includes(currentThinking)
                            ? currentThinking
                            : chosen.thinkingLevels?.[chosen.thinkingLevels.length - 1] ?? currentThinking;
                        void onUpdateModel(chosen.id, nextThink, chosen);
                      }}
                    />
                  )}
                  {onUpdateModel && (
                    <RfsSelect
                      compact
                      ariaLabel="Thinking effort"
                      value={currentThinking}
                      options={THINKING_LEVELS.filter((lvl) => supportedThinking.includes(lvl.value)).map((lvl) => ({
                        value: lvl.value,
                        label: `Think: ${lvl.label}`,
                        hint: lvl.hint
                      }))}
                      onChange={(nextThink) =>
                        void onUpdateModel(exactModelOpt?.id ?? agent.model, nextThink, exactModelOpt)
                      }
                    />
                  )}
                  {onSetRuntimeMode && (
                    <RfsSelect
                      compact
                      ariaLabel="Thread supervision mode"
                      value={agent.permissionMode}
                      options={PERMISSION_MODE_OPTIONS}
                      onChange={(m) => void onSetRuntimeMode(m)}
                    />
                  )}
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button
                    type="button"
                    className="rfs-btn rfs-btn-outline"
                    style={{ padding: "2px 7px", fontSize: 11, fontFamily: "var(--rfs-font-mono)" }}
                    title="Insert /skill or slash command"
                    onClick={() => {
                      const next = reply && !reply.endsWith(" ") ? `${reply} /` : `${reply}/`;
                      setReply(next);
                      setReplyCursor(next.length);
                      replyInputRef.current?.focus();
                    }}
                  >
                    /skill
                  </button>
                  <button
                    type="button"
                    className="rfs-btn rfs-btn-outline"
                    style={{ padding: "2px 7px", fontSize: 11, fontFamily: "var(--rfs-font-mono)" }}
                    title="Mention @file in workspace"
                    onClick={() => {
                      const next = reply && !reply.endsWith(" ") ? `${reply} @` : `${reply}@`;
                      setReply(next);
                      setReplyCursor(next.length);
                      replyInputRef.current?.focus();
                    }}
                  >
                    @file
                  </button>
                </div>
              </div>
              <AttachmentTray attachments={replyAtts} onRemove={(id) => setReplyAtts((prev) => prev.filter((a) => a.id !== id))} />
              <div className="row">
                <input
                  ref={replyInputRef}
                  className="rfs-input"
                  style={{ flex: 1, minWidth: 0 }}
                  value={reply}
                  onChange={(e) => {
                    setReply(e.target.value);
                    setReplyCursor(e.target.selectionStart ?? e.target.value.length);
                  }}
                  onClick={(e) => setReplyCursor(e.currentTarget.selectionStart ?? reply.length)}
                  onKeyUp={(e) => setReplyCursor(e.currentTarget.selectionStart ?? reply.length)}
                  onKeyDown={(e) => {
                    assist.handleKeyDown(e);
                  }}
                  onPaste={(e) => void handleClipboardFiles(e, replyAtts.length, (items) => setReplyAtts((prev) => [...prev, ...items]), onToast)}
                  placeholder={`Reply to ${agent.name} — type / for skills, @ for files...`}
                />
                <AttachButton currentCount={replyAtts.length} onAdd={(items) => setReplyAtts((prev) => [...prev, ...items])} onToast={onToast} />
                {isAgentRunning && !isSyntheticStaff ? (
                  <>
                    <button className="rfs-btn rfs-btn-outline" type="submit" title="Queue prompt to run right after the active turn finishes">
                      Queue Next
                    </button>
                    <button
                      className="rfs-btn rfs-btn-horizon"
                      type="button"
                      title="Steer the currently running turn with this instruction"
                      onClick={async () => {
                        const v = reply.trim();
                        if (!v && replyAtts.length === 0) return;
                        const ok = await onSendTurn(v || `Attached ${replyAtts.length} file(s)`, replyAtts, "steer");
                        if (ok) {
                          setReply("");
                          setReplyCursor(0);
                          setReplyAtts([]);
                        }
                      }}
                    >
                      <span>Steer</span>
                      <UiIcon name="arrow-right" size={12} />
                    </button>
                  </>
                ) : (
                  <button className="rfs-btn rfs-btn-horizon" type="submit">
                    <span>{activeMode === "plan" ? "Draft Plan" : "Send Turn"}</span>
                    <UiIcon name="arrow-right" size={12} />
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>

        {/* Right Rail: Thread Family Tree & Durable Checkpoints */}
        {hasRightRail && (
          <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
            {hasFamilyPanel && onSelectFamilyThread && (
              <ThreadFamilyTree
                family={family}
                activeThreadId={agent.id}
                loading={familyLoading}
                onRefresh={onRefreshFamily}
                onSelectThread={onSelectFamilyThread}
              />
            )}
            {hasCheckpoints && (
          <aside className="rfs-card">
            <div className="rfs-card-head">
              <h2 className="rfs-card-title">CHECKPOINTS</h2>
              <span className="rfs-badge b-steel">
                <span className="k">[git]</span> durable
              </span>
            </div>
            <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
              {agentCkpts.map((c) => {
                const diffState = ckptDiffs[c.id];
                const isShowingDiff = diffState !== undefined;
                return (
                <div
                  key={c.id}
                  style={{
                    background: "var(--rfs-code-bg)",
                    border: `1px solid ${c.isHead ? "var(--rfs-beacon)" : "var(--rfs-line)"}`,
                    borderRadius: 5,
                    padding: "9px 10px",
                    display: "grid",
                    gap: 5
                  }}
                >
                  <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                    <strong className="mono">#{c.num} · {c.time}</strong>
                    <div className="row" style={{ gap: 5 }}>
                      {onPreviewCheckpointDiff && (c.turnCount ?? c.num) >= 1 && (
                        <button
                          className="rfs-btn rfs-btn-outline"
                          type="button"
                          style={{ padding: "2px 7px", fontSize: 11 }}
                          onClick={async () => {
                            if (isShowingDiff) {
                              ckptReqGenRef.current[c.id] = (ckptReqGenRef.current[c.id] ?? 0) + 1;
                              setCkptDiffs((prev) => {
                                const next = { ...prev };
                                delete next[c.id];
                                return next;
                              });
                              return;
                            }
                            const reqGen = (ckptReqGenRef.current[c.id] ?? 0) + 1;
                            ckptReqGenRef.current[c.id] = reqGen;
                            setCkptDiffs((prev) => ({ ...prev, [c.id]: "loading" }));
                            const res = await onPreviewCheckpointDiff(c);
                            if (ckptReqGenRef.current[c.id] !== reqGen) return;
                            setCkptDiffs((prev) => ({
                              ...prev,
                              [c.id]: res === null ? "error" : res.rawDiff.trim() ? res : "empty"
                            }));
                          }}
                        >
                          {isShowingDiff ? "Hide Diff" : "Diff"}
                        </button>
                      )}
                      {c.isHead ? (
                        <span className="rfs-badge b-beacon">
                          <span className="k">[head]</span>
                        </span>
                      ) : (
                        <button className="rfs-btn" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onRequestRollback(c)}>
                          Rollback...
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mute" style={{ fontSize: 12 }}>{c.summary}</div>
                  <div className="mono mute" style={{ fontSize: 11 }}>{c.stats}</div>
                  {diffState === "loading" && (
                    <div className="mono mute" style={{ fontSize: 11 }}>[sync] Loading turn diff...</div>
                  )}
                  {diffState === "empty" && (
                    <div className="mono mute" style={{ fontSize: 11 }}>[clean] No file diff recorded for checkpoint #{c.num}.</div>
                  )}
                  {diffState === "error" && (
                    <div className="mono t-warn" style={{ fontSize: 11 }}>[!] Could not load checkpoint diff (server unavailable or timed out).</div>
                  )}
                  {diffState && diffState !== "loading" && diffState !== "empty" && diffState !== "error" && (
                    <div style={{ display: "grid", gap: 4, marginTop: 4 }}>
                      <div className="mono t-steel" style={{ fontSize: 10 }}>
                        {diffState.files.length} file{diffState.files.length === 1 ? "" : "s"} changed (turn {diffState.fromTurnCount} -&gt; {diffState.toTurnCount})
                      </div>
                      <RfsCodeBlock
                        code={diffState.rawDiff.slice(0, 6000)}
                        lang="diff"
                        style={{ maxHeight: 220, overflowY: "auto", fontSize: 11 }}
                      />
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface DiffProps {
  agent: FloorAgent;
  repoIndex?: number;
  liveDiff?: AgentDiffSnapshot;
  isLiveConnected?: boolean;
  isLoading?: boolean;
  onRefresh?: () => void;
  onCommitPush?: () => void;
  onOpenPr?: () => void;
  onToast: (msg: string) => void;
  onRequestDropWorktree: () => void;
}

const SANDBOX_SAMPLE_FILES: DiffFileEntry[] = [
  {
    path: "src/auth/pkce.rs",
    sourceKind: "working-tree",
    additions: 4,
    deletions: 1,
    rows: [
      { type: "hunk", text: "@@ -39,7 +39,12 @@ pub fn validate_verifier(v: &str) -> Result<(), AuthError> {" },
      { type: "ctx", l: 39, r: 39, old: "pub fn validate_verifier(v: &str) -> Result<(), AuthError> {", neu: "pub fn validate_verifier(v: &str) -> Result<(), AuthError> {" },
      { type: "del", l: 40, old: "    if v.is_empty() { return Err(AuthError::InvalidVerifier); }" },
      { type: "add", r: 40, neu: "    if !(43..=128).contains(&v.len()) {" },
      { type: "add", r: 41, neu: "        return Err(AuthError::VerifierLengthOutOfBounds);" },
      { type: "add", r: 42, neu: "    }" },
      { type: "add", r: 43, neu: "    ensure_rfc7636_unreserved(v)?;" },
      { type: "ctx", l: 41, r: 44, old: "    Ok(())", neu: "    Ok(())" }
    ]
  },
  {
    path: "src/auth/refresh.rs",
    sourceKind: "working-tree",
    additions: 4,
    deletions: 0,
    rows: [
      { type: "hunk", text: "@@ -82,4 +82,9 @@ pub async fn rotate_token(db: &Pool, id: Uuid) -> Result<Token> {" },
      { type: "ctx", l: 82, r: 82, old: "    let row = fetch_token(db, id).await?;", neu: "    let row = fetch_token(db, id).await?;" },
      { type: "add", r: 83, neu: "    if row.revoked_at.is_some() {" },
      { type: "add", r: 84, neu: "        revoke_family(db, row.family_id).await?;" },
      { type: "add", r: 85, neu: "        return Err(AuthError::RefreshReplayDetected);" },
      { type: "add", r: 86, neu: "    }" }
    ]
  }
];

function detectLangTag(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "ts" || ext === "tsx") return "[ts]";
  if (ext === "js" || ext === "jsx" || ext === "mjs" || ext === "cjs") return "[js]";
  if (ext === "rs") return "[rust]";
  if (ext === "py") return "[py]";
  if (ext === "css" || ext === "scss") return "[css]";
  if (ext === "html" || ext === "htm") return "[html]";
  if (ext === "json" || ext === "toml" || ext === "yaml" || ext === "yml") return `[${ext}]`;
  if (ext === "md") return "[md]";
  if (ext === "sh" || ext === "ps1") return "[sh]";
  return "[file]";
}

export function DiffViewer({
  agent,
  repoIndex = 0,
  liveDiff,
  isLiveConnected = false,
  isLoading = false,
  onRefresh,
  onCommitPush,
  onOpenPr,
  onToast,
  onRequestDropWorktree
}: DiffProps) {
  const [selectedPath, setSelectedPath] = useState<string>("");
  const [split, setSplit] = useState(false);

  const files: DiffFileEntry[] = isLiveConnected
    ? liveDiff?.files ?? []
    : agent.id === "CLAUDE-A" || agent.id === "CODEX-B"
      ? SANDBOX_SAMPLE_FILES
      : [];

  const hasDiffs = files.length > 0;
  const current = files.find((f) => f.path === selectedPath) ?? files[0];
  const totalAdd = files.reduce((s, f) => s + f.additions, 0);
  const totalDel = files.reduce((s, f) => s + f.deletions, 0);
  const canDropWorktree = isLiveConnected
    ? Boolean(agent.hasIsolatedWorktree)
    : !agent.worktree.startsWith("main");
  const suiteTheme = getRepoSuiteTheme(agent.repo, repoIndex);

  return (
    <div className="page-wrap">
      <div className="rfs-card">
        <div className="rfs-card-head">
          <div className="row">
            <span className="rfs-badge" style={{ borderColor: suiteTheme.inkVar }}>
              <span className="k" style={{ color: suiteTheme.inkVar }}>[{suiteTheme.floorLabel}]</span> {agent.repo}
            </span>
            <span className="rfs-badge b-beacon">
              <span className="k">[wt]</span> {agent.worktree}
            </span>
            {isLoading && !hasDiffs ? (
              <span className="rfs-badge b-steel">
                <span className="k">[sync]</span> loading live git diff...
              </span>
            ) : (
              <span className={`rfs-badge ${hasDiffs ? "b-steel" : "b-ok"}`}>
                <span className="k">{hasDiffs ? "[diff]" : "[ok]"}</span>{" "}
                {hasDiffs
                  ? `${files.length} file${files.length === 1 ? "" : "s"} · +${totalAdd} -${totalDel}`
                  : "clean working tree"}
              </span>
            )}
            {liveDiff?.truncated && (
              <span className="rfs-badge b-warn">
                <span className="k">[!]</span> truncated
              </span>
            )}
          </div>
          <div className="row">
            {isLiveConnected && onRefresh && (
              <button className="rfs-btn" type="button" onClick={onRefresh}>
                Refresh
              </button>
            )}
            {hasDiffs && (
              <div className="rfs-seg" role="group" aria-label="Diff view mode">
                <button className="rfs-seg-btn" aria-pressed={!split} type="button" onClick={() => setSplit(false)}>
                  Unified
                </button>
                <button className="rfs-seg-btn" aria-pressed={split} type="button" onClick={() => setSplit(true)}>
                  Side-by-Side
                </button>
              </div>
            )}
            <button
              className="rfs-btn rfs-btn-steel"
              type="button"
              disabled={!hasDiffs}
              onClick={() => (onCommitPush ? onCommitPush() : onToast(`[git] committed & pushed ${agent.worktree}`))}
            >
              Commit &amp; Push
            </button>
            <button
              className="rfs-btn rfs-btn-horizon"
              type="button"
              disabled={!hasDiffs}
              onClick={() => (onOpenPr ? onOpenPr() : onToast(`[git] opened draft PR for ${agent.worktree}`))}
            >
              Open PR
            </button>
            {canDropWorktree && (
              <button className="rfs-btn rfs-btn-fault" type="button" onClick={onRequestDropWorktree}>
                Drop Worktree...
              </button>
            )}
          </div>
        </div>
      </div>

      {isLoading && !hasDiffs ? (
        <div className="rfs-card">
          <div className="rfs-card-body mono mute" style={{ textAlign: "center", padding: 28 }}>
            [sync] Fetching live git diff for {agent.name} ({agent.worktree})...
          </div>
        </div>
      ) : !hasDiffs || !current ? (
        <div className="rfs-card">
          <div className="rfs-card-body mono mute" style={{ textAlign: "center", padding: 28 }}>
            <span className="rfs-badge b-ok"><span className="k">[clean]</span> 0 modified files</span>
            <div style={{ marginTop: 8 }}>No uncommitted hunks in {agent.name}&apos;s worktree ({agent.worktree}).</div>
          </div>
        </div>
      ) : (
        <div className="diff-split">
          <div className="rfs-card">
            <div className="rfs-card-head">
              <h2 className="rfs-card-title">CHANGED FILES</h2>
              <span className="rfs-badge">
                <span className="k">{files.length}</span>
              </span>
            </div>
            <div>
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className="rfs-nav-btn"
                  aria-current={f.path === current.path ? "page" : undefined}
                  style={{ borderRadius: 0, borderBottom: "1px solid var(--rfs-line)", justifyContent: "space-between", fontFamily: "var(--rfs-font-mono)", fontSize: 12 }}
                  onClick={() => setSelectedPath(f.path)}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={f.path}>
                    {f.path}
                  </span>
                  <span className="t-ok" style={{ flexShrink: 0 }}>+{f.additions} -{f.deletions}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rfs-card">
            <div className="rfs-card-head">
              <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={current.path}>
                {current.previousPath ? `${current.previousPath} -> ${current.path}` : current.path}
              </span>
              <div className="row">
                {current.sourceKind && (
                  <span className="rfs-badge">
                    <span className="k">[{current.sourceKind}]</span>
                  </span>
                )}
                <span className="rfs-badge b-steel">
                  <span className="k">{detectLangTag(current.path)}</span> +{current.additions} -{current.deletions}
                </span>
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="diff-table">
                <tbody>
                  {current.rows.map((r, i) => {
                    if (r.type === "hunk") {
                      return (
                        <tr key={i}>
                          <td colSpan={split ? 4 : 3} className="diff-hunk">
                            {r.text}
                          </td>
                        </tr>
                      );
                    }
                    if (!split) {
                      const cls = r.type === "add" ? "diff-add" : r.type === "del" ? "diff-del" : "";
                      const pfx = r.type === "add" ? "+" : r.type === "del" ? "-" : " ";
                      return (
                        <tr key={i} className={cls}>
                          <td className="diff-ln">{r.l ?? ""}</td>
                          <td className="diff-ln">{r.r ?? ""}</td>
                          <td>{`${pfx} ${r.type === "del" ? r.old : r.neu}`}</td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={i}>
                        <td className={`diff-ln ${r.type === "del" ? "diff-del" : ""}`}>{r.l ?? ""}</td>
                        <td className={r.type === "del" ? "diff-del" : ""} style={{ width: "46%" }}>{r.old ?? ""}</td>
                        <td className={`diff-ln ${r.type === "add" ? "diff-add" : ""}`}>{r.r ?? ""}</td>
                        <td className={r.type === "add" ? "diff-add" : ""} style={{ width: "46%" }}>{r.neu ?? ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
