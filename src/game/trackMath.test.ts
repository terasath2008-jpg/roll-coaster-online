import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialBuilderState,
  createInitialRideState,
  finalizeTrackForRide,
  FINISH_CONTINUATION_PIECES,
  INITIAL_STRAIGHT_PIECES,
  minSafeHeightAt,
  PIECE_LENGTH,
  registerTapImpulse,
  sampleTrackAtDistance,
  stepBuilder,
  stepRideSimulation,
} from './trackMath';
import { groundHeightAt, isPointOverIsland } from './terrain';

test('initial builder state starts with straight raised station track', () => {
  const b = createInitialBuilderState();
  assert.equal(b.piecesCount, INITIAL_STRAIGHT_PIECES);
  assert.equal(b.nodes.length, INITIAL_STRAIGHT_PIECES + 1);
  assert.equal(b.yaw, 0);
  assert.equal(b.pitch, 0);
  assert.ok(b.y > groundHeightAt(b.x, b.z) + 2);
});

test('continuous building advances straight and increments track pieces', () => {
  const b = createInitialBuilderState();
  const none = { left: false, right: false, up: false, down: false };
  for (let i = 0; i < 40; i++) {
    stepBuilder(b, none, 0.05, 5.2, 48);
  }
  assert.ok(b.piecesCount > INITIAL_STRAIGHT_PIECES);
  assert.ok(Math.abs(b.x) < 0.01);
  assert.ok(b.z < 10);
});

test('left and right steering turn smoothly and release straightens turn', () => {
  const b = createInitialBuilderState();
  for (let i = 0; i < 20; i++) {
    stepBuilder(b, { left: true, right: false, up: false, down: false }, 0.05, 5.2, 48);
  }
  assert.ok(b.yaw > 0.3, 'left turn increases yaw');
  assert.ok(b.yawRate > 0.3);

  const yawAfterTurn = b.yaw;
  for (let i = 0; i < 30; i++) {
    stepBuilder(b, { left: false, right: false, up: false, down: false }, 0.05, 5.2, 48);
  }
  assert.ok(Math.abs(b.yawRate) < 0.05, 'yawRate damps back toward zero on release');
  assert.ok(b.yaw >= yawAfterTurn);
});

test('quick tap impulse creates steering even after button release', () => {
  const b = createInitialBuilderState();
  registerTapImpulse(b, 'right');
  stepBuilder(b, { left: false, right: false, up: false, down: false }, 0.05, 5.2, 48);
  stepBuilder(b, { left: false, right: false, up: false, down: false }, 0.05, 5.2, 48);
  assert.ok(b.yaw < -0.02, 'tap impulse steers right');
});

test('combined horizontal and vertical steering climbs and turns together', () => {
  const b = createInitialBuilderState();
  const startY = b.y;
  for (let i = 0; i < 25; i++) {
    stepBuilder(b, { left: true, right: false, up: true, down: false }, 0.05, 5.2, 48);
  }
  assert.ok(b.y > startY + 1.5, 'climbing increases height');
  assert.ok(b.yaw > 0.4, 'turning changes yaw simultaneously');
});

test('descent is prevented from dropping below safe height above ground', () => {
  const b = createInitialBuilderState();
  for (let i = 0; i < 80; i++) {
    stepBuilder(b, { left: false, right: false, up: false, down: true }, 0.05, 6.0, 48);
  }
  const safeY = minSafeHeightAt(b.x, b.z);
  assert.ok(b.y >= safeY - 0.001, `y=${b.y} must stay >= safeY=${safeY}`);
});

test('finalizeTrackForRide appends finish continuation beyond finish arch', () => {
  const b = createInitialBuilderState();
  for (let i = 0; i < 20; i++) {
    stepBuilder(b, { left: false, right: false, up: true, down: false }, 0.05, 5.2, 48);
  }
  const finalized = finalizeTrackForRide(b);
  assert.equal(finalized.riddenPiecesCount, b.piecesCount);
  assert.equal(finalized.nodes.length, b.nodes.length + FINISH_CONTINUATION_PIECES);
  assert.ok(
    Math.abs(finalized.totalTrackDistance - finalized.finishArchDistance - FINISH_CONTINUATION_PIECES * PIECE_LENGTH) < 0.01
  );
});

test('ride simulation slows on climbs, speeds up on descents, and never stalls', () => {
  const b = createInitialBuilderState();
  // Build a climb then a steep descent
  for (let i = 0; i < 30; i++) {
    stepBuilder(b, { left: false, right: false, up: true, down: false }, 0.05, 6, 48);
  }
  for (let i = 0; i < 40; i++) {
    stepBuilder(b, { left: false, right: false, up: false, down: true }, 0.05, 6, 48);
  }
  const { nodes, finishArchDistance, totalTrackDistance } = finalizeTrackForRide(b);
  const ride = createInitialRideState(finishArchDistance, totalTrackDistance, 13);

  let minObserved = Infinity;
  let maxObserved = 0;
  let sawArch = false;

  while (!ride.finished) {
    const ev = stepRideSimulation(ride, nodes, 0.04, 13);
    minObserved = Math.min(minObserved, ride.speed);
    maxObserved = Math.max(maxObserved, ride.speed);
    if (ev.justPassedArch) sawArch = true;
  }

  assert.ok(minObserved >= 4.8, 'never stalls on climbs');
  assert.ok(maxObserved > 13.5, 'accelerates on descents');
  assert.ok(sawArch, 'passes finish arch before finishing');
  assert.equal(ride.finished, true);
});

test('sampleTrackAtDistance returns normalized tangents and valid island checks', () => {
  const b = createInitialBuilderState();
  const sample = sampleTrackAtDistance(b.nodes, 3.2);
  const mag = Math.hypot(sample.tx, sample.ty, sample.tz);
  assert.ok(Math.abs(mag - 1) < 0.001);
  assert.equal(isPointOverIsland(0, 0), true);
  assert.equal(isPointOverIsland(200, 200), false);
});
