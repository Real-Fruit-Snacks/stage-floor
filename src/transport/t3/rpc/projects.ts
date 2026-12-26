/* `projects.*` and `filesystem.browse`: adding, changing and searching workspace projects. */

import { normalizeWorkspacePath, projectRepoName } from "../shell.ts";
import { makeCommandId } from "../wire.ts";
import type { T3ProjectShell } from "../wire.ts";
import type { FilesystemBrowseResult, ProjectEntryHit } from "../../types";
import { asRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";

type ProjectChange = {
  commandPrefix: string;
  payload: Record<string, unknown>;
  /** Names the action in the timeout notice. */
  verb: string;
  /** What the change means for the local copy, on top of what the server returned. */
  apply: (returned: Partial<T3ProjectShell>) => Partial<T3ProjectShell>;
  done: (title: string) => string;
};

export class ProjectRpc {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;

  constructor(rpc: RpcSession, shell: ShellMirror) {
    this.rpc = rpc;
    this.shell = shell;
  }

  /** Adds a workspace folder, or finds the project that already has it. Returns the project id. */
  async create(title: string, workspaceRoot: string): Promise<string | null> {
    const cleanRoot = workspaceRoot.trim();
    if (!cleanRoot) return null;
    const existing = [...this.shell.projects.values()].find(
      (p) => p.workspaceRoot && normalizeWorkspacePath(p.workspaceRoot) === normalizeWorkspacePath(cleanRoot)
    );
    if (existing?.id) {
      if (existing.archivedAt) {
        const restored = await this.setArchived(existing.id, false);
        return restored ? existing.id : null;
      }
      return existing.id;
    }

    const derivedName =
      cleanRoot
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .filter(Boolean)
        .pop() || "workspace";
    const cleanTitle = title.trim() || derivedName;
    const projectId = makeCommandId("proj");
    return this.rpc.request<string | null>(
      "projects.mutate",
      {
        type: "project.create",
        commandId: makeCommandId("cmd-proj"),
        projectId,
        title: cleanTitle,
        workspaceRoot: cleanRoot
      },
      {
        timeoutMs: 6000,
        timeoutMessage: `[!] project.create timed out for "${cleanTitle}"`,
        fallback: null,
        read: (value) => {
          const returned = asRecord<T3ProjectShell>(value);
          const created: T3ProjectShell = {
            ...returned,
            id: typeof returned.id === "string" && returned.id ? returned.id : projectId,
            title: typeof returned.title === "string" && returned.title ? returned.title : cleanTitle,
            workspaceRoot:
              typeof returned.workspaceRoot === "string" && returned.workspaceRoot ? returned.workspaceRoot : cleanRoot,
            archivedAt: returned.archivedAt ?? null
          };
          this.shell.putProject(created);
          this.rpc.toast(`[ok] added workspace project "${projectRepoName(created)}"`);
          return created.id;
        }
      }
    );
  }

  setArchived(projectIdOrTitle: string, archived: boolean): Promise<boolean> {
    return this.change(projectIdOrTitle, {
      commandPrefix: "cmd-proj-arch",
      payload: { archived },
      verb: archived ? "archive" : "restore",
      apply: (returned) => ({ archivedAt: archived ? (returned.archivedAt ?? new Date().toISOString()) : null }),
      done: (title) =>
        archived ? `[ok] archived floor "${title}" (threads & files kept)` : `[ok] restored floor "${title}"`
    });
  }

  setPinned(projectIdOrTitle: string, pinned: boolean): Promise<boolean> {
    return this.change(projectIdOrTitle, {
      commandPrefix: "cmd-proj-pin",
      payload: { pinned },
      verb: pinned ? "pin" : "unpin",
      apply: (returned) => ({ pinnedAt: pinned ? (returned.pinnedAt ?? new Date().toISOString()) : null }),
      done: (title) => (pinned ? `[ok] pinned floor "${title}" to top` : `[ok] unpinned floor "${title}"`)
    });
  }

  private find(projectIdOrTitle: string): T3ProjectShell | null {
    const proj = this.shell.resolveProject(projectIdOrTitle);
    if (proj?.id) return proj;
    this.rpc.toast(`[!] could not find T3 Code project "${projectIdOrTitle}"`);
    return null;
  }

  private async change(projectIdOrTitle: string, change: ProjectChange): Promise<boolean> {
    const proj = this.find(projectIdOrTitle);
    if (!proj) return false;
    const title = projectRepoName(proj);
    return this.rpc.request<boolean>(
      "projects.mutate",
      { type: "project.update", commandId: makeCommandId(change.commandPrefix), projectId: proj.id, ...change.payload },
      {
        timeoutMs: 6000,
        timeoutMessage: `[!] floor ${change.verb} timed out for "${title}"`,
        fallback: false,
        read: (value) => {
          const returned = asRecord<T3ProjectShell>(value);
          const prev = this.shell.projects.get(proj.id);
          if (prev || returned.id) {
            this.shell.putProject({ ...(prev ?? { title }), ...returned, id: proj.id, ...change.apply(returned) });
          } else {
            this.shell.emitSnapshot();
          }
          this.rpc.toast(change.done(title));
          return true;
        }
      }
    );
  }

  async delete(projectIdOrTitle: string, force = true): Promise<boolean> {
    const proj = this.find(projectIdOrTitle);
    if (!proj) return false;
    const title = projectRepoName(proj);
    return this.rpc.request<boolean>(
      "projects.mutate",
      { type: "project.delete", commandId: makeCommandId("cmd-proj-del"), projectId: proj.id, force },
      {
        timeoutMs: 6000,
        timeoutMessage: `[!] floor delete timed out for "${title}"`,
        fallback: false,
        read: () => {
          this.shell.deleteProject(proj.id);
          this.rpc.toast(`[ok] deleted floor "${title}" from T3 Code`);
          return true;
        }
      }
    );
  }

  async browse(partialPath: string, cwd?: string): Promise<FilesystemBrowseResult | null> {
    return this.rpc.request<FilesystemBrowseResult | null>(
      "filesystem.browse",
      { partialPath: partialPath.trim() || "~", ...(cwd?.trim() ? { cwd: cwd.trim() } : {}) },
      {
        timeoutMs: 5000,
        fallback: null,
        read: (value) => {
          const v = asRecord<{ parentPath: string; entries: Array<{ name?: string; fullPath?: string }> }>(value);
          return {
            parentPath: typeof v.parentPath === "string" ? v.parentPath : "",
            entries: (Array.isArray(v.entries) ? v.entries : [])
              .filter((e) => e && typeof e.fullPath === "string")
              .map((e) => ({ name: String(e.name ?? e.fullPath), fullPath: String(e.fullPath) }))
          };
        }
      }
    );
  }

  async searchEntries(agentIdOrRepo: string, query: string, limit = 24): Promise<ProjectEntryHit[]> {
    const cwd =
      this.shell.resolveAgentCwd(agentIdOrRepo).cwd ||
      [...this.shell.projects.values()].find((p) => projectRepoName(p) === agentIdOrRepo)?.workspaceRoot?.trim();
    if (!cwd) return [];
    return this.rpc.request<ProjectEntryHit[]>(
      "projects.searchEntries",
      { cwd, query: query.slice(0, 256), limit: Math.max(1, Math.min(200, limit)) },
      {
        timeoutMs: 4000,
        fallback: [],
        read: (value) => {
          const { entries } = asRecord<{ entries: Array<{ path?: string; kind?: string; ignored?: boolean }> }>(value);
          return (Array.isArray(entries) ? entries : [])
            .filter((e) => e && typeof e.path === "string")
            .map((e) => ({
              path: String(e.path),
              kind: e.kind === "directory" ? "directory" : "file",
              ignored: Boolean(e.ignored)
            }));
        }
      }
    );
  }
}
