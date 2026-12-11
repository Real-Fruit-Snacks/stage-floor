import { DESKS } from "./collision.ts";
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
  minX: 46,
  maxX: 306,
  minY: 150,
  maxY: 236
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
      [DESKS[0]?.id ?? "bay-arch"]: { x: 64, y: 162 },
      [DESKS[1]?.id ?? "bay-ver"]: { x: 118, y: 162 },
      [DESKS[2]?.id ?? "bay-des"]: { x: 224, y: 162 },
      [DESKS[3]?.id ?? "bay-scr"]: { x: 278, y: 162 },
      [DESKS[4]?.id ?? "bay-5"]: { x: 118, y: 214 },
      [DESKS[5]?.id ?? "bay-6"]: { x: 224, y: 214 }
    }
  },
  {
    id: "u-formation",
    label: "U-Formation",
    hint: "Open central collaboration aisle",
    deskPositions: {
      [DESKS[0]?.id ?? "bay-arch"]: { x: 58, y: 158 },
      [DESKS[1]?.id ?? "bay-ver"]: { x: 58, y: 212 },
      [DESKS[2]?.id ?? "bay-des"]: { x: 174, y: 216 },
      [DESKS[3]?.id ?? "bay-scr"]: { x: 292, y: 212 },
      [DESKS[4]?.id ?? "bay-5"]: { x: 292, y: 158 },
      [DESKS[5]?.id ?? "bay-6"]: { x: 174, y: 158 }
    }
  },
  {
    id: "wide-studio",
    label: "Wide Studio",
    hint: "Spread across bullpen width",
    deskPositions: {
      [DESKS[0]?.id ?? "bay-arch"]: { x: 56, y: 168 },
      [DESKS[1]?.id ?? "bay-ver"]: { x: 134, y: 168 },
      [DESKS[2]?.id ?? "bay-des"]: { x: 214, y: 168 },
      [DESKS[3]?.id ?? "bay-scr"]: { x: 294, y: 168 },
      [DESKS[4]?.id ?? "bay-5"]: { x: 110, y: 216 },
      [DESKS[5]?.id ?? "bay-6"]: { x: 240, y: 216 }
    }
  }
];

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
