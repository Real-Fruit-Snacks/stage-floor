/* The local services: the desktop app's T3 Code and Hive, and the shared Hive's tasks, facts and sessions. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StudioSettings } from "../transport/types";
import {
  DEFAULT_CLI_CONFIGS,
  explainHiveRefusal,
  fetchHiveConfigs,
  fetchHiveSnapshot,
  hiveCreateTask,
  hivePinFact,
  keepUnsent,
  setActiveHiveUrl,
  subscribeHive,
  type HiveCliConfig,
  type HiveCronRun,
  type HiveHandoff
} from "../transport/hive-client";
import { getDesktopBackendStatus, listenDesktopEvents, type DesktopBackendStatus } from "../engine/desktop-bridge";
import type { useSessionReplay } from "../engine/session-replay";
import { hiveEndpoint, localDefaults } from "../engine/startup";
import type { Notices } from "./notices";
import { newerFact } from "./still";
import type { TransportLink } from "./transport-link";
import type { Workspace } from "./workspace";

export type Services = ReturnType<typeof useServices>;

export function useServices(settings: StudioSettings) {
  const localLauncher = import.meta.env.VITE_STAGEFLOOR_LOCAL_SESSION === "1" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const launcherPorts = useMemo(() => localLauncher ? {
    t3Port: Number(import.meta.env.VITE_STAGEFLOOR_T3_PORT),
    hivePort: Number(import.meta.env.VITE_STAGEFLOOR_HIVE_PORT)
  } : null, [localLauncher]);
  const [servicesReady, setServicesReady] = useState(false);
  const [syncedHive, setSyncedHive] = useState<string | null>(null);
  const [hiveRefresh, setHiveRefresh] = useState(0);
  const [hiveProblem, setHiveProblem] = useState<string | null>(null);
  const [hiveDbPath, setHiveDbPath] = useState<string | undefined>(undefined);
  const [hiveHandoffs, setHiveHandoffs] = useState<HiveHandoff[]>([]);
  const [hiveCronRuns, setHiveCronRuns] = useState<HiveCronRun[]>([]);
  const [hiveCliConfigs, setHiveCliConfigs] = useState<HiveCliConfig[]>(DEFAULT_CLI_CONFIGS);
  const [desktopBackends, setDesktopBackends] = useState<DesktopBackendStatus | null>(null);
  const localSettings = useMemo(
    () => localDefaults(settings, desktopBackends?.isDesktop ? desktopBackends : launcherPorts),
    [settings, desktopBackends, launcherPorts]
  );
  const activeHiveUrl = servicesReady
    ? hiveEndpoint(localSettings, localLauncher || !!desktopBackends?.hiveRunning)
    : null;
  const hiveOnline = !!activeHiveUrl && syncedHive === activeHiveUrl;
  // Where new tasks and facts belong. In the desktop app that is local Hive even while it is down.
  const sharedHiveUrl = hiveEndpoint(localSettings, localLauncher || !!desktopBackends?.isDesktop) ?? undefined;

  return {
    localLauncher, launcherPorts, localSettings,
    servicesReady, setServicesReady,
    desktopBackends, setDesktopBackends,
    activeHiveUrl, hiveOnline, sharedHiveUrl,
    setSyncedHive,
    hiveRefresh, setHiveRefresh,
    hiveProblem, setHiveProblem,
    hiveDbPath, setHiveDbPath,
    hiveHandoffs, setHiveHandoffs,
    hiveCronRuns, setHiveCronRuns,
    hiveCliConfigs, setHiveCliConfigs
  };
}

/** Follows the desktop services and Hive, and sends what was added while Hive was away. */
export function useServiceSync({ services, workspace, link, notices, syncHiveSessions }: {
  services: Services;
  workspace: Workspace;
  link: TransportLink;
  notices: Notices;
  syncHiveSessions: ReturnType<typeof useSessionReplay>["syncHiveSessions"];
}) {
  const {
    activeHiveUrl, hiveOnline, hiveRefresh, setHiveRefresh, setDesktopBackends, setSyncedHive, setHiveProblem,
    setHiveDbPath, setHiveHandoffs, setHiveCronRuns, setHiveCliConfigs
  } = services;
  const { settings, setSettings, tasks, setTasks, facts, setFacts, factVersions, setProjectRules } = workspace;
  const { connStatusRef } = link;
  const { showToast } = notices;

  // Does nothing in a browser. The desktop app asks when its window opens and when Hive drops the connection.
  const refreshDesktopBackends = useCallback(() => {
    void getDesktopBackendStatus().then(status => { if (status) setDesktopBackends(status); });
  }, [setDesktopBackends]);
  useEffect(() => {
    window.addEventListener("focus", refreshDesktopBackends);
    return () => window.removeEventListener("focus", refreshDesktopBackends);
  }, [refreshDesktopBackends]);

  const requestHiveSync = () => {
    setSettings(prev => ({ ...prev, syncHive: true }));
    setHiveRefresh(n => n + 1);
  };

  useEffect(() => {
    // Keep one subscription per confirmed endpoint. Invalidate pending
    // responses before changing URL, disconnecting or returning to Sandbox.
    setSyncedHive(null);
    setHiveProblem(null);
    setHiveDbPath(undefined);
    syncHiveSessions(false, []);
    setHiveCliConfigs(DEFAULT_CLI_CONFIGS);
    if (!activeHiveUrl) return;
    const targetUrl = setActiveHiveUrl(activeHiveUrl, settings.hiveToken);
    factVersions.clear();
    let unsubscribe: (() => void) | null = null;
    let reopen: number | undefined;
    let alive = true;
    let live = false;
    let explained = false;
    let sequence = 0;

    // Also waits for a Hive that is not there yet.
    const follow = () => {
      unsubscribe ??= subscribeHive(() => { void sync(false); }, targetUrl, refused => {
        // A connection can also end while Hive runs on, so ask once before calling it offline.
        if (live || refused && !explained) void sync(false);
      });
    };
    const sync = async (notify: boolean) => {
      const request = ++sequence;
      const snap = await fetchHiveSnapshot(targetUrl);
      if (!alive) return;
      for (const fact of snap?.facts ?? []) {
        if (fact.updatedAt) factVersions.set(fact.id, newerFact(factVersions.get(fact.id), fact));
      }
      if (sequence !== request) return;
      if (!snap) {
        const dropped = live;
        live = false;
        setSyncedHive(null);
        const problem = await explainHiveRefusal(targetUrl);
        if (!alive || sequence !== request) return;
        explained = !!problem;
        setHiveProblem(problem && `${problem.title} ${problem.fix}`);
        if (problem) showToast(`[!] ${problem.title} Settings shows what to change.`);
        else if (notify) showToast(`[!] Hive is unavailable at ${targetUrl}. Check the address and that Hive is running.`);
        else if (dropped) showToast("[!] Hive stopped answering. New tasks and facts are sent when it returns. Other changes can be lost.");
        if (dropped) refreshDesktopBackends();
        if (unsubscribe) {
          // This connection only reports changes. A new one starts with a message, which asks Hive again.
          unsubscribe();
          unsubscribe = null;
          reopen = window.setTimeout(follow, 3000);
        } else follow();
        return;
      }
      live = true;
      explained = false;
      setSyncedHive(targetUrl);
      setHiveProblem(null);
      setHiveDbPath(snap.dbPath);
      if (connStatusRef.current === "connected" || snap.facts.length > 0) {
        setFacts(prev => keepUnsent(prev, snap.facts));
      }
      if (connStatusRef.current === "connected" || snap.tasks.length > 0) {
        setTasks(prev => keepUnsent(prev, snap.tasks));
      }
      if (snap.projectRules && Object.keys(snap.projectRules).length > 0) {
        setProjectRules((prev) => ({ ...prev, ...snap.projectRules }));
      }
      syncHiveSessions(!!snap.dvrSupported, snap.dvrSupported ? snap.dvrSessions : undefined);
      setHiveHandoffs(snap.handoffs);
      setHiveCronRuns(snap.cronRuns);
      if (notify) showToast(`[ok] Synced ${snap.facts.length} facts and ${snap.tasks.length} tasks from Hive.`);
      follow();
      const cfgs = await fetchHiveConfigs(targetUrl);
      if (alive && sequence === request && cfgs?.configs?.length) setHiveCliConfigs(cfgs.configs);
    };

    void sync(hiveRefresh > 0);
    return () => {
      alive = false;
      window.clearTimeout(reopen);
      unsubscribe?.();
    };
  }, [
    activeHiveUrl, settings.hiveToken, hiveRefresh, syncHiveSessions, refreshDesktopBackends, connStatusRef, showToast,
    setSyncedHive, setHiveProblem, setHiveDbPath, setHiveHandoffs, setHiveCronRuns, setHiveCliConfigs, setTasks, setFacts, factVersions, setProjectRules
  ]);

  // Send new tasks and facts once their Hive is there. One that fails is tried again after the next change or reconnect.
  const sentRef = useRef(new Set<string>());
  useEffect(() => {
    if (!hiveOnline) return;
    const send = <T extends { id: string; unsentTo?: string }>(
      items: T[], create: (item: T) => Promise<unknown>, update: React.Dispatch<React.SetStateAction<T[]>>
    ) => {
      for (const item of items) {
        if (item.unsentTo !== activeHiveUrl || sentRef.current.has(item.id)) continue;
        sentRef.current.add(item.id);
        void create(item).then(stored => {
          if (stored) update(prev => prev.map(entry => entry.id === item.id ? { ...entry, unsentTo: undefined } : entry));
          else sentRef.current.delete(item.id);
        });
      }
    };
    send(tasks, task => hiveCreateTask(task), setTasks);
    send(facts, fact => hivePinFact(fact), setFacts);
  }, [hiveOnline, activeHiveUrl, tasks, facts, setTasks, setFacts]);

  // Desktop Tauri v2 bridge: headless backend supervisor status updates
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let disposed = false;
    void listenDesktopEvents({
      onBackendsUpdated: (st) => {
        setDesktopBackends(st);
      }
    }).then((unlisten) => {
      if (disposed) {
        unlisten();
      } else {
        cleanup = unlisten;
      }
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [setDesktopBackends]);

  return { requestHiveSync };
}
