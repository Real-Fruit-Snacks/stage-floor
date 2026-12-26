/* MCP servers and schedules, from the connected server or kept here in the sandbox. */

import { McpAndAutomationsView } from "../../components/ProSuiteViews";
import { hiveRecordCronRun, type HiveCronRun } from "../../transport/hive-client";
import type { ViewProps } from "./types";

export function SchedulesPage({ studio, actions }: ViewProps) {
  const { showToast } = studio.notices;
  const { automations, setAutomations } = studio.workspace;
  const { liveTools, liveAutomations, setLiveAutomations } = studio.threads;
  const { connStatus, transportRef } = studio.link;
  const { hiveOnline, hiveCronRuns, setHiveCronRuns, hiveCliConfigs } = studio.services;
  const { repos } = studio.model;
  const { requestRemoval } = actions;

  return (
    <McpAndAutomationsView
      automations={connStatus === "connected" ? (liveAutomations ?? []) : automations}
      repos={repos}
      liveTools={liveTools}
      isLiveConnected={connStatus === "connected"}
      cliConfigs={hiveCliConfigs}
      cronRuns={hiveCronRuns}
      hiveOnline={hiveOnline}
      onRefreshTools={() => transportRef.current.requestToolsList?.()}
      onCreateAutomation={(input) => {
        if (connStatus === "connected" && transportRef.current.createScheduledTask) {
          void transportRef.current.createScheduledTask(input);
        } else {
          const trigger =
            input.scheduleKind === "fixed_time"
              ? `daily ${input.timeOfDay || "09:00"}`
              : `every ${input.everyMinutes ?? 60}m`;
          setAutomations((prev) => [
            {
              id: `au-${Date.now()}`,
              name: input.title,
              trigger,
              route: `${input.repo ?? "stage-floor"} · local`,
              repo: input.repo ?? "stage-floor",
              prompt: input.prompt,
              enabled: true
            },
            ...prev
          ]);
          showToast(`[ok] created scheduled task ${input.title}`);
        }
      }}
      onToggleAutomation={(id, nextEnabled) => {
        if (connStatus === "connected" && transportRef.current.toggleScheduledTask) {
          setLiveAutomations((prev) =>
            prev ? prev.map((a) => (a.id === id ? { ...a, enabled: nextEnabled } : a)) : prev
          );
          void transportRef.current.toggleScheduledTask(id, nextEnabled);
        } else {
          setAutomations((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: nextEnabled } : a)));
        }
      }}
      onRunAutomation={(a) => {
        if (connStatus === "connected" && transportRef.current.runScheduledTaskNow) {
          void transportRef.current.runScheduledTaskNow(a.id);
        }
        const run: HiveCronRun = {
          id: `run-${Date.now()}`,
          automationId: a.id,
          name: a.name,
          route: a.route,
          outcome: "ok",
          summary:
            connStatus === "connected"
              ? `Dispatched scheduledTasks.runNow -> ${a.route}`
              : `Triggered manually from studio -> ${a.route}`,
          durationMs: 42,
          ranAt: new Date().toISOString().slice(0, 16).replace("T", " ")
        };
        setHiveCronRuns((prev) => [run, ...prev]);
        if (hiveOnline) {
          void hiveRecordCronRun({
            automationId: a.id,
            name: a.name,
            route: a.route,
            outcome: "ok",
            summary: run.summary,
            durationMs: run.durationMs
          });
        }
        if (connStatus !== "connected") {
          showToast(`[ok] triggered ${a.name} -> ${a.route}`);
        }
      }}
      onDeleteAutomation={id => requestRemoval("schedule", id)}
      onToast={showToast}
    />
  );
}
