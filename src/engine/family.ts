import type {
  FloorAgent,
  ThreadFamilyNode,
  ThreadFamilySnapshot,
  ThreadFamilyTreeEntry
} from "../transport/types.ts";

export interface FlattenedFamilyRow {
  node: ThreadFamilyNode;
  depth: number;
  childCount: number;
  isLastSibling: boolean;
  ancestorHasMore: boolean[];
}

export interface FloorFamilyLink {
  parentId: string;
  childId: string;
  relationship: "subagent" | "fork";
  active: boolean;
}

function stateRank(state: ThreadFamilyNode["state"]): number {
  if (state === "alert") return 0;
  if (state === "typing") return 1;
  if (state === "idle" || state === "walking") return 2;
  return 3; // sleeping
}

function parseTimestampMs(raw?: string): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

function compareFamilySiblings(a: ThreadFamilyNode, b: ThreadFamilyNode): number {
  const archA = a.archivedAt ? 1 : 0;
  const archB = b.archivedAt ? 1 : 0;
  if (archA !== archB) return archA - archB;
  const pinA = a.pinnedAt ? 0 : 1;
  const pinB = b.pinnedAt ? 0 : 1;
  if (pinA !== pinB) return pinA - pinB;
  const srA = stateRank(a.state);
  const srB = stateRank(b.state);
  if (srA !== srB) return srA - srB;
  const ca = parseTimestampMs(a.createdAt ?? a.updatedAt);
  const cb = parseTimestampMs(b.createdAt ?? b.updatedAt);
  if (ca !== cb) return ca - cb;
  return a.id.localeCompare(b.id);
}

/**
 * Build a deterministic, cycle-safe hierarchical thread family tree from a flat
 * list of T3 Code `orchestration.getThreadFamily` thread shells.
 */
export function buildThreadFamilyTree(
  requestedThreadId: string,
  rawNodes: ThreadFamilyNode[],
  fetchedAt: string = new Date().toISOString()
): ThreadFamilySnapshot {
  const byId = new Map<string, ThreadFamilyNode>();
  for (const n of rawNodes) {
    if (!n?.id) continue;
    byId.set(n.id, n);
  }
  const nodes = [...byId.values()];
  const childrenByParent = new Map<string, ThreadFamilyNode[]>();
  const topLevelCandidates: ThreadFamilyNode[] = [];

  for (const node of nodes) {
    const pid = node.parentThreadId;
    if (pid && pid !== node.id && byId.has(pid)) {
      const list = childrenByParent.get(pid);
      if (list) list.push(node);
      else childrenByParent.set(pid, [node]);
    } else {
      topLevelCandidates.push(node);
    }
  }

  for (const list of childrenByParent.values()) {
    list.sort(compareFamilySiblings);
  }

  const reqNode = byId.get(requestedThreadId);
  const preferredRootId =
    (reqNode?.rootThreadId && byId.has(reqNode.rootThreadId) ? reqNode.rootThreadId : null) ??
    topLevelCandidates.find((n) => !n.parentThreadId)?.id ??
    topLevelCandidates[0]?.id ??
    nodes[0]?.id ??
    requestedThreadId;

  topLevelCandidates.sort((a, b) => {
    if (a.id === preferredRootId) return -1;
    if (b.id === preferredRootId) return 1;
    return compareFamilySiblings(a, b);
  });

  const visited = new Set<string>();
  const buildSubtree = (node: ThreadFamilyNode, depth: number): ThreadFamilyTreeEntry => {
    visited.add(node.id);
    const rawKids = childrenByParent.get(node.id) ?? [];
    const children: ThreadFamilyTreeEntry[] = [];
    for (const kid of rawKids) {
      if (visited.has(kid.id)) continue;
      children.push(buildSubtree(kid, depth + 1));
    }
    return { node, depth, children };
  };

  const roots: ThreadFamilyTreeEntry[] = [];
  for (const rootCandidate of topLevelCandidates) {
    if (visited.has(rootCandidate.id)) continue;
    roots.push(buildSubtree(rootCandidate, 0));
  }

  // Guard against pure cycles where every node has a parent in byId
  for (const node of nodes) {
    if (!visited.has(node.id)) {
      roots.push(buildSubtree(node, 0));
    }
  }

  return {
    requestedThreadId,
    rootThreadId: preferredRootId,
    nodes,
    roots,
    fetchedAt
  };
}

/**
 * Flatten a `ThreadFamilyTreeEntry[]` into render-ready rows with tree connector metadata.
 */
export function flattenThreadFamilyTree(roots: ThreadFamilyTreeEntry[]): FlattenedFamilyRow[] {
  const rows: FlattenedFamilyRow[] = [];
  const walk = (entries: ThreadFamilyTreeEntry[], ancestorHasMore: boolean[]) => {
    entries.forEach((entry, idx) => {
      const isLastSibling = idx === entries.length - 1;
      rows.push({
        node: entry.node,
        depth: entry.depth,
        childCount: entry.children.length,
        isLastSibling,
        ancestorHasMore
      });
      if (entry.children.length > 0) {
        walk(entry.children, entry.depth === 0 ? ancestorHasMore : [...ancestorHasMore, !isLastSibling]);
      }
    });
  };
  walk(roots, []);
  return rows;
}

/**
 * Find every visible parent -> child delegation/fork link among agents currently on the same floor wing.
 */
export function findVisibleFloorFamilyLinks(agents: FloorAgent[]): FloorFamilyLink[] {
  const byId = new Map<string, FloorAgent>();
  for (const a of agents) {
    byId.set(a.id, a);
  }
  const links: FloorFamilyLink[] = [];
  for (const child of agents) {
    const pid = child.parentThreadId;
    if (!pid || pid === child.id) continue;
    const parent = byId.get(pid);
    if (!parent) continue;
    const rel = child.relationshipToParent === "fork" ? "fork" : "subagent";
    const active =
      child.state === "typing" ||
      child.state === "alert" ||
      parent.state === "typing";
    links.push({
      parentId: parent.id,
      childId: child.id,
      relationship: rel,
      active
    });
  }
  return links;
}
