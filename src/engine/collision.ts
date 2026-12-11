export const VW = 480;
export const VH = 272;
export const CELL = 8; // 60 x 34 orthogonal navigation grid
export const COLS = VW / CELL;
export const ROWS = VH / CELL;

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
  draw: boolean;
  orientation?: "horizontal" | "vertical";
  style?: "solid" | "glass";
  hc?: number;
  hf?: number;
}

export interface SolidRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DeskStation {
  id: string;
  agentId: string | null;
  x: number;
  y: number;
  seatX: number;
  seatY: number;
  exitX: number;
  exitY: number;
  roleL: "code" | "diff" | "design" | "radar";
  roleR: "code" | "diff" | "design" | "radar";
}

export const WALLS: WallRect[] = [
  { x: 0, y: 0, w: VW, h: 32, draw: false },
  { x: 0, y: 260, w: VW, h: 12, draw: false },
  { x: 0, y: 0, w: 12, h: VH, draw: false },
  { x: 468, y: 0, w: 12, h: VH, draw: false },
  // Vertical partition walls (clean T-junctions — zero floating gaps, zero protrusion past y=260)
  { x: 132, y: 28, w: 10, h: 86, draw: true, orientation: "vertical" },
  { x: 328, y: 28, w: 10, h: 86, draw: true, orientation: "vertical" },
  { x: 328, y: 176, w: 10, h: 84, draw: true, orientation: "vertical" },
  // Horizontal partition walls (drawn cleanly over vertical T-junctions)
  { x: 12, y: 108, w: 42, h: 20, draw: true, orientation: "horizontal", hc: 5, hf: 15 },
  { x: 96, y: 108, w: 112, h: 20, draw: true, orientation: "horizontal", hc: 5, hf: 15 },
  { x: 250, y: 108, w: 88, h: 20, draw: true, orientation: "horizontal", hc: 5, hf: 15 },
  // Enclosed Glass-and-Steel Server Room (MDF Closet) south partition with keycard doorway at x=366..394
  { x: 338, y: 96, w: 28, h: 12, draw: true, orientation: "horizontal", style: "glass" },
  { x: 394, y: 96, w: 74, h: 12, draw: true, orientation: "horizontal", style: "glass" }
];

export const SOLID_PROPS: SolidRect[] = [
  { id: "dir-desk", x: 40, y: 62, w: 58, h: 22 },
  { id: "dir-seat", x: 60, y: 48, w: 16, h: 12 },
  // Shifted up 4px so row r=12 (y=96..103) stays 100% open between conference chairs & south doorway
  { id: "conf-tbl", x: 168, y: 48, w: 128, h: 42 },
  // Enclosed 4-bay Server Racks & UPS cabinet inside the glass MDF room
  { id: "racks", x: 346, y: 32, w: 114, h: 40 },
  // Water cooler relocated OUTSIDE the server room into the Break Nook beside the Espresso bar
  { id: "cooler", x: 400, y: 114, w: 18, h: 28 },
  { id: "espresso", x: 420, y: 112, w: 46, h: 38 },
  { id: "break-bins", x: 450, y: 156, w: 16, h: 14 },
  { id: "reception-desk", x: 360, y: 204, w: 76, h: 24 },
  { id: "rec-seat", x: 390, y: 188, w: 16, h: 12 },
  { id: "printer", x: 288, y: 192, w: 28, h: 24 },
  { id: "p1", x: 112, y: 34, w: 16, h: 18 },
  { id: "p2", x: 308, y: 34, w: 16, h: 18 },
  { id: "p3", x: 14, y: 238, w: 16, h: 20 },
  { id: "p4", x: 306, y: 238, w: 16, h: 20 },
  { id: "p5", x: 444, y: 230, w: 16, h: 20 }
];

export interface WarRoomSeat {
  id: string;
  side: "north" | "south";
  x: number;
  y: number;
  seatX: number;
  seatY: number;
  exitX: number;
  exitY: number;
  exitPath?: Array<{ x: number; y: number }>;
  face: "up" | "down";
  laptopX: number;
  laptopY: number;
}

export const DESKS: DeskStation[] = [
  { id: "bay-arch", agentId: "CLAUDE-A", x: 68, y: 158, seatX: 68, seatY: 169, exitX: 68, exitY: 188, roleL: "code", roleR: "diff" },
  { id: "bay-ver", agentId: "CODEX-B", x: 152, y: 158, seatX: 152, seatY: 169, exitX: 152, exitY: 188, roleL: "code", roleR: "diff" },
  { id: "bay-des", agentId: "GEMINI-C", x: 236, y: 158, seatX: 236, seatY: 169, exitX: 236, exitY: 188, roleL: "design", roleR: "code" },
  { id: "bay-vac1", agentId: null, x: 68, y: 222, seatX: 68, seatY: 233, exitX: 68, exitY: 248, roleL: "code", roleR: "code" },
  { id: "bay-scr", agentId: "WRITER-E", x: 152, y: 222, seatX: 152, seatY: 233, exitX: 152, exitY: 248, roleL: "code", roleR: "code" },
  { id: "bay-vac2", agentId: null, x: 236, y: 222, seatX: 236, seatY: 233, exitX: 236, exitY: 248, roleL: "code", roleR: "code" }
];

/** 6 overflow laptop seats around the Conference War-Room table (slots 7..12 per wing, staggered X for visual clarity). */
export const WAR_ROOM_SEATS: WarRoomSeat[] = [
  { id: "wr-s1", side: "south", x: 194, y: 74, seatX: 194, seatY: 81, exitX: 194, exitY: 100, face: "up", laptopX: 189, laptopY: 70 },
  {
    id: "wr-n2",
    side: "north",
    x: 216,
    y: 54,
    seatX: 216,
    seatY: 48,
    exitX: 156,
    exitY: 100,
    exitPath: [{ x: 156, y: 48 }, { x: 156, y: 100 }],
    face: "down",
    laptopX: 211,
    laptopY: 56
  },
  { id: "wr-s3", side: "south", x: 238, y: 74, seatX: 238, seatY: 81, exitX: 238, exitY: 100, face: "up", laptopX: 233, laptopY: 70 },
  {
    id: "wr-n4",
    side: "north",
    x: 260,
    y: 54,
    seatX: 260,
    seatY: 48,
    exitX: 156,
    exitY: 100,
    exitPath: [{ x: 156, y: 48 }, { x: 156, y: 100 }],
    face: "down",
    laptopX: 255,
    laptopY: 56
  },
  { id: "wr-s4", side: "south", x: 260, y: 74, seatX: 260, seatY: 81, exitX: 260, exitY: 100, face: "up", laptopX: 255, laptopY: 70 },
  {
    id: "wr-n1",
    side: "north",
    x: 194,
    y: 54,
    seatX: 194,
    seatY: 48,
    exitX: 156,
    exitY: 100,
    exitPath: [{ x: 156, y: 48 }, { x: 156, y: 100 }],
    face: "down",
    laptopX: 189,
    laptopY: 56
  }
];

export const FLOOR_WING_CAPACITY = DESKS.length + WAR_ROOM_SEATS.length;

export function buildCollisionGrid(desks: DeskStation[] = DESKS): Uint8Array[] {
  const grid = Array.from({ length: ROWS }, () => new Uint8Array(COLS));
  const markRect = (rx: number, ry: number, rw: number, rh: number, pad = 2) => {
    const c0 = Math.max(0, Math.floor((rx - pad) / CELL));
    const c1 = Math.min(COLS - 1, Math.floor((rx + rw + pad) / CELL));
    const r0 = Math.max(0, Math.floor((ry - pad) / CELL));
    const r1 = Math.min(ROWS - 1, Math.floor((ry + rh + pad) / CELL));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) grid[r][c] = 1;
    }
  };

  WALLS.forEach((w) => markRect(w.x, w.y, w.w, w.h, 1));
  SOLID_PROPS.forEach((p) => markRect(p.x, p.y, p.w, p.h, 2));
  desks.forEach((d) => markRect(d.x - 28, d.y - 12, 56, 26, 1));
  return grid;
}

function isWalkable(grid: Uint8Array[], c: number, r: number): boolean {
  return c >= 0 && r >= 0 && c < COLS && r < ROWS && grid[r][c] === 0;
}

export function nearestWalkableCell(grid: Uint8Array[], px: number, py: number): [number, number] {
  const sc = Math.max(0, Math.min(COLS - 1, Math.floor(px / CELL)));
  const sr = Math.max(0, Math.min(ROWS - 1, Math.floor(py / CELL)));
  if (isWalkable(grid, sc, sr)) return [sc, sr];
  for (let rad = 1; rad < 10; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
        if (isWalkable(grid, sc + dc, sr + dr)) return [sc + dc, sr + dr];
      }
    }
  }
  return [sc, sr];
}

export interface Point2D {
  x: number;
  y: number;
}

export function findAStar(
  grid: Uint8Array[],
  startX: number,
  startY: number,
  goalX: number,
  goalY: number
): Point2D[] {
  const [sc, sr] = nearestWalkableCell(grid, startX, startY);
  const [gc, gr] = nearestWalkableCell(grid, goalX, goalY);
  if (sc === gc && sr === gr) return [{ x: gc * CELL + 4, y: gr * CELL + 4 }];

  const key = (c: number, r: number) => r * COLS + c;
  const open: Array<{ c: number; r: number; g: number; f: number }> = [
    { c: sc, r: sr, g: 0, f: Math.abs(gc - sc) + Math.abs(gr - sr) }
  ];
  const came = new Map<number, number>();
  const gScore = new Map<number, number>([[key(sc, sr), 0]]);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];

  while (open.length) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open.splice(bestIdx, 1)[0];
    if (cur.c === gc && cur.r === gr) {
      const pts: Point2D[] = [];
      let k: number | undefined = key(gc, gr);
      while (k !== undefined) {
        const cc = k % COLS;
        const rr = Math.floor(k / COLS);
        pts.push({ x: cc * CELL + 4, y: rr * CELL + 4 });
        k = came.get(k);
      }
      pts.reverse();
      const slim: Point2D[] = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const prev = slim[slim.length - 1];
        const curr = pts[i];
        const nxt = pts[i + 1];
        if (!((prev.x === curr.x && curr.x === nxt.x) || (prev.y === curr.y && curr.y === nxt.y))) {
          slim.push(curr);
        }
      }
      slim.push(pts[pts.length - 1]);
      return slim;
    }

    for (const [dc, dr] of dirs) {
      const nc = cur.c + dc;
      const nr = cur.r + dr;
      if (!isWalkable(grid, nc, nr)) continue;
      const nk = key(nc, nr);
      const ng = cur.g + 1;
      if (ng < (gScore.get(nk) ?? 1e9)) {
        gScore.set(nk, ng);
        came.set(nk, key(cur.c, cur.r));
        open.push({ c: nc, r: nr, g: ng, f: ng + Math.abs(gc - nc) + Math.abs(gr - nr) });
      }
    }
  }
  return [];
}
