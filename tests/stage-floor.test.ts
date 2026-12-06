import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCollisionGrid,
  CELL,
  DESKS,
  findAStar,
  isValidEditorPropPlacement,
  SOLID_PROPS,
  WALLS
} from "../src/engine/collision.ts";
import { drawBullpenDeskHands, drawTallCrewSprite } from "../src/engine/sprites-tall.ts";
import { INITIAL_AGENTS } from "../src/transport/mock-adapter.ts";
import { T3CodeTransport } from "../src/transport/t3code-adapter.ts";
import type { TransportEvent } from "../src/transport/types.ts";

function sampleSegmentBlocked(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rect: { x: number; y: number; w: number; h: number }
): number {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  let hits = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) hits++;
  }
  return hits;
}

test("Conference Room doorway connects cleanly to open interior row r=12", () => {
  const grid = buildCollisionGrid();
  for (const [gx, gy] of [[204, 100], [236, 100], [260, 100]] as const) {
    const c = Math.floor(gx / CELL);
    const r = Math.floor(gy / CELL);
    assert.equal(grid[r][c], 0, `Conference target (${gx},${gy}) cell (${c},${r}) must be walkable`);
    const path = findAStar(grid, 68, 188, gx, gy);
    assert.ok(path.length > 2, `A* path to (${gx},${gy}) must exist`);
    const end = path[path.length - 1];
    assert.ok(Math.abs(end.x - gx) <= CELL && Math.abs(end.y - gy) <= CELL, `Path must reach inside Conference Room, got (${end.x},${end.y})`);
  }
});

test("Director and Receptionist exitPath never intersect their own desks", () => {
  const dirDesk = SOLID_PROPS.find((p) => p.id === "dir-desk")!;
  const recDesk = SOLID_PROPS.find((p) => p.id === "reception-desk")!;
  const dir = INITIAL_AGENTS.find((a) => a.id === "ORCH-01")!;
  const rec = INITIAL_AGENTS.find((a) => a.id === "FRONT-01")!;

  assert.ok(dir.exitPath && dir.exitPath.length >= 2, "Director must have multi-leg exitPath");
  assert.ok(rec.exitPath && rec.exitPath.length >= 2, "Receptionist must have multi-leg exitPath");

  const checkLegs = (start: { x: number; y: number }, legs: Array<{ x: number; y: number }>, desk: typeof dirDesk) => {
    let prev = start;
    for (const pt of legs) {
      assert.equal(sampleSegmentBlocked(prev.x, prev.y, pt.x, pt.y, desk), 0, `Leg (${prev.x},${prev.y})->(${pt.x},${pt.y}) crossed ${desk.id}`);
      prev = pt;
    }
  };
  checkLegs({ x: dir.seatX, y: dir.seatY }, dir.exitPath, dirDesk);
  checkLegs({ x: rec.seatX, y: rec.seatY }, rec.exitPath, recDesk);
});

test("Seated Director & Receptionist cells are solid so walkers route around them", () => {
  const grid = buildCollisionGrid();
  assert.equal(grid[Math.floor(54 / CELL)][Math.floor(68 / CELL)], 1, "Director seat cell must be solid");
  assert.equal(grid[Math.floor(194 / CELL)][Math.floor(398 / CELL)], 1, "Reception seat cell must be solid");
});

test("All autonomous choreography targets are walkable and reachable via A*", () => {
  const grid = buildCollisionGrid();
  const targets: Array<[string, number, number]> = [
    ["Water Cooler", 450, 84],
    ["Espresso Nook", 436, 162],
    ["Whiteboard L", 132, 138],
    ["Whiteboard R", 156, 138],
    ["Architect Brief", 96, 188],
    ["Conference Standup", 204, 100]
  ];
  for (const [name, gx, gy] of targets) {
    assert.equal(grid[Math.floor(gy / CELL)][Math.floor(gx / CELL)], 0, `${name} (${gx},${gy}) must be walkable`);
    const path = findAStar(grid, 152, 248, gx, gy);
    assert.ok(path.length > 0, `A* path to ${name} must succeed`);
  }
});

test("Vertical partition walls close the Conference Room gap and stay inside outer frame", () => {
  const dirWall = WALLS.find((w) => w.x === 132 && w.orientation === "vertical")!;
  assert.ok(dirWall.y + dirWall.h >= 108, "Director-Conference vertical wall must meet horizontal partition at y=108");
  const lowerLobbyWall = WALLS.find((w) => w.x === 328 && w.y === 176)!;
  assert.ok(lowerLobbyWall.y + lowerLobbyWall.h <= 260, "Lower right vertical wall must stay inside y=260 outer border");
});

test("World Editor rejects prop placement on doorways, walls, desks, or occupied agents", () => {
  assert.equal(isValidEditorPropPlacement(72, 118, "rack", []), false, "Cannot block Director doorway");
  assert.equal(isValidEditorPropPlacement(228, 118, "desk", []), false, "Cannot block Conference doorway");
  assert.equal(isValidEditorPropPlacement(68, 158, "plant", []), false, "Cannot overlap Architect desk");
  assert.equal(isValidEditorPropPlacement(180, 192, "plant", [{ x: 180, y: 192 }]), false, "Cannot overlap standing agent");
  assert.equal(isValidEditorPropPlacement(192, 196, "plant", []), true, "Open bullpen aisle is valid");
});

test("Standing Tall Studio Crew sprites align feet consistently across all 4 directions", () => {
  const appearance = INITIAL_AGENTS[0].appearance;
  const maxYByDir: Record<string, number> = {};
  for (const dir of ["down", "up", "left", "right"] as const) {
    let maxY = -Infinity;
    const mockCtx = {
      fillStyle: "",
      fillRect: (_x: number, y: number, _w: number, h: number) => {
        // Ignore the ground shadow rect (y === 108)
        if (y < 108) maxY = Math.max(maxY, y + h);
      }
    } as unknown as CanvasRenderingContext2D;
    drawTallCrewSprite(mockCtx, {
      x: 100,
      y: 100,
      dir,
      state: "idle",
      seated: false,
      seed: 0,
      appearance,
      tSec: 0
    });
    maxYByDir[dir] = maxY;
  }
  assert.equal(maxYByDir.up, maxYByDir.down, `Up feet (${maxYByDir.up}) must match Down feet (${maxYByDir.down})`);
  assert.equal(maxYByDir.left, maxYByDir.down, `Left feet (${maxYByDir.left}) must match Down feet (${maxYByDir.down})`);
  assert.equal(maxYByDir.right, maxYByDir.down, `Right feet (${maxYByDir.right}) must match Down feet (${maxYByDir.down})`);
});

test("Sleeping bullpen agents do not draw upright hovering desk hands", () => {
  let rects = 0;
  const mockCtx = {
    fillStyle: "",
    fillRect: () => {
      rects++;
    }
  } as unknown as CanvasRenderingContext2D;
  drawBullpenDeskHands(mockCtx, 152, 222, INITIAL_AGENTS[4].appearance, "sleeping", 1, 1.0);
  assert.equal(rects, 0, "Sleeping agent must draw 0 upright desk hand rects");
  drawBullpenDeskHands(mockCtx, 152, 222, INITIAL_AGENTS[4].appearance, "typing", 1, 1.0);
  assert.ok(rects > 0, "Typing agent must draw desk hands");
});

test("T3CodeTransport refuses false-positive mutations when disconnected, authenticates post-open, and handles gate_added", async () => {
  class FakeWebSocket {
    static OPEN = 1;
    static CLOSED = 3;
    static instances: FakeWebSocket[] = [];
    readyState = 0;
    url: string;
    sent: string[] = [];
    closed = false;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    constructor(url: string) {
      this.url = url;
      FakeWebSocket.instances.push(this);
    }
    send(data: string) {
      this.sent.push(data);
    }
    close() {
      this.closed = true;
      this.readyState = FakeWebSocket.CLOSED;
    }
  }

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevWS = (globalThis as Record<string, unknown>).WebSocket;
  (globalThis as Record<string, unknown>).window = globalThis;
  (globalThis as Record<string, unknown>).WebSocket = FakeWebSocket;

  try {
    const tr = new T3CodeTransport();
    const events: TransportEvent[] = [];
    tr.onEvent((e) => events.push(e));

    // Disconnected mutations must NOT emit false-positive gate_resolved or turn_added
    await tr.sendTurn("CLAUDE-A", "test");
    await tr.resolveGate("g-1", "approved");
    assert.equal(events.some((e) => e.type === "turn_added" || e.type === "gate_resolved"), false);
    assert.ok(events.some((e) => e.type === "toast" && e.message.includes("not connected")));

    // Connect with token must NOT put token in URL query string
    const p1 = tr.connect("ws://127.0.0.1:3773/ws", "secret-tok-123");
    const ws1 = FakeWebSocket.instances[0];
    assert.equal(ws1.url.includes("secret-tok-123"), false, "Token must never appear in WebSocket URL");
    ws1.readyState = FakeWebSocket.OPEN;
    ws1.onopen?.();
    await p1;
    assert.ok(ws1.sent.some((s) => s.includes("server.authenticate") && s.includes("secret-tok-123")));

    // Incoming approval frame emits gate_added; missing threadId does not misroute
    events.length = 0;
    ws1.onmessage?.({ data: JSON.stringify({ type: "approval.requested", threadId: "CODEX-B", command: "cargo test" }) });
    ws1.onmessage?.({ data: JSON.stringify({ type: "terminal.data", data: "orphan" }) });
    assert.equal(events.filter((e) => e.type === "gate_added").length, 1);
    assert.equal(events.filter((e) => e.type === "pty_chunk").length, 0);

    // Reconnecting closes previous socket cleanly
    const p2 = tr.connect("ws://127.0.0.1:3773/ws");
    assert.equal(ws1.closed, true, "Previous socket must be closed on reconnect");
    const ws2 = FakeWebSocket.instances[1];
    ws2.readyState = FakeWebSocket.OPEN;
    ws2.onopen?.();
    await p2;
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).WebSocket = prevWS;
  }
});

test("Vacant bullpen desks exist for spawned agents and WCAG nameplate contrast >= 4.5:1", () => {
  const taken = new Set(INITIAL_AGENTS.map((a) => a.deskId).filter(Boolean));
  const vacant = DESKS.filter((d) => !taken.has(d.id));
  assert.equal(vacant.length, 2, "2 vacant bullpen desks should be ready for spawned agents");

  const lum = (hex: string) => {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  assert.ok(ratio("#121417", "#F06E2B") >= 4.5, "Selected nameplate ink on beacon must meet WCAG AA >= 4.5:1");
  assert.ok(ratio("#121417", "#FFC247") >= 4.5, "Alert nameplate ink on warn must meet WCAG AA >= 4.5:1");
  assert.ok(ratio("#FFFFFF", "#B8420B") >= 4.5, "White on dark beacon fill must meet WCAG AA >= 4.5:1");
});
