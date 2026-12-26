/* The local copy of the server's projects and threads, kept current by `orchestration.subscribeShell`. */

import { mapT3ThreadToFloorAgent, projectRepoName } from "../shell.ts";
import type { T3ProjectShell, T3ShellSnapshotPayload, T3ThreadShell } from "../wire.ts";
import type { ApprovalGate, FloorAgent, PendingQuestionRequest } from "../../types";
import { eachRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";

function threadPriority(t: T3ThreadShell): number {
  if (t.pendingRuntimeRequest) return 0;
  const st = String(t.activityRunStatus ?? t.status ?? "").toLowerCase();
  if (st === "running" || st === "starting" || st === "preparing") return 1;
  if (st === "waiting") return 2;
  return 3;
}

function threadRecencyMs(t: T3ThreadShell): number {
  const raw = t.updatedAt ?? t.createdAt;
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/** Threads outside the live shell, newest last, dropping the oldest beyond a limit. */
class RecentThreads {
  private readonly limit: number;
  private readonly shells = new Map<string, T3ThreadShell>();

  constructor(limit: number) {
    this.limit = limit;
  }

  get(threadId: string): T3ThreadShell | undefined {
    return this.shells.get(threadId);
  }

  remember(thread: T3ThreadShell): void {
    this.shells.delete(thread.id);
    this.shells.set(thread.id, thread);
    if (this.shells.size > this.limit) {
      const oldest = this.shells.keys().next().value;
      if (oldest !== undefined) this.shells.delete(oldest);
    }
  }

  forget(threadId: string): void {
    this.shells.delete(threadId);
  }

  forgetProject(projectId: string): void {
    for (const [tid, th] of [...this.shells.entries()]) {
      if (th.projectId === projectId) this.shells.delete(tid);
    }
  }

  clear(): void {
    this.shells.clear();
  }
}

export class ShellMirror {
  readonly projects = new Map<string, T3ProjectShell>();
  readonly threads = new Map<string, T3ThreadShell>();
  /** Threads seen in search results and thread families, which the shell stream leaves out. */
  readonly searched = new RecentThreads(100);
  readonly family = new RecentThreads(200);
  /** Asked to show this thread: it waits for an answer and no other thread is open. */
  onQuestionWaiting: (threadId: string) => void = () => {};
  /** Projects may have changed, so labels made from them have to be redone. */
  onSnapshotEmitted: () => void = () => {};

  private readonly rpc: RpcSession;
  private slots = new Map<string, number>(); // threadId -> stable per-repo slot index
  private gateThreads = new Map<string, string>();
  /** Threads the operator opened although the shell would hide them. */
  private pinnedOpen = new Set<string>();
  /** Opened threads that are only in `threads` because of that. */
  private ephemeral = new Set<string>();

  constructor(rpc: RpcSession) {
    this.rpc = rpc;
  }

  subscribe(): string | null {
    // The same filters as T3 Code's own client
    return this.rpc.send(
      "orchestration.subscribeShell",
      { omitIdleSubagents: true, omitOlderSettled: true },
      { item: eachRecord((item) => this.handleItem(item)) }
    );
  }

  /** Drops what was opened outside the live shell. */
  forgetOpened(): void {
    this.searched.clear();
    this.family.clear();
    this.pinnedOpen.clear();
    this.ephemeral.clear();
  }

  clear(): void {
    this.projects.clear();
    this.threads.clear();
    this.slots.clear();
    this.gateThreads.clear();
    this.forgetOpened();
  }

  /** A thread from the shell, a search result or a thread family. */
  findThread(threadId: string): T3ThreadShell | undefined {
    return this.threads.get(threadId) ?? this.searched.get(threadId) ?? this.family.get(threadId);
  }

  threadOfGate(gateId: string): string {
    return this.gateThreads.get(gateId) ?? "unknown";
  }

  rememberGate(gateId: string, threadId: string): void {
    this.gateThreads.set(gateId, threadId);
  }

  activeProjects(): T3ProjectShell[] {
    return [...this.projects.values()].filter((p) => !p.archivedAt);
  }

  resolveProject(projectIdOrTitle: string): T3ProjectShell | undefined {
    const key = projectIdOrTitle.trim();
    if (!key) return undefined;
    const byId = this.projects.get(key);
    if (byId) return byId;
    const matches = [...this.projects.values()].filter((p) => projectRepoName(p) === key);
    if (matches.length === 1) return matches[0];
    // When multiple projects share a display title, prefer the sole active (non-archived) match;
    // if ambiguous among multiple active projects, fail closed rather than mutating the wrong one.
    const activeMatches = matches.filter((p) => !p.archivedAt);
    return activeMatches.length === 1 ? activeMatches[0] : undefined;
  }

  resolveAgentCwd(agentId: string): { cwd?: string; rootCwd?: string; worktreePath?: string; projectId?: string } {
    const th = this.threads.get(agentId);
    if (!th) return {};
    const proj = this.projects.get(th.projectId);
    const worktreePath = th.worktreePath?.trim() || undefined;
    const rootCwd = proj?.workspaceRoot?.trim() || undefined;
    return {
      cwd: worktreePath || rootCwd,
      rootCwd,
      worktreePath,
      projectId: th.projectId
    };
  }

  /** The question a thread still waits on according to the shell. */
  pendingQuestion(threadId: string): PendingQuestionRequest | undefined {
    const th = this.threads.get(threadId);
    if (!th) return undefined;
    return mapT3ThreadToFloorAgent(th, this.projects.get(th.projectId), this.slots.get(th.id) ?? 0).question;
  }

  emitSnapshot(): void {
    const archivedProjectIds = new Set<string>();
    for (const p of this.projects.values()) {
      if (p.archivedAt) archivedProjectIds.add(p.id);
    }
    const threadCountByProject = new Map<string, number>();
    for (const t of this.threads.values()) {
      if (!t.archivedAt) {
        threadCountByProject.set(t.projectId, (threadCountByProject.get(t.projectId) ?? 0) + 1);
      }
    }
    const activeThreads = [...this.threads.values()]
      .filter((t) => this.pinnedOpen.has(t.id) || (!t.archivedAt && !archivedProjectIds.has(t.projectId)))
      .sort((a, b) => {
        const pinA = a.pinnedAt ? 0 : 1;
        const pinB = b.pinnedAt ? 0 : 1;
        if (pinA !== pinB) return pinA - pinB;
        const pa = threadPriority(a);
        const pb = threadPriority(b);
        if (pa !== pb) return pa - pb;
        return threadRecencyMs(b) - threadRecencyMs(a);
      });
    const perRepoSlot = new Map<string, number>();
    const agents: FloorAgent[] = [];
    const gates: ApprovalGate[] = [];
    const questions: PendingQuestionRequest[] = [];
    this.gateThreads.clear();
    this.slots.clear();

    let firstUserInputThreadId: string | null = null;
    for (const thread of activeThreads) {
      const proj = this.projects.get(thread.projectId);
      const repoKey = projectRepoName(proj);
      const slot = perRepoSlot.get(repoKey) ?? 0;
      perRepoSlot.set(repoKey, slot + 1);
      this.slots.set(thread.id, slot);
      const mapped = mapT3ThreadToFloorAgent(thread, proj, slot);
      agents.push(mapped.agent);
      if (mapped.gate) {
        gates.push(mapped.gate);
        this.gateThreads.set(mapped.gate.id, thread.id);
      }
      if (mapped.question) {
        questions.push(mapped.question);
        if (!firstUserInputThreadId) firstUserInputThreadId = thread.id;
      }
    }

    this.rpc.emit({
      type: "shell_snapshot",
      agents,
      gates,
      questions,
      projects: [...this.projects.values()]
        .sort((a, b) => (a.pinnedAt ? 0 : 1) - (b.pinnedAt ? 0 : 1))
        .map((p) => ({
          id: p.id,
          title: projectRepoName(p),
          workspaceRoot: p.workspaceRoot ?? "",
          pinnedAt: p.pinnedAt ?? null,
          archivedAt: p.archivedAt ?? null,
          threadCount: threadCountByProject.get(p.id) ?? 0
        }))
    });
    if (firstUserInputThreadId) this.onQuestionWaiting(firstUserInputThreadId);
    this.onSnapshotEmitted();
  }

  private handleItem(item: Record<string, unknown>): void {
    const kind = String(item.kind ?? "");
    if (kind === "snapshot" && item.snapshot && typeof item.snapshot === "object") {
      const snap = item.snapshot as T3ShellSnapshotPayload;
      if (Array.isArray(item.resolvedRepositoryIdentityRoots)) {
        this.mergeEnrichment(snap);
      } else {
        this.replaceAll(snap);
      }
    } else if (kind === "project.updated" && item.project && typeof item.project === "object") {
      const proj = item.project as T3ProjectShell;
      if (proj.id) {
        this.projects.set(proj.id, proj);
        this.emitSnapshot();
      }
    } else if (kind === "project.removed" && typeof item.projectId === "string") {
      this.projects.delete(item.projectId);
      for (const [tid, th] of [...this.threads.entries()]) {
        if (th.projectId === item.projectId) this.dropThread(tid);
      }
      this.emitSnapshot();
    } else if (kind === "thread.patched" && typeof item.threadId === "string" && item.patch && typeof item.patch === "object") {
      this.patchThread(item.threadId, item.patch as Partial<T3ThreadShell>, item.location === "archive");
    } else if (kind === "thread.updated" && item.thread && typeof item.thread === "object") {
      this.updateThread(item.thread as T3ThreadShell, item.location === "archive");
    } else if (kind === "thread.removed" && typeof item.threadId === "string") {
      this.removeThread(item.threadId);
    }
  }

  /**
   * T3 Code emits partial repository-identity enrichment snapshots with `threads: []`
   * right after the full snapshot and after project mutations, so these are merged.
   */
  private mergeEnrichment(snap: T3ShellSnapshotPayload): void {
    let changed = false;
    for (const proj of snap.projects ?? []) {
      if (!proj?.id) continue;
      const prev = this.projects.get(proj.id);
      if (
        !prev ||
        prev.title !== proj.title ||
        prev.workspaceRoot !== proj.workspaceRoot ||
        (prev.pinnedAt ?? null) !== (proj.pinnedAt ?? null) ||
        (prev.archivedAt ?? null) !== (proj.archivedAt ?? null)
      ) {
        changed = true;
      }
      this.projects.set(proj.id, { ...(prev ?? {}), ...proj });
    }
    for (const th of snap.threads ?? []) {
      if (th?.id) {
        this.threads.set(th.id, th);
        changed = true;
      }
    }
    if (changed) this.emitSnapshot();
  }

  private replaceAll(snap: T3ShellSnapshotPayload): void {
    this.projects.clear();
    this.threads.clear();
    this.forgetOpened();
    for (const proj of snap.projects ?? []) {
      if (proj?.id) this.projects.set(proj.id, proj);
    }
    for (const th of snap.threads ?? []) {
      if (th?.id) this.threads.set(th.id, th);
    }
    this.emitSnapshot();
  }

  private patchThread(threadId: string, patch: Partial<T3ThreadShell>, movedToArchive: boolean): void {
    const existing = this.threads.get(threadId);
    if (!existing) return;
    const merged: T3ThreadShell = { ...existing, ...patch, id: threadId };
    if ((movedToArchive || merged.archivedAt) && !this.pinnedOpen.has(threadId)) {
      this.removeThread(threadId);
      return;
    }
    this.threads.set(threadId, merged);
    const proj = this.projects.get(merged.projectId);
    if (proj?.archivedAt && !this.pinnedOpen.has(threadId)) return;
    this.emitThread(merged, proj, this.slots.get(threadId) ?? 0);
  }

  private updateThread(th: T3ThreadShell, inArchive: boolean): void {
    if (!th.id) return;
    if ((inArchive || th.archivedAt) && !this.pinnedOpen.has(th.id)) {
      this.removeThread(th.id);
      return;
    }
    if (!inArchive && !th.archivedAt) {
      // Thread is now live in the server's active shell stream; no longer ephemeral
      this.ephemeral.delete(th.id);
    }
    this.threads.set(th.id, th);
    const proj = this.projects.get(th.projectId);
    if (proj?.archivedAt && !this.pinnedOpen.has(th.id)) return;
    this.emitThread(th, proj, this.slotFor(th.id, projectRepoName(proj), false));
    if (th.pendingRuntimeRequest?.kind === "user_input") this.onQuestionWaiting(th.id);
  }

  private emitThread(th: T3ThreadShell, proj: T3ProjectShell | undefined, slot: number): void {
    const { agent, gate, question } = mapT3ThreadToFloorAgent(th, proj, slot);
    if (gate) this.gateThreads.set(gate.id, th.id);
    this.rpc.emit({
      type: "agent_upserted",
      agent,
      gate,
      clearGateForAgent: !gate,
      question,
      clearQuestionForAgent: !question
    });
  }

  /** The thread's seat in its repo, or the first free one. */
  private slotFor(threadId: string, repoKey: string, countArchived: boolean): number {
    const known = this.slots.get(threadId);
    if (known !== undefined) return known;
    const usedSlots = new Set<number>();
    for (const other of this.threads.values()) {
      if (other.id === threadId || (other.archivedAt && !countArchived)) continue;
      if (projectRepoName(this.projects.get(other.projectId)) === repoKey) {
        const s = this.slots.get(other.id);
        if (s !== undefined) usedSlots.add(s);
      }
    }
    let slot = 0;
    while (usedSlots.has(slot)) slot += 1;
    this.slots.set(threadId, slot);
    return slot;
  }

  private dropThread(threadId: string): void {
    this.threads.delete(threadId);
    this.slots.delete(threadId);
  }

  private removeThread(threadId: string): void {
    this.dropThread(threadId);
    this.rpc.emit({ type: "agent_removed", agentId: threadId });
  }

  /** Puts a thread on the floor even when the shell leaves it out. False when it was never seen. */
  openThread(threadId: string): boolean {
    const existing = this.findThread(threadId);
    if (!existing) return false;
    const proj = this.projects.get(existing.projectId);
    const wasMissingFromShell = !this.threads.has(threadId);
    if (existing.archivedAt || proj?.archivedAt || wasMissingFromShell) {
      this.pinnedOpen.add(threadId);
    }
    if (wasMissingFromShell) {
      this.ephemeral.add(threadId);
      this.threads.set(threadId, existing);
    }
    const slot = this.slotFor(threadId, projectRepoName(proj), true);
    // Always upsert into UI agents (covers floors archived in-session or omitted idle subagents)
    const { agent, gate, question } = mapT3ThreadToFloorAgent(existing, proj, slot);
    this.rpc.emit({ type: "agent_upserted", agent, gate, question });
    return true;
  }

  releaseThread(threadId: string): void {
    const wasPinned = this.pinnedOpen.delete(threadId);
    const wasEphemeral = this.ephemeral.delete(threadId);
    if (wasEphemeral) this.dropThread(threadId);
    if (wasPinned || wasEphemeral) this.emitSnapshot();
  }

  /** The operator archived or deleted the thread. */
  threadGone(threadId: string, deleted: boolean): void {
    this.pinnedOpen.delete(threadId);
    this.ephemeral.delete(threadId);
    if (deleted) {
      this.family.forget(threadId);
      this.searched.forget(threadId);
    }
    this.removeThread(threadId);
  }

  /** The operator restored the thread, so it stays without having to be held open. */
  threadRestored(thread: T3ThreadShell): void {
    this.ephemeral.delete(thread.id);
    if (!this.projects.get(thread.projectId)?.archivedAt) this.pinnedOpen.delete(thread.id);
  }

  putThread(thread: T3ThreadShell): void {
    this.threads.set(thread.id, thread);
    this.emitSnapshot();
  }

  putProject(project: T3ProjectShell): void {
    this.projects.set(project.id, project);
    this.emitSnapshot();
  }

  deleteProject(projectId: string): void {
    this.projects.delete(projectId);
    for (const [tid, th] of [...this.threads.entries()]) {
      if (th.projectId === projectId) {
        this.dropThread(tid);
        this.pinnedOpen.delete(tid);
        this.ephemeral.delete(tid);
      }
    }
    this.family.forgetProject(projectId);
    this.searched.forgetProject(projectId);
    this.emitSnapshot();
  }
}
