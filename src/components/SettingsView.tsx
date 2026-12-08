import { useState } from "react";
import type {
  ConnectionStatus,
  ProviderQuota,
  ServerProfile,
  StudioSettings,
  WorldId
} from "../transport/types";
import type { DesktopBackendStatus } from "../engine/desktop-bridge";
import { getRepoSuiteTheme } from "../engine/suites";
import { extractPairingInput, probeT3Server, resolveLiveProviderId } from "../transport/t3code-adapter";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "./RfsSelect";
import { requestOperatorNotificationPermission } from "../engine/notify";
import { UiIcon } from "./NavIcon";

interface Props {
  settings: StudioSettings;
  repos: string[];
  providers: ProviderQuota[];
  isLight: boolean;
  activeProfileId?: string;
  connStatus?: ConnectionStatus;
  desktopBackends?: DesktopBackendStatus | null;
  onEnsureDesktopBackends?: (lanMode: boolean) => void;
  onStopManagedBackends?: () => void;
  hiveOnline?: boolean;
  onSyncHive?: () => void;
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
  activeProfileId,
  connStatus = "demo",
  desktopBackends,
  onEnsureDesktopBackends,
  onStopManagedBackends,
  hiveOnline = false,
  onSyncHive,
  onUpdateSettings,
  onToggleTheme,
  onConnectProfile,
  onRequestResetWorkspace
}: Props) {
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newToken, setNewToken] = useState("");
  const [probeState, setProbeState] = useState<Record<string, { status: "checking" | "up" | "down"; detail?: string }>>({});

  const addProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    const parsedCred = extractPairingInput(newToken);
    const url = (newUrl.trim() || parsedCred.derivedWsUrl || "").trim();
    if (!label || !url) return;
    const prof: ServerProfile = {
      id: `srv-${Date.now().toString(36)}`,
      label,
      url,
      ...(parsedCred.token ? { token: parsedCred.token } : {})
    };
    onUpdateSettings({
      ...settings,
      serverProfiles: [...settings.serverProfiles, prof]
    });
    setNewLabel("");
    setNewUrl("");
    setNewToken("");
  };

  const handleProbe = async (profile: ServerProfile) => {
    setProbeState((prev) => ({ ...prev, [profile.id]: { status: "checking" } }));
    const res = await probeT3Server(profile.url);
    setProbeState((prev) => ({
      ...prev,
      [profile.id]: res.reachable
        ? {
            status: "up",
            detail: res.serverVersion ? `v${res.serverVersion}` : res.requiresAuth ? "auth req" : "ready"
          }
        : { status: "down", detail: "unreachable" }
    }));
  };

  return (
    <div className="page-wrap">
      {desktopBackends?.isDesktop && (
        <section className="rfs-card" style={{ marginBottom: 14 }}>
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">DESKTOP HEADLESS BACKENDS (TAURI V2)</h2>
            <span className="rfs-badge b-ok"><span className="k">[tray]</span> Desktop native shell</span>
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
                Ensure Headless (--lan / VPN)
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
              {settings.serverProfiles.map((p) => {
                const isActive =
                  p.id === activeProfileId ||
                  (p.id !== "demo" && connStatus === "connected" && settings.lastConnectedUrl === p.url);
                const probe = probeState[p.id];
                return (
                  <div
                    key={p.id}
                    className="breaker-row"
                    style={{ borderColor: isActive ? "var(--rfs-beacon)" : undefined }}
                  >
                    <div style={{ minWidth: 0, display: "grid", gap: 3 }}>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 600, fontSize: 13 }}>{p.label}</span>
                        {isActive && (
                          <span className={`rfs-badge ${connStatus === "connected" ? "b-ok" : "b-beacon"}`} style={{ fontSize: 10, padding: "0 5px" }}>
                            <span className="k">[{connStatus === "connected" && p.id !== "demo" ? "live" : "active"}]</span>
                          </span>
                        )}
                        {p.token && (
                          <span className="rfs-badge b-steel" style={{ fontSize: 10, padding: "0 5px" }}>
                            <span className="k">[paired]</span>
                          </span>
                        )}
                        {probe && (
                          <span
                            className={`rfs-badge ${probe.status === "up" ? "b-ok" : probe.status === "down" ? "b-fail" : "b-steel"}`}
                            style={{ fontSize: 10, padding: "0 5px" }}
                          >
                            <span className="k">[{probe.status}]</span> {probe.detail ?? "..."}
                          </span>
                        )}
                      </div>
                      <div className="mono mute" style={{ fontSize: 11, wordBreak: "break-all" }}>{p.url}</div>
                    </div>
                    <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                      {p.id !== "demo" && (
                        <button
                          type="button"
                          className="rfs-btn rfs-btn-outline"
                          style={{ padding: "3px 7px", fontSize: 11 }}
                          onClick={() => void handleProbe(p)}
                        >
                          Probe
                        </button>
                      )}
                      <button
                        type="button"
                        className="rfs-btn rfs-btn-steel"
                        style={{ padding: "3px 8px", fontSize: 11 }}
                        onClick={() => onConnectProfile(p)}
                      >
                        {isActive ? "Reconnect" : "Use"}
                      </button>
                      {p.id !== "demo" && (
                        <button
                          type="button"
                          className="rfs-btn rfs-btn-outline"
                          style={{ padding: "3px 6px", fontSize: 11 }}
                          aria-label={`Remove profile ${p.label}`}
                          title={`Remove ${p.label}`}
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              serverProfiles: settings.serverProfiles.filter((x) => x.id !== p.id)
                            })
                          }
                        >
                          <UiIcon name="close" size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <form onSubmit={addProfile} style={{ display: "grid", gap: 7, paddingTop: 6, borderTop: "1px solid var(--rfs-line)" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>Add remote T3 Code / LAN / VPN host profile</span>
              <input
                className="rfs-input"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Label (e.g. [lan] Studio Workstation · 100.64.0.10)"
              />
              <input
                className="rfs-input"
                type="password"
                autoComplete="off"
                value={newToken}
                onChange={(e) => {
                  const raw = e.target.value;
                  setNewToken(raw);
                  const parsed = extractPairingInput(raw);
                  if (parsed.derivedWsUrl && !newUrl.trim()) {
                    setNewUrl(parsed.derivedWsUrl);
                  }
                }}
                placeholder="Optional pairing link (http://.../pair?token=...) or bearer token"
              />
              <div className="row">
                <input
                  className="rfs-input"
                  style={{ flex: 1 }}
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="ws://100.64.0.10:3773/ws"
                />
                <button className="rfs-btn rfs-btn-horizon" type="submit">
                  <UiIcon name="plus" size={12} />
                  <span>Save Host</span>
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
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="mono mute" style={{ fontSize: 11 }}>PER-REPO DEFAULT PROVIDER</span>
                <span className="mono mute" style={{ fontSize: 10 }}>pre-selected in + Spawn</span>
              </div>
              {repos.map((repo, idx) => {
                const theme = getRepoSuiteTheme(repo, idx);
                return (
                  <div key={repo} className="breaker-row">
                    <span className="rfs-badge" style={{ borderColor: theme.inkVar }}>
                      <span className="k" style={{ color: theme.inkVar }}>[{theme.floorLabel}]</span> {repo}
                    </span>
                    <RfsSelect
                      align="end"
                      style={{ minWidth: 156 }}
                      ariaLabel={`Default provider for ${repo}`}
                      value={resolveLiveProviderId(settings.repoDefaultProviders[repo], providers)}
                      options={providers.map((pr) => ({ value: pr.id, label: pr.name }))}
                      onChange={(val) =>
                        onUpdateSettings({
                          ...settings,
                          repoDefaultProviders: { ...settings.repoDefaultProviders, [repo]: val }
                        })
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <div className="two-col">
        {/* Audio & Notifications */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">AUDIO &amp; NOTIFICATIONS</h2>
            <span className="rfs-badge b-steel">
              <span className="k">[alerts]</span> local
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
                <div className="mute" style={{ fontSize: 11 }}>Send native OS notifications when an agent pauses on an approval gate</div>
              </div>
              <input
                type="checkbox"
                className="rfs-switch"
                aria-label="Pending approval alerts"
                checked={settings.desktopGateNotifications}
                onChange={(e) => {
                  const next = e.target.checked;
                  onUpdateSettings({ ...settings, desktopGateNotifications: next });
                  if (next) void requestOperatorNotificationPermission();
                }}
              />
            </div>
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
            <div style={{ display: "grid", gap: 5 }}>
              <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
                <span className="mono mute" style={{ fontSize: 11 }}>STAGEFLOOR-HIVE API URL</span>
                <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-steel"}`} style={{ fontSize: 10, padding: "0 5px" }}>
                  <span className="k">[{hiveOnline ? "live" : "offline"}]</span>
                </span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="rfs-input"
                  style={{ flex: 1 }}
                  aria-label="stagefloor-hive HTTP API URL"
                  value={settings.hiveUrl ?? ""}
                  onChange={(e) => onUpdateSettings({ ...settings, hiveUrl: e.target.value })}
                  placeholder="http://127.0.0.1:3774 (blank = local default)"
                />
                {onSyncHive && (
                  <button type="button" className="rfs-btn rfs-btn-outline" onClick={onSyncHive}>
                    Sync
                  </button>
                )}
              </div>
            </div>
            <p className="mute" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
              Kanban cards, Hive Memory facts &amp; project rules, spawned crew bays, routing tiers, and saved server profiles are persisted automatically to local storage (<code className="mono">stage-floor:workspace:v1</code>).
            </p>
            <div className="row" style={{ justifyContent: "space-between", paddingTop: 6, borderTop: "1px solid var(--rfs-line)" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>Zero telemetry · 100% local state</span>
              <button className="rfs-btn rfs-btn-fault" type="button" onClick={onRequestResetWorkspace}>
                Reset Local State...
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
