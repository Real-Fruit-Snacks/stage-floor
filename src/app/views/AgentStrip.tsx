/* The row of agents under the floor in the split layout. */

import { memo } from "react";
import { AgentPortrait } from "../../components/AgentPortrait";
import { getRepoSuiteTheme, resolveFloorDisplayName } from "../../engine/suites";
import type { FloorAgent } from "../../transport/types";
import type { ViewProps } from "./types";

export function AgentStrip({ studio, actions }: ViewProps) {
  const { selectedId, setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { settings } = studio.workspace;
  const { setNewAgentOpen } = studio.dialogs;
  const { selectedAgent, repos, repoSuites, prioritizedAgents } = studio.model;

  return (
    <div className="agent-strip">
      {prioritizedAgents.slice(0, 24).map((a) => {
        const suite = repoSuites.find((s) => (a.projectId ? s.projectId === a.projectId : s.repo === a.repo));
        const theme = suite?.theme ?? getRepoSuiteTheme(a.repo, Math.max(0, repos.indexOf(a.repo)));
        return (
          <StripCard
            key={a.id}
            agent={a}
            floorLabel={theme.floorLabel}
            floorName={suite?.displayName ?? resolveFloorDisplayName(a.repo, settings.floorDisplayNames)}
            accent={theme.accent}
            ink={theme.inkVar}
            isExplicit={a.id === selectedId}
            isActiveTarget={a.id === selectedAgent.id}
            isLight={isLight}
            onSelect={setSelectedId}
            onMenu={actions.openAgentContextMenu}
          />
        );
      })}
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

const StripCard = memo(function StripCard({ agent: a, floorLabel, floorName, accent, ink, isExplicit, isActiveTarget, isLight, onSelect, onMenu }: {
  agent: FloorAgent;
  floorLabel: string;
  floorName: string;
  accent: string;
  ink: string;
  isExplicit: boolean;
  isActiveTarget: boolean;
  isLight: boolean;
  onSelect: (agentId: string) => void;
  onMenu: ViewProps["actions"]["openAgentContextMenu"];
}) {
  const lit = Math.max(1, Math.round(a.ctxPct / 10));

  return (
    <button
      type="button"
      className={`strip-card ${isExplicit ? "is-selected" : ""}`}
      style={{
        boxShadow: `inset 3px 0 0 ${accent}`,
        ...(!isExplicit && isActiveTarget
          ? { borderColor: accent, background: "var(--rfs-surface-2)" }
          : {})
      }}
      title={`${floorLabel} · ${floorName} — ${a.name} (${a.worktree})`}
      onClick={() => onSelect(a.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onMenu(e, a);
      }}
    >
      <div className="row" style={{ justifyContent: "space-between", gap: 4, flexWrap: "nowrap" }}>
        <span
          className="mono"
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          [{floorLabel}] {floorName}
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
});
