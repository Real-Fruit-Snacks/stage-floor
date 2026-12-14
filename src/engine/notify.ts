import { isTauriDesktop, sendDesktopGateNotification } from "./desktop-bridge.ts";

/**
 * Prompt the browser/OS for notification permission when the operator enables alerts.
 * Never throws in headless, insecure-origin, or unsupported environments.
 */
export async function requestOperatorNotificationPermission(): Promise<"granted" | "denied" | "default" | "unsupported"> {
  if (typeof window === "undefined") return "unsupported";
  try {
    if (isTauriDesktop()) {
      const notif = await import("@tauri-apps/plugin-notification");
      let granted = await notif.isPermissionGranted();
      if (!granted) {
        const perm = await notif.requestPermission();
        granted = perm === "granted";
      }
      return granted ? "granted" : "denied";
    }
    if (!("Notification" in window)) return "unsupported";
    if (Notification.permission === "granted" || Notification.permission === "denied") {
      return Notification.permission;
    }
    if (typeof Notification.requestPermission === "function") {
      return await Notification.requestPermission();
    }
  } catch {
    /* ignore permission errors */
  }
  return "unsupported";
}

/**
 * Send a native OS notification on Tauri Desktop/Android (via tauri-plugin-notification)
 * or via the standard Web Notification API (with ServiceWorker fallback on Android browsers).
 * Never throws if denied/unsupported.
 */
export async function sendOperatorNotification(
  title: string,
  body: string,
  enabled: boolean,
  meta?: { gateId?: string; agentId?: string }
): Promise<boolean> {
  if (!enabled || typeof window === "undefined") return false;
  try {
    if (isTauriDesktop()) {
      return await sendDesktopGateNotification(title, body, meta);
    }
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(title, { body, icon: "./icon-192.png" });
        return true;
      } catch {
        // Mobile Chrome/Vanadium throws on direct `new Notification()`; use active SW registration if present (never hang if none)
        if (typeof navigator !== "undefined" && typeof navigator.serviceWorker?.getRegistration === "function") {
          const reg = await navigator.serviceWorker.getRegistration();
          if (typeof reg?.showNotification === "function") {
            await reg.showNotification(title, { body, icon: "./icon-192.png" });
            return true;
          }
        }
      }
    }
  } catch {
    /* ignore OS permission / headless failures */
  }
  return false;
}
