import { isTauriDesktop, sendDesktopGateNotification } from "./desktop-bridge";

/**
 * Send a native OS notification on Tauri Desktop/Android (via tauri-plugin-notification)
 * or via the standard Web Notification API in browsers. Never throws if denied/unsupported.
 */
export async function sendOperatorNotification(
  title: string,
  body: string,
  enabled: boolean
): Promise<boolean> {
  if (!enabled || typeof window === "undefined") return false;
  try {
    if (isTauriDesktop()) {
      return await sendDesktopGateNotification(title, body);
    }
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(title, { body });
      return true;
    }
  } catch {
    /* ignore OS permission / headless failures */
  }
  return false;
}
