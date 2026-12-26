/* The uncommitted changes of the selected agent, in short. */

import type { ViewProps } from "./types";

export function SplitDiff({ studio }: Pick<ViewProps, "studio">) {
  const { diffsByAgent, loadingDiffAgentId } = studio.threads;
  const { selectedAgent, selectedAgentLive } = studio.model;

  if (selectedAgentLive) {
    const snap = diffsByAgent[selectedAgent.id];
    if (loadingDiffAgentId === selectedAgent.id && !snap) {
      return <div className="mute">[sync] Fetching live git diff for {selectedAgent.worktree}...</div>;
    }
    const liveFiles = snap?.files ?? [];
    if (liveFiles.length === 0) {
      return <div className="mute">Clean working tree on {selectedAgent.worktree} (0 uncommitted hunks).</div>;
    }
    return (
      <div style={{ display: "grid", gap: 8 }}>
        {liveFiles.slice(0, 6).map((f) => (
          <div key={f.path} style={{ display: "grid", gap: 2 }}>
            <div className="t-steel">
              {f.path} (+{f.additions} -{f.deletions})
            </div>
            {f.rows.slice(0, 18).map((r, idx) => (
              <div
                key={idx}
                className={
                  r.type === "hunk" ? "t-steel" : r.type === "add" ? "t-ok" : r.type === "del" ? "t-fail" : "mute"
                }
              >
                {r.type === "hunk"
                  ? r.text
                  : r.type === "add"
                    ? `+ ${r.neu ?? ""}`
                    : r.type === "del"
                      ? `- ${r.old ?? ""}`
                      : `  ${r.old ?? ""}`}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }
  return selectedAgent.id === "CLAUDE-A" || selectedAgent.id === "CODEX-B" ? (
    <div style={{ display: "grid", gap: 2 }}>
      <div className="t-steel">@@ -18,5 +18,7 @@ {selectedAgent.worktree} · src/auth/pkce.rs</div>
      <div className="t-fail">- if verifier.len() &lt; 32 &#123;</div>
      <div className="t-ok">+ if !(43..=128).contains(&amp;verifier.len()) &#123;</div>
      <div className="t-ok">+   return Err(AuthError::InvalidPkceLength);</div>
      <div className="t-ok">+ &#125;</div>
      <div className="mute">  let digest = Sha256::digest(verifier.as_bytes());</div>
      <div className="t-ok">+ Ok(URL_SAFE_NO_PAD.encode(digest))</div>
    </div>
  ) : (
    <div className="mute">Clean working tree on {selectedAgent.worktree} (0 uncommitted hunks).</div>
  );
}
