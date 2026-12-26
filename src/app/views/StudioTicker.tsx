/* The bottom bar on a wide screen: connection, last event, provider use and open requests. */

import { shortProviderName } from "../../transport/t3code-adapter";
import type { Notices } from "../notices";
import { useStore } from "../store";
import type { ViewProps } from "./types";

export function StudioTicker({ studio }: Pick<ViewProps, "studio">) {
  const { setLayout, setPage } = studio.nav;
  const { providers } = studio.workspace;
  const { connStatus } = studio.link;
  const { visibleAgents, pendingCount, repoSuites } = studio.model;

  return (
    <footer className="studio-ticker" aria-label="Studio telemetry">
      <div className="row" style={{ gap: 10, minWidth: 0, flexWrap: "nowrap" }}>
        <span className={connStatus === "disconnected" ? "t-fail" : "t-ok"}>
          [{connStatus === "connected" ? "ws" : connStatus}]
        </span>
        <TickerMessage notices={studio.notices} />
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "nowrap", flexShrink: 0 }}>
        <div className="ticker-usage" aria-label="Model provider 5h usage">
          {providers.map((pr) => {
            const over = !pr.local && pr.usedPct >= pr.softCap;
            const shortName = shortProviderName(pr);
            const cls = pr.rateLimited ? "is-fail" : over ? "is-warn" : pr.local ? "is-local" : "";
            return (
              <button
                key={pr.id}
                type="button"
                className={`usage-pill ${cls}`}
                title={`${pr.name} (${pr.models}) — 5h usage ${pr.usedPct}%${pr.local ? " · $0 local" : ` / cap ${pr.softCap}%`}. Click to open Director Routing.`}
                onClick={() => {
                  setLayout("studio");
                  setPage("routing");
                }}
              >
                <span>{shortName}</span>
                <span className="usage-bar" aria-hidden="true">
                  <i style={{ width: `${Math.min(100, pr.usedPct)}%` }} />
                </span>
                <strong>{pr.rateLimited ? "429" : `${pr.usedPct}%`}</strong>
              </button>
            );
          })}
        </div>
        <span>{visibleAgents.length} bays · {repoSuites.length} repos</span>
        {pendingCount > 0 ? (
          <button
            type="button"
            className="rfs-btn"
            style={{ padding: "3px 7px", fontSize: 11, borderColor: "var(--rfs-warn)", color: "var(--rfs-warn)" }}
            onClick={() => {
              setLayout("studio");
              setPage("inbox");
            }}
          >
            [!] {pendingCount} request{pendingCount > 1 ? "s" : ""}
          </button>
        ) : (
          <span className="t-ok">[ok] No requests</span>
        )}
      </div>
    </footer>
  );
}

function TickerMessage({ notices }: { notices: Notices }) {
  const ticker = useStore(notices.ticker);
  return (
    <span className="ticker-msg">
      [{ticker.time}] {ticker.text}
    </span>
  );
}
