/* The left column of the studio layout: the pages, the agent filter and the agents of each floor. */

import { AgentPortrait } from "../../components/AgentPortrait";
import { NavIcon, UiIcon } from "../../components/NavIcon";
import type { RepoSuiteSummary } from "../../engine/suites";
import type { FloorAgent } from "../../transport/types";
import type { PageId } from "../navigation";
import type { ViewProps } from "./types";

export function StudioSidebar({ studio, actions }: ViewProps) {
  const {
    page, setPage, activeRepo, setActiveRepo, sidebarCollapsed, setSidebarCollapsed, sidebarUserToggledRef
  } = studio.nav;
  const { setNewAgentOpen } = studio.dialogs;
  const {
    searchRoster, setSearchRoster, serverSearchHits, setServerSearchHits, searchingServer, setSearchingServer,
    serverSearchSeqRef
  } = studio.roster;
  const { showToast } = studio.notices;
  const { connStatus, transportRef } = studio.link;
  const { visibleAgents, pendingCount, repoSuites, hqDisplayName } = studio.model;
  const { handleOpenSearchedThread, openHqContextMenu } = actions;

  return (
    <aside className={`sidebar ${sidebarCollapsed ? "is-collapsed" : ""}`}>
      <div className="sb-head">
        <div className="sb-hide">
          <div className="sb-title">Workspace</div>
        </div>
        <button
          className="rfs-btn rfs-btn-sm"
          type="button"
          aria-label="Toggle sidebar"
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => {
            sidebarUserToggledRef.current = true;
            setSidebarCollapsed((c) => !c);
          }}
        >
          <UiIcon name={sidebarCollapsed ? "chevron-right" : "chevron-left"} size={13} />
        </button>
      </div>

      <div className="sb-scroll">
        {(
          [
            ["floor", "Studio floor"],
            ["wall", "Mission control"],
            ["thread", "Thread timeline"],
            ["preview", "Live preview"],
            ["pty", "Terminals"],
            ["diffs", "Git changes"],
            ["inbox", "Approvals"],
            ["routing", "Model routing"],
            ["tasks", "Tasks"],
            ["memory", "Hive memory"],
            ["mcp", "MCP & schedules"],
            ["settings", "Settings"]
          ] as Array<[PageId, string]>
        ).map(([pid, label]) => (
          <button
            key={pid}
            type="button"
            className="rfs-nav-btn"
            title={sidebarCollapsed ? label : undefined}
            aria-label={sidebarCollapsed ? label : undefined}
            aria-current={page === pid ? "page" : undefined}
            onClick={() => setPage(pid)}
          >
            <NavIcon page={pid} size={18} />
            <span className="sb-hide">{label}</span>
            {pid === "inbox" && pendingCount > 0 && <span className="nav-count sb-hide">{pendingCount}</span>}
          </button>
        ))}

        <div className="sb-div sb-hide">
          <span>THREADS · {visibleAgents.length}</span>
          <button className="rfs-btn" type="button" style={{ padding: "1px 6px", fontSize: 11 }} onClick={() => setNewAgentOpen(true)}>
            + Spawn
          </button>
        </div>
        <input
          className="rfs-input sb-hide"
          aria-label="Filter agents and worktrees"
          value={searchRoster}
          onChange={(e) => {
            serverSearchSeqRef.current += 1;
            setSearchingServer(false);
            setSearchRoster(e.target.value);
            if (e.target.value.trim().length < 2) setServerSearchHits([]);
          }}
          placeholder="Find an agent or worktree"
        />
        {connStatus === "connected" && searchRoster.trim().length >= 2 && (
          <div className="sb-hide" style={{ display: "grid", gap: 4, marginBottom: 6 }}>
            <button
              type="button"
              className="rfs-btn rfs-btn-outline"
              disabled={searchingServer}
              style={{ width: "100%", justifyContent: "center", fontSize: 11, height: 26 }}
              onClick={async () => {
                const qStr = searchRoster.trim();
                const seq = ++serverSearchSeqRef.current;
                setSearchingServer(true);
                const hits = (await transportRef.current.searchThreads?.(qStr, 20)) ?? [];
                if (serverSearchSeqRef.current !== seq) return;
                setServerSearchHits(hits);
                setSearchingServer(false);
                if (hits.length === 0) showToast(`[ok] 0 older server threads matched "${qStr}"`);
              }}
            >
              {searchingServer ? "Searching server history..." : `Search All Server History ("${searchRoster.trim().slice(0, 14)}")`}
            </button>
            {serverSearchHits.length > 0 && (
              <div style={{ display: "grid", gap: 3, padding: 6, borderRadius: 5, border: "1px dashed var(--rfs-line-strong)", background: "var(--rfs-code-bg)" }}>
                <div className="mono mute" style={{ fontSize: 11 }}>
                  SERVER HISTORY ({serverSearchHits.length})
                </div>
                {serverSearchHits.slice(0, 8).map((hit) => (
                  <button
                    key={hit.threadId}
                    type="button"
                    className="roster-row"
                    style={{ padding: "5px 6px", gridTemplateColumns: "minmax(0, 1fr)" }}
                    onClick={() => handleOpenSearchedThread(hit)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {hit.title}
                      </div>
                      <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        [{hit.repo}] {hit.snippet || "Open thread"}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="sb-hide">
          <button
            type="button"
            className={`repo-suite-btn ${activeRepo === "all" ? "is-active" : ""}`}
            style={{ marginBottom: 4 }}
            title={`Open F1 ${hqDisplayName} (right-click to rename)`}
            onClick={() => {
              setActiveRepo("all");
              if (page !== "floor" && page !== "tasks") setPage("floor");
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openHqContextMenu(e);
            }}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              F1 · {hqDisplayName}
            </span>
            <span className="t-steel">{repoSuites.length} {repoSuites.length === 1 ? "floor" : "floors"}</span>
          </button>
          {repoSuites.map((suite) => <SidebarFloor key={suite.suiteKey} studio={studio} actions={actions} suite={suite} />)}
        </div>
      </div>
    </aside>
  );
}

function SidebarFloor({ studio, actions, suite }: ViewProps & { suite: RepoSuiteSummary }) {
  const { activeRepo, selectedId } = studio.nav;
  const {
    searchRoster, collapsedFloors, setCollapsedFloors, expandedSuiteLimits, setExpandedSuiteLimits
  } = studio.roster;
  const { openSuiteContextMenu } = actions;
  const suiteKey = suite.suiteKey;
  const q = searchRoster.trim().toLowerCase();
  const list = suite.agents.filter(
    (a) =>
      !q || a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q) || a.worktree.toLowerCase().includes(q)
  );
  if (!list.length && q) return null;
  const repoGates = suite.pendingGates.length;
  const isSuiteActive = activeRepo === suiteKey || activeRepo === suite.repo;
  const isCollapsed = Boolean(collapsedFloors[suiteKey]) && !q;

  return (
    <div>
      <button
        type="button"
        className={`repo-suite-btn ${isSuiteActive ? "is-active" : ""}`}
        style={isSuiteActive ? { borderColor: suite.theme.accent } : undefined}
        aria-expanded={!isCollapsed}
        title={
          isCollapsed
            ? `Expand ${suite.theme.floorLabel} · ${suite.displayName} (right-click to manage)`
            : `Collapse ${suite.theme.floorLabel} · ${suite.displayName} (right-click to manage)`
        }
        onClick={() =>
          setCollapsedFloors((prev) => ({
            ...prev,
            [suiteKey]: !prev[suiteKey]
          }))
        }
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openSuiteContextMenu(e, suiteKey, true);
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0 }}>
          <svg
            className={`repo-suite-chev ${isCollapsed ? "" : "is-open"}`}
            viewBox="0 0 12 12"
            width="10"
            height="10"
            aria-hidden="true"
          >
            <path
              d="M4.25 2.5L7.75 6L4.25 9.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
          </svg>
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: 1,
              background: suite.theme.accent,
              flexShrink: 0
            }}
          />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {suite.theme.floorLabel} · {suite.displayName} ({list.length})
          </span>
        </span>
        {repoGates > 0 ? (
          <span className="t-warn">[!] {repoGates}</span>
        ) : (
          <span className="mute">{isSuiteActive ? "open" : "suite"}</span>
        )}
      </button>
      {!isCollapsed &&
        (() => {
          const defaultLimit = q ? 25 : 10;
          const visibleLimit = expandedSuiteLimits[suiteKey] ?? defaultLimit;
          let visibleList = list.slice(0, visibleLimit);
          if (selectedId && !visibleList.some((a) => a.id === selectedId)) {
            const sel = list.find((a) => a.id === selectedId);
            if (sel) visibleList = [sel, ...visibleList.slice(0, Math.max(0, visibleLimit - 1))];
          }
          const remaining = Math.max(0, list.length - visibleList.length);
          return (
            <>
              {visibleList.map((a) => <RosterRow key={a.id} studio={studio} actions={actions} agent={a} suiteKey={suiteKey} />)}
              {remaining > 0 && (
                <button
                  type="button"
                  className="rfs-btn rfs-btn-outline"
                  style={{ width: "100%", justifyContent: "center", margin: "4px 0 6px", fontSize: 11, height: 26 }}
                  onClick={() =>
                    setExpandedSuiteLimits((prev) => ({
                      ...prev,
                      [suiteKey]: (prev[suiteKey] ?? defaultLimit) + 25
                    }))
                  }
                >
                  + Show more ({remaining} remaining)
                </button>
              )}
            </>
          );
        })()}
    </div>
  );
}

function RosterRow({ studio, actions, agent: a, suiteKey }: ViewProps & { agent: FloorAgent; suiteKey: string }) {
  const { activeRepo, setActiveRepo, selectedId, setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { openAgentContextMenu } = actions;

  return (
    <button
      type="button"
      className={`roster-row ${a.id === selectedId ? "is-active" : ""}`}
      onClick={() => {
        if (a.id === selectedId) {
          setSelectedId(null);
          return;
        }
        setSelectedId(a.id);
        if (activeRepo !== "all" && activeRepo !== suiteKey && activeRepo !== a.repo) {
          setActiveRepo(suiteKey);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openAgentContextMenu(e, a);
      }}
    >
      <AgentPortrait appearance={a.appearance} size={28} isLight={isLight} />
      <div style={{ minWidth: 0 }}>
        <div className="row" style={{ justifyContent: "space-between", gap: 4 }}>
          <strong style={{ fontSize: 12 }}>
            {a.pinnedAt ? "[pin] " : ""}
            {a.relationshipToParent === "subagent" ? (
              <span className="mono t-steel" style={{ fontSize: 11 }}>[sub] </span>
            ) : a.relationshipToParent === "fork" ? (
              <span className="mono t-beacon" style={{ fontSize: 11 }}>[fork] </span>
            ) : null}
            {a.name}
          </strong>
          <span
            className={`rfs-badge ${a.state === "alert" ? "b-warn" : a.state === "typing" ? "b-beacon" : "b-steel"}`}
            style={{ padding: "0 4px", fontSize: 11 }}
          >
            <span className="k">
              [{a.state === "alert" ? "gate" : a.state === "typing" ? "run" : a.state === "sleeping" ? "zzz" : "idle"}]
            </span>
          </span>
        </div>
        <div className="mono mute" style={{ fontSize: 11 }}>
          {a.model} · {a.ctxPct}%
        </div>
        <div className="ctx-track">
          <div className="ctx-fill" style={{ width: `${a.ctxPct}%` }} />
        </div>
      </div>
    </button>
  );
}
