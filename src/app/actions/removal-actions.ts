/* Asks before a task, a fact or a schedule is deleted, and deletes it where it is stored. */

import { hiveDeleteFact, hiveDeleteTask } from "../../transport/hive-client";
import { same, shownFact } from "../still";
import type { StudioState } from "../studio-state";

export type RemovalActions = ReturnType<typeof removalActions>;

export function removalActions({ link, threads, workspace, dialogs, notices, services }: StudioState) {
  const { connStatus, transportRef } = link;
  const { liveAutomations, setLiveAutomations } = threads;
  const { tasks, setTasks, setFacts, setFoundFacts, automations, setAutomations } = workspace;
  const { setDestructive } = dialogs;
  const { showToast } = notices;
  const { activeHiveUrl, hiveOnline } = services;

  const requestRemoval = (kind: "task" | "fact" | "schedule", id: string) => {
    const liveSchedule = kind === "schedule" && connStatus === "connected";
    const task = tasks.find(t => t.id === id);
    const fact = shownFact(workspace, id);
    const schedule = (liveSchedule ? liveAutomations : automations)?.find(a => a.id === id);
    const item = kind === "task" ? task?.title : kind === "fact" ? fact?.text : schedule?.name;
    const target = kind === "schedule" ? (liveSchedule ? "T3 Code" : null) : (hiveOnline ? "Hive" : null);
    const server = transportRef.current;
    setDestructive({
      title: `Delete this ${kind}?`,
      body: `Remove “${item ?? id}” from ${target ?? "this workspace"}. This can’t be undone.`,
      confirmLabel: `Delete ${kind}`,
      still: (now) => {
        if (kind === "schedule") {
          const list = liveSchedule ? now.threads.liveAutomations : now.workspace.automations;
          return now.link.connStatus === connStatus && same(list?.find(a => a.id === id), schedule, ["name"]);
        }
        if (now.services.hiveOnline !== hiveOnline || now.services.activeHiveUrl !== activeHiveUrl) return false;
        return kind === "task"
          ? same(now.workspace.tasks.find(t => t.id === id), task, ["title", "agentId", "repo", "archived"])
          : same(shownFact(now.workspace, id), fact, ["text", "author", "repo"]);
      },
      onConfirm: async () => {
        try {
          if (kind === "schedule") {
            if (liveSchedule) {
              if (server !== transportRef.current || !await server.deleteScheduledTask?.(id)) throw new Error();
              setLiveAutomations(prev => prev?.filter(a => a.id !== id) ?? null);
            } else setAutomations(prev => prev.filter(a => a.id !== id));
          } else {
            const remove = kind === "task" ? hiveDeleteTask : hiveDeleteFact;
            if (target && (!activeHiveUrl || !await remove(id, activeHiveUrl))) throw new Error();
            if (kind === "task") setTasks(prev => prev.filter(t => t.id !== id));
            else {
              setFacts(prev => prev.filter(f => f.id !== id));
              setFoundFacts(prev => prev?.filter(f => f.id !== id) ?? null);
            }
          }
          showToast(`[ok] Deleted ${kind}.`);
        } catch {
          showToast(`[x] Couldn’t delete the ${kind}. Check your connection to ${target} and try again.`);
        }
      }
    });
  };

  return { requestRemoval };
}
