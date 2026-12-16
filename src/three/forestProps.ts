import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { groundHeightAt, isPointOverIsland, islandRadiusAtAngle } from '../game/terrain';
import { FAIR_DISCS, FAIR_SEGMENTS } from './fairProps';
import { isInSceneryZone } from './sceneryZones';
import tree01Url from '../forest/models/tree-01_col.glb?url';
import tree03Url from '../forest/models/tree-03_col.glb?url';
import tree05Url from '../forest/models/tree-05_col.glb?url';
import tree09Url from '../forest/models/tree-09_col.glb?url';
import formedRock01Url from '../forest/models/formedRock-01_col.glb?url';
import roundRock01Url from '../forest/models/roundRock-01_col.glb?url';
import treeLog01Url from '../forest/models/treeLog-01_col.glb?url';
import bush02Url from '../forest/models/bush-02_col.glb?url';
import bush06Url from '../forest/models/bush-06_col.glb?url';
import bush10Url from '../forest/models/bush-10_col.glb?url';
import grass01Url from '../forest/models/grass-01_col.glb?url';
import grass02Url from '../forest/models/grass-02_col.glb?url';
import grass04Url from '../forest/models/grass-04_col.glb?url';

/*
 * Forest dressing for the floating island.
 * Every prop comes from a CC0 GLB in src/forest/models (used exactly as shipped:
 * the file's own mesh and material, so its textures are untouched). Each file is
 * shared by one InstancedMesh, so the whole forest is a handful of draw calls.
 * Placement is deterministic and keeps clear of the track station, the ferris
 * wheel, the carnival stalls, the sandy paths and the original pine trees.
 */

type PropKind = 'tree' | 'rock' | 'log' | 'bush' | 'grass';

interface PropSpec {
  id: string;
  url: string;
  kind: PropKind;
  count: number;
  /** Target largest extent of one prop, in world units. */
  size: number;
}

// Order matters: bigger props are placed first so smaller ones fill the gaps.
const PROP_SPECS: PropSpec[] = [
  { id: 'tree-01', url: tree01Url, kind: 'tree', count: 36, size: 6.5 },
  { id: 'tree-03', url: tree03Url, kind: 'tree', count: 36, size: 6.0 },
  { id: 'tree-05', url: tree05Url, kind: 'tree', count: 36, size: 7.0 },
  { id: 'tree-09', url: tree09Url, kind: 'tree', count: 36, size: 7.5 },
  { id: 'formedRock-01', url: formedRock01Url, kind: 'rock', count: 30, size: 1.6 },
  { id: 'roundRock-01', url: roundRock01Url, kind: 'rock', count: 20, size: 1.3 },
  { id: 'treeLog-01', url: treeLog01Url, kind: 'log', count: 6, size: 3.5 },
  { id: 'bush-02', url: bush02Url, kind: 'bush', count: 60, size: 2.0 },
  { id: 'bush-06', url: bush06Url, kind: 'bush', count: 60, size: 1.8 },
  { id: 'bush-10', url: bush10Url, kind: 'bush', count: 30, size: 2.4 },
  { id: 'grass-01', url: grass01Url, kind: 'grass', count: 120, size: 1.0 },
  { id: 'grass-02', url: grass02Url, kind: 'grass', count: 80, size: 1.1 },
  { id: 'grass-04', url: grass04Url, kind: 'grass', count: 80, size: 0.9 },
];

// Distance from the island edge, minimum clearance from fairground features,
// and minimum spacing to neighbouring props, per kind.
const EDGE_MARGIN: Record<PropKind, number> = { tree: 3, rock: 1.5, log: 2, bush: 2, grass: 1 };
const CLEARANCE: Record<PropKind, number> = { tree: 3.5, rock: 2, log: 2, bush: 1.5, grass: 0.5 };
const SPACING: Record<PropKind, number> = { tree: 4.5, rock: 2.5, log: 3.5, bush: 2, grass: 0.8 };

// Keep-out features copied from the fairground layout (see fairgroundWorld.ts,
// decorativeAssets.ts and trackMath.ts STATION_START).
const STATION_XZ: [number, number, number] = [0, 22, 9];
const WHEEL_XZ: [number, number, number] = [18, -34, 17];
const STALLS_XZ: Array<[number, number]> = [
  [-16, -8],
  [16, 4],
  [-13, 16],
  [16, 18],
];
const PATH_NODES: Array<[number, number, number]> = [
  [0, 22, 5.5],
  [0, 14, 3.8],
  [0, 5, 4.2],
  [-8, -2, 3.6],
  [-16, -8, 4.5],
  [8, 1, 3.6],
  [16, 4, 4.5],
  [12, -12, 3.8],
  [17, -23, 4.2],
  [18, -32, 6.2],
  [-8, 12, 3.4],
  [-13, 16, 4.2],
  [10, 15, 3.4],
  [16, 18, 4.0],
];
const PATH_SEGMENTS: Array<[number, number, number, number]> = [
  [0, 22, 0, 5],
  [0, 5, -16, -8],
  [0, 5, 16, 4],
  [16, 4, 18, -32],
  [0, 14, -13, 16],
  [0, 14, 16, 18],
];
const PINE_XZ: Array<[number, number]> = [
  [-28, 28],
  [-35, 16],
  [-42, 4],
  [-38, -12],
  [-29, -26],
  [-16, -38],
  [-4, -44],
  [36, -24],
  [43, -8],
  [40, 10],
  [34, 24],
  [23, 35],
  [-19, 36],
  [-26, 6],
  [27, -4],
  [8, -42],
  [-45, -2],
  [46, 2],
  [-22, -20],
  [26, 20],
  [4, 42],
  [-10, 44],
  [32, -36],
  [-34, -30],
];
const PINE_CLEAR = 2.5;
// Circus big top (circusPandal.ts: centre -10,-26, radius 9, entrance faces +Z).
// Nothing grows around it, so the front gate stays open.
const CIRCUS_XZ: [number, number, number] = [-10, -26, 15];

interface Placement {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  kind: PropKind;
}

export interface ForestPropsController {
  group: THREE.Group;
  /** Ids of any GLB that failed to load; the rest of the forest still shows. */
  failed: string[];
  dispose: () => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2)) : 0;
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function isClearOfFeatures(x: number, z: number, clear: number): boolean {
  const [sx, sz, sr] = STATION_XZ;
  if (Math.hypot(x - sx, z - sz) < sr + clear) return false;
  const [wx, wz, wr] = WHEEL_XZ;
  if (Math.hypot(x - wx, z - wz) < wr + clear) return false;
  for (const [cx, cz] of STALLS_XZ) {
    if (Math.hypot(x - cx, z - cz) < 4 + clear) return false;
  }
  for (const [px, pz, pr] of PATH_NODES) {
    if (Math.hypot(x - px, z - pz) < pr + clear) return false;
  }
  for (const [x1, z1, x2, z2] of PATH_SEGMENTS) {
    if (distToSegment(x, z, x1, z1, x2, z2) < 3 + clear) return false;
  }
  for (const [px, pz] of PINE_XZ) {
    if (Math.hypot(x - px, z - pz) < PINE_CLEAR + clear) return false;
  }
  // Fair props: the moved picnic and kulfi cart, and the wider fair (mini wheel, bumper cars,
  // popcorn cart, prize booth, lamp row, benches, fountain, cotton-candy stand).
  for (const [fx, fz, fr] of FAIR_DISCS) {
    if (Math.hypot(x - fx, z - fz) < fr + clear) return false;
  }
  for (const [x1, z1, x2, z2, fr] of FAIR_SEGMENTS) {
    if (distToSegment(x, z, x1, z1, x2, z2) < fr + clear) return false;
  }
  return true;
}

function scatter(spec: PropSpec, rng: () => number, placed: Array<Placement & { spacing: number }>): Placement[] {
  const kind = spec.kind;
  const out: Placement[] = [];
  const maxTries = spec.count * 80;
  for (let t = 0; t < maxTries && out.length < spec.count; t++) {
    const a = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * (islandRadiusAtAngle(a) - EDGE_MARGIN[kind]);
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    if (!isPointOverIsland(x, z, EDGE_MARGIN[kind])) continue;
    if (!isClearOfFeatures(x, z, CLEARANCE[kind])) continue;

    const spacing = SPACING[kind];
    let tooClose = false;
    for (const p of placed) {
      if (Math.hypot(x - p.x, z - p.z) < (spacing + p.spacing) / 2) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // Inside the circus zone: use up the same two random draws an accepted prop would,
    // so every prop outside the zone keeps its exact place.
    const [ccx, ccz, ccr] = CIRCUS_XZ;
    if (Math.hypot(x - ccx, z - ccz) < ccr + CLEARANCE[kind]) {
      rng();
      rng();
      continue;
    }

    // Inside the waterfall, river, bridge or sheep field: same two draws, no prop kept.
    // The spot still counts in `placed`, so every prop outside these zones keeps its place.
    if (isInSceneryZone(x, z, CLEARANCE[kind])) {
      placed.push({ x, y: 0, z, rot: 0, scale: 0, kind, spacing });
      rng();
      rng();
      continue;
    }

    const scale = spec.size * (0.85 + 0.3 * rng());
    const rot = rng() * Math.PI * 2;
    const sink = kind === 'rock' ? 0.12 * scale : 0;
    const p: Placement & { spacing: number } = {
      x,
      y: groundHeightAt(x, z) - sink,
      z,
      rot,
      scale,
      kind,
      spacing,
    };
    placed.push(p);
    out.push(p);
  }
  return out;
}

/**
 * Takes the one mesh from a loaded GLB, bakes its node transform into the geometry,
 * and normalises it to unit size (base on y=0, centred in XZ). Logs are laid so their
 * long axis runs along X.
 */
function normaliseGeometry(src: THREE.Mesh, kind: PropKind): THREE.BufferGeometry {
  const geo = src.geometry.clone();
  geo.applyMatrix4(src.matrixWorld);
  geo.computeBoundingBox();
  let box = geo.boundingBox as THREE.Box3;

  if (kind === 'log') {
    const d = box.getSize(new THREE.Vector3());
    if (d.y >= d.x && d.y >= d.z) {
      geo.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    } else if (d.z >= d.x && d.z >= d.y) {
      geo.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
    }
    geo.computeBoundingBox();
    box = geo.boundingBox as THREE.Box3;
  }

  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const center = box.getCenter(new THREE.Vector3());
  geo.translate(-center.x, -box.min.y, -center.z);
  geo.scale(1 / maxDim, 1 / maxDim, 1 / maxDim);
  geo.computeBoundingSphere();
  return geo;
}

export async function loadForestPropsAsync(): Promise<ForestPropsController> {
  const loader = new GLTFLoader();
  const results = await Promise.allSettled(PROP_SPECS.map((spec) => loader.loadAsync(spec.url)));

  const group = new THREE.Group();
  group.name = 'forest-props';
  const rng = mulberry32(20261215);
  const placed: Array<Placement & { spacing: number }> = [];
  const owned: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material; texturesFrom: THREE.Material }> = [];
  const failed: string[] = [];
  const instanced: THREE.InstancedMesh[] = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  PROP_SPECS.forEach((spec, i) => {
    const result = results[i];
    if (result.status !== 'fulfilled') {
      failed.push(spec.id);
      return;
    }
    const meshes: THREE.Mesh[] = [];
    const gltf = result.value;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
    });
    const src = meshes[0];
    if (!src) {
      failed.push(spec.id);
      return;
    }

    const material = Array.isArray(src.material) ? src.material[0] : src.material;
    const geometry = normaliseGeometry(src, spec.kind);
    const placements = scatter(spec, rng, placed);
    if (placements.length === 0) {
      geometry.dispose();
      return;
    }

    const im = new THREE.InstancedMesh(geometry, material, placements.length);
    im.castShadow = spec.kind === 'tree' || spec.kind === 'rock';
    im.receiveShadow = spec.kind === 'tree' || spec.kind === 'rock';
    im.name = `forest-${spec.id}`;
    placements.forEach((p, idx) => {
      pos.set(p.x, p.y, p.z);
      quat.setFromAxisAngle(up, p.rot);
      scl.set(p.scale, p.scale, p.scale);
      matrix.compose(pos, quat, scl);
      im.setMatrixAt(idx, matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
    instanced.push(im);
    owned.push({ geometry, material, texturesFrom: material });
  });

  return {
    group,
    failed,
    dispose: () => {
      for (const im of instanced) {
        im.removeFromParent();
        im.dispose();
      }
      for (const o of owned) {
        o.geometry.dispose();
        for (const v of Object.values(o.texturesFrom)) {
          if (v instanceof THREE.Texture) v.dispose();
        }
        o.material.dispose();
      }
    },
  };
}
