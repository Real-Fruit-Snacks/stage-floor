/* Open questions and approvals in the split layout. */

import { InteractiveQuestionCard } from "../../components/QuestionAndPlanCards";
import { RfsCodeBlock } from "../../components/RfsCodeBlock";
import { getRepoSuiteTheme } from "../../engine/suites";
import type { ViewProps } from "./types";

export function SplitInbox({ studio, actions }: ViewProps) {
  const { visibleAgents, visibleGates, visibleQuestions, repos, repoSuites } = studio.model;
  const { handleRespondQuestion, handleDismissQuestion, handleResolveGate } = actions;

  return (
    <div style={{ display: "grid", gap: 8, whiteSpace: "normal" }}>
      {visibleQuestions
        .filter((q) => q.status === "pending")
        .map((q) => (
          <InteractiveQuestionCard
            key={q.id}
            request={q}
            compact
            onSubmit={(reqId, ans) => handleRespondQuestion(reqId, ans)}
            onDismiss={(reqId) => handleDismissQuestion(reqId)}
          />
        ))}
      {visibleGates.map((g) => {
        const gateAgent = visibleAgents.find((a) => a.id === g.agentId);
        const gateRepo = gateAgent?.repo;
        const gateSuite = gateAgent
          ? repoSuites.find((s) => (gateAgent.projectId ? s.projectId === gateAgent.projectId : s.repo === gateAgent.repo))
          : undefined;
        const gateTheme = gateSuite?.theme ?? (gateRepo ? getRepoSuiteTheme(gateRepo, Math.max(0, repos.indexOf(gateRepo))) : null);
        const gateLabel = gateSuite?.displayName ?? gateRepo;
        return (
          <div key={g.id} style={{ padding: "8px 10px", background: "var(--rfs-surface)", border: "1px solid var(--rfs-line)", borderLeft: `3px solid ${g.status === "pending" ? "var(--rfs-warn)" : g.status === "approved" ? "var(--rfs-ok)" : "var(--rfs-fail)"}`, borderRadius: 4, display: "grid", gap: 6 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 4 }}>
              <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                {gateTheme && gateLabel && (
                  <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px", borderColor: gateTheme.inkVar }}>
                    <span className="k" style={{ color: gateTheme.inkVar }}>[{gateTheme.floorLabel}]</span> {gateLabel}
                  </span>
                )}
                <strong>{g.agentName}</strong>
              </div>
              <span className={g.status === "pending" ? "t-warn" : g.status === "approved" ? "t-ok" : "t-fail"}>[{g.status}]</span>
            </div>
            <div style={{ fontSize: 12 }}>{g.title}</div>
            <div className="mute" style={{ fontSize: 11 }}>Worktree: {g.worktree} · Scope: {g.scope}</div>
            <RfsCodeBlock code={`$ ${g.command}`} lang="shell" inline style={{ fontSize: 11, padding: "5px 8px" }} />
            {g.status === "pending" && (
              <div className="row">
                <button className="rfs-btn rfs-btn-steel" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => void handleResolveGate(g.id, "approved", false)}>Approve</button>
                <button className="rfs-btn" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => void handleResolveGate(g.id, "approved", true)}>Always</button>
                <button className="rfs-btn rfs-btn-fault" type="button" style={{ padding: "3px 8px", fontSize: 11 }} onClick={() => void handleResolveGate(g.id, "denied", false)}>Deny</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
