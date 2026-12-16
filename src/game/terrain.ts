/**
 * Deterministic floating grassy island terrain math shared by both
 * the 3D procedural island builder and pure track clearance logic.
 */

export const ISLAND_BASE_RADIUS = 74;

// The island used to end at this base radius. Ground heights inside it are unchanged,
// so the old meadow, the station and the coaster's default run keep their exact shape.
const PREVIOUS_BASE_RADIUS = 62;

/** Uneven organic coastline offset as a function of polar angle (radians). */
function coastWobble(angle: number): number {
  return (
    Math.sin(angle * 3 + 0.4) * 5.2 +
    Math.cos(angle * 5 - 1.1) * 3.1 +
    Math.sin(angle * 7 + 2.0) * 1.6
  );
}

/**
 * Uneven organic coastline radius as a function of polar angle (radians).
 */
export function islandRadiusAtAngle(angle: number): number {
  return ISLAND_BASE_RADIUS + coastWobble(angle);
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

  // Inside the previous coast: the original rim bevel, so the old meadow is unchanged.
  const oldMaxR = PREVIOUS_BASE_RADIUS + coastWobble(angle);
  if (r <= oldMaxR) {
    const edgeT = Math.max(0, Math.min(1, (oldMaxR - r) / 6));
    return 0.4 + hills * flattenFactor * edgeT;
  }

  // Outer meadow added in the extension: starts level with the old rim, rolls in,
  // and bevels down to the new coast.
  const rampT = Math.min(1, (r - oldMaxR) / 6);
  const edgeT = Math.max(0, Math.min(1, (maxR - r) / 6));
  return 0.4 + hills * flattenFactor * rampT * edgeT;
}
