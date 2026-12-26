import { ActionLabel } from "./ActionLabel";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from "react";
import { watchCanvas } from "../engine/canvas-clock";
import type { AgentState, ApprovalGate, FacingDir, FloorAgent, FloorLayoutOverride, WorldId } from "../transport/types";
import {
  buildCollisionGrid,
  findAStar,
  VH,
  VW,
  type DeskStation,
  type Point2D
} from "../engine/collision";
import { buildCustomDesks } from "../engine/floor-layout";
import {
  buildReturnToSeatPath,
  isGoHomePathBlocked
} from "../engine/sim-helpers";
import { drawBullpenDeskHands, drawTallCrewSprite } from "../engine/sprites-tall";
import { RfsCodeBlock } from "./RfsCodeBlock";
import {
  drawBullpenDesk,
  drawChairBackrestInFront,
  drawChairSeat,
  drawConferenceRoomSuite,
  drawCopier,
  drawDirectorExecutiveDesk,
  drawEspressoNook,
  drawExecChairBehind,
  drawFicusTree,
  drawReceptionDesk,
  drawStaticRoomAnimations,
  drawStaticRoomBase,
  drawSuiteBranchConsole,
  drawWaterCooler,
  getWorldPalette,
  STATIC_PLANTS,
  type SuiteRenderOptions,
  type WarRoomOccupant
} from "../engine/worlds";
import { computeFloorWingLayout, isPointInElevator, type SuiteVisualTheme } from "../engine/suites";
import { findVisibleFloorFamilyLinks } from "../engine/family";
import { formatShortAgentId } from "../transport/t3code-adapter";
import { UiIcon } from "./NavIcon";
import { playStudioTone } from "../engine/audio";
import { AgentPortrait } from "./AgentPortrait";

/** How long a desk glows after something happened there. */
const GLOW_MS = 18_000;

type AgentJob =
  | { type: "walk-points"; pts: Point2D[]; idx: number; unseatOnStart?: boolean; seatOnEnd?: boolean }
  | {
      type: "astar";
      gx: number;
      gy: number;
      endFace?: FacingDir;
      endBubble?: string;
      onArrive?: () => void;
      pts?: Point2D[];
      idx?: number;
    }
  | { type: "wait"; left: number; state?: AgentState; face?: FacingDir }
  | {
      type: "go-home";
      pts?: Point2D[];
      idx?: number;
      returnPts?: Point2D[];
      returnIdx?: number;
      targetSeatX?: number;
      targetSeatY?: number;
    };

interface AgentSim {
  id: string;
  x: number;
  y: number;
  dir: FacingDir;
  seated: boolean;
  state: AgentState;
  holdingCoffee: boolean;
  jobs: AgentJob[];
  lastPath: Point2D[];
  overrideBubble?: string;
  bubbleUntil?: number;
  faceOverride?: FacingDir;
  faceOverrideUntil?: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  col: string;
  life: number;
  maxLife: number;
}

interface ToolBadge {
  x: number;
  y: number;
  start: number;
  dur: number;
  kind: "ok" | "gear" | "fail";
}

interface FloatingTicker {
  x: number;
  y: number;
  text: string;
  tone: "ok" | "warn" | "fail" | "steel" | "beacon";
  start: number;
  dur: number;
}

export interface AgentTelemetrySignal {
  kind: "edit" | "bash" | "tool" | "subagent" | "error";
  updatedAt: number;
}

export interface StudioFloorHandle {
  triggerBrief: () => void;
  triggerHuddle: () => void;
  triggerWhiteboard: () => void;
  triggerCoffee: () => void;
  triggerIntercomCall: () => void;
  returnAllHome: () => void;
  sayTransient: (agentId: string, text: string, durSec?: number) => void;
  spawnFx: (agentId: string, kind: "ok" | "gear" | "fail" | "confetti") => void;
  spawnTicker: (agentId: string, text: string, tone?: "ok" | "warn" | "fail" | "steel" | "beacon") => void;
}

interface Props {
  agents: FloorAgent[];
  pendingGates?: ApprovalGate[];
  selectedId: string | null;
  activeRepo?: string | "all";
  suiteTheme?: SuiteVisualTheme;
  suiteDisplayName?: string;
  hqDisplayName?: string;
  suiteOpenTasks?: number;
  suiteBranch?: string;
  otherRepoGateCount?: number;
  worldId: WorldId;
  isLight: boolean;
  soundOn: boolean;
  floorLayout?: FloorLayoutOverride;
  agentTelemetry?: Record<string, AgentTelemetrySignal>;
  dvrOpen?: boolean;
  dvrReplayMode?: boolean;
  onToggleDvr?: () => void;
  onOpenDesigner?: () => void;
  onSelectAgent: (id: string | null) => void;
  onSwitchToHq?: () => void;
  suitePinned?: boolean;
  onTogglePinSuite?: () => void;
  onArchiveSuite?: () => void;
  onDeleteSuite?: () => void;
  onResolveGate?: (gateId: string, decision: "approved" | "denied", always?: boolean) => Promise<boolean> | boolean | void;
  onOpenInbox?: () => void;
  onFloorEvent?: (text: string) => void;
  onToast: (msg: string) => void;
  onContextAgent?: (e: React.MouseEvent, agent: FloorAgent) => void;
  onContextFloor?: (e: React.MouseEvent) => void;
}

function drawCrispRectOutline(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx, ry, w, 1);
  ctx.fillRect(rx, ry + h - 1, w, 1);
  ctx.fillRect(rx, ry, 1, h);
  ctx.fillRect(rx + w - 1, ry, 1, h);
}

export const StudioFloorCanvas = forwardRef<StudioFloorHandle, Props>(function StudioFloorCanvas(
  {
    agents,
    pendingGates = [],
    selectedId,
    activeRepo = "all",
    suiteTheme,
    suiteDisplayName,
    hqDisplayName = "Project floors",
    suiteOpenTasks,
    suiteBranch,
    otherRepoGateCount = 0,
    worldId,
    isLight,
    soundOn,
    floorLayout,
    agentTelemetry = {},
    dvrOpen = false,
    dvrReplayMode = false,
    onToggleDvr,
    onOpenDesigner,
    onSelectAgent,
    onSwitchToHq,
    suitePinned = false,
    onTogglePinSuite,
    onArchiveSuite,
    onDeleteSuite,
    onResolveGate,
    onOpenInbox,
    onFloorEvent,
    onToast,
    onContextAgent,
    onContextFloor
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const staticOffRef = useRef<HTMLCanvasElement | null>(null);
  const staticKeyRef = useRef<string>("");
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const gatePopRef = useRef<HTMLDivElement | null>(null);

  const [activeWing, setActiveWing] = useState(0);
  const [hideSettled, setHideSettled] = useState(false);

  const activeDesks = useMemo(() => buildCustomDesks(floorLayout), [floorLayout]);
  const activeDesksRef = useRef<DeskStation[]>(activeDesks);
  activeDesksRef.current = activeDesks;

  const wingLayout = useMemo(
    () => computeFloorWingLayout(agents, pendingGates, { hideSettled, activeWing, desks: activeDesks }),
    [agents, pendingGates, hideSettled, activeWing, activeDesks]
  );
  const seatedAgents = wingLayout.visibleAgents;

  // Reset active wing on repo change
  useEffect(() => {
    setActiveWing(0);
  }, [activeRepo]);

  // Auto-follow selected agent to its wing on mount or when selectedId changes (never overrides manual Wing tab clicks!)
  const prevSelectedIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevSelectedIdRef.current === selectedId) return;
    prevSelectedIdRef.current = selectedId;
    if (!selectedId) return;
    // If selected agent was hidden by Hide Settled, reveal settled threads automatically
    if (hideSettled && agents.some((a) => a.id === selectedId) && !wingLayout.wings.some((w) => w.agentIds.includes(selectedId))) {
      setHideSettled(false);
      return;
    }
    const targetWing = wingLayout.wings.find((w) => w.agentIds.includes(selectedId));
    if (targetWing) {
      setActiveWing(targetWing.index);
    }
  }, [selectedId, wingLayout.wings, hideSettled, agents]);

  // Keep activeWing clamped if Hide Settled collapses totalWings
  useEffect(() => {
    if (activeWing >= wingLayout.totalWings) {
      setActiveWing(Math.max(0, wingLayout.totalWings - 1));
    }
  }, [activeWing, wingLayout.totalWings]);

  const agentsRef = useRef<FloorAgent[]>(seatedAgents);
  agentsRef.current = seatedAgents;
  const telemetryRef = useRef<Record<string, AgentTelemetrySignal>>(agentTelemetry);
  telemetryRef.current = agentTelemetry;
  const [focusCam, setFocusCam] = useState(false);
  const focusCamRef = useRef(false);
  focusCamRef.current = focusCam;
  const camRef = useRef<{ zoom: number; cx: number; cy: number }>({ zoom: 1, cx: VW / 2, cy: VH / 2 });

  const simMapRef = useRef<Map<string, AgentSim>>(new Map());
  const gridRef = useRef<Uint8Array[]>(buildCollisionGrid(activeDesks));
  useEffect(() => {
    gridRef.current = buildCollisionGrid(activeDesks);
    // Keep seated agents snapped cleanly to relocated custom desk seats
    for (const a of agentsRef.current) {
      const sim = simMapRef.current.get(a.id);
      if (sim && sim.seated && sim.jobs.length === 0) {
        sim.x = a.seatX;
        sim.y = a.seatY;
      }
    }
  }, [activeDesks]);
  const fxRef = useRef<{
    ringing: Record<string, number>;
    onPhoneUntil: Record<string, number>;
    callArc: { x0: number; y0: number; x1: number; y1: number; start?: number; until: number } | null;
    espressoSteamUntil: number;
    whiteboardNotes: number;
    particles: Particle[];
    badges: ToolBadge[];
    tickers: FloatingTicker[];
    pulses: Record<string, { start: number; until: number; color: string }>;
  }>({
    ringing: {},
    onPhoneUntil: {},
    callArc: null,
    espressoSteamUntil: 0,
    whiteboardNotes: 4,
    particles: [],
    badges: [],
    tickers: [],
    pulses: {}
  });

  const timeRef = useRef(0);
  const autoLifeRef = useRef<{ nextAt: number; cursor: number }>({ nextAt: 4.5, cursor: 0 });
  const floorEventRef = useRef(onFloorEvent);
  floorEventRef.current = onFloorEvent;

  const [hoveredAgent, setHoveredAgent] = useState<FloorAgent | null>(null);
  const [hoveredElevator, setHoveredElevator] = useState(false);
  const [cardPos, setCardPos] = useState<{ left: number; top: number }>({ left: 16, top: 16 });
  const [activeGatePopover, setActiveGatePopover] = useState<{ gate: ApprovalGate; left: number; top: number } | null>(null);
  const [compactCanvas, setCompactCanvas] = useState(false);
  const [mobileZoomed, setMobileZoomed] = useState(false);
  const hoveredIdRef = useRef<string | null>(null);
  const hoveredElevatorRef = useRef(false);
  const suiteOptsRef = useRef<SuiteRenderOptions | undefined>(undefined);
  const hasReceptionist = agents.some((a) => a.id === "FRONT-01");
  suiteOptsRef.current =
    activeRepo !== "all" && suiteTheme
      ? {
          repo: activeRepo,
          floorLabel: suiteTheme.floorLabel,
          accent: suiteTheme.accent,
          rugA: isLight ? suiteTheme.rugALight : suiteTheme.rugADark,
          rugB: isLight ? suiteTheme.rugBLight : suiteTheme.rugBDark,
          rugTrim: suiteTheme.rugTrim,
          windowHorizon: isLight ? suiteTheme.windowHorizonLight : suiteTheme.windowHorizonDark,
          primaryBranch: suiteBranch ?? "main",
          hasReceptionist
        }
      : undefined;
  const suiteNotesRef = useRef<number | undefined>(suiteOpenTasks);
  suiteNotesRef.current = suiteOpenTasks;

  // Cache display canvas dimensions via ResizeObserver (zero per-frame getBoundingClientRect calls)
  useEffect(() => {
    const dst = canvasRef.current;
    if (!dst) return;
    const syncSize = () => {
      const r = dst.getBoundingClientRect();
      canvasSizeRef.current = { width: r.width, height: r.height };
      const isCompact = r.width > 0 && r.width < 520;
      setCompactCanvas((prev) => (prev === isCompact ? prev : isCompact));
    };
    syncSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
    ro?.observe(dst);
    window.addEventListener("resize", syncSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", syncSize);
    };
  }, []);

  // Close inline gate popover if the gate was resolved
  useEffect(() => {
    if (!activeGatePopover) return;
    const stillPending = pendingGates.some((g) => g.id === activeGatePopover.gate.id && g.status === "pending");
    if (!stillPending) setActiveGatePopover(null);
  }, [pendingGates, activeGatePopover]);

  // Move focus into .gate-pop ONLY when a new gate popover opens, and restore canvas focus on Escape
  const openGateId = activeGatePopover?.gate.id ?? null;
  useEffect(() => {
    if (!openGateId) return;
    gatePopRef.current?.focus();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setActiveGatePopover(null);
        canvasRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [openGateId]);

  // Sync seated wing agents into sim states without losing active walking positions
  useEffect(() => {
    const map = simMapRef.current;
    const liveIds = new Set(seatedAgents.map((a) => a.id));
    for (const id of [...map.keys()]) {
      if (!liveIds.has(id)) map.delete(id);
    }
    seatedAgents.forEach((a) => {
      const existing = map.get(a.id);
      if (!existing) {
        map.set(a.id, {
          id: a.id,
          x: a.seatX,
          y: a.seatY,
          dir: a.homeFace,
          seated: a.seatType !== "standing",
          state: a.state,
          holdingCoffee: false,
          jobs: [],
          lastPath: []
        });
      } else if (!existing.jobs.length) {
        existing.state = a.state;
        // Re-seat smoothly when active-first seating or Wing pagination moves an idle seated agent
        if (existing.seated && a.seatType !== "standing") {
          existing.x = a.seatX;
          existing.y = a.seatY;
          existing.dir = a.homeFace;
        }
      } else if (a.state === "alert") {
        // Gate alerts must surface immediately even if the agent is mid-walk or waiting
        existing.state = "alert";
      }
    });
  }, [seatedAgents]);

  const walkAgentTo = (
    agentId: string,
    gx: number,
    gy: number,
    endFace: FacingDir,
    endBubble?: string,
    returnAfterSec = 0,
    onArrive?: () => void
  ) => {
    const meta = agentsRef.current.find((x) => x.id === agentId);
    const sim = simMapRef.current.get(agentId);
    if (!meta || !sim) return;
    sim.jobs = [];
    if (sim.seated) {
      const exitPts = meta.exitPath && meta.exitPath.length > 0 ? meta.exitPath : [{ x: meta.exitX, y: meta.exitY }];
      sim.jobs.push({ type: "walk-points", pts: exitPts, idx: 0, unseatOnStart: true });
    }
    sim.jobs.push({ type: "astar", gx, gy, endFace, endBubble, onArrive });
    if (returnAfterSec > 0) {
      sim.jobs.push({ type: "wait", left: returnAfterSec, state: "idle", face: endFace });
      sim.jobs.push({ type: "go-home" });
    }
  };

  /** Synchronized group meeting: never sends someone solo, waits silently until everyone arrives, then speaks & leaves together. */
  const walkSyncedGroup = (
    members: Array<{ id: string; gx: number; gy: number; face: FacingDir; bubble: string }>,
    holdSec: number,
    onMeet?: () => void
  ) => {
    const present = members.filter((m) => Boolean(agentsRef.current.find((a) => a.id === m.id) && simMapRef.current.get(m.id)));
    if (present.length < 2) return;
    const arrived = new Set<string>();
    const onMemberArrive = (id: string) => {
      arrived.add(id);
      if (arrived.size < present.length) return;
      const now = timeRef.current;
      present.forEach((m) => {
        const s = simMapRef.current.get(m.id);
        if (!s) return;
        s.dir = m.face;
        s.overrideBubble = m.bubble;
        s.bubbleUntil = now + holdSec;
        const wj = s.jobs.find((j) => j.type === "wait");
        if (wj && wj.type === "wait") {
          wj.left = holdSec;
          wj.face = m.face;
        }
      });
      onMeet?.();
    };
    present.forEach((m) => {
      walkAgentTo(m.id, m.gx, m.gy, m.face, undefined, 8.0, () => onMemberArrive(m.id));
    });
  };

  useImperativeHandle(ref, () => ({
    triggerBrief: () => {
      playStudioTone(soundOn, "click");
      walkAgentTo("ORCH-01", 96, 188, "left", "Briefing Architect", 2.8, () => {
        const arch = simMapRef.current.get("CLAUDE-A");
        if (arch && arch.jobs.length === 0) {
          arch.faceOverride = "right";
          arch.faceOverrideUntil = timeRef.current + 2.8;
        }
      });
      onToast("[orch] Director walking through doorway to brief Architect");
    },
    triggerHuddle: () => {
      playStudioTone(soundOn, "click");
      walkSyncedGroup(
        [
          { id: "ORCH-01", gx: 204, gy: 100, face: "right", bubble: "Sprint huddle" },
          { id: "CLAUDE-A", gx: 236, gy: 100, face: "up", bubble: "PKCE ready" },
          { id: "GEMINI-C", gx: 260, gy: 100, face: "left", bubble: "LX 512 clean" }
        ],
        3.4
      );
      onToast("[orch] Crew gathering in Conference Room for huddle");
    },
    triggerWhiteboard: () => {
      playStudioTone(soundOn, "click");
      walkSyncedGroup(
        [
          { id: "CLAUDE-A", gx: 132, gy: 138, face: "up", bubble: "Pinning fact #15" },
          { id: "GEMINI-C", gx: 156, gy: 138, face: "up", bubble: "Syncing tokens" }
        ],
        2.8,
        () => {
          fxRef.current.whiteboardNotes = Math.min(5, fxRef.current.whiteboardNotes + 1);
        }
      );
      onToast("[board] Architect & Designer syncing at whiteboard");
    },
    triggerCoffee: () => {
      playStudioTone(soundOn, "click");
      walkAgentTo("WRITER-E", 436, 162, "up", "brewing espresso", 2.8, () => {
        fxRef.current.espressoSteamUntil = timeRef.current + 3.4;
        const sim = simMapRef.current.get("WRITER-E");
        if (sim) sim.holdingCoffee = true;
      });
      onToast("[coffee] Scribe heading to Espresso Nook");
    },
    triggerIntercomCall: () => {
      const t = timeRef.current;
      // Phase 1: Ring briefly, Phase 2: Pick up handset and talk on the line!
      fxRef.current.ringing["FRONT-01"] = t + 1.0;
      fxRef.current.onPhoneUntil["FRONT-01"] = t + 4.0;
      fxRef.current.ringing["ORCH-01"] = t + 1.6;
      fxRef.current.onPhoneUntil["ORCH-01"] = t + 4.4;
      fxRef.current.callArc = { x0: 368, y0: 210, x1: 45, y1: 68, start: t + 1.6, until: t + 4.2 };
      const r = simMapRef.current.get("FRONT-01");
      const d = simMapRef.current.get("ORCH-01");
      if (r) {
        r.overrideBubble = "[call] patching Ext 100";
        r.bubbleUntil = t + 4.0;
      }
      if (d) {
        d.overrideBubble = "[call] on the line";
        d.bubbleUntil = t + 4.4;
      }
      playStudioTone(soundOn, "chirp");
      onToast("[ext] Reception (Ext 000) patched incoming call to Director (Ext 100)");
    },
    returnAllHome: () => {
      simMapRef.current.forEach((sim) => {
        if (!sim.seated) {
          sim.jobs = [{ type: "go-home" }];
        }
      });
      onToast("[ok] All agents returning to desks via A*");
    },
    sayTransient: (agentId, text, durSec = 3.8) => {
      const sim = simMapRef.current.get(agentId);
      if (!sim) return;
      sim.overrideBubble = text;
      sim.bubbleUntil = timeRef.current + durSec;
    },
    spawnFx: (agentId, kind) => {
      const sim = simMapRef.current.get(agentId);
      if (!sim) return;
      const t = timeRef.current;
      fxRef.current.pulses[agentId] = {
        start: t,
        until: t + 0.85,
        color: kind === "ok" || kind === "confetti" ? "#3DDC97" : kind === "fail" ? "#FFC247" : "#F06E2B"
      };
      if (kind === "confetti") {
        const cols = ["#74B8E8", "#F06E2B", "#3DDC97", "#FFC247", "#FFFFFF"];
        for (let i = 0; i < 24; i++) {
          const ang = -Math.PI * (0.15 + Math.random() * 0.7);
          const spd = 24 + Math.random() * 34;
          fxRef.current.particles.push({
            x: sim.x,
            y: sim.y - 10,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 14,
            col: cols[i % cols.length],
            life: 0,
            maxLife: 1.4 + Math.random() * 0.5
          });
        }
        playStudioTone(soundOn, "ok");
      } else {
        fxRef.current.badges.push({ x: sim.x, y: sim.y, start: t, dur: 2.4, kind });
        playStudioTone(soundOn, kind === "ok" ? "ok" : kind === "fail" ? "fail" : "click");
      }
    },
    spawnTicker: (agentId, text, tone = "steel") => {
      const sim = simMapRef.current.get(agentId);
      if (!sim || !text.trim()) return;
      const t = timeRef.current;
      fxRef.current.tickers.push({
        x: sim.x + (Math.random() - 0.5) * 10,
        y: sim.y - 14,
        text: text.trim().slice(0, 22),
        tone,
        start: t,
        dur: 2.6
      });
      if (fxRef.current.tickers.length > 24) {
        fxRef.current.tickers = fxRef.current.tickers.slice(-24);
      }
    }
  }));

  const repaint = useRef<() => void>(undefined);
  useEffect(() => { repaint.current?.(); });
  // With reduced motion a desk glow is painted once, so the room has to be painted again when it ends.
  useEffect(() => {
    const timers = Object.values(agentTelemetry)
      .map((signal) => signal.updatedAt + GLOW_MS - Date.now())
      .filter((left) => left >= 0)
      .map((left) => window.setTimeout(() => repaint.current?.(), left + 1));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [agentTelemetry]);

  // Draw at native pixel resolution only while this floor is visible.
  useEffect(() => {
    if (!offRef.current) {
      const c = document.createElement("canvas");
      c.width = VW;
      c.height = VH;
      offRef.current = c;
    }
    if (!staticOffRef.current) {
      const sc = document.createElement("canvas");
      sc.width = VW;
      sc.height = VH;
      staticOffRef.current = sc;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    let lastTs = performance.now();

    const step = (now: number, still: boolean) => {
      const dt = still ? 0 : Math.max(0, Math.min(0.08, (now - lastTs) / 1000));
      lastTs = now;
      timeRef.current += dt;
      const tSec = timeRef.current;

      const off = offRef.current!;
      const ctx = off.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      const p = getWorldPalette(worldId, isLight);
      const grid = gridRef.current;
      const fx = fxRef.current;

      // 0. Autonomous Studio Life Scheduler (calm, organic office movement & interactions)
      if (still) {
        fx.ringing = {};
        fx.onPhoneUntil = {};
        fx.callArc = null;
        fx.particles = [];
        fx.pulses = {};
        fx.badges = [];
        fx.tickers = [];
        // Keep selections and approval indicators live without idle walks,
        // camera travel, flashing lamps or floating effects.
        for (const agent of agentsRef.current) {
          const sim = simMapRef.current.get(agent.id);
          if (!sim) continue;
          sim.jobs = [];
          sim.x = agent.seatX;
          sim.y = agent.seatY;
          sim.dir = agent.homeFace;
          sim.seated = agent.seatType !== "standing";
          sim.state = agent.state;
          sim.holdingCoffee = false;
          sim.lastPath = [];
          sim.overrideBubble = undefined;
          sim.bubbleUntil = undefined;
        }
      } else if (tSec >= autoLifeRef.current.nextAt) {
        const stepIdx = autoLifeRef.current.cursor % 6;
        autoLifeRef.current.cursor += 1;
        autoLifeRef.current.nextAt = tSec + 10.0 + (stepIdx % 3) * 2.4;

        const isFree = (id: string) => {
          const s = simMapRef.current.get(id);
          return Boolean(s && s.jobs.length === 0);
        };
        const speak = (id: string, text: string, dur = 3.6) => {
          const s = simMapRef.current.get(id);
          if (!s) return;
          s.overrideBubble = text;
          s.bubbleUntil = tSec + dur;
        };

        if (stepIdx === 0 && isFree("FRONT-01") && isFree("ORCH-01")) {
          // Ring briefly -> pick up handset -> talk on line -> hang up!
          fx.ringing["FRONT-01"] = tSec + 1.0;
          fx.onPhoneUntil["FRONT-01"] = tSec + 4.0;
          fx.ringing["ORCH-01"] = tSec + 1.6;
          fx.onPhoneUntil["ORCH-01"] = tSec + 4.4;
          fx.callArc = { x0: 368, y0: 210, x1: 45, y1: 68, start: tSec + 1.6, until: tSec + 4.2 };
          speak("FRONT-01", "[call] patching Ext 100", 4.0);
          speak("ORCH-01", "[call] copy, routing", 4.4);
          floorEventRef.current?.("Reception answered Ext 000 and patched call to Director");
        } else if (stepIdx === 1 && isFree("WRITER-E")) {
          // Walk directly in front of south-facing Espresso groupheads; steam & mug trigger ON ARRIVAL
          walkAgentTo("WRITER-E", 436, 162, "up", "brewing espresso", 2.8, () => {
            fx.espressoSteamUntil = timeRef.current + 3.4;
            const s = simMapRef.current.get("WRITER-E");
            if (s) s.holdingCoffee = true;
          });
          floorEventRef.current?.("Scribe stepped over to the Espresso Nook");
        } else if (stepIdx === 2 && isFree("ORCH-01")) {
          // Director steps behind desk -> doorway -> check in with first bullpen crew member on this floor
          const targetCrew =
            agentsRef.current.find((a) => a.id === "CLAUDE-A") ??
            agentsRef.current.find((a) => a.seatType === "bullpen");
          if (targetCrew) {
            const checkBubble = targetCrew.id === "CLAUDE-A" ? "checking pkce.rs" : `syncing ${targetCrew.worktree.slice(0, 14)}`;
            walkAgentTo("ORCH-01", 96, 188, "left", checkBubble, 2.8, () => {
              const peer = simMapRef.current.get(targetCrew.id);
              if (peer && peer.jobs.length === 0) {
                peer.faceOverride = "right";
                peer.faceOverrideUntil = timeRef.current + 2.8;
              }
            });
            floorEventRef.current?.(`Director checking in with ${targetCrew.name} on ${targetCrew.worktree}`);
          }
        } else if (stepIdx === 3 && isFree("LOCAL-D")) {
          // Walk out of the enclosed Server Room to the Break Nook water cooler (x=408, y=156)
          walkAgentTo("LOCAL-D", 408, 156, "up", "refilling cup", 2.4);
          floorEventRef.current?.("Archivist stepped out of the Server Room to the water cooler");
        } else if (stepIdx === 4 && isFree("CLAUDE-A") && isFree("GEMINI-C")) {
          walkSyncedGroup(
            [
              { id: "CLAUDE-A", gx: 132, gy: 138, face: "up", bubble: "syncing tokens" },
              { id: "GEMINI-C", gx: 156, gy: 138, face: "up", bubble: "updating LX 512" }
            ],
            3.0,
            () => {
              fx.whiteboardNotes = Math.min(5, fx.whiteboardNotes + 1);
              floorEventRef.current?.("Architect & Designer synced at the studio whiteboard");
            }
          );
        } else if (stepIdx === 5 && isFree("ORCH-01") && isFree("GEMINI-C")) {
          // Walk cleanly into Conference Room & wait until BOTH arrive before speaking and facing each other
          walkSyncedGroup(
            [
              { id: "ORCH-01", gx: 204, gy: 100, face: "right", bubble: "quick standup" },
              { id: "GEMINI-C", gx: 236, gy: 100, face: "left", bubble: "UI audit ready" }
            ],
            3.2,
            () => {
              floorEventRef.current?.("Director & Designer held a quick Conference Room standup");
            }
          );
        }
      }

      // 1. Step multi-leg unseat, A* paths, and safe go-home transitions
      const speed = 48;
      agentsRef.current.forEach((meta) => {
        const sim = simMapRef.current.get(meta.id);
        if (!sim || !sim.jobs.length) return;
        const job = sim.jobs[0];
        if (job.type === "walk-points") {
          if (job.unseatOnStart) sim.seated = false;
          if (job.idx >= job.pts.length) {
            if (job.seatOnEnd) {
              sim.seated = meta.seatType !== "standing";
              sim.dir = meta.homeFace;
              sim.state = meta.state;
              sim.overrideBubble = undefined;
              sim.bubbleUntil = undefined;
              sim.holdingCoffee = false;
              sim.lastPath = [];
            }
            sim.jobs.shift();
            return;
          }
          const pt = job.pts[job.idx];
          const dx = pt.x - sim.x;
          const dy = pt.y - sim.y;
          const d = Math.hypot(dx, dy);
          sim.state = "walking";
          if (d > 0.4) sim.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
          if (d <= speed * dt + 0.8) {
            sim.x = pt.x;
            sim.y = pt.y;
            job.idx += 1;
          } else {
            sim.x += (dx / d) * speed * dt;
            sim.y += (dy / d) * speed * dt;
          }
        } else if (job.type === "astar") {
          if (!job.pts) {
            job.pts = findAStar(grid, sim.x, sim.y, job.gx, job.gy);
            job.idx = 0;
            sim.lastPath = job.pts;
          }
          if (!job.pts.length) {
            // Unreachable goal: stay safely where we are (never clip through walls!)
            sim.state = "idle";
            sim.jobs.shift();
            return;
          }
          if ((job.idx ?? 0) >= job.pts.length) {
            sim.dir = job.endFace ?? "down";
            if (job.endBubble) {
              sim.overrideBubble = job.endBubble;
              sim.bubbleUntil = tSec + 3.4;
            }
            job.onArrive?.();
            sim.state = "idle";
            sim.jobs.shift();
            return;
          }
          const pt = job.pts[job.idx ?? 0];
          const dx = pt.x - sim.x;
          const dy = pt.y - sim.y;
          const d = Math.hypot(dx, dy);
          if (d > 0.4) sim.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
          if (d <= speed * dt + 0.8) {
            sim.x = pt.x;
            sim.y = pt.y;
            job.idx = (job.idx ?? 0) + 1;
          } else {
            sim.state = "walking";
            sim.x += (dx / d) * speed * dt;
            sim.y += (dy / d) * speed * dt;
          }
        } else if (job.type === "wait") {
          sim.state = meta.state === "alert" ? "alert" : (job.state ?? "idle");
          if (job.face) sim.dir = job.face;
          job.left -= dt;
          if (job.left <= 0) sim.jobs.shift();
        } else if (job.type === "go-home") {
          // If active-first seating reassigned this agent mid-return, re-plan A* to the new home exit so it never clips walls!
          if (job.targetSeatX !== meta.seatX || job.targetSeatY !== meta.seatY) {
            job.pts = undefined;
            job.returnPts = undefined;
            job.idx = 0;
            job.returnIdx = 0;
            job.targetSeatX = meta.seatX;
            job.targetSeatY = meta.seatY;
          }
          if (!job.pts) {
            job.pts = findAStar(grid, sim.x, sim.y, meta.exitX, meta.exitY);
            job.idx = 0;
            sim.lastPath = job.pts;
          }
          if (isGoHomePathBlocked(job.pts)) {
            // Unreachable home exit (e.g. blocked doorway): stay put rather than clipping walls!
            sim.state = "idle";
            sim.lastPath = [];
            sim.jobs.shift();
            return;
          }
          if ((job.idx ?? 0) < (job.pts?.length ?? 0)) {
            const pt = job.pts![job.idx ?? 0];
            const dx = pt.x - sim.x;
            const dy = pt.y - sim.y;
            const d = Math.hypot(dx, dy);
            if (d > 0.4) sim.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
            if (d <= speed * dt + 0.8) {
              sim.x = pt.x;
              sim.y = pt.y;
              job.idx = (job.idx ?? 0) + 1;
            } else {
              sim.state = "walking";
              sim.x += (dx / d) * speed * dt;
              sim.y += (dy / d) * speed * dt;
            }
          } else {
            // Reverse the safe exitPath back to the seat so behind-desk seats never cross their desk!
            if (!job.returnPts) {
              job.returnPts = buildReturnToSeatPath(meta.seatX, meta.seatY, meta.exitPath);
              job.returnIdx = 0;
            }
            const rIdx = job.returnIdx ?? 0;
            if (rIdx >= job.returnPts.length) {
              sim.x = meta.seatX;
              sim.y = meta.seatY;
              sim.seated = meta.seatType !== "standing";
              sim.dir = meta.homeFace;
              sim.state = meta.state;
              sim.overrideBubble = undefined;
              sim.bubbleUntil = undefined;
              sim.holdingCoffee = false;
              sim.lastPath = [];
              sim.jobs.shift();
            } else {
              const pt = job.returnPts[rIdx];
              const dx = pt.x - sim.x;
              const dy = pt.y - sim.y;
              const d = Math.hypot(dx, dy);
              sim.state = "walking";
              if (d > 0.4) sim.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
              if (d <= speed * dt + 0.8) {
                sim.x = pt.x;
                sim.y = pt.y;
                job.returnIdx = rIdx + 1;
              } else {
                sim.x += (dx / d) * speed * dt;
                sim.y += (dy / d) * speed * dt;
              }
            }
          }
        }
      });

      // 2. Blit cached static room layer (only rebuilt on theme/world/suite/whiteboard change!) + tiny animations
      const suiteOpts = suiteOptsRef.current;
      const wbNotes =
        suiteOpts && typeof suiteNotesRef.current === "number"
          ? Math.max(1, Math.min(5, suiteNotesRef.current))
          : fx.whiteboardNotes;
      const hourBucket = new Date().getHours();
      const sKey = `${worldId}|${isLight ? "L" : "D"}|${wbNotes}|h${hourBucket}|${suiteOpts ? `${suiteOpts.repo}:${suiteOpts.accent}:${suiteOpts.hasReceptionist ? "r" : "c"}` : "hq"}`;
      if (staticKeyRef.current !== sKey) {
        const sctx = staticOffRef.current!.getContext("2d")!;
        sctx.imageSmoothingEnabled = false;
        drawStaticRoomBase(sctx, p, wbNotes, suiteOpts);
        staticKeyRef.current = sKey;
      }
      ctx.drawImage(staticOffRef.current!, 0, 0);
      drawStaticRoomAnimations(ctx, p, tSec, suiteOpts);

      // 3. Full Y-sorted render queue (ALL furniture, desks, suites, plants, editor props & walking agents!)
      const renderables: Array<{ y: number; draw: () => void }> = [];

      // Director Executive Chair (y=54 behind walking/seated Director) & Executive Desk (y=72 in front!)
      const dirMeta = agentsRef.current.find((a) => a.id === "ORCH-01");
      const dirSim = simMapRef.current.get("ORCH-01");
      const dirRinging = tSec < (fx.ringing["ORCH-01"] ?? 0);
      const dirOnPhone = Boolean(dirSim?.seated) && !dirRinging && tSec < (fx.onPhoneUntil["ORCH-01"] ?? 0);
      renderables.push({
        y: 54,
        draw: () => {
          drawExecChairBehind(ctx, 68, 62, p);
          if (dirMeta && dirSim && dirSim.seated) {
            drawTallCrewSprite(ctx, {
              x: dirSim.x,
              y: dirSim.y,
              dir: dirSim.dir,
              state: dirSim.state,
              seated: true,
              onPhone: dirOnPhone,
              seed: 0.3,
              appearance: dirMeta.appearance,
              tSec
            });
          }
        }
      });
      renderables.push({
        y: 72,
        draw: () => {
          drawDirectorExecutiveDesk(
            ctx,
            dirSim?.seated ? dirSim.state : "idle",
            Boolean(dirSim?.seated),
            dirMeta?.appearance,
            dirRinging,
            p,
            tSec,
            dirOnPhone
          );
        }
      });

      // Conference Room Suite + War-Room Overflow Seats (slots 7..12, Y-sorted at y=76)
      const warRoomOccupants = new Map<string, WarRoomOccupant>();
      agentsRef.current.forEach((meta) => {
        if (meta.seatType !== "war-room" || !meta.deskId) return;
        const sim = simMapRef.current.get(meta.id);
        if (!sim) return;
        const effectiveDir =
          sim.faceOverride && sim.faceOverrideUntil && tSec < sim.faceOverrideUntil ? sim.faceOverride : sim.dir;
        warRoomOccupants.set(meta.deskId, {
          agent: meta,
          x: sim.x,
          y: sim.y,
          dir: effectiveDir,
          state: sim.state,
          seated: sim.seated
        });
      });
      renderables.push({
        y: 76,
        draw: () => drawConferenceRoomSuite(ctx, p, warRoomOccupants, tSec)
      });

      // Commercial Espresso Nook + Relocated Water Cooler (Y-sorted at y=136 in Break Nook, safely outside Server Room)
      renderables.push({
        y: 136,
        draw: () => {
          drawWaterCooler(ctx, 400, 114, p, tSec);
          drawEspressoNook(ctx, p, tSec, tSec < fx.espressoSteamUntil);
        }
      });

      // Network Copier (Y-sorted at y=204)
      renderables.push({
        y: 204,
        draw: () => drawCopier(ctx, p, tSec)
      });

      // Front Reception Chair & Counter (or Suite Branch Telemetry Console on upper repo suites without Receptionist!)
      const recMeta = agentsRef.current.find((a) => a.id === "FRONT-01");
      const recSim = simMapRef.current.get("FRONT-01");
      const recRinging = tSec < (fx.ringing["FRONT-01"] ?? 0);
      const recOnPhone = Boolean(recSim?.seated) && !recRinging && tSec < (fx.onPhoneUntil["FRONT-01"] ?? 0);
      if (suiteOpts && !recMeta) {
        renderables.push({
          y: 214,
          draw: () => drawSuiteBranchConsole(ctx, p, suiteOpts, tSec)
        });
      } else {
        renderables.push({
          y: 196,
          draw: () => {
            drawExecChairBehind(ctx, 391, 204, p);
            if (recMeta && recSim && recSim.seated) {
              drawTallCrewSprite(ctx, {
                x: recSim.x,
                y: recSim.y,
                dir: recSim.dir,
                state: recSim.state,
                seated: true,
                onPhone: recOnPhone,
                seed: 7.2,
                appearance: recMeta.appearance,
                tSec
              });
            }
          }
        });
        renderables.push({
          y: 214,
          draw: () => {
            drawReceptionDesk(
              ctx,
              recSim?.seated ? recSim.state : "idle",
              Boolean(recSim?.seated),
              recMeta?.appearance,
              recRinging,
              p,
              tSec,
              recOnPhone
            );
          }
        });
      }

      // Static Potted Ficus Trees (Y-sorted at py + 6)
      STATIC_PLANTS.forEach(([px, py]) => {
        renderables.push({
          y: py + 6,
          draw: () => drawFicusTree(ctx, px, py, p, tSec)
        });
      });

      // Bullpen Desks (mapped 1:1 to current wing's bullpen agents via computeFloorWingLayout & custom floorLayout)
      activeDesksRef.current.forEach((d) => {
        const occ = agentsRef.current.find((a) => a.seatType === "bullpen" && a.deskId === d.id);
        const sim = occ ? simMapRef.current.get(occ.id) : undefined;
        const seatedHere = Boolean(occ && sim && sim.seated);
        renderables.push({
          y: d.y,
          draw: () => {
            drawBullpenDesk(
              ctx,
              d,
              occ,
              seatedHere,
              Boolean(occ && tSec < (fx.ringing[occ.id] ?? 0)),
              p,
              tSec
            );
            if (seatedHere && occ && sim) {
              const effectiveDir =
                sim.faceOverride && sim.faceOverrideUntil && tSec < sim.faceOverrideUntil ? sim.faceOverride : sim.dir;
              if (effectiveDir === "up") {
                drawBullpenDeskHands(ctx, d.x, d.y, occ.appearance, sim.state, occ.num * 1.1, tSec);
              }
            }
            drawChairSeat(ctx, d.seatX, d.seatY + 3, p);
            if (seatedHere && occ && sim) {
              const effectiveDir =
                sim.faceOverride && sim.faceOverrideUntil && tSec < sim.faceOverrideUntil ? sim.faceOverride : sim.dir;
              drawTallCrewSprite(ctx, {
                x: sim.x,
                y: sim.y,
                dir: effectiveDir,
                state: sim.state,
                seated: true,
                seed: occ.num * 1.1,
                appearance: occ.appearance,
                tSec
              });
            }
            drawChairBackrestInFront(ctx, d.seatX, d.seatY + 3, p);
          }
        });
      });

      // Walking / Standing Agents
      agentsRef.current.forEach((meta) => {
        const sim = simMapRef.current.get(meta.id);
        if (!sim || sim.seated) return;
        renderables.push({
          y: sim.y,
          draw: () =>
            drawTallCrewSprite(ctx, {
              x: sim.x,
              y: sim.y,
              dir: sim.dir,
              state: sim.state,
              seated: false,
              holdingCoffee: sim.holdingCoffee,
              seed: meta.num * 1.1,
              appearance: meta.appearance,
              tSec
            })
        });
      });

      renderables.sort((a, b) => a.y - b.y);
      renderables.forEach((r) => r.draw());

      // Intercom call arc (active once both parties are on the line!)
      if (fx.callArc && tSec >= (fx.callArc.start ?? 0) && tSec < fx.callArc.until) {
        ctx.save();
        ctx.strokeStyle = "#74B8E8";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.lineDashOffset = -tSec * 18;
        ctx.beginPath();
        ctx.moveTo(fx.callArc.x0 + 0.5, fx.callArc.y0 + 0.5);
        ctx.quadraticCurveTo(
          (fx.callArc.x0 + fx.callArc.x1) / 2,
          Math.min(fx.callArc.y0, fx.callArc.y1) - 22,
          fx.callArc.x1 + 0.5,
          fx.callArc.y1 + 0.5
        );
        ctx.stroke();
        ctx.restore();
      }

      // Crisp 1px pixel-aligned selection/hover brackets & tactile dispatch pulse rings!
      agentsRef.current.forEach((meta) => {
        const sim = simMapRef.current.get(meta.id);
        if (!sim) return;
        const pulse = fx.pulses[meta.id];
        if (pulse && tSec < pulse.until) {
          const prog = Math.max(0, Math.min(1, (tSec - pulse.start) / Math.max(0.01, pulse.until - pulse.start)));
          const r = Math.round(10 + prog * 14);
          drawCrispRectOutline(
            ctx,
            Math.round(sim.x - r),
            Math.round(sim.y - r),
            r * 2,
            r * 2,
            pulse.color
          );
        }
        if (meta.id === selectedId || meta.id === hoveredIdRef.current) {
          drawCrispRectOutline(
            ctx,
            Math.round(sim.x - 13),
            Math.round(sim.y - 14),
            26,
            26,
            meta.id === selectedId ? "#F06E2B" : "#74B8E8"
          );
        }
      });

      // 4. Blit nearest-neighbor pixel buffer + Native Full-DPR HiDPI Foreground Text & FX!
      const dst = canvasRef.current;
      if (dst) {
        const { width: rw, height: rh } = canvasSizeRef.current;
        if (rw > 0 && rh > 0) {
          const dpr = Math.min(window.devicePixelRatio || 1, 3);
          const pw = Math.round(rw * dpr);
          const ph = Math.round(rh * dpr);
          if (dst.width !== pw || dst.height !== ph) {
            dst.width = pw;
            dst.height = ph;
          }
          // Smooth Focus Cam zoom/pan lerp centered on selected agent
          const focusSim = focusCamRef.current && selectedId ? simMapRef.current.get(selectedId) : null;
          const targetZoom = focusSim ? 1.55 : 1.0;
          const halfW = VW / (2 * targetZoom);
          const halfH = VH / (2 * targetZoom);
          const targetCx = focusSim ? Math.max(halfW, Math.min(VW - halfW, focusSim.x)) : VW / 2;
          const targetCy = focusSim ? Math.max(halfH, Math.min(VH - halfH, focusSim.y)) : VH / 2;
          const ease = still ? 1 : Math.min(1, dt * 7.5);
          camRef.current.zoom += (targetZoom - camRef.current.zoom) * ease;
          camRef.current.cx += (targetCx - camRef.current.cx) * ease;
          camRef.current.cy += (targetCy - camRef.current.cy) * ease;
          const cam = camRef.current;
          const viewW = VW / cam.zoom;
          const viewH = VH / cam.zoom;
          const viewX = Math.max(0, Math.min(VW - viewW, cam.cx - viewW / 2));
          const viewY = Math.max(0, Math.min(VH - viewH, cam.cy - viewH / 2));

          const dc = dst.getContext("2d")!;
          dc.setTransform(1, 0, 0, 1, 0, 0);
          dc.imageSmoothingEnabled = false;
          dc.drawImage(off, viewX, viewY, viewW, viewH, 0, 0, pw, ph);

          dc.setTransform(dpr, 0, 0, dpr, 0, 0);
          dc.imageSmoothingEnabled = true;
          const sx = rw / viewW;
          const sy = rh / viewH;
          const toScreenX = (vx: number) => (vx - viewX) * sx;
          const toScreenY = (vy: number) => (vy - viewY) * sy;
          const fontPx = Math.max(8, Math.round(11 * Math.min(1.15, (rw / VW) / 1.45)));
          const placed: Array<{ x: number; y: number; w: number; h: number }> = [];

          // Real-time desk monitor telemetry glow halo keyed to active tool kind
          const nowWall = Date.now();
          dc.save();
          for (const meta of agentsRef.current) {
            const sig = telemetryRef.current[meta.id];
            if (!sig || nowWall - sig.updatedAt > GLOW_MS) continue;
            const sim = simMapRef.current.get(meta.id);
            if (!sim) continue;
            const glowCol =
              sig.kind === "edit"
                ? "rgba(61, 220, 151, 0.34)"
                : sig.kind === "bash"
                  ? "rgba(255, 194, 71, 0.34)"
                  : sig.kind === "subagent"
                    ? "rgba(240, 110, 43, 0.36)"
                    : sig.kind === "error"
                      ? "rgba(244, 63, 94, 0.40)"
                      : "rgba(116, 184, 232, 0.34)";
            const mx = toScreenX(sim.x);
            const my = toScreenY(sim.y - (sim.seated ? 11 : 4));
            const pulseR = (10 + Math.sin(tSec * 5 + meta.num) * 2.5) * Math.min(sx, sy);
            const grad = dc.createRadialGradient(mx, my, 1, mx, my, pulseR);
            grad.addColorStop(0, glowCol);
            grad.addColorStop(1, "rgba(0,0,0,0)");
            dc.fillStyle = grad;
            dc.beginPath();
            dc.arc(mx, my, pulseR, 0, Math.PI * 2);
            dc.fill();
          }
          dc.restore();

          // Upper Repo Suite DPR Labels: crisp Elevator Bay button + Suite Branch Console readout
          if (suiteOpts) {
            const elevFont = Math.max(7, Math.round(9 * Math.min(1, (rw / VW) / 1.45)));
            dc.save();
            dc.font = `700 ${elevFont}px "Azeret Mono", Consolas, monospace`;
            dc.textAlign = "center";
            dc.textBaseline = "middle";
            const ex = Math.round(toScreenX(398));
            const ey = Math.round(toScreenY(242));
            const label = hoveredElevatorRef.current
              ? `${suiteOpts.floorLabel} -> DIRECTORY HQ`
              : `${suiteOpts.floorLabel} · ELEVATOR`;
            const ew = Math.ceil(dc.measureText(label).width) + 10;
            const eh = elevFont + 6;
            dc.fillStyle = hoveredElevatorRef.current ? suiteOpts.accent : "rgba(11,13,19,0.88)";
            dc.fillRect(Math.round(ex - ew / 2), Math.round(ey - eh / 2), ew, eh);
            dc.strokeStyle = suiteOpts.accent;
            dc.lineWidth = hoveredElevatorRef.current ? 1.5 : 1;
            dc.strokeRect(Math.round(ex - ew / 2) + 0.5, Math.round(ey - eh / 2) + 0.5, ew - 1, eh - 1);
            dc.fillStyle = hoveredElevatorRef.current ? "#121417" : "#F2F3F7";
            dc.fillText(label, ex, ey + 0.5);

            if (!recMeta && suiteOpts.primaryBranch) {
              const bLabel = suiteOpts.primaryBranch.slice(0, 18);
              const bx = Math.round(toScreenX(398));
              const by = Math.round(toScreenY(191));
              const bw = Math.ceil(dc.measureText(bLabel).width) + 8;
              const bh = elevFont + 4;
              dc.fillStyle = isLight ? "rgba(255,255,255,0.9)" : "rgba(11,13,19,0.84)";
              dc.fillRect(Math.round(bx - bw / 2), Math.round(by - bh / 2), bw, bh);
              dc.strokeStyle = isLight ? "rgba(18,20,23,0.22)" : "rgba(255,255,255,0.16)";
              dc.lineWidth = 1;
              dc.strokeRect(Math.round(bx - bw / 2) + 0.5, Math.round(by - bh / 2) + 0.5, bw - 1, bh - 1);
              dc.fillStyle = isLight ? "#121417" : "#DCE6F2";
              dc.fillText(bLabel, bx, by + 0.5);
            }
            dc.restore();
          }

          // Live parent -> child delegation/fork signal arcs on the floor
          const familyLinks = findVisibleFloorFamilyLinks(agentsRef.current);
          if (familyLinks.length > 0) {
            dc.save();
            for (const link of familyLinks) {
              const pSim = simMapRef.current.get(link.parentId);
              const cSim = simMapRef.current.get(link.childId);
              if (!pSim || !cSim) continue;
              const px = toScreenX(pSim.x);
              const py = toScreenY(pSim.y - 6);
              const cx = toScreenX(cSim.x);
              const cy = toScreenY(cSim.y - 6);
              const mx = (px + cx) / 2;
              const my = Math.min(py, cy) - Math.max(18, Math.min(44, Math.hypot(cx - px, cy - py) * 0.22));
              const isFocused =
                selectedId === link.parentId ||
                selectedId === link.childId ||
                hoveredIdRef.current === link.parentId ||
                hoveredIdRef.current === link.childId;
              const stroke = isFocused
                ? "#F06E2B"
                : link.relationship === "fork"
                  ? isLight
                    ? "#127247"
                    : "#3DDC97"
                  : isLight
                    ? "#2E6A94"
                    : "#74B8E8";
              dc.beginPath();
              dc.moveTo(px, py);
              dc.quadraticCurveTo(mx, my, cx, cy);
              dc.strokeStyle = stroke;
              dc.globalAlpha = isFocused ? 0.92 : link.active ? 0.62 : 0.34;
              dc.lineWidth = isFocused ? 2 : 1.4;
              dc.setLineDash([4, 4]);
              dc.lineDashOffset = link.active ? -(tSec * 22) : 0;
              dc.stroke();

              // Crisp travelling signal pulse dot when parent or child is active
              if (link.active) {
                const u = (tSec * 0.65) % 1;
                const inv = 1 - u;
                const qx = inv * inv * px + 2 * inv * u * mx + u * u * cx;
                const qy = inv * inv * py + 2 * inv * u * my + u * u * cy;
                dc.setLineDash([]);
                dc.globalAlpha = 0.95;
                dc.fillStyle = stroke;
                dc.beginPath();
                dc.arc(qx, qy, isFocused ? 3.2 : 2.4, 0, Math.PI * 2);
                dc.fill();
              }
            }
            dc.setLineDash([]);
            dc.restore();
          }

          agentsRef.current.forEach((meta) => {
            const sim = simMapRef.current.get(meta.id);
            if (!sim) return;
            const ax = Math.round(toScreenX(sim.x));
            const ay = Math.round(toScreenY(sim.y));
            const isSelected = meta.id === selectedId;
            const isHovered = meta.id === hoveredIdRef.current;
            const isAlert = sim.state === "alert";

            // Quiet-by-default nameplates with WCAG AA >= 4.5:1 contrast (deep ink on beacon/warn!)
            if (isSelected || isHovered || isAlert) {
              dc.font = `700 ${fontPx}px "Azeret Mono", Consolas, monospace`;
              dc.textBaseline = "middle";
              const padX = fontPx <= 9 ? 4 : 5;
              const nw = Math.ceil(dc.measureText(meta.name).width) + padX * 2;
              const nh = fontPx + 5;
              const ny = Math.round(ay + (sim.seated ? 13 : 11) * sy);
              dc.fillStyle = isSelected
                ? "#F06E2B"
                : isAlert
                  ? "#FFC247"
                  : isLight
                    ? "rgba(24,32,44,0.94)"
                    : "rgba(11,11,16,0.94)";
              dc.fillRect(Math.round(ax - nw / 2), ny, nw, nh);
              dc.fillStyle = isSelected || isAlert ? "#121417" : "#FFFFFF";
              dc.fillText(meta.name, Math.round(ax - nw / 2) + padX, ny + nh / 2 + 0.5);
            }

            // Subtle floating pixel "zZ" drift above sleeping agents
            if (sim.state === "sleeping" && !sim.overrideBubble) {
              const drift = (tSec * 0.7 + meta.num) % 1;
              const alpha = drift < 0.2 ? drift / 0.2 : drift > 0.75 ? (1 - drift) / 0.25 : 1;
              dc.save();
              dc.globalAlpha = alpha * 0.72;
              dc.font = `700 ${Math.max(8, fontPx - 1)}px "Azeret Mono", Consolas, monospace`;
              dc.fillStyle = isLight ? "#4E6278" : "#74B8E8";
              dc.fillText("z", Math.round(ax + 8 + drift * 5), Math.round(ay - 18 * sy - drift * 12));
              dc.font = `700 ${fontPx + 1}px "Azeret Mono", Consolas, monospace`;
              dc.fillText("Z", Math.round(ax + 14 + drift * 7), Math.round(ay - 25 * sy - drift * 14));
              dc.restore();
            }

            // Quiet-by-default speech bubbles: ONLY for urgent [alert] gates OR live transient interactions
            const hasActiveTransient = Boolean(sim.overrideBubble && (!sim.bubbleUntil || tSec < sim.bubbleUntil));
            if (sim.overrideBubble && sim.bubbleUntil && tSec >= sim.bubbleUntil) {
              sim.overrideBubble = undefined;
              sim.bubbleUntil = undefined;
            }
            const bubbleText = hasActiveTransient ? sim.overrideBubble : isAlert ? meta.bubble : undefined;

            if (bubbleText) {
              const fadeAlpha =
                hasActiveTransient && sim.bubbleUntil && sim.bubbleUntil - tSec < 0.45
                  ? Math.max(0, (sim.bubbleUntil - tSec) / 0.45)
                  : 1;
              dc.save();
              dc.globalAlpha = fadeAlpha;
              dc.font = `600 ${fontPx}px "Azeret Mono", Consolas, monospace`;
              dc.textBaseline = "middle";
              const padB = fontPx <= 9 ? 5 : 7;
              const bw = Math.ceil(dc.measureText(bubbleText).width) + padB * 2;
              const bh = fontPx + 8;
              const bx = Math.round(Math.max(10, Math.min(rw - bw - 10, ax - bw / 2)));
              let by = Math.round(ay - 28 * sy - bh / 2);
              for (const q of placed) {
                if (bx < q.x + q.w + 4 && bx + bw + 4 > q.x && Math.abs(by - q.y) < bh + 3) {
                  by = q.y - bh - 4;
                }
              }
              placed.push({ x: bx, y: by, w: bw, h: bh });
              if (isLight) {
                dc.fillStyle = "rgba(18,22,32,0.12)";
                dc.fillRect(bx + 1, by + 2, bw, bh);
              }
              dc.fillStyle = p.bubbleBg;
              dc.fillRect(bx, by, bw, bh);
              dc.strokeStyle = isAlert ? (isLight ? "#B56A00" : "#FFC247") : p.bubbleOut;
              dc.lineWidth = 1.5;
              dc.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
              // Crisp downward speech pointer tail
              const tx = Math.max(bx + 8, Math.min(bx + bw - 8, ax));
              dc.fillStyle = p.bubbleBg;
              dc.beginPath();
              dc.moveTo(tx - 4, by + bh - 1);
              dc.lineTo(tx + 4, by + bh - 1);
              dc.lineTo(tx, by + bh + 4);
              dc.closePath();
              dc.fill();
              dc.strokeStyle = isAlert ? (isLight ? "#B56A00" : "#FFC247") : p.bubbleOut;
              dc.beginPath();
              dc.moveTo(tx - 4, by + bh);
              dc.lineTo(tx, by + bh + 4);
              dc.lineTo(tx + 4, by + bh);
              dc.stroke();

              dc.fillStyle = isAlert ? (isLight ? "#885800" : "#FFC247") : p.bubbleInk;
              dc.fillText(bubbleText, bx + padB, by + bh / 2 + 0.5);
              dc.restore();
            }
          });

          // Foreground FX strictly IN FRONT OF speech bubbles
          fx.particles = fx.particles.filter((pt) => {
            pt.life += dt;
            if (pt.life >= pt.maxLife) return false;
            pt.vy += 65 * dt;
            pt.x += pt.vx * dt;
            pt.y += pt.vy * dt;
            dc.fillStyle = pt.col;
            dc.fillRect(Math.round(toScreenX(pt.x)), Math.round(toScreenY(pt.y)), Math.max(3, Math.round(2 * sx)), Math.max(3, Math.round(2 * sy)));
            return true;
          });

          fx.badges = fx.badges.filter((tb) => {
            const u = (tSec - tb.start) / tb.dur;
            if (u >= 1) return false;
            const fade = u > 0.78 ? Math.max(0, 1 - (u - 0.78) / 0.22) : 1;
            const bx = Math.round(toScreenX(tb.x));
            const by = Math.round(toScreenY(tb.y - 36 - u * 12));
            dc.save();
            dc.globalAlpha = fade;
            dc.fillStyle = "#14111D";
            dc.fillRect(bx - 12, by - 12, 24, 24);
            if (tb.kind === "ok") {
              dc.fillStyle = "#127247"; dc.fillRect(bx - 11, by - 11, 22, 22);
              dc.strokeStyle = "#3DDC97"; dc.lineWidth = 2.5; dc.lineCap = "square";
              dc.beginPath(); dc.moveTo(bx - 5, by + 1); dc.lineTo(bx - 1, by + 5); dc.lineTo(bx + 6, by - 4); dc.stroke();
            } else if (tb.kind === "gear") {
              dc.fillStyle = "#18496B"; dc.fillRect(bx - 11, by - 11, 22, 22);
              dc.translate(bx, by); dc.rotate(tSec * 4.5);
              dc.strokeStyle = "#74B8E8"; dc.lineWidth = 2.2; dc.strokeRect(-4, -4, 8, 8);
              dc.beginPath(); dc.moveTo(0, -7); dc.lineTo(0, 7); dc.moveTo(-7, 0); dc.lineTo(7, 0); dc.stroke();
            } else {
              dc.fillStyle = "#C92438"; dc.fillRect(bx - 11, by - 11, 22, 22);
              dc.strokeStyle = "#FFFFFF"; dc.lineWidth = 2.5; dc.lineCap = "square";
              dc.beginPath(); dc.moveTo(bx - 5, by - 5); dc.lineTo(bx + 5, by + 5); dc.moveTo(bx + 5, by - 5); dc.lineTo(bx - 5, by + 5); dc.stroke();
            }
            dc.restore();
            return true;
          });

          // Floating micro-tickers (+42 -8, ok passed, [mcp], [swarm]) rising from desks
          fx.tickers = fx.tickers.filter((tk) => {
            const u = (tSec - tk.start) / tk.dur;
            if (u >= 1) return false;
            const fade = u > 0.7 ? Math.max(0, 1 - (u - 0.7) / 0.3) : 1;
            const tx = Math.round(toScreenX(tk.x));
            const ty = Math.round(toScreenY(tk.y - u * 22));
            dc.save();
            dc.globalAlpha = fade;
            dc.font = `700 ${Math.max(8, fontPx - 1)}px "Azeret Mono", Consolas, monospace`;
            dc.textAlign = "center";
            dc.textBaseline = "middle";
            const tw = Math.ceil(dc.measureText(tk.text).width) + 10;
            const th = Math.max(14, fontPx + 5);
            const bg =
              tk.tone === "ok"
                ? "#127247"
                : tk.tone === "warn"
                  ? "#A86300"
                  : tk.tone === "fail"
                    ? "#B91C32"
                    : tk.tone === "beacon"
                      ? "#C84D12"
                      : "#1F547A";
            dc.fillStyle = bg;
            dc.fillRect(Math.round(tx - tw / 2), Math.round(ty - th / 2), tw, th);
            dc.strokeStyle = "rgba(255,255,255,0.28)";
            dc.lineWidth = 1;
            dc.strokeRect(Math.round(tx - tw / 2) + 0.5, Math.round(ty - th / 2) + 0.5, tw - 1, th - 1);
            dc.fillStyle = "#FFFFFF";
            dc.fillText(tk.text, tx, ty + 0.5);
            dc.restore();
            return true;
          });
        }
      }
    };

    const clock = watchCanvas(canvas, step);
    repaint.current = clock.repaint;
    return clock.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- walkSyncedGroup reads only refs
  }, [worldId, isLight, selectedId]);

  const hitTestAgent = (vx: number, vy: number): FloorAgent | null => {
    let hit: FloorAgent | null = null;
    let best = 16;
    seatedAgents.forEach((a) => {
      const sim = simMapRef.current.get(a.id);
      if (!sim) return;
      const d = Math.hypot(vx - sim.x, vy - sim.y);
      if (d < best) {
        best = d;
        hit = a;
      }
    });
    return hit;
  };

  const clientToVirtual = (clientX: number, clientY: number, rect: DOMRect): { vx: number; vy: number } => {
    const cam = camRef.current;
    const viewW = VW / cam.zoom;
    const viewH = VH / cam.zoom;
    const viewX = Math.max(0, Math.min(VW - viewW, cam.cx - viewW / 2));
    const viewY = Math.max(0, Math.min(VH - viewH, cam.cy - viewH / 2));
    return {
      vx: viewX + ((clientX - rect.left) / rect.width) * viewW,
      vy: viewY + ((clientY - rect.top) / rect.height) * viewH
    };
  };

  const virtualToClient = (vx: number, vy: number, rect: DOMRect): { cx: number; cy: number } => {
    const cam = camRef.current;
    const viewW = VW / cam.zoom;
    const viewH = VH / cam.zoom;
    const viewX = Math.max(0, Math.min(VW - viewW, cam.cx - viewW / 2));
    const viewY = Math.max(0, Math.min(VH - viewH, cam.cy - viewH / 2));
    return {
      cx: ((vx - viewX) / viewW) * rect.width,
      cy: ((vy - viewY) / viewH) * rect.height
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const { vx, vy } = clientToVirtual(e.clientX, e.clientY, rect);
    const hit = hitTestAgent(vx, vy);
    const overElev = Boolean(!hit && suiteOptsRef.current && onSwitchToHq && isPointInElevator(vx, vy));
    hoveredElevatorRef.current = overElev;
    setHoveredElevator((prev) => (prev === overElev ? prev : overElev));
    hoveredIdRef.current = hit ? hit.id : null;
    setHoveredAgent(hit);
    if (hit && rect.height >= 280) {
      const sim = simMapRef.current.get(hit.id);
      if (sim) {
        const { cx: ax, cy: ay } = virtualToClient(sim.x, sim.y, rect);
        const cw = 260;
        const ch = 264;
        let left = ax + 34;
        if (left + cw > rect.width - 10) left = ax - cw - 34;
        left = Math.max(10, Math.min(rect.width - cw - 10, left));
        const top = Math.max(8, Math.min(rect.height - ch - 8, ay - ch * 0.45));
        setCardPos({ left: Math.round(left), top: Math.round(top) });
      }
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const pt = clientToVirtual(e.clientX, e.clientY, rect);
    const vx = Math.round(pt.vx);
    const vy = Math.round(pt.vy);

    // Direct coordinate hit-test (works on touch/mobile AND moving agents!)
    const hit = hitTestAgent(vx, vy);
    if (!hit && suiteOptsRef.current && onSwitchToHq && isPointInElevator(vx, vy)) {
      playStudioTone(soundOn, "click");
      setActiveGatePopover(null);
      onSwitchToHq();
      onToast("[hq] rode elevator back to Project floors");
      return;
    }
    if (hit) {
      playStudioTone(soundOn, "click");
      const gate = pendingGates.find((g) => g.agentId === hit.id && g.status === "pending");
      if (hit.id === selectedId && !gate) {
        onSelectAgent(null);
        setActiveGatePopover(null);
        return;
      }
      onSelectAgent(hit.id);
      if (gate) {
        const sim = simMapRef.current.get(hit.id);
        const { cx: gx, cy: gy } = virtualToClient(sim?.x ?? vx, sim?.y ?? vy, rect);
        const pw = Math.min(312, rect.width - 16);
        const ph = 186;
        const left = Math.round(Math.max(8, Math.min(rect.width - pw - 8, gx - pw / 2)));
        const top = Math.round(Math.max(8, Math.min(rect.height - ph - 8, gy - ph - 20)));
        setActiveGatePopover({ gate, left, top });
      } else {
        setActiveGatePopover(null);
      }
    } else {
      if (selectedId !== null) onSelectAgent(null);
      setActiveGatePopover(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === "Escape") {
      if (selectedId !== null || activeGatePopover) {
        e.preventDefault();
        onSelectAgent(null);
        setActiveGatePopover(null);
      }
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      if (!seatedAgents.length) return;
      const idx = seatedAgents.findIndex((a) => a.id === selectedId);
      const baseIdx = idx >= 0 ? idx : (e.key === "ArrowRight" ? -1 : 0);
      const nextIdx = (baseIdx + (e.key === "ArrowRight" ? 1 : -1) + seatedAgents.length) % seatedAgents.length;
      if (seatedAgents[nextIdx]) {
        onSelectAgent(seatedAgents[nextIdx].id);
        playStudioTone(soundOn, "click");
      }
    } else if (e.key === "Enter" || e.key === " ") {
      const gate = pendingGates.find((g) => g.agentId === selectedId && g.status === "pending");
      if (gate) {
        e.preventDefault();
        setActiveGatePopover({ gate, left: 24, top: 24 });
      }
    }
  };

  const showSuiteBar =
    activeRepo !== "all" ||
    wingLayout.totalWings > 1 ||
    wingLayout.warRoomCount > 0 ||
    wingLayout.totalSettledCount > 0;

  return (
    <div className="floor-bezel">
      {showSuiteBar && (
        <div className="suite-bar">
          <div className="row" style={{ gap: 7, flexWrap: "wrap" }}>
            {activeRepo !== "all" && (
              <span
                className="rfs-badge"
                style={{
                  borderColor: suiteTheme?.inkVar ?? "var(--rfs-beacon)",
                  color: isLight ? "var(--rfs-text)" : (suiteTheme?.inkVar ?? "var(--rfs-beacon-ink)"),
                  background: isLight ? "var(--rfs-surface)" : "rgba(255,255,255,0.03)"
                }}
              >
                <span className="k" style={{ color: suiteTheme?.inkVar ?? "var(--rfs-beacon)" }}>
                  [{suiteTheme?.floorLabel ?? "suite"}]
                </span>{" "}
                {suiteDisplayName ?? activeRepo}
              </span>
            )}
            {suiteBranch && (
              <span className="mono mute" style={{ fontSize: 11 }}>
                {suiteBranch}
              </span>
            )}
            <span className="mono mute" style={{ fontSize: 11 }}>
              {wingLayout.totalWings > 1 || wingLayout.hiddenSettledCount > 0 ? `${seatedAgents.length}/${agents.length}` : agents.length} bay{agents.length === 1 ? "" : "s"}
              {typeof suiteOpenTasks === "number" ? ` · ${suiteOpenTasks} open task${suiteOpenTasks === 1 ? "" : "s"}` : ""}
            </span>
            {wingLayout.warRoomCount > 0 && (
              <span className="rfs-badge b-steel" style={{ fontSize: 11, padding: "0 5px" }} title="Conference War-Room overflow laptop seats active (slots 7-12)">
                <span className="k">[war-room]</span> +{wingLayout.warRoomCount}
              </span>
            )}
            {wingLayout.totalWings > 1 && (
              <div className="rfs-seg" role="group" aria-label="Floor wings">
                {wingLayout.wings.map((w) => (
                  <button
                    key={w.index}
                    type="button"
                    className="rfs-seg-btn"
                    style={{ padding: "2px 7px", fontSize: 11 }}
                    aria-pressed={wingLayout.activeWing === w.index}
                    onClick={() => setActiveWing(w.index)}
                  >
                    {w.label} ({w.count})
                    {w.gatedCount > 0 ? ` [!${w.gatedCount}]` : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {wingLayout.totalSettledCount > 0 && (
              <button
                type="button"
                className={`rfs-btn ${hideSettled ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                aria-pressed={hideSettled}
                style={{ padding: "2px 7px", fontSize: 11 }}
                title="Hide sleeping/settled threads from the 2D floor (still accessible in the sidebar)"
                onClick={() => setHideSettled((h) => !h)}
              >
                <ActionLabel labels={[`Hide settled (${wingLayout.totalSettledCount})`, `Show settled (+${wingLayout.totalSettledCount})`]} current={hideSettled} />
              </button>
            )}
            {otherRepoGateCount > 0 && (
              <button
                type="button"
                className="rfs-btn"
                style={{ padding: "2px 7px", fontSize: 11, borderColor: "var(--rfs-warn)", color: "var(--rfs-warn)" }}
                onClick={onOpenInbox}
              >
                [!] {otherRepoGateCount} gate{otherRepoGateCount > 1 ? "s" : ""} on other floors
              </button>
            )}
            <button
              type="button"
              className={`rfs-btn ${focusCam ? "rfs-btn-primary" : "rfs-btn-outline"}`}
              aria-pressed={focusCam}
              style={{ padding: "2px 7px", fontSize: 11 }}
              title="Follow the selected agent"
              onClick={() => setFocusCam((f) => !f)}
            >
              <ActionLabel labels={["Follow", "Stop following"]} current={focusCam} />
            </button>
            {onOpenDesigner && (
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                style={{ padding: "2px 7px", fontSize: 11 }}
                title="Customize crew wardrobe, desk layout, and sky clock"
                onClick={onOpenDesigner}
              >
                Designer
              </button>
            )}
            {onToggleDvr && (
              <button
                type="button"
                className={`rfs-btn ${dvrOpen || dvrReplayMode ? "rfs-btn-primary" : "rfs-btn-outline"}`}
                aria-pressed={dvrOpen}
                style={{ padding: "2px 7px", fontSize: 11 }}
                title="Show or hide session replay"
                onClick={onToggleDvr}
              >
                Replay
              </button>
            )}
            <button
              type="button"
              className="rfs-btn rfs-btn-outline mob-only"
              aria-pressed={mobileZoomed}
              style={{ padding: "2px 7px", fontSize: 11 }}
              onClick={() => setMobileZoomed((z) => !z)}
            >
              <ActionLabel labels={["1.6x Zoom", "1x Fit"]} current={mobileZoomed} />
            </button>
            {onTogglePinSuite && (
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                aria-pressed={suitePinned}
                style={{
                  padding: "2px 7px",
                  fontSize: 11,
                  borderColor: suitePinned ? "var(--rfs-beacon)" : undefined,
                  color: suitePinned ? "var(--rfs-beacon-ink)" : undefined
                }}
                title={suitePinned ? "Unpin this floor" : "Pin this floor to top"}
                onClick={onTogglePinSuite}
              >
                <ActionLabel labels={["Pin", "Pinned"]} current={Boolean(suitePinned)} />
              </button>
            )}
            {onArchiveSuite && (
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                style={{ padding: "2px 7px", fontSize: 11 }}
                title="Archive / settle this floor (keeps threads & files)"
                onClick={onArchiveSuite}
              >
                Archive
              </button>
            )}
            {onDeleteSuite && (
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                style={{ padding: "2px 7px", fontSize: 11, color: "var(--rfs-fail)" }}
                title="Delete this floor..."
                onClick={onDeleteSuite}
              >
                Delete
              </button>
            )}
            {onSwitchToHq && (
              <button type="button" className="rfs-btn rfs-btn-outline" style={{ padding: "2px 8px", fontSize: 11 }} onClick={onSwitchToHq}>
                <UiIcon name="arrow-left" size={12} />
                <span>{hqDisplayName}</span>
              </button>
            )}
          </div>
        </div>
      )}
      <div className={`canvas-box ${mobileZoomed ? "is-mobile-zoomed" : ""}`}>
        <canvas
          ref={canvasRef}
          className="studio-canvas"
          tabIndex={0}
          style={{ cursor: hoveredAgent || hoveredElevator ? "pointer" : "default" }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            hoveredIdRef.current = null;
            hoveredElevatorRef.current = false;
            setHoveredAgent(null);
            setHoveredElevator(false);
          }}
          onClick={handleClick}
          onContextMenu={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return;
            const pt = clientToVirtual(e.clientX, e.clientY, rect);
            const hit = hitTestAgent(Math.round(pt.vx), Math.round(pt.vy));
            e.preventDefault();
            e.stopPropagation();
            if (hit && onContextAgent) onContextAgent(e, hit);
            else if (onContextFloor) onContextFloor(e);
          }}
          onKeyDown={handleKeyDown}
          aria-label="stage-floor interactive studio floor — use Left/Right arrows to focus crew members, Enter to inspect pending approval gate"
        />

        {hoveredAgent && !activeGatePopover && canvasSizeRef.current.height >= 280 && (
          <aside
            className="bball-card"
            style={{ left: cardPos.left, top: cardPos.top }}
            aria-hidden="true"
          >
            <div className="bball-top-rule" />
            <div className="bball-hdr">
              <strong style={{ color: "var(--rfs-beacon-ink)" }}>
                BAY #{String(hoveredAgent.num).padStart(2, "0")} · EXT {hoveredAgent.ext}
              </strong>
              <span className="rfs-badge b-steel" style={{ padding: "0 5px", fontSize: 11 }}>
                <span className="k">
                  {hoveredAgent.relationshipToParent === "subagent"
                    ? "[subagent]"
                    : hoveredAgent.relationshipToParent === "fork"
                      ? "[fork]"
                      : hoveredAgent.tier}
                </span>
              </span>
            </div>
            <div className="bball-hero">
              <AgentPortrait appearance={hoveredAgent.appearance} size={56} isLight={isLight} />
              <div style={{ minWidth: 0, display: "grid", gap: 3 }}>
                <div className="bball-name">{hoveredAgent.name}</div>
                <div className="bball-sub mono mute">
                  {formatShortAgentId(hoveredAgent.id)} · {hoveredAgent.title}
                </div>
                <span
                  className={`rfs-badge bball-status ${hoveredAgent.state === "alert" ? "b-warn" : hoveredAgent.state === "typing" ? "b-beacon" : "b-steel"}`}
                >
                  <span className="k">[{hoveredAgent.state}]</span> {hoveredAgent.bubble}
                </span>
              </div>
            </div>
            <div className="bball-stats">
              <div className="bball-stat">
                <div className="bball-stat-k">Engine</div>
                <div className="bball-stat-v">{hoveredAgent.model}</div>
              </div>
              <div className="bball-stat">
                <div className="bball-stat-k">Worktree</div>
                <div className="bball-stat-v t-steel">{hoveredAgent.worktree}</div>
              </div>
              <div className="bball-stat">
                <div className="bball-stat-k">Session</div>
                <div className="bball-stat-v">
                  {hoveredAgent.uptime} · {hoveredAgent.ctxPct}%
                </div>
              </div>
              <div className="bball-stat">
                <div className="bball-stat-k">Shipped</div>
                <div className="bball-stat-v t-ok">{hoveredAgent.shipped}</div>
              </div>
            </div>
            <div className="bball-bio">{hoveredAgent.bio}</div>
            <div className="bball-foot">
              <span>{hoveredAgent.perk}</span>
              <span>Key [{hoveredAgent.num}]</span>
            </div>
          </aside>
        )}
      </div>

      {/* Rendered outside overflow:hidden .canvas-box so multi-line commands & Approve/Deny never clip on 390px mobile */}
      {activeGatePopover && (
        <div
          ref={gatePopRef}
          className="gate-pop"
          role="dialog"
          aria-modal="false"
          aria-label={`Approval gate for ${activeGatePopover.gate.agentName}`}
          tabIndex={-1}
          style={
            compactCanvas
              ? { left: "50%", top: 8, transform: "translateX(-50%)" }
              : { left: activeGatePopover.left + 6, top: activeGatePopover.top + 6 }
          }
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ height: 3, background: "var(--rfs-warn)" }} />
          <div style={{ padding: "10px 11px", display: "grid", gap: 7 }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="rfs-badge b-warn"><span className="k">[gate]</span> {activeGatePopover.gate.agentName}</span>
              <button
                className="rfs-btn"
                type="button"
                style={{ padding: "2px 5px" }}
                aria-label="Close approval popover"
                onClick={() => {
                  setActiveGatePopover(null);
                  canvasRef.current?.focus();
                }}
              >
                <UiIcon name="close" size={12} />
              </button>
            </div>
            <div style={{ fontSize: 12, fontWeight: 600 }}>{activeGatePopover.gate.title}</div>
            <div className="mono mute" style={{ fontSize: 11 }}>Scope: {activeGatePopover.gate.scope}</div>
            <RfsCodeBlock
              code={`$ ${activeGatePopover.gate.command}`}
              lang="shell"
              inline
              style={{
                fontSize: 11,
                padding: "6px 7px",
                maxHeight: 84,
                overflowY: "auto"
              }}
            />
            <div className="row" style={{ gap: 5 }}>
              <button
                className="rfs-btn rfs-btn-steel"
                type="button"
                style={{ padding: "4px 8px", fontSize: 11 }}
                onClick={async () => {
                  const ok = await onResolveGate?.(activeGatePopover.gate.id, "approved", false);
                  if (ok === false) return;
                  setActiveGatePopover(null);
                  canvasRef.current?.focus();
                }}
              >
                Approve
              </button>
              <button
                className="rfs-btn"
                type="button"
                style={{ padding: "4px 7px", fontSize: 11 }}
                onClick={async () => {
                  const ok = await onResolveGate?.(activeGatePopover.gate.id, "approved", true);
                  if (ok === false) return;
                  setActiveGatePopover(null);
                  canvasRef.current?.focus();
                }}
              >
                Always (Thread)
              </button>
              <button
                className="rfs-btn rfs-btn-fault"
                type="button"
                style={{ padding: "4px 8px", fontSize: 11 }}
                onClick={async () => {
                  const ok = await onResolveGate?.(activeGatePopover.gate.id, "denied", false);
                  if (ok === false) return;
                  setActiveGatePopover(null);
                  canvasRef.current?.focus();
                }}
              >
                Deny
              </button>
              {onOpenInbox && (
                <button
                  className="rfs-btn rfs-btn-outline"
                  type="button"
                  style={{ marginLeft: "auto", padding: "4px 6px", fontSize: 11 }}
                  onClick={() => {
                    setActiveGatePopover(null);
                    onOpenInbox();
                  }}
                >
                  Inbox
                  <UiIcon name="arrow-right" size={11} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
