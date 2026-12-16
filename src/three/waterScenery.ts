import * as THREE from 'three';
import { groundHeightAt } from '../game/terrain';
import { CLIFF_XZ, POOL_XZ, POOL_RADIUS, RIVER_POINTS, RIVER_HALF_WIDTH } from './sceneryZones';

/*
 * Waterfall (cliff, golden falling sheet, pool), a shallow river with a sky-tinted shimmer,
 * and a wooden footbridge across it. Everything is cheap: small meshes plus tiny shaders
 * whose only per-frame work is one time uniform.
 */

export interface WaterSceneryController {
  group: THREE.Group;
  update: (elapsed: number) => void;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Golden falling water: a warm sheet with a moving highlight that runs down the fall.
const GOLD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GOLD_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
    float fall = sin(vUv.y * 46.0 - uTime * 7.0 + sin(vUv.x * 9.0 + uTime) * 1.4) * 0.5 + 0.5;
    float shimmer = pow(fall, 3.0);
    vec3 deep = vec3(0.90, 0.62, 0.18);
    vec3 warm = vec3(1.00, 0.88, 0.45);
    vec3 col = mix(deep, warm, 0.35 + 0.45 * shimmer);
    float alpha = edge * mix(0.62, 0.9, shimmer) * smoothstep(0.0, 0.12, vUv.y);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Pool: teal water with golden glints near the fall and slow rings.
const POOL_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    float rings = sin(d * 30.0 - uTime * 2.2) * 0.5 + 0.5;
    vec3 teal = mix(vec3(0.16, 0.56, 0.62), vec3(0.55, 0.9, 0.86), rings * 0.25);
    float glint = smoothstep(0.55, 0.0, length(p - vec2(0.0, 0.45))) * (0.4 + 0.6 * rings);
    vec3 col = mix(teal, vec3(1.0, 0.8, 0.4), glint * 0.55);
    float alpha = smoothstep(1.0, 0.85, d) * 0.92;
    gl_FragColor = vec4(col, alpha);
  }
`;

// River: a flat blue surface that picks up sky colour at grazing angles and sparkles.
const RIVER_VERT = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const RIVER_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying vec2 vUv;
  void main() {
    vec3 water = vec3(0.13, 0.52, 0.72);
    vec3 sky = vec3(0.72, 0.9, 1.0);
    float band = sin(vWorld.x * 0.9 + vWorld.z * 0.5 + uTime * 0.8) * 0.5 + 0.5;
    float sky_amt = mix(0.1, 0.32, band) * (0.6 + 0.4 * sin(vUv.x * 3.14159));
    vec3 col = mix(water, sky, sky_amt);
    float sp = sin(vWorld.x * 3.1 + uTime * 1.7) * sin(vWorld.z * 2.7 - uTime * 1.3);
    col += vec3(1.0, 0.97, 0.88) * pow(max(sp, 0.0), 14.0) * 0.8;
    float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
    gl_FragColor = vec4(col, 0.88 * edge);
  }
`;

function ribbonAlongPath(
  points: Array<[number, number]>,
  halfWidth: number,
  lift: number,
  segments: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'catmullrom',
    0.4,
  );
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    // Perpendicular to the flow, in the ground plane.
    const nx = -tan.z;
    const nz = tan.x;
    const y = groundHeightAt(p.x, p.z) + lift;
    pos.push(p.x - nx * halfWidth, y, p.z - nz * halfWidth);
    pos.push(p.x + nx * halfWidth, y, p.z + nz * halfWidth);
    uv.push(0, t, 1, t);
    if (i < segments) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function rockCliff(): THREE.Group {
  // Stacked low-poly rocks with a flat front face. Local +z points out of the cliff.
  const g = new THREE.Group();
  const rng = mulberry(4242);
  const palette = ['#8A8176', '#9C9385', '#70695F', '#A59C8E'];
  const geo = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 22; i++) {
    const row = i / 22;
    const x = (rng() - 0.5) * 13;
    const y = 1.2 + row * 7.2 + rng() * 0.8;
    const sc = 2.1 + rng() * 0.6 - row * 0.4;
    const mat = new THREE.MeshStandardMaterial({
      color: palette[i % palette.length],
      flatShading: true,
      roughness: 0.95,
    });
    const m = new THREE.Mesh(geo, mat);
    // Keep the front face (local z max) at about 3.2, so the water sheet sits in front of it.
    m.position.set(x, y, (rng() - 0.5) * 1.2 - 0.6);
    m.scale.set(sc * 1.25, sc * 1.1, sc);
    m.rotation.set(rng() * 0.6, rng() * 3, rng() * 0.6);
    g.add(m);
  }
  return g;
}

export function createWaterScenery(): WaterSceneryController {
  const group = new THREE.Group();
  const shaderTimers: THREE.ShaderMaterial[] = [];

  // Waterfall: cliff at CLIFF_XZ, its front turned to face the pool.
  const [cx, cz] = CLIFF_XZ;
  const [px, pz] = POOL_XZ;
  const cliffBaseY = groundHeightAt(cx, cz);
  const faceAngle = Math.atan2(px - cx, pz - cz);

  const cliff = new THREE.Group();
  cliff.position.set(cx, cliffBaseY, cz);
  cliff.rotation.y = faceAngle;
  cliff.add(rockCliff());

  const fallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: GOLD_VERT,
    fragmentShader: GOLD_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  shaderTimers.push(fallMat);
  const fallGeo = new THREE.PlaneGeometry(3.4, 9.6);
  const fall = new THREE.Mesh(fallGeo, fallMat);
  // Sheet hangs from the crest (about y 10) down to the pool, a little in front of the rock.
  fall.position.set(0, 5.4, 3.35);
  fall.renderOrder = 2;
  cliff.add(fall);

  // A thin lip of wet stone along the crest of the fall.
  const lipMat = new THREE.MeshStandardMaterial({ color: '#B8AE9F', flatShading: true, roughness: 0.9 });
  const lip = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 1.2), lipMat);
  lip.position.set(0, 10.1, 3.0);
  cliff.add(lip);

  group.add(cliff);

  // Pool in front of the cliff, sitting just above the grass.
  const poolMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: GOLD_VERT,
    fragmentShader: POOL_FRAG,
    transparent: true,
    depthWrite: false,
  });
  shaderTimers.push(poolMat);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(POOL_RADIUS, 40), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(px, groundHeightAt(px, pz) + 0.12, pz);
  pool.renderOrder = 1;
  group.add(pool);

  // Stone rim around the pool.
  const rimMat = new THREE.MeshStandardMaterial({ color: '#9E9587', flatShading: true, roughness: 0.95 });
  const rimGeo = new THREE.IcosahedronGeometry(0.45, 0);
  const rimRng = mulberry(77);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = POOL_RADIUS + 0.1 + rimRng() * 0.25;
    const s = new THREE.Mesh(rimGeo, rimMat);
    const x = px + Math.cos(a) * r;
    const z = pz + Math.sin(a) * r;
    s.position.set(x, groundHeightAt(x, z) + 0.12, z);
    s.scale.set(1 + rimRng() * 0.6, 0.5, 1 + rimRng() * 0.6);
    s.rotation.y = rimRng() * 3;
    group.add(s);
  }

  // River: sandy bank under a blue ribbon with a sky-tinted shimmer.
  const bankMat = new THREE.MeshStandardMaterial({ color: '#C9A56B', roughness: 1 });
  const bank = new THREE.Mesh(ribbonAlongPath(RIVER_POINTS, RIVER_HALF_WIDTH + 0.45, -0.02, 60), bankMat);
  group.add(bank);

  const riverMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: RIVER_VERT,
    fragmentShader: RIVER_FRAG,
    transparent: true,
    depthWrite: false,
  });
  shaderTimers.push(riverMat);
  const river = new THREE.Mesh(ribbonAlongPath(RIVER_POINTS, RIVER_HALF_WIDTH, 0.06, 60), riverMat);
  river.renderOrder = 1;
  group.add(river);

  // Wooden footbridge across the river, at the point where the river is crossed.
  group.add(createBridge());

  return {
    group,
    update: (elapsed: number) => {
      for (const s of shaderTimers) {
        s.uniforms.uTime.value = elapsed;
      }
    },
  };
}

function createBridge(): THREE.Group {
  const bridge = new THREE.Group();
  // Crossing point and the river direction there (the first segment of the centre line).
  const [ax, az] = RIVER_POINTS[1];
  const [bx, bz] = RIVER_POINTS[2];
  const tx = bx - ax;
  const tz = bz - az;
  const tl = Math.hypot(tx, tz);
  const ux = tx / tl;
  const uz = tz / tl;
  const cx = ax + (bx - ax) * 0.55;
  const cz = az + (bz - az) * 0.55;

  // The deck runs across the river, so its long axis is perpendicular to the flow.
  const deckAxisX = -uz;
  const deckAxisZ = ux;
  const deckLen = RIVER_HALF_WIDTH * 2 + 4.6;
  const deckWidth = 2.2;
  const deckY = groundHeightAt(cx, cz) + 1.05;

  const wood = new THREE.MeshStandardMaterial({ color: '#8B5A2B', roughness: 0.85, flatShading: true });
  const woodDark = new THREE.MeshStandardMaterial({ color: '#6B4220', roughness: 0.9, flatShading: true });

  const frame = new THREE.Group();
  frame.position.set(cx, deckY, cz);
  // The slab runs along local z, so this turns local z onto the deck axis.
  frame.rotation.y = Math.atan2(deckAxisX, deckAxisZ);
  bridge.add(frame);

  // Deck: a slab with plank lines across the walk.
  const slab = new THREE.Mesh(new THREE.BoxGeometry(deckWidth, 0.25, deckLen), wood);
  slab.position.set(0, 0, 0);
  frame.add(slab);
  for (let i = 0; i < 7; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(deckWidth + 0.04, 0.05, 0.12), woodDark);
    plank.position.set(0, 0.15, -deckLen / 2 + 0.6 + i * ((deckLen - 1.2) / 6));
    frame.add(plank);
  }

  // Side rails and posts.
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, deckLen), woodDark);
    rail.position.set(side * (deckWidth / 2 - 0.06), 0.7, 0);
    frame.add(rail);
    for (let i = 0; i < 4; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.75, 0.14), wood);
      post.position.set(side * (deckWidth / 2 - 0.06), 0.35, -deckLen / 2 + 0.4 + i * ((deckLen - 0.8) / 3));
      frame.add(post);
    }
  }

  // Supports at both banks, each sunk down to the ground so the bridge sits on the land.
  for (const sign of [-1, 1]) {
    const sx = cx + deckAxisX * sign * (deckLen / 2 - 0.4);
    const sz = cz + deckAxisZ * sign * (deckLen / 2 - 0.4);
    const ground = groundHeightAt(sx, sz);
    const h = deckY - ground;
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, h, 0.3), woodDark);
      // Local frame position of the leg, converted to world space by the frame rotation.
      const local = new THREE.Vector3(side * (deckWidth / 2 - 0.2), -h / 2 - 0.12, sign * (deckLen / 2 - 0.4));
      local.applyEuler(frame.rotation);
      leg.position.set(cx + local.x, ground + h / 2, cz + local.z);
      leg.rotation.y = frame.rotation.y;
      bridge.add(leg);
    }
  }

  return bridge;
}
