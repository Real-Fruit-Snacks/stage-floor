import type {
  AutomationItem,
  BlackboardFact,
  FloorAgent,
  KanbanTask,
  McpServerItem,
  ProviderQuota,
  RoleTier,
  ServerProfile,
  StudioSettings,
  TurnAttachment
} from "../transport/types";

export const STORAGE_KEY = "stage-floor:workspace:v1";

export const DEFAULT_SERVER_PROFILES: ServerProfile[] = [
  { id: "demo", label: "Offline Sandbox", url: "demo://local" },
  { id: "local", label: "Local Host · 127.0.0.1:3773", url: "ws://127.0.0.1:3773/ws" },
  { id: "netbird", label: "OMEN NetBird · 10.10.14.5:3773", url: "ws://10.10.14.5:3773/ws" }
];

export const DEFAULT_SETTINGS: StudioSettings = {
  defaultPermissionMode: "full-access",
  supervisionDefaultV2: true,
  autoConnectLastServer: true,
  defaultWorktreeIsolated: true,
  defaultWorldId: "studio",
  soundCuesEnabled: false,
  desktopGateNotifications: true,
  repoDefaultProviders: {
    "stage-floor": "claude",
    "t3-mcp-hive": "ollama"
  },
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

export function loadPersistedWorkspace(storage?: StorageLike | null): PersistedWorkspace | null {
  const s = getStorage(storage);
  if (!s) return null;
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    if (parsed.version !== 1) return null;
    return {
      version: 1,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : undefined,
      facts: Array.isArray(parsed.facts) ? parsed.facts : undefined,
      providers: Array.isArray(parsed.providers) ? parsed.providers : undefined,
      tiers: Array.isArray(parsed.tiers) ? parsed.tiers : undefined,
      mcps: Array.isArray(parsed.mcps) ? parsed.mcps : undefined,
      automations: Array.isArray(parsed.automations) ? parsed.automations : undefined,
      spawnedAgents: Array.isArray(parsed.spawnedAgents) ? parsed.spawnedAgents : undefined,
      settings: parsed.settings
        ? {
            ...DEFAULT_SETTINGS,
            ...parsed.settings,
            // Migrate legacy untouched v1 workspaces from "supervised" to hands-off "full-access" once
            defaultPermissionMode:
              !parsed.settings.supervisionDefaultV2 && parsed.settings.defaultPermissionMode === "supervised"
                ? "full-access"
                : (parsed.settings.defaultPermissionMode ?? DEFAULT_SETTINGS.defaultPermissionMode),
            supervisionDefaultV2: true,
            repoDefaultProviders: {
              ...DEFAULT_SETTINGS.repoDefaultProviders,
              ...(parsed.settings.repoDefaultProviders ?? {})
            },
            floorDisplayNames: {
              ...(parsed.settings.floorDisplayNames ?? {})
            },
            serverProfiles:
              Array.isArray(parsed.settings.serverProfiles) && parsed.settings.serverProfiles.length > 0
                ? parsed.settings.serverProfiles
                : DEFAULT_SERVER_PROFILES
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
