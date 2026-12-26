/* `terminal.*`: one shell per thread. */

import type { RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";

/** The text of one terminal item, which servers send as a plain string or under one of several names. */
function readOutput(item: unknown): string | null {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return null;
  const ev = item as Record<string, unknown>;
  const text = [ev.data, ev.output, ev.chunk, ev.snapshot].find((part) => typeof part === "string");
  return (text as string | undefined) || null;
}

export class TerminalRpc {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;
  private attached = new Set<string>();

  constructor(rpc: RpcSession, shell: ShellMirror) {
    this.rpc = rpc;
    this.shell = shell;
  }

  attach(threadId: string): void {
    if (!threadId || this.attached.has(threadId)) return;
    const { cwd } = this.shell.resolveAgentCwd(threadId);
    const reqId = this.rpc.send(
      "terminal.attach",
      { threadId, terminalId: "default", ...(cwd ? { cwd } : {}), cols: 120, rows: 32, resume: true },
      {
        item: (item) => {
          const chunk = readOutput(item);
          if (chunk !== null) this.rpc.emit({ type: "pty_chunk", agentId: threadId, chunk });
        },
        ended: () => this.attached.delete(threadId)
      }
    );
    if (reqId) this.attached.add(threadId);
  }

  async write(threadId: string, data: string): Promise<boolean> {
    const line = data.endsWith("\r") || data.endsWith("\n") ? data : `${data}\r`;
    const reqId = this.rpc.send("terminal.write", { threadId, terminalId: "default", data: line });
    if (!reqId) return false;
    this.rpc.emit({ type: "pty_chunk", agentId: threadId, chunk: `$ ${data}\r\n` });
    return true;
  }
}
