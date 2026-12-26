/* The conversation with the selected agent, beside the floor and in the split layout. */

import { memo } from "react";
import { LiveTranscript } from "../../components/LiveTranscript";
import { useComposerControls } from "../composer";
import { useStableActions } from "../stable-actions";
import type { ViewProps } from "./types";

const Transcript = memo(LiveTranscript);

export function AgentTranscript({ studio, actions, scrollRef, onTerminalOpened }: ViewProps & {
  /** The element that scrolls, if it is not the transcript itself. */
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onTerminalOpened: () => void;
}) {
  const { turns, hydratingThreadId, hasMoreHistoryByThread } = studio.threads;
  const { getTransportForAgent } = studio.link;
  const { visibleGates, visibleQuestions, selectedAgent, selectedAgentLive } = studio.model;
  const {
    handleRespondQuestion, handleDismissQuestion, handleImplementPlan, handleResolveGate, handleOpenFamilyThread
  } = actions;
  const composer = useComposerControls();

  const on = useStableActions({
    interrupt: () => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id),
    runInTerminal: (cmd: string) => {
      void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
        if (ok) onTerminalOpened();
      });
    },
    implementPlan: (planId: string) => handleImplementPlan(selectedAgent.id, planId),
    requestPlanRevision: () => {
      composer.replace("Please revise the plan: ", 24);
      composer.focus();
    },
    fetchTurnItemDetail: (itemId: string) => getTransportForAgent(selectedAgent.id).fetchTurnItemDetail!(selectedAgent.id, itemId),
    loadEarlierHistory: () => getTransportForAgent(selectedAgent.id).loadEarlierHistory!(selectedAgent.id)
  });
  const server = selectedAgentLive ? getTransportForAgent(selectedAgent.id) : null;

  return (
    <Transcript
      compact
      agent={selectedAgent}
      turns={turns}
      pendingGates={visibleGates}
      pendingQuestions={visibleQuestions}
      isHydrating={hydratingThreadId === selectedAgent.id}
      externalScrollRef={scrollRef}
      onInterrupt={on.interrupt}
      onRunInTerminal={on.runInTerminal}
      onResolveGate={handleResolveGate}
      onRespondQuestion={handleRespondQuestion}
      onDismissQuestion={handleDismissQuestion}
      onImplementPlan={on.implementPlan}
      onRequestPlanRevision={on.requestPlanRevision}
      onOpenSubagentThread={handleOpenFamilyThread}
      onFetchTurnItemDetail={server?.fetchTurnItemDetail ? on.fetchTurnItemDetail : undefined}
      hasMoreHistory={Boolean(hasMoreHistoryByThread[selectedAgent.id])}
      onLoadEarlierHistory={server?.loadEarlierHistory ? on.loadEarlierHistory : undefined}
    />
  );
}
