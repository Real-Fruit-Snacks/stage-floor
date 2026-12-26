/* Everything the studio knows. The hooks run in this order because each one may use the ones above it. */

import { useState } from "react";
import type { DestructiveRequest } from "../components/Modals";
import { useSessionReplay } from "../engine/session-replay";
import { useAlertMemory } from "./alerts";
import { useConnection } from "./connection";
import { useDialogs, type MenuRequest } from "./dialogs";
import { useFleet } from "./fleet";
import { useFloorSignals } from "./floor-signals";
import { useThreadInspection } from "./inspection";
import { useNavigation } from "./navigation";
import { createNotices } from "./notices";
import { useRosterFilter } from "./roster-filter";
import { useServices, useServiceSync } from "./services";
import { useStableActions } from "./stable-actions";
import { unchanged } from "./still";
import { useStudioModel } from "./studio-model";
import { useSwarm } from "./swarm";
import { useStudioTheme } from "./theme";
import { useThreadData } from "./thread-data";
import { transportEventHandler } from "./transport-events";
import { useTransportLink } from "./transport-link";
import { usePersistWorkspace, useSavedWorkspace, useWorkspace } from "./workspace";

export type StudioState = ReturnType<typeof useStudioState>;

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
  const now = { model, workspace, nav, roster, link, services, threads };
  const { ctxMenu, destructive } = dialogs;
  if (ctxMenu && !unchanged(ctxMenu.uses(now), ctxMenu.before)) dialogs.setCtxMenu(null);
  // The question stays, so that a key or a click on its way lands in it. It only says that it is out of date.
  if (destructive?.uses && !unchanged(destructive.uses(now), destructive.before)) {
    dialogs.setDestructive({ ...destructive, uses: null, outdated: true });
  }
  const open = useStableActions({
    setCtxMenu: (menu: MenuRequest | null) => dialogs.setCtxMenu(menu && { ...menu, before: menu.uses(now) }),
    setDestructive: (request: DestructiveRequest | null) =>
      dialogs.setDestructive(request && { ...request, before: request.uses?.(now) ?? [] })
  });
  const inspection = useThreadInspection({ link, threads, nav, model });
  const swarm = useSwarm({ link, workspace, threads, model, floor, notices, hiveOnline, recordDvr });
  usePersistWorkspace(workspace, threads.agents, link.connStatus, link.transportRef);

  return {
    nav, theme, dialogs: { ...dialogs, ...open }, roster, notices, workspace, threads, link, floor, services, replay,
    connection, requestHiveSync, fleet, model, inspection, swarm
  };
}
