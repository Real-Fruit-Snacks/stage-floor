import { useEffect, useRef, useState } from "react";
import type {
  ApprovalGate,
  AutomationItem,
  BlackboardFact,
  FloorAgent,
  KanbanTask,
  McpServerItem,
  ProviderQuota,
  RoleTier
} from "../transport/types";
import type { HiveCliConfig, HiveCronRun, HiveHandoff } from "../transport/hive-client";
import {
  DIRECTOR_AGENTS_MD,
  DIRECTOR_T3_JSON,
  resolveProviderForTier
} from "../engine/director-brain";
import { RfsSelect } from "./RfsSelect";

/* --------------------------------------------------------------------------
   1. UNIFIED APPROVAL INBOX
   -------------------------------------------------------------------------- */
export function ApprovalInboxView({
  gates,
  onResolve
}: {
  gates: ApprovalGate[];
  onResolve: (id: string, decision: "approved" | "denied", always?: boolean) => void;
}) {
  const [filter, setFilter] = useState<"pending" | "resolved" | "all">("pending");
  const visible = gates.filter((g) =>
    filter === "all" ? true : filter === "pending" ? g.status === "pending" : g.status !== "pending"
  );

  return (
    <div className="page-wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="rfs-seg" role="group" aria-label="Filter approval gates">
          {(["pending", "resolved", "all"] as const).map((f) => (
            <button key={f} className="rfs-seg-btn" aria-pressed={filter === f} type="button" onClick={() => setFilter(f)}>
              {f === "pending" ? `Pending (${gates.filter((g) => g.status === "pending").length})` : f === "resolved" ? "Resolved" : "All"}
            </button>
          ))}
        </div>
        <span className="rfs-badge b-steel">
          <span className="k">[Alt+Enter]</span> approve top gate
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="rfs-card">
          <div className="rfs-card-body mono mute" style={{ textAlign: "center", padding: 32 }}>
            <span className="rfs-badge b-ok">
              <span className="k">[ok]</span> 0 pending gates
            </span>
            <div style={{ marginTop: 10 }}>Crew running hands-off — Director will escalate here only if blocked.</div>
          </div>
        </div>
      ) : (
        visible.map((g) => (
          <div
            key={g.id}
            className="rfs-card"
            style={{
              borderLeft: `3px solid ${g.status === "pending" ? "var(--rfs-warn)" : g.status === "approved" ? "var(--rfs-ok)" : "var(--rfs-fail)"}`,
              opacity: g.status === "pending" ? 1 : 0.72
            }}
          >
            <div className="rfs-card-body" style={{ display: "grid", gap: 9 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="row">
                  <span className={`rfs-badge ${g.status === "pending" ? "b-warn" : g.status === "approved" ? "b-ok" : "b-fail"}`}>
                    <span className="k">{g.status === "pending" ? "[!]" : g.status === "approved" ? "[ok]" : "[x]"}</span> {g.agentName}
                  </span>
                  <span className="mono mute">{g.worktree} · {g.age}</span>
                </div>
                <span className="rfs-badge b-steel">
                  <span className="k">[scope]</span> {g.scope}
                </span>
              </div>
              <strong>{g.title}</strong>
              <div className="mono t-beacon" style={{ padding: "7px 9px", background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 4 }}>
                {g.command}
              </div>
              {g.status === "pending" ? (
                <div className="row">
                  <button className="rfs-btn rfs-btn-steel" type="button" onClick={() => onResolve(g.id, "approved", false)}>
                    Approve Once
                  </button>
                  <button className="rfs-btn" type="button" onClick={() => onResolve(g.id, "approved", true)}>
                    Always Allow in Thread
                  </button>
                  <button className="rfs-btn rfs-btn-outline" type="button" onClick={() => onResolve(g.id, "denied")}>
                    Deny
                  </button>
                </div>
              ) : (
                <div className="mono mute" style={{ fontSize: 11 }}>
                  resolved as {g.status}
                </div>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

/* --------------------------------------------------------------------------
   2. DIRECTOR MODEL ROUTING, ROLE TIERS & QUOTA / 429 FAILOVER
   -------------------------------------------------------------------------- */
export function DirectorRoutingView({
  providers,
  tiers,
  onUpdateProviders,
  onUpdateTiers,
  onDispatchAll
}: {
  providers: ProviderQuota[];
  tiers: RoleTier[];
  onUpdateProviders: (next: ProviderQuota[]) => void;
  onUpdateTiers: (next: RoleTier[]) => void;
  onDispatchAll: (summary: string) => void;
}) {
  const [autoFailover, setAutoFailover] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const subtasks = [
    { id: "s1", agentId: "CLAUDE-A", bay: "Architect · Bay 02", task: "Harden RFC 7636 PKCE verifier bounds", wt: "wt/auth-pkce", tier: "t1" },
    { id: "s2", agentId: "CODEX-B", bay: "Verifier · Bay 03", task: "Run Postgres integration test suite", wt: "wt/test-suite", tier: "t2" },
    { id: "s3", agentId: "GEMINI-C", bay: "Designer · Bay 04", task: "Audit LX 512 Alabaster Day contrast", wt: "wt/ui-tokens", tier: "t2" },
    { id: "s4", agentId: "LOCAL-D", bay: "Archivist · Bay 06", task: "Compact SQLite blackboard & CHANGELOG", wt: "wt/memory-db", tier: "t3" }
  ];

  const resolveSeat = (subId: string, tierId: string) =>
    resolveProviderForTier(tierId, providers, tiers, autoFailover, overrides[subId]);

  return (
    <div className="page-wrap">
      <section className="rfs-card">
        <div className="rfs-card-head">
          <div className="row">
            <h2 className="rfs-card-title">PROVIDERS &amp; ROLLING SOFT BUDGETS</h2>
            <span className="rfs-badge b-steel">
              <span className="k">[usage.ts]</span> 5h rolling ledger + 429 cooldown
            </span>
          </div>
          <label className="row" style={{ cursor: "pointer", fontSize: 12 }}>
            <input type="checkbox" className="rfs-switch" checked={autoFailover} onChange={(e) => setAutoFailover(e.target.checked)} />
            <span>Auto-reroute past soft cap or 429</span>
          </label>
        </div>
        <div className="rfs-card-body four-col">
          {providers.map((p) => {
            const over = !p.local && p.usedPct >= p.softCap;
            const lit = Math.round(p.usedPct / 5);
            return (
              <div
                key={p.id}
                style={{
                  background: p.rateLimited ? "var(--rfs-fail-wash)" : "var(--rfs-code-bg)",
                  border: `1px solid ${p.rateLimited ? "var(--rfs-fail)" : over ? "var(--rfs-warn)" : "var(--rfs-line)"}`,
                  borderRadius: 6,
                  padding: 11,
                  display: "grid",
                  gap: 8
                }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{p.name}</strong>
                  <span className={`rfs-badge ${p.rateLimited ? "b-fail" : over ? "b-warn" : "b-ok"}`}>
                    <span className="k">{p.rateLimited ? "[429]" : over ? "[!]" : "[ok]"}</span>
                  </span>
                </div>
                <div className="mono mute" style={{ fontSize: 11 }}>{p.models}</div>
                <div className="rfs-led-ladder">
                  {Array.from({ length: 20 }, (_, i) => {
                    const cls = i < lit ? (p.rateLimited ? "f" : p.local ? "ok" : i >= Math.round(p.softCap / 5) ? "w" : i > 11 ? "b" : "s") : "";
                    return <i key={i} className={cls} />;
                  })}
                </div>
                <div className="row" style={{ justifyContent: "space-between", fontSize: 11 }}>
                  <span className="mono">5h: <strong>{p.usedPct}%</strong></span>
                  <span className="mono mute">{p.local ? "unlimited" : `cap ${p.softCap}%`}</span>
                </div>
                <div className="row">
                  <button
                    className={`rfs-btn ${p.rateLimited ? "rfs-btn-fault" : ""}`}
                    type="button"
                    style={{ padding: "3px 7px", fontSize: 11 }}
                    onClick={() =>
                      onUpdateProviders(providers.map((x) => (x.id === p.id ? { ...x, rateLimited: !x.rateLimited } : x)))
                    }
                  >
                    {p.rateLimited ? "Clear 429" : "Sim 429"}
                  </button>
                  {!p.local && (
                    <button
                      className="rfs-btn rfs-btn-outline"
                      type="button"
                      style={{ padding: "3px 7px", fontSize: 11 }}
                      onClick={() =>
                        onUpdateProviders(
                          providers.map((x) => (x.id === p.id ? { ...x, usedPct: x.usedPct >= 95 ? 20 : Math.min(100, x.usedPct + 25) } : x))
                        )
                      }
                    >
                      +25%
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="two-col">
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">ROLE TIERS &amp; FALLBACK CHAINS</h2>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            {tiers.map((t) => (
              <div key={t.id} style={{ background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 5, padding: 10, display: "grid", gap: 7 }}>
                <div className="row">
                  <span className={`rfs-badge ${t.id === "t1" ? "b-beacon" : t.id === "t3" ? "b-ok" : "b-steel"}`}>
                    <span className="k">{t.tag}</span>
                  </span>
                  <strong>{t.name}</strong>
                </div>
                <div className="mute" style={{ fontSize: 12 }}>{t.desc}</div>
                <div className="row" style={{ fontSize: 11 }}>
                  {(["primary", "fallback1", "fallback2"] as const).map((slot, si) => (
                    <div key={slot} className="mono mute row" style={{ gap: 4 }}>
                      <span>{si + 1}:</span>
                      <RfsSelect
                        compact
                        ariaLabel={`${t.name} ${slot} provider`}
                        value={t[slot]}
                        options={providers.map((pr) => ({ value: pr.id, label: pr.name }))}
                        onChange={(val) =>
                          onUpdateTiers(tiers.map((x) => (x.id === t.id ? { ...x, [slot]: val } : x)))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">DIRECTOR DISPATCH PREVIEW</h2>
            <button className="rfs-btn rfs-btn-horizon" type="button" onClick={() => onDispatchAll("Dispatched 4 worktrees using active routing policy")}>
              Dispatch All 4 Bays -&gt;
            </button>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
            {subtasks.map((s) => {
              const res = resolveSeat(s.id, s.tier);
              return (
                <div
                  key={s.id}
                  style={{
                    background: "var(--rfs-code-bg)",
                    border: "1px solid var(--rfs-line)",
                    borderLeft: `3px solid ${res.prov.local ? "var(--rfs-ok)" : res.failover ? "var(--rfs-beacon)" : "var(--rfs-steel-ink)"}`,
                    borderRadius: 5,
                    padding: 10,
                    display: "grid",
                    gap: 6
                  }}
                >
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <div className="row">
                      <strong>{s.bay}</strong>
                      <span className="rfs-badge">
                        <span className="k t-steel">[wt]</span> {s.wt}
                      </span>
                    </div>
                    <RfsSelect
                      compact
                      align="end"
                      ariaLabel={`${s.bay} provider override`}
                      value={res.prov.id}
                      options={providers.map((pr) => ({ value: pr.id, label: pr.name }))}
                      onChange={(val) => setOverrides({ ...overrides, [s.id]: val })}
                    />
                  </div>
                  <div>{s.task}</div>
                  <span className={`rfs-badge ${res.failover ? "b-beacon" : res.prov.local ? "b-ok" : "b-steel"}`} style={{ justifySelf: "start" }}>
                    <span className="k">{res.failover ? "[rerouted]" : "[route]"}</span> {res.reason}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   3. TASKS KANBAN, HIVE BLACKBOARD, MCP/SKILLS & AUTOMATIONS
   -------------------------------------------------------------------------- */
export function TasksKanbanView({
  tasks,
  agents,
  activeRepo,
  onClearRepoScope,
  onAddTask,
  onEditTask,
  onCyclePriority,
  onDeleteTask,
  onToggleArchiveTask,
  onAdvanceTask,
  onMoveTaskBack,
  onDirectorAutoAssign,
  onDirectorAssignTask,
  onJumpToThread,
  onJumpToDiff
}: {
  tasks: KanbanTask[];
  agents: FloorAgent[];
  activeRepo: string | "all";
  onClearRepoScope: () => void;
  onAddTask: (title: string, priority: "p0" | "p1" | "p2") => void;
  onEditTask: (id: string, title: string) => void;
  onCyclePriority: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onToggleArchiveTask: (id: string) => void;
  onAdvanceTask: (id: string) => void;
  onMoveTaskBack: (id: string) => void;
  onDirectorAutoAssign: () => void;
  onDirectorAssignTask: (task: KanbanTask) => void;
  onJumpToThread: (agentId: string) => void;
  onJumpToDiff: (agentId: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [draftPrio, setDraftPrio] = useState<"p0" | "p1" | "p2">("p1");
  const [showArchived, setShowArchived] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const scopedTasks = tasks.filter(
    (t) =>
      (activeRepo === "all" || !t.repo || t.repo === activeRepo) &&
      (showArchived ? true : !t.archived)
  );
  const archivedCount = tasks.filter(
    (t) => Boolean(t.archived) && (activeRepo === "all" || !t.repo || t.repo === activeRepo)
  ).length;
  const queuedCount = scopedTasks.filter((t) => t.col === 0 && !t.archived).length;

  const cols = [
    { name: "Queued", k: "[queue]", cls: "b-steel" },
    { name: "In Worktrees", k: "[run]", cls: "b-beacon" },
    { name: "Ready to Merge", k: "[ok]", cls: "b-ok" }
  ];

  const prioBadge = (p: KanbanTask["priority"]) =>
    p === "p0" ? "b-fail" : p === "p2" ? "b-steel" : "b-beacon";

  return (
    <div className="page-wrap">
      <div className="rfs-card">
        <div className="rfs-card-body row" style={{ justifyContent: "space-between" }}>
          <div className="row">
            <span className="rfs-badge b-beacon"><span className="k">[orch]</span> Director Kanban Control</span>
            {activeRepo !== "all" ? (
              <span className="row" style={{ gap: 6 }}>
                <span className="rfs-badge b-steel"><span className="k">[suite]</span> {activeRepo}</span>
                <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={onClearRepoScope}>
                  Show All Repos
                </button>
              </span>
            ) : (
              <span className="mute" style={{ fontSize: 12 }}>
                Director (ORCH-01) routes queued cards to specialist worktrees using active Role Tiers &amp; quotas.
              </span>
            )}
          </div>
          <div className="row" style={{ gap: 6 }}>
            {archivedCount > 0 && (
              <button
                className="rfs-btn rfs-btn-outline"
                type="button"
                aria-pressed={showArchived}
                style={{ fontSize: 11 }}
                onClick={() => setShowArchived((s) => !s)}
              >
                {showArchived ? "Hide Archived" : `Archived (${archivedCount})`}
              </button>
            )}
            <button
              className="rfs-btn rfs-btn-steel"
              type="button"
              disabled={queuedCount === 0}
              onClick={onDirectorAutoAssign}
            >
              Director Auto-Assign Queued ({queuedCount}) -&gt;
            </button>
          </div>
        </div>
      </div>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const v = draft.trim();
          if (!v) return;
          onAddTask(v, draftPrio);
          setDraft("");
        }}
      >
        <RfsSelect
          ariaLabel="New task priority"
          value={draftPrio}
          style={{ width: 88 }}
          options={[
            { value: "p0", label: "[p0]", hint: "Critical / blocker" },
            { value: "p1", label: "[p1]", hint: "Normal priority" },
            { value: "p2", label: "[p2]", hint: "Low / backlog" }
          ]}
          onChange={setDraftPrio}
        />
        <input
          className="rfs-input"
          style={{ flex: 1 }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            activeRepo !== "all"
              ? `Add task to ${activeRepo} backlog...`
              : "Add task to backlog (or ask Director on the Floor)..."
          }
        />
        <button className="rfs-btn rfs-btn-horizon" type="submit">+ Add Task</button>
      </form>

      <div className="three-col">
        {cols.map((c, ci) => {
          const list = scopedTasks.filter((t) => t.col === ci);
          return (
            <div key={c.name} style={{ background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 6, padding: 10, display: "grid", gap: 8, alignContent: "start" }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className={`rfs-badge ${c.cls}`}><span className="k">{c.k}</span> {list.length}</span>
                <span className="mono mute">{c.name}</span>
              </div>
              {list.map((t) => {
                const owner = t.agentId ? agents.find((a) => a.id === t.agentId) : undefined;
                const isEditing = editingId === t.id;
                return (
                  <div
                    key={t.id}
                    style={{
                      background: "var(--rfs-surface)",
                      border: "1px solid var(--rfs-line)",
                      borderRadius: 5,
                      padding: 10,
                      display: "grid",
                      gap: 7,
                      opacity: t.archived ? 0.62 : 1
                    }}
                  >
                    <div className="row" style={{ justifyContent: "space-between", gap: 4 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <button
                          type="button"
                          className={`rfs-badge ${prioBadge(t.priority)}`}
                          style={{ cursor: "pointer", fontSize: 10, padding: "0 5px" }}
                          title="Click to cycle priority (p0 / p1 / p2)"
                          onClick={() => onCyclePriority(t.id)}
                        >
                          <span className="k">[{t.priority ?? "p1"}]</span>
                        </button>
                        <span className="mono mute" style={{ fontSize: 10 }}>{t.id}</span>
                        {t.repo && <span className="mono mute" style={{ fontSize: 10 }}>· {t.repo}</span>}
                      </div>
                      <div className="row" style={{ gap: 4 }}>
                        {owner ? (
                          <span className="rfs-badge b-steel" style={{ fontSize: 10, padding: "0 5px" }}>
                            <span className="k">[{owner.name}]</span>
                          </span>
                        ) : (
                          <span className="mono mute" style={{ fontSize: 10 }}>unassigned</span>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <form
                        className="row"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = editDraft.trim();
                          if (trimmed) onEditTask(t.id, trimmed);
                          setEditingId(null);
                        }}
                      >
                        <input
                          className="rfs-input"
                          style={{ flex: 1, padding: "4px 6px", fontSize: 12 }}
                          value={editDraft}
                          autoFocus
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                        <button className="rfs-btn rfs-btn-steel" type="submit" style={{ padding: "2px 7px", fontSize: 11 }}>
                          Save
                        </button>
                      </form>
                    ) : (
                      <strong style={{ fontSize: 13 }}>{t.title}</strong>
                    )}

                    <div className="row" style={{ justifyContent: "space-between", gap: 4 }}>
                      <span className="rfs-badge"><span className="k t-steel">[{t.tag}]</span></span>
                      <div className="row" style={{ gap: 4 }}>
                        {owner && (
                          <>
                            <button
                              className="rfs-btn rfs-btn-outline"
                              type="button"
                              style={{ padding: "2px 6px", fontSize: 10 }}
                              title={`Open ${owner.name}'s Thread Timeline`}
                              onClick={() => onJumpToThread(owner.id)}
                            >
                              Thread
                            </button>
                            <button
                              className="rfs-btn rfs-btn-outline"
                              type="button"
                              style={{ padding: "2px 6px", fontSize: 10 }}
                              title={`Inspect ${owner.name}'s Git Diffs`}
                              onClick={() => onJumpToDiff(owner.id)}
                            >
                              Diff
                            </button>
                          </>
                        )}
                        <button
                          className="rfs-btn rfs-btn-outline"
                          type="button"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          onClick={() => {
                            setEditingId(t.id);
                            setEditDraft(t.title);
                          }}
                        >
                          Edit
                        </button>
                        {ci === 2 && (
                          <button
                            className="rfs-btn rfs-btn-outline"
                            type="button"
                            style={{ padding: "2px 6px", fontSize: 10 }}
                            onClick={() => onToggleArchiveTask(t.id)}
                          >
                            {t.archived ? "Restore" : "Archive"}
                          </button>
                        )}
                        <button
                          className="rfs-btn rfs-btn-outline"
                          type="button"
                          style={{ padding: "2px 6px", fontSize: 10 }}
                          aria-label={`Delete ${t.id}`}
                          onClick={() => onDeleteTask(t.id)}
                        >
                          x
                        </button>
                      </div>
                    </div>

                    <div className="row" style={{ justifyContent: "flex-end", gap: 4, borderTop: "1px dashed var(--rfs-line)", paddingTop: 6 }}>
                      {ci > 0 && (
                        <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 6px", fontSize: 11 }} onClick={() => onMoveTaskBack(t.id)}>
                          &lt;- Back
                        </button>
                      )}
                      {ci === 0 && (
                        <button className="rfs-btn rfs-btn-steel" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onDirectorAssignTask(t)}>
                          Director Assign
                        </button>
                      )}
                      {ci < 2 ? (
                        <button className="rfs-btn" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onAdvanceTask(t.id)}>
                          Move -&gt;
                        </button>
                      ) : (
                        <span className="mono t-ok" style={{ fontSize: 11 }}>{t.archived ? "archived" : "ready to merge"}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HiveMemoryView({
  facts,
  handoffs = [],
  hiveOnline = false,
  hiveDbPath,
  onAddFact,
  onSearchFacts,
  onPostHandoff,
  onAckHandoff,
  onRefreshHive
}: {
  facts: BlackboardFact[];
  handoffs?: HiveHandoff[];
  hiveOnline?: boolean;
  hiveDbPath?: string;
  onAddFact: (text: string) => void;
  onSearchFacts?: (query: string) => Promise<BlackboardFact[] | null>;
  onPostHandoff?: (toAgent: string, summary: string) => void;
  onAckHandoff?: (id: string, status: "read" | "done") => void;
  onRefreshHive?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [ftsHits, setFtsHits] = useState<BlackboardFact[] | null>(null);
  const [draft, setDraft] = useState("");
  const [handoffTo, setHandoffTo] = useState("ORCH-01");
  const [handoffText, setHandoffText] = useState("");
  const [docTab, setDocTab] = useState<"t3" | "agents">("t3");

  useEffect(() => {
    if (!hiveOnline || !onSearchFacts || !search.trim()) {
      setFtsHits(null);
      return;
    }
    let cancelled = false;
    const id = window.setTimeout(() => {
      void onSearchFacts(search.trim()).then((rows) => {
        if (!cancelled) setFtsHits(rows);
      });
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [search, hiveOnline, onSearchFacts]);

  const filtered =
    ftsHits !== null
      ? ftsHits
      : facts.filter(
          (f) =>
            !search.trim() ||
            f.text.toLowerCase().includes(search.toLowerCase()) ||
            f.author.toLowerCase().includes(search.toLowerCase())
        );

  return (
    <div className="page-wrap two-col">
      <div style={{ display: "grid", gap: 12 }}>
        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">HIVE BLACKBOARD (SQLITE FTS5)</h2>
            <div className="row" style={{ gap: 6 }}>
              <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-steel"}`}>
                <span className="k">{hiveOnline ? "[sqlite-fts5]" : "[local]"}</span>{" "}
                {hiveOnline ? "stagefloor-hive live" : "browser fallback"}
              </span>
              {onRefreshHive && (
                <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={onRefreshHive}>
                  Sync
                </button>
              )}
            </div>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div className="mono mute" style={{ fontSize: 11 }}>
              {hiveOnline
                ? `WAL DB: ${hiveDbPath ?? "~/.stage-floor/hive.db"} · BM25 FTS5 search active`
                : "Run `pnpm hive:http` to sync live with ~/.stage-floor/hive.db across Claude, Codex, Antigravity & OpenCode."}
            </div>
            <input
              className="rfs-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={hiveOnline ? "SQLite FTS5 search across all threads..." : "Search shared facts across t3code threads..."}
            />
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                const v = draft.trim();
                if (!v) return;
                onAddFact(v);
                setDraft("");
              }}
            >
              <input className="rfs-input" style={{ flex: 1 }} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Pin new shared fact..." />
              <button className="rfs-btn rfs-btn-steel" type="submit">Pin Fact</button>
            </form>
            <div style={{ display: "grid", gap: 7 }}>
              {filtered.map((f) => (
                <div key={f.id} className="breaker-row">
                  <div>
                    <span className="rfs-badge b-steel"><span className="k">[{f.author}]</span> {f.timestamp}</span>
                    <span style={{ marginLeft: 8 }}>{f.text}</span>
                  </div>
                </div>
              ))}
              {filtered.length === 0 && (
                <div className="mono mute" style={{ fontSize: 12 }}>0 matching facts</div>
              )}
            </div>
          </div>
        </div>

        {/* Cross-Agent Handoffs & Briefs */}
        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">CROSS-AGENT HANDOFFS &amp; BRIEFS</h2>
            <span className="rfs-badge b-beacon">
              <span className="k">[inbox]</span> {handoffs.filter((h) => h.status === "unread").length} unread
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 9 }}>
            {onPostHandoff && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const s = handoffText.trim();
                  if (!s) return;
                  onPostHandoff(handoffTo, s);
                  setHandoffText("");
                }}
              >
                <RfsSelect
                  value={handoffTo}
                  ariaLabel="Handoff recipient"
                  style={{ width: 122 }}
                  options={[
                    { value: "ORCH-01", label: "ORCH-01" },
                    { value: "CLAUDE-A", label: "CLAUDE-A" },
                    { value: "CODEX-B", label: "CODEX-B" },
                    { value: "GEMINI-C", label: "GEMINI-C" },
                    { value: "all", label: "@all" }
                  ]}
                  onChange={setHandoffTo}
                />
                <input
                  className="rfs-input"
                  style={{ flex: 1 }}
                  value={handoffText}
                  onChange={(e) => setHandoffText(e.target.value)}
                  placeholder="Post handoff note or review brief..."
                />
                <button className="rfs-btn rfs-btn-steel" type="submit">Post</button>
              </form>
            )}
            {handoffs.length === 0 ? (
              <div className="mono mute" style={{ fontSize: 12 }}>
                No cross-agent handoffs yet. Agents write here via MCP `post_handoff` and `report_status`.
              </div>
            ) : (
              handoffs.map((h) => (
                <div key={h.id} className="breaker-row" style={{ opacity: h.status === "done" ? 0.62 : 1 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className={`rfs-badge ${h.status === "unread" ? "b-beacon" : "b-steel"}`}>
                        <span className="k">[{h.kind}]</span> {h.fromAgent} -&gt; {h.toAgent}
                      </span>
                      <span className="mono mute" style={{ fontSize: 10 }}>{h.timestamp}</span>
                    </div>
                    <div style={{ marginTop: 4, fontSize: 12 }}>{h.summary}</div>
                  </div>
                  {onAckHandoff && h.status !== "done" && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline"
                      style={{ padding: "2px 7px", fontSize: 11 }}
                      onClick={() => onAckHandoff(h.id, "done")}
                    >
                      Done
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="rfs-card">
        <div className="rfs-card-head">
          <h2 className="rfs-card-title">PROJECT INSTRUCTIONS</h2>
          <div className="rfs-seg" role="group" aria-label="Project instruction files">
            <button className="rfs-seg-btn" aria-pressed={docTab === "t3"} type="button" onClick={() => setDocTab("t3")}>t3.json</button>
            <button className="rfs-seg-btn" aria-pressed={docTab === "agents"} type="button" onClick={() => setDocTab("agents")}>AGENTS.md</button>
          </div>
        </div>
        <pre className="mono" style={{ margin: 0, padding: 14, background: "var(--rfs-code-bg)", fontSize: 12, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
          {docTab === "t3" ? DIRECTOR_T3_JSON : DIRECTOR_AGENTS_MD}
        </pre>
      </div>
    </div>
  );
}

export function McpAndAutomationsView({
  mcps,
  automations,
  cliConfigs = [],
  cronRuns = [],
  hiveOnline = false,
  onToggleMcp,
  onToggleAutomation,
  onRunAutomation,
  onToast
}: {
  mcps: McpServerItem[];
  automations: AutomationItem[];
  cliConfigs?: HiveCliConfig[];
  cronRuns?: HiveCronRun[];
  hiveOnline?: boolean;
  onToggleMcp: (id: string) => void;
  onToggleAutomation: (id: string) => void;
  onRunAutomation: (a: AutomationItem) => void;
  onToast?: (msg: string) => void;
}) {
  const [activeCli, setActiveCli] = useState<string>(cliConfigs[0]?.id ?? "claude-code");
  const currentCfg = cliConfigs.find((c) => c.id === activeCli) ?? cliConfigs[0];

  return (
    <div className="page-wrap two-col">
      <div style={{ display: "grid", gap: 12 }}>
        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">MCP SERVERS &amp; SKILLS</h2>
            <span className="rfs-badge b-ok"><span className="k">[mit]</span> unlimited machines</span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
            {mcps.map((m) => (
              <div key={m.id} className="breaker-row">
                <div>
                  <div className="row">
                    <span className={`rfs-badge ${m.enabled ? "b-ok" : "b-warn"}`}><span className="k">[mcp]</span> {m.name}</span>
                    <span className="mono mute">{m.transport}</span>
                  </div>
                  <div className="mute" style={{ fontSize: 12, marginTop: 3 }}>{m.desc}</div>
                </div>
                <input type="checkbox" className="rfs-switch" checked={m.enabled} onChange={() => onToggleMcp(m.id)} aria-label={`Toggle ${m.name}`} />
              </div>
            ))}
          </div>
        </div>

        {/* 4-CLI Registration Snippets for stagefloor-hive */}
        {currentCfg && (
          <div className="rfs-card">
            <div className="rfs-card-head">
              <h2 className="rfs-card-title">REGISTER STAGEFLOOR-HIVE MCP</h2>
              <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-steel"}`}>
                <span className="k">[stdio]</span> {hiveOnline ? "resolved path" : "template"}
              </span>
            </div>
            <div className="rfs-card-body" style={{ display: "grid", gap: 9 }}>
              <div className="rfs-seg" role="tablist" aria-label="CLI MCP configuration target">
                {cliConfigs.map((cfg) => (
                  <button
                    key={cfg.id}
                    type="button"
                    role="tab"
                    className="rfs-seg-btn"
                    aria-selected={currentCfg.id === cfg.id}
                    onClick={() => setActiveCli(cfg.id)}
                  >
                    {cfg.label}
                  </button>
                ))}
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="mono mute" style={{ fontSize: 11 }}>
                  Target file: <strong>{currentCfg.file}</strong>
                </span>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-steel"
                  style={{ padding: "3px 8px", fontSize: 11 }}
                  onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(currentCfg.snippet);
                      onToast?.(`[ok] copied ${currentCfg.label} MCP snippet (${currentCfg.file})`);
                    }
                  }}
                >
                  Copy Snippet
                </button>
              </div>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  padding: 10,
                  borderRadius: 5,
                  border: "1px solid var(--rfs-line)",
                  background: "var(--rfs-code-bg)",
                  fontSize: 11,
                  lineHeight: 1.5,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word"
                }}
              >
                {currentCfg.snippet}
              </pre>
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gap: 12 }}>
        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">LOCAL AUTOMATIONS &amp; CRON</h2>
            <span className="rfs-badge b-steel"><span className="k">[scheduledTask]</span> t3code</span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
            {automations.map((a) => (
              <div key={a.id} className="breaker-row">
                <div>
                  <div className="row">
                    <span className="rfs-badge b-steel"><span className="k">[cron]</span> {a.name}</span>
                    <span className="mono t-beacon">{a.trigger}</span>
                  </div>
                  <div className="mute" style={{ fontSize: 12, marginTop: 3 }}>Route: {a.route}</div>
                </div>
                <div className="row">
                  <button className="rfs-btn" type="button" style={{ padding: "3px 8px" }} onClick={() => onRunAutomation(a)}>
                    Run Now
                  </button>
                  <input type="checkbox" className="rfs-switch" checked={a.enabled} onChange={() => onToggleAutomation(a.id)} aria-label={`Toggle ${a.name}`} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">RECENT CRON RUN LOGS</h2>
            <span className="rfs-badge b-steel"><span className="k">[log]</span> {cronRuns.length} runs</span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 7 }}>
            {cronRuns.length === 0 ? (
              <div className="mono mute" style={{ fontSize: 12 }}>
                No scheduled runs logged yet. Click Run Now above or log via MCP `record_cron_run`.
              </div>
            ) : (
              cronRuns.slice(0, 8).map((r) => (
                <div key={r.id} className="breaker-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className={`rfs-badge ${r.outcome === "ok" ? "b-ok" : r.outcome === "warn" ? "b-warn" : "b-fail"}`}>
                        <span className="k">[{r.outcome}]</span> {r.name}
                      </span>
                      <span className="mono mute" style={{ fontSize: 10 }}>{r.ranAt} · {r.route}</span>
                    </div>
                    <div className="mute" style={{ fontSize: 12, marginTop: 3 }}>{r.summary}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   4. FLOATING FIELD CAPTURE ("UN-PAYWALLED STAPLER")
   -------------------------------------------------------------------------- */
export function FloatingCaptureWidget({
  open,
  onClose,
  onRouteCapture
}: {
  open: boolean;
  onClose: () => void;
  onRouteCapture: (text: string) => Promise<boolean>;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [recording, setRecording] = useState(false);
  const [bars, setBars] = useState<number[]>(Array.from({ length: 20 }, () => 6));
  const [transcript, setTranscript] = useState("Have Architect verify PKCE verifier bounds and ask Designer to audit LX 512.");

  useEffect(() => {
    if (!recording) {
      setBars(Array.from({ length: 20 }, () => 6));
      return;
    }
    const id = window.setInterval(() => {
      setBars((prev) => prev.map((_, i) => 6 + Math.round(Math.abs(Math.sin(Date.now() * 0.008 + i * 0.6)) * 28 + Math.random() * 6)));
    }, 110);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (wrapRef.current?.contains(target)) return;
      if (target.closest("button[aria-pressed]")?.textContent?.trim() === "Capture") return;
      onClose();
    };
    window.addEventListener("keydown", onEsc);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onEsc);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div ref={wrapRef} className="cap-wrap">
      <div className="cap-deck" role="dialog" aria-label="Local Field Capture">
        <div style={{ height: 3, background: "var(--rfs-horizon-rule)" }} />
        <div style={{ padding: 12, display: "grid", gap: 9 }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="rfs-badge b-ok"><span className="k">[local]</span> Field Capture · whisper.cpp</span>
            <button className="rfs-btn" type="button" style={{ padding: "1px 6px" }} aria-label="Close Field Capture" onClick={onClose}>x</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(20, 1fr)", alignItems: "end", gap: 3, height: 42, padding: "5px 6px", background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 4 }}>
            {bars.map((h, i) => (
              <div key={i} style={{ height: h, borderRadius: 1, background: h > 24 ? "var(--rfs-beacon)" : "var(--rfs-steel-ink)" }} />
            ))}
          </div>
          <textarea
            className="rfs-input"
            rows={2}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            aria-label="Local dictation buffer"
          />
          <div className="row">
            <button className="rfs-btn rfs-btn-steel" type="button" onClick={() => setRecording((r) => !r)}>
              {recording ? "Stop Dictation" : "Start Dictation"}
            </button>
            <span className="spacer" />
            <button
              className="rfs-btn rfs-btn-horizon"
              type="button"
              onClick={async () => {
                const ok = await onRouteCapture(transcript);
                if (!ok) return;
                setRecording(false);
                onClose();
              }}
            >
              Route to Floor -&gt;
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
