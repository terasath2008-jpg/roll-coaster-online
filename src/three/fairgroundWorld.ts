import * as THREE from 'three';
import { groundHeightAt, islandRadiusAtAngle } from '../game/terrain';
import { STATION_START } from '../game/trackMath';
import { createWaterScenery } from './waterScenery';
import { createSheepAndKids } from './sheepKids';

export interface CloudItem {
  group: THREE.Group;
  speed: number;
  baseZ: number;
  rangeX: number;
}

export interface FairgroundWorld {
  clouds: CloudItem[];
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#B87A4B';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#A3683B';
    for (let y = 0; y < 128; y += 16) {
      ctx.fillRect(0, y, 128, 2);
    }
    ctx.fillStyle = 'rgba(70, 40, 20, 0.12)';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect((i * 29) % 128, (i * 17) % 128, 24, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createSkyDome(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(280, 24, 16);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const zenith = new THREE.Color('#2E9DF2');
  const midSky = new THREE.Color('#6EC2FF');
  const horizon = new THREE.Color('#CBEBFF');
  const below = new THREE.Color('#AEDFFF');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 280;
    if (y >= 0.35) {
      tmp.copy(midSky).lerp(zenith, Math.min(1, (y - 0.35) / 0.65));
    } else if (y >= 0) {
      tmp.copy(horizon).lerp(midSky, y / 0.35);
    } else {
      tmp.copy(horizon).lerp(below, Math.min(1, -y / 0.5));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Mesh(geo, mat);
}

function createFloatingIsland(): THREE.Group {
  const group = new THREE.Group();

  // Build radial grassy island cap with uneven edges + terraced rocky underside
  const radialSegs = 40;
  const ringSegs = 8;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const grassBright = new THREE.Color('#66C642');
  const grassMid = new THREE.Color('#4EAD32');
  const grassEdge = new THREE.Color('#3F9128');
  const cTmp = new THREE.Color();

  // Center vertex
  const centerY = groundHeightAt(0, 0);
  positions.push(0, centerY, 0);
  colors.push(grassBright.r, grassBright.g, grassBright.b);

  for (let rIdx = 1; rIdx <= ringSegs; rIdx++) {
    const frac = rIdx / ringSegs;
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const angle = (aIdx / radialSegs) * Math.PI * 2;
      const maxR = islandRadiusAtAngle(angle);
      const r = maxR * frac;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const y = frac >= 0.99 ? groundHeightAt(x * 0.96, z * 0.96) - 0.4 : groundHeightAt(x, z);

      positions.push(x, y, z);

      const shade = 0.5 + 0.5 * Math.sin(x * 0.14 + z * 0.12);
      cTmp.copy(grassMid).lerp(grassBright, shade);
      if (frac > 0.85) cTmp.lerp(grassEdge, (frac - 0.85) / 0.15);
      colors.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }

  // Center fan
  for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
    const next = (aIdx + 1) % radialSegs;
    indices.push(0, 1 + next, 1 + aIdx);
  }

  // Concentric rings
  for (let rIdx = 1; rIdx < ringSegs; rIdx++) {
    const ringStart = 1 + (rIdx - 1) * radialSegs;
    const nextRingStart = 1 + rIdx * radialSegs;
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const next = (aIdx + 1) % radialSegs;
      const a = ringStart + aIdx;
      const b = ringStart + next;
      const c = nextRingStart + aIdx;
      const d = nextRingStart + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const grassGeo = new THREE.BufferGeometry();
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  grassGeo.setIndex(indices);
  grassGeo.computeVertexNormals();

  const grassMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    flatShading: true,
  });
  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.receiveShadow = true;
  group.add(grassMesh);

  // Rocky tapered underside
  const rockPositions: number[] = [];
  const rockColors: number[] = [];
  const rockIndices: number[] = [];

  const rockLayers = [
    { scale: 1.0, depth: -0.4, color: new THREE.Color('#9E7C5D') },
    { scale: 0.94, depth: -4.8, color: new THREE.Color('#8B6B4F') },
    { scale: 0.76, depth: -12.5, color: new THREE.Color('#755A44') },
    { scale: 0.45, depth: -21.5, color: new THREE.Color('#614B39') },
    { scale: 0.14, depth: -28.0, color: new THREE.Color('#4E3D2F') },
  ];

  for (let l = 0; l < rockLayers.length; l++) {
    const layer = rockLayers[l];
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const angle = (aIdx / radialSegs) * Math.PI * 2;
      const jag = l === 0 ? 1 : 0.9 + 0.16 * Math.sin(angle * 7 + l * 1.9);
      const r = islandRadiusAtAngle(angle) * layer.scale * jag;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const y =
        l === 0
          ? groundHeightAt(x * 0.96, z * 0.96) - 0.4
          : layer.depth + Math.cos(angle * 5 + l) * 1.3;
      rockPositions.push(x, y, z);

      cTmp.copy(layer.color);
      cTmp.offsetHSL(0, 0, ((aIdx % 3) - 1) * 0.025);
      rockColors.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }

  for (let l = 0; l < rockLayers.length - 1; l++) {
    const r0 = l * radialSegs;
    const r1 = (l + 1) * radialSegs;
    for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
      const next = (aIdx + 1) % radialSegs;
      rockIndices.push(r0 + aIdx, r0 + next, r1 + next);
      rockIndices.push(r0 + aIdx, r1 + next, r1 + aIdx);
    }
  }
  // Bottom cap vertex
  const tipIndex = rockPositions.length / 3;
  rockPositions.push(0, -30.5, 0);
  rockColors.push(0.28, 0.22, 0.17);
  const lastRingStart = (rockLayers.length - 1) * radialSegs;
  for (let aIdx = 0; aIdx < radialSegs; aIdx++) {
    const next = (aIdx + 1) % radialSegs;
    rockIndices.push(lastRingStart + aIdx, lastRingStart + next, tipIndex);
  }

  const rockGeo = new THREE.BufferGeometry();
  rockGeo.setAttribute('position', new THREE.Float32BufferAttribute(rockPositions, 3));
  rockGeo.setAttribute('color', new THREE.Float32BufferAttribute(rockColors, 3));
  rockGeo.setIndex(rockIndices);
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });
  const rockMesh = new THREE.Mesh(rockGeo, rockMat);
  rockMesh.receiveShadow = true;
  group.add(rockMesh);

  return group;
}

function createSandyPaths(): THREE.Group {
  const group = new THREE.Group();
  const sandMat = new THREE.MeshStandardMaterial({
    color: '#EED297',
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
  });

  // Connect key fairground zones with gentle curved sandy path stones/patches
  const pathPoints: Array<[number, number, number]> = [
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

  // Interpolate extra stepping discs between main nodes so paths look continuous
  const segments: Array<[number, number, number, number]> = [
    [0, 22, 0, 5],
    [0, 5, -16, -8],
    [0, 5, 16, 4],
    [16, 4, 18, -32],
    [0, 14, -13, 16],
    [0, 14, 16, 18],
  ];

  const discGeo = new THREE.CylinderGeometry(1, 1.08, 0.14, 10);
  for (const [x1, z1, x2, z2] of segments) {
    const steps = 9;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = THREE.MathUtils.lerp(x1, x2, t) + Math.sin(t * Math.PI) * 1.4;
      const pz = THREE.MathUtils.lerp(z1, z2, t);
      const radius = 2.1 + Math.sin(i * 1.7) * 0.35;
      const disc = new THREE.Mesh(discGeo, sandMat);
      disc.position.set(px, groundHeightAt(px, pz) + 0.03, pz);
      disc.scale.set(radius, 1, radius * 0.92);
      disc.rotation.y = i * 0.7;
      disc.receiveShadow = true;
      group.add(disc);
    }
  }

  for (const [px, pz, r] of pathPoints) {
    const disc = new THREE.Mesh(discGeo, sandMat);
    disc.position.set(px, groundHeightAt(px, pz) + 0.04, pz);
    disc.scale.set(r, 1, r);
    disc.receiveShadow = true;
    group.add(disc);
  }

  return group;
}

function createStartingStation(woodTex: THREE.CanvasTexture): THREE.Group {
  const group = new THREE.Group();
  const baseGroundY = groundHeightAt(STATION_START.x, STATION_START.z);
  const deckY = STATION_START.y - 0.32;
  const deckHeight = deckY - baseGroundY;

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#C78954',
    map: woodTex,
    roughness: 0.82,
    metalness: 0.02,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: '#7E4E2B',
    roughness: 0.88,
    metalness: 0.02,
  });
  const creamMat = new THREE.MeshStandardMaterial({
    color: '#FFF5DC',
    roughness: 0.55,
    metalness: 0.05,
  });
  const redMat = new THREE.MeshStandardMaterial({
    color: '#E63946',
    roughness: 0.42,
    metalness: 0.08,
  });

  // Support legs grounded below terrain (main track deck + left boarding bay)
  const legGeo = new THREE.BoxGeometry(0.42, deckHeight + 0.6, 0.42);
  const legOffsets: Array<[number, number]> = [
    [-5.4, -4.6],
    [-2.4, -4.6],
    [2.4, -4.6],
    [-5.4, 1.4],
    [-2.4, 1.4],
    [2.4, 1.4],
    [-5.4, -1.6],
    [2.4, -1.6],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, darkWoodMat);
    leg.position.set(lx, baseGroundY + (deckHeight - 0.2) * 0.5, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    group.add(leg);
  }

  // Main wooden platform deck (extended to left side for boarding shelter)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.45, 7.6), woodMat);
  deck.position.set(-1.5, deckY - 0.22, -1.6);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);

  // Cream trim border around platform
  const trimFront = new THREE.Mesh(new THREE.BoxGeometry(9.05, 0.24, 0.22), creamMat);
  trimFront.position.set(-1.5, deckY - 0.16, 2.25);
  group.add(trimFront);

  const trimBack = trimFront.clone();
  trimBack.position.z = -5.45;
  group.add(trimBack);

  const trimLeft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 7.85), creamMat);
  trimLeft.position.set(-5.96, deckY - 0.16, -1.6);
  group.add(trimLeft);

  const trimRight = trimLeft.clone();
  trimRight.position.x = 2.96;
  group.add(trimRight);

  // Outer wooden railings with red post caps
  const postGeo = new THREE.BoxGeometry(0.22, 1.05, 0.22);
  const capGeo = new THREE.SphereGeometry(0.15, 10, 8);
  for (const side of [-5.65, 2.65]) {
    for (let pz = -5.0; pz <= 1.8; pz += 1.7) {
      const post = new THREE.Mesh(postGeo, creamMat);
      post.position.set(side, deckY + 0.52, pz);
      post.castShadow = true;
      group.add(post);

      const cap = new THREE.Mesh(capGeo, redMat);
      cap.position.set(side, deckY + 1.1, pz);
      group.add(cap);
    }
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 7.0), redMat);
    topRail.position.set(side, deckY + 0.9, -1.6);
    group.add(topRail);
  }

  // Side boarding shelter canopy on the left (-X) so the track centerline is 100% open overhead
  const canopyPostGeo = new THREE.CylinderGeometry(0.13, 0.15, 2.7, 8);
  for (const [cx, cz] of [
    [-5.45, -4.4],
    [-2.55, -4.4],
    [-5.45, 0.8],
    [-2.55, 0.8],
  ]) {
    const cPost = new THREE.Mesh(canopyPostGeo, creamMat);
    cPost.position.set(cx, deckY + 1.35, cz);
    cPost.castShadow = true;
    group.add(cPost);
  }

  // Striped red/cream roof over the side boarding bay
  const roofLeft = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.2, 6.0), redMat);
  roofLeft.position.set(-4.85, deckY + 2.9, -1.8);
  roofLeft.rotation.z = 0.26;
  roofLeft.castShadow = true;
  group.add(roofLeft);

  const roofRight = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.2, 6.0), creamMat);
  roofRight.position.set(-3.15, deckY + 2.9, -1.8);
  roofRight.rotation.z = -0.26;
  roofRight.castShadow = true;
  group.add(roofRight);

  // Red pennant sign on the side shelter
  const banner = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.18), redMat);
  banner.position.set(-4.0, deckY + 2.45, -4.45);
  group.add(banner);

  // Boarding stairs on the right side
  const stairSteps = 6;
  const stairW = 2.0;
  for (let s = 0; s < stairSteps; s++) {
    const t = (s + 0.5) / stairSteps;
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.26, stairW), woodMat);
    step.position.set(3.05 + t * 2.5, THREE.MathUtils.lerp(deckY - 0.15, baseGroundY + 0.12, t), -1.6);
    step.castShadow = true;
    step.receiveShadow = true;
    group.add(step);
  }

  group.position.set(STATION_START.x, 0, STATION_START.z);
  return group;
}

function createCarnivalStall(
  x: number,
  z: number,
  rotY: number,
  roofColorA: string,
  roofColorB: string
): THREE.Group {
  const group = new THREE.Group();
  const gy = groundHeightAt(x, z);

  const woodMat = new THREE.MeshStandardMaterial({ color: '#C68B59', roughness: 0.85 });
  const creamMat = new THREE.MeshStandardMaterial({ color: '#FFF7E2', roughness: 0.55 });
  const roofMatA = new THREE.MeshStandardMaterial({ color: roofColorA, roughness: 0.45 });
  const roofMatB = new THREE.MeshStandardMaterial({ color: roofColorB, roughness: 0.45 });
  const flagMat = new THREE.MeshStandardMaterial({ color: '#FFD166', roughness: 0.4 });

  // Base counter box
  const counter = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.25, 2.4), woodMat);
  counter.position.set(0, 0.62, 0);
  counter.castShadow = true;
  counter.receiveShadow = true;
  group.add(counter);

  // Countertop ledge
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.16, 2.7), creamMat);
  ledge.position.set(0, 1.3, 0);
  group.add(ledge);

  // Four corner poles
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.1, 2.1, 8);
  for (const [px, pz] of [
    [-1.6, -1.0],
    [1.6, -1.0],
    [-1.6, 1.0],
    [1.6, 1.0],
  ]) {
    const pole = new THREE.Mesh(poleGeo, creamMat);
    pole.position.set(px, 2.25, pz);
    pole.castShadow = true;
    group.add(pole);
  }

  // Striped pyramid-like pitched canopy (4 alternating color slices)
  const stripeW = 1.0;
  for (let i = 0; i < 4; i++) {
    const sx = -1.5 + i * stripeW;
    const mat = i % 2 === 0 ? roofMatA : roofMatB;
    const panelFront = new THREE.Mesh(new THREE.BoxGeometry(stripeW - 0.02, 0.14, 1.65), mat);
    panelFront.position.set(sx, 3.45, 0.68);
    panelFront.rotation.x = 0.38;
    panelFront.castShadow = true;
    group.add(panelFront);

    const panelBack = new THREE.Mesh(new THREE.BoxGeometry(stripeW - 0.02, 0.14, 1.65), mat);
    panelBack.position.set(sx, 3.45, -0.68);
    panelBack.rotation.x = -0.38;
    panelBack.castShadow = true;
    group.add(panelBack);
  }

  // Peak flag pole + pennant
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6), creamMat);
  mast.position.set(0, 4.15, 0);
  group.add(mast);

  const flag = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.65, 4), flagMat);
  flag.position.set(0.32, 4.45, 0);
  flag.rotation.z = -Math.PI / 2;
  group.add(flag);

  group.position.set(x, gy - 0.1, z);
  group.rotation.y = rotY;
  return group;
}

function createClouds(): CloudItem[] {
  const clouds: CloudItem[] = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);

  for (let i = 0; i < 12; i++) {
    const group = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const scale = 3.0 + ((p === 1 ? 1.8 : 0.6) + (i % 2) * 0.7);
      m.scale.set(scale * 1.25, scale * 0.78, scale * 0.95);
      m.position.set((p - (puffs - 1) / 2) * 3.8, p === 1 ? 1.1 : 0, (p % 2) * 0.9);
      group.add(m);
    }

    const angle = (i / 12) * Math.PI * 2;
    const dist = 55 + (i % 4) * 28;
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const cy = 34 + (i % 5) * 6;
    group.position.set(cx, cy, cz);

    clouds.push({
      group,
      speed: 1.2 + (i % 3) * 0.55,
      baseZ: cz,
      rangeX: 135,
    });
  }

  return clouds;
}

export function createBasicFairground(scene: THREE.Scene): FairgroundWorld {
  const root = new THREE.Group();
  const woodTex = createWoodTexture();

  const skyDome = createSkyDome();
  root.add(skyDome);

  const island = createFloatingIsland();
  root.add(island);

  const paths = createSandyPaths();
  root.add(paths);

  const station = createStartingStation(woodTex);
  root.add(station);

  // Colorful carnival stalls around the fairground plaza
  const stallConfigs: Array<[number, number, number, string, string]> = [
    [-16, -8, 0.65, '#EF476F', '#FFF8E7'],
    [16, 4, -0.75, '#118AB2', '#FFD166'],
    [-13, 16, 1.1, '#FF8C42', '#FFF8E7'],
    [16, 18, -1.15, '#06D6A0', '#FFF8E7'],
  ];
  for (const [sx, sz, rot, cA, cB] of stallConfigs) {
    root.add(createCarnivalStall(sx, sz, rot, cA, cB));
  }

  const clouds = createClouds();
  for (const c of clouds) {
    root.add(c.group);
  }

  // Scenery: waterfall with pool, river with footbridge, and the sheep field with kids.
  const waterScenery = createWaterScenery();
  root.add(waterScenery.group);
  const sheepKids = createSheepAndKids();
  root.add(sheepKids.group);

  scene.add(root);

  return {
    clouds,
    update: (dt: number, elapsed: number) => {
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        c.group.position.x += c.speed * dt;
        c.group.position.y += Math.sin(elapsed * 0.35 + i) * 0.008;
        if (c.group.position.x > c.rangeX) {
          c.group.position.x = -c.rangeX;
        }
      }
      waterScenery.update(elapsed);
      sheepKids.update(elapsed);
    },
    dispose: () => {
      scene.remove(root);
      woodTex.dispose();
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
    },
  };
}
