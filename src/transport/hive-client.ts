import type { BlackboardFact, DvrEvent, DvrSessionSummary, KanbanTask } from "./types";

export const DEFAULT_HIVE_URL = "http://127.0.0.1:3774";

let activeHiveBaseUrl = DEFAULT_HIVE_URL;
let activeHiveToken = "";

export function normalizeHiveUrl(raw?: unknown): string {
  const trimmed = (typeof raw === "string" ? raw : "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_HIVE_URL;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export function setActiveHiveUrl(raw?: string | null, token?: string): string {
  activeHiveBaseUrl = normalizeHiveUrl(raw);
  activeHiveToken = token?.trim() ?? "";
  return activeHiveBaseUrl;
}

// The token belongs to the address it was confirmed with.
function hiveAuth(baseUrl: string): Record<string, string> {
  return activeHiveToken && baseUrl === activeHiveBaseUrl ? { authorization: `Bearer ${activeHiveToken}` } : {};
}

export function getActiveHiveUrl(): string {
  return activeHiveBaseUrl;
}

export interface HiveHandoff {
  id: string;
  fromAgent: string;
  toAgent: string;
  repo: string;
  kind: "handoff" | "brief" | "status";
  summary: string;
  body: string;
  status: "unread" | "read" | "done";
  timestamp: string;
}

export interface HiveCronRun {
  id: string;
  automationId: string;
  name: string;
  route: string;
  outcome: "ok" | "warn" | "fail";
  summary: string;
  durationMs: number;
  ranAt: string;
}

export interface HiveCliConfig {
  id: "claude-code" | "codex-cli" | "antigravity-gemini" | "opencode";
  label: string;
  file: string;
  format: "json" | "toml";
  snippet: string;
}

export interface HiveSnapshot {
  dbPath: string;
  facts: BlackboardFact[];
  tasks: KanbanTask[];
  handoffs: HiveHandoff[];
  cronRuns: HiveCronRun[];
  projectRules?: Record<string, string>;
  dvrSupported?: boolean;
  dvrSessions?: DvrSessionSummary[];
}

export const DEFAULT_CLI_CONFIGS: HiveCliConfig[] = [
  {
    id: "claude-code",
    label: "Claude Code",
    file: "~/.claude.json",
    format: "json",
    snippet: JSON.stringify(
      {
        mcpServers: {
          "stagefloor-hive": {
            command: "node",
            args: ["<path-to-stage-floor>/server/hive-mcp/index.mjs", "--stdio"]
          }
        }
      },
      null,
      2
    )
  },
  {
    id: "codex-cli",
    label: "Codex CLI",
    file: "~/.codex/config.toml",
    format: "toml",
    snippet: [
      `[mcp_servers.stagefloor-hive]`,
      `command = "node"`,
      `args = ["<path-to-stage-floor>/server/hive-mcp/index.mjs", "--stdio"]`
    ].join("\n")
  },
  {
    id: "antigravity-gemini",
    label: "Antigravity / Gemini",
    file: "~/.gemini/antigravity/mcp_config.json",
    format: "json",
    snippet: JSON.stringify(
      {
        mcpServers: {
          "stagefloor-hive": {
            command: "node",
            args: ["<path-to-stage-floor>/server/hive-mcp/index.mjs", "--stdio"]
          }
        }
      },
      null,
      2
    )
  },
  {
    id: "opencode",
    label: "OpenCode",
    file: "opencode.json",
    format: "json",
    snippet: JSON.stringify(
      {
        mcp: {
          "stagefloor-hive": {
            type: "local",
            command: ["node", "<path-to-stage-floor>/server/hive-mcp/index.mjs", "--stdio"],
            enabled: true
          }
        }
      },
      null,
      2
    )
  }
];

async function hiveFetch<T>(path: string, init?: RequestInit, baseUrl = activeHiveBaseUrl): Promise<T | null> {
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 1600) : null;
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        ...init,
        signal: controller?.signal,
        headers: {
          "content-type": "application/json",
          ...hiveAuth(baseUrl),
          ...(init?.headers ?? {})
        }
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

// Pages that Hive accepts unless STAGEFLOOR_UI_PORT is set. See studioOrigins in server/hive-mcp/http-api.mjs.
const DEFAULT_PAGES = /^(http:\/\/(localhost|127\.0\.0\.1):5174|tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/;

/**
 * Explains why a running Hive gave no data, and which setting changes that.
 * Also tells when another program answers. Returns null when nothing answers or no reason is known.
 */
export async function explainHiveRefusal(
  baseUrl = activeHiveBaseUrl,
  pageOrigin = window.location.origin
): Promise<{ title: string; fix: string } | null> {
  const url = `${baseUrl}/api/hive/health`;
  const start = "where Hive starts, then restart Hive.";
  const otherProgram = {
    title: `Something other than Hive answers at ${baseUrl}.`,
    fix: "Enter the address of your Hive above, or start Hive on a free port with STAGEFLOOR_HIVE_PORT and enter that port."
  };
  try {
    // The browser hides a refusal from the page. This request asks for no answer, so it only fails without a server.
    await fetch(url, { mode: "no-cors", signal: AbortSignal.timeout(1600) });
  } catch {
    return null;
  }
  try {
    const res = await fetch(url, { headers: hiveAuth(baseUrl), signal: AbortSignal.timeout(1600) });
    if (res.status === 401) {
      return {
        title: activeHiveToken ? "Hive refused the token." : "Hive needs a token.",
        fix: "Enter the value of STAGEFLOOR_HIVE_TOKEN as the Hive token, then choose Sync."
      };
    }
    const answer = await res.text();
    if (res.status === 403 && answer.includes("Host header")) {
      return {
        title: "Hive refused this address.",
        fix: `Set STAGEFLOOR_HIVE_ALLOWED_HOSTS=${new URL(baseUrl).hostname} ${start}`
      };
    }
    if (!answer.includes("stagefloor-hive")) return otherProgram;
  } catch (err) {
    if (err instanceof TypeError && DEFAULT_PAGES.test(pageOrigin)) {
      return {
        title: `No Hive that accepts this page answers at ${baseUrl}.`,
        fix: "Enter the address of your Hive above, or start Hive without STAGEFLOOR_UI_PORT. If another program uses this port, start Hive on a free one with STAGEFLOOR_HIVE_PORT and enter it."
      };
    }
    if (err instanceof TypeError && pageOrigin !== "null") {
      return {
        title: "Hive refused this page.",
        fix: `Set STAGEFLOOR_HIVE_ALLOWED_ORIGINS=${pageOrigin} ${start} Separate several with commas. If that does not help, another program uses this address.`
      };
    }
  }
  return null;
}

/** The items Hive has, after the new ones that wait for this Hive or for one at another address. */
export function keepUnsent<T extends { id: string; unsentTo?: string }>(local: T[], stored: T[]): T[] {
  const known = new Set(stored.map(item => item.id));
  return [...local.filter(item => item.unsentTo && !known.has(item.id)), ...stored];
}

/**
 * Calls onUpdate when Hive data changes, and onClosed each time the connection ends or cannot be made,
 * with true when the server answered but refused it. It reconnects by itself.
 * Returns a function that closes the connection.
 */
export function subscribeHive(
  onUpdate: () => void, baseUrl = activeHiveBaseUrl, onClosed?: (refused: boolean) => void
): () => void {
  const url = `${baseUrl}/api/hive/events`;
  const headers = hiveAuth(baseUrl);
  if (!headers.authorization) {
    if (typeof EventSource === "undefined") return () => {};
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      source = new EventSource(url);
      source.onmessage = onUpdate;
      source.onerror = () => {
        // The browser reconnects after a lost connection, but gives up after a refusal.
        const refused = source.readyState === EventSource.CLOSED;
        if (refused) retry = setTimeout(open, 3000);
        onClosed?.(refused);
      };
    };
    open();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }
  // EventSource cannot send a token, so read the same stream with fetch.
  const controller = new AbortController();
  const { signal } = controller;
  void (async () => {
    while (!signal.aborted) {
      let refused = false;
      try {
        const res = await fetch(url, { headers, signal });
        refused = !res.ok;
        const reader = res.ok ? res.body?.getReader() : undefined;
        for (let tail = ""; reader;) {
          const { done, value } = await reader.read();
          if (done) break;
          const events = (tail + new TextDecoder().decode(value)).split("\n\n");
          tail = events.pop() ?? "";
          if (events.length && !signal.aborted) onUpdate();
        }
      } catch {
        /* The connection closed. Try again below unless this was asked for. */
      }
      if (signal.aborted) return;
      onClosed?.(refused);
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  })();
  return () => controller.abort();
}

export async function fetchHiveSnapshot(baseUrl = activeHiveBaseUrl): Promise<HiveSnapshot | null> {
  const snapshot = await hiveFetch<HiveSnapshot>("/api/hive/snapshot", undefined, baseUrl);
  if (!snapshot || typeof snapshot.dbPath !== "string" || !Array.isArray(snapshot.facts)
    || !Array.isArray(snapshot.tasks) || !Array.isArray(snapshot.handoffs) || !Array.isArray(snapshot.cronRuns)) return null;
  if (!snapshot.facts.every(fact => fact && typeof fact.id === "string" && typeof fact.text === "string")
    || !snapshot.tasks.every(task => task && typeof task.id === "string" && typeof task.title === "string")) return null;
  return snapshot;
}

export async function fetchHiveConfigs(
  baseUrl = activeHiveBaseUrl
): Promise<{ dbPath: string; configs: HiveCliConfig[] } | null> {
  return hiveFetch<{ dbPath: string; configs: HiveCliConfig[] }>("/api/hive/configs", undefined, baseUrl);
}

export async function searchHiveFacts(
  query: string,
  baseUrl = activeHiveBaseUrl
): Promise<BlackboardFact[] | null> {
  const res = await hiveFetch<{ facts: BlackboardFact[] }>(
    `/api/hive/facts?q=${encodeURIComponent(query)}`,
    undefined,
    baseUrl
  );
  return res?.facts ?? null;
}

export async function hivePinFact(
  fact: { id?: string; author: string; text: string; repo?: string; timestamp?: string },
  baseUrl = activeHiveBaseUrl
): Promise<BlackboardFact | null> {
  const res = await hiveFetch<{ fact: BlackboardFact }>(
    "/api/hive/facts",
    { method: "POST", body: JSON.stringify(fact) },
    baseUrl
  );
  return res?.fact ?? null;
}

export async function hiveDeleteFact(id: string, baseUrl = activeHiveBaseUrl): Promise<boolean> {
  const res = await hiveFetch<{ deleted: boolean }>(
    `/api/hive/facts/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    baseUrl
  );
  return Boolean(res?.deleted);
}

export async function hiveSaveProjectRules(
  repo: string,
  rules: string,
  baseUrl = activeHiveBaseUrl
): Promise<{ repo: string; rules: string } | null> {
  return hiveFetch<{ repo: string; rules: string }>(
    `/api/hive/rules/${encodeURIComponent(repo)}`,
    { method: "PUT", body: JSON.stringify({ rules }) },
    baseUrl
  );
}

export async function hiveCreateTask(
  task: { id?: string; title: string; repo?: string; priority?: "p0" | "p1" | "p2"; col?: 0 | 1 | 2; tag?: string; agentId?: string; archived?: boolean },
  baseUrl = activeHiveBaseUrl
): Promise<KanbanTask | null> {
  const res = await hiveFetch<{ task: KanbanTask }>(
    "/api/hive/tasks",
    { method: "POST", body: JSON.stringify(task) },
    baseUrl
  );
  return res?.task ?? null;
}

export async function hivePatchTask(
  id: string,
  patch: Record<string, unknown>,
  baseUrl = activeHiveBaseUrl
): Promise<KanbanTask | null> {
  const res = await hiveFetch<{ task: KanbanTask }>(
    `/api/hive/tasks/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
    baseUrl
  );
  return res?.task ?? null;
}

export async function hiveDeleteTask(id: string, baseUrl = activeHiveBaseUrl): Promise<boolean> {
  const res = await hiveFetch<{ deleted: boolean }>(
    `/api/hive/tasks/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    baseUrl
  );
  return Boolean(res?.deleted);
}

export async function hivePostHandoff(
  payload: { fromAgent: string; toAgent: string; repo?: string; kind?: "handoff" | "brief" | "status"; summary: string; body?: string },
  baseUrl = activeHiveBaseUrl
): Promise<HiveHandoff | null> {
  const res = await hiveFetch<{ handoff: HiveHandoff }>(
    "/api/hive/handoffs",
    { method: "POST", body: JSON.stringify(payload) },
    baseUrl
  );
  return res?.handoff ?? null;
}

export async function hiveCreateDvrSession(
  payload: { id?: string; title: string; repo?: string; startedAt?: number },
  baseUrl = activeHiveBaseUrl
): Promise<DvrSessionSummary | null> {
  const res = await hiveFetch<{ session: DvrSessionSummary }>(
    "/api/hive/dvr/sessions",
    { method: "POST", body: JSON.stringify(payload) },
    baseUrl
  );
  return res?.session ?? null;
}

export async function hiveRecordDvrEvent(
  event: Omit<DvrEvent, "id"> & { id?: string },
  baseUrl = activeHiveBaseUrl
): Promise<DvrEvent | null> {
  const res = await hiveFetch<{ event: DvrEvent }>(
    "/api/hive/dvr/events",
    { method: "POST", body: JSON.stringify(event) },
    baseUrl
  );
  return res?.event ?? null;
}

export async function hiveListDvrSessions(baseUrl = activeHiveBaseUrl): Promise<DvrSessionSummary[] | null> {
  const res = await hiveFetch<{ sessions: DvrSessionSummary[] }>("/api/hive/dvr/sessions", undefined, baseUrl);
  return res?.sessions ?? null;
}

export async function hiveGetDvrEvents(sessionId: string, baseUrl = activeHiveBaseUrl): Promise<DvrEvent[] | null> {
  const res = await hiveFetch<{ events: DvrEvent[] }>(
    `/api/hive/dvr/sessions/${encodeURIComponent(sessionId)}/events`,
    undefined,
    baseUrl
  );
  return res?.events ?? null;
}

export async function hiveDeleteDvrSession(sessionId: string, baseUrl = activeHiveBaseUrl): Promise<boolean> {
  const res = await hiveFetch<{ deleted: boolean }>(
    `/api/hive/dvr/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" },
    baseUrl
  );
  return Boolean(res?.deleted);
}

export async function hiveAckHandoff(
  id: string,
  status: "read" | "done",
  baseUrl = activeHiveBaseUrl
): Promise<boolean> {
  const res = await hiveFetch<{ updated: boolean }>(
    `/api/hive/handoffs/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify({ status }) },
    baseUrl
  );
  return Boolean(res?.updated);
}

export async function hiveRecordCronRun(
  payload: { automationId: string; name: string; route: string; outcome?: "ok" | "warn" | "fail"; summary: string; durationMs?: number },
  baseUrl = activeHiveBaseUrl
): Promise<HiveCronRun | null> {
  const res = await hiveFetch<{ run: HiveCronRun }>(
    "/api/hive/cron-runs",
    { method: "POST", body: JSON.stringify(payload) },
    baseUrl
  );
  return res?.run ?? null;
}
