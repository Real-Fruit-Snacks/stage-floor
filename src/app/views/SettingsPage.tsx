/* The settings page. */

import { SettingsView } from "../../components/SettingsView";
import { ensureDesktopBackends, stopManagedDesktopBackends } from "../../engine/desktop-bridge";
import { applyHiveEdit } from "../../engine/startup";
import type { ViewProps } from "./types";

export function SettingsPage({ studio }: Pick<ViewProps, "studio">) {
  const { isLight, changeTheme } = studio.theme;
  const { setDestructive } = studio.dialogs;
  const { showToast } = studio.notices;
  const { settings, setSettings, setWorldId, setSoundOn, setComposerWt, providers } = studio.workspace;
  const { connStatus, activeProfile } = studio.link;
  const {
    localSettings, desktopBackends, setDesktopBackends, activeHiveUrl, hiveOnline, hiveProblem
  } = studio.services;
  const { handleSelectProfile, resetDemoWorkspace } = studio.connection;
  const { repos } = studio.model;
  const { requestHiveSync } = studio;

  return (
    <SettingsView
      settings={settings}
      localSettings={localSettings}
      repos={repos}
      providers={providers}
      isLight={isLight}
      activeProfileId={activeProfile}
      connStatus={connStatus}
      desktopBackends={desktopBackends}
      hiveOnline={hiveOnline}
      hiveProblem={hiveProblem}
      onSyncHive={requestHiveSync}
      hiveEnabled={!!activeHiveUrl}
      onConfirm={setDestructive}
      onEnsureDesktopBackends={(lan) => {
        void ensureDesktopBackends(lan).then((st) => {
          if (!st) return showToast("[x] Could not check desktop services.");
          setDesktopBackends(st);
          const state = (up: boolean) => up ? "running" : "unavailable";
          showToast(`${st.t3Running && st.hiveRunning ? "[ok]" : "[!]"} T3 Code ${state(st.t3Running)} · Hive ${state(st.hiveRunning)}`);
        });
      }}
      onStopManagedBackends={() => {
        void stopManagedDesktopBackends().then((st) => {
          if (!st) return showToast("[x] Could not stop desktop services.");
          setDesktopBackends(st);
          showToast("[ok] Stopped services started by Stage Floor.");
        });
      }}
      onUpdateSettings={(next) => {
        setSettings(applyHiveEdit(settings, next));
        setSoundOn(next.soundCuesEnabled);
        setWorldId(next.defaultWorldId);
        setComposerWt(next.defaultWorktreeIsolated);
      }}
      onToggleTheme={(nextLight) => changeTheme(nextLight ? "light" : "dark")}
      onConnectProfile={(prof) => handleSelectProfile(prof)}
      onRemoveProfile={({ id, url }) => setSettings((prev) => ({
        ...prev,
        lastConnectedUrl: prev.lastConnectedUrl === url ? undefined : prev.lastConnectedUrl,
        serverProfiles: prev.serverProfiles.filter((profile) => profile.id !== id)
      }))}
      onRequestResetWorkspace={() =>
        setDestructive({
          title: "Reset the local workspace?",
          body: "This clears local tasks, notes, agents, profiles and preferences. The studio disconnects from your servers and returns to the offline sandbox.",
          confirmLabel: "Reset workspace",
          still: null,
          onConfirm: resetDemoWorkspace
        })
      }
    />
  );
}
