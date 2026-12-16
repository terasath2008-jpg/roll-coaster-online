/*
 * Shared layout for the waterfall, the river with its bridge, and the sheep field.
 * Everything here sits well away from the default track lane (x near 0 from the station)
 * and from the fair props. forestProps.ts reads isInSceneryZone() so trees and rocks keep
 * clear of these spots; trees outside them are placed exactly as before.
 */

// Waterfall: a cliff on the back-left edge of the island, with its pool in front of it.
export const CLIFF_XZ: [number, number] = [-48, -44];
export const POOL_XZ: [number, number] = [-44.6, -40.9];
export const POOL_RADIUS = 4;

// River: a shallow channel from the left rim inward. Points are the centre line (x, z).
export const RIVER_POINTS: Array<[number, number]> = [
  [-74, 30],
  [-68, 21],
  [-63, 12],
  [-61, 3],
  [-59, -6],
];
export const RIVER_HALF_WIDTH = 2.2;

// Sheep field: open ground on the right-hand rim, with the sheep and the kids playing in it.
export const FIELD_XZ: [number, number] = [49, 44];
export const FIELD_RADIUS = 9;

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2)) : 0;
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

/** True if (x, z) is inside any of the scenery zones, grown by `clear`. */
export function isInSceneryZone(x: number, z: number, clear: number): boolean {
  if (Math.hypot(x - CLIFF_XZ[0], z - CLIFF_XZ[1]) < 7.5 + clear) return true;
  if (Math.hypot(x - POOL_XZ[0], z - POOL_XZ[1]) < POOL_RADIUS + 1.5 + clear) return true;
  if (Math.hypot(x - FIELD_XZ[0], z - FIELD_XZ[1]) < FIELD_RADIUS + clear) return true;
  for (let i = 0; i < RIVER_POINTS.length - 1; i++) {
    const [x1, z1] = RIVER_POINTS[i];
    const [x2, z2] = RIVER_POINTS[i + 1];
    if (distToSegment(x, z, x1, z1, x2, z2) < RIVER_HALF_WIDTH + 2 + clear) return true;
  }
  return false;
}
