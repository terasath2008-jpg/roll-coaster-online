import * as THREE from 'three';
import { groundHeightAt } from '../game/terrain';
import type { TrackNode } from '../game/types';

/*
 * Night mode: a dark blue veil over the whole scene, a sky of twinkling stars, LED-like
 * lights on the big top, the stalls, the coaster track and the Ferris wheel rim, and
 * fireworks over the top of the ride. Built in code (no download). Off by default;
 * when off, nothing here is visible or updated.
 */

export interface NightDressing {
  group: THREE.Group;
  setActive: (on: boolean) => void;
  /** Lights along the track (called when the track changes). */
  setTrackNodes: (nodes: TrackNode[]) => void;
  setTrackLightsVisible: (on: boolean) => void;
  /** Lights around the Ferris wheel rim, from its gondola positions (call once the wheel is loaded). */
  setWheel: (wheel: THREE.Group) => void;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

// Copied from the fairground layout (circusPandal.ts, forestProps.ts): where the lights go.
const CIRCUS_XZ: [number, number] = [-10, -26];
const CIRCUS_LIGHT_RADIUS = 10.4;
const STALL_XZ: Array<[number, number]> = [
  [-16, -8],
  [16, 4],
  [-13, 16],
  [16, 18],
];
const BULB_COLORS = [0xffd54a, 0xff6b8a, 0x7cf0ff];
const BULB_DIM = 0x3a3550;
const FIREWORK_COLORS = [0xffd54a, 0xff6b8a, 0x7cf0ff, 0xb9ff7a, 0xffffff];
const FIREWORK_LIFE = 1.9;
const FIREWORK_GAP = 3.6;
const STAR_COUNT = 260;
const TRACK_BULB_MAX = 120;
const RIM_BULBS = 32;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _m = new THREE.Matrix4();
const _c = new THREE.Color();

/** A set of LED bulbs in one instanced mesh; positions are written once, colours twinkle. */
interface BulbSet {
  mesh: THREE.InstancedMesh;
  capacity: number;
  count: number;
  lastStep: number;
}

function makeBulbSet(capacity: number, geo: THREE.BufferGeometry, mat: THREE.Material): BulbSet {
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  for (let i = 0; i < capacity; i++) mesh.setColorAt(i, _c.setHex(0xffffff));
  return { mesh, capacity, count: 0, lastStep: -1 };
}

function placeBulb(set: BulbSet, i: number, x: number, y: number, z: number): void {
  _m.makeTranslation(x, y, z);
  set.mesh.setMatrixAt(i, _m);
}

function finishBulbs(set: BulbSet, count: number): void {
  set.count = count;
  set.mesh.count = count;
  set.mesh.instanceMatrix.needsUpdate = true;
  set.lastStep = -1;
}

/** Each bulb takes its turn to light, so the string appears to chase and twinkle. */
function twinkleBulbs(set: BulbSet, step: number): void {
  if (set.count === 0 || step === set.lastStep) return;
  set.lastStep = step;
  for (let i = 0; i < set.count; i++) {
    const on = (i + step) % 3 !== 0;
    set.mesh.setColorAt(i, _c.setHex(on ? BULB_COLORS[(i + step) % BULB_COLORS.length] : BULB_DIM));
  }
  if (set.mesh.instanceColor) set.mesh.instanceColor.needsUpdate = true;
}

export function createNightDressing(): NightDressing {
  const rng = mulberry(20261217);
  const group = new THREE.Group();
  group.visible = false;

  const bulbGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const disposables: Array<{ dispose: () => void }> = [bulbGeo, bulbMat];

  // Dark veil over everything (drawn last, so it tints the whole scene).
  const veilGeo = new THREE.SphereGeometry(380, 24, 16);
  const veilMat = new THREE.MeshBasicMaterial({
    color: 0x0b1640,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.42,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const veil = new THREE.Mesh(veilGeo, veilMat);
  veil.renderOrder = 900;
  group.add(veil);
  disposables.push(veilGeo, veilMat);

  // Stars on the upper sky, each with its own twinkle speed.
  const starPos = new Float32Array(STAR_COUNT * 3);
  const starBase = new Float32Array(STAR_COUNT);
  const starSpeed = new Float32Array(STAR_COUNT);
  const starPhase = new Float32Array(STAR_COUNT);
  for (let i = 0; i < STAR_COUNT; i++) {
    const a = rng() * Math.PI * 2;
    const y = 0.18 + rng() * 0.8; // sine of elevation, keeps stars above the horizon
    const r = Math.sqrt(1 - y * y) * 330;
    starPos[i * 3] = Math.cos(a) * r;
    starPos[i * 3 + 1] = y * 330;
    starPos[i * 3 + 2] = Math.sin(a) * r;
    starBase[i] = 0.55 + rng() * 0.45;
    starSpeed[i] = 1.2 + rng() * 2.4;
    starPhase[i] = rng() * Math.PI * 2;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starCol = new THREE.BufferAttribute(new Float32Array(STAR_COUNT * 3), 3);
  starGeo.setAttribute('color', starCol);
  const starMat = new THREE.PointsMaterial({
    size: 2.4,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = 1000;
  group.add(stars);
  disposables.push(starGeo, starMat);

  // Bulb sets: fairground (fixed), coaster track (set when the track changes), Ferris rim.
  const fairBulbs: THREE.Vector3[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x = CIRCUS_XZ[0] + Math.cos(a) * CIRCUS_LIGHT_RADIUS;
    const z = CIRCUS_XZ[1] + Math.sin(a) * CIRCUS_LIGHT_RADIUS;
    fairBulbs.push(new THREE.Vector3(x, groundHeightAt(x, z) + 2.4, z));
  }
  for (const [sx, sz] of STALL_XZ) {
    for (let k = 0; k < 5; k++) {
      const x = sx - 3 + k * 1.5;
      fairBulbs.push(new THREE.Vector3(x, groundHeightAt(x, sz) + 3.4, sz));
    }
  }
  const fair = makeBulbSet(fairBulbs.length, bulbGeo, bulbMat);
  fairBulbs.forEach((p, i) => placeBulb(fair, i, p.x, p.y, p.z));
  finishBulbs(fair, fairBulbs.length);

  const track = makeBulbSet(TRACK_BULB_MAX, bulbGeo, bulbMat);
  let trackVisible = true;
  let trackTop: { x: number; y: number; z: number } | null = null;

  const rim = makeBulbSet(RIM_BULBS, bulbGeo, bulbMat);
  for (const set of [fair, track, rim]) {
    group.add(set.mesh);
  }

  // Fireworks: a few reusable bursts, launched over the top of the ride when there is a track.
  interface Burst {
    points: THREE.Points;
    mat: THREE.PointsMaterial;
    vel: Float32Array;
    pos: Float32Array;
    age: number;
    active: boolean;
  }
  const PARTICLES = 36;
  const bursts: Burst[] = [];
  for (let b = 0; b < 3; b++) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(PARTICLES * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.renderOrder = 1100;
    points.visible = false;
    group.add(points);
    bursts.push({ points, mat, vel: new Float32Array(PARTICLES * 3), pos, age: 0, active: false });
    disposables.push(geo, mat);
  }
  let nextLaunch = 1.5;
  let launchIndex = 0;

  const launch = (elapsed: number) => {
    const burst = bursts[launchIndex % bursts.length];
    launchIndex++;
    let cx: number;
    let cy: number;
    let cz: number;
    if (trackTop) {
      cx = trackTop.x + (rng() - 0.5) * 30;
      cy = trackTop.y + 6 + rng() * 10;
      cz = trackTop.z + (rng() - 0.5) * 30;
    } else {
      const a = rng() * Math.PI * 2;
      const d = 20 + rng() * 30;
      cx = CIRCUS_XZ[0] + Math.cos(a) * d;
      cz = CIRCUS_XZ[1] + Math.sin(a) * d;
      cy = 42 + rng() * 22;
    }
    burst.mat.color.setHex(FIREWORK_COLORS[Math.floor(rng() * FIREWORK_COLORS.length)]);
    for (let i = 0; i < PARTICLES; i++) {
      // Random direction on a sphere, without allocating a vector per particle.
      const u = rng() * 2 - 1;
      const phi = rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const speed = 6 + rng() * 6;
      burst.pos[i * 3] = cx;
      burst.pos[i * 3 + 1] = cy;
      burst.pos[i * 3 + 2] = cz;
      burst.vel[i * 3] = s * Math.cos(phi) * speed;
      burst.vel[i * 3 + 1] = u * speed;
      burst.vel[i * 3 + 2] = s * Math.sin(phi) * speed;
    }
    burst.age = 0;
    burst.active = true;
    burst.points.visible = true;
    nextLaunch = elapsed + FIREWORK_GAP + rng() * 2;
  };

  let active = false;

  return {
    group,
    setActive: (on: boolean) => {
      active = on;
      group.visible = on;
      if (!on) {
        for (const b of bursts) {
          b.active = false;
          b.points.visible = false;
        }
      }
    },
    setTrackNodes: (nodes: TrackNode[]) => {
      // Keep at most TRACK_BULB_MAX bulbs: every stride-th node, lifted just above the rails.
      const stride = Math.max(1, Math.ceil(nodes.length / TRACK_BULB_MAX));
      let n = 0;
      let top: { x: number; y: number; z: number } | null = null;
      for (let i = 0; i < nodes.length; i += stride) {
        const nd = nodes[i];
        if (n < TRACK_BULB_MAX) placeBulb(track, n, nd.x, nd.y + 0.55, nd.z);
        n++;
        if (!top || nd.y > top.y) top = { x: nd.x, y: nd.y, z: nd.z };
      }
      finishBulbs(track, Math.min(n, TRACK_BULB_MAX));
      track.mesh.visible = trackVisible;
      trackTop = top;
    },
    setTrackLightsVisible: (on: boolean) => {
      trackVisible = on;
      track.mesh.visible = on;
    },
    setWheel: (wheel: THREE.Group) => {
      // Gondola positions give the wheel's hub and rim. The axle is the axis they vary least along.
      wheel.updateWorldMatrix(true, true);
      const pts: THREE.Vector3[] = [];
      wheel.traverse((o) => {
        if (/^gondola\d*$/.test(o.name)) {
          const v = new THREE.Vector3();
          o.getWorldPosition(v);
          pts.push(wheel.worldToLocal(v));
        }
      });
      if (pts.length < 6) return;
      const c = new THREE.Vector3();
      for (const p of pts) c.add(p);
      c.divideScalar(pts.length);
      const spread = [0, 0, 0];
      for (const p of pts) {
        spread[0] += (p.x - c.x) ** 2;
        spread[1] += (p.y - c.y) ** 2;
        spread[2] += (p.z - c.z) ** 2;
      }
      const axle = spread.indexOf(Math.min(...spread));
      const [a0, a1] = [0, 1, 2].filter((k) => k !== axle);
      const comp = (v: THREE.Vector3, k: number) => (k === 0 ? v.x : k === 1 ? v.y : v.z);
      let radius = 0;
      for (const p of pts) {
        radius += Math.hypot(comp(p, a0) - comp(c, a0), comp(p, a1) - comp(c, a1));
      }
      radius = (radius / pts.length) * 1.12;
      const local = new THREE.Vector3();
      for (let i = 0; i < RIM_BULBS; i++) {
        const ang = (i / RIM_BULBS) * Math.PI * 2;
        const vals = [0, 0, 0];
        vals[axle] = comp(c, axle);
        vals[a0] = comp(c, a0) + Math.cos(ang) * radius;
        vals[a1] = comp(c, a1) + Math.sin(ang) * radius;
        local.set(vals[0], vals[1], vals[2]);
        const w = wheel.localToWorld(local);
        placeBulb(rim, i, w.x, w.y, w.z);
      }
      finishBulbs(rim, RIM_BULBS);
    },
    update: (dt: number, elapsed: number) => {
      if (!active) return;
      // Stars breathe at their own speeds.
      for (let i = 0; i < STAR_COUNT; i++) {
        const k = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * starSpeed[i] + starPhase[i]));
        const b = starBase[i] * k;
        starCol.setXYZ(i, b, b, b);
      }
      starCol.needsUpdate = true;

      const step = Math.floor(elapsed * 3);
      twinkleBulbs(fair, step);
      if (trackVisible) twinkleBulbs(track, step);
      twinkleBulbs(rim, step);

      if (elapsed >= nextLaunch) launch(elapsed);
      for (const b of bursts) {
        if (!b.active) continue;
        b.age += dt;
        if (b.age > FIREWORK_LIFE) {
          b.active = false;
          b.points.visible = false;
          continue;
        }
        for (let i = 0; i < PARTICLES; i++) {
          b.vel[i * 3 + 1] -= 7 * dt;
          b.pos[i * 3] += b.vel[i * 3] * dt;
          b.pos[i * 3 + 1] += b.vel[i * 3 + 1] * dt;
          b.pos[i * 3 + 2] += b.vel[i * 3 + 2] * dt;
        }
        b.mat.opacity = Math.max(0, 1 - b.age / FIREWORK_LIFE);
        (b.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
    },
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
      for (const b of bursts) b.points.geometry.dispose();
      for (const set of [fair, track, rim]) set.mesh.dispose();
    },
  };
}
