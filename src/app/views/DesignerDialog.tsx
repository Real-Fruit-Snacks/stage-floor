/* The designer: how the crew looks, and how the floor is laid out. */

import { StudioDesignerModal } from "../../components/StudioDesignerModal";
import { makeAppearanceKey } from "../../engine/persistence";
import { INITIAL_AGENTS } from "../../transport/mock-adapter";
import type { AgentAppearance, FloorLayoutOverride, SkyMode } from "../../transport/types";
import type { ViewProps } from "./types";
import { skipWhileClosed } from "./while-closed";

export const DesignerDialog = skipWhileClosed(function DesignerDialog({ studio }: Pick<ViewProps, "studio">) {
  const { selectedId } = studio.nav;
  const { isLight } = studio.theme;
  const { designerOpen, setDesignerOpen, setDestructive } = studio.dialogs;
  const { showToast } = studio.notices;
  const { settings, setSettings, worldId, setWorldId, customAppearancesRef } = studio.workspace;
  const { setAgents } = studio.threads;
  const { setFleetAgents } = studio.fleet;
  const { allAgents, visibleAgents, activeLayoutKey, activeFloorLayout } = studio.model;

  return (
    <StudioDesignerModal
      onConfirm={setDestructive}
      open={designerOpen}
      isLight={isLight}
      agents={visibleAgents}
      activeRepo={activeLayoutKey}
      initialAgentId={selectedId}
      skyMode={settings.skyMode ?? worldId}
      currentLayout={activeFloorLayout}
      onSaveAppearance={(aid: string, appearance: AgentAppearance) => {
        const ag = allAgents.find((a) => a.id === aid);
        const nameKey = ag ? makeAppearanceKey(ag.repo, ag.name) : null;
        const nextMap = {
          ...customAppearancesRef.current,
          [aid]: appearance,
          ...(nameKey ? { [nameKey]: appearance } : {})
        };
        customAppearancesRef.current = nextMap;
        setSettings((prev) => ({
          ...prev,
          customAppearances: {
            ...(prev.customAppearances ?? {}),
            [aid]: appearance,
            ...(nameKey ? { [nameKey]: appearance } : {})
          }
        }));
        setAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance } : a)));
        setFleetAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance } : a)));
        showToast("[ok] saved custom crew wardrobe");
      }}
      onResetAppearance={(aid: string) => {
        const ag = allAgents.find((a) => a.id === aid);
        const nameKey = ag ? makeAppearanceKey(ag.repo, ag.name) : null;
        const nextMap = { ...customAppearancesRef.current };
        delete nextMap[aid];
        if (nameKey) delete nextMap[nameKey];
        customAppearancesRef.current = nextMap;
        setSettings((prev) => {
          const copy = { ...(prev.customAppearances ?? {}) };
          delete copy[aid];
          if (nameKey) delete copy[nameKey];
          return { ...prev, customAppearances: copy };
        });
        const base =
          INITIAL_AGENTS.find((a) => a.id === aid) ??
          INITIAL_AGENTS[((ag?.num ?? 1) % Math.max(1, INITIAL_AGENTS.length - 1)) + 1] ??
          INITIAL_AGENTS[0];
        if (base) {
          setAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance: base.appearance } : a)));
          setFleetAgents((prev) => prev.map((a) => (a.id === aid ? { ...a, appearance: base.appearance } : a)));
        }
        showToast("[ok] reset crew wardrobe");
        return base?.appearance;
      }}
      onSaveFloorLayout={(repoKey: string, nextLayout: FloorLayoutOverride | null) => {
        setSettings((prev) => {
          const copy = { ...(prev.floorLayouts ?? {}) };
          if (!nextLayout) delete copy[repoKey];
          else copy[repoKey] = nextLayout;
          return { ...prev, floorLayouts: copy };
        });
        showToast(nextLayout ? `[ok] saved floor layout for ${repoKey}` : `[ok] reset floor layout for ${repoKey}`);
      }}
      onChangeSkyMode={(mode: SkyMode) => {
        setSettings((prev) => ({ ...prev, skyMode: mode }));
        if (mode !== "auto") setWorldId(mode);
        showToast(mode === "auto" ? "[ok] sky clock -> Auto (real-time local hour)" : `[ok] sky world -> ${mode}`);
      }}
      onClose={() => setDesignerOpen(false)}
    />
  );
}, (dialogs) => dialogs.designerOpen);
