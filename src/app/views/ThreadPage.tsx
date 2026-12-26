/* The thread page: the whole conversation of the selected agent, with its checkpoints and family. */

import { memo } from "react";
import { ThreadTimelineView } from "../../components/ThreadAndDiffViews";
import type { Checkpoint, InteractionMode, ModelOption, PermissionMode, ThinkingLevel, TurnAttachment } from "../../transport/types";
import { useStableActions } from "../stable-actions";
import { fieldsOf } from "../still";
import type { ViewProps } from "./types";

const Timeline = memo(ThreadTimelineView);

export function ThreadPage({ studio, actions }: ViewProps) {
  const { setPage, stageMainRef } = studio.nav;
  const { setDestructive } = studio.dialogs;
  const { showToast } = studio.notices;
  const {
    turns, checkpoints, hydratingThreadId, hasMoreHistoryByThread, familyByThread, loadingFamilyThreadId,
    modelCatalog
  } = studio.threads;
  const { getTransportForAgent } = studio.link;
  const {
    visibleGates, visibleQuestions, selectedAgent, selectedAgentLive, promptTemplates, activeSkills, repos
  } = studio.model;
  const { fetchThreadFamily } = studio.inspection;
  const {
    handleRespondQuestion, handleDismissQuestion, handleSetInteractionMode, handleSetRuntimeMode,
    handleUpdateThreadModel, handleImplementPlan, handleSearchProjectEntries, handleResolveGate, sendAgentTurn,
    handleTogglePinThread, handleToggleSettleThread, handleArchiveThread, handleUnarchiveThread, handleRenameThread,
    handleRequestDeleteThread, handleOpenFamilyThread, handleAddPromptTemplate, handleRemovePromptTemplate
  } = actions;

  const on = useStableActions({
    sendTurn: (text: string, attachments?: TurnAttachment[], dispatchMode?: "auto" | "queue" | "steer") =>
      sendAgentTurn(selectedAgent.id, text, { stayOnPage: true, attachments, dispatchMode }),
    interrupt: () => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id),
    runInTerminal: (cmd: string) => {
      void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
        if (ok) setPage("pty");
      });
    },
    implementPlan: (planId: string) => handleImplementPlan(selectedAgent.id, planId),
    setInteractionMode: (mode: InteractionMode) => handleSetInteractionMode(selectedAgent.id, mode),
    setRuntimeMode: (mode: PermissionMode) => handleSetRuntimeMode(selectedAgent.id, mode),
    updateModel: (modelId: string, thinking: ThinkingLevel, option?: ModelOption) =>
      handleUpdateThreadModel(selectedAgent.id, modelId, thinking, option),
    searchFiles: (query: string) =>
      handleSearchProjectEntries(selectedAgent.id === "ORCH-01" ? selectedAgent.repo : selectedAgent.id, query),
    togglePin: () => handleTogglePinThread(selectedAgent),
    toggleSettle: () => handleToggleSettleThread(selectedAgent),
    archive: () => handleArchiveThread(selectedAgent),
    unarchive: () => handleUnarchiveThread(selectedAgent),
    rename: (nextTitle: string) => handleRenameThread(selectedAgent, nextTitle),
    deleteThread: () => handleRequestDeleteThread(selectedAgent),
    previewCheckpointDiff: (ckpt: Checkpoint) => {
      const toTurn = ckpt.turnCount ?? ckpt.num;
      return getTransportForAgent(selectedAgent.id).getTurnDiff!(selectedAgent.id, Math.max(0, toTurn - 1), toTurn);
    },
    fetchTurnItemDetail: (itemId: string) => getTransportForAgent(selectedAgent.id).fetchTurnItemDetail!(selectedAgent.id, itemId),
    loadEarlierHistory: () => getTransportForAgent(selectedAgent.id).loadEarlierHistory!(selectedAgent.id),
    refreshFamily: () => void fetchThreadFamily(selectedAgent.id),
    requestRollback: (ckpt: Checkpoint) =>
      setDestructive({
        title: `Roll back to checkpoint #${ckpt.num}?`,
        body: `Resets ${selectedAgent.worktree} to "${ckpt.summary}". Uncommitted edits after this checkpoint will be discarded.`,
        confirmLabel: "Rollback Checkpoint",
        uses: ({ model, threads }) => [
          ...fieldsOf(threads.checkpoints.find((now) => now.id === ckpt.id), "num", "summary", "scopeId"),
          ...fieldsOf(model.allAgents.find((now) => now.id === selectedAgent.id), "worktree", "cwd", "projectId")
        ],
        onConfirm: () => void getTransportForAgent(selectedAgent.id).rollbackCheckpoint(selectedAgent.id, ckpt.id)
      }),
    openDiffs: () => setPage("diffs"),
    openTerminal: () => setPage("pty")
  });
  const server = selectedAgentLive ? getTransportForAgent(selectedAgent.id) : null;

  return (
    <Timeline
      agent={selectedAgent}
      repoIndex={Math.max(0, repos.indexOf(selectedAgent.repo))}
      turns={turns}
      checkpoints={checkpoints}
      pendingGates={visibleGates}
      pendingQuestions={visibleQuestions}
      modelCatalog={modelCatalog}
      skills={activeSkills}
      isHydrating={hydratingThreadId === selectedAgent.id}
      onSendTurn={on.sendTurn}
      onToast={showToast}
      onInterrupt={on.interrupt}
      onRunInTerminal={on.runInTerminal}
      onResolveGate={handleResolveGate}
      onRespondQuestion={handleRespondQuestion}
      onDismissQuestion={handleDismissQuestion}
      onImplementPlan={on.implementPlan}
      onSetInteractionMode={on.setInteractionMode}
      onSetRuntimeMode={on.setRuntimeMode}
      onUpdateModel={on.updateModel}
      onSearchFiles={on.searchFiles}
      onTogglePinThread={on.togglePin}
      onToggleSettleThread={on.toggleSettle}
      onArchiveThread={on.archive}
      onUnarchiveThread={on.unarchive}
      onRenameThread={on.rename}
      onDeleteThread={on.deleteThread}
      onPreviewCheckpointDiff={server?.getTurnDiff ? on.previewCheckpointDiff : undefined}
      onFetchTurnItemDetail={server?.fetchTurnItemDetail ? on.fetchTurnItemDetail : undefined}
      hasMoreHistory={Boolean(hasMoreHistoryByThread[selectedAgent.id])}
      onLoadEarlierHistory={server?.loadEarlierHistory ? on.loadEarlierHistory : undefined}
      promptTemplates={promptTemplates}
      onAddPromptTemplate={handleAddPromptTemplate}
      onRemovePromptTemplate={handleRemovePromptTemplate}
      scrollParentRef={stageMainRef}
      family={familyByThread[selectedAgent.id] ?? null}
      familyLoading={loadingFamilyThreadId === selectedAgent.id}
      onRefreshFamily={on.refreshFamily}
      onSelectFamilyThread={handleOpenFamilyThread}
      onRequestRollback={on.requestRollback}
      onOpenDiffs={on.openDiffs}
      onOpenTerminal={on.openTerminal}
    />
  );
}
