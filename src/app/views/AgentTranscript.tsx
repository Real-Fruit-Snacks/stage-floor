/* The conversation with the selected agent, beside the floor and in the split layout. */

import { LiveTranscript } from "../../components/LiveTranscript";
import { useComposerControls } from "../composer";
import type { ViewProps } from "./types";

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

  return (
    <LiveTranscript
      compact
      agent={selectedAgent}
      turns={turns}
      pendingGates={visibleGates}
      pendingQuestions={visibleQuestions}
      isHydrating={hydratingThreadId === selectedAgent.id}
      externalScrollRef={scrollRef}
      onInterrupt={() => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id)}
      onRunInTerminal={(cmd) => {
        void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
          if (ok) onTerminalOpened();
        });
      }}
      onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
      onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
      onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
      onImplementPlan={(planId) => handleImplementPlan(selectedAgent.id, planId)}
      onRequestPlanRevision={() => {
        composer.replace("Please revise the plan: ", 24);
        composer.focus();
      }}
      onOpenSubagentThread={handleOpenFamilyThread}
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
    />
  );
}
