import * as THREE from 'three';
import { groundHeightAt, isPointOverIsland, islandRadiusAtAngle } from '../game/terrain';
import type { TimeOfDay, TrackNode } from '../game/types';

/*
 * Atmosphere: a low mist that drifts over the island, a faint glow along the coaster track
 * (it reads as a soft light through the fog), and the morning look: a warm orange sky dome,
 * a sunrise just beyond the Ferris wheel, and warmer light. Built in code with shared
 * textures and a few sprites. Day is the default; the morning parts are hidden then.
 * Golden hour (evening) lowers the sun for longer shadows and warms the sky and haze.
 * Rain (from weather.ts) dims the sun and sky and darkens the wet ground tone.
 */

export interface Atmosphere {
  group: THREE.Group;
  /** Hands over the scene's sun, fill light and fog so morning can warm them (day restores them). */
  attachLights: (sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, fog: THREE.Fog) => void;
  setTimeOfDay: (mode: TimeOfDay) => void;
  /** 0 = clear, 1 = full rain. Dims the sun and sky and greys the haze. */
  setRainLevel: (level: number) => void;
  /** Places the sunrise just beyond the Ferris wheel, as seen from the start view. */
  setSunrise: (wheelCentre: THREE.Vector3, viewFrom: THREE.Vector3) => void;
  setTrackNodes: (nodes: TrackNode[]) => void;
  setTrackGlowVisible: (on: boolean) => void;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

const MIST_COUNT = 34;
const TRACK_GLOW_MAX = 140;
const SUNRISE_DIST = 280;
// Just inside the fairground's blue sky dome (280), drawn after it, so the morning sky shows.
const DOME_RADIUS = 275;

// Day values (kept so day can restore them exactly).
const DAY_SUN = { color: new THREE.Color('#FFF1CE'), intensity: 1.15 };
const DAY_HEMI = { sky: new THREE.Color('#A8E0FF'), ground: new THREE.Color('#4C8B35'), intensity: 0.48 };
const DAY_FOG = new THREE.Color('#CBEBFF');
const MORNING_SUN = { color: new THREE.Color('#FFB57E'), intensity: 1.05 };
const MORNING_HEMI = { sky: new THREE.Color('#FFD2A6'), ground: new THREE.Color('#8A6A3E') };
const MORNING_FOG = new THREE.Color('#FFCFA6');
const MORNING_MIST = new THREE.Color('#FFE7CF');
const DAY_MIST = new THREE.Color('#FFFFFF');

const SKY_TOP = new THREE.Color('#FFE6C2');
const SKY_MID = new THREE.Color('#FFC48C');
const SKY_HORIZON = new THREE.Color('#FF8F4F');

// Golden hour (evening): a low warm sun, a warm haze and a warm sky gradient.
const GOLDEN_SUN = { color: new THREE.Color('#FFB36B'), intensity: 1.2 };
const GOLDEN_HEMI = { sky: new THREE.Color('#FFD6A3'), ground: new THREE.Color('#7A5A34') };
const GOLDEN_FOG = new THREE.Color('#F4C793');
const GOLDEN_MIST = new THREE.Color('#FFD9B0');
const GOLDEN_TOP = new THREE.Color('#FFF0D6');
const GOLDEN_MID = new THREE.Color('#FFD08E');
const GOLDEN_HORIZON = new THREE.Color('#FF9A5C');
const GOLDEN_SUN_ELEVATION = 0.36; // radians, about 21 degrees above the horizon

// Rain: the sun and sky dim, the haze greys and the ground turns to a wet, darker tone.
const RAIN_FOG = new THREE.Color('#8FA2B4');
const RAIN_GROUND = new THREE.Color('#2F4A3A');
const RAIN_SUN_DIM = 0.45; // share of the sun's light lost at full rain
const RAIN_HEMI_DIM = 0.25;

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

/** A soft round sprite texture drawn once on a small canvas. */
export function softTexture(stops: Array<[number, string]>): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, col] of stops) grd.addColorStop(o, col);
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAtmosphere(): Atmosphere {
  const rng = mulberry(20261216);
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Mist: a handful of soft white puffs near the ground, drifting slowly.
  const mistTex = softTexture([
    [0, 'rgba(255,255,255,0.85)'],
    [0.45, 'rgba(255,255,255,0.35)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  const mistMat = new THREE.SpriteMaterial({
    map: mistTex,
    color: DAY_MIST.clone(),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  disposables.push(mistTex, mistMat);
  const mist: Array<{ sprite: THREE.Sprite; bx: number; bz: number; phase: number }> = [];
  for (let i = 0; i < MIST_COUNT; i++) {
    const a = rng() * Math.PI * 2;
    const r = (0.15 + 0.8 * Math.sqrt(rng())) * islandRadiusAtAngle(a);
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    if (!isPointOverIsland(bx, bz, 2)) continue;
    const sprite = new THREE.Sprite(mistMat);
    const s = 14 + rng() * 12;
    sprite.scale.set(s, s * 0.55, 1);
    sprite.position.set(bx, groundHeightAt(bx, bz) + 1.2 + rng() * 1.6, bz);
    group.add(sprite);
    mist.push({ sprite, bx, bz, phase: rng() * Math.PI * 2 });
  }

  // Track glow: soft additive points on the rails, one draw call, pulsing very gently.
  const glowTex = softTexture([
    [0, 'rgba(255,255,255,1)'],
    [0.3, 'rgba(210,245,255,0.55)'],
    [1, 'rgba(210,245,255,0)'],
  ]);
  const glowPos = new Float32Array(TRACK_GLOW_MAX * 3);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  glowGeo.setDrawRange(0, 0);
  const glowMat = new THREE.PointsMaterial({
    map: glowTex,
    color: 0xcff6ff,
    size: 2.2,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const trackGlow = new THREE.Points(glowGeo, glowMat);
  trackGlow.frustumCulled = false;
  trackGlow.renderOrder = 5;
  group.add(trackGlow);
  disposables.push(glowTex, glowGeo, glowMat);
  let glowOn = true;
  let glowBase = 0.35;
  let glowCount = 0;

  // Morning sky: a gradient dome (vertex colours, no texture), drawn over the blue sky in morning only.
  const domeGeo = new THREE.SphereGeometry(DOME_RADIUS, 32, 16);
  const domeCol = new Float32Array(domeGeo.attributes.position.count * 3);
  const c = new THREE.Color();
  const pos = domeGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / DOME_RADIUS));
    if (t < 0.45) c.copy(SKY_HORIZON).lerp(SKY_MID, t / 0.45);
    else c.copy(SKY_MID).lerp(SKY_TOP, (t - 0.45) / 0.55);
    domeCol[i * 3] = c.r;
    domeCol[i * 3 + 1] = c.g;
    domeCol[i * 3 + 2] = c.b;
  }
  domeGeo.setAttribute('color', new THREE.BufferAttribute(domeCol, 3));
  const domeMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.renderOrder = 1;
  dome.visible = false;
  group.add(dome);
  disposables.push(domeGeo, domeMat);

  // Golden hour sky: the same gradient dome, in warm evening colours (shown in evening only).
  const goldenGeo = new THREE.SphereGeometry(DOME_RADIUS, 32, 16);
  const goldenCol = new Float32Array(goldenGeo.attributes.position.count * 3);
  const goldenPos = goldenGeo.attributes.position;
  for (let i = 0; i < goldenPos.count; i++) {
    const t = Math.min(1, Math.max(0, goldenPos.getY(i) / DOME_RADIUS));
    if (t < 0.45) c.copy(GOLDEN_HORIZON).lerp(GOLDEN_MID, t / 0.45);
    else c.copy(GOLDEN_MID).lerp(GOLDEN_TOP, (t - 0.45) / 0.55);
    goldenCol[i * 3] = c.r;
    goldenCol[i * 3 + 1] = c.g;
    goldenCol[i * 3 + 2] = c.b;
  }
  goldenGeo.setAttribute('color', new THREE.BufferAttribute(goldenCol, 3));
  const goldenMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const goldenDome = new THREE.Mesh(goldenGeo, goldenMat);
  goldenDome.renderOrder = 1;
  goldenDome.visible = false;
  group.add(goldenDome);
  disposables.push(goldenGeo, goldenMat);

  // Sunrise: a warm glowing disc sitting on the horizon behind the Ferris wheel.
  const sunTex = softTexture([
    [0, 'rgba(255,252,230,1)'],
    [0.14, 'rgba(255,240,190,0.95)'],
    [0.32, 'rgba(255,190,100,0.45)'],
    [0.6, 'rgba(255,150,80,0.12)'],
    [1, 'rgba(255,140,70,0)'],
  ]);
  const sunMat = new THREE.SpriteMaterial({
    map: sunTex,
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const sunSprite = new THREE.Sprite(sunMat);
  sunSprite.scale.set(86, 86, 1);
  sunSprite.position.set(0, 20, -300);
  sunSprite.renderOrder = 6;
  sunSprite.visible = false;
  group.add(sunSprite);
  disposables.push(sunTex, sunMat);

  let sun: THREE.DirectionalLight | null = null;
  let hemi: THREE.HemisphereLight | null = null;
  let fog: THREE.Fog | null = null;
  let mode: TimeOfDay = 'day';
  let rain = 0;
  // The sun's day position (kept so day and morning restore it) and its low golden-hour position.
  let daySunPos: THREE.Vector3 | null = null;
  let goldenSunPos: THREE.Vector3 | null = null;

  // Sets the scene's lights, fog and sky for the current time of day and rain level.
  // At zero rain the values are exactly the time-of-day values.
  const applyLights = () => {
    const morning = mode === 'morning';
    const golden = mode === 'evening';
    dome.visible = morning;
    goldenDome.visible = golden;
    sunSprite.visible = morning;
    mistMat.color.copy(morning ? MORNING_MIST : golden ? GOLDEN_MIST : DAY_MIST);
    glowBase = mode === 'night' ? 0.6 : morning || golden ? 0.3 : 0.35;
    if (sun) {
      const k = golden ? GOLDEN_SUN : morning ? MORNING_SUN : DAY_SUN;
      sun.color.copy(k.color);
      sun.intensity = k.intensity * (1 - RAIN_SUN_DIM * rain);
      const pos = golden ? goldenSunPos : daySunPos;
      if (pos) sun.position.copy(pos);
    }
    if (hemi) {
      const k = golden ? GOLDEN_HEMI : morning ? MORNING_HEMI : DAY_HEMI;
      hemi.color.copy(k.sky);
      hemi.groundColor.copy(k.ground).lerp(RAIN_GROUND, 0.8 * rain);
      hemi.intensity = DAY_HEMI.intensity * (1 - RAIN_HEMI_DIM * rain);
    }
    if (fog) {
      const base = golden ? GOLDEN_FOG : morning ? MORNING_FOG : DAY_FOG;
      fog.color.copy(base).lerp(RAIN_FOG, 0.85 * rain);
    }
  };

  return {
    group,
    attachLights: (s, h, f) => {
      sun = s;
      hemi = h;
      fog = f;
      // Golden hour keeps the day's sun direction and length, but lowers it towards the horizon.
      daySunPos = s.position.clone();
      const len = daySunPos.length();
      const horiz = Math.hypot(daySunPos.x, daySunPos.z) || 1;
      const k = (len * Math.cos(GOLDEN_SUN_ELEVATION)) / horiz;
      goldenSunPos = new THREE.Vector3(daySunPos.x * k, len * Math.sin(GOLDEN_SUN_ELEVATION), daySunPos.z * k);
      applyLights();
    },
    setTimeOfDay: (m) => {
      mode = m;
      applyLights();
    },
    setRainLevel: (level) => {
      rain = Math.min(1, Math.max(0, level));
      applyLights();
    },
    setSunrise: (wheelCentre, viewFrom) => {
      // Straight on from the start view, through the wheel, so the wheel sits in front of the sun.
      const dx = wheelCentre.x - viewFrom.x;
      const dz = wheelCentre.z - viewFrom.z;
      const len = Math.hypot(dx, dz) || 1;
      const sx = wheelCentre.x + (dx / len) * SUNRISE_DIST;
      const sz = wheelCentre.z + (dz / len) * SUNRISE_DIST;
      sunSprite.position.set(sx, Math.max(8, wheelCentre.y * 0.8), sz);
    },
    setTrackNodes: (nodes) => {
      const stride = Math.max(1, Math.ceil(nodes.length / TRACK_GLOW_MAX));
      let n = 0;
      for (let i = 0; i < nodes.length && n < TRACK_GLOW_MAX; i += stride) {
        const nd = nodes[i];
        glowPos[n * 3] = nd.x;
        glowPos[n * 3 + 1] = nd.y + 0.45;
        glowPos[n * 3 + 2] = nd.z;
        n++;
      }
      glowCount = n;
      glowGeo.setDrawRange(0, n);
      (glowGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    },
    setTrackGlowVisible: (on) => {
      glowOn = on;
      trackGlow.visible = on && glowCount > 0;
    },
    update: (_dt, elapsed) => {
      for (const m of mist) {
        m.sprite.position.x = m.bx + Math.sin(elapsed * 0.05 + m.phase) * 3;
        m.sprite.position.z = m.bz + Math.cos(elapsed * 0.04 + m.phase) * 3;
      }
      if (glowOn && glowCount > 0) {
        glowMat.opacity = glowBase * (0.88 + 0.12 * Math.sin(elapsed * 1.3));
      }
    },
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
