/* The sidebar's agent filter, server search and folded floors. They stay as they are while the split layout is open. */

import { useMemo, useRef, useState } from "react";
import type { ThreadSearchHit } from "../transport/types";

export type RosterFilter = ReturnType<typeof useRosterFilter>;

export function useRosterFilter() {
  const [searchRoster, setSearchRoster] = useState("");
  const [serverSearchHits, setServerSearchHits] = useState<ThreadSearchHit[]>([]);
  const [searchingServer, setSearchingServer] = useState(false);
  const [collapsedFloors, setCollapsedFloors] = useState<Record<string, boolean>>({});
  const [expandedSuiteLimits, setExpandedSuiteLimits] = useState<Record<string, number>>({});
  const serverSearchSeqRef = useRef(0);

  return useMemo(
    () => ({
      searchRoster, setSearchRoster,
      serverSearchHits, setServerSearchHits,
      searchingServer, setSearchingServer,
      serverSearchSeqRef,
      collapsedFloors, setCollapsedFloors,
      expandedSuiteLimits, setExpandedSuiteLimits
    }),
    [searchRoster, serverSearchHits, searchingServer, collapsedFloors, expandedSuiteLimits]
  );
}
