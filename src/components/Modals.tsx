import { useEffect, useRef, useState } from "react";
import type { AgentAppearance, FloorAgent, HairStyle, PermissionMode } from "../transport/types";
import { DESKS } from "../engine/collision";
import { AgentPortrait } from "./AgentPortrait";

/* --------------------------------------------------------------------------
   1. BRANDED DESTRUCTIVE CONFIRMATION MODAL (Zero native window.confirm)
   -------------------------------------------------------------------------- */
export interface DestructiveRequest {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
}

export function DestructiveDialog({
  request,
  onClose
}: {
  request: DestructiveRequest | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (request && !dlg.open) dlg.showModal();
    if (!request && dlg.open) dlg.close();
  }, [request]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog is-destructive"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      {request && (
        <div className="rfs-dialog-body">
          <span className="rfs-badge b-fail" style={{ justifySelf: "start" }}>
            <span className="k">[!]</span> destructive action
          </span>
          <h2 className="rfs-dialog-title">{request.title}</h2>
          <p className="mute" style={{ margin: 0 }}>{request.body}</p>
          <div className="rfs-dialog-actions">
            <button className="rfs-btn rfs-btn-outline" type="button" autoFocus onClick={onClose}>
              Cancel
            </button>
            <button
              className="rfs-btn rfs-btn-fault"
              type="button"
              onClick={() => {
                request.onConfirm();
                onClose();
              }}
            >
              {request.confirmLabel}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/* --------------------------------------------------------------------------
   2. CTRL+K COMMAND PALETTE
   -------------------------------------------------------------------------- */
export interface PaletteAction {
  id: string;
  tag: string;
  label: string;
  hint: string;
  run: () => void;
}

export function CommandPalette({
  open,
  actions,
  onClose
}: {
  open: boolean;
  actions: PaletteAction[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [q, setQ] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    itemRefs.current[activeIdx]?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQ("");
      setActiveIdx(0);
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const filtered = actions.filter(
    (a) => !q.trim() || a.label.toLowerCase().includes(q.toLowerCase()) || a.tag.toLowerCase().includes(q.toLowerCase())
  );
  itemRefs.current.length = filtered.length;

  useEffect(() => {
    setActiveIdx(0);
  }, [q]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      style={{ width: "min(520px, calc(100vw - 28px))" }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      <div style={{ padding: 10, borderBottom: "1px solid var(--rfs-line)" }}>
        <input
          className="rfs-input"
          style={{ width: "100%" }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (!filtered.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIdx((i) => (i + 1) % filtered.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const picked = filtered[activeIdx] ?? filtered[0];
              if (picked) {
                picked.run();
                onClose();
              }
            }
          }}
          placeholder="Type a command, thread, world, or layout..."
          autoFocus
        />
      </div>
      <div style={{ maxHeight: 300, overflowY: "auto" }}>
        {filtered.map((a, idx) => (
          <button
            key={a.id}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            className="rfs-nav-btn"
            style={{
              borderRadius: 0,
              borderBottom: "1px solid var(--rfs-line)",
              justifyContent: "space-between",
              padding: "9px 14px",
              background: idx === activeIdx ? "var(--rfs-surface-2)" : undefined,
              color: idx === activeIdx ? "var(--rfs-text)" : undefined
            }}
            onMouseEnter={() => setActiveIdx(idx)}
            onClick={() => {
              a.run();
              onClose();
            }}
          >
            <span>
              <span className="rfs-badge b-steel" style={{ marginRight: 8 }}>
                <span className="k">{a.tag}</span>
              </span>
              {a.label}
            </span>
            <span className="mono mute" style={{ fontSize: 11 }}>{a.hint}</span>
          </button>
        ))}
        {filtered.length === 0 && <div className="mono mute" style={{ padding: 14 }}>0 matching commands</div>}
      </div>
    </dialog>
  );
}

/* --------------------------------------------------------------------------
   3. + NEW THREAD / AGENT MODAL WITH TALL STUDIO CREW AVATAR CUSTOMIZER
   -------------------------------------------------------------------------- */
const HAIRS: Array<{ style: HairStyle; label: string }> = [
  { style: "part", label: "Parted" },
  { style: "bob", label: "Bob" },
  { style: "curly", label: "Curly" },
  { style: "pony", label: "Ponytail" },
  { style: "cap", label: "Cap" },
  { style: "messy", label: "Messy" }
];
const SHIRT_SWATCHES = [
  { base: "#1F547A", hi: "#3579A8", sh: "#133650" },
  { base: "#C84D12", hi: "#F06E2B", sh: "#8E3308" },
  { base: "#1B6B4F", hi: "#2F9672", sh: "#114634" },
  { base: "#3A3F50", hi: "#575F78", sh: "#242834" },
  { base: "#5E2D3D", hi: "#8A445B", sh: "#3D1B26" }
];

export function NewAgentModal({
  open,
  isLight,
  nextNum,
  existingAgents,
  onClose,
  onCreate
}: {
  open: boolean;
  isLight: boolean;
  nextNum: number;
  existingAgents: FloorAgent[];
  onClose: () => void;
  onCreate: (agent: FloorAgent) => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState("Sentinel");
  const [repo, setRepo] = useState("stage-floor");
  const [cli, setCli] = useState("claude-code");
  const [perm, setPerm] = useState<PermissionMode>("supervised");
  const [wt, setWt] = useState("wt/security-audit");
  const [appearance, setAppearance] = useState<AgentAppearance>({
    hairStyle: "part",
    hair: "#3A241B",
    hairHi: "#664232",
    hairSh: "#241510",
    skin: "#F4C9A4",
    skinHi: "#FFE0C4",
    skinSh: "#D49E74",
    shirt: "#1F547A",
    shirtHi: "#3579A8",
    shirtSh: "#133650",
    accent: "#F06E2B",
    pants: "#1F2430",
    glasses: true,
    headset: false
  });

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      style={{ width: "min(580px, calc(100vw - 28px))" }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      <form
        className="rfs-dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          const slug = `${cli.split("-")[0].toUpperCase()}-${nextNum}`;
          // Assign to the first vacant bullpen desk before falling back to non-overlapping floor spots
          const takenDesks = new Set(existingAgents.map((a) => a.deskId).filter(Boolean));
          const freeDesk = DESKS.find((d) => !takenDesks.has(d.id));
          const extraIdx = Math.max(0, existingAgents.length - 7);
          const standSpots = [
            { x: 296, y: 146 },
            { x: 274, y: 186 },
            { x: 356, y: 146 },
            { x: 376, y: 162 }
          ];
          const spot = standSpots[extraIdx % standSpots.length];
          onCreate({
            id: slug,
            num: nextNum,
            ext: String(100 + nextNum),
            name: name.trim() || "Agent",
            title: "Custom Thread",
            tier: "[tier-2]",
            repo,
            providerId: cli === "codex-cli" ? "codex" : cli === "antigravity" ? "gemini" : cli === "opencode" ? "ollama" : "claude",
            cli,
            model: cli === "codex-cli" ? "GPT-5.4" : cli === "antigravity" ? "Gemini Pro" : cli === "opencode" ? "Qwen3 30B" : "Opus 4.6",
            worktree: wt.trim() || "wt/new-task",
            permissionMode: perm,
            ctxPct: 4,
            uptime: "1m",
            shipped: "0 commits",
            bio: `Spawned on ${repo} (${wt}) via t3code orchestration.createThread.`,
            perk: "Fuel: Studio Drip",
            state: "typing",
            bubble: "initialized",
            seatType: freeDesk ? "bullpen" : "standing",
            deskId: freeDesk?.id,
            seatX: freeDesk ? freeDesk.seatX : spot.x,
            seatY: freeDesk ? freeDesk.seatY : spot.y,
            exitX: freeDesk ? freeDesk.exitX : spot.x,
            exitY: freeDesk ? freeDesk.exitY : spot.y,
            homeFace: freeDesk ? "up" : "down",
            appearance,
            ptyLog: [`$ ${cli} --worktree ${wt}`, "[ok] thread created via t3code RPC"]
          });
          onClose();
        }}
      >
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 className="rfs-dialog-title">SPAWN T3CODE THREAD &amp; AGENT</h2>
          <span className="rfs-badge b-steel"><span className="k">[tall crew]</span> Option B</span>
        </div>

        <div className="two-col" style={{ gap: 12 }}>
          <div style={{ display: "grid", gap: 9 }}>
            <label className="mono mute" style={{ fontSize: 11 }}>
              NAME
              <input className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="mono mute" style={{ fontSize: 11 }}>
              PROJECT
              <input className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={repo} onChange={(e) => setRepo(e.target.value)} />
            </label>
            <label className="mono mute" style={{ fontSize: 11 }}>
              PROVIDER CLI
              <select className="rfs-select" style={{ width: "100%", marginTop: 4 }} value={cli} onChange={(e) => setCli(e.target.value)}>
                <option value="claude-code">Claude Code</option>
                <option value="codex-cli">Codex CLI</option>
                <option value="antigravity">Antigravity</option>
                <option value="opencode">OpenCode (Ollama)</option>
              </select>
            </label>
            <label className="mono mute" style={{ fontSize: 11 }}>
              PERMISSION MODE
              <select className="rfs-select" style={{ width: "100%", marginTop: 4 }} value={perm} onChange={(e) => setPerm(e.target.value as PermissionMode)}>
                <option value="supervised">supervised</option>
                <option value="approval-required">approval-required</option>
                <option value="full-access">full-access</option>
              </select>
            </label>
            <label className="mono mute" style={{ fontSize: 11 }}>
              GIT WORKTREE
              <input className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={wt} onChange={(e) => setWt(e.target.value)} />
            </label>
          </div>

          <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
            <div style={{ display: "grid", placeItems: "center", padding: 12, background: "var(--rfs-code-bg)", border: "1px solid var(--rfs-line)", borderRadius: 6 }}>
              <AgentPortrait appearance={appearance} size={96} isLight={isLight} />
            </div>
            <div className="row">
              {HAIRS.map((h) => (
                <button
                  key={h.style}
                  type="button"
                  className={`rfs-btn ${appearance.hairStyle === h.style ? "rfs-btn-steel" : ""}`}
                  style={{ padding: "3px 7px", fontSize: 11 }}
                  onClick={() => setAppearance({ ...appearance, hairStyle: h.style })}
                >
                  {h.label}
                </button>
              ))}
            </div>
            <div className="row">
              {SHIRT_SWATCHES.map((sw) => (
                <button
                  key={sw.base}
                  type="button"
                  aria-label={`Jacket ${sw.base}`}
                  onClick={() => setAppearance({ ...appearance, shirt: sw.base, shirtHi: sw.hi, shirtSh: sw.sh })}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 4,
                    background: sw.base,
                    border: appearance.shirt === sw.base ? "2px solid var(--rfs-beacon)" : "1px solid var(--rfs-line-strong)",
                    cursor: "pointer"
                  }}
                />
              ))}
            </div>
            <div className="row">
              <label className="row" style={{ cursor: "pointer", fontSize: 12 }}>
                <input type="checkbox" className="rfs-switch" checked={appearance.glasses} onChange={(e) => setAppearance({ ...appearance, glasses: e.target.checked })} />
                Glasses
              </label>
              <label className="row" style={{ cursor: "pointer", fontSize: 12 }}>
                <input type="checkbox" className="rfs-switch" checked={appearance.headset} onChange={(e) => setAppearance({ ...appearance, headset: e.target.checked })} />
                Headset
              </label>
            </div>
          </div>
        </div>

        <div className="rfs-dialog-actions">
          <button className="rfs-btn rfs-btn-outline" type="button" onClick={onClose}>Cancel</button>
          <button className="rfs-btn rfs-btn-horizon" type="submit">Spawn on Floor -&gt;</button>
        </div>
      </form>
    </dialog>
  );
}

/* --------------------------------------------------------------------------
   4. CONNECT TO T3CODE SERVER MODAL (LOCAL + REMOTE NETBIRD / TAILSCALE)
   -------------------------------------------------------------------------- */
export function ConnectModal({
  open,
  defaultUrl,
  onClose,
  onConnectLive,
  onUseDemo
}: {
  open: boolean;
  defaultUrl: string;
  onClose: () => void;
  onConnectLive: (url: string, token?: string) => void;
  onUseDemo: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [url, setUrl] = useState(defaultUrl);
  const [token, setToken] = useState("");

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open) {
      setUrl(defaultUrl);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, defaultUrl]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      <form
        className="rfs-dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          onConnectLive(url.trim(), token.trim() || undefined);
          onClose();
        }}
      >
        <span className="rfs-badge b-steel" style={{ justifySelf: "start" }}>
          <span className="k">[rpc]</span> Effect-RPC v2 · /ws?orchestrationProtocol=2
        </span>
        <h2 className="rfs-dialog-title">CONNECT TO T3CODE SERVER</h2>
        <p className="mute" style={{ margin: 0 }}>
          Connect to your local T3 Code server or a remote workstation over NetBird / Tailscale. Bearer tokens are exchanged via POST /api/auth/websocket-ticket/rpc — never placed raw in the WS URL.
        </p>
        <label className="mono mute" style={{ fontSize: 11 }}>
          SERVER WEBSOCKET URL
          <input className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={url} onChange={(e) => setUrl(e.target.value)} required />
        </label>
        <label className="mono mute" style={{ fontSize: 11 }}>
          AUTH TOKEN (OPTIONAL FOR LOOPBACK)
          <input className="rfs-input" type="password" style={{ width: "100%", marginTop: 4 }} value={token} onChange={(e) => setToken(e.target.value)} placeholder="t3c_live_..." />
        </label>
        <div className="rfs-dialog-actions">
          <button
            className="rfs-btn rfs-btn-outline"
            type="button"
            onClick={() => {
              onUseDemo();
              onClose();
            }}
          >
            Stay in Local Demo
          </button>
          <button className="rfs-btn rfs-btn-horizon" type="submit">
            Connect Live -&gt;
          </button>
        </div>
      </form>
    </dialog>
  );
}
