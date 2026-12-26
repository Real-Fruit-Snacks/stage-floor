/* Pin, settle, archive, rename, delete and open threads. A live thread changes on its server, a sandbox one here. */

import { makeAppearanceKey } from "../../engine/persistence";
import { formatShortAgentId } from "../../transport/t3code-adapter";
import type { FloorAgent, ThreadSearchHit } from "../../transport/types";
import { same } from "../still";
import type { StudioState } from "../studio-state";

export type ThreadActions = ReturnType<typeof threadActions>;

export function threadActions({ link, threads, workspace, nav, dialogs, model, notices }: StudioState) {
  const { connStatus, fleetRef, transportRef, getTransportForAgent } = link;
  const { agents, setAgents, setGates, setQuestions, familyByThread } = threads;
  const { setSettings, customAppearancesRef } = workspace;
  const { activeRepo, setActiveRepo, selectedId, setSelectedId, setLayout, setPage, setMobileDrawerOpen } = nav;
  const { setDestructive } = dialogs;
  const { isAgentLive, selectedAgent } = model;
  const { showToast } = notices;

  const handleTogglePinThread = async (agent: FloorAgent) => {
    const nextPinned = !agent.pinnedAt;
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadPinned) {
      await tr.setThreadPinned(agent.id, nextPinned);
      return;
    }
    setAgents((prev) =>
      prev.map((a) => (a.id === agent.id ? { ...a, pinnedAt: nextPinned ? new Date().toISOString() : null } : a))
    );
    showToast(nextPinned ? `[ok] pinned ${agent.name}` : `[ok] unpinned ${agent.name}`);
  };

  const handleToggleSettleThread = async (agent: FloorAgent) => {
    const nextSettled = agent.state !== "sleeping";
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadSettled) {
      await tr.setThreadSettled(agent.id, nextSettled);
      return;
    }
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agent.id ? { ...a, state: nextSettled ? "sleeping" : "idle", bubble: nextSettled ? "zZ · settled" : "ready" } : a
      )
    );
    showToast(nextSettled ? `[ok] settled ${agent.name}` : `[ok] unsettled ${agent.name}`);
  };

  const handleArchiveThread = async (agent: FloorAgent) => {
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadArchived) {
      const ok = await tr.setThreadArchived(agent.id, true);
      if (ok) setSelectedId((cur) => (cur === agent.id ? null : cur));
      return;
    }
    setAgents((prev) => prev.filter((a) => a.id === "ORCH-01" || a.id !== agent.id));
    setGates((prev) => prev.filter((g) => g.agentId !== agent.id));
    setQuestions((prev) => prev.filter((q) => q.agentId !== agent.id));
    setSelectedId((cur) => (cur === agent.id ? null : cur));
    showToast(`[ok] archived ${agent.name}`);
  };

  const handleUnarchiveThread = async (agent: FloorAgent) => {
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadArchived) {
      await tr.setThreadArchived(agent.id, false);
      return;
    }
    setAgents((prev) => prev.map((a) => (a.id === agent.id ? { ...a, archivedAt: null } : a)));
    showToast(`[ok] restored ${agent.name}`);
  };

  const handleRenameThread = async (agent: FloorAgent, nextTitle: string): Promise<boolean> => {
    const clean = nextTitle.trim();
    if (!clean) return false;
    const oldAppKey = makeAppearanceKey(agent.repo, agent.name);
    const newShort = clean.slice(0, 18);
    const newAppKey = makeAppearanceKey(agent.repo, newShort);
    const preserved = customAppearancesRef.current[agent.id] ?? customAppearancesRef.current[oldAppKey];
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.renameThread) {
      // Optimistically update both ref AND settings before RPC so mid-flight re-renders
      // cannot overwrite customAppearancesRef before synchronous shell_snapshot runs.
      const prevMap = customAppearancesRef.current;
      if (preserved && oldAppKey !== newAppKey) {
        const nextMap = { ...prevMap, [newAppKey]: preserved, [agent.id]: preserved };
        customAppearancesRef.current = nextMap;
        setSettings((prev) => ({
          ...prev,
          customAppearances: { ...(prev.customAppearances ?? {}), [newAppKey]: preserved, [agent.id]: preserved }
        }));
      }
      const ok = await tr.renameThread(agent.id, clean);
      if (!ok && preserved && oldAppKey !== newAppKey) {
        customAppearancesRef.current = prevMap;
        setSettings((prev) => {
          const rolled = { ...(prev.customAppearances ?? {}) };
          if (prevMap[newAppKey]) rolled[newAppKey] = prevMap[newAppKey];
          else delete rolled[newAppKey];
          if (prevMap[agent.id]) rolled[agent.id] = prevMap[agent.id];
          else delete rolled[agent.id];
          return { ...prev, customAppearances: rolled };
        });
      }
      return ok;
    }
    if (preserved && oldAppKey !== newAppKey) {
      customAppearancesRef.current = { ...customAppearancesRef.current, [newAppKey]: preserved, [agent.id]: preserved };
      setSettings((prev) => ({
        ...prev,
        customAppearances: { ...(prev.customAppearances ?? {}), [newAppKey]: preserved, [agent.id]: preserved }
      }));
    }
    setAgents((prev) => prev.map((a) => (a.id === agent.id ? { ...a, name: newShort, fullTitle: clean } : a)));
    showToast(`[ok] renamed thread -> "${clean}"`);
    return true;
  };

  const handleRequestDeleteThread = (agent: FloorAgent) => {
    const live = isAgentLive(agent);
    setDestructive({
      title: `DELETE THREAD "${agent.name.toUpperCase()}"?`,
      body: live
        ? `Permanently deletes "${agent.fullTitle || agent.name}" (${formatShortAgentId(agent.id)}) and its conversation history from T3 Code. Your repository files on disk are not deleted.`
        : `Removes sandbox bay "${agent.name}" from this session.`,
      confirmLabel: "Delete Thread",
      still: (now) => {
        const current = now.model.allAgents.find((a) => a.id === agent.id);
        return same(current, agent, ["name", "fullTitle"]) && now.model.isAgentLive(current) === live;
      },
      onConfirm: () => {
        const tr = getTransportForAgent(agent.id);
        if (live && tr.deleteThread) {
          void tr.deleteThread(agent.id).then((ok) => {
            if (ok) setSelectedId((cur) => (cur === agent.id ? null : cur));
          });
          return;
        }
        setAgents((prev) => prev.filter((a) => a.id === "ORCH-01" || a.id !== agent.id));
        setGates((prev) => prev.filter((g) => g.agentId !== agent.id));
        setQuestions((prev) => prev.filter((q) => q.agentId !== agent.id));
        setSelectedId((cur) => (cur === agent.id ? null : cur));
        showToast(`[ok] deleted ${agent.name}`);
      }
    });
  };

  const handleOpenSearchedThread = (hit: ThreadSearchHit) => {
    const ok = transportRef.current.openSearchedThread?.(hit.threadId);
    if (!ok) {
      showToast(`[!] could not open thread "${hit.title}"`);
      return;
    }
    setSelectedId(hit.threadId);
    setLayout("studio");
    setPage("thread");
    setMobileDrawerOpen(false);
  };

  const handleOpenFamilyThread = (threadId: string) => {
    if (!threadId) return;
    if (threadId === selectedAgent.id) return;
    const tr = getTransportForAgent(threadId);
    if (connStatus === "connected" || Boolean(fleetRef.current?.resolveTransportForAgent(threadId))) {
      const ok = tr.openFamilyThread?.(threadId) ?? tr.openSearchedThread?.(threadId);
      if (!ok) {
        showToast(`[!] could not hydrate family thread ${formatShortAgentId(threadId)}`);
        return;
      }
    } else if (!agents.some((a) => a.id === threadId)) {
      showToast(`[!] thread ${formatShortAgentId(threadId)} not found`);
      return;
    }
    const targetNode =
      familyByThread[selectedAgent.id]?.nodes.find((n) => n.id === threadId) ??
      agents.find((a) => a.id === threadId);
    if (targetNode && activeRepo !== "all") {
      const targetSuiteKey = connStatus === "connected" ? (targetNode.projectId ?? targetNode.repo) : targetNode.repo;
      if (targetSuiteKey && targetSuiteKey !== activeRepo && targetNode.repo !== activeRepo) {
        setActiveRepo(targetSuiteKey);
      }
    }
    setSelectedId(threadId);
    setMobileDrawerOpen(false);
  };

  /** A click on an agent in the sidebar. A second click lets go of it. */
  const toggleRosterAgent = (agent: FloorAgent, suiteKey: string) => {
    if (agent.id === selectedId) {
      setSelectedId(null);
      return;
    }
    setSelectedId(agent.id);
    if (activeRepo !== "all" && activeRepo !== suiteKey && activeRepo !== agent.repo) {
      setActiveRepo(suiteKey);
    }
  };

  return {
    toggleRosterAgent, handleTogglePinThread, handleToggleSettleThread, handleArchiveThread, handleUnarchiveThread, handleRenameThread,
    handleRequestDeleteThread, handleOpenSearchedThread, handleOpenFamilyThread
  };
}
