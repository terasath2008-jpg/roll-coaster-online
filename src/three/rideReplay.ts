import * as THREE from 'three';
import { groundHeightAt, isPointOverIsland } from '../game/terrain';
import type { GamePhase } from '../game/types';

// Auto replay after a ride. While the ride runs, the car's position and orientation are
// recorded once per frame into a small buffer. When "Ride complete" shows, the same run is
// played back once as a separate mode, then the game returns to the normal finished screen.
// The live ride camera is not touched: this module only reads what the car already did.

// About 2.5 minutes at 60 fps. A longer ride replays only its first part.
export const REPLAY_MAX_SAMPLES = 9000;
const REPLAY_DELAY_S = 1.6; // "Ride complete" shows this long before the replay starts
const REPLAY_MAX_SECONDS = 20; // longer rides play faster so the replay stays short
const STRIDE = 8; // per sample: time, x, y, z, qx, qy, qz, qw

export type ReplayStage = 'idle' | 'delay' | 'playing' | 'done';
// start: replay began, end: replay finished, cancel: left the finished screen during a replay
export type ReplayEvent = 'start' | 'end' | 'cancel' | null;

const _tmpQuat = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();

export class RideReplay {
  stage: ReplayStage = 'idle';
  // Car pose for the current replay frame (valid while stage is 'playing').
  readonly pos = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();

  private buf = new Float32Array(REPLAY_MAX_SAMPLES * STRIDE);
  private count = 0;
  private startTime = -1;
  private cursor = 0;
  private clock = 0;
  private speed = 1;
  private delay = 0;
  private duration = 0;

  // Forget the previous ride and start recording a new one.
  beginRide(): void {
    this.count = 0;
    this.startTime = -1;
    this.cursor = 0;
    this.clock = 0;
    this.duration = 0;
    this.stage = 'idle';
  }

  // Store the car's pose for this frame. now is the game's elapsed time in seconds.
  record(now: number, car: THREE.Object3D): void {
    if (this.count >= REPLAY_MAX_SAMPLES) return;
    if (this.startTime < 0) this.startTime = now;
    const i = this.count * STRIDE;
    const p = car.position;
    const q = car.quaternion;
    this.buf[i] = now - this.startTime;
    this.buf[i + 1] = p.x;
    this.buf[i + 2] = p.y;
    this.buf[i + 3] = p.z;
    this.buf[i + 4] = q.x;
    this.buf[i + 5] = q.y;
    this.buf[i + 6] = q.z;
    this.buf[i + 7] = q.w;
    this.count++;
  }

  // Called once per frame with the current phase. Moves the replay through its stages and
  // reports the change, so the canvas can show or hide the track and car.
  step(dt: number, phase: GamePhase): ReplayEvent {
    if (phase !== 'complete') {
      const wasPlaying = this.stage === 'playing';
      this.stage = 'idle';
      return wasPlaying ? 'cancel' : null;
    }

    if (this.stage === 'idle') {
      if (this.count >= 2) {
        this.stage = 'delay';
        this.delay = REPLAY_DELAY_S;
      } else {
        this.stage = 'done';
      }
      return null;
    }

    if (this.stage === 'delay') {
      this.delay -= dt;
      if (this.delay > 0) return null;
      this.stage = 'playing';
      this.cursor = 0;
      this.clock = 0;
      this.duration = this.buf[(this.count - 1) * STRIDE];
      this.speed = Math.max(1, this.duration / REPLAY_MAX_SECONDS);
      this.sample(0);
      return 'start';
    }

    if (this.stage === 'playing') {
      this.clock += dt * this.speed;
      if (this.clock >= this.duration) {
        this.stage = 'done';
        return 'end';
      }
      this.sample(this.clock);
    }
    return null;
  }

  // Tap to skip. Returns true when a replay was playing and has now stopped.
  skip(): boolean {
    if (this.stage !== 'playing') return false;
    this.stage = 'done';
    return true;
  }

  // Pose at a replay time: interpolates position and orientation between recorded frames.
  private sample(time: number): void {
    const n = this.count;
    let i = this.cursor;
    while (i + 1 < n && this.buf[(i + 1) * STRIDE] <= time) i++;
    this.cursor = i;
    const a = i * STRIDE;
    if (i + 1 >= n) {
      this.pos.set(this.buf[a + 1], this.buf[a + 2], this.buf[a + 3]);
      this.quat.set(this.buf[a + 4], this.buf[a + 5], this.buf[a + 6], this.buf[a + 7]);
      return;
    }
    const b = (i + 1) * STRIDE;
    const span = this.buf[b] - this.buf[a];
    const f = span > 0 ? THREE.MathUtils.clamp((time - this.buf[a]) / span, 0, 1) : 0;
    this.pos.set(
      THREE.MathUtils.lerp(this.buf[a + 1], this.buf[b + 1], f),
      THREE.MathUtils.lerp(this.buf[a + 2], this.buf[b + 2], f),
      THREE.MathUtils.lerp(this.buf[a + 3], this.buf[b + 3], f)
    );
    this.quat
      .set(this.buf[a + 4], this.buf[a + 5], this.buf[a + 6], this.buf[a + 7])
      .slerp(_tmpQuat.set(this.buf[b + 4], this.buf[b + 5], this.buf[b + 6], this.buf[b + 7]), f);
  }
}

// Camera for the replay: a follow shot behind and above the recorded car, looking ahead.
export function replayFollowCamera(
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
  camPos: THREE.Vector3,
  look: THREE.Vector3
): void {
  _fwd.set(0, 0, -1).applyQuaternion(quat);
  _up.set(0, 1, 0).applyQuaternion(quat);
  _right.set(1, 0, 0).applyQuaternion(quat);
  camPos.copy(pos).addScaledVector(_fwd, -9).addScaledVector(_up, 3.2).addScaledVector(_right, 1.6);
  const camFloor = isPointOverIsland(camPos.x, camPos.z)
    ? groundHeightAt(camPos.x, camPos.z) + 1.5
    : 1.8;
  if (camPos.y < camFloor) camPos.y = camFloor;
  look.copy(pos).addScaledVector(_fwd, 6).addScaledVector(_up, 0.8);
}
