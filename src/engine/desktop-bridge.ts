export interface DesktopBackendStatus {
  isDesktop: boolean;
  t3Running: boolean;
  t3Source: string;
  t3Port: number;
  hiveRunning: boolean;
  hiveSource: string;
  hivePort: number;
}

export function isTauriDesktop(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getDesktopBackendStatus(): Promise<DesktopBackendStatus | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<DesktopBackendStatus>("get_desktop_backend_status");
  } catch {
    return null;
  }
}

export async function ensureDesktopBackends(lanMode = false): Promise<DesktopBackendStatus | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<DesktopBackendStatus>("ensure_headless_backends", { lanMode });
  } catch {
    return null;
  }
}

export async function stopManagedDesktopBackends(): Promise<DesktopBackendStatus | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<DesktopBackendStatus>("stop_managed_backends");
  } catch {
    return null;
  }
}

export async function listenDesktopEvents(handlers: {
  onOpenCapture: () => void;
  onBackendsUpdated: (status: DesktopBackendStatus) => void;
}): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import("@tauri-apps/api/event");
    const u1 = await listen("stagefloor://open-capture", () => handlers.onOpenCapture());
    const u2 = await listen<DesktopBackendStatus>("stagefloor://backends-updated", (ev) => {
      if (ev.payload) handlers.onBackendsUpdated(ev.payload);
    });
    return () => {
      u1();
      u2();
    };
  } catch {
    return () => {};
  }
}

export async function sendDesktopGateNotification(title: string, body: string): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const notif = await import("@tauri-apps/plugin-notification");
    let granted = await notif.isPermissionGranted();
    if (!granted) {
      const perm = await notif.requestPermission();
      granted = perm === "granted";
    }
    if (!granted) return false;
    notif.sendNotification({ title, body });
    return true;
  } catch {
    return false;
  }
}
