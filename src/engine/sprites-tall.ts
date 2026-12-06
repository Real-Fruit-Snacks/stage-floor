import type { AgentAppearance, AgentState, FacingDir } from "../transport/types";

const INK = "#14111D";

function buildPalette(a: AgentAppearance): Record<string, string> {
  return {
    o: INK,
    h: a.hair,
    H: a.hairHi,
    d: a.hairSh,
    s: a.skin,
    S: a.skinHi,
    k: a.skinSh,
    b: "rgba(240,110,43,0.34)",
    w: "#FFFFFF",
    e: INK,
    c: a.shirt,
    C: a.shirtHi,
    v: a.shirtSh,
    a: a.accent,
    p: a.pants,
    P: "#D8DCE4",
    g: "#74B8E8",
    m: "#F06E2B"
  };
}

function paintMatrix(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  rows: string[],
  pal: Record<string, string>,
  flipX = false
) {
  for (let r = 0; r < rows.length; r++) {
    const line = rows[r];
    const len = line.length;
    for (let c = 0; c < len; c++) {
      const ch = line[c];
      if (ch === ".") continue;
      const fill = pal[ch];
      if (!fill) continue;
      ctx.fillStyle = fill;
      ctx.fillRect(Math.round(ox + (flipX ? len - 1 - c : c)), Math.round(oy + r), 1, 1);
    }
  }
}

const HAIR_FRONT: Record<AgentAppearance["hairStyle"], string[]> = {
  part: [".....oooooo.....", "...ooHHHHhhoo...", "..oHHhhhhhhddo..", "..ohhhddddhhdo.."],
  bob: ["....oooooooo....", "...oHHHHHHHHo...", "..oHhhhhhhhhdo..", "..ohhhddddhhdo.."],
  curly: ["...oo.oooo.oo...", "..oHhoHHHHohho..", "..oHhhhhhhhhdo..", ".oohhhddddhhdoo."],
  pony: ["....oooooooo....", "...oHHhhhhhho...", "..oHhhhhhhhhdoo.", "..ohhhddddhhdHho"],
  cap: ["....oooooooo....", "...oHHhhhhhho...", "..oHHHHHHHHHho..", "..ooooooooooooo."],
  messy: ["...oo.oooo.oo...", "...oHHhhhhhho...", "..oHhhhhhhhhdo..", "..ohddhhhdhhdo.."]
};

export interface TallSpriteDrawParams {
  x: number;
  y: number;
  dir: FacingDir;
  state: AgentState;
  seated: boolean;
  holdingCoffee?: boolean;
  seed: number;
  appearance: AgentAppearance;
  tSec: number;
}

/**
 * Locked Option B — Tall Studio Crew (18x26 / 16x24 handcrafted 3-tone bitmap sprites).
 * Supports true 4-directional 6-frame walking, grounded seated poses (zero floating legs),
 * natural blinks, glasses, studio headsets, and steaming coffee mugs.
 */
export function drawTallCrewSprite(ctx: CanvasRenderingContext2D, p: TallSpriteDrawParams) {
  const pal = buildPalette(p.appearance);
  const blink = (p.tSec + p.seed) % 4.3 > 4.14;
  const typeStep = Math.floor((p.tSec + p.seed) * 3.4) & 1;
  const wf = p.state === "walking" ? Math.floor((p.tSec + p.seed) * 6.0) % 6 : 0;
  const bob = p.state === "walking" && (wf === 1 || wf === 4) ? 1 : 0;
  const ox = Math.round(p.x - 8);
  const oy = Math.round(p.y - (p.seated ? 11 : 14) - bob);

  if (!p.seated) {
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.fillRect(Math.round(p.x - 5), Math.round(p.y + 8), 10, 2);
  }

  const standingLegs =
    p.dir === "left" || p.dir === "right"
      ? wf === 1 || wf === 2
        ? ["....oppp..op....", "...oPPo...oPo...", "...ooo....ooo..."]
        : wf === 4 || wf === 5
          ? [".....op..pppo...", "....oPo..oPPo...", "....ooo...ooo..."]
          : [".....oppppo.....", ".....oPPPPo.....", ".....oooooo....."]
      : wf === 1 || wf === 2
        ? ["....oppp.oo.....", "....oPPo.oppo...", "....oooo..ooo..."]
        : wf === 4 || wf === 5
          ? [".....oo.pppo....", "...oppo.oPPo....", "...ooo..oooo...."]
          : ["....oppooppo....", "....oPPooPPo....", "....oooooooo...."];

  if (p.dir === "up") {
    const shL = p.seated && p.state === "typing" && typeStep === 0 ? "s" : "c";
    const shR = p.seated && p.state === "typing" && typeStep === 1 ? "s" : "c";
    const bodyRows = p.seated
      ? ["...oCCCCCCCCo...", `..o${shL}cCCCCCCc${shR}o..`, "..occCCCCCCcco..", "..ooovvvvvvooo.."]
      : [
          "...oCCCCCCCCo...",
          "..oCcCCCCCCcCo..",
          "..occCCCCCCcco..",
          "..ocovvvvvvoco..",
          "..ooovvvvvvooo..",
          "....ovvvvvvo....",
          "....ovvvvvvo....",
          "....oooooooo....",
          ...standingLegs
        ];
    paintMatrix(
      ctx,
      ox,
      oy,
      [
        "....oooooooo....",
        "...oHHHHHHHHo...",
        "..oHhhhhhhhhdo..",
        "..ohhhhhhhhhdo..",
        "..ohhhddddhhdo..",
        "..ohdddddddddo..",
        "..ohdddddddddo..",
        "...oddddddddo...",
        "....okkkkkko....",
        "....oooooooo....",
        ...bodyRows
      ],
      pal
    );
    return;
  }

  if (p.dir === "left" || p.dir === "right") {
    const eye = blink ? "....odddssso...." : "....odddswes....";
    const arm =
      wf === 1 || wf === 2
        ? "....oCcsCCvCo..."
        : wf === 4 || wf === 5
          ? "....oCCcCCsCo..."
          : "....oCCsCCaCo...";
    paintMatrix(
      ctx,
      ox,
      oy,
      [
        "....ooooooo.....",
        "...oHHHHhhho....",
        "..oHhhhhhhddo...",
        "..ohhhddhssso...",
        eye,
        "....odddsees....",
        "....oddssssso...",
        ".....okkkkko....",
        ".....ooooooo....",
        "....oCCCaaCo....",
        "....oCCcCCaCo...",
        arm,
        "....ovvvvvvvo...",
        ...(p.seated ? [] : ["....ovvvvvvvo...", "....ovvvvvvvo...", ".....ooooooo....", ...standingLegs])
      ],
      pal,
      p.dir === "left"
    );
    return;
  }

  // Front-facing (Director seated behind executive desk, or walking south)
  const eye1 = p.state === "sleeping" || blink ? "..osssssssssso.." : "..osswesswesso..";
  const armL = p.state === "typing" && typeStep === 0 ? "s" : "c";
  const armR = p.state === "typing" && typeStep === 1 ? "s" : "c";
  const bodyRows = p.seated
    ? [
        "...oCCCaaCCCo...",
        "..oCcCCaaCCcCo..",
        `..o${armL}cCCaaCCc${armR}o..`,
        "..osoccaaccoso.."
      ]
    : [
        "...oCCCaaCCCo...",
        "..oCcCCaaCCcCo..",
        `..o${armL}cCCaaCCc${armR}o..`,
        "..osoccaaccoso..",
        "..ooovvvvvvooo..",
        "....ovvvvvvo....",
        "....ovvvvvvo....",
        "....oooooooo....",
        ...standingLegs
      ];

  paintMatrix(
    ctx,
    ox,
    oy,
    [
      "................",
      "................",
      "................",
      "...oooooooooo...",
      "..oSSSSSSSSSSo..",
      "..osssssssssso..",
      eye1,
      "..osseesseesso..",
      "..osbssssssbso..",
      "...okkkkkkkko...",
      "....oooooooo....",
      ...bodyRows
    ],
    pal
  );
  paintMatrix(ctx, ox, oy, HAIR_FRONT[p.appearance.hairStyle], pal);

  if (p.appearance.hairStyle === "bob") {
    paintMatrix(ctx, ox, oy + 5, ["..oh........ho..", "..oh........ho..", "..od........do.."], pal);
  }
  if (p.appearance.glasses) {
    ctx.fillStyle = "rgba(116,184,232,0.44)";
    ctx.fillRect(ox + 4, oy + 6, 3, 2);
    ctx.fillRect(ox + 9, oy + 6, 3, 2);
    ctx.fillStyle = "#74B8E8";
    ctx.fillRect(ox + 7, oy + 6, 2, 1);
  }
  if (p.appearance.headset) {
    paintMatrix(ctx, ox, oy + 4, [".oo..........oo.", ".om..........mo.", ".om..........mo.", ".oo..........oo."], pal);
  }
  if (p.holdingCoffee) {
    paintMatrix(ctx, ox + 13, oy + 11, ["ooo", "wmw", "www", "ooo"], pal);
  }
}

/** Deterministic mouse micro-glide offset shared by desk mouse and seated hand so they move in lockstep. */
export function getMouseOffset(tSec: number, seed: number, active: boolean): { mx: number; my: number } {
  if (!active) return { mx: 0, my: 0 };
  const phase = tSec * 2.3 + seed * 1.7;
  const mx = Math.round(Math.sin(phase) * 1.45);
  const my = Math.round(Math.cos(phase * 0.85) * 0.85);
  return { mx, my };
}

/**
 * Draws forearms/sleeves and animated hands reaching forward onto a bullpen desk's
 * keyboard (left hand tapping) and wireless mouse (right hand gliding).
 */
export function drawBullpenDeskHands(
  ctx: CanvasRenderingContext2D,
  deskX: number,
  deskY: number,
  appearance: AgentAppearance,
  state: AgentState,
  seed: number,
  tSec: number
) {
  const active = state === "typing" || state === "alert";
  const { mx, my } = getMouseOffset(tSec, seed, active);
  const tap = active ? Math.floor((tSec + seed) * 5.2) % 2 : 0;
  const shiftL = active ? Math.floor((tSec + seed) * 2.1) % 3 - 1 : 0;

  // Left forearm & hand reaching onto mechanical keyboard
  const lx = Math.round(deskX - 8 + shiftL);
  const ly = Math.round(deskY - 1 + (tap === 0 && active ? -1 : 0));
  ctx.fillStyle = INK;
  ctx.fillRect(lx - 1, ly + 2, 5, 6);
  ctx.fillStyle = appearance.shirt;
  ctx.fillRect(lx, ly + 3, 3, 4);
  ctx.fillStyle = appearance.shirtHi;
  ctx.fillRect(lx, ly + 3, 1, 3);
  // Hand / fingers on keycaps
  ctx.fillStyle = INK;
  ctx.fillRect(lx - 1, ly - 1, 5, 4);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(lx, ly, 3, 2);
  ctx.fillStyle = appearance.skinHi;
  ctx.fillRect(lx, ly, 2, 1);

  // Right forearm & hand resting on and gliding the wireless mouse
  const rx = Math.round(deskX + 8 + mx);
  const ry = Math.round(deskY - 1 + my);
  ctx.fillStyle = INK;
  ctx.fillRect(rx - 1, ry + 2, 5, 6);
  ctx.fillStyle = appearance.shirt;
  ctx.fillRect(rx, ry + 3, 3, 4);
  ctx.fillStyle = appearance.shirtHi;
  ctx.fillRect(rx + 2, ry + 3, 1, 3);
  // Hand resting atop the mouse
  ctx.fillStyle = INK;
  ctx.fillRect(rx - 1, ry - 1, 5, 4);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(rx, ry, 3, 2);
  ctx.fillStyle = appearance.skinHi;
  ctx.fillRect(rx + 1, ry, 1, 1);
}

/**
 * Draws forearms/hands resting over the north edge of a south-facing executive or reception desk
 * (Director / Receptionist typing on keyboard & sliding mouse behind their rear-facing monitors).
 */
export function drawSouthDeskHands(
  ctx: CanvasRenderingContext2D,
  deskX: number,
  deskY: number,
  appearance: AgentAppearance,
  state: AgentState,
  seed: number,
  tSec: number
) {
  const active = state === "typing" || state === "alert";
  const { mx, my } = getMouseOffset(tSec, seed, active);
  const tap = active ? Math.floor((tSec + seed) * 5.0) % 2 : 0;

  // Agent faces south, so from camera perspective their RIGHT hand (mouse) is on the LEFT side of the desk,
  // and their LEFT hand (keyboard) is center-right!
  const mouseX = Math.round(deskX - 11 + mx);
  const mouseY = Math.round(deskY - 8 + my);
  ctx.fillStyle = INK;
  ctx.fillRect(mouseX - 1, mouseY - 1, 5, 4);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(mouseX, mouseY, 3, 2);
  ctx.fillStyle = appearance.skinHi;
  ctx.fillRect(mouseX, mouseY, 1, 1);

  const kbX = Math.round(deskX - 2 + (active ? (tap ? 1 : -1) : 0));
  const kbY = Math.round(deskY - 8 + (tap === 1 && active ? 1 : 0));
  ctx.fillStyle = INK;
  ctx.fillRect(kbX - 1, kbY - 1, 5, 4);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(kbX, kbY, 3, 2);
  ctx.fillStyle = appearance.skinHi;
  ctx.fillRect(kbX + 1, kbY, 1, 1);
}

/** Renders a crisp zoomed front-facing portrait onto any square canvas (Sidebar, Strip, Baseball Card, Avatar Builder). */
export function drawTallCrewPortrait(
  canvas: HTMLCanvasElement,
  appearance: AgentAppearance,
  isLight: boolean
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = isLight ? "#E9EEF2" : "#0A0B10";
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, h, w, 0);
  g.addColorStop(0, "rgba(31,84,122,0.34)");
  g.addColorStop(1, "rgba(240,110,43,0.24)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const tmp = document.createElement("canvas");
  tmp.width = 20;
  tmp.height = 20;
  const tc = tmp.getContext("2d");
  if (!tc) return;
  tc.imageSmoothingEnabled = false;

  drawTallCrewSprite(tc, {
    x: 10,
    y: 12,
    dir: "down",
    state: "idle",
    seated: true,
    seed: 0,
    appearance,
    tSec: 0.5
  });

  const pad = Math.round(w * 0.06);
  ctx.drawImage(tmp, pad, pad, w - pad * 2, h - pad * 2);
}
