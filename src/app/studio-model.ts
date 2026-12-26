/* What the pages show, worked out from the lists: visible agents, floors, open requests and the selected agent. */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ArchivedFloorItem } from "../components/BuildingDirectoryView";
import { reconstructFloorStateAt } from "../engine/dvr";
import { applyFloorLayoutToAgents, resolveEffectiveWorldId } from "../engine/floor-layout";
import { DEFAULT_PROMPT_TEMPLATES } from "../engine/persistence";
import type { useSessionReplay } from "../engine/session-replay";
import {
  buildRepoDirectorySummaries,
  filterVisibleStudioInbox,
  getRepoSuiteTheme,
  HQ_FLOOR_KEY,
  isStudioStaff,
  resolveFloorDisplayName
} from "../engine/suites";
import { SANDBOX_SKILLS } from "../transport/mock-adapter";
import type { FloorAgent, HostConnectionInfo, StudioProjectSummary, StudioSettings } from "../transport/types";
import type { Fleet } from "./fleet";
import type { Navigation } from "./navigation";
import { sameItems, useSame } from "./same";
import type { Services } from "./services";
import type { ThreadData } from "./thread-data";
import type { TransportLink } from "./transport-link";
import type { Workspace } from "./workspace";

export type StudioModel = ReturnType<typeof useStudioModel>;

/** The local hour, for a sky that follows the time of day. */
function useSkyHour(skyMode: StudioSettings["skyMode"]): number {
  const [skyHour, setSkyHour] = useState<number>(() => new Date().getHours());
  useEffect(() => {
    if (skyMode !== "auto") return;
    setSkyHour(new Date().getHours());
    const id = window.setInterval(() => {
      setSkyHour(new Date().getHours());
    }, 60_000);
    return () => window.clearInterval(id);
  }, [skyMode]);
  return skyHour;
}

export function useStudioModel({ link, threads, workspace, nav, fleet, services, replay }: {
  link: TransportLink;
  threads: ThreadData;
  workspace: Workspace;
  nav: Navigation;
  fleet: Fleet;
  services: Services;
  replay: ReturnType<typeof useSessionReplay>;
}) {
  const { connStatus, connDetail, activeProfile, lastServerUrl } = link;
  const { agents, gates, questions, removedSandboxFloors, liveProjects, liveTools } = threads;
  const { settings, worldId, tasks } = workspace;
  const { selectedId, activeRepo } = nav;
  const { fleetHosts, fleetAgents, fleetProjects, fleetGates, fleetQuestions } = fleet;
  const { localSettings } = services;
  const skyHour = useSkyHour(settings.skyMode);

  const allAgents = useMemo(() => {
    if (fleetAgents.length === 0) return agents;
    const seen = new Set(agents.map((a) => a.id));
    return [...agents, ...fleetAgents.filter((a) => !seen.has(a.id))];
  }, [agents, fleetAgents]);

  const allGates = useMemo(() => {
    if (fleetGates.length === 0) return gates;
    const seen = new Set(gates.map((g) => g.id));
    return [...gates, ...fleetGates.filter((g) => !seen.has(g.id))];
  }, [gates, fleetGates]);

  const allQuestions = useMemo(() => {
    if (fleetQuestions.length === 0) return questions;
    const seen = new Set(questions.map((q) => q.id));
    return [...questions, ...fleetQuestions.filter((q) => !seen.has(q.id))];
  }, [questions, fleetQuestions]);

  const allProjects = useMemo(() => {
    if (fleetProjects.length === 0) return liveProjects;
    const seen = new Set(liveProjects.map((p) => p.id));
    return [...liveProjects, ...fleetProjects.filter((p) => !seen.has(p.id))];
  }, [liveProjects, fleetProjects]);

  const isAgentLive = useCallback(
    (agent: FloorAgent | undefined): boolean => {
      if (!agent || agent.id === "ORCH-01" || agent.id === "FRONT-01") return false;
      if (agent.hostId) {
        return fleetHosts.some((h) => h.id === agent.hostId && h.status === "connected");
      }
      return connStatus === "connected";
    },
    [connStatus, fleetHosts]
  );

  const selectedAgent = useMemo(
    () => (selectedId ? allAgents.find((a) => a.id === selectedId) : undefined) ?? allAgents[0],
    [allAgents, selectedId]
  );
  const selectedAgentLive = isAgentLive(selectedAgent);

  const connectedHosts: HostConnectionInfo[] = useMemo(() => {
    const primaryLabel =
      connStatus === "connected"
        ? (localSettings.serverProfiles.find((p) => p.id === activeProfile && p.id !== "demo")?.label ??
          lastServerUrl.replace(/^wss?:\/\//, "").replace(/\/ws$/, ""))
        : "Local Sandbox";
    const primaryHost: HostConnectionInfo = {
      id: "primary",
      label: primaryLabel,
      url: connStatus === "connected" ? lastServerUrl : "sandbox://local",
      status: connStatus,
      detail: connDetail,
      agentCount: agents.length,
      projectCount: liveProjects.length,
      primary: true
    };
    return [primaryHost, ...fleetHosts];
  }, [connStatus, connDetail, activeProfile, lastServerUrl, localSettings.serverProfiles, agents.length, liveProjects.length, fleetHosts]);

  const promptTemplates = settings.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES;

  const archivedRepoSet = useMemo(() => {
    if (connStatus === "connected") {
      // Key by projectId in Live mode so duplicate project display titles never hide an active sibling
      return new Set(liveProjects.filter((p) => Boolean(p.archivedAt)).map((p) => p.id));
    }
    return new Set(settings.archivedFloors ?? []);
  }, [connStatus, liveProjects, settings.archivedFloors]);

  const visibleAgents = useMemo(() => {
    if (archivedRepoSet.size === 0) return allAgents;
    if (connStatus === "connected") {
      // Live adapter already filters archived projects except explicitly opened searched threads
      return allAgents.filter(
        (a) => a.id === "ORCH-01" || a.id === selectedId || !a.projectId || !archivedRepoSet.has(a.projectId)
      );
    }
    return allAgents.filter((a) => a.id === "ORCH-01" || !archivedRepoSet.has(a.repo));
  }, [allAgents, archivedRepoSet, connStatus, selectedId]);

  const inbox = useMemo(
    () => filterVisibleStudioInbox(visibleAgents, allGates, allQuestions, archivedRepoSet.size > 0),
    [visibleAgents, allGates, allQuestions, archivedRepoSet]
  );
  const { pendingCount } = inbox;
  const visibleGates = useSame(inbox.visibleGates, sameItems);
  const visibleQuestions = useSame(inbox.visibleQuestions, sameItems);

  const activeSkills = useMemo(
    () => (connStatus === "connected" ? (liveTools?.skills ?? []) : (liveTools?.skills?.length ? liveTools.skills : SANDBOX_SKILLS)),
    [connStatus, liveTools]
  );

  const repos = useMemo(() => {
    if (connStatus === "connected" && liveProjects.length > 0) {
      return [...new Set(liveProjects.filter((p) => !p.archivedAt).map((p) => p.title).filter(Boolean))];
    }
    return [...new Set(visibleAgents.filter(a => !isStudioStaff(a) ||
      (!archivedRepoSet.has(a.repo) && !removedSandboxFloors.includes(a.repo))).map(a => a.repo))];
  }, [connStatus, liveProjects, visibleAgents, archivedRepoSet, removedSandboxFloors]);

  const prioritizedAgents = useMemo(() => {
    const rank = (a: FloorAgent) =>
      a.id === "ORCH-01"
        ? 0
        : a.id === selectedId
          ? 1
          : a.state === "alert"
            ? 2
            : a.state === "typing"
              ? 3
              : a.state === "walking"
                ? 4
                : a.state === "idle"
                  ? 5
                  : 6;
    return [...visibleAgents].sort((a, b) => rank(a) - rank(b));
  }, [visibleAgents, selectedId]);

  const hqDisplayName = useMemo(
    () => resolveFloorDisplayName(HQ_FLOOR_KEY, settings.floorDisplayNames),
    [settings.floorDisplayNames]
  );

  const pinnedRepoSet = useMemo(() => {
    const set = new Set<string>(
      connStatus === "connected"
        ? liveProjects.filter((p) => !p.archivedAt && Boolean(p.pinnedAt)).map((p) => p.id)
        : (settings.pinnedFloors ?? [])
    );
    for (const p of fleetProjects) {
      if (!p.archivedAt && Boolean(p.pinnedAt)) set.add(p.id);
    }
    return set;
  }, [connStatus, liveProjects, fleetProjects, settings.pinnedFloors]);

  const pendingQuestionAgentIds = useMemo(
    () => new Set(visibleQuestions.filter((q) => q.status === "pending").map((q) => q.agentId)),
    [visibleQuestions]
  );

  const repoSuites = useMemo(() => {
    const activeTasks =
      connStatus === "connected" || archivedRepoSet.size === 0
        ? tasks
        : tasks.filter((t) => !t.repo || !archivedRepoSet.has(t.repo));
    const hasLiveProjects = connStatus === "connected" || fleetProjects.length > 0;
    const base = buildRepoDirectorySummaries(
      visibleAgents,
      visibleGates,
      activeTasks,
      settings.floorDisplayNames,
      hasLiveProjects ? allProjects : undefined,
      connStatus === "demo" ? removedSandboxFloors : []
    ).filter((s) => (hasLiveProjects ? !s.projectId || !archivedRepoSet.has(s.projectId) : !archivedRepoSet.has(s.repo)));
    const ordered =
      pinnedRepoSet.size === 0
        ? base
        : [...base].sort(
            (a, b) =>
              (pinnedRepoSet.has(a.projectId ?? a.repo) ? 0 : 1) - (pinnedRepoSet.has(b.projectId ?? b.repo) ? 0 : 1)
          );
    // Always re-index floor themes (F2, F3, ...) after archive filtering and pin sorting
    return ordered.map((s, idx) => ({ ...s, theme: getRepoSuiteTheme(s.repo, idx) }));
  }, [connStatus, allProjects, fleetProjects.length, visibleAgents, visibleGates, tasks, settings.floorDisplayNames, archivedRepoSet, pinnedRepoSet, removedSandboxFloors]);

  const archivedFloorItems: ArchivedFloorItem[] = useMemo(() => {
    const liveArchived: StudioProjectSummary[] = [
      ...(connStatus === "connected" ? liveProjects.filter((p) => Boolean(p.archivedAt)) : []),
      ...fleetProjects.filter((p) => Boolean(p.archivedAt))
    ];
    if (connStatus === "connected" || fleetProjects.length > 0) {
      return liveArchived.map((p) => ({
        id: p.id,
        repo: p.title,
        displayName: resolveFloorDisplayName(p.id, settings.floorDisplayNames) !== p.id
          ? resolveFloorDisplayName(p.id, settings.floorDisplayNames)
          : resolveFloorDisplayName(p.title, settings.floorDisplayNames),
        workspaceRoot: p.workspaceRoot,
        archivedAt: p.archivedAt,
        threadCount: p.threadCount ?? 0
      }));
    }
    const archivedList = settings.archivedFloors ?? [];
    return archivedList.map((repoKey) => ({
      id: repoKey,
      repo: repoKey,
      displayName: resolveFloorDisplayName(repoKey, settings.floorDisplayNames),
      threadCount: agents.filter((a) => a.id !== "ORCH-01" && a.repo === repoKey).length
    }));
  }, [connStatus, liveProjects, fleetProjects, settings.archivedFloors, settings.floorDisplayNames, agents]);

  const activeSuiteSummary = useMemo(
    () =>
      activeRepo === "all"
        ? undefined
        : repoSuites.find((s) => s.suiteKey === activeRepo || s.projectId === activeRepo || s.repo === activeRepo),
    [activeRepo, repoSuites]
  );

  // Human repo title for repo-scoped views (Tasks Kanban, Hive Memory) so raw projectId UUIDs never leak
  const activeRepoTitle = activeRepo === "all" ? "all" : (activeSuiteSummary?.repo ?? activeRepo);

  const effectiveWorldId = useMemo(
    () => resolveEffectiveWorldId(settings.skyMode, worldId, skyHour),
    [settings.skyMode, worldId, skyHour]
  );

  const dvrReplayFrame = useMemo(
    () => (replay.open && replay.replayMode ? reconstructFloorStateAt(replay.events, replay.cursorTs, visibleAgents) : null),
    [replay.open, replay.replayMode, replay.events, replay.cursorTs, visibleAgents]
  );

  const activeLayoutKey = activeRepoTitle === "all" ? (repos[0] || "stage-floor") : activeRepoTitle;
  const activeFloorLayout = settings.floorLayouts?.[activeLayoutKey];

  const agentsOnFloor = useMemo(() => {
    if (activeRepo === "all") return visibleAgents;
    const matchSuite = repoSuites.find((s) => s.suiteKey === activeRepo || s.projectId === activeRepo || s.repo === activeRepo);
    return matchSuite?.projectId
      ? visibleAgents.filter((a) => a.projectId === matchSuite.projectId || a.id === "ORCH-01")
      : visibleAgents.filter((a) => a.repo === activeRepo || a.id === "ORCH-01");
  }, [visibleAgents, activeRepo, repoSuites]);
  // The layout and the replay make new agents, so the comparison comes before them.
  const agentsHere = useSame(agentsOnFloor, sameItems);
  const floorAgents = useMemo(() => {
    const withLayout = applyFloorLayoutToAgents(agentsHere, activeFloorLayout);
    if (!dvrReplayFrame) return withLayout;
    return withLayout.map((ag) => {
      const ov = dvrReplayFrame.agentOverrides[ag.id];
      return ov ? { ...ag, state: ov.state, bubble: ov.bubble } : ag;
    });
  }, [agentsHere, activeFloorLayout, dvrReplayFrame]);

  const otherRepoGateCount = useMemo(() => {
    if (activeRepo === "all") return 0;
    const visibleIds = new Set(floorAgents.map((a) => a.id));
    return visibleGates.filter((g) => g.status === "pending" && !visibleIds.has(g.agentId)).length;
  }, [activeRepo, floorAgents, visibleGates]);

  return {
    allAgents, allGates, allQuestions, allProjects,
    visibleAgents, visibleGates, visibleQuestions, pendingCount, pendingQuestionAgentIds,
    isAgentLive, selectedAgent, selectedAgentLive,
    connectedHosts, promptTemplates, activeSkills,
    repos, prioritizedAgents, repoSuites, pinnedRepoSet, archivedFloorItems, hqDisplayName,
    activeSuiteSummary, activeRepoTitle, activeLayoutKey, activeFloorLayout,
    effectiveWorldId, floorAgents, otherRepoGateCount
  };
}
