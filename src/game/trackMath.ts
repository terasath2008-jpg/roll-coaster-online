import { groundHeightAt, isPointOverIsland } from './terrain';
import type { SteeringInput, TrackNode, TrackSample } from './types';

export const PIECE_LENGTH = 1.6;
export const INITIAL_STRAIGHT_PIECES = 6;
export const FINISH_CONTINUATION_PIECES = 7;

export const STATION_START = {
  x: 0,
  y: 4.2,
  z: 22,
  yaw: 0, // facing -Z (sin(0)=0, -cos(0)=-1)
};

export const MIN_SAFE_CLEARANCE = 2.6;
export const OFF_ISLAND_MIN_Y = 2.8;
export const MAX_PITCH_RAD = (38 * Math.PI) / 180;
export const MIN_PITCH_RAD = (-36 * Math.PI) / 180;
export const MAX_BANK_RAD = (28 * Math.PI) / 180;

export interface BuilderState {
  x: number;
  y: number;
  z: number;
  yaw: number; // radians; 0 faces -Z, positive turns left (+yaw rotates CCW around +Y)
  pitch: number; // radians; positive climbs (+Y), negative descends
  yawRate: number; // radians/sec
  bank: number; // radians
  totalDistance: number;
  lastPieceDistance: number;
  piecesCount: number;
  // Minimum impulse timers so quick taps still steer cleanly
  tapTimers: {
    left: number;
    right: number;
    up: number;
    down: number;
  };
  nodes: TrackNode[];
}

export interface RideState {
  distance: number; // current arc-length along track
  speed: number; // current m/s
  bank: number; // smoothed visual bank angle
  finishArchDistance: number;
  totalTrackDistance: number;
  finished: boolean;
  passedArch: boolean;
  wasFastDownhill: boolean;
}

export function createInitialBuilderState(): BuilderState {
  const nodes: TrackNode[] = [];
  let dist = 0;

  for (let i = 0; i <= INITIAL_STRAIGHT_PIECES; i++) {
    const z = STATION_START.z - i * PIECE_LENGTH;
    dist = i * PIECE_LENGTH;
    nodes.push({
      x: STATION_START.x,
      y: STATION_START.y,
      z,
      yaw: STATION_START.yaw,
      pitch: 0,
      bank: 0,
      distance: dist,
    });
  }

  const last = nodes[nodes.length - 1];
  return {
    x: last.x,
    y: last.y,
    z: last.z,
    yaw: last.yaw,
    pitch: 0,
    yawRate: 0,
    bank: 0,
    totalDistance: dist,
    lastPieceDistance: dist,
    piecesCount: INITIAL_STRAIGHT_PIECES,
    tapTimers: { left: 0, right: 0, up: 0, down: 0 },
    nodes,
  };
}

export function registerTapImpulse(
  state: BuilderState,
  dir: keyof SteeringInput,
  duration = 0.16
): void {
  state.tapTimers[dir] = Math.max(state.tapTimers[dir], duration);
}

export function minSafeHeightAt(x: number, z: number): number {
  if (isPointOverIsland(x, z, -2)) {
    return groundHeightAt(x, z) + MIN_SAFE_CLEARANCE;
  }
  return OFF_ISLAND_MIN_Y;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  const t = 1 - Math.exp(-lambda * dt);
  return current + (target - current) * t;
}

/**
 * Advances continuous track construction by dt seconds.
 * Returns the number of newly committed pieces on this step.
 */
export function stepBuilder(
  state: BuilderState,
  input: SteeringInput,
  dt: number,
  buildingSpeed: number,
  turningStrengthDeg: number
): number {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  if (clampedDt <= 0) return 0;

  // Decrement tap buffers
  const leftActive = input.left || state.tapTimers.left > 0;
  const rightActive = input.right || state.tapTimers.right > 0;
  const upActive = input.up || state.tapTimers.up > 0;
  const downActive = input.down || state.tapTimers.down > 0;

  state.tapTimers.left = Math.max(0, state.tapTimers.left - clampedDt);
  state.tapTimers.right = Math.max(0, state.tapTimers.right - clampedDt);
  state.tapTimers.up = Math.max(0, state.tapTimers.up - clampedDt);
  state.tapTimers.down = Math.max(0, state.tapTimers.down - clampedDt);

  // Horizontal steering (Left = +yaw, Right = -yaw)
  const turnSign = (leftActive ? 1 : 0) - (rightActive ? 1 : 0);
  const maxTurnRad = (turningStrengthDeg * Math.PI) / 180;
  const targetYawRate = turnSign * maxTurnRad;

  // Smooth response when turning, smooth release damping back to 0
  const yawLambda = turnSign !== 0 ? 7.5 : 5.5;
  state.yawRate = damp(state.yawRate, targetYawRate, yawLambda, clampedDt);
  state.yaw += state.yawRate * clampedDt;

  // Vertical steering (Up = climb +, Down = descend -)
  const pitchSign = (upActive ? 1 : 0) - (downActive ? 1 : 0);
  const pitchSpeed = (46 * Math.PI) / 180; // rad/s climb/descent rate
  if (pitchSign !== 0) {
    state.pitch += pitchSign * pitchSpeed * clampedDt;
    state.pitch = Math.max(MIN_PITCH_RAD, Math.min(MAX_PITCH_RAD, state.pitch));
  } else {
    // Smoothly level track when vertical steering is released
    state.pitch = damp(state.pitch, 0, 4.2, clampedDt);
  }

  // Safety floor guard: prevent descents below safe height above ground
  const lookAheadDist = 2.4;
  const aheadX = state.x - Math.sin(state.yaw) * Math.cos(state.pitch) * lookAheadDist;
  const aheadZ = state.z - Math.cos(state.yaw) * Math.cos(state.pitch) * lookAheadDist;
  const safeAheadY = minSafeHeightAt(aheadX, aheadZ);
  const safeHereY = minSafeHeightAt(state.x, state.z);
  const targetSafeY = Math.max(safeHereY, safeAheadY);

  if (state.y <= targetSafeY + 1.4 && state.pitch < 0) {
    // Softly level out before reaching minimum clearance
    const closeness = Math.max(0, Math.min(1, (targetSafeY + 1.4 - state.y) / 1.4));
    const minAllowedPitch = -0.05 * (1 - closeness) + 0.14 * closeness;
    if (state.pitch < minAllowedPitch) {
      state.pitch = damp(state.pitch, Math.max(0, minAllowedPitch), 12, clampedDt);
    }
  }

  // Gentle banking into turns
  const targetBank = Math.max(-MAX_BANK_RAD, Math.min(MAX_BANK_RAD, state.yawRate * 0.42));
  state.bank = damp(state.bank, targetBank, 6.0, clampedDt);

  // Move tip forward along heading vector:
  // forward = (-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
  const stepDist = buildingSpeed * clampedDt;
  const cosP = Math.cos(state.pitch);
  const sinP = Math.sin(state.pitch);
  state.x += -Math.sin(state.yaw) * cosP * stepDist;
  state.y += sinP * stepDist;
  state.z += -Math.cos(state.yaw) * cosP * stepDist;

  // Hard floor clamp so it never tunnels below safe height
  const currentSafeY = minSafeHeightAt(state.x, state.z);
  if (state.y < currentSafeY) {
    state.y = currentSafeY;
    if (state.pitch < 0) state.pitch = 0;
  }

  state.totalDistance += stepDist;

  // Emit discrete track nodes every PIECE_LENGTH
  let added = 0;
  while (state.totalDistance - state.lastPieceDistance >= PIECE_LENGTH) {
    state.lastPieceDistance += PIECE_LENGTH;
    const overshoot = state.totalDistance - state.lastPieceDistance;
    // Interpolate exact node position at lastPieceDistance
    const nx = state.x - -Math.sin(state.yaw) * cosP * overshoot;
    const ny = Math.max(currentSafeY, state.y - sinP * overshoot);
    const nz = state.z - -Math.cos(state.yaw) * cosP * overshoot;

    state.nodes.push({
      x: nx,
      y: ny,
      z: nz,
      yaw: state.yaw,
      pitch: state.pitch,
      bank: state.bank,
      distance: state.lastPieceDistance,
    });
    state.piecesCount += 1;
    added += 1;
  }

  return added;
}

/**
 * Appends the finish arch anchor distance and a short leveled continuation
 * beyond the finish arch so the coaster car rides cleanly through it.
 */
export function finalizeTrackForRide(state: BuilderState): {
  nodes: TrackNode[];
  finishArchDistance: number;
  totalTrackDistance: number;
  riddenPiecesCount: number;
} {
  // Clone existing committed nodes
  const nodes = state.nodes.map((n) => ({ ...n }));
  const lastNode = nodes[nodes.length - 1];
  const finishArchDistance = lastNode.distance;
  const riddenPiecesCount = state.piecesCount;

  let curX = lastNode.x;
  let curY = lastNode.y;
  let curZ = lastNode.z;
  let curPitch = lastNode.pitch;
  let curBank = lastNode.bank;
  const curYaw = lastNode.yaw;
  let curDist = lastNode.distance;

  for (let i = 1; i <= FINISH_CONTINUATION_PIECES; i++) {
    // Smoothly level out pitch & bank on the final stretch
    curPitch *= 0.55;
    curBank *= 0.45;
    const cosP = Math.cos(curPitch);
    const sinP = Math.sin(curPitch);
    curX += -Math.sin(curYaw) * cosP * PIECE_LENGTH;
    curY = Math.max(minSafeHeightAt(curX, curZ), curY + sinP * PIECE_LENGTH);
    curZ += -Math.cos(curYaw) * cosP * PIECE_LENGTH;
    curDist += PIECE_LENGTH;

    nodes.push({
      x: curX,
      y: curY,
      z: curZ,
      yaw: curYaw,
      pitch: curPitch,
      bank: curBank,
      distance: curDist,
    });
  }

  return {
    nodes,
    finishArchDistance,
    totalTrackDistance: curDist,
    riddenPiecesCount,
  };
}

/**
 * Samples position, tangent, bank, pitch, and yaw at an arbitrary arc-length distance
 * using smooth Catmull-Rom interpolation across the committed track nodes.
 */
export function sampleTrackAtDistance(nodes: TrackNode[], distance: number): TrackSample {
  if (nodes.length === 0) {
    return {
      x: 0,
      y: STATION_START.y,
      z: STATION_START.z,
      tx: 0,
      ty: 0,
      tz: -1,
      bank: 0,
      pitch: 0,
      yaw: 0,
    };
  }
  if (nodes.length === 1 || distance <= 0) {
    const n0 = nodes[0];
    const n1 = nodes[Math.min(1, nodes.length - 1)];
    const dx = n1.x - n0.x;
    const dy = n1.y - n0.y;
    const dz = n1.z - n0.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    return {
      x: n0.x,
      y: n0.y,
      z: n0.z,
      tx: dx / len,
      ty: dy / len,
      tz: dz / len,
      bank: n0.bank,
      pitch: n0.pitch,
      yaw: n0.yaw,
    };
  }

  const totalDist = nodes[nodes.length - 1].distance;
  const clampedDist = Math.max(0, Math.min(totalDist, distance));

  // Binary search segment index
  let lo = 0;
  let hi = nodes.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (nodes[mid].distance <= clampedDist) lo = mid;
    else hi = mid - 1;
  }

  const i1 = lo;
  const i0 = Math.max(0, i1 - 1);
  const i2 = Math.min(nodes.length - 1, i1 + 1);
  const i3 = Math.min(nodes.length - 1, i1 + 2);

  const n0 = nodes[i0];
  const n1 = nodes[i1];
  const n2 = nodes[i2];
  const n3 = nodes[i3];

  const segSpan = Math.max(1e-5, n2.distance - n1.distance);
  const t = Math.max(0, Math.min(1, (clampedDist - n1.distance) / segSpan));
  const t2 = t * t;
  const t3 = t2 * t;

  // Catmull-Rom spline position & derivative
  const cr = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

  const crDeriv = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 *
    (-p0 +
      p2 +
      2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t +
      3 * (-p0 + 3 * p1 - 3 * p2 + p3) * t2);

  const x = cr(n0.x, n1.x, n2.x, n3.x);
  const y = cr(n0.y, n1.y, n2.y, n3.y);
  const z = cr(n0.z, n1.z, n2.z, n3.z);

  let tx = crDeriv(n0.x, n1.x, n2.x, n3.x);
  let ty = crDeriv(n0.y, n1.y, n2.y, n3.y);
  let tz = crDeriv(n0.z, n1.z, n2.z, n3.z);
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;

  const bank = n1.bank + (n2.bank - n1.bank) * t;
  const pitch = Math.asin(Math.max(-1, Math.min(1, ty)));
  const yaw = Math.atan2(-tx, -tz);

  return { x, y, z, tx, ty, tz, bank, pitch, yaw };
}

export function createInitialRideState(
  finishArchDistance: number,
  totalTrackDistance: number,
  cruiseSpeed: number
): RideState {
  return {
    distance: 0,
    speed: Math.max(5.5, cruiseSpeed * 0.72), // launch acceleration feel
    bank: 0,
    finishArchDistance,
    totalTrackDistance,
    finished: false,
    passedArch: false,
    wasFastDownhill: false,
  };
}

export interface RideStepEvents {
  justPassedArch: boolean;
  justEnteredFastDownhill: boolean;
  justFinished: boolean;
  sample: TrackSample;
}

/**
 * Advances the coaster car along the finalized track with slope-driven physics.
 * Slows down on climbs, accelerates on descents, settles toward cruiseSpeed on flats,
 * clamps between comfortable min/max bounds so it never stalls or becomes unfollowable.
 */
export function stepRideSimulation(
  ride: RideState,
  nodes: TrackNode[],
  dt: number,
  cruiseSpeed: number
): RideStepEvents {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const sampleBefore = sampleTrackAtDistance(nodes, ride.distance);

  const minSpeed = Math.max(4.8, cruiseSpeed * 0.44);
  const maxSpeed = Math.min(34, cruiseSpeed * 1.85);

  // Slope component: sample.ty > 0 is climb, < 0 is descent
  const slope = sampleBefore.ty;
  const gravityEffect = -slope * 26.0; // accelerates downhill, decelerates uphill
  const cruiseRestore = (cruiseSpeed - ride.speed) * (Math.abs(slope) < 0.08 ? 1.8 : 0.75);

  ride.speed += (gravityEffect + cruiseRestore) * clampedDt;
  ride.speed = Math.max(minSpeed, Math.min(maxSpeed, ride.speed));

  ride.distance += ride.speed * clampedDt;

  let justPassedArch = false;
  if (!ride.passedArch && ride.distance >= ride.finishArchDistance) {
    ride.passedArch = true;
    justPassedArch = true;
  }

  let justFinished = false;
  if (ride.distance >= ride.totalTrackDistance) {
    ride.distance = ride.totalTrackDistance;
    if (!ride.finished) {
      ride.finished = true;
      justFinished = true;
    }
  }

  const sample = sampleTrackAtDistance(nodes, ride.distance);
  ride.bank = damp(ride.bank, sample.bank, 8.0, clampedDt);

  const isFastDownhill = sample.ty < -0.18 && ride.speed > cruiseSpeed * 1.18;
  const justEnteredFastDownhill = isFastDownhill && !ride.wasFastDownhill;
  ride.wasFastDownhill = isFastDownhill;

  return {
    justPassedArch,
    justEnteredFastDownhill,
    justFinished,
    sample,
  };
}
