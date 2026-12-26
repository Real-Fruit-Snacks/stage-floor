import type { Notices } from "../notices";
import { useStore } from "../store";

/** The short message at the edge of the screen. */
export function Toast({ notices }: { notices: Notices }) {
  const toast = useStore(notices.toast);
  if (!toast) return null;
  return (
    <div className={`rfs-toast ${toast.startsWith("[x]") ? "is-fail" : toast.startsWith("[!]") ? "is-warn" : toast.startsWith("[ok]") ? "is-ok" : "is-info"}`} role="status" aria-live="polite">
      {toast}
    </div>
  );
}
