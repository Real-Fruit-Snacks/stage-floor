import { T3CodeTransport } from "./t3code-adapter.ts";
import type {
  ApprovalGate,
  FloorAgent,
  HostConnectionInfo,
  PendingQuestionRequest,
  ServerProfile,
  StageTransport,
  StudioProjectSummary,
  TransportEvent
} from "./types";

export interface ManagedHostEntry {
  profile: ServerProfile;
  transport: T3CodeTransport;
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
 * primary workspace connection, scoping projects/threads/gates with `hostId` + `hostLabel`
 * and routing mutations back to the owning transport.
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

  getTransport(hostId: string): StageTransport | null {
    return this.hosts.get(hostId)?.transport ?? null;
  }

  /** Find which secondary host owns a given agentId (threadId). */
  resolveTransportForAgent(agentId: string): { hostId: string; transport: T3CodeTransport } | null {
    for (const [hostId, entry] of this.hosts.entries()) {
      if (entry.agents.some((a) => a.id === agentId)) {
        return { hostId, transport: entry.transport };
      }
    }
    return null;
  }

  /** Find which secondary host owns a given gateId. */
  resolveTransportForGate(gateId: string): { hostId: string; transport: T3CodeTransport } | null {
    for (const [hostId, entry] of this.hosts.entries()) {
      if (entry.gates.some((g) => g.id === gateId)) {
        return { hostId, transport: entry.transport };
      }
    }
    return null;
  }

  async connectHost(profile: ServerProfile): Promise<boolean> {
    const existing = this.hosts.get(profile.id);
    if (existing) {
      this.disconnectHost(profile.id);
    }
    const transport = this.transportFactory();
    const startedAt = Date.now();
    const entry: ManagedHostEntry = {
      profile,
      transport,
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

    const tagAgent = (a: FloorAgent): FloorAgent => ({
      ...a,
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagProject = (p: StudioProjectSummary): StudioProjectSummary => ({
      ...p,
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagGate = (g: ApprovalGate): ApprovalGate => ({
      ...g,
      hostId: profile.id,
      hostLabel: profile.label
    });
    const tagQuestion = (q: PendingQuestionRequest): PendingQuestionRequest => ({
      ...q,
      hostId: profile.id,
      hostLabel: profile.label
    });

    entry.unsub = transport.onEvent((ev) => {
      if (ev.type === "status") {
        entry.info = {
          ...entry.info,
          status: ev.status,
          detail: ev.detail,
          latencyMs: ev.status === "connected" && entry.info.latencyMs == null ? Math.max(1, Date.now() - startedAt) : entry.info.latencyMs
        };
      } else if (ev.type === "shell_snapshot") {
        entry.agents = ev.agents.map(tagAgent);
        entry.projects = (ev.projects ?? []).map(tagProject);
        entry.gates = ev.gates.map(tagGate);
        entry.questions = (ev.questions ?? []).map(tagQuestion);
        if (ev.serverLabel) {
          entry.info = { ...entry.info, serverLabel: ev.serverLabel };
        }
      } else if (ev.type === "agent_upserted") {
        const tagged = tagAgent(ev.agent);
        const idx = entry.agents.findIndex((a) => a.id === tagged.id);
        if (idx >= 0) entry.agents[idx] = tagged;
        else entry.agents = [...entry.agents, tagged];
        if (ev.gate) {
          const tg = tagGate(ev.gate);
          const gIdx = entry.gates.findIndex((g) => g.id === tg.id);
          if (gIdx >= 0) entry.gates[gIdx] = tg;
          else entry.gates = [...entry.gates, tg];
        } else if (ev.clearGateForAgent) {
          entry.gates = entry.gates.filter((g) => g.agentId !== tagged.id);
        }
        if (ev.question) {
          const tq = tagQuestion(ev.question);
          const qIdx = entry.questions.findIndex((q) => q.id === tq.id);
          if (qIdx >= 0) entry.questions[qIdx] = tq;
          else entry.questions = [...entry.questions, tq];
        } else if (ev.clearQuestionForAgent) {
          entry.questions = entry.questions.filter((q) => q.agentId !== tagged.id);
        }
      } else if (ev.type === "agent_removed") {
        entry.agents = entry.agents.filter((a) => a.id !== ev.agentId);
        entry.gates = entry.gates.filter((g) => g.agentId !== ev.agentId);
        entry.questions = entry.questions.filter((q) => q.agentId !== ev.agentId);
      } else if (ev.type === "gate_added") {
        const tg = tagGate(ev.gate);
        entry.gates = [...entry.gates.filter((g) => g.id !== tg.id), tg];
      } else if (ev.type === "gate_resolved") {
        entry.gates = entry.gates.map((g) => (g.id === ev.gateId ? { ...g, status: ev.status } : g));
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
      entry.info = { ...entry.info, status: "disconnected" };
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
