/* The Director's swarms: several worktrees for one brief, and a verifier once the builders are done. */

import { useCallback, useEffect, useState } from "react";
import {
  buildCreateThreadInputForWorker,
  decomposeSwarmBrief,
  reconcileSwarmRunWithAgents,
  type SwarmRun
} from "../engine/director-swarm";
import type { useSessionReplay } from "../engine/session-replay";
import { hivePinFact, hivePostHandoff } from "../transport/hive-client";
import type { StageTransport } from "../transport/types";
import type { FloorSignals } from "./floor-signals";
import type { Notices } from "./notices";
import type { StudioModel } from "./studio-model";
import type { TransportLink } from "./transport-link";
import type { Workspace } from "./workspace";
import type { ThreadData } from "./thread-data";

export type Swarm = ReturnType<typeof useSwarm>;

export function useSwarm({ link, workspace, threads, model, floor, notices, hiveOnline, recordDvr }: {
  link: TransportLink;
  workspace: Workspace;
  threads: ThreadData;
  model: StudioModel;
  floor: FloorSignals;
  notices: Notices;
  hiveOnline: boolean;
  recordDvr: ReturnType<typeof useSessionReplay>["record"];
}) {
  const { fleetRef, transportRef, getTransportForAgent } = link;
  const { settings, providers, tiers } = workspace;
  const { modelCatalog } = threads;
  const { allAgents, allProjects, connectedHosts } = model;
  const { floorRef, pulseAgentTelemetry } = floor;
  const { showToast } = notices;
  const [swarmRuns, setSwarmRuns] = useState<SwarmRun[]>([]);
  const [swarmTick, setSwarmTick] = useState(0);

  // Periodic reconciliation pulse while any Director Swarm run is active so fast builders still trigger auto-Verifier
  const hasActiveSwarmRun = swarmRuns.some((r) => r.status === "running" || r.status === "verifying");
  useEffect(() => {
    if (!hasActiveSwarmRun) return;
    const id = window.setInterval(() => setSwarmTick((t) => t + 1), 2000);
    return () => window.clearInterval(id);
  }, [hasActiveSwarmRun]);

  const launchDirectorSwarm = useCallback(
    async ({ brief, repo, autoVerify = true, hostId }: { brief: string; repo: string; autoVerify?: boolean; hostId?: string }) => {
      const cleanBrief = brief.trim();
      if (!cleanBrief) return;
      const fallbackRepo =
        allProjects.find((p) => !p.archivedAt)?.title ||
        allAgents.find((a) => a.id !== "ORCH-01")?.repo ||
        "stage-floor";
      const targetRepo = repo && repo !== "all" ? repo : fallbackRepo;
      const specs = decomposeSwarmBrief(cleanBrief, {
        repo: targetRepo,
        providers,
        tiers,
        modelCatalog,
        autoVerify
      });
      const runId = `swarm-${Date.now().toString(36)}`;
      const targetTransport: StageTransport =
        hostId && fleetRef.current?.getTransport(hostId)
          ? fleetRef.current.getTransport(hostId)!
          : transportRef.current;
      const matchedProj = allProjects.find(
        (p) =>
          !p.archivedAt &&
          (hostId ? p.hostId === hostId : !p.hostId) &&
          (p.title === targetRepo || p.id === targetRepo)
      );

      const initialWorkers = specs.map((s) => ({
        ...s,
        status: (s.deferred ? "pending" : "launching") as "pending" | "launching" | "running" | "settled" | "failed",
        launchedAt: undefined as number | undefined
      }));

      const newRun: SwarmRun = {
        id: runId,
        brief: cleanBrief,
        repo: targetRepo,
        hostId,
        hostLabel: connectedHosts.find((h) => h.id === hostId)?.label,
        createdAt: Date.now(),
        autoVerify,
        verifierSpawned: !autoVerify,
        status: "running",
        workers: initialWorkers
      };

      setSwarmRuns((prev) => [newRun, ...prev.slice(0, 9)]);
      floorRef.current?.triggerHuddle();
      floorRef.current?.sayTransient("ORCH-01", `swarm: ${specs.length} trees`, 4.2);
      pulseAgentTelemetry("ORCH-01", "subagent", `[swarm] ${specs.length} trees`, "beacon");
      recordDvr({
        kind: "swarm",
        agentId: "ORCH-01",
        agentName: "Director",
        repo: targetRepo,
        state: "typing",
        bubble: `swarm: ${specs.length} trees`,
        summary: `Director launched Autonomous Swarm (${specs.length} worktrees): ${cleanBrief}`,
        detail: specs.map((w) => `- ${w.role}: ${w.branch} (${w.model})`).join("\n"),
        tone: "beacon"
      });

      if (hiveOnline) {
        void hivePinFact({
          author: "ORCH-01",
          repo: targetRepo,
          text: `[SWARM ${runId}] ${cleanBrief} -> ${specs.map((w) => `${w.role}:${w.branch}`).join(", ")}`
        });
      }

      const immediateWorkers = specs.filter((w) => !w.deferred);
      for (const worker of immediateWorkers) {
        const input = buildCreateThreadInputForWorker(worker, {
          repo: targetRepo,
          workspaceRoot: matchedProj?.workspaceRoot,
          permissionMode: settings.defaultPermissionMode,
          hostId
        });
        const ok = targetTransport.createThread ? await targetTransport.createThread(input) : false;
        const doneTs = Date.now();
        setSwarmRuns((prev) =>
          prev.map((r) =>
            r.id !== runId
              ? r
              : {
                  ...r,
                  workers: r.workers.map((w) =>
                    w.threadId === worker.threadId
                      ? { ...w, status: ok ? "running" : "failed", ...(ok ? { launchedAt: doneTs } : {}) }
                      : w
                  )
                }
          )
        );
        if (ok && hiveOnline) {
          void hivePostHandoff({
            fromAgent: "ORCH-01",
            toAgent: worker.threadId,
            repo: targetRepo,
            kind: "brief",
            summary: `[Swarm ${worker.role}] ${cleanBrief.slice(0, 90)}`,
            body: worker.prompt
          });
        }
      }
      showToast(`[swarm] launched ${immediateWorkers.length} isolated worktree${immediateWorkers.length === 1 ? "" : "s"} on ${targetRepo}`);
    },
    [
      allProjects, allAgents, providers, tiers, modelCatalog, connectedHosts, settings.defaultPermissionMode, hiveOnline,
      pulseAgentTelemetry, recordDvr, fleetRef, transportRef, floorRef, showToast
    ]
  );

  const stopDirectorSwarm = useCallback(
    (runId: string) => {
      const target = swarmRuns.find((r) => r.id === runId);
      if (!target) return;
      for (const w of target.workers) {
        if (w.status === "running" || w.status === "launching") {
          void getTransportForAgent(w.threadId).interruptTurn(w.threadId);
        }
      }
      setSwarmRuns((prev) => prev.map((r) => (r.id === runId ? { ...r, status: "stopped" } : r)));
      showToast(`[swarm] stopped run ${runId}`);
    },
    [swarmRuns, getTransportForAgent, showToast]
  );

  // Auto-reconcile active Director Swarm runs & auto-spawn deferred Verifier when builders settle
  useEffect(() => {
    if (swarmRuns.length === 0) return;
    let changed = false;
    const toSpawn: Array<{ run: SwarmRun; worker: SwarmRun["workers"][number] }> = [];
    const nextRuns = swarmRuns.map((run) => {
      const { nextRun, shouldSpawnVerifier } = reconcileSwarmRunWithAgents(run, allAgents);
      if (nextRun !== run && JSON.stringify(nextRun) !== JSON.stringify(run)) {
        changed = true;
      }
      if (shouldSpawnVerifier) {
        toSpawn.push({ run: nextRun, worker: shouldSpawnVerifier });
      }
      return nextRun;
    });
    if (changed) {
      setSwarmRuns(nextRuns);
    }
    for (const { run, worker } of toSpawn) {
      const targetTransport: StageTransport =
        run.hostId && fleetRef.current?.getTransport(run.hostId)
          ? fleetRef.current.getTransport(run.hostId)!
          : transportRef.current;
      const matchedProj = allProjects.find(
        (p) =>
          !p.archivedAt &&
          (run.hostId ? p.hostId === run.hostId : !p.hostId) &&
          (p.title === run.repo || p.id === run.repo)
      );
      const input = buildCreateThreadInputForWorker(worker, {
        repo: run.repo,
        workspaceRoot: matchedProj?.workspaceRoot,
        permissionMode: settings.defaultPermissionMode,
        hostId: run.hostId
      });
      if (targetTransport.createThread) {
        void targetTransport.createThread(input).then((ok) => {
          setSwarmRuns((prev) =>
            prev.map((r) =>
              r.id !== run.id
                ? r
                : {
                    ...r,
                    workers: r.workers.map((w) =>
                      w.threadId === worker.threadId
                        ? { ...w, status: ok ? "running" : "failed", ...(ok ? { launchedAt: Date.now() } : {}) }
                        : w
                    )
                  }
            )
          );
          if (ok) {
            floorRef.current?.spawnTicker("ORCH-01", "[verify] spawned", "ok");
            showToast(`[swarm] builders settled -> auto-spawned Verifier (${worker.branch})`);
          }
        });
      } else {
        setSwarmRuns((prev) =>
          prev.map((r) =>
            r.id !== run.id
              ? r
              : {
                  ...r,
                  workers: r.workers.map((w) => (w.threadId === worker.threadId ? { ...w, status: "failed" } : w))
                }
          )
        );
      }
    }
  }, [allAgents, swarmRuns, swarmTick, allProjects, settings.defaultPermissionMode, fleetRef, transportRef, floorRef, showToast]);

  return { swarmRuns, launchDirectorSwarm, stopDirectorSwarm };
}
