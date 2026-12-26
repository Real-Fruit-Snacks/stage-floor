/* `review.*`, `git.*` and `vcs.*`: diffs, branches, commits and worktrees of a thread's folder. */

import { mapT3DiffPreviewToSnapshot, parseUnifiedDiffFiles } from "../diffs.ts";
import { makeCommandId } from "../wire.ts";
import type { T3DiffPreviewResponse } from "../wire.ts";
import type { TurnDiffPreview, VcsBranchRef, VcsStatusSummary } from "../../types";
import { asRecord, eachRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";

function readVcsStatus(value: unknown): VcsStatusSummary {
  const v = asRecord<Record<string, unknown>>(value);
  const pr = v.pr && typeof v.pr === "object" ? (v.pr as Record<string, unknown>) : null;
  return {
    branch: typeof v.branch === "string" ? v.branch : typeof v.refName === "string" ? v.refName : null,
    ahead: typeof v.ahead === "number" ? v.ahead : 0,
    behind: typeof v.behind === "number" ? v.behind : 0,
    hasWorkingTreeChanges: Boolean(v.hasWorkingTreeChanges ?? v.dirty),
    pr: pr
      ? {
          number: typeof pr.number === "number" ? pr.number : undefined,
          title: typeof pr.title === "string" ? pr.title : undefined,
          state: typeof pr.state === "string" ? pr.state : undefined,
          url: typeof pr.url === "string" ? pr.url : undefined
        }
      : null
  };
}

function readBranches(value: unknown): VcsBranchRef[] {
  const v = asRecord<{
    refs: Array<{ name?: string; current?: boolean; isCurrent?: boolean; isDefault?: boolean; remote?: string }>;
  }>(value);
  const refs = new Map<string, VcsBranchRef>();
  for (const r of v.refs ?? []) {
    const name = typeof r?.name === "string" ? r.name.trim() : "";
    if (!name || refs.has(name)) continue;
    refs.set(name, {
      name,
      current: Boolean(r.current ?? r.isCurrent),
      isDefault: Boolean(r.isDefault),
      remote: typeof r.remote === "string" ? r.remote : undefined
    });
  }
  return [...refs.values()];
}

function readTurnDiff(value: unknown): string {
  const v = asRecord<{ diff: string; repositories: Array<{ diff?: string }> }>(value);
  if (typeof v.diff === "string" && v.diff.trim()) return v.diff;
  return (v.repositories ?? [])
    .map((r) => r.diff ?? "")
    .filter(Boolean)
    .join("\n");
}

export class GitRpc {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;

  constructor(rpc: RpcSession, shell: ShellMirror) {
    this.rpc = rpc;
    this.shell = shell;
  }

  requestDiffPreview(agentId: string): void {
    const { cwd } = this.shell.resolveAgentCwd(agentId);
    if (!cwd) {
      this.emitEmptyDiff(agentId);
      return;
    }
    this.rpc.send(
      "review.getDiffPreview",
      { cwd },
      {
        succeeded: (value) => {
          if (!value || typeof value !== "object") return;
          this.rpc.emit({ type: "diff_loaded", diff: mapT3DiffPreviewToSnapshot(agentId, value as T3DiffPreviewResponse) });
        },
        refused: () => this.emitEmptyDiff(agentId)
      }
    );
  }

  private emitEmptyDiff(agentId: string): void {
    this.rpc.emit({ type: "diff_loaded", diff: { agentId, generatedAt: new Date().toISOString(), files: [] } });
  }

  async getTurnDiff(threadId: string, fromTurnCount: number, toTurnCount: number): Promise<TurnDiffPreview | null> {
    const from = Math.max(0, Math.min(fromTurnCount, toTurnCount));
    const to = Math.max(from, toTurnCount);
    return this.rpc.request<TurnDiffPreview | null>(
      "orchestration.getTurnDiff",
      { threadId, fromTurnCount: from, toTurnCount: to },
      {
        timeoutMs: 6000,
        fallback: null,
        read: (value) => {
          const rawDiff = readTurnDiff(value);
          return {
            threadId,
            fromTurnCount: from,
            toTurnCount: to,
            files: rawDiff ? parseUnifiedDiffFiles(rawDiff, "commit") : [],
            rawDiff
          };
        }
      }
    );
  }

  async runAction(agentId: string, action: "commit_push" | "commit_push_pr" | "create_pr"): Promise<boolean> {
    const { cwd, projectId } = this.shell.resolveAgentCwd(agentId);
    if (!cwd) {
      this.rpc.toast("[!] no workspace directory found for this thread");
      return false;
    }
    const reqId = this.rpc.send(
      "git.runStackedAction",
      { actionId: makeCommandId("git"), cwd, action, threadId: agentId, ...(projectId ? { projectId } : {}) },
      { item: eachRecord((item) => this.handleActionItem(agentId, item)) }
    );
    return Boolean(reqId);
  }

  private handleActionItem(agentId: string, item: Record<string, unknown>): void {
    const kind = String(item.kind ?? "");
    if (kind === "phase_started" && typeof item.label === "string") {
      this.rpc.toast(`[git] ${item.label}`);
    } else if (kind === "action_finished") {
      const res = asRecord<{
        pr: { url?: string; number?: number };
        push: { branch?: string; status?: string };
        action: string;
      }>(item.result);
      if (res.pr?.url) {
        this.rpc.toast(`[ok] PR #${res.pr.number ?? ""} opened: ${res.pr.url}`.trim());
      } else if (res.push?.status === "pushed") {
        this.rpc.toast(`[ok] committed & pushed ${res.push.branch ?? ""}`.trim());
      } else {
        this.rpc.toast(`[ok] git ${res.action ?? "action"} finished`);
      }
      this.requestDiffPreview(agentId);
    } else if (kind === "action_failed") {
      this.rpc.toast(`[!] git failed: ${typeof item.message === "string" ? item.message : "git action failed"}`);
    }
  }

  async removeWorktree(agentId: string): Promise<boolean> {
    const { rootCwd, worktreePath } = this.shell.resolveAgentCwd(agentId);
    if (!worktreePath || !rootCwd || worktreePath === rootCwd) {
      this.rpc.toast("[!] cannot drop main repo root — only isolated worktrees can be removed");
      return false;
    }
    const reqId = this.rpc.send(
      "vcs.removeWorktree",
      { cwd: rootCwd, path: worktreePath, force: false },
      { succeeded: () => this.rpc.toast("[ok] worktree removed on t3code server") }
    );
    return Boolean(reqId);
  }

  async getStatus(agentId: string): Promise<VcsStatusSummary | null> {
    const { cwd } = this.shell.resolveAgentCwd(agentId);
    if (!cwd) return null;
    return this.rpc.request<VcsStatusSummary | null>("vcs.refreshStatus", { cwd, localOnly: false }, {
      timeoutMs: 6000,
      fallback: null,
      read: readVcsStatus
    });
  }

  async listBranches(agentId: string): Promise<VcsBranchRef[]> {
    const { cwd } = this.shell.resolveAgentCwd(agentId);
    if (!cwd) return [];
    return this.rpc.request<VcsBranchRef[]>(
      "vcs.listRefs",
      { cwd, refKind: "local", includeMatchingRemoteRefs: true, limit: 100 },
      { timeoutMs: 6000, fallback: [], read: readBranches }
    );
  }

  async switchBranch(agentId: string, refName: string): Promise<boolean> {
    const clean = refName.trim();
    const { cwd } = this.shell.resolveAgentCwd(agentId);
    if (!cwd || !clean) return false;
    return this.changeBranch(agentId, "vcs.switchRef", { cwd, refName: clean }, {
      timeoutMs: 10000,
      timeoutMessage: `[!] branch switch timed out (${clean})`,
      done: `switched branch -> ${clean}`
    });
  }

  async createBranch(agentId: string, refName: string): Promise<boolean> {
    const clean = refName.trim();
    const { cwd } = this.shell.resolveAgentCwd(agentId);
    if (!cwd || !clean) return false;
    return this.changeBranch(agentId, "vcs.createRef", { cwd, refName: clean, switchRef: true }, {
      timeoutMs: 10000,
      timeoutMessage: `[!] create branch timed out (${clean})`,
      done: `created & switched to ${clean}`
    });
  }

  async pull(agentId: string): Promise<boolean> {
    const { cwd } = this.shell.resolveAgentCwd(agentId);
    if (!cwd) return false;
    return this.changeBranch(agentId, "vcs.pull", { cwd }, {
      timeoutMs: 15000,
      timeoutMessage: "[!] git pull timed out",
      done: "pulled latest changes from remote"
    });
  }

  private changeBranch(
    agentId: string,
    tag: string,
    payload: Record<string, unknown>,
    opts: { timeoutMs: number; timeoutMessage: string; done: string }
  ): Promise<boolean> {
    return this.rpc.request<boolean>(tag, payload, {
      timeoutMs: opts.timeoutMs,
      timeoutMessage: opts.timeoutMessage,
      fallback: false,
      read: () => {
        this.rpc.toast(`[ok] ${opts.done}`);
        this.requestDiffPreview(agentId);
        return true;
      }
    });
  }
}
