import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import type { AgentState, ApprovalGate, FacingDir, FloorAgent, WorldId } from "../transport/types";
import {
  buildCollisionGrid,
  CELL,
  COLS,
  DESKS,
  findAStar,
  ROWS,
  VH,
  VW,
  type PlacedProp,
  type Point2D
} from "../engine/collision";
import { drawBullpenDeskHands, drawTallCrewSprite } from "../engine/sprites-tall";
import {
  drawBullpenDesk,
  drawChairBackrestInFront,
  drawChairSeat,
  drawDirectorExecutiveDesk,
  drawExecChairBehind,
  drawReceptionDesk,
  drawStaticRoomBase,
  getWorldPalette
} from "../engine/worlds";
import { playStudioTone } from "../engine/audio";
import { AgentPortrait } from "./AgentPortrait";

interface AgentSim {
  id: string;
  x: number;
  y: number;
  dir: FacingDir;
  seated: boolean;
  state: AgentState;
  holdingCoffee: boolean;
  jobs: Array<
    | { type: "unseat"; tx: number; ty: number }
    | { type: "astar"; gx: number; gy: number; endFace?: FacingDir; endBubble?: string; pts?: Point2D[]; idx?: number }
    | { type: "wait"; left: number; state?: AgentState; face?: FacingDir }
    | { type: "go-home"; pts?: Point2D[]; idx?: number }
  >;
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

export interface StudioFloorHandle {
  triggerBrief: () => void;
  triggerHuddle: () => void;
  triggerWhiteboard: () => void;
  triggerCoffee: () => void;
  triggerIntercomCall: () => void;
  returnAllHome: () => void;
  sayTransient: (agentId: string, text: string, durSec?: number) => void;
  spawnFx: (agentId: string, kind: "ok" | "gear" | "fail" | "confetti") => void;
  exportWorldJson: () => string;
}

interface Props {
  agents: FloorAgent[];
  pendingGates?: ApprovalGate[];
  selectedId: string;
  worldId: WorldId;
  isLight: boolean;
  soundOn: boolean;
  showDebug: boolean;
  editMode: boolean;
  editorBrush: "desk" | "plant" | "rack" | "erase";
  extraProps: PlacedProp[];
  onChangeProps: (next: PlacedProp[]) => void;
  onSelectAgent: (id: string) => void;
  onResolveGate?: (gateId: string, decision: "approved" | "denied", always?: boolean) => void;
  onOpenInbox?: () => void;
  onFloorEvent?: (text: string) => void;
  onToast: (msg: string) => void;
}

export const StudioFloorCanvas = forwardRef<StudioFloorHandle, Props>(function StudioFloorCanvas(
  {
    agents,
    pendingGates = [],
    selectedId,
    worldId,
    isLight,
    soundOn,
    showDebug,
    editMode,
    editorBrush,
    extraProps,
    onChangeProps,
    onSelectAgent,
    onResolveGate,
    onOpenInbox,
    onFloorEvent,
    onToast
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const agentsRef = useRef<FloorAgent[]>(agents);
  agentsRef.current = agents;

  const simMapRef = useRef<Map<string, AgentSim>>(new Map());
  const gridRef = useRef<Uint8Array[]>(buildCollisionGrid(extraProps));
  const fxRef = useRef<{
    ringing: Record<string, number>;
    callArc: { x0: number; y0: number; x1: number; y1: number; until: number } | null;
    espressoSteamUntil: number;
    whiteboardNotes: number;
    clickMarker: { x: number; y: number; until: number } | null;
    particles: Particle[];
    badges: ToolBadge[];
  }>({
    ringing: {},
    callArc: null,
    espressoSteamUntil: 0,
    whiteboardNotes: 4,
    clickMarker: null,
    particles: [],
    badges: []
  });

  const timeRef = useRef(0);
  const autoLifeRef = useRef<{ nextAt: number; cursor: number }>({ nextAt: 4.0, cursor: 0 });
  const floorEventRef = useRef(onFloorEvent);
  floorEventRef.current = onFloorEvent;
  const [hoveredAgent, setHoveredAgent] = useState<FloorAgent | null>(null);
  const [cardPos, setCardPos] = useState<{ left: number; top: number }>({ left: 16, top: 16 });
  const [activeGatePopover, setActiveGatePopover] = useState<{ gate: ApprovalGate; left: number; top: number } | null>(null);
  const hoveredIdRef = useRef<string | null>(null);

  // Close inline gate popover if the gate was resolved
  useEffect(() => {
    if (!activeGatePopover) return;
    const stillPending = pendingGates.some((g) => g.id === activeGatePopover.gate.id && g.status === "pending");
    if (!stillPending) setActiveGatePopover(null);
  }, [pendingGates, activeGatePopover]);

  // Sync collision grid whenever World Editor props change
  useEffect(() => {
    gridRef.current = buildCollisionGrid(extraProps);
  }, [extraProps]);

  // Sync agent list into sim states without losing active walking positions
  useEffect(() => {
    const map = simMapRef.current;
    agents.forEach((a) => {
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
      }
    });
  }, [agents]);

  const walkAgentTo = (
    agentId: string,
    gx: number,
    gy: number,
    endFace: FacingDir,
    endBubble?: string,
    returnAfterSec = 0
  ) => {
    const meta = agentsRef.current.find((x) => x.id === agentId);
    const sim = simMapRef.current.get(agentId);
    if (!meta || !sim) return;
    sim.jobs = [];
    if (sim.seated) {
      sim.jobs.push({ type: "unseat", tx: meta.exitX, ty: meta.exitY });
    }
    sim.jobs.push({ type: "astar", gx, gy, endFace, endBubble });
    if (returnAfterSec > 0) {
      sim.jobs.push({ type: "wait", left: returnAfterSec, state: "idle", face: endFace });
      sim.jobs.push({ type: "go-home" });
    }
  };

  useImperativeHandle(ref, () => ({
    triggerBrief: () => {
      playStudioTone(soundOn, "click");
      walkAgentTo("ORCH-01", 96, 188, "left", "Briefing Architect", 2.6);
      onToast("[orch] Director walking through doorway to brief Architect");
    },
    triggerHuddle: () => {
      playStudioTone(soundOn, "click");
      walkAgentTo("ORCH-01", 204, 102, "up", "Sprint huddle", 3.4);
      walkAgentTo("CLAUDE-A", 236, 102, "up", "PKCE ready", 3.4);
      walkAgentTo("GEMINI-C", 268, 102, "up", "LX 512 clean", 3.4);
      onToast("[orch] 3 agents walking via A* to Conference Room");
    },
    triggerWhiteboard: () => {
      playStudioTone(soundOn, "click");
      walkAgentTo("CLAUDE-A", 132, 134, "up", "Pinning fact #15", 2.8);
      walkAgentTo("GEMINI-C", 156, 134, "up", "Syncing tokens", 2.8);
      fxRef.current.whiteboardNotes = Math.min(5, fxRef.current.whiteboardNotes + 1);
      onToast("[board] Architect & Designer syncing at whiteboard");
    },
    triggerCoffee: () => {
      playStudioTone(soundOn, "click");
      walkAgentTo("WRITER-E", 404, 134, "right", "brewing espresso", 2.8);
      fxRef.current.espressoSteamUntil = timeRef.current + 6.5;
      const sim = simMapRef.current.get("WRITER-E");
      if (sim) sim.holdingCoffee = true;
      onToast("[coffee] Scribe heading to Espresso Nook");
    },
    triggerIntercomCall: () => {
      const t = timeRef.current;
      fxRef.current.ringing["FRONT-01"] = t + 2.4;
      fxRef.current.ringing["ORCH-01"] = t + 2.8;
      fxRef.current.callArc = { x0: 368, y0: 210, x1: 45, y1: 68, until: t + 3.0 };
      const r = simMapRef.current.get("FRONT-01");
      const d = simMapRef.current.get("ORCH-01");
      if (r) r.overrideBubble = "[ext] Patching Ext 100";
      if (d) d.overrideBubble = "[ring] Director on line";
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
    exportWorldJson: () => JSON.stringify({ worldId, grid: "60x34", customProps: extraProps }, null, 2)
  }));

  // Main animation loop (wall-clock delta-time synced for 60Hz–240Hz)
  useEffect(() => {
    if (!offRef.current) {
      const c = document.createElement("canvas");
      c.width = VW;
      c.height = VH;
      offRef.current = c;
    }
    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      timeRef.current += dt;
      const tSec = timeRef.current;

      const off = offRef.current!;
      const ctx = off.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      const p = getWorldPalette(worldId, isLight);
      const grid = gridRef.current;
      const fx = fxRef.current;

      // 0. Autonomous Studio Life Scheduler (calm, organic office movement & interactions — zero arcade buttons)
      if (!editMode && tSec >= autoLifeRef.current.nextAt) {
        const stepIdx = autoLifeRef.current.cursor % 6;
        autoLifeRef.current.cursor += 1;
        autoLifeRef.current.nextAt = tSec + 9.5 + (stepIdx % 3) * 2.2;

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
          // Reception patches an incoming webhook/call to Director over intercom
          fx.ringing["FRONT-01"] = tSec + 2.2;
          fx.ringing["ORCH-01"] = tSec + 2.6;
          fx.callArc = { x0: 368, y0: 210, x1: 45, y1: 68, until: tSec + 2.8 };
          speak("FRONT-01", "[ext] patching Ext 100", 3.4);
          speak("ORCH-01", "[ring] copy, routing", 3.6);
          floorEventRef.current?.("Reception patched incoming call Ext 000 -> Director");
        } else if (stepIdx === 1 && isFree("WRITER-E")) {
          // Idle Scribe strolls over to the Espresso Nook for a fresh cup
          walkAgentTo("WRITER-E", 404, 134, "right", "brewing espresso", 2.8);
          fx.espressoSteamUntil = tSec + 6.5;
          const s = simMapRef.current.get("WRITER-E");
          if (s) s.holdingCoffee = true;
          floorEventRef.current?.("Scribe stepped over to the Espresso Nook");
        } else if (stepIdx === 2 && isFree("ORCH-01")) {
          // Director steps out through his doorway to check in with Architect; Architect turns briefly to talk
          walkAgentTo("ORCH-01", 96, 188, "left", "checking pkce.rs", 2.8);
          const arch = simMapRef.current.get("CLAUDE-A");
          if (arch && arch.jobs.length === 0) {
            arch.faceOverride = "right";
            arch.faceOverrideUntil = tSec + 6.0;
          }
          floorEventRef.current?.("Director checking in with Architect on wt/auth-pkce");
        } else if (stepIdx === 3 && isFree("LOCAL-D")) {
          // Archivist walks over to the water cooler for a quick break
          walkAgentTo("LOCAL-D", 434, 82, "up", "refilling cup", 2.4);
          floorEventRef.current?.("Archivist paused by the water cooler");
        } else if (stepIdx === 4 && isFree("CLAUDE-A") && isFree("GEMINI-C")) {
          // Architect & Designer sync briefly at the whiteboard
          walkAgentTo("CLAUDE-A", 132, 134, "up", "syncing tokens", 3.0);
          walkAgentTo("GEMINI-C", 156, 134, "up", "updating LX 512", 3.0);
          fx.whiteboardNotes = Math.min(5, fx.whiteboardNotes + 1);
          floorEventRef.current?.("Architect & Designer synced at the studio whiteboard");
        } else if (stepIdx === 5 && isFree("ORCH-01") && isFree("GEMINI-C")) {
          // Quick standup check-in in the Conference Room
          walkAgentTo("ORCH-01", 204, 102, "up", "quick standup", 3.2);
          walkAgentTo("GEMINI-C", 244, 102, "up", "UI audit ready", 3.2);
          floorEventRef.current?.("Director & Designer held a quick Conference Room standup");
        }
      }

      // 1. Step A* paths and stand/sit transitions
      const speed = 48;
      agentsRef.current.forEach((meta) => {
        const sim = simMapRef.current.get(meta.id);
        if (!sim || !sim.jobs.length) return;
        const job = sim.jobs[0];
        if (job.type === "unseat") {
          sim.seated = false;
          sim.state = "walking";
          const dx = job.tx - sim.x;
          const dy = job.ty - sim.y;
          const d = Math.hypot(dx, dy);
          sim.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
          if (d <= speed * dt + 0.8) {
            sim.x = job.tx;
            sim.y = job.ty;
            sim.jobs.shift();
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
          if (!job.pts.length || (job.idx ?? 0) >= job.pts.length) {
            sim.dir = job.endFace ?? "down";
            if (job.endBubble) {
              sim.overrideBubble = job.endBubble;
              sim.bubbleUntil = tSec + 3.4;
            }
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
          sim.state = job.state ?? "idle";
          if (job.face) sim.dir = job.face;
          job.left -= dt;
          if (job.left <= 0) sim.jobs.shift();
        } else if (job.type === "go-home") {
          if (!job.pts) {
            job.pts = findAStar(grid, sim.x, sim.y, meta.exitX, meta.exitY);
            job.idx = 0;
            sim.lastPath = job.pts;
          }
          if ((job.idx ?? 0) < job.pts.length) {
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
          } else {
            const dx = meta.seatX - sim.x;
            const dy = meta.seatY - sim.y;
            const d = Math.hypot(dx, dy);
            if (d <= speed * dt + 0.8) {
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
              sim.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
              sim.x += (dx / d) * speed * dt;
              sim.y += (dy / d) * speed * dt;
            }
          }
        }
      });

      // 2. Render static 16x16 world + decor
      drawStaticRoomBase(ctx, p, tSec, fx.whiteboardNotes, tSec < fx.espressoSteamUntil, extraProps);

      // 3. Director Executive Suite (Executive chair behind -> Director -> Executive desk in front!)
      drawExecChairBehind(ctx, 68, 62, p);
      const dirMeta = agentsRef.current.find((a) => a.id === "ORCH-01");
      const dirSim = simMapRef.current.get("ORCH-01");
      if (dirMeta && dirSim && dirSim.seated) {
        drawTallCrewSprite(ctx, {
          x: dirSim.x,
          y: dirSim.y,
          dir: dirSim.dir,
          state: dirSim.state,
          seated: true,
          seed: 0.3,
          appearance: dirMeta.appearance,
          tSec
        });
      }
      drawDirectorExecutiveDesk(
        ctx,
        dirSim?.seated ? dirSim.state : "idle",
        Boolean(dirSim?.seated),
        dirMeta?.appearance,
        tSec < (fx.ringing["ORCH-01"] ?? 0),
        p,
        tSec
      );

      // 4. Y-sorted render queue (Bullpen desks + Front Reception desk + chairs + seated/walking agents)
      const renderables: Array<{ y: number; draw: () => void }> = [];

      // Front Reception Suite (Swivel chair behind -> Receptionist -> Reception counter in front!)
      const recMeta = agentsRef.current.find((a) => a.id === "FRONT-01");
      const recSim = simMapRef.current.get("FRONT-01");
      renderables.push({
        y: 214,
        draw: () => {
          drawExecChairBehind(ctx, 398, 202, p);
          if (recMeta && recSim && recSim.seated) {
            drawTallCrewSprite(ctx, {
              x: recSim.x,
              y: recSim.y,
              dir: recSim.dir,
              state: recSim.state,
              seated: true,
              seed: 7.2,
              appearance: recMeta.appearance,
              tSec
            });
          }
          drawReceptionDesk(
            ctx,
            recSim?.seated ? recSim.state : "idle",
            Boolean(recSim?.seated),
            recMeta?.appearance,
            tSec < (fx.ringing["FRONT-01"] ?? 0),
            p,
            tSec
          );
        }
      });

      DESKS.forEach((d) => {
        const occ = d.agentId ? agentsRef.current.find((a) => a.id === d.agentId) : undefined;
        const sim = d.agentId ? simMapRef.current.get(d.agentId) : undefined;
        const seatedHere = Boolean(occ && sim && sim.seated);
        renderables.push({
          y: d.y,
          draw: () => {
            drawBullpenDesk(
              ctx,
              d,
              occ,
              seatedHere,
              Boolean(d.agentId && tSec < (fx.ringing[d.agentId] ?? 0)),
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

      // Intercom call arc + click pulse
      if (fx.callArc && tSec < fx.callArc.until) {
        ctx.save();
        ctx.strokeStyle = "#74B8E8";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.lineDashOffset = -tSec * 18;
        ctx.beginPath();
        ctx.moveTo(fx.callArc.x0, fx.callArc.y0);
        ctx.quadraticCurveTo(
          (fx.callArc.x0 + fx.callArc.x1) / 2,
          Math.min(fx.callArc.y0, fx.callArc.y1) - 22,
          fx.callArc.x1,
          fx.callArc.y1
        );
        ctx.stroke();
        ctx.restore();
      }
      if (fx.clickMarker && tSec < fx.clickMarker.until) {
        ctx.strokeStyle = "#F06E2B";
        ctx.lineWidth = 1;
        ctx.strokeRect(fx.clickMarker.x - 4, fx.clickMarker.y - 4, 8, 8);
      }

      // Collision debug overlay or World Editor grid
      if (showDebug || editMode) {
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            if (grid[r][c] === 1) {
              ctx.fillStyle = "rgba(255,92,108,0.22)";
              ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
            } else {
              ctx.strokeStyle = editMode ? "rgba(240,110,43,0.22)" : "rgba(116,184,232,0.14)";
              ctx.strokeRect(c * CELL, r * CELL, CELL, CELL);
            }
          }
        }
        simMapRef.current.forEach((sim) => {
          if (sim.lastPath.length > 1) {
            ctx.strokeStyle = "#3DDC97";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(sim.lastPath[0].x, sim.lastPath[0].y);
            sim.lastPath.slice(1).forEach((pt) => ctx.lineTo(pt.x, pt.y));
            ctx.stroke();
          }
        });
      }

      // Selection/hover brackets
      agentsRef.current.forEach((meta) => {
        const sim = simMapRef.current.get(meta.id);
        if (!sim) return;
        if (meta.id === selectedId || meta.id === hoveredIdRef.current) {
          ctx.strokeStyle = meta.id === selectedId ? "#F06E2B" : "#74B8E8";
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(sim.x - 13), Math.round(sim.y - 14), 26, 26);
        }
      });

      ctx.strokeStyle = p.frameOut;
      ctx.lineWidth = 2;
      ctx.strokeRect(10, 8, VW - 20, VH - 18);

      // 5. Blit crisp nearest-neighbor pixel buffer + Native HiDPI Foreground Text & FX!
      const dst = canvasRef.current;
      if (dst) {
        const rect = dst.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const pw = Math.round(rect.width * dpr);
          const ph = Math.round(rect.height * dpr);
          if (dst.width !== pw || dst.height !== ph) {
            dst.width = pw;
            dst.height = ph;
          }
          const dc = dst.getContext("2d")!;
          dc.setTransform(1, 0, 0, 1, 0, 0);
          dc.imageSmoothingEnabled = false;
          dc.drawImage(off, 0, 0, pw, ph);

          dc.setTransform(dpr, 0, 0, dpr, 0, 0);
          const sx = rect.width / VW;
          const sy = rect.height / VH;
          const placed: Array<{ x: number; y: number; w: number; h: number }> = [];

          agentsRef.current.forEach((meta) => {
            const sim = simMapRef.current.get(meta.id);
            if (!sim) return;
            const ax = Math.round(sim.x * sx);
            const ay = Math.round(sim.y * sy);
            const isSelected = meta.id === selectedId;
            const isHovered = meta.id === hoveredIdRef.current;
            const isAlert = sim.state === "alert";

            // Quiet-by-default nameplates: crisp on selected/hovered/alert only — zero visual clutter over idle crew
            if (isSelected || isHovered || isAlert) {
              dc.font = '700 11px "Azeret Mono", Consolas, monospace';
              dc.textBaseline = "middle";
              const nw = Math.ceil(dc.measureText(meta.name).width) + 10;
              const nh = 16;
              const ny = Math.round(ay + (sim.seated ? 13 : 11) * sy);
              dc.fillStyle = isSelected
                ? (isLight ? "#D85A1B" : "#F06E2B")
                : isAlert
                  ? (isLight ? "#885800" : "#B56A00")
                  : (isLight ? "rgba(24,32,44,0.92)" : "rgba(11,11,16,0.92)");
              dc.fillRect(Math.round(ax - nw / 2), ny, nw, nh);
              dc.fillStyle = "#FFFFFF";
              dc.fillText(meta.name, Math.round(ax - nw / 2) + 5, ny + nh / 2 + 0.5);
            }

            // Gentle floating pixel "zZ" drift above sleeping agents (replaces noisy static text box)
            if (sim.state === "sleeping" && !sim.overrideBubble) {
              const drift = (tSec * 0.7 + meta.num) % 1;
              const alpha = drift < 0.2 ? drift / 0.2 : drift > 0.75 ? (1 - drift) / 0.25 : 1;
              dc.save();
              dc.globalAlpha = alpha * 0.72;
              dc.font = '700 10px "Azeret Mono", Consolas, monospace';
              dc.fillStyle = isLight ? "#4E6278" : "#74B8E8";
              dc.fillText("z", Math.round(ax + 8 + drift * 5), Math.round(ay - 18 * sy - drift * 12));
              dc.font = '700 12px "Azeret Mono", Consolas, monospace';
              dc.fillText("Z", Math.round(ax + 14 + drift * 7), Math.round(ay - 25 * sy - drift * 14));
              dc.restore();
            }

            // Quiet-by-default speech bubbles: ONLY for urgent [alert] gates OR live transient interactions!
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
              dc.font = '600 11px "Azeret Mono", Consolas, monospace';
              dc.textBaseline = "middle";
              const bw = Math.ceil(dc.measureText(bubbleText).width) + 14;
              const bh = 19;
              const bx = Math.round(Math.max(14, Math.min(rect.width - bw - 14, ax - bw / 2)));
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
              dc.fillText(bubbleText, bx + 7, by + bh / 2 + 0.5);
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
            dc.fillRect(Math.round(pt.x * sx), Math.round(pt.y * sy), Math.max(3, Math.round(2 * sx)), Math.max(3, Math.round(2 * sy)));
            return true;
          });

          fx.badges = fx.badges.filter((tb) => {
            const u = (tSec - tb.start) / tb.dur;
            if (u >= 1) return false;
            const fade = u > 0.78 ? Math.max(0, 1 - (u - 0.78) / 0.22) : 1;
            const bx = Math.round(tb.x * sx);
            const by = Math.round((tb.y - 36 - u * 12) * sy);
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
        }
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [worldId, isLight, selectedId, showDebug, editMode, extraProps]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * VW;
    const vy = ((e.clientY - rect.top) / rect.height) * VH;
    let hit: FloorAgent | null = null;
    let best = 22;
    agents.forEach((a) => {
      const sim = simMapRef.current.get(a.id);
      if (!sim) return;
      const d = Math.hypot(vx - sim.x, vy - sim.y);
      if (d < best) {
        best = d;
        hit = a;
      }
    });
    hoveredIdRef.current = hit ? (hit as FloorAgent).id : null;
    setHoveredAgent(hit);
    if (hit) {
      const sim = simMapRef.current.get((hit as FloorAgent).id);
      if (sim) {
        const sx = rect.width / VW;
        const sy = rect.height / VH;
        const ax = sim.x * sx;
        const ay = sim.y * sy;
        const cw = 260;
        const ch = 228;
        let left = ax + 34;
        if (left + cw > rect.width - 10) left = ax - cw - 34;
        left = Math.max(10, Math.min(rect.width - cw - 10, left));
        const top = Math.max(10, Math.min(rect.height - ch - 10, ay - ch * 0.45));
        setCardPos({ left: Math.round(left), top: Math.round(top) });
      }
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vx = Math.round(((e.clientX - rect.left) / rect.width) * VW);
    const vy = Math.round(((e.clientY - rect.top) / rect.height) * VH);

    if (editMode) {
      if (editorBrush === "erase") {
        onChangeProps(extraProps.filter((pr) => Math.hypot(pr.x - vx, pr.y - vy) > 18));
        onToast("[editor] removed custom prop");
      } else {
        const gx = Math.round(vx / 8) * 8;
        const gy = Math.round(vy / 8) * 8;
        onChangeProps([...extraProps, { type: editorBrush, x: gx, y: gy }]);
        onToast(`[editor] placed ${editorBrush} at (${gx}, ${gy})`);
      }
      return;
    }

    if (hoveredIdRef.current) {
      const clickedId = hoveredIdRef.current;
      onSelectAgent(clickedId);
      playStudioTone(soundOn, "click");
      const gate = pendingGates.find((g) => g.agentId === clickedId && g.status === "pending");
      if (gate) {
        const sim = simMapRef.current.get(clickedId);
        const sx = rect.width / VW;
        const sy = rect.height / VH;
        const gx = (sim?.x ?? vx) * sx;
        const gy = (sim?.y ?? vy) * sy;
        const pw = 290;
        const ph = 144;
        const left = Math.round(Math.max(12, Math.min(rect.width - pw - 12, gx - pw / 2)));
        const top = Math.round(Math.max(12, Math.min(rect.height - ph - 12, gy - ph - 26)));
        setActiveGatePopover({ gate, left, top });
      } else {
        setActiveGatePopover(null);
      }
    } else {
      setActiveGatePopover(null);
    }
  };

  return (
    <div className="floor-bezel">
      <div className="canvas-box">
        <canvas
          ref={canvasRef}
          className="studio-canvas"
          style={{ cursor: editMode ? "crosshair" : hoveredAgent ? "pointer" : "default" }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            hoveredIdRef.current = null;
            setHoveredAgent(null);
          }}
          onClick={handleClick}
          aria-label="stage-floor interactive 16x16 studio world"
        />

        {hoveredAgent && !editMode && !activeGatePopover && (
          <aside
            className="bball-card"
            style={{ left: cardPos.left, top: cardPos.top }}
            aria-hidden="true"
          >
            <div className="bball-top-rule" />
            <div className="bball-hdr">
              <strong style={{ color: "var(--rfs-beacon-ink)" }}>
                BAY #0{hoveredAgent.num} · EXT {hoveredAgent.ext}
              </strong>
              <span className="rfs-badge b-steel" style={{ padding: "0 5px", fontSize: 10 }}>
                <span className="k">{hoveredAgent.tier}</span>
              </span>
            </div>
            <div className="bball-hero">
              <AgentPortrait appearance={hoveredAgent.appearance} size={58} isLight={isLight} />
              <div style={{ minWidth: 0, display: "grid", gap: 3 }}>
                <div className="bball-name">{hoveredAgent.name}</div>
                <div className="mono mute" style={{ fontSize: 10 }}>
                  {hoveredAgent.id} · {hoveredAgent.title}
                </div>
                <span
                  className={`rfs-badge ${hoveredAgent.state === "alert" ? "b-warn" : hoveredAgent.state === "typing" ? "b-beacon" : "b-ok"}`}
                  style={{ justifySelf: "start", padding: "0 5px", fontSize: 10 }}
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

        {activeGatePopover && !editMode && (
          <div
            className="gate-pop"
            role="dialog"
            aria-label={`Approval gate for ${activeGatePopover.gate.agentName}`}
            style={{ left: activeGatePopover.left, top: activeGatePopover.top }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ height: 3, background: "var(--rfs-warn)" }} />
            <div style={{ padding: "10px 11px", display: "grid", gap: 7 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="rfs-badge b-warn"><span className="k">[gate]</span> {activeGatePopover.gate.agentName}</span>
                <button className="rfs-btn" type="button" style={{ padding: "1px 6px" }} onClick={() => setActiveGatePopover(null)}>x</button>
              </div>
              <div className="mono" style={{ fontSize: 11, background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 4, padding: "5px 7px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                $ {activeGatePopover.gate.command}
              </div>
              <div className="row" style={{ gap: 5 }}>
                <button
                  className="rfs-btn rfs-btn-steel"
                  type="button"
                  style={{ padding: "4px 8px", fontSize: 11 }}
                  onClick={() => {
                    onResolveGate?.(activeGatePopover.gate.id, "approved", false);
                    setActiveGatePopover(null);
                  }}
                >
                  Approve
                </button>
                <button
                  className="rfs-btn"
                  type="button"
                  style={{ padding: "4px 7px", fontSize: 11 }}
                  onClick={() => {
                    onResolveGate?.(activeGatePopover.gate.id, "approved", true);
                    setActiveGatePopover(null);
                  }}
                >
                  Always
                </button>
                <button
                  className="rfs-btn rfs-btn-fault"
                  type="button"
                  style={{ padding: "4px 8px", fontSize: 11 }}
                  onClick={() => {
                    onResolveGate?.(activeGatePopover.gate.id, "denied", false);
                    setActiveGatePopover(null);
                  }}
                >
                  Deny
                </button>
                {onOpenInbox && (
                  <button
                    className="rfs-btn rfs-btn-outline"
                    type="button"
                    style={{ marginLeft: "auto", padding: "4px 6px", fontSize: 10 }}
                    onClick={() => {
                      setActiveGatePopover(null);
                      onOpenInbox();
                    }}
                  >
                    Inbox -&gt;
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
