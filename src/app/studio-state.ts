/* Everything the studio knows. The hooks run in this order because each one may use the ones above it. */

import { useState } from "react";
import type { ContextMenuState } from "../components/RfsContextMenu";
import { useSessionReplay } from "../engine/session-replay";
import { useAlertMemory } from "./alerts";
import { useConnection } from "./connection";
import { useDialogs } from "./dialogs";
import { useFleet } from "./fleet";
import { useFloorSignals } from "./floor-signals";
import { useThreadInspection } from "./inspection";
import { useNavigation } from "./navigation";
import { createNotices } from "./notices";
import { useRosterFilter } from "./roster-filter";
import { useServices, useServiceSync } from "./services";
import { useStudioModel } from "./studio-model";
import { useSwarm } from "./swarm";
import { useStudioTheme } from "./theme";
import { useThreadData } from "./thread-data";
import { transportEventHandler } from "./transport-events";
import { useTransportLink } from "./transport-link";
import { usePersistWorkspace, useSavedWorkspace, useWorkspace } from "./workspace";

export type StudioState = ReturnType<typeof useStudioState>;

/** Whether everything that a menu was opened for is still there, and still what its items say. */
function hasTarget(
  target: ContextMenuState["target"],
  { allAgents, selectedAgent, repoSuites }: ReturnType<typeof useStudioModel>,
  { tasks, facts, foundFacts }: ReturnType<typeof useWorkspace>
): boolean {
  const { agentId, recipientId, floor, task, factId } = target ?? {};
  return (!agentId || allAgents.some((agent) => agent.id === agentId))
    && (!recipientId || selectedAgent.id === recipientId)
    && (!floor || repoSuites.some((suite) => suite.suiteKey === floor.suiteKey && suite.theme.floorLabel === floor.label))
    && (!task || tasks.some((now) => now.id === task.id
      && (now.agentId ?? "") === (task.agentId ?? "") && Boolean(now.archived) === Boolean(task.archived)))
    && (!factId || (foundFacts ?? facts).some((fact) => fact.id === factId));
}

export function useStudioState() {
  const initialSaved = useSavedWorkspace();
  const [notices] = useState(createNotices);
  const nav = useNavigation();
  const theme = useStudioTheme();
  const dialogs = useDialogs();
  const roster = useRosterFilter();
  const workspace = useWorkspace(initialSaved);
  const threads = useThreadData(initialSaved);
  const link = useTransportLink();
  const floor = useFloorSignals();
  const alerts = useAlertMemory();
  const services = useServices(workspace.settings);
  const { hiveOnline } = services;
  const replay = useSessionReplay(hiveOnline, services.activeHiveUrl);
  const recordDvr = replay.record;

  const onEvent = transportEventHandler({ link, threads, workspace, nav, dialogs, notices, alerts, floor, replay });
  const connection = useConnection({ initialSaved, link, threads, workspace, services, nav, notices, onEvent });
  const { requestHiveSync } = useServiceSync({ services, workspace, link, notices, syncHiveSessions: replay.syncHiveSessions });
  const fleet = useFleet({ link, threads, workspace, alerts, notices, recordDvr });

  const model = useStudioModel({ link, threads, workspace, nav, fleet, services, replay });
  // Its items would still act on what is gone, such as a stop for a removed thread.
  if (dialogs.ctxMenu && !hasTarget(dialogs.ctxMenu.target, model, workspace)) dialogs.setCtxMenu(null);
  const inspection = useThreadInspection({ link, threads, nav, model });
  const swarm = useSwarm({ link, workspace, threads, model, floor, notices, hiveOnline, recordDvr });
  usePersistWorkspace(workspace, threads.agents, link.connStatus, link.transportRef);

  return {
    nav, theme, dialogs, roster, notices, workspace, threads, link, floor, services, replay,
    connection, requestHiveSync, fleet, model, inspection, swarm
  };
}
