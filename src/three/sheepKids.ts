import * as THREE from 'three';
import { groundHeightAt } from '../game/terrain';

/*
 * Cartoon sheep grazing in an open field, with three small low-poly kids playing nearby.
 * Built in code (no model files) in the same chunky, flat-shaded style as the birds.
 * Sheep graze with a slow head dip. Kids: one hops on the spot, one runs a loop, one bounces
 * in a small circle. Each kid stays within about 2.5 units of its home point.
 */

export interface SheepKidsController {
  group: THREE.Group;
  update: (elapsed: number) => void;
}

interface SheepRig {
  root: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Group;
  phase: number;
}

interface KidRig {
  root: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  hx: number;
  hz: number;
  mode: 'hop' | 'run' | 'bounce';
  radius: number;
  speed: number;
  phase: number;
}

// Sheep homes: open ground in the field, spaced so the grazing heads never touch.
const SHEEP_HOMES: Array<[number, number, number]> = [
  [46, 40, 0.6],
  [51, 46, -0.9],
  [47, 49, 2.1],
];

// Kid homes: a little inside the field. Each kid's path stays within about 2.5 of its home.
const KID_HOMES: Array<{ x: number; z: number; mode: 'hop' | 'run' | 'bounce'; radius: number; speed: number; phase: number; shirt: string }> = [
  { x: 50, z: 41, mode: 'hop', radius: 1.2, speed: 1.1, phase: 0.0, shirt: '#E63946' },
  { x: 45, z: 44, mode: 'run', radius: 2.0, speed: 0.9, phase: 1.8, shirt: '#2A9D8F' },
  { x: 51.5, z: 49.5, mode: 'bounce', radius: 1.0, speed: 1.3, phase: 3.1, shirt: '#F4A261' },
];

function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function createSheep(
  x: number,
  z: number,
  yaw: number,
  mats: { wool: THREE.Material; face: THREE.Material; leg: THREE.Material },
  wool: THREE.BufferGeometry,
  eye: THREE.BufferGeometry,
): SheepRig {
  const root = new THREE.Group();
  root.position.set(x, groundHeightAt(x, z), z);
  root.rotation.y = yaw;

  // Fluffy body: a squashed icosahedron, flat shaded so the facets read as wool.
  const body = new THREE.Mesh(wool, mats.wool);
  body.scale.set(1.0, 0.78, 0.82);
  body.position.set(0, 0.88, 0);
  root.add(body);

  // Four stubby legs.
  const legGeo = new THREE.BoxGeometry(0.18, 0.62, 0.18);
  for (const [lx, lz] of [
    [-0.42, -0.36],
    [0.42, -0.36],
    [-0.42, 0.36],
    [0.42, 0.36],
  ]) {
    const leg = new THREE.Mesh(legGeo, mats.leg);
    leg.position.set(lx, 0.31, lz);
    root.add(leg);
  }

  // Head on a neck pivot so it can dip to graze.
  const head = new THREE.Group();
  head.position.set(0, 1.25, 0.92);
  root.add(head);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.48), mats.face);
  face.position.set(0, -0.12, 0.22);
  head.add(face);
  const earL = box(0.12, 0.1, 0.2, mats.face, -0.28, -0.05, 0.2);
  const earR = box(0.12, 0.1, 0.2, mats.face, 0.28, -0.05, 0.2);
  head.add(earL, earR);
  for (const ex of [-0.12, 0.12]) {
    const e = new THREE.Mesh(eye, mats.leg);
    e.position.set(ex, -0.02, 0.48);
    head.add(e);
  }

  return { root, body, head, phase: yaw * 1.7 };
}

function createKid(
  home: (typeof KID_HOMES)[number],
  shirtMat: THREE.Material,
  skin: THREE.Material,
  trousers: THREE.Material,
  hair: THREE.Material,
): KidRig {
  const root = new THREE.Group();
  root.scale.setScalar(0.92);

  // Torso.
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.52, 6), shirtMat);
  torso.position.set(0, 0.86, 0);
  root.add(torso);

  // Head with a hair cap.
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), skin);
  head.position.set(0, 1.3, 0);
  root.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.205, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2), hair);
  cap.position.set(0, 1.31, 0);
  root.add(cap);

  // Arms and legs hang from pivots at the shoulders and hips, so they can swing.
  const armGeo = new THREE.BoxGeometry(0.12, 0.46, 0.12);
  const armL = new THREE.Group();
  armL.position.set(-0.3, 1.1, 0);
  const armLMesh = new THREE.Mesh(armGeo, shirtMat);
  armLMesh.position.set(0, -0.22, 0);
  armL.add(armLMesh);
  root.add(armL);
  const armR = new THREE.Group();
  armR.position.set(0.3, 1.1, 0);
  const armRMesh = new THREE.Mesh(armGeo, shirtMat);
  armRMesh.position.set(0, -0.22, 0);
  armR.add(armRMesh);
  root.add(armR);

  const legGeo = new THREE.BoxGeometry(0.16, 0.5, 0.16);
  const legL = new THREE.Group();
  legL.position.set(-0.12, 0.6, 0);
  const legLMesh = new THREE.Mesh(legGeo, trousers);
  legLMesh.position.set(0, -0.25, 0);
  legL.add(legLMesh);
  root.add(legL);
  const legR = new THREE.Group();
  legR.position.set(0.12, 0.6, 0);
  const legRMesh = new THREE.Mesh(legGeo, trousers);
  legRMesh.position.set(0, -0.25, 0);
  legR.add(legRMesh);
  root.add(legR);

  return {
    root,
    legL,
    legR,
    armL,
    armR,
    hx: home.x,
    hz: home.z,
    mode: home.mode,
    radius: home.radius,
    speed: home.speed,
    phase: home.phase,
  };
}

export function createSheepAndKids(): SheepKidsController {
  const group = new THREE.Group();

  const woolMat = new THREE.MeshStandardMaterial({ color: '#F6F3EC', flatShading: true, roughness: 0.95 });
  const faceMat = new THREE.MeshStandardMaterial({ color: '#4A4039', flatShading: true, roughness: 0.9 });
  const legMat = new THREE.MeshStandardMaterial({ color: '#2B2622', flatShading: true, roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#F2C9A0', flatShading: true, roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#3B2A1E', flatShading: true, roughness: 0.9 });
  const trouserMat = new THREE.MeshStandardMaterial({ color: '#3D5A80', flatShading: true, roughness: 0.9 });

  const woolGeo = new THREE.IcosahedronGeometry(0.78, 1);
  const eyeGeo = new THREE.SphereGeometry(0.05, 5, 4);

  const sheep: SheepRig[] = [];
  for (const [x, z, yaw] of SHEEP_HOMES) {
    const s = createSheep(x, z, yaw, { wool: woolMat, face: faceMat, leg: legMat }, woolGeo, eyeGeo);
    sheep.push(s);
    group.add(s.root);
  }

  const kids: KidRig[] = [];
  for (const home of KID_HOMES) {
    const shirt = new THREE.MeshStandardMaterial({ color: home.shirt, flatShading: true, roughness: 0.85 });
    const k = createKid(home, shirt, skinMat, trouserMat, hairMat);
    kids.push(k);
    group.add(k.root);
  }

  return {
    group,
    update: (elapsed: number) => {
      for (const s of sheep) {
        // Slow grazing dip, with a small head turn now and then.
        const t = elapsed + s.phase;
        s.head.rotation.x = 0.55 + 0.28 * Math.sin(t * 0.7);
        s.head.rotation.y = 0.18 * Math.sin(t * 0.33);
        s.body.position.y = 0.88 + 0.012 * Math.sin(t * 1.4);
      }

      for (const k of kids) {
        const t = elapsed * k.speed + k.phase;
        let x = k.hx;
        let z = k.hz;
        let y = 0;
        let heading = 0;
        let legSwing = 0;
        let armSwing = 0;

        if (k.mode === 'hop') {
          // Hops on the spot and moves in a small loop.
          x += Math.cos(t) * k.radius;
          z += Math.sin(t) * k.radius;
          y = Math.abs(Math.sin(t * 2.6)) * 0.22;
          heading = Math.atan2(-Math.sin(t), Math.cos(t));
          armSwing = Math.sin(t * 2.6) * 0.9;
          legSwing = Math.sin(t * 2.6) * 0.25;
        } else if (k.mode === 'run') {
          // Runs a loop, legs and arms pumping in step with the stride.
          const w = t * 1.6;
          x += Math.cos(w) * k.radius;
          z += Math.sin(w) * k.radius;
          heading = Math.atan2(-Math.sin(w), Math.cos(w));
          legSwing = Math.sin(w * 2.0) * 0.6;
          armSwing = -legSwing * 0.8;
          y = Math.abs(Math.sin(w * 2.0)) * 0.08;
        } else {
          // Bounces in a small circle, arms up and down.
          const w = t * 1.2;
          x += Math.cos(w) * k.radius;
          z += Math.sin(w) * k.radius;
          heading = Math.atan2(-Math.sin(w), Math.cos(w));
          y = Math.abs(Math.sin(w * 3.0)) * 0.3;
          armSwing = Math.sin(w * 3.0) * 1.1;
          legSwing = Math.sin(w * 3.0) * 0.15;
        }

        k.root.position.set(x, groundHeightAt(x, z) + y, z);
        k.root.rotation.y = heading;
        k.legL.rotation.x = legSwing;
        k.legR.rotation.x = -legSwing;
        k.armL.rotation.x = -armSwing;
        k.armR.rotation.x = armSwing;
      }
    },
  };
}
