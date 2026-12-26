/* Sends a message to an agent. A message to the Director is planned here and carried out in the studio. */

import { newTaskId, planDirectorTurn } from "../../engine/director-brain";
import { hivePatchTask } from "../../transport/hive-client";
import type { BlackboardFact, KanbanTask, PermissionMode, TurnAttachment } from "../../transport/types";
import type { StudioState } from "../studio-state";

export type DirectorActions = ReturnType<typeof directorActions>;

export function directorActions({ link, threads, workspace, nav, floor, replay, model, notices, services, swarm }: StudioState) {
  const { transportRef, getTransportForAgent } = link;
  const { agents, gates, setTurns } = threads;
  const { providers, tiers, tasks, setTasks, facts, setFacts, mcps, setMcps, automations } = workspace;
  const { layout, setPage } = nav;
  const { floorRef, pulseAgentTelemetry } = floor;
  const { record: recordDvr } = replay;
  const { allAgents, repos, activeRepoTitle } = model;
  const { showToast, pushTicker } = notices;
  const { hiveOnline, sharedHiveUrl } = services;
  const { launchDirectorSwarm } = swarm;

  /** Unified turn dispatcher: when targeting Director (ORCH-01), plans and executes concrete studio actions across Kanban, Routing, Memory, Approvals, Terminals, Diffs & MCP/Cron. */
  const sendAgentTurn = async (
    agentId: string,
    text: string,
    opts?: {
      permissionMode?: PermissionMode;
      worktree?: boolean;
      attachments?: TurnAttachment[];
      stayOnPage?: boolean;
      dispatchMode?: "auto" | "queue" | "steer";
    }
  ): Promise<boolean> => {
    // Synthetic Director (ORCH-01) is local to Stage Floor; never dispatch an invalid thread ID to a live T3 Code server
    if (agentId === "ORCH-01" && transportRef.current.mode === "t3code") {
      const nowOp = new Date().toTimeString().slice(0, 8);
      setTurns((prev) => [
        ...prev,
        {
          id: `turn-op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          agentId: "ORCH-01",
          role: "operator",
          timestamp: nowOp,
          text,
          attachments: opts?.attachments && opts.attachments.length > 0 ? opts.attachments : undefined
        }
      ]);
    } else {
      const targetTransport = getTransportForAgent(agentId);
      const ok = await targetTransport.sendTurn(agentId, text, opts);
      if (!ok) return false;
    }
    const targetAgentObj = allAgents.find((a) => a.id === agentId);
    const targetName = targetAgentObj?.name ?? agentId;
    floorRef.current?.spawnFx(agentId, "gear");
    floorRef.current?.sayTransient(agentId, text.slice(0, 24), 3.4);
    pulseAgentTelemetry(agentId, agentId === "ORCH-01" ? "subagent" : "edit", "[turn] sent", "steel");
    recordDvr({
      kind: "turn",
      agentId,
      agentName: targetName,
      repo: targetAgentObj?.repo ?? "stage-floor",
      state: "typing",
      bubble: text.slice(0, 24),
      summary: `Turn sent to ${targetName}: ${text.slice(0, 120)}`,
      tone: "neutral"
    });
    pushTicker(`Dispatched turn to ${targetName}: "${text.slice(0, 48)}"`);

    if (agentId === "ORCH-01") {
      const plan = planDirectorTurn(text, {
        agents,
        tasks,
        gates,
        providers,
        tiers,
        facts,
        mcps,
        automations
      });
      const now = new Date().toTimeString().slice(0, 8);
      const shortTime = now.slice(0, 5);
      setTurns((prev) => [
        ...prev,
        {
          id: `turn-orch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          agentId: "ORCH-01",
          role: "agent",
          timestamp: now,
          text: plan.replyText,
          thinking: plan.thinking,
          tools: plan.tools
        }
      ]);

      for (const eff of plan.effects) {
        if (eff.type === "add_task") {
          const newTask: KanbanTask = {
            id: newTaskId(),
            col: eff.col,
            title: eff.title,
            tag: eff.tag,
            agentId: eff.agentId,
            repo: activeRepoTitle === "all" ? "stage-floor" : activeRepoTitle,
            priority: "p1",
            unsentTo: sharedHiveUrl
          };
          setTasks((prev) => [newTask, ...prev]);
        } else if (eff.type === "move_task") {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === eff.taskId
                ? { ...t, col: eff.col, agentId: eff.agentId, tag: eff.tag ?? t.tag }
                : t
            )
          );
          if (hiveOnline) {
            void hivePatchTask(eff.taskId, {
              col: eff.col,
              agentId: eff.agentId,
              ...(eff.tag ? { tag: eff.tag } : {})
            });
          }
        } else if (eff.type === "dispatch_agent") {
          void transportRef.current.sendTurn(eff.agentId, eff.prompt).then((subOk) => {
            if (!subOk) return;
            floorRef.current?.spawnFx(eff.agentId, "gear");
            floorRef.current?.sayTransient(eff.agentId, eff.prompt.slice(0, 24), 3.6);
          });
        } else if (eff.type === "terminal_cmd") {
          void transportRef.current.sendTerminalInput(eff.agentId, eff.command);
        } else if (eff.type === "pin_fact") {
          const newFact: BlackboardFact = {
            id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            author: "ORCH-01",
            text: eff.text,
            timestamp: shortTime,
            ...(sharedHiveUrl
              ? { repo: activeRepoTitle === "all" ? "stage-floor" : activeRepoTitle, unsentTo: sharedHiveUrl }
              : {})
          };
          setFacts((prev) => [newFact, ...prev]);
        } else if (eff.type === "toggle_mcp") {
          setMcps((prev) => prev.map((m) => (m.id === eff.mcpId ? { ...m, enabled: eff.enabled } : m)));
        } else if (eff.type === "run_automation") {
          const auto = automations.find((a) => a.id === eff.automationId);
          if (auto) {
            pushTicker(`Director ran automation ${auto.name} -> ${auto.route}`);
            showToast(`[orch] ran ${auto.name} -> ${auto.route}`);
          }
        } else if (eff.type === "launch_swarm") {
          void launchDirectorSwarm({
            brief: eff.brief,
            repo: activeRepoTitle === "all" ? repos[0] || "stage-floor" : activeRepoTitle,
            autoVerify: eff.autoVerify
          });
        } else if (eff.type === "navigate" && !opts?.stayOnPage && layout === "studio") {
          setPage(eff.page);
        } else if (eff.type === "floor_action") {
          if (eff.kind === "brief") floorRef.current?.triggerBrief();
          else if (eff.kind === "huddle") floorRef.current?.triggerHuddle();
          else if (eff.kind === "whiteboard") floorRef.current?.triggerWhiteboard();
          else floorRef.current?.spawnFx("ORCH-01", eff.kind);
          floorRef.current?.sayTransient("ORCH-01", eff.bubble, 4.0);
          pushTicker(`Director: ${eff.bubble}`);
        }
      }
      showToast(`[orch] ${plan.tools[0]?.label ?? "Director"} · ${plan.tools[0]?.summary ?? "complete"}`);
    }
    return true;
  };

  return { sendAgentTurn };
}
