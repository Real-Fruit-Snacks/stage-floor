import { useEffect, useMemo, useRef, useState } from "react";
import type { DestructiveRequest } from "./Modals";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { FloorAgent } from "../transport/types";
import { getPendingPtyLines, processTerminalChunk } from "../engine/shortcuts";
import { scrollByTouch } from "../engine/terminal-touch";
import { same } from "../app/still";
import { getRepoSuiteTheme } from "../engine/suites";
import { RfsSelect, type RfsSelectOption } from "./RfsSelect";

interface Props {
  onConfirm: (request: DestructiveRequest) => void;
  agents: FloorAgent[];
  selectedId: string;
  activeRepo: string | "all";
  isLight: boolean;
  isLiveConnected?: boolean;
  onAttachTerminal?: (agentId: string) => void;
  onSelectAgent?: (agentId: string) => void;
  onSendCommand: (agentId: string, cmd: string) => Promise<boolean>;
  onFeedToThread: (agentId: string, snippet: string) => void;
}

function XtermPane({
  onConfirm,
  agent,
  repoIndex,
  paneLabel,
  paneOptions,
  isLight,
  onSelectPaneAgent,
  onSendCommand,
  onFeedToThread
}: {
  onConfirm: Props["onConfirm"];
  agent: FloorAgent;
  repoIndex: number;
  paneLabel: string;
  paneOptions: RfsSelectOption[];
  isLight: boolean;
  onSelectPaneAgent: (agentId: string) => void;
  onSendCommand: (cmd: string) => Promise<boolean>;
  onFeedToThread: (snippet: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const lastLogLen = useRef(0);
  const [cmd, setCmd] = useState("");
  const suiteTheme = getRepoSuiteTheme(agent.repo, repoIndex);

  const onSendRef = useRef(onSendCommand);
  onSendRef.current = onSendCommand;
  const latestAgentRef = useRef(agent);
  latestAgentRef.current = agent;
  const isLightRef = useRef(isLight);
  isLightRef.current = isLight;
  const lineBufRef = useRef("");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let term: Terminal | null = null;
    let fit: FitAddon | null = null;
    let dataSub: { dispose: () => void } | null = null;
    let stopTouch: (() => void) | null = null;
    let ro: ResizeObserver | null = null;
    let fitRafId = 0;

    const safeFit = () => {
      if (disposed || !fit || !host || host.clientWidth === 0 || host.clientHeight === 0) return;
      try {
        fit.fit();
      } catch {
        /* xterm renderer dimensions not ready yet */
      }
    };

    // Defer Terminal construction & open by 1 rAF so React StrictMode probe unmount cancels before xterm schedules internal Viewport timers
    const openRafId = window.requestAnimationFrame(() => {
      if (disposed || !hostRef.current) return;
      const curAgent = latestAgentRef.current;
      const curLight = isLightRef.current;
      const t = new Terminal({
        cursorBlink: true,
        // About seven lines per wheel step. The default of 1 moves half as far.
        scrollSensitivity: 2,
        fontSize: 12,
        fontFamily: '"Azeret Mono", "Cascadia Mono", Consolas, monospace',
        theme: curLight
          ? { background: "#F2F5F9", foreground: "#121417", cursor: "#F06E2B", selectionBackground: "rgba(31,84,122,0.2)" }
          : { background: "#08080B", foreground: "#F2F3F7", cursor: "#F06E2B", selectionBackground: "rgba(116,184,232,0.25)" }
      });
      const f = new FitAddon();
      t.loadAddon(f);
      t.open(host);
      stopTouch = scrollByTouch(t, host);
      lineBufRef.current = "";
      curAgent.ptyLog.forEach((line) => t.writeln(line));
      lastLogLen.current = Math.max(curAgent.ptyTotal ?? 0, curAgent.ptyLog.length);
      term = t;
      fit = f;
      termRef.current = t;

      dataSub = t.onData((chunk) => {
        const prevBuf = lineBufRef.current;
        const parsed = processTerminalChunk(prevBuf, chunk);
        if (parsed.submitted.length === 0) {
          lineBufRef.current = parsed.nextBuf;
          if (parsed.echo) t.write(parsed.echo);
          return;
        }
        // Erase local echo synchronously before transport appends canonical `$ <line>` output (prevents `cmd$ cmd` double-echo);
        // restore buffer if transport returns false (disconnected) so no user input is lost.
        if (prevBuf.length > 0) t.write("\r\x1b[2K");
        lineBufRef.current = "";
        if (parsed.submitted.length === 1 && !parsed.nextBuf) {
          const line = parsed.submitted[0];
          void onSendRef.current(line).then((ok) => {
            if (disposed || ok) return;
            lineBufRef.current = prevBuf;
            if (prevBuf) t.write(prevBuf);
          });
          return;
        }
        void (async () => {
          let anySent = false;
          for (const line of parsed.submitted) {
            const ok = await onSendRef.current(line);
            if (ok) anySent = true;
          }
          if (disposed) return;
          if (!anySent) {
            lineBufRef.current = prevBuf;
            if (prevBuf) t.write(prevBuf);
            return;
          }
          lineBufRef.current = parsed.nextBuf;
          if (parsed.nextBuf) t.write(parsed.nextBuf);
        })();
      });

      fitRafId = window.requestAnimationFrame(safeFit);
      ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(safeFit) : null;
      ro?.observe(host);
      window.addEventListener("resize", safeFit);
    });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(openRafId);
      if (fitRafId) window.cancelAnimationFrame(fitRafId);
      ro?.disconnect();
      window.removeEventListener("resize", safeFit);
      dataSub?.dispose();
      stopTouch?.();
      termRef.current = null;
      term?.dispose();
    };
  }, [agent.id]);

  // Update theme in-place without destroying/recreating xterm or replaying cleared scrollback
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = isLight
      ? { background: "#F2F5F9", foreground: "#121417", cursor: "#F06E2B", selectionBackground: "rgba(31,84,122,0.2)" }
      : { background: "#08080B", foreground: "#F2F3F7", cursor: "#F06E2B", selectionBackground: "rgba(116,184,232,0.25)" };
  }, [isLight]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    const { lines, nextSeenTotal } = getPendingPtyLines(
      agent.ptyLog,
      agent.ptyTotal ?? agent.ptyLog.length,
      lastLogLen.current
    );
    if (lines.length > 0) {
      lines.forEach((line) => term.writeln(line));
      lastLogLen.current = nextSeenTotal;
    }
  }, [agent.ptyLog, agent.ptyTotal]);

  return (
    <div className="rfs-card" style={{ display: "flex", flexDirection: "column", minWidth: 0, maxWidth: "100%", borderTop: `2px solid ${suiteTheme.accent}` }}>
      <div className="rfs-card-head" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 6, minWidth: 0, flexWrap: "wrap" }}>
          <span
            className="rfs-badge"
            style={{ borderColor: suiteTheme.inkVar }}
            title={`Project: ${agent.repo} (${suiteTheme.floorLabel})`}
          >
            <span className="k" style={{ color: suiteTheme.inkVar }}>[{suiteTheme.floorLabel}]</span> {agent.repo}
          </span>
          <RfsSelect
            ariaLabel={`Select agent for ${paneLabel}`}
            value={agent.id}
            options={paneOptions}
            onChange={onSelectPaneAgent}
            compact
          />
          <span className="rfs-badge b-ok">
            <span className="k">[pty]</span> {agent.cli}
          </span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button
            className="rfs-btn"
            type="button"
            onClick={() => onFeedToThread(agent.ptyLog.slice(-3).join("\n"))}
          >
            Send Output to Thread
          </button>
          <button
            className="rfs-btn rfs-btn-outline"
            type="button"
            onClick={() => {
              const term = termRef.current;
              onConfirm({
                title: "Clear the terminal?",
                body: `Clear the visible lines for ${agent.name}. Running commands will continue.`,
                confirmLabel: "Clear terminal",
                still: ({ model }) => termRef.current === term && same(model.allAgents.find((a) => a.id === agent.id), agent, ["name"]),
                onConfirm: () => term?.clear()
              });
            }}
          >
            Clear
          </button>
        </div>
      </div>
      <div
        className="mono mute"
        style={{
          padding: "4px 12px",
          fontSize: 11,
          background: "var(--rfs-rail)",
          borderBottom: "1px solid var(--rfs-line)",
          display: "flex",
          justifyContent: "space-between",
          gap: 10,
          overflow: "hidden"
        }}
        title={agent.cwd ? `${agent.repo} — ${agent.cwd}` : `${agent.repo} · ${agent.worktree}`}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          <strong className="t-steel">[cwd]</strong> {agent.cwd ?? agent.repo}
        </span>
        <span style={{ flexShrink: 0 }}>[wt] {agent.worktree}</span>
      </div>
      <div ref={hostRef} style={{ height: 320, width: "100%", minWidth: 0, overflow: "hidden", padding: 8, background: "var(--rfs-code-bg)" }} />
      <form
        className="row"
        style={{ padding: "8px 10px", borderTop: "1px solid var(--rfs-line)", background: "var(--rfs-rail)", flexWrap: "nowrap", minWidth: 0 }}
        onSubmit={async (e) => {
          e.preventDefault();
          const trimmed = cmd.trim();
          if (!trimmed) return;
          const ok = await onSendCommand(trimmed);
          if (ok) setCmd("");
        }}
      >
        <span className="mono t-beacon">&gt;</span>
        <input
          className="rfs-input"
          style={{ flex: 1, minWidth: 0, border: 0, padding: "4px 6px" }}
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          aria-label={`Terminal command for ${agent.name}`} placeholder={`Write to ${agent.name} PTY...`}
        />
        <button className="rfs-btn rfs-btn-steel" type="submit" style={{ flexShrink: 0 }}>
          Run
        </button>
      </form>
    </div>
  );
}

export function TerminalDeck({
  onConfirm,
  agents,
  selectedId,
  activeRepo,
  isLight,
  isLiveConnected = false,
  onAttachTerminal,
  onSelectAgent,
  onSendCommand,
  onFeedToThread
}: Props) {
  const [split, setSplit] = useState(() => (typeof window !== "undefined" ? window.innerWidth > 720 : true));

  // Skip local persona bays (Director ORCH-01 / Reception FRONT-01) since only real thread bays own host PTYs
  const terminalAgents = useMemo(
    () => agents.filter((a) => a.id !== "ORCH-01" && a.id !== "FRONT-01"),
    [agents]
  );

  const scopedAgents = useMemo(() => {
    if (activeRepo === "all") return terminalAgents;
    const inRepo = terminalAgents.filter((a) => a.projectId === activeRepo || a.repo === activeRepo);
    return inRepo.length > 0 ? inRepo : terminalAgents;
  }, [terminalAgents, activeRepo]);

  const [primaryId, setPrimaryId] = useState<string>(() => {
    const match = terminalAgents.find((a) => a.id === selectedId);
    return match?.id ?? scopedAgents[0]?.id ?? "";
  });
  const [secondaryId, setSecondaryId] = useState<string>(() => {
    const firstId = terminalAgents.find((a) => a.id === selectedId)?.id ?? scopedAgents[0]?.id ?? "";
    const alt = scopedAgents.find((a) => a.id !== firstId) ?? terminalAgents.find((a) => a.id !== firstId);
    return alt?.id ?? "";
  });

  // Follow sidebar selection when the user clicks a real terminal-backed agent
  useEffect(() => {
    const match = terminalAgents.find((a) => a.id === selectedId);
    if (match) {
      setPrimaryId(match.id);
    }
  }, [selectedId, terminalAgents]);

  // Keep primary & secondary valid as live threads appear/disappear
  const primary = terminalAgents.find((a) => a.id === primaryId) ?? scopedAgents[0] ?? terminalAgents[0];
  const secondary =
    terminalAgents.length > 1
      ? terminalAgents.find((a) => a.id === secondaryId && a.id !== primary?.id) ??
        scopedAgents.find((a) => a.id !== primary?.id) ??
        terminalAgents.find((a) => a.id !== primary?.id)
      : undefined;

  const showSplit = split && Boolean(secondary);

  const primaryPane = primary?.id;
  const secondaryPane = showSplit ? secondary?.id : undefined;

  // Live-attach BOTH visible panes when connected to T3 Code
  useEffect(() => {
    if (!isLiveConnected || !onAttachTerminal) return;
    if (primaryPane) onAttachTerminal(primaryPane);
    if (secondaryPane) onAttachTerminal(secondaryPane);
  }, [isLiveConnected, onAttachTerminal, primaryPane, secondaryPane]);

  const repoIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of agents) {
      if (!map.has(a.repo)) map.set(a.repo, map.size);
    }
    return map;
  }, [agents]);

  const paneOptions: RfsSelectOption[] = useMemo(() => {
    const pinned = new Set<string>();
    const list: FloorAgent[] = [];
    const pushUnique = (a?: FloorAgent) => {
      if (!a || pinned.has(a.id)) return;
      pinned.add(a.id);
      list.push(a);
    };
    pushUnique(primary);
    if (showSplit) pushUnique(secondary);
    for (const a of terminalAgents) {
      if (list.length >= 60) break;
      pushUnique(a);
    }
    return list.map((a) => {
      const floor = getRepoSuiteTheme(a.repo, repoIndexMap.get(a.repo) ?? 0).floorLabel;
      return {
        value: a.id,
        label: `${a.name} · ${a.repo}`,
        hint: `${floor} · ${a.worktree} · ${a.cli}`
      };
    });
  }, [terminalAgents, repoIndexMap, primary, secondary, showSplit]);

  const visibleRepos = useMemo(
    () => [...new Set([primary?.repo, showSplit ? secondary?.repo : undefined].filter(Boolean))],
    [primary?.repo, secondary?.repo, showSplit]
  );

  if (!primary) {
    return (
      <div className="page-wrap">
        <div className="rfs-card">
          <div className="rfs-card-body mono mute" style={{ textAlign: "center", padding: 28 }}>
            <span className="rfs-badge b-steel"><span className="k">[pty]</span> 0 host terminals</span>
            <div style={{ marginTop: 8 }}>No active agent threads with host PTYs yet — connect to T3 Code or spawn a bay.</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-wrap">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <span className="rfs-badge b-steel">
            <span className="k">[rpc]</span> terminal.attach · @xterm/xterm
          </span>
          <span className="rfs-badge">
            <span className="k t-beacon">[projects]</span> {visibleRepos.join(" + ")}
          </span>
          <span className="mute" style={{ fontSize: 12 }}>
            {isLiveConnected ? "Live host PTYs owned by t3code server" : "Sandbox PTYs (pick any project bay per pane)"}
          </span>
        </div>
        {terminalAgents.length > 1 && (
          <div className="rfs-seg" role="group" aria-label="Terminal layout">
            <button className="rfs-seg-btn" aria-pressed={split} type="button" onClick={() => setSplit(true)}>
              2-Pane Split
            </button>
            <button className="rfs-seg-btn" aria-pressed={!split} type="button" onClick={() => setSplit(false)}>
              Single Focus
            </button>
          </div>
        )}
      </div>

      <div className={showSplit ? "two-col" : undefined} style={{ minWidth: 0, maxWidth: "100%" }}>
        <XtermPane
          onConfirm={onConfirm}
          key={primary.id}
          agent={primary}
          repoIndex={repoIndexMap.get(primary.repo) ?? 0}
          paneLabel="Left Terminal Pane"
          paneOptions={paneOptions}
          isLight={isLight}
          onSelectPaneAgent={(id) => {
            setPrimaryId(id);
            onSelectAgent?.(id);
          }}
          onSendCommand={(c) => onSendCommand(primary.id, c)}
          onFeedToThread={(s) => onFeedToThread(primary.id, s)}
        />
        {showSplit && secondary && (
          <XtermPane
            onConfirm={onConfirm}
            key={secondary.id}
            agent={secondary}
            repoIndex={repoIndexMap.get(secondary.repo) ?? 0}
            paneLabel="Right Terminal Pane"
            paneOptions={paneOptions}
            isLight={isLight}
            onSelectPaneAgent={(id) => setSecondaryId(id)}
            onSendCommand={(c) => onSendCommand(secondary.id, c)}
            onFeedToThread={(s) => onFeedToThread(secondary.id, s)}
          />
        )}
      </div>
    </div>
  );
}
