import * as THREE from 'three';
import type { TrackNode } from '../game/types';
import { groundHeightAt, islandRadiusAtAngle } from '../game/terrain';
import { FAIR_DISCS, FAIR_SEGMENTS } from './fairProps';

// Free walk mode: the visitor walks on foot around the island at eye height, looking
// around with the mouse or a drag. It is separate from the ride: it only runs while the
// track is being built (not riding), and it never touches the ride camera.

export const WALK_EYE_HEIGHT = 1.6;
const WALK_SPEED = 3.5; // metres per second, a normal walking pace
const WALK_FOV = 68;
const PLAYER_RADIUS = 0.4;
const ISLAND_MARGIN = 1.5;
const RAIL_RADIUS = 0.9; // track rails block walking
const RAIL_BLOCK_HEIGHT = 2.4; // rails higher than this above the ground are overhead, so the visitor can pass under
const GRAZER_RADIUS = 1.1; // cows and goats
const PITCH_LIMIT = 1.3;
const SPAWN = { x: 0, z: 38, yaw: 0, pitch: -0.12 };

type Disc = { x: number; z: number; r: number };
type Seg = { x1: number; z1: number; x2: number; z2: number; r: number };

// Keep-out zones, matching the footprints the forest and fair props already leave clear.
const STATIC_DISCS: Disc[] = [
  { x: 0, z: 22, r: 9 }, // station
  { x: 18, z: -34, r: 17 }, // Ferris wheel
  { x: -10, z: -26, r: 11 }, // circus big top and guy ropes
  ...FAIR_DISCS.map(([x, z, r]) => ({ x, z, r })),
];
const STATIC_SEGMENTS: Seg[] = FAIR_SEGMENTS.map(([x1, z1, x2, z2, r]) => ({ x1, z1, x2, z2, r }));

export interface WalkInput {
  forward: number; // -1..1, forward positive
  side: number; // -1..1, right positive
}

export interface WalkModeController {
  setActive: (on: boolean) => void;
  setStick: (x: number, y: number) => void;
  setKey: (key: 'forward' | 'back' | 'left' | 'right', down: boolean) => void;
  look: (dx: number, dy: number) => void;
  update: (
    dt: number,
    camera: THREE.PerspectiveCamera,
    track: ReadonlyArray<TrackNode>,
    grazers: ReadonlyArray<{ x: number; z: number }>
  ) => void;
  pose: () => { x: number; y: number; z: number; yaw: number; ground: number };
}

function distToSegment(px: number, pz: number, s: Seg): { d: number; nx: number; nz: number } {
  const dx = s.x2 - s.x1;
  const dz = s.z2 - s.z1;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - s.x1) * dx + (pz - s.z1) * dz) / len2));
  const qx = s.x1 + t * dx;
  const qz = s.z1 + t * dz;
  const ox = px - qx;
  const oz = pz - qz;
  const d = Math.hypot(ox, oz);
  return { d, nx: d > 1e-6 ? ox / d : 1, nz: d > 1e-6 ? oz / d : 0 };
}

export function createWalkMode(): WalkModeController {
  let active = false;
  let px = SPAWN.x;
  let pz = SPAWN.z;
  let yaw = SPAWN.yaw;
  let pitch = SPAWN.pitch;
  let stickX = 0;
  let stickY = 0;
  const keys = { forward: false, back: false, left: false, right: false };

  // Push the visitor out of anything they overlap, and back onto the island.
  const resolve = (track: ReadonlyArray<TrackNode>, grazers: ReadonlyArray<{ x: number; z: number }>) => {
    for (let pass = 0; pass < 3; pass++) {
      for (const d of STATIC_DISCS) pushOutDisc(d.x, d.z, d.r + PLAYER_RADIUS);
      for (const s of STATIC_SEGMENTS) {
        const hit = distToSegment(px, pz, s);
        const need = s.r + PLAYER_RADIUS;
        if (hit.d < need) {
          px += hit.nx * (need - hit.d);
          pz += hit.nz * (need - hit.d);
        }
      }
      for (const g of grazers) pushOutDisc(g.x, g.z, GRAZER_RADIUS + PLAYER_RADIUS);
      for (const n of track) {
        if (Math.abs(n.x - px) > 4 || Math.abs(n.z - pz) > 4) continue;
        if (n.y >= groundHeightAt(n.x, n.z) + RAIL_BLOCK_HEIGHT) continue;
        pushOutDisc(n.x, n.z, RAIL_RADIUS + PLAYER_RADIUS);
      }
      const r = Math.hypot(px, pz);
      const limit = islandRadiusAtAngle(Math.atan2(pz, px)) - ISLAND_MARGIN;
      if (r > limit && r > 1e-6) {
        px = (px / r) * limit;
        pz = (pz / r) * limit;
      }
    }
  };

  const pushOutDisc = (cx: number, cz: number, need: number) => {
    const ox = px - cx;
    const oz = pz - cz;
    const d = Math.hypot(ox, oz);
    if (d >= need) return;
    if (d > 1e-6) {
      px = cx + (ox / d) * need;
      pz = cz + (oz / d) * need;
    } else {
      px = cx + need;
    }
  };

  return {
    setActive: (on) => {
      active = on;
      stickX = 0;
      stickY = 0;
      keys.forward = keys.back = keys.left = keys.right = false;
    },

    setStick: (x, y) => {
      stickX = THREE.MathUtils.clamp(x, -1, 1);
      stickY = THREE.MathUtils.clamp(y, -1, 1);
    },

    setKey: (key, down) => {
      keys[key] = down;
    },

    look: (dx, dy) => {
      yaw -= dx * 0.0065;
      pitch = THREE.MathUtils.clamp(pitch - dy * 0.005, -PITCH_LIMIT, PITCH_LIMIT);
    },

    update: (dt, camera, track, grazers) => {
      if (!active) return;

      let side = stickX + (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      let forward = stickY + (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
      const len = Math.hypot(side, forward);
      if (len > 1) {
        side /= len;
        forward /= len;
      }
      if (len > 0.001) {
        // Facing -Z at yaw 0; positive yaw turns left.
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        const step = WALK_SPEED * Math.min(dt, 0.1);
        px += (fx * forward + rx * side) * step;
        pz += (fz * forward + rz * side) * step;
      }

      resolve(track, grazers);

      const py = groundHeightAt(px, pz) + WALK_EYE_HEIGHT;
      camera.position.set(px, py, pz);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      if (camera.fov !== WALK_FOV) {
        camera.fov = WALK_FOV;
        camera.updateProjectionMatrix();
      }
    },

    pose: () => {
      const ground = groundHeightAt(px, pz);
      return { x: px, y: ground + WALK_EYE_HEIGHT, z: pz, yaw, ground };
    },
  };
}
