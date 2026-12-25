/* The server's overview: projects, threads, models, usage, schedules and tools. */

import { DESKS, FLOOR_WING_CAPACITY, WAR_ROOM_SEATS } from "../../engine/collision.ts";
import type { T3ProjectShell, T3ScheduledTaskRecord, T3ThreadShell, T3UsageSummaryPayload } from "./wire.ts";
import type {
  AgentAppearance,
  AgentState,
  ApprovalGate,
  AutomationItem,
  FloorAgent,
  HairStyle,
  InteractionMode,
  LiveToolInventory,
  ModelOption,
  PendingQuestionRequest,
  PermissionMode,
  ProviderQuota,
  ThinkingLevel,
  ThreadFamilyNode,
  ThreadRelationship,
  UserInputQuestion
} from "../types";

/**
 * Compute the parent directory path for remote `filesystem.browse` navigation.
 * Properly walks up POSIX paths to `/` (never getting stuck at `/home`) and Windows paths to `C:\`.
 */
export function computeParentBrowsePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "/";
  const isWin = /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\");
  if (isWin) {
    const clean = trimmed.replace(/[\\/]+$/, "");
    if (/^[a-zA-Z]:$/.test(clean)) return `${clean}\\`;
    const parent = clean.replace(/[\\/][^\\/]+$/, "");
    if (!parent) return clean;
    return /^[a-zA-Z]:$/.test(parent) ? `${parent}\\` : parent;
  }
  const clean = trimmed.replace(/\/+$/, "");
  if (!clean || clean === "/") return "/";
  const idx = clean.lastIndexOf("/");
  if (idx <= 0) return "/";
  return clean.slice(0, idx);
}

/**
 * Ensure a directory path ends with a platform-appropriate separator so T3 Code
 * `filesystem.browse` lists entries inside that directory rather than prefix-filtering its parent.
 */
export function formatBrowseDirPath(dirPath: string): string {
  const trimmed = dirPath.trim();
  if (!trimmed) return "~/";
  if (trimmed === "~" || trimmed === "~/") return "~/";
  if (trimmed === "/") return "/";
  const sep = trimmed.includes("\\") || /^[a-zA-Z]:/.test(trimmed) ? "\\" : "/";
  return trimmed.endsWith("/") || trimmed.endsWith("\\") ? trimmed : `${trimmed}${sep}`;
}

const HAIR_STYLES: HairStyle[] = ["part", "bob", "curly", "pony", "cap", "messy"];

const SKIN_TONES: Array<[string, string, string]> = [
  ["#F4C9A4", "#FFE0C4", "#D49E74"],
  ["#DCA078", "#F0BA95", "#B57952"],
  ["#F6D4B8", "#FFE7D2", "#D6A885"],
  ["#EEC2A0", "#FFD9BC", "#C9936D"],
  ["#A8704E", "#C78B67", "#7F5135"]
];

const HAIR_TONES: Array<[string, string, string]> = [
  ["#261C2C", "#4D3B59", "#15101A"],
  ["#3A241B", "#664232", "#241510"],
  ["#1D1B22", "#3E3A47", "#111015"],
  ["#823D22", "#B55D3A", "#522412"],
  ["#584A3D", "#84715E", "#382E25"]
];

const PROVIDER_SHIRTS: Record<string, [string, string, string, string]> = {
  claude: ["#C84D12", "#F06E2B", "#8E3308", "#F2F3F7"],
  codex: ["#2C3E52", "#486482", "#1B2836", "#FFC247"],
  gemini: ["#1B6B4F", "#2F9672", "#114634", "#74B8E8"],
  ollama: ["#3A3F50", "#575F78", "#242834", "#3DDC97"]
};

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function normalizeProvider(raw?: string): { providerId: string; cli: string; defaultModel: string } {
  const low = (raw ?? "").toLowerCase();
  if (low.includes("openai") || low.includes("codex") || low.includes("gpt")) {
    return { providerId: "codex", cli: "codex-cli", defaultModel: "GPT-5.4" };
  }
  if (low.includes("gemini") || low.includes("google") || low.includes("antigravity")) {
    return { providerId: "gemini", cli: "antigravity", defaultModel: "Gemini Pro" };
  }
  if (low.includes("ollama") || low.includes("local") || low.includes("opencode") || low.includes("qwen")) {
    return { providerId: "ollama", cli: "opencode", defaultModel: "Local LLM" };
  }
  return { providerId: "claude", cli: "claude-code", defaultModel: "Claude" };
}

export function projectRepoName(project?: T3ProjectShell): string {
  if (project?.title?.trim()) return project.title.trim();
  if (project?.workspaceRoot) {
    const clean = project.workspaceRoot.replace(/[\\/]+$/, "");
    const seg = clean.split(/[\\/]/).pop();
    if (seg) return seg;
  }
  return "t3-workspace";
}

function buildAppearanceForThread(threadId: string, providerId: string): AgentAppearance {
  const h = stableHash(threadId);
  const hairStyle = HAIR_STYLES[h % HAIR_STYLES.length];
  const [skin, skinHi, skinSh] = SKIN_TONES[(h >> 3) % SKIN_TONES.length];
  const [hair, hairHi, hairSh] = HAIR_TONES[(h >> 6) % HAIR_TONES.length];
  const [shirt, shirtHi, shirtSh, accent] = PROVIDER_SHIRTS[providerId] ?? PROVIDER_SHIRTS.claude;
  return {
    hairStyle,
    hair,
    hairHi,
    hairSh,
    skin,
    skinHi,
    skinSh,
    shirt,
    shirtHi,
    shirtSh,
    accent,
    pants: "#1E222D",
    glasses: (h & 4) !== 0,
    headset: (h & 8) !== 0
  };
}

function mapThreadStatusToAgentState(thread: T3ThreadShell): AgentState {
  if (thread.pendingRuntimeRequest) return "alert";
  const act = (thread.activityRunStatus ?? "").toLowerCase();
  const base = (thread.status ?? "").toLowerCase();
  const st = act || base;
  if (st === "running" || st === "starting" || st === "preparing" || st === "queued") return "typing";
  if (st === "waiting") return "alert";
  if (thread.archivedAt || thread.snoozedUntil || base === "settled" || act === "settled") return "sleeping";
  return "idle";
}

export function normalizeWorkspacePath(raw?: string): string {
  const trimmed = (raw ?? "").trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  // Windows drive or UNC paths are case-insensitive; preserve case on POSIX paths
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\")) {
    return trimmed.replace(/\//g, "\\").toLowerCase();
  }
  return trimmed;
}

/** Compact, human-readable display ID for long T3 Code thread/delegated-task IDs. */
export function formatShortAgentId(id: string): string {
  const clean = String(id ?? "").trim();
  if (clean.length <= 14) return clean;
  const decoded = (() => {
    try {
      return decodeURIComponent(clean);
    } catch {
      return clean;
    }
  })();
  const tail = decoded.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toLowerCase() || clean.slice(-6);
  const prefix = decoded.includes("delegated") || decoded.includes("task") ? "task" : "th";
  return `${prefix}#${tail}`;
}

function extractThinkingLevel(
  options?: Record<string, unknown> | Array<{ id?: string; value?: unknown }>
): ThinkingLevel | undefined {
  const valid = new Set<ThinkingLevel>(["off", "low", "medium", "high", "xhigh", "max"]);
  const normalize = (val: unknown): ThinkingLevel | undefined => {
    const s = String(val ?? "").toLowerCase().trim();
    if (s === "none" || s === "disabled") return "off";
    return valid.has(s as ThinkingLevel) ? (s as ThinkingLevel) : undefined;
  };
  if (!options) return undefined;
  if (Array.isArray(options)) {
    for (const entry of options) {
      if (entry?.id === "effort" || entry?.id === "reasoningEffort" || entry?.id === "thinking") {
        const hit = normalize(entry.value);
        if (hit) return hit;
      }
    }
    return undefined;
  }
  return (
    normalize(options.effort) ??
    normalize(options.reasoningEffort) ??
    normalize(options.thinking)
  );
}

/**
 * Extract ONLY real installed & enabled providers, models, and reasoning/thinking effort options
 * from T3 Code `server.getConfig` (`o8.providers: J6[]`).
 */
export function mapServerConfigToCatalog(cfg: Record<string, unknown>): {
  providers: ProviderQuota[];
  models: ModelOption[];
} {
  const rawProviders = Array.isArray(cfg.providers) ? cfg.providers : [];
  const providers: ProviderQuota[] = [];
  const models: ModelOption[] = [];
  const seenModels = new Set<string>();
  const validLevels = new Set<ThinkingLevel>(["off", "low", "medium", "high", "xhigh", "max"]);

  for (const p of rawProviders) {
    if (!p || typeof p !== "object") continue;
    const provObj = p as Record<string, unknown>;
    if (provObj.enabled === false || provObj.installed === false) continue;
    if (provObj.availability === "unavailable" || provObj.status === "disabled") continue;

    const instanceId = String(
      provObj.instanceId ?? provObj.providerInstanceId ?? provObj.id ?? provObj.driver ?? provObj.provider ?? ""
    ).trim();
    if (!instanceId) continue;

    const driver = String(provObj.driver ?? provObj.driverKind ?? provObj.provider ?? instanceId).trim();
    const norm = normalizeProvider(driver);
    const displayName =
      typeof provObj.displayName === "string" && provObj.displayName.trim()
        ? provObj.displayName.trim()
        : norm.providerId === "claude"
          ? "Claude Code"
          : norm.providerId === "codex"
            ? "Codex CLI"
            : norm.providerId === "gemini"
              ? "Antigravity"
              : norm.providerId === "ollama"
                ? "Ollama / Local"
                : instanceId;
    const isLocal =
      norm.providerId === "ollama" ||
      driver.toLowerCase().includes("ollama") ||
      driver.toLowerCase().includes("local");

    const defaultEffortKey = norm.providerId === "claude" ? "effort" : "reasoningEffort";
    const defaultLevels: ThinkingLevel[] =
      norm.providerId === "claude"
        ? ["off", "low", "medium", "high", "xhigh", "max"]
        : norm.providerId === "codex"
          ? ["low", "medium", "high", "xhigh"]
          : ["off", "low", "medium", "high"];

    const rawModels = Array.isArray(provObj.models) ? provObj.models : [];
    const provModelLabels: string[] = [];

    for (const m of rawModels) {
      const mObj = typeof m === "string" ? { slug: m, name: m } : (m as Record<string, unknown>);
      if (mObj?.supportsTextGeneration === false) continue;
      const slug = String(mObj?.slug ?? mObj?.id ?? "").trim();
      if (!slug) continue;
      const key = `${instanceId}:${slug}`;
      if (seenModels.has(key)) continue;
      seenModels.add(key);

      const label = String(mObj?.shortName ?? mObj?.name ?? mObj?.label ?? slug).trim();
      provModelLabels.push(label);

      let effortKey = defaultEffortKey;
      let levels: ThinkingLevel[] = defaultLevels;
      const optList = Array.isArray(mObj?.options)
        ? mObj.options
        : Array.isArray((mObj?.capabilities as Record<string, unknown> | undefined)?.optionDescriptors)
          ? ((mObj.capabilities as Record<string, unknown>).optionDescriptors as unknown[])
          : [];
      for (const opt of optList) {
        if (!opt || typeof opt !== "object") continue;
        const o = opt as Record<string, unknown>;
        const oid = String(o.id ?? "");
        if (oid === "effort" || oid === "reasoningEffort") {
          effortKey = oid;
          const choices = Array.isArray(o.choices) ? o.choices : Array.isArray(o.options) ? o.options : [];
          const parsed = choices
            .map((c) => {
              const cid = typeof c === "string" ? c : String((c as Record<string, unknown>)?.id ?? (c as Record<string, unknown>)?.value ?? "");
              const low = cid.toLowerCase().trim();
              return low === "none" ? "off" : low;
            })
            .filter((lvl): lvl is ThinkingLevel => validLevels.has(lvl as ThinkingLevel));
          if (parsed.length > 0) levels = parsed;
        }
      }

      models.push({
        id: slug,
        label,
        providerId: instanceId,
        instanceId,
        effortKey,
        thinkingLevels: levels
      });
    }

    // Extract live provider usageLimits percentage if reported in J6.usageLimits.windows
    let usedPct = 0;
    const usageLimits = provObj.usageLimits as { windows?: Array<{ usedPercent?: number }> } | undefined;
    if (Array.isArray(usageLimits?.windows) && usageLimits.windows.length > 0) {
      const maxWin = Math.max(
        ...usageLimits.windows.map((w) => (typeof w?.usedPercent === "number" ? w.usedPercent : 0))
      );
      usedPct = Math.max(0, Math.min(100, Math.round(maxWin)));
    }
    const status = typeof provObj.status === "string" ? provObj.status : "ready";
    providers.push({
      id: instanceId,
      instanceId,
      driver,
      status,
      name: displayName,
      models: provModelLabels.slice(0, 3).join(" · ") || driver,
      usedPct,
      softCap: isLocal ? 100 : 85,
      rateLimited: status === "error" || (!isLocal && usedPct >= 100),
      local: isLocal
    });
  }

  return { providers, models };
}

/** Back-compat helper returning just the parsed ModelOption[] list from `server.getConfig`. */
export function mapServerConfigToModels(cfg: Record<string, unknown>): ModelOption[] {
  return mapServerConfigToCatalog(cfg).models;
}

/** Match a saved/normalized provider ID (e.g. "claude") against the active live provider list (e.g. "claudeAgent"). */
export function resolveLiveProviderId(rawId: string | undefined, providers: ProviderQuota[]): string {
  if (providers.length === 0) return rawId ?? "";
  if (rawId) {
    const exact = providers.find((p) => p.id === rawId || p.instanceId === rawId);
    if (exact) return exact.id;
    const targetNorm = normalizeProvider(rawId).providerId;
    const byNorm = providers.find((p) => normalizeProvider(p.driver ?? p.id).providerId === targetNorm);
    if (byNorm) return byNorm.id;
  }
  return providers[0].id;
}

/** Short human label for the bottom telemetry usage meter pill. */
export function shortProviderName(pr: ProviderQuota): string {
  const low = `${pr.driver ?? ""} ${pr.id} ${pr.name}`.toLowerCase();
  if (low.includes("claude")) return "Claude";
  if (low.includes("codex") || low.includes("openai")) return "Codex";
  if (low.includes("gemini") || low.includes("antigravity")) return "Gemini";
  if (low.includes("cursor")) return "Cursor";
  if (low.includes("ollama") || pr.local) return "Local";
  return pr.name.split(/\s+/)[0] || pr.id;
}

export function mapT3ThreadToFloorAgent(
  thread: T3ThreadShell,
  project: T3ProjectShell | undefined,
  slotIndex: number
): { agent: FloorAgent; gate?: ApprovalGate; question?: PendingQuestionRequest } {
  const repo = projectRepoName(project);
  const prov = normalizeProvider(
    thread.modelSelection?.provider ?? thread.modelSelection?.instanceId ?? thread.providerInstanceId
  );
  const model = thread.modelSelection?.model ?? thread.modelSelection?.modelId ?? prov.defaultModel;
  const thinkingLevel = extractThinkingLevel(thread.modelSelection?.options);
  const wingSlot = slotIndex % FLOOR_WING_CAPACITY;
  const desk = wingSlot < DESKS.length ? DESKS[wingSlot] : null;
  const warSeat = !desk ? WAR_ROOM_SEATS[(wingSlot - DESKS.length) % WAR_ROOM_SEATS.length] : null;
  const state = mapThreadStatusToAgentState(thread);
  const shortName = (thread.title?.trim() || thread.id.slice(0, 12)).slice(0, 18);
  const rawBranch = thread.branch?.trim() || (thread.worktreePath ? thread.worktreePath.split(/[\\/]/).pop() : null) || "main";
  const latestText = thread.latestVisibleMessage?.text?.replace(/\s+/g, " ").trim();
  const isUserInputPending = thread.pendingRuntimeRequest?.kind === "user_input";
  const bubble = isUserInputPending
    ? "? question (!)"
    : thread.pendingRuntimeRequest
      ? `[!] ${(thread.pendingRuntimeRequest.command ?? thread.pendingRuntimeRequest.title ?? "approval").slice(0, 22)}`
      : thread.hasActionableProposedPlan
        ? "[plan] review ready"
        : state === "sleeping"
          ? "zZ · settled"
          : (latestText || shortName).slice(0, 26);

  const perm: PermissionMode =
    thread.runtimeMode === "supervised" || thread.runtimeMode === "auto-accept-edits"
      ? "supervised"
      : thread.runtimeMode === "approval-required"
        ? "approval-required"
        : "full-access";
  const interactionMode: InteractionMode = thread.interactionMode === "plan" ? "plan" : "default";

  const shortId = formatShortAgentId(thread.id);
  const resolvedCwd = thread.worktreePath?.trim() || project?.workspaceRoot?.trim() || undefined;
  const hasIsolatedWorktree = Boolean(
    thread.worktreePath?.trim() &&
      (!project?.workspaceRoot?.trim() || thread.worktreePath.trim() !== project.workspaceRoot.trim())
  );
  const relRaw = thread.lineage?.relationshipToParent;
  const relationshipToParent: ThreadRelationship =
    relRaw === "subagent" || relRaw === "fork" ? relRaw : null;
  const parentThreadId =
    typeof thread.lineage?.parentThreadId === "string" && thread.lineage.parentThreadId.trim()
      ? thread.lineage.parentThreadId.trim()
      : null;
  const rootThreadId =
    typeof thread.lineage?.rootThreadId === "string" && thread.lineage.rootThreadId.trim()
      ? thread.lineage.rootThreadId.trim()
      : thread.id;
  const pendingSubagentCount = Array.isArray(thread.pendingBackgroundTasks)
    ? thread.pendingBackgroundTasks.filter((t) => !t?.kind || t.kind === "subagent").length
    : 0;
  const exactInstanceId = (thread.modelSelection?.instanceId ?? thread.providerInstanceId)?.trim() || undefined;
  const agent: FloorAgent = {
    id: thread.id,
    num: slotIndex + 2,
    ext: String(101 + slotIndex),
    name: shortName,
    fullTitle: thread.title?.trim() || shortName,
    title: `${prov.cli} · ${repo}`,
    tier: prov.providerId === "claude" ? "[tier-1]" : prov.providerId === "ollama" ? "[tier-3]" : "[tier-2]",
    repo,
    projectId: project?.id ?? thread.projectId,
    archivedAt: thread.archivedAt ?? null,
    providerId: exactInstanceId ?? prov.providerId,
    providerInstanceId: exactInstanceId,
    cli: prov.cli,
    model,
    thinkingLevel,
    worktree: rawBranch,
    cwd: resolvedCwd,
    hasIsolatedWorktree,
    pinnedAt: thread.pinnedAt ?? null,
    activeRunId: thread.activeRunId ?? null,
    parentThreadId,
    rootThreadId,
    relationshipToParent,
    sideChat: Boolean(thread.lineage?.sideChat),
    pendingSubagentCount,
    permissionMode: perm,
    interactionMode,
    hasActionableProposedPlan: Boolean(thread.hasActionableProposedPlan),
    ctxPct: state === "typing" ? 32 : 14,
    uptime: "live",
    shipped: rawBranch,
    bio: `Live t3code thread (${shortId}) on ${repo} · ${rawBranch}.`,
    perk: `Provider: ${prov.providerId}`,
    state,
    bubble,
    seatType: desk ? "bullpen" : "war-room",
    deskId: desk ? desk.id : warSeat!.id,
    seatX: desk ? desk.seatX : warSeat!.seatX,
    seatY: desk ? desk.seatY : warSeat!.seatY,
    exitX: desk ? desk.exitX : warSeat!.exitX,
    exitY: desk ? desk.exitY : warSeat!.exitY,
    exitPath: warSeat?.exitPath,
    homeFace: desk ? "up" : warSeat!.face,
    appearance: buildAppearanceForThread(thread.id, prov.providerId),
    ptyLog: [
      `[t3code] live thread ${shortId} attached (${repo} · ${rawBranch})`,
      latestText ? `> ${latestText.slice(0, 140)}` : `[status] ${thread.status ?? "ready"}`
    ]
  };

  let gate: ApprovalGate | undefined;
  let question: PendingQuestionRequest | undefined;
  if (thread.pendingRuntimeRequest) {
    const req = thread.pendingRuntimeRequest;
    const reqId = (req.id ?? req.requestId)?.trim();
    if (reqId && isUserInputPending) {
      const normalizedQs: UserInputQuestion[] =
        Array.isArray(req.questions) && req.questions.length > 0
          ? req.questions
              .filter((q) => q && (q.question || q.header))
              .map((q, qi) => ({
                id: q.id || `q-${qi + 1}`,
                header: q.header?.trim() || `Question ${qi + 1}`,
                question: q.question?.trim() || q.header?.trim() || "Please choose an option",
                options: (q.options ?? [])
                  .filter((o) => o && o.label)
                  .map((o) => ({
                    label: String(o.label),
                    description: o.description ? String(o.description) : undefined,
                    value: o.value ? String(o.value) : undefined,
                    preview: o.preview ? String(o.preview) : undefined
                  })),
                multiSelect: Boolean(q.multiSelect),
                minSelections: typeof q.minSelections === "number" ? q.minSelections : undefined,
                allowCustomAnswer: q.allowCustomAnswer !== false,
                initialAnswer: q.initialAnswer,
                required: q.required !== false
              }))
          : [
              {
                id: "reply",
                header: req.title?.trim() || "Agent Question",
                question: req.prompt?.trim() || `${shortName} is waiting for your input.`,
                options: [],
                allowCustomAnswer: true,
                required: true
              }
            ];
      question = {
        id: reqId,
        agentId: thread.id,
        agentName: shortName,
        worktree: rawBranch,
        questions: normalizedQs,
        status: "pending",
        age: "live"
      };
    } else if (reqId && !isUserInputPending) {
      gate = {
        id: reqId,
        agentId: thread.id,
        agentName: shortName,
        worktree: rawBranch,
        scope: req.scope ?? req.kind ?? "RuntimeRequestScope",
        title: req.title ?? req.prompt ?? `Approval requested by ${shortName}`,
        command: req.command ?? req.prompt ?? `${req.kind ?? "runtime-request"} (${reqId})`,
        age: "live",
        status: "pending"
      };
    }
  }

  return { agent, gate, question };
}

/** Map a `T3ThreadShell` returned by `orchestration.getThreadFamily` into a normalized `ThreadFamilyNode`. */
export function mapT3ThreadToFamilyNode(
  thread: T3ThreadShell,
  project: T3ProjectShell | undefined,
  inLiveShell: boolean
): ThreadFamilyNode {
  const { agent } = mapT3ThreadToFloorAgent(thread, project, 0);
  const latestPreview = thread.latestVisibleMessage?.text?.replace(/\s+/g, " ").trim().slice(0, 120) || undefined;
  return {
    id: thread.id,
    projectId: project?.id ?? thread.projectId,
    repo: agent.repo,
    title: agent.fullTitle || agent.name,
    state: agent.state,
    cli: agent.cli,
    model: agent.model,
    worktree: agent.worktree,
    parentThreadId: agent.parentThreadId ?? null,
    rootThreadId: agent.rootThreadId ?? thread.id,
    relationshipToParent: agent.relationshipToParent ?? null,
    sideChat: agent.sideChat,
    archivedAt: agent.archivedAt ?? null,
    pinnedAt: agent.pinnedAt ?? null,
    activeRunId: agent.activeRunId ?? null,
    pendingSubagentCount: agent.pendingSubagentCount ?? 0,
    updatedAt: thread.updatedAt,
    createdAt: thread.createdAt,
    latestPreview,
    inLiveShell
  };
}

/** Build the required `{ sinceDay, untilDay, timeZone }` payload for T3 Code `server.getUsageSummary`. */
export function buildUsageSummaryPayload(now: Date = new Date()): {
  sinceDay: string;
  untilDay: string;
  timeZone: string;
} {
  const timeZone =
    typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      : "UTC";
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return { sinceDay: day, untilDay: day, timeZone };
}

/** Summarize T3 Code `server.getUsageSummary` buckets into 0..100 provider meters. */
export function mapUsageSummaryToQuotas(
  summary: T3UsageSummaryPayload
): Array<{ providerId: string; usedPct: number; rateLimited?: boolean }> {
  const tokenByProvider = new Map<string, number>();
  const rateLimitedByProvider = new Map<string, boolean>();

  for (const b of summary.buckets ?? []) {
    const { providerId } = normalizeProvider(b.provider);
    const tok =
      b.totals?.totalTokens ??
      (b.totals?.inputTokens ?? 0) + (b.totals?.outputTokens ?? 0) + (b.totals?.cacheReadTokens ?? 0);
    tokenByProvider.set(providerId, (tokenByProvider.get(providerId) ?? 0) + Math.max(0, tok));
  }
  for (const s of summary.sources ?? []) {
    const { providerId } = normalizeProvider(s.fingerprint?.provider);
    if (s.rateLimited || s.status === "rate_limited") {
      rateLimitedByProvider.set(providerId, true);
    }
  }

  // Approximate 5h window budget per provider (tokens) so micro-meters give live relative load
  const BUDGET: Record<string, number> = {
    claude: 2_500_000,
    codex: 3_000_000,
    gemini: 4_000_000,
    ollama: 10_000_000
  };
  const out: Array<{ providerId: string; usedPct: number; rateLimited?: boolean }> = [];
  const seen = new Set([...tokenByProvider.keys(), ...rateLimitedByProvider.keys()]);
  for (const providerId of seen) {
    const tok = tokenByProvider.get(providerId) ?? 0;
    const pct = Math.min(100, Math.round((tok / (BUDGET[providerId] ?? 2_500_000)) * 100));
    out.push({
      providerId,
      usedPct: pct,
      rateLimited: rateLimitedByProvider.get(providerId)
    });
  }
  return out;
}

function formatT3Schedule(sched?: T3ScheduledTaskRecord["schedule"]): string {
  if (!sched) return "scheduled";
  if (sched.type === "interval" && typeof sched.everyMs === "number") {
    const mins = Math.max(1, Math.round(sched.everyMs / 60000));
    if (mins % 60 === 0) {
      const hrs = mins / 60;
      return `every ${hrs}h`;
    }
    return `every ${mins}m`;
  }
  if (sched.type === "fixed_time" && sched.timeOfDay) {
    return `daily ${sched.timeOfDay}`;
  }
  if (sched.type === "once" && sched.runAt) {
    return `once ${sched.runAt.slice(0, 16).replace("T", " ")}`;
  }
  if (sched.type === "webhook") return "webhook";
  return sched.type ?? "scheduled";
}

/** Map live T3 Code `scheduledTasks.subscribe` records into Stage Floor AutomationItems. */
export function mapT3ScheduledTasksToAutomations(
  records: T3ScheduledTaskRecord[],
  projects: Map<string, T3ProjectShell>
): AutomationItem[] {
  return records
    .filter((r) => r && typeof r.id === "string")
    .map((r) => {
      const proj = r.projectId ? projects.get(r.projectId) : undefined;
      const repo = projectRepoName(proj);
      const model = r.modelSelection?.model ?? r.modelSelection?.instanceId ?? "default";
      return {
        id: r.id,
        name: r.title?.trim() || r.id,
        trigger: formatT3Schedule(r.schedule),
        route: `${repo} · ${model}`,
        enabled: Boolean(r.enabled),
        prompt: r.prompt,
        repo,
        projectId: r.projectId,
        lastRunStatus: r.lastRunStatus,
        lastRunAt: r.lastRunAt,
        nextRunAt: r.nextRunAt,
        runCount: r.runCount ?? 0,
        lastRunError: r.lastRunError,
        live: true
      };
    });
}

/** Map live T3 Code `tools.list` response into LiveToolInventory. */
export function mapT3ToolsListToInventory(raw: Record<string, unknown>): LiveToolInventory {
  const rawMcps = Array.isArray(raw.mcpServers) ? raw.mcpServers : [];
  const rawSkills = Array.isArray(raw.skills) ? raw.skills : [];
  return {
    mcpServers: rawMcps
      .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
      .map((m) => ({
        name: String(m.name ?? "mcp"),
        summary: String(m.summary ?? ""),
        definedBy: String(m.definedBy ?? "settings"),
        enabled: Boolean(m.enabled)
      })),
    skills: rawSkills
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
      .map((s) => ({
        name: String(s.name ?? "skill"),
        description: typeof s.description === "string" ? s.description : undefined,
        providers: Array.isArray(s.providers) ? s.providers.map(String) : [],
        enabled: Boolean(s.enabled)
      }))
  };
}
