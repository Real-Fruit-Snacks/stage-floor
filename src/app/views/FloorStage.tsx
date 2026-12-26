/* The building directory, or the project floor the user is on. Both layouts show it. */

import { memo } from "react";
import { BuildingDirectoryView } from "../../components/BuildingDirectoryView";
import { StudioFloorCanvas } from "../../components/StudioFloorCanvas";
import { resolveFloorDisplayName } from "../../engine/suites";
import { useSame } from "../same";
import { useStableActions } from "../stable-actions";
import type { ViewProps } from "./types";

const Directory = memo(BuildingDirectoryView);
const Floor = memo(StudioFloorCanvas);

export function FloorStage({ studio, actions }: ViewProps) {
  const { setLayout, setPage, activeRepo, setActiveRepo, selectedId, setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { setConnectOpen, setDesignerOpen } = studio.dialogs;
  const { showToast, pushTicker } = studio.notices;
  const { settings, soundOn } = studio.workspace;
  const { fleetRef } = studio.link;
  const { floorRef, agentTelemetry } = studio.floor;
  const {
    visibleAgents, visibleGates, pendingCount, pendingQuestionAgentIds, connectedHosts, repoSuites, pinnedRepoSet,
    archivedFloorItems, hqDisplayName, activeSuiteSummary, activeFloorLayout, effectiveWorldId, floorAgents,
    otherRepoGateCount
  } = studio.model;
  const { replay } = studio;
  const {
    handleResolveGate, handleTogglePinFloor, handleArchiveFloor, handleRequestDeleteFloor, enterRepoSuite,
    openAgentContextMenu, openSuiteContextMenu, openWorkspaceContextMenu
  } = actions;

  const suiteTheme = useSame(activeSuiteSummary?.theme, (a, b) => a?.repo === b?.repo && a?.floorNum === b?.floorNum);
  const activeFloorKey = activeSuiteSummary?.projectId ?? activeRepo;
  const on = useStableActions({
    openConnectHost: () => setConnectOpen(true),
    disconnectHost: (hostId: string) => {
      fleetRef.current?.disconnectHost(hostId);
      showToast("[ok] disconnected secondary host from Fleet Mesh");
    },
    openInbox: () => {
      setLayout("studio");
      setPage("inbox");
    },
    openDesigner: () => setDesignerOpen(true),
    goToHq: () => setActiveRepo("all"),
    togglePinFloor: (idOrRepo: string) => void handleTogglePinFloor(idOrRepo),
    restoreFloor: (idOrRepo: string) => void handleArchiveFloor(idOrRepo, false),
    togglePinActiveFloor: () => void handleTogglePinFloor(activeFloorKey),
    archiveActiveFloor: () => void handleArchiveFloor(activeFloorKey, true),
    deleteActiveFloor: () =>
      handleRequestDeleteFloor(
        activeFloorKey,
        activeSuiteSummary?.displayName ?? resolveFloorDisplayName(activeRepo, settings.floorDisplayNames)
      ),
    openSuiteMenu: (at: { clientX: number; clientY: number }, repo: string) => openSuiteContextMenu(at, repo, false),
    openFloorMenu: (at: React.MouseEvent) => openWorkspaceContextMenu(at, true)
  });

  return (
    <>
      {activeRepo === "all" ? (
        <Directory
          suites={repoSuites}
          archivedFloors={archivedFloorItems}
          pinnedRepos={pinnedRepoSet}
          agents={visibleAgents}
          selectedId={selectedId}
          pendingGateCount={pendingCount}
          pendingQuestionAgentIds={pendingQuestionAgentIds}
          worldId={effectiveWorldId}
          isLight={isLight}
          hqDisplayName={hqDisplayName}
          connectedHosts={connectedHosts}
          onOpenConnectHost={on.openConnectHost}
          onDisconnectHost={on.disconnectHost}
          onEnterSuite={enterRepoSuite}
          onSelectAgent={setSelectedId}
          onOpenInbox={on.openInbox}
          onTogglePinFloor={on.togglePinFloor}
          onRestoreFloor={on.restoreFloor}
          onDeleteFloor={handleRequestDeleteFloor}
          onContextSuite={on.openSuiteMenu}
          onContextAgent={openAgentContextMenu}
        />
      ) : (
        <Floor
          ref={floorRef}
          agents={floorAgents}
          pendingGates={visibleGates}
          selectedId={selectedId}
          activeRepo={activeRepo}
          suiteTheme={suiteTheme}
          suiteDisplayName={activeSuiteSummary?.displayName}
          hqDisplayName={hqDisplayName}
          suiteOpenTasks={activeSuiteSummary?.openTasks}
          suiteBranch={activeSuiteSummary?.primaryBranch}
          otherRepoGateCount={otherRepoGateCount}
          worldId={effectiveWorldId}
          isLight={isLight}
          soundOn={soundOn}
          agentTelemetry={agentTelemetry}
          floorLayout={activeFloorLayout}
          dvrOpen={replay.open}
          dvrReplayMode={replay.replayMode}
          onToggleDvr={replay.toggleOpen}
          onOpenDesigner={on.openDesigner}
          onSelectAgent={setSelectedId}
          onSwitchToHq={on.goToHq}
          suitePinned={pinnedRepoSet.has(activeFloorKey)}
          onTogglePinSuite={on.togglePinActiveFloor}
          onArchiveSuite={on.archiveActiveFloor}
          onDeleteSuite={on.deleteActiveFloor}
          onResolveGate={handleResolveGate}
          onOpenInbox={on.openInbox}
          onFloorEvent={pushTicker}
          onToast={showToast}
          onContextAgent={openAgentContextMenu}
          onContextFloor={on.openFloorMenu}
        />
      )}
    </>
  );
}
