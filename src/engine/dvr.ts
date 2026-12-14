import type { AgentState, DvrEvent, DvrEventKind, DvrSessionSummary, FloorAgent } from "../transport/types";

export const DVR_LOCAL_STORAGE_KEY = "stagefloor.dvr.events.v1";
const MAX_LOCAL_EVENTS = 600;

// The timeline is sorted. Events that share a timestamp occupy a single stop.
export function sessionStops(events: readonly DvrEvent[], position: number) {
  let activeIdx = -1;
  let previous: DvrEvent | undefined;
  for (const event of events) {
    if (event.ts > position) break;
    if (event.ts < position) previous = event;
    activeIdx++;
  }
  return { activeIdx, active: events[activeIdx], previous, next: events[activeIdx + 1] };
}

export interface ReconstructedAgentState {
  state: AgentState;
  bubble: string;
  lastEventKind: DvrEventKind;
  lastSummary: string;
  lastTs: number;
}

export interface DvrReplayFrame {
  cursorTs: number;
  eventIndex: number;
  activeEvent: DvrEvent | null;
  agentOverrides: Record<string, ReconstructedAgentState>;
  recentEvents: DvrEvent[];
}

export function createSessionId(): string {
  return `dvr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function loadLocalDvrEvents(): DvrEvent[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(DVR_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DvrEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalDvrEvents(events: DvrEvent[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const trimmed = events.slice(-MAX_LOCAL_EVENTS);
    window.localStorage.setItem(DVR_LOCAL_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore storage quota */
  }
}

/**
 * Reconstructs each agent's floor state and speech bubble at an arbitrary replay timestamp `cursorTs`.
 */
export function reconstructFloorStateAt(
  events: DvrEvent[],
  cursorTs: number,
  baseAgents: FloorAgent[] = []
): DvrReplayFrame {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const agentOverrides: Record<string, ReconstructedAgentState> = {};

  for (const ag of baseAgents) {
    agentOverrides[ag.id] = {
      state: "idle",
      bubble: "standby",
      lastEventKind: "agent_state",
      lastSummary: `${ag.name} on standby`,
      lastTs: sorted[0]?.ts ?? cursorTs
    };
  }

  let eventIndex = -1;
  const recentEvents: DvrEvent[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const ev = sorted[i];
    if (ev.ts > cursorTs) break;
    eventIndex = i;
    recentEvents.push(ev);
    const prev = agentOverrides[ev.agentId];
    agentOverrides[ev.agentId] = {
      state:
        ev.state ??
        (ev.kind === "gate" || ev.kind === "question"
          ? "alert"
          : ev.kind === "tool" || ev.kind === "turn" || ev.kind === "diff"
            ? "typing"
            : prev?.state ?? "idle"),
      bubble: ev.bubble ?? ev.summary.slice(0, 26),
      lastEventKind: ev.kind,
      lastSummary: ev.summary,
      lastTs: ev.ts
    };
  }

  return {
    cursorTs,
    eventIndex,
    activeEvent: eventIndex >= 0 ? sorted[eventIndex] : null,
    agentOverrides,
    recentEvents: recentEvents.slice(-40)
  };
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "00:00:00";
  return d.toISOString().slice(11, 19);
}

/**
 * Exports a recorded DVR session as a clean Markdown post-mortem report ready for PRs or incident logs.
 */
export function exportDvrPostMortemMarkdown(
  session: Pick<DvrSessionSummary, "id" | "title" | "repo" | "startedAt" | "endedAt">,
  events: DvrEvent[]
): string {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const started = new Date(session.startedAt || sorted[0]?.ts || Date.now()).toISOString();
  const endedTs = session.endedAt ?? sorted[sorted.length - 1]?.ts ?? session.startedAt;
  const durationSec = Math.max(0, Math.round((endedTs - (session.startedAt || endedTs)) / 1000));
  const agents = [...new Set(sorted.map((e) => `${e.agentName} (${e.agentId})`))];
  const counts = {
    turns: sorted.filter((e) => e.kind === "turn").length,
    tools: sorted.filter((e) => e.kind === "tool").length,
    gates: sorted.filter((e) => e.kind === "gate").length,
    checkpoints: sorted.filter((e) => e.kind === "checkpoint").length,
    swarm: sorted.filter((e) => e.kind === "swarm").length
  };

  const lines: string[] = [
    `# Stage Floor session review · ${session.title}`,
    "",
    `- **Session ID** \`${session.id}\``,
    `- **Repository** \`${session.repo}\``,
    `- **Started (UTC)** ${started}`,
    `- **Duration** ${durationSec}s (${sorted.length} recorded events)`,
    `- **Agents** ${agents.length > 0 ? agents.join(", ") : "None recorded"}`,
    `- **Activity** ${counts.turns} turns · ${counts.tools} tool actions · ${counts.gates} approval gates · ${counts.checkpoints} checkpoints · ${counts.swarm} swarm dispatches`,
    "",
    "## Timeline",
    "",
    "| Time (UTC) | Agent | Kind | Summary |",
    "| :--- | :--- | :--- | :--- |"
  ];

  const escCell = (val: string) => val.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  for (const ev of sorted) {
    const safeSummary = escCell(ev.summary);
    const safeName = escCell(ev.agentName);
    const safeId = escCell(ev.agentId).replace(/`/g, "'");
    const safeKind = escCell(ev.kind).replace(/`/g, "'");
    lines.push(`| \`${fmtTime(ev.ts)}\` | **${safeName}** (\`${safeId}\`) | \`${safeKind}\` | ${safeSummary} |`);
  }

  const detailed = sorted.filter((e) => e.detail && e.detail.trim());
  if (detailed.length > 0) {
    lines.push("", "## Highlighted Details", "");
    for (const ev of detailed.slice(-25)) {
      const body = ev.detail!.trim();
      const maxTicks = Math.max(3, ...[...body.matchAll(/`+/g)].map((m) => m[0].length + 1));
      const fence = "`".repeat(maxTicks);
      lines.push(`### ${fmtTime(ev.ts)} — ${escCell(ev.agentName)} · ${escCell(ev.summary)}`, "", `${fence}text`, body, fence, "");
    }
  }

  return lines.join("\n") + "\n";
}

/**
 * Generates realistic demo DVR events so operators can test Time-Travel Replay immediately in Sandbox mode.
 */
export function buildDemoDvrEvents(sessionId: string, baseTs = Date.now() - 48_000): DvrEvent[] {
  const step = (offsetSec: number, partial: Omit<DvrEvent, "id" | "sessionId" | "ts">): DvrEvent => ({
    id: `${sessionId}-demo-${offsetSec}`,
    sessionId,
    ts: baseTs + offsetSec * 1000,
    ...partial
  });

  return [
    step(0, {
      kind: "swarm",
      agentId: "ORCH-01",
      agentName: "Director",
      repo: "stage-floor",
      state: "typing",
      bubble: "briefing 3 worktrees",
      summary: "Director decomposed PKCE auth brief into 3 isolated worktrees",
      detail: "Tier-1 Architect (wt/auth-pkce), Tier-2 Verifier (wt/test-suite), Tier-2 Designer (wt/brand-polish)",
      tone: "beacon"
    }),
    step(8, {
      kind: "tool",
      agentId: "CLAUDE-A",
      agentName: "Architect",
      repo: "stage-floor",
      state: "typing",
      bubble: "editing pkce.rs",
      summary: "Edited src/auth/pkce.rs (+42 -8) enforcing RFC 7636 S256 bounds",
      tone: "ok"
    }),
    step(16, {
      kind: "handoff",
      agentId: "CLAUDE-A",
      agentName: "Architect",
      repo: "stage-floor",
      state: "walking",
      bubble: "delegated -> Verifier",
      summary: "Spawned Verifier subagent on wt/test-suite for RFC vector regression checks",
      tone: "beacon"
    }),
    step(24, {
      kind: "gate",
      agentId: "CODEX-B",
      agentName: "Verifier",
      repo: "stage-floor",
      state: "alert",
      bubble: "$ cargo test (!)",
      summary: "Approval gate raised: cargo test --workspace -- --nocapture",
      detail: "Scope: AuthTerminalOperateScope",
      tone: "warn"
    }),
    step(32, {
      kind: "tool",
      agentId: "GEMINI-C",
      agentName: "Designer",
      repo: "stage-floor",
      state: "typing",
      bubble: "checking LX 512 light",
      summary: "Verified WCAG AA contrast >= 4.5:1 across LX 263 Dark and LX 512 Light",
      tone: "ok"
    }),
    step(40, {
      kind: "checkpoint",
      agentId: "CLAUDE-A",
      agentName: "Architect",
      repo: "stage-floor",
      state: "typing",
      bubble: "cp-3 saved",
      summary: "Checkpoint #3 committed on wt/auth-pkce (+142 -18, 0 conflicts)",
      tone: "ok"
    })
  ];
}
