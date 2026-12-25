/* Shapes and frames of the Orchestration v2 protocol, matched against a T3 Code server, and how to read its errors. */

export interface T3ProjectShell {
  id: string;
  title?: string;
  workspaceRoot?: string;
  pinnedAt?: string | null;
  archivedAt?: string | null;
}

export interface T3PendingRuntimeRequest {
  id?: string;
  requestId?: string;
  kind?: string;
  title?: string;
  prompt?: string;
  command?: string;
  scope?: string;
  createdAt?: string;
  blocking?: boolean;
  userOnly?: boolean;
  questions?: T3TurnItem["questions"];
}

export interface T3ThreadShell {
  id: string;
  projectId: string;
  title?: string;
  providerInstanceId?: string;
  modelSelection?: {
    provider?: string;
    instanceId?: string;
    model?: string;
    modelId?: string;
    options?: Record<string, unknown> | Array<{ id?: string; value?: unknown }>;
  };
  runtimeMode?: string;
  interactionMode?: string;
  hasActionableProposedPlan?: boolean;
  branch?: string | null;
  worktreePath?: string | null;
  activeRunId?: string | null;
  pinnedAt?: string | null;
  status?: string;
  activityRunStatus?: string | null;
  pendingRuntimeRequest?: T3PendingRuntimeRequest | null;
  latestVisibleMessage?: {
    id?: string;
    role?: string;
    text?: string;
    updatedAt?: string;
  } | null;
  archivedAt?: string | null;
  snoozedUntil?: string | null;
  lineage?: {
    parentThreadId?: string | null;
    relationshipToParent?: "subagent" | "fork" | null;
    rootThreadId?: string | null;
    sideChat?: boolean;
  } | null;
  pendingBackgroundTasks?: Array<{ taskId?: string; kind?: string }>;
  updatedAt?: string;
  createdAt?: string;
}

export interface T3ShellSnapshotPayload {
  projects?: T3ProjectShell[];
  threads?: T3ThreadShell[];
}

export interface T3UsageSummaryPayload {
  buckets?: Array<{
    provider?: string;
    day?: string;
    totals?: {
      inputTokens?: number;
      outputTokens?: number;
      totalTokens?: number;
      cacheReadTokens?: number;
    };
  }>;
  sources?: Array<{
    fingerprint?: { provider?: string };
    status?: string;
    rateLimited?: boolean;
  }>;
}

export interface T3ThreadMessage {
  id: string;
  threadId?: string;
  runId?: string | null;
  role?: "user" | "assistant" | "system" | string;
  text?: string;
  streaming?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface T3CheckpointFile {
  path?: string;
  kind?: string;
  additions?: number;
  deletions?: number;
}

export interface T3CheckpointItem {
  id: string;
  threadId?: string;
  scopeId?: string;
  runId?: string | null;
  ordinalWithinScope?: number;
  appRunOrdinal?: number | null;
  ref?: string;
  status?: "ready" | "missing" | "error" | "stale" | string;
  files?: T3CheckpointFile[];
  filesTotal?: { count?: number; additions?: number; deletions?: number };
  capturedAt?: string;
}

export interface T3TurnItem {
  id: string;
  type: string;
  threadId?: string;
  runId?: string | null;
  ordinal?: number;
  status?: string;
  title?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  updatedAt?: string;
  messageId?: string;
  text?: string;
  streaming?: boolean;
  planId?: string;
  markdown?: string;
  explanation?: string;
  steps?: Array<{ id?: string; text?: string; step?: string; status?: string }>;
  requestId?: string;
  questions?: Array<{
    id?: string;
    header?: string;
    question?: string;
    options?: Array<{ label?: string; description?: string; value?: string; preview?: string }>;
    multiSelect?: boolean;
    minSelections?: number;
    allowCustomAnswer?: boolean;
    initialAnswer?: string;
    required?: boolean;
  }>;
  questionAnswer?: {
    requestId?: string;
    answers?: Record<string, string | string[]>;
  };
  fileName?: string;
  additions?: number;
  deletions?: number;
  diffStr?: string;
  oldStr?: string;
  newStr?: string;
  changes?: Array<{ operation?: string; path?: string; oldPath?: string }>;
  input?: unknown;
  output?: unknown;
  exitCode?: number;
  outputIndicatesFailure?: boolean;
  outputOmitted?: boolean;
  promptOmitted?: boolean;
  resultOmitted?: boolean;
  textOmitted?: boolean;
  toolName?: string | null;
  viewedImagePath?: string;
  subagentId?: string;
  origin?: string;
  driver?: string;
  childThreadId?: string | null;
  prompt?: string;
  progress?: string;
  result?: string | null;
  summary?: string;
  detail?: string;
  beforeTokenCount?: number;
  afterTokenCount?: number;
  strategy?: string;
  toModel?: string;
  pattern?: string;
  patterns?: string[];
  results?: Array<{ fileName?: string; line?: number; preview?: string; title?: string; url?: string; snippet?: string }>;
  message?: string;
  level?: string;
  failure?: { message?: string; code?: string; class?: string } | string;
}

export interface T3VisibleTurnItem {
  position?: number;
  visibility?: string;
  sourceThreadId?: string;
  sourceItemId?: string;
  item?: T3TurnItem;
}

export interface T3ThreadProjection {
  messages?: T3ThreadMessage[];
  turnItems?: T3TurnItem[];
  visibleTurnItems?: T3VisibleTurnItem[];
  checkpoints?: T3CheckpointItem[];
  runtimeRequests?: Array<{ id?: string; requestId?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> }>;
  updatedAt?: string;
}

export interface T3DiffPreviewFileMeta {
  path: string;
  previousPath?: string | null;
  changeType?: string;
  additions?: number;
  deletions?: number;
}

export interface T3DiffPreviewSource {
  id: string;
  kind?: "working-tree" | "branch-range" | "commit" | string;
  title?: string;
  baseRef?: string | null;
  headRef?: string | null;
  diff?: string;
  diffHash?: string;
  truncated?: boolean;
  patchesDeferred?: boolean;
  files?: T3DiffPreviewFileMeta[];
}

export interface T3DiffPreviewResponse {
  cwd?: string;
  generatedAt?: string;
  sources?: T3DiffPreviewSource[];
  incomplete?: boolean;
  completionToken?: string;
}

export type EffectRpcClientFrame =
  | { _tag: "Request"; id: string; tag: string; payload: unknown; headers: Array<[string, string]> }
  | { _tag: "Ack"; requestId: string }
  | { _tag: "Interrupt"; requestId: string; interruptors: string[] }
  | { _tag: "Ping" }
  | { _tag: "Pong" };

export function encodeRpcRequest(
  id: string,
  tag: string,
  payload: unknown,
  headers: Array<[string, string]> = []
): EffectRpcClientFrame {
  return { _tag: "Request", id, tag, payload, headers };
}

export function encodeRpcAck(requestId: string): EffectRpcClientFrame {
  return { _tag: "Ack", requestId };
}

export function encodeRpcInterrupt(requestId: string): EffectRpcClientFrame {
  return { _tag: "Interrupt", requestId, interruptors: [] };
}

export interface T3ScheduledTaskRecord {
  id: string;
  title?: string;
  prompt?: string;
  enabled?: boolean;
  schedule?: {
    type?: string;
    everyMs?: number;
    timeOfDay?: string;
    weekdays?: number[];
    runAt?: string;
  };
  projectId?: string;
  modelSelection?: { instanceId?: string; provider?: string; model?: string };
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  lastRunStatus?: string;
  lastRunError?: string | null;
  runCount?: number;
}

export function makeCommandId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Recursively extract a concise human-readable reason from an Effect-RPC Exit Failure payload. */
export function extractRpcFailureMessage(exit: unknown): string {
  const seen = new Set<unknown>();
  const walk = (node: unknown, depth: number): string | null => {
    if (!node || depth > 8 || seen.has(node)) return null;
    if (typeof node === "string") return node.trim() || null;
    if (typeof node !== "object") return null;
    seen.add(node);
    const rec = node as Record<string, unknown>;
    if (typeof rec.detail === "string" && rec.detail.trim()) return rec.detail.trim();
    if (typeof rec.message === "string" && rec.message.trim()) return rec.message.trim();
    for (const key of ["error", "defect", "cause", "failure", "left", "right"]) {
      if (rec[key] !== undefined) {
        const hit = walk(rec[key], depth + 1);
        if (hit) return hit;
      }
    }
    if (Array.isArray(rec.failures)) {
      for (const item of rec.failures) {
        const hit = walk(item, depth + 1);
        if (hit) return hit;
      }
    }
    if (typeof rec._tag === "string" && rec._tag !== "Failure" && rec._tag !== "Fail" && rec._tag !== "Die") {
      return rec._tag;
    }
    return null;
  };
  return (walk(exit, 0) ?? "request rejected").slice(0, 140);
}

/** Detect an Effect-RPC Exit Failure caused by an intentional client Interrupt. */
export function isRpcInterruptExit(exit: unknown): boolean {
  const seen = new Set<unknown>();
  const walk = (node: unknown, depth: number): boolean => {
    if (!node || typeof node !== "object" || depth > 8 || seen.has(node)) return false;
    seen.add(node);
    const rec = node as Record<string, unknown>;
    if (rec._tag === "Interrupt") return true;
    for (const key of ["cause", "left", "right"]) {
      if (rec[key] !== undefined && walk(rec[key], depth + 1)) return true;
    }
    if (Array.isArray(rec.failures)) {
      return rec.failures.some((item) => walk(item, depth + 1));
    }
    return false;
  };
  return walk(exit, 0);
}
