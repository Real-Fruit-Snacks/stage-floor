import { ActionLabel } from "./ActionLabel";
import { useState } from "react";
import type {
  PendingQuestionRequest,
  ProposedPlanItem,
  TodoListItem,
  UserInputQuestion
} from "../transport/types";
import { UiIcon } from "./NavIcon";
import { RfsCodeBlock } from "./RfsCodeBlock";

interface QuestionCardProps {
  request: PendingQuestionRequest;
  compact?: boolean;
  onSubmit: (requestId: string, answers: Record<string, string | string[]>) => Promise<boolean> | boolean | void;
  onDismiss?: (requestId: string) => Promise<boolean> | boolean | void;
}

export function InteractiveQuestionCard({ request, compact = false, onSubmit, onDismiss }: QuestionCardProps) {
  const [selected, setSelected] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const q of request.questions) {
      if (q.initialAnswer) init[q.id] = [q.initialAnswer];
    }
    return init;
  });
  const [customText, setCustomText] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const isPending = request.status === "pending";

  const toggleOption = (q: UserInputQuestion, val: string) => {
    if (!isPending) return;
    setSelected((prev) => {
      const cur = prev[q.id] ?? [];
      if (q.multiSelect) {
        const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
        return { ...prev, [q.id]: next };
      }
      return { ...prev, [q.id]: [val] };
    });
    if (!q.multiSelect) {
      setCustomText((prev) => ({ ...prev, [q.id]: "" }));
    }
  };

  const buildAnswers = (): Record<string, string | string[]> => {
    const out: Record<string, string | string[]> = {};
    for (const q of request.questions) {
      const custom = (customText[q.id] ?? "").trim();
      const picks = selected[q.id] ?? [];
      if (q.multiSelect) {
        const merged = custom ? [...picks, custom] : picks;
        if (merged.length > 0) out[q.id] = merged;
      } else if (custom) {
        out[q.id] = custom;
      } else if (picks[0]) {
        out[q.id] = picks[0];
      }
    }
    return out;
  };

  const canSubmit = request.questions.every((q) => {
    if (q.required === false) return true;
    const custom = (customText[q.id] ?? "").trim();
    const picks = selected[q.id] ?? [];
    if (q.multiSelect) {
      const total = picks.length + (custom ? 1 : 0);
      return total >= Math.max(1, q.minSelections ?? 1);
    }
    return Boolean(custom || picks[0]);
  });

  if (!isPending) {
    const summaryPairs = Object.entries(request.answers ?? {});
    return (
      <div className="t3-question-card is-resolved">
        <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
          <span className={`rfs-badge ${request.status === "answered" ? "b-ok" : ""}`}>
            <span className="k">[{request.status}]</span> {request.questions[0]?.header ?? "Agent Question"}
          </span>
          <span className="mono mute" style={{ fontSize: 11 }}>{request.age}</span>
        </div>
        {summaryPairs.length > 0 && (
          <div className="mono" style={{ fontSize: 11, color: "var(--rfs-mute)", display: "grid", gap: 3 }}>
            {summaryPairs.map(([k, v]) => (
              <div key={k}>
                <strong className="t-steel">{k}:</strong> {Array.isArray(v) ? v.join(", ") : v}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`t3-question-card ${compact ? "is-compact" : ""}`} role="region" aria-label={`Question from ${request.agentName}`}>
      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
        <span className="rfs-badge b-steel">
          <span className="k">[?]</span> question · {request.agentName} ({request.worktree})
        </span>
        <span className="mono mute" style={{ fontSize: 11 }}>{request.age}</span>
      </div>

      <div style={{ display: "grid", gap: compact ? 10 : 12 }}>
        {request.questions.map((q) => {
          const picks = selected[q.id] ?? [];
          const customVal = customText[q.id] ?? "";
          return (
            <div key={q.id} style={{ display: "grid", gap: 6 }}>
              <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
                <span className="mono t-steel" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" }}>
                  {q.header}
                </span>
                {q.multiSelect && (
                  <span className="mono mute" style={{ fontSize: 11 }}>select one or more</span>
                )}
              </div>
              <div style={{ fontSize: compact ? 12 : 13, fontWeight: 600, lineHeight: 1.4 }}>{q.question}</div>

              {q.options.length > 0 && (
                <div className="t3-q-options">
                  {q.options.map((opt, idx) => {
                    const optVal = opt.value ?? opt.label;
                    const isPicked = picks.includes(optVal) && (q.multiSelect || !customVal.trim());
                    return (
                      <button
                        key={`${q.id}-${idx}`}
                        type="button"
                        className={`t3-q-opt ${isPicked ? "is-selected" : ""}`}
                        aria-pressed={isPicked}
                        onClick={() => toggleOption(q, optVal)}
                      >
                        <span className={`t3-q-dot ${q.multiSelect ? "is-multi" : ""} ${isPicked ? "is-selected" : ""}`} aria-hidden="true">
                          {isPicked ? "✓" : ""}
                        </span>
                        <span style={{ display: "grid", gap: 2, minWidth: 0, textAlign: "left" }}>
                          <span style={{ fontWeight: 600, fontSize: compact ? 12 : 13 }}>{opt.label}</span>
                          {opt.description && (
                            <span className="mute" style={{ fontSize: 11, lineHeight: 1.35 }}>{opt.description}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {q.allowCustomAnswer !== false && (
                <input
                  className="rfs-input"
                  style={{ width: "100%", fontSize: 12 }}
                  value={customVal}
                  placeholder="Or type a custom answer..."
                  aria-label={`Custom answer for ${q.header}`}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCustomText((prev) => ({ ...prev, [q.id]: v }));
                    if (!q.multiSelect && v.trim()) {
                      setSelected((prev) => ({ ...prev, [q.id]: [] }));
                    }
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
        {onDismiss && (
          <button
            className="rfs-btn rfs-btn-outline"
            type="button"
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                await onDismiss(request.id);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            Dismiss
          </button>
        )}
        <button
          className="rfs-btn rfs-btn-horizon"
          type="button"
          disabled={!canSubmit || submitting}
          onClick={async () => {
            if (!canSubmit || submitting) return;
            setSubmitting(true);
            try {
              await onSubmit(request.id, buildAnswers());
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <span><ActionLabel labels={["Submit Answer", "Sending..."]} current={submitting} /></span>
          <UiIcon name="arrow-right" size={12} />
        </button>
      </div>
    </div>
  );
}

export function TodoListCard({ todo }: { todo: TodoListItem }) {
  const doneCount = todo.steps.filter((s) => s.status === "completed").length;
  return (
    <div className="t3-todo-card">
      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
        <span className="rfs-badge b-steel">
          <span className="k">[todo]</span> {todo.explanation ?? "Execution Checklist"}
        </span>
        <span className="mono t-ok" style={{ fontSize: 11, fontWeight: 700 }}>
          {doneCount}/{todo.steps.length} done
        </span>
      </div>
      <div style={{ display: "grid", gap: 5 }}>
        {todo.steps.map((s) => (
          <div key={s.id} className="t3-todo-row">
            <span
              className={`mono ${s.status === "completed" ? "t-ok" : s.status === "running" ? "t-beacon" : "mute"}`}
              style={{ fontSize: 11, fontWeight: 700, flexShrink: 0, whiteSpace: "pre" }}
            >
              {s.status === "completed" ? "[ok]" : s.status === "running" ? "[>>]" : "[  ]"}
            </span>
            <span
              style={{
                fontSize: 12,
                color: s.status === "completed" ? "var(--rfs-mute)" : "var(--rfs-text)",
                textDecoration: s.status === "completed" ? "line-through" : "none"
              }}
            >
              {s.text}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface PlanCardProps {
  plan: ProposedPlanItem;
  onImplement: (planId: string) => Promise<boolean> | boolean | void;
  onRequestRevision?: (planId: string) => void;
}

export function ProposedPlanCard({ plan, onImplement, onRequestRevision }: PlanCardProps) {
  const [approving, setApproving] = useState(false);
  const [implemented, setImplemented] = useState(false);
  const isImplemented = implemented || plan.status === "completed" || plan.status === "superseded";

  return (
    <div className="t3-plan-card" role="region" aria-label="Proposed implementation plan">
      <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
        <span className="rfs-badge b-beacon">
          <span className="k">[plan]</span> {plan.streaming ? "drafting plan..." : plan.status === "superseded" ? "plan superseded" : isImplemented ? "plan approved" : "proposed plan"}
        </span>
        <span className="mono mute" style={{ fontSize: 11 }}>{plan.planId}</span>
      </div>
      <RfsCodeBlock code={plan.markdown} lang="markdown" className="t3-plan-body" />
      {!plan.streaming && !isImplemented && (
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          {onRequestRevision && (
            <button
              className="rfs-btn rfs-btn-outline"
              type="button"
              onClick={() => onRequestRevision(plan.planId)}
            >
              Request Changes
            </button>
          )}
          <button
            className="rfs-btn rfs-btn-horizon"
            type="button"
            disabled={approving}
            onClick={async () => {
              setApproving(true);
              try {
                const res = await onImplement(plan.planId);
                if (res !== false) setImplemented(true);
              } finally {
                setApproving(false);
              }
            }}
          >
            <span>{approving ? "Starting..." : "Approve & Implement Plan"}</span>
            <UiIcon name="arrow-right" size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
