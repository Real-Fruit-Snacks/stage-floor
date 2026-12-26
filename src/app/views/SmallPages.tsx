/* The pages that only pass their data on. */

import { lazy, Suspense } from "react";
import { LivePreviewView } from "../../components/LivePreviewView";
import { MissionControlView } from "../../components/MissionControlView";
import { ApprovalInboxView } from "../../components/ProSuiteViews";
import type { PreviewViewportPreset } from "../../transport/types";
import { useComposerControls } from "../composer";
import type { ViewProps } from "./types";

const TerminalDeck = lazy(() => import("../../components/TerminalDeck").then(({ TerminalDeck }) => ({ default: TerminalDeck })));

export function WallPage({ studio, actions }: ViewProps) {
  const { setPage, setSelectedId, wallPinnedIds, setWallPinnedIds } = studio.nav;
  const { isLight } = studio.theme;
  const { turns } = studio.threads;
  const { getTransportForAgent } = studio.link;
  const { visibleAgents, visibleGates, visibleQuestions, connectedHosts } = studio.model;
  const { replay } = studio;
  const {
    handleRespondQuestion, handleDismissQuestion, handleImplementPlan, handleResolveGate, sendAgentTurn,
    handleWatchedAgentsChange
  } = actions;

  return (
    <MissionControlView
      agents={visibleAgents}
      turns={turns}
      gates={visibleGates}
      questions={visibleQuestions}
      dvrEvents={replay.events}
      connectedHosts={connectedHosts}
      isLight={isLight}
      pinnedTileIds={wallPinnedIds}
      onPinnedTileIdsChange={setWallPinnedIds}
      onWatchedAgentsChange={handleWatchedAgentsChange}
      onSendTurn={(aid, text, dispatchMode) =>
        void sendAgentTurn(aid, text, { stayOnPage: true, dispatchMode })
      }
      onStopAgent={(aid) => void getTransportForAgent(aid).interruptTurn(aid)}
      onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
      onAnswerQuestion={(_aid, reqId, ans) => handleRespondQuestion(reqId, ans)}
      onDismissQuestion={(_aid, reqId) => handleDismissQuestion(reqId)}
      onImplementPlan={(aid, planId) => handleImplementPlan(aid, planId)}
      onJumpToAgent={(aid) => {
        setSelectedId(aid);
        setPage("thread");
      }}
      onFetchToolDetail={(aid, itemId) =>
        getTransportForAgent(aid).fetchTurnItemDetail?.(aid, itemId) ?? Promise.resolve(false)
      }
    />
  );
}

export function PreviewPage({ studio, actions }: ViewProps) {
  const { setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { showToast } = studio.notices;
  const { connStatus, getTransportForAgent } = studio.link;
  const { allAgents, visibleAgents, selectedAgent } = studio.model;
  const { sendAgentTurn } = actions;

  return (
    <LivePreviewView
      agents={visibleAgents}
      selectedAgentId={selectedAgent?.id ?? null}
      isLight={isLight}
      isLiveConnected={connStatus === "connected"}
      onSelectAgent={(aid) => setSelectedId(aid)}
      onListPreviews={(tid) =>
        getTransportForAgent(tid).listPreviews?.(tid) ?? Promise.resolve([])
      }
      onOpenPreview={(tid, url, vp: PreviewViewportPreset) =>
        getTransportForAgent(tid).openPreview?.(tid, url, vp) ?? Promise.resolve(null)
      }
      onResizePreview={(tid, tabId, vp: PreviewViewportPreset) =>
        getTransportForAgent(tid).resizePreview?.(tid, tabId, vp) ?? Promise.resolve(null)
      }
      onClosePreview={(tid, tabId) =>
        getTransportForAgent(tid).closePreview?.(tid, tabId) ?? Promise.resolve(false)
      }
      onSendAnnotatedToAgent={(aid, prompt, attachment) => {
        setSelectedId(aid);
        void sendAgentTurn(aid, prompt, { stayOnPage: true, attachments: [attachment] });
        showToast(`[ok] sent annotated preview snapshot to ${allAgents.find((a) => a.id === aid)?.name ?? aid}`);
      }}
      onToast={showToast}
    />
  );
}

export function TerminalPage({ studio }: Pick<ViewProps, "studio">) {
  const { setPage, activeRepo, setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { setDestructive } = studio.dialogs;
  const { showToast } = studio.notices;
  const { getTransportForAgent } = studio.link;
  const { visibleAgents, selectedAgent, selectedAgentLive } = studio.model;
  const composer = useComposerControls();

  return (
    <Suspense fallback={<p role="status">Loading terminals…</p>}>
    <TerminalDeck
      onConfirm={setDestructive}
      agents={visibleAgents}
      selectedId={selectedAgent.id}
      activeRepo={activeRepo}
      isLight={isLight}
      isLiveConnected={selectedAgentLive}
      onAttachTerminal={(aid) => getTransportForAgent(aid).attachTerminal?.(aid)}
      onSelectAgent={setSelectedId}
      onSendCommand={(aid, cmd) => getTransportForAgent(aid).sendTerminalInput(aid, cmd)}
      onFeedToThread={(aid, snippet) => {
        setSelectedId(aid);
        composer.setText(`Terminal output from ${aid}:\n${snippet}`);
        setPage("floor");
        showToast(`[ok] attached terminal tail to ${aid} composer`);
      }}
    />
    </Suspense>
  );
}

export function InboxPage({ studio, actions }: ViewProps) {
  const { setLayout, setPage, setSelectedId } = studio.nav;
  const { visibleAgents, visibleGates, visibleQuestions } = studio.model;
  const { handleRespondQuestion, handleDismissQuestion, handleResolveGate, enterRepoSuite } = actions;

  return (
    <ApprovalInboxView
      gates={visibleGates}
      questions={visibleQuestions}
      agents={visibleAgents}
      onResolve={(id, d, always) => void handleResolveGate(id, d, always)}
      onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
      onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
      onOpenThread={(agentId) => {
        setSelectedId(agentId);
        setLayout("studio");
        setPage("thread");
      }}
      onJumpToFloor={(repo, agentId) => {
        setLayout("studio");
        setPage("floor");
        enterRepoSuite(repo, agentId);
      }}
    />
  );
}
