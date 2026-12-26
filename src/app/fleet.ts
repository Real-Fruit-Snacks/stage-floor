/* Other T3 Code servers mounted beside the active one. Their events reach the same lists. */

import { useEffect, useState } from "react";
import type {
  ApprovalGate,
  FloorAgent,
  HostConnectionInfo,
  PendingQuestionRequest,
  StudioProjectSummary
} from "../transport/types";
import { sendOperatorNotification } from "../engine/notify";
import { makeAppearanceKey } from "../engine/persistence";
import { syncTurnsForQuestionUpdate } from "../engine/question-sync";
import type { useSessionReplay } from "../engine/session-replay";
import { rememberNotifiedId, type AlertMemory } from "./alerts";
import type { Notices } from "./notices";
import type { ThreadData } from "./thread-data";
import type { TransportLink } from "./transport-link";
import type { Workspace } from "./workspace";

export type Fleet = ReturnType<typeof useFleet>;

export function useFleet({ link, threads, workspace, alerts, notices, recordDvr }: {
  link: TransportLink;
  threads: ThreadData;
  workspace: Workspace;
  alerts: AlertMemory;
  notices: Notices;
  recordDvr: ReturnType<typeof useSessionReplay>["record"];
}) {
  const { fleetRef } = link;
  const {
    setTurns, setCheckpoints, setHasMoreHistoryByThread, setHydratingThreadId, setDiffsByAgent, setLoadingDiffAgentId
  } = threads;
  const { customAppearancesRef, desktopGateNotificationsRef } = workspace;
  const { notifiedGateIdsRef, notifiedQuestionIdsRef } = alerts;
  const { showToast } = notices;
  const [fleetHosts, setFleetHosts] = useState<HostConnectionInfo[]>([]);
  const [fleetAgents, setFleetAgents] = useState<FloorAgent[]>([]);
  const [fleetProjects, setFleetProjects] = useState<StudioProjectSummary[]>([]);
  const [fleetGates, setFleetGates] = useState<ApprovalGate[]>([]);
  const [fleetQuestions, setFleetQuestions] = useState<PendingQuestionRequest[]>([]);

  // Uses the full event stream of every host and closes the sockets at the end
  useEffect(() => {
    const fm = fleetRef.current;
    if (!fm) return;
    const unsub = fm.onChange((snap) => {
      setFleetHosts(snap.hosts);
      setFleetAgents((prev) => {
        const ptyById = new Map(prev.map((a) => [a.id, a.ptyLog]));
        const appMap = customAppearancesRef.current;
        return snap.agents.map((a) => {
          const customApp = appMap[a.id] ?? appMap[makeAppearanceKey(a.repo, a.name)];
          const existingLog = ptyById.get(a.id);
          return {
            ...a,
            ...(customApp ? { appearance: customApp } : {}),
            ...(existingLog && existingLog.length > a.ptyLog.length ? { ptyLog: existingLog } : {})
          };
        });
      });
      setFleetProjects(snap.projects);
      setFleetGates(snap.gates);
      setFleetQuestions(snap.questions);
      const raw = snap.event?.raw;
      if (!raw) return;
      if (raw.type === "thread_hydrated") {
        setTurns((prev) => [...prev.filter((t) => t.agentId !== raw.agentId), ...raw.turns]);
        setCheckpoints((prev) => [...prev.filter((c) => c.agentId !== raw.agentId), ...raw.checkpoints]);
        if (typeof raw.hasMoreHistory === "boolean") {
          setHasMoreHistoryByThread((prev) => ({ ...prev, [raw.agentId]: Boolean(raw.hasMoreHistory) }));
        }
        setHydratingThreadId((cur) => (cur === raw.agentId ? null : cur));
      } else if (raw.type === "turn_added") {
        const turn = raw.turn;
        setTurns((prev) => (prev.some((t) => t.id === turn.id) ? prev : [...prev, turn]));
      } else if (raw.type === "turn_upserted") {
        const turn = raw.turn;
        setTurns((prev) => {
          const idx = prev.findIndex((t) => t.id === turn.id);
          if (idx >= 0) return prev.map((t, i) => (i === idx ? turn : t));
          return [...prev, turn];
        });
      } else if (raw.type === "pty_chunk") {
        const lines = raw.chunk.split(/\r?\n/);
        setFleetAgents((prev) =>
          prev.map((a) =>
            a.id === raw.agentId ? { ...a, ptyLog: [...a.ptyLog.slice(-140), ...lines] } : a
          )
        );
      } else if (raw.type === "diff_loaded") {
        setDiffsByAgent((prev) => ({ ...prev, [raw.diff.agentId]: raw.diff }));
        setLoadingDiffAgentId((cur) => (cur === raw.diff.agentId ? null : cur));
      } else if (raw.type === "question_updated") {
        setTurns((prev) => syncTurnsForQuestionUpdate(prev, raw.request));
        if (raw.request.status === "pending" && desktopGateNotificationsRef.current && !notifiedQuestionIdsRef.current.has(raw.request.id)) {
          rememberNotifiedId(notifiedQuestionIdsRef.current, raw.request.id);
          void sendOperatorNotification(
            `Stage Floor · Question · ${snap.event?.hostLabel ?? "Server"} · ${raw.request.agentName}`,
            raw.request.questions[0]?.question || "Waiting for your answer",
            true,
            { agentId: raw.request.agentId }
          );
        }
      } else if (raw.type === "gate_added") {
        recordDvr({
          kind: "gate",
          agentId: raw.gate.agentId,
          agentName: raw.gate.agentName,
          repo: snap.agents.find((a) => a.id === raw.gate.agentId)?.repo ?? "stage-floor",
          state: "alert",
          bubble: `$ ${raw.gate.command.slice(0, 22)}`,
          summary: `Gate raised (${snap.event?.hostLabel ?? "Mesh"}): ${raw.gate.command}`,
          tone: "warn"
        });
        if (desktopGateNotificationsRef.current && !notifiedGateIdsRef.current.has(raw.gate.id)) {
          rememberNotifiedId(notifiedGateIdsRef.current, raw.gate.id);
          void sendOperatorNotification(
            `Stage Floor · Review · ${snap.event?.hostLabel ?? "Server"} · ${raw.gate.agentName}`,
            `${raw.gate.title} — $ ${raw.gate.command}`,
            true,
            { gateId: raw.gate.id, agentId: raw.gate.agentId }
          );
        }
      } else if (raw.type === "toast") {
        showToast(raw.message);
      }
    });
    return () => {
      unsub();
      fm.disconnectAll();
    };
  }, [
    recordDvr, fleetRef, customAppearancesRef, desktopGateNotificationsRef, notifiedGateIdsRef, notifiedQuestionIdsRef, showToast,
    setTurns, setCheckpoints, setHasMoreHistoryByThread, setHydratingThreadId, setDiffsByAgent, setLoadingDiffAgentId
  ]);

  return { fleetHosts, fleetAgents, setFleetAgents, fleetProjects, fleetGates, fleetQuestions };
}
