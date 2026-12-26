import { useEffect, useRef, useState } from "react";
import { watchCanvas } from "../engine/canvas-clock";
import type { FloorAgent, HostConnectionInfo, WorldId } from "../transport/types";
import type { RepoSuiteSummary } from "../engine/suites";
import { VH, VW } from "../engine/collision";
import { drawMiniSuiteCutaway, drawStaticRoomBase, getWorldPalette, type SuiteRenderOptions } from "../engine/worlds";
import { AgentPortrait } from "./AgentPortrait";
import { Glyph } from "./NavIcon";
import type { MenuPlace } from "./RfsContextMenu";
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
  const repaint = useRef<() => void>(undefined);
  useEffect(() => { repaint.current?.(); });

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

    const clock = watchCanvas(canvas, (nowMs, still) => {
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
      drawMiniSuiteCutaway(ctx, canvas.width, canvas.height, worldId, isLight, s, still ? 0 : nowMs / 1000, baseRef.current);
    }, 12);
    repaint.current = clock.repaint;
    return clock.dispose;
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
  onRestoreFloor?: (idOrRepo: string) => void;
  onDeleteFloor?: (idOrRepo: string, displayName: string) => void;
  onContextSuite?: (place: MenuPlace, repo: string) => void;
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
  hqDisplayName = "Project floors",
  connectedHosts = [],
  onOpenConnectHost,
  onDisconnectHost,
  onEnterSuite,
  onSelectAgent,
  onOpenInbox,
  onTogglePinFloor,
  onRestoreFloor,
  onDeleteFloor,
  onContextSuite,
  onContextAgent
}: Props) {
  const [showArchived, setShowArchived] = useState(false);
  const [activeOnly, setActiveOnly] = useState(false);
  const [hostFilter, setHostFilter] = useState<string>("all");
  useEffect(() => {
    if (hostFilter !== "all" && !connectedHosts.some(host => host.id === hostFilter)) setHostFilter("all");
  }, [hostFilter, connectedHosts]);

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
    <section className="hq-directory" aria-label={hqDisplayName}>
      <header className="hq-banner">
        <div className="hq-banner-copy">
          <span className="studio-kicker">F1 / Studio</span>
          <h1>{hqDisplayName}</h1>
          <p>{suites.length} {suites.length === 1 ? "project" : "projects"} · {agents.length} {agents.length === 1 ? "agent" : "agents"} · {totalOpenTasks} open {totalOpenTasks === 1 ? "task" : "tasks"}</p>
        </div>
      </header>

      {connectedHosts.length > 1 && (
        <div className="fleet-mesh-bar row" data-testid="fleet-mesh-bar" role="group" aria-label="Filter by host">
          <button type="button" className="rfs-btn" aria-pressed={hostFilter === "all"} onClick={() => setHostFilter("all")}>
            All hosts ({connectedHosts.length})
          </button>
          {connectedHosts.map(h => (
            <div key={h.id} className="fleet-host-pill">
              <button type="button" className="fleet-host-btn" aria-pressed={hostFilter === h.id}
                onClick={() => setHostFilter(hostFilter === h.id ? "all" : h.id)}>
                <strong>{h.label}</strong>
                <span className="mono">{h.status === "demo" ? "Sandbox" : h.status}</span>
                {h.latencyMs != null && <span className="mute">{h.latencyMs} ms</span>}
              </button>
              {!h.primary && onDisconnectHost && (
                <button type="button" className="fleet-host-drop" aria-label={`Disconnect ${h.label}`} title={`Disconnect ${h.label}`}
                  onClick={() => onDisconnectHost(h.id)}><Glyph name="close" size={16} /></button>
              )}
            </div>
          ))}
          {onOpenConnectHost && <button className="rfs-btn" type="button" onClick={onOpenConnectHost}><Glyph name="plus" size={15} />Add host</button>}
        </div>
      )}

      <div className="hq-tools">
        {hqStaff.length > 0 && (
          <div className="hq-staff" role="group" aria-label="Message a team member">
            {hqStaff.map(staff => (
              <button key={staff.id} type="button" className="hq-staff-btn" aria-pressed={selectedId === staff.id}
                title={staff.bubble || staff.name} onClick={() => onSelectAgent(selectedId === staff.id ? null : staff.id)}
                onContextMenu={e => {
                  if (!onContextAgent) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onContextAgent(e, staff);
                }}>
                <AgentPortrait appearance={staff.appearance} size={28} isLight={isLight} />
                <strong>{staff.name}</strong>
              </button>
            ))}
          </div>
        )}
        <div className="hq-filters">
          <button type="button" className="rfs-btn" aria-pressed={activeOnly} onClick={() => setActiveOnly(!activeOnly)}>
            <Glyph name="filter" size={16} /> Active ({activeSuiteCount})
          </button>
          {archivedFloors.length > 0 && suites.length > 0 && (
            <button type="button" className="rfs-btn" aria-expanded={archivedPanelOpen}
              onClick={() => setShowArchived(!showArchived)}>
              <Glyph name="archive" size={16} /> Archived ({archivedFloors.length})
            </button>
          )}
          {pendingGateCount > 0 && (
            <button type="button" className="rfs-btn hq-approvals" onClick={onOpenInbox}>
              <Glyph name="bell" size={16} /> {pendingGateCount} {pendingGateCount === 1 ? "request" : "requests"}
            </button>
          )}
        </div>
      </div>

      {/* Multi-Repo Miniature Suite Cutaway Grid */}
      {displayedSuites.length === 0 && !activeOnly && !archivedPanelOpen ? (
        <div className="hq-empty">
          <h2>No projects on this host</h2>
          <p>{hostFilter !== "all" ? "Choose another host to see its projects." : "Connect a T3 Code server to see its projects here."}</p>
          {hostFilter !== "all" ? (
            <button className="rfs-btn" type="button" onClick={() => setHostFilter("all")}>Show all hosts</button>
          ) : onOpenConnectHost && <button className="rfs-btn rfs-btn-primary" type="button" onClick={onOpenConnectHost}>Connect a server</button>}
        </div>
      ) : displayedSuites.length === 0 && activeOnly ? (
        <div className="hq-archived-panel" style={{ marginTop: 10, textAlign: "center", padding: 18 }}>
          <div className="mono mute" style={{ fontSize: 12 }}>
            No projects are running or waiting for approval.
          </div>
          <div style={{ justifySelf: "center" }}>
            <button type="button" className="rfs-btn rfs-btn-outline" onClick={() => setActiveOnly(false)}>
              Show all projects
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
                onContextSuite(e, suiteTarget);
              }}
              {...longPress}
            >
              <div className="hq-suite-head">
                <span className="hq-floor-tag">{suite.theme.floorLabel}</span>
                <div className="hq-project">
                  <h2 title={suite.displayName !== suite.repo ? `${suite.displayName} (${suite.repo})` : suite.repo}>
                    {suite.displayName}
                  </h2>
                  <span className="hq-branch" title={suite.primaryBranch}>
                    <Glyph name="git-branch" size={14} />
                    <span>{suite.primaryBranch}</span>
                  </span>
                </div>
                {onTogglePinFloor && (
                  <button type="button" className="hq-card-action" aria-pressed={isPinned}
                    title={isPinned ? "Unpin floor" : "Pin floor to top"}
                    aria-label={`${isPinned ? "Unpin" : "Pin"} floor ${suite.displayName}`}
                    onClick={e => { e.stopPropagation(); onTogglePinFloor(suiteTarget); }}>
                    <Glyph name="pin" />
                  </button>
                )}
                {onContextSuite && (
                  <button type="button" className="hq-card-action hq-menu-btn"
                    title="Floor actions" aria-haspopup="menu" aria-label={`Actions for ${suite.displayName}`}
                    onClick={e => {
                      e.stopPropagation();
                      const box = e.currentTarget.getBoundingClientRect();
                      onContextSuite({ clientX: box.left, clientY: box.bottom + 4, currentTarget: e.currentTarget }, suiteTarget);
                    }}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
                      <path d="M3 10h4v4H3zm7 0h4v4h-4zm7 0h4v4h-4z" />
                    </svg>
                  </button>
                )}
              </div>

              <div className="hq-mini-frame">
                <MiniSuiteCanvas summary={suite} worldId={worldId} isLight={isLight} />
              </div>

              <div className="hq-suite-foot">
                <div className="hq-state">
                  <span>{suite.runningCount} of {suite.crewCount} running</span>
                  <span>{suite.openTasks} {suite.openTasks === 1 ? "task" : "tasks"}</span>
                  {hasGates && <span className="t-warn">{suite.pendingGates.length} pending</span>}
                </div>
                <div className="hq-card-actions">
                  <div className="hq-avatar-row">
                    {crewPreview.map(a => (
                      <button key={a.id} type="button"
                        className={`hq-avatar-btn ${a.state === "alert" ? "is-alert" : ""}`}
                        title={`${a.name} · ${a.model}`} aria-label={`Jump to ${a.name} in ${suite.repo}`}
                        onClick={e => { e.stopPropagation(); onEnterSuite(suiteTarget, a.id); }}
                        onContextMenu={e => {
                          if (!onContextAgent) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onContextAgent(e, a);
                        }}>
                        <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
                      </button>
                    ))}
                    {overflow > 0 && <span className="mono mute">+{overflow}</span>}
                  </div>
                  <button type="button" className="hq-enter-btn" aria-label={`Open floor for ${suite.displayName}`}
                    onClick={e => { e.stopPropagation(); onEnterSuite(suiteTarget); }}>
                    Open floor <Glyph name="arrow-right" size={16} />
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
                <span className="k">[archived]</span> Project floors ({archivedFloors.length})
              </span>
              <span className="mono mute" style={{ fontSize: 10 }}>
                Restore a floor to reopen its threads. Archiving keeps your files.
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
