import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { groundHeightAt, isPointOverIsland } from '../game/terrain';
import cowModelUrl from '../assets/models/animals-cow-2026-12-16.glb?url';
import goatModelUrl from '../assets/models/animals-goat-2026-12-16.glb?url';
import pigeonFlyUrl from '../assets/models/animals-pigeon-fly-2026-12-17.glb?url';
import pigeonPerchUrl from '../assets/models/animals-pigeon-perch-2026-12-17.glb?url';

// Head pivots at the neck, in the models' own units (the GLBs are already at the game scale).
const COW_HEAD_PIVOT = { x: 0, y: 1.15, z: 0.7 };
const GOAT_HEAD_PIVOT = { x: 0, y: 0.85, z: 0.4 };

interface GrazerParts {
  body: THREE.BufferGeometry;
  bodyMat: THREE.Material;
  head: THREE.BufferGeometry;
  headMats: THREE.Material[];
}

// Loads a CC0 grazer model (body and head nodes). Resolves to null if anything is missing, so the
// animals just stay hidden.
function loadGrazerParts(url: string, pivot: { x: number; y: number; z: number }): Promise<GrazerParts | null> {
  return new Promise((resolve) => {
    new GLTFLoader().load(
      url,
      (gltf) => {
        try {
          gltf.scene.updateMatrixWorld(true);
          const bodyMesh = gltf.scene.getObjectByName('body') as THREE.Mesh | undefined;
          const headGroup = gltf.scene.getObjectByName('head');
          if (!bodyMesh || !headGroup) return resolve(null);
          const headMeshes: THREE.Mesh[] = [];
          headGroup.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) headMeshes.push(o as THREE.Mesh);
          });
          const bodyGeo = bodyMesh.geometry.clone().applyMatrix4(bodyMesh.matrixWorld);
          const headGeo = mergeGeometries(
            headMeshes.map((m) => m.geometry.clone().applyMatrix4(m.matrixWorld)),
            true
          );
          if (!headGeo) return resolve(null);
          headGeo.translate(-pivot.x, -pivot.y, -pivot.z);
          resolve({
            body: bodyGeo,
            bodyMat: bodyMesh.material as THREE.Material,
            head: headGeo,
            headMats: headMeshes.map((m) => m.material as THREE.Material),
          });
        } catch {
          resolve(null);
        }
      },
      undefined,
      () => resolve(null)
    );
  });
}

// Animals: songbirds and storks built in code, pigeons from a CC0 model (two poses), in the sky and
// on a few pine tops. Cows and goats are free CC0 models (see docs/animal-models-sources.txt),
// black-and-white and brown cows and white and brown goats on the meadow.
// Flat-shaded, bright and chunky, like the pandal and the stalls. Each part is one InstancedMesh,
// so the whole herd is a few draw calls. Every pose is a pure function of time, and an animal's
// matrices are only rewritten while it is inside the camera view.

export interface AnimalsController {
  group: THREE.Group;
  /** car: the coaster car's position while riding (animals nearby startle), or null. */
  update: (elapsed: number, camera: THREE.Camera, car?: THREE.Vector3 | null) => void;
  /** Live ground positions of the cows and goats (read only, for walkers keeping clear). */
  grazerSpots: () => ReadonlyArray<{ x: number; z: number }>;
  dispose: () => void;
}

const SEED = 20261216;
const STATION_X = 0;
const STATION_Z = 22; // the start of the track: animals stay a short walk from here
const RING_MIN = 11;
const RING_MAX = 26;

type BirdKind = 'songbird' | 'pigeon' | 'stork';
const BIRD_KINDS: BirdKind[] = ['songbird', 'pigeon', 'stork'];
const FLYING_COUNT: Record<BirdKind, number> = { songbird: 3, pigeon: 3, stork: 4 };
const BIRD_SCALE: Record<BirdKind, number> = { songbird: 1.4, pigeon: 1.3, stork: 1.1 };
// Wing flap: speed (rad/s) and amplitude (rad).
const FLAP: Record<BirdKind, { speed: number; amp: number }> = {
  songbird: { speed: 9.5, amp: 0.75 },
  pigeon: { speed: 6.5, amp: 0.55 },
  stork: { speed: 2.8, amp: 0.32 },
};
// Shoulder joint for each kind, in body space (the wing hinges here).
const SHOULDER: Record<BirdKind, { x: number; y: number; z: number; len: number; wide: number }> = {
  songbird: { x: 0.12, y: 0.02, z: 0.02, len: 0.42, wide: 0.2 },
  pigeon: { x: 0.14, y: 0.02, z: 0, len: 0.5, wide: 0.22 },
  stork: { x: 0.3, y: 0.08, z: 0, len: 0.95, wide: 0.36 },
};

// Pine tops near the station where a few birds sit. Same positions and scales as the
// pines in decorativeAssets.ts (the cone tip is about 5.35 x scale above the ground).
const PERCHED: Array<{ x: number; z: number; scale: number; kind: BirdKind }> = [
  { x: -19, z: 36, scale: 1.0, kind: 'pigeon' },
  { x: 4, z: 42, scale: 1.15, kind: 'songbird' },
  { x: -10, z: 44, scale: 1.0, kind: 'pigeon' },
  { x: 26, z: 20, scale: 0.92, kind: 'songbird' },
];

const COW_COUNT = [4, 3]; // [black-and-white, brown]
const GOAT_COUNT = [4, 3]; // [white, brown]

// Keep-out discs (x, z, radius): the station, the stalls, the ticket booth, the pandal and the wheel.
const DISCS: Array<[number, number, number]> = [
  [0, 22, 11],
  [-16, -8, 4],
  [16, 4, 4],
  [-13, 16, 4],
  [16, 18, 4],
  [-5, 8.6, 3],
  [-10, -26, 13],
  [18, -34, 22],
  [-8, -2, 3.6],
  [8, 1, 3.6],
  [12, -12, 3.8],
  [17, -23, 4.2],
  [-8, 12, 3.4],
  [10, 15, 3.4],
];
// Keep-out strips (x1, z1, x2, z2, clearance): the track corridor out of the station and the sandy paths.
const STRIPS: Array<[number, number, number, number, number]> = [
  [0, 22, 0, -30, 4.5],
  [0, 22, 0, 5, 3.5],
  [0, 5, -16, -8, 3.5],
  [0, 5, 16, 4, 3.5],
  [0, 14, -13, 16, 3.5],
  [0, 14, 16, 18, 3.5],
];
// Pine trees (the same spots as decorativeAssets.ts). Animals keep clear of them.
const PINES: Array<[number, number]> = [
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

const INK = '#151515';

const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const ONE = new THREE.Vector3(1, 1, 1);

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

function isOpenGround(x: number, z: number): boolean {
  for (const [cx, cz, r] of DISCS) {
    if (Math.hypot(x - cx, z - cz) < r + 1.5) return false;
  }
  for (const [x1, z1, x2, z2, clear] of STRIPS) {
    if (distToSegment(x, z, x1, z1, x2, z2) < clear + 1.2) return false;
  }
  for (const [px, pz] of PINES) {
    if (Math.hypot(x - px, z - pz) < 3.2) return false;
  }
  return true;
}

// A random open spot in the ring around the station, on the island, away from the other animals.
function groundSpot(rng: () => number, placed: Array<{ x: number; z: number }>, minGap: number): { x: number; z: number } | null {
  for (let t = 0; t < 300; t++) {
    const a = rng() * Math.PI * 2;
    const r = RING_MIN + Math.sqrt(rng()) * (RING_MAX - RING_MIN);
    const x = STATION_X + Math.cos(a) * r;
    const z = STATION_Z + Math.sin(a) * r;
    if (!isPointOverIsland(x, z, 4)) continue;
    if (!isOpenGround(x, z)) continue;
    if (placed.some((p) => Math.hypot(x - p.x, z - p.z) < minGap)) continue;
    return { x, z };
  }
  return null;
}

// Makes a coloured, flat-shaded piece. The shape is moved into place first, then every vertex gets the colour.
function piece(src: THREE.BufferGeometry, color: string, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src;
  if (g !== src) src.dispose();
  g.deleteAttribute('uv');
  g.applyMatrix4(m);
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function xform(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
}

// Shapes, each given as a centre point and optional rotation (radians).
const box = (color: string, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) =>
  piece(new THREE.BoxGeometry(1, 1, 1), color, xform(x, y, z, rx, ry, rz, w, h, d));
const ell = (color: string, x: number, y: number, z: number, rx: number, ry: number, rz: number) =>
  piece(new THREE.SphereGeometry(1, 9, 6), color, xform(x, y, z, 0, 0, 0, rx, ry, rz));
const cone = (color: string, x: number, y: number, z: number, r: number, h: number, rx = 0, ry = 0, rz = 0) =>
  piece(new THREE.ConeGeometry(r, h, 6), color, xform(x, y, z, rx, ry, rz));

// Joins the pieces into one geometry (they all have the same attributes), then frees the originals.
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(list, false);
  if (!merged) throw new Error('Animal geometry could not be merged');
  list.forEach((g) => g.dispose());
  return merged;
}

// Pigeon model: one pose (wings up when flying, folded when perched) from the CC0 GLB, turned to
// face +Z, scaled to the built-in bird size, feet at the bottom of the body like the built-in birds.
// The colour is set on the geometry, so the tint does not depend on the model's own colours.
const PIGEON_MODEL_SCALE = 2.4; // the model is about 0.41 long in its own units
const PIGEON_COLOUR = '#8E9AB0';
// Perched pigeons: the model's wings are spread out sideways (|x| from about 0.09 to 0.31 in the
// model's units; the body stays within about 0.1). Each wing vertex is pulled in towards the body
// so the wings lie folded along the flanks. The map is continuous at the shoulder (|x| = 0.09),
// so the folded wing joins the body without a gap.
const PIGEON_SHOULDER_X = 0.09;
const PIGEON_FOLD_KEEP = 0.25; // how much of the spread is kept (0 = flat against the body)
function foldPigeonWings(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const ax = Math.abs(x);
    if (ax <= PIGEON_SHOULDER_X) continue;
    const folded = PIGEON_SHOULDER_X + (ax - PIGEON_SHOULDER_X) * PIGEON_FOLD_KEEP;
    pos.setX(i, x < 0 ? -folded : folded);
  }
  pos.needsUpdate = true;
  geo.computeBoundingBox();
}

function loadBirdGeometry(url: string, colour: string, scale: number, foldWings = false): Promise<THREE.BufferGeometry | null> {
  return new Promise((resolve) => {
    new GLTFLoader().load(
      url,
      (gltf) => {
        try {
          gltf.scene.updateMatrixWorld(true);
          const meshes: THREE.Mesh[] = [];
          gltf.scene.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
          });
          if (meshes.length === 0) return resolve(null);
          const src = meshes[0].geometry.clone().applyMatrix4(meshes[0].matrixWorld);
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', src.getAttribute('position'));
          geo.setAttribute('normal', src.getAttribute('normal'));
          if (src.index) geo.setIndex(src.index);
          if (foldWings) foldPigeonWings(geo);
          geo.rotateY(Math.PI); // the model's head points to -Z
          geo.scale(scale, scale, scale);
          geo.computeBoundingBox();
          const bb = geo.boundingBox as THREE.Box3;
          geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y - 0.27, -(bb.min.z + bb.max.z) / 2);
          const count = geo.getAttribute('position').count;
          const c = new THREE.Color(colour);
          const colours = new Float32Array(count * 3);
          for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
          geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
          resolve(geo);
        } catch {
          resolve(null);
        }
      },
      undefined,
      () => resolve(null)
    );
  });
}

// Songbird and stork: body (facing +Z) plus one wing (the hinge at the origin, extending along +X).
function birdBody(kind: BirdKind): THREE.BufferGeometry {
  if (kind === 'songbird') {
    // House-sparrow style (procedural, no model): brown back with dark streaks, pale buff underside,
    // grey-brown conical beak, dark bib, pale cheek patch, and a forked brown tail.
    const BR = '#7A5A3C';
    const BR_TAIL = '#5A4230';
    const CR = '#E9DCC0';
    const CAP = '#6B5C4C';
    const CHEEK = '#E4DCCB';
    const STREAK = '#3B2716';
    const BIB = '#2A1E16';
    const BEAK = '#4B4038';
    const parts: THREE.BufferGeometry[] = [
      ell(BR, 0, 0, 0, 0.2, 0.18, 0.3), // back and body
      ell(CR, 0, -0.07, 0.1, 0.16, 0.12, 0.2), // pale underside
      ell(BR, 0, 0.09, 0.3, 0.16, 0.16, 0.16), // head
      ell(CAP, 0, 0.16, 0.3, 0.15, 0.08, 0.15), // grey-brown crown
      ell(CHEEK, -0.13, 0.07, 0.32, 0.04, 0.06, 0.09), // pale cheek patches
      ell(CHEEK, 0.13, 0.07, 0.32, 0.04, 0.06, 0.09),
      ell(BIB, 0, 0.0, 0.4, 0.09, 0.07, 0.07), // dark bib under the beak
      cone(BEAK, 0, 0.09, 0.46, 0.05, 0.1, Math.PI / 2), // short, thick conical beak
      ell(INK, -0.07, 0.12, 0.4, 0.025, 0.025, 0.025),
      ell(INK, 0.07, 0.12, 0.4, 0.025, 0.025, 0.025),
      box(BR_TAIL, -0.035, 0.04, -0.5, 0.05, 0.025, 0.16, -0.25), // forked tail
      box(BR_TAIL, 0.035, 0.04, -0.5, 0.05, 0.025, 0.16, -0.25),
    ];
    // Dark streaks down the back and flanks, and a few on the breast.
    for (const z of [-0.2, -0.1, 0, 0.1]) {
      for (const x of [-0.08, 0, 0.08]) {
        parts.push(ell(STREAK, x, 0.166, z, 0.025, 0.012, 0.05));
      }
    }
    parts.push(ell(STREAK, -0.19, 0, 0, 0.02, 0.05, 0.06), ell(STREAK, 0.19, 0, 0, 0.02, 0.05, 0.06));
    parts.push(ell(STREAK, -0.05, -0.03, 0.27, 0.015, 0.03, 0.02), ell(STREAK, 0.05, -0.03, 0.27, 0.015, 0.03, 0.02));
    return join(parts);
  }
  if (kind === 'pigeon') {
    // Grey pigeon: green-purple neck sheen, pale head, dark tail fan, red eye ring.
    const G = '#9AA5B8';
    return join([
      ell(G, 0, 0, 0, 0.27, 0.25, 0.42),
      ell('#7F9A8A', 0, -0.02, 0.22, 0.19, 0.17, 0.12),
      ell('#C5CEDB', 0, -0.04, 0.18, 0.2, 0.18, 0.2),
      ell('#B9C2D0', 0, 0.1, 0.42, 0.15, 0.15, 0.15),
      cone('#3A3F4A', 0, 0.08, 0.58, 0.025, 0.07, Math.PI / 2),
      ell('#B83A3A', -0.06, 0.14, 0.5, 0.03, 0.03, 0.03),
      ell('#B83A3A', 0.06, 0.14, 0.5, 0.03, 0.03, 0.03),
      box('#4F5A6E', 0, 0.02, -0.62, 0.3, 0.035, 0.36, -0.2),
    ]);
  }
  const W = '#FCFCF8';
  const BR = '#6B4226';
  return join([
    ell(W, 0, 0, 0, 0.34, 0.3, 0.62),
    cyl(W, 0, 0.5, 0.6, 0.09, 0.75, 0.35),
    ell(W, 0, 0.92, 0.7, 0.17, 0.17, 0.17),
    cone('#FF8C42', 0, 0.84, 1.04, 0.05, 0.7, 1.72),
    ell(INK, -0.08, 0.95, 0.78, 0.03, 0.03, 0.03),
    ell(INK, 0.08, 0.95, 0.78, 0.03, 0.03, 0.03),
    box('#2B2B2B', 0, 0.02, -0.8, 0.3, 0.1, 0.5),
    box('#FF8C42', -0.12, -0.25, -0.35, 0.04, 0.04, 0.5),
    box('#FF8C42', 0.12, -0.25, -0.35, 0.04, 0.04, 0.5),
    ell(BR, 0.3, 0.02, 0, 0.1, 0.04, 0.1),
  ]);
}

function cyl(color: string, x: number, y: number, z: number, r: number, h: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  return piece(new THREE.CylinderGeometry(r, r, h, 6), color, xform(x, y, z, rx, ry, rz));
}

function birdWing(kind: BirdKind, side: 1 | -1): THREE.BufferGeometry {
  const s = SHOULDER[kind];
  const colour = kind === 'songbird' ? '#6A4D33' : kind === 'pigeon' ? '#6D7C97' : '#6B4226';
  const wing = box(colour, (side * s.len) / 2, 0, 0, s.len, 0.05, s.wide);
  if (kind !== 'songbird') return wing;
  // Two pale wing bars, as on a sparrow's folded wing.
  const bars = [0.2, -0.02].map((zOff) => box('#D8C9A8', (side * s.len) / 2, 0.03, zOff * s.wide * 2, s.len * 0.7, 0.015, 0.035));
  return join([wing, ...bars]);
}

interface Bird {
  kind: BirdKind;
  fly: boolean;
  slot: number;
  cx: number;
  cz: number;
  radius: number;
  height: number;
  omega: number;
  phase: number;
  px: number;
  py: number;
  pz: number;
  perchYaw: number;
  scaredAt: number;
}

interface Grazer {
  kind: 'cow' | 'goat';
  variant: number;
  slot: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  phase: number;
  scaredAt: number;
  fromX: number;
  fromZ: number;
}

// How long a startled animal keeps reacting, and how close the coaster must pass.
const SCARE_TIME = 3.5;
const SCARE_RANGE = 11;

// 0 when calm, rising quickly to 1 when startled, then easing back over SCARE_TIME.
function scareAmount(age: number): number {
  if (age < 0 || age >= SCARE_TIME) return 0;
  return Math.min(1, age * 3) * (1 - age / SCARE_TIME);
}

export function createAnimals(): AnimalsController {
  const rng = mulberry32(SEED);
  const group = new THREE.Group();
  group.name = 'animals';

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.75,
    metalness: 0,
  });
  const geometries: THREE.BufferGeometry[] = [];
  const meshes: THREE.InstancedMesh[] = [];

  const makeMesh = (geo: THREE.BufferGeometry, count: number, name: string, shadows: boolean): THREE.InstancedMesh => {
    geometries.push(geo);
    const im = new THREE.InstancedMesh(geo, material, count);
    im.name = name;
    im.frustumCulled = false; // visibility is checked per animal in update()
    im.castShadow = shadows;
    im.receiveShadow = shadows;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(im);
    meshes.push(im);
    return im;
  };

  // Plan the birds: flying ones circle over the meadow, perched ones sit on pine tops. Pigeons have
  // a mesh per pose (flying and perched), so each pose counts its own slots.
  const birds: Bird[] = [];
  const birdCount: Record<string, number> = {};
  const slotFor = (kind: BirdKind, fly: boolean): number => {
    const key = kind === 'pigeon' ? (fly ? 'pigeon-fly' : 'pigeon-perch') : kind;
    birdCount[key] = (birdCount[key] ?? 0) + 1;
    return birdCount[key] - 1;
  };
  for (const kind of BIRD_KINDS) {
    for (let i = 0; i < FLYING_COUNT[kind]; i++) {
      const c = groundSpot(rng, [], 0) ?? { x: STATION_X, z: STATION_Z + 8 };
      const stork = kind === 'stork';
      const omegaMag = stork ? 0.14 + 0.1 * rng() : 0.24 + 0.2 * rng();
      birds.push({
        kind,
        fly: true,
        slot: slotFor(kind, true),
        cx: c.x,
        cz: c.z,
        radius: stork ? 6 + 3 * rng() : 3 + 4 * rng(),
        height: stork ? 13 + 4 * rng() : 11 + 5 * rng(),
        omega: rng() < 0.5 ? -omegaMag : omegaMag,
        phase: rng() * Math.PI * 2,
        px: 0,
        py: 0,
        pz: 0,
        perchYaw: 0,
        scaredAt: -99,
      });
    }
  }
  for (const p of PERCHED) {
    const top = groundHeightAt(p.x, p.z) - 0.15 + 5.35 * p.scale + 0.2;
    birds.push({
      kind: p.kind,
      fly: false,
      slot: slotFor(p.kind, false),
      cx: 0,
      cz: 0,
      radius: 0,
      height: 0,
      omega: 0,
      phase: rng() * Math.PI * 2,
      px: p.x,
      py: top,
      pz: p.z,
      perchYaw: rng() * Math.PI * 2,
      scaredAt: -99,
    });
  }

  // Songbird and stork meshes: one body and two wings per kind.
  const birdMeshes = {} as Record<'songbird' | 'stork', { body: THREE.InstancedMesh; wingR: THREE.InstancedMesh; wingL: THREE.InstancedMesh }>;
  for (const kind of ['songbird', 'stork'] as const) {
    const n = birdCount[kind] ?? 0;
    birdMeshes[kind] = {
      body: makeMesh(birdBody(kind), n, `bird-${kind}-body`, false),
      wingR: makeMesh(birdWing(kind, 1), n, `bird-${kind}-wingR`, false),
      wingL: makeMesh(birdWing(kind, -1), n, `bird-${kind}-wingL`, false),
    };
  }
  // Pigeon meshes: one body per pose. The built-in body is a stand-in until the model arrives.
  const pigeonMeshes = {
    fly: makeMesh(birdBody('pigeon'), birdCount['pigeon-fly'] ?? 0, 'bird-pigeon-fly', false),
    perch: makeMesh(birdBody('pigeon'), birdCount['pigeon-perch'] ?? 0, 'bird-pigeon-perch', false),
  };
  void loadBirdGeometry(pigeonFlyUrl, PIGEON_COLOUR, PIGEON_MODEL_SCALE).then((geo) => {
    if (!geo) return;
    geometries.push(geo);
    pigeonMeshes.fly.geometry = geo;
  });
  void loadBirdGeometry(pigeonPerchUrl, PIGEON_COLOUR, PIGEON_MODEL_SCALE, true).then((geo) => {
    if (!geo) return;
    geometries.push(geo);
    pigeonMeshes.perch.geometry = geo;
  });

  // Plan the cows and goats on the meadow (goats prefer the higher ground, like a hill).
  const placed: Array<{ x: number; z: number }> = [];
  const grazers: Grazer[] = [];
  const grazerMeshes = new Map<string, { body: THREE.InstancedMesh; head: THREE.InstancedMesh; items: Grazer[] }>();
  const modelMeshes: Record<'cow' | 'goat', Array<{ body: THREE.InstancedMesh; head: THREE.InstancedMesh; variant: number }>> = {
    cow: [],
    goat: [],
  };
  const addGrazers = (kind: 'cow' | 'goat', counts: number[], minGap: number) => {
    counts.forEach((n, variant) => {
      const items: Grazer[] = [];
      for (let i = 0; i < n; i++) {
        let spot: { x: number; z: number } | null = null;
        if (kind === 'goat') {
          // Best of three candidates: the highest one.
          for (let k = 0; k < 3; k++) {
            const c = groundSpot(rng, placed, minGap);
            if (c && (!spot || groundHeightAt(c.x, c.z) > groundHeightAt(spot.x, spot.z))) spot = c;
          }
        } else {
          spot = groundSpot(rng, placed, minGap);
        }
        if (!spot) continue;
        placed.push(spot);
        const item: Grazer = {
          kind,
          variant,
          slot: items.length,
          x: spot.x,
          y: groundHeightAt(spot.x, spot.z) - 0.05,
          z: spot.z,
          yaw: rng() * Math.PI * 2,
          scale: kind === 'cow' ? 0.95 + 0.15 * rng() : 0.9 + 0.2 * rng(),
          phase: rng() * Math.PI * 2,
          scaredAt: -99,
          fromX: 0,
          fromZ: 0,
        };
        items.push(item);
        grazers.push(item);
      }
      const count = items.length;
      const key = `${kind}-${variant}`;
      const variantName = kind === 'cow' ? (variant === 0 ? 'bw' : 'brown') : variant === 0 ? 'white' : 'brown';
      const body = makeMesh(new THREE.BufferGeometry(), count, `${kind}-${variantName}-body`, true);
      const head = makeMesh(new THREE.BufferGeometry(), count, `${kind}-${variantName}-head`, true);
      // Hidden until the real model has loaded (see the loaders below).
      body.visible = false;
      head.visible = false;
      modelMeshes[kind].push({ body, head, variant });
      grazerMeshes.set(key, { body, head, items });
    });
  };
  addGrazers('cow', COW_COUNT, 3.2);
  addGrazers('goat', GOAT_COUNT, 2.6);

  // Swap the placeholder herds for the real models as soon as they arrive. Goats share one model
  // and get their coat colour from the material (white or brown), as cows do by variant.
  const loadedMaterials: THREE.Material[] = [];
  const GOAT_COATS = ['#F4F0E6', '#8A5A34'];
  void loadGrazerParts(cowModelUrl, COW_HEAD_PIVOT).then((parts) => {
    if (!parts) return;
    geometries.push(parts.body, parts.head);
    loadedMaterials.push(parts.bodyMat, ...parts.headMats);
    for (const { body, head } of modelMeshes.cow) {
      body.geometry = parts.body;
      body.material = parts.bodyMat;
      body.visible = true;
      head.geometry = parts.head;
      head.material = parts.headMats;
      head.visible = true;
    }
  });
  void loadGrazerParts(goatModelUrl, GOAT_HEAD_PIVOT).then((parts) => {
    if (!parts) return;
    geometries.push(parts.body, parts.head);
    for (const { body, head, variant } of modelMeshes.goat) {
      // Each coat colour gets its own copy of the material, so the two herds keep their colours.
      const bodyMat = (parts.bodyMat as THREE.MeshStandardMaterial).clone();
      bodyMat.color.set(GOAT_COATS[variant]);
      const headMat = (parts.headMats[0] as THREE.MeshStandardMaterial).clone();
      headMat.color.set(GOAT_COATS[variant]);
      loadedMaterials.push(bodyMat, headMat);
      body.geometry = parts.body;
      body.material = bodyMat;
      body.visible = true;
      head.geometry = parts.head;
      head.material = headMat;
      head.visible = true;
    }
  });

  // Per-frame scratch objects (reused, so no allocation in the loop).
  const frustum = new THREE.Frustum();
  const projView = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const mBody = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();
  const mOut = new THREE.Matrix4();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();
  const vShoulder = new THREE.Vector3();
  const qBody = new THREE.Quaternion();
  const qPart = new THREE.Quaternion();
  const qFold = new THREE.Quaternion();
  const euler = new THREE.Euler();

  // force = true poses every instance (used once at creation so none sits at the origin).
  const update = (t: number, camera: THREE.Camera, car: THREE.Vector3 | null = null, force = false) => {
    camera.updateMatrixWorld();
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    const outside = (s: THREE.Sphere) => !force && !frustum.intersectsSphere(s);

    // Birds: flying ones trace a circle (heading follows the path, a slight bank), perched ones preen.
    for (const b of birds) {
      let px = b.px;
      let py = b.py;
      let pz = b.pz;
      let yaw = b.perchYaw;
      let roll = 0;
      const flap = FLAP[b.kind];
      let wing = 0.04 * Math.sin(1.6 * t + b.phase);
      if (car && !b.fly && Math.hypot(px - car.x, pz - car.z) < SCARE_RANGE && t - b.scaredAt > SCARE_TIME) {
        b.scaredAt = t;
      }
      const scare = scareAmount(t - b.scaredAt);
      if (b.fly) {
        const th = b.phase + b.omega * t;
        px = b.cx + b.radius * Math.cos(th);
        py = b.height + 0.35 * Math.sin(1.1 * t + b.phase);
        pz = b.cz + b.radius * Math.sin(th);
        const dx = -b.radius * Math.sin(th) * b.omega;
        const dz = b.radius * Math.cos(th) * b.omega;
        yaw = Math.atan2(dx, dz);
        roll = -Math.sign(b.omega) * 0.28;
        wing = flap.amp * Math.sin(flap.speed * t + b.phase);
      }
      if (scare > 0) {
        // Startled perched birds jump up and flap (only perched birds can be startled).
        py += scare * (4.5 + 0.8 * Math.sin(9 * t + b.phase));
        wing = 0.75 * scare * Math.sin(16 * t + b.phase) + wing * (1 - scare);
      }
      sphere.center.set(px, py, pz);
      sphere.radius = 2.5 * BIRD_SCALE[b.kind];
      if (outside(sphere)) continue;

      const s = BIRD_SCALE[b.kind];
      if (b.kind === 'pigeon') {
        // Pigeons are one solid model per pose: a gentle bob (flying) or sway (perched), no flapping.
        if (b.fly) py += 0.06 * Math.sin(3.2 * t + b.phase);
        else roll = 0.03 * Math.sin(1.3 * t + b.phase);
        vPos.set(px, py, pz);
        euler.set(0, yaw, roll, 'YXZ');
        qBody.setFromEuler(euler);
        vScale.set(s, s, s);
        mBody.compose(vPos, qBody, vScale);
        (b.fly ? pigeonMeshes.fly : pigeonMeshes.perch).setMatrixAt(b.slot, mBody);
        continue;
      }

      const set = birdMeshes[b.kind];
      vPos.set(px, py, pz);
      euler.set(0, yaw, roll, 'YXZ');
      qBody.setFromEuler(euler);
      vScale.set(s, s, s);
      mBody.compose(vPos, qBody, vScale);
      set.body.setMatrixAt(b.slot, mBody);

      const sh = SHOULDER[b.kind];
      // A perched songbird folds its wings back along its sides (a startled one lifts them, the
      // flying ones spread them as before).
      const fold = b.kind === 'songbird' && !b.fly;
      for (const side of [1, -1] as const) {
        if (fold) {
          // Turn the wing back along the body, then lift it by the flap angle about the body's side axis.
          qFold.setFromAxisAngle(AXIS_Y, (side * Math.PI) / 2);
          qPart.setFromAxisAngle(AXIS_X, wing).multiply(qFold);
        } else {
          qPart.setFromAxisAngle(AXIS_Z, side * wing);
        }
        vShoulder.set(side * sh.x, sh.y, sh.z);
        mLocal.compose(vShoulder, qPart, ONE);
        mOut.multiplyMatrices(mBody, mLocal);
        (side === 1 ? set.wingR : set.wingL).setMatrixAt(b.slot, mOut);
      }
    }
    for (const set of Object.values(birdMeshes)) {
      set.body.instanceMatrix.needsUpdate = true;
      set.wingR.instanceMatrix.needsUpdate = true;
      set.wingL.instanceMatrix.needsUpdate = true;
    }
    pigeonMeshes.fly.instanceMatrix.needsUpdate = true;
    pigeonMeshes.perch.instanceMatrix.needsUpdate = true;

    // Cows and goats: a slow graze (head dips and turns); goats dip a little more.
    for (const { body, head, items } of grazerMeshes.values()) {
      for (const g of items) {
        if (car && Math.hypot(g.x - car.x, g.z - car.z) < SCARE_RANGE && t - g.scaredAt > SCARE_TIME) {
          g.scaredAt = t;
          g.fromX = car.x;
          g.fromZ = car.z;
        }
        // Startled grazers run a few steps straight away from the coaster and bounce as they go.
        const scare = scareAmount(t - g.scaredAt);
        let gx = g.x;
        let gy = g.y;
        let gz = g.z;
        let yaw = g.yaw;
        if (scare > 0) {
          let dx = g.x - g.fromX;
          let dz = g.z - g.fromZ;
          const len = Math.hypot(dx, dz) || 1;
          dx /= len;
          dz /= len;
          gx += dx * scare * 3.2;
          gz += dz * scare * 3.2;
          gy += Math.abs(Math.sin(t * 10 + g.phase)) * 0.18 * scare;
          yaw = Math.atan2(dx, dz);
        }
        sphere.center.set(gx, gy + 1, gz);
        sphere.radius = 2.6 * g.scale;
        if (outside(sphere)) continue;

        vPos.set(gx, gy, gz);
        qBody.setFromAxisAngle(AXIS_Y, yaw);
        vScale.set(g.scale, g.scale, g.scale);
        mBody.compose(vPos, qBody, vScale);
        body.setMatrixAt(g.slot, mBody);

        const isCow = g.kind === 'cow';
        // Cows graze with the head well down and swing it slowly; goats glance up and down.
        const pitch = isCow ? 0.55 + 0.25 * Math.sin(0.8 * t + g.phase) : 0.45 + 0.25 * Math.sin(0.9 * t + g.phase);
        const turn = 0.18 * Math.sin(0.45 * t + g.phase * 1.7);
        euler.set(pitch, turn, 0, 'YXZ');
        qPart.setFromEuler(euler);
        const pivot = isCow ? COW_HEAD_PIVOT : GOAT_HEAD_PIVOT;
        vShoulder.set(pivot.x, pivot.y, pivot.z);
        mLocal.compose(vShoulder, qPart, ONE);
        mOut.multiplyMatrices(mBody, mLocal);
        head.setMatrixAt(g.slot, mOut);
      }
      body.instanceMatrix.needsUpdate = true;
      head.instanceMatrix.needsUpdate = true;
    }
  };

  // One full pose pass at creation, so no instance is left at the identity matrix.
  update(0, new THREE.PerspectiveCamera(), null, true);

  return {
    group,
    update,
    grazerSpots: () => grazers,
    dispose: () => {
      group.removeFromParent();
      for (const im of meshes) im.dispose();
      for (const g of geometries) g.dispose();
      material.dispose();
      for (const m of loadedMaterials) {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      }
    },
  };
}
