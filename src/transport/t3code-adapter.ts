import {
  buildT3WebSocketUrl,
  exchangeBearerForWsTicket,
  exchangePairingCredentialForBearer,
  extractPairingInput,
  probeT3Server
} from "./t3/connection.ts";
import { GitRpc } from "./t3/rpc/git.ts";
import { PreviewRpc } from "./t3/rpc/previews.ts";
import { ProjectRpc } from "./t3/rpc/projects.ts";
import { ServerRpc } from "./t3/rpc/server.ts";
import { RpcSession } from "./t3/rpc/session.ts";
import { ShellMirror } from "./t3/rpc/shell-mirror.ts";
import { TerminalRpc } from "./t3/rpc/terminal.ts";
import { ThreadStreams } from "./t3/rpc/thread-streams.ts";
import { ThreadRpc } from "./t3/rpc/threads.ts";
import { TurnRpc } from "./t3/rpc/turns.ts";
import type { SendTurnOptions } from "./t3/rpc/turns.ts";
import type {
  CreateScheduledTaskInput,
  CreateThreadInput,
  FilesystemBrowseResult,
  InteractionMode,
  PermissionMode,
  PreviewSession,
  PreviewViewportPreset,
  ProjectEntryHit,
  StageTransport,
  ThinkingLevel,
  ThreadFamilySnapshot,
  ThreadSearchHit,
  TransportEvent,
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

const MAX_RECONNECT_ATTEMPTS = 5;
const CONNECT_TIMEOUT_MS = 4500;

/**
 * Isolated WebSocket RPC transport adapter for a local or remote `t3code` server.
 * Speaks T3 Code's native `@effect/rpc` JSON WebSocket framing (`_tag: "Request" | "Ack" | "Chunk" | "Exit" | "Pong"`),
 * Orchestration Protocol v2 (`?orchestrationProtocol=2`), and bearer-to-`wsTicket` exchange.
 *
 * This class opens, authenticates and reopens the connection. What is sent over it lives in `t3/rpc/`,
 * one file per group of requests.
 */
export class T3CodeTransport implements StageTransport {
  readonly mode = "t3code" as const;
  private listeners = new Set<(ev: TransportEvent) => void>();
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private lastUrl = "ws://127.0.0.1:3773/ws";
  private lastToken?: string;
  private manualClose = false;
  private connectGen = 0;
  private pendingConnectReject: ((err: Error) => void) | null = null;
  private shellStreamId: string | null = null;
  private scheduledTasksStreamId: string | null = null;

  private readonly rpc = new RpcSession((ev) => this.emit(ev));
  private readonly shell = new ShellMirror(this.rpc);
  private readonly streams = new ThreadStreams(this.rpc, this.shell);
  private readonly turns = new TurnRpc(this.rpc, this.shell, this.streams);
  private readonly projects = new ProjectRpc(this.rpc, this.shell);
  private readonly threads = new ThreadRpc(this.rpc, this.shell, this.streams, this.projects, this.turns);
  private readonly git = new GitRpc(this.rpc, this.shell);
  private readonly previews = new PreviewRpc(this.rpc);
  private readonly terminal = new TerminalRpc(this.rpc, this.shell);
  private readonly server = new ServerRpc(this.rpc, this.shell);

  constructor() {
    this.shell.onQuestionWaiting = (threadId) => this.streams.openIfIdle(threadId);
    this.shell.onSnapshotEmitted = () => this.server.relabelScheduledTasks();
  }

  private emit(ev: TransportEvent) {
    this.listeners.forEach((fn) => fn(ev));
  }

  onEvent(listener: (ev: TransportEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /* ---- Connection ---- */

  /** Forgets the socket and everything that was running over it. */
  private dropSession(): WebSocket | null {
    const socket = this.rpc.detach();
    this.shellStreamId = null;
    this.scheduledTasksStreamId = null;
    this.streams.reset();
    return socket;
  }

  private closeCurrentSocket() {
    const socket = this.dropSession();
    if (!socket) return;
    this.shell.forgetOpened();
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      socket.close();
    } catch {
      /* ignore already-closed socket */
    }
  }

  /** Subscribes to what every page needs and reopens the threads on screen. */
  private startSession() {
    this.shellStreamId = this.shell.subscribe();
    this.scheduledTasksStreamId = this.server.subscribeScheduledTasks();
    this.server.requestConfig(() => this.lastUrl);
    this.server.requestUsageSummary();
    this.server.requestToolsList();
    this.streams.resume();
  }

  private assertCurrent(gen: number) {
    if (this.manualClose || this.connectGen !== gen) {
      throw new Error("Connection aborted before WebSocket open");
    }
  }

  /** Trades a one-time pairing code for a bearer token and remembers it for the next reconnect. */
  private async pair(url: string, code: string, gen: number): Promise<string | null> {
    const exchanged = await exchangePairingCredentialForBearer(url, code);
    this.assertCurrent(gen);
    if (!exchanged?.accessToken) return null;
    this.lastToken = exchanged.accessToken;
    this.emit({ type: "token_issued", url, accessToken: exchanged.accessToken });
    return exchanged.accessToken;
  }

  /** Exchanges a bearer token (or one-time pairing code/link) for a short-lived wsTicket via HTTP headers. */
  private async fetchWsTicket(url: string, credential: string, gen: number): Promise<string> {
    const { token, isPairingCode } = extractPairingInput(credential);
    // Pairing links and one-time codes must be exchanged via POST /oauth/token first (avoids spurious 401 on ws-ticket)
    const bearer = isPairingCode ? ((await this.pair(url, token, gen)) ?? token) : token;
    let wsTicket = await exchangeBearerForWsTicket(url, bearer);
    this.assertCurrent(gen);
    if (!wsTicket && !isPairingCode) {
      // Fallback: credential may still be a one-time pairing code — try RFC 8693 exchange via POST /oauth/token
      const issued = await this.pair(url, token, gen);
      if (issued) {
        wsTicket = await exchangeBearerForWsTicket(url, issued);
        this.assertCurrent(gen);
      }
    }
    if (wsTicket) return wsTicket;
    const err = new Error(`Authentication failed for ${url} — check bearer token or pairing link`);
    this.emit({ type: "status", status: "disconnected", detail: err.message });
    this.emit({ type: "toast", message: "[x] T3 Code auth failed — invalid or expired token" });
    throw err;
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

    const suppliedToken = Boolean(token && token.trim());
    const wsTicket = suppliedToken && token ? await this.fetchWsTicket(url, token, myGen) : undefined;
    this.assertCurrent(myGen);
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
        this.rpc.use(socket);

        const timeout = window.setTimeout(() => {
          if (this.rpc.isCurrent(socket) && socket.readyState !== WebSocket.OPEN) {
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
        }, CONNECT_TIMEOUT_MS);

        socket.onopen = () => {
          if (!this.rpc.isCurrent(socket) || this.manualClose || this.connectGen !== myGen) {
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

          this.startSession();
          doneResolve();
        };

        socket.onmessage = (msg) => {
          if (!this.rpc.isCurrent(socket)) return;
          this.reconnectAttempts = 0;
          this.handleIncoming(msg.data);
        };

        socket.onerror = () => {
          if (!this.rpc.isCurrent(socket)) return;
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
          if (!this.rpc.isCurrent(socket)) return;
          window.clearTimeout(timeout);
          this.dropSession();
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
    this.clearReconnect();
    this.streams.stop();
    if (this.scheduledTasksStreamId) this.rpc.interrupt(this.scheduledTasksStreamId);
    if (this.shellStreamId) this.rpc.interrupt(this.shellStreamId);
    this.closeCurrentSocket();
    this.shell.clear();
    this.emit({ type: "status", status: "disconnected", detail: "Disconnected by operator" });
  }

  private scheduleReconnect() {
    this.clearReconnect();
    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.emit({
        type: "status",
        status: "disconnected",
        detail: `Could not reconnect to ${this.lastUrl} after ${MAX_RECONNECT_ATTEMPTS} attempts`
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

  private handleIncoming(raw: unknown) {
    if (typeof raw !== "string") return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      // Effect-RPC servers may send either a single frame or an array batch of frames
      for (const f of Array.isArray(parsed) ? parsed : [parsed]) {
        if (!f || typeof f !== "object") continue;
        const msg = f as Record<string, unknown>;
        if (typeof msg._tag === "string") this.rpc.handleFrame(msg);
        else this.handleBridgeMessage(msg);
      }
    } catch {
      // Ignore non-JSON keepalive frames
    }
  }

  /** Lightweight bridge/relay JSON fallback for servers that do not speak Effect-RPC. */
  private handleBridgeMessage(msg: Record<string, unknown>) {
    const kind = String(msg.type ?? msg.method ?? "");
    const threadId = typeof msg.threadId === "string" ? msg.threadId.trim() : "";
    if (!threadId) return;
    if (kind.includes("terminal") && typeof msg.data === "string") {
      this.emit({ type: "pty_chunk", agentId: threadId, chunk: msg.data });
    } else if (kind.includes("approval") && typeof msg.command === "string") {
      const gateId = String(msg.approvalId ?? msg.id ?? `gate-${Date.now()}`);
      this.shell.rememberGate(gateId, threadId);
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
    } else if (kind.includes("thread") && typeof msg.summary === "string") {
      this.emit({ type: "agent_bubble", agentId: threadId, bubble: msg.summary.slice(0, 28), state: "typing" });
    }
  }

  /* ---- Turns, answers and approvals ---- */

  sendTurn(agentId: string, text: string, opts?: SendTurnOptions): Promise<boolean> {
    return this.turns.send(agentId, text, opts);
  }

  interruptTurn(agentId: string): Promise<boolean> {
    return this.turns.interrupt(agentId);
  }

  resolveGate(gateId: string, decision: "approved" | "denied", always?: boolean): Promise<boolean> {
    return this.turns.resolveGate(gateId, decision, always);
  }

  rollbackCheckpoint(agentId: string, checkpointId: string): Promise<boolean> {
    return this.turns.rollback(agentId, checkpointId);
  }

  respondUserInput(agentId: string, requestId: string, answers: Record<string, string | string[]>): Promise<boolean> {
    return this.turns.answerQuestion(agentId, requestId, answers);
  }

  dismissUserInput(agentId: string, requestId: string): Promise<boolean> {
    return this.turns.dismissQuestion(agentId, requestId);
  }

  implementPlan(agentId: string, planId: string, prompt?: string): Promise<boolean> {
    return this.turns.implementPlan(agentId, planId, prompt);
  }

  updateThreadModel(
    agentId: string,
    model: string,
    thinkingLevel: ThinkingLevel,
    opts?: { providerId?: string; instanceId?: string; effortKey?: string }
  ): Promise<boolean> {
    return this.turns.setModel(agentId, model, thinkingLevel, opts);
  }

  setInteractionMode(agentId: string, mode: InteractionMode): Promise<boolean> {
    return this.turns.setInteractionMode(agentId, mode);
  }

  setRuntimeMode(agentId: string, mode: PermissionMode): Promise<boolean> {
    return this.turns.setRuntimeMode(agentId, mode);
  }

  /* ---- Threads ---- */

  subscribeThread(agentId: string): void {
    this.streams.subscribe(agentId);
  }

  unsubscribeThread(expectedThreadId?: string): void {
    this.streams.unsubscribe(expectedThreadId);
  }

  setWatchedThreads(threadIds: string[]): void {
    this.streams.watch(threadIds);
  }

  searchThreads(query: string, limit?: number): Promise<ThreadSearchHit[]> {
    return this.threads.search(query, limit);
  }

  openSearchedThread(threadId: string): boolean {
    return this.threads.open(threadId);
  }

  releaseSearchedThread(threadId: string): void {
    this.threads.release(threadId);
  }

  getThreadFamily(threadId: string): Promise<ThreadFamilySnapshot | null> {
    return this.threads.getFamily(threadId);
  }

  openFamilyThread(threadId: string): boolean {
    return this.threads.open(threadId);
  }

  fetchTurnItemDetail(threadId: string, itemId: string): Promise<boolean> {
    return this.threads.fetchTurnItem(threadId, itemId);
  }

  loadEarlierHistory(threadId: string): Promise<boolean> {
    return this.threads.loadEarlierHistory(threadId);
  }

  createThread(input: CreateThreadInput): Promise<boolean> {
    return this.threads.create(input);
  }

  setThreadSettled(threadId: string, settled: boolean): Promise<boolean> {
    return this.threads.setSettled(threadId, settled);
  }

  setThreadArchived(threadId: string, archived: boolean): Promise<boolean> {
    return this.threads.setArchived(threadId, archived);
  }

  setThreadPinned(threadId: string, pinned: boolean): Promise<boolean> {
    return this.threads.setPinned(threadId, pinned);
  }

  renameThread(threadId: string, title: string): Promise<boolean> {
    return this.threads.rename(threadId, title);
  }

  deleteThread(threadId: string): Promise<boolean> {
    return this.threads.delete(threadId);
  }

  /* ---- Projects and files ---- */

  createProject(title: string, workspaceRoot: string): Promise<string | null> {
    return this.projects.create(title, workspaceRoot);
  }

  setProjectArchived(projectIdOrTitle: string, archived: boolean): Promise<boolean> {
    return this.projects.setArchived(projectIdOrTitle, archived);
  }

  setProjectPinned(projectIdOrTitle: string, pinned: boolean): Promise<boolean> {
    return this.projects.setPinned(projectIdOrTitle, pinned);
  }

  deleteProject(projectIdOrTitle: string, force?: boolean): Promise<boolean> {
    return this.projects.delete(projectIdOrTitle, force);
  }

  browseFilesystem(partialPath: string, cwd?: string): Promise<FilesystemBrowseResult | null> {
    return this.projects.browse(partialPath, cwd);
  }

  searchProjectEntries(agentIdOrRepo: string, query: string, limit?: number): Promise<ProjectEntryHit[]> {
    return this.projects.searchEntries(agentIdOrRepo, query, limit);
  }

  /* ---- Diffs and git ---- */

  requestDiffPreview(agentId: string): void {
    this.git.requestDiffPreview(agentId);
  }

  getTurnDiff(threadId: string, fromTurnCount: number, toTurnCount: number): Promise<TurnDiffPreview | null> {
    return this.git.getTurnDiff(threadId, fromTurnCount, toTurnCount);
  }

  runGitAction(agentId: string, action: "commit_push" | "commit_push_pr" | "create_pr"): Promise<boolean> {
    return this.git.runAction(agentId, action);
  }

  removeWorktree(agentId: string): Promise<boolean> {
    return this.git.removeWorktree(agentId);
  }

  getVcsStatus(agentId: string): Promise<VcsStatusSummary | null> {
    return this.git.getStatus(agentId);
  }

  listVcsBranches(agentId: string): Promise<VcsBranchRef[]> {
    return this.git.listBranches(agentId);
  }

  switchVcsBranch(agentId: string, refName: string): Promise<boolean> {
    return this.git.switchBranch(agentId, refName);
  }

  createVcsBranch(agentId: string, refName: string): Promise<boolean> {
    return this.git.createBranch(agentId, refName);
  }

  pullVcsBranch(agentId: string): Promise<boolean> {
    return this.git.pull(agentId);
  }

  /* ---- Previews and terminal ---- */

  listPreviews(threadId: string): Promise<PreviewSession[]> {
    return this.previews.list(threadId);
  }

  openPreview(threadId: string, url: string, viewport?: PreviewViewportPreset): Promise<PreviewSession | null> {
    return this.previews.open(threadId, url, viewport);
  }

  resizePreview(threadId: string, tabId: string, viewport: PreviewViewportPreset): Promise<PreviewSession | null> {
    return this.previews.resize(threadId, tabId, viewport);
  }

  closePreview(threadId: string, tabId?: string): Promise<boolean> {
    return this.previews.close(threadId, tabId);
  }

  attachTerminal(agentId: string): void {
    this.terminal.attach(agentId);
  }

  sendTerminalInput(agentId: string, data: string): Promise<boolean> {
    return this.terminal.write(agentId, data);
  }

  /* ---- Server ---- */

  requestUsageSummary(): void {
    this.server.requestUsageSummary();
  }

  requestToolsList(): void {
    this.server.requestToolsList();
  }

  createScheduledTask(input: CreateScheduledTaskInput): Promise<boolean> {
    return this.server.createScheduledTask(input);
  }

  toggleScheduledTask(id: string, enabled: boolean): Promise<boolean> {
    return this.server.toggleScheduledTask(id, enabled);
  }

  runScheduledTaskNow(id: string): Promise<boolean> {
    return this.server.runScheduledTaskNow(id);
  }

  deleteScheduledTask(id: string): Promise<boolean> {
    return this.server.deleteScheduledTask(id);
  }
}
