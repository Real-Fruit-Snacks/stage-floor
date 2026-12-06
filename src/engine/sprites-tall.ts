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

const HAIR_BACK_TOP: Record<AgentAppearance["hairStyle"], string[]> = {
  part: ["....oooooooo....", "...oHHHHHHHHo...", "..oHhhhhhhhhdo.."],
  bob: ["....oooooooo....", "...oHHHHHHHHo...", "..oHhhhhhhhhdo.."],
  curly: ["...oo.oooo.oo...", "..oHhoHHHHohho..", ".oHhhhhhhhhhdo.."],
  pony: ["....oooooooo....", "...oHHHHHHHHo...", "..oHhhhhhhhhdoo."],
  cap: ["....oooooooo....", "...oHHHHHHHHo...", "..oHHHHHHHHHho.."],
  messy: ["...oo.oooo.oo...", "...oHHhhhhhho...", "..oHhhhhhhhhdo.."]
};

const HAIR_SIDE_TOP: Record<AgentAppearance["hairStyle"], string[]> = {
  part: ["....ooooooo.....", "...oHHHHhhho....", "..oHhhhhhhddo..."],
  bob: ["....ooooooo.....", "...oHHHHHHHHo...", "..oHhhhhhhddo..."],
  curly: ["...oo.ooooo.....", "..oHhoHHHHhho...", ".ooHhhhhhhddo..."],
  pony: ["....ooooooo.....", ".oooHHHHhhho....", ".oHohhhhhhddo..."],
  cap: ["....ooooooo.....", "...oHHHHHHHHoo..", "..oHHHHHHHHHHHo."],
  messy: ["...oo.ooooo.....", "...oHHhhhhhho...", "..oHhhhhhhddo..."]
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
 * Locked Option B — Tall Studio Crew (16x24 handcrafted 3-tone bitmap sprites).
 * Supports full 4-directional 6-frame walking, distinct hair styles, headsets, glasses,
 * and coffee mugs in all 4 directions, plus grounded seated poses.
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
        "................",
        ...HAIR_BACK_TOP[p.appearance.hairStyle],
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
    // Back-view hairstyle details (ponytail bun, cap adjuster strap, bob fringe)
    if (p.appearance.hairStyle === "pony") {
      paintMatrix(ctx, ox + 6, oy + 5, ["oooo", "oHho", "oddo", "oooo"], pal);
    } else if (p.appearance.hairStyle === "cap") {
      paintMatrix(ctx, ox + 5, oy + 5, ["oooooo", "oaaaao"], pal);
    } else if (p.appearance.hairStyle === "bob") {
      paintMatrix(ctx, ox, oy + 7, ["..oh........do..", "..od........do.."], pal);
    }
    if (p.appearance.headset) {
      paintMatrix(ctx, ox, oy + 5, [".oo..........oo.", ".om..........mo.", ".oo..........oo."], pal);
      ctx.fillStyle = "#F06E2B";
      ctx.fillRect(ox + 4, oy + 2, 8, 1);
    }
    if (p.holdingCoffee && !p.seated) {
      paintMatrix(ctx, ox + 13, oy + 12, ["ooo", "wmw", "www", "ooo"], pal);
    }
    return;
  }

  if (p.dir === "left" || p.dir === "right") {
    const flip = p.dir === "left";
    // Crisp right-edge ink outline on face profile; padded to exact 22 rows so feet align at y+7 with shadow at y+8!
    const eye = blink ? "....odddssso...." : "....odddsweo....";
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
        "................",
        "................",
        "................",
        ...HAIR_SIDE_TOP[p.appearance.hairStyle],
        "..ohhhddhsso....",
        eye,
        "....odddseeo....",
        "....oddsssso....",
        ".....okkkko.....",
        ".....oooooo.....",
        "....oCCCaaCo....",
        "....oCCcCCaCo...",
        arm,
        "....ovvvvvvvo...",
        ...(p.seated ? [] : ["....ovvvvvvvo...", "....ovvvvvvvo...", ".....ooooooo....", ...standingLegs])
      ],
      pal,
      flip
    );
    if (p.appearance.glasses) {
      ctx.fillStyle = "rgba(116,184,232,0.55)";
      ctx.fillRect(flip ? ox + 4 : ox + 9, oy + 7, 3, 2);
    }
    if (p.appearance.headset) {
      ctx.fillStyle = INK;
      ctx.fillRect(flip ? ox + 8 : ox + 5, oy + 7, 3, 4);
      ctx.fillStyle = "#F06E2B";
      ctx.fillRect(flip ? ox + 9 : ox + 6, oy + 8, 1, 2);
    }
    if (p.holdingCoffee && !p.seated) {
      paintMatrix(ctx, flip ? ox + 1 : ox + 12, oy + 14, ["ooo", "wmw", "www", "ooo"], pal);
    }
    return;
  }

  // Front-facing (Director & Receptionist behind desks, or walking south)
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
  if (p.holdingCoffee && !p.seated) {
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
 * Draws shoulder-connected forearms/sleeves and animated hands reaching forward onto a bullpen desk's
 * keyboard (left hand tapping) and wireless mouse (right hand gliding). Skipped when sleeping!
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
  if (state === "sleeping") return;
  const active = state === "typing" || state === "alert";
  const { mx, my } = getMouseOffset(tSec, seed, active);
  const tap = active ? Math.floor((tSec + seed) * 5.2) % 2 : 0;
  const shiftL = active ? (Math.floor((tSec + seed) * 2.1) % 3) - 1 : 0;

  // Left arm seamlessly connecting seated shoulder (deskX - 6, deskY + 11) forward onto keyboard
  const lx = Math.round(deskX - 8 + shiftL);
  const ly = Math.round(deskY - 1 + (tap === 0 && active ? -1 : 0));
  ctx.fillStyle = INK;
  ctx.fillRect(lx - 1, ly + 2, 5, 10);
  ctx.fillStyle = appearance.shirt;
  ctx.fillRect(lx, ly + 3, 3, 9);
  ctx.fillStyle = appearance.shirtHi;
  ctx.fillRect(lx, ly + 3, 1, 8);
  // Hand / fingers on keycaps
  ctx.fillStyle = INK;
  ctx.fillRect(lx - 1, ly - 1, 5, 4);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(lx, ly, 3, 2);
  ctx.fillStyle = appearance.skinHi;
  ctx.fillRect(lx, ly, 2, 1);

  // Right arm seamlessly connecting seated shoulder (deskX + 6, deskY + 11) forward onto wireless mouse
  const rx = Math.round(deskX + 6 + mx);
  const ry = Math.round(deskY - 1 + my);
  ctx.fillStyle = INK;
  ctx.fillRect(rx - 1, ry + 2, 5, 11);
  ctx.fillStyle = appearance.shirt;
  ctx.fillRect(rx, ry + 3, 3, 10);
  ctx.fillStyle = appearance.shirtHi;
  ctx.fillRect(rx + 2, ry + 3, 1, 9);
  // Hand resting atop the moving wireless mouse
  ctx.fillStyle = INK;
  ctx.fillRect(rx - 1, ry - 1, 5, 4);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(rx, ry, 3, 2);
  ctx.fillStyle = appearance.skinHi;
  ctx.fillRect(rx + 1, ry, 1, 1);
}

/**
 * Draws forearms/hands resting clearly on the unobstructed left/north keyboard & mouse mat
 * of a south-facing executive or reception desk (to the left of the rear-facing dual monitors).
 */
export function drawSouthDeskHands(
  ctx: CanvasRenderingContext2D,
  matX: number,
  deskY: number,
  appearance: AgentAppearance,
  state: AgentState,
  seed: number,
  tSec: number
) {
  if (state === "sleeping") return;
  const active = state === "typing" || state === "alert";
  const { mx, my } = getMouseOffset(tSec, seed, active);
  const tap = active ? Math.floor((tSec + seed) * 5.0) % 2 : 0;

  // Facing south: operator's right hand (mouse) sits on the left of the blotter; left hand taps keyboard
  const mouseX = Math.round(matX + 2 + mx);
  const mouseY = Math.round(deskY - 7 + my);
  ctx.fillStyle = INK;
  ctx.fillRect(mouseX - 1, mouseY - 2, 5, 5);
  ctx.fillStyle = appearance.shirt;
  ctx.fillRect(mouseX, mouseY - 2, 3, 2);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(mouseX, mouseY, 3, 2);

  const kbX = Math.round(matX + 10 + (active ? (tap ? 1 : -1) : 0));
  const kbY = Math.round(deskY - 7 + (tap === 1 && active ? 1 : 0));
  ctx.fillStyle = INK;
  ctx.fillRect(kbX - 1, kbY - 2, 5, 5);
  ctx.fillStyle = appearance.shirt;
  ctx.fillRect(kbX, kbY - 2, 3, 2);
  ctx.fillStyle = appearance.skin;
  ctx.fillRect(kbX, kbY, 3, 2);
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
  tmp.width = 16;
  tmp.height = 16;
  const tc = tmp.getContext("2d");
  if (!tc) return;
  tc.imageSmoothingEnabled = false;

  drawTallCrewSprite(tc, {
    x: 8,
    y: 12,
    dir: "down",
    state: "idle",
    seated: true,
    seed: 0,
    appearance,
    tSec: 0.5
  });

  // Strict integer pixel magnification so eyes, glasses & earcups never warp across uneven widths
  const scale = Math.max(1, Math.floor(Math.min(w, h) / 16));
  const dw = 16 * scale;
  const dh = 16 * scale;
  const dx = Math.floor((w - dw) / 2);
  const dy = h - dh;
  ctx.drawImage(tmp, dx, dy, dw, dh);
}
