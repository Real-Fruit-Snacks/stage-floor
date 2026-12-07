import fs from "node:fs";
import path from "node:path";

const PKG_VERSION = (() => {
  try {
    const pkgPath = path.resolve(import.meta.dirname, "..", "..", "package.json");
    const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return typeof parsed?.version === "string" && parsed.version ? parsed.version : "0.1.1";
  } catch {
    return "0.1.1";
  }
})();

export const HIVE_MCP_TOOLS = [
  /* 1. Hive Memory Blackboard (FTS5) */
  {
    name: "pin_fact",
    description: "Pin a durable architecture decision, convention, or pitfall to the shared SQLite FTS5 Hive Memory blackboard.",
    inputSchema: {
      type: "object",
      properties: {
        author: { type: "string", description: "Agent ID or name (e.g. ORCH-01, CLAUDE-A, CODEX-B)" },
        repo: { type: "string", description: "Repository name or 'all'" },
        text: { type: "string", description: "Concise fact to remember across threads" }
      },
      required: ["text"]
    }
  },
  {
    name: "search_facts",
    description: "Full-text search (SQLite FTS5 BM25) over shared Hive Memory facts.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search terms (e.g. 'PKCE', 'LX 512', 't3-mcp-hive')" },
        repo: { type: "string", description: "Optional repository filter" },
        limit: { type: "number", description: "Max results (default 25)" }
      },
      required: ["query"]
    }
  },
  {
    name: "list_facts",
    description: "List recent pinned Hive Memory facts ordered newest-first.",
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Optional repository filter" },
        limit: { type: "number", description: "Max facts to return (default 50)" }
      }
    }
  },

  /* 2. Tasks Kanban */
  {
    name: "list_tasks",
    description: "List Kanban tasks across Queued (0), Worktree Active (1), and Ready to Merge (2).",
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Optional repository filter" },
        includeArchived: { type: "boolean", description: "Include archived tasks" }
      }
    }
  },
  {
    name: "create_task",
    description: "Create a new task on the shared Studio Kanban board.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Concise imperative task title" },
        repo: { type: "string", description: "Repository name (default 'stage-floor')" },
        priority: { type: "string", enum: ["p0", "p1", "p2"], description: "Priority tier" },
        agentId: { type: "string", description: "Optional assigned agent ID" }
      },
      required: ["title"]
    }
  },
  {
    name: "claim_task",
    description: "Claim a queued Kanban task for an agent and move it into Worktree Active (col=1).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task ID" },
        agentId: { type: "string", description: "Claiming agent ID (e.g. CLAUDE-A)" },
        tag: { type: "string", description: "Optional badge/worktree tag" }
      },
      required: ["id", "agentId"]
    }
  },
  {
    name: "advance_task",
    description: "Advance a Kanban task one stage forward (0 -> 1 -> 2 Ready to Merge).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task ID" }
      },
      required: ["id"]
    }
  },
  {
    name: "edit_task",
    description: "Edit a Kanban task title, column, priority, or archived status.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task ID" },
        title: { type: "string" },
        col: { type: "number", enum: [0, 1, 2] },
        priority: { type: "string", enum: ["p0", "p1", "p2"] },
        archived: { type: "boolean" }
      },
      required: ["id"]
    }
  },
  {
    name: "delete_task",
    description: "Permanently remove a task from the Kanban board.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task ID" }
      },
      required: ["id"]
    }
  },

  /* 3. Cross-Agent Handoffs & Briefs */
  {
    name: "post_handoff",
    description: "Post a cross-agent handoff, brief, or review request to another agent or the Director (ORCH-01).",
    inputSchema: {
      type: "object",
      properties: {
        fromAgent: { type: "string", description: "Sender agent ID" },
        toAgent: { type: "string", description: "Recipient agent ID or 'ORCH-01' or 'all'" },
        repo: { type: "string", description: "Repository name or 'all'" },
        kind: { type: "string", enum: ["handoff", "brief", "status"] },
        summary: { type: "string", description: "One-line summary" },
        body: { type: "string", description: "Detailed context, file paths, or verification notes" }
      },
      required: ["fromAgent", "summary"]
    }
  },
  {
    name: "read_inbox",
    description: "Read cross-agent handoffs, briefs, and status reports addressed to an agent (or 'all').",
    inputSchema: {
      type: "object",
      properties: {
        toAgent: { type: "string", description: "Filter by recipient agent ID (includes 'all')" },
        status: { type: "string", enum: ["unread", "read", "done"] },
        limit: { type: "number" }
      }
    }
  },
  {
    name: "ack_handoff",
    description: "Mark a handoff message as 'read' or 'done'.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Handoff ID" },
        status: { type: "string", enum: ["read", "done", "unread"] }
      },
      required: ["id"]
    }
  },
  {
    name: "report_status",
    description: "Post a live status report to Director (ORCH-01) so the studio control plane stays in sync.",
    inputSchema: {
      type: "object",
      properties: {
        agentId: { type: "string", description: "Reporting agent ID" },
        repo: { type: "string" },
        summary: { type: "string", description: "Short live status line" },
        details: { type: "string" }
      },
      required: ["agentId", "summary"]
    }
  },

  /* 4. Scheduled / Cron Run Logs */
  {
    name: "record_cron_run",
    description: "Log the outcome and summary of a scheduled automation or nightly audit job.",
    inputSchema: {
      type: "object",
      properties: {
        automationId: { type: "string" },
        name: { type: "string" },
        route: { type: "string", description: "Agent/provider route (e.g. LOCAL-D / Qwen3)" },
        outcome: { type: "string", enum: ["ok", "warn", "fail"] },
        summary: { type: "string" },
        durationMs: { type: "number" }
      },
      required: ["name", "summary"]
    }
  },
  {
    name: "get_recent_runs",
    description: "Fetch recent scheduled / cron automation run logs.",
    inputSchema: {
      type: "object",
      properties: {
        automationId: { type: "string" },
        limit: { type: "number" }
      }
    }
  }
];

export function buildCliRegistrationConfigs(entryScriptPath, dbPath) {
  const normScript = path.resolve(entryScriptPath).replace(/\\/g, "/");
  const normDb = path.resolve(dbPath).replace(/\\/g, "/");

  return [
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
              args: [normScript, "--stdio"],
              env: { STAGEFLOOR_HIVE_DB: normDb }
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
        `args = ["${normScript}", "--stdio"]`,
        `[mcp_servers.stagefloor-hive.env]`,
        `STAGEFLOOR_HIVE_DB = "${normDb}"`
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
              args: [normScript, "--stdio"],
              env: { STAGEFLOOR_HIVE_DB: normDb }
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
              command: ["node", normScript, "--stdio"],
              environment: { STAGEFLOOR_HIVE_DB: normDb },
              enabled: true
            }
          }
        },
        null,
        2
      )
    }
  ];
}

function executeTool(hive, name, args = {}) {
  switch (name) {
    case "pin_fact":
      return hive.pinFact(args);
    case "search_facts":
      return hive.searchFacts(args.query, { repo: args.repo, limit: args.limit });
    case "list_facts":
      return hive.listFacts({ repo: args.repo, limit: args.limit });
    case "list_tasks":
      return hive.listTasks({ repo: args.repo, includeArchived: args.includeArchived });
    case "create_task":
      return hive.createTask(args);
    case "claim_task":
      return hive.claimTask(args);
    case "advance_task":
      return hive.advanceTask(args.id);
    case "edit_task":
      return hive.updateTask(args.id, args);
    case "delete_task":
      return { deleted: hive.deleteTask(args.id), id: args.id };
    case "post_handoff":
      return hive.postHandoff(args);
    case "read_inbox":
      return hive.readInbox({ toAgent: args.toAgent, status: args.status, limit: args.limit });
    case "ack_handoff":
      return { updated: hive.ackHandoff(args.id, args.status ?? "read"), id: args.id };
    case "report_status":
      return hive.postHandoff({
        fromAgent: args.agentId,
        toAgent: "ORCH-01",
        repo: args.repo ?? "all",
        kind: "status",
        summary: args.summary,
        body: args.details ?? ""
      });
    case "record_cron_run":
      return hive.recordCronRun(args);
    case "get_recent_runs":
      return hive.getRecentCronRuns({ automationId: args.automationId, limit: args.limit });
    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

/**
 * Pure JSON-RPC 2.0 MCP message dispatcher (unit-testable without spawning child processes).
 * Returns a response object or `null` for notifications.
 */
export function handleMcpMessage(hive, msg) {
  if (!msg || typeof msg !== "object") {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request" } };
  }
  const { id, method, params } = msg;
  const isNotification = id === undefined;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "stagefloor-hive", version: PKG_VERSION }
      }
    };
  }
  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }
  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: HIVE_MCP_TOOLS }
    };
  }
  if (method === "tools/call") {
    const toolName = String(params?.name ?? "");
    const toolArgs = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
    try {
      const data = executeTool(hive, toolName, toolArgs);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          isError: false
        }
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
          isError: true
        }
      };
    }
  }

  if (isNotification) return null;
  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${String(method)}` }
  };
}
