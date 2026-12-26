export type ConnectionStatus = "demo" | "connecting" | "connected" | "disconnected";
export type PermissionMode = "supervised" | "approval-required" | "full-access";
export type InteractionMode = "default" | "plan";
export type ThinkingLevel = "off" | "low" | "medium" | "high" | "xhigh" | "max";
export type AgentState = "typing" | "walking" | "idle" | "alert" | "sleeping";
export type FacingDir = "down" | "up" | "left" | "right";
export type HairStyle = "part" | "bob" | "curly" | "pony" | "cap" | "messy";
export type WorldId = "studio" | "bridge" | "bunker" | "loft";
export type SkyMode = "auto" | WorldId;
export type ThreadRelationship = "subagent" | "fork" | null;
export type PreviewViewportPreset = "desktop" | "tablet" | "mobile" | "fill";

export interface PreviewSession {
  threadId: string;
  tabId: string;
  url: string;
  title?: string;
  status: "idle" | "loading" | "ready" | "failed";
  error?: string;
  viewport: PreviewViewportPreset;
  width?: number;
  height?: number;
  colorScheme?: "system" | "light" | "dark";
  updatedAt?: string;
}

export type DvrEventKind =
  | "agent_state"
  | "turn"
  | "tool"
  | "gate"
  | "question"
  | "checkpoint"
  | "diff"
  | "handoff"
  | "swarm";

export interface DvrEvent {
  id: string;
  sessionId: string;
  ts: number;
  kind: DvrEventKind;
  agentId: string;
  agentName: string;
  repo: string;
  state?: AgentState;
  bubble?: string;
  summary: string;
  detail?: string;
  tone?: "neutral" | "ok" | "warn" | "bad" | "beacon";
}

export interface DvrSessionSummary {
  id: string;
  title: string;
  repo: string;
  startedAt: number;
  endedAt?: number | null;
  eventCount: number;
}

export interface FloorLayoutOverride {
  deskPositions?: Record<string, { x: number; y: number }>;
  propPositions?: Record<string, { x: number; y: number }>;
}

export interface HostConnectionInfo {
  id: string;
  label: string;
  url: string;
  status: ConnectionStatus;
  detail?: string;
  latencyMs?: number;
  serverLabel?: string;
  agentCount: number;
  projectCount: number;
  primary?: boolean;
}

export interface ServerProfile {
  id: string;
  label: string;
  url: string;
  token?: string;
}

export interface AgentAppearance {
  hairStyle: HairStyle;
  hair: string;
  hairHi: string;
  hairSh: string;
  skin: string;
  skinHi: string;
  skinSh: string;
  shirt: string;
  shirtHi: string;
  shirtSh: string;
  accent: string;
  pants: string;
  glasses: boolean;
  headset: boolean;
}

export interface FloorAgent {
  id: string;
  num: number;
  ext: string;
  name: string;
  title: string;
  tier: "[orch]" | "[tier-1]" | "[tier-2]" | "[tier-3]" | "[intake]";
  repo: string;
  projectId?: string;
  hostId?: string;
  hostLabel?: string;
  fullTitle?: string;
  archivedAt?: string | null;
  providerId: string;
  providerInstanceId?: string;
  cli: string;
  model: string;
  thinkingLevel?: ThinkingLevel;
  worktree: string;
  cwd?: string;
  hasIsolatedWorktree?: boolean;
  pinnedAt?: string | null;
  activeRunId?: string | null;
  parentThreadId?: string | null;
  rootThreadId?: string | null;
  relationshipToParent?: ThreadRelationship;
  sideChat?: boolean;
  pendingSubagentCount?: number;
  permissionMode: PermissionMode;
  interactionMode?: InteractionMode;
  hasActionableProposedPlan?: boolean;
  ctxPct: number;
  uptime: string;
  shipped: string;
  bio: string;
  perk: string;
  state: AgentState;
  bubble: string;
  seatType: "behind-desk" | "bullpen" | "war-room" | "standing";
  deskId?: string;
  seatX: number;
  seatY: number;
  exitX: number;
  exitY: number;
  exitPath?: Array<{ x: number; y: number }>;
  homeFace: FacingDir;
  appearance: AgentAppearance;
  ptyLog: string[];
  ptyTotal?: number;
}

export interface ApprovalGate {
  id: string;
  agentId: string;
  agentName: string;
  worktree: string;
  scope: string;
  title: string;
  command: string;
  age: string;
  status: "pending" | "approved" | "denied";
  hostId?: string;
  hostLabel?: string;
}

export interface TurnAttachment {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  dataUrl?: string;
}

export interface UserInputOption {
  label: string;
  description?: string;
  value?: string;
  preview?: string;
}

export interface UserInputQuestion {
  id: string;
  header: string;
  question: string;
  options: UserInputOption[];
  multiSelect?: boolean;
  minSelections?: number;
  allowCustomAnswer?: boolean;
  initialAnswer?: string;
  required?: boolean;
}

export interface PendingQuestionRequest {
  id: string;
  agentId: string;
  agentName: string;
  worktree: string;
  questions: UserInputQuestion[];
  status: "pending" | "answered" | "dismissed";
  answers?: Record<string, string | string[]>;
  age: string;
  hostId?: string;
  hostLabel?: string;
}

export interface ProposedPlanItem {
  planId: string;
  markdown: string;
  streaming?: boolean;
  status?: "draft" | "active" | "completed" | "superseded" | string;
}

export interface TodoStepItem {
  id: string;
  text: string;
  status: "pending" | "running" | "completed";
}

export interface TodoListItem {
  planId?: string;
  explanation?: string;
  steps: TodoStepItem[];
}

export interface ProjectEntryHit {
  path: string;
  kind: "file" | "directory";
  ignored?: boolean;
}

export interface ThreadToolCall {
  id?: string;
  kind: "read" | "edit" | "bash" | "tool" | "subagent" | "notice";
  label: string;
  summary: string;
  body: string;
  status?: "pending" | "running" | "waiting" | "completed" | "failed" | "cancelled";
  runnable?: string;
  childThreadId?: string | null;
  detailOmitted?: boolean;
  liveOutput?: boolean;
}

export interface ThreadTurn {
  id: string;
  agentId: string;
  role: "operator" | "agent";
  timestamp: string;
  startedAtMs?: number;
  text: string;
  streaming?: boolean;
  activeActivity?: string;
  attachments?: TurnAttachment[];
  thinking?: string;
  proposedPlan?: ProposedPlanItem;
  todoList?: TodoListItem;
  userInputRequest?: PendingQuestionRequest;
  tools?: ThreadToolCall[];
}

export interface Checkpoint {
  id: string;
  num: number;
  turnCount?: number;
  agentId: string;
  scopeId?: string;
  time: string;
  summary: string;
  stats: string;
  isHead: boolean;
}

export interface DiffRow {
  type: "hunk" | "ctx" | "add" | "del";
  l?: number;
  r?: number;
  old?: string;
  neu?: string;
  text?: string;
}

export interface DiffFileEntry {
  path: string;
  previousPath?: string | null;
  changeType?: string;
  sourceKind?: "working-tree" | "branch-range" | "commit";
  additions: number;
  deletions: number;
  rows: DiffRow[];
}

export interface AgentDiffSnapshot {
  agentId: string;
  cwd?: string;
  generatedAt: string;
  truncated?: boolean;
  files: DiffFileEntry[];
}

export interface ProviderQuota {
  id: string;
  name: string;
  models: string;
  usedPct: number;
  softCap: number;
  rateLimited: boolean;
  local: boolean;
  instanceId?: string;
  driver?: string;
  status?: string;
}

export interface ModelOption {
  id: string;
  label: string;
  providerId: string;
  instanceId?: string;
  thinkingLevels: ThinkingLevel[];
  effortKey?: string;
}

export interface RoleTier {
  id: string;
  tag: string;
  name: string;
  desc: string;
  primary: string;
  primaryModel?: string;
  thinkingLevel?: ThinkingLevel;
  fallback1: string;
  fallback2: string;
}

export interface KanbanTask {
  id: string;
  col: 0 | 1 | 2;
  title: string;
  tag: string;
  agentId?: string;
  repo?: string;
  priority?: "p0" | "p1" | "p2";
  archived?: boolean;
  /** The Hive this new task is meant for, until that Hive has it. */
  unsentTo?: string;
}

export interface StudioSettings {
  defaultPermissionMode: PermissionMode;
  supervisionDefaultV2?: boolean;
  autoConnectLastServer?: boolean;
  lastConnectedUrl?: string;
  offlineStartup?: boolean;
  syncHive?: boolean;
  hiveUrl?: string;
  hiveToken?: string;
  defaultWorktreeIsolated: boolean;
  defaultWorldId: WorldId;
  skyMode?: SkyMode;
  soundCuesEnabled: boolean;
  desktopGateNotifications: boolean;
  repoDefaultProviders: Record<string, string>;
  floorDisplayNames?: Record<string, string>;
  archivedFloors?: string[];
  pinnedFloors?: string[];
  promptTemplates?: string[];
  customAppearances?: Record<string, AgentAppearance>;
  floorLayouts?: Record<string, FloorLayoutOverride>;
  serverProfiles: ServerProfile[];
}

export interface BlackboardFact {
  id: string;
  author: string;
  repo?: string;
  text: string;
  timestamp: string;
  /** When Hive last changed it. An older Hive does not say. */
  updatedAt?: number;
  /** The Hive this new fact is meant for, until that Hive has it. */
  unsentTo?: string;
}

export interface McpServerItem {
  id: string;
  name: string;
  transport: string;
  desc: string;
  enabled: boolean;
}

export interface LiveMcpEntry {
  name: string;
  summary: string;
  definedBy: string;
  enabled: boolean;
}

export interface LiveSkillEntry {
  name: string;
  description?: string;
  providers: string[];
  enabled: boolean;
}

export interface LiveToolInventory {
  mcpServers: LiveMcpEntry[];
  skills: LiveSkillEntry[];
}

export interface AutomationItem {
  id: string;
  name: string;
  trigger: string;
  route: string;
  enabled: boolean;
  prompt?: string;
  repo?: string;
  projectId?: string;
  lastRunStatus?: "never" | "running" | "succeeded" | "failed" | string;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  runCount?: number;
  lastRunError?: string | null;
  live?: boolean;
}

export interface CreateScheduledTaskInput {
  title: string;
  prompt: string;
  repo?: string;
  scheduleKind: "interval" | "fixed_time";
  everyMinutes?: number;
  timeOfDay?: string;
  model?: string;
  providerId?: string;
}

export interface StudioProjectSummary {
  id: string;
  title: string;
  workspaceRoot: string;
  pinnedAt?: string | null;
  archivedAt?: string | null;
  threadCount?: number;
  hostId?: string;
  hostLabel?: string;
}

export interface FilesystemBrowseEntry {
  name: string;
  fullPath: string;
}

export interface FilesystemBrowseResult {
  parentPath: string;
  entries: FilesystemBrowseEntry[];
}

export interface ThreadSearchHit {
  threadId: string;
  projectId: string;
  repo: string;
  title: string;
  snippet: string;
  source?: string;
  createdAt?: string | null;
}

export interface TurnDiffPreview {
  threadId: string;
  fromTurnCount: number;
  toTurnCount: number;
  files: DiffFileEntry[];
  rawDiff: string;
}

export interface VcsBranchRef {
  name: string;
  current?: boolean;
  isDefault?: boolean;
  remote?: string;
}

export interface VcsStatusSummary {
  branch: string | null;
  ahead: number;
  behind: number;
  hasWorkingTreeChanges: boolean;
  pr?: {
    number?: number;
    title?: string;
    state?: string;
    url?: string;
  } | null;
}

export interface ThreadFamilyNode {
  id: string;
  projectId: string;
  repo: string;
  title: string;
  state: AgentState;
  cli: string;
  model: string;
  worktree: string;
  parentThreadId: string | null;
  rootThreadId: string;
  relationshipToParent: ThreadRelationship;
  sideChat?: boolean;
  archivedAt?: string | null;
  pinnedAt?: string | null;
  activeRunId?: string | null;
  pendingSubagentCount: number;
  updatedAt?: string;
  createdAt?: string;
  latestPreview?: string;
  inLiveShell: boolean;
}

export interface ThreadFamilyTreeEntry {
  node: ThreadFamilyNode;
  depth: number;
  children: ThreadFamilyTreeEntry[];
}

export interface ThreadFamilySnapshot {
  requestedThreadId: string;
  rootThreadId: string;
  nodes: ThreadFamilyNode[];
  roots: ThreadFamilyTreeEntry[];
  fetchedAt: string;
}

export interface CreateThreadInput {
  title: string;
  repo: string;
  workspaceRoot?: string;
  providerId: string;
  instanceId?: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  effortKey?: string;
  permissionMode: PermissionMode;
  interactionMode?: InteractionMode;
  branch?: string;
  useWorktree?: boolean;
  baseRef?: string;
  initialMessage?: string;
  threadId?: string;
  hostId?: string;
}

export interface StageTransport {
  readonly mode: "t3code" | "demo";
  connect(url: string, token?: string): Promise<void>;
  disconnect(): void;
  sendTurn(
    agentId: string,
    text: string,
    opts?: {
      permissionMode?: PermissionMode;
      worktree?: boolean;
      attachments?: TurnAttachment[];
      dispatchMode?: "auto" | "queue" | "steer";
    }
  ): Promise<boolean>;
  resolveGate(gateId: string, decision: "approved" | "denied", always?: boolean): Promise<boolean>;
  interruptTurn(agentId: string): Promise<boolean>;
  rollbackCheckpoint(agentId: string, checkpointId: string): Promise<boolean>;
  sendTerminalInput(agentId: string, data: string): Promise<boolean>;
  attachTerminal?(agentId: string): void;
  subscribeThread?(agentId: string): void;
  unsubscribeThread?(expectedThreadId?: string): void;
  setWatchedThreads?(threadIds: string[]): void;
  listPreviews?(threadId: string): Promise<PreviewSession[]>;
  openPreview?(threadId: string, url: string, viewport?: PreviewViewportPreset): Promise<PreviewSession | null>;
  resizePreview?(threadId: string, tabId: string, viewport: PreviewViewportPreset): Promise<PreviewSession | null>;
  closePreview?(threadId: string, tabId?: string): Promise<boolean>;
  releaseSearchedThread?(threadId: string): void;
  requestDiffPreview?(agentId: string): void;
  runGitAction?(agentId: string, action: "commit_push" | "commit_push_pr" | "create_pr"): Promise<boolean>;
  removeWorktree?(agentId: string): Promise<boolean>;
  updateThreadModel?(
    agentId: string,
    model: string,
    thinkingLevel: ThinkingLevel,
    opts?: { providerId?: string; instanceId?: string; effortKey?: string }
  ): Promise<boolean>;
  setInteractionMode?(agentId: string, mode: InteractionMode): Promise<boolean>;
  setRuntimeMode?(agentId: string, mode: PermissionMode): Promise<boolean>;
  respondUserInput?(agentId: string, requestId: string, answers: Record<string, string | string[]>): Promise<boolean>;
  dismissUserInput?(agentId: string, requestId: string): Promise<boolean>;
  implementPlan?(agentId: string, planId: string, prompt?: string): Promise<boolean>;
  searchProjectEntries?(agentIdOrRepo: string, query: string, limit?: number): Promise<ProjectEntryHit[]>;
  requestUsageSummary?(): void;
  requestToolsList?(): void;
  createScheduledTask?(input: CreateScheduledTaskInput): Promise<boolean>;
  toggleScheduledTask?(id: string, enabled: boolean): Promise<boolean>;
  runScheduledTaskNow?(id: string): Promise<boolean>;
  deleteScheduledTask?(id: string): Promise<boolean>;
  createProject?(title: string, workspaceRoot: string): Promise<string | null>;
  setProjectArchived?(projectIdOrTitle: string, archived: boolean): Promise<boolean>;
  setProjectPinned?(projectIdOrTitle: string, pinned: boolean): Promise<boolean>;
  deleteProject?(projectIdOrTitle: string, force?: boolean): Promise<boolean>;
  setThreadSettled?(threadId: string, settled: boolean): Promise<boolean>;
  setThreadArchived?(threadId: string, archived: boolean): Promise<boolean>;
  setThreadPinned?(threadId: string, pinned: boolean): Promise<boolean>;
  renameThread?(threadId: string, title: string): Promise<boolean>;
  deleteThread?(threadId: string): Promise<boolean>;
  browseFilesystem?(partialPath: string, cwd?: string): Promise<FilesystemBrowseResult | null>;
  searchThreads?(query: string, limit?: number): Promise<ThreadSearchHit[]>;
  openSearchedThread?(threadId: string): boolean;
  getThreadFamily?(threadId: string): Promise<ThreadFamilySnapshot | null>;
  openFamilyThread?(threadId: string): boolean;
  fetchTurnItemDetail?(threadId: string, itemId: string): Promise<boolean>;
  loadEarlierHistory?(threadId: string): Promise<boolean>;
  getVcsStatus?(agentId: string): Promise<VcsStatusSummary | null>;
  listVcsBranches?(agentId: string): Promise<VcsBranchRef[]>;
  switchVcsBranch?(agentId: string, refName: string): Promise<boolean>;
  createVcsBranch?(agentId: string, refName: string): Promise<boolean>;
  pullVcsBranch?(agentId: string): Promise<boolean>;
  getTurnDiff?(threadId: string, fromTurnCount: number, toTurnCount: number): Promise<TurnDiffPreview | null>;
  createThread?(input: CreateThreadInput): Promise<boolean>;
  onEvent(listener: (ev: TransportEvent) => void): () => void;
}

export type TransportEvent =
  | { type: "status"; status: ConnectionStatus; detail?: string }
  | {
      type: "shell_snapshot";
      agents: FloorAgent[];
      gates: ApprovalGate[];
      questions?: PendingQuestionRequest[];
      projects?: StudioProjectSummary[];
      serverLabel?: string;
    }
  | { type: "agent_upserted"; agent: FloorAgent; gate?: ApprovalGate; clearGateForAgent?: boolean; question?: PendingQuestionRequest; clearQuestionForAgent?: boolean }
  | { type: "agent_removed"; agentId: string }
  | { type: "usage_updated"; quotas: Array<{ providerId: string; usedPct: number; rateLimited?: boolean }> }
  | { type: "catalog_updated"; providers?: ProviderQuota[]; models: ModelOption[] }
  | { type: "tools_loaded"; tools: LiveToolInventory }
  | { type: "scheduled_tasks_updated"; tasks: AutomationItem[]; timeZone?: string }
  | { type: "token_issued"; url: string; accessToken: string }
  | { type: "auth_required"; url: string; label?: string }
  | { type: "agent_bubble"; agentId: string; bubble: string; state?: AgentState }
  | { type: "pty_chunk"; agentId: string; chunk: string }
  | { type: "gate_added"; gate: ApprovalGate }
  | { type: "gate_resolved"; gateId: string; status: "approved" | "denied" }
  | { type: "question_updated"; request: PendingQuestionRequest }
  | { type: "question_resolved"; requestId: string; status: "answered" | "dismissed"; answers?: Record<string, string | string[]> }
  | { type: "turn_added"; turn: ThreadTurn }
  | { type: "turn_upserted"; turn: ThreadTurn }
  | { type: "thread_hydrated"; agentId: string; turns: ThreadTurn[]; checkpoints: Checkpoint[]; questions?: PendingQuestionRequest[]; hasMoreHistory?: boolean }
  | { type: "diff_loaded"; diff: AgentDiffSnapshot }
  | { type: "toast"; message: string };
