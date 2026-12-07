/**
 * Cameras for 2D games. Every view is an orthographic camera described by two angles:
 *
 *  - yaw: which way the character faces on screen (S = towards the viewer, E = screen right,
 *    N = away from the viewer, W = screen left; the diagonals in between)
 *  - elevation: how far the camera looks down (0° = side-on, 30° = 2:1 isometric, 90° = straight down)
 *
 * Screen space (the "view" frame) is: x right, y up, d towards the viewer (bigger d = closer).
 * World space is BadCharacters' frame: +Y up, the character faces +Z, its left is +X.
 */

export type ViewId = 'side' | 'iso' | 'topdown';
export type DirName = 'S' | 'SE' | 'E' | 'NE' | 'N' | 'NW' | 'W' | 'SW';

/** facing directions → yaw in degrees (0 = facing the viewer, 90 = facing screen right) */
export const DIRECTIONS: Record<DirName, number> = { S: 0, SE: 45, E: 90, NE: 135, N: 180, NW: 225, W: 270, SW: 315 };
export const ALL_DIRS = Object.keys(DIRECTIONS) as DirName[];

export interface ViewPreset {
  label: string;
  blurb: string;
  /** camera elevation, degrees */
  elevation: number;
  directions: DirName[];
}

export const VIEWS: Record<ViewId, ViewPreset> = {
  side: {
    label: 'Side',
    blurb: 'Platformers and brawlers. One direction: flip the sprite in your engine for the other.',
    elevation: 0,
    directions: ['E'],
  },
  iso: {
    label: 'Isometric',
    blurb: '2:1 isometric (camera 30° down, matches 2:1 tiles). Eight directions.',
    elevation: 30,
    directions: ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'],
  },
  topdown: {
    label: 'Top-down',
    blurb: 'Three-quarter top-down (camera 45° down). Four directions; ask for eight with --dirs.',
    elevation: 45,
    directions: ['S', 'E', 'N', 'W'],
  },
};

/** world → view rotation for one facing direction and camera elevation (a 3×3 matrix, row-major) */
export interface ViewTransform {
  m: Float64Array;
}

export function viewTransform(yawDeg: number, elevationDeg: number): ViewTransform {
  const a = (yawDeg * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e);
  // yaw about +Y: x' = x·cos + z·sin, z' = −x·sin + z·cos (turns the character's +Z forward to +X at 90°)
  // then the camera tilts down by e: y" = y·cos e − z'·sin e, d = y·sin e + z'·cos e
  const m = new Float64Array([
    ca, 0, sa,
    sa * se, ce, -ca * se,
    -sa * ce, se, ca * ce,
  ]);
  return { m };
}

export function applyView(t: ViewTransform, x: number, y: number, z: number, out: Float64Array, o = 0): void {
  const m = t.m;
  out[o] = m[0] * x + m[1] * y + m[2] * z;
  out[o + 1] = m[3] * x + m[4] * y + m[5] * z;
  out[o + 2] = m[6] * x + m[7] * y + m[8] * z;
}

export function parseDirs(s: string): DirName[] {
  const dirs = s.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean);
  for (const d of dirs) if (!(d in DIRECTIONS)) throw new Error(`unknown direction "${d}" (use ${ALL_DIRS.join(', ')})`);
  return dirs as DirName[];
}
