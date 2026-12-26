/* Every dialog of the studio. Each one is always there, and closed until it is needed. */

import { ConnectModal, DestructiveDialog, RenameFloorModal } from "../../components/Modals";
import { RfsContextMenu } from "../../components/RfsContextMenu";
import { HQ_FLOOR_KEY } from "../../engine/suites";
import { DesignerDialog } from "./DesignerDialog";
import { NewAgentDialog } from "./NewAgentDialog";
import { StudioPalette } from "./StudioPalette";
import type { ViewProps } from "./types";
import { skipWhileClosed } from "./while-closed";

export function StudioDialogs({ studio, actions }: ViewProps) {
  const { mobileDrawerOpen } = studio.nav;
  const { destructive, setDestructive, renameFloorReq, setRenameFloorReq, ctxMenu, setCtxMenu } = studio.dialogs;
  const { repoSuites, hqDisplayName } = studio.model;
  const { saveFloorDisplayName } = actions;
  const suite = repoSuites.find(({ suiteKey }) => suiteKey === renameFloorReq?.repoKey);

  return (
    <>
      <StudioPalette studio={studio} actions={actions} />
      <NewAgentDialog studio={studio} />
      <ConnectDialog studio={studio} />
      <DesignerDialog studio={studio} />
      <DestructiveDialog request={destructive} onClose={() => setDestructive(null)} />
      <RenameFloorModal
        req={renameFloorReq}
        floor={renameFloorReq?.repoKey === HQ_FLOOR_KEY
          ? { label: "F1", repo: "Project floors", name: hqDisplayName, accent: "var(--rfs-steel-ink)" }
          : suite && { label: suite.theme.floorLabel, repo: suite.repo, name: suite.displayName, accent: suite.theme.inkVar }}
        onCancel={() => setRenameFloorReq(null)}
        onSave={saveFloorDisplayName}
      />
      {!mobileDrawerOpen && <RfsContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />}
    </>
  );
}

const ConnectDialog = skipWhileClosed(function ConnectDialog({ studio }: Pick<ViewProps, "studio">) {
  const { connectOpen, setConnectOpen } = studio.dialogs;
  const { showToast } = studio.notices;
  const { activeProfile, lastServerUrl, fleetRef } = studio.link;
  const { localSettings } = studio.services;
  const { connectLiveServer, switchToDemo, handleSelectProfile } = studio.connection;
  const { connectedHosts } = studio.model;

  return (
    <ConnectModal
      open={connectOpen}
      defaultUrl={lastServerUrl}
      profiles={localSettings.serverProfiles}
      activeProfileId={activeProfile}
      connectedHosts={connectedHosts}
      onSelectProfile={handleSelectProfile}
      onConnectAdditionalHost={(prof) => {
        void fleetRef.current?.connectHost(prof).then((ok) => {
          showToast(ok ? `[mesh] mounted ${prof.label} to Fleet Mesh` : `[!] could not reach ${prof.label}`);
        });
      }}
      onDisconnectHost={(hid) => {
        fleetRef.current?.disconnectHost(hid);
        showToast("[ok] disconnected host from Fleet Mesh");
      }}
      onClose={() => setConnectOpen(false)}
      onConnectLive={(url, token) => void connectLiveServer(url, token)}
      onUseDemo={switchToDemo}
    />
  );
}, (dialogs) => dialogs.connectOpen);
