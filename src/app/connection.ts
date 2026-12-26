/* Connects to a T3 Code server or to the offline sandbox, and moves the studio from one to the other. */

import { useEffect } from "react";
import type { ServerProfile, StageTransport, TransportEvent } from "../transport/types";
import {
  DEFAULT_MODEL_CATALOG,
  INITIAL_AGENTS,
  INITIAL_AUTOMATIONS,
  INITIAL_CHECKPOINTS,
  INITIAL_FACTS,
  INITIAL_GATES,
  INITIAL_MCPS,
  INITIAL_PROVIDERS,
  INITIAL_QUESTIONS,
  INITIAL_TASKS,
  INITIAL_TIERS,
  INITIAL_TURNS,
  MockTransport
} from "../transport/mock-adapter";
import { probeT3Server, T3CodeTransport } from "../transport/t3code-adapter";
import { ensureDesktopBackends, getDesktopBackendStatus, hiveServiceProblem } from "../engine/desktop-bridge";
import { clearPersistedWorkspace, DEFAULT_SETTINGS } from "../engine/persistence";
import { localDefaults, reconnectEnabled, startupProfile } from "../engine/startup";
import type { Navigation } from "./navigation";
import type { Notices } from "./notices";
import type { Services } from "./services";
import type { ThreadData } from "./thread-data";
import type { TransportLink } from "./transport-link";
import type { SavedWorkspace, Workspace } from "./workspace";

export type Connection = ReturnType<typeof useConnection>;

export function useConnection({ initialSaved, link, threads, workspace, services, nav, notices, onEvent }: {
  initialSaved: SavedWorkspace;
  link: TransportLink;
  threads: ThreadData;
  workspace: Workspace;
  services: Services;
  nav: Navigation;
  notices: Notices;
  onEvent: (ev: TransportEvent) => void;
}) {
  const { setActiveProfile, setLastServerUrl, fleetRef, transportRef, transportUnsubRef, userSwitchedTransportRef } = link;
  const {
    setAgents, setRemovedSandboxFloors, setGates, setQuestions, setTurns, setCheckpoints, setHydratingThreadId,
    setDiffsByAgent, setLoadingDiffAgentId, setVcsStatusByAgent, setVcsBranchesByAgent, setHasMoreHistoryByThread,
    setFamilyByThread, setLoadingFamilyThreadId, setModelCatalog, setLiveTools, setLiveProjects, setLiveAutomations,
    familyReqGenRef, vcsReqGenRef
  } = threads;
  const {
    setSettings, setWorldId, setSoundOn, setComposerWt, setProviders, setTiers, setTasks, setFacts, setProjectRules,
    setMcps, setAutomations
  } = workspace;
  const { localSettings, localLauncher, launcherPorts, setDesktopBackends, setServicesReady } = services;
  const { setSelectedId, setActiveRepo } = nav;
  const { showToast } = notices;

  // Always leaves the previous connection before it listens to the next one
  const wireTransport = (t: StageTransport) => {
    transportUnsubRef.current?.();
    transportUnsubRef.current = null;
    transportRef.current.disconnect();
    transportRef.current = t;
    familyReqGenRef.current += 1;
    vcsReqGenRef.current += 1;
    setFamilyByThread({});
    setVcsStatusByAgent({});
    setVcsBranchesByAgent({});
    setHasMoreHistoryByThread({});
    setLoadingFamilyThreadId(null);
    const unsub = t.onEvent(onEvent);
    transportUnsubRef.current = unsub;
    return unsub;
  };

  useEffect(() => {
    let cancelled = false;
    const unsub = wireTransport(new MockTransport());
    transportRef.current.connect("demo://local").catch(() => {});

    // The browser demo starts without probing loopback or any external host.
    void (async () => {
      const saved = initialSaved?.settings ?? DEFAULT_SETTINGS;
      let native = await getDesktopBackendStatus();
      if (cancelled) return;
      if (native?.isDesktop && reconnectEnabled(saved) && !userSwitchedTransportRef.current) {
        native = await ensureDesktopBackends(false) ?? native;
        if (cancelled) return;
        const problem = ["needs-token", "port-in-use"].includes(native.hiveSource) && hiveServiceProblem(native);
        if (problem) showToast(`[!] ${problem.title} Settings shows what to change.`);
      }
      if (native) setDesktopBackends(native);
      setServicesReady(true);
      const defaults = localDefaults(saved, native?.isDesktop ? native : launcherPorts);
      const local = defaults.serverProfiles.find(entry => entry.id === "local");
      if (local && !userSwitchedTransportRef.current) setLastServerUrl(local.url);
      const profile = startupProfile(defaults, localLauncher || !!native?.isDesktop);
      if (!profile || userSwitchedTransportRef.current) return;
      const probe = await probeT3Server(profile.url);
      if (cancelled || userSwitchedTransportRef.current || !probe.reachable || (probe.requiresAuth && !profile.token)) return;
      setActiveProfile(profile.id);
      await connectLiveServer(profile.url, profile.token, true);
    })();

    return () => {
      cancelled = true;
      unsub();
      transportUnsubRef.current?.();
      transportUnsubRef.current = null;
      transportRef.current.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connects once, when the app starts
  }, []);

  const connectLiveServer = async (url: string, token?: string, silent = false) => {
    if (!silent) userSwitchedTransportRef.current = true;
    setLastServerUrl(url);
    const live = new T3CodeTransport();
    wireTransport(live);
    try {
      await live.connect(url, token);
      if (transportRef.current !== live) return;
      setSettings((prev) => ({ ...prev, lastConnectedUrl: url, offlineStartup: false }));
      const matched = localSettings.serverProfiles.find((p) => p.url === url);
      if (matched) setActiveProfile(matched.id);
      if (!silent) showToast(`[ok] connected to t3code at ${url}`);
    } catch {
      if (transportRef.current === live && !silent) showToast(`[x] could not reach ${url} — check t3code server or stay in Sandbox`);
    }
  };

  const switchToDemo = () => {
    userSwitchedTransportRef.current = true;
    setActiveProfile("demo");
    fleetRef.current?.disconnectAll();
    setSettings(prev => ({ ...prev, offlineStartup: true, syncHive: false }));
    const mock = new MockTransport();
    wireTransport(mock);
    mock.connect("demo://local").catch(() => {});
    setRemovedSandboxFloors([]);
    setAgents(INITIAL_AGENTS);
    setGates(INITIAL_GATES);
    setQuestions(INITIAL_QUESTIONS);
    setTurns(INITIAL_TURNS);
    setCheckpoints(INITIAL_CHECKPOINTS);
    setHydratingThreadId(null);
    setDiffsByAgent({});
    setLoadingDiffAgentId(null);
    setProviders(INITIAL_PROVIDERS);
    setModelCatalog(DEFAULT_MODEL_CATALOG);
    setTasks((prev) => (prev.length === 0 ? INITIAL_TASKS : prev));
    setFacts((prev) => (prev.length === 0 ? INITIAL_FACTS : prev));
    setLiveTools(null);
    setLiveProjects([]);
    setLiveAutomations(null);
    setSelectedId(null);
    setActiveRepo("all");
    showToast("[ok] Using the offline sandbox.");
  };

  const handleSelectProfile = (prof: ServerProfile) => {
    setActiveProfile(prof.id);
    if (prof.id === "demo") switchToDemo();
    else void connectLiveServer(prof.url, prof.token);
  };

  const resetDemoWorkspace = () => {
    switchToDemo();
    clearPersistedWorkspace();
    setSettings({ ...DEFAULT_SETTINGS, syncHive: false, offlineStartup: true });
    setWorldId(DEFAULT_SETTINGS.defaultWorldId);
    setSoundOn(DEFAULT_SETTINGS.soundCuesEnabled);
    setComposerWt(DEFAULT_SETTINGS.defaultWorktreeIsolated);
    setRemovedSandboxFloors([]);
    setAgents(INITIAL_AGENTS);
    setSelectedId(null);
    setActiveRepo("all");
    setProviders(INITIAL_PROVIDERS);
    setTiers(INITIAL_TIERS);
    setTasks(INITIAL_TASKS);
    setFacts(INITIAL_FACTS);
    setProjectRules({});
    setMcps(INITIAL_MCPS);
    setAutomations(INITIAL_AUTOMATIONS);
    setGates(INITIAL_GATES);
    setQuestions(INITIAL_QUESTIONS);
    setTurns(INITIAL_TURNS);
    setCheckpoints(INITIAL_CHECKPOINTS);
    setHydratingThreadId(null);
    setDiffsByAgent({});
    setLoadingDiffAgentId(null);
    showToast("[ok] workspace reset to studio defaults");
  };

  return { connectLiveServer, switchToDemo, handleSelectProfile, resetDemoWorkspace };
}
