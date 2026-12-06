import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { FloorAgent } from "../transport/types";
import { getPendingPtyLines, processTerminalChunk } from "../engine/shortcuts";

interface Props {
  agents: FloorAgent[];
  selectedId: string;
  isLight: boolean;
  onSendCommand: (agentId: string, cmd: string) => Promise<boolean>;
  onFeedToThread: (agentId: string, snippet: string) => void;
}

function XtermPane({
  agent,
  isLight,
  onSendCommand,
  onFeedToThread
}: {
  agent: FloorAgent;
  isLight: boolean;
  onSendCommand: (cmd: string) => Promise<boolean>;
  onFeedToThread: (snippet: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const lastLogLen = useRef(0);
  const [cmd, setCmd] = useState("");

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
        fontSize: 12,
        fontFamily: '"Azeret Mono", "Cascadia Mono", Consolas, monospace',
        theme: curLight
          ? { background: "#F2F5F9", foreground: "#121417", cursor: "#F06E2B", selectionBackground: "rgba(31,84,122,0.2)" }
          : { background: "#08080B", foreground: "#F2F3F7", cursor: "#F06E2B", selectionBackground: "rgba(116,184,232,0.25)" }
      });
      const f = new FitAddon();
      t.loadAddon(f);
      t.open(host);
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
    <div className="rfs-card" style={{ display: "flex", flexDirection: "column" }}>
      <div className="rfs-card-head">
        <div className="row">
          <span className="rfs-badge b-beacon">
            <span className="k">[pty]</span> {agent.name} · {agent.worktree}
          </span>
          <span className="rfs-badge b-ok">
            <span className="k">[ok]</span> {agent.cli}
          </span>
        </div>
        <div className="row">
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
            onClick={() => termRef.current?.clear()}
          >
            Clear
          </button>
        </div>
      </div>
      <div ref={hostRef} style={{ height: 320, width: "100%", minWidth: 0, overflow: "hidden", padding: 8, background: "var(--rfs-code-bg)" }} />
      <form
        className="row"
        style={{ padding: "8px 10px", borderTop: "1px solid var(--rfs-line)", background: "var(--rfs-rail)" }}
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
          style={{ flex: 1, border: 0, padding: "4px 6px" }}
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder={`Write to ${agent.name} PTY (terminal.write)...`}
        />
        <button className="rfs-btn rfs-btn-steel" type="submit">
          Run
        </button>
      </form>
    </div>
  );
}

export function TerminalDeck({ agents, selectedId, isLight, onSendCommand, onFeedToThread }: Props) {
  const [split, setSplit] = useState(true);
  const primary = agents.find((a) => a.id === selectedId) ?? agents[0];
  const secondary = agents.find((a) => a.id !== primary.id) ?? agents[1];

  return (
    <div className="page-wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <span className="rfs-badge b-steel">
            <span className="k">[rpc]</span> terminal.attach · @xterm/xterm
          </span>
          <span className="mute">Persistent host PTYs owned by t3code server</span>
        </div>
        <div className="rfs-seg" role="group" aria-label="Terminal layout">
          <button className="rfs-seg-btn" aria-pressed={split} type="button" onClick={() => setSplit(true)}>
            2-Pane Split
          </button>
          <button className="rfs-seg-btn" aria-pressed={!split} type="button" onClick={() => setSplit(false)}>
            Single Focus
          </button>
        </div>
      </div>

      <div className={split ? "two-col" : undefined}>
        <XtermPane
          key={primary.id}
          agent={primary}
          isLight={isLight}
          onSendCommand={(c) => onSendCommand(primary.id, c)}
          onFeedToThread={(s) => onFeedToThread(primary.id, s)}
        />
        {split && secondary && (
          <XtermPane
            key={secondary.id}
            agent={secondary}
            isLight={isLight}
            onSendCommand={(c) => onSendCommand(secondary.id, c)}
            onFeedToThread={(s) => onFeedToThread(secondary.id, s)}
          />
        )}
      </div>
    </div>
  );
}
