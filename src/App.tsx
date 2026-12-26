import { StudioHeader } from "./components/StudioHeader";
import { useStudioActions } from "./app/actions/studio-actions";
import { useGateNotifications } from "./app/alerts";
import { ComposerProvider } from "./app/composer";
import type { PageId } from "./app/navigation";
import { useGlobalShortcuts } from "./app/shortcuts";
import { useStudioState } from "./app/studio-state";
import { MobileDrawer } from "./app/views/MobileDrawer";
import { MobileNav, PocketDirector } from "./app/views/MobileNav";
import { SplitLayout } from "./app/views/SplitLayout";
import { StudioDialogs } from "./app/views/StudioDialogs";
import { StudioPages } from "./app/views/StudioPages";
import { StudioSidebar } from "./app/views/StudioSidebar";
import { StudioTicker } from "./app/views/StudioTicker";
import { Toast } from "./app/views/Toast";

export default function App() {
  const studio = useStudioState();
  const actions = useStudioActions(studio);
  useGateNotifications(studio.nav, actions.handleResolveGate);
  useGlobalShortcuts(studio, actions.handleResolveGate);
  const {
    layout, setLayout, page, setPage, setActiveRepo, mobileDrawerOpen, setMobileDrawerOpen, stageMainRef
  } = studio.nav;
  const { isLight, changeTheme } = studio.theme;
  const { setPaletteOpen, setConnectOpen } = studio.dialogs;
  const { connStatus, connDetail, activeProfile, lastServerUrl } = studio.link;
  const { localSettings, hiveOnline } = studio.services;
  const { switchToDemo } = studio.connection;
  const { fleetHosts } = studio.fleet;
  const { selectedAgent } = studio.model;
  const { openWorkspaceContextMenu } = actions;

  return (
    <ComposerProvider studio={studio} actions={actions}>
      <div
        className="rfs-app-shell"
        onContextMenu={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest("input, textarea, [contenteditable='true']")) return;
          e.preventDefault();
          openWorkspaceContextMenu(e, false);
        }}
      >
        <StudioHeader
          status={connStatus}
          localSync={hiveOnline ? "Hive" : fleetHosts.some(host => host.status === "connected") ? "Fleet" : ""}
          server={localSettings.serverProfiles.find(p => p.id === activeProfile && p.id !== "demo")?.label ??
            lastServerUrl.replace(/^wss?:\/\//, "").split(/[/?#]/)[0]}
          layout={layout}
          isLight={isLight}
          drawerOpen={mobileDrawerOpen}
          drawerActive={!(["floor", "inbox", "thread", "pty", "settings"] as PageId[]).includes(page)}
          home={() => {
            setLayout("studio");
            setPage("floor");
            setActiveRepo("all");
            stageMainRef.current?.scrollTo(0, 0);
          }}
          connect={() => setConnectOpen(true)}
          commands={() => setPaletteOpen(true)}
          changeLayout={setLayout}
          toggleTheme={() => changeTheme(isLight ? "dark" : "light")}
          openDrawer={() => setMobileDrawerOpen(true)}
        />

        {/* DISCONNECTED BANNER */}
        {connStatus === "disconnected" && (
          <div className="conn-banner" role="alert">
            <div className="row">
              <span className="rfs-badge b-fail"><span className="k">[x]</span> disconnected</span>
              <span>{connDetail} — running agents stay alive in t3code.</span>
            </div>
            <div className="row">
              <button className="rfs-btn" type="button" onClick={() => setConnectOpen(true)}>Reconnect...</button>
              <button className="rfs-btn rfs-btn-outline" type="button" onClick={switchToDemo}>Offline Sandbox</button>
            </div>
          </div>
        )}

        <div className="workspace-body">
          {layout === "studio" ? (
            <>
              <StudioSidebar studio={studio} actions={actions} />
              <StudioPages studio={studio} actions={actions} />
            </>
          ) : (
            <SplitLayout studio={studio} actions={actions} />
          )}
        </div>

        <StudioTicker studio={studio} />
        {page !== "floor" && !(page === "thread" && selectedAgent.id === "ORCH-01") && <PocketDirector studio={studio} actions={actions} />}
        <MobileNav studio={studio} />
        {mobileDrawerOpen && <MobileDrawer studio={studio} actions={actions} />}
        <StudioDialogs studio={studio} actions={actions} />
        <Toast notices={studio.notices} />
      </div>
    </ComposerProvider>
  );
}
