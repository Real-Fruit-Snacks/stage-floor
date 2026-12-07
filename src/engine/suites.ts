import type { ApprovalGate, FloorAgent, KanbanTask } from "../transport/types";

export interface SuiteVisualTheme {
  repo: string;
  floorNum: number;
  floorLabel: string;
  accent: string;
  rugADark: string;
  rugBDark: string;
  rugALight: string;
  rugBLight: string;
  rugTrim: string;
  windowHorizonDark: string;
  windowHorizonLight: string;
}

export const HQ_FLOOR_KEY = "__hq__";

export function resolveFloorDisplayName(
  repo: string,
  floorDisplayNames?: Record<string, string>
): string {
  const custom = floorDisplayNames?.[repo]?.trim();
  if (custom) return custom;
  return repo === HQ_FLOOR_KEY ? "Building Directory HQ" : repo;
}

export interface RepoSuiteSummary {
  repo: string;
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
  const spec = SUITE_PALETTES[safeIdx % SUITE_PALETTES.length];
  const floorNum = safeIdx + 2;
  return {
    repo,
    floorNum,
    floorLabel: `F${floorNum}`,
    accent: spec.accent,
    rugADark: spec.rugADark,
    rugBDark: spec.rugBDark,
    rugALight: spec.rugALight,
    rugBLight: spec.rugBLight,
    rugTrim: spec.accent,
    windowHorizonDark: spec.windowHorizonDark,
    windowHorizonLight: spec.windowHorizonLight
  };
}

/** Group live agents, approval gates, and Kanban tasks into ordered Building Directory repo suites. */
export function buildRepoDirectorySummaries(
  agents: FloorAgent[],
  gates: ApprovalGate[],
  tasks: KanbanTask[],
  floorDisplayNames?: Record<string, string>
): RepoSuiteSummary[] {
  const repoOrder: string[] = [];
  agents.forEach((a) => {
    if (!repoOrder.includes(a.repo)) repoOrder.push(a.repo);
  });
  tasks.forEach((t) => {
    if (!t.archived && t.repo && !repoOrder.includes(t.repo)) repoOrder.push(t.repo);
  });

  return repoOrder.map((repo, idx) => {
    const repoAgents = agents.filter((a) => a.repo === repo);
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
