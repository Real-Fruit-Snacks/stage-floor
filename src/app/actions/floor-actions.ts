/* Enter, pin, archive, delete and rename project floors. */

import { HQ_FLOOR_KEY, isStudioStaff, resolveFloorDisplayName } from "../../engine/suites";
import type { StageTransport, StudioProjectSummary } from "../../transport/types";
import { same, type StudioNow } from "../still";
import type { StudioState } from "../studio-state";

export type FloorActions = ReturnType<typeof floorActions>;

export function floorActions({ link, threads, workspace, nav, dialogs, model, notices }: StudioState) {
  const { connStatus, connStatusRef, fleetRef, transportRef } = link;
  const { agents, setAgents, setRemovedSandboxFloors, setGates, setQuestions } = threads;
  const { settings, setSettings } = workspace;
  const { layout, page, setPage, selectedId, setSelectedId, setActiveRepo } = nav;
  const { setDestructive, setRenameFloorReq } = dialogs;
  const { allProjects, visibleAgents, pinnedRepoSet, repoSuites } = model;
  const { showToast } = notices;

  const resolveLiveProjectTarget = (idOrRepo: string): StudioProjectSummary | undefined =>
    allProjects.find((p) => p.id === idOrRepo) ??
    allProjects.find((p) => !p.archivedAt && p.title === idOrRepo) ??
    allProjects.find((p) => p.title === idOrRepo);

  const resolveProjectTransport = (
    idOrRepo: string,
    matchedProj?: StudioProjectSummary
  ): { isLive: boolean; transport: StageTransport; isSecondary: boolean } => {
    const fleetHit =
      fleetRef.current?.resolveTransportForProject(matchedProj?.id ?? idOrRepo) ??
      (matchedProj?.hostId && matchedProj.hostId !== "primary"
        ? (() => {
            const tr = fleetRef.current?.getTransport(matchedProj.hostId!);
            const st = fleetRef.current?.getHostStatus(matchedProj.hostId!);
            return tr && st ? { hostId: matchedProj.hostId!, status: st, transport: tr } : null;
          })()
        : null);
    if (fleetHit) {
      return {
        isLive: fleetHit.status === "connected",
        transport: fleetHit.transport,
        isSecondary: true
      };
    }
    return {
      isLive: connStatus === "connected",
      transport: transportRef.current,
      isSecondary: false
    };
  };

  const handleTogglePinFloor = async (idOrRepo: string) => {
    const matchedProj = resolveLiveProjectTarget(idOrRepo);
    const { isLive, transport: targetTransport } = resolveProjectTransport(idOrRepo, matchedProj);
    const targetKey = isLive ? (matchedProj?.id ?? idOrRepo) : (matchedProj?.title ?? idOrRepo);
    const nextPinned = !pinnedRepoSet.has(targetKey);
    if (isLive && targetTransport.setProjectPinned) {
      await targetTransport.setProjectPinned(targetKey, nextPinned);
      return;
    }
    setSettings((prev) => {
      const cur = new Set(prev.pinnedFloors ?? []);
      if (nextPinned) cur.add(targetKey);
      else cur.delete(targetKey);
      return { ...prev, pinnedFloors: [...cur] };
    });
    const label = resolveFloorDisplayName(targetKey, settings.floorDisplayNames);
    showToast(nextPinned ? `[ok] pinned floor "${label}" to top` : `[ok] unpinned floor "${label}"`);
  };

  const handleArchiveFloor = async (idOrRepo: string, archived: boolean) => {
    const matchedProj = resolveLiveProjectTarget(idOrRepo);
    const { isLive, transport: targetTransport } = resolveProjectTransport(idOrRepo, matchedProj);
    const targetKey = isLive ? (matchedProj?.id ?? idOrRepo) : (matchedProj?.title ?? idOrRepo);
    const repoTitle = matchedProj?.title ?? idOrRepo;
    if (isLive && targetTransport.setProjectArchived) {
      const ok = await targetTransport.setProjectArchived(targetKey, archived);
      if (ok && archived) {
        setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
      }
      return;
    }
    setSettings((prev) => {
      const cur = new Set(prev.archivedFloors ?? []);
      if (archived) cur.add(targetKey);
      else cur.delete(targetKey);
      return { ...prev, archivedFloors: [...cur] };
    });
    if (archived) {
      setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
      setSelectedId((cur) => {
        if (!cur || cur === "ORCH-01") return cur;
        const hit = agents.find((a) => a.id === cur);
        return hit && hit.repo === repoTitle ? null : cur;
      });
    }
    const label = resolveFloorDisplayName(repoTitle, settings.floorDisplayNames);
    showToast(archived ? `[ok] archived floor "${label}" (threads kept)` : `[ok] restored floor "${label}"`);
  };

  const handleRequestDeleteFloor = (idOrRepo: string, displayName: string) => {
    const matchedProj = resolveLiveProjectTarget(idOrRepo);
    const { isLive, transport: targetTransport } = resolveProjectTransport(idOrRepo, matchedProj);
    const targetKey = isLive ? (matchedProj?.id ?? idOrRepo) : (matchedProj?.title ?? idOrRepo);
    const repoTitle = matchedProj?.title ?? idOrRepo;
    if (!isLive && (matchedProj || targetTransport !== transportRef.current || connStatusRef.current !== "demo")) {
      return showToast("[!] Reconnect to the project before deleting it.");
    }
    const countThreads = (now: Pick<StudioNow, "model" | "threads">) => isLive
      ? (now.model.allProjects.find((p) => p.id === matchedProj?.id)?.threadCount
        ?? now.model.allAgents.filter((a) => a.projectId === matchedProj?.id).length)
      : now.threads.agents.filter((a) => !isStudioStaff(a) && a.repo === repoTitle).length;
    const threadCount = countThreads({ model, threads });
    const pathNote = matchedProj?.workspaceRoot ? ` (${matchedProj.workspaceRoot})` : "";
    setDestructive({
      title: `Delete “${displayName}”?`,
      body: isLive
        ? `This permanently deletes the project${pathNote} and all its threads from T3 Code. You’ll lose the conversation history for ${threadCount} thread${threadCount === 1 ? "" : "s"}. Files on disk stay in place.`
        : `This removes the sandbox floor and ${threadCount} agent${threadCount === 1 ? "" : "s"} from this session. Board tasks and shared Hive data stay in place.`,
      confirmLabel: "Delete floor",
      still: (now) => now.link.connStatus === connStatus && countThreads(now) === threadCount
        && now.workspace.settings.floorDisplayNames?.[targetKey] === settings.floorDisplayNames?.[targetKey]
        && same(now.model.allProjects.find((p) => p.id === matchedProj?.id), matchedProj, ["title", "workspaceRoot"]),
      onConfirm: () => {
        if (isLive) {
          const current = resolveProjectTransport(targetKey, matchedProj);
          if (current.transport !== targetTransport || !current.isLive || !targetTransport.deleteProject ||
            (!current.isSecondary && connStatusRef.current !== "connected")) {
            return showToast("[!] The connection changed. Reopen the project before deleting it.");
          }
          void targetTransport.deleteProject(targetKey, true).then((ok) => {
            if (!ok) return showToast("[!] T3 Code did not confirm deletion. Check the project list.");
            setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
          }).catch(() => showToast("[x] Could not delete the project. Check the connection."));
          return;
        }
        if (targetTransport !== transportRef.current || connStatusRef.current !== "demo") {
          return showToast("[!] Reopen the floor from the sandbox to delete it.");
        }
        const removedIds = new Set(agents.filter((a) => !isStudioStaff(a) && a.repo === repoTitle).map((a) => a.id));
        setRemovedSandboxFloors(prev => [...new Set([...prev, repoTitle])]);
        setAgents(prev => prev.filter(a => isStudioStaff(a) || a.repo !== repoTitle));
        setGates((prev) => prev.filter((g) => !removedIds.has(g.agentId)));
        setQuestions((prev) => prev.filter((q) => !removedIds.has(q.agentId)));
        setSelectedId((cur) => (cur && removedIds.has(cur) ? null : cur));
        setSettings((prev) => ({
          ...prev,
          archivedFloors: (prev.archivedFloors ?? []).filter((r) => r !== repoTitle),
          pinnedFloors: (prev.pinnedFloors ?? []).filter((r) => r !== repoTitle)
        }));
        setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
        showToast(`[ok] deleted floor "${displayName}"`);
      }
    });
  };

  const saveFloorDisplayName = (repoKey: string, nextName: string, confirmed = false) => {
    const clean = nextName.trim();
    const matchedSuite = repoSuites.find((s) => s.suiteKey === repoKey || s.projectId === repoKey || s.repo === repoKey);
    const defaultName = repoKey === HQ_FLOOR_KEY ? "Project floors" : (matchedSuite?.repo ?? repoKey);
    if (!confirmed && (!clean || clean === defaultName) && settings.floorDisplayNames?.[repoKey]) {
      setDestructive({
        title: "Reset the floor name?",
        body: `The floor will be called “${defaultName}” on this device. Your repository name stays the same.`,
        confirmLabel: "Reset name",
        still: (now) => now.workspace.settings.floorDisplayNames?.[repoKey] === settings.floorDisplayNames?.[repoKey]
          && now.model.repoSuites.find((s) => s.suiteKey === matchedSuite?.suiteKey)?.repo === matchedSuite?.repo,
        onConfirm: () => saveFloorDisplayName(repoKey, "", true)
      });
      return;
    }
    setSettings((prev) => {
      const nextMap = { ...(prev.floorDisplayNames ?? {}) };
      if (!clean || clean === defaultName) {
        delete nextMap[repoKey];
      } else {
        nextMap[repoKey] = clean;
      }
      return { ...prev, floorDisplayNames: nextMap };
    });
    setRenameFloorReq(null);
    showToast(
      !clean || clean === defaultName
        ? `[ok] reset floor name to ${defaultName}`
        : `[ok] renamed floor -> ${clean}`
    );
  };

  const enterRepoSuite = (suiteKeyOrRepo: string, targetAgentId?: string) => {
    setActiveRepo(suiteKeyOrRepo);
    if (targetAgentId) {
      setSelectedId(targetAgentId);
    } else if (selectedId && selectedId !== "ORCH-01") {
      const cur = visibleAgents.find((a) => a.id === selectedId);
      if (!cur || (cur.projectId !== suiteKeyOrRepo && cur.repo !== suiteKeyOrRepo)) {
        setSelectedId(null);
      }
    }
    if (layout === "studio" && page !== "floor" && page !== "tasks") {
      setPage("floor");
    }
  };

  /** Mission control follows several threads at once. Each server hears only about its own. */
  const handleWatchedAgentsChange = (ids: string[]) => {
    const primaryIds: string[] = [];
    const secondaryIds: string[] = [];
    for (const id of ids) {
      if (!id || id === "ORCH-01" || id === "FRONT-01") continue;
      if (fleetRef.current?.resolveTransportForAgent(id)) {
        secondaryIds.push(id);
      } else {
        primaryIds.push(id);
      }
    }
    transportRef.current.setWatchedThreads?.(primaryIds);
    fleetRef.current?.setWatchedThreads(secondaryIds);
  };

  return {
    handleTogglePinFloor, handleArchiveFloor, handleRequestDeleteFloor, saveFloorDisplayName, enterRepoSuite,
    handleWatchedAgentsChange
  };
}
