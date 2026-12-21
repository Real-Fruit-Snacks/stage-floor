import { ActionLabel } from "./ActionLabel";
import { useMemo } from "react";
import { flattenThreadFamilyTree } from "../engine/family";
import { formatShortAgentId } from "../transport/t3code-adapter";
import type { ThreadFamilyNode, ThreadFamilySnapshot } from "../transport/types";

interface Props {
  family: ThreadFamilySnapshot | null;
  activeThreadId: string;
  loading?: boolean;
  compact?: boolean;
  onRefresh?: () => void;
  onSelectThread: (threadId: string) => void;
}

function stateBadgeClass(node: ThreadFamilyNode): string {
  if (node.archivedAt) return "";
  if (node.state === "alert") return "b-warn";
  if (node.state === "typing") return "b-beacon";
  return "b-steel";
}

function stateLabel(node: ThreadFamilyNode): string {
  if (node.archivedAt) return "arch";
  if (node.state === "alert") return "gate";
  if (node.state === "typing") return "run";
  if (node.state === "sleeping") return "zzz";
  return "idle";
}

function relationTag(node: ThreadFamilyNode, isRoot: boolean): { text: string; tone: string } {
  if (isRoot && !node.relationshipToParent) {
    return { text: "[root]", tone: "t-steel" };
  }
  if (node.relationshipToParent === "subagent") {
    return { text: "[subagent]", tone: "t-beacon" };
  }
  if (node.relationshipToParent === "fork") {
    return { text: "[fork]", tone: "t-ok" };
  }
  if (node.sideChat) {
    return { text: "[side]", tone: "t-steel" };
  }
  return { text: "[thread]", tone: "mute" };
}

function buildConnectorPrefix(depth: number, isLastSibling: boolean, ancestorHasMore: boolean[]): string {
  if (depth === 0) return "";
  let prefix = "";
  for (let i = 0; i < ancestorHasMore.length; i++) {
    prefix += ancestorHasMore[i] ? "│ " : "  ";
  }
  return prefix + (isLastSibling ? "└─ " : "├─ ");
}

export function ThreadFamilyTree({
  family,
  activeThreadId,
  loading = false,
  compact = false,
  onRefresh,
  onSelectThread
}: Props) {
  const rows = useMemo(
    () => (family ? flattenThreadFamilyTree(family.roots) : []),
    [family]
  );

  const activeCount = useMemo(
    () => rows.filter((r) => r.node.state === "typing" || r.node.state === "alert").length,
    [rows]
  );

  const content = (
    <div style={{ display: "grid", gap: compact ? 6 : 7 }}>
      {loading && rows.length === 0 ? (
        <div className="mono mute" style={{ fontSize: 11 }}>
          [sync] Loading thread family tree...
        </div>
      ) : rows.length === 0 ? (
        <div className="mono mute" style={{ fontSize: 11 }}>
          [root] Standalone thread — no delegated subagents or forks recorded.
        </div>
      ) : (
        rows.map((row) => {
          const { node, depth, isLastSibling, ancestorHasMore } = row;
          const isCurrent = node.id === activeThreadId;
          const isRoot = depth === 0 && node.id === family?.rootThreadId;
          const rel = relationTag(node, isRoot);
          const prefix = buildConnectorPrefix(depth, isLastSibling, ancestorHasMore);
          return (
            <button
              key={node.id}
              type="button"
              className={`family-node-btn ${isCurrent ? "is-current" : ""}`}
              aria-current={isCurrent ? "true" : undefined}
              title={`${node.title} · ${node.cli} ${node.model} (${node.worktree})${!node.inLiveShell ? " — click to hydrate" : ""}`}
              onClick={() => onSelectThread(node.id)}
              style={{
                textAlign: "left",
                width: "100%",
                padding: compact ? "6px 8px" : "8px 9px",
                borderRadius: 5,
                border: `1px solid ${isCurrent ? "var(--rfs-beacon)" : "var(--rfs-line)"}`,
                background: isCurrent ? "var(--rfs-surface-2)" : "var(--rfs-code-bg)",
                color: "var(--rfs-text)",
                cursor: "pointer",
                display: "grid",
                gap: 4
              }}
            >
              <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "nowrap", alignItems: "center" }}>
                <div
                  className="row"
                  style={{ gap: 5, minWidth: 0, flexWrap: "nowrap", overflow: "hidden", alignItems: "center" }}
                >
                  {prefix && (
                    <span
                      className="mono mute"
                      aria-hidden="true"
                      style={{ whiteSpace: "pre", fontSize: 11, flexShrink: 0, userSelect: "none" }}
                    >
                      {prefix}
                    </span>
                  )}
                  <span className={`mono ${rel.tone}`} style={{ fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                    {rel.text}
                  </span>
                  <strong
                    style={{
                      fontSize: compact ? 11.5 : 12,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap"
                    }}
                  >
                    {node.title}
                  </strong>
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  {isCurrent && (
                    <span className="rfs-badge b-beacon" style={{ padding: "0 4px", fontSize: 11 }}>
                      <span className="k">[here]</span>
                    </span>
                  )}
                  <span className={`rfs-badge ${stateBadgeClass(node)}`} style={{ padding: "0 4px", fontSize: 11 }}>
                    <span className="k">[{stateLabel(node)}]</span>
                  </span>
                </div>
              </div>
              <div
                className="mono mute"
                style={{
                  fontSize: 11,
                  paddingLeft: depth > 0 ? Math.min(depth * 12, 36) : 0,
                  display: "flex",
                  gap: 6,
                  flexWrap: "wrap",
                  alignItems: "center"
                }}
              >
                <span>{formatShortAgentId(node.id)}</span>
                <span>·</span>
                <span>{node.model}</span>
                {node.worktree && (
                  <>
                    <span>·</span>
                    <span>{node.worktree}</span>
                  </>
                )}
                {!node.inLiveShell && (
                  <span className="t-steel">[click to open]</span>
                )}
                {node.pendingSubagentCount > 0 && (
                  <span className="t-beacon">[+{node.pendingSubagentCount} bg]</span>
                )}
              </div>
              {!compact && node.latestPreview && (
                <div
                  className="mute"
                  style={{
                    fontSize: 11,
                    paddingLeft: depth > 0 ? Math.min(depth * 12, 36) : 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                  }}
                >
                  {node.latestPreview}
                </div>
              )}
            </button>
          );
        })
      )}
    </div>
  );

  if (compact) {
    return (
      <div style={{ display: "grid", gap: 8, whiteSpace: "normal" }}>
        <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
          <span className="mono mute" style={{ fontSize: 11 }}>
            {rows.length} {rows.length === 1 ? "thread" : "threads"}
            {activeCount > 0 ? ` · ${activeCount} active` : ""}
          </span>
          {onRefresh && (
            <button
              type="button"
              className="rfs-btn rfs-btn-outline"
              style={{ padding: "2px 7px", fontSize: 11 }}
              disabled={loading}
              onClick={onRefresh}
            >
              <ActionLabel labels={["Refresh", "Syncing..."]} current={Boolean(loading)} />
            </button>
          )}
        </div>
        {content}
      </div>
    );
  }

  return (
    <section id="rfs-thread-family" className="rfs-card" aria-label="Thread Family Tree">
      <div className="rfs-card-head">
        <div className="row" style={{ gap: 6 }}>
          <h2 className="rfs-card-title">Thread family</h2>
          <span className={`rfs-badge ${activeCount > 0 ? "b-beacon" : "b-steel"}`}>
            <span className="k">[{rows.length}]</span> {activeCount > 0 ? `${activeCount} live` : "tree"}
          </span>
        </div>
        {onRefresh && (
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            style={{ padding: "2px 7px", fontSize: 11 }}
            disabled={loading}
            onClick={onRefresh}
          >
            <ActionLabel labels={["Refresh", "Syncing..."]} current={Boolean(loading)} />
          </button>
        )}
      </div>
      <div className="rfs-card-body">{content}</div>
    </section>
  );
}
