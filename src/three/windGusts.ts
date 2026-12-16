import * as THREE from 'three';

/*
 * Wind gusts for the forest: every couple of minutes a gust passes and the grass, bushes and
 * leaves sway for a few seconds. The sway is added in the vertex shader of the forest's own
 * materials, using one shared time value and one shared gust value, so nothing is computed
 * per object on the CPU. Off when reduced motion is on.
 */

export interface WindGusts {
  /** Patches the forest's materials so they respond to gusts (call once the forest is loaded). */
  attach: (forest: THREE.Object3D) => void;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

const GUST_PERIOD = 120;
const GUST_LENGTH = 4.5;
const FIRST_GUST_AT = 40;
const PATCH_KEY = 'coaster-wind-gust-v1';

export function createWindGusts(isReduced: () => boolean): WindGusts {
  const time = { value: 0 };
  const gust = { value: 0 };
  const patched = new WeakSet<THREE.Material>();

  const patch = (mat: THREE.Material) => {
    if (patched.has(mat)) return;
    patched.add(mat);
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      prev?.call(mat, shader, renderer);
      shader.uniforms.uWindTime = time;
      shader.uniforms.uWindGust = gust;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uWindTime;\nuniform float uWindGust;'
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 windOrigin = vec3(instanceMatrix[3].x, 0.0, instanceMatrix[3].z);
#else
  vec3 windOrigin = vec3(0.0);
#endif
float windPhase = uWindTime * 1.7 + windOrigin.x * 0.21 + windOrigin.z * 0.17;
float windHeight = clamp(position.y, 0.0, 1.5);
transformed.x += uWindGust * windHeight * 0.14 * (0.65 + 0.35 * sin(windPhase));
transformed.z += uWindGust * windHeight * 0.06 * cos(windPhase * 1.3);`
        );
    };
    mat.customProgramCacheKey = () => PATCH_KEY;
    mat.needsUpdate = true;
  };

  return {
    attach: (forest) => {
      forest.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) patch(m);
      });
    },
    update: (_dt, elapsed) => {
      time.value = elapsed;
      if (isReduced() || elapsed < FIRST_GUST_AT) {
        gust.value = 0;
        return;
      }
      // One gust every GUST_PERIOD seconds, rising and falling smoothly over GUST_LENGTH.
      const p = (elapsed - FIRST_GUST_AT) % GUST_PERIOD;
      if (p < GUST_LENGTH) {
        const s = Math.sin((Math.PI * p) / GUST_LENGTH);
        gust.value = s * s;
      } else {
        gust.value = 0;
      }
    },
    dispose: () => {
      gust.value = 0;
    },
  };
}
