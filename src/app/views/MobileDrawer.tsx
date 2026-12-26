/* The slide-over panel on a phone: the other pages, the floors and their agents. */

import { AgentPortrait } from "../../components/AgentPortrait";
import { NavIcon, UiIcon } from "../../components/NavIcon";
import { RfsContextMenu } from "../../components/RfsContextMenu";
import { useLongPressController } from "../../engine/touch";
import type { PageId } from "../navigation";
import type { ViewProps } from "./types";

export function MobileDrawer({ studio, actions }: ViewProps) {
  const {
    setLayout, page, setPage, activeRepo, setActiveRepo, selectedId, setMobileDrawerOpen, drawerRef
  } = studio.nav;
  const { isLight } = studio.theme;
  const { setNewAgentOpen, ctxMenu, setCtxMenu } = studio.dialogs;
  const { repoSuites, archivedFloorItems, hqDisplayName } = studio.model;
  const { handleArchiveFloor, enterRepoSuite, openAgentContextMenu, openHqContextMenu, openSuiteContextMenu } = actions;
  const mobileDrawerLongPress = useLongPressController();

  return (
    <dialog
      ref={drawerRef}
      data-focus-rest
      tabIndex={-1}
      className="rfs-dialog mob-drawer-backdrop"
      aria-label="Crew and navigation"
      onKeyDown={(event) => {
        if (event.key !== "Tab" || ctxMenu) return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>(".mob-drawer button:not([disabled])");
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const from = event.shiftKey ? first : last;
        const to = event.shiftKey ? last : first;
        if (from && document.activeElement === from) {
          event.preventDefault();
          to.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (ctxMenu) setCtxMenu(null);
        else setMobileDrawerOpen(false);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) setMobileDrawerOpen(false);
      }}
    >
      <aside className="mob-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="sb-head">
          <div className="sb-title">Crew and navigation</div>
          <button
            className="rfs-btn rfs-btn-outline"
            type="button"
            style={{ padding: "3px 8px", fontSize: 11 }}
            onClick={() => setMobileDrawerOpen(false)}
          >
            Close
          </button>
        </div>
        <div className="sb-scroll">
          <div className="mob-drawer-pages">
            {(
              [
                ["wall", "Mission control"],
                ["preview", "Preview"],
                ["tasks", "Tasks"],
                ["diffs", "Git changes"],
                ["routing", "Model routing"],
                ["memory", "Memory"],
                ["mcp", "MCP & schedules"]
              ] as Array<[PageId, string]>
            ).map(([pid, lbl]) => (
              <button
                key={pid}
                type="button"
                aria-current={page === pid ? "page" : undefined}
                className={`rfs-btn mob-drawer-page-btn ${page === pid ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                onClick={() => {
                  setLayout("studio");
                  setPage(pid);
                  setMobileDrawerOpen(false);
                }}
              >
                <NavIcon page={pid} size={17} />{lbl}
              </button>
            ))}
          </div>
          <div className="sb-div">
            <span>FLOORS · {repoSuites.length}</span>
            <button
              className="rfs-btn rfs-btn-sm"
              type="button"
              onClick={() => {
                setMobileDrawerOpen(false);
                setNewAgentOpen(true);
              }}
            >
              + Spawn
            </button>
          </div>
          <button
            type="button"
            className={`repo-suite-btn ${activeRepo === "all" ? "is-active" : ""}`}
            onClick={() => {
              setActiveRepo("all");
              setPage("floor");
              setMobileDrawerOpen(false);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openHqContextMenu(e);
            }}
          >
            <span>F1 · {hqDisplayName}</span>
            <span className="t-steel">{repoSuites.length} {repoSuites.length === 1 ? "floor" : "floors"}</span>
          </button>
          {repoSuites.map((suite) => (
            <div key={suite.suiteKey} style={{ marginTop: 4 }}>
              <button
                type="button"
                className={`repo-suite-btn ${activeRepo === suite.suiteKey || activeRepo === suite.repo ? "is-active" : ""}`}
                style={activeRepo === suite.suiteKey || activeRepo === suite.repo ? { borderColor: suite.theme.accent } : undefined}
                onClick={() => {
                  enterRepoSuite(suite.suiteKey);
                  setMobileDrawerOpen(false);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openSuiteContextMenu(e, suite.suiteKey, false);
                }}
              >
                <span>{suite.theme.floorLabel} · {suite.displayName} ({suite.crewCount})</span>
                {suite.pendingGates.length > 0 ? (
                  <span className="t-warn mono" style={{ fontSize: 11 }}>
                    [!] {suite.pendingGates.length}
                  </span>
                ) : (
                  <span className="t-beacon row" style={{ gap: 3 }}>
                    <span>Enter</span>
                    <UiIcon name="arrow-right" size={11} />
                  </span>
                )}
              </button>
              {suite.agents.slice(0, 12).map((a) => {
                const lp = mobileDrawerLongPress.bind((pos) => openAgentContextMenu(pos, a));
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`roster-row ${a.id === selectedId ? "is-active" : ""}`}
                    onClick={() => {
                      enterRepoSuite(suite.suiteKey, a.id);
                      setMobileDrawerOpen(false);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openAgentContextMenu(e, a);
                    }}
                    {...lp}
                  >
                    <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ justifyContent: "space-between", gap: 4 }}>
                        <strong style={{ fontSize: 12 }}>
                          {a.pinnedAt ? "[pin] " : ""}
                          {a.name}
                        </strong>
                        <span className="mono mute" style={{ fontSize: 11 }}>
                          [{a.state === "alert" ? "gate" : a.state === "typing" ? "run" : a.state === "sleeping" ? "zzz" : "idle"}]
                        </span>
                      </div>
                      <div className="mono mute" style={{ fontSize: 11 }}>{a.model} · {a.worktree}</div>
                    </div>
                  </button>
                );
              })}
              {suite.agents.length > 12 && (
                <div className="mono mute" style={{ fontSize: 11, padding: "4px 8px" }}>
                  +{suite.agents.length - 12} more in {suite.displayName} (enter suite or filter)
                </div>
              )}
            </div>
          ))}
          {archivedFloorItems.length > 0 && (
            <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px dashed var(--rfs-line-strong)", display: "grid", gap: 6 }}>
              <div className="sb-div" style={{ marginTop: 0 }}>
                <span>ARCHIVED FLOORS · {archivedFloorItems.length}</span>
              </div>
              {archivedFloorItems.map((af) => (
                <div
                  key={af.id}
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    gap: 6,
                    padding: "6px 8px",
                    borderRadius: 5,
                    border: "1px solid var(--rfs-line)",
                    background: "var(--rfs-code-bg)"
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {af.displayName}
                    </div>
                    <div className="mono mute" style={{ fontSize: 11 }}>
                      {af.threadCount} thread{af.threadCount === 1 ? "" : "s"} kept
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rfs-btn rfs-btn-outline"
                    style={{ padding: "2px 8px", fontSize: 11, flexShrink: 0 }}
                    onClick={() => void handleArchiveFloor(af.id, false)}
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
      <RfsContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />
    </dialog>
  );
}
