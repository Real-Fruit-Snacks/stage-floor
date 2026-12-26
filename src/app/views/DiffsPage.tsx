/* The Git page of the selected agent. */

import { DiffViewer } from "../../components/ThreadAndDiffViews";
import { fieldsOf } from "../still";
import type { ViewProps } from "./types";

export function DiffsPage({ studio }: Pick<ViewProps, "studio">) {
  const { setDestructive } = studio.dialogs;
  const { showToast } = studio.notices;
  const {
    setAgents, diffsByAgent, loadingDiffAgentId, setLoadingDiffAgentId, vcsStatusByAgent, vcsBranchesByAgent
  } = studio.threads;
  const { getTransportForAgent } = studio.link;
  const { selectedAgent, selectedAgentLive, repos } = studio.model;
  const { fetchVcsForAgent } = studio.inspection;

  return (
    <DiffViewer
      agent={selectedAgent}
      repoIndex={Math.max(0, repos.indexOf(selectedAgent.repo))}
      liveDiff={diffsByAgent[selectedAgent.id]}
      isLiveConnected={selectedAgentLive}
      isLoading={loadingDiffAgentId === selectedAgent.id}
      vcsStatus={vcsStatusByAgent[selectedAgent.id] ?? null}
      vcsBranches={vcsBranchesByAgent[selectedAgent.id] ?? []}
      onRefresh={() => {
        if (selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01") {
          if (selectedAgentLive) {
            setLoadingDiffAgentId(selectedAgent.id);
            getTransportForAgent(selectedAgent.id).requestDiffPreview?.(selectedAgent.id);
          }
          void fetchVcsForAgent(selectedAgent.id);
        }
      }}
      onSwitchBranch={
        selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01" && getTransportForAgent(selectedAgent.id).switchVcsBranch
          ? async (refName) => {
              const ok = await getTransportForAgent(selectedAgent.id).switchVcsBranch!(selectedAgent.id, refName);
              if (ok) {
                setAgents((prev) => prev.map((a) => (a.id === selectedAgent.id ? { ...a, worktree: refName } : a)));
                void fetchVcsForAgent(selectedAgent.id);
              }
              return ok;
            }
          : undefined
      }
      onCreateBranch={
        selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01" && getTransportForAgent(selectedAgent.id).createVcsBranch
          ? async (refName) => {
              const ok = await getTransportForAgent(selectedAgent.id).createVcsBranch!(selectedAgent.id, refName);
              if (ok) {
                setAgents((prev) => prev.map((a) => (a.id === selectedAgent.id ? { ...a, worktree: refName } : a)));
                void fetchVcsForAgent(selectedAgent.id);
              }
              return ok;
            }
          : undefined
      }
      onPullBranch={
        selectedAgent.id !== "ORCH-01" && selectedAgent.id !== "FRONT-01" && getTransportForAgent(selectedAgent.id).pullVcsBranch
          ? async () => {
              const ok = await getTransportForAgent(selectedAgent.id).pullVcsBranch!(selectedAgent.id);
              if (ok) void fetchVcsForAgent(selectedAgent.id);
              return ok;
            }
          : undefined
      }
      onCommitPush={
        selectedAgentLive
          ? () => void getTransportForAgent(selectedAgent.id).runGitAction?.(selectedAgent.id, "commit_push")
          : undefined
      }
      onOpenPr={
        selectedAgentLive
          ? () => void getTransportForAgent(selectedAgent.id).runGitAction?.(selectedAgent.id, "commit_push_pr")
          : undefined
      }
      onToast={showToast}
      onRequestDropWorktree={() =>
        setDestructive({
          title: `DROP WORKTREE ${selectedAgent.worktree}?`,
          body: `Permanently removes ${selectedAgent.cwd ?? "the isolated worktree directory"} for ${selectedAgent.name}. This cannot be undone.`,
          confirmLabel: "Drop Worktree",
          uses: ({ model }) => {
            const now = model.allAgents.find((a) => a.id === selectedAgent.id);
            const project = model.allProjects.find((p) => p.id === selectedAgent.projectId);
            return [
              ...fieldsOf(now, "name", "worktree", "cwd", "projectId"), project?.workspaceRoot, model.isAgentLive(now)
            ];
          },
          onConfirm: () => {
            const tr = getTransportForAgent(selectedAgent.id);
            if (selectedAgentLive && tr.removeWorktree) {
              void tr.removeWorktree(selectedAgent.id);
            } else {
              showToast(`[ok] dropped worktree ${selectedAgent.worktree}`);
            }
          }
        })
      }
    />
  );
}
