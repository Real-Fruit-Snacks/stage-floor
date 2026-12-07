import { useState } from "react";
import type {
  ProviderQuota,
  ServerProfile,
  StudioSettings,
  WorldId
} from "../transport/types";
import type { DesktopBackendStatus } from "../engine/desktop-bridge";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "./RfsSelect";

interface Props {
  settings: StudioSettings;
  repos: string[];
  providers: ProviderQuota[];
  isLight: boolean;
  desktopBackends?: DesktopBackendStatus | null;
  onEnsureDesktopBackends?: (lanMode: boolean) => void;
  onStopManagedBackends?: () => void;
  onUpdateSettings: (next: StudioSettings) => void;
  onToggleTheme: (nextLight: boolean) => void;
  onConnectProfile: (profile: ServerProfile) => void;
  onRequestResetWorkspace: () => void;
}

const WORLD_OPTS: Array<{ id: WorldId; name: string }> = [
  { id: "studio", name: "Cyclorama Studio" },
  { id: "bridge", name: "Starbridge Deck" },
  { id: "bunker", name: "Broadcast Control" },
  { id: "loft", name: "Alabaster Loft" }
];

export function SettingsView({
  settings,
  repos,
  providers,
  isLight,
  desktopBackends,
  onEnsureDesktopBackends,
  onStopManagedBackends,
  onUpdateSettings,
  onToggleTheme,
  onConnectProfile,
  onRequestResetWorkspace
}: Props) {
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("ws://127.0.0.1:3773/ws");

  const addProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    const url = newUrl.trim();
    if (!label || !url) return;
    const prof: ServerProfile = {
      id: `srv-${Date.now().toString(36)}`,
      label,
      url
    };
    onUpdateSettings({
      ...settings,
      serverProfiles: [...settings.serverProfiles, prof]
    });
    setNewLabel("");
    setNewUrl("ws://");
  };

  return (
    <div className="page-wrap">
      {desktopBackends?.isDesktop && (
        <section className="rfs-card" style={{ marginBottom: 14 }}>
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">DESKTOP HEADLESS BACKENDS (TAURI V2)</h2>
            <span className="rfs-badge b-ok"><span className="k">[tray]</span> Windows native shell</span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div className="two-col">
              <div className="breaker-row">
                <div>
                  <div className="row" style={{ gap: 6 }}>
                    <span className={`rfs-badge ${desktopBackends.t3Running ? "b-ok" : "b-warn"}`}>
                      <span className="k">[{desktopBackends.t3Running ? "up" : "down"}]</span> T3 Code :{desktopBackends.t3Port}
                    </span>
                    <span className="mono mute" style={{ fontSize: 11 }}>{desktopBackends.t3Source}</span>
                  </div>
                </div>
              </div>
              <div className="breaker-row">
                <div>
                  <div className="row" style={{ gap: 6 }}>
                    <span className={`rfs-badge ${desktopBackends.hiveRunning ? "b-ok" : "b-warn"}`}>
                      <span className="k">[{desktopBackends.hiveRunning ? "up" : "down"}]</span> stagefloor-hive :{desktopBackends.hivePort}
                    </span>
                    <span className="mono mute" style={{ fontSize: 11 }}>{desktopBackends.hiveSource}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="rfs-btn rfs-btn-steel" onClick={() => onEnsureDesktopBackends?.(false)}>
                Ensure Headless (Loopback)
              </button>
              <button type="button" className="rfs-btn rfs-btn-outline" onClick={() => onEnsureDesktopBackends?.(true)}>
                Ensure Headless (--lan / NetBird)
              </button>
              <button type="button" className="rfs-btn rfs-btn-outline" onClick={() => onStopManagedBackends?.()}>
                Stop Managed Children
              </button>
            </div>
          </div>
        </section>
      )}
      <div className="two-col">
        {/* Saved Server Profiles */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">SERVER PROFILES (/WS)</h2>
            <span className="rfs-badge b-steel">
              <span className="k">[persisted]</span> localStorage
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gap: 6 }}>
              {settings.serverProfiles.map((p) => (
                <div key={p.id} className="breaker-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{p.label}</div>
                    <div className="mono mute" style={{ fontSize: 11, wordBreak: "break-all" }}>{p.url}</div>
                  </div>
                  <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-steel"
                      style={{ padding: "3px 8px", fontSize: 11 }}
                      onClick={() => onConnectProfile(p)}
                    >
                      Use
                    </button>
                    {p.id !== "demo" && (
                      <button
                        type="button"
                        className="rfs-btn rfs-btn-outline"
                        style={{ padding: "3px 7px", fontSize: 11 }}
                        aria-label={`Remove profile ${p.label}`}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            serverProfiles: settings.serverProfiles.filter((x) => x.id !== p.id)
                          })
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={addProfile} style={{ display: "grid", gap: 7, paddingTop: 6, borderTop: "1px solid var(--rfs-line)" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>Add remote t3code / NetBird host profile</span>
              <input
                className="rfs-input"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Label (e.g. [net] Lab Pi · 10.10.14.9)"
              />
              <div className="row">
                <input
                  className="rfs-input"
                  style={{ flex: 1 }}
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="ws://10.10.14.9:3773/ws"
                />
                <button className="rfs-btn rfs-btn-horizon" type="submit">
                  + Save Host
                </button>
              </div>
            </form>
          </div>
        </section>

        {/* Studio Defaults & Per-Repo Models */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">STUDIO DEFAULTS &amp; REPO MODELS</h2>
            <span className="rfs-badge b-steel">
              <span className="k">[studio]</span> local preferences
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 12 }}>
            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Surface Theme</div>
                <div className="mute" style={{ fontSize: 11 }}>LX 263 Dark default or LX 512 Alabaster Light</div>
              </div>
              <div className="rfs-seg" role="group" aria-label="Surface theme">
                <button type="button" className="rfs-seg-btn" aria-pressed={!isLight} onClick={() => onToggleTheme(false)}>
                  LX 263 Dark
                </button>
                <button type="button" className="rfs-seg-btn" aria-pressed={isLight} onClick={() => onToggleTheme(true)}>
                  LX 512 Light
                </button>
              </div>
            </div>

            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Studio World Theme</div>
                <div className="mute" style={{ fontSize: 11 }}>Floor art style — applies immediately and on startup</div>
              </div>
              <RfsSelect
                align="end"
                style={{ minWidth: 168 }}
                ariaLabel="Studio World Theme"
                value={settings.defaultWorldId}
                options={WORLD_OPTS.map((w) => ({ value: w.id, label: w.name }))}
                onChange={(val) => onUpdateSettings({ ...settings, defaultWorldId: val })}
              />
            </div>

            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Default Agent Supervision</div>
                <div className="mute" style={{ fontSize: 11 }}>Hands-off runs autonomously in worktrees; escalates only if blocked</div>
              </div>
              <RfsSelect
                align="end"
                style={{ minWidth: 184 }}
                ariaLabel="Default agent supervision mode"
                value={settings.defaultPermissionMode}
                options={PERMISSION_MODE_OPTIONS}
                onChange={(val) =>
                  onUpdateSettings({ ...settings, defaultPermissionMode: val, supervisionDefaultV2: true })
                }
              />
            </div>

            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Auto-Connect Saved Server on Launch</div>
                <div className="mute" style={{ fontSize: 11 }}>Silently reconnects to your last paired T3 Code host when reachable</div>
              </div>
              <input
                type="checkbox"
                className="rfs-switch"
                aria-label="Auto-connect saved server on launch"
                checked={settings.autoConnectLastServer !== false}
                onChange={(e) => onUpdateSettings({ ...settings, autoConnectLastServer: e.target.checked })}
              />
            </div>

            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Isolate Git Worktrees by Default</div>
                <div className="mute" style={{ fontSize: 11 }}>Each turn targets a clean wt/* branch</div>
              </div>
              <input
                type="checkbox"
                className="rfs-switch"
                aria-label="Isolate git worktrees by default"
                checked={settings.defaultWorktreeIsolated}
                onChange={(e) => onUpdateSettings({ ...settings, defaultWorktreeIsolated: e.target.checked })}
              />
            </div>

            <div style={{ display: "grid", gap: 6, paddingTop: 6, borderTop: "1px solid var(--rfs-line)" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>PER-REPO DEFAULT PROVIDER</span>
              {repos.map((repo) => (
                <div key={repo} className="breaker-row">
                  <span className="mono" style={{ fontSize: 12 }}>{repo}</span>
                  <RfsSelect
                    align="end"
                    style={{ minWidth: 156 }}
                    ariaLabel={`Default provider for ${repo}`}
                    value={settings.repoDefaultProviders[repo] ?? "claude"}
                    options={providers.map((pr) => ({ value: pr.id, label: pr.name }))}
                    onChange={(val) =>
                      onUpdateSettings({
                        ...settings,
                        repoDefaultProviders: { ...settings.repoDefaultProviders, [repo]: val }
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <div className="two-col">
        {/* Audio, Notifications & Local Whisper */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">AUDIO, ALERTS &amp; LOCAL CAPTURE</h2>
            <span className="rfs-badge b-steel">
              <span className="k">[local]</span> whisper.cpp
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Studio Sound Cues</div>
                <div className="mute" style={{ fontSize: 11 }}>Subtle Web Audio tones on bay clicks &amp; gate approvals</div>
              </div>
              <input
                type="checkbox"
                className="rfs-switch"
                aria-label="Studio sound cues"
                checked={settings.soundCuesEnabled}
                onChange={(e) => onUpdateSettings({ ...settings, soundCuesEnabled: e.target.checked })}
              />
            </div>
            <div className="breaker-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Pending Approval Alerts</div>
                <div className="mute" style={{ fontSize: 11 }}>Highlight blocked bays across repo suites and tray</div>
              </div>
              <input
                type="checkbox"
                className="rfs-switch"
                aria-label="Pending approval alerts"
                checked={settings.desktopGateNotifications}
                onChange={(e) => onUpdateSettings({ ...settings, desktopGateNotifications: e.target.checked })}
              />
            </div>
            <label style={{ display: "grid", gap: 5 }}>
              <span className="mono mute" style={{ fontSize: 11 }}>LOCAL WHISPER MODEL PATH (PHASE 3 TAURI CAPTURE)</span>
              <input
                className="rfs-input"
                value={settings.whisperModelPath}
                onChange={(e) => onUpdateSettings({ ...settings, whisperModelPath: e.target.value })}
                placeholder="~/.local/share/whisper/ggml-base.en.bin"
              />
            </label>
          </div>
        </section>

        {/* Local Persistence & Reset */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">LOCAL PERSISTENCE &amp; RESET</h2>
            <span className="rfs-badge b-ok">
              <span className="k">[ok]</span> auto-saved
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <p className="mute" style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
              Kanban cards, pinned Hive Memory facts, spawned crew bays, provider soft-cap settings, MCP toggles, and saved server profiles are persisted automatically to browser storage (<code className="mono">stage-floor:workspace:v1</code>).
            </p>
            <div className="row" style={{ justifyContent: "space-between", paddingTop: 6, borderTop: "1px solid var(--rfs-line)" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>Zero telemetry · 100% local state</span>
              <button className="rfs-btn rfs-btn-fault" type="button" onClick={onRequestResetWorkspace}>
                Reset Demo State...
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
