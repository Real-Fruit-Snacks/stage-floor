/* The dialog that starts an agent, on the server or in the sandbox. */

import { NewAgentModal } from "../../components/Modals";
import { makeAppearanceKey } from "../../engine/persistence";
import type { ViewProps } from "./types";
import { skipWhileClosed } from "./while-closed";

export const NewAgentDialog = skipWhileClosed(function NewAgentDialog({ studio }: Pick<ViewProps, "studio">) {
  const { activeRepo, setSelectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { newAgentOpen, setNewAgentOpen } = studio.dialogs;
  const { showToast } = studio.notices;
  const { settings, setSettings, providers, customAppearancesRef } = studio.workspace;
  const { setAgents, modelCatalog, liveProjects } = studio.threads;
  const { connStatus, transportRef } = studio.link;
  const { visibleAgents, repos, repoSuites } = studio.model;

  return (
    <NewAgentModal
      open={newAgentOpen}
      isLight={isLight}
      nextNum={visibleAgents.length + 1}
      existingAgents={visibleAgents}
      providers={providers}
      modelCatalog={modelCatalog}
      repos={connStatus === "connected" ? [...new Set(liveProjects.filter((p) => !p.archivedAt).map((p) => p.title).filter(Boolean))] : repos}
      repoChoices={
        connStatus === "connected"
          ? repoSuites.map((s) => ({
              value: s.suiteKey,
              repo: s.repo,
              label: `[${s.theme.floorLabel}] ${s.displayName}`,
              hint: s.workspaceRoot || (s.displayName !== s.repo ? s.repo : undefined)
            }))
          : undefined
      }
      floorDisplayNames={settings.floorDisplayNames}
      isLiveConnected={connStatus === "connected"}
      defaultRepo={activeRepo}
      defaultPermissionMode={settings.defaultPermissionMode}
      defaultWorktreeIsolated={settings.defaultWorktreeIsolated}
      repoDefaultProviders={settings.repoDefaultProviders}
      onBrowseFilesystem={
        connStatus === "connected" && transportRef.current.browseFilesystem
          ? (partialPath) => transportRef.current.browseFilesystem!(partialPath)
          : undefined
      }
      onClose={() => setNewAgentOpen(false)}
      onSaveCustomAppearance={(repoKey, title, app) => {
        const key = makeAppearanceKey(repoKey, title);
        const prevEntry = customAppearancesRef.current[key];
        customAppearancesRef.current = { ...customAppearancesRef.current, [key]: app };
        setSettings((prev) => ({
          ...prev,
          customAppearances: { ...(prev.customAppearances ?? {}), [key]: app }
        }));
        return () => {
          const nextMap = { ...customAppearancesRef.current };
          if (prevEntry) nextMap[key] = prevEntry;
          else delete nextMap[key];
          customAppearancesRef.current = nextMap;
          setSettings((prev) => {
            const updated = { ...(prev.customAppearances ?? {}) };
            if (prevEntry) updated[key] = prevEntry;
            else delete updated[key];
            return { ...prev, customAppearances: updated };
          });
        };
      }}
      onCreateLiveThread={async (input) => {
        if (!transportRef.current.createThread) return false;
        return transportRef.current.createThread(input);
      }}
      onCreate={(ag) => {
        setAgents((prev) => [...prev, ag]);
        setSelectedId(ag.id);
        showToast(`[ok] spawned ${ag.name} (${ag.worktree})`);
      }}
    />
  );
}, (dialogs) => dialogs.newAgentOpen);
