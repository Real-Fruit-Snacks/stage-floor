import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { isIPv4, isIPv6 } from "node:net";
import { buildCliRegistrationConfigs } from "./mcp-protocol.mjs";

const MAX_SSE_CLIENTS = 32;
const MAX_REPORTED_ORIGINS = 8;
const DEFAULT_UI_PORT = 5174;
// The Windows and Android apps. Windows serves its pages from tauri.localhost.
const NATIVE_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > maxBytes) {
        settled = true;
        req.pause();
        reject(new HttpError(413, "Request body too large"));
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      let raw;
      try {
        raw = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
      } catch {
        reject(new HttpError(400, "Invalid UTF-8 body"));
        return;
      }
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new HttpError(400, "JSON body must be an object"));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, "Invalid JSON body"));
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

// Another page on this computer is still another app. Match whole origins, so a
// project's own dev server on localhost cannot read the hive or write agent rules.
function studioOrigins(uiPort) {
  const port = uiPort === 80 ? "" : `:${uiPort}`;
  return [`http://127.0.0.1${port}`, `http://localhost${port}`, ...NATIVE_ORIGINS];
}

function isAllowedOrigin(origin, allowed) {
  return !origin || allowed.includes(origin);
}

function isLoopbackHost(host) {
  const name = host.trim().toLowerCase();
  return name === "localhost" || name === "::1" || name === "[::1]" || (isIPv4(name) && name.startsWith("127."));
}

/** Explains why Hive must not listen on this address, or returns null when it may. */
export function hiveBindProblem(host, authToken) {
  if (isLoopbackHost(host) || authToken.trim()) return null;
  return `Hive needs a token to listen on ${host || "every address"}. Set STAGEFLOOR_HIVE_TOKEN, then enter the same token in Settings.`;
}

function hasToken(header, authToken) {
  const digest = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(String(header || "")), digest(`Bearer ${authToken}`));
}

function isAllowedHostHeader(hostHeader, bindHost, extraHosts = []) {
  if (!hostHeader) return true;
  const raw = String(hostHeader).trim().toLowerCase();
  // Strip optional :port (handling IPv6 [::1]:3774)
  const hostname = raw.startsWith("[")
    ? raw.slice(0, raw.indexOf("]") + 1)
    : raw.split(":")[0];
  if (
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "[::1]" ||
    hostname === "::1" ||
    extraHosts.includes(hostname)
  ) {
    return true;
  }
  // When explicitly bound to a non-loopback interface (e.g. 0.0.0.0, :: or LAN IP), allow matching bindHost or numeric LAN IP
  if (bindHost !== "127.0.0.1" && bindHost !== "localhost" && bindHost !== "::1") {
    if (hostname === bindHost.toLowerCase()) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
    if (hostname.startsWith("[") && isIPv6(hostname.slice(1, -1))) return true;
  }
  return false;
}

function corsHeadersFor(origin, allowed) {
  const headers = {
    vary: "Origin",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization"
  };
  if (origin && isAllowedOrigin(origin, allowed)) {
    headers["access-control-allow-origin"] = origin;
  }
  return headers;
}

function sendJson(res, status, data, origin, allowed = []) {
  if (res.writableEnded) return;
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...corsHeadersFor(origin, allowed)
  });
  res.end(payload);
}

/**
 * Local loopback HTTP/JSON API for stage-floor UI live sync with ~/.stage-floor/hive.db.
 * Binds strictly to 127.0.0.1 by default and beyond it only with a token. Enforces Host/Origin allowlists and JSON Content-Type
 * on mutations so arbitrary websites cannot read or mutate the local SQLite database.
 */
export function createHiveHttpServer(
  hive,
  {
    entryScriptPath,
    host: givenHost = "127.0.0.1",
    port = 3774,
    uiPort = Number(process.env.STAGEFLOOR_UI_PORT) || DEFAULT_UI_PORT,
    allowedOrigins: extraOrigins = (process.env.STAGEFLOOR_HIVE_ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean),
    allowedHosts = (process.env.STAGEFLOOR_HIVE_ALLOWED_HOSTS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    authToken = (process.env.STAGEFLOOR_HIVE_TOKEN || "").trim(),
    onRefusedOrigin
  } = {}
) {
  // Sockets take an IPv6 address without the brackets that a URL needs.
  const host = givenHost.replace(/^\[(.+)\]$/, "$1");
  const allowedOrigins = [...studioOrigins(uiPort), ...extraOrigins];
  const reportedOrigins = new Set();
  const sseClients = new Set();
  let lastDataVersion = typeof hive.getDataVersion === "function" ? hive.getDataVersion() : 0;

  const broadcastUpdate = (kind) => {
    if (typeof hive.getDataVersion === "function") {
      try {
        lastDataVersion = hive.getDataVersion();
      } catch {
        /* ignore */
      }
    }
    const line = `data: ${JSON.stringify({ kind, at: Date.now() })}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(line);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  // Detect out-of-process SQLite writes (e.g. from Stdio MCP) via PRAGMA data_version while SSE clients are connected
  const dataVersionTimer = setInterval(() => {
    if (sseClients.size === 0 || typeof hive.getDataVersion !== "function") return;
    try {
      const nextVer = hive.getDataVersion();
      if (nextVer !== lastDataVersion) {
        lastDataVersion = nextVer;
        broadcastUpdate("external_write");
      }
    } catch {
      /* ignore closed db */
    }
  }, 1500);
  if (typeof dataVersionTimer.unref === "function") dataVersionTimer.unref();

  const server = http.createServer(async (req, res) => {
    const method = (req.method || "GET").toUpperCase();
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";

    try {
      // 1. Prevent DNS rebinding via Host header check
      if (!isAllowedHostHeader(req.headers.host, host, allowedHosts)) {
        sendJson(res, 403, { error: "Forbidden Host header" }, origin, allowedOrigins);
        return;
      }

      // 2. Reject browser requests from disallowed origins
      if (!isAllowedOrigin(origin, allowedOrigins)) {
        if (!reportedOrigins.has(origin) && reportedOrigins.size < MAX_REPORTED_ORIGINS) {
          reportedOrigins.add(origin);
          onRefusedOrigin?.(origin);
        }
        sendJson(res, 403, { error: "Forbidden Origin" }, "", allowedOrigins);
        return;
      }

      if (method === "OPTIONS") {
        res.writeHead(204, corsHeadersFor(origin, allowedOrigins));
        res.end();
        return;
      }

      // 3. Bearer token guard (optional on loopback, required beyond it)
      if (authToken && !hasToken(req.headers.authorization, authToken)) {
        sendJson(res, 401, { error: "Unauthorized" }, origin, allowedOrigins);
        return;
      }

      // 4. Require application/json Content-Type on body-bearing mutations (blocks simple text/plain CSRF)
      if (method === "POST" || method === "PUT" || method === "PATCH") {
        const ct = String(req.headers["content-type"] || "").toLowerCase();
        if (!ct.includes("application/json")) {
          sendJson(res, 415, { error: "Content-Type must be application/json" }, origin, allowedOrigins);
          return;
        }
      }

      let url;
      try {
        // Only the path and query matter here.
        url = new URL(req.url || "/", "http://localhost");
      } catch {
        sendJson(res, 400, { error: "Malformed request URL" }, origin, allowedOrigins);
        return;
      }
      const pathname = url.pathname;

      if (method === "GET" && pathname === "/api/hive/health") {
        const snap = hive.getSnapshot();
        sendJson(
          res,
          200,
          {
            ok: true,
            service: "stagefloor-hive",
            dbPath: hive.dbPath,
            counts: {
              facts: snap.facts.length,
              tasks: snap.tasks.filter((t) => !t.archived).length,
              handoffs: snap.handoffs.length,
              cronRuns: snap.cronRuns.length
            }
          },
          origin,
          allowedOrigins
        );
        return;
      }

      if (method === "GET" && pathname === "/api/hive/snapshot") {
        sendJson(res, 200, hive.getSnapshot(), origin, allowedOrigins);
        return;
      }

      if (method === "GET" && pathname === "/api/hive/configs") {
        sendJson(
          res,
          200,
          {
            dbPath: hive.dbPath,
            configs: buildCliRegistrationConfigs(entryScriptPath, hive.dbPath)
          },
          origin,
          allowedOrigins
        );
        return;
      }

      if (method === "GET" && pathname === "/api/hive/events") {
        if (sseClients.size >= MAX_SSE_CLIENTS) {
          sendJson(res, 503, { error: "Too many SSE subscribers" }, origin, allowedOrigins);
          return;
        }
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
          ...corsHeadersFor(origin, allowedOrigins)
        });
        res.write(`data: ${JSON.stringify({ kind: "connected", at: Date.now() })}\n\n`);
        sseClients.add(res);
        req.on("close", () => sseClients.delete(res));
        return;
      }

      /* ---- Facts (FTS5) ---- */
      if (method === "GET" && pathname === "/api/hive/facts") {
        const q = url.searchParams.get("q") || "";
        const repo = url.searchParams.get("repo") || undefined;
        const limit = Number(url.searchParams.get("limit") || 50);
        const facts = q.trim() ? hive.searchFacts(q, { repo, limit }) : hive.listFacts({ repo, limit });
        sendJson(res, 200, { facts }, origin, allowedOrigins);
        return;
      }
      if (method === "POST" && pathname === "/api/hive/facts") {
        const body = await readJsonBody(req);
        const fact = hive.pinFact(body);
        broadcastUpdate("facts");
        sendJson(res, 201, { fact }, origin, allowedOrigins);
        return;
      }
      if (method === "DELETE" && pathname.startsWith("/api/hive/facts/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/facts/".length));
        const deleted = hive.deleteFact(id);
        broadcastUpdate("facts");
        sendJson(res, 200, { deleted, id }, origin, allowedOrigins);
        return;
      }

      /* ---- Tasks Kanban ---- */
      if (method === "GET" && pathname === "/api/hive/tasks") {
        const repo = url.searchParams.get("repo") || undefined;
        const includeArchived = url.searchParams.get("includeArchived") === "1";
        sendJson(res, 200, { tasks: hive.listTasks({ repo, includeArchived }) }, origin, allowedOrigins);
        return;
      }
      if (method === "POST" && pathname === "/api/hive/tasks") {
        const body = await readJsonBody(req);
        const task = hive.createTask(body);
        broadcastUpdate("tasks");
        sendJson(res, 201, { task }, origin, allowedOrigins);
        return;
      }
      if (method === "PATCH" && pathname.startsWith("/api/hive/tasks/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/tasks/".length));
        const body = await readJsonBody(req);
        const task = body.action === "advance"
          ? hive.advanceTask(id)
          : body.action === "claim"
            ? hive.claimTask({ id, agentId: body.agentId, tag: body.tag })
            : hive.updateTask(id, body);
        if (!task) {
          sendJson(res, 404, { error: `Task ${id} not found` }, origin, allowedOrigins);
          return;
        }
        broadcastUpdate("tasks");
        sendJson(res, 200, { task }, origin, allowedOrigins);
        return;
      }
      if (method === "DELETE" && pathname.startsWith("/api/hive/tasks/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/tasks/".length));
        const deleted = hive.deleteTask(id);
        broadcastUpdate("tasks");
        sendJson(res, 200, { deleted, id }, origin, allowedOrigins);
        return;
      }

      /* ---- Cross-Agent Handoffs ---- */
      if (method === "GET" && pathname === "/api/hive/handoffs") {
        const toAgent = url.searchParams.get("to") || undefined;
        const status = url.searchParams.get("status") || undefined;
        sendJson(res, 200, { handoffs: hive.readInbox({ toAgent, status }) }, origin, allowedOrigins);
        return;
      }
      if (method === "POST" && pathname === "/api/hive/handoffs") {
        const body = await readJsonBody(req);
        const handoff = hive.postHandoff(body);
        broadcastUpdate("handoffs");
        sendJson(res, 201, { handoff }, origin, allowedOrigins);
        return;
      }
      if (method === "PATCH" && pathname.startsWith("/api/hive/handoffs/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/handoffs/".length));
        const body = await readJsonBody(req);
        const updated = hive.ackHandoff(id, body.status ?? "read");
        broadcastUpdate("handoffs");
        sendJson(res, 200, { updated, id }, origin, allowedOrigins);
        return;
      }

      /* ---- Per-Project Instructions / Rules ---- */
      if (method === "GET" && pathname === "/api/hive/rules") {
        sendJson(res, 200, { projectRules: hive.listProjectRules() }, origin, allowedOrigins);
        return;
      }
      if (method === "PUT" && pathname.startsWith("/api/hive/rules/")) {
        const repo = decodeURIComponent(pathname.slice("/api/hive/rules/".length));
        const body = await readJsonBody(req);
        const saved = hive.saveProjectRules(repo, body.rules ?? "");
        broadcastUpdate("rules");
        sendJson(res, 200, saved, origin, allowedOrigins);
        return;
      }

      /* ---- Cron Run Logs ---- */
      if (method === "GET" && pathname === "/api/hive/cron-runs") {
        const automationId = url.searchParams.get("automationId") || undefined;
        sendJson(res, 200, { cronRuns: hive.getRecentCronRuns({ automationId }) }, origin, allowedOrigins);
        return;
      }
      if (method === "POST" && pathname === "/api/hive/cron-runs") {
        const body = await readJsonBody(req);
        const run = hive.recordCronRun(body);
        broadcastUpdate("cron_runs");
        sendJson(res, 201, { run }, origin, allowedOrigins);
        return;
      }

      /* ---- Session DVR ---- */
      if (method === "GET" && pathname === "/api/hive/dvr/sessions") {
        const limit = Number(url.searchParams.get("limit") || 20);
        sendJson(res, 200, { sessions: hive.listDvrSessions({ limit }) }, origin, allowedOrigins);
        return;
      }
      if (method === "POST" && pathname === "/api/hive/dvr/sessions") {
        const body = await readJsonBody(req);
        const session = hive.createDvrSession(body);
        broadcastUpdate("dvr");
        sendJson(res, 201, { session }, origin, allowedOrigins);
        return;
      }
      if (method === "POST" && pathname === "/api/hive/dvr/events") {
        const body = await readJsonBody(req);
        const event = hive.recordDvrEvent(body);
        broadcastUpdate("dvr");
        sendJson(res, 201, { event }, origin, allowedOrigins);
        return;
      }
      if (method === "GET" && pathname.startsWith("/api/hive/dvr/sessions/") && pathname.endsWith("/events")) {
        const sid = decodeURIComponent(pathname.slice("/api/hive/dvr/sessions/".length, -"/events".length));
        const limit = Number(url.searchParams.get("limit") || 500);
        sendJson(res, 200, { events: hive.getDvrEvents(sid, { limit }) }, origin, allowedOrigins);
        return;
      }
      if (method === "DELETE" && pathname.startsWith("/api/hive/dvr/sessions/")) {
        const sid = decodeURIComponent(pathname.slice("/api/hive/dvr/sessions/".length));
        const deleted = hive.deleteDvrSession(sid);
        broadcastUpdate("dvr");
        sendJson(res, 200, { deleted, id: sid }, origin, allowedOrigins);
        return;
      }

      sendJson(res, 404, { error: `Unknown Hive route: ${method} ${pathname}` }, origin, allowedOrigins);
    } catch (err) {
      const code = err instanceof HttpError ? err.statusCode : 400;
      sendJson(res, code, { error: err instanceof Error ? err.message : String(err) }, origin, allowedOrigins);
      if (code === 413) {
        req.resume();
      }
    }
  });

  return {
    server,
    listen() {
      const problem = hiveBindProblem(host, authToken);
      if (problem) return Promise.reject(new Error(problem));
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.off("error", reject);
          const addr = server.address();
          const actualPort = typeof addr === "object" && addr ? addr.port : port;
          resolve({ host, port: actualPort, url: `http://${isIPv6(host) ? `[${host}]` : host}:${actualPort}` });
        });
      });
    },
    close() {
      clearInterval(dataVersionTimer);
      for (const res of sseClients) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
      sseClients.clear();
      return new Promise((resolve) => server.close(() => resolve()));
    }
  };
}
