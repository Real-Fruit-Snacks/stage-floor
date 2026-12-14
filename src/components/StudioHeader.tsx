import type { ConnectionStatus } from "../transport/types";
import { Glyph } from "./NavIcon";

interface HeaderProps {
  status: ConnectionStatus;
  server: string;
  localSync: string;
  layout: "studio" | "split";
  isLight: boolean;
  drawerOpen: boolean;
  drawerActive: boolean;
  home: () => void;
  connect: () => void;
  commands: () => void;
  changeLayout: (layout: "studio" | "split") => void;
  toggleTheme: () => void;
  openDrawer: () => void;
}

export function StudioHeader({
  status, server, localSync, layout, isLight, drawerOpen, drawerActive, home, connect, commands, changeLayout, toggleTheme, openDrawer
}: HeaderProps) {
  const themeLabel = isLight ? "Use dark theme" : "Use light theme";
  const connection = status === "connected" ? server
    : status === "connecting" ? "Connecting…" : status === "disconnected" ? "Reconnect" : localSync || "Sandbox";
  return (
    <header className="rfs-shell-header">
      <div className="topbar-inner">
        <div className="topbar-brand-row">
          <button className="studio-home" type="button" title="All project floors" aria-label="Stage Floor home" onClick={home}>
            <img src="./icon.svg" alt="" width={34} height={34} />
            <strong>Stage Floor</strong>
          </button>
          <button className="rfs-btn topbar-conn-btn" type="button" aria-haspopup="dialog"
            title="Switch or pair T3 Code server" data-status={status} onClick={connect}>
            <Glyph name="server" size={17} />
            <span className="topbar-conn-label">{connection}</span>
            <Glyph name="chevron-down" size={14} />
          </button>
        </div>
        <div className="topbar-actions-row">
          <button className="rfs-btn topbar-palette-btn" type="button" aria-haspopup="dialog"
            aria-keyshortcuts="Control+k Meta+k" title="Open command palette (Ctrl+K)"
            onClick={commands}>
            <Glyph name="search" size={17} />
            <span className="command-title">Commands</span> <kbd>Ctrl K</kbd>
          </button>
          <div className="rfs-seg mob-hide" role="group" aria-label="Workspace layout">
            <button className="rfs-seg-btn" aria-pressed={layout === "studio"} type="button" onClick={() => changeLayout("studio")}>Studio</button>
            <button className="rfs-seg-btn" aria-pressed={layout === "split"} type="button" onClick={() => changeLayout("split")}>Split</button>
          </div>
          <button className="rfs-btn topbar-theme" type="button" aria-label={themeLabel} title={themeLabel} onClick={toggleTheme}>
            <Glyph name={isLight ? "moon" : "sun"} />
          </button>
          <button className={`rfs-btn mob-only topbar-crew-btn ${drawerActive ? "is-drawer-page" : ""}`}
            type="button" aria-expanded={drawerOpen} aria-haspopup="dialog" aria-label="Crew and navigation" onClick={openDrawer}>
            <Glyph name="menu" size={20} />
          </button>
        </div>
      </div>
    </header>
  );
}
