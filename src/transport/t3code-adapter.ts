import type { PermissionMode, StageTransport, TransportEvent, TurnAttachment } from "./types";

/**
 * Isolated WebSocket RPC transport adapter for a local or remote `t3code` server.
 * All Effect-RPC / WS_METHODS wire details stay strictly inside this file so upstream
 * t3code contract updates never leak into UI or 2D engine components.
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
    this.lastUrl = url;
    this.lastToken = token;
    this.clearReconnect();
    this.closeCurrentSocket();
    if (!isRetry) {
      this.reconnectAttempts = 0;
      this.emit({ type: "status", status: "connecting", detail: url });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const doneResolve = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const doneReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      try {
        // Never append bearer tokens to URL query strings (avoids proxy/access-log leaks); authenticate post-open.
        const socket = new WebSocket(url);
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
          if (this.ws !== socket) return;
          window.clearTimeout(timeout);
          this.reconnectAttempts = 0;
          this.emit({ type: "status", status: "connected", detail: url });
          if (token) {
            this.sendRpc("server.authenticate", { token });
          }
          this.sendRpc("orchestration.subscribeShell", {});
          this.sendRpc("server.getConfig", {});
          doneResolve();
        };

        socket.onmessage = (msg) => {
          if (this.ws !== socket) return;
          this.handleIncoming(msg.data);
        };

        socket.onerror = () => {
          if (this.ws !== socket) return;
          window.clearTimeout(timeout);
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
          if (!this.manualClose) {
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
    this.clearReconnect();
    this.closeCurrentSocket();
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

  private sendRpc(method: string, payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.emit({
        type: "toast",
        message: `[x] not connected to t3code server — ${method} was not sent`
      });
      return false;
    }
    const frame = {
      id: String(this.reqSeq++),
      method,
      params: payload
    };
    try {
      this.ws.send(JSON.stringify(frame));
      return true;
    } catch {
      this.emit({
        type: "toast",
        message: `[x] failed to send ${method} — connection closing`
      });
      return false;
    }
  }

  private handleIncoming(raw: unknown) {
    if (typeof raw !== "string") return;
    try {
      const msg = JSON.parse(raw) as Record<string, unknown>;
      const kind = String(msg.type ?? msg.method ?? "");
      const threadId = typeof msg.threadId === "string" && msg.threadId.trim() ? msg.threadId.trim() : null;
      if (kind.includes("terminal") && typeof msg.data === "string" && threadId) {
        this.emit({
          type: "pty_chunk",
          agentId: threadId,
          chunk: msg.data
        });
      } else if (kind.includes("approval") && typeof msg.command === "string" && threadId) {
        this.emit({
          type: "gate_added",
          gate: {
            id: String(msg.approvalId ?? msg.id ?? `gate-${Date.now()}`),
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
    } catch {
      // Ignore non-JSON keepalive frames
    }
  }

  async sendTurn(
    agentId: string,
    text: string,
    opts?: { permissionMode?: PermissionMode; worktree?: boolean; attachments?: TurnAttachment[] }
  ): Promise<boolean> {
    const attachments = opts?.attachments && opts.attachments.length > 0 ? opts.attachments : undefined;
    const sent = this.sendRpc("orchestration.sendTurn", {
      threadId: agentId,
      input: text,
      permissionMode: opts?.permissionMode ?? "supervised",
      isolatedWorktree: opts?.worktree ?? true,
      attachments: attachments?.map((a) => ({
        name: a.name,
        mime: a.mime,
        sizeBytes: a.sizeBytes,
        dataUrl: a.dataUrl
      }))
    });
    if (!sent) return false;
    const now = new Date().toTimeString().slice(0, 8);
    this.emit({
      type: "turn_added",
      turn: { id: `turn-${Date.now()}`, agentId, role: "operator", timestamp: now, text, attachments }
    });
    this.emit({ type: "agent_bubble", agentId, bubble: text.slice(0, 24), state: "typing" });
    const attNote = attachments ? ` [+${attachments.length} file${attachments.length > 1 ? "s" : ""}]` : "";
    this.emit({ type: "pty_chunk", agentId, chunk: `\r\n$ ${text}${attNote}\r\n[t3code] turn dispatched\r\n` });
    return true;
  }

  async resolveGate(
    gateId: string,
    decision: "approved" | "denied",
    always = false
  ): Promise<boolean> {
    const sent = this.sendRpc("orchestration.resolveApproval", {
      approvalId: gateId,
      decision,
      scope: always ? "thread" : "once"
    });
    if (!sent) return false;
    this.emit({ type: "gate_resolved", gateId, status: decision });
    return true;
  }

  async interruptTurn(agentId: string): Promise<boolean> {
    const sent = this.sendRpc("orchestration.interruptTurn", { threadId: agentId });
    if (!sent) return false;
    this.emit({ type: "agent_bubble", agentId, bubble: "interrupted", state: "idle" });
    return true;
  }

  async rollbackCheckpoint(agentId: string, checkpointId: string): Promise<boolean> {
    const sent = this.sendRpc("git.rollbackCheckpoint", { threadId: agentId, checkpointId });
    if (!sent) return false;
    this.emit({ type: "toast", message: `[ok] rolled back ${agentId} to ${checkpointId}` });
    return true;
  }

  async sendTerminalInput(agentId: string, data: string): Promise<boolean> {
    const sent = this.sendRpc("terminal.write", { threadId: agentId, data });
    if (!sent) return false;
    this.emit({ type: "pty_chunk", agentId, chunk: `$ ${data}\r\n` });
    return true;
  }
}
