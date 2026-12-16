import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeightAt } from '../game/terrain';

// Cartoon Indian circus big top (pandal), built in code.
// Flat-shaded, bright palette, chunky shapes: the same look as the stalls, trees and wheel.
// The entrance faces +Z, which is the way the opening view looks.

export interface CircusPandalController {
  group: THREE.Group;
  dispose: () => void;
}

// Open ground on the island, away from the track start, the Ferris wheel, the stalls and the trees.
const CENTER_X = -10;
const CENTER_Z = -26;

const RADIUS = 9; // big top radius at ground level
const WALL_TOP = 2.9; // height of the straight striped wall
const PEAK_Y = 10; // tip of the big top above the ground disk
const SCALLOP_COUNT = 16; // scallops around the wall and roof join
const SCALLOP_DEPTH = 0.5;
const SEGMENTS = 64;
const CONE_ROWS = 12;

const RED = '#E63946';
const YELLOW = '#FFD166';
const BLUE = '#118AB2';
const CREAM = '#FFF8E7';
const GREEN = '#06D6A0';
const ORANGE = '#FF8C42';
const WOOD = '#7E4E2B';
const SAND = '#EED297';
const BAG_A = '#F2E8CF';
const BAG_B = '#E4D8B8';
const NAVY = '#22304A';

const STRIPE_COLORS = [RED, YELLOW, BLUE, CREAM];
const FLAG_COLORS = [RED, YELLOW, BLUE, GREEN, ORANGE];

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

// Striped canvas texture: 16 vertical stripes (red, yellow, blue, cream), with thin darker seams.
function createStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const stripes = 16;
  const w = canvas.width / stripes;
  if (ctx) {
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = STRIPE_COLORS[i % STRIPE_COLORS.length];
      ctx.fillRect(i * w, 0, w, canvas.height);
    }
    ctx.fillStyle = 'rgba(60, 30, 20, 0.22)';
    for (let i = 0; i < stripes; i++) {
      ctx.fillRect(i * w, 0, 3, canvas.height);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Wall plus scalloped cone in one surface. u runs around the tent, so the stripes run top to bottom.
function buildBigTopGeometry(): THREE.BufferGeometry {
  const rows = CONE_ROWS + 2;
  const grid: THREE.Vector3[][] = [];
  for (let j = 0; j < rows; j++) {
    const row: THREE.Vector3[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const wallY = WALL_TOP - SCALLOP_DEPTH * (0.5 - 0.5 * Math.cos(SCALLOP_COUNT * a));
      let r: number;
      let y: number;
      if (j === 0) {
        r = RADIUS;
        y = 0;
      } else if (j === 1) {
        r = RADIUS;
        y = wallY;
      } else {
        const t = (j - 1) / CONE_ROWS;
        r = RADIUS * Math.pow(1 - t, 1.15);
        y = wallY + t * (PEAK_Y - wallY);
      }
      row.push(new THREE.Vector3(r * c, y, r * s));
    }
    grid.push(row);
  }

  const pos: number[] = [];
  const uv: number[] = [];
  const push = (v: THREE.Vector3, u: number, w: number) => {
    pos.push(v.x, v.y, v.z);
    uv.push(u, w);
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < SEGMENTS; i++) {
      const a = grid[j][i];
      const b = grid[j][i + 1];
      const c = grid[j + 1][i];
      const d = grid[j + 1][i + 1];
      const ua = i / SEGMENTS;
      const ub = (i + 1) / SEGMENTS;
      const va = j / (rows - 1);
      const vb = (j + 1) / (rows - 1);
      push(a, ua, va);
      push(c, ua, vb);
      push(b, ub, va);
      push(b, ub, va);
      push(c, ua, vb);
      push(d, ub, vb);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

// Makes sure a geometry has the same attributes as all the others, so they can be merged.
function normalise(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  return g;
}

// Moves a shape into place, then paints every vertex one colour (vertex colours, one material for the whole set).
function bake(geo: THREE.BufferGeometry, color: string, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = normalise(geo);
  g.applyMatrix4(m);
  const count = g.attributes.position.count;
  const c = new THREE.Color(color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function at(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
}

// A thin cylinder between two points (guy lines, bunting strings, poles).
function segment(a: THREE.Vector3, b: THREE.Vector3, radius: number, color: string): THREE.BufferGeometry {
  _dir.subVectors(b, a);
  const len = _dir.length();
  _dir.normalize();
  _mid.addVectors(a, b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, _dir);
  const m = new THREE.Matrix4().compose(_mid, q, new THREE.Vector3(1, 1, 1));
  const geo = new THREE.CylinderGeometry(radius, radius, len, 5, 1);
  return bake(geo, color, m);
}

// Ring-shaped arch outline (posts plus a round top), used for the frame and the doorway.
function archPath(p: THREE.Path, halfWidth: number, postTop: number): void {
  p.moveTo(-halfWidth, 0);
  p.lineTo(-halfWidth, postTop);
  p.absarc(0, postTop, halfWidth, Math.PI, 0, true);
  p.lineTo(halfWidth, 0);
  p.lineTo(-halfWidth, 0);
}

function flagTriangle(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, color: string): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z], 3)
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
  geo.computeVertexNormals();
  return bake(geo, color, new THREE.Matrix4());
}

// Bunting from the peak to a pole: a sagging string with little triangle flags hanging from it.
function addBunting(
  from: THREE.Vector3,
  to: THREE.Vector3,
  sag: number,
  flagCount: number,
  stringIndex: number,
  details: THREE.BufferGeometry[],
  flags: THREE.BufferGeometry[]
): void {
  const pointAt = (t: number): THREE.Vector3 => {
    const p = new THREE.Vector3().lerpVectors(from, to, t);
    p.y -= sag * 4 * t * (1 - t);
    return p;
  };
  const steps = 10;
  for (let k = 0; k < steps; k++) {
    details.push(segment(pointAt(k / steps), pointAt((k + 1) / steps), 0.035, WOOD));
  }
  for (let k = 0; k < flagCount; k++) {
    const t0 = (k + 0.1) / flagCount;
    const t1 = t0 + 0.6 / flagCount;
    const p0 = pointAt(t0);
    const p1 = pointAt(t1);
    const p2 = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    p2.y -= 0.6;
    flags.push(flagTriangle(p0, p1, p2, FLAG_COLORS[(k + stringIndex) % FLAG_COLORS.length]));
  }
}

function buildCircusPandal(): THREE.Group {
  const details: THREE.BufferGeometry[] = [];
  const flags: THREE.BufferGeometry[] = [];

  // Sandy ground disk under the tent.
  const diskGeo = new THREE.CircleGeometry(RADIUS + 1.6, 48);
  details.push(bake(diskGeo, SAND, at(0, 0.03, 0, -Math.PI / 2)));

  // Central mast with a golden tip and a small pennant.
  const mastGeo = new THREE.CylinderGeometry(0.16, 0.16, 3.8, 6);
  details.push(bake(mastGeo, CREAM, at(0, PEAK_Y + 1.7, 0)));
  details.push(bake(new THREE.SphereGeometry(0.42, 10, 8), YELLOW, at(0, PEAK_Y + 3.65, 0)));
  const pennantTop = new THREE.Vector3(0, PEAK_Y + 3.3, 0);
  flags.push(
    flagTriangle(
      pennantTop,
      new THREE.Vector3(0, PEAK_Y + 3.3 - 0.5, 0.0),
      new THREE.Vector3(1.1, PEAK_Y + 3.05, 0),
      RED
    )
  );
  // Little red cap on the peak.
  details.push(bake(new THREE.ConeGeometry(0.9, 0.8, 16), RED, at(0, PEAK_Y - 0.35, 0)));

  // Guy lines and stakes (kept off the front, where the entrance is).
  const guyRadius = 13.5;
  for (let k = 0; k < 8; k++) {
    const phi = (k * Math.PI) / 4;
    const diff = Math.abs(Math.atan2(Math.sin(phi - Math.PI / 2), Math.cos(phi - Math.PI / 2)));
    if (diff < 0.6) continue;
    const gx = guyRadius * Math.cos(phi);
    const gz = guyRadius * Math.sin(phi);
    details.push(
      segment(new THREE.Vector3(0, PEAK_Y - 0.7, 0), new THREE.Vector3(gx, 0.9, gz), 0.04, WOOD)
    );
    details.push(bake(new THREE.CylinderGeometry(0.1, 0.12, 0.9, 5), WOOD, at(gx, 0.45, gz)));
  }

  // Bunting: four strings from the peak to poles around the front.
  const poleRadius = 15;
  const poleHeight = 4.8;
  const poleAngles = [Math.PI / 2 - 1.2, Math.PI / 2 + 1.2, Math.PI / 2 - 2.6, Math.PI / 2 + 2.6];
  const peakPoint = new THREE.Vector3(0, PEAK_Y - 0.5, 0);
  poleAngles.forEach((phi, idx) => {
    const px = poleRadius * Math.cos(phi);
    const pz = poleRadius * Math.sin(phi);
    details.push(
      segment(new THREE.Vector3(px, 0, pz), new THREE.Vector3(px, poleHeight, pz), 0.09, CREAM)
    );
    addBunting(
      peakPoint,
      new THREE.Vector3(px, poleHeight, pz),
      1.1,
      14,
      idx,
      details,
      flags
    );
  });

  // Sandbag stacks around the base (gap at the entrance and the ticket booth).
  const boothAngle = Math.atan2(8.6, -5);
  const bagRing = RADIUS + 0.7;
  const bagCount = 30;
  for (let k = 0; k < bagCount; k++) {
    const phi = (k / bagCount) * Math.PI * 2;
    const frontDiff = Math.abs(Math.atan2(Math.sin(phi - Math.PI / 2), Math.cos(phi - Math.PI / 2)));
    const boothDiff = Math.abs(Math.atan2(Math.sin(phi - boothAngle), Math.cos(phi - boothAngle)));
    if (frontDiff < 0.55 || boothDiff < 0.35) continue;
    const bx = bagRing * Math.cos(phi);
    const bz = bagRing * Math.sin(phi);
    const rot = -phi - Math.PI / 2;
    const color = k % 2 === 0 ? BAG_A : BAG_B;
    details.push(
      bake(new THREE.SphereGeometry(0.5, 8, 6), color, at(bx, 0.22, bz, 0, rot, 0, 1.5, 0.55, 0.8))
    );
    if (k % 3 === 0) {
      details.push(
        bake(new THREE.SphereGeometry(0.5, 8, 6), color, at(bx * 0.99, 0.5, bz * 0.99, 0, rot, 0, 1.5, 0.55, 0.8))
      );
    }
  }

  // Entrance arch: yellow frame, navy doorway, bulbs along the top, a red sign.
  const frontZ = RADIUS - 0.3;
  const frameShape = new THREE.Shape();
  archPath(frameShape, 2.3, 2.2);
  const hole = new THREE.Path();
  archPath(hole, 1.45, 1.9);
  frameShape.holes.push(hole);
  const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
    depth: 0.9,
    bevelEnabled: false,
    curveSegments: 16,
  });
  details.push(bake(frameGeo, YELLOW, at(0, 0, frontZ)));

  const doorShape = new THREE.Shape();
  archPath(doorShape, 1.45, 1.9);
  details.push(bake(new THREE.ShapeGeometry(doorShape, 16), NAVY, at(0, 0, RADIUS + 0.2)));

  for (let k = 0; k <= 8; k++) {
    const alpha = Math.PI - (k * Math.PI) / 8;
    const bulbX = 2.3 * Math.cos(alpha);
    const bulbY = 2.2 + 2.3 * Math.sin(alpha);
    details.push(
      bake(
        new THREE.SphereGeometry(0.14, 6, 4),
        k % 2 === 0 ? RED : CREAM,
        at(bulbX, bulbY, RADIUS + 0.66)
      )
    );
  }
  details.push(bake(new THREE.BoxGeometry(3.0, 0.6, 0.5), RED, at(0, 4.85, RADIUS + 0.2)));

  // Small ticket booth beside the entrance.
  const boothX = -5;
  const boothZ = 8.6;
  details.push(bake(new THREE.BoxGeometry(1.8, 2.3, 1.6), BLUE, at(boothX, 1.15, boothZ)));
  details.push(
    bake(new THREE.ConeGeometry(1.45, 0.9, 4), RED, at(boothX, 2.75, boothZ, 0, Math.PI / 4, 0))
  );
  details.push(bake(new THREE.BoxGeometry(1.0, 0.8, 0.06), CREAM, at(boothX, 1.5, boothZ + 0.83)));
  details.push(bake(new THREE.BoxGeometry(1.9, 0.12, 0.35), YELLOW, at(boothX, 1.0, boothZ + 1.0)));
  details.push(bake(new THREE.BoxGeometry(1.6, 0.35, 0.05), YELLOW, at(boothX, 2.2, boothZ + 0.83)));

  // Stripe materials: the striped surface uses the canvas texture, everything else uses vertex colours.
  const stripeTex = createStripeTexture();
  const bigTopGeo = buildBigTopGeometry();
  const detailGeo = mergeGeometries(details, false);
  const flagGeo = mergeGeometries(flags, false);
  if (!detailGeo || !flagGeo) {
    throw new Error('Circus pandal geometry could not be merged');
  }
  details.forEach((g) => g.dispose());
  flags.forEach((g) => g.dispose());

  const bigTopMat = new THREE.MeshStandardMaterial({
    map: stripeTex,
    roughness: 0.62,
    metalness: 0,
    flatShading: true,
  });
  const detailMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0,
    flatShading: true,
  });
  const flagMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  const bigTop = new THREE.Mesh(bigTopGeo, bigTopMat);
  bigTop.castShadow = true;
  bigTop.receiveShadow = true;
  group.add(bigTop);

  const detailMesh = new THREE.Mesh(detailGeo, detailMat);
  detailMesh.castShadow = true;
  detailMesh.receiveShadow = true;
  group.add(detailMesh);

  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.castShadow = false;
  flagMesh.receiveShadow = false;
  group.add(flagMesh);

  // Sit the whole pandal on the highest point under its footprint, so the ground disk covers the grass.
  let baseY = groundHeightAt(CENTER_X, CENTER_Z);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const h = groundHeightAt(CENTER_X + Math.cos(a) * (RADIUS + 1.5), CENTER_Z + Math.sin(a) * (RADIUS + 1.5));
    baseY = Math.max(baseY, h);
  }
  group.position.set(CENTER_X, baseY + 0.05, CENTER_Z);

  group.userData.disposeTextures = () => stripeTex.dispose();
  group.userData.materials = [bigTopMat, detailMat, flagMat];
  group.userData.geometries = [bigTopGeo, detailGeo, flagGeo];
  return group;
}

export function createCircusPandal(): CircusPandalController {
  const group = buildCircusPandal();
  return {
    group,
    dispose: () => {
      group.removeFromParent();
      const textureDispose = group.userData.disposeTextures as (() => void) | undefined;
      textureDispose?.();
      (group.userData.materials as THREE.Material[] | undefined)?.forEach((m) => m.dispose());
      (group.userData.geometries as THREE.BufferGeometry[] | undefined)?.forEach((g) => g.dispose());
    },
  };
}
