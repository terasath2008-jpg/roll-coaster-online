import * as THREE from 'three';
import { groundHeightAt } from '../game/terrain';

/*
 * Ghost tunnel: a short cartoon rock tunnel over the opening straight of the coaster, so the
 * cars pass through its open ends. The arch sits above the rails with clear room for the car and
 * the rider. Inside it is dark with three friendly, semi-transparent ghosts that drift slowly,
 * each with a soft glow. The ghosts are always gentle; nothing here is scary.
 * Built in code (no model files). The track and the ride camera are not touched.
 */

export interface GhostTunnel {
  group: THREE.Group;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

// The opening straight runs along x = 0 at track height 4.2, from z = 22 down to z = 12.4.
// The tunnel sits on that straight so every ride passes through it.
const TRACK_Y = 4.2;
const TUNNEL_Z = 16.3; // centre of the tunnel along the track
const TUNNEL_LENGTH = 4.6; // open ends at z = 14 and z = 18.6
const ARCH_RADIUS = 3.2; // clear room above the rails for the car and the rider
const WALL_THICK = 0.5;
const ARCH_SEGS = 16;
const GHOST_COUNT = 3;

function archGeometry(radius: number, length: number, segs: number): THREE.BufferGeometry {
  // Half-tube above the rails: the profile runs from one side at track height, over the top, to the other side.
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const phi = (Math.PI * i) / segs;
    const x = -Math.cos(phi) * radius;
    const y = Math.sin(phi) * radius;
    positions.push(x, y, -length / 2);
    positions.push(x, y, length / 2);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(210, 255, 225, 1)');
    g.addColorStop(0.45, 'rgba(160, 240, 200, 0.45)');
    g.addColorStop(1, 'rgba(160, 240, 200, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface GhostRig {
  root: THREE.Group;
  glow: THREE.Sprite;
  phase: number;
  orbitX: number;
  speed: number;
}

export function createGhostTunnel(): GhostTunnel {
  const group = new THREE.Group();
  group.name = 'ghost-tunnel';
  const disposables: Array<{ dispose: () => void }> = [];

  const rockMat = new THREE.MeshLambertMaterial({ color: '#8C8378', flatShading: true, side: THREE.DoubleSide });
  const innerMat = new THREE.MeshBasicMaterial({ color: '#241D3A', side: THREE.DoubleSide });
  const archGeo = archGeometry(ARCH_RADIUS, TUNNEL_LENGTH, ARCH_SEGS);
  const innerGeo = archGeometry(ARCH_RADIUS - 0.05, TUNNEL_LENGTH, ARCH_SEGS);
  const outer = new THREE.Mesh(archGeo, rockMat);
  const inner = new THREE.Mesh(innerGeo, innerMat);
  outer.position.set(0, TRACK_Y, TUNNEL_Z);
  inner.position.set(0, TRACK_Y, TUNNEL_Z);
  group.add(outer, inner);
  disposables.push(archGeo, innerGeo, rockMat, innerMat);

  // Side walls from the grass up to the rails, so the tunnel stands on the ground.
  const groundY = groundHeightAt(0, TUNNEL_Z);
  const wallH = TRACK_Y - groundY;
  const wallGeo = new THREE.BoxGeometry(WALL_THICK, wallH, TUNNEL_LENGTH);
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeo, rockMat);
    wall.position.set(side * ARCH_RADIUS, groundY + wallH / 2, TUNNEL_Z);
    group.add(wall);
  }
  disposables.push(wallGeo);

  // Ghosts: a rounded body, a wavy skirt of three points, and two dark eyes. Low count, flat colours.
  const bodyGeo = new THREE.SphereGeometry(0.42, 12, 9);
  const skirtGeo = new THREE.ConeGeometry(0.16, 0.34, 6);
  const eyeGeo = new THREE.SphereGeometry(0.07, 6, 5);
  const ghostMat = new THREE.MeshBasicMaterial({
    color: '#F2FFF7',
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    fog: false,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#1B2A3A', fog: false });
  const glowMap = glowTexture();
  disposables.push(bodyGeo, skirtGeo, eyeGeo, ghostMat, eyeMat, glowMap);

  const ghosts: GhostRig[] = [];
  for (let i = 0; i < GHOST_COUNT; i++) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, ghostMat);
    body.scale.set(1, 1.1, 0.9);
    body.position.y = 0.42;
    root.add(body);
    for (let k = -1; k <= 1; k++) {
      const spike = new THREE.Mesh(skirtGeo, ghostMat);
      spike.rotation.x = Math.PI;
      spike.position.set(k * 0.27, 0.12, 0);
      root.add(spike);
    }
    for (const ex of [-0.15, 0.15]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(ex, 0.5, 0.36);
      root.add(eye);
    }
    const glowMat = new THREE.SpriteMaterial({
      map: glowMap,
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(2.2, 2.2, 1);
    glow.position.y = 0.4;
    root.add(glow);
    disposables.push(glowMat);
    group.add(root);
    ghosts.push({
      root,
      glow,
      phase: (i / GHOST_COUNT) * Math.PI * 2 + 0.7,
      orbitX: i === 1 ? 0 : i === 0 ? -1.5 : 1.5,
      speed: 0.55 + i * 0.12,
    });
  }

  return {
    group,
    update: (dt, elapsed) => {
      void dt;
      for (const g of ghosts) {
        const t = elapsed * g.speed + g.phase;
        // Slow drift inside the tunnel: side to side, bobbing, and a gentle sway along the tunnel.
        g.root.position.set(
          g.orbitX + Math.sin(t) * 0.45,
          TRACK_Y + 1.85 + Math.sin(t * 1.7) * 0.3,
          TUNNEL_Z + Math.cos(t * 0.8) * 1.1
        );
        g.root.rotation.y = Math.sin(t * 0.9) * 0.35;
        g.glow.material.opacity = 0.3 + 0.1 * Math.sin(elapsed * 2 + g.phase);
      }
    },
    dispose: () => {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
