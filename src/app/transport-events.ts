/* What each event from the active connection changes in the studio. */

import type { FloorAgent, TransportEvent } from "../transport/types";
import { INITIAL_AGENTS, INITIAL_FACTS, INITIAL_TASKS, INITIAL_TIERS, INITIAL_TURNS } from "../transport/mock-adapter";
import { resolveLiveProviderId } from "../transport/t3code-adapter";
import { sendOperatorNotification } from "../engine/notify";
import { makeAppearanceKey } from "../engine/persistence";
import {
  mergeQuestionOnAgentUpsert,
  mergeQuestionsOnShellSnapshot,
  mergeQuestionsOnThreadHydrated,
  mergeQuestionUpdate,
  syncTurnsForQuestionUpdate
} from "../engine/question-sync";
import type { useSessionReplay } from "../engine/session-replay";
import { rememberNotifiedId, type AlertMemory } from "./alerts";
import type { Dialogs } from "./dialogs";
import type { FloorSignals } from "./floor-signals";
import type { Navigation } from "./navigation";
import type { Notices } from "./notices";
import type { ThreadData } from "./thread-data";
import type { TransportLink } from "./transport-link";
import type { Workspace } from "./workspace";

export interface EventTargets {
  link: TransportLink;
  threads: ThreadData;
  workspace: Workspace;
  nav: Navigation;
  dialogs: Dialogs;
  notices: Notices;
  alerts: AlertMemory;
  floor: FloorSignals;
  replay: Pick<ReturnType<typeof useSessionReplay>, "record" | "dropDemoEvents">;
}

type Handlers = { [Type in TransportEvent["type"]]: (ev: Extract<TransportEvent, { type: Type }>) => void };

export function transportEventHandler({ link, threads, workspace, nav, dialogs, notices, alerts, floor, replay }: EventTargets) {
  const { setConnStatus, setConnDetail, setLastServerUrl, userSwitchedTransportRef } = link;
  const {
    setAgents, setGates, setQuestions, setTurns, setCheckpoints, setHydratingThreadId, setHasMoreHistoryByThread,
    setDiffsByAgent, setLoadingDiffAgentId, setModelCatalog, setLiveTools, setLiveProjects, setLiveAutomations
  } = threads;
  const { setSettings, setProviders, setTiers, setTasks, setFacts, customAppearancesRef, desktopGateNotificationsRef } = workspace;
  const { setSelectedId, setActiveRepo } = nav;
  const { setConnectOpen } = dialogs;
  const { showToast, pushTicker } = notices;
  const { notifiedGateIdsRef, notifiedQuestionIdsRef, prevAgentStatesRef } = alerts;
  const { pulseAgentTelemetry } = floor;
  const { record: recordDvr, dropDemoEvents } = replay;

  const handlers: Handlers = {
    status(ev) {
      setConnStatus(ev.status);
      if (ev.detail) setConnDetail(ev.detail);
    },

    shell_snapshot(ev) {
      setLiveProjects(ev.projects ?? []);
      const director = INITIAL_AGENTS[0];
      const liveRepos = [
        ...new Set([
          ...(ev.projects ?? []).filter((p) => !p.archivedAt).map((p) => p.title).filter(Boolean),
          ...ev.agents.map((a) => a.repo)
        ])
      ];
      const liveStatusLine = `[t3code] connected · ${ev.agents.length} live thread${ev.agents.length === 1 ? "" : "s"} across ${liveRepos.length} repo${liveRepos.length === 1 ? "" : "s"}`;
      const updatedDirector: FloorAgent = {
        ...director,
        repo: liveRepos[0] ?? director.repo,
        bubble: ev.agents.length > 0 ? `routing ${ev.agents.length} live` : "awaiting threads",
        shipped: `${ev.agents.length} live · ${liveRepos.length} repo${liveRepos.length === 1 ? "" : "s"}`,
        ptyLog: [liveStatusLine],
        ptyTotal: 1
      };
      const applyAppearanceOverride = (a: FloorAgent): FloorAgent => {
        const map = customAppearancesRef.current;
        const hit = map[a.id] ?? map[makeAppearanceKey(a.repo, a.name)];
        return hit ? { ...a, appearance: hit } : a;
      };
      const merged = [updatedDirector, ...ev.agents.map(applyAppearanceOverride)];
      setAgents((prev) => {
        const prevDir = prev.find((a) => a.id === "ORCH-01");
        const syncedDir =
          prevDir && prevDir.model !== director.model
            ? { ...updatedDirector, providerId: prevDir.providerId, cli: prevDir.cli, model: prevDir.model }
            : updatedDirector;
        return [syncedDir, ...ev.agents.map(applyAppearanceOverride)];
      });
      setGates(ev.gates);
      // Seed pre-existing gates/questions & agent states so initial connect does not spam late OS alerts
      for (const g of ev.gates) {
        if (g.status === "pending") rememberNotifiedId(notifiedGateIdsRef.current, g.id);
      }
      for (const q of ev.questions ?? []) {
        if (q.status === "pending") rememberNotifiedId(notifiedQuestionIdsRef.current, q.id);
      }
      prevAgentStatesRef.current.clear();
      for (const a of ev.agents) {
        prevAgentStatesRef.current.set(a.id, a.state);
      }
      const liveIds = new Set(ev.agents.map((a) => a.id));
      const liveProjIds = new Set((ev.projects ?? []).filter((p) => !p.archivedAt).map((p) => p.id));
      const demoTurnIds = new Set(INITIAL_TURNS.map((t) => t.id));
      setQuestions((prev) => mergeQuestionsOnShellSnapshot(prev, liveIds, ev.questions ?? []));
      setTurns((prev) =>
        prev.filter((t) => (!demoTurnIds.has(t.id) && t.agentId === "ORCH-01") || liveIds.has(t.agentId))
      );
      setCheckpoints((prev) => prev.filter((c) => liveIds.has(c.agentId)));
      // Strip untouched Sandbox demo Kanban cards & facts so fresh live workspaces stay clean
      const demoTaskIds = new Set(INITIAL_TASKS.map((t) => t.id));
      const demoFactIds = new Set(INITIAL_FACTS.map((f) => f.id));
      setTasks((prev) => (prev.length > 0 && prev.every((t) => demoTaskIds.has(t.id)) ? [] : prev));
      setFacts((prev) => (prev.length > 0 && prev.every((f) => demoFactIds.has(f.id)) ? [] : prev));
      dropDemoEvents();
      setSelectedId((prev) => (prev && merged.some((a) => a.id === prev) ? prev : null));
      setActiveRepo((prev) => (prev === "all" || liveRepos.includes(prev) || liveProjIds.has(prev) ? prev : "all"));
      pushTicker(
        `[t3code] hydrated ${ev.agents.length} live thread${ev.agents.length === 1 ? "" : "s"} across ${Math.max(liveRepos.length, liveProjIds.size)} repo${Math.max(liveRepos.length, liveProjIds.size) === 1 ? "" : "s"}`
      );
    },

    agent_upserted(ev) {
      const map = customAppearancesRef.current;
      const customApp = map[ev.agent.id] ?? map[makeAppearanceKey(ev.agent.repo, ev.agent.name)];
      const nextAgent = customApp ? { ...ev.agent, appearance: customApp } : ev.agent;
      const prevState = prevAgentStatesRef.current.get(nextAgent.id);
      prevAgentStatesRef.current.set(nextAgent.id, nextAgent.state);
      if (prevState && prevState !== nextAgent.state) {
        recordDvr({
          kind: "agent_state",
          agentId: nextAgent.id,
          agentName: nextAgent.name,
          repo: nextAgent.repo,
          state: nextAgent.state,
          bubble: nextAgent.bubble || nextAgent.state,
          summary: `${nextAgent.name} ${prevState} -> ${nextAgent.state}${nextAgent.bubble ? `: ${nextAgent.bubble}` : ""}`,
          tone: nextAgent.state === "alert" ? "warn" : nextAgent.state === "idle" || nextAgent.state === "sleeping" ? "ok" : "neutral"
        });
      }
      // Keep side effects outside React state updaters (StrictMode-safe) and notify only when tab is hidden
      if (
        prevState === "typing" &&
        nextAgent.state === "idle" &&
        desktopGateNotificationsRef.current &&
        typeof document !== "undefined" &&
        document.hidden
      ) {
        void sendOperatorNotification(
          `Stage Floor · Finished · ${nextAgent.name}`,
          `${nextAgent.repo} · ${nextAgent.bubble || "turn finished"}`,
          true
        );
      }
      setAgents((prev) => {
        const existing = prev.find((a) => a.id === nextAgent.id);
        if (existing) {
          return prev.map((a) =>
            a.id === nextAgent.id
              ? { ...nextAgent, ptyLog: existing.ptyLog.length > 0 ? existing.ptyLog : nextAgent.ptyLog, ptyTotal: existing.ptyTotal }
              : a
          );
        }
        return [...prev, nextAgent];
      });
      if (ev.gate) {
        const gate = ev.gate;
        setGates((prev) => (prev.some((g) => g.id === gate.id) ? prev.map((g) => (g.id === gate.id ? gate : g)) : [gate, ...prev]));
        if (gate.status === "pending" && !notifiedGateIdsRef.current.has(gate.id)) {
          rememberNotifiedId(notifiedGateIdsRef.current, gate.id);
          void sendOperatorNotification(
            `Stage Floor · Review requested by ${gate.agentName}`,
            `${gate.title} — $ ${gate.command}`,
            desktopGateNotificationsRef.current,
            { gateId: gate.id, agentId: gate.agentId }
          );
          recordDvr({
            kind: "gate",
            agentId: gate.agentId,
            agentName: gate.agentName,
            repo: nextAgent.repo,
            state: "alert",
            bubble: `[!] ${gate.command.slice(0, 20)}`,
            summary: `Gate raised: ${gate.command}`,
            detail: `Scope: ${gate.scope}`,
            tone: "warn"
          });
          pulseAgentTelemetry(gate.agentId, "bash", "[!] gate", "warn");
        }
      } else if (ev.clearGateForAgent) {
        setGates((prev) => prev.filter((g) => !(g.agentId === ev.agent.id && g.status === "pending")));
      }
      if (ev.question || ev.clearQuestionForAgent) {
        if (ev.question && ev.question.status === "pending" && !notifiedQuestionIdsRef.current.has(ev.question.id)) {
          rememberNotifiedId(notifiedQuestionIdsRef.current, ev.question.id);
          const firstPrompt = ev.question.questions[0]?.question || "Waiting for your answer";
          void sendOperatorNotification(
            `Stage Floor · Question from ${ev.question.agentName}`,
            firstPrompt,
            desktopGateNotificationsRef.current
          );
        }
        setQuestions((prev) =>
          mergeQuestionOnAgentUpsert(prev, ev.agent.id, ev.question, ev.clearQuestionForAgent)
        );
      }
    },

    agent_removed(ev) {
      prevAgentStatesRef.current.delete(ev.agentId);
      setAgents((prev) => prev.filter((a) => a.id === "ORCH-01" || a.id !== ev.agentId));
      setGates((prev) => prev.filter((g) => g.agentId !== ev.agentId));
      setQuestions((prev) => prev.filter((q) => q.agentId !== ev.agentId));
      setSelectedId((cur) => (cur === ev.agentId ? null : cur));
    },

    usage_updated(ev) {
      setProviders((prev) =>
        prev.map((pr) => {
          const match = ev.quotas.find((q) => {
            if (q.providerId === pr.id || q.providerId === pr.instanceId) return true;
            const qLow = q.providerId.toLowerCase();
            const pLow = `${pr.driver ?? ""} ${pr.id}`.toLowerCase();
            if (qLow === "claude" && pLow.includes("claude")) return true;
            if (qLow === "codex" && (pLow.includes("codex") || pLow.includes("openai"))) return true;
            if (qLow === "gemini" && (pLow.includes("gemini") || pLow.includes("antigravity"))) return true;
            if (qLow === "ollama" && (pLow.includes("ollama") || pLow.includes("opencode") || pr.local)) return true;
            return false;
          });
          if (!match) return pr;
          return {
            ...pr,
            usedPct: match.usedPct > 0 || pr.usedPct === 0 ? match.usedPct : pr.usedPct,
            rateLimited: typeof match.rateLimited === "boolean" ? match.rateLimited : pr.rateLimited
          };
        })
      );
    },

    catalog_updated(ev) {
      if (ev.providers) {
        const liveProviders = ev.providers;
        setProviders(liveProviders);
        if (liveProviders.length > 0) {
          const defaultTierById = new Map(INITIAL_TIERS.map((t) => [t.id, t]));
          setTiers((prevTiers) =>
            prevTiers.map((tier) => {
              const nextPrimary = resolveLiveProviderId(tier.primary, liveProviders);
              const nextFb1 = resolveLiveProviderId(tier.fallback1, liveProviders);
              const nextFb2 = resolveLiveProviderId(tier.fallback2, liveProviders);
              const primaryModels = ev.models.filter((m) => m.providerId === nextPrimary);
              const isUntouchedDefault = defaultTierById.get(tier.id)?.primaryModel === tier.primaryModel;
              const matchedModel = isUntouchedDefault
                ? undefined
                : primaryModels.find((m) => m.id === tier.primaryModel || m.label === tier.primaryModel);
              return {
                ...tier,
                primary: nextPrimary,
                fallback1: nextFb1,
                fallback2: nextFb2,
                primaryModel: matchedModel?.id ?? primaryModels[0]?.id
              };
            })
          );
          const flagship = ev.models[0];
          if (flagship) {
            setAgents((prev) =>
              prev.map((a) =>
                a.id === "ORCH-01"
                  ? { ...a, providerId: flagship.providerId, model: flagship.label }
                  : a
              )
            );
          }
        }
      }
      setModelCatalog(ev.models);
    },

    tools_loaded(ev) {
      setLiveTools(ev.tools);
    },

    scheduled_tasks_updated(ev) {
      setLiveAutomations(ev.tasks);
    },

    token_issued(ev) {
      setSettings((prev) => {
        const exists = prev.serverProfiles.some((p) => p.url === ev.url);
        const nextProfiles = exists
          ? prev.serverProfiles.map((p) => (p.url === ev.url ? { ...p, token: ev.accessToken } : p))
          : [
              ...prev.serverProfiles,
              {
                id: `host-${Date.now()}`,
                label: ev.url.replace(/^wss?:\/\//, "").replace(/\/ws$/, ""),
                url: ev.url,
                token: ev.accessToken
              }
            ];
        return {
          ...prev,
          lastConnectedUrl: ev.url,
          serverProfiles: nextProfiles
        };
      });
      showToast("[ok] paired with T3 Code — session bearer token saved");
    },

    auth_required(ev) {
      setLastServerUrl(ev.url);
      if (userSwitchedTransportRef.current) {
        setConnectOpen(true);
      }
    },

    agent_bubble(ev) {
      setAgents((prev) =>
        prev.map((a) => (a.id === ev.agentId ? { ...a, bubble: ev.bubble, state: ev.state ?? a.state } : a))
      );
    },

    pty_chunk(ev) {
      const lines = ev.chunk.split(/\r?\n/).filter(Boolean);
      if (lines.length > 0) {
        setAgents((prev) =>
          prev.map((a) =>
            a.id === ev.agentId
              ? {
                  ...a,
                  ptyLog: [...a.ptyLog, ...lines].slice(-400),
                  ptyTotal: Math.max(a.ptyTotal ?? a.ptyLog.length, a.ptyLog.length) + lines.length
                }
              : a
          )
        );
      }
    },

    turn_added(ev) {
      setTurns((prev) => [...prev, ev.turn]);
    },

    turn_upserted(ev) {
      setTurns((prev) =>
        prev.some((t) => t.id === ev.turn.id)
          ? prev.map((t) => (t.id === ev.turn.id ? ev.turn : t))
          : [...prev, ev.turn]
      );
    },

    thread_hydrated(ev) {
      setTurns((prev) => [...prev.filter((t) => t.agentId !== ev.agentId), ...ev.turns]);
      setCheckpoints((prev) => [...prev.filter((c) => c.agentId !== ev.agentId), ...ev.checkpoints]);
      if (ev.questions) {
        setQuestions((prev) => mergeQuestionsOnThreadHydrated(prev, ev.agentId, ev.questions!));
      }
      if (typeof ev.hasMoreHistory === "boolean") {
        setHasMoreHistoryByThread((prev) => ({ ...prev, [ev.agentId]: Boolean(ev.hasMoreHistory) }));
      }
      setHydratingThreadId((cur) => (cur === ev.agentId ? null : cur));
    },

    diff_loaded(ev) {
      setDiffsByAgent((prev) => ({ ...prev, [ev.diff.agentId]: ev.diff }));
      setLoadingDiffAgentId((cur) => (cur === ev.diff.agentId ? null : cur));
    },

    gate_added(ev) {
      setGates((prev) => (prev.some((g) => g.id === ev.gate.id) ? prev : [ev.gate, ...prev]));
      setAgents((prev) =>
        prev.map((a) => (a.id === ev.gate.agentId ? { ...a, state: "alert", bubble: `$ ${ev.gate.command.slice(0, 18)} (!)` } : a))
      );
      recordDvr({
        kind: "gate",
        agentId: ev.gate.agentId,
        agentName: ev.gate.agentName,
        repo: ev.gate.worktree || "stage-floor",
        state: "alert",
        bubble: `[!] ${ev.gate.command.slice(0, 20)}`,
        summary: `Gate raised: ${ev.gate.command}`,
        detail: `Scope: ${ev.gate.scope}`,
        tone: "warn"
      });
      if (desktopGateNotificationsRef.current && !notifiedGateIdsRef.current.has(ev.gate.id)) {
        rememberNotifiedId(notifiedGateIdsRef.current, ev.gate.id);
        void sendOperatorNotification(
          `Stage Floor · Review requested by ${ev.gate.agentName}`,
          `${ev.gate.title} — $ ${ev.gate.command}`,
          true,
          { gateId: ev.gate.id, agentId: ev.gate.agentId }
        );
      }
    },

    gate_resolved(ev) {
      setGates((prev) => prev.map((g) => (g.id === ev.gateId ? { ...g, status: ev.status } : g)));
    },

    question_updated(ev) {
      setQuestions((prev) => mergeQuestionUpdate(prev, ev.request));
      setTurns((prev) => syncTurnsForQuestionUpdate(prev, ev.request));
      if (ev.request.status === "pending") {
        if (desktopGateNotificationsRef.current && !notifiedQuestionIdsRef.current.has(ev.request.id)) {
          rememberNotifiedId(notifiedQuestionIdsRef.current, ev.request.id);
          const firstPrompt = ev.request.questions[0]?.question || "Waiting for your answer";
          void sendOperatorNotification(
            `Stage Floor · Question from ${ev.request.agentName}`,
            firstPrompt,
            true,
            { agentId: ev.request.agentId }
          );
        }
        setAgents((prev) =>
          prev.map((a) => (a.id === ev.request.agentId ? { ...a, state: "alert", bubble: "? question (!)" } : a))
        );
      }
    },

    question_resolved(ev) {
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === ev.requestId ? { ...q, status: ev.status, ...(ev.answers ? { answers: ev.answers } : {}) } : q
        )
      );
      setTurns((prev) =>
        prev.map((t) =>
          t.userInputRequest?.id === ev.requestId
            ? {
                ...t,
                userInputRequest: {
                  ...t.userInputRequest,
                  status: ev.status,
                  ...(ev.answers ? { answers: ev.answers } : {})
                }
              }
            : t
        )
      );
    },

    toast(ev) {
      showToast(ev.message);
    }
  };

  return (ev: TransportEvent): void => (handlers[ev.type] as (ev: TransportEvent) => void)(ev);
}
