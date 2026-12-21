import { ActionLabel } from "./ActionLabel";
import { useState } from "react";
import { useVoiceDictation } from "../engine/voice";
import type { ApprovalGate, PendingQuestionRequest } from "../transport/types";

const SWIPE_THRESHOLD_PX = 84;

export function PocketTriageDeck({
  gates,
  questions,
  onResolveGate,
  onJumpToQuestion,
  onJumpToAgent
}: {
  gates: ApprovalGate[];
  questions: PendingQuestionRequest[];
  onResolveGate: (gateId: string, decision: "approved" | "denied", always?: boolean) => void;
  onJumpToQuestion: (agentId: string) => void;
  onJumpToAgent: (agentId: string) => void;
}) {
  const pendingGates = gates.filter((g) => g.status === "pending");
  const pendingQuestions = questions.filter((q) => q.status === "pending");
  const totalPending = pendingGates.length + pendingQuestions.length;

  const [dragX, setDragX] = useState(0);
  const [dragStartX, setDragStartX] = useState<number | null>(null);
  const [dragGateId, setDragGateId] = useState<string | null>(null);
  const [resolvingGateId, setResolvingGateId] = useState<string | null>(null);

  if (totalPending === 0) return null;

  const topGate = pendingGates[0] ?? null;
  const topQuestion = !topGate ? pendingQuestions[0] ?? null : null;

  const triggerResolve = (gateId: string, decision: "approved" | "denied", always = false) => {
    if (resolvingGateId === gateId) return;
    setResolvingGateId(gateId);
    onResolveGate(gateId, decision, always);
    window.setTimeout(() => {
      setResolvingGateId((cur) => (cur === gateId ? null : cur));
    }, 600);
  };

  const swipeIntent: "approve" | "deny" | "idle" =
    dragX >= SWIPE_THRESHOLD_PX ? "approve" : dragX <= -SWIPE_THRESHOLD_PX ? "deny" : "idle";

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!topGate) return;
    // Ignore button clicks inside the card
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragStartX(e.clientX);
    setDragGateId(topGate.id);
    setDragX(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartX === null) return;
    setDragX(Math.max(-160, Math.min(160, e.clientX - dragStartX)));
  };

  const handlePointerEnd = () => {
    if (dragStartX === null) return;
    // Only commit if the exact gate grabbed at pointerdown is still at the top of the deck
    if (topGate && dragGateId === topGate.id) {
      if (dragX >= SWIPE_THRESHOLD_PX) {
        triggerResolve(topGate.id, "approved", false);
      } else if (dragX <= -SWIPE_THRESHOLD_PX) {
        triggerResolve(topGate.id, "denied");
      }
    }
    setDragStartX(null);
    setDragGateId(null);
    setDragX(0);
  };

  const handlePointerCancel = () => {
    setDragStartX(null);
    setDragGateId(null);
    setDragX(0);
  };

  return (
    <section className="pocket-triage-deck" data-testid="pocket-triage-deck" aria-label="Swipe-to-Triage approval deck">
      <div className="row" style={{ justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <span className="rfs-badge b-warn">
            <span className="k">[triage]</span> {totalPending} pending
          </span>
          <span className="mono mute" style={{ fontSize: 11 }}>
            {topGate ? "Swipe right -> Approve · Swipe left -> Deny" : "Tap to answer agent question"}
          </span>
        </div>
        <span className="mono mute" style={{ fontSize: 11 }}>
          1 / {totalPending}
        </span>
      </div>

      {topGate && (
        <div
          className={`pocket-triage-card intent-${swipeIntent}`}
          style={{
            transform: `translateX(${dragX}px) rotate(${dragX * 0.035}deg)`,
            transition: dragStartX === null ? "transform 180ms ease" : "none"
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerCancel}
        >
          <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <div className="row" style={{ gap: 6 }}>
              <strong style={{ fontSize: 13 }}>{topGate.agentName}</strong>
              <span className="mono mute" style={{ fontSize: 11 }}>{topGate.worktree}</span>
              {topGate.hostLabel && (
                <span className="rfs-badge b-steel">
                  <span className="k">{topGate.hostLabel}</span>
                </span>
              )}
            </div>
            <span className={`rfs-badge ${swipeIntent === "approve" ? "b-ok" : swipeIntent === "deny" ? "b-fail" : "b-steel"}`}>
              <span className="k">
                {swipeIntent === "approve" ? "RELEASE -> APPROVE" : swipeIntent === "deny" ? "RELEASE -> DENY" : "[scope]"}
              </span>
              {swipeIntent === "idle" ? ` ${topGate.scope}` : ""}
            </span>
          </div>

          <div className="pocket-triage-cmd mono">{topGate.command}</div>

          <div className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "space-between" }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="rfs-btn rfs-btn-steel"
                disabled={resolvingGateId === topGate.id}
                onClick={() => triggerResolve(topGate.id, "approved", false)}
              >
                Approve Once
              </button>
              <button
                type="button"
                className="rfs-btn"
                disabled={resolvingGateId === topGate.id}
                onClick={() => triggerResolve(topGate.id, "approved", true)}
              >
                Always Allow
              </button>
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                disabled={resolvingGateId === topGate.id}
                onClick={() => triggerResolve(topGate.id, "denied")}
              >
                Deny
              </button>
            </div>
            <button
              type="button"
              className="rfs-btn rfs-btn-sm"
              onClick={() => onJumpToAgent(topGate.agentId)}
            >
              Inspect Thread
            </button>
          </div>
        </div>
      )}

      {topQuestion && (
        <div className="pocket-triage-card">
          <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <strong>{topQuestion.agentName} needs your decision</strong>
            <span className="rfs-badge b-steel">
              <span className="k">[question]</span> {topQuestion.questions.length} prompt{topQuestion.questions.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="mono" style={{ fontSize: 12 }}>
            {topQuestion.questions[0]?.question}
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="rfs-btn rfs-btn-primary"
              onClick={() => onJumpToQuestion(topQuestion.agentId)}
            >
              Answer in Thread
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Compact mobile/pocket Push-to-Talk Director bar aimed directly at ORCH-01 (Director Swarm).
 */
export function PocketDirectorBar({
  pendingGateCount,
  onSendToDirector,
  onOpenInbox
}: {
  pendingGateCount: number;
  onSendToDirector: (text: string) => void;
  onOpenInbox: () => void;
}) {
  const [draft, setDraft] = useState("");
  const voice = useVoiceDictation({
    onTranscript: (transcript) => {
      setDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
    }
  });

  const submit = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSendToDirector(clean);
    setDraft("");
  };

  return (
    <div role="region" aria-label="Message the director" className="pocket-director-bar" data-testid="pocket-director-bar">
      <div className="row" style={{ gap: 6, width: "100%" }}>
        <button
          type="button"
          className={`rfs-btn rfs-btn-sm ${voice.listening ? "rfs-btn-primary" : ""}`}
          onClick={voice.toggle}
          disabled={!voice.supported}
          title={voice.supported ? "Push-to-Talk to Director (ORCH-01)" : "Voice dictation unavailable in this browser"}
          aria-pressed={voice.listening} aria-label={voice.listening ? "Stop voice input" : "Mic for director"}
        >
          <ActionLabel labels={["Mic", "Stop"]} current={voice.listening} />
        </button>
        <input
          className="rfs-input"
          style={{ flex: 1, minHeight: "var(--studio-control)", fontSize: 12 }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask…"
          aria-label="Ask Director"
        />
        <button type="button" className="rfs-btn rfs-btn-primary rfs-btn-sm" disabled={!draft.trim()} onClick={submit}>
          Send
        </button>
        {pendingGateCount > 0 && (
          <button
            type="button"
            className="rfs-btn rfs-btn-sm"
            style={{ borderColor: "var(--rfs-warn)", color: "var(--rfs-warn)" }}
            aria-label={`Open ${pendingGateCount} requests`}
            onClick={onOpenInbox}
          >
            <span aria-hidden="true">[!{pendingGateCount}]</span>
          </button>
        )}
      </div>
    </div>
  );
}
