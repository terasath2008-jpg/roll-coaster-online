import * as THREE from 'three';
import { groundHeightAt } from '../game/terrain';
import type { CarStyle, FerrisStyle, TreeStyle } from '../game/types';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import ferrisWheelModelUrl from '../assets/models/ferriswheel-booth-2026-12-15.glb?inline';

function yieldFrame(delayMs: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, delayMs));
}

export interface PineTreesController {
  group: THREE.Group;
  setStyle: (style: TreeStyle) => void;
  dispose: () => void;
}

export interface FerrisWheelController {
  group: THREE.Group;
  update: (dt: number) => void;
  setStyle: (style: FerrisStyle) => void;
  dispose: () => void;
}

export interface CoasterCarController {
  group: THREE.Group;
  setStyle: (style: CarStyle) => void;
  dispose: () => void;
}

const TREE_PALETTES: Record<TreeStyle, [string, string, string]> = {
  classic_pine: ['#2D9348', '#38AE56', '#4EC96B'],
  emerald_meadow: ['#1E7F5C', '#289F74', '#40BF8E'],
  autumn_grove: ['#D96B27', '#E68A2E', '#F2B138'],
};

export async function loadPineTreesAsync(
  style: TreeStyle
): Promise<PineTreesController> {
  await yieldFrame(120);

  const group = new THREE.Group();
  const placements: Array<[number, number, number]> = [
    [-28, 28, 1.1],
    [-35, 16, 1.25],
    [-42, 4, 0.95],
    [-38, -12, 1.3],
    [-29, -26, 1.15],
    [-16, -38, 1.05],
    [-4, -44, 1.2],
    [36, -24, 1.15],
    [43, -8, 1.3],
    [40, 10, 1.0],
    [34, 24, 1.2],
    [23, 35, 1.1],
    [-19, 36, 1.0],
    [-26, 6, 0.9],
    [27, -4, 0.95],
    [8, -42, 1.15],
    [-45, -2, 1.0],
    [46, 2, 1.1],
    [-22, -20, 0.88],
    [26, 20, 0.92],
    [4, 42, 1.15],
    [-10, 44, 1.0],
    [32, -36, 1.05],
    [-34, -30, 1.15],
  ];

  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#7A4E2D',
    roughness: 0.92,
    flatShading: true,
  });

  const palette = TREE_PALETTES[style];
  const tierMats = palette.map(
    (c) =>
      new THREE.MeshStandardMaterial({
        color: c,
        roughness: 0.78,
        metalness: 0.0,
        flatShading: true,
      })
  );

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 1.6, 6);
  const cone1Geo = new THREE.ConeGeometry(1.55, 2.2, 7);
  const cone2Geo = new THREE.ConeGeometry(1.22, 2.0, 7);
  const cone3Geo = new THREE.ConeGeometry(0.85, 1.7, 7);

  for (let i = 0; i < placements.length; i++) {
    const [tx, tz, sc] = placements[i];
    const tree = new THREE.Group();

    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 0.8;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    const tier1 = new THREE.Mesh(cone1Geo, tierMats[0]);
    tier1.position.y = 2.2;
    tier1.castShadow = true;
    tree.add(tier1);

    const tier2 = new THREE.Mesh(cone2Geo, tierMats[1]);
    tier2.position.y = 3.4;
    tier2.rotation.y = 0.4;
    tier2.castShadow = true;
    tree.add(tier2);

    const tier3 = new THREE.Mesh(cone3Geo, tierMats[2]);
    tier3.position.y = 4.5;
    tier3.rotation.y = 0.8;
    tier3.castShadow = true;
    tree.add(tier3);

    const gy = groundHeightAt(tx, tz);
    tree.position.set(tx, gy - 0.15, tz);
    tree.scale.setScalar(sc);
    tree.rotation.y = (i * 1.13) % (Math.PI * 2);
    group.add(tree);
  }

  return {
    group,
    setStyle: (nextStyle: TreeStyle) => {
      const nextPal = TREE_PALETTES[nextStyle];
      tierMats.forEach((m, idx) => m.color.set(nextPal[idx]));
    },
    dispose: () => {
      trunkGeo.dispose();
      cone1Geo.dispose();
      cone2Geo.dispose();
      cone3Geo.dispose();
      trunkMat.dispose();
      tierMats.forEach((m) => m.dispose());
    },
  };
}

// Height (world units) the model is fitted to, close to the old procedural wheel's height.
const FERRIS_MODEL_HEIGHT = 28;

// The model keeps its own colours, so the Ferris style preset no longer changes the wheel.
export async function loadFerrisWheelAsync(
  _style: FerrisStyle
): Promise<FerrisWheelController> {
  await yieldFrame(220);

  const fx = 18;
  const fz = -34;
  const fy = groundHeightAt(fx, fz);

  const gltf = await new GLTFLoader().loadAsync(ferrisWheelModelUrl);
  const model = gltf.scene;

  // Fit the model to the old wheel's footprint: scaled to the same height, base on the ground, centred on the spot.
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (!(size.y > 0)) {
    throw new Error('Ferris wheel model is empty');
  }
  const scale = FERRIS_MODEL_HEIGHT / size.y;
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });

  // Play the model's own "Rotation" clip so the wheel turns as it was animated.
  const clip = THREE.AnimationClip.findByName(gltf.animations, 'Rotation');
  if (!clip) {
    throw new Error('Ferris wheel model has no Rotation clip');
  }
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();

  const group = new THREE.Group();
  group.position.set(fx, fy - 0.1, fz);
  group.rotation.y = -0.35;
  group.add(model);

  return {
    group,
    update: (dt: number) => {
      mixer.update(dt);
    },
    setStyle: (_nextStyle: FerrisStyle) => {
      // No-op: the model's own materials define the look.
    },
    dispose: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.dispose();
          }
        }
      });
    },
  };
}

const CAR_PALETTES: Record<CarStyle, { body: string; stripe: string; seat: string }> = {
  classic_red: { body: '#E63946', stripe: '#FFD166', seat: '#2B2118' },
  sky_blue: { body: '#1D84E8', stripe: '#FFF8E7', seat: '#1E293B' },
  sunny_gold: { body: '#F7B801', stripe: '#EF476F', seat: '#2B2118' },
};

export async function loadCoasterCarAsync(style: CarStyle): Promise<CoasterCarController> {
  await yieldFrame(320);

  const group = new THREE.Group();
  const pal = CAR_PALETTES[style];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: pal.body,
    roughness: 0.28,
    metalness: 0.18,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: pal.stripe,
    roughness: 0.35,
    metalness: 0.12,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: pal.seat,
    roughness: 0.85,
    metalness: 0.05,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: '#CBD5E1',
    roughness: 0.2,
    metalness: 0.85,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#E0F7FF',
    roughness: 0.1,
    metalness: 0.05,
    transparent: true,
    opacity: 0.65,
  });

  // Main chassis tub (pivot y=0 sits cleanly on rails)
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 2.25), bodyMat);
  floor.position.set(0, 0.32, 0);
  floor.castShadow = true;
  group.add(floor);

  // Tapered front nose
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.42, 0.65), bodyMat);
  nose.position.set(0, 0.46, -1.18);
  nose.rotation.x = 0.22;
  nose.castShadow = true;
  group.add(nose);

  // Nose accent bumper stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.16, 2.1), stripeMat);
  stripe.position.set(0, 0.44, -0.05);
  group.add(stripe);

  // Side walls
  for (const sx of [-0.54, 0.54]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 1.9), bodyMat);
    sideWall.position.set(sx, 0.6, 0.05);
    sideWall.castShadow = true;
    group.add(sideWall);
  }

  // Rear backrest & safety bar
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.65, 0.26), bodyMat);
  backrest.position.set(0, 0.72, 0.94);
  backrest.castShadow = true;
  group.add(backrest);

  const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.22, 0.85), seatMat);
  seatCushion.position.set(0, 0.48, 0.32);
  group.add(seatCushion);

  const lapBar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.96, 8), chromeMat);
  lapBar.rotation.z = Math.PI / 2;
  lapBar.position.set(0, 0.76, -0.15);
  group.add(lapBar);

  // Windshield visor
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.34, 0.08), glassMat);
  visor.position.set(0, 0.82, -0.78);
  visor.rotation.x = -0.35;
  group.add(visor);

  // Four rail wheels
  const wheelGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12);
  for (const [wx, wz] of [
    [-0.48, -0.72],
    [0.48, -0.72],
    [-0.48, 0.72],
    [0.48, 0.72],
  ]) {
    const wheel = new THREE.Mesh(wheelGeo, chromeMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.14, wz);
    group.add(wheel);
  }

  return {
    group,
    setStyle: (nextStyle: CarStyle) => {
      const next = CAR_PALETTES[nextStyle];
      bodyMat.color.set(next.body);
      stripeMat.color.set(next.stripe);
      seatMat.color.set(next.seat);
    },
    dispose: () => {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material.dispose();
        }
      });
    },
  };
}
