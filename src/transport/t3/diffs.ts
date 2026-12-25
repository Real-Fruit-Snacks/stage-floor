/* Unified diffs and workspace changes. */

import type { T3DiffPreviewResponse } from "./wire.ts";
import type { AgentDiffSnapshot, DiffFileEntry } from "../types";

/** Parse a unified git diff string into per-file structured DiffFileEntry records with line numbers. */
export function parseUnifiedDiffFiles(
  diffText: string,
  sourceKind?: "working-tree" | "branch-range" | "commit"
): DiffFileEntry[] {
  const clean = (diffText ?? "").replace(/\r\n/g, "\n");
  if (!clean.trim()) return [];
  const lines = clean.split("\n");
  const files: DiffFileEntry[] = [];
  let current: DiffFileEntry | null = null;
  let oldLn = 0;
  let newLn = 0;

  const flush = () => {
    if (current && current.path) {
      files.push(current);
    }
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      flush();
      const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      const oldPath = m?.[1] ?? "";
      const newPath = m?.[2] ?? "";
      current = {
        path: newPath || oldPath,
        previousPath: oldPath && newPath && oldPath !== newPath ? oldPath : null,
        sourceKind,
        additions: 0,
        deletions: 0,
        rows: []
      };
      continue;
    }
    if (!current) continue;
    if (line.startsWith("new file mode")) {
      current.changeType = "new";
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      current.changeType = "deleted";
      continue;
    }
    if (line.startsWith("rename from ")) {
      current.previousPath = line.slice("rename from ".length).trim();
      current.changeType = "rename-changed";
      continue;
    }
    if (line.startsWith("rename to ")) {
      current.path = line.slice("rename to ".length).trim();
      continue;
    }
    if (line.startsWith("+++ b/")) {
      current.path = line.slice("+++ b/".length).trim();
      continue;
    }
    if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("index ") || line.startsWith("similarity ") || line.startsWith("old mode ") || line.startsWith("new mode ")) {
      continue;
    }
    if (line.startsWith("Binary files ")) {
      current.rows.push({ type: "hunk", text: line });
      continue;
    }
    if (line.startsWith("@@ ")) {
      const hm = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      oldLn = hm ? Number(hm[1]) : 1;
      newLn = hm ? Number(hm[2]) : 1;
      current.rows.push({ type: "hunk", text: line });
      continue;
    }
    if (line.startsWith("+")) {
      current.additions += 1;
      current.rows.push({ type: "add", r: newLn++, neu: line.slice(1) });
      continue;
    }
    if (line.startsWith("-")) {
      current.deletions += 1;
      current.rows.push({ type: "del", l: oldLn++, old: line.slice(1) });
      continue;
    }
    if (line.startsWith(" ")) {
      const txt = line.slice(1);
      current.rows.push({ type: "ctx", l: oldLn++, r: newLn++, old: txt, neu: txt });
    }
  }
  flush();
  return files;
}

/** Map a T3 Code `review.getDiffPreview` response (`tTe`) into a unified AgentDiffSnapshot. */
export function mapT3DiffPreviewToSnapshot(
  agentId: string,
  response: T3DiffPreviewResponse
): AgentDiffSnapshot {
  const byPath = new Map<string, DiffFileEntry>();
  let truncated = false;

  // Prefer working-tree sources before branch-range/commit sources
  const sources = [...(response.sources ?? [])].sort((a, b) => {
    const rank = (k?: string) => (k === "working-tree" ? 0 : k === "branch-range" ? 1 : 2);
    return rank(a.kind) - rank(b.kind);
  });

  for (const src of sources) {
    if (src.truncated) truncated = true;
    const sourceKind =
      src.kind === "working-tree" || src.kind === "branch-range" || src.kind === "commit"
        ? src.kind
        : undefined;
    const parsed = src.diff ? parseUnifiedDiffFiles(src.diff, sourceKind) : [];
    for (const f of parsed) {
      if (!byPath.has(f.path)) {
        byPath.set(f.path, f);
      }
    }
    for (const meta of src.files ?? []) {
      if (!meta?.path) continue;
      const existing = byPath.get(meta.path);
      if (existing) {
        if (meta.changeType && !existing.changeType) existing.changeType = meta.changeType;
        if (typeof meta.additions === "number" && existing.additions === 0) existing.additions = meta.additions;
        if (typeof meta.deletions === "number" && existing.deletions === 0) existing.deletions = meta.deletions;
      } else {
        byPath.set(meta.path, {
          path: meta.path,
          previousPath: meta.previousPath ?? null,
          changeType: meta.changeType,
          sourceKind,
          additions: meta.additions ?? 0,
          deletions: meta.deletions ?? 0,
          rows: [
            {
              type: "hunk",
              text: src.patchesDeferred
                ? "@@ patch deferred by t3code server (large or binary file) @@"
                : "@@ file metadata only (no textual hunks) @@"
            }
          ]
        });
      }
    }
  }

  return {
    agentId,
    cwd: response.cwd,
    generatedAt: response.generatedAt ?? new Date().toISOString(),
    truncated,
    files: [...byPath.values()]
  };
}

/* --------------------------------------------------------------------------
   ISOLATED T3CODE EFFECT-RPC WEBSOCKET TRANSPORT
   -------------------------------------------------------------------------- */
