import type { ServerProfile, StudioSettings } from "../transport/types";
import { normalizeHiveUrl } from "../transport/hive-client.ts";

type Ports = { t3Port: number; hivePort: number };

// Only the built-in addresses follow a local launcher. Never redirect a
// saved endpoint or send a profile's pairing token to a different port.
export function localDefaults(settings: StudioSettings, ports?: Ports | null): StudioSettings {
  if (!ports) return settings;
  const valid = (port: number) => Number.isInteger(port) && port > 0 && port <= 65535;
  const { t3Port, hivePort } = ports;
  const serverProfiles = valid(t3Port) && t3Port !== 3773
    ? settings.serverProfiles.map(profile =>
      profile.id === "local" && !profile.token && profile.url === "ws://127.0.0.1:3773/ws"
        ? { ...profile, url: `ws://127.0.0.1:${t3Port}/ws`, label: `Local host · 127.0.0.1:${t3Port}` }
        : profile)
    : settings.serverProfiles;
  const hiveUrl = !settings.hiveUrl?.trim() && valid(hivePort) && hivePort !== 3774
    ? `http://127.0.0.1:${hivePort}`
    : settings.hiveUrl;
  return { ...settings, serverProfiles, hiveUrl };
}

export function reconnectEnabled(settings: StudioSettings) {
  return !settings.offlineStartup && settings.autoConnectLastServer !== false;
}

// A browser tab can be opened without launching either local service.
// Reconnect only to the chosen profile. Never fall back to another machine.
export function startupProfile(settings: StudioSettings, localSession: boolean): ServerProfile | undefined {
  if (!reconnectEnabled(settings)) return;
  if (settings.lastConnectedUrl) {
    const url = settings.lastConnectedUrl;
    if (!/^wss?:\/\//i.test(url)) return;
    return settings.serverProfiles.find(p => p.url === url) ?? { id: "custom", url, label: "Last server" };
  }
  if (localSession) return settings.serverProfiles.find(p => p.id === "local");
}

export function validHiveAddress(input?: string) {
  const value = input?.trim();
  if (!value) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
    return !!url.hostname && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

// Pause sync while the server or its token changes. A token never follows a new address.
export function applyHiveEdit(current: StudioSettings, next: StudioSettings): StudioSettings {
  if (next.hiveUrl !== current.hiveUrl) return { ...next, hiveToken: undefined, syncHive: false };
  return next.hiveToken === current.hiveToken ? next : { ...next, syncHive: false };
}

// Editing a URL must never start a request. Sync explicitly enables the
// endpoint. Existing desktop or launcher sessions can still use local Hive.
export function hiveEndpoint(settings: StudioSettings, localSession: boolean): string | null {
  if (settings.syncHive === false || !validHiveAddress(settings.hiveUrl)) return null;
  if (!settings.syncHive && (!localSession || !reconnectEnabled(settings))) return null;
  return normalizeHiveUrl(settings.hiveUrl);
}
