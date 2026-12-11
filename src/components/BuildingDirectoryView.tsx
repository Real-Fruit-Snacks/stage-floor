import { useEffect, useRef, useState } from "react";
import type { FloorAgent, HostConnectionInfo, WorldId } from "../transport/types";
import type { RepoSuiteSummary } from "../engine/suites";
import { VH, VW } from "../engine/collision";
import { drawMiniSuiteCutaway, drawStaticRoomBase, getWorldPalette, type SuiteRenderOptions } from "../engine/worlds";
import { AgentPortrait } from "./AgentPortrait";
import { UiIcon } from "./NavIcon";
import { useLongPressController } from "../engine/touch";

interface MiniCanvasProps {
  summary: RepoSuiteSummary;
  worldId: WorldId;
  isLight: boolean;
}

function MiniSuiteCanvas({ summary, worldId, isLight }: MiniCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const baseKeyRef = useRef<string>("");
  const summaryRef = useRef(summary);
  summaryRef.current = summary;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!baseRef.current) {
      const c = document.createElement("canvas");
      c.width = VW;
      c.height = VH;
      baseRef.current = c;
      baseKeyRef.current = "";
    }

    let rafId = 0;
    const tick = (nowMs: number) => {
      if (!document.hidden) {
        const s = summaryRef.current;
        const notes = Math.min(5, s.openTasks);
        const hasRec = s.agents.some((a) => a.id === "FRONT-01");
        const hourBucket = new Date().getHours();
        const key = `${worldId}|${isLight}|${s.repo}|${s.theme.accent}|${s.primaryBranch}|${notes}|${hasRec}|${hourBucket}`;
        if (baseKeyRef.current !== key && baseRef.current) {
          const bctx = baseRef.current.getContext("2d");
          if (bctx) {
            const p = getWorldPalette(worldId, isLight);
            const suiteOpts: SuiteRenderOptions = {
              repo: s.repo,
              floorLabel: s.theme.floorLabel,
              accent: s.theme.accent,
              rugA: isLight ? s.theme.rugALight : s.theme.rugADark,
              rugB: isLight ? s.theme.rugBLight : s.theme.rugBDark,
              rugTrim: s.theme.rugTrim,
              windowHorizon: isLight ? s.theme.windowHorizonLight : s.theme.windowHorizonDark,
              primaryBranch: s.primaryBranch,
              hasReceptionist: hasRec
            };
            bctx.imageSmoothingEnabled = false;
            drawStaticRoomBase(bctx, p, notes, suiteOpts);
            baseKeyRef.current = key;
          }
        }
        drawMiniSuiteCutaway(ctx, canvas.width, canvas.height, worldId, isLight, s, nowMs / 1000, baseRef.current);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [worldId, isLight]);

  return (
    <canvas
      ref={ref}
      width={480}
      height={272}
      className="hq-mini-canvas"
      aria-hidden="true"
    />
  );
}

export interface ArchivedFloorItem {
  id: string;
  repo: string;
  displayName: string;
  workspaceRoot?: string;
  archivedAt?: string | null;
  threadCount: number;
}

interface Props {
  suites: RepoSuiteSummary[];
  archivedFloors?: ArchivedFloorItem[];
  pinnedRepos?: ReadonlySet<string>;
  agents: FloorAgent[];
  selectedId: string | null;
  pendingGateCount: number;
  pendingQuestionAgentIds?: ReadonlySet<string>;
  worldId: WorldId;
  isLight: boolean;
  hqDisplayName?: string;
  connectedHosts?: HostConnectionInfo[];
  onOpenConnectHost?: () => void;
  onDisconnectHost?: (hostId: string) => void;
  onEnterSuite: (repo: string, targetAgentId?: string) => void;
  onSelectAgent: (agentId: string | null) => void;
  onOpenInbox: () => void;
  onTogglePinFloor?: (repo: string) => void;
  onArchiveFloor?: (repo: string) => void;
  onRestoreFloor?: (idOrRepo: string) => void;
  onDeleteFloor?: (idOrRepo: string, displayName: string) => void;
  onContextSuite?: (e: { clientX: number; clientY: number }, repo: string) => void;
  onContextAgent?: (e: React.MouseEvent, agent: FloorAgent) => void;
}

export function BuildingDirectoryView({
  suites,
  archivedFloors = [],
  pinnedRepos,
  agents,
  selectedId,
  pendingGateCount,
  pendingQuestionAgentIds,
  worldId,
  isLight,
  hqDisplayName = "Building Directory HQ",
  connectedHosts = [],
  onOpenConnectHost,
  onDisconnectHost,
  onEnterSuite,
  onSelectAgent,
  onOpenInbox,
  onTogglePinFloor,
  onArchiveFloor,
  onRestoreFloor,
  onDeleteFloor,
  onContextSuite,
  onContextAgent
}: Props) {
  const [showArchived, setShowArchived] = useState(false);
  const [activeOnly, setActiveOnly] = useState(false);
  const [hostFilter, setHostFilter] = useState<string>("all");
  const longPressCtrl = useLongPressController();
  const hqStaff = agents.filter((a) => a.id === "ORCH-01" || a.id === "FRONT-01");
  const totalOpenTasks = suites.reduce((sum, s) => sum + s.openTasks, 0);
  const isSuiteActiveNow = (s: RepoSuiteSummary) =>
    s.runningCount > 0 ||
    s.gatedCount > 0 ||
    (pendingQuestionAgentIds ? s.agents.some((a) => pendingQuestionAgentIds.has(a.id)) : false);
  const activeSuiteCount = suites.filter(isSuiteActiveNow).length;
  const hostFilteredSuites =
    hostFilter === "all"
      ? suites
      : suites.filter(
          (s) =>
            (s.hostId ?? s.agents[0]?.hostId ?? "primary") === hostFilter ||
            s.agents.some((a) => (a.hostId ?? "primary") === hostFilter)
        );
  const displayedSuites = activeOnly ? hostFilteredSuites.filter(isSuiteActiveNow) : hostFilteredSuites;
  const archivedPanelOpen = archivedFloors.length > 0 && (showArchived || suites.length === 0);

  return (
    <section className="floor-bezel hq-dir-bezel" aria-label="Studio HQ Building Directory">
      <div className="suite-bar">
        <div className="row" style={{ gap: 7 }}>
          <span className="rfs-badge b-beacon">
            <span className="k">[hq]</span> {hqDisplayName.toUpperCase()}
          </span>
          <span className="mono mute" style={{ fontSize: 11 }}>
            {suites.length} repo suite{suites.length === 1 ? "" : "s"} · {agents.length} bays · {totalOpenTasks} open task{totalOpenTasks === 1 ? "" : "s"}
          </span>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            aria-pressed={activeOnly}
            style={{
              padding: "2px 8px",
              fontSize: 10,
              borderColor: activeOnly ? "var(--rfs-beacon)" : undefined,
              color: activeOnly ? "var(--rfs-beacon-ink)" : undefined
            }}
            onClick={() => setActiveOnly((v) => !v)}
          >
            Active Only ({activeSuiteCount})
          </button>
          {archivedFloors.length > 0 && (
            <button
              type="button"
              className="rfs-btn rfs-btn-outline"
              aria-expanded={archivedPanelOpen}
              style={{
                padding: "2px 8px",
                fontSize: 10,
                borderColor: archivedPanelOpen ? "var(--rfs-steel-ink)" : undefined,
                color: archivedPanelOpen ? "var(--rfs-steel-ink)" : undefined
              }}
              onClick={() => setShowArchived((v) => !v)}
            >
              Archived ({archivedFloors.length})
            </button>
          )}
          {pendingGateCount > 0 && (
            <button
              type="button"
              className="rfs-btn"
              style={{ padding: "2px 7px", fontSize: 10, borderColor: "var(--rfs-warn)", color: "var(--rfs-warn)" }}
              onClick={onOpenInbox}
            >
              [!] {pendingGateCount} pending gate{pendingGateCount === 1 ? "" : "s"}
            </button>
          )}
        </div>
      </div>

      {/* Multi-Host Fleet Mesh Towers Bar */}
      {(connectedHosts.length > 0 || onOpenConnectHost) && (
        <div className="fleet-mesh-bar" data-testid="fleet-mesh-bar">
          <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span className="mono mute" style={{ fontSize: 10, letterSpacing: "0.06em" }}>
              FLEET MESH
            </span>
            {connectedHosts.length > 1 && (
              <button
                type="button"
                className={`rfs-btn rfs-btn-sm ${hostFilter === "all" ? "rfs-btn-primary" : ""}`}
                onClick={() => setHostFilter("all")}
              >
                All Towers ({connectedHosts.length})
              </button>
            )}
            {connectedHosts.map((h) => {
              const isSelected = hostFilter === h.id;
              return (
                <div key={h.id} className={`fleet-host-pill ${isSelected ? "is-active" : ""}`}>
                  <button
                    type="button"
                    className="fleet-host-btn"
                    onClick={() => setHostFilter(isSelected ? "all" : h.id)}
                    title={`${h.label} (${h.url})`}
                  >
                    <span
                      className={`mono ${h.status === "connected" ? "t-ok" : h.status === "connecting" ? "t-beacon" : h.status === "demo" ? "t-steel" : "t-fail"}`}
                      style={{ fontSize: 10 }}
                    >
                      [{h.status === "connected" ? "ok" : h.status === "connecting" ? ".." : h.status === "demo" ? "sim" : "!"}]
                    </span>
                    <strong style={{ fontSize: 11 }}>{h.label}</strong>
                    <span className="mono mute" style={{ fontSize: 10 }}>
                      {h.status === "demo" ? "sandbox" : h.latencyMs != null ? `${h.latencyMs}ms` : h.status} · {h.agentCount}b
                    </span>
                  </button>
                  {!h.primary && onDisconnectHost && (
                    <button
                      type="button"
                      className="fleet-host-drop"
                      aria-label={`Disconnect ${h.label}`}
                      title={`Disconnect ${h.label}`}
                      onClick={() => onDisconnectHost(h.id)}
                    >
                      x
                    </button>
                  )}
                </div>
              );
            })}
            {onOpenConnectHost && (
              <button
                type="button"
                className="rfs-btn rfs-btn-sm rfs-btn-outline"
                onClick={onOpenConnectHost}
              >
                + Mount Host
              </button>
            )}
          </div>
        </div>
      )}

      {/* Command Staff Quick-Jump Strip */}
      {hqStaff.length > 0 && (
        <div className="hq-cmd-strip">
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <span className="mono mute" style={{ fontSize: 10, letterSpacing: "0.06em" }}>
              COMMAND
            </span>
            {hqStaff.map((staff) => {
              const staffFloor = suites.find((s) => s.repo === staff.repo)?.theme.floorLabel;
              return (
                <button
                  key={staff.id}
                  type="button"
                  className={`hq-staff-pill ${selectedId === staff.id ? "is-selected" : ""}`}
                  onClick={() => onSelectAgent(selectedId === staff.id ? null : staff.id)}
                  onContextMenu={(e) => {
                    if (!onContextAgent) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onContextAgent(e, staff);
                  }}
                >
                  <AgentPortrait appearance={staff.appearance} size={28} isLight={isLight} />
                  <strong style={{ fontSize: 11 }}>{staff.name}</strong>
                  {staffFloor && (
                    <span className="mono mute" style={{ fontSize: 9 }}>
                      [{staffFloor}]
                    </span>
                  )}
                  <span className="mono mute" style={{ fontSize: 10 }}>
                    {staff.bubble}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-Repo Miniature Suite Cutaway Grid */}
      {displayedSuites.length === 0 && activeOnly ? (
        <div className="hq-archived-panel" style={{ marginTop: 10, textAlign: "center", padding: 18 }}>
          <div className="mono mute" style={{ fontSize: 12 }}>
            0 floors currently running or gated.
          </div>
          <div style={{ justifySelf: "center" }}>
            <button type="button" className="rfs-btn rfs-btn-outline" onClick={() => setActiveOnly(false)}>
              Show All {suites.length} Floors
            </button>
          </div>
        </div>
      ) : (
      <div className="hq-dir-grid">
        {displayedSuites.map((suite) => {
          const suiteTarget = suite.projectId ?? suite.repo;
          const crewPreview = suite.agents.slice(0, 5);
          const overflow = Math.max(0, suite.agents.length - crewPreview.length);
          const hasGates = suite.pendingGates.length > 0;
          const isPinned = Boolean(pinnedRepos?.has(suiteTarget) || pinnedRepos?.has(suite.repo));
          const longPress = onContextSuite
            ? longPressCtrl.bind((pos) => onContextSuite(pos, suiteTarget))
            : {};
          return (
            <article
              key={suite.suiteKey}
              className={`hq-suite-card ${hasGates ? "has-gate" : ""}`}
              style={{ ["--suite-accent" as string]: suite.theme.inkVar }}
              onClick={() => onEnterSuite(suiteTarget)}
              onContextMenu={(e) => {
                if (!onContextSuite) return;
                e.preventDefault();
                e.stopPropagation();
                onContextSuite({ clientX: e.clientX, clientY: e.clientY }, suiteTarget);
              }}
              {...longPress}
            >
              <div className="hq-suite-rule" />
              <div className="hq-suite-head">
                <div className="row" style={{ gap: 6, minWidth: 0 }}>
                  <span className="hq-floor-tag">{suite.theme.floorLabel}</span>
                  <strong className="hq-repo-name" title={suite.displayName !== suite.repo ? `${suite.displayName} (${suite.repo})` : suite.repo}>
                    {suite.displayName}
                  </strong>
                  {isPinned && (
                    <span className="rfs-badge b-beacon" style={{ padding: "0 4px", fontSize: 9 }}>
                      <span className="k">[pin]</span>
                    </span>
                  )}
                </div>
                <div className="row" style={{ gap: 5 }}>
                  <span className="hq-branch-pill">{suite.primaryBranch}</span>
                  {hasGates && (
                    <span className="rfs-badge b-warn" style={{ padding: "0 5px", fontSize: 10 }}>
                      <span className="k">[!]</span> {suite.pendingGates.length}
                    </span>
                  )}
                </div>
              </div>

              <div className="hq-mini-frame">
                <MiniSuiteCanvas summary={suite} worldId={worldId} isLight={isLight} />
              </div>

              <div className="hq-suite-foot">
                <div className="row" style={{ gap: 6, minWidth: 0 }}>
                  <div className="hq-avatar-row">
                    {crewPreview.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className={`hq-avatar-wrap hq-avatar-btn ${a.state === "alert" ? "is-alert" : a.state === "typing" ? "is-run" : ""}`}
                        title={`Jump to ${a.name} (${a.model}) in ${suite.repo}`}
                        aria-label={`Jump to ${a.name} in ${suite.repo}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnterSuite(suiteTarget, a.id);
                        }}
                        onContextMenu={(e) => {
                          if (!onContextAgent) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onContextAgent(e, a);
                        }}
                      >
                        <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
                      </button>
                    ))}
                    {overflow > 0 && <span className="mono mute" style={{ fontSize: 10 }}>+{overflow}</span>}
                  </div>
                  <span className="mono mute" style={{ fontSize: 10 }}>
                    {suite.runningCount}/{suite.crewCount} running
                    {suite.gatedCount > 0 ? ` · ${suite.gatedCount} gated` : ""}
                    {` · ${suite.openTasks} task${suite.openTasks === 1 ? "" : "s"}`}
                  </span>
                </div>
                <div className="hq-suite-actions">
                  {onTogglePinFloor && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline hq-suite-act-btn"
                      aria-pressed={isPinned}
                      style={isPinned ? { borderColor: "var(--rfs-beacon)", color: "var(--rfs-beacon-ink)" } : undefined}
                      title={isPinned ? `Unpin ${suite.displayName}` : `Pin ${suite.displayName} to top`}
                      aria-label={isPinned ? `Unpin floor ${suite.displayName}` : `Pin floor ${suite.displayName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePinFloor(suiteTarget);
                      }}
                    >
                      {isPinned ? "Pinned" : "Pin"}
                    </button>
                  )}
                  {onArchiveFloor && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline hq-suite-act-btn"
                      title={`Archive / settle ${suite.displayName} (keeps threads & files)`}
                      aria-label={`Archive floor ${suite.displayName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onArchiveFloor(suiteTarget);
                      }}
                    >
                      Archive
                    </button>
                  )}
                  {onDeleteFloor && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline hq-suite-act-btn is-danger"
                      title={`Delete floor ${suite.displayName}...`}
                      aria-label={`Delete floor ${suite.displayName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFloor(suiteTarget, suite.displayName);
                      }}
                    >
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    className="hq-enter-cta hq-enter-btn row"
                    style={{ gap: 4 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEnterSuite(suiteTarget);
                    }}
                  >
                    <span>Enter Suite</span>
                    <UiIcon name="arrow-right" size={12} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      )}

      {/* Collapsible Settled / Archived Floors Shelf */}
      {archivedPanelOpen && (
        <div className="hq-archived-panel" aria-label="Archived studio floors">
          <div className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div className="row" style={{ gap: 6 }}>
              <span className="rfs-badge b-steel">
                <span className="k">[archived]</span> SETTLED FLOORS ({archivedFloors.length})
              </span>
              <span className="mono mute" style={{ fontSize: 10 }}>
                Threads &amp; files are kept — restore any floor whenever you need it.
              </span>
            </div>
            {suites.length > 0 && (
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                style={{ padding: "2px 7px", fontSize: 10 }}
                onClick={() => setShowArchived(false)}
              >
                Hide
              </button>
            )}
          </div>
          <div className="hq-archived-list">
            {archivedFloors.map((af) => (
              <div key={af.id} className="hq-archived-row">
                <div style={{ minWidth: 0, display: "grid", gap: 2 }}>
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 12 }}>{af.displayName}</strong>
                    <span className="mono mute" style={{ fontSize: 10 }}>
                      {af.threadCount} thread{af.threadCount === 1 ? "" : "s"} kept
                    </span>
                  </div>
                  {af.workspaceRoot && (
                    <div
                      className="mono mute"
                      style={{ fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      title={af.workspaceRoot}
                    >
                      {af.workspaceRoot}
                    </div>
                  )}
                </div>
                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  {onRestoreFloor && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline hq-suite-act-btn"
                      style={{ borderColor: "var(--rfs-steel-ink)", color: "var(--rfs-steel-ink)" }}
                      onClick={() => onRestoreFloor(af.id)}
                    >
                      Restore
                    </button>
                  )}
                  {onDeleteFloor && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline hq-suite-act-btn is-danger"
                      onClick={() => onDeleteFloor(af.id, af.displayName)}
                    >
                      Delete...
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
