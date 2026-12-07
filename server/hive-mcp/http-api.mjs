import http from "node:http";
import { buildCliRegistrationConfigs } from "./mcp-protocol.mjs";

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      raw += chunk.toString("utf8");
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type"
  });
  res.end(payload);
}

/**
 * Local loopback HTTP/JSON API for stage-floor UI live sync with ~/.stage-floor/hive.db.
 * Binds strictly to 127.0.0.1 by default so the local SQLite database is never exposed to LAN/internet.
 */
export function createHiveHttpServer(hive, { entryScriptPath, host = "127.0.0.1", port = 3774 } = {}) {
  const sseClients = new Set();

  const broadcastUpdate = (kind) => {
    const line = `data: ${JSON.stringify({ kind, at: Date.now() })}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(line);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  const server = http.createServer(async (req, res) => {
    const method = (req.method || "GET").toUpperCase();
    if (method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "access-control-allow-headers": "content-type"
      });
      res.end();
      return;
    }

    const url = new URL(req.url || "/", `http://${host}:${port}`);
    const pathname = url.pathname;

    try {
      if (method === "GET" && pathname === "/api/hive/health") {
        const snap = hive.getSnapshot();
        sendJson(res, 200, {
          ok: true,
          service: "stagefloor-hive",
          dbPath: hive.dbPath,
          counts: {
            facts: snap.facts.length,
            tasks: snap.tasks.filter((t) => !t.archived).length,
            handoffs: snap.handoffs.length,
            cronRuns: snap.cronRuns.length
          }
        });
        return;
      }

      if (method === "GET" && pathname === "/api/hive/snapshot") {
        sendJson(res, 200, hive.getSnapshot());
        return;
      }

      if (method === "GET" && pathname === "/api/hive/configs") {
        sendJson(res, 200, {
          dbPath: hive.dbPath,
          configs: buildCliRegistrationConfigs(entryScriptPath, hive.dbPath)
        });
        return;
      }

      if (method === "GET" && pathname === "/api/hive/events") {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
          "access-control-allow-origin": "*"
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
        sendJson(res, 200, { facts });
        return;
      }
      if (method === "POST" && pathname === "/api/hive/facts") {
        const body = await readJsonBody(req);
        const fact = hive.pinFact(body);
        broadcastUpdate("facts");
        sendJson(res, 201, { fact });
        return;
      }
      if (method === "DELETE" && pathname.startsWith("/api/hive/facts/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/facts/".length));
        const deleted = hive.deleteFact(id);
        broadcastUpdate("facts");
        sendJson(res, 200, { deleted, id });
        return;
      }

      /* ---- Tasks Kanban ---- */
      if (method === "GET" && pathname === "/api/hive/tasks") {
        const repo = url.searchParams.get("repo") || undefined;
        const includeArchived = url.searchParams.get("includeArchived") === "1";
        sendJson(res, 200, { tasks: hive.listTasks({ repo, includeArchived }) });
        return;
      }
      if (method === "POST" && pathname === "/api/hive/tasks") {
        const body = await readJsonBody(req);
        const task = hive.createTask(body);
        broadcastUpdate("tasks");
        sendJson(res, 201, { task });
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
          sendJson(res, 404, { error: `Task ${id} not found` });
          return;
        }
        broadcastUpdate("tasks");
        sendJson(res, 200, { task });
        return;
      }
      if (method === "DELETE" && pathname.startsWith("/api/hive/tasks/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/tasks/".length));
        const deleted = hive.deleteTask(id);
        broadcastUpdate("tasks");
        sendJson(res, 200, { deleted, id });
        return;
      }

      /* ---- Cross-Agent Handoffs ---- */
      if (method === "GET" && pathname === "/api/hive/handoffs") {
        const toAgent = url.searchParams.get("to") || undefined;
        const status = url.searchParams.get("status") || undefined;
        sendJson(res, 200, { handoffs: hive.readInbox({ toAgent, status }) });
        return;
      }
      if (method === "POST" && pathname === "/api/hive/handoffs") {
        const body = await readJsonBody(req);
        const handoff = hive.postHandoff(body);
        broadcastUpdate("handoffs");
        sendJson(res, 201, { handoff });
        return;
      }
      if (method === "PATCH" && pathname.startsWith("/api/hive/handoffs/")) {
        const id = decodeURIComponent(pathname.slice("/api/hive/handoffs/".length));
        const body = await readJsonBody(req);
        const updated = hive.ackHandoff(id, body.status ?? "read");
        broadcastUpdate("handoffs");
        sendJson(res, 200, { updated, id });
        return;
      }

      /* ---- Per-Project Instructions / Rules ---- */
      if (method === "GET" && pathname === "/api/hive/rules") {
        sendJson(res, 200, { projectRules: hive.listProjectRules() });
        return;
      }
      if (method === "PUT" && pathname.startsWith("/api/hive/rules/")) {
        const repo = decodeURIComponent(pathname.slice("/api/hive/rules/".length));
        const body = await readJsonBody(req);
        const saved = hive.saveProjectRules(repo, body.rules ?? "");
        broadcastUpdate("rules");
        sendJson(res, 200, saved);
        return;
      }

      /* ---- Cron Run Logs ---- */
      if (method === "GET" && pathname === "/api/hive/cron-runs") {
        const automationId = url.searchParams.get("automationId") || undefined;
        sendJson(res, 200, { cronRuns: hive.getRecentCronRuns({ automationId }) });
        return;
      }
      if (method === "POST" && pathname === "/api/hive/cron-runs") {
        const body = await readJsonBody(req);
        const run = hive.recordCronRun(body);
        broadcastUpdate("cron_runs");
        sendJson(res, 201, { run });
        return;
      }

      sendJson(res, 404, { error: `Unknown Hive route: ${method} ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  return {
    server,
    listen() {
      return new Promise((resolve) => {
        server.listen(port, host, () => {
          const addr = server.address();
          const actualPort = typeof addr === "object" && addr ? addr.port : port;
          resolve({ host, port: actualPort, url: `http://${host}:${actualPort}` });
        });
      });
    },
    close() {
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
