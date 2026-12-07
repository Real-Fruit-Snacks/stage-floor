import type { PendingQuestionRequest, ThreadTurn } from "../transport/types.ts";

function hasRichOptions(q: PendingQuestionRequest): boolean {
  return q.questions.some((item) => item.options.length > 0);
}

/**
 * Merge an existing hydrated question with an incoming update without clobbering
 * hydrated options when the incoming record is a bare shell-summary (`options: []`).
 */
export function mergePreservingHydratedOptions(
  existing: PendingQuestionRequest,
  incoming: PendingQuestionRequest
): PendingQuestionRequest {
  if (!hasRichOptions(incoming) && hasRichOptions(existing)) {
    const next: PendingQuestionRequest = {
      ...existing,
      status: incoming.status,
      age: incoming.age || existing.age
    };
    if (incoming.answers) {
      next.answers = incoming.answers;
    } else if (incoming.status === "pending") {
      delete next.answers;
    }
    return next;
  }
  return incoming;
}

/**
 * Reconcile questions on an authoritative `shell_snapshot`:
 * - Drops questions for agents removed from `liveIds`.
 * - Prunes stale `status === "pending"` questions absent from `incoming`.
 * - Preserves answered/dismissed history for live agents.
 * - Re-syncs authoritative server `incoming` pending questions (preserving hydrated options
 *   and reopening questions whose optimistic local submit was lost across a reconnect).
 */
export function mergeQuestionsOnShellSnapshot(
  prev: PendingQuestionRequest[],
  liveIds: ReadonlySet<string>,
  incoming: PendingQuestionRequest[]
): PendingQuestionRequest[] {
  const incomingIds = new Set(incoming.map((q) => q.id));
  const retained = prev.filter(
    (q) => liveIds.has(q.agentId) && (q.status !== "pending" || incomingIds.has(q.id))
  );
  const byId = new Map(retained.map((q) => [q.id, q]));
  for (const sq of incoming) {
    const existing = byId.get(sq.id);
    if (!existing) {
      byId.set(sq.id, sq);
    } else {
      byId.set(sq.id, mergePreservingHydratedOptions(existing, sq));
    }
  }
  return [...byId.values()];
}

/**
 * Reconcile a single `agent_upserted` question update or clear pending questions for `agentId`.
 */
export function mergeQuestionOnAgentUpsert(
  prev: PendingQuestionRequest[],
  agentId: string,
  incoming?: PendingQuestionRequest,
  clearPending?: boolean
): PendingQuestionRequest[] {
  if (incoming) {
    const existing = prev.find((item) => item.id === incoming.id);
    if (!existing) return [incoming, ...prev];
    if (existing.status !== "pending" && incoming.status === "pending") {
      return prev;
    }
    return prev.map((item) => (item.id === incoming.id ? mergePreservingHydratedOptions(item, incoming) : item));
  }
  if (clearPending) {
    return prev.filter((q) => !(q.agentId === agentId && q.status === "pending"));
  }
  return prev;
}

/**
 * Merge an explicit `question_updated` event (e.g. runtime-request update or `Exit -> Failure`
 * rollback) without clobbering hydrated options with an empty-options shell summary.
 */
export function mergeQuestionUpdate(
  prev: PendingQuestionRequest[],
  incoming: PendingQuestionRequest
): PendingQuestionRequest[] {
  const existing = prev.find((q) => q.id === incoming.id);
  if (!existing) return [incoming, ...prev];
  const merged = mergePreservingHydratedOptions(existing, incoming);
  return prev.map((q) => (q.id === incoming.id ? merged : q));
}

/**
 * Keep `turns[].userInputRequest` in sync when `question_updated` (e.g. rollback to `"pending"`) arrives.
 */
export function syncTurnsForQuestionUpdate(
  turns: ThreadTurn[],
  incoming: PendingQuestionRequest
): ThreadTurn[] {
  let changed = false;
  const next = turns.map((t) => {
    if (t.userInputRequest?.id !== incoming.id) return t;
    changed = true;
    return {
      ...t,
      userInputRequest: mergePreservingHydratedOptions(t.userInputRequest, incoming)
    };
  });
  return changed ? next : turns;
}

/**
 * Reconcile questions when `thread_hydrated` arrives for `agentId`.
 * Preserves existing shell-summary pending questions when `hydrated` is empty so a projection
 * that omits a `user_input_request` turnItem does not drop a live prompt.
 */
export function mergeQuestionsOnThreadHydrated(
  prev: PendingQuestionRequest[],
  agentId: string,
  hydrated: PendingQuestionRequest[]
): PendingQuestionRequest[] {
  if (hydrated.length === 0) return prev;
  const existingForAgent = prev.filter((q) => q.agentId === agentId);
  const existingById = new Map(existingForAgent.map((q) => [q.id, q]));
  const hydratedIds = new Set(hydrated.map((hq) => hq.id));
  const mergedHydrated = hydrated.map((hq) => {
    const existing = existingById.get(hq.id);
    return existing ? mergePreservingHydratedOptions(existing, hq) : hq;
  });
  // Keep any active shell-summary pending question not yet reflected in hydrated turnItems
  const unrepresentedPending = existingForAgent.filter(
    (q) => q.status === "pending" && !hydratedIds.has(q.id)
  );
  return [...prev.filter((q) => q.agentId !== agentId), ...unrepresentedPending, ...mergedHydrated];
}
