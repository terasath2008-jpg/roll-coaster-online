import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeightAt } from '../game/terrain';
import type { FairPropsController } from './fairProps';

/*
 * More cartoon fair props for the wider island: a small Ferris wheel, a bumper-car pen,
 * a popcorn cart with bunting, a prize game booth, a row of lamp posts with benches,
 * a fountain and a cotton-candy stand. Same build rules as fairProps.ts: one merged mesh
 * per prop, shared materials, and animations that only run while the prop is in view.
 */

type V3 = [number, number, number];
type XZ = [number, number];

const TAU = Math.PI * 2;

// Anchor points (x, z) on the island. fairProps.ts reads these to keep trees away from them.
export const MINI_WHEEL_XZ: XZ = [56, 22];
export const BUMPER_XZ: XZ = [50, -20];
export const POPCORN_XZ: XZ = [34, 46];
export const PRIZE_XZ: XZ = [-42, 40];
export const FOUNTAIN_XZ: XZ = [-56, 24];
export const COTTON_XZ: XZ = [62, 12];
export const LAMP_FROM: XZ = [-24, 56];
export const LAMP_TO: XZ = [12, 56];
export const LAMP_POSTS = 6;
export const BENCH_XZ: XZ[] = [
  [-18, 52],
  [6, 52],
];

/** Round keep-outs [x, z, radius] for trees and rocks. */
export const EXTRA_DISCS: Array<[number, number, number]> = [
  [MINI_WHEEL_XZ[0], MINI_WHEEL_XZ[1], 6],
  [BUMPER_XZ[0], BUMPER_XZ[1], 7],
  [POPCORN_XZ[0], POPCORN_XZ[1], 5],
  [PRIZE_XZ[0], PRIZE_XZ[1], 3.5],
  [FOUNTAIN_XZ[0], FOUNTAIN_XZ[1], 3.5],
  [COTTON_XZ[0], COTTON_XZ[1], 2.5],
  [BENCH_XZ[0][0], BENCH_XZ[0][1], 2],
  [BENCH_XZ[1][0], BENCH_XZ[1][1], 2],
];

/** Keep-out lines [x1, z1, x2, z2, radius] for trees and rocks (the lamp row). */
export const EXTRA_SEGMENTS: Array<[number, number, number, number, number]> = [
  [LAMP_FROM[0], LAMP_FROM[1], LAMP_TO[0], LAMP_TO[1], 2.5],
];

export function createFairExtras(): FairPropsController {
  const group = new THREE.Group();
  group.name = 'fairExtras';
  const anims: Array<{ sphere: THREE.Sphere; tick: (t: number) => void }> = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const vertexMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  materials.push(vertexMat);

  const solidMat = (hex: number, roughness = 0.5): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({
      color: hex,
      flatShading: true,
      roughness,
      side: THREE.DoubleSide,
    });
    materials.push(m);
    return m;
  };

  // Bakes a primitive into vertex-coloured, non-indexed geometry in the prop's local space.
  const bake = (
    list: THREE.BufferGeometry[],
    src: THREE.BufferGeometry,
    hex: number,
    pos: V3,
    rot: V3 = [0, 0, 0],
    scl: V3 = [1, 1, 1],
  ): void => {
    const g = src.index ? src.toNonIndexed() : src;
    g.deleteAttribute('uv');
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
        new THREE.Vector3(...scl),
      ),
    );
    const count = g.attributes.position.count;
    const c = new THREE.Color(hex);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    list.push(g);
  };

  const mergeMesh = (list: THREE.BufferGeometry[], name: string): THREE.Mesh | null => {
    if (list.length === 0) return null;
    const merged = mergeGeometries(list, false);
    if (!merged) return null;
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, vertexMat);
    mesh.name = name;
    return mesh;
  };

  const sphereAt = (x: number, y: number, z: number, r: number): THREE.Sphere =>
    new THREE.Sphere(new THREE.Vector3(x, y, z), r);

  // Each prop sits on the ground at its anchor; its parts are baked in local space.
  const anchor = (xz: XZ): { root: THREE.Group; oy: number } => {
    const oy = groundHeightAt(xz[0], xz[1]);
    const root = new THREE.Group();
    root.name = 'fairExtra';
    root.position.set(xz[0], oy, xz[1]);
    group.add(root);
    return { root, oy };
  };

  // ---- Small Ferris wheel that turns slowly -------------------------------------------------
  const buildMiniWheel = (): void => {
    const [x, z] = MINI_WHEEL_XZ;
    const { root, oy } = anchor(MINI_WHEEL_XZ);
    const fixed: THREE.BufferGeometry[] = [];
    bake(fixed, new THREE.CylinderGeometry(2.3, 2.5, 0.3, 16), 0x2a9d8f, [0, 0.15, 0]);
    for (const pz of [-1.0, 1.0]) {
      bake(fixed, new THREE.CylinderGeometry(0.14, 0.18, 5.2, 6), 0xf4f4f4, [0, 2.6, pz]);
    }
    bake(fixed, new THREE.BoxGeometry(0.16, 0.16, 2.2), 0xf4f4f4, [0, 1.2, 0]);
    const fixedMesh = mergeMesh(fixed, 'mini-wheel-stand');
    if (fixedMesh) root.add(fixedMesh);

    // The wheel turns about its axle at hub height; spokes and cabins turn with it.
    const hubY = 5.2;
    const ringR = 3.6;
    const spin: THREE.BufferGeometry[] = [];
    bake(spin, new THREE.TorusGeometry(ringR, 0.13, 6, 20), 0xd7263d, [0, 0, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      bake(spin, new THREE.BoxGeometry(ringR * 2 - 0.1, 0.1, 0.1), 0xf4f4f4, [
        Math.cos(a) * (ringR / 2),
        Math.sin(a) * (ringR / 2),
        0,
      ], [0, 0, a]);
    }
    const cabinColors = [0xffd166, 0x9b5de5, 0xff7f11, 0x2a9d8f, 0xffd166, 0x9b5de5, 0xff7f11, 0x2a9d8f];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      bake(spin, new THREE.BoxGeometry(0.6, 0.5, 0.5), cabinColors[i], [
        Math.cos(a) * ringR,
        Math.sin(a) * ringR - 0.3,
        0,
      ]);
    }
    const wheel = new THREE.Group();
    wheel.position.set(0, hubY, 0);
    root.add(wheel);
    const spinMesh = mergeMesh(spin, 'mini-wheel');
    if (spinMesh) wheel.add(spinMesh);

    anims.push({
      sphere: sphereAt(x, oy + 3, z, 6.5),
      tick: (t) => {
        wheel.rotation.z = t * 0.35; // about one turn every 18 seconds
      },
    });
  };

  // ---- Bumper-car pen with a fence and four cars that bump about -----------------------------
  const buildBumperCars = (): void => {
    const [x, z] = BUMPER_XZ;
    const { root, oy } = anchor(BUMPER_XZ);
    const floor: THREE.BufferGeometry[] = [];
    bake(floor, new THREE.CylinderGeometry(6.0, 6.0, 0.16, 28), 0x457b9d, [0, 0.08, 0]);
    bake(floor, new THREE.TorusGeometry(6.1, 0.12, 5, 28), 0xe63946, [0, 0.9, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      bake(floor, new THREE.CylinderGeometry(0.08, 0.08, 0.9, 5), 0xf4f4f4, [Math.cos(a) * 6.0, 0.45, Math.sin(a) * 6.0]);
    }
    const floorMesh = mergeMesh(floor, 'bumper-pen');
    if (floorMesh) root.add(floorMesh);

    const carColors = [0xffd166, 0x2a9d8f, 0x9b5de5, 0xff7f11];
    const carSpecs = [
      { r: 2.4, w: 0.9, phase: 0.0 },
      { r: 3.4, w: 0.6, phase: 2.1 },
      { r: 1.4, w: 1.1, phase: 4.0 },
      { r: 4.2, w: 0.5, phase: 1.1 },
    ];
    const cars = carSpecs.map((spec, i) => {
      const parts: THREE.BufferGeometry[] = [];
      bake(parts, new THREE.BoxGeometry(1.1, 0.45, 0.85), carColors[i], [0, 0.45, 0]);
      bake(parts, new THREE.SphereGeometry(0.42, 10, 8), 0xffffff, [0, 0.8, 0], [0, 0, 0], [1, 0.55, 1]);
      bake(parts, new THREE.TorusGeometry(0.5, 0.06, 4, 12), 0x222222, [0, 0.25, 0], [Math.PI / 2, 0, 0]);
      const g = new THREE.Group();
      const mesh = mergeMesh(parts, 'bumper-car');
      if (mesh) g.add(mesh);
      root.add(g);
      return { g, ...spec };
    });

    anims.push({
      sphere: sphereAt(x, oy + 1, z, 7),
      tick: (t) => {
        for (const c of cars) {
          const a = c.phase + t * c.w;
          c.g.position.set(Math.cos(a) * c.r, 0.08, Math.sin(a) * c.r);
          c.g.rotation.y = -a - Math.PI / 2 + Math.sin(t * 2 + c.phase) * 0.15;
        }
      },
    });
  };

  // ---- Popcorn cart with a striped canopy and bunting on two poles --------------------------
  const buildPopcorn = (): void => {
    const { root } = anchor(POPCORN_XZ);
    const parts: THREE.BufferGeometry[] = [];
    bake(parts, new THREE.BoxGeometry(2.4, 1.1, 1.6), 0xf4f4f4, [0, 0.55, 0]);
    bake(parts, new THREE.BoxGeometry(2.5, 0.14, 1.7), 0xe63946, [0, 1.17, 0]);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      bake(parts, new THREE.SphereGeometry(0.2, 8, 6), 0xfff3c4, [Math.cos(a) * 0.6, 1.4 + (i % 2) * 0.1, Math.sin(a) * 0.35]);
    }
    const stripes = [0xe63946, 0xffffff, 0xe63946, 0xffffff, 0xe63946];
    stripes.forEach((col, i) => {
      bake(parts, new THREE.BoxGeometry(0.5, 0.12, 2.2), col, [-1.0 + i * 0.5, 2.6, 0]);
    });
    for (const px of [-1.15, 1.15]) {
      for (const pz of [-0.75, 0.75]) {
        bake(parts, new THREE.CylinderGeometry(0.07, 0.07, 2.6, 5), 0x5c4033, [px, 1.3, pz]);
      }
    }
    // Bunting: two poles across the front, a sagging string, and small pennants on it.
    const bx0 = -2.9;
    const bx1 = 2.9;
    const bz = 1.5;
    const topY = 3.3;
    for (const px of [bx0, bx1]) {
      bake(parts, new THREE.CylinderGeometry(0.06, 0.06, topY, 5), 0x5c4033, [px, topY / 2, bz]);
    }
    const points: V3[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      points.push([bx0 + (bx1 - bx0) * s, topY - 0.8 * 4 * s * (1 - s), bz]);
    }
    for (let i = 0; i < points.length - 1; i++) {
      const [ax, ay] = points[i];
      const [cx, cy] = points[i + 1];
      const len = Math.hypot(cx - ax, cy - ay);
      bake(parts, new THREE.BoxGeometry(len, 0.03, 0.03), 0x3d405b, [
        (ax + cx) / 2,
        (ay + cy) / 2,
        bz,
      ], [0, 0, Math.atan2(cy - ay, cx - ax)]);
    }
    const flagCols = [0xe63946, 0xffd166, 0x2a9d8f, 0x9b5de5];
    for (let i = 0; i < steps; i++) {
      const [mx, my] = points[i];
      const [nx, ny] = points[i + 1];
      bake(
        parts,
        new THREE.ConeGeometry(0.2, 0.4, 3),
        flagCols[i % flagCols.length],
        [(mx + nx) / 2, (my + ny) / 2 - 0.22, bz],
        [Math.PI, 0, 0],
      );
    }
    const mesh = mergeMesh(parts, 'popcorn-cart');
    if (mesh) root.add(mesh);
  };

  // ---- Prize game booth with shelves of prizes and a striped awning -------------------------
  const buildPrizeBooth = (): void => {
    const { root } = anchor(PRIZE_XZ);
    const parts: THREE.BufferGeometry[] = [];
    bake(parts, new THREE.BoxGeometry(3.0, 1.0, 1.2), 0x8d5524, [0, 0.5, 0.3]);
    bake(parts, new THREE.BoxGeometry(3.1, 0.12, 1.3), 0xffd166, [0, 1.06, 0.3]);
    bake(parts, new THREE.BoxGeometry(3.0, 2.0, 0.12), 0x219ebc, [0, 2.0, -0.4]);
    bake(parts, new THREE.BoxGeometry(2.8, 0.1, 0.5), 0x5c4033, [0, 1.6, -0.25]);
    bake(parts, new THREE.BoxGeometry(2.8, 0.1, 0.5), 0x5c4033, [0, 2.3, -0.25]);
    const prizeCols = [0xe63946, 0xffd166, 0x9b5de5, 0x2a9d8f, 0xff7f11, 0xf4f4f4];
    prizeCols.forEach((col, i) => {
      const px = -1.1 + i * 0.44;
      bake(parts, new THREE.SphereGeometry(0.17, 8, 6), col, [px, i % 2 ? 1.82 : 2.52, -0.25]);
    });
    const awningCols = [0xe63946, 0xffffff, 0xe63946, 0xffffff, 0xe63946, 0xffffff];
    awningCols.forEach((col, i) => {
      bake(parts, new THREE.BoxGeometry(0.56, 0.14, 1.9), col, [-1.4 + i * 0.56, 3.1, 0.4]);
    });
    for (const px of [-1.4, 1.4]) {
      for (const pz of [-0.55, 1.25]) {
        bake(parts, new THREE.CylinderGeometry(0.07, 0.07, 3.1, 5), 0x5c4033, [px, 1.55, pz]);
      }
    }
    const mesh = mergeMesh(parts, 'prize-booth');
    if (mesh) root.add(mesh);
  };

  // ---- Row of lamp posts with two benches along a walking path ------------------------------
  const buildLampRow = (): void => {
    const root = new THREE.Group();
    root.name = 'lamp-row';
    group.add(root);
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < LAMP_POSTS; i++) {
      const f = i / (LAMP_POSTS - 1);
      const px = LAMP_FROM[0] + (LAMP_TO[0] - LAMP_FROM[0]) * f;
      const pz = LAMP_FROM[1] + (LAMP_TO[1] - LAMP_FROM[1]) * f;
      const gy = groundHeightAt(px, pz);
      bake(parts, new THREE.CylinderGeometry(0.12, 0.16, 3.2, 6), 0x3d405b, [px, gy + 1.6, pz]);
      bake(parts, new THREE.SphereGeometry(0.34, 10, 8), 0xffe8a3, [px, gy + 3.35, pz]);
      bake(parts, new THREE.ConeGeometry(0.42, 0.3, 8), 0x3d405b, [px, gy + 3.7, pz]);
    }
    for (const [bx, bz] of BENCH_XZ) {
      const gy = groundHeightAt(bx, bz);
      bake(parts, new THREE.BoxGeometry(1.8, 0.12, 0.5), 0x8d5524, [bx, gy + 0.5, bz]);
      bake(parts, new THREE.BoxGeometry(1.8, 0.5, 0.1), 0x8d5524, [bx, gy + 0.85, bz - 0.25]);
      for (const sx of [-0.7, 0.7]) {
        bake(parts, new THREE.BoxGeometry(0.12, 0.5, 0.45), 0x3d405b, [bx + sx, gy + 0.25, bz]);
      }
    }
    const mesh = mergeMesh(parts, 'lamp-row-parts');
    if (mesh) root.add(mesh);
  };

  // ---- Fountain with falling drops that loop out and back into the basin --------------------
  const buildFountain = (): void => {
    const [x, z] = FOUNTAIN_XZ;
    const { root, oy } = anchor(FOUNTAIN_XZ);
    const parts: THREE.BufferGeometry[] = [];
    bake(parts, new THREE.CylinderGeometry(3.0, 3.2, 0.7, 20), 0xf4f4f4, [0, 0.35, 0]);
    bake(parts, new THREE.CylinderGeometry(2.6, 2.6, 0.08, 20), 0x4cc9f0, [0, 0.72, 0]);
    bake(parts, new THREE.CylinderGeometry(0.35, 0.5, 1.3, 10), 0xf4f4f4, [0, 1.3, 0]);
    bake(parts, new THREE.CylinderGeometry(1.0, 0.5, 0.25, 12), 0xf4f4f4, [0, 2.0, 0]);
    bake(parts, new THREE.SphereGeometry(0.22, 10, 8), 0xffd166, [0, 2.25, 0]);
    const mesh = mergeMesh(parts, 'fountain');
    if (mesh) root.add(mesh);

    const dropGeo = new THREE.SphereGeometry(0.1, 6, 5);
    geometries.push(dropGeo);
    const dropMat = solidMat(0xbde8ff, 0.2);
    const drops = Array.from({ length: 8 }, (_, i) => {
      const m = new THREE.Mesh(dropGeo, dropMat);
      root.add(m);
      return { m, a: (i / 8) * TAU, phase: i / 8 };
    });

    anims.push({
      sphere: sphereAt(x, oy + 2, z, 4),
      tick: (t) => {
        for (const d of drops) {
          const k = (t * 0.7 + d.phase) % 1; // 0 at the column top, 1 back in the basin
          const r = 0.4 + 2.2 * k;
          d.m.position.set(Math.cos(d.a) * r, 2.2 - 1.5 * k * k, Math.sin(d.a) * r);
        }
      },
    });
  };

  // ---- Cotton-candy stand with a pink and blue cloud under a yellow canopy ------------------
  const buildCottonCandy = (): void => {
    const { root } = anchor(COTTON_XZ);
    const parts: THREE.BufferGeometry[] = [];
    bake(parts, new THREE.BoxGeometry(1.8, 1.0, 1.2), 0xffffff, [0, 0.5, 0]);
    bake(parts, new THREE.BoxGeometry(1.84, 0.2, 1.24), 0xff8fab, [0, 1.1, 0]);
    bake(parts, new THREE.SphereGeometry(0.62, 10, 8), 0xffb3c6, [0, 1.6, 0]);
    bake(parts, new THREE.SphereGeometry(0.5, 10, 8), 0xbde0fe, [-0.5, 1.7, 0.2]);
    bake(parts, new THREE.SphereGeometry(0.5, 10, 8), 0xbde0fe, [0.5, 1.7, -0.2]);
    bake(parts, new THREE.ConeGeometry(1.5, 0.9, 12), 0xffd166, [0, 2.9, 0]);
    for (const [px, pz] of [
      [-0.8, -0.5],
      [0.8, -0.5],
      [-0.8, 0.5],
      [0.8, 0.5],
    ] as Array<[number, number]>) {
      bake(parts, new THREE.CylinderGeometry(0.06, 0.06, 2.5, 5), 0xf4f4f4, [px, 1.25, pz]);
    }
    const mesh = mergeMesh(parts, 'cotton-candy-stand');
    if (mesh) root.add(mesh);
  };

  buildMiniWheel();
  buildBumperCars();
  buildPopcorn();
  buildPrizeBooth();
  buildLampRow();
  buildFountain();
  buildCottonCandy();

  const projView = new THREE.Matrix4();
  const frustum = new THREE.Frustum();

  return {
    group,
    update(elapsed, camera) {
      projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projView);
      for (const a of anims) {
        if (frustum.intersectsSphere(a.sphere)) a.tick(elapsed);
      }
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      geometries.length = 0;
      materials.length = 0;
      anims.length = 0;
      group.clear();
    },
  };
}
