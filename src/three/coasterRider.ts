import * as THREE from 'three';

/*
 * A small cartoon rider for the coaster car (built in code, no download). Sits in the seat
 * and waves an arm while the ride runs. Car local space: +X right, +Y up, -Z forward.
 */

export interface CoasterRider {
  group: THREE.Group;
  update: (elapsed: number, waving: boolean) => void;
}

export function createCoasterRider(): CoasterRider {
  const group = new THREE.Group();
  const shirtMat = new THREE.MeshStandardMaterial({ color: '#FF8C42', roughness: 0.7 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#F2C29B', roughness: 0.6 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#2B4C7E', roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#3B2A1E', roughness: 0.9 });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // Seated body: legs toward the nose, torso against the backrest, head on top.
  const torsoGeo = new THREE.BoxGeometry(0.42, 0.5, 0.32);
  add(torsoGeo, shirtMat, 0, 0.92, 0.3);
  const legGeo = new THREE.BoxGeometry(0.16, 0.14, 0.5);
  add(legGeo, pantsMat, -0.2, 0.7, -0.08);
  add(legGeo, pantsMat, 0.2, 0.7, -0.08);
  add(new THREE.SphereGeometry(0.17, 12, 10), skinMat, 0, 1.36, 0.3);
  add(new THREE.BoxGeometry(0.34, 0.08, 0.3), hairMat, 0, 1.5, 0.3);

  // Left arm rests on the lap.
  add(new THREE.BoxGeometry(0.12, 0.36, 0.12), shirtMat, -0.27, 0.9, 0.02);

  // Right arm: the shoulder is the pivot, the arm and hand hang from it.
  const shoulder = new THREE.Group();
  shoulder.position.set(0.27, 1.08, 0.3);
  group.add(shoulder);
  add(new THREE.BoxGeometry(0.12, 0.42, 0.12), shirtMat, 0, 0.21, 0, shoulder);
  add(new THREE.SphereGeometry(0.09, 10, 8), skinMat, 0, 0.46, 0, shoulder);

  return {
    group,
    update: (elapsed: number, waving: boolean) => {
      // Waving: the arm swings up and out and back again. Otherwise it rests by the side.
      shoulder.rotation.z = waving ? -0.65 + 0.35 * Math.sin(elapsed * 9) : 0.12;
    },
  };
}
