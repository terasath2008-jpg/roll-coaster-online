import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createNightDressing, type NightDressing } from '../three/nightMode';
import { createWheelHearts, type WheelHearts } from '../three/wheelHearts';
import { createAtmosphere, type Atmosphere } from '../three/atmosphere';
import { createNightLights, type NightLights } from '../three/nightLights';
import { createWindGusts, type WindGusts } from '../three/windGusts';
import { createWeather, type Weather } from '../three/weather';
import { createCoasterRider, type CoasterRider } from '../three/coasterRider';
import type { SoundEngine } from '../audio/soundEngine';
import { groundHeightAt, isPointOverIsland } from '../game/terrain';
import {
  createInitialBuilderState,
  createInitialRideState,
  finalizeTrackForRide,
  registerTapImpulse,
  STATION_START,
  sampleTrackAtDistance,
  stepBuilder,
  stepRideSimulation,
  type BuilderState,
  type RideState,
} from '../game/trackMath';
import type {
  CameraMode,
  CreatorSettings,
  DecorativeAssetKey,
  GamePhase,
  SteeringInput,
  TrackNode,
} from '../game/types';
import {
  loadCoasterCarAsync,
  loadFerrisWheelAsync,
  loadPineTreesAsync,
  type CoasterCarController,
  type FerrisWheelController,
  type PineTreesController,
} from '../three/decorativeAssets';
import { createBasicFairground } from '../three/fairgroundWorld';
import { createCircusPandal, type CircusPandalController } from '../three/circusPandal';
import { createAnimals, type AnimalsController } from '../three/animals';
import { createFairProps, type FairPropsController } from '../three/fairProps';
import { createGhostTunnel } from '../three/ghostTunnel';
import { createWalkingVisitors } from '../three/walkingVisitors';
import { loadForestPropsAsync, type ForestPropsController } from '../three/forestProps';
import { TrackRenderer } from '../three/trackRenderer';
import { RideReplay, replayFollowCamera } from '../three/rideReplay';
import { createWalkMode, type WalkModeController } from '../three/walkMode';
import { createTrainRace, type TrainRace } from '../three/trainRace';

export interface CoasterCanvasHandle {
  fitView: () => void;
  finishBuilding: () => void;
  rideAgain: () => void;
  startOver: () => void;
  zoomBy: (delta: number) => void;
  triggerTap: (dir: keyof SteeringInput) => void;
  setHoldInput: (dir: keyof SteeringInput, active: boolean) => void;
  skipReplay: () => void;
  setWalkMode: (on: boolean) => void;
  setWalkStick: (x: number, y: number) => void;
}

interface CoasterCanvasProps {
  phase: GamePhase;
  cameraMode: CameraMode;
  settings: CreatorSettings;
  reducedMotion: boolean;
  soundEngine: SoundEngine;
  onPhaseChange: (phase: GamePhase) => void;
  onPieceCountChange: (count: number) => void;
  onRideComplete: (piecesRidden: number) => void;
  onRideStatusText: (text: string) => void;
  onSpeedStreakChange: (intensity: number) => void;
  onDecorativeFailure: (asset: DecorativeAssetKey) => void;
  onBasicReady: () => void;
  onReplayChange: (active: boolean) => void;
}

// Reusable scratch math objects (zero GC in animation loop)
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _carDir = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _carUp = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _bankQuat = new THREE.Quaternion();
const _basis = new THREE.Matrix4();

// Start view: the camera sits where the opening shot begins and looks at the Ferris wheel.
// While the track is still near the station (within START_FRAME_DISTANCE) the view stays on the wheel.
const START_FRAME_DISTANCE = 40;
const _startCamPos = new THREE.Vector3(0, 9.7, 32.5);
const _wheelCenter = new THREE.Vector3();
const _fitFwd = new THREE.Vector3();
const _fitRight = new THREE.Vector3();
const _fitUp = new THREE.Vector3();
const _fitRel = new THREE.Vector3();

// Smallest vertical field of view (degrees) that keeps every corner of the box inside the frame,
// for a camera at _startCamPos looking at the box centre. Also sets _wheelCenter to that centre.
function startFrameFov(box: THREE.Box3, aspect: number): number {
  box.getCenter(_wheelCenter);
  _fitFwd.subVectors(_wheelCenter, _startCamPos).normalize();
  _fitRight.crossVectors(_fitFwd, _worldUp).normalize();
  _fitUp.crossVectors(_fitRight, _fitFwd).normalize();
  let tanV = 0;
  let tanH = 0;
  for (let i = 0; i < 8; i++) {
    _fitRel.set(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z
    );
    _fitRel.sub(_startCamPos);
    const depth = _fitRel.dot(_fitFwd);
    if (depth <= 0.1) return 60;
    tanV = Math.max(tanV, Math.abs(_fitRel.dot(_fitUp)) / depth);
    tanH = Math.max(tanH, Math.abs(_fitRel.dot(_fitRight)) / depth);
  }
  // Horizontal field of view = vertical one scaled by the aspect ratio; keep a small margin.
  const tanHalf = Math.max(tanV, tanH / Math.max(aspect, 0.05)) * 1.1;
  return THREE.MathUtils.clamp(2 * Math.atan(tanHalf) * THREE.MathUtils.RAD2DEG, 40, 100);
}

export const CoasterCanvas = forwardRef<CoasterCanvasHandle, CoasterCanvasProps>(
  function CoasterCanvas(props, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);

    const phaseRef = useRef<GamePhase>(props.phase);
    // Free walk mode (building phase only): the walker's controller and on/off flag.
    const walkRef = useRef<WalkModeController | null>(null);
    const walkingRef = useRef(false);
    const cameraModeRef = useRef<CameraMode>(props.cameraMode);
    const settingsRef = useRef<CreatorSettings>(props.settings);
    const reducedMotionRef = useRef<boolean>(props.reducedMotion);
    const callbacksRef = useRef(props);

    phaseRef.current = props.phase;
    cameraModeRef.current = props.cameraMode;
    settingsRef.current = props.settings;
    reducedMotionRef.current = props.reducedMotion;
    callbacksRef.current = props;

    // Mutable simulation refs
    const builderRef = useRef<BuilderState>(createInitialBuilderState());
    const finalizedNodesRef = useRef<TrackNode[]>([]);
    const finishArchDistRef = useRef<number>(0);
    const totalTrackDistRef = useRef<number>(0);
    const riddenPiecesRef = useRef<number>(0);
    const rideRef = useRef<RideState | null>(null);
    const rideReplayRef = useRef<RideReplay>(new RideReplay());

    const inputRef = useRef<SteeringInput>({
      left: false,
      right: false,
      up: false,
      down: false,
    });

    // Camera zoom & orbit state
    const zoomOffsetRef = useRef<number>(0); // -6 (zoomed in) to +14 (zoomed out)
    const orbitYawRef = useRef<number>(0);
    const orbitPitchRef = useRef<number>(0.38);

    // Three.js object refs for imperative updates
    const trackRendererRef = useRef<TrackRenderer | null>(null);
    const nightDressingRef = useRef<NightDressing | null>(null);
    const wheelHeartsRef = useRef<WheelHearts | null>(null);
    const atmosphereRef = useRef<Atmosphere | null>(null);
    const nightLightsRef = useRef<NightLights | null>(null);
    const windRef = useRef<WindGusts | null>(null);
    const weatherRef = useRef<Weather | null>(null);
    const riderRef = useRef<CoasterRider | null>(null);
    const trainRaceRef = useRef<TrainRace | null>(null);
    const treesCtrlRef = useRef<PineTreesController | null>(null);
    const ferrisCtrlRef = useRef<FerrisWheelController | null>(null);
    const forestCtrlRef = useRef<ForestPropsController | null>(null);
    const carCtrlRef = useRef<CoasterCarController | null>(null);
    const circusCtrlRef = useRef<CircusPandalController | null>(null);
    const animalsCtrlRef = useRef<AnimalsController | null>(null);
    const fairPropsCtrlRef = useRef<FairPropsController | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const startFrameBoxRef = useRef<THREE.Box3 | null>(null);
    const startBlendRef = useRef<number>(1);
    const fitViewRef = useRef<() => void>(() => {});

    // Track, glow and car are hidden after a ride; the replay shows them again while it plays.
    const setReplayScenery = (on: boolean) => {
      trackRendererRef.current?.setTrackVisible(on);
      nightDressingRef.current?.setTrackLightsVisible(on);
      atmosphereRef.current?.setTrackGlowVisible(on);
      if (carCtrlRef.current) carCtrlRef.current.group.visible = on;
    };

    // Sync appearance changes immediately when creator settings update
    useEffect(() => {
      treesCtrlRef.current?.setStyle(props.settings.treeStyle);
    }, [props.settings.treeStyle]);

    useEffect(() => {
      ferrisCtrlRef.current?.setStyle(props.settings.ferrisStyle);
    }, [props.settings.ferrisStyle]);

    useEffect(() => {
      const night = props.settings.timeOfDay === 'night';
      nightDressingRef.current?.setActive(night);
      nightLightsRef.current?.setActive(night);
      atmosphereRef.current?.setTimeOfDay(props.settings.timeOfDay);
    }, [props.settings.timeOfDay]);

    useEffect(() => {
      carCtrlRef.current?.setStyle(props.settings.carStyle);
    }, [props.settings.carStyle]);

    useImperativeHandle(ref, () => ({
      fitView: () => {
        fitViewRef.current();
      },
      setWalkMode: (on) => {
        if (on && phaseRef.current !== 'building') return;
        walkingRef.current = on;
        walkRef.current?.setActive(on);
        inputRef.current = { left: false, right: false, up: false, down: false };
        document.body.dataset.walk = on ? 'on' : 'off';
      },

      setWalkStick: (x, y) => {
        walkRef.current?.setStick(x, y);
      },

      finishBuilding: () => {
        if (phaseRef.current !== 'building') return;
        walkingRef.current = false;
        walkRef.current?.setActive(false);
        document.body.dataset.walk = 'off';
        inputRef.current = { left: false, right: false, up: false, down: false };

        const finalized = finalizeTrackForRide(builderRef.current);
        finalizedNodesRef.current = finalized.nodes;
        finishArchDistRef.current = finalized.finishArchDistance;
        totalTrackDistRef.current = finalized.totalTrackDistance;
        riddenPiecesRef.current = finalized.riddenPiecesCount;

        const tr = trackRendererRef.current;
        if (tr) {
          tr.syncNodes(finalized.nodes);
          nightDressingRef.current?.setTrackNodes(finalized.nodes);
          atmosphereRef.current?.setTrackNodes(finalized.nodes);
          // Place arch at finishArchDistance node
          const archNode = finalized.nodes.find((n) => n.distance >= finalized.finishArchDistance) ??
            finalized.nodes[finalized.nodes.length - 1];
          tr.placeFinishArch(archNode);
          tr.setTrackVisible(true);
        }
        nightDressingRef.current?.setTrackLightsVisible(true);
        atmosphereRef.current?.setTrackGlowVisible(true);

        rideRef.current = createInitialRideState(
          finalized.finishArchDistance,
          finalized.totalTrackDistance,
          settingsRef.current.rideSpeed
        );

        if (carCtrlRef.current) {
          carCtrlRef.current.group.visible = cameraModeRef.current !== 'first';
        }

        callbacksRef.current.onRideStatusText('On the ride');
        callbacksRef.current.onPhaseChange('riding');
        callbacksRef.current.soundEngine.playRush(0.95);
      },

      rideAgain: () => {
        if (finalizedNodesRef.current.length < 2) return;
        const tr = trackRendererRef.current;
        if (tr) {
          tr.setTrackVisible(true);
          nightDressingRef.current?.setTrackLightsVisible(true);
          atmosphereRef.current?.setTrackGlowVisible(true);
          const archNode =
            finalizedNodesRef.current.find((n) => n.distance >= finishArchDistRef.current) ??
            finalizedNodesRef.current[finalizedNodesRef.current.length - 1];
          tr.placeFinishArch(archNode);
        }

        rideRef.current = createInitialRideState(
          finishArchDistRef.current,
          totalTrackDistRef.current,
          settingsRef.current.rideSpeed
        );

        if (carCtrlRef.current) {
          carCtrlRef.current.group.visible = cameraModeRef.current !== 'first';
        }

        callbacksRef.current.onRideStatusText('On the ride');
        callbacksRef.current.onPhaseChange('riding');
        callbacksRef.current.soundEngine.playRush(0.95);
      },

      startOver: () => {
        inputRef.current = { left: false, right: false, up: false, down: false };
        const fresh = createInitialBuilderState();
        builderRef.current = fresh;
        finalizedNodesRef.current = [];
        rideRef.current = null;
        orbitYawRef.current = 0;
        orbitPitchRef.current = 0.38;
        zoomOffsetRef.current = 0;

        const tr = trackRendererRef.current;
        if (tr) {
          tr.reset();
          tr.syncNodes(fresh.nodes);
          nightDressingRef.current?.setTrackNodes(fresh.nodes);
          atmosphereRef.current?.setTrackNodes(fresh.nodes);
          const last = fresh.nodes[fresh.nodes.length - 1];
          tr.updateTip(last, fresh.x, fresh.y, fresh.z, fresh.yaw, fresh.pitch, fresh.bank, 0);
        }

        if (carCtrlRef.current) {
          carCtrlRef.current.group.visible = true;
          carCtrlRef.current.group.position.set(fresh.nodes[0].x, fresh.nodes[0].y, fresh.nodes[0].z);
          carCtrlRef.current.group.rotation.set(0, 0, 0);
        }

        callbacksRef.current.onSpeedStreakChange(0);
        callbacksRef.current.onPieceCountChange(fresh.piecesCount);
        callbacksRef.current.onPhaseChange('building');
      },

      zoomBy: (delta: number) => {
        zoomOffsetRef.current = THREE.MathUtils.clamp(zoomOffsetRef.current + delta, -6, 14);
      },

      triggerTap: (dir: keyof SteeringInput) => {
        registerTapImpulse(builderRef.current, dir);
      },

      setHoldInput: (dir: keyof SteeringInput, active: boolean) => {
        inputRef.current[dir] = active;
      },

      skipReplay: () => {
        if (rideReplayRef.current.skip()) {
          setReplayScenery(false);
          callbacksRef.current.onReplayChange(false);
        }
      },
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      // Detect software WebGL (SwiftShader / llvmpipe / headless) from GPU renderer string
      const isSoftwareGl = (() => {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      })();

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.94;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      sceneRef.current = scene;
      scene.background = new THREE.Color('#C8EBFF');
      const fog = new THREE.Fog('#CBEBFF', 115, 290);
      scene.fog = fog;

      // Night mode (off by default): stars, string lights and fireworks, toggled in settings.
      const nightDressing = createNightDressing();
      nightDressing.setActive(settingsRef.current.timeOfDay === 'night');
      scene.add(nightDressing.group);
      nightDressingRef.current = nightDressing;

      // Mist and track glow, the morning sky, and the night-only moon, tents and wheel windows.
      const atmosphere = createAtmosphere();
      scene.add(atmosphere.group);
      atmosphereRef.current = atmosphere;
      const nightLights = createNightLights();
      nightLights.setActive(settingsRef.current.timeOfDay === 'night');
      scene.add(nightLights.group);
      nightLightsRef.current = nightLights;
      windRef.current = createWindGusts(() => reducedMotionRef.current);

      // Rain day (rolled once at page start; the player cannot choose it) and the rainbow after it.
      const weather = createWeather((level) => atmosphereRef.current?.setRainLevel(level));
      scene.add(weather.group);
      weatherRef.current = weather;

      // Studio PBR reflection environment on every device
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.42;
      pmremGenerator.dispose();

      // Warm sunlight key light + cool sky/ground HemisphereLight fill
      const hemi = new THREE.HemisphereLight('#A8E0FF', '#4C8B35', 0.48);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight('#FFF1CE', 1.15);
      sun.position.set(42, 68, 36);
      sun.castShadow = !isSoftwareGl;
      sun.shadow.mapSize.width = 1024;
      sun.shadow.mapSize.height = 1024;
      const d = 65;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.camera.near = 5;
      sun.shadow.camera.far = 175;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.02;
      scene.add(sun);
      atmosphereRef.current?.attachLights(sun, hemi, fog);
      atmosphereRef.current?.setTimeOfDay(settingsRef.current.timeOfDay);

      const rimLight = new THREE.DirectionalLight('#BDE8FF', 0.45);
      rimLight.position.set(-45, 28, -50);
      scene.add(rimLight);

      const camera = new THREE.PerspectiveCamera(
        60,
        (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
        0.2,
        420
      );

      // Basic fairground + initial track ready immediately
      const fairground = createBasicFairground(scene);
      const trackRenderer = new TrackRenderer(scene);
      trackRendererRef.current = trackRenderer;
      trackRenderer.syncNodes(builderRef.current.nodes);
      nightDressingRef.current?.setTrackNodes(builderRef.current.nodes);
      atmosphereRef.current?.setTrackNodes(builderRef.current.nodes);

      const initialLast = builderRef.current.nodes[builderRef.current.nodes.length - 1];
      trackRenderer.updateTip(
        initialLast,
        builderRef.current.x,
        builderRef.current.y,
        builderRef.current.z,
        builderRef.current.yaw,
        builderRef.current.pitch,
        builderRef.current.bank,
        0
      );

      // Initial camera framing behind starting tip looking across fairground toward Ferris wheel
      camera.position.set(0, builderRef.current.y + 5.5, builderRef.current.z + 10.5);
      camera.lookAt(0, builderRef.current.y + 0.5, builderRef.current.z - 12);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // Signal immediately that basic fairground is ready
      callbacksRef.current.onBasicReady();

      // Load decorative objects independently in the background without blocking or resetting construction
      let mounted = true;

      loadPineTreesAsync(settingsRef.current.treeStyle)
        .then((ctrl) => {
          if (!mounted) {
            ctrl.dispose();
            return;
          }
          treesCtrlRef.current = ctrl;
          scene.add(ctrl.group);
        })
        .catch(() => {
          if (mounted) callbacksRef.current.onDecorativeFailure('trees');
        });

      // Forest dressing (CC0 GLB props). Optional: a failed model just leaves that prop out.
      loadForestPropsAsync()
        .then((ctrl) => {
          if (!mounted) {
            ctrl.dispose();
            return;
          }
          forestCtrlRef.current = ctrl;
          windRef.current?.attach(ctrl.group);
          scene.add(ctrl.group);
        })
        .catch(() => {});

      loadFerrisWheelAsync(settingsRef.current.ferrisStyle)
        .then((ctrl) => {
          if (!mounted) {
            ctrl.dispose();
            return;
          }
          ferrisCtrlRef.current = ctrl;
          scene.add(ctrl.group);
          // Whole-wheel box (padded a little) used to frame the start view; textures are untouched.
          const rawWheelBox = new THREE.Box3().setFromObject(ctrl.group);
          const wheelBox = rawWheelBox.clone();
          wheelBox.expandByScalar(1.5);
          startFrameBoxRef.current = wheelBox;
          // Small heart that drifts up from just above the top of the wheel now and then.
          const wheelTop = new THREE.Vector3(
            (rawWheelBox.min.x + rawWheelBox.max.x) / 2,
            rawWheelBox.max.y + 0.6,
            (rawWheelBox.min.z + rawWheelBox.max.z) / 2
          );
          const hearts = createWheelHearts(wheelTop, reducedMotionRef.current);
          scene.add(hearts.group);
          wheelHeartsRef.current = hearts;
          nightDressingRef.current?.setWheel(ctrl.group);
          nightLightsRef.current?.setWheel(ctrl.group);
          atmosphereRef.current?.setSunrise(rawWheelBox.getCenter(new THREE.Vector3()), _startCamPos);
        })
        .catch(() => {
          if (mounted) callbacksRef.current.onDecorativeFailure('ferris');
        });

      loadCoasterCarAsync(settingsRef.current.carStyle)
        .then((ctrl) => {
          if (!mounted) {
            ctrl.dispose();
            return;
          }
          carCtrlRef.current = ctrl;
          const startNode = builderRef.current.nodes[0];
          ctrl.group.position.set(startNode.x, startNode.y, startNode.z);
          scene.add(ctrl.group);
          // A cartoon rider in the seat, who waves while the ride runs.
          const rider = createCoasterRider();
          ctrl.group.add(rider.group);
          riderRef.current = rider;
        })
        .catch(() => {
          if (mounted) callbacksRef.current.onDecorativeFailure('car');
        });

      // Cartoon circus big top, built in code (no download), on open ground by the wheel.
      const circus = createCircusPandal();
      circusCtrlRef.current = circus;
      scene.add(circus.group);

      // Cartoon birds, cows and goats, built in code (no download), spread around the meadow.
      const animals = createAnimals();
      animalsCtrlRef.current = animals;
      scene.add(animals.group);

      // Small cartoon fair props (carousel, kulfi cart, pond, kite, balloon stall, picnic mat).
      const fairProps = createFairProps();
      fairPropsCtrlRef.current = fairProps;
      scene.add(fairProps.group);

      // Ghost tunnel over the opening straight (friendly ghosts), and three cartoon visitors on the east path.
      const ghostTunnel = createGhostTunnel();
      scene.add(ghostTunnel.group);
      const walkingVisitors = createWalkingVisitors();
      scene.add(walkingVisitors.group);

      // Cartoon train race: a second train runs beside a straight part of the coaster (visual only).
      const trainRace = createTrainRace();
      trainRaceRef.current = trainRace;
      scene.add(trainRace.group);

      // Free walk mode controller (on foot, separate from the ride).
      const walk = createWalkMode();
      walkRef.current = walk;

      // Orbit drag & pinch-to-zoom pointer handlers on canvas
      let isDragging = false;
      let lastPointerX = 0;
      let lastPointerY = 0;
      const activePointers = new Map<number, { x: number; y: number }>();
      let prevPinchDist = 0;

      const onPointerDown = (e: PointerEvent) => {
        callbacksRef.current.soundEngine.unlock();
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activePointers.size === 1) {
          isDragging = true;
          lastPointerX = e.clientX;
          lastPointerY = e.clientY;
        } else if (activePointers.size === 2) {
          isDragging = false;
          const pts = Array.from(activePointers.values());
          prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          if (prevPinchDist > 0) {
            const delta = (prevPinchDist - dist) * 0.04;
            zoomOffsetRef.current = THREE.MathUtils.clamp(zoomOffsetRef.current + delta, -6, 14);
          }
          prevPinchDist = dist;
          return;
        }

        if (isDragging && walkingRef.current && phaseRef.current === 'building') {
          const wx = e.clientX - lastPointerX;
          const wy = e.clientY - lastPointerY;
          lastPointerX = e.clientX;
          lastPointerY = e.clientY;
          walkRef.current?.look(wx, wy);
          return;
        }

        if (isDragging && phaseRef.current === 'building' && cameraModeRef.current === 'third') {
          const dx = e.clientX - lastPointerX;
          const dy = e.clientY - lastPointerY;
          lastPointerX = e.clientX;
          lastPointerY = e.clientY;
          orbitYawRef.current -= dx * 0.0065;
          orbitPitchRef.current = THREE.MathUtils.clamp(
            orbitPitchRef.current + dy * 0.005,
            0.08,
            1.15
          );
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) prevPinchDist = 0;
        if (activePointers.size === 0) isDragging = false;
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        zoomOffsetRef.current = THREE.MathUtils.clamp(
          zoomOffsetRef.current + e.deltaY * 0.01,
          -6,
          14
        );
      };

      const domEl = renderer.domElement;
      domEl.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      domEl.addEventListener('wheel', onWheel, { passive: false });

      // Keyboard arrow support + blur reset
      const keyMap: Record<string, keyof SteeringInput> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
      };

      // Walk keys (WASD or arrows) while walking on foot.
      const walkKeyMap: Record<string, 'forward' | 'back' | 'left' | 'right'> = {
        w: 'forward',
        arrowup: 'forward',
        s: 'back',
        arrowdown: 'back',
        a: 'left',
        arrowleft: 'left',
        d: 'right',
        arrowright: 'right',
      };

      const onKeyDown = (e: KeyboardEvent) => {
        const walkKey = walkKeyMap[e.key.toLowerCase()];
        if (walkingRef.current && walkKey) {
          const wtag = (e.target as HTMLElement | null)?.tagName;
          if (wtag === 'INPUT' || wtag === 'TEXTAREA' || wtag === 'SELECT') return;
          e.preventDefault();
          walkRef.current?.setKey(walkKey, true);
          return;
        }
        const dir = keyMap[e.key];
        if (!dir) return;
        if (phaseRef.current !== 'building') return;
        // Ignore if user is typing inside Settings text input
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        e.preventDefault();
        callbacksRef.current.soundEngine.unlock();
        if (!inputRef.current[dir]) {
          registerTapImpulse(builderRef.current, dir);
          callbacksRef.current.soundEngine.playClick(dir === 'up' ? 1.15 : dir === 'down' ? 0.88 : 1.0);
          callbacksRef.current.soundEngine.vibrate(10);
        }
        inputRef.current[dir] = true;
      };

      const onKeyUp = (e: KeyboardEvent) => {
        const walkKey = walkKeyMap[e.key.toLowerCase()];
        if (walkKey) walkRef.current?.setKey(walkKey, false);
        const dir = keyMap[e.key];
        if (!dir) return;
        inputRef.current[dir] = false;
      };

      const clearHeldInputs = () => {
        inputRef.current = { left: false, right: false, up: false, down: false };
        walkRef.current?.setStick(0, 0);
        walkRef.current?.setKey('forward', false);
        walkRef.current?.setKey('back', false);
        walkRef.current?.setKey('left', false);
        walkRef.current?.setKey('right', false);
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', clearHeldInputs);

      // Resize observer for mobile rotation / viewport changes
      const handleResize = () => {
        if (!container) return;
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      const resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
      window.addEventListener('resize', handleResize);
      document.addEventListener('fullscreenchange', handleResize);
      fitViewRef.current = handleResize;

      // WebGL context safety
      const onContextLost = (e: Event) => {
        e.preventDefault();
      };
      domEl.addEventListener('webglcontextlost', onContextLost);

      // Animation loop (paced with afterDraw on software WebGL, rAF on GPU)
      let frameId = 0;
      let lastTime = performance.now();
      let elapsed = 0;
      let finishArchBannerTimer = 0;
      let wahooCooldown = 0;
      let wasBigBank = false;
      let replayPrevPhase: GamePhase = 'opening';
      let lastReportedPieces = builderRef.current.piecesCount;
      let lastStreakIntensity = 0;
      const smoothLook = new THREE.Vector3(0, builderRef.current.y + 0.5, builderRef.current.z - 12);

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (!mounted) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      const tick = () => {
        if (!mounted) return;

        const now = performance.now();
        const rawDt = (now - lastTime) / 1000;
        lastTime = now;
        const dt = Math.min(Math.max(rawDt, 0.001), isSoftwareGl ? 0.14 : 0.05);
        elapsed += dt;

        // Ambient world motion (clouds + Ferris wheel + confetti)
        fairground.update(dt, elapsed);
        ferrisCtrlRef.current?.update(dt);
        wheelHeartsRef.current?.update(dt, elapsed);
        nightDressingRef.current?.update(dt, elapsed);
        nightLightsRef.current?.update(dt, elapsed);
        atmosphereRef.current?.update(dt, elapsed);
        windRef.current?.update(dt, elapsed);
        weatherRef.current?.update(dt, elapsed);
        ghostTunnel.update(dt, elapsed);
        walkingVisitors.update(dt, elapsed, weatherRef.current?.rainDay ?? false);
        trackRenderer.updateConfetti(dt);

        const curPhase = phaseRef.current;
        const curCamMode = cameraModeRef.current;
        const curSettings = settingsRef.current;

        // Auto replay bookkeeping (the ride itself and its camera are unchanged).
        if (curPhase === 'riding' && replayPrevPhase !== 'riding') rideReplayRef.current.beginRide();
        replayPrevPhase = curPhase;
        const replayEvent = rideReplayRef.current.step(dt, curPhase);
        if (replayEvent === 'start') {
          setReplayScenery(true);
          callbacksRef.current.onReplayChange(true);
        } else if (replayEvent === 'end') {
          setReplayScenery(false);
          callbacksRef.current.onReplayChange(false);
        } else if (replayEvent === 'cancel') {
          callbacksRef.current.onReplayChange(false);
        }

        if (walkingRef.current && curPhase === 'building' && walkRef.current) {
          // Walking on foot: the track stays as it is and the camera follows the visitor.
          walkRef.current.update(dt, camera, builderRef.current.nodes, animalsCtrlRef.current?.grazerSpots() ?? []);
          const wp = walkRef.current.pose();
          document.body.dataset.walkPose = `${wp.x.toFixed(2)},${wp.y.toFixed(2)},${wp.z.toFixed(2)},${wp.ground.toFixed(2)},${wp.yaw.toFixed(3)}`;
        } else if (curPhase === 'building') {
          const b = builderRef.current;
          let rem = dt;
          let added = 0;
          while (rem > 0) {
            const sub = Math.min(rem, 0.04);
            added += stepBuilder(
              b,
              inputRef.current,
              sub,
              curSettings.buildingSpeed,
              curSettings.turningStrength
            );
            rem -= sub;
          }
          if (added > 0) {
            trackRenderer.syncNodes(b.nodes);
            nightDressingRef.current?.setTrackNodes(b.nodes);
            if (b.piecesCount !== lastReportedPieces) {
              lastReportedPieces = b.piecesCount;
              callbacksRef.current.onPieceCountChange(b.piecesCount);
            }
          }
          const lastNode = b.nodes[b.nodes.length - 1];
          trackRenderer.updateTip(lastNode, b.x, b.y, b.z, b.yaw, b.pitch, b.bank, elapsed);

          // Update camera for building
          const fwdX = -Math.sin(b.yaw) * Math.cos(b.pitch);
          const fwdY = Math.sin(b.pitch);
          const fwdZ = -Math.cos(b.yaw) * Math.cos(b.pitch);

          if (curCamMode === 'third') {
            const dist = Math.max(4.5, 11.5 + zoomOffsetRef.current);
            const totalYaw = b.yaw + orbitYawRef.current;
            const horiz = Math.cos(orbitPitchRef.current) * dist;
            const vert = Math.sin(orbitPitchRef.current) * dist + 1.4;

            _camTargetPos.set(
              b.x + Math.sin(totalYaw) * horiz,
              b.y + vert,
              b.z + Math.cos(totalYaw) * horiz
            );

            // Keep camera above ground
            const camFloor = isPointOverIsland(_camTargetPos.x, _camTargetPos.z)
              ? groundHeightAt(_camTargetPos.x, _camTargetPos.z) + 1.8
              : 2.0;
            if (_camTargetPos.y < camFloor) _camTargetPos.y = camFloor;

            _camTargetLook.set(b.x + fwdX * 5.0, b.y + fwdY * 3.0 + 0.4, b.z + fwdZ * 5.0);
            let targetFov = 58;

            // Start view: keep the whole Ferris wheel in frame while the track is still near the station.
            const startBox = startFrameBoxRef.current;
            const nearStation =
              Math.hypot(b.x - STATION_START.x, b.z - STATION_START.z) < START_FRAME_DISTANCE;
            startBlendRef.current = THREE.MathUtils.damp(
              startBlendRef.current,
              startBox && nearStation ? 1 : 0,
              2.5,
              dt
            );
            const startBlend = startBlendRef.current;
            if (startBox && startBlend > 0.002) {
              const startFov = startFrameFov(startBox, camera.aspect);
              _camTargetPos.lerp(_startCamPos, startBlend);
              _camTargetLook.lerp(_wheelCenter, startBlend);
              targetFov = THREE.MathUtils.lerp(targetFov, startFov, startBlend);
            }
            if (Math.abs(camera.fov - targetFov) > 0.1) {
              camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
              camera.updateProjectionMatrix();
            }
          } else {
            // 1st Person Construction View: just above and ahead of growing tip
            _camTargetPos.set(b.x + fwdX * 0.45, b.y + 1.25, b.z + fwdZ * 0.45);
            _camTargetLook.set(b.x + fwdX * 16, b.y + 1.25 + fwdY * 14, b.z + fwdZ * 16);
            const targetFov = THREE.MathUtils.clamp(68 + zoomOffsetRef.current * 1.4, 46, 86);
            if (Math.abs(camera.fov - targetFov) > 0.1) {
              camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
              camera.updateProjectionMatrix();
            }
          }

          const camLerp = 1 - Math.exp(-7.5 * dt);
          camera.position.lerp(_camTargetPos, camLerp);
          smoothLook.lerp(_camTargetLook, camLerp);
          camera.lookAt(smoothLook);
        } else if (curPhase === 'riding' && rideRef.current) {
          const ride = rideRef.current;
          const nodes = finalizedNodesRef.current;
          let rem = dt;
          let ev = stepRideSimulation(ride, nodes, 0, curSettings.rideSpeed);
          let passedArch = false;
          let enteredDownhill = false;
          let finishedRide = false;
          while (rem > 0) {
            const sub = Math.min(rem, 0.04);
            ev = stepRideSimulation(ride, nodes, sub, curSettings.rideSpeed);
            if (ev.justPassedArch) passedArch = true;
            if (ev.justEnteredFastDownhill) enteredDownhill = true;
            if (ev.justFinished) finishedRide = true;
            rem -= sub;
          }
          const s = ev.sample;

          if (enteredDownhill) {
            callbacksRef.current.soundEngine.playRush(1.0);
          }

          // Wahoo and confetti when the car leans hard into a big banked turn (once per turn).
          wahooCooldown = Math.max(0, wahooCooldown - dt);
          const bigBank = Math.abs(ride.bank) > 0.3;
          if (bigBank && !wasBigBank && wahooCooldown <= 0) {
            wahooCooldown = 5;
            if (!reducedMotionRef.current) {
              trackRenderer.triggerConfetti(s.x, s.y, s.z);
            }
            callbacksRef.current.soundEngine.playWahoo();
          }
          wasBigBank = bigBank;

          if (passedArch) {
            finishArchBannerTimer = 1.4;
            callbacksRef.current.onRideStatusText('Finish line!');
          } else if (finishArchBannerTimer > 0) {
            finishArchBannerTimer -= dt;
          }

          // Speed streaks intensity during faster sections (stronger in 1st person)
          const excess = Math.max(0, (ride.speed - curSettings.rideSpeed * 1.08) / 8);
          const targetStreaks = Math.min(1, excess * (curCamMode === 'first' ? 1.15 : 0.55));
          if (Math.abs(targetStreaks - lastStreakIntensity) > 0.04) {
            lastStreakIntensity = targetStreaks;
            callbacksRef.current.onSpeedStreakChange(targetStreaks);
          }

          // Position and orient coaster car along exact track tangent & bank
          _carDir.set(s.tx, s.ty, s.tz).normalize();
          _carRight.crossVectors(_carDir, _worldUp);
          if (_carRight.lengthSq() < 1e-5) _carRight.set(1, 0, 0);
          else _carRight.normalize();
          _carUp.crossVectors(_carRight, _carDir).normalize();

          _bankQuat.setFromAxisAngle(_carDir, ride.bank);
          _carRight.applyQuaternion(_bankQuat);
          _carUp.applyQuaternion(_bankQuat);

          if (carCtrlRef.current) {
            const car = carCtrlRef.current.group;
            car.visible = curCamMode !== 'first';
            car.position.set(s.x, s.y, s.z);
            // Car local -Z is forward, +X is right, +Y is up
            _basis.makeBasis(_carRight, _carUp, _carDir.clone().negate());
            car.quaternion.setFromRotationMatrix(_basis);
          }

          // Ride camera
          if (curCamMode === 'third') {
            const followDist = Math.max(4.0, 8.2 + zoomOffsetRef.current * 0.75);
            _camTargetPos
              .set(s.x, s.y, s.z)
              .addScaledVector(_carDir, -followDist)
              .addScaledVector(_carUp, 3.0)
              .addScaledVector(_carRight, 1.35);

            const camFloor = isPointOverIsland(_camTargetPos.x, _camTargetPos.z)
              ? groundHeightAt(_camTargetPos.x, _camTargetPos.z) + 1.5
              : 1.8;
            if (_camTargetPos.y < camFloor) _camTargetPos.y = camFloor;

            const lookAhead = sampleTrackAtDistance(
              nodes,
              Math.min(ride.totalTrackDistance, ride.distance + 8.5)
            );
            _camTargetLook.set(lookAhead.x, lookAhead.y + 0.65, lookAhead.z);

            const targetFov = 62 + Math.min(8, excess * 6);
            if (Math.abs(camera.fov - targetFov) > 0.1) {
              camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
              camera.updateProjectionMatrix();
            }
          } else {
            // 1st person rider eye height above rails
            _camTargetPos.set(s.x, s.y, s.z).addScaledVector(_carUp, 1.38);
            const lookAhead = sampleTrackAtDistance(
              nodes,
              Math.min(ride.totalTrackDistance, ride.distance + 9.0)
            );
            _camTargetLook.set(lookAhead.x, lookAhead.y + 1.15, lookAhead.z);

            const speedFovBoost = Math.min(16, excess * 14);
            const targetFov = THREE.MathUtils.clamp(
              72 + speedFovBoost + zoomOffsetRef.current * 1.4,
              50,
              96
            );
            if (Math.abs(camera.fov - targetFov) > 0.1) {
              camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 8, dt);
              camera.updateProjectionMatrix();
            }
          }

          const camLambda = curCamMode === 'first' ? 18 : 9;
          const camLerp = 1 - Math.exp(-camLambda * dt);
          camera.position.lerp(_camTargetPos, camLerp);
          smoothLook.lerp(_camTargetLook, camLerp);
          camera.lookAt(smoothLook);

          if (finishedRide) {
            if (!reducedMotionRef.current) {
              trackRenderer.triggerConfetti(s.x, s.y, s.z);
            }
            // Remove visible track & finish arch from the scene on completion
            trackRenderer.setTrackVisible(false);
            nightDressingRef.current?.setTrackLightsVisible(false);
            atmosphereRef.current?.setTrackGlowVisible(false);
            if (carCtrlRef.current) carCtrlRef.current.group.visible = false;
            callbacksRef.current.onSpeedStreakChange(0);
            callbacksRef.current.soundEngine.playCompletion();
            callbacksRef.current.soundEngine.vibrate([25, 40, 50]);
            callbacksRef.current.onRideComplete(riddenPiecesRef.current);
          }
        } else if (curPhase === 'complete' && rideReplayRef.current.stage === 'playing') {
          // Auto replay of the last ride, from a follow camera (separate from the live ride camera).
          const rr = rideReplayRef.current;
          if (carCtrlRef.current) {
            carCtrlRef.current.group.position.copy(rr.pos);
            carCtrlRef.current.group.quaternion.copy(rr.quat);
          }
          replayFollowCamera(rr.pos, rr.quat, _camTargetPos, _camTargetLook);
          const replayLerp = 1 - Math.exp(-6 * dt);
          camera.position.lerp(_camTargetPos, replayLerp);
          smoothLook.lerp(_camTargetLook, replayLerp);
          camera.lookAt(smoothLook);
          if (Math.abs(camera.fov - 62) > 0.1) {
            camera.fov = THREE.MathUtils.damp(camera.fov, 62, 7, dt);
            camera.updateProjectionMatrix();
          }
        } else if (curPhase === 'complete') {
          // Move smoothly to a wider scenic view of the fairground
          const angle = elapsed * 0.14;
          const radius = Math.max(46, 74 + zoomOffsetRef.current * 2.2);
          _camTargetPos.set(Math.sin(angle) * radius, 34, Math.cos(angle) * radius);
          _camTargetLook.set(0, 4, -6);

          const camLerp = 1 - Math.exp(-3.2 * dt);
          camera.position.lerp(_camTargetPos, camLerp);
          smoothLook.lerp(_camTargetLook, camLerp);
          camera.lookAt(smoothLook);

          if (Math.abs(camera.fov - 56) > 0.1) {
            camera.fov = THREE.MathUtils.damp(camera.fov, 56, 5, dt);
            camera.updateProjectionMatrix();
          }
        } else {
          // Opening brief phase
          camera.lookAt(0, builderRef.current.y + 0.5, builderRef.current.z - 12);
        }

        // Keep the car's pose for the auto replay (read only; the ride above already moved it).
        if (curPhase === 'riding' && carCtrlRef.current) {
          rideReplayRef.current.record(elapsed, carCtrlRef.current.group);
        }

        const carNearAnimals =
          curPhase === 'riding' && carCtrlRef.current ? carCtrlRef.current.group.position : null;
        riderRef.current?.update(elapsed, curPhase === 'riding' && !reducedMotionRef.current);
        const trainEvent = trainRaceRef.current?.update(dt, curPhase, rideRef.current, finalizedNodesRef.current) ?? null;
        if (trainEvent === 'enter') callbacksRef.current.onRideStatusText('Race!');
        else if (trainEvent === 'exit') callbacksRef.current.onRideStatusText('On the ride');
        animalsCtrlRef.current?.update(elapsed, camera, carNearAnimals);
        fairPropsCtrlRef.current?.update(elapsed, camera);
        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      };

      frameId = requestAnimationFrame(tick);

      return () => {
        mounted = false;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        window.removeEventListener('resize', handleResize);
        document.removeEventListener('fullscreenchange', handleResize);
        fitViewRef.current = () => {};
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clearHeldInputs);
        domEl.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        domEl.removeEventListener('wheel', onWheel);
        domEl.removeEventListener('webglcontextlost', onContextLost);

        trackRenderer.dispose();
        fairground.dispose();
        treesCtrlRef.current?.dispose();
        forestCtrlRef.current?.dispose();
        ferrisCtrlRef.current?.dispose();
        wheelHeartsRef.current?.dispose();
        nightDressingRef.current?.dispose();
        nightLightsRef.current?.dispose();
        atmosphereRef.current?.dispose();
        weatherRef.current?.dispose();
        carCtrlRef.current?.dispose();
        circusCtrlRef.current?.dispose();
        animalsCtrlRef.current?.dispose();
        fairPropsCtrlRef.current?.dispose();
        ghostTunnel.dispose();
        walkingVisitors.dispose();
        renderer.dispose();
        if (domEl.parentNode === container) {
          container.removeChild(domEl);
        }
      };
    }, []);

    return (
      <div
        ref={mountRef}
        data-testid="coaster-canvas-container"
        className="fixed inset-0 w-full h-full overflow-hidden touch-none"
      />
    );
  }
);
