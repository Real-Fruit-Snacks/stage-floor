/* One thread's messages, turn items, checkpoints and questions, built from an `orchestration.subscribeThread` stream. */

import { applyTextDeltaAtOffset } from "../timeline.ts";
import type { T3CheckpointItem, T3ThreadMessage, T3ThreadProjection, T3TurnItem } from "../wire.ts";

export type RuntimeRequestState = {
  id?: string;
  requestId?: string;
  kind?: string;
  status?: string;
  answers?: Record<string, string | string[]>;
};

export type ThreadMirror = {
  threadId: string;
  messages: Map<string, T3ThreadMessage>;
  turnItems: Map<string, T3TurnItem>;
  itemOrder: string[];
  checkpoints: Map<string, T3CheckpointItem>;
  runtimeRequests: Map<string, RuntimeRequestState>;
  hasMoreHistory?: boolean;
};

export function emptyMirror(threadId: string): ThreadMirror {
  return {
    threadId,
    messages: new Map(),
    turnItems: new Map(),
    itemOrder: [],
    checkpoints: new Map(),
    runtimeRequests: new Map()
  };
}

export function mirrorFromProjection(threadId: string, proj: T3ThreadProjection, hasMoreHistory: boolean): ThreadMirror {
  const mirror = emptyMirror(threadId);
  mirror.hasMoreHistory = hasMoreHistory;
  for (const m of proj.messages ?? []) {
    if (m?.id) mirror.messages.set(m.id, m);
  }
  const sourceItems =
    Array.isArray(proj.visibleTurnItems) && proj.visibleTurnItems.length > 0
      ? [...proj.visibleTurnItems].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((v) => v?.item)
      : [...(proj.turnItems ?? [])];
  for (const it of sourceItems) {
    if (it && typeof it.id === "string") putTurnItem(mirror, it);
  }
  for (const c of proj.checkpoints ?? []) {
    if (c?.id) mirror.checkpoints.set(c.id, c);
  }
  for (const rr of proj.runtimeRequests ?? []) {
    const rrId = rr?.id ?? rr?.requestId;
    if (rrId) mirror.runtimeRequests.set(rrId, { ...rr, id: rrId });
  }
  return mirror;
}

export function putTurnItem(mirror: ThreadMirror, item: T3TurnItem): void {
  if (!mirror.turnItems.has(item.id)) mirror.itemOrder.push(item.id);
  mirror.turnItems.set(item.id, item);
}

/** Applies a streamed piece of text. Returns whether the mirror changed. */
export function applyTextDelta(mirror: ThreadMirror, item: Record<string, unknown>, keepUpdatedAt: boolean): boolean {
  const target = String(item.target ?? "");
  const id = typeof item.id === "string" ? item.id : "";
  const mirrorItemId = typeof item.mirrorItemId === "string" ? item.mirrorItemId : "";
  const offset = typeof item.offset === "number" ? item.offset : Number.MAX_SAFE_INTEGER;
  const chunk = typeof item.chunk === "string" ? item.chunk : "";
  const streaming = item.done !== true;
  if (!id) return false;

  if (target === "message") {
    const prevMsg = mirror.messages.get(id);
    const text = applyTextDeltaAtOffset(prevMsg?.text, offset, chunk);
    mirror.messages.set(id, {
      ...(prevMsg ?? { id, threadId: mirror.threadId, role: "assistant" }),
      text,
      streaming,
      ...(keepUpdatedAt
        ? { updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : prevMsg?.updatedAt }
        : {})
    });
    if (mirrorItemId) {
      const prevTi = mirror.turnItems.get(mirrorItemId);
      putTurnItem(
        mirror,
        prevTi
          ? { ...prevTi, text: applyTextDeltaAtOffset(prevTi.text, offset, chunk), streaming }
          : { id: mirrorItemId, type: "assistant_message", threadId: mirror.threadId, messageId: id, text, streaming }
      );
    }
    return true;
  }
  if (target === "turn-item") {
    const prevTi = mirror.turnItems.get(id);
    if (!prevTi) return false;
    mirror.turnItems.set(id, { ...prevTi, text: applyTextDeltaAtOffset(prevTi.text, offset, chunk), streaming });
    return true;
  }
  if (target === "plan") {
    const tiId = mirrorItemId || id;
    const prevTi = mirror.turnItems.get(tiId);
    if (!prevTi) return false;
    mirror.turnItems.set(tiId, {
      ...prevTi,
      markdown: applyTextDeltaAtOffset(prevTi.markdown, offset, chunk),
      streaming: true
    });
    return true;
  }
  return false;
}

/**
 * Applies one thread event. Returns when the change should show: with the next frame for what streams
 * quickly, at once for questions and checkpoints, or not at all when nothing changed.
 */
export function applyThreadEvent(mirror: ThreadMirror, type: string, payload: object): "next-frame" | "now" | null {
  if (type === "message.updated") {
    const msg = payload as T3ThreadMessage;
    if (!msg.id) return null;
    mirror.messages.set(msg.id, msg);
    return "next-frame";
  }
  if (type === "turn-item.updated") {
    const ti = payload as T3TurnItem;
    if (!ti.id) return null;
    putTurnItem(mirror, ti);
    return "next-frame";
  }
  if (type === "plan.updated") {
    const pl = payload as { id?: string; markdown?: string; status?: string };
    if (!pl.id) return null;
    for (const [k, existing] of mirror.turnItems.entries()) {
      if (existing.type === "proposed_plan" && (existing.planId === pl.id || existing.id === pl.id)) {
        mirror.turnItems.set(k, {
          ...existing,
          ...(typeof pl.markdown === "string" ? { markdown: pl.markdown } : {}),
          ...(typeof pl.status === "string" ? { status: pl.status } : {})
        });
        return "next-frame";
      }
    }
    return null;
  }
  if (type === "runtime-request.updated") {
    const rr = payload as RuntimeRequestState;
    const rrId = rr.id ?? rr.requestId;
    if (!rrId) return null;
    mirror.runtimeRequests.set(rrId, { ...rr, id: rrId });
    return "now";
  }
  if (type === "checkpoint.captured" || type === "checkpoint.updated") {
    const cp = payload as T3CheckpointItem;
    if (!cp.id) return null;
    mirror.checkpoints.set(cp.id, cp);
    return "now";
  }
  return null;
}
