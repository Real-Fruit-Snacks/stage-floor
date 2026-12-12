import { T3CodeTransport } from "./t3code-adapter.ts";
import type {
  AgentDiffSnapshot,
  ApprovalGate,
  ConnectionStatus,
  CreateThreadInput,
  FloorAgent,
  HostConnectionInfo,
  PendingQuestionRequest,
  PreviewSession,
  PreviewViewportPreset,
  ServerProfile,
  StageTransport,
  StudioProjectSummary,
  ThreadFamilyNode,
  ThreadFamilySnapshot,
  ThreadFamilyTreeEntry,
  ThreadTurn,
  TransportEvent,
  TurnDiffPreview
} from "./types";

const FLEET_PREFIX = "fleet:";
const FLEET_SEP = "::";

export function makeFleetScopedId(hostId: string, rawId: string): string {
  if (!rawId) return rawId;
  const prefix = `${FLEET_PREFIX}${hostId}${FLEET_SEP}`;
  return rawId.startsWith(prefix) ? rawId : `${prefix}${rawId}`;
}

export function parseFleetScopedId(scopedId: string): { hostId: string; rawId: string } | null {
  if (!scopedId.startsWith(FLEET_PREFIX)) return null;
  const idx = scopedId.indexOf(FLEET_SEP, FLEET_PREFIX.length);
  if (idx < 0) return null;
  const hostId = scopedId.slice(FLEET_PREFIX.length, idx);
  const rawId = scopedId.slice(idx + FLEET_SEP.length);
  if (!hostId || !rawId) return null;
  return { hostId, rawId };
}

export function stripFleetScope(hostId: string, id: string): string {
  const prefix = `${FLEET_PREFIX}${hostId}${FLEET_SEP}`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

function scopePreviewSession(hostId: string, session: PreviewSession | null): PreviewSession | null {
  if (!session) return null;
  return {
    ...session,
    threadId: makeFleetScopedId(hostId, session.threadId)
  };
}

function scopeFamilyNode(hostId: string, node: ThreadFamilyNode): ThreadFamilyNode {
  return {
    ...node,
    id: makeFleetScopedId(hostId, node.id),
    projectId: node.projectId ? makeFleetScopedId(hostId, node.projectId) : node.projectId,
    parentThreadId: node.parentThreadId ? makeFleetScopedId(hostId, node.parentThreadId) : null,
    rootThreadId: makeFleetScopedId(hostId, node.rootThreadId)
  };
}

function scopeFamilyTree(hostId: string, entry: ThreadFamilyTreeEntry): ThreadFamilyTreeEntry {
  return {
    ...entry,
    node: scopeFamilyNode(hostId, entry.node),
    children: entry.children.map((c) => scopeFamilyTree(hostId, c))
  };
}

function scopeFamilySnapshot(hostId: string, snap: ThreadFamilySnapshot | null): ThreadFamilySnapshot | null {
  if (!snap) return null;
  return {
    ...snap,
    requestedThreadId: makeFleetScopedId(hostId, snap.requestedThreadId),
    rootThreadId: makeFleetScopedId(hostId, snap.rootThreadId),
    nodes: snap.nodes.map((n) => scopeFamilyNode(hostId, n)),
    roots: snap.roots.map((r) => scopeFamilyTree(hostId, r))
  };
}

function scopeTurnDiff(hostId: string, diff: TurnDiffPreview | null): TurnDiffPreview | null {
  if (!diff) return null;
  return {
    ...diff,
    threadId: makeFleetScopedId(hostId, diff.threadId)
  };
}

function createScopedHostTransport(hostId: string, raw: T3CodeTransport): StageTransport {
  const unscope = (id: string) => stripFleetScope(hostId, id);
  return {
    get mode() {
      return raw.mode;
    },
    connect: (url, token) => raw.connect(url, token),
    disconnect: () => raw.disconnect(),
    onEvent: (listener) => raw.onEvent(listener),
    sendTurn: (agentId, text, opts) => raw.sendTurn(unscope(agentId), text, opts),
    resolveGate: (gateId, decision, always) => raw.resolveGate(unscope(gateId), decision, always),
    interruptTurn: (agentId) => raw.interruptTurn(unscope(agentId)),
    rollbackCheckpoint: (agentId, checkpointId) => raw.rollbackCheckpoint(unscope(agentId), checkpointId),
    sendTerminalInput: (agentId, data) => raw.sendTerminalInput(unscope(agentId), data),
    attachTerminal: (agentId) => raw.attachTerminal?.(unscope(agentId)),
    subscribeThread: (agentId) => raw.subscribeThread?.(unscope(agentId)),
    unsubscribeThread: (expectedThreadId) =>
      raw.unsubscribeThread?.(expectedThreadId ? unscope(expectedThreadId) : undefined),
    setWatchedThreads: (threadIds) => raw.setWatchedThreads?.(threadIds.map(unscope)),
    listPreviews: async (threadId) => {
      const list = (await raw.listPreviews?.(unscope(threadId))) ?? [];
      return list.map((s) => scopePreviewSession(hostId, s)!);
    },
    openPreview: async (threadId, url, viewport?: PreviewViewportPreset) =>
      scopePreviewSession(hostId, (await raw.openPreview?.(unscope(threadId), url, viewport)) ?? null),
    resizePreview: async (threadId, tabId, viewport) =>
      scopePreviewSession(hostId, (await raw.resizePreview?.(unscope(threadId), tabId, viewport)) ?? null),
    closePreview: async (threadId, tabId) => (await raw.closePreview?.(unscope(threadId), tabId)) ?? false,
    releaseSearchedThread: (threadId) => raw.releaseSearchedThread?.(unscope(threadId)),
    requestDiffPreview: (agentId) => raw.requestDiffPreview?.(unscope(agentId)),
    runGitAction: async (agentId, action) => (await raw.runGitAction?.(unscope(agentId), action)) ?? false,
    removeWorktree: async (agentId) => (await raw.removeWorktree?.(unscope(agentId))) ?? false,
    updateThreadModel: async (agentId, model, thinkingLevel, opts) =>
      (await raw.updateThreadModel?.(unscope(agentId), model, thinkingLevel, opts)) ?? false,
    setInteractionMode: async (agentId, mode) => (await raw.setInteractionMode?.(unscope(agentId), mode)) ?? false,
    setRuntimeMode: async (agentId, mode) => (await raw.setRuntimeMode?.(unscope(agentId), mode)) ?? false,
    respondUserInput: async (agentId, requestId, answers) =>
      (await raw.respondUserInput?.(unscope(agentId), unscope(requestId), answers)) ?? false,
    dismissUserInput: async (agentId, requestId) =>
      (await raw.dismissUserInput?.(unscope(agentId), unscope(requestId))) ?? false,
    implementPlan: async (agentId, planId, prompt) =>
      (await raw.implementPlan?.(unscope(agentId), planId, prompt)) ?? false,
    searchProjectEntries: async (agentIdOrRepo, query, limit) =>
      (await raw.searchProjectEntries?.(unscope(agentIdOrRepo), query, limit)) ?? [],
    requestUsageSummary: () => raw.requestUsageSummary?.(),
    requestToolsList: () => raw.requestToolsList?.(),
    createProject: async (title, workspaceRoot) => {
      const id = await raw.createProject?.(title, workspaceRoot);
      return id ? makeFleetScopedId(hostId, id) : null;
    },
    setProjectArchived: async (projectIdOrTitle, archived) =>
      (await raw.setProjectArchived?.(unscope(projectIdOrTitle), archived)) ?? false,
    setProjectPinned: async (projectIdOrTitle, pinned) =>
      (await raw.setProjectPinned?.(unscope(projectIdOrTitle), pinned)) ?? false,
    deleteProject: async (projectIdOrTitle, force) =>
      (await raw.deleteProject?.(unscope(projectIdOrTitle), force)) ?? false,
    setThreadSettled: async (threadId, settled) =>
      (await raw.setThreadSettled?.(unscope(threadId), settled)) ?? false,
    setThreadArchived: async (threadId, archived) =>
      (await raw.setThreadArchived?.(unscope(threadId), archived)) ?? false,
    setThreadPinned: async (threadId, pinned) =>
      (await raw.setThreadPinned?.(unscope(threadId), pinned)) ?? false,
    renameThread: async (threadId, title) => (await raw.renameThread?.(unscope(threadId), title)) ?? false,
    deleteThread: async (threadId) => (await raw.deleteThread?.(unscope(threadId))) ?? false,
    browseFilesystem: async (partialPath, cwd) => (await raw.browseFilesystem?.(partialPath, cwd)) ?? null,
    getThreadFamily: async (threadId) =>
      scopeFamilySnapshot(hostId, (await raw.getThreadFamily?.(unscope(threadId))) ?? null),
    openFamilyThread: (threadId) => raw.openFamilyThread?.(unscope(threadId)) ?? false,
    fetchTurnItemDetail: async (threadId, itemId) =>
      (await raw.fetchTurnItemDetail?.(unscope(threadId), itemId)) ?? false,
    loadEarlierHistory: async (threadId) => (await raw.loadEarlierHistory?.(unscope(threadId))) ?? false,
    getVcsStatus: async (agentId) => (await raw.getVcsStatus?.(unscope(agentId))) ?? null,
    listVcsBranches: async (agentId) => (await raw.listVcsBranches?.(unscope(agentId))) ?? [],
    switchVcsBranch: async (agentId, refName) => (await raw.switchVcsBranch?.(unscope(agentId), refName)) ?? false,
    createVcsBranch: async (agentId, refName) => (await raw.createVcsBranch?.(unscope(agentId), refName)) ?? false,
    pullVcsBranch: async (agentId) => (await raw.pullVcsBranch?.(unscope(agentId))) ?? false,
    getTurnDiff: async (threadId, fromTurnCount, toTurnCount) =>
      scopeTurnDiff(hostId, (await raw.getTurnDiff?.(unscope(threadId), fromTurnCount, toTurnCount)) ?? null),
    createThread: async (input: CreateThreadInput) =>
      (await raw.createThread?.({
        ...input,
        repo: unscope(input.repo),
        ...(input.threadId ? { threadId: unscope(input.threadId) } : {})
      })) ?? false
  };
}

export interface ManagedHostEntry {
  profile: ServerProfile;
  transport: T3CodeTransport;
  scopedTransport: StageTransport;
  info: HostConnectionInfo;
  agents: FloorAgent[];
  projects: StudioProjectSummary[];
  gates: ApprovalGate[];
  questions: PendingQuestionRequest[];
  unsub: () => void;
}

export interface FleetChangePayload {
  hosts: HostConnectionInfo[];
  agents: FloorAgent[];
  projects: StudioProjectSummary[];
  gates: ApprovalGate[];
  questions: PendingQuestionRequest[];
  event?: { hostId: string; hostLabel: string; raw: TransportEvent };
}

/**
 * Multi-Host Fleet Mesh manager: maintains concurrent live T3CodeTransport connections
 * to secondary T3 Code machines (homelab, laptop, remote NetBird host) alongside the
 * primary workspace connection, namespacing entity IDs with `fleet:<hostId>::<rawId>`
 * to guarantee zero cross-host collisions and routing every RPC cleanly back to the owning host.
 */
export class FleetManager {
  private hosts = new Map<string, ManagedHostEntry>();
  private listeners = new Set<(payload: FleetChangePayload) => void>();
  private transportFactory: () => T3CodeTransport;

  constructor(transportFactory: () => T3CodeTransport = () => new T3CodeTransport()) {
    this.transportFactory = transportFactory;
  }

  onChange(listener: (payload: FleetChangePayload) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event?: { hostId: string; hostLabel: string; raw: TransportEvent }) {
    const payload = this.getSnapshot(event);
    for (const fn of this.listeners) {
      fn(payload);
    }
  }

  getSnapshot(event?: { hostId: string; hostLabel: string; raw: TransportEvent }): FleetChangePayload {
    const hosts: HostConnectionInfo[] = [];
    const agents: FloorAgent[] = [];
    const projects: StudioProjectSummary[] = [];
    const gates: ApprovalGate[] = [];
    const questions: PendingQuestionRequest[] = [];
    for (const entry of this.hosts.values()) {
      hosts.push({
        ...entry.info,
        agentCount: entry.agents.length,
        projectCount: entry.projects.length
      });
      agents.push(...entry.agents);
      projects.push(...entry.projects);
      gates.push(...entry.gates);
      questions.push(...entry.questions);
    }
    return { hosts, agents, projects, gates, questions, event };
  }

  getConnectedHostIds(): string[] {
    return [...this.hosts.keys()];
  }

  getHostStatus(hostId: string): ConnectionStatus | null {
    return this.hosts.get(hostId)?.info.status ?? null;
  }

  getTransport(hostId: string): StageTransport | null {
    return this.hosts.get(hostId)?.scopedTransport ?? null;
  }

  /** Find which secondary host owns a given agentId (accepts either fleet-scoped or raw ID). */
  resolveTransportForAgent(agentId: string): { hostId: string; status: ConnectionStatus; transport: StageTransport } | null {
    const parsed = parseFleetScopedId(agentId);
    if (parsed) {
      const entry = this.hosts.get(parsed.hostId);
      if (entry) {
        return { hostId: parsed.hostId, status: entry.info.status, transport: entry.scopedTransport };
      }
      return null;
    }
    for (const [hostId, entry] of this.hosts.entries()) {
      if (entry.agents.some((a) => a.id === agentId || stripFleetScope(hostId, a.id) === agentId)) {
        return { hostId, status: entry.info.status, transport: entry.scopedTransport };
      }
    }
    return null;
  }

  /** Find which secondary host owns a given gateId (accepts either fleet-scoped or raw ID). */
  resolveTransportForGate(gateId: string): { hostId: string; status: ConnectionStatus; transport: StageTransport } | null {
    const parsed = parseFleetScopedId(gateId);
    if (parsed) {
      const entry = this.hosts.get(parsed.hostId);
      if (entry) {
        return { hostId: parsed.hostId, status: entry.info.status, transport: entry.scopedTransport };
      }
      return null;
    }
    for (const [hostId, entry] of this.hosts.entries()) {
      if (entry.gates.some((g) => g.id === gateId || stripFleetScope(hostId, g.id) === gateId)) {
        return { hostId, status: entry.info.status, transport: entry.scopedTransport };
      }
    }
    return null;
  }

  /** Find which secondary host owns a given projectId or repo title (accepts fleet-scoped or raw ID). */
  resolveTransportForProject(
    projectIdOrRepo: string
  ): { hostId: string; status: ConnectionStatus; transport: StageTransport; project?: StudioProjectSummary } | null {
    const parsed = parseFleetScopedId(projectIdOrRepo);
    if (parsed) {
      const entry = this.hosts.get(parsed.hostId);
      if (entry) {
        const project = entry.projects.find(
          (p) => p.id === projectIdOrRepo || stripFleetScope(parsed.hostId, p.id) === parsed.rawId
        );
        return { hostId: parsed.hostId, status: entry.info.status, transport: entry.scopedTransport, project };
      }
      return null;
    }
    for (const [hostId, entry] of this.hosts.entries()) {
      const project =
        entry.projects.find((p) => p.id === projectIdOrRepo || stripFleetScope(hostId, p.id) === projectIdOrRepo) ??
        entry.projects.find((p) => !p.archivedAt && p.title === projectIdOrRepo) ??
        entry.projects.find((p) => p.title === projectIdOrRepo);
      if (project) {
        return { hostId, status: entry.info.status, transport: entry.scopedTransport, project };
      }
    }
    return null;
  }

  /** Route Mission Control Wall watched thread IDs to each connected secondary host. */
  setWatchedThreads(scopedThreadIds: string[]): void {
    const byHost = new Map<string, string[]>();
    for (const id of scopedThreadIds) {
      const target = this.resolveTransportForAgent(id);
      if (!target) continue;
      const list = byHost.get(target.hostId) ?? [];
      list.push(id);
      byHost.set(target.hostId, list);
    }
    for (const [hostId, entry] of this.hosts.entries()) {
      entry.scopedTransport.setWatchedThreads?.(byHost.get(hostId) ?? []);
    }
  }

  async connectHost(profile: ServerProfile): Promise<boolean> {
    const existing = this.hosts.get(profile.id);
    if (existing) {
      this.disconnectHost(profile.id);
    }
    const transport = this.transportFactory();
    const scopedTransport = createScopedHostTransport(profile.id, transport);
    const startedAt = Date.now();
    const entry: ManagedHostEntry = {
      profile,
      transport,
      scopedTransport,
      info: {
        id: profile.id,
        label: profile.label,
        url: profile.url,
        status: "connecting",
        agentCount: 0,
        projectCount: 0,
        primary: false
      },
      agents: [],
      projects: [],
      gates: [],
      questions: [],
      unsub: () => {}
    };

    const scopeId = (id: string) => makeFleetScopedId(profile.id, id);
    const tagAgent = (a: FloorAgent): FloorAgent => ({
      ...a,
      id: scopeId(a.id),
      ...(a.projectId ? { projectId: scopeId(a.projectId) } : {}),
      ...(a.parentThreadId ? { parentThreadId: scopeId(a.parentThreadId) } : {}),
      ...(a.rootThreadId ? { rootThreadId: scopeId(a.rootThreadId) } : {}),
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagProject = (p: StudioProjectSummary): StudioProjectSummary => ({
      ...p,
      id: scopeId(p.id),
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagGate = (g: ApprovalGate): ApprovalGate => ({
      ...g,
      id: scopeId(g.id),
      agentId: scopeId(g.agentId),
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagQuestion = (q: PendingQuestionRequest): PendingQuestionRequest => ({
      ...q,
      id: scopeId(q.id),
      agentId: scopeId(q.agentId),
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagTurn = (t: ThreadTurn): ThreadTurn => ({
      ...t,
      id: scopeId(t.id),
      agentId: scopeId(t.agentId)
    });
    const tagDiff = (d: AgentDiffSnapshot): AgentDiffSnapshot => ({
      ...d,
      agentId: scopeId(d.agentId)
    });

    const scopeEvent = (ev: TransportEvent): TransportEvent => {
      switch (ev.type) {
        case "shell_snapshot":
          return {
            ...ev,
            agents: ev.agents.map(tagAgent),
            gates: ev.gates.map(tagGate),
            questions: (ev.questions ?? []).map(tagQuestion),
            projects: (ev.projects ?? []).map(tagProject)
          };
        case "agent_upserted":
          return {
            ...ev,
            agent: tagAgent(ev.agent),
            ...(ev.gate ? { gate: tagGate(ev.gate) } : {}),
            ...(ev.question ? { question: tagQuestion(ev.question) } : {})
          };
        case "agent_removed":
          return { ...ev, agentId: scopeId(ev.agentId) };
        case "agent_bubble":
          return { ...ev, agentId: scopeId(ev.agentId) };
        case "pty_chunk":
          return { ...ev, agentId: scopeId(ev.agentId) };
        case "gate_added":
          return { ...ev, gate: tagGate(ev.gate) };
        case "gate_resolved":
          return { ...ev, gateId: scopeId(ev.gateId) };
        case "question_updated":
          return { ...ev, request: tagQuestion(ev.request) };
        case "question_resolved":
          return { ...ev, requestId: scopeId(ev.requestId) };
        case "turn_added":
          return { ...ev, turn: tagTurn(ev.turn) };
        case "turn_upserted":
          return { ...ev, turn: tagTurn(ev.turn) };
        case "thread_hydrated":
          return {
            ...ev,
            agentId: scopeId(ev.agentId),
            turns: ev.turns.map(tagTurn),
            checkpoints: ev.checkpoints.map((c) => ({ ...c, agentId: scopeId(c.agentId) })),
            ...(ev.questions ? { questions: ev.questions.map(tagQuestion) } : {})
          };
        case "diff_loaded":
          return { ...ev, diff: tagDiff(ev.diff) };
        case "toast":
          return { ...ev, message: `[${profile.label}] ${ev.message}` };
        default:
          return ev;
      }
    };

    entry.unsub = transport.onEvent((rawEv) => {
      const ev = scopeEvent(rawEv);
      if (ev.type === "status") {
        entry.info = {
          ...entry.info,
          status: ev.status,
          detail: ev.detail,
          latencyMs: ev.status === "connected" && entry.info.latencyMs == null ? Math.max(1, Date.now() - startedAt) : entry.info.latencyMs
        };
      } else if (ev.type === "shell_snapshot") {
        entry.agents = ev.agents;
        entry.projects = ev.projects ?? [];
        entry.gates = ev.gates;
        entry.questions = ev.questions ?? [];
        if (ev.serverLabel) {
          entry.info = { ...entry.info, serverLabel: ev.serverLabel };
        }
      } else if (ev.type === "agent_upserted") {
        const tagged = ev.agent;
        const idx = entry.agents.findIndex((a) => a.id === tagged.id);
        if (idx >= 0) {
          entry.agents = entry.agents.map((a, i) => (i === idx ? tagged : a));
        } else {
          entry.agents = [...entry.agents, tagged];
        }
        if (ev.gate) {
          const tg = ev.gate;
          const gIdx = entry.gates.findIndex((g) => g.id === tg.id);
          if (gIdx >= 0) entry.gates = entry.gates.map((g, i) => (i === gIdx ? tg : g));
          else entry.gates = [...entry.gates, tg];
        } else if (ev.clearGateForAgent) {
          entry.gates = entry.gates.filter((g) => g.agentId !== tagged.id);
        }
        if (ev.question) {
          const tq = ev.question;
          const qIdx = entry.questions.findIndex((q) => q.id === tq.id);
          if (qIdx >= 0) entry.questions = entry.questions.map((q, i) => (i === qIdx ? tq : q));
          else entry.questions = [...entry.questions, tq];
        } else if (ev.clearQuestionForAgent) {
          entry.questions = entry.questions.filter((q) => q.agentId !== tagged.id);
        }
      } else if (ev.type === "agent_removed") {
        entry.agents = entry.agents.filter((a) => a.id !== ev.agentId);
        entry.gates = entry.gates.filter((g) => g.agentId !== ev.agentId);
        entry.questions = entry.questions.filter((q) => q.agentId !== ev.agentId);
      } else if (ev.type === "gate_added") {
        const tg = ev.gate;
        entry.gates = [...entry.gates.filter((g) => g.id !== tg.id), tg];
      } else if (ev.type === "gate_resolved") {
        entry.gates = entry.gates.map((g) => (g.id === ev.gateId ? { ...g, status: ev.status } : g));
      } else if (ev.type === "question_updated") {
        const tq = ev.request;
        const qIdx = entry.questions.findIndex((q) => q.id === tq.id);
        if (qIdx >= 0) entry.questions = entry.questions.map((q, i) => (i === qIdx ? tq : q));
        else entry.questions = [...entry.questions, tq];
      } else if (ev.type === "question_resolved") {
        entry.questions = entry.questions.map((q) =>
          q.id === ev.requestId
            ? { ...q, status: ev.status, ...(ev.answers ? { answers: ev.answers } : {}) }
            : q
        );
      } else if (ev.type === "agent_bubble") {
        entry.agents = entry.agents.map((a) =>
          a.id === ev.agentId ? { ...a, bubble: ev.bubble, state: ev.state ?? a.state } : a
        );
      }
      this.emit({ hostId: profile.id, hostLabel: profile.label, raw: ev });
    });

    this.hosts.set(profile.id, entry);
    this.emit();

    try {
      await transport.connect(profile.url, profile.token);
      return true;
    } catch {
      // Clean up failed transport so no orphaned sockets or background reconnect timers leak
      entry.unsub();
      entry.transport.disconnect();
      this.hosts.delete(profile.id);
      this.emit();
      return false;
    }
  }

  disconnectHost(hostId: string): void {
    const entry = this.hosts.get(hostId);
    if (!entry) return;
    entry.unsub();
    entry.transport.disconnect();
    this.hosts.delete(hostId);
    this.emit();
  }

  disconnectAll(): void {
    for (const hostId of [...this.hosts.keys()]) {
      this.disconnectHost(hostId);
    }
  }
}
