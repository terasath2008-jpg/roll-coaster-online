import * as THREE from 'three';
import type { GamePhase, TrackNode } from '../game/types';
import { groundHeightAt, isPointOverIsland } from '../game/terrain';
import { sampleTrackAtDistance, type RideState } from '../game/trackMath';
import { FAIR_DISCS, FAIR_SEGMENTS } from './fairProps';
import { isInSceneryZone } from './sceneryZones';

/*
 * A cartoon train race: a second little train runs on its own lane beside a straight part
 * of the coaster, then pulls ahead and stops. It is visual only: no collision, no effect on
 * the coaster's speed, camera, car or replay. The lane is offset from the real track in its
 * straight window, on the ground, and it is only used if it clears the island edge, the
 * scenery, the walk keep-outs and the rest of the track.
 */

const LANE_OFFSET = 6.5; // metres from the coaster centre line to the train centre line
const WINDOW_MIN = 8; // the straight part must be at least this long to race
const WINDOW_MAX = 28; // longest side-by-side stretch
const STRAIGHT_TOL = 0.05; // radians of heading change allowed across the straight part
const SEARCH_STEP = 0.5; // metres between heading samples
const LANE_BACK = 0; // the train waits at the window's start until the coaster arrives
const LANE_AHEAD = 18; // and runs this far past it before stopping
const CATCH_UP = 1.6; // after the window the train pulls ahead of the coaster this much faster
const TRACK_CLEAR = 4.0; // minimum distance from the train lane to any other part of the track
const WHEEL_R = 0.34;

// Walk and fair keep-outs, the same footprints walkMode.ts uses (station, Ferris wheel, circus).
const KEEP_DISCS: Array<[number, number, number]> = [
  [0, 22, 9],
  [18, -34, 17],
  [-10, -26, 11],
  ...FAIR_DISCS,
];

interface Lane {
  s: number; // coaster arc distance where the side-by-side window starts
  e: number; // ... and where it ends
  side: number; // +1 or -1: which side of the coaster the train runs on
  back: number;
  ahead: number;
}

export interface TrainRace {
  group: THREE.Group;
  /** Returns 'enter' or 'exit' when the train starts or stops running alongside the coaster. */
  update: (dt: number, phase: GamePhase, ride: RideState | null, nodes: TrackNode[]) => 'enter' | 'exit' | null;
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2)) : 0;
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

interface LanePose {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** Lane position for an arc a along the lane (0 = side-by-side start). Straight beyond the window. */
function laneAt(nodes: TrackNode[], lane: Lane, a: number): LanePose {
  const Lw = lane.e - lane.s;
  if (a < 0) {
    const p = laneAt(nodes, lane, 0);
    return { x: p.x + p.dx * a, z: p.z + p.dz * a, dx: p.dx, dz: p.dz };
  }
  if (a > Lw) {
    const p = laneAt(nodes, lane, Lw);
    return { x: p.x + p.dx * (a - Lw), z: p.z + p.dz * (a - Lw), dx: p.dx, dz: p.dz };
  }
  const t = sampleTrackAtDistance(nodes, lane.s + a);
  const h = Math.hypot(t.tx, t.tz) || 1;
  const dx = t.tx / h;
  const dz = t.tz / h;
  // Offset sideways from the coaster's centre line, so the two run exactly side by side.
  return {
    x: t.x - dz * lane.side * LANE_OFFSET,
    z: t.z + dx * lane.side * LANE_OFFSET,
    dx,
    dz,
  };
}

function laneClear(nodes: TrackNode[], lane: Lane, cx: number[], cz: number[]): boolean {
  const Lw = lane.e - lane.s;
  for (let a = -lane.back; a <= Lw + lane.ahead + 0.01; a += 1) {
    const p = laneAt(nodes, lane, Math.min(a, Lw + lane.ahead));
    if (!isPointOverIsland(p.x, p.z, 2.0)) return false;
    if (isInSceneryZone(p.x, p.z, 2.0)) return false;
    for (const [x, z, r] of KEEP_DISCS) {
      if (Math.hypot(p.x - x, p.z - z) < r + 2.5) return false;
    }
    for (const [x1, z1, x2, z2, r] of FAIR_SEGMENTS) {
      if (distToSegment(p.x, p.z, x1, z1, x2, z2) < r + 1.5) return false;
    }
    // Other parts of the coaster track (not the straight part it runs beside) must stay clear.
    for (let k = 0; k < cx.length; k++) {
      if (k >= lane.s - 4 && k <= lane.e + 4) continue;
      if (Math.hypot(p.x - cx[k], p.z - cz[k]) < TRACK_CLEAR) return false;
    }
  }
  return true;
}

function chooseLane(ride: RideState, nodes: TrackNode[]): Lane | null {
  if (nodes.length < 2) return null;
  // The car drives the whole track to its end, so every straight part of it is fair game.
  const total = ride.totalTrackDistance;
  if (total < WINDOW_MIN + 4) return null;

  const cx: number[] = [];
  const cz: number[] = [];
  const whole = Math.floor(total);
  for (let i = 0; i <= whole; i++) {
    const t = sampleTrackAtDistance(nodes, i);
    cx.push(t.x);
    cz.push(t.z);
  }

  const n = Math.floor(total / SEARCH_STEP);
  const head: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = sampleTrackAtDistance(nodes, i * SEARCH_STEP);
    const h = Math.hypot(t.tx, t.tz);
    head.push(h < 0.5 ? NaN : Math.atan2(t.tz, t.tx));
  }

  let i = 0;
  while (i <= n) {
    if (Number.isNaN(head[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 <= n && !Number.isNaN(head[j + 1]) && Math.abs(wrapAngle(head[j + 1] - head[i])) < STRAIGHT_TOL) {
      j++;
    }
    const runStart = i * SEARCH_STEP + 2;
    const runEnd = Math.min(total, j * SEARCH_STEP) - 2;
    // Slide the window along the straight until one side clears everything.
    for (let s = runStart; s + WINDOW_MIN <= runEnd + 0.01; s += SEARCH_STEP) {
      const e = Math.min(runEnd, s + WINDOW_MAX);
      for (const side of [1, -1]) {
        const lane: Lane = { s, e, side, back: LANE_BACK, ahead: LANE_AHEAD };
        if (laneClear(nodes, lane, cx, cz)) return lane;
      }
    }
    i = j + 1;
  }
  return null;
}

/** Head of the train along the lane, pinned to the coaster's progress while side by side. */
function headArc(d: number, lane: Lane): number {
  const Lw = lane.e - lane.s;
  const raw = d <= lane.e ? d - lane.s : Lw + (d - lane.e) * CATCH_UP;
  return Math.max(-lane.back, Math.min(Lw + lane.ahead, raw));
}

function mat(color: string, roughness = 0.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

export function createTrainRace(): TrainRace {
  const group = new THREE.Group();
  group.visible = false;

  const wheelGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.2, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = mat('#2E2E3A', 0.8);
  const wheels: THREE.Mesh[] = [];
  const addWheels = (parent: THREE.Object3D, zs: number[]) => {
    for (const z of zs) {
      for (const x of [-0.72, 0.72]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(x, WHEEL_R, z);
        parent.add(w);
        wheels.push(w);
      }
    }
  };
  const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, color: string, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // Locomotive, nose toward +Z.
  const loco = new THREE.Group();
  group.add(loco);
  addBox(loco, 1.3, 0.3, 2.6, '#2E2E3A', 0, 0.5, 0);
  const boilerGeo = new THREE.CylinderGeometry(0.5, 0.5, 2.0, 14);
  boilerGeo.rotateX(Math.PI / 2);
  const boiler = new THREE.Mesh(boilerGeo, mat('#E63946'));
  boiler.position.set(0, 1.05, 0.3);
  loco.add(boiler);
  addBox(loco, 1.3, 1.2, 1.0, '#E63946', 0, 1.1, -0.75);
  addBox(loco, 1.42, 0.1, 1.12, '#2E2E3A', 0, 1.75, -0.75);
  const domeGeo = new THREE.SphereGeometry(0.28, 12, 10);
  const dome = new THREE.Mesh(domeGeo, mat('#F4B740'));
  dome.position.set(0, 1.5, 0.2);
  loco.add(dome);
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.6, 10), mat('#2E2E3A'));
  chimney.position.set(0, 1.8, 1.05);
  loco.add(chimney);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), mat('#FFE066'));
  lamp.position.set(0, 0.95, 1.35);
  loco.add(lamp);
  addWheels(loco, [-0.8, 0.8]);

  // Two colourful carriages behind the engine.
  const carriageColors = ['#FFD166', '#06D6A0'];
  carriageColors.forEach((color, i) => {
    const car = new THREE.Group();
    car.position.z = -2.7 - i * 2.2;
    group.add(car);
    addBox(car, 1.45, 0.9, 2.0, color, 0, 1.0, 0);
    addBox(car, 1.47, 0.22, 2.02, '#FFF4D6', 0, 1.2, 0);
    addBox(car, 1.55, 0.1, 2.1, '#3B2A1E', 0, 1.55, 0);
    addWheels(car, [-0.7, 0.7]);
  });

  // Puffs of smoke from the chimney, drifting back along the train.
  const puffGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const puffs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; age: number }> = [];
  for (let i = 0; i < 5; i++) {
    const pm = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 1, transparent: true, opacity: 0.8 });
    const mesh = new THREE.Mesh(puffGeo, pm);
    group.add(mesh);
    puffs.push({ mesh, mat: pm, age: i * 0.28 });
  }
  const PUFF_LIFE = 1.4;

  let currentRide: RideState | null = null;
  let lane: Lane | null = null;
  let inWindow = false;
  let lastArc: number | null = null;

  return {
    group,
    update: (dt, phase, ride, nodes) => {
      if (phase !== 'riding' || !ride) {
        group.visible = false;
        return null;
      }
      if (ride !== currentRide) {
        currentRide = ride;
        lane = chooseLane(ride, nodes);
        inWindow = false;
        lastArc = null;
      }
      if (!lane) {
        group.visible = false;
        return null;
      }
      group.visible = true;

      const d = ride.distance;
      const a = headArc(d, lane);
      const inside = d >= lane.s && d <= lane.e;
      let event: 'enter' | 'exit' | null = null;
      if (inside && !inWindow) event = 'enter';
      if (!inside && inWindow) event = 'exit';
      inWindow = inside;

      const p = laneAt(nodes, lane, a);
      group.position.set(p.x, groundHeightAt(p.x, p.z), p.z);
      group.rotation.y = Math.atan2(p.dx, p.dz);

      const moved = lastArc === null ? 0 : a - lastArc;
      lastArc = a;
      for (const w of wheels) w.rotation.x -= moved / WHEEL_R;

      for (const puff of puffs) {
        puff.age += dt;
        if (puff.age > PUFF_LIFE) puff.age -= PUFF_LIFE;
        const k = puff.age / PUFF_LIFE;
        puff.mesh.position.set(0, 2.15 + puff.age * 0.9, 1.05 - puff.age * 0.4);
        puff.mesh.scale.setScalar(0.6 + puff.age * 0.9);
        puff.mat.opacity = 0.8 * (1 - k);
      }

      return event;
    },
  };
}
