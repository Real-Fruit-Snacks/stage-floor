import { buildThreadFamilyTree } from "../engine/family.ts";
import {
  encodeRpcAck,
  encodeRpcInterrupt,
  encodeRpcRequest,
  extractRpcFailureMessage,
  isRpcInterruptExit,
  makeCommandId
} from "./t3/wire.ts";
import type {
  EffectRpcClientFrame,
  T3CheckpointItem,
  T3DiffPreviewResponse,
  T3ProjectShell,
  T3ScheduledTaskRecord,
  T3ShellSnapshotPayload,
  T3ThreadMessage,
  T3ThreadProjection,
  T3ThreadShell,
  T3TurnItem,
  T3UsageSummaryPayload
} from "./t3/wire.ts";
import {
  buildT3WebSocketUrl,
  exchangeBearerForWsTicket,
  exchangePairingCredentialForBearer,
  extractPairingInput,
  probeT3Server
} from "./t3/connection.ts";
import {
  buildUsageSummaryPayload,
  mapServerConfigToCatalog,
  mapT3ScheduledTasksToAutomations,
  mapT3ThreadToFamilyNode,
  mapT3ThreadToFloorAgent,
  mapT3ToolsListToInventory,
  mapUsageSummaryToQuotas,
  normalizeWorkspacePath,
  projectRepoName,
  resolveLiveProviderId
} from "./t3/shell.ts";
import {
  applyTextDeltaAtOffset,
  mapT3ThreadProjectionToTimeline,
  normalizeToolStatus
} from "./t3/timeline.ts";
import { mapT3DiffPreviewToSnapshot, parseUnifiedDiffFiles } from "./t3/diffs.ts";
import { mapT3PreviewSnapshot, toWirePreviewViewport } from "./t3/previews.ts";
import type {
  ApprovalGate,
  CreateScheduledTaskInput,
  CreateThreadInput,
  FilesystemBrowseResult,
  FloorAgent,
  InteractionMode,
  ModelOption,
  PendingQuestionRequest,
  PermissionMode,
  PreviewSession,
  PreviewViewportPreset,
  ProjectEntryHit,
  ProviderQuota,
  StageTransport,
  ThinkingLevel,
  ThreadFamilyNode,
  ThreadFamilySnapshot,
  ThreadSearchHit,
  TransportEvent,
  TurnAttachment,
  TurnDiffPreview,
  VcsBranchRef,
  VcsStatusSummary
} from "./types";

export * from "./t3/wire.ts";
export * from "./t3/connection.ts";
export * from "./t3/shell.ts";
export * from "./t3/timeline.ts";
export * from "./t3/diffs.ts";
export * from "./t3/previews.ts";

type ThreadStreamMirror = {
  threadId: string;
  messages: Map<string, T3ThreadMessage>;
  turnItems: Map<string, T3TurnItem>;
  itemOrder: string[];
  checkpoints: Map<string, T3CheckpointItem>;
  runtimeRequests: Map<string, { id?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> }>;
  hasMoreHistory?: boolean;
};

/**
 * Isolated WebSocket RPC transport adapter for a local or remote `t3code` server.
 * Speaks T3 Code's native `@effect/rpc` JSON WebSocket framing (`_tag: "Request" | "Ack" | "Chunk" | "Exit" | "Pong"`),
 * Orchestration Protocol v2 (`?orchestrationProtocol=2`), and bearer-to-`wsTicket` exchange.
 */
export class T3CodeTransport implements StageTransport {
  readonly mode = "t3code" as const;
  private ws: WebSocket | null = null;
  private listeners = new Set<(ev: TransportEvent) => void>();
  private reqSeq = 1;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 5;
  private lastUrl = "ws://127.0.0.1:3773/ws";
  private lastToken?: string;
  private manualClose = false;
  private connectGen = 0;
  private pendingConnectReject: ((err: Error) => void) | null = null;
  private lastRawScheduledTasks: { tasks: T3ScheduledTaskRecord[]; timeZone?: string } | null = null;
  private liveCatalog: { providers: ProviderQuota[]; models: ModelOption[] } = { providers: [], models: [] };

  // Live Effect-RPC request & stream registries
  private pendingTags = new Map<string, string>();
  private shellStreamId: string | null = null;
  private scheduledTasksStreamId: string | null = null;
  private desiredThreadId: string | null = null;
  private activeThreadStreamId: string | null = null;
  private activeThreadId: string | null = null;
  private threadMirror: ThreadStreamMirror | null = null;
  private desiredWatchedThreadIds: string[] = [];
  private watchedStreams = new Map<string, { reqId: string; mirror: ThreadStreamMirror | null }>();
  private watchedStreamByReqId = new Map<string, string>();
  private pendingPreviewListRequests = new Map<string, (sessions: PreviewSession[]) => void>();
  private pendingPreviewSessionRequests = new Map<string, (session: PreviewSession | null) => void>();
  private pendingPreviewCloseRequests = new Map<string, (ok: boolean) => void>();
  private checkpointScopes = new Map<string, string>(); // checkpointId -> scopeId
  private pendingDiffRequests = new Map<string, string>(); // requestId -> agentId
  private pendingSearchRequests = new Map<string, (hits: ProjectEntryHit[]) => void>();
  private pendingProjectCreates = new Map<
    string,
    { resolve: (projectId: string | null) => void; fallbackId: string; title: string; workspaceRoot: string }
  >();
  private pendingProjectMutations = new Map<
    string,
    { resolve: (ok: boolean) => void; kind: "archive" | "restore" | "pin" | "unpin" | "delete"; projectId: string; title: string }
  >();
  private pendingThreadMutations = new Map<
    string,
    {
      resolve: (ok: boolean) => void;
      kind: "settle" | "unsettle" | "archive" | "unarchive" | "pin" | "unpin" | "rename" | "delete";
      threadId: string;
      title?: string;
    }
  >();
  private pendingBrowseRequests = new Map<string, (res: FilesystemBrowseResult | null) => void>();
  private pendingThreadSearchRequests = new Map<string, (hits: ThreadSearchHit[]) => void>();
  private pendingTurnDiffRequests = new Map<
    string,
    { resolve: (res: TurnDiffPreview | null) => void; threadId: string; fromTurnCount: number; toTurnCount: number }
  >();
  private pendingThreadFamilyRequests = new Map<
    string,
    { resolve: (res: ThreadFamilySnapshot | null) => void; threadId: string }
  >();
  private searchedThreadShells = new Map<string, T3ThreadShell>();
  private familyThreadShells = new Map<string, T3ThreadShell>();
  private pinnedOpenThreadIds = new Set<string>();
  private ephemeralOpenedThreadIds = new Set<string>();
  private pendingThreadCreates = new Map<
    string,
    { resolve: (ok: boolean) => void; title: string; repo: string; threadId: string; initialMessage?: string }
  >();
  private pendingQuestionCommands = new Map<
    string,
    {
      threadId: string;
      requestId: string;
      optimisticStatus: "resolved" | "cancelled";
      optimisticAnswers?: Record<string, string | string[]>;
      prev: { id?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> } | undefined;
    }
  >();
  private gitActionStreams = new Map<string, string>(); // requestId -> agentId
  private terminalStreams = new Map<string, string>(); // requestId -> threadId
  private commandOutputStreams = new Map<string, { threadId: string; itemId: string }>(); // requestId -> command item
  private commandOutputByItem = new Map<string, string>(); // itemId -> requestId
  private commandOutputBuffers = new Map<string, string>(); // itemId -> live stdout buffer
  private pendingTurnItemRequests = new Map<string, { resolve: (ok: boolean) => void; threadId: string; itemId: string }>();
  private pendingHistoryLoadRequests = new Map<string, { resolve: (ok: boolean) => void; threadId: string }>();
  private pendingVcsStatusRequests = new Map<string, (res: VcsStatusSummary | null) => void>();
  private pendingVcsRefsRequests = new Map<string, (refs: VcsBranchRef[]) => void>();
  private pendingVcsActionRequests = new Map<string, { resolve: (ok: boolean) => void; label: string; agentId: string }>();
  private threadMirrorEmitRaf: number | null = null;
  private watchedMirrorEmitRaf: number | null = null;
  private dirtyWatchedThreadIds = new Set<string>();
  private attachedThreadIds = new Set<string>();
  private interruptedRequestIds = new Set<string>();

  // Local mirror of live T3 Code projects, threads, and gate -> thread mappings
  private projects = new Map<string, T3ProjectShell>();
  private threads = new Map<string, T3ThreadShell>();
  private threadSlots = new Map<string, number>(); // threadId -> stable per-repo slot index
  private gateToThread = new Map<string, string>();

  private emit(ev: TransportEvent) {
    this.listeners.forEach((fn) => fn(ev));
  }

  onEvent(listener: (ev: TransportEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private closeCurrentSocket() {
    if (!this.ws) return;
    const prev = this.ws;
    this.ws = null;
    this.shellStreamId = null;
    this.scheduledTasksStreamId = null;
    this.activeThreadStreamId = null;
    this.activeThreadId = null;
    this.threadMirror = null;
    this.watchedStreams.clear();
    this.watchedStreamByReqId.clear();
    for (const resolve of this.pendingPreviewListRequests.values()) resolve([]);
    this.pendingPreviewListRequests.clear();
    for (const resolve of this.pendingPreviewSessionRequests.values()) resolve(null);
    this.pendingPreviewSessionRequests.clear();
    for (const resolve of this.pendingPreviewCloseRequests.values()) resolve(false);
    this.pendingPreviewCloseRequests.clear();
    this.pendingDiffRequests.clear();
    for (const resolve of this.pendingSearchRequests.values()) resolve([]);
    this.pendingSearchRequests.clear();
    for (const pending of this.pendingProjectCreates.values()) pending.resolve(null);
    this.pendingProjectCreates.clear();
    for (const pending of this.pendingProjectMutations.values()) pending.resolve(false);
    this.pendingProjectMutations.clear();
    for (const pending of this.pendingThreadMutations.values()) pending.resolve(false);
    this.pendingThreadMutations.clear();
    for (const resolve of this.pendingBrowseRequests.values()) resolve(null);
    this.pendingBrowseRequests.clear();
    for (const resolve of this.pendingThreadSearchRequests.values()) resolve([]);
    this.pendingThreadSearchRequests.clear();
    for (const pending of this.pendingTurnDiffRequests.values()) pending.resolve(null);
    this.pendingTurnDiffRequests.clear();
    for (const pending of this.pendingThreadFamilyRequests.values()) pending.resolve(null);
    this.pendingThreadFamilyRequests.clear();
    for (const pending of this.pendingTurnItemRequests.values()) pending.resolve(false);
    this.pendingTurnItemRequests.clear();
    for (const pending of this.pendingHistoryLoadRequests.values()) pending.resolve(false);
    this.pendingHistoryLoadRequests.clear();
    for (const resolve of this.pendingVcsStatusRequests.values()) resolve(null);
    this.pendingVcsStatusRequests.clear();
    for (const resolve of this.pendingVcsRefsRequests.values()) resolve([]);
    this.pendingVcsRefsRequests.clear();
    for (const pending of this.pendingVcsActionRequests.values()) pending.resolve(false);
    this.pendingVcsActionRequests.clear();
    for (const pending of this.pendingThreadCreates.values()) pending.resolve(false);
    this.pendingThreadCreates.clear();
    this.pendingQuestionCommands.clear();
    this.gitActionStreams.clear();
    this.terminalStreams.clear();
    this.commandOutputStreams.clear();
    this.commandOutputByItem.clear();
    this.commandOutputBuffers.clear();
    if (this.threadMirrorEmitRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.threadMirrorEmitRaf);
    }
    this.threadMirrorEmitRaf = null;
    if (this.watchedMirrorEmitRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.watchedMirrorEmitRaf);
    }
    this.watchedMirrorEmitRaf = null;
    this.dirtyWatchedThreadIds.clear();
    this.attachedThreadIds.clear();
    this.interruptedRequestIds.clear();
    this.searchedThreadShells.clear();
    this.familyThreadShells.clear();
    this.pinnedOpenThreadIds.clear();
    this.ephemeralOpenedThreadIds.clear();
    this.pendingTags.clear();
    prev.onopen = null;
    prev.onmessage = null;
    prev.onerror = null;
    prev.onclose = null;
    try {
      prev.close();
    } catch {
      /* ignore already-closed socket */
    }
  }

  async connect(url: string, token?: string, isRetry = false): Promise<void> {
    this.manualClose = false;
    const myGen = ++this.connectGen;
    if (this.pendingConnectReject) {
      const rejectPrev = this.pendingConnectReject;
      this.pendingConnectReject = null;
      rejectPrev(new Error("Superseded by a newer connect() call"));
    }
    this.lastUrl = url;
    this.lastToken = token;
    this.clearReconnect();
    this.closeCurrentSocket();
    if (!isRetry) {
      this.reconnectAttempts = 0;
      this.emit({ type: "status", status: "connecting", detail: url });
    }

    // Exchange bearer token (or one-time pairing code/link) for short-lived wsTicket via HTTP headers
    let wsTicket: string | undefined;
    const suppliedToken = Boolean(token && token.trim());
    if (suppliedToken && token) {
      const parsedCred = extractPairingInput(token);
      let activeBearer = parsedCred.token;
      if (parsedCred.isPairingCode) {
        // Pairing links and one-time codes must be exchanged via POST /oauth/token first (avoids spurious 401 on ws-ticket)
        const exchanged = await exchangePairingCredentialForBearer(url, activeBearer);
        if (this.manualClose || this.connectGen !== myGen) {
          throw new Error("Connection aborted before WebSocket open");
        }
        if (exchanged?.accessToken) {
          activeBearer = exchanged.accessToken;
          this.lastToken = activeBearer;
          this.emit({ type: "token_issued", url, accessToken: activeBearer });
        }
        wsTicket = await exchangeBearerForWsTicket(url, activeBearer);
        if (this.manualClose || this.connectGen !== myGen) {
          throw new Error("Connection aborted before WebSocket open");
        }
      } else {
        wsTicket = await exchangeBearerForWsTicket(url, activeBearer);
        if (this.manualClose || this.connectGen !== myGen) {
          throw new Error("Connection aborted before WebSocket open");
        }
        if (!wsTicket) {
          // Fallback: credential may still be a one-time pairing code — try RFC 8693 exchange via POST /oauth/token
          const exchanged = await exchangePairingCredentialForBearer(url, activeBearer);
          if (this.manualClose || this.connectGen !== myGen) {
            throw new Error("Connection aborted before WebSocket open");
          }
          if (exchanged?.accessToken) {
            activeBearer = exchanged.accessToken;
            this.lastToken = activeBearer;
            this.emit({ type: "token_issued", url, accessToken: activeBearer });
            wsTicket = await exchangeBearerForWsTicket(url, activeBearer);
            if (this.manualClose || this.connectGen !== myGen) {
              throw new Error("Connection aborted before WebSocket open");
            }
          }
        }
      }
      if (!wsTicket) {
        const err = new Error(`Authentication failed for ${url} — check bearer token or pairing link`);
        this.emit({ type: "status", status: "disconnected", detail: err.message });
        this.emit({ type: "toast", message: "[x] T3 Code auth failed — invalid or expired token" });
        throw err;
      }
    }
    if (this.manualClose || this.connectGen !== myGen) {
      throw new Error("Connection aborted before WebSocket open");
    }
    const targetUrl = buildT3WebSocketUrl(url, wsTicket);

    return new Promise((resolve, reject) => {
      let settled = false;
      let opened = false;
      let authRequiredDetected = false;
      const doneResolve = () => {
        if (settled) return;
        settled = true;
        if (this.pendingConnectReject === doneReject) this.pendingConnectReject = null;
        resolve();
      };
      const doneReject = (err: Error) => {
        if (settled) return;
        settled = true;
        if (this.pendingConnectReject === doneReject) this.pendingConnectReject = null;
        reject(err);
      };
      this.pendingConnectReject = doneReject;

      try {
        const socket = new WebSocket(targetUrl);
        this.ws = socket;

        const timeout = window.setTimeout(() => {
          if (this.ws === socket && socket.readyState !== WebSocket.OPEN) {
            this.closeCurrentSocket();
            this.emit({
              type: "status",
              status: "disconnected",
              detail: `Timed out connecting to ${url}`
            });
            if (!this.manualClose) {
              this.scheduleReconnect();
            }
            doneReject(new Error(`Timed out connecting to ${url}`));
          }
        }, 4500);

        socket.onopen = () => {
          if (this.ws !== socket || this.manualClose || this.connectGen !== myGen) {
            try {
              socket.close();
            } catch {
              /* ignore */
            }
            doneReject(new Error("Connection aborted"));
            return;
          }
          window.clearTimeout(timeout);
          opened = true;
          this.emit({ type: "status", status: "connected", detail: url });

          // Subscribe to Orchestration V2 live shell stream (matching T3 Code's official client filters)
          this.shellStreamId = this.sendRpc("orchestration.subscribeShell", {
            omitIdleSubagents: true,
            omitOlderSettled: true
          });
          // Subscribe to live scheduled tasks & fetch server config, usage summary, and tool inventory
          this.scheduledTasksStreamId = this.sendRpc("scheduledTasks.subscribe", {});
          this.sendRpc("server.getConfig", {});
          this.sendRpc("server.getUsageSummary", buildUsageSummaryPayload());
          this.sendRpc("tools.list", {});
          // Resume live thread stream if operator is currently viewing a thread
          if (this.desiredThreadId) {
            this.openThreadStream(this.desiredThreadId);
          }
          if (this.desiredWatchedThreadIds.length > 0) {
            this.syncWatchedThreadStreams();
          }
          doneResolve();
        };

        socket.onmessage = (msg) => {
          if (this.ws !== socket) return;
          this.reconnectAttempts = 0;
          this.handleIncoming(msg.data);
        };

        socket.onerror = () => {
          if (this.ws !== socket) return;
          window.clearTimeout(timeout);
          if (!opened && !suppliedToken) {
            void probeT3Server(url).then((probe) => {
              if (this.manualClose || this.connectGen !== myGen) return;
              if (probe.reachable && probe.requiresAuth && !probe.authenticated) {
                authRequiredDetected = true;
                this.clearReconnect();
                const who = probe.label || url;
                const msg = `Authentication required by ${who} — paste a T3 Code pairing link or token`;
                this.emit({ type: "status", status: "disconnected", detail: msg });
                this.emit({ type: "auth_required", url, label: probe.label });
                this.emit({ type: "toast", message: `[auth] ${who} requires pairing — paste a T3 Code pairing link` });
                doneReject(new Error(msg));
                return;
              }
              this.emit({ type: "status", status: "disconnected", detail: `Unable to reach ${url}` });
              doneReject(new Error(`Unable to reach ${url}`));
            });
            return;
          }
          this.emit({
            type: "status",
            status: "disconnected",
            detail: `Unable to reach ${url}`
          });
          doneReject(new Error(`Unable to reach ${url}`));
        };

        socket.onclose = () => {
          if (this.ws !== socket) return;
          window.clearTimeout(timeout);
          this.ws = null;
          this.shellStreamId = null;
          this.scheduledTasksStreamId = null;
          this.activeThreadStreamId = null;
          this.activeThreadId = null;
          this.threadMirror = null;
          this.watchedStreams.clear();
          this.watchedStreamByReqId.clear();
          for (const resolve of this.pendingPreviewListRequests.values()) resolve([]);
          this.pendingPreviewListRequests.clear();
          for (const resolve of this.pendingPreviewSessionRequests.values()) resolve(null);
          this.pendingPreviewSessionRequests.clear();
          for (const resolve of this.pendingPreviewCloseRequests.values()) resolve(false);
          this.pendingPreviewCloseRequests.clear();
          this.pendingDiffRequests.clear();
          for (const resolve of this.pendingSearchRequests.values()) resolve([]);
          this.pendingSearchRequests.clear();
          for (const pending of this.pendingProjectCreates.values()) pending.resolve(null);
          this.pendingProjectCreates.clear();
          for (const pending of this.pendingProjectMutations.values()) pending.resolve(false);
          this.pendingProjectMutations.clear();
          for (const pending of this.pendingThreadMutations.values()) pending.resolve(false);
          this.pendingThreadMutations.clear();
          for (const resolve of this.pendingBrowseRequests.values()) resolve(null);
          this.pendingBrowseRequests.clear();
          for (const resolve of this.pendingThreadSearchRequests.values()) resolve([]);
          this.pendingThreadSearchRequests.clear();
          for (const pending of this.pendingTurnDiffRequests.values()) pending.resolve(null);
          this.pendingTurnDiffRequests.clear();
          for (const pending of this.pendingThreadFamilyRequests.values()) pending.resolve(null);
          this.pendingThreadFamilyRequests.clear();
          for (const pending of this.pendingTurnItemRequests.values()) pending.resolve(false);
          this.pendingTurnItemRequests.clear();
          for (const pending of this.pendingHistoryLoadRequests.values()) pending.resolve(false);
          this.pendingHistoryLoadRequests.clear();
          for (const resolve of this.pendingVcsStatusRequests.values()) resolve(null);
          this.pendingVcsStatusRequests.clear();
          for (const resolve of this.pendingVcsRefsRequests.values()) resolve([]);
          this.pendingVcsRefsRequests.clear();
          for (const pending of this.pendingVcsActionRequests.values()) pending.resolve(false);
          this.pendingVcsActionRequests.clear();
          for (const pending of this.pendingThreadCreates.values()) pending.resolve(false);
          this.pendingThreadCreates.clear();
          this.pendingQuestionCommands.clear();
          this.gitActionStreams.clear();
          this.terminalStreams.clear();
          this.commandOutputStreams.clear();
          this.commandOutputByItem.clear();
          this.commandOutputBuffers.clear();
          if (this.threadMirrorEmitRaf !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.threadMirrorEmitRaf);
          }
          this.threadMirrorEmitRaf = null;
          this.attachedThreadIds.clear();
          this.interruptedRequestIds.clear();
          this.pendingTags.clear();
          if (!this.manualClose && !authRequiredDetected) {
            this.emit({
              type: "status",
              status: "disconnected",
              detail: `Connection lost to ${url}`
            });
            this.scheduleReconnect();
          }
          doneReject(new Error(`Connection closed to ${url}`));
        };
      } catch (err) {
        this.emit({ type: "status", status: "disconnected", detail: String(err) });
        doneReject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  disconnect(): void {
    this.manualClose = true;
    this.connectGen += 1;
    if (this.pendingConnectReject) {
      const rejectPrev = this.pendingConnectReject;
      this.pendingConnectReject = null;
      rejectPrev(new Error("Disconnected"));
    }
    this.desiredThreadId = null;
    this.desiredWatchedThreadIds = [];
    this.threadMirror = null;
    this.clearReconnect();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      for (const entry of this.watchedStreams.values()) {
        this.interruptedRequestIds.add(entry.reqId);
        this.sendRaw(encodeRpcInterrupt(entry.reqId));
      }
      if (this.activeThreadStreamId) {
        this.interruptedRequestIds.add(this.activeThreadStreamId);
        this.sendRaw(encodeRpcInterrupt(this.activeThreadStreamId));
      }
      if (this.scheduledTasksStreamId) {
        this.interruptedRequestIds.add(this.scheduledTasksStreamId);
        this.sendRaw(encodeRpcInterrupt(this.scheduledTasksStreamId));
      }
      if (this.shellStreamId) {
        this.interruptedRequestIds.add(this.shellStreamId);
        this.sendRaw(encodeRpcInterrupt(this.shellStreamId));
      }
    }
    this.closeCurrentSocket();
    this.projects.clear();
    this.threads.clear();
    this.threadSlots.clear();
    this.gateToThread.clear();
    this.searchedThreadShells.clear();
    this.familyThreadShells.clear();
    this.pinnedOpenThreadIds.clear();
    this.ephemeralOpenedThreadIds.clear();
    this.checkpointScopes.clear();
    this.emit({ type: "status", status: "disconnected", detail: "Disconnected by operator" });
  }

  private scheduleReconnect() {
    this.clearReconnect();
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.emit({
        type: "status",
        status: "disconnected",
        detail: `Could not reconnect to ${this.lastUrl} after ${this.maxReconnectAttempts} attempts`
      });
      return;
    }
    const delayMs = Math.min(30000, 3000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.manualClose) {
        this.connect(this.lastUrl, this.lastToken, true).catch(() => {
          /* scheduleReconnect will advance backoff on close */
        });
      }
    }, delayMs);
  }

  private clearReconnect() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendRaw(frame: EffectRpcClientFrame): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(frame));
      return true;
    } catch {
      return false;
    }
  }

  private sendRpc(tag: string, payload: Record<string, unknown>): string | null {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.emit({
        type: "toast",
        message: `[x] not connected to t3code server — ${tag} was not sent`
      });
      return null;
    }
    const id = String(this.reqSeq++);
    const frame = encodeRpcRequest(id, tag, payload);
    try {
      this.ws.send(JSON.stringify(frame));
      this.pendingTags.set(id, tag);
      return id;
    } catch {
      this.emit({
        type: "toast",
        message: `[x] failed to send ${tag} — connection closing`
      });
      return null;
    }
  }

  private rebuildAndEmitShellSnapshot(serverLabel?: string) {
    const threadPriority = (t: T3ThreadShell): number => {
      if (t.pendingRuntimeRequest) return 0;
      const st = String(t.activityRunStatus ?? t.status ?? "").toLowerCase();
      if (st === "running" || st === "starting" || st === "preparing") return 1;
      if (st === "waiting") return 2;
      return 3;
    };
    const threadRecencyMs = (t: T3ThreadShell): number => {
      const raw = t.updatedAt ?? t.createdAt;
      if (!raw) return 0;
      const ms = Date.parse(raw);
      return Number.isFinite(ms) ? ms : 0;
    };
    const archivedProjectIds = new Set<string>();
    for (const p of this.projects.values()) {
      if (p.archivedAt) archivedProjectIds.add(p.id);
    }
    const threadCountByProject = new Map<string, number>();
    for (const t of this.threads.values()) {
      if (!t.archivedAt) {
        threadCountByProject.set(t.projectId, (threadCountByProject.get(t.projectId) ?? 0) + 1);
      }
    }
    const activeThreads = [...this.threads.values()]
      .filter((t) => this.pinnedOpenThreadIds.has(t.id) || (!t.archivedAt && !archivedProjectIds.has(t.projectId)))
      .sort((a, b) => {
        const pinA = a.pinnedAt ? 0 : 1;
        const pinB = b.pinnedAt ? 0 : 1;
        if (pinA !== pinB) return pinA - pinB;
        const pa = threadPriority(a);
        const pb = threadPriority(b);
        if (pa !== pb) return pa - pb;
        return threadRecencyMs(b) - threadRecencyMs(a);
      });
    const perRepoSlot = new Map<string, number>();
    const agents: FloorAgent[] = [];
    const gates: ApprovalGate[] = [];
    const questions: PendingQuestionRequest[] = [];
    this.gateToThread.clear();
    this.threadSlots.clear();

    let firstUserInputThreadId: string | null = null;
    activeThreads.forEach((thread) => {
      const proj = this.projects.get(thread.projectId);
      const repoKey = projectRepoName(proj);
      const slot = perRepoSlot.get(repoKey) ?? 0;
      perRepoSlot.set(repoKey, slot + 1);
      this.threadSlots.set(thread.id, slot);
      const mapped = mapT3ThreadToFloorAgent(thread, proj, slot);
      agents.push(mapped.agent);
      if (mapped.gate) {
        gates.push(mapped.gate);
        this.gateToThread.set(mapped.gate.id, thread.id);
      }
      if (mapped.question) {
        questions.push(mapped.question);
        if (!firstUserInputThreadId) firstUserInputThreadId = thread.id;
      }
    });

    this.emit({
      type: "shell_snapshot",
      agents,
      gates,
      questions,
      projects: [...this.projects.values()]
        .sort((a, b) => (a.pinnedAt ? 0 : 1) - (b.pinnedAt ? 0 : 1))
        .map((p) => ({
          id: p.id,
          title: projectRepoName(p),
          workspaceRoot: p.workspaceRoot ?? "",
          pinnedAt: p.pinnedAt ?? null,
          archivedAt: p.archivedAt ?? null,
          threadCount: threadCountByProject.get(p.id) ?? 0
        })),
      serverLabel
    });
    if (firstUserInputThreadId && !this.activeThreadId) {
      this.openThreadStream(firstUserInputThreadId);
    }
    // Re-map any scheduled tasks received before projects arrived so repo labels resolve accurately
    if (this.lastRawScheduledTasks && this.projects.size > 0) {
      const remapped = mapT3ScheduledTasksToAutomations(this.lastRawScheduledTasks.tasks, this.projects);
      this.emit({
        type: "scheduled_tasks_updated",
        tasks: remapped,
        timeZone: this.lastRawScheduledTasks.timeZone
      });
    }
  }

  private handleShellStreamItem(item: Record<string, unknown>) {
    const kind = String(item.kind ?? "");
    if (kind === "snapshot" && item.snapshot && typeof item.snapshot === "object") {
      const snap = item.snapshot as T3ShellSnapshotPayload;
      const isEnrichmentOnly = Array.isArray(item.resolvedRepositoryIdentityRoots);
      if (isEnrichmentOnly) {
        // T3 Code emits partial repository-identity enrichment snapshots with threads: []
        // right after the full snapshot and after project mutations — merge projects only!
        let changed = false;
        for (const proj of snap.projects ?? []) {
          if (!proj?.id) continue;
          const prev = this.projects.get(proj.id);
          if (
            !prev ||
            prev.title !== proj.title ||
            prev.workspaceRoot !== proj.workspaceRoot ||
            (prev.pinnedAt ?? null) !== (proj.pinnedAt ?? null) ||
            (prev.archivedAt ?? null) !== (proj.archivedAt ?? null)
          ) {
            changed = true;
          }
          this.projects.set(proj.id, { ...(prev ?? {}), ...proj });
        }
        for (const th of snap.threads ?? []) {
          if (th?.id) {
            this.threads.set(th.id, th);
            changed = true;
          }
        }
        if (changed) {
          this.rebuildAndEmitShellSnapshot();
        }
        return;
      }
      this.projects.clear();
      this.threads.clear();
      this.pinnedOpenThreadIds.clear();
      this.ephemeralOpenedThreadIds.clear();
      this.searchedThreadShells.clear();
      this.familyThreadShells.clear();
      for (const proj of snap.projects ?? []) {
        if (proj?.id) this.projects.set(proj.id, proj);
      }
      for (const th of snap.threads ?? []) {
        if (th?.id) this.threads.set(th.id, th);
      }
      this.rebuildAndEmitShellSnapshot();
    } else if (kind === "project.updated" && item.project && typeof item.project === "object") {
      const proj = item.project as T3ProjectShell;
      if (proj.id) {
        this.projects.set(proj.id, proj);
        this.rebuildAndEmitShellSnapshot();
      }
    } else if (kind === "project.removed" && typeof item.projectId === "string") {
      this.projects.delete(item.projectId);
      for (const [tid, th] of [...this.threads.entries()]) {
        if (th.projectId === item.projectId) {
          this.threads.delete(tid);
          this.threadSlots.delete(tid);
        }
      }
      this.rebuildAndEmitShellSnapshot();
    } else if (kind === "thread.patched" && typeof item.threadId === "string" && item.patch && typeof item.patch === "object") {
      const existing = this.threads.get(item.threadId);
      if (!existing) return;
      const mergedThread: T3ThreadShell = { ...existing, ...(item.patch as Partial<T3ThreadShell>), id: item.threadId };
      if ((item.location === "archive" || mergedThread.archivedAt) && !this.pinnedOpenThreadIds.has(item.threadId)) {
        this.threads.delete(item.threadId);
        this.threadSlots.delete(item.threadId);
        this.emit({ type: "agent_removed", agentId: item.threadId });
        return;
      }
      this.threads.set(item.threadId, mergedThread);
      const proj = this.projects.get(mergedThread.projectId);
      if (proj?.archivedAt && !this.pinnedOpenThreadIds.has(item.threadId)) return;
      const slot = this.threadSlots.get(item.threadId) ?? 0;
      const { agent, gate, question } = mapT3ThreadToFloorAgent(mergedThread, proj, slot);
      if (gate) this.gateToThread.set(gate.id, item.threadId);
      this.emit({
        type: "agent_upserted",
        agent,
        gate,
        clearGateForAgent: !gate,
        question,
        clearQuestionForAgent: !question
      });
    } else if (kind === "thread.updated" && item.thread && typeof item.thread === "object") {
      const th = item.thread as T3ThreadShell;
      if (!th.id) return;
      if ((item.location === "archive" || th.archivedAt) && !this.pinnedOpenThreadIds.has(th.id)) {
        this.threads.delete(th.id);
        this.threadSlots.delete(th.id);
        this.emit({ type: "agent_removed", agentId: th.id });
        return;
      }
      if (item.location !== "archive" && !th.archivedAt) {
        // Thread is now live in the server's active shell stream; no longer ephemeral
        this.ephemeralOpenedThreadIds.delete(th.id);
      }
      this.threads.set(th.id, th);
      const proj = this.projects.get(th.projectId);
      if (proj?.archivedAt && !this.pinnedOpenThreadIds.has(th.id)) return;
      const repoKey = projectRepoName(proj);
      let slot = this.threadSlots.get(th.id);
      if (slot === undefined) {
        const usedSlots = new Set<number>();
        for (const other of this.threads.values()) {
          if (other.id === th.id || other.archivedAt) continue;
          if (projectRepoName(this.projects.get(other.projectId)) === repoKey) {
            const s = this.threadSlots.get(other.id);
            if (s !== undefined) usedSlots.add(s);
          }
        }
        slot = 0;
        while (usedSlots.has(slot)) slot += 1;
        this.threadSlots.set(th.id, slot);
      }
      const { agent, gate, question } = mapT3ThreadToFloorAgent(th, proj, slot);
      if (gate) {
        this.gateToThread.set(gate.id, th.id);
      }
      this.emit({
        type: "agent_upserted",
        agent,
        gate,
        clearGateForAgent: !gate,
        question,
        clearQuestionForAgent: !question
      });
      if (th.pendingRuntimeRequest?.kind === "user_input" && !this.activeThreadId) {
        this.openThreadStream(th.id);
      }
    } else if (kind === "thread.removed" && typeof item.threadId === "string") {
      this.threads.delete(item.threadId);
      this.threadSlots.delete(item.threadId);
      this.emit({ type: "agent_removed", agentId: item.threadId });
    }
  }

  private closeCommandOutputStreams() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      for (const reqId of this.commandOutputStreams.keys()) {
        this.interruptedRequestIds.add(reqId);
        this.sendRaw(encodeRpcInterrupt(reqId));
      }
    }
    this.commandOutputStreams.clear();
    this.commandOutputByItem.clear();
    this.commandOutputBuffers.clear();
  }

  private ensureCommandOutputSubscription(threadId: string, item: T3TurnItem) {
    if (item.type !== "command_execution" || !item.id) return;
    const status = normalizeToolStatus(item.status);
    const isRunning = status === "running" || status === "pending" || status === "waiting";
    const existingReq = this.commandOutputByItem.get(item.id);
    if (!isRunning) {
      if (existingReq) {
        this.commandOutputByItem.delete(item.id);
        this.commandOutputStreams.delete(existingReq);
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.interruptedRequestIds.add(existingReq);
          this.sendRaw(encodeRpcInterrupt(existingReq));
        }
      }
      return;
    }
    if (existingReq || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const reqId = this.sendRpc("orchestration.subscribeCommandOutput", {
      threadId,
      itemId: item.id
    });
    if (reqId) {
      this.commandOutputStreams.set(reqId, { threadId, itemId: item.id });
      this.commandOutputByItem.set(item.id, reqId);
    }
  }

  private scheduleEmitHydratedThreadMirror() {
    if (typeof requestAnimationFrame !== "function") {
      this.emitHydratedThreadMirror();
      return;
    }
    if (this.threadMirrorEmitRaf !== null) return;
    this.threadMirrorEmitRaf = requestAnimationFrame(() => {
      this.threadMirrorEmitRaf = null;
      this.emitHydratedThreadMirror();
    });
  }

  private scheduleEmitWatchedMirror(threadId: string) {
    if (typeof requestAnimationFrame !== "function") {
      const entry = this.watchedStreams.get(threadId);
      if (entry?.mirror) this.emitHydratedMirror(entry.mirror);
      return;
    }
    this.dirtyWatchedThreadIds.add(threadId);
    if (this.watchedMirrorEmitRaf !== null) return;
    this.watchedMirrorEmitRaf = requestAnimationFrame(() => {
      this.watchedMirrorEmitRaf = null;
      const pending = [...this.dirtyWatchedThreadIds];
      this.dirtyWatchedThreadIds.clear();
      for (const tid of pending) {
        const entry = this.watchedStreams.get(tid);
        if (entry?.mirror) this.emitHydratedMirror(entry.mirror);
      }
    });
  }

  private openThreadStream(threadId: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.threadMirror && this.threadMirror.threadId !== threadId) {
      this.threadMirror = null;
    }
    this.closeCommandOutputStreams();
    if (this.threadMirrorEmitRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.threadMirrorEmitRaf);
      this.threadMirrorEmitRaf = null;
    }
    if (this.activeThreadStreamId) {
      this.interruptedRequestIds.add(this.activeThreadStreamId);
      this.sendRaw(encodeRpcInterrupt(this.activeThreadStreamId));
      this.activeThreadStreamId = null;
      this.activeThreadId = null;
    }
    const reqId = this.sendRpc("orchestration.subscribeThread", {
      threadId,
      acceptTextDeltas: true
    });
    if (reqId) {
      this.activeThreadStreamId = reqId;
      this.activeThreadId = threadId;
    }
    // Interrupt any duplicate watched stream for the newly active thread and restore previously active watched streams
    this.syncWatchedThreadStreams();
  }

  private emitHydratedMirror(mirror: ThreadStreamMirror | null) {
    if (!mirror) return;
    const orderedItems: T3TurnItem[] = [];
    for (const id of mirror.itemOrder) {
      const it = mirror.turnItems.get(id);
      if (it) orderedItems.push(it);
    }
    const th = this.threads.get(mirror.threadId);
    const { turns, checkpoints, questions } = mapT3ThreadProjectionToTimeline(
      mirror.threadId,
      {
        messages: [...mirror.messages.values()],
        turnItems: orderedItems,
        checkpoints: [...mirror.checkpoints.values()],
        runtimeRequests: [...mirror.runtimeRequests.values()]
      },
      {
        agentName: (th?.title?.trim() || mirror.threadId.slice(0, 12)).slice(0, 18),
        worktree: th?.branch?.trim() || "main"
      }
    );
    for (const c of checkpoints) {
      if (c.scopeId) this.checkpointScopes.set(c.id, c.scopeId);
    }
    this.emit({
      type: "thread_hydrated",
      agentId: mirror.threadId,
      turns,
      checkpoints,
      questions,
      hasMoreHistory: Boolean(mirror.hasMoreHistory)
    });
    for (const q of questions) {
      if (q.status === "pending") {
        this.emit({ type: "question_updated", request: q });
      }
    }
  }

  private emitHydratedThreadMirror() {
    if (this.threadMirrorEmitRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.threadMirrorEmitRaf);
      this.threadMirrorEmitRaf = null;
    }
    this.emitHydratedMirror(this.threadMirror);
  }

  private handleWatchedThreadStreamItem(threadId: string, item: Record<string, unknown>) {
    const entry = this.watchedStreams.get(threadId);
    if (!entry) return;
    const kind = String(item.kind ?? "");
    if (kind === "snapshot" && item.projection && typeof item.projection === "object") {
      const proj = item.projection as T3ThreadProjection;
      const messages = new Map<string, T3ThreadMessage>();
      for (const m of proj.messages ?? []) {
        if (m?.id) messages.set(m.id, m);
      }
      const turnItems = new Map<string, T3TurnItem>();
      const itemOrder: string[] = [];
      const sourceItems: T3TurnItem[] =
        Array.isArray(proj.visibleTurnItems) && proj.visibleTurnItems.length > 0
          ? [...proj.visibleTurnItems]
              .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
              .map((v) => v?.item)
              .filter((x): x is T3TurnItem => Boolean(x && typeof x.id === "string"))
          : [...(proj.turnItems ?? [])].filter((x): x is T3TurnItem => Boolean(x && typeof x.id === "string"));
      for (const it of sourceItems) {
        if (!turnItems.has(it.id)) itemOrder.push(it.id);
        turnItems.set(it.id, it);
      }
      const checkpoints = new Map<string, T3CheckpointItem>();
      for (const c of proj.checkpoints ?? []) {
        if (c?.id) checkpoints.set(c.id, c);
      }
      const runtimeRequests = new Map<string, { id?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> }>();
      for (const rr of proj.runtimeRequests ?? []) {
        const rrId = rr?.id ?? rr?.requestId;
        if (rrId) runtimeRequests.set(rrId, { ...rr, id: rrId });
      }
      entry.mirror = {
        threadId,
        messages,
        turnItems,
        itemOrder,
        checkpoints,
        runtimeRequests,
        hasMoreHistory: item.hasMoreHistory === true
      };
      this.emitHydratedMirror(entry.mirror);
      return;
    }
    if (!entry.mirror) {
      entry.mirror = {
        threadId,
        messages: new Map(),
        turnItems: new Map(),
        itemOrder: [],
        checkpoints: new Map(),
        runtimeRequests: new Map()
      };
    }
    const mirror = entry.mirror;
    if (kind === "text-delta") {
      const target = String(item.target ?? "");
      const id = typeof item.id === "string" ? item.id : "";
      const mirrorItemId = typeof item.mirrorItemId === "string" ? item.mirrorItemId : "";
      const offset = typeof item.offset === "number" ? item.offset : Number.MAX_SAFE_INTEGER;
      const chunk = typeof item.chunk === "string" ? item.chunk : "";
      const done = item.done === true;
      if (!id) return;
      if (target === "message") {
        const prevMsg = mirror.messages.get(id);
        const nextText = applyTextDeltaAtOffset(prevMsg?.text, offset, chunk);
        mirror.messages.set(id, { ...(prevMsg ?? { id, threadId, role: "assistant" }), text: nextText, streaming: !done });
        if (mirrorItemId) {
          const prevTi = mirror.turnItems.get(mirrorItemId);
          if (prevTi) {
            mirror.turnItems.set(mirrorItemId, { ...prevTi, text: applyTextDeltaAtOffset(prevTi.text, offset, chunk), streaming: !done });
          } else {
            mirror.itemOrder.push(mirrorItemId);
            mirror.turnItems.set(mirrorItemId, { id: mirrorItemId, type: "assistant_message", threadId, messageId: id, text: nextText, streaming: !done });
          }
        }
        this.scheduleEmitWatchedMirror(threadId);
      } else if (target === "turn-item") {
        const prevTi = mirror.turnItems.get(id);
        if (prevTi) {
          mirror.turnItems.set(id, { ...prevTi, text: applyTextDeltaAtOffset(prevTi.text, offset, chunk), streaming: !done });
          this.scheduleEmitWatchedMirror(threadId);
        }
      } else if (target === "plan") {
        const tiId = mirrorItemId || id;
        const prevTi = mirror.turnItems.get(tiId);
        if (prevTi) {
          mirror.turnItems.set(tiId, {
            ...prevTi,
            markdown: applyTextDeltaAtOffset(prevTi.markdown, offset, chunk),
            streaming: true
          });
          this.scheduleEmitWatchedMirror(threadId);
        }
      }
      return;
    }
    if (kind === "event" && item.event && typeof item.event === "object") {
      const ev = item.event as { type?: string; payload?: unknown };
      const evType = String(ev.type ?? "");
      if (evType === "message.updated" && ev.payload && typeof ev.payload === "object") {
        const m = ev.payload as T3ThreadMessage;
        if (m.id) {
          mirror.messages.set(m.id, m);
          this.scheduleEmitWatchedMirror(threadId);
        }
      } else if (evType === "turn-item.updated" && ev.payload && typeof ev.payload === "object") {
        const ti = ev.payload as T3TurnItem;
        if (ti.id) {
          if (!mirror.turnItems.has(ti.id)) mirror.itemOrder.push(ti.id);
          mirror.turnItems.set(ti.id, ti);
          this.scheduleEmitWatchedMirror(threadId);
        }
      } else if (evType === "plan.updated" && ev.payload && typeof ev.payload === "object") {
        const pl = ev.payload as { id?: string; markdown?: string; status?: string };
        if (pl.id) {
          for (const [k, existing] of mirror.turnItems.entries()) {
            if (existing.type === "proposed_plan" && (existing.planId === pl.id || existing.id === pl.id)) {
              mirror.turnItems.set(k, {
                ...existing,
                ...(typeof pl.markdown === "string" ? { markdown: pl.markdown } : {}),
                ...(typeof pl.status === "string" ? { status: pl.status } : {})
              });
              this.scheduleEmitWatchedMirror(threadId);
              break;
            }
          }
        }
      } else if (evType === "runtime-request.updated" && ev.payload && typeof ev.payload === "object") {
        const rr = ev.payload as { id?: string; requestId?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> };
        const rrId = rr.id ?? rr.requestId;
        if (rrId) {
          mirror.runtimeRequests.set(rrId, { ...rr, id: rrId });
          this.emitHydratedMirror(mirror);
        }
      } else if ((evType === "checkpoint.captured" || evType === "checkpoint.updated") && ev.payload && typeof ev.payload === "object") {
        const cp = ev.payload as T3CheckpointItem;
        if (cp.id) {
          mirror.checkpoints.set(cp.id, cp);
          this.emitHydratedMirror(mirror);
        }
      }
    }
  }

  private handleThreadStreamItem(threadId: string, item: Record<string, unknown>) {
    const kind = String(item.kind ?? "");
    if (kind === "snapshot" && item.projection && typeof item.projection === "object") {
      const proj = item.projection as T3ThreadProjection;
      const messages = new Map<string, T3ThreadMessage>();
      for (const m of proj.messages ?? []) {
        if (m?.id) messages.set(m.id, m);
      }
      const turnItems = new Map<string, T3TurnItem>();
      const itemOrder: string[] = [];
      const sourceItems: T3TurnItem[] =
        Array.isArray(proj.visibleTurnItems) && proj.visibleTurnItems.length > 0
          ? [...proj.visibleTurnItems]
              .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
              .map((v) => v?.item)
              .filter((x): x is T3TurnItem => Boolean(x && typeof x.id === "string"))
          : [...(proj.turnItems ?? [])].filter((x): x is T3TurnItem => Boolean(x && typeof x.id === "string"));

      for (const it of sourceItems) {
        if (!turnItems.has(it.id)) itemOrder.push(it.id);
        turnItems.set(it.id, it);
      }

      const checkpoints = new Map<string, T3CheckpointItem>();
      for (const c of proj.checkpoints ?? []) {
        if (c?.id) checkpoints.set(c.id, c);
      }
      const runtimeRequests = new Map<string, { id?: string; requestId?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> }>();
      for (const rr of proj.runtimeRequests ?? []) {
        const rrId = rr?.id ?? rr?.requestId;
        if (rrId) runtimeRequests.set(rrId, { ...rr, id: rrId });
      }
      // Preserve in-flight optimistic question answers/dismissals across fresh thread snapshots
      for (const pending of this.pendingQuestionCommands.values()) {
        if (pending.threadId !== threadId) continue;
        const fresh = runtimeRequests.get(pending.requestId);
        if (!fresh || !fresh.status || fresh.status === "pending") {
          pending.prev = fresh ? { ...fresh } : undefined;
          runtimeRequests.set(pending.requestId, {
            ...(fresh ?? { id: pending.requestId, kind: "user_input" }),
            id: pending.requestId,
            kind: "user_input",
            status: pending.optimisticStatus,
            ...(pending.optimisticAnswers ? { answers: pending.optimisticAnswers } : {})
          });
        }
      }

      this.threadMirror = {
        threadId,
        messages,
        turnItems,
        itemOrder,
        checkpoints,
        runtimeRequests,
        hasMoreHistory: item.hasMoreHistory === true
      };
      for (const it of turnItems.values()) {
        this.ensureCommandOutputSubscription(threadId, it);
      }
      this.emitHydratedThreadMirror();
      return;
    }

    if (kind === "text-delta") {
      if (!this.threadMirror || this.threadMirror.threadId !== threadId) {
        return;
      }
      const target = String(item.target ?? "");
      const id = typeof item.id === "string" ? item.id : "";
      const mirrorItemId = typeof item.mirrorItemId === "string" ? item.mirrorItemId : "";
      const offset = typeof item.offset === "number" ? item.offset : Number.MAX_SAFE_INTEGER;
      const chunk = typeof item.chunk === "string" ? item.chunk : "";
      const done = item.done === true;
      if (!id) return;
      let changed = false;

      if (target === "message") {
        const prevMsg = this.threadMirror.messages.get(id);
        const nextText = applyTextDeltaAtOffset(prevMsg?.text, offset, chunk);
        this.threadMirror.messages.set(id, {
          ...(prevMsg ?? { id, threadId, role: "assistant" }),
          text: nextText,
          streaming: !done,
          updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : prevMsg?.updatedAt
        });
        changed = true;
        if (mirrorItemId) {
          const prevTi = this.threadMirror.turnItems.get(mirrorItemId);
          if (prevTi) {
            this.threadMirror.turnItems.set(mirrorItemId, {
              ...prevTi,
              text: applyTextDeltaAtOffset(prevTi.text, offset, chunk),
              streaming: !done
            });
          } else {
            this.threadMirror.itemOrder.push(mirrorItemId);
            this.threadMirror.turnItems.set(mirrorItemId, {
              id: mirrorItemId,
              type: "assistant_message",
              threadId,
              messageId: id,
              text: nextText,
              streaming: !done
            });
          }
        }
      } else if (target === "turn-item") {
        const prevTi = this.threadMirror.turnItems.get(id);
        if (prevTi) {
          this.threadMirror.turnItems.set(id, {
            ...prevTi,
            text: applyTextDeltaAtOffset(prevTi.text, offset, chunk),
            streaming: !done
          });
          changed = true;
        }
      } else if (target === "plan") {
        const tiId = mirrorItemId || id;
        const prevTi = this.threadMirror.turnItems.get(tiId);
        if (prevTi) {
          this.threadMirror.turnItems.set(tiId, {
            ...prevTi,
            markdown: applyTextDeltaAtOffset(prevTi.markdown, offset, chunk),
            streaming: true
          });
          changed = true;
        }
      }

      if (changed) {
        this.scheduleEmitHydratedThreadMirror();
      }
      return;
    }

    if (kind === "event" && item.event && typeof item.event === "object") {
      const ev = item.event as { type?: string; payload?: unknown };
      const evType = String(ev.type ?? "");
      if (!this.threadMirror || this.threadMirror.threadId !== threadId) {
        this.threadMirror = {
          threadId,
          messages: new Map(),
          turnItems: new Map(),
          itemOrder: [],
          checkpoints: new Map(),
          runtimeRequests: new Map()
        };
      }
      if (evType === "message.updated" && ev.payload && typeof ev.payload === "object") {
        const msg = ev.payload as T3ThreadMessage;
        if (msg.id) {
          this.threadMirror.messages.set(msg.id, msg);
          this.scheduleEmitHydratedThreadMirror();
        }
      } else if (evType === "turn-item.updated" && ev.payload && typeof ev.payload === "object") {
        const rawTi = ev.payload as T3TurnItem;
        if (rawTi.id) {
          const bufferedOut = this.commandOutputBuffers.get(rawTi.id);
          const ti: T3TurnItem =
            rawTi.type === "command_execution" && (!rawTi.output || !String(rawTi.output).trim()) && bufferedOut
              ? { ...rawTi, output: bufferedOut }
              : rawTi;
          if (!this.threadMirror.turnItems.has(ti.id)) {
            this.threadMirror.itemOrder.push(ti.id);
          }
          this.threadMirror.turnItems.set(ti.id, ti);
          this.ensureCommandOutputSubscription(threadId, ti);
          this.scheduleEmitHydratedThreadMirror();
        }
      } else if (evType === "plan.updated" && ev.payload && typeof ev.payload === "object") {
        const pl = ev.payload as { id?: string; markdown?: string; status?: string };
        if (pl.id) {
          for (const [k, existing] of this.threadMirror.turnItems.entries()) {
            if (existing.type === "proposed_plan" && (existing.planId === pl.id || existing.id === pl.id)) {
              this.threadMirror.turnItems.set(k, {
                ...existing,
                ...(typeof pl.markdown === "string" ? { markdown: pl.markdown } : {}),
                ...(typeof pl.status === "string" ? { status: pl.status } : {})
              });
              this.scheduleEmitHydratedThreadMirror();
              break;
            }
          }
        }
      } else if (evType === "runtime-request.updated" && ev.payload && typeof ev.payload === "object") {
        const rr = ev.payload as { id?: string; requestId?: string; kind?: string; status?: string; answers?: Record<string, string | string[]> };
        const rrId = rr.id ?? rr.requestId;
        if (rrId) {
          this.threadMirror.runtimeRequests.set(rrId, { ...rr, id: rrId });
          this.emitHydratedThreadMirror();
        }
      } else if (evType === "checkpoint.captured" && ev.payload && typeof ev.payload === "object") {
        const cp = ev.payload as T3CheckpointItem;
        if (cp.id) {
          this.threadMirror.checkpoints.set(cp.id, cp);
          this.emitHydratedThreadMirror();
        }
      }
    }
  }

  private handleCommandOutputStreamItem(threadId: string, itemId: string, val: unknown) {
    if (!val || typeof val !== "object") return;
    const chunk = val as { kind?: string; text?: string; truncated?: boolean; running?: boolean };
    const text = typeof chunk.text === "string" ? chunk.text : "";
    const prev = this.commandOutputBuffers.get(itemId) ?? "";
    let next = chunk.kind === "replace" ? text : `${prev}${text}`;
    if (next.length > 48000) {
      next = next.slice(-48000);
    }
    this.commandOutputBuffers.set(itemId, next);
    if (this.threadMirror && this.threadMirror.threadId === threadId) {
      const existing = this.threadMirror.turnItems.get(itemId);
      if (existing) {
        this.threadMirror.turnItems.set(itemId, {
          ...existing,
          output: next,
          outputOmitted: false
        });
        this.scheduleEmitHydratedThreadMirror();
      }
    }
    if (chunk.running === false) {
      const reqId = this.commandOutputByItem.get(itemId);
      if (reqId) {
        this.commandOutputByItem.delete(itemId);
        this.commandOutputStreams.delete(reqId);
      }
    }
  }

  private handleGitActionStreamItem(agentId: string, item: Record<string, unknown>) {
    const kind = String(item.kind ?? "");
    if (kind === "phase_started" && typeof item.label === "string") {
      this.emit({ type: "toast", message: `[git] ${item.label}` });
    } else if (kind === "action_finished") {
      const res = (item.result && typeof item.result === "object" ? item.result : {}) as {
        pr?: { url?: string; number?: number };
        commit?: { subject?: string; status?: string };
        push?: { branch?: string; status?: string };
        action?: string;
      };
      if (res.pr?.url) {
        this.emit({ type: "toast", message: `[ok] PR #${res.pr.number ?? ""} opened: ${res.pr.url}`.trim() });
      } else if (res.push?.status === "pushed") {
        this.emit({ type: "toast", message: `[ok] committed & pushed ${res.push.branch ?? ""}`.trim() });
      } else {
        this.emit({ type: "toast", message: `[ok] git ${res.action ?? "action"} finished` });
      }
      this.requestDiffPreview(agentId);
    } else if (kind === "action_failed") {
      const msg = typeof item.message === "string" ? item.message : "git action failed";
      this.emit({ type: "toast", message: `[!] git failed: ${msg}` });
    }
  }

  private handleTerminalStreamItem(threadId: string, item: unknown) {
    if (typeof item === "string") {
      this.emit({ type: "pty_chunk", agentId: threadId, chunk: item });
      return;
    }
    if (!item || typeof item !== "object") return;
    const ev = item as Record<string, unknown>;
    const chunk =
      typeof ev.data === "string"
        ? ev.data
        : typeof ev.output === "string"
          ? ev.output
          : typeof ev.chunk === "string"
            ? ev.chunk
            : typeof ev.snapshot === "string"
              ? ev.snapshot
              : null;
    if (chunk) {
      this.emit({ type: "pty_chunk", agentId: threadId, chunk });
    }
  }

  private handleEffectRpcFrame(msg: Record<string, unknown>) {
    const tag = String(msg._tag ?? "");
    if (tag === "Ping") {
      this.sendRaw({ _tag: "Pong" });
      return;
    }
    if (tag === "Chunk") {
      const requestId = String(msg.requestId ?? "");
      if (requestId) {
        // Ack stream chunk immediately so Effect-RPC server keeps streaming without backpressure stall
        this.sendRaw(encodeRpcAck(requestId));
      }
      const values = Array.isArray(msg.values) ? msg.values : [];
      if (requestId === this.shellStreamId) {
        for (const val of values) {
          if (val && typeof val === "object") {
            this.handleShellStreamItem(val as Record<string, unknown>);
          }
        }
      } else if (requestId === this.scheduledTasksStreamId) {
        for (const val of values) {
          if (val && typeof val === "object") {
            const snap = val as { tasks?: T3ScheduledTaskRecord[]; timeZone?: string };
            if (Array.isArray(snap.tasks)) {
              this.lastRawScheduledTasks = { tasks: snap.tasks, timeZone: snap.timeZone };
              const mapped = mapT3ScheduledTasksToAutomations(snap.tasks, this.projects);
              this.emit({ type: "scheduled_tasks_updated", tasks: mapped, timeZone: snap.timeZone });
            }
          }
        }
      } else if (requestId === this.activeThreadStreamId && this.activeThreadId) {
        const tid = this.activeThreadId;
        for (const val of values) {
          if (val && typeof val === "object") {
            this.handleThreadStreamItem(tid, val as Record<string, unknown>);
          }
        }
      } else if (this.watchedStreamByReqId.has(requestId)) {
        const watchedTid = this.watchedStreamByReqId.get(requestId)!;
        for (const val of values) {
          if (val && typeof val === "object") {
            this.handleWatchedThreadStreamItem(watchedTid, val as Record<string, unknown>);
          }
        }
      } else if (this.gitActionStreams.has(requestId)) {
        const aid = this.gitActionStreams.get(requestId)!;
        for (const val of values) {
          if (val && typeof val === "object") {
            this.handleGitActionStreamItem(aid, val as Record<string, unknown>);
          }
        }
      } else if (this.commandOutputStreams.has(requestId)) {
        const meta = this.commandOutputStreams.get(requestId)!;
        for (const val of values) {
          this.handleCommandOutputStreamItem(meta.threadId, meta.itemId, val);
        }
      } else if (this.terminalStreams.has(requestId)) {
        const tid = this.terminalStreams.get(requestId)!;
        for (const val of values) {
          this.handleTerminalStreamItem(tid, val);
        }
      }
      return;
    }
    if (tag === "Exit") {
      const requestId = String(msg.requestId ?? "");
      const rpcTag = this.pendingTags.get(requestId);
      this.pendingTags.delete(requestId);
      const diffAgentId = this.pendingDiffRequests.get(requestId);
      this.pendingDiffRequests.delete(requestId);
      const searchResolve = this.pendingSearchRequests.get(requestId);
      this.pendingSearchRequests.delete(requestId);
      const pendingProjCreate = this.pendingProjectCreates.get(requestId);
      this.pendingProjectCreates.delete(requestId);
      const pendingProjMut = this.pendingProjectMutations.get(requestId);
      this.pendingProjectMutations.delete(requestId);
      const pendingThreadMut = this.pendingThreadMutations.get(requestId);
      this.pendingThreadMutations.delete(requestId);
      const browseResolve = this.pendingBrowseRequests.get(requestId);
      this.pendingBrowseRequests.delete(requestId);
      const threadSearchResolve = this.pendingThreadSearchRequests.get(requestId);
      this.pendingThreadSearchRequests.delete(requestId);
      const turnDiffPending = this.pendingTurnDiffRequests.get(requestId);
      this.pendingTurnDiffRequests.delete(requestId);
      const threadFamilyPending = this.pendingThreadFamilyRequests.get(requestId);
      this.pendingThreadFamilyRequests.delete(requestId);
      const turnItemPending = this.pendingTurnItemRequests.get(requestId);
      this.pendingTurnItemRequests.delete(requestId);
      const historyPending = this.pendingHistoryLoadRequests.get(requestId);
      this.pendingHistoryLoadRequests.delete(requestId);
      const vcsStatusResolve = this.pendingVcsStatusRequests.get(requestId);
      this.pendingVcsStatusRequests.delete(requestId);
      const vcsRefsResolve = this.pendingVcsRefsRequests.get(requestId);
      this.pendingVcsRefsRequests.delete(requestId);
      const vcsActionPending = this.pendingVcsActionRequests.get(requestId);
      this.pendingVcsActionRequests.delete(requestId);
      const previewListResolve = this.pendingPreviewListRequests.get(requestId);
      this.pendingPreviewListRequests.delete(requestId);
      const previewSessionResolve = this.pendingPreviewSessionRequests.get(requestId);
      this.pendingPreviewSessionRequests.delete(requestId);
      const previewCloseResolve = this.pendingPreviewCloseRequests.get(requestId);
      this.pendingPreviewCloseRequests.delete(requestId);
      const watchedExitedTid = this.watchedStreamByReqId.get(requestId);
      if (watchedExitedTid) {
        this.watchedStreamByReqId.delete(requestId);
        const cur = this.watchedStreams.get(watchedExitedTid);
        if (cur?.reqId === requestId) this.watchedStreams.delete(watchedExitedTid);
      }
      const cmdStreamMeta = this.commandOutputStreams.get(requestId);
      if (cmdStreamMeta) {
        this.commandOutputStreams.delete(requestId);
        if (this.commandOutputByItem.get(cmdStreamMeta.itemId) === requestId) {
          this.commandOutputByItem.delete(cmdStreamMeta.itemId);
        }
      }
      const pendingThreadCreate = this.pendingThreadCreates.get(requestId);
      this.pendingThreadCreates.delete(requestId);
      const pendingQCmd = this.pendingQuestionCommands.get(requestId);
      this.pendingQuestionCommands.delete(requestId);
      this.gitActionStreams.delete(requestId);
      const wasClientInterrupted = this.interruptedRequestIds.delete(requestId);
      const exitedTerminalAgentId = this.terminalStreams.get(requestId);
      if (exitedTerminalAgentId) {
        this.terminalStreams.delete(requestId);
        this.attachedThreadIds.delete(exitedTerminalAgentId);
      }
      const exit = msg.exit as Record<string, unknown> | undefined;
      if (exit?._tag === "Success") {
        const value = exit.value;
        if (pendingThreadCreate) {
          this.emit({ type: "toast", message: `[ok] spawned "${pendingThreadCreate.title}" on ${pendingThreadCreate.repo}` });
          if (pendingThreadCreate.initialMessage?.trim()) {
            void this.sendTurn(pendingThreadCreate.threadId, pendingThreadCreate.initialMessage.trim()).then(
              (ok) => pendingThreadCreate.resolve(ok),
              () => pendingThreadCreate.resolve(false)
            );
          } else {
            pendingThreadCreate.resolve(true);
          }
        }
        if (rpcTag === "review.getDiffPreview" && diffAgentId && value && typeof value === "object") {
          const diff = mapT3DiffPreviewToSnapshot(diffAgentId, value as T3DiffPreviewResponse);
          this.emit({ type: "diff_loaded", diff });
        } else if (rpcTag === "vcs.removeWorktree") {
          this.emit({ type: "toast", message: "[ok] worktree removed on t3code server" });
        } else if (rpcTag === "server.getUsageSummary" && value && typeof value === "object") {
          const quotas = mapUsageSummaryToQuotas(value as T3UsageSummaryPayload);
          if (quotas.length > 0) {
            this.emit({ type: "usage_updated", quotas });
          }
        } else if (rpcTag === "tools.list" && value && typeof value === "object") {
          const tools = mapT3ToolsListToInventory(value as Record<string, unknown>);
          this.emit({ type: "tools_loaded", tools });
        } else if (rpcTag === "scheduledTasks.runNow") {
          this.emit({ type: "toast", message: "[ok] scheduled task triggered on t3code server" });
        } else if (rpcTag === "scheduledTasks.upsert") {
          this.emit({ type: "toast", message: "[ok] saved scheduled task on t3code server" });
        } else if (rpcTag === "scheduledTasks.delete") {
          this.emit({ type: "toast", message: "[ok] deleted scheduled task on t3code server" });
        } else if (rpcTag === "projects.mutate" && pendingProjCreate) {
          const returned = (value && typeof value === "object" ? value : {}) as Partial<T3ProjectShell>;
          const createdProject: T3ProjectShell = {
            ...returned,
            id: typeof returned.id === "string" && returned.id ? returned.id : pendingProjCreate.fallbackId,
            title: typeof returned.title === "string" && returned.title ? returned.title : pendingProjCreate.title,
            workspaceRoot:
              typeof returned.workspaceRoot === "string" && returned.workspaceRoot
                ? returned.workspaceRoot
                : pendingProjCreate.workspaceRoot,
            archivedAt: returned.archivedAt ?? null
          };
          this.projects.set(createdProject.id, createdProject);
          this.rebuildAndEmitShellSnapshot();
          this.emit({ type: "toast", message: `[ok] added workspace project "${projectRepoName(createdProject)}"` });
          pendingProjCreate.resolve(createdProject.id);
        } else if (rpcTag === "projects.mutate" && pendingProjMut) {
          if (pendingProjMut.kind === "delete") {
            this.projects.delete(pendingProjMut.projectId);
            for (const [tid, th] of [...this.threads.entries()]) {
              if (th.projectId === pendingProjMut.projectId) {
                this.threads.delete(tid);
                this.threadSlots.delete(tid);
                this.pinnedOpenThreadIds.delete(tid);
                this.ephemeralOpenedThreadIds.delete(tid);
              }
            }
            for (const [tid, th] of [...this.familyThreadShells.entries()]) {
              if (th.projectId === pendingProjMut.projectId) this.familyThreadShells.delete(tid);
            }
            for (const [tid, th] of [...this.searchedThreadShells.entries()]) {
              if (th.projectId === pendingProjMut.projectId) this.searchedThreadShells.delete(tid);
            }
            this.rebuildAndEmitShellSnapshot();
            this.emit({ type: "toast", message: `[ok] deleted floor "${pendingProjMut.title}" from T3 Code` });
          } else {
            const returned = (value && typeof value === "object" ? value : {}) as Partial<T3ProjectShell>;
            const prev = this.projects.get(pendingProjMut.projectId);
            if (prev || returned.id) {
              const nextProj: T3ProjectShell = {
                ...(prev ?? { id: pendingProjMut.projectId, title: pendingProjMut.title }),
                ...returned,
                id: pendingProjMut.projectId,
                ...(pendingProjMut.kind === "archive"
                  ? { archivedAt: returned.archivedAt ?? new Date().toISOString() }
                  : pendingProjMut.kind === "restore"
                    ? { archivedAt: null }
                    : pendingProjMut.kind === "pin"
                      ? { pinnedAt: returned.pinnedAt ?? new Date().toISOString() }
                      : pendingProjMut.kind === "unpin"
                        ? { pinnedAt: null }
                        : {})
              };
              this.projects.set(nextProj.id, nextProj);
            }
            this.rebuildAndEmitShellSnapshot();
            this.emit({
              type: "toast",
              message:
                pendingProjMut.kind === "archive"
                  ? `[ok] archived floor "${pendingProjMut.title}" (threads & files kept)`
                  : pendingProjMut.kind === "restore"
                    ? `[ok] restored floor "${pendingProjMut.title}"`
                    : pendingProjMut.kind === "pin"
                      ? `[ok] pinned floor "${pendingProjMut.title}" to top`
                      : `[ok] unpinned floor "${pendingProjMut.title}"`
            });
          }
          pendingProjMut.resolve(true);
        } else if (pendingThreadMut) {
          const cur =
            this.threads.get(pendingThreadMut.threadId) ??
            this.searchedThreadShells.get(pendingThreadMut.threadId) ??
            this.familyThreadShells.get(pendingThreadMut.threadId);
          if (pendingThreadMut.kind === "delete" || pendingThreadMut.kind === "archive") {
            this.pinnedOpenThreadIds.delete(pendingThreadMut.threadId);
            this.ephemeralOpenedThreadIds.delete(pendingThreadMut.threadId);
            this.threads.delete(pendingThreadMut.threadId);
            this.threadSlots.delete(pendingThreadMut.threadId);
            if (pendingThreadMut.kind === "delete") {
              this.familyThreadShells.delete(pendingThreadMut.threadId);
              this.searchedThreadShells.delete(pendingThreadMut.threadId);
            }
            this.emit({ type: "agent_removed", agentId: pendingThreadMut.threadId });
          } else if (cur) {
            if (pendingThreadMut.kind === "unarchive") {
              this.ephemeralOpenedThreadIds.delete(cur.id);
              if (!this.projects.get(cur.projectId)?.archivedAt) {
                this.pinnedOpenThreadIds.delete(cur.id);
              }
            }
            const next: T3ThreadShell = {
              ...cur,
              ...(pendingThreadMut.kind === "pin"
                ? { pinnedAt: new Date().toISOString() }
                : pendingThreadMut.kind === "unpin"
                  ? { pinnedAt: null }
                  : pendingThreadMut.kind === "rename" && pendingThreadMut.title
                    ? { title: pendingThreadMut.title }
                    : pendingThreadMut.kind === "settle"
                      ? { status: "settled", activityRunStatus: null }
                      : pendingThreadMut.kind === "unsettle"
                        ? { status: "idle", activityRunStatus: null, snoozedUntil: null }
                        : pendingThreadMut.kind === "unarchive"
                          ? { archivedAt: null }
                          : {})
            };
            this.threads.set(cur.id, next);
            this.rebuildAndEmitShellSnapshot();
          }
          const labels: Record<typeof pendingThreadMut.kind, string> = {
            settle: "[ok] settled thread",
            unsettle: "[ok] unsettled thread",
            archive: "[ok] archived thread",
            unarchive: "[ok] restored thread",
            pin: "[ok] pinned thread to top",
            unpin: "[ok] unpinned thread",
            rename: `[ok] renamed thread -> "${pendingThreadMut.title ?? ""}"`,
            delete: "[ok] deleted thread from T3 Code"
          };
          this.emit({ type: "toast", message: labels[pendingThreadMut.kind] });
          pendingThreadMut.resolve(true);
        } else if (rpcTag === "filesystem.browse" && browseResolve) {
          const v = (value && typeof value === "object" ? value : {}) as {
            parentPath?: string;
            entries?: Array<{ name?: string; fullPath?: string }>;
          };
          browseResolve({
            parentPath: typeof v.parentPath === "string" ? v.parentPath : "",
            entries: Array.isArray(v.entries)
              ? v.entries
                  .filter((e) => e && typeof e.fullPath === "string")
                  .map((e) => ({ name: String(e.name ?? e.fullPath), fullPath: String(e.fullPath) }))
              : []
          });
        } else if (rpcTag === "orchestration.searchThreads" && threadSearchResolve) {
          const v = (value && typeof value === "object" ? value : {}) as {
            matches?: Array<{
              threadId?: string;
              projectId?: string;
              source?: string;
              snippet?: string;
              messageCreatedAt?: string | null;
            }>;
            threads?: T3ThreadShell[];
          };
          const byId = new Map<string, T3ThreadShell>();
          for (const th of v.threads ?? []) {
            if (th?.id) {
              byId.set(th.id, th);
              if (this.searchedThreadShells.has(th.id)) this.searchedThreadShells.delete(th.id);
              this.searchedThreadShells.set(th.id, th);
              if (this.searchedThreadShells.size > 100) {
                const oldest = this.searchedThreadShells.keys().next().value;
                if (oldest !== undefined) this.searchedThreadShells.delete(oldest);
              }
            }
          }
          const hits: ThreadSearchHit[] = [];
          const seen = new Set<string>();
          for (const m of v.matches ?? []) {
            if (!m?.threadId || seen.has(m.threadId)) continue;
            seen.add(m.threadId);
            const th = byId.get(m.threadId) ?? this.threads.get(m.threadId);
            const proj = this.projects.get(m.projectId ?? th?.projectId ?? "");
            hits.push({
              threadId: m.threadId,
              projectId: m.projectId ?? th?.projectId ?? "",
              repo: projectRepoName(proj),
              title: th?.title?.trim() || m.threadId.slice(0, 14),
              snippet: String(m.snippet ?? "").trim(),
              source: m.source,
              createdAt: m.messageCreatedAt ?? th?.updatedAt ?? null
            });
          }
          threadSearchResolve(hits);
        } else if (rpcTag === "orchestration.getTurnDiff" && turnDiffPending) {
          const v = (value && typeof value === "object" ? value : {}) as {
            diff?: string;
            repositories?: Array<{ name?: string; relativePath?: string; diff?: string }>;
          };
          const combinedDiff =
            typeof v.diff === "string" && v.diff.trim()
              ? v.diff
              : (v.repositories ?? [])
                  .map((r) => r.diff ?? "")
                  .filter(Boolean)
                  .join("\n");
          turnDiffPending.resolve({
            threadId: turnDiffPending.threadId,
            fromTurnCount: turnDiffPending.fromTurnCount,
            toTurnCount: turnDiffPending.toTurnCount,
            files: combinedDiff ? parseUnifiedDiffFiles(combinedDiff, "commit") : [],
            rawDiff: combinedDiff
          });
        } else if (rpcTag === "orchestration.getThreadFamily" && threadFamilyPending) {
          const v = (value && typeof value === "object" ? value : {}) as {
            threads?: T3ThreadShell[];
          };
          const rawThreads = Array.isArray(v.threads) ? v.threads : [];
          const nodes: ThreadFamilyNode[] = [];
          for (const th of rawThreads) {
            if (!th?.id) continue;
            if (this.familyThreadShells.has(th.id)) this.familyThreadShells.delete(th.id);
            this.familyThreadShells.set(th.id, th);
            if (this.familyThreadShells.size > 200) {
              const oldest = this.familyThreadShells.keys().next().value;
              if (oldest !== undefined) this.familyThreadShells.delete(oldest);
            }
            const proj = this.projects.get(th.projectId);
            nodes.push(mapT3ThreadToFamilyNode(th, proj, this.threads.has(th.id)));
          }
          threadFamilyPending.resolve(buildThreadFamilyTree(threadFamilyPending.threadId, nodes));
        } else if (rpcTag === "orchestration.getTurnItem" && turnItemPending) {
          const v = (value && typeof value === "object" ? value : {}) as { item?: T3TurnItem | null };
          const fullItem = v.item;
          if (fullItem?.id && this.threadMirror && this.threadMirror.threadId === turnItemPending.threadId) {
            if (!this.threadMirror.turnItems.has(fullItem.id)) {
              this.threadMirror.itemOrder.push(fullItem.id);
            }
            this.threadMirror.turnItems.set(fullItem.id, fullItem);
            this.emitHydratedThreadMirror();
            turnItemPending.resolve(true);
          } else {
            turnItemPending.resolve(false);
          }
        } else if (rpcTag === "orchestration.getThreadProjection" && historyPending) {
          if (value && typeof value === "object") {
            const proj = value as T3ThreadProjection;
            this.handleThreadStreamItem(historyPending.threadId, {
              kind: "snapshot",
              projection: proj,
              hasMoreHistory: false
            });
            historyPending.resolve(true);
          } else {
            historyPending.resolve(false);
          }
        } else if (rpcTag === "vcs.refreshStatus" && vcsStatusResolve) {
          const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
          const prRaw = v.pr && typeof v.pr === "object" ? (v.pr as Record<string, unknown>) : null;
          vcsStatusResolve({
            branch:
              typeof v.branch === "string"
                ? v.branch
                : typeof v.refName === "string"
                  ? v.refName
                  : null,
            ahead: typeof v.ahead === "number" ? v.ahead : 0,
            behind: typeof v.behind === "number" ? v.behind : 0,
            hasWorkingTreeChanges: Boolean(v.hasWorkingTreeChanges ?? v.dirty),
            pr: prRaw
              ? {
                  number: typeof prRaw.number === "number" ? prRaw.number : undefined,
                  title: typeof prRaw.title === "string" ? prRaw.title : undefined,
                  state: typeof prRaw.state === "string" ? prRaw.state : undefined,
                  url: typeof prRaw.url === "string" ? prRaw.url : undefined
                }
              : null
          });
        } else if (rpcTag === "vcs.listRefs" && vcsRefsResolve) {
          const v = (value && typeof value === "object" ? value : {}) as {
            refs?: Array<{ name?: string; current?: boolean; isCurrent?: boolean; isDefault?: boolean; remote?: string }>;
          };
          const refs: VcsBranchRef[] = [];
          const seen = new Set<string>();
          for (const r of v.refs ?? []) {
            const name = typeof r?.name === "string" ? r.name.trim() : "";
            if (!name || seen.has(name)) continue;
            seen.add(name);
            refs.push({
              name,
              current: Boolean(r.current ?? r.isCurrent),
              isDefault: Boolean(r.isDefault),
              remote: typeof r.remote === "string" ? r.remote : undefined
            });
          }
          vcsRefsResolve(refs);
        } else if (vcsActionPending) {
          this.emit({ type: "toast", message: `[ok] ${vcsActionPending.label}` });
          this.requestDiffPreview(vcsActionPending.agentId);
          vcsActionPending.resolve(true);
        } else if (rpcTag === "projects.searchEntries" && searchResolve) {
          const entries = Array.isArray((value as { entries?: unknown[] })?.entries)
            ? ((value as { entries: Array<{ path?: string; kind?: string; ignored?: boolean }> }).entries)
                .filter((e) => e && typeof e.path === "string")
                .map((e) => ({
                  path: String(e.path),
                  kind: (e.kind === "directory" ? "directory" : "file") as "file" | "directory",
                  ignored: Boolean(e.ignored)
                }))
            : [];
          searchResolve(entries);
        } else if (rpcTag === "preview.list" && previewListResolve) {
          const rawList = Array.isArray((value as { sessions?: unknown[] })?.sessions)
            ? (value as { sessions: unknown[] }).sessions
            : [];
          const sessions = rawList.map(mapT3PreviewSnapshot).filter((s): s is PreviewSession => Boolean(s));
          previewListResolve(sessions);
        } else if ((rpcTag === "preview.open" || rpcTag === "preview.resize" || rpcTag === "preview.adjust") && previewSessionResolve) {
          previewSessionResolve(mapT3PreviewSnapshot(value));
        } else if (rpcTag === "preview.close" && previewCloseResolve) {
          previewCloseResolve(true);
        } else if (rpcTag === "server.getConfig" && value && typeof value === "object") {
          const cfg = value as Record<string, unknown>;
          if (typeof cfg.hostname === "string" && cfg.hostname) {
            this.emit({ type: "status", status: "connected", detail: `${cfg.hostname} (${this.lastUrl})` });
          }
          const { providers, models } = mapServerConfigToCatalog(cfg);
          this.liveCatalog = { providers, models };
          this.emit({ type: "catalog_updated", providers, models });
        }
      } else if (exit?._tag === "Failure" && rpcTag) {
        if (searchResolve) searchResolve([]);
        if (pendingProjCreate) pendingProjCreate.resolve(null);
        if (pendingProjMut) pendingProjMut.resolve(false);
        if (pendingThreadMut) pendingThreadMut.resolve(false);
        if (browseResolve) browseResolve(null);
        if (threadSearchResolve) threadSearchResolve([]);
        if (turnDiffPending) turnDiffPending.resolve(null);
        if (threadFamilyPending) threadFamilyPending.resolve(null);
        if (turnItemPending) turnItemPending.resolve(false);
        if (historyPending) historyPending.resolve(false);
        if (vcsStatusResolve) vcsStatusResolve(null);
        if (vcsRefsResolve) vcsRefsResolve([]);
        if (vcsActionPending) vcsActionPending.resolve(false);
        if (previewListResolve) previewListResolve([]);
        if (previewSessionResolve) previewSessionResolve(null);
        if (previewCloseResolve) previewCloseResolve(false);
        if (pendingThreadCreate) pendingThreadCreate.resolve(false);
        if (wasClientInterrupted) {
          return;
        }
        const serverInterrupt = isRpcInterruptExit(exit);
        if (pendingQCmd) {
          if (this.threadMirror && this.threadMirror.threadId === pendingQCmd.threadId) {
            if (pendingQCmd.prev) {
              this.threadMirror.runtimeRequests.set(pendingQCmd.requestId, pendingQCmd.prev);
            } else {
              this.threadMirror.runtimeRequests.delete(pendingQCmd.requestId);
            }
            this.emitHydratedThreadMirror();
          } else {
            const th = this.threads.get(pendingQCmd.threadId);
            const proj = th ? this.projects.get(th.projectId) : undefined;
            if (th) {
              const { question } = mapT3ThreadToFloorAgent(th, proj, this.threadSlots.get(th.id) ?? 0);
              if (question && question.id === pendingQCmd.requestId) {
                this.emit({ type: "question_updated", request: question });
              }
            }
          }
        }
        if (rpcTag === "review.getDiffPreview" && diffAgentId) {
          this.emit({
            type: "diff_loaded",
            diff: { agentId: diffAgentId, generatedAt: new Date().toISOString(), files: [] }
          });
        }
        if (serverInterrupt) {
          return;
        }
        const detail = extractRpcFailureMessage(exit);
        if (typeof console !== "undefined" && typeof console.warn === "function") {
          console.warn(`[stage-floor:rpc] ${rpcTag} failed:`, detail, exit);
        }
        this.emit({ type: "toast", message: `[!] ${rpcTag}: ${detail}` });
      }
      return;
    }
    if (tag === "Defect") {
      this.emit({ type: "toast", message: "[!] t3code server reported a protocol defect" });
    }
  }

  private handleIncoming(raw: unknown) {
    if (typeof raw !== "string") return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      // Effect-RPC servers may send either a single frame or an array batch of frames
      const frames = Array.isArray(parsed) ? parsed : [parsed];
      for (const f of frames) {
        if (!f || typeof f !== "object") continue;
        const msg = f as Record<string, unknown>;
        if (typeof msg._tag === "string") {
          this.handleEffectRpcFrame(msg);
          continue;
        }
        // Lightweight bridge/relay JSON fallback
        const kind = String(msg.type ?? msg.method ?? "");
        const threadId = typeof msg.threadId === "string" && msg.threadId.trim() ? msg.threadId.trim() : null;
        if (kind.includes("terminal") && typeof msg.data === "string" && threadId) {
          this.emit({ type: "pty_chunk", agentId: threadId, chunk: msg.data });
        } else if (kind.includes("approval") && typeof msg.command === "string" && threadId) {
          const gateId = String(msg.approvalId ?? msg.id ?? `gate-${Date.now()}`);
          this.gateToThread.set(gateId, threadId);
          this.emit({
            type: "gate_added",
            gate: {
              id: gateId,
              agentId: threadId,
              agentName: String(msg.agentName ?? threadId),
              worktree: String(msg.worktree ?? "main"),
              title: String(msg.title ?? "Command approval required"),
              command: msg.command,
              scope: String(msg.scope ?? "TerminalOperateScope"),
              age: "just now",
              status: "pending"
            }
          });
        } else if (kind.includes("thread") && typeof msg.summary === "string" && threadId) {
          this.emit({
            type: "agent_bubble",
            agentId: threadId,
            bubble: msg.summary.slice(0, 28),
            state: "typing"
          });
        }
      }
    } catch {
      // Ignore non-JSON keepalive frames
    }
  }

  subscribeThread(agentId: string): void {
    if (!agentId) {
      this.unsubscribeThread();
      return;
    }
    this.desiredThreadId = agentId;
    if (this.activeThreadId === agentId && this.activeThreadStreamId) {
      if (this.threadMirror && this.threadMirror.threadId === agentId) {
        this.emitHydratedThreadMirror();
      }
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.openThreadStream(agentId);
    }
  }

  unsubscribeThread(expectedThreadId?: string): void {
    // Never clobber a newer active thread stream when a stale React useEffect cleanup runs
    if (expectedThreadId && (this.activeThreadId ?? this.desiredThreadId) !== expectedThreadId) {
      return;
    }
    this.desiredThreadId = null;
    this.threadMirror = null;
    this.closeCommandOutputStreams();
    if (this.threadMirrorEmitRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.threadMirrorEmitRaf);
      this.threadMirrorEmitRaf = null;
    }
    if (this.activeThreadStreamId && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.interruptedRequestIds.add(this.activeThreadStreamId);
      this.sendRaw(encodeRpcInterrupt(this.activeThreadStreamId));
    }
    this.activeThreadStreamId = null;
    this.activeThreadId = null;
    // Restore watched stream if the unsubscribed thread is still pinned in Mission Control Wall
    this.syncWatchedThreadStreams();
  }

  /**
   * Mission Control Wall multi-stream subscription: concurrently subscribes to up to 4
   * threads via `orchestration.subscribeThread` so tiled transcripts stream live in parallel.
   */
  setWatchedThreads(threadIds: string[]): void {
    const clean = [
      ...new Set(
        threadIds
          .map((id) => id.trim())
          .filter((id) => Boolean(id) && id !== "ORCH-01" && id !== "FRONT-01")
      )
    ].slice(0, 4);
    this.desiredWatchedThreadIds = clean;
    this.syncWatchedThreadStreams();
  }

  private syncWatchedThreadStreams(): void {
    const desiredSet = new Set(this.desiredWatchedThreadIds.filter((id) => id !== this.activeThreadId));
    for (const [tid, entry] of [...this.watchedStreams.entries()]) {
      if (!desiredSet.has(tid)) {
        this.watchedStreams.delete(tid);
        this.watchedStreamByReqId.delete(entry.reqId);
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.interruptedRequestIds.add(entry.reqId);
          this.sendRaw(encodeRpcInterrupt(entry.reqId));
        }
      }
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    for (const tid of desiredSet) {
      if (this.watchedStreams.has(tid)) continue;
      const reqId = this.sendRpc("orchestration.subscribeThread", {
        threadId: tid,
        acceptTextDeltas: true
      });
      if (reqId) {
        this.watchedStreams.set(tid, { reqId, mirror: null });
        this.watchedStreamByReqId.set(reqId, tid);
      }
    }
  }

  async listPreviews(threadId: string): Promise<PreviewSession[]> {
    if (!threadId) return [];
    return new Promise<PreviewSession[]>((resolve) => {
      const reqId = this.sendRpc("preview.list", { threadId });
      if (!reqId) {
        resolve([]);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingPreviewListRequests.has(reqId)) {
          this.pendingPreviewListRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve([]);
        }
      }, 6000);
      this.pendingPreviewListRequests.set(reqId, (sessions) => {
        window.clearTimeout(timer);
        resolve(sessions);
      });
    });
  }

  async openPreview(threadId: string, url: string, viewport: PreviewViewportPreset = "desktop"): Promise<PreviewSession | null> {
    if (!threadId || !url.trim()) return null;
    return new Promise<PreviewSession | null>((resolve) => {
      const reqId = this.sendRpc("preview.open", {
        threadId,
        url: url.trim(),
        viewport: toWirePreviewViewport(viewport),
        reveal: true
      });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingPreviewSessionRequests.has(reqId)) {
          this.pendingPreviewSessionRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(null);
        }
      }, 8000);
      this.pendingPreviewSessionRequests.set(reqId, (sess) => {
        window.clearTimeout(timer);
        resolve(sess);
      });
    });
  }

  async resizePreview(threadId: string, tabId: string, viewport: PreviewViewportPreset): Promise<PreviewSession | null> {
    if (!threadId || !tabId) return null;
    return new Promise<PreviewSession | null>((resolve) => {
      const reqId = this.sendRpc("preview.resize", {
        threadId,
        tabId,
        viewport: toWirePreviewViewport(viewport)
      });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingPreviewSessionRequests.has(reqId)) {
          this.pendingPreviewSessionRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(null);
        }
      }, 6000);
      this.pendingPreviewSessionRequests.set(reqId, (sess) => {
        window.clearTimeout(timer);
        resolve(sess);
      });
    });
  }

  async closePreview(threadId: string, tabId?: string): Promise<boolean> {
    if (!threadId) return false;
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("preview.close", {
        threadId,
        ...(tabId ? { tabId } : {})
      });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingPreviewCloseRequests.has(reqId)) {
          this.pendingPreviewCloseRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(false);
        }
      }, 6000);
      this.pendingPreviewCloseRequests.set(reqId, (ok) => {
        window.clearTimeout(timer);
        resolve(ok);
      });
    });
  }

  releaseSearchedThread(threadId: string): void {
    if (!threadId) return;
    const wasPinned = this.pinnedOpenThreadIds.delete(threadId);
    const wasEphemeral = this.ephemeralOpenedThreadIds.delete(threadId);
    if (wasEphemeral) {
      this.threads.delete(threadId);
      this.threadSlots.delete(threadId);
    }
    if (wasPinned || wasEphemeral) {
      this.rebuildAndEmitShellSnapshot();
    }
  }

  attachTerminal(agentId: string): void {
    if (!agentId || this.attachedThreadIds.has(agentId)) return;
    const { cwd } = this.resolveAgentCwd(agentId);
    const reqId = this.sendRpc("terminal.attach", {
      threadId: agentId,
      terminalId: "default",
      ...(cwd ? { cwd } : {}),
      cols: 120,
      rows: 32,
      resume: true
    });
    if (reqId) {
      this.attachedThreadIds.add(agentId);
      this.terminalStreams.set(reqId, agentId);
    }
  }

  private resolveAgentCwd(agentId: string): { cwd?: string; rootCwd?: string; worktreePath?: string; projectId?: string } {
    const th = this.threads.get(agentId);
    if (!th) return {};
    const proj = this.projects.get(th.projectId);
    const worktreePath = th.worktreePath?.trim() || undefined;
    const rootCwd = proj?.workspaceRoot?.trim() || undefined;
    return {
      cwd: worktreePath || rootCwd,
      rootCwd,
      worktreePath,
      projectId: th.projectId
    };
  }

  requestDiffPreview(agentId: string): void {
    const { cwd } = this.resolveAgentCwd(agentId);
    if (!cwd) {
      this.emit({
        type: "diff_loaded",
        diff: { agentId, generatedAt: new Date().toISOString(), files: [] }
      });
      return;
    }
    const reqId = this.sendRpc("review.getDiffPreview", { cwd });
    if (reqId) {
      this.pendingDiffRequests.set(reqId, agentId);
    }
  }

  async runGitAction(
    agentId: string,
    action: "commit_push" | "commit_push_pr" | "create_pr"
  ): Promise<boolean> {
    const { cwd, projectId } = this.resolveAgentCwd(agentId);
    if (!cwd) {
      this.emit({ type: "toast", message: "[!] no workspace directory found for this thread" });
      return false;
    }
    const reqId = this.sendRpc("git.runStackedAction", {
      actionId: makeCommandId("git"),
      cwd,
      action,
      threadId: agentId,
      ...(projectId ? { projectId } : {})
    });
    if (!reqId) return false;
    this.gitActionStreams.set(reqId, agentId);
    return true;
  }

  async removeWorktree(agentId: string): Promise<boolean> {
    const { rootCwd, worktreePath } = this.resolveAgentCwd(agentId);
    if (!worktreePath || !rootCwd || worktreePath === rootCwd) {
      this.emit({ type: "toast", message: "[!] cannot drop main repo root — only isolated worktrees can be removed" });
      return false;
    }
    const reqId = this.sendRpc("vcs.removeWorktree", {
      cwd: rootCwd,
      path: worktreePath,
      force: false
    });
    return Boolean(reqId);
  }

  async updateThreadModel(
    agentId: string,
    model: string,
    thinkingLevel: ThinkingLevel,
    opts?: { providerId?: string; instanceId?: string; effortKey?: string }
  ): Promise<boolean> {
    const th = this.threads.get(agentId);
    const defaultInstance =
      opts?.providerId === "claude"
        ? "claudeAgent"
        : opts?.providerId === "codex"
          ? "codex"
          : opts?.providerId === "ollama"
            ? "opencode"
            : "antigravity";
    const instanceId =
      opts?.instanceId ||
      th?.modelSelection?.instanceId ||
      th?.providerInstanceId ||
      defaultInstance;
    const effortKey =
      opts?.effortKey ||
      (instanceId.toLowerCase().includes("claude") || opts?.providerId === "claude" ? "effort" : "reasoningEffort");
    const options: Record<string, string> =
      thinkingLevel === "off" ? {} : { [effortKey]: thinkingLevel };

    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "thread.model-selection.set",
      commandId: makeCommandId("cmd-model"),
      threadId: agentId,
      modelSelection: {
        instanceId,
        model,
        ...(Object.keys(options).length > 0 ? { options } : {})
      }
    });
    if (!reqId) return false;
    this.emit({ type: "toast", message: `[ok] updated model -> ${model} [think: ${thinkingLevel}]` });
    return true;
  }

  async setInteractionMode(agentId: string, mode: InteractionMode): Promise<boolean> {
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "thread.interaction-mode.set",
      commandId: makeCommandId("cmd-imode"),
      threadId: agentId,
      interactionMode: mode
    });
    if (!reqId) return false;
    this.emit({ type: "toast", message: `[ok] switched mode -> ${mode === "plan" ? "Plan Mode" : "Build Mode"}` });
    return true;
  }

  async setRuntimeMode(agentId: string, mode: PermissionMode): Promise<boolean> {
    const wireMode = mode === "supervised" ? "auto-accept-edits" : mode;
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "thread.runtime-mode.set",
      commandId: makeCommandId("cmd-rmode"),
      threadId: agentId,
      runtimeMode: wireMode
    });
    if (!reqId) return false;
    this.emit({ type: "toast", message: `[ok] supervision -> ${wireMode}` });
    return true;
  }

  async respondUserInput(
    agentId: string,
    requestId: string,
    answers: Record<string, string | string[]>
  ): Promise<boolean> {
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "runtime-request.respond",
      commandId: makeCommandId("cmd-qans"),
      threadId: agentId,
      requestId,
      answers
    });
    if (!reqId) return false;
    const prev =
      this.threadMirror && this.threadMirror.threadId === agentId
        ? this.threadMirror.runtimeRequests.get(requestId)
        : undefined;
    this.pendingQuestionCommands.set(reqId, {
      threadId: agentId,
      requestId,
      optimisticStatus: "resolved",
      optimisticAnswers: answers,
      prev: prev ? { ...prev } : undefined
    });
    if (this.threadMirror && this.threadMirror.threadId === agentId) {
      this.threadMirror.runtimeRequests.set(requestId, {
        ...(prev ?? { id: requestId, kind: "user_input" }),
        id: requestId,
        kind: "user_input",
        status: "resolved",
        answers
      });
    }
    this.emit({ type: "question_resolved", requestId, status: "answered", answers });
    this.emit({ type: "agent_bubble", agentId, bubble: "continuing...", state: "typing" });
    this.emit({ type: "toast", message: "[ok] submitted answers to agent" });
    return true;
  }

  async dismissUserInput(agentId: string, requestId: string): Promise<boolean> {
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "thread.user-input.dismiss",
      commandId: makeCommandId("cmd-qdis"),
      threadId: agentId,
      requestId
    });
    if (!reqId) return false;
    const prev =
      this.threadMirror && this.threadMirror.threadId === agentId
        ? this.threadMirror.runtimeRequests.get(requestId)
        : undefined;
    this.pendingQuestionCommands.set(reqId, {
      threadId: agentId,
      requestId,
      optimisticStatus: "cancelled",
      prev: prev ? { ...prev } : undefined
    });
    if (this.threadMirror && this.threadMirror.threadId === agentId) {
      this.threadMirror.runtimeRequests.set(requestId, {
        ...(prev ?? { id: requestId, kind: "user_input" }),
        id: requestId,
        kind: "user_input",
        status: "cancelled"
      });
    }
    this.emit({ type: "question_resolved", requestId, status: "dismissed" });
    this.emit({ type: "toast", message: "[ok] dismissed agent question" });
    return true;
  }

  async implementPlan(agentId: string, planId: string, prompt?: string): Promise<boolean> {
    const modeReqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "thread.interaction-mode.set",
      commandId: makeCommandId("cmd-imode"),
      threadId: agentId,
      interactionMode: "default"
    });
    if (!modeReqId) return false;
    const text = prompt?.trim() || "Approved. Please implement this plan step by step.";
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "message.dispatch",
      commandId: makeCommandId("cmd-plan-go"),
      threadId: agentId,
      messageId: makeCommandId("msg"),
      text,
      attachments: [],
      sourcePlanRef: { threadId: agentId, planId },
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web"
    });
    if (!reqId) return false;
    this.emit({ type: "agent_bubble", agentId, bubble: "implementing plan...", state: "typing" });
    this.emit({ type: "toast", message: "[ok] plan approved — implementing in Build Mode" });
    return true;
  }

  async searchProjectEntries(agentIdOrRepo: string, query: string, limit = 24): Promise<ProjectEntryHit[]> {
    const resolved = this.resolveAgentCwd(agentIdOrRepo);
    let cwd = resolved.cwd;
    if (!cwd) {
      const proj = [...this.projects.values()].find((p) => projectRepoName(p) === agentIdOrRepo);
      cwd = proj?.workspaceRoot?.trim();
    }
    if (!cwd) return [];
    return new Promise<ProjectEntryHit[]>((resolve) => {
      const reqId = this.sendRpc("projects.searchEntries", {
        cwd,
        query: query.slice(0, 256),
        limit: Math.max(1, Math.min(200, limit))
      });
      if (!reqId) {
        resolve([]);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingSearchRequests.has(reqId)) {
          this.pendingSearchRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve([]);
        }
      }, 4000);
      this.pendingSearchRequests.set(reqId, (hits) => {
        window.clearTimeout(timer);
        resolve(hits);
      });
    });
  }

  requestUsageSummary(): void {
    this.sendRpc("server.getUsageSummary", buildUsageSummaryPayload());
  }

  requestToolsList(): void {
    this.sendRpc("tools.list", {});
  }

  async createScheduledTask(input: CreateScheduledTaskInput): Promise<boolean> {
    const allProjects = [...this.projects.values()].filter((p) => !p.archivedAt);
    const projectEntry = input.repo?.trim()
      ? allProjects.find((p) => projectRepoName(p) === input.repo?.trim())
      : allProjects[0];
    if (!projectEntry?.id) {
      this.emit({
        type: "toast",
        message: `[!] no matching t3code project found for "${input.repo || "workspace"}"`
      });
      return false;
    }
    const schedule =
      input.scheduleKind === "fixed_time"
        ? { type: "fixed_time", timeOfDay: input.timeOfDay || "09:00" }
        : { type: "interval", everyMs: Math.max(60_000, Math.round((input.everyMinutes ?? 60) * 60_000)) };
    const resolvedProvId = resolveLiveProviderId(input.providerId, this.liveCatalog.providers);
    const liveProv = this.liveCatalog.providers.find((p) => p.id === resolvedProvId);
    const instanceId = liveProv?.instanceId || resolvedProvId || input.providerId || "claudeAgent";
    const liveModel =
      input.model ||
      this.liveCatalog.models.find((m) => m.providerId === resolvedProvId)?.id ||
      this.liveCatalog.models[0]?.id ||
      "";
    const reqId = this.sendRpc("scheduledTasks.upsert", {
      commandId: makeCommandId("cmd-sched"),
      title: input.title.trim(),
      prompt: input.prompt.trim(),
      enabled: true,
      schedule,
      projectId: projectEntry.id,
      threadMode: "new_thread",
      workspaceStrategy: { type: "root" },
      ...(liveModel ? { modelSelection: { instanceId, model: liveModel } } : {}),
      runtimeMode: "full-access",
      interactionMode: "default"
    });
    return Boolean(reqId);
  }

  async toggleScheduledTask(id: string, enabled: boolean): Promise<boolean> {
    const reqId = this.sendRpc("scheduledTasks.setEnabled", { id, enabled });
    return Boolean(reqId);
  }

  async runScheduledTaskNow(id: string): Promise<boolean> {
    const reqId = this.sendRpc("scheduledTasks.runNow", { id });
    return Boolean(reqId);
  }

  async deleteScheduledTask(id: string): Promise<boolean> {
    const reqId = this.sendRpc("scheduledTasks.delete", { id });
    return Boolean(reqId);
  }

  async createProject(title: string, workspaceRoot: string): Promise<string | null> {
    const cleanRoot = workspaceRoot.trim();
    if (!cleanRoot) return null;
    const existing = [...this.projects.values()].find(
      (p) => p.workspaceRoot && normalizeWorkspacePath(p.workspaceRoot) === normalizeWorkspacePath(cleanRoot)
    );
    if (existing?.id) {
      if (existing.archivedAt) {
        const restored = await this.setProjectArchived(existing.id, false);
        return restored ? existing.id : null;
      }
      return existing.id;
    }

    const derivedName =
      cleanRoot
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .filter(Boolean)
        .pop() || "workspace";
    const cleanTitle = title.trim() || derivedName;
    const projectId = makeCommandId("proj");

    return new Promise<string | null>((resolve) => {
      const reqId = this.sendRpc("projects.mutate", {
        type: "project.create",
        commandId: makeCommandId("cmd-proj"),
        projectId,
        title: cleanTitle,
        workspaceRoot: cleanRoot
      });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingProjectCreates.has(reqId)) {
          this.pendingProjectCreates.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] project.create timed out for "${cleanTitle}"` });
          resolve(null);
        }
      }, 6000);
      this.pendingProjectCreates.set(reqId, {
        resolve: (id) => {
          window.clearTimeout(timer);
          resolve(id);
        },
        fallbackId: projectId,
        title: cleanTitle,
        workspaceRoot: cleanRoot
      });
    });
  }

  private resolveProjectEntry(projectIdOrTitle: string): T3ProjectShell | undefined {
    const key = projectIdOrTitle.trim();
    if (!key) return undefined;
    const byId = this.projects.get(key);
    if (byId) return byId;
    const matches = [...this.projects.values()].filter((p) => projectRepoName(p) === key);
    if (matches.length === 1) return matches[0];
    // When multiple projects share a display title, prefer the sole active (non-archived) match;
    // if ambiguous among multiple active projects, fail closed rather than mutating the wrong one.
    const activeMatches = matches.filter((p) => !p.archivedAt);
    return activeMatches.length === 1 ? activeMatches[0] : undefined;
  }

  async setProjectArchived(projectIdOrTitle: string, archived: boolean): Promise<boolean> {
    const proj = this.resolveProjectEntry(projectIdOrTitle);
    if (!proj?.id) {
      this.emit({ type: "toast", message: `[!] could not find T3 Code project "${projectIdOrTitle}"` });
      return false;
    }
    const title = projectRepoName(proj);
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("projects.mutate", {
        type: "project.update",
        commandId: makeCommandId("cmd-proj-arch"),
        projectId: proj.id,
        archived
      });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingProjectMutations.has(reqId)) {
          this.pendingProjectMutations.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] floor ${archived ? "archive" : "restore"} timed out for "${title}"` });
          resolve(false);
        }
      }, 6000);
      this.pendingProjectMutations.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        kind: archived ? "archive" : "restore",
        projectId: proj.id,
        title
      });
    });
  }

  async setProjectPinned(projectIdOrTitle: string, pinned: boolean): Promise<boolean> {
    const proj = this.resolveProjectEntry(projectIdOrTitle);
    if (!proj?.id) {
      this.emit({ type: "toast", message: `[!] could not find T3 Code project "${projectIdOrTitle}"` });
      return false;
    }
    const title = projectRepoName(proj);
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("projects.mutate", {
        type: "project.update",
        commandId: makeCommandId("cmd-proj-pin"),
        projectId: proj.id,
        pinned
      });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingProjectMutations.has(reqId)) {
          this.pendingProjectMutations.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] floor ${pinned ? "pin" : "unpin"} timed out for "${title}"` });
          resolve(false);
        }
      }, 6000);
      this.pendingProjectMutations.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        kind: pinned ? "pin" : "unpin",
        projectId: proj.id,
        title
      });
    });
  }

  private dispatchThreadMutation(
    kind: "settle" | "unsettle" | "archive" | "unarchive" | "pin" | "unpin" | "rename" | "delete",
    threadId: string,
    payload: Record<string, unknown>,
    title?: string
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("orchestration.dispatchCommand", payload);
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingThreadMutations.has(reqId)) {
          this.pendingThreadMutations.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] thread ${kind} timed out` });
          resolve(false);
        }
      }, 6000);
      this.pendingThreadMutations.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        kind,
        threadId,
        title
      });
    });
  }

  async setThreadSettled(threadId: string, settled: boolean): Promise<boolean> {
    return this.dispatchThreadMutation(
      settled ? "settle" : "unsettle",
      threadId,
      settled
        ? { type: "thread.settle", commandId: makeCommandId("cmd-th-settle"), threadId }
        : { type: "thread.unsettle", commandId: makeCommandId("cmd-th-unsettle"), threadId, reason: "user" }
    );
  }

  async setThreadArchived(threadId: string, archived: boolean): Promise<boolean> {
    return this.dispatchThreadMutation(archived ? "archive" : "unarchive", threadId, {
      type: archived ? "thread.archive" : "thread.unarchive",
      commandId: makeCommandId("cmd-th-arch"),
      threadId
    });
  }

  async setThreadPinned(threadId: string, pinned: boolean): Promise<boolean> {
    return this.dispatchThreadMutation(pinned ? "pin" : "unpin", threadId, {
      type: pinned ? "thread.pin" : "thread.unpin",
      commandId: makeCommandId("cmd-th-pin"),
      threadId
    });
  }

  async renameThread(threadId: string, title: string): Promise<boolean> {
    const clean = title.trim();
    if (!clean) return false;
    return this.dispatchThreadMutation(
      "rename",
      threadId,
      {
        type: "thread.metadata.update",
        commandId: makeCommandId("cmd-th-ren"),
        threadId,
        title: clean
      },
      clean
    );
  }

  async deleteThread(threadId: string): Promise<boolean> {
    return this.dispatchThreadMutation("delete", threadId, {
      type: "thread.delete",
      commandId: makeCommandId("cmd-th-del"),
      threadId
    });
  }

  async browseFilesystem(partialPath: string, cwd?: string): Promise<FilesystemBrowseResult | null> {
    const cleanPath = partialPath.trim() || "~";
    return new Promise<FilesystemBrowseResult | null>((resolve) => {
      const reqId = this.sendRpc("filesystem.browse", {
        partialPath: cleanPath,
        ...(cwd?.trim() ? { cwd: cwd.trim() } : {})
      });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingBrowseRequests.has(reqId)) {
          this.pendingBrowseRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(null);
        }
      }, 5000);
      this.pendingBrowseRequests.set(reqId, (res) => {
        window.clearTimeout(timer);
        resolve(res);
      });
    });
  }

  async searchThreads(query: string, limit = 25): Promise<ThreadSearchHit[]> {
    const clean = query.trim();
    if (clean.length < 2) return [];
    return new Promise<ThreadSearchHit[]>((resolve) => {
      const reqId = this.sendRpc("orchestration.searchThreads", {
        query: clean.slice(0, 200),
        limit: Math.max(1, Math.min(50, limit))
      });
      if (!reqId) {
        resolve([]);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingThreadSearchRequests.has(reqId)) {
          this.pendingThreadSearchRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve([]);
        }
      }, 6000);
      this.pendingThreadSearchRequests.set(reqId, (hits) => {
        window.clearTimeout(timer);
        resolve(hits);
      });
    });
  }

  openSearchedThread(threadId: string): boolean {
    const existing =
      this.threads.get(threadId) ??
      this.searchedThreadShells.get(threadId) ??
      this.familyThreadShells.get(threadId);
    if (!existing) return false;
    const proj = this.projects.get(existing.projectId);
    const wasMissingFromShell = !this.threads.has(threadId);
    const isArchivedOrInArchivedFloor = Boolean(existing.archivedAt || proj?.archivedAt);
    if (isArchivedOrInArchivedFloor || wasMissingFromShell) {
      this.pinnedOpenThreadIds.add(threadId);
    }
    if (wasMissingFromShell) {
      this.ephemeralOpenedThreadIds.add(threadId);
      this.threads.set(threadId, existing);
    }
    const repoKey = projectRepoName(proj);
    let slot = this.threadSlots.get(threadId);
    if (slot === undefined) {
      const usedSlots = new Set<number>();
      for (const other of this.threads.values()) {
        if (other.id === threadId) continue;
        if (projectRepoName(this.projects.get(other.projectId)) === repoKey) {
          const s = this.threadSlots.get(other.id);
          if (s !== undefined) usedSlots.add(s);
        }
      }
      slot = 0;
      while (usedSlots.has(slot)) slot += 1;
      this.threadSlots.set(threadId, slot);
    }
    // Always upsert into UI agents (covers floors archived in-session or omitted idle subagents)
    const { agent, gate, question } = mapT3ThreadToFloorAgent(existing, proj, slot);
    this.emit({ type: "agent_upserted", agent, gate, question });
    this.subscribeThread(threadId);
    return true;
  }

  async getThreadFamily(threadId: string): Promise<ThreadFamilySnapshot | null> {
    if (!threadId) return null;
    return new Promise<ThreadFamilySnapshot | null>((resolve) => {
      const reqId = this.sendRpc("orchestration.getThreadFamily", { threadId });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingThreadFamilyRequests.has(reqId)) {
          this.pendingThreadFamilyRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(null);
        }
      }, 6000);
      this.pendingThreadFamilyRequests.set(reqId, {
        resolve: (res) => {
          window.clearTimeout(timer);
          resolve(res);
        },
        threadId
      });
    });
  }

  openFamilyThread(threadId: string): boolean {
    return this.openSearchedThread(threadId);
  }

  async fetchTurnItemDetail(threadId: string, itemId: string): Promise<boolean> {
    if (!threadId || !itemId) return false;
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("orchestration.getTurnItem", { threadId, itemId });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingTurnItemRequests.has(reqId)) {
          this.pendingTurnItemRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(false);
        }
      }, 6000);
      this.pendingTurnItemRequests.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        threadId,
        itemId
      });
    });
  }

  async loadEarlierHistory(threadId: string): Promise<boolean> {
    if (!threadId) return false;
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("orchestration.getThreadProjection", { threadId });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingHistoryLoadRequests.has(reqId)) {
          this.pendingHistoryLoadRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(false);
        }
      }, 8000);
      this.pendingHistoryLoadRequests.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        threadId
      });
    });
  }

  async getVcsStatus(agentId: string): Promise<VcsStatusSummary | null> {
    const { cwd } = this.resolveAgentCwd(agentId);
    if (!cwd) return null;
    return new Promise<VcsStatusSummary | null>((resolve) => {
      const reqId = this.sendRpc("vcs.refreshStatus", { cwd, localOnly: false });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingVcsStatusRequests.has(reqId)) {
          this.pendingVcsStatusRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(null);
        }
      }, 6000);
      this.pendingVcsStatusRequests.set(reqId, (res) => {
        window.clearTimeout(timer);
        resolve(res);
      });
    });
  }

  async listVcsBranches(agentId: string): Promise<VcsBranchRef[]> {
    const { cwd } = this.resolveAgentCwd(agentId);
    if (!cwd) return [];
    return new Promise<VcsBranchRef[]>((resolve) => {
      const reqId = this.sendRpc("vcs.listRefs", {
        cwd,
        refKind: "local",
        includeMatchingRemoteRefs: true,
        limit: 100
      });
      if (!reqId) {
        resolve([]);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingVcsRefsRequests.has(reqId)) {
          this.pendingVcsRefsRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve([]);
        }
      }, 6000);
      this.pendingVcsRefsRequests.set(reqId, (refs) => {
        window.clearTimeout(timer);
        resolve(refs);
      });
    });
  }

  async switchVcsBranch(agentId: string, refName: string): Promise<boolean> {
    const clean = refName.trim();
    const { cwd } = this.resolveAgentCwd(agentId);
    if (!cwd || !clean) return false;
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("vcs.switchRef", { cwd, refName: clean });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingVcsActionRequests.has(reqId)) {
          this.pendingVcsActionRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] branch switch timed out (${clean})` });
          resolve(false);
        }
      }, 10000);
      this.pendingVcsActionRequests.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        label: `switched branch -> ${clean}`,
        agentId
      });
    });
  }

  async createVcsBranch(agentId: string, refName: string): Promise<boolean> {
    const clean = refName.trim();
    const { cwd } = this.resolveAgentCwd(agentId);
    if (!cwd || !clean) return false;
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("vcs.createRef", { cwd, refName: clean, switchRef: true });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingVcsActionRequests.has(reqId)) {
          this.pendingVcsActionRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] create branch timed out (${clean})` });
          resolve(false);
        }
      }, 10000);
      this.pendingVcsActionRequests.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        label: `created & switched to ${clean}`,
        agentId
      });
    });
  }

  async pullVcsBranch(agentId: string): Promise<boolean> {
    const { cwd } = this.resolveAgentCwd(agentId);
    if (!cwd) return false;
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("vcs.pull", { cwd });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingVcsActionRequests.has(reqId)) {
          this.pendingVcsActionRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: "[!] git pull timed out" });
          resolve(false);
        }
      }, 15000);
      this.pendingVcsActionRequests.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        label: "pulled latest changes from remote",
        agentId
      });
    });
  }

  async getTurnDiff(threadId: string, fromTurnCount: number, toTurnCount: number): Promise<TurnDiffPreview | null> {
    const from = Math.max(0, Math.min(fromTurnCount, toTurnCount));
    const to = Math.max(from, toTurnCount);
    return new Promise<TurnDiffPreview | null>((resolve) => {
      const reqId = this.sendRpc("orchestration.getTurnDiff", {
        threadId,
        fromTurnCount: from,
        toTurnCount: to
      });
      if (!reqId) {
        resolve(null);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingTurnDiffRequests.has(reqId)) {
          this.pendingTurnDiffRequests.delete(reqId);
          this.pendingTags.delete(reqId);
          resolve(null);
        }
      }, 6000);
      this.pendingTurnDiffRequests.set(reqId, {
        resolve: (res) => {
          window.clearTimeout(timer);
          resolve(res);
        },
        threadId,
        fromTurnCount: from,
        toTurnCount: to
      });
    });
  }

  async deleteProject(projectIdOrTitle: string, force = true): Promise<boolean> {
    const proj = this.resolveProjectEntry(projectIdOrTitle);
    if (!proj?.id) {
      this.emit({ type: "toast", message: `[!] could not find T3 Code project "${projectIdOrTitle}"` });
      return false;
    }
    const title = projectRepoName(proj);
    return new Promise<boolean>((resolve) => {
      const reqId = this.sendRpc("projects.mutate", {
        type: "project.delete",
        commandId: makeCommandId("cmd-proj-del"),
        projectId: proj.id,
        force
      });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingProjectMutations.has(reqId)) {
          this.pendingProjectMutations.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] floor delete timed out for "${title}"` });
          resolve(false);
        }
      }, 6000);
      this.pendingProjectMutations.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        kind: "delete",
        projectId: proj.id,
        title
      });
    });
  }

  async createThread(input: CreateThreadInput): Promise<boolean> {
    const allProjects = [...this.projects.values()].filter((p) => !p.archivedAt);
    let projectEntry = input.workspaceRoot?.trim()
      ? allProjects.find((p) => p.workspaceRoot && normalizeWorkspacePath(p.workspaceRoot) === normalizeWorkspacePath(input.workspaceRoot))
      : undefined;
    if (!projectEntry) {
      projectEntry = input.repo?.trim()
        ? allProjects.find((p) => p.id === input.repo.trim() || projectRepoName(p) === input.repo.trim())
        : allProjects[0];
    }
    if (!projectEntry?.id && input.workspaceRoot?.trim()) {
      const createdId = await this.createProject(input.repo?.trim() || "", input.workspaceRoot.trim());
      if (!createdId) return false;
      projectEntry = this.projects.get(createdId);
    }
    if (!projectEntry?.id) {
      this.emit({
        type: "toast",
        message: `[!] no matching t3code project found for "${input.repo || "workspace"}" — enter a Workspace Folder Path`
      });
      return false;
    }
    const instanceId = input.instanceId || input.providerId || "claudeAgent";
    const effortKey =
      input.effortKey || (instanceId.toLowerCase().includes("claude") ? "effort" : "reasoningEffort");
    const options: Record<string, string> =
      input.thinkingLevel === "off" ? {} : { [effortKey]: input.thinkingLevel };
    const cleanTitle = input.title.trim() || "New Thread";
    const repoName = projectRepoName(projectEntry);
    const runtimeMode = input.permissionMode === "supervised" ? "auto-accept-edits" : input.permissionMode;
    const interactionMode = input.interactionMode ?? "default";
    const modelSelection = {
      instanceId,
      model: input.model,
      ...(Object.keys(options).length > 0 ? { options } : {})
    };
    const desiredThreadId = input.threadId?.trim() || makeCommandId("th");
    return new Promise<boolean>((resolve) => {
      const reqId = input.useWorktree
        ? this.sendRpc("orchestration.launchThread", {
            commandId: makeCommandId("cmd-launch"),
            creationSource: "web",
            threadId: desiredThreadId,
            projectId: projectEntry.id,
            title: cleanTitle,
            modelSelection,
            runtimeMode,
            interactionMode,
            workspaceStrategy: {
              type: "worktree",
              baseRef: input.baseRef?.trim() || "HEAD",
              ...(input.branch?.trim() ? { branch: input.branch.trim() } : {})
            }
          })
        : this.sendRpc("orchestration.dispatchCommand", {
            type: "thread.create",
            commandId: makeCommandId("cmd-create"),
            threadId: desiredThreadId,
            projectId: projectEntry.id,
            title: cleanTitle,
            modelSelection,
            runtimeMode,
            interactionMode,
            branch: input.branch?.trim() || null,
            worktreePath: null,
            createdBy: "user",
            creationSource: "web"
          });
      if (!reqId) {
        resolve(false);
        return;
      }
      const timer = window.setTimeout(() => {
        if (this.pendingThreadCreates.has(reqId)) {
          this.pendingThreadCreates.delete(reqId);
          this.pendingTags.delete(reqId);
          this.emit({ type: "toast", message: `[!] thread.create timed out on ${repoName}` });
          resolve(false);
        }
      }, input.useWorktree ? 25000 : 8000);
      this.pendingThreadCreates.set(reqId, {
        resolve: (ok) => {
          window.clearTimeout(timer);
          resolve(ok);
        },
        title: cleanTitle,
        repo: repoName,
        threadId: desiredThreadId,
        initialMessage: input.initialMessage
      });
    });
  }

  async sendTurn(
    agentId: string,
    text: string,
    opts?: {
      permissionMode?: PermissionMode;
      worktree?: boolean;
      attachments?: TurnAttachment[];
      dispatchMode?: "auto" | "queue" | "steer";
    }
  ): Promise<boolean> {
    const attachments = opts?.attachments && opts.attachments.length > 0 ? opts.attachments : undefined;
    const wireAttachments = (attachments ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      mimeType: a.mime,
      sizeBytes: a.sizeBytes,
      ...(a.dataUrl ? { dataUrl: a.dataUrl } : {})
    }));
    const th = this.threads.get(agentId);
    const requestedMode = opts?.dispatchMode ?? "auto";
    const canSteer = requestedMode === "steer" && Boolean(th?.activeRunId);
    const effectiveMode: "auto" | "queue" | "steer" =
      requestedMode === "steer" && !canSteer ? "queue" : requestedMode;
    const wireDispatchMode =
      effectiveMode === "queue"
        ? { type: "queue_after_active" as const }
        : effectiveMode === "steer" && th?.activeRunId
          ? { type: "steer_active" as const, targetRunId: th.activeRunId }
          : { type: "start_immediately" as const };
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "message.dispatch",
      commandId: makeCommandId("cmd-msg"),
      threadId: agentId,
      messageId: makeCommandId("msg"),
      text,
      attachments: wireAttachments,
      dispatchMode: wireDispatchMode,
      ...(effectiveMode === "queue" ? { explicitQueue: true } : {}),
      ...(effectiveMode === "steer" ? { deliveryIntent: "steer" } : {}),
      createdBy: "user",
      creationSource: "web"
    });
    if (!reqId) return false;
    if (requestedMode === "steer" && !canSteer) {
      this.emit({ type: "toast", message: "[ok] no active run ID to steer — queued for next turn instead" });
    }
    const now = new Date().toTimeString().slice(0, 8);
    this.emit({
      type: "turn_added",
      turn: { id: `turn-${Date.now()}`, agentId, role: "operator", timestamp: now, text, attachments }
    });
    this.emit({
      type: "agent_bubble",
      agentId,
      bubble: effectiveMode === "queue" ? "[queued] next turn" : effectiveMode === "steer" ? "[steer] redirecting" : text.slice(0, 24),
      state: "typing"
    });
    const attNote = attachments ? ` [+${attachments.length} file${attachments.length > 1 ? "s" : ""}]` : "";
    const modeNote = effectiveMode === "queue" ? " (queued)" : effectiveMode === "steer" ? " (steer)" : "";
    this.emit({ type: "pty_chunk", agentId, chunk: `\r\n$ ${text}${attNote}\r\n[t3code] message.dispatch${modeNote} sent\r\n` });
    return true;
  }

  async resolveGate(
    gateId: string,
    decision: "approved" | "denied",
    always = false
  ): Promise<boolean> {
    const threadId = this.gateToThread.get(gateId) ?? "unknown";
    const t3Decision =
      decision === "approved" ? (always ? "acceptForSession" : "accept") : "decline";
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "runtime-request.respond",
      commandId: makeCommandId("cmd-appr"),
      threadId,
      requestId: gateId,
      decision: t3Decision
    });
    if (!reqId) return false;
    this.emit({ type: "gate_resolved", gateId, status: decision });
    return true;
  }

  async interruptTurn(agentId: string): Promise<boolean> {
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "thread.stop",
      commandId: makeCommandId("cmd-stop"),
      threadId: agentId
    });
    if (!reqId) return false;
    this.emit({ type: "agent_bubble", agentId, bubble: "interrupted", state: "idle" });
    return true;
  }

  async rollbackCheckpoint(agentId: string, checkpointId: string): Promise<boolean> {
    const scopeId = this.checkpointScopes.get(checkpointId) ?? "thread";
    const reqId = this.sendRpc("orchestration.dispatchCommand", {
      type: "checkpoint.rollback",
      commandId: makeCommandId("cmd-rb"),
      threadId: agentId,
      scopeId,
      checkpointId,
      restoreFiles: true
    });
    if (!reqId) return false;
    this.emit({ type: "toast", message: `[ok] rolled back ${agentId} to ${checkpointId}` });
    return true;
  }

  async sendTerminalInput(agentId: string, data: string): Promise<boolean> {
    const line = data.endsWith("\r") || data.endsWith("\n") ? data : `${data}\r`;
    const reqId = this.sendRpc("terminal.write", {
      threadId: agentId,
      terminalId: "default",
      data: line
    });
    if (!reqId) return false;
    this.emit({ type: "pty_chunk", agentId, chunk: `$ ${data}\r\n` });
    return true;
  }
}
