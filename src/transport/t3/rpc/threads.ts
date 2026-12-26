/* Finding, opening, creating and organising threads. */

import { buildThreadFamilyTree } from "../../../engine/family.ts";
import { mapT3ThreadToFamilyNode, normalizeWorkspacePath, projectRepoName } from "../shell.ts";
import { makeCommandId } from "../wire.ts";
import type { T3ProjectShell, T3ThreadProjection, T3ThreadShell, T3TurnItem } from "../wire.ts";
import type { CreateThreadInput, ThreadFamilyNode, ThreadFamilySnapshot, ThreadSearchHit } from "../../types";
import type { ProjectRpc } from "./projects.ts";
import { asRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";
import type { ThreadStreams } from "./thread-streams.ts";
import { runtimeModeFor, thinkingOptions } from "./turns.ts";
import type { TurnRpc } from "./turns.ts";

type ThreadChange = {
  /** Names the action in the timeout notice. */
  verb: string;
  payload: Record<string, unknown>;
  done: string;
  /** Repeats the change on the local copy. */
  apply: () => void;
};

export class ThreadRpc {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;
  private readonly streams: ThreadStreams;
  private readonly projects: ProjectRpc;
  private readonly turns: TurnRpc;

  constructor(rpc: RpcSession, shell: ShellMirror, streams: ThreadStreams, projects: ProjectRpc, turns: TurnRpc) {
    this.rpc = rpc;
    this.shell = shell;
    this.streams = streams;
    this.projects = projects;
    this.turns = turns;
  }

  /* ---- Finding and opening ---- */

  async search(query: string, limit = 25): Promise<ThreadSearchHit[]> {
    const clean = query.trim();
    if (clean.length < 2) return [];
    return this.rpc.request<ThreadSearchHit[]>(
      "orchestration.searchThreads",
      { query: clean.slice(0, 200), limit: Math.max(1, Math.min(50, limit)) },
      { timeoutMs: 6000, fallback: [], read: (value) => this.readSearchHits(value) }
    );
  }

  private readSearchHits(value: unknown): ThreadSearchHit[] {
    const v = asRecord<{
      matches: Array<{
        threadId?: string;
        projectId?: string;
        source?: string;
        snippet?: string;
        messageCreatedAt?: string | null;
      }>;
      threads: T3ThreadShell[];
    }>(value);
    const found = new Map<string, T3ThreadShell>();
    for (const th of v.threads ?? []) {
      if (!th?.id) continue;
      found.set(th.id, th);
      this.shell.searched.remember(th);
    }
    const hits = new Map<string, ThreadSearchHit>();
    for (const m of v.matches ?? []) {
      if (!m?.threadId || hits.has(m.threadId)) continue;
      const th = found.get(m.threadId) ?? this.shell.threads.get(m.threadId);
      const projectId = m.projectId ?? th?.projectId ?? "";
      hits.set(m.threadId, {
        threadId: m.threadId,
        projectId,
        repo: projectRepoName(this.shell.projects.get(projectId)),
        title: th?.title?.trim() || m.threadId.slice(0, 14),
        snippet: String(m.snippet ?? "").trim(),
        source: m.source,
        createdAt: m.messageCreatedAt ?? th?.updatedAt ?? null
      });
    }
    return [...hits.values()];
  }

  async getFamily(threadId: string): Promise<ThreadFamilySnapshot | null> {
    if (!threadId) return null;
    return this.rpc.request<ThreadFamilySnapshot | null>("orchestration.getThreadFamily", { threadId }, {
      timeoutMs: 6000,
      fallback: null,
      read: (value) => {
        const { threads } = asRecord<{ threads: T3ThreadShell[] }>(value);
        const nodes: ThreadFamilyNode[] = [];
        for (const th of Array.isArray(threads) ? threads : []) {
          if (!th?.id) continue;
          this.shell.family.remember(th);
          nodes.push(mapT3ThreadToFamilyNode(th, this.shell.projects.get(th.projectId), this.shell.threads.has(th.id)));
        }
        return buildThreadFamilyTree(threadId, nodes);
      }
    });
  }

  /** Opens a thread from a search result or a family, also when the shell leaves it out. */
  open(threadId: string): boolean {
    if (!this.shell.openThread(threadId)) return false;
    this.streams.subscribe(threadId);
    return true;
  }

  release(threadId: string): void {
    if (threadId) this.shell.releaseThread(threadId);
  }

  async fetchTurnItem(threadId: string, itemId: string): Promise<boolean> {
    if (!threadId || !itemId) return false;
    return this.rpc.request<boolean>("orchestration.getTurnItem", { threadId, itemId }, {
      timeoutMs: 6000,
      fallback: false,
      read: (value) => {
        const { item } = asRecord<{ item: T3TurnItem | null }>(value);
        return item?.id ? this.streams.showTurnItem(threadId, item) : false;
      }
    });
  }

  async loadEarlierHistory(threadId: string): Promise<boolean> {
    if (!threadId) return false;
    return this.rpc.request<boolean>("orchestration.getThreadProjection", { threadId }, {
      timeoutMs: 8000,
      fallback: false,
      read: (value) => {
        if (!value || typeof value !== "object") return false;
        this.streams.showProjection(threadId, value as T3ThreadProjection, false);
        return true;
      }
    });
  }

  /* ---- Organising ---- */

  private change(change: ThreadChange): Promise<boolean> {
    return this.rpc.request<boolean>("orchestration.dispatchCommand", change.payload, {
      timeoutMs: 6000,
      timeoutMessage: `[!] thread ${change.verb} timed out`,
      fallback: false,
      read: () => {
        change.apply();
        this.rpc.toast(change.done);
        return true;
      }
    });
  }

  private patchLocal(threadId: string, patch: Partial<T3ThreadShell>): void {
    const cur = this.shell.findThread(threadId);
    if (cur) this.shell.putThread({ ...cur, ...patch });
  }

  async setSettled(threadId: string, settled: boolean): Promise<boolean> {
    if (settled) {
      return this.change({
        verb: "settle",
        payload: { type: "thread.settle", commandId: makeCommandId("cmd-th-settle"), threadId },
        done: "[ok] settled thread",
        apply: () => this.patchLocal(threadId, { status: "settled", activityRunStatus: null })
      });
    }
    return this.change({
      verb: "unsettle",
      payload: { type: "thread.unsettle", commandId: makeCommandId("cmd-th-unsettle"), threadId, reason: "user" },
      done: "[ok] unsettled thread",
      apply: () => this.patchLocal(threadId, { status: "idle", activityRunStatus: null, snoozedUntil: null })
    });
  }

  async setArchived(threadId: string, archived: boolean): Promise<boolean> {
    return this.change({
      verb: archived ? "archive" : "unarchive",
      payload: {
        type: archived ? "thread.archive" : "thread.unarchive",
        commandId: makeCommandId("cmd-th-arch"),
        threadId
      },
      done: archived ? "[ok] archived thread" : "[ok] restored thread",
      apply: () => {
        if (archived) {
          this.shell.threadGone(threadId, false);
          return;
        }
        const cur = this.shell.findThread(threadId);
        if (cur) this.shell.threadRestored(cur);
        this.patchLocal(threadId, { archivedAt: null });
      }
    });
  }

  async setPinned(threadId: string, pinned: boolean): Promise<boolean> {
    return this.change({
      verb: pinned ? "pin" : "unpin",
      payload: { type: pinned ? "thread.pin" : "thread.unpin", commandId: makeCommandId("cmd-th-pin"), threadId },
      done: pinned ? "[ok] pinned thread to top" : "[ok] unpinned thread",
      apply: () => this.patchLocal(threadId, { pinnedAt: pinned ? new Date().toISOString() : null })
    });
  }

  async rename(threadId: string, title: string): Promise<boolean> {
    const clean = title.trim();
    if (!clean) return false;
    return this.change({
      verb: "rename",
      payload: { type: "thread.metadata.update", commandId: makeCommandId("cmd-th-ren"), threadId, title: clean },
      done: `[ok] renamed thread -> "${clean}"`,
      apply: () => this.patchLocal(threadId, { title: clean })
    });
  }

  async delete(threadId: string): Promise<boolean> {
    return this.change({
      verb: "delete",
      payload: { type: "thread.delete", commandId: makeCommandId("cmd-th-del"), threadId },
      done: "[ok] deleted thread from T3 Code",
      apply: () => this.shell.threadGone(threadId, true)
    });
  }

  /* ---- Creating ---- */

  /** The project a new thread belongs to: by folder first, then by id or name, else the first one. */
  private findProject(input: CreateThreadInput): T3ProjectShell | undefined {
    const projects = this.shell.activeProjects();
    const root = input.workspaceRoot?.trim();
    const byRoot = root
      ? projects.find((p) => p.workspaceRoot && normalizeWorkspacePath(p.workspaceRoot) === normalizeWorkspacePath(root))
      : undefined;
    const repo = input.repo?.trim();
    return byRoot ?? (repo ? projects.find((p) => p.id === repo || projectRepoName(p) === repo) : projects[0]);
  }

  async create(input: CreateThreadInput): Promise<boolean> {
    let project = this.findProject(input);
    if (!project?.id && input.workspaceRoot?.trim()) {
      const createdId = await this.projects.create(input.repo?.trim() || "", input.workspaceRoot);
      if (!createdId) return false;
      project = this.shell.projects.get(createdId);
    }
    if (!project?.id) {
      this.rpc.toast(
        `[!] no matching t3code project found for "${input.repo || "workspace"}" — enter a Workspace Folder Path`
      );
      return false;
    }
    const instanceId = input.instanceId || input.providerId || "claudeAgent";
    const title = input.title.trim() || "New Thread";
    const repoName = projectRepoName(project);
    const threadId = input.threadId?.trim() || makeCommandId("th");
    const branch = input.branch?.trim();
    const settings = {
      threadId,
      projectId: project.id,
      title,
      modelSelection: { instanceId, model: input.model, ...thinkingOptions(input.thinkingLevel, instanceId, input.effortKey) },
      runtimeMode: runtimeModeFor(input.permissionMode),
      interactionMode: input.interactionMode ?? "default",
      creationSource: "web"
    };
    const [tag, payload] = input.useWorktree
      ? [
          "orchestration.launchThread",
          {
            ...settings,
            commandId: makeCommandId("cmd-launch"),
            workspaceStrategy: { type: "worktree", baseRef: input.baseRef?.trim() || "HEAD", ...(branch ? { branch } : {}) }
          }
        ]
      : [
          "orchestration.dispatchCommand",
          {
            ...settings,
            type: "thread.create",
            commandId: makeCommandId("cmd-create"),
            branch: branch || null,
            worktreePath: null,
            createdBy: "user"
          }
        ];
    return this.rpc.request<boolean>(tag, payload, {
      // Making a worktree checks out the whole repo first
      timeoutMs: input.useWorktree ? 25000 : 8000,
      timeoutMessage: `[!] thread.create timed out on ${repoName}`,
      fallback: false,
      read: () => {
        this.rpc.toast(`[ok] spawned "${title}" on ${repoName}`);
        const firstMessage = input.initialMessage?.trim();
        return firstMessage ? this.turns.send(threadId, firstMessage).catch(() => false) : true;
      }
    });
  }
}
