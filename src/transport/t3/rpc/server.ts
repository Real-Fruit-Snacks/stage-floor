/* `server.*`, `tools.list` and `scheduledTasks.*`: what the server offers and runs by itself. */

import {
  buildUsageSummaryPayload,
  mapServerConfigToCatalog,
  mapT3ScheduledTasksToAutomations,
  mapT3ToolsListToInventory,
  mapUsageSummaryToQuotas,
  projectRepoName,
  resolveLiveProviderId
} from "../shell.ts";
import { makeCommandId } from "../wire.ts";
import type { T3ScheduledTaskRecord, T3UsageSummaryPayload } from "../wire.ts";
import type { CreateScheduledTaskInput, ModelOption, ProviderQuota } from "../../types";
import { eachRecord } from "./session.ts";
import type { RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";

export class ServerRpc {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;
  private catalog: { providers: ProviderQuota[]; models: ModelOption[] } = { providers: [], models: [] };
  private lastTasks: { tasks: T3ScheduledTaskRecord[]; timeZone?: string } | null = null;

  constructor(rpc: RpcSession, shell: ShellMirror) {
    this.rpc = rpc;
    this.shell = shell;
  }

  /** Asks for the server's name, providers and models. `url` is shown next to the name. */
  requestConfig(url: () => string): void {
    this.rpc.send("server.getConfig", {}, {
      succeeded: eachRecord((cfg) => {
        if (typeof cfg.hostname === "string" && cfg.hostname) {
          this.rpc.emit({ type: "status", status: "connected", detail: `${cfg.hostname} (${url()})` });
        }
        const { providers, models } = mapServerConfigToCatalog(cfg);
        this.catalog = { providers, models };
        this.rpc.emit({ type: "catalog_updated", providers, models });
      })
    });
  }

  requestUsageSummary(): void {
    this.rpc.send("server.getUsageSummary", buildUsageSummaryPayload(), {
      succeeded: eachRecord((value) => {
        const quotas = mapUsageSummaryToQuotas(value as unknown as T3UsageSummaryPayload);
        if (quotas.length > 0) this.rpc.emit({ type: "usage_updated", quotas });
      })
    });
  }

  requestToolsList(): void {
    this.rpc.send("tools.list", {}, {
      succeeded: eachRecord((value) => this.rpc.emit({ type: "tools_loaded", tools: mapT3ToolsListToInventory(value) }))
    });
  }

  subscribeScheduledTasks(): string | null {
    return this.rpc.send("scheduledTasks.subscribe", {}, {
      item: eachRecord((item) => {
        const snap = item as { tasks?: T3ScheduledTaskRecord[]; timeZone?: string };
        if (!Array.isArray(snap.tasks)) return;
        this.lastTasks = { tasks: snap.tasks, timeZone: snap.timeZone };
        this.emitTasks(this.lastTasks);
      })
    });
  }

  /** Scheduled tasks can arrive before their projects, so their repo labels are redone when projects change. */
  relabelScheduledTasks(): void {
    if (this.lastTasks && this.shell.projects.size > 0) this.emitTasks(this.lastTasks);
  }

  private emitTasks(last: { tasks: T3ScheduledTaskRecord[]; timeZone?: string }): void {
    this.rpc.emit({
      type: "scheduled_tasks_updated",
      tasks: mapT3ScheduledTasksToAutomations(last.tasks, this.shell.projects),
      timeZone: last.timeZone
    });
  }

  async createScheduledTask(input: CreateScheduledTaskInput): Promise<boolean> {
    const projects = this.shell.activeProjects();
    const project = input.repo?.trim() ? projects.find((p) => projectRepoName(p) === input.repo?.trim()) : projects[0];
    if (!project?.id) {
      this.rpc.toast(`[!] no matching t3code project found for "${input.repo || "workspace"}"`);
      return false;
    }
    const schedule =
      input.scheduleKind === "fixed_time"
        ? { type: "fixed_time", timeOfDay: input.timeOfDay || "09:00" }
        : { type: "interval", everyMs: Math.max(60_000, Math.round((input.everyMinutes ?? 60) * 60_000)) };
    const { providers, models } = this.catalog;
    const providerId = resolveLiveProviderId(input.providerId, providers);
    const instanceId =
      providers.find((p) => p.id === providerId)?.instanceId || providerId || input.providerId || "claudeAgent";
    const model = input.model || models.find((m) => m.providerId === providerId)?.id || models[0]?.id || "";
    const reqId = this.rpc.send(
      "scheduledTasks.upsert",
      {
        commandId: makeCommandId("cmd-sched"),
        title: input.title.trim(),
        prompt: input.prompt.trim(),
        enabled: true,
        schedule,
        projectId: project.id,
        threadMode: "new_thread",
        workspaceStrategy: { type: "root" },
        ...(model ? { modelSelection: { instanceId, model } } : {}),
        runtimeMode: "full-access",
        interactionMode: "default"
      },
      { succeeded: () => this.rpc.toast("[ok] saved scheduled task on t3code server") }
    );
    return Boolean(reqId);
  }

  async toggleScheduledTask(id: string, enabled: boolean): Promise<boolean> {
    return Boolean(this.rpc.send("scheduledTasks.setEnabled", { id, enabled }));
  }

  async runScheduledTaskNow(id: string): Promise<boolean> {
    const done = "[ok] scheduled task triggered on t3code server";
    return Boolean(this.rpc.send("scheduledTasks.runNow", { id }, { succeeded: () => this.rpc.toast(done) }));
  }

  async deleteScheduledTask(id: string): Promise<boolean> {
    const done = "[ok] deleted scheduled task on t3code server";
    return Boolean(this.rpc.send("scheduledTasks.delete", { id }, { succeeded: () => this.rpc.toast(done) }));
  }
}
