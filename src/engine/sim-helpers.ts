import type { Point2D } from "./collision.ts";

export interface GoHomeJobState {
  type: "go-home";
  pts?: Point2D[];
  idx?: number;
  returnPts?: Point2D[];
  returnIdx?: number;
}

/** Builds reverse behind-desk return waypoints so behind-desk agents never cross their desk on re-seat. */
export function buildReturnToSeatPath(
  seatX: number,
  seatY: number,
  exitPath?: Point2D[]
): Point2D[] {
  const rev = exitPath && exitPath.length > 0 ? [...exitPath].reverse().slice(1) : [];
  return [...rev, { x: seatX, y: seatY }];
}

/**
 * Decides whether a go-home job should abort safely when A* finds no path (instead of walking through walls).
 * Returns true if the job must abort cleanly; false if it has valid waypoints to walk.
 */
export function isGoHomePathBlocked(pts: Point2D[] | undefined): boolean {
  return !pts || pts.length === 0;
}

/**
 * Invalidates cached A* paths after World Editor prop edits, WITHOUT clobbering a go-home job
 * that has already reached exitX/exitY and is mid-return behind its desk.
 */
export function invalidateJobPathIfSafe(
  job: { type: string; pts?: Point2D[]; idx?: number; returnPts?: Point2D[] }
): void {
  if (job.type === "astar") {
    job.pts = undefined;
    job.idx = 0;
  } else if (job.type === "go-home" && !job.returnPts) {
    job.pts = undefined;
    job.idx = 0;
  }
}
