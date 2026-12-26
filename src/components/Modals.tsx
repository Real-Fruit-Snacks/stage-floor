import { ActionLabel } from "./ActionLabel";
import type React from "react";
import { useEffect, useRef, useState } from "react";

function dismissOnBackdropPointerDown(e: React.PointerEvent<HTMLDialogElement>, onClose: () => void) {
  if (e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  if (outside) onClose();
}
import type {
  AgentAppearance,
  CreateThreadInput,
  FilesystemBrowseResult,
  FloorAgent,
  HairStyle,
  HostConnectionInfo,
  InteractionMode,
  ModelOption,
  PermissionMode,
  ProviderQuota,
  ServerProfile,
  ThinkingLevel,
  ThreadSearchHit
} from "../transport/types";
import {
  computeParentBrowsePath,
  extractPairingInput,
  formatBrowseDirPath,
  probeT3Server,
  resolveLiveProviderId,
  validatePairingCapture,
  type T3ServerProbeResult
} from "../transport/t3code-adapter";
import { THINKING_LEVELS } from "../transport/mock-adapter";
import { getRepoSuiteTheme, resolveFloorDisplayName } from "../engine/suites";
import { DESKS, WAR_ROOM_SEATS } from "../engine/collision";
import type { Still } from "../app/still";
import { AgentPortrait } from "./AgentPortrait";
import { closeDialog, useStillThere } from "./focus";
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
  /** Whether what the question names is still there and the same. Null when it names nothing that can change. */
  still: Still | null;
  /** Something changed while the question was open, so it can no longer be answered with yes. */
  outdated?: boolean;
}

export function DestructiveDialog({
  request,
  onClose
}: {
  request: DestructiveRequest | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const stillThere = useStillThere();

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (request && !dlg.open) {
      dlg.showModal();
      dlg.querySelector("button")?.focus();
    }
    // The button that had the focus is gone.
    if (request?.outdated && !dlg.contains(document.activeElement)) dlg.focus();
    if (!request && dlg.open) closeDialog(dlg);
  }, [request]);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className="rfs-dialog is-destructive"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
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
          <h2 className="rfs-dialog-title" id="confirm-title">{request.title}</h2>
          <p id="confirm-body" className="mute" style={{ margin: 0 }}>{request.body}</p>
          <p role="status" className="t-warn" style={{ margin: 0 }}>
            {request.outdated && "This has changed since you were asked, and nothing was done. Close this and look again."}
          </p>
          <div className="rfs-dialog-actions">
            <button className="rfs-btn rfs-btn-outline" type="button" autoFocus onClick={onClose}>
              {request.outdated ? "Close" : "Cancel"}
            </button>
            {!request.outdated && (
              <button
                className="rfs-btn rfs-btn-fault"
                type="button"
                onClick={(e) => {
                  if (!stillThere(e.currentTarget)) return;
                  request.onConfirm();
                  onClose();
                }}
              >
                {request.confirmLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

export interface RenameFloorRequest {
  repoKey: string;
}

/** The floor that gets another name, as it is now. */
export interface NamedFloor {
  label: string;
  repo: string;
  name: string;
  accent: string;
}

export function RenameFloorModal({
  req,
  floor,
  onCancel,
  onSave
}: {
  req: RenameFloorRequest | null;
  /** Missing when the floor is gone. */
  floor: NamedFloor | undefined;
  onCancel: () => void;
  onSave: (repoKey: string, nextName: string) => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState("");
  const name = floor?.name ?? "";

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (req) {
      setDraft(name);
      if (!dlg.open) dlg.showModal();
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } else if (dlg.open) {
      closeDialog(dlg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a name that arrives later leaves what is being typed
  }, [req]);

  const isCustom = Boolean(floor && name.trim() && name.trim() !== floor.repo);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog"
      aria-label="Rename floor"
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
            <h2 className="rfs-dialog-title">Rename floor</h2>
            {floor && (
              <span className="rfs-badge" style={{ borderColor: floor.accent }}>
                <span className="k" style={{ color: floor.accent }}>[{floor.label}]</span> {floor.repo}
              </span>
            )}
          </div>
          <label className="mono mute" style={{ fontSize: 11, display: "grid", gap: 5 }}>
            FLOOR DISPLAY NAME
            <input
              ref={inputRef}
              className="rfs-input"
              maxLength={42}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={floor?.repo}
            />
          </label>
          <p role="status" className="t-warn" style={{ margin: 0 }}>
            {!floor && "This floor is gone, so it cannot get another name."}
          </p>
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
              <button type="submit" className="rfs-btn rfs-btn-horizon" disabled={!floor}>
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
  onSearchServerThreads,
  onOpenSearchedThread,
  onClose
}: {
  open: boolean;
  actions: PaletteAction[];
  onSearchServerThreads?: (query: string) => Promise<ThreadSearchHit[]>;
  onOpenSearchedThread?: (hit: ThreadSearchHit) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searchFnRef = useRef(onSearchServerThreads);
  searchFnRef.current = onSearchServerThreads;
  const hasServerSearch = Boolean(onSearchServerThreads);
  const [q, setQ] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [serverHits, setServerHits] = useState<ThreadSearchHit[]>([]);
  const [searchingServer, setSearchingServer] = useState(false);

  useEffect(() => {
    itemRefs.current[activeIdx]?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQ("");
      setActiveIdx(0);
      setServerHits([]);
      setSearchingServer(false);
      dlg.showModal();
    } else if (!open && dlg.open) {
      closeDialog(dlg);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !hasServerSearch) {
      setServerHits([]);
      setSearchingServer(false);
      return;
    }
    const clean = q.trim();
    if (clean.length < 2) {
      setServerHits([]);
      setSearchingServer(false);
      return;
    }
    let cancelled = false;
    setSearchingServer(true);
    const timer = window.setTimeout(() => {
      const fn = searchFnRef.current;
      if (!fn) {
        if (!cancelled) setSearchingServer(false);
        return;
      }
      void fn(clean).then((hits) => {
        if (cancelled) return;
        setServerHits(hits);
        setSearchingServer(false);
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, q, hasServerSearch]);

  const filtered = actions.filter(
    (a) => !q.trim() || a.label.toLowerCase().includes(q.toLowerCase()) || a.tag.toLowerCase().includes(q.toLowerCase())
  );
  const serverActions: PaletteAction[] = onOpenSearchedThread
    ? serverHits.map((hit) => ({
        id: `srv-hit-${hit.threadId}`,
        tag: `[history · ${hit.repo}]`,
        label: hit.title,
        hint: hit.snippet ? hit.snippet.slice(0, 36) : "Server Thread",
        run: () => onOpenSearchedThread(hit)
      }))
    : [];
  const combined = [...filtered, ...serverActions];
  itemRefs.current.length = combined.length;

  useEffect(() => {
    setActiveIdx(0);
  }, [q]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog command-dialog"
      aria-label="Commands"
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
          aria-label="Find commands and threads"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (!combined.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIdx((i) => (i + 1) % combined.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIdx((i) => (i - 1 + combined.length) % combined.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              const picked = combined[activeIdx] ?? combined[0];
              if (picked) {
                picked.run();
                onClose();
              }
            }
          }}
          placeholder={
            onSearchServerThreads
              ? "Search commands and server history…"
              : "Find a command or thread…"
          }
          autoFocus
        />
      </div>
      <div className="command-results">
        {combined.map((a, idx) => (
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
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              <span className={`rfs-badge ${a.id.startsWith("srv-hit-") ? "b-beacon" : "b-steel"}`} style={{ marginRight: 8 }}>
                <span className="k">{a.tag}</span>
              </span>
              {a.label}
            </span>
            <span className="mono mute" style={{ fontSize: 11, flexShrink: 0, marginLeft: 8 }}>{a.hint}</span>
          </button>
        ))}
        {searchingServer && (
          <div className="mono mute" style={{ padding: "8px 14px", fontSize: 11 }}>
            [sync] Searching older &amp; settled T3 Code threads...
          </div>
        )}
        {combined.length === 0 && !searchingServer && (
          <div className="mono mute" style={{ padding: 14 }}>0 matching commands or threads</div>
        )}
      </div>
    </dialog>
  );
}

/* --------------------------------------------------------------------------
   3. + NEW THREAD / AGENT MODAL WITH STUDIO CHARACTER BUILDER
   -------------------------------------------------------------------------- */
const HAIRS: Array<{ style: HairStyle; label: string }> = [
  { style: "part", label: "Parted" },
  { style: "bob", label: "Bob" },
  { style: "curly", label: "Curly" },
  { style: "pony", label: "Ponytail" },
  { style: "cap", label: "Cap" },
  { style: "messy", label: "Messy" }
];
const HAIR_SWATCHES = [
  { name: "Espresso", base: "#3A241B", hi: "#664232", sh: "#241510" },
  { name: "Obsidian", base: "#1B1E28", hi: "#3A4258", sh: "#101218" },
  { name: "Chestnut", base: "#6A3B23", hi: "#965A38", sh: "#442414" },
  { name: "Auburn", base: "#8D351E", hi: "#BF5234", sh: "#591E0F" },
  { name: "Silver", base: "#8E98A8", hi: "#C2CBD8", sh: "#5E6776" },
  { name: "Steel Blue", base: "#214A6B", hi: "#427AA8", sh: "#132E45" }
];
const SKIN_SWATCHES = [
  { name: "Porcelain", base: "#FADAC2", hi: "#FFEDE0", sh: "#DCA986" },
  { name: "Warm Peach", base: "#F4C9A4", hi: "#FFE0C4", sh: "#D49E74" },
  { name: "Golden Tan", base: "#DDA374", hi: "#F2BD91", sh: "#B37A4E" },
  { name: "Caramel", base: "#B2744C", hi: "#CC8E64", sh: "#875232" },
  { name: "Deep Umber", base: "#73462F", hi: "#945F44", sh: "#4F2D1C" }
];
const SHIRT_SWATCHES = [
  { name: "Steel Navy", base: "#1F547A", hi: "#3579A8", sh: "#133650", accent: "#F06E2B" },
  { name: "Beacon Rust", base: "#C84D12", hi: "#F06E2B", sh: "#8E3308", accent: "#74B8E8" },
  { name: "Emerald Lab", base: "#1B6B4F", hi: "#2F9672", sh: "#114634", accent: "#FFC247" },
  { name: "Carbon Slate", base: "#3A3F50", hi: "#575F78", sh: "#242834", accent: "#F06E2B" },
  { name: "Burgundy", base: "#5E2D3D", hi: "#8A445B", sh: "#3D1B26", accent: "#74B8E8" },
  { name: "Ochre Gold", base: "#9C6B19", hi: "#C78D28", sh: "#6B470D", accent: "#1F547A" }
];
const CHARACTER_PRESETS: Array<{ label: string; appearance: AgentAppearance }> = [
  {
    label: "Architect",
    appearance: {
      hairStyle: "part",
      hair: "#3A241B", hairHi: "#664232", hairSh: "#241510",
      skin: "#F4C9A4", skinHi: "#FFE0C4", skinSh: "#D49E74",
      shirt: "#1F547A", shirtHi: "#3579A8", shirtSh: "#133650",
      accent: "#F06E2B", pants: "#1F2430", glasses: true, headset: false
    }
  },
  {
    label: "Verifier",
    appearance: {
      hairStyle: "cap",
      hair: "#1B1E28", hairHi: "#3A4258", hairSh: "#101218",
      skin: "#DDA374", skinHi: "#F2BD91", skinSh: "#B37A4E",
      shirt: "#C84D12", shirtHi: "#F06E2B", shirtSh: "#8E3308",
      accent: "#74B8E8", pants: "#1F2430", glasses: false, headset: true
    }
  },
  {
    label: "Designer",
    appearance: {
      hairStyle: "bob",
      hair: "#8D351E", hairHi: "#BF5234", hairSh: "#591E0F",
      skin: "#FADAC2", skinHi: "#FFEDE0", skinSh: "#DCA986",
      shirt: "#1B6B4F", shirtHi: "#2F9672", shirtSh: "#114634",
      accent: "#FFC247", pants: "#1F2430", glasses: true, headset: false
    }
  },
  {
    label: "Researcher",
    appearance: {
      hairStyle: "curly",
      hair: "#1B1E28", hairHi: "#3A4258", hairSh: "#101218",
      skin: "#73462F", skinHi: "#945F44", skinSh: "#4F2D1C",
      shirt: "#5E2D3D", shirtHi: "#8A445B", shirtSh: "#3D1B26",
      accent: "#74B8E8", pants: "#1F2430", glasses: true, headset: true
    }
  }
];

function providerIdToCli(providerId: string): string {
  const low = providerId.toLowerCase();
  if (low.includes("codex")) return "codex-cli";
  if (low.includes("gemini") || low.includes("antigravity")) return "antigravity";
  if (low.includes("ollama") || low.includes("opencode")) return "opencode";
  if (low.includes("claude")) return "claude-code";
  return providerId;
}

function deriveFolderName(rawPath: string): string {
  return (
    rawPath
      .trim()
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() ?? ""
  );
}

export function NewAgentModal({
  open,
  isLight,
  nextNum,
  existingAgents,
  providers,
  modelCatalog,
  repos,
  repoChoices,
  floorDisplayNames = {},
  isLiveConnected = false,
  defaultRepo,
  defaultPermissionMode = "full-access",
  defaultWorktreeIsolated = false,
  repoDefaultProviders = {},
  onClose,
  onCreate,
  onCreateLiveThread,
  onBrowseFilesystem,
  onSaveCustomAppearance
}: {
  open: boolean;
  isLight: boolean;
  nextNum: number;
  existingAgents: FloorAgent[];
  providers: ProviderQuota[];
  modelCatalog: ModelOption[];
  repos: string[];
  repoChoices?: Array<{ value: string; repo: string; label: string; hint?: string }>;
  floorDisplayNames?: Record<string, string>;
  isLiveConnected?: boolean;
  defaultRepo?: string;
  defaultPermissionMode?: PermissionMode;
  defaultWorktreeIsolated?: boolean;
  repoDefaultProviders?: Record<string, string>;
  onClose: () => void;
  onCreate: (agent: FloorAgent) => void;
  onCreateLiveThread?: (input: CreateThreadInput) => Promise<boolean>;
  onBrowseFilesystem?: (partialPath: string) => Promise<FilesystemBrowseResult | null>;
  onSaveCustomAppearance?: (repo: string, title: string, appearance: AgentAppearance) => () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [compactHero, setCompactHero] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 720 : false
  );
  const initialRepo =
    defaultRepo && defaultRepo !== "all" ? defaultRepo : repos[0] ?? "stage-floor";
  const [name, setName] = useState("Sentinel");
  const [repo, setRepo] = useState(initialRepo);
  const [workspaceRoot, setWorkspaceRoot] = useState("");
  const [addingProject, setAddingProject] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseRes, setBrowseRes] = useState<FilesystemBrowseResult | null>(null);
  const browseSeqRef = useRef(0);
  const [useWorktree, setUseWorktree] = useState(defaultWorktreeIsolated);
  const [baseRef, setBaseRef] = useState("HEAD");
  const [providerId, setProviderId] = useState(() =>
    resolveLiveProviderId(repoDefaultProviders[initialRepo], providers)
  );
  const [modelId, setModelId] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>("high");
  const [perm, setPerm] = useState<PermissionMode>(defaultPermissionMode);
  const [interactionMode, setInteractionMode] = useState<InteractionMode>("default");
  const [wt, setWt] = useState("wt/security-audit");
  const [submitting, setSubmitting] = useState(false);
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

  const activeProviderId = resolveLiveProviderId(providerId, providers);
  const activeProvider = providers.find((p) => p.id === activeProviderId) ?? providers[0];
  const providerModels = modelCatalog.filter((m) => m.providerId === activeProviderId);
  const activeModel = providerModels.find((m) => m.id === modelId) ?? providerModels[0];
  const supportedThinking: ThinkingLevel[] =
    activeModel?.thinkingLevels && activeModel.thinkingLevels.length > 0
      ? activeModel.thinkingLevels
      : ["off", "low", "medium", "high"];
  const activeThinking: ThinkingLevel = supportedThinking.includes(thinkingLevel)
    ? thinkingLevel
    : supportedThinking.includes("high")
      ? "high"
      : supportedThinking.includes("medium")
        ? "medium"
        : supportedThinking[0];

  const syncProviderSelection = (nextProvId: string) => {
    const resolved = resolveLiveProviderId(nextProvId, providers);
    setProviderId(resolved);
    const nextModels = modelCatalog.filter((m) => m.providerId === resolved);
    const firstModel = nextModels[0];
    setModelId(firstModel?.id ?? "");
    if (firstModel && firstModel.thinkingLevels.length > 0) {
      setThinkingLevel((cur) =>
        firstModel.thinkingLevels.includes(cur)
          ? cur
          : firstModel.thinkingLevels.includes("high")
            ? "high"
            : firstModel.thinkingLevels[0]
      );
    }
  };

  useEffect(() => {
    const onResize = () => setCompactHero(window.innerWidth <= 720);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const availableRepoValues = repoChoices ? repoChoices.map((c) => c.value) : repos;

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      const targetRepo =
        defaultRepo && defaultRepo !== "all" && availableRepoValues.includes(defaultRepo)
          ? defaultRepo
          : availableRepoValues[0] ?? (isLiveConnected ? "" : repo);
      setRepo(targetRepo);
      setWorkspaceRoot("");
      setAddingProject(isLiveConnected && availableRepoValues.length === 0);
      browseSeqRef.current += 1;
      setBrowseOpen(false);
      setBrowseLoading(false);
      setBrowseRes(null);
      setUseWorktree(defaultWorktreeIsolated);
      setBaseRef("HEAD");
      setPerm(defaultPermissionMode);
      setInteractionMode("default");
      setWt(isLiveConnected ? "" : "wt/security-audit");
      setName(isLiveConnected ? `Thread ${nextNum}` : "Sentinel");
      setSubmitting(false);
      setCompactHero(typeof window !== "undefined" ? window.innerWidth <= 720 : false);
      const selectedChoice = repoChoices?.find((c) => c.value === targetRepo);
      syncProviderSelection(repoDefaultProviders[selectedChoice?.repo ?? targetRepo] ?? providers[0]?.id ?? "");
      dlg.showModal();
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }
    if (!open && dlg.open) {
      browseSeqRef.current += 1;
      setBrowseLoading(false);
      closeDialog(dlg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fills the form when it opens, and leaves edits alone after that
  }, [open]);

  const repoOptions = repoChoices
    ? repoChoices.map((c) => ({ value: c.value, label: c.label, hint: c.hint }))
    : repos.map((r, idx) => {
        const theme = getRepoSuiteTheme(r, idx);
        const display = resolveFloorDisplayName(r, floorDisplayNames);
        return { value: r, label: `[${theme.floorLabel}] ${display}`, hint: display !== r ? r : undefined };
      });
  const isNewWorkspaceMode = isLiveConnected && (addingProject || repoOptions.length === 0);
  const selectedRepoChoice = repoChoices?.find((c) => c.value === repo);
  const previewRepo = isNewWorkspaceMode
    ? deriveFolderName(workspaceRoot) || "new-project"
    : selectedRepoChoice?.repo || repo || "stage-floor";
  const activeRepoIdx = Math.max(
    0,
    repoChoices ? repoChoices.findIndex((c) => c.value === repo) : repos.indexOf(previewRepo)
  );
  const activeSuiteTheme = getRepoSuiteTheme(previewRepo, activeRepoIdx);
  const activeFloorName = selectedRepoChoice
    ? selectedRepoChoice.label.replace(/^\[F\d+\]\s*/, "")
    : resolveFloorDisplayName(previewRepo, floorDisplayNames);
  const activeHairSwatch = HAIR_SWATCHES.find((h) => h.base === appearance.hair)?.name ?? "Custom";
  const activeSkinSwatch = SKIN_SWATCHES.find((s) => s.base === appearance.skin)?.name ?? "Custom";
  const activeShirtSwatch = SHIRT_SWATCHES.find((s) => s.base === appearance.shirt)?.name ?? "Custom";
  const activeHairLabel = HAIRS.find((h) => h.style === appearance.hairStyle)?.label ?? appearance.hairStyle;

  const randomizeCharacter = () => {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const hairStyle = pick(HAIRS).style;
    const hair = pick(HAIR_SWATCHES);
    const skin = pick(SKIN_SWATCHES);
    const shirt = pick(SHIRT_SWATCHES);
    setAppearance({
      hairStyle,
      hair: hair.base,
      hairHi: hair.hi,
      hairSh: hair.sh,
      skin: skin.base,
      skinHi: skin.hi,
      skinSh: skin.sh,
      shirt: shirt.base,
      shirtHi: shirt.hi,
      shirtSh: shirt.sh,
      accent: shirt.accent,
      pants: "#1F2430",
      glasses: Math.random() > 0.45,
      headset: Math.random() > 0.55
    });
  };

  return (
    <dialog
      ref={ref}
      className="rfs-dialog char-builder-dialog"
      aria-labelledby="char-builder-title"
      onPointerDown={(e) => dismissOnBackdropPointerDown(e, onClose)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="rfs-dialog-bar" aria-hidden="true" />
      <form
        className="char-builder-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (submitting) return;
          const cleanName = name.trim() || (isLiveConnected ? "New Thread" : "Agent");
          const cli = providerIdToCli(activeProviderId || "claude");
          if (isLiveConnected && onCreateLiveThread) {
            const cleanRoot = isNewWorkspaceMode ? workspaceRoot.trim() : "";
            if (isNewWorkspaceMode && !cleanRoot) return;
            const effectiveRepo = cleanRoot ? deriveFolderName(cleanRoot) || "workspace" : repo;
            const appearanceRepo = cleanRoot ? effectiveRepo : (selectedRepoChoice?.repo || effectiveRepo);
            setSubmitting(true);
            const rollback = onSaveCustomAppearance?.(appearanceRepo, cleanName, appearance);
            const ok = await onCreateLiveThread({
              title: cleanName,
              repo: effectiveRepo,
              ...(cleanRoot ? { workspaceRoot: cleanRoot } : {}),
              providerId: activeProviderId,
              instanceId: activeProvider?.instanceId ?? activeProviderId,
              model: activeModel?.id ?? modelId,
              thinkingLevel: activeThinking,
              effortKey: activeModel?.effortKey,
              permissionMode: perm,
              interactionMode,
              branch: wt.trim() || undefined,
              useWorktree,
              baseRef: baseRef.trim() || "HEAD"
            });
            setSubmitting(false);
            if (!ok) {
              rollback?.();
              return;
            }
            onClose();
            return;
          }

          const slug = `${cli.split("-")[0].toUpperCase()}-${nextNum}`;
          // Assign first vacant bullpen desk on this repo, then Conference War-Room seat (slots 7..12)
          const sameRepoAgents = existingAgents.filter((a) => a.repo === repo);
          const takenDesks = new Set(sameRepoAgents.map((a) => a.deskId).filter(Boolean));
          const freeDesk = DESKS.find((d) => !takenDesks.has(d.id));
          const freeWarSeat = !freeDesk
            ? WAR_ROOM_SEATS.find((w) => !takenDesks.has(w.id)) ??
              WAR_ROOM_SEATS[sameRepoAgents.length % WAR_ROOM_SEATS.length]
            : null;
          onCreate({
            id: slug,
            num: nextNum,
            ext: String(100 + nextNum),
            name: cleanName,
            title: "Custom Thread",
            tier: "[tier-2]",
            repo,
            providerId: activeProviderId || "claude",
            providerInstanceId: activeProvider?.instanceId,
            cli,
            model: activeModel?.label ?? (modelId || "Opus 4.6"),
            thinkingLevel: activeThinking,
            worktree: wt.trim() || "wt/new-task",
            permissionMode: perm,
            interactionMode,
            ctxPct: 4,
            uptime: "1m",
            shipped: "0 commits",
            bio: `Working on ${repo} (${wt.trim() || "wt/new-task"}) in Stage Floor.`,
            perk: `Think: ${activeThinking}`,
            state: "typing",
            bubble: "initialized",
            seatType: freeDesk ? "bullpen" : "war-room",
            deskId: freeDesk ? freeDesk.id : freeWarSeat!.id,
            seatX: freeDesk ? freeDesk.seatX : freeWarSeat!.seatX,
            seatY: freeDesk ? freeDesk.seatY : freeWarSeat!.seatY,
            exitX: freeDesk ? freeDesk.exitX : freeWarSeat!.exitX,
            exitY: freeDesk ? freeDesk.exitY : freeWarSeat!.exitY,
            exitPath: freeWarSeat?.exitPath,
            homeFace: freeDesk ? "up" : freeWarSeat!.face,
            appearance,
            ptyLog: [`$ ${cli} --model ${activeModel?.id ?? "default"} --worktree ${wt.trim() || "wt/new-task"}`, "[ok] sandbox bay spawned"]
          });
          onClose();
        }}
      >
        <div className="char-builder-head">
          <div className="row" style={{ gap: 8, minWidth: 0 }}>
            <h2 id="char-builder-title" className="rfs-dialog-title" style={{ fontSize: 19 }}>Create a character and thread</h2>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <span className={`rfs-badge ${isLiveConnected ? "b-ok" : "b-steel"}`}>
              <span className="k">{isLiveConnected ? "[live]" : "[sandbox]"}</span>{" "}
              {isLiveConnected ? "thread.create" : "local bay"}
            </span>
            <button
              type="button"
              className="rfs-btn rfs-btn-outline rfs-btn-sm"
              aria-label="Close character builder"
              onClick={onClose}
            >
              <UiIcon name="close" size={12} />
            </button>
          </div>
        </div>

        <div ref={scrollRef} className="char-builder-scroll">
          <div className="char-builder-grid">
            {/* LEFT PANE: LIVE STUDIO CHARACTER STAGE & CUSTOMIZER */}
            <section className="char-stage-panel" aria-label="Character appearance studio">
              <div className="char-hero-stage" style={{ borderTop: `2px solid ${activeSuiteTheme.accent}` }}>
                <div className="char-hero-row">
                  <div className="char-portrait-frame">
                    <AgentPortrait appearance={appearance} size={compactHero ? 84 : 112} isLight={isLight} />
                  </div>
                  <div className="char-hero-meta">
                    <div className="row" style={{ gap: 5 }}>
                      <span className="rfs-badge" style={{ borderColor: activeSuiteTheme.inkVar, fontSize: 11, padding: "0 5px" }}>
                        <span className="k" style={{ color: activeSuiteTheme.inkVar }}>[{activeSuiteTheme.floorLabel}]</span>{" "}
                        {activeFloorName}
                      </span>
                    </div>
                    <h3 className="char-hero-name" title={name.trim() || "New Agent"}>
                      {name.trim() || "New Agent"}
                    </h3>
                    <div className="mono mute char-hero-sub">
                      {activeModel?.label ?? (modelId || "Provider Default")} · think:{activeThinking}
                    </div>
                    <div className="mono mute char-hero-wt">
                      {wt.trim() || (isLiveConnected ? "repo default branch" : "wt/new-task")}
                    </div>
                  </div>
                </div>
                <div className="char-preset-bar">
                  {CHARACTER_PRESETS.map((preset) => {
                    const p = preset.appearance;
                    const isPresetActive =
                      appearance.hairStyle === p.hairStyle &&
                      appearance.hair === p.hair &&
                      appearance.skin === p.skin &&
                      appearance.shirt === p.shirt &&
                      appearance.glasses === p.glasses &&
                      appearance.headset === p.headset;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={isPresetActive}
                        className={`char-preset-btn ${isPresetActive ? "is-active" : ""}`}
                        onClick={() => setAppearance({ ...preset.appearance })}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="char-preset-btn char-preset-rand"
                    onClick={randomizeCharacter}
                  >
                    Randomize
                  </button>
                </div>
              </div>

              <div className="char-section">
                <div className="char-section-head">
                  <span>Hairstyle</span>
                  <span className="char-section-val">{activeHairLabel}</span>
                </div>
                <div className="char-hair-grid">
                  {HAIRS.map((h) => (
                    <button
                      key={h.style}
                      type="button"
                      className={`char-hair-pill ${appearance.hairStyle === h.style ? "is-active" : ""}`}
                      aria-pressed={appearance.hairStyle === h.style}
                      onClick={() => setAppearance({ ...appearance, hairStyle: h.style })}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="char-section">
                <div className="char-section-head">
                  <span>Hair Color</span>
                  <span className="char-section-val">{activeHairSwatch}</span>
                </div>
                <div className="char-swatch-row">
                  {HAIR_SWATCHES.map((sw) => (
                    <button
                      key={sw.name}
                      type="button"
                      title={sw.name}
                      aria-label={`Hair color ${sw.name}`}
                      aria-pressed={appearance.hair === sw.base}
                      className={`char-swatch ${appearance.hair === sw.base ? "is-active" : ""}`}
                      style={{ background: sw.base }}
                      onClick={() => setAppearance({ ...appearance, hair: sw.base, hairHi: sw.hi, hairSh: sw.sh })}
                    />
                  ))}
                </div>
              </div>

              <div className="char-section">
                <div className="char-section-head">
                  <span>Skin Tone</span>
                  <span className="char-section-val">{activeSkinSwatch}</span>
                </div>
                <div className="char-swatch-row">
                  {SKIN_SWATCHES.map((sw) => (
                    <button
                      key={sw.name}
                      type="button"
                      title={sw.name}
                      aria-label={`Skin tone ${sw.name}`}
                      aria-pressed={appearance.skin === sw.base}
                      className={`char-swatch ${appearance.skin === sw.base ? "is-active" : ""}`}
                      style={{ background: sw.base }}
                      onClick={() => setAppearance({ ...appearance, skin: sw.base, skinHi: sw.hi, skinSh: sw.sh })}
                    />
                  ))}
                </div>
              </div>

              <div className="char-section">
                <div className="char-section-head">
                  <span>Studio Jacket</span>
                  <span className="char-section-val">{activeShirtSwatch}</span>
                </div>
                <div className="char-swatch-row">
                  {SHIRT_SWATCHES.map((sw) => (
                    <button
                      key={sw.name}
                      type="button"
                      title={sw.name}
                      aria-label={`Jacket ${sw.name}`}
                      aria-pressed={appearance.shirt === sw.base}
                      className={`char-swatch ${appearance.shirt === sw.base ? "is-active" : ""}`}
                      style={{ background: sw.base }}
                      onClick={() =>
                        setAppearance({ ...appearance, shirt: sw.base, shirtHi: sw.hi, shirtSh: sw.sh, accent: sw.accent })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="char-section">
                <div className="char-section-head">
                  <span>Studio Gear</span>
                  <span className="char-section-val">
                    {[appearance.glasses ? "Glasses" : "", appearance.headset ? "Headset" : ""].filter(Boolean).join(" + ") || "None"}
                  </span>
                </div>
                <div className="char-gear-grid">
                  <label className={`char-gear-card ${appearance.glasses ? "is-on" : ""}`}>
                    <span>Glasses</span>
                    <input
                      type="checkbox"
                      className="rfs-switch"
                      checked={appearance.glasses}
                      onChange={(e) => setAppearance({ ...appearance, glasses: e.target.checked })}
                    />
                  </label>
                  <label className={`char-gear-card ${appearance.headset ? "is-on" : ""}`}>
                    <span>Headset</span>
                    <input
                      type="checkbox"
                      className="rfs-switch"
                      checked={appearance.headset}
                      onChange={(e) => setAppearance({ ...appearance, headset: e.target.checked })}
                    />
                  </label>
                </div>
              </div>
            </section>

            {/* RIGHT PANE: THREAD & T3 CODE DEPLOYMENT CONFIG */}
            <section className="char-config-panel" aria-label="Thread configuration">
              <div className="char-section-head">
                <span>Deployment &amp; Worktree</span>
                <span className="char-section-val">{isLiveConnected ? "T3 Code RPC" : "Local Studio"}</span>
              </div>

              <label className="mono mute" style={{ fontSize: 11, display: "grid", gap: 4 }}>
                THREAD / AGENT NAME
                <input
                  className="rfs-input"
                  style={{ width: "100%" }}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>

              <div style={{ display: "grid", gap: 4 }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                  <label htmlFor={isNewWorkspaceMode ? "new-agent-ws-root" : "new-agent-repo"} className="mono mute" style={{ fontSize: 11 }}>
                    {isNewWorkspaceMode ? "WORKSPACE FOLDER PATH (NEW PROJECT)" : "PROJECT FLOOR"}
                  </label>
                  {isLiveConnected && repoOptions.length > 0 && (
                    <button
                      type="button"
                      className="rfs-btn rfs-btn-outline"
                      style={{ height: 22, padding: "0 8px", fontSize: 11 }}
                      onClick={() => setAddingProject((v) => !v)}
                    >
                      <ActionLabel labels={["+ Add Folder", "Use Existing Project"]} current={addingProject} />
                    </button>
                  )}
                </div>
                {isNewWorkspaceMode ? (
                  <div style={{ display: "grid", gap: 6 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <input
                        id="new-agent-ws-root"
                        className="rfs-input mono"
                        style={{ flex: 1, minWidth: 0 }}
                        value={workspaceRoot}
                        placeholder="C:\\path\\to\\repo or /home/user/repo"
                        onChange={(e) => setWorkspaceRoot(e.target.value)}
                        required
                      />
                      {onBrowseFilesystem && (
                        <button
                          type="button"
                          className="rfs-btn rfs-btn-outline"
                          style={{ height: 32, padding: "0 10px", fontSize: 11, flexShrink: 0 }}
                          onClick={async () => {
                            const nextOpen = !browseOpen;
                            setBrowseOpen(nextOpen);
                            if (nextOpen) {
                              const seq = ++browseSeqRef.current;
                              setBrowseLoading(true);
                              const seed = workspaceRoot.trim();
                              const query = seed ? formatBrowseDirPath(seed) : "~/";
                              const res = await onBrowseFilesystem(query);
                              if (browseSeqRef.current !== seq) return;
                              setBrowseRes(res);
                              setBrowseLoading(false);
                            } else {
                              browseSeqRef.current += 1;
                              setBrowseLoading(false);
                            }
                          }}
                        >
                          <ActionLabel labels={["Browse...", "Hide"]} current={browseOpen} />
                        </button>
                      )}
                    </div>
                    {browseOpen && onBrowseFilesystem && (
                      <div
                        style={{
                          border: "1px solid var(--rfs-line-strong)",
                          borderRadius: 5,
                          background: "var(--rfs-code-bg)",
                          padding: 8,
                          display: "grid",
                          gap: 6
                        }}
                      >
                        <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                          <span className="mono mute" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {browseRes?.parentPath || workspaceRoot || "Host filesystem"}
                          </span>
                          <div className="row" style={{ gap: 4 }}>
                            {browseRes?.parentPath && (
                              <button
                                type="button"
                                className="rfs-btn rfs-btn-outline"
                                style={{ height: 22, padding: "0 7px", fontSize: 11 }}
                                onClick={async () => {
                                  const seq = ++browseSeqRef.current;
                                  const up = computeParentBrowsePath(browseRes.parentPath);
                                  setBrowseLoading(true);
                                  const res = await onBrowseFilesystem(formatBrowseDirPath(up));
                                  if (browseSeqRef.current !== seq) return;
                                  setBrowseRes(res);
                                  setBrowseLoading(false);
                                }}
                              >
                                Up
                              </button>
                            )}
                            {browseRes?.parentPath && (
                              <button
                                type="button"
                                className="rfs-btn rfs-btn-steel"
                                style={{ height: 22, padding: "0 7px", fontSize: 11 }}
                                onClick={() => {
                                  setWorkspaceRoot(browseRes.parentPath);
                                  setBrowseOpen(false);
                                }}
                              >
                                Use This Folder
                              </button>
                            )}
                          </div>
                        </div>
                        {browseLoading ? (
                          <div className="mono mute" style={{ fontSize: 11 }}>[sync] Reading host folders...</div>
                        ) : !browseRes || browseRes.entries.length === 0 ? (
                          <div className="mono mute" style={{ fontSize: 11 }}>No subfolders found at this path.</div>
                        ) : (
                          <div style={{ maxHeight: 148, overflowY: "auto", display: "grid", gap: 3 }}>
                            {browseRes.entries.slice(0, 40).map((ent) => (
                              <div key={ent.fullPath} className="row" style={{ justifyContent: "space-between", gap: 4 }}>
                                <button
                                  type="button"
                                  className="rfs-btn rfs-btn-outline"
                                  style={{
                                    flex: 1,
                                    justifyContent: "flex-start",
                                    height: 26,
                                    padding: "0 8px",
                                    fontSize: 11,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap"
                                  }}
                                  onClick={async () => {
                                    const seq = ++browseSeqRef.current;
                                    setWorkspaceRoot(ent.fullPath);
                                    setBrowseLoading(true);
                                    const res = await onBrowseFilesystem(formatBrowseDirPath(ent.fullPath));
                                    if (browseSeqRef.current !== seq) return;
                                    setBrowseRes(res);
                                    setBrowseLoading(false);
                                  }}
                                >
                                  [dir] {ent.name}
                                </button>
                                <button
                                  type="button"
                                  className="rfs-btn rfs-btn-outline"
                                  style={{ height: 26, padding: "0 7px", fontSize: 11, flexShrink: 0 }}
                                  onClick={() => {
                                    setWorkspaceRoot(ent.fullPath);
                                    setBrowseOpen(false);
                                  }}
                                >
                                  Pick
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <span className="mono mute" style={{ fontSize: 11 }}>
                      {workspaceRoot.trim()
                        ? `Registers T3 Code project "${deriveFolderName(workspaceRoot) || "workspace"}" via projects.mutate`
                        : "No T3 Code project selected — paste a path or tap Browse... to pick a folder on the host."}
                    </span>
                  </div>
                ) : repoOptions.length > 0 ? (
                  <RfsSelect
                    id="new-agent-repo"
                    style={{ width: "100%" }}
                    value={repoOptions.some((o) => o.value === repo) ? repo : repoOptions[0].value}
                    ariaLabel="Project floor"
                    options={repoOptions}
                    onChange={(nextRepo) => {
                      setRepo(nextRepo);
                      const choice = repoChoices?.find((c) => c.value === nextRepo);
                      const mappedProv = repoDefaultProviders[choice?.repo ?? nextRepo];
                      if (mappedProv) syncProviderSelection(mappedProv);
                    }}
                  />
                ) : (
                  <input
                    id="new-agent-repo"
                    className="rfs-input"
                    style={{ width: "100%" }}
                    value={repo}
                    onChange={(e) => setRepo(e.target.value)}
                  />
                )}
              </div>

              <div style={{ display: "grid", gap: 4 }}>
                <label htmlFor="new-agent-provider" className="mono mute" style={{ fontSize: 11 }}>
                  PROVIDER ({isLiveConnected ? "T3 CODE LIVE" : "SANDBOX"})
                </label>
                <RfsSelect
                  id="new-agent-provider"
                  style={{ width: "100%" }}
                  value={activeProviderId}
                  ariaLabel="Provider"
                  options={providers.map((pr) => ({
                    value: pr.id,
                    label: pr.name,
                    hint: pr.local ? "local" : `${pr.usedPct}%`
                  }))}
                  onChange={syncProviderSelection}
                />
              </div>

              <div style={{ display: "grid", gap: 4 }}>
                <label htmlFor="new-agent-model" className="mono mute" style={{ fontSize: 11 }}>
                  MODEL
                </label>
                <RfsSelect
                  id="new-agent-model"
                  style={{ width: "100%" }}
                  value={activeModel?.id ?? ""}
                  ariaLabel="Model"
                  options={
                    providerModels.length > 0
                      ? providerModels.map((m) => ({ value: m.id, label: m.label, hint: m.id }))
                      : [{ value: "default", label: "Provider Default" }]
                  }
                  onChange={(nextModelId) => {
                    setModelId(nextModelId);
                    const chosen = providerModels.find((m) => m.id === nextModelId);
                    if (chosen && chosen.thinkingLevels.length > 0 && !chosen.thinkingLevels.includes(thinkingLevel)) {
                      setThinkingLevel(chosen.thinkingLevels[chosen.thinkingLevels.length - 1]);
                    }
                  }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 0.85fr) minmax(0, 1.15fr)", gap: 8 }}>
                <div style={{ display: "grid", gap: 4 }}>
                  <label htmlFor="new-agent-thinking" className="mono mute" style={{ fontSize: 11 }}>
                    THINKING
                  </label>
                  <RfsSelect
                    id="new-agent-thinking"
                    style={{ width: "100%" }}
                    value={activeThinking}
                    ariaLabel="Thinking level"
                    options={THINKING_LEVELS.filter((lvl) => supportedThinking.includes(lvl.value)).map((lvl) => ({
                      value: lvl.value,
                      label: lvl.label,
                      hint: lvl.hint
                    }))}
                    onChange={setThinkingLevel}
                  />
                </div>
                <div style={{ display: "grid", gap: 4 }}>
                  <label htmlFor="new-agent-perm" className="mono mute" style={{ fontSize: 11 }}>
                    SUPERVISION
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
              </div>

              <div style={{ display: "grid", gap: 4 }}>
                <span className="mono mute" style={{ fontSize: 11 }}>STARTING MODE</span>
                <div className="rfs-seg" role="group" aria-label="Starting interaction mode" style={{ width: "100%" }}>
                  <button
                    type="button"
                    className="rfs-seg-btn"
                    style={{ flex: 1 }}
                    aria-pressed={interactionMode === "default"}
                    onClick={() => setInteractionMode("default")}
                  >
                    Build Mode
                  </button>
                  <button
                    type="button"
                    className="rfs-seg-btn"
                    style={{ flex: 1 }}
                    aria-pressed={interactionMode === "plan"}
                    onClick={() => setInteractionMode("plan")}
                  >
                    Plan Mode
                  </button>
                </div>
              </div>

              {isLiveConnected && (
                <label className={`char-gear-card ${useWorktree ? "is-on" : ""}`} style={{ padding: "7px 10px" }}>
                  <div style={{ display: "grid", gap: 2 }}>
                    <span style={{ fontSize: 11, fontWeight: 600 }}>Isolated Git Worktree</span>
                    <span className="mono mute" style={{ fontSize: 11 }}>
                      Creates a clean parallel worktree via orchestration.launchThread
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    className="rfs-switch"
                    checked={useWorktree}
                    onChange={(e) => setUseWorktree(e.target.checked)}
                  />
                </label>
              )}

              <div style={{ display: "grid", gridTemplateColumns: isLiveConnected && useWorktree ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 8 }}>
                <label className="mono mute" style={{ fontSize: 11, display: "grid", gap: 4 }}>
                  {isLiveConnected ? (useWorktree ? "WORKTREE BRANCH (OPTIONAL)" : "GIT BRANCH (OPTIONAL)") : "GIT WORKTREE"}
                  <input
                    className="rfs-input"
                    style={{ width: "100%" }}
                    value={wt}
                    placeholder={isLiveConnected ? (useWorktree ? "Auto-generated if blank" : "Leave blank for repo default branch") : "wt/new-task"}
                    onChange={(e) => setWt(e.target.value)}
                  />
                </label>
                {isLiveConnected && useWorktree && (
                  <label className="mono mute" style={{ fontSize: 11, display: "grid", gap: 4 }}>
                    BASE REF
                    <input
                      className="rfs-input mono"
                      style={{ width: "100%" }}
                      value={baseRef}
                      placeholder="HEAD"
                      onChange={(e) => setBaseRef(e.target.value)}
                    />
                  </label>
                )}
              </div>

              <div className="char-builder-note">
                {isLiveConnected
                  ? "This device remembers the character you choose for this thread."
                  : "New characters take the first free desk, then a seat at the meeting table. Each wing holds twelve."}
              </div>
            </section>
          </div>
        </div>

        <div className="char-builder-foot">
          <span className="mono mute char-builder-foot-hint" style={{ fontSize: 11 }}>
            {activeHairLabel} · {activeHairSwatch} · {activeShirtSwatch}
          </span>
          <div className="row" style={{ gap: 8, marginLeft: "auto" }}>
            <button className="rfs-btn rfs-btn-outline" type="button" onClick={onClose}>Cancel</button>
            <button className="rfs-btn rfs-btn-horizon" type="submit" disabled={submitting}>
              <span><ActionLabel labels={[isLiveConnected ? "Create Live Thread" : "Spawn on Floor", "Creating..."]} current={submitting} /></span>
              <UiIcon name="arrow-right" size={12} />
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

/* --------------------------------------------------------------------------
   4. Connect to T3 Code MODAL (LOCAL + REMOTE NETBIRD / TAILSCALE)
   -------------------------------------------------------------------------- */
export function ConnectModal({
  open,
  defaultUrl,
  profiles = [],
  activeProfileId,
  connectedHosts = [],
  onSelectProfile,
  onConnectAdditionalHost,
  onDisconnectHost,
  onClose,
  onConnectLive,
  onUseDemo
}: {
  open: boolean;
  defaultUrl: string;
  profiles?: ServerProfile[];
  activeProfileId?: string;
  connectedHosts?: HostConnectionInfo[];
  onSelectProfile?: (profile: ServerProfile) => void;
  onConnectAdditionalHost?: (profile: ServerProfile) => void;
  onDisconnectHost?: (hostId: string) => void;
  onClose: () => void;
  onConnectLive: (url: string, token?: string) => void;
  onUseDemo: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const scanGenRef = useRef(0);
  const detectBusyRef = useRef(false);
  const probeSeqRef = useRef(0);
  const [url, setUrl] = useState(defaultUrl);
  const [token, setToken] = useState("");
  const [probe, setProbe] = useState<T3ServerProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrStarting, setQrStarting] = useState(false);
  const [qrStatus, setQrStatus] = useState<string | null>(null);

  const stopQrScanner = () => {
    scanGenRef.current += 1;
    detectBusyRef.current = false;
    setQrStarting(false);
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setQrOpen(false);
  };

  const applyPastedOrScanned = (val: string, source: "paste" | "qr"): boolean => {
    const res = validatePairingCapture(val, source);
    setToken("");
    setProbing(false);
    setProbe(null);
    probeSeqRef.current++;
    if (!res.ok) {
      setQrStatus(res.error || "[!] Check the pairing link and try again.");
      return false;
    }
    if (res.token) setToken(res.token);
    // Let the user confirm the destination before contacting a new server.
    if (res.derivedWsUrl) setUrl(res.derivedWsUrl);
    return true;
  };

  const startQrScanner = async () => {
    if (qrStarting) return;
    stopQrScanner();
    setQrStatus(null);
    const BarcodeDet = (window as unknown as { BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia) {
      setQrStatus("[!] The camera is unavailable. Paste a pairing link instead.");
      return;
    }
    if (!BarcodeDet) {
      setQrStatus("[!] This browser can’t scan QR codes. Paste a pairing link instead.");
      return;
    }
    const gen = ++scanGenRef.current;
    setQrStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      // Guard against modal closing or another scan starting while camera permission prompt was open
      if (!openRef.current || scanGenRef.current !== gen) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setQrStarting(false);
      setQrOpen(true);
      setQrStatus("[i] Point the camera at the pairing code in T3 Code.");
      const detector = new BarcodeDet({ formats: ["qr_code"] });
      window.requestAnimationFrame(() => {
        if (scanGenRef.current !== gen || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      });
      scanTimerRef.current = window.setInterval(async () => {
        if (detectBusyRef.current || scanGenRef.current !== gen) return;
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        detectBusyRef.current = true;
        try {
          const codes = await detector.detect(videoRef.current);
          if (scanGenRef.current !== gen) return;
          const hit = codes.find((c) => typeof c.rawValue === "string" && c.rawValue.trim());
          if (hit?.rawValue) {
            const ok = applyPastedOrScanned(hit.rawValue, "qr");
            if (ok) {
              stopQrScanner();
              setQrStatus("[ok] Pairing link captured. Choose Connect to continue.");
            }
          }
        } catch {
          /* ignore single-frame decode errors */
        } finally {
          detectBusyRef.current = false;
        }
      }, 280);
    } catch (err) {
      if (scanGenRef.current !== gen) return;
      stopQrScanner();
      const name = err instanceof Error ? err.name : "";
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setQrStatus("[!] No camera found. Paste a pairing link instead.");
      } else if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setQrStatus("[!] Camera access denied. Paste a pairing link instead.");
      } else {
        setQrStatus(`[!] The camera didn’t start (${name || "unsupported"}). Paste a pairing link instead.`);
      }
    }
  };

  const runProbe = async (target: string) => {
    const seq = ++probeSeqRef.current;
    setProbing(true);
    const res = await probeT3Server(target);
    if (probeSeqRef.current !== seq || !openRef.current) return;
    setProbe(res);
    setProbing(false);
  };

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open) {
      setUrl(defaultUrl);
      setQrStatus(null);
      if (!dlg.open) dlg.showModal();
      setToken("");
      setProbing(false);
      setProbe(null);
      probeSeqRef.current++;
    } else {
      stopQrScanner();
      setToken("");
      setProbe(null);
      probeSeqRef.current++;
      if (dlg.open) closeDialog(dlg);
    }
    return () => stopQrScanner();
  }, [open, defaultUrl]);

  return (
    <dialog
      ref={ref}
      className="rfs-dialog connection-dialog"
      aria-label="Connect to T3 Code"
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
        <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
          <h2 className="rfs-dialog-title">Connect to T3 Code</h2>
          <button type="button" className="rfs-btn rfs-btn-outline" onClick={onClose}>Close</button>
        </div>

        {profiles.filter((p) => p.id !== "demo").length > 0 && (
          <div style={{ display: "grid", gap: 5 }}>
            <span className="mono mute" style={{ fontSize: 11 }}>Saved servers</span>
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
                      stopQrScanner();
                      setQrStatus(null);
                      setToken("");
                      setUrl(p.url);
                      setProbe(null);
                      if (!p.token) void runProbe(p.url);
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

        <div className="server-summary" aria-live="polite">
          <p inert={Boolean(probe)} className="mute" style={{ margin: 0 }}>
            In T3 Code, open <strong>Settings → Remote Access → Pair Device</strong>. Paste the link or code below. Paired sessions are saved on this device.
          </p>
          {probe && (
            <div>
              <strong className={probe.reachable ? "t-ok" : "t-warn"}>
                {probe.reachable ? `[live] ${probe.label ?? "T3 Code"}` : "[offline] Unreachable"}
              </strong>
              <div className="mute">
                {probe.reachable
                  ? `v${probe.serverVersion ?? "?"} · proto ${probe.protocolVersion ?? 2} · ${probe.requiresAuth ? "pairing/token required" : "open"}`
                  : "Check the address and make sure T3 Code is running."}
              </div>
            </div>
          )}
        </div>
        <label className="mono mute" style={{ fontSize: 11 }}>
          WebSocket address
          <input id="connect-url" className="rfs-input" style={{ width: "100%", marginTop: 4 }} value={url} onChange={(e) => {
            stopQrScanner();
            setQrStatus(null);
            setUrl(e.target.value);
            setToken("");
            setProbe(null);
            setProbing(false);
            probeSeqRef.current++;
          }} required />
        </label>
        <button type="button" className="rfs-btn rfs-btn-sm" style={{ justifySelf: "start" }}
          disabled={!url.trim() || probing} onClick={() => void runProbe(url.trim())}>
          <ActionLabel labels={["Check server", "Checking…"]} current={probing} />
        </button>
        <div style={{ display: "grid", gap: 4 }}>
          <div className="row" style={{ justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
            <label htmlFor="connect-token-input" className="mono mute" style={{ fontSize: 11 }}>
              Pairing link, code or token
            </label>
            <div className="row" style={{ gap: 5 }}>
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                style={{ height: 24, padding: "0 8px", fontSize: 11 }}
                onClick={async () => {
                  stopQrScanner();
                  const request = scanGenRef.current;
                  try {
                    const clip = await navigator.clipboard.readText();
                    if (!openRef.current || scanGenRef.current !== request) return;
                    if (clip.trim()) {
                      if (applyPastedOrScanned(clip, "paste")) {
                        setQrStatus("[ok] Pasted. Check the address before connecting.");
                      }
                    } else {
                      setQrStatus("[!] The clipboard is empty.");
                    }
                  } catch {
                    if (!openRef.current || scanGenRef.current !== request) return;
                    setQrStatus("[!] Clipboard access denied. Paste directly into the field below.");
                  }
                }}
              >
                Paste link
              </button>
              <button
                type="button"
                className="rfs-btn rfs-btn-outline"
                disabled={qrStarting}
                style={{ height: 24, padding: "0 8px", fontSize: 11 }}
                onClick={() => {
                  if (!qrOpen) return void startQrScanner();
                  stopQrScanner();
                  setQrStatus(null);
                }}
              >
                <ActionLabel labels={["Scan QR", "Starting…", "Stop camera"]} current={qrStarting ? 1 : qrOpen ? 2 : 0} />
              </button>
            </div>
          </div>
          <input
            id="connect-token-input"
            autoComplete="off"
            className="rfs-input"
            type="password"
            style={{ width: "100%" }}
            value={token}
            onChange={(e) => {
              const val = e.target.value;
              stopQrScanner();
              setQrStatus(null);
              setProbe(null);
              setProbing(false);
              probeSeqRef.current++;
              setToken(val);
              const parsed = extractPairingInput(val);
              if (parsed.derivedWsUrl) setUrl(parsed.derivedWsUrl);
            }}
            placeholder="Pairing details"
          />
          {qrOpen && (
            <div style={{ border: "1px solid var(--rfs-beacon)", borderRadius: 6, overflow: "hidden", background: "#000" }}>
              <video ref={videoRef} playsInline muted style={{ width: "100%", maxHeight: 200, display: "block", objectFit: "cover" }} />
            </div>
          )}
          <span role="status" className="pairing-status" data-ok={qrStatus?.startsWith("[ok]")}>
            {qrStatus || "Check the destination before choosing Connect."}
          </span>
        </div>
        {connectedHosts.filter((h) => !h.primary).length > 0 && (
          <div style={{ display: "grid", gap: 5 }}>
            <span className="mono mute" style={{ fontSize: 11, letterSpacing: "0.06em" }}>
              Other connected servers
            </span>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {connectedHosts
                .filter((h) => !h.primary)
                .map((h) => (
                  <div key={h.id} className="fleet-host-pill">
                    <span className={`mono ${h.status === "connected" ? "t-ok" : "t-warn"}`} style={{ fontSize: 11 }}>
                      [{h.status === "connected" ? "ok" : "!"}]
                    </span>
                    <span className="mono host-label" title={h.label}>{h.label}</span>
                    <span className="mono mute" style={{ fontSize: 11 }}>{h.agentCount} {h.agentCount === 1 ? "agent" : "agents"}</span>
                    {onDisconnectHost && (
                      <button
                        type="button"
                        className="fleet-host-drop"
                        aria-label={`Disconnect ${h.label}`}
                        onClick={() => onDisconnectHost(h.id)}
                      >
                        <UiIcon name="close" size={16} />
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
        )}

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
          {onConnectAdditionalHost && (
            <button
              className="rfs-btn"
              type="button"
              onClick={() => {
                const parsed = extractPairingInput(token);
                const cleanUrl = parsed.derivedWsUrl || url.trim();
                if (!cleanUrl) return;
                const hostLabel =
                  probe?.label ||
                  (() => {
                    try {
                      return new URL(cleanUrl.replace(/^ws/, "http")).hostname;
                    } catch {
                      return "Remote Host";
                    }
                  })();
                onConnectAdditionalHost({
                  id: `mesh-${hostLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36).slice(-3)}`,
                  label: hostLabel,
                  url: cleanUrl,
                  token: parsed.token || undefined
                });
                onClose();
              }}
            >
              Add second server
            </button>
          )}
          <button className="rfs-btn rfs-btn-horizon" type="submit">
            <span>Connect</span>
            <UiIcon name="arrow-right" size={12} />
          </button>
        </div>
      </form>
    </dialog>
  );
}
