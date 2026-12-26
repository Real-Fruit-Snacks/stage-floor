/* The task board. A change is kept here and sent to Hive when it is running. */

import { TasksKanbanView } from "../../components/ProSuiteViews";
import { newTaskId } from "../../engine/director-brain";
import { hivePatchTask } from "../../transport/hive-client";
import type { ViewProps } from "./types";

export function TasksPage({ studio, actions }: ViewProps) {
  const { setPage, setActiveRepo, setSelectedId } = studio.nav;
  const { setCtxMenu } = studio.dialogs;
  const { showToast, pushTicker } = studio.notices;
  const { tasks, setTasks } = studio.workspace;
  const { agents } = studio.threads;
  const { hiveOnline, sharedHiveUrl } = studio.services;
  const { visibleAgents, repoSuites, activeRepoTitle } = studio.model;
  const { sendAgentTurn, enterRepoSuite, requestRemoval } = actions;

  return (
    <TasksKanbanView
      tasks={tasks}
      agents={visibleAgents}
      activeRepo={activeRepoTitle}
      onSelectRepoScope={(repo) => {
        if (repo === "all") setActiveRepo("all");
        else {
          const match = repoSuites.find((s) => s.suiteKey === repo || s.repo === repo);
          setActiveRepo(match?.suiteKey ?? repo);
        }
      }}
      onAddTask={(title, priority, repo) => {
        setTasks((prev) => [
          { id: newTaskId(), col: 0, title, tag: "queued", repo, priority, unsentTo: sharedHiveUrl },
          ...prev
        ]);
        pushTicker(`Added Kanban task [${priority}] (${repo}): "${title}"`);
      }}
      onEditTask={(id, title) => {
        setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)));
        if (hiveOnline) void hivePatchTask(id, { title });
        showToast(`[ok] updated ${id}`);
      }}
      onCyclePriority={(id) => {
        const order: Array<"p0" | "p1" | "p2"> = ["p0", "p1", "p2"];
        let nextPrio: "p0" | "p1" | "p2" = "p1";
        setTasks((prev) =>
          prev.map((t) => {
            if (t.id !== id) return t;
            nextPrio = order[(order.indexOf(t.priority ?? "p1") + 1) % order.length];
            return { ...t, priority: nextPrio };
          })
        );
        if (hiveOnline) void hivePatchTask(id, { priority: nextPrio });
      }}
      onAssignTask={(id, agentId) => {
        const targetAgent = agentId ? agents.find((a) => a.id === agentId) : undefined;
        setTasks((prev) =>
          prev.map((t) => {
            if (t.id !== id) return t;
            const nextCol: 0 | 1 | 2 = agentId && t.col === 0 ? 1 : t.col;
            return {
              ...t,
              agentId,
              col: nextCol,
              repo: targetAgent?.repo ?? t.repo,
              tag: targetAgent ? targetAgent.worktree : t.col === 0 ? "queued" : t.tag
            };
          })
        );
        if (hiveOnline) {
          void hivePatchTask(id, {
            agentId: agentId ?? null,
            ...(targetAgent ? { col: 1, tag: targetAgent.worktree } : {})
          });
        }
        showToast(targetAgent ? `[ok] assigned ${id} -> ${targetAgent.name}` : `[ok] unassigned ${id}`);
      }}
      onMoveTaskToCol={(id, col) => {
        setTasks((prev) =>
          prev.map((t) => {
            if (t.id !== id || t.col === col) return t;
            const owner = t.agentId ? agents.find((a) => a.id === t.agentId) : undefined;
            return {
              ...t,
              col,
              agentId: col === 0 ? undefined : t.agentId,
              tag: col === 2 ? "ready" : col === 0 ? "queued" : owner?.worktree ?? t.tag
            };
          })
        );
        if (hiveOnline) {
          void hivePatchTask(id, { col, ...(col === 0 ? { agentId: null } : {}) });
        }
      }}
      onDeleteTask={id => requestRemoval("task", id)}
      onToggleArchiveTask={(id) => {
        const target = tasks.find((t) => t.id === id);
        setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, archived: !t.archived } : t)));
        if (hiveOnline && target) void hivePatchTask(id, { archived: !target.archived });
      }}
      onDirectorAutoAssign={() => {
        void sendAgentTurn("ORCH-01", "triage kanban", { stayOnPage: true });
      }}
      onDirectorAssignTask={(task) => {
        void sendAgentTurn("ORCH-01", `move task ${task.id} to worktree`, { stayOnPage: true });
      }}
      onJumpToThread={(agentId) => {
        setSelectedId(agentId);
        setPage("thread");
      }}
      onJumpToDiff={(agentId) => {
        setSelectedId(agentId);
        setPage("diffs");
      }}
      onContextTask={(e, task, onStartEdit) => {
        const owner = task.agentId ? agents.find((a) => a.id === task.agentId) : undefined;
        const moveCol = (nextCol: 0 | 1 | 2) => {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id
                ? {
                    ...t,
                    col: nextCol,
                    agentId: nextCol === 0 ? undefined : t.agentId,
                    tag: nextCol === 2 ? "ready" : nextCol === 0 ? "queued" : owner?.worktree ?? t.tag
                  }
                : t
            )
          );
          if (hiveOnline) void hivePatchTask(task.id, { col: nextCol, ...(nextCol === 0 ? { agentId: null } : {}) });
        };
        setCtxMenu({
          x: e.clientX,
          y: e.clientY,
          header: `${task.id} · ${task.repo ?? owner?.repo ?? "kanban"}`,
          target: { taskId: task.id, agentId: owner?.id },
          items: [
            ...(task.col === 0
              ? [{ id: "kt-dir", label: "Director Auto-Assign", icon: "arrow-right" as const, onSelect: () => void sendAgentTurn("ORCH-01", `move task ${task.id} to worktree`, { stayOnPage: true }) }]
              : []),
            ...(task.col !== 0
              ? [{ id: "kt-c0", label: "Move to Queued", icon: "arrow-left" as const, onSelect: () => moveCol(0) }]
              : []),
            ...(task.col !== 1
              ? [{ id: "kt-c1", label: "Move to In Worktrees", icon: "arrow-right" as const, onSelect: () => moveCol(1) }]
              : []),
            ...(task.col !== 2
              ? [{ id: "kt-c2", label: "Move to Ready to Merge", icon: "arrow-right" as const, onSelect: () => moveCol(2) }]
              : []),
            { type: "separator" as const },
            { id: "kt-edit", label: "Edit Title", onSelect: onStartEdit },
            {
              id: "kt-prio",
              label: "Cycle Priority (p0 / p1 / p2)",
              hint: `[${task.priority ?? "p1"}]`,
              onSelect: () => {
                const order: Array<"p0" | "p1" | "p2"> = ["p0", "p1", "p2"];
                const nextPrio = order[(order.indexOf(task.priority ?? "p1") + 1) % order.length];
                setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, priority: nextPrio } : t)));
                if (hiveOnline) void hivePatchTask(task.id, { priority: nextPrio });
              }
            },
            ...(owner
              ? [
                  { type: "separator" as const },
                  { id: "kt-thread", label: `Open ${owner.name} Thread`, icon: "arrow-right" as const, onSelect: () => { setSelectedId(owner.id); setPage("thread"); } },
                  { id: "kt-diff", label: `Inspect ${owner.name} Diffs`, onSelect: () => { setSelectedId(owner.id); setPage("diffs"); } },
                  { id: "kt-floor", label: `Jump to ${owner.name} on Floor`, onSelect: () => { setPage("floor"); enterRepoSuite(owner.projectId ?? owner.repo, owner.id); } }
                ]
              : []),
            { type: "separator" as const },
            {
              id: "kt-arch",
              label: task.archived ? "Restore Task" : "Archive Task",
              onSelect: () => {
                setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, archived: !task.archived } : t)));
                if (hiveOnline) void hivePatchTask(task.id, { archived: !task.archived });
              }
            },
            {
              id: "kt-del",
              label: "Delete Task",
              icon: "close" as const,
              danger: true,
              onSelect: () => requestRemoval("task", task.id)
            }
          ]
        });
      }}
    />
  );
}
