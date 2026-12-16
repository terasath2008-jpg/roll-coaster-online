import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SoundEngine } from './audio/soundEngine';
import { CoasterCanvas, type CoasterCanvasHandle } from './components/CoasterCanvas';
import {
  ArrowGlyph,
  CameraIcon,
  CoasterIcon,
  FlagIcon,
  GearIcon,
} from './components/Icons';
import { SettingsModal } from './components/SettingsModal';
import { SpeedStreaks } from './components/SpeedStreaks';
import { WalkJoystick } from './components/WalkJoystick';
import { INITIAL_STRAIGHT_PIECES } from './game/trackMath';
import { enterLandscapeFullscreen, exitFullscreenAndUnlock, isUprightTouchScreen } from './game/landscape';
import {
  DEFAULT_SETTINGS,
  type CameraMode,
  type CreatorSettings,
  type DecorativeAssetKey,
  type GamePhase,
  type SteeringInput,
} from './game/types';

export default function App() {
  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const [phase, setPhase] = useState<GamePhase>(autostart ? 'building' : 'opening');
  const [cameraMode, setCameraMode] = useState<CameraMode>('third');
  const [pieceCount, setPieceCount] = useState<number>(INITIAL_STRAIGHT_PIECES);
  const [riddenPieces, setRiddenPieces] = useState<number>(INITIAL_STRAIGHT_PIECES);
  const [rideStatusText, setRideStatusText] = useState<string>('On the ride');
  const [speedStreak, setSpeedStreak] = useState<number>(0);
  const [settings, setSettings] = useState<CreatorSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [turnHint, setTurnHint] = useState<boolean>(false);
  // Free walk mode (on foot, building phase only). Separate from the ride.
  const [walking, setWalking] = useState<boolean>(false);
  const [failedAssets, setFailedAssets] = useState<DecorativeAssetKey[]>([]);
  const [pressedDir, setPressedDir] = useState<Record<keyof SteeringInput, boolean>>({
    left: false,
    right: false,
    up: false,
    down: false,
  });

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  // True while the automatic replay of the last ride is playing (after "Ride complete").
  const [replaying, setReplaying] = useState(false);

  const canvasRef = useRef<CoasterCanvasHandle | null>(null);
  const soundEngine = useMemo(() => new SoundEngine(DEFAULT_SETTINGS), []);

  useEffect(() => {
    soundEngine.updateSettings(settings);
  }, [settings, soundEngine]);

  useEffect(() => {
    return () => {
      soundEngine.dispose();
    };
  }, [soundEngine]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Expose semantic game state on body for clean testing & state parity
  useEffect(() => {
    const mapped =
      phase === 'opening' ? 'title' : phase === 'complete' ? 'gameover' : 'playing';
    document.body.dataset.state = mapped;
    document.body.dataset.phase = phase;
  }, [phase]);

  const handleBasicReady = useCallback(() => {
    if (autostart) {
      setPhase('building');
      return;
    }
    // Brief opening screen while preparing basic fairground, then begin building automatically
    window.setTimeout(() => {
      setPhase((prev) => (prev === 'opening' ? 'building' : prev));
    }, 320);
  }, [autostart]);

  const handleDecorativeFailure = useCallback((asset: DecorativeAssetKey) => {
    setFailedAssets((prev) => (prev.includes(asset) ? prev : [...prev, asset]));
  }, []);

  const handleSteerDown = (dir: keyof SteeringInput) => {
    soundEngine.unlock();
    soundEngine.playClick(dir === 'up' ? 1.15 : dir === 'down' ? 0.88 : 1.0);
    soundEngine.vibrate(10);
    canvasRef.current?.triggerTap(dir);
    canvasRef.current?.setHoldInput(dir, true);
    setPressedDir((prev) => ({ ...prev, [dir]: true }));
  };

  const handleSteerUp = (dir: keyof SteeringInput) => {
    canvasRef.current?.setHoldInput(dir, false);
    setPressedDir((prev) => ({ ...prev, [dir]: false }));
  };

  const handleToggleCamera = () => {
    soundEngine.unlock();
    soundEngine.playClick(1.1);
    setCameraMode((prev) => (prev === 'third' ? 'first' : 'third'));
  };

  const handleZoom = (delta: number) => {
    soundEngine.unlock();
    soundEngine.playClick(delta < 0 ? 1.2 : 0.9);
    canvasRef.current?.zoomBy(delta);
  };

  // Fit: full screen with a landscape lock where the browser allows it (Android),
  // then re-fit the view to the window. On an upright phone that cannot lock, ask the player to turn it.
  const handleFit = () => {
    soundEngine.unlock();
    soundEngine.playClick(1.0);
    if (document.fullscreenElement) {
      exitFullscreenAndUnlock();
      setTurnHint(false);
    } else {
      void enterLandscapeFullscreen().then(() => {
        window.setTimeout(() => {
          if (isUprightTouchScreen()) setTurnHint(true);
        }, 800);
      });
    }
    canvasRef.current?.fitView();
    window.setTimeout(() => canvasRef.current?.fitView(), 250);
    window.setTimeout(() => canvasRef.current?.fitView(), 900);
  };

  // The turn-your-phone note goes away once the screen is sideways, or after a few seconds.
  useEffect(() => {
    if (!turnHint) return;
    const onResize = () => {
      if (window.innerWidth > window.innerHeight) setTurnHint(false);
    };
    window.addEventListener('resize', onResize);
    const timer = window.setTimeout(() => setTurnHint(false), 8000);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(timer);
    };
  }, [turnHint]);

  const handleFinish = () => {
    soundEngine.unlock();
    soundEngine.playClick(1.25);
    setWalking(false);
    canvasRef.current?.finishBuilding();
  };

  const handleWalk = () => {
    soundEngine.unlock();
    soundEngine.playClick(1.1);
    canvasRef.current?.setWalkMode(true);
    setWalking(true);
  };

  const handleRideBack = () => {
    soundEngine.unlock();
    soundEngine.playClick(1.1);
    canvasRef.current?.setWalkMode(false);
    setWalking(false);
  };

  const handleWalkStick = useCallback((x: number, y: number) => {
    canvasRef.current?.setWalkStick(x, y);
  }, []);

  // Walking can only be on while building; leave walk mode whenever the phase changes.
  useEffect(() => {
    if (phase !== 'building' && walking) {
      canvasRef.current?.setWalkMode(false);
      setWalking(false);
    }
  }, [phase, walking]);

  const handleRideAgain = () => {
    soundEngine.unlock();
    soundEngine.playClick(1.15);
    canvasRef.current?.rideAgain();
  };

  const handleStartOver = () => {
    soundEngine.unlock();
    soundEngine.playClick(0.95);
    canvasRef.current?.startOver();
  };

  const handleRideComplete = useCallback((pieces: number) => {
    setRiddenPieces(pieces);
    setPhase('complete');
  }, []);

  const arrowBtnBase =
    'toy-btn w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-[#E63946] flex items-center justify-center cursor-pointer touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2B2118]';

  return (
    <main className="relative w-screen h-screen overflow-hidden select-none">
      {/* Full-viewport 3D Canvas */}
      <CoasterCanvas
        ref={canvasRef}
        phase={phase}
        cameraMode={cameraMode}
        settings={settings}
        reducedMotion={reducedMotion}
        soundEngine={soundEngine}
        onPhaseChange={setPhase}
        onPieceCountChange={setPieceCount}
        onRideComplete={handleRideComplete}
        onRideStatusText={setRideStatusText}
        onSpeedStreakChange={setSpeedStreak}
        onDecorativeFailure={handleDecorativeFailure}
        onBasicReady={handleBasicReady}
        onReplayChange={setReplaying}
      />

      {/* Edge Speed Streaks during fast downhill sections */}
      {phase === 'riding' && (
        <SpeedStreaks intensity={speedStreak} reducedMotion={reducedMotion} />
      )}

      {/* Brief Opening Overlay */}
      {phase === 'opening' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#7ACBFF]/90 pointer-events-auto">
          <div className="toy-panel rounded-3xl px-7 py-5 flex items-center gap-3.5 text-[#2B2118]">
            <CoasterIcon className="w-9 h-9 shrink-0" />
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
                {settings.gameTitle || '3D Roller Coaster Builder'}
              </h1>
              <p className="text-sm font-bold text-[#5C4B3B]">Preparing fairground...</p>
            </div>
          </div>
        </div>
      )}

      {/* HUD Layer (pointer-events-none wrapper, pointer-events-auto only on controls) */}
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
        {/* Top Row: Title + Counter (left) & Camera + Zoom (right) */}
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          {/* Top Left */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pointer-events-auto min-w-0 flex-1">
            <div className="toy-panel rounded-2xl px-2.5 py-1.5 sm:px-4 sm:py-2.5 flex items-center gap-1.5 sm:gap-2 text-[#2B2118] min-w-0 max-w-full">
              <CoasterIcon className="w-5 h-5 sm:w-7 sm:h-7 shrink-0" />
              <h1 className="font-display text-[13px] sm:text-xl font-bold leading-tight truncate">
                {settings.gameTitle || '3D Roller Coaster Builder'}
              </h1>
            </div>

            <div
              className="toy-panel rounded-2xl px-2.5 py-1.5 sm:px-3.5 sm:py-2.5 text-[#2B2118] font-extrabold text-xs sm:text-base whitespace-nowrap"
              aria-label={`Track pieces: ${pieceCount}`}
            >
              <span className="tabular-nums text-[#E63946] mr-1">{pieceCount}</span>
              <span>pieces</span>
            </div>

            <button
              type="button"
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playClick(1.0);
                setSettingsOpen(true);
              }}
              aria-label="Creator settings"
              className="toy-btn bg-[#FFF9E6] rounded-2xl p-1.5 sm:p-2.5 cursor-pointer flex items-center justify-center"
            >
              <GearIcon className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>

          {/* Top Right */}
          <div className="flex items-center gap-1 sm:gap-2 pointer-events-auto shrink-0">
            <button
              type="button"
              onClick={handleFit}
              aria-label="Fit to screen"
              title="Fit to screen"
              className="toy-btn bg-[#FFF9E6] text-[#2B2118] rounded-2xl px-2 py-1.5 sm:px-3.5 sm:py-2.5 flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-4 h-4 sm:w-5 sm:h-5 shrink-0"
              >
                <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
              </svg>
              <span>Fit</span>
            </button>

            {!walking && (
            <button
              type="button"
              onClick={handleToggleCamera}
              className="toy-btn bg-[#FFF9E6] text-[#2B2118] rounded-2xl px-2 py-1.5 sm:px-3.5 sm:py-2.5 flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer"
            >
              <CameraIcon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span>{cameraMode === 'third' ? '3rd Person' : '1st Person'}</span>
            </button>
            )}

            {!walking && (
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => handleZoom(2.5)}
              className="toy-btn bg-[#FFF9E6] text-[#2B2118] rounded-2xl w-8 h-8 sm:w-11 sm:h-11 flex items-center justify-center text-lg sm:text-xl font-black cursor-pointer"
            >
              -
            </button>
            )}

            {!walking && (
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => handleZoom(-2.5)}
              className="toy-btn bg-[#FFF9E6] text-[#2B2118] rounded-2xl w-8 h-8 sm:w-11 sm:h-11 flex items-center justify-center text-lg sm:text-xl font-black cursor-pointer"
            >
              +
            </button>
            )}
          </div>
        </div>

        {/* Unobtrusive notice if any optional background decoration failed */}
        {failedAssets.length > 0 && (
          <div className="self-center toy-panel rounded-xl px-3 py-1.5 text-xs font-bold text-[#5C4B3B] pointer-events-auto">
            Some park scenery could not appear, but your coaster is ready to build and ride.
          </div>
        )}

        {/* Bottom Row */}
        <div className="flex items-end justify-between gap-2 sm:gap-4">
          {/* Bottom Left: Steering pad during construction OR On the ride status during ride */}
          {phase === 'building' && walking && <WalkJoystick onStick={handleWalkStick} />}

          {phase === 'building' && !walking && (
            <div className="toy-panel rounded-3xl p-2.5 sm:p-3.5 pointer-events-auto text-[#2B2118]">
              <div className="font-display text-xs sm:text-sm font-bold text-center mb-1.5 sm:mb-2">
                Steer the track
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2 justify-items-center">
                <div />
                <button
                  type="button"
                  aria-label="Steer up"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleSteerDown('up');
                  }}
                  onPointerUp={() => handleSteerUp('up')}
                  onPointerLeave={() => handleSteerUp('up')}
                  onPointerCancel={() => handleSteerUp('up')}
                  className={`${arrowBtnBase} ${pressedDir.up ? 'toy-btn-pressed' : ''}`}
                >
                  <ArrowGlyph direction="up" />
                </button>
                <div />

                <button
                  type="button"
                  aria-label="Steer left"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleSteerDown('left');
                  }}
                  onPointerUp={() => handleSteerUp('left')}
                  onPointerLeave={() => handleSteerUp('left')}
                  onPointerCancel={() => handleSteerUp('left')}
                  className={`${arrowBtnBase} ${pressedDir.left ? 'toy-btn-pressed' : ''}`}
                >
                  <ArrowGlyph direction="left" />
                </button>

                <button
                  type="button"
                  aria-label="Steer down"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleSteerDown('down');
                  }}
                  onPointerUp={() => handleSteerUp('down')}
                  onPointerLeave={() => handleSteerUp('down')}
                  onPointerCancel={() => handleSteerUp('down')}
                  className={`${arrowBtnBase} ${pressedDir.down ? 'toy-btn-pressed' : ''}`}
                >
                  <ArrowGlyph direction="down" />
                </button>

                <button
                  type="button"
                  aria-label="Steer right"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    handleSteerDown('right');
                  }}
                  onPointerUp={() => handleSteerUp('right')}
                  onPointerLeave={() => handleSteerUp('right')}
                  onPointerCancel={() => handleSteerUp('right')}
                  className={`${arrowBtnBase} ${pressedDir.right ? 'toy-btn-pressed' : ''}`}
                >
                  <ArrowGlyph direction="right" />
                </button>
              </div>
            </div>
          )}

          {phase === 'riding' && (
            <div className="toy-panel rounded-2xl px-4 py-2.5 text-[#2B2118] font-display text-base sm:text-lg font-bold pointer-events-auto">
              {rideStatusText}
            </div>
          )}

          {phase !== 'building' && phase !== 'riding' && <div />}

          {/* Bottom Right: Finish prompt & button during construction */}
          {phase === 'building' && !walking && (
            <div className="flex items-end gap-2 sm:gap-3 pointer-events-auto">
              <button
                type="button"
                onClick={handleWalk}
                aria-label="Walk around the park"
                className="toy-btn bg-[#FFF9E6] text-[#2B2118] rounded-2xl px-4 py-3.5 sm:px-6 sm:py-4 font-display text-lg sm:text-2xl font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-6 h-6 sm:w-7 sm:h-7 shrink-0"
                >
                  <circle cx="12" cy="4.5" r="2" />
                  <path d="M10 9.5h4l1.5 5.5-2 1v5M10 9.5l-1.5 5 2 1.5M14 9.5l1 4" />
                </svg>
                <span>Walk</span>
              </button>
              <div className="flex flex-col items-end gap-1.5">
                <div className="toy-panel rounded-xl px-3 py-1 text-xs sm:text-sm font-extrabold text-[#2B2118] whitespace-nowrap">
                  Finish to ride!
                </div>
                <button
                  type="button"
                  onClick={handleFinish}
                  style={{ backgroundColor: settings.accentColor }}
                  className="toy-btn rounded-2xl px-5 py-3.5 sm:px-7 sm:py-4 text-[#2B2118] font-display text-lg sm:text-2xl font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <FlagIcon className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
                  <span>Finish</span>
                </button>
              </div>
            </div>
          )}

          {phase === 'building' && walking && (
            <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
              <div className="toy-panel rounded-xl px-3 py-1 text-xs sm:text-sm font-extrabold text-[#2B2118] whitespace-nowrap">
                Drag to look around
              </div>
              <button
                type="button"
                onClick={handleRideBack}
                aria-label="Back to building the ride"
                className="toy-btn bg-[#FFF9E6] text-[#2B2118] rounded-2xl px-5 py-3.5 sm:px-7 sm:py-4 font-display text-lg sm:text-2xl font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <span>Ride</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Turn-the-phone note (upright touch screens that cannot be locked sideways) */}
      {turnHint && (
        <div role="status" className="fixed inset-x-0 top-1/2 -translate-y-1/2 z-40 flex justify-center pointer-events-none px-6">
          <div className="toy-panel rounded-2xl px-5 py-3 text-center text-sm font-extrabold text-[#2B2118] bg-[#FFF9E6]">
            Phone ko ghumaiye, game landscape mein achha dikhega
          </div>
        </div>
      )}

      {/* Auto replay: a tap anywhere skips it; a small label shows it is playing */}
      {replaying && (
        <>
          <button
            type="button"
            aria-label="Skip replay"
            onPointerDown={() => canvasRef.current?.skipReplay()}
            className="fixed inset-0 cursor-pointer bg-transparent"
            style={{ zIndex: 25 }}
          />
          <div
            data-testid="replay-label"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 pointer-events-none toy-panel rounded-full px-4 py-1.5 text-xs font-extrabold text-[#2B2118] bg-[#FFF9E6]"
            style={{ zIndex: 30 }}
          >
            Replay · tap to skip
          </div>
        </>
      )}

      {/* Ride Completion Centered Results Panel (hidden while the replay plays) */}
      {phase === 'complete' && !replaying && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-none">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ride-complete-heading"
            className="toy-panel pointer-events-auto w-full max-w-sm rounded-3xl p-6 sm:p-7 text-center text-[#2B2118]"
          >
            <div className="flex justify-center mb-2">
              <div className="w-12 h-12 rounded-2xl bg-[#FFE9A3] border-2 border-[#2B2118] flex items-center justify-center">
                <FlagIcon className="w-7 h-7" />
              </div>
            </div>

            <h2
              id="ride-complete-heading"
              className="font-display text-2xl sm:text-3xl font-bold mb-2"
            >
              Ride complete!
            </h2>

            <p className="text-base font-bold text-[#4A3B2C] mb-5">
              You rode <span className="tabular-nums text-[#E63946]">{riddenPieces}</span> track pieces!
            </p>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleRideAgain}
                style={{ backgroundColor: settings.accentColor }}
                className="toy-btn flex-1 rounded-2xl px-5 py-3 font-display text-lg font-bold text-[#2B2118] cursor-pointer whitespace-nowrap"
              >
                Ride Again
              </button>
              <button
                type="button"
                onClick={handleStartOver}
                className="toy-btn flex-1 rounded-2xl px-5 py-3 bg-white font-display text-lg font-bold text-[#2B2118] cursor-pointer whitespace-nowrap"
              >
                Start Over
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Creator Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </main>
  );
}
