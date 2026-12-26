/* Notifications from the operating system: which requests were announced, and the buttons on a notification. */

import { useEffect, useRef } from "react";
import { registerGateNotificationActions } from "../engine/desktop-bridge";
import type { FloorAgent } from "../transport/types";
import type { Navigation } from "./navigation";

export type AlertMemory = ReturnType<typeof useAlertMemory>;

export function useAlertMemory() {
  const notifiedGateIdsRef = useRef(new Set<string>());
  const notifiedQuestionIdsRef = useRef(new Set<string>());
  const prevAgentStatesRef = useRef(new Map<string, FloorAgent["state"]>());

  return { notifiedGateIdsRef, notifiedQuestionIdsRef, prevAgentStatesRef };
}

export function rememberNotifiedId(set: Set<string>, id: string): void {
  set.add(id);
  if (set.size > 500) {
    const oldest = set.values().next().value;
    if (oldest !== undefined) set.delete(oldest);
  }
}

type ResolveGate = (gateId: string, decision: "approved" | "denied", always?: boolean) => Promise<boolean>;

/** Approve or deny straight from an Android or desktop notification. */
export function useGateNotifications(
  { setSelectedId, setPage }: Pick<Navigation, "setSelectedId" | "setPage">,
  handleResolveGateRef: React.RefObject<ResolveGate>
): void {
  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void registerGateNotificationActions((ev) => {
      if (!ev.gateId) {
        if (ev.agentId) {
          setSelectedId(ev.agentId);
          setPage("inbox");
        }
        return;
      }
      if (ev.actionId === "approve-once") {
        void handleResolveGateRef.current(ev.gateId, "approved", false);
      } else if (ev.actionId === "deny-gate") {
        void handleResolveGateRef.current(ev.gateId, "denied", false);
      } else {
        setPage("inbox");
      }
    }).then((unsub) => {
      if (disposed) {
        unsub();
      } else {
        cleanup = unsub;
      }
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [setSelectedId, setPage, handleResolveGateRef]);
}
