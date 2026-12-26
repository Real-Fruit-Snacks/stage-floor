/* The building directory, or the project floor the user is on. Both layouts show it. */

import { BuildingDirectoryView } from "../../components/BuildingDirectoryView";
import { StudioFloorCanvas } from "../../components/StudioFloorCanvas";
import { resolveFloorDisplayName } from "../../engine/suites";
import type { ViewProps } from "./types";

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

  return (
    <>
      {activeRepo === "all" ? (
        <BuildingDirectoryView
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
          onOpenConnectHost={() => setConnectOpen(true)}
          onDisconnectHost={(hid) => {
            fleetRef.current?.disconnectHost(hid);
            showToast("[ok] disconnected secondary host from Fleet Mesh");
          }}
          onEnterSuite={enterRepoSuite}
          onSelectAgent={setSelectedId}
          onOpenInbox={() => {
            setLayout("studio");
            setPage("inbox");
          }}
          onTogglePinFloor={(idOrRepo) => void handleTogglePinFloor(idOrRepo)}
          onRestoreFloor={(idOrRepo) => void handleArchiveFloor(idOrRepo, false)}
          onDeleteFloor={handleRequestDeleteFloor}
          onContextSuite={(e, repo) => openSuiteContextMenu(e, repo, false)}
          onContextAgent={openAgentContextMenu}
        />
      ) : (
        <StudioFloorCanvas
          ref={floorRef}
          agents={floorAgents}
          pendingGates={visibleGates}
          selectedId={selectedId}
          activeRepo={activeRepo}
          suiteTheme={activeSuiteSummary?.theme}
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
          onOpenDesigner={() => setDesignerOpen(true)}
          onSelectAgent={setSelectedId}
          onSwitchToHq={() => setActiveRepo("all")}
          suitePinned={pinnedRepoSet.has(activeSuiteSummary?.projectId ?? activeRepo)}
          onTogglePinSuite={() => void handleTogglePinFloor(activeSuiteSummary?.projectId ?? activeRepo)}
          onArchiveSuite={() => void handleArchiveFloor(activeSuiteSummary?.projectId ?? activeRepo, true)}
          onDeleteSuite={() =>
            handleRequestDeleteFloor(
              activeSuiteSummary?.projectId ?? activeRepo,
              activeSuiteSummary?.displayName ?? resolveFloorDisplayName(activeRepo, settings.floorDisplayNames)
            )
          }
          onResolveGate={(id, d, always) => handleResolveGate(id, d, always)}
          onOpenInbox={() => {
            setLayout("studio");
            setPage("inbox");
          }}
          onFloorEvent={pushTicker}
          onToast={showToast}
          onContextAgent={openAgentContextMenu}
          onContextFloor={(e) => openWorkspaceContextMenu(e, true)}
        />
      )}
    </>
  );
}
