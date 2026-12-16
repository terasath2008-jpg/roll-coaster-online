import * as THREE from 'three';
import { groundHeightAt, isPointOverIsland } from '../game/terrain';
import { softTexture } from './atmosphere';

/*
 * Night-only extras: a big moon that rises slowly over the forest and then stays up, small
 * tents with a lit lantern in the forest, and Ferris wheel cabins that light up one after
 * another like house windows. Built in code with shared textures and geometry. Hidden
 * outside night mode, and nothing here is updated then.
 */

export interface NightLights {
  group: THREE.Group;
  setActive: (on: boolean) => void;
  /** Cabin windows from the wheel's gondola nodes (call once the wheel is loaded). */
  setWheel: (wheel: THREE.Object3D) => void;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

const MOON_DIST = 300;
const MOON_DIR = { x: -0.5, z: -0.866 };
const MOON_SIZE = 58;
const MOON_RISE_FROM = 4;
const MOON_RISE_TO = 98;
const MOON_RISE_TIME = 60;

// Spots for the tents, kept clear of the wheel, the circus tent and the station.
const TENT_SPOTS: Array<[number, number]> = [
  [-34, 10],
  [-44, -14],
  [36, 14],
  [-26, -50],
  [40, -6],
];
const TENT_WALL = '#E8865A';
const LANTERN = 0xffd27a;
const WINDOW_COLOR = '#FFD27A';
const WINDOW_START = 0.8;
const WINDOW_STEP = 0.9;
const WINDOW_FADE = 0.4;

export function createNightLights(): NightLights {
  const group = new THREE.Group();
  group.visible = false;
  const disposables: Array<{ dispose: () => void }> = [];
  let age = 0;
  let active = false;

  // Moon: a soft disc with a halo. Sits above the night veil (renderOrder) so it stays bright.
  const moonTex = softTexture([
    [0, 'rgba(255,250,232,1)'],
    [0.2, 'rgba(255,248,226,1)'],
    [0.25, 'rgba(232,238,255,0.92)'],
    [0.34, 'rgba(200,220,255,0.35)'],
    [0.6, 'rgba(180,200,255,0.08)'],
    [1, 'rgba(180,200,255,0)'],
  ]);
  const moonMat = new THREE.SpriteMaterial({
    map: moonTex,
    transparent: true,
    depthWrite: false,
    fog: false,
    opacity: 0,
  });
  const moon = new THREE.Sprite(moonMat);
  moon.scale.set(MOON_SIZE, MOON_SIZE, 1);
  moon.renderOrder = 1001;
  moon.position.set(MOON_DIR.x * MOON_DIST, MOON_RISE_FROM, MOON_DIR.z * MOON_DIST);
  group.add(moon);
  disposables.push(moonTex, moonMat);

  // Tents: a shared cone-roof shape with a warm wall colour, and a lantern at each entrance.
  const tentGeo = new THREE.ConeGeometry(1.7, 2.3, 4, 1);
  tentGeo.rotateY(Math.PI / 4);
  const tentMat = new THREE.MeshStandardMaterial({ color: TENT_WALL, roughness: 0.9, flatShading: true });
  const lanternGeo = new THREE.SphereGeometry(0.22, 8, 6);
  const lanternMat = new THREE.MeshBasicMaterial({ color: LANTERN });
  const lampTex = softTexture([
    [0, 'rgba(255,230,160,1)'],
    [0.3, 'rgba(255,200,110,0.5)'],
    [1, 'rgba(255,190,100,0)'],
  ]);
  const lampMat = new THREE.SpriteMaterial({
    map: lampTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  disposables.push(tentGeo, tentMat, lanternGeo, lanternMat, lampTex, lampMat);
  for (const [x, z] of TENT_SPOTS) {
    if (!isPointOverIsland(x, z, 3)) continue;
    const gy = groundHeightAt(x, z);
    const tent = new THREE.Mesh(tentGeo, tentMat);
    tent.position.set(x, gy + 1.15, z);
    group.add(tent);
    const lx = x;
    const lz = z + 1.25;
    const ly = gy + 0.55;
    const lantern = new THREE.Mesh(lanternGeo, lanternMat);
    lantern.position.set(lx, ly, lz);
    group.add(lantern);
    const lamp = new THREE.Sprite(lampMat);
    lamp.scale.set(3.4, 3.4, 1);
    lamp.position.set(lx, ly, lz);
    lamp.renderOrder = 1001;
    group.add(lamp);
  }

  // Wheel cabins: one warm glow per gondola, switched on in turn.
  const cabinTex = lampTex;
  const cabins: Array<{ sprite: THREE.Sprite; mat: THREE.SpriteMaterial; on: number }> = [];

  const applyTime = () => {
    const t = Math.min(1, age / MOON_RISE_TIME);
    const e = 1 - Math.pow(1 - t, 2);
    const y = MOON_RISE_FROM + (MOON_RISE_TO - MOON_RISE_FROM) * e;
    moon.position.y = y;
    moonMat.opacity = Math.min(1, Math.max(0, (y - 1) / 10));

    for (const c of cabins) {
      const k = Math.min(1, Math.max(0, (age - c.on) / WINDOW_FADE));
      c.mat.opacity = k * 0.9;
    }
  };

  return {
    group,
    setActive: (on) => {
      if (on === active) return;
      active = on;
      group.visible = on;
      age = 0;
      if (on) applyTime();
    },
    setWheel: (wheel) => {
      wheel.updateWorldMatrix(true, true);
      const gondolas: THREE.Object3D[] = [];
      wheel.traverse((o) => {
        if (/^gondola\d*$/.test(o.name)) gondolas.push(o);
      });
      // Light order: the cabins go round the wheel in turn, like windows lighting up.
      gondolas.forEach((g, i) => {
        const box = new THREE.Box3().setFromObject(g);
        const centreWorld = box.getCenter(new THREE.Vector3());
        const local = g.worldToLocal(centreWorld.clone());
        const worldScale = g.getWorldScale(new THREE.Vector3());
        const mat = new THREE.SpriteMaterial({
          map: cabinTex,
          color: new THREE.Color(WINDOW_COLOR),
          transparent: true,
          depthWrite: false,
          // The glow sits inside the cabin, so it is drawn without the depth test to show through.
          depthTest: false,
          blending: THREE.AdditiveBlending,
          fog: false,
          opacity: 0,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.position.copy(local);
        const size = 2.4 / Math.max(worldScale.x, 1e-4);
        sprite.scale.set(size, size, 1);
        sprite.renderOrder = 1001;
        g.add(sprite);
        cabins.push({ sprite, mat, on: WINDOW_START + i * WINDOW_STEP });
      });
      applyTime();
    },
    update: (dt) => {
      if (!active) return;
      age += dt;
      applyTime();
      // Lanterns flicker very gently (one shared material).
      lampMat.opacity = 0.85 + 0.15 * Math.sin(age * 5.3);
    },
    dispose: () => {
      group.removeFromParent();
      for (const c of cabins) {
        c.sprite.removeFromParent();
        c.mat.dispose();
      }
      for (const d of disposables) d.dispose();
    },
  };
}
