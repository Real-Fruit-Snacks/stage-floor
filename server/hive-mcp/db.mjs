import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export function resolveDefaultDbPath() {
  if (process.env.STAGEFLOOR_HIVE_DB && process.env.STAGEFLOOR_HIVE_DB.trim()) {
    return path.resolve(process.env.STAGEFLOOR_HIVE_DB.trim());
  }
  return path.join(os.homedir(), ".stage-floor", "hive.db");
}

function nowTimeStr() {
  return new Date().toTimeString().slice(0, 5);
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Build a safe FTS5 MATCH expression so hyphens/symbols (e.g. "t3-mcp-hive") never throw syntax errors. */
export function buildSafeFtsQuery(rawQuery) {
  const tokens = String(rawQuery ?? "")
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/"/g, "").trim())
    .filter(Boolean);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"*`).join(" ");
}

function toPlainFact(row) {
  return {
    id: String(row.id),
    author: String(row.author),
    repo: String(row.repo ?? "all"),
    text: String(row.text),
    timestamp: String(row.timestamp),
    // Grows with every change of the fact, so the larger one belongs to the newer text.
    updatedAt: Number(row.created_at)
  };
}

function toPlainTask(row) {
  return {
    id: String(row.id),
    col: Number(row.col),
    title: String(row.title),
    tag: String(row.tag),
    agentId: row.agent_id ? String(row.agent_id) : undefined,
    repo: String(row.repo ?? "all"),
    priority: String(row.priority ?? "p1"),
    archived: Boolean(row.archived)
  };
}

function toPlainHandoff(row) {
  return {
    id: String(row.id),
    fromAgent: String(row.from_agent),
    toAgent: String(row.to_agent),
    repo: String(row.repo ?? "all"),
    kind: String(row.kind ?? "handoff"),
    summary: String(row.summary),
    body: String(row.body ?? ""),
    status: String(row.status ?? "unread"),
    timestamp: String(row.timestamp)
  };
}

function toPlainCronRun(row) {
  return {
    id: String(row.id),
    automationId: String(row.automation_id),
    name: String(row.name),
    route: String(row.route),
    outcome: String(row.outcome),
    summary: String(row.summary),
    durationMs: Number(row.duration_ms ?? 0),
    ranAt: String(row.ran_at)
  };
}

export function openHiveDb(dbPath = resolveDefaultDbPath()) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA synchronous = NORMAL;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS facts (
      id TEXT PRIMARY KEY,
      author TEXT NOT NULL,
      repo TEXT NOT NULL DEFAULT 'all',
      text TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS facts_fts USING fts5(
      author,
      repo,
      text,
      content='facts',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS facts_ai AFTER INSERT ON facts BEGIN
      INSERT INTO facts_fts(rowid, author, repo, text)
      VALUES (new.rowid, new.author, new.repo, new.text);
    END;

    CREATE TRIGGER IF NOT EXISTS facts_ad AFTER DELETE ON facts BEGIN
      INSERT INTO facts_fts(facts_fts, rowid, author, repo, text)
      VALUES ('delete', old.rowid, old.author, old.repo, old.text);
    END;

    CREATE TRIGGER IF NOT EXISTS facts_au AFTER UPDATE ON facts BEGIN
      INSERT INTO facts_fts(facts_fts, rowid, author, repo, text)
      VALUES ('delete', old.rowid, old.author, old.repo, old.text);
      INSERT INTO facts_fts(rowid, author, repo, text)
      VALUES (new.rowid, new.author, new.repo, new.text);
    END;

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      col INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      tag TEXT NOT NULL DEFAULT 'queued',
      agent_id TEXT,
      repo TEXT NOT NULL DEFAULT 'stage-floor',
      priority TEXT NOT NULL DEFAULT 'p1',
      archived INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS handoffs (
      id TEXT PRIMARY KEY,
      from_agent TEXT NOT NULL,
      to_agent TEXT NOT NULL,
      repo TEXT NOT NULL DEFAULT 'all',
      kind TEXT NOT NULL DEFAULT 'handoff',
      summary TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unread',
      timestamp TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cron_runs (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      name TEXT NOT NULL,
      route TEXT NOT NULL,
      outcome TEXT NOT NULL DEFAULT 'ok',
      summary TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      ran_at TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS project_rules (
      repo TEXT PRIMARY KEY,
      rules TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dvr_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      repo TEXT NOT NULL DEFAULT 'all',
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS dvr_events (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      ts INTEGER NOT NULL,
      kind TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      repo TEXT NOT NULL DEFAULT 'all',
      state TEXT,
      bubble TEXT,
      summary TEXT NOT NULL,
      detail TEXT,
      tone TEXT NOT NULL DEFAULT 'neutral'
    );

    CREATE INDEX IF NOT EXISTS idx_dvr_events_session_ts ON dvr_events(session_id, ts);
  `);

  return {
    dbPath,
    close() {
      db.close();
    },

    getDataVersion() {
      const row = db.prepare("PRAGMA data_version").get();
      return Number(row?.data_version ?? 0);
    },

    /* ---- 1. HIVE MEMORY BLACKBOARD (FTS5) ---- */
    listFacts({ repo, limit = 50 } = {}) {
      const cap = Math.max(1, Math.min(200, Number(limit) || 50));
      const rows =
        repo && repo !== "all"
          ? db
              .prepare("SELECT * FROM facts WHERE repo = ? OR repo = 'all' ORDER BY created_at DESC LIMIT ?")
              .all(repo, cap)
          : db.prepare("SELECT * FROM facts ORDER BY created_at DESC LIMIT ?").all(cap);
      return rows.map(toPlainFact);
    },

    pinFact({ id, author = "OPERATOR", repo = "all", text, timestamp = nowTimeStr() }) {
      const clean = String(text ?? "").trim();
      if (!clean) throw new Error("Fact text must not be empty");
      const factId = id ? String(id) : makeId("f");
      const now = Date.now();
      db.prepare(
        `INSERT INTO facts(id, author, repo, text, timestamp, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           author = excluded.author,
           repo = excluded.repo,
           text = excluded.text,
           timestamp = excluded.timestamp,
           created_at = MAX(excluded.created_at, facts.created_at + 1)`
      ).run(factId, String(author), String(repo || "all"), clean, String(timestamp), now);
      return { id: factId, author: String(author), repo: String(repo || "all"), text: clean, timestamp: String(timestamp) };
    },

    deleteFact(id) {
      const info = db.prepare("DELETE FROM facts WHERE id = ?").run(String(id));
      return Number(info.changes) > 0;
    },

    searchFacts(query, { repo, limit = 25 } = {}) {
      const cap = Math.max(1, Math.min(100, Number(limit) || 25));
      const ftsExpr = buildSafeFtsQuery(query);
      if (!ftsExpr) return this.listFacts({ repo, limit: cap });
      try {
        const rows =
          repo && repo !== "all"
            ? db
                .prepare(
                  `SELECT f.* FROM facts f
                   JOIN facts_fts fts ON fts.rowid = f.rowid
                   WHERE facts_fts MATCH ? AND (f.repo = ? OR f.repo = 'all')
                   ORDER BY bm25(facts_fts), f.created_at DESC
                   LIMIT ?`
                )
                .all(ftsExpr, repo, cap)
            : db
                .prepare(
                  `SELECT f.* FROM facts f
                   JOIN facts_fts fts ON fts.rowid = f.rowid
                   WHERE facts_fts MATCH ?
                   ORDER BY bm25(facts_fts), f.created_at DESC
                   LIMIT ?`
                )
                .all(ftsExpr, cap);
        return rows.map(toPlainFact);
      } catch {
        const like = `%${String(query).trim()}%`;
        const rows =
          repo && repo !== "all"
            ? db
                .prepare(
                  "SELECT * FROM facts WHERE (text LIKE ? OR author LIKE ?) AND (repo = ? OR repo = 'all') ORDER BY created_at DESC LIMIT ?"
                )
                .all(like, like, repo, cap)
            : db
                .prepare("SELECT * FROM facts WHERE text LIKE ? OR author LIKE ? ORDER BY created_at DESC LIMIT ?")
                .all(like, like, cap);
        return rows.map(toPlainFact);
      }
    },

    /* ---- 2. TASKS KANBAN ---- */
    listTasks({ repo, includeArchived = false } = {}) {
      let sql = "SELECT * FROM tasks WHERE 1=1";
      const params = [];
      if (!includeArchived) sql += " AND archived = 0";
      if (repo && repo !== "all") {
        sql += " AND repo = ?";
        params.push(repo);
      }
      sql += " ORDER BY col ASC, CASE priority WHEN 'p0' THEN 0 WHEN 'p1' THEN 1 ELSE 2 END ASC, updated_at DESC";
      return db.prepare(sql).all(...params).map(toPlainTask);
    },

    createTask({ id, title, repo = "stage-floor", priority = "p1", tag = "queued", col = 0, agentId, archived }) {
      const clean = String(title ?? "").trim();
      if (!clean) throw new Error("Task title must not be empty");
      const taskId = id ? String(id) : makeId("tsk");
      const validCol = Math.max(0, Math.min(2, Number(col) || 0));
      const validPrio = ["p0", "p1", "p2"].includes(priority) ? priority : "p1";
      db.prepare(
        `INSERT OR REPLACE INTO tasks(id, col, title, tag, agent_id, repo, priority, archived, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(taskId, validCol, clean, String(tag || "queued"), agentId ? String(agentId) : null, String(repo), validPrio, archived ? 1 : 0, Date.now());
      return this.getTask(taskId);
    },

    getTask(id) {
      const row = db.prepare("SELECT * FROM tasks WHERE id = ?").get(String(id));
      return row ? toPlainTask(row) : null;
    },

    claimTask({ id, agentId, tag }) {
      const existing = this.getTask(id);
      if (!existing) return null;
      const nextCol = existing.col === 0 ? 1 : existing.col;
      db.prepare(
        "UPDATE tasks SET col = ?, agent_id = ?, tag = ?, updated_at = ? WHERE id = ?"
      ).run(nextCol, String(agentId), String(tag || agentId), Date.now(), String(id));
      return this.getTask(id);
    },

    updateTask(id, patch = {}) {
      const existing = this.getTask(id);
      if (!existing) return null;
      let col = existing.col;
      if (patch.col !== undefined) {
        const parsedCol = Number(patch.col);
        if (!Number.isFinite(parsedCol)) {
          throw new Error("Invalid task col: must be 0, 1, or 2");
        }
        col = Math.max(0, Math.min(2, Math.trunc(parsedCol)));
      }
      const title = patch.title !== undefined ? String(patch.title).trim() || existing.title : existing.title;
      const tag = patch.tag !== undefined ? String(patch.tag) : existing.tag;
      const agentId = patch.agentId !== undefined ? (patch.agentId ? String(patch.agentId) : null) : existing.agentId ?? null;
      const priority = patch.priority && ["p0", "p1", "p2"].includes(patch.priority) ? patch.priority : existing.priority;
      const archived = patch.archived !== undefined ? (patch.archived ? 1 : 0) : existing.archived ? 1 : 0;
      db.prepare(
        "UPDATE tasks SET col = ?, title = ?, tag = ?, agent_id = ?, priority = ?, archived = ?, updated_at = ? WHERE id = ?"
      ).run(col, title, tag, agentId, priority, archived, Date.now(), String(id));
      return this.getTask(id);
    },

    advanceTask(id) {
      const existing = this.getTask(id);
      if (!existing) return null;
      const nextCol = Math.min(2, existing.col + 1);
      const nextTag = nextCol === 2 ? "ready" : existing.tag;
      return this.updateTask(id, { col: nextCol, tag: nextTag });
    },

    deleteTask(id) {
      const info = db.prepare("DELETE FROM tasks WHERE id = ?").run(String(id));
      return Number(info.changes) > 0;
    },

    /* ---- 3. CROSS-AGENT HANDOFFS & BRIEFS ---- */
    postHandoff({ fromAgent, toAgent = "ORCH-01", repo = "all", kind = "handoff", summary, body = "" }) {
      const cleanSummary = String(summary ?? "").trim();
      if (!cleanSummary) throw new Error("Handoff summary must not be empty");
      const id = makeId("ho");
      const ts = nowTimeStr();
      const validKind = ["handoff", "brief", "status"].includes(kind) ? kind : "handoff";
      db.prepare(
        `INSERT INTO handoffs(id, from_agent, to_agent, repo, kind, summary, body, status, timestamp, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'unread', ?, ?)`
      ).run(id, String(fromAgent || "AGENT"), String(toAgent), String(repo || "all"), validKind, cleanSummary, String(body || ""), ts, Date.now());
      return {
        id,
        fromAgent: String(fromAgent || "AGENT"),
        toAgent: String(toAgent),
        repo: String(repo || "all"),
        kind: validKind,
        summary: cleanSummary,
        body: String(body || ""),
        status: "unread",
        timestamp: ts
      };
    },

    readInbox({ toAgent, status, limit = 30 } = {}) {
      const cap = Math.max(1, Math.min(100, Number(limit) || 30));
      let sql = "SELECT * FROM handoffs WHERE 1=1";
      const params = [];
      if (toAgent && toAgent !== "all") {
        sql += " AND (to_agent = ? OR to_agent = 'all')";
        params.push(toAgent);
      }
      if (status) {
        sql += " AND status = ?";
        params.push(status);
      }
      sql += " ORDER BY created_at DESC LIMIT ?";
      params.push(cap);
      return db.prepare(sql).all(...params).map(toPlainHandoff);
    },

    ackHandoff(id, status = "read") {
      const valid = ["unread", "read", "done"].includes(status) ? status : "read";
      const info = db.prepare("UPDATE handoffs SET status = ? WHERE id = ?").run(valid, String(id));
      return Number(info.changes) > 0;
    },

    /* ---- 4. SCHEDULED / CRON RUN LOGS ---- */
    recordCronRun({ automationId, name, route, outcome = "ok", summary, durationMs = 0 }) {
      const id = makeId("run");
      const ranAt = new Date().toISOString().slice(0, 16).replace("T", " ");
      const validOutcome = ["ok", "warn", "fail"].includes(outcome) ? outcome : "ok";
      db.prepare(
        `INSERT INTO cron_runs(id, automation_id, name, route, outcome, summary, duration_ms, ran_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        String(automationId || "cron"),
        String(name || "Scheduled Job"),
        String(route || "LOCAL-D"),
        validOutcome,
        String(summary || "Completed"),
        Math.max(0, Number(durationMs) || 0),
        ranAt,
        Date.now()
      );
      return {
        id,
        automationId: String(automationId || "cron"),
        name: String(name || "Scheduled Job"),
        route: String(route || "LOCAL-D"),
        outcome: validOutcome,
        summary: String(summary || "Completed"),
        durationMs: Math.max(0, Number(durationMs) || 0),
        ranAt
      };
    },

    getRecentCronRuns({ automationId, limit = 25 } = {}) {
      const cap = Math.max(1, Math.min(100, Number(limit) || 25));
      const rows = automationId
        ? db.prepare("SELECT * FROM cron_runs WHERE automation_id = ? ORDER BY created_at DESC LIMIT ?").all(automationId, cap)
        : db.prepare("SELECT * FROM cron_runs ORDER BY created_at DESC LIMIT ?").all(cap);
      return rows.map(toPlainCronRun);
    },

    listProjectRules() {
      const rows = db.prepare("SELECT repo, rules FROM project_rules ORDER BY repo ASC").all();
      const out = {};
      for (const r of rows) {
        out[String(r.repo)] = String(r.rules);
      }
      return out;
    },

    saveProjectRules(repo, rules) {
      const key = String(repo ?? "").trim() || "all";
      const clean = String(rules ?? "");
      db.prepare(
        "INSERT OR REPLACE INTO project_rules(repo, rules, updated_at) VALUES (?, ?, ?)"
      ).run(key, clean, Date.now());
      return { repo: key, rules: clean };
    },

    /* ---- 5. SESSION DVR RECORDINGS ---- */
    createDvrSession({ id, title = "Studio Session", repo = "all", startedAt = Date.now() } = {}) {
      const sid = (id ? String(id) : makeId("dvr")).trim().slice(0, 80) || makeId("dvr");
      const cleanTitle = String(title || "Studio Session").trim().slice(0, 120) || "Studio Session";
      const cleanRepo = String(repo || "all").trim().slice(0, 80) || "all";
      const ts = (() => {
        const n = Number(startedAt);
        return Number.isFinite(n) && n >= 0 && n <= 4_102_444_800_000 ? Math.trunc(n) : Date.now();
      })();
      db.prepare(
        `INSERT INTO dvr_sessions(id, title, repo, started_at, ended_at)
         VALUES (?, ?, ?, ?, NULL)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, repo = excluded.repo`
      ).run(sid, cleanTitle, cleanRepo, ts);
      // Cap total stored DVR sessions to 50 oldest-first to bound disk growth
      const oldSessions = db
        .prepare("SELECT id FROM dvr_sessions ORDER BY started_at DESC LIMIT -1 OFFSET 50")
        .all();
      for (const old of oldSessions) {
        db.prepare("DELETE FROM dvr_events WHERE session_id = ?").run(String(old.id));
        db.prepare("DELETE FROM dvr_sessions WHERE id = ?").run(String(old.id));
      }
      return { id: sid, title: cleanTitle, repo: cleanRepo, startedAt: ts, endedAt: null, eventCount: 0 };
    },

    recordDvrEvent({
      id,
      sessionId,
      ts = Date.now(),
      kind = "agent_state",
      agentId = "ORCH-01",
      agentName = "Director",
      repo = "all",
      state = null,
      bubble = null,
      summary = "",
      detail = null,
      tone = "neutral"
    }) {
      const VALID_KINDS = new Set(["agent_state", "turn", "tool", "gate", "question", "checkpoint", "diff", "handoff", "swarm"]);
      const VALID_STATES = new Set(["typing", "walking", "idle", "alert", "sleeping"]);
      const sid = String(sessionId || "dvr-default").trim().slice(0, 80) || "dvr-default";
      const cleanRepo = String(repo || "all").trim().slice(0, 80) || "all";
      const cleanKind = VALID_KINDS.has(String(kind)) ? String(kind) : "agent_state";
      const cleanState = state && VALID_STATES.has(String(state)) ? String(state) : null;
      const cleanAgentId = String(agentId || "ORCH-01").trim().slice(0, 80) || "ORCH-01";
      const cleanAgentName = String(agentName || "Agent").trim().slice(0, 80) || "Agent";
      const existing = db.prepare("SELECT id FROM dvr_sessions WHERE id = ?").get(sid);
      const stamp = (() => {
        const n = Number(ts);
        return Number.isFinite(n) && n >= 0 && n <= 4_102_444_800_000 ? Math.trunc(n) : Date.now();
      })();
      if (!existing) {
        this.createDvrSession({
          id: sid,
          title: `Session ${new Date(stamp).toISOString().slice(0, 16).replace("T", " ")}`,
          repo: cleanRepo,
          startedAt: stamp
        });
      }
      const evId = (id ? String(id) : makeId("ev")).trim().slice(0, 80) || makeId("ev");
      const cleanSummary = String(summary || cleanKind).slice(0, 260);
      const cleanDetail = detail != null ? String(detail).slice(0, 2000) : null;
      const validTone = ["neutral", "ok", "warn", "bad", "beacon"].includes(tone) ? tone : "neutral";
      db.prepare(
        `INSERT OR REPLACE INTO dvr_events(id, session_id, ts, kind, agent_id, agent_name, repo, state, bubble, summary, detail, tone)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        evId,
        sid,
        stamp,
        cleanKind,
        cleanAgentId,
        cleanAgentName,
        cleanRepo,
        cleanState,
        bubble ? String(bubble).slice(0, 80) : null,
        cleanSummary,
        cleanDetail,
        validTone
      );
      // Cap events per session to 2000 newest events
      db.prepare(
        `DELETE FROM dvr_events WHERE session_id = ? AND rowid NOT IN (
           SELECT rowid FROM dvr_events WHERE session_id = ? ORDER BY ts DESC, rowid DESC LIMIT 2000
         )`
      ).run(sid, sid);
      db.prepare("UPDATE dvr_sessions SET ended_at = MAX(COALESCE(ended_at, 0), ?) WHERE id = ?").run(stamp, sid);
      return {
        id: evId,
        sessionId: sid,
        ts: stamp,
        kind: cleanKind,
        agentId: cleanAgentId,
        agentName: cleanAgentName,
        repo: cleanRepo,
        state: cleanState ?? undefined,
        bubble: bubble ? String(bubble).slice(0, 80) : undefined,
        summary: cleanSummary,
        detail: cleanDetail ?? undefined,
        tone: validTone
      };
    },

    listDvrSessions({ limit = 20 } = {}) {
      const cap = Math.max(1, Math.min(100, Number(limit) || 20));
      const rows = db
        .prepare(
          `SELECT s.id, s.title, s.repo, s.started_at, s.ended_at, COUNT(e.id) AS event_count
           FROM dvr_sessions s
           LEFT JOIN dvr_events e ON e.session_id = s.id
           GROUP BY s.id
           ORDER BY s.started_at DESC
           LIMIT ?`
        )
        .all(cap);
      return rows.map((r) => ({
        id: String(r.id),
        title: String(r.title),
        repo: String(r.repo ?? "all"),
        startedAt: Number(r.started_at ?? 0),
        endedAt: r.ended_at != null ? Number(r.ended_at) : null,
        eventCount: Number(r.event_count ?? 0)
      }));
    },

    getDvrEvents(sessionId, { limit = 500 } = {}) {
      const cap = Math.max(1, Math.min(2000, Number(limit) || 500));
      const rows = db
        .prepare(
          `SELECT id, session_id, ts, kind, agent_id, agent_name, repo, state, bubble, summary, detail, tone FROM (
             SELECT rowid AS _rid, id, session_id, ts, kind, agent_id, agent_name, repo, state, bubble, summary, detail, tone
             FROM dvr_events WHERE session_id = ? ORDER BY ts DESC, rowid DESC LIMIT ?
           ) ORDER BY ts ASC, _rid ASC`
        )
        .all(String(sessionId), cap);
      return rows.map((r) => ({
        id: String(r.id),
        sessionId: String(r.session_id),
        ts: Number(r.ts ?? 0),
        kind: String(r.kind),
        agentId: String(r.agent_id),
        agentName: String(r.agent_name),
        repo: String(r.repo ?? "all"),
        state: r.state ? String(r.state) : undefined,
        bubble: r.bubble ? String(r.bubble) : undefined,
        summary: String(r.summary),
        detail: r.detail ? String(r.detail) : undefined,
        tone: String(r.tone ?? "neutral")
      }));
    },

    deleteDvrSession(sessionId) {
      db.prepare("DELETE FROM dvr_events WHERE session_id = ?").run(String(sessionId));
      const info = db.prepare("DELETE FROM dvr_sessions WHERE id = ?").run(String(sessionId));
      return Number(info.changes) > 0;
    },

    getSnapshot() {
      return {
        dbPath,
        facts: this.listFacts({ limit: 80 }),
        tasks: this.listTasks({ includeArchived: true }),
        handoffs: this.readInbox({ limit: 40 }),
        cronRuns: this.getRecentCronRuns({ limit: 30 }),
        projectRules: this.listProjectRules(),
        dvrSupported: true,
        dvrSessions: this.listDvrSessions({ limit: 20 })
      };
    }
  };
}
