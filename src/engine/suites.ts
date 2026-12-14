import type { ApprovalGate, FloorAgent, KanbanTask, StudioProjectSummary } from "../transport/types";
import { DESKS, FLOOR_WING_CAPACITY, WAR_ROOM_SEATS, type DeskStation } from "./collision.ts";

export interface SuiteVisualTheme {
  repo: string;
  floorNum: number;
  floorLabel: string;
  accent: string;
  inkVar: string;
  rugADark: string;
  rugBDark: string;
  rugALight: string;
  rugBLight: string;
  rugTrim: string;
  windowHorizonDark: string;
  windowHorizonLight: string;
}

export const HQ_FLOOR_KEY = "__hq__";

export function isStudioStaff(agent: Pick<FloorAgent, "id">) {
  return agent.id === "ORCH-01" || agent.id === "FRONT-01";
}

export function resolveFloorDisplayName(
  repo: string,
  floorDisplayNames?: Record<string, string>
): string {
  const custom = floorDisplayNames?.[repo]?.trim();
  if (custom) return custom;
  return repo === HQ_FLOOR_KEY ? "Project floors" : repo;
}

export interface RepoSuiteSummary {
  suiteKey: string;
  repo: string;
  projectId?: string;
  workspaceRoot?: string;
  hostId?: string;
  hostLabel?: string;
  displayName: string;
  theme: SuiteVisualTheme;
  agents: FloorAgent[];
  crewCount: number;
  activeCount: number;
  runningCount: number;
  gatedCount: number;
  pendingGates: ApprovalGate[];
  openTasks: number;
  doneTasks: number;
  primaryBranch: string;
}

interface SuiteColorSpec {
  accent: string;
  rugADark: string;
  rugBDark: string;
  rugALight: string;
  rugBLight: string;
  windowHorizonDark: string;
  windowHorizonLight: string;
}

const SUITE_PALETTES: SuiteColorSpec[] = [
  {
    accent: "#F06E2B",
    rugADark: "#163852",
    rugBDark: "#112B40",
    rugALight: "#1F547A",
    rugBLight: "#174160",
    windowHorizonDark: "#F06E2B",
    windowHorizonLight: "#F7A168"
  },
  {
    accent: "#3DDC97",
    rugADark: "#123C34",
    rugBDark: "#0D2D27",
    rugALight: "#196B55",
    rugBLight: "#135443",
    windowHorizonDark: "#2EA876",
    windowHorizonLight: "#6FD9AB"
  },
  {
    accent: "#74B8E8",
    rugADark: "#183754",
    rugBDark: "#122A42",
    rugALight: "#225D88",
    rugBLight: "#1A4B6E",
    windowHorizonDark: "#539CD4",
    windowHorizonLight: "#8AC7F0"
  },
  {
    accent: "#FFC247",
    rugADark: "#3C2D14",
    rugBDark: "#2C200E",
    rugALight: "#8C6318",
    rugBLight: "#704E12",
    windowHorizonDark: "#D99426",
    windowHorizonLight: "#F5C467"
  },
  {
    accent: "#FF6B7A",
    rugADark: "#401C27",
    rugBDark: "#2F141D",
    rugALight: "#8E3145",
    rugBLight: "#722536",
    windowHorizonDark: "#D65062",
    windowHorizonLight: "#F28B99"
  }
];

/** Bottom-right brushed-steel Elevator Bay hitbox in 480x272 virtual coordinates. */
export const ELEVATOR_HITBOX = {
  x: 368,
  y: 230,
  w: 60,
  h: 34
} as const;

export function isPointInElevator(vx: number, vy: number): boolean {
  return (
    vx >= ELEVATOR_HITBOX.x &&
    vx <= ELEVATOR_HITBOX.x + ELEVATOR_HITBOX.w &&
    vy >= ELEVATOR_HITBOX.y &&
    vy <= ELEVATOR_HITBOX.y + ELEVATOR_HITBOX.h
  );
}

/** Deterministic suite theme for any repository name and 0-based repo index (F2, F3, ...). */
export function getRepoSuiteTheme(repo: string, repoIndex: number): SuiteVisualTheme {
  const safeIdx = Math.max(0, repoIndex);
  const paletteIdx = safeIdx % SUITE_PALETTES.length;
  const spec = SUITE_PALETTES[paletteIdx];
  const floorNum = safeIdx + 2;
  return {
    repo,
    floorNum,
    floorLabel: `F${floorNum}`,
    accent: spec.accent,
    inkVar: `var(--rfs-suite-${paletteIdx})`,
    rugADark: spec.rugADark,
    rugBDark: spec.rugBDark,
    rugALight: spec.rugALight,
    rugBLight: spec.rugBLight,
    rugTrim: spec.accent,
    windowHorizonDark: spec.windowHorizonDark,
    windowHorizonLight: spec.windowHorizonLight
  };
}

/** Group live agents, approval gates, Kanban tasks, and active live projects into ordered Building Directory suites. */
export function buildRepoDirectorySummaries(
  agents: FloorAgent[],
  gates: ApprovalGate[],
  tasks: KanbanTask[],
  floorDisplayNames?: Record<string, string>,
  liveProjects?: StudioProjectSummary[],
  removedSandboxFloors: readonly string[] = []
): RepoSuiteSummary[] {
  const sortAgentsPinnedFirst = (list: FloorAgent[]): FloorAgent[] =>
    [...list].sort((a, b) => (a.pinnedAt ? 0 : 1) - (b.pinnedAt ? 0 : 1));

  // Live T3 Code mode: key suites by projectId so duplicate project titles never collide
  // and unarchived projects with 0 active shell threads (e.g. omitOlderSettled: true) still render!
  if (liveProjects && liveProjects.length > 0) {
    const activeProjects = liveProjects.filter((p) => !p.archivedAt);
    const titleCounts = new Map<string, number>();
    for (const p of activeProjects) {
      titleCounts.set(p.title, (titleCounts.get(p.title) ?? 0) + 1);
    }
    const projectIds = new Set(activeProjects.map((p) => p.id));
    const suites: RepoSuiteSummary[] = activeProjects.map((proj, idx) => {
      const repoAgents = sortAgentsPinnedFirst(
        agents.filter((a) => (a.projectId ? a.projectId === proj.id : a.repo === proj.title && (titleCounts.get(proj.title) ?? 0) === 1))
      );
      const agentIds = new Set(repoAgents.map((a) => a.id));
      const pendingGates = gates.filter((g) => g.status === "pending" && agentIds.has(g.agentId));
      const repoTasks = tasks.filter((t) => !t.archived && t.repo === proj.title);
      const openTasks = repoTasks.filter((t) => t.col < 2).length;
      const doneTasks = repoTasks.filter((t) => t.col === 2).length;
      const runningCount = repoAgents.filter((a) => a.state === "typing").length;
      const gatedCount = repoAgents.filter((a) => a.state === "alert").length;
      const primaryWorktreeAgent =
        repoAgents.find((a) => a.worktree && !a.worktree.includes("(ro)")) ?? repoAgents[0];
      const baseDisplay = resolveFloorDisplayName(proj.id, floorDisplayNames) !== proj.id
        ? resolveFloorDisplayName(proj.id, floorDisplayNames)
        : resolveFloorDisplayName(proj.title, floorDisplayNames);
      const parentHint =
        (titleCounts.get(proj.title) ?? 0) > 1 && proj.workspaceRoot
          ? proj.workspaceRoot.replace(/[\\/]+$/, "").split(/[\\/]/).slice(-2, -1)[0]
          : "";
      const displayName = parentHint ? `${baseDisplay} (${parentHint})` : baseDisplay;

      return {
        suiteKey: proj.id,
        repo: proj.title,
        projectId: proj.id,
        workspaceRoot: proj.workspaceRoot,
        hostId: proj.hostId ?? repoAgents[0]?.hostId,
        hostLabel: proj.hostLabel ?? repoAgents[0]?.hostLabel,
        displayName,
        theme: getRepoSuiteTheme(proj.title, idx),
        agents: repoAgents,
        crewCount: repoAgents.length,
        activeCount: runningCount,
        runningCount,
        gatedCount,
        pendingGates,
        openTasks,
        doneTasks,
        primaryBranch: primaryWorktreeAgent?.worktree ?? "main"
      };
    });

    // Include any orphan agents whose projectId isn't in activeProjects (e.g. an opened archived search hit)
    const orphanRepos = new Set<string>();
    for (const a of agents) {
      if (a.id === "ORCH-01") continue;
      if (a.projectId && projectIds.has(a.projectId)) continue;
      if (!a.projectId && activeProjects.some((p) => p.title === a.repo)) continue;
      orphanRepos.add(a.projectId ?? a.repo);
    }
    for (const orphanKey of orphanRepos) {
      const repoAgents = sortAgentsPinnedFirst(
        agents.filter((a) => a.id !== "ORCH-01" && (a.projectId === orphanKey || (!a.projectId && a.repo === orphanKey)))
      );
      if (repoAgents.length === 0) continue;
      const rep = repoAgents[0].repo;
      const agentIds = new Set(repoAgents.map((a) => a.id));
      const pendingGates = gates.filter((g) => g.status === "pending" && agentIds.has(g.agentId));
      const runningCount = repoAgents.filter((a) => a.state === "typing").length;
      const gatedCount = repoAgents.filter((a) => a.state === "alert").length;
      const idx = suites.length;
      suites.push({
        suiteKey: orphanKey,
        repo: rep,
        projectId: repoAgents[0].projectId,
        hostId: repoAgents[0].hostId,
        hostLabel: repoAgents[0].hostLabel,
        displayName: resolveFloorDisplayName(rep, floorDisplayNames),
        theme: getRepoSuiteTheme(rep, idx),
        agents: repoAgents,
        crewCount: repoAgents.length,
        activeCount: runningCount,
        runningCount,
        gatedCount,
        pendingGates,
        openTasks: 0,
        doneTasks: 0,
        primaryBranch: repoAgents[0].worktree ?? "main"
      });
    }
    return suites;
  }

  // The Director and Reception remain available at HQ. Neither a staff
  // assignment nor a task should recreate a floor removed this session.
  const repoOrder: string[] = [];
  agents.forEach((a) => {
    if (isStudioStaff(a) && removedSandboxFloors.includes(a.repo)) return;
    if (!repoOrder.includes(a.repo)) repoOrder.push(a.repo);
  });
  tasks.forEach((t) => {
    if (!t.archived && t.repo && !removedSandboxFloors.includes(t.repo) && !repoOrder.includes(t.repo)) repoOrder.push(t.repo);
  });

  return repoOrder.map((repo, idx) => {
    const repoAgents = sortAgentsPinnedFirst(agents.filter((a) => a.repo === repo));
    const agentIds = new Set(repoAgents.map((a) => a.id));
    const pendingGates = gates.filter((g) => g.status === "pending" && agentIds.has(g.agentId));
    const repoTasks = tasks.filter((t) => !t.archived && t.repo === repo);
    const openTasks = repoTasks.filter((t) => t.col < 2).length;
    const doneTasks = repoTasks.filter((t) => t.col === 2).length;
    const runningCount = repoAgents.filter((a) => a.state === "typing").length;
    const gatedCount = repoAgents.filter((a) => a.state === "alert").length;
    const activeCount = runningCount;
    const primaryWorktreeAgent =
      repoAgents.find((a) => a.worktree && !a.worktree.includes("(ro)")) ?? repoAgents[0];

    return {
      suiteKey: repo,
      repo,
      displayName: resolveFloorDisplayName(repo, floorDisplayNames),
      theme: getRepoSuiteTheme(repo, idx),
      agents: repoAgents,
      crewCount: repoAgents.length,
      activeCount,
      runningCount,
      gatedCount,
      pendingGates,
      openTasks,
      doneTasks,
      primaryBranch: primaryWorktreeAgent?.worktree ?? "main"
    };
  });
}

/**
 * Filter approval gates and interactive questions to only visible (non-archived) agents
 * and compute the unified pending inbox badge count shared by HQ, Sidebar, Split, and Footer.
 */
export function filterVisibleStudioInbox<
  G extends { agentId: string; status: string },
  Q extends { agentId: string; status: string }
>(
  visibleAgents: ReadonlyArray<{ id: string }>,
  gates: ReadonlyArray<G>,
  questions: ReadonlyArray<Q>,
  hasArchivedFloors: boolean
): { visibleGates: G[]; visibleQuestions: Q[]; pendingCount: number } {
  const visibleIds = new Set(visibleAgents.map((a) => a.id));
  const visibleGates = hasArchivedFloors ? gates.filter((g) => visibleIds.has(g.agentId)) : [...gates];
  const visibleQuestions = hasArchivedFloors ? questions.filter((q) => visibleIds.has(q.agentId)) : [...questions];
  const pendingCount =
    visibleGates.filter((g) => g.status === "pending").length +
    visibleQuestions.filter((q) => q.status === "pending").length;
  return { visibleGates, visibleQuestions, pendingCount };
}

export interface FloorWingSummary {
  index: number;
  label: string;
  count: number;
  bullpenCount: number;
  warRoomCount: number;
  activeCount: number;
  gatedCount: number;
  agentIds: string[];
}

export interface FloorWingLayout {
  totalWings: number;
  activeWing: number;
  wings: FloorWingSummary[];
  visibleAgents: FloorAgent[];
  warRoomCount: number;
  totalSettledCount: number;
  hiddenSettledCount: number;
}

function isFixedFloorAnchor(a: FloorAgent): boolean {
  return (
    a.id === "ORCH-01" ||
    a.id === "FRONT-01" ||
    a.seatType === "behind-desk" ||
    a.seatType === "standing"
  );
}

function activePriorityRank(a: FloorAgent, gatedIds: Set<string>): number {
  if (a.state === "alert" || gatedIds.has(a.id)) return 0;
  if (a.state === "typing" || a.state === "walking") return 1;
  if (a.state === "idle") return 2;
  return 3;
}

/**
 * Active-first Hybrid Floor Seating Engine:
 * - Slots 1..6 per wing: Bullpen dual-monitor desks (preserving existing desk affinity within the wing)
 * - Slots 7..12 per wing: Conference War-Room laptop seats
 * - 13+ agents: Auto-paginated Wings (Wing A, Wing B, ...) with active & gated threads promoted to Wing A
 * - Optional `hideSettled` filter to tuck away sleeping non-gated historical threads
 */
export function computeFloorWingLayout(
  floorAgents: FloorAgent[],
  pendingGates: ApprovalGate[] = [],
  opts: { hideSettled?: boolean; activeWing?: number; desks?: DeskStation[] } = {}
): FloorWingLayout {
  const activeDesks = opts.desks && opts.desks.length > 0 ? opts.desks : DESKS;
  const gatedIds = new Set(
    pendingGates.filter((g) => g.status === "pending").map((g) => g.agentId)
  );
  const anchors = floorAgents.filter(isFixedFloorAnchor);
  const crew = floorAgents.filter((a) => !isFixedFloorAnchor(a));

  const isSettled = (a: FloorAgent) => a.state === "sleeping" && !gatedIds.has(a.id);
  const totalSettledCount = crew.filter(isSettled).length;
  const visibleCrew = opts.hideSettled ? crew.filter((a) => !isSettled(a)) : crew;
  const hiddenSettledCount = crew.length - visibleCrew.length;

  // Stable active-first sort: [gate/alert] -> [typing/walking] -> [idle] -> [sleeping]
  const sortedCrew = visibleCrew
    .map((agent, originalIdx) => ({
      agent,
      originalIdx,
      rank: activePriorityRank(agent, gatedIds)
    }))
    .sort((a, b) => a.rank - b.rank || a.originalIdx - b.originalIdx)
    .map((x) => x.agent);

  const totalWings = Math.max(1, Math.ceil(sortedCrew.length / FLOOR_WING_CAPACITY));
  const activeWing = Math.max(0, Math.min(totalWings - 1, opts.activeWing ?? 0));

  const wings: FloorWingSummary[] = [];
  for (let w = 0; w < totalWings; w++) {
    const slice = sortedCrew.slice(w * FLOOR_WING_CAPACITY, (w + 1) * FLOOR_WING_CAPACITY);
    const bullpenCount = Math.min(DESKS.length, slice.length);
    const warRoomCount = Math.max(0, slice.length - DESKS.length);
    const activeCount = slice.filter((a) => a.state === "typing" || a.state === "walking").length;
    const gatedCount = slice.filter((a) => a.state === "alert" || gatedIds.has(a.id)).length;
    wings.push({
      index: w,
      label: w < 26 ? `Wing ${String.fromCharCode(65 + w)}` : `Wing ${w + 1}`,
      count: slice.length,
      bullpenCount,
      warRoomCount,
      activeCount,
      gatedCount,
      agentIds: slice.map((a) => a.id)
    });
  }

  const currentSlice = sortedCrew.slice(
    activeWing * FLOOR_WING_CAPACITY,
    (activeWing + 1) * FLOOR_WING_CAPACITY
  );
  const bullpenSlice = currentSlice.slice(0, activeDesks.length);
  const warRoomSlice = currentSlice.slice(activeDesks.length, FLOOR_WING_CAPACITY);

  // Assign bullpen agents, preserving existing desk affinity first so nobody jumps seats needlessly
  const assignedDeskByAgent = new Map<string, DeskStation>();
  const claimedDeskIds = new Set<string>();
  const unseatedBullpen: FloorAgent[] = [];

  for (const a of bullpenSlice) {
    const preferred = activeDesks.find(
      (d) => (d.id === a.deskId || d.agentId === a.id) && !claimedDeskIds.has(d.id)
    );
    if (preferred) {
      assignedDeskByAgent.set(a.id, preferred);
      claimedDeskIds.add(preferred.id);
    } else {
      unseatedBullpen.push(a);
    }
  }
  for (const a of unseatedBullpen) {
    const free = activeDesks.find((d) => !claimedDeskIds.has(d.id));
    if (free) {
      assignedDeskByAgent.set(a.id, free);
      claimedDeskIds.add(free.id);
    }
  }

  const seatedBullpen: FloorAgent[] = bullpenSlice.map((a) => {
    const desk = assignedDeskByAgent.get(a.id) ?? activeDesks[0];
    return {
      ...a,
      seatType: "bullpen",
      deskId: desk.id,
      seatX: desk.seatX,
      seatY: desk.seatY,
      exitX: desk.exitX,
      exitY: desk.exitY,
      exitPath: undefined,
      homeFace: "up"
    };
  });

  // Assign War-Room overflow agents (slots 7..12), preserving existing War-Room seat affinity to minimize seat churn
  const assignedWarByAgent = new Map<string, (typeof WAR_ROOM_SEATS)[number]>();
  const claimedWarIds = new Set<string>();
  const unseatedWar: FloorAgent[] = [];

  for (const a of warRoomSlice) {
    const preferred = WAR_ROOM_SEATS.find((w) => w.id === a.deskId && !claimedWarIds.has(w.id));
    if (preferred) {
      assignedWarByAgent.set(a.id, preferred);
      claimedWarIds.add(preferred.id);
    } else {
      unseatedWar.push(a);
    }
  }
  for (const a of unseatedWar) {
    const free = WAR_ROOM_SEATS.find((w) => !claimedWarIds.has(w.id));
    if (free) {
      assignedWarByAgent.set(a.id, free);
      claimedWarIds.add(free.id);
    }
  }

  const seatedWarRoom: FloorAgent[] = warRoomSlice.map((a, idx) => {
    const seat = assignedWarByAgent.get(a.id) ?? WAR_ROOM_SEATS[idx % WAR_ROOM_SEATS.length];
    return {
      ...a,
      seatType: "war-room",
      deskId: seat.id,
      seatX: seat.seatX,
      seatY: seat.seatY,
      exitX: seat.exitX,
      exitY: seat.exitY,
      exitPath: seat.exitPath,
      homeFace: seat.face
    };
  });

  const visibleAgents = [
    ...(activeWing === 0 ? anchors : []),
    ...seatedBullpen,
    ...seatedWarRoom
  ];

  return {
    totalWings,
    activeWing,
    wings,
    visibleAgents,
    warRoomCount: seatedWarRoom.length,
    totalSettledCount,
    hiddenSettledCount
  };
}
