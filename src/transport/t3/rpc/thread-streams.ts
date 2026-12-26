/* The open thread, the threads on the wall, and the live output of running commands. */

import { mapT3ThreadProjectionToTimeline, normalizeToolStatus } from "../timeline.ts";
import type { T3ThreadProjection, T3TurnItem } from "../wire.ts";
import { eachRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";
import { applyTextDelta, applyThreadEvent, emptyMirror, mirrorFromProjection, putTurnItem } from "./thread-mirror.ts";
import type { RuntimeRequestState, ThreadMirror } from "./thread-mirror.ts";

const MAX_WATCHED = 4;
const MAX_COMMAND_OUTPUT = 48000;

/** An answer to a question that is shown before the server confirms it. */
export interface PendingAnswer {
  threadId: string;
  requestId: string;
  status: "resolved" | "cancelled";
  answers?: Record<string, string | string[]>;
  /** What the thread said before, to go back to when the server refuses. */
  before?: RuntimeRequestState;
}

type WatchedStream = { reqId: string; mirror: ThreadMirror | null };

/** Runs a job with the next animation frame, once, however often it is asked for. */
class FrameJob {
  private readonly job: () => void;
  private frame: number | null = null;

  constructor(job: () => void) {
    this.job = job;
  }

  /** Without animation frames (tests, background use) the job runs at once. */
  schedule(): void {
    if (typeof requestAnimationFrame !== "function") {
      this.job();
      return;
    }
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.job();
    });
  }

  cancel(): void {
    if (this.frame !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}

export class ThreadStreams {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;

  private desiredThreadId: string | null = null;
  private activeStreamId: string | null = null;
  private activeThreadId: string | null = null;
  private mirror: ThreadMirror | null = null;
  private readonly activeEmit = new FrameJob(() => this.emitMirror(this.mirror));

  private desiredWatchedIds: string[] = [];
  private watched = new Map<string, WatchedStream>();
  private dirtyWatchedIds = new Set<string>();
  private readonly watchedEmit = new FrameJob(() => {
    const dirty = [...this.dirtyWatchedIds];
    this.dirtyWatchedIds.clear();
    for (const tid of dirty) this.emitMirror(this.watched.get(tid)?.mirror ?? null);
  });

  private outputStreams = new Map<string, string>(); // command item id -> request id
  private outputBuffers = new Map<string, string>(); // command item id -> live stdout
  private pendingAnswers = new Set<PendingAnswer>();
  private checkpointScopes = new Map<string, string>();

  constructor(rpc: RpcSession, shell: ShellMirror) {
    this.rpc = rpc;
    this.shell = shell;
  }

  /** The connection is gone: the streams with it, but not which threads the operator is looking at. */
  reset(): void {
    this.activeStreamId = null;
    this.activeThreadId = null;
    this.mirror = null;
    this.watched.clear();
    this.dirtyWatchedIds.clear();
    this.outputStreams.clear();
    this.outputBuffers.clear();
    this.activeEmit.cancel();
    this.watchedEmit.cancel();
  }

  /** Reopens what the operator is looking at after a reconnect. */
  resume(): void {
    if (this.desiredThreadId) this.open(this.desiredThreadId);
    if (this.desiredWatchedIds.length > 0) this.syncWatched();
  }

  /** Ends every stream for good. */
  stop(): void {
    this.desiredThreadId = null;
    this.desiredWatchedIds = [];
    this.mirror = null;
    for (const entry of this.watched.values()) this.rpc.interrupt(entry.reqId);
    if (this.activeStreamId) this.rpc.interrupt(this.activeStreamId);
    this.checkpointScopes.clear();
  }

  checkpointScope(checkpointId: string): string {
    return this.checkpointScopes.get(checkpointId) ?? "thread";
  }

  /* ---- The open thread ---- */

  subscribe(threadId: string): void {
    if (!threadId) {
      this.unsubscribe();
      return;
    }
    this.desiredThreadId = threadId;
    if (this.activeThreadId === threadId && this.activeStreamId) {
      if (this.mirrorOf(threadId)) this.emitActive();
      return;
    }
    this.open(threadId);
  }

  unsubscribe(expectedThreadId?: string): void {
    // Never clobber a newer active thread stream when a stale React useEffect cleanup runs
    if (expectedThreadId && (this.activeThreadId ?? this.desiredThreadId) !== expectedThreadId) return;
    this.desiredThreadId = null;
    this.mirror = null;
    this.closeOutputs();
    this.activeEmit.cancel();
    if (this.activeStreamId) this.rpc.interrupt(this.activeStreamId);
    this.activeStreamId = null;
    this.activeThreadId = null;
    // Restore watched stream if the unsubscribed thread is still pinned in Mission Control Wall
    this.syncWatched();
  }

  /** Opens a thread that waits for an answer, unless the operator already has one open. */
  openIfIdle(threadId: string): void {
    if (!this.activeThreadId) this.open(threadId);
  }

  private open(threadId: string): void {
    if (!this.rpc.isOpen()) return;
    if (this.mirror && this.mirror.threadId !== threadId) this.mirror = null;
    this.closeOutputs();
    this.activeEmit.cancel();
    if (this.activeStreamId) {
      this.rpc.interrupt(this.activeStreamId);
      this.activeStreamId = null;
      this.activeThreadId = null;
    }
    const reqId = this.subscribeTo(threadId, (item) => this.handleActiveItem(threadId, item));
    if (reqId) {
      this.activeStreamId = reqId;
      this.activeThreadId = threadId;
    }
    // Interrupt any duplicate watched stream for the newly active thread and restore previously active watched streams
    this.syncWatched();
  }

  private subscribeTo(threadId: string, onItem: (item: Record<string, unknown>) => void, ended?: () => void): string | null {
    return this.rpc.send(
      "orchestration.subscribeThread",
      { threadId, acceptTextDeltas: true },
      { item: eachRecord(onItem), ended }
    );
  }

  private mirrorOf(threadId: string): ThreadMirror | null {
    return this.mirror?.threadId === threadId ? this.mirror : null;
  }

  private emitActive(): void {
    this.activeEmit.cancel();
    this.emitMirror(this.mirror);
  }

  private emitMirror(mirror: ThreadMirror | null): void {
    if (!mirror) return;
    const turnItems = mirror.itemOrder.map((id) => mirror.turnItems.get(id)).filter((it): it is T3TurnItem => Boolean(it));
    const th = this.shell.threads.get(mirror.threadId);
    const { turns, checkpoints, questions } = mapT3ThreadProjectionToTimeline(
      mirror.threadId,
      {
        messages: [...mirror.messages.values()],
        turnItems,
        checkpoints: [...mirror.checkpoints.values()],
        runtimeRequests: [...mirror.runtimeRequests.values()]
      },
      {
        agentName: (th?.title?.trim() || mirror.threadId.slice(0, 12)).slice(0, 18),
        worktree: th?.branch?.trim() || "main"
      }
    );
    for (const c of checkpoints) {
      if (c.scopeId) this.checkpointScopes.set(c.id, c.scopeId);
    }
    this.rpc.emit({
      type: "thread_hydrated",
      agentId: mirror.threadId,
      turns,
      checkpoints,
      questions,
      hasMoreHistory: Boolean(mirror.hasMoreHistory)
    });
    for (const q of questions) {
      if (q.status === "pending") this.rpc.emit({ type: "question_updated", request: q });
    }
  }

  private handleActiveItem(threadId: string, item: Record<string, unknown>): void {
    const kind = String(item.kind ?? "");
    if (kind === "snapshot" && item.projection && typeof item.projection === "object") {
      this.showProjection(threadId, item.projection as T3ThreadProjection, item.hasMoreHistory === true);
    } else if (kind === "text-delta") {
      const mirror = this.mirrorOf(threadId);
      if (mirror && applyTextDelta(mirror, item, true)) this.activeEmit.schedule();
    } else if (kind === "event" && item.event && typeof item.event === "object") {
      this.handleActiveEvent(threadId, item.event as { type?: string; payload?: unknown });
    }
  }

  private handleActiveEvent(threadId: string, ev: { type?: string; payload?: unknown }): void {
    const type = String(ev.type ?? "");
    const mirror = this.mirrorOf(threadId) ?? emptyMirror(threadId);
    this.mirror = mirror;
    if (!ev.payload || typeof ev.payload !== "object" || type === "checkpoint.updated") return;
    let payload: object = ev.payload;
    const command = type === "turn-item.updated" ? (payload as T3TurnItem) : null;
    if (command?.type === "command_execution" && (!command.output || !String(command.output).trim())) {
      const buffered = this.outputBuffers.get(command.id);
      if (buffered) payload = { ...command, output: buffered };
    }
    const when = applyThreadEvent(mirror, type, payload);
    if (when && command) this.followOutput(threadId, command);
    if (when === "now") this.emitActive();
    else if (when) this.activeEmit.schedule();
  }

  /** Replaces the open thread's contents with a full copy from the server. */
  showProjection(threadId: string, projection: T3ThreadProjection, hasMoreHistory: boolean): void {
    const mirror = mirrorFromProjection(threadId, projection, hasMoreHistory);
    // Preserve in-flight optimistic question answers/dismissals across fresh thread snapshots
    for (const answer of this.pendingAnswers) {
      if (answer.threadId !== threadId) continue;
      const fresh = mirror.runtimeRequests.get(answer.requestId);
      if (!fresh || !fresh.status || fresh.status === "pending") {
        answer.before = fresh ? { ...fresh } : undefined;
        this.writeAnswer(mirror, answer);
      }
    }
    this.mirror = mirror;
    for (const it of mirror.turnItems.values()) this.followOutput(threadId, it);
    this.emitActive();
  }

  /** Shows the full version of a turn item. False when its thread is no longer open. */
  showTurnItem(threadId: string, item: T3TurnItem): boolean {
    const mirror = this.mirrorOf(threadId);
    if (!mirror) return false;
    putTurnItem(mirror, item);
    this.emitActive();
    return true;
  }

  /* ---- Answers to questions ---- */

  private writeAnswer(mirror: ThreadMirror, answer: PendingAnswer): void {
    mirror.runtimeRequests.set(answer.requestId, {
      ...(answer.before ?? {}),
      id: answer.requestId,
      kind: "user_input",
      status: answer.status,
      ...(answer.answers ? { answers: answer.answers } : {})
    });
  }

  /** Shows an answer right away, until the server confirms or refuses it. */
  showAnswer(answer: PendingAnswer): void {
    const mirror = this.mirrorOf(answer.threadId);
    const before = mirror?.runtimeRequests.get(answer.requestId);
    answer.before = before ? { ...before } : undefined;
    this.pendingAnswers.add(answer);
    if (mirror) this.writeAnswer(mirror, answer);
  }

  settleAnswer(answer: PendingAnswer): void {
    this.pendingAnswers.delete(answer);
  }

  /** The server refused the answer, so the question is open again. */
  takeBackAnswer(answer: PendingAnswer): void {
    const mirror = this.mirrorOf(answer.threadId);
    if (mirror) {
      if (answer.before) mirror.runtimeRequests.set(answer.requestId, answer.before);
      else mirror.runtimeRequests.delete(answer.requestId);
      this.emitActive();
      return;
    }
    const question = this.shell.pendingQuestion(answer.threadId);
    if (question?.id === answer.requestId) this.rpc.emit({ type: "question_updated", request: question });
  }

  /* ---- Threads on the wall ---- */

  /**
   * Mission Control Wall multi-stream subscription: concurrently subscribes to up to 4
   * threads via `orchestration.subscribeThread` so tiled transcripts stream live in parallel.
   */
  watch(threadIds: string[]): void {
    const clean = threadIds.map((id) => id.trim()).filter((id) => Boolean(id) && id !== "ORCH-01" && id !== "FRONT-01");
    this.desiredWatchedIds = [...new Set(clean)].slice(0, MAX_WATCHED);
    this.syncWatched();
  }

  private syncWatched(): void {
    const desired = new Set(this.desiredWatchedIds.filter((id) => id !== this.activeThreadId));
    for (const [tid, entry] of [...this.watched.entries()]) {
      if (desired.has(tid)) continue;
      this.watched.delete(tid);
      this.rpc.interrupt(entry.reqId);
    }
    if (!this.rpc.isOpen()) return;
    for (const tid of desired) {
      if (this.watched.has(tid)) continue;
      const entry: WatchedStream = { reqId: "", mirror: null };
      const reqId = this.subscribeTo(
        tid,
        (item) => this.handleWatchedItem(tid, item),
        () => {
          if (this.watched.get(tid) === entry) this.watched.delete(tid);
        }
      );
      if (reqId) {
        entry.reqId = reqId;
        this.watched.set(tid, entry);
      }
    }
  }

  private handleWatchedItem(threadId: string, item: Record<string, unknown>): void {
    const entry = this.watched.get(threadId);
    if (!entry) return;
    const kind = String(item.kind ?? "");
    if (kind === "snapshot" && item.projection && typeof item.projection === "object") {
      entry.mirror = mirrorFromProjection(threadId, item.projection as T3ThreadProjection, item.hasMoreHistory === true);
      this.emitMirror(entry.mirror);
      return;
    }
    entry.mirror ??= emptyMirror(threadId);
    if (kind === "text-delta") {
      if (applyTextDelta(entry.mirror, item, false)) this.emitWatchedSoon(threadId);
    } else if (kind === "event" && item.event && typeof item.event === "object") {
      const ev = item.event as { type?: string; payload?: unknown };
      if (!ev.payload || typeof ev.payload !== "object") return;
      const when = applyThreadEvent(entry.mirror, String(ev.type ?? ""), ev.payload);
      if (when === "now") this.emitMirror(entry.mirror);
      else if (when) this.emitWatchedSoon(threadId);
    }
  }

  private emitWatchedSoon(threadId: string): void {
    this.dirtyWatchedIds.add(threadId);
    this.watchedEmit.schedule();
  }

  /* ---- Live output of running commands ---- */

  private closeOutputs(): void {
    for (const reqId of this.outputStreams.values()) this.rpc.interrupt(reqId);
    this.outputStreams.clear();
    this.outputBuffers.clear();
  }

  private followOutput(threadId: string, item: T3TurnItem): void {
    if (item.type !== "command_execution" || !item.id) return;
    const itemId = item.id;
    const status = normalizeToolStatus(item.status);
    const isRunning = status === "running" || status === "pending" || status === "waiting";
    const existing = this.outputStreams.get(itemId);
    if (!isRunning) {
      if (existing) {
        this.outputStreams.delete(itemId);
        this.rpc.interrupt(existing);
      }
      return;
    }
    if (existing || !this.rpc.isOpen()) return;
    const reqId = this.rpc.send(
      "orchestration.subscribeCommandOutput",
      { threadId, itemId },
      {
        item: eachRecord((chunk) => this.handleOutput(threadId, itemId, chunk)),
        ended: () => {
          if (this.outputStreams.get(itemId) === reqId) this.outputStreams.delete(itemId);
        }
      }
    );
    if (reqId) this.outputStreams.set(itemId, reqId);
  }

  private handleOutput(threadId: string, itemId: string, chunk: Record<string, unknown>): void {
    const text = typeof chunk.text === "string" ? chunk.text : "";
    const all = chunk.kind === "replace" ? text : `${this.outputBuffers.get(itemId) ?? ""}${text}`;
    const output = all.slice(-MAX_COMMAND_OUTPUT);
    this.outputBuffers.set(itemId, output);
    const mirror = this.mirrorOf(threadId);
    const existing = mirror?.turnItems.get(itemId);
    if (mirror && existing) {
      mirror.turnItems.set(itemId, { ...existing, output, outputOmitted: false });
      this.activeEmit.schedule();
    }
    if (chunk.running === false) {
      const reqId = this.outputStreams.get(itemId);
      this.outputStreams.delete(itemId);
      if (reqId) this.rpc.mute(reqId);
    }
  }
}
