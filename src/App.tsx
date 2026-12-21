import { ActionLabel } from "./components/ActionLabel";
import { flushSync } from "react-dom";
import { StudioHeader } from "./components/StudioHeader";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  AgentAppearance,
  AgentDiffSnapshot,
  AutomationItem,
  BlackboardFact,
  Checkpoint,
  ConnectionStatus,
  DvrEvent,
  DvrSessionSummary,
  FloorAgent,
  FloorLayoutOverride,
  ApprovalGate,
  HostConnectionInfo,
  InteractionMode,
  KanbanTask,
  LiveToolInventory,
  McpServerItem,
  ModelOption,
  PendingQuestionRequest,
  PermissionMode,
  PreviewViewportPreset,
  ProviderQuota,
  RoleTier,
  ServerProfile,
  SkyMode,
  StageTransport,
  StudioProjectSummary,
  StudioSettings,
  ThinkingLevel,
  ThreadFamilySnapshot,
  ThreadSearchHit,
  ThreadTurn,
  TurnAttachment,
  VcsBranchRef,
  VcsStatusSummary,
  WorldId
} from "./transport/types";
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
  MockTransport,
  SANDBOX_SKILLS
} from "./transport/mock-adapter";
import {
  formatShortAgentId,
  probeT3Server,
  resolveLiveProviderId,
  shortProviderName,
  T3CodeTransport
} from "./transport/t3code-adapter";
import {
  mergeQuestionOnAgentUpsert,
  mergeQuestionsOnShellSnapshot,
  mergeQuestionsOnThreadHydrated,
  mergeQuestionUpdate,
  syncTurnsForQuestionUpdate
} from "./engine/question-sync";
import {
  DEFAULT_CLI_CONFIGS,
  fetchHiveConfigs,
  fetchHiveSnapshot,
  hiveAckHandoff,
  hiveCreateDvrSession,
  hiveCreateTask,
  hiveDeleteFact,
  hiveDeleteTask,
  hiveGetDvrEvents,
  hiveListDvrSessions,
  hivePatchTask,
  hivePinFact,
  hivePostHandoff,
  hiveRecordCronRun,
  hiveRecordDvrEvent,
  hiveSaveProjectRules,
  searchHiveFacts,
  setActiveHiveUrl,
  type HiveCliConfig,
  type HiveCronRun,
  type HiveHandoff
} from "./transport/hive-client";
import { copyText } from "./engine/clipboard";
import { hiveEndpoint, localDefaults, reconnectEnabled, startupProfile } from "./engine/startup";
import { playStudioTone } from "./engine/audio";
import { sendOperatorNotification } from "./engine/notify";
import { useLongPressController } from "./engine/touch";
import {
  ensureDesktopBackends,
  getDesktopBackendStatus,
  listenDesktopEvents,
  registerGateNotificationActions,
  stopManagedDesktopBackends,
  type DesktopBackendStatus
} from "./engine/desktop-bridge";
import { planDirectorTurn, type StudioPageId } from "./engine/director-brain";
import {
  buildCreateThreadInputForWorker,
  decomposeSwarmBrief,
  reconcileSwarmRunWithAgents,
  type SwarmRun
} from "./engine/director-swarm";
import {
  buildDemoDvrEvents,
  createSessionId,
  loadLocalDvrEvents,
  reconstructFloorStateAt,
  saveLocalDvrEvents
} from "./engine/dvr";
import { applyFloorLayoutToAgents, resolveEffectiveWorldId } from "./engine/floor-layout";
import { FleetManager } from "./transport/fleet-manager";
import {
  clearPersistedWorkspace,
  DEFAULT_PROMPT_TEMPLATES,
  DEFAULT_SETTINGS,
  loadPersistedWorkspace,
  makeAppearanceKey,
  readFilesAsAttachments,
  savePersistedWorkspace
} from "./engine/persistence";
import { useVoiceDictation } from "./engine/voice";
import { resolveGlobalShortcut } from "./engine/shortcuts";
import {
  buildRepoDirectorySummaries,
  isStudioStaff,
  filterVisibleStudioInbox,
  getRepoSuiteTheme,
  HQ_FLOOR_KEY,
  resolveFloorDisplayName
} from "./engine/suites";
import { BuildingDirectoryView, type ArchivedFloorItem } from "./components/BuildingDirectoryView";
import {
  StudioFloorCanvas,
  type AgentTelemetrySignal,
  type StudioFloorHandle
} from "./components/StudioFloorCanvas";
import { MissionControlView } from "./components/MissionControlView";
import { LivePreviewView } from "./components/LivePreviewView";
import { StudioDesignerModal } from "./components/StudioDesignerModal";
import { SessionDvrBar } from "./components/SessionDvrBar";
import { PocketDirectorBar } from "./components/PocketTriageDeck";
import { AgentPortrait } from "./components/AgentPortrait";
import { RfsContextMenu, type ContextMenuState } from "./components/RfsContextMenu";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "./components/RfsSelect";
import { AttachButton, AttachmentTray, handleClipboardFiles } from "./components/AttachmentStrip";
import { ComposerAssistPopover, useComposerAssist } from "./components/ComposerAssist";
import { InteractiveQuestionCard } from "./components/QuestionAndPlanCards";
import { RfsCodeBlock } from "./components/RfsCodeBlock";
import { NavIcon, UiIcon } from "./components/NavIcon";
import { SettingsView } from "./components/SettingsView";
import { DiffViewer, ThreadTimelineView } from "./components/ThreadAndDiffViews";
import { LatestOutput, LiveTranscript } from "./components/LiveTranscript";
import { QuickPromptBar } from "./components/QuickPromptBar";
import { ThreadFamilyTree } from "./components/ThreadFamilyTree";
import {
  ApprovalInboxView,
  DirectorRoutingView,
  HiveMemoryView,
  McpAndAutomationsView,
  TasksKanbanView
} from "./components/ProSuiteViews";
import {
  CommandPalette,
  ConnectModal,
  DestructiveDialog,
  NewAgentModal,
  RenameFloorModal,
  type DestructiveRequest,
  type PaletteAction,
  type RenameFloorRequest
} from "./components/Modals";

const TerminalDeck = lazy(() => import("./components/TerminalDeck").then(({ TerminalDeck }) => ({ default: TerminalDeck })));

type PageId = StudioPageId;
type LayoutMode = "studio" | "split";

const WORLDS: Array<{ id: WorldId; name: string }> = [
  { id: "studio", name: "Cyclorama Studio" },
  { id: "bridge", name: "Starbridge Deck" },
  { id: "bunker", name: "Broadcast Control" },
  { id: "loft", name: "Alabaster Loft" }
];

const BASE_AGENT_IDS = new Set(INITIAL_AGENTS.map((a) => a.id));

export default function App() {
  const persistedRef = useRef<ReturnType<typeof loadPersistedWorkspace> | undefined>(undefined);
  if (persistedRef.current === undefined) {
    persistedRef.current = loadPersistedWorkspace();
  }
  const initialSaved = persistedRef.current;

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return (localStorage.getItem("rfs-theme") || localStorage.getItem("color-scheme")) === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const isLight = theme === "light";

  const [settings, setSettings] = useState<StudioSettings>(() => initialSaved?.settings ?? DEFAULT_SETTINGS);
  const [layout, setLayout] = useState<LayoutMode>("studio");
  const [page, setPage] = useState<PageId>("floor");
  const [removedSandboxFloors, setRemovedSandboxFloors] = useState<string[]>([]);
  const [activeRepo, setActiveRepo] = useState<string | "all">("all");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= 960 && window.innerWidth > 720
  );
  const sidebarUserToggledRef = useRef(false);
  const [worldId, setWorldId] = useState<WorldId>(() => initialSaved?.settings?.defaultWorldId ?? "studio");
  const [soundOn, setSoundOn] = useState(() => initialSaved?.settings?.soundCuesEnabled ?? false);

  const [connStatus, setConnStatus] = useState<ConnectionStatus>("demo");
  const [connDetail, setConnDetail] = useState("Local Studio Sandbox");
  const [activeProfile, setActiveProfile] = useState("demo");
  const [lastServerUrl, setLastServerUrl] = useState("ws://127.0.0.1:3773/ws");

  const [agents, setAgents] = useState<FloorAgent[]>(() => {
    const extra = (initialSaved?.spawnedAgents ?? []).filter((a) => !BASE_AGENT_IDS.has(a.id));
    return [...INITIAL_AGENTS, ...extra];
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchRoster, setSearchRoster] = useState("");
  const [serverSearchHits, setServerSearchHits] = useState<ThreadSearchHit[]>([]);
  const [searchingServer, setSearchingServer] = useState(false);
  const [collapsedFloors, setCollapsedFloors] = useState<Record<string, boolean>>({});
  const [expandedSuiteLimits, setExpandedSuiteLimits] = useState<Record<string, number>>({});
  const [gates, setGates] = useState<ApprovalGate[]>(INITIAL_GATES);
  const [questions, setQuestions] = useState<PendingQuestionRequest[]>(INITIAL_QUESTIONS);
  const [turns, setTurns] = useState<ThreadTurn[]>(INITIAL_TURNS);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>(INITIAL_CHECKPOINTS);
  const [hydratingThreadId, setHydratingThreadId] = useState<string | null>(null);
  const [diffsByAgent, setDiffsByAgent] = useState<Record<string, AgentDiffSnapshot>>({});
  const [loadingDiffAgentId, setLoadingDiffAgentId] = useState<string | null>(null);
  const [vcsStatusByAgent, setVcsStatusByAgent] = useState<Record<string, VcsStatusSummary>>({});
  const [vcsBranchesByAgent, setVcsBranchesByAgent] = useState<Record<string, VcsBranchRef[]>>({});
  const [hasMoreHistoryByThread, setHasMoreHistoryByThread] = useState<Record<string, boolean>>({});
  const [familyByThread, setFamilyByThread] = useState<Record<string, ThreadFamilySnapshot>>({});
  const [loadingFamilyThreadId, setLoadingFamilyThreadId] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderQuota[]>(() => initialSaved?.providers ?? INITIAL_PROVIDERS);
  const [modelCatalog, setModelCatalog] = useState<ModelOption[]>(DEFAULT_MODEL_CATALOG);
  const [tiers, setTiers] = useState<RoleTier[]>(() => initialSaved?.tiers ?? INITIAL_TIERS);
  const [tasks, setTasks] = useState<KanbanTask[]>(() => initialSaved?.tasks ?? INITIAL_TASKS);
  const [facts, setFacts] = useState<BlackboardFact[]>(() => initialSaved?.facts ?? INITIAL_FACTS);
  const [projectRules, setProjectRules] = useState<Record<string, string>>(() => initialSaved?.projectRules ?? {});
  const [mcps, setMcps] = useState<McpServerItem[]>(() => initialSaved?.mcps ?? INITIAL_MCPS);
  const [liveTools, setLiveTools] = useState<LiveToolInventory | null>(null);
  const [liveProjects, setLiveProjects] = useState<StudioProjectSummary[]>([]);
  const [automations, setAutomations] = useState<AutomationItem[]>(() => initialSaved?.automations ?? INITIAL_AUTOMATIONS);
  const [liveAutomations, setLiveAutomations] = useState<AutomationItem[] | null>(null);
  const localLauncher = import.meta.env.VITE_STAGEFLOOR_LOCAL_SESSION === "1" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const launcherPorts = localLauncher ? {
    t3Port: Number(import.meta.env.VITE_STAGEFLOOR_T3_PORT),
    hivePort: Number(import.meta.env.VITE_STAGEFLOOR_HIVE_PORT)
  } : null;
  const [servicesReady, setServicesReady] = useState(false);
  const [syncedHive, setSyncedHive] = useState<string | null>(null);
  const [hiveRefresh, setHiveRefresh] = useState(0);
  const [hiveDbPath, setHiveDbPath] = useState<string | undefined>(undefined);
  const [hiveHandoffs, setHiveHandoffs] = useState<HiveHandoff[]>([]);
  const [hiveCronRuns, setHiveCronRuns] = useState<HiveCronRun[]>([]);
  const [hiveCliConfigs, setHiveCliConfigs] = useState<HiveCliConfig[]>(DEFAULT_CLI_CONFIGS);
  const [desktopBackends, setDesktopBackends] = useState<DesktopBackendStatus | null>(null);
  const localSettings = useMemo(
    () => localDefaults(settings, desktopBackends?.isDesktop ? desktopBackends : launcherPorts),
    [settings, desktopBackends, localLauncher]
  );
  const activeHiveUrl = servicesReady
    ? hiveEndpoint(localSettings, localLauncher || !!desktopBackends?.hiveRunning)
    : null;
  const hiveOnline = !!activeHiveUrl && syncedHive === activeHiveUrl;

  const [composerText, setComposerText] = useState("");
  const [composerCursor, setComposerCursor] = useState(0);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [composerAtts, setComposerAtts] = useState<TurnAttachment[]>([]);
  const [composerDrag, setComposerDrag] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    if (!mobileDrawerOpen || !drawer) return;
    const opener = document.activeElement;
    drawer.showModal();
    return () => {
      drawer.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [mobileDrawerOpen]);
  const [composerWt, setComposerWt] = useState(() => initialSaved?.settings?.defaultWorktreeIsolated ?? true);
  const [floorChatOpen, setFloorChatOpen] = useState(false);
  const [splitTab, setSplitTab] = useState<"chat" | "pty" | "family" | "diff" | "inbox">("chat");
  const [splitFontPx, setSplitFontPx] = useState(12);
  const stageMainRef = useRef<HTMLElement | null>(null);
  const splitBodyRef = useRef<HTMLDivElement | null>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav) return;
    // A browser minimum font can enlarge text without changing the media query.
    const labels = Array.from(nav.querySelectorAll<HTMLElement>(".mobile-label"));
    const fit = () => {
      const tight = labels.some(label => label.scrollWidth + 6 > label.parentElement!.clientWidth);
      nav.toggleAttribute("data-compact", tight);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(nav);
    document.fonts.addEventListener("loadingdone", fit);
    fit();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, []);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [designerOpen, setDesignerOpen] = useState(false);
  const [destructive, setDestructive] = useState<DestructiveRequest | null>(null);
  const [renameFloorReq, setRenameFloorReq] = useState<RenameFloorRequest | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [ticker, setTicker] = useState<{ time: string; text: string }>({
    time: new Date().toTimeString().slice(0, 5),
    text: "Sandbox ready"
  });

  // Moonshot #1: Autonomous Director Swarm state
  const [swarmRuns, setSwarmRuns] = useState<SwarmRun[]>([]);
  // Moonshot #2: Mission Control Wall pinned tile agent IDs
  const [wallPinnedIds, setWallPinnedIds] = useState<string[]>([]);
  // Moonshot #3: Multi-Host Fleet Mesh state
  const fleetRef = useRef<FleetManager | null>(null);
  if (!fleetRef.current) fleetRef.current = new FleetManager();
  const [fleetHosts, setFleetHosts] = useState<HostConnectionInfo[]>([]);
  const [fleetAgents, setFleetAgents] = useState<FloorAgent[]>([]);
  const [fleetProjects, setFleetProjects] = useState<StudioProjectSummary[]>([]);
  const [fleetGates, setFleetGates] = useState<ApprovalGate[]>([]);
  const [fleetQuestions, setFleetQuestions] = useState<PendingQuestionRequest[]>([]);
  // Moonshot #4: Time-Travel Session DVR state (separate live recording session vs viewed historical session)
  const [liveDvrSessionId] = useState<string>(() => createSessionId());
  const [viewedDvrSessionId, setViewedDvrSessionId] = useState<string | null>(null);
  const [dvrSessions, setDvrSessions] = useState<DvrSessionSummary[]>([]);
  const [dvrEvents, setDvrEvents] = useState<DvrEvent[]>(() => {
    const saved = loadLocalDvrEvents();
    return saved.length > 0 ? saved : buildDemoDvrEvents("dvr-sandbox");
  });
  const [viewedDvrEvents, setViewedDvrEvents] = useState<DvrEvent[]>([]);
  const [dvrRecording, setDvrRecording] = useState(true);
  const dvrRecordingRef = useRef(true);
  dvrRecordingRef.current = dvrRecording;
  const liveDvrSessionIdRef = useRef(liveDvrSessionId);
  liveDvrSessionIdRef.current = liveDvrSessionId;
  const hiveOnlineRef = useRef(hiveOnline);
  hiveOnlineRef.current = hiveOnline;
  const [dvrOpen, setDvrOpen] = useState(false);
  const replayRequest = useRef(0);
  const [dvrReplayMode, setDvrReplayMode] = useState(false);
  const [dvrCursorTs, setDvrCursorTs] = useState<number>(() => Date.now());
  const hiveDvrSupportedRef = useRef(false);
  // Moonshot #5: Living Floor 2.0 real-time telemetry per agent + reactive wall-clock sky hour
  const [agentTelemetry, setAgentTelemetry] = useState<Record<string, AgentTelemetrySignal>>({});
  const [skyHour, setSkyHour] = useState<number>(() => new Date().getHours());
  const [swarmTick, setSwarmTick] = useState(0);

  const floorRef = useRef<StudioFloorHandle | null>(null);
  const transportRef = useRef<StageTransport>(new MockTransport());
  const transportUnsubRef = useRef<(() => void) | null>(null);
  const userSwitchedTransportRef = useRef(false);
  const toastTimer = useRef<number | null>(null);
  const desktopGateNotificationsRef = useRef(settings.desktopGateNotifications);
  desktopGateNotificationsRef.current = settings.desktopGateNotifications;
  const customAppearancesRef = useRef(settings.customAppearances ?? {});
  customAppearancesRef.current = settings.customAppearances ?? {};
  const connStatusRef = useRef(connStatus);
  connStatusRef.current = connStatus;
  const pageRef = useRef(page);
  pageRef.current = page;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const notifiedGateIdsRef = useRef(new Set<string>());
  const notifiedQuestionIdsRef = useRef(new Set<string>());
  const prevAgentStatesRef = useRef(new Map<string, FloorAgent["state"]>());
  const serverSearchSeqRef = useRef(0);
  const familyReqGenRef = useRef(0);
  const vcsReqGenRef = useRef(0);
  const mobileDrawerLongPress = useLongPressController();

  // Reset scroll container to top when switching views/suites so pages never open pre-scrolled mid-body
  useEffect(() => {
    if (stageMainRef.current) {
      stageMainRef.current.scrollTop = 0;
    }
  }, [page, activeRepo, layout]);

  // Auto-collapse sidebar into icon rail on tablet widths (721..960px) unless manually toggled
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      if (w > 720) setMobileDrawerOpen(false);
      if (sidebarUserToggledRef.current) return;
      setSidebarCollapsed(w <= 960 && w > 720);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const rememberNotifiedId = (set: Set<string>, id: string) => {
    set.add(id);
    if (set.size > 500) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) set.delete(oldest);
    }
  };

  const handleSearchServerThreads = useCallback((query: string): Promise<ThreadSearchHit[]> => {
    return transportRef.current.searchThreads ? transportRef.current.searchThreads(query, 20) : Promise.resolve([]);
  }, []);

  const pushTicker = (text: string) => {
    setTicker({ time: new Date().toTimeString().slice(0, 5), text });
  };

  const recordDvr = useCallback(
    (partial: Omit<DvrEvent, "id" | "sessionId" | "ts"> & { ts?: number }) => {
      if (!dvrRecordingRef.current) return;
      const ev: DvrEvent = {
        id: `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        sessionId: liveDvrSessionIdRef.current,
        ts: partial.ts ?? Date.now(),
        ...partial
      };
      setDvrEvents((prev) => {
        const curSessionOnly = prev.filter((e) => e.sessionId === liveDvrSessionIdRef.current);
        const next = [...curSessionOnly.slice(-499), ev];
        saveLocalDvrEvents(next);
        return next;
      });
      if (hiveOnlineRef.current && hiveDvrSupportedRef.current) {
        void hiveRecordDvrEvent(ev);
      }
    },
    []
  );

  const pulseAgentTelemetry = useCallback(
    (agentId: string, kind: AgentTelemetrySignal["kind"], tickerText?: string, tickerTone?: "ok" | "warn" | "fail" | "steel" | "beacon") => {
      setAgentTelemetry((prev) => ({
        ...prev,
        [agentId]: { kind, updatedAt: Date.now() }
      }));
      if (tickerText) {
        floorRef.current?.spawnTicker(agentId, tickerText, tickerTone ?? "steel");
      }
    },
    []
  );

  // Resolve the owning StageTransport for an agent or gate (primary vs mounted Multi-Host Fleet Mesh)
  const getTransportForAgent = useCallback((agentId: string): StageTransport => {
    const meshHit = fleetRef.current?.resolveTransportForAgent(agentId);
    return meshHit ? meshHit.transport : transportRef.current;
  }, []);

  const getTransportForGate = useCallback((gateId: string): StageTransport => {
    const meshHit = fleetRef.current?.resolveTransportForGate(gateId);
    return meshHit ? meshHit.transport : transportRef.current;
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };

  const changeTheme = (next: "dark" | "light") => {
    if (next === theme) return;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTheme(next);
      return;
    }
    const button = document.querySelector(".topbar-theme")?.getBoundingClientRect();
    const x = button?.width ? button.x + button.width / 2 : innerWidth - 28;
    const y = button?.height ? button.y + button.height / 2 : 28;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const transition = document.startViewTransition(() => flushSync(() => setTheme(next)));
    void transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [0, radius + 2].map(r => `circle(${r}px at ${x}px ${y}px)`) },
        { duration: 440, easing: "cubic-bezier(.22,.7,.24,1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => { /* A later theme change can replace an unfinished reveal. */ });
  };

  useEffect(() => {
    document.documentElement.dataset.rfsTheme = theme;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#F5F7F9" : "#050507");
    try {
      localStorage.setItem("rfs-theme", theme);
    } catch {
      // Keep the current choice in memory when storage is unavailable.
    }
  }, [theme]);

  // Subscribe to active transport events (always unsubscribing the previous transport cleanly)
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
    const unsub = t.onEvent((ev) => {
      if (ev.type === "status") {
        setConnStatus(ev.status);
        if (ev.detail) setConnDetail(ev.detail);
      } else if (ev.type === "shell_snapshot") {
        setLiveProjects(ev.projects ?? []);
        const director = INITIAL_AGENTS[0];
        const liveRepos = [
          ...new Set([
            ...(ev.projects ?? []).filter((p) => !p.archivedAt).map((p) => p.title).filter(Boolean),
            ...ev.agents.map((a) => a.repo)
          ])
        ];
        const liveStatusLine = `[t3code] connected · ${ev.agents.length} live thread${ev.agents.length === 1 ? "" : "s"} across ${liveRepos.length} repo${liveRepos.length === 1 ? "" : "s"}`;
        const updatedDirector: FloorAgent = {
          ...director,
          repo: liveRepos[0] ?? director.repo,
          bubble: ev.agents.length > 0 ? `routing ${ev.agents.length} live` : "awaiting threads",
          shipped: `${ev.agents.length} live · ${liveRepos.length} repo${liveRepos.length === 1 ? "" : "s"}`,
          ptyLog: [liveStatusLine],
          ptyTotal: 1
        };
        const applyAppearanceOverride = (a: FloorAgent): FloorAgent => {
          const map = customAppearancesRef.current;
          const hit = map[a.id] ?? map[makeAppearanceKey(a.repo, a.name)];
          return hit ? { ...a, appearance: hit } : a;
        };
        const merged = [updatedDirector, ...ev.agents.map(applyAppearanceOverride)];
        setAgents((prev) => {
          const prevDir = prev.find((a) => a.id === "ORCH-01");
          const syncedDir =
            prevDir && prevDir.model !== director.model
              ? { ...updatedDirector, providerId: prevDir.providerId, cli: prevDir.cli, model: prevDir.model }
              : updatedDirector;
          return [syncedDir, ...ev.agents.map(applyAppearanceOverride)];
        });
        setGates(ev.gates);
        // Seed pre-existing gates/questions & agent states so initial connect does not spam late OS alerts
        for (const g of ev.gates) {
          if (g.status === "pending") rememberNotifiedId(notifiedGateIdsRef.current, g.id);
        }
        for (const q of ev.questions ?? []) {
          if (q.status === "pending") rememberNotifiedId(notifiedQuestionIdsRef.current, q.id);
        }
        prevAgentStatesRef.current.clear();
        for (const a of ev.agents) {
          prevAgentStatesRef.current.set(a.id, a.state);
        }
        const liveIds = new Set(ev.agents.map((a) => a.id));
        const liveProjIds = new Set((ev.projects ?? []).filter((p) => !p.archivedAt).map((p) => p.id));
        const demoTurnIds = new Set(INITIAL_TURNS.map((t) => t.id));
        setQuestions((prev) => mergeQuestionsOnShellSnapshot(prev, liveIds, ev.questions ?? []));
        setTurns((prev) =>
          prev.filter((t) => (!demoTurnIds.has(t.id) && t.agentId === "ORCH-01") || liveIds.has(t.agentId))
        );
        setCheckpoints((prev) => prev.filter((c) => liveIds.has(c.agentId)));
        // Strip untouched Sandbox demo Kanban cards & facts so fresh live workspaces stay clean
        const demoTaskIds = new Set(INITIAL_TASKS.map((t) => t.id));
        const demoFactIds = new Set(INITIAL_FACTS.map((f) => f.id));
        setTasks((prev) => (prev.length > 0 && prev.every((t) => demoTaskIds.has(t.id)) ? [] : prev));
        setFacts((prev) => (prev.length > 0 && prev.every((f) => demoFactIds.has(f.id)) ? [] : prev));
        // Clear offline sandbox demo DVR events on Live T3 Code connect so fake events never pollute Live Firehose/Post-Mortem
        setDvrEvents((prev) => {
          const liveOnly = prev.filter((e) => e.sessionId !== "dvr-sandbox");
          if (liveOnly.length !== prev.length) saveLocalDvrEvents(liveOnly);
          return liveOnly;
        });
        setSelectedId((prev) => (prev && merged.some((a) => a.id === prev) ? prev : null));
        setActiveRepo((prev) => (prev === "all" || liveRepos.includes(prev) || liveProjIds.has(prev) ? prev : "all"));
        pushTicker(
          `[t3code] hydrated ${ev.agents.length} live thread${ev.agents.length === 1 ? "" : "s"} across ${Math.max(liveRepos.length, liveProjIds.size)} repo${Math.max(liveRepos.length, liveProjIds.size) === 1 ? "" : "s"}`
        );
      } else if (ev.type === "agent_upserted") {
        const map = customAppearancesRef.current;
        const customApp = map[ev.agent.id] ?? map[makeAppearanceKey(ev.agent.repo, ev.agent.name)];
        const nextAgent = customApp ? { ...ev.agent, appearance: customApp } : ev.agent;
        const prevState = prevAgentStatesRef.current.get(nextAgent.id);
        prevAgentStatesRef.current.set(nextAgent.id, nextAgent.state);
        if (prevState && prevState !== nextAgent.state) {
          recordDvr({
            kind: "agent_state",
            agentId: nextAgent.id,
            agentName: nextAgent.name,
            repo: nextAgent.repo,
            state: nextAgent.state,
            bubble: nextAgent.bubble || nextAgent.state,
            summary: `${nextAgent.name} ${prevState} -> ${nextAgent.state}${nextAgent.bubble ? `: ${nextAgent.bubble}` : ""}`,
            tone: nextAgent.state === "alert" ? "warn" : nextAgent.state === "idle" || nextAgent.state === "sleeping" ? "ok" : "neutral"
          });
        }
        // Keep side effects outside React state updaters (StrictMode-safe) and notify only when tab is hidden
        if (
          prevState === "typing" &&
          nextAgent.state === "idle" &&
          desktopGateNotificationsRef.current &&
          typeof document !== "undefined" &&
          document.hidden
        ) {
          void sendOperatorNotification(
            `Stage Floor · Finished · ${nextAgent.name}`,
            `${nextAgent.repo} · ${nextAgent.bubble || "turn finished"}`,
            true
          );
        }
        setAgents((prev) => {
          const existing = prev.find((a) => a.id === nextAgent.id);
          if (existing) {
            return prev.map((a) =>
              a.id === nextAgent.id
                ? { ...nextAgent, ptyLog: existing.ptyLog.length > 0 ? existing.ptyLog : nextAgent.ptyLog, ptyTotal: existing.ptyTotal }
                : a
            );
          }
          return [...prev, nextAgent];
        });
        if (ev.gate) {
          const gate = ev.gate;
          setGates((prev) => (prev.some((g) => g.id === gate.id) ? prev.map((g) => (g.id === gate.id ? gate : g)) : [gate, ...prev]));
          if (gate.status === "pending" && !notifiedGateIdsRef.current.has(gate.id)) {
            rememberNotifiedId(notifiedGateIdsRef.current, gate.id);
            void sendOperatorNotification(
              `Stage Floor · Review requested by ${gate.agentName}`,
              `${gate.title} — $ ${gate.command}`,
              desktopGateNotificationsRef.current,
              { gateId: gate.id, agentId: gate.agentId }
            );
            recordDvr({
              kind: "gate",
              agentId: gate.agentId,
              agentName: gate.agentName,
              repo: nextAgent.repo,
              state: "alert",
              bubble: `[!] ${gate.command.slice(0, 20)}`,
              summary: `Gate raised: ${gate.command}`,
              detail: `Scope: ${gate.scope}`,
              tone: "warn"
            });
            pulseAgentTelemetry(gate.agentId, "bash", "[!] gate", "warn");
          }
        } else if (ev.clearGateForAgent) {
          setGates((prev) => prev.filter((g) => !(g.agentId === ev.agent.id && g.status === "pending")));
        }
        if (ev.question || ev.clearQuestionForAgent) {
          if (ev.question && ev.question.status === "pending" && !notifiedQuestionIdsRef.current.has(ev.question.id)) {
            rememberNotifiedId(notifiedQuestionIdsRef.current, ev.question.id);
            const firstPrompt = ev.question.questions[0]?.question || "Waiting for your answer";
            void sendOperatorNotification(
              `Stage Floor · Question from ${ev.question.agentName}`,
              firstPrompt,
              desktopGateNotificationsRef.current
            );
          }
          setQuestions((prev) =>
            mergeQuestionOnAgentUpsert(prev, ev.agent.id, ev.question, ev.clearQuestionForAgent)
          );
        }
      } else if (ev.type === "agent_removed") {
        prevAgentStatesRef.current.delete(ev.agentId);
        setAgents((prev) => prev.filter((a) => a.id === "ORCH-01" || a.id !== ev.agentId));
        setGates((prev) => prev.filter((g) => g.agentId !== ev.agentId));
        setQuestions((prev) => prev.filter((q) => q.agentId !== ev.agentId));
        setSelectedId((cur) => (cur === ev.agentId ? null : cur));
      } else if (ev.type === "usage_updated") {
        setProviders((prev) =>
          prev.map((pr) => {
            const match = ev.quotas.find((q) => {
              if (q.providerId === pr.id || q.providerId === pr.instanceId) return true;
              const qLow = q.providerId.toLowerCase();
              const pLow = `${pr.driver ?? ""} ${pr.id}`.toLowerCase();
              if (qLow === "claude" && pLow.includes("claude")) return true;
              if (qLow === "codex" && (pLow.includes("codex") || pLow.includes("openai"))) return true;
              if (qLow === "gemini" && (pLow.includes("gemini") || pLow.includes("antigravity"))) return true;
              if (qLow === "ollama" && (pLow.includes("ollama") || pLow.includes("opencode") || pr.local)) return true;
              return false;
            });
            if (!match) return pr;
            return {
              ...pr,
              usedPct: match.usedPct > 0 || pr.usedPct === 0 ? match.usedPct : pr.usedPct,
              rateLimited: typeof match.rateLimited === "boolean" ? match.rateLimited : pr.rateLimited
            };
          })
        );
      } else if (ev.type === "catalog_updated") {
        if (ev.providers) {
          const liveProviders = ev.providers;
          setProviders(liveProviders);
          if (liveProviders.length > 0) {
            const defaultTierById = new Map(INITIAL_TIERS.map((t) => [t.id, t]));
            setTiers((prevTiers) =>
              prevTiers.map((tier) => {
                const nextPrimary = resolveLiveProviderId(tier.primary, liveProviders);
                const nextFb1 = resolveLiveProviderId(tier.fallback1, liveProviders);
                const nextFb2 = resolveLiveProviderId(tier.fallback2, liveProviders);
                const primaryModels = ev.models.filter((m) => m.providerId === nextPrimary);
                const isUntouchedDefault = defaultTierById.get(tier.id)?.primaryModel === tier.primaryModel;
                const matchedModel = isUntouchedDefault
                  ? undefined
                  : primaryModels.find((m) => m.id === tier.primaryModel || m.label === tier.primaryModel);
                return {
                  ...tier,
                  primary: nextPrimary,
                  fallback1: nextFb1,
                  fallback2: nextFb2,
                  primaryModel: matchedModel?.id ?? primaryModels[0]?.id
                };
              })
            );
            const flagship = ev.models[0];
            if (flagship) {
              setAgents((prev) =>
                prev.map((a) =>
                  a.id === "ORCH-01"
                    ? { ...a, providerId: flagship.providerId, model: flagship.label }
                    : a
                )
              );
            }
          }
        }
        setModelCatalog(ev.models);
      } else if (ev.type === "tools_loaded") {
        setLiveTools(ev.tools);
      } else if (ev.type === "scheduled_tasks_updated") {
        setLiveAutomations(ev.tasks);
      } else if (ev.type === "token_issued") {
        setSettings((prev) => {
          const exists = prev.serverProfiles.some((p) => p.url === ev.url);
          const nextProfiles = exists
            ? prev.serverProfiles.map((p) => (p.url === ev.url ? { ...p, token: ev.accessToken } : p))
            : [
                ...prev.serverProfiles,
                {
                  id: `host-${Date.now()}`,
                  label: ev.url.replace(/^wss?:\/\//, "").replace(/\/ws$/, ""),
                  url: ev.url,
                  token: ev.accessToken
                }
              ];
          return {
            ...prev,
            lastConnectedUrl: ev.url,
            serverProfiles: nextProfiles
          };
        });
        showToast("[ok] paired with T3 Code — session bearer token saved");
      } else if (ev.type === "auth_required") {
        setLastServerUrl(ev.url);
        if (userSwitchedTransportRef.current) {
          setConnectOpen(true);
        }
      } else if (ev.type === "agent_bubble") {
        setAgents((prev) =>
          prev.map((a) => (a.id === ev.agentId ? { ...a, bubble: ev.bubble, state: ev.state ?? a.state } : a))
        );
      } else if (ev.type === "pty_chunk") {
        const lines = ev.chunk.split(/\r?\n/).filter(Boolean);
        if (lines.length > 0) {
          setAgents((prev) =>
            prev.map((a) =>
              a.id === ev.agentId
                ? {
                    ...a,
                    ptyLog: [...a.ptyLog, ...lines].slice(-400),
                    ptyTotal: Math.max(a.ptyTotal ?? a.ptyLog.length, a.ptyLog.length) + lines.length
                  }
                : a
            )
          );
        }
      } else if (ev.type === "turn_added") {
        setTurns((prev) => [...prev, ev.turn]);
      } else if (ev.type === "turn_upserted") {
        setTurns((prev) =>
          prev.some((t) => t.id === ev.turn.id)
            ? prev.map((t) => (t.id === ev.turn.id ? ev.turn : t))
            : [...prev, ev.turn]
        );
      } else if (ev.type === "thread_hydrated") {
        setTurns((prev) => [...prev.filter((t) => t.agentId !== ev.agentId), ...ev.turns]);
        setCheckpoints((prev) => [...prev.filter((c) => c.agentId !== ev.agentId), ...ev.checkpoints]);
        if (ev.questions) {
          setQuestions((prev) => mergeQuestionsOnThreadHydrated(prev, ev.agentId, ev.questions!));
        }
        if (typeof ev.hasMoreHistory === "boolean") {
          setHasMoreHistoryByThread((prev) => ({ ...prev, [ev.agentId]: Boolean(ev.hasMoreHistory) }));
        }
        setHydratingThreadId((cur) => (cur === ev.agentId ? null : cur));
      } else if (ev.type === "diff_loaded") {
        setDiffsByAgent((prev) => ({ ...prev, [ev.diff.agentId]: ev.diff }));
        setLoadingDiffAgentId((cur) => (cur === ev.diff.agentId ? null : cur));
      } else if (ev.type === "gate_added") {
        setGates((prev) => (prev.some((g) => g.id === ev.gate.id) ? prev : [ev.gate, ...prev]));
        setAgents((prev) =>
          prev.map((a) => (a.id === ev.gate.agentId ? { ...a, state: "alert", bubble: `$ ${ev.gate.command.slice(0, 18)} (!)` } : a))
        );
        recordDvr({
          kind: "gate",
          agentId: ev.gate.agentId,
          agentName: ev.gate.agentName,
          repo: ev.gate.worktree || "stage-floor",
          state: "alert",
          bubble: `[!] ${ev.gate.command.slice(0, 20)}`,
          summary: `Gate raised: ${ev.gate.command}`,
          detail: `Scope: ${ev.gate.scope}`,
          tone: "warn"
        });
        if (desktopGateNotificationsRef.current && !notifiedGateIdsRef.current.has(ev.gate.id)) {
          rememberNotifiedId(notifiedGateIdsRef.current, ev.gate.id);
          void sendOperatorNotification(
            `Stage Floor · Review requested by ${ev.gate.agentName}`,
            `${ev.gate.title} — $ ${ev.gate.command}`,
            true,
            { gateId: ev.gate.id, agentId: ev.gate.agentId }
          );
        }
      } else if (ev.type === "gate_resolved") {
        setGates((prev) => prev.map((g) => (g.id === ev.gateId ? { ...g, status: ev.status } : g)));
      } else if (ev.type === "question_updated") {
        setQuestions((prev) => mergeQuestionUpdate(prev, ev.request));
        setTurns((prev) => syncTurnsForQuestionUpdate(prev, ev.request));
        if (ev.request.status === "pending") {
          if (desktopGateNotificationsRef.current && !notifiedQuestionIdsRef.current.has(ev.request.id)) {
            rememberNotifiedId(notifiedQuestionIdsRef.current, ev.request.id);
            const firstPrompt = ev.request.questions[0]?.question || "Waiting for your answer";
            void sendOperatorNotification(
              `Stage Floor · Question from ${ev.request.agentName}`,
              firstPrompt,
              true,
              { agentId: ev.request.agentId }
            );
          }
          setAgents((prev) =>
            prev.map((a) => (a.id === ev.request.agentId ? { ...a, state: "alert", bubble: "? question (!)" } : a))
          );
        }
      } else if (ev.type === "question_resolved") {
        setQuestions((prev) =>
          prev.map((q) =>
            q.id === ev.requestId ? { ...q, status: ev.status, ...(ev.answers ? { answers: ev.answers } : {}) } : q
          )
        );
        setTurns((prev) =>
          prev.map((t) =>
            t.userInputRequest?.id === ev.requestId
              ? {
                  ...t,
                  userInputRequest: {
                    ...t.userInputRequest,
                    status: ev.status,
                    ...(ev.answers ? { answers: ev.answers } : {})
                  }
                }
              : t
          )
        );
      } else if (ev.type === "toast") {
        showToast(ev.message);
      }
    });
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

  const requestHiveSync = () => {
    setSettings(prev => ({ ...prev, syncHive: true }));
    setHiveRefresh(n => n + 1);
  };

  useEffect(() => {
    // Keep one subscription per confirmed endpoint. Invalidate pending
    // responses before changing URL, disconnecting or returning to Sandbox.
    setSyncedHive(null);
    setHiveDbPath(undefined);
    hiveDvrSupportedRef.current = false;
    setDvrSessions([]);
    setHiveCliConfigs(DEFAULT_CLI_CONFIGS);
    if (!activeHiveUrl) return;
    const targetUrl = setActiveHiveUrl(activeHiveUrl);
    let es: EventSource | null = null;
    let alive = true;
    let sequence = 0;

    const sync = async (notify: boolean) => {
      const request = ++sequence;
      const snap = await fetchHiveSnapshot(targetUrl);
      if (!alive || sequence !== request) return;
      if (!snap) {
        setSyncedHive(null);
        if (notify) showToast(`[!] Hive is unavailable at ${targetUrl}. Check the address and start Hive.`);
        return;
      }
      setSyncedHive(targetUrl);
      setHiveDbPath(snap.dbPath);
      if (connStatusRef.current === "connected" || snap.facts.length > 0) {
        setFacts(snap.facts);
      }
      if (connStatusRef.current === "connected" || snap.tasks.length > 0) {
        setTasks(snap.tasks);
      }
      if (snap.projectRules && Object.keys(snap.projectRules).length > 0) {
        setProjectRules((prev) => ({ ...prev, ...snap.projectRules }));
      }
      if (snap.dvrSupported) {
        hiveDvrSupportedRef.current = true;
        if (Array.isArray(snap.dvrSessions)) setDvrSessions(snap.dvrSessions);
      } else {
        hiveDvrSupportedRef.current = false;
      }
      setHiveHandoffs(snap.handoffs);
      setHiveCronRuns(snap.cronRuns);
      if (notify) showToast(`[ok] Synced ${snap.facts.length} facts and ${snap.tasks.length} tasks from Hive.`);
      if (!es && typeof EventSource !== "undefined") {
        es = new EventSource(`${targetUrl}/api/hive/events`);
        es.onmessage = () => { void sync(false); };
      }
      const cfgs = await fetchHiveConfigs(targetUrl);
      if (alive && sequence === request && cfgs?.configs?.length) setHiveCliConfigs(cfgs.configs);
    };

    void sync(hiveRefresh > 0);
    return () => {
      alive = false;
      es?.close();
    };
  }, [activeHiveUrl, hiveRefresh]);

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
  }, []);

  // Multi-Host Fleet Mesh subscription (consumes full live stream events & cleans up sockets on unmount)
  useEffect(() => {
    const fm = fleetRef.current;
    if (!fm) return;
    const unsub = fm.onChange((snap) => {
      setFleetHosts(snap.hosts);
      setFleetAgents((prev) => {
        const ptyById = new Map(prev.map((a) => [a.id, a.ptyLog]));
        const appMap = customAppearancesRef.current;
        return snap.agents.map((a) => {
          const customApp = appMap[a.id] ?? appMap[makeAppearanceKey(a.repo, a.name)];
          const existingLog = ptyById.get(a.id);
          return {
            ...a,
            ...(customApp ? { appearance: customApp } : {}),
            ...(existingLog && existingLog.length > a.ptyLog.length ? { ptyLog: existingLog } : {})
          };
        });
      });
      setFleetProjects(snap.projects);
      setFleetGates(snap.gates);
      setFleetQuestions(snap.questions);
      const raw = snap.event?.raw;
      if (!raw) return;
      if (raw.type === "thread_hydrated") {
        setTurns((prev) => [...prev.filter((t) => t.agentId !== raw.agentId), ...raw.turns]);
        setCheckpoints((prev) => [...prev.filter((c) => c.agentId !== raw.agentId), ...raw.checkpoints]);
        if (typeof raw.hasMoreHistory === "boolean") {
          setHasMoreHistoryByThread((prev) => ({ ...prev, [raw.agentId]: Boolean(raw.hasMoreHistory) }));
        }
        setHydratingThreadId((cur) => (cur === raw.agentId ? null : cur));
      } else if (raw.type === "turn_added") {
        const turn = raw.turn;
        setTurns((prev) => (prev.some((t) => t.id === turn.id) ? prev : [...prev, turn]));
      } else if (raw.type === "turn_upserted") {
        const turn = raw.turn;
        setTurns((prev) => {
          const idx = prev.findIndex((t) => t.id === turn.id);
          if (idx >= 0) return prev.map((t, i) => (i === idx ? turn : t));
          return [...prev, turn];
        });
      } else if (raw.type === "pty_chunk") {
        const lines = raw.chunk.split(/\r?\n/);
        setFleetAgents((prev) =>
          prev.map((a) =>
            a.id === raw.agentId ? { ...a, ptyLog: [...a.ptyLog.slice(-140), ...lines] } : a
          )
        );
      } else if (raw.type === "diff_loaded") {
        setDiffsByAgent((prev) => ({ ...prev, [raw.diff.agentId]: raw.diff }));
        setLoadingDiffAgentId((cur) => (cur === raw.diff.agentId ? null : cur));
      } else if (raw.type === "question_updated") {
        setTurns((prev) => syncTurnsForQuestionUpdate(prev, raw.request));
        if (raw.request.status === "pending" && desktopGateNotificationsRef.current && !notifiedQuestionIdsRef.current.has(raw.request.id)) {
          rememberNotifiedId(notifiedQuestionIdsRef.current, raw.request.id);
          void sendOperatorNotification(
            `Stage Floor · Question · ${snap.event?.hostLabel ?? "Server"} · ${raw.request.agentName}`,
            raw.request.questions[0]?.question || "Waiting for your answer",
            true,
            { agentId: raw.request.agentId }
          );
        }
      } else if (raw.type === "gate_added") {
        recordDvr({
          kind: "gate",
          agentId: raw.gate.agentId,
          agentName: raw.gate.agentName,
          repo: snap.agents.find((a) => a.id === raw.gate.agentId)?.repo ?? "stage-floor",
          state: "alert",
          bubble: `$ ${raw.gate.command.slice(0, 22)}`,
          summary: `Gate raised (${snap.event?.hostLabel ?? "Mesh"}): ${raw.gate.command}`,
          tone: "warn"
        });
        if (desktopGateNotificationsRef.current && !notifiedGateIdsRef.current.has(raw.gate.id)) {
          rememberNotifiedId(notifiedGateIdsRef.current, raw.gate.id);
          void sendOperatorNotification(
            `Stage Floor · Review · ${snap.event?.hostLabel ?? "Server"} · ${raw.gate.agentName}`,
            `${raw.gate.title} — $ ${raw.gate.command}`,
            true,
            { gateId: raw.gate.id, agentId: raw.gate.agentId }
          );
        }
      } else if (raw.type === "toast") {
        showToast(raw.message);
      }
    });
    return () => {
      unsub();
      fm.disconnectAll();
    };
  }, [recordDvr]);

  // Register current DVR session on Hive when DVR capability is present (zero 404s on older Hive builds)
  useEffect(() => {
    if (!hiveOnline || !hiveDvrSupportedRef.current) return;
    void hiveCreateDvrSession({
      id: liveDvrSessionIdRef.current,
      title: `Studio ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
      repo: "all"
    }).then(() => hiveListDvrSessions()).then((list) => {
      if (list) setDvrSessions(list);
    });
  }, [hiveOnline]);

  // Reactive local wall-clock timer for Sky Clock Auto mode
  useEffect(() => {
    if (settings.skyMode !== "auto") return;
    setSkyHour(new Date().getHours());
    const id = window.setInterval(() => {
      setSkyHour(new Date().getHours());
    }, 60_000);
    return () => window.clearInterval(id);
  }, [settings.skyMode]);

  // Periodic reconciliation pulse while any Director Swarm run is active so fast builders still trigger auto-Verifier
  const hasActiveSwarmRun = swarmRuns.some((r) => r.status === "running" || r.status === "verifying");
  useEffect(() => {
    if (!hasActiveSwarmRun) return;
    const id = window.setInterval(() => setSwarmTick((t) => t + 1), 2000);
    return () => window.clearInterval(id);
  }, [hasActiveSwarmRun]);

  // Actionable Android & Desktop OS notification handler (Approve / Deny straight from notification shade)
  const handleResolveGateRef = useRef<(gateId: string, decision: "approved" | "denied", always?: boolean) => Promise<boolean>>(async () => false);
  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void registerGateNotificationActions((ev) => {
      if (!ev.gateId) {
        if (ev.agentId) {
          setSelectedId(ev.agentId);
          setPage("inbox");
        }
        return;
      }
      if (ev.actionId === "approve-once") {
        void handleResolveGateRef.current(ev.gateId, "approved", false);
      } else if (ev.actionId === "deny-gate") {
        void handleResolveGateRef.current(ev.gateId, "denied", false);
      } else {
        setPage("inbox");
      }
    }).then((unsub) => {
      if (disposed) {
        unsub();
      } else {
        cleanup = unsub;
      }
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  const allAgents = useMemo(() => {
    if (fleetAgents.length === 0) return agents;
    const seen = new Set(agents.map((a) => a.id));
    return [...agents, ...fleetAgents.filter((a) => !seen.has(a.id))];
  }, [agents, fleetAgents]);

  const allGates = useMemo(() => {
    if (fleetGates.length === 0) return gates;
    const seen = new Set(gates.map((g) => g.id));
    return [...gates, ...fleetGates.filter((g) => !seen.has(g.id))];
  }, [gates, fleetGates]);

  const allQuestions = useMemo(() => {
    if (fleetQuestions.length === 0) return questions;
    const seen = new Set(questions.map((q) => q.id));
    return [...questions, ...fleetQuestions.filter((q) => !seen.has(q.id))];
  }, [questions, fleetQuestions]);

  const allProjects = useMemo(() => {
    if (fleetProjects.length === 0) return liveProjects;
    const seen = new Set(liveProjects.map((p) => p.id));
    return [...liveProjects, ...fleetProjects.filter((p) => !seen.has(p.id))];
  }, [liveProjects, fleetProjects]);

  const isAgentLive = useCallback(
    (agent: FloorAgent | undefined): boolean => {
      if (!agent || agent.id === "ORCH-01" || agent.id === "FRONT-01") return false;
      if (agent.hostId) {
        return fleetHosts.some((h) => h.id === agent.hostId && h.status === "connected");
      }
      return connStatus === "connected";
    },
    [connStatus, fleetHosts]
  );

  const selectedAgent = useMemo(
    () => (selectedId ? allAgents.find((a) => a.id === selectedId) : undefined) ?? allAgents[0],
    [allAgents, selectedId]
  );
  const selectedAgentLive = isAgentLive(selectedAgent);

  // Automatically attach live t3code PTY stream when inspecting a thread in Terminal Deck or Classic Split
  useEffect(() => {
    if (!selectedAgentLive || !selectedAgent) return;
    if (page === "pty" || layout === "split") {
      getTransportForAgent(selectedAgent.id).attachTerminal?.(selectedAgent.id);
    }
  }, [selectedAgentLive, page, layout, selectedAgent?.id, getTransportForAgent]);

  const connectedHosts: HostConnectionInfo[] = useMemo(() => {
    const primaryLabel =
      connStatus === "connected"
        ? (localSettings.serverProfiles.find((p) => p.id === activeProfile && p.id !== "demo")?.label ??
          lastServerUrl.replace(/^wss?:\/\//, "").replace(/\/ws$/, ""))
        : "Local Sandbox";
    const primaryHost: HostConnectionInfo = {
      id: "primary",
      label: primaryLabel,
      url: connStatus === "connected" ? lastServerUrl : "sandbox://local",
      status: connStatus,
      detail: connDetail,
      agentCount: agents.length,
      projectCount: liveProjects.length,
      primary: true
    };
    return [primaryHost, ...fleetHosts];
  }, [connStatus, connDetail, activeProfile, lastServerUrl, localSettings.serverProfiles, agents.length, liveProjects.length, fleetHosts]);

  // Automatically subscribe to live t3code thread history & streaming events when viewing Thread Timeline, Split chat, or Floor Live Chat drawer
  const inspectingThread =
    page === "thread" ||
    (layout === "split" && splitTab === "chat") ||
    (layout === "studio" && page === "floor" && floorChatOpen);
  const liveThreadTarget = selectedAgentLive && inspectingThread && selectedAgent ? selectedAgent.id : null;

  const prevSelectedIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevSelectedIdRef.current;
    prevSelectedIdRef.current = selectedId;
    if (prev && prev !== selectedId) {
      getTransportForAgent(prev).releaseSearchedThread?.(prev);
    }
  }, [selectedId, getTransportForAgent]);

  useEffect(() => {
    if (!liveThreadTarget) {
      transportRef.current.unsubscribeThread?.();
      setHydratingThreadId(null);
      return;
    }
    const tr = getTransportForAgent(liveThreadTarget);
    setHydratingThreadId(liveThreadTarget);
    tr.subscribeThread?.(liveThreadTarget);
    return () => {
      tr.unsubscribeThread?.(liveThreadTarget);
    };
  }, [liveThreadTarget, getTransportForAgent]);

  // Automatically fetch live t3code git diff preview when inspecting Git & Diffs or Classic Split diff tab
  const inspectingDiff = page === "diffs" || (layout === "split" && splitTab === "diff");
  const liveDiffTarget = selectedAgentLive && inspectingDiff && selectedAgent ? selectedAgent.id : null;

  useEffect(() => {
    if (!liveDiffTarget) {
      setLoadingDiffAgentId(null);
      return;
    }
    setLoadingDiffAgentId(liveDiffTarget);
    getTransportForAgent(liveDiffTarget).requestDiffPreview?.(liveDiffTarget);
  }, [liveDiffTarget, getTransportForAgent]);

  const fetchVcsForAgent = useCallback(async (agentId: string) => {
    if (!agentId || agentId === "ORCH-01" || agentId === "FRONT-01") return;
    const reqGen = ++vcsReqGenRef.current;
    const tr = getTransportForAgent(agentId);
    const [status, branches] = await Promise.all([
      tr.getVcsStatus?.(agentId) ?? Promise.resolve(null),
      tr.listVcsBranches?.(agentId) ?? Promise.resolve([])
    ]);
    if (vcsReqGenRef.current !== reqGen) return;
    if (status) {
      setVcsStatusByAgent((prev) => ({ ...prev, [agentId]: status }));
    }
    if (branches && branches.length > 0) {
      setVcsBranchesByAgent((prev) => ({ ...prev, [agentId]: branches }));
    }
  }, [getTransportForAgent]);

  const vcsTarget =
    page === "diffs" &&
    selectedAgent &&
    selectedAgent.id !== "ORCH-01" &&
    selectedAgent.id !== "FRONT-01"
      ? selectedAgent.id
      : null;

  useEffect(() => {
    if (!vcsTarget) return;
    void fetchVcsForAgent(vcsTarget);
  }, [vcsTarget, selectedAgentLive, fetchVcsForAgent]);

  const promptTemplates = settings.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES;
  const handleAddPromptTemplate = useCallback((text: string) => {
    const clean = text.trim().slice(0, 180);
    if (!clean) return;
    setSettings((prev) => {
      const cur = prev.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES;
      if (cur.includes(clean)) return prev;
      return { ...prev, promptTemplates: [...cur, clean].slice(0, 16) };
    });
    showToast("[ok] saved quick prompt template");
  }, []);

  const handleRemovePromptTemplate = (index: number) => {
    const prompt = (settings.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES)[index];
    if (!prompt) return;
    setDestructive({
      title: "Remove this quick prompt?",
      body: prompt,
      confirmLabel: "Remove prompt",
      onConfirm: () => setSettings(prev => ({
        ...prev,
        promptTemplates: (prev.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES).filter((_, i) => i !== index)
      }))
    });
  };

  const composerVoice = useVoiceDictation({
    onTranscript: (spoken) => {
      setComposerText((prev) => {
        const next = prev.trim() ? `${prev.trimEnd()} ${spoken}` : spoken;
        setComposerCursor(next.length);
        return next;
      });
      composerInputRef.current?.focus();
    },
    onError: showToast
  });

  const fetchThreadFamily = useCallback(async (threadId: string) => {
    if (!threadId || threadId === "ORCH-01" || threadId === "FRONT-01") return;
    const tr = getTransportForAgent(threadId);
    if (!tr.getThreadFamily) return;
    const reqGen = ++familyReqGenRef.current;
    setLoadingFamilyThreadId(threadId);
    try {
      const snap = await tr.getThreadFamily(threadId);
      if (familyReqGenRef.current !== reqGen) return;
      if (snap) {
        setFamilyByThread((prev) => ({ ...prev, [threadId]: snap }));
      }
    } finally {
      if (familyReqGenRef.current === reqGen) {
        setLoadingFamilyThreadId(null);
      }
    }
  }, [getTransportForAgent]);

  const inspectingFamily = page === "thread" || (layout === "split" && splitTab === "family");
  const familyTarget =
    inspectingFamily &&
    selectedAgent &&
    selectedAgent.id !== "ORCH-01" &&
    selectedAgent.id !== "FRONT-01"
      ? selectedAgent.id
      : null;

  useEffect(() => {
    if (!familyTarget) {
      setLoadingFamilyThreadId(null);
      return;
    }
    void fetchThreadFamily(familyTarget);
  }, [familyTarget, connStatus, fetchThreadFamily]);
  const archivedRepoSet = useMemo(() => {
    if (connStatus === "connected") {
      // Key by projectId in Live mode so duplicate project display titles never hide an active sibling
      return new Set(liveProjects.filter((p) => Boolean(p.archivedAt)).map((p) => p.id));
    }
    return new Set(settings.archivedFloors ?? []);
  }, [connStatus, liveProjects, settings.archivedFloors]);

  const visibleAgents = useMemo(() => {
    if (archivedRepoSet.size === 0) return allAgents;
    if (connStatus === "connected") {
      // Live adapter already filters archived projects except explicitly opened searched threads
      return allAgents.filter(
        (a) => a.id === "ORCH-01" || a.id === selectedId || !a.projectId || !archivedRepoSet.has(a.projectId)
      );
    }
    return allAgents.filter((a) => a.id === "ORCH-01" || !archivedRepoSet.has(a.repo));
  }, [allAgents, archivedRepoSet, connStatus, selectedId]);

  const { visibleGates, visibleQuestions, pendingCount } = useMemo(
    () => filterVisibleStudioInbox(visibleAgents, allGates, allQuestions, archivedRepoSet.size > 0),
    [visibleAgents, allGates, allQuestions, archivedRepoSet]
  );

  const activeSkills = useMemo(
    () => (connStatus === "connected" ? (liveTools?.skills ?? []) : (liveTools?.skills?.length ? liveTools.skills : SANDBOX_SKILLS)),
    [connStatus, liveTools]
  );

  const handleRespondQuestion = async (
    requestId: string,
    answers: Record<string, string | string[]>
  ): Promise<boolean> => {
    const req = allQuestions.find((q) => q.id === requestId);
    const targetAgentId = req?.agentId ?? selectedAgent.id;
    const ok = await getTransportForAgent(targetAgentId).respondUserInput?.(targetAgentId, requestId, answers);
    if (!ok) return false;
    setAgents((prev) =>
      prev.map((a) => (a.id === targetAgentId ? { ...a, state: "typing", bubble: "continuing..." } : a))
    );
    floorRef.current?.spawnFx(targetAgentId, "ok");
    pushTicker(`${req?.agentName ?? targetAgentId} question answered`);
    return true;
  };

  const handleDismissQuestion = async (requestId: string): Promise<boolean> => {
    const req = allQuestions.find((q) => q.id === requestId);
    const targetAgentId = req?.agentId ?? selectedAgent.id;
    return Boolean(await getTransportForAgent(targetAgentId).dismissUserInput?.(targetAgentId, requestId));
  };

  const handleSetInteractionMode = async (agentId: string, mode: InteractionMode): Promise<boolean> => {
    const tr = getTransportForAgent(agentId);
    if (agentId !== "ORCH-01" && agentId !== "FRONT-01" && tr.setInteractionMode) {
      const ok = await tr.setInteractionMode(agentId, mode);
      if (!ok) return false;
    } else {
      showToast(`[ok] switched mode -> ${mode === "plan" ? "Plan Mode" : "Build Mode"}`);
    }
    setAgents((prev) => prev.map((a) => (a.id === agentId ? { ...a, interactionMode: mode } : a)));
    return true;
  };

  const handleSetRuntimeMode = async (agentId: string, mode: PermissionMode): Promise<boolean> => {
    const tr = getTransportForAgent(agentId);
    if (agentId !== "ORCH-01" && agentId !== "FRONT-01" && tr.setRuntimeMode) {
      const ok = await tr.setRuntimeMode(agentId, mode);
      if (!ok) return false;
    }
    setAgents((prev) => prev.map((a) => (a.id === agentId ? { ...a, permissionMode: mode } : a)));
    return true;
  };

  const handleUpdateThreadModel = async (
    agentId: string,
    modelId: string,
    thinkingLevel: ThinkingLevel,
    modelOpt?: ModelOption
  ): Promise<boolean> => {
    const provId = modelOpt?.providerId ?? allAgents.find((a) => a.id === agentId)?.providerId ?? "claude";
    const pLow = provId.toLowerCase();
    const cliForProv = pLow.includes("codex")
      ? "codex-cli"
      : pLow.includes("gemini") || pLow.includes("antigravity")
        ? "antigravity"
        : pLow.includes("ollama") || pLow.includes("opencode")
          ? "opencode"
          : pLow.includes("claude")
            ? "claude-code"
            : provId;
    const tr = getTransportForAgent(agentId);
    if (agentId !== "ORCH-01" && agentId !== "FRONT-01" && tr.updateThreadModel) {
      const ok = await tr.updateThreadModel(agentId, modelId, thinkingLevel, {
        providerId: provId,
        instanceId: modelOpt?.instanceId,
        effortKey: modelOpt?.effortKey
      });
      if (!ok) return false;
    }
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId
          ? {
              ...a,
              providerId: provId,
              providerInstanceId: modelOpt?.instanceId ?? a.providerInstanceId,
              cli: cliForProv,
              model: modelOpt?.label ?? modelId,
              thinkingLevel
            }
          : a
      )
    );
    return true;
  };

  const handleImplementPlan = async (agentId: string, planId: string): Promise<boolean> => {
    const ok = await getTransportForAgent(agentId).implementPlan?.(agentId, planId);
    if (!ok) return false;
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agentId ? { ...a, interactionMode: "default", hasActionableProposedPlan: false, state: "typing" } : a
      )
    );
    floorRef.current?.spawnFx(agentId, "gear");
    const targetName = allAgents.find((a) => a.id === agentId)?.name ?? selectedAgent.name;
    pushTicker(`${targetName} implementing plan ${planId}`);
    return true;
  };

  const handleSearchProjectEntries = async (agentIdOrRepo: string, query: string) => {
    return (await getTransportForAgent(agentIdOrRepo).searchProjectEntries?.(agentIdOrRepo, query, 24)) ?? [];
  };

  const floorAssist = useComposerAssist({
    text: composerText,
    cursorPos: composerCursor,
    skills: activeSkills,
    searchFiles: (q) => handleSearchProjectEntries(selectedAgent.id === "ORCH-01" ? selectedAgent.repo : selectedAgent.id, q),
    onRunCommand: (action) => {
      if (action === "plan") void handleSetInteractionMode(selectedAgent.id, "plan");
      else if (action === "build") void handleSetInteractionMode(selectedAgent.id, "default");
      else if (action === "diff") setPage("diffs");
      else if (action === "terminal") setPage("pty");
      else if (action === "clear") setComposerText("");
    },
    onReplaceText: (nextText, nextCursor) => {
      setComposerText(nextText);
      setComposerCursor(nextCursor);
      window.requestAnimationFrame(() => {
        composerInputRef.current?.focus();
        composerInputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    }
  });

  const handleResolveGate = async (gateId: string, decision: "approved" | "denied", always = false): Promise<boolean> => {
    const gate = allGates.find((g) => g.id === gateId);
    if (gate && gate.status !== "pending") return false;
    const targetTransport = getTransportForGate(gateId);
    const ok = await targetTransport.resolveGate(gateId, decision, always);
    if (!ok) return false;
    if (gate) {
      setAgents((prev) =>
        prev.map((a) =>
          a.id === gate.agentId
            ? { ...a, state: decision === "approved" ? "typing" : "idle", bubble: decision === "approved" ? "[ok] running tests" : "gate denied" }
            : a
        )
      );
      floorRef.current?.spawnFx(gate.agentId, decision === "approved" ? "ok" : "fail");
      floorRef.current?.sayTransient(gate.agentId, decision === "approved" ? "[ok] running tests" : "gate denied", 3.4);
      pulseAgentTelemetry(
        gate.agentId,
        decision === "approved" ? "bash" : "error",
        decision === "approved" ? "ok approved" : "x denied",
        decision === "approved" ? "ok" : "fail"
      );
      recordDvr({
        kind: "gate",
        agentId: gate.agentId,
        agentName: gate.agentName,
        repo: allAgents.find((a) => a.id === gate.agentId)?.repo ?? "stage-floor",
        state: decision === "approved" ? "typing" : "idle",
        bubble: decision === "approved" ? "gate approved" : "gate denied",
        summary: `Operator ${decision} gate: ${gate.command}`,
        tone: decision === "approved" ? "ok" : "bad"
      });
      pushTicker(`${gate.agentName} gate ${decision}: ${gate.command}`);
    }
    showToast(`[${decision === "approved" ? "ok" : "x"}] ${gate?.agentName ?? gateId} ${decision}`);
    return true;
  };
  handleResolveGateRef.current = handleResolveGate;

  // Moonshot #1: Autonomous Director Swarm Launcher
  const launchDirectorSwarm = useCallback(
    async ({ brief, repo, autoVerify = true, hostId }: { brief: string; repo: string; autoVerify?: boolean; hostId?: string }) => {
      const cleanBrief = brief.trim();
      if (!cleanBrief) return;
      const fallbackRepo =
        allProjects.find((p) => !p.archivedAt)?.title ||
        allAgents.find((a) => a.id !== "ORCH-01")?.repo ||
        "stage-floor";
      const targetRepo = repo && repo !== "all" ? repo : fallbackRepo;
      const specs = decomposeSwarmBrief(cleanBrief, {
        repo: targetRepo,
        providers,
        tiers,
        modelCatalog,
        autoVerify
      });
      const runId = `swarm-${Date.now().toString(36)}`;
      const targetTransport: StageTransport =
        hostId && fleetRef.current?.getTransport(hostId)
          ? fleetRef.current.getTransport(hostId)!
          : transportRef.current;
      const matchedProj = allProjects.find(
        (p) =>
          !p.archivedAt &&
          (hostId ? p.hostId === hostId : !p.hostId) &&
          (p.title === targetRepo || p.id === targetRepo)
      );

      const initialWorkers = specs.map((s) => ({
        ...s,
        status: (s.deferred ? "pending" : "launching") as "pending" | "launching" | "running" | "settled" | "failed",
        launchedAt: undefined as number | undefined
      }));

      const newRun: SwarmRun = {
        id: runId,
        brief: cleanBrief,
        repo: targetRepo,
        hostId,
        hostLabel: connectedHosts.find((h) => h.id === hostId)?.label,
        createdAt: Date.now(),
        autoVerify,
        verifierSpawned: !autoVerify,
        status: "running",
        workers: initialWorkers
      };

      setSwarmRuns((prev) => [newRun, ...prev.slice(0, 9)]);
      floorRef.current?.triggerHuddle();
      floorRef.current?.sayTransient("ORCH-01", `swarm: ${specs.length} trees`, 4.2);
      pulseAgentTelemetry("ORCH-01", "subagent", `[swarm] ${specs.length} trees`, "beacon");
      recordDvr({
        kind: "swarm",
        agentId: "ORCH-01",
        agentName: "Director",
        repo: targetRepo,
        state: "typing",
        bubble: `swarm: ${specs.length} trees`,
        summary: `Director launched Autonomous Swarm (${specs.length} worktrees): ${cleanBrief}`,
        detail: specs.map((w) => `- ${w.role}: ${w.branch} (${w.model})`).join("\n"),
        tone: "beacon"
      });

      if (hiveOnline) {
        void hivePinFact({
          author: "ORCH-01",
          repo: targetRepo,
          text: `[SWARM ${runId}] ${cleanBrief} -> ${specs.map((w) => `${w.role}:${w.branch}`).join(", ")}`
        });
      }

      const immediateWorkers = specs.filter((w) => !w.deferred);
      for (const worker of immediateWorkers) {
        const input = buildCreateThreadInputForWorker(worker, {
          repo: targetRepo,
          workspaceRoot: matchedProj?.workspaceRoot,
          permissionMode: settings.defaultPermissionMode,
          hostId
        });
        const ok = targetTransport.createThread ? await targetTransport.createThread(input) : false;
        const doneTs = Date.now();
        setSwarmRuns((prev) =>
          prev.map((r) =>
            r.id !== runId
              ? r
              : {
                  ...r,
                  workers: r.workers.map((w) =>
                    w.threadId === worker.threadId
                      ? { ...w, status: ok ? "running" : "failed", ...(ok ? { launchedAt: doneTs } : {}) }
                      : w
                  )
                }
          )
        );
        if (ok && hiveOnline) {
          void hivePostHandoff({
            fromAgent: "ORCH-01",
            toAgent: worker.threadId,
            repo: targetRepo,
            kind: "brief",
            summary: `[Swarm ${worker.role}] ${cleanBrief.slice(0, 90)}`,
            body: worker.prompt
          });
        }
      }
      showToast(`[swarm] launched ${immediateWorkers.length} isolated worktree${immediateWorkers.length === 1 ? "" : "s"} on ${targetRepo}`);
    },
    [allProjects, allAgents, providers, tiers, modelCatalog, connectedHosts, settings.defaultPermissionMode, hiveOnline, pulseAgentTelemetry, recordDvr]
  );

  const stopDirectorSwarm = useCallback(
    (runId: string) => {
      const target = swarmRuns.find((r) => r.id === runId);
      if (!target) return;
      for (const w of target.workers) {
        if (w.status === "running" || w.status === "launching") {
          void getTransportForAgent(w.threadId).interruptTurn(w.threadId);
        }
      }
      setSwarmRuns((prev) => prev.map((r) => (r.id === runId ? { ...r, status: "stopped" } : r)));
      showToast(`[swarm] stopped run ${runId}`);
    },
    [swarmRuns, getTransportForAgent]
  );

  // Auto-reconcile active Director Swarm runs & auto-spawn deferred Verifier when builders settle
  useEffect(() => {
    if (swarmRuns.length === 0) return;
    let changed = false;
    const toSpawn: Array<{ run: SwarmRun; worker: SwarmRun["workers"][number] }> = [];
    const nextRuns = swarmRuns.map((run) => {
      const { nextRun, shouldSpawnVerifier } = reconcileSwarmRunWithAgents(run, allAgents);
      if (nextRun !== run && JSON.stringify(nextRun) !== JSON.stringify(run)) {
        changed = true;
      }
      if (shouldSpawnVerifier) {
        toSpawn.push({ run: nextRun, worker: shouldSpawnVerifier });
      }
      return nextRun;
    });
    if (changed) {
      setSwarmRuns(nextRuns);
    }
    for (const { run, worker } of toSpawn) {
      const targetTransport: StageTransport =
        run.hostId && fleetRef.current?.getTransport(run.hostId)
          ? fleetRef.current.getTransport(run.hostId)!
          : transportRef.current;
      const matchedProj = allProjects.find(
        (p) =>
          !p.archivedAt &&
          (run.hostId ? p.hostId === run.hostId : !p.hostId) &&
          (p.title === run.repo || p.id === run.repo)
      );
      const input = buildCreateThreadInputForWorker(worker, {
        repo: run.repo,
        workspaceRoot: matchedProj?.workspaceRoot,
        permissionMode: settings.defaultPermissionMode,
        hostId: run.hostId
      });
      if (targetTransport.createThread) {
        void targetTransport.createThread(input).then((ok) => {
          setSwarmRuns((prev) =>
            prev.map((r) =>
              r.id !== run.id
                ? r
                : {
                    ...r,
                    workers: r.workers.map((w) =>
                      w.threadId === worker.threadId
                        ? { ...w, status: ok ? "running" : "failed", ...(ok ? { launchedAt: Date.now() } : {}) }
                        : w
                    )
                  }
            )
          );
          if (ok) {
            floorRef.current?.spawnTicker("ORCH-01", "[verify] spawned", "ok");
            showToast(`[swarm] builders settled -> auto-spawned Verifier (${worker.branch})`);
          }
        });
      } else {
        setSwarmRuns((prev) =>
          prev.map((r) =>
            r.id !== run.id
              ? r
              : {
                  ...r,
                  workers: r.workers.map((w) => (w.threadId === worker.threadId ? { ...w, status: "failed" } : w))
                }
          )
        );
      }
    }
  }, [allAgents, swarmRuns, swarmTick, allProjects, settings.defaultPermissionMode]);

  /** Unified turn dispatcher: when targeting Director (ORCH-01), plans and executes concrete studio actions across Kanban, Routing, Memory, Approvals, Terminals, Diffs & MCP/Cron. */
  const sendAgentTurn = async (
    agentId: string,
    text: string,
    opts?: {
      permissionMode?: PermissionMode;
      worktree?: boolean;
      attachments?: TurnAttachment[];
      stayOnPage?: boolean;
      dispatchMode?: "auto" | "queue" | "steer";
    }
  ): Promise<boolean> => {
    // Synthetic Director (ORCH-01) is local to Stage Floor; never dispatch an invalid thread ID to a live T3 Code server
    if (agentId === "ORCH-01" && transportRef.current.mode === "t3code") {
      const nowOp = new Date().toTimeString().slice(0, 8);
      setTurns((prev) => [
        ...prev,
        {
          id: `turn-op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          agentId: "ORCH-01",
          role: "operator",
          timestamp: nowOp,
          text,
          attachments: opts?.attachments && opts.attachments.length > 0 ? opts.attachments : undefined
        }
      ]);
    } else {
      const targetTransport = getTransportForAgent(agentId);
      const ok = await targetTransport.sendTurn(agentId, text, opts);
      if (!ok) return false;
    }
    const targetAgentObj = allAgents.find((a) => a.id === agentId);
    const targetName = targetAgentObj?.name ?? agentId;
    floorRef.current?.spawnFx(agentId, "gear");
    floorRef.current?.sayTransient(agentId, text.slice(0, 24), 3.4);
    pulseAgentTelemetry(agentId, agentId === "ORCH-01" ? "subagent" : "edit", "[turn] sent", "steel");
    recordDvr({
      kind: "turn",
      agentId,
      agentName: targetName,
      repo: targetAgentObj?.repo ?? "stage-floor",
      state: "typing",
      bubble: text.slice(0, 24),
      summary: `Turn sent to ${targetName}: ${text.slice(0, 120)}`,
      tone: "neutral"
    });
    pushTicker(`Dispatched turn to ${targetName}: "${text.slice(0, 48)}"`);

    if (agentId === "ORCH-01") {
      const plan = planDirectorTurn(text, {
        agents,
        tasks,
        gates,
        providers,
        tiers,
        facts,
        mcps,
        automations
      });
      const now = new Date().toTimeString().slice(0, 8);
      const shortTime = now.slice(0, 5);
      setTurns((prev) => [
        ...prev,
        {
          id: `turn-orch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          agentId: "ORCH-01",
          role: "agent",
          timestamp: now,
          text: plan.replyText,
          thinking: plan.thinking,
          tools: plan.tools
        }
      ]);

      for (const eff of plan.effects) {
        if (eff.type === "add_task") {
          const newTask: KanbanTask = {
            id: `tsk-${tasks.length + 1}-${Date.now().toString().slice(-3)}`,
            col: eff.col,
            title: eff.title,
            tag: eff.tag,
            agentId: eff.agentId,
            repo: activeRepoTitle === "all" ? "stage-floor" : activeRepoTitle,
            priority: "p1"
          };
          setTasks((prev) => [newTask, ...prev]);
          if (hiveOnline) void hiveCreateTask(newTask);
        } else if (eff.type === "move_task") {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === eff.taskId
                ? { ...t, col: eff.col, agentId: eff.agentId, tag: eff.tag ?? t.tag }
                : t
            )
          );
          if (hiveOnline) {
            void hivePatchTask(eff.taskId, {
              col: eff.col,
              agentId: eff.agentId,
              ...(eff.tag ? { tag: eff.tag } : {})
            });
          }
        } else if (eff.type === "dispatch_agent") {
          void transportRef.current.sendTurn(eff.agentId, eff.prompt).then((subOk) => {
            if (!subOk) return;
            floorRef.current?.spawnFx(eff.agentId, "gear");
            floorRef.current?.sayTransient(eff.agentId, eff.prompt.slice(0, 24), 3.6);
          });
        } else if (eff.type === "terminal_cmd") {
          void transportRef.current.sendTerminalInput(eff.agentId, eff.command);
        } else if (eff.type === "pin_fact") {
          const newFact: BlackboardFact = {
            id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            author: "ORCH-01",
            text: eff.text,
            timestamp: shortTime
          };
          setFacts((prev) => [newFact, ...prev]);
          if (hiveOnline) {
            void hivePinFact({
              author: newFact.author,
              text: newFact.text,
              repo: activeRepoTitle === "all" ? "stage-floor" : activeRepoTitle
            });
          }
        } else if (eff.type === "toggle_mcp") {
          setMcps((prev) => prev.map((m) => (m.id === eff.mcpId ? { ...m, enabled: eff.enabled } : m)));
        } else if (eff.type === "run_automation") {
          const auto = automations.find((a) => a.id === eff.automationId);
          if (auto) {
            pushTicker(`Director ran automation ${auto.name} -> ${auto.route}`);
            showToast(`[orch] ran ${auto.name} -> ${auto.route}`);
          }
        } else if (eff.type === "launch_swarm") {
          void launchDirectorSwarm({
            brief: eff.brief,
            repo: activeRepoTitle === "all" ? repos[0] || "stage-floor" : activeRepoTitle,
            autoVerify: eff.autoVerify
          });
        } else if (eff.type === "navigate" && !opts?.stayOnPage && layout === "studio") {
          setPage(eff.page);
        } else if (eff.type === "floor_action") {
          if (eff.kind === "brief") floorRef.current?.triggerBrief();
          else if (eff.kind === "huddle") floorRef.current?.triggerHuddle();
          else if (eff.kind === "whiteboard") floorRef.current?.triggerWhiteboard();
          else floorRef.current?.spawnFx("ORCH-01", eff.kind);
          floorRef.current?.sayTransient("ORCH-01", eff.bubble, 4.0);
          pushTicker(`Director: ${eff.bubble}`);
        }
      }
      showToast(`[orch] ${plan.tools[0]?.label ?? "Director"} · ${plan.tools[0]?.summary ?? "complete"}`);
    }
    return true;
  };

  // Global keyboard shortcuts (Ctrl+K, Ctrl+Shift+Space, 1-9 focus bay, Alt+Enter approve top gate outside inputs/dialogs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inEditable =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);
      const modalOpen =
        Boolean(document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) ||
        paletteOpen ||
        newAgentOpen ||
        connectOpen ||
        mobileDrawerOpen ||
        Boolean(ctxMenu) ||
        Boolean(destructive) ||
        Boolean(renameFloorReq);

      const action = resolveGlobalShortcut({
        repeat: e.repeat,
        isComposing: e.isComposing,
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        inEditable,
        modalOpen,
        paletteOpen: paletteOpen && !newAgentOpen && !connectOpen && !destructive
      });
      if (!action) return;

      if (action.type === "palette") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (action.type === "approve-top-gate") {
        const topGate = visibleGates.find((g) => g.status === "pending");
        if (topGate) {
          e.preventDefault();
          void handleResolveGate(topGate.id, "approved", false);
        }
      } else if (action.type === "focus-bay") {
        const target = visibleAgents[action.index];
        if (target) {
          setSelectedId(target.id);
          playStudioTone(soundOn, "click");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visibleAgents, visibleGates, soundOn, paletteOpen, newAgentOpen, connectOpen, mobileDrawerOpen, ctxMenu, destructive, renameFloorReq]);

  const repos = useMemo(() => {
    if (connStatus === "connected" && liveProjects.length > 0) {
      return [...new Set(liveProjects.filter((p) => !p.archivedAt).map((p) => p.title).filter(Boolean))];
    }
    return [...new Set(visibleAgents.filter(a => !isStudioStaff(a) ||
      (!archivedRepoSet.has(a.repo) && !removedSandboxFloors.includes(a.repo))).map(a => a.repo))];
  }, [connStatus, liveProjects, visibleAgents, archivedRepoSet, removedSandboxFloors]);

  const prioritizedAgents = useMemo(() => {
    const rank = (a: FloorAgent) =>
      a.id === "ORCH-01"
        ? 0
        : a.id === selectedId
          ? 1
          : a.state === "alert"
            ? 2
            : a.state === "typing"
              ? 3
              : a.state === "walking"
                ? 4
                : a.state === "idle"
                  ? 5
                  : 6;
    return [...visibleAgents].sort((a, b) => rank(a) - rank(b));
  }, [visibleAgents, selectedId]);

  const hqDisplayName = useMemo(
    () => resolveFloorDisplayName(HQ_FLOOR_KEY, settings.floorDisplayNames),
    [settings.floorDisplayNames]
  );

  const pinnedRepoSet = useMemo(() => {
    const set = new Set<string>(
      connStatus === "connected"
        ? liveProjects.filter((p) => !p.archivedAt && Boolean(p.pinnedAt)).map((p) => p.id)
        : (settings.pinnedFloors ?? [])
    );
    for (const p of fleetProjects) {
      if (!p.archivedAt && Boolean(p.pinnedAt)) set.add(p.id);
    }
    return set;
  }, [connStatus, liveProjects, fleetProjects, settings.pinnedFloors]);

  const pendingQuestionAgentIds = useMemo(
    () => new Set(visibleQuestions.filter((q) => q.status === "pending").map((q) => q.agentId)),
    [visibleQuestions]
  );

  const repoSuites = useMemo(() => {
    const activeTasks =
      connStatus === "connected" || archivedRepoSet.size === 0
        ? tasks
        : tasks.filter((t) => !t.repo || !archivedRepoSet.has(t.repo));
    const hasLiveProjects = connStatus === "connected" || fleetProjects.length > 0;
    const base = buildRepoDirectorySummaries(
      visibleAgents,
      visibleGates,
      activeTasks,
      settings.floorDisplayNames,
      hasLiveProjects ? allProjects : undefined,
      connStatus === "demo" ? removedSandboxFloors : []
    ).filter((s) => (hasLiveProjects ? !s.projectId || !archivedRepoSet.has(s.projectId) : !archivedRepoSet.has(s.repo)));
    const ordered =
      pinnedRepoSet.size === 0
        ? base
        : [...base].sort(
            (a, b) =>
              (pinnedRepoSet.has(a.projectId ?? a.repo) ? 0 : 1) - (pinnedRepoSet.has(b.projectId ?? b.repo) ? 0 : 1)
          );
    // Always re-index floor themes (F2, F3, ...) after archive filtering and pin sorting
    return ordered.map((s, idx) => ({ ...s, theme: getRepoSuiteTheme(s.repo, idx) }));
  }, [connStatus, allProjects, fleetProjects.length, visibleAgents, visibleGates, tasks, settings.floorDisplayNames, archivedRepoSet, pinnedRepoSet, removedSandboxFloors]);

  const paletteActions: PaletteAction[] = useMemo(
    () => [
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
      { id: "p-dvr", tag: "[dvr]", label: dvrOpen ? "Hide session replay" : "Open session replay", hint: "DVR", run: () => { setLayout("studio"); setPage("floor"); setDvrOpen((v) => !v); } },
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
    ],
    [prioritizedAgents, repoSuites, pendingCount, layout, isLight, soundOn, worldId, activeRepo, settings.floorDisplayNames]
  );

  // Auto-persist workspace state — NEVER persist live T3 Code threads or live provider catalog into Offline Sandbox storage!
  useEffect(() => {
    const isLiveTransport = transportRef.current.mode === "t3code" || connStatus === "connected" || connStatus === "connecting";
    const prior = loadPersistedWorkspace();
    const spawnedAgents = isLiveTransport
      ? (prior?.spawnedAgents ?? [])
      : agents.filter((a) => !BASE_AGENT_IDS.has(a.id));
    savePersistedWorkspace({
      tasks,
      facts,
      projectRules,
      providers: isLiveTransport ? (prior?.providers ?? INITIAL_PROVIDERS) : providers,
      tiers: isLiveTransport ? (prior?.tiers ?? INITIAL_TIERS) : tiers,
      mcps,
      automations,
      spawnedAgents,
      settings
    });
  }, [tasks, facts, projectRules, providers, tiers, mcps, automations, agents, settings, connStatus]);

  const resolveLiveProjectTarget = (idOrRepo: string): StudioProjectSummary | undefined =>
    allProjects.find((p) => p.id === idOrRepo) ??
    allProjects.find((p) => !p.archivedAt && p.title === idOrRepo) ??
    allProjects.find((p) => p.title === idOrRepo);

  const resolveProjectTransport = (
    idOrRepo: string,
    matchedProj?: StudioProjectSummary
  ): { isLive: boolean; transport: StageTransport; isSecondary: boolean } => {
    const fleetHit =
      fleetRef.current?.resolveTransportForProject(matchedProj?.id ?? idOrRepo) ??
      (matchedProj?.hostId && matchedProj.hostId !== "primary"
        ? (() => {
            const tr = fleetRef.current?.getTransport(matchedProj.hostId!);
            const st = fleetRef.current?.getHostStatus(matchedProj.hostId!);
            return tr && st ? { hostId: matchedProj.hostId!, status: st, transport: tr } : null;
          })()
        : null);
    if (fleetHit) {
      return {
        isLive: fleetHit.status === "connected",
        transport: fleetHit.transport,
        isSecondary: true
      };
    }
    return {
      isLive: connStatus === "connected",
      transport: transportRef.current,
      isSecondary: false
    };
  };

  const handleTogglePinFloor = async (idOrRepo: string) => {
    const matchedProj = resolveLiveProjectTarget(idOrRepo);
    const { isLive, transport: targetTransport } = resolveProjectTransport(idOrRepo, matchedProj);
    const targetKey = isLive ? (matchedProj?.id ?? idOrRepo) : (matchedProj?.title ?? idOrRepo);
    const nextPinned = !pinnedRepoSet.has(targetKey);
    if (isLive && targetTransport.setProjectPinned) {
      await targetTransport.setProjectPinned(targetKey, nextPinned);
      return;
    }
    setSettings((prev) => {
      const cur = new Set(prev.pinnedFloors ?? []);
      if (nextPinned) cur.add(targetKey);
      else cur.delete(targetKey);
      return { ...prev, pinnedFloors: [...cur] };
    });
    const label = resolveFloorDisplayName(targetKey, settings.floorDisplayNames);
    showToast(nextPinned ? `[ok] pinned floor "${label}" to top` : `[ok] unpinned floor "${label}"`);
  };

  const handleTogglePinThread = async (agent: FloorAgent) => {
    const nextPinned = !agent.pinnedAt;
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadPinned) {
      await tr.setThreadPinned(agent.id, nextPinned);
      return;
    }
    setAgents((prev) =>
      prev.map((a) => (a.id === agent.id ? { ...a, pinnedAt: nextPinned ? new Date().toISOString() : null } : a))
    );
    showToast(nextPinned ? `[ok] pinned ${agent.name}` : `[ok] unpinned ${agent.name}`);
  };

  const handleToggleSettleThread = async (agent: FloorAgent) => {
    const nextSettled = agent.state !== "sleeping";
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadSettled) {
      await tr.setThreadSettled(agent.id, nextSettled);
      return;
    }
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agent.id ? { ...a, state: nextSettled ? "sleeping" : "idle", bubble: nextSettled ? "zZ · settled" : "ready" } : a
      )
    );
    showToast(nextSettled ? `[ok] settled ${agent.name}` : `[ok] unsettled ${agent.name}`);
  };

  const handleArchiveThread = async (agent: FloorAgent) => {
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadArchived) {
      const ok = await tr.setThreadArchived(agent.id, true);
      if (ok) setSelectedId((cur) => (cur === agent.id ? null : cur));
      return;
    }
    setAgents((prev) => prev.filter((a) => a.id === "ORCH-01" || a.id !== agent.id));
    setGates((prev) => prev.filter((g) => g.agentId !== agent.id));
    setQuestions((prev) => prev.filter((q) => q.agentId !== agent.id));
    setSelectedId((cur) => (cur === agent.id ? null : cur));
    showToast(`[ok] archived ${agent.name}`);
  };

  const handleUnarchiveThread = async (agent: FloorAgent) => {
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.setThreadArchived) {
      await tr.setThreadArchived(agent.id, false);
      return;
    }
    setAgents((prev) => prev.map((a) => (a.id === agent.id ? { ...a, archivedAt: null } : a)));
    showToast(`[ok] restored ${agent.name}`);
  };

  const handleRenameThread = async (agent: FloorAgent, nextTitle: string): Promise<boolean> => {
    const clean = nextTitle.trim();
    if (!clean) return false;
    const oldAppKey = makeAppearanceKey(agent.repo, agent.name);
    const newShort = clean.slice(0, 18);
    const newAppKey = makeAppearanceKey(agent.repo, newShort);
    const preserved = customAppearancesRef.current[agent.id] ?? customAppearancesRef.current[oldAppKey];
    const tr = getTransportForAgent(agent.id);
    if (isAgentLive(agent) && tr.renameThread) {
      // Optimistically update both ref AND settings before RPC so mid-flight re-renders
      // cannot overwrite customAppearancesRef before synchronous shell_snapshot runs.
      const prevMap = customAppearancesRef.current;
      if (preserved && oldAppKey !== newAppKey) {
        const nextMap = { ...prevMap, [newAppKey]: preserved, [agent.id]: preserved };
        customAppearancesRef.current = nextMap;
        setSettings((prev) => ({
          ...prev,
          customAppearances: { ...(prev.customAppearances ?? {}), [newAppKey]: preserved, [agent.id]: preserved }
        }));
      }
      const ok = await tr.renameThread(agent.id, clean);
      if (!ok && preserved && oldAppKey !== newAppKey) {
        customAppearancesRef.current = prevMap;
        setSettings((prev) => {
          const rolled = { ...(prev.customAppearances ?? {}) };
          if (prevMap[newAppKey]) rolled[newAppKey] = prevMap[newAppKey];
          else delete rolled[newAppKey];
          if (prevMap[agent.id]) rolled[agent.id] = prevMap[agent.id];
          else delete rolled[agent.id];
          return { ...prev, customAppearances: rolled };
        });
      }
      return ok;
    }
    if (preserved && oldAppKey !== newAppKey) {
      customAppearancesRef.current = { ...customAppearancesRef.current, [newAppKey]: preserved, [agent.id]: preserved };
      setSettings((prev) => ({
        ...prev,
        customAppearances: { ...(prev.customAppearances ?? {}), [newAppKey]: preserved, [agent.id]: preserved }
      }));
    }
    setAgents((prev) => prev.map((a) => (a.id === agent.id ? { ...a, name: newShort, fullTitle: clean } : a)));
    showToast(`[ok] renamed thread -> "${clean}"`);
    return true;
  };

  const handleRequestDeleteThread = (agent: FloorAgent) => {
    const live = isAgentLive(agent);
    setDestructive({
      title: `DELETE THREAD "${agent.name.toUpperCase()}"?`,
      body: live
        ? `Permanently deletes "${agent.fullTitle || agent.name}" (${formatShortAgentId(agent.id)}) and its conversation history from T3 Code. Your repository files on disk are not deleted.`
        : `Removes sandbox bay "${agent.name}" from this session.`,
      confirmLabel: "Delete Thread",
      onConfirm: () => {
        const tr = getTransportForAgent(agent.id);
        if (live && tr.deleteThread) {
          void tr.deleteThread(agent.id).then((ok) => {
            if (ok) setSelectedId((cur) => (cur === agent.id ? null : cur));
          });
          return;
        }
        setAgents((prev) => prev.filter((a) => a.id === "ORCH-01" || a.id !== agent.id));
        setGates((prev) => prev.filter((g) => g.agentId !== agent.id));
        setQuestions((prev) => prev.filter((q) => q.agentId !== agent.id));
        setSelectedId((cur) => (cur === agent.id ? null : cur));
        showToast(`[ok] deleted ${agent.name}`);
      }
    });
  };

  const handleOpenSearchedThread = (hit: ThreadSearchHit) => {
    const ok = transportRef.current.openSearchedThread?.(hit.threadId);
    if (!ok) {
      showToast(`[!] could not open thread "${hit.title}"`);
      return;
    }
    setSelectedId(hit.threadId);
    setLayout("studio");
    setPage("thread");
    setMobileDrawerOpen(false);
  };

  const handleOpenFamilyThread = (threadId: string) => {
    if (!threadId) return;
    if (threadId === selectedAgent.id) return;
    const tr = getTransportForAgent(threadId);
    if (connStatus === "connected" || Boolean(fleetRef.current?.resolveTransportForAgent(threadId))) {
      const ok = tr.openFamilyThread?.(threadId) ?? tr.openSearchedThread?.(threadId);
      if (!ok) {
        showToast(`[!] could not hydrate family thread ${formatShortAgentId(threadId)}`);
        return;
      }
    } else if (!agents.some((a) => a.id === threadId)) {
      showToast(`[!] thread ${formatShortAgentId(threadId)} not found`);
      return;
    }
    const targetNode =
      familyByThread[selectedAgent.id]?.nodes.find((n) => n.id === threadId) ??
      agents.find((a) => a.id === threadId);
    if (targetNode && activeRepo !== "all") {
      const targetSuiteKey = connStatus === "connected" ? (targetNode.projectId ?? targetNode.repo) : targetNode.repo;
      if (targetSuiteKey && targetSuiteKey !== activeRepo && targetNode.repo !== activeRepo) {
        setActiveRepo(targetSuiteKey);
      }
    }
    setSelectedId(threadId);
    setMobileDrawerOpen(false);
  };

  const archivedFloorItems: ArchivedFloorItem[] = useMemo(() => {
    const liveArchived: StudioProjectSummary[] = [
      ...(connStatus === "connected" ? liveProjects.filter((p) => Boolean(p.archivedAt)) : []),
      ...fleetProjects.filter((p) => Boolean(p.archivedAt))
    ];
    if (connStatus === "connected" || fleetProjects.length > 0) {
      return liveArchived.map((p) => ({
        id: p.id,
        repo: p.title,
        displayName: resolveFloorDisplayName(p.id, settings.floorDisplayNames) !== p.id
          ? resolveFloorDisplayName(p.id, settings.floorDisplayNames)
          : resolveFloorDisplayName(p.title, settings.floorDisplayNames),
        workspaceRoot: p.workspaceRoot,
        archivedAt: p.archivedAt,
        threadCount: p.threadCount ?? 0
      }));
    }
    const archivedList = settings.archivedFloors ?? [];
    return archivedList.map((repoKey) => ({
      id: repoKey,
      repo: repoKey,
      displayName: resolveFloorDisplayName(repoKey, settings.floorDisplayNames),
      threadCount: agents.filter((a) => a.id !== "ORCH-01" && a.repo === repoKey).length
    }));
  }, [connStatus, liveProjects, fleetProjects, settings.archivedFloors, settings.floorDisplayNames, agents]);

  const handleArchiveFloor = async (idOrRepo: string, archived: boolean) => {
    const matchedProj = resolveLiveProjectTarget(idOrRepo);
    const { isLive, transport: targetTransport } = resolveProjectTransport(idOrRepo, matchedProj);
    const targetKey = isLive ? (matchedProj?.id ?? idOrRepo) : (matchedProj?.title ?? idOrRepo);
    const repoTitle = matchedProj?.title ?? idOrRepo;
    if (isLive && targetTransport.setProjectArchived) {
      const ok = await targetTransport.setProjectArchived(targetKey, archived);
      if (ok && archived) {
        setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
      }
      return;
    }
    setSettings((prev) => {
      const cur = new Set(prev.archivedFloors ?? []);
      if (archived) cur.add(targetKey);
      else cur.delete(targetKey);
      return { ...prev, archivedFloors: [...cur] };
    });
    if (archived) {
      setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
      setSelectedId((cur) => {
        if (!cur || cur === "ORCH-01") return cur;
        const hit = agents.find((a) => a.id === cur);
        return hit && hit.repo === repoTitle ? null : cur;
      });
    }
    const label = resolveFloorDisplayName(repoTitle, settings.floorDisplayNames);
    showToast(archived ? `[ok] archived floor "${label}" (threads kept)` : `[ok] restored floor "${label}"`);
  };

  const handleRequestDeleteFloor = (idOrRepo: string, displayName: string) => {
    const matchedProj = resolveLiveProjectTarget(idOrRepo);
    const { isLive, transport: targetTransport } = resolveProjectTransport(idOrRepo, matchedProj);
    const targetKey = isLive ? (matchedProj?.id ?? idOrRepo) : (matchedProj?.title ?? idOrRepo);
    const repoTitle = matchedProj?.title ?? idOrRepo;
    if (!isLive && (matchedProj || targetTransport !== transportRef.current || connStatusRef.current !== "demo")) {
      return showToast("[!] Reconnect to the project before deleting it.");
    }
    const threadCount = isLive
      ? (matchedProj?.threadCount ?? allAgents.filter((a) => a.projectId === matchedProj?.id).length)
      : agents.filter((a) => !isStudioStaff(a) && a.repo === repoTitle).length;
    const pathNote = matchedProj?.workspaceRoot ? ` (${matchedProj.workspaceRoot})` : "";
    setDestructive({
      title: `Delete “${displayName}”?`,
      body: isLive
        ? `This permanently deletes the project${pathNote} and all its threads from T3 Code. You’ll lose the conversation history for ${threadCount} thread${threadCount === 1 ? "" : "s"}. Files on disk stay in place.`
        : `This removes the sandbox floor and ${threadCount} agent${threadCount === 1 ? "" : "s"} from this session. Board tasks and shared Hive data stay in place.`,
      confirmLabel: "Delete floor",
      onConfirm: () => {
        if (isLive) {
          const current = resolveProjectTransport(targetKey, matchedProj);
          if (current.transport !== targetTransport || !current.isLive || !targetTransport.deleteProject ||
            (!current.isSecondary && connStatusRef.current !== "connected")) {
            return showToast("[!] The connection changed. Reopen the project before deleting it.");
          }
          void targetTransport.deleteProject(targetKey, true).then((ok) => {
            if (!ok) return showToast("[!] T3 Code did not confirm deletion. Check the project list.");
            setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
          }).catch(() => showToast("[x] Could not delete the project. Check the connection."));
          return;
        }
        if (targetTransport !== transportRef.current || connStatusRef.current !== "demo") {
          return showToast("[!] Reopen the floor from the sandbox to delete it.");
        }
        const removedIds = new Set(agents.filter((a) => !isStudioStaff(a) && a.repo === repoTitle).map((a) => a.id));
        setRemovedSandboxFloors(prev => [...new Set([...prev, repoTitle])]);
        setAgents(prev => prev.filter(a => isStudioStaff(a) || a.repo !== repoTitle));
        setGates((prev) => prev.filter((g) => !removedIds.has(g.agentId)));
        setQuestions((prev) => prev.filter((q) => !removedIds.has(q.agentId)));
        setSelectedId((cur) => (cur && removedIds.has(cur) ? null : cur));
        setSettings((prev) => ({
          ...prev,
          archivedFloors: (prev.archivedFloors ?? []).filter((r) => r !== repoTitle),
          pinnedFloors: (prev.pinnedFloors ?? []).filter((r) => r !== repoTitle)
        }));
        setActiveRepo((cur) => (cur === targetKey || cur === repoTitle ? "all" : cur));
        showToast(`[ok] deleted floor "${displayName}"`);
      }
    });
  };

  const requestRemoval = (kind: "task" | "fact" | "schedule", id: string) => {
    const liveSchedule = kind === "schedule" && connStatus === "connected";
    const item = kind === "task" ? tasks.find(t => t.id === id)?.title
      : kind === "fact" ? facts.find(f => f.id === id)?.text
      : (liveSchedule ? liveAutomations : automations)?.find(a => a.id === id)?.name;
    const target = kind === "schedule" ? (liveSchedule ? "T3 Code" : null) : (hiveOnline ? "Hive" : null);
    const server = transportRef.current;
    setDestructive({
      title: `Delete this ${kind}?`,
      body: `Remove “${item ?? id}” from ${target ?? "this workspace"}. This can’t be undone.`,
      confirmLabel: `Delete ${kind}`,
      onConfirm: async () => {
        try {
          if (kind === "schedule") {
            if (liveSchedule) {
              if (server !== transportRef.current || !await server.deleteScheduledTask?.(id)) throw new Error();
              setLiveAutomations(prev => prev?.filter(a => a.id !== id) ?? null);
            } else setAutomations(prev => prev.filter(a => a.id !== id));
          } else {
            const remove = kind === "task" ? hiveDeleteTask : hiveDeleteFact;
            if (target && (!activeHiveUrl || !await remove(id, activeHiveUrl))) throw new Error();
            if (kind === "task") setTasks(prev => prev.filter(t => t.id !== id));
            else setFacts(prev => prev.filter(f => f.id !== id));
          }
          showToast(`[ok] Deleted ${kind}.`);
        } catch {
          showToast(`[x] Couldn’t delete the ${kind}. Check your connection to ${target} and try again.`);
        }
      }
    });
  };

  const saveFloorDisplayName = (repoKey: string, nextName: string, confirmed = false) => {
    const clean = nextName.trim();
    const matchedSuite = repoSuites.find((s) => s.suiteKey === repoKey || s.projectId === repoKey || s.repo === repoKey);
    const defaultName = repoKey === HQ_FLOOR_KEY ? "Project floors" : (matchedSuite?.repo ?? repoKey);
    if (!confirmed && (!clean || clean === defaultName) && settings.floorDisplayNames?.[repoKey]) {
      setDestructive({
        title: "Reset the floor name?",
        body: `The floor will be called “${defaultName}” on this device. Your repository name stays the same.`,
        confirmLabel: "Reset name",
        onConfirm: () => saveFloorDisplayName(repoKey, "", true)
      });
      return;
    }
    setSettings((prev) => {
      const nextMap = { ...(prev.floorDisplayNames ?? {}) };
      if (!clean || clean === defaultName) {
        delete nextMap[repoKey];
      } else {
        nextMap[repoKey] = clean;
      }
      return { ...prev, floorDisplayNames: nextMap };
    });
    setRenameFloorReq(null);
    showToast(
      !clean || clean === defaultName
        ? `[ok] reset floor name to ${defaultName}`
        : `[ok] renamed floor -> ${clean}`
    );
  };

  const activeSuiteSummary = useMemo(
    () =>
      activeRepo === "all"
        ? undefined
        : repoSuites.find((s) => s.suiteKey === activeRepo || s.projectId === activeRepo || s.repo === activeRepo),
    [activeRepo, repoSuites]
  );

  // Human repo title for repo-scoped views (Tasks Kanban, Hive Memory) so raw projectId UUIDs never leak
  const activeRepoTitle = activeRepo === "all" ? "all" : (activeSuiteSummary?.repo ?? activeRepo);

  const enterRepoSuite = (suiteKeyOrRepo: string, targetAgentId?: string) => {
    setActiveRepo(suiteKeyOrRepo);
    if (targetAgentId) {
      setSelectedId(targetAgentId);
    } else if (selectedId && selectedId !== "ORCH-01") {
      const cur = visibleAgents.find((a) => a.id === selectedId);
      if (!cur || (cur.projectId !== suiteKeyOrRepo && cur.repo !== suiteKeyOrRepo)) {
        setSelectedId(null);
      }
    }
    if (layout === "studio" && page !== "floor" && page !== "tasks") {
      setPage("floor");
    }
  };

  const effectiveWorldId = useMemo(
    () => resolveEffectiveWorldId(settings.skyMode, worldId, skyHour),
    [settings.skyMode, worldId, skyHour]
  );

  // A hidden replay must never override the visible live floor.
  useEffect(() => {
    replayRequest.current++;
    setViewedDvrSessionId(null);
    setViewedDvrEvents([]);
    setDvrReplayMode(false);
  }, [activeHiveUrl, dvrOpen]);

  const activeDvrSessionId = viewedDvrSessionId ?? liveDvrSessionId;
  const activeDvrEvents = viewedDvrSessionId ? viewedDvrEvents : dvrEvents;

  const dvrReplayFrame = useMemo(
    () => (dvrOpen && dvrReplayMode ? reconstructFloorStateAt(activeDvrEvents, dvrCursorTs, visibleAgents) : null),
    [dvrOpen, dvrReplayMode, activeDvrEvents, dvrCursorTs, visibleAgents]
  );

  const activeLayoutKey = activeRepoTitle === "all" ? (repos[0] || "stage-floor") : activeRepoTitle;
  const activeFloorLayout = settings.floorLayouts?.[activeLayoutKey];

  const handleWatchedAgentsChange = useCallback((ids: string[]) => {
    const primaryIds: string[] = [];
    const secondaryIds: string[] = [];
    for (const id of ids) {
      if (!id || id === "ORCH-01" || id === "FRONT-01") continue;
      if (fleetRef.current?.resolveTransportForAgent(id)) {
        secondaryIds.push(id);
      } else {
        primaryIds.push(id);
      }
    }
    transportRef.current.setWatchedThreads?.(primaryIds);
    fleetRef.current?.setWatchedThreads(secondaryIds);
  }, []);

  const floorAgents = useMemo(() => {
    let base: FloorAgent[];
    if (activeRepo === "all") {
      base = visibleAgents;
    } else {
      const matchSuite = repoSuites.find((s) => s.suiteKey === activeRepo || s.projectId === activeRepo || s.repo === activeRepo);
      base = matchSuite?.projectId
        ? visibleAgents.filter((a) => a.projectId === matchSuite.projectId || a.id === "ORCH-01")
        : visibleAgents.filter((a) => a.repo === activeRepo || a.id === "ORCH-01");
    }
    const withLayout = applyFloorLayoutToAgents(base, activeFloorLayout);
    if (!dvrReplayFrame) return withLayout;
    return withLayout.map((ag) => {
      const ov = dvrReplayFrame.agentOverrides[ag.id];
      return ov ? { ...ag, state: ov.state, bubble: ov.bubble } : ag;
    });
  }, [visibleAgents, activeRepo, repoSuites, activeFloorLayout, dvrReplayFrame]);

  const otherRepoGateCount = useMemo(() => {
    if (activeRepo === "all") return 0;
    const visibleIds = new Set(floorAgents.map((a) => a.id));
    return visibleGates.filter((g) => g.status === "pending" && !visibleIds.has(g.agentId)).length;
  }, [activeRepo, floorAgents, visibleGates]);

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

  const openAgentContextMenu = (e: { clientX: number; clientY: number }, agent: FloorAgent) => {
    const isSel = selectedId === agent.id;
    const isSynthetic = agent.id === "ORCH-01" || agent.id === "FRONT-01";
    setCtxMenu({
      x: e.clientX,
      y: e.clientY,
      header: `${agent.name} · ${agent.worktree}`,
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

  const sessionControls = dvrOpen && (
    <SessionDvrBar
      sessions={[
        ...(dvrSessions.some((s) => s.id === liveDvrSessionId)
          ? []
          : [{ id: liveDvrSessionId, title: "Current session", repo: activeRepoTitle, startedAt: dvrEvents[0]?.ts ?? Date.now(), endedAt: null, eventCount: dvrEvents.length }]),
        ...dvrSessions
      ]}
      activeSessionId={activeDvrSessionId}
      events={activeDvrEvents}
      recording={dvrRecording}
      replayMode={dvrReplayMode}
      cursorTs={dvrCursorTs}
      onToggleRecording={() => setDvrRecording((r) => !r)}
      onSelectSession={(id) => {
        const request = ++replayRequest.current;
        if (id === liveDvrSessionId) {
          setViewedDvrSessionId(null);
          setViewedDvrEvents([]);
          setDvrReplayMode(false);
          return;
        }
        if (!hiveOnline || !activeHiveUrl) {
          showToast("[!] Connect Hive to open a saved session.");
          return;
        }
        void hiveGetDvrEvents(id, activeHiveUrl).then(list => {
          if (request !== replayRequest.current) return;
          if (!Array.isArray(list) || !list.length) {
            showToast(list ? "[i] No recorded events in this session." : "[!] The session could not be loaded.");
            return;
          }
          setViewedDvrSessionId(id);
          setViewedDvrEvents(list);
          setDvrCursorTs(list[0].ts);
          setDvrReplayMode(true);
        });
      }}
      onToggleReplayMode={(next) => {
        setDvrReplayMode(next);
        if (!next) {
          replayRequest.current++;
          setViewedDvrSessionId(null);
          setViewedDvrEvents([]);
          setDvrCursorTs(Date.now());
        }
      }}
      onSeekTs={setDvrCursorTs}
      onJumpToAgent={(aid) => setSelectedId(aid)}
      onToast={showToast}
    />
  );

  return (
    <div
      className="rfs-app-shell"
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest("input, textarea, [contenteditable='true']")) return;
        e.preventDefault();
        openWorkspaceContextMenu(e, false);
      }}
    >
      <StudioHeader
        status={connStatus}
        localSync={hiveOnline ? "Hive" : fleetHosts.some(host => host.status === "connected") ? "Fleet" : ""}
        server={localSettings.serverProfiles.find(p => p.id === activeProfile && p.id !== "demo")?.label ??
          lastServerUrl.replace(/^wss?:\/\//, "").split(/[/?#]/)[0]}
        layout={layout}
        isLight={isLight}
        drawerOpen={mobileDrawerOpen}
        drawerActive={!(["floor", "inbox", "thread", "pty", "settings"] as PageId[]).includes(page)}
        home={() => {
          setLayout("studio");
          setPage("floor");
          setActiveRepo("all");
          stageMainRef.current?.scrollTo(0, 0);
        }}
        connect={() => setConnectOpen(true)}
        commands={() => setPaletteOpen(true)}
        changeLayout={setLayout}
        toggleTheme={() => changeTheme(isLight ? "dark" : "light")}
        openDrawer={() => setMobileDrawerOpen(true)}
      />

      {/* DISCONNECTED BANNER */}
      {connStatus === "disconnected" && (
        <div className="conn-banner" role="alert">
          <div className="row">
            <span className="rfs-badge b-fail"><span className="k">[x]</span> disconnected</span>
            <span>{connDetail} — running agents stay alive in t3code.</span>
          </div>
          <div className="row">
            <button className="rfs-btn" type="button" onClick={() => setConnectOpen(true)}>Reconnect...</button>
            <button className="rfs-btn rfs-btn-outline" type="button" onClick={switchToDemo}>Offline Sandbox</button>
          </div>
        </div>
      )}

      {/* MAIN WORKSPACE BODY */}
      <div className="workspace-body">
        {layout === "studio" ? (
          <>
            {/* COLLAPSIBLE STUDIO SIDEBAR */}
            <aside className={`sidebar ${sidebarCollapsed ? "is-collapsed" : ""}`}>
              <div className="sb-head">
                <div className="sb-hide">
                  <div className="sb-title">Workspace</div>
                </div>
                <button
                  className="rfs-btn rfs-btn-sm"
                  type="button"
                  aria-label="Toggle sidebar"
                  aria-expanded={!sidebarCollapsed}
                  title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                  onClick={() => {
                    sidebarUserToggledRef.current = true;
                    setSidebarCollapsed((c) => !c);
                  }}
                >
                  <UiIcon name={sidebarCollapsed ? "chevron-right" : "chevron-left"} size={13} />
                </button>
              </div>

              <div className="sb-scroll">
                {(
                  [
                    ["floor", "Studio floor"],
                    ["wall", "Mission control"],
                    ["thread", "Thread timeline"],
                    ["preview", "Live preview"],
                    ["pty", "Terminals"],
                    ["diffs", "Git changes"],
                    ["inbox", "Approvals"],
                    ["routing", "Model routing"],
                    ["tasks", "Tasks"],
                    ["memory", "Hive memory"],
                    ["mcp", "MCP & schedules"],
                    ["settings", "Settings"]
                  ] as Array<[PageId, string]>
                ).map(([pid, label]) => (
                  <button
                    key={pid}
                    type="button"
                    className="rfs-nav-btn"
                    title={sidebarCollapsed ? label : undefined}
                    aria-label={sidebarCollapsed ? label : undefined}
                    aria-current={page === pid ? "page" : undefined}
                    onClick={() => setPage(pid)}
                  >
                    <NavIcon page={pid} size={18} />
                    <span className="sb-hide">{label}</span>
                    {pid === "inbox" && pendingCount > 0 && <span className="nav-count sb-hide">{pendingCount}</span>}
                  </button>
                ))}

                <div className="sb-div sb-hide">
                  <span>THREADS · {visibleAgents.length}</span>
                  <button className="rfs-btn" type="button" style={{ padding: "1px 6px", fontSize: 11 }} onClick={() => setNewAgentOpen(true)}>
                    + Spawn
                  </button>
                </div>
                <input
                  className="rfs-input sb-hide"
                  aria-label="Filter agents and worktrees"
                  value={searchRoster}
                  onChange={(e) => {
                    serverSearchSeqRef.current += 1;
                    setSearchingServer(false);
                    setSearchRoster(e.target.value);
                    if (e.target.value.trim().length < 2) setServerSearchHits([]);
                  }}
                  placeholder="Find an agent or worktree"
                />
                {connStatus === "connected" && searchRoster.trim().length >= 2 && (
                  <div className="sb-hide" style={{ display: "grid", gap: 4, marginBottom: 6 }}>
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline"
                      disabled={searchingServer}
                      style={{ width: "100%", justifyContent: "center", fontSize: 11, height: 26 }}
                      onClick={async () => {
                        const qStr = searchRoster.trim();
                        const seq = ++serverSearchSeqRef.current;
                        setSearchingServer(true);
                        const hits = (await transportRef.current.searchThreads?.(qStr, 20)) ?? [];
                        if (serverSearchSeqRef.current !== seq) return;
                        setServerSearchHits(hits);
                        setSearchingServer(false);
                        if (hits.length === 0) showToast(`[ok] 0 older server threads matched "${qStr}"`);
                      }}
                    >
                      {searchingServer ? "Searching server history..." : `Search All Server History ("${searchRoster.trim().slice(0, 14)}")`}
                    </button>
                    {serverSearchHits.length > 0 && (
                      <div style={{ display: "grid", gap: 3, padding: 6, borderRadius: 5, border: "1px dashed var(--rfs-line-strong)", background: "var(--rfs-code-bg)" }}>
                        <div className="mono mute" style={{ fontSize: 11 }}>
                          SERVER HISTORY ({serverSearchHits.length})
                        </div>
                        {serverSearchHits.slice(0, 8).map((hit) => (
                          <button
                            key={hit.threadId}
                            type="button"
                            className="roster-row"
                            style={{ padding: "5px 6px", gridTemplateColumns: "minmax(0, 1fr)" }}
                            onClick={() => handleOpenSearchedThread(hit)}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 11, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {hit.title}
                              </div>
                              <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                [{hit.repo}] {hit.snippet || "Open thread"}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div className="sb-hide">
                  <button
                    type="button"
                    className={`repo-suite-btn ${activeRepo === "all" ? "is-active" : ""}`}
                    style={{ marginBottom: 4 }}
                    title={`Open F1 ${hqDisplayName} (right-click to rename)`}
                    onClick={() => {
                      setActiveRepo("all");
                      if (page !== "floor" && page !== "tasks") setPage("floor");
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openHqContextMenu(e);
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      F1 · {hqDisplayName}
                    </span>
                    <span className="t-steel">{repoSuites.length} {repoSuites.length === 1 ? "floor" : "floors"}</span>
                  </button>
                  {repoSuites.map((suite) => {
                    const suiteKey = suite.suiteKey;
                    const q = searchRoster.trim().toLowerCase();
                    const list = suite.agents.filter(
                      (a) =>
                        !q || a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q) || a.worktree.toLowerCase().includes(q)
                    );
                    if (!list.length && q) return null;
                    const repoGates = suite.pendingGates.length;
                    const isSuiteActive = activeRepo === suiteKey || activeRepo === suite.repo;
                    const isCollapsed = Boolean(collapsedFloors[suiteKey]) && !q;
                    return (
                      <div key={suiteKey}>
                        <button
                          type="button"
                          className={`repo-suite-btn ${isSuiteActive ? "is-active" : ""}`}
                          style={isSuiteActive ? { borderColor: suite.theme.accent } : undefined}
                          aria-expanded={!isCollapsed}
                          title={
                            isCollapsed
                              ? `Expand ${suite.theme.floorLabel} · ${suite.displayName} (right-click to manage)`
                              : `Collapse ${suite.theme.floorLabel} · ${suite.displayName} (right-click to manage)`
                          }
                          onClick={() =>
                            setCollapsedFloors((prev) => ({
                              ...prev,
                              [suiteKey]: !prev[suiteKey]
                            }))
                          }
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openSuiteContextMenu(e, suiteKey, true);
                          }}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                            <svg
                              className={`repo-suite-chev ${isCollapsed ? "" : "is-open"}`}
                              viewBox="0 0 12 12"
                              width="10"
                              height="10"
                              aria-hidden="true"
                            >
                              <path
                                d="M4.25 2.5L7.75 6L4.25 9.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.75"
                                strokeLinecap="square"
                                strokeLinejoin="miter"
                              />
                            </svg>
                            <span
                              aria-hidden="true"
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: 1,
                                background: suite.theme.accent,
                                flexShrink: 0
                              }}
                            />
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {suite.theme.floorLabel} · {suite.displayName} ({list.length})
                            </span>
                          </span>
                          {repoGates > 0 ? (
                            <span className="t-warn">[!] {repoGates}</span>
                          ) : (
                            <span className="mute">{isSuiteActive ? "open" : "suite"}</span>
                          )}
                        </button>
                        {!isCollapsed &&
                          (() => {
                            const defaultLimit = q ? 25 : 10;
                            const visibleLimit = expandedSuiteLimits[suiteKey] ?? defaultLimit;
                            let visibleList = list.slice(0, visibleLimit);
                            if (selectedId && !visibleList.some((a) => a.id === selectedId)) {
                              const sel = list.find((a) => a.id === selectedId);
                              if (sel) visibleList = [sel, ...visibleList.slice(0, Math.max(0, visibleLimit - 1))];
                            }
                            const remaining = Math.max(0, list.length - visibleList.length);
                            return (
                              <>
                                {visibleList.map((a) => (
                                  <button
                                    key={a.id}
                                    type="button"
                                    className={`roster-row ${a.id === selectedId ? "is-active" : ""}`}
                                    onClick={() => {
                                      if (a.id === selectedId) {
                                        setSelectedId(null);
                                        return;
                                      }
                                      setSelectedId(a.id);
                                      if (activeRepo !== "all" && activeRepo !== suiteKey && activeRepo !== a.repo) {
                                        setActiveRepo(suiteKey);
                                      }
                                    }}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      openAgentContextMenu(e, a);
                                    }}
                                  >
                                    <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
                                    <div style={{ minWidth: 0 }}>
                                      <div className="row" style={{ justifyContent: "space-between", gap: 4 }}>
                                        <strong style={{ fontSize: 12 }}>
                                          {a.pinnedAt ? "[pin] " : ""}
                                          {a.relationshipToParent === "subagent" ? (
                                            <span className="mono t-steel" style={{ fontSize: 11 }}>[sub] </span>
                                          ) : a.relationshipToParent === "fork" ? (
                                            <span className="mono t-beacon" style={{ fontSize: 11 }}>[fork] </span>
                                          ) : null}
                                          {a.name}
                                        </strong>
                                        <span
                                          className={`rfs-badge ${a.state === "alert" ? "b-warn" : a.state === "typing" ? "b-beacon" : "b-steel"}`}
                                          style={{ padding: "0 4px", fontSize: 11 }}
                                        >
                                          <span className="k">
                                            [{a.state === "alert" ? "gate" : a.state === "typing" ? "run" : a.state === "sleeping" ? "zzz" : "idle"}]
                                          </span>
                                        </span>
                                      </div>
                                      <div className="mono mute" style={{ fontSize: 11 }}>
                                        {a.model} · {a.ctxPct}%
                                      </div>
                                      <div className="ctx-track">
                                        <div className="ctx-fill" style={{ width: `${a.ctxPct}%` }} />
                                      </div>
                                    </div>
                                  </button>
                                ))}
                                {remaining > 0 && (
                                  <button
                                    type="button"
                                    className="rfs-btn rfs-btn-outline"
                                    style={{ width: "100%", justifyContent: "center", margin: "4px 0 6px", fontSize: 11, height: 26 }}
                                    onClick={() =>
                                      setExpandedSuiteLimits((prev) => ({
                                        ...prev,
                                        [suiteKey]: (prev[suiteKey] ?? defaultLimit) + 25
                                      }))
                                    }
                                  >
                                    + Show more ({remaining} remaining)
                                  </button>
                                )}
                              </>
                            );
                          })()}
                      </div>
                    );
                  })}
                </div>
              </div>
            </aside>

            {/* STUDIO MAIN CONTENT REGION */}
            <main ref={stageMainRef} className="stage-main rfs-scroll-region" data-page={page}>
              {page === "floor" && (
                <>
                  <div className={`floor-chat-layout ${floorChatOpen ? "is-chat-open" : ""} ${dvrOpen ? "has-dvr" : ""}`}>
                    <div className="floor-chat-stage">
                  {/* OPTION 2: F1 BUILDING DIRECTORY HQ -> CLICK ANY REPO SUITE TO ENTER FULL 480x272 FLOOR */}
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
                      onOpenInbox={() => setPage("inbox")}
                      onTogglePinFloor={(repo) => void handleTogglePinFloor(repo)}
                      onRestoreFloor={(idOrRepo) => void handleArchiveFloor(idOrRepo, false)}
                      onDeleteFloor={handleRequestDeleteFloor}
                      onContextSuite={(pos, repo) => openSuiteContextMenu(pos, repo, false)}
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
                      dvrOpen={dvrOpen}
                      dvrReplayMode={dvrReplayMode}
                      onToggleDvr={() => setDvrOpen((v) => !v)}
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
                      onOpenInbox={() => setPage("inbox")}
                      onFloorEvent={pushTicker}
                      onToast={showToast}
                      onContextAgent={openAgentContextMenu}
                      onContextFloor={(e) => openWorkspaceContextMenu(e, true)}
                    />
                  )}
                    </div>
                    {floorChatOpen && (
                      <aside className="floor-chat-drawer" aria-label="Live Chat Transcript Drawer">
                        <div className="rfs-card-head" style={{ gap: 8 }}>
                          <div className="row" style={{ gap: 7, minWidth: 0, flexWrap: "nowrap" }}>
                            <AgentPortrait appearance={selectedAgent.appearance} size={24} isLight={isLight} />
                            <div style={{ minWidth: 0 }}>
                              <div className="row" style={{ gap: 5, flexWrap: "nowrap" }}>
                                <strong style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {selectedAgent.name}
                                </strong>
                                <span
                                  className={`rfs-badge ${selectedAgent.state === "alert" ? "b-warn" : selectedAgent.state === "typing" ? "b-beacon" : "b-steel"}`}
                                  style={{ padding: "0 4px", fontSize: 11 }}
                                >
                                  <span className="k">[{selectedAgent.state === "typing" ? "live" : selectedAgent.state}]</span>
                                </span>
                              </div>
                              <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {selectedAgent.model} · {selectedAgent.worktree}
                              </div>
                            </div>
                          </div>
                          <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="rfs-btn rfs-btn-outline"
                              style={{ padding: "2px 7px", fontSize: 11 }}
                              onClick={() => setPage("thread")}
                            >
                              Full Thread
                            </button>
                            <button
                              type="button"
                              className="rfs-btn rfs-btn-outline"
                              style={{ padding: "2px 7px", fontSize: 11 }}
                              aria-label="Close Live Chat drawer"
                              onClick={() => setFloorChatOpen(false)}
                            >
                              ×
                            </button>
                          </div>
                        </div>
                        <LiveTranscript
                          compact
                          agent={selectedAgent}
                          turns={turns}
                          pendingGates={visibleGates}
                          pendingQuestions={visibleQuestions}
                          isHydrating={hydratingThreadId === selectedAgent.id}
                          onInterrupt={() => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id)}
                          onRunInTerminal={(cmd) => {
                            void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
                              if (ok) setPage("pty");
                            });
                          }}
                          onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
                          onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
                          onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
                          onImplementPlan={(planId) => handleImplementPlan(selectedAgent.id, planId)}
                          onRequestPlanRevision={() => {
                            setComposerText("Please revise the plan: ");
                            setComposerCursor(24);
                            composerInputRef.current?.focus();
                          }}
                          onOpenSubagentThread={handleOpenFamilyThread}
                          onFetchTurnItemDetail={
                            selectedAgentLive && getTransportForAgent(selectedAgent.id).fetchTurnItemDetail
                              ? (itemId) => getTransportForAgent(selectedAgent.id).fetchTurnItemDetail!(selectedAgent.id, itemId)
                              : undefined
                          }
                          hasMoreHistory={Boolean(hasMoreHistoryByThread[selectedAgent.id])}
                          onLoadEarlierHistory={
                            selectedAgentLive && getTransportForAgent(selectedAgent.id).loadEarlierHistory
                              ? () => getTransportForAgent(selectedAgent.id).loadEarlierHistory!(selectedAgent.id)
                              : undefined
                          }
                        />
                      </aside>
                    )}
                  </div>

                  {sessionControls}

                  {/* FLOATING T3CODE COMPOSER (slims to 1 line when idle with no bay selected) */}
                  {(() => {
                    const composerExpanded = Boolean(
                      selectedId || composerFocused || composerText.trim() || composerAtts.length > 0 || composerDrag
                    );
                    return (
                      <form
                        className={`composer-card t3-assist-wrap ${composerExpanded ? "" : "is-compact"} ${composerDrag ? "is-drop-active" : ""} ${floorChatOpen ? "is-wide" : ""}`}
                        onFocus={() => setComposerFocused(true)}
                        onBlur={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setComposerFocused(false);
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setComposerDrag(true);
                        }}
                        onDragLeave={() => setComposerDrag(false)}
                        onDrop={async (e) => {
                          e.preventDefault();
                          setComposerDrag(false);
                          if (!e.dataTransfer.files?.length) return;
                          const { attachments, rejected } = await readFilesAsAttachments(e.dataTransfer.files, composerAtts.length);
                          if (attachments.length > 0) setComposerAtts((prev) => [...prev, ...attachments]);
                          if (rejected.length > 0) showToast(`[!] skipped: ${rejected.join(", ")}`);
                        }}
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const v = composerText.trim();
                          if (!v && composerAtts.length === 0) return;
                          const ok = await sendAgentTurn(selectedAgent.id, v || `Attached ${composerAtts.length} file(s)`, {
                            permissionMode: selectedAgent.permissionMode,
                            worktree: composerWt,
                            attachments: composerAtts,
                            ...(connStatus === "connected" && selectedAgent.state === "typing" ? { dispatchMode: "queue" } : {})
                          });
                          if (!ok) return;
                          setComposerText("");
                          setComposerCursor(0);
                          setComposerAtts([]);
                        }}
                      >
                        <ComposerAssistPopover
                          isOpen={floorAssist.isOpen}
                          triggerKind={floorAssist.triggerKind}
                          items={floorAssist.items}
                          activeIdx={floorAssist.activeIdx}
                          onHover={floorAssist.setActiveIdx}
                          onSelect={floorAssist.selectItem}
                        />
                        {composerExpanded && (
                          <div className="row" style={{ fontSize: 12 }}>
                            <span className="mute">Target</span>
                            <AgentPortrait appearance={selectedAgent.appearance} size={28} isLight={isLight} />
                            <strong title={selectedAgent.id}>
                              {selectedId
                                ? `${selectedAgent.name} (${formatShortAgentId(selectedAgent.id)})`
                                : `${selectedAgent.name} (default)`}
                            </strong>
                            <span className="rfs-badge b-steel"><span className="k">[{selectedAgent.cli}]</span> {selectedAgent.model}</span>
                            <div className="rfs-seg" role="group" aria-label="Floor interaction mode">
                              <button
                                type="button"
                                className="rfs-seg-btn"
                                aria-pressed={(selectedAgent.interactionMode ?? "default") === "default"}
                                onClick={() => void handleSetInteractionMode(selectedAgent.id, "default")}
                              >
                                Build
                              </button>
                              <button
                                type="button"
                                className="rfs-seg-btn"
                                aria-pressed={selectedAgent.interactionMode === "plan"}
                                onClick={() => void handleSetInteractionMode(selectedAgent.id, "plan")}
                              >
                                Plan
                              </button>
                            </div>
                            <RfsSelect
                              compact
                              value={selectedAgent.permissionMode}
                              ariaLabel="Agent supervision mode"
                              options={PERMISSION_MODE_OPTIONS}
                              onChange={(mode) => {
                                void handleSetRuntimeMode(selectedAgent.id, mode);
                              }}
                            />
                            <button
                              className="rfs-btn"
                              type="button"
                              aria-pressed={composerWt}
                              style={{ padding: "3px 7px", fontSize: 11, fontFamily: "var(--rfs-font-mono)" }}
                              onClick={() => setComposerWt((w) => !w)}
                            >
                              {composerWt ? "[wt] isolated" : "[wt] shared"}
                            </button>
                            <span className="spacer" />
                            <AttachButton
                              currentCount={composerAtts.length}
                              onAdd={(items) => setComposerAtts((prev) => [...prev, ...items])}
                              onToast={showToast}
                            />
                            <button className="rfs-btn" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => setPage("thread")}>
                              <span>Open Thread</span>
                              <UiIcon name="arrow-right" size={11} />
                            </button>
                          </div>
                        )}
                        {composerExpanded && (
                          <QuickPromptBar
                            compact
                            templates={promptTemplates}
                            onPick={(tpl) => {
                              setComposerText((prev) => {
                                const next = prev.trim() ? `${prev.trimEnd()}\n${tpl}` : tpl;
                                setComposerCursor(next.length);
                                return next;
                              });
                              composerInputRef.current?.focus();
                            }}
                            onAddTemplate={handleAddPromptTemplate}
                            onRemoveTemplate={handleRemovePromptTemplate}
                          />
                        )}
                        <AttachmentTray
                          attachments={composerAtts}
                          onRemove={(id) => setComposerAtts((prev) => prev.filter((a) => a.id !== id))}
                        />
                        <div className="row composer-input-row" style={{ alignItems: "flex-end", gap: 8, flexWrap: "nowrap" }}>
                          <div className="composer-input-field">
                            {!composerExpanded && (
                              <span
                                className="row"
                                style={{ gap: 6, flexShrink: 0, alignSelf: "center" }}
                                title="Routes to Studio Director unless a specific bay is selected"
                              >
                                <AgentPortrait appearance={selectedAgent.appearance} size={28} isLight={isLight} />
                              </span>
                            )}
                            <textarea
                              ref={composerInputRef} aria-label={`Message ${selectedAgent.name}`}
                              className="composer-input"
                              style={{ flex: 1, minHeight: "var(--studio-control)" }}
                              rows={1}
                              value={composerText}
                              onChange={(e) => {
                                setComposerText(e.target.value);
                                setComposerCursor(e.target.selectionStart ?? e.target.value.length);
                              }}
                              onClick={(e) => setComposerCursor(e.currentTarget.selectionStart ?? composerText.length)}
                              onKeyUp={(e) => setComposerCursor(e.currentTarget.selectionStart ?? composerText.length)}
                              onPaste={(e) =>
                                void handleClipboardFiles(
                                  e,
                                  composerAtts.length,
                                  (items) => setComposerAtts((prev) => [...prev, ...items]),
                                  showToast
                                )
                              }
                              onKeyDown={(e) => {
                                if (floorAssist.handleKeyDown(e)) return;
                                if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
                                  e.preventDefault();
                                  e.currentTarget.form?.requestSubmit();
                                }
                              }}
                              placeholder={
                                !selectedId
                                  ? "Message Director (/skills, @files)..."
                                  : selectedAgent.id === "ORCH-01"
                                    ? "Ask Director (/skills, @files)..."
                                    : `Message ${selectedAgent.name} (/skills, @files)...`
                              }
                            />
                          </div>
                          {composerVoice.supported && (
                            <button
                              className={`rfs-btn ${composerVoice.listening ? "rfs-btn-fault" : "rfs-btn-outline"}`}
                              type="button"
                              aria-pressed={composerVoice.listening}
                              title={composerVoice.listening ? "Stop voice dictation" : "Dictate prompt with microphone"}
                              style={{ flexShrink: 0 }}
                              onClick={composerVoice.toggle}
                            >
                              <ActionLabel labels={["Mic", "[rec]"]} current={composerVoice.listening} />
                            </button>
                          )}
                          <button
                            className={`rfs-btn ${floorChatOpen ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                            type="button"
                            aria-pressed={floorChatOpen}
                            title="Toggle live chat transcript beside the 2D floor"
                            style={{ flexShrink: 0 }}
                            onClick={() => setFloorChatOpen((v) => !v)}
                          >
                            <span>Live Chat</span>
                          </button>
                          <button className="rfs-btn rfs-btn-horizon" type="submit" style={{ flexShrink: 0 }}>
                            <span>Send</span>
                            <UiIcon name="arrow-right" size={12} />
                          </button>
                        </div>
                      </form>
                    );
                  })()}
                </>
              )}

              {page === "wall" && (
                <MissionControlView
                  agents={visibleAgents}
                  turns={turns}
                  gates={visibleGates}
                  questions={visibleQuestions}
                  dvrEvents={activeDvrEvents}
                  connectedHosts={connectedHosts}
                  isLight={isLight}
                  pinnedTileIds={wallPinnedIds}
                  onPinnedTileIdsChange={setWallPinnedIds}
                  onWatchedAgentsChange={handleWatchedAgentsChange}
                  onSendTurn={(aid, text, dispatchMode) =>
                    void sendAgentTurn(aid, text, { stayOnPage: true, dispatchMode })
                  }
                  onStopAgent={(aid) => void getTransportForAgent(aid).interruptTurn(aid)}
                  onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
                  onAnswerQuestion={(_aid, reqId, ans) => handleRespondQuestion(reqId, ans)}
                  onDismissQuestion={(_aid, reqId) => handleDismissQuestion(reqId)}
                  onImplementPlan={(aid, planId) => handleImplementPlan(aid, planId)}
                  onJumpToAgent={(aid) => {
                    setSelectedId(aid);
                    setPage("thread");
                  }}
                  onFetchToolDetail={(aid, itemId) =>
                    getTransportForAgent(aid).fetchTurnItemDetail?.(aid, itemId) ?? Promise.resolve(false)
                  }
                />
              )}

              {page === "preview" && (
                <LivePreviewView
                  agents={visibleAgents}
                  selectedAgentId={selectedAgent?.id ?? null}
                  isLight={isLight}
                  isLiveConnected={connStatus === "connected"}
                  onSelectAgent={(aid) => setSelectedId(aid)}
                  onListPreviews={(tid) =>
                    getTransportForAgent(tid).listPreviews?.(tid) ?? Promise.resolve([])
                  }
                  onOpenPreview={(tid, url, vp: PreviewViewportPreset) =>
                    getTransportForAgent(tid).openPreview?.(tid, url, vp) ?? Promise.resolve(null)
                  }
                  onResizePreview={(tid, tabId, vp: PreviewViewportPreset) =>
                    getTransportForAgent(tid).resizePreview?.(tid, tabId, vp) ?? Promise.resolve(null)
                  }
                  onClosePreview={(tid, tabId) =>
                    getTransportForAgent(tid).closePreview?.(tid, tabId) ?? Promise.resolve(false)
                  }
                  onSendAnnotatedToAgent={(aid, prompt, attachment) => {
                    setSelectedId(aid);
                    void sendAgentTurn(aid, prompt, { stayOnPage: true, attachments: [attachment] });
                    showToast(`[ok] sent annotated preview snapshot to ${allAgents.find((a) => a.id === aid)?.name ?? aid}`);
                  }}
                  onToast={showToast}
                />
              )}

              {page === "thread" && (
                <ThreadTimelineView
                  agent={selectedAgent}
                  repoIndex={Math.max(0, repos.indexOf(selectedAgent.repo))}
                  turns={turns}
                  checkpoints={checkpoints}
                  pendingGates={visibleGates}
                  pendingQuestions={visibleQuestions}
                  modelCatalog={modelCatalog}
                  skills={activeSkills}
                  isHydrating={hydratingThreadId === selectedAgent.id}
                  onSendTurn={(text, attachments, dispatchMode) =>
                    sendAgentTurn(selectedAgent.id, text, { stayOnPage: true, attachments, dispatchMode })
                  }
                  onToast={showToast}
                  onInterrupt={() => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id)}
                  onRunInTerminal={(cmd) => {
                    void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
                      if (ok) setPage("pty");
                    });
                  }}
                  onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
                  onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
                  onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
                  onImplementPlan={(planId) => handleImplementPlan(selectedAgent.id, planId)}
                  onSetInteractionMode={(m) => handleSetInteractionMode(selectedAgent.id, m)}
                  onSetRuntimeMode={(m) => handleSetRuntimeMode(selectedAgent.id, m)}
                  onUpdateModel={(mid, think, opt) => handleUpdateThreadModel(selectedAgent.id, mid, think, opt)}
                  onSearchFiles={(q) => handleSearchProjectEntries(selectedAgent.id === "ORCH-01" ? selectedAgent.repo : selectedAgent.id, q)}
                  onTogglePinThread={() => handleTogglePinThread(selectedAgent)}
                  onToggleSettleThread={() => handleToggleSettleThread(selectedAgent)}
                  onArchiveThread={() => handleArchiveThread(selectedAgent)}
                  onUnarchiveThread={() => handleUnarchiveThread(selectedAgent)}
                  onRenameThread={(nextTitle) => handleRenameThread(selectedAgent, nextTitle)}
                  onDeleteThread={() => handleRequestDeleteThread(selectedAgent)}
                  onPreviewCheckpointDiff={
                    selectedAgentLive && getTransportForAgent(selectedAgent.id).getTurnDiff
                      ? (ckpt) => {
                          const toTurn = ckpt.turnCount ?? ckpt.num;
                          return getTransportForAgent(selectedAgent.id).getTurnDiff!(selectedAgent.id, Math.max(0, toTurn - 1), toTurn);
                        }
                      : undefined
                  }
                  onFetchTurnItemDetail={
                    selectedAgentLive && getTransportForAgent(selectedAgent.id).fetchTurnItemDetail
                      ? (itemId) => getTransportForAgent(selectedAgent.id).fetchTurnItemDetail!(selectedAgent.id, itemId)
                      : undefined
                  }
                  hasMoreHistory={Boolean(hasMoreHistoryByThread[selectedAgent.id])}
                  onLoadEarlierHistory={
                    selectedAgentLive && getTransportForAgent(selectedAgent.id).loadEarlierHistory
                      ? () => getTransportForAgent(selectedAgent.id).loadEarlierHistory!(selectedAgent.id)
                      : undefined
                  }
                  promptTemplates={promptTemplates}
                  onAddPromptTemplate={handleAddPromptTemplate}
                  onRemovePromptTemplate={handleRemovePromptTemplate}
                  scrollParentRef={stageMainRef}
                  family={familyByThread[selectedAgent.id] ?? null}
                  familyLoading={loadingFamilyThreadId === selectedAgent.id}
                  onRefreshFamily={() => void fetchThreadFamily(selectedAgent.id)}
                  onSelectFamilyThread={handleOpenFamilyThread}
                  onRequestRollback={(ckpt) =>
                    setDestructive({
                      title: `Roll back to checkpoint #${ckpt.num}?`,
                      body: `Resets ${selectedAgent.worktree} to "${ckpt.summary}". Uncommitted edits after this checkpoint will be discarded.`,
                      confirmLabel: "Rollback Checkpoint",
                      onConfirm: () => void getTransportForAgent(selectedAgent.id).rollbackCheckpoint(selectedAgent.id, ckpt.id)
                    })
                  }
                  onOpenDiffs={() => setPage("diffs")}
                  onOpenTerminal={() => setPage("pty")}
                />
              )}

              {page === "pty" && (
                <Suspense fallback={<p role="status">Loading terminals…</p>}>
                <TerminalDeck
                  onConfirm={setDestructive}
                  agents={visibleAgents}
                  selectedId={selectedAgent.id}
                  activeRepo={activeRepo}
                  isLight={isLight}
                  isLiveConnected={selectedAgentLive}
                  onAttachTerminal={(aid) => getTransportForAgent(aid).attachTerminal?.(aid)}
                  onSelectAgent={setSelectedId}
                  onSendCommand={(aid, cmd) => getTransportForAgent(aid).sendTerminalInput(aid, cmd)}
                  onFeedToThread={(aid, snippet) => {
                    setSelectedId(aid);
                    setComposerText(`Terminal output from ${aid}:\n${snippet}`);
                    setPage("floor");
                    showToast(`[ok] attached terminal tail to ${aid} composer`);
                  }}
                />
                </Suspense>
              )}

              {page === "diffs" && (
                <DiffViewer
                  agent={selectedAgent}
                  repoIndex={Math.max(0, repos.indexOf(selectedAgent.repo))}
                  liveDiff={diffsByAgent[selectedAgent.id]}
                  isLiveConnected={selectedAgentLive}
                  isLoading={loadingDiffAgentId === selectedAgent.id}
                  vcsStatus={vcsStatusByAgent[selectedAgent.id] ?? null}
                  vcsBranches={vcsBranchesByAgent[selectedAgent.id] ?? []}
                  onRefresh={() => {
                    if (selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01") {
                      if (selectedAgentLive) {
                        setLoadingDiffAgentId(selectedAgent.id);
                        getTransportForAgent(selectedAgent.id).requestDiffPreview?.(selectedAgent.id);
                      }
                      void fetchVcsForAgent(selectedAgent.id);
                    }
                  }}
                  onSwitchBranch={
                    selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01" && getTransportForAgent(selectedAgent.id).switchVcsBranch
                      ? async (refName) => {
                          const ok = await getTransportForAgent(selectedAgent.id).switchVcsBranch!(selectedAgent.id, refName);
                          if (ok) {
                            setAgents((prev) => prev.map((a) => (a.id === selectedAgent.id ? { ...a, worktree: refName } : a)));
                            void fetchVcsForAgent(selectedAgent.id);
                          }
                          return ok;
                        }
                      : undefined
                  }
                  onCreateBranch={
                    selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01" && getTransportForAgent(selectedAgent.id).createVcsBranch
                      ? async (refName) => {
                          const ok = await getTransportForAgent(selectedAgent.id).createVcsBranch!(selectedAgent.id, refName);
                          if (ok) {
                            setAgents((prev) => prev.map((a) => (a.id === selectedAgent.id ? { ...a, worktree: refName } : a)));
                            void fetchVcsForAgent(selectedAgent.id);
                          }
                          return ok;
                        }
                      : undefined
                  }
                  onPullBranch={
                    selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01" && getTransportForAgent(selectedAgent.id).pullVcsBranch
                      ? async () => {
                          const ok = await getTransportForAgent(selectedAgent.id).pullVcsBranch!(selectedAgent.id);
                          if (ok) void fetchVcsForAgent(selectedAgent.id);
                          return ok;
                        }
                      : undefined
                  }
                  onCommitPush={
                    selectedAgentLive
                      ? () => void getTransportForAgent(selectedAgent.id).runGitAction?.(selectedAgent.id, "commit_push")
                      : undefined
                  }
                  onOpenPr={
                    selectedAgentLive
                      ? () => void getTransportForAgent(selectedAgent.id).runGitAction?.(selectedAgent.id, "commit_push_pr")
                      : undefined
                  }
                  onToast={showToast}
                  onRequestDropWorktree={() =>
                    setDestructive({
                      title: `DROP WORKTREE ${selectedAgent.worktree}?`,
                      body: `Permanently removes the isolated worktree directory for ${selectedAgent.name}. This cannot be undone.`,
                      confirmLabel: "Drop Worktree",
                      onConfirm: () => {
                        const tr = getTransportForAgent(selectedAgent.id);
                        if (selectedAgentLive && tr.removeWorktree) {
                          void tr.removeWorktree(selectedAgent.id);
                        } else {
                          showToast(`[ok] dropped worktree ${selectedAgent.worktree}`);
                        }
                      }
                    })
                  }
                />
              )}

              {page === "inbox" && (
                <ApprovalInboxView
                  gates={visibleGates}
                  questions={visibleQuestions}
                  agents={visibleAgents}
                  onResolve={(id, d, always) => void handleResolveGate(id, d, always)}
                  onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
                  onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
                  onOpenThread={(agentId) => {
                    setSelectedId(agentId);
                    setLayout("studio");
                    setPage("thread");
                  }}
                  onJumpToFloor={(repo, agentId) => {
                    setLayout("studio");
                    setPage("floor");
                    enterRepoSuite(repo, agentId);
                  }}
                />
              )}

              {page === "routing" && (
                <DirectorRoutingView
                  agents={visibleAgents}
                  providers={providers}
                  tiers={tiers}
                  modelCatalog={modelCatalog}
                  isLiveConnected={connStatus === "connected"}
                  swarmRuns={swarmRuns}
                  connectedHosts={connectedHosts}
                  activeRepo={activeRepoTitle === "all" ? repos[0] || "stage-floor" : activeRepoTitle}
                  onLaunchSwarm={(opts) => void launchDirectorSwarm(opts)}
                  onStopSwarm={stopDirectorSwarm}
                  onJumpToAgent={(aid) => {
                    setSelectedId(aid);
                    setPage("thread");
                  }}
                  onUpdateProviders={setProviders}
                  onUpdateTiers={setTiers}
                  onRefreshUsage={() => transportRef.current.requestUsageSummary?.()}
                  onUpdateAgentModel={(agentId, providerId, modelOption, thinkingLevel) => {
                    const pLow = providerId.toLowerCase();
                    const cliForProv = pLow.includes("codex")
                      ? "codex-cli"
                      : pLow.includes("gemini") || pLow.includes("antigravity")
                        ? "antigravity"
                        : pLow.includes("ollama") || pLow.includes("opencode")
                          ? "opencode"
                          : pLow.includes("claude")
                            ? "claude-code"
                            : providerId;
                    setAgents((prev) =>
                      prev.map((a) =>
                        a.id === agentId
                          ? {
                              ...a,
                              providerId,
                              providerInstanceId: modelOption.instanceId ?? a.providerInstanceId,
                              cli: cliForProv,
                              model: modelOption.label,
                              thinkingLevel
                            }
                          : a
                      )
                    );
                    if (agentId !== "ORCH-01" && agentId !== "FRONT-01") {
                      void transportRef.current.updateThreadModel?.(agentId, modelOption.id, thinkingLevel, {
                        providerId,
                        instanceId: modelOption.instanceId,
                        effortKey: modelOption.effortKey
                      });
                    } else {
                      showToast(`[ok] ${agentId} -> ${modelOption.label} [think: ${thinkingLevel}]`);
                    }
                  }}
                  onDispatchAll={(msg) => {
                    setFacts((prev) => [
                      { id: `f-${Date.now()}`, author: "ORCH-01", text: msg, timestamp: new Date().toTimeString().slice(0, 5) },
                      ...prev
                    ]);
                    showToast(`[orch] ${msg}`);
                  }}
                />
              )}

              {page === "tasks" && (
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
                    const id = `tsk-${tasks.length + 1}-${Date.now().toString().slice(-3)}`;
                    setTasks((prev) => [
                      { id, col: 0, title, tag: "queued", repo, priority },
                      ...prev
                    ]);
                    if (hiveOnline) void hiveCreateTask({ id, title, repo, priority, col: 0, tag: "queued" });
                    pushTicker(`Added Kanban task [${priority}] (${repo}): "${title}"`);
                  }}
                  onEditTask={(id, title) => {
                    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)));
                    if (hiveOnline) void hivePatchTask(id, { title });
                    showToast(`[ok] updated ${id}`);
                  }}
                  onCyclePriority={(id) => {
                    const order: Array<"p0" | "p1" | "p2"> = ["p0", "p1", "p2"];
                    let nextPrio: "p0" | "p1" | "p2" = "p1";
                    setTasks((prev) =>
                      prev.map((t) => {
                        if (t.id !== id) return t;
                        nextPrio = order[(order.indexOf(t.priority ?? "p1") + 1) % order.length];
                        return { ...t, priority: nextPrio };
                      })
                    );
                    if (hiveOnline) void hivePatchTask(id, { priority: nextPrio });
                  }}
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
                  onMoveTaskToCol={(id, col) => {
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
                  }}
                  onDeleteTask={id => requestRemoval("task", id)}
                  onToggleArchiveTask={(id) => {
                    const target = tasks.find((t) => t.id === id);
                    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, archived: !t.archived } : t)));
                    if (hiveOnline && target) void hivePatchTask(id, { archived: !target.archived });
                  }}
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
                    const moveCol = (nextCol: 0 | 1 | 2) => {
                      setTasks((prev) =>
                        prev.map((t) =>
                          t.id === task.id
                            ? {
                                ...t,
                                col: nextCol,
                                agentId: nextCol === 0 ? undefined : t.agentId,
                                tag: nextCol === 2 ? "ready" : nextCol === 0 ? "queued" : owner?.worktree ?? t.tag
                              }
                            : t
                        )
                      );
                      if (hiveOnline) void hivePatchTask(task.id, { col: nextCol, ...(nextCol === 0 ? { agentId: null } : {}) });
                    };
                    setCtxMenu({
                      x: e.clientX,
                      y: e.clientY,
                      header: `${task.id} · ${task.repo ?? owner?.repo ?? "kanban"}`,
                      items: [
                        ...(task.col === 0
                          ? [{ id: "kt-dir", label: "Director Auto-Assign", icon: "arrow-right" as const, onSelect: () => void sendAgentTurn("ORCH-01", `move task ${task.id} to worktree`, { stayOnPage: true }) }]
                          : []),
                        ...(task.col !== 0
                          ? [{ id: "kt-c0", label: "Move to Queued", icon: "arrow-left" as const, onSelect: () => moveCol(0) }]
                          : []),
                        ...(task.col !== 1
                          ? [{ id: "kt-c1", label: "Move to In Worktrees", icon: "arrow-right" as const, onSelect: () => moveCol(1) }]
                          : []),
                        ...(task.col !== 2
                          ? [{ id: "kt-c2", label: "Move to Ready to Merge", icon: "arrow-right" as const, onSelect: () => moveCol(2) }]
                          : []),
                        { type: "separator" as const },
                        { id: "kt-edit", label: "Edit Title", onSelect: onStartEdit },
                        {
                          id: "kt-prio",
                          label: "Cycle Priority (p0 / p1 / p2)",
                          hint: `[${task.priority ?? "p1"}]`,
                          onSelect: () => {
                            const order: Array<"p0" | "p1" | "p2"> = ["p0", "p1", "p2"];
                            const nextPrio = order[(order.indexOf(task.priority ?? "p1") + 1) % order.length];
                            setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, priority: nextPrio } : t)));
                            if (hiveOnline) void hivePatchTask(task.id, { priority: nextPrio });
                          }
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
                          onSelect: () => {
                            setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, archived: !t.archived } : t)));
                            if (hiveOnline) void hivePatchTask(task.id, { archived: !task.archived });
                          }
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
              )}

              {page === "memory" && (
                <HiveMemoryView
                  facts={facts}
                  agents={visibleAgents}
                  tasks={tasks}
                  activeRepo={activeRepoTitle}
                  handoffs={hiveHandoffs}
                  projectRules={projectRules}
                  hiveOnline={hiveOnline}
                  hiveDbPath={hiveDbPath}
                  onAddFact={(text, repo) => {
                    const id = `f-${Date.now()}`;
                    const timestamp = new Date().toTimeString().slice(0, 5);
                    setFacts((prev) => [{ id, author: "OPERATOR", repo, text, timestamp }, ...prev]);
                    if (hiveOnline) {
                      void hivePinFact({ id, author: "OPERATOR", text, repo, timestamp });
                    }
                    showToast(`[ok] pinned fact (${repo === "all" ? "global" : repo})`);
                  }}
                  onDeleteFact={id => requestRemoval("fact", id)}
                  onSearchFacts={(q) => searchHiveFacts(q)}
                  onPostHandoff={(toAgent, summary, repo) => {
                    const localItem: HiveHandoff = {
                      id: `ho-${Date.now()}`,
                      fromAgent: "OPERATOR",
                      toAgent,
                      repo,
                      kind: "handoff",
                      summary,
                      body: "",
                      status: "unread",
                      timestamp: new Date().toTimeString().slice(0, 5)
                    };
                    setHiveHandoffs((prev) => [localItem, ...prev]);
                    if (hiveOnline) {
                      void hivePostHandoff({ fromAgent: "OPERATOR", toAgent, repo, kind: "handoff", summary });
                    }
                    showToast(`[ok] posted handoff -> ${toAgent}`);
                  }}
                  onAckHandoff={(id, status) => {
                    setHiveHandoffs((prev) => prev.map((h) => (h.id === id ? { ...h, status } : h)));
                    if (hiveOnline) void hiveAckHandoff(id, status);
                  }}
                  onSaveProjectRules={(repo, rules) => {
                    setProjectRules((prev) => ({ ...prev, [repo]: rules }));
                    if (hiveOnline) void hiveSaveProjectRules(repo, rules);
                    showToast(`[ok] saved project rules for ${repo}`);
                  }}
                  onSendBriefToAgent={(brief) => {
                    setComposerText(brief);
                    setPage("floor");
                    showToast(`[ok] loaded Context Brief into ${selectedAgent.name} composer`);
                  }}
                  onContextFact={(e, fact) => {
                    setCtxMenu({
                      x: e.clientX,
                      y: e.clientY,
                      header: `${fact.author} · ${fact.repo && fact.repo !== "all" ? fact.repo : "global"}`,
                      items: [
                        {
                          id: "hf-copy",
                          label: "Copy Fact",
                          onSelect: () => {
                            void copyText(fact.text, showToast);
                          }
                        },
                        {
                          id: "hf-send",
                          label: `Load into ${selectedAgent.name} Composer`,
                          icon: "arrow-right",
                          onSelect: () => {
                            setComposerText(`Context fact [${fact.author}]: ${fact.text}`);
                            setPage("floor");
                          }
                        },
                        { type: "separator" },
                        {
                          id: "hf-del",
                          label: "Delete Fact",
                          icon: "close",
                          danger: true,
                          onSelect: () => requestRemoval("fact", fact.id)
                        }
                      ]
                    });
                  }}
                  onRefreshHive={requestHiveSync}
                  onToast={showToast}
                />
              )}

              {page === "mcp" && (
                <McpAndAutomationsView
                  automations={connStatus === "connected" ? (liveAutomations ?? []) : automations}
                  repos={repos}
                  liveTools={liveTools}
                  isLiveConnected={connStatus === "connected"}
                  cliConfigs={hiveCliConfigs}
                  cronRuns={hiveCronRuns}
                  hiveOnline={hiveOnline}
                  onRefreshTools={() => transportRef.current.requestToolsList?.()}
                  onCreateAutomation={(input) => {
                    if (connStatus === "connected" && transportRef.current.createScheduledTask) {
                      void transportRef.current.createScheduledTask(input);
                    } else {
                      const trigger =
                        input.scheduleKind === "fixed_time"
                          ? `daily ${input.timeOfDay || "09:00"}`
                          : `every ${input.everyMinutes ?? 60}m`;
                      setAutomations((prev) => [
                        {
                          id: `au-${Date.now()}`,
                          name: input.title,
                          trigger,
                          route: `${input.repo ?? "stage-floor"} · local`,
                          repo: input.repo ?? "stage-floor",
                          prompt: input.prompt,
                          enabled: true
                        },
                        ...prev
                      ]);
                      showToast(`[ok] created scheduled task ${input.title}`);
                    }
                  }}
                  onToggleAutomation={(id, nextEnabled) => {
                    if (connStatus === "connected" && transportRef.current.toggleScheduledTask) {
                      setLiveAutomations((prev) =>
                        prev ? prev.map((a) => (a.id === id ? { ...a, enabled: nextEnabled } : a)) : prev
                      );
                      void transportRef.current.toggleScheduledTask(id, nextEnabled);
                    } else {
                      setAutomations((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: nextEnabled } : a)));
                    }
                  }}
                  onRunAutomation={(a) => {
                    if (connStatus === "connected" && transportRef.current.runScheduledTaskNow) {
                      void transportRef.current.runScheduledTaskNow(a.id);
                    }
                    const run: HiveCronRun = {
                      id: `run-${Date.now()}`,
                      automationId: a.id,
                      name: a.name,
                      route: a.route,
                      outcome: "ok",
                      summary:
                        connStatus === "connected"
                          ? `Dispatched scheduledTasks.runNow -> ${a.route}`
                          : `Triggered manually from studio -> ${a.route}`,
                      durationMs: 42,
                      ranAt: new Date().toISOString().slice(0, 16).replace("T", " ")
                    };
                    setHiveCronRuns((prev) => [run, ...prev]);
                    if (hiveOnline) {
                      void hiveRecordCronRun({
                        automationId: a.id,
                        name: a.name,
                        route: a.route,
                        outcome: "ok",
                        summary: run.summary,
                        durationMs: run.durationMs
                      });
                    }
                    if (connStatus !== "connected") {
                      showToast(`[ok] triggered ${a.name} -> ${a.route}`);
                    }
                  }}
                  onDeleteAutomation={id => requestRemoval("schedule", id)}
                  onToast={showToast}
                />
              )}

              {page === "settings" && (
                <SettingsView
                  settings={settings}
                  localSettings={localSettings}
                  repos={repos}
                  providers={providers}
                  isLight={isLight}
                  activeProfileId={activeProfile}
                  connStatus={connStatus}
                  desktopBackends={desktopBackends}
                  hiveOnline={hiveOnline}
                  onSyncHive={requestHiveSync}
                  hiveEnabled={!!activeHiveUrl}
                  onConfirm={setDestructive}
                  onEnsureDesktopBackends={(lan) => {
                    void ensureDesktopBackends(lan).then((st) => {
                      if (!st) return showToast("[x] Could not check desktop services.");
                      setDesktopBackends(st);
                      const state = (up: boolean) => up ? "running" : "unavailable";
                      showToast(`${st.t3Running && st.hiveRunning ? "[ok]" : "[!]"} T3 Code ${state(st.t3Running)} · Hive ${state(st.hiveRunning)}`);
                    });
                  }}
                  onStopManagedBackends={() => {
                    void stopManagedDesktopBackends().then((st) => {
                      if (!st) return showToast("[x] Could not stop desktop services.");
                      setDesktopBackends(st);
                      showToast("[ok] Stopped services started by Stage Floor.");
                    });
                  }}
                  onUpdateSettings={(next) => {
                    setSettings(next.hiveUrl === settings.hiveUrl ? next : { ...next, syncHive: false });
                    setSoundOn(next.soundCuesEnabled);
                    setWorldId(next.defaultWorldId);
                    setComposerWt(next.defaultWorktreeIsolated);
                  }}
                  onToggleTheme={(nextLight) => changeTheme(nextLight ? "light" : "dark")}
                  onConnectProfile={(prof) => handleSelectProfile(prof)}
                  onRequestResetWorkspace={() =>
                    setDestructive({
                      title: "Reset the local workspace?",
                      body: "This clears local tasks, notes, agents, profiles and preferences. The studio disconnects from your servers and returns to the offline sandbox.",
                      confirmLabel: "Reset workspace",
                      onConfirm: resetDemoWorkspace
                    })
                  }
                />
              )}
            </main>
          </>
        ) : (
          /* CLASSIC SPLIT LAYOUT (63% Floor + Bottom Agent Strip | 37% Command Center) */
          <section className="split-shell" aria-label="Split layout">
            <div className="split-left">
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
                  dvrOpen={dvrOpen}
                  dvrReplayMode={dvrReplayMode}
                  onToggleDvr={() => setDvrOpen((v) => !v)}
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
              {sessionControls}
              <div className="agent-strip">
                {prioritizedAgents.slice(0, 24).map((a) => {
                  const lit = Math.max(1, Math.round(a.ctxPct / 10));
                  const aSuite = repoSuites.find((s) => (a.projectId ? s.projectId === a.projectId : s.repo === a.repo));
                  const aTheme = aSuite?.theme ?? getRepoSuiteTheme(a.repo, Math.max(0, repos.indexOf(a.repo)));
                  const aFloorName = aSuite?.displayName ?? resolveFloorDisplayName(a.repo, settings.floorDisplayNames);
                  const isExplicit = a.id === selectedId;
                  const isActiveTarget = a.id === selectedAgent.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={`strip-card ${isExplicit ? "is-selected" : ""}`}
                      style={{
                        boxShadow: `inset 3px 0 0 ${aTheme.accent}`,
                        ...(!isExplicit && isActiveTarget
                          ? { borderColor: aTheme.accent, background: "var(--rfs-surface-2)" }
                          : {})
                      }}
                      title={`${aTheme.floorLabel} · ${aFloorName} — ${a.name} (${a.worktree})`}
                      onClick={() => setSelectedId(a.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openAgentContextMenu(e, a);
                      }}
                    >
                      <div className="row" style={{ justifyContent: "space-between", gap: 4, flexWrap: "nowrap" }}>
                        <span
                          className="mono"
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: aTheme.inkVar,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap"
                          }}
                        >
                          [{aTheme.floorLabel}] {aFloorName}
                        </span>
                        {isActiveTarget && (
                          <span className="mono" style={{ fontSize: 11, color: isExplicit ? "var(--rfs-beacon)" : "var(--rfs-steel-ink)", flexShrink: 0 }}>
                            {isExplicit ? "[target]" : "[default]"}
                          </span>
                        )}
                      </div>
                      <div className="row" style={{ flexWrap: "nowrap" }}>
                        <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
                        <div style={{ minWidth: 0, overflow: "hidden" }}>
                          <strong style={{ fontSize: 12, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {a.relationshipToParent === "subagent" ? (
                              <span className="mono t-steel" style={{ fontSize: 11 }}>[sub] </span>
                            ) : a.relationshipToParent === "fork" ? (
                              <span className="mono t-beacon" style={{ fontSize: 11 }}>[fork] </span>
                            ) : null}
                            {a.name}
                          </strong>
                          <div className="mono mute" style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.model} · {a.uptime}</div>
                        </div>
                      </div>
                      <div className="seg-10">
                        {Array.from({ length: 10 }, (_, i) => (
                          <i key={i} className={i < lit ? (i > 6 ? "b" : "s") : ""} />
                        ))}
                      </div>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="strip-card"
                  style={{ alignItems: "center", justifyContent: "center", borderStyle: "dashed", minHeight: 62 }}
                  onClick={() => setNewAgentOpen(true)}
                >
                  <span className="mono">+ add agent</span>
                </button>
              </div>
            </div>

            {(() => {
              const selSuite = repoSuites.find((s) => (selectedAgent.projectId ? s.projectId === selectedAgent.projectId : s.repo === selectedAgent.repo));
              const selTheme = selSuite?.theme ?? getRepoSuiteTheme(selectedAgent.repo, Math.max(0, repos.indexOf(selectedAgent.repo)));
              const selFloorName = selSuite?.displayName ?? resolveFloorDisplayName(selectedAgent.repo, settings.floorDisplayNames);
              const targetOptions = prioritizedAgents.slice(0, 60).map((a) => {
                const st = repoSuites.find((s) => (a.projectId ? s.projectId === a.projectId : s.repo === a.repo));
                const fl = st?.theme.floorLabel ?? "F2";
                const fn = st?.displayName ?? resolveFloorDisplayName(a.repo, settings.floorDisplayNames);
                return {
                  value: a.id,
                  label: `${a.name} · ${fl}`,
                  hint: `${fn} · ${a.worktree} · ${a.model}`
                };
              });
              return (
            <aside className="cmd-center" style={{ borderTop: `3px solid ${selTheme.accent}` }}>
              <div className="rfs-card-head" style={{ gap: 8 }}>
                <div className="row" style={{ gap: 8, minWidth: 0, flexWrap: "nowrap" }}>
                  <AgentPortrait appearance={selectedAgent.appearance} size={28} isLight={isLight} />
                  <div style={{ minWidth: 0, display: "grid", gap: 3 }}>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="rfs-badge"
                        style={{ borderColor: selTheme.inkVar, cursor: "pointer", padding: "0 6px", fontSize: 11 }}
                        title={selSuite ? `Jump to ${selTheme.floorLabel} · ${selFloorName}` : `${hqDisplayName}`}
                        onClick={() => {
                          if (selSuite) enterRepoSuite(selSuite.suiteKey, selectedAgent.id);
                          else setActiveRepo("all");
                        }}
                      >
                        <span className="k" style={{ color: selTheme.inkVar }}>[{selTheme.floorLabel}]</span> {selFloorName}
                      </button>
                      <RfsSelect
                        compact
                        ariaLabel="Command Center target agent"
                        value={selectedAgent.id}
                        options={targetOptions}
                        onChange={(id) => setSelectedId(id)}
                      />
                    </div>
                    <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {selectedAgent.worktree} · {selectedAgent.model}{selectedAgent.thinkingLevel ? ` · think:${selectedAgent.thinkingLevel}` : ""}
                    </div>
                  </div>
                </div>
                <button
                  className="rfs-btn rfs-btn-fault"
                  type="button"
                  style={{ padding: "3px 8px" }}
                  onClick={() =>
                    setDestructive({
                      title: `Stop ${formatShortAgentId(selectedAgent.id)}?`,
                      body: `Sends SIGTERM to ${selectedAgent.name}'s active PTY in ${selectedAgent.worktree}. Uncommitted files remain on disk.`,
                      confirmLabel: "Terminate Bay",
                      onConfirm: () => {
                        void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id).then((ok) => {
                          if (!ok) return;
                          setAgents((prev) => prev.map((a) => (a.id === selectedAgent.id ? { ...a, state: "idle", bubble: "stopped" } : a)));
                          showToast(`[ok] terminated ${selectedAgent.id}`);
                        });
                      }
                    })
                  }
                >
                  Kill...
                </button>
              </div>
              <div className="cc-tabs" role="tablist" aria-label="Command Center tabs">
                {(["chat", "pty", "family", "diff", "inbox"] as const).map((t) => (
                  <button key={t} className="cc-tab" role="tab" aria-selected={splitTab === t} type="button" onClick={() => setSplitTab(t)}>
                    {t === "inbox"
                      ? `inbox (${pendingCount})`
                      : t === "family" && (familyByThread[selectedAgent.id]?.nodes.length ?? 0) > 1
                        ? `family (${familyByThread[selectedAgent.id]!.nodes.length})`
                        : t}
                  </button>
                ))}
              </div>
                <div className="row" style={{ justifyContent: "space-between", padding: "6px 12px", borderBottom: "1px dashed var(--rfs-line-strong)", background: "var(--rfs-code-bg)", fontFamily: "var(--rfs-font-mono)", fontSize: 11 }}>
                  <span className={connStatus === "connected" ? "t-ok" : "t-steel"}>
                    [{connStatus === "connected" ? "live" : "sandbox"}] {selectedAgent.cli}
                  </span>
                  <span className="row" style={{ gap: 4 }}>
                    <button className="rfs-btn" type="button" style={{ padding: "1px 6px" }} aria-label="Decrease font size" onClick={() => setSplitFontPx((n) => Math.max(10, n - 1))}>-</button>
                    <span>{splitFontPx}px</span>
                    <button className="rfs-btn" type="button" style={{ padding: "1px 6px" }} aria-label="Increase font size" onClick={() => setSplitFontPx((n) => Math.min(16, n + 1))}>+</button>
                    <LatestOutput target={splitBodyRef} />
                  </span>
                </div>
              <div ref={splitBodyRef} className="cc-body" style={{ fontSize: splitFontPx }}>
                {splitTab === "pty" && selectedAgent.ptyLog.join("\n")}
                {splitTab === "chat" && (
                  <LiveTranscript
                    compact
                    agent={selectedAgent}
                    turns={turns}
                    pendingGates={visibleGates}
                    pendingQuestions={visibleQuestions}
                    isHydrating={hydratingThreadId === selectedAgent.id}
                    externalScrollRef={splitBodyRef}
                    onInterrupt={() => void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id)}
                    onRunInTerminal={(cmd) => {
                      void getTransportForAgent(selectedAgent.id).sendTerminalInput(selectedAgent.id, cmd).then((ok) => {
                        if (ok) setSplitTab("pty");
                      });
                    }}
                    onResolveGate={(id, d, always) => void handleResolveGate(id, d, always)}
                    onRespondQuestion={(reqId, ans) => handleRespondQuestion(reqId, ans)}
                    onDismissQuestion={(reqId) => handleDismissQuestion(reqId)}
                    onImplementPlan={(planId) => handleImplementPlan(selectedAgent.id, planId)}
                    onRequestPlanRevision={() => {
                      setComposerText("Please revise the plan: ");
                      setComposerCursor(24);
                      composerInputRef.current?.focus();
                    }}
                    onOpenSubagentThread={handleOpenFamilyThread}
                    onFetchTurnItemDetail={
                      selectedAgentLive && getTransportForAgent(selectedAgent.id).fetchTurnItemDetail
                        ? (itemId) => getTransportForAgent(selectedAgent.id).fetchTurnItemDetail!(selectedAgent.id, itemId)
                        : undefined
                    }
                    hasMoreHistory={Boolean(hasMoreHistoryByThread[selectedAgent.id])}
                    onLoadEarlierHistory={
                      selectedAgentLive && getTransportForAgent(selectedAgent.id).loadEarlierHistory
                        ? () => getTransportForAgent(selectedAgent.id).loadEarlierHistory!(selectedAgent.id)
                        : undefined
                    }
                  />
                )}
                {splitTab === "family" && (
                  selectedAgent.id === "ORCH-01" || selectedAgent.id === "FRONT-01" ? (
                    <div className="mute" style={{ whiteSpace: "normal" }}>
                      Select a repo thread bay to inspect its parent/subagent family tree.
                    </div>
                  ) : (
                    <ThreadFamilyTree
                      compact
                      family={familyByThread[selectedAgent.id] ?? null}
                      activeThreadId={selectedAgent.id}
                      loading={loadingFamilyThreadId === selectedAgent.id}
                      onRefresh={() => void fetchThreadFamily(selectedAgent.id)}
                      onSelectThread={handleOpenFamilyThread}
                    />
                  )
                )}
                {splitTab === "diff" && (() => {
                  if (selectedAgentLive) {
                    const snap = diffsByAgent[selectedAgent.id];
                    if (loadingDiffAgentId === selectedAgent.id && !snap) {
                      return <div className="mute">[sync] Fetching live git diff for {selectedAgent.worktree}...</div>;
                    }
                    const liveFiles = snap?.files ?? [];
                    if (liveFiles.length === 0) {
                      return <div className="mute">Clean working tree on {selectedAgent.worktree} (0 uncommitted hunks).</div>;
                    }
                    return (
                      <div style={{ display: "grid", gap: 8 }}>
                        {liveFiles.slice(0, 6).map((f) => (
                          <div key={f.path} style={{ display: "grid", gap: 2 }}>
                            <div className="t-steel">
                              {f.path} (+{f.additions} -{f.deletions})
                            </div>
                            {f.rows.slice(0, 18).map((r, idx) => (
                              <div
                                key={idx}
                                className={
                                  r.type === "hunk" ? "t-steel" : r.type === "add" ? "t-ok" : r.type === "del" ? "t-fail" : "mute"
                                }
                              >
                                {r.type === "hunk"
                                  ? r.text
                                  : r.type === "add"
                                    ? `+ ${r.neu ?? ""}`
                                    : r.type === "del"
                                      ? `- ${r.old ?? ""}`
                                      : `  ${r.old ?? ""}`}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return selectedAgent.id === "CLAUDE-A" || selectedAgent.id === "CODEX-B" ? (
                    <div style={{ display: "grid", gap: 2 }}>
                      <div className="t-steel">@@ -18,5 +18,7 @@ {selectedAgent.worktree} · src/auth/pkce.rs</div>
                      <div className="t-fail">- if verifier.len() &lt; 32 &#123;</div>
                      <div className="t-ok">+ if !(43..=128).contains(&amp;verifier.len()) &#123;</div>
                      <div className="t-ok">+   return Err(AuthError::InvalidPkceLength);</div>
                      <div className="t-ok">+ &#125;</div>
                      <div className="mute">  let digest = Sha256::digest(verifier.as_bytes());</div>
                      <div className="t-ok">+ Ok(URL_SAFE_NO_PAD.encode(digest))</div>
                    </div>
                  ) : (
                    <div className="mute">Clean working tree on {selectedAgent.worktree} (0 uncommitted hunks).</div>
                  );
                })()}
                {splitTab === "inbox" && (
                  <div style={{ display: "grid", gap: 8, whiteSpace: "normal" }}>
                    {visibleQuestions
                      .filter((q) => q.status === "pending")
                      .map((q) => (
                        <InteractiveQuestionCard
                          key={q.id}
                          request={q}
                          compact
                          onSubmit={(reqId, ans) => handleRespondQuestion(reqId, ans)}
                          onDismiss={(reqId) => handleDismissQuestion(reqId)}
                        />
                      ))}
                    {visibleGates.map((g) => {
                      const gateAgent = visibleAgents.find((a) => a.id === g.agentId);
                      const gateRepo = gateAgent?.repo;
                      const gateSuite = gateAgent
                        ? repoSuites.find((s) => (gateAgent.projectId ? s.projectId === gateAgent.projectId : s.repo === gateAgent.repo))
                        : undefined;
                      const gateTheme = gateSuite?.theme ?? (gateRepo ? getRepoSuiteTheme(gateRepo, Math.max(0, repos.indexOf(gateRepo))) : null);
                      const gateLabel = gateSuite?.displayName ?? gateRepo;
                      return (
                        <div key={g.id} style={{ padding: "8px 10px", background: "var(--rfs-surface)", border: "1px solid var(--rfs-line)", borderLeft: `3px solid ${g.status === "pending" ? "var(--rfs-warn)" : g.status === "approved" ? "var(--rfs-ok)" : "var(--rfs-fail)"}`, borderRadius: 4, display: "grid", gap: 6 }}>
                          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
                            <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                              {gateTheme && gateLabel && (
                                <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px", borderColor: gateTheme.inkVar }}>
                                  <span className="k" style={{ color: gateTheme.inkVar }}>[{gateTheme.floorLabel}]</span> {gateLabel}
                                </span>
                              )}
                              <strong>{g.agentName}</strong>
                            </div>
                            <span className={g.status === "pending" ? "t-warn" : g.status === "approved" ? "t-ok" : "t-fail"}>[{g.status}]</span>
                          </div>
                          <div style={{ fontSize: 12 }}>{g.title}</div>
                          <div className="mute" style={{ fontSize: 11 }}>Worktree: {g.worktree} · Scope: {g.scope}</div>
                          <RfsCodeBlock code={`$ ${g.command}`} lang="shell" inline style={{ fontSize: 11, padding: "5px 8px" }} />
                          {g.status === "pending" && (
                            <div className="row">
                              <button className="rfs-btn rfs-btn-steel" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => void handleResolveGate(g.id, "approved", false)}>Approve</button>
                              <button className="rfs-btn" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => void handleResolveGate(g.id, "approved", true)}>Always</button>
                              <button className="rfs-btn rfs-btn-fault" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => void handleResolveGate(g.id, "denied", false)}>Deny</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <form
                className={`t3-assist-wrap ${composerDrag ? "is-drop-active" : ""}`}
                style={{ padding: 10, borderTop: "1px solid var(--rfs-line)", display: "grid", gap: 7 }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setComposerDrag(true);
                }}
                onDragLeave={() => setComposerDrag(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  setComposerDrag(false);
                  if (!e.dataTransfer.files?.length) return;
                  const { attachments, rejected } = await readFilesAsAttachments(e.dataTransfer.files, composerAtts.length);
                  if (attachments.length > 0) setComposerAtts((prev) => [...prev, ...attachments]);
                  if (rejected.length > 0) showToast(`[!] skipped: ${rejected.join(", ")}`);
                }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const v = composerText.trim();
                  if (!v && composerAtts.length === 0) return;
                  const ok = await sendAgentTurn(selectedAgent.id, v || `Attached ${composerAtts.length} file(s)`, {
                    stayOnPage: true,
                    attachments: composerAtts,
                    ...(connStatus === "connected" && selectedAgent.state === "typing" ? { dispatchMode: "queue" } : {})
                  });
                  if (!ok) return;
                  setComposerText("");
                  setComposerCursor(0);
                  setComposerAtts([]);
                }}
              >
                <ComposerAssistPopover
                  isOpen={floorAssist.isOpen}
                  triggerKind={floorAssist.triggerKind}
                  items={floorAssist.items}
                  activeIdx={floorAssist.activeIdx}
                  onHover={floorAssist.setActiveIdx}
                  onSelect={floorAssist.selectItem}
                />
                <div className="row" style={{ justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                  <div className="row" style={{ gap: 5, minWidth: 0 }}>
                    <span className="mono mute" style={{ fontSize: 11 }}>Target</span>
                    <span className="rfs-badge" style={{ borderColor: selTheme.inkVar, fontSize: 11, padding: "0 5px" }}>
                      <span className="k" style={{ color: selTheme.inkVar }}>[{selTheme.floorLabel}]</span> {selFloorName}
                    </span>
                    <strong style={{ fontSize: 11 }}>
                      {selectedAgent.name}
                      {selectedId === null ? " (default)" : ""}
                    </strong>
                  </div>
                  <span className="mono mute" style={{ fontSize: 11 }}>{selectedAgent.worktree}</span>
                </div>
                <QuickPromptBar
                  compact
                  templates={promptTemplates}
                  onPick={(tpl) => {
                    setComposerText((prev) => {
                      const next = prev.trim() ? `${prev.trimEnd()}\n${tpl}` : tpl;
                      setComposerCursor(next.length);
                      return next;
                    });
                    composerInputRef.current?.focus();
                  }}
                  onAddTemplate={handleAddPromptTemplate}
                  onRemoveTemplate={handleRemovePromptTemplate}
                />
                <AttachmentTray
                  attachments={composerAtts}
                  onRemove={(id) => setComposerAtts((prev) => prev.filter((a) => a.id !== id))}
                />
                <textarea
                  ref={composerInputRef} aria-label={`Message ${selectedAgent.name}`}
                  className="rfs-input"
                  rows={2}
                  value={composerText}
                  onChange={(e) => {
                    setComposerText(e.target.value);
                    setComposerCursor(e.target.selectionStart ?? e.target.value.length);
                  }}
                  onClick={(e) => setComposerCursor(e.currentTarget.selectionStart ?? composerText.length)}
                  onKeyUp={(e) => setComposerCursor(e.currentTarget.selectionStart ?? composerText.length)}
                  onPaste={(e) =>
                    void handleClipboardFiles(
                      e,
                      composerAtts.length,
                      (items) => setComposerAtts((prev) => [...prev, ...items]),
                      showToast
                    )
                  }
                  onKeyDown={(e) => {
                    if (floorAssist.handleKeyDown(e)) return;
                    if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder="Message · Enter sends"
                  title="Enter sends. Shift+Enter adds a line. Type / for skills or @ for files."
                />
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="mono mute" style={{ fontSize: 11 }}>ctx {selectedAgent.ctxPct}%</span>
                  <div className="row" style={{ gap: 6 }}>
                    {composerVoice.supported && (
                      <button
                        className={`rfs-btn ${composerVoice.listening ? "rfs-btn-fault" : "rfs-btn-outline"}`}
                        type="button"
                        aria-pressed={composerVoice.listening}
                        title={composerVoice.listening ? "Stop voice dictation" : "Dictate prompt with microphone"}
                        onClick={composerVoice.toggle}
                      >
                        <ActionLabel labels={["Mic", "[rec]"]} current={composerVoice.listening} />
                      </button>
                    )}
                    <AttachButton
                      currentCount={composerAtts.length}
                      onAdd={(items) => setComposerAtts((prev) => [...prev, ...items])}
                      onToast={showToast}
                    />
                    <button className="rfs-btn rfs-btn-beacon" type="submit">
                      <span>Send</span>
                      <UiIcon name="arrow-right" size={12} />
                    </button>
                  </div>
                </div>
              </form>
            </aside>
              );
            })()}
          </section>
        )}
      </div>

      {/* AMBIENT 1-LINE STUDIO TELEMETRY BAR (Desktop) */}
      <footer className="studio-ticker" aria-label="Studio telemetry">
        <div className="row" style={{ gap: 10, minWidth: 0, flexWrap: "nowrap" }}>
          <span className={connStatus === "disconnected" ? "t-fail" : "t-ok"}>
            [{connStatus === "connected" ? "ws" : connStatus}]
          </span>
          <span className="ticker-msg">
            [{ticker.time}] {ticker.text}
          </span>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: "nowrap", flexShrink: 0 }}>
          <div className="ticker-usage" aria-label="Model provider 5h usage">
            {providers.map((pr) => {
              const over = !pr.local && pr.usedPct >= pr.softCap;
              const shortName = shortProviderName(pr);
              const cls = pr.rateLimited ? "is-fail" : over ? "is-warn" : pr.local ? "is-local" : "";
              return (
                <button
                  key={pr.id}
                  type="button"
                  className={`usage-pill ${cls}`}
                  title={`${pr.name} (${pr.models}) — 5h usage ${pr.usedPct}%${pr.local ? " · $0 local" : ` / cap ${pr.softCap}%`}. Click to open Director Routing.`}
                  onClick={() => {
                    setLayout("studio");
                    setPage("routing");
                  }}
                >
                  <span>{shortName}</span>
                  <span className="usage-bar" aria-hidden="true">
                    <i style={{ width: `${Math.min(100, pr.usedPct)}%` }} />
                  </span>
                  <strong>{pr.rateLimited ? "429" : `${pr.usedPct}%`}</strong>
                </button>
              );
            })}
          </div>
          <span>{visibleAgents.length} bays · {repoSuites.length} repos</span>
          {pendingCount > 0 ? (
            <button
              type="button"
              className="rfs-btn"
              style={{ padding: "3px 7px", fontSize: 11, borderColor: "var(--rfs-warn)", color: "var(--rfs-warn)" }}
              onClick={() => {
                setLayout("studio");
                setPage("inbox");
              }}
            >
              [!] {pendingCount} request{pendingCount > 1 ? "s" : ""}
            </button>
          ) : (
            <span className="t-ok">[ok] No requests</span>
          )}
        </div>
      </footer>

      {/* MOBILE POCKET DIRECTOR VOICE & QUICK-COMMAND BAR (docked directly above .mobile-nav on <= 720px when no Director composer is already visible) */}
      {page !== "floor" && !(page === "thread" && selectedAgent.id === "ORCH-01") && (
        <PocketDirectorBar
          pendingGateCount={pendingCount}
          onSendToDirector={(cmd) => {
            setSelectedId("ORCH-01");
            void sendAgentTurn("ORCH-01", cmd, { stayOnPage: true });
          }}
          onOpenInbox={() => {
            setLayout("studio");
            setPage("inbox");
          }}
        />
      )}

      {/* MOBILE BOTTOM NAVIGATION (<= 720px Android PWA over NetBird) */}
      <nav className="mobile-nav" ref={mobileNavRef} aria-label="Mobile navigation">
        {(
          [
            ["floor", "Floor"],
            ["inbox", "Inbox"],
            ["thread", "Thread"],
            ["pty", "Terminal"],
            ["settings", "Settings"]
          ] as Array<[PageId, string]>
        ).map(([pid, lbl]) => (
          <button
            key={pid}
            type="button"
            aria-current={page === pid ? "page" : undefined}
            title={lbl}
            onClick={() => {
              setLayout("studio");
              setPage(pid);
            }}
          >
            <NavIcon page={pid} size={19} />
            <span className="mobile-label">{lbl}</span>
            {pid === "inbox" && pendingCount > 0 && <span className="mobile-count">{pendingCount}</span>}
          </button>
        ))}
      </nav>

      {/* MOBILE SLIDE-OVER ROSTER & PAGES DRAWER (<= 720px) */}
      {mobileDrawerOpen && (
        <dialog
          ref={drawerRef}
          className="rfs-dialog mob-drawer-backdrop"
          aria-label="Crew and navigation"
          onKeyDown={(event) => {
            if (event.key !== "Tab" || ctxMenu) return;
            const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>(".mob-drawer button:not([disabled])");
            const first = buttons[0];
            const last = buttons[buttons.length - 1];
            const from = event.shiftKey ? first : last;
            const to = event.shiftKey ? last : first;
            if (from && document.activeElement === from) {
              event.preventDefault();
              to.focus();
            }
          }}
          onCancel={(e) => {
            e.preventDefault();
            if (ctxMenu) setCtxMenu(null);
            else setMobileDrawerOpen(false);
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <aside className="mob-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="sb-head">
              <div className="sb-title">Crew and navigation</div>
              <button
                className="rfs-btn rfs-btn-outline"
                type="button"
                style={{ padding: "3px 8px", fontSize: 11 }}
                onClick={() => setMobileDrawerOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="sb-scroll">
              <div className="mob-drawer-pages">
                {(
                  [
                    ["wall", "Mission control"],
                    ["preview", "Preview"],
                    ["tasks", "Tasks"],
                    ["diffs", "Git changes"],
                    ["routing", "Model routing"],
                    ["memory", "Memory"],
                    ["mcp", "MCP & schedules"]
                  ] as Array<[PageId, string]>
                ).map(([pid, lbl]) => (
                  <button
                    key={pid}
                    type="button"
                    aria-current={page === pid ? "page" : undefined}
                    className={`rfs-btn mob-drawer-page-btn ${page === pid ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                    onClick={() => {
                      setLayout("studio");
                      setPage(pid);
                      setMobileDrawerOpen(false);
                    }}
                  >
                    <NavIcon page={pid} size={17} />{lbl}
                  </button>
                ))}
              </div>
              <div className="sb-div">
                <span>FLOORS · {repoSuites.length}</span>
                <button
                  className="rfs-btn rfs-btn-sm"
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    setNewAgentOpen(true);
                  }}
                >
                  + Spawn
                </button>
              </div>
              <button
                type="button"
                className={`repo-suite-btn ${activeRepo === "all" ? "is-active" : ""}`}
                onClick={() => {
                  setActiveRepo("all");
                  setPage("floor");
                  setMobileDrawerOpen(false);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openHqContextMenu(e);
                }}
              >
                <span>F1 · {hqDisplayName}</span>
                <span className="t-steel">{repoSuites.length} {repoSuites.length === 1 ? "floor" : "floors"}</span>
              </button>
              {repoSuites.map((suite) => (
                <div key={suite.suiteKey} style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className={`repo-suite-btn ${activeRepo === suite.suiteKey || activeRepo === suite.repo ? "is-active" : ""}`}
                    style={activeRepo === suite.suiteKey || activeRepo === suite.repo ? { borderColor: suite.theme.accent } : undefined}
                    onClick={() => {
                      enterRepoSuite(suite.suiteKey);
                      setMobileDrawerOpen(false);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openSuiteContextMenu(e, suite.suiteKey, false);
                    }}
                  >
                    <span>{suite.theme.floorLabel} · {suite.displayName} ({suite.crewCount})</span>
                    {suite.pendingGates.length > 0 ? (
                      <span className="t-warn mono" style={{ fontSize: 11 }}>
                        [!] {suite.pendingGates.length}
                      </span>
                    ) : (
                      <span className="t-beacon row" style={{ gap: 3 }}>
                        <span>Enter</span>
                        <UiIcon name="arrow-right" size={11} />
                      </span>
                    )}
                  </button>
                  {suite.agents.slice(0, 12).map((a) => {
                    const lp = mobileDrawerLongPress.bind((pos) => openAgentContextMenu(pos, a));
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={`roster-row ${a.id === selectedId ? "is-active" : ""}`}
                        onClick={() => {
                          enterRepoSuite(suite.suiteKey, a.id);
                          setMobileDrawerOpen(false);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openAgentContextMenu(e, a);
                        }}
                        {...lp}
                      >
                        <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
                        <div style={{ minWidth: 0 }}>
                          <div className="row" style={{ justifyContent: "space-between", gap: 4 }}>
                            <strong style={{ fontSize: 12 }}>
                              {a.pinnedAt ? "[pin] " : ""}
                              {a.name}
                            </strong>
                            <span className="mono mute" style={{ fontSize: 11 }}>
                              [{a.state === "alert" ? "gate" : a.state === "typing" ? "run" : a.state === "sleeping" ? "zzz" : "idle"}]
                            </span>
                          </div>
                          <div className="mono mute" style={{ fontSize: 11 }}>{a.model} · {a.worktree}</div>
                        </div>
                      </button>
                    );
                  })}
                  {suite.agents.length > 12 && (
                    <div className="mono mute" style={{ fontSize: 11, padding: "4px 8px" }}>
                      +{suite.agents.length - 12} more in {suite.displayName} (enter suite or filter)
                    </div>
                  )}
                </div>
              ))}
              {archivedFloorItems.length > 0 && (
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px dashed var(--rfs-line-strong)", display: "grid", gap: 6 }}>
                  <div className="sb-div" style={{ marginTop: 0 }}>
                    <span>ARCHIVED FLOORS · {archivedFloorItems.length}</span>
                  </div>
                  {archivedFloorItems.map((af) => (
                    <div
                      key={af.id}
                      className="row"
                      style={{
                        justifyContent: "space-between",
                        gap: 6,
                        padding: "6px 8px",
                        borderRadius: 5,
                        border: "1px solid var(--rfs-line)",
                        background: "var(--rfs-code-bg)"
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {af.displayName}
                        </div>
                        <div className="mono mute" style={{ fontSize: 11 }}>
                          {af.threadCount} thread{af.threadCount === 1 ? "" : "s"} kept
                        </div>
                      </div>
                      <button
                        type="button"
                        className="rfs-btn rfs-btn-outline"
                        style={{ padding: "2px 8px", fontSize: 11, flexShrink: 0 }}
                        onClick={() => void handleArchiveFloor(af.id, false)}
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
          <RfsContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
        </dialog>
      )}

      {/* MODALS */}
      <CommandPalette
        open={paletteOpen}
        actions={paletteActions}
        onSearchServerThreads={connStatus === "connected" ? handleSearchServerThreads : undefined}
        onOpenSearchedThread={handleOpenSearchedThread}
        onClose={() => setPaletteOpen(false)}
      />
      <NewAgentModal
        open={newAgentOpen}
        isLight={isLight}
        nextNum={visibleAgents.length + 1}
        existingAgents={visibleAgents}
        providers={providers}
        modelCatalog={modelCatalog}
        repos={connStatus === "connected" ? [...new Set(liveProjects.filter((p) => !p.archivedAt).map((p) => p.title).filter(Boolean))] : repos}
        repoChoices={
          connStatus === "connected"
            ? repoSuites.map((s) => ({
                value: s.suiteKey,
                repo: s.repo,
                label: `[${s.theme.floorLabel}] ${s.displayName}`,
                hint: s.workspaceRoot || (s.displayName !== s.repo ? s.repo : undefined)
              }))
            : undefined
        }
        floorDisplayNames={settings.floorDisplayNames}
        isLiveConnected={connStatus === "connected"}
        defaultRepo={activeRepo}
        defaultPermissionMode={settings.defaultPermissionMode}
        defaultWorktreeIsolated={settings.defaultWorktreeIsolated}
        repoDefaultProviders={settings.repoDefaultProviders}
        onBrowseFilesystem={
          connStatus === "connected" && transportRef.current.browseFilesystem
            ? (partialPath) => transportRef.current.browseFilesystem!(partialPath)
            : undefined
        }
        onClose={() => setNewAgentOpen(false)}
        onSaveCustomAppearance={(repoKey, title, app) => {
          const key = makeAppearanceKey(repoKey, title);
          const prevEntry = customAppearancesRef.current[key];
          customAppearancesRef.current = { ...customAppearancesRef.current, [key]: app };
          setSettings((prev) => ({
            ...prev,
            customAppearances: { ...(prev.customAppearances ?? {}), [key]: app }
          }));
          return () => {
            const nextMap = { ...customAppearancesRef.current };
            if (prevEntry) nextMap[key] = prevEntry;
            else delete nextMap[key];
            customAppearancesRef.current = nextMap;
            setSettings((prev) => {
              const updated = { ...(prev.customAppearances ?? {}) };
              if (prevEntry) updated[key] = prevEntry;
              else delete updated[key];
              return { ...prev, customAppearances: updated };
            });
          };
        }}
        onCreateLiveThread={async (input) => {
          if (!transportRef.current.createThread) return false;
          return transportRef.current.createThread(input);
        }}
        onCreate={(ag) => {
          setAgents((prev) => [...prev, ag]);
          setSelectedId(ag.id);
          showToast(`[ok] spawned ${ag.name} (${ag.worktree})`);
        }}
      />
      <ConnectModal
        open={connectOpen}
        defaultUrl={lastServerUrl}
        profiles={localSettings.serverProfiles}
        activeProfileId={activeProfile}
        connectedHosts={connectedHosts}
        onSelectProfile={handleSelectProfile}
        onConnectAdditionalHost={(prof) => {
          void fleetRef.current?.connectHost(prof).then((ok) => {
            showToast(ok ? `[mesh] mounted ${prof.label} to Fleet Mesh` : `[!] could not reach ${prof.label}`);
          });
        }}
        onDisconnectHost={(hid) => {
          fleetRef.current?.disconnectHost(hid);
          showToast("[ok] disconnected host from Fleet Mesh");
        }}
        onClose={() => setConnectOpen(false)}
        onConnectLive={(url, token) => void connectLiveServer(url, token)}
        onUseDemo={switchToDemo}
      />
      <StudioDesignerModal
        onConfirm={setDestructive}
        open={designerOpen}
        isLight={isLight}
        agents={visibleAgents}
        activeRepo={activeLayoutKey}
        initialAgentId={selectedId}
        skyMode={settings.skyMode ?? worldId}
        currentLayout={activeFloorLayout}
        onSaveAppearance={(aid: string, appearance: AgentAppearance) => {
          const ag = allAgents.find((a) => a.id === aid);
          const nameKey = ag ? makeAppearanceKey(ag.repo, ag.name) : null;
          const nextMap = {
            ...customAppearancesRef.current,
            [aid]: appearance,
            ...(nameKey ? { [nameKey]: appearance } : {})
          };
          customAppearancesRef.current = nextMap;
          setSettings((prev) => ({
            ...prev,
            customAppearances: {
              ...(prev.customAppearances ?? {}),
              [aid]: appearance,
              ...(nameKey ? { [nameKey]: appearance } : {})
            }
          }));
          setAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance } : a)));
          setFleetAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance } : a)));
          showToast("[ok] saved custom crew wardrobe");
        }}
        onResetAppearance={(aid: string) => {
          const ag = allAgents.find((a) => a.id === aid);
          const nameKey = ag ? makeAppearanceKey(ag.repo, ag.name) : null;
          const nextMap = { ...customAppearancesRef.current };
          delete nextMap[aid];
          if (nameKey) delete nextMap[nameKey];
          customAppearancesRef.current = nextMap;
          setSettings((prev) => {
            const copy = { ...(prev.customAppearances ?? {}) };
            delete copy[aid];
            if (nameKey) delete copy[nameKey];
            return { ...prev, customAppearances: copy };
          });
          const base =
            INITIAL_AGENTS.find((a) => a.id === aid) ??
            INITIAL_AGENTS[((ag?.num ?? 1) % Math.max(1, INITIAL_AGENTS.length - 1)) + 1] ??
            INITIAL_AGENTS[0];
          if (base) {
            setAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance: base.appearance } : a)));
            setFleetAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance: base.appearance } : a)));
          }
          showToast("[ok] reset crew wardrobe");
          return base?.appearance;
        }}
        onSaveFloorLayout={(repoKey: string, nextLayout: FloorLayoutOverride | null) => {
          setSettings((prev) => {
            const copy = { ...(prev.floorLayouts ?? {}) };
            if (!nextLayout) delete copy[repoKey];
            else copy[repoKey] = nextLayout;
            return { ...prev, floorLayouts: copy };
          });
          showToast(nextLayout ? `[ok] saved floor layout for ${repoKey}` : `[ok] reset floor layout for ${repoKey}`);
        }}
        onChangeSkyMode={(mode: SkyMode) => {
          setSettings((prev) => ({ ...prev, skyMode: mode }));
          if (mode !== "auto") setWorldId(mode);
          showToast(mode === "auto" ? "[ok] sky clock -> Auto (real-time local hour)" : `[ok] sky world -> ${mode}`);
        }}
        onClose={() => setDesignerOpen(false)}
      />
      <DestructiveDialog request={destructive} onClose={() => setDestructive(null)} />
      <RenameFloorModal
        req={renameFloorReq}
        onCancel={() => setRenameFloorReq(null)}
        onSave={saveFloorDisplayName}
      />
      {!mobileDrawerOpen && <RfsContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />}

      {toast && (
        <div className={`rfs-toast ${toast.startsWith("[x]") ? "is-fail" : toast.startsWith("[!]") ? "is-warn" : toast.startsWith("[ok]") ? "is-ok" : "is-info"}`} role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
