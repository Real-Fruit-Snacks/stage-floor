/* The right side of the split layout: the selected agent with its chat, terminal, family, changes and requests. */

import { AgentPortrait } from "../../components/AgentPortrait";
import { LatestOutput } from "../../components/LiveTranscript";
import { RfsSelect } from "../../components/RfsSelect";
import { ThreadFamilyTree } from "../../components/ThreadFamilyTree";
import { getRepoSuiteTheme, resolveFloorDisplayName } from "../../engine/suites";
import { formatShortAgentId } from "../../transport/t3code-adapter";
import { AgentTranscript } from "./AgentTranscript";
import { SplitComposer } from "./SplitComposer";
import { SplitDiff } from "./SplitDiff";
import { SplitInbox } from "./SplitInbox";
import { fieldsOf } from "../still";
import type { ViewProps } from "./types";

export function CommandCenter({ studio, actions }: ViewProps) {
  const { setActiveRepo, setSelectedId, splitTab, setSplitTab, splitFontPx, setSplitFontPx, splitBodyRef } = studio.nav;
  const { isLight } = studio.theme;
  const { setDestructive } = studio.dialogs;
  const { showToast } = studio.notices;
  const { settings } = studio.workspace;
  const { setAgents, familyByThread, loadingFamilyThreadId } = studio.threads;
  const { connStatus, getTransportForAgent } = studio.link;
  const { pendingCount, selectedAgent, repos, prioritizedAgents, repoSuites, hqDisplayName } = studio.model;
  const { fetchThreadFamily } = studio.inspection;
  const { handleOpenFamilyThread, enterRepoSuite } = actions;
  const selSuite = repoSuites.find((s) => (selectedAgent.projectId ? s.projectId === selectedAgent.projectId : s.repo === selectedAgent.repo));
  const selTheme = selSuite?.theme ?? getRepoSuiteTheme(selectedAgent.repo, Math.max(0, repos.indexOf(selectedAgent.repo)));
  const selFloorName = selSuite?.displayName ?? resolveFloorDisplayName(selectedAgent.repo, settings.floorDisplayNames);
  const targetOptions = prioritizedAgents.slice(0, 60).map((a) => {
    const st = repoSuites.find((s) => (a.projectId ? s.projectId === a.projectId : s.repo === a.repo));
    const fl = st?.theme.floorLabel ?? "F2";
    const fn = st?.displayName ?? resolveFloorDisplayName(a.repo, settings.floorDisplayNames);
    return {
      value: a.id,
      label: `${a.name} · ${fl}`,
      hint: `${fn} · ${a.worktree} · ${a.model}`
    };
  });

  return (
    <aside className="cmd-center" style={{ borderTop: `3px solid ${selTheme.accent}` }}>
      <div className="rfs-card-head" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8, minWidth: 0, flexWrap: "nowrap" }}>
          <AgentPortrait appearance={selectedAgent.appearance} size={28} isLight={isLight} />
          <div style={{ minWidth: 0, display: "grid", gap: 3 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="rfs-badge"
                style={{ borderColor: selTheme.inkVar, cursor: "pointer", padding: "0 6px", fontSize: 11 }}
                title={selSuite ? `Jump to ${selTheme.floorLabel} · ${selFloorName}` : `${hqDisplayName}`}
                onClick={() => {
                  if (selSuite) enterRepoSuite(selSuite.suiteKey, selectedAgent.id);
                  else setActiveRepo("all");
                }}
              >
                <span className="k" style={{ color: selTheme.inkVar }}>[{selTheme.floorLabel}]</span> {selFloorName}
              </button>
              <RfsSelect
                compact
                ariaLabel="Command Center target agent"
                value={selectedAgent.id}
                options={targetOptions}
                onChange={(id) => setSelectedId(id)}
              />
            </div>
            <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {selectedAgent.worktree} · {selectedAgent.model}{selectedAgent.thinkingLevel ? ` · think:${selectedAgent.thinkingLevel}` : ""}
            </div>
          </div>
        </div>
        <button
          className="rfs-btn rfs-btn-fault"
          type="button"
          style={{ padding: "3px 8px" }}
          onClick={() =>
            setDestructive({
              title: `Stop ${formatShortAgentId(selectedAgent.id)}?`,
              body: `Sends SIGTERM to ${selectedAgent.name}'s active PTY in ${selectedAgent.worktree}. Uncommitted files remain on disk.`,
              confirmLabel: "Terminate Bay",
              uses: ({ model }) => fieldsOf(model.allAgents.find((a) => a.id === selectedAgent.id), "name", "worktree", "activeRunId"),
              onConfirm: () => {
                void getTransportForAgent(selectedAgent.id).interruptTurn(selectedAgent.id).then((ok) => {
                  if (!ok) return;
                  setAgents((prev) => prev.map((a) => (a.id === selectedAgent.id ? { ...a, state: "idle", bubble: "stopped" } : a)));
                  showToast(`[ok] terminated ${selectedAgent.id}`);
                });
              }
            })
          }
        >
          Kill...
        </button>
      </div>
      <div className="cc-tabs" role="tablist" aria-label="Command Center tabs">
        {(["chat", "pty", "family", "diff", "inbox"] as const).map((t) => (
          <button key={t} className="cc-tab" role="tab" aria-selected={splitTab === t} type="button" onClick={() => setSplitTab(t)}>
            {t === "inbox"
              ? `inbox (${pendingCount})`
              : t === "family" && (familyByThread[selectedAgent.id]?.nodes.length ?? 0) > 1
                ? `family (${familyByThread[selectedAgent.id]!.nodes.length})`
                : t}
          </button>
        ))}
      </div>
        <div className="row" style={{ justifyContent: "space-between", padding: "6px 12px", borderBottom: "1px dashed var(--rfs-line-strong)", background: "var(--rfs-code-bg)", fontFamily: "var(--rfs-font-mono)", fontSize: 11 }}>
          <span className={connStatus === "connected" ? "t-ok" : "t-steel"}>
            [{connStatus === "connected" ? "live" : "sandbox"}] {selectedAgent.cli}
          </span>
          <span className="row" style={{ gap: 4 }}>
            <button className="rfs-btn" type="button" style={{ padding: "1px 6px" }} aria-label="Decrease font size" onClick={() => setSplitFontPx((n) => Math.max(10, n - 1))}>-</button>
            <span>{splitFontPx}px</span>
            <button className="rfs-btn" type="button" style={{ padding: "1px 6px" }} aria-label="Increase font size" onClick={() => setSplitFontPx((n) => Math.min(16, n + 1))}>+</button>
            <LatestOutput target={splitBodyRef} />
          </span>
        </div>
      <div ref={splitBodyRef} className="cc-body" style={{ fontSize: splitFontPx }}>
        {splitTab === "pty" && selectedAgent.ptyLog.join("\n")}
        {splitTab === "chat" && (
          <AgentTranscript studio={studio} actions={actions} scrollRef={splitBodyRef} onTerminalOpened={() => setSplitTab("pty")} />
        )}
        {splitTab === "family" && (
          selectedAgent.id === "ORCH-01" || selectedAgent.id === "FRONT-01" ? (
            <div className="mute" style={{ whiteSpace: "normal" }}>
              Select a repo thread bay to inspect its parent/subagent family tree.
            </div>
          ) : (
            <ThreadFamilyTree
              compact
              family={familyByThread[selectedAgent.id] ?? null}
              activeThreadId={selectedAgent.id}
              loading={loadingFamilyThreadId === selectedAgent.id}
              onRefresh={() => void fetchThreadFamily(selectedAgent.id)}
              onSelectThread={handleOpenFamilyThread}
            />
          )
        )}
        {splitTab === "diff" && <SplitDiff studio={studio} />}
        {splitTab === "inbox" && <SplitInbox studio={studio} actions={actions} />}
      </div>
      <SplitComposer studio={studio} actions={actions} theme={selTheme} floorName={selFloorName} />
    </aside>
  );
}
