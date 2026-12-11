import { buildThreadFamilyTree } from "../engine/family.ts";
import type {
  AutomationItem,
  BlackboardFact,
  Checkpoint,
  CreateThreadInput,
  FloorAgent,
  ApprovalGate,
  InteractionMode,
  KanbanTask,
  LiveSkillEntry,
  McpServerItem,
  ModelOption,
  PendingQuestionRequest,
  PermissionMode,
  PreviewSession,
  PreviewViewportPreset,
  ProjectEntryHit,
  ProviderQuota,
  RoleTier,
  StageTransport,
  ThinkingLevel,
  ThreadFamilyNode,
  ThreadFamilySnapshot,
  ThreadTurn,
  TransportEvent,
  TurnAttachment,
  VcsBranchRef,
  VcsStatusSummary
} from "./types";

export const THINKING_LEVELS: ReadonlyArray<{ value: ThinkingLevel; label: string; hint: string }> = [
  { value: "off", label: "Off", hint: "Direct response · fastest" },
  { value: "low", label: "Low", hint: "Light reasoning · quick edits" },
  { value: "medium", label: "Medium", hint: "Balanced daily engineering" },
  { value: "high", label: "High", hint: "Deep architecture & debugging" },
  { value: "xhigh", label: "Extra High", hint: "Extended multi-step verification" },
  { value: "max", label: "Max", hint: "Maximum reasoning budget" }
];

export const DEFAULT_MODEL_CATALOG: ModelOption[] = [
  { id: "claude-opus-4-6", label: "Opus 4.6", providerId: "claude", instanceId: "claudeAgent", effortKey: "effort", thinkingLevels: ["off", "low", "medium", "high", "xhigh", "max"] },
  { id: "claude-sonnet-4-6", label: "Sonnet 4.6", providerId: "claude", instanceId: "claudeAgent", effortKey: "effort", thinkingLevels: ["off", "low", "medium", "high", "xhigh", "max"] },
  { id: "claude-haiku-4-5", label: "Haiku 4.5", providerId: "claude", instanceId: "claudeAgent", effortKey: "effort", thinkingLevels: ["off", "low", "medium", "high"] },
  { id: "gpt-5.4", label: "GPT-5.4", providerId: "codex", instanceId: "codex", effortKey: "reasoningEffort", thinkingLevels: ["low", "medium", "high", "xhigh"] },
  { id: "gpt-5.4-mini", label: "GPT-5.4 Mini", providerId: "codex", instanceId: "codex", effortKey: "reasoningEffort", thinkingLevels: ["low", "medium", "high"] },
  { id: "o3", label: "o3", providerId: "codex", instanceId: "codex", effortKey: "reasoningEffort", thinkingLevels: ["low", "medium", "high", "xhigh"] },
  { id: "gemini-2.5-pro", label: "Gemini Pro", providerId: "gemini", instanceId: "antigravity", effortKey: "reasoningEffort", thinkingLevels: ["off", "low", "medium", "high"] },
  { id: "gemini-2.5-flash", label: "Gemini Flash", providerId: "gemini", instanceId: "antigravity", effortKey: "reasoningEffort", thinkingLevels: ["off", "low", "medium", "high"] },
  { id: "qwen3-coder:30b", label: "Qwen3 30B", providerId: "ollama", instanceId: "opencode", effortKey: "reasoningEffort", thinkingLevels: ["off", "low", "medium", "high"] },
  { id: "deepseek-r1:32b", label: "DeepSeek-R1 32B", providerId: "ollama", instanceId: "opencode", effortKey: "reasoningEffort", thinkingLevels: ["low", "medium", "high"] }
];

export const INITIAL_AGENTS: FloorAgent[] = [
  {
    id: "ORCH-01",
    num: 1,
    ext: "100",
    name: "Director",
    title: "Floor Director",
    tier: "[orch]",
    repo: "stage-floor",
    providerId: "claude",
    cli: "claude-code",
    model: "Opus 4.6",
    thinkingLevel: "high",
    worktree: "main · read-only",
    permissionMode: "full-access",
    ctxPct: 24,
    uptime: "42m",
    shipped: "4 trees · 0 conf",
    bio: "Orchestrates Kanban backlog, model routing & 429 failover, Hive Memory, Approval triage, PTYs, Diffs, and MCP/Cron across every worktree.",
    perk: "Fuel: Black Drip",
    state: "typing",
    bubble: "routing 4 trees",
    seatType: "behind-desk",
    seatX: 68,
    seatY: 58,
    exitX: 28,
    exitY: 92,
    exitPath: [{ x: 28, y: 58 }, { x: 28, y: 92 }],
    homeFace: "down",
    appearance: {
      hairStyle: "part",
      hair: "#3A241B",
      hairHi: "#664232",
      hairSh: "#241510",
      skin: "#F4C9A4",
      skinHi: "#FFE0C4",
      skinSh: "#D49E74",
      shirt: "#1F547A",
      shirtHi: "#3579A8",
      shirtSh: "#133650",
      accent: "#F06E2B",
      pants: "#1F2430",
      glasses: true,
      headset: false
    },
    ptyLog: [
      "[t3code] subscribed to orchestration.subscribeShell (*)",
      "[orch] decomposed brief into 4 isolated worktrees across 2 projects",
      "[ok] blackboard WAL synced · 0 merge conflicts predicted"
    ]
  },
  {
    id: "CLAUDE-A",
    num: 2,
    ext: "101",
    name: "Architect",
    title: "Auth & Core Lead",
    tier: "[tier-1]",
    repo: "stage-floor",
    providerId: "claude",
    cli: "claude-code",
    model: "Opus 4.6",
    thinkingLevel: "high",
    worktree: "wt/auth-pkce",
    parentThreadId: null,
    rootThreadId: "CLAUDE-A",
    relationshipToParent: null,
    pendingSubagentCount: 2,
    permissionMode: "full-access",
    ctxPct: 36,
    uptime: "30m",
    shipped: "+142 -18 · 2 PR",
    bio: "Specialty: Rust auth, RFC 7636 PKCE bounds, and zero-regression refactors.",
    perk: "Fuel: Double Espresso",
    state: "typing",
    bubble: "editing pkce.rs",
    seatType: "bullpen",
    deskId: "bay-arch",
    seatX: 68,
    seatY: 169,
    exitX: 68,
    exitY: 188,
    homeFace: "up",
    appearance: {
      hairStyle: "bob",
      hair: "#261C2C",
      hairHi: "#4D3B59",
      hairSh: "#15101A",
      skin: "#DCA078",
      skinHi: "#F0BA95",
      skinSh: "#B57952",
      shirt: "#C84D12",
      shirtHi: "#F06E2B",
      shirtSh: "#8E3308",
      accent: "#F2F3F7",
      pants: "#222633",
      glasses: false,
      headset: true
    },
    ptyLog: [
      "$ claude --worktree auth-pkce",
      "> Edit src/auth/pkce.rs: enforce S256 length bounds (43..=128)",
      "> cargo test auth::pkce",
      "test auth::pkce::rejects_short_verifier ... ok",
      "test auth::pkce::verifies_s256_rfc_vector ... ok"
    ]
  },
  {
    id: "CODEX-B",
    num: 3,
    ext: "102",
    name: "Verifier",
    title: "QA & Test Runner",
    tier: "[tier-2]",
    repo: "stage-floor",
    providerId: "codex",
    cli: "codex-cli",
    model: "GPT-5.4",
    thinkingLevel: "medium",
    worktree: "wt/test-suite",
    parentThreadId: "CLAUDE-A",
    rootThreadId: "CLAUDE-A",
    relationshipToParent: "subagent",
    permissionMode: "full-access",
    ctxPct: 26,
    uptime: "27m",
    shipped: "18 tests · 1 gate",
    bio: "Writes replay tests and routes privileged commands to the Approval Inbox.",
    perk: "Fuel: Cold Brew",
    state: "alert",
    bubble: "$ cargo test (!)",
    seatType: "bullpen",
    deskId: "bay-ver",
    seatX: 152,
    seatY: 169,
    exitX: 152,
    exitY: 188,
    homeFace: "up",
    appearance: {
      hairStyle: "curly",
      hair: "#1D1B22",
      hairHi: "#3E3A47",
      hairSh: "#111015",
      skin: "#F6D4B8",
      skinHi: "#FFE7D2",
      skinSh: "#D6A885",
      shirt: "#2C3E52",
      shirtHi: "#486482",
      shirtSh: "#1B2836",
      accent: "#FFC247",
      pants: "#181C24",
      glasses: true,
      headset: false
    },
    ptyLog: [
      "$ codex exec --sandbox workspace-write",
      "> Created tests/pkce_flow_integration.rs",
      "[!] APPROVAL REQUIRED: cargo test --workspace -- --nocapture",
      "Scope: AuthTerminalOperateScope (queued in Approval Inbox)"
    ]
  },
  {
    id: "GEMINI-C",
    num: 4,
    ext: "103",
    name: "Designer",
    title: "Brand & UI Lead",
    tier: "[tier-2]",
    repo: "stage-floor",
    providerId: "gemini",
    cli: "antigravity",
    model: "Gemini Pro",
    thinkingLevel: "medium",
    worktree: "wt/ui-tokens",
    parentThreadId: "CLAUDE-A",
    rootThreadId: "CLAUDE-A",
    relationshipToParent: "fork",
    permissionMode: "full-access",
    ctxPct: 14,
    uptime: "26m",
    shipped: "0 oklch · 9.8:1",
    bio: "Audits Cyclorama Dawn contrast across LX 263 Dark, LX 512 Light, and 390px Mobile.",
    perk: "Fuel: Matcha Latte",
    state: "typing",
    bubble: "auditing LX 512",
    seatType: "bullpen",
    deskId: "bay-des",
    seatX: 236,
    seatY: 169,
    exitX: 236,
    exitY: 188,
    homeFace: "up",
    appearance: {
      hairStyle: "pony",
      hair: "#823D22",
      hairHi: "#B55D3A",
      hairSh: "#522412",
      skin: "#EEC2A0",
      skinHi: "#FFD9BC",
      skinSh: "#C9936D",
      shirt: "#1B6B4F",
      shirtHi: "#2F9672",
      shirtSh: "#114634",
      accent: "#74B8E8",
      pants: "#1E252B",
      glasses: false,
      headset: false
    },
    ptyLog: [
      "$ python verify-brand.py --repo .",
      "[ok] 0 polar oklch gradients · 0 native popups",
      "[ok] LX 512 --rfs-steel-ink contrast = 9.8:1"
    ]
  },
  {
    id: "WRITER-E",
    num: 5,
    ext: "104",
    name: "Scribe",
    title: "Docs & Release",
    tier: "[tier-2]",
    repo: "t3-mcp-hive",
    providerId: "claude",
    cli: "claude-code",
    model: "Sonnet 4.6",
    thinkingLevel: "low",
    worktree: "wt/docs-sync",
    permissionMode: "full-access",
    ctxPct: 19,
    uptime: "18m",
    shipped: "48L README",
    bio: "Keeps documentation concise inside the 40-60 line RFS budget with zero hype.",
    perk: "Fuel: Earl Grey",
    state: "sleeping",
    bubble: "zZ · idle",
    seatType: "bullpen",
    deskId: "bay-scr",
    seatX: 152,
    seatY: 233,
    exitX: 152,
    exitY: 252,
    homeFace: "up",
    appearance: {
      hairStyle: "messy",
      hair: "#584A3D",
      hairHi: "#84715E",
      hairSh: "#382E25",
      skin: "#F1CAA9",
      skinHi: "#FFE0C6",
      skinSh: "#CE9D78",
      shirt: "#5E2D3D",
      shirtHi: "#8A445B",
      shirtSh: "#3D1B26",
      accent: "#FF9254",
      pants: "#1E202B",
      glasses: true,
      headset: false
    },
    ptyLog: [
      "$ claude --worktree docs-sync",
      "[ok] README.md verified at 48 lines (0 banned hype words)",
      "[idle] awaiting next release note diff"
    ]
  },
  {
    id: "LOCAL-D",
    num: 6,
    ext: "105",
    name: "Archivist",
    title: "Local Memory Ops",
    tier: "[tier-3]",
    repo: "t3-mcp-hive",
    providerId: "ollama",
    cli: "opencode",
    model: "Qwen3 30B",
    thinkingLevel: "low",
    worktree: "wt/memory-db",
    permissionMode: "full-access",
    ctxPct: 8,
    uptime: "1h 12m",
    shipped: "42 facts · $0",
    bio: "Runs on local GPU to compact hive memory, run nightly audits, and save cloud quota.",
    perk: "Fuel: 45W GPU",
    state: "idle",
    bubble: "checking racks",
    seatType: "standing",
    seatX: 380,
    seatY: 84,
    exitX: 380,
    exitY: 84,
    homeFace: "up",
    appearance: {
      hairStyle: "cap",
      hair: "#1F547A",
      hairHi: "#74B8E8",
      hairSh: "#12344D",
      skin: "#A8704E",
      skinHi: "#C78B67",
      skinSh: "#7F5135",
      shirt: "#3A3F50",
      shirtHi: "#575F78",
      shirtSh: "#242834",
      accent: "#3DDC97",
      pants: "#1A1D25",
      glasses: false,
      headset: true
    },
    ptyLog: [
      "$ opencode --provider ollama://127.0.0.1:11434",
      "[ok] compacted 42 hive events into blackboard.db",
      "[ok] 0 cloud tokens spent"
    ]
  },
  {
    id: "FRONT-01",
    num: 7,
    ext: "000",
    name: "Reception",
    title: "Front Desk & Intake",
    tier: "[intake]",
    repo: "stage-floor",
    providerId: "claude",
    cli: "claude-code",
    model: "Haiku 4.5",
    thinkingLevel: "off",
    worktree: "intake · read-only",
    permissionMode: "full-access",
    ctxPct: 11,
    uptime: "2h 04m",
    shipped: "18 calls · 9 PRs",
    bio: "Answers the lobby switchboard, triages incoming webhooks/emails, and greets visitors.",
    perk: "Fuel: Jasmine Tea",
    state: "typing",
    bubble: "triaging inbox",
    seatType: "behind-desk",
    seatX: 391,
    seatY: 200,
    exitX: 348,
    exitY: 212,
    exitPath: [{ x: 348, y: 200 }, { x: 348, y: 212 }],
    homeFace: "down",
    appearance: {
      hairStyle: "bob",
      hair: "#2E1C18",
      hairHi: "#5A3930",
      hairSh: "#190E0C",
      skin: "#ECC09E",
      skinHi: "#FFD8BC",
      skinSh: "#C6906B",
      shirt: "#2B5B7E",
      shirtHi: "#4886B4",
      shirtSh: "#1B3B54",
      accent: "#F06E2B",
      pants: "#1F232E",
      glasses: false,
      headset: true
    },
    ptyLog: [
      "[intake] lobby switchboard Ext 000 online",
      "[mail] triaged GitHub PR #42 -> routed to Director (ORCH-01)",
      "[ok] visitor log synced · 0 missed calls"
    ]
  }
];

export const INITIAL_GATES: ApprovalGate[] = [
  {
    id: "gate-1",
    agentId: "CODEX-B",
    agentName: "Verifier · CODEX-B",
    worktree: "wt/test-suite",
    scope: "AuthTerminalOperateScope",
    title: "Run integration test suite against local Postgres container?",
    command: "cargo test --workspace -- --nocapture",
    age: "18s ago",
    status: "pending"
  },
  {
    id: "gate-2",
    agentId: "CLAUDE-A",
    agentName: "Architect · CLAUDE-A",
    worktree: "wt/auth-pkce",
    scope: "AuthSourceControlWriteScope",
    title: "Stage 4 modified auth files and run local SQLite migration?",
    command: "git add src/auth/* && sqlx migrate run",
    age: "44s ago",
    status: "pending"
  }
];

export const SANDBOX_SKILLS: LiveSkillEntry[] = [
  { name: "security-audit", description: "Audit auth flows, CSP, CORS, and worktree boundaries before merge", providers: ["claude", "codex", "gemini"], enabled: true },
  { name: "rfs-brand", description: "Apply and audit Real-Fruit-Snacks Cyclorama Dawn tokens & WCAG AA contrast", providers: ["claude", "gemini"], enabled: true },
  { name: "rfs-pages-qa", description: "Desktop 1440px, Tablet 768px & Mobile 390px visual QA in Dark & Light modes", providers: ["claude", "gemini"], enabled: true },
  { name: "modern-web-guidance", description: "Check modern HTML/CSS/DOM APIs, dialogs, accessibility & Core Web Vitals", providers: ["claude", "codex", "gemini"], enabled: true },
  { name: "rfs-release", description: "Tag, verify SHA256SUMS, and publish a signed GitHub release", providers: ["claude", "codex"], enabled: true }
];

export const SANDBOX_PROJECT_FILES: Record<string, ProjectEntryHit[]> = {
  "stage-floor": [
    { path: "src/App.tsx", kind: "file" },
    { path: "src/transport/t3code-adapter.ts", kind: "file" },
    { path: "src/transport/types.ts", kind: "file" },
    { path: "src/components/ThreadAndDiffViews.tsx", kind: "file" },
    { path: "src/components/StudioFloorCanvas.tsx", kind: "file" },
    { path: "src/components/Modals.tsx", kind: "file" },
    { path: "src/engine/worlds.ts", kind: "file" },
    { path: "src/engine/sprites-tall.ts", kind: "file" },
    { path: "src/styles/rfs.css", kind: "file" },
    { path: "src/styles/app.css", kind: "file" },
    { path: "server/hive-mcp/http-api.mjs", kind: "file" },
    { path: "server/hive-mcp/db.mjs", kind: "file" },
    { path: "src-tauri/src/lib.rs", kind: "file" },
    { path: "tests/stage-floor.test.ts", kind: "file" }
  ],
  "t3-mcp-hive": [
    { path: "server/hive-mcp/index.mjs", kind: "file" },
    { path: "server/hive-mcp/db.mjs", kind: "file" },
    { path: "server/hive-mcp/http-api.mjs", kind: "file" },
    { path: "server/hive-mcp/mcp-protocol.mjs", kind: "file" }
  ]
};

export const INITIAL_QUESTIONS: PendingQuestionRequest[] = [
  {
    id: "q-pkce-1",
    agentId: "CLAUDE-A",
    agentName: "Architect",
    worktree: "wt/auth-pkce",
    status: "pending",
    age: "1m ago",
    questions: [
      {
        id: "replay_policy",
        header: "Refresh Token Replay Policy",
        question: "When a revoked refresh token is replayed after rotation, how should wt/auth-pkce respond?",
        multiSelect: false,
        allowCustomAnswer: true,
        required: true,
        options: [
          {
            label: "Revoke entire token family (Recommended)",
            description: "Invalidate the whole session chain immediately per OAuth 2.1 BCP and log a security audit event."
          },
          {
            label: "Reject single token only",
            description: "Return 401 invalid_grant for the replayed token while keeping newer rotated siblings alive."
          },
          {
            label: "Grace window (5s) + alert",
            description: "Allow a 5-second concurrent tab retry grace window before revoking the family."
          }
        ]
      }
    ]
  }
];

export const INITIAL_TURNS: ThreadTurn[] = [
  {
    id: "turn-orch-1",
    agentId: "ORCH-01",
    role: "operator",
    timestamp: "10:15:04",
    text: "Triage the active sprint across Kanban, worktrees, and Hive Memory."
  },
  {
    id: "turn-orch-2",
    agentId: "ORCH-01",
    role: "agent",
    timestamp: "10:15:08",
    text: "Triaged active sprint tasks onto Tasks Kanban (tsk-3 -> Architect wt/auth-pkce, tsk-4 -> Verifier wt/test-suite, tsk-5 -> Archivist wt/memory-db), balanced Role Tier quotas, and pinned the stage-floor thin-client architecture invariant to Hive Memory. 2 backlog cards remain in Queued ready for auto-assignment.",
    thinking: "Checked Tasks Kanban (5 cards), Role Tiers (t1/t2/t3), Provider 5h quotas (all under soft caps), Approval Inbox (2 pending gates requiring operator sign-off), and stagefloor-hive MCP.",
    tools: [
      {
        kind: "edit",
        label: "kanban.autoAssign",
        summary: "3 active · 2 queued",
        body: "tsk-3 -> CLAUDE-A (wt/auth-pkce) via Claude Code [tier-1]\ntsk-4 -> CODEX-B (wt/test-suite) via Codex CLI [tier-2]\ntsk-5 -> LOCAL-D (wt/memory-db) via Ollama Local [tier-3 $0]"
      },
      {
        kind: "edit",
        label: "memory.pin",
        summary: "ORCH-01 -> blackboard",
        body: "[ORCH-01] t3code server owns all PTYs, worktrees, and credentials; stage-floor remains a thin /ws client."
      }
    ]
  },
  {
    id: "turn-1",
    agentId: "CLAUDE-A",
    role: "operator",
    timestamp: "10:18:02",
    text: "Enforce RFC 7636 PKCE S256 verifier length bounds (43-128 chars) and add replay protection tests for refresh token rotation."
  },
  {
    id: "turn-2",
    agentId: "CLAUDE-A",
    role: "agent",
    timestamp: "10:18:09",
    text: "Updated `validate_verifier` in `src/auth/pkce.rs` to enforce RFC 7636 length and unreserved charset rules, and added unit coverage.",
    thinking: "Checked src/auth/pkce.rs line 41: current validator only checks is_empty(). Need (43..=128) byte bounds plus unreserved charset validation.",
    tools: [
      {
        kind: "edit",
        label: "src/auth/pkce.rs",
        summary: "+9 -2",
        body: "- if v.is_empty() { return Err(AuthError::InvalidVerifier); }\n+ if !(43..=128).contains(&v.len()) {\n+     return Err(AuthError::VerifierLengthOutOfBounds);\n+ }\n+ ensure_rfc7636_unreserved(v)?;"
      },
      {
        kind: "bash",
        label: "cargo test auth::pkce",
        summary: "[0] 2 passed",
        body: "running 2 tests\ntest auth::pkce::rejects_short_verifier ... ok\ntest auth::pkce::verifies_s256_rfc_vector ... ok\ntest result: ok. 2 passed; 0 failed in 0.14s",
        runnable: "cargo test auth::pkce"
      }
    ],
    todoList: {
      planId: "plan-pkce-1",
      explanation: "PKCE & Refresh Replay Hardening Checklist",
      steps: [
        { id: "st-1", text: "Enforce 43..=128 byte RFC 7636 verifier length & unreserved charset", status: "completed" },
        { id: "st-2", text: "Add S256 RFC test vectors in src/auth/pkce.rs", status: "completed" },
        { id: "st-3", text: "Implement refresh-token family replay revocation", status: "running" },
        { id: "st-4", text: "Run full integration replay suite", status: "pending" }
      ]
    },
    proposedPlan: {
      planId: "plan-pkce-1",
      status: "draft",
      markdown:
        "### Refresh Token Replay Hardening Plan\n1. Track `family_id` and `parent_jti` on every issued refresh token in SQLite WAL.\n2. On rotation, mark the consumed token `used_at` and emit a new sibling under the same `family_id`.\n3. If any already-consumed token is presented again, revoke the entire `family_id` atomically and emit a `token_replay_detected` audit row.\n4. Add concurrent-retry and post-revocation replay integration tests."
    },
    userInputRequest: INITIAL_QUESTIONS[0]
  }
];

export const INITIAL_CHECKPOINTS: Checkpoint[] = [
  { id: "ckpt-3", num: 3, agentId: "CLAUDE-A", time: "10:19", summary: "Added RFC 7636 verifier bounds + 2 unit tests", stats: "+142 -18 · 3 files", isHead: true },
  { id: "ckpt-2", num: 2, agentId: "CLAUDE-A", time: "10:11", summary: "Scaffolded refresh token replay table", stats: "+64 -5 · 2 files", isHead: false },
  { id: "ckpt-1", num: 1, agentId: "CLAUDE-A", time: "09:58", summary: "Created wt/auth-pkce from main@a88cac3", stats: "base", isHead: false }
];

export const INITIAL_PROVIDERS: ProviderQuota[] = [
  { id: "claude", name: "Claude Code", models: "Opus 4.6 / Sonnet 4.6", usedPct: 62, softCap: 80, rateLimited: false, local: false },
  { id: "codex", name: "Codex CLI", models: "GPT-5.4 / Mini", usedPct: 34, softCap: 85, rateLimited: false, local: false },
  { id: "gemini", name: "Antigravity", models: "Gemini Pro / Flash", usedPct: 18, softCap: 85, rateLimited: false, local: false },
  { id: "ollama", name: "Ollama Local", models: "qwen3-coder:30b (GPU)", usedPct: 12, softCap: 100, rateLimited: false, local: true }
];

export const INITIAL_TIERS: RoleTier[] = [
  { id: "t1", tag: "[tier-1]", name: "Architect / Heavy", desc: "Auth, security, complex refactors, planning", primary: "claude", primaryModel: "claude-opus-4-6", thinkingLevel: "high", fallback1: "codex", fallback2: "gemini" },
  { id: "t2", tag: "[tier-2]", name: "Builder / Daily", desc: "Features, UI audits, integration tests", primary: "codex", primaryModel: "gpt-5.4", thinkingLevel: "medium", fallback1: "gemini", fallback2: "claude" },
  { id: "t3", tag: "[tier-3]", name: "Local / Zero-Cost", desc: "Memory compaction, changelogs, nightly audits", primary: "ollama", primaryModel: "qwen3-coder:30b", thinkingLevel: "low", fallback1: "gemini", fallback2: "codex" }
];

export const INITIAL_TASKS: KanbanTask[] = [
  { id: "tsk-1", col: 0, title: "Wire Tauri v2 global hotkey Ctrl+Shift+Space", tag: "capture", repo: "stage-floor", priority: "p1" },
  { id: "tsk-2", col: 0, title: "Add NetBird token header helper in Connect screen", tag: "net", repo: "stage-floor", priority: "p1" },
  { id: "tsk-3", col: 1, title: "Harden RFC 7636 PKCE verifier bounds", tag: "wt/auth-pkce", agentId: "CLAUDE-A", repo: "stage-floor", priority: "p0" },
  { id: "tsk-4", col: 1, title: "Integration suite for refresh replay", tag: "wt/test-suite", agentId: "CODEX-B", repo: "stage-floor", priority: "p1" },
  { id: "tsk-5", col: 2, title: "Compact 42 hive events into SQLite WAL", tag: "ready", agentId: "LOCAL-D", repo: "t3-mcp-hive", priority: "p2" }
];

export const INITIAL_FACTS: BlackboardFact[] = [
  { id: "f-14", author: "ORCH-01", repo: "stage-floor", text: "t3code server owns all PTYs, worktrees, and credentials; stage-floor remains a thin /ws client.", timestamp: "10:14" },
  { id: "f-13", author: "CLAUDE-A", repo: "stage-floor", text: "RFC 7636 PKCE verifier length must enforce 43..=128 unreserved characters.", timestamp: "10:18" },
  { id: "f-12", author: "GEMINI-C", repo: "stage-floor", text: "All Cyclorama Dawn gradients strictly use Cartesian `in oklab` with zero blue-slate tint.", timestamp: "10:21" }
];

export const INITIAL_MCPS: McpServerItem[] = [
  { id: "m-1", name: "stagefloor-hive", transport: "stdio · 15 tools", desc: "Floor status, shared blackboard memory, cross-thread dispatch", enabled: true },
  { id: "m-2", name: "git-worktree", transport: "stdio · 8 tools", desc: "Isolated worktree lifecycle, dry-run merges, diff streaming", enabled: true },
  { id: "m-3", name: "sqlite-blackboard", transport: "FTS5 + WAL", desc: "Persistent local memory searchable by every t3code agent", enabled: true },
  { id: "m-4", name: "chrome-devtools", transport: "standby", desc: "Automated Desktop 1440px & Mobile 390px visual QA", enabled: false }
];

export const INITIAL_AUTOMATIONS: AutomationItem[] = [
  { id: "au-1", name: "nightly-brand-audit", trigger: "0 3 * * *", route: "LOCAL-D (ollama · $0)", enabled: true },
  { id: "au-2", name: "pr-webhook-triage", trigger: "webhook:/hooks/github", route: "ORCH-01 -> CODEX-B", enabled: true },
  { id: "au-3", name: "memory-compactor", trigger: "*/30 * * * *", route: "LOCAL-D (sqlite WAL)", enabled: true }
];

/**
 * Local Demo Transport — lets stage-floor run fully interactively before or without
 * a live t3code server, while keeping the exact same interface as T3CodeTransport.
 */
export class MockTransport implements StageTransport {
  readonly mode = "demo" as const;
  private listeners = new Set<(ev: TransportEvent) => void>();

  onEvent(listener: (ev: TransportEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(ev: TransportEvent) {
    this.listeners.forEach((fn) => fn(ev));
  }

  async connect(_url?: string, _token?: string): Promise<void> {
    this.emit({ type: "status", status: "demo", detail: "Local Demo Mode" });
  }

  disconnect(): void {
    this.emit({ type: "status", status: "disconnected" });
  }

  async sendTurn(
    agentId: string,
    text: string,
    opts?: { permissionMode?: PermissionMode; worktree?: boolean; attachments?: TurnAttachment[] }
  ): Promise<boolean> {
    const now = new Date().toTimeString().slice(0, 8);
    const attachments = opts?.attachments && opts.attachments.length > 0 ? opts.attachments : undefined;
    this.emit({
      type: "turn_added",
      turn: { id: `turn-${Date.now()}`, agentId, role: "operator", timestamp: now, text, attachments }
    });
    this.emit({ type: "agent_bubble", agentId, bubble: text.slice(0, 22), state: "typing" });
    const attNote = attachments ? ` [+${attachments.length} file${attachments.length > 1 ? "s" : ""}]` : "";
    this.emit({ type: "pty_chunk", agentId, chunk: `\r\n$ ${text}${attNote}\r\n[ok] queued in ${agentId}\r\n` });
    return true;
  }

  async resolveGate(gateId: string, decision: "approved" | "denied"): Promise<boolean> {
    this.emit({ type: "gate_resolved", gateId, status: decision });
    return true;
  }

  async interruptTurn(agentId: string): Promise<boolean> {
    this.emit({ type: "agent_bubble", agentId, bubble: "interrupted", state: "idle" });
    this.emit({ type: "toast", message: `[ok] interrupted active turn on ${agentId}` });
    return true;
  }

  async rollbackCheckpoint(agentId: string, checkpointId: string): Promise<boolean> {
    this.emit({ type: "toast", message: `[ok] rolled back ${agentId} to ${checkpointId}` });
    return true;
  }

  async sendTerminalInput(agentId: string, data: string): Promise<boolean> {
    this.emit({ type: "pty_chunk", agentId, chunk: `$ ${data}\r\n[ok] exit 0\r\n` });
    return true;
  }

  async updateThreadModel(agentId: string, model: string, thinkingLevel: ThinkingLevel): Promise<boolean> {
    this.emit({ type: "toast", message: `[ok] ${agentId} -> ${model} [think: ${thinkingLevel}]` });
    return true;
  }

  async setInteractionMode(agentId: string, mode: InteractionMode): Promise<boolean> {
    this.emit({
      type: "agent_bubble",
      agentId,
      bubble: mode === "plan" ? "[plan] planning mode" : "ready to build"
    });
    this.emit({
      type: "toast",
      message: `[ok] ${agentId} switched to ${mode === "plan" ? "Plan Mode" : "Build Mode"}`
    });
    return true;
  }

  async setRuntimeMode(agentId: string, mode: PermissionMode): Promise<boolean> {
    this.emit({ type: "toast", message: `[ok] ${agentId} supervision -> ${mode}` });
    return true;
  }

  async respondUserInput(
    agentId: string,
    requestId: string,
    answers: Record<string, string | string[]>
  ): Promise<boolean> {
    const now = new Date().toTimeString().slice(0, 8);
    const summary = Object.entries(answers)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
      .join(" · ");
    this.emit({ type: "question_resolved", requestId, status: "answered", answers });
    this.emit({
      type: "turn_added",
      turn: {
        id: `turn-ans-${Date.now()}`,
        agentId,
        role: "agent",
        timestamp: now,
        text: `Received your decision (${summary}). Continuing implementation in isolated worktree.`
      }
    });
    this.emit({ type: "agent_bubble", agentId, bubble: "applying choice...", state: "typing" });
    this.emit({ type: "toast", message: "[ok] submitted answers to agent" });
    return true;
  }

  async dismissUserInput(_agentId: string, requestId: string): Promise<boolean> {
    this.emit({ type: "question_resolved", requestId, status: "dismissed" });
    this.emit({ type: "toast", message: "[ok] dismissed question" });
    return true;
  }

  async implementPlan(agentId: string, planId: string, prompt?: string): Promise<boolean> {
    const now = new Date().toTimeString().slice(0, 8);
    const text = prompt?.trim() || "Approved. Please implement this plan step by step.";
    this.emit({
      type: "turn_added",
      turn: { id: `turn-plan-op-${Date.now()}`, agentId, role: "operator", timestamp: now, text }
    });
    this.emit({
      type: "turn_added",
      turn: {
        id: `turn-plan-ag-${Date.now() + 1}`,
        agentId,
        role: "agent",
        timestamp: now,
        text: `Plan \`${planId}\` approved — switched to Build Mode and executing steps in worktree.`
      }
    });
    this.emit({ type: "agent_bubble", agentId, bubble: "implementing plan...", state: "typing" });
    this.emit({ type: "toast", message: "[ok] plan approved — implementing in Build Mode" });
    return true;
  }

  async searchProjectEntries(agentIdOrRepo: string, query: string, limit = 24): Promise<ProjectEntryHit[]> {
    const q = query.trim().toLowerCase();
    const byAgent = INITIAL_AGENTS.find((a) => a.id === agentIdOrRepo)?.repo;
    const repoKey = byAgent ?? agentIdOrRepo;
    const pool = SANDBOX_PROJECT_FILES[repoKey] ?? [
      ...SANDBOX_PROJECT_FILES["stage-floor"],
      ...SANDBOX_PROJECT_FILES["t3-mcp-hive"]
    ];
    return pool.filter((e) => !q || e.path.toLowerCase().includes(q)).slice(0, limit);
  }

  async getThreadFamily(threadId: string): Promise<ThreadFamilySnapshot | null> {
    const target = INITIAL_AGENTS.find((a) => a.id === threadId);
    if (!target || target.id === "ORCH-01" || target.id === "FRONT-01") return null;
    const rootId = target.rootThreadId ?? target.id;
    const familyAgents = INITIAL_AGENTS.filter(
      (a) => a.id !== "ORCH-01" && a.id !== "FRONT-01" && (a.rootThreadId === rootId || a.id === rootId)
    );
    const nodes: ThreadFamilyNode[] = familyAgents.map((a) => ({
      id: a.id,
      projectId: a.projectId ?? a.repo,
      repo: a.repo,
      title: a.name,
      state: a.state,
      cli: a.cli,
      model: a.model,
      worktree: a.worktree,
      parentThreadId: a.parentThreadId ?? null,
      rootThreadId: a.rootThreadId ?? a.id,
      relationshipToParent: a.relationshipToParent ?? null,
      sideChat: a.sideChat,
      archivedAt: a.archivedAt ?? null,
      pinnedAt: a.pinnedAt ?? null,
      activeRunId: a.activeRunId ?? null,
      pendingSubagentCount: a.pendingSubagentCount ?? 0,
      latestPreview: a.bubble,
      inLiveShell: true
    }));
    return buildThreadFamilyTree(threadId, nodes);
  }

  openFamilyThread(threadId: string): boolean {
    return INITIAL_AGENTS.some((a) => a.id === threadId);
  }

  async getVcsStatus(agentId: string): Promise<VcsStatusSummary | null> {
    const a = INITIAL_AGENTS.find((x) => x.id === agentId);
    return {
      branch: a?.worktree || "main",
      ahead: 2,
      behind: 0,
      hasWorkingTreeChanges: agentId === "CLAUDE-A" || agentId === "CODEX-B",
      pr:
        agentId === "CLAUDE-A"
          ? { number: 42, title: "Enforce RFC 7636 PKCE verifier bounds", state: "open", url: "https://github.com/Real-Fruit-Snacks/stage-floor/pull/42" }
          : null
    };
  }

  async listVcsBranches(agentId: string): Promise<VcsBranchRef[]> {
    const cur = INITIAL_AGENTS.find((x) => x.id === agentId)?.worktree || "main";
    const base: VcsBranchRef[] = [
      { name: "main", current: cur === "main", isDefault: true },
      { name: "wt/auth-pkce", current: cur === "wt/auth-pkce" },
      { name: "wt/test-suite", current: cur === "wt/test-suite" },
      { name: "wt/ui-tokens", current: cur === "wt/ui-tokens" }
    ];
    if (!base.some((b) => b.name === cur)) {
      base.unshift({ name: cur, current: true });
    }
    return base;
  }

  async switchVcsBranch(_agentId: string, refName: string): Promise<boolean> {
    this.emit({ type: "toast", message: `[ok] switched branch -> ${refName} (sandbox)` });
    return true;
  }

  async createVcsBranch(_agentId: string, refName: string): Promise<boolean> {
    this.emit({ type: "toast", message: `[ok] created & switched to ${refName} (sandbox)` });
    return true;
  }

  async pullVcsBranch(_agentId: string): Promise<boolean> {
    this.emit({ type: "toast", message: "[ok] branch already up to date (sandbox)" });
    return true;
  }

  private mockPreviews = new Map<string, PreviewSession[]>();

  setWatchedThreads(_threadIds: string[]): void {
    // Sandbox turns are already hydrated locally; no additional sockets needed.
  }

  async listPreviews(threadId: string): Promise<PreviewSession[]> {
    const existing = this.mockPreviews.get(threadId);
    if (existing) return existing;
    const seed: PreviewSession = {
      threadId,
      tabId: "tab-sandbox-1",
      url: "http://127.0.0.1:4173",
      title: "Stage-Floor Local Preview (Sandbox)",
      status: "ready",
      viewport: "desktop",
      width: 1440,
      height: 900,
      colorScheme: "dark",
      updatedAt: new Date().toISOString()
    };
    this.mockPreviews.set(threadId, [seed]);
    return [seed];
  }

  async openPreview(threadId: string, url: string, viewport: PreviewViewportPreset = "desktop"): Promise<PreviewSession | null> {
    const dims =
      viewport === "mobile"
        ? { width: 390, height: 844 }
        : viewport === "tablet"
          ? { width: 768, height: 1024 }
          : { width: 1440, height: 900 };
    const sess: PreviewSession = {
      threadId,
      tabId: `tab-${Date.now().toString(36)}`,
      url: url.trim(),
      title: `Preview · ${url.trim()}`,
      status: "ready",
      viewport,
      width: dims.width,
      height: dims.height,
      colorScheme: "dark",
      updatedAt: new Date().toISOString()
    };
    const prev = this.mockPreviews.get(threadId) ?? [];
    this.mockPreviews.set(threadId, [sess, ...prev.slice(0, 3)]);
    return sess;
  }

  async resizePreview(threadId: string, tabId: string, viewport: PreviewViewportPreset): Promise<PreviewSession | null> {
    const dims =
      viewport === "mobile"
        ? { width: 390, height: 844 }
        : viewport === "tablet"
          ? { width: 768, height: 1024 }
          : { width: 1440, height: 900 };
    const list = this.mockPreviews.get(threadId) ?? [];
    let updated: PreviewSession | null = null;
    const next = list.map((s) => {
      if (s.tabId !== tabId) return s;
      updated = { ...s, viewport, width: dims.width, height: dims.height, updatedAt: new Date().toISOString() };
      return updated;
    });
    this.mockPreviews.set(threadId, next);
    return updated;
  }

  async closePreview(threadId: string, tabId?: string): Promise<boolean> {
    if (!tabId) {
      this.mockPreviews.delete(threadId);
      return true;
    }
    const list = this.mockPreviews.get(threadId) ?? [];
    this.mockPreviews.set(threadId, list.filter((s) => s.tabId !== tabId));
    return true;
  }

  async createThread(input: CreateThreadInput): Promise<boolean> {
    const tid = input.threadId?.trim() || `SWARM-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    const branch = input.branch?.trim() || `wt/${input.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 18) || "task"}`;
    const slot = Math.floor(Math.random() * 4);
    const agent: FloorAgent = {
      id: tid,
      num: 10 + slot,
      ext: String(110 + slot),
      name: input.title.trim().slice(0, 18) || "Worker",
      fullTitle: input.title.trim() || "Swarm Worker",
      title: `${input.providerId} · ${input.repo}`,
      tier: input.providerId.includes("claude") ? "[tier-1]" : input.providerId.includes("ollama") ? "[tier-3]" : "[tier-2]",
      repo: input.repo || "stage-floor",
      providerId: input.providerId,
      cli: input.providerId,
      model: input.model,
      thinkingLevel: input.thinkingLevel,
      worktree: branch,
      hasIsolatedWorktree: Boolean(input.useWorktree),
      permissionMode: input.permissionMode,
      interactionMode: input.interactionMode ?? "default",
      ctxPct: 12,
      uptime: "1m",
      shipped: branch,
      bio: `Autonomous worktree worker (${branch}) spawned by Director Swarm.`,
      perk: `Provider: ${input.providerId}`,
      state: "typing",
      bubble: "starting worktree...",
      seatType: "bullpen",
      seatX: 68 + slot * 84,
      seatY: 169,
      exitX: 68 + slot * 84,
      exitY: 188,
      homeFace: "up",
      appearance: INITIAL_AGENTS[1 + (slot % 4)].appearance,
      ptyLog: [`$ git worktree add ${branch}`, `[swarm] launched "${input.title}" (${input.model})`]
    };
    this.emit({ type: "agent_upserted", agent });
    this.emit({ type: "toast", message: `[ok] spawned "${agent.name}" (${branch}) in sandbox` });
    if (input.initialMessage?.trim()) {
      void this.sendTurn(tid, input.initialMessage.trim());
    }
    return true;
  }
}
