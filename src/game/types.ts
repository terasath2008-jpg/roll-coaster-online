export type GamePhase = 'opening' | 'building' | 'riding' | 'complete';

export type CameraMode = 'third' | 'first';

export type CarStyle = 'classic_red' | 'sky_blue' | 'sunny_gold';
export type TreeStyle = 'classic_pine' | 'emerald_meadow' | 'autumn_grove';
export type FerrisStyle = 'carnival_rainbow' | 'sunset_coral' | 'mint_sky';
export type TimeOfDay = 'day' | 'morning' | 'evening' | 'night';

export interface CreatorSettings {
  buildingSpeed: number; // default 5.2, range 2..10
  turningStrength: number; // default 48, range 20..65 (deg/sec)
  rideSpeed: number; // default 13, range 7..22
  gameTitle: string;
  accentColor: string;
  musicEnabled: boolean;
  clickSoundsEnabled: boolean;
  rushSoundsEnabled: boolean;
  completionSoundEnabled: boolean;
  carStyle: CarStyle;
  treeStyle: TreeStyle;
  ferrisStyle: FerrisStyle;
  timeOfDay: TimeOfDay;
}

export const DEFAULT_SETTINGS: CreatorSettings = {
  buildingSpeed: 5.2,
  turningStrength: 48,
  rideSpeed: 13,
  gameTitle: '3D Roller Coaster Builder',
  accentColor: '#86E882',
  musicEnabled: true,
  clickSoundsEnabled: true,
  rushSoundsEnabled: true,
  completionSoundEnabled: true,
  carStyle: 'classic_red',
  treeStyle: 'classic_pine',
  ferrisStyle: 'carnival_rainbow',
  timeOfDay: 'day',
};

export interface SteeringInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackNode {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  bank: number;
  distance: number; // cumulative arc distance from start
}

export interface TrackSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  bank: number;
  pitch: number;
  yaw: number;
}

export type DecorativeAssetKey = 'trees' | 'ferris' | 'car';

export interface DecorativeStatus {
  trees: 'pending' | 'ready' | 'failed';
  ferris: 'pending' | 'ready' | 'failed';
  car: 'pending' | 'ready' | 'failed';
}
