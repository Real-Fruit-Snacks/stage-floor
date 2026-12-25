/* One thread's messages, tool calls, plans and requests as studio turns. */

import type { T3ThreadProjection, T3TurnItem } from "./wire.ts";
import { formatShortAgentId } from "./shell.ts";
import type { Checkpoint, PendingQuestionRequest, ThreadTurn, UserInputQuestion } from "../types";

function formatClockTime(iso?: string | null): string {
  if (!iso) return new Date().toTimeString().slice(0, 8);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(11, 19) || new Date().toTimeString().slice(0, 8);
  return d.toTimeString().slice(0, 8);
}

function trimToolBody(raw: string, maxLen = 1400): string {
  const clean = raw.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}\n... (${clean.length - maxLen} chars truncated)`;
}

export function applyTextDeltaAtOffset(prev: string | undefined, offset: number, chunk: string): string {
  const base = typeof prev === "string" ? prev : "";
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.min(base.length, Math.floor(offset))) : base.length;
  return `${base.slice(0, safeOffset)}${chunk}`;
}

function stringifyToolPayload(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (typeof val === "string") return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export function normalizeToolStatus(
  raw?: string
): "pending" | "running" | "waiting" | "completed" | "failed" | "cancelled" {
  const s = String(raw ?? "").toLowerCase();
  if (s === "running" || s === "in_progress") return "running";
  if (s === "pending" || s === "queued") return "pending";
  if (s === "waiting") return "waiting";
  if (s === "failed" || s === "error") return "failed";
  if (s === "cancelled" || s === "interrupted") return "cancelled";
  return "completed";
}

function classifyDynamicToolKind(toolName?: string | null): "read" | "edit" | "bash" | "tool" {
  const t = String(toolName ?? "").toLowerCase();
  if (t.startsWith("mcp:") || t.startsWith("mcp__")) return "tool";
  if (/bash|shell|exec|terminal|command|run_/.test(t)) return "bash";
  if (/edit|write|patch|replace|create_file|delete_file|multi_replace/.test(t)) return "edit";
  if (/read|grep|glob|find|search|list|view|ls|cat|inspect/.test(t)) return "read";
  return "tool";
}

function parseIsoMs(raw?: string | null): number | undefined {
  if (!raw) return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : undefined;
}

/** Map a T3 Code Orchestration V2 thread projection (`MX`) into Stage Floor timeline turns, git checkpoints & interactive questions. */
export function mapT3ThreadProjectionToTimeline(
  threadId: string,
  projection: T3ThreadProjection,
  meta?: { agentName?: string; worktree?: string }
): { turns: ThreadTurn[]; checkpoints: Checkpoint[]; questions: PendingQuestionRequest[] } {
  // 1. Checkpoints (ordered oldest -> newest, marking latest ready checkpoint as [head])
  const rawCheckpoints = [...(projection.checkpoints ?? [])]
    .filter((c) => c && typeof c.id === "string" && c.status !== "missing")
    .sort((a, b) => {
      const oa = a.ordinalWithinScope ?? Number.MAX_SAFE_INTEGER;
      const ob = b.ordinalWithinScope ?? Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return String(a.capturedAt ?? "").localeCompare(String(b.capturedAt ?? ""));
    });

  let headIdx = -1;
  for (let i = rawCheckpoints.length - 1; i >= 0; i--) {
    if (rawCheckpoints[i].status === "ready" || !rawCheckpoints[i].status) {
      headIdx = i;
      break;
    }
  }

  const checkpoints: Checkpoint[] = rawCheckpoints.map((c, idx) => {
    const files = c.files ?? [];
    const fileCount = c.filesTotal?.count ?? files.length;
    const adds = c.filesTotal?.additions ?? files.reduce((s, f) => s + (f.additions ?? 0), 0);
    const dels = c.filesTotal?.deletions ?? files.reduce((s, f) => s + (f.deletions ?? 0), 0);
    const samplePaths = files
      .slice(0, 2)
      .map((f) => String(f.path ?? "").split(/[\\/]/).pop())
      .filter(Boolean);
    const summary =
      samplePaths.length > 0
        ? `Snapshot: ${samplePaths.join(", ")}${fileCount > samplePaths.length ? ` +${fileCount - samplePaths.length} more` : ""}`
        : c.ref
          ? `Checkpoint ${String(c.ref).slice(0, 12)}`
          : `Git checkpoint #${idx + 1}`;
    const stats =
      fileCount > 0 || adds > 0 || dels > 0
        ? `${fileCount} file${fileCount === 1 ? "" : "s"} · +${adds} -${dels}`
        : c.status && c.status !== "ready"
          ? `status: ${c.status}`
          : "clean snapshot";
    return {
      id: c.id,
      num: typeof c.ordinalWithinScope === "number" ? c.ordinalWithinScope + 1 : idx + 1,
      turnCount:
        typeof c.appRunOrdinal === "number"
          ? c.appRunOrdinal
          : typeof c.ordinalWithinScope === "number"
            ? c.ordinalWithinScope
            : undefined,
      agentId: threadId,
      scopeId: c.scopeId ?? "thread",
      time: formatClockTime(c.capturedAt),
      summary,
      stats,
      isHead: idx === headIdx
    };
  });

  // 2. Timeline turns from visibleTurnItems / turnItems + messages fallback
  const unwrappedVisible: T3TurnItem[] = Array.isArray(projection.visibleTurnItems) && projection.visibleTurnItems.length > 0
    ? [...projection.visibleTurnItems]
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((v) => v?.item)
        .filter((item): item is T3TurnItem => Boolean(item && typeof item.id === "string"))
    : [];

  const rawTurnItems = (projection.turnItems ?? []).filter(
    (item): item is T3TurnItem => Boolean(item && typeof item.id === "string")
  );
  const hasExplicitOrdinals = rawTurnItems.some((item) => typeof item.ordinal === "number");
  const orderedItems: T3TurnItem[] =
    unwrappedVisible.length > 0
      ? unwrappedVisible
      : hasExplicitOrdinals
        ? [...rawTurnItems].sort((a, b) => {
            const oa = a.ordinal ?? Number.MAX_SAFE_INTEGER;
            const ob = b.ordinal ?? Number.MAX_SAFE_INTEGER;
            return oa - ob;
          })
        : rawTurnItems;

  const turns: ThreadTurn[] = [];
  const questions: PendingQuestionRequest[] = [];
  const runtimeReqById = new Map<string, { status?: string; answers?: Record<string, string | string[]> }>();
  for (const rr of projection.runtimeRequests ?? []) {
    const rrId = rr?.id ?? rr?.requestId;
    if (rrId) runtimeReqById.set(rrId, rr);
  }
  const representedMessageIds = new Set<string>();
  const agentTurnByRun = new Map<string, ThreadTurn>();
  let lastAgentTurn: ThreadTurn | null = null;

  const ensureAgentTurn = (item: T3TurnItem): ThreadTurn => {
    const runKey = item.runId ? `run:${item.runId}` : null;
    if (runKey && agentTurnByRun.has(runKey)) {
      const existing = agentTurnByRun.get(runKey)!;
      lastAgentTurn = existing;
      return existing;
    }
    if (!runKey && lastAgentTurn && turns[turns.length - 1] === lastAgentTurn) {
      return lastAgentTurn;
    }
    const created: ThreadTurn = {
      id: item.messageId || (item.runId ? `turn-${item.runId}` : `turn-${item.id}`),
      agentId: threadId,
      role: "agent",
      timestamp: formatClockTime(item.startedAt ?? item.completedAt ?? item.updatedAt),
      startedAtMs: parseIsoMs(item.startedAt ?? item.updatedAt),
      text: "",
      tools: []
    };
    turns.push(created);
    if (runKey) agentTurnByRun.set(runKey, created);
    lastAgentTurn = created;
    return created;
  };

  for (const item of orderedItems) {
    if (item.type === "user_message") {
      const text = (item.text ?? "").trim();
      if (!text) continue;
      const msgId = item.messageId || item.id;
      representedMessageIds.add(msgId);
      turns.push({
        id: msgId,
        agentId: threadId,
        role: "operator",
        timestamp: formatClockTime(item.startedAt ?? item.updatedAt),
        text
      });
      lastAgentTurn = null;
      continue;
    }

    if (item.type === "assistant_message") {
      const text = (item.text ?? "").trim();
      const msgId = item.messageId || item.id;
      representedMessageIds.add(msgId);
      if (!text && !item.streaming) continue;
      const target = ensureAgentTurn(item);
      target.text = target.text ? `${target.text}\n\n${text}` : text;
      if (item.streaming) {
        target.streaming = true;
        target.activeActivity = "Streaming reply...";
      }
      continue;
    }

    if (item.type === "reasoning") {
      const thought = (item.text ?? "").trim();
      if (!thought && !item.streaming) continue;
      const target = ensureAgentTurn(item);
      target.thinking = target.thinking ? `${target.thinking}\n\n${thought}` : thought || "reasoning...";
      if (item.streaming) {
        target.streaming = true;
        target.activeActivity = "Reasoning...";
      }
      continue;
    }

    if (item.type === "command_execution") {
      const cmd = (typeof item.input === "string" ? item.input : item.title ?? stringifyToolPayload(item.input)).trim();
      if (!cmd) continue;
      const target = ensureAgentTurn(item);
      const status = normalizeToolStatus(item.status);
      const isLive = status === "running" || status === "pending" || status === "waiting";
      const summary =
        typeof item.exitCode === "number"
          ? `exit ${item.exitCode}`
          : item.outputIndicatesFailure
            ? "failed"
            : status;
      const outStr = typeof item.output === "string" ? item.output : stringifyToolPayload(item.output);
      const body = outStr.trim() ? trimToolBody(outStr, 4000) : `$ ${cmd}`;
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "bash",
        label: cmd.length > 68 ? `${cmd.slice(0, 68)}...` : cmd,
        summary,
        body,
        status,
        runnable: cmd,
        detailOmitted: Boolean(item.outputOmitted && !outStr.trim()),
        liveOutput: isLive && Boolean(outStr.trim())
      });
      if (isLive) {
        target.streaming = true;
        target.activeActivity = `Running ${cmd.slice(0, 42)}`;
      }
      continue;
    }

    if (item.type === "file_change") {
      const fname = item.fileName || item.changes?.[0]?.path || item.title || "file";
      const target = ensureAgentTurn(item);
      const status = normalizeToolStatus(item.status);
      const addDel =
        typeof item.additions === "number" || typeof item.deletions === "number"
          ? `+${item.additions ?? 0} -${item.deletions ?? 0}`
          : status;
      const diffBody =
        item.diffStr?.trim() ||
        (item.changes && item.changes.length > 0
          ? item.changes.map((ch) => `${ch.operation ?? "edit"} ${ch.path ?? ""}`).join("\n")
          : item.newStr?.trim() || fname);
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "edit",
        label: fname,
        summary: addDel,
        body: trimToolBody(diffBody, 4000),
        status,
        detailOmitted: Boolean(!item.diffStr?.trim() && !item.newStr?.trim())
      });
      if (status === "running" || status === "pending") {
        target.streaming = true;
        target.activeActivity = `Editing ${fname.split(/[\\/]/).pop() ?? fname}`;
      }
      continue;
    }

    if (item.type === "dynamic_tool") {
      const rawName = (item.toolName || item.title || "tool").trim();
      const target = ensureAgentTurn(item);
      const status = normalizeToolStatus(item.status);
      const isLive = status === "running" || status === "pending" || status === "waiting";
      const inputStr = stringifyToolPayload(item.input).trim();
      const outputStr = stringifyToolPayload(item.output).trim();
      const sections: string[] = [];
      if (item.viewedImagePath) sections.push(`image: ${item.viewedImagePath}`);
      if (inputStr && inputStr !== "{}") sections.push(`input:\n${trimToolBody(inputStr, 1400)}`);
      if (outputStr) sections.push(`output:\n${trimToolBody(outputStr, 2200)}`);
      const body = sections.length > 0 ? sections.join("\n\n") : rawName;
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: classifyDynamicToolKind(rawName),
        label: rawName.length > 68 ? `${rawName.slice(0, 68)}...` : rawName,
        summary: status,
        body,
        status,
        detailOmitted: Boolean(item.outputOmitted && !outputStr)
      });
      if (isLive) {
        target.streaming = true;
        target.activeActivity = `Calling ${rawName.slice(0, 38)}`;
      }
      continue;
    }

    if (item.type === "subagent") {
      const target = ensureAgentTurn(item);
      const status = normalizeToolStatus(item.status);
      const isLive = status === "running" || status === "pending" || status === "waiting";
      const label = (item.title || `${item.driver ?? "subagent"} helper`).trim();
      const parts: string[] = [];
      if (item.prompt?.trim()) parts.push(`prompt:\n${trimToolBody(item.prompt, 1200)}`);
      if (item.progress?.trim()) parts.push(`progress:\n${trimToolBody(item.progress, 1200)}`);
      if (item.result?.trim()) parts.push(`result:\n${trimToolBody(item.result, 1800)}`);
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "subagent",
        label: label.length > 68 ? `${label.slice(0, 68)}...` : label,
        summary: status,
        body: parts.length > 0 ? parts.join("\n\n") : `Delegated ${item.driver ?? "subagent"} (${status})`,
        status,
        childThreadId: item.childThreadId ?? null,
        detailOmitted: Boolean((item.promptOmitted && !item.prompt?.trim()) || (item.resultOmitted && !item.result?.trim()))
      });
      if (isLive) {
        target.streaming = true;
        target.activeActivity = `Subagent: ${label.slice(0, 38)}`;
      }
      continue;
    }

    if (item.type === "file_search" || item.type === "web_search") {
      const target = ensureAgentTurn(item);
      const status = normalizeToolStatus(item.status);
      const queryLabel =
        item.type === "file_search"
          ? `search ${item.pattern ?? item.title ?? ""}`.trim()
          : `web ${(item.patterns ?? []).join(", ") || item.title || ""}`.trim();
      const hits = item.results ?? [];
      const body =
        hits.length > 0
          ? hits
              .slice(0, 12)
              .map((r) =>
                r.fileName
                  ? `${r.fileName}${r.line ? `:${r.line}` : ""}${r.preview ? ` — ${r.preview.trim()}` : ""}`
                  : `${r.title ?? r.url ?? "result"}${r.snippet ? ` — ${r.snippet.trim()}` : ""}`
              )
              .join("\n")
          : queryLabel;
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "read",
        label: queryLabel.slice(0, 68),
        summary: status === "running" || status === "pending" ? status : `${hits.length} hit${hits.length === 1 ? "" : "s"}`,
        body: trimToolBody(body),
        status
      });
      if (status === "running" || status === "pending") {
        target.streaming = true;
        target.activeActivity = queryLabel.slice(0, 42);
      }
      continue;
    }

    if (item.type === "proposed_plan" && item.markdown?.trim()) {
      const target = ensureAgentTurn(item);
      target.proposedPlan = {
        planId: item.planId || item.id,
        markdown: item.markdown.trim(),
        streaming: Boolean(item.streaming),
        status: item.status ?? "draft"
      };
      if (item.streaming) target.streaming = true;
      continue;
    }

    if (item.type === "todo_list" && Array.isArray(item.steps) && item.steps.length > 0) {
      const target = ensureAgentTurn(item);
      target.todoList = {
        planId: item.planId,
        explanation: item.explanation?.trim() || undefined,
        steps: item.steps.map((s, idx) => ({
          id: s.id || `step-${idx + 1}`,
          text: String(s.text ?? s.step ?? "").trim(),
          status:
            s.status === "completed"
              ? "completed"
              : s.status === "running" || s.status === "in_progress"
                ? "running"
                : "pending"
        }))
      };
      continue;
    }

    if (item.type === "user_input_request" && Array.isArray(item.questions) && item.questions.length > 0) {
      const reqId = item.requestId || item.id;
      const rr = runtimeReqById.get(reqId);
      const answers = item.questionAnswer?.answers ?? rr?.answers;
      const status: PendingQuestionRequest["status"] =
        rr?.status === "cancelled" || rr?.status === "expired" || item.status === "cancelled"
          ? "dismissed"
          : answers || rr?.status === "resolved" || item.status === "completed"
            ? "answered"
            : "pending";
      const normalizedQuestions: UserInputQuestion[] = item.questions
        .filter((q) => q && (q.question || q.header))
        .map((q, qi) => ({
          id: q.id || `q-${qi + 1}`,
          header: q.header?.trim() || `Question ${qi + 1}`,
          question: q.question?.trim() || q.header?.trim() || "Please choose an option",
          options: (q.options ?? [])
            .filter((o) => o && o.label)
            .map((o) => ({
              label: String(o.label),
              description: o.description ? String(o.description) : undefined,
              value: o.value ? String(o.value) : undefined,
              preview: o.preview ? String(o.preview) : undefined
            })),
          multiSelect: Boolean(q.multiSelect),
          minSelections: typeof q.minSelections === "number" ? q.minSelections : undefined,
          allowCustomAnswer: q.allowCustomAnswer !== false,
          initialAnswer: typeof q.initialAnswer === "string" ? q.initialAnswer : undefined,
          required: q.required !== false
        }));
      if (normalizedQuestions.length > 0) {
        const reqObj: PendingQuestionRequest = {
          id: reqId,
          agentId: threadId,
          agentName: meta?.agentName || formatShortAgentId(threadId),
          worktree: meta?.worktree || "main",
          questions: normalizedQuestions,
          status,
          answers,
          age: formatClockTime(item.startedAt ?? item.updatedAt)
        };
        const target = ensureAgentTurn(item);
        target.userInputRequest = reqObj;
        questions.push(reqObj);
      }
      continue;
    }

    if (item.type === "error") {
      const errMsg =
        typeof item.failure === "string"
          ? item.failure
          : item.failure?.message || item.message || "Agent turn error";
      const target = ensureAgentTurn(item);
      target.tools = target.tools ?? [];
      target.tools.push({
        kind: "bash",
        label: "error",
        summary: typeof item.failure === "object" && item.failure?.code ? item.failure.code : "failed",
        body: trimToolBody(errMsg)
      });
      continue;
    }

    if (item.type === "system_notice" && item.message?.trim()) {
      const target = ensureAgentTurn(item);
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "notice",
        label: "system_notice",
        summary: item.level ?? "info",
        body: trimToolBody(item.message),
        status: "completed"
      });
      continue;
    }

    if (item.type === "compaction") {
      const target = ensureAgentTurn(item);
      const tokens =
        typeof item.beforeTokenCount === "number" && typeof item.afterTokenCount === "number"
          ? `${item.beforeTokenCount.toLocaleString()} -> ${item.afterTokenCount.toLocaleString()} tok`
          : "compacted";
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "notice",
        label: "context compaction",
        summary: tokens,
        body: item.summary?.trim() || `Compacted thread context (${tokens})`,
        status: normalizeToolStatus(item.status)
      });
      continue;
    }

    if (item.type === "handoff") {
      const target = ensureAgentTurn(item);
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "notice",
        label: `handoff${item.toModel ? ` -> ${item.toModel}` : ""}`,
        summary: item.strategy ?? "context",
        body: item.summary?.trim() || `Context handoff (${item.strategy ?? "summary"})`,
        status: "completed"
      });
      continue;
    }

    if (item.type === "notification" && (item.title?.trim() || item.message?.trim() || item.detail?.trim())) {
      const target = ensureAgentTurn(item);
      target.tools = target.tools ?? [];
      target.tools.push({
        id: item.id,
        kind: "notice",
        label: (item.title || "notification").trim(),
        summary: item.level ?? "notice",
        body: trimToolBody((item.detail || item.message || item.title || "").trim()),
        status: "completed"
      });
    }
  }

  // Fallback / supplement from projection.messages for any messages not represented in turnItems
  const rawMessages = [...(projection.messages ?? [])]
    .filter((m) => m && typeof m.id === "string" && !representedMessageIds.has(m.id))
    .sort((a, b) => String(a.createdAt ?? a.updatedAt ?? "").localeCompare(String(b.createdAt ?? b.updatedAt ?? "")));

  for (const m of rawMessages) {
    const text = (m.text ?? "").trim();
    if (!text && !m.streaming) continue;
    const role: "operator" | "agent" = m.role === "user" ? "operator" : "agent";
    if (role === "agent" && m.runId && agentTurnByRun.has(`run:${m.runId}`)) {
      const existing = agentTurnByRun.get(`run:${m.runId}`)!;
      if (!existing.text) existing.text = text;
      if (m.streaming) existing.streaming = true;
      continue;
    }
    turns.push({
      id: m.id,
      agentId: threadId,
      role,
      timestamp: formatClockTime(m.createdAt ?? m.updatedAt),
      text,
      streaming: Boolean(m.streaming) || undefined
    });
  }

  // Strip empty tools arrays for clean rendering
  for (const t of turns) {
    if (t.tools && t.tools.length === 0) {
      delete t.tools;
    }
  }

  return { turns, checkpoints, questions };
}
