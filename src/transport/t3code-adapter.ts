import type { PermissionMode, StageTransport, TransportEvent } from "./types";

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

  async connect(url: string, token?: string): Promise<void> {
    this.manualClose = false;
    this.lastUrl = url;
    this.lastToken = token;
    this.clearReconnect();
    this.emit({ type: "status", status: "connecting", detail: url });

    const finalUrl = token
      ? `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`
      : url;

    return new Promise((resolve, reject) => {
      try {
        const socket = new WebSocket(finalUrl);
        this.ws = socket;

        const timeout = window.setTimeout(() => {
          if (socket.readyState !== WebSocket.OPEN) {
            socket.close();
            this.emit({
              type: "status",
              status: "disconnected",
              detail: `Timed out connecting to ${url}`
            });
            reject(new Error(`Timed out connecting to ${url}`));
          }
        }, 4500);

        socket.onopen = () => {
          window.clearTimeout(timeout);
          this.emit({ type: "status", status: "connected", detail: url });
          // Subscribe to t3code orchestration & usage channels
          this.sendRpc("orchestration.subscribeShell", {});
          this.sendRpc("server.getConfig", {});
          resolve();
        };

        socket.onmessage = (msg) => {
          this.handleIncoming(msg.data);
        };

        socket.onerror = () => {
          window.clearTimeout(timeout);
          this.emit({
            type: "status",
            status: "disconnected",
            detail: `Unable to reach ${url}`
          });
          reject(new Error(`Unable to reach ${url}`));
        };

        socket.onclose = () => {
          window.clearTimeout(timeout);
          if (!this.manualClose) {
            this.emit({
              type: "status",
              status: "disconnected",
              detail: `Connection lost to ${url}`
            });
            this.scheduleReconnect();
          }
        };
      } catch (err) {
        this.emit({ type: "status", status: "disconnected", detail: String(err) });
        reject(err);
      }
    });
  }

  disconnect(): void {
    this.manualClose = true;
    this.clearReconnect();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.emit({ type: "status", status: "disconnected", detail: "Disconnected by operator" });
  }

  private scheduleReconnect() {
    this.clearReconnect();
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.manualClose) {
        this.connect(this.lastUrl, this.lastToken).catch(() => {
          // Next close triggers retry cleanly
        });
      }
    }, 4000);
  }

  private clearReconnect() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendRpc(method: string, payload: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const frame = {
      id: String(this.reqSeq++),
      method,
      params: payload
    };
    this.ws.send(JSON.stringify(frame));
  }

  private handleIncoming(raw: unknown) {
    if (typeof raw !== "string") return;
    try {
      const msg = JSON.parse(raw) as Record<string, unknown>;
      const kind = String(msg.type ?? msg.method ?? "");
      if (kind.includes("terminal") && typeof msg.data === "string") {
        this.emit({
          type: "pty_chunk",
          agentId: String(msg.threadId ?? "CLAUDE-A"),
          chunk: msg.data
        });
      } else if (kind.includes("thread") && typeof msg.summary === "string") {
        this.emit({
          type: "agent_bubble",
          agentId: String(msg.threadId ?? "ORCH-01"),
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
    opts?: { permissionMode?: PermissionMode; worktree?: boolean }
  ): Promise<void> {
    this.sendRpc("orchestration.sendTurn", {
      threadId: agentId,
      input: text,
      permissionMode: opts?.permissionMode ?? "supervised",
      isolatedWorktree: opts?.worktree ?? true
    });
    this.emit({ type: "agent_bubble", agentId, bubble: text.slice(0, 24), state: "typing" });
    this.emit({ type: "pty_chunk", agentId, chunk: `\r\n$ ${text}\r\n[t3code] turn dispatched\r\n` });
  }

  async resolveGate(
    gateId: string,
    decision: "approved" | "denied",
    always = false
  ): Promise<void> {
    this.sendRpc("orchestration.resolveApproval", {
      approvalId: gateId,
      decision,
      scope: always ? "thread" : "once"
    });
    this.emit({ type: "gate_resolved", gateId, status: decision });
  }

  async interruptTurn(agentId: string): Promise<void> {
    this.sendRpc("orchestration.interruptTurn", { threadId: agentId });
    this.emit({ type: "agent_bubble", agentId, bubble: "interrupted", state: "idle" });
  }

  async rollbackCheckpoint(agentId: string, checkpointId: string): Promise<void> {
    this.sendRpc("git.rollbackCheckpoint", { threadId: agentId, checkpointId });
    this.emit({ type: "toast", message: `[ok] rolled back ${agentId} to ${checkpointId}` });
  }

  async sendTerminalInput(agentId: string, data: string): Promise<void> {
    this.sendRpc("terminal.write", { threadId: agentId, data });
    this.emit({ type: "pty_chunk", agentId, chunk: data });
  }
}
