import { ActionLabel } from "./ActionLabel";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  ApprovalGate,
  AutomationItem,
  BlackboardFact,
  CreateScheduledTaskInput,
  FloorAgent,
  KanbanTask,
  LiveToolInventory,
  McpServerItem,
  ModelOption,
  PendingQuestionRequest,
  ProviderQuota,
  RoleTier,
  ThinkingLevel
} from "../transport/types";
import { THINKING_LEVELS } from "../transport/mock-adapter";
import type { HiveCliConfig, HiveCronRun, HiveHandoff } from "../transport/hive-client";
import { resolveProviderForTier } from "../engine/director-brain";
import { decomposeSwarmBrief, type SwarmRun } from "../engine/director-swarm";
import type { HostConnectionInfo } from "../transport/types";
import { getRepoSuiteTheme } from "../engine/suites";
import { InteractiveQuestionCard } from "./QuestionAndPlanCards";
import { PocketTriageDeck } from "./PocketTriageDeck";
import { copyText } from "../engine/clipboard";
import { RfsCodeBlock } from "./RfsCodeBlock";
import { useStillThere } from "./focus";
import { UiIcon } from "./NavIcon";
import { RfsSelect } from "./RfsSelect";

/* --------------------------------------------------------------------------
   1. UNIFIED APPROVAL & QUESTION INBOX
   -------------------------------------------------------------------------- */
export function ApprovalInboxView({
  gates,
  questions = [],
  agents,
  onResolve,
  onRespondQuestion,
  onDismissQuestion,
  onJumpToFloor,
  onOpenThread
}: {
  gates: ApprovalGate[];
  questions?: PendingQuestionRequest[];
  agents: FloorAgent[];
  onResolve: (id: string, decision: "approved" | "denied", always?: boolean) => void;
  onRespondQuestion?: (requestId: string, answers: Record<string, string | string[]>) => Promise<boolean> | boolean;
  onDismissQuestion?: (requestId: string) => Promise<boolean> | boolean;
  onJumpToFloor?: (repo: string, agentId: string) => void;
  onOpenThread?: (agentId: string) => void;
}) {
  const [filter, setFilter] = useState<"pending" | "resolved" | "all">("pending");
  const visible = gates.filter((g) =>
    filter === "all" ? true : filter === "pending" ? g.status === "pending" : g.status !== "pending"
  );
  const visibleQuestions = questions.filter((q) =>
    filter === "all" ? true : filter === "pending" ? q.status === "pending" : q.status !== "pending"
  );
  const pendingTotal =
    gates.filter((g) => g.status === "pending").length +
    questions.filter((q) => q.status === "pending").length;
  const showTriageDeck = filter !== "resolved";
  const topTriageGateId = showTriageDeck ? (gates.find((g) => g.status === "pending")?.id ?? null) : null;
  const remainingGates = topTriageGateId ? visible.filter((g) => g.id !== topTriageGateId) : visible;
  const repos = [...new Set(agents.map((a) => a.repo))];

  return (
    <div className="page-wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="rfs-seg" role="group" aria-label="Filter approval gates and questions">
          {(["pending", "resolved", "all"] as const).map((f) => (
            <button key={f} className="rfs-seg-btn" aria-pressed={filter === f} type="button" onClick={() => setFilter(f)}>
              {f === "pending" ? `Pending (${pendingTotal})` : f === "resolved" ? "Resolved" : "All"}
            </button>
          ))}
        </div>
        <span className="rfs-badge b-steel mob-hide">
          <span className="k">[Alt+Enter]</span> approve top gate
        </span>
      </div>

      {showTriageDeck && (
        <PocketTriageDeck
          gates={gates}
          questions={questions}
          onResolveGate={(id, d, always) => onResolve(id, d, always)}
          onJumpToQuestion={(agentId) => {
            if (onOpenThread) {
              onOpenThread(agentId);
              return;
            }
            const ag = agents.find((a) => a.id === agentId);
            if (ag && onJumpToFloor) onJumpToFloor(ag.repo, ag.id);
          }}
          onJumpToAgent={(agentId) => {
            if (onOpenThread) {
              onOpenThread(agentId);
              return;
            }
            const ag = agents.find((a) => a.id === agentId);
            if (ag && onJumpToFloor) onJumpToFloor(ag.repo, ag.id);
          }}
        />
      )}

      {visibleQuestions.map((q) =>
        onRespondQuestion ? (
          <InteractiveQuestionCard
            key={q.id}
            request={q}
            onSubmit={onRespondQuestion}
            onDismiss={onDismissQuestion}
          />
        ) : null
      )}

      {visible.length === 0 && visibleQuestions.length === 0 ? (
        <div className="rfs-card">
          <div className="rfs-card-body mono mute" style={{ textAlign: "center", padding: 32 }}>
            <span className="rfs-badge b-ok">
              <span className="k">[ok]</span> 0 pending gates
            </span>
            <div style={{ marginTop: 10 }}>Crew running hands-off — Director will escalate here only if blocked.</div>
          </div>
        </div>
      ) : (
        remainingGates.map((g) => {
          const agent = agents.find((a) => a.id === g.agentId);
          const repo = agent?.repo;
          const theme = repo ? getRepoSuiteTheme(repo, Math.max(0, repos.indexOf(repo))) : null;
          return (
            <div
              key={g.id}
              className="rfs-card"
              style={{
                borderLeft: `3px solid ${g.status === "pending" ? "var(--rfs-warn)" : g.status === "approved" ? "var(--rfs-ok)" : "var(--rfs-fail)"}`,
                opacity: g.status === "pending" ? 1 : 0.72
              }}
            >
              <div className="rfs-card-body" style={{ display: "grid", gap: 9 }}>
                <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    {theme && repo && (
                      <button
                        type="button"
                        className="rfs-badge"
                        style={{ borderColor: theme.inkVar, cursor: onJumpToFloor ? "pointer" : "default" }}
                        title={onJumpToFloor ? `Jump to ${g.agentName} on ${theme.floorLabel} · ${repo}` : `${theme.floorLabel} · ${repo}`}
                        onClick={() => onJumpToFloor?.(repo, g.agentId)}
                      >
                        <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {repo}
                      </button>
                    )}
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
                <RfsCodeBlock code={g.command} lang="shell" inline />
                {g.status === "pending" ? (
                  <div className="row">
                    <button className="rfs-btn rfs-btn-steel" type="button" onClick={() => onResolve(g.id, "approved", false)}>
                      Approve Once
                    </button>
                    <button className="rfs-btn" type="button" onClick={() => onResolve(g.id, "approved", true)}>
                      Always Allow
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
          );
        })
      )}
    </div>
  );
}

/* --------------------------------------------------------------------------
   2. DIRECTOR MODEL ROUTING, ROLE TIERS, MODELS & THINKING EFFORT
   -------------------------------------------------------------------------- */
function modelsForProvider(catalog: ModelOption[], providerId: string, currentModel?: string): ModelOption[] {
  const list = catalog.filter((m) => m.providerId === providerId);
  if (
    currentModel &&
    !list.some((m) => m.id === currentModel || m.label.toLowerCase() === currentModel.toLowerCase())
  ) {
    return [
      {
        id: currentModel,
        label: currentModel,
        providerId,
        effortKey: providerId.toLowerCase().includes("claude") ? "effort" : "reasoningEffort",
        thinkingLevels: providerId.toLowerCase().includes("claude")
          ? ["off", "low", "medium", "high", "xhigh", "max"]
          : ["off", "low", "medium", "high"]
      },
      ...list
    ];
  }
  return list;
}

function resolveModelOption(catalog: ModelOption[], providerId: string, rawModel?: string): ModelOption | undefined {
  const list = modelsForProvider(catalog, providerId, rawModel);
  if (!rawModel) return list[0];
  return (
    list.find((m) => m.id === rawModel) ??
    list.find((m) => m.label.toLowerCase() === rawModel.toLowerCase()) ??
    list[0]
  );
}

function tierIdForAgent(agent: FloorAgent): string {
  if (agent.tier === "[tier-1]" || agent.tier === "[orch]") return "t1";
  if (agent.tier === "[tier-3]") return "t3";
  return "t2";
}

export function DirectorRoutingView({
  agents,
  providers,
  tiers,
  modelCatalog,
  isLiveConnected = false,
  swarmRuns = [],
  connectedHosts = [],
  activeRepo = "stage-floor",
  onLaunchSwarm,
  onStopSwarm,
  onJumpToAgent,
  onUpdateProviders,
  onUpdateTiers,
  onUpdateAgentModel,
  onRefreshUsage,
  onDispatchAll
}: {
  agents: FloorAgent[];
  providers: ProviderQuota[];
  tiers: RoleTier[];
  modelCatalog: ModelOption[];
  isLiveConnected?: boolean;
  swarmRuns?: SwarmRun[];
  connectedHosts?: HostConnectionInfo[];
  activeRepo?: string;
  onLaunchSwarm?: (opts: { brief: string; repo: string; autoVerify: boolean; hostId?: string }) => void;
  onStopSwarm?: (runId: string) => void;
  onJumpToAgent?: (agentId: string) => void;
  onUpdateProviders: (next: ProviderQuota[]) => void;
  onUpdateTiers: (next: RoleTier[]) => void;
  onUpdateAgentModel: (
    agentId: string,
    providerId: string,
    modelOption: ModelOption,
    thinkingLevel: ThinkingLevel
  ) => void;
  onRefreshUsage?: () => void;
  onDispatchAll: (summary: string) => void;
}) {
  const [autoFailover, setAutoFailover] = useState(true);
  const [swarmBrief, setSwarmBrief] = useState("");
  const [swarmAutoVerify, setSwarmAutoVerify] = useState(true);
  const repos = [...new Set([activeRepo, ...agents.map((a) => a.repo)].filter((r): r is string => Boolean(r && r !== "all")))];
  const reposKey = repos.join(",");
  const [swarmRepo, setSwarmRepo] = useState(
    (activeRepo && activeRepo !== "all" ? activeRepo : repos[0]) || "stage-floor"
  );
  const [swarmHostId, setSwarmHostId] = useState<string>("");

  useEffect(() => {
    if (activeRepo && activeRepo !== "all") {
      setSwarmRepo(activeRepo);
    } else if (repos.length > 0 && !repos.includes(swarmRepo)) {
      setSwarmRepo(repos[0]!);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands in for the list, which is new on every render
  }, [activeRepo, reposKey]);

  const previewPlan = swarmBrief.trim()
    ? decomposeSwarmBrief(swarmBrief, {
        repo: swarmRepo,
        providers,
        tiers,
        modelCatalog,
        autoVerify: swarmAutoVerify,
        autoFailover
      })
    : [];

  const thinkingOptionsFor = (levels: ThinkingLevel[]) =>
    THINKING_LEVELS.filter((lvl) => levels.includes(lvl.value)).map((lvl) => ({
      value: lvl.value,
      label: `Think: ${lvl.label}`,
      hint: lvl.hint
    }));

  const applyTierPoliciesToBays = () => {
    let applied = 0;
    for (const a of agents) {
      if (a.id === "FRONT-01") continue;
      const tierId = tierIdForAgent(a);
      const tier = tiers.find((t) => t.id === tierId);
      const res = resolveProviderForTier(tierId, providers, tiers, autoFailover);
      const chosenModel =
        res.prov.id === tier?.primary
          ? resolveModelOption(modelCatalog, res.prov.id, tier.primaryModel)
          : resolveModelOption(modelCatalog, res.prov.id);
      if (!chosenModel) continue;
      const desiredThink: ThinkingLevel = tier?.thinkingLevel ?? "medium";
      const safeThink = chosenModel.thinkingLevels.includes(desiredThink)
        ? desiredThink
        : chosenModel.thinkingLevels[chosenModel.thinkingLevels.length - 1] ?? "medium";
      onUpdateAgentModel(a.id, res.prov.id, chosenModel, safeThink);
      applied += 1;
    }
    onDispatchAll(`Applied model & thinking tier policy to ${applied} active bay${applied === 1 ? "" : "s"}`);
  };

  return (
    <div className="page-wrap">
      {onLaunchSwarm && (
        <section className="rfs-card" data-testid="director-swarm-card">
          <div className="rfs-card-head">
            <div className="row">
              <h2 className="rfs-card-title">Director assignments</h2>
              <span className="rfs-badge b-beacon">
                <span className="k">[swarm]</span> {isLiveConnected ? "live worktrees" : "sandbox simulation"}
              </span>
            </div>
            <label className="row" style={{ cursor: "pointer", fontSize: 12 }}>
              <input
                type="checkbox"
                className="rfs-switch"
                checked={swarmAutoVerify}
                onChange={(e) => setSwarmAutoVerify(e.target.checked)}
              />
              <span>Auto-spawn Verifier when builders settle</span>
            </label>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
              <input
                className="rfs-input"
                style={{ flex: "1 1 280px" }}
                value={swarmBrief}
                onChange={(e) => setSwarmBrief(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && swarmBrief.trim()) {
                    onLaunchSwarm({
                      brief: swarmBrief.trim(),
                      repo: swarmRepo,
                      autoVerify: swarmAutoVerify,
                      hostId: swarmHostId || undefined
                    });
                    setSwarmBrief("");
                  }
                }}
                placeholder="Swarm brief (e.g. OAuth2 PKCE + unit tests)..."
                aria-label="Autonomous Director Swarm brief"
              />
              <RfsSelect
                ariaLabel="Target repository for swarm"
                value={swarmRepo}
                options={repos.map((r) => ({ value: r, label: `Repo: ${r}` }))}
                onChange={setSwarmRepo}
                style={{ minWidth: 155 }}
              />
              {connectedHosts.length > 1 && (
                <RfsSelect
                  ariaLabel="Target host for swarm"
                  value={swarmHostId}
                  options={[
                    { value: "", label: "Host: Primary" },
                    ...connectedHosts
                      .filter((h) => !h.primary)
                      .map((h) => ({ value: h.id, label: `Host: ${h.label}` }))
                  ]}
                  onChange={setSwarmHostId}
                  style={{ minWidth: 155 }}
                />
              )}
              <button
                className="rfs-btn rfs-btn-primary"
                type="button"
                disabled={!swarmBrief.trim()}
                onClick={() => {
                  if (!swarmBrief.trim()) return;
                  onLaunchSwarm({
                    brief: swarmBrief.trim(),
                    repo: swarmRepo,
                    autoVerify: swarmAutoVerify,
                    hostId: swarmHostId || undefined
                  });
                  setSwarmBrief("");
                }}
              >
                Launch Swarm ({previewPlan.length || 2} trees)
              </button>
            </div>

            {previewPlan.length > 0 && (
              <div className="swarm-plan-preview">
                {previewPlan.map((w) => (
                  <div key={w.role} className="swarm-plan-chip">
                    <span className="rfs-badge b-steel">
                      <span className="k">{w.role}</span> {w.model}
                    </span>
                    <span className="mono mute" style={{ fontSize: 11 }}>
                      {w.branch} · {w.deferred ? "auto-after-build" : w.routeReason}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {swarmRuns.length > 0 && (
              <div style={{ display: "grid", gap: 8 }}>
                {swarmRuns.slice(0, 4).map((run) => (
                  <div key={run.id} className="swarm-run-card">
                    <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <span
                          className={`rfs-badge ${
                            run.status === "completed"
                              ? "b-ok"
                              : run.status === "verifying"
                                ? "b-warn"
                                : run.status === "stopped" || run.status === "failed"
                                  ? "b-fail"
                                  : "b-beacon"
                          }`}
                        >
                          <span className="k">[{run.status}]</span> {run.repo}
                        </span>
                        <strong style={{ fontSize: 12 }}>{run.brief}</strong>
                      </div>
                      {run.status !== "completed" && run.status !== "stopped" && run.status !== "failed" && onStopSwarm && (
                        <button className="rfs-btn rfs-btn-sm" type="button" onClick={() => onStopSwarm(run.id)}>
                          Stop Swarm
                        </button>
                      )}
                    </div>
                    <div className="swarm-worker-grid">
                      {run.workers.map((w) => (
                        <button
                          key={w.threadId}
                          type="button"
                          className="swarm-worker-pill"
                          onClick={() => onJumpToAgent?.(w.threadId)}
                          title={`Jump to ${w.title} (${w.branch})`}
                        >
                          <span className="mono" style={{ fontWeight: 600, flexShrink: 0 }}>{w.role}</span>
                          <span className="mute mono" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.branch}</span>
                          <span className="rfs-badge b-steel" style={{ flexShrink: 0 }}>
                            <span className="k">{w.status}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="rfs-card">
        <div className="rfs-card-head">
          <div className="row">
            <h2 className="rfs-card-title">Provider usage and limits</h2>
            <span className="rfs-badge b-steel">
              <span className="k">{isLiveConnected ? "[live]" : "[sandbox]"}</span> 5h rolling ledger + 429 cooldown
            </span>
          </div>
          <div className="row" style={{ gap: 10 }}>
            {isLiveConnected && onRefreshUsage && (
              <button className="rfs-btn" type="button" onClick={onRefreshUsage}>
                Refresh Usage
              </button>
            )}
            <label className="row" style={{ cursor: "pointer", fontSize: 12 }}>
              <input type="checkbox" className="rfs-switch" checked={autoFailover} onChange={(e) => setAutoFailover(e.target.checked)} />
              <span>Auto-reroute past soft cap or 429</span>
            </label>
          </div>
        </div>
        <div className={`rfs-card-body ${providers.length === 1 ? "" : providers.length === 2 ? "two-col" : "four-col"}`}>
          {providers.map((p) => {
            const over = !p.local && p.usedPct >= p.softCap;
            const lit = Math.round(p.usedPct / 5);
            const provModels = modelsForProvider(modelCatalog, p.id);
            const modelSummary =
              provModels.length > 0
                ? provModels.slice(0, 3).map((m) => m.label).join(" · ")
                : p.models;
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
                <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={modelSummary}>
                  {modelSummary}
                </div>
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
                {!isLiveConnected && (
                  <div className="row">
                    <button
                      className={`rfs-btn ${p.rateLimited ? "rfs-btn-fault" : ""}`}
                      type="button"
                      style={{ padding: "3px 7px", fontSize: 11 }}
                      onClick={() =>
                        onUpdateProviders(providers.map((x) => (x.id === p.id ? { ...x, rateLimited: !x.rateLimited } : x)))
                      }
                    >
                      <ActionLabel labels={["Sim 429", "Clear 429"]} current={Boolean(p.rateLimited)} />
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
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="two-col">
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Models by role</h2>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            {tiers.map((t) => {
              const tierModels = modelsForProvider(modelCatalog, t.primary, t.primaryModel);
              const activeModel = resolveModelOption(modelCatalog, t.primary, t.primaryModel) ?? tierModels[0];
              const activeThink: ThinkingLevel =
                t.thinkingLevel && activeModel?.thinkingLevels.includes(t.thinkingLevel)
                  ? t.thinkingLevel
                  : activeModel?.thinkingLevels[activeModel.thinkingLevels.length - 1] ?? "medium";
              return (
                <div key={t.id} style={{ background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 5, padding: 10, display: "grid", gap: 8 }}>
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <div className="row">
                      <span className={`rfs-badge ${t.id === "t1" ? "b-beacon" : t.id === "t3" ? "b-ok" : "b-steel"}`}>
                        <span className="k">{t.tag}</span>
                      </span>
                      <strong>{t.name}</strong>
                    </div>
                    <span className="mono mute" style={{ fontSize: 11 }}>
                      {activeModel?.label ?? t.primary} · {activeThink}
                    </span>
                  </div>
                  <div className="mute" style={{ fontSize: 12 }}>{t.desc}</div>
                  <div className="row" style={{ fontSize: 11, flexWrap: "wrap", gap: 6 }}>
                    <RfsSelect
                      compact
                      ariaLabel={`${t.name} primary provider`}
                      value={t.primary}
                      options={providers.map((pr) => ({ value: pr.id, label: pr.name }))}
                      onChange={(val) => {
                        const firstModel = modelsForProvider(modelCatalog, val)[0];
                        const nextThink =
                          firstModel && t.thinkingLevel && firstModel.thinkingLevels.includes(t.thinkingLevel)
                            ? t.thinkingLevel
                            : firstModel?.thinkingLevels[Math.min(2, (firstModel?.thinkingLevels.length ?? 1) - 1)] ?? "medium";
                        onUpdateTiers(
                          tiers.map((x) =>
                            x.id === t.id
                              ? { ...x, primary: val, primaryModel: firstModel?.id, thinkingLevel: nextThink }
                              : x
                          )
                        );
                      }}
                    />
                    {activeModel && (
                      <RfsSelect
                        compact
                        ariaLabel={`${t.name} primary model`}
                        value={activeModel.id}
                        options={tierModels.map((m) => ({ value: m.id, label: m.label, hint: m.id }))}
                        onChange={(modelId) => {
                          const mObj = tierModels.find((m) => m.id === modelId);
                          const nextThink =
                            mObj && t.thinkingLevel && mObj.thinkingLevels.includes(t.thinkingLevel)
                              ? t.thinkingLevel
                              : mObj?.thinkingLevels[mObj.thinkingLevels.length - 1] ?? "medium";
                          onUpdateTiers(
                            tiers.map((x) =>
                              x.id === t.id ? { ...x, primaryModel: modelId, thinkingLevel: nextThink } : x
                            )
                          );
                        }}
                      />
                    )}
                    {activeModel && (
                      <RfsSelect
                        compact
                        ariaLabel={`${t.name} thinking level`}
                        value={activeThink}
                        options={thinkingOptionsFor(activeModel.thinkingLevels)}
                        onChange={(lvl) =>
                          onUpdateTiers(tiers.map((x) => (x.id === t.id ? { ...x, thinkingLevel: lvl } : x)))
                        }
                      />
                    )}
                  </div>
                  <div className="row" style={{ fontSize: 11, flexWrap: "wrap", gap: 8 }}>
                    {(["fallback1", "fallback2"] as const).map((slot, si) => (
                      <div key={slot} className="mono mute row" style={{ gap: 4 }}>
                        <span>Fallback {si + 1}:</span>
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
              );
            })}
          </div>
        </section>

        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Models by agent</h2>
            <button className="rfs-btn rfs-btn-horizon" type="button" onClick={applyTierPoliciesToBays}>
              <span>Apply Tier Policies</span>
              <UiIcon name="arrow-right" size={12} />
            </button>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
            {agents.slice(0, 30).map((a) => {
              const theme = getRepoSuiteTheme(a.repo, Math.max(0, repos.indexOf(a.repo)));
              const tierId = tierIdForAgent(a);
              const routeStatus = resolveProviderForTier(tierId, providers, tiers, autoFailover, a.providerId);
              const bayModels = modelsForProvider(modelCatalog, a.providerId, a.model);
              const activeModel = resolveModelOption(modelCatalog, a.providerId, a.model) ?? bayModels[0];
              const activeThink: ThinkingLevel =
                a.thinkingLevel && activeModel?.thinkingLevels.includes(a.thinkingLevel)
                  ? a.thinkingLevel
                  : activeModel?.thinkingLevels.includes("medium")
                    ? "medium"
                    : activeModel?.thinkingLevels[0] ?? "medium";

              return (
                <div
                  key={a.id}
                  style={{
                    background: "var(--rfs-code-bg)",
                    border: "1px solid var(--rfs-line)",
                    borderLeft: `3px solid ${theme.accent}`,
                    borderRadius: 5,
                    padding: 10,
                    display: "grid",
                    gap: 7
                  }}
                >
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                      <span className="rfs-badge" style={{ borderColor: theme.inkVar }}>
                        <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {a.repo}
                      </span>
                      <strong>{a.name}</strong>
                      <span className="rfs-badge">
                        <span className="k t-steel">[wt]</span> {a.worktree}
                      </span>
                    </div>
                    <span className={`rfs-badge ${routeStatus.failover ? "b-beacon" : routeStatus.prov.local ? "b-ok" : "b-steel"}`}>
                      <span className="k">{a.tier}</span> {a.state}
                    </span>
                  </div>
                  <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                    <RfsSelect
                      compact
                      ariaLabel={`${a.name} provider`}
                      value={a.providerId}
                      options={providers.map((pr) => ({ value: pr.id, label: pr.name }))}
                      onChange={(provId) => {
                        const firstModel = modelsForProvider(modelCatalog, provId)[0];
                        if (!firstModel) return;
                        const nextThink = firstModel.thinkingLevels.includes(activeThink)
                          ? activeThink
                          : firstModel.thinkingLevels[firstModel.thinkingLevels.length - 1] ?? "medium";
                        onUpdateAgentModel(a.id, provId, firstModel, nextThink);
                      }}
                    />
                    {activeModel && (
                      <RfsSelect
                        compact
                        ariaLabel={`${a.name} model`}
                        value={activeModel.id}
                        options={bayModels.map((m) => ({ value: m.id, label: m.label, hint: m.id }))}
                        onChange={(modelId) => {
                          const mObj = bayModels.find((m) => m.id === modelId);
                          if (!mObj) return;
                          const nextThink = mObj.thinkingLevels.includes(activeThink)
                            ? activeThink
                            : mObj.thinkingLevels[mObj.thinkingLevels.length - 1] ?? "medium";
                          onUpdateAgentModel(a.id, a.providerId, mObj, nextThink);
                        }}
                      />
                    )}
                    {activeModel && (
                      <RfsSelect
                        compact
                        align="end"
                        ariaLabel={`${a.name} thinking level`}
                        value={activeThink}
                        options={thinkingOptionsFor(activeModel.thinkingLevels)}
                        onChange={(lvl) => onUpdateAgentModel(a.id, a.providerId, activeModel, lvl)}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

/** A text that is being edited, and the saved one it began with. */
interface Draft {
  text: string;
  from: string;
}

/** Someone else can save another text meanwhile. A draft that nobody has touched takes it, a changed one stays. */
const follow = <T extends Draft>(draft: T, saved: string): T =>
  draft.from !== saved && (draft.text === draft.from || draft.text === saved) ? { ...draft, text: saved, from: saved } : draft;

/** Edits the title of a task. The draft lives in the board, because a card is made anew when it moves to another column. */
function TaskTitleForm({ task, draft, onDraft, onSave, onCancel }: {
  task: KanbanTask;
  draft: Draft;
  onDraft: (text: string) => void;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef(task.title);
  const stillThere = useStillThere();
  useLayoutEffect(() => {
    latest.current = task.title;
  });
  // Also when the card is made anew, but never from another field.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) field.current?.focus();
  }, []);
  const changed = task.title !== draft.from;
  /** What was pressed belongs to the title that was on the screen. */
  const save = (control: Element) => {
    if (stillThere(control) && latest.current === task.title && draft.text.trim()) onSave(draft.text.trim());
  };

  return (
    <form
      style={{ display: "grid", gap: 6 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.text.trim()) onCancel();
        else save(e.currentTarget);
      }}
    >
      <div className="row">
        <input
          ref={field}
          className="rfs-input"
          style={{ flex: 1, padding: "4px 6px", fontSize: 12 }}
          aria-label={`Edit task ${task.id}`} value={draft.text}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onCancel();
          }}
        />
        <button className="rfs-btn rfs-btn-steel" type="submit" disabled={changed} style={{ padding: "2px 7px", fontSize: 11 }}>
          Save
        </button>
      </div>
      <div role="status" className="t-warn" style={{ fontSize: 11, display: "grid", gap: 4, justifyItems: "start" }}>
        {changed && (
          <>
            <span>This task is now called “{task.title}”.</span>
            <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={(e) => save(e.currentTarget)}>
              Use my title
            </button>
          </>
        )}
      </div>
    </form>
  );
}

/* --------------------------------------------------------------------------
   3. TASKS KANBAN, HIVE BLACKBOARD, MCP/SKILLS & AUTOMATIONS
   -------------------------------------------------------------------------- */
export function TasksKanbanView({
  tasks,
  agents,
  activeRepo,
  onSelectRepoScope,
  onAddTask,
  onEditTask,
  onCyclePriority,
  onAssignTask,
  onMoveTaskToCol,
  onDeleteTask,
  onToggleArchiveTask,
  onDirectorAutoAssign,
  onDirectorAssignTask,
  onJumpToThread,
  onJumpToDiff,
  onContextTask
}: {
  tasks: KanbanTask[];
  agents: FloorAgent[];
  activeRepo: string | "all";
  onSelectRepoScope: (repo: string | "all") => void;
  onAddTask: (title: string, priority: "p0" | "p1" | "p2", repo: string) => void;
  onEditTask: (id: string, title: string) => void;
  onCyclePriority: (id: string) => void;
  onAssignTask: (id: string, agentId: string | undefined) => void;
  onMoveTaskToCol: (id: string, col: 0 | 1 | 2) => void;
  onDeleteTask: (id: string) => void;
  onToggleArchiveTask: (id: string) => void;
  onDirectorAutoAssign: () => void;
  onDirectorAssignTask: (task: KanbanTask) => void;
  onJumpToThread: (agentId: string) => void;
  onJumpToDiff: (agentId: string) => void;
  onContextTask?: (e: React.MouseEvent, task: KanbanTask, onStartEdit: () => void) => void;
}) {
  const allRepos = [...new Set([...agents.map((a) => a.repo), ...tasks.map((t) => t.repo).filter((r): r is string => Boolean(r))])];
  const allReposKey = allRepos.join("|");
  const [draft, setDraft] = useState("");
  const [draftPrio, setDraftPrio] = useState<"p0" | "p1" | "p2">("p1");
  const [draftRepo, setDraftRepo] = useState<string>(() => (activeRepo !== "all" ? activeRepo : allRepos[0] ?? "stage-floor"));
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<(Draft & { id: string }) | null>(null);
  const editedTask = editing && tasks.find((t) => t.id === editing.id);
  if (editing) {
    const next = editedTask ? follow(editing, editedTask.title) : null;
    if (next !== editing) setEditing(next);
  }
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<0 | 1 | 2 | null>(null);

  useEffect(() => {
    if (activeRepo !== "all") {
      setDraftRepo(activeRepo);
    } else if (!allRepos.includes(draftRepo) && allRepos[0]) {
      setDraftRepo(allRepos[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands in for the list, which is new on every render
  }, [activeRepo, allReposKey]);

  const assignableAgents = agents.filter((a) => a.id !== "ORCH-01" && a.id !== "FRONT-01").slice(0, 60);
  const agentAssignOptions = [
    { value: "", label: "Unassigned", hint: "No bay assigned yet" },
    ...assignableAgents.map((a) => {
      const floor = getRepoSuiteTheme(a.repo, Math.max(0, allRepos.indexOf(a.repo))).floorLabel;
      return {
        value: a.id,
        label: a.name,
        hint: `${floor} · ${a.repo} · ${a.worktree}`
      };
    })
  ];

  const prioRank = (p: KanbanTask["priority"]) => (p === "p0" ? 0 : p === "p1" ? 1 : 2);
  const scopedTasks = tasks.filter(
    (t) =>
      (activeRepo === "all" || !t.repo || t.repo === activeRepo) &&
      (showArchived ? true : !t.archived)
  );
  const archivedCount = tasks.filter(
    (t) => Boolean(t.archived) && (activeRepo === "all" || !t.repo || t.repo === activeRepo)
  ).length;
  const queuedCount = scopedTasks.filter((t) => t.col === 0 && !t.archived).length;

  const cols: Array<{ col: 0 | 1 | 2; name: string; k: string; cls: string }> = [
    { col: 0, name: "Queued", k: "[queue]", cls: "b-steel" },
    { col: 1, name: "In Worktrees", k: "[run]", cls: "b-beacon" },
    { col: 2, name: "Ready to Merge", k: "[ok]", cls: "b-ok" }
  ];

  const prioBadge = (p: KanbanTask["priority"]) =>
    p === "p0" ? "b-fail" : p === "p2" ? "b-steel" : "b-beacon";

  return (
    <div className="page-wrap">
      <div className="rfs-card">
        <div className="rfs-card-body row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            <span className="rfs-badge b-beacon"><span className="k">[orch]</span> Kanban</span>
            <button
              type="button"
              className={`rfs-btn ${activeRepo === "all" ? "rfs-btn-steel" : "rfs-btn-outline"}`}
              style={{ padding: "3px 8px", fontSize: 11 }}
              aria-pressed={activeRepo === "all"}
              onClick={() => onSelectRepoScope("all")}
            >
              All Floors ({tasks.filter((t) => !t.archived).length})
            </button>
            {allRepos.map((repo, idx) => {
              const theme = getRepoSuiteTheme(repo, idx);
              const count = tasks.filter((t) => !t.archived && t.repo === repo).length;
              const isActive = activeRepo === repo;
              return (
                <button
                  key={repo}
                  type="button"
                  className={`rfs-btn ${isActive ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                  style={{
                    padding: "3px 8px",
                    fontSize: 11,
                    borderColor: isActive ? theme.inkVar : undefined
                  }}
                  aria-pressed={isActive}
                  onClick={() => onSelectRepoScope(repo)}
                >
                  <span className="mono" style={{ color: isActive ? "#FFFFFF" : theme.inkVar }}>[{theme.floorLabel}]</span>
                  <span>{repo} ({count})</span>
                </button>
              );
            })}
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
              <span>Director Auto-Assign ({queuedCount})</span>
              <UiIcon name="arrow-right" size={12} />
            </button>
          </div>
        </div>
      </div>

      <form
        className="row"
        style={{ flexWrap: "wrap", gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          const v = draft.trim();
          if (!v) return;
          onAddTask(v, draftPrio, draftRepo || allRepos[0] || "stage-floor");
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
        {allRepos.length > 0 && (
          <RfsSelect
            ariaLabel="New task project floor"
            value={draftRepo}
            options={allRepos.map((repo, idx) => {
              const theme = getRepoSuiteTheme(repo, idx);
              return { value: repo, label: `[${theme.floorLabel}] ${repo}`, hint: `Floor ${theme.floorNum} project` };
            })}
            onChange={setDraftRepo}
          />
        )}
        <input
          className="rfs-input"
          style={{ flex: 1, minWidth: 200 }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={`Add a task to ${draftRepo}`} placeholder={`Add task to ${draftRepo}...`}
        />
        <button className="rfs-btn rfs-btn-horizon" type="submit">
          <UiIcon name="plus" size={12} />
          <span>Add Task</span>
        </button>
      </form>

      <div className="three-col">
        {cols.map((c) => {
          const list = scopedTasks
            .filter((t) => t.col === c.col)
            .sort((a, b) => prioRank(a.priority) - prioRank(b.priority));
          const isDrop = dragOverCol === c.col;
          return (
            <div
              key={c.name}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverCol !== c.col) setDragOverCol(c.col);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDragOverCol((cur) => (cur === c.col ? null : cur));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const droppedId = e.dataTransfer.getData("text/plain") || dragTaskId;
                setDragOverCol(null);
                setDragTaskId(null);
                if (droppedId) onMoveTaskToCol(droppedId, c.col);
              }}
              style={{
                background: isDrop ? "var(--rfs-beacon-wash)" : "var(--rfs-code-bg)",
                border: isDrop ? "1px dashed var(--rfs-beacon)" : "1px solid var(--rfs-line)",
                borderRadius: 6,
                padding: 10,
                display: "grid",
                gap: 8,
                alignContent: "start",
                minHeight: 160,
                transition: "background 120ms ease, border-color 120ms ease"
              }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className={`rfs-badge ${c.cls}`}><span className="k">{c.k}</span> {list.length}</span>
                <span className="mono mute">{c.name}</span>
              </div>
              {list.length === 0 ? (
                <div className="mono mute" style={{ fontSize: 11, textAlign: "center", padding: "22px 8px", border: "1px dashed var(--rfs-line)", borderRadius: 5 }}>
                  {isDrop ? `Drop here -> ${c.name}` : `No cards in ${c.name}`}
                </div>
              ) : (
                list.map((t) => {
                  const owner = t.agentId ? agents.find((a) => a.id === t.agentId) : undefined;
                  const taskRepo = t.repo ?? owner?.repo;
                  const repoTheme = taskRepo ? getRepoSuiteTheme(taskRepo, Math.max(0, allRepos.indexOf(taskRepo))) : null;
                  const isEditing = editing?.id === t.id;
                  const startEdit = () => {
                    if (isEditing) return;
                    // The field takes the focus that nothing has.
                    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                    setEditing({ id: t.id, text: t.title, from: t.title });
                  };
                  return (
                    <div
                      key={t.id}
                      draggable={!isEditing}
                      onDragStart={(e) => {
                        setDragTaskId(t.id);
                        e.dataTransfer.setData("text/plain", t.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => {
                        setDragTaskId(null);
                        setDragOverCol(null);
                      }}
                      onContextMenu={(e) => {
                        if (!onContextTask) return;
                        e.preventDefault();
                        e.stopPropagation();
                        onContextTask(e, t, startEdit);
                      }}
                      style={{
                        background: "var(--rfs-surface)",
                        border: "1px solid var(--rfs-line)",
                        borderLeft: repoTheme ? `3px solid ${repoTheme.accent}` : undefined,
                        borderRadius: 5,
                        padding: 10,
                        display: "grid",
                        gap: 8,
                        cursor: isEditing ? "default" : "grab",
                        opacity: dragTaskId === t.id ? 0.45 : t.archived ? 0.62 : 1
                      }}
                    >
                      <div className="row" style={{ justifyContent: "space-between", gap: 4, flexWrap: "wrap" }}>
                        <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className={`rfs-badge ${prioBadge(t.priority)}`}
                            style={{ cursor: "pointer", fontSize: 11, padding: "0 5px" }}
                            title="Click to cycle priority (p0 / p1 / p2)"
                            onClick={() => onCyclePriority(t.id)}
                          >
                            <span className="k">[{t.priority ?? "p1"}]</span>
                          </button>
                          {repoTheme && taskRepo && (
                            <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px", borderColor: repoTheme.inkVar }}>
                              <span className="k" style={{ color: repoTheme.inkVar }}>[{repoTheme.floorLabel}]</span> {taskRepo}
                            </span>
                          )}
                        </div>
                        <RfsSelect
                          compact
                          align="end"
                          ariaLabel={`Assign agent for ${t.id}`}
                          value={owner?.id ?? ""}
                          options={agentAssignOptions}
                          onChange={(val) => onAssignTask(t.id, val || undefined)}
                        />
                      </div>

                      {isEditing ? (
                        <TaskTitleForm
                          task={t}
                          draft={editing}
                          onDraft={(text) => setEditing({ ...editing, text })}
                          onSave={(title) => {
                            onEditTask(t.id, title);
                            setEditing(null);
                          }}
                          onCancel={() => setEditing(null)}
                        />
                      ) : (
                        <strong
                          style={{ fontSize: 13, lineHeight: 1.35 }}
                          title="Double-click to edit · Drag to move · Right-click for menu"
                          onDoubleClick={startEdit}
                        >
                          {t.title}
                        </strong>
                      )}

                      <div className="row" style={{ justifyContent: "space-between", gap: 6, borderTop: "1px dashed var(--rfs-line)", paddingTop: 6, flexWrap: "wrap" }}>
                        <div className="row" style={{ gap: 4 }}>
                          <span className="rfs-badge"><span className="k t-steel">[{t.tag}]</span></span>
                          {owner && (
                            <>
                              <button
                                className="rfs-btn rfs-btn-outline"
                                type="button"
                                style={{ padding: "2px 6px", fontSize: 11 }}
                                title={`Open ${owner.name}'s Thread Timeline`}
                                onClick={() => onJumpToThread(owner.id)}
                              >
                                Thread
                              </button>
                              <button
                                className="rfs-btn rfs-btn-outline"
                                type="button"
                                style={{ padding: "2px 6px", fontSize: 11 }}
                                title={`Inspect ${owner.name}'s Git Diffs`}
                                onClick={() => onJumpToDiff(owner.id)}
                              >
                                Diff
                              </button>
                            </>
                          )}
                        </div>
                        <div className="row" style={{ gap: 4 }}>
                          {c.col > 0 && (
                            <button
                              className="rfs-btn rfs-btn-outline"
                              type="button"
                              style={{ padding: "2px 6px", fontSize: 11 }}
                              aria-label={`Move ${t.id} back`}
                              onClick={() => onMoveTaskToCol(t.id, (c.col - 1) as 0 | 1)}
                            >
                              <UiIcon name="arrow-left" size={10} />
                            </button>
                          )}
                          {c.col === 0 && (
                            <button className="rfs-btn rfs-btn-steel" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onDirectorAssignTask(t)}>
                              Director Assign
                            </button>
                          )}
                          {c.col === 1 && (
                            <button className="rfs-btn" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onMoveTaskToCol(t.id, 2)}>
                              <span>Ready</span>
                              <UiIcon name="arrow-right" size={11} />
                            </button>
                          )}
                          {c.col === 2 && (
                            <button
                              className="rfs-btn rfs-btn-outline"
                              type="button"
                              style={{ padding: "2px 7px", fontSize: 11 }}
                              onClick={() => onToggleArchiveTask(t.id)}
                            >
                              <ActionLabel labels={["Archive", "Restore"]} current={Boolean(t.archived)} />
                            </button>
                          )}
                          <button
                            className="rfs-btn rfs-btn-outline"
                            type="button"
                            style={{ padding: "2px 6px", fontSize: 11 }}
                            aria-label={`Edit ${t.id}`}
                            onClick={startEdit}
                          >
                            Edit
                          </button>
                          <button
                            className="rfs-btn rfs-btn-outline"
                            type="button"
                            style={{ padding: "3px 5px", fontSize: 11 }}
                            aria-label={`Delete ${t.id}`}
                            onClick={() => onDeleteTask(t.id)}
                          >
                            <UiIcon name="close" size={11} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HiveMemoryView({
  facts,
  foundFacts,
  agents,
  tasks,
  activeRepo,
  handoffs = [],
  projectRules = {},
  hiveOnline = false,
  hiveDbPath,
  onAddFact,
  onDeleteFact,
  onSearchFacts,
  onFoundFacts,
  onPostHandoff,
  onAckHandoff,
  onSaveProjectRules,
  onSendBriefToAgent,
  onContextFact,
  onRefreshHive,
  onToast
}: {
  facts: BlackboardFact[];
  /** What the search in Hive found, or null when there is none. */
  foundFacts: BlackboardFact[] | null;
  agents: FloorAgent[];
  tasks: KanbanTask[];
  activeRepo: string | "all";
  handoffs?: HiveHandoff[];
  projectRules?: Record<string, string>;
  hiveOnline?: boolean;
  hiveDbPath?: string;
  onAddFact: (text: string, repo: string) => void;
  onDeleteFact: (id: string) => void;
  onSearchFacts?: (query: string) => Promise<BlackboardFact[] | null>;
  onFoundFacts: (facts: BlackboardFact[] | null) => void;
  onPostHandoff?: (toAgent: string, summary: string, repo: string) => void;
  onAckHandoff?: (id: string, status: "read" | "done") => void;
  onSaveProjectRules: (repo: string, rules: string) => void;
  onSendBriefToAgent?: (brief: string) => void;
  onContextFact?: (e: React.MouseEvent, fact: BlackboardFact) => void;
  onRefreshHive?: () => void;
  onToast?: (msg: string) => void;
}) {
  const allRepos = [
    ...new Set([
      ...agents.map((a) => a.repo),
      ...facts.map((f) => f.repo).filter((r): r is string => Boolean(r && r !== "all")),
      ...Object.keys(projectRules).filter((r) => r && r !== "all")
    ])
  ];
  const [repoFilter, setRepoFilter] = useState<string | "all">(activeRepo);
  const [pinRepo, setPinRepo] = useState<string>(activeRepo !== "all" ? activeRepo : allRepos[0] ?? "all");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [handoffTo, setHandoffTo] = useState<string>(() => agents[0]?.id ?? "ORCH-01");
  const [handoffText, setHandoffText] = useState("");
  const [docTab, setDocTab] = useState<"rules" | "brief">("rules");
  const [rulesRepo, setRulesRepo] = useState<string>(() => (activeRepo !== "all" ? activeRepo : allRepos[0] ?? "stage-floor"));

  const defaultRulesFor = (repo: string) =>
    `# ${repo} — Project Instructions\n\n- Keep worktrees isolated per task and verify tests before marking Ready.\n- Pin key architecture invariants and gotchas to Hive Memory via stagefloor-hive MCP.\n- Post a cross-agent handoff when handing work to another specialist bay.\n`;

  const repoRules = projectRules[rulesRepo];
  const savedRulesText = repoRules ?? defaultRulesFor(rulesRepo);
  const [rules, setRules] = useState({ repo: rulesRepo, text: savedRulesText, from: savedRulesText });
  const nextRules = rules.repo === rulesRepo
    ? follow(rules, savedRulesText)
    : { repo: rulesRepo, text: savedRulesText, from: savedRulesText };
  if (nextRules !== rules) setRules(nextRules);
  const rulesChanged = nextRules.from !== savedRulesText;
  const stillThere = useStillThere();

  useEffect(() => {
    if (activeRepo !== "all") {
      setRepoFilter(activeRepo);
      setPinRepo(activeRepo);
      setRulesRepo(activeRepo);
    }
  }, [activeRepo]);

  useEffect(() => {
    if (handoffTo !== "all" && !agents.some((a) => a.id === handoffTo) && agents[0]) {
      setHandoffTo(agents[0].id);
    }
  }, [agents, handoffTo]);

  const searchAgain = useRef<(() => void) | null>(null);
  useEffect(() => {
    const query = search.trim();
    if (!hiveOnline || !onSearchFacts || !query) {
      onFoundFacts(null);
      return;
    }
    let timer: number | undefined;
    let running = false;
    let outdated = false;
    let over = false;
    const start = async () => {
      timer = undefined;
      running = true;
      outdated = false;
      const rows = await onSearchFacts(query);
      running = false;
      if (over) return;
      onFoundFacts(rows);
      if (outdated) wait();
    };
    const wait = () => {
      timer ??= window.setTimeout(() => void start(), 140);
    };
    wait();
    // A search that runs is not thrown away. Its answer is shown, and one more search follows.
    searchAgain.current = () => {
      if (running) outdated = true;
      else wait();
    };
    return () => {
      over = true;
      searchAgain.current = null;
      window.clearTimeout(timer);
    };
  }, [search, hiveOnline, onSearchFacts, onFoundFacts]);
  useEffect(() => () => onFoundFacts(null), [onFoundFacts]);
  // What was found may have changed together with the list.
  useEffect(() => {
    searchAgain.current?.();
  }, [facts]);

  const baseFacts =
    foundFacts !== null && search.trim()
      ? foundFacts
      : facts.filter(
          (f) =>
            !search.trim() ||
            f.text.toLowerCase().includes(search.toLowerCase()) ||
            f.author.toLowerCase().includes(search.toLowerCase()) ||
            (f.repo ?? "").toLowerCase().includes(search.toLowerCase())
        );

  const filtered = baseFacts.filter(
    (f) => repoFilter === "all" || !f.repo || f.repo === "all" || f.repo === repoFilter
  );

  const handoffOptions = [
    ...agents.slice(0, 60).map((a) => {
      const floor = getRepoSuiteTheme(a.repo, Math.max(0, allRepos.indexOf(a.repo))).floorLabel;
      return {
        value: a.id,
        label: a.name,
        hint: `${floor} · ${a.repo} · ${a.worktree}`
      };
    }),
    { value: "all", label: "@all", hint: "Broadcast to every studio bay" }
  ];

  // Live-compiled Context Brief for the chosen project floor
  const briefFacts = facts.filter((f) => !f.repo || f.repo === "all" || f.repo === rulesRepo);
  const briefTasks = tasks.filter((t) => !t.archived && (!t.repo || t.repo === rulesRepo));
  const briefHandoffs = handoffs.filter((h) => h.status !== "done" && (!h.repo || h.repo === "all" || h.repo === rulesRepo));
  const compiledBrief = [
    `# Project Context Brief · ${rulesRepo}`,
    "",
    "## Project Rules",
    savedRulesText.trim(),
    "",
    `## Pinned Hive Facts (${briefFacts.length})`,
    ...(briefFacts.length > 0
      ? briefFacts.map((f) => `- [${f.author} ${f.timestamp}] ${f.text}`)
      : ["- (none pinned yet)"]),
    "",
    `## Open Kanban Tasks (${briefTasks.length})`,
    ...(briefTasks.length > 0
      ? briefTasks.map((t) => {
          const colLabel = t.col === 0 ? "Queued" : t.col === 1 ? "In Worktrees" : "Ready";
          return `- [${t.priority ?? "p1"} · ${colLabel}] ${t.title} (${t.tag})`;
        })
      : ["- (no open tasks)"]),
    ...(briefHandoffs.length > 0
      ? [
          "",
          `## Active Handoffs (${briefHandoffs.length})`,
          ...briefHandoffs.map((h) => `- [${h.fromAgent} -> ${h.toAgent}] ${h.summary}`)
        ]
      : [])
  ].join("\n");

  const rulesDirty = rules.text !== savedRulesText;

  return (
    <div className="page-wrap two-col">
      <div style={{ display: "grid", gap: 12 }}>
        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Shared facts</h2>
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
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`rfs-btn ${repoFilter === "all" ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                  style={{ padding: "2px 7px", fontSize: 11 }}
                  aria-pressed={repoFilter === "all"}
                  onClick={() => setRepoFilter("all")}
                >
                  All Floors ({facts.length})
                </button>
                {allRepos.map((repo, idx) => {
                  const theme = getRepoSuiteTheme(repo, idx);
                  const isAct = repoFilter === repo;
                  return (
                    <button
                      key={repo}
                      type="button"
                      className={`rfs-btn ${isAct ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                      style={{ padding: "2px 7px", fontSize: 11, borderColor: isAct ? theme.inkVar : undefined }}
                      aria-pressed={isAct}
                      onClick={() => {
                        setRepoFilter(repo);
                        setPinRepo(repo);
                        setRulesRepo(repo);
                      }}
                    >
                      <span className="mono" style={{ color: isAct ? "#FFFFFF" : theme.inkVar }}>[{theme.floorLabel}]</span>
                      <span>{repo}</span>
                    </button>
                  );
                })}
              </div>
              <span className="mono mute" style={{ fontSize: 11 }}>
                {hiveOnline ? `WAL: ${hiveDbPath ?? "~/.stage-floor/hive.db"}` : "Browser storage"}
              </span>
            </div>

            <input
              className="rfs-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search shared facts" placeholder={hiveOnline ? "SQLite FTS5 search across all threads..." : "Search shared facts across t3code threads..."}
            />
            <form
              className="row"
              style={{ flexWrap: "wrap", gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                const v = draft.trim();
                if (!v) return;
                onAddFact(v, pinRepo);
                setDraft("");
              }}
            >
              <RfsSelect
                compact
                ariaLabel="Fact project floor"
                value={pinRepo}
                options={[
                  { value: "all", label: "[global]", hint: "Applies to every floor" },
                  ...allRepos.map((repo, idx) => {
                    const theme = getRepoSuiteTheme(repo, idx);
                    return { value: repo, label: `[${theme.floorLabel}] ${repo}`, hint: `Floor ${theme.floorNum}` };
                  })
                ]}
                onChange={setPinRepo}
              />
              <input className="rfs-input" style={{ flex: 1, minWidth: 160 }} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="New shared fact" placeholder="Pin new shared fact..." />
              <button className="rfs-btn rfs-btn-steel" type="submit">Pin Fact</button>
            </form>
            <div style={{ display: "grid", gap: 7 }}>
              {filtered.map((f) => {
                const hasRepo = Boolean(f.repo && f.repo !== "all");
                const theme = hasRepo ? getRepoSuiteTheme(f.repo!, Math.max(0, allRepos.indexOf(f.repo!))) : null;
                return (
                  <div
                    key={f.id}
                    className="breaker-row"
                    style={{ alignItems: "flex-start" }}
                    onContextMenu={(e) => {
                      if (!onContextFact) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onContextFact(e, f);
                    }}
                  >
                    <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                      <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                        {theme && f.repo ? (
                          <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px", borderColor: theme.inkVar }}>
                            <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {f.repo}
                          </span>
                        ) : (
                          <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px" }}>
                            <span className="k t-steel">[global]</span>
                          </span>
                        )}
                        <span className="rfs-badge b-steel" style={{ fontSize: 11, padding: "0 5px" }}>
                          <span className="k">[{f.author}]</span> {f.timestamp}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, lineHeight: 1.45 }}>{f.text}</div>
                    </div>
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline"
                      style={{ padding: "3px 5px", flexShrink: 0 }}
                      aria-label={`Delete fact ${f.id}`}
                      title="Delete fact (or right-click for more actions)"
                      onClick={() => onDeleteFact(f.id)}
                    >
                      <UiIcon name="close" size={11} />
                    </button>
                  </div>
                );
              })}
              {filtered.length === 0 && (
                <div className="mono mute" style={{ fontSize: 12 }}>0 matching facts</div>
              )}
            </div>
          </div>
        </div>

        {/* Cross-Agent Handoffs & Briefs */}
        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Handoffs between agents</h2>
            <span className="rfs-badge b-beacon">
              <span className="k">[inbox]</span> {handoffs.filter((h) => h.status === "unread").length} unread
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 9 }}>
            {onPostHandoff && (
              <form
                className="row"
                style={{ flexWrap: "wrap", gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const s = handoffText.trim();
                  if (!s) return;
                  const target = agents.find((a) => a.id === handoffTo);
                  onPostHandoff(target?.name ?? handoffTo, s, target?.repo ?? (repoFilter === "all" ? "all" : repoFilter));
                  setHandoffText("");
                }}
              >
                <RfsSelect
                  compact
                  value={handoffTo}
                  ariaLabel="Handoff recipient"
                  options={handoffOptions}
                  onChange={setHandoffTo}
                />
                <input
                  className="rfs-input"
                  style={{ flex: 1, minWidth: 160 }}
                  value={handoffText}
                  onChange={(e) => setHandoffText(e.target.value)}
                  aria-label="Handoff note" placeholder="Post handoff note or review brief..."
                />
                <button className="rfs-btn rfs-btn-steel" type="submit">Post</button>
              </form>
            )}
            {handoffs.length === 0 ? (
              <div className="mono mute" style={{ fontSize: 12 }}>
                No cross-agent handoffs yet. Agents write here via MCP `post_handoff` and `report_status`.
              </div>
            ) : (
              handoffs.map((h) => {
                const hasRepo = Boolean(h.repo && h.repo !== "all");
                const theme = hasRepo ? getRepoSuiteTheme(h.repo, Math.max(0, allRepos.indexOf(h.repo))) : null;
                return (
                  <div key={h.id} className="breaker-row" style={{ opacity: h.status === "done" ? 0.62 : 1 }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                        {theme && (
                          <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px", borderColor: theme.inkVar }}>
                            <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {h.repo}
                          </span>
                        )}
                        <span className={`rfs-badge ${h.status === "unread" ? "b-beacon" : "b-steel"}`}>
                          <span className="k">[{h.kind}]</span> {h.fromAgent} -&gt; {h.toAgent}
                        </span>
                        <span className="mono mute" style={{ fontSize: 11 }}>{h.timestamp}</span>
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
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Right Card: Real Editable Per-Project Rules + Live Context Brief */}
      <div className="rfs-card">
        <div className="rfs-card-head" style={{ flexWrap: "wrap", gap: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <h2 className="rfs-card-title">Project instructions</h2>
            {allRepos.length > 0 && (
              <RfsSelect
                compact
                ariaLabel="Select project rules floor"
                value={rulesRepo}
                options={allRepos.map((repo, idx) => {
                  const theme = getRepoSuiteTheme(repo, idx);
                  return { value: repo, label: `[${theme.floorLabel}] ${repo}`, hint: `Floor ${theme.floorNum} rules & brief` };
                })}
                onChange={setRulesRepo}
              />
            )}
          </div>
          <div className="rfs-seg" role="group" aria-label="Project memory views">
            <button className="rfs-seg-btn" aria-pressed={docTab === "rules"} type="button" onClick={() => setDocTab("rules")}>
              Rules
            </button>
            <button className="rfs-seg-btn" aria-pressed={docTab === "brief"} type="button" onClick={() => setDocTab("brief")}>
              Context Brief
            </button>
          </div>
        </div>

        {docTab === "rules" ? (
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <span className="mono mute" style={{ fontSize: 11 }}>
                Editable instructions for <strong>{rulesRepo}</strong> ({hiveOnline ? "saved to SQLite hive.db" : "saved locally"})
              </span>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-steel"
                  disabled={!rulesDirty || rulesChanged}
                  onClick={({ currentTarget: button }) => {
                    if (stillThere(button) && !button.disabled) onSaveProjectRules(rulesRepo, rules.text);
                  }}
                >
                  <ActionLabel labels={["Saved", "Save Rules"]} current={rulesDirty} />
                </button>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-outline"
                  onClick={() => void copyText(compiledBrief, onToast)}
                >
                  Copy Brief
                </button>
              </div>
            </div>
            <div role="status" className="t-warn" style={{ fontSize: 11 }}>
              {rulesChanged && (
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  <span>Someone else has saved other rules for {rulesRepo}.</span>
                  <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => onSaveProjectRules(rulesRepo, rules.text)}>
                    Use my rules
                  </button>
                  <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={() => setRules({ repo: rulesRepo, text: savedRulesText, from: savedRulesText })}>
                    Show the new rules
                  </button>
                </div>
              )}
            </div>
            <textarea
              className="rfs-input mono"
              aria-label={`Project rules for ${rulesRepo}`}
              value={rules.text}
              onChange={(e) => setRules({ ...rules, text: e.target.value })}
              rows={16}
              style={{
                width: "100%",
                resize: "vertical",
                fontSize: 12,
                lineHeight: 1.55,
                background: "var(--rfs-code-bg)",
                padding: 12
              }}
            />
          </div>
        ) : (
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <span className="mono mute" style={{ fontSize: 11 }}>
                Live bundle: rules + {briefFacts.length} facts + {briefTasks.length} open tasks + {briefHandoffs.length} handoffs
              </span>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-steel"
                  onClick={() => void copyText(compiledBrief, onToast)}
                >
                  Copy Context Brief
                </button>
                {onSendBriefToAgent && (
                  <button
                    type="button"
                    className="rfs-btn rfs-btn-horizon"
                    onClick={() => onSendBriefToAgent(compiledBrief)}
                  >
                    <span>Load in Composer</span>
                    <UiIcon name="arrow-right" size={12} />
                  </button>
                )}
              </div>
            </div>
            <RfsCodeBlock
              code={compiledBrief}
              showCopy={false}
              lang="markdown"
              style={{ fontSize: 12, maxHeight: 420, overflowY: "auto" }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function McpAndAutomationsView({
  automations,
  repos = [],
  liveTools,
  isLiveConnected = false,
  cliConfigs = [],
  cronRuns = [],
  hiveOnline = false,
  onRefreshTools,
  onCreateAutomation,
  onToggleAutomation,
  onRunAutomation,
  onDeleteAutomation,
  onToast
}: {
  mcps?: McpServerItem[];
  automations: AutomationItem[];
  repos?: string[];
  liveTools?: LiveToolInventory | null;
  isLiveConnected?: boolean;
  cliConfigs?: HiveCliConfig[];
  cronRuns?: HiveCronRun[];
  hiveOnline?: boolean;
  onRefreshTools?: () => void;
  onCreateAutomation?: (input: CreateScheduledTaskInput) => void;
  onToggleAutomation: (id: string, nextEnabled: boolean) => void;
  onRunAutomation: (a: AutomationItem) => void;
  onDeleteAutomation?: (id: string) => void;
  onToast?: (msg: string) => void;
}) {
  const reposKey = repos.join("|");
  const [activeCli, setActiveCli] = useState<string>(cliConfigs[0]?.id ?? "claude-code");
  const currentCfg = cliConfigs.find((c) => c.id === activeCli) ?? cliConfigs[0];
  const [toolTab, setToolTab] = useState<"mcps" | "skills">("mcps");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newPrompt, setNewPrompt] = useState("");
  const [newRepo, setNewRepo] = useState(repos[0] ?? "stage-floor");
  const [newSchedPreset, setNewSchedPreset] = useState<"30m" | "1h" | "6h" | "daily">("1h");
  const [newTimeOfDay, setNewTimeOfDay] = useState("09:00");

  useEffect(() => {
    if (repos.length > 0 && !repos.includes(newRepo)) {
      setNewRepo(repos[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands in for the list, which is new on every render
  }, [reposKey]);

  const mcpCount = liveTools?.mcpServers.length ?? 0;
  const skillCount = liveTools?.skills.length ?? 0;

  return (
    <div className="page-wrap two-col">
      <div style={{ display: "grid", gap: 12 }}>
        <div className="rfs-card">
          <div className="rfs-card-head" style={{ flexWrap: "wrap", gap: 6 }}>
            <div className="row" style={{ gap: 6 }}>
              <h2 className="rfs-card-title">MCP servers and skills</h2>
              <span className={`rfs-badge ${isLiveConnected ? "b-ok" : "b-steel"}`}>
                <span className="k">{isLiveConnected ? "[tools.list]" : "[hive]"}</span>{" "}
                {isLiveConnected ? `${mcpCount} MCP · ${skillCount} skills` : hiveOnline ? "stagefloor-hive online" : "sandbox"}
              </span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              {isLiveConnected && (
                <>
                  <div className="rfs-seg" role="tablist" aria-label="Tool inventory category">
                    <button className="rfs-seg-btn" type="button" role="tab" aria-selected={toolTab === "mcps"} onClick={() => setToolTab("mcps")}>
                      MCP ({mcpCount})
                    </button>
                    <button className="rfs-seg-btn" type="button" role="tab" aria-selected={toolTab === "skills"} onClick={() => setToolTab("skills")}>
                      Skills ({skillCount})
                    </button>
                  </div>
                  {onRefreshTools && (
                    <button className="rfs-btn rfs-btn-outline" type="button" style={{ padding: "2px 7px", fontSize: 11 }} onClick={onRefreshTools}>
                      Refresh
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
            {isLiveConnected ? (
              toolTab === "mcps" ? (
                liveTools && liveTools.mcpServers.length > 0 ? (
                  liveTools.mcpServers.map((m) => (
                    <div key={m.name} className="breaker-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                          <span className={`rfs-badge ${m.enabled ? "b-ok" : "b-steel"}`}>
                            <span className="k">[mcp]</span> {m.name}
                          </span>
                          <span className="mono mute" style={{ fontSize: 11 }}>{m.definedBy}</span>
                        </div>
                        {m.summary && <div className="mute" style={{ fontSize: 12, marginTop: 3 }}>{m.summary}</div>}
                      </div>
                      <span className={`rfs-badge ${m.enabled ? "b-ok" : "b-steel"}`}>
                        <span className="k">{m.enabled ? "[on]" : "[off]"}</span>
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="mono mute" style={{ fontSize: 12 }}>
                    0 MCP servers reported by T3 Code `tools.list`. Register `stagefloor-hive` below to share Blackboard memory &amp; handoffs across CLIs.
                  </div>
                )
              ) : liveTools && liveTools.skills.length > 0 ? (
                liveTools.skills.map((s) => (
                  <div key={s.name} className="breaker-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        <span className={`rfs-badge ${s.enabled ? "b-beacon" : "b-steel"}`}>
                          <span className="k">[skill]</span> {s.name}
                        </span>
                        {s.providers.length > 0 && (
                          <span className="mono mute" style={{ fontSize: 11 }}>{s.providers.join(", ")}</span>
                        )}
                      </div>
                      {s.description && <div className="mute" style={{ fontSize: 12, marginTop: 3 }}>{s.description}</div>}
                    </div>
                    <span className={`rfs-badge ${s.enabled ? "b-ok" : "b-steel"}`}>
                      <span className="k">{s.enabled ? "[on]" : "[off]"}</span>
                    </span>
                  </div>
                ))
              ) : (
                <div className="mono mute" style={{ fontSize: 12 }}>
                  0 skills reported by T3 Code `tools.list`.
                </div>
              )
            ) : (
              <>
                <div className="breaker-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-warn"}`}>
                        <span className="k">[mcp]</span> stagefloor-hive
                      </span>
                      <span className="mono mute" style={{ fontSize: 11 }}>stdio + HTTP :3774 · 15 tools</span>
                    </div>
                    <div className="mute" style={{ fontSize: 12, marginTop: 3 }}>
                      Local SQLite FTS5 Blackboard, Kanban sync, cross-agent handoffs, and cron run logs.
                    </div>
                  </div>
                  <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-warn"}`}>
                    <span className="k">{hiveOnline ? "[live]" : "[offline]"}</span>
                  </span>
                </div>
                <div className="mono mute" style={{ fontSize: 11, padding: "2px 2px" }}>
                  Connect to a live T3 Code server to inspect all configured MCP servers &amp; skills via `tools.list`.
                </div>
              </>
            )}
          </div>
        </div>

        {/* 4-CLI Registration Snippets for stagefloor-hive */}
        {currentCfg && (
          <div className="rfs-card">
            <div className="rfs-card-head">
              <h2 className="rfs-card-title">Connect a client to Hive</h2>
              <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-steel"}`}>
                <span className="k">[stdio]</span> {hiveOnline ? "resolved path" : "template"}
              </span>
            </div>
            <div className="rfs-card-body" style={{ display: "grid", gap: 9, minWidth: 0 }}>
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
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <span className="mono mute" style={{ fontSize: 11, minWidth: 0, overflowWrap: "anywhere" }}>
                  Target file: <strong>{currentCfg.file}</strong>
                </span>
                <button
                  type="button"
                  className="rfs-btn rfs-btn-steel"
                  style={{ padding: "3px 8px", fontSize: 11 }}
                  onClick={() => void copyText(currentCfg.snippet, onToast)}
                >
                  Copy Snippet
                </button>
              </div>
              <RfsCodeBlock
                code={currentCfg.snippet}
                showCopy={false}
                lang="auto"
                hint={currentCfg.file}
                style={{ fontSize: 11 }}
              />
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gap: 12 }}>
        <div className="rfs-card">
          <div className="rfs-card-head" style={{ flexWrap: "wrap", gap: 6 }}>
            <div className="row" style={{ gap: 6 }}>
              <h2 className="rfs-card-title">Scheduled tasks</h2>
              <span className={`rfs-badge ${isLiveConnected ? "b-ok" : "b-steel"}`}>
                <span className="k">[scheduledTasks]</span> {isLiveConnected ? "t3code live" : "sandbox"}
              </span>
            </div>
            {onCreateAutomation && (
              <button
                type="button"
                className={`rfs-btn ${creating ? "rfs-btn-outline" : "rfs-btn-steel"}`}
                style={{ padding: "3px 8px", fontSize: 11 }}
                onClick={() => setCreating((c) => !c)}
              >
                {creating ? (
                  <span>Cancel</span>
                ) : (
                  <>
                    <UiIcon name="plus" size={11} />
                    <span>New Task</span>
                  </>
                )}
              </button>
            )}
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 8 }}>
            {creating && onCreateAutomation && (
              <form
                style={{
                  background: "var(--rfs-code-bg)",
                  border: "1px solid var(--rfs-line-strong)",
                  borderRadius: 6,
                  padding: 10,
                  display: "grid",
                  gap: 8
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newTitle.trim() || !newPrompt.trim()) return;
                  onCreateAutomation({
                    title: newTitle.trim(),
                    prompt: newPrompt.trim(),
                    repo: newRepo,
                    scheduleKind: newSchedPreset === "daily" ? "fixed_time" : "interval",
                    everyMinutes: newSchedPreset === "30m" ? 30 : newSchedPreset === "6h" ? 360 : 60,
                    timeOfDay: newSchedPreset === "daily" ? newTimeOfDay : undefined
                  });
                  setNewTitle("");
                  setNewPrompt("");
                  setCreating(false);
                }}
              >
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  <input
                    className="rfs-input"
                    style={{ flex: 1, minWidth: 160 }}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    aria-label="Schedule name" placeholder="Task name (e.g. nightly-brand-audit)"
                    required
                  />
                  {repos.length > 0 && (
                    <RfsSelect
                      compact
                      ariaLabel="Scheduled task project"
                      value={newRepo}
                      options={repos.map((r, idx) => {
                        const th = getRepoSuiteTheme(r, idx);
                        return { value: r, label: `[${th.floorLabel}] ${r}` };
                      })}
                      onChange={setNewRepo}
                    />
                  )}
                  <RfsSelect
                    compact
                    ariaLabel="Schedule cadence"
                    value={newSchedPreset}
                    options={[
                      { value: "30m", label: "Every 30m" },
                      { value: "1h", label: "Every 1h" },
                      { value: "6h", label: "Every 6h" },
                      { value: "daily", label: "Daily (HH:MM)" }
                    ]}
                    onChange={setNewSchedPreset}
                  />
                  {newSchedPreset === "daily" && (
                    <input
                      className="rfs-input mono"
                      style={{ width: 82 }}
                      value={newTimeOfDay}
                      onChange={(e) => setNewTimeOfDay(e.target.value)}
                      aria-label="Run time" placeholder="09:00"
                      pattern="^([01]?[0-9]|2[0-3]):[0-5][0-9]$"
                    />
                  )}
                </div>
                <textarea
                  className="rfs-input"
                  rows={2}
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  aria-label="Scheduled prompt" placeholder="Prompt to execute on schedule..."
                  required
                />
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button type="submit" className="rfs-btn rfs-btn-horizon">
                    Save Scheduled Task
                  </button>
                </div>
              </form>
            )}

            {automations.length === 0 ? (
              <div className="mono mute" style={{ fontSize: 12 }}>
                0 scheduled tasks configured yet — click `+ New Task` above to create one on T3 Code.
              </div>
            ) : (
              automations.map((a) => {
                const theme = a.repo ? getRepoSuiteTheme(a.repo, Math.max(0, repos.indexOf(a.repo))) : null;
                return (
                  <div key={a.id} className="breaker-row" style={{ alignItems: "flex-start" }}>
                    <div style={{ flex: "1 1 190px", minWidth: 0, display: "grid", gap: 3 }}>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        {theme && a.repo && (
                          <span className="rfs-badge" style={{ fontSize: 11, padding: "0 5px", borderColor: theme.inkVar }}>
                            <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {a.repo}
                          </span>
                        )}
                        <span className="rfs-badge b-steel"><span className="k">[cron]</span> {a.name}</span>
                        <span className="mono t-beacon" style={{ fontSize: 11 }}>{a.trigger}</span>
                        {a.lastRunStatus && a.lastRunStatus !== "never" && (
                          <span className={`rfs-badge ${a.lastRunStatus === "failed" ? "b-fail" : a.lastRunStatus === "running" ? "b-beacon" : "b-ok"}`} style={{ fontSize: 11, padding: "0 5px" }}>
                            <span className="k">[{a.lastRunStatus}]</span>
                          </span>
                        )}
                      </div>
                      <div className="mute" style={{ fontSize: 12 }}>
                        {a.route}
                        {typeof a.runCount === "number" ? ` · ${a.runCount} run${a.runCount === 1 ? "" : "s"}` : ""}
                      </div>
                      {a.prompt && (
                        <div className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.prompt}>
                          {a.prompt}
                        </div>
                      )}
                      {a.lastRunError && (
                        <div className="mono t-fail" style={{ fontSize: 11 }}>{a.lastRunError}</div>
                      )}
                    </div>
                    <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                      <button className="rfs-btn" type="button" style={{ padding: "3px 8px" }} onClick={() => onRunAutomation(a)}>
                        Run Now
                      </button>
                      <input
                        type="checkbox"
                        className="rfs-switch"
                        checked={a.enabled}
                        onChange={() => onToggleAutomation(a.id, !a.enabled)}
                        aria-label={`Toggle ${a.name}`}
                      />
                      {onDeleteAutomation && (
                        <button
                          type="button"
                          className="rfs-btn rfs-btn-outline"
                          style={{ padding: "3px 5px" }}
                          aria-label={`Delete ${a.name}`}
                          onClick={() => onDeleteAutomation(a.id)}
                        >
                          <UiIcon name="close" size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Recent runs</h2>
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
                      <span className="mono mute" style={{ fontSize: 11 }}>{r.ranAt} · {r.route}</span>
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
