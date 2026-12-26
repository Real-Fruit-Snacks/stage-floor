/* Asks the server for more about the selected thread: its history, terminal, diff, branches and family. */

import { useCallback, useEffect, useRef } from "react";
import type { Navigation } from "./navigation";
import type { StudioModel } from "./studio-model";
import type { ThreadData } from "./thread-data";
import type { TransportLink } from "./transport-link";

export type Inspection = ReturnType<typeof useThreadInspection>;

export function useThreadInspection({ link, threads, nav, model }: {
  link: TransportLink;
  threads: ThreadData;
  nav: Navigation;
  model: Pick<StudioModel, "selectedAgent" | "selectedAgentLive">;
}) {
  const { connStatus, transportRef, getTransportForAgent } = link;
  const {
    setHydratingThreadId, setLoadingDiffAgentId, setVcsStatusByAgent, setVcsBranchesByAgent, setFamilyByThread,
    setLoadingFamilyThreadId, familyReqGenRef, vcsReqGenRef
  } = threads;
  const { layout, page, selectedId, splitTab, floorChatOpen } = nav;
  const { selectedAgent, selectedAgentLive } = model;
  const selectedAgentId = selectedAgent?.id;

  // Automatically attach live t3code PTY stream when inspecting a thread in Terminal Deck or Classic Split
  useEffect(() => {
    if (!selectedAgentLive || !selectedAgentId) return;
    if (page === "pty" || layout === "split") {
      getTransportForAgent(selectedAgentId).attachTerminal?.(selectedAgentId);
    }
  }, [selectedAgentLive, page, layout, selectedAgentId, getTransportForAgent]);

  // Automatically subscribe to live t3code thread history & streaming events when viewing Thread Timeline, Split chat, or Floor Live Chat drawer
  const inspectingThread =
    page === "thread" ||
    (layout === "split" && splitTab === "chat") ||
    (layout === "studio" && page === "floor" && floorChatOpen);
  const liveThreadTarget = selectedAgentLive && inspectingThread && selectedAgent ? selectedAgent.id : null;

  const prevSelectedIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevSelectedIdRef.current;
    prevSelectedIdRef.current = selectedId;
    if (prev && prev !== selectedId) {
      getTransportForAgent(prev).releaseSearchedThread?.(prev);
    }
  }, [selectedId, getTransportForAgent]);

  useEffect(() => {
    if (!liveThreadTarget) {
      transportRef.current.unsubscribeThread?.();
      setHydratingThreadId(null);
      return;
    }
    const tr = getTransportForAgent(liveThreadTarget);
    setHydratingThreadId(liveThreadTarget);
    tr.subscribeThread?.(liveThreadTarget);
    return () => {
      tr.unsubscribeThread?.(liveThreadTarget);
    };
  }, [liveThreadTarget, getTransportForAgent, transportRef, setHydratingThreadId]);

  // Automatically fetch live t3code git diff preview when inspecting Git & Diffs or Classic Split diff tab
  const inspectingDiff = page === "diffs" || (layout === "split" && splitTab === "diff");
  const liveDiffTarget = selectedAgentLive && inspectingDiff && selectedAgent ? selectedAgent.id : null;

  useEffect(() => {
    if (!liveDiffTarget) {
      setLoadingDiffAgentId(null);
      return;
    }
    setLoadingDiffAgentId(liveDiffTarget);
    getTransportForAgent(liveDiffTarget).requestDiffPreview?.(liveDiffTarget);
  }, [liveDiffTarget, getTransportForAgent, setLoadingDiffAgentId]);

  const fetchVcsForAgent = useCallback(async (agentId: string) => {
    if (!agentId || agentId === "ORCH-01" || agentId === "FRONT-01") return;
    const reqGen = ++vcsReqGenRef.current;
    const tr = getTransportForAgent(agentId);
    const [status, branches] = await Promise.all([
      tr.getVcsStatus?.(agentId) ?? Promise.resolve(null),
      tr.listVcsBranches?.(agentId) ?? Promise.resolve([])
    ]);
    if (vcsReqGenRef.current !== reqGen) return;
    if (status) {
      setVcsStatusByAgent((prev) => ({ ...prev, [agentId]: status }));
    }
    if (branches && branches.length > 0) {
      setVcsBranchesByAgent((prev) => ({ ...prev, [agentId]: branches }));
    }
  }, [getTransportForAgent, vcsReqGenRef, setVcsStatusByAgent, setVcsBranchesByAgent]);

  const vcsTarget =
    page === "diffs" &&
    selectedAgent &&
    selectedAgent.id !== "ORCH-01" &&
    selectedAgent.id !== "FRONT-01"
      ? selectedAgent.id
      : null;

  useEffect(() => {
    if (!vcsTarget) return;
    void fetchVcsForAgent(vcsTarget);
  }, [vcsTarget, selectedAgentLive, fetchVcsForAgent]);

  const fetchThreadFamily = useCallback(async (threadId: string) => {
    if (!threadId || threadId === "ORCH-01" || threadId === "FRONT-01") return;
    const tr = getTransportForAgent(threadId);
    if (!tr.getThreadFamily) return;
    const reqGen = ++familyReqGenRef.current;
    setLoadingFamilyThreadId(threadId);
    try {
      const snap = await tr.getThreadFamily(threadId);
      if (familyReqGenRef.current !== reqGen) return;
      if (snap) {
        setFamilyByThread((prev) => ({ ...prev, [threadId]: snap }));
      }
    } finally {
      if (familyReqGenRef.current === reqGen) {
        setLoadingFamilyThreadId(null);
      }
    }
  }, [getTransportForAgent, familyReqGenRef, setFamilyByThread, setLoadingFamilyThreadId]);

  const inspectingFamily = page === "thread" || (layout === "split" && splitTab === "family");
  const familyTarget =
    inspectingFamily &&
    selectedAgent &&
    selectedAgent.id !== "ORCH-01" &&
    selectedAgent.id !== "FRONT-01"
      ? selectedAgent.id
      : null;

  useEffect(() => {
    if (!familyTarget) {
      setLoadingFamilyThreadId(null);
      return;
    }
    void fetchThreadFamily(familyTarget);
  }, [familyTarget, connStatus, fetchThreadFamily, setLoadingFamilyThreadId]);

  return { fetchVcsForAgent, fetchThreadFamily };
}
