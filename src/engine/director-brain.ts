import type {
  ApprovalGate,
  AutomationItem,
  BlackboardFact,
  FloorAgent,
  KanbanTask,
  McpServerItem,
  ProviderQuota,
  RoleTier,
  ThreadTurn
} from "../transport/types";

export type StudioPageId =
  | "floor"
  | "wall"
  | "thread"
  | "preview"
  | "pty"
  | "diffs"
  | "inbox"
  | "routing"
  | "tasks"
  | "memory"
  | "mcp"
  | "settings";

export interface StudioSnapshot {
  agents: FloorAgent[];
  tasks: KanbanTask[];
  gates: ApprovalGate[];
  providers: ProviderQuota[];
  tiers: RoleTier[];
  facts: BlackboardFact[];
  mcps: McpServerItem[];
  automations: AutomationItem[];
}

export type DirectorEffect =
  | { type: "add_task"; title: string; tag: string; col: 0 | 1 | 2; agentId?: string }
  | { type: "move_task"; taskId: string; col: 0 | 1 | 2; agentId?: string; tag?: string }
  | { type: "dispatch_agent"; agentId: string; prompt: string }
  | { type: "terminal_cmd"; agentId: string; command: string }
  | { type: "pin_fact"; text: string }
  | { type: "toggle_mcp"; mcpId: string; enabled: boolean }
  | { type: "run_automation"; automationId: string }
  | { type: "navigate"; page: StudioPageId }
  | { type: "launch_swarm"; brief: string; autoVerify: boolean }
  | { type: "floor_action"; kind: "brief" | "huddle" | "whiteboard" | "ok" | "confetti"; bubble: string };

export interface DirectorPlan {
  replyText: string;
  thinking: string;
  tools: NonNullable<ThreadTurn["tools"]>;
  effects: DirectorEffect[];
}

export const DIRECTOR_CAPABILITIES = [
  { id: "kanban", tool: "kanban.{list,create,assign,move}", label: "Tasks Kanban", desc: "Create, triage, assign to crew worktrees, and advance cards across Queued -> In Worktrees -> Ready to Merge." },
  { id: "routing", tool: "routing.{inspectQuota,resolveTier,dispatch}", label: "Model Routing & Failover", desc: "Select providers via Role Tiers while honoring 5h soft caps and 429 cooldowns." },
  { id: "agents", tool: "agents.{dispatch,brief,huddle}", label: "Crew Orchestration", desc: "Decompose briefs into isolated worktree tasks for Architect, Verifier, Designer, Scribe, Archivist, and Reception." },
  { id: "memory", tool: "memory.{pin,search}", label: "Hive Memory Blackboard", desc: "Pin architectural decisions and query shared SQLite FTS5 facts across threads." },
  { id: "approvals", tool: "approvals.inspect", label: "Approval Inbox Triage", desc: "Inspect pending command gates and summarize scope/risk (human operator retains final Approve/Deny authority)." },
  { id: "pty", tool: "terminal.write", label: "Terminal Deck PTYs", desc: "Dispatch test or diagnostic commands into any agent's persistent host PTY." },
  { id: "diffs", tool: "diffs.review", label: "Git & Diffs Review", desc: "Track modified files across active isolated worktrees before merge." },
  { id: "mcp", tool: "mcp.{toggle,cron.run}", label: "MCP Servers & Cron", desc: "Enable/disable studio MCP servers and trigger scheduled local automations." }
] as const;

export const DIRECTOR_AGENTS_MD = `# AGENTS.md

- Isolate parallel work inside dedicated git worktrees (\`wt/*\`).
- Follow Real-Fruit-Snacks Cyclorama Dawn tokens (LX 263 dark default, LX 512 light opt-in).
- Pin shared architectural decisions to \`stagefloor-hive\` MCP.

## Director (ORCH-01) Studio Control Plane
The Director orchestrates every subsystem of \`stage-floor\` via \`stagefloor-hive\` MCP:
1. **Tasks Kanban** (\`kanban.create\`, \`kanban.assign\`, \`kanban.move\`): queue backlog work, assign queued cards to the right specialist worktree, and advance finished cards to Ready to Merge.
2. **Routing & Quotas** (\`routing.resolveTier\`, \`routing.inspectQuota\`): route Tier 1/2/3 tasks with automatic 429 & soft-cap failover (including $0 local Ollama fallback).
3. **Approval Inbox** (\`approvals.inspect\`): triage and explain pending permission gates. Never bypass operator Approve/Deny sign-off.
4. **Hive Memory** (\`memory.pin\`, \`memory.search\`): record durable decisions and search cross-thread facts.
5. **Terminal Deck & Diffs** (\`terminal.write\`, \`diffs.review\`): run verification commands in crew PTYs and review worktree diffs before merge.
6. **MCP & Cron** (\`mcp.toggle\`, \`cron.run\`): manage MCP tools and trigger local scheduled audits.`;

export const DIRECTOR_T3_JSON = `{
  "project": "stage-floor",
  "directorAgent": "ORCH-01",
  "defaultProvider": "claude-code",
  "permissionMode": "full-access",
  "worktrees": { "isolated": true, "baseBranch": "main" },
  "mcpServers": ["stagefloor-hive", "git-worktree", "sqlite-blackboard"],
  "directorTools": [
    "kanban.list",
    "kanban.create",
    "kanban.assign",
    "kanban.move",
    "routing.resolveTier",
    "approvals.inspect",
    "memory.pin",
    "memory.search",
    "terminal.write",
    "diffs.review",
    "mcp.toggle",
    "cron.run"
  ]
}`;

export function resolveProviderForTier(
  tierId: string,
  providers: ProviderQuota[],
  tiers: RoleTier[],
  autoFailover = true,
  overrideProviderId?: string
): { prov: ProviderQuota; reason: string; failover: boolean } {
  const isBlocked = (id: string) => {
    const p = providers.find((x) => x.id === id);
    if (!p) return true;
    if (!autoFailover) return p.rateLimited;
    return p.rateLimited || (!p.local && p.usedPct >= p.softCap);
  };

  if (overrideProviderId && !isBlocked(overrideProviderId)) {
    const ov = providers.find((x) => x.id === overrideProviderId);
    if (ov) return { prov: ov, reason: "pinned override", failover: false };
  }

  const tier = tiers.find((t) => t.id === tierId) ?? tiers[0];
  if (tier) {
    const chain = [tier.primary, tier.fallback1, tier.fallback2];
    for (let i = 0; i < chain.length; i++) {
      const p = providers.find((x) => x.id === chain[i]);
      if (p && !isBlocked(p.id)) {
        if (i === 0) return { prov: p, reason: `${tier.tag} primary`, failover: false };
        const orig = providers.find((x) => x.id === chain[0]);
        return {
          prov: p,
          reason: `failover (${orig?.rateLimited ? `${orig.name} 429` : `${orig?.name ?? chain[0]} >= ${orig?.softCap ?? 80}%`})`,
          failover: true
        };
      }
    }
  }

  const localFallback = providers.find((p) => p.local) ?? providers[providers.length - 1];
  if (!localFallback) {
    return {
      prov: { id: "none", name: "No Provider Configured", models: "none", usedPct: 0, softCap: 100, rateLimited: false, local: true },
      reason: "no active provider",
      failover: false
    };
  }
  return { prov: localFallback, reason: "emergency local fallback", failover: true };
}

export function inferTierAndSpecialist(
  text: string,
  agents: FloorAgent[]
): { agent: FloorAgent; tierId: string; tag: string } {
  const q = text.toLowerCase();
  const byId = (id: string) => agents.find((a) => a.id === id);
  const byName = (name: string) => agents.find((a) => a.name.toLowerCase() === name);

  // Explicit agent name mentions win first
  for (const a of agents) {
    if (a.id === "ORCH-01") continue;
    if (q.includes(a.name.toLowerCase()) || q.includes(a.id.toLowerCase())) {
      const tierId = a.tier === "[tier-1]" ? "t1" : a.tier === "[tier-3]" ? "t3" : "t2";
      return { agent: a, tierId, tag: a.worktree };
    }
  }

  if (/(test|verify|verif|ci|cargo|pytest|integration|replay|qa|regression)/.test(q)) {
    const ag = byId("CODEX-B") ?? byName("verifier") ?? agents[1] ?? agents[0];
    return { agent: ag, tierId: "t2", tag: ag.worktree };
  }
  if (/(ui|ux|css|brand|contrast|light mode|dark mode|pixel|design|layout|mobile|whiteboard|token)/.test(q)) {
    const ag = byId("GEMINI-C") ?? byName("designer") ?? agents[1] ?? agents[0];
    return { agent: ag, tierId: "t2", tag: ag.worktree };
  }
  if (/(doc|readme|changelog|release|guide|notes|write)/.test(q)) {
    const ag = byId("WRITER-E") ?? byName("scribe") ?? agents[1] ?? agents[0];
    return { agent: ag, tierId: "t2", tag: ag.worktree };
  }
  if (/(memory|sqlite|blackboard|compact|local|ollama|cron|nightly|audit|index)/.test(q)) {
    const ag = byId("LOCAL-D") ?? byName("archivist") ?? agents[1] ?? agents[0];
    return { agent: ag, tierId: "t3", tag: ag.worktree };
  }
  if (/(intake|webhook|triage|inbox|visitor|call|reception)/.test(q)) {
    const ag = byId("FRONT-01") ?? byName("reception") ?? agents[1] ?? agents[0];
    return { agent: ag, tierId: "t3", tag: ag.worktree };
  }

  const arch = byId("CLAUDE-A") ?? byName("architect") ?? agents[1] ?? agents[0];
  return { agent: arch, tierId: "t1", tag: arch.worktree };
}

/** A random id. It starts with 0, so that it never begins with the id of another task, such as tsk-3. */
export function newTaskId(): string {
  return `tsk-0${Math.random().toFixed(10).slice(2)}`;
}

function findMatchingTask(prompt: string, tasks: KanbanTask[]): KanbanTask | undefined {
  const q = prompt.toLowerCase();
  const byId = tasks.find((t) => q.includes(t.id.toLowerCase()));
  if (byId) return byId;

  const words = q
    .replace(/[^a-z0-9\s/-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !["task", "kanban", "board", "move", "advance", "complete", "finish", "done", "ready", "merge", "assign", "dispatch", "director", "the", "this", "that"].includes(w));
  if (words.length === 0) return undefined;

  let best: KanbanTask | undefined;
  let bestScore = 0;
  for (const t of tasks) {
    const hay = `${t.title} ${t.tag}`.toLowerCase();
    const score = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

/**
 * Pure Director orchestration planner: turns any natural-language instruction sent to ORCH-01
 * into concrete, typed actions across Kanban, Routing, Approvals, Hive Memory, Terminals,
 * Diffs, MCP/Cron, and 2D Floor coordination.
 */
export function planDirectorTurn(rawPrompt: string, snap: StudioSnapshot): DirectorPlan {
  const prompt = rawPrompt.trim();
  const q = prompt.toLowerCase();

  // 0. AUTONOMOUS DIRECTOR SWARM LAUNCH
  const swarmMatch = prompt.match(/^(?:!swarm|launch\s+swarm|start\s+swarm|swarm)[:\-\s]+(.+)/i);
  if (swarmMatch && swarmMatch[1].trim()) {
    const brief = swarmMatch[1].trim();
    const autoVerify = !/\bno[-\s]?verify\b/i.test(prompt);
    return {
      thinking: `Operator requested an autonomous Director Swarm for "${brief}". Decomposing into isolated Git worktrees across configured Role Tiers and recording Hive handoffs.`,
      replyText: `Launching Autonomous Director Swarm for: **${brief}**.\n- Spawning isolated Git worktree threads mapped to your active Role Tiers & failover rules.\n- Pinning mission handoff briefs to \`stagefloor-hive\`.\n- ${autoVerify ? "Auto-Verifier enabled: Verifier thread will launch automatically once implementation worktrees settle." : "Auto-Verifier disabled for this run."}`,
      tools: [
        {
          kind: "subagent",
          label: "director.launchSwarm",
          summary: autoVerify ? "isolated worktrees + auto-verify" : "isolated worktrees",
          body: `brief: ${brief}\nautoVerify: ${autoVerify}`
        }
      ],
      effects: [
        { type: "launch_swarm", brief, autoVerify },
        { type: "floor_action", kind: "huddle", bubble: "launching swarm!" }
      ]
    };
  }

  // 1. HELP / CAPABILITIES
  if (/(^help\b|what can you do|capabilities|commands|how do you use)/.test(q)) {
    const summary = DIRECTOR_CAPABILITIES.map((c) => `- ${c.label} (${c.tool}): ${c.desc}`).join("\n");
    return {
      thinking: "Operator asked for Director capabilities. Returning the full stagefloor-hive studio toolset across all 9 views.",
      replyText: `I orchestrate every subsystem in stage-floor:\n${summary}\n\nTry: "add task: Audit mobile keyboard nav", "triage kanban", "move task tsk-3 to ready", "pin fact: Always run verify-brand.py", "check approvals", "check quotas", or "run nightly-brand-audit".`,
      tools: [
        {
          kind: "read",
          label: "stagefloor-hive.capabilities",
          summary: `${DIRECTOR_CAPABILITIES.length} subsystems`,
          body: DIRECTOR_CAPABILITIES.map((c) => `${c.tool} -> ${c.label}`).join("\n")
        }
      ],
      effects: [{ type: "floor_action", kind: "ok", bubble: "studio tools ready" }]
    };
  }

  // 2. KANBAN: CREATE TASK
  const addTaskMatch = prompt.match(/(?:add|create|queue|new)\s+(?:a\s+)?(?:kanban\s+)?task(?:\s+to\s+kanban)?[:\-\s]+(.+)/i);
  if (addTaskMatch && addTaskMatch[1].trim()) {
    const title = addTaskMatch[1].trim().replace(/^["']|["']$/g, "");
    const { agent, tierId } = inferTierAndSpecialist(title, snap.agents);
    const route = resolveProviderForTier(tierId, snap.providers, snap.tiers);
    const shouldStartNow = /\b(start|assign|immediately|now|dispatch)\b/i.test(prompt);
    const col: 0 | 1 = shouldStartNow ? 1 : 0;
    const tag = shouldStartNow ? agent.worktree : tierId === "t1" ? "arch" : tierId === "t3" ? "ops" : "feature";
    const effects: DirectorEffect[] = [
      { type: "add_task", title, tag, col, agentId: shouldStartNow ? agent.id : undefined },
      { type: "floor_action", kind: shouldStartNow ? "brief" : "whiteboard", bubble: shouldStartNow ? `assigned -> ${agent.name}` : "queued on kanban" }
    ];
    if (shouldStartNow) {
      effects.push({ type: "dispatch_agent", agentId: agent.id, prompt: `Execute Kanban task: ${title}` });
    }
    return {
      thinking: `Parsed Kanban task creation ("${title}"). Best specialist is ${agent.name} (${agent.id}) via ${route.prov.name} (${route.reason}).`,
      replyText: shouldStartNow
        ? `Created Kanban card "${title}" directly in In Worktrees, assigned to ${agent.name} (${agent.worktree}) via ${route.prov.name} (${route.reason}), and dispatched the worktree turn.`
        : `Added "${title}" to Tasks Kanban -> Queued (recommended owner: ${agent.name} via ${route.prov.name}). Say "triage kanban" or click Director Auto-Assign in Kanban to dispatch it into a worktree.`,
      tools: [
        {
          kind: "edit",
          label: "kanban.createTask",
          summary: col === 1 ? `In Worktrees · ${agent.name}` : "Queued",
          body: `title: ${title}\ncolumn: ${col === 1 ? "In Worktrees" : "Queued"}\ntag: ${tag}\nrecommended_route: ${agent.id} via ${route.prov.name} (${route.reason})`
        }
      ],
      effects
    };
  }

  // 3. KANBAN: ADVANCE / COMPLETE / MOVE TASK
  if (/(move|advance|complete|finish|mark|promote).*(task|kanban|tsk-|card|ready|merge|worktree)/i.test(q) || /\btsk-\d+\b/i.test(q)) {
    const target = findMatchingTask(prompt, snap.tasks) ?? snap.tasks.find((t) => t.col === 1) ?? snap.tasks.find((t) => t.col === 0);
    if (!target) {
      return {
        thinking: "Checked Kanban board; no tasks exist yet.",
        replyText: "The Tasks Kanban board has no cards to move yet. Add one with \"add task: <description>\".",
        tools: [{ kind: "read", label: "kanban.list", summary: "0 tasks", body: "No tasks currently on board." }],
        effects: []
      };
    }
    const wantReady = /(ready|merge|done|complete|finish)/i.test(q);
    const wantBacklog = /(back|queue|requeue|backlog)/i.test(q);
    const nextCol: 0 | 1 | 2 = wantBacklog ? 0 : wantReady ? 2 : (Math.min(2, target.col + 1) as 0 | 1 | 2);
    const { agent } = inferTierAndSpecialist(target.title, snap.agents);
    const nextAgentId = nextCol === 0 ? undefined : target.agentId ?? agent.id;
    const nextTag = nextCol === 2 ? "ready" : nextCol === 1 ? (snap.agents.find((a) => a.id === nextAgentId)?.worktree ?? target.tag) : target.tag;
    const colLabel = nextCol === 0 ? "Queued" : nextCol === 1 ? "In Worktrees" : "Ready to Merge";

    const effects: DirectorEffect[] = [
      { type: "move_task", taskId: target.id, col: nextCol, agentId: nextAgentId, tag: nextTag },
      { type: "floor_action", kind: nextCol === 2 ? "confetti" : "brief", bubble: `${target.id} -> ${colLabel}` }
    ];
    if (nextCol === 1 && nextAgentId) {
      effects.push({ type: "dispatch_agent", agentId: nextAgentId, prompt: `Pick up Kanban task (${target.id}): ${target.title}` });
    }
    if (nextCol === 2) {
      effects.push({ type: "pin_fact", text: `Kanban ${target.id} ("${target.title}") marked Ready to Merge.` });
    }
    return {
      thinking: `Matched Kanban card ${target.id} ("${target.title}", col ${target.col} -> ${nextCol}).`,
      replyText: `Moved ${target.id} ("${target.title}") to ${colLabel}${nextAgentId ? ` (owner: ${snap.agents.find((a) => a.id === nextAgentId)?.name ?? nextAgentId})` : ""}.${nextCol === 2 ? " Pinned completion to Hive Memory." : ""}`,
      tools: [
        {
          kind: "edit",
          label: "kanban.moveTask",
          summary: `${target.id} -> ${colLabel}`,
          body: `task: ${target.id} (${target.title})\nfrom_col: ${target.col} -> to_col: ${nextCol} (${colLabel})\nowner: ${nextAgentId ?? "unassigned"}`
        }
      ],
      effects
    };
  }

  // 4. KANBAN: TRIAGE / AUTO-ASSIGN QUEUED BACKLOG
  if (/(kanban|backlog|queued|triage\s+tasks|assign\s+tasks|pull\s+next\s+task|board)/i.test(q)) {
    const queued = snap.tasks.filter((t) => t.col === 0);
    const active = snap.tasks.filter((t) => t.col === 1);
    const ready = snap.tasks.filter((t) => t.col === 2);

    if (/(assign|triage|dispatch|start|pull|work|clear|run)/i.test(q) && queued.length > 0) {
      const effects: DirectorEffect[] = [];
      const lines: string[] = [];
      for (const task of queued) {
        const { agent, tierId } = inferTierAndSpecialist(task.title, snap.agents);
        const route = resolveProviderForTier(tierId, snap.providers, snap.tiers);
        effects.push({ type: "move_task", taskId: task.id, col: 1, agentId: agent.id, tag: agent.worktree });
        effects.push({ type: "dispatch_agent", agentId: agent.id, prompt: `Worktree task from Kanban (${task.id}): ${task.title}` });
        lines.push(`${task.id} "${task.title}" -> ${agent.name} (${agent.worktree}) via ${route.prov.name} [${route.reason}]`);
      }
      effects.push({ type: "pin_fact", text: `Director triaged ${queued.length} queued Kanban task(s) into isolated worktrees.` });
      effects.push({ type: "floor_action", kind: "brief", bubble: `triaged ${queued.length} tasks` });

      return {
        thinking: `Found ${queued.length} queued Kanban task(s). Matching each task to specialist tier and active quota-aware provider chain.`,
        replyText: `Triaged ${queued.length} queued Kanban task${queued.length === 1 ? "" : "s"} into In Worktrees:\n${lines.map((l) => `- ${l}`).join("\n")}`,
        tools: [
          {
            kind: "edit",
            label: "kanban.autoAssign",
            summary: `${queued.length} dispatched`,
            body: lines.join("\n")
          }
        ],
        effects
      };
    }

    const body = [
      `Queued (${queued.length}): ${queued.map((t) => `${t.id} ${t.title}`).join("; ") || "none"}`,
      `In Worktrees (${active.length}): ${active.map((t) => `${t.id} [${t.agentId ?? "unassigned"}] ${t.title}`).join("; ") || "none"}`,
      `Ready to Merge (${ready.length}): ${ready.map((t) => `${t.id} ${t.title}`).join("; ") || "none"}`
    ].join("\n");
    return {
      thinking: `Inspected Kanban state: ${queued.length} queued, ${active.length} active, ${ready.length} ready.`,
      replyText: `Tasks Kanban snapshot: ${queued.length} Queued · ${active.length} In Worktrees · ${ready.length} Ready to Merge.${queued.length > 0 ? ' Say "triage kanban" to auto-assign the queued backlog into crew worktrees.' : " Backlog is clear."}`,
      tools: [{ kind: "read", label: "kanban.list", summary: `${snap.tasks.length} cards`, body }],
      effects: [
        { type: "navigate", page: "tasks" },
        { type: "floor_action", kind: "whiteboard", bubble: `${snap.tasks.length} kanban cards` }
      ]
    };
  }

  // 5. HIVE MEMORY: PIN FACT OR SEARCH
  const pinMatch = prompt.match(/(?:pin\s+fact|remember|save\s+to\s+(?:hive\s+)?memory|log\s+fact|blackboard\s+pin)[:\-\s]+(.+)/i);
  if (pinMatch && pinMatch[1].trim()) {
    const factText = pinMatch[1].trim().replace(/^["']|["']$/g, "");
    return {
      thinking: "Writing shared architectural/operational fact to SQLite FTS5 Hive Blackboard as ORCH-01.",
      replyText: `Pinned to Hive Memory (stagefloor-hive): "${factText}". Every agent thread can now search this fact.`,
      tools: [
        {
          kind: "edit",
          label: "memory.pin",
          summary: "ORCH-01 -> blackboard",
          body: `[ORCH-01] ${factText}`
        }
      ],
      effects: [
        { type: "pin_fact", text: factText },
        { type: "floor_action", kind: "ok", bubble: "pinned hive fact" }
      ]
    };
  }
  if (/(memory|blackboard|facts|agents\.md|t3\.json)/i.test(q)) {
    const latest = snap.facts.slice(0, 4).map((f) => `[${f.author} ${f.timestamp}] ${f.text}`).join("\n");
    return {
      thinking: `Queried ${snap.facts.length} shared facts from Hive Blackboard.`,
      replyText: `Hive Memory currently holds ${snap.facts.length} pinned facts:\n${snap.facts.slice(0, 3).map((f) => `- [${f.author}] ${f.text}`).join("\n")}`,
      tools: [{ kind: "read", label: "memory.search", summary: `${snap.facts.length} facts`, body: latest || "No facts pinned." }],
      effects: [{ type: "navigate", page: "memory" }]
    };
  }

  // 6. APPROVAL INBOX TRIAGE (Strictly preserves human-in-the-loop gate authority!)
  if (/(approval|approvals|gate|gates|pending|blocked|inbox)/i.test(q)) {
    const pending = snap.gates.filter((g) => g.status === "pending");
    const askedToAutoApprove = /\b(approve|allow|accept)\b/i.test(q);
    if (pending.length === 0) {
      return {
        thinking: "Checked Approval Inbox; 0 gates pending.",
        replyText: "Approval Inbox is clear — 0 pending gates. Every worktree agent is unblocked.",
        tools: [{ kind: "read", label: "approvals.inspect", summary: "0 pending", body: "All gates resolved." }],
        effects: [{ type: "floor_action", kind: "ok", bubble: "0 gates pending" }]
      };
    }
    const list = pending.map((g) => `- ${g.agentName} (${g.scope}): ${g.command} — ${g.title}`).join("\n");
    const guardNote = askedToAutoApprove
      ? "\n\nSafety rule: As Director I triage and inspect gates, but human operator sign-off is required to click Approve or Deny. Opening Approval Inbox for you."
      : "\n\nOpening Approval Inbox so you can Approve or Deny each command.";
    return {
      thinking: `Inspected ${pending.length} pending gate(s). Preserving operator-only approval authority.`,
      replyText: `${pending.length} pending approval gate${pending.length === 1 ? "" : "s"}:\n${list}${guardNote}`,
      tools: [
        {
          kind: "read",
          label: "approvals.inspect",
          summary: `${pending.length} pending`,
          body: pending.map((g) => `${g.id} | ${g.agentId} | ${g.scope} | $ ${g.command}`).join("\n")
        }
      ],
      effects: [
        { type: "navigate", page: "inbox" },
        { type: "floor_action", kind: "brief", bubble: `${pending.length} gates to review` }
      ]
    };
  }

  // 7. MODEL ROUTING & QUOTA CHECK
  if (/(quota|quotas|routing|failover|429|provider|tiers|budget)/i.test(q)) {
    const tierLines = snap.tiers.map((t) => {
      const r = resolveProviderForTier(t.id, snap.providers, snap.tiers);
      return `- ${t.tag} ${t.name} -> ${r.prov.name} (${r.reason})`;
    });
    const provBody = snap.providers
      .map((p) => `${p.name}: ${p.usedPct}% / cap ${p.softCap}% ${p.rateLimited ? "[429 COOLDOWN]" : p.local ? "[LOCAL $0]" : "[OK]"}`)
      .join("\n");
    return {
      thinking: "Evaluated live 5h provider soft caps, 429 flags, and Role Tier fallback chains.",
      replyText: `Active Director Routing & Quota policy:\n${tierLines.join("\n")}`,
      tools: [{ kind: "read", label: "routing.inspectQuota", summary: `${snap.providers.length} providers`, body: provBody }],
      effects: [
        { type: "navigate", page: "routing" },
        { type: "floor_action", kind: "ok", bubble: "quotas balanced" }
      ]
    };
  }

  // 8. MCP SERVERS & CRON AUTOMATIONS
  if (/(mcp|cron|automation|nightly|webhook|compactor|chrome-devtools|sqlite-blackboard|git-worktree)/i.test(q)) {
    const matchedAuto = snap.automations.find(
      (a) => q.includes(a.name.toLowerCase()) || a.name.toLowerCase().split("-").some((tok) => tok.length >= 4 && q.includes(tok))
    );
    if (matchedAuto && /(run|trigger|fire|execute|start)/i.test(q)) {
      return {
        thinking: `Matched local automation ${matchedAuto.name} (${matchedAuto.route}).`,
        replyText: `Triggered local automation ${matchedAuto.name} (${matchedAuto.trigger} -> ${matchedAuto.route}).`,
        tools: [
          {
            kind: "bash",
            label: `cron.run ${matchedAuto.name}`,
            summary: matchedAuto.route,
            body: `trigger: ${matchedAuto.trigger}\nroute: ${matchedAuto.route}\nstatus: queued`
          }
        ],
        effects: [
          { type: "run_automation", automationId: matchedAuto.id },
          { type: "floor_action", kind: "ok", bubble: `ran ${matchedAuto.name}` }
        ]
      };
    }
    const matchedMcp = snap.mcps.find((m) => q.includes(m.name.toLowerCase()));
    if (matchedMcp && /(enable|disable|toggle|turn on|turn off)/i.test(q)) {
      const nextEnabled = /disable|turn off/i.test(q) ? false : /enable|turn on/i.test(q) ? true : !matchedMcp.enabled;
      return {
        thinking: `Updating MCP server ${matchedMcp.name} enabled=${nextEnabled}.`,
        replyText: `${nextEnabled ? "Enabled" : "Disabled"} MCP server ${matchedMcp.name} (${matchedMcp.transport}).`,
        tools: [
          {
            kind: "edit",
            label: `mcp.toggle ${matchedMcp.name}`,
            summary: nextEnabled ? "enabled" : "disabled",
            body: `${matchedMcp.name}: ${matchedMcp.enabled} -> ${nextEnabled}`
          }
        ],
        effects: [
          { type: "toggle_mcp", mcpId: matchedMcp.id, enabled: nextEnabled },
          { type: "floor_action", kind: "ok", bubble: `mcp ${matchedMcp.name}` }
        ]
      };
    }
    const mcpSummary = snap.mcps.map((m) => `${m.name} [${m.enabled ? "on" : "off"}]`).join(", ");
    const cronSummary = snap.automations.map((a) => `${a.name} (${a.trigger})`).join(", ");
    return {
      thinking: "Listing active MCP servers and local cron automations.",
      replyText: `MCP servers: ${mcpSummary}.\nAutomations: ${cronSummary}. Say "run nightly-brand-audit" or "enable chrome-devtools" to act on them.`,
      tools: [{ kind: "read", label: "mcp.status", summary: `${snap.mcps.filter((m) => m.enabled).length}/${snap.mcps.length} on`, body: `${mcpSummary}\n${cronSummary}` }],
      effects: [{ type: "navigate", page: "mcp" }]
    };
  }

  // 9. TERMINAL EXECUTION
  const termMatch = prompt.match(/^(?:run|exec|execute)\s+`?([^`]+?)`?(?:\s+(?:on|in)\s+([a-z0-9_-]+))?$/i);
  if (termMatch && !/automation|cron|nightly|huddle|standup/i.test(prompt)) {
    const cmd = termMatch[1].trim();
    const targetHint = termMatch[2] ?? cmd;
    const { agent } = inferTierAndSpecialist(targetHint, snap.agents);
    return {
      thinking: `Dispatching terminal command "${cmd}" to ${agent.name} (${agent.id}) PTY.`,
      replyText: `Dispatched "${cmd}" to ${agent.name}'s host PTY (${agent.worktree}).`,
      tools: [
        {
          kind: "bash",
          label: `terminal.write -> ${agent.name}`,
          summary: agent.worktree,
          body: `$ ${cmd}`,
          runnable: cmd
        }
      ],
      effects: [
        { type: "terminal_cmd", agentId: agent.id, command: cmd },
        { type: "floor_action", kind: "brief", bubble: `pty -> ${agent.name}` }
      ]
    };
  }

  // 10. GIT & DIFFS REVIEW
  if (/(diff|diffs|git|worktree changes|review changes|pr diff)/i.test(q)) {
    const activeTrees = snap.agents.filter((a) => a.id !== "ORCH-01" && a.id !== "FRONT-01");
    const summaryList =
      activeTrees.length > 0
        ? activeTrees.slice(0, 3).map((a) => `${a.worktree} on ${a.name}`).join(", ")
        : "active threads";
    const bodyLines =
      activeTrees.length > 0
        ? activeTrees.map((a) => `${a.name} (${a.repo} · ${a.worktree})`).join("\n")
        : "No active crew threads with worktrees yet.";
    return {
      thinking: "Reviewing active isolated worktree diffs across crew bays.",
      replyText: `Opening Git & Diffs to inspect ${summaryList}.`,
      tools: [
        {
          kind: "read",
          label: "diffs.review",
          summary: `${activeTrees.length} active bay${activeTrees.length === 1 ? "" : "s"}`,
          body: bodyLines
        }
      ],
      effects: [{ type: "navigate", page: "diffs" }]
    };
  }

  // 11. STUDIO SITREP / STANDUP / HUDDLE
  if (/(status|sitrep|standup|huddle|overview|report|sync)/i.test(q)) {
    const queued = snap.tasks.filter((t) => t.col === 0).length;
    const inProg = snap.tasks.filter((t) => t.col === 1).length;
    const ready = snap.tasks.filter((t) => t.col === 2).length;
    const pendingGates = snap.gates.filter((g) => g.status === "pending").length;
    const enabledMcps = snap.mcps.filter((m) => m.enabled).length;
    return {
      thinking: "Assembling full studio sitrep across agents, Kanban, gates, quotas, memory, and MCP servers.",
      replyText:
        `Studio Sitrep: ${snap.agents.length} bays online · Kanban: ${queued} Queued / ${inProg} In Worktrees / ${ready} Ready · Approvals: ${pendingGates} pending · Hive Memory: ${snap.facts.length} facts · MCP: ${enabledMcps}/${snap.mcps.length} active.` +
        (queued > 0 ? ` Ready to triage ${queued} queued Kanban task(s) on your word.` : ""),
      tools: [
        {
          kind: "read",
          label: "studio.sitrep",
          summary: `${snap.agents.length} bays · ${snap.tasks.length} tasks`,
          body: `agents: ${snap.agents.length}\nkanban: queued=${queued} active=${inProg} ready=${ready}\npending_gates: ${pendingGates}\nhive_facts: ${snap.facts.length}\nmcp_enabled: ${enabledMcps}/${snap.mcps.length}`
        }
      ],
      effects: [{ type: "floor_action", kind: "huddle", bubble: "studio standup" }]
    };
  }

  // 12. DEFAULT: DECOMPOSE BRIEF -> CREATE KANBAN CARD + ROUTE TO SPECIALIST WORKTREE
  const { agent, tierId } = inferTierAndSpecialist(prompt, snap.agents);
  const route = resolveProviderForTier(tierId, snap.providers, snap.tiers);
  const shortTitle = prompt.length > 68 ? `${prompt.slice(0, 65)}...` : prompt;
  return {
    thinking: `Decomposing operator brief for ${agent.name} (${agent.id}, ${tierId}) using ${route.prov.name} (${route.reason}), tracking it on Tasks Kanban, and dispatching to worktree.`,
    replyText: `Tracked on Tasks Kanban -> In Worktrees and delegated to ${agent.name} (${agent.worktree}) via ${route.prov.name} (${route.reason}).`,
    tools: [
      {
        kind: "edit",
        label: "kanban.createTask + agents.dispatch",
        summary: `${agent.name} · ${route.prov.name}`,
        body: `task: ${shortTitle}\nassigned_to: ${agent.name} (${agent.id})\nworktree: ${agent.worktree}\nprovider: ${route.prov.name} (${route.reason})`
      }
    ],
    effects: [
      { type: "add_task", title: shortTitle, tag: agent.worktree, col: 1, agentId: agent.id },
      { type: "dispatch_agent", agentId: agent.id, prompt },
      { type: "floor_action", kind: "brief", bubble: `routed -> ${agent.name}` }
    ]
  };
}
