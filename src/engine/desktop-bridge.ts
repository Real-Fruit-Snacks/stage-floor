export interface DesktopBackendStatus {
  isDesktop: boolean;
  t3Running: boolean;
  t3Source: string;
  t3Port: number;
  hiveRunning: boolean;
  hiveSource: string;
  hivePort: number;
}

/** Explains why the desktop app has no Hive and what to do. Returns null when there is nothing to add. */
export function hiveServiceProblem(status: DesktopBackendStatus | null): { title: string; fix: string } | null {
  if (!status?.isDesktop || status.hiveRunning) return null;
  if (status.hiveSource === "needs-token") {
    return {
      title: "Hive needs a token.",
      fix: "STAGEFLOOR_HIVE_HOST opens it to the network. Set STAGEFLOOR_HIVE_TOKEN as well, then restart Stage Floor and enter the same token below."
    };
  }
  if (status.hiveSource === "port-in-use") {
    return {
      title: `Something other than Hive answers on port ${status.hivePort}.`,
      fix: "Close that program, or set STAGEFLOOR_HIVE_PORT to a free port and restart Stage Floor."
    };
  }
  if (status.hiveSource === "not-answering") {
    return {
      title: `The program on port ${status.hivePort} does not answer.`,
      fix: "Choose Start local services to check again. If it is not Hive, close it or set STAGEFLOOR_HIVE_PORT to a free port."
    };
  }
  if (status.hiveSource === "exited") {
    return { title: "Hive stopped unexpectedly.", fix: "Choose Start local services to try again." };
  }
  if (status.hiveSource === "managed-starting") {
    return { title: "Hive is still starting.", fix: "Choose Start local services to check again." };
  }
  return null;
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
  onBackendsUpdated: (status: DesktopBackendStatus) => void;
}): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  try {
    const { listen } = await import("@tauri-apps/api/event");
    const u = await listen<DesktopBackendStatus>("stagefloor://backends-updated", (ev) => {
      if (ev.payload) handlers.onBackendsUpdated(ev.payload);
    });
    return () => {
      u();
    };
  } catch {
    return () => {};
  }
}

export interface GateNotificationActionEvent {
  actionId: string;
  gateId?: string;
  agentId?: string;
}

const GATE_CHANNEL_ID = "stagefloor-gates";
const GATE_ACTION_TYPE_ID = "stagefloor-gate-actions";
let gateNotificationActionsReady = false;

export async function registerGateNotificationActions(
  onAction: (ev: GateNotificationActionEvent) => void
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  let disposed = false;
  let activeListener: { unregister: () => Promise<void> } | null = null;
  try {
    const notif = await import("@tauri-apps/plugin-notification");
    if (disposed) return () => {};
    if (!gateNotificationActionsReady) {
      try {
        await notif.createChannel({
          id: GATE_CHANNEL_ID,
          name: "Approval Gates",
          description: "Actionable agent command approval notifications",
          importance: notif.Importance.High,
          visibility: notif.Visibility.Private,
          vibration: true,
          lights: true
        });
      } catch {
        /* desktop platforms may not implement Android channels */
      }
      try {
        await notif.registerActionTypes([
          {
            id: GATE_ACTION_TYPE_ID,
            actions: [
              { id: "approve-once", title: "Approve", foreground: false },
              { id: "deny-gate", title: "Deny", destructive: true, foreground: false }
            ]
          }
        ]);
      } catch {
        /* ignore if unsupported */
      }
      gateNotificationActionsReady = true;
    }
    if (disposed) return () => {};
    const listener = await notif.onAction((performed) => {
      if (disposed) return;
      const extra = (performed.notification?.extra ?? {}) as Record<string, unknown>;
      onAction({
        actionId: performed.actionId,
        gateId: typeof extra.gateId === "string" ? extra.gateId : undefined,
        agentId: typeof extra.agentId === "string" ? extra.agentId : undefined
      });
    });
    if (disposed) {
      void listener.unregister();
      return () => {};
    }
    activeListener = listener;
    return () => {
      disposed = true;
      void activeListener?.unregister();
      activeListener = null;
    };
  } catch {
    return () => {
      disposed = true;
    };
  }
}

export async function sendDesktopGateNotification(
  title: string,
  body: string,
  meta?: { gateId?: string; agentId?: string }
): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const notif = await import("@tauri-apps/plugin-notification");
    let granted = await notif.isPermissionGranted();
    if (!granted) {
      const perm = await notif.requestPermission();
      granted = perm === "granted";
    }
    if (!granted) return false;
    notif.sendNotification({
      title,
      body,
      ...(/Android/i.test(navigator.userAgent) ? { icon: "ic_studio", iconColor: "#F06E2B" } : {}),
      channelId: GATE_CHANNEL_ID,
      actionTypeId: meta?.gateId ? GATE_ACTION_TYPE_ID : undefined,
      extra: meta?.gateId ? { gateId: meta.gateId, agentId: meta.agentId } : undefined
    });
    return true;
  } catch {
    return false;
  }
}

/** Open an `http(s)://` URL in the user's default system browser on Tauri desktop, or a new tab on Web. */
export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  let safeUrl: string;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    safeUrl = u.toString();
  } catch {
    return false;
  }
  if (isTauriDesktop()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_external_url", { url: safeUrl });
      return true;
    } catch {
      /* fall through to browser open */
    }
  }
  if (typeof window !== "undefined") {
    window.open(safeUrl, "_blank", "noopener,noreferrer");
    return true;
  }
  return false;
}
