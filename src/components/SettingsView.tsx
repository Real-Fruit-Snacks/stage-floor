import { validHiveAddress } from "../engine/startup";
import type { DestructiveRequest } from "./Modals";
import { fieldsOf } from "../app/still";
import { useState } from "react";
import type {
  ConnectionStatus,
  ProviderQuota,
  ServerProfile,
  StudioSettings,
  WorldId
} from "../transport/types";
import { hiveServiceProblem, type DesktopBackendStatus } from "../engine/desktop-bridge";
import { getRepoSuiteTheme } from "../engine/suites";
import { extractPairingInput, probeT3Server, resolveLiveProviderId } from "../transport/t3code-adapter";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "./RfsSelect";
import { requestOperatorNotificationPermission } from "../engine/notify";
import { UiIcon } from "./NavIcon";

interface Props {
  settings: StudioSettings;
  localSettings: StudioSettings;
  repos: string[];
  providers: ProviderQuota[];
  isLight: boolean;
  activeProfileId?: string;
  connStatus?: ConnectionStatus;
  desktopBackends?: DesktopBackendStatus | null;
  onEnsureDesktopBackends?: (lanMode: boolean) => void;
  onStopManagedBackends?: () => void;
  hiveOnline?: boolean;
  hiveProblem?: string | null;
  hiveEnabled: boolean;
  onConfirm: (request: DestructiveRequest) => void;
  onSyncHive?: () => void;
  onUpdateSettings: (next: StudioSettings) => void;
  onToggleTheme: (nextLight: boolean) => void;
  onConnectProfile: (profile: ServerProfile) => void;
  onRemoveProfile: (profile: ServerProfile) => void;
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
  localSettings,
  repos,
  providers,
  isLight,
  activeProfileId,
  connStatus = "demo",
  desktopBackends,
  onEnsureDesktopBackends,
  onStopManagedBackends,
  hiveOnline = false,
  hiveProblem,
  hiveEnabled,
  onConfirm,
  onSyncHive,
  onUpdateSettings,
  onToggleTheme,
  onConnectProfile,
  onRemoveProfile,
  onRequestResetWorkspace
}: Props) {
  const validHive = validHiveAddress(settings.hiveUrl);
  const serviceProblem = hiveServiceProblem(desktopBackends ?? null);
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [profileStatus, setProfileStatus] = useState("");
  const [newToken, setNewToken] = useState("");
  const [probeState, setProbeState] = useState<Record<string, { status: "checking" | "up" | "down"; detail?: string }>>({});

  const addProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    const parsedCred = extractPairingInput(newToken);
    const url = (newUrl.trim() || parsedCred.derivedWsUrl || "").trim();
    if (!label || !url) return setProfileStatus("[!] Enter a name and a server address.");
    if (!/^wss?:\/\//i.test(url) || !URL.canParse(url)) return setProfileStatus("[!] Enter a WebSocket URL starting with ws:// or wss://.");
    if (parsedCred.derivedWsUrl && url !== parsedCred.derivedWsUrl) return setProfileStatus("[!] The link and server must use the same address.");
    if (localSettings.serverProfiles.some(p => p.url === url)) return setProfileStatus("[!] This server is already in your list. Choose it to connect.");
    setProfileStatus(`[ok] Saved ${label}. Choose Use to connect.`);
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
            <h2 className="rfs-card-title">Desktop services</h2>
            <span className="rfs-badge b-ok"><span className="k">[tray]</span> System tray</span>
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
                      <span className="k">[{desktopBackends.hiveRunning ? "up" : "down"}]</span> Hive :{desktopBackends.hivePort}
                    </span>
                    <span className="mono mute" style={{ fontSize: 11 }}>{desktopBackends.hiveSource}</span>
                  </div>
                </div>
              </div>
            </div>
            {serviceProblem && <p className="t-warn" role="status" style={{ margin: 0 }}>[!] {serviceProblem.title} {serviceProblem.fix}</p>}
            <p className="mute" style={{ margin: 0 }}>Local services stay on this device. Stopping them leaves services you started separately running.</p>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="rfs-btn rfs-btn-steel" onClick={() => onEnsureDesktopBackends?.(false)}>
                Start local services
              </button>
              <button type="button" className="rfs-btn rfs-btn-outline" disabled={desktopBackends.t3Running} onClick={() => onConfirm({
                title: "Allow network access to T3 Code?",
                body: "Other devices on your network may be able to connect. Use this only on a trusted network.",
                confirmLabel: "Start on network",
                uses: null,
                onConfirm: () => onEnsureDesktopBackends?.(true)
              })}>
                Start T3 Code on network…
              </button>
              <button type="button" className="rfs-btn rfs-btn-outline" disabled={![desktopBackends.t3Source, desktopBackends.hiveSource].some(source => source.startsWith("managed"))} onClick={() => onConfirm({
                title: "Stop local services?",
                body: "This disconnects sessions using T3 Code or Hive started by Stage Floor. Save work in those sessions first.",
                confirmLabel: "Stop services",
                uses: null,
                onConfirm: () => onStopManagedBackends?.()
              })}>
                Stop services…
              </button>
            </div>
          </div>
        </section>
      )}
      <div className="two-col">
        {/* Saved Server Profiles */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Server profiles</h2>
            <span className="rfs-badge b-steel">
              <span className="k">[local]</span> This device
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gap: 6 }}>
              {localSettings.serverProfiles.map((p) => {
                const isActive =
                  (p.id === "demo" ? connStatus === "demo" && !hiveEnabled : p.id === activeProfileId && connStatus !== "demo") ||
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
                          <span className={`rfs-badge ${connStatus === "connected" ? "b-ok" : "b-beacon"}`} style={{ fontSize: 11, padding: "0 5px" }}>
                            <span className="k">[{connStatus === "connected" && p.id !== "demo" ? "live" : "active"}]</span>
                          </span>
                        )}
                        {p.token && (
                          <span className="rfs-badge b-steel" style={{ fontSize: 11, padding: "0 5px" }}>
                            <span className="k">[paired]</span>
                          </span>
                        )}
                        {probe && (
                          <span
                            className={`rfs-badge ${probe.status === "up" ? "b-ok" : probe.status === "down" ? "b-fail" : "b-steel"}`}
                            style={{ fontSize: 11, padding: "0 5px" }}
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
                        disabled={p.id === "demo" && isActive}
                        onClick={() => onConnectProfile(p)}
                      >
                        {isActive ? (p.id === "demo" ? "Selected" : "Reconnect") : "Use"}
                      </button>
                      {p.id !== "demo" && (
                        <button
                          type="button"
                          className="rfs-btn rfs-btn-outline"
                          style={{ padding: "3px 6px", fontSize: 11 }}
                          aria-label={`Remove profile ${p.label}`}
                          title={`Remove ${p.label}`}
                          onClick={() => onConfirm({
                            title: `Remove ${p.label}?`,
                            body: "This removes the profile and its saved pairing details from this device. A running session stays connected.",
                            confirmLabel: "Remove profile",
                            uses: ({ services }) =>
                              fieldsOf(services.localSettings.serverProfiles.find((x) => x.id === p.id), "label", "url"),
                            onConfirm: () => onRemoveProfile(p)
                          })}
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
              <h3 className="server-heading">Add a T3 Code server</h3>
              <label htmlFor="new-host-name">Name</label>
              <input
                className="rfs-input"
                id="new-host-name" required
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Studio workstation"
              />
              <label htmlFor="new-host-token">Pairing link or token (optional)</label>
              <input
                className="rfs-input"
                id="new-host-token"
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
                aria-describedby="profile-hint"
              />
              <small className="mute" id="profile-hint">Pairing details are stored on this device.</small>
              <label htmlFor="new-host-url">WebSocket address</label>
              <div className="row">
                <input
                  className="rfs-input"
                  id="new-host-url" required
                  style={{ flex: "1 1 210px" }}
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="ws://100.64.0.10:3773/ws"
                />
                <button className="rfs-btn rfs-btn-horizon" type="submit">
                  <UiIcon name="plus" size={12} />
                  <span>Save server</span>
                </button>
              </div>
              <span role="status" className={profileStatus.startsWith("[!]") ? "t-warn" : "t-ok"}>{profileStatus}</span>
            </form>
          </div>
        </section>

        {/* Studio Defaults & Per-Repo Models */}
        <section className="rfs-card">
          <div className="rfs-card-head">
            <h2 className="rfs-card-title">Studio defaults</h2>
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
                <div style={{ fontWeight: 600, fontSize: 13 }}>Reconnect on launch</div>
                <div className="mute" style={{ fontSize: 11 }}>Use the last T3 Code server when available. {desktopBackends?.isDesktop ? "Turn this off to keep local services from starting automatically." : "Choosing the offline sandbox pauses reconnect."}</div>
              </div>
              <input
                type="checkbox"
                className="rfs-switch"
                aria-label="Auto-connect saved server on launch"
                checked={settings.autoConnectLastServer !== false && !settings.offlineStartup}
                onChange={(e) => onUpdateSettings({ ...settings, autoConnectLastServer: e.target.checked, offlineStartup: !e.target.checked })}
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
                <span className="mono mute" style={{ fontSize: 11 }}>pre-selected in + Spawn</span>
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
            <h2 className="rfs-card-title">Sound and notifications</h2>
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
            <h2 className="rfs-card-title">Storage and sync</h2>
            <span className="rfs-badge b-ok">
              <span className="k">[ok]</span> auto-saved
            </span>
          </div>
          <div className="rfs-card-body" style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gap: 5 }}>
              <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
                <label htmlFor="hive-api-url">Hive server address</label>
                <span className={`rfs-badge ${hiveOnline ? "b-ok" : "b-steel"}`} style={{ fontSize: 11, padding: "0 5px" }}>
                  <span className="k">[{hiveOnline ? "live" : "offline"}]</span>
                </span>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <input
                  className="rfs-input"
                  style={{ flex: "1 1 190px", minWidth: 0 }}
                  id="hive-api-url"
                  aria-describedby="hive-address-hint"
                  aria-invalid={!validHive}
                  autoCapitalize="none" autoComplete="off" spellCheck={false}
                  aria-label="Hive server address"
                  value={settings.hiveUrl ?? ""}
                  onChange={(e) => onUpdateSettings({ ...settings, hiveUrl: e.target.value })}
                  placeholder={localSettings.hiveUrl || "http://127.0.0.1:3774"}
                />
                {hiveEnabled && <button type="button" className="rfs-btn" onClick={() => onUpdateSettings({ ...settings, syncHive: false })}>Disconnect</button>}
                {onSyncHive && (
                  <button type="button" className="rfs-btn rfs-btn-outline" disabled={!validHive} onClick={onSyncHive}>
                    Sync
                  </button>
                )}
              </div>
              <span id="hive-address-hint" className={validHive ? "mute" : "t-warn"}>
                {validHive
                  ? `Sync keeps tasks and notes up to date. Leave this blank for local Hive on port ${desktopBackends?.isDesktop ? desktopBackends.hivePort : 3774}.`
                  : "[!] Enter an HTTP or HTTPS address without a login, query or fragment."}
              </span>
              {hiveProblem && <span className="t-warn" role="status" style={{ overflowWrap: "anywhere" }}>[!] {hiveProblem}</span>}
              <label htmlFor="hive-token">Hive token (optional)</label>
              <input
                className="rfs-input"
                id="hive-token"
                type="password"
                autoComplete="off"
                aria-describedby="hive-token-hint"
                value={settings.hiveToken ?? ""}
                onChange={(e) => onUpdateSettings({ ...settings, hiveToken: e.target.value || undefined })}
              />
              <span id="hive-token-hint" className="mute">
                A Hive on another device needs one. It is stored on this device and cleared when you change the address.
              </span>
            </div>
            <p className="mute" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              This device keeps your tasks, notes, model choices and server profiles. A reset clears the local workspace. Data stored on your servers stays there.
            </p>
            <div className="row" style={{ justifyContent: "space-between", paddingTop: 6, borderTop: "1px solid var(--rfs-line)" }}>
              <span className="mono mute" style={{ fontSize: 11 }}>Local workspace</span>
              <button className="rfs-btn rfs-btn-fault" type="button" onClick={onRequestResetWorkspace}>
                Reset workspace…
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
