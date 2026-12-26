/* The command palette and its commands. */

import { CommandPalette, type PaletteAction } from "../../components/Modals";
import { HQ_FLOOR_KEY, resolveFloorDisplayName } from "../../engine/suites";
import { formatShortAgentId } from "../../transport/t3code-adapter";
import type { WorldId } from "../../transport/types";
import type { ViewProps } from "./types";
import { skipWhileClosed } from "./while-closed";

const WORLDS: Array<{ id: WorldId; name: string }> = [
  { id: "studio", name: "Cyclorama Studio" },
  { id: "bridge", name: "Starbridge Deck" },
  { id: "bunker", name: "Broadcast Control" },
  { id: "loft", name: "Alabaster Loft" }
];

export const StudioPalette = skipWhileClosed(function StudioPalette({ studio, actions }: ViewProps) {
  const { layout, setLayout, setPage, activeRepo, setActiveRepo, setSelectedId } = studio.nav;
  const { isLight, changeTheme } = studio.theme;
  const { paletteOpen, setPaletteOpen, setNewAgentOpen, setConnectOpen, setDesignerOpen } = studio.dialogs;
  const { settings, worldId, setWorldId, soundOn, setSoundOn } = studio.workspace;
  const { connStatus, handleSearchServerThreads } = studio.link;
  const { pendingCount, prioritizedAgents, repoSuites } = studio.model;
  const { replay } = studio;
  const { sendAgentTurn, handleOpenSearchedThread, enterRepoSuite } = actions;
  // Built on every render so that each command acts on the page the user is on now.
  const paletteActions: PaletteAction[] = [
    ...[...prioritizedAgents]
      .slice(0, 60)
      .sort((a, b) => a.num - b.num)
      .map((a) => ({
        id: `focus-${a.id}`,
        tag: `[bay ${a.num}]`,
        label: `Focus ${a.name} (${formatShortAgentId(a.id)} · ${a.worktree})`,
        hint: "Agent",
        run: () => setSelectedId(a.id)
      })),
    { id: "p-floor", tag: "[view]", label: "Open the studio floor", hint: "Nav", run: () => { setLayout("studio"); setPage("floor"); } },
    { id: "p-wall", tag: "[wall]", label: "Open Mission control and floor activity", hint: "Nav", run: () => { setLayout("studio"); setPage("wall"); } },
    { id: "p-thread", tag: "[view]", label: "Open the thread timeline", hint: "Nav", run: () => { setLayout("studio"); setPage("thread"); } },
    { id: "p-preview", tag: "[preview]", label: "Open live preview", hint: "Nav", run: () => { setLayout("studio"); setPage("preview"); } },
    { id: "p-designer", tag: "[design]", label: "Edit the floor and crew in Designer", hint: "Modal", run: () => setDesignerOpen(true) },
    { id: "p-dvr", tag: "[dvr]", label: replay.open ? "Hide session replay" : "Open session replay", hint: "DVR", run: () => { setLayout("studio"); setPage("floor"); replay.toggleOpen(); } },
    { id: "p-pty", tag: "[view]", label: "Open terminals", hint: "Nav", run: () => { setLayout("studio"); setPage("pty"); } },
    { id: "p-diffs", tag: "[view]", label: "Review Git changes and diffs", hint: "Nav", run: () => { setLayout("studio"); setPage("diffs"); } },
    { id: "p-inbox", tag: "[gate]", label: `Open approvals (${pendingCount} pending)`, hint: "Nav", run: () => { setLayout("studio"); setPage("inbox"); } },
    { id: "p-routing", tag: "[orch]", label: "Set up model routing and fallbacks", hint: "Nav", run: () => { setLayout("studio"); setPage("routing"); } },
    { id: "p-tasks", tag: "[view]", label: "Open the task board", hint: "Nav", run: () => { setLayout("studio"); setPage("tasks"); } },
    { id: "p-memory", tag: "[view]", label: "Open Hive memory and project instructions", hint: "Nav", run: () => { setLayout("studio"); setPage("memory"); } },
    { id: "p-mcp", tag: "[view]", label: "Open MCP servers and schedules", hint: "Nav", run: () => { setLayout("studio"); setPage("mcp"); } },
    { id: "p-settings", tag: "[view]", label: "Open settings and saved servers", hint: "Nav", run: () => { setLayout("studio"); setPage("settings"); } },
    { id: "p-suite-hq", tag: "[suite]", label: `Open F1 ${resolveFloorDisplayName(HQ_FLOOR_KEY, settings.floorDisplayNames)} · All projects`, hint: activeRepo === "all" ? "Active" : "F1 HQ", run: () => { setActiveRepo("all"); setPage("floor"); } },
    ...repoSuites.map((s) => ({
      id: `suite-${s.suiteKey}`,
      tag: `[${s.theme.floorLabel}]`,
      label: `Open floor · ${s.displayName}`,
      hint: activeRepo === s.suiteKey || activeRepo === s.repo ? "Active" : s.theme.floorLabel,
      run: () => enterRepoSuite(s.suiteKey)
    })),
    { id: "p-spawn", tag: "[new]", label: "Spawn an agent and choose a worktree", hint: "Agent", run: () => setNewAgentOpen(true) },
    ...WORLDS.map((w) => ({
      id: `world-${w.id}`,
      tag: "[world]",
      label: `Change studio · ${w.name}`,
      hint: worldId === w.id ? "Active" : "World",
      run: () => { setLayout("studio"); setPage("floor"); setWorldId(w.id); }
    })),
    { id: "p-split", tag: "[layout]", label: `Switch to ${layout === "studio" ? "Split" : "Studio"} layout`, hint: "Layout", run: () => setLayout((l) => (l === "studio" ? "split" : "studio")) },
    { id: "p-theme", tag: "[theme]", label: `Switch to ${isLight ? "dark theme" : "light theme"}`, hint: "Theme", run: () => changeTheme(isLight ? "dark" : "light") },
    { id: "p-dir-kanban", tag: "[orch]", label: "Have the Director assign queued tasks", hint: "Kanban", run: () => { setSelectedId("ORCH-01"); void sendAgentTurn("ORCH-01", "triage kanban", { stayOnPage: true }); } },
    { id: "p-dir-sitrep", tag: "[orch]", label: "Ask the Director for a studio update", hint: "Floor", run: () => { setSelectedId("ORCH-01"); void sendAgentTurn("ORCH-01", "studio status standup", { stayOnPage: true }); } },
    { id: "p-sound", tag: "[audio]", label: soundOn ? "Mute studio sounds" : "Enable studio sounds", hint: "Audio", run: () => setSoundOn((s) => !s) },
    { id: "p-connect", tag: "[rpc]", label: "Connect to a T3 Code server", hint: "Server", run: () => setConnectOpen(true) }
  ];

  return (
    <CommandPalette
      open={paletteOpen}
      actions={paletteActions}
      onSearchServerThreads={connStatus === "connected" ? handleSearchServerThreads : undefined}
      onOpenSearchedThread={handleOpenSearchedThread}
      onClose={() => setPaletteOpen(false)}
    />
  );
}, (dialogs) => dialogs.paletteOpen);
