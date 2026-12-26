/* What Stage Floor saves on this device: settings, tasks, facts, rules, model tiers and schedules. */

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AutomationItem,
  BlackboardFact,
  ConnectionStatus,
  FloorAgent,
  KanbanTask,
  McpServerItem,
  ProviderQuota,
  RoleTier,
  StageTransport,
  StudioSettings,
  WorldId
} from "../transport/types";
import {
  INITIAL_AGENTS,
  INITIAL_AUTOMATIONS,
  INITIAL_FACTS,
  INITIAL_MCPS,
  INITIAL_PROVIDERS,
  INITIAL_TASKS,
  INITIAL_TIERS
} from "../transport/mock-adapter";
import { DEFAULT_SETTINGS, loadPersistedWorkspace, savePersistedWorkspace } from "../engine/persistence";
import { sameItems } from "./same";
import { newerFact } from "./still";

export type SavedWorkspace = ReturnType<typeof loadPersistedWorkspace>;
export type Workspace = ReturnType<typeof useWorkspace>;

export const BASE_AGENT_IDS = new Set(INITIAL_AGENTS.map((a) => a.id));

/** What was saved when the app started. */
export function useSavedWorkspace(): SavedWorkspace {
  const persistedRef = useRef<SavedWorkspace | undefined>(undefined);
  if (persistedRef.current === undefined) {
    persistedRef.current = loadPersistedWorkspace();
  }
  return persistedRef.current;
}

export function useWorkspace(initialSaved: SavedWorkspace) {
  const [settings, setSettings] = useState<StudioSettings>(() => initialSaved?.settings ?? DEFAULT_SETTINGS);
  const [worldId, setWorldId] = useState<WorldId>(() => initialSaved?.settings?.defaultWorldId ?? "studio");
  const [soundOn, setSoundOn] = useState(() => initialSaved?.settings?.soundCuesEnabled ?? false);
  const [composerWt, setComposerWt] = useState(() => initialSaved?.settings?.defaultWorktreeIsolated ?? true);
  const [providers, setProviders] = useState<ProviderQuota[]>(() => initialSaved?.providers ?? INITIAL_PROVIDERS);
  const [tiers, setTiers] = useState<RoleTier[]>(() => initialSaved?.tiers ?? INITIAL_TIERS);
  const [tasks, setTasks] = useState<KanbanTask[]>(() => initialSaved?.tasks ?? INITIAL_TASKS);
  const [facts, setFacts] = useState<BlackboardFact[]>(() => initialSaved?.facts ?? INITIAL_FACTS);
  // What a search in Hive found. The list of facts has only the newest ones.
  const [foundFacts, setFoundFacts] = useState<BlackboardFact[] | null>(null);
  // The newest version of every fact that Hive has sent. An answer that was asked for earlier can still bring an older one.
  const [factVersions] = useState(() => new Map<string, BlackboardFact>());
  const newestFacts = useCallback((list: BlackboardFact[]) => list.map((fact) => {
    const newest = newerFact(factVersions.get(fact.id), fact);
    if (newest.updatedAt) factVersions.set(fact.id, newest);
    return newest;
  }), [factVersions]);
  const showFoundFacts = useCallback((found: BlackboardFact[] | null) => {
    setFoundFacts(found && newestFacts(found));
    if (found) setFacts((prev) => {
      const next = newestFacts(prev);
      return sameItems(prev, next) ? prev : next;
    });
  }, [newestFacts]);
  const [projectRules, setProjectRules] = useState<Record<string, string>>(() => initialSaved?.projectRules ?? {});
  const [mcps, setMcps] = useState<McpServerItem[]>(() => initialSaved?.mcps ?? INITIAL_MCPS);
  const [automations, setAutomations] = useState<AutomationItem[]>(() => initialSaved?.automations ?? INITIAL_AUTOMATIONS);
  // Server events read these outside of a render.
  const desktopGateNotificationsRef = useRef(settings.desktopGateNotifications);
  desktopGateNotificationsRef.current = settings.desktopGateNotifications;
  const customAppearancesRef = useRef(settings.customAppearances ?? {});
  customAppearancesRef.current = settings.customAppearances ?? {};

  return {
    settings, setSettings,
    worldId, setWorldId,
    soundOn, setSoundOn,
    composerWt, setComposerWt,
    providers, setProviders,
    tiers, setTiers,
    tasks, setTasks,
    facts, setFacts,
    foundFacts, showFoundFacts, factVersions, newestFacts,
    projectRules, setProjectRules,
    mcps, setMcps,
    automations, setAutomations,
    desktopGateNotificationsRef, customAppearancesRef
  };
}

/** Saves after every change. Live T3 Code threads and the live model catalog never enter the offline sandbox. */
export function usePersistWorkspace(
  { tasks, facts, projectRules, providers, tiers, mcps, automations, settings }: Workspace,
  agents: FloorAgent[],
  connStatus: ConnectionStatus,
  transportRef: React.RefObject<StageTransport>
): void {
  const hadHereRef = useRef(new Set<string>());
  useEffect(() => {
    // Another tab saves here too. Keep its items that still wait for Hive, unless this tab had them and removed them.
    const withWaiting = <T extends { id: string; unsentTo?: string }>(mine: T[], saved: T[] = []): T[] => {
      for (const item of mine) hadHereRef.current.add(item.id);
      return [...mine, ...saved.filter(item => item.unsentTo && !hadHereRef.current.has(item.id))];
    };
    const isLiveTransport = transportRef.current.mode === "t3code" || connStatus === "connected" || connStatus === "connecting";
    const prior = loadPersistedWorkspace();
    const spawnedAgents = isLiveTransport
      ? (prior?.spawnedAgents ?? [])
      : agents.filter((a) => !BASE_AGENT_IDS.has(a.id));
    savePersistedWorkspace({
      tasks: withWaiting(tasks, prior?.tasks),
      facts: withWaiting(facts, prior?.facts),
      projectRules,
      providers: isLiveTransport ? (prior?.providers ?? INITIAL_PROVIDERS) : providers,
      tiers: isLiveTransport ? (prior?.tiers ?? INITIAL_TIERS) : tiers,
      mcps,
      automations,
      spawnedAgents,
      settings
    });
  }, [tasks, facts, projectRules, providers, tiers, mcps, automations, agents, settings, connStatus, transportRef]);
}
