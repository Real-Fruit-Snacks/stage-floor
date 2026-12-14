import type { AgentAppearance, AgentState, FacingDir, FloorAgent, WorldId } from "../transport/types";
import { DESKS, WALLS, WAR_ROOM_SEATS, VW, VH, type DeskStation } from "./collision.ts";
import { drawBullpenDeskHands, drawSouthDeskHands, drawTallCrewSprite, getMouseOffset } from "./sprites-tall.ts";
import { computeFloorWingLayout, type RepoSuiteSummary } from "./suites.ts";

export interface WarRoomOccupant {
  agent: FloorAgent;
  x: number;
  y: number;
  dir: FacingDir;
  state: AgentState;
  seated: boolean;
}

export interface SuiteRenderOptions {
  repo: string;
  floorLabel: string;
  accent: string;
  rugA: string;
  rugB: string;
  rugTrim: string;
  windowHorizon: string;
  primaryBranch: string;
  hasReceptionist: boolean;
}

const INK = "#14111D";

export interface WorldThemePalette {
  light: boolean;
  voidBg: string;
  frameOut: string;
  carpetA: string;
  carpetB: string;
  carpetSeam: string;
  woodA: string;
  woodB: string;
  woodC: string;
  woodSeam: string;
  tileA: string;
  tileB: string;
  tileSeam: string;
  wallCap: string;
  wallUpper: string;
  wallWain: string;
  wallTrim: string;
  deskTop: string;
  deskHi: string;
  deskFront: string;
  deskLeg: string;
  confTop: string;
  confFront: string;
  chair: string;
  chairHi: string;
  chairSh: string;
  rugA: string;
  rugB: string;
  rugTrim: string;
  cabinet: string;
  cabinetSh: string;
  ao: string;
  sunBeam: string;
  bubbleBg: string;
  bubbleOut: string;
  bubbleInk: string;
}

export function getWorldPalette(worldId: WorldId, isLight: boolean): WorldThemePalette {
  if (worldId === "bridge") {
    return isLight
      ? {
          light: true, voidBg: "#DCE4EE", frameOut: "#8B98A8", carpetA: "#D7E0EA", carpetB: "#CDD8E4", carpetSeam: "#B8C5D4",
          woodA: "#C9D4E0", woodB: "#BCC8D6", woodC: "#D3DDE8", woodSeam: "#9EADBE",
          tileA: "#E6EBF1", tileB: "#DBE2EA", tileSeam: "#C4CED9",
          wallCap: "#FFFFFF", wallUpper: "#EDF2F7", wallWain: "#D5DEE9", wallTrim: "#B0BDCE",
          deskTop: "#BCC8D6", deskHi: "#D6E0EC", deskFront: "#8797AA", deskLeg: "#394454",
          confTop: "#B0BECD", confFront: "#7C8DA1",
          chair: "#1F547A", chairHi: "#3A7BAE", chairSh: "#12324A",
          rugA: "#1F547A", rugB: "#163F5E", rugTrim: "#F06E2B",
          cabinet: "#E0E6EE", cabinetSh: "#B2BCC9", ao: "rgba(18,22,32,0.14)", sunBeam: "rgba(116,184,232,0.20)",
          bubbleBg: "#FFFFFF", bubbleOut: "#7E8C9E", bubbleInk: "#121417"
        }
      : {
          light: false, voidBg: "#050507", frameOut: "#14111D", carpetA: "#12161F", carpetB: "#0E121A", carpetSeam: "#1C2330",
          woodA: "#18202B", woodB: "#131A24", woodC: "#1F2936", woodSeam: "#0D1219",
          tileA: "#161922", tileB: "#12151D", tileSeam: "#202533",
          wallCap: "#343B4A", wallUpper: "#1E2430", wallWain: "#161B24", wallTrim: "#2B3445",
          deskTop: "#27303E", deskHi: "#3A475C", deskFront: "#1A202B", deskLeg: "#12161F",
          confTop: "#242D3B", confFront: "#181E28",
          chair: "#1F547A", chairHi: "#3575A4", chairSh: "#112D44",
          rugA: "#183E5C", rugB: "#112E45", rugTrim: "#F06E2B",
          cabinet: "#232938", cabinetSh: "#181C26", ao: "rgba(0,0,0,0.40)", sunBeam: "rgba(116,184,232,0.10)",
          bubbleBg: "#12131A", bubbleOut: "#464D62", bubbleInk: "#F2F3F7"
        };
  }
  if (worldId === "loft") {
    return isLight
      ? {
          light: true, voidBg: "#E6E0D7", frameOut: "#A2988C", carpetA: "#EAE4DA", carpetB: "#E1D9CC", carpetSeam: "#CEC4B5",
          woodA: "#DFC39D", woodB: "#D3B287", woodC: "#E7CEAC", woodSeam: "#B89368",
          tileA: "#EFEAE2", tileB: "#E5DFD6", tileSeam: "#CEC6BB",
          wallCap: "#FFFFFF", wallUpper: "#F7F3EC", wallWain: "#E6DFD5", wallTrim: "#C9C0B4",
          deskTop: "#C99A6E", deskHi: "#DFB184", deskFront: "#976D47", deskLeg: "#3E3835",
          confTop: "#BC8C60", confFront: "#88603E",
          chair: "#26465E", chairHi: "#3D6F94", chairSh: "#182D3E",
          rugA: "#1F4F73", rugB: "#183F5C", rugTrim: "#F06E2B",
          cabinet: "#E8E1D7", cabinetSh: "#C2B9AC", ao: "rgba(24,18,14,0.13)", sunBeam: "rgba(255,214,160,0.22)",
          bubbleBg: "#FFFFFF", bubbleOut: "#8B8176", bubbleInk: "#121417"
        }
      : {
          light: false, voidBg: "#050507", frameOut: "#14111D", carpetA: "#191514", carpetB: "#151211", carpetSeam: "#241E1C",
          woodA: "#33251D", woodB: "#2B1F18", woodC: "#3C2C23", woodSeam: "#1C1410",
          tileA: "#1D1918", tileB: "#181514", tileSeam: "#282220",
          wallCap: "#3B3330", wallUpper: "#26201E", wallWain: "#1C1816", wallTrim: "#332C29",
          deskTop: "#4E3A2C", deskHi: "#664C3A", deskFront: "#33251C", deskLeg: "#1E1918",
          confTop: "#443227", confFront: "#2C2018",
          chair: "#1F547A", chairHi: "#3575A4", chairSh: "#12324A",
          rugA: "#173A54", rugB: "#112B40", rugTrim: "#F06E2B",
          cabinet: "#2D2726", cabinetSh: "#1F1B1A", ao: "rgba(0,0,0,0.38)", sunBeam: "rgba(240,110,43,0.10)",
          bubbleBg: "#141214", bubbleOut: "#4C4442", bubbleInk: "#F2F3F7"
        };
  }
  if (worldId === "bunker") {
    return isLight
      ? {
          light: true, voidBg: "#DCE2E8", frameOut: "#8D98A6", carpetA: "#DFE4EA", carpetB: "#D6DCE3", carpetSeam: "#C2CAD4",
          woodA: "#CBD1DA", woodB: "#BFC7D1", woodC: "#D6DCE4", woodSeam: "#A3ACB8",
          tileA: "#E7EBF0", tileB: "#DCE1E8", tileSeam: "#C5CDD7",
          wallCap: "#FFFFFF", wallUpper: "#EFF3F7", wallWain: "#D8DFE7", wallTrim: "#B4BEC9",
          deskTop: "#BAC3CF", deskHi: "#D3DBE4", deskFront: "#8B95A3", deskLeg: "#343A46",
          confTop: "#ADB7C4", confFront: "#7F8A98",
          chair: "#1F547A", chairHi: "#3A7BAE", chairSh: "#12324A",
          rugA: "#243748", rugB: "#1B2A38", rugTrim: "#F06E2B",
          cabinet: "#DFE4EC", cabinetSh: "#B0B9C5", ao: "rgba(18,22,32,0.14)", sunBeam: "rgba(240,110,43,0.15)",
          bubbleBg: "#FFFFFF", bubbleOut: "#7E8998", bubbleInk: "#121417"
        }
      : {
          light: false, voidBg: "#050507", frameOut: "#14111D", carpetA: "#121317", carpetB: "#0E0F13", carpetSeam: "#1B1D24",
          woodA: "#1B1D23", woodB: "#16181E", woodC: "#21242B", woodSeam: "#101116",
          tileA: "#15161B", tileB: "#111217", tileSeam: "#1E2028",
          wallCap: "#32343F", wallUpper: "#1E2028", wallWain: "#15171D", wallTrim: "#2B2D38",
          deskTop: "#2A2D38", deskHi: "#3D4252", deskFront: "#1C1E26", deskLeg: "#121319",
          confTop: "#252832", confFront: "#181A22",
          chair: "#1F547A", chairHi: "#3575A4", chairSh: "#12324A",
          rugA: "#17344B", rugB: "#112738", rugTrim: "#F06E2B",
          cabinet: "#242730", cabinetSh: "#181A21", ao: "rgba(0,0,0,0.40)", sunBeam: "rgba(240,110,43,0.09)",
          bubbleBg: "#111116", bubbleOut: "#424554", bubbleInk: "#F2F3F7"
        };
  }
  // Default: Cyclorama Studio (LX 512 Alabaster Day vs LX 263 Beacon Horizon)
  return isLight
    ? {
        light: true, voidBg: "#DCE3EC", frameOut: "#8B97A6", carpetA: "#DDE6E4", carpetB: "#D4DFDC", carpetSeam: "#C2D0CC",
        woodA: "#E2C6A1", woodB: "#D6B68C", woodC: "#EAD1B0", woodSeam: "#BA956C",
        tileA: "#ECF0F5", tileB: "#E2E7EE", tileSeam: "#CCD4DF",
        wallCap: "#FFFFFF", wallUpper: "#F3F6FA", wallWain: "#DCE3EC", wallTrim: "#B9C4D2",
        deskTop: "#CFA57A", deskHi: "#E4BF96", deskFront: "#9D744D", deskLeg: "#424854",
        confTop: "#C29467", confFront: "#8C6440",
        chair: "#234C6A", chairHi: "#3B749E", chairSh: "#163145",
        rugA: "#1F547A", rugB: "#174160", rugTrim: "#F06E2B",
        cabinet: "#E4E9F0", cabinetSh: "#B6C0CE", ao: "rgba(18,22,32,0.13)", sunBeam: "rgba(255,220,168,0.22)",
        bubbleBg: "#FFFFFF", bubbleOut: "#8694A6", bubbleInk: "#121417"
      }
    : {
        light: false, voidBg: "#050507", frameOut: "#14111D", carpetA: "#171A20", carpetB: "#14171D", carpetSeam: "#1E222B",
        woodA: "#2D231E", woodB: "#261D19", woodC: "#342822", woodSeam: "#1A1411",
        tileA: "#1B1D23", tileB: "#17191F", tileSeam: "#23262F",
        wallCap: "#353744", wallUpper: "#22242E", wallWain: "#191B23", wallTrim: "#2E313E",
        deskTop: "#44362D", deskHi: "#59473B", deskFront: "#2C221C", deskLeg: "#1C1E26",
        confTop: "#3B2E26", confFront: "#261D18",
        chair: "#1F547A", chairHi: "#3575A4", chairSh: "#12324A",
        rugA: "#163852", rugB: "#112B40", rugTrim: "#F06E2B",
        cabinet: "#282B36", cabinetSh: "#1B1D26", ao: "rgba(0,0,0,0.36)", sunBeam: "rgba(240,110,43,0.085)",
        bubbleBg: "#121218", bubbleOut: "#46495A", bubbleInk: "#F2F3F7"
      };
}

export function drawWall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, hc: number, hf: number, p: WorldThemePalette) {
  ctx.fillStyle = p.ao; ctx.fillRect(x, y + hc + hf, w, 5);
  ctx.fillStyle = INK; ctx.fillRect(x, y, w, hc + hf);
  ctx.fillStyle = p.wallCap; ctx.fillRect(x + 1, y + 1, w - 2, hc - 2);
  if (hf > 4) {
    ctx.fillStyle = p.wallUpper; ctx.fillRect(x + 1, y + hc, w - 2, hf - 1);
    ctx.fillStyle = p.wallTrim; ctx.fillRect(x + 1, y + hc + Math.floor(hf * 0.55), w - 2, 1);
    ctx.fillStyle = p.wallWain; ctx.fillRect(x + 1, y + hc + Math.floor(hf * 0.55) + 1, w - 2, hf - Math.floor(hf * 0.55) - 3);
  }
}

/** Architectural north-south partition wall (top-down cap + side depth, zero horizontal wainscot glitch). */
export function drawVerticalWall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, p: WorldThemePalette) {
  ctx.fillStyle = p.ao; ctx.fillRect(x + w, y + 2, 3, Math.max(0, h - 2));
  ctx.fillStyle = INK; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = p.wallCap; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillStyle = p.wallTrim; ctx.fillRect(x + w - 2, y + 1, 1, h - 2);
  ctx.fillStyle = p.wallUpper; ctx.fillRect(x + 2, y + 2, Math.max(1, w - 5), h - 4);
}

/** Enclosed glass-and-steel Server Room (MDF closet) partition wall with cool tinted glass & anodized mullions. */
export function drawServerGlassWall(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, p: WorldThemePalette) {
  ctx.fillStyle = p.ao; ctx.fillRect(x, y + h, w, 4);
  ctx.fillStyle = INK; ctx.fillRect(x, y, w, h);
  // Top anodized steel header rail
  ctx.fillStyle = p.light ? "#525D6E" : "#3A4252";
  ctx.fillRect(x + 1, y + 1, w - 2, 3);
  ctx.fillStyle = p.light ? "#8593A6" : "#626E84";
  ctx.fillRect(x + 1, y + 1, w - 2, 1);
  // Tinted server-room safety glass panes
  ctx.fillStyle = p.light ? "#7FB2D4" : "#16334A";
  ctx.fillRect(x + 1, y + 4, w - 2, h - 6);
  ctx.fillStyle = p.light ? "#B4D8EE" : "#245478";
  ctx.fillRect(x + 2, y + 5, w - 4, 2);
  // Subtle diagonal glass reflections + vertical steel mullions every 22px
  for (let mx = x + 6; mx < x + w - 5; mx += 14) {
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(mx, y + 5, 3, 1);
    ctx.fillRect(mx - 1, y + 6, 3, 1);
    ctx.fillRect(mx - 2, y + 7, 2, 1);
  }
  for (let mx = x + 22; mx < x + w - 4; mx += 22) {
    ctx.fillStyle = INK; ctx.fillRect(mx, y + 3, 2, h - 4);
    ctx.fillStyle = p.light ? "#687689" : "#4A5468"; ctx.fillRect(mx, y + 4, 1, h - 6);
  }
  // Bottom steel kickplate rail
  ctx.fillStyle = p.light ? "#5D697A" : "#2D3442";
  ctx.fillRect(x + 1, y + h - 2, w - 2, 1);
}

/** Local-clock time-of-day sky stops for the studio north windows (dawn, daylight, golden hour, night studio). */
export function getStudioSkyStops(
  hour: number,
  isLight: boolean,
  suiteHorizon: string
): { top: string; mid: string; horizon: string; glow: string; isNight: boolean } {
  if (hour >= 20 || hour < 5) {
    return isLight
      ? { top: "#274970", mid: "#517CA6", horizon: "#A8C6E0", glow: suiteHorizon, isNight: false }
      : { top: "#050A14", mid: "#0C1930", horizon: "#1A3356", glow: "#284B78", isNight: true };
  }
  if (hour >= 17 && hour < 20) {
    return isLight
      ? { top: "#386FA4", mid: "#7EA8CE", horizon: "#E2C3B2", glow: suiteHorizon, isNight: false }
      : { top: "#101E38", mid: "#283B5E", horizon: "#5C4752", glow: suiteHorizon, isNight: false };
  }
  if (hour >= 9 && hour < 17) {
    return isLight
      ? { top: "#3F87C4", mid: "#7FB9E6", horizon: "#C8E4F7", glow: "#EDF6FC", isNight: false }
      : { top: "#123C63", mid: "#266391", horizon: "#5696C8", glow: "#8CC1E8", isNight: false };
  }
  return isLight
    ? { top: "#488CC4", mid: "#8EC3E8", horizon: "#DCE8F4", glow: suiteHorizon, isNight: false }
    : { top: "#0F2B47", mid: "#1F5078", horizon: "#4F6B88", glow: suiteHorizon, isNight: false };
}

export interface StudioWindowSpec {
  x: number;
  w: number;
  bays: number;
  roomMinX: number;
  roomMaxX: number;
  kind: "studio" | "server";
}

/**
 * Architectural recessed studio window with anodized casing, vertical multi-stop sky,
 * distant skyline silhouette, roller-shade valance, transom + mullions, specular glass
 * sheen, beveled stone/aluminum sill, and pane-split floor light shafts.
 */
export function drawArchitecturalWindow(
  ctx: CanvasRenderingContext2D,
  win: StudioWindowSpec,
  sky: ReturnType<typeof getStudioSkyStops>,
  p: WorldThemePalette,
  index: number
) {
  const { x: wx, w: ww, bays, roomMinX, roomMaxX, kind } = win;
  // North wall face starts strictly at y=14 (wallCap occupies y=9..12, cap border y=13)
  const wy = 15;
  const wh = 16;
  const transomY = wy + 4; // y=19 — clean 1px horizontal transom below valance (y=15..16) & upper transom lite (y=17..18)

  // 1. Recessed outer frame border strictly on wall face (y=14..30; zero bleed onto wallCap y<=13)
  ctx.fillStyle = INK;
  ctx.fillRect(wx - 2, wy - 1, ww + 4, wh + 2);

  // 2. Anodized aluminum side jamb bevels & top inner casing
  const frameOuter = p.light ? "#7A8798" : "#444E61";
  const frameHi = p.light ? "#AEBAC8" : "#62708A";
  ctx.fillStyle = frameOuter;
  ctx.fillRect(wx - 1, wy, ww + 2, wh);
  ctx.fillStyle = frameHi;
  ctx.fillRect(wx - 1, wy, 1, wh);

  // 3. True vertical sky gradient inside the recessed glazing
  const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
  g.addColorStop(0, sky.top);
  g.addColorStop(0.52, sky.mid);
  g.addColorStop(0.84, sky.horizon);
  g.addColorStop(1, sky.glow);
  ctx.fillStyle = g;
  ctx.fillRect(wx, wy, ww, wh);

  // Server room subtle cool architectural tint
  if (kind === "server") {
    ctx.fillStyle = p.light ? "rgba(180,214,238,0.22)" : "rgba(18,48,74,0.26)";
    ctx.fillRect(wx, wy, ww, wh);
  }

  // 4. Exterior sky / horizon scene — positioned strictly in clear sky bands (upper transom y=17..18 or lower pane y=20..24)
  if (sky.isNight) {
    // Upper transom stars (y=17) & lower panoramic pane stars (y=21..23) — zero transom collision
    ctx.fillStyle = "rgba(232,242,255,0.85)";
    ctx.fillRect(wx + 5 + ((index * 5) % 8), wy + 2, 1, 1);
    ctx.fillRect(wx + ww - 7 - ((index * 3) % 6), wy + 6, 1, 1);
    ctx.fillStyle = "rgba(180,210,248,0.60)";
    ctx.fillRect(wx + Math.floor(ww * 0.34), wy + 7, 1, 1);
    ctx.fillRect(wx + Math.floor(ww * 0.68), wy + 2, 1, 1);
    if (index === 1) {
      // Unobstructed pixel crescent moon in lower panoramic right pane (y=21..24, strictly below transomY=19)
      ctx.fillStyle = "#F4F7FC";
      ctx.fillRect(wx + 27, wy + 6, 2, 1);
      ctx.fillRect(wx + 26, wy + 7, 2, 2);
      ctx.fillRect(wx + 27, wy + 9, 2, 1);
      ctx.fillStyle = sky.mid;
      ctx.fillRect(wx + 28, wy + 7, 1, 2);
    }
  } else {
    // Soft high-altitude studio clouds strictly inside the lower panoramic pane (y=21..23, zero transom bisect)
    ctx.fillStyle = p.light ? "rgba(255,255,255,0.54)" : "rgba(255,244,232,0.24)";
    const c1 = wx + 4 + ((index * 7) % 10);
    ctx.fillRect(c1, wy + 7, 8, 1);
    ctx.fillRect(c1 + 2, wy + 6, 4, 1);
    const c2 = wx + Math.floor(ww * 0.56);
    ctx.fillRect(c2, wy + 8, 9, 1);
    ctx.fillRect(c2 + 2, wy + 7, 5, 1);
  }

  // The three studio windows look across the same alpine lake. Leave the
  // night crescent above the ridge and the middle mullion clear of the sun.
  if (kind === "studio") {
    if (!sky.isNight && index === 1) {
      ctx.fillStyle = "#FFD080";
      ctx.fillRect(wx + 26, wy + 6, 4, 1);
      ctx.fillRect(wx + 25, wy + 7, 6, 1);
      ctx.fillStyle = "#FF9752";
      ctx.fillRect(wx + 24, wy + 8, 8, 2);
      ctx.fillStyle = "#F06E2B";
      ctx.fillRect(wx + 25, wy + 11, 6, 1);
    }
    const ridge = [3, 4, 6, 7, 5, 4, 3, 4, 5, 3, 2, 2, 1, 1, 2, 3, 4, 6, 5, 4, 6, 7, 5, 4, 3, 4];
    for (let dx = 0; dx < ww; dx++) {
      const u = index * 8 + dx * 8 / ww;
      const j = Math.floor(u);
      const h = Math.round(ridge[j] + (ridge[j + 1] - ridge[j]) * (u - j));
      const top = wy + wh - h;
      ctx.fillStyle = sky.isNight ? "#1F4164" : p.light ? "#6799BC" : "#355E84";
      ctx.fillRect(wx + dx, top, 1, h);
      if (h >= 5 && ridge[j] < ridge[j + 1]) {
        ctx.fillStyle = sky.isNight ? "#527598" : "#E1F1FA";
        ctx.fillRect(wx + dx, top, 1, 1);
      }
      ctx.fillStyle = sky.isNight ? "#09152B" : "#173653";
      if (h > 1) ctx.fillRect(wx + dx, top + 1, 1, h - 1);
    }
    if (index === 1) {
      ctx.fillStyle = sky.isNight ? "#88B8D7" : "#FFB869";
      ctx.fillRect(wx + 26, wy + 13, 5, 1);
      ctx.fillRect(wx + 25, wy + 15, 3, 1);
    }
  } else {
    // A few distant office lights beyond the racks.
    const heights = [3, 5, 4, 5, 3, 5, 4, 5, 3, 4, 5, 3];
    for (let bx = 0, bi = 0; bx < ww; bx += 5, bi++) {
      const bw = Math.min(5, ww - bx);
      const bh = heights[(bi + index * 3) % heights.length];
      ctx.fillStyle = sky.isNight ? (bi % 2 ? "#08101C" : "#0D1829") : (bi % 2 ? "#264761" : "#396080");
      ctx.fillRect(wx + bx, wy + wh - bh, bw, bh);
      if (sky.isNight && bh >= 5 && bw >= 4) {
        ctx.fillStyle = (bi + index) % 3 === 0 ? "#F0AA4C" : "#74B8E8";
        ctx.fillRect(wx + bx + 1, wy + wh - bh + 1, 1, 1);
        ctx.fillRect(wx + bx + 3, wy + wh - bh + 3, 1, 1);
      }
    }
  }

  // 5. Recessed inner jamb shadow + compact architectural roller-shade valance (y=15..16)
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(wx, wy, 1, wh);
  ctx.fillStyle = p.light ? "#DCE4EE" : "#252B38";
  ctx.fillRect(wx, wy, ww, 1);
  ctx.fillStyle = p.light ? "#8C98A9" : "#4A5468";
  ctx.fillRect(wx, wy + 1, ww, 1);
  // Subtle shade pull-chain bead on right edge of conference windows
  if (kind === "studio") {
    ctx.fillStyle = p.light ? "#707D8F" : "#6A768C";
    ctx.fillRect(wx + ww - 2, wy + 2, 1, 5);
    ctx.fillStyle = p.light ? "#FFFFFF" : "#A2AFC4";
    ctx.fillRect(wx + ww - 2, wy + 7, 1, 1);
  }

  // 6. Clean diagonal specular glazing highlights in lower panoramic panes (y=21..26)
  const bayW = ww / bays;
  const sheen = p.light ? "rgba(255,255,255,0.30)" : "rgba(255,255,255,0.14)";
  ctx.fillStyle = sheen;
  for (let b = 0; b < bays; b++) {
    const bx = Math.round(wx + b * bayW);
    for (let s = 0; s < 5; s++) {
      ctx.fillRect(bx + 3 + s, wy + 10 - s, 2, 1);
    }
    for (let s = 0; s < 3; s++) {
      ctx.fillRect(bx + 9 + s, wy + 12 - s, 1, 1);
    }
  }

  // 7. Crisp 1px anodized horizontal transom rail (y=19) + vertical mullions
  ctx.fillStyle = frameHi;
  ctx.fillRect(wx, transomY, ww, 1);

  for (let b = 1; b < bays; b++) {
    const mx = Math.round(wx + b * bayW) - 1;
    ctx.fillStyle = INK;
    ctx.fillRect(mx, wy, 2, wh);
    ctx.fillStyle = frameHi;
    ctx.fillRect(mx, wy, 1, wh);
  }

  // 8. Substantial beveled architectural window sill (y=31..33) + cast wall shadow on conference wall
  if (kind !== "server") {
    ctx.fillStyle = p.ao;
    ctx.fillRect(wx - 2, wy + wh + 3, ww + 4, 2);
  }
  ctx.fillStyle = INK;
  ctx.fillRect(wx - 3, wy + wh, ww + 6, 3);
  ctx.fillStyle = p.light ? "#FFFFFF" : "#647088";
  ctx.fillRect(wx - 2, wy + wh, ww + 4, 1);
  ctx.fillStyle = p.light ? "#AAB7C7" : "#3A4252";
  ctx.fillRect(wx - 2, wy + wh + 1, ww + 4, 1);

  // 9. Pane-split atmospheric floor light shafts (strictly clipped inside room bounds)
  ctx.save();
  ctx.beginPath();
  ctx.rect(roomMinX, 36, roomMaxX - roomMinX, 28);
  ctx.clip();
  const bg = ctx.createLinearGradient(wx, 36, wx, 64);
  bg.addColorStop(0, sky.isNight ? "rgba(116,184,232,0.085)" : p.sunBeam);
  bg.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = bg;
  for (let b = 0; b < bays; b++) {
    const px1 = Math.round(wx + b * bayW) + (b === 0 ? 0 : 1);
    const px2 = Math.round(wx + (b + 1) * bayW) - (b === bays - 1 ? 0 : 1);
    ctx.beginPath();
    ctx.moveTo(px1, 36);
    ctx.lineTo(px2, 36);
    ctx.lineTo(px2 + 7, 64);
    ctx.lineTo(px1 + 5, 64);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
  /** Compact under-desk / office steel mesh wastebasket (with optional crumpled paper). */
export function drawTrashCan(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  p: WorldThemePalette,
  variant: "mesh" | "recycle" = "mesh",
  hasPaper = false
) {
  ctx.fillStyle = p.ao; ctx.fillRect(x, y + 7, 8, 2);
  ctx.fillStyle = INK; ctx.fillRect(x, y, 8, 8);
  const body = variant === "recycle" ? "#1E5B88" : (p.light ? "#566070" : "#343A48");
  const hi = variant === "recycle" ? "#4A93C6" : (p.light ? "#7C8798" : "#4E576B");
  const inner = variant === "recycle" ? "#123A58" : "#181C24";
  ctx.fillStyle = body; ctx.fillRect(x + 1, y + 2, 6, 5);
  ctx.fillStyle = hi; ctx.fillRect(x + 1, y + 1, 6, 1);
  ctx.fillStyle = inner; ctx.fillRect(x + 2, y + 2, 4, 2);
  // Subtle mesh vertical ribs or recycling emblem dot
  if (variant === "recycle") {
    ctx.fillStyle = "#DCEAF7"; ctx.fillRect(x + 3, y + 5, 2, 1);
  } else {
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.fillRect(x + 2, y + 4, 1, 3);
    ctx.fillRect(x + 5, y + 4, 1, 3);
  }
  if (hasPaper) {
    ctx.fillStyle = "#E8EEF5"; ctx.fillRect(x + 2, y + 1, 2, 2);
    ctx.fillStyle = "#C5D0DC"; ctx.fillRect(x + 4, y + 2, 2, 1);
  }
}

/** Break-nook dual Trash (charcoal) + Recycling (steel-blue) station. */
export function drawDualBreakBins(ctx: CanvasRenderingContext2D, x: number, y: number, p: WorldThemePalette) {
  drawTrashCan(ctx, x, y, p, "mesh", true);
  drawTrashCan(ctx, x + 8, y, p, "recycle", false);
}

/** Front-facing touching dual monitors (for North-facing bullpen crew whose backs face us). */
export function drawTouchingDualMonitors(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  roleL: DeskStation["roleL"],
  roleR: DeskStation["roleR"],
  state: AgentState | "vacant",
  tSec: number
) {
  ctx.fillStyle = "#2E3342"; ctx.fillRect(cx - 2, topY + 11, 4, 3);
  ctx.fillStyle = "#485066"; ctx.fillRect(cx - 6, topY + 13, 12, 2);

  const mw = 16;
  const mh = 11;
  const drawHalf = (mx: number, role: DeskStation["roleL"], isRight: boolean) => {
    ctx.fillStyle = INK; ctx.fillRect(mx, topY, mw + (isRight ? 1 : 0), mh);
    ctx.fillStyle = "#06080D"; ctx.fillRect(mx + 1, topY + 1, mw - 1 - (isRight ? 0 : 1), mh - 2);
    ctx.fillStyle = "rgba(255,255,255,0.14)"; ctx.fillRect(mx + 1, topY + 1, 2, 1);
    const iw = mw - 3;
    if (state === "vacant") {
      if (isRight && Math.floor(tSec * 1.2) % 2 === 0) {
        ctx.fillStyle = "#1F547A"; ctx.fillRect(mx + mw - 3, topY + mh - 3, 1, 1);
      }
      return;
    }
    if (state === "sleeping") {
      const bx = mx + 2 + Math.floor((Math.sin(tSec * 0.9 + (isRight ? 1 : 0)) * 0.5 + 0.5) * Math.max(1, iw - 4));
      ctx.fillStyle = isRight ? "#F06E2B" : "#1F547A"; ctx.fillRect(bx, topY + 4, 4, 2);
      return;
    }
    if (state === "alert") {
      ctx.fillStyle = Math.floor(tSec * 2.5) % 2 ? "#FFC247" : "#D97706"; ctx.fillRect(mx + 2, topY + 2, iw, 2);
      ctx.fillStyle = "#FF9254"; ctx.fillRect(mx + 2, topY + 5, iw - 3, 1);
      ctx.fillStyle = "#74B8E8"; ctx.fillRect(mx + 2, topY + 7, iw - 5, 1);
      return;
    }
    const ph = Math.floor(tSec * 2.6 + mx);
    if (role === "radar") {
      [3 + (ph % 4), 5 - (ph % 2), 4 + ((ph + 1) % 3), 2 + (ph % 3)].forEach((h, i) => {
        ctx.fillStyle = ["#74B8E8", "#F06E2B", "#3DDC97", "#FFC247"][i];
        ctx.fillRect(mx + 2 + i * 3, topY + mh - 2 - h, 2, h);
      });
    } else if (role === "diff") {
      ctx.fillStyle = "#74B8E8"; ctx.fillRect(mx + 2, topY + 2, iw - 2, 1);
      ctx.fillStyle = "#FF5C6C"; ctx.fillRect(mx + 2, topY + 4, iw - 4, 1);
      ctx.fillStyle = "#3DDC97"; ctx.fillRect(mx + 2, topY + 6, iw - 1, 1);
      ctx.fillStyle = "#3DDC97"; ctx.fillRect(mx + 2, topY + 8, 3 + (ph % Math.max(2, iw - 3)), 1);
    } else if (role === "design") {
      const g = ctx.createLinearGradient(mx + 2, topY + 2, mx + mw - 2, topY + 5);
      g.addColorStop(0, "#1F547A"); g.addColorStop(1, "#F06E2B");
      ctx.fillStyle = g; ctx.fillRect(mx + 2, topY + 2, iw, 3);
      ctx.fillStyle = "#F2F3F7"; ctx.fillRect(mx + 2, topY + 6, 4, 2);
      ctx.fillStyle = "#74B8E8"; ctx.fillRect(mx + 7, topY + 6, Math.max(2, iw - 5), 2);
    } else {
      ctx.fillStyle = "#F06E2B"; ctx.fillRect(mx + 2, topY + 2, 3, 1);
      ctx.fillStyle = "#74B8E8"; ctx.fillRect(mx + 6, topY + 2, 3 + (ph % 5), 1);
      ctx.fillStyle = "#3DDC97"; ctx.fillRect(mx + 3, topY + 4, 4 + ((ph + 2) % 6), 1);
      ctx.fillStyle = "rgba(242,243,247,0.75)"; ctx.fillRect(mx + 3, topY + 6, 3 + ((ph + 4) % 5), 1);
      if (Math.floor(tSec * 3.5) % 2 === 0) { ctx.fillStyle = "#FF9254"; ctx.fillRect(mx + 9, topY + 6, 1, 2); }
      ctx.fillStyle = "#74B8E8"; ctx.fillRect(mx + 2, topY + 8, iw - 3, 1);
    }
  };
  drawHalf(cx - mw, roleL, false);
  drawHalf(cx, roleR, true);
}

/**
 * Rear-facing touching dual monitors (for South-facing Director & Receptionist!).
 * Because they face the camera, their monitors face AWAY from us — we see the anodized metallic
 * rear shells, VESA mounting hubs, desk clamp arm, subtle rear accent LED, and soft screen spill behind.
 */
export function drawRearDualMonitors(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  active: boolean,
  isLight: boolean,
  tSec: number
) {
  // Soft screen glow spilling onto the rear desk surface toward the operator
  if (active && !isLight) {
    ctx.fillStyle = "rgba(116,184,232,0.16)";
    ctx.fillRect(cx - 15, topY - 2, 30, 3);
  }
  // Central desk clamp + VESA column
  ctx.fillStyle = INK; ctx.fillRect(cx - 4, topY + 10, 8, 4);
  ctx.fillStyle = "#4A5268"; ctx.fillRect(cx - 3, topY + 11, 6, 2);
  ctx.fillStyle = "#2E3444"; ctx.fillRect(cx - 2, topY + 6, 4, 5);

  const mw = 15;
  const mh = 10;
  const drawRearShell = (mx: number, isRight: boolean) => {
    const w = mw + (isRight ? 1 : 0);
    ctx.fillStyle = INK; ctx.fillRect(mx, topY, w, mh);
    // Anodized slate aluminum backplate
    ctx.fillStyle = isLight ? "#444D5C" : "#282D3B";
    ctx.fillRect(mx + 1, topY + 1, w - 2, mh - 2);
    // Top brushed chamfer highlight
    ctx.fillStyle = isLight ? "#6E7A8E" : "#495168";
    ctx.fillRect(mx + 1, topY + 1, w - 2, 1);
    // Recessed rear VESA hub plate & vent line
    ctx.fillStyle = isLight ? "#323A47" : "#1C202B";
    ctx.fillRect(mx + 4, topY + 3, w - 8, 4);
    ctx.fillStyle = "#141720";
    ctx.fillRect(mx + 5, topY + 4, w - 10, 1);
    // Subtle rear Cyclorama badge / status LED
    const pulse = Math.floor(tSec * 2.2) % 2 === 0;
    ctx.fillStyle = active ? (isRight ? "#F06E2B" : pulse ? "#74B8E8" : "#3E88BA") : "#3A4052";
    ctx.fillRect(mx + Math.floor(w / 2) - 1, topY + 7, 2, 1);
  };
  drawRearShell(cx - mw, false);
  drawRearShell(cx, true);
}

export function drawDeskPhone(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  ringing: boolean,
  tSec: number,
  multiLine = false,
  facing: "left" | "right" = "left",
  offHook = false
) {
  const j = ringing && !offHook ? (Math.floor(tSec * 16) % 2 ? -1 : 1) : 0;
  const w = multiLine ? 12 : 9;
  ctx.fillStyle = INK; ctx.fillRect(px + j, py, w, 7);
  ctx.fillStyle = ringing && !offHook ? "#F06E2B" : "#2D3140"; ctx.fillRect(px + 1 + j, py + 1, w - 2, 5);
  const screenCol = offHook ? "#3DDC97" : ringing ? "#FFC247" : "#74B8E8";
  if (facing === "right" && !multiLine) {
    // Handset docked on the right side (or empty recessed cradle when picked up / offHook!)
    ctx.fillStyle = offHook ? "#1C2230" : "#141620"; ctx.fillRect(px + w - 3 + j, py + 1, 2, 5);
    if (offHook) {
      ctx.fillStyle = "#3DDC97"; ctx.fillRect(px + w - 2, py + 3, 1, 1);
    }
    ctx.fillStyle = screenCol; ctx.fillRect(px + 2 + j, py + 1, 3, 2);
    ctx.fillStyle = "#9BA4B0"; ctx.fillRect(px + 2 + j, py + 4, 1, 1); ctx.fillRect(px + 4 + j, py + 4, 1, 1);
  } else {
    ctx.fillStyle = offHook ? "#1C2230" : "#141620"; ctx.fillRect(px + 1 + j, py + 1, 2, 5);
    if (offHook) {
      // Empty handset cradle notch when picked up
      ctx.fillStyle = "#3DDC97"; ctx.fillRect(px + 1, py + 3, 1, 1);
    }
    ctx.fillStyle = screenCol; ctx.fillRect(px + 4 + j, py + 1, multiLine ? 5 : 3, 2);
    ctx.fillStyle = "#9BA4B0"; ctx.fillRect(px + 4 + j, py + 4, 1, 1); ctx.fillRect(px + 6 + j, py + 4, 1, 1);
  }
  if (multiLine) {
    // Switchboard line LEDs (green/amber)
    ctx.fillStyle = offHook || Math.floor(tSec * 2) % 2 ? "#3DDC97" : "#74B8E8";
    ctx.fillRect(px + 9 + j, py + 2, 1, 1);
    ctx.fillStyle = offHook ? "#3DDC97" : "#F06E2B";
    ctx.fillRect(px + 9 + j, py + 4, 1, 1);
  }
  if (ringing && !offHook) {
    ctx.strokeStyle = "#FF9254"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(px + Math.floor(w / 2), py + 2, 5 + ((tSec * 16) % 7), -Math.PI * 0.85, -Math.PI * 0.15); ctx.stroke();
  }
}

export function drawChairSeat(ctx: CanvasRenderingContext2D, cx: number, cy: number, p: WorldThemePalette) {
  ctx.fillStyle = p.ao; ctx.fillRect(cx - 7, cy + 4, 14, 4);
  ctx.fillStyle = "#242733"; ctx.fillRect(cx - 5, cy + 5, 10, 2); ctx.fillRect(cx - 2, cy + 6, 4, 2);
  ctx.fillStyle = INK; ctx.fillRect(cx - 7, cy - 3, 14, 8);
  ctx.fillStyle = p.chairSh; ctx.fillRect(cx - 6, cy - 2, 12, 6);
  ctx.fillStyle = p.chair; ctx.fillRect(cx - 6, cy - 2, 12, 4);
}

export function drawChairBackrestInFront(ctx: CanvasRenderingContext2D, cx: number, cy: number, p: WorldThemePalette) {
  ctx.fillStyle = INK; ctx.fillRect(cx - 8, cy - 3, 2, 7); ctx.fillRect(cx + 6, cy - 3, 2, 7);
  ctx.fillStyle = INK; ctx.fillRect(cx - 7, cy - 2, 14, 10);
  ctx.fillStyle = p.chair; ctx.fillRect(cx - 6, cy - 1, 12, 8);
  ctx.fillStyle = p.chairHi; ctx.fillRect(cx - 6, cy - 1, 12, 2);
  ctx.fillStyle = p.chairSh; ctx.fillRect(cx - 5, cy + 3, 10, 2);
  ctx.fillStyle = "#393E4F"; ctx.fillRect(cx - 2, cy + 8, 4, 2);
}

export function drawExecChairBehind(ctx: CanvasRenderingContext2D, cx: number, cy: number, p: WorldThemePalette) {
  ctx.fillStyle = INK; ctx.fillRect(cx - 8, cy - 14, 16, 16);
  ctx.fillStyle = p.chairSh; ctx.fillRect(cx - 7, cy - 13, 14, 14);
  ctx.fillStyle = p.chair; ctx.fillRect(cx - 6, cy - 12, 12, 10);
  ctx.fillStyle = p.chairHi; ctx.fillRect(cx - 6, cy - 12, 12, 2);
}

/** Hand-crafted 18x26 potted Fiddle-Leaf Fig / Ficus office tree (replaces blocky green squares). */
export function drawFicusTree(ctx: CanvasRenderingContext2D, px: number, py: number, p: WorldThemePalette, tSec: number) {
  const sway = Math.floor(tSec * 0.9 + px * 0.1) % 4 === 0 ? 1 : 0;

  // Floor contact shadow
  ctx.fillStyle = p.ao;
  ctx.fillRect(px - 6, py + 7, 13, 3);

  // Tapered ceramic/terracotta planter with rim & shadow
  ctx.fillStyle = INK;
  ctx.fillRect(px - 5, py + 1, 10, 7);
  ctx.fillRect(px - 6, py, 12, 3);
  ctx.fillStyle = "#D46432"; // rim highlight
  ctx.fillRect(px - 5, py + 1, 10, 1);
  ctx.fillStyle = "#B84A20"; // pot body
  ctx.fillRect(px - 4, py + 2, 8, 5);
  ctx.fillStyle = "#823114"; // shaded right flank
  ctx.fillRect(px + 1, py + 2, 3, 5);
  ctx.fillStyle = "#2E1E16"; // potting soil
  ctx.fillRect(px - 4, py + 1, 8, 1);

  // Woody branching trunk
  ctx.fillStyle = INK;
  ctx.fillRect(px - 2, py - 5, 4, 6);
  ctx.fillStyle = "#6B462B";
  ctx.fillRect(px - 1, py - 5, 2, 6);
  ctx.fillStyle = "#8C5F3C";
  ctx.fillRect(px - 1, py - 4, 1, 4);

  // Layered organic pixel foliage canopy (5 overlapping botanical clusters)
  // Deep shadow base
  ctx.fillStyle = INK;
  ctx.fillRect(px - 7, py - 12, 14, 7);
  ctx.fillRect(px - 8, py - 10, 16, 4);
  ctx.fillRect(px - 6, py - 16, 12, 6);
  ctx.fillRect(px - 4 + sway, py - 18, 8, 3);

  // Deep pine canopy shadow
  ctx.fillStyle = "#12422E";
  ctx.fillRect(px - 7, py - 10, 14, 4);
  ctx.fillRect(px - 6, py - 12, 12, 6);

  // Rich mid foliage
  ctx.fillStyle = "#1D6B4A";
  ctx.fillRect(px - 6, py - 12, 11, 5);
  ctx.fillRect(px - 5, py - 15, 10, 5);
  ctx.fillRect(px - 7, py - 10, 5, 3);
  ctx.fillRect(px + 2, py - 11, 5, 3);

  // Sunlit bright leaves (top-left light source)
  ctx.fillStyle = "#349E70";
  ctx.fillRect(px - 5, py - 15, 7, 3);
  ctx.fillRect(px - 6, py - 12, 4, 2);
  ctx.fillRect(px + 1, py - 13, 4, 2);
  ctx.fillRect(px - 3 + sway, py - 17, 6, 2);

  // Specular leaf tips
  ctx.fillStyle = "#63CF9E";
  ctx.fillRect(px - 4, py - 15, 2, 1);
  ctx.fillRect(px - 2 + sway, py - 17, 2, 1);
  ctx.fillRect(px + 2, py - 13, 2, 1);
  ctx.fillRect(px - 5, py - 11, 2, 1);
}

/** Realistic 18x28 office water cooler with transparent 5-gal aqua jug, water line, red/blue taps & cup tube. */
export function drawWaterCooler(ctx: CanvasRenderingContext2D, x: number, y: number, p: WorldThemePalette, tSec: number) {
  // Drop shadow
  ctx.fillStyle = p.ao;
  ctx.fillRect(x, y + 24, 18, 4);

  // Side-mounted translucent cup dispenser tube (right flank)
  ctx.fillStyle = INK;
  ctx.fillRect(x + 14, y + 10, 4, 11);
  ctx.fillStyle = "#C8D4E2";
  ctx.fillRect(x + 15, y + 11, 2, 9);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(x + 15, y + 12, 2, 2);
  ctx.fillRect(x + 15, y + 15, 2, 2);

  // Main dispenser cabinet (brushed white/steel)
  ctx.fillStyle = INK;
  ctx.fillRect(x + 1, y + 10, 14, 16);
  ctx.fillStyle = "#DCE3EC";
  ctx.fillRect(x + 2, y + 11, 12, 14);
  ctx.fillStyle = "#F4F7FB"; // left edge highlight
  ctx.fillRect(x + 2, y + 11, 3, 14);
  ctx.fillStyle = "#A9B5C4"; // right edge shade
  ctx.fillRect(x + 11, y + 11, 3, 14);

  // Dark plinth base
  ctx.fillStyle = "#2A303E";
  ctx.fillRect(x + 2, y + 23, 12, 2);

  // Recessed tap alcove
  ctx.fillStyle = "#191E2A";
  ctx.fillRect(x + 4, y + 13, 8, 6);
  // Hot (red) & Cold (blue) spigots
  ctx.fillStyle = "#E84855";
  ctx.fillRect(x + 5, y + 14, 2, 2);
  ctx.fillStyle = "#3B94E0";
  ctx.fillRect(x + 9, y + 14, 2, 2);
  // Chrome drip tray grate
  ctx.fillStyle = "#7D8898";
  ctx.fillRect(x + 4, y + 18, 8, 1);

  // Neck collar
  ctx.fillStyle = INK;
  ctx.fillRect(x + 4, y + 8, 8, 3);
  ctx.fillStyle = "#9BA8B8";
  ctx.fillRect(x + 5, y + 9, 6, 1);

  // 5-gallon clear polycarbonate water jug
  ctx.fillStyle = INK;
  ctx.fillRect(x + 3, y, 10, 9);
  ctx.fillRect(x + 2, y + 2, 12, 6);
  // Upper air space (pale glass)
  ctx.fillStyle = "#C9E8FA";
  ctx.fillRect(x + 4, y + 1, 8, 2);
  // Aqua water body (70% full)
  ctx.fillStyle = "#5DAEE0";
  ctx.fillRect(x + 3, y + 3, 10, 5);
  // Deeper bottom water tint & bottle ribs
  ctx.fillStyle = "#327FB5";
  ctx.fillRect(x + 3, y + 6, 10, 2);
  ctx.fillStyle = "#4898CC";
  ctx.fillRect(x + 3, y + 4, 10, 1);
  // Meniscus highlight line
  ctx.fillStyle = "#E8F7FF";
  ctx.fillRect(x + 4, y + 3, 8, 1);
  // Vertical glass specular streak
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.fillRect(x + 4, y + 1, 2, 6);
  // Occasional rising air bubble inside the jug
  const bCycle = Math.floor(tSec * 2.4) % 9;
  if (bCycle < 4) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(x + 9, y + 7 - bCycle, 1, 1);
  }
}

export function drawBullpenDesk(
  ctx: CanvasRenderingContext2D,
  d: DeskStation,
  occupant: FloorAgent | undefined,
  isSeated: boolean,
  ringing: boolean,
  p: WorldThemePalette,
  tSec: number
) {
  const st: AgentState | "vacant" = occupant ? (isSeated ? occupant.state : "idle") : "vacant";
  const active = Boolean(occupant && isSeated && (st === "typing" || st === "alert"));
  const { mx, my } = getMouseOffset(tSec, (occupant?.num ?? 1) * 1.1, active);
  const hw = 28;
  ctx.fillStyle = p.ao; ctx.fillRect(d.x - hw + 1, d.y + 8, hw * 2 + 1, 4);
  ctx.fillStyle = INK; ctx.fillRect(d.x - hw, d.y - 10, hw * 2, 20);
  ctx.fillStyle = p.deskTop; ctx.fillRect(d.x - hw + 1, d.y - 9, hw * 2 - 2, 13);
  ctx.fillStyle = p.deskHi; ctx.fillRect(d.x - hw + 1, d.y - 9, hw * 2 - 2, 2);
  ctx.fillStyle = p.deskFront; ctx.fillRect(d.x - hw + 1, d.y + 4, hw * 2 - 2, 5);

  // Full-width dark desk mat
  ctx.fillStyle = p.light ? "#353C4A" : "#181C26";
  ctx.fillRect(d.x - 15, d.y - 5, 30, 8);

  if (active && !p.light) {
    ctx.fillStyle = st === "alert" ? "rgba(255,194,71,0.14)" : "rgba(116,184,232,0.14)";
    ctx.fillRect(d.x - 16, d.y - 8, 32, 8);
  }

  // Touching dual monitors facing the seated operator (north)
  drawTouchingDualMonitors(ctx, d.x, d.y - 17, d.roleL, d.roleR, st, tSec);

  // Detailed mechanical keyboard on near edge of desk (natural chest/elbow reach, never above seated head!)
  ctx.fillStyle = INK; ctx.fillRect(d.x - 12, d.y - 1, 16, 5);
  ctx.fillStyle = "#2A3040"; ctx.fillRect(d.x - 11, d.y, 14, 3);
  ctx.fillStyle = active ? "#74B8E8" : "#586076";
  ctx.fillRect(d.x - 10, d.y, 12, 1);
  ctx.fillStyle = "#8C95AA";
  ctx.fillRect(d.x - 10, d.y + 2, 9, 1);

  // Mousepad + animated moving wireless mouse (near edge right of keyboard, aligned under angled right hand)
  ctx.fillStyle = "#12151E"; ctx.fillRect(d.x + 5, d.y - 2, 8, 6);
  ctx.fillStyle = INK; ctx.fillRect(d.x + 6 + mx, d.y - 1 + my, 4, 5);
  ctx.fillStyle = active ? "#DCE3EE" : "#7E869A";
  ctx.fillRect(d.x + 7 + mx, d.y + my, 2, 3);

  // Lived-in per-bay desk layout (varied phones, notebooks, mugs, lamps, succulents, papers, & under-desk bins!)
  const deskIdx = Math.max(0, DESKS.findIndex((s) => s.id === d.id));
  const drinkHot = Boolean(occupant && isSeated && st === "typing");

  if (deskIdx === 0) {
    // Bay 1 (Architect): phone on LEFT, espresso mug + coaster on RIGHT, open notebook, sticky note on monitor bezel, mesh bin right
    drawDeskPhone(ctx, d.x - hw + 2, d.y - 7, ringing, tSec, false, "left");
    // Open spiral notebook + pen near front-left
    ctx.fillStyle = INK; ctx.fillRect(d.x - hw + 3, d.y + 1, 8, 5);
    ctx.fillStyle = "#F2F5F9"; ctx.fillRect(d.x - hw + 4, d.y + 2, 6, 3);
    ctx.fillStyle = "#64748B"; ctx.fillRect(d.x - hw + 5, d.y + 3, 4, 1);
    ctx.fillStyle = "#F06E2B"; ctx.fillRect(d.x - hw + 10, d.y + 1, 1, 4);
    // Ceramic mug on cork coaster (right edge)
    ctx.fillStyle = "#7D5836"; ctx.fillRect(d.x + hw - 9, d.y - 5, 7, 6);
    ctx.fillStyle = INK; ctx.fillRect(d.x + hw - 8, d.y - 6, 5, 5);
    ctx.fillStyle = "#E8ECF2"; ctx.fillRect(d.x + hw - 7, d.y - 5, 3, 3);
    ctx.fillStyle = drinkHot ? "#8E4B22" : "#5A5D68"; ctx.fillRect(d.x + hw - 7, d.y - 5, 3, 1);
    if (drinkHot) {
      const sp = Math.floor(tSec * 2.2) % 3;
      ctx.fillStyle = "rgba(255,255,255,0.52)";
      ctx.fillRect(d.x + hw - 6, d.y - 8 - sp, 1, 1);
    }
    // Yellow sticky note stuck on left monitor corner
    ctx.fillStyle = "#FFC247"; ctx.fillRect(d.x - 18, d.y - 7, 3, 3);
    drawTrashCan(ctx, d.x + hw + 1, d.y + 3, p, "mesh", true);
  } else if (deskIdx === 1) {
    // Bay 2 (Verifier): NO landline phone (headset/Slack dev) — iced coffee tumbler left, stack of QA printouts right, bin left
    ctx.fillStyle = INK; ctx.fillRect(d.x - hw + 4, d.y - 7, 5, 7);
    ctx.fillStyle = "#C8E4F8"; ctx.fillRect(d.x - hw + 5, d.y - 6, 3, 5);
    ctx.fillStyle = "#7A4826"; ctx.fillRect(d.x - hw + 5, d.y - 4, 3, 3);
    ctx.fillStyle = "#3DDC97"; ctx.fillRect(d.x - hw + 6, d.y - 8, 1, 3); // straw
    // Slightly askew stack of QA printouts / checklists on right
    ctx.fillStyle = INK; ctx.fillRect(d.x + hw - 11, d.y - 7, 9, 8);
    ctx.fillStyle = "#DCE3EC"; ctx.fillRect(d.x + hw - 10, d.y - 6, 7, 6);
    ctx.fillStyle = "#F8FAFC"; ctx.fillRect(d.x + hw - 9, d.y - 5, 7, 5);
    ctx.fillStyle = "#64748B"; ctx.fillRect(d.x + hw - 8, d.y - 4, 5, 1); ctx.fillRect(d.x + hw - 8, d.y - 2, 4, 1);
    ctx.fillStyle = "#F06E2B"; ctx.fillRect(d.x + hw - 4, d.y - 4, 1, 1);
    if (ringing) drawDeskPhone(ctx, d.x + hw - 11, d.y - 4, true, tSec, false, "right");
    drawTrashCan(ctx, d.x - hw - 9, d.y + 3, p, "mesh", true);
  } else if (deskIdx === 2) {
    // Bay 3 (Designer): warm desk lamp + mini succulent on left, phone facing right tucked back, matcha mug near right, bin right
    // Mini desk succulent + color swatches on far left
    ctx.fillStyle = INK; ctx.fillRect(d.x - hw + 3, d.y - 7, 6, 6);
    ctx.fillStyle = "#B84A20"; ctx.fillRect(d.x - hw + 4, d.y - 4, 4, 2);
    ctx.fillStyle = "#349E70"; ctx.fillRect(d.x - hw + 4, d.y - 6, 4, 2);
    ctx.fillStyle = "#63CF9E"; ctx.fillRect(d.x - hw + 5, d.y - 7, 2, 1);
    // Color swatch deck tucked below succulent
    ctx.fillStyle = "#F06E2B"; ctx.fillRect(d.x - hw + 3, d.y + 1, 3, 2);
    ctx.fillStyle = "#74B8E8"; ctx.fillRect(d.x - hw + 6, d.y + 1, 3, 2);
    ctx.fillStyle = "#3DDC97"; ctx.fillRect(d.x - hw + 9, d.y + 1, 2, 2);
    // Phone pushed toward back-right, facing right (different spot & orientation!)
    drawDeskPhone(ctx, d.x + hw - 11, d.y - 8, ringing, tSec, false, "right");
    // Matcha mug tucked front-right
    ctx.fillStyle = INK; ctx.fillRect(d.x + hw - 7, d.y - 1, 5, 5);
    ctx.fillStyle = "#E8ECF2"; ctx.fillRect(d.x + hw - 6, d.y, 3, 3);
    ctx.fillStyle = "#48A868"; ctx.fillRect(d.x + hw - 6, d.y, 3, 1);
    if (drinkHot) {
      const sp = Math.floor(tSec * 2.0 + 1) % 3;
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.fillRect(d.x + hw - 5, d.y - 3 - sp, 1, 1);
    }
    drawTrashCan(ctx, d.x + hw + 1, d.y + 4, p, "mesh", false);
  } else if (deskIdx === 3) {
    // Bay 4 (Spare/Spawnable): phone tucked left-back, crisp welcome folder right, empty bin left
    drawDeskPhone(ctx, d.x - hw + 3, d.y - 8, ringing, tSec, false, "left");
    ctx.fillStyle = INK; ctx.fillRect(d.x + hw - 11, d.y - 4, 8, 6);
    ctx.fillStyle = "#1F547A"; ctx.fillRect(d.x + hw - 10, d.y - 3, 6, 4);
    ctx.fillStyle = "#F06E2B"; ctx.fillRect(d.x + hw - 9, d.y - 2, 4, 1);
    drawTrashCan(ctx, d.x - hw - 9, d.y + 4, p, "mesh", false);
  } else if (deskIdx === 4) {
    // Bay 5 (Scribe): NO landline phone — stacked hardcover books left, teacup + saucer right, sticky pad, bin right
    ctx.fillStyle = INK; ctx.fillRect(d.x - hw + 2, d.y - 7, 9, 7);
    ctx.fillStyle = "#7E2C36"; ctx.fillRect(d.x - hw + 3, d.y - 6, 7, 3);
    ctx.fillStyle = "#1F547A"; ctx.fillRect(d.x - hw + 3, d.y - 3, 7, 2);
    ctx.fillStyle = "#E8EEF5"; ctx.fillRect(d.x - hw + 4, d.y - 5, 5, 1);
    // Sticky note pad front-left
    ctx.fillStyle = "#FFE082"; ctx.fillRect(d.x - hw + 4, d.y + 1, 4, 3);
    // Earl Grey teacup on saucer (right edge)
    ctx.fillStyle = "#CBD5E1"; ctx.fillRect(d.x + hw - 9, d.y - 3, 7, 6);
    ctx.fillStyle = INK; ctx.fillRect(d.x + hw - 8, d.y - 4, 5, 5);
    ctx.fillStyle = "#F8FAFC"; ctx.fillRect(d.x + hw - 7, d.y - 3, 3, 3);
    ctx.fillStyle = "#9A5B2C"; ctx.fillRect(d.x + hw - 7, d.y - 3, 3, 1);
    if (drinkHot) {
      const sp = Math.floor(tSec * 2.1 + 2) % 3;
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.fillRect(d.x + hw - 6, d.y - 6 - sp, 1, 1);
    }
    if (ringing) drawDeskPhone(ctx, d.x + hw - 11, d.y - 8, true, tSec, false, "right");
    drawTrashCan(ctx, d.x + hw + 1, d.y + 3, p, "mesh", true);
  } else {
    // Bay 6 (Spare/Spawnable): resting over-ear headphones left, phone facing right at far-right edge, bin left
    ctx.fillStyle = INK; ctx.fillRect(d.x - hw + 3, d.y - 5, 7, 6);
    ctx.fillStyle = "#485266"; ctx.fillRect(d.x - hw + 4, d.y - 4, 5, 1);
    ctx.fillStyle = "#242A36"; ctx.fillRect(d.x - hw + 4, d.y - 3, 2, 3); ctx.fillRect(d.x - hw + 7, d.y - 3, 2, 3);
    ctx.fillStyle = "#F06E2B"; ctx.fillRect(d.x - hw + 4, d.y - 2, 1, 1); ctx.fillRect(d.x - hw + 8, d.y - 2, 1, 1);
    drawDeskPhone(ctx, d.x + hw - 11, d.y - 5, ringing, tSec, false, "right");
    drawTrashCan(ctx, d.x - hw - 9, d.y + 4, p, "mesh", false);
  }
}

export function drawDirectorExecutiveDesk(
  ctx: CanvasRenderingContext2D,
  state: AgentState,
  seated: boolean,
  appearance: AgentAppearance | undefined,
  ringing: boolean,
  p: WorldThemePalette,
  tSec: number,
  onPhone = false
) {
  const x = 68;
  const y = 72;
  const hw = 30;
  const active = seated && (state === "typing" || state === "alert");

  ctx.fillStyle = p.ao; ctx.fillRect(x - hw + 1, y + 10, hw * 2 + 1, 5);
  ctx.fillStyle = INK; ctx.fillRect(x - hw, y - 10, hw * 2, 22);
  ctx.fillStyle = p.deskTop; ctx.fillRect(x - hw + 1, y - 9, hw * 2 - 2, 13);
  ctx.fillStyle = p.deskHi; ctx.fillRect(x - hw + 1, y - 9, hw * 2 - 2, 2);
  ctx.fillStyle = p.deskFront; ctx.fillRect(x - hw + 1, y + 4, hw * 2 - 2, 7);

  // Executive leather desk blotter, keyboard & animated mouse centered directly in front of Director (seatX=68)
  const matX = x - 9;
  ctx.fillStyle = p.light ? "#2C3542" : "#181C26";
  ctx.fillRect(matX, y - 9, 18, 6);
  const { mx, my } = getMouseOffset(tSec, 0.3, active);
  ctx.fillStyle = "#525B70"; ctx.fillRect(x - 1, y - 7, 9, 2);
  ctx.fillStyle = "#C5CEDB"; ctx.fillRect(x - 5 + mx, y - 7 + my, 3, 2);

  // Director's bent-elbow shoulder-connected arms resting cleanly on the rear blotter (above the low-profile monitors!)
  if (seated && appearance) {
    drawSouthDeskHands(ctx, x, y, appearance, state, 0.3, tSec, -1, onPhone);
  }

  // Centered low-profile rear-facing dual monitors on the front-center of the executive desk (y=68..74, clears face & hands!)
  const monY = y - 4;
  ctx.fillStyle = p.ao;
  ctx.fillRect(x - 13, monY + 6, 27, 2);
  // Dual VESA stand base
  ctx.fillStyle = INK; ctx.fillRect(x - 4, monY + 5, 8, 3);
  ctx.fillStyle = "#485266"; ctx.fillRect(x - 3, monY + 6, 6, 1);
  // Left & Right low-profile aluminum monitor backs (13x6 each, centered at x=68)
  const drawLowRearMon = (mx0: number, led: string) => {
    ctx.fillStyle = INK; ctx.fillRect(mx0, monY, 13, 6);
    ctx.fillStyle = p.light ? "#465162" : "#282E3C"; ctx.fillRect(mx0 + 1, monY + 1, 11, 4);
    ctx.fillStyle = p.light ? "#697588" : "#454F64"; ctx.fillRect(mx0 + 1, monY + 1, 11, 1);
    ctx.fillStyle = p.light ? "#303846" : "#1B202B"; ctx.fillRect(mx0 + 4, monY + 2, 5, 2);
    ctx.fillStyle = active ? led : "#4A5163"; ctx.fillRect(mx0 + 6, monY + 3, 2, 1);
  };
  drawLowRearMon(x - 14, "#74B8E8");
  drawLowRearMon(x + 1, "#F06E2B");
  if (active) {
    ctx.fillStyle = p.light ? "rgba(116,184,232,0.14)" : "rgba(116,184,232,0.16)";
    ctx.fillRect(x - 13, monY - 1, 26, 1);
  }

  // Brass/Beacon nameplate on front desk apron
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(x - 10, y + 6, 20, 3);
  ctx.fillStyle = INK; ctx.fillRect(x - 8, y + 7, 16, 1);

  // VoIP desk phone (left wing — cradle empties when picked up!) & Beacon ceramic coffee mug (right wing)
  drawDeskPhone(ctx, x - hw + 2, y - 5, ringing, tSec, false, "left", onPhone);
  ctx.fillStyle = INK; ctx.fillRect(x + hw - 7, y - 5, 5, 5);
  ctx.fillStyle = "#E8ECF2"; ctx.fillRect(x + hw - 6, y - 4, 3, 3);
  ctx.fillStyle = active ? "#F06E2B" : "#5A5D68"; ctx.fillRect(x + hw - 6, y - 4, 3, 1);
}

/** Front-desk Reception counter with slatted architectural front, glow accent, rear monitors & switchboard phone. */
export function drawReceptionDesk(
  ctx: CanvasRenderingContext2D,
  state: AgentState,
  seated: boolean,
  appearance: AgentAppearance | undefined,
  ringing: boolean,
  p: WorldThemePalette,
  tSec: number,
  onPhone = false
) {
  const x = 398;
  const y = 214;
  const hw = 37;
  const active = seated && (state === "typing" || state === "alert");

  // Drop shadow
  ctx.fillStyle = p.ao; ctx.fillRect(x - hw + 2, y + 11, hw * 2, 5);

  // Main L-stepped reception counter body
  ctx.fillStyle = INK; ctx.fillRect(x - hw, y - 10, hw * 2, 22);
  ctx.fillStyle = p.deskTop; ctx.fillRect(x - hw + 1, y - 9, hw * 2 - 2, 11);
  ctx.fillStyle = p.deskHi; ctx.fillRect(x - hw + 1, y - 9, hw * 2 - 2, 2);

  // Raised architectural front guest ledge + slatted wood front
  ctx.fillStyle = p.deskFront; ctx.fillRect(x - hw + 1, y + 2, hw * 2 - 2, 9);
  for (let sx = x - hw + 4; sx < x + hw - 3; sx += 4) {
    ctx.fillStyle = p.light ? "rgba(60,40,22,0.22)" : "rgba(0,0,0,0.28)";
    ctx.fillRect(sx, y + 3, 1, 7);
  }
  // Glowing Cyclorama reception under-ledge bar
  const g = ctx.createLinearGradient(x - 18, y + 2, x + 18, y + 2);
  g.addColorStop(0, "#1F547A");
  g.addColorStop(1, "#F06E2B");
  ctx.fillStyle = g;
  ctx.fillRect(x - 18, y + 2, 36, 2);

  // Desk blotter, keyboard & animated mouse centered directly in front of Receptionist (seatX=391)
  const seatX = 391;
  const matX = seatX - 9;
  ctx.fillStyle = p.light ? "#2C3542" : "#181C26";
  ctx.fillRect(matX, y - 8, 18, 7);
  const { mx, my } = getMouseOffset(tSec, 7.2, active);
  ctx.fillStyle = "#525B70"; ctx.fillRect(seatX - 1, y - 5, 9, 2);
  ctx.fillStyle = "#C5CEDB"; ctx.fillRect(seatX - 5 + mx, y - 5 + my, 3, 2);

  // Rear-facing dual monitors cleanly positioned on the right half (no overlap over hands!)
  drawRearDualMonitors(ctx, x + 17, y - 13, active, p.light, tSec);

  // Receptionist's bent-elbow shoulder-connected arms resting cleanly on mouse & keyboard
  if (seated && appearance) {
    drawSouthDeskHands(ctx, seatX, y, appearance, state, 7.2, tSec, 0, onPhone);
  }

  // Multi-line switchboard VoIP phone (far left — cradle empties when picked up!)
  drawDeskPhone(ctx, x - hw + 3, y - 6, ringing, tSec, true, "left", onPhone);

  // Visitor sign-in clipboard / notepad (right guest ledge)
  ctx.fillStyle = INK; ctx.fillRect(x + hw - 12, y - 2, 9, 6);
  ctx.fillStyle = "#F5F7F9"; ctx.fillRect(x + hw - 11, y - 1, 7, 4);
  ctx.fillStyle = "#1F547A"; ctx.fillRect(x + hw - 10, y, 5, 1);
}

export function drawStaticRoomBase(
  ctx: CanvasRenderingContext2D,
  p: WorldThemePalette,
  whiteboardNotes: number,
  suite?: SuiteRenderOptions
) {
  const rugA = suite?.rugA ?? p.rugA;
  const rugB = suite?.rugB ?? p.rugB;
  const rugTrim = suite?.rugTrim ?? p.rugTrim;
  const suiteAccent = suite?.accent ?? "#F06E2B";
  const winHorizon = suite?.windowHorizon ?? (p.light ? "#F7A168" : "#F06E2B");

  ctx.fillStyle = p.voidBg; ctx.fillRect(0, 0, VW, VH);

  // Strictly clip all floor tiles, rugs, and ambient light pools inside the studio perimeter (12,32)..(468,260)
  ctx.save();
  ctx.beginPath();
  ctx.rect(12, 32, VW - 24, VH - 44);
  ctx.clip();

  // Bullpen woven acoustic carpet
  for (let y = 32; y < VH - 12; y += 16) {
    for (let x = 12; x < VW - 12; x += 16) {
      ctx.fillStyle = (((x - 12) / 16 + (y - 32) / 16) & 1) ? p.carpetB : p.carpetA;
      ctx.fillRect(x, y, 16, 16);
      ctx.fillStyle = p.carpetSeam; ctx.fillRect(x, y, 16, 1); ctx.fillRect(x, y, 1, 16);
    }
  }
  // Director staggered wood planks
  for (let py = 32; py < 114; py += 6) {
    const row = Math.floor((py - 32) / 6);
    const ox = (row % 2) * 14;
    for (let px = 12 - ox; px < 134; px += 28) {
      const sx = Math.max(12, px);
      const ex = Math.min(134, px + 28);
      ctx.fillStyle = (row + Math.floor(px / 28)) % 3 === 0 ? p.woodC : (row % 2 === 0 ? p.woodA : p.woodB);
      ctx.fillRect(sx, py, ex - sx, 5);
      ctx.fillStyle = p.woodSeam; ctx.fillRect(sx, py + 5, ex - sx, 1);
    }
  }
  // Right wing (Break Nook & Front Lobby) ceramic tile
  for (let ty = 104; ty < VH - 12; ty += 12) {
    for (let tx = 332; tx < VW - 12; tx += 12) {
      ctx.fillStyle = (((tx - 332) / 12 + (ty - 104) / 12) & 1) ? p.tileB : p.tileA;
      ctx.fillRect(tx, ty, 12, 12);
      ctx.fillStyle = p.tileSeam; ctx.fillRect(tx, ty + 11, 12, 1); ctx.fillRect(tx + 11, ty, 1, 12);
    }
  }
  // Enclosed Server Room / MDF Closet (x=338..468, y=32..104): perforated raised-floor data center tiles!
  for (let ty = 32; ty < 104; ty += 12) {
    for (let tx = 338; tx < VW - 12; tx += 12) {
      ctx.fillStyle = p.light
        ? (((tx + ty) / 12) & 1 ? "#B9C5D2" : "#C5D0DC")
        : (((tx + ty) / 12) & 1 ? "#121721" : "#161D29");
      ctx.fillRect(tx, ty, 12, 12);
      ctx.fillStyle = p.light ? "#9AA8B8" : "#0C1018";
      ctx.fillRect(tx, ty + 11, 12, 1); ctx.fillRect(tx + 11, ty, 1, 12);
      // Cold-aisle floor vent perforations on row in front of racks
      if (ty >= 68 && ty < 92) {
        ctx.fillStyle = p.light ? "#8A99AA" : "#0A0E16";
        ctx.fillRect(tx + 3, ty + 4, 6, 1);
        ctx.fillRect(tx + 3, ty + 7, 6, 1);
      }
    }
  }
  // Area rugs (Director suite + Conference room — tinted to the active repo suite!)
  [[34, 48, 76, 48], [156, 46, 152, 56]].forEach(([x, y, w, h]) => {
    ctx.fillStyle = rugA; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = rugB; ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
    ctx.strokeStyle = rugTrim; ctx.lineWidth = 1; ctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
  });

  // Subtle ambient warm architectural light pools in Dark mode (clipped strictly inside perimeter!)
  if (!p.light) {
    [
      { x: 68, y: 70, r: 44, col: "rgba(240,110,43,0.065)" },
      { x: 232, y: 72, r: 58, col: "rgba(116,184,232,0.055)" },
      { x: 152, y: 185, r: 74, col: "rgba(116,184,232,0.045)" },
      { x: 398, y: 214, r: 46, col: "rgba(240,110,43,0.065)" }
    ].forEach((lp) => {
      const rg = ctx.createRadialGradient(lp.x, lp.y, 4, lp.x, lp.y, lp.r);
      rg.addColorStop(0, lp.col);
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(lp.x - lp.r, lp.y - lp.r, lp.r * 2, lp.r * 2);
    });
  }

  // Front Entrance Welcome Mat / Suite Elevator Landing Mat (inside perimeter clip)
  ctx.fillStyle = rugA; ctx.fillRect(372, 234, 52, 17);
  ctx.fillStyle = rugB; ctx.fillRect(374, 236, 48, 13);
  ctx.strokeStyle = rugTrim; ctx.lineWidth = 1; ctx.strokeRect(373.5, 235.5, 49, 14);
  if (suite) {
    // Crisp floor directional chevrons pointing down into the Elevator Bay
    ctx.fillStyle = suiteAccent;
    ctx.fillRect(395, 240, 6, 1);
    ctx.fillRect(396, 241, 4, 1);
    ctx.fillRect(397, 242, 2, 1);
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.fillRect(382, 241, 8, 1);
    ctx.fillRect(406, 241, 8, 1);
  }

  // Doorway threshold strips (Director, Conference, Hallway, & Server Room glass entry)
  ctx.fillStyle = p.light ? "#9BA4B0" : "#2F3342";
  ctx.fillRect(54, 114, 42, 2); ctx.fillRect(208, 114, 42, 2); ctx.fillRect(330, 120, 3, 56);
  ctx.fillStyle = p.light ? "#6E7B8C" : "#4A5568";
  ctx.fillRect(366, 102, 28, 3);
  ctx.restore();

  // Back wall + architectural time-of-day windows (strictly inside room bounds — zero wall overlap)
  drawWall(ctx, 10, 8, VW - 20, 6, 22, p);
  const nowHour = new Date().getHours();
  const sky = getStudioSkyStops(nowHour, p.light, winHorizon);
  const windows: StudioWindowSpec[] = [
    { x: 158, w: 40, bays: 2, roomMinX: 142, roomMaxX: 328, kind: "studio" },
    { x: 214, w: 40, bays: 2, roomMinX: 142, roomMaxX: 328, kind: "studio" },
    { x: 270, w: 40, bays: 2, roomMinX: 142, roomMaxX: 328, kind: "studio" },
    { x: 356, w: 66, bays: 3, roomMinX: 338, roomMaxX: 468, kind: "server" }
  ];
  windows.forEach((win, wi) => drawArchitecturalWindow(ctx, win, sky, p, wi));

  // Handcrafted executive walnut bookcase (x=18..54, y=14..38) with recessed cavities, varied volumes, plant & credenza base
  ctx.fillStyle = p.ao;
  ctx.fillRect(19, 37, 36, 3); // floor contact shadow
  ctx.fillStyle = INK;
  ctx.fillRect(18, 14, 36, 24);
  // Warm walnut outer frame + top crown highlight
  ctx.fillStyle = p.deskTop;
  ctx.fillRect(19, 15, 34, 22);
  ctx.fillStyle = p.deskHi;
  ctx.fillRect(19, 15, 34, 1); // crown molding highlight
  ctx.fillStyle = p.deskFront;
  ctx.fillRect(19, 31, 34, 6); // lower credenza cabinet plinth

  // Two deep recessed shelf cavities (real depth instead of flat brown)
  ctx.fillStyle = p.light ? "#2B221B" : "#15110E";
  ctx.fillRect(21, 17, 30, 6); // top shelf bay (y=17..22)
  ctx.fillRect(21, 24, 30, 6); // middle shelf bay (y=24..29)
  // Shelf wooden lip highlights & underside shadows
  ctx.fillStyle = p.deskHi;
  ctx.fillRect(21, 23, 30, 1);
  ctx.fillRect(21, 30, 30, 1);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(21, 17, 30, 1);
  ctx.fillRect(21, 24, 30, 1);

  // Top shelf: varied-height reference hardcovers + leaning terracotta volume + mini ceramic potted plant
  // Book 1 (tall navy hardcover with gold band)
  ctx.fillStyle = "#1F547A"; ctx.fillRect(22, 17, 3, 6);
  ctx.fillStyle = "#4886B4"; ctx.fillRect(22, 17, 1, 6);
  ctx.fillStyle = "#E2B76B"; ctx.fillRect(22, 19, 3, 1);
  // Book 2 (shorter burgundy cloth book)
  ctx.fillStyle = "#7E2C36"; ctx.fillRect(25, 18, 2, 5);
  ctx.fillStyle = "#A94450"; ctx.fillRect(25, 18, 1, 5);
  // Book 3 (tall charcoal architecture monograph with cream spine tag)
  ctx.fillStyle = "#363E4E"; ctx.fillRect(28, 17, 3, 6);
  ctx.fillStyle = "#525D72"; ctx.fillRect(28, 17, 1, 6);
  ctx.fillStyle = "#E8ECF2"; ctx.fillRect(29, 18, 1, 2);
  // Book 4 (angled leaning terracotta volume)
  ctx.fillStyle = "#C25322";
  ctx.fillRect(32, 21, 2, 2);
  ctx.fillRect(33, 19, 2, 2);
  ctx.fillRect(34, 18, 2, 1);
  // Brass bookend + tiny ceramic shelf plant on right side of top shelf
  ctx.fillStyle = "#D4A455"; ctx.fillRect(40, 20, 1, 3);
  ctx.fillStyle = "#D8DEE8"; ctx.fillRect(43, 21, 4, 2); // white ceramic planter
  ctx.fillStyle = "#9BA6B6"; ctx.fillRect(46, 21, 1, 2);
  ctx.fillStyle = "#1E7854"; ctx.fillRect(42, 19, 6, 2); // foliage
  ctx.fillStyle = "#43B986"; ctx.fillRect(43, 18, 4, 2);
  ctx.fillStyle = "#76DFB1"; ctx.fillRect(44, 18, 2, 1);

  // Middle shelf: horizontal stacked design folios + studio desk object + tight manual row
  // Horizontal folio stack (left)
  ctx.fillStyle = "#1F547A"; ctx.fillRect(22, 28, 8, 2);
  ctx.fillStyle = "#DCE3EC"; ctx.fillRect(23, 26, 7, 2);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(23, 26, 2, 2);
  // Brushed aluminum studio cube / clock trophy (center)
  ctx.fillStyle = "#5E6B7E"; ctx.fillRect(33, 27, 4, 3);
  ctx.fillStyle = "#98A5B8"; ctx.fillRect(33, 27, 4, 1);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(35, 28, 1, 1);
  // 4 varied-height technical manuals (right)
  ctx.fillStyle = "#465468"; ctx.fillRect(40, 24, 2, 6);
  ctx.fillStyle = "#2A6B7C"; ctx.fillRect(42, 25, 2, 5);
  ctx.fillStyle = "#C29B6A"; ctx.fillRect(45, 24, 3, 6);
  ctx.fillStyle = "#E6C79C"; ctx.fillRect(45, 24, 1, 6);
  ctx.fillStyle = "#B84718"; ctx.fillRect(48, 25, 2, 5);

  // Lower walnut credenza doors + brushed-brass cabinet pulls
  ctx.fillStyle = INK;
  ctx.fillRect(36, 32, 1, 4); // center door seam
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(21, 32, 14, 4);
  ctx.fillRect(38, 32, 13, 4);
  ctx.fillStyle = "#D4A455"; // brass pulls
  ctx.fillRect(33, 33, 1, 2);
  ctx.fillRect(39, 33, 1, 2);

  // Gallery-matted Cyclorama Dawn framed print (x=61..87, y=15..29)
  ctx.fillStyle = p.ao; ctx.fillRect(62, 29, 26, 2);
  ctx.fillStyle = INK; ctx.fillRect(61, 15, 26, 14);
  ctx.fillStyle = p.light ? "#4E5868" : "#2D3340"; ctx.fillRect(62, 16, 24, 12);
  ctx.fillStyle = "#E8EDF3"; ctx.fillRect(63, 17, 22, 10); // gallery mat
  // Eight rows of Afterglow, aligned to the same pixel grid as the room.
  ctx.fillStyle = "#16395B"; ctx.fillRect(64, 18, 20, 8);
  ctx.fillStyle = "#FFCF7F"; ctx.fillRect(73, 18, 4, 1);
  ctx.fillStyle = "#FF914F"; ctx.fillRect(72, 19, 6, 2);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(73, 22, 4, 1);
  const slopes = [4, 3, 5, 6, 5, 4, 3, 4, 3, 2, 1, 1, 2, 3, 4, 5, 4, 3, 4, 5];
  slopes.forEach((height, x) => {
    ctx.fillStyle = "#74B8E8"; ctx.fillRect(64 + x, 26 - height, 1, 1);
    ctx.fillStyle = "#071325"; ctx.fillRect(64 + x, 27 - height, 1, height - 1);
  });
  ctx.fillStyle = "#FFD181"; ctx.fillRect(74, 24, 2, 1);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(73, 25, 4, 1);

  // Architectural wall clock housing (centered at 103, 21)
  ctx.fillStyle = p.ao; ctx.fillRect(99, 26, 10, 2);
  ctx.fillStyle = INK; ctx.fillRect(98, 16, 10, 10);
  ctx.fillStyle = "#2E3544"; ctx.fillRect(99, 17, 8, 8);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(99, 17, 8, 1); // subtle top beacon accent
  ctx.fillStyle = "#F4F7FA"; ctx.fillRect(100, 18, 6, 6);

  // Partition walls (vertical walls first, then horizontal solid & glass walls cleanly over T-junctions, then jambs!)
  WALLS.filter((w) => w.draw && w.orientation === "vertical").forEach((w) => drawVerticalWall(ctx, w.x, w.y, w.w, w.h, p));
  WALLS.filter((w) => w.draw && w.orientation !== "vertical" && w.style !== "glass").forEach((w) =>
    drawWall(ctx, w.x, w.y, w.w, w.hc ?? 5, w.hf ?? 15, p)
  );
  WALLS.filter((w) => w.draw && w.style === "glass").forEach((w) => drawServerGlassWall(ctx, w.x, w.y, w.w, w.h, p));
  const drawJamb = (jx: number, jy: number, w: number, h: number) => {
    ctx.fillStyle = INK; ctx.fillRect(jx, jy, w, h);
    ctx.fillStyle = p.light ? "#7C8898" : "#5A6276"; ctx.fillRect(jx + 1, jy + 1, Math.max(1, w - 2), Math.max(1, h - 2));
  };
  drawJamb(52, 108, 3, 20); drawJamb(95, 108, 3, 20);
  drawJamb(206, 108, 3, 20); drawJamb(249, 108, 3, 20);
  drawJamb(328, 127, 10, 3); drawJamb(328, 175, 10, 3);
  // Server Room glass door jambs + RFID keycard badge reader on right jamb
  drawJamb(364, 96, 3, 12); drawJamb(393, 96, 3, 12);
  ctx.fillStyle = INK; ctx.fillRect(397, 100, 4, 6);
  ctx.fillStyle = "#1B202C"; ctx.fillRect(398, 101, 2, 4);
  ctx.fillStyle = "#3DDC97"; ctx.fillRect(398, 102, 2, 1); // keycard green status LED

  // Architectural wall-mounted porcelain whiteboard (x=112..180, y=113..126)
  ctx.fillStyle = p.ao;
  ctx.fillRect(113, 126, 68, 2); // subtle cast wall shadow
  // Anodized aluminum bezel + corner mounting pins
  ctx.fillStyle = INK;
  ctx.fillRect(112, 113, 68, 13);
  ctx.fillStyle = "#9BA6B6"; // top/left brushed silver rim
  ctx.fillRect(113, 114, 66, 10);
  ctx.fillStyle = "#6F7A8C"; // bottom/right beveled frame shade
  ctx.fillRect(113, 123, 66, 1);
  ctx.fillRect(178, 114, 1, 10);
  ctx.fillStyle = "#475264"; // 4 anodized corner brackets
  ctx.fillRect(113, 114, 1, 1);
  ctx.fillRect(178, 114, 1, 1);
  ctx.fillRect(113, 123, 1, 1);
  ctx.fillRect(178, 123, 1, 1);

  // Porcelain-enamel dry-erase surface + subtle diagonal glass sheen
  ctx.fillStyle = "#F2F6FA";
  ctx.fillRect(114, 115, 64, 8);
  ctx.fillStyle = "#E4ECF4";
  ctx.fillRect(114, 122, 64, 1);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(116, 115, 6, 1);
  ctx.fillRect(115, 116, 4, 1);
  ctx.fillRect(160, 115, 5, 1);
  ctx.fillRect(159, 116, 3, 1);

  // Left half: crisp mini architecture flow diagram + dry-erase spec notes
  ctx.fillStyle = "#1F547A"; // node 1 (steel)
  ctx.fillRect(117, 116, 6, 3);
  ctx.fillStyle = "#DCEAF7";
  ctx.fillRect(118, 117, 4, 1);
  ctx.fillStyle = "#475569"; // connector 1 -> 2
  ctx.fillRect(123, 117, 3, 1);
  ctx.fillStyle = suiteAccent; // node 2 (suite accent)
  ctx.fillRect(126, 116, 6, 3);
  ctx.fillStyle = "#FFE6D6";
  ctx.fillRect(127, 117, 4, 1);
  ctx.fillStyle = "#475569"; // connector 2 -> 3
  ctx.fillRect(132, 117, 3, 1);
  ctx.fillStyle = "#228E66"; // node 3 (emerald)
  ctx.fillRect(135, 116, 6, 3);
  ctx.fillStyle = "#D4F7E7";
  ctx.fillRect(136, 117, 4, 1);
  // Handwritten dry-erase caption lines under flow diagram
  ctx.fillStyle = "#64748B";
  ctx.fillRect(117, 120, 10, 1);
  ctx.fillRect(129, 120, 12, 1);
  ctx.fillStyle = "#94A3B8";
  ctx.fillRect(119, 121, 16, 1);

  // Vertical dry-erase section divider
  ctx.fillStyle = "#CBD5E1";
  ctx.fillRect(145, 115, 1, 8);

  // Right half: neat staggered 2-row sprint sticky-note cluster (4x3 cards with cast shadow + header + ink line)
  const noteColors = [suiteAccent, "#FFC247", "#3DDC97", "#74B8E8", "#FF6B7A"];
  const noteCoords: Array<[number, number]> = [
    [149, 116],
    [158, 116],
    [167, 116],
    [153, 119],
    [162, 119]
  ];
  noteColors.slice(0, whiteboardNotes).forEach((c, i) => {
    const [colX, rowY] = noteCoords[i];
    ctx.fillStyle = "rgba(15,23,42,0.18)";
    ctx.fillRect(colX + 1, rowY + 3, 4, 1);
    ctx.fillStyle = c;
    ctx.fillRect(colX, rowY, 4, 3);
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.fillRect(colX, rowY, 4, 1);
    ctx.fillStyle = "rgba(15,23,42,0.28)";
    ctx.fillRect(colX + 1, rowY + 1, 2, 1);
  });

  // Full-width anodized aluminum marker tray + felt eraser + 3 dry-erase markers
  ctx.fillStyle = "#B8C3D2";
  ctx.fillRect(114, 124, 64, 1);
  ctx.fillStyle = "#788496";
  ctx.fillRect(114, 125, 64, 1);
  // Felt whiteboard eraser
  ctx.fillStyle = "#1E2430";
  ctx.fillRect(118, 123, 6, 2);
  ctx.fillStyle = "#5C6678";
  ctx.fillRect(119, 124, 4, 1);
  // Dry-erase markers (orange, steel, ink caps on white barrels)
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(130, 124, 5, 1);
  ctx.fillRect(138, 124, 5, 1);
  ctx.fillRect(146, 124, 5, 1);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(130, 124, 2, 1);
  ctx.fillStyle = "#1F547A"; ctx.fillRect(138, 124, 2, 1);
  ctx.fillStyle = "#1E293B"; ctx.fillRect(146, 124, 2, 1);

  // Matching oak-framed woven studio cork pinboard (x=264..308, y=114..125)
  ctx.fillStyle = p.ao;
  ctx.fillRect(265, 125, 44, 2);
  ctx.fillStyle = INK;
  ctx.fillRect(264, 114, 44, 11);
  ctx.fillStyle = "#8C6442"; // warm oak wood frame highlight
  ctx.fillRect(265, 115, 42, 9);
  ctx.fillStyle = "#6B492D"; // frame lower/right shade
  ctx.fillRect(265, 123, 42, 1);
  ctx.fillRect(306, 115, 1, 9);
  ctx.fillStyle = "#B58657"; // woven cork field
  ctx.fillRect(266, 116, 40, 7);
  ctx.fillStyle = "#A27448"; // subtle cork grain texture
  for (let cx = 268; cx < 305; cx += 5) {
    ctx.fillRect(cx, 117 + ((cx / 5) % 2), 1, 1);
    ctx.fillRect(cx + 2, 121 - ((cx / 5) % 2), 1, 1);
  }
  // Pinned architectural blueprint card + red pushpin
  ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(270, 122, 10, 1);
  ctx.fillStyle = "#DCEAF7"; ctx.fillRect(269, 117, 10, 5);
  ctx.fillStyle = "#3B7AA8"; ctx.fillRect(270, 119, 8, 1); ctx.fillRect(270, 121, 5, 1);
  ctx.fillStyle = "#E5484D"; ctx.fillRect(273, 117, 2, 1);
  // Pinned sprint spec sheet + beacon pushpin
  ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(283, 122, 10, 1);
  ctx.fillStyle = "#F8FAFC"; ctx.fillRect(282, 117, 10, 5);
  ctx.fillStyle = "#334155"; ctx.fillRect(283, 118, 8, 1);
  ctx.fillStyle = "#94A3B8"; ctx.fillRect(283, 120, 6, 1);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(286, 117, 2, 1);
  // Pinned studio memo + emerald pushpin
  ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(296, 122, 7, 1);
  ctx.fillStyle = "#FFE082"; ctx.fillRect(295, 117, 7, 5);
  ctx.fillStyle = "#8C6D1F"; ctx.fillRect(296, 119, 5, 1);
  ctx.fillStyle = "#3DDC97"; ctx.fillRect(298, 117, 2, 1);

  // Enclosed Server Room 4-bay rack row (3 compute racks + 4th UPS/network patch cabinet + wall mini-split AC unit!)
  // Wall-mounted Server Room Mini-Split AC Unit on north wall (x=434..462, y=15..25)
  ctx.fillStyle = INK; ctx.fillRect(434, 15, 28, 10);
  ctx.fillStyle = "#DCE3EC"; ctx.fillRect(435, 16, 26, 8);
  ctx.fillStyle = "#F4F7FB"; ctx.fillRect(435, 16, 26, 2);
  ctx.fillStyle = "#1E2430"; ctx.fillRect(437, 21, 22, 2); // cool air vent louver
  ctx.fillStyle = "#3DDC97"; ctx.fillRect(458, 18, 2, 1); // AC status LED

  [348, 374, 400, 434].forEach((rx, idx) => {
    ctx.fillStyle = p.ao; ctx.fillRect(rx + 1, 68, 22, 4);
    ctx.fillStyle = INK; ctx.fillRect(rx, 34, 22, 36); ctx.fillStyle = idx === 3 ? "#1F2633" : "#1B1E28"; ctx.fillRect(rx + 1, 35, 20, 34);
    for (let u = 0; u < 6; u++) {
      ctx.fillStyle = "#0B0C11"; ctx.fillRect(rx + 3, 40 + u * 5, 16, 4);
      ctx.fillStyle = idx === 3 && u >= 4 ? "#3DDC97" : "#74B8E8";
      ctx.fillRect(rx + 9, 41 + u * 5, 8, 1);
    }
  });

  // Office-wide trash & recycling bins (Director desk bin, Copier paper recycling bin, Break Nook dual station)
  drawTrashCan(ctx, 100, 72, p, "mesh", true);
  drawTrashCan(ctx, 277, 207, p, "recycle", true);
  drawDualBreakBins(ctx, 451, 157, p);

  // Lobby Coat Rack & Umbrella Stand tucked cleanly in the southwest lobby corner (x=344, y=236)
  ctx.fillStyle = p.ao; ctx.fillRect(341, 248, 12, 3);
  ctx.fillStyle = INK; ctx.fillRect(344, 245, 6, 4); // weighted base
  ctx.fillStyle = "#525C70"; ctx.fillRect(345, 246, 4, 2);
  ctx.fillStyle = INK; ctx.fillRect(346, 229, 2, 17); // vertical steel pole
  ctx.fillStyle = "#8C98AC"; ctx.fillRect(346, 230, 1, 15);
  // Draped charcoal jacket + beacon lanyard on coat hooks
  ctx.fillStyle = INK; ctx.fillRect(342, 231, 8, 9);
  ctx.fillStyle = "#2A3446"; ctx.fillRect(343, 232, 6, 7);
  ctx.fillStyle = "#3E4C66"; ctx.fillRect(343, 232, 3, 6);
  ctx.fillStyle = suiteAccent; ctx.fillRect(348, 234, 1, 4);
  // Brass umbrella stand + folded umbrella beside pole
  ctx.fillStyle = INK; ctx.fillRect(351, 241, 5, 8);
  ctx.fillStyle = "#6B5232"; ctx.fillRect(352, 242, 3, 6);
  ctx.fillStyle = "#74B8E8"; ctx.fillRect(353, 238, 1, 4);

  // Studio Lobby Sign Plaque (mounted flush on vertical partition wall x=337..342 facing Reception / Elevator)
  ctx.fillStyle = INK; ctx.fillRect(337, 182, 5, 22);
  const sg = ctx.createLinearGradient(338, 183, 338, 203);
  sg.addColorStop(0, "#1F547A"); sg.addColorStop(1, suiteAccent);
  ctx.fillStyle = sg; ctx.fillRect(338, 183, 3, 20);

  // Outer perimeter architectural frame + flush south entry / Elevator Bay (never sliced by stroke!)
  ctx.strokeStyle = p.frameOut;
  ctx.lineWidth = 2;
  ctx.strokeRect(11, 9, VW - 22, VH - 20);
  // South lobby perimeter wall segments flanking the doors cleanly inside y=253..261
  ctx.fillStyle = INK; ctx.fillRect(338, 253, 34, 8); ctx.fillRect(424, 253, 45, 8);
  ctx.fillStyle = p.wallCap; ctx.fillRect(339, 254, 32, 6); ctx.fillRect(425, 254, 43, 6);
  if (suite) {
    // Upper Repo Suite Floor: Brushed-Steel Double Elevator Doors + Illuminated Call Button Panel
    ctx.fillStyle = INK; ctx.fillRect(370, 252, 56, 10);
    ctx.fillStyle = "#5F6B7E"; ctx.fillRect(372, 253, 25, 8);
    ctx.fillStyle = "#7D8B9F"; ctx.fillRect(399, 253, 25, 8);
    ctx.fillStyle = "#9BA8BA"; ctx.fillRect(372, 253, 25, 2); ctx.fillRect(399, 253, 25, 2);
    ctx.fillStyle = INK; ctx.fillRect(397, 253, 2, 8); // center elevator seam
    // Glowing suite accent call indicator beside elevator frame
    ctx.fillStyle = INK; ctx.fillRect(428, 254, 6, 6);
    ctx.fillStyle = suiteAccent; ctx.fillRect(430, 256, 2, 2);
    // Floor indicator housing mounted flush above doors
    ctx.fillStyle = INK; ctx.fillRect(390, 248, 16, 5);
    ctx.fillStyle = "#12161F"; ctx.fillRect(391, 249, 14, 3);
    ctx.fillStyle = suiteAccent; ctx.fillRect(393, 250, 10, 1);
  } else {
    // Ground-floor glass double entry doors seated flush inside the south wall opening
    ctx.fillStyle = INK; ctx.fillRect(372, 253, 52, 8);
    ctx.fillStyle = p.light ? "#88B9DB" : "#214A6B"; ctx.fillRect(374, 254, 22, 6);
    ctx.fillStyle = p.light ? "#9AC8E8" : "#27577D"; ctx.fillRect(400, 254, 22, 6);
    ctx.fillStyle = "#E8EEF5"; ctx.fillRect(396, 254, 4, 6);
    ctx.fillStyle = "#F06E2B"; ctx.fillRect(394, 256, 1, 2); ctx.fillRect(401, 256, 1, 2);
  }
}

/** Lightweight per-frame animated details over the cached static room layer (clock, rack LEDs, cooler bubble). */
export function drawStaticRoomAnimations(
  ctx: CanvasRenderingContext2D,
  _p: WorldThemePalette,
  tSec: number,
  suite?: SuiteRenderOptions
) {
  const suiteAccent = suite?.accent ?? "#F06E2B";
  // Wall clock ticking hand + crisp center pin
  ctx.fillStyle = "#F4F7FA"; ctx.fillRect(100, 18, 6, 6);
  ctx.fillStyle = "#94A3B8"; ctx.fillRect(102, 18, 2, 1); ctx.fillRect(105, 20, 1, 2);
  ctx.fillStyle = INK; ctx.fillRect(102, 19, 1, 2); ctx.fillRect(102, 21, Math.floor(tSec) % 2 ? 3 : 2, 1);
  ctx.fillStyle = suiteAccent; ctx.fillRect(102, 21, 1, 1);

  // Blinking server rack status LEDs inside enclosed 4-bay Server Room
  [348, 374, 400, 434].forEach((rx, idx) => {
    for (let u = 0; u < 6; u++) {
      ctx.fillStyle = u === 0 ? suiteAccent : (Math.floor(tSec * 1.8 + idx + u) % 3 ? "#3DDC97" : "#1F547A");
      ctx.fillRect(rx + 4, 41 + u * 5, 2, 2);
    }
  });

  // Cool airflow wisps pulsing gently below the Server Room mini-split AC unit
  const acTick = Math.floor(tSec * 2.2) % 4;
  ctx.fillStyle = "rgba(116,184,232,0.45)";
  ctx.fillRect(439 + acTick * 2, 26 + (acTick % 2), 4, 1);
  ctx.fillRect(449 + (3 - acTick), 28 + ((acTick + 1) % 2), 4, 1);

  // Pulsing elevator call LED on upper repo suites
  if (suite && Math.floor(tSec * 2) % 2 === 0) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(430, 256, 2, 2);
  }
}

/** Y-sortable Suite Branch & CI Telemetry Console (replaces empty reception desk on upper suites without Receptionist). */
export function drawSuiteBranchConsole(
  ctx: CanvasRenderingContext2D,
  p: WorldThemePalette,
  suite: SuiteRenderOptions,
  tSec: number
) {
  const x = 365;
  const y = 198;
  const w = 66;
  const h = 24;
  ctx.fillStyle = p.ao;
  ctx.fillRect(x + 2, y + h, w - 2, 4);
  // Console pedestal + brushed chassis
  ctx.fillStyle = INK;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = p.cabinet;
  ctx.fillRect(x + 1, y + 1, w - 2, 12);
  ctx.fillStyle = p.cabinetSh;
  ctx.fillRect(x + 1, y + 13, w - 2, 10);
  // Suite accent LED bezel bar
  ctx.fillStyle = suite.accent;
  ctx.fillRect(x + 3, y + 13, w - 6, 2);
  // Dual tilted telemetry screens on top of kiosk
  ctx.fillStyle = INK;
  ctx.fillRect(x + 6, y + 3, 24, 8);
  ctx.fillRect(x + 34, y + 3, 26, 8);
  ctx.fillStyle = "#0B0E14";
  ctx.fillRect(x + 7, y + 4, 22, 6);
  ctx.fillRect(x + 35, y + 4, 24, 6);
  // Left screen: branch pipeline sparkbars
  const ph = Math.floor(tSec * 2.4);
  [3, 5, 4, 2, 5, 3].forEach((bh, i) => {
    ctx.fillStyle = i === ph % 6 ? suite.accent : "#3DDC97";
    ctx.fillRect(x + 9 + i * 3, y + 9 - bh, 2, bh);
  });
  // Right screen: repo status lines + live heartbeat
  ctx.fillStyle = suite.accent;
  ctx.fillRect(x + 37, y + 5, 12, 1);
  ctx.fillStyle = "#74B8E8";
  ctx.fillRect(x + 37, y + 7, 16, 1);
  ctx.fillStyle = Math.floor(tSec * 2) % 2 === 0 ? "#3DDC97" : "#1F547A";
  ctx.fillRect(x + 55, y + 5, 2, 2);
  // Front cabinet vent slats
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(x + 10, y + 18, 46, 1);
  ctx.fillRect(x + 10, y + 20, 46, 1);
}

/**
 * Pixel-accurate 480x272 live miniature preview for each Building Directory repo suite card.
 * Reuses the exact studio floor, furniture, suite accents, whiteboard task count, and Tall Crew sprites
 * so every directory card matches its actual suite floor 1:1 with zero phantom staff or fake notes.
 */
export function drawMiniSuiteCutaway(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  worldId: WorldId,
  isLight: boolean,
  summary: RepoSuiteSummary,
  tSec: number,
  cachedRoomBase?: HTMLCanvasElement | null
) {
  const p = getWorldPalette(worldId, isLight);
  const wingLayout = computeFloorWingLayout(summary.agents, summary.pendingGates, { activeWing: 0 });
  const visibleAgents = wingLayout.visibleAgents;
  const dirMeta = visibleAgents.find((a) => a.id === "ORCH-01");
  const recMeta = visibleAgents.find((a) => a.id === "FRONT-01");

  const suiteOpts: SuiteRenderOptions = {
    repo: summary.repo,
    floorLabel: summary.theme.floorLabel,
    accent: summary.theme.accent,
    rugA: isLight ? summary.theme.rugALight : summary.theme.rugADark,
    rugB: isLight ? summary.theme.rugBLight : summary.theme.rugBDark,
    rugTrim: summary.theme.rugTrim,
    windowHorizon: isLight ? summary.theme.windowHorizonLight : summary.theme.windowHorizonDark,
    primaryBranch: summary.primaryBranch,
    hasReceptionist: Boolean(recMeta)
  };

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (w !== VW || h !== VH) {
    ctx.scale(w / VW, h / VH);
  }

  // 1. Blit cached static room layer (1 GPU call at 60fps) or draw directly in headless/test contexts
  if (cachedRoomBase) {
    ctx.drawImage(cachedRoomBase, 0, 0);
  } else {
    drawStaticRoomBase(ctx, p, Math.min(5, summary.openTasks), suiteOpts);
  }
  drawStaticRoomAnimations(ctx, p, tSec, suiteOpts);

  // 2. Y-sorted furniture & real crew sprites for THIS repo suite only
  const renderables: Array<{ y: number; draw: () => void }> = [];

  // Executive office desk — Director sprite drawn ONLY if Director actually belongs to this suite
  renderables.push({
    y: 58,
    draw: () => {
      drawExecChairBehind(ctx, 68, 62, p);
      if (dirMeta) {
        drawTallCrewSprite(ctx, {
          x: dirMeta.seatX,
          y: dirMeta.seatY,
          dir: dirMeta.homeFace,
          state: dirMeta.state,
          seated: true,
          seed: 1.1,
          appearance: dirMeta.appearance,
          tSec
        });
      }
    }
  });
  renderables.push({
    y: 72,
    draw: () => {
      drawDirectorExecutiveDesk(
        ctx,
        dirMeta?.state ?? "idle",
        Boolean(dirMeta),
        dirMeta?.appearance,
        false,
        p,
        tSec
      );
    }
  });

  // Conference room (with War-Room overflow seats 7..12), Break Nook (Water Cooler + Espresso), copier, and plants
  const warRoomOccupants = new Map<string, WarRoomOccupant>();
  visibleAgents
    .filter((a) => a.seatType === "war-room" && a.deskId)
    .forEach((a) => {
      warRoomOccupants.set(a.deskId!, {
        agent: a,
        x: a.seatX,
        y: a.seatY,
        dir: a.homeFace,
        state: a.state,
        seated: true
      });
    });
  renderables.push({ y: 76, draw: () => drawConferenceRoomSuite(ctx, p, warRoomOccupants, tSec) });
  renderables.push({
    y: 136,
    draw: () => {
      drawWaterCooler(ctx, 400, 114, p, tSec);
      drawEspressoNook(ctx, p, tSec, summary.runningCount > 0);
    }
  });
  renderables.push({ y: 204, draw: () => drawCopier(ctx, p, tSec) });
  STATIC_PLANTS.forEach(([px, py]) => {
    renderables.push({ y: py + 6, draw: () => drawFicusTree(ctx, px, py, p, tSec) });
  });

  // Reception desk ONLY when Receptionist is in this suite; otherwise Suite Branch Console
  if (recMeta) {
    renderables.push({
      y: 196,
      draw: () => {
        drawExecChairBehind(ctx, 391, 204, p);
        drawTallCrewSprite(ctx, {
          x: recMeta.seatX,
          y: recMeta.seatY,
          dir: recMeta.homeFace,
          state: recMeta.state,
          seated: true,
          seed: 7.2,
          appearance: recMeta.appearance,
          tSec
        });
      }
    });
    renderables.push({
      y: 214,
      draw: () => drawReceptionDesk(ctx, recMeta.state, true, recMeta.appearance, false, p, tSec)
    });
  } else {
    renderables.push({
      y: 214,
      draw: () => drawSuiteBranchConsole(ctx, p, suiteOpts, tSec)
    });
  }

  // Bullpen desks mapped 1:1 to this wing's bullpen agents (slots 1..6)
  const bullpenCrew = visibleAgents.filter(
    (a) => a.id !== "ORCH-01" && a.id !== "FRONT-01" && a.seatType === "bullpen"
  );
  const deskOwner = new Map<string, FloorAgent>();
  bullpenCrew.forEach((a) => {
    const match = DESKS.find((d) => d.id === a.deskId);
    if (match && !deskOwner.has(match.id)) deskOwner.set(match.id, a);
  });

  DESKS.forEach((d) => {
    const occ = deskOwner.get(d.id);
    renderables.push({
      y: d.y,
      draw: () => {
        drawBullpenDesk(ctx, d, occ, Boolean(occ), false, p, tSec);
        if (occ) {
          drawBullpenDeskHands(ctx, d.x, d.y, occ.appearance, occ.state, occ.num * 1.1, tSec);
        }
        drawChairSeat(ctx, d.seatX, d.seatY + 3, p);
        if (occ) {
          drawTallCrewSprite(ctx, {
            x: d.seatX,
            y: d.seatY,
            dir: "up",
            state: occ.state,
            seated: true,
            seed: occ.num * 1.1,
            appearance: occ.appearance,
            tSec
          });
        }
        drawChairBackrestInFront(ctx, d.seatX, d.seatY + 3, p);
      }
    });
  });

  // Standing crew (e.g. Archivist by server racks)
  visibleAgents
    .filter((a) => a.seatType === "standing")
    .forEach((stander) => {
      renderables.push({
        y: stander.seatY,
        draw: () =>
          drawTallCrewSprite(ctx, {
            x: stander.seatX,
            y: stander.seatY,
            dir: stander.homeFace,
            state: stander.state,
            seated: false,
            seed: stander.num * 1.1,
            appearance: stander.appearance,
            tSec
          })
      });
    });

  renderables.sort((a, b) => a.y - b.y);
  renderables.forEach((r) => r.draw());

  // 3. Crisp at-a-glance status beacons above gated ([!]) or sleeping (zZ) agents
  visibleAgents.forEach((a) => {
    const ax = a.seatX;
    const ay = a.seatY;
    if (a.state === "alert") {
      const pulse = Math.floor(tSec * 2.4) % 2 === 0;
      ctx.fillStyle = INK;
      ctx.fillRect(ax - 11, ay - 30, 22, 11);
      ctx.fillStyle = pulse ? "#FFC247" : "#F06E2B";
      ctx.fillRect(ax - 10, ay - 29, 20, 9);
      ctx.fillStyle = "#14111D";
      ctx.fillRect(ax - 1, ay - 28, 2, 4);
      ctx.fillRect(ax - 1, ay - 23, 2, 2);
    } else if (a.state === "sleeping") {
      const bob = Math.floor(tSec * 1.5) % 2;
      ctx.fillStyle = INK;
      ctx.fillRect(ax + 7, ay - 25 - bob, 13, 9);
      ctx.fillStyle = "#1F547A";
      ctx.fillRect(ax + 8, ay - 24 - bob, 11, 7);
      ctx.fillStyle = "#E8EEF5";
      ctx.fillRect(ax + 10, ay - 23 - bob, 3, 1);
      ctx.fillRect(ax + 11, ay - 22 - bob, 1, 1);
      ctx.fillRect(ax + 10, ay - 21 - bob, 3, 1);
      ctx.fillRect(ax + 14, ay - 22 - bob, 3, 1);
      ctx.fillRect(ax + 15, ay - 21 - bob, 1, 1);
      ctx.fillRect(ax + 14, ay - 20 - bob, 3, 1);
    }
  });

  ctx.restore();
}

/** Y-sortable Commercial Espresso & Break Nook (so walking north at y=100 passes behind bean hopper!). */
export function drawEspressoNook(ctx: CanvasRenderingContext2D, p: WorldThemePalette, tSec: number, espressoSteam: boolean) {
  ctx.fillStyle = p.ao; ctx.fillRect(423, 146, 42, 4);
  ctx.fillStyle = INK; ctx.fillRect(422, 116, 44, 32);
  ctx.fillStyle = p.cabinet; ctx.fillRect(423, 117, 42, 17);
  ctx.fillStyle = p.deskHi; ctx.fillRect(423, 117, 42, 2);
  ctx.fillStyle = p.cabinetSh; ctx.fillRect(423, 134, 42, 13);
  ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(444, 135, 1, 11);
  ctx.fillStyle = "rgba(240,110,43,0.45)"; ctx.fillRect(425, 134, 38, 1);
  ctx.fillStyle = INK; ctx.fillRect(426, 107, 22, 19);
  ctx.fillStyle = "#677086"; ctx.fillRect(427, 110, 20, 15);
  ctx.fillStyle = "#9BA5BA"; ctx.fillRect(427, 110, 20, 3);
  ctx.fillStyle = INK; ctx.fillRect(428, 105, 6, 5);
  ctx.fillStyle = "#4A2E1B"; ctx.fillRect(429, 106, 4, 3);
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(439, 108, 3, 2); ctx.fillRect(443, 108, 3, 2);
  ctx.fillStyle = "#181C26"; ctx.fillRect(429, 117, 16, 7);
  ctx.fillStyle = "#F06E2B"; ctx.fillRect(429, 114, 3, 2);
  ctx.fillStyle = "#74B8E8"; ctx.fillRect(434, 114, 3, 2);
  ctx.fillStyle = "#D4DCE6"; ctx.fillRect(432, 117, 4, 2); ctx.fillRect(439, 117, 4, 2);
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(433, 120, 3, 3);
  ctx.fillStyle = "#C8D2DE"; ctx.fillRect(451, 120, 4, 5);
  ctx.fillStyle = "#74B8E8"; ctx.fillRect(457, 121, 4, 4);
  if (espressoSteam) {
    const sp = Math.floor(tSec * 3.5) % 3;
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    ctx.fillRect(434, 103 - sp * 2, 2, 2);
    ctx.fillRect(437, 101 - sp * 2, 2, 2);
  }
}

/** Y-sortable multifunction network copier / printer. */
export function drawCopier(ctx: CanvasRenderingContext2D, p: WorldThemePalette, tSec: number) {
  ctx.fillStyle = p.ao; ctx.fillRect(290, 214, 26, 4);
  ctx.fillStyle = INK; ctx.fillRect(288, 192, 28, 23);
  ctx.fillStyle = p.cabinet; ctx.fillRect(289, 193, 26, 21);
  ctx.fillStyle = "#2A303E"; ctx.fillRect(289, 193, 26, 6);
  ctx.fillStyle = "#485168"; ctx.fillRect(290, 194, 24, 2);
  ctx.fillStyle = "#181C26"; ctx.fillRect(304, 199, 10, 4);
  ctx.fillStyle = "#74B8E8"; ctx.fillRect(305, 200, 5, 2);
  ctx.fillStyle = Math.floor(tSec * 2.0) % 4 === 0 ? "#F06E2B" : "#3DDC97";
  ctx.fillRect(311, 200, 2, 2);
  ctx.fillStyle = "#1B1E28"; ctx.fillRect(290, 200, 12, 5);
  const printSlide = Math.floor(tSec * 1.4) % 8 < 3 ? 2 : 0;
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(292 - printSlide, 201, 8, 3);
  ctx.fillStyle = p.cabinetSh; ctx.fillRect(290, 206, 24, 7);
  ctx.fillStyle = INK; ctx.fillRect(290, 209, 24, 1);
  ctx.fillStyle = "#7D8898"; ctx.fillRect(299, 207, 6, 1); ctx.fillRect(299, 211, 6, 1);
}

/** Compact open pixel-art laptop for Conference War-Room overflow seats (slots 7..12). */
function drawWarRoomLaptop(
  ctx: CanvasRenderingContext2D,
  lx: number,
  ly: number,
  side: "north" | "south",
  state: AgentState,
  tSec: number
) {
  const active = state === "typing" || state === "alert";
  const screenGlow =
    state === "alert"
      ? Math.floor(tSec * 2.5) % 2
        ? "#FFC247"
        : "#F06E2B"
      : state === "sleeping"
        ? "#1F547A"
        : active
          ? "#74B8E8"
          : "#3DDC97";

  if (side === "north") {
    // Facing south toward north-seated agent: aluminum lid back + subtle glow onto tabletop
    ctx.fillStyle = INK;
    ctx.fillRect(lx, ly, 10, 6);
    ctx.fillStyle = "#3E4759";
    ctx.fillRect(lx + 1, ly + 1, 8, 4);
    ctx.fillStyle = "#69758C";
    ctx.fillRect(lx + 1, ly + 1, 8, 1);
    ctx.fillStyle = screenGlow;
    ctx.fillRect(lx + 4, ly + 2, 2, 1);
    if (active) {
      ctx.fillStyle = state === "alert" ? "rgba(255,194,71,0.22)" : "rgba(116,184,232,0.22)";
      ctx.fillRect(lx + 1, ly - 1, 8, 1);
    }
  } else {
    // Facing north toward south-seated agent: visible glowing laptop screen + keyboard deck
    ctx.fillStyle = INK;
    ctx.fillRect(lx, ly, 10, 7);
    ctx.fillStyle = "#080B12";
    ctx.fillRect(lx + 1, ly + 1, 8, 3);
    ctx.fillStyle = screenGlow;
    ctx.fillRect(lx + 2, ly + 2, active ? 5 + (Math.floor(tSec * 3 + lx) % 2) : 4, 1);
    ctx.fillStyle = "#3A4254";
    ctx.fillRect(lx + 1, ly + 5, 8, 1);
  }
}

/** Y-sortable conference room table + 10 chairs + live War-Room seated overflow agents & laptops. */
export function drawConferenceRoomSuite(
  ctx: CanvasRenderingContext2D,
  p: WorldThemePalette,
  occupants?: Map<string, WarRoomOccupant>,
  tSec = 0
) {
  const northByX = new Map<number, WarRoomOccupant>();
  const southByX = new Map<number, WarRoomOccupant>();
  if (occupants) {
    for (const seat of WAR_ROOM_SEATS) {
      const occ = occupants.get(seat.id);
      if (!occ || !occ.seated) continue;
      if (seat.side === "north") northByX.set(seat.seatX, occ);
      else southByX.set(seat.seatX, occ);
    }
  }

  // 1. North chairs + seated north War-Room crew (drawn BEHIND the conference table)
  for (let cx = 194; cx <= 270; cx += 22) {
    drawChairSeat(ctx, cx, 49, p);
    const occ = northByX.get(cx);
    if (occ) {
      drawTallCrewSprite(ctx, {
        x: occ.x,
        y: occ.y,
        dir: occ.dir,
        state: occ.state,
        seated: true,
        seed: occ.agent.num * 1.1,
        appearance: occ.agent.appearance,
        tSec
      });
    }
  }

  // 2. Side chairs & Conference Table
  drawChairSeat(ctx, 173, 67, p); drawChairSeat(ctx, 291, 67, p);
  ctx.fillStyle = p.ao; ctx.fillRect(182, 82, 104, 5);
  ctx.fillStyle = INK; ctx.fillRect(180, 52, 104, 30);
  ctx.fillStyle = p.confTop; ctx.fillRect(181, 53, 102, 23);
  ctx.fillStyle = p.deskHi; ctx.fillRect(181, 53, 102, 2);
  ctx.fillStyle = p.confFront; ctx.fillRect(181, 76, 102, 5);

  const hasWarCrew = Boolean(occupants && occupants.size > 0);
  if (!hasWarCrew) {
    ctx.fillStyle = "#1E222E"; ctx.fillRect(194, 59, 12, 8); ctx.fillStyle = "#74B8E8"; ctx.fillRect(196, 60, 8, 4);
  }
  ctx.fillStyle = "#1B1E28"; ctx.fillRect(228, 62, 8, 6); ctx.fillStyle = "#3DDC97"; ctx.fillRect(231, 64, 2, 2);
  // Shift centerpiece plant left when wr-n4 is occupied so its laptop (x=255..265, y=56..62) never overlaps the plant
  const plantX = occupants?.has("wr-n4") ? 243 : 256;
  ctx.fillStyle = "#B84A20"; ctx.fillRect(plantX, 63, 6, 4);
  ctx.fillStyle = "#29845E"; ctx.fillRect(plantX - 1, 60, 8, 3);
  ctx.fillStyle = "#63CF9E"; ctx.fillRect(plantX + 1, 59, 4, 2);

  // 3. Open glowing War-Room laptops on table in front of each occupied seat
  if (occupants) {
    for (const seat of WAR_ROOM_SEATS) {
      const occ = occupants.get(seat.id);
      if (!occ) continue;
      drawWarRoomLaptop(ctx, seat.laptopX, seat.laptopY, seat.side, occ.seated ? occ.state : "idle", tSec);
    }
  }

  // 4. South chairs + seated south War-Room crew (seat -> sprite -> backrest in front!)
  for (let cx = 194; cx <= 270; cx += 22) {
    const occ = southByX.get(cx);
    if (occ) {
      drawChairSeat(ctx, cx, 84, p);
      drawTallCrewSprite(ctx, {
        x: occ.x,
        y: occ.y,
        dir: occ.dir,
        state: occ.state,
        seated: true,
        seed: occ.agent.num * 1.1,
        appearance: occ.agent.appearance,
        tSec
      });
    }
    drawChairBackrestInFront(ctx, cx, 84, p);
  }
}

export const STATIC_PLANTS: Array<[number, number]> = [
  [120, 44],
  [316, 44],
  [22, 248],
  [314, 248],
  [452, 238]
];

export { DESKS };
