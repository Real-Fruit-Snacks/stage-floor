/* Model routing: providers, tiers and the Director's swarms. */

import { DirectorRoutingView } from "../../components/ProSuiteViews";
import { cliForProvider } from "../actions/request-actions";
import { newId } from "../new-id";
import type { ViewProps } from "./types";

export function RoutingPage({ studio }: Pick<ViewProps, "studio">) {
  const { setPage, setSelectedId } = studio.nav;
  const { showToast } = studio.notices;
  const { providers, setProviders, tiers, setTiers, setFacts } = studio.workspace;
  const { setAgents, modelCatalog } = studio.threads;
  const { connStatus, transportRef } = studio.link;
  const { visibleAgents, connectedHosts, repos, activeRepoTitle } = studio.model;
  const { sharedHiveUrl } = studio.services;
  const { swarmRuns, launchDirectorSwarm, stopDirectorSwarm } = studio.swarm;

  return (
    <DirectorRoutingView
      agents={visibleAgents}
      providers={providers}
      tiers={tiers}
      modelCatalog={modelCatalog}
      isLiveConnected={connStatus === "connected"}
      swarmRuns={swarmRuns}
      connectedHosts={connectedHosts}
      activeRepo={activeRepoTitle === "all" ? repos[0] || "stage-floor" : activeRepoTitle}
      onLaunchSwarm={(opts) => void launchDirectorSwarm(opts)}
      onStopSwarm={stopDirectorSwarm}
      onJumpToAgent={(aid) => {
        setSelectedId(aid);
        setPage("thread");
      }}
      onUpdateProviders={setProviders}
      onUpdateTiers={setTiers}
      onRefreshUsage={() => transportRef.current.requestUsageSummary?.()}
      onUpdateAgentModel={(agentId, providerId, modelOption, thinkingLevel) => {
        const cliForProv = cliForProvider(providerId);
        setAgents((prev) =>
          prev.map((a) =>
            a.id === agentId
              ? {
                  ...a,
                  providerId,
                  providerInstanceId: modelOption.instanceId ?? a.providerInstanceId,
                  cli: cliForProv,
                  model: modelOption.label,
                  thinkingLevel
                }
              : a
          )
        );
        if (agentId !== "ORCH-01" && agentId !== "FRONT-01") {
          void transportRef.current.updateThreadModel?.(agentId, modelOption.id, thinkingLevel, {
            providerId,
            instanceId: modelOption.instanceId,
            effortKey: modelOption.effortKey
          });
        } else {
          showToast(`[ok] ${agentId} -> ${modelOption.label} [think: ${thinkingLevel}]`);
        }
      }}
      onDispatchAll={(msg) => {
        setFacts((prev) => [
          { id: newId("f"), author: "ORCH-01", text: msg, timestamp: new Date().toTimeString().slice(0, 5), unsentTo: sharedHiveUrl },
          ...prev
        ]);
        showToast(`[orch] ${msg}`);
      }}
    />
  );
}
