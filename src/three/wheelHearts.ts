import * as THREE from 'three';

/*
 * A little pink heart that floats up now and then from the top of the Ferris wheel.
 * Built in code, two reusable hearts, one at a time. Off with reduced motion.
 */

export interface WheelHearts {
  group: THREE.Group;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

const HEART_INTERVAL = 7.5;
const HEART_RISE = 2.4;
const HEART_LIFE = 2.6;

function heartShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.9, -0.05, -0.55, 0.75, 0, 0.32);
  s.bezierCurveTo(0.55, 0.75, 0.9, -0.05, 0, -0.5);
  return s;
}

export function createWheelHearts(top: THREE.Vector3, reducedMotion: boolean): WheelHearts {
  const group = new THREE.Group();
  group.position.copy(top);
  const geo = new THREE.ExtrudeGeometry(heartShape(), { depth: 0.12, bevelEnabled: false, curveSegments: 14 });
  geo.center();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xff5c8a,
    emissive: 0x551122,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  group.add(mesh);

  let nextAt = 4;
  let startedAt = -1;

  return {
    group,
    update: (_dt: number, elapsed: number) => {
      if (reducedMotion) {
        mesh.visible = false;
        return;
      }
      if (startedAt < 0 && elapsed >= nextAt) {
        startedAt = elapsed;
      }
      if (startedAt < 0) return;
      const age = elapsed - startedAt;
      if (age >= HEART_LIFE) {
        startedAt = -1;
        nextAt = elapsed + HEART_INTERVAL;
        mesh.visible = false;
        return;
      }
      const k = age / HEART_LIFE;
      mesh.visible = true;
      mesh.position.set(0, 1.2 + HEART_RISE * k, 0);
      const pulse = 1 + 0.12 * Math.sin(age * 9);
      const pop = Math.min(1, age * 4);
      mesh.scale.setScalar(0.9 * pulse * pop);
      mesh.rotation.y = Math.sin(age * 2) * 0.35;
      mat.opacity = Math.min(1, pop) * (1 - k * k);
    },
    dispose: () => {
      group.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}
