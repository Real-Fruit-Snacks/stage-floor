/* What the operator tells a thread: messages, answers, approvals, and which model and mode to use. */

import { makeCommandId } from "../wire.ts";
import type { InteractionMode, PermissionMode, ThinkingLevel, TurnAttachment } from "../../types";
import type { RpcHandlers, RpcSession } from "./session.ts";
import type { ShellMirror } from "./shell-mirror.ts";
import type { PendingAnswer, ThreadStreams } from "./thread-streams.ts";

export type SendTurnOptions = {
  permissionMode?: PermissionMode;
  worktree?: boolean;
  attachments?: TurnAttachment[];
  dispatchMode?: "auto" | "queue" | "steer";
};

/** T3 Code has no supervised mode of its own; accepting edits and asking for the rest comes closest. */
export function runtimeModeFor(mode: PermissionMode): string {
  return mode === "supervised" ? "auto-accept-edits" : mode;
}

/** The thinking level under the name that this provider reads. */
export function thinkingOptions(
  level: ThinkingLevel,
  instanceId: string,
  effortKey?: string
): { options?: Record<string, string> } {
  if (level === "off") return {};
  const key = effortKey || (instanceId.toLowerCase().includes("claude") ? "effort" : "reasoningEffort");
  return { options: { [key]: level } };
}

const DEFAULT_INSTANCES: Record<string, string> = { claude: "claudeAgent", codex: "codex", ollama: "opencode" };

export class TurnRpc {
  private readonly rpc: RpcSession;
  private readonly shell: ShellMirror;
  private readonly streams: ThreadStreams;

  constructor(rpc: RpcSession, shell: ShellMirror, streams: ThreadStreams) {
    this.rpc = rpc;
    this.shell = shell;
    this.streams = streams;
  }

  /** Sends one orchestration command. Returns whether it was sent. */
  private dispatch(type: string, idPrefix: string, payload: Record<string, unknown>, handlers?: RpcHandlers): boolean {
    const command = { type, commandId: makeCommandId(idPrefix), ...payload };
    return Boolean(this.rpc.send("orchestration.dispatchCommand", command, handlers));
  }

  async send(threadId: string, text: string, opts?: SendTurnOptions): Promise<boolean> {
    const attachments = opts?.attachments && opts.attachments.length > 0 ? opts.attachments : undefined;
    const activeRunId = this.shell.threads.get(threadId)?.activeRunId;
    const requested = opts?.dispatchMode ?? "auto";
    const cannotSteer = requested === "steer" && !activeRunId;
    const mode = cannotSteer ? "queue" : requested;
    const sent = this.dispatch("message.dispatch", "cmd-msg", {
      threadId,
      messageId: makeCommandId("msg"),
      text,
      attachments: (attachments ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mime,
        sizeBytes: a.sizeBytes,
        ...(a.dataUrl ? { dataUrl: a.dataUrl } : {})
      })),
      dispatchMode:
        mode === "queue"
          ? { type: "queue_after_active" }
          : mode === "steer"
            ? { type: "steer_active", targetRunId: activeRunId }
            : { type: "start_immediately" },
      ...(mode === "queue" ? { explicitQueue: true } : {}),
      ...(mode === "steer" ? { deliveryIntent: "steer" } : {}),
      createdBy: "user",
      creationSource: "web"
    });
    if (!sent) return false;
    if (cannotSteer) this.rpc.toast("[ok] no active run ID to steer — queued for next turn instead");
    this.rpc.emit({
      type: "turn_added",
      turn: {
        id: `turn-${Date.now()}`,
        agentId: threadId,
        role: "operator",
        timestamp: new Date().toTimeString().slice(0, 8),
        text,
        attachments
      }
    });
    this.rpc.emit({
      type: "agent_bubble",
      agentId: threadId,
      bubble: mode === "queue" ? "[queued] next turn" : mode === "steer" ? "[steer] redirecting" : text.slice(0, 24),
      state: "typing"
    });
    const attNote = attachments ? ` [+${attachments.length} file${attachments.length > 1 ? "s" : ""}]` : "";
    const modeNote = mode === "queue" ? " (queued)" : mode === "steer" ? " (steer)" : "";
    this.rpc.emit({
      type: "pty_chunk",
      agentId: threadId,
      chunk: `\r\n$ ${text}${attNote}\r\n[t3code] message.dispatch${modeNote} sent\r\n`
    });
    return true;
  }

  async interrupt(threadId: string): Promise<boolean> {
    if (!this.dispatch("thread.stop", "cmd-stop", { threadId })) return false;
    this.rpc.emit({ type: "agent_bubble", agentId: threadId, bubble: "interrupted", state: "idle" });
    return true;
  }

  async resolveGate(gateId: string, decision: "approved" | "denied", always = false): Promise<boolean> {
    const sent = this.dispatch("runtime-request.respond", "cmd-appr", {
      threadId: this.shell.threadOfGate(gateId),
      requestId: gateId,
      decision: decision === "approved" ? (always ? "acceptForSession" : "accept") : "decline"
    });
    if (!sent) return false;
    this.rpc.emit({ type: "gate_resolved", gateId, status: decision });
    return true;
  }

  async rollback(threadId: string, checkpointId: string): Promise<boolean> {
    const scopeId = this.streams.checkpointScope(checkpointId);
    if (!this.dispatch("checkpoint.rollback", "cmd-rb", { threadId, scopeId, checkpointId, restoreFiles: true })) return false;
    this.rpc.toast(`[ok] rolled back ${threadId} to ${checkpointId}`);
    return true;
  }

  /** Sends an answer and shows it at once; the thread goes back to asking when the server refuses. */
  private dispatchAnswer(type: string, idPrefix: string, payload: Record<string, unknown>, answer: PendingAnswer): boolean {
    const sent = this.dispatch(type, idPrefix, payload, {
      ended: () => this.streams.settleAnswer(answer),
      refused: () => this.streams.takeBackAnswer(answer)
    });
    if (sent) this.streams.showAnswer(answer);
    return sent;
  }

  async answerQuestion(threadId: string, requestId: string, answers: Record<string, string | string[]>): Promise<boolean> {
    const payload = { threadId, requestId, answers };
    const answer: PendingAnswer = { threadId, requestId, status: "resolved", answers };
    if (!this.dispatchAnswer("runtime-request.respond", "cmd-qans", payload, answer)) return false;
    this.rpc.emit({ type: "question_resolved", requestId, status: "answered", answers });
    this.rpc.emit({ type: "agent_bubble", agentId: threadId, bubble: "continuing...", state: "typing" });
    this.rpc.toast("[ok] submitted answers to agent");
    return true;
  }

  async dismissQuestion(threadId: string, requestId: string): Promise<boolean> {
    const answer: PendingAnswer = { threadId, requestId, status: "cancelled" };
    if (!this.dispatchAnswer("thread.user-input.dismiss", "cmd-qdis", { threadId, requestId }, answer)) return false;
    this.rpc.emit({ type: "question_resolved", requestId, status: "dismissed" });
    this.rpc.toast("[ok] dismissed agent question");
    return true;
  }

  async implementPlan(threadId: string, planId: string, prompt?: string): Promise<boolean> {
    const buildMode = { threadId, interactionMode: "default" };
    if (!this.dispatch("thread.interaction-mode.set", "cmd-imode", buildMode)) return false;
    const sent = this.dispatch("message.dispatch", "cmd-plan-go", {
      threadId,
      messageId: makeCommandId("msg"),
      text: prompt?.trim() || "Approved. Please implement this plan step by step.",
      attachments: [],
      sourcePlanRef: { threadId, planId },
      dispatchMode: { type: "start_immediately" },
      createdBy: "user",
      creationSource: "web"
    });
    if (!sent) return false;
    this.rpc.emit({ type: "agent_bubble", agentId: threadId, bubble: "implementing plan...", state: "typing" });
    this.rpc.toast("[ok] plan approved — implementing in Build Mode");
    return true;
  }

  async setModel(
    threadId: string,
    model: string,
    level: ThinkingLevel,
    opts?: { providerId?: string; instanceId?: string; effortKey?: string }
  ): Promise<boolean> {
    const th = this.shell.threads.get(threadId);
    const instanceId =
      opts?.instanceId ||
      th?.modelSelection?.instanceId ||
      th?.providerInstanceId ||
      DEFAULT_INSTANCES[opts?.providerId ?? ""] ||
      "antigravity";
    const effortKey = opts?.effortKey || (opts?.providerId === "claude" ? "effort" : undefined);
    const modelSelection = { instanceId, model, ...thinkingOptions(level, instanceId, effortKey) };
    if (!this.dispatch("thread.model-selection.set", "cmd-model", { threadId, modelSelection })) return false;
    this.rpc.toast(`[ok] updated model -> ${model} [think: ${level}]`);
    return true;
  }

  async setInteractionMode(threadId: string, mode: InteractionMode): Promise<boolean> {
    if (!this.dispatch("thread.interaction-mode.set", "cmd-imode", { threadId, interactionMode: mode })) return false;
    this.rpc.toast(`[ok] switched mode -> ${mode === "plan" ? "Plan Mode" : "Build Mode"}`);
    return true;
  }

  async setRuntimeMode(threadId: string, mode: PermissionMode): Promise<boolean> {
    const runtimeMode = runtimeModeFor(mode);
    if (!this.dispatch("thread.runtime-mode.set", "cmd-rmode", { threadId, runtimeMode })) return false;
    this.rpc.toast(`[ok] supervision -> ${runtimeMode}`);
    return true;
  }
}
