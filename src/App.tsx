import { ActionLabel } from "./components/ActionLabel";
import { StudioHeader } from "./components/StudioHeader";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  AgentAppearance,
  BlackboardFact,
  FloorAgent,
  FloorLayoutOverride,
  InteractionMode,
  KanbanTask,
  ModelOption,
  PermissionMode,
  PreviewViewportPreset,
  SkyMode,
  StageTransport,
  StudioProjectSummary,
  ThinkingLevel,
  ThreadSearchHit,
  TurnAttachment,
  WorldId
} from "./transport/types";
import { INITIAL_AGENTS } from "./transport/mock-adapter";
import { formatShortAgentId, shortProviderName } from "./transport/t3code-adapter";
import {
  hiveAckHandoff,
  hiveDeleteFact,
  hiveDeleteTask,
  hivePatchTask,
  hivePostHandoff,
  hiveRecordCronRun,
  hiveSaveProjectRules,
  searchHiveFacts,
  type HiveCronRun,
  type HiveHandoff
} from "./transport/hive-client";
import { copyText } from "./engine/clipboard";
import { applyHiveEdit } from "./engine/startup";
import { playStudioTone } from "./engine/audio";
import { useLongPressController } from "./engine/touch";
import { ensureDesktopBackends, stopManagedDesktopBackends } from "./engine/desktop-bridge";
import { newTaskId, planDirectorTurn } from "./engine/director-brain";
import { DEFAULT_PROMPT_TEMPLATES, makeAppearanceKey, readFilesAsAttachments } from "./engine/persistence";
import { useVoiceDictation } from "./engine/voice";
import { resolveGlobalShortcut } from "./engine/shortcuts";
import { isStudioStaff, getRepoSuiteTheme, HQ_FLOOR_KEY, resolveFloorDisplayName } from "./engine/suites";
import { BuildingDirectoryView } from "./components/BuildingDirectoryView";
import { StudioFloorCanvas } from "./components/StudioFloorCanvas";
import { MissionControlView } from "./components/MissionControlView";
import { LivePreviewView } from "./components/LivePreviewView";
import { StudioDesignerModal } from "./components/StudioDesignerModal";
import { SessionDvrBar } from "./components/SessionDvrBar";
import { PocketDirectorBar } from "./components/PocketTriageDeck";
import { AgentPortrait } from "./components/AgentPortrait";
import { RfsContextMenu } from "./components/RfsContextMenu";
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
  type PaletteAction
} from "./components/Modals";
import { useGateNotifications } from "./app/alerts";
import { useStore } from "./app/store";
import { useStudioState } from "./app/studio-state";
import type { PageId } from "./app/navigation";

const TerminalDeck = lazy(() => import("./components/TerminalDeck").then(({ TerminalDeck }) => ({ default: TerminalDeck })));

const WORLDS: Array<{ id: WorldId; name: string }> = [
  { id: "studio", name: "Cyclorama Studio" },
  { id: "bridge", name: "Starbridge Deck" },
  { id: "bunker", name: "Broadcast Control" },
  { id: "loft", name: "Alabaster Loft" }
];

export default function App() {
  const studio = useStudioState();
  const {
    layout, setLayout, page, setPage, activeRepo, setActiveRepo, selectedId, setSelectedId, sidebarCollapsed,
    setSidebarCollapsed, sidebarUserToggledRef, mobileDrawerOpen, setMobileDrawerOpen, drawerRef, floorChatOpen,
    setFloorChatOpen, splitTab, setSplitTab, splitFontPx, setSplitFontPx, wallPinnedIds, setWallPinnedIds,
    stageMainRef, splitBodyRef
  } = studio.nav;
  const {
    isLight, changeTheme
  } = studio.theme;
  const {
    paletteOpen, setPaletteOpen, newAgentOpen, setNewAgentOpen, connectOpen, setConnectOpen, designerOpen,
    setDesignerOpen, destructive, setDestructive, renameFloorReq, setRenameFloorReq, ctxMenu, setCtxMenu
  } = studio.dialogs;
  const {
    searchRoster, setSearchRoster, serverSearchHits, setServerSearchHits, searchingServer, setSearchingServer,
    serverSearchSeqRef, collapsedFloors, setCollapsedFloors, expandedSuiteLimits, setExpandedSuiteLimits
  } = studio.roster;
  const {
    showToast, pushTicker
  } = studio.notices;
  const {
    settings, setSettings, worldId, setWorldId, soundOn, setSoundOn, composerWt, setComposerWt, providers,
    setProviders, tiers, setTiers, tasks, setTasks, facts, setFacts, projectRules, setProjectRules, mcps, setMcps,
    automations, setAutomations, customAppearancesRef
  } = studio.workspace;
  const {
    agents, setAgents, setRemovedSandboxFloors, gates, setGates, setQuestions, turns, setTurns, checkpoints,
    hydratingThreadId, diffsByAgent, loadingDiffAgentId, setLoadingDiffAgentId, vcsStatusByAgent, vcsBranchesByAgent,
    hasMoreHistoryByThread, familyByThread, loadingFamilyThreadId, modelCatalog, liveTools, liveProjects,
    liveAutomations, setLiveAutomations
  } = studio.threads;
  const {
    connStatus, connStatusRef, connDetail, activeProfile, lastServerUrl, fleetRef, transportRef, getTransportForAgent,
    getTransportForGate, handleSearchServerThreads
  } = studio.link;
  const {
    floorRef, agentTelemetry, pulseAgentTelemetry
  } = studio.floor;
  const {
    localSettings, desktopBackends, setDesktopBackends, activeHiveUrl, hiveOnline, sharedHiveUrl, hiveProblem,
    hiveDbPath, hiveHandoffs, setHiveHandoffs, hiveCronRuns, setHiveCronRuns, hiveCliConfigs
  } = studio.services;
  const {
    connectLiveServer, switchToDemo, handleSelectProfile, resetDemoWorkspace
  } = studio.connection;
  const {
    fleetHosts, setFleetAgents
  } = studio.fleet;
  const {
    allAgents, allGates, allQuestions, allProjects, visibleAgents, visibleGates, visibleQuestions, pendingCount,
    pendingQuestionAgentIds, isAgentLive, selectedAgent, selectedAgentLive, connectedHosts, promptTemplates,
    activeSkills, repos, prioritizedAgents, repoSuites, pinnedRepoSet, archivedFloorItems, hqDisplayName,
    activeSuiteSummary, activeRepoTitle, activeLayoutKey, activeFloorLayout, effectiveWorldId, floorAgents,
    otherRepoGateCount
  } = studio.model;
  const {
    fetchVcsForAgent, fetchThreadFamily
  } = studio.inspection;
  const {
    swarmRuns, launchDirectorSwarm, stopDirectorSwarm
  } = studio.swarm;
  const { replay, requestHiveSync } = studio;
  const recordDvr = replay.record;
  const toast = useStore(studio.notices.toast);
  const ticker = useStore(studio.notices.ticker);

  const [composerText, setComposerText] = useState("");
  const [composerCursor, setComposerCursor] = useState(0);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [composerAtts, setComposerAtts] = useState<TurnAttachment[]>([]);
  const [composerDrag, setComposerDrag] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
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
  const mobileDrawerLongPress = useLongPressController();
  const handleResolveGateRef = useRef<(gateId: string, decision: "approved" | "denied", always?: boolean) => Promise<boolean>>(async () => false);
  useGateNotifications(studio.nav, handleResolveGateRef);

  const handleAddPromptTemplate = useCallback((text: string) => {
    const clean = text.trim().slice(0, 180);
    if (!clean) return;
    setSettings((prev) => {
      const cur = prev.promptTemplates ?? DEFAULT_PROMPT_TEMPLATES;
      if (cur.includes(clean)) return prev;
      return { ...prev, promptTemplates: [...cur, clean].slice(0, 16) };
    });
    showToast("[ok] saved quick prompt template");
  }, [setSettings, showToast]);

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
            id: newTaskId(),
            col: eff.col,
            title: eff.title,
            tag: eff.tag,
            agentId: eff.agentId,
            repo: activeRepoTitle === "all" ? "stage-floor" : activeRepoTitle,
            priority: "p1",
            unsentTo: sharedHiveUrl
          };
          setTasks((prev) => [newTask, ...prev]);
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
            timestamp: shortTime,
            ...(sharedHiveUrl
              ? { repo: activeRepoTitle === "all" ? "stage-floor" : activeRepoTitle, unsentTo: sharedHiveUrl }
              : {})
          };
          setFacts((prev) => [newFact, ...prev]);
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
          void handleResolveGateRef.current(topGate.id, "approved", false);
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
  }, [
    visibleAgents, visibleGates, soundOn, paletteOpen, newAgentOpen, connectOpen, mobileDrawerOpen, ctxMenu, destructive,
    renameFloorReq, setPaletteOpen, setSelectedId
  ]);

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
  }, [fleetRef, transportRef]);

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

  const sessionControls = replay.open && (
    <SessionDvrBar
      sessions={[
        ...(replay.sessions.some((s) => s.id === replay.liveId)
          ? []
          : [{ id: replay.liveId, title: "Current session", repo: activeRepoTitle, startedAt: replay.liveEvents[0]?.ts ?? Date.now(), endedAt: null, eventCount: replay.liveEvents.length }]),
        ...replay.sessions
      ]}
      activeSessionId={replay.activeId}
      events={replay.events}
      recording={replay.recording}
      replayMode={replay.replayMode}
      cursorTs={replay.cursorTs}
      onToggleRecording={replay.toggleRecording}
      onSelectSession={(id) => void replay.openSession(id).then((problem) => { if (problem) showToast(problem); })}
      onToggleReplayMode={replay.changeReplayMode}
      onSeekTs={replay.seek}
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
                  <div className={`floor-chat-layout ${floorChatOpen ? "is-chat-open" : ""} ${replay.open ? "has-dvr" : ""}`}>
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
                  dvrEvents={replay.events}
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
                    setTasks((prev) => [
                      { id: newTaskId(), col: 0, title, tag: "queued", repo, priority, unsentTo: sharedHiveUrl },
                      ...prev
                    ]);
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
                    setFacts((prev) => [{ id, author: "OPERATOR", repo, text, timestamp, unsentTo: sharedHiveUrl }, ...prev]);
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
                  hiveProblem={hiveProblem}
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
                    setSettings(applyHiveEdit(settings, next));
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
