import { applyHiveEdit, hiveEndpoint, localDefaults, reconnectEnabled, startupProfile, validHiveAddress } from "../src/engine/startup.ts";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { runInNewContext } from "node:vm";
import os from "node:os";
import path from "node:path";
import {
  buildCollisionGrid,
  CELL,
  DESKS,
  findAStar,
  FLOOR_WING_CAPACITY,
  SOLID_PROPS,
  WALLS,
  WAR_ROOM_SEATS
} from "../src/engine/collision.ts";
import { applyComposerCompletion, detectComposerTrigger } from "../src/engine/composer-assist.ts";
import {
  mergeQuestionOnAgentUpsert,
  mergeQuestionsOnShellSnapshot,
  mergeQuestionsOnThreadHydrated,
  mergeQuestionUpdate,
  syncTurnsForQuestionUpdate
} from "../src/engine/question-sync.ts";
import { hiveServiceProblem } from "../src/engine/desktop-bridge.ts";
import { detectSyntaxLang, tokenizeCode } from "../src/engine/syntax.ts";
import { getPendingPtyLines, processTerminalChunk, resolveGlobalShortcut } from "../src/engine/shortcuts.ts";
import {
  buildReturnToSeatPath,
  invalidateJobPathIfSafe,
  isGoHomePathBlocked
} from "../src/engine/sim-helpers.ts";
import { drawBullpenDeskHands, drawTallCrewPortrait, drawTallCrewSprite, PORTRAIT_CROP } from "../src/engine/sprites-tall.ts";
import {
  buildThreadFamilyTree,
  findVisibleFloorFamilyLinks,
  flattenThreadFamilyTree
} from "../src/engine/family.ts";
import {
  buildCreateThreadInputForWorker,
  decomposeSwarmBrief,
  reconcileSwarmRunWithAgents
} from "../src/engine/director-swarm.ts";
import {
  buildDemoDvrEvents,
  sessionStops,
  exportDvrPostMortemMarkdown,
  reconstructFloorStateAt
} from "../src/engine/dvr.ts";
import {
  applyFloorLayoutToAgents,
  buildCustomDesks,
  BULLPEN_SAFE_BOUNDS,
  FLOOR_LAYOUT_PRESETS,
  resolveEffectiveWorldId,
  validateDeskPosition
} from "../src/engine/floor-layout.ts";
import { FleetManager, makeFleetScopedId, parseFleetScopedId } from "../src/transport/fleet-manager.ts";
import { sanitizePreviewUrl } from "../src/engine/preview-url.ts";
import { mapT3PreviewSnapshot } from "../src/transport/t3code-adapter.ts";
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  sanitizeMarkdownHref
} from "../src/engine/markdown.ts";
import {
  buildRepoDirectorySummaries,
  computeFloorWingLayout,
  filterVisibleStudioInbox,
  getRepoSuiteTheme,
  HQ_FLOOR_KEY,
  isPointInElevator,
  resolveFloorDisplayName
} from "../src/engine/suites.ts";
import { drawArchitecturalWindow, drawMiniSuiteCutaway, getStudioSkyStops, getWorldPalette } from "../src/engine/worlds.ts";
import { openHiveDb } from "../server/hive-mcp/db.mjs";
import { buildCliRegistrationConfigs, handleMcpMessage, HIVE_MCP_TOOLS } from "../server/hive-mcp/mcp-protocol.mjs";
import { createHiveHttpServer, hiveBindProblem } from "../server/hive-mcp/http-api.mjs";
import {
  DEFAULT_MODEL_CATALOG,
  INITIAL_AGENTS,
  INITIAL_AUTOMATIONS,
  INITIAL_FACTS,
  INITIAL_GATES,
  INITIAL_MCPS,
  INITIAL_PROVIDERS,
  INITIAL_TASKS,
  INITIAL_TIERS,
  MockTransport
} from "../src/transport/mock-adapter.ts";
import { newTaskId, planDirectorTurn, resolveProviderForTier } from "../src/engine/director-brain.ts";
import {
  clearPersistedWorkspace,
  DEFAULT_PROMPT_TEMPLATES,
  DEFAULT_SERVER_PROFILES,
  DEFAULT_SETTINGS,
  formatBytes,
  loadPersistedWorkspace,
  makeAppearanceKey,
  readFilesAsAttachments,
  savePersistedWorkspace
} from "../src/engine/persistence.ts";
import {
  DEFAULT_HIVE_URL,
  explainHiveRefusal,
  fetchHiveSnapshot,
  getActiveHiveUrl,
  hivePinFact,
  keepUnsent,
  normalizeHiveUrl,
  setActiveHiveUrl,
  subscribeHive
} from "../src/transport/hive-client.ts";
import { createLongPressController } from "../src/engine/touch.ts";
import { requestOperatorNotificationPermission, sendOperatorNotification } from "../src/engine/notify.ts";
import { prepareAndroid } from "../scripts/prepare-android.mjs";
import { stagePublic, writeWorker } from "../scripts/web-assets.mjs";
import {
  buildT3WebSocketUrl,
  buildUsageSummaryPayload,
  computeParentBrowsePath,
  deriveHttpBaseUrl,
  exchangeBearerForWsTicket,
  exchangePairingCredentialForBearer,
  extractPairingInput,
  formatBrowseDirPath,
  formatShortAgentId,
  mapServerConfigToCatalog,
  mapServerConfigToModels,
  mapT3DiffPreviewToSnapshot,
  mapT3ThreadProjectionToTimeline,
  mapT3ThreadToFamilyNode,
  mapT3ThreadToFloorAgent,
  mapUsageSummaryToQuotas,
  parseUnifiedDiffFiles,
  probeT3Server,
  resolveLiveProviderId,
  shortProviderName,
  T3CodeTransport,
  validatePairingCapture
} from "../src/transport/t3code-adapter.ts";
import type { TransportEvent } from "../src/transport/types.ts";

/** App.tsx and the hooks and views it is made of. */
function readAppSource(): string {
  const parts = fs.readdirSync("src/app", { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name)).sort();
  return ["src/App.tsx", ...parts.map((name) => path.join("src/app", name))].map((file) => fs.readFileSync(file, "utf8")).join("\n");
}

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

test("Director and Receptionist exitPath and reverse returnPts never intersect their own desks", () => {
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

  // Also test reverse return path used during go-home re-seating
  const dirReturn = buildReturnToSeatPath(dir.seatX, dir.seatY, dir.exitPath);
  const recReturn = buildReturnToSeatPath(rec.seatX, rec.seatY, rec.exitPath);
  checkLegs({ x: dir.exitX, y: dir.exitY }, dirReturn, dirDesk);
  checkLegs({ x: rec.exitX, y: rec.exitY }, recReturn, recDesk);
});

test("Blocked go-home path aborts safely and prop edits never clobber mid-returnPts behind desks", () => {
  assert.equal(isGoHomePathBlocked([]), true, "Empty A* path must abort go-home safely");
  assert.equal(isGoHomePathBlocked(undefined), true, "Undefined A* path must abort go-home safely");
  assert.equal(isGoHomePathBlocked([{ x: 28, y: 92 }]), false, "Valid A* path proceeds");

  const midReturn = {
    type: "go-home",
    pts: [{ x: 28, y: 92 }],
    idx: 1,
    returnPts: [{ x: 28, y: 58 }, { x: 68, y: 58 }],
    returnIdx: 1
  };
  invalidateJobPathIfSafe(midReturn);
  assert.ok(midReturn.pts && midReturn.pts.length === 1, "go-home already in returnPts must NOT reset A* pts");

  const activeWalk = { type: "go-home", pts: [{ x: 100, y: 150 }], idx: 0 };
  invalidateJobPathIfSafe(activeWalk);
  assert.equal(activeWalk.pts, undefined, "go-home still in A* phase must invalidate pts on prop edit");
});

test("Seated Director & Receptionist cells are solid so walkers route around them", () => {
  const grid = buildCollisionGrid();
  assert.equal(grid[Math.floor(54 / CELL)][Math.floor(68 / CELL)], 1, "Director seat cell must be solid");
  assert.equal(grid[Math.floor(194 / CELL)][Math.floor(398 / CELL)], 1, "Reception seat cell must be solid");
});

test("All autonomous choreography targets are walkable and reachable via A*, and Server Room is enclosed with Water Cooler outside", () => {
  const grid = buildCollisionGrid();
  const targets: Array<[string, number, number]> = [
    ["Water Cooler (Break Nook)", 408, 156],
    ["Espresso Nook", 436, 162],
    ["Server Room Interior (Archivist)", 380, 84],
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
  // Verify glass partition encloses the Server Room (solid at x=420, y=100; doorway open at x=380, y=100)
  assert.equal(grid[Math.floor(100 / CELL)][Math.floor(420 / CELL)], 1, "Server Room glass wall must block outside break nook");
  assert.equal(grid[Math.floor(100 / CELL)][Math.floor(380 / CELL)], 0, "Server Room doorway must remain walkable");
  const cooler = SOLID_PROPS.find((p) => p.id === "cooler")!;
  assert.ok(cooler.y >= 110, "Water cooler must sit outside the Server Room in the Break Nook");
});

test("Vertical partition walls close the Conference Room gap and stay inside outer frame", () => {
  const dirWall = WALLS.find((w) => w.x === 132 && w.orientation === "vertical")!;
  assert.ok(dirWall.y + dirWall.h >= 108, "Director-Conference vertical wall must meet horizontal partition at y=108");
  const lowerLobbyWall = WALLS.find((w) => w.x === 328 && w.y === 176)!;
  assert.ok(lowerLobbyWall.y + lowerLobbyWall.h <= 260, "Lower right vertical wall must stay inside y=260 outer border");
});

test("Global keyboard shortcuts block Alt+Enter, 1-9, and modal-stacking Ctrl+K/Ctrl+Shift+Space behind dialogs", () => {
  const base = { key: "Enter", code: "Enter", ctrlKey: false, metaKey: false, altKey: true, shiftKey: false, inEditable: false, modalOpen: false };
  assert.deepEqual(resolveGlobalShortcut(base), { type: "approve-top-gate" });
  assert.equal(resolveGlobalShortcut({ ...base, repeat: true }), null);
  assert.equal(resolveGlobalShortcut({ ...base, isComposing: true }), null);
  assert.equal(resolveGlobalShortcut({ ...base, inEditable: true }), null, "Alt+Enter must not approve inside inputs");
  assert.equal(resolveGlobalShortcut({ ...base, modalOpen: true }), null, "Alt+Enter must not approve while dialog/popover is open");
  assert.deepEqual(resolveGlobalShortcut({ ...base, key: "2", code: "Digit2", altKey: false }), { type: "focus-bay", index: 1 });
  assert.equal(resolveGlobalShortcut({ ...base, key: "2", code: "Digit2", altKey: false, ctrlKey: true }), null, "Ctrl+2 must not hijack browser tab switch");
  assert.equal(resolveGlobalShortcut({ ...base, key: "2", code: "Digit2", altKey: false, modalOpen: true }), null, "1-9 must not switch bays behind open dialog");

  // Modal-stacking prevention for Ctrl+K
  assert.deepEqual(resolveGlobalShortcut({ ...base, key: "k", code: "KeyK", altKey: false, ctrlKey: true }), { type: "palette" });
  assert.equal(resolveGlobalShortcut({ ...base, key: "k", code: "KeyK", altKey: false, ctrlKey: true, modalOpen: true }), null, "Ctrl+K must not stack over blocking dialogs");
  assert.deepEqual(resolveGlobalShortcut({ ...base, key: "k", code: "KeyK", altKey: false, ctrlKey: true, modalOpen: true, paletteOpen: true }), { type: "palette" }, "Ctrl+K toggles palette when palette itself is open");
});

test("processTerminalChunk strips ANSI/VT100 escape sequences and handles CRLF paste and backspace", () => {
  // Arrow keys, Delete, Home, SS3 must NOT inject [A/[D/[3~/[H into buffer or echo
  for (const esc of ["\x1b[A", "\x1b[B", "\x1b[C", "\x1b[D", "\x1b[3~", "\x1b[H", "\x1bOP"]) {
    const r = processTerminalChunk("cargo test", esc);
    assert.equal(r.nextBuf, "cargo test", `Escape ${JSON.stringify(esc)} must not corrupt buffer`);
    assert.equal(r.echo, "", `Escape ${JSON.stringify(esc)} must not echo literal tail`);
    assert.deepEqual(r.submitted, []);
  }
  // Bracketed paste markers stripped while preserving pasted command
  const pasted = processTerminalChunk("", "\x1b[200~git status\x1b[201~\r\n");
  assert.deepEqual(pasted.submitted, ["git status"]);
  assert.equal(pasted.nextBuf, "");

  // Multi-line CRLF paste splits cleanly without empty submits
  const multi = processTerminalChunk("", "echo one\r\necho two\r\n");
  assert.deepEqual(multi.submitted, ["echo one", "echo two"]);
  assert.equal(multi.nextBuf, "");

  // Backspace trims buffer and echoes erase sequence
  const bs = processTerminalChunk("ab", "\x7fc");
  assert.equal(bs.nextBuf, "ac");
  assert.equal(bs.echo, "\b \bc");
});

test("Monotonic PTY total counter never freezes TerminalDeck output after 400-line rolling cap", () => {
  const log400 = Array.from({ length: 400 }, (_, i) => `line-${i + 1}`);
  const first = getPendingPtyLines(log400, 400, 398);
  assert.deepEqual(first.lines, ["line-399", "line-400"]);
  assert.equal(first.nextSeenTotal, 400);

  // Append 2 more lines while rolling cap keeps ptyLog.length === 400
  const rolled = [...log400.slice(2), "line-401", "line-402"];
  assert.equal(rolled.length, 400);
  const next = getPendingPtyLines(rolled, 402, first.nextSeenTotal);
  assert.deepEqual(next.lines, ["line-401", "line-402"], "Rolling 400-line cap must still emit new lines");
  assert.equal(next.nextSeenTotal, 402);
});

test("Standing Tall Studio Crew sprites align feet consistently across all 4 directions", () => {
  const appearance = INITIAL_AGENTS[0].appearance;
  const maxYByDir: Record<string, number> = {};
  for (const dir of ["down", "up", "left", "right"] as const) {
    let maxY = -Infinity;
    const mockCtx = {
      fillStyle: "",
      fillRect: (_x: number, y: number, _w: number, h: number) => {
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

test("T3CodeTransport speaks Effect-RPC v2, exchanges bearer for wsTicket, hydrates shell/usage/PTY, and caps backoff at 5", async () => {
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

  const scheduledTimers: Array<{ id: number; delay: number; fn: () => void; cleared: boolean }> = [];
  let nextTimerId = 1;
  const fakeWindow = {
    setTimeout: (fn: () => void, delay = 0) => {
      const rec = { id: nextTimerId++, delay, fn, cleared: false };
      scheduledTimers.push(rec);
      return rec.id;
    },
    clearTimeout: (id: number) => {
      const rec = scheduledTimers.find((t) => t.id === id);
      if (rec) rec.cleared = true;
    }
  };

  const fetchCalls: Array<{ url: string; auth?: string }> = [];
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const u = String(input);
    const hdrs = init?.headers as Record<string, string> | undefined;
    fetchCalls.push({ url: u, auth: hdrs?.authorization });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ticket: "short-lived-ticket-99" })
    } as unknown as Response;
  };

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevWS = (globalThis as Record<string, unknown>).WebSocket;
  const prevFetch = globalThis.fetch;
  (globalThis as Record<string, unknown>).window = fakeWindow;
  (globalThis as Record<string, unknown>).WebSocket = FakeWebSocket;
  globalThis.fetch = fakeFetch as typeof fetch;

  try {
    // Pure URL / ticket helpers
    assert.equal(deriveHttpBaseUrl("ws://127.0.0.1:3773/ws"), "http://127.0.0.1:3773");
    assert.equal(deriveHttpBaseUrl("wss://workstation.example.test:3773/ws"), "https://workstation.example.test:3773");
    const built = buildT3WebSocketUrl("ws://127.0.0.1:3773", "tk-1");
    assert.ok(built.includes("/ws?"), "Root WS URL must normalize to /ws");
    assert.ok(built.includes("orchestrationProtocol=2"), "Must include required orchestrationProtocol=2");
    assert.ok(built.includes("wsTicket=tk-1"));

    // 404 fallback on /api/auth/websocket-ticket/rpc -> /api/auth/websocket-ticket
    const fallbackUrls: string[] = [];
    const ticket404 = await exchangeBearerForWsTicket("ws://127.0.0.1:3773/ws", "tok-fallback", (async (u: string) => {
      fallbackUrls.push(u);
      if (u.endsWith("/rpc")) return { ok: false, status: 404 } as Response;
      return { ok: true, status: 200, json: async () => ({ ticket: "tk-fallback" }) } as Response;
    }) as typeof fetch);
    assert.equal(ticket404, "tk-fallback");
    assert.equal(fallbackUrls.length, 2);

    // Pairing link extraction + RFC 8693 /oauth/token exchange + server probe
    const parsedLink = extractPairingInput("http://127.0.0.1:3773/pair?token=PAIR-XYZ-99");
    assert.equal(parsedLink.token, "PAIR-XYZ-99");
    assert.equal(parsedLink.derivedWsUrl, "ws://127.0.0.1:3773/ws");
    assert.deepEqual(extractPairingInput("BARE-CODE-12"), { token: "BARE-CODE-12", isPairingCode: true });

    const oauthRes = await exchangePairingCredentialForBearer("ws://127.0.0.1:3773/ws", "PAIR-XYZ-99", (async (
      u: string,
      init?: RequestInit
    ) => {
      assert.equal(u, "http://127.0.0.1:3773/oauth/token");
      assert.ok(String(init?.body).includes("urn%3At3%3Aparams%3Aoauth%3Atoken-type%3Aenvironment-bootstrap"));
      return { ok: true, status: 200, json: async () => ({ access_token: "bearer-live-777", expires_in: 86400 }) } as Response;
    }) as typeof fetch);
    assert.equal(oauthRes?.accessToken, "bearer-live-777");

    const probed = await probeT3Server("ws://127.0.0.1:3773/ws", (async (u: string) => {
      if (u.endsWith("/environment")) {
        return { ok: true, status: 200, json: async () => ({ label: "DESKTOP-TEST", serverVersion: "0.1.14", orchestrationProtocolVersion: 2 }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ authenticated: false, auth: { policy: "remote-reachable" } }) } as Response;
    }) as typeof fetch);
    assert.equal(probed.reachable, true);
    assert.equal(probed.label, "DESKTOP-TEST");
    assert.equal(probed.requiresAuth, true);

    const tr = new T3CodeTransport();
    const events: TransportEvent[] = [];
    tr.onEvent((e) => events.push(e));

    // Disconnected mutations MUST return false and emit NO false-positive turn_added/gate_resolved
    assert.equal(await tr.sendTurn("CLAUDE-A", "test"), false);
    assert.equal(await tr.resolveGate("g-1", "approved"), false);
    assert.equal(await tr.interruptTurn("CLAUDE-A"), false);
    assert.equal(await tr.rollbackCheckpoint("CLAUDE-A", "ckpt-1"), false);
    assert.equal(await tr.sendTerminalInput("CLAUDE-A", "cargo test"), false);
    assert.equal(events.some((e) => e.type === "turn_added" || e.type === "gate_resolved"), false);
    assert.ok(events.some((e) => e.type === "toast" && e.message.includes("not connected")));

    // Connect with bearer token exchanges via POST header & NEVER leaks bearer token into WS URL
    const p1 = tr.connect("ws://127.0.0.1:3773/ws", "secret-tok-123");
    await new Promise((r) => setImmediate(r));
    const ws1 = FakeWebSocket.instances[0];
    assert.ok(ws1, "WebSocket instance must be constructed after wsTicket exchange");
    assert.equal(ws1.url.includes("secret-tok-123"), false, "Bearer token must never appear in WebSocket URL");
    assert.ok(ws1.url.includes("orchestrationProtocol=2"));
    assert.ok(ws1.url.includes("wsTicket=short-lived-ticket-99"));
    assert.equal(fetchCalls[0]?.auth, "Bearer secret-tok-123");

    ws1.readyState = FakeWebSocket.OPEN;
    ws1.onopen?.();
    await p1;

    const sentFrames = ws1.sent.map((s) => JSON.parse(s) as Record<string, unknown>);
    const shellReq = sentFrames.find((f) => f._tag === "Request" && f.tag === "orchestration.subscribeShell");
    const usageReq = sentFrames.find((f) => f._tag === "Request" && f.tag === "server.getUsageSummary");
    assert.ok(shellReq, "Must subscribe to orchestration.subscribeShell via Effect-RPC Request");
    assert.ok(usageReq, "Must request server.getUsageSummary on connect");

    // Ping -> Pong heartbeat
    ws1.sent.length = 0;
    ws1.onmessage?.({ data: JSON.stringify({ _tag: "Ping" }) });
    assert.deepEqual(JSON.parse(ws1.sent[0]), { _tag: "Pong" });

    // Incoming OrchestrationV2ShellStreamItem snapshot -> sends Ack & emits shell_snapshot with agents + gates!
    events.length = 0;
    ws1.sent.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq!.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [
                { id: "proj-1", title: "stage-floor", workspaceRoot: "C:/repo/stage-floor" },
                { id: "proj-2", title: "rfs-themes", workspaceRoot: "C:/repo/rfs-themes" }
              ],
              threads: [
                {
                  id: "th-1",
                  projectId: "proj-1",
                  title: "Auth PKCE",
                  modelSelection: { provider: "anthropic", model: "claude-opus-4-6" },
                  branch: "wt/auth-pkce",
                  worktreePath: "C:/repo/stage-floor/.worktrees/auth-pkce",
                  status: "running",
                  pendingRuntimeRequest: {
                    id: "req-42",
                    kind: "command_approval",
                    title: "Run cargo test",
                    command: "cargo test --workspace"
                  }
                },
                {
                  id: "th-2",
                  projectId: "proj-2",
                  title: "Palette Sync",
                  modelSelection: { provider: "google", model: "gemini-2.5-pro" },
                  branch: "wt/palette",
                  status: "idle"
                }
              ]
            }
          }
        ]
      })
    });
    assert.ok(
      ws1.sent.some((s) => {
        const f = JSON.parse(s);
        return f._tag === "Ack" && f.requestId === shellReq!.id;
      }),
      "Must Ack Effect-RPC stream Chunk so server keeps streaming"
    );
    const snapEv = events.find((e) => e.type === "shell_snapshot");
    assert.ok(snapEv && snapEv.type === "shell_snapshot");
    assert.equal(snapEv.agents.length, 2);
    assert.equal(snapEv.agents[0].repo, "stage-floor");
    assert.equal(snapEv.agents[0].state, "alert");
    assert.equal(snapEv.agents[1].repo, "rfs-themes");
    assert.equal(snapEv.gates.length, 1);
    assert.equal(snapEv.gates[0].id, "req-42");

    // Resolve gate dispatches runtime-request.respond with acceptForSession when always=true
    ws1.sent.length = 0;
    assert.equal(await tr.resolveGate("req-42", "approved", true), true);
    const apprFrame = JSON.parse(ws1.sent[0]) as { _tag: string; tag: string; payload: Record<string, unknown> };
    assert.equal(apprFrame._tag, "Request");
    assert.equal(apprFrame.tag, "orchestration.dispatchCommand");
    assert.equal(apprFrame.payload.type, "runtime-request.respond");
    assert.equal(apprFrame.payload.threadId, "th-1");
    assert.equal(apprFrame.payload.requestId, "req-42");
    assert.equal(apprFrame.payload.decision, "acceptForSession");

    // sendTurn dispatches message.dispatch
    ws1.sent.length = 0;
    assert.equal(await tr.sendTurn("th-1", "verify pkce bounds"), true);
    const turnFrame = JSON.parse(ws1.sent[0]) as { tag: string; payload: Record<string, unknown> };
    assert.equal(turnFrame.tag, "orchestration.dispatchCommand");
    assert.equal(turnFrame.payload.type, "message.dispatch");
    assert.equal(turnFrame.payload.threadId, "th-1");
    assert.equal(turnFrame.payload.text, "verify pkce bounds");

    // attachTerminal subscribes to terminal.attach and streams Chunk -> pty_chunk + Ack
    ws1.sent.length = 0;
    events.length = 0;
    tr.attachTerminal("th-1");
    const termReq = JSON.parse(ws1.sent[0]) as { id: string; tag: string };
    assert.equal(termReq.tag, "terminal.attach");
    ws1.sent.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({ _tag: "Chunk", requestId: termReq.id, values: [{ data: "test result: ok.\r\n" }] })
    });
    assert.ok(events.some((e) => e.type === "pty_chunk" && e.agentId === "th-1" && e.chunk.includes("test result: ok.")));
    assert.ok(ws1.sent.some((s) => JSON.parse(s)._tag === "Ack"));

    // subscribeThread opens orchestration.subscribeThread, hydrates snapshot turns & checkpoints, streams live events, and Interrupts on switch/unsubscribe
    ws1.sent.length = 0;
    events.length = 0;
    tr.subscribeThread("th-1");
    const thReq = JSON.parse(ws1.sent[0]) as { id: string; tag: string; payload: { threadId: string } };
    assert.equal(thReq.tag, "orchestration.subscribeThread");
    assert.equal(thReq.payload.threadId, "th-1");
    ws1.sent.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: thReq.id,
        values: [
          {
            kind: "snapshot",
            snapshotSequence: 4,
            projection: {
              visibleTurnItems: [
                {
                  position: 0,
                  item: {
                    id: "ti-1",
                    type: "user_message",
                    messageId: "m-1",
                    text: "Inspect PKCE verifier bounds",
                    startedAt: "2026-12-06T14:20:00Z"
                  }
                },
                {
                  position: 1,
                  item: {
                    id: "ti-2",
                    type: "reasoning",
                    runId: "run-1",
                    text: "Checking RFC 7636 verifier length 43..128",
                    startedAt: "2026-12-06T14:20:02Z"
                  }
                },
                {
                  position: 2,
                  item: {
                    id: "ti-3",
                    type: "command_execution",
                    runId: "run-1",
                    input: "cargo test pkce",
                    output: "test result: ok. 4 passed",
                    exitCode: 0
                  }
                },
                {
                  position: 3,
                  item: {
                    id: "ti-4",
                    type: "file_change",
                    runId: "run-1",
                    fileName: "src/auth/pkce.rs",
                    additions: 12,
                    deletions: 2,
                    diffStr: "+ if !(43..=128).contains(&v.len())"
                  }
                },
                {
                  position: 4,
                  item: {
                    id: "ti-5",
                    type: "assistant_message",
                    runId: "run-1",
                    messageId: "m-2",
                    text: "Enforced 43..128 RFC 7636 length bounds and verified with cargo test.",
                    streaming: false
                  }
                }
              ],
              checkpoints: [
                {
                  id: "cp-1",
                  scopeId: "scope-worktree-1",
                  ordinalWithinScope: 0,
                  status: "ready",
                  files: [{ path: "src/auth/pkce.rs", additions: 12, deletions: 2 }],
                  filesTotal: { count: 1, additions: 12, deletions: 2 },
                  capturedAt: "2026-12-06T14:20:10Z"
                }
              ]
            }
          }
        ]
      })
    });
    assert.ok(ws1.sent.some((s) => JSON.parse(s)._tag === "Ack" && JSON.parse(s).requestId === thReq.id));
    const hydrated = events.find((e) => e.type === "thread_hydrated");
    assert.ok(hydrated && hydrated.type === "thread_hydrated");
    assert.equal(hydrated.agentId, "th-1");
    assert.equal(hydrated.turns.length, 2);
    assert.equal(hydrated.turns[0].role, "operator");
    assert.equal(hydrated.turns[1].role, "agent");
    assert.match(hydrated.turns[1].thinking ?? "", /RFC 7636/);
    assert.equal(hydrated.turns[1].tools?.length, 2);
    assert.equal(hydrated.turns[1].tools?.[0].kind, "bash");
    assert.equal(hydrated.turns[1].tools?.[1].kind, "edit");
    assert.equal(hydrated.checkpoints.length, 1);
    assert.equal(hydrated.checkpoints[0].isHead, true);
    assert.equal(hydrated.checkpoints[0].scopeId, "scope-worktree-1");

    // Live streaming event updates turn in place and checkpoint.captured appends a new head checkpoint
    events.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: thReq.id,
        values: [
          {
            kind: "event",
            sequence: 5,
            event: {
              type: "turn-item.updated",
              payload: {
                id: "ti-6",
                type: "assistant_message",
                runId: "run-2",
                messageId: "m-3",
                text: "Streaming follow-up...",
                streaming: true,
                updatedAt: "2026-12-06T14:21:00Z"
              }
            }
          },
          {
            kind: "event",
            sequence: 6,
            event: {
              type: "checkpoint.captured",
              payload: {
                id: "cp-2",
                scopeId: "scope-worktree-1",
                ordinalWithinScope: 1,
                status: "ready",
                files: [{ path: "tests/pkce_test.rs", additions: 24, deletions: 0 }],
                filesTotal: { count: 1, additions: 24, deletions: 0 },
                capturedAt: "2026-12-06T14:21:05Z"
              }
            }
          }
        ]
      })
    });
    const latestHydrated = [...events].reverse().find((e) => e.type === "thread_hydrated");
    assert.ok(latestHydrated && latestHydrated.type === "thread_hydrated");
    assert.equal(latestHydrated.turns.length, 3);
    assert.equal(latestHydrated.turns[2].streaming, true);
    assert.equal(latestHydrated.checkpoints.length, 2);
    assert.equal(latestHydrated.checkpoints[0].isHead, false);
    assert.equal(latestHydrated.checkpoints[1].isHead, true);

    // rollbackCheckpoint uses the hydrated checkpoint's real scopeId
    ws1.sent.length = 0;
    assert.equal(await tr.rollbackCheckpoint("th-1", "cp-1"), true);
    const rbFrame = JSON.parse(ws1.sent[0]) as { tag: string; payload: Record<string, unknown> };
    assert.equal(rbFrame.payload.type, "checkpoint.rollback");
    assert.equal(rbFrame.payload.scopeId, "scope-worktree-1");
    assert.equal(rbFrame.payload.checkpointId, "cp-1");

    // Switching threads sends Interrupt for the prior subscription before opening the new one
    ws1.sent.length = 0;
    tr.subscribeThread("th-2");
    const switchFrames = ws1.sent.map((s) => JSON.parse(s) as { _tag: string; requestId?: string; tag?: string; payload?: { threadId?: string } });
    assert.ok(switchFrames.some((f) => f._tag === "Interrupt" && f.requestId === thReq.id));
    assert.ok(switchFrames.some((f) => f._tag === "Request" && f.tag === "orchestration.subscribeThread" && f.payload?.threadId === "th-2"));
    tr.unsubscribeThread();

    // Pure mapper messages-only fallback works when visibleTurnItems/turnItems are absent
    const fallbackMapped = mapT3ThreadProjectionToTimeline("th-fallback", {
      messages: [
        { id: "um-1", role: "user", text: "Hello live thread", createdAt: "2026-12-06T15:00:00Z" },
        { id: "am-1", role: "assistant", text: "Ready to assist", streaming: false, createdAt: "2026-12-06T15:00:02Z" }
      ],
      checkpoints: []
    });
    assert.equal(fallbackMapped.turns.length, 2);
    assert.equal(fallbackMapped.checkpoints.length, 0);

    // requestDiffPreview sends review.getDiffPreview with thread worktree cwd and parses unified diffs cleanly
    ws1.sent.length = 0;
    events.length = 0;
    tr.requestDiffPreview("th-1");
    const diffReq = JSON.parse(ws1.sent[0]) as { id: string; tag: string; payload: { cwd: string } };
    assert.equal(diffReq.tag, "review.getDiffPreview");
    assert.equal(diffReq.payload.cwd, "C:/repo/stage-floor/.worktrees/auth-pkce");
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: diffReq.id,
        exit: {
          _tag: "Success",
          value: {
            cwd: "C:/repo/stage-floor/.worktrees/auth-pkce",
            generatedAt: "2026-12-06T15:05:00Z",
            sources: [
              {
                id: "wt",
                kind: "working-tree",
                diff: [
                  "diff --git a/src/auth.ts b/src/auth.ts",
                  "--- a/src/auth.ts",
                  "+++ b/src/auth.ts",
                  "@@ -10,3 +10,4 @@ export function check(v: string) {",
                  " export function check(v: string) {",
                  "-  return v.length > 0;",
                  "+  if (v.length < 43) return false;",
                  "+  return v.length <= 128;",
                  " }"
                ].join("\n"),
                files: [
                  { path: "src/auth.ts", changeType: "change", additions: 2, deletions: 1 },
                  { path: "assets/logo.png", changeType: "new", additions: 0, deletions: 0 }
                ]
              }
            ]
          }
        }
      })
    });
    const diffEv = events.find((e) => e.type === "diff_loaded");
    assert.ok(diffEv && diffEv.type === "diff_loaded");
    assert.equal(diffEv.diff.agentId, "th-1");
    assert.equal(diffEv.diff.files.length, 2);
    assert.equal(diffEv.diff.files[0].path, "src/auth.ts");
    assert.equal(diffEv.diff.files[0].additions, 2);
    assert.equal(diffEv.diff.files[0].deletions, 1);
    assert.equal(diffEv.diff.files[0].rows.filter((r) => r.type === "add").length, 2);
    assert.equal(diffEv.diff.files[1].path, "assets/logo.png");

    // runGitAction streams git.runStackedAction and refreshes diff on action_finished
    ws1.sent.length = 0;
    events.length = 0;
    assert.equal(await tr.runGitAction("th-1", "commit_push_pr"), true);
    const gitReq = JSON.parse(ws1.sent[0]) as { id: string; tag: string; payload: Record<string, unknown> };
    assert.equal(gitReq.tag, "git.runStackedAction");
    assert.equal(gitReq.payload.action, "commit_push_pr");
    assert.equal(gitReq.payload.cwd, "C:/repo/stage-floor/.worktrees/auth-pkce");
    ws1.sent.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: gitReq.id,
        values: [
          { kind: "phase_started", label: "Pushing branch" },
          { kind: "action_finished", result: { action: "commit_push_pr", pr: { number: 12, url: "https://example.test/pr/12" } } }
        ]
      })
    });
    assert.ok(events.some((e) => e.type === "toast" && e.message.includes("PR #12")));
    assert.ok(ws1.sent.some((s) => JSON.parse(s).tag === "review.getDiffPreview"), "action_finished must refresh diff preview");

    // removeWorktree sends vcs.removeWorktree for isolated worktree (th-1) and refuses main root (th-2)
    ws1.sent.length = 0;
    assert.equal(await tr.removeWorktree("th-2"), false);
    assert.equal(ws1.sent.length, 0);
    assert.equal(await tr.removeWorktree("th-1"), true);
    const rwFrame = JSON.parse(ws1.sent[0]) as { tag: string; payload: { cwd: string; path: string } };
    assert.equal(rwFrame.tag, "vcs.removeWorktree");
    assert.equal(rwFrame.payload.cwd, "C:/repo/stage-floor");
    assert.equal(rwFrame.payload.path, "C:/repo/stage-floor/.worktrees/auth-pkce");

    // Pure diff parser sanity
    assert.equal(parseUnifiedDiffFiles("").length, 0);
    assert.equal(mapT3DiffPreviewToSnapshot("x", { sources: [] }).files.length, 0);

    // server.getConfig hydrates live models & effort/reasoningEffort options; updateThreadModel sends thread.model-selection.set
    const parsedCatalog = mapServerConfigToModels({
      providers: [
        {
          providerInstanceId: "claudeAgent",
          driverKind: "claudeAgent",
          models: [
            {
              id: "claude-opus-4-6",
              label: "Opus 4.6",
              options: [{ id: "effort", choices: [{ id: "low" }, { id: "high" }, { id: "max" }] }]
            }
          ]
        },
        {
          providerInstanceId: "codex",
          driverKind: "codex",
          models: [
            {
              id: "gpt-5.4",
              label: "GPT-5.4",
              options: [{ id: "reasoningEffort", choices: [{ id: "low" }, { id: "medium" }, { id: "xhigh" }] }]
            }
          ]
        }
      ]
    });
    assert.equal(parsedCatalog.length, 2);
    assert.equal(parsedCatalog[0].effortKey, "effort");
    assert.deepEqual(parsedCatalog[0].thinkingLevels, ["low", "high", "max"]);
    assert.equal(parsedCatalog[1].effortKey, "reasoningEffort");
    assert.deepEqual(parsedCatalog[1].thinkingLevels, ["low", "medium", "xhigh"]);

    // Exact T3 Code J6 + U6 catalog filtering (installed/enabled only, usageLimits, optionDescriptors, supportsTextGeneration)
    const liveCatalog = mapServerConfigToCatalog({
      providers: [
        {
          instanceId: "claudeAgent",
          driver: "claudeAgent",
          displayName: "Claude Code",
          enabled: true,
          installed: true,
          status: "ready",
          availability: "available",
          usageLimits: { windows: [{ id: "5h", usedPercent: 41.6 }] },
          models: [
            {
              slug: "claude-opus-4-6",
              shortName: "Opus 4.6",
              supportsTextGeneration: true,
              capabilities: {
                optionDescriptors: [{ id: "effort", choices: [{ id: "low" }, { id: "high" }, { id: "max" }] }]
              }
            },
            {
              slug: "claude-embed-0",
              shortName: "Embed",
              supportsTextGeneration: false
            }
          ]
        },
        {
          instanceId: "cursor",
          driver: "cursor",
          displayName: "Cursor",
          enabled: false,
          installed: true,
          status: "disabled",
          models: [{ slug: "cursor-fast", shortName: "Fast" }]
        },
        {
          instanceId: "codex",
          driver: "codex",
          displayName: "Codex",
          enabled: true,
          installed: false,
          availability: "unavailable",
          models: [{ slug: "gpt-5.4", shortName: "GPT-5.4" }]
        }
      ]
    });
    assert.equal(liveCatalog.providers.length, 1, "Disabled and uninstalled providers must be excluded");
    assert.equal(liveCatalog.providers[0].id, "claudeAgent");
    assert.equal(liveCatalog.providers[0].usedPct, 42);
    assert.equal(liveCatalog.models.length, 1, "Non-text-generation models must be excluded");
    assert.equal(liveCatalog.models[0].id, "claude-opus-4-6");
    assert.equal(liveCatalog.models[0].label, "Opus 4.6");
    assert.deepEqual(liveCatalog.models[0].thinkingLevels, ["low", "high", "max"]);
    assert.equal(resolveLiveProviderId("claude", liveCatalog.providers), "claudeAgent");
    assert.equal(resolveLiveProviderId("nonexistent", liveCatalog.providers), "claudeAgent");
    assert.equal(shortProviderName(liveCatalog.providers[0]), "Claude");

    // createThread dispatches orchestration.dispatchCommand -> thread.create with exact projectId & modelSelection
    ws1.sent.length = 0;
    const createPromise1 = tr.createThread({
      title: "Audit Auth",
      repo: "stage-floor",
      providerId: "claudeAgent",
      instanceId: "claudeAgent",
      model: "claude-opus-4-6",
      thinkingLevel: "xhigh",
      effortKey: "effort",
      permissionMode: "full-access",
      branch: "wt/auth-audit"
    });
    const createCmd = JSON.parse(ws1.sent[0]) as {
      id: string;
      tag: string;
      payload: {
        type: string;
        projectId: string;
        title: string;
        runtimeMode: string;
        branch: string | null;
        modelSelection: { instanceId: string; model: string; options?: Record<string, string> };
      };
    };
    ws1.onmessage?.({
      data: JSON.stringify({ _tag: "Exit", requestId: createCmd.id, exit: { _tag: "Success", value: { sequence: 1 } } })
    });
    assert.equal(await createPromise1, true);
    assert.equal(createCmd.tag, "orchestration.dispatchCommand");
    assert.equal(createCmd.payload.type, "thread.create");
    assert.equal(createCmd.payload.projectId, "proj-1");
    assert.equal(createCmd.payload.title, "Audit Auth");
    assert.equal(createCmd.payload.runtimeMode, "full-access");
    assert.equal(createCmd.payload.branch, "wt/auth-audit");
    assert.equal(createCmd.payload.modelSelection.instanceId, "claudeAgent");
    assert.equal(createCmd.payload.modelSelection.model, "claude-opus-4-6");
    assert.equal(createCmd.payload.modelSelection.options?.effort, "xhigh");

    ws1.sent.length = 0;
    assert.equal(
      await tr.updateThreadModel("th-1", "claude-opus-4-6", "xhigh", {
        providerId: "claude",
        instanceId: "claudeAgent",
        effortKey: "effort"
      }),
      true
    );
    const modelCmd = JSON.parse(ws1.sent[0]) as { tag: string; payload: { type: string; threadId: string; modelSelection: { instanceId: string; model: string; options?: Record<string, string> } } };
    assert.equal(modelCmd.tag, "orchestration.dispatchCommand");
    assert.equal(modelCmd.payload.type, "thread.model-selection.set");
    assert.equal(modelCmd.payload.threadId, "th-1");
    assert.equal(modelCmd.payload.modelSelection.model, "claude-opus-4-6");
    assert.equal(modelCmd.payload.modelSelection.options?.effort, "xhigh");

    const mappedWithThink = mapT3ThreadToFloorAgent(
      {
        id: "th-think",
        projectId: "p",
        title: "Think Test",
        modelSelection: { instanceId: "codex", model: "gpt-5.4", options: { reasoningEffort: "xhigh" } }
      },
      undefined,
      0
    );
    assert.equal(mappedWithThink.agent.thinkingLevel, "xhigh");

    // tools.list + scheduledTasks.subscribe/upsert/setEnabled/runNow/delete live RPCs
    const toolsReq = sentFrames.find((f) => f.tag === "tools.list");
    const schedSubReq = sentFrames.find((f) => f.tag === "scheduledTasks.subscribe");
    assert.ok(toolsReq, "Must request tools.list on connect");
    assert.ok(schedSubReq, "Must subscribe to scheduledTasks.subscribe on connect");

    events.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: toolsReq!.id,
        exit: {
          _tag: "Success",
          value: {
            mcpServers: [{ name: "stagefloor-hive", summary: "Blackboard & Kanban", definedBy: "settings", enabled: true }],
            skills: [{ name: "rfs-brand", description: "Brand audit", providers: ["claude"], enabled: true }]
          }
        }
      })
    });
    const toolsEv = events.find((e) => e.type === "tools_loaded");
    assert.ok(toolsEv && toolsEv.type === "tools_loaded");
    assert.equal(toolsEv.tools.mcpServers.length, 1);
    assert.equal(toolsEv.tools.skills.length, 1);

    events.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: schedSubReq!.id,
        values: [
          {
            tasks: [
              {
                id: "st-1",
                title: "Hourly Lint",
                prompt: "Run lint check",
                enabled: true,
                schedule: { type: "interval", everyMs: 3600000 },
                projectId: "proj-1",
                modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" },
                lastRunStatus: "succeeded",
                runCount: 3
              }
            ],
            timeZone: "America/New_York"
          }
        ]
      })
    });
    const schedEv = events.find((e) => e.type === "scheduled_tasks_updated");
    assert.ok(schedEv && schedEv.type === "scheduled_tasks_updated");
    assert.equal(schedEv.tasks.length, 1);
    assert.equal(schedEv.tasks[0].trigger, "every 1h");
    assert.equal(schedEv.tasks[0].repo, "stage-floor");

    ws1.sent.length = 0;
    assert.equal(
      await tr.createScheduledTask({
        title: "Daily Audit",
        prompt: "Audit brand tokens",
        repo: "stage-floor",
        scheduleKind: "fixed_time",
        timeOfDay: "03:00"
      }),
      true
    );
    assert.equal(await tr.toggleScheduledTask("st-1", false), true);
    assert.equal(await tr.runScheduledTaskNow("st-1"), true);
    assert.equal(await tr.deleteScheduledTask("st-1"), true);
    const schedSent = ws1.sent.map((s) => JSON.parse(s) as { tag: string; payload: Record<string, unknown> });
    assert.equal(schedSent[0].tag, "scheduledTasks.upsert");
    assert.deepEqual(schedSent[0].payload.schedule, { type: "fixed_time", timeOfDay: "03:00" });
    assert.equal(schedSent[1].tag, "scheduledTasks.setEnabled");
    assert.equal(schedSent[1].payload.enabled, false);
    assert.equal(schedSent[2].tag, "scheduledTasks.runNow");
    assert.equal(schedSent[3].tag, "scheduledTasks.delete");

    // Usage summary Exit -> usage_updated event
    events.length = 0;
    ws1.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: usageReq!.id,
        exit: {
          _tag: "Success",
          value: {
            buckets: [
              { provider: "claude", totals: { totalTokens: 1_500_000 } },
              { provider: "openai", totals: { totalTokens: 900_000 } }
            ],
            sources: [{ fingerprint: { provider: "claude" }, status: "rate_limited" }]
          }
        }
      })
    });
    const usageEv = events.find((e) => e.type === "usage_updated");
    assert.ok(usageEv && usageEv.type === "usage_updated");
    assert.equal(usageEv.quotas.find((q) => q.providerId === "claude")?.usedPct, 60);
    assert.equal(usageEv.quotas.find((q) => q.providerId === "claude")?.rateLimited, true);
    assert.equal(usageEv.quotas.find((q) => q.providerId === "codex")?.usedPct, 30);

    // Pure mapper & short ID unit checks
    assert.equal(formatShortAgentId("CLAUDE-A"), "CLAUDE-A");
    assert.equal(
      formatShortAgentId("thread:delegated-task:command%3Amcp%3A911ba8b8-cef0-46ba-ab72-c90fba1cf1d0%3Adelegate-task%3Afdf387d1-85f4-4ed8-9598-c3fa1f1bc72d"),
      "task#1bc72d"
    );
    const mapped = mapT3ThreadToFloorAgent({ id: "th-x", projectId: "p", title: "Docs", status: "settled" }, undefined, 0);
    assert.equal(mapped.agent.state, "sleeping");
    assert.equal(mapUsageSummaryToQuotas({ buckets: [{ provider: "ollama", totals: { totalTokens: 1_000_000 } }] })[0].usedPct, 10);

    // If ws.send throws synchronously (e.g. closing mid-call), mutations return false without unhandled rejection
    const origSend = ws1.send.bind(ws1);
    ws1.send = () => {
      throw new Error("socket closing");
    };
    assert.equal(await tr.sendTerminalInput("th-1", "cargo test"), false);
    ws1.send = origSend;

    // Legacy fallback approval frame still works cleanly; missing threadId does not misroute
    events.length = 0;
    ws1.onmessage?.({ data: JSON.stringify({ type: "approval.requested", threadId: "CODEX-B", command: "cargo test" }) });
    ws1.onmessage?.({ data: JSON.stringify({ type: "terminal.data", data: "orphan" }) });
    assert.equal(events.filter((e) => e.type === "gate_added").length, 1);
    assert.equal(events.filter((e) => e.type === "pty_chunk").length, 0);

    // Simulate close -> timeout -> exponential backoff capped cleanly at 5 attempts!
    scheduledTimers.length = 0;
    ws1.onclose?.();
    const backoffDelays: number[] = [];
    for (let attempt = 0; attempt < 6; attempt++) {
      const retryTimer = scheduledTimers.find((t) => !t.cleared && t.delay !== 4500);
      if (!retryTimer) break;
      backoffDelays.push(retryTimer.delay);
      retryTimer.cleared = true;
      retryTimer.fn();
      await new Promise((r) => setImmediate(r));
      // Trigger the 4500ms connect timeout on the newly spawned socket
      const timeoutTimer = scheduledTimers.find((t) => !t.cleared && t.delay === 4500);
      assert.ok(timeoutTimer, `Attempt ${attempt + 1} should arm 4500ms connect timeout`);
      timeoutTimer!.cleared = true;
      timeoutTimer!.fn();
    }
    assert.equal(backoffDelays.length, 5, `Reconnect backoff must stop after 5 attempts, got ${backoffDelays.length}`);
    assert.deepEqual(backoffDelays, [3000, 6000, 12000, 24000, 30000]);
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).WebSocket = prevWS;
    globalThis.fetch = prevFetch;
  }
});

test("Vacant bullpen desks exist and real CSS/canvas contrast tokens meet WCAG AA >= 4.5:1", () => {
  const taken = new Set(INITIAL_AGENTS.map((a) => a.deskId).filter(Boolean));
  const vacant = DESKS.filter((d) => !taken.has(d.id));
  assert.equal(vacant.length, 2, "2 vacant bullpen desks should be ready for spawned agents");

  const rfsCss = fs.readFileSync(path.resolve("src/styles/rfs.css"), "utf8");
  const canvasTsx = fs.readFileSync(path.resolve("src/components/StudioFloorCanvas.tsx"), "utf8");

  const beaconFillMatches = [...rfsCss.matchAll(/--rfs-beacon-fill:\s*(#[0-9A-Fa-f]{6})/g)];
  assert.ok(beaconFillMatches.length >= 2, "rfs.css must define --rfs-beacon-fill for both dark and light themes");
  const sharedCss = fs.readFileSync(path.resolve("docs/assets/rfs.css"), "utf8");
  const beacon = sharedCss.match(/--rfs-beacon:\s*(#[0-9A-Fa-f]{6})/);
  const primary = [...rfsCss.matchAll(/\.rfs-btn:is\(\.rfs-btn-primary,[^{]+\{[^}]*background:\s*([^;]+);[^}]*color:\s*(#[0-9A-Fa-f]{6});/g)];
  assert.ok(beacon && primary.length === 2, "Check primary button colors in both default and hover states");
  const nameplateInkMatch = canvasTsx.match(/dc\.fillStyle\s*=\s*isSelected\s*\|\|\s*isAlert\s*\?\s*"(#[0-9A-Fa-f]{6})"/);
  assert.ok(nameplateInkMatch, "StudioFloorCanvas.tsx must define selected/alert nameplate ink color");

  const lum = (hex: string) => {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  for (const m of beaconFillMatches) {
    assert.ok(ratio("#FFFFFF", m[1]) >= 4.5, `--rfs-beacon-fill (${m[1]}) must meet AA >= 4.5:1`);
  }
  for (const [, fill, label] of primary) {
    const bg = fill === "var(--rfs-beacon)" ? beacon[1] : fill;
    assert.ok(ratio(label, bg) >= 4.5, `Primary label ${label} must meet AA on ${bg}`);
  }
  assert.ok(ratio(nameplateInkMatch[1], "#F06E2B") >= 4.5, `Selected nameplate ink (${nameplateInkMatch[1]}) on #F06E2B must meet AA >= 4.5:1`);
  assert.ok(ratio(nameplateInkMatch[1], "#FFC247") >= 4.5, `Alert nameplate ink (${nameplateInkMatch[1]}) on #FFC247 must meet AA >= 4.5:1`);
});

test("Director brain operates Kanban, Routing failover, Hive Memory, Approvals triage, PTYs, Diffs & MCP/Cron", () => {
  const snap = {
    agents: INITIAL_AGENTS,
    tasks: INITIAL_TASKS,
    gates: INITIAL_GATES,
    providers: INITIAL_PROVIDERS,
    tiers: INITIAL_TIERS,
    facts: INITIAL_FACTS,
    mcps: INITIAL_MCPS,
    automations: INITIAL_AUTOMATIONS
  };

  // 1. Create Kanban task
  const created = planDirectorTurn("add task: Audit mobile keyboard focus on 390px", snap);
  assert.ok(created.effects.some((e) => e.type === "add_task" && e.col === 0 && e.title.includes("Audit mobile keyboard focus")));

  // 2. Triage & auto-assign queued Kanban cards using live quota/429 failover
  const providers429 = INITIAL_PROVIDERS.map((p) => (p.id === "claude" ? { ...p, rateLimited: true } : p));
  const failover = resolveProviderForTier("t1", providers429, INITIAL_TIERS);
  assert.equal(failover.prov.id, "codex", "Tier 1 must fail over from 429 Claude to Codex");
  assert.equal(failover.failover, true);

  const triaged = planDirectorTurn("triage kanban", { ...snap, providers: providers429 });
  const movedIds = triaged.effects.filter((e) => e.type === "move_task" && e.col === 1).map((e) => e.taskId);
  assert.deepEqual(movedIds, ["tsk-1", "tsk-2"], "Director must move both queued Kanban cards into In Worktrees");
  assert.equal(triaged.effects.filter((e) => e.type === "dispatch_agent").length, 2, "Director must dispatch a turn for each assigned card");
  assert.ok(triaged.effects.some((e) => e.type === "pin_fact"), "Director must record triage summary in Hive Memory");

  // 3. Move task to Ready to Merge
  const completed = planDirectorTurn("mark tsk-3 ready to merge", snap);
  assert.ok(completed.effects.some((e) => e.type === "move_task" && e.taskId === "tsk-3" && e.col === 2));
  assert.ok(completed.effects.some((e) => e.type === "pin_fact" && e.text.includes("tsk-3")));

  // 4. Pin fact to Hive Memory
  const pinned = planDirectorTurn("pin fact: Always verify LX 512 contrast before release", snap);
  assert.ok(pinned.effects.some((e) => e.type === "pin_fact" && e.text.includes("LX 512 contrast")));

  // 5. Approval Inbox triage NEVER self-approves gates (human-in-the-loop invariant)
  const gateCheck = planDirectorTurn("approve pending gates", snap);
  assert.ok(gateCheck.replyText.includes("operator sign-off"), "Director must explain operator approval authority");
  assert.ok(gateCheck.effects.some((e) => e.type === "navigate" && e.page === "inbox"));
  assert.equal(gateCheck.effects.some((e) => e.type === "dispatch_agent"), false);

  // 6. MCP toggle & Cron automation run
  const mcpToggle = planDirectorTurn("enable chrome-devtools mcp", snap);
  assert.ok(mcpToggle.effects.some((e) => e.type === "toggle_mcp" && e.mcpId === "m-4" && e.enabled === true));
  const cronRun = planDirectorTurn("run nightly-brand-audit cron", snap);
  assert.ok(cronRun.effects.some((e) => e.type === "run_automation" && e.automationId === "au-1"));

  // 7. Terminal dispatch & Diffs review & Studio sitrep
  const ptyRun = planDirectorTurn("run cargo test on verifier", snap);
  assert.ok(ptyRun.effects.some((e) => e.type === "terminal_cmd" && e.agentId === "CODEX-B" && e.command === "cargo test"));
  const diffs = planDirectorTurn("review git diffs", snap);
  assert.ok(diffs.effects.some((e) => e.type === "navigate" && e.page === "diffs"));
  const sitrep = planDirectorTurn("studio status standup", snap);
  assert.ok(sitrep.effects.some((e) => e.type === "floor_action" && e.kind === "huddle"));
});

test("Workspace persistence round-trips tasks, facts, settings & attachments enforce size/count limits", async () => {
  const map = new Map<string, string>();
  const memStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    }
  };

  assert.equal(loadPersistedWorkspace(memStorage), null);
  const saved = savePersistedWorkspace(
    {
      tasks: INITIAL_TASKS,
      facts: INITIAL_FACTS,
      settings: { ...DEFAULT_SETTINGS, defaultWorldId: "bridge", soundCuesEnabled: true }
    },
    memStorage
  );
  assert.equal(saved, true);

  const loaded = loadPersistedWorkspace(memStorage);
  assert.ok(loaded);
  assert.equal(loaded!.tasks?.length, INITIAL_TASKS.length);
  assert.equal(loaded!.settings?.defaultWorldId, "bridge");
  assert.equal(loaded!.settings?.soundCuesEnabled, true);

  clearPersistedWorkspace(memStorage);
  assert.equal(loadPersistedWorkspace(memStorage), null);

  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(2 * 1024 * 1024), "2.0 MB");

  // Attachment helper enforces maxFiles and maxBytes cleanly
  const fSmall = { name: "screen.png", type: "image/png", size: 1200 } as unknown as File;
  const fHuge = { name: "huge.bin", type: "application/octet-stream", size: 10 * 1024 * 1024 } as unknown as File;
  const res = await readFilesAsAttachments([fSmall, fHuge, fSmall, fSmall], 2, 4, 4 * 1024 * 1024);
  assert.equal(res.attachments.length, 2, "Must stop at maxFiles=4 when existingCount=2");
  assert.ok(res.rejected.some((r) => r.includes("huge.bin")), "Must reject oversized file");
  assert.ok(res.rejected.some((r) => r.includes("max 4")), "Must reject files past max count");
});

test("Building Directory groups repo suites with distinct themes, live gates, elevator hitbox, and renders mini cutaways", () => {
  const summaries = buildRepoDirectorySummaries(INITIAL_AGENTS, INITIAL_GATES, INITIAL_TASKS);
  assert.equal(summaries.length, 2, "Initial demo workspace must produce 2 repo suites");
  assert.equal(summaries[0].repo, "stage-floor");
  assert.equal(summaries[0].theme.floorLabel, "F2");
  assert.equal(summaries[1].repo, "t3-mcp-hive");
  assert.equal(summaries[1].theme.floorLabel, "F3");
  assert.notEqual(summaries[0].theme.accent, summaries[1].theme.accent, "Distinct repos must get distinct suite accent colors");
  assert.ok(summaries[0].pendingGates.length >= 1, "stage-floor must attribute pending Verifier gate");
  assert.ok(summaries[0].openTasks >= 1, "stage-floor must count open Kanban tasks");

  const remaining = INITIAL_AGENTS.filter(a => a.repo !== "stage-floor" || a.id === "ORCH-01" || a.id === "FRONT-01");
  const afterRemoval = buildRepoDirectorySummaries(remaining, [], INITIAL_TASKS, {}, undefined, ["stage-floor"]);
  assert.deepEqual(afterRemoval.map(s => s.repo), ["t3-mcp-hive"], "HQ staff and tasks cannot recreate a deleted sandbox floor");
  assert.equal(buildRepoDirectorySummaries(INITIAL_AGENTS, [], [], {}, undefined, ["stage-floor"]).length, 2,
    "Adding an agent can reopen a removed sandbox floor");

  // Scales cleanly to additional repos (F4, F5, ...)
  const t4 = getRepoSuiteTheme("rfs-themes", 2);
  const t5 = getRepoSuiteTheme("netbird-ops", 3);
  assert.equal(t4.floorLabel, "F4");
  assert.equal(t5.floorLabel, "F5");
  assert.notEqual(t4.accent, t5.accent);

  // Custom floor display names override UI labels without mutating repo keys
  const renamedSummaries = buildRepoDirectorySummaries(INITIAL_AGENTS, INITIAL_GATES, INITIAL_TASKS, {
    "stage-floor": "Core Studio"
  });
  assert.equal(renamedSummaries[0].repo, "stage-floor");
  assert.equal(renamedSummaries[0].displayName, "Core Studio");
  assert.equal(renamedSummaries[1].displayName, "t3-mcp-hive");
  assert.equal(resolveFloorDisplayName(HQ_FLOOR_KEY, { [HQ_FLOOR_KEY]: "Main Lobby" }), "Main Lobby");
  assert.equal(resolveFloorDisplayName(HQ_FLOOR_KEY, {}), "Project floors");

  // Elevator Bay hitbox accurately targets bottom-right brushed-steel doors/mat
  assert.equal(isPointInElevator(398, 244), true, "Center of elevator landing mat must hit Elevator Bay");
  assert.equal(isPointInElevator(398, 256), true, "Center of brushed-steel elevator doors must hit Elevator Bay");
  assert.equal(isPointInElevator(68, 58), false, "Director desk must not trigger Elevator Bay");
  assert.equal(isPointInElevator(152, 169), false, "Bullpen desk must not trigger Elevator Bay");

  // Mini suite cutaway smoke test across Dark and Light worlds
  assert.equal(summaries[0].runningCount, 4, "stage-floor must count only typing agents as running (excluding gated)");
  assert.equal(summaries[0].gatedCount, 1, "stage-floor must report 1 gated agent separately");
  assert.equal(summaries[1].runningCount, 0);
  assert.equal(summaries[1].openTasks, 0);

  let draws = 0;
  const grad = { addColorStop: () => {} };
  const mockCtx = {
    imageSmoothingEnabled: false,
    fillStyle: "",
    strokeStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    lineWidth: 1,
    save: () => {},
    restore: () => {},
    scale: () => {},
    beginPath: () => {},
    rect: () => {},
    clip: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    fill: () => {
      draws++;
    },
    fillRect: () => {
      draws++;
    },
    strokeRect: () => {
      draws++;
    },
    fillText: () => {
      draws++;
    },
    createLinearGradient: () => grad,
    createRadialGradient: () => grad
  } as unknown as CanvasRenderingContext2D;
  drawMiniSuiteCutaway(mockCtx, 480, 272, "studio", false, summaries[0], 1.2);
  drawMiniSuiteCutaway(mockCtx, 480, 272, "bridge", true, summaries[1], 2.4);
  assert.ok(draws > 400, `Full-fidelity 480x272 cutaway renderer must draw real studio primitives, got ${draws}`);
});

test("stagefloor-hive SQLite FTS5 DB, Stdio MCP JSON-RPC, 4-CLI configs, and local HTTP API work end-to-end", async () => {
  const hive = openHiveDb(":memory:");
  try {
    // 1. MCP initialize & tools/list
    const initRes = handleMcpMessage(hive, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } });
    assert.equal(initRes?.result?.serverInfo?.name, "stagefloor-hive");
    const listRes = handleMcpMessage(hive, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    assert.equal(listRes?.result?.tools?.length, HIVE_MCP_TOOLS.length);
    assert.ok(HIVE_MCP_TOOLS.length >= 14);

    // 2. Hive Memory Blackboard FTS5 (including hyphenated repo names & delete trigger sync)
    const pinRes = handleMcpMessage(hive, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "pin_fact", arguments: { author: "ORCH-01", repo: "t3-mcp-hive", text: "Enforce RFC 7636 PKCE verifier bounds in t3-mcp-hive" } }
    });
    assert.equal(pinRes?.result?.isError, false);
    const searchRes = handleMcpMessage(hive, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "search_facts", arguments: { query: "t3-mcp-hive PKCE" } }
    });
    const hits = JSON.parse(searchRes!.result!.content[0].text) as Array<{ id: string; text: string }>;
    assert.equal(hits.length, 1);
    assert.ok(hits[0].text.includes("RFC 7636"));

    // 3. Tasks Kanban create -> claim -> advance
    const mkTask = handleMcpMessage(hive, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "create_task", arguments: { title: "Audit LX 512 contrast", repo: "stage-floor", priority: "p0" } }
    });
    const createdTask = JSON.parse(mkTask!.result!.content[0].text) as { id: string; col: number };
    assert.equal(createdTask.col, 0);
    const claimed = JSON.parse(
      handleMcpMessage(hive, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "claim_task", arguments: { id: createdTask.id, agentId: "GEMINI-C" } }
      })!.result!.content[0].text
    ) as { col: number; agentId: string };
    assert.equal(claimed.col, 1);
    assert.equal(claimed.agentId, "GEMINI-C");
    const advanced = JSON.parse(
      handleMcpMessage(hive, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "advance_task", arguments: { id: createdTask.id } }
      })!.result!.content[0].text
    ) as { col: number; tag: string };
    assert.equal(advanced.col, 2);
    assert.equal(advanced.tag, "ready");

    // 4. Cross-Agent Handoffs & Status Reports
    handleMcpMessage(hive, {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "report_status", arguments: { agentId: "CLAUDE-A", repo: "stage-floor", summary: "PKCE refactor green" } }
    });
    const inbox = JSON.parse(
      handleMcpMessage(hive, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "read_inbox", arguments: { toAgent: "ORCH-01" } }
      })!.result!.content[0].text
    ) as Array<{ fromAgent: string; summary: string }>;
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].fromAgent, "CLAUDE-A");

    // 5. Cron Run Logs
    handleMcpMessage(hive, {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "record_cron_run", arguments: { automationId: "au-1", name: "Nightly Brand Audit", route: "LOCAL-D", outcome: "ok", summary: "0 oklch" } }
    });
    const runs = JSON.parse(
      handleMcpMessage(hive, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: { name: "get_recent_runs", arguments: {} }
      })!.result!.content[0].text
    ) as Array<{ name: string; outcome: string }>;
    assert.equal(runs.length, 1);
    assert.equal(runs[0].outcome, "ok");

    // 6. All 4 CLI registration snippets generated cleanly
    const cfgs = buildCliRegistrationConfigs("C:/stage-floor/server/hive-mcp/index.mjs", "/tmp/stage-floor-test/hive.db");
    assert.deepEqual(
      cfgs.map((c) => c.id),
      ["claude-code", "codex-cli", "antigravity-gemini", "opencode"]
    );
    assert.ok(cfgs.every((c) => c.snippet.includes("stagefloor-hive") && c.snippet.includes("index.mjs")));

    // 7. Local HTTP API ephemeral port roundtrip
    const httpSrv = createHiveHttpServer(hive, {
      entryScriptPath: "C:/stage-floor/server/hive-mcp/index.mjs",
      host: "127.0.0.1",
      port: 0
    });
    const { url } = await httpSrv.listen();
    try {
      const health = (await (await fetch(`${url}/api/hive/health`)).json()) as { ok: boolean; counts: { facts: number; tasks: number } };
      assert.equal(health.ok, true);
      assert.equal(health.counts.facts, 1);
      assert.equal(health.counts.tasks, 1);

      const searchHttp = (await (await fetch(`${url}/api/hive/facts?q=PKCE`)).json()) as { facts: Array<{ text: string }> };
      assert.equal(searchHttp.facts.length, 1);

      const cfgsHttp = (await (await fetch(`${url}/api/hive/configs`)).json()) as { configs: Array<{ id: string }> };
      assert.equal(cfgsHttp.configs.length, 4);

      const savedRules = (await (
        await fetch(`${url}/api/hive/rules/stage-floor`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rules: "# stage-floor rules\n- Verify tests before Ready." })
        })
      ).json()) as { repo: string; rules: string };
      assert.equal(savedRules.repo, "stage-floor");
      assert.match(savedRules.rules, /Verify tests/);

      const snapHttp = (await (await fetch(`${url}/api/hive/snapshot`)).json()) as {
        projectRules?: Record<string, string>;
      };
      assert.match(snapHttp.projectRules?.["stage-floor"] ?? "", /Verify tests/);
    } finally {
      await httpSrv.close();
    }
  } finally {
    hive.close();
  }
});

test("In-app RfsSelect replaces all native selects and default agent supervision is hands-off (full-access)", () => {
  // 1. Verify 0 native <select> tags remain in src/
  const walkTsx = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsx(full));
      else if (entry.name.endsWith(".tsx")) out.push(full);
    }
    return out;
  };
  for (const file of walkTsx(path.resolve("src"))) {
    const src = fs.readFileSync(file, "utf8");
    assert.equal(/<select\b/i.test(src), false, `Native <select> must not exist in ${file}`);
  }

  // 2. Verify hands-off default across settings, demo crew, and legacy migration
  assert.equal(DEFAULT_SETTINGS.defaultPermissionMode, "full-access");
  assert.ok(INITIAL_AGENTS.every((a) => a.permissionMode === "full-access"), "All default crew agents must start hands-off");

  const mem = new Map<string, string>();
  const mockStore = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k)
  };
  // Legacy untouched v1 workspace migrates "supervised" -> "full-access" once
  mem.set(
    "stage-floor:workspace:v1",
    JSON.stringify({ version: 1, settings: { ...DEFAULT_SETTINGS, defaultPermissionMode: "supervised", supervisionDefaultV2: undefined } })
  );
  const migrated = loadPersistedWorkspace(mockStore);
  assert.equal(migrated?.settings?.defaultPermissionMode, "full-access");
  assert.equal(migrated?.settings?.supervisionDefaultV2, true);

  // Explicit user choice after v2 migration is preserved
  savePersistedWorkspace({ settings: { ...DEFAULT_SETTINGS, defaultPermissionMode: "supervised", supervisionDefaultV2: true } }, mockStore);
  const preserved = loadPersistedWorkspace(mockStore);
  assert.equal(preserved?.settings?.defaultPermissionMode, "supervised");
});

test("Hybrid Floor Scaling: 6 Bullpen + 6 War-Room seats (12 visible), Auto Wings (13+), active-first priority & Hide Settled", () => {
  assert.equal(FLOOR_WING_CAPACITY, 12);
  assert.equal(WAR_ROOM_SEATS.length, 6);

  // 1. Every War-Room seat exits cleanly onto a walkable A* cell reachable from the bullpen
  const grid = buildCollisionGrid();
  for (const seat of WAR_ROOM_SEATS) {
    const pathFromBullpen = findAStar(grid, 112, 188, seat.exitX, seat.exitY);
    assert.ok(pathFromBullpen.length > 0, `War-Room seat ${seat.id} exit (${seat.exitX},${seat.exitY}) must be A*-reachable`);
    assert.equal(grid[Math.floor(seat.exitY / CELL)][Math.floor(seat.exitX / CELL)], 0, `War-Room seat ${seat.id} exit must be walkable`);
  }

  // 2. Live adapter maps slot 6 (7th agent) to Conference War-Room seat 1 instead of stacking onto Desk 0
  const seventh = mapT3ThreadToFloorAgent({ id: "th-7", projectId: "p", title: "Seventh", status: "running" }, undefined, 6);
  assert.equal(seventh.agent.seatType, "war-room");
  assert.equal(seventh.agent.deskId, WAR_ROOM_SEATS[0].id);

  // 3. Build 15 agents on one repo (plus Director anchor): 4 sleeping, 5 idle, 4 typing, 2 gated (placed at end of array!)
  const template = INITIAL_AGENTS[1];
  const director = INITIAL_AGENTS[0];
  const states: Array<"sleeping" | "idle" | "typing" | "alert"> = [
    "sleeping", "sleeping", "sleeping", "sleeping",
    "idle", "idle", "idle", "idle", "idle",
    "typing", "typing", "typing", "typing",
    "alert", "alert"
  ];
  const crowd = states.map((st, idx) => ({
    ...template,
    id: `AG-${idx + 1}`,
    num: idx + 2,
    name: `Agent ${idx + 1}`,
    repo: "stage-floor",
    state: st,
    seatType: "bullpen" as const,
    deskId: undefined
  }));
  const gates = [
    { id: "g-14", agentId: "AG-14", agentName: "Agent 14", worktree: "wt/a", scope: "s", title: "t", command: "c", age: "1m", status: "pending" as const },
    { id: "g-15", agentId: "AG-15", agentName: "Agent 15", worktree: "wt/b", scope: "s", title: "t", command: "c", age: "1m", status: "pending" as const }
  ];

  // Wing A (index 0): Director + 6 Bullpen (2 alert + 4 typing!) + 6 War-Room (5 idle + 1 sleeping)
  const wingA = computeFloorWingLayout([director, ...crowd], gates, { activeWing: 0 });
  assert.equal(wingA.totalWings, 2);
  assert.equal(wingA.wings[0].label, "Wing A");
  assert.equal(wingA.wings[0].count, 12);
  assert.equal(wingA.wings[0].warRoomCount, 6);
  assert.equal(wingA.wings[0].gatedCount, 2);
  assert.equal(wingA.wings[1].label, "Wing B");
  assert.equal(wingA.wings[1].count, 3);
  assert.equal(wingA.wings[1].warRoomCount, 0);

  const bullpenA = wingA.visibleAgents.filter((a) => a.seatType === "bullpen");
  const warRoomA = wingA.visibleAgents.filter((a) => a.seatType === "war-room");
  assert.equal(bullpenA.length, 6);
  assert.equal(warRoomA.length, 6);
  assert.equal(new Set(bullpenA.map((a) => a.deskId)).size, 6, "All 6 bullpen desks must be unique");
  assert.equal(new Set(warRoomA.map((a) => a.deskId)).size, 6, "All 6 War-Room seats must be unique");
  assert.ok(bullpenA.some((a) => a.id === "AG-14") && bullpenA.some((a) => a.id === "AG-15"), "Gated agents must be promoted to Wing A Bullpen");
  assert.ok(bullpenA.every((a) => a.state === "alert" || a.state === "typing"), "Active-first seating must place alert + typing ahead of idle/sleeping");

  // Wing B (index 1): 3 remaining sleeping agents seated cleanly in Wing B Bullpen, no duplicate Director anchor
  const wingB = computeFloorWingLayout([director, ...crowd], gates, { activeWing: 1 });
  assert.equal(wingB.activeWing, 1);
  assert.equal(wingB.visibleAgents.some((a) => a.id === "ORCH-01"), false);
  assert.equal(wingB.visibleAgents.length, 3);
  assert.ok(wingB.visibleAgents.every((a) => a.seatType === "bullpen"));

  // Hide Settled removes all 4 non-gated sleeping agents -> collapses cleanly to 1 Wing (11 crew: 6 Bullpen + 5 War-Room)
  const filtered = computeFloorWingLayout([director, ...crowd], gates, { hideSettled: true, activeWing: 0 });
  assert.equal(filtered.totalSettledCount, 4);
  assert.equal(filtered.hiddenSettledCount, 4);
  assert.equal(filtered.totalWings, 1);
  assert.equal(filtered.warRoomCount, 5);
});

test("Public portability: zero personal IPs/hostnames in defaults, clean repo defaults, and configurable Hive URL", () => {
  // 1. Default profiles contain only universal Sandbox + Local Host (zero personal OMEN/10.10.14.x leaks)
  assert.equal(DEFAULT_SERVER_PROFILES.length, 2);
  for (const prof of DEFAULT_SERVER_PROFILES) {
    assert.equal(/omen|10\.10\.14\./i.test(`${prof.label} ${prof.url}`), false, `Personal host leaked: ${prof.label}`);
  }
  assert.deepEqual(DEFAULT_SETTINGS.repoDefaultProviders, {});

  // 2. Configurable Hive URL normalization & active URL state
  assert.equal(normalizeHiveUrl(""), DEFAULT_HIVE_URL);
  assert.equal(normalizeHiveUrl("100.64.0.10:3774/"), "http://100.64.0.10:3774");
  assert.equal(normalizeHiveUrl("https://hive.example.test///"), "https://hive.example.test");
  assert.equal(setActiveHiveUrl("http://100.64.0.10:3774/"), "http://100.64.0.10:3774");
  assert.equal(getActiveHiveUrl(), "http://100.64.0.10:3774");
  setActiveHiveUrl("");
  assert.equal(getActiveHiveUrl(), DEFAULT_HIVE_URL);
});

test("Hive SQLite FTS5 upsert & HTTP API hardening: CORS, Host guard, CSRF, malformed URL, 413, UTF-8, data_version", async () => {
  const hive = openHiveDb(":memory:");
  try {
    // 1. pinFact upsert with same id updates FTS5 cleanly without leaving ghost hits on old text
    hive.pinFact({ id: "fact-upsert-1", author: "CLAUDE-A", repo: "stage-floor", text: "AlphaGhostToken legacy policy" });
    hive.pinFact({ id: "fact-upsert-1", author: "CLAUDE-A", repo: "stage-floor", text: "BetaUpdatedToken current policy" });
    assert.equal(hive.searchFacts("AlphaGhostToken", { repo: "stage-floor" }).length, 0, "FTS5 upsert must not retain old ghost text");
    assert.equal(hive.searchFacts("BetaUpdatedToken", { repo: "stage-floor" }).length, 1);
    // Every change gets a larger number, also within one millisecond, and the list and the search agree on it.
    const changes = Array.from({ length: 50 }, (_, i) => {
      hive.pinFact({ id: "fact-upsert-1", author: "CLAUDE-A", repo: "stage-floor", text: "BetaUpdatedToken number " + i });
      return hive.listFacts({ repo: "stage-floor" })[0].updatedAt;
    });
    assert(changes.every((at, i) => i === 0 || at > changes[i - 1]));
    assert.equal(hive.searchFacts("BetaUpdatedToken", { repo: "stage-floor" })[0].updatedAt, changes.at(-1));
    hive.deleteFact("fact-upsert-1");
    assert.equal(hive.searchFacts("BetaUpdatedToken", { repo: "stage-floor" }).length, 0);

    // 2. LIKE fallback on special FTS5 syntax honors repo filter
    hive.pinFact({ id: "fact-r1", author: "A", repo: "repo-alpha", text: 'special "syntax" marker' });
    hive.pinFact({ id: "fact-r2", author: "A", repo: "repo-beta", text: 'special "syntax" marker' });
    const repoScoped = hive.searchFacts('special "syntax', { repo: "repo-alpha" });
    assert.equal(repoScoped.length, 1);
    assert.equal(repoScoped[0].repo, "repo-alpha");

    // 3. Invalid task col throws clean error instead of SQLite constraint failure on NaN
    assert.equal(hive.createTask({ id: "t-col-1", title: "Col check", col: 0, repo: "stage-floor" }).archived, false);
    assert.equal(hive.createTask({ id: "t-archived-1", title: "Archived before it was sent", archived: true }).archived, true);
    assert.throws(() => hive.updateTask("t-col-1", { col: "not-a-number" as unknown as number }), /Invalid task col/);
    assert.ok(typeof hive.getDataVersion() === "number");

    // 4. HTTP API security & crash hardening
    const srv = createHiveHttpServer(hive, { host: "127.0.0.1", port: 0, authToken: "secret-hive-tok" });
    const { url } = await srv.listen();
    const { hostname, port } = new URL(url);
    const rawReq = (opts: { method?: string; path: string; headers?: Record<string, string>; body?: string | Buffer }) =>
      new Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
        const req = http.request(
          {
            host: hostname,
            port: Number(port),
            method: opts.method ?? "GET",
            path: opts.path,
            headers: opts.headers
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
          }
        );
        req.on("error", reject);
        if (opts.body !== undefined) req.write(opts.body);
        req.end();
      });

    try {
      // Disallowed Origin -> 403 and never wildcard CORS
      const evilOrigin = await rawReq({ path: "/api/hive/health", headers: { Origin: "https://evil.example" } });
      assert.equal(evilOrigin.status, 403);
      assert.notEqual(evilOrigin.headers["access-control-allow-origin"], "*");

      // Disallowed Host (DNS rebinding) -> 403
      const evilHost = await rawReq({ path: "/api/hive/health", headers: { Host: "attacker.example:3774" } });
      assert.equal(evilHost.status, 403);

      // Missing bearer token when authToken is configured -> 401
      const noAuth = await rawReq({ path: "/api/hive/health", headers: { Origin: "http://127.0.0.1:5174" } });
      assert.equal(noAuth.status, 401);

      const authHeaders = {
        Origin: "http://127.0.0.1:5174",
        Authorization: "Bearer secret-hive-tok"
      };

      // Authorized localhost Origin -> 200 with echoed Origin (not *)
      const okHealth = await rawReq({ path: "/api/hive/health", headers: authHeaders });
      assert.equal(okHealth.status, 200);
      assert.equal(okHealth.headers["access-control-allow-origin"], "http://127.0.0.1:5174");

      // text/plain POST -> 415 Unsupported Media Type (blocks simple-request CSRF)
      const csrfPost = await rawReq({
        method: "POST",
        path: "/api/hive/facts",
        headers: { ...authHeaders, "Content-Type": "text/plain" },
        body: JSON.stringify({ text: "csrf attempt" })
      });
      assert.equal(csrfPost.status, 415);

      // Malformed req.url -> 400 (does not crash server)
      const badUrl = await rawReq({ path: "//[bad-url", headers: authHeaders });
      assert.equal(badUrl.status, 400);

      // Multi-byte UTF-8 JSON body roundtrips cleanly
      const utf8Res = await rawReq({
        method: "POST",
        path: "/api/hive/facts",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: Buffer.from(JSON.stringify({ author: "ORCH-01", repo: "stage-floor", text: "UTF-8 check: café 日本語" }), "utf8")
      });
      assert.equal(utf8Res.status, 201);
      assert.ok(utf8Res.body.includes("日本語"));

      // Invalid PATCH col -> 400
      const badPatch = await rawReq({
        method: "PATCH",
        path: "/api/hive/tasks/t-col-1",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ col: "bad" })
      });
      assert.equal(badPatch.status, 400);

      // >1 MiB body -> clean HTTP 413
      const huge = Buffer.alloc(1_100_000, 0x61);
      const tooLarge = await rawReq({
        method: "POST",
        path: "/api/hive/facts",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: huge
      });
      assert.equal(tooLarge.status, 413);
    } finally {
      await srv.close();
    }
  } finally {
    hive.close();
  }
});

test("T3CodeTransport lifecycle hardening: disconnect race, auth fail-closed, Exit re-attach, attachments, empty catalog & repo strictness", async () => {
  const createdSockets: Array<{
    url: string;
    readyState: number;
    sent: string[];
    closed: boolean;
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    onclose?: () => void;
    onerror?: () => void;
    send: (raw: string) => void;
    close: () => void;
  }> = [];

  class MockWS {
    static OPEN = 1;
    static CLOSED = 3;
    url: string;
    readyState = 1;
    sent: string[] = [];
    closed = false;
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    onclose?: () => void;
    onerror?: () => void;
    constructor(url: string) {
      this.url = url;
      createdSockets.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      this.sent.push(raw);
    }
    close() {
      this.closed = true;
      this.readyState = 3;
    }
  }

  const prevWS = (globalThis as Record<string, unknown>).WebSocket;
  const prevFetch = globalThis.fetch;
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).WebSocket = MockWS;
  (globalThis as Record<string, unknown>).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  };

  try {
    // 1. disconnect() during async wsTicket fetch aborts cleanly with 0 WebSockets opened
    let resolveTicket!: (r: Response) => void;
    globalThis.fetch = (() => new Promise<Response>((r) => { resolveTicket = r; })) as typeof fetch;
    const tRace = new T3CodeTransport();
    const pending = tRace.connect("ws://127.0.0.1:3773/ws", "tok-race");
    tRace.disconnect();
    resolveTicket({ ok: true, status: 200, json: async () => ({ ticket: "late-ticket" }) } as Response);
    await assert.rejects(pending, /aborted|disconnected/i);
    assert.equal(createdSockets.length, 0, "disconnect() during async ticket exchange must open 0 WebSockets");

    // 2. Supplied token whose bearer & pairing exchanges both fail must fail closed (0 WebSockets opened)
    globalThis.fetch = (async () => ({ ok: false, status: 401 }) as Response) as typeof fetch;
    const tAuth = new T3CodeTransport();
    await assert.rejects(tAuth.connect("ws://127.0.0.1:3773/ws", "bad-token-123"), /Authentication failed/i);
    assert.equal(createdSockets.length, 0, "Failed token exchange must not silently fall back to unauthenticated /ws");

    // 3. Connected session: empty catalog emit, strict repo lookup, Exit re-attach, attachments forwarding, and non-colliding desk slots
    globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => ({ ticket: "tk-ok" }) }) as Response) as typeof fetch;
    const tLive = new T3CodeTransport();
    const events: Array<{ type: string; [k: string]: unknown }> = [];
    tLive.onEvent((ev) => events.push(ev as { type: string; [k: string]: unknown }));
    await tLive.connect("ws://127.0.0.1:3773/ws", "good-tok");
    const ws = createdSockets[createdSockets.length - 1];

    // Find RPC request ids from sent frames
    const sentFrames = () => ws.sent.map((s) => JSON.parse(s));
    const configReq = sentFrames().find((f) => f.tag === "server.getConfig");
    const shellReq = sentFrames().find((f) => f.tag === "orchestration.subscribeShell");
    const schedReq = sentFrames().find((f) => f.tag === "scheduledTasks.subscribe");
    assert.ok(configReq && shellReq && schedReq);

    // Emit server.getConfig with 0 enabled providers -> catalog_updated still emitted with []
    ws.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: configReq.id,
        exit: { _tag: "Success", value: { providers: [] } }
      })
    });
    const emptyCat = events.find((e) => e.type === "catalog_updated");
    assert.ok(emptyCat, "catalog_updated must emit even when 0 providers are enabled");
    assert.deepEqual(emptyCat.providers, []);

    // Scheduled tasks arrive BEFORE subscribeShell snapshot -> re-mapped once snapshot arrives
    ws.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: schedReq.id,
        values: [
          {
            tasks: [{ id: "sc-1", title: "Audit", enabled: true, projectId: "proj-1", prompt: "audit", schedule: { type: "interval", everyMs: 3600000 } }]
          }
        ]
      })
    });
    ws.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [{ id: "proj-1", title: "stage-floor", workspaceRoot: "/work/stage-floor" }],
              threads: [
                { id: "th-1", projectId: "proj-1", title: "One", status: "running" },
                { id: "th-2", projectId: "proj-1", title: "Two", status: "running" }
              ]
            }
          }
        ]
      })
    });
    const schedEvs = events.filter((e) => e.type === "scheduled_tasks_updated");
    assert.equal((schedEvs[schedEvs.length - 1].tasks as Array<{ repo?: string }>)[0]?.repo, "stage-floor");

    // Removing th-1 then adding th-3 must NOT collide with th-2's deskId
    ws.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          { kind: "thread.removed", threadId: "th-1" },
          { kind: "thread.updated", thread: { id: "th-3", projectId: "proj-1", title: "Three", status: "running" } }
        ]
      })
    });
    const lastSnap = events.filter((e) => e.type === "shell_snapshot").pop() as { agents: Array<{ id: string; deskId?: string }> };
    assert.equal(new Set(lastSnap.agents.map((a) => a.deskId)).size, lastSnap.agents.length, "Desk IDs must remain unique after remove+add");

    // createThread rejects unknown explicit repo rather than silently falling back to projects[0]
    const badCreate = await tLive.createThread({ repo: "nonexistent-repo", title: "Oops" });
    assert.equal(badCreate, false);

    // sendTurn forwards attachments on message.dispatch
    ws.sent.length = 0;
    const sentOk = await tLive.sendTurn("th-2", "Inspect capture", {
      attachments: [
        { id: "att-1", name: "shot.png", mime: "image/png", sizeBytes: 120, kind: "image", dataUrl: "data:image/png;base64,AA==" }
      ]
    });
    assert.equal(sentOk, true);
    const dispatchFrame = sentFrames().find((f) => f.tag === "orchestration.dispatchCommand");
    assert.ok(dispatchFrame, "Expected orchestration.dispatchCommand");
    assert.equal(dispatchFrame.payload.attachments.length, 1);
    assert.equal(dispatchFrame.payload.attachments[0].name, "shot.png");

    // terminal.attach Exit cleans up attachedThreadIds so subsequent re-attach sends a new request
    ws.sent.length = 0;
    tLive.attachTerminal("th-2");
    const attach1 = sentFrames().find((f) => f.tag === "terminal.attach");
    assert.ok(attach1);
    ws.onmessage?.({
      data: JSON.stringify({ _tag: "Exit", requestId: attach1.id, exit: { _tag: "Success", value: {} } })
    });
    ws.sent.length = 0;
    tLive.attachTerminal("th-2");
    const attach2 = sentFrames().find((f) => f.tag === "terminal.attach");
    assert.ok(attach2, "Re-attaching after terminal.attach Exit must issue a fresh request");

    tLive.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = prevWS;
    globalThis.fetch = prevFetch;
    (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test("Persistence hardening, Director empty-provider resilience, War-Room seat affinity & WCAG AA suite/subtle contrast", () => {
  // 1. persistence.ts round-trips projectRules & survives hostile/corrupt JSON elements
  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k)
  };
  savePersistedWorkspace({ projectRules: { "stage-floor": "# Keep diffs small" } }, store);
  const loaded = loadPersistedWorkspace(store);
  assert.equal(loaded?.projectRules?.["stage-floor"], "# Keep diffs small");

  mem.set(
    "stage-floor:workspace:v1",
    JSON.stringify({
      version: 1,
      tasks: [null, { id: "t1", title: "Valid", col: 99, repo: "r", tag: "x", priority: "p1" }],
      facts: [42, { id: "f1", author: "ORCH-01", text: "Valid fact", timestamp: "12:00" }],
      providers: [null],
      settings: { hiveUrl: 12345, serverProfiles: [null, { id: "p1", label: "Host", url: "ws://127.0.0.1:3773/ws" }] }
    })
  );
  const sanitized = loadPersistedWorkspace(store);
  assert.equal(sanitized?.tasks?.length, 1);
  assert.equal(sanitized?.tasks?.[0].col, 2);
  assert.equal(sanitized?.facts?.length, 1);
  assert.equal(sanitized?.settings?.hiveUrl, undefined);
  assert.equal(normalizeHiveUrl(12345 as unknown as string), DEFAULT_HIVE_URL);

  // 2. director-brain handles providers: [] cleanly & diff summary uses live agents (no hardcoded CLAUDE-A)
  const fallbackProv = resolveProviderForTier("architect", [], INITIAL_TIERS);
  assert.equal(fallbackProv.prov.name, "No Provider Configured");
  const plan = planDirectorTurn("inspect diffs", {
    agents: [
      { ...INITIAL_AGENTS[1], id: "LIVE-1", name: "Worker Alpha", worktree: "wt/live-feature", repo: "my-app", state: "typing" }
    ],
    tasks: [],
    gates: [],
    providers: [],
    tiers: INITIAL_TIERS,
    facts: [],
    mcps: INITIAL_MCPS,
    automations: INITIAL_AUTOMATIONS
  });
  assert.ok(plan.replyText.includes("Worker Alpha"));
  assert.equal(plan.replyText.includes("CLAUDE-A (wt/auth-pkce)"), false);

  // 3. War-Room seat affinity preserves seat across idle/typing transitions & wing labels past 26 work
  const template = INITIAL_AGENTS[1];
  const crowd = Array.from({ length: 12 }, (_, idx) => ({
    ...template,
    id: `WR-${idx + 1}`,
    num: idx + 1,
    name: `Crew ${idx + 1}`,
    repo: "stage-floor",
    state: (idx < 6 ? "typing" : "idle") as "typing" | "idle",
    seatType: (idx < 6 ? "bullpen" : "war-room") as "bullpen" | "war-room",
    deskId: idx < 6 ? DESKS[idx].id : WAR_ROOM_SEATS[idx - 6].id
  }));
  const layout1 = computeFloorWingLayout(crowd, [], { activeWing: 0 });
  const pinnedSeat = layout1.visibleAgents.find((a) => a.id === "WR-9")?.deskId;
  assert.equal(pinnedSeat, WAR_ROOM_SEATS[2].id);

  // 4. WCAG AA contrast (>= 4.5:1) for --rfs-subtle in LX 263 Dark and all 5 --rfs-suite-0..4 tokens in Dark & Light
  const rfsCss = fs.readFileSync(path.resolve("src/styles/rfs.css"), "utf8");
  const darkBlock = rfsCss.slice(rfsCss.indexOf(":root {"), rfsCss.indexOf("[data-rfs-theme=\"light\"]"));
  const lightBlock = rfsCss.slice(rfsCss.indexOf("[data-rfs-theme=\"light\"]"));
  const hexToLum = (hex: string): number => {
    const clean = hex.replace("#", "");
    const rgb = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
    const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const contrast = (a: string, b: string): number => {
    const la = hexToLum(a);
    const lb = hexToLum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const readVar = (css: string, name: string): string => {
    const m = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
    assert.ok(m, `Missing CSS variable ${name}`);
    return m[1];
  };
  const darkSubtle = readVar(darkBlock, "--rfs-subtle");
  assert.ok(contrast(darkSubtle, "#111115") >= 4.5, `Dark --rfs-subtle (${darkSubtle}) must meet WCAG AA on #111115`);
  for (let i = 0; i < 5; i++) {
    const darkInk = readVar(darkBlock, `--rfs-suite-${i}`);
    const lightInk = readVar(lightBlock, `--rfs-suite-${i}`);
    assert.ok(contrast(darkInk, "#111115") >= 4.5, `Dark --rfs-suite-${i} (${darkInk}) must meet WCAG AA`);
    assert.ok(contrast(lightInk, "#FFFFFF") >= 4.5, `Light --rfs-suite-${i} (${lightInk}) must meet WCAG AA on #FFFFFF`);
    assert.ok(contrast(lightInk, "#F2F5F9") >= 4.5, `Light --rfs-suite-${i} (${lightInk}) must meet WCAG AA on #F2F5F9`);
  }
});

test("Portrait headshot crop framing, architectural windows (4 phases x Dark/Light), and customAppearances persistence", () => {
  // 1. Tight headshot crop (14x13) covers full hair/head/headset for every hairstyle with zero horizontal clip
  assert.equal(PORTRAIT_CROP.sx, 1);
  assert.equal(PORTRAIT_CROP.sy, 1);
  assert.equal(PORTRAIT_CROP.sw, 14);
  assert.equal(PORTRAIT_CROP.sh, 13);

  const hairStyles = ["part", "bob", "curly", "pony", "cap", "messy"] as const;
  for (const hairStyle of hairStyles) {
    let minX = 999;
    let maxX = -999;
    let minY = 999;
    const mockCtx = {
      fillStyle: "",
      fillRect(x: number, y: number, w: number, h: number) {
        // Ignore non-head torso rows below y=13
        if (y >= 14) return;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x + w - 1);
        minY = Math.min(minY, y);
        void h;
      }
    } as unknown as CanvasRenderingContext2D;

    drawTallCrewSprite(mockCtx, {
      x: 8,
      y: 12,
      dir: "down",
      state: "idle",
      seated: true,
      seed: 0,
      appearance: { ...INITIAL_AGENTS[0].appearance, hairStyle, glasses: true, headset: true },
      tSec: 0.5
    });
    assert.ok(minX >= PORTRAIT_CROP.sx, `${hairStyle} left pixel (${minX}) must stay inside PORTRAIT_CROP.sx`);
    assert.ok(maxX <= PORTRAIT_CROP.sx + PORTRAIT_CROP.sw - 1, `${hairStyle} right pixel (${maxX}) must stay inside PORTRAIT_CROP`);
    assert.ok(minY >= PORTRAIT_CROP.sy, `${hairStyle} top pixel (${minY}) must stay inside PORTRAIT_CROP.sy`);
  }

  // 2. Architectural windows render across ALL 4 worlds x 4 time phases x Dark/Light with strict Y>=14 wall-face bounds, unobstructed moon/sky, and exact room clip rects
  for (const worldId of ["studio", "bridge", "loft", "bunker"] as const) {
    for (const isLight of [false, true]) {
      const p = getWorldPalette(worldId, isLight);
      for (const hour of [7, 13, 18, 22]) {
        const sky = getStudioSkyStops(hour, isLight, "#F06E2B");
        assert.ok(sky.top && sky.mid && sky.horizon && sky.glow);
        let verticalGradCount = 0;
        const clipCalls: Array<[number, number, number, number]> = [];
        const fillCalls: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
        const ctx = {
          fillStyle: "",
          save() {},
          restore() {},
          beginPath() {},
          rect(x: number, y: number, w: number, h: number) {
            clipCalls.push([x, y, w, h]);
          },
          clip() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          fill() {},
          fillRect(x: number, y: number, w: number, h: number) {
            fillCalls.push({ x, y, w, h, fill: typeof this.fillStyle === "string" ? this.fillStyle : "" });
          },
          createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
            if (x0 === x1 && y1 > y0) verticalGradCount++;
            return { addColorStop() {} };
          }
        } as unknown as CanvasRenderingContext2D;

        const confWin = { x: 214, w: 40, bays: 2, roomMinX: 142, roomMaxX: 328, kind: "studio" as const };
        const srvWin = { x: 356, w: 66, bays: 3, roomMinX: 338, roomMaxX: 468, kind: "server" as const };
        drawArchitecturalWindow(ctx, confWin, sky, p, 1);
        drawArchitecturalWindow(ctx, srvWin, sky, p, 3);

        assert.ok(verticalGradCount >= 4, `Expected vertical sky + light-shaft gradients at world=${worldId} hour=${hour} isLight=${isLight}`);
        // Strict wall-face containment: zero fills above y=14 (never bleed onto north wallCap y=9..12 or cap border y=13)
        for (const call of fillCalls) {
          assert.ok(call.y >= 14, `Window fill at y=${call.y} bled onto north wallCap (world=${worldId}, isLight=${isLight})`);
        }
        // Strict room-bound floor shaft clip rects
        assert.deepEqual(clipCalls, [
          [confWin.roomMinX, 36, confWin.roomMaxX - confWin.roomMinX, 28],
          [srvWin.roomMinX, 36, srvWin.roomMaxX - srvWin.roomMinX, 28]
        ]);
        // Night crescent moon in center conference window must sit strictly below horizontal transom (y=19)
        if (sky.isNight) {
          const moonFills = fillCalls.filter((f) => f.fill === "#F4F7FC");
          assert.ok(moonFills.length >= 3, "Expected night crescent moon pixels in center conference window");
          for (const mf of moonFills) {
            assert.ok(mf.y >= 20, `Crescent moon fill at y=${mf.y} must stay below transom y=19`);
          }
        }
      }
    }
  }

  // 3. drawTallCrewPortrait integer-scale check on exact 14*N backing buffers (28, 56, 84, 112)
  const prevDoc = (globalThis as Record<string, unknown>).document;
  try {
    (globalThis as Record<string, unknown>).document = {
      createElement() {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ imageSmoothingEnabled: true, fillStyle: "", fillRect() {} })
        };
      }
    };
    for (const px of [28, 56, 84, 112]) {
      let drawCall: number[] | null = null;
      const fakeCanvas = {
        width: px,
        height: px,
        getContext: () => ({
          imageSmoothingEnabled: true,
          fillStyle: "",
          fillRect() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
          drawImage(_img: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
            drawCall = [sx, sy, sw, sh, dx, dy, dw, dh];
          }
        })
      } as unknown as HTMLCanvasElement;
      drawTallCrewPortrait(fakeCanvas, INITIAL_AGENTS[0].appearance, false);
      assert.ok(drawCall, `drawTallCrewPortrait must draw image at ${px}px`);
      const [sx, sy, sw, sh, dx, dy, dw, dh] = drawCall!;
      assert.deepEqual([sx, sy, sw, sh], [1, 1, 14, 13]);
      assert.equal(dw, px, `Portrait width ${dw} must fill exact ${px}px (14*N integer scale)`);
      assert.equal(dx, 0);
      assert.equal(dh, (px / 14) * 13);
      assert.equal(dy, px - dh);
    }
  } finally {
    (globalThis as Record<string, unknown>).document = prevDoc;
  }

  // 4. customAppearances key matches >18-char live T3 Code thread titles & persistence strips __proto__/non-hex entries
  const longTitle = "Security Audit Sweep Middleware";
  const mappedLive = mapT3ThreadToFloorAgent(
    { id: "th-long", projectId: "p-1", title: longTitle, status: "running" },
    { id: "p-1", title: "stage-floor", workspaceRoot: "/work/stage-floor" },
    0
  );
  assert.equal(
    makeAppearanceKey("stage-floor", longTitle),
    makeAppearanceKey(mappedLive.agent.repo, mappedLive.agent.name),
    "Appearance key for >18-char title must match truncated live agent.name"
  );

  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k)
  };
  const savedKey = makeAppearanceKey("stage-floor", longTitle);
  savePersistedWorkspace(
    {
      settings: {
        ...DEFAULT_SETTINGS,
        customAppearances: {
          [savedKey]: INITIAL_AGENTS[1].appearance
        }
      }
    },
    store
  );
  const loaded = loadPersistedWorkspace(store);
  assert.deepEqual(loaded?.settings?.customAppearances?.[savedKey], INITIAL_AGENTS[1].appearance);

  // Corrupt appearance entry, non-hex color, and __proto__ key are rejected safely
  mem.set(
    "stage-floor:workspace:v1",
    `{"version":1,"settings":{"customAppearances":{"__proto__":${JSON.stringify(INITIAL_AGENTS[0].appearance)},"badHex":${JSON.stringify({ ...INITIAL_AGENTS[0].appearance, hair: "red" })},"badStyle":{"hairStyle":"invalid","hair":"#111111"},"good":${JSON.stringify(INITIAL_AGENTS[0].appearance)}}}}`
  );
  const sanitized = loadPersistedWorkspace(store);
  assert.equal(Object.prototype.hasOwnProperty.call(sanitized?.settings?.customAppearances ?? {}, "__proto__"), false);
  assert.equal(sanitized?.settings?.customAppearances?.badHex, undefined);
  assert.equal(sanitized?.settings?.customAppearances?.badStyle, undefined);
  assert.equal(sanitized?.settings?.customAppearances?.good?.hairStyle, INITIAL_AGENTS[0].appearance.hairStyle);
});

test("T3 Code native parity: ask-user-question, plan mode, todo list, mid-thread switching, and /skill + @file assist", async () => {
  // 1. Composer assist trigger detection & splicing
  assert.deepEqual(detectComposerTrigger("/", 1), { kind: "slash", start: 0, end: 1, query: "" });
  assert.deepEqual(detectComposerTrigger("Run /rfs-br", 11), { kind: "slash", start: 4, end: 11, query: "rfs-br" });
  assert.deepEqual(detectComposerTrigger("Inspect @src/App", 16), { kind: "mention", start: 8, end: 16, query: "src/App" });
  assert.equal(detectComposerTrigger("path/to/file", 12), null, "Mid-word slash must not trigger skill picker");
  assert.equal(detectComposerTrigger("user@example.com", 16), null, "Email address must not trigger file picker");

  const trigSlash = detectComposerTrigger("Please run /rfs", 15)!;
  assert.deepEqual(applyComposerCompletion("Please run /rfs", trigSlash, "/rfs-brand"), {
    nextText: "Please run /rfs-brand ",
    nextCursor: 22
  });
  const trigMid = detectComposerTrigger("Check @App before merge", 10)!;
  assert.deepEqual(applyComposerCompletion("Check @App before merge", trigMid, "@src/App.tsx"), {
    nextText: "Check @src/App.tsx before merge",
    nextCursor: 18
  });

  // 2. mapT3ThreadToFloorAgent distinguishes user_input from approval gate and maps plan mode
  const mappedQuestion = mapT3ThreadToFloorAgent(
    {
      id: "th-q",
      projectId: "p-1",
      title: "Architecture Plan",
      status: "needs_input",
      interactionMode: "plan",
      hasActionableProposedPlan: true,
      pendingRuntimeRequest: {
        requestId: "req-u1",
        kind: "user_input",
        title: "Storage Engine"
      }
    },
    { id: "p-1", title: "stage-floor", workspaceRoot: "/work/stage-floor" },
    0
  );
  assert.equal(mappedQuestion.gate, undefined, "user_input pending request must not emit a binary approval gate");
  assert.equal(mappedQuestion.agent.bubble, "? question (!)");
  assert.equal(mappedQuestion.agent.interactionMode, "plan");
  assert.equal(mappedQuestion.agent.hasActionableProposedPlan, true);

  // 3. mapT3ThreadProjectionToTimeline hydrates todo_list, proposed_plan, and user_input_request
  const hydrated = mapT3ThreadProjectionToTimeline("th-q", {
    turnItems: [
      {
        id: "it-todo",
        runId: "run-1",
        ordinal: 0,
        type: "todo_list",
        planId: "plan-1",
        explanation: "Rollout steps",
        steps: [
          { step: "Add RPC codecs", status: "completed" },
          { step: "Build interactive cards", status: "in_progress" }
        ]
      },
      {
        id: "it-plan",
        runId: "run-1",
        ordinal: 1,
        type: "proposed_plan",
        planId: "plan-1",
        markdown: "1. Wire user_input\n2. Wire plan mode",
        streaming: false
      },
      {
        id: "it-q",
        runId: "run-1",
        ordinal: 2,
        type: "user_input_request",
        requestId: "req-u1",
        questions: [
          {
            id: "q-scope",
            header: "Scope",
            question: "Which niceties should we ship?",
            options: [
              { label: "All four", description: "Ask-Question, /skill, Plan, Switcher" },
              { label: "Questions only", description: "Minimal wire" }
            ]
          }
        ]
      }
    ],
    runtimeRequests: [
      {
        id: "req-u1",
        kind: "user_input",
        status: "pending"
      }
    ]
  });
  assert.equal(hydrated.turns.length, 1);
  assert.equal(hydrated.turns[0].todoList?.steps.length, 2);
  assert.equal(hydrated.turns[0].todoList?.steps[0].text, "Add RPC codecs");
  assert.equal(hydrated.turns[0].todoList?.steps[0].status, "completed");
  assert.equal(hydrated.turns[0].todoList?.steps[1].text, "Build interactive cards");
  assert.equal(hydrated.turns[0].todoList?.steps[1].status, "running");
  assert.equal(hydrated.turns[0].proposedPlan?.planId, "plan-1");
  assert.equal(hydrated.turns[0].userInputRequest?.id, "req-u1");
  assert.equal(hydrated.turns[0].userInputRequest?.status, "pending");
  assert.equal(hydrated.questions.length, 1);
  assert.equal(hydrated.questions[0].questions[0].header, "Scope");

  // Pending runtime request using requestId instead of id maps cleanly for both command gates and user_input
  const mappedCmdGate = mapT3ThreadToFloorAgent(
    {
      id: "th-cmd",
      projectId: "p-1",
      title: "Verifier",
      runtimeMode: "auto-accept-edits",
      pendingRuntimeRequest: { requestId: "req-cmd-1", kind: "command_approval", command: "cargo test" }
    },
    { id: "p-1", title: "stage-floor", workspaceRoot: "/work/stage-floor" },
    0
  );
  assert.equal(mappedCmdGate.gate?.id, "req-cmd-1");
  assert.equal(mappedCmdGate.agent.permissionMode, "supervised", "auto-accept-edits must round-trip to supervised");
  assert.equal(mappedQuestion.question?.id, "req-u1");

  // 4. T3CodeTransport dispatches exact Effect-RPC v2 wire frames for all new commands
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = { setTimeout, clearTimeout };
  const sent: string[] = [];
  let wsInst: {
    readyState: number;
    onopen: (() => void) | null;
    onmessage: ((ev: { data: string }) => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    send: (d: string) => void;
    close: () => void;
  } | null = null;
  class MockSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {
      wsInst = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(d: string) {
      sent.push(d);
    }
    close() {
      this.readyState = 3;
    }
  }
  (globalThis as Record<string, unknown>).WebSocket = MockSocket;
  try {
    const tr = new T3CodeTransport();
    const events: TransportEvent[] = [];
    tr.onEvent((e) => events.push(e));
    tr.connect("ws://127.0.0.1:3773/ws");
    await new Promise((r) => setTimeout(r, 10));

    // Seed shell snapshot so project cwd is known
    const shellReq = sent.map((s) => JSON.parse(s) as { id: string; tag?: string }).find((f) => f.tag === "orchestration.subscribeShell")!;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [{ id: "proj-1", title: "stage-floor", workspaceRoot: "C:/work/stage-floor" }],
              threads: [{ id: "th-1", projectId: "proj-1", title: "Architect", status: "running" }]
            }
          }
        ]
      })
    });

    sent.length = 0;
    assert.equal(await tr.setInteractionMode("th-1", "plan"), true);
    const modeCmd = JSON.parse(sent[0]) as { tag: string; payload: { type: string; threadId: string; interactionMode: string } };
    assert.equal(modeCmd.tag, "orchestration.dispatchCommand");
    assert.equal(modeCmd.payload.type, "thread.interaction-mode.set");
    assert.equal(modeCmd.payload.threadId, "th-1");
    assert.equal(modeCmd.payload.interactionMode, "plan");

    sent.length = 0;
    assert.equal(await tr.setRuntimeMode("th-1", "supervised"), true);
    const rtCmd = JSON.parse(sent[0]) as { tag: string; payload: { type: string; threadId: string; runtimeMode: string } };
    assert.equal(rtCmd.payload.type, "thread.runtime-mode.set");
    assert.equal(rtCmd.payload.runtimeMode, "auto-accept-edits");

    sent.length = 0;
    assert.equal(await tr.respondUserInput("th-1", "req-u1", { "q-scope": "All four" }), true);
    const ansCmd = JSON.parse(sent[0]) as { tag: string; payload: { type: string; threadId: string; requestId: string; answers: Record<string, string> } };
    assert.equal(ansCmd.payload.type, "runtime-request.respond");
    assert.equal(ansCmd.payload.requestId, "req-u1");
    assert.deepEqual(ansCmd.payload.answers, { "q-scope": "All four" });

    sent.length = 0;
    assert.equal(await tr.dismissUserInput("th-1", "req-u1"), true);
    const disCmd = JSON.parse(sent[0]) as { tag: string; payload: { type: string; threadId: string; requestId: string } };
    assert.equal(disCmd.payload.type, "thread.user-input.dismiss");
    assert.equal(disCmd.payload.requestId, "req-u1");

    sent.length = 0;
    assert.equal(await tr.implementPlan("th-1", "plan-1", "Implement now."), true);
    assert.equal(sent.length, 2);
    const implMode = JSON.parse(sent[0]) as { payload: { type: string; interactionMode: string } };
    const implMsg = JSON.parse(sent[1]) as { payload: { type: string; text: string; sourcePlanRef: { threadId: string; planId: string } } };
    assert.equal(implMode.payload.type, "thread.interaction-mode.set");
    assert.equal(implMode.payload.interactionMode, "default");
    assert.equal(implMsg.payload.type, "message.dispatch");
    assert.deepEqual(implMsg.payload.sourcePlanRef, { threadId: "th-1", planId: "plan-1" });

    sent.length = 0;
    const searchPromise = tr.searchProjectEntries("th-1", "App", 15);
    const searchReq = JSON.parse(sent[0]) as { id: string; tag: string; payload: { cwd: string; query: string; limit: number } };
    assert.equal(searchReq.tag, "projects.searchEntries");
    assert.equal(searchReq.payload.cwd, "C:/work/stage-floor");
    assert.equal(searchReq.payload.query, "App");
    assert.equal(searchReq.payload.limit, 15);
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: searchReq.id,
        exit: {
          _tag: "Success",
          value: {
            entries: [
              { path: "src/App.tsx", kind: "file", ignored: false },
              { path: "src/components", kind: "directory", ignored: false }
            ],
            truncated: false
          }
        }
      })
    });
    const hits = await searchPromise;
    assert.equal(hits.length, 2);
    assert.equal(hits[0].path, "src/App.tsx");
    assert.equal(hits[1].kind, "directory");

    sent.length = 0;
    const createPlanPromise = tr.createThread({
      title: "Plan Draft",
      repo: "stage-floor",
      providerId: "claudeAgent",
      model: "claude-opus-4-6",
      permissionMode: "supervised",
      interactionMode: "plan"
    });
    const createPlanCmd = JSON.parse(sent[0]) as { id: string; payload: { type: string; interactionMode: string; runtimeMode: string } };
    wsInst!.onmessage?.({
      data: JSON.stringify({ _tag: "Exit", requestId: createPlanCmd.id, exit: { _tag: "Success", value: { sequence: 2 } } })
    });
    assert.equal(await createPlanPromise, true);
    assert.equal(createPlanCmd.payload.type, "thread.create");
    assert.equal(createPlanCmd.payload.interactionMode, "plan");
    assert.equal(createPlanCmd.payload.runtimeMode, "auto-accept-edits");

    // 5. Initial shell snapshot with pending user_input emits summary question & auto-subscribes thread stream
    sent.length = 0;
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [{ id: "proj-1", title: "stage-floor", workspaceRoot: "C:/work/stage-floor" }],
              threads: [
                {
                  id: "th-q2",
                  projectId: "proj-1",
                  title: "Architect",
                  status: "needs_input",
                  pendingRuntimeRequest: { requestId: "req-u2", kind: "user_input", title: "Policy" }
                },
                {
                  id: "th-other",
                  projectId: "proj-1",
                  title: "Verifier",
                  status: "running"
                }
              ]
            }
          }
        ]
      })
    });
    const snapEv = events.find((e) => e.type === "shell_snapshot");
    assert.ok(snapEv && snapEv.type === "shell_snapshot");
    assert.equal(snapEv.questions?.length, 1);
    assert.equal(snapEv.questions?.[0].id, "req-u2");
    const subThreadFrame = sent.map((s) => JSON.parse(s) as { id: string; tag: string; payload?: { threadId?: string } }).find((f) => f.tag === "orchestration.subscribeThread");
    assert.ok(subThreadFrame && subThreadFrame.payload?.threadId === "th-q2", "Must auto-subscribe thread stream for pending user_input in snapshot");

    // 6. projection.runtimeRequests & runtime-request.updated both resolve `requestId` fallback
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: subThreadFrame!.id,
        values: [
          {
            kind: "snapshot",
            projection: {
              turnItems: [
                {
                  id: "it-q2",
                  runId: "run-2",
                  type: "user_input_request",
                  requestId: "req-u2",
                  questions: [{ id: "policy", header: "Policy", question: "Choose policy", options: [{ label: "Revoke" }] }]
                }
              ],
              runtimeRequests: [{ requestId: "req-u2", kind: "user_input", status: "resolved", answers: { policy: "Revoke" } }]
            }
          }
        ]
      })
    });
    const reqIdSnap = events.find((e) => e.type === "thread_hydrated");
    assert.ok(reqIdSnap && reqIdSnap.type === "thread_hydrated");
    assert.equal(reqIdSnap.questions?.[0].status, "answered", "projection.runtimeRequests must resolve requestId fallback");

    // runtime-request.updated with requestId resets status back to pending
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: subThreadFrame!.id,
        values: [
          {
            kind: "event",
            event: {
              type: "runtime-request.updated",
              payload: { requestId: "req-u2", kind: "user_input", status: "pending" }
            }
          }
        ]
      })
    });
    const reqIdEv = events.find((e) => e.type === "thread_hydrated");
    assert.ok(reqIdEv && reqIdEv.type === "thread_hydrated");
    assert.equal(reqIdEv.questions?.[0].status, "pending", "runtime-request.updated must resolve requestId fallback");

    // 6b. Optimistic respondUserInput stays resolved across message.updated AND fresh thread snapshot, then rolls back on Exit Failure
    sent.length = 0;
    events.length = 0;
    assert.equal(await tr.respondUserInput("th-q2", "req-u2", { policy: "Revoke" }), true);
    const respondRpc = JSON.parse(sent[0]) as { id: string };
    // Simulate follow-up message.updated AND a fresh snapshot arriving before server processes command
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: subThreadFrame!.id,
        values: [
          { kind: "event", event: { type: "message.updated", payload: { id: "m-2", role: "assistant", text: "Working..." } } },
          {
            kind: "snapshot",
            projection: {
              turnItems: [
                {
                  id: "it-q2",
                  runId: "run-2",
                  type: "user_input_request",
                  requestId: "req-u2",
                  questions: [{ id: "policy", header: "Policy", question: "Choose policy", options: [{ label: "Revoke" }] }]
                }
              ],
              runtimeRequests: [{ requestId: "req-u2", kind: "user_input", status: "pending" }]
            }
          }
        ]
      })
    });
    const reHydrated = events.filter((e) => e.type === "thread_hydrated");
    assert.ok(reHydrated.length >= 2);
    for (const ev of reHydrated) {
      assert.equal(ev.questions?.[0].status, "answered", "Optimistic answered status must survive stream updates and fresh snapshots");
    }
    assert.equal(events.some((e) => e.type === "question_updated" && e.request.status === "pending"), false);

    // Exit Failure rolls back mirror to pending
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: respondRpc.id,
        exit: { _tag: "Failure", cause: { message: "rejected" } }
      })
    });
    assert.equal(
      events.some((e) => e.type === "question_updated" && e.request.id === "req-u2" && e.request.status === "pending"),
      true,
      "Exit Failure on respondUserInput must roll back question status to pending"
    );

    // 6c. Optimistic dismissUserInput stays dismissed across stream updates and rolls back on Exit Failure
    sent.length = 0;
    events.length = 0;
    assert.equal(await tr.dismissUserInput("th-q2", "req-u2"), true);
    const dismissRpc = JSON.parse(sent[0]) as { id: string };
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: subThreadFrame!.id,
        values: [{ kind: "event", event: { type: "message.updated", payload: { id: "m-3", role: "assistant", text: "Idle" } } }]
      })
    });
    const afterDismiss = events.find((e) => e.type === "thread_hydrated");
    assert.ok(afterDismiss && afterDismiss.type === "thread_hydrated");
    assert.equal(afterDismiss.questions?.[0].status, "dismissed", "Optimistic dismissUserInput must stay dismissed on stream updates");

    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: dismissRpc.id,
        exit: { _tag: "Failure", cause: { message: "cannot dismiss" } }
      })
    });
    assert.equal(
      events.some((e) => e.type === "question_updated" && e.request.id === "req-u2" && e.request.status === "pending"),
      true,
      "Exit Failure on dismissUserInput must roll back question status to pending"
    );

    // 6d. Non-mirrored background thread Exit Failure emits rollback only when pendingRuntimeRequest matches requestId
    tr.subscribeThread("th-other");
    sent.length = 0;
    assert.equal(await tr.respondUserInput("th-q2", "req-u2", { policy: "Revoke" }), true);
    const bgRespondRpc = JSON.parse(sent[0]) as { id: string };
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: bgRespondRpc.id,
        exit: { _tag: "Failure", cause: { message: "bg rejected" } }
      })
    });
    assert.equal(
      events.some((e) => e.type === "question_updated" && e.request.id === "req-u2" && e.request.status === "pending"),
      true,
      "Background thread Exit Failure must emit question_updated rollback for matching requestId"
    );
    assert.equal(
      events.some((e) => e.type === "thread_hydrated"),
      false,
      "Background thread Exit Failure must use non-mirrored fallback rather than stale threadMirror"
    );

    // Negative case: failing command for stale/mismatched requestId must NOT emit question_updated for a different active request
    sent.length = 0;
    assert.equal(await tr.respondUserInput("th-q2", "req-stale", { policy: "Revoke" }), true);
    const staleRespondRpc = JSON.parse(sent[0]) as { id: string };
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: staleRespondRpc.id,
        exit: { _tag: "Failure", cause: { message: "stale request" } }
      })
    });
    assert.equal(
      events.some((e) => e.type === "question_updated"),
      false,
      "Background thread Exit Failure must not emit question_updated when pendingRuntimeRequest id differs"
    );

    // 6e. thread.updated emits summary question on pendingRuntimeRequest and clearQuestionForAgent when cleared
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "thread.updated",
            thread: {
              id: "th-other",
              projectId: "proj-1",
              title: "Verifier",
              status: "needs_input",
              pendingRuntimeRequest: { requestId: "req-bg", kind: "user_input", title: "Background prompt" }
            }
          }
        ]
      })
    });
    const upsertWithQ = events.find((e) => e.type === "agent_upserted" && e.agent.id === "th-other");
    assert.ok(upsertWithQ && upsertWithQ.type === "agent_upserted");
    assert.equal(upsertWithQ.question?.id, "req-bg");
    assert.equal(upsertWithQ.clearQuestionForAgent, false);

    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "thread.updated",
            thread: {
              id: "th-other",
              projectId: "proj-1",
              title: "Verifier",
              status: "running",
              pendingRuntimeRequest: null
            }
          }
        ]
      })
    });
    const upsertCleared = events.find((e) => e.type === "agent_upserted" && e.agent.id === "th-other");
    assert.ok(upsertCleared && upsertCleared.type === "agent_upserted");
    assert.equal(upsertCleared.question, undefined);
    assert.equal(upsertCleared.clearQuestionForAgent, true);

    // 7. socket.onclose immediately resolves pending searchProjectEntries and disconnected implementPlan emits at most 1 toast
    const danglingSearch = tr.searchProjectEntries("th-q2", "App", 10);
    wsInst!.onclose?.();
    assert.deepEqual(await danglingSearch, [], "socket.onclose must resolve pending searchProjectEntries immediately");

    events.length = 0;
    assert.equal(await tr.implementPlan("th-q2", "plan-1"), false);
    const errToasts = events.filter((e) => e.type === "toast");
    assert.equal(errToasts.length, 1, "Disconnected implementPlan must short-circuit after first failed RPC");

    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
  }
});

test("Cyclorama Dawn syntax highlighter tokenizes JSON, TOML, Markdown, Diff, and Shell code blocks", () => {
  assert.equal(detectSyntaxLang('{"mcpServers":{}}', "~/.claude.json"), "json");
  assert.equal(detectSyntaxLang('[mcp_servers.hive]\ncommand = "node"', "~/.codex/config.toml"), "toml");
  assert.equal(detectSyntaxLang("### Plan\n1. Run `pnpm test`", "brief.md"), "markdown");
  assert.equal(detectSyntaxLang("- old\n+ new", "edit"), "diff");

  // Auto-detection WITHOUT filename hint
  assert.equal(detectSyntaxLang('[mcp_servers.stagefloor-hive]\ncommand = "node"'), "toml");
  assert.equal(detectSyntaxLang('[[mcp_servers]]\nname = "hive"'), "toml");
  assert.equal(detectSyntaxLang('# config\n[mcp_servers.hive]\ncommand = "node"'), "toml");
  assert.equal(detectSyntaxLang("[ok] synced 42 facts"), "shell");
  assert.equal(detectSyntaxLang("[ok]"), "shell");
  assert.equal(detectSyntaxLang("[ok]\n$ cargo test"), "shell");
  assert.equal(detectSyntaxLang("[[bad]"), "shell");
  assert.equal(detectSyntaxLang("# Plan\n- step one\n- step two"), "markdown");
  assert.equal(detectSyntaxLang("# Heading\n[ok]"), "markdown");
  assert.equal(detectSyntaxLang('["a", "b"]'), "json");
  assert.equal(detectSyntaxLang("[1]"), "json");
  assert.equal(detectSyntaxLang("[123]"), "json");
  assert.equal(detectSyntaxLang("[true]"), "json");
  assert.equal(detectSyntaxLang("[null]"), "json");
  assert.equal(detectSyntaxLang("[-1, -2]"), "json");
  assert.equal(detectSyntaxLang("[[1, 2]]"), "json");
  assert.equal(detectSyntaxLang('{\n"a":\n[1]\n}'), "json");

  const jsonLines = tokenizeCode('  "command": "node",', "json");
  assert.ok(jsonLines[0].some((t) => t.role === "kw" && t.text === '"command"'));
  assert.ok(jsonLines[0].some((t) => t.role === "str" && t.text === '"node"'));

  // Linear-time guard against unclosed escaped quote runs in BOTH JSON and Shell (would stall quadratic regex)
  const evilQuotes = '"\\'.repeat(16000);
  const t0 = Date.now();
  const pathologicalJson = tokenizeCode(evilQuotes, "json");
  const jsonElapsed = Date.now() - t0;
  assert.ok(jsonElapsed < 60, `JSON tokenizer took ${jsonElapsed}ms on repeated escaped quotes (expected < 60ms)`);
  assert.equal(pathologicalJson.length, 1);

  const t1 = Date.now();
  const pathologicalShell = tokenizeCode(evilQuotes, "shell");
  const shellElapsed = Date.now() - t1;
  assert.ok(shellElapsed < 60, `Shell tokenizer took ${shellElapsed}ms on repeated escaped quotes (expected < 60ms)`);
  assert.equal(pathologicalShell.length, 1);

  const tomlLines = tokenizeCode('[[mcp_servers]]\n[server] # port = 80\ncommand = "node" # comment\nflag = untrue\n[1, 2]', "toml");
  assert.equal(tomlLines[0][0].role, "fn");
  assert.equal(tomlLines[1][0].role, "fn");
  assert.ok(tomlLines[1].some((t) => t.role === "com" && t.text.includes("# port = 80")));
  assert.ok(tomlLines[2].some((t) => t.role === "kw" && t.text.trim() === "command"));
  assert.ok(tomlLines[2].some((t) => t.role === "str" && t.text === '"node"'));
  assert.ok(tomlLines[2].some((t) => t.role === "com" && t.text.includes("# comment")));
  assert.equal(tomlLines[3].some((t) => t.role === "num" && t.text === "true"), false, "TOML boolean scan must not split identifier 'untrue'");
  assert.equal(tomlLines[4][0].role, "punc", "Standalone array line [1, 2] must not highlight as a TOML table header");

  const diffLines = tokenizeCode("@@ -1,2 +1,2 @@\n--- a/foo.ts\n+++ b/foo.ts\n- old()\n+ new()\n---deleted\n+++added", "diff");
  assert.equal(diffLines[0][0].role, "kw");
  assert.equal(diffLines[1][0].role, "com");
  assert.equal(diffLines[2][0].role, "com");
  assert.equal(diffLines[3][0].role, "del");
  assert.equal(diffLines[4][0].role, "add");
  assert.equal(diffLines[5][0].role, "del", "Diff line ---deleted without trailing space must be del, not header com");
  assert.equal(diffLines[6][0].role, "add", "Diff line +++added without trailing space must be add, not header com");

  const mdLines = tokenizeCode("### Heading\n1. Run `pnpm test` [ok]", "markdown");
  assert.equal(mdLines[0][0].role, "fn");
  assert.ok(mdLines[1].some((t) => t.role === "str" && t.text === "`pnpm test`"));
  assert.ok(mdLines[1].some((t) => t.role === "add" && t.text === "[ok]"));

  const shLines = tokenizeCode("git add src/auth/* && sqlx migrate run --dry-run", "shell");
  assert.ok(shLines[0].some((t) => t.role === "fn" && t.text === "git"));
  assert.ok(shLines[0].some((t) => t.role === "kw" && t.text.includes("--dry-run")));
});

test("GitHub Pages Light-mode SVG contrast, ARIA/no-innerHTML, docs-to-code parity, and SHA-pinned workflows", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const pagesHtml = fs.readFileSync(path.join(root, "docs", "index.html"), "utf8");
  const pagesJs = fs.readFileSync(path.join(root, "docs", "script.js"), "utf8");
  const archMd = fs.readFileSync(path.join(root, "docs", "ARCHITECTURE.md"), "utf8");
  const usageMd = fs.readFileSync(path.join(root, "docs", "USAGE.md"), "utf8");
  const changelogMd = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
  const linksYml = fs.readFileSync(path.join(root, ".github", "workflows", "links.yml"), "utf8");

  // 1. Topology SVG must use adaptive CSS vars, never hardcoded dark pastel hexes
  const svgMatch = pagesHtml.match(/<svg class="topo-svg"[\s\S]*?<\/svg>/);
  assert.ok(svgMatch, "Expected inline topo-svg in docs/index.html");
  for (const badHex of ["#74B8E8", "#FF9254", "#3DDC97"]) {
    assert.equal(svgMatch[0].includes(badHex), false, `topo-svg must not hardcode dark hex ${badHex}`);
  }
  assert.ok(svgMatch[0].includes("var(--rfs-steel-ink)"));
  assert.ok(svgMatch[0].includes("var(--rfs-beacon-ink)"));
  assert.ok(svgMatch[0].includes("var(--rfs-signal)"));

  // 2. Zero innerHTML in docs/script.js, social-dark.png og:image, no stale CSRF label, and proper ARIA roles
  assert.equal(pagesJs.includes(".innerHTML"), false, "docs/script.js must not use innerHTML");
  assert.ok(pagesHtml.includes("assets/social-dark.png"), "docs/index.html must reference 1280x640 social-dark.png");
  assert.equal(pagesHtml.includes("CSRF"), false, "docs/index.html must not claim CSRF token auth");
  assert.ok(pagesHtml.includes('class="surface-tabs" role="group"'));
  assert.ok(pagesHtml.includes('aria-controls="stage-panel-floor"'));

  // 3. Documented MCP tool count & names match live HIVE_MCP_TOOLS (15) with zero stale fake names, accurate shortcuts, and RFC 5737 IPs
  assert.equal(HIVE_MCP_TOOLS.length, 15);
  for (const docText of [pagesHtml, pagesJs, archMd, changelogMd]) {
    assert.ok(docText.includes("15"), "Docs must state 15 MCP tools");
    for (const fakeTool of ["floor_status", "memory_pin", "kanban_upsert", "agent_dispatch"]) {
      assert.equal(docText.includes(fakeTool), false, `Docs must not reference nonexistent MCP tool ${fakeTool}`);
    }
  }
  assert.equal(usageMd.includes("10.10.14."), false, "docs/USAGE.md must use RFC 5737 / RFC 6598 example IPs");
  assert.ok(usageMd.includes("F1") && usageMd.includes("Ctrl+K") && usageMd.includes("auto-accept-edits"));

  // 4. links.yml pins lychee-action to a 40-hex commit SHA and checks CONTRIBUTING/SECURITY
  assert.match(linksYml, /lycheeverse\/lychee-action@[0-9a-f]{40}\b/);
  assert.ok(linksYml.includes("CONTRIBUTING.md"));
  assert.ok(linksYml.includes("SECURITY.md"));
});

test("Question synchronization prunes stale pending prompts, preserves hydrated options, and rolls back turns", () => {
  const richQ = {
    id: "req-1",
    agentId: "th-1",
    agentName: "Architect",
    worktree: "main",
    status: "pending" as const,
    age: "10:00",
    questions: [
      {
        id: "policy",
        header: "Policy",
        question: "Choose rotation policy",
        options: [{ label: "Revoke all" }, { label: "Grace period" }]
      }
    ]
  };
  const answeredHistory = {
    ...richQ,
    id: "req-old",
    status: "answered" as const,
    answers: { policy: "Revoke all" }
  };
  const summaryQ = {
    id: "req-1",
    agentId: "th-1",
    agentName: "Architect",
    worktree: "main",
    status: "pending" as const,
    age: "10:01",
    questions: [{ id: "prompt", header: "Policy", question: "Agent needs input", options: [] }]
  };

  // 1. shell_snapshot prunes stale pending questions absent from server snapshot while keeping answered history
  const pruned = mergeQuestionsOnShellSnapshot([richQ, answeredHistory], new Set(["th-1"]), []);
  assert.equal(pruned.length, 1);
  assert.equal(pruned[0].id, "req-old");

  // 2. shell_snapshot reopens an optimistic answered question if reconnect snapshot shows server still pending, preserving hydrated options
  const optimisticAnswered = { ...richQ, status: "answered" as const, answers: { policy: "Revoke all" } };
  const reopened = mergeQuestionsOnShellSnapshot([optimisticAnswered], new Set(["th-1"]), [summaryQ]);
  assert.equal(reopened.length, 1);
  assert.equal(reopened[0].status, "pending");
  assert.equal(reopened[0].answers, undefined);
  assert.equal(reopened[0].questions[0].options.length, 2, "Must preserve hydrated options on shell_snapshot summary merge");

  // 3. agent_upserted clearPending drops pending without deleting answered history
  const cleared = mergeQuestionOnAgentUpsert([richQ, answeredHistory], "th-1", undefined, true);
  assert.equal(cleared.length, 1);
  assert.equal(cleared[0].id, "req-old");

  // 4. question_updated rollback with empty-options summary preserves hydrated options AND updates turns[].userInputRequest
  const rolledBackQs = mergeQuestionUpdate([optimisticAnswered], summaryQ);
  assert.equal(rolledBackQs[0].status, "pending");
  assert.equal(rolledBackQs[0].questions[0].options.length, 2);

  const turns = [
    {
      id: "turn-1",
      agentId: "th-1",
      role: "agent" as const,
      timestamp: "10:00",
      text: "Waiting for policy",
      userInputRequest: optimisticAnswered
    }
  ];
  const rolledBackTurns = syncTurnsForQuestionUpdate(turns, summaryQ);
  assert.equal(rolledBackTurns[0].userInputRequest?.status, "pending");
  assert.equal(rolledBackTurns[0].userInputRequest?.questions[0].options.length, 2);

  // 5. thread_hydrated preserves shell-summary prompts when hydrated is empty or omits a newer pending prompt
  const keptSummary = mergeQuestionsOnThreadHydrated([summaryQ], "th-1", []);
  assert.equal(keptSummary.length, 1);
  assert.equal(keptSummary[0].id, "req-1");
  const keptWithHistory = mergeQuestionsOnThreadHydrated([summaryQ], "th-1", [answeredHistory]);
  assert.equal(keptWithHistory.length, 2);
  assert.ok(keptWithHistory.some((q) => q.id === "req-1" && q.status === "pending"));
  assert.ok(keptWithHistory.some((q) => q.id === "req-old" && q.status === "answered"));
  const upgraded = mergeQuestionsOnThreadHydrated([summaryQ], "th-1", [richQ]);
  assert.equal(upgraded.length, 1);
  assert.equal(upgraded[0].questions[0].options.length, 2);
});

test("Repo, Pages, manifest, icon parity, MCP version, strict UTF-8, and CI workflow invariants", async () => {
  const root = path.resolve(import.meta.dirname, "..");
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string; description: string };

  // 1. MCP initialize reports exact package.json version
  const hive = openHiveDb(":memory:");
  try {
    const initResp = handleMcpMessage(hive, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    assert.equal(initResp?.result?.serverInfo?.version, pkg.version, "stagefloor-hive MCP version must match package.json");

    // 2. HTTP API rejects invalid UTF-8 bytes with HTTP 400
    const srv = createHiveHttpServer(hive, { port: 0 });
    const { port } = await srv.listen();
    try {
      const badUtf8Res = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path: "/api/hive/facts",
            method: "POST",
            headers: {
              Host: `127.0.0.1:${port}`,
              "Content-Type": "application/json",
              Connection: "close"
            }
          },
          (res) => {
            let body = "";
            res.on("data", (d) => (body += d.toString("utf8")));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
          }
        );
        req.on("error", reject);
        req.write(Buffer.from([0x7b, 0x22, 0x74, 0x65, 0x78, 0x74, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0x22, 0x7d]));
        req.end();
      });
      assert.equal(badUtf8Res.status, 400, "Invalid UTF-8 body must return HTTP 400");
      assert.ok(badUtf8Res.body.includes("UTF-8"));
    } finally {
      await srv.close();
    }
  } finally {
    hive.close();
  }

  // 3. Cover, docs, manifest, icon byte-parity, and .gitattributes LF enforcement
  const coverToml = fs.readFileSync(path.join(root, "docs", "assets", "cover.toml"), "utf8");
  assert.ok(coverToml.includes(`description = "${pkg.description}"`));
  assert.match(coverToml, /kind = "art"/);
  for (const mode of ["light", "dark"]) {
    const svg = fs.readFileSync(path.join(root, "docs", "assets", `cover-${mode}.svg`), "utf8");
    assert.ok(svg.includes("sf-glass") && svg.includes("Stage Floor"));
    assert.equal(svg.includes("7 bays"), false);
  }

  const usageMd = fs.readFileSync(path.join(root, "docs", "USAGE.md"), "utf8");
  assert.equal(/\bseamless/i.test(usageMd), false, "docs/USAGE.md must avoid banned marketing word 'seamless'");

  const pubManifest = JSON.parse(fs.readFileSync(path.join(root, "public", "manifest.webmanifest"), "utf8")) as {
    description: string;
    icons: Array<{ src: string; purpose?: string }>;
  };
  assert.equal(pubManifest.description, pkg.description);
  assert.equal(pubManifest.icons.some((ic) => ic.purpose === "any maskable"), false);
  assert.ok(pubManifest.icons.some((ic) => ic.src.includes("icon-maskable-512.png") && ic.purpose === "maskable"));

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-icons-"));
  try {
    stagePublic(temp);
    for (const name of fs.readdirSync(temp)) {
      const source = path.join(root, name === "manifest.webmanifest" ? "public" : name === "rfs-icons.svg" ? "docs/assets" : "docs", name);
      assert.deepEqual(fs.readFileSync(path.join(temp, name)), fs.readFileSync(source), name);
    }
    assert.equal(fs.readdirSync(temp).length, 11);
    fs.mkdirSync(path.join(temp, "assets"));
    fs.writeFileSync(path.join(temp, "index.html"), "<h1>Stage Floor</h1>");
    for (const file of ["client.js", "terminal.js", "display.woff2", "layout.css", "draft.txt"]) {
      fs.writeFileSync(path.join(temp, "assets", file), file);
    }
    const first = writeWorker(temp);
    assert.equal(first.files.length, 16);
    assert.ok(first.files.includes("assets/terminal.js") && first.files.includes("assets/display.woff2"));
    assert.ok(!first.files.includes("assets/draft.txt"));
    assert.deepEqual(writeWorker(temp), first, "offline manifest is stable for the same files");
    fs.writeFileSync(path.join(temp, "icon.svg"), "new icon");
    assert.notEqual(writeWorker(temp).revision, first.revision, "icons invalidate the old cache");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  assert.ok(fs.readFileSync(path.join(root, ".gitattributes"), "utf8").includes("eol=lf"));

  // 4. Pages mobile card table, interactive SVG nodes, skip link, og:image:alt, and full-bleed footer outside <main>
  const pagesHtml = fs.readFileSync(path.join(root, "docs", "index.html"), "utf8");
  assert.ok(pagesHtml.includes('data-label="Behavior"'));
  assert.ok(pagesHtml.includes('data-topo-svg="server"'));
  assert.ok(pagesHtml.includes('class="rfs-skip"'));
  assert.ok(pagesHtml.includes('property="og:image:alt"'));
  assert.ok(pagesHtml.indexOf("</main>") < pagesHtml.indexOf('<footer class="site-footer">'));

  // 5. CI Node-24 actions & Pages scoped deploy permissions
  const ciYml = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
  assert.ok(ciYml.includes("pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115"));
  assert.ok(ciYml.includes("actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce"));
  const pagesYml = fs.readFileSync(path.join(root, ".github", "workflows", "pages.yml"), "utf8");
  assert.ok(pagesYml.indexOf("deploy:") < pagesYml.indexOf("pages: write"), "pages: write must be scoped to deploy job");
});

test("Offline SVG symbols resolve to the cached sprite without widening the cache allowlist", async () => {
  const scope = "https://studio.test/stage-floor/";
  const source = fs.readFileSync(path.resolve(import.meta.dirname, "../public/sw.js"), "utf8");
  type FetchEvent = { request: Pick<Request, "url" | "method">; respondWith: (result: Promise<string>) => void };
  const listeners = new Map<string, (event: FetchEvent) => void>();
  runInNewContext(source, {
    URL,
    revision: "test",
    files: ["rfs-icons.svg"],
    self: { registration: { scope }, addEventListener: listeners.set.bind(listeners) },
    caches: { open: async () => ({ match: (key: string) => key }) }
  });
  const read = (asset: string) => {
    let response: Promise<string> | undefined;
    listeners.get("fetch")!({
      request: { method: "GET", url: scope + asset },
      respondWith: result => { response = result; }
    });
    return response;
  };
  assert.equal(await read("rfs-icons.svg#rfs-i-search"), scope + "rfs-icons.svg");
  assert.equal(read("rfs-icons.svg?variant=other#rfs-i-search"), undefined);
  assert.equal(read("other.svg#rfs-i-search"), undefined);
});

test("Live T3 Code pairing skips spurious ws-ticket 401 and server.getUsageSummary sends required day/timezone window", async () => {
  // 1. buildUsageSummaryPayload produces YYYY-MM-DD sinceDay/untilDay + non-empty timeZone
  const usagePayload = buildUsageSummaryPayload(new Date(2026, 11, 7, 15, 0, 0));
  assert.equal(usagePayload.sinceDay, "2026-12-07");
  assert.equal(usagePayload.untilDay, "2026-12-07");
  assert.ok(usagePayload.timeZone.length > 0);

  // 2. extractPairingInput distinguishes pairing links/codes from long bearer tokens
  const fromLink = extractPairingInput("http://127.0.0.1:3773/pair#token=S3BFGLS6RZMW");
  assert.equal(fromLink.token, "S3BFGLS6RZMW");
  assert.equal(fromLink.derivedWsUrl, "ws://127.0.0.1:3773/ws");
  assert.equal(fromLink.isPairingCode, true);
  assert.equal(extractPairingInput("S3BFGLS6RZMW").isPairingCode, true);
  assert.equal(extractPairingInput("t3_live_bearer_abcdef0123456789abcdef012345").isPairingCode, false);

  // 3. Pairing-code connect calls /oauth/token BEFORE /api/auth/websocket-ticket/rpc (zero spurious 401) and sends valid getUsageSummary payload
  const origFetch = globalThis.fetch;
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const fetchCalls: string[] = [];
  const sentFrames: string[] = [];
  let wsInst: { onopen?: () => void; onclose?: () => void; send: (d: string) => void; close: () => void; readyState: number } | null = null;

  (globalThis as Record<string, unknown>).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  };
  (globalThis as Record<string, unknown>).fetch = async (url: string) => {
    fetchCalls.push(String(url));
    if (String(url).endsWith("/oauth/token")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "t3_exchanged_bearer_token_9876543210", expires_in: 3600 })
      };
    }
    if (String(url).includes("/api/auth/websocket-ticket")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ticket: "ws-ticket-clean" })
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  (globalThis as Record<string, unknown>).WebSocket = class FakeWs {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onclose?: () => void;
    constructor() {
      wsInst = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(d: string) {
      sentFrames.push(d);
    }
    close() {
      this.readyState = 3;
    }
  };

  try {
    const tr = new T3CodeTransport();
    await tr.connect("ws://127.0.0.1:3773/ws", "http://127.0.0.1:3773/pair#token=S3BFGLS6RZMW");
    assert.ok(fetchCalls.length >= 2);
    assert.ok(fetchCalls[0].endsWith("/oauth/token"), `Expected /oauth/token first, got ${fetchCalls[0]}`);
    assert.ok(fetchCalls[1].includes("/api/auth/websocket-ticket"), `Expected websocket-ticket second, got ${fetchCalls[1]}`);

    const parsed = sentFrames.map((s) => JSON.parse(s) as { tag?: string; payload?: Record<string, unknown> });
    const usageOnConnect = parsed.find((f) => f.tag === "server.getUsageSummary");
    assert.ok(usageOnConnect && usageOnConnect.payload);
    assert.match(String(usageOnConnect.payload.sinceDay), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String(usageOnConnect.payload.untilDay), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(typeof usageOnConnect.payload.timeZone === "string" && usageOnConnect.payload.timeZone.length > 0);

    sentFrames.length = 0;
    tr.requestUsageSummary();
    const usageOnRefresh = JSON.parse(sentFrames[0]) as { tag?: string; payload?: Record<string, unknown> };
    assert.equal(usageOnRefresh.tag, "server.getUsageSummary");
    assert.match(String(usageOnRefresh.payload?.sinceDay), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(String(usageOnRefresh.payload?.untilDay), /^\d{4}-\d{2}-\d{2}$/);
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).fetch = origFetch;
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    void wsInst;
  }
});

test("T3 Code project.create, thread.create, message.dispatch, and terminal.attach satisfy v0.1.15 wire schemas", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const sentFrames: Array<{ id?: string; tag?: string; payload?: Record<string, unknown> }> = [];
  let wsInst: {
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    onclose?: () => void;
    send: (d: string) => void;
    close: () => void;
    readyState: number;
  } | null = null;

  (globalThis as Record<string, unknown>).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  };
  (globalThis as Record<string, unknown>).WebSocket = class FakeWs {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    onclose?: () => void;
    constructor() {
      wsInst = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(d: string) {
      const frame = JSON.parse(d) as { id?: string; tag?: string; payload?: Record<string, unknown> };
      sentFrames.push(frame);
      if (frame.tag === "projects.mutate" && frame.id) {
        const p = frame.payload ?? {};
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Exit",
              requestId: frame.id,
              exit: {
                _tag: "Success",
                value: {
                  id: p.projectId,
                  title: p.title,
                  workspaceRoot: p.workspaceRoot
                }
              }
            })
          });
        });
      } else if (frame.tag === "orchestration.dispatchCommand" && frame.payload?.type === "thread.create" && frame.id) {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Exit",
              requestId: frame.id,
              exit: { _tag: "Success", value: { sequence: 1 } }
            })
          });
        });
      }
    }
    close() {
      this.readyState = 3;
    }
  };

  try {
    const tr = new T3CodeTransport();
    const snapshots: Array<{ projects?: Array<{ id: string; title: string; workspaceRoot: string }> }> = [];
    tr.onEvent((ev) => {
      if (ev.type === "shell_snapshot") snapshots.push({ projects: ev.projects });
    });

    await tr.connect("ws://127.0.0.1:3773/ws");
    sentFrames.length = 0;

    // 1. createThread with workspaceRoot registers project via projects.mutate then dispatches thread.create with createdBy/creationSource
    const ok = await tr.createThread({
      title: "Live QA Scout",
      repo: "stage-floor",
      workspaceRoot: "C:\\repos\\stage-floor",
      providerId: "claudeAgent",
      instanceId: "claudeAgent",
      model: "claude-opus-5-5",
      thinkingLevel: "high",
      permissionMode: "full-access",
      interactionMode: "plan"
    });
    assert.equal(ok, true);
    const projMut = sentFrames.find((f) => f.tag === "projects.mutate");
    assert.ok(projMut && projMut.payload);
    assert.equal(projMut.payload.type, "project.create");
    assert.equal(projMut.payload.title, "stage-floor");
    assert.equal(projMut.payload.workspaceRoot, "C:\\repos\\stage-floor");

    const createCmd = sentFrames.find((f) => f.tag === "orchestration.dispatchCommand" && f.payload?.type === "thread.create");
    assert.ok(createCmd && createCmd.payload);
    assert.equal(createCmd.payload.createdBy, "user");
    assert.equal(createCmd.payload.creationSource, "web");
    assert.equal(createCmd.payload.interactionMode, "plan");
    assert.equal(createCmd.payload.projectId, projMut.payload.projectId);
    assert.ok(snapshots.some((s) => s.projects?.some((p) => p.title === "stage-floor" && p.workspaceRoot === "C:\\repos\\stage-floor")));

    // 2. sendTurn & implementPlan both include createdBy + creationSource
    sentFrames.length = 0;
    await tr.sendTurn("th-live-1", "Summarize package.json");
    const msgCmd = sentFrames.find((f) => f.tag === "orchestration.dispatchCommand" && f.payload?.type === "message.dispatch");
    assert.ok(msgCmd && msgCmd.payload);
    assert.equal(msgCmd.payload.createdBy, "user");
    assert.equal(msgCmd.payload.creationSource, "web");

    sentFrames.length = 0;
    await tr.implementPlan("th-live-1", "plan-1");
    const planCmd = sentFrames.find((f) => f.tag === "orchestration.dispatchCommand" && f.payload?.type === "message.dispatch");
    assert.ok(planCmd && planCmd.payload);
    assert.equal(planCmd.payload.createdBy, "user");
    assert.equal(planCmd.payload.creationSource, "web");

    // 3. terminal.attach includes resolved cwd when thread is registered
    const shellReqId = "1";
    wsInst?.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReqId,
        values: [
          {
            kind: "thread.updated",
            thread: {
              id: "th-live-1",
              projectId: projMut.payload.projectId,
              title: "Live QA Scout",
              status: "idle"
            }
          }
        ]
      })
    });
    sentFrames.length = 0;
    tr.attachTerminal("th-live-1");
    const termAttach = sentFrames.find((f) => f.tag === "terminal.attach");
    assert.ok(termAttach && termAttach.payload);
    assert.equal(termAttach.payload.cwd, "C:\\repos\\stage-floor");
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
  }
});

test("Shell enrichment snapshots preserve live threads, thread.patched merges updates, and intentional Interrupt stays silent", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const sentFrames: Array<{ _tag?: string; id?: string; requestId?: string; tag?: string; payload?: Record<string, unknown> }> = [];
  let wsInst: {
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    send: (d: string) => void;
    close: () => void;
    readyState: number;
  } | null = null;

  (globalThis as Record<string, unknown>).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  };
  (globalThis as Record<string, unknown>).WebSocket = class FakeWs {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    constructor() {
      wsInst = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(d: string) {
      sentFrames.push(JSON.parse(d));
    }
    close() {
      this.readyState = 3;
    }
  };

  try {
    const tr = new T3CodeTransport();
    const events: Array<{ type: string; [k: string]: unknown }> = [];
    tr.onEvent((ev) => events.push(ev as { type: string; [k: string]: unknown }));

    await tr.connect("ws://127.0.0.1:3773/ws");
    const shellReq = sentFrames.find((f) => f.tag === "orchestration.subscribeShell");
    assert.ok(shellReq?.id);
    assert.equal(shellReq.payload?.omitIdleSubagents, true);
    assert.equal(shellReq.payload?.omitOlderSettled, true);

    // 1. Full snapshot arrives with 2 projects and 1 live thread, IMMEDIATELY followed by T3 Code's
    // async repository-identity enrichment snapshot (resolvedRepositoryIdentityRoots + threads: [])
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [
                { id: "p-1", title: "pn-selfhost", workspaceRoot: "C:\\repos\\pn-selfhost" },
                { id: "p-2", title: "stage-floor", workspaceRoot: "C:\\repos\\stage-floor" }
              ],
              threads: [
                { id: "th-scout", projectId: "p-2", title: "Live QA Scout", status: "idle", interactionMode: "plan" }
              ]
            }
          },
          {
            kind: "snapshot",
            resolvedRepositoryIdentityRoots: ["C:\\repos\\stage-floor"],
            snapshot: {
              projects: [{ id: "p-2", title: "stage-floor", workspaceRoot: "C:\\repos\\stage-floor" }],
              threads: [],
              archivedThreads: []
            }
          }
        ]
      })
    });

    const snapshots = events.filter((e) => e.type === "shell_snapshot");
    assert.equal(snapshots.length, 1, "Unchanged enrichment snapshot must not wipe threads or re-emit empty snapshot");
    const latestSnap = snapshots[snapshots.length - 1] as {
      agents: Array<{ id: string }>;
      projects: Array<{ id: string }>;
    };
    assert.equal(latestSnap.projects.length, 2);
    assert.equal(latestSnap.agents.length, 1);
    assert.equal(latestSnap.agents[0].id, "th-scout");

    // 2. thread.patched updates an existing thread in place
    events.length = 0;
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "thread.patched",
            location: "active",
            threadId: "th-scout",
            patch: { status: "running", interactionMode: "default" }
          }
        ]
      })
    });
    const upserted = events.find((e) => e.type === "agent_upserted") as { agent?: { id: string; state: string; interactionMode?: string } } | undefined;
    assert.ok(upserted?.agent);
    assert.equal(upserted.agent.id, "th-scout");
    assert.equal(upserted.agent.state, "typing");
    assert.equal(upserted.agent.interactionMode, "default");

    // 3. Intentional unsubscribeThread() -> Interrupt -> server Exit Failure emits ZERO error toasts
    sentFrames.length = 0;
    events.length = 0;
    tr.subscribeThread("th-scout");
    const subReq = sentFrames.find((f) => f.tag === "orchestration.subscribeThread");
    assert.ok(subReq?.id);
    tr.unsubscribeThread();
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Exit",
        requestId: subReq.id,
        exit: { _tag: "Failure", cause: { _tag: "Interrupt", fiberId: { _tag: "Runtime", id: 1 } } }
      })
    });
    assert.equal(
      events.some((e) => e.type === "toast"),
      false,
      "Intentional stream Interrupt Exit must not emit a spurious RPC error toast"
    );
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
  }
});

test("Floor lifecycle: archive (project.update), restore, auto-unarchive on re-add, and delete (project.delete)", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const sentFrames: Array<{ id?: string; tag?: string; payload?: Record<string, unknown> }> = [];
  let wsInst: {
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    send: (d: string) => void;
    close: () => void;
    readyState: number;
  } | null = null;

  (globalThis as Record<string, unknown>).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  };
  (globalThis as Record<string, unknown>).WebSocket = class FakeWs {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    constructor() {
      wsInst = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(d: string) {
      const frame = JSON.parse(d) as { id?: string; tag?: string; payload?: Record<string, unknown> };
      sentFrames.push(frame);
      if (frame.tag === "projects.mutate" && frame.id) {
        const p = frame.payload ?? {};
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Exit",
              requestId: frame.id,
              exit: {
                _tag: "Success",
                value:
                  p.type === "project.update"
                    ? {
                        id: p.projectId,
                        title: p.projectId === "p-old" ? "old-repo" : "stage-floor",
                        workspaceRoot: p.projectId === "p-old" ? "C:\\repos\\old-repo" : "C:\\repos\\stage-floor",
                        archivedAt: p.archived ? "2026-12-07T22:30:00.000Z" : null
                      }
                    : { id: p.projectId, deletedAt: "2026-12-07T22:31:00.000Z" }
              }
            })
          });
        });
      }
    }
    close() {
      this.readyState = 3;
    }
  };

  try {
    const tr = new T3CodeTransport();
    const snapshots: Array<{
      agents: Array<{ id: string; repo: string }>;
      projects?: Array<{ id: string; title: string; archivedAt?: string | null; threadCount?: number }>;
    }> = [];
    tr.onEvent((ev) => {
      if (ev.type === "shell_snapshot") {
        snapshots.push({ agents: ev.agents, projects: ev.projects });
      }
    });

    await tr.connect("ws://127.0.0.1:3773/ws");
    const shellReq = sentFrames.find((f) => f.tag === "orchestration.subscribeShell");
    assert.ok(shellReq?.id);

    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [
                { id: "p-main", title: "stage-floor", workspaceRoot: "C:\\repos\\stage-floor", archivedAt: null },
                { id: "p-old", title: "old-repo", workspaceRoot: "C:\\repos\\old-repo", archivedAt: null }
              ],
              threads: [
                { id: "th-1", projectId: "p-main", title: "Main Scout", status: "idle" },
                { id: "th-2", projectId: "p-old", title: "Old Task", status: "idle" }
              ]
            }
          }
        ]
      })
    });
    assert.equal(snapshots[snapshots.length - 1].agents.length, 2);

    // 1. Archive floor "old-repo" -> dispatches project.update { archived: true }, hides its threads, keeps project metadata with threadCount=1
    sentFrames.length = 0;
    assert.equal(await tr.setProjectArchived("old-repo", true), true);
    const archReq = sentFrames.find((f) => f.tag === "projects.mutate" && f.payload?.type === "project.update");
    assert.ok(archReq && archReq.payload);
    assert.equal(archReq.payload.projectId, "p-old");
    assert.equal(archReq.payload.archived, true);

    const afterArch = snapshots[snapshots.length - 1];
    assert.deepEqual(afterArch.agents.map((a) => a.id), ["th-1"], "Archived floor threads must be hidden from active agents");
    const archivedMeta = afterArch.projects?.find((p) => p.id === "p-old");
    assert.ok(archivedMeta?.archivedAt, "Archived floor must stay in snapshot.projects with archivedAt set");
    assert.equal(archivedMeta?.threadCount, 1, "Archived floor must report preserved threadCount");

    // 2. Restore floor -> dispatches project.update { archived: false } and brings threads back immediately
    sentFrames.length = 0;
    assert.equal(await tr.setProjectArchived("p-old", false), true);
    const restoreReq = sentFrames.find((f) => f.tag === "projects.mutate" && f.payload?.type === "project.update");
    assert.equal(restoreReq?.payload?.archived, false);
    assert.equal(snapshots[snapshots.length - 1].agents.length, 2, "Restored floor threads must reappear");

    // 3. Delete floor -> dispatches project.delete { force: true } and removes project + threads cleanly
    sentFrames.length = 0;
    assert.equal(await tr.deleteProject("old-repo", true), true);
    const delReq = sentFrames.find((f) => f.tag === "projects.mutate" && f.payload?.type === "project.delete");
    assert.ok(delReq && delReq.payload);
    assert.equal(delReq.payload.projectId, "p-old");
    assert.equal(delReq.payload.force, true);
    const afterDel = snapshots[snapshots.length - 1];
    assert.deepEqual(afterDel.agents.map((a) => a.id), ["th-1"]);
    assert.equal(afterDel.projects?.some((p) => p.id === "p-old"), false);
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
  }
});

test("v0.2.0 T3 Code workflows: floor/thread pin, thread lifecycle, browse, searchThreads, queue/steer, worktree launch, getTurnDiff, Android hook", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const sentFrames: Array<{ id?: string; tag?: string; payload?: Record<string, unknown> }> = [];
  let wsInst: {
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    send: (d: string) => void;
    close: () => void;
    readyState: number;
  } | null = null;

  (globalThis as Record<string, unknown>).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis)
  };
  (globalThis as Record<string, unknown>).WebSocket = class FakeWs {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onmessage?: (ev: { data: string }) => void;
    constructor() {
      wsInst = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(d: string) {
      const frame = JSON.parse(d) as { id?: string; tag?: string; payload?: Record<string, unknown> };
      sentFrames.push(frame);
      if (!frame.id) return;
      const reply = (value: unknown) =>
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({ _tag: "Exit", requestId: frame.id, exit: { _tag: "Success", value } })
          });
        });

      if (frame.tag === "projects.mutate") {
        const p = frame.payload ?? {};
        reply({ id: p.projectId, title: "stage-floor", workspaceRoot: "C:\\repos\\stage-floor", pinnedAt: p.pinned ? "2026-12-07T23:00:00Z" : null });
      } else if (frame.tag === "orchestration.dispatchCommand") {
        reply({ sequence: 99 });
      } else if (frame.tag === "orchestration.launchThread") {
        reply({ threadId: frame.payload?.threadId, projection: {}, resumed: false, sequence: 100 });
      } else if (frame.tag === "filesystem.browse") {
        reply({
          parentPath: "C:\\repos",
          entries: [{ name: "stage-floor", fullPath: "C:\\repos\\stage-floor" }]
        });
      } else if (frame.tag === "orchestration.searchThreads") {
        reply({
          matches: [{ threadId: "th-old-99", projectId: "p-main", source: "assistant", snippet: "Migrated PKCE flow", messageCreatedAt: "2026-11-20T10:00:00Z" }],
          threads: [{ id: "th-old-99", projectId: "p-main", title: "PKCE Migration", status: "settled" }]
        });
      } else if (frame.tag === "orchestration.getTurnDiff") {
        reply({
          threadId: frame.payload?.threadId,
          fromTurnCount: frame.payload?.fromTurnCount,
          toTurnCount: frame.payload?.toTurnCount,
          diff: "diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1,1 +1,2 @@\n # Stage Floor\n+v0.2.0\n"
        });
      }
    }
    close() {
      this.readyState = 3;
    }
  };

  try {
    const tr = new T3CodeTransport();
    const events: Array<{ type: string; [k: string]: unknown }> = [];
    tr.onEvent((ev) => events.push(ev as { type: string; [k: string]: unknown }));

    await tr.connect("ws://127.0.0.1:3773/ws");
    const shellReq = sentFrames.find((f) => f.tag === "orchestration.subscribeShell");
    assert.ok(shellReq?.id);

    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [{ id: "p-main", title: "stage-floor", workspaceRoot: "C:\\repos\\stage-floor", archivedAt: null }],
              threads: [{ id: "th-run", projectId: "p-main", title: "Runner", status: "running", activeRunId: "run-77" }]
            }
          }
        ]
      })
    });

    // 1. Floor pin
    sentFrames.length = 0;
    assert.equal(await tr.setProjectPinned("stage-floor", true), true);
    assert.equal(sentFrames.find((f) => f.tag === "projects.mutate")?.payload?.pinned, true);

    // 2. Per-thread pin, rename, settle, archive, delete
    sentFrames.length = 0;
    assert.equal(await tr.setThreadPinned("th-run", true), true);
    assert.equal(await tr.renameThread("th-run", "Release Scout"), true);
    assert.equal(await tr.setThreadSettled("th-run", true), true);
    assert.equal(await tr.setThreadArchived("th-run", true), true);
    assert.equal(await tr.deleteThread("th-run"), true);
    const cmdTypes = sentFrames.filter((f) => f.tag === "orchestration.dispatchCommand").map((f) => f.payload?.type);
    assert.deepEqual(cmdTypes, ["thread.pin", "thread.metadata.update", "thread.settle", "thread.archive", "thread.delete"]);

    // 3. Filesystem browse
    const browsed = await tr.browseFilesystem("C:\\repos");
    assert.equal(browsed?.parentPath, "C:\\repos");
    assert.equal(browsed?.entries[0]?.fullPath, "C:\\repos\\stage-floor");

    // 4. Search older settled server history + openSearchedThread
    const hits = await tr.searchThreads("PKCE");
    assert.equal(hits.length, 1);
    assert.equal(hits[0].threadId, "th-old-99");
    assert.equal(hits[0].title, "PKCE Migration");
    sentFrames.length = 0;
    assert.equal(tr.openSearchedThread("th-old-99"), true);
    assert.ok(sentFrames.some((f) => f.tag === "orchestration.subscribeThread" && f.payload?.threadId === "th-old-99"));

    // 5. Queue & Steer message.dispatch
    wsInst!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [{ kind: "thread.updated", thread: { id: "th-run", projectId: "p-main", title: "Runner", status: "running", activeRunId: "run-77" } }]
      })
    });
    sentFrames.length = 0;
    await tr.sendTurn("th-run", "Run tests next", { dispatchMode: "queue" });
    await tr.sendTurn("th-run", "Switch to Plan mode", { dispatchMode: "steer" });
    const dispatches = sentFrames.filter((f) => f.tag === "orchestration.dispatchCommand" && f.payload?.type === "message.dispatch");
    assert.equal((dispatches[0].payload?.dispatchMode as { type?: string })?.type, "queue_after_active");
    assert.equal(dispatches[0].payload?.explicitQueue, true);
    assert.deepEqual(dispatches[1].payload?.dispatchMode, { type: "steer_active", targetRunId: "run-77" });
    assert.equal(dispatches[1].payload?.deliveryIntent, "steer");

    // 6. Isolated worktree spawn via orchestration.launchThread
    sentFrames.length = 0;
    assert.equal(
      await tr.createThread({
        title: "Parallel Fix",
        repo: "stage-floor",
        providerId: "claudeAgent",
        model: "claude-opus-5-5",
        thinkingLevel: "high",
        permissionMode: "full-access",
        useWorktree: true,
        baseRef: "main",
        branch: "wt/parallel-fix"
      }),
      true
    );
    const launchFrame = sentFrames.find((f) => f.tag === "orchestration.launchThread");
    assert.ok(launchFrame?.payload);
    assert.deepEqual(launchFrame.payload.workspaceStrategy, { type: "worktree", baseRef: "main", branch: "wt/parallel-fix" });

    // 7. Checkpoint getTurnDiff preview
    const turnDiff = await tr.getTurnDiff("th-run", 1, 2);
    assert.ok(turnDiff);
    assert.equal(turnDiff.files.length, 1);
    assert.equal(turnDiff.files[0].path, "README.md");
    assert.equal(turnDiff.files[0].additions, 1);

    // 8. Android prepare hook exists & covers cleartext + CAMERA + POST_NOTIFICATIONS
    const hookSrc = fs.readFileSync(path.resolve("scripts/prepare-android.mjs"), "utf8");
    assert.ok(hookSrc.includes('usesCleartextTraffic"] = "true"'));
    assert.ok(hookSrc.includes("android.permission.CAMERA"));
    assert.ok(hookSrc.includes("android.permission.POST_NOTIFICATIONS"));
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
  }
});

// ---------------------------------------------------------------------------
// 35. Duplicate project titles, zero-thread live floors, and projectId targeting
// ---------------------------------------------------------------------------
test("Live project suites key by projectId, preserve zero-thread floors, and fail closed on ambiguous titles", async () => {
  const liveProjects = [
    { id: "proj-old", title: "api", workspaceRoot: "/old/api", archivedAt: "2026-12-01T00:00:00Z", threadCount: 4 },
    { id: "proj-live", title: "api", workspaceRoot: "/work/api", archivedAt: null, threadCount: 1 },
    { id: "proj-empty", title: "settled-repo", workspaceRoot: "/work/settled-repo", archivedAt: null, threadCount: 0 }
  ];
  const liveAgent = {
    ...INITIAL_AGENTS[1],
    id: "th-api-live",
    repo: "api",
    projectId: "proj-live",
    state: "typing" as const
  };
  const suites = buildRepoDirectorySummaries([liveAgent], [], [], {}, liveProjects);
  // Active proj-live AND zero-thread proj-empty MUST both appear; archived proj-old MUST be excluded
  assert.equal(suites.length, 2);
  assert.deepEqual(
    suites.map((s) => s.suiteKey),
    ["proj-live", "proj-empty"]
  );
  assert.equal(suites[0].crewCount, 1);
  assert.equal(suites[1].crewCount, 0);

  // Two active projects with the same display basename MUST stay separate suites with disambiguated parent hints
  const twinProjects = [
    { id: "proj-a", title: "api", workspaceRoot: "/org-a/api", archivedAt: null, threadCount: 1 },
    { id: "proj-b", title: "api", workspaceRoot: "/org-b/api", archivedAt: null, threadCount: 0 }
  ];
  const twinSuites = buildRepoDirectorySummaries(
    [{ ...liveAgent, id: "th-a", projectId: "proj-a" }],
    [],
    [],
    {},
    twinProjects
  );
  assert.equal(twinSuites.length, 2);
  assert.deepEqual(
    twinSuites.map((s) => s.suiteKey),
    ["proj-a", "proj-b"]
  );
  assert.ok(twinSuites[0].displayName.includes("org-a"));
  assert.ok(twinSuites[1].displayName.includes("org-b"));
  assert.equal(twinSuites[0].crewCount, 1);
  assert.equal(twinSuites[1].crewCount, 0);

  // T3CodeTransport targeting by projectId vs ambiguous title + POSIX path case preservation
  const origWs = globalThis.WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = globalThis.fetch;
  const sentFrames: Array<{ id?: string; tag?: string; payload?: Record<string, unknown> }> = [];
  class TwinWs {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const frame = JSON.parse(raw) as { _tag?: string; id?: string; tag?: string; payload?: Record<string, unknown> };
      sentFrames.push(frame);
      if (frame._tag !== "Request" || !frame.id) return;
      if (frame.tag === "orchestration.subscribeShell") {
        queueMicrotask(() =>
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Chunk",
              requestId: frame.id,
              values: [
                {
                  kind: "snapshot",
                  snapshot: {
                    projects: [
                      { id: "proj-a", title: "api", workspaceRoot: "/srv/App", archivedAt: null },
                      { id: "proj-b", title: "api", workspaceRoot: "/srv/other/api", archivedAt: null }
                    ],
                    threads: []
                  }
                }
              ]
            })
          })
        );
      } else if (frame.tag === "projects.mutate") {
        queueMicrotask(() =>
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Exit",
              requestId: frame.id,
              exit: {
                _tag: "Success",
                value: {
                  id: frame.payload?.projectId,
                  title: frame.payload?.title ?? "api",
                  workspaceRoot: frame.payload?.workspaceRoot ?? "/srv/app"
                }
              }
            })
          })
        );
      }
    }
    close() {}
  }

  try {
    (globalThis as Record<string, unknown>).WebSocket = TwinWs;
    (globalThis as Record<string, unknown>).window = { setTimeout, clearTimeout };
    (globalThis as Record<string, unknown>).fetch = async () => ({
      ok: true,
      json: async () => ({ authenticated: true, auth: { policy: "loopback-open" } })
    });
    const tr = new T3CodeTransport();
    await tr.connect("ws://127.0.0.1:3773/ws");
    await new Promise((r) => setTimeout(r, 15));

    // Ambiguous title "api" across two active projects MUST fail closed (never delete arbitrary project)
    assert.equal(await tr.deleteProject("api", true), false);
    assert.equal(sentFrames.filter((f) => f.tag === "projects.mutate").length, 0);

    // Exact projectId MUST succeed and target proj-b specifically
    assert.equal(await tr.deleteProject("proj-b", true), true);
    const delFrame = sentFrames.find((f) => f.tag === "projects.mutate" && f.payload?.type === "project.delete");
    assert.equal(delFrame?.payload?.projectId, "proj-b");

    // POSIX path case sensitivity: /srv/app MUST NOT collide with existing /srv/App
    const createdPosixId = await tr.createProject("app", "/srv/app");
    assert.ok(createdPosixId && createdPosixId !== "proj-a");
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

// ---------------------------------------------------------------------------
// 36. T3CodeTransport settle/search/hydrate/steer/interrupt/checkpoint hardening
// ---------------------------------------------------------------------------
test("T3CodeTransport handles settled activityRunStatus, archived search retention, pre-subscribed hydration, steer fallback, server interrupt rollback, and checkpoint appRunOrdinal", async () => {
  // 1. Checkpoint appRunOrdinal maps cleanly without off-by-one +1
  const mappedTimeline = mapT3ThreadProjectionToTimeline("th-1", {
    checkpoints: [
      { id: "ck-0", ordinalWithinScope: 0, appRunOrdinal: 0, status: "ready", files: [] },
      { id: "ck-1", ordinalWithinScope: 1, appRunOrdinal: 1, status: "ready", files: [{ path: "a.ts", additions: 2, deletions: 0 }] }
    ]
  });
  assert.equal(mappedTimeline.checkpoints[0].turnCount, 0);
  assert.equal(mappedTimeline.checkpoints[1].turnCount, 1);

  const origWs = globalThis.WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = globalThis.fetch;
  const sentFrames: Array<{ id?: string; tag?: string; payload?: Record<string, unknown> }> = [];
  const events: TransportEvent[] = [];
  let shellReqId = "";
  let failNextDiff = false;
  let serverInterruptNextQ = false;

  class EdgeWs {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const frame = JSON.parse(raw) as { _tag?: string; id?: string; tag?: string; payload?: Record<string, unknown> };
      sentFrames.push(frame);
      if (frame._tag !== "Request" || !frame.id) return;
      const emitMsg = (obj: unknown) => queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(obj) }));
      if (frame.tag === "orchestration.subscribeShell") {
        shellReqId = frame.id;
        emitMsg({
          _tag: "Chunk",
          requestId: frame.id,
          values: [
            {
              kind: "snapshot",
              snapshot: {
                projects: [{ id: "p1", title: "stage-floor", workspaceRoot: "C:\\repos\\stage-floor", archivedAt: null }],
                threads: [
                  {
                    id: "th-completed",
                    projectId: "p1",
                    title: "A Very Long Thread Title Beyond Eighteen Characters",
                    status: "idle",
                    activityRunStatus: "completed",
                    activeRunId: null
                  }
                ]
              }
            }
          ]
        });
      } else if (frame.tag === "orchestration.subscribeThread") {
        emitMsg({
          _tag: "Chunk",
          requestId: frame.id,
          values: [
            {
              kind: "snapshot",
              projection: {
                messages: [],
                turnItems: [
                  {
                    id: "ti-q1",
                    type: "user_input_request",
                    requestId: "q-1",
                    status: "pending",
                    questions: [{ id: "q1", header: "Confirm", question: "Proceed?", options: [{ label: "Yes" }] }]
                  }
                ],
                checkpoints: [],
                runtimeRequests: [{ id: "q-1", kind: "user_input", status: "pending" }]
              }
            }
          ]
        });
      } else if (frame.tag === "orchestration.searchThreads") {
        emitMsg({
          _tag: "Exit",
          requestId: frame.id,
          exit: {
            _tag: "Success",
            value: {
              matches: [{ threadId: "th-arch", projectId: "p1", snippet: "archived fix" }],
              threads: [
                {
                  id: "th-arch",
                  projectId: "p1",
                  title: "Archived History Thread",
                  status: "settled",
                  archivedAt: "2026-12-01T00:00:00Z"
                }
              ]
            }
          }
        });
      } else if (frame.tag === "orchestration.dispatchCommand") {
        if (serverInterruptNextQ && frame.payload?.type === "runtime-request.respond") {
          serverInterruptNextQ = false;
          emitMsg({
            _tag: "Exit",
            requestId: frame.id,
            exit: { _tag: "Failure", cause: { _tag: "Interrupt", fiberId: "server-restart" } }
          });
          return;
        }
        emitMsg({ _tag: "Exit", requestId: frame.id, exit: { _tag: "Success", value: {} } });
      } else if (frame.tag === "review.getDiffPreview" && failNextDiff) {
        failNextDiff = false;
        emitMsg({
          _tag: "Exit",
          requestId: frame.id,
          exit: { _tag: "Failure", cause: { _tag: "Interrupt", fiberId: "timeout" } }
        });
      }
    }
    close() {}
  }

  try {
    (globalThis as Record<string, unknown>).WebSocket = EdgeWs;
    (globalThis as Record<string, unknown>).window = { setTimeout, clearTimeout };
    (globalThis as Record<string, unknown>).fetch = async () => ({
      ok: true,
      json: async () => ({ authenticated: true, auth: { policy: "loopback-open" } })
    });
    const tr = new T3CodeTransport();
    tr.onEvent((e) => events.push(e));
    await tr.connect("ws://127.0.0.1:3773/ws");
    await new Promise((r) => setTimeout(r, 15));

    // Full title preserved alongside 18-char display name
    const initSnap = events.find((e) => e.type === "shell_snapshot");
    assert.ok(initSnap && initSnap.type === "shell_snapshot");
    assert.equal(initSnap.agents[0].fullTitle, "A Very Long Thread Title Beyond Eighteen Characters");

    // 2. setThreadSettled on a thread with activityRunStatus: "completed" MUST transition to "sleeping"
    assert.equal(await tr.setThreadSettled("th-completed", true), true);
    const snapAfterSettle = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapAfterSettle && snapAfterSettle.type === "shell_snapshot");
    assert.equal(snapAfterSettle.agents.find((a) => a.id === "th-completed")?.state, "sleeping");

    // 3. openSearchedThread on an archived thread MUST survive a subsequent snapshot rebuild (e.g. pin)
    const hits = await tr.searchThreads("archived");
    assert.equal(hits.length, 1);
    assert.equal(tr.openSearchedThread("th-arch"), true);
    assert.equal(await tr.setThreadPinned("th-arch", true), true);
    const snapAfterPin = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapAfterPin && snapAfterPin.type === "shell_snapshot");
    assert.ok(snapAfterPin.agents.some((a) => a.id === "th-arch"), "archived searched thread survived rebuild");

    // 4. subscribeThread on an already-subscribed thread with cached mirror MUST re-emit thread_hydrated
    await new Promise((r) => setTimeout(r, 10));
    const hydratedBefore = events.filter((e) => e.type === "thread_hydrated" && e.agentId === "th-arch").length;
    assert.ok(hydratedBefore >= 1);
    tr.subscribeThread("th-arch");
    const hydratedAfter = events.filter((e) => e.type === "thread_hydrated" && e.agentId === "th-arch").length;
    assert.equal(hydratedAfter, hydratedBefore + 1);

    // 5. Steer without activeRunId MUST fall back honestly to queue_after_active without deliveryIntent: "steer"
    await tr.sendTurn("th-completed", "redirect now", { dispatchMode: "steer" });
    const steerFrame = [...sentFrames].reverse().find((f) => f.tag === "orchestration.dispatchCommand" && f.payload?.type === "message.dispatch");
    assert.deepEqual(steerFrame?.payload?.dispatchMode, { type: "queue_after_active" });
    assert.equal(steerFrame?.payload?.explicitQueue, true);
    assert.equal(steerFrame?.payload?.deliveryIntent, undefined);

    // 6. Server-side Interrupt Failure MUST still roll back pendingQCmd & emit empty diff_loaded
    serverInterruptNextQ = true;
    await tr.respondUserInput("th-arch", "q-1", { q1: "yes" });
    await new Promise((r) => setTimeout(r, 15));
    const latestHydrated = [...events].reverse().find((e) => e.type === "thread_hydrated" && e.agentId === "th-arch");
    assert.ok(latestHydrated && latestHydrated.type === "thread_hydrated");
    assert.ok(
      latestHydrated.questions?.some((q) => q.id === "q-1" && q.status === "pending"),
      "server-side Interrupt MUST restore q-1 as pending"
    );

    failNextDiff = true;
    tr.requestDiffPreview("th-completed");
    await new Promise((r) => setTimeout(r, 15));
    const emptyDiff = [...events].reverse().find((e) => e.type === "diff_loaded" && e.diff.agentId === "th-completed");
    assert.ok(emptyDiff, "server-side Interrupt on getDiffPreview still resolves loading with diff_loaded");

    // 7. disconnect() clears searchedThreadShells
    assert.ok(shellReqId);
    tr.disconnect();
    assert.equal(tr.openSearchedThread("th-arch"), false);
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

// ---------------------------------------------------------------------------
// 37. Pairing URLs, browse paths, persistence sanitization & touch long-press
// ---------------------------------------------------------------------------
test("Pairing URLs preserve HTTPS/subpaths, reject bare URLs, browse Up reaches /, persistence sanitizes arrays, and touch controller survives re-renders", async () => {
  // 1. HTTPS never downgrades to HTTP; subpaths preserved; bare URLs never treated as tokens
  assert.equal(deriveHttpBaseUrl("https://t3.example.com/ws"), "https://t3.example.com");
  assert.equal(deriveHttpBaseUrl("https://t3.example.com"), "https://t3.example.com");
  assert.deepEqual(extractPairingInput("https://studio.example.com/t3/pair?token=ABC123"), {
    token: "ABC123",
    derivedWsUrl: "wss://studio.example.com/t3/ws",
    isPairingCode: true
  });
  assert.deepEqual(extractPairingInput("https://example.com/pair"), {
    token: "",
    derivedWsUrl: "wss://example.com/ws",
    isPairingCode: false
  });

  // 2. Remote filesystem browse Up & directory formatting (POSIX + Windows)
  assert.equal(computeParentBrowsePath("/home"), "/");
  assert.equal(computeParentBrowsePath("/home/matt/repos"), "/home/matt");
  assert.equal(computeParentBrowsePath("/"), "/");
  assert.equal(computeParentBrowsePath("C:\\Users\\Matt"), "C:\\Users");
  assert.equal(computeParentBrowsePath("C:\\Users"), "C:\\");
  assert.equal(formatBrowseDirPath("/home/matt"), "/home/matt/");
  assert.equal(formatBrowseDirPath("/"), "/");
  assert.equal(formatBrowseDirPath("C:\\Users"), "C:\\Users\\");
  assert.equal(formatBrowseDirPath("~"), "~/");

  // 3. Corrupt persisted archivedFloors/pinnedFloors never crash loadPersistedWorkspace
  const mem = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); }
  };
  mem.set(
    "stage-floor:workspace:v1",
    JSON.stringify({
      version: 1,
      settings: { archivedFloors: 123, pinnedFloors: "bad" }
    })
  );
  const loaded = loadPersistedWorkspace(fakeStorage);
  assert.ok(loaded?.settings);
  assert.deepEqual(loaded.settings.archivedFloors, []);
  assert.deepEqual(loaded.settings.pinnedFloors, []);

  // 4. Touch long-press controller: survives re-render mid-press, cancels on move, suppresses ghost click
  let fired = 0;
  const ctrl = createLongPressController(25);
  const renderA = ctrl.bind(() => { fired += 1; });
  renderA.onTouchStart({ touches: [{ clientX: 50, clientY: 50 }] } as unknown as React.TouchEvent);
  // Simulated React re-render produces fresh bound handlers sharing the same controller
  const renderB = ctrl.bind(() => { fired += 1; });
  renderB.onTouchEnd({ preventDefault: () => {} } as unknown as React.TouchEvent);
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(fired, 0, "re-render mid-press MUST NOT orphan the long-press timer");

  // Move >10px on render B cancels timer from render A
  renderA.onTouchStart({ touches: [{ clientX: 50, clientY: 50 }] } as unknown as React.TouchEvent);
  renderB.onTouchMove({ touches: [{ clientX: 50, clientY: 120 }] } as unknown as React.TouchEvent);
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(fired, 0, "scroll move across re-render MUST cancel long-press");

  // Completed long-press suppresses subsequent synthetic ghost click
  let touchEndPrevented = false;
  let clickPrevented = false;
  let clickStopped = false;
  renderB.onTouchStart({ touches: [{ clientX: 50, clientY: 50 }] } as unknown as React.TouchEvent);
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(fired, 1);
  renderB.onTouchEnd({ preventDefault: () => { touchEndPrevented = true; } } as unknown as React.TouchEvent);
  assert.equal(touchEndPrevented, true);
  renderB.onClickCapture({
    preventDefault: () => { clickPrevented = true; },
    stopPropagation: () => { clickStopped = true; }
  } as unknown as React.MouseEvent);
  assert.equal(clickPrevented, true);
  assert.equal(clickStopped, true);

  // Starting a fresh tap on another card right after long-press clears suppressClickUntil
  renderB.onTouchStart({ touches: [{ clientX: 50, clientY: 50 }] } as unknown as React.TouchEvent);
  await new Promise((r) => setTimeout(r, 45));
  renderB.onTouchEnd({ preventDefault: () => {} } as unknown as React.TouchEvent);
  // Tap Card B immediately (<500ms) -> onTouchStart clears suppressClickUntil so Card B's click goes through
  const cardB = ctrl.bind(() => {});
  cardB.onTouchStart({ touches: [{ clientX: 200, clientY: 200 }] } as unknown as React.TouchEvent);
  cardB.onTouchEnd({ preventDefault: () => {} } as unknown as React.TouchEvent);
  let cardBPrevented = false;
  cardB.onClickCapture({
    preventDefault: () => { cardBPrevented = true; },
    stopPropagation: () => {}
  } as unknown as React.MouseEvent);
  assert.equal(cardBPrevented, false, "new onTouchStart MUST clear stale suppressClickUntil");
});

// ---------------------------------------------------------------------------
// 38. Real prepare-android.mjs execution, notify guards & UI race/sheet invariants
// ---------------------------------------------------------------------------
test("prepare-android.mjs also runs when it is started through a linked folder", { timeout: 120_000 }, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "sf-android-link-"));
  try {
    const [project, link] = [path.join(temp, "project"), path.join(temp, "link")];
    const app = path.join(project, "src-tauri/gen/android/app");
    fs.mkdirSync(path.join(app, "src/main"), { recursive: true });
    fs.mkdirSync(path.join(project, "scripts"));
    fs.copyFileSync("scripts/prepare-android.mjs", path.join(project, "scripts/prepare-android.mjs"));
    fs.writeFileSync(path.join(project, "scripts/patch-android-gen.mjs"), 'console.log("icons done");\n');
    fs.symlinkSync(project, link, "junction");
    for (const folder of [project, link]) {
      fs.writeFileSync(path.join(app, "build.gradle.kts"), 'manifestPlaceholders["usesCleartextTraffic"] = "false"\n');
      fs.writeFileSync(path.join(app, "src/main/AndroidManifest.xml"),
        '<manifest><uses-permission android:name="android.permission.INTERNET" /><application></application></manifest>');
      const run = await runCommand([path.join(folder, "scripts/prepare-android.mjs")], {}, t.signal, folder);
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /icons done/, folder);
      assert.match(fs.readFileSync(path.join(app, "build.gradle.kts"), "utf8"), /"true"/);
      assert.match(fs.readFileSync(path.join(app, "src/main/AndroidManifest.xml"), "utf8"), /permission\.CAMERA/);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("prepare-android.mjs patches manifests accurately (never false-positives), notify guards safely, and UI race/sheet guards are present", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-android-test-"));
  try {
    const gradlePath = path.join(tmpDir, "build.gradle.kts");
    const manifestPath = path.join(tmpDir, "AndroidManifest.xml");

    // 1. Manifest with extra attribute on INTERNET tag + gradle false -> true
    fs.writeFileSync(gradlePath, 'manifestPlaceholders["usesCleartextTraffic"] = "false"\n', "utf8");
    fs.writeFileSync(
      manifestPath,
      '<manifest><uses-permission android:maxSdkVersion="33" android:name="android.permission.INTERNET" /><application></application></manifest>',
      "utf8"
    );
    const logs: string[] = [];
    const res1 = prepareAndroid({ gradlePath, manifestPath, log: (m) => logs.push(m) });
    assert.equal(res1.gradlePatched, true);
    assert.equal(res1.manifestPatched, true);
    const patchedManifest = fs.readFileSync(manifestPath, "utf8");
    assert.ok(patchedManifest.includes("android.permission.CAMERA"));
    assert.ok(patchedManifest.includes('android.hardware.camera" android:required="false"'));
    assert.ok(patchedManifest.includes("android.permission.POST_NOTIFICATIONS"));
    assert.ok(fs.readFileSync(gradlePath, "utf8").includes('usesCleartextTraffic"] = "true"'));

    // Idempotent second run
    const res2 = prepareAndroid({ gradlePath, manifestPath, log: () => {} });
    assert.equal(res2.gradlePatched, false);
    assert.equal(res2.manifestPatched, false);

    // Unpatchable manifest MUST throw rather than silently log success
    fs.writeFileSync(manifestPath, "<manifest></manifest>", "utf8");
    assert.throws(() => prepareAndroid({ gradlePath, manifestPath, log: () => {} }), /failed to insert/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. Notification helpers fail safely in headless Node & never hang when new Notification throws with no SW
  assert.equal(await sendOperatorNotification("t", "b", false), false);
  assert.equal(await requestOperatorNotificationPermission(), "unsupported");
  const origWin = (globalThis as Record<string, unknown>).window;
  const origNotif = (globalThis as Record<string, unknown>).Notification;
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    class ThrowingNotification {
      static permission = "granted";
      constructor() {
        throw new TypeError("Illegal constructor on Android Chrome");
      }
    }
    (globalThis as Record<string, unknown>).Notification = ThrowingNotification;
    (globalThis as Record<string, unknown>).window = { Notification: ThrowingNotification };
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        serviceWorker: {
          // Never resolves if code mistakenly awaits `.ready` when no SW is registered
          ready: new Promise(() => {}),
          getRegistration: async () => undefined
        }
      }
    });
    const notifResult = await Promise.race([
      sendOperatorNotification("Gate", "Approve", true),
      new Promise<string>((r) => setTimeout(() => r("HUNG"), 150))
    ]);
    assert.equal(notifResult, false, "sendOperatorNotification MUST use getRegistration() and never hang on .ready");
  } finally {
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).Notification = origNotif;
    if (origNavDesc) Object.defineProperty(globalThis, "navigator", origNavDesc);
  }

  // 3. Structural invariants for UI fixes that live inside React components
  const modalsSrc = fs.readFileSync(path.resolve("src/components/Modals.tsx"), "utf8");
  assert.ok(modalsSrc.includes("scanGenRef"), "ConnectModal QR scanner has generation guard against leak");
  assert.ok(modalsSrc.includes("detectBusyRef"), "ConnectModal QR scanner prevents overlapping detect() calls");
  assert.ok(modalsSrc.includes("videoRef.current.srcObject = null"), "ConnectModal clears video srcObject on stop");
  assert.ok(modalsSrc.includes("searchFnRef"), "CommandPalette uses ref-backed search callback");
  assert.ok(modalsSrc.includes("browseSeqRef"), "NewAgentModal guards out-of-order filesystem.browse responses");
  assert.ok(modalsSrc.includes("repoDefaultProviders[choice?.repo ?? nextRepo]"), "NewAgentModal onChange resolves repo title for default provider");

  const menuSrc = fs.readFileSync(path.resolve("src/components/RfsContextMenu.tsx"), "utf8");
  assert.ok(menuSrc.includes("ref.current?.contains(target)"), "RfsContextMenu ignores scroll inside mobile sheet");
  assert.ok(menuSrc.includes("openedAtRef"), "RfsContextMenu guards against immediate finger-lift backdrop close");
  assert.ok(menuSrc.includes("if (isMobileSheet) return;"), "RfsContextMenu skips capture pointerdown when mobile sheet is active");
  assert.ok(menuSrc.includes("<= 720"), "RfsContextMenu matches 720px mobile breakpoint");

  const termSrc = fs.readFileSync(path.resolve("src/components/TerminalDeck.tsx"), "utf8");
  assert.ok(termSrc.includes("a.projectId === activeRepo || a.repo === activeRepo"), "TerminalDeck matches projectId or repo");

  const threadSrc = fs.readFileSync(path.resolve("src/components/ThreadAndDiffViews.tsx"), "utf8");
  assert.ok(threadSrc.includes("}, [agent.id])"), "ThreadTimelineView resets rename & diff state on thread switch");
  assert.ok(threadSrc.includes("ckptReqGenRef"), "ThreadTimelineView guards Hide Diff against in-flight RPC race");
  assert.ok(threadSrc.includes('diffState === "error"'), "ThreadTimelineView distinguishes RPC errors from empty diffs");
  assert.ok(threadSrc.includes("agent.fullTitle"), "ThreadTimelineView pre-fills full untruncated thread title");

  const appSrc = readAppSource();
  assert.ok(appSrc.includes("handleSearchServerThreads = useCallback"), "App memoizes CommandPalette search callback");
  assert.ok(appSrc.includes("prevAgentStatesRef"), "App computes turn-done notifications outside setAgents updater");
  assert.ok(appSrc.includes("all its threads from T3 Code") && appSrc.includes("conversation history for ${threadCount} thread")
    && appSrc.includes("Files on disk stay in place"), "Delete floor warns about all threads and explains what stays on disk");
  assert.ok(appSrc.includes("filterVisibleStudioInbox("), "App delegates inbox archive filtering to filterVisibleStudioInbox");
  assert.match(appSrc, /\{visibleQuestions\s+\.filter\(/, "Classic Split inbox uses visibleQuestions");
  assert.ok(appSrc.includes("{visibleGates.map"), "Classic Split inbox uses visibleGates");
  assert.ok(appSrc.includes("activeRepo={activeRepoTitle}"), "Tasks Kanban and Hive Memory receive resolved repo titles");
  assert.ok(appSrc.includes("return ordered.map((s, idx) => ({ ...s, theme: getRepoSuiteTheme(s.repo, idx) }));"), "repoSuites unconditionally re-indexes floor themes");
  assert.ok(appSrc.includes("unsubscribeThread?.(liveThreadTarget)"), "App passes expectedThreadId to unsubscribeThread cleanup");
  assert.ok(appSrc.includes("releaseSearchedThread?.(prev)"), "App releases pinned archived searched thread on selection change");
});

// ---------------------------------------------------------------------------
// 39. T3 Code lifecycle edge cases: running->settle, settled->unsettle, archived-floor search/restore,
//     pendingTags timeout cleanup, inbox filtering, and QR/paste capture validation
// ---------------------------------------------------------------------------
test("T3 Code lifecycle edge cases: settle clears running activityRunStatus, archived-floor open/restore & unsubscribe, timeout pendingTags cleanup, inbox filtering, and pairing validation", async () => {
  // 1. filterVisibleStudioInbox excludes archived floor gates & questions cleanly
  const visAgents = [{ id: "ORCH-01" }, { id: "a-active" }];
  const allGates = [
    { id: "g-active", agentId: "a-active", status: "pending" },
    { id: "g-arch", agentId: "a-archived", status: "pending" }
  ];
  const allQuestions = [
    { id: "q-arch", agentId: "a-archived", status: "pending" }
  ];
  const filtered = filterVisibleStudioInbox(visAgents, allGates, allQuestions, true);
  assert.deepEqual(filtered.visibleGates.map((g) => g.id), ["g-active"]);
  assert.deepEqual(filtered.visibleQuestions.map((q) => q.id), []);
  assert.equal(filtered.pendingCount, 1);

  // 2. validatePairingCapture rejects bare URLs & non-pairing QR strings while accepting valid pairing links/codes
  assert.equal(validatePairingCapture("https://example.com/pair", "qr").ok, false);
  assert.equal(validatePairingCapture("https://example.com/pair", "paste").ok, false);
  assert.equal(validatePairingCapture("not a valid qr payload at all!", "qr").ok, false);
  assert.equal(validatePairingCapture("S3BFGLS6RZMW", "qr").ok, true);
  const validLink = validatePairingCapture("https://studio.example.com/t3/pair?token=ABC999", "qr");
  assert.equal(validLink.ok, true);
  assert.equal(validLink.derivedWsUrl, "wss://studio.example.com/t3/ws");

  // 3. T3CodeTransport: settle clears activityRunStatus="running", unsettle clears activityRunStatus="settled",
  //    openSearchedThread on in-session archived floor emits agent_upserted, Restore Thread in archived project retains thread,
  //    unsubscribeThread removes archived hit from pinnedOpenThreadIds, and RPC timeout cleans pendingTags
  const origWs = globalThis.WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = globalThis.fetch;
  const events: TransportEvent[] = [];
  let dropNextBrowse = false;
  let dropNextSearchEntries = false;
  let lastDroppedReqId = "";
  const r2Interrupts: string[] = [];
  let wsRef: { onmessage?: ((ev: { data: string }) => void) | null } | null = null;

  class R2Ws {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(_url: string) {
      wsRef = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const frame = JSON.parse(raw) as { _tag?: string; id?: string; requestId?: string; tag?: string; payload?: Record<string, unknown> };
      if (frame._tag === "Interrupt" && frame.requestId) {
        r2Interrupts.push(frame.requestId);
        return;
      }
      if (frame._tag !== "Request" || !frame.id) return;
      const emitMsg = (obj: unknown) => queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(obj) }));
      if (frame.tag === "orchestration.subscribeShell") {
        emitMsg({
          _tag: "Chunk",
          requestId: frame.id,
          values: [
            {
              kind: "snapshot",
              snapshot: {
                projects: [
                  { id: "p-live", title: "live-app", workspaceRoot: "/work/live-app", archivedAt: null },
                  { id: "p-arch", title: "old-app", workspaceRoot: "/work/old-app", archivedAt: "2026-12-01T00:00:00Z" }
                ],
                threads: [
                  {
                    id: "th-running",
                    projectId: "p-live",
                    title: "Active Runner",
                    status: "running",
                    activityRunStatus: "running",
                    activeRunId: "run-1"
                  },
                  {
                    id: "th-settled-act",
                    projectId: "p-live",
                    title: "Settled Activity Thread",
                    status: "settled",
                    activityRunStatus: "settled"
                  }
                ]
              }
            }
          ]
        });
      } else if (frame.tag === "projects.mutate") {
        emitMsg({
          _tag: "Exit",
          requestId: frame.id,
          exit: {
            _tag: "Success",
            value: { id: frame.payload?.projectId, archivedAt: frame.payload?.archived ? "2026-12-07T00:00:00Z" : null }
          }
        });
      } else if (frame.tag === "orchestration.dispatchCommand") {
        emitMsg({ _tag: "Exit", requestId: frame.id, exit: { _tag: "Success", value: {} } });
      } else if (frame.tag === "orchestration.searchThreads") {
        emitMsg({
          _tag: "Exit",
          requestId: frame.id,
          exit: {
            _tag: "Success",
            value: {
              matches: [{ threadId: "th-in-arch-proj", projectId: "p-arch", snippet: "old history" }],
              threads: [
                {
                  id: "th-in-arch-proj",
                  projectId: "p-arch",
                  title: "Old Project Thread",
                  status: "settled",
                  archivedAt: "2026-12-01T00:00:00Z"
                }
              ]
            }
          }
        });
      } else if (frame.tag === "filesystem.browse" && dropNextBrowse) {
        dropNextBrowse = false;
        lastDroppedReqId = frame.id;
      } else if (frame.tag === "projects.searchEntries" && dropNextSearchEntries) {
        dropNextSearchEntries = false;
        lastDroppedReqId = frame.id;
      }
    }
    close() {}
  }

  // Short-timeout window shim to verify timeout clears pendingTags without waiting 5s
  const fastTimeout = (fn: () => void, ms?: number) => setTimeout(fn, ms && ms >= 4000 ? 25 : ms);
  try {
    (globalThis as Record<string, unknown>).WebSocket = R2Ws;
    (globalThis as Record<string, unknown>).window = { setTimeout: fastTimeout, clearTimeout };
    (globalThis as Record<string, unknown>).fetch = async () => ({
      ok: true,
      json: async () => ({ authenticated: true, auth: { policy: "loopback-open" } })
    });

    const tr = new T3CodeTransport();
    tr.onEvent((e) => events.push(e));
    await tr.connect("ws://127.0.0.1:3773/ws");
    await new Promise((r) => setTimeout(r, 15));

    // (a) Settling a thread whose activityRunStatus is "running" MUST clear activityRunStatus so state becomes "sleeping"
    assert.equal(await tr.setThreadSettled("th-running", true), true);
    const snapSettled = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapSettled && snapSettled.type === "shell_snapshot");
    assert.equal(snapSettled.agents.find((a) => a.id === "th-running")?.state, "sleeping");

    // (b) Unsettling a thread whose activityRunStatus is "settled" MUST clear activityRunStatus so state becomes "idle"
    assert.equal(await tr.setThreadSettled("th-settled-act", false), true);
    const snapUnsettled = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapUnsettled && snapUnsettled.type === "shell_snapshot");
    assert.equal(snapUnsettled.agents.find((a) => a.id === "th-settled-act")?.state, "idle");

    // (c) Archive floor p-live in-session, then openSearchedThread("th-running") MUST still emit agent_upserted
    assert.equal(await tr.setProjectArchived("p-live", true), true);
    const upsertsBefore = events.filter((e) => e.type === "agent_upserted" && e.agent.id === "th-running").length;
    assert.equal(tr.openSearchedThread("th-running"), true);
    const upsertsAfter = events.filter((e) => e.type === "agent_upserted" && e.agent.id === "th-running").length;
    assert.equal(upsertsAfter, upsertsBefore + 1, "openSearchedThread emits agent_upserted for in-session archived floor");

    // (d) Opening archived hit while viewing th-running + stale React useEffect cleanup unsubscribeThread("th-running")
    //     MUST NOT send Interrupt on th-in-arch-proj's stream or evict th-in-arch-proj!
    await tr.searchThreads("old history");
    assert.equal(tr.openSearchedThread("th-in-arch-proj"), true);
    const snapsBeforeCleanup = events.filter((e) => e.type === "shell_snapshot").length;
    const interruptsBeforeCleanup = r2Interrupts.length;
    tr.unsubscribeThread("th-running");
    assert.equal(r2Interrupts.length, interruptsBeforeCleanup, "stale unsubscribeThread(prevId) MUST NOT interrupt newer active thread stream");
    const snapsAfterCleanup = events.filter((e) => e.type === "shell_snapshot").length;
    assert.equal(snapsAfterCleanup, snapsBeforeCleanup, "stale unsubscribeThread(prevId) MUST NOT evict newly opened search hit");

    // Restore Thread inside an archived project p-arch MUST NOT immediately drop the viewed thread
    assert.equal(await tr.setThreadArchived("th-in-arch-proj", false), true);
    const snapAfterUnarch = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapAfterUnarch && snapAfterUnarch.type === "shell_snapshot");
    assert.ok(
      snapAfterUnarch.agents.some((a) => a.id === "th-in-arch-proj"),
      "Restore Thread inside archived project keeps thread visible while open"
    );

    // (e) Switching to Diffs/PTY (unsubscribeThread("th-in-arch-proj")) keeps thread visible;
    //     explicit releaseSearchedThread("th-in-arch-proj") on navigation away removes it cleanly
    const snapsBeforeTabSwitch = events.filter((e) => e.type === "shell_snapshot").length;
    tr.unsubscribeThread("th-in-arch-proj");
    assert.equal(
      events.filter((e) => e.type === "shell_snapshot").length,
      snapsBeforeTabSwitch,
      "unsubscribeThread on tab switch MUST NOT evict pinned archived search hit"
    );
    tr.releaseSearchedThread("th-in-arch-proj");
    const snapAfterRelease = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapAfterRelease && snapAfterRelease.type === "shell_snapshot");
    assert.equal(snapAfterRelease.agents.some((a) => a.id === "th-in-arch-proj"), false);

    // (f) Timeouts on BOTH browseFilesystem AND searchProjectEntries clean pendingTags so late Failures emit 0 toasts
    dropNextBrowse = true;
    assert.equal(await tr.browseFilesystem("/tmp"), null);
    assert.ok(lastDroppedReqId);
    const toastsBefore1 = events.filter((e) => e.type === "toast").length;
    wsRef?.onmessage?.({
      data: JSON.stringify({ _tag: "Exit", requestId: lastDroppedReqId, exit: { _tag: "Failure", cause: { message: "late browse fail" } } })
    });
    assert.equal(events.filter((e) => e.type === "toast").length, toastsBefore1, "timed-out browseFilesystem MUST NOT toast");

    dropNextSearchEntries = true;
    lastDroppedReqId = "";
    assert.deepEqual(await tr.searchProjectEntries("live-app", "foo"), []);
    assert.ok(lastDroppedReqId);
    const toastsBefore2 = events.filter((e) => e.type === "toast").length;
    wsRef?.onmessage?.({
      data: JSON.stringify({ _tag: "Exit", requestId: lastDroppedReqId, exit: { _tag: "Failure", cause: { message: "late searchEntries fail" } } })
    });
    assert.equal(events.filter((e) => e.type === "toast").length, toastsBefore2, "timed-out searchProjectEntries MUST NOT toast");

    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

test("buildThreadFamilyTree, flattenThreadFamilyTree, and findVisibleFloorFamilyLinks handle hierarchy, sorting, and cycles safely", () => {
  const mkNode = (overrides: Partial<ReturnType<typeof mapT3ThreadToFamilyNode>> & { id: string }) => ({
    projectId: "proj-1",
    repo: "stage-floor",
    title: overrides.id,
    state: "idle" as const,
    cli: "claude-code",
    model: "Opus 4.6",
    worktree: "main",
    parentThreadId: null,
    rootThreadId: "root-1",
    relationshipToParent: null,
    archivedAt: null,
    pinnedAt: null,
    activeRunId: null,
    pendingSubagentCount: 0,
    inLiveShell: true,
    ...overrides
  });

  const snap = buildThreadFamilyTree("child-sub", [
    mkNode({ id: "child-archived", parentThreadId: "root-1", relationshipToParent: "subagent", archivedAt: "2026-12-01T00:00:00Z" }),
    mkNode({ id: "grandchild-1", parentThreadId: "child-sub", relationshipToParent: "subagent", state: "typing" }),
    mkNode({ id: "child-fork", parentThreadId: "root-1", relationshipToParent: "fork", state: "idle", createdAt: "2026-12-07T10:00:00Z" }),
    mkNode({ id: "child-sub", parentThreadId: "root-1", relationshipToParent: "subagent", state: "typing", createdAt: "2026-12-07T11:00:00Z" }),
    mkNode({ id: "root-1", parentThreadId: null, relationshipToParent: null, state: "idle" })
  ]);

  assert.equal(snap.rootThreadId, "root-1");
  assert.equal(snap.roots.length, 1);
  assert.equal(snap.roots[0].node.id, "root-1");

  const rows = flattenThreadFamilyTree(snap.roots);
  assert.deepEqual(
    rows.map((r) => [r.node.id, r.depth]),
    [
      ["root-1", 0],
      ["child-sub", 1], // typing sorts ahead of idle & archived
      ["grandchild-1", 2],
      ["child-fork", 1],
      ["child-archived", 1]
    ]
  );

  // Cycle protection: pure A <-> B cycle + self-parenting never loops or drops nodes
  const cyclic = buildThreadFamilyTree("cyc-a", [
    mkNode({ id: "cyc-a", parentThreadId: "cyc-b", rootThreadId: "cyc-a", relationshipToParent: "subagent" }),
    mkNode({ id: "cyc-b", parentThreadId: "cyc-a", rootThreadId: "cyc-a", relationshipToParent: "subagent" }),
    mkNode({ id: "self-loop", parentThreadId: "self-loop", rootThreadId: "self-loop", relationshipToParent: "fork" })
  ]);
  const cyclicIds = flattenThreadFamilyTree(cyclic.roots).map((r) => r.node.id).sort();
  assert.deepEqual(cyclicIds, ["cyc-a", "cyc-b", "self-loop"]);

  // Floor family links only include parent-child pairs currently present on the visible wing
  const links = findVisibleFloorFamilyLinks(INITIAL_AGENTS);
  assert.deepEqual(
    links.map((l) => [l.parentId, l.childId, l.relationship, l.active]),
    [
      ["CLAUDE-A", "CODEX-B", "subagent", true],
      ["CLAUDE-A", "GEMINI-C", "fork", true]
    ]
  );
  // When parent is absent from wing, link is omitted cleanly
  const noParentLinks = findVisibleFloorFamilyLinks(INITIAL_AGENTS.filter((a) => a.id !== "CLAUDE-A"));
  assert.equal(noParentLinks.length, 0);
});

test("T3CodeTransport getThreadFamily + openFamilyThread hydrates omitted idle subagents and cleans up on release/disconnect", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = (globalThis as Record<string, unknown>).fetch;
  const sentTags: Array<{ tag: string; payload: Record<string, unknown> }> = [];
  let wsRef: FakeFamilyWs | null = null;
  let holdNextFamily = false;

  class FakeFamilyWs {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    constructor(_url: string) {
      wsRef = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const msg = JSON.parse(raw) as { _tag?: string; id?: string; tag?: string; payload?: Record<string, unknown> };
      if (msg._tag !== "Request" || !msg.id || !msg.tag) return;
      const reqId = msg.id;
      const tag = msg.tag;
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      sentTags.push({ tag, payload });
      if (tag === "orchestration.subscribeShell") {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Chunk",
              requestId: reqId,
              values: [
                {
                  kind: "snapshot",
                  snapshot: {
                    projects: [{ id: "p1", title: "stage-floor", workspaceRoot: "C:\\repo\\stage-floor", archivedAt: null }],
                    threads: [
                      {
                        id: "th-root",
                        projectId: "p1",
                        title: "Lead Architecture",
                        status: "running",
                        activityRunStatus: "running",
                        lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "th-root" },
                        pendingBackgroundTasks: [{ taskId: "bg-1", kind: "subagent" }]
                      }
                    ]
                  }
                }
              ]
            })
          });
        });
      } else if (tag === "orchestration.getThreadFamily") {
        if (holdNextFamily) return;
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Exit",
              requestId: reqId,
              exit: {
                _tag: "Success",
                value: {
                  snapshotSequence: 42,
                  threads: [
                    {
                      id: "th-root",
                      projectId: "p1",
                      title: "Lead Architecture",
                      status: "running",
                      activityRunStatus: "running",
                      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "th-root" },
                      pendingBackgroundTasks: [{ taskId: "bg-1", kind: "subagent" }]
                    },
                    {
                      id: "th-idle-sub",
                      projectId: "p1",
                      title: "Audit Subagent",
                      status: "settled",
                      lineage: { parentThreadId: "th-root", relationshipToParent: "subagent", rootThreadId: "th-root" },
                      latestVisibleMessage: { role: "assistant", text: "Finished auditing tokens" }
                    }
                  ]
                }
              }
            })
          });
        });
      } else if (tag === "orchestration.subscribeThread") {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Chunk",
              requestId: reqId,
              values: [{ kind: "snapshot", projection: { messages: [], turnItems: [], checkpoints: [] } }]
            })
          });
        });
      } else {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({ _tag: "Exit", requestId: reqId, exit: { _tag: "Success", value: {} } })
          });
        });
      }
    }
    close() {
      this.readyState = 3;
    }
  }

  try {
    (globalThis as Record<string, unknown>).WebSocket = FakeFamilyWs;
    (globalThis as Record<string, unknown>).window = {
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, Math.min(ms, 25)),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id)
    };
    (globalThis as Record<string, unknown>).fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

    const events: TransportEvent[] = [];
    const tr = new T3CodeTransport();
    tr.onEvent((e) => events.push(e));
    await tr.connect("ws://127.0.0.1:3773/ws");
    await new Promise((r) => setTimeout(r, 15));

    // Root shell maps lineage & pendingBackgroundTasks
    const initialSnap = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(initialSnap && initialSnap.type === "shell_snapshot");
    const rootAgent = initialSnap.agents.find((a) => a.id === "th-root");
    assert.ok(rootAgent);
    assert.equal(rootAgent.rootThreadId, "th-root");
    assert.equal(rootAgent.pendingSubagentCount, 1);
    assert.equal(initialSnap.agents.some((a) => a.id === "th-idle-sub"), false, "idle subagent omitted from initial shell");

    // Fetch full family via orchestration.getThreadFamily
    const fam = await tr.getThreadFamily("th-root");
    assert.ok(fam);
    assert.equal(fam.rootThreadId, "th-root");
    assert.equal(fam.nodes.length, 2);
    const subNode = fam.nodes.find((n) => n.id === "th-idle-sub");
    assert.ok(subNode);
    assert.equal(subNode.parentThreadId, "th-root");
    assert.equal(subNode.relationshipToParent, "subagent");
    assert.equal(subNode.inLiveShell, false);
    assert.equal(subNode.latestPreview, "Finished auditing tokens");

    // Open omitted idle subagent on-demand -> emits agent_upserted & subscribes to thread
    assert.equal(tr.openFamilyThread("th-idle-sub"), true);
    const upserted = [...events].reverse().find((e) => e.type === "agent_upserted" && e.agent.id === "th-idle-sub");
    assert.ok(upserted && upserted.type === "agent_upserted");
    assert.equal(upserted.agent.parentThreadId, "th-root");
    assert.equal(upserted.agent.relationshipToParent, "subagent");
    assert.ok(sentTags.some((s) => s.tag === "orchestration.subscribeThread" && s.payload.threadId === "th-idle-sub"));

    // Releasing ephemeral idle subagent removes it cleanly from the active floor
    tr.releaseSearchedThread("th-idle-sub");
    const snapAfterRelease = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapAfterRelease && snapAfterRelease.type === "shell_snapshot");
    assert.equal(snapAfterRelease.agents.some((a) => a.id === "th-idle-sub"), false);

    // Restoring (unarchiving) a previously ephemeral thread MUST clear ephemeral flag so releaseSearchedThread preserves it
    assert.equal(tr.openFamilyThread("th-idle-sub"), true);
    assert.equal(await tr.setThreadArchived("th-idle-sub", false), true);
    tr.releaseSearchedThread("th-idle-sub");
    const snapAfterRestoreAndRelease = [...events].reverse().find((e) => e.type === "shell_snapshot");
    assert.ok(snapAfterRestoreAndRelease && snapAfterRestoreAndRelease.type === "shell_snapshot");
    assert.equal(
      snapAfterRestoreAndRelease.agents.some((a) => a.id === "th-idle-sub"),
      true,
      "unarchived thread MUST NOT be deleted as ephemeral when navigating away"
    );

    // Pending getThreadFamily resolves null cleanly on disconnect()
    holdNextFamily = true;
    const inflight = tr.getThreadFamily("th-root");
    assert.ok(wsRef);
    tr.disconnect();
    assert.equal(await inflight, null);
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

test("Markdown parser renders headings, lists, tables, unclosed streaming code fences, and blocks unsafe URLs", () => {
  const md = [
    "# Summary",
    "Updated `pkce.rs` with **strict** bounds and [RFC 7636](https://datatracker.ietf.org/doc/html/rfc7636) plus [bad](javascript:alert(1)).",
    "",
    "| Check | Result |",
    "| --- | --- |",
    "| Typecheck | Pass |",
    "",
    "- First item",
    "- Second item",
    "",
    "> Verified live",
    "",
    "```ts",
    "const x = 42;"
    // intentionally unclosed to verify mid-stream rendering
  ].join("\n");

  const blocks = parseMarkdownBlocks(md);
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["heading", "paragraph", "table", "list", "blockquote", "code"]
  );
  assert.equal(blocks[0].type === "heading" && blocks[0].level, 1);
  assert.equal(blocks[2].type === "table" && blocks[2].rows[0][0], "Typecheck");
  assert.equal(blocks[5].type === "code" && blocks[5].lang, "ts");
  assert.equal(blocks[5].type === "code" && blocks[5].unclosed, true);

  const inline = parseInlineMarkdown(blocks[1].type === "paragraph" ? blocks[1].text : "");
  assert.ok(inline.some((t) => t.type === "code" && t.text === "pkce.rs"));
  assert.ok(inline.some((t) => t.type === "strong" && t.text === "strict"));
  assert.ok(inline.some((t) => t.type === "link" && t.href.startsWith("https://datatracker.ietf.org/")));
  assert.equal(inline.some((t) => t.type === "link" && t.label === "bad"), false, "javascript: link MUST NOT emit anchor");
  assert.equal(sanitizeMarkdownHref("javascript:alert(1)"), null);
  assert.equal(sanitizeMarkdownHref("data:text/html,<h1>x</h1>"), null);
  assert.equal(sanitizeMarkdownHref("https://example.com/ok"), "https://example.com/ok");
});

test("T3CodeTransport streams text-delta, dynamic_tool, subagent, live subscribeCommandOutput, and getTurnItem detail", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = (globalThis as Record<string, unknown>).fetch;
  const sentRequests: Array<{ id: string; tag: string; payload: Record<string, unknown> }> = [];
  const interruptedIds: string[] = [];
  let threadReqId = "";
  let cmdOutReqId = "";
  let wsRef: FakeLiveStreamWs | null = null;

  class FakeLiveStreamWs {
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    constructor(_url: string) {
      wsRef = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(raw: string) {
      const msg = JSON.parse(raw) as { _tag?: string; id?: string; requestId?: string; tag?: string; payload?: Record<string, unknown> };
      if (msg._tag === "Interrupt" && msg.requestId) {
        interruptedIds.push(msg.requestId);
        return;
      }
      if (msg._tag !== "Request" || !msg.id || !msg.tag) return;
      const reqId = msg.id;
      const tag = msg.tag;
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      sentRequests.push({ id: reqId, tag, payload });

      if (tag === "orchestration.subscribeShell") {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Chunk",
              requestId: reqId,
              values: [
                {
                  kind: "snapshot",
                  snapshot: {
                    projects: [{ id: "p1", title: "stage-floor", workspaceRoot: "C:\\repo\\stage-floor", archivedAt: null }],
                    threads: [{ id: "th-live", projectId: "p1", title: "Live Chat Thread", status: "running", activityRunStatus: "running" }]
                  }
                }
              ]
            })
          });
        });
      } else if (tag === "orchestration.subscribeThread") {
        threadReqId = reqId;
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Chunk",
              requestId: reqId,
              values: [
                {
                  kind: "snapshot",
                  projection: {
                    messages: [{ id: "m-1", threadId: "th-live", runId: "r-1", role: "assistant", text: "Hello", streaming: true }],
                    turnItems: [
                      { id: "ti-msg", type: "assistant_message", runId: "r-1", messageId: "m-1", text: "Hello", streaming: true },
                      { id: "ti-cmd", type: "command_execution", runId: "r-1", status: "running", input: "pnpm test", outputOmitted: true },
                      { id: "ti-mcp", type: "dynamic_tool", runId: "r-1", status: "completed", toolName: "mcp:search_facts", input: { q: "pkce" }, outputOmitted: true },
                      { id: "ti-sub", type: "subagent", runId: "r-1", status: "running", driver: "codex", title: "Audit helper", childThreadId: "th-child-1", prompt: "Audit tests", progress: "Scanning..." },
                      { id: "ti-cmp", type: "compaction", runId: "r-1", status: "completed", beforeTokenCount: 90000, afterTokenCount: 24000 }
                    ],
                    checkpoints: []
                  }
                }
              ]
            })
          });
        });
      } else if (tag === "orchestration.subscribeCommandOutput") {
        cmdOutReqId = reqId;
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Chunk",
              requestId: reqId,
              values: [
                { kind: "replace", text: "running 42 tests...\n", truncated: false, running: true },
                { kind: "append", text: "ok 42 passed\n", truncated: false, running: true }
              ]
            })
          });
        });
      } else if (tag === "orchestration.getTurnItem") {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              _tag: "Exit",
              requestId: reqId,
              exit: {
                _tag: "Success",
                value: {
                  item: {
                    id: "ti-mcp",
                    type: "dynamic_tool",
                    runId: "r-1",
                    status: "completed",
                    toolName: "mcp:search_facts",
                    input: { q: "pkce" },
                    output: { hits: ["RFC 7636 verifier bounds"] }
                  }
                }
              }
            })
          });
        });
      } else {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({ _tag: "Exit", requestId: reqId, exit: { _tag: "Success", value: {} } })
          });
        });
      }
    }
    close() {
      this.readyState = 3;
    }
  }

  try {
    (globalThis as Record<string, unknown>).WebSocket = FakeLiveStreamWs;
    (globalThis as Record<string, unknown>).window = {
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, Math.min(ms, 25)),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id)
    };
    (globalThis as Record<string, unknown>).fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

    const events: TransportEvent[] = [];
    const tr = new T3CodeTransport();
    tr.onEvent((e) => events.push(e));
    await tr.connect("ws://127.0.0.1:3773/ws");
    tr.subscribeThread("th-live");
    await new Promise((r) => setTimeout(r, 25));

    // Verify subscribeThread opted into acceptTextDeltas & opened live subscribeCommandOutput
    const subReq = sentRequests.find((r) => r.tag === "orchestration.subscribeThread");
    assert.equal(subReq?.payload.acceptTextDeltas, true);
    const cmdReq = sentRequests.find((r) => r.tag === "orchestration.subscribeCommandOutput");
    assert.equal(cmdReq?.payload.itemId, "ti-cmd");

    // Verify initial hydrated turn includes dynamic_tool, subagent, compaction, and live streamed bash stdout!
    let latestHydrated = [...events].reverse().find((e) => e.type === "thread_hydrated");
    assert.ok(latestHydrated && latestHydrated.type === "thread_hydrated");
    let turn = latestHydrated.turns[0];
    assert.ok(turn);
    assert.equal(turn.text, "Hello");
    assert.equal(turn.streaming, true);
    const bashTool = turn.tools?.find((tl) => tl.id === "ti-cmd");
    assert.ok(bashTool);
    assert.ok(bashTool.body.includes("running 42 tests..."));
    assert.ok(bashTool.body.includes("ok 42 passed"));
    assert.equal(bashTool.liveOutput, true);
    const mcpTool = turn.tools?.find((tl) => tl.id === "ti-mcp");
    assert.equal(mcpTool?.kind, "tool");
    assert.equal(mcpTool?.detailOmitted, true);
    const subTool = turn.tools?.find((tl) => tl.id === "ti-sub");
    assert.equal(subTool?.kind, "subagent");
    assert.equal(subTool?.childThreadId, "th-child-1");
    assert.ok(turn.tools?.some((tl) => tl.kind === "notice" && tl.label === "context compaction"));

    // Send incremental text-delta frame -> appends cleanly at offset and clears streaming on done: true
    wsRef?.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: threadReqId,
        values: [
          { kind: "text-delta", sequence: 10, target: "message", id: "m-1", mirrorItemId: "ti-msg", offset: 5, chunk: ", live world!", done: true }
        ]
      })
    });
    latestHydrated = [...events].reverse().find((e) => e.type === "thread_hydrated");
    assert.ok(latestHydrated && latestHydrated.type === "thread_hydrated");
    assert.equal(latestHydrated.turns[0].text, "Hello, live world!");

    // Fetch full compacted detail via orchestration.getTurnItem
    assert.equal(await tr.fetchTurnItemDetail("th-live", "ti-mcp"), true);
    latestHydrated = [...events].reverse().find((e) => e.type === "thread_hydrated");
    assert.ok(latestHydrated && latestHydrated.type === "thread_hydrated");
    const expandedMcp = latestHydrated.turns[0].tools?.find((tl) => tl.id === "ti-mcp");
    assert.ok(expandedMcp?.body.includes("RFC 7636 verifier bounds"));
    assert.equal(expandedMcp?.detailOmitted, false);

    // Unsubscribing cleanly interrupts active command output stream too
    tr.unsubscribeThread("th-live");
    assert.ok(interruptedIds.includes(cmdOutReqId), "unsubscribeThread MUST interrupt active subscribeCommandOutput stream");

    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

test("T3CodeTransport emits auth_required on remote-reachable servers without token, supports vcs.* Git RPCs, loadEarlierHistory, and persists promptTemplates", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = (globalThis as Record<string, unknown>).fetch;

  // 1. Persisted promptTemplates sanitization & defaults
  const mem = new Map<string, string>();
  const mockStore = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); }
  };
  savePersistedWorkspace(
    {
      settings: {
        ...DEFAULT_SETTINGS,
        promptTemplates: ["Review diff", "", "   ", 42 as unknown as string, "Run tests"]
      }
    },
    mockStore
  );
  const reloaded = loadPersistedWorkspace(mockStore);
  assert.deepEqual(reloaded?.settings?.promptTemplates, ["Review diff", "Run tests"]);
  assert.ok(DEFAULT_PROMPT_TEMPLATES.length >= 3);

  try {
    // 2. Auth-required probe detection on rejected unauthenticated WS handshake (matches live T3 Code authPolicy: "remote-reachable")
    class UnauthorizedWs {
      static OPEN = 1;
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        queueMicrotask(() => {
          this.onerror?.();
        });
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }
    (globalThis as Record<string, unknown>).WebSocket = UnauthorizedWs;
    (globalThis as Record<string, unknown>).window = {
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, Math.min(ms, 25)),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id)
    };
    (globalThis as Record<string, unknown>).fetch = async (url: string) => {
      if (String(url).includes("/.well-known/t3/environment")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ label: "OMEN-HOST", serverVersion: "0.1.15-nightly", protocolVersion: 2 })
        };
      }
      if (String(url).includes("/api/auth/session")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ authenticated: false, authPolicy: "remote-reachable" })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const authEvents: TransportEvent[] = [];
    const authTr = new T3CodeTransport();
    authTr.onEvent((e) => authEvents.push(e));
    await assert.rejects(() => authTr.connect("ws://127.0.0.1:3773/ws"), /Authentication required by OMEN-HOST/);
    assert.ok(authEvents.some((e) => e.type === "auth_required" && e.label === "OMEN-HOST"));

    // 3. Full vcs.* Git RPC suite + hasMoreHistory / loadEarlierHistory
    const sent: Array<{ tag: string; payload: Record<string, unknown> }> = [];
    class FakeGitWs {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        queueMicrotask(() => this.onopen?.());
      }
      send(raw: string) {
        const msg = JSON.parse(raw) as { _tag?: string; id?: string; tag?: string; payload?: Record<string, unknown> };
        if (msg._tag !== "Request" || !msg.id || !msg.tag) return;
        const reqId = msg.id;
        const tag = msg.tag;
        const payload = (msg.payload ?? {}) as Record<string, unknown>;
        sent.push({ tag, payload });
        if (tag === "orchestration.subscribeShell") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Chunk",
                requestId: reqId,
                values: [
                  {
                    kind: "snapshot",
                    snapshot: {
                      projects: [{ id: "p1", title: "stage-floor", workspaceRoot: "C:\\repo\\stage-floor", archivedAt: null }],
                      threads: [{ id: "th-git", projectId: "p1", title: "Git Thread", branch: "main", status: "idle" }]
                    }
                  }
                ]
              })
            });
          });
        } else if (tag === "orchestration.subscribeThread") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Chunk",
                requestId: reqId,
                values: [
                  {
                    kind: "snapshot",
                    hasMoreHistory: true,
                    projection: {
                      messages: [{ id: "m-2", role: "assistant", text: "Latest reply" }],
                      turnItems: [{ id: "ti-2", type: "assistant_message", messageId: "m-2", text: "Latest reply" }],
                      checkpoints: []
                    }
                  }
                ]
              })
            });
          });
        } else if (tag === "orchestration.getThreadProjection") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Exit",
                requestId: reqId,
                exit: {
                  _tag: "Success",
                  value: {
                    messages: [
                      { id: "m-1", role: "user", text: "Earlier prompt" },
                      { id: "m-2", role: "assistant", text: "Latest reply" }
                    ],
                    turnItems: [
                      { id: "ti-1", type: "user_message", messageId: "m-1", text: "Earlier prompt" },
                      { id: "ti-2", type: "assistant_message", messageId: "m-2", text: "Latest reply" }
                    ],
                    checkpoints: []
                  }
                }
              })
            });
          });
        } else if (tag === "vcs.refreshStatus") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Exit",
                requestId: reqId,
                exit: {
                  _tag: "Success",
                  value: {
                    branch: "feat/git-panel",
                    ahead: 3,
                    behind: 1,
                    hasWorkingTreeChanges: true,
                    pr: { number: 77, title: "Git panel", state: "open", url: "https://github.com/Real-Fruit-Snacks/stage-floor/pull/77" }
                  }
                }
              })
            });
          });
        } else if (tag === "vcs.listRefs") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Exit",
                requestId: reqId,
                exit: {
                  _tag: "Success",
                  value: {
                    refs: [
                      { name: "main", isDefault: true, current: false },
                      { name: "feat/git-panel", current: true }
                    ]
                  }
                }
              })
            });
          });
        } else {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({ _tag: "Exit", requestId: reqId, exit: { _tag: "Success", value: {} } })
            });
          });
        }
      }
      close() {
        this.readyState = 3;
      }
    }

    (globalThis as Record<string, unknown>).WebSocket = FakeGitWs;
    (globalThis as Record<string, unknown>).fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

    const events: TransportEvent[] = [];
    const tr = new T3CodeTransport();
    tr.onEvent((e) => events.push(e));
    await tr.connect("ws://127.0.0.1:3773/ws");
    tr.subscribeThread("th-git");
    await new Promise((r) => setTimeout(r, 20));

    const firstHyd = [...events].reverse().find((e) => e.type === "thread_hydrated");
    assert.ok(firstHyd && firstHyd.type === "thread_hydrated");
    assert.equal(firstHyd.hasMoreHistory, true);
    assert.equal(firstHyd.turns.length, 1);

    assert.equal(await tr.loadEarlierHistory("th-git"), true);
    const fullHyd = [...events].reverse().find((e) => e.type === "thread_hydrated");
    assert.ok(fullHyd && fullHyd.type === "thread_hydrated");
    assert.equal(fullHyd.hasMoreHistory, false);
    assert.equal(fullHyd.turns.length, 2);

    const status = await tr.getVcsStatus("th-git");
    assert.equal(status?.branch, "feat/git-panel");
    assert.equal(status?.ahead, 3);
    assert.equal(status?.behind, 1);
    assert.equal(status?.pr?.number, 77);

    const refs = await tr.listVcsBranches("th-git");
    assert.deepEqual(refs.map((r) => r.name), ["main", "feat/git-panel"]);

    assert.equal(await tr.switchVcsBranch("th-git", "main"), true);
    assert.ok(sent.some((s) => s.tag === "vcs.switchRef" && s.payload.refName === "main"));

    assert.equal(await tr.createVcsBranch("th-git", "feat/new"), true);
    assert.ok(sent.some((s) => s.tag === "vcs.createRef" && s.payload.refName === "feat/new" && s.payload.switchRef === true));

    assert.equal(await tr.pullVcsBranch("th-git"), true);
    assert.ok(sent.some((s) => s.tag === "vcs.pull" && s.payload.cwd === "C:\\repo\\stage-floor"));

    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});


test("Moonshot #1: Autonomous Director Swarm decomposes briefs, routes tiers, reconciles auto-Verifier, and parses !swarm", () => {
  const workers = decomposeSwarmBrief("Build OAuth2 PKCE login UI with SQLite Hive audit and unit tests", {
    repo: "stage-floor",
    providers: INITIAL_PROVIDERS,
    tiers: INITIAL_TIERS,
    modelCatalog: DEFAULT_MODEL_CATALOG,
    autoVerify: true
  });
  assert.ok(workers.length >= 3, "Expected core + UI + ops + verifier decomposition");
  const roles = workers.map((w) => w.role);
  assert.ok(roles.includes("architect"));
  assert.ok(roles.includes("frontend"));
  assert.ok(roles.includes("ops"));
  assert.ok(roles.includes("verifier"));
  const verifier = workers.find((w) => w.role === "verifier")!;
  assert.equal(verifier.deferred, true, "Auto-verifier should wait until builders settle");

  const launchInput = buildCreateThreadInputForWorker(workers[0], {
    repo: "stage-floor",
    permissionMode: "full-access"
  });
  assert.equal(launchInput.useWorktree, true);
  assert.ok(launchInput.initialMessage?.includes("OAuth2 PKCE"));

  const run = {
    id: "swarm-test-1",
    brief: "Build OAuth2 PKCE",
    repo: "stage-floor",
    createdAt: Date.now() - 10_000,
    autoVerify: true,
    verifierSpawned: false,
    status: "running" as const,
    workers: workers.map((w) => ({
      ...w,
      status: w.deferred ? ("pending" as const) : ("running" as const),
      launchedAt: Date.now() - 5000
    }))
  };
  const settledAgents = workers
    .filter((w) => !w.deferred)
    .map((w) => ({
      ...INITIAL_AGENTS[1],
      id: w.threadId,
      state: "idle" as const
    }));
  const reconciled = reconcileSwarmRunWithAgents(run, settledAgents);
  assert.equal(reconciled.nextRun.status, "verifying");
  assert.equal(reconciled.nextRun.verifierSpawned, true);
  assert.equal(reconciled.shouldSpawnVerifier?.role, "verifier");

  const dirPlan = planDirectorTurn("!swarm Ship dark mode polish across mobile", {
    agents: INITIAL_AGENTS,
    tasks: INITIAL_TASKS,
    gates: INITIAL_GATES,
    providers: INITIAL_PROVIDERS,
    tiers: INITIAL_TIERS,
    facts: INITIAL_FACTS,
    mcps: INITIAL_MCPS,
    automations: INITIAL_AUTOMATIONS
  });
  assert.ok(dirPlan.effects.some((e) => e.type === "launch_swarm" && e.brief.includes("dark mode polish")));
});

test("Moonshots #2 & #6: T3CodeTransport multi-stream setWatchedThreads + preview.* RPC round-trips", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = (globalThis as Record<string, unknown>).fetch;
  try {
    (globalThis as Record<string, unknown>).window = globalThis;
    const sent: Array<{ id?: string; tag?: string; _tag: string; payload?: Record<string, unknown> }> = [];
    const streamsByThread = new Map<string, string>();

    class FakeMultiWs {
      static OPEN = 1;
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(_url: string) {
        queueMicrotask(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
      send(raw: string) {
        const frame = JSON.parse(raw) as { _tag: string; id?: string; tag?: string; payload?: Record<string, unknown> };
        sent.push(frame);
        if (frame._tag !== "Request" || !frame.id) return;
        const reqId = frame.id;
        if (frame.tag === "orchestration.subscribeThread") {
          const tid = String(frame.payload?.threadId ?? "");
          streamsByThread.set(tid, reqId);
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Chunk",
                requestId: reqId,
                values: [
                  {
                    kind: "snapshot",
                    projection: {
                      messages: [{ id: `m-${tid}`, threadId: tid, role: "assistant", text: `Hello from ${tid}` }],
                      turnItems: []
                    }
                  }
                ]
              })
            });
          });
        } else if (frame.tag === "preview.list") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Exit",
                requestId: reqId,
                exit: {
                  _tag: "Success",
                  value: {
                    sessions: [
                      {
                        threadId: frame.payload?.threadId,
                        tabId: "tab-1",
                        navStatus: { _tag: "Success", url: "http://127.0.0.1:4173", title: "Demo" },
                        viewport: { _tag: "freeform", width: 1440, height: 900 }
                      }
                    ]
                  }
                }
              })
            });
          });
        } else if (frame.tag === "preview.open" || frame.tag === "preview.resize") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Exit",
                requestId: reqId,
                exit: {
                  _tag: "Success",
                  value: {
                    threadId: frame.payload?.threadId,
                    tabId: frame.payload?.tabId ?? "tab-new",
                    navStatus: { _tag: "Success", url: frame.payload?.url ?? "http://127.0.0.1:4173", title: "Live" },
                    viewport: frame.payload?.viewport ?? { _tag: "freeform", width: 390, height: 844 }
                  }
                }
              })
            });
          });
        } else if (frame.tag === "preview.close") {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({ _tag: "Exit", requestId: reqId, exit: { _tag: "Success", value: {} } })
            });
          });
        }
      }
      close() {
        this.readyState = 3;
      }
    }

    (globalThis as Record<string, unknown>).WebSocket = FakeMultiWs;
    (globalThis as Record<string, unknown>).fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

    const hydrated: Record<string, string> = {};
    const tr = new T3CodeTransport();
    tr.onEvent((e) => {
      if (e.type === "thread_hydrated" && e.turns[0]) {
        hydrated[e.agentId] = e.turns[0].text;
      }
    });
    await tr.connect("ws://127.0.0.1:3773/ws");

    // Watch 3 concurrent threads on Mission Control Wall
    tr.setWatchedThreads(["th-a", "th-b", "th-c"]);
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(hydrated["th-a"], "Hello from th-a");
    assert.equal(hydrated["th-b"], "Hello from th-b");
    assert.equal(hydrated["th-c"], "Hello from th-c");
    assert.equal(streamsByThread.size, 3);

    // Preview RPC round-trips
    const listed = await tr.listPreviews("th-a");
    assert.equal(listed.length, 1);
    assert.equal(listed[0].viewport, "desktop");

    const opened = await tr.openPreview("th-a", "http://127.0.0.1:5173", "mobile");
    assert.equal(opened?.viewport, "mobile");
    assert.equal(opened?.width, 390);

    const resized = await tr.resizePreview("th-a", opened!.tabId, "tablet");
    assert.equal(resized?.viewport, "tablet");
    assert.equal(resized?.width, 768);

    assert.equal(await tr.closePreview("th-a", opened!.tabId), true);
    assert.equal(mapT3PreviewSnapshot(null), null);

    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

test("Moonshot #3: Multi-Host FleetManager mounts secondary hosts, tags entities, and routes by agent/gate ID", async () => {
  const fakeListeners = new Map<string, Array<(ev: TransportEvent) => void>>();
  let seq = 0;
  const fm = new FleetManager(() => {
    const id = `t-${++seq}`;
    const list: Array<(ev: TransportEvent) => void> = [];
    fakeListeners.set(id, list);
    return {
      mode: "t3code",
      onEvent: (fn: (ev: TransportEvent) => void) => {
        list.push(fn);
        return () => {};
      },
      connect: async () => {
        for (const fn of list) {
          fn({ type: "status", status: "connected", detail: "ok" });
          fn({
            type: "shell_snapshot",
            agents: [{ ...INITIAL_AGENTS[1], id: `remote-ag-${id}`, name: `Remote-${id}`, repo: `repo-${id}` }],
            gates: [{ ...INITIAL_GATES[0], id: `remote-gate-${id}`, agentId: `remote-ag-${id}` }],
            projects: [{ id: `proj-${id}`, title: `repo-${id}`, workspaceRoot: `/srv/${id}` }]
          });
        }
      },
      disconnect: () => {}
    } as unknown as T3CodeTransport;
  });

  await fm.connectHost({ id: "homelab", label: "Homelab Pi", url: "ws://100.64.0.2:3773/ws" });
  await fm.connectHost({ id: "laptop", label: "MacBook Pro", url: "ws://100.64.0.9:3773/ws" });

  const snap = fm.getSnapshot();
  assert.equal(snap.hosts.length, 2);
  assert.equal(snap.agents.length, 2);
  assert.equal(snap.agents[0].hostId, "homelab");
  assert.equal(snap.agents[0].hostLabel, "Homelab Pi");
  assert.equal(snap.gates[1].hostId, "laptop");
  assert.equal(fm.resolveTransportForAgent("remote-ag-t-2")?.hostId, "laptop");
  assert.equal(fm.resolveTransportForGate("remote-gate-t-1")?.hostId, "homelab");

  fm.disconnectHost("homelab");
  assert.equal(fm.getSnapshot().hosts.length, 1);
  fm.disconnectAll();
  assert.equal(fm.getSnapshot().hosts.length, 0);
});

test("Moonshot #4: Session DVR SQLite + HTTP API + state reconstruction + Markdown post-mortem export", async () => {
  const hive = openHiveDb(":memory:");
  try {
    const sess = hive.createDvrSession({ id: "dvr-t1", title: "Release Sprint", repo: "stage-floor", startedAt: 1000 });
    assert.equal(sess.id, "dvr-t1");

    const ev1 = hive.recordDvrEvent({
      sessionId: "dvr-t1",
      ts: 2000,
      kind: "swarm",
      agentId: "ORCH-01",
      agentName: "Director",
      repo: "stage-floor",
      state: "typing",
      bubble: "launching swarm",
      summary: "Launched 3 isolated worktrees",
      tone: "beacon"
    });
    const ev2 = hive.recordDvrEvent({
      sessionId: "dvr-t1",
      ts: 5000,
      kind: "gate",
      agentId: "CODEX-B",
      agentName: "Verifier",
      repo: "stage-floor",
      state: "alert",
      bubble: "$ cargo test",
      summary: "Approval gate raised",
      tone: "warn"
    });
    assert.ok(ev1.id && ev2.id);

    const httpSrv = createHiveHttpServer(hive, {
      entryScriptPath: "C:/stage-floor/server/hive-mcp/index.mjs",
      host: "127.0.0.1",
      port: 0
    });
    const { url } = await httpSrv.listen();
    try {
      const listRes = (await (await fetch(`${url}/api/hive/dvr/sessions`)).json()) as {
        sessions: Array<{ id: string; eventCount: number }>;
      };
      assert.equal(listRes.sessions.length, 1);
      assert.equal(listRes.sessions[0].eventCount, 2);

      const evsRes = (await (await fetch(`${url}/api/hive/dvr/sessions/dvr-t1/events`)).json()) as {
        events: Array<{ id: string; ts: number; kind: string; agentId: string; agentName: string; repo: string; summary: string }>;
      };
      assert.equal(evsRes.events.length, 2);

      // Reconstruct floor at ts=3000 -> Director typing, Verifier still standby!
      const midFrame = reconstructFloorStateAt(evsRes.events as never, 3000, INITIAL_AGENTS);
      assert.equal(midFrame.agentOverrides["ORCH-01"].state, "typing");
      assert.equal(midFrame.agentOverrides["CODEX-B"].state, "idle");

      // Reconstruct floor at ts=5500 -> Verifier now alert!
      const endFrame = reconstructFloorStateAt(evsRes.events as never, 5500, INITIAL_AGENTS);
      assert.equal(endFrame.agentOverrides["CODEX-B"].state, "alert");

      const md = exportDvrPostMortemMarkdown(sess, buildDemoDvrEvents("dvr-t1", 1000));
      assert.match(md, /Stage Floor session review · Release Sprint/);
      assert.match(md, /## Timeline/);
    } finally {
      await httpSrv.close();
    }
  } finally {
    hive.close();
  }
});

test("Moonshot #5: Living Floor 2.0 real-time sky clock & collision-safe desk layout overrides", () => {
  assert.equal(resolveEffectiveWorldId("auto", "studio", 6), "loft");
  assert.equal(resolveEffectiveWorldId("auto", "studio", 13), "studio");
  assert.equal(resolveEffectiveWorldId("auto", "studio", 18), "bridge");
  assert.equal(resolveEffectiveWorldId("auto", "studio", 23), "bunker");
  assert.equal(resolveEffectiveWorldId("bridge", "studio", 13), "bridge");

  const clamped = validateDeskPosition(-999, 999);
  assert.equal(clamped.x, BULLPEN_SAFE_BOUNDS.minX);
  assert.equal(clamped.y, BULLPEN_SAFE_BOUNDS.maxY);

  const preset = FLOOR_LAYOUT_PRESETS.find((p) => p.id === "u-formation")!;
  const updated = applyFloorLayoutToAgents(INITIAL_AGENTS, { deskPositions: preset.deskPositions });
  const arch = updated.find((a) => a.id === "CLAUDE-A")!;
  assert.equal(arch.seatX, 58);
  assert.equal(arch.seatY, 168);
});

test("Moonshot #7: MockTransport createThread with initialMessage & preview mock lifecycle", async () => {
  const mock = new MockTransport();
  const seen: TransportEvent[] = [];
  mock.onEvent((e) => seen.push(e));
  const ok = await mock.createThread({
    threadId: "SWARM-TEST",
    title: "Pocket Worker",
    repo: "stage-floor",
    providerId: "claude",
    model: "Opus 4.6",
    thinkingLevel: "high",
    permissionMode: "full-access",
    useWorktree: true,
    initialMessage: "Audit mobile triage gestures"
  });
  assert.equal(ok, true);
  assert.ok(seen.some((e) => e.type === "agent_upserted" && e.agent.id === "SWARM-TEST"));
  assert.ok(seen.some((e) => e.type === "turn_added" && e.turn.agentId === "SWARM-TEST"));

  const prevs = await mock.listPreviews("SWARM-TEST");
  assert.equal(prevs.length, 1);
  const opened = await mock.openPreview("SWARM-TEST", "http://127.0.0.1:8080", "mobile");
  assert.equal(opened?.viewport, "mobile");
});

// ---------------------------------------------------------------------------
// 51. Regression hardening: Desk Layout pipeline, Preview CSP/XSS, Watched
//     Streams + initialMessage, Fleet Mesh collision/routing, Swarm lifecycle,
//     DVR bounds/Markdown, Persistence sanitization, Triage safety, CSS tokens
// ---------------------------------------------------------------------------
test("Custom bullpen desk layout pipeline preserves custom seats, moves collision obstacles, and stays clear of printer", () => {
  const preset = FLOOR_LAYOUT_PRESETS.find((p) => p.id === "u-formation")!;
  const layout = { presetId: preset.id, deskPositions: preset.deskPositions };
  const customDesks = buildCustomDesks(layout);
  const movedAgents = applyFloorLayoutToAgents(INITIAL_AGENTS, layout);
  const wing = computeFloorWingLayout(movedAgents, [], { desks: customDesks });
  const arch = wing.visibleAgents.find((a) => a.id === "CLAUDE-A")!;
  assert.equal(arch.seatX, 58, "computeFloorWingLayout must honor custom desk seatX instead of reverting to static DESKS");
  assert.equal(arch.seatY, 168, "computeFloorWingLayout must honor custom desk seatY instead of reverting to static DESKS");

  // Every custom desk footprint (d.x-28..d.x+28, d.y-12..d.y+14) across all presets stays clear of the printer SOLID_PROP
  const printer = SOLID_PROPS.find((p) => p.id === "printer")!;
  for (const p of FLOOR_LAYOUT_PRESETS) {
    for (const d of buildCustomDesks({ presetId: p.id, deskPositions: p.deskPositions })) {
      const overlapsPrinter =
        d.x - 28 < printer.x + printer.w &&
        d.x + 28 > printer.x &&
        d.y - 12 < printer.y + printer.h &&
        d.y + 14 > printer.y;
      assert.equal(overlapsPrinter, false, `Preset ${p.id} desk ${d.id} must not overlap printer prop`);
    }
  }

  // Collision grid moves with custom desks (dynamic obstacles)
  const shiftedLayout = { deskPositions: { "bay-arch": { x: 205, y: 190 } } };
  const shiftedDesks = buildCustomDesks(shiftedLayout);
  const baseGrid = buildCollisionGrid(DESKS);
  const customGrid = buildCollisionGrid(shiftedDesks);
  const newDesk = shiftedDesks.find((d) => d.id === "bay-arch")!;
  const newCellC = Math.floor(newDesk.x / CELL);
  const newCellR = Math.floor(newDesk.y / CELL);
  assert.equal(customGrid[newCellR][newCellC], 1, "Custom desk footprint must be solid in collision grid");
  assert.equal(baseGrid[newCellR][newCellC], 0, "Shifted desk location was open in default grid");

  // StudioFloorCanvas uses floorLayout prop + activeDesksRef + Focus Cam virtualToClient/clientToVirtual
  const canvasSrc = fs.readFileSync(path.resolve("src/components/StudioFloorCanvas.tsx"), "utf8");
  assert.ok(canvasSrc.includes("buildCustomDesks(floorLayout)"), "StudioFloorCanvas computes custom desks from floorLayout");
  assert.ok(canvasSrc.includes("clientToVirtual(e.clientX, e.clientY, rect)"), "Focus Cam context menu uses clientToVirtual");
  assert.ok(canvasSrc.includes("virtualToClient("), "Focus Cam hover/gate popovers use virtualToClient");
  const appSrc = readAppSource();
  assert.ok(appSrc.includes("floorLayout={activeFloorLayout}"), "App passes activeFloorLayout to StudioFloorCanvas");
});

test("Live Preview CSP, URL sanitization, sandbox isolation, and WCAG AA SVG badge contracts", () => {
  // 1. Tauri CSP permits http:/https: preview iframes
  const tauriConf = JSON.parse(fs.readFileSync(path.resolve("src-tauri/tauri.conf.json"), "utf8")) as {
    app?: { security?: { csp?: string } };
  };
  const csp = tauriConf.app?.security?.csp ?? "";
  assert.match(csp, /frame-src[^;]*http:[^;]*https:/, "Tauri CSP must allow http: and https: frame-src for Live Preview");

  // 2. Protocol sanitization blocks dangerous schemes and accepts safe http/https URLs
  assert.equal(sanitizePreviewUrl("javascript:alert(1)"), null);
  assert.equal(sanitizePreviewUrl("JAVASCRIPT:fetch('/x')"), null);
  assert.equal(sanitizePreviewUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(sanitizePreviewUrl("file:///C:/Windows/System32/drivers/etc/hosts"), null);
  assert.equal(sanitizePreviewUrl("blob:https://example.com/1"), null);
  assert.equal(sanitizePreviewUrl("   "), null);
  assert.equal(sanitizePreviewUrl("http://127.0.0.1:4173"), "http://127.0.0.1:4173/");
  assert.equal(sanitizePreviewUrl("https://localhost:3000/app"), "https://localhost:3000/app");
  assert.equal(sanitizePreviewUrl("127.0.0.1:5174"), "http://127.0.0.1:5174/");

  // 3. LivePreviewView omits allow-same-origin, decouples urlInput from iframe src, stabilizes onListPreviews, and guards ORCH-01
  const prevSrc = fs.readFileSync(path.resolve("src/components/LivePreviewView.tsx"), "utf8");
  assert.ok(prevSrc.includes('sandbox="allow-scripts allow-forms allow-popups"'), "Preview iframe must omit allow-same-origin");
  assert.equal(prevSrc.includes("allow-same-origin"), false, "Preview iframe must never combine allow-scripts with allow-same-origin");
  assert.ok(prevSrc.includes("onListPreviewsRef"), "LivePreviewView stabilizes onListPreviews via ref");
  assert.ok(prevSrc.includes("committedUrl"), "LivePreviewView separates committedUrl from urlInput");
  assert.ok(prevSrc.includes('fill="#121417"'), "Preview SVG overlay callouts use WCAG AA dark ink on Beacon fill");
});

test("T3CodeTransport watched/active stream interleaving, synthetic ID filter, plan/checkpoint events, and createThread initialMessage result", async () => {
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = globalThis.fetch;
  try {
    (globalThis as Record<string, unknown>).window = globalThis;
    const sent: Array<{ _tag: string; id?: string; requestId?: string; tag?: string; payload?: Record<string, unknown> }> = [];
    let lastWs: { readyState: number; onmessage: ((ev: { data: string }) => void) | null } | null = null;
    const openSubByReq = new Map<string, string>();

    class FakeInterleaveWs {
      static OPEN = 1;
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(_url: string) {
        lastWs = this;
        queueMicrotask(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
      send(raw: string) {
        const frame = JSON.parse(raw) as { _tag: string; id?: string; requestId?: string; tag?: string; payload?: Record<string, unknown> };
        sent.push(frame);
        if (frame._tag === "Request" && frame.id && frame.tag === "orchestration.subscribeThread") {
          openSubByReq.set(frame.id, String(frame.payload?.threadId ?? ""));
        } else if (frame._tag === "Interrupt" && frame.requestId) {
          openSubByReq.delete(frame.requestId);
        } else if (frame._tag === "Request" && frame.id && frame.tag === "orchestration.dispatchCommand") {
          const p = frame.payload ?? {};
          if (p.type === "thread.create") {
            const reqId = frame.id;
            queueMicrotask(() => {
              this.onmessage?.({
                data: JSON.stringify({ _tag: "Exit", requestId: reqId, exit: { _tag: "Success", value: {} } })
              });
            });
          }
        }
      }
      close() {
        this.readyState = 3;
      }
    }

    (globalThis as Record<string, unknown>).WebSocket = FakeInterleaveWs;
    (globalThis as Record<string, unknown>).fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

    const events: TransportEvent[] = [];
    const tr = new T3CodeTransport();
    tr.onEvent((e) => events.push(e));
    await tr.connect("ws://127.0.0.1:3773/ws");

    // Seed a live project so createThread finds a matching project
    const shellReq = sent.find((f) => f.tag === "orchestration.subscribeShell")!;
    lastWs!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: shellReq.id,
        values: [
          {
            kind: "snapshot",
            snapshot: {
              projects: [{ id: "proj-1", title: "stage-floor", workspaceRoot: "/srv/stage-floor" }],
              threads: []
            }
          }
        ]
      })
    });

    // 1. Interleave subscribeThread("A") -> setWatchedThreads(["A","B","C","ORCH-01"]) -> subscribeThread("B") -> unsubscribeThread("B")
    tr.subscribeThread("A");
    tr.setWatchedThreads(["A", "B", "C", "ORCH-01", "FRONT-01"]);
    const activeSubs1 = [...openSubByReq.values()].sort();
    assert.deepEqual(activeSubs1, ["A", "B", "C"], "Synthetic ORCH-01/FRONT-01 must never be subscribed");

    // Promote B to active thread -> A must resume watched stream and B must NOT have duplicate streams
    tr.subscribeThread("B");
    const activeSubs2 = [...openSubByReq.values()].sort();
    assert.deepEqual(activeSubs2, ["A", "B", "C"], "Promoting watched thread B must interrupt duplicate B and restore watched A");

    // Unsubscribe active thread B -> B must resume watched stream since it is still in desiredWatchedThreadIds
    tr.unsubscribeThread("B");
    const activeSubs3 = [...openSubByReq.values()].sort();
    assert.deepEqual(activeSubs3, ["A", "B", "C"], "Unsubscribing active thread B must restore its watched stream");

    // 2. Watched stream handles checkpoint.captured and runtime-request.updated
    const reqForA = [...openSubByReq.entries()].find(([, tid]) => tid === "A")![0];
    lastWs!.onmessage?.({
      data: JSON.stringify({
        _tag: "Chunk",
        requestId: reqForA,
        values: [
          {
            kind: "event",
            event: {
              type: "checkpoint.captured",
              payload: { id: "cp-1", turnCount: 1, title: "Checkpoint 1", createdAt: "2026-12-11T00:00:00Z" }
            }
          }
        ]
      })
    });
    assert.ok(
      events.some((e) => e.type === "thread_hydrated" && e.agentId === "A" && e.checkpoints.some((c) => c.id === "cp-1")),
      "Watched stream must process checkpoint.captured events"
    );

    // 3. createThread with initialMessage awaits sendTurn and dispatches message.dispatch
    const createdOk = await tr.createThread({
      threadId: "th-init-1",
      title: "Init Worker",
      repo: "stage-floor",
      providerId: "claude",
      model: "claude-opus-4-6",
      thinkingLevel: "high",
      permissionMode: "full-access",
      initialMessage: "Run the test suite"
    });
    assert.equal(createdOk, true);
    assert.ok(
      sent.some((f) => f.tag === "orchestration.dispatchCommand" && f.payload?.type === "message.dispatch" && f.payload?.threadId === "th-init-1"),
      "createThread must dispatch initialMessage before resolving"
    );

    // 4. MissionControlView uses stable ref instead of callback prop in useEffect deps
    const mcSrc = fs.readFileSync(path.resolve("src/components/MissionControlView.tsx"), "utf8");
    assert.ok(mcSrc.includes("onWatchedRef"), "MissionControlView stabilizes onWatchedAgentsChange via ref");
    assert.ok(mcSrc.includes("}, [watchedKey]);"), "MissionControlView effect depends only on watchedKey");

    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }
});

test("Multi-Host FleetManager isolates colliding IDs across hosts, forwards streaming/PTY/diff events, unscopes RPCs, and cleans up failed connects", async () => {
  const listenersByHost: Array<Array<(ev: TransportEvent) => void>> = [];
  const callsByHost: Array<Array<{ method: string; args: unknown[] }>> = [];
  let seq = 0;

  const fm = new FleetManager(() => {
    const idx = seq++;
    const listeners: Array<(ev: TransportEvent) => void> = [];
    const calls: Array<{ method: string; args: unknown[] }> = [];
    listenersByHost.push(listeners);
    callsByHost.push(calls);
    return {
      mode: "t3code",
      onEvent: (fn: (ev: TransportEvent) => void) => {
        listeners.push(fn);
        return () => {};
      },
      connect: async (url: string) => {
        if (url.includes("unreachable")) throw new Error("ECONNREFUSED");
        for (const fn of listeners) {
          fn({ type: "status", status: "connected", detail: "ok" });
          // Deliberately identical raw IDs across BOTH hosts!
          fn({
            type: "shell_snapshot",
            agents: [{ ...INITIAL_AGENTS[1], id: "th-shared", projectId: "proj-shared", name: `Worker-${idx}`, repo: "shared-repo" }],
            gates: [{ ...INITIAL_GATES[0], id: "gate-shared", agentId: "th-shared" }],
            projects: [{ id: "proj-shared", title: "shared-repo", workspaceRoot: `/srv/h${idx}` }]
          });
        }
      },
      disconnect: () => {
        calls.push({ method: "disconnect", args: [] });
      },
      sendTurn: async (id: string, text: string) => {
        calls.push({ method: "sendTurn", args: [id, text] });
        return true;
      },
      resolveGate: async (id: string, dec: string) => {
        calls.push({ method: "resolveGate", args: [id, dec] });
        return true;
      },
      setWatchedThreads: (ids: string[]) => {
        calls.push({ method: "setWatchedThreads", args: [ids] });
      }
    } as unknown as T3CodeTransport;
  });

  const observedEvents: TransportEvent[] = [];
  fm.onChange((p) => {
    if (p.event?.raw) observedEvents.push(p.event.raw);
  });

  await fm.connectHost({ id: "h1", label: "Homelab", url: "ws://100.64.0.2:3773/ws" });
  await fm.connectHost({ id: "h2", label: "Laptop", url: "ws://100.64.0.9:3773/ws" });

  // Colliding raw IDs become distinct fleet-scoped IDs (zero dropped entries!)
  const snap = fm.getSnapshot();
  assert.equal(snap.agents.length, 2);
  assert.equal(snap.projects.length, 2);
  assert.equal(snap.gates.length, 2);
  assert.equal(snap.agents[0].id, makeFleetScopedId("h1", "th-shared"));
  assert.equal(snap.agents[1].id, makeFleetScopedId("h2", "th-shared"));
  assert.deepEqual(parseFleetScopedId(snap.agents[1].id), { hostId: "h2", rawId: "th-shared" });

  // RPC calls strip the fleet scope back to raw wire IDs on the exact owning host
  const h2Target = fm.resolveTransportForAgent(snap.agents[1].id)!;
  assert.equal(h2Target.hostId, "h2");
  await h2Target.transport.sendTurn(snap.agents[1].id, "hello laptop");
  assert.deepEqual(callsByHost[1][0], { method: "sendTurn", args: ["th-shared", "hello laptop"] });

  const h1Gate = fm.resolveTransportForGate(snap.gates[0].id)!;
  await h1Gate.transport.resolveGate(snap.gates[0].id, "approved", false);
  assert.deepEqual(callsByHost[0][0], { method: "resolveGate", args: ["gate-shared", "approved"] });

  // setWatchedThreads routes scoped IDs to their owning secondary transports as raw IDs
  fm.setWatchedThreads([snap.agents[1].id]);
  assert.deepEqual(callsByHost[0][callsByHost[0].length - 1], { method: "setWatchedThreads", args: [[]] });
  assert.deepEqual(callsByHost[1][callsByHost[1].length - 1], { method: "setWatchedThreads", args: [["th-shared"]] });

  // Secondary streaming events (turn_upserted, pty_chunk, diff_loaded) are scoped and forwarded
  listenersByHost[1][0]({ type: "pty_chunk", agentId: "th-shared", chunk: "ok\n" });
  assert.ok(observedEvents.some((e) => e.type === "pty_chunk" && e.agentId === makeFleetScopedId("h2", "th-shared")));

  // Failed connectHost cleans up its transport and does not leak an orphaned host entry
  const failOk = await fm.connectHost({ id: "h-bad", label: "Offline", url: "ws://unreachable:3773/ws" });
  assert.equal(failOk, false);
  assert.equal(fm.getSnapshot().hosts.length, 2);
  assert.ok(callsByHost[2].some((c) => c.method === "disconnect"), "Failed connectHost must disconnect its transport");

  fm.disconnectAll();
  assert.equal(fm.getSnapshot().hosts.length, 0);
});

test("Director Swarm prevents launching false-settle, marks all-failed runs failed, and generates unique worktree branches", () => {
  const opts = {
    repo: "stage-floor",
    providers: INITIAL_PROVIDERS,
    tiers: INITIAL_TIERS,
    modelCatalog: DEFAULT_MODEL_CATALOG,
    autoVerify: true
  };
  const w1 = decomposeSwarmBrief("Build OAuth PKCE flow", opts);
  const w2 = decomposeSwarmBrief("Build OAuth PKCE flow", opts);
  assert.notEqual(w1[0].branch, w2[0].branch, "Repeated swarm briefs must generate unique worktree branch names");

  // 1. Workers in status: "launching" must NEVER false-settle even if agent appears idle > 10s
  const launchingRun = {
    id: "sw-launch",
    brief: "Slow worktree test",
    repo: "stage-floor",
    createdAt: Date.now() - 10_000,
    autoVerify: true,
    verifierSpawned: false,
    status: "running" as const,
    workers: w1.map((w) => ({
      ...w,
      status: w.deferred ? ("pending" as const) : ("launching" as const),
      launchedAt: Date.now() - 10_000
    }))
  };
  const idleAgents = w1.map((w) => ({ ...INITIAL_AGENTS[1], id: w.threadId, state: "idle" as const }));
  const rLaunching = reconcileSwarmRunWithAgents(launchingRun, idleAgents);
  assert.equal(rLaunching.shouldSpawnVerifier, null, "Must never spawn Verifier while builders are still launching");
  assert.equal(rLaunching.nextRun.status, "running");

  // 2. All-failed builders must mark run "failed" and NEVER spawn Verifier or mark "completed"
  const failedRun = {
    ...launchingRun,
    workers: w1.map((w) => ({
      ...w,
      status: w.deferred ? ("pending" as const) : ("failed" as const)
    }))
  };
  const rFailed = reconcileSwarmRunWithAgents(failedRun, []);
  assert.equal(rFailed.shouldSpawnVerifier, null, "Must never spawn Verifier when 100% of builders failed");
  assert.equal(rFailed.nextRun.status, "failed", "All-failed run must report status 'failed', not 'completed'");
});

test("Session DVR hardening: out-of-range timestamps, newest-500 retrieval, Markdown pipe/fence escaping, and persistence/CSS/triage guards", () => {
  const hive = openHiveDb(":memory:");
  try {
    // 1. Huge/negative timestamps never throw RangeError
    const hugeEv = hive.recordDvrEvent({
      sessionId: "dvr-fuzz",
      ts: 9999999999999999,
      kind: "invalid_kind",
      state: "invalid_state",
      summary: "huge ts"
    });
    assert.ok(Number.isFinite(hugeEv.ts) && hugeEv.ts < 4_102_444_800_000);
    assert.equal(hugeEv.kind, "agent_state");
    assert.equal(hugeEv.state, undefined);

    // 2. >500 events returns the NEWEST 500 in chronological order (never dropping recent events)
    hive.createDvrSession({ id: "dvr-510", title: "Long Sprint", repo: "stage-floor", startedAt: 1000 });
    for (let i = 1; i <= 510; i++) {
      hive.recordDvrEvent({
        id: `ev-${i}`,
        sessionId: "dvr-510",
        ts: 1000 + i * 10,
        kind: "turn",
        agentId: "CLAUDE-A",
        agentName: "Architect",
        summary: `Step ${i}`
      });
    }
    const recent = hive.getDvrEvents("dvr-510", { limit: 500 });
    assert.equal(recent.length, 500);
    assert.equal(recent[0].id, "ev-11", "Newest-500 window must start at ev-11");
    assert.equal(recent[499].id, "ev-510", "Newest-500 window must include latest ev-510");

    // 3. Markdown post-mortem escapes pipes/newlines in agentName & raises backtick fence around triple backticks
    const md = exportDvrPostMortemMarkdown(
      { id: "dvr-esc", title: "Escape Test", repo: "stage-floor", startedAt: 1000, endedAt: 2000, eventCount: 1 },
      [
        {
          id: "e1",
          sessionId: "dvr-esc",
          ts: 1500,
          kind: "tool",
          agentId: "A|1",
          agentName: "Bot | One\nLine2",
          repo: "stage-floor",
          summary: "ran `cmd` | ok",
          detail: "before\n```sh\necho hi\n```\nafter"
        }
      ]
    );
    assert.ok(md.includes("Bot \\| One Line2"), "Markdown table must escape pipes and newlines in agentName");
    assert.ok(md.includes("````text"), "Markdown detail fence must expand past triple backticks inside body");
  } finally {
    hive.close();
  }

  // 4. Persistence sanitizes corrupt floorLayouts (strips null/invalid entries and clamps coords)
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    }
  };
  mockStorage.setItem(
    "stage-floor:workspace:v1",
    JSON.stringify({
      version: 1,
      settings: {
        floorLayouts: {
          "stage-floor": {
            deskPositions: {
              "bay-arch": "bad",
              "bay-verify": null,
              "bay-ui": { x: -500, y: 999 }
            }
          }
        }
      }
    })
  );
  const loaded = loadPersistedWorkspace(mockStorage);
  assert.equal(loaded?.settings?.floorLayouts?.["stage-floor"]?.deskPositions?.["bay-arch"], undefined);
  assert.equal(loaded?.settings?.floorLayouts?.["stage-floor"]?.deskPositions?.["bay-verify"], undefined);
  assert.deepEqual(loaded?.settings?.floorLayouts?.["stage-floor"]?.deskPositions?.["bay-ui"], {
    x: BULLPEN_SAFE_BOUNDS.minX,
    y: BULLPEN_SAFE_BOUNDS.maxY
  });

  // Include the vendored brand tokens consumed by the studio.
  const rfsCss = ["src/styles/rfs.css", "docs/assets/rfs.css", "docs/assets/rfs-components.css"]
    .map(file => fs.readFileSync(path.resolve(file), "utf8")).join("\n");
  const appCss = ["src/styles/app.css", "src/styles/directory.css", "src/styles/rfs.css"]
    .map(file => fs.readFileSync(path.resolve(file), "utf8")).join("\n");
  const definedVars = new Set([...rfsCss.matchAll(/(--rfs-[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  const usedVars = new Set([...appCss.matchAll(/var\(\s*(--rfs-[a-z0-9-]+)\s*\)/gi)].map((m) => m[1]));
  const undefinedVars = [...usedVars].filter((v) => !definedVars.has(v));
  assert.deepEqual(undefinedVars, [], `Undefined --rfs-* CSS tokens in app.css: ${undefinedVars.join(", ")}`);

  // 6. PocketTriageDeck cancels safely on pointercancel and tracks grabbed dragGateId
  const triageSrc = fs.readFileSync(path.resolve("src/components/PocketTriageDeck.tsx"), "utf8");
  assert.ok(triageSrc.includes("onPointerCancel={handlePointerCancel}"), "PocketTriageDeck must reset drag on pointercancel");
  assert.ok(triageSrc.includes("dragGateId === topGate.id"), "PocketTriageDeck must verify grabbed gate ID before committing swipe");
});

test("FleetManager project-level RPC routing & T3CodeTransport createThread awaits sendTurn failure", async () => {
  // 1. Multi-Host FleetManager resolves & unscopes project-level Pin/Archive/Delete RPCs
  const callsByHost: Array<Array<{ method: string; args: unknown[] }>> = [];
  let seq = 0;
  const fm = new FleetManager(() => {
    const idx = seq++;
    const listeners: Array<(ev: TransportEvent) => void> = [];
    const calls: Array<{ method: string; args: unknown[] }> = [];
    callsByHost.push(calls);
    return {
      mode: "t3code",
      onEvent: (fn: (ev: TransportEvent) => void) => {
        listeners.push(fn);
        return () => {};
      },
      connect: async () => {
        for (const fn of listeners) {
          fn({ type: "status", status: "connected", detail: "ok" });
          fn({
            type: "shell_snapshot",
            agents: [],
            gates: [],
            projects: [{ id: "proj-shared", title: `repo-${idx}`, workspaceRoot: `/srv/h${idx}` }]
          });
        }
      },
      disconnect: () => {},
      setProjectPinned: async (id: string, pinned: boolean) => {
        calls.push({ method: "setProjectPinned", args: [id, pinned] });
        return true;
      },
      setProjectArchived: async (id: string, archived: boolean) => {
        calls.push({ method: "setProjectArchived", args: [id, archived] });
        return true;
      },
      deleteProject: async (id: string, force: boolean) => {
        calls.push({ method: "deleteProject", args: [id, force] });
        return true;
      }
    } as unknown as T3CodeTransport;
  });

  await fm.connectHost({ id: "h1", label: "Homelab", url: "ws://100.64.0.2:3773/ws" });
  await fm.connectHost({ id: "h2", label: "Laptop", url: "ws://100.64.0.9:3773/ws" });

  const scopedProjH2 = makeFleetScopedId("h2", "proj-shared");
  const target = fm.resolveTransportForProject(scopedProjH2);
  assert.ok(target && target.hostId === "h2", "resolveTransportForProject must match fleet-scoped project ID");
  await target.transport.setProjectPinned?.(scopedProjH2, true);
  await target.transport.setProjectArchived?.(scopedProjH2, true);
  await target.transport.deleteProject?.(scopedProjH2, true);
  assert.deepEqual(callsByHost[1], [
    { method: "setProjectPinned", args: ["proj-shared", true] },
    { method: "setProjectArchived", args: ["proj-shared", true] },
    { method: "deleteProject", args: ["proj-shared", true] }
  ]);
  assert.equal(callsByHost[0].length, 0, "Secondary host project RPCs must never leak to another host");
  fm.disconnectAll();

  // 2. T3CodeTransport.createThread awaits sendTurn and surfaces failure when initialMessage dispatch fails
  const origWs = (globalThis as Record<string, unknown>).WebSocket;
  const origWin = (globalThis as Record<string, unknown>).window;
  const origFetch = globalThis.fetch;
  try {
    (globalThis as Record<string, unknown>).window = {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
      cancelAnimationFrame: (id: number) => clearTimeout(id)
    };
    globalThis.fetch = (async () => ({
      ok: true,
      json: async () => ({ authenticated: true })
    })) as unknown as typeof fetch;

    class MockWSFailInitial {
      static OPEN = 1;
      static CLOSED = 3;
      readyState = 1;
      onopen?: () => void;
      onmessage?: (ev: { data: string }) => void;
      onclose?: () => void;
      onerror?: () => void;
      constructor() {
        queueMicrotask(() => this.onopen?.());
      }
      send(raw: string) {
        const msg = JSON.parse(raw) as { _tag?: string; id?: string; tag?: string; payload?: Record<string, unknown> };
        if (msg._tag !== "Request" || !msg.id) return;
        const reply = (value: unknown) =>
          queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ _tag: "Exit", requestId: msg.id, exit: { _tag: "Success", value } }) }));
        const fail = (message: string) =>
          queueMicrotask(() =>
            this.onmessage?.({
              data: JSON.stringify({
                _tag: "Exit",
                requestId: msg.id,
                exit: { _tag: "Failure", cause: { _tag: "Fail", error: { message } } }
              })
            })
          );
        if (msg.tag === "server.getConfig") {
          reply({
            cwd: "/ws",
            providers: [{ provider: "claudeAgent", enabled: true, status: "ready", models: [{ slug: "claude-opus-4-6", name: "Opus 4.6" }] }]
          });
        } else if (msg.tag === "orchestration.getSnapshot") {
          reply({ snapshotSequence: 1, projects: [{ id: "p-1", title: "stage-floor", workspaceRoot: "/ws/sf", defaultModelSelection: null }], threads: [] });
        } else if (msg.tag === "orchestration.dispatchCommand") {
          if (msg.payload?.type === "message.dispatch") {
            fail("Simulated initial turn dispatch failure");
          } else {
            reply({ ok: true });
          }
        } else {
          reply({ ok: true });
        }
      }
      close() {
        this.readyState = 3;
      }
    }

    (globalThis as Record<string, unknown>).WebSocket = MockWSFailInitial;
    const tr = new T3CodeTransport();
    await tr.connect("ws://127.0.0.1:3773/ws");
    const created = await tr.createThread({
      threadId: "th-fail-init",
      title: "Fail Init Worker",
      repo: "stage-floor",
      providerId: "claude",
      model: "claude-opus-4-6",
      thinkingLevel: "high",
      permissionMode: "full-access",
      initialMessage: "Should fail because sendTurn fails"
    });
    assert.equal(created, false, "createThread must return false when awaited initialMessage sendTurn fails");
    tr.disconnect();
  } finally {
    (globalThis as Record<string, unknown>).WebSocket = origWs;
    (globalThis as Record<string, unknown>).window = origWin;
    (globalThis as Record<string, unknown>).fetch = origFetch;
  }

  const threadsSrc = fs.readFileSync(path.resolve("src/transport/t3/rpc/threads.ts"), "utf8");
  assert.ok(threadsSrc.includes("input.useWorktree ? 25000 : 8000"), "Worktree creation must use 25s RPC timeout");
});

test("Hardening & mutation regression suite: DVR session bounds, printer clearance, SSE, Tauri guards, and UI wiring", () => {
  // 1. Both createDvrSession and recordDvrEvent clamp extreme timestamps independently
  const hive = openHiveDb(":memory:");
  try {
    const sess = hive.createDvrSession({ id: "dvr-clamp-sess", title: "Bounds", repo: "stage-floor", startedAt: 9999999999999999 });
    assert.ok(Number.isFinite(sess.startedAt) && sess.startedAt < 4_102_444_800_000, "createDvrSession must clamp absurd future timestamps");
    const sessNeg = hive.createDvrSession({ id: "dvr-clamp-neg", title: "Neg", repo: "stage-floor", startedAt: -5000 });
    assert.ok(sessNeg.startedAt >= 0 && sessNeg.startedAt < 4_102_444_800_000, "createDvrSession must clamp negative timestamps");
  } finally {
    hive.close();
  }

  // 2. Printer-bay clearance on explicit drag coordinate x=306
  const clamped = validateDeskPosition(306, 170);
  assert.ok(clamped.x <= 252, `validateDeskPosition(306, 170) must keep bullpen clear of printer bay (got x=${clamped.x})`);

  // 3. Source invariants covering UI & integration wiring paths
  const appSrc = readAppSource();
  assert.ok(appSrc.includes("fleetRef.current?.setWatchedThreads(secondaryIds)"), "App must route secondary watched threads to FleetManager");
  assert.ok(appSrc.includes("resolveProjectTransport"), "App must route Fleet Mesh Pin/Archive/Delete floor RPCs via resolveProjectTransport");
  assert.ok(appSrc.includes("for (const p of fleetProjects)"), "pinnedRepoSet must include pinned secondary Fleet Mesh floors");
  assert.ok(appSrc.includes(".sort((a, b) => a.num - b.num)"), "Command Palette bay entries must render in numerical order");
  assert.ok(appSrc.includes("stageMainRef.current.scrollTop = 0"), "App must reset main scroll position on view switches");
  const createIdx = appSrc.indexOf("await targetTransport.createThread(");
  const stampIdx = appSrc.indexOf("launchedAt: Date.now()", createIdx);
  assert.ok(createIdx > 0 && stampIdx > createIdx, "Director Swarm must stamp launchedAt AFTER createThread resolves");

  const mcSrc = fs.readFileSync(path.resolve("src/components/MissionControlView.tsx"), "utf8");
  assert.ok(
    mcSrc.includes('id !== "ORCH-01" && id !== "FRONT-01"'),
    "MissionControlView must exclude synthetic ORCH-01/FRONT-01 from watchedKey"
  );

  const previewSrc = fs.readFileSync(path.resolve("src/components/LivePreviewView.tsx"), "utf8");
  assert.ok(previewSrc.includes("onListPreviewsRef"), "LivePreviewView must stabilize onListPreviews via ref");
  assert.ok(!previewSrc.includes("Snap & Annotate") && !previewSrc.includes("Snap &amp; Annotate"), "LivePreviewView must not contain stale Snap & Annotate copy");
  assert.ok(!previewSrc.includes("annotated PNG"), "LivePreviewView must accurately describe Viewport Region Overlay instead of annotated PNG");

  const canvasSrc = fs.readFileSync(path.resolve("src/components/StudioFloorCanvas.tsx"), "utf8");
  assert.ok(canvasSrc.includes("gridRef.current = buildCollisionGrid(activeDesks)"), "StudioFloorCanvas must dynamically rebuild collision grid from activeDesks");

  const httpApiSrc = fs.readFileSync(path.resolve("server/hive-mcp/http-api.mjs"), "utf8");
  assert.ok(httpApiSrc.includes('broadcastUpdate("dvr")'), "Hive HTTP API must broadcast SSE dvr updates");

  const notifySrc = fs.readFileSync(path.resolve("src/engine/notify.ts"), "utf8");
  assert.ok(notifySrc.includes("isPermissionGranted") && notifySrc.includes("requestPermission"), "notify.ts must verify and request Tauri notification permission");

  const bridgeSrc = fs.readFileSync(path.resolve("src/engine/desktop-bridge.ts"), "utf8");
  assert.ok(bridgeSrc.includes("let disposed = false"), "desktop-bridge.ts must guard async event listener setup against StrictMode unmount");

  const modalsSrc = fs.readFileSync(path.resolve("src/components/Modals.tsx"), "utf8");
  assert.ok(modalsSrc.includes("extractPairingInput(token)"), "ConnectServerModal Fleet Mesh mount must parse pairing links via extractPairingInput");
  assert.ok(!modalsSrc.includes('className={`dot '), "ConnectServerModal must not render unstyled .dot indicators");

  const hqSrc = fs.readFileSync(path.resolve("src/components/BuildingDirectoryView.tsx"), "utf8");
  assert.ok(hqSrc.includes("s.hostId ?? s.agents[0]?.hostId"), "BuildingDirectoryView host filter must honor s.hostId for zero-thread suites");

  const proSrc = fs.readFileSync(path.resolve("src/components/ProSuiteViews.tsx"), "utf8");
  assert.ok(proSrc.includes('filter !== "resolved"'), "ApprovalInboxView must hide PocketTriageDeck on resolved filter");
  assert.ok(proSrc.includes("topTriageGateId"), "ApprovalInboxView must deduplicate top pending gate shown in PocketTriageDeck");
  assert.ok(proSrc.includes("onOpenThread"), "ApprovalInboxView must wire PocketTriageDeck inspection to onOpenThread");
  assert.ok(proSrc.includes("setSwarmRepo("), "DirectorRoutingView must sync swarmRepo when activeRepo/repos change");

  const designerSrc = fs.readFileSync(path.resolve("src/components/StudioDesignerModal.tsx"), "utf8");
  assert.ok(designerSrc.includes("if (restored) setDraftApp({ ...restored })"), "StudioDesignerModal Reset Look must update draftApp preview");
  assert.ok(designerSrc.includes("#261C2C") && designerSrc.includes("#DCA078"), "StudioDesignerModal swatches must include default Architect hair & skin tones");

  const dvrBarSrc = fs.readFileSync(path.resolve("src/components/SessionDvrBar.tsx"), "utf8");
  assert.ok(dvrBarSrc.includes("[REPLAY]"), "SessionDvrBar must render explicit [REPLAY] indicator");
});

test("Cyclorama Dawn brand CSS invariants: WCAG AA >= 4.5:1 disabled contrast, 4px terminal badges, and responsive cascade order", () => {
  const rfsCss = fs.readFileSync(path.resolve("src/styles/rfs.css"), "utf8");
  const appCss = fs.readFileSync(path.resolve("src/styles/app.css"), "utf8");

  // 1. Zero 999px pill badges anywhere in app.css, zero 50% circular .rfs-live-dot
  assert.equal(/border-radius\s*:\s*999px/i.test(appCss), false, "app.css must not use 999px pill badges");
  const liveDotMatch = appCss.match(/\.rfs-live-dot\s*\{[^}]*\}/);
  assert.ok(liveDotMatch && !/border-radius\s*:\s*50%/i.test(liveDotMatch[0]), ".rfs-live-dot must use square/2px geometry, not 50% circle");

  // 2. .rfs-jump-latest must not negatively overlap .rfs-live-activity-bar
  const jumpMatch = appCss.match(/\.rfs-jump-latest\s*\{[^}]*\}/);
  assert.ok(jumpMatch && !/margin-top\s*:\s*-/.test(jumpMatch[0]), ".rfs-jump-latest must not use negative margin-top that overlaps live bar");

  // 3. Disabled buttons must never rely on washed-out opacity: 0.45 / 0.72 and must hit WCAG AA >= 4.5:1 in Dark & Light
  assert.equal(/\.rfs-btn:disabled[^}]*opacity\s*:\s*0\.[1-8]/i.test(rfsCss), false, "rfs.css disabled buttons must not use low opacity");
  assert.equal(/\.rfs-btn-primary:disabled[^}]*opacity\s*:\s*0\.[1-8]/i.test(appCss), false, "app.css disabled primary buttons must not use low opacity");

  const relLum = (hex: string): number => {
    const clean = hex.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((o) => {
      const c = parseInt(clean.slice(o, o + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (fg: string, bg: string): number => {
    const [l1, l2] = [relLum(fg), relLum(bg)].sort((a, b) => b - a);
    return (l1 + 0.05) / (l2 + 0.05);
  };
  const shared = fs.readFileSync(path.resolve("docs/assets/rfs.css"), "utf8");
  assert.match(rfsCss, /@import "\.\.\/\.\.\/docs\/assets\/rfs\.css"/);
  assert.match(rfsCss, /--rfs-surface-2:\s*var\(--rfs-raised\)/);
  assert.match(rfsCss, /\.rfs-btn\.rfs-btn:disabled\s*\{[^}]*background:\s*var\(--rfs-surface-2\);[^}]*color:\s*var\(--rfs-mute\)/);
  const pickHex = (blk: string, name: string) => blk.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";

  const darkRatio = contrast(pickHex(shared, "--rfs-mute-dark"), pickHex(shared, "--rfs-raised-dark"));
  const lightRatio = contrast(pickHex(shared, "--rfs-mute-light"), pickHex(shared, "--rfs-raised-light"));
  assert.ok(darkRatio >= 4.5, `Dark disabled contrast must be >= 4.5:1 (got ${darkRatio.toFixed(2)}:1)`);
  assert.ok(lightRatio >= 4.5, `Light disabled contrast must be >= 4.5:1 (got ${lightRatio.toFixed(2)}:1)`);

  // The base rule precedes the coarse-pointer override. Every button size
  // inherits the same 44px touch target, even in the collapsible sidebar.
  const baseBtnSmIdx = appCss.indexOf(".rfs-btn-sm {");
  const mediaTouchIdx = appCss.indexOf("@media (max-width: 960px), (pointer: coarse)");
  assert.ok(baseBtnSmIdx > 0 && mediaTouchIdx > baseBtnSmIdx);
  const touch = appCss.slice(mediaTouchIdx);
  assert.match(touch, /--studio-control:\s*44px/);
  assert.match(touch, /\.rfs-btn,[^{]+\{[^}]*min-block-size:\s*var\(--studio-control\)/);
});

test("Web sandbox stays offline until paired and reconnect never switches hosts", () => {
  for (const url of ["", "127.0.0.1:3774", "https://example.org/studio/"]) {
    assert.equal(validHiveAddress(url), true, url);
  }
  for (const hiveUrl of ["ws://example.org", "https://", "http://127.0.0.1:78000", "https://user@example.org", "example.org?token=demo", "example.org#token"]) {
    assert.equal(validHiveAddress(hiveUrl), false, hiveUrl);
    assert.equal(hiveEndpoint({ ...DEFAULT_SETTINGS, hiveUrl, syncHive: true }, true), null);
  }
  assert.equal(reconnectEnabled(DEFAULT_SETTINGS), true);
  assert.equal(reconnectEnabled({ ...DEFAULT_SETTINGS, offlineStartup: true }), false);
  assert.equal(hiveEndpoint({ ...DEFAULT_SETTINGS, autoConnectLastServer: false }, true), null);
  assert.equal(startupProfile(DEFAULT_SETTINGS, false), undefined);
  assert.equal(hiveEndpoint(DEFAULT_SETTINGS, false), null);
  assert.equal(startupProfile(DEFAULT_SETTINGS, true)?.id, "local");
  assert.equal(hiveEndpoint(DEFAULT_SETTINGS, true), "http://127.0.0.1:3774");
  const paired = { id: "studio", url: "wss://studio.example/ws", label: "Studio", token: "fixture" };
  const settings = { ...DEFAULT_SETTINGS, lastConnectedUrl: paired.url, serverProfiles: [...DEFAULT_SETTINGS.serverProfiles, paired] };
  assert.deepEqual(startupProfile(settings, false), paired);
  assert.equal(startupProfile({ ...settings, autoConnectLastServer: false }, true), undefined);
  assert.equal(startupProfile({ ...settings, offlineStartup: true }, true), undefined);
  assert.equal(startupProfile({ ...settings, lastConnectedUrl: "demo://local" }, true), undefined);
  const hive = { ...settings, hiveUrl: "https://hive.example/" };
  assert.equal(hiveEndpoint(hive, false), null);
  assert.equal(hiveEndpoint({ ...hive, syncHive: true }, false), "https://hive.example");
  assert.equal(hiveEndpoint({ ...hive, syncHive: false }, true), null);
});

test("Local launchers use their actual ports and leave explicit addresses and pairing tokens alone", () => {
  const ports = { t3Port: 4123, hivePort: 4124 };
  const local = localDefaults(DEFAULT_SETTINGS, ports);
  assert.equal(startupProfile(local, true)?.url, "ws://127.0.0.1:4123/ws");
  assert.equal(hiveEndpoint(local, true), "http://127.0.0.1:4124");
  assert.equal(startupProfile(DEFAULT_SETTINGS, true)?.url, "ws://127.0.0.1:3773/ws");
  const paired = { ...DEFAULT_SETTINGS.serverProfiles[1]!, token: "fixture-only" };
  const user = localDefaults({ ...DEFAULT_SETTINGS, serverProfiles: [paired], hiveUrl: "https://hive.example/" }, ports);
  assert.deepEqual(startupProfile(user, true), paired);
  assert.equal(hiveEndpoint(user, true), "https://hive.example");
  const invalid = localDefaults(DEFAULT_SETTINGS, { t3Port: NaN, hivePort: 65536 });
  assert.equal(hiveEndpoint(invalid, true), "http://127.0.0.1:3774");
  assert.equal(startupProfile(invalid, true)?.url, "ws://127.0.0.1:3773/ws");
});

// Waits for a command to end however long a busy computer takes, or stops it once it starts a service.
const runCommand = (args: string[], env: Record<string, string>, signal: AbortSignal, cwd = path.resolve(import.meta.dirname, "..")) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd, windowsHide: true, signal, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", ...env }
    });
    const output = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"] as const) {
      child[name].setEncoding("utf8").on("data", chunk => {
        output[name] += chunk;
        if (/^\[i\] Stage Floor$|Hive is listening/m.test(output[name])) child.kill();
      });
    }
    child.on("error", reject);
    child.on("close", status => resolve({ status, ...output }));
  });

test("Launcher help and invalid settings leave services and user data alone", { timeout: 300_000 }, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "stage-floor-help-"));
  const db = path.join(temp, "hive.db");
  const run = (script: string, args: string[], extra = {}) =>
    runCommand([script, ...args], { STAGEFLOOR_HIVE_DB: db, ...extra }, t.signal);
  const studio = "scripts/launch-studio.mjs";
  const hive = "server/hive-mcp/index.mjs";
  try {
    for (const script of [studio, hive]) {
      const help = await run(script, ["--help"]);
      assert.equal(help.status, 0, help.stderr);
      assert.match(help.stdout, /^\[i\] Usage/);
      assert.ok(!help.stdout.includes("\x1b"));
      const usage = await run(script, ["--unknown"]);
      assert.equal(usage.status, 2, usage.stderr);
      assert.match(usage.stderr, /^\[x\]/m);
    }
    assert.equal((await run(hive, ["--stdio", "--http"])).status, 2);
    assert.equal((await run(hive, ["--http"], { STAGEFLOOR_HIVE_PORT: "98765" })).status, 2);
    assert.equal((await run(studio, [], { T3CODE_PORT: "bad" })).status, 2);
    assert.equal((await run(studio, [], { T3CODE_PORT: "8000", STAGEFLOOR_UI_PORT: "8000" })).status, 2);
    const snippets = await run(hive, ["--print-configs"]);
    assert.equal(snippets.status, 0);
    assert.equal(snippets.stdout.match(/^\[i\]/gm)?.length, 4);
    assert.equal(fs.existsSync(db), false);
  } finally {
    fs.rmSync(temp, { force: true, recursive: true });
  }
});

test("Hive reports an occupied port to its caller instead of crashing the launcher", async () => {
  const db = openHiveDb(":memory:");
  const first = createHiveHttpServer(db, { entryScriptPath: "index.mjs", port: 0 });
  try {
    const { port } = await first.listen();
    const second = createHiveHttpServer(db, { entryScriptPath: "index.mjs", port });
    try {
      await assert.rejects(second.listen(), { code: "EADDRINUSE" });
      assert.equal(first.server.listening, true);
    } finally {
      await second.close();
    }
  } finally {
    await first.close();
    db.close();
  }
});

test("Replay stays in bounds for short sessions and simultaneous events", () => {
  const sample = buildDemoDvrEvents("review", 1000)[0];
  const events = [3000, 3000, 3240].map((ts, index) => ({ ...sample, ts, id: String(index) }));
  assert.equal(sessionStops([], 0).activeIdx, -1);
  assert.equal(sessionStops(events, 2999).active, undefined);
  assert.equal(sessionStops(events, 3000).active.id, "1");
  assert.equal(sessionStops(events, 3000).previous, undefined);
  assert.equal(sessionStops(events, 3000).next.ts, 3240);
  assert.equal(sessionStops(events, 3170).previous?.ts, 3000);
  assert.equal(sessionStops(events, 3240).previous?.ts, 3000);
  assert.equal(sessionStops(events, 4000).next, undefined);
});

const hiveRequest = (port: number, route: string, { host = "127.0.0.1", method = "GET", headers = {}, body }: {
  host?: string; method?: string; headers?: Record<string, string>; body?: unknown;
} = {}) => new Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
  const req = http.request({
    host, port, path: route, method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers }
  }, res => {
    let text = "";
    res.setEncoding("utf8");
    res.on("data", chunk => { text += chunk; });
    res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text, headers: res.headers }));
  });
  req.on("error", reject);
  req.end(body === undefined ? undefined : JSON.stringify(body));
});

test("Hive accepts the studio and its native shells but no other local page", async () => {
  const db = openHiveDb(":memory:");
  const refused: string[] = [];
  const srv = createHiveHttpServer(db, {
    port: 0, uiPort: 5174, authToken: "", allowedOrigins: ["https://studio.example"],
    onRefusedOrigin: (origin: string) => refused.push(origin)
  });
  try {
    const { port } = await srv.listen();
    const write = (Origin: string) => hiveRequest(port, "/api/hive/rules/stage-floor", {
      method: "PUT", headers: { Origin }, body: { rules: `from ${Origin}` }
    });
    for (const origin of [
      "http://127.0.0.1:5174", "http://localhost:5174",
      "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "https://studio.example"
    ]) {
      const res = await write(origin);
      assert.equal(res.status, 200, origin);
      assert.equal(res.headers["access-control-allow-origin"], origin);
    }
    const saved = db.listProjectRules();
    for (const origin of [
      "http://localhost:3000", "http://127.0.0.1:8080", "http://localhost", "https://localhost:5174", "http://[::1]:5174",
      "http://tauri.localhost:3000", "tauri://localhost:3000", "http://app.localhost:5174", "https://studio.example:8443", "null"
    ]) {
      const res = await write(origin);
      assert.equal(res.status, 403, origin);
      assert.equal(res.headers["access-control-allow-origin"], undefined, origin);
      const preflight = await hiveRequest(port, "/api/hive/rules/stage-floor", { method: "OPTIONS", headers: { Origin: origin } });
      assert.equal(preflight.status, 403, origin);
      assert.equal((await hiveRequest(port, "/api/hive/snapshot", { headers: { Origin: origin } })).status, 403, origin);
    }
    assert.deepEqual(db.listProjectRules(), saved, "a refused page must not change the rules");
    assert.ok(refused.includes("http://localhost:3000"));
    assert.equal(new Set(refused).size, refused.length, "each refused page is reported once");
    // Command-line clients send no Origin and still reach a loopback Hive.
    assert.equal((await hiveRequest(port, "/api/hive/health")).status, 200);
  } finally {
    await srv.close();
    db.close();
  }
});

test("Hive follows the studio port it is given", async () => {
  const db = openHiveDb(":memory:");
  const srv = createHiveHttpServer(db, { port: 0, uiPort: 6200, authToken: "", allowedOrigins: [] });
  try {
    const { port } = await srv.listen();
    const status = async (Origin: string) => (await hiveRequest(port, "/api/hive/health", { headers: { Origin } })).status;
    assert.equal(await status("http://localhost:6200"), 200);
    assert.equal(await status("http://localhost:5174"), 403);
  } finally {
    await srv.close();
    db.close();
  }
});

test("Hive needs a token before it listens beyond this computer", { timeout: 120_000 }, async t => {
  for (const host of ["127.0.0.1", "127.0.0.5", "localhost", "::1", "[::1]"]) {
    assert.equal(hiveBindProblem(host, ""), null, host);
  }
  for (const host of ["0.0.0.0", "::", "192.0.2.10", "studio.example", "127.0.0.1.example", "", "1270.0.0.1"]) {
    assert.match(hiveBindProblem(host, "") ?? "", /STAGEFLOOR_HIVE_TOKEN/, host);
    assert.match(hiveBindProblem(host, "   ") ?? "", /STAGEFLOOR_HIVE_TOKEN/, host);
    assert.equal(hiveBindProblem(host, "fixture-only"), null, host);
  }

  const db = openHiveDb(":memory:");
  const srv = createHiveHttpServer(db, { host: "0.0.0.0", port: 0, authToken: "" });
  try {
    await assert.rejects(srv.listen(), /STAGEFLOOR_HIVE_TOKEN/);
    assert.equal(srv.server.listening, false);
  } finally {
    if (srv.server.listening) await srv.close();
    db.close();
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "stage-floor-bind-"));
  const file = path.join(temp, "hive.db");
  try {
    const run = await runCommand(["server/hive-mcp/index.mjs", "--http"], {
      STAGEFLOOR_HIVE_DB: file, STAGEFLOOR_HIVE_HOST: "0.0.0.0", STAGEFLOOR_HIVE_PORT: "0", STAGEFLOOR_HIVE_TOKEN: ""
    }, t.signal);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, /^\[x\].*STAGEFLOOR_HIVE_TOKEN/m);
    assert.equal(fs.existsSync(file), false, "a refused start leaves the database alone");
  } finally {
    fs.rmSync(temp, { force: true, recursive: true });
  }
});

test("Hive on an IPv6 address answers and keeps its host, origin and token rules", async t => {
  if (!Object.values(os.networkInterfaces()).flat().some(item => item?.address === "::1")) {
    t.skip("this computer has no IPv6 loopback");
    return;
  }
  const db = openHiveDb(":memory:");
  const authToken = "fixture-only";
  // The second Hive is set to every address, but this test opens it on loopback only.
  const [local, shared, bracketed] = ["::1", "::", "[::1]"].map(host => createHiveHttpServer(db, {
    host, port: 0, uiPort: 5174, authToken, allowedOrigins: ["http://[2001:db8::5]:5174"]
  }));
  try {
    const { port, url } = await local!.listen();
    assert.equal(url, `http://[::1]:${port}`);
    assert.match((await bracketed!.listen()).url, /^http:\/\/\[::1\]:\d+$/);
    const sharedPort = await new Promise<number>((resolve, reject) => {
      shared!.server.once("error", reject);
      shared!.server.listen(0, "::1", () => resolve((shared!.server.address() as AddressInfo).port));
    });
    const Authorization = `Bearer ${authToken}`;
    for (const at of [port, sharedPort]) {
      const call = (headers: Record<string, string>, method?: string, body?: unknown) =>
        hiveRequest(at, method ? "/api/hive/rules/stage-floor" : "/api/hive/health", { host: "::1", headers, method, body });
      assert.equal((await call({ Authorization })).status, 200);
      for (const Origin of ["http://localhost:5174", "http://[2001:db8::5]:5174"]) {
        const res = await call({ Authorization, Origin }, "PUT", { rules: `from ${Origin}` });
        assert.equal(res.status, 200, Origin);
        assert.equal(res.headers["access-control-allow-origin"], Origin);
      }
      const saved = db.listProjectRules();
      for (const Origin of ["http://[::1]:5174", "http://[2001:db8::5]:3000", "http://localhost:3000"]) {
        assert.equal((await call({ Authorization, Origin }, "PUT", { rules: "refused" })).status, 403, Origin);
      }
      assert.equal((await call({})).status, 401, "no token");
      assert.equal((await call({ Authorization: "Bearer wrong" }, "PUT", { rules: "refused" })).status, 401, "wrong token");
      assert.equal((await call({ Authorization, Host: `rebound.example:${at}` })).status, 403, "another name");
      assert.deepEqual(db.listProjectRules(), saved, "a refused request must not change the rules");
      // As with IPv4, only a Hive that listens beyond this computer answers to a network address.
      assert.equal((await call({ Authorization, Host: `[2001:db8::7]:${at}` })).status, at === port ? 403 : 200);
      assert.equal((await call({ Authorization, Host: `[rebound.example]:${at}` })).status, 403);
    }
  } finally {
    for (const item of [local!, shared!, bracketed!]) await item.close();
    db.close();
  }
});

test("The desktop app explains why its Hive is not running", () => {
  const status = (hiveSource: string, hiveRunning = false) => hiveServiceProblem({
    isDesktop: true, t3Running: true, t3Source: "external", t3Port: 3773, hiveRunning, hiveSource, hivePort: 3774
  });
  const refused = status("needs-token");
  assert.equal(refused?.title, "Hive needs a token.");
  assert.match(refused!.fix, /STAGEFLOOR_HIVE_HOST.*STAGEFLOOR_HIVE_TOKEN/);
  assert.match(status("exited")!.title, /stopped/);
  assert.match(status("managed-starting")!.title, /starting/);
  assert.equal(status("managed", true), null);
  assert.equal(status("external", true), null);
  assert.equal(status("port-in-use")?.title, "Something other than Hive answers on port 3774.");
  assert.match(status("port-in-use")!.fix, /STAGEFLOOR_HIVE_PORT/);
  assert.equal(status("not-answering")?.title, "The program on port 3774 does not answer.");
  assert.equal(status("stopped"), null, "stopped on request");
  assert.equal(hiveServiceProblem(null), null);
});

test("A refused studio names the Hive setting to change and its value", async () => {
  const previousFetch = globalThis.fetch;
  let page = "http://localhost:8080";
  let hostHeader: string | undefined;
  // Like a browser: a page never sees an answer that does not allow its origin, unless it asks for none.
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    const { port, host, pathname } = new URL(input);
    const headers = { ...(init.headers as Record<string, string>), Host: hostHeader ?? host };
    const send = async (method: string, extra: Record<string, string>) => {
      const res = await hiveRequest(Number(port), pathname, { method, headers: extra }).catch(() => null);
      if (!res || init.mode !== "no-cors" && res.headers["access-control-allow-origin"] !== page) throw new TypeError("Failed to fetch");
      return res;
    };
    if (init.mode === "no-cors") {
      await send("GET", { Host: headers.Host });
      return Response.error();
    }
    if ("authorization" in headers) await send("OPTIONS", { Host: headers.Host, Origin: page });
    const { status, body } = await send("GET", { ...headers, Origin: page });
    return new Response(body, { status });
  }) as typeof fetch;

  const db = openHiveDb(":memory:");
  const open = (allowedOrigins: string[], authToken = "") => createHiveHttpServer(db, { port: 0, allowedOrigins, authToken });
  const [refusing, listed, guarded] = [open([]), open([page]), open([page], "fixture-only")];
  let cors: Record<string, string> = {};
  const other = http.createServer((_, res) => res.writeHead(200, cors).end("Another program"));
  try {
    const urls = [];
    for (const srv of [refusing, listed, guarded]) urls.push((await srv.listen()).url);
    const explain = (url: string, token = "") => explainHiveRefusal(setActiveHiveUrl(url, token), page);

    for (const token of ["", "fixture-only"]) {
      const refusal = await explain(urls[0]!, token);
      assert.equal(refusal?.title, "Hive refused this page.");
      assert.match(refusal!.fix, /^Set STAGEFLOOR_HIVE_ALLOWED_ORIGINS=http:\/\/localhost:8080 /);
    }
    assert.equal(await explain(urls[1]!), null, "a listed page has no problem");
    assert.equal((await explain(urls[2]!))?.title, "Hive needs a token.");
    assert.equal((await explain(urls[2]!, "wrong"))?.title, "Hive refused the token.");
    assert.equal(await explain(urls[2]!, "fixture-only"), null);
    hostHeader = "studio.example";
    assert.match((await explain(urls[1]!))!.fix, /^Set STAGEFLOOR_HIVE_ALLOWED_HOSTS=127\.0\.0\.1 /);
    hostHeader = undefined;

    // Hive accepts these pages unless it was given another studio port. A browser cannot tell that from another program.
    await new Promise<void>(resolve => { other.listen(0, "127.0.0.1", resolve); });
    const otherUrl = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    for (page of ["http://localhost:5174", "http://127.0.0.1:5174", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]) {
      assert.equal(await explain(urls[0]!), null, `${page} is accepted by default`);
      const problem = await explain(otherUrl);
      assert.equal(problem?.title, `No Hive that accepts this page answers at ${otherUrl}.`, page);
      assert.match(problem!.fix, /address.*without STAGEFLOOR_UI_PORT.*STAGEFLOOR_HIVE_PORT/);
      assert.doesNotMatch(problem!.fix, /ALLOWED_ORIGINS/);
    }
    page = "http://localhost:8080";
    assert.match((await explain(otherUrl))!.fix, /another program/, "Hive may refuse this page, so both are possible");
    cors = { "access-control-allow-origin": page };
    assert.match((await explain(otherUrl))!.title, /^Something other than Hive/, "a readable answer settles it");

    await refusing.close();
    assert.equal(await explain(urls[0]!), null, "a stopped Hive is not a refusal");
  } finally {
    globalThis.fetch = previousFetch;
    setActiveHiveUrl(null);
    for (const srv of [refusing, listed, guarded]) if (srv.server.listening) await srv.close();
    other.close();
    db.close();
  }
});

test("New task ids are random, and the Director moves the task that is named", () => {
  const snap = {
    agents: INITIAL_AGENTS, gates: INITIAL_GATES, providers: INITIAL_PROVIDERS, tiers: INITIAL_TIERS,
    facts: INITIAL_FACTS, mcps: INITIAL_MCPS, automations: INITIAL_AUTOMATIONS
  };
  const ids = Array.from({ length: 200 }, () => newTaskId());
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    const plan = planDirectorTurn(`${id} back to the queue`, { ...snap, tasks: [...INITIAL_TASKS, { ...INITIAL_TASKS[0], id }] });
    assert.deepEqual(plan.effects.flatMap(e => e.type === "move_task" ? [e.taskId] : []), [id]);
  }
});

test("New tasks stay on the board until their Hive has them", () => {
  const hive = "http://127.0.0.1:3774";
  const local = [{ id: "new", unsentTo: hive }, { id: "arrived", unsentTo: hive }, { id: "elsewhere", unsentTo: "https://hive.example" }, { id: "old" }];
  const stored = [{ id: "arrived" }, { id: "stored" }];
  assert.deepEqual(keepUnsent(local, stored), [local[0], local[2], ...stored], "also those that wait for another address");

  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); }
  };
  savePersistedWorkspace({
    tasks: [{ id: "new", col: 0, title: "Sample", tag: "queued", unsentTo: hive }],
    facts: [{ id: "new", author: "OPERATOR", text: "Sample", timestamp: "10:00", unsentTo: hive }]
  }, storage);
  const saved = loadPersistedWorkspace(storage);
  assert.deepEqual([saved?.tasks?.[0]?.unsentTo, saved?.facts?.[0]?.unsentTo], [hive, hive], "a reload keeps the mark");
});

test("The studio sends its Hive token to the confirmed address only", async () => {
  const globals = globalThis as Record<string, unknown>;
  const previousWindow = globals.window;
  globals.window = { setTimeout, clearTimeout };
  const db = openHiveDb(":memory:");
  const open = () => createHiveHttpServer(db, { port: 0, authToken: "fixture-only" });
  const [srv, other] = [open(), open()];
  let stop = () => {};
  try {
    const { url } = await srv.listen();
    const { url: otherUrl } = await other.listen();
    setActiveHiveUrl(url);
    assert.equal(await fetchHiveSnapshot(), null, "no token");
    setActiveHiveUrl(url, "wrong");
    assert.equal(await fetchHiveSnapshot(), null, "wrong token");
    setActiveHiveUrl(url, " fixture-only ");
    assert.ok(await fetchHiveSnapshot());
    assert.equal(await fetchHiveSnapshot(otherUrl), null, "another server never receives the token");

    // Live updates carry the token as well.
    let updates = 0;
    const seen = (count: number) => new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const poll = () => updates >= count ? resolve() : Date.now() > deadline ? reject(new Error(`${updates} updates`)) : setTimeout(poll, 10);
      poll();
    });
    stop = subscribeHive(() => { updates += 1; });
    await seen(1);
    assert.ok(await hivePinFact({ author: "ORCH-01", repo: "stage-floor", text: "Use the sandbox" }));
    await seen(2);
    stop();
    const settled = updates;
    assert.ok(await hivePinFact({ author: "ORCH-01", repo: "stage-floor", text: "Use sample data" }));
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(updates, settled, "no updates after closing");

    // A connection that Hive closes is reported, so the studio does not stay live.
    let lost = 0;
    stop = subscribeHive(() => srv.server.closeAllConnections(), undefined, () => { lost += 1; });
    for (let i = 0; i < 500 && !lost; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(lost, 1);
    stop();
  } finally {
    stop();
    setActiveHiveUrl(null);
    globals.window = previousWindow;
    for (const item of [srv, other]) {
      item.server.closeAllConnections();
      await item.close();
    }
    db.close();
  }

  // Changing the address drops the token. Either change pauses sync until confirmed.
  const saved = { ...DEFAULT_SETTINGS, syncHive: true, hiveUrl: "https://hive.example", hiveToken: "fixture-only" };
  const moved = applyHiveEdit(saved, { ...saved, hiveUrl: "https://hive.example.org" });
  assert.equal(moved.hiveToken, undefined);
  assert.equal(moved.syncHive, false);
  const rotated = applyHiveEdit(saved, { ...saved, hiveToken: "fixture-two" });
  assert.equal(rotated.hiveToken, "fixture-two");
  assert.equal(rotated.syncHive, false);
  const unrelated = { ...saved, soundCuesEnabled: !saved.soundCuesEnabled };
  assert.deepEqual(applyHiveEdit(saved, unrelated), unrelated);

  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); }
  };
  savePersistedWorkspace({ settings: saved }, storage);
  assert.equal(loadPersistedWorkspace(storage)?.settings?.hiveToken, "fixture-only");
});
