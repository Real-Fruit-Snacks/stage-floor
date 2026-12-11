import { DESKS, type DeskStation } from "./collision.ts";
import type { FloorAgent, FloorLayoutOverride, SkyMode, WorldId } from "../transport/types";

/**
 * Resolves the effective architectural world palette from `skyMode`:
 * - `"auto"`: tracks local wall-clock hour (Dawn 05-08 -> loft, Daylight 09-16 -> studio, Dusk 17-20 -> bridge, Night 21-04 -> bunker)
 * - explicit WorldId: returns that manual world override.
 */
export function resolveEffectiveWorldId(skyMode: SkyMode | undefined, fallback: WorldId, hour = new Date().getHours()): WorldId {
  if (skyMode && skyMode !== "auto") return skyMode;
  if (skyMode === "auto") {
    if (hour >= 5 && hour <= 8) return "loft";
    if (hour >= 9 && hour <= 16) return "studio";
    if (hour >= 17 && hour <= 20) return "bridge";
    return "bunker";
  }
  return fallback;
}

export const BULLPEN_SAFE_BOUNDS = {
  minX: 52,
  maxX: 252,
  minY: 164,
  maxY: 235
} as const;

/**
 * Validates and clamps a desk seat coordinate to stay inside the walkable Bullpen safe zone,
 * guaranteeing doorways and A* corridors remain unobstructed.
 */
export function validateDeskPosition(x: number, y: number): { x: number; y: number } {
  const cx = Number.isFinite(x) ? Math.round(x) : DESKS[0].seatX;
  const cy = Number.isFinite(y) ? Math.round(y) : DESKS[0].seatY;
  return {
    x: Math.max(BULLPEN_SAFE_BOUNDS.minX, Math.min(BULLPEN_SAFE_BOUNDS.maxX, cx)),
    y: Math.max(BULLPEN_SAFE_BOUNDS.minY, Math.min(BULLPEN_SAFE_BOUNDS.maxY, cy))
  };
}

export interface FloorLayoutPreset {
  id: string;
  label: string;
  hint: string;
  deskPositions: Record<string, { x: number; y: number }>;
}

export const FLOOR_LAYOUT_PRESETS: FloorLayoutPreset[] = [
  {
    id: "standard",
    label: "Standard Bullpen",
    hint: "Default 3x2 studio desks",
    deskPositions: Object.fromEntries(DESKS.map((d) => [d.id, { x: d.seatX, y: d.seatY }]))
  },
  {
    id: "paired-pods",
    label: "Paired Pods",
    hint: "Tightly paired engineering pods",
    deskPositions: {
      [DESKS[0]?.id ?? "bay-arch"]: { x: 64, y: 168 },
      [DESKS[1]?.id ?? "bay-ver"]: { x: 126, y: 168 },
      [DESKS[2]?.id ?? "bay-des"]: { x: 240, y: 168 },
      [DESKS[3]?.id ?? "bay-vac1"]: { x: 64, y: 232 },
      [DESKS[4]?.id ?? "bay-scr"]: { x: 126, y: 232 },
      [DESKS[5]?.id ?? "bay-vac2"]: { x: 240, y: 232 }
    }
  },
  {
    id: "u-formation",
    label: "U-Formation",
    hint: "Open central collaboration aisle",
    deskPositions: {
      [DESKS[0]?.id ?? "bay-arch"]: { x: 58, y: 168 },
      [DESKS[1]?.id ?? "bay-ver"]: { x: 152, y: 166 },
      [DESKS[2]?.id ?? "bay-des"]: { x: 246, y: 168 },
      [DESKS[3]?.id ?? "bay-vac1"]: { x: 58, y: 232 },
      [DESKS[4]?.id ?? "bay-scr"]: { x: 152, y: 234 },
      [DESKS[5]?.id ?? "bay-vac2"]: { x: 246, y: 232 }
    }
  },
  {
    id: "wide-studio",
    label: "Wide Studio",
    hint: "Spread across bullpen width",
    deskPositions: {
      [DESKS[0]?.id ?? "bay-arch"]: { x: 56, y: 170 },
      [DESKS[1]?.id ?? "bay-ver"]: { x: 150, y: 170 },
      [DESKS[2]?.id ?? "bay-des"]: { x: 248, y: 170 },
      [DESKS[3]?.id ?? "bay-vac1"]: { x: 80, y: 233 },
      [DESKS[4]?.id ?? "bay-scr"]: { x: 174, y: 233 },
      [DESKS[5]?.id ?? "bay-vac2"]: { x: 248, y: 233 }
    }
  }
];

/**
 * Produces a physical DeskStation[] array with validated user layout overrides applied
 * so bullpen desks, monitors, chairs, seated agents, and the A* collision grid all stay aligned.
 */
export function buildCustomDesks(layout?: FloorLayoutOverride): DeskStation[] {
  if (!layout?.deskPositions || Object.keys(layout.deskPositions).length === 0) {
    return DESKS;
  }
  return DESKS.map((d) => {
    const ov = layout.deskPositions?.[d.id];
    if (!ov) return d;
    const safe = validateDeskPosition(ov.x, ov.y);
    return {
      ...d,
      x: safe.x,
      y: safe.y - 11,
      seatX: safe.x,
      seatY: safe.y,
      exitX: safe.x,
      exitY: Math.min(248, safe.y + 16)
    };
  });
}

/**
 * Applies a persisted FloorLayoutOverride to bullpen agents (clamped safely for A* navigation).
 */
export function applyFloorLayoutToAgents(
  agents: FloorAgent[],
  layout?: FloorLayoutOverride
): FloorAgent[] {
  if (!layout?.deskPositions || Object.keys(layout.deskPositions).length === 0) {
    return agents;
  }
  return agents.map((ag) => {
    if (ag.seatType !== "bullpen" || !ag.deskId) return ag;
    const pos = layout.deskPositions?.[ag.deskId];
    if (!pos) return ag;
    const safe = validateDeskPosition(pos.x, pos.y);
    return {
      ...ag,
      seatX: safe.x,
      seatY: safe.y,
      exitX: safe.x,
      exitY: Math.min(234, safe.y + 18)
    };
  });
}
