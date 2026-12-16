import * as THREE from 'three';

/*
 * Weather: on some page loads it is a rain day. The weather is rolled once at page start with
 * a random chance; no menu, key or button can choose it. On a rain day the rain comes at a
 * random time, falls as thin streaks for a couple of minutes, then stops and the sky returns.
 * When the rain ends, a rainbow fades in over the forest for about a minute, then fades out.
 * The rainbow is on the far sky sphere, so the props and the track stay in front of it.
 * Built in code (no downloads). The rain is capped at a few thousand streaks.
 */

export interface Weather {
  group: THREE.Group;
  /** 0 = clear, 1 = full rain. The atmosphere dims the sun and sky by this amount. */
  readonly rainLevel: number;
  /** True for a rain day (rolled at page start). Visitors' clothes read this. */
  readonly rainDay: boolean;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

const RAIN_DAY_CHANCE = 0.3;
const RAIN_START_MIN = 20; // seconds after page start; the actual start is random within the span
const RAIN_START_SPAN = 40;
const RAIN_LENGTH = 110;
const RAIN_FADE = 6;
const RAIN_DROPS = 2400; // each drop is one streak; capped so the frame time stays low
const RAIN_HALF_WIDTH = 110;
const RAIN_TOP = 70;
const RAINBOW_LENGTH = 60;
const RAINBOW_IN = 6;
const RAINBOW_OUT = 8;
// Sky spheres: the rainbow and the rain tint sit inside the fairground's sky dome (280) and
// the morning dome (275), and outside the island's props.
const RAINBOW_RADIUS = 266;
const TINT_RADIUS = 270;

/** Ramps 0 to 1 over RAIN_FADE at the start and back down at the end of the rain. */
export function rainAt(elapsed: number, start: number): number {
  const p = elapsed - start;
  if (p <= 0 || p >= RAIN_LENGTH) return 0;
  return Math.min(1, p / RAIN_FADE, (RAIN_LENGTH - p) / RAIN_FADE);
}

/** Rainbow strength for the time after the rain ended: fades in, holds, fades out. */
export function rainbowAt(elapsed: number, rainEnd: number): number {
  const p = elapsed - rainEnd;
  if (p <= 0 || p >= RAINBOW_LENGTH) return 0;
  return Math.min(1, p / RAINBOW_IN, (RAINBOW_LENGTH - p) / RAINBOW_OUT);
}

const RAINBOW_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Bands in angle space around the start view's far side: x = azimuth, y = elevation.
// The arc is a ring centred below the horizon, so only its top shows above the forest.
const RAINBOW_FRAG = `
uniform float uAlpha;
varying vec3 vDir;
vec3 band(float t) {
  vec3 c0 = vec3(1.0, 0.29, 0.29);
  vec3 c1 = vec3(1.0, 0.64, 0.23);
  vec3 c2 = vec3(1.0, 0.88, 0.29);
  vec3 c3 = vec3(0.37, 0.82, 0.42);
  vec3 c4 = vec3(0.29, 0.66, 1.0);
  vec3 c5 = vec3(0.61, 0.42, 1.0);
  float s = clamp(t, 0.0, 1.0) * 5.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  if (s < 3.0) return mix(c2, c3, s - 2.0);
  if (s < 4.0) return mix(c3, c4, s - 3.0);
  return mix(c4, c5, s - 4.0);
}
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.z, d.x) + 1.5707963; // 0 = straight ahead of the start view
  az = mod(az + 3.14159265, 6.28318531) - 3.14159265;
  float el = asin(clamp(d.y, -1.0, 1.0));
  float r = length(vec2(az, el + 0.25));
  float inner = 0.72;
  float outer = 0.85;
  float t = (r - inner) / (outer - inner); // 0 at the outer red edge, 1 at the inner violet edge
  float a = smoothstep(inner - 0.02, inner + 0.02, r) * (1.0 - smoothstep(outer - 0.02, outer + 0.02, r));
  a *= smoothstep(0.0, 0.1, el) * 0.55 * uAlpha;
  gl_FragColor = vec4(band(t), a);
}`;

export function createWeather(onRainLevel: (level: number) => void): Weather {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Rolled once at page start. The player has no way to change it.
  const rainDay = Math.random() < RAIN_DAY_CHANCE;
  const rainStart = RAIN_START_MIN + Math.random() * RAIN_START_SPAN;
  const rainEnd = rainStart + RAIN_LENGTH;

  // Rain: one line per drop, drawn as a short slanted streak.
  const rainPos = new Float32Array(RAIN_DROPS * 6);
  const dropX = new Float32Array(RAIN_DROPS);
  const dropY = new Float32Array(RAIN_DROPS);
  const dropZ = new Float32Array(RAIN_DROPS);
  const dropSpeed = new Float32Array(RAIN_DROPS);
  const respawn = (i: number, y: number) => {
    dropX[i] = (Math.random() * 2 - 1) * RAIN_HALF_WIDTH;
    dropZ[i] = (Math.random() * 2 - 1) * RAIN_HALF_WIDTH;
    dropY[i] = y;
  };
  for (let i = 0; i < RAIN_DROPS; i++) {
    respawn(i, Math.random() * RAIN_TOP);
    dropSpeed[i] = 38 + Math.random() * 12;
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainAttr = new THREE.BufferAttribute(rainPos, 3);
  rainAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainAttr);
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xd6ecff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  group.add(rain);
  disposables.push(rainGeo, rainMat);

  // Darker sky tint for rain: a dim blue-grey sphere over the sky, under the rainbow.
  const tintGeo = new THREE.SphereGeometry(TINT_RADIUS, 32, 16);
  const tintMat = new THREE.MeshBasicMaterial({
    color: 0x5f7184,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const tint = new THREE.Mesh(tintGeo, tintMat);
  tint.renderOrder = 2;
  tint.visible = false;
  group.add(tint);
  disposables.push(tintGeo, tintMat);

  // Rainbow: a ring of spectrum bands on the sky sphere, behind everything in the scene.
  const bowGeo = new THREE.SphereGeometry(RAINBOW_RADIUS, 64, 32);
  const bowMat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: RAINBOW_VERT,
    fragmentShader: RAINBOW_FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const bow = new THREE.Mesh(bowGeo, bowMat);
  bow.renderOrder = 3;
  bow.visible = false;
  group.add(bow);
  disposables.push(bowGeo, bowMat);

  let level = 0;
  let lastLevel = -1;

  return {
    group,
    get rainLevel() {
      return level;
    },
    get rainDay() {
      return rainDay;
    },
    update: (dt, elapsed) => {
      level = rainDay ? rainAt(elapsed, rainStart) : 0;
      const bowAlpha = rainDay ? rainbowAt(elapsed, rainEnd) : 0;

      if (Math.abs(level - lastLevel) > 1e-4) {
        lastLevel = level;
        onRainLevel(level);
      }

      rain.visible = level > 0;
      if (rain.visible) {
        for (let i = 0; i < RAIN_DROPS; i++) {
          dropY[i] -= dropSpeed[i] * dt;
          if (dropY[i] < 0) respawn(i, RAIN_TOP);
          const x = dropX[i];
          const y = dropY[i];
          const z = dropZ[i];
          const k = i * 6;
          rainPos[k] = x;
          rainPos[k + 1] = y;
          rainPos[k + 2] = z;
          rainPos[k + 3] = x + 0.8;
          rainPos[k + 4] = y + 2.6;
          rainPos[k + 5] = z;
        }
        rainAttr.needsUpdate = true;
      }

      tint.visible = level > 0.001;
      tintMat.opacity = 0.5 * level;

      bow.visible = bowAlpha > 0.001;
      bowMat.uniforms.uAlpha.value = bowAlpha;
    },
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
