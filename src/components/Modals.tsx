import type React from "react";
import { useEffect, useRef, useState } from "react";

function dismissOnBackdropPointerDown(e: React.PointerEvent<HTMLDialogElement>, onClose: () => void) {
  if (e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  if (outside) onClose();
}
import type { AgentAppearance, FloorAgent, HairStyle, PermissionMode, ServerProfile } from "../transport/types";
import { extractPairingInput, probeT3Server, type T3ServerProbeResult } from "../transport/t3code-adapter";
import { DESKS } from "../engine/collision";
import { AgentPortrait } from "./AgentPortrait";
import { UiIcon } from "./NavIcon";
import { PERMISSION_MODE_OPTIONS, RfsSelect } from "./RfsSelect";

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
      onPointerDown={(e) => dismissOnBackdropPointerDown(e, onClose)}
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

export interface RenameFloorRequest {
  repoKey: string;
  floorLabel: string;
  defaultName: string;
  currentName: string;
  accent?: string;
}

export function RenameFloorModal({
  req,
  onCancel,
  onSave
}: {
  req: RenameFloorRequest | null;
  onCancel: () => void;
  onSave: (repoKey: string, nextName: string) => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (req) {
      setDraft(req.currentName);
      if (!dlg.open) dlg.showModal();
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } else if (dlg.open) {
      dlg.close();
    }
  }, [req]);

  const isCustom = Boolean(req && req.currentName.trim() && req.currentName.trim() !== req.defaultName);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      style={{ width: "min(440px, calc(100vw - 28px))" }}
      onPointerDown={(e) => dismissOnBackdropPointerDown(e, onCancel)}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      {req && (
        <form
          className="rfs-dialog-body"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(req.repoKey, draft.trim());
          }}
        >
          <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <h2 className="rfs-dialog-title">RENAME FLOOR</h2>
            <span className="rfs-badge" style={{ borderColor: req.accent ?? "var(--rfs-beacon)" }}>
              <span className="k" style={{ color: req.accent ?? "var(--rfs-beacon)" }}>[{req.floorLabel}]</span> {req.defaultName}
            </span>
          </div>
          <label className="mono mute" style={{ fontSize: 11, display: "grid", gap: 5 }}>
            FLOOR DISPLAY NAME
            <input
              ref={inputRef}
              className="rfs-input"
              maxLength={42}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={req.defaultName}
            />
          </label>
          <div className="mono mute" style={{ fontSize: 11 }}>
            Saved locally — underlying repository and git paths stay unchanged.
          </div>
          <div className="rfs-dialog-actions" style={{ justifyContent: "space-between" }}>
            <div>
              {isCustom && (
                <button
                  type="button"
                  className="rfs-btn rfs-btn-outline"
                  onClick={() => onSave(req.repoKey, "")}
                >
                  Reset to Default
                </button>
              )}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="rfs-btn rfs-btn-outline" onClick={onCancel}>
                Cancel
              </button>
              <button type="submit" className="rfs-btn rfs-btn-horizon">
                Save Name
              </button>
            </div>
          </div>
        </form>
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
      onPointerDown={(e) => dismissOnBackdropPointerDown(e, onClose)}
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

function providerToCli(providerId?: string): string {
  if (providerId === "codex") return "codex-cli";
  if (providerId === "gemini") return "antigravity";
  if (providerId === "ollama") return "opencode";
  return "claude-code";
}

export function NewAgentModal({
  open,
  isLight,
  nextNum,
  existingAgents,
  defaultRepo,
  defaultPermissionMode = "full-access",
  repoDefaultProviders = {},
  onClose,
  onCreate
}: {
  open: boolean;
  isLight: boolean;
  nextNum: number;
  existingAgents: FloorAgent[];
  defaultRepo?: string;
  defaultPermissionMode?: PermissionMode;
  repoDefaultProviders?: Record<string, string>;
  onClose: () => void;
  onCreate: (agent: FloorAgent) => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState("Sentinel");
  const [repo, setRepo] = useState(defaultRepo && defaultRepo !== "all" ? defaultRepo : "stage-floor");
  const [cli, setCli] = useState(() =>
    providerToCli(repoDefaultProviders[defaultRepo && defaultRepo !== "all" ? defaultRepo : "stage-floor"])
  );
  const [perm, setPerm] = useState<PermissionMode>(defaultPermissionMode);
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
    if (open && !dlg.open) {
      const targetRepo = defaultRepo && defaultRepo !== "all" ? defaultRepo : repo;
      setRepo(targetRepo);
      setPerm(defaultPermissionMode);
      if (repoDefaultProviders[targetRepo]) {
        setCli(providerToCli(repoDefaultProviders[targetRepo]));
      }
      dlg.showModal();
    }
    if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      style={{ width: "min(580px, calc(100vw - 28px))" }}
      onPointerDown={(e) => dismissOnBackdropPointerDown(e, onClose)}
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
          <span className="rfs-badge b-steel"><span className="k">[new bay]</span> worktree</span>
        </div>

        <div className="two-col" style={{ gap: 12 }}>
          <div style={{ display: "grid", gap: 9 }}>
            <label className="mono mute" style={{ fontSize: 11 }}>
              NAME
              <input className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="mono mute" style={{ fontSize: 11 }}>
              PROJECT
              <input
                className="rfs-input"
                style={{ width: "100%", marginTop: 4 }}
                value={repo}
                onChange={(e) => {
                  const nextRepo = e.target.value;
                  setRepo(nextRepo);
                  const mappedProv = repoDefaultProviders[nextRepo.trim()];
                  if (mappedProv) setCli(providerToCli(mappedProv));
                }}
              />
            </label>
            <div style={{ display: "grid", gap: 4 }}>
              <label htmlFor="new-agent-cli" className="mono mute" style={{ fontSize: 11 }}>
                PROVIDER CLI
              </label>
              <RfsSelect
                id="new-agent-cli"
                style={{ width: "100%" }}
                value={cli}
                ariaLabel="Provider CLI"
                options={[
                  { value: "claude-code", label: "Claude Code" },
                  { value: "codex-cli", label: "Codex CLI" },
                  { value: "antigravity", label: "Antigravity" },
                  { value: "opencode", label: "OpenCode (Ollama)" }
                ]}
                onChange={setCli}
              />
            </div>
            <div style={{ display: "grid", gap: 4 }}>
              <label htmlFor="new-agent-perm" className="mono mute" style={{ fontSize: 11 }}>
                SUPERVISION MODE
              </label>
              <RfsSelect
                id="new-agent-perm"
                style={{ width: "100%" }}
                value={perm}
                ariaLabel="Supervision mode"
                options={PERMISSION_MODE_OPTIONS}
                onChange={setPerm}
              />
            </div>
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
          <button className="rfs-btn rfs-btn-horizon" type="submit">
            <span>Spawn on Floor</span>
            <UiIcon name="arrow-right" size={12} />
          </button>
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
  profiles = [],
  activeProfileId,
  onSelectProfile,
  onClose,
  onConnectLive,
  onUseDemo
}: {
  open: boolean;
  defaultUrl: string;
  profiles?: ServerProfile[];
  activeProfileId?: string;
  onSelectProfile?: (profile: ServerProfile) => void;
  onClose: () => void;
  onConnectLive: (url: string, token?: string) => void;
  onUseDemo: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [url, setUrl] = useState(defaultUrl);
  const [token, setToken] = useState("");
  const [probe, setProbe] = useState<T3ServerProbeResult | null>(null);
  const [probing, setProbing] = useState(false);

  const runProbe = async (target: string) => {
    setProbing(true);
    const res = await probeT3Server(target);
    setProbe(res);
    setProbing(false);
  };

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open) {
      setUrl(defaultUrl);
      if (!dlg.open) dlg.showModal();
      void runProbe(defaultUrl);
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, defaultUrl]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      onPointerDown={(e) => dismissOnBackdropPointerDown(e, onClose)}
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
          const parsed = extractPairingInput(token);
          const finalUrl = parsed.derivedWsUrl || url.trim();
          onConnectLive(finalUrl, parsed.token || undefined);
          onClose();
        }}
      >
        <div className="row" style={{ justifyContent: "space-between", gap: 6 }}>
          <span className="rfs-badge b-steel">
            <span className="k">[rpc]</span> Effect-RPC v2 · /ws?orchestrationProtocol=2
          </span>
          <button
            type="button"
            className="rfs-btn rfs-btn-outline"
            style={{ padding: "2px 7px", fontSize: 10 }}
            onClick={() => void runProbe(url.trim())}
          >
            {probing ? "Probing..." : "Probe"}
          </button>
        </div>
        <h2 className="rfs-dialog-title">CONNECT TO T3CODE SERVER</h2>

        {profiles.filter((p) => p.id !== "demo").length > 0 && (
          <div style={{ display: "grid", gap: 5 }}>
            <span className="mono mute" style={{ fontSize: 10 }}>SAVED HOSTS</span>
            <div className="row" style={{ gap: 6 }}>
              {profiles
                .filter((p) => p.id !== "demo")
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`rfs-btn ${activeProfileId === p.id ? "rfs-btn-steel" : "rfs-btn-outline"}`}
                    style={{ padding: "3px 8px", fontSize: 11 }}
                    onClick={() => {
                      setUrl(p.url);
                      void runProbe(p.url);
                      if (p.token && onSelectProfile) {
                        onSelectProfile(p);
                        onClose();
                      }
                    }}
                  >
                    {p.label}
                  </button>
                ))}
            </div>
          </div>
        )}

        {probe && (
          <div
            className="breaker-row"
            style={{
              padding: "7px 9px",
              borderColor: probe.reachable ? "var(--rfs-ok)" : "var(--rfs-warn)"
            }}
          >
            <div className="row" style={{ gap: 6 }}>
              <span className={`rfs-badge ${probe.reachable ? "b-ok" : "b-warn"}`} style={{ fontSize: 10, padding: "0 5px" }}>
                <span className="k">{probe.reachable ? "[live]" : "[offline]"}</span>{" "}
                {probe.reachable ? (probe.label ?? "T3 Code") : "Unreachable"}
              </span>
              <span className="mono mute" style={{ fontSize: 10 }}>
                {probe.reachable
                  ? `v${probe.serverVersion ?? "?"} · proto ${probe.protocolVersion ?? 2} · ${probe.requiresAuth ? "pairing/token required" : "open"}`
                  : "Check T3 Code is running on this host/port"}
              </span>
            </div>
          </div>
        )}

        <p className="mute" style={{ margin: 0, fontSize: 12 }}>
          Paste a <strong>Pairing Link / Code</strong> from T3 Code (Settings -&gt; Remote Access / Pair Device) or a saved Bearer token. Exchanged via <code>/oauth/token</code> and <code>/api/auth/websocket-ticket/rpc</code>.
        </p>
        <label className="mono mute" style={{ fontSize: 11 }}>
          SERVER WEBSOCKET URL
          <input className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={url} onChange={(e) => setUrl(e.target.value)} required />
        </label>
        <label className="mono mute" style={{ fontSize: 11 }}>
          PAIRING LINK / CODE OR BEARER TOKEN
          <input
            className="rfs-input"
            type="password"
            style={{ width: "100%", marginTop: 4 }}
            value={token}
            onChange={(e) => {
              const val = e.target.value;
              setToken(val);
              const parsed = extractPairingInput(val);
              if (parsed.derivedWsUrl) setUrl(parsed.derivedWsUrl);
            }}
            placeholder="Paste T3 Code pairing link, pairing code, or bearer token..."
          />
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
            Offline Sandbox
          </button>
          <button className="rfs-btn rfs-btn-horizon" type="submit">
            <span>Connect Live</span>
            <UiIcon name="arrow-right" size={12} />
          </button>
        </div>
      </form>
    </dialog>
  );
}
