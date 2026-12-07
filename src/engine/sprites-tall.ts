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
  pony: ["....oooooooo....", "...oHHhhhhhho...", "..oHhhhhhhhhdoo.", "..ohhhddddhhdHo."],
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
  onPhone?: boolean;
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
    const walkSwingL = !p.seated && p.state === "walking" && (wf === 1 || wf === 2);
    const walkSwingR = !p.seated && p.state === "walking" && (wf === 4 || wf === 5);
    const bodyRows = p.seated
      ? [
          "...oCCCCCCCCo...",
          "..oCcCCCCCCcCo..",
          "..ocvCCCCCCvco..",
          "..ooovvvvvvooo.."
        ]
      : [
          "...oCCCCCCCCo...",
          "..oCcCCCCCCcCo..",
          walkSwingL
            ? "..oCcCCCCCCvvo.."
            : walkSwingR
              ? "..ovvCCCCCCcCo.."
              : "..occCCCCCCcco..",
          walkSwingL
            ? "..osovvvvvvoco.."
            : walkSwingR
              ? "..ocovvvvvvoso.."
              : "..osovvvvvvoso..",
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
    if (p.onPhone) {
      const talkBob = Math.floor(p.tSec * 4.5) % 2;
      ctx.fillStyle = INK;
      ctx.fillRect(ox + 12, oy + 9, 3, 5);
      ctx.fillRect(ox + 12, oy + 5 + talkBob, 3, 6);
      ctx.fillStyle = p.appearance.shirt;
      ctx.fillRect(ox + 13, oy + 10, 1, 3);
      ctx.fillStyle = p.appearance.skin;
      ctx.fillRect(ox + 13, oy + 8 + talkBob, 1, 2);
      ctx.fillStyle = "#2A3040";
      ctx.fillRect(ox + 13, oy + 6 + talkBob, 1, 4);
      ctx.fillStyle = "#3DDC97";
      ctx.fillRect(ox + 15, oy + 7 + talkBob, 1, 1);
    }
    return;
  }

  if (p.dir === "left" || p.dir === "right") {
    const flip = p.dir === "left";
    // Crisp right-edge ink outline on face profile; padded to exact 22 rows so feet align at y+7 with shadow at y+8!
    const eye = blink ? "....odddssso...." : "....odddsweo....";
    const sideTorso =
      !p.seated && p.state === "walking" && (wf === 1 || wf === 2)
        ? [
            "....oCCCaaCo....",
            "....oCCoCCaCo...",
            "....oCvocCCso...",
            "....ovvovvvvo..."
          ]
        : !p.seated && p.state === "walking" && (wf === 4 || wf === 5)
          ? [
              "....oCCCaaCo....",
              "...oCoCCCaCo....",
              "...osovCCaCo....",
              "....oovvvvvvo..."
            ]
          : [
              "....oCCCaaCo....",
              "....oCCoCoaCo...",
              "....oCCosoaCo...",
              "....ovvovvvvo..."
            ];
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
        ...sideTorso,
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
  const walkSwingL = !p.seated && p.state === "walking" && (wf === 1 || wf === 2);
  const walkSwingR = !p.seated && p.state === "walking" && (wf === 4 || wf === 5);
  const bodyRows = p.seated
    ? [
        "...oCCCaaCCCo...",
        "..oCcCCaaCCcCo..",
        "..ocvCCaaCCvco..",
        "..oovCCaaCCvoo..",
        "..oovccaaCcvoo..",
        "...ovvvccvvvo...",
        "...oooooooooo..."
      ]
    : [
        "...oCCCaaCCCo...",
        "..oCcCCaaCCcCo..",
        walkSwingL
          ? "..osvCCaaCCcco.."
          : walkSwingR
            ? "..occCCaaCCvso.."
            : "..ocvCCaaCCvco..",
        walkSwingL
          ? "..oovccaaccoso.."
          : walkSwingR
            ? "..osoccaaccvoo.."
            : "..osoccaaccoso..",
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
  if (p.onPhone) {
    const talkBob = Math.floor(p.tSec * 4.5) % 2;
    // Raised screen-left arm holding VoIP handset against ear (matches left-wing desk phone)
    ctx.fillStyle = INK;
    ctx.fillRect(ox + 1, oy + 10, 3, 5);
    ctx.fillRect(ox + 1, oy + 5 + talkBob, 3, 6);
    ctx.fillStyle = p.appearance.shirt;
    ctx.fillRect(ox + 2, oy + 11, 1, 3);
    ctx.fillStyle = p.appearance.skin;
    ctx.fillRect(ox + 2, oy + 8 + talkBob, 1, 2);
    ctx.fillStyle = "#2A3040";
    ctx.fillRect(ox + 2, oy + 6 + talkBob, 1, 4);
    ctx.fillStyle = "#3DDC97";
    ctx.fillRect(ox, oy + 7 + talkBob, 1, 1);
    // Coiled cord trailing down toward left desk phone
    ctx.fillStyle = "#181B24";
    ctx.fillRect(ox, oy + 11 + talkBob, 1, 2);
    ctx.fillRect(ox - 1, oy + 13, 1, 2);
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
 * Draws natural angled, bent-elbow forearms and hands resting on a bullpen desk's
 * keyboard (left hand tapping) and wireless mouse (right hand gliding).
 * Sleeves taper cleanly inward from seated shoulders instead of sticking up like straight pipes.
 * Skipped when sleeping!
 */
export function drawBullpenDeskHands(
  ctx: CanvasRenderingContext2D,
  deskX: number,
  deskY: number,
  appearance: AgentAppearance,
  state: AgentState,
  seed: number,
  tSec: number,
  onPhone = false
) {
  if (state === "sleeping") return;
  const active = !onPhone && (state === "typing" || state === "alert");
  const { mx, my } = getMouseOffset(tSec, seed, active);
  const tap = active ? Math.floor((tSec + seed) * 5.2) % 2 : 0;
  const shiftL = active ? (Math.floor((tSec + seed) * 2.1) % 3) - 1 : 0;

  // Helper: draws a low, natural foreshortened top-down arm resting on the near desk edge
  // (never shooting vertically above the seated head!).
  const drawAngledArm = (
    shoulderX: number,
    elbowX: number,
    handX: number,
    handY: number,
    side: "left" | "right"
  ) => {
    const hiOffset = side === "left" ? 0 : 1;
    // Compact tucked upper-arm/elbow flowing from seated shoulder (y = deskY + 5 .. deskY + 11)
    ctx.fillStyle = INK;
    ctx.fillRect(shoulderX - 1, deskY + 8, 4, 4);
    ctx.fillRect(elbowX - 1, deskY + 4, 4, 5);
    ctx.fillStyle = appearance.shirtSh;
    ctx.fillRect(shoulderX, deskY + 9, 2, 3);
    ctx.fillStyle = appearance.shirt;
    ctx.fillRect(elbowX, deskY + 5, 2, 4);
    ctx.fillStyle = appearance.shirtHi;
    ctx.fillRect(elbowX + hiOffset, deskY + 5, 1, 3);

    // Short foreshortened forearm resting on desk edge (y = handY + 1 .. deskY + 5)
    const wristH = Math.max(2, deskY + 5 - (handY + 1));
    ctx.fillStyle = INK;
    ctx.fillRect(handX - 1, handY + 1, 4, wristH);
    ctx.fillStyle = appearance.shirt;
    ctx.fillRect(handX, handY + 2, 2, Math.max(1, wristH - 1));
    ctx.fillStyle = appearance.shirtHi;
    ctx.fillRect(handX + hiOffset, handY + 2, 1, Math.max(1, wristH - 2));
    // Crisp 1px shaded wrist cuff
    ctx.fillStyle = appearance.shirtSh;
    ctx.fillRect(handX, handY + 1, 2, 1);

    // Compact sculpted 3x2 hand + fingertip highlight resting squarely on keys / mouse
    ctx.fillStyle = INK;
    ctx.fillRect(handX - 1, handY - 1, 5, 3);
    ctx.fillStyle = appearance.skin;
    ctx.fillRect(handX, handY, 3, 2);
    ctx.fillStyle = appearance.skinHi;
    ctx.fillRect(handX + (side === "left" ? 0 : 1), handY, 2, 1);
  };

  // Left arm: shoulder (-6) -> tucked elbow (-7) -> inward-angled hand on near-edge keyboard (-6 + shiftL, deskY + 1)
  const lx = Math.round(deskX - 6 + shiftL);
  const ly = Math.round(deskY + 1 + (tap === 0 && active ? -1 : 0));
  drawAngledArm(deskX - 6, deskX - 7, lx, ly, "left");

  // Right arm: skipped when raised holding desk handset!
  if (!onPhone) {
    const rx = Math.round(deskX + 6 + mx);
    const ry = Math.round(deskY + 1 + my);
    drawAngledArm(deskX + 4, deskX + 6, rx, ry, "right");
  }
}

/**
 * Draws natural bent-elbow, shoulder-connected arms & hands resting on the desk blotter directly
 * in front of a south-facing executive (Director) or front-desk (Reception) agent, matching the
 * sculpted top-down forearm/cuff/hand proportions of the bullpen crew.
 */
export function drawSouthDeskHands(
  ctx: CanvasRenderingContext2D,
  seatX: number,
  deskY: number,
  appearance: AgentAppearance,
  state: AgentState,
  seed: number,
  tSec: number,
  reachOffset = 0,
  onPhone = false
) {
  if (state === "sleeping") return;
  const active = !onPhone && (state === "typing" || state === "alert");
  const { mx, my } = getMouseOffset(tSec, seed, active);
  const tap = active ? Math.floor((tSec + seed) * 5.0) % 2 : 0;
  const shiftR = active ? (Math.floor((tSec + seed) * 2.1) % 3) - 1 : 0;

  const drawSouthArm = (
    shoulderX: number,
    elbowX: number,
    handX: number,
    handY: number,
    side: "left" | "right"
  ) => {
    const hiOffset = side === "left" ? 0 : 1;
    // Upper arm / shoulder sleeve seamlessly exiting the seated torso over the back desk edge
    ctx.fillStyle = INK;
    ctx.fillRect(shoulderX - 1, deskY - 12, 4, 4);
    ctx.fillRect(elbowX - 1, deskY - 10, 4, 5);
    ctx.fillStyle = appearance.shirtSh;
    ctx.fillRect(shoulderX, deskY - 11, 2, 3);
    ctx.fillStyle = appearance.shirt;
    ctx.fillRect(elbowX, deskY - 9, 2, 4);
    ctx.fillStyle = appearance.shirtHi;
    ctx.fillRect(elbowX + hiOffset, deskY - 9, 1, 3);

    // Tapered forearm angling smoothly inward from elbow to wrist cuff
    const armTop = deskY - 7;
    const armH = Math.max(2, handY - armTop);
    ctx.fillStyle = INK;
    ctx.fillRect(handX - 1, armTop, 4, armH + 1);
    ctx.fillStyle = appearance.shirt;
    ctx.fillRect(handX, armTop, 2, armH);
    ctx.fillStyle = appearance.shirtHi;
    ctx.fillRect(handX + hiOffset, armTop, 1, Math.max(1, armH - 1));
    // Crisp 1px shaded wrist cuff right behind hand
    ctx.fillStyle = appearance.shirtSh;
    ctx.fillRect(handX, handY - 1, 2, 1);

    // Compact sculpted 3x2 hand + highlight resting cleanly on mouse / keyboard
    ctx.fillStyle = INK;
    ctx.fillRect(handX - 1, handY - 1, 5, 3);
    ctx.fillStyle = appearance.skin;
    ctx.fillRect(handX, handY, 3, 2);
    ctx.fillStyle = appearance.skinHi;
    ctx.fillRect(handX + (side === "left" ? 1 : 0), handY, 2, 1);
  };

  // Screen-left arm (operator's right arm): skipped when raised holding desk handset!
  if (!onPhone) {
    const lx = Math.round(seatX - 5 + mx);
    const ly = Math.round(deskY - 5 + reachOffset + my);
    drawSouthArm(seatX - 5, seatX - 6, lx, ly, "left");
  }

  // Screen-right arm (operator's left arm): shoulder (+3) -> tucked elbow (+4) -> inward hand on keyboard (+2 + shiftR)
  const rx = Math.round(seatX + 2 + shiftR);
  const ry = Math.round(deskY - 5 + reachOffset + (tap === 1 && active ? 1 : 0));
  drawSouthArm(seatX + 3, seatX + 4, rx, ry, "right");
}

/** Tight headshot source crop (14x13) covering full hair, face, glasses, headset & upper collar. */
export const PORTRAIT_CROP = { sx: 1, sy: 1, sw: 14, sh: 13 } as const;

/** Renders a crisp zoomed front-facing headshot portrait onto any square canvas (Sidebar, Strip, Baseball Card, Avatar Builder). */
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

  ctx.fillStyle = isLight ? "#EBF0F6" : "#0A0C12";
  ctx.fillRect(0, 0, w, h);

  // Subtle Cyclorama studio rim-light backdrop tinted softly by outfit & dawn horizon
  const g = ctx.createLinearGradient(0, h, w, 0);
  g.addColorStop(0, isLight ? "rgba(31,84,122,0.16)" : "rgba(31,84,122,0.34)");
  g.addColorStop(0.55, isLight ? "rgba(255,255,255,0.12)" : "rgba(18,22,34,0.10)");
  g.addColorStop(1, isLight ? "rgba(240,110,43,0.18)" : "rgba(240,110,43,0.26)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.5, h * 0.44, Math.max(1, w * 0.08), w * 0.5, h * 0.46, w * 0.62);
  glow.addColorStop(0, isLight ? "rgba(255,255,255,0.45)" : "rgba(116,184,232,0.16)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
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

  // Strict integer pixel magnification on the tight 14x13 headshot crop so the head dominates the frame cleanly
  const scale = Math.max(1, Math.floor(Math.min(w / PORTRAIT_CROP.sw, h / (PORTRAIT_CROP.sh + 1))));
  const dw = PORTRAIT_CROP.sw * scale;
  const dh = PORTRAIT_CROP.sh * scale;
  const dx = Math.floor((w - dw) / 2);
  const dy = h - dh;
  ctx.drawImage(
    tmp,
    PORTRAIT_CROP.sx,
    PORTRAIT_CROP.sy,
    PORTRAIT_CROP.sw,
    PORTRAIT_CROP.sh,
    dx,
    dy,
    dw,
    dh
  );
}
