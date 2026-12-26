/* What a right click or a long press offers on an agent, a floor and the workspace. */

import { PERMISSION_MODE_OPTIONS } from "../../components/RfsSelect";
import { HQ_FLOOR_KEY, resolveFloorDisplayName } from "../../engine/suites";
import type { FloorAgent } from "../../transport/types";
import type { StudioState } from "../studio-state";
import type { FloorActions } from "./floor-actions";
import type { RequestActions } from "./request-actions";
import type { ThreadActions } from "./thread-actions";

export type ContextMenus = ReturnType<typeof contextMenus>;

export function contextMenus(
  { link, threads, workspace, nav, dialogs, roster, floor, model, notices }: StudioState,
  actions: FloorActions & RequestActions & ThreadActions
) {
  const { getTransportForAgent } = link;
  const { setAgents } = threads;
  const { settings } = workspace;
  const { page, setPage, setLayout, activeRepo, setActiveRepo, selectedId, setSelectedId } = nav;
  const { setCtxMenu, setRenameFloorReq, setNewAgentOpen, setPaletteOpen, setConnectOpen } = dialogs;
  const { collapsedFloors, setCollapsedFloors } = roster;
  const { floorRef } = floor;
  const { hqDisplayName, pinnedRepoSet, repoSuites } = model;
  const { showToast } = notices;
  const {
    enterRepoSuite, handleTogglePinFloor, handleArchiveFloor, handleRequestDeleteFloor, saveFloorDisplayName,
    handleSetRuntimeMode, handleTogglePinThread, handleToggleSettleThread, handleArchiveThread, handleRequestDeleteThread
  } = actions;

  const openAgentContextMenu = (e: { clientX: number; clientY: number }, agent: FloorAgent) => {
    const isSel = selectedId === agent.id;
    const isSynthetic = agent.id === "ORCH-01" || agent.id === "FRONT-01";
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      header: `${agent.name} · ${agent.worktree}`,
      target: { agentId: agent.id },
      items: [
        {
          id: "ctx-sel",
          label: isSel ? "Deselect Agent" : "Target on Floor",
          icon: isSel ? "close" : "arrow-right",
          onSelect: () => {
            if (isSel) setSelectedId(null);
            else enterRepoSuite(agent.projectId ?? agent.repo, agent.id);
          }
        },
        {
          id: "ctx-thread",
          label: "Open Thread Timeline",
          icon: "arrow-right",
          onSelect: () => {
            setSelectedId(agent.id);
            setLayout("studio");
            setPage("thread");
          }
        },
        {
          id: "ctx-pty",
          label: "Open Terminal PTY",
          onSelect: () => {
            setSelectedId(agent.id);
            setLayout("studio");
            setPage("pty");
          }
        },
        {
          id: "ctx-diffs",
          label: "Inspect Git Diffs",
          onSelect: () => {
            setSelectedId(agent.id);
            setLayout("studio");
            setPage("diffs");
          }
        },
        ...(!isSynthetic
          ? [
              { type: "separator" as const },
              {
                id: "ctx-pin-thread",
                label: agent.pinnedAt ? "Unpin Thread" : "Pin Thread to Top",
                checked: Boolean(agent.pinnedAt),
                onSelect: () => void handleTogglePinThread(agent)
              },
              {
                id: "ctx-settle-thread",
                label: agent.state === "sleeping" ? "Unsettle Thread" : "Settle Thread",
                onSelect: () => void handleToggleSettleThread(agent)
              },
              {
                id: "ctx-archive-thread",
                label: "Archive Thread",
                onSelect: () => void handleArchiveThread(agent)
              },
              {
                id: "ctx-delete-thread",
                label: "Delete Thread...",
                danger: true,
                onSelect: () => handleRequestDeleteThread(agent)
              }
            ]
          : []),
        { type: "separator" },
        ...PERMISSION_MODE_OPTIONS.map((opt) => ({
          id: `ctx-perm-${opt.value}`,
          label: `Supervision: ${opt.label}`,
          choice: true,
          checked: agent.permissionMode === opt.value,
          onSelect: () => {
            void handleSetRuntimeMode(agent.id, opt.value).then((ok) => {
              if (ok && (agent.id === "ORCH-01" || agent.id === "FRONT-01")) {
                showToast(`[ok] ${agent.name} set to ${opt.label}`);
              }
            });
          }
        })),
        { type: "separator" },
        {
          id: "ctx-stop",
          label: "Stop / Interrupt Turn",
          danger: true,
          onSelect: () => {
            void getTransportForAgent(agent.id).interruptTurn(agent.id).then((ok) => {
              if (!ok) return;
              setAgents((prev) => prev.map((a) => (a.id === agent.id ? { ...a, state: "idle", bubble: "stopped" } : a)));
              showToast(`[ok] interrupted ${agent.name}`);
            });
          }
        }
      ]
    });
  };

  const openHqContextMenu = (e: React.MouseEvent) => {
    const isCustom = Boolean(settings.floorDisplayNames?.[HQ_FLOOR_KEY]?.trim());
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      header: `F1 · ${hqDisplayName}`,
      items: [
        {
          id: "ctx-open-hq",
          label: `Open F1 ${hqDisplayName}`,
          icon: "arrow-right",
          onSelect: () => {
            setActiveRepo("all");
            if (page !== "floor" && page !== "tasks") setPage("floor");
          }
        },
        {
          id: "ctx-rename-hq",
          label: "Rename floor…",
          onSelect: () =>
            setRenameFloorReq({
              repoKey: HQ_FLOOR_KEY,
              floorLabel: "F1",
              defaultName: "Project floors",
              currentName: hqDisplayName,
              accent: "var(--rfs-steel-ink)"
            })
        },
        ...(isCustom
          ? [
              {
                id: "ctx-reset-hq",
                label: "Reset floor name",
                onSelect: () => saveFloorDisplayName(HQ_FLOOR_KEY, "")
              }
            ]
          : [])
      ]
    });
  };

  const openSuiteContextMenu = (e: { clientX: number; clientY: number }, suiteKeyOrRepo: string, showCollapseToggle = false) => {
    const suite = repoSuites.find((s) => s.suiteKey === suiteKeyOrRepo || s.projectId === suiteKeyOrRepo || s.repo === suiteKeyOrRepo);
    const repo = suite?.suiteKey ?? suiteKeyOrRepo;
    const label = suite?.theme.floorLabel ?? "Suite";
    const displayName = suite?.displayName ?? resolveFloorDisplayName(repo, settings.floorDisplayNames);
    const isCustom = Boolean(settings.floorDisplayNames?.[repo]?.trim());
    const isCollapsed = Boolean(collapsedFloors[repo]);
    const isPinned = pinnedRepoSet.has(suite?.projectId ?? repo);
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      header: `${label} · ${displayName}`,
      target: { floor: suite && { suiteKey: suite.suiteKey, label } },
      items: [
        {
          id: "ctx-enter-suite",
          label: `Open ${label} floor`,
          icon: "arrow-right",
          onSelect: () => enterRepoSuite(repo)
        },
        ...(showCollapseToggle
          ? [
              {
                id: "ctx-toggle-collapse",
                label: isCollapsed ? "Expand Floor Roster" : "Collapse Floor Roster",
                icon: (isCollapsed ? "chevron-right" : "chevron-left") as "chevron-right" | "chevron-left",
                onSelect: () => setCollapsedFloors((prev) => ({ ...prev, [repo]: !prev[repo] }))
              }
            ]
          : []),
        {
          id: "ctx-rename-floor",
          label: "Rename floor…",
          onSelect: () =>
            setRenameFloorReq({
              repoKey: repo,
              floorLabel: label,
              defaultName: suite?.repo ?? repo,
              currentName: displayName,
              accent: suite?.theme.inkVar
            })
        },
        ...(isCustom
          ? [
              {
                id: "ctx-reset-floor",
                label: "Reset floor name",
                onSelect: () => saveFloorDisplayName(repo, "")
              }
            ]
          : []),
        {
          id: "ctx-suite-kanban",
          label: "View project tasks",
          onSelect: () => {
            setActiveRepo(repo);
            setLayout("studio");
            setPage("tasks");
          }
        },
        { type: "separator" },
        {
          id: "ctx-spawn-here",
          label: "New agent…",
          icon: "plus",
          onSelect: () => setNewAgentOpen(true)
        },
        { type: "separator" },
        {
          id: "ctx-pin-floor",
          label: isPinned ? "Unpin floor" : "Pin floor to top",
          checked: isPinned,
          onSelect: () => void handleTogglePinFloor(repo)
        },
        {
          id: "ctx-archive-floor",
          label: "Archive floor",
          onSelect: () => void handleArchiveFloor(repo, true)
        },
        {
          id: "ctx-delete-floor",
          label: "Delete floor…",
          danger: true,
          onSelect: () => handleRequestDeleteFloor(repo, displayName)
        }
      ]
    });
  };

  const openWorkspaceContextMenu = (e: React.MouseEvent, onCanvas = false) => {
    const activeSuite =
      activeRepo !== "all"
        ? repoSuites.find((s) => s.suiteKey === activeRepo || s.projectId === activeRepo || s.repo === activeRepo)
        : undefined;
    const activeDisplay =
      activeSuite?.displayName ??
      (activeRepo !== "all" ? resolveFloorDisplayName(activeRepo, settings.floorDisplayNames) : "");
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      header: onCanvas && activeRepo !== "all" ? `${activeSuite?.theme.floorLabel ?? "SUITE"} · ${activeDisplay}` : "STAGE FLOOR",
      target: { floor: activeSuite && { suiteKey: activeSuite.suiteKey, label: activeSuite.theme.floorLabel } },
      items: [
        ...(activeRepo !== "all"
          ? [
              {
                id: "ctx-hq",
                label: hqDisplayName,
                icon: "arrow-left" as const,
                onSelect: () => {
                  setActiveRepo("all");
                  setPage("floor");
                }
              },
              {
                id: "ctx-rename-active",
                label: "Rename floor…",
                onSelect: () =>
                  setRenameFloorReq({
                    repoKey: activeSuite?.suiteKey ?? activeRepo,
                    floorLabel: activeSuite?.theme.floorLabel ?? "F2",
                    defaultName: activeSuite?.repo ?? activeRepo,
                    currentName: activeDisplay,
                    accent: activeSuite?.theme.inkVar
                  })
              }
            ]
          : []),
        ...(onCanvas && activeRepo !== "all"
          ? [
              {
                id: "ctx-desks",
                label: "Return Crew to Desks",
                onSelect: () => floorRef.current?.returnAllHome()
              }
            ]
          : []),
        {
          id: "ctx-spawn",
          label: "New agent…",
          icon: "plus",
          onSelect: () => setNewAgentOpen(true)
        },
        {
          id: "ctx-palette",
          label: "Command Palette",
          hint: "Ctrl+K",
          onSelect: () => setPaletteOpen(true)
        },
        { type: "separator" },
        {
          id: "ctx-server",
          label: "Server Connection...",
          onSelect: () => setConnectOpen(true)
        },
        {
          id: "ctx-settings",
          label: "Settings",
          onSelect: () => {
            setLayout("studio");
            setPage("settings");
          }
        }
      ]
    });
  };

  return { openAgentContextMenu, openHqContextMenu, openSuiteContextMenu, openWorkspaceContextMenu };
}
