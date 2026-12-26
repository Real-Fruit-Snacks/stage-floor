/* The bottom bar on a phone, and the Director's quick command bar above it. */

import { useLayoutEffect, useRef } from "react";
import { NavIcon } from "../../components/NavIcon";
import { PocketDirectorBar } from "../../components/PocketTriageDeck";
import type { PageId } from "../navigation";
import type { ViewProps } from "./types";

export function MobileNav({ studio }: Pick<ViewProps, "studio">) {
  const { setLayout, page, setPage } = studio.nav;
  const { pendingCount } = studio.model;
  const mobileNavRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav) return;
    // A browser minimum font can enlarge text without changing the media query.
    const labels = Array.from(nav.querySelectorAll<HTMLElement>(".mobile-label"));
    const fit = () => {
      const tight = labels.some(label => label.scrollWidth + 6 > label.parentElement!.clientWidth);
      nav.toggleAttribute("data-compact", tight);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(nav);
    document.fonts.addEventListener("loadingdone", fit);
    fit();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, []);

  return (
    <nav className="mobile-nav" ref={mobileNavRef} aria-label="Mobile navigation">
      {(
        [
          ["floor", "Floor"],
          ["inbox", "Inbox"],
          ["thread", "Thread"],
          ["pty", "Terminal"],
          ["settings", "Settings"]
        ] as Array<[PageId, string]>
      ).map(([pid, lbl]) => (
        <button
          key={pid}
          type="button"
          aria-current={page === pid ? "page" : undefined}
          title={lbl}
          onClick={() => {
            setLayout("studio");
            setPage(pid);
          }}
        >
          <NavIcon page={pid} size={19} />
          <span className="mobile-label">{lbl}</span>
          {pid === "inbox" && pendingCount > 0 && <span className="mobile-count">{pendingCount}</span>}
        </button>
      ))}
    </nav>
  );
}

/** Hidden where a composer for the Director is already on the screen. */
export function PocketDirector({ studio, actions }: ViewProps) {
  const { setLayout, setPage, setSelectedId } = studio.nav;
  const { pendingCount } = studio.model;
  const { sendAgentTurn } = actions;

  return (
    <PocketDirectorBar
      pendingGateCount={pendingCount}
      onSendToDirector={(cmd) => {
        setSelectedId("ORCH-01");
        void sendAgentTurn("ORCH-01", cmd, { stayOnPage: true });
      }}
      onOpenInbox={() => {
        setLayout("studio");
        setPage("inbox");
      }}
    />
  );
}
