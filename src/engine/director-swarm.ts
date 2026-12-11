import { resolveProviderForTier } from "./director-brain.ts";
import type {
  CreateThreadInput,
  FloorAgent,
  ModelOption,
  PermissionMode,
  ProviderQuota,
  RoleTier,
  ThinkingLevel
} from "../transport/types";

export type SwarmWorkerRole = "architect" | "frontend" | "ops" | "verifier";

export interface SwarmWorkerSpec {
  threadId: string;
  role: SwarmWorkerRole;
  title: string;
  branch: string;
  tierId: string;
  providerId: string;
  instanceId?: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  effortKey?: string;
  routeReason: string;
  failover: boolean;
  prompt: string;
  deferred?: boolean;
}

export interface SwarmWorkerState extends SwarmWorkerSpec {
  status: "pending" | "launching" | "running" | "settled" | "failed";
  launchedAt?: number;
  seenRunning?: boolean;
}

export interface SwarmRun {
  id: string;
  brief: string;
  repo: string;
  hostId?: string;
  hostLabel?: string;
  createdAt: number;
  autoVerify: boolean;
  verifierSpawned: boolean;
  status: "running" | "verifying" | "completed" | "stopped" | "failed";
  workers: SwarmWorkerState[];
}

function slugifyBrief(brief: string): string {
  const words = brief
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !["the", "and", "for", "with", "into", "from", "that", "this"].includes(w))
    .slice(0, 3);
  return words.join("-") || "mission";
}

function pickModelForProvider(
  provider: ProviderQuota,
  tier: RoleTier | undefined,
  catalog: ModelOption[]
): { model: string; instanceId?: string; thinkingLevel: ThinkingLevel; effortKey?: string } {
  const matching = catalog.filter(
    (m) =>
      m.providerId === provider.id ||
      m.instanceId === provider.id ||
      (provider.instanceId && m.instanceId === provider.instanceId)
  );
  const preferred =
    (tier?.primaryModel && matching.find((m) => m.id === tier.primaryModel || m.label === tier.primaryModel)) ||
    matching[0] ||
    catalog[0];
  const thinkingLevel: ThinkingLevel = tier?.thinkingLevel ?? (tier?.id === "t1" ? "high" : "medium");
  return {
    model: preferred?.id || provider.models.split("·")[0]?.trim() || "claude-sonnet-4-6",
    instanceId: preferred?.instanceId ?? provider.instanceId ?? provider.id,
    thinkingLevel,
    effortKey: preferred?.effortKey
  };
}

/**
 * Pure Director Swarm planner: decomposes a high-level natural-language brief into
 * isolated Git worktree subtasks mapped to the operator's Role Tiers and live provider catalog.
 */
export function decomposeSwarmBrief(
  rawBrief: string,
  opts: {
    repo: string;
    providers: ProviderQuota[];
    tiers: RoleTier[];
    modelCatalog: ModelOption[];
    autoVerify?: boolean;
    autoFailover?: boolean;
  }
): SwarmWorkerSpec[] {
  const brief = rawBrief.trim() || "Implement requested feature end-to-end";
  const q = brief.toLowerCase();
  const slug = slugifyBrief(brief);
  const stamp = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;
  const autoVerify = opts.autoVerify !== false;
  const autoFailover = opts.autoFailover !== false;

  const makeWorker = (
    role: SwarmWorkerRole,
    tierId: string,
    title: string,
    branchSuffix: string,
    prompt: string,
    deferred = false
  ): SwarmWorkerSpec => {
    const resolved = resolveProviderForTier(tierId, opts.providers, opts.tiers, autoFailover);
    const tier = opts.tiers.find((t) => t.id === tierId);
    const picked = pickModelForProvider(resolved.prov, tier, opts.modelCatalog);
    return {
      threadId: `swarm-${stamp}-${role}`,
      role,
      title,
      branch: `wt/${slug}-${stamp}-${branchSuffix}`,
      tierId,
      providerId: resolved.prov.id,
      instanceId: picked.instanceId,
      model: picked.model,
      thinkingLevel: picked.thinkingLevel,
      effortKey: picked.effortKey,
      routeReason: resolved.reason,
      failover: resolved.failover,
      prompt,
      deferred
    };
  };

  const workers: SwarmWorkerSpec[] = [];

  // 1. Core / Architecture worker (Tier-1)
  workers.push(
    makeWorker(
      "architect",
      "t1",
      `Swarm Core · ${slug}`,
      "core",
      [
        `[DIRECTOR SWARM BRIEF — CORE ARCHITECTURE]`,
        `Goal: ${brief}`,
        `Repository: ${opts.repo}`,
        `Scope: Own core data structures, backend/engine logic, and contracts inside this isolated worktree.`,
        `When finished, summarize modified files, exported symbols, and verification commands clearly for the Verifier.`
      ].join("\n")
    )
  );

  // 2. UI / Frontend specialist when UI/web/brand/mobile/visual keywords appear (or multi-part brief)
  const needsUi =
    /(ui|ux|page|view|modal|canvas|css|theme|dark|light|mobile|layout|button|panel|preview|dashboard|wall|deck|design|brand)/.test(q) ||
    brief.length > 70;
  if (needsUi) {
    workers.push(
      makeWorker(
        "frontend",
        "t2",
        `Swarm UI · ${slug}`,
        "ui",
        [
          `[DIRECTOR SWARM BRIEF — UI & INTERACTION]`,
          `Goal: ${brief}`,
          `Repository: ${opts.repo}`,
          `Scope: Implement responsive UI components, keyboard/touch accessibility, and Cyclorama Dawn dark+light contrast parity.`,
          `Keep changes cleanly isolated to UI components and styles.`
        ].join("\n")
      )
    );
  }

  // 3. Docs / Ops / Data specialist when docs/sql/db/ci/release/hive keywords appear
  const needsOps = /(doc|readme|changelog|release|sql|sqlite|hive|mcp|cron|ci|deploy|migration|android|tauri)/.test(q);
  if (needsOps) {
    workers.push(
      makeWorker(
        "ops",
        "t3",
        `Swarm Ops · ${slug}`,
        "ops",
        [
          `[DIRECTOR SWARM BRIEF — OPS & PERSISTENCE]`,
          `Goal: ${brief}`,
          `Repository: ${opts.repo}`,
          `Scope: Handle persistence schemas, CLI/MCP integration, documentation updates, and build/config hygiene.`
        ].join("\n")
      )
    );
  }

  // 4. Verifier / QA worker (Tier-2) — either deferred until builders settle or launched immediately
  workers.push(
    makeWorker(
      "verifier",
      "t2",
      `Swarm Verify · ${slug}`,
      "verify",
      [
        `[DIRECTOR SWARM BRIEF — VERIFICATION & QA]`,
        `Goal: Verify implementation of: ${brief}`,
        `Repository: ${opts.repo}`,
        `Scope: Write and run unit/integration tests, typechecks, lint/brand audits, and report any regressions or edge cases.`
      ].join("\n"),
      autoVerify
    )
  );

  return workers;
}

export function buildCreateThreadInputForWorker(
  worker: SwarmWorkerSpec,
  opts: {
    repo: string;
    workspaceRoot?: string;
    permissionMode: PermissionMode;
    hostId?: string;
  }
): CreateThreadInput {
  return {
    threadId: worker.threadId,
    title: worker.title,
    repo: opts.repo,
    workspaceRoot: opts.workspaceRoot,
    providerId: worker.providerId,
    instanceId: worker.instanceId,
    model: worker.model,
    thinkingLevel: worker.thinkingLevel,
    effortKey: worker.effortKey,
    permissionMode: opts.permissionMode,
    interactionMode: "default",
    branch: worker.branch,
    useWorktree: true,
    baseRef: "HEAD",
    initialMessage: worker.prompt,
    hostId: opts.hostId
  };
}

/**
 * Syncs an active SwarmRun's worker statuses against live FloorAgent states and
 * determines whether the deferred Verifier thread should now be auto-spawned.
 */
export function reconcileSwarmRunWithAgents(
  run: SwarmRun,
  agents: FloorAgent[]
): { nextRun: SwarmRun; shouldSpawnVerifier: SwarmWorkerState | null } {
  if (run.status === "stopped" || run.status === "completed" || run.status === "failed") {
    return { nextRun: run, shouldSpawnVerifier: null };
  }
  const byId = new Map(agents.map((a) => [a.id, a]));
  const nextWorkers: SwarmWorkerState[] = run.workers.map((w) => {
    if (w.status === "pending" || w.status === "launching" || w.status === "failed") return w;
    const ag = byId.get(w.threadId);
    if (!ag) return w;
    if (ag.state === "typing" || ag.state === "walking" || ag.state === "alert") {
      return { ...w, status: "running", seenRunning: true };
    }
    if (ag.state === "idle" || ag.state === "sleeping") {
      // Settle immediately once observed running, or after 4.5s post-launch grace if a fast worker finished between polls
      const elapsed = w.launchedAt ? Date.now() - w.launchedAt : 0;
      if (w.seenRunning || elapsed >= 4500) {
        return { ...w, status: "settled" };
      }
    }
    return w;
  });

  const nonVerifiers = nextWorkers.filter((w) => w.role !== "verifier");
  const allBuildersDone =
    nonVerifiers.length > 0 && nonVerifiers.every((w) => w.status === "settled" || w.status === "failed");
  const anyBuilderSettled = nonVerifiers.some((w) => w.status === "settled");
  const allBuildersFailed = nonVerifiers.length > 0 && nonVerifiers.every((w) => w.status === "failed");
  const deferredVerifier = nextWorkers.find((w) => w.role === "verifier" && w.status === "pending");

  let shouldSpawnVerifier: SwarmWorkerState | null = null;
  let nextStatus: SwarmRun["status"] = run.status;
  let verifierSpawned = run.verifierSpawned;

  if (allBuildersFailed) {
    nextStatus = "failed";
  } else if (allBuildersDone && anyBuilderSettled && deferredVerifier && run.autoVerify && !run.verifierSpawned) {
    shouldSpawnVerifier = deferredVerifier;
    verifierSpawned = true;
    nextStatus = "verifying";
  } else {
    const allDone = nextWorkers.every((w) => w.status === "settled" || w.status === "failed");
    const anySettled = nextWorkers.some((w) => w.status === "settled");
    if (allDone && nextWorkers.length > 0) {
      nextStatus = anySettled ? "completed" : "failed";
    }
  }

  return {
    nextRun: {
      ...run,
      status: nextStatus,
      verifierSpawned,
      workers: nextWorkers
    },
    shouldSpawnVerifier
  };
}
