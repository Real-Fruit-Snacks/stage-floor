/* The thread page: the whole conversation of the selected agent, with its checkpoints and family. */

import { ThreadTimelineView } from "../../components/ThreadAndDiffViews";
import type { ViewProps } from "./types";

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

  return (
    <ThreadTimelineView
      agent={selectedAgent}
      repoIndex={Math.max(0, repos.indexOf(selectedAgent.repo))}
      turns={turns}
      checkpoints={checkpoints}
      pendingGates={visibleGates}
      pendingQuestions={visibleQuestions}
      modelCatalog={modelCatalog}
      skills={activeSkills}
      isHydrating={hydratingThreadId === selectedAgent.id}
      onSendTurn={(text, attachments, dispatchMode) =>
        sendAgentTurn(selectedAgent.id, text, { stayOnPage: true, attachments, dispatchMode })
      }
      onToast={showToast}
      onInterrupt={() => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id)}
      onRunInTerminal={(cmd) => {
        void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
          if (ok) setPage("pty");
        });
      }}
      onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
      onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
      onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
      onImplementPlan={(planId) => handleImplementPlan(selectedAgent.id, planId)}
      onSetInteractionMode={(m) => handleSetInteractionMode(selectedAgent.id, m)}
      onSetRuntimeMode={(m) => handleSetRuntimeMode(selectedAgent.id, m)}
      onUpdateModel={(mid, think, opt) => handleUpdateThreadModel(selectedAgent.id, mid, think, opt)}
      onSearchFiles={(q) => handleSearchProjectEntries(selectedAgent.id === "ORCH-01" ? selectedAgent.repo : selectedAgent.id, q)}
      onTogglePinThread={() => handleTogglePinThread(selectedAgent)}
      onToggleSettleThread={() => handleToggleSettleThread(selectedAgent)}
      onArchiveThread={() => handleArchiveThread(selectedAgent)}
      onUnarchiveThread={() => handleUnarchiveThread(selectedAgent)}
      onRenameThread={(nextTitle) => handleRenameThread(selectedAgent, nextTitle)}
      onDeleteThread={() => handleRequestDeleteThread(selectedAgent)}
      onPreviewCheckpointDiff={
        selectedAgentLive && getTransportForAgent(selectedAgent.id).getTurnDiff
          ? (ckpt) => {
              const toTurn = ckpt.turnCount ?? ckpt.num;
              return getTransportForAgent(selectedAgent.id).getTurnDiff!(selectedAgent.id, Math.max(0, toTurn - 1), toTurn);
            }
          : undefined
      }
      onFetchTurnItemDetail={
        selectedAgentLive && getTransportForAgent(selectedAgent.id).fetchTurnItemDetail
          ? (itemId) => getTransportForAgent(selectedAgent.id).fetchTurnItemDetail!(selectedAgent.id, itemId)
          : undefined
      }
      hasMoreHistory={Boolean(hasMoreHistoryByThread[selectedAgent.id])}
      onLoadEarlierHistory={
        selectedAgentLive && getTransportForAgent(selectedAgent.id).loadEarlierHistory
          ? () => getTransportForAgent(selectedAgent.id).loadEarlierHistory!(selectedAgent.id)
          : undefined
      }
      promptTemplates={promptTemplates}
      onAddPromptTemplate={handleAddPromptTemplate}
      onRemovePromptTemplate={handleRemovePromptTemplate}
      scrollParentRef={stageMainRef}
      family={familyByThread[selectedAgent.id] ?? null}
      familyLoading={loadingFamilyThreadId === selectedAgent.id}
      onRefreshFamily={() => void fetchThreadFamily(selectedAgent.id)}
      onSelectFamilyThread={handleOpenFamilyThread}
      onRequestRollback={(ckpt) =>
        setDestructive({
          title: `Roll back to checkpoint #${ckpt.num}?`,
          body: `Resets ${selectedAgent.worktree} to "${ckpt.summary}". Uncommitted edits after this checkpoint will be discarded.`,
          confirmLabel: "Rollback Checkpoint",
          onConfirm: () => void getTransportForAgent(selectedAgent.id).rollbackCheckpoint(selectedAgent.id, ckpt.id)
        })
      }
      onOpenDiffs={() => setPage("diffs")}
      onOpenTerminal={() => setPage("pty")}
    />
  );
}
