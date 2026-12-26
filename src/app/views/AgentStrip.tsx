/* The row of agents under the floor in the split layout. */

import { AgentPortrait } from "../../components/AgentPortrait";
import { getRepoSuiteTheme, resolveFloorDisplayName } from "../../engine/suites";
import type { FloorAgent } from "../../transport/types";
import type { ViewProps } from "./types";

export function AgentStrip({ studio, actions }: ViewProps) {
  const { setNewAgentOpen } = studio.dialogs;
  const { prioritizedAgents } = studio.model;

  return (
    <div className="agent-strip">
      {prioritizedAgents.slice(0, 24).map((a) => <StripCard key={a.id} studio={studio} actions={actions} agent={a} />)}
      <button
        type="button"
        className="strip-card"
        style={{ alignItems: "center", justifyContent: "center", borderStyle: "dashed", minHeight: 62 }}
        onClick={() => setNewAgentOpen(true)}
      >
        <span className="mono">+ add agent</span>
      </button>
    </div>
  );
}

function StripCard({ studio, actions, agent: a }: ViewProps & { agent: FloorAgent }) {
  const { selectedId, setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { settings } = studio.workspace;
  const { selectedAgent, repos, repoSuites } = studio.model;
  const { openAgentContextMenu } = actions;
  const lit = Math.max(1, Math.round(a.ctxPct / 10));
  const aSuite = repoSuites.find((s) => (a.projectId ? s.projectId === a.projectId : s.repo === a.repo));
  const aTheme = aSuite?.theme ?? getRepoSuiteTheme(a.repo, Math.max(0, repos.indexOf(a.repo)));
  const aFloorName = aSuite?.displayName ?? resolveFloorDisplayName(a.repo, settings.floorDisplayNames);
  const isExplicit = a.id === selectedId;
  const isActiveTarget = a.id === selectedAgent.id;

  return (
    <button
      type="button"
      className={`strip-card ${isExplicit ? "is-selected" : ""}`}
      style={{
        boxShadow: `inset 3px 0 0 ${aTheme.accent}`,
        ...(!isExplicit && isActiveTarget
          ? { borderColor: aTheme.accent, background: "var(--rfs-surface-2)" }
          : {})
      }}
      title={`${aTheme.floorLabel} · ${aFloorName} — ${a.name} (${a.worktree})`}
      onClick={() => setSelectedId(a.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openAgentContextMenu(e, a);
      }}
    >
      <div className="row" style={{ justifyContent: "space-between", gap: 4, flexWrap: "nowrap" }}>
        <span
          className="mono"
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: aTheme.inkVar,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          [{aTheme.floorLabel}] {aFloorName}
        </span>
        {isActiveTarget && (
          <span className="mono" style={{ fontSize: 11, color: isExplicit ? "var(--rfs-beacon)" : "var(--rfs-steel-ink)", flexShrink: 0 }}>
            {isExplicit ? "[target]" : "[default]"}
          </span>
        )}
      </div>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
        <div style={{ minWidth: 0, overflow: "hidden" }}>
          <strong style={{ fontSize: 12, display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {a.relationshipToParent === "subagent" ? (
              <span className="mono t-steel" style={{ fontSize: 11 }}>[sub] </span>
            ) : a.relationshipToParent === "fork" ? (
              <span className="mono t-beacon" style={{ fontSize: 11 }}>[fork] </span>
            ) : null}
            {a.name}
          </strong>
          <div className="mono mute" style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.model} · {a.uptime}</div>
        </div>
      </div>
      <div className="seg-10">
        {Array.from({ length: 10 }, (_, i) => (
          <i key={i} className={i < lit ? (i > 6 ? "b" : "s") : ""} />
        ))}
      </div>
    </button>
  );
}
