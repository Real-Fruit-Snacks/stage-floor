/* One connection's requests: sending them, matching the answers, and giving up on the ones that never come. */

import {
  encodeRpcAck,
  encodeRpcInterrupt,
  encodeRpcRequest,
  extractRpcFailureMessage,
  isRpcInterruptExit
} from "../wire.ts";
import type { EffectRpcClientFrame } from "../wire.ts";
import type { TransportEvent } from "../../types";

/** What to do with the answer to one request. Every handler is optional. */
export interface RpcHandlers {
  /** One item of a streaming answer. */
  item?: (value: unknown) => void;
  /** The request is over, however it ended. Runs before the handlers below, also when the connection goes away. */
  ended?: () => void;
  succeeded?: (value: unknown) => void;
  /** No answer will come: the server refused, or the connection went away. */
  gaveUp?: () => void;
  /** The server refused a request that was not interrupted from here. Runs after `gaveUp`. */
  refused?: () => void;
}

/** A request with a single answer and a caller waiting for it. */
export interface RpcCall<T> {
  timeoutMs: number;
  /** What the caller gets when no answer comes. */
  fallback: T;
  /** Turns the server's answer into the caller's result. */
  read: (value: unknown) => T | Promise<T>;
  /** Shown when the server takes too long. */
  timeoutMessage?: string;
}

type OpenRequest = RpcHandlers & { tag: string; interrupted?: boolean };

/** Limits a stream handler to object items, which is what every stream but the terminal sends. */
export function eachRecord(handle: (item: Record<string, unknown>) => void): (value: unknown) => void {
  return (value) => {
    if (value && typeof value === "object") handle(value as Record<string, unknown>);
  };
}

/** The object the server answered with, or an empty one, so that readers can check field by field. */
export function asRecord<T extends object>(value: unknown): Partial<T> {
  return (value && typeof value === "object" ? value : {}) as Partial<T>;
}

export class RpcSession {
  readonly emit: (ev: TransportEvent) => void;
  private socket: WebSocket | null = null;
  private nextId = 1;
  private open = new Map<string, OpenRequest>();

  constructor(emit: (ev: TransportEvent) => void) {
    this.emit = emit;
  }

  use(socket: WebSocket): void {
    this.socket = socket;
  }

  isCurrent(socket: WebSocket): boolean {
    return this.socket === socket;
  }

  isOpen(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  toast(message: string): void {
    this.emit({ type: "toast", message });
  }

  /** Lets go of the socket and answers everyone still waiting. Returns the socket so the caller can close it. */
  detach(): WebSocket | null {
    const socket = this.socket;
    this.socket = null;
    const waiting = [...this.open.values()];
    this.open.clear();
    for (const request of waiting) {
      request.ended?.();
      request.gaveUp?.();
    }
    return socket;
  }

  private sendFrame(frame: EffectRpcClientFrame): void {
    if (!this.socket || !this.isOpen()) return;
    try {
      this.socket.send(JSON.stringify(frame));
    } catch {
      /* the socket is closing; onclose reports it */
    }
  }

  /** Sends a request and returns its id, or null (with a notice) when there is no connection. */
  send(tag: string, payload: Record<string, unknown>, handlers: RpcHandlers = {}): string | null {
    if (!this.socket || !this.isOpen()) {
      this.toast(`[x] not connected to t3code server — ${tag} was not sent`);
      return null;
    }
    const id = String(this.nextId++);
    try {
      this.socket.send(JSON.stringify(encodeRpcRequest(id, tag, payload)));
    } catch {
      this.toast(`[x] failed to send ${tag} — connection closing`);
      return null;
    }
    this.open.set(id, { ...handlers, tag });
    return id;
  }

  /** Sends a request and waits for its answer. Never rejects: the caller gets `fallback` instead. */
  request<T>(tag: string, payload: Record<string, unknown>, call: RpcCall<T>): Promise<T> {
    return new Promise<T>((resolve) => {
      let timer = 0;
      const id = this.send(tag, payload, {
        ended: () => window.clearTimeout(timer),
        succeeded: (value) => resolve(call.read(value)),
        gaveUp: () => resolve(call.fallback)
      });
      if (!id) {
        resolve(call.fallback);
        return;
      }
      timer = window.setTimeout(() => {
        // Forgetting the request keeps a late answer silent
        if (!this.open.delete(id)) return;
        if (call.timeoutMessage) this.toast(call.timeoutMessage);
        resolve(call.fallback);
      }, call.timeoutMs);
    });
  }

  /** Stops listening to a stream that the server ends by itself. */
  mute(id: string): void {
    const request = this.open.get(id);
    if (request) this.open.set(id, { tag: request.tag });
  }

  /** Stops a stream. What still arrives for it, its failure included, is ignored. */
  interrupt(id: string): void {
    const connected = this.isOpen();
    const request = this.open.get(id);
    if (request) this.open.set(id, { tag: request.tag, interrupted: connected });
    if (connected) this.sendFrame(encodeRpcInterrupt(id));
  }

  handleFrame(msg: Record<string, unknown>): void {
    const kind = String(msg._tag ?? "");
    if (kind === "Ping") {
      this.sendFrame({ _tag: "Pong" });
    } else if (kind === "Chunk") {
      this.handleChunk(msg);
    } else if (kind === "Exit") {
      this.handleExit(msg);
    } else if (kind === "Defect") {
      this.toast("[!] t3code server reported a protocol defect");
    }
  }

  private handleChunk(msg: Record<string, unknown>): void {
    const id = String(msg.requestId ?? "");
    // Ack at once so the server keeps streaming
    if (id) this.sendFrame(encodeRpcAck(id));
    const onItem = this.open.get(id)?.item;
    if (!onItem || !Array.isArray(msg.values)) return;
    for (const value of msg.values) onItem(value);
  }

  private handleExit(msg: Record<string, unknown>): void {
    const id = String(msg.requestId ?? "");
    const request = this.open.get(id);
    if (!request) return;
    this.open.delete(id);
    request.ended?.();
    const exit = msg.exit as Record<string, unknown> | undefined;
    if (exit?._tag === "Success") {
      request.succeeded?.(exit.value);
      return;
    }
    if (exit?._tag !== "Failure") return;
    request.gaveUp?.();
    if (request.interrupted) return;
    request.refused?.();
    if (isRpcInterruptExit(exit)) return;
    const detail = extractRpcFailureMessage(exit);
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn(`[stage-floor:rpc] ${request.tag} failed:`, detail, exit);
    }
    this.toast(`[!] ${request.tag}: ${detail}`);
  }
}
