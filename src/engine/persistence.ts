import type {
  AgentAppearance,
  AutomationItem,
  BlackboardFact,
  FloorAgent,
  FloorLayoutOverride,
  HairStyle,
  KanbanTask,
  McpServerItem,
  ProviderQuota,
  RoleTier,
  ServerProfile,
  StudioSettings,
  TurnAttachment
} from "../transport/types";
import { validateDeskPosition } from "./floor-layout.ts";

export const STORAGE_KEY = "stage-floor:workspace:v1";

export const DEFAULT_SERVER_PROFILES: ServerProfile[] = [
  { id: "demo", label: "Offline Sandbox", url: "demo://local" },
  { id: "local", label: "Local Host · 127.0.0.1:3773", url: "ws://127.0.0.1:3773/ws" }
];

export const DEFAULT_PROMPT_TEMPLATES: string[] = [
  "Review current diff for bugs & edge cases",
  "Run tests and fix any failures",
  "Explain what changed so far",
  "Summarize status and next steps"
];

export const DEFAULT_SETTINGS: StudioSettings = {
  defaultPermissionMode: "full-access",
  supervisionDefaultV2: true,
  autoConnectLastServer: true,
  defaultWorktreeIsolated: true,
  defaultWorldId: "studio",
  soundCuesEnabled: false,
  desktopGateNotifications: true,
  repoDefaultProviders: {},
  promptTemplates: DEFAULT_PROMPT_TEMPLATES,
  serverProfiles: DEFAULT_SERVER_PROFILES
};

export interface PersistedWorkspace {
  version: 1;
  tasks?: KanbanTask[];
  facts?: BlackboardFact[];
  projectRules?: Record<string, string>;
  providers?: ProviderQuota[];
  tiers?: RoleTier[];
  mcps?: McpServerItem[];
  automations?: AutomationItem[];
  spawnedAgents?: FloorAgent[];
  settings?: StudioSettings;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getStorage(override?: StorageLike | null): StorageLike | null {
  if (override !== undefined) return override;
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* ignore restricted storage */
  }
  return null;
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}

const VALID_HAIR_STYLES = new Set<HairStyle>(["part", "bob", "curly", "pony", "cap", "messy"]);
const FORBIDDEN_RECORD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_CUSTOM_APPEARANCES = 200;

/** Canonical key matching T3CodeTransport's 18-char shortName truncation so >18-char live titles always match. */
export function makeAppearanceKey(repo: string, titleOrName: string): string {
  const cleanRepo = repo.trim().toLowerCase();
  const shortTitle = titleOrName.trim().slice(0, 18).trim().toLowerCase();
  return `${cleanRepo}::${shortTitle}`;
}

function sanitizeFloorLayouts(raw: unknown): Record<string, FloorLayoutOverride> | undefined {
  if (!isPlainObj(raw)) return undefined;
  const out: Record<string, FloorLayoutOverride> = Object.create(null);
  let repoCount = 0;
  for (const [repoKey, val] of Object.entries(raw)) {
    if (repoCount >= 100) break;
    if (!repoKey || FORBIDDEN_RECORD_KEYS.has(repoKey) || !isPlainObj(val)) continue;
    const deskPositions: Record<string, { x: number; y: number }> = Object.create(null);
    let deskCount = 0;
    if (isPlainObj(val.deskPositions)) {
      for (const [deskId, pos] of Object.entries(val.deskPositions)) {
        if (deskCount >= 16) break;
        if (!deskId || FORBIDDEN_RECORD_KEYS.has(deskId) || !isPlainObj(pos)) continue;
        const x = Number(pos.x);
        const y = Number(pos.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        deskPositions[deskId] = validateDeskPosition(x, y);
        deskCount += 1;
      }
    }
    const presetId =
      typeof val.presetId === "string" && val.presetId.trim().length > 0
        ? val.presetId.trim().slice(0, 40)
        : undefined;
    if (presetId || deskCount > 0) {
      out[repoKey.slice(0, 120)] = {
        ...(presetId ? { presetId } : {}),
        deskPositions
      };
      repoCount += 1;
    }
  }
  return repoCount > 0 ? out : undefined;
}

function isHexColor(v: unknown): v is string {
  return typeof v === "string" && HEX_COLOR_RE.test(v);
}

function sanitizeAppearanceRecord(raw: unknown): Record<string, AgentAppearance> {
  if (!isPlainObj(raw)) return {};
  const out: Record<string, AgentAppearance> = Object.create(null);
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= MAX_CUSTOM_APPEARANCES) break;
    if (!k || FORBIDDEN_RECORD_KEYS.has(k) || !isPlainObj(v)) continue;
    if (
      typeof v.hairStyle === "string" &&
      VALID_HAIR_STYLES.has(v.hairStyle as HairStyle) &&
      isHexColor(v.hair) &&
      isHexColor(v.hairHi) &&
      isHexColor(v.hairSh) &&
      isHexColor(v.skin) &&
      isHexColor(v.skinHi) &&
      isHexColor(v.skinSh) &&
      isHexColor(v.shirt) &&
      isHexColor(v.shirtHi) &&
      isHexColor(v.shirtSh) &&
      isHexColor(v.accent) &&
      isHexColor(v.pants)
    ) {
      out[k] = {
        hairStyle: v.hairStyle as HairStyle,
        hair: v.hair,
        hairHi: v.hairHi,
        hairSh: v.hairSh,
        skin: v.skin,
        skinHi: v.skinHi,
        skinSh: v.skinSh,
        shirt: v.shirt,
        shirtHi: v.shirtHi,
        shirtSh: v.shirtSh,
        accent: v.accent,
        pants: v.pants,
        glasses: Boolean(v.glasses),
        headset: Boolean(v.headset)
      };
      count++;
    }
  }
  return { ...out };
}

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  if (!isPlainObj(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

export function loadPersistedWorkspace(storage?: StorageLike | null): PersistedWorkspace | null {
  const s = getStorage(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    if (!isPlainObj(parsed) || parsed.version !== 1) return null;

    const validTasks = Array.isArray(parsed.tasks)
      ? parsed.tasks
          .filter(
            (t): t is KanbanTask =>
              isPlainObj(t) &&
              typeof t.id === "string" &&
              typeof t.title === "string" &&
              typeof t.col === "number" &&
              Number.isFinite(t.col)
          )
          .map((t) => ({
            ...t,
            col: Math.max(0, Math.min(2, Math.trunc(t.col))) as 0 | 1 | 2
          }))
      : undefined;

    const validFacts = Array.isArray(parsed.facts)
      ? parsed.facts.filter(
          (f): f is BlackboardFact =>
            isPlainObj(f) && typeof f.id === "string" && typeof f.text === "string" && typeof f.author === "string"
        )
      : undefined;

    const validProviders = Array.isArray(parsed.providers)
      ? parsed.providers.filter(
          (p): p is ProviderQuota =>
            isPlainObj(p) && typeof p.id === "string" && typeof p.name === "string" && typeof p.usedPct === "number"
        )
      : undefined;

    const validTiers = Array.isArray(parsed.tiers)
      ? parsed.tiers.filter(
          (t): t is RoleTier =>
            isPlainObj(t) && typeof t.id === "string" && typeof t.name === "string" && typeof t.primary === "string"
        )
      : undefined;

    const validMcps = Array.isArray(parsed.mcps)
      ? parsed.mcps.filter((m): m is McpServerItem => isPlainObj(m) && typeof m.id === "string" && typeof m.name === "string")
      : undefined;

    const validAutos = Array.isArray(parsed.automations)
      ? parsed.automations.filter(
          (a): a is AutomationItem => isPlainObj(a) && typeof a.id === "string" && typeof a.name === "string"
        )
      : undefined;

    const validAgents = Array.isArray(parsed.spawnedAgents)
      ? parsed.spawnedAgents.filter(
          (a): a is FloorAgent =>
            isPlainObj(a) &&
            typeof a.id === "string" &&
            typeof a.name === "string" &&
            typeof a.repo === "string" &&
            isPlainObj(a.appearance)
        )
      : undefined;

    const rawSettings = isPlainObj(parsed.settings) ? (parsed.settings as Partial<StudioSettings>) : undefined;
    const validProfiles =
      rawSettings && Array.isArray(rawSettings.serverProfiles)
        ? rawSettings.serverProfiles.filter(
            (p): p is ServerProfile =>
              isPlainObj(p) && typeof p.id === "string" && typeof p.label === "string" && typeof p.url === "string"
          )
        : [];

    const projectRules = isPlainObj(parsed.projectRules) ? sanitizeStringRecord(parsed.projectRules) : undefined;

    return {
      version: 1,
      tasks: validTasks,
      facts: validFacts,
      projectRules,
      providers: validProviders,
      tiers: validTiers,
      mcps: validMcps,
      automations: validAutos,
      spawnedAgents: validAgents,
      settings: rawSettings
        ? {
            ...DEFAULT_SETTINGS,
            ...rawSettings,
            // Coerce string fields defensively so hostile/corrupt persisted shapes never crash render
            lastConnectedUrl: typeof rawSettings.lastConnectedUrl === "string" ? rawSettings.lastConnectedUrl : undefined,
            offlineStartup: rawSettings.offlineStartup === true,
            syncHive: typeof rawSettings.syncHive === "boolean" ? rawSettings.syncHive : undefined,
            hiveUrl: typeof rawSettings.hiveUrl === "string" ? rawSettings.hiveUrl : undefined,
            hiveToken: typeof rawSettings.hiveToken === "string" ? rawSettings.hiveToken : undefined,
            // Migrate legacy untouched v1 workspaces from "supervised" to hands-off "full-access" once
            defaultPermissionMode:
              !rawSettings.supervisionDefaultV2 && rawSettings.defaultPermissionMode === "supervised"
                ? "full-access"
                : (rawSettings.defaultPermissionMode ?? DEFAULT_SETTINGS.defaultPermissionMode),
            supervisionDefaultV2: true,
            repoDefaultProviders: {
              ...DEFAULT_SETTINGS.repoDefaultProviders,
              ...sanitizeStringRecord(rawSettings.repoDefaultProviders)
            },
            floorDisplayNames: sanitizeStringRecord(rawSettings.floorDisplayNames),
            archivedFloors: Array.isArray(rawSettings.archivedFloors)
              ? rawSettings.archivedFloors.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
              : [],
            pinnedFloors: Array.isArray(rawSettings.pinnedFloors)
              ? rawSettings.pinnedFloors.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
              : [],
            promptTemplates: Array.isArray(rawSettings.promptTemplates)
              ? rawSettings.promptTemplates
                  .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
                  .map((v) => v.trim().slice(0, 180))
                  .slice(0, 16)
              : DEFAULT_PROMPT_TEMPLATES,
            customAppearances: sanitizeAppearanceRecord(rawSettings.customAppearances),
            skyMode:
              rawSettings.skyMode === "auto" ||
              rawSettings.skyMode === "studio" ||
              rawSettings.skyMode === "bridge" ||
              rawSettings.skyMode === "bunker" ||
              rawSettings.skyMode === "loft"
                ? rawSettings.skyMode
                : undefined,
            floorLayouts: sanitizeFloorLayouts(rawSettings.floorLayouts),
            serverProfiles: validProfiles.length > 0 ? validProfiles : DEFAULT_SERVER_PROFILES
          }
        : undefined
    };
  } catch {
    return null;
  }
}

export function savePersistedWorkspace(data: Omit<PersistedWorkspace, "version">, storage?: StorageLike | null): boolean {
  const s = getStorage(storage);
  if (!s) return false;
  try {
    const payload: PersistedWorkspace = { version: 1, ...data };
    s.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedWorkspace(storage?: StorageLike | null): void {
  const s = getStorage(storage);
  if (!s) return;
  try {
    s.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function readFilesAsAttachments(
  files: FileList | File[],
  existingCount = 0,
  maxFiles = 4,
  maxBytes = 4 * 1024 * 1024
): Promise<{ attachments: TurnAttachment[]; rejected: string[] }> {
  const arr = Array.from(files);
  const attachments: TurnAttachment[] = [];
  const rejected: string[] = [];

  for (const file of arr) {
    if (existingCount + attachments.length >= maxFiles) {
      rejected.push(`${file.name} (max ${maxFiles} attachments per turn)`);
      continue;
    }
    if (file.size > maxBytes) {
      rejected.push(`${file.name} (> ${formatBytes(maxBytes)})`);
      continue;
    }
    const mime = file.type || "application/octet-stream";
    let dataUrl: string | undefined;
    if (mime.startsWith("image/") && typeof FileReader !== "undefined") {
      dataUrl = await new Promise<string | undefined>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : undefined);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(file);
      });
    }
    attachments.push({
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name || `paste-${attachments.length + 1}.png`,
      mime,
      sizeBytes: file.size,
      dataUrl
    });
  }

  return { attachments, rejected };
}
