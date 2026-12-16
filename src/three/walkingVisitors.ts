import * as THREE from 'three';
import { groundHeightAt } from '../game/terrain';

/*
 * Three cartoon visitors walking up and down the sandy east path (the path from the station
 * area out to the stalls). Built in code (no model files), flat-shaded like the other cartoon folk.
 * Clothes follow the day's weather: on a sunny day they wear light summer shirts, shorts and a
 * straw hat; on a rain day they wear a bright raincoat with a hood and carry an open umbrella.
 * The weather is read from the existing weather state; nothing here adds a toggle.
 */

export interface WalkingVisitors {
  group: THREE.Group;
  update: (dt: number, elapsed: number, rainDay: boolean) => void;
  dispose: () => void;
}

// The east path segment in fairgroundWorld.ts: from (0, 5) to (16, 4), with the same sideways bulge.
const PATH_X1 = 0;
const PATH_Z1 = 5;
const PATH_X2 = 16;
const PATH_Z2 = 4;
const PATH_BULGE = 1.4;
// Walk between these path fractions so the visitors stay clear of the stalls at each end.
const T_MIN = 0.18;
const T_MAX = 0.72;

const SKIN = '#F2C4A0';
const HAIR = '#5A3B25';
const SUMMER_LEGS = '#F0C49B';
const STRAW = '#E8C27A';

interface Visitor {
  root: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legMat: THREE.MeshLambertMaterial;
  rainLegColor: string;
  rainParts: THREE.Object3D[];
  sunParts: THREE.Object3D[];
  t: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

interface VisitorSpec {
  t: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  shirt: string;
  coat: string;
  umbrella: string;
  trousers: string;
}

const SPECS: VisitorSpec[] = [
  { t: 0.22, dir: 1, speed: 0.062, phase: 0.0, shirt: '#FFD6E0', coat: '#F4C430', umbrella: '#E63946', trousers: '#2E4A7A' },
  { t: 0.5, dir: -1, speed: 0.055, phase: 2.1, shirt: '#BDE7FF', coat: '#E63946', umbrella: '#2A9D8F', trousers: '#4A3B6B' },
  { t: 0.66, dir: 1, speed: 0.07, phase: 4.0, shirt: '#FFF1B8', coat: '#2A6FDB', umbrella: '#F4A261', trousers: '#3E5C3A' },
];

/** Path point (x, z) for a fraction t in [0, 1] along the east path. */
function pathPoint(t: number): { x: number; z: number; dx: number; dz: number } {
  const x = PATH_X1 + (PATH_X2 - PATH_X1) * t + Math.sin(t * Math.PI) * PATH_BULGE;
  const z = PATH_Z1 + (PATH_Z2 - PATH_Z1) * t;
  const dx = (PATH_X2 - PATH_X1) + Math.cos(t * Math.PI) * PATH_BULGE * Math.PI;
  const dz = PATH_Z2 - PATH_Z1;
  return { x, z, dx, dz };
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export function createWalkingVisitors(): WalkingVisitors {
  const group = new THREE.Group();
  group.name = 'walking-visitors';
  const disposables: Array<{ dispose: () => void }> = [];

  // Shared shapes for all visitors (cheap on phones).
  const legGeo = new THREE.BoxGeometry(0.16, 0.6, 0.16);
  const torsoGeo = new THREE.BoxGeometry(0.45, 0.6, 0.28);
  const coatGeo = new THREE.BoxGeometry(0.5, 0.62, 0.36);
  const armGeo = new THREE.BoxGeometry(0.14, 0.55, 0.14);
  const headGeo = new THREE.SphereGeometry(0.19, 12, 9);
  const hairGeo = new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const hoodGeo = new THREE.SphereGeometry(0.24, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  const brimGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.03, 14);
  const crownGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.14, 12);
  const stickGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.25, 6);
  const canopyGeo = new THREE.SphereGeometry(0.62, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  disposables.push(
    legGeo, torsoGeo, coatGeo, armGeo, headGeo, hairGeo, hoodGeo, brimGeo, crownGeo, stickGeo, canopyGeo
  );

  const skinMat = new THREE.MeshLambertMaterial({ color: SKIN, flatShading: true });
  const hairMat = new THREE.MeshLambertMaterial({ color: HAIR, flatShading: true });
  const strawMat = new THREE.MeshLambertMaterial({ color: STRAW, flatShading: true });
  const stickMat = new THREE.MeshLambertMaterial({ color: '#8A5A2B', flatShading: true });
  disposables.push(skinMat, hairMat, strawMat, stickMat);

  const visitors: Visitor[] = [];
  for (const spec of SPECS) {
    const shirtMat = new THREE.MeshLambertMaterial({ color: spec.shirt, flatShading: true });
    const coatMat = new THREE.MeshLambertMaterial({ color: spec.coat, flatShading: true });
    // Legs: bare summer legs on sunny days, trousers of the visitor's own colour on rain days.
    const legMat = new THREE.MeshLambertMaterial({ color: SUMMER_LEGS, flatShading: true });
    const umbMat = new THREE.MeshLambertMaterial({ color: spec.umbrella, flatShading: true, side: THREE.DoubleSide });
    disposables.push(shirtMat, coatMat, legMat, umbMat);

    const root = new THREE.Group();

    const legL = new THREE.Group();
    legL.position.set(-0.11, 0.6, 0);
    legL.add(mesh(legGeo, legMat, 0, -0.3, 0));
    const legR = new THREE.Group();
    legR.position.set(0.11, 0.6, 0);
    legR.add(mesh(legGeo, legMat, 0, -0.3, 0));
    root.add(legL, legR);

    const torso = mesh(torsoGeo, shirtMat, 0, 0.9, 0);
    root.add(torso);

    // Rain: a raincoat over the shirt, with a hood.
    const coat = mesh(coatGeo, coatMat, 0, 0.9, 0);
    const hood = mesh(hoodGeo, coatMat, 0, 1.36, -0.02);
    root.add(coat, hood);

    const head = mesh(headGeo, skinMat, 0, 1.36, 0);
    const hair = mesh(hairGeo, hairMat, 0, 1.4, 0);
    root.add(head, hair);

    // Sun: a straw hat sits above the head.
    const brim = mesh(brimGeo, strawMat, 0, 1.56, 0);
    const crown = mesh(crownGeo, strawMat, 0, 1.63, 0);
    root.add(brim, crown);

    const armL = new THREE.Group();
    armL.position.set(-0.33, 1.15, 0);
    armL.add(mesh(armGeo, shirtMat, 0, -0.27, 0));
    const armR = new THREE.Group();
    armR.position.set(0.33, 1.15, 0);
    armR.add(mesh(armGeo, shirtMat, 0, -0.27, 0));
    root.add(armL, armR);

    // Rain: umbrella held in the right hand, open above the head.
    const stick = mesh(stickGeo, stickMat, 0.36, 1.32, 0.05);
    const canopy = mesh(canopyGeo, umbMat, 0.25, 1.95, 0.05);
    canopy.rotation.z = 0.15;
    root.add(stick, canopy);

    const rainParts: THREE.Object3D[] = [coat, hood, stick, canopy];
    const sunParts: THREE.Object3D[] = [brim, crown];

    group.add(root);
    visitors.push({
      root,
      legL,
      legR,
      armL,
      armR,
      legMat,
      rainLegColor: spec.trousers,
      rainParts,
      sunParts,
      t: spec.t,
      dir: spec.dir,
      speed: spec.speed,
      phase: spec.phase,
    });
  }

  let lastRain: boolean | null = null;
  const applyClothes = (rainDay: boolean) => {
    for (const v of visitors) {
      for (const p of v.rainParts) p.visible = rainDay;
      for (const p of v.sunParts) p.visible = !rainDay;
      v.legMat.color.set(rainDay ? v.rainLegColor : SUMMER_LEGS);
    }
  };

  return {
    group,
    update: (dt, elapsed, rainDay) => {
      if (rainDay !== lastRain) {
        lastRain = rainDay;
        applyClothes(rainDay);
      }
      for (const v of visitors) {
        v.t += v.dir * v.speed * dt;
        if (v.t > T_MAX) {
          v.t = T_MAX;
          v.dir = -1;
        } else if (v.t < T_MIN) {
          v.t = T_MIN;
          v.dir = 1;
        }
        const p = pathPoint(v.t);
        const headingX = p.dx * v.dir;
        const headingZ = p.dz * v.dir;
        v.root.position.set(p.x, groundHeightAt(p.x, p.z) + 0.03, p.z);
        v.root.rotation.y = Math.atan2(headingX, headingZ);

        // Walk cycle: legs and arms swing in opposite pairs; a small bob on each step.
        const ph = elapsed * 5.2 + v.phase;
        const swing = Math.sin(ph) * 0.5;
        v.legL.rotation.x = swing;
        v.legR.rotation.x = -swing;
        v.armL.rotation.x = -swing * 0.8;
        v.armR.rotation.x = swing * 0.5;
        v.root.position.y += Math.abs(Math.sin(ph)) * 0.04;
      }
    },
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
