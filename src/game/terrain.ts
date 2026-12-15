/**
 * Deterministic floating grassy island terrain math shared by both
 * the 3D procedural island builder and pure track clearance logic.
 */

export const ISLAND_BASE_RADIUS = 62;

/**
 * Uneven organic coastline radius as a function of polar angle (radians).
 */
export function islandRadiusAtAngle(angle: number): number {
  return (
    ISLAND_BASE_RADIUS +
    Math.sin(angle * 3 + 0.4) * 5.2 +
    Math.cos(angle * 5 - 1.1) * 3.1 +
    Math.sin(angle * 7 + 2.0) * 1.6
  );
}

/**
 * Returns true if (x, z) lies inside the grassy top of the floating island.
 */
export function isPointOverIsland(x: number, z: number, margin = 0): boolean {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  return r <= islandRadiusAtAngle(angle) - margin;
}

/**
 * Smooth rolling ground height on the floating island (meters).
 * Station zone around (0, 22) is kept gently flat for clean wooden platform grounding.
 */
export function groundHeightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const maxR = islandRadiusAtAngle(angle);

  // Outside island edge: taper slightly down at rim
  if (r > maxR) {
    return -1.0;
  }

  // Gentle low-poly rolling hills
  const hills =
    Math.sin(x * 0.055 + 0.3) * Math.cos(z * 0.052 - 0.2) * 1.45 +
    Math.sin((x + z) * 0.032) * 0.75 +
    0.55;

  // Flatten near the station platform (0, 22) and central fairground plaza (0, 0)
  const distStation = Math.hypot(x - 0, z - 22);
  const stationFlatten = Math.min(1, Math.max(0, (distStation - 8) / 10));

  const distFerris = Math.hypot(x - 18, z + 34);
  const ferrisFlatten = Math.min(1, Math.max(0, (distFerris - 10) / 10));

  const flattenFactor = stationFlatten * ferrisFlatten;

  // Rim bevel near outer edge
  const edgeT = Math.max(0, Math.min(1, (maxR - r) / 6));
  return 0.4 + hills * flattenFactor * edgeT;
}
