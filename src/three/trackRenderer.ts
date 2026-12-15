import * as THREE from 'three';
import { groundHeightAt, isPointOverIsland } from '../game/terrain';
import type { TrackNode } from '../game/types';

const MAX_SEGMENTS = 1800;
const RAIL_HALF_WIDTH = 0.44;
const TRACK_RED = '#E63946';
const TRACK_YELLOW = '#FFD166';
const WOOD_COLOR = '#9C663B';

// Module-level reusable math helpers (zero GC inside render loop)
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _negDir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _bankQuat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _basis = new THREE.Matrix4();

interface ConfettiParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  active: boolean;
  life: number;
}

export class TrackRenderer {
  public readonly trackGroup = new THREE.Group();
  public readonly tipArrow: THREE.Group;
  public readonly finishArch: THREE.Group;

  private redRails: THREE.InstancedMesh;
  private yellowRails: THREE.InstancedMesh;
  private redTies: THREE.InstancedMesh;
  private yellowTies: THREE.InstancedMesh;
  private supportLegs: THREE.InstancedMesh;
  private supportBraces: THREE.InstancedMesh;

  private redRailCount = 0;
  private yellowRailCount = 0;
  private redTieCount = 0;
  private yellowTieCount = 0;
  private legCount = 0;
  private braceCount = 0;
  private renderedSegments = 0;

  // Live preview segment from last committed node to current tip
  private liveLeftRail: THREE.Mesh;
  private liveRightRail: THREE.Mesh;

  // Confetti pool
  private confettiMesh: THREE.InstancedMesh;
  private confettiPool: ConfettiParticle[] = [];
  private confettiActive = false;

  private disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    const railGeo = new THREE.CylinderGeometry(0.085, 0.085, 1, 8);
    const tieGeo = new THREE.BoxGeometry(RAIL_HALF_WIDTH * 2 + 0.34, 0.1, 0.2);
    const legGeo = new THREE.CylinderGeometry(0.11, 0.14, 1, 6);
    const braceGeo = new THREE.BoxGeometry(0.95, 0.12, 0.12);

    const redMat = new THREE.MeshStandardMaterial({
      color: TRACK_RED,
      roughness: 0.35,
      metalness: 0.15,
    });
    const yellowMat = new THREE.MeshStandardMaterial({
      color: TRACK_YELLOW,
      roughness: 0.35,
      metalness: 0.15,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: WOOD_COLOR,
      roughness: 0.88,
      metalness: 0.02,
    });

    this.disposables.push(railGeo, tieGeo, legGeo, braceGeo, redMat, yellowMat, woodMat);

    this.redRails = new THREE.InstancedMesh(railGeo, redMat, MAX_SEGMENTS);
    this.yellowRails = new THREE.InstancedMesh(railGeo, yellowMat, MAX_SEGMENTS);
    this.redTies = new THREE.InstancedMesh(tieGeo, redMat, MAX_SEGMENTS);
    this.yellowTies = new THREE.InstancedMesh(tieGeo, yellowMat, MAX_SEGMENTS);
    this.supportLegs = new THREE.InstancedMesh(legGeo, woodMat, MAX_SEGMENTS);
    this.supportBraces = new THREE.InstancedMesh(braceGeo, woodMat, MAX_SEGMENTS);

    for (const im of [
      this.redRails,
      this.yellowRails,
      this.redTies,
      this.yellowTies,
      this.supportLegs,
      this.supportBraces,
    ]) {
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = true;
      im.receiveShadow = true;
      this.trackGroup.add(im);
    }

    // Live tip connecting rails
    this.liveLeftRail = new THREE.Mesh(railGeo, redMat);
    this.liveRightRail = new THREE.Mesh(railGeo, yellowMat);
    this.trackGroup.add(this.liveLeftRail, this.liveRightRail);

    // Growing tip yellow-green directional arrow
    this.tipArrow = this.createTipArrow();
    this.trackGroup.add(this.tipArrow);

    // Playful candy-striped finish arch
    this.finishArch = this.createFinishArch();
    this.finishArch.visible = false;
    this.trackGroup.add(this.finishArch);

    // Confetti pool
    const confGeo = new THREE.BoxGeometry(0.28, 0.04, 0.18);
    const confMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.4,
      metalness: 0.05,
    });
    this.disposables.push(confGeo, confMat);

    const confCount = 150;
    this.confettiMesh = new THREE.InstancedMesh(confGeo, confMat, confCount);
    this.confettiMesh.count = confCount;
    this.confettiMesh.frustumCulled = false;
    this.confettiMesh.visible = false;

    const palette = ['#FF595E', '#FFCA3A', '#8AC926', '#1982C4', '#FF85A1', '#FFFFFF'];
    const c = new THREE.Color();
    for (let i = 0; i < confCount; i++) {
      c.set(palette[i % palette.length]);
      this.confettiMesh.setColorAt(i, c);
      this.confettiPool.push({
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        vrx: 0,
        vry: 0,
        active: false,
        life: 0,
      });
    }
    if (this.confettiMesh.instanceColor) this.confettiMesh.instanceColor.needsUpdate = true;
    scene.add(this.confettiMesh);

    scene.add(this.trackGroup);
  }

  private createTipArrow(): THREE.Group {
    const g = new THREE.Group();
    const arrowMat = new THREE.MeshStandardMaterial({
      color: '#B5F23A',
      emissive: '#4D7C0F',
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.1,
    });
    const outlineMat = new THREE.MeshStandardMaterial({
      color: '#2B2118',
      roughness: 0.6,
    });
    this.disposables.push(arrowMat, outlineMat);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.9, 8), arrowMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.45;
    g.add(shaft);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.85, 8), arrowMat);
    head.rotation.x = -Math.PI / 2;
    head.position.z = -1.2;
    g.add(head);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 6, 16), outlineMat);
    ring.position.z = -0.82;
    g.add(ring);

    return g;
  }

  private createFinishArch(): THREE.Group {
    const g = new THREE.Group();
    const poleH = 4.6;
    const halfSpan = 1.65;

    const whiteMat = new THREE.MeshStandardMaterial({ color: '#FFFDF7', roughness: 0.45 });
    const redMat = new THREE.MeshStandardMaterial({ color: '#E63946', roughness: 0.4 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: '#FFD166', roughness: 0.35 });
    const blueMat = new THREE.MeshStandardMaterial({ color: '#3A86FF', roughness: 0.4 });
    const greenMat = new THREE.MeshStandardMaterial({ color: '#06D6A0', roughness: 0.4 });
    this.disposables.push(whiteMat, redMat, yellowMat, blueMat, greenMat);

    // Candy-striped poles (alternating red & white stacked bands)
    const bandCount = 8;
    const bandH = poleH / bandCount;
    const bandGeo = new THREE.CylinderGeometry(0.18, 0.18, bandH, 12);
    const capGeo = new THREE.SphereGeometry(0.32, 12, 10);

    for (const px of [-halfSpan, halfSpan]) {
      for (let b = 0; b < bandCount; b++) {
        const band = new THREE.Mesh(bandGeo, b % 2 === 0 ? redMat : whiteMat);
        band.position.set(px, (b + 0.5) * bandH, 0);
        band.castShadow = true;
        g.add(band);
      }
      const cap = new THREE.Mesh(capGeo, blueMat);
      cap.position.set(px, poleH + 0.22, 0);
      g.add(cap);
    }

    // Yellow crossbar
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 0.55, 0.56, 0.34), yellowMat);
    crossbar.position.set(0, poleH - 0.35, 0);
    crossbar.castShadow = true;
    g.add(crossbar);

    // Bottom sill tie connecting both candy-striped poles neatly beneath the rails
    const sill = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 0.4, 0.24, 0.36), whiteMat);
    sill.position.set(0, 0.02, 0);
    sill.castShadow = true;
    g.add(sill);

    // Small colorful triangular flags atop the crossbar
    const flagMats = [redMat, blueMat, greenMat, redMat, blueMat];
    const flagGeo = new THREE.ConeGeometry(0.22, 0.55, 4);
    for (let i = 0; i < 5; i++) {
      const fx = -1.1 + i * 0.55;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 6), whiteMat);
      pole.position.set(fx, poleH + 0.18, 0);
      g.add(pole);

      const pennant = new THREE.Mesh(flagGeo, flagMats[i]);
      pennant.position.set(fx + 0.18, poleH + 0.34, 0);
      pennant.rotation.z = -Math.PI / 2;
      g.add(pennant);
    }

    return g;
  }

  public reset(): void {
    this.redRailCount = 0;
    this.yellowRailCount = 0;
    this.redTieCount = 0;
    this.yellowTieCount = 0;
    this.legCount = 0;
    this.braceCount = 0;
    this.renderedSegments = 0;

    for (const im of [
      this.redRails,
      this.yellowRails,
      this.redTies,
      this.yellowTies,
      this.supportLegs,
      this.supportBraces,
    ]) {
      im.count = 0;
      im.instanceMatrix.needsUpdate = true;
    }

    this.trackGroup.visible = true;
    this.finishArch.visible = false;
    this.tipArrow.visible = true;
    this.liveLeftRail.visible = true;
    this.liveRightRail.visible = true;
  }

  public syncNodes(nodes: TrackNode[]): void {
    if (nodes.length < 2) return;

    const totalSegs = nodes.length - 1;
    let dirty = false;

    while (this.renderedSegments < totalSegs && this.renderedSegments < MAX_SEGMENTS - 2) {
      const idx = this.renderedSegments;
      const a = nodes[idx];
      const b = nodes[idx + 1];

      _pA.set(a.x, a.y, a.z);
      _pB.set(b.x, b.y, b.z);
      _dir.subVectors(_pB, _pA);
      const len = _dir.length();
      if (len < 1e-4) {
        this.renderedSegments++;
        continue;
      }
      _dir.divideScalar(len);

      // Compute orthogonal right & up with banking
      _right.crossVectors(_dir, _worldUp);
      if (_right.lengthSq() < 1e-5) _right.set(1, 0, 0);
      else _right.normalize();
      _up.crossVectors(_right, _dir).normalize();

      const avgBank = (a.bank + b.bank) * 0.5;
      _bankQuat.setFromAxisAngle(_dir, avgBank);
      _right.applyQuaternion(_bankQuat);
      _up.applyQuaternion(_bankQuat);

      // Midpoint & orientation for rails (cylinder aligned along Y -> _dir)
      _mid.addVectors(_pA, _pB).multiplyScalar(0.5);
      _basis.makeBasis(_right, _dir, _up);
      _quat.setFromRotationMatrix(_basis);

      const isEven = idx % 2 === 0;
      const radialBias = isEven ? 1.0 : 0.992;
      _scale.set(radialBias, len + 0.01, radialBias);

      // Left rail
      _pA.copy(_mid).addScaledVector(_right, -RAIL_HALF_WIDTH);
      _mat4.compose(_pA, _quat, _scale);
      if (isEven) {
        this.redRails.setMatrixAt(this.redRailCount++, _mat4);
      } else {
        this.yellowRails.setMatrixAt(this.yellowRailCount++, _mat4);
      }

      // Right rail (opposite alternating color)
      _pA.copy(_mid).addScaledVector(_right, RAIL_HALF_WIDTH);
      _mat4.compose(_pA, _quat, _scale);
      if (isEven) {
        this.yellowRails.setMatrixAt(this.yellowRailCount++, _mat4);
      } else {
        this.redRails.setMatrixAt(this.redRailCount++, _mat4);
      }

      // Cross tie at node a (right-handed basis: _right x _up = _negDir)
      _pA.set(a.x, a.y - 0.07, a.z);
      _negDir.copy(_dir).negate();
      _basis.makeBasis(_right, _up, _negDir);
      _quat.setFromRotationMatrix(_basis);
      _scale.set(1, 1, 1);
      _mat4.compose(_pA, _quat, _scale);
      if (isEven) {
        this.redTies.setMatrixAt(this.redTieCount++, _mat4);
      } else {
        this.yellowTies.setMatrixAt(this.yellowTieCount++, _mat4);
      }

      // Wooden support legs beneath suitable sections over the island
      if (idx >= 5 && idx % 3 === 0 && isPointOverIsland(a.x, a.z, 1.5)) {
        const gy = groundHeightAt(a.x, a.z);
        const dropH = a.y - gy;
        if (dropH > 1.8 && dropH < 42) {
          const legH = dropH + 0.35;
          _quat.identity();
          _scale.set(1, legH, 1);

          // Left and right support posts angled slightly below rail width
          for (const side of [-0.42, 0.42]) {
            _pA.set(a.x + _right.x * side, gy - 0.35 + legH * 0.5, a.z + _right.z * side);
            _mat4.compose(_pA, _quat, _scale);
            if (this.legCount < MAX_SEGMENTS) {
              this.supportLegs.setMatrixAt(this.legCount++, _mat4);
            }
          }

          // Cross brace midway up tall supports
          if (dropH > 4.0 && this.braceCount < MAX_SEGMENTS) {
            _pA.set(a.x, gy + dropH * 0.5, a.z);
            _basis.makeBasis(_right, _worldUp, _negDir);
            _quat.setFromRotationMatrix(_basis);
            _scale.set(1, 1, 1);
            _mat4.compose(_pA, _quat, _scale);
            this.supportBraces.setMatrixAt(this.braceCount++, _mat4);
          }
        }
      }

      this.renderedSegments++;
      dirty = true;
    }

    if (dirty) {
      this.redRails.count = this.redRailCount;
      this.yellowRails.count = this.yellowRailCount;
      this.redTies.count = this.redTieCount;
      this.yellowTies.count = this.yellowTieCount;
      this.supportLegs.count = this.legCount;
      this.supportBraces.count = this.braceCount;

      this.redRails.instanceMatrix.needsUpdate = true;
      this.yellowRails.instanceMatrix.needsUpdate = true;
      this.redTies.instanceMatrix.needsUpdate = true;
      this.yellowTies.instanceMatrix.needsUpdate = true;
      this.supportLegs.instanceMatrix.needsUpdate = true;
      this.supportBraces.instanceMatrix.needsUpdate = true;
    }
  }

  public updateTip(
    lastNode: TrackNode,
    tipX: number,
    tipY: number,
    tipZ: number,
    yaw: number,
    pitch: number,
    bank: number,
    elapsed: number
  ): void {
    // Tip arrow pose
    this.tipArrow.position.set(tipX, tipY + 0.38 + Math.sin(elapsed * 5) * 0.06, tipZ);
    this.tipArrow.rotation.order = 'YXZ';
    this.tipArrow.rotation.set(pitch, yaw, bank);

    // Live rail segment from lastNode to current tip
    _pA.set(lastNode.x, lastNode.y, lastNode.z);
    _pB.set(tipX, tipY, tipZ);
    _dir.subVectors(_pB, _pA);
    const len = _dir.length();
    if (len < 0.05) {
      this.liveLeftRail.visible = false;
      this.liveRightRail.visible = false;
      return;
    }
    this.liveLeftRail.visible = true;
    this.liveRightRail.visible = true;

    _dir.divideScalar(len);
    _right.crossVectors(_dir, _worldUp);
    if (_right.lengthSq() < 1e-5) _right.set(1, 0, 0);
    else _right.normalize();
    _up.crossVectors(_right, _dir).normalize();

    _bankQuat.setFromAxisAngle(_dir, bank);
    _right.applyQuaternion(_bankQuat);
    _up.applyQuaternion(_bankQuat);

    _mid.addVectors(_pA, _pB).multiplyScalar(0.5);
    _basis.makeBasis(_right, _dir, _up);
    _quat.setFromRotationMatrix(_basis);

    this.liveLeftRail.position.copy(_mid).addScaledVector(_right, -RAIL_HALF_WIDTH);
    this.liveLeftRail.quaternion.copy(_quat);
    this.liveLeftRail.scale.set(1, len, 1);

    this.liveRightRail.position.copy(_mid).addScaledVector(_right, RAIL_HALF_WIDTH);
    this.liveRightRail.quaternion.copy(_quat);
    this.liveRightRail.scale.set(1, len, 1);
  }

  public placeFinishArch(node: TrackNode): void {
    this.finishArch.position.set(node.x, node.y - 0.15, node.z);
    this.finishArch.rotation.order = 'YXZ';
    this.finishArch.rotation.set(0, node.yaw, 0);
    this.finishArch.visible = true;
    this.tipArrow.visible = false;
    this.liveLeftRail.visible = false;
    this.liveRightRail.visible = false;
  }

  public setTrackVisible(visible: boolean): void {
    this.trackGroup.visible = visible;
  }

  public triggerConfetti(originX: number, originY: number, originZ: number): void {
    this.confettiMesh.visible = true;
    this.confettiActive = true;
    for (let i = 0; i < this.confettiPool.length; i++) {
      const p = this.confettiPool[i];
      const angle = Math.random() * Math.PI * 2;
      const spd = 3.5 + Math.random() * 8.5;
      p.x = originX + (Math.random() - 0.5) * 2.2;
      p.y = originY + 1.5 + Math.random() * 1.5;
      p.z = originZ + (Math.random() - 0.5) * 2.2;
      p.vx = Math.cos(angle) * spd;
      p.vy = 5.5 + Math.random() * 8.5;
      p.vz = Math.sin(angle) * spd;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.vrx = (Math.random() - 0.5) * 10;
      p.vry = (Math.random() - 0.5) * 10;
      p.active = true;
      p.life = 3.6 + Math.random() * 1.2;
    }
  }

  public updateConfetti(dt: number): void {
    if (!this.confettiActive) return;

    let anyAlive = false;
    for (let i = 0; i < this.confettiPool.length; i++) {
      const p = this.confettiPool[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _scale.set(0, 0, 0);
        _mat4.compose(_pA.set(0, -100, 0), _quat.identity(), _scale);
        this.confettiMesh.setMatrixAt(i, _mat4);
        continue;
      }

      anyAlive = true;
      p.vy -= 14.0 * dt;
      p.vx *= 1 - 0.6 * dt;
      p.vz *= 1 - 0.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;

      _pA.set(p.x, p.y, p.z);
      _quat.setFromEuler(new THREE.Euler(p.rx, p.ry, 0));
      _scale.set(1, 1, 1);
      _mat4.compose(_pA, _quat, _scale);
      this.confettiMesh.setMatrixAt(i, _mat4);
    }

    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (!anyAlive) {
      this.confettiActive = false;
      this.confettiMesh.visible = false;
    }
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
