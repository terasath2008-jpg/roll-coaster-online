import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeightAt } from '../game/terrain';
import { createFairExtras, EXTRA_DISCS, EXTRA_SEGMENTS } from './fairExtras';

/**
 * Small cartoon fair props built in code: a carousel, a kulfi cart, a pond with a duck and
 * reeds, a kite, a balloon and flag stall, and a picnic mat. Static parts are merged into one
 * mesh per prop, materials are shared, and moving parts only update while their prop is in view.
 * The wider fair (fairExtras.ts) is built here too, so one controller drives every fair prop.
 */

export interface FairPropsController {
  group: THREE.Group;
  update: (elapsed: number, camera: THREE.Camera) => void;
  dispose: () => void;
}

type V3 = [number, number, number];

interface Anim {
  sphere: THREE.Sphere;
  tick: (t: number) => void;
}

// Anchor points on the island (x, z). Chosen clear of the coaster track (the default lane runs
// along x = 0), the Ferris wheel footprint, the walking path, the station and the circus pandal.
const CAROUSEL_XZ: [number, number] = [-12, 27];
const KULFI_XZ: [number, number] = [28, 8];
const POND_XZ: [number, number] = [-30, -8];
const KITE_XZ: [number, number] = [-20, 4];
const KITE_HEIGHT = 19;
const BALLOON_XZ: [number, number] = [-22, 20];
const PICNIC_XZ: [number, number] = [-46, -24];

/** Round keep-outs [x, z, radius] for the fair props here, used by forestProps to keep trees clear. */
export const FAIR_DISCS: Array<[number, number, number]> = [
  [KULFI_XZ[0], KULFI_XZ[1], 3],
  [PICNIC_XZ[0], PICNIC_XZ[1], 3],
  ...EXTRA_DISCS,
];

/** Keep-out lines [x1, z1, x2, z2, radius] for the fair props here. */
export const FAIR_SEGMENTS: Array<[number, number, number, number, number]> = [...EXTRA_SEGMENTS];

const TAU = Math.PI * 2;

export function createFairProps(): FairPropsController {
  const group = new THREE.Group();
  group.name = 'fairProps';
  const anims: Anim[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // One shared vertex-coloured material for every merged static part.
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

  // Bakes a primitive into vertex-coloured, non-indexed geometry in the prop's local space,
  // so that many primitives can be merged into a single draw call.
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

  // Each prop sits at ground height on its own group; its parts are baked in local space.
  const addProp = (x: number, z: number): { root: THREE.Group; oy: number } => {
    const oy = groundHeightAt(x, z);
    const root = new THREE.Group();
    root.name = 'fairProp';
    root.position.set(x, oy, z);
    group.add(root);
    return { root, oy };
  };

  // ---- Carousel with slowly turning horses -------------------------------------------------
  const buildCarousel = (): void => {
    const [x, z] = CAROUSEL_XZ;
    const { root, oy } = addProp(x, z);
    const fixed: THREE.BufferGeometry[] = [];
    const spin: THREE.BufferGeometry[] = [];

    bake(fixed, new THREE.CylinderGeometry(3.4, 3.5, 0.45, 16), 0xd7263d, [0, 0.22, 0]);
    bake(fixed, new THREE.CylinderGeometry(3.1, 3.1, 0.14, 16), 0xffd23f, [0, 0.5, 0]);
    bake(fixed, new THREE.CylinderGeometry(0.45, 0.5, 4.2, 10), 0xf4f4f4, [0, 2.6, 0]);
    bake(fixed, new THREE.ConeGeometry(3.5, 1.4, 12), 0x2a9d8f, [0, 4.6, 0]);
    bake(fixed, new THREE.SphereGeometry(0.35, 8, 6), 0xffd23f, [0, 5.45, 0]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      bake(
        fixed,
        new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6),
        0xffffff,
        [Math.cos(a) * 2.9, 2.3, Math.sin(a) * 2.9],
      );
    }

    // Four horses on poles, spun by the rotating group below.
    const horseColors = [0xfafafa, 0xc9a66b, 0xfafafa, 0x9ecbff];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const cx = Math.cos(a) * 2.0;
      const cz = Math.sin(a) * 2.0;
      const yaw = -a - Math.PI / 2; // local +x runs along the tangent of the circle
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      const sx = Math.cos(a);
      const sz = Math.sin(a);
      const col = horseColors[i];
      bake(spin, new THREE.CylinderGeometry(0.05, 0.05, 1.1, 6), 0xc0c0c0, [cx, 0.85, cz]);
      bake(spin, new THREE.BoxGeometry(1.1, 0.5, 0.36), col, [cx, 1.35, cz], [0, yaw, 0]);
      bake(
        spin,
        new THREE.BoxGeometry(0.28, 0.55, 0.26),
        col,
        [cx + tx * 0.6, 1.7, cz + tz * 0.6],
        [0, yaw, 0],
      );
      bake(spin, new THREE.BoxGeometry(0.5, 0.1, 0.38), 0xd7263d, [cx, 1.65, cz], [0, yaw, 0]);
      for (const s1 of [1, -1]) {
        for (const s2 of [1, -1]) {
          bake(
            spin,
            new THREE.BoxGeometry(0.13, 0.75, 0.13),
            col,
            [cx + tx * 0.38 * s1 + sx * 0.12 * s2, 0.75, cz + tz * 0.38 * s1 + sz * 0.12 * s2],
          );
        }
      }
    }

    const fixedMesh = mergeMesh(fixed, 'carousel-fixed');
    if (fixedMesh) root.add(fixedMesh);
    const spinner = new THREE.Group();
    const spinMesh = mergeMesh(spin, 'carousel-horses');
    if (spinMesh) spinner.add(spinMesh);
    root.add(spinner);

    anims.push({
      sphere: sphereAt(x, oy + 2.5, z, 5),
      tick: (t) => {
        spinner.rotation.y = t * 0.22; // about one turn every 28 seconds
      },
    });
  };

  // ---- Kulfi cart with a slow idle bob ------------------------------------------------------
  const buildKulfi = (): void => {
    const [x, z] = KULFI_XZ;
    const { root, oy } = addProp(x, z);
    const cart: THREE.BufferGeometry[] = [];
    bake(cart, new THREE.BoxGeometry(2.2, 1.3, 1.4), 0xfff3e0, [0, 0.95, 0]);
    bake(cart, new THREE.BoxGeometry(2.26, 0.2, 1.46), 0xe63946, [0, 0.7, 0]);
    bake(cart, new THREE.BoxGeometry(0.08, 0.7, 1.2), 0xffd166, [1.15, 1.0, 0]);
    bake(cart, new THREE.BoxGeometry(0.1, 0.25, 1.0), 0xe63946, [1.17, 1.5, 0]);
    for (const wx of [-0.8, 0.8]) {
      for (const wz of [-0.78, 0.78]) {
        bake(cart, new THREE.CylinderGeometry(0.42, 0.42, 0.2, 12), 0x3d2b1f, [wx, 0.42, wz], [Math.PI / 2, 0, 0]);
      }
    }
    bake(cart, new THREE.BoxGeometry(2.6, 0.1, 2.0), 0xe63946, [0.1, 2.0, 0]);
    bake(cart, new THREE.BoxGeometry(0.4, 0.12, 2.02), 0xffffff, [-0.6, 2.01, 0]);
    bake(cart, new THREE.BoxGeometry(0.4, 0.12, 2.02), 0xffffff, [0.8, 2.01, 0]);
    for (const pz of [-0.9, 0.9]) {
      bake(cart, new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), 0xf4f4f4, [1.2, 1.1, pz]);
    }
    const cartMesh = mergeMesh(cart, 'kulfi-cart');
    if (cartMesh) root.add(cartMesh);

    // A kulfi on a stick above the canopy, turning and bobbing slowly.
    const kulfi = new THREE.Group();
    kulfi.position.set(0.3, 2.15, 0);
    root.add(kulfi);
    const kulfiParts: THREE.BufferGeometry[] = [];
    bake(kulfiParts, new THREE.ConeGeometry(0.26, 0.7, 8), 0xe9c46a, [0, 0.55, 0], [Math.PI, 0, 0]);
    bake(kulfiParts, new THREE.CylinderGeometry(0.03, 0.03, 0.35, 5), 0xc0c0c0, [0, 1.0, 0]);
    const kulfiMesh = mergeMesh(kulfiParts, 'kulfi-item');
    if (kulfiMesh) kulfi.add(kulfiMesh);

    anims.push({
      sphere: sphereAt(x, oy + 2.5, z, 3.5),
      tick: (t) => {
        kulfi.rotation.y = t * 0.8;
        kulfi.position.y = 2.15 + Math.sin(t * 2.2) * 0.06;
      },
    });
  };

  // ---- Pond with reeds and a duck that paddles in a loop -----------------------------------
  const buildPond = (): void => {
    const [x, z] = POND_XZ;
    const { root, oy } = addProp(x, z);
    const parts: THREE.BufferGeometry[] = [];
    bake(parts, new THREE.CylinderGeometry(3.5, 3.5, 0.08, 20), 0x4cc9f0, [0, 0.05, 0]);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      bake(
        parts,
        new THREE.SphereGeometry(0.36, 8, 6),
        i % 2 ? 0xb8b8b8 : 0x9e9e9e,
        [Math.cos(a) * 3.7, 0.05, Math.sin(a) * 3.7],
        [0, 0, 0],
        [1, 0.5, 1],
      );
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.3;
      const r = 3.0 + (i % 3) * 0.12;
      const h = 1.3 + (i % 4) * 0.25;
      bake(parts, new THREE.ConeGeometry(0.1, h, 5), 0x6a994e, [Math.cos(a) * r, h / 2, Math.sin(a) * r]);
      bake(
        parts,
        new THREE.CylinderGeometry(0.07, 0.07, 0.4, 6),
        0x7f5539,
        [Math.cos(a) * r, h - 0.1, Math.sin(a) * r],
      );
    }
    const pondMesh = mergeMesh(parts, 'pond');
    if (pondMesh) root.add(pondMesh);

    const duck = new THREE.Group();
    root.add(duck);
    const duckParts: THREE.BufferGeometry[] = [];
    bake(duckParts, new THREE.SphereGeometry(0.36, 10, 8), 0xffd60a, [0, 0.3, 0], [0, 0, 0], [1.3, 0.8, 1]);
    bake(duckParts, new THREE.SphereGeometry(0.22, 10, 8), 0xffd60a, [0.36, 0.62, 0]);
    bake(duckParts, new THREE.ConeGeometry(0.09, 0.24, 6), 0xff7f11, [0.6, 0.58, 0], [0, 0, -Math.PI / 2]);
    bake(duckParts, new THREE.ConeGeometry(0.1, 0.22, 5), 0xffd60a, [-0.38, 0.42, 0], [0, 0, Math.PI / 2]);
    const duckMesh = mergeMesh(duckParts, 'duck');
    if (duckMesh) duck.add(duckMesh);

    const loopRadius = 2.0;
    anims.push({
      sphere: sphereAt(x, oy + 1, z, 3.5),
      tick: (t) => {
        const a = t * 0.3; // one lap about every 21 seconds
        duck.position.set(
          Math.cos(a) * loopRadius,
          0.05 + Math.sin(t * 5) * 0.015,
          Math.sin(a) * loopRadius,
        );
        duck.rotation.y = -a - Math.PI / 2; // face along the loop
      },
    });
  };

  // ---- Kite high over the fair, swaying on its string ---------------------------------------
  const buildKite = (): void => {
    const [x, z] = KITE_XZ;
    const { root, oy } = addProp(x, z);
    const h = KITE_HEIGHT - oy;
    const fixed: THREE.BufferGeometry[] = [];
    bake(fixed, new THREE.CylinderGeometry(0.025, 0.025, h, 4), 0xffffff, [0, h / 2, 0]);
    bake(fixed, new THREE.CylinderGeometry(0.3, 0.3, 0.5, 8), 0x8d5524, [0, 0.25, 0]);
    const fixedMesh = mergeMesh(fixed, 'kite-string');
    if (fixedMesh) root.add(fixedMesh);

    const pivot = new THREE.Group();
    pivot.position.set(0, h, 0);
    root.add(pivot);
    const kiteParts: THREE.BufferGeometry[] = [];
    const shape = new THREE.Shape();
    shape.moveTo(0, 1.2);
    shape.lineTo(0.8, 0);
    shape.lineTo(0, -1.1);
    shape.lineTo(-0.8, 0);
    shape.closePath();
    bake(kiteParts, new THREE.ShapeGeometry(shape), 0xff595e, [0, 0, 0]);
    bake(kiteParts, new THREE.BoxGeometry(0.06, 2.3, 0.04), 0xffffff, [0, 0.05, 0.02]);
    bake(kiteParts, new THREE.BoxGeometry(1.6, 0.06, 0.04), 0xffffff, [0, 0.1, 0.02]);
    for (let i = 0; i < 3; i++) {
      bake(
        kiteParts,
        new THREE.BoxGeometry(0.14, 0.14, 0.02),
        i % 2 ? 0xffd166 : 0x2a9d8f,
        [0, -1.35 - i * 0.28, 0],
      );
    }
    const kiteMesh = mergeMesh(kiteParts, 'kite');
    if (kiteMesh) pivot.add(kiteMesh);

    anims.push({
      sphere: sphereAt(x, KITE_HEIGHT, z, 3.5),
      tick: (t) => {
        pivot.rotation.z = Math.sin(t * 0.9) * 0.1;
        pivot.rotation.y = Math.sin(t * 0.5) * 0.12;
      },
    });
  };

  // ---- Balloon and flag stall with bobbing balloons and waving flags -----------------------
  const buildBalloonStall = (): void => {
    const [x, z] = BALLOON_XZ;
    const { root, oy } = addProp(x, z);
    const fixed: THREE.BufferGeometry[] = [];
    bake(fixed, new THREE.BoxGeometry(3.0, 1.2, 1.4), 0xfb8500, [0, 0.6, 0]);
    bake(fixed, new THREE.BoxGeometry(3.1, 0.1, 1.5), 0xffffff, [0, 1.25, 0]);
    bake(fixed, new THREE.BoxGeometry(3.4, 0.12, 2.0), 0x219ebc, [0, 2.5, -0.2]);
    for (const sx of [-0.9, 0.9]) {
      bake(fixed, new THREE.BoxGeometry(0.45, 0.14, 2.02), 0xffffff, [sx, 2.51, -0.2]);
    }
    for (const px of [-1.5, 1.5]) {
      bake(fixed, new THREE.CylinderGeometry(0.07, 0.07, 1.3, 6), 0x5c4033, [px, 1.9, -0.75]);
    }
    const flagPoles: Array<[number, number]> = [
      [-1.0, 0xe63946],
      [0.1, 0x2a9d8f],
      [1.2, 0xffd166],
    ];
    const flagGeo = new THREE.BoxGeometry(0.7, 0.42, 0.03).translate(0.35, 0, 0);
    geometries.push(flagGeo);
    const flags: Array<{ pivot: THREE.Group; phase: number }> = [];
    flagPoles.forEach(([px, col], i) => {
      bake(fixed, new THREE.CylinderGeometry(0.04, 0.04, 0.7, 5), 0x5c4033, [px, 1.6, -0.45]);
      const pivot = new THREE.Group();
      pivot.position.set(px, 1.95, -0.45);
      root.add(pivot);
      const flag = new THREE.Mesh(flagGeo, solidMat(col, 0.7));
      pivot.add(flag);
      flags.push({ pivot, phase: i * 1.7 });
    });
    const fixedMesh = mergeMesh(fixed, 'balloon-stall');
    if (fixedMesh) root.add(fixedMesh);

    // Balloons float in front of the counter; each one has its own gentle bob.
    const balloonGeo = new THREE.SphereGeometry(0.36, 12, 9);
    const knotGeo = new THREE.ConeGeometry(0.06, 0.14, 5);
    geometries.push(balloonGeo, knotGeo);
    const balloonSpecs: Array<{ x: number; y: number; col: number }> = [
      { x: -1.2, y: 2.0, col: 0xe63946 },
      { x: -0.6, y: 2.15, col: 0xffd166 },
      { x: 0, y: 1.95, col: 0x2a9d8f },
      { x: 0.6, y: 2.2, col: 0x9b5de5 },
      { x: 1.2, y: 2.0, col: 0xff7f11 },
    ];
    const balloons = balloonSpecs.map((spec, i) => {
      const g = new THREE.Group();
      g.position.set(spec.x, spec.y, 1.2);
      const mat = solidMat(spec.col, 0.4);
      const ball = new THREE.Mesh(balloonGeo, mat);
      ball.scale.set(1, 1.15, 1);
      const knot = new THREE.Mesh(knotGeo, mat);
      knot.position.set(0, -0.46, 0);
      knot.rotation.set(Math.PI, 0, 0);
      g.add(ball, knot);
      root.add(g);
      return { group: g, base: spec.y, phase: i * 1.3 };
    });

    anims.push({
      sphere: sphereAt(x, oy + 2, z, 4.5),
      tick: (t) => {
        for (const b of balloons) {
          b.group.position.y = b.base + Math.sin(t * 1.4 + b.phase) * 0.08;
          b.group.rotation.z = Math.sin(t * 1.1 + b.phase) * 0.06;
        }
        for (const f of flags) {
          f.pivot.rotation.y = Math.sin(t * 2.6 + f.phase) * 0.35;
        }
      },
    });
  };

  // ---- Picnic mat with a basket and two seated cartoon figures ------------------------------
  const buildPicnic = (): void => {
    const [x, z] = PICNIC_XZ;
    const { root } = addProp(x, z);
    const parts: THREE.BufferGeometry[] = [];
    bake(parts, new THREE.BoxGeometry(2.6, 0.05, 2.0), 0xf4f4f4, [0, 0.03, 0]);
    for (const sz of [-0.6, 0.6]) {
      bake(parts, new THREE.BoxGeometry(2.62, 0.06, 0.3), 0xe63946, [0, 0.035, sz]);
    }
    bake(parts, new THREE.BoxGeometry(0.9, 0.5, 0.6), 0x8d5524, [0.6, 0.3, 0.3]);
    bake(parts, new THREE.BoxGeometry(0.96, 0.06, 0.66), 0xc68642, [0.6, 0.57, 0.3]);

    const figure = (fx: number, fz: number, shirt: number): void => {
      bake(parts, new THREE.CylinderGeometry(0.22, 0.24, 0.5, 8), shirt, [fx, 0.3, fz]);
      bake(parts, new THREE.BoxGeometry(0.55, 0.16, 0.26), 0x3d405b, [fx + 0.25, 0.13, fz]);
      bake(parts, new THREE.SphereGeometry(0.2, 10, 8), 0xf4c28f, [fx, 0.7, fz]);
      bake(parts, new THREE.SphereGeometry(0.21, 10, 6), 0x3d2b1f, [fx, 0.82, fz], [0, 0, 0], [1, 0.5, 1]);
    };
    figure(-0.7, -0.45, 0x2a9d8f);
    figure(-0.7, 0.45, 0xe76f51);

    const mesh = mergeMesh(parts, 'picnic');
    if (mesh) root.add(mesh);
  };

  buildCarousel();
  buildKulfi();
  buildPond();
  buildKite();
  buildBalloonStall();
  buildPicnic();

  const extras = createFairExtras();
  group.add(extras.group);

  const projView = new THREE.Matrix4();
  const frustum = new THREE.Frustum();

  return {
    group,
    update(elapsed, camera) {
      // Only the props in view are animated; every animation is a pure function of time,
      // so a prop that comes back into view is already in the right pose.
      projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projView);
      for (const a of anims) {
        if (frustum.intersectsSphere(a.sphere)) a.tick(elapsed);
      }
      extras.update(elapsed, camera);
    },
    dispose() {
      extras.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      geometries.length = 0;
      materials.length = 0;
      anims.length = 0;
      group.clear();
    },
  };
}
