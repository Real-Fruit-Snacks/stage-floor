/* What the connection reports: agents, approvals, questions, conversations, diffs and the model catalog. */

import { useRef, useState } from "react";
import type {
  AgentDiffSnapshot,
  ApprovalGate,
  AutomationItem,
  Checkpoint,
  FloorAgent,
  LiveToolInventory,
  ModelOption,
  PendingQuestionRequest,
  StudioProjectSummary,
  ThreadFamilySnapshot,
  ThreadTurn,
  VcsBranchRef,
  VcsStatusSummary
} from "../transport/types";
import {
  DEFAULT_MODEL_CATALOG,
  INITIAL_AGENTS,
  INITIAL_CHECKPOINTS,
  INITIAL_GATES,
  INITIAL_QUESTIONS,
  INITIAL_TURNS
} from "../transport/mock-adapter";
import { BASE_AGENT_IDS, type SavedWorkspace } from "./workspace";

export type ThreadData = ReturnType<typeof useThreadData>;

export function useThreadData(initialSaved: SavedWorkspace) {
  const [agents, setAgents] = useState<FloorAgent[]>(() => {
    const extra = (initialSaved?.spawnedAgents ?? []).filter((a) => !BASE_AGENT_IDS.has(a.id));
    return [...INITIAL_AGENTS, ...extra];
  });
  const [removedSandboxFloors, setRemovedSandboxFloors] = useState<string[]>([]);
  const [gates, setGates] = useState<ApprovalGate[]>(INITIAL_GATES);
  const [questions, setQuestions] = useState<PendingQuestionRequest[]>(INITIAL_QUESTIONS);
  const [turns, setTurns] = useState<ThreadTurn[]>(INITIAL_TURNS);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>(INITIAL_CHECKPOINTS);
  const [hydratingThreadId, setHydratingThreadId] = useState<string | null>(null);
  const [diffsByAgent, setDiffsByAgent] = useState<Record<string, AgentDiffSnapshot>>({});
  const [loadingDiffAgentId, setLoadingDiffAgentId] = useState<string | null>(null);
  const [vcsStatusByAgent, setVcsStatusByAgent] = useState<Record<string, VcsStatusSummary>>({});
  const [vcsBranchesByAgent, setVcsBranchesByAgent] = useState<Record<string, VcsBranchRef[]>>({});
  const [hasMoreHistoryByThread, setHasMoreHistoryByThread] = useState<Record<string, boolean>>({});
  const [familyByThread, setFamilyByThread] = useState<Record<string, ThreadFamilySnapshot>>({});
  const [loadingFamilyThreadId, setLoadingFamilyThreadId] = useState<string | null>(null);
  const [modelCatalog, setModelCatalog] = useState<ModelOption[]>(DEFAULT_MODEL_CATALOG);
  const [liveTools, setLiveTools] = useState<LiveToolInventory | null>(null);
  const [liveProjects, setLiveProjects] = useState<StudioProjectSummary[]>([]);
  const [liveAutomations, setLiveAutomations] = useState<AutomationItem[] | null>(null);
  // An answer that arrives after a newer request or another connection is dropped.
  const familyReqGenRef = useRef(0);
  const vcsReqGenRef = useRef(0);

  return {
    agents, setAgents,
    removedSandboxFloors, setRemovedSandboxFloors,
    gates, setGates,
    questions, setQuestions,
    turns, setTurns,
    checkpoints, setCheckpoints,
    hydratingThreadId, setHydratingThreadId,
    diffsByAgent, setDiffsByAgent,
    loadingDiffAgentId, setLoadingDiffAgentId,
    vcsStatusByAgent, setVcsStatusByAgent,
    vcsBranchesByAgent, setVcsBranchesByAgent,
    hasMoreHistoryByThread, setHasMoreHistoryByThread,
    familyByThread, setFamilyByThread,
    loadingFamilyThreadId, setLoadingFamilyThreadId,
    modelCatalog, setModelCatalog,
    liveTools, setLiveTools,
    liveProjects, setLiveProjects,
    liveAutomations, setLiveAutomations,
    familyReqGenRef, vcsReqGenRef
  };
}
