/* The task board. A change is kept here and sent to Hive when it is running. */

import { TasksKanbanView } from "../../components/ProSuiteViews";
import { newTaskId } from "../../engine/director-brain";
import { hivePatchTask } from "../../transport/hive-client";
import { useStableActions } from "../stable-actions";
import { fieldsOf } from "../still";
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

  // An open menu uses these too, and they see the tasks as they are when an item is chosen.
  const on = useStableActions({
    cyclePriority: (id: string) => {
      const order = ["p0", "p1", "p2"] as const;
      const current = tasks.find((t) => t.id === id)?.priority ?? "p1";
      const priority = order[(order.indexOf(current) + 1) % order.length];
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, priority } : t)));
      if (hiveOnline) void hivePatchTask(id, { priority });
    },
    moveTask: (id: string, col: 0 | 1 | 2) => {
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
    },
    toggleArchive: (id: string) => {
      const archived = !tasks.find((t) => t.id === id)?.archived;
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, archived } : t)));
      if (hiveOnline) void hivePatchTask(id, { archived });
    }
  });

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
      onCyclePriority={on.cyclePriority}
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
      onMoveTaskToCol={on.moveTask}
      onDeleteTask={id => requestRemoval("task", id)}
      onToggleArchiveTask={on.toggleArchive}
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
        setCtxMenu({
          x: e.clientX,
          y: e.clientY,
          header: `${task.id} · ${task.repo ?? owner?.repo ?? "kanban"}`,
          opener: e.currentTarget,
          uses: ({ workspace, model }) => [
            ...fieldsOf(workspace.tasks.find((t) => t.id === task.id), "title", "agentId", "repo", "col", "archived"),
            ...fieldsOf(model.visibleAgents.find((a) => a.id === task.agentId), "name", "projectId", "repo")
          ],
          items: [
            ...(task.col === 0
              ? [{ id: "kt-dir", label: "Director Auto-Assign", icon: "arrow-right" as const, onSelect: () => void sendAgentTurn("ORCH-01", `move task ${task.id} to worktree`, { stayOnPage: true }) }]
              : []),
            ...(task.col !== 0
              ? [{ id: "kt-c0", label: "Move to Queued", icon: "arrow-left" as const, onSelect: () => on.moveTask(task.id, 0) }]
              : []),
            ...(task.col !== 1
              ? [{ id: "kt-c1", label: "Move to In Worktrees", icon: "arrow-right" as const, onSelect: () => on.moveTask(task.id, 1) }]
              : []),
            ...(task.col !== 2
              ? [{ id: "kt-c2", label: "Move to Ready to Merge", icon: "arrow-right" as const, onSelect: () => on.moveTask(task.id, 2) }]
              : []),
            { type: "separator" as const },
            { id: "kt-edit", label: "Edit Title", onSelect: onStartEdit },
            {
              id: "kt-prio",
              label: "Cycle Priority (p0 / p1 / p2)",
              onSelect: () => on.cyclePriority(task.id)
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
              onSelect: () => on.toggleArchive(task.id)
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
