/* Answers to approvals, questions and plans, and how one agent works: its mode, permissions and model. */

import type { InteractionMode, ModelOption, PermissionMode, ThinkingLevel } from "../../transport/types";
import type { StudioState } from "../studio-state";

export type RequestActions = ReturnType<typeof requestActions>;

/** The command-line tool that runs a provider's models. */
export function cliForProvider(providerId: string): string {
  const pLow = providerId.toLowerCase();
  if (pLow.includes("codex")) return "codex-cli";
  if (pLow.includes("gemini") || pLow.includes("antigravity")) return "antigravity";
  if (pLow.includes("ollama") || pLow.includes("opencode")) return "opencode";
  return pLow.includes("claude") ? "claude-code" : providerId;
}

export function requestActions({ link, threads, floor, replay, model, notices }: StudioState) {
  const { getTransportForAgent, getTransportForGate } = link;
  const { setAgents } = threads;
  const { floorRef, pulseAgentTelemetry } = floor;
  const { record: recordDvr } = replay;
  const { allAgents, allGates, allQuestions, selectedAgent } = model;
  const { showToast, pushTicker } = notices;

  const handleRespondQuestion = async (
    requestId: string,
    answers: Record<string, string | string[]>
  ): Promise<boolean> => {
    const req = allQuestions.find((q) => q.id === requestId);
    const targetAgentId = req?.agentId ?? selectedAgent.id;
    const ok = await getTransportForAgent(targetAgentId).respondUserInput?.(targetAgentId, requestId, answers);
    if (!ok) return false;
    setAgents((prev) =>
      prev.map((a) => (a.id === targetAgentId ? { ...a, state: "typing", bubble: "continuing..." } : a))
    );
    floorRef.current?.spawnFx(targetAgentId, "ok");
    pushTicker(`${req?.agentName ?? targetAgentId} question answered`);
    return true;
  };

  const handleDismissQuestion = async (requestId: string): Promise<boolean> => {
    const req = allQuestions.find((q) => q.id === requestId);
    const targetAgentId = req?.agentId ?? selectedAgent.id;
    return Boolean(await getTransportForAgent(targetAgentId).dismissUserInput?.(targetAgentId, requestId));
  };

  const handleSetInteractionMode = async (agentId: string, mode: InteractionMode): Promise<boolean> => {
    const tr = getTransportForAgent(agentId);
    if (agentId !== "ORCH-01" && agentId !== "FRONT-01" && tr.setInteractionMode) {
      const ok = await tr.setInteractionMode(agentId, mode);
      if (!ok) return false;
    } else {
      showToast(`[ok] switched mode -> ${mode === "plan" ? "Plan Mode" : "Build Mode"}`);
    }
    setAgents((prev) => prev.map((a) => (a.id === agentId ? { ...a, interactionMode: mode } : a)));
    return true;
  };

  const handleSetRuntimeMode = async (agentId: string, mode: PermissionMode): Promise<boolean> => {
    const tr = getTransportForAgent(agentId);
    if (agentId !== "ORCH-01" && agentId !== "FRONT-01" && tr.setRuntimeMode) {
      const ok = await tr.setRuntimeMode(agentId, mode);
      if (!ok) return false;
    }
    setAgents((prev) => prev.map((a) => (a.id === agentId ? { ...a, permissionMode: mode } : a)));
    return true;
  };

  const handleUpdateThreadModel = async (
    agentId: string,
    modelId: string,
    thinkingLevel: ThinkingLevel,
    modelOpt?: ModelOption
  ): Promise<boolean> => {
    const provId = modelOpt?.providerId ?? allAgents.find((a) => a.id === agentId)?.providerId ?? "claude";
    const cliForProv = cliForProvider(provId);
    const tr = getTransportForAgent(agentId);
    if (agentId !== "ORCH-01" && agentId !== "FRONT-01" && tr.updateThreadModel) {
      const ok = await tr.updateThreadModel(agentId, modelId, thinkingLevel, {
        providerId: provId,
        instanceId: modelOpt?.instanceId,
        effortKey: modelOpt?.effortKey
      });
      if (!ok) return false;
    }
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId
          ? {
              ...a,
              providerId: provId,
              providerInstanceId: modelOpt?.instanceId ?? a.providerInstanceId,
              cli: cliForProv,
              model: modelOpt?.label ?? modelId,
              thinkingLevel
            }
          : a
      )
    );
    return true;
  };

  const handleImplementPlan = async (agentId: string, planId: string): Promise<boolean> => {
    const ok = await getTransportForAgent(agentId).implementPlan?.(agentId, planId);
    if (!ok) return false;
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId ? { ...a, interactionMode: "default", hasActionableProposedPlan: false, state: "typing" } : a
      )
    );
    floorRef.current?.spawnFx(agentId, "gear");
    const targetName = allAgents.find((a) => a.id === agentId)?.name ?? selectedAgent.name;
    pushTicker(`${targetName} implementing plan ${planId}`);
    return true;
  };

  const handleSearchProjectEntries = async (agentIdOrRepo: string, query: string) => {
    return (await getTransportForAgent(agentIdOrRepo).searchProjectEntries?.(agentIdOrRepo, query, 24)) ?? [];
  };

  const handleResolveGate = async (gateId: string, decision: "approved" | "denied", always = false): Promise<boolean> => {
    const gate = allGates.find((g) => g.id === gateId);
    if (gate && gate.status !== "pending") return false;
    const targetTransport = getTransportForGate(gateId);
    const ok = await targetTransport.resolveGate(gateId, decision, always);
    if (!ok) return false;
    if (gate) {
      setAgents((prev) =>
        prev.map((a) =>
          a.id === gate.agentId
            ? { ...a, state: decision === "approved" ? "typing" : "idle", bubble: decision === "approved" ? "[ok] running tests" : "gate denied" }
            : a
        )
      );
      floorRef.current?.spawnFx(gate.agentId, decision === "approved" ? "ok" : "fail");
      floorRef.current?.sayTransient(gate.agentId, decision === "approved" ? "[ok] running tests" : "gate denied", 3.4);
      pulseAgentTelemetry(
        gate.agentId,
        decision === "approved" ? "bash" : "error",
        decision === "approved" ? "ok approved" : "x denied",
        decision === "approved" ? "ok" : "fail"
      );
      recordDvr({
        kind: "gate",
        agentId: gate.agentId,
        agentName: gate.agentName,
        repo: allAgents.find((a) => a.id === gate.agentId)?.repo ?? "stage-floor",
        state: decision === "approved" ? "typing" : "idle",
        bubble: decision === "approved" ? "gate approved" : "gate denied",
        summary: `Operator ${decision} gate: ${gate.command}`,
        tone: decision === "approved" ? "ok" : "bad"
      });
      pushTicker(`${gate.agentName} gate ${decision}: ${gate.command}`);
    }
    showToast(`[${decision === "approved" ? "ok" : "x"}] ${gate?.agentName ?? gateId} ${decision}`);
    return true;
  };

  return {
    handleRespondQuestion, handleDismissQuestion, handleSetInteractionMode, handleSetRuntimeMode, handleUpdateThreadModel,
    handleImplementPlan, handleSearchProjectEntries, handleResolveGate
  };
}
