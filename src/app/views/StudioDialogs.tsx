/* Every dialog of the studio. Each one is always there, and closed until it is needed. */

import { ConnectModal, DestructiveDialog, RenameFloorModal } from "../../components/Modals";
import { RfsContextMenu } from "../../components/RfsContextMenu";
import { DesignerDialog } from "./DesignerDialog";
import { NewAgentDialog } from "./NewAgentDialog";
import { StudioPalette } from "./StudioPalette";
import type { ViewProps } from "./types";

export function StudioDialogs({ studio, actions }: ViewProps) {
  const { mobileDrawerOpen } = studio.nav;
  const {
    connectOpen, setConnectOpen, destructive, setDestructive, renameFloorReq, setRenameFloorReq, ctxMenu, setCtxMenu
  } = studio.dialogs;
  const { showToast } = studio.notices;
  const { activeProfile, lastServerUrl, fleetRef } = studio.link;
  const { localSettings } = studio.services;
  const { connectLiveServer, switchToDemo, handleSelectProfile } = studio.connection;
  const { connectedHosts } = studio.model;
  const { saveFloorDisplayName } = actions;

  return (
    <>
      <StudioPalette studio={studio} actions={actions} />
      <NewAgentDialog studio={studio} />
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
      <DesignerDialog studio={studio} />
      <DestructiveDialog request={destructive} onClose={() => setDestructive(null)} />
      <RenameFloorModal
        req={renameFloorReq}
        onCancel={() => setRenameFloorReq(null)}
        onSave={saveFloorDisplayName}
      />
      {!mobileDrawerOpen && <RfsContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />}
    </>
  );
}
