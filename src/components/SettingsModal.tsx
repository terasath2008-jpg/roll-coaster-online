import type {
  CarStyle,
  CreatorSettings,
  FerrisStyle,
  TimeOfDay,
  TreeStyle,
} from '../game/types';
import { DEFAULT_SETTINGS } from '../game/types';

interface SettingsModalProps {
  open: boolean;
  settings: CreatorSettings;
  onChange: (next: CreatorSettings) => void;
  onClose: () => void;
}

const ACCENT_SWATCHES = ['#86E882', '#7AD8F0', '#FFD166', '#FFA69E', '#B8F2E6'];

export function SettingsModal({ open, settings, onChange, onClose }: SettingsModalProps) {
  if (!open) return null;

  const update = <K extends keyof CreatorSettings>(key: K, value: CreatorSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/35 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-heading"
      onClick={onClose}
    >
      <div
        className="toy-panel w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-3xl p-5 sm:p-6 text-[#2B2118]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 id="settings-heading" className="font-display text-2xl font-bold tracking-tight">
            Creator Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="toy-btn bg-white px-3.5 py-1.5 rounded-xl text-sm font-extrabold cursor-pointer"
          >
            Done
          </button>
        </div>

        <div className="space-y-4 text-sm font-bold">
          {/* Game Title */}
          <div>
            <label htmlFor="setting-game-title" className="block mb-1 text-[#4A3B2C]">
              Game title
            </label>
            <input
              id="setting-game-title"
              type="text"
              value={settings.gameTitle}
              maxLength={42}
              onChange={(e) => update('gameTitle', e.target.value)}
              className="w-full rounded-xl border-2 border-[#2B2118] bg-white px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#2B2118]"
            />
          </div>

          {/* Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white/80 rounded-2xl border-2 border-[#2B2118] p-3">
              <div className="flex justify-between mb-1">
                <label htmlFor="setting-build-speed">Build speed</label>
                <span className="tabular-nums text-[#E63946]">{settings.buildingSpeed.toFixed(1)}</span>
              </div>
              <input
                id="setting-build-speed"
                type="range"
                min={2}
                max={10}
                step={0.2}
                value={settings.buildingSpeed}
                onChange={(e) => update('buildingSpeed', Number(e.target.value))}
                className="w-full accent-[#E63946]"
              />
            </div>

            <div className="bg-white/80 rounded-2xl border-2 border-[#2B2118] p-3">
              <div className="flex justify-between mb-1">
                <label htmlFor="setting-turn-strength">Turn strength</label>
                <span className="tabular-nums text-[#E63946]">{Math.round(settings.turningStrength)}</span>
              </div>
              <input
                id="setting-turn-strength"
                type="range"
                min={20}
                max={65}
                step={1}
                value={settings.turningStrength}
                onChange={(e) => update('turningStrength', Number(e.target.value))}
                className="w-full accent-[#E63946]"
              />
            </div>

            <div className="bg-white/80 rounded-2xl border-2 border-[#2B2118] p-3">
              <div className="flex justify-between mb-1">
                <label htmlFor="setting-ride-speed">Ride speed</label>
                <span className="tabular-nums text-[#E63946]">{settings.rideSpeed.toFixed(1)}</span>
              </div>
              <input
                id="setting-ride-speed"
                type="range"
                min={7}
                max={22}
                step={0.5}
                value={settings.rideSpeed}
                onChange={(e) => update('rideSpeed', Number(e.target.value))}
                className="w-full accent-[#E63946]"
              />
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <span className="block mb-1.5 text-[#4A3B2C]">Light-green accent color</span>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Select accent color ${hex}`}
                  onClick={() => update('accentColor', hex)}
                  style={{ backgroundColor: hex }}
                  className={`w-8 h-8 rounded-full border-2 border-[#2B2118] cursor-pointer ${
                    settings.accentColor.toLowerCase() === hex.toLowerCase()
                      ? 'ring-2 ring-offset-2 ring-[#2B2118]'
                      : ''
                  }`}
                />
              ))}
              <input
                type="color"
                aria-label="Custom accent color"
                value={settings.accentColor}
                onChange={(e) => update('accentColor', e.target.value)}
                className="w-9 h-8 rounded-lg border-2 border-[#2B2118] bg-white cursor-pointer"
              />
            </div>
          </div>

          {/* Audio Controls */}
          <div>
            <span className="block mb-1.5 text-[#4A3B2C]">Music & Sound Effects</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['musicEnabled', 'Fairground music'],
                  ['clickSoundsEnabled', 'Click sounds'],
                  ['rushSoundsEnabled', 'Rushing sounds'],
                  ['completionSoundEnabled', 'Completion sound'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between bg-white/80 rounded-xl border-2 border-[#2B2118] px-3 py-2 cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={settings[key]}
                    onChange={(e) => update(key, e.target.checked)}
                    className="w-4 h-4 accent-[#E63946]"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Scenery */}
          <div>
            <span className="block mb-1.5 text-[#4A3B2C]">Scenery</span>
            <div className="flex items-center justify-between gap-2 bg-white/80 rounded-xl border-2 border-[#2B2118] px-3 py-2">
              <label htmlFor="setting-time-of-day">Time of day (night: stars, lights, moon)</label>
              <select
                id="setting-time-of-day"
                value={settings.timeOfDay}
                onChange={(e) => update('timeOfDay', e.target.value as TimeOfDay)}
                className="rounded-lg border-2 border-[#2B2118] bg-white px-2 py-1 font-bold"
              >
                <option value="day">Day</option>
                <option value="morning">Morning</option>
                <option value="evening">Golden hour</option>
                <option value="night">Night</option>
              </select>
            </div>
          </div>

          {/* Decorative Appearances */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="setting-car-style" className="block mb-1 text-[#4A3B2C]">
                Coaster car
              </label>
              <select
                id="setting-car-style"
                value={settings.carStyle}
                onChange={(e) => update('carStyle', e.target.value as CarStyle)}
                className="w-full rounded-xl border-2 border-[#2B2118] bg-white px-2.5 py-2 font-bold"
              >
                <option value="classic_red">Classic Red</option>
                <option value="sky_blue">Sky Blue</option>
                <option value="sunny_gold">Sunny Gold</option>
              </select>
            </div>

            <div>
              <label htmlFor="setting-tree-style" className="block mb-1 text-[#4A3B2C]">
                Pine trees
              </label>
              <select
                id="setting-tree-style"
                value={settings.treeStyle}
                onChange={(e) => update('treeStyle', e.target.value as TreeStyle)}
                className="w-full rounded-xl border-2 border-[#2B2118] bg-white px-2.5 py-2 font-bold"
              >
                <option value="classic_pine">Classic Pine</option>
                <option value="emerald_meadow">Emerald Meadow</option>
                <option value="autumn_grove">Autumn Grove</option>
              </select>
            </div>

            <div>
              <label htmlFor="setting-ferris-style" className="block mb-1 text-[#4A3B2C]">
                Ferris wheel
              </label>
              <select
                id="setting-ferris-style"
                value={settings.ferrisStyle}
                onChange={(e) => update('ferrisStyle', e.target.value as FerrisStyle)}
                className="w-full rounded-xl border-2 border-[#2B2118] bg-white px-2.5 py-2 font-bold"
              >
                <option value="carnival_rainbow">Carnival Rainbow</option>
                <option value="sunset_coral">Sunset Coral</option>
                <option value="mint_sky">Mint Sky</option>
              </select>
            </div>
          </div>

          <div className="pt-2 flex justify-between items-center">
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_SETTINGS })}
              className="toy-btn bg-white px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer"
            >
              Reset Defaults
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{ backgroundColor: settings.accentColor }}
              className="toy-btn px-5 py-2 rounded-xl text-sm font-extrabold cursor-pointer"
            >
              Apply & Play
            </button>
          </div>

          <p className="pt-3 text-[11px] font-bold text-center text-[#5C4B3B]">
            Ferris wheel model: Ferriswheel by booth4684 (Sketchfab), CC BY 4.0
          </p>
        </div>
      </div>
    </div>
  );
}
