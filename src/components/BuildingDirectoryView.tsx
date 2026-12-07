import { useEffect, useRef } from "react";
import type { FloorAgent, WorldId } from "../transport/types";
import type { RepoSuiteSummary } from "../engine/suites";
import { drawMiniSuiteCutaway } from "../engine/worlds";
import { AgentPortrait } from "./AgentPortrait";

interface MiniCanvasProps {
  summary: RepoSuiteSummary;
  worldId: WorldId;
  isLight: boolean;
}

function MiniSuiteCanvas({ summary, worldId, isLight }: MiniCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const summaryRef = useRef(summary);
  summaryRef.current = summary;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const renderFrame = () => {
      drawMiniSuiteCutaway(
        ctx,
        canvas.width,
        canvas.height,
        worldId,
        isLight,
        summaryRef.current,
        performance.now() / 1000
      );
    };

    renderFrame();
    const timer = window.setInterval(renderFrame, 420);
    return () => window.clearInterval(timer);
  }, [worldId, isLight, summary]);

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

interface Props {
  suites: RepoSuiteSummary[];
  agents: FloorAgent[];
  selectedId: string | null;
  pendingGateCount: number;
  worldId: WorldId;
  isLight: boolean;
  onEnterSuite: (repo: string, targetAgentId?: string) => void;
  onSelectAgent: (agentId: string | null) => void;
  onOpenInbox: () => void;
  onOpenSpawn: () => void;
  onRunSitrep: () => void;
}

export function BuildingDirectoryView({
  suites,
  agents,
  selectedId,
  pendingGateCount,
  worldId,
  isLight,
  onEnterSuite,
  onSelectAgent,
  onOpenInbox,
  onOpenSpawn,
  onRunSitrep
}: Props) {
  const hqStaff = agents.filter((a) => a.id === "ORCH-01" || a.id === "FRONT-01");
  const totalOpenTasks = suites.reduce((sum, s) => sum + s.openTasks, 0);

  return (
    <section className="floor-bezel hq-dir-bezel" aria-label="Studio HQ Building Directory">
      <div className="suite-bar">
        <div className="row" style={{ gap: 7 }}>
          <span className="rfs-badge b-beacon">
            <span className="k">[hq]</span> BUILDING DIRECTORY
          </span>
          <span className="mono mute" style={{ fontSize: 11 }}>
            {suites.length} repo suite{suites.length === 1 ? "" : "s"} · {agents.length} bays · {totalOpenTasks} open task{totalOpenTasks === 1 ? "" : "s"}
          </span>
        </div>
        <div className="row" style={{ gap: 6 }}>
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
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            style={{ padding: "2px 8px", fontSize: 11 }}
            onClick={onOpenSpawn}
          >
            + Spawn Bay
          </button>
        </div>
      </div>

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
                >
                  <AgentPortrait appearance={staff.appearance} size={20} isLight={isLight} />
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
          <button
            type="button"
            className="rfs-btn"
            style={{ padding: "3px 8px", fontSize: 11 }}
            onClick={onRunSitrep}
          >
            [orch] Studio Sitrep
          </button>
        </div>
      )}

      {/* Multi-Repo Miniature Suite Cutaway Grid */}
      <div className="hq-dir-grid">
        {suites.map((suite) => {
          const crewPreview = suite.agents.slice(0, 5);
          const overflow = Math.max(0, suite.agents.length - crewPreview.length);
          const hasGates = suite.pendingGates.length > 0;
          return (
            <article
              key={suite.repo}
              className={`hq-suite-card ${hasGates ? "has-gate" : ""}`}
              style={{ ["--suite-accent" as string]: suite.theme.accent }}
              onClick={() => onEnterSuite(suite.repo)}
            >
              <div className="hq-suite-rule" />
              <div className="hq-suite-head">
                <div className="row" style={{ gap: 6, minWidth: 0 }}>
                  <span className="hq-floor-tag">{suite.theme.floorLabel}</span>
                  <strong className="hq-repo-name">{suite.repo}</strong>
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
                          onEnterSuite(suite.repo, a.id);
                        }}
                      >
                        <AgentPortrait appearance={a.appearance} size={20} isLight={isLight} />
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
                <button
                  type="button"
                  className="hq-enter-cta hq-enter-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEnterSuite(suite.repo);
                  }}
                >
                  Enter Suite -&gt;
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
